/* =====================================================================
   Comparador de Acciones
   Módulo independiente: reutiliza el cliente Supabase (sb), el estado
   global (S) y los componentes de app.js (openModal, mk, baseOpts, fmt,
   LABELS, DETAIL…) sin modificarlos.
   ===================================================================== */
'use strict';
(function(){
  const MAX = 6;
  // Paleta categórica validada (orden fijo; el color sigue a la empresa, no a su posición)
  const PALETTE = { light:['#257de0','#f47230','#00b894','#f2a600','#ee7fac','#008a17'],
                    dark: ['#338ced','#e76624','#00a888','#d28e05','#e24d8b','#0aac23'] };
  // dir: 1 = mayor es mejor, -1 = menor es mejor, 0 = informativo. pos: solo valores > 0 entran al ranking
  const METRICS = [
    {k:'PRICE',cat:'Mercado',dir:0},
    {k:'MARKET_CAP',cat:'Mercado',dir:1,label:'Capitalización bursátil',hint:'escala'},
    {k:'52W_CHANGE',cat:'Mercado',dir:1},
    {k:'BETA',cat:'Mercado',dir:-1,hint:'menor = menos volátil'},
    {k:'PE_FORWARD',cat:'Valoración',dir:-1,pos:true,hint:'menor = más barata'},
    {k:'PEG',cat:'Valoración',dir:-1,pos:true},
    {k:'EV_EBITDA',cat:'Valoración',dir:-1,pos:true},
    {k:'FCF_YIELD',cat:'Valoración',dir:1},
    {k:'REVENUE_GROWTH',cat:'Crecimiento',dir:1},
    {k:'EARNINGS_GROWTH',cat:'Crecimiento',dir:1},
    {k:'PROFIT_MARGIN',cat:'Rentabilidad',dir:1},
    {k:'OPERATING_MARGIN',cat:'Rentabilidad',dir:1},
    {k:'ROE',cat:'Rentabilidad',dir:1},
    {k:'ROA',cat:'Rentabilidad',dir:1},
    {k:'DEBT_TO_EQUITY',cat:'Solidez financiera',dir:-1,pos:true,hint:'menor = menos deuda'},
    {k:'CURRENT_RATIO',cat:'Solidez financiera',dir:1},
    {k:'DIVIDEND_YIELD',cat:'Dividendos',dir:1},
    {k:'PAYOUT_RATIO',cat:'Dividendos',dir:0},
    {k:'UPSIDE_TO_TARGET',cat:'Analistas',dir:1,label:'Potencial (upside)'},
    {k:'RECOMMENDATION_MEAN',cat:'Analistas',dir:-1,hint:'1 = compra fuerte, 5 = venta'},
    {k:'NUMBER_ANALYSTS',cat:'Analistas',dir:0}
  ];
  const CATS = ['Valoración','Crecimiento','Rentabilidad','Solidez financiera','Dividendos','Analistas','Mercado'];
  const PCT_CHART = ['REVENUE_GROWTH','PROFIT_MARGIN','ROE','DIVIDEND_YIELD','52W_CHANGE','UPSIDE_TO_TARGET'];

  const C = { snapshotId:null, rows:[], byTicker:new Map(), tickers:[], slots:{}, loadedFor:null, active:-1, results:[] };
  const label = m => m.label || LABELS[m.k] || m.k;
  const storeKey = () => 'cmp:'+(S.user?.id||'anon');
  const isDark = () => { const r=document.documentElement.dataset.theme; return r ? r==='dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
  const color = t => PALETTE[isDark()?'dark':'light'][C.slots[t]??0];
  const isVisible = () => $('appView').dataset.view==='compare';
  const pctVal = (k,v) => !isNum(v) ? null : k==='DIVIDEND_YIELD' ? v : v*100;   // para gráficos en %
  const nameOf = r => r.NAME || r.INDUSTRY || r.QUOTE_TYPE || '';

  /* ---------- Persistencia de la selección (por usuario, en este navegador) ---------- */
  function save(){ try{ localStorage.setItem(storeKey(),JSON.stringify({t:C.tickers,s:C.slots})); }catch(_){} }
  function restore(){ try{ const o=JSON.parse(localStorage.getItem(storeKey())||'null'); if(o){ C.tickers=o.t||[]; C.slots=o.s||{}; } }catch(_){} }

  /* ---------- Datos: se leen de la plataforma (v_dashboard) para el corte elegido ---------- */
  async function load(snapshotId){
    if(!snapshotId){ C.rows=[]; C.byTicker=new Map(); return; }
    loading(true,'Cargando datos para comparar…');
    try{
      const {data,error}=await sb.from('v_dashboard').select('*').eq('snapshot_id',snapshotId).order('TICKER').range(0,9999);
      if(error) throw error;
      C.rows=data; C.byTicker=new Map(data.map(r=>[r.TICKER,r])); C.loadedFor=snapshotId;
    }finally{ loading(false); }
  }
  async function enter(){
    if(!S.user) return;
    if(C.loadedFor===null) restore();
    const sel=$('cmpSnapshot'), prev=C.snapshotId;
    sel.innerHTML=S.snapshots.map(s=>`<option value="${s.id}">${fmtDate(s.as_of_date)} (${s.instruments})</option>`).join('')||'<option value="">Sin cortes</option>';
    C.snapshotId = S.snapshots.some(s=>s.id===prev) ? prev : (S.snapshots[0]?.id ?? null);
    sel.value=C.snapshotId??'';
    try{ await load(C.snapshotId); }catch(e){ toast(errMsg(e),'error'); }   // se recarga al entrar: refleja cambios recientes
    render();
  }

  /* ---------- Selección ---------- */
  function add(t){
    t=String(t).toUpperCase();
    if(C.tickers.includes(t)) return toast(`${t} ya está en la comparación.`);
    if(C.tickers.length>=MAX) return toast(`Puedes comparar hasta ${MAX} acciones. Quita una para agregar otra.`,'error');
    if(!C.byTicker.has(t)) return toast(`${t} no tiene datos en este corte.`,'error');
    const used=new Set(C.tickers.map(x=>C.slots[x]));
    if(C.slots[t]===undefined||used.has(C.slots[t])) C.slots[t]=[0,1,2,3,4,5].find(i=>!used.has(i));
    C.tickers.push(t); save(); render();
  }
  function remove(t){ C.tickers=C.tickers.filter(x=>x!==t); delete C.slots[t]; save(); render(); }

  /* ---------- Buscador ---------- */
  function search(q){
    q=q.trim().toLowerCase(); if(!q) return [];
    const score=r=>{ const t=r.TICKER.toLowerCase(); if(t===q) return 0; if(t.startsWith(q)) return 1;
      if((r.NAME||'').toLowerCase().includes(q)) return 2; if(t.includes(q)) return 3;
      if([r.INDUSTRY,r.SECTOR,r.COUNTRY].some(x=>x&&x.toLowerCase().includes(q))) return 4; return 9; };
    return C.rows.map(r=>[score(r),r]).filter(x=>x[0]<9).sort((a,b)=>a[0]-b[0]||(b[1].MARKET_CAP||0)-(a[1].MARKET_CAP||0)).slice(0,12).map(x=>x[1]);
  }
  function showResults(){
    const box=$('cmpResults'), q=$('cmpSearch').value;
    C.results=search(q); C.active=C.results.length?0:-1;
    if(!q.trim()){ box.hidden=true; $('cmpSearch').setAttribute('aria-expanded','false'); return; }
    box.innerHTML=C.results.map((r,i)=>{ const inSel=C.tickers.includes(r.TICKER);
      return `<div class="opt ${i===C.active?'active':''} ${inSel?'disabled':''}" role="option" data-t="${esc(r.TICKER)}" aria-selected="${i===C.active}">
        <span><b>${esc(r.TICKER)}</b> <small>${esc(nameOf(r))}${r.SECTOR?' · '+esc(r.SECTOR):''}</small></span>
        <span>${inSel?'<small>agregada</small>':`${fmt('PRICE',r.PRICE)} <small>${big(r.MARKET_CAP)}</small>`}</span></div>`; }).join('')
      || '<div class="opt disabled"><small>Sin coincidencias en este corte</small></div>';
    box.hidden=false; $('cmpSearch').setAttribute('aria-expanded','true');
  }
  function pick(t){ if(!t) return; add(t); $('cmpSearch').value=''; $('cmpResults').hidden=true; $('cmpSearch').focus(); }

  /* ---------- Cálculos comparativos ---------- */
  function median(a){ a=a.filter(isNum).sort((x,y)=>x-y); if(!a.length) return null; const m=Math.floor(a.length/2); return a.length%2?a[m]:(a[m-1]+a[m])/2; }
  function analyze(rows){
    const res={metric:{},cat:{},overall:{}};
    for(const m of METRICS){
      const vals=rows.map(r=>({t:r.TICKER,v:r[m.k]})).filter(x=>isNum(x.v)&&(!m.pos||x.v>0));
      const info={n:vals.length,median:median(vals.map(x=>x.v)),rank:{},points:{},best:null,worst:null};
      if(m.dir!==0 && vals.length>=2){
        vals.sort((a,b)=>(b.v-a.v)*m.dir);
        // empates comparten posición
        vals.forEach((x,i)=>{ const first=vals.findIndex(y=>y.v===x.v); info.rank[x.t]=first; info.points[x.t]=1-first/(vals.length-1); });
        if(vals[0].v!==vals[vals.length-1].v){ info.best=vals.filter(x=>x.v===vals[0].v).map(x=>x.t); info.worst=vals.filter(x=>x.v===vals[vals.length-1].v).map(x=>x.t); }
      }
      res.metric[m.k]=info;
    }
    for(const c of CATS){
      const ms=METRICS.filter(m=>m.cat===c&&m.dir!==0); res.cat[c]={};
      for(const r of rows){ const pts=ms.map(m=>res.metric[m.k].points[r.TICKER]).filter(isNum); res.cat[c][r.TICKER]=pts.length?pts.reduce((a,b)=>a+b,0)/pts.length*100:null; }
    }
    for(const r of rows){ const s=CATS.map(c=>res.cat[c][r.TICKER]).filter(isNum); res.overall[r.TICKER]=s.length?s.reduce((a,b)=>a+b,0)/s.length:null; }
    return res;
  }

  /* ---------- Render ---------- */
  function render(){
    if(!isVisible()) return;
    const snap=S.snapshots.find(s=>s.id===C.snapshotId);
    $('subtitle').textContent=`Comparador de Acciones · ${C.tickers.length} seleccionada(s) · datos del corte ${snap?fmtDate(snap.as_of_date):'—'}`;
    renderChips();
    const rows=C.tickers.map(t=>C.byTicker.get(t)).filter(Boolean);
    const ready=rows.length>=2;
    $('cmpEmpty').hidden=ready; $('cmpBody').hidden=!ready;
    if(!ready){ renderQuick(rows); return; }
    const A=analyze(rows);
    renderScores(rows,A); renderCharts(rows,A); renderTable(rows,A); renderAnalysis(rows,A);
  }

  function renderChips(){
    $('cmpChips').innerHTML=C.tickers.map(t=>{ const r=C.byTicker.get(t);
      return `<span class="chip ${r?'':'na'}" title="${r?esc(nameOf(r)):'Sin datos en este corte'}"><span class="dot" style="background:${color(t)}"></span>
        <b data-fic="${esc(t)}">${esc(t)}</b>${r?'':' <small>sin datos</small>'}<button data-rm="${esc(t)}" aria-label="Quitar ${esc(t)}">✕</button></span>`; }).join('')
      || '<span class="muted small">Aún no agregas acciones.</span>';
    $('cmpClear').disabled=!C.tickers.length;
    // Sugerencias: pares de la misma industria que la primera acción (mayor capitalización)
    const base=C.byTicker.get(C.tickers[0]); let sug=[];
    if(base&&base.INDUSTRY) sug=C.rows.filter(r=>r.INDUSTRY===base.INDUSTRY&&!C.tickers.includes(r.TICKER)).sort((a,b)=>(b.MARKET_CAP||0)-(a.MARKET_CAP||0)).slice(0,5);
    if(base&&sug.length<3&&base.SECTOR) sug=sug.concat(C.rows.filter(r=>r.SECTOR===base.SECTOR&&r.INDUSTRY!==base.INDUSTRY&&!C.tickers.includes(r.TICKER)).sort((a,b)=>(b.MARKET_CAP||0)-(a.MARKET_CAP||0)).slice(0,5-sug.length));
    $('cmpSuggest').innerHTML = sug.length&&C.tickers.length<MAX ? `<span>Comparables de ${esc(base.INDUSTRY||base.SECTOR)}:</span>`+sug.map(r=>`<button data-add="${esc(r.TICKER)}">＋ ${esc(r.TICKER)}</button>`).join('') : '';
  }

  function renderQuick(rows){
    const top=C.rows.filter(r=>r.QUOTE_TYPE==='EQUITY').sort((a,b)=>(b.MARKET_CAP||0)-(a.MARKET_CAP||0));
    const sectors=[...new Set(top.map(r=>r.SECTOR).filter(Boolean))].slice(0,4);
    $('cmpQuick').innerHTML = !C.rows.length ? '<p class="muted">No hay datos en el corte seleccionado.</p>' :
      `<div class="cmp-suggest" style="justify-content:center">${rows.length===1?`<span>Agrega al menos una acción más para comparar con <b>${esc(rows[0].TICKER)}</b>.</span>`:'<span>Para empezar:</span>'}
        ${rows.length?'':`<button data-set="${top.slice(0,3).map(r=>r.TICKER).join(',')}">3 mayores por capitalización</button>`}
        ${rows.length?'':sectors.map(s=>`<button data-set="${top.filter(r=>r.SECTOR===s).slice(0,3).map(r=>r.TICKER).join(',')}">Top 3 ${esc(s)}</button>`).join('')}</div>`;
  }

  function renderScores(rows,A){
    const ranked=[...rows].sort((a,b)=>(A.overall[b.TICKER]??-1)-(A.overall[a.TICKER]??-1));
    $('cmpScores').innerHTML=ranked.map((r,i)=>{ const s=A.overall[r.TICKER];
      const wins=CATS.filter(c=>{ const v=A.cat[c]; const best=Math.max(...rows.map(x=>v[x.TICKER]??-1)); return isNum(v[r.TICKER])&&v[r.TICKER]===best&&best>0&&rows.filter(x=>isNum(v[x.TICKER])).length>=2; });
      return `<div class="kpi"><div class="l"><span class="dot" style="background:${color(r.TICKER)}"></span>${i===0?'🏆 ':''}#${i+1} ${esc(r.TICKER)}</div>
        <div class="v">${isNum(s)?nf(0).format(s):'—'}<span class="muted" style="font-size:13px;font-weight:400"> /100</span></div>
        <div class="h">${wins.length?'Lidera: '+esc(wins.join(', ')):'No lidera ninguna categoría'}</div></div>`; }).join('');
  }

  function renderCharts(rows,A){
    if(!isVisible()) return;
    const t2=css('--text-2'), labels=rows.map(r=>r.TICKER), cols=rows.map(r=>color(r.TICKER));
    // Radar de categorías
    const ro={responsive:true,maintainAspectRatio:false,animation:{duration:250},
      plugins:{legend:{display:true,position:'bottom',labels:{color:t2,boxWidth:12,font:{size:12}}},
        tooltip:{backgroundColor:css('--text'),titleColor:css('--surface'),bodyColor:css('--surface'),padding:10,cornerRadius:6,
          callbacks:{label:c=>`${c.dataset.label}: ${isNum(c.raw)?nf(0).format(c.raw)+'/100':'sin datos'}`}}},
      scales:{r:{min:0,max:100,ticks:{stepSize:25,color:t2,backdropColor:'transparent',font:{size:10}},grid:{color:css('--grid')},angleLines:{color:css('--grid')},pointLabels:{color:t2,font:{size:11}}}}};
    mk('cmpRadar',{type:'radar',data:{labels:CATS,datasets:rows.map((r,i)=>({label:r.TICKER,data:CATS.map(c=>A.cat[c][r.TICKER]),borderColor:cols[i],backgroundColor:cols[i]+'22',borderWidth:2,pointRadius:3,pointHoverRadius:6,spanGaps:true}))},options:ro});

    // Barras agrupadas de indicadores en %
    let o=baseOpts(); o.indexAxis='y'; o.scales.x.ticks.callback=v=>v+'%'; o.scales.y.grid.display=false;
    o.plugins.legend={display:true,position:'bottom',labels:{color:t2,boxWidth:12,font:{size:12}}};
    o.plugins.tooltip.displayColors=true;
    o.plugins.tooltip.callbacks={label:c=>`${c.dataset.label}: ${isNum(c.raw)?nf(1).format(c.raw)+'%':'sin datos'}`};
    mk('cmpPct',{type:'bar',data:{labels:PCT_CHART.map(k=>LABELS[k]==='Upside'?'Upside':LABELS[k]),
      datasets:rows.map((r,i)=>({label:r.TICKER,data:PCT_CHART.map(k=>pctVal(k,r[k])),backgroundColor:cols[i],borderRadius:3,barPercentage:.85,categoryPercentage:.8,borderColor:css('--surface'),borderWidth:1}))},options:o});

    // Capitalización y P/E forward: una barra por empresa con su color
    const single=(id,key,cb,tip)=>{ const oo=baseOpts(); oo.scales.y.ticks.callback=cb; oo.scales.x.grid.display=false;
      oo.plugins.tooltip.callbacks={label:c=>tip(c.raw)};
      oo.onClick=(e,el)=>{ if(el.length) openFicha(labels[el[0].index]); };
      mk(id,{type:'bar',data:{labels,datasets:[{data:rows.map(r=>isNum(r[key])&&(key!=='PE_FORWARD'||r[key]>0)?r[key]:null),backgroundColor:cols,borderRadius:4,barPercentage:.6}]},options:oo}); };
    single('cmpCap','MARKET_CAP',v=>big(v),v=>big(v));
    single('cmpPe','PE_FORWARD',v=>v+'x',v=>isNum(v)?nf(1).format(v)+'x':'sin P/E forward positivo');
  }

  function renderTable(rows,A){
    const tbl=$('cmpTbl');
    tbl.tHead.innerHTML='<tr><th>Indicador</th>'+rows.map(r=>`<th><span class="co" data-fic="${esc(r.TICKER)}" title="Ver ficha financiera"><span class="dot" style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${color(r.TICKER)}"></span>${esc(r.TICKER)}</span>
      <button class="icon-btn" data-rm="${esc(r.TICKER)}" title="Quitar">✕</button></th>`).join('')+'<th>Mediana</th></tr>';
    const info=[['Sector',r=>r.SECTOR],['Industria',r=>r.INDUSTRY],['Recomendación',r=>REC_ES[r.RECOMMENDATION]||r.RECOMMENDATION]];
    let html=`<tr class="cat"><td colspan="${rows.length+2}">Perfil</td></tr>`+info.map(([l,f])=>`<tr><td>${l}</td>${rows.map(r=>`<td class="txt">${esc(f(r)||'—')}</td>`).join('')}<td></td></tr>`).join('');
    for(const c of [...CATS.slice(-1),...CATS.slice(0,-1)]){   // Mercado primero en la tabla
      html+=`<tr class="cat"><td colspan="${rows.length+2}">${c}</td></tr>`;
      for(const m of METRICS.filter(x=>x.cat===c)){
        const I=A.metric[m.k];
        html+=`<tr><td>${esc(label(m))}${m.hint?` <span class="hint-dir">(${esc(m.hint)})</span>`:''}</td>`+rows.map(r=>{
          const v=r[m.k], best=I.best?.includes(r.TICKER), worst=I.worst?.includes(r.TICKER);
          return `<td class="${!isNum(v)?'na':''} ${best?'best':''} ${worst&&rows.length>1?'worst':''} ${cls(m.k,v)}">${esc(fmt(m.k,v))}</td>`; }).join('')+
          `<td class="muted">${m.dir===0&&m.k==='PRICE'?'—':esc(fmt(m.k,I.median))}</td></tr>`;
      }
    }
    html+=`<tr class="cat"><td colspan="${rows.length+2}">Puntaje por categoría (0–100)</td></tr>`+CATS.map(c=>{ const v=A.cat[c], mx=Math.max(...rows.map(r=>v[r.TICKER]??-1));
      return `<tr><td>${c}</td>${rows.map(r=>`<td class="${isNum(v[r.TICKER])&&v[r.TICKER]===mx&&mx>0?'best':''}">${isNum(v[r.TICKER])?nf(0).format(v[r.TICKER]):'—'}</td>`).join('')}<td></td></tr>`; }).join('');
    tbl.tBodies[0].innerHTML=html;
  }

  function renderAnalysis(rows,A){
    const snap=S.snapshots.find(s=>s.id===C.snapshotId);
    $('cmpAnalysisCap').textContent=`Generado automáticamente a partir de los ${METRICS.filter(m=>m.dir!==0).length} indicadores comparables del corte ${snap?fmtDate(snap.as_of_date):''}. Los puntajes son relativos al grupo seleccionado. No es una recomendación de inversión.`;
    // Ganadores por categoría
    const winRows=CATS.map(c=>{ const v=A.cat[c], withData=rows.filter(r=>isNum(v[r.TICKER]));
      if(withData.length<2) return `<tr><td>${c}</td><td colspan="2" class="muted">Datos insuficientes para comparar</td></tr>`;
      const mx=Math.max(...withData.map(r=>v[r.TICKER])), win=withData.filter(r=>v[r.TICKER]===mx);
      const keyM=METRICS.filter(m=>m.cat===c&&m.dir!==0).map(m=>({m,I:A.metric[m.k]})).filter(x=>x.I.best&&x.I.best.includes(win[0].TICKER));
      return `<tr><td>${c}</td><td><b>${win.map(r=>`<span class="dot" style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${color(r.TICKER)};margin-right:5px"></span>${esc(r.TICKER)}`).join(', ')}</b> <span class="muted">(${nf(0).format(mx)}/100)</span></td>
        <td class="muted">${keyM.length?'Lidera en '+keyM.map(x=>`${esc(label(x.m))}: ${esc(fmt(x.m.k,win[0][x.m.k]))}`).join(' · '):'Mejor equilibrio entre los indicadores de la categoría'}</td></tr>`; }).join('');
    $('cmpWinners').innerHTML=`<div class="table-wrap" style="margin-top:6px"><table class="list-table win-table"><thead><tr><th>Categoría</th><th>Mejor del grupo</th><th>Por qué</th></tr></thead><tbody>${winRows}</tbody></table></div>`;

    // Fichas de análisis por empresa
    const ranked=[...rows].sort((a,b)=>(A.overall[b.TICKER]??-1)-(A.overall[a.TICKER]??-1));
    $('cmpAnalysis').innerHTML=ranked.map(r=>{
      const t=r.TICKER;
      const adv=CATS.filter(c=>{ const v=A.cat[c], wd=rows.filter(x=>isNum(v[x.TICKER])); return wd.length>=2&&isNum(v[t])&&v[t]===Math.max(...wd.map(x=>v[x.TICKER]))&&v[t]>0; })
        .map(c=>`Mejor del grupo en <b>${c.toLowerCase()}</b> (${nf(0).format(A.cat[c][t])}/100)`);
      const gap=(m,v,med)=>isNum(med)&&med!==0?Math.abs(v-med)/Math.abs(med):0;
      const strengths=[], weaknesses=[];
      for(const m of METRICS){ const I=A.metric[m.k], v=r[m.k]; if(m.dir===0||!isNum(v)) continue;
        const txt=`${label(m)}: ${fmt(m.k,v)} (mediana ${fmt(m.k,I.median)})`;
        if(I.best?.includes(t)) strengths.push([gap(m,v,I.median),txt]);
        else if(I.worst?.includes(t)) weaknesses.push([gap(m,v,I.median),txt]); }
      const top=a=>a.sort((x,y)=>y[0]-x[0]).slice(0,5).map(x=>esc(x[1]));
      // Señales de atención con reglas fijas sobre los datos de la plataforma
      const al=[];
      if(r.QUOTE_TYPE==='EQUITY'&&!(r.PE_FORWARD>0)) al.push('Sin P/E forward positivo (utilidades esperadas negativas o sin dato)');
      if(isNum(r.UPSIDE_TO_TARGET)&&r.UPSIDE_TO_TARGET<0) al.push(`Cotiza por encima del precio objetivo medio de los analistas (${fmt('UPSIDE_TO_TARGET',r.UPSIDE_TO_TARGET)})`);
      if(isNum(r.REVENUE_GROWTH)&&r.REVENUE_GROWTH<0) al.push(`Ventas en contracción (${fmt('REVENUE_GROWTH',r.REVENUE_GROWTH)})`);
      if(isNum(r.PROFIT_MARGIN)&&r.PROFIT_MARGIN<0) al.push(`Margen neto negativo (${fmt('PROFIT_MARGIN',r.PROFIT_MARGIN)})`);
      if(isNum(r.DEBT_TO_EQUITY)&&r.DEBT_TO_EQUITY>200) al.push(`Apalancamiento elevado: deuda/patrimonio de ${fmt('DEBT_TO_EQUITY',r.DEBT_TO_EQUITY)}`);
      if(isNum(r.CURRENT_RATIO)&&r.CURRENT_RATIO<1) al.push(`Ratio corriente menor a 1 (${fmt('CURRENT_RATIO',r.CURRENT_RATIO)})`);
      if(isNum(r.BETA)&&r.BETA>1.5) al.push(`Alta volatilidad frente al mercado (beta ${fmt('BETA',r.BETA)})`);
      if(['hold','underperform','sell','strong_sell'].includes(r.RECOMMENDATION)) al.push(`Consenso de analistas: ${REC_ES[r.RECOMMENDATION]}`);
      if(!isNum(r.NUMBER_ANALYSTS)) al.push('Sin cobertura de analistas en la plataforma');
      const list=(cls,items,empty)=>items.length?`<ul class="${cls}">${items.map(x=>`<li>${x}</li>`).join('')}</ul>`:`<p class="muted small" style="margin:0">${empty}</p>`;
      return `<div class="cmp-co"><h3><span class="dot" style="background:${color(t)}"></span>${esc(t)} <span class="muted" style="font-weight:400;font-size:13px">${esc(nameOf(r))}</span></h3>
        <div class="score">Puntaje general ${isNum(A.overall[t])?nf(0).format(A.overall[t])+'/100':'—'} · ${esc(r.SECTOR||r.QUOTE_TYPE||'')}</div>
        <h4>Ventajas competitivas</h4>${list('adv',adv,'No lidera ninguna categoría frente a este grupo.')}
        <h4>Fortalezas</h4>${list('str',top(strengths),'No es la mejor del grupo en ningún indicador.')}
        <h4>Debilidades</h4>${list('weak',top(weaknesses),'No es la más débil del grupo en ningún indicador.')}
        <h4>Señales de atención</h4>${list('alert',al.map(esc),'Sin señales de atención según las reglas aplicadas.')}
        <div class="mfoot" style="margin-top:12px"><button data-fic="${esc(t)}">Ver ficha financiera</button></div></div>`;
    }).join('');
  }

  /* ---------- Ficha financiera (datos del corte del comparador) ---------- */
  function openFicha(t){
    const d=C.byTicker.get(t); if(!d) return;
    openModal(`<div class="mhead"><div><h3>${esc(d.TICKER)} <span class="muted" style="font-weight:400;font-size:14px">${esc(nameOf(d))}</span></h3>
        <div style="font-size:26px;font-weight:650;margin-top:4px">${fmt('PRICE',d.PRICE)} <span class="${cls('52W_CHANGE',d['52W_CHANGE'])}" style="font-size:14px">${fmt('52W_CHANGE',d['52W_CHANGE'])} en 52s</span></div>
        <div class="muted small">Datos al ${fmtDate(d.as_of_date)}</div></div><button data-close>✕</button></div>
      <div class="mgrid">${Object.entries(DETAIL).map(([g,ks])=>`<div class="mgroup"><h4>${g}</h4>${ks.map(k=>`<div class="row"><span>${LABELS[k]||k}</span><span class="${cls(k,d[k])}">${esc(fmt(k,d[k]))}</span></div>`).join('')}</div>`).join('')}</div>
      <div class="mfoot">${C.tickers.includes(t)?`<button id="fRm">Quitar de la comparación</button>`:`<button id="fAdd">⚖️ Agregar a la comparación</button>`}
        <button id="fPf">💼 Agregar a mi portafolio</button><button data-close>Cerrar</button></div>`);
    if($('fRm')) $('fRm').onclick=()=>{ closeModal(); remove(t); };
    if($('fAdd')) $('fAdd').onclick=()=>{ closeModal(); add(t); };
    $('fPf').onclick=()=>window.Portfolio?.openForm({ticker:t});
  }

  /* ---------- Exportar ---------- */
  function exportCSV(){
    const rows=C.tickers.map(t=>C.byTicker.get(t)).filter(Boolean); if(!rows.length) return toast('Agrega acciones a la comparación primero.','error');
    const e=v=>v==null?'':/[",\n;]/.test(String(v))?`"${String(v).replace(/"/g,'""')}"`:v;
    const lines=[['Indicador',...rows.map(r=>r.TICKER)].join(','),['Sector',...rows.map(r=>e(r.SECTOR))].join(','),
      ...METRICS.map(m=>[e(label(m)),...rows.map(r=>e(r[m.k]))].join(','))];
    const snap=S.snapshots.find(s=>s.id===C.snapshotId);
    const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['﻿'+lines.join('\n')],{type:'text/csv;charset=utf-8'}));
    a.download=`comparacion_${rows.map(r=>r.TICKER).join('_')}_${snap?.as_of_date||''}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  /* ---------- Eventos ---------- */
  const s=$('cmpSearch');
  s.addEventListener('input',showResults);
  s.addEventListener('focus',()=>{ if(s.value) showResults(); });
  s.addEventListener('keydown',e=>{
    const n=C.results.length;
    if(e.key==='ArrowDown'&&n){ e.preventDefault(); C.active=(C.active+1)%n; }
    else if(e.key==='ArrowUp'&&n){ e.preventDefault(); C.active=(C.active-1+n)%n; }
    else if(e.key==='Enter'){ e.preventDefault(); const r=C.results[C.active]; if(r&&!C.tickers.includes(r.TICKER)) pick(r.TICKER); else if(!n&&s.value.trim()) pick(s.value.trim()); return; }
    else if(e.key==='Escape'){ $('cmpResults').hidden=true; return; } else return;
    $('cmpResults').querySelectorAll('.opt').forEach((o,i)=>{ o.classList.toggle('active',i===C.active); if(i===C.active) o.scrollIntoView({block:'nearest'}); });
  });
  $('cmpResults').addEventListener('mousedown',e=>{ const o=e.target.closest('.opt[data-t]'); if(o&&!o.classList.contains('disabled')){ e.preventDefault(); pick(o.dataset.t); } });
  document.addEventListener('click',e=>{ if(!e.target.closest('.cmp-search')) $('cmpResults').hidden=true; });
  $('compareView').addEventListener('click',e=>{
    const rm=e.target.closest('[data-rm]'), fic=e.target.closest('[data-fic]'), ad=e.target.closest('[data-add]'), set=e.target.closest('[data-set]');
    if(rm) return remove(rm.dataset.rm);
    if(fic) return openFicha(fic.dataset.fic);
    if(ad) return add(ad.dataset.add);
    if(set){ set.dataset.set.split(',').filter(Boolean).forEach(t=>{ if(!C.tickers.includes(t)&&C.tickers.length<MAX){ const used=new Set(C.tickers.map(x=>C.slots[x])); C.slots[t]=[0,1,2,3,4,5].find(i=>!used.has(i)); C.tickers.push(t);} }); save(); render(); }
  });
  $('cmpClear').onclick=()=>{ C.tickers=[]; C.slots={}; save(); render(); };
  $('cmpSnapshot').onchange=async e=>{ C.snapshotId=Number(e.target.value)||null; try{ await load(C.snapshotId); }catch(err){ toast(errMsg(err),'error'); } render(); };
  $('cmpExportBtn').onclick=exportCSV;
  // La pestaña la activa el navegador de vistas existente; aquí solo se dibuja la sección al entrar
  document.querySelector('.viewnav [data-view="compare"]').addEventListener('click',()=>setTimeout(enter,0));
  // Redibujar gráficos al cambiar de tema
  $('themeBtn').addEventListener('click',()=>setTimeout(render,0));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',render);
  // Al cerrar sesión se limpia el estado en memoria (la selección guardada es por usuario)
  sb.auth.onAuthStateChange(ev=>{ if(ev==='SIGNED_OUT'){ C.rows=[]; C.byTicker=new Map(); C.tickers=[]; C.slots={}; C.loadedFor=null; C.snapshotId=null; } });

  window.Comparator={open:enter,add,remove};
})();
