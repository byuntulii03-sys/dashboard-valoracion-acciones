# Dashboard de Valoración de Acciones

Dashboard web de métricas de valoración de acciones (datos de Yahoo Finance) con base de datos relacional en **Supabase (PostgreSQL)**, inicio de sesión con roles y CRUD completo. Se despliega en **Render** como sitio estático.

- **Frontend:** HTML + JavaScript (sin compilación), Chart.js, SheetJS y supabase-js.
- **Backend:** Supabase: PostgreSQL, Auth, Row Level Security y funciones RPC.
- **Hosting:** Render Static Site (`render.yaml`).

## Funcionalidades

| Área | Detalle |
|---|---|
| Autenticación | Login, registro y recuperación de contraseña (Supabase Auth). |
| Roles | **admin**: consulta y edita. **lector**: solo consulta. El primer usuario registrado queda como admin. |
| Dashboard | KPIs, 4 gráficos, filtros, tabla ordenable por pestañas y ficha por acción. |
| Cortes de fecha | Cada carga se guarda como un *snapshot* (p. ej. 05/12/2026), así se conserva el histórico. Hay un selector de fecha. |
| Agregar / editar | Formulario con validaciones y catálogos (sector → industria, país, tipo, moneda, recomendación). |
| Eliminar | Quitar un instrumento de un corte, eliminar un instrumento con todo su historial o eliminar un corte. Se confirma escribiendo el ticker o la fecha. |
| Importar | Excel o CSV con prevalidación fila por fila. La carga es **atómica** (todo o nada), en modo agregar/actualizar o reemplazar. |
| Administración | Gestión de cortes, usuarios y roles, e historial de cambios (auditoría). |
| Exportar | CSV de la selección filtrada. |
| **Pesos Óptimos** | Optimización de Markowitz (media-varianza) sobre 5 años de precios diarios ajustados (`price_history`). Recibe de 2 a 15 acciones, una rentabilidad objetivo, un riesgo máximo (volatilidad anual), pesos mínimo y máximo por acción, una ventana de 1, 3 o 5 años y la tasa libre de riesgo. Calcula el portafolio de mínimo riesgo que alcanza el objetivo. Si el objetivo no es alcanzable o exige más riesgo del aceptado, lo indica y propone la alternativa más cercana. Muestra los pesos recomendados, la comparación con tu portafolio actual (o con pesos iguales), la frontera eficiente, la matriz de correlaciones, el máximo Sharpe y la mínima varianza. Permite guardar escenarios en Supabase y exportar a CSV. |
| **Comparador de Acciones** | Busca por ticker, nombre, industria o sector y compara de 2 a 6 acciones del corte que elijas. Incluye 21 indicadores en 7 categorías, una tabla con lo mejor (▲) y lo más débil (▼) de cada indicador frente a la mediana, gráficos (radar por categoría, indicadores en %, capitalización y P/E forward), puntaje 0–100 por categoría y general, y un análisis automático con ventajas competitivas, fortalezas, debilidades y señales de atención. Sugiere empresas comparables de la misma industria, abre la ficha financiera de cada una y exporta a CSV. La selección se guarda por usuario en el navegador. |
| **Mi Portafolio de Inversiones** | Cada usuario (admin o lector) registra sus compras: ticker, empresa, fecha, precio, cantidad y comisión. Se muestran KPIs (capital invertido, valor actual, ganancia o pérdida, rentabilidad), distribución por sector y por empresa, evolución del patrimonio, tabla de posiciones, historial de compras y una ficha por posición. Permite agregar, editar y eliminar compras, **importar un Excel con todas las compras** y exportar a CSV. La importación (función `import_portfolio`) valida cada fila, compara el precio con el cierre real del día de compra, detecta compras ya registradas y es atómica: se guardan todas las filas o ninguna. Permite agregar al portafolio o reemplazarlo completo, y ofrece una plantilla descargable. |

## Modelo de datos

```mermaid
erDiagram
    sectors ||--o{ industries : contiene
    industries ||--o{ instruments : clasifica
    countries ||--o{ instruments : domicilia
    currencies ||--o{ instruments : cotiza_en
    quote_types ||--o{ instruments : tipo
    snapshots ||--o{ observations : agrupa
    instruments ||--o{ observations : se_observa_en
    observations ||--|| market_data : tiene
    observations ||--|| valuation_metrics : tiene
    observations ||--|| fundamentals : tiene
    observations ||--|| dividends : tiene
    observations ||--|| analyst_consensus : tiene
    recommendation_ratings ||--o{ analyst_consensus : califica
    auth_users ||--|| profiles : perfil
    auth_users ||--o{ portfolio_transactions : registra
    instruments ||--o{ portfolio_transactions : se_compra
```

| Tabla | Descripción | Claves y controles |
|---|---|---|
| `sectors` | Sectores económicos | PK identity, nombre único |
| `industries` | Industrias | FK → sectors (RESTRICT). Cada industria pertenece a un solo sector |
| `countries` | Países | nombre único |
| `currencies` | Monedas ISO 4217 | PK `code` con formato `^[A-Z]{3}$` |
| `quote_types` | EQUITY, ETF, CRYPTOCURRENCY… | PK `code` |
| `recommendation_ratings` | strong_buy, buy, hold… con etiqueta en español | PK `code`, `sort_order` único |
| `instruments` | Ticker y su clasificación | ticker único con formato validado, FKs a los catálogos, auditoría de creado/modificado por |
| `snapshots` | Corte de fecha de los datos y variación del S&P 500 | `as_of_date` único |
| `observations` | Instrumento × corte | UNIQUE (snapshot, instrumento), CASCADE al borrar el corte o el instrumento |
| `market_data` | Precio, market cap, EV, beta, volúmenes y rango de 52 semanas | precio > 0, mín. 52s ≤ máx. 52s, beta entre -10 y 10 |
| `valuation_metrics` | P/E, PEG, P/B, P/S, EV/x, EPS | P/E ≥ 0, P/S ≥ 0 |
| `fundamentals` | Crecimiento, márgenes, ROE/ROA, deuda, caja y flujos | márgenes ≤ 100 %, deuda y caja ≥ 0 |
| `dividends` | Dividendo, rendimiento (en %) y payout | rendimiento entre 0 y 100 % |
| `analyst_consensus` | Precios objetivo, n.º de analistas y recomendación | mín. ≤ medio ≤ máx., recomendación media entre 1 y 5, FK a recommendation_ratings |
| `profiles` | Usuario y rol | FK → auth.users. No se puede cambiar el rol propio ni quedarse sin administradores |
| `portfolio_transactions` | Compras de cada usuario: instrumento, empresa, fecha, precio, cantidad, comisión y notas | RLS: cada usuario solo ve y modifica sus propias filas. El dueño se asigna automáticamente. No admite fechas futuras (hora de Lima). Precio y cantidad > 0, comisión ≥ 0. FK a instruments con RESTRICT, así que no se puede borrar un instrumento que alguien tiene en su portafolio |
| `price_history` | Cierre diario y cierre ajustado por instrumento (fuente: Yahoo Finance) | PK (instrumento, fecha), precio > 0, CASCADE al borrar el instrumento. Lectura para autenticados; escritura solo admin o funciones del sistema |
| `price_sync_requests` | Descargas solicitadas a Yahoo Finance vía `pg_net` y su resultado | Lector: hasta 15 tickers por solicitud y no se repite un ticker antes de 12 h. Admin: puede descargar todos o forzar |
| `optimization_scenarios` | Escenarios de Pesos Óptimos guardados por usuario (parámetros y resultado) | RLS por usuario, el dueño se asigna automáticamente, máximo 50 por usuario |
| `audit_log` | Historial de INSERT/UPDATE/DELETE con datos anteriores y nuevos | se llena por triggers. Solo lo leen los administradores |

**Métricas derivadas.** Upside, deuda neta, FCF yield, earnings yield, distancia y posición en el rango de 52 semanas se **calculan** en la vista `v_dashboard`, para que no puedan quedar inconsistentes.

**Valoración del portafolio.** La vista `v_latest_prices` entrega el último precio de cada instrumento según el corte más reciente. `v_portfolio_transactions` cruza cada compra con ese precio. La evolución del patrimonio se calcula en el navegador a partir de las fechas de compra y de los cortes de precios: en cada fecha se usa el último precio conocido, sea de un corte o de una compra.

**Pesos Óptimos: método.** `return_stats()` calcula en la base de datos los rendimientos diarios simples sobre las fechas en que cotizan todas las acciones elegidas, su media, su desviación y la matriz de covarianzas. Luego se anualizan multiplicando por 252. `optimizer-core.js` resuelve min wᵀΣw con Σw = 1, mín ≤ wᵢ ≤ máx y μᵀw ≥ objetivo (FISTA con proyección y bisección sobre la frontera), y verifica la restricción de volatilidad. El motor se verificó contra `scipy.optimize` (SLSQP) en los cuatro resultados posibles: objetivo alcanzable, limitado por el riesgo, no alcanzable y riesgo mínimo superior al máximo. La diferencia en los pesos fue menor a 0.0001 puntos porcentuales. Los rendimientos esperados son promedios históricos: **no garantizan resultados futuros**.

Para descargar o actualizar el histórico: `select public.request_price_sync(null,'5y');` y, unos segundos después, `select public.process_price_sync();`. También se puede hacer desde la app con el botón "Actualizar histórico".

**Seguridad (RLS).** Los usuarios autenticados pueden leer. Solo `is_admin()` puede insertar, actualizar o eliminar. El rol `anon` no tiene acceso. Las vistas usan `security_invoker`.

**Funciones RPC:**
- `upsert_observation(p_snapshot_id, p jsonb)`: crea o actualiza un instrumento y sus 5 tablas de métricas en una sola transacción.
- `import_snapshot(p_as_of_date, p_rows jsonb, p_source, p_benchmark_52w_change, p_replace)`: importación masiva atómica.
- `set_user_role(p_user_id, p_role)`: cambio de rol (solo admin).

## Estructura

```
public/            → sitio publicado en Render
  index.html
  css/styles.css
  js/config.js     → URL y clave publicable de Supabase
  js/app.js        → lógica del dashboard y del CRUD
  js/portfolio.js  → sección Mi Portafolio de Inversiones
  js/comparator.js → Comparador de Acciones (módulo independiente)
  js/optimizer-core.js → motor de optimización de portafolios (sin dependencias)
  js/optimizer.js  → interfaz de Pesos Óptimos
supabase/migrations/ → esquema SQL (aplicado en el proyecto de Supabase)
seed/              → datos iniciales al 05/12/2026 (Excel y JSON)
render.yaml        → Blueprint de Render
```

## Puesta en marcha

1. **Supabase.** Aplica las migraciones de `supabase/migrations` en orden. Ya están aplicadas en el proyecto `dashboard-valoracion-acciones`.
2. **Auth → URL Configuration.** Pon como *Site URL* la URL de Render y agrégala en *Redirect URLs*. Así funcionan los correos de confirmación y de recuperación de contraseña.
3. **Primer usuario.** Regístrate en la app. El primer usuario recibe el rol **admin**. Los siguientes son **lector** hasta que un admin los promueva.
4. **Render.** Crea un *Static Site* desde este repo (o usa el Blueprint `render.yaml`) con publish path `public`.

Para usar otro proyecto de Supabase, cambia `public/js/config.js`. La clave publicable puede estar en el navegador: la protección la dan el login y RLS.
