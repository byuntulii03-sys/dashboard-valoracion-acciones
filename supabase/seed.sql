-- Carga inicial de datos (05/12/2026) desde el JSON publicado en este repositorio.
-- Ejecutar en el SQL Editor de Supabase (rol postgres). Requiere la extensión pg_net.
-- Paso 1: descargar el archivo
select net.http_get('https://raw.githubusercontent.com/byuntulii03-sys/dashboard-valoracion-acciones/main/seed/yahoo_finance_valuation_2026-12-05.json') as request_id;
-- Paso 2 (unos segundos después): importar usando el request_id devuelto
-- select public.import_snapshot('2026-12-05', (select content::jsonb from net._http_response where id = <request_id>), 'yahoo_finance_valuation_data_23.xlsx');
