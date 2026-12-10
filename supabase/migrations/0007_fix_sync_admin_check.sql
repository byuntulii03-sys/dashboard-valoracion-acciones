-- En funciones SECURITY DEFINER current_user es el dueño (postgres); la excepción de mantenimiento
-- se aplica solo cuando no hay usuario autenticado (SQL Editor / tareas internas).
create or replace function public.request_price_sync(p_tickers text[] default null, p_range text default '5y', p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_admin boolean := case when auth.uid() is not null then public.is_admin() else session_user in ('postgres','supabase_admin') end;
  v_rec record; v_req bigint; v_queued int := 0; v_skipped text[] := '{}'; v_unknown text[];
begin
  if auth.uid() is null and session_user not in ('postgres','supabase_admin') then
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
    insert into public.price_sync_requests (instrument_id, ticker, range, http_request_id, requested_by) values (v_rec.id, v_rec.ticker, p_range, v_req, auth.uid());
    v_queued := v_queued + 1;
  end loop;
  return jsonb_build_object('queued', v_queued, 'skipped', to_jsonb(v_skipped));
end $$;


create or replace function public.assert_admin()
returns void language plpgsql stable set search_path = ''
as $$
begin
  if auth.uid() is null and session_user in ('postgres','supabase_admin') then return; end if;
  if not public.is_admin() then
    raise exception 'Permiso denegado: solo un administrador puede modificar datos.' using errcode = '42501';
  end if;
end $$;
