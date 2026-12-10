-- =====================================================================
-- Mi Portafolio de Inversiones
--   auth.users 1─N portfolio_transactions N─1 instruments
-- Cada usuario (admin o lector) solo ve y gestiona sus propias compras.
-- La valoración usa el último precio disponible en la plataforma
-- (snapshots → observations → market_data).
-- =====================================================================

create table public.portfolio_transactions (
  id             bigint generated always as identity primary key,
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  instrument_id  bigint not null references public.instruments(id) on update cascade on delete restrict,
  company_name   text not null check (length(trim(company_name)) between 1 and 120),
  trade_date     date not null check (trade_date >= '1970-01-01'),
  price          numeric(20,6) not null check (price > 0 and price < 1e12),
  quantity       numeric(20,6) not null check (quantity > 0 and quantity < 1e12),
  fees           numeric(20,2) not null default 0 check (fees >= 0 and fees < 1e12),
  notes          text check (notes is null or length(notes) <= 500),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
comment on table public.portfolio_transactions is 'Compras de acciones registradas por cada usuario (historial del portafolio).';
create index portfolio_tx_user_instrument_idx on public.portfolio_transactions (user_id, instrument_id);
create index portfolio_tx_user_date_idx on public.portfolio_transactions (user_id, trade_date);
create index portfolio_tx_instrument_idx on public.portfolio_transactions (instrument_id);

-- Propietario forzado, fecha no futura (hora de Lima) y updated_at
create or replace function public.portfolio_tx_guard()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
      raise exception 'No se puede transferir una compra a otro usuario.' using errcode = '42501';
    end if;
    new.user_id := auth.uid();
  end if;
  if new.trade_date > (now() at time zone 'America/Lima')::date then
    raise exception 'La fecha de compra no puede ser futura.' using errcode = '23514';
  end if;
  new.company_name := trim(new.company_name);
  if tg_op = 'UPDATE' then new.updated_at := now(); end if;
  return new;
end $$;
create trigger trg_portfolio_tx_guard before insert or update on public.portfolio_transactions
  for each row execute function public.portfolio_tx_guard();

alter table public.portfolio_transactions enable row level security;
create policy "portafolio_propio_select" on public.portfolio_transactions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "portafolio_propio_insert" on public.portfolio_transactions for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "portafolio_propio_update" on public.portfolio_transactions for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "portafolio_propio_delete" on public.portfolio_transactions for delete to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.portfolio_transactions from anon;

-- Último precio disponible por instrumento
create or replace view public.v_latest_prices with (security_invoker = true) as
select distinct on (o.instrument_id)
  o.instrument_id, i.ticker, i.name, sec.name as sector, i.quote_type_code,
  md.price::float8 as price, s.as_of_date
from public.observations o
join public.snapshots s on s.id = o.snapshot_id
join public.instruments i on i.id = o.instrument_id
join public.market_data md on md.observation_id = o.id
left join public.industries ind on ind.id = i.industry_id
left join public.sectors sec on sec.id = ind.sector_id
order by o.instrument_id, s.as_of_date desc;
revoke all on public.v_latest_prices from anon;
grant select on public.v_latest_prices to authenticated;

-- Compras del usuario con su valoración a precio de mercado
create or replace view public.v_portfolio_transactions with (security_invoker = true) as
select t.id, t.user_id, t.instrument_id, i.ticker, t.company_name, t.trade_date,
       t.price::float8 as price, t.quantity::float8 as quantity, t.fees::float8 as fees, t.notes,
       (t.price * t.quantity + t.fees)::float8 as invested,
       sec.name as sector, i.quote_type_code,
       lp.price as market_price, lp.as_of_date as market_price_date,
       (t.quantity * lp.price)::float8 as market_value,
       t.created_at, t.updated_at
from public.portfolio_transactions t
join public.instruments i on i.id = t.instrument_id
left join public.industries ind on ind.id = i.industry_id
left join public.sectors sec on sec.id = ind.sector_id
left join public.v_latest_prices lp on lp.instrument_id = t.instrument_id;
revoke all on public.v_portfolio_transactions from anon;
grant select on public.v_portfolio_transactions to authenticated;

revoke execute on function public.portfolio_tx_guard() from anon, authenticated, public;
