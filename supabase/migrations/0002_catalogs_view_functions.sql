-- =====================================================================
-- Catálogos iniciales, vista del dashboard y funciones (RPC) de escritura
-- =====================================================================

insert into public.currencies (code, name) values
  ('USD','Dólar estadounidense'), ('EUR','Euro'), ('PEN','Sol peruano'), ('GBP','Libra esterlina'),
  ('JPY','Yen japonés'), ('CAD','Dólar canadiense'), ('BRL','Real brasileño'), ('CHF','Franco suizo')
on conflict do nothing;

insert into public.quote_types (code, name_es) values
  ('EQUITY','Acción'), ('ETF','ETF'), ('CRYPTOCURRENCY','Criptomoneda'),
  ('INDEX','Índice'), ('MUTUALFUND','Fondo mutuo')
on conflict do nothing;

insert into public.recommendation_ratings (code, label_es, sort_order) values
  ('strong_buy','Compra fuerte',1), ('buy','Compra',2), ('hold','Mantener',3),
  ('underperform','Bajo rendimiento',4), ('sell','Venta',5), ('strong_sell','Venta fuerte',6),
  ('none','Sin cobertura',9)
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Vista plana para el dashboard (respeta RLS del usuario que consulta)
-- ---------------------------------------------------------------------
create or replace view public.v_dashboard with (security_invoker = true) as
select
  o.id                     as observation_id,
  s.id                     as snapshot_id,
  s.as_of_date,
  i.id                     as instrument_id,
  i.ticker                 as "TICKER",
  i.name                   as "NAME",
  sec.name                 as "SECTOR",
  ind.name                 as "INDUSTRY",
  c.name                   as "COUNTRY",
  i.currency_code::text    as "CURRENCY",
  i.quote_type_code        as "QUOTE_TYPE",
  md.price::float8               as "PRICE",
  md.market_cap::float8          as "MARKET_CAP",
  md.enterprise_value::float8    as "ENTERPRISE_VALUE",
  md.beta::float8                as "BETA",
  md.shares_outstanding::float8  as "SHARES_OUTSTANDING",
  md.float_shares::float8        as "FLOAT_SHARES",
  md.avg_volume::float8          as "AVG_VOLUME",
  md.avg_volume_10d::float8      as "AVG_VOLUME_10D",
  md.low_52w::float8             as "52W_LOW",
  md.high_52w::float8            as "52W_HIGH",
  md.change_52w::float8          as "52W_CHANGE",
  s.benchmark_52w_change::float8 as "SP500_52W_CHANGE",
  (md.price / nullif(md.high_52w,0) - 1)::float8                                   as "DISTANCE_52W_HIGH",
  ((md.price - md.low_52w) / nullif(md.high_52w - md.low_52w,0))::float8           as "POSITION_52W",
  v.pe_trailing::float8      as "PE_TRAILING",
  v.pe_forward::float8       as "PE_FORWARD",
  v.peg::float8              as "PEG",
  v.pb::float8               as "PB",
  v.ps::float8               as "PS",
  v.ev_revenue::float8       as "EV_REVENUE",
  v.ev_ebitda::float8        as "EV_EBITDA",
  v.ev_ebit::float8          as "EV_EBIT",
  v.eps_trailing::float8     as "EPS_TRAILING",
  v.eps_forward::float8      as "EPS_FORWARD",
  v.eps_current_year::float8 as "EPS_CURRENT_YEAR",
  v.eps_forward_2::float8    as "EPS_FORWARD_2",
  v.eps_ttm::float8          as "EPS_TTM",
  f.revenue_growth::float8            as "REVENUE_GROWTH",
  f.earnings_growth::float8           as "EARNINGS_GROWTH",
  f.earnings_quarterly_growth::float8 as "EARNINGS_QUARTERLY_GROWTH",
  f.revenue_per_share::float8         as "REVENUE_PER_SHARE",
  f.roe::float8                       as "ROE",
  f.roa::float8                       as "ROA",
  f.profit_margin::float8             as "PROFIT_MARGIN",
  f.operating_margin::float8          as "OPERATING_MARGIN",
  f.gross_margin::float8              as "GROSS_MARGIN",
  f.ebitda_margin::float8             as "EBITDA_MARGIN",
  f.total_debt::float8                as "TOTAL_DEBT",
  f.total_cash::float8                as "TOTAL_CASH",
  (f.total_debt - f.total_cash)::float8 as "NET_DEBT",
  f.debt_to_equity::float8            as "DEBT_TO_EQUITY",
  f.net_debt_ebitda::float8           as "NET_DEBT_EBITDA",
  f.current_ratio::float8             as "CURRENT_RATIO",
  f.quick_ratio::float8               as "QUICK_RATIO",
  f.cash_per_share::float8            as "CASH_PER_SHARE",
  f.operating_cash_flow::float8       as "OPERATING_CASH_FLOW",
  f.free_cash_flow::float8            as "FREE_CASH_FLOW",
  f.capex::float8                     as "CAPEX",
  (f.free_cash_flow / nullif(md.market_cap,0))::float8                        as "FCF_YIELD",
  (case when v.eps_trailing > 0 then v.eps_trailing / md.price end)::float8   as "EARNINGS_YIELD",
  d.dividend_rate::float8             as "DIVIDEND_RATE",
  d.dividend_yield_pct::float8        as "DIVIDEND_YIELD",
  d.payout_ratio::float8              as "PAYOUT_RATIO",
  d.avg_5y_dividend_yield_pct::float8 as "5Y_AVG_DIVIDEND_YIELD",
  a.target_low::float8          as "TARGET_LOW",
  a.target_mean::float8         as "TARGET_MEAN",
  a.target_median::float8       as "TARGET_MEDIAN",
  a.target_high::float8         as "TARGET_HIGH",
  a.number_analysts             as "NUMBER_ANALYSTS",
  a.recommendation_code         as "RECOMMENDATION",
  a.recommendation_mean::float8 as "RECOMMENDATION_MEAN",
  (a.target_mean / nullif(md.price,0) - 1)::float8 as "UPSIDE_TO_TARGET",
  greatest(o.updated_at, i.updated_at) as updated_at
from public.observations o
join public.snapshots s           on s.id = o.snapshot_id
join public.instruments i         on i.id = o.instrument_id
left join public.industries ind   on ind.id = i.industry_id
left join public.sectors sec      on sec.id = ind.sector_id
left join public.countries c      on c.id = i.country_id
left join public.market_data md   on md.observation_id = o.id
left join public.valuation_metrics v on v.observation_id = o.id
left join public.fundamentals f   on f.observation_id = o.id
left join public.dividends d      on d.observation_id = o.id
left join public.analyst_consensus a on a.observation_id = o.id;

revoke all on public.v_dashboard from anon;
grant select on public.v_dashboard to authenticated;

-- Resumen de cortes para el selector de fechas
create or replace view public.v_snapshots with (security_invoker = true) as
select s.id, s.as_of_date, s.source, s.benchmark_symbol, s.benchmark_52w_change, s.notes,
       s.created_at, s.updated_at, count(o.id)::int as instruments
from public.snapshots s left join public.observations o on o.snapshot_id = s.id
group by s.id;
revoke all on public.v_snapshots from anon;
grant select on public.v_snapshots to authenticated;

-- ---------------------------------------------------------------------
-- Funciones auxiliares
-- ---------------------------------------------------------------------
create or replace function public.jnum(p jsonb, k text)
returns numeric language sql immutable set search_path = ''
as $$
  select case
    when jsonb_typeof(p->k) = 'number' then (p->>k)::numeric
    when jsonb_typeof(p->k) = 'string' and trim(p->>k) ~ '^-?[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$'
      then trim(p->>k)::numeric
    else null end;
$$;

create or replace function public.jtxt(p jsonb, k text)
returns text language sql immutable set search_path = ''
as $$ select nullif(trim(p->>k), ''); $$;

create or replace function public.assert_admin()
returns void language plpgsql stable set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Permiso denegado: solo un administrador puede modificar datos.' using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- RPC: crear o actualizar un instrumento y todas sus métricas en un corte
-- p usa las mismas claves que el Excel (TICKER, SECTOR, PRICE, 52W_LOW...)
-- ---------------------------------------------------------------------
create or replace function public.upsert_observation(p_snapshot_id bigint, p jsonb)
returns bigint language plpgsql security invoker set search_path = ''
as $$
declare
  v_ticker text := upper(public.jtxt(p,'TICKER'));
  v_qt text := upper(coalesce(public.jtxt(p,'QUOTE_TYPE'),'EQUITY'));
  v_cur text := upper(coalesce(public.jtxt(p,'CURRENCY'),'USD'));
  v_sector text := public.jtxt(p,'SECTOR');
  v_industry text := public.jtxt(p,'INDUSTRY');
  v_country text := public.jtxt(p,'COUNTRY');
  v_rec text := lower(public.jtxt(p,'RECOMMENDATION'));
  v_sector_id smallint; v_industry_id integer; v_country_id smallint;
  v_instrument_id bigint; v_obs_id bigint;
begin
  perform public.assert_admin();
  if v_ticker is null then raise exception 'El ticker es obligatorio.' using errcode = '23502'; end if;
  if not exists (select 1 from public.snapshots where id = p_snapshot_id) then
    raise exception 'El corte de fecha % no existe.', p_snapshot_id using errcode = '23503';
  end if;
  if public.jnum(p,'PRICE') is null then
    raise exception '[%] El precio es obligatorio y debe ser numérico.', v_ticker using errcode = '23502';
  end if;

  -- Catálogos
  if not exists (select 1 from public.quote_types where code = v_qt) then
    raise exception '[%] Tipo de instrumento no válido: %', v_ticker, v_qt using errcode = '23503';
  end if;
  if not exists (select 1 from public.currencies where code = v_cur) then
    raise exception '[%] Moneda no válida: %', v_ticker, v_cur using errcode = '23503';
  end if;
  if v_rec is not null and not exists (select 1 from public.recommendation_ratings where code = v_rec) then
    raise exception '[%] Recomendación no válida: %', v_ticker, v_rec using errcode = '23503';
  end if;
  if v_industry is not null and v_sector is null then
    raise exception '[%] Si indicas una industria debes indicar su sector.', v_ticker using errcode = '23502';
  end if;

  if v_sector is not null then
    insert into public.sectors(name) values (v_sector) on conflict (name) do nothing;
    select id into v_sector_id from public.sectors where name = v_sector;
  end if;
  if v_industry is not null then
    select id into v_industry_id from public.industries where name = v_industry;
    if v_industry_id is null then
      insert into public.industries(sector_id, name) values (v_sector_id, v_industry) returning id into v_industry_id;
    elsif (select sector_id from public.industries where id = v_industry_id) <> v_sector_id then
      raise exception '[%] La industria "%" pertenece a otro sector.', v_ticker, v_industry using errcode = '23514';
    end if;
  end if;
  if v_country is not null then
    insert into public.countries(name) values (v_country) on conflict (name) do nothing;
    select id into v_country_id from public.countries where name = v_country;
  end if;

  -- Instrumento
  insert into public.instruments (ticker, name, quote_type_code, industry_id, country_id, currency_code)
  values (v_ticker, public.jtxt(p,'NAME'), v_qt, v_industry_id, v_country_id, v_cur)
  on conflict (ticker) do update set
    name = coalesce(excluded.name, public.instruments.name),
    quote_type_code = excluded.quote_type_code, industry_id = excluded.industry_id,
    country_id = excluded.country_id, currency_code = excluded.currency_code
  returning id into v_instrument_id;

  -- Observación
  insert into public.observations (snapshot_id, instrument_id) values (p_snapshot_id, v_instrument_id)
  on conflict (snapshot_id, instrument_id) do update set updated_at = now()
  returning id into v_obs_id;

  insert into public.market_data values (v_obs_id,
    public.jnum(p,'PRICE'), public.jnum(p,'MARKET_CAP'), public.jnum(p,'ENTERPRISE_VALUE'), public.jnum(p,'BETA'),
    public.jnum(p,'SHARES_OUTSTANDING'), public.jnum(p,'FLOAT_SHARES'), public.jnum(p,'AVG_VOLUME'),
    public.jnum(p,'AVG_VOLUME_10D'), public.jnum(p,'52W_LOW'), public.jnum(p,'52W_HIGH'), public.jnum(p,'52W_CHANGE'))
  on conflict (observation_id) do update set
    price = excluded.price, market_cap = excluded.market_cap, enterprise_value = excluded.enterprise_value,
    beta = excluded.beta, shares_outstanding = excluded.shares_outstanding, float_shares = excluded.float_shares,
    avg_volume = excluded.avg_volume, avg_volume_10d = excluded.avg_volume_10d, low_52w = excluded.low_52w,
    high_52w = excluded.high_52w, change_52w = excluded.change_52w;

  insert into public.valuation_metrics values (v_obs_id,
    public.jnum(p,'PE_TRAILING'), public.jnum(p,'PE_FORWARD'), public.jnum(p,'PEG'), public.jnum(p,'PB'),
    public.jnum(p,'PS'), public.jnum(p,'EV_REVENUE'), public.jnum(p,'EV_EBITDA'), public.jnum(p,'EV_EBIT'),
    public.jnum(p,'EPS_TRAILING'), public.jnum(p,'EPS_FORWARD'), public.jnum(p,'EPS_CURRENT_YEAR'),
    public.jnum(p,'EPS_FORWARD_2'), public.jnum(p,'EPS_TTM'))
  on conflict (observation_id) do update set
    pe_trailing = excluded.pe_trailing, pe_forward = excluded.pe_forward, peg = excluded.peg, pb = excluded.pb,
    ps = excluded.ps, ev_revenue = excluded.ev_revenue, ev_ebitda = excluded.ev_ebitda, ev_ebit = excluded.ev_ebit,
    eps_trailing = excluded.eps_trailing, eps_forward = excluded.eps_forward,
    eps_current_year = excluded.eps_current_year, eps_forward_2 = excluded.eps_forward_2, eps_ttm = excluded.eps_ttm;

  insert into public.fundamentals values (v_obs_id,
    public.jnum(p,'REVENUE_GROWTH'), public.jnum(p,'EARNINGS_GROWTH'), public.jnum(p,'EARNINGS_QUARTERLY_GROWTH'),
    public.jnum(p,'REVENUE_PER_SHARE'), public.jnum(p,'ROE'), public.jnum(p,'ROA'), public.jnum(p,'GROSS_MARGIN'),
    public.jnum(p,'OPERATING_MARGIN'), public.jnum(p,'EBITDA_MARGIN'), public.jnum(p,'PROFIT_MARGIN'),
    public.jnum(p,'TOTAL_DEBT'), public.jnum(p,'TOTAL_CASH'), public.jnum(p,'DEBT_TO_EQUITY'),
    public.jnum(p,'NET_DEBT_EBITDA'), public.jnum(p,'CURRENT_RATIO'), public.jnum(p,'QUICK_RATIO'),
    public.jnum(p,'CASH_PER_SHARE'), public.jnum(p,'OPERATING_CASH_FLOW'), public.jnum(p,'FREE_CASH_FLOW'),
    public.jnum(p,'CAPEX'))
  on conflict (observation_id) do update set
    revenue_growth = excluded.revenue_growth, earnings_growth = excluded.earnings_growth,
    earnings_quarterly_growth = excluded.earnings_quarterly_growth, revenue_per_share = excluded.revenue_per_share,
    roe = excluded.roe, roa = excluded.roa, gross_margin = excluded.gross_margin,
    operating_margin = excluded.operating_margin, ebitda_margin = excluded.ebitda_margin,
    profit_margin = excluded.profit_margin, total_debt = excluded.total_debt, total_cash = excluded.total_cash,
    debt_to_equity = excluded.debt_to_equity, net_debt_ebitda = excluded.net_debt_ebitda,
    current_ratio = excluded.current_ratio, quick_ratio = excluded.quick_ratio,
    cash_per_share = excluded.cash_per_share, operating_cash_flow = excluded.operating_cash_flow,
    free_cash_flow = excluded.free_cash_flow, capex = excluded.capex;

  insert into public.dividends values (v_obs_id,
    public.jnum(p,'DIVIDEND_RATE'), public.jnum(p,'DIVIDEND_YIELD'), public.jnum(p,'PAYOUT_RATIO'),
    public.jnum(p,'5Y_AVG_DIVIDEND_YIELD'))
  on conflict (observation_id) do update set
    dividend_rate = excluded.dividend_rate, dividend_yield_pct = excluded.dividend_yield_pct,
    payout_ratio = excluded.payout_ratio, avg_5y_dividend_yield_pct = excluded.avg_5y_dividend_yield_pct;

  insert into public.analyst_consensus values (v_obs_id,
    public.jnum(p,'TARGET_LOW'), public.jnum(p,'TARGET_MEAN'), public.jnum(p,'TARGET_MEDIAN'),
    public.jnum(p,'TARGET_HIGH'), public.jnum(p,'NUMBER_ANALYSTS')::integer, v_rec, public.jnum(p,'RECOMMENDATION_MEAN'))
  on conflict (observation_id) do update set
    target_low = excluded.target_low, target_mean = excluded.target_mean, target_median = excluded.target_median,
    target_high = excluded.target_high, number_analysts = excluded.number_analysts,
    recommendation_code = excluded.recommendation_code, recommendation_mean = excluded.recommendation_mean;

  return v_obs_id;
exception
  when check_violation then
    raise exception '[%] Valor fuera de rango (%).', v_ticker, sqlerrm using errcode = '23514';
end $$;

-- ---------------------------------------------------------------------
-- RPC: importación masiva atómica (todo o nada)
-- ---------------------------------------------------------------------
create or replace function public.import_snapshot(
  p_as_of_date date, p_rows jsonb, p_source text default null,
  p_benchmark_52w_change numeric default null, p_replace boolean default false)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_snap bigint; v_row jsonb; v_n int := 0; v_bench numeric := p_benchmark_52w_change; v_removed int := 0;
begin
  perform public.assert_admin();
  if p_as_of_date is null then raise exception 'La fecha de los datos es obligatoria.'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'El archivo no contiene filas.';
  end if;
  if jsonb_array_length(p_rows) > 5000 then raise exception 'Máximo 5000 filas por importación.'; end if;
  if (select count(*) from jsonb_array_elements(p_rows) r where nullif(trim(r->>'TICKER'),'') is null) > 0 then
    raise exception 'Hay filas sin TICKER.';
  end if;
  if (select count(distinct upper(trim(r->>'TICKER'))) from jsonb_array_elements(p_rows) r) <> jsonb_array_length(p_rows) then
    raise exception 'Hay tickers duplicados en el archivo.';
  end if;
  if v_bench is null then
    select public.jnum(r,'SP500_52W_CHANGE') into v_bench from jsonb_array_elements(p_rows) r
    where public.jnum(r,'SP500_52W_CHANGE') is not null limit 1;
  end if;

  insert into public.snapshots (as_of_date, source, benchmark_52w_change)
  values (p_as_of_date, p_source, v_bench)
  on conflict (as_of_date) do update set
    source = coalesce(excluded.source, public.snapshots.source),
    benchmark_52w_change = coalesce(excluded.benchmark_52w_change, public.snapshots.benchmark_52w_change)
  returning id into v_snap;

  if p_replace then
    delete from public.observations o where o.snapshot_id = v_snap
      and o.instrument_id not in (select i.id from public.instruments i
        where i.ticker in (select upper(trim(r->>'TICKER')) from jsonb_array_elements(p_rows) r));
    get diagnostics v_removed = row_count;
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    perform public.upsert_observation(v_snap, v_row);
    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('snapshot_id', v_snap, 'as_of_date', p_as_of_date, 'rows', v_n, 'removed', v_removed);
end $$;

-- ---------------------------------------------------------------------
-- RPC: cambiar rol de usuario (solo admin)
-- ---------------------------------------------------------------------
create or replace function public.set_user_role(p_user_id uuid, p_role text)
returns void language plpgsql security invoker set search_path = ''
as $$
begin
  perform public.assert_admin();
  if p_role not in ('admin','lector') then raise exception 'Rol no válido.'; end if;
  update public.profiles set role = p_role where id = p_user_id;
  if not found then raise exception 'Usuario no encontrado.'; end if;
end $$;

revoke execute on function public.upsert_observation(bigint, jsonb) from public, anon;
revoke execute on function public.import_snapshot(date, jsonb, text, numeric, boolean) from public, anon;
revoke execute on function public.set_user_role(uuid, text) from public, anon;
revoke execute on function public.assert_admin() from public, anon;
grant execute on function public.upsert_observation(bigint, jsonb) to authenticated;
grant execute on function public.import_snapshot(date, jsonb, text, numeric, boolean) to authenticated;
grant execute on function public.set_user_role(uuid, text) to authenticated;
grant execute on function public.assert_admin() to authenticated;
revoke execute on function public.jnum(jsonb, text) from public, anon;
revoke execute on function public.jtxt(jsonb, text) from public, anon;
grant execute on function public.jnum(jsonb, text) to authenticated;
grant execute on function public.jtxt(jsonb, text) to authenticated;
