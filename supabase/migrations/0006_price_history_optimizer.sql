-- =====================================================================
-- Pesos Óptimos: histórico de precios, sincronización y estadísticas
--   instruments 1─N price_history            (precios diarios ajustados)
--   instruments 1─N price_sync_requests      (descargas desde Yahoo Finance vía pg_net)
--   auth.users  1─N optimization_scenarios   (escenarios guardados por usuario)
-- =====================================================================

-- ---------- Histórico de precios ----------
create table public.price_history (
  instrument_id  bigint not null references public.instruments(id) on update cascade on delete cascade,
  price_date     date not null check (price_date >= '1970-01-01'),
  close          numeric(20,6) check (close > 0),
  adj_close      numeric(20,6) not null check (adj_close > 0),
  source         text not null default 'yahoo_chart',
  fetched_at     timestamptz not null default now(),
  primary key (instrument_id, price_date)
);
comment on table public.price_history is 'Precios de cierre diarios (ajustados por dividendos y splits) usados para estimar rendimientos, volatilidades y correlaciones.';
create index price_history_date_idx on public.price_history (price_date);

alter table public.price_history enable row level security;
create policy "lectura_autenticados" on public.price_history for select to authenticated using (true);
create policy "alta_admin" on public.price_history for insert to authenticated with check ((select public.is_admin()));
create policy "edicion_admin" on public.price_history for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "baja_admin" on public.price_history for delete to authenticated using ((select public.is_admin()));
revoke all on public.price_history from anon;

-- ---------- Solicitudes de sincronización ----------
create table public.price_sync_requests (
  id             bigint generated always as identity primary key,
  instrument_id  bigint not null references public.instruments(id) on delete cascade,
  ticker         text not null,
  range          text not null check (range in ('1y','2y','5y','10y')),
  http_request_id bigint,
  status         text not null default 'pending' check (status in ('pending','done','error')),
  rows_loaded    integer,
  error          text,
  requested_by   uuid default auth.uid() references auth.users(id) on delete set null,
  requested_at   timestamptz not null default now(),
  processed_at   timestamptz
);
create index price_sync_req_status_idx on public.price_sync_requests (status, requested_at);
create index price_sync_req_instrument_idx on public.price_sync_requests (instrument_id, requested_at desc);
create index price_sync_req_user_idx on public.price_sync_requests (requested_by);
alter table public.price_sync_requests enable row level security;
create policy "lectura_autenticados" on public.price_sync_requests for select to authenticated using (true);
revoke all on public.price_sync_requests from anon;

-- Cobertura del histórico por instrumento
create or replace view public.v_price_coverage with (security_invoker = true) as
select i.id as instrument_id, i.ticker, i.quote_type_code,
       min(ph.price_date) as first_date, max(ph.price_date) as last_date, count(ph.price_date)::int as days,
       (select max(r.processed_at) from public.price_sync_requests r where r.instrument_id = i.id and r.status = 'done') as last_sync
from public.instruments i
left join public.price_history ph on ph.instrument_id = i.id
group by i.id;
revoke all on public.v_price_coverage from anon;
grant select on public.v_price_coverage to authenticated;

-- Solicita la descarga del histórico (Yahoo Finance, endpoint de gráficos) para una lista de tickers.
-- Lector: hasta 15 tickers y no repite tickers sincronizados en las últimas 12 h.
-- Admin: puede pedir todos (p_tickers = null) y forzar.
create or replace function public.request_price_sync(p_tickers text[] default null, p_range text default '5y', p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_admin boolean := public.is_admin() or current_user in ('postgres','supabase_admin');
  v_rec record; v_req bigint; v_queued int := 0; v_skipped text[] := '{}'; v_unknown text[];
begin
  if auth.uid() is null and current_user not in ('postgres','supabase_admin') then
    raise exception 'Debes iniciar sesión.' using errcode = '42501';
  end if;
  if p_range not in ('1y','2y','5y','10y') then raise exception 'Rango no válido.'; end if;
  if p_tickers is null and not v_admin then raise exception 'Solo un administrador puede sincronizar todos los instrumentos.' using errcode = '42501'; end if;
  if p_tickers is not null and cardinality(p_tickers) > 15 and not v_admin then raise exception 'Máximo 15 tickers por solicitud.'; end if;
  if p_force and not v_admin then raise exception 'Solo un administrador puede forzar la descarga.' using errcode = '42501'; end if;

  select array_agg(t) into v_unknown from unnest(p_tickers) t
   where not exists (select 1 from public.instruments i where i.ticker = upper(trim(t)));
  if v_unknown is not null then raise exception 'Tickers que no están en la plataforma: %', array_to_string(v_unknown, ', '); end if;

  for v_rec in
    select i.id, i.ticker from public.instruments i
    where p_tickers is null or i.ticker = any (select upper(trim(t)) from unnest(p_tickers) t)
    order by i.ticker
  loop
    if not p_force and exists (select 1 from public.price_sync_requests r where r.instrument_id = v_rec.id
         and ((r.status = 'done' and r.processed_at > now() - interval '12 hours') or (r.status = 'pending' and r.requested_at > now() - interval '10 minutes'))) then
      v_skipped := v_skipped || v_rec.ticker; continue;
    end if;
    select net.http_get(
      url := 'https://query1.finance.yahoo.com/v8/finance/chart/' || replace(v_rec.ticker, '^', '%5E')
             || '?range=' || p_range || '&interval=1d&events=div%2Csplit',
      headers := '{"User-Agent":"Mozilla/5.0 (compatible; dashboard-valoracion/1.0)"}'::jsonb,
      timeout_milliseconds := 20000) into v_req;
    insert into public.price_sync_requests (instrument_id, ticker, range, http_request_id) values (v_rec.id, v_rec.ticker, p_range, v_req);
    v_queued := v_queued + 1;
  end loop;
  return jsonb_build_object('queued', v_queued, 'skipped', to_jsonb(v_skipped));
end $$;

-- Procesa las respuestas recibidas y guarda los precios (idempotente)
create or replace function public.process_price_sync()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_r record; v_json jsonb; v_res jsonb; v_n int; v_done int := 0; v_err int := 0; v_pending int;
begin
  if auth.uid() is null and current_user not in ('postgres','supabase_admin') then
    raise exception 'Debes iniciar sesión.' using errcode = '42501';
  end if;
  for v_r in
    select q.id, q.instrument_id, q.ticker, q.requested_at, h.status_code, h.content, h.error_msg, h.timed_out
    from public.price_sync_requests q
    left join net._http_response h on h.id = q.http_request_id
    where q.status = 'pending'
    for update of q skip locked
  loop
    begin
      if v_r.status_code is null and v_r.error_msg is null and not coalesce(v_r.timed_out,false) then
        if v_r.requested_at < now() - interval '15 minutes' then
          update public.price_sync_requests set status = 'error', error = 'Sin respuesta del proveedor', processed_at = now() where id = v_r.id;
          v_err := v_err + 1;
        end if;
        continue;
      end if;
      if v_r.status_code is distinct from 200 then
        raise exception 'HTTP % %', coalesce(v_r.status_code::text,'-'), coalesce(v_r.error_msg, left(v_r.content, 120));
      end if;
      v_json := v_r.content::jsonb;
      v_res := v_json->'chart'->'result'->0;
      if v_res is null then raise exception '%', coalesce(v_json->'chart'->'error'->>'description', 'Respuesta sin datos'); end if;

      insert into public.price_history (instrument_id, price_date, close, adj_close, fetched_at)
      select v_r.instrument_id,
             (to_timestamp(ts::bigint + coalesce((v_res->'meta'->>'gmtoffset')::int, 0)) at time zone 'UTC')::date,
             nullif(c,'null')::numeric, coalesce(nullif(a,'null'), nullif(c,'null'))::numeric, now()
      from jsonb_array_elements_text(v_res->'timestamp') with ordinality t(ts, i)
      left join jsonb_array_elements_text(v_res->'indicators'->'quote'->0->'close') with ordinality c(c, ic) on ic = i
      left join jsonb_array_elements_text(coalesce(v_res->'indicators'->'adjclose'->0->'adjclose', v_res->'indicators'->'quote'->0->'close')) with ordinality a(a, ia) on ia = i
      where coalesce(nullif(a,'null'), nullif(c,'null')) is not null
        and coalesce(nullif(a,'null'), nullif(c,'null'))::numeric > 0
      on conflict (instrument_id, price_date) do update
        set close = excluded.close, adj_close = excluded.adj_close, fetched_at = excluded.fetched_at;
      get diagnostics v_n = row_count;
      update public.price_sync_requests set status = 'done', rows_loaded = v_n, error = null, processed_at = now() where id = v_r.id;
      v_done := v_done + 1;
    exception when others then
      update public.price_sync_requests set status = 'error', error = left(sqlerrm, 300), processed_at = now() where id = v_r.id;
      v_err := v_err + 1;
    end;
  end loop;
  select count(*) into v_pending from public.price_sync_requests where status = 'pending';
  return jsonb_build_object('done', v_done, 'errors', v_err, 'pending', v_pending);
end $$;

-- ---------- Estadísticas de rendimientos para la optimización ----------
-- Rendimientos diarios simples sobre fechas comunes a todos los activos; anualizados x252.
create or replace function public.return_stats(p_instrument_ids bigint[], p_from date, p_to date default null)
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare v_n int := cardinality(p_instrument_ids); v_out jsonb;
begin
  if v_n is null or v_n < 2 then raise exception 'Selecciona al menos 2 activos.'; end if;
  if v_n > 15 then raise exception 'Máximo 15 activos por optimización.'; end if;
  with px as (
    select instrument_id, price_date, adj_close from public.price_history
    where instrument_id = any(p_instrument_ids) and price_date >= p_from and price_date <= coalesce(p_to, current_date)
  ), common as (
    select price_date from px group by price_date having count(*) = v_n
  ), r as (
    select p.instrument_id, p.price_date,
           p.adj_close / lag(p.adj_close) over (partition by p.instrument_id order by p.price_date) - 1 as ret
    from px p join common c using (price_date)
  ), r2 as (select * from r where ret is not null),
  a as (
    select instrument_id, count(*) as n, avg(ret) as mu, stddev_samp(ret) as sd,
           min(price_date) as d0, max(price_date) as d1
    from r2 group by instrument_id
  ), cv as (
    select x.instrument_id as i, y.instrument_id as j, covar_samp(x.ret, y.ret) as c
    from r2 x join r2 y on x.price_date = y.price_date and x.instrument_id <= y.instrument_id
    group by 1, 2
  ), tot as (
    select ph.instrument_id, (array_agg(ph.adj_close order by ph.price_date))[1] as p0,
           (array_agg(ph.adj_close order by ph.price_date desc))[1] as p1
    from px ph join common c using (price_date) group by 1
  )
  select jsonb_build_object(
    'observations', (select max(n) from a),
    'from', (select min(d0) from a), 'to', (select max(d1) from a),
    'periods_per_year', 252,
    'assets', coalesce((select jsonb_agg(jsonb_build_object('instrument_id', a.instrument_id, 'n', a.n,
        'mu_daily', a.mu, 'sd_daily', a.sd, 'total_return', tot.p1 / tot.p0 - 1) order by a.instrument_id)
        from a join tot using (instrument_id)), '[]'::jsonb),
    'cov', coalesce((select jsonb_agg(jsonb_build_object('i', i, 'j', j, 'c', c)) from cv), '[]'::jsonb))
  into v_out;
  return v_out;
end $$;

-- ---------- Escenarios de optimización por usuario ----------
create table public.optimization_scenarios (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 80),
  params      jsonb not null check (jsonb_typeof(params) = 'object'),
  result      jsonb not null check (jsonb_typeof(result) = 'object'),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index optimization_scenarios_user_idx on public.optimization_scenarios (user_id, created_at desc);

create or replace function public.scenario_guard()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
      raise exception 'No se puede transferir un escenario a otro usuario.' using errcode = '42501';
    end if;
    new.user_id := auth.uid();
  end if;
  new.name := trim(new.name);
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  if (select count(*) from public.optimization_scenarios s where s.user_id = new.user_id) >= 50 and tg_op = 'INSERT' then
    raise exception 'Máximo 50 escenarios guardados por usuario.' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger trg_scenario_guard before insert or update on public.optimization_scenarios
  for each row execute function public.scenario_guard();

alter table public.optimization_scenarios enable row level security;
create policy "escenario_propio_select" on public.optimization_scenarios for select to authenticated using (user_id = (select auth.uid()));
create policy "escenario_propio_insert" on public.optimization_scenarios for insert to authenticated with check (user_id = (select auth.uid()));
create policy "escenario_propio_update" on public.optimization_scenarios for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "escenario_propio_delete" on public.optimization_scenarios for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.optimization_scenarios from anon;

-- ---------- Permisos de funciones ----------
revoke execute on function public.request_price_sync(text[], text, boolean) from public, anon;
revoke execute on function public.process_price_sync() from public, anon;
revoke execute on function public.return_stats(bigint[], date, date) from public, anon;
revoke execute on function public.scenario_guard() from public, anon, authenticated;
grant execute on function public.request_price_sync(text[], text, boolean) to authenticated;
grant execute on function public.process_price_sync() to authenticated;
grant execute on function public.return_stats(bigint[], date, date) to authenticated;
