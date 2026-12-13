-- =====================================================================
-- Importación masiva de compras al portafolio del usuario (atómica)
-- p_rows: [{row, ticker, company_name, trade_date, quantity, price, fees, notes}]
-- p_replace: true = borra antes las compras del usuario (todo en una transacción)
-- SECURITY INVOKER: aplican RLS y el trigger que asigna el dueño.
-- =====================================================================
create or replace function public.import_portfolio(p_rows jsonb, p_replace boolean default false)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  v_uid uuid := auth.uid(); v_r jsonb; v_n int := 0; v_removed int := 0; v_row text;
  v_inst bigint; v_date date; v_qty numeric; v_price numeric; v_fees numeric; v_name text; v_ticker text;
  v_today date := (now() at time zone 'America/Lima')::date;
begin
  if v_uid is null then raise exception 'Debes iniciar sesión.' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'El archivo no contiene compras.'; end if;
  if jsonb_array_length(p_rows) > 2000 then raise exception 'Máximo 2000 compras por importación.'; end if;

  if p_replace then
    delete from public.portfolio_transactions where user_id = v_uid;
    get diagnostics v_removed = row_count;
  end if;

  for v_r in select * from jsonb_array_elements(p_rows) loop
    v_row := coalesce(v_r->>'row', (v_n + 1)::text);
    v_ticker := upper(nullif(trim(v_r->>'ticker'), ''));
    if v_ticker is null then raise exception 'Fila %: el ticker es obligatorio.', v_row; end if;
    select id into v_inst from public.instruments where ticker = v_ticker;
    if v_inst is null then raise exception 'Fila %: % no está en la plataforma.', v_row, v_ticker; end if;
    v_name := nullif(trim(v_r->>'company_name'), '');
    if v_name is null then raise exception 'Fila % (%): el nombre de la empresa es obligatorio.', v_row, v_ticker; end if;
    begin
      v_date := (v_r->>'trade_date')::date;
      v_qty := public.jnum(v_r, 'quantity'); v_price := public.jnum(v_r, 'price'); v_fees := coalesce(public.jnum(v_r, 'fees'), 0);
    exception when others then raise exception 'Fila % (%): fecha o número con formato no válido.', v_row, v_ticker; end;
    if v_date is null then raise exception 'Fila % (%): la fecha de compra es obligatoria.', v_row, v_ticker; end if;
    if v_date > v_today then raise exception 'Fila % (%): la fecha de compra no puede ser futura.', v_row, v_ticker; end if;
    if v_date < '1970-01-01' then raise exception 'Fila % (%): fecha no válida.', v_row, v_ticker; end if;
    if v_qty is null or v_qty <= 0 then raise exception 'Fila % (%): la cantidad debe ser mayor que 0.', v_row, v_ticker; end if;
    if v_price is null or v_price <= 0 then raise exception 'Fila % (%): el precio debe ser mayor que 0.', v_row, v_ticker; end if;
    if v_fees < 0 then raise exception 'Fila % (%): la comisión no puede ser negativa.', v_row, v_ticker; end if;

    insert into public.portfolio_transactions (instrument_id, company_name, trade_date, price, quantity, fees, notes)
    values (v_inst, left(v_name, 120), v_date, round(v_price, 6), round(v_qty, 6), round(v_fees, 2), left(nullif(trim(v_r->>'notes'), ''), 500));
    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('inserted', v_n, 'removed', v_removed);
end $$;

revoke execute on function public.import_portfolio(jsonb, boolean) from public, anon;
grant execute on function public.import_portfolio(jsonb, boolean) to authenticated;
