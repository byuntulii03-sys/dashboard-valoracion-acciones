/* =====================================================================
   Dashboard de Valoración de Acciones — cliente Supabase
   ===================================================================== */
'use strict';

const sb = window.supabase.createClient(window.APP_CONFIG.SUPABASE_URL, window.APP_CONFIG.SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

/* ---------- Definición de columnas ---------- */
const PCT = new Set(['52W_CHANGE','SP500_52W_CHANGE','DISTANCE_52W_HIGH','POSITION_52W','REVENUE_GROWTH','EARNINGS_GROWTH','EARNINGS_QUARTERLY_GROWTH','ROE','ROA','PROFIT_MARGIN','OPERATING_MARGIN','GROSS_MARGIN','EBITDA_MARGIN','FCF_YIELD','EARNINGS_YIELD','PAYOUT_RATIO','UPSIDE_TO_TARGET']);
const PCT_RAW = new Set(['DIVIDEND_YIELD','5Y_AVG_DIVIDEND_YIELD']);
const BIG = new Set(['MARKET_CAP','ENTERPRISE_VALUE','TOTAL_DEBT','TOTAL_CASH','NET_DEBT','OPERATING_CASH_FLOW','FREE_CASH_FLOW','CAPEX']);
const COUNT = new Set(['SHARES_OUTSTANDING','FLOAT_SHARES','AVG_VOLUME','AVG_VOLUME_10D','NUMBER_ANALYSTS']);
const MONEY = new Set(['PRICE','52W_LOW','52W_HIGH','EPS_TRAILING','EPS_FORWARD','EPS_CURRENT_YEAR','EPS_FORWARD_2','EPS_TTM','REVENUE_PER_SHARE','CASH_PER_SHARE','DIVIDEND_RATE','TARGET_LOW','TARGET_MEAN','TARGET_MEDIAN','TARGET_HIGH']);
const TEXT = new Set(['TICKER','NAME','SECTOR','INDUSTRY','COUNTRY','CURRENCY','QUOTE_TYPE','RECOMMENDATION']);
const SIGNED = new Set(['52W_CHANGE','UPSIDE_TO_TARGET','REVENUE_GROWTH','EARNINGS_GROWTH','EARNINGS_QUARTERLY_GROWTH','DISTANCE_52W_HIGH']);
const COMPUTED = new Set(['DISTANCE_52W_HIGH','POSITION_52W','UPSIDE_TO_TARGET','NET_DEBT','FCF_YIELD','EARNINGS_YIELD','SP500_52W_CHANGE']);

const LABELS = {TICKER:'Ticker',NAME:'Nombre',SECTOR:'Sector',INDUSTRY:'Industria',COUNTRY:'País',CURRENCY:'Moneda',QUOTE_TYPE:'Tipo',PRICE:'Precio',MARKET_CAP:'Market cap',ENTERPRISE_VALUE:'Enterprise value',BETA:'Beta',SHARES_OUTSTANDING:'Acciones en circ.',FLOAT_SHARES:'Free float',AVG_VOLUME:'Vol. promedio',AVG_VOLUME_10D:'Vol. prom. 10d','52W_LOW':'Mín. 52s','52W_HIGH':'Máx. 52s','52W_CHANGE':'Var. 52s',SP500_52W_CHANGE:'S&P 500 52s',DISTANCE_52W_HIGH:'Dist. máx. 52s',POSITION_52W:'Posición rango 52s',PE_TRAILING:'P/E trailing',PE_FORWARD:'P/E forward',PEG:'PEG',PB:'P/B',PS:'P/S',EV_REVENUE:'EV/Ventas',EV_EBITDA:'EV/EBITDA',EV_EBIT:'EV/EBIT',EPS_TRAILING:'EPS trailing',EPS_FORWARD:'EPS forward',EPS_CURRENT_YEAR:'EPS año actual',EPS_FORWARD_2:'EPS forward 2',EPS_TTM:'EPS TTM',REVENUE_GROWTH:'Crec. ventas',EARNINGS_GROWTH:'Crec. utilidades',EARNINGS_QUARTERLY_GROWTH:'Crec. util. trim.',REVENUE_PER_SHARE:'Ventas/acción',ROE:'ROE',ROA:'ROA',PROFIT_MARGIN:'Margen neto',OPERATING_MARGIN:'Margen operativo',GROSS_MARGIN:'Margen bruto',EBITDA_MARGIN:'Margen EBITDA',TOTAL_DEBT:'Deuda total',TOTAL_CASH:'Caja total',NET_DEBT:'Deuda neta',DEBT_TO_EQUITY:'Deuda/Patrimonio',NET_DEBT_EBITDA:'Deuda neta/EBITDA',CURRENT_RATIO:'Ratio corriente',QUICK_RATIO:'Prueba ácida',CASH_PER_SHARE:'Caja/acción',OPERATING_CASH_FLOW:'Flujo operativo',FREE_CASH_FLOW:'Flujo de caja libre',CAPEX:'Capex',FCF_YIELD:'FCF yield',EARNINGS_YIELD:'Earnings yield',DIVIDEND_RATE:'Dividendo anual',DIVIDEND_YIELD:'Rend. dividendo',PAYOUT_RATIO:'Payout','5Y_AVG_DIVIDEND_YIELD':'Rend. div. prom. 5a',TARGET_LOW:'Objetivo mín.',TARGET_MEAN:'Objetivo medio',TARGET_MEDIAN:'Objetivo mediana',TARGET_HIGH:'Objetivo máx.',NUMBER_ANALYSTS:'N° analistas',RECOMMENDATION:'Recomendación',RECOMMENDATION_MEAN:'Recom. media',UPSIDE_TO_TARGET:'Upside'};
let REC_ES = {strong_buy:'Compra fuerte',buy:'Compra',hold:'Mantener',underperform:'Bajo rendimiento',sell:'Venta',strong_sell:'Venta fuerte',none:'Sin cobertura'};

const GROUPS = {
  'Resumen':['TICKER','SECTOR','INDUSTRY','PRICE','MARKET_CAP','52W_CHANGE','PE_FORWARD','REVENUE_GROWTH','PROFIT_MARGIN','DIVIDEND_YIELD','RECOMMENDATION','UPSIDE_TO_TARGET'],
  'Mercado':['TICKER','PRICE','MARKET_CAP','ENTERPRISE_VALUE','BETA','AVG_VOLUME','52W_LOW','52W_HIGH','52W_CHANGE','DISTANCE_52W_HIGH','POSITION_52W'],
  'Valoración':['TICKER','PE_TRAILING','PE_FORWARD','PEG','PB','PS','EV_REVENUE','EV_EBITDA','FCF_YIELD','EARNINGS_YIELD','EPS_TRAILING','EPS_FORWARD'],
  'Rentabilidad':['TICKER','REVENUE_GROWTH','EARNINGS_GROWTH','EARNINGS_QUARTERLY_GROWTH','ROE','ROA','GROSS_MARGIN','OPERATING_MARGIN','EBITDA_MARGIN','PROFIT_MARGIN'],
  'Balance y caja':['TICKER','TOTAL_DEBT','TOTAL_CASH','NET_DEBT','DEBT_TO_EQUITY','NET_DEBT_EBITDA','CURRENT_RATIO','QUICK_RATIO','OPERATING_CASH_FLOW','FREE_CASH_FLOW'],
  'Dividendos':['TICKER','DIVIDEND_RATE','DIVIDEND_YIELD','5Y_AVG_DIVIDEND_YIELD','PAYOUT_RATIO','PRICE','SECTOR'],
  'Analistas':['TICKER','PRICE','TARGET_LOW','TARGET_MEAN','TARGET_MEDIAN','TARGET_HIGH','UPSIDE_TO_TARGET','NUMBER_ANALYSTS','RECOMMENDATION','RECOMMENDATION_MEAN']
};
const DETAIL = {
  'Perfil':['SECTOR','INDUSTRY','COUNTRY','CURRENCY','QUOTE_TYPE','BETA'],
  'Mercado':['PRICE','MARKET_CAP','ENTERPRISE_VALUE','SHARES_OUTSTANDING','FLOAT_SHARES','AVG_VOLUME','AVG_VOLUME_10D','52W_CHANGE','SP500_52W_CHANGE','DISTANCE_52W_HIGH'],
  'Múltiplos':['PE_TRAILING','PE_FORWARD','PEG','PB','PS','EV_REVENUE','EV_EBITDA','EV_EBIT','FCF_YIELD','EARNINGS_YIELD'],
  'Utilidad por acción':['EPS_TRAILING','EPS_TTM','EPS_CURRENT_YEAR','EPS_FORWARD','EPS_FORWARD_2','REVENUE_PER_SHARE','CASH_PER_SHARE'],
  'Crecimiento y márgenes':['REVENUE_GROWTH','EARNINGS_GROWTH','EARNINGS_QUARTERLY_GROWTH','GROSS_MARGIN','OPERATING_MARGIN','EBITDA_MARGIN','PROFIT_MARGIN','ROE','ROA'],
  'Balance y caja':['TOTAL_DEBT','TOTAL_CASH','NET_DEBT','DEBT_TO_EQUITY','NET_DEBT_EBITDA','CURRENT_RATIO','QUICK_RATIO','OPERATING_CASH_FLOW','FREE_CASH_FLOW','CAPEX'],
  'Dividendos':['DIVIDEND_RATE','DIVIDEND_YIELD','5Y_AVG_DIVIDEND_YIELD','PAYOUT_RATIO'],
  'Analistas':['TARGET_LOW','TARGET_MEAN','TARGET_MEDIAN','TARGET_HIGH','UPSIDE_TO_TARGET','NUMBER_ANALYSTS','RECOMMENDATION','RECOMMENDATION_MEAN']
};
// Campos editables del formulario (los calculados se derivan en la base de datos)
const FORM = {
  'Mercado':['PRICE','MARKET_CAP','ENTERPRISE_VALUE','BETA','SHARES_OUTSTANDING','FLOAT_SHARES','AVG_VOLUME','AVG_VOLUME_10D','52W_LOW','52W_HIGH','52W_CHANGE'],
  'Múltiplos y EPS':['PE_TRAILING','PE_FORWARD','PEG','PB','PS','EV_REVENUE','EV_EBITDA','EV_EBIT','EPS_TRAILING','EPS_TTM','EPS_CURRENT_YEAR','EPS_FORWARD','EPS_FORWARD_2'],
  'Crecimiento y márgenes':['REVENUE_GROWTH','EARNINGS_GROWTH','EARNINGS_QUARTERLY_GROWTH','REVENUE_PER_SHARE','ROE','ROA','GROSS_MARGIN','OPERATING_MARGIN','EBITDA_MARGIN','PROFIT_MARGIN'],
  'Balance y flujo de caja':['TOTAL_DEBT','TOTAL_CASH','DEBT_TO_EQUITY','NET_DEBT_EBITDA','CURRENT_RATIO','QUICK_RATIO','CASH_PER_SHARE','OPERATING_CASH_FLOW','FREE_CASH_FLOW','CAPEX'],
  'Dividendos':['DIVIDEND_RATE','DIVIDEND_YIELD','5Y_AVG_DIVIDEND_YIELD','PAYOUT_RATIO'],
  'Analistas':['TARGET_LOW','TARGET_MEAN','TARGET_MEDIAN','TARGET_HIGH','NUMBER_ANALYSTS','RECOMMENDATION_MEAN']
};
// Reglas de validación (en unidades almacenadas: los % del formulario se dividen entre 100)
const RULES = {
  PRICE:{req:true,gt:0}, MARKET_CAP:{min:0}, BETA:{min:-10,max:10}, SHARES_OUTSTANDING:{min:0}, FLOAT_SHARES:{min:0},
  AVG_VOLUME:{min:0}, AVG_VOLUME_10D:{min:0}, '52W_LOW':{gt:0}, '52W_HIGH':{gt:0}, '52W_CHANGE':{min:-1},
  PE_TRAILING:{min:0}, PE_FORWARD:{min:0}, PS:{min:0}, REVENUE_GROWTH:{min:-1},
  GROSS_MARGIN:{max:1}, OPERATING_MARGIN:{max:1}, EBITDA_MARGIN:{max:1}, PROFIT_MARGIN:{max:1},
  TOTAL_DEBT:{min:0}, TOTAL_CASH:{min:0}, CURRENT_RATIO:{min:0}, QUICK_RATIO:{min:0}, CASH_PER_SHARE:{min:0},
  DIVIDEND_RATE:{min:0}, DIVIDEND_YIELD:{min:0,max:100}, '5Y_AVG_DIVIDEND_YIELD':{min:0,max:100}, PAYOUT_RATIO:{min:0},
  TARGET_LOW:{gt:0}, TARGET_MEAN:{gt:0}, TARGET_MEDIAN:{gt:0}, TARGET_HIGH:{gt:0},
  NUMBER_ANALYSTS:{min:0,max:500,int:true}, RECOMMENDATION_MEAN:{min:1,max:5}
};
const TICKER_RE = /^[A-Z0-9^][A-Z0-9.\-^=]{0,14}$/;

/* ---------- Utilidades ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf = d => new Intl.NumberFormat('es-PE',{minimumFractionDigits:d,maximumFractionDigits:d});
const isNum = v => typeof v === 'number' && isFinite(v);
function big(v){ if(!isNum(v)) return '—'; const a=Math.abs(v), s=v<0?'-':'';
  if(a>=1e12) return s+'$'+nf(2).format(a/1e12)+' T'; if(a>=1e9) return s+'$'+nf(1).format(a/1e9)+' B';
  if(a>=1e6) return s+'$'+nf(1).format(a/1e6)+' M'; return s+'$'+nf(0).format(a); }
function cnt(v){ if(!isNum(v)) return '—'; const a=Math.abs(v);
  if(a>=1e9) return nf(2).format(v/1e9)+' B'; if(a>=1e6) return nf(1).format(v/1e6)+' M'; if(a>=1e4) return nf(0).format(v/1e3)+' K'; return nf(0).format(v); }
function fmt(k,v){
  if(v===null||v===undefined||v==='') return '—';
  if(k==='RECOMMENDATION') return REC_ES[v]||v;
  if(TEXT.has(k)||!isNum(v)) return String(v);
  if(PCT.has(k)) return nf(1).format(v*100)+'%';
  if(PCT_RAW.has(k)) return nf(2).format(v)+'%';
  if(BIG.has(k)) return big(v);
  if(COUNT.has(k)) return cnt(v);
  if(MONEY.has(k)) return '$'+nf(2).format(v);
  return nf(2).format(v);
}
const cls = (k,v) => (!SIGNED.has(k)||!isNum(v)) ? '' : v>0 ? 'pos' : v<0 ? 'neg' : '';
function median(a){ a=a.filter(isNum).sort((x,y)=>x-y); if(!a.length) return null; const m=Math.floor(a.length/2); return a.length%2?a[m]:(a[m-1]+a[m])/2; }
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const fmtDate = iso => { if(!iso) return ''; const [y,m,d]=String(iso).slice(0,10).split('-'); return `${d}/${m}/${y}`; };
const todayISO = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };

function toast(msg, type='', ms=4000){ const t=$('toast'); t.textContent=msg; t.className='toast '+type; t.style.display='block'; clearTimeout(t._h); t._h=setTimeout(()=>t.style.display='none',ms); }
function loading(on,msg='Cargando…'){ $('loading').hidden=!on; $('loadingMsg').textContent=msg; }
function errMsg(e){
  if(!e) return 'Error desconocido';
  const m = e.message || String(e);
  if(/Failed to fetch|NetworkError/i.test(m)) return 'No se pudo conectar con la base de datos. Revisa tu conexión.';
  if(/JWT expired/i.test(m)) return 'Tu sesión expiró. Vuelve a iniciar sesión.';
  if(/row-level security|permission denied|42501/i.test(m+(e.code||''))) return 'No tienes permisos para esta acción.';
  if(e.code==='23505') return 'Ya existe un registro con ese valor único.';
  if(e.code==='23503' && /portfolio_transactions/i.test(m)) return 'No se puede eliminar: hay usuarios que tienen este instrumento en su portafolio.';
  if(e.code==='23503' && /violates foreign key/i.test(m)) return 'No se puede eliminar: hay registros relacionados que dependen de este.';
  return m;
}
function openModal(html, size=''){ const m=$('modal'); m.className='modal '+size; m.innerHTML=html; $('modalBg').style.display='flex'; m.scrollTop=0; }
function closeModal(){ $('modalBg').style.display='none'; $('modal').innerHTML=''; }
function confirmDialog({title, body, confirmText='Confirmar', danger=false, requireText=null}){
  return new Promise(resolve=>{
    openModal(`<div class="mhead"><h3>${esc(title)}</h3></div>
      <div style="margin-top:12px">${body}</div>
      ${requireText?`<label class="field" style="margin-top:12px">Escribe <b>${esc(requireText)}</b> para confirmar<input id="cfText" autocomplete="off"></label>`:''}
      <div class="mfoot"><button id="cfNo">Cancelar</button><button id="cfYes" class="${danger?'btn-danger':'btn-primary'}" ${requireText?'disabled':''}>${esc(confirmText)}</button></div>`,'sm');
    if(requireText) $('cfText').addEventListener('input',e=>{$('cfYes').disabled=e.target.value.trim()!==requireText;});
    $('cfNo').onclick=()=>{closeModal();resolve(false);};
    $('cfYes').onclick=()=>{closeModal();resolve(true);};
  });
}

/* ---------- Estado ---------- */
const S = { user:null, profile:null, isAdmin:false, snapshots:[], snapshotId:null, data:[], filtered:[],
  catalogs:{sectors:[],industries:[],countries:[],currencies:[],quoteTypes:[],recs:[]},
  group:'Resumen', sortKey:'MARKET_CAP', sortDir:-1, page:0 };
const PAGE = 25; const charts = {};

/* =====================================================================
   AUTENTICACIÓN
   ===================================================================== */
let authMode = 'login';
function setAuthMode(m){
  authMode = m;
  document.querySelectorAll('[data-auth]').forEach(b=>b.classList.toggle('active',b.dataset.auth===m));
  $('nameRow').hidden = m!=='signup'; $('passRow').hidden = m==='reset';
  $('authPass').autocomplete = m==='signup' ? 'new-password' : 'current-password';
  $('authSubmit').textContent = {login:'Ingresar',signup:'Crear cuenta',reset:'Enviar enlace de recuperación'}[m];
  $('authError').textContent='';
}
document.querySelectorAll('[data-auth]').forEach(b=>b.onclick=()=>setAuthMode(b.dataset.auth));
$('authForm').addEventListener('submit', async e=>{
  e.preventDefault();
  const email=$('authEmail').value.trim(), pass=$('authPass').value, name=$('authName').value.trim();
  const errs=[];
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.push('Ingresa un correo válido.');
  if(authMode!=='reset' && pass.length<8) errs.push('La contraseña debe tener al menos 8 caracteres.');
  if(authMode==='signup' && name.length<2) errs.push('Ingresa tu nombre.');
  if(errs.length){ $('authError').textContent=errs.join('\n'); return; }
  $('authSubmit').disabled=true; $('authError').textContent='';
  try{
    if(authMode==='login'){
      const {error}=await sb.auth.signInWithPassword({email,password:pass}); if(error) throw error;
    } else if(authMode==='signup'){
      const {data,error}=await sb.auth.signUp({email,password:pass,options:{data:{full_name:name},emailRedirectTo:location.origin+location.pathname}});
      if(error) throw error;
      if(!data.session){ toast('Cuenta creada. Revisa tu correo para confirmarla y luego ingresa.','',7000); setAuthMode('login'); }
    } else {
      const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname}); if(error) throw error;
      toast('Si el correo existe, te enviamos un enlace para restablecer la contraseña.','',7000);
    }
  }catch(err){
    const m=err.message||'';
    $('authError').textContent = /Invalid login/i.test(m)?'Correo o contraseña incorrectos.':/Email not confirmed/i.test(m)?'Debes confirmar tu correo antes de ingresar.':/already registered/i.test(m)?'Ese correo ya está registrado.':/rate limit|over_email_send/i.test(m+(err.code||''))?'Se alcanzó el límite de envío de correos del servidor. Intenta de nuevo en una hora o pide al administrador que cree tu cuenta.':/only request this after|once every/i.test(m)?'Por seguridad debes esperar un minuto antes de volver a intentarlo.':errMsg(err);
  }finally{ $('authSubmit').disabled=false; }
});

sb.auth.onAuthStateChange((event, session)=>{
  if(event==='PASSWORD_RECOVERY'){ setTimeout(promptNewPassword,50); }
  // No se llama a Supabase dentro del callback (evita bloqueos del cliente)
  if(session?.user && S.user?.id!==session.user.id){ S.user=session.user; setTimeout(startApp,0); }
  if(!session){ S.user=null; window.Portfolio?.reset(); setTimeout(showAuth,0); }
});

function showAuth(){ $('appView').hidden=true; $('authView').hidden=false; closeModal(); }

function promptNewPassword(){
  openModal(`<div class="mhead"><h3>Nueva contraseña</h3></div>
    <label class="field" style="margin-top:12px">Contraseña (mín. 8 caracteres)<input type="password" id="np1" autocomplete="new-password"></label>
    <label class="field" style="margin-top:8px">Repite la contraseña<input type="password" id="np2" autocomplete="new-password"></label>
    <div class="form-error" id="npErr"></div>
    <div class="mfoot"><button class="btn-primary" id="npSave">Guardar</button></div>`,'sm');
  $('npSave').onclick=async()=>{
    const a=$('np1').value,b=$('np2').value;
    if(a.length<8) return $('npErr').textContent='Mínimo 8 caracteres.';
    if(a!==b) return $('npErr').textContent='Las contraseñas no coinciden.';
    const {error}=await sb.auth.updateUser({password:a});
    if(error) return $('npErr').textContent=errMsg(error);
    closeModal(); toast('Contraseña actualizada.');
  };
}

/* =====================================================================
   CARGA DE DATOS
   ===================================================================== */
async function startApp(){
  $('authView').hidden=true; $('appView').hidden=false;
  loading(true,'Cargando perfil…');
  try{
    const {data:prof,error}=await sb.from('profiles').select('*').eq('id',S.user.id).maybeSingle();
    if(error) throw error;
    S.profile=prof; S.isAdmin=prof?.role==='admin';
    $('userEmail').textContent=S.user.email;
    $('userRole').textContent=S.isAdmin?'admin':'lector';
    $('userRole').className='role '+(S.isAdmin?'admin':'');
    document.querySelectorAll('.admin-only').forEach(el=>el.hidden=!S.isAdmin);
    document.querySelectorAll('.reader-only').forEach(el=>el.hidden=S.isAdmin);
    await loadCatalogs();
    await loadSnapshots();
    await loadData();
  }catch(e){ toast(errMsg(e),'error',8000); }
  finally{ loading(false); }
}

async function loadCatalogs(){
  const [sec,ind,cou,cur,qt,rec]=await Promise.all([
    sb.from('sectors').select('id,name').order('name'),
    sb.from('industries').select('id,name,sector_id').order('name'),
    sb.from('countries').select('id,name').order('name'),
    sb.from('currencies').select('code,name').order('code'),
    sb.from('quote_types').select('code,name_es').order('code'),
    sb.from('recommendation_ratings').select('code,label_es,sort_order').order('sort_order')]);
  for(const r of [sec,ind,cou,cur,qt,rec]) if(r.error) throw r.error;
  S.catalogs={sectors:sec.data,industries:ind.data,countries:cou.data,currencies:cur.data,quoteTypes:qt.data,recs:rec.data};
  REC_ES=Object.fromEntries(rec.data.map(r=>[r.code,r.label_es]));
}

async function loadSnapshots(keepId){
  const {data,error}=await sb.from('v_snapshots').select('*').order('as_of_date',{ascending:false});
  if(error) throw error;
  S.snapshots=data;
  const sel=$('snapshotSel');
  sel.innerHTML=data.length?data.map(s=>`<option value="${s.id}">${fmtDate(s.as_of_date)} (${s.instruments})</option>`).join(''):'<option value="">Sin cortes</option>';
  S.snapshotId = (keepId && data.some(s=>s.id===keepId)) ? keepId : (data[0]?.id ?? null);
  sel.value = S.snapshotId ?? '';
}

async function loadData(){
  S.data=[];
  if(S.snapshotId){
    loading(true,'Cargando datos…');
    const step=1000;
    for(let from=0;;from+=step){
      const {data,error}=await sb.from('v_dashboard').select('*').eq('snapshot_id',S.snapshotId).order('TICKER').range(from,from+step-1);
      if(error){ loading(false); throw error; }
      S.data.push(...data); if(data.length<step) break;
    }
    loading(false);
  }
  initFilters(); applyFilters();
  if(window.Portfolio) window.Portfolio.refresh();
}

/* =====================================================================
   DASHBOARD
   ===================================================================== */
function fillSelect(id,key,map){
  const el=$(id), cur=el.value;
  const vals=[...new Set(S.data.map(r=>r[key]).filter(v=>v!==null&&v!==undefined&&v!==''))].sort();
  el.innerHTML='<option value="">Todos</option>'+vals.map(v=>`<option value="${esc(v)}">${esc(map?(map[v]||v):v)}</option>`).join('');
  if(vals.includes(cur)) el.value=cur;
}
function initFilters(){ fillSelect('fSector','SECTOR'); fillSelect('fCountry','COUNTRY'); fillSelect('fType','QUOTE_TYPE'); fillSelect('fRec','RECOMMENDATION',REC_ES); }

// Acciones del portafolio del usuario (módulo Mi Portafolio)
function myTickers(){ return new Set(window.Portfolio?.tickers?.()||[]); }
function updateMineFilter(){
  const n=myTickers().size, sel=$('fMine');
  sel.options[1].textContent=`Solo mi portafolio (${n})`; sel.options[2].textContent=`Excluir mi portafolio (${n})`;
  sel.options[1].disabled=sel.options[2].disabled=!n;
  if(!n&&sel.value){ sel.value=''; }
}
function applyFilters(){
  updateMineFilter();
  const q=$('q').value.trim().toLowerCase(), s=$('fSector').value, c=$('fCountry').value, t=$('fType').value, r=$('fRec').value;
  const mine=$('fMine').value, held=myTickers();
  S.filtered=S.data.filter(d=>(!s||d.SECTOR===s)&&(!c||d.COUNTRY===c)&&(!t||d.QUOTE_TYPE===t)&&(!r||d.RECOMMENDATION===r)&&
    (!mine||(mine==='only')===held.has(d.TICKER))&&
    (!q||[d.TICKER,d.NAME,d.INDUSTRY,d.SECTOR,d.COUNTRY].some(x=>x&&String(x).toLowerCase().includes(q))));
  S.page=0; render();
}

function render(){
  const snap=S.snapshots.find(x=>x.id===S.snapshotId);
  $('subtitle').textContent = snap ? `Datos al ${fmtDate(snap.as_of_date)}${snap.source?' · Fuente: '+snap.source:''} · ${S.data.length} instrumentos` : 'Sin datos cargados';
  $('countLbl').textContent=`Mostrando ${S.filtered.length} de ${S.data.length}`;
  const empty=!S.data.length; $('emptyState').hidden=!empty; $('dashBody').hidden=empty;
  if(empty) return;
  renderKPIs(); renderCharts(); renderTable();
}

function renderKPIs(){
  const f=S.filtered, mc=f.reduce((a,d)=>a+(isNum(d.MARKET_CAP)?d.MARKET_CAP:0),0);
  const pe=median(f.map(d=>d.PE_FORWARD).filter(v=>v>0)), up=median(f.map(d=>d.UPSIDE_TO_TARGET));
  const ch=median(f.map(d=>d['52W_CHANGE'])), sp=(f.find(d=>isNum(d.SP500_52W_CHANGE))||{}).SP500_52W_CHANGE;
  const cov=f.filter(d=>d.RECOMMENDATION&&d.RECOMMENDATION!=='none'), buys=cov.filter(d=>d.RECOMMENDATION==='buy'||d.RECOMMENDATION==='strong_buy').length;
  const dy=median(f.map(d=>d.DIVIDEND_YIELD).filter(v=>v>0));
  const k=[
    ['Instrumentos',nf(0).format(f.length),`${f.filter(d=>d.QUOTE_TYPE==='EQUITY').length} acciones`],
    ['Market cap total',big(mc),'Suma de la selección'],
    ['P/E forward mediano',pe?nf(1).format(pe)+'x':'—','Solo P/E positivos'],
    ['Var. 52s mediana',isNum(ch)?fmt('52W_CHANGE',ch):'—',isNum(sp)?`S&P 500: ${fmt('52W_CHANGE',sp)}`:''],
    ['Upside mediano',isNum(up)?fmt('UPSIDE_TO_TARGET',up):'—','vs. precio objetivo medio'],
    ['Con recomendación de compra',cov.length?nf(0).format(buys/cov.length*100)+'%':'—',`${buys} de ${cov.length} con cobertura`],
    ['Rend. dividendo mediano',dy?nf(2).format(dy)+'%':'—',`${f.filter(d=>d.DIVIDEND_YIELD>0).length} pagan dividendo`]
  ];
  $('kpis').innerHTML=k.map(([l,v,h])=>`<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="h">${esc(h)}</div></div>`).join('');
}

function baseOpts(){
  const t2=css('--text-2'), g=css('--grid');
  return {responsive:true,maintainAspectRatio:false,animation:{duration:250},
    plugins:{legend:{display:false},tooltip:{backgroundColor:css('--text'),titleColor:css('--surface'),bodyColor:css('--surface'),padding:10,cornerRadius:6,displayColors:false}},
    scales:{x:{grid:{color:g},border:{display:false},ticks:{color:t2,font:{size:11}}},y:{grid:{color:g},border:{display:false},ticks:{color:t2,font:{size:11}}}}};
}
function mk(id,cfg){ if(charts[id]) charts[id].destroy(); charts[id]=new Chart($(id),cfg); }

function renderCharts(){
  if(!S.data.length || $('appView').dataset.view==='portfolio') return;
  const s1=css('--s1'), neg=css('--neg'), t2=css('--text-2'), f=S.filtered;
  const bySec={}; f.forEach(d=>{const k=d.SECTOR||'Sin sector'; bySec[k]=(bySec[k]||0)+(isNum(d.MARKET_CAP)?d.MARKET_CAP:0);});
  const sec=Object.entries(bySec).sort((a,b)=>b[1]-a[1]);
  let o=baseOpts(); o.indexAxis='y'; o.scales.x.ticks.callback=v=>big(v); o.scales.y.grid.display=false;
  o.plugins.tooltip.callbacks={label:c=>big(c.raw)};
  o.onClick=(e,el)=>{ if(el.length){ const name=sec[el[0].index][0]; if(name!=='Sin sector'){$('fSector').value=$('fSector').value===name?'':name; applyFilters();} } };
  mk('cSector',{type:'bar',data:{labels:sec.map(x=>x[0]),datasets:[{data:sec.map(x=>x[1]),backgroundColor:s1,borderRadius:4,barPercentage:.7}]},options:o});

  const pts=f.filter(d=>isNum(d.PE_FORWARD)&&d.PE_FORWARD>0&&d.PE_FORWARD<=100&&isNum(d.UPSIDE_TO_TARGET)).map(d=>({x:d.PE_FORWARD,y:d.UPSIDE_TO_TARGET*100,t:d.TICKER}));
  o=baseOpts(); o.scales.x.type='linear'; o.scales.x.title={display:true,text:'P/E forward (x)',color:t2};
  o.scales.y.title={display:true,text:'Upside (%)',color:t2}; o.scales.y.ticks.callback=v=>v+'%';
  o.plugins.tooltip.callbacks={label:c=>`${c.raw.t}: P/E ${nf(1).format(c.raw.x)}x · Upside ${nf(1).format(c.raw.y)}%`};
  o.onClick=(e,el)=>{ if(el.length) openDetail(pts[el[0].index].t); };
  mk('cScatter',{type:'scatter',data:{datasets:[{data:pts,backgroundColor:s1+'b3',borderColor:css('--surface'),borderWidth:1.5,pointRadius:5,pointHoverRadius:8,pointHitRadius:8}]},options:o});

  const w=f.filter(d=>isNum(d['52W_CHANGE'])).sort((a,b)=>b['52W_CHANGE']-a['52W_CHANGE']);
  const sel=w.length<=20?w:[...w.slice(0,10),...w.slice(-10)];
  const sp=(f.find(d=>isNum(d.SP500_52W_CHANGE))||{}).SP500_52W_CHANGE;
  o=baseOpts(); o.scales.y.ticks.callback=v=>v+'%'; o.scales.x.grid.display=false; o.scales.x.ticks.maxRotation=60; o.scales.x.ticks.autoSkip=false;
  o.plugins.tooltip.callbacks={label:c=>`Var. 52s: ${nf(1).format(c.raw)}%`};
  o.onClick=(e,el)=>{ if(el.length) openDetail(sel[el[0].index].TICKER); };
  const spLine={id:'spLine',afterDatasetsDraw(ch){ if(!isNum(sp)) return; const y=ch.scales.y.getPixelForValue(sp*100), a=ch.chartArea, x=ch.ctx;
    x.save(); x.setLineDash([4,4]); x.strokeStyle=t2; x.lineWidth=1.5; x.beginPath(); x.moveTo(a.left,y); x.lineTo(a.right,y); x.stroke();
    x.setLineDash([]); x.fillStyle=t2; x.font='11px system-ui'; x.textAlign='right'; x.fillText('S&P 500 '+nf(1).format(sp*100)+'%',a.right-4,y-5); x.restore(); }};
  mk('c52',{type:'bar',data:{labels:sel.map(d=>d.TICKER),datasets:[{data:sel.map(d=>d['52W_CHANGE']*100),backgroundColor:sel.map(d=>d['52W_CHANGE']>=0?s1:neg),borderRadius:4,barPercentage:.75}]},options:o,plugins:[spLine]});

  const u=f.filter(d=>isNum(d.UPSIDE_TO_TARGET)&&(d.NUMBER_ANALYSTS||0)>=5).sort((a,b)=>b.UPSIDE_TO_TARGET-a.UPSIDE_TO_TARGET).slice(0,15);
  o=baseOpts(); o.indexAxis='y'; o.scales.x.ticks.callback=v=>v+'%'; o.scales.y.grid.display=false;
  o.plugins.tooltip.callbacks={label:c=>{const d=u[c.dataIndex]; return [`Upside: ${nf(1).format(c.raw)}%`,`Precio ${fmt('PRICE',d.PRICE)} → objetivo ${fmt('TARGET_MEAN',d.TARGET_MEAN)}`,`${d.NUMBER_ANALYSTS} analistas · ${REC_ES[d.RECOMMENDATION]||'—'}`];}};
  o.onClick=(e,el)=>{ if(el.length) openDetail(u[el[0].index].TICKER); };
  mk('cUpside',{type:'bar',data:{labels:u.map(d=>d.TICKER),datasets:[{data:u.map(d=>d.UPSIDE_TO_TARGET*100),backgroundColor:u.map(d=>d.UPSIDE_TO_TARGET>=0?s1:neg),borderRadius:4,barPercentage:.7}]},options:o});
}

function renderTable(){
  const cols=GROUPS[S.group], tbl=$('tbl');
  $('tabs').innerHTML=Object.keys(GROUPS).map(g=>`<button class="tab ${g===S.group?'active':''}" data-g="${g}">${g}</button>`).join('');
  const k=S.sortKey, dir=S.sortDir;
  const rows=[...S.filtered].sort((a,b)=>{const x=a[k],y=b[k]; const nx=x==null||x==='', ny=y==null||y==='';
    if(nx&&ny) return 0; if(nx) return 1; if(ny) return -1; return (typeof x==='string'?x.localeCompare(y):x-y)*dir;});
  const pages=Math.max(1,Math.ceil(rows.length/PAGE)); S.page=Math.min(S.page,pages-1);
  const heldSet=myTickers();
  const slice=rows.slice(S.page*PAGE,(S.page+1)*PAGE);
  tbl.tHead.innerHTML='<tr>'+cols.map(c=>`<th class="${TEXT.has(c)?'txt':''}" data-k="${c}">${LABELS[c]||c}${c===k?`<span class="arr">${dir>0?'▲':'▼'}</span>`:''}</th>`).join('')+'</tr>';
  tbl.tBodies[0].innerHTML=slice.map(r=>`<tr data-t="${esc(r.TICKER)}">`+cols.map(c=>{
    let v=esc(fmt(c,r[c])); if(c==='TICKER') v=`<b>${v}</b>${heldSet.has(r.TICKER)?' <span title="En tu portafolio">💼</span>':''}`; if(c==='RECOMMENDATION'&&r[c]) v=`<span class="pill">${v}</span>`;
    return `<td class="${TEXT.has(c)?'txt':''} ${cls(c,r[c])}">${v}</td>`;}).join('')+'</tr>').join('')
    || `<tr><td colspan="${cols.length}" class="txt muted" style="padding:24px">Sin resultados para los filtros seleccionados.</td></tr>`;
  $('pageInfo').textContent=`Página ${S.page+1} de ${pages} · ${rows.length} filas`;
  $('prev').disabled=S.page===0; $('next').disabled=S.page>=pages-1;
}

function openDetail(t){
  const d=S.data.find(x=>x.TICKER===t); if(!d) return;
  const pos=(lo,hi,v)=>isNum(lo)&&isNum(hi)&&isNum(v)&&hi>lo?Math.max(0,Math.min(100,(v-lo)/(hi-lo)*100)):null;
  const p52=pos(d['52W_LOW'],d['52W_HIGH'],d.PRICE);
  const tlo=Math.min(d.TARGET_LOW??Infinity,d.PRICE??Infinity), thi=Math.max(d.TARGET_HIGH??-Infinity,d.PRICE??-Infinity);
  const pT=pos(tlo,thi,d.PRICE), pM=pos(tlo,thi,d.TARGET_MEAN);
  openModal(`
   <div class="mhead">
     <div><h3>${esc(d.TICKER)} <span class="muted" style="font-weight:400;font-size:14px">${esc(d.NAME||d.INDUSTRY||'')}</span></h3>
     <div style="font-size:26px;font-weight:650;margin-top:4px">${fmt('PRICE',d.PRICE)} <span class="${cls('52W_CHANGE',d['52W_CHANGE'])}" style="font-size:14px">${fmt('52W_CHANGE',d['52W_CHANGE'])} en 52s</span></div></div>
     <button data-close>✕</button>
   </div>
   <div class="grid" style="margin:14px 0 0">
     ${p52!==null?`<div class="range"><div class="lab">Rango de 52 semanas</div><div class="bar"><div class="dot" style="left:${p52}%"></div></div><div class="ends"><span>${fmt('PRICE',d['52W_LOW'])}</span><span>${fmt('PRICE',d['52W_HIGH'])}</span></div></div>`:''}
     ${pT!==null&&isNum(d.TARGET_LOW)?`<div class="range"><div class="lab">Precio actual (●) vs. rango de precios objetivo (| = medio)</div><div class="bar"><div class="tick" style="left:${pM}%"></div><div class="dot" style="left:${pT}%"></div></div><div class="ends"><span>${fmt('PRICE',tlo)}</span><span>Medio ${fmt('PRICE',d.TARGET_MEAN)}</span><span>${fmt('PRICE',thi)}</span></div></div>`:''}
   </div>
   <div class="mgrid">${Object.entries(DETAIL).map(([g,ks])=>`<div class="mgroup"><h4>${g}</h4>${ks.map(k=>`<div class="row"><span>${LABELS[k]||k}</span><span class="${cls(k,d[k])}">${esc(fmt(k,d[k]))}</span></div>`).join('')}</div>`).join('')}</div>
   <div class="mfoot"><span class="muted small left">Última modificación: ${d.updated_at?new Date(d.updated_at).toLocaleString('es-PE'):'—'}</span>
     <button id="dPf">💼 Agregar a mi portafolio</button>
     ${S.isAdmin?`<button class="btn-danger" id="dDel">🗑 Eliminar</button><button class="btn-primary" id="dEdit">✎ Editar</button>`:''}
     <button data-close>Cerrar</button></div>`);
  $('dPf').onclick=()=>window.Portfolio.openForm({ticker:d.TICKER});
  if(S.isAdmin){ $('dEdit').onclick=()=>openForm(d); $('dDel').onclick=()=>deleteFlow(d); }
}

/* =====================================================================
   ALTA / EDICIÓN
   ===================================================================== */
function toDisplay(k,v){ if(!isNum(v)) return ''; if(PCT.has(k)) return +(v*100).toPrecision(12); return v; }
function fromDisplay(k,s){ s=String(s).trim().replace(/\s/g,''); if(s==='') return null; s=s.replace(/,/g,'.');
  if(!/^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(s)) return NaN; const n=Number(s); return PCT.has(k)? n/100 : n; }
function unitOf(k){ return PCT.has(k)||PCT_RAW.has(k) ? '%' : (BIG.has(k)||MONEY.has(k)) ? 'USD' : COUNT.has(k)&&k!=='NUMBER_ANALYSTS' ? 'unid.' : ''; }

function openForm(d=null){
  const isNew=!d, C=S.catalogs;
  if(!S.snapshotId){ toast('Primero crea un corte de fecha (menú de usuario → Gestionar cortes).','error'); return; }
  const snap=S.snapshots.find(x=>x.id===S.snapshotId);
  const opt=(arr,val,lab,cur)=>arr.map(x=>`<option value="${esc(x[val])}" ${String(x[val])===String(cur??'')?'selected':''}>${esc(lab(x))}</option>`).join('');
  const numField=k=>{ const r=RULES[k]||{};
    return `<div class="field"><span class="${r.req?'req':''}">${LABELS[k]} <span class="unit">${unitOf(k)}</span></span>
      <input data-k="${k}" inputmode="decimal" value="${d?toDisplay(k,d[k]):''}" autocomplete="off">
      <span class="hint" data-hint="${k}"></span></div>`; };
  openModal(`
    <div class="mhead"><div><h3>${isNew?'Nuevo instrumento':'Editar '+esc(d.TICKER)}</h3>
      <div class="muted small">Corte de fecha: <b>${fmtDate(snap?.as_of_date)}</b> · Los campos con * son obligatorios. Los % se ingresan como porcentaje (12.5 = 12.5%).</div></div>
      <button data-close>✕</button></div>
    <form id="recForm" novalidate>
      <div class="fgroup"><h4>Identificación</h4><div class="fgrid">
        <div class="field"><span class="req">Ticker</span><input data-k="TICKER" value="${esc(d?.TICKER||'')}" ${isNew?'':'readonly'} maxlength="15" style="text-transform:uppercase" autocomplete="off"><span class="hint">${isNew?'Letras, números y . - ^ =':'No editable'}</span></div>
        <div class="field"><span>Nombre</span><input data-k="NAME" value="${esc(d?.NAME||'')}" maxlength="120"><span class="hint"></span></div>
        <div class="field"><span class="req">Tipo</span><select data-k="QUOTE_TYPE">${opt(C.quoteTypes,'code',x=>x.name_es+' ('+x.code+')',d?.QUOTE_TYPE||'EQUITY')}</select><span class="hint"></span></div>
        <div class="field"><span class="req">Moneda</span><select data-k="CURRENCY">${opt(C.currencies,'code',x=>x.code+' – '+x.name,d?.CURRENCY||'USD')}</select><span class="hint"></span></div>
        <div class="field"><span>Sector</span><input data-k="SECTOR" list="dlSector" value="${esc(d?.SECTOR||'')}" maxlength="80"><span class="hint">Elige uno o escribe uno nuevo</span></div>
        <div class="field"><span>Industria</span><input data-k="INDUSTRY" list="dlIndustry" value="${esc(d?.INDUSTRY||'')}" maxlength="120"><span class="hint">Requiere sector</span></div>
        <div class="field"><span>País</span><input data-k="COUNTRY" list="dlCountry" value="${esc(d?.COUNTRY||'')}" maxlength="80"><span class="hint"></span></div>
        <div class="field"><span>Recomendación</span><select data-k="RECOMMENDATION"><option value="">—</option>${opt(C.recs,'code',x=>x.label_es,d?.RECOMMENDATION)}</select><span class="hint"></span></div>
      </div></div>
      ${Object.entries(FORM).map(([g,ks])=>`<div class="fgroup"><h4>${g}</h4><div class="fgrid">${ks.map(numField).join('')}</div></div>`).join('')}
      <datalist id="dlSector">${C.sectors.map(s=>`<option value="${esc(s.name)}">`).join('')}</datalist>
      <datalist id="dlIndustry"></datalist>
      <datalist id="dlCountry">${C.countries.map(s=>`<option value="${esc(s.name)}">`).join('')}</datalist>
      <div class="notice err" id="formErr" hidden></div>
      <div class="mfoot"><span class="muted small left">Upside, deuda neta, FCF yield, earnings yield y posición 52s se calculan automáticamente.</span>
        <button type="button" data-close>Cancelar</button><button type="submit" class="btn-primary" id="saveBtn">${isNew?'Crear':'Guardar cambios'}</button></div>
    </form>`);
  const form=$('recForm');
  const refreshIndustries=()=>{ const sname=form.querySelector('[data-k=SECTOR]').value.trim(); const sec=C.sectors.find(s=>s.name===sname);
    $('dlIndustry').innerHTML=C.industries.filter(i=>!sec||i.sector_id===sec.id).map(i=>`<option value="${esc(i.name)}">`).join(''); };
  form.querySelector('[data-k=SECTOR]').addEventListener('input',refreshIndustries); refreshIndustries();
  form.querySelectorAll('input[inputmode=decimal]').forEach(inp=>{
    const upd=()=>{ const k=inp.dataset.k, v=fromDisplay(k,inp.value), h=form.querySelector(`[data-hint="${k}"]`);
      h.textContent = (isNum(v)&&(BIG.has(k)||COUNT.has(k))&&k!=='NUMBER_ANALYSTS') ? '≈ '+fmt(k,v) : ''; };
    inp.addEventListener('input',()=>{ inp.classList.remove('invalid'); upd(); }); upd();
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    const {payload,errors,fieldErrs}=collectForm(form,isNew);
    form.querySelectorAll('.invalid').forEach(x=>x.classList.remove('invalid'));
    fieldErrs.forEach(k=>form.querySelector(`[data-k="${CSS.escape(k)}"]`)?.classList.add('invalid'));
    if(errors.length){ $('formErr').hidden=false; $('formErr').textContent='Revisa los siguientes campos:\n• '+errors.join('\n• '); $('formErr').scrollIntoView({block:'nearest'}); return; }
    if(isNew && S.data.some(r=>r.TICKER===payload.TICKER)){
      $('formErr').hidden=false; $('formErr').textContent=`${payload.TICKER} ya existe en este corte. Ábrelo desde la tabla para editarlo.`; return; }
    $('saveBtn').disabled=true; $('formErr').hidden=true;
    try{
      const {error}=await sb.rpc('upsert_observation',{p_snapshot_id:S.snapshotId,p:payload});
      if(error) throw error;
      closeModal(); toast(`✓ ${payload.TICKER} ${isNew?'creado':'actualizado'} correctamente.`);
      await loadCatalogs(); await loadSnapshots(S.snapshotId); await loadData();
    }catch(err){ $('formErr').hidden=false; $('formErr').textContent=errMsg(err); $('saveBtn').disabled=false; }
  });
}

function validateRecord(p){
  const errors=[], fieldErrs=[];
  const bad=(k,m)=>{ errors.push(m); fieldErrs.push(k); };
  if(!p.TICKER) bad('TICKER','Ticker: obligatorio.');
  else if(!TICKER_RE.test(p.TICKER)) bad('TICKER','Ticker: formato no válido (máx. 15 caracteres: A-Z, 0-9, . - ^ =).');
  if(p.INDUSTRY && !p.SECTOR) bad('SECTOR','Sector: obligatorio si indicas una industria.');
  if(p.INDUSTRY && p.SECTOR){ const ind=S.catalogs.industries.find(i=>i.name===p.INDUSTRY), sec=S.catalogs.sectors.find(s=>s.name===p.SECTOR);
    if(ind && sec && ind.sector_id!==sec.id) bad('INDUSTRY',`Industria: "${p.INDUSTRY}" pertenece a otro sector.`);
    if(ind && !sec) bad('INDUSTRY',`Industria: "${p.INDUSTRY}" ya existe en otro sector.`); }
  for(const [k,r] of Object.entries(RULES)){
    const v=p[k], L=LABELS[k], sc=PCT.has(k)?100:1, show=x=>nf(0).format(x*sc)+(PCT.has(k)||PCT_RAW.has(k)?'%':'');
    if(Number.isNaN(v)){ bad(k,`${L}: debe ser un número.`); continue; }
    if(v===null||v===undefined){ if(r.req) bad(k,`${L}: obligatorio.`); continue; }
    if(r.gt!==undefined && !(v>r.gt)) bad(k,`${L}: debe ser mayor que ${show(r.gt)}.`);
    if(r.min!==undefined && v<r.min) bad(k,`${L}: no puede ser menor que ${show(r.min)}.`);
    if(r.max!==undefined && v>r.max) bad(k,`${L}: no puede ser mayor que ${show(r.max)}.`);
    if(r.int && !Number.isInteger(v)) bad(k,`${L}: debe ser un número entero.`);
  }
  for(const [k,v] of Object.entries(p)) if(isNum(v) && Math.abs(v)>=1e22) bad(k,`${LABELS[k]||k}: valor demasiado grande.`);
  if(isNum(p['52W_LOW'])&&isNum(p['52W_HIGH'])&&p['52W_LOW']>p['52W_HIGH']) bad('52W_LOW','El mínimo de 52 semanas no puede ser mayor que el máximo.');
  if(isNum(p.TARGET_LOW)&&isNum(p.TARGET_MEAN)&&p.TARGET_LOW>p.TARGET_MEAN) bad('TARGET_LOW','Objetivo mín. no puede superar al objetivo medio.');
  if(isNum(p.TARGET_MEAN)&&isNum(p.TARGET_HIGH)&&p.TARGET_MEAN>p.TARGET_HIGH) bad('TARGET_HIGH','Objetivo medio no puede superar al objetivo máx.');
  if(isNum(p.TARGET_MEDIAN)&&((isNum(p.TARGET_LOW)&&p.TARGET_MEDIAN<p.TARGET_LOW)||(isNum(p.TARGET_HIGH)&&p.TARGET_MEDIAN>p.TARGET_HIGH))) bad('TARGET_MEDIAN','Objetivo mediana debe estar entre el mín. y el máx.');
  return {errors,fieldErrs};
}

function collectForm(form){
  const p={};
  form.querySelectorAll('[data-k]').forEach(el=>{ const k=el.dataset.k;
    if(el.inputMode==='decimal') p[k]=fromDisplay(k,el.value);
    else { const v=el.value.trim(); p[k]=v===''?null:v; } });
  if(p.TICKER) p.TICKER=p.TICKER.toUpperCase();
  const {errors,fieldErrs}=validateRecord(p);
  Object.keys(p).forEach(k=>{ if(Number.isNaN(p[k])) p[k]=null; });
  return {payload:p,errors,fieldErrs};
}

/* =====================================================================
   ELIMINACIÓN
   ===================================================================== */
async function deleteFlow(d){
  const snap=S.snapshots.find(x=>x.id===S.snapshotId);
  const {count}=await sb.from('observations').select('id',{count:'exact',head:true}).eq('instrument_id',d.instrument_id);
  openModal(`<div class="mhead"><h3>Eliminar ${esc(d.TICKER)}</h3><button data-close>✕</button></div>
    <p>¿Qué deseas eliminar?</p>
    <div class="notice"><b>Quitar del corte ${fmtDate(snap?.as_of_date)}</b><br><span class="muted">Borra solo los datos de este instrumento en esta fecha. El instrumento y sus otros cortes se conservan.</span>
      <div style="margin-top:8px"><button id="delObs">Quitar de este corte</button></div></div>
    <div class="notice warn"><b>Eliminar el instrumento por completo</b><br><span class="muted">Borra ${esc(d.TICKER)} y sus datos en <b>${count??'?'}</b> corte(s). No se puede deshacer.</span>
      <div style="margin-top:8px"><button class="btn-danger" id="delInst">Eliminar instrumento</button></div></div>
    <div class="mfoot"><button data-close>Cancelar</button></div>`,'sm');
  $('delObs').onclick=async()=>{
    if(!await confirmDialog({title:'Confirmar',body:`Se quitarán los datos de <b>${esc(d.TICKER)}</b> del corte ${fmtDate(snap?.as_of_date)}.`,confirmText:'Quitar',danger:true})) return;
    await runDelete(()=>sb.from('observations').delete().eq('id',d.observation_id).select('id'),`${d.TICKER} quitado del corte.`);
  };
  $('delInst').onclick=async()=>{
    if(!await confirmDialog({title:'Eliminar instrumento',body:`Esta acción elimina <b>${esc(d.TICKER)}</b> y todo su historial.`,confirmText:'Eliminar definitivamente',danger:true,requireText:d.TICKER})) return;
    await runDelete(()=>sb.from('instruments').delete().eq('id',d.instrument_id).select('id'),`${d.TICKER} eliminado.`);
  };
}
async function runDelete(fn,okMsg){
  loading(true,'Eliminando…');
  try{ const {data,error}=await fn(); if(error) throw error;
    if(!data||!data.length) throw new Error('No se eliminó ningún registro (puede que ya no exista o no tengas permisos).');
    toast('✓ '+okMsg); await loadSnapshots(S.snapshotId); await loadData();
  }catch(e){ toast(errMsg(e),'error',7000); } finally{ loading(false); }
}

/* =====================================================================
   IMPORTACIÓN
   ===================================================================== */
function normalizeRows(rows){
  return rows.map(r=>{ const o={}; for(const [k,v] of Object.entries(r)){ const key=String(k).trim().toUpperCase().replace(/\s+/g,'_');
      let val=v; if(typeof val==='string'){ const s=val.trim();
        if(s===''||/^(nan|null|n\/a|-)$/i.test(s)) val=null;
        else if(!TEXT.has(key)&&/^-?[\d,]*\.?\d+(e[-+]?\d+)?$/i.test(s)) val=Number(s.replace(/,/g,'')); else val=s; }
      if(typeof val==='number'&&!isFinite(val)) val=null;
      o[key]=val; }
    if(o.TICKER) o.TICKER=String(o.TICKER).trim().toUpperCase();
    if(o.RECOMMENDATION) o.RECOMMENDATION=String(o.RECOMMENDATION).trim().toLowerCase();
    if(o.QUOTE_TYPE) o.QUOTE_TYPE=String(o.QUOTE_TYPE).trim().toUpperCase();
    if(o.CURRENCY) o.CURRENCY=String(o.CURRENCY).trim().toUpperCase();
    return o; }).filter(r=>Object.values(r).some(v=>v!==null));
}
function validateImport(rows){
  const errs=[], seen=new Set(), C=S.catalogs;
  const qts=new Set(C.quoteTypes.map(x=>x.code)), curs=new Set(C.currencies.map(x=>x.code)), recs=new Set(C.recs.map(x=>x.code));
  const indSec={}; // consistencia industria→sector dentro del archivo
  rows.forEach((r,i)=>{
    const L=`Fila ${i+2}${r.TICKER?' ('+r.TICKER+')':''}`;
    if(r.TICKER && seen.has(r.TICKER)) errs.push(`${L}: ticker duplicado en el archivo.`); seen.add(r.TICKER);
    if(r.QUOTE_TYPE && !qts.has(r.QUOTE_TYPE)) errs.push(`${L}: tipo "${r.QUOTE_TYPE}" no existe en el catálogo.`);
    if(r.CURRENCY && !curs.has(r.CURRENCY)) errs.push(`${L}: moneda "${r.CURRENCY}" no existe en el catálogo.`);
    if(r.RECOMMENDATION && !recs.has(r.RECOMMENDATION)) errs.push(`${L}: recomendación "${r.RECOMMENDATION}" no válida.`);
    if(r.INDUSTRY && r.SECTOR){ if(indSec[r.INDUSTRY] && indSec[r.INDUSTRY]!==r.SECTOR) errs.push(`${L}: la industria "${r.INDUSTRY}" aparece con dos sectores distintos.`); indSec[r.INDUSTRY]=r.SECTOR; }
    const num={}; for(const k of Object.keys(RULES)) num[k]=r[k]===undefined?null:(typeof r[k]==='number'||r[k]===null?r[k]:NaN);
    const {errors}=validateRecord({...r,...num});
    errors.forEach(e=>errs.push(`${L}: ${e}`));
  });
  return errs;
}
function guessDate(n){ const m=String(n).match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})/); return m?`${m[1]}-${m[2]}-${m[3]}`:null; }

function openImport(){
  let parsed=null, fileName='';
  openModal(`<div class="mhead"><h3>Importar datos a la base de datos</h3><button data-close>✕</button></div>
    <p class="muted small" style="margin-top:8px">Archivo .xlsx, .xls o .csv con las columnas del reporte (TICKER, SECTOR, PRICE, MARKET_CAP…). La carga es atómica: si una fila falla, no se guarda nada.</p>
    <div class="fgrid" style="margin-top:12px">
      <label class="field"><span class="req">Fecha de los datos</span><input type="date" id="imDate" max="2100-12-31"></label>
      <label class="field"><span>Fuente</span><input id="imSource" maxlength="200" placeholder="Nombre del archivo"></label>
      <label class="field"><span>Modo</span><select id="imMode"><option value="merge">Agregar / actualizar</option><option value="replace">Reemplazar el corte completo</option></select></label>
    </div>
    <div class="drop" id="drop">Arrastra el archivo aquí o haz clic para seleccionarlo<input type="file" id="imFile" accept=".xlsx,.xls,.csv" hidden></div>
    <div id="imInfo"></div>
    <div class="mfoot"><button data-close>Cancelar</button><button class="btn-primary" id="imGo" disabled>Importar</button></div>`,'sm');
  const drop=$('drop'), file=$('imFile');
  drop.onclick=()=>file.click();
  ['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('over');}));
  ['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('over');}));
  drop.addEventListener('drop',e=>handle(e.dataTransfer.files[0]));
  file.onchange=e=>handle(e.target.files[0]);
  $('imMode').onchange=()=>showInfo();
  function showInfo(errs=[]){
    if(!parsed) return;
    const date=$('imDate').value, exists=S.snapshots.find(s=>s.as_of_date===date), mode=$('imMode').value;
    $('imInfo').innerHTML=`<div class="notice"><b>${esc(fileName)}</b>: ${parsed.length} filas válidas para cargar.
      ${exists?`<br>Ya existe un corte del ${fmtDate(date)} con ${exists.instruments} instrumentos: ${mode==='replace'?'<b>se quitarán los que no estén en el archivo</b>':'se actualizarán los existentes y se agregarán los nuevos'}.`:date?`<br>Se creará el corte del ${fmtDate(date)}.`:''}</div>
      ${errs.length?`<div class="notice err">Se encontraron ${errs.length} problema(s). Corrige el archivo y vuelve a intentarlo:\n${esc(errs.slice(0,30).join('\n'))}${errs.length>30?'\n…':''}</div>`:''}`;
    $('imGo').disabled=!!errs.length||!date;
  }
  $('imDate').oninput=()=>{ if(parsed) showInfo(validateImport(parsed)); };
  function handle(f){
    if(!f) return;
    if(f.size>15*1024*1024){ toast('El archivo supera 15 MB.','error'); return; }
    fileName=f.name; const reader=new FileReader();
    reader.onload=e=>{
      try{
        const wb=XLSX.read(new Uint8Array(e.target.result),{type:'array'});
        const rows=normalizeRows(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:null}));
        if(!rows.length) throw new Error('El archivo está vacío.');
        if(!('TICKER' in rows[0])||!('PRICE' in rows[0])) throw new Error('Faltan columnas obligatorias: TICKER y PRICE.');
        if(rows.length>5000) throw new Error('Máximo 5000 filas por importación.');
        parsed=rows;
        if(!$('imDate').value) $('imDate').value=guessDate(f.name)||todayISO();
        if(!$('imSource').value) $('imSource').value=f.name;
        drop.firstChild.textContent=`📄 ${f.name} — clic para cambiar`;
        showInfo(validateImport(rows));
      }catch(err){ parsed=null; $('imGo').disabled=true; $('imInfo').innerHTML=`<div class="notice err">${esc(err.message)}</div>`; }
    };
    reader.readAsArrayBuffer(f);
  }
  $('imGo').onclick=async()=>{
    const date=$('imDate').value, mode=$('imMode').value, exists=S.snapshots.find(s=>s.as_of_date===date);
    if(mode==='replace'&&exists&&!await confirmDialog({title:'Reemplazar corte',body:`Se reemplazará el contenido del corte del <b>${fmtDate(date)}</b>. Los instrumentos que no estén en el archivo se quitarán de ese corte.`,confirmText:'Reemplazar',danger:true})) return;
    loading(true,`Importando ${parsed.length} registros…`);
    try{
      const {data,error}=await sb.rpc('import_snapshot',{p_as_of_date:date,p_rows:parsed,p_source:$('imSource').value.trim()||null,p_replace:mode==='replace'});
      if(error) throw error;
      closeModal(); toast(`✓ ${data.rows} registros importados al corte ${fmtDate(date)}${data.removed?` · ${data.removed} quitados`:''}.`,'',6000);
      await loadCatalogs(); await loadSnapshots(data.snapshot_id); await loadData();
    }catch(e){ toast('Error al importar: '+errMsg(e),'error',9000); }
    finally{ loading(false); }
  };
}

/* =====================================================================
   CORTES DE FECHA, USUARIOS Y AUDITORÍA (solo admin)
   ===================================================================== */
function openSnapshots(){
  const rows=S.snapshots.map(s=>`<tr><td>${fmtDate(s.as_of_date)}</td><td>${esc(s.source||'—')}</td><td>${s.instruments}</td><td>${isNum(s.benchmark_52w_change)?fmt('SP500_52W_CHANGE',s.benchmark_52w_change):'—'}</td>
    <td><button data-edit="${s.id}">Editar</button> <button class="btn-danger" data-del="${s.id}">Eliminar</button></td></tr>`).join('');
  openModal(`<div class="mhead"><h3>Cortes de fecha</h3><button data-close>✕</button></div>
    <p class="muted small">Cada corte agrupa los datos de una fecha. Eliminar un corte borra todos sus datos, pero no los instrumentos.</p>
    <div class="table-wrap" style="max-height:360px"><table class="list-table"><thead><tr><th>Fecha</th><th>Fuente</th><th>Instrumentos</th><th>S&amp;P 500 52s</th><th></th></tr></thead><tbody>${rows||'<tr><td colspan="5" class="muted">Sin cortes</td></tr>'}</tbody></table></div>
    <div class="mfoot"><button data-close>Cerrar</button><button class="btn-primary" id="snNew">＋ Nuevo corte</button></div>`);
  $('snNew').onclick=()=>snapshotForm();
  $('modal').querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>snapshotForm(S.snapshots.find(s=>s.id==b.dataset.edit)));
  $('modal').querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{
    const s=S.snapshots.find(x=>x.id==b.dataset.del), d=fmtDate(s.as_of_date);
    if(!await confirmDialog({title:'Eliminar corte',body:`Se eliminará el corte del <b>${d}</b> con <b>${s.instruments}</b> registros. No se puede deshacer.`,confirmText:'Eliminar corte',danger:true,requireText:d})) return;
    await runDelete(()=>sb.from('snapshots').delete().eq('id',s.id).select('id'),`Corte ${d} eliminado.`);
  });
}
function snapshotForm(s=null){
  openModal(`<div class="mhead"><h3>${s?'Editar corte':'Nuevo corte de fecha'}</h3><button data-close>✕</button></div>
    <form id="snForm" novalidate><div class="fgrid" style="margin-top:12px">
      <label class="field"><span class="req">Fecha</span><input type="date" id="snDate" value="${s?.as_of_date||todayISO()}"></label>
      <label class="field"><span>Fuente</span><input id="snSource" maxlength="200" value="${esc(s?.source||'')}"></label>
      <label class="field"><span>Var. 52s del S&amp;P 500 <span class="unit">%</span></span><input id="snBench" inputmode="decimal" value="${isNum(s?.benchmark_52w_change)?+(s.benchmark_52w_change*100).toPrecision(10):''}"></label>
    </div>
    <label class="field" style="margin-top:10px"><span>Notas</span><textarea id="snNotes" rows="3" maxlength="1000">${esc(s?.notes||'')}</textarea></label>
    <div class="form-error" id="snErr"></div>
    ${!s&&S.snapshotId?`<label class="inline" style="margin-top:8px"><input type="checkbox" id="snCopy"> Copiar los datos del corte actual como punto de partida</label>`:''}
    <div class="mfoot"><button type="button" id="snBack">Volver</button><button type="submit" class="btn-primary">${s?'Guardar':'Crear'}</button></div></form>`,'sm');
  $('snBack').onclick=openSnapshots;
  $('snForm').onsubmit=async e=>{
    e.preventDefault();
    const date=$('snDate').value, b=fromDisplay('SP500_52W_CHANGE',$('snBench').value);
    if(!date) return $('snErr').textContent='La fecha es obligatoria.';
    if(Number.isNaN(b)) return $('snErr').textContent='La variación del S&P 500 debe ser un número.';
    if(isNum(b)&&b<=-1) return $('snErr').textContent='La variación del S&P 500 debe ser mayor que -100%.';
    if(S.snapshots.some(x=>x.as_of_date===date&&x.id!==s?.id)) return $('snErr').textContent='Ya existe un corte con esa fecha.';
    const row={as_of_date:date,source:$('snSource').value.trim()||null,benchmark_52w_change:b,notes:$('snNotes').value.trim()||null};
    loading(true,'Guardando…');
    try{
      if(s){ const {error}=await sb.from('snapshots').update(row).eq('id',s.id); if(error) throw error; }
      else{
        const copy=$('snCopy')?.checked;
        if(copy){ const rows=S.data.map(r=>{const o={...r}; ['observation_id','snapshot_id','as_of_date','instrument_id','updated_at',...COMPUTED].forEach(k=>delete o[k]); return o;});
          const {error}=await sb.rpc('import_snapshot',{p_as_of_date:date,p_rows:rows,p_source:row.source,p_benchmark_52w_change:b});
          if(error) throw error;
          if(row.notes){ await sb.from('snapshots').update({notes:row.notes}).eq('as_of_date',date); }
        } else { const {error}=await sb.from('snapshots').insert(row); if(error) throw error; }
      }
      const {data:ns}=await sb.from('snapshots').select('id').eq('as_of_date',date).single();
      toast('✓ Corte guardado.'); await loadSnapshots(ns?.id); await loadData(); openSnapshots();
    }catch(err){ $('snErr').textContent=errMsg(err); } finally{ loading(false); }
  };
}

async function openUsers(){
  loading(true);
  const {data,error}=await sb.from('profiles').select('id,email,full_name,role,created_at').order('created_at');
  loading(false); if(error) return toast(errMsg(error),'error');
  openModal(`<div class="mhead"><h3>Usuarios y roles</h3><button data-close>✕</button></div>
    <p class="muted small">Los usuarios nuevos se registran como lectores. No puedes cambiar tu propio rol y siempre debe quedar al menos un administrador.</p>
    <div class="table-wrap" style="max-height:420px"><table class="list-table"><thead><tr><th>Nombre</th><th>Correo</th><th>Alta</th><th>Rol</th></tr></thead><tbody>
    ${data.map(u=>`<tr><td>${esc(u.full_name||'—')}</td><td>${esc(u.email)}</td><td>${new Date(u.created_at).toLocaleDateString('es-PE')}</td>
      <td><select data-uid="${u.id}" ${u.id===S.user.id?'disabled title="No puedes cambiar tu propio rol"':''}>
        <option value="lector" ${u.role==='lector'?'selected':''}>Lector</option><option value="admin" ${u.role==='admin'?'selected':''}>Administrador</option></select></td></tr>`).join('')}
    </tbody></table></div><div class="mfoot"><button data-close>Cerrar</button></div>`);
  $('modal').querySelectorAll('[data-uid]').forEach(sel=>sel.onchange=async()=>{
    const prev=sel.value==='admin'?'lector':'admin', u=data.find(x=>x.id===sel.dataset.uid);
    if(!await confirmDialog({title:'Cambiar rol',body:`¿Cambiar el rol de <b>${esc(u.email)}</b> a <b>${sel.value==='admin'?'Administrador':'Lector'}</b>?`})){ openUsers(); return; }
    const {error}=await sb.rpc('set_user_role',{p_user_id:u.id,p_role:sel.value});
    if(error){ toast(errMsg(error),'error',6000); sel.value=prev; } else toast('✓ Rol actualizado.');
    openUsers();
  });
}

async function openAudit(table=''){
  loading(true);
  let q=sb.from('audit_log').select('id,table_name,record_id,action,old_data,new_data,changed_by,changed_at').order('changed_at',{ascending:false}).limit(200);
  if(table) q=q.eq('table_name',table);
  const [{data,error},{data:users}]=await Promise.all([q,sb.from('profiles').select('id,email')]);
  loading(false); if(error) return toast(errMsg(error),'error');
  const who=id=>users?.find(u=>u.id===id)?.email||(id?'usuario eliminado':'sistema');
  const diff=r=>{ if(r.action!=='UPDATE') return esc((r.new_data||r.old_data)?.ticker||(r.new_data||r.old_data)?.name||(r.new_data||r.old_data)?.as_of_date||'');
    const ch=Object.keys(r.new_data||{}).filter(k=>!['updated_at','updated_by'].includes(k)&&JSON.stringify(r.new_data[k])!==JSON.stringify(r.old_data?.[k]));
    return esc(ch.slice(0,4).map(k=>`${k}: ${r.old_data?.[k]??'∅'} → ${r.new_data[k]??'∅'}`).join(' · ')+(ch.length>4?' …':'')); };
  const tables=['instruments','snapshots','observations','market_data','valuation_metrics','fundamentals','dividends','analyst_consensus','sectors','industries','countries','profiles'];
  openModal(`<div class="mhead"><h3>Historial de cambios</h3><button data-close>✕</button></div>
    <label class="inline" style="margin:10px 0">Tabla <select id="auTable"><option value="">Todas</option>${tables.map(t=>`<option ${t===table?'selected':''}>${t}</option>`).join('')}</select> <span class="muted">Últimos 200 movimientos</span></label>
    <div class="table-wrap" style="max-height:480px"><table class="list-table"><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Tabla</th><th>ID</th><th>Detalle</th></tr></thead><tbody>
    ${data.map(r=>`<tr><td>${new Date(r.changed_at).toLocaleString('es-PE')}</td><td>${esc(who(r.changed_by))}</td><td>${{INSERT:'Alta',UPDATE:'Cambio',DELETE:'Baja'}[r.action]}</td><td>${r.table_name}</td><td>${esc(r.record_id)}</td><td style="white-space:normal;max-width:380px">${diff(r)}</td></tr>`).join('')||'<tr><td colspan="6" class="muted">Sin movimientos</td></tr>'}
    </tbody></table></div><div class="mfoot"><button data-close>Cerrar</button></div>`);
  $('auTable').onchange=e=>openAudit(e.target.value);
}

/* =====================================================================
   EXPORTAR
   ===================================================================== */
function exportCSV(){
  const cols=Object.keys(LABELS), e=v=>v==null?'':/[",\n;]/.test(String(v))?`"${String(v).replace(/"/g,'""')}"`:v;
  const csv=[cols.join(','),...S.filtered.map(r=>cols.map(c=>e(r[c])).join(','))].join('\n');
  const snap=S.snapshots.find(x=>x.id===S.snapshotId);
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8'}));
  a.download=`valoracion_${snap?.as_of_date||'datos'}.csv`; a.click(); URL.revokeObjectURL(a.href);
}

/* =====================================================================
   EVENTOS
   ===================================================================== */
$('q').addEventListener('input',applyFilters);
['fSector','fCountry','fType','fRec','fMine'].forEach(id=>$(id).addEventListener('change',applyFilters));
$('resetBtn').onclick=()=>{['q','fSector','fCountry','fType','fRec','fMine'].forEach(id=>$(id).value=''); applyFilters();};
$('snapshotSel').onchange=async e=>{ S.snapshotId=Number(e.target.value)||null; try{ await loadData(); }catch(err){ toast(errMsg(err),'error'); } };
$('tabs').addEventListener('click',e=>{const g=e.target.dataset.g; if(g){S.group=g; if(!GROUPS[g].includes(S.sortKey)){S.sortKey=GROUPS[g][1];S.sortDir=-1;} S.page=0; renderTable();}});
$('tbl').tHead.addEventListener('click',e=>{const th=e.target.closest('th'); if(!th) return; const k=th.dataset.k; if(k===S.sortKey) S.sortDir*=-1; else {S.sortKey=k; S.sortDir=TEXT.has(k)?1:-1;} renderTable();});
$('tbl').tBodies[0].addEventListener('click',e=>{const tr=e.target.closest('tr'); if(tr&&tr.dataset.t) openDetail(tr.dataset.t);});
$('prev').onclick=()=>{S.page--;renderTable();}; $('next').onclick=()=>{S.page++;renderTable();};
$('modalBg').addEventListener('click',e=>{ if(e.target===$('modalBg')||e.target.closest('[data-close]')) closeModal(); });
document.addEventListener('keydown',e=>{ if(e.key==='Escape') closeModal(); });
$('exportBtn').onclick=exportCSV;
$('newBtn').onclick=()=>openForm();
$('importBtn').onclick=openImport;
$('userBtn').onclick=e=>{ e.stopPropagation(); $('userMenu').hidden=!$('userMenu').hidden; };
document.addEventListener('click',()=>$('userMenu').hidden=true);
$('userMenu').addEventListener('click',async e=>{ const a=e.target.dataset.act; if(!a) return; $('userMenu').hidden=true;
  if(a==='logout'){ await sb.auth.signOut(); }
  if(a==='snapshots') openSnapshots(); if(a==='users') openUsers(); if(a==='audit') openAudit(); });
$('themeBtn').onclick=()=>{const r=document.documentElement; const dark=r.dataset.theme?r.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches; r.dataset.theme=dark?'light':'dark'; try{localStorage.setItem('theme',r.dataset.theme);}catch(_){} renderCharts(); window.Portfolio?.renderCharts();};
try{ const t=localStorage.getItem('theme'); if(t) document.documentElement.dataset.theme=t; }catch(_){}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{renderCharts(); window.Portfolio?.renderCharts();});

(async()=>{ const {data:{session}}=await sb.auth.getSession(); if(!session) showAuth(); })();
