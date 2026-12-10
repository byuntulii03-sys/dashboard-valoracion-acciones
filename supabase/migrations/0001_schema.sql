-- =====================================================================
-- Dashboard de Valoración de Acciones — Esquema relacional
-- =====================================================================
-- Modelo:
--   sectors 1─N industries
--   instruments N─1 industries / countries / currencies / quote_types
--   snapshots (corte de fecha de los datos) 1─N observations N─1 instruments
--   observations 1─1 market_data / valuation_metrics / fundamentals /
--                    dividends / analyst_consensus
--   analyst_consensus N─1 recommendation_ratings
--   profiles 1─1 auth.users (rol admin | lector)
--   audit_log  (historial de cambios de todas las tablas de negocio)
-- Las métricas derivadas (upside, deuda neta, FCF yield, etc.) se
-- calculan en la vista v_dashboard para evitar inconsistencias.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Usuarios y roles
-- ---------------------------------------------------------------------
create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text not null,
  full_name   text,
  role        text not null default 'lector' check (role in ('admin','lector')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table public.profiles is 'Perfil y rol de cada usuario autenticado (admin edita, lector solo consulta).';

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin'); $$;

create or replace function public.current_role_name()
returns text language sql stable security definer set search_path = ''
as $$ select coalesce((select p.role from public.profiles p where p.id = auth.uid()), 'anonimo'); $$;

-- Crea el perfil al registrarse. El primer usuario del sistema es admin.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)),
          case when exists (select 1 from public.profiles) then 'lector' else 'admin' end);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Evita quedarse sin administradores y que un usuario cambie su propio rol.
create or replace function public.protect_admin_role()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.role is distinct from old.role then
    if old.id = auth.uid() then
      raise exception 'No puedes cambiar tu propio rol.' using errcode = '42501';
    end if;
    if old.role = 'admin' and (select count(*) from public.profiles where role = 'admin') <= 1 then
      raise exception 'Debe existir al menos un administrador.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'DELETE' and old.role = 'admin' and (select count(*) from public.profiles where role = 'admin') <= 1 then
    raise exception 'Debe existir al menos un administrador.' using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;
create trigger trg_protect_admin before update or delete on public.profiles
  for each row execute function public.protect_admin_role();

-- ---------------------------------------------------------------------
-- 2. Utilidades comunes: updated_at y auditoría
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); new.updated_by := auth.uid(); return new; end $$;

create or replace function public.set_profile_updated_at()
returns trigger language plpgsql set search_path = ''
as $$ begin new.updated_at := now(); return new; end $$;
create trigger trg_profiles_updated before update on public.profiles
  for each row execute function public.set_profile_updated_at();

create table public.audit_log (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  record_id   text,
  action      text not null check (action in ('INSERT','UPDATE','DELETE')),
  old_data    jsonb,
  new_data    jsonb,
  changed_by  uuid references auth.users(id) on delete set null,
  changed_at  timestamptz not null default now()
);
create index audit_log_changed_at_idx on public.audit_log (changed_at desc);
create index audit_log_table_idx on public.audit_log (table_name, record_id);
create index audit_log_changed_by_idx on public.audit_log (changed_by);
comment on table public.audit_log is 'Historial de altas, cambios y bajas en las tablas de negocio.';

create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_old jsonb; v_new jsonb; v_id text;
begin
  if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
  v_id := coalesce(v_new->>'id', v_old->>'id', v_new->>'observation_id', v_old->>'observation_id',
                   v_new->>'code', v_old->>'code');
  insert into public.audit_log (table_name, record_id, action, old_data, new_data, changed_by)
  values (tg_table_name, v_id, tg_op, v_old, v_new, auth.uid());
  return coalesce(new, old);
end $$;

-- ---------------------------------------------------------------------
-- 3. Catálogos
-- ---------------------------------------------------------------------
create table public.sectors (
  id    smallint generated always as identity primary key,
  name  text not null unique check (length(trim(name)) between 2 and 80)
);

create table public.industries (
  id         integer generated always as identity primary key,
  sector_id  smallint not null references public.sectors(id) on update cascade on delete restrict,
  name       text not null unique check (length(trim(name)) between 2 and 120)
);
create index industries_sector_idx on public.industries (sector_id);

create table public.countries (
  id    smallint generated always as identity primary key,
  name  text not null unique check (length(trim(name)) between 2 and 80)
);

create table public.currencies (
  code  char(3) primary key check (code ~ '^[A-Z]{3}$'),
  name  text not null
);

create table public.quote_types (
  code     text primary key check (code ~ '^[A-Z_]{2,30}$'),
  name_es  text not null
);

create table public.recommendation_ratings (
  code        text primary key check (code ~ '^[a-z_]{2,30}$'),
  label_es    text not null,
  sort_order  smallint not null unique
);

-- ---------------------------------------------------------------------
-- 4. Instrumentos y cortes de fecha
-- ---------------------------------------------------------------------
create table public.instruments (
  id               bigint generated always as identity primary key,
  ticker           text not null unique check (ticker ~ '^[A-Z0-9^][A-Z0-9.\-^=]{0,14}$'),
  name             text,
  quote_type_code  text not null references public.quote_types(code) on update cascade on delete restrict,
  industry_id      integer references public.industries(id) on update cascade on delete restrict,
  country_id       smallint references public.countries(id) on update cascade on delete restrict,
  currency_code    char(3) not null default 'USD' references public.currencies(code) on update cascade on delete restrict,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  created_by       uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at       timestamptz not null default now(),
  updated_by       uuid references auth.users(id) on delete set null
);
create index instruments_industry_idx on public.instruments (industry_id);
create index instruments_country_idx on public.instruments (country_id);
create index instruments_quote_type_idx on public.instruments (quote_type_code);
create index instruments_currency_idx on public.instruments (currency_code);
create index instruments_created_by_idx on public.instruments (created_by);
create index instruments_updated_by_idx on public.instruments (updated_by);

create table public.snapshots (
  id                    bigint generated always as identity primary key,
  as_of_date            date not null unique check (as_of_date between '2000-01-01' and '2100-12-31'),
  source                text,
  benchmark_symbol      text not null default 'S&P 500',
  benchmark_52w_change  numeric(12,6) check (benchmark_52w_change > -1),
  notes                 text,
  created_at            timestamptz not null default now(),
  created_by            uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at            timestamptz not null default now(),
  updated_by            uuid references auth.users(id) on delete set null
);
create index snapshots_created_by_idx on public.snapshots (created_by);
create index snapshots_updated_by_idx on public.snapshots (updated_by);
comment on table public.snapshots is 'Corte de fecha de los datos (p. ej. 05/12/2026). Permite guardar histórico.';

create table public.observations (
  id             bigint generated always as identity primary key,
  snapshot_id    bigint not null references public.snapshots(id) on delete cascade,
  instrument_id  bigint not null references public.instruments(id) on delete cascade,
  created_at     timestamptz not null default now(),
  created_by     uuid default auth.uid() references auth.users(id) on delete set null,
  updated_at     timestamptz not null default now(),
  updated_by     uuid references auth.users(id) on delete set null,
  unique (snapshot_id, instrument_id)
);
create index observations_instrument_idx on public.observations (instrument_id);
create index observations_created_by_idx on public.observations (created_by);
create index observations_updated_by_idx on public.observations (updated_by);
comment on table public.observations is 'Un instrumento en un corte de fecha; ancla de las tablas de métricas (1:1).';

-- ---------------------------------------------------------------------
-- 5. Métricas (1:1 con observations)
-- ---------------------------------------------------------------------
create table public.market_data (
  observation_id      bigint primary key references public.observations(id) on delete cascade,
  price               numeric(20,6) not null check (price > 0),
  market_cap          numeric(24,2) check (market_cap >= 0),
  enterprise_value    numeric(24,2),
  beta                numeric(10,4) check (beta between -10 and 10),
  shares_outstanding  numeric(20,0) check (shares_outstanding >= 0),
  float_shares        numeric(20,0) check (float_shares >= 0),
  avg_volume          numeric(20,0) check (avg_volume >= 0),
  avg_volume_10d      numeric(20,0) check (avg_volume_10d >= 0),
  low_52w             numeric(20,6) check (low_52w > 0),
  high_52w            numeric(20,6) check (high_52w > 0),
  change_52w          numeric(14,8) check (change_52w >= -1),
  constraint market_data_range_52w check (low_52w is null or high_52w is null or low_52w <= high_52w)
);

create table public.valuation_metrics (
  observation_id    bigint primary key references public.observations(id) on delete cascade,
  pe_trailing       numeric(14,4) check (pe_trailing >= 0),
  pe_forward        numeric(14,4) check (pe_forward >= 0),
  peg               numeric(14,4),
  pb                numeric(14,4),
  ps                numeric(14,4) check (ps >= 0),
  ev_revenue        numeric(14,4),
  ev_ebitda         numeric(14,4),
  ev_ebit           numeric(14,4),
  eps_trailing      numeric(16,6),
  eps_forward       numeric(16,6),
  eps_current_year  numeric(16,6),
  eps_forward_2     numeric(16,6),
  eps_ttm           numeric(16,6)
);

create table public.fundamentals (
  observation_id             bigint primary key references public.observations(id) on delete cascade,
  revenue_growth             numeric(14,6) check (revenue_growth >= -1),
  earnings_growth            numeric(14,6),
  earnings_quarterly_growth  numeric(14,6),
  revenue_per_share          numeric(20,6),
  roe                        numeric(14,6),
  roa                        numeric(14,6),
  gross_margin               numeric(12,6) check (gross_margin <= 1),
  operating_margin           numeric(12,6) check (operating_margin <= 1),
  ebitda_margin              numeric(12,6) check (ebitda_margin <= 1),
  profit_margin              numeric(12,6) check (profit_margin <= 1),
  total_debt                 numeric(24,2) check (total_debt >= 0),
  total_cash                 numeric(24,2) check (total_cash >= 0),
  debt_to_equity             numeric(14,4),
  net_debt_ebitda            numeric(14,4),
  current_ratio              numeric(12,4) check (current_ratio >= 0),
  quick_ratio                numeric(12,4) check (quick_ratio >= 0),
  cash_per_share             numeric(20,6) check (cash_per_share >= 0),
  operating_cash_flow        numeric(24,2),
  free_cash_flow             numeric(24,2),
  capex                      numeric(24,2)
);

create table public.dividends (
  observation_id          bigint primary key references public.observations(id) on delete cascade,
  dividend_rate           numeric(16,6) check (dividend_rate >= 0),
  dividend_yield_pct      numeric(10,4) check (dividend_yield_pct between 0 and 100),
  payout_ratio            numeric(12,6) check (payout_ratio >= 0),
  avg_5y_dividend_yield_pct numeric(10,4) check (avg_5y_dividend_yield_pct between 0 and 100)
);
comment on column public.dividends.dividend_yield_pct is 'Rendimiento por dividendo expresado en % (0.31 = 0.31%).';

create table public.analyst_consensus (
  observation_id       bigint primary key references public.observations(id) on delete cascade,
  target_low           numeric(20,6) check (target_low > 0),
  target_mean          numeric(20,6) check (target_mean > 0),
  target_median        numeric(20,6) check (target_median > 0),
  target_high          numeric(20,6) check (target_high > 0),
  number_analysts      integer check (number_analysts between 0 and 500),
  recommendation_code  text references public.recommendation_ratings(code) on update cascade on delete restrict,
  recommendation_mean  numeric(6,3) check (recommendation_mean between 1 and 5),
  constraint analyst_targets_order check (
    (target_low  is null or target_mean   is null or target_low <= target_mean) and
    (target_mean is null or target_high   is null or target_mean <= target_high) and
    (target_low  is null or target_median is null or target_low <= target_median) and
    (target_median is null or target_high is null or target_median <= target_high))
);
create index analyst_consensus_rec_idx on public.analyst_consensus (recommendation_code);

-- ---------------------------------------------------------------------
-- 6. Triggers de updated_at y auditoría
-- ---------------------------------------------------------------------
create trigger trg_instruments_updated  before update on public.instruments  for each row execute function public.set_updated_at();
create trigger trg_snapshots_updated    before update on public.snapshots    for each row execute function public.set_updated_at();
create trigger trg_observations_updated before update on public.observations for each row execute function public.set_updated_at();

do $$
declare t text;
begin
  foreach t in array array['sectors','industries','countries','currencies','quote_types','recommendation_ratings',
                           'instruments','snapshots','observations','market_data','valuation_metrics',
                           'fundamentals','dividends','analyst_consensus','profiles']
  loop
    execute format('create trigger trg_audit_%1$s after insert or update or delete on public.%1$I
                    for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 7. Seguridad (RLS): autenticados leen; solo admin escribe
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['sectors','industries','countries','currencies','quote_types','recommendation_ratings',
                           'instruments','snapshots','observations','market_data','valuation_metrics',
                           'fundamentals','dividends','analyst_consensus']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "lectura_autenticados" on public.%I for select to authenticated using (true)', t);
    execute format('create policy "alta_admin" on public.%I for insert to authenticated with check ((select public.is_admin()))', t);
    execute format('create policy "edicion_admin" on public.%I for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
    execute format('create policy "baja_admin" on public.%I for delete to authenticated using ((select public.is_admin()))', t);
  end loop;
end $$;

alter table public.profiles enable row level security;
create policy "perfil_propio_o_admin" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));
create policy "admin_edita_roles" on public.profiles for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

alter table public.audit_log enable row level security;
create policy "admin_lee_auditoria" on public.audit_log for select to authenticated
  using ((select public.is_admin()));

revoke all on all tables in schema public from anon;
revoke execute on function public.is_admin() from anon, public;
revoke execute on function public.current_role_name() from anon, public;
revoke execute on function public.handle_new_user() from anon, authenticated, public;
revoke execute on function public.protect_admin_role() from anon, authenticated, public;
revoke execute on function public.audit_trigger() from anon, authenticated, public;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.current_role_name() to authenticated;
