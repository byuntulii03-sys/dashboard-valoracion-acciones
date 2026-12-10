/* =====================================================================
   Pesos Óptimos — interfaz
   Usa OptCore (optimizer-core.js) y los componentes de app.js sin
   modificarlos. Datos: price_history (vía return_stats), v_latest_prices,
   v_price_coverage, v_portfolio_transactions y optimization_scenarios.
   ===================================================================== */
'use strict';
(function(){
  const MAX_ASSETS = 15, MIN_OBS = 120;
  const O = { tickers:[], cov:new Map(), latest:new Map(), held:new Map(), loaded:false, result:null, model:null, params:null, ids:[], scenarios:[], results:[], active:-1 };
  const isVisible = () => $('appView').dataset.view==='optimizer';
  const pctf = (v,d=2) => isNum(v) ? nf(d).format(v*100)+'%' : '—';
  const money = v => !isNum(v) ? '—' : (v<0?'-':'')+'$'+nf(2).format(Math.abs(v));
  const num = s => { s=String(s??'').trim().replace(/\s/g,'').replace(/,/g,'.'); if(s==='') return null; return /^-?\d*\.?\d+$/.test(s)?Number(s):NaN; };
  const COL = () => { const d=(document.documentElement.dataset.theme||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'))==='dark';
    return d ? {rec:'#338ced',cur:'#e76624',sharpe:'#00a888',minv:'#d28e05',asset:'#7a7d83',mid:[56,56,56],pos:[51,140,237],neg:[235,98,99]}
             : {rec:'#257de0',cur:'#f47230',sharpe:'#00b894',minv:'#f2a600',asset:'#8a8f98',mid:[239,239,239],pos:[37,125,224],neg:[236,70,71]}; };

  /* ---------- Carga de datos de la plataforma ---------- */
  async function loadBase(){
    const [cov,lat,tx]=await Promise.all([
      sb.from('v_price_coverage').select('instrument_id,ticker,quote_type_code,first_date,last_date,days').range(0,9999),
      sb.from('v_latest_prices').select('instrument_id,ticker,name,sector,price,as_of_date').range(0,9999),
      sb.from('v_portfolio_transactions').select('instrument_id,ticker,quantity,market_value').range(0,9999)]);
    for(const r of [cov,lat,tx]) if(r.error) throw r.error;
    O.cov=new Map(cov.data.map(c=>[c.ticker,c])); O.latest=new Map(lat.data.map(l=>[l.ticker,l]));
    O.held=new Map(); tx.data.forEach(t=>{ if(isNum(t.market_value)) O.held.set(t.ticker,(O.held.get(t.ticker)||0)+t.market_value); });
    O.loaded=true;
  }
  async function enter(){
    if(!S.user) return;
    try{ loading(true,'Cargando histórico disponible…'); if(!O.restored) restore(); await loadBase(); await loadScenarios(); }
    catch(e){ toast(errMsg(e),'error'); } finally{ loading(false); }
    const totalHeld=[...O.held.values()].reduce((a,b)=>a+b,0);
    $('optCapHint').textContent = totalHeld>0 ? `Tu portafolio vale ${money(totalHeld)}` : '';
    if(totalHeld>0 && $('optCapital').dataset.touched!=='1') $('optCapital').value=Math.round(totalHeld);
    renderChips(); render();
  }
  const storeKey = () => 'opt:'+(S.user?.id||'anon');
  function save(){ try{ localStorage.setItem(storeKey(),JSON.stringify(O.tickers)); }catch(_){} }
  function restore(){ O.restored=true; try{ const t=JSON.parse(localStorage.getItem(storeKey())||'[]'); if(Array.isArray(t)) O.tickers=t.slice(0,MAX_ASSETS); }catch(_){} }

  /* ---------- Selección de acciones ---------- */
  function windowStart(){ const y=Number($('optWindow').value)||3, d=new Date(); d.setFullYear(d.getFullYear()-y); return d.toISOString().slice(0,10); }
  function coverageNote(t){
    const c=O.cov.get(t); if(!c||!c.days) return {txt:'sin histórico',warn:true};
    const yrs=((new Date(c.last_date)-new Date(c.first_date))/3.15576e10);
    const short=c.first_date>windowStart(), stale=(Date.now()-new Date(c.last_date))/864e5>7;
    return {txt:`${nf(1).format(yrs)} años${stale?' · desactualizado':''}`,warn:short||stale,short,stale};
  }
  function renderChips(){
    $('optChips').innerHTML=O.tickers.map(t=>{ const c=coverageNote(t), held=O.held.get(t);
      return `<span class="chip ${c.warn?'warn':''}" title="${c.short?'Historia más corta que la ventana elegida':''}"><b data-fic="${esc(t)}">${esc(t)}</b>
        <span class="opt-chip-meta">${esc(c.txt)}${held?' · en tu portafolio':''}</span><button data-rm="${esc(t)}" aria-label="Quitar ${esc(t)}">✕</button></span>`; }).join('')
      || '<span class="muted small">Aún no agregas acciones.</span>';
    const shorts=O.tickers.filter(t=>coverageNote(t).short);
    $('optWindowHint').textContent = shorts.length ? `Historia corta: ${shorts.join(', ')}` : '';
    $('optUsePf').disabled=!O.held.size;
  }
  function add(t){
    t=String(t).toUpperCase();
    if(O.tickers.includes(t)) return toast(`${t} ya está seleccionada.`);
    if(O.tickers.length>=MAX_ASSETS) return toast(`Máximo ${MAX_ASSETS} acciones.`,'error');
    if(!O.cov.has(t)) return toast(`${t} no está en la plataforma.`,'error');
    O.tickers.push(t); save(); renderChips(); markStale();
  }
  function remove(t){ O.tickers=O.tickers.filter(x=>x!==t); save(); renderChips(); markStale(); }
  function markStale(){ if(O.result) $('optRun').textContent='Recalcular con los cambios'; }

  function search(q){
    q=q.trim().toLowerCase(); if(!q) return [];
    const rows=[...O.latest.values()];
    const sc=r=>{ const t=r.ticker.toLowerCase(); if(t===q) return 0; if(t.startsWith(q)) return 1; if((r.name||'').toLowerCase().includes(q)) return 2; if(t.includes(q)) return 3; if((r.sector||'').toLowerCase().includes(q)) return 4; return 9; };
    return rows.map(r=>[sc(r),r]).filter(x=>x[0]<9).sort((a,b)=>a[0]-b[0]||a[1].ticker.localeCompare(b[1].ticker)).slice(0,12).map(x=>x[1]);
  }
  function showResults(){
    const box=$('optResults'), q=$('optSearch').value; O.results=search(q); O.active=O.results.length?0:-1;
    if(!q.trim()){ box.hidden=true; return; }
    box.innerHTML=O.results.map((r,i)=>{ const inSel=O.tickers.includes(r.ticker), c=coverageNote(r.ticker);
      return `<div class="opt ${i===O.active?'active':''} ${inSel?'disabled':''}" role="option" data-t="${esc(r.ticker)}"><span><b>${esc(r.ticker)}</b> <small>${esc(r.name||r.sector||'')}</small></span>
        <span><small>${inSel?'agregada':esc(c.txt)}</small> ${fmt('PRICE',r.price)}</span></div>`; }).join('') || '<div class="opt disabled"><small>Sin coincidencias</small></div>';
    box.hidden=false;
  }

  /* ---------- Sincronización del histórico ---------- */
  async function syncHistory(tickers,{silent=false}={}){
    if(!tickers.length) return;
    loading(true,`Descargando histórico de ${tickers.length} acción(es)…`);
    try{
      const {data,error}=await sb.rpc('request_price_sync',{p_tickers:tickers,p_range:'5y'});
      if(error) throw error;
      if(data.queued>0){
        for(let k=0;k<20;k++){ await new Promise(r=>setTimeout(r,2500));
          const {data:p,error:e2}=await sb.rpc('process_price_sync'); if(e2) throw e2; if(p.pending===0) break; }
      }
      await loadBase(); renderChips();
      if(!silent) toast(data.queued?`✓ Histórico actualizado (${data.queued} acción(es)).`:'El histórico ya estaba actualizado (se actualiza como máximo cada 12 h).');
    }catch(e){ toast('No se pudo actualizar el histórico: '+errMsg(e),'error',7000); }
    finally{ loading(false); }
  }

  /* ---------- Parámetros y validación ---------- */
  function readParams(){
    const errs=[], bad=(id,m)=>{ errs.push(m); $(id).classList.add('invalid'); };
    document.querySelectorAll('#optForm .invalid').forEach(x=>x.classList.remove('invalid'));
    const n=O.tickers.length;
    const target=num($('optTarget').value), maxVol=num($('optMaxVol').value), minW=num($('optMinW').value), maxW=num($('optMaxW').value), rf=num($('optRf').value), cap=num($('optCapital').value);
    if(n<2) errs.push('Selecciona al menos 2 acciones.');
    if(!isNum(target)) bad('optTarget','Rentabilidad objetivo: ingresa un número.'); else if(target<-50||target>300) bad('optTarget','Rentabilidad objetivo: entre -50 % y 300 %.');
    if(!isNum(maxVol)) bad('optMaxVol','Riesgo máximo: ingresa un número.'); else if(maxVol<=0||maxVol>200) bad('optMaxVol','Riesgo máximo: mayor que 0 % y hasta 200 %.');
    if(!isNum(minW)) bad('optMinW','Peso mínimo: ingresa un número.'); else if(minW<0||minW>=100) bad('optMinW','Peso mínimo: entre 0 % y menos de 100 %.');
    if(!isNum(maxW)) bad('optMaxW','Peso máximo: ingresa un número.'); else if(maxW<=0||maxW>100) bad('optMaxW','Peso máximo: mayor que 0 % y hasta 100 %.');
    if(isNum(minW)&&isNum(maxW)&&minW>maxW) bad('optMinW','El peso mínimo no puede ser mayor que el máximo.');
    if(n>=2&&isNum(minW)&&minW*n>100) bad('optMinW',`Con ${n} acciones, el mínimo no puede superar ${nf(2).format(100/n)} % (la suma pasaría de 100 %).`);
    if(n>=2&&isNum(maxW)&&maxW*n<100) bad('optMaxW',`Con ${n} acciones, el máximo debe ser al menos ${nf(2).format(100/n)} % para poder invertir el 100 %.`);
    if(!isNum(rf)) bad('optRf','Tasa libre de riesgo: ingresa un número.'); else if(rf<0||rf>20) bad('optRf','Tasa libre de riesgo: entre 0 % y 20 %.');
    if(!isNum(cap)) bad('optCapital','Capital: ingresa un número.'); else if(cap<=0||cap>1e12) bad('optCapital','Capital: debe ser mayor que 0.');
    const missing=O.tickers.filter(t=>!O.cov.get(t)?.days);
    if(missing.length) errs.push(`Sin histórico de precios: ${missing.join(', ')}. Usa “Actualizar histórico” o quítalas.`);
    return {errs,params:{tickers:[...O.tickers],targetReturn:target/100,maxVol:maxVol/100,minWeight:minW/100,maxWeight:maxW/100,riskFree:rf/100,capital:cap,windowYears:Number($('optWindow').value)}};
  }

  /* ---------- Cálculo ---------- */
  async function run(){
    const {errs,params}=readParams();
    if(errs.length){ $('optErr').hidden=false; $('optErr').textContent='Revisa los parámetros:\n• '+errs.join('\n• '); return; }
    $('optErr').hidden=true;
    const stale=params.tickers.filter(t=>coverageNote(t).stale);
    if(stale.length) await syncHistory(stale,{silent:true});
    loading(true,'Calculando estadísticas y optimizando…');
    try{
      const ids=params.tickers.map(t=>O.cov.get(t).instrument_id);
      const {data,error}=await sb.rpc('return_stats',{p_instrument_ids:ids,p_from:windowStart()});
      if(error) throw error;
      if(!data.observations||data.observations<MIN_OBS){
        const shorts=params.tickers.filter(t=>coverageNote(t).short);
        throw new Error(`Historial en común insuficiente (${data.observations||0} días; se necesitan al menos ${MIN_OBS}).${shorts.length?` Acciones con historia corta: ${shorts.join(', ')}. Quítalas o reduce la ventana.`:''}`);
      }
      const model=OptCore.buildModel(data,ids);
      if(model.mu.some(x=>!isNum(x))) throw new Error('Faltan datos de rendimiento para alguna acción.');
      const res=OptCore.optimize(model,params);
      if(res.error) throw new Error(res.error);
      // Composición actual: valor de mercado de tu portafolio en estas acciones (o pesos iguales como referencia)
      const vals=params.tickers.map(t=>O.held.get(t)||0), tv=vals.reduce((a,b)=>a+b,0);
      const cur={w: tv>0 ? vals.map(v=>v/tv) : params.tickers.map(()=>1/params.tickers.length), label: tv>0?'Tu portafolio actual':'Pesos iguales (referencia)', fromPf:tv>0, value:tv};
      Object.assign(cur, OptCore.portfolioStats(model,cur.w,params.riskFree));
      O.model=model; O.ids=ids; O.params=params; O.result={...res,current:cur,base:res.recommended,baseStatus:res.status};
      $('optSave').disabled=false; $('optRun').textContent='Recalcular';
      render();
    }catch(e){ $('optErr').hidden=false; $('optErr').textContent=errMsg(e); }
    finally{ loading(false); }
  }

  /* ---------- Render ---------- */
  function render(){
    if(!isVisible()) return;
    $('subtitle').textContent=`Pesos Óptimos · ${O.tickers.length} acción(es) seleccionada(s)${O.model?` · histórico ${fmtDate(O.model.from)} – ${fmtDate(O.model.to)}`:''}`;
    renderScenarios();
    const has=!!O.result; $('optEmpty').hidden=has; $('optBody').hidden=!has;
    if(!has) return;
    renderStatus(); renderKpis(); renderCharts(); renderCorr(); renderAlloc(); renderRefs(); renderNotes();
  }

  function renderStatus(){
    const r=O.result, p=O.params, rec=r.recommended, alt=r.alternative;
    const T=pctf(p.targetReturn,1), V=pctf(p.maxVol,1);
    const M={
      ok:()=>['ok','✓ Objetivo alcanzable dentro de tu riesgo',
        `La asignación recomendada busca un rendimiento esperado de <b>${pctf(rec.ret)}</b> (objetivo ${T}) con la menor volatilidad posible: <b>${pctf(rec.vol)}</b> (máximo ${V}).${rec.ret>p.targetReturn+0.0005?' El portafolio de mínimo riesgo ya supera el objetivo.':''}`],
      risk_limited:()=>['warn','⚠ El objetivo exige más riesgo del que aceptas',
        `Para esperar ${T} la volatilidad mínima sería <b>${pctf(alt.vol)}</b>, por encima de tu máximo de ${V}. <b>Alternativa más cercana:</b> el mayor rendimiento esperado posible con volatilidad ≤ ${V} es <b>${pctf(rec.ret)}</b>. Si aceptas ${pctf(alt.vol)} de volatilidad, puedes ver esa asignación en “Portafolios de referencia”.`],
      unreachable:()=>['warn','⚠ Rentabilidad objetivo no alcanzable con estas restricciones',
        `Con estas acciones y límites de peso, el rendimiento esperado máximo es <b>${pctf(alt.ret)}</b> (volatilidad ${pctf(alt.vol)}), menor que el objetivo de ${T}. <b>Alternativa más cercana dentro de tu riesgo:</b> ${pctf(rec.ret)} con volatilidad ${pctf(rec.vol)}. Para acercarte al objetivo, agrega acciones con mayor rendimiento histórico, sube el peso máximo o baja el objetivo.`],
      risk_infeasible:()=>['err','⚠ El riesgo máximo es menor que el mínimo posible',
        `Ninguna combinación de estas acciones baja de <b>${pctf(rec.vol)}</b> de volatilidad con los límites de peso definidos (tu máximo es ${V}). Se muestra el portafolio de <b>mínimo riesgo</b>, que espera ${pctf(rec.ret)}. Para reducir el riesgo, agrega acciones menos volátiles o menos correlacionadas, o relaja los límites de peso.`]
    }; const m=M[r.status]();
    $('optStatus').className='opt-status '+m[0];
    $('optStatus').innerHTML=`<h3>${m[1]}</h3><p>${m[2]}</p><p class="small">Estimaciones con ${O.model.observations} rendimientos diarios entre ${fmtDate(O.model.from)} y ${fmtDate(O.model.to)}, anualizadas (×252). El rendimiento histórico no garantiza resultados futuros.</p>`;
  }

  function renderKpis(){
    const r=O.result, rec=r.recommended, cur=r.current, p=O.params, w=rec.w;
    const active=w.filter(x=>x>0.005).length, top=Math.max(...w), topT=p.tickers[w.indexOf(top)];
    const d=(a,b,inv)=>{ const x=a-b; if(!isNum(x)||Math.abs(x)<1e-6) return ''; const good=inv?x<0:x>0; return ` <span class="${good?'pos':'neg'}">${x>0?'+':''}${nf(2).format(x*100)} pp vs. ${cur.fromPf?'actual':'pesos iguales'}</span>`; };
    const k=[
      ['Rendimiento esperado',pctf(rec.ret),`Objetivo ${pctf(p.targetReturn,1)}`+d(rec.ret,cur.ret)],
      ['Volatilidad (riesgo)',pctf(rec.vol),`Máximo aceptado ${pctf(p.maxVol,1)}`+d(rec.vol,cur.vol,true)],
      ['Ratio de Sharpe',isNum(rec.sharpe)?nf(2).format(rec.sharpe):'—',`Tasa libre ${pctf(p.riskFree,1)} · ${cur.fromPf?'actual':'iguales'} ${isNum(cur.sharpe)?nf(2).format(cur.sharpe):'—'}`],
      ['Diversificación',`${active} de ${w.length}`,`Mayor peso: ${topT} ${pctf(top,1)}`],
      ['Máximo Sharpe posible',isNum(r.maxSharpe?.sharpe)?nf(2).format(r.maxSharpe.sharpe):'—',`${pctf(r.maxSharpe?.ret)} con ${pctf(r.maxSharpe?.vol)} de volatilidad`],
      ['Rango alcanzable',`${pctf(r.minVar.ret,1)} – ${pctf(r.maxRet.ret,1)}`,`Volatilidad mínima ${pctf(r.minVar.vol,1)}`]
    ];
    $('optKpis').innerHTML=k.map(([l,v,h])=>`<div class="kpi"><div class="l">${l}</div><div class="v">${esc(v)}</div><div class="h">${h}</div></div>`).join('');
  }

  function renderCharts(){
    const r=O.result, p=O.params, c=COL(), t2=css('--text-2');
    const order=p.tickers.map((t,i)=>i).sort((a,b)=>r.recommended.w[b]-r.recommended.w[a]);
    const labels=order.map(i=>p.tickers[i]);
    let o=baseOpts(); o.indexAxis='y'; o.scales.x.ticks.callback=v=>v+'%'; o.scales.y.grid.display=false;
    o.plugins.tooltip.callbacks={label:x=>`${nf(2).format(x.raw)}% · ${money(x.raw/100*p.capital)}`};
    mk('optWeights',{type:'bar',data:{labels,datasets:[{data:order.map(i=>r.recommended.w[i]*100),backgroundColor:c.rec,borderRadius:4,barPercentage:.7}]},options:o});

    $('optCmpCap').textContent=`${r.current.label} vs. asignación recomendada · % del capital`;
    o=baseOpts(); o.indexAxis='y'; o.scales.x.ticks.callback=v=>v+'%'; o.scales.y.grid.display=false;
    o.plugins.legend={display:true,position:'bottom',labels:{color:t2,boxWidth:12,font:{size:12}}}; o.plugins.tooltip.displayColors=true;
    o.plugins.tooltip.callbacks={label:x=>`${x.dataset.label}: ${nf(2).format(x.raw)}%`};
    mk('optCompare',{type:'bar',data:{labels,datasets:[
      {label:r.current.label,data:order.map(i=>r.current.w[i]*100),backgroundColor:c.cur,borderRadius:3,barPercentage:.85,categoryPercentage:.75,borderColor:css('--surface'),borderWidth:1},
      {label:'Optimizada',data:order.map(i=>r.recommended.w[i]*100),backgroundColor:c.rec,borderRadius:3,barPercentage:.85,categoryPercentage:.75,borderColor:css('--surface'),borderWidth:1}]},options:o});

    // Frontera eficiente
    const pt=(q,lab)=>({x:q.vol*100,y:q.ret*100,lab});
    o=baseOpts(); o.scales.x.type='linear'; o.scales.x.title={display:true,text:'Volatilidad anual (%)',color:t2}; o.scales.y.title={display:true,text:'Rendimiento esperado (%)',color:t2};
    o.scales.x.ticks.callback=v=>v+'%'; o.scales.y.ticks.callback=v=>v+'%';
    o.plugins.legend={display:true,position:'bottom',labels:{color:t2,boxWidth:10,font:{size:11},usePointStyle:true}}; o.plugins.tooltip.displayColors=true;
    o.plugins.tooltip.callbacks={label:x=>`${x.raw.lab||x.dataset.label}: rend. ${nf(2).format(x.raw.y)}% · vol. ${nf(2).format(x.raw.x)}%`};
    const assets=p.tickers.map((t,i)=>({x:O.model.vol[i]*100,y:O.model.mu[i]*100,lab:t}));
    mk('optFrontier',{type:'scatter',data:{datasets:[
      {label:'Frontera eficiente',data:r.frontier.map(q=>pt(q,'Frontera')),showLine:true,borderColor:t2,backgroundColor:t2,pointRadius:0,borderWidth:2,order:5},
      {label:'Acciones individuales',data:assets,backgroundColor:c.asset,pointRadius:5,pointHoverRadius:7,order:4},
      {label:r.current.label,data:[pt(r.current,r.current.label)],backgroundColor:c.cur,pointRadius:8,pointStyle:'rectRot',order:3},
      {label:'Mínima varianza',data:[pt(r.minVar,'Mínima varianza')],backgroundColor:c.minv,pointRadius:7,pointStyle:'triangle',order:2},
      {label:'Máximo Sharpe',data:[pt(r.maxSharpe,'Máximo Sharpe')],backgroundColor:c.sharpe,pointRadius:7,pointStyle:'rect',order:2},
      {label:'Recomendado',data:[pt(r.recommended,'Recomendado')],backgroundColor:c.rec,borderColor:css('--surface'),borderWidth:2,pointRadius:10,order:1}]},options:o,
      plugins:[{id:'riskLine',afterDatasetsDraw(ch){ const x=ch.scales.x.getPixelForValue(p.maxVol*100), y=ch.scales.y.getPixelForValue(p.targetReturn*100), a=ch.chartArea, g=ch.ctx;
        g.save(); g.setLineDash([4,4]); g.lineWidth=1; g.strokeStyle=t2; g.fillStyle=t2; g.font='11px system-ui';
        if(x>=a.left&&x<=a.right){ g.beginPath(); g.moveTo(x,a.top); g.lineTo(x,a.bottom); g.stroke(); g.fillText('Riesgo máx.',x+4,a.top+12); }
        if(y>=a.top&&y<=a.bottom){ g.beginPath(); g.moveTo(a.left,y); g.lineTo(a.right,y); g.stroke(); g.textAlign='right'; g.fillText('Objetivo',a.right-4,y-4); }
        g.restore(); }}]});
  }

  function renderCorr(){
    const p=O.params, M=O.model.corr, c=COL();
    const bg=v=>{ const t=Math.min(1,Math.abs(v)), e=v>=0?c.pos:c.neg; const rgb=c.mid.map((m,i)=>Math.round(m+(e[i]-m)*t)); return `rgb(${rgb.join(',')})`; };
    const fg=v=>Math.abs(v)>0.55?'#fff':css('--text');
    $('optCorr').innerHTML='<tr><th></th>'+p.tickers.map(t=>`<th>${esc(t)}</th>`).join('')+'</tr>'+
      p.tickers.map((t,i)=>`<tr><th style="text-align:left">${esc(t)}</th>${p.tickers.map((u,j)=>`<td style="background:${bg(M[i][j])};color:${fg(M[i][j])}" title="${esc(t)} / ${esc(u)}: ${nf(2).format(M[i][j])}">${nf(2).format(M[i][j])}</td>`).join('')}</tr>`).join('');
    const off=[]; for(let i=0;i<M.length;i++) for(let j=i+1;j<M.length;j++) off.push(M[i][j]);
    $('optCorrCap').textContent=`Correlación de rendimientos diarios · promedio entre pares ${nf(2).format(off.reduce((a,b)=>a+b,0)/off.length)} · azul = se mueven juntas, rojo = en sentido opuesto`;
  }

  function renderAlloc(){
    const r=O.result, p=O.params, w=r.recommended.w;
    $('optAllocCap').textContent=`Capital de ${money(p.capital)} · acciones aproximadas al último precio disponible · rendimiento y volatilidad históricos anualizados`;
    const rows=p.tickers.map((t,i)=>({t,i,price:O.latest.get(t)?.price,date:O.latest.get(t)?.as_of_date})).sort((a,b)=>w[b.i]-w[a.i]);
    $('optTbl').innerHTML=`<thead><tr><th>Acción</th><th>Precio</th><th>Rend. esperado</th><th>Volatilidad</th><th>Rend. total período</th><th>${r.current.fromPf?'Peso actual':'Pesos iguales'}</th><th>Peso óptimo</th><th>Diferencia</th><th>Monto</th><th>Acciones aprox.</th></tr></thead><tbody>`+
      rows.map(x=>{ const diff=w[x.i]-r.current.w[x.i], amt=w[x.i]*p.capital;
        return `<tr><td><b>${esc(x.t)}</b> <span class="muted small">${esc(O.latest.get(x.t)?.sector||'')}</span></td><td title="${x.date?'Al '+fmtDate(x.date):''}">${fmt('PRICE',x.price)}</td>
        <td class="${O.model.mu[x.i]>=0?'pos':'neg'}">${pctf(O.model.mu[x.i])}</td><td>${pctf(O.model.vol[x.i])}</td><td>${pctf(O.model.total[x.i],1)}</td>
        <td>${pctf(r.current.w[x.i])}</td><td><b>${pctf(w[x.i])}</b></td><td class="${Math.abs(diff)<5e-5?'':diff>0?'pos':'neg'}">${Math.abs(diff)<5e-5?'—':(diff>0?'+':'')+nf(2).format(diff*100)+' pp'}</td>
        <td>${money(amt)}</td><td>${isNum(x.price)&&x.price>0?nf(2).format(amt/x.price):'—'}</td></tr>`; }).join('')+
      `</tbody><tfoot><tr><td>Total</td><td colspan="4"></td><td>${pctf(r.current.w.reduce((a,b)=>a+b,0))}</td><td>${pctf(w.reduce((a,b)=>a+b,0))}</td><td></td><td>${money(p.capital)}</td><td></td></tr></tfoot>`;
  }

  function renderRefs(){
    const r=O.result, p=O.params;
    const refs=[['Recomendado',r.base||r.recommended,'Según tu objetivo y riesgo'],[r.current.label,r.current,r.current.fromPf?'Valor de mercado actual en estas acciones':'Referencia sin optimizar'],
      ['Mínima varianza',r.minVar,'Menor volatilidad posible'],['Máximo Sharpe',r.maxSharpe,'Mejor rendimiento por unidad de riesgo'],
      ['Máximo rendimiento',r.maxRet,'Concentra en las de mayor rendimiento histórico']];
    if(r.alternative&&r.status==='risk_limited') refs.splice(1,0,['Objetivo exacto (más riesgo)',r.alternative,`Alcanza ${pctf(p.targetReturn,1)} superando tu riesgo máximo`]);
    $('optRefTbl').innerHTML=`<thead><tr><th>Portafolio</th><th>Rend. esperado</th><th>Volatilidad</th><th>Sharpe</th><th>Dentro del riesgo</th><th>Composición principal</th><th></th></tr></thead><tbody>`+
      refs.map(([n,q,d],k)=>{ const top=q.w.map((x,i)=>[x,p.tickers[i]]).filter(x=>x[0]>0.005).sort((a,b)=>b[0]-a[0]).slice(0,4).map(x=>`${x[1]} ${nf(0).format(x[0]*100)}%`).join(' · ');
        return `<tr><td><b>${esc(n)}</b><div class="muted small">${esc(d)}</div></td><td>${pctf(q.ret)}</td><td>${pctf(q.vol)}</td><td>${isNum(q.sharpe)?nf(2).format(q.sharpe):'—'}</td>
          <td>${q.vol<=p.maxVol+1e-9?'✓':'<span class="neg">No</span>'}</td><td class="muted" style="white-space:normal;text-align:left">${esc(top)}</td>
          <td>${q!==r.recommended?`<button class="icon-btn" data-use="${k}">Ver</button>`:'<span class="muted small">mostrando</span>'}</td></tr>`; }).join('')+'</tbody>';
    $('optRefTbl').querySelectorAll('[data-use]').forEach(b=>b.onclick=()=>{ const q=refs[+b.dataset.use][1];
      if(q===O.result.base){ O.result={...O.result,recommended:q,status:O.result.baseStatus}; renderStatus(); renderKpis(); renderCharts(); renderAlloc(); renderRefs(); renderScenarios(); renderNotes(); return; }
      O.result={...O.result,recommended:q,status:'manual'}; renderManual(refs[+b.dataset.use][0]); });
  }
  function renderManual(name){
    renderKpis(); renderCharts(); renderAlloc(); renderRefs(); renderScenarios(); renderNotes();
    const q=O.result.recommended;
    $('optStatus').className='opt-status warn';
    $('optStatus').innerHTML=`<h3>Mostrando: ${esc(name)}</h3><p>Rendimiento esperado ${pctf(q.ret)} · volatilidad ${pctf(q.vol)}${q.vol>O.params.maxVol?` <b class="neg">(supera tu riesgo máximo de ${pctf(O.params.maxVol,1)})</b>`:''}. Usa <b>Ver</b> en “Recomendado” o <b>Recalcular</b> para volver a la recomendación según tus parámetros.</p>`;
  }


  /* ---------- Explicaciones en lenguaje sencillo ---------- */
  const lst = (arr,last=' y ') => arr.length<=1 ? (arr[0]||'') : arr.slice(0,-1).join(', ')+last+arr[arr.length-1];
  const per1000 = r => money(r*1000).replace('.00','');
  function note(key,html){ const el=document.querySelector(`#optimizerView [data-note="${key}"]`); if(el) el.innerHTML=html; }
  function sharpeWord(s){ if(!isNum(s)) return 'no se puede calcular'; if(s<0) return 'negativo: se espera ganar menos que sin arriesgar'; if(s<0.5) return 'bajo'; if(s<1) return 'aceptable'; if(s<2) return 'bueno'; return 'muy alto (poco habitual; tómalo con cautela)'; }

  function renderNotes(){
    const r=O.result, p=O.params, q=r.recommended, cur=r.current, w=q.w, tk=p.tickers, cap=p.capital;
    const order=tk.map((t,i)=>i).sort((a,b)=>w[b]-w[a]), inv=order.filter(i=>w[i]>0.005), out=order.filter(i=>w[i]<=0.005);
    const lo1=q.ret-q.vol, hi1=q.ret+q.vol, lo2=q.ret-2*q.vol;

    // Conclusión general
    const statusTxt={ok:`<b>Sí es posible</b> buscar tu objetivo de ${pctf(p.targetReturn,1)} al año sin pasar tu límite de riesgo.`,
      risk_limited:`Tu objetivo de ${pctf(p.targetReturn,1)} <b>exige más riesgo del que aceptas</b>, así que te proponemos lo mejor posible dentro de tu límite.`,
      unreachable:`Con estas acciones y límites, <b>tu objetivo de ${pctf(p.targetReturn,1)} no se puede alcanzar</b>; te mostramos la opción más cercana.`,
      risk_infeasible:`Con estas acciones <b>no se puede bajar el riesgo hasta tu límite</b> de ${pctf(p.maxVol,1)}; te mostramos la combinación más segura posible.`,
      manual:`Estás viendo una combinación de referencia elegida por ti, no la recomendada para tus parámetros.`}[r.status]||'';
    const better=cur.fromPf ? (q.vol<cur.vol-0.001 && q.ret>=cur.ret-0.001 ? ` Frente a tu portafolio actual, la propuesta <b>reduce el riesgo</b> (de ${pctf(cur.vol,1)} a ${pctf(q.vol,1)}) sin sacrificar rendimiento esperado.`
        : q.vol<cur.vol-0.001 ? ` Frente a tu portafolio actual, la propuesta <b>baja el riesgo</b> de ${pctf(cur.vol,1)} a ${pctf(q.vol,1)}, a cambio de un rendimiento esperado algo menor (${pctf(cur.ret,1)} → ${pctf(q.ret,1)}).`
        : q.ret>cur.ret+0.001 ? ` Frente a tu portafolio actual, la propuesta <b>espera más rendimiento</b> (${pctf(cur.ret,1)} → ${pctf(q.ret,1)}).` : '') : '';
    note('summary',`<span class="lbl">📝 Conclusión en palabras simples:</span> ${statusTxt} La recomendación es repartir tu dinero principalmente en <b>${lst(inv.slice(0,3).map(i=>`${tk[i]} (${pctf(w[i],0)})`))}</b>${inv.length>3?` y ${inv.length-3} acción(es) más`:''}. Si las acciones se comportaran como en los últimos ${p.windowYears} año(s), esperarías ganar en promedio <b>${pctf(q.ret,1)} al año</b> (unos <b>${per1000(q.ret)} por cada $1,000</b>), con altibajos de alrededor de <b>±${pctf(q.vol,1)}</b>.${better} <i>Recuerda: es una estimación basada en el pasado, no una garantía.</i>`);

    // KPIs
    note('kpis',`<span class="lbl">💡 Cómo leer estos números:</span><ul>
      <li><b>Rendimiento esperado (${pctf(q.ret,1)}):</b> la ganancia anual promedio que tendría esta combinación si el futuro se pareciera al pasado.</li>
      <li><b>Volatilidad (${pctf(q.vol,1)}):</b> qué tanto se mueve el valor. Como referencia aproximada, en <b>2 de cada 3 años</b> el resultado podría quedar entre <b>${pctf(lo1,0)}</b> y <b>${pctf(hi1,0)}</b>${lo2<0?`, y en un año muy malo (aprox. 1 de cada 40) podría ser una <b>pérdida de ${pctf(-lo2,0)} o más</b>`:''}.</li>
      <li><b>Ratio de Sharpe (${isNum(q.sharpe)?nf(2).format(q.sharpe):'—'}):</b> cuánta ganancia extra obtienes por cada unidad de riesgo, frente a invertir sin riesgo al ${pctf(p.riskFree,1)}. Mientras más alto, mejor. Este valor es <b>${sharpeWord(q.sharpe)}</b>.</li>
      <li><b>Diversificación:</b> cuántas acciones reciben dinero. Repartir entre varias reduce el daño si a una le va mal.</li>
      <li><b>Rango alcanzable:</b> con estas acciones y límites, lo mínimo y lo máximo que podrías esperar ganar. Si tu objetivo está fuera de ese rango, no se puede cumplir.</li></ul>`);

    // Pesos
    const capped=inv.filter(i=>Math.abs(w[i]-r.ub[i])<0.0005), floored=order.filter(i=>r.lb[i]>0&&Math.abs(w[i]-r.lb[i])<0.0005);
    note('weights',`<span class="lbl">💡 Qué muestra:</span> cómo repartir tu dinero. De cada <b>$100</b> pondrías ${lst(inv.slice(0,4).map(i=>`<b>$${nf(0).format(w[i]*100)}</b> en ${tk[i]}`))}${inv.length>4?' y el resto en las demás':''}. Con tu capital de ${money(cap)}, la mayor inversión sería <b>${money(w[inv[0]]*cap)} en ${tk[inv[0]]}</b>.
      ${capped.length?` ${lst(capped.map(i=>tk[i]))} llegó al <b>máximo permitido</b> (${pctf(r.ub[capped[0]],0)}): el modelo le habría dado más, pero tu límite lo impide.`:''}
      ${out.length?` ${lst(out.map(i=>tk[i]))} <b>queda(n) fuera</b> porque, con lo que ya aportan las demás, no mejora(n) la combinación de ganancia y riesgo.`:''}
      ${floored.length?` ${lst(floored.map(i=>tk[i]))} solo recibe(n) el mínimo que fijaste.`:''}`);

    // Actual vs optimizada
    const diffs=tk.map((t,i)=>({t,d:w[i]-cur.w[i]})).filter(x=>Math.abs(x.d)>=0.005).sort((a,b)=>Math.abs(b.d)-Math.abs(a.d));
    const up=diffs.filter(x=>x.d>0).slice(0,3), down=diffs.filter(x=>x.d<0).slice(0,3);
    note('compare', cur.fromPf
      ? `<span class="lbl">💡 Qué cambiar:</span> naranja es cómo tienes repartido hoy tu dinero en estas acciones; azul es la propuesta. Para acercarte a la propuesta tendrías que ${up.length?`<b>aumentar</b> ${lst(up.map(x=>`${x.t} (≈ ${money(x.d*cap)})`))}`:''}${up.length&&down.length?' y ':''}${down.length?`<b>reducir</b> ${lst(down.map(x=>`${x.t} (≈ ${money(-x.d*cap)})`))}`:''}${!diffs.length?'hacer cambios mínimos: tu reparto ya está muy cerca del sugerido':''}. Tu reparto actual espera ${pctf(cur.ret,1)} con ${pctf(cur.vol,1)} de riesgo; la propuesta, ${pctf(q.ret,1)} con ${pctf(q.vol,1)}. Antes de mover dinero, considera comisiones e impuestos.`
      : `<span class="lbl">💡 Qué muestra:</span> como no tienes estas acciones en <b>Mi Portafolio</b>, la referencia naranja reparte el dinero <b>en partes iguales</b> (${pctf(1/tk.length,0)} cada una). Repartir en partes iguales esperaría ${pctf(cur.ret,1)} con ${pctf(cur.vol,1)} de riesgo; la propuesta, ${pctf(q.ret,1)} con ${pctf(q.vol,1)}. La diferencia muestra lo que aporta optimizar en lugar de repartir “a ojo”.`);

    // Frontera
    const F=r.frontier, retAtCurVol=Math.max(...F.filter(f=>f.vol<=cur.vol+1e-9).map(f=>f.ret)), volAtCurRet=Math.min(...F.filter(f=>f.ret>=cur.ret-1e-9).map(f=>f.vol));
    const curTxt = isFinite(retAtCurVol)&&retAtCurVol>cur.ret+0.002
      ? ` El rombo naranja (${cur.fromPf?'tu portafolio actual':'pesos iguales'}) está <b>por debajo de la curva</b>: con el mismo riesgo (${pctf(cur.vol,1)}) podrías esperar hasta <b>${pctf(retAtCurVol,1)}</b>${isFinite(volAtCurRet)&&volAtCurRet<cur.vol-0.002?`, o lograr su mismo rendimiento con solo <b>${pctf(volAtCurRet,1)}</b> de riesgo`:''}.`
      : isFinite(volAtCurRet)&&volAtCurRet<cur.vol-0.002 ? ` El rombo naranja podría lograr su mismo rendimiento con menos riesgo (${pctf(volAtCurRet,1)} en vez de ${pctf(cur.vol,1)}).`
      : ' El rombo naranja ya está prácticamente sobre la curva: es una combinación eficiente.';
    note('frontier',`<span class="lbl">💡 Cómo leerlo:</span> cada punto es una forma de repartir el dinero. Hacia la <b>derecha</b> hay más riesgo; hacia <b>arriba</b>, más ganancia esperada. La <b>curva gris</b> reúne las mejores combinaciones posibles: para cada nivel de riesgo, la de mayor ganancia. Los puntos grises son las acciones por separado; casi siempre quedan a la derecha de la curva, porque <b>combinarlas reduce el riesgo</b>. Las líneas punteadas marcan tu riesgo máximo y tu objetivo; lo ideal es estar arriba de “Objetivo” y a la izquierda de “Riesgo máx.”.${curTxt}`);

    // Correlaciones
    const M=O.model.corr, pairs=[]; for(let i=0;i<tk.length;i++) for(let j=i+1;j<tk.length;j++) pairs.push({a:tk[i],b:tk[j],c:M[i][j]});
    pairs.sort((x,y)=>y.c-x.c); const avg=pairs.reduce((s,x)=>s+x.c,0)/pairs.length, hi=pairs[0], low=pairs[pairs.length-1];
    const level=avg<0.3?'<b>buena</b>: en general no se mueven igual, así que combinarlas reduce bastante el riesgo':avg<0.6?'<b>moderada</b>: se mueven parecido con frecuencia, así que la diversificación ayuda, pero menos':'<b>baja</b>: tienden a subir y bajar juntas, así que combinarlas reduce poco el riesgo. Considera agregar acciones de otros sectores o activos distintos (oro, bonos)';
    note('corr',`<span class="lbl">💡 Qué significa:</span> la correlación indica si dos acciones suben y bajan <b>al mismo tiempo</b>. Cerca de <b>1</b> (azul intenso) se mueven casi igual; cerca de <b>0</b>, cada una va por su lado; <b>negativa</b> (rojo), una suele subir cuando la otra baja. Para diversificar conviene combinar acciones con correlación baja. En este grupo, la pareja más parecida es <b>${hi.a} y ${hi.b}</b> (${nf(2).format(hi.c)}) y la más independiente es <b>${low.a} y ${low.b}</b> (${nf(2).format(low.c)}). Con un promedio de ${nf(2).format(avg)}, la diversificación es ${level}.`);

    // Asignación
    const best=order.reduce((b,i)=>O.model.mu[i]>O.model.mu[b]?i:b,0), safest=order.reduce((b,i)=>O.model.vol[i]<O.model.vol[b]?i:b,0);
    note('alloc',`<span class="lbl">💡 Cómo usar esta tabla:</span><ul>
      <li><b>Rend. esperado</b> y <b>Volatilidad</b> son de cada acción por separado. Por ejemplo, ${tk[best]} tuvo el mayor rendimiento promedio (${pctf(O.model.mu[best],1)} al año) y ${tk[safest]} fue la más estable (${pctf(O.model.vol[safest],1)} de volatilidad).</li>
      <li><b>Rend. total período</b> es cuánto subió (o bajó) cada acción en toda la ventana elegida, incluyendo dividendos.</li>
      <li><b>Peso óptimo</b> y <b>Monto</b> te dicen cuánto invertir en cada una. <b>Acciones aprox.</b> divide el monto entre el último precio; si tu bróker no permite fracciones, redondea hacia abajo y el sobrante queda en efectivo.</li>
      <li>Una acción con buen rendimiento puede recibir poco peso si es muy volátil o se mueve igual que otras que ya están en el portafolio.</li></ul>`);

    // Referencias
    note('refs',`<span class="lbl">💡 Para quién es cada opción:</span><ul>
      <li><b>Recomendado:</b> el que mejor se ajusta a tu objetivo y a tu límite de riesgo.</li>
      <li><b>Mínima varianza:</b> para quien prioriza dormir tranquilo. Es la combinación que menos se mueve (${pctf(r.minVar.vol,1)}), aunque espere menos (${pctf(r.minVar.ret,1)}).</li>
      <li><b>Máximo Sharpe:</b> la combinación más “eficiente”, la que más gana por cada unidad de riesgo (${pctf(r.maxSharpe.ret,1)} con ${pctf(r.maxSharpe.vol,1)}). Suele ser un buen punto medio.</li>
      <li><b>Máximo rendimiento:</b> para quien acepta muchos altibajos a cambio de la mayor ganancia esperada (${pctf(r.maxRet.ret,1)} con ${pctf(r.maxRet.vol,1)}). Concentra el dinero en pocas acciones.</li>
      <li>La columna <b>Dentro del riesgo</b> indica si la opción respeta tu riesgo máximo. Con <b>Ver</b> puedes revisar cualquiera en los gráficos y la tabla.</li></ul>`);
  }

  /* ---------- Escenarios (Supabase) ---------- */
  async function loadScenarios(){
    const {data,error}=await sb.from('optimization_scenarios').select('*').order('created_at',{ascending:false}).limit(50);
    if(error) throw error; O.scenarios=data;
  }
  const STATUS_ES={ok:'Objetivo alcanzable',risk_limited:'Limitado por riesgo',unreachable:'Objetivo no alcanzable',risk_infeasible:'Riesgo mínimo superior',manual:'Selección manual'};
  function renderScenarios(){
    const cur=O.result&&O.params ? `<tr style="background:var(--surface-2)"><td><b>Actual (sin guardar)</b></td><td>${esc(O.params.tickers.join(', '))}</td><td>${pctf(O.params.targetReturn,1)}</td><td>${pctf(O.params.maxVol,1)}</td><td>${pctf(O.params.minWeight,0)}–${pctf(O.params.maxWeight,0)}</td><td>${O.params.windowYears} a</td><td>${pctf(O.result.recommended.ret)}</td><td>${pctf(O.result.recommended.vol)}</td><td>${nf(2).format(O.result.recommended.sharpe??0)}</td><td>${STATUS_ES[O.result.status]||''}</td><td></td></tr>` : '';
    $('optScenTbl').innerHTML=`<thead><tr><th>Escenario</th><th>Acciones</th><th>Objetivo</th><th>Riesgo máx.</th><th>Pesos</th><th>Ventana</th><th>Rend. esperado</th><th>Volatilidad</th><th>Sharpe</th><th>Resultado</th><th></th></tr></thead><tbody>`+cur+
      (O.scenarios.map(s=>{ const p=s.params, r=s.result;
        return `<tr><td><b>${esc(s.name)}</b><div class="muted small">${new Date(s.created_at).toLocaleString('es-PE')}</div></td><td style="white-space:normal;max-width:220px;text-align:left">${esc((p.tickers||[]).join(', '))}</td>
          <td>${pctf(p.targetReturn,1)}</td><td>${pctf(p.maxVol,1)}</td><td>${pctf(p.minWeight,0)}–${pctf(p.maxWeight,0)}</td><td>${p.windowYears} a</td>
          <td>${pctf(r.ret)}</td><td>${pctf(r.vol)}</td><td>${isNum(r.sharpe)?nf(2).format(r.sharpe):'—'}</td><td>${esc(STATUS_ES[r.status]||r.status)}</td>
          <td><button class="icon-btn" data-load="${s.id}">Cargar</button> <button class="icon-btn" data-delsc="${s.id}" title="Eliminar">🗑</button></td></tr>`; }).join('')
       || (cur?'':'<tr><td colspan="11" class="muted">Aún no guardas escenarios. Calcula una asignación y presiona “Guardar escenario”.</td></tr>'))+'</tbody>';
  }
  async function saveScenario(){
    if(!O.result) return;
    const def=`${O.params.tickers.length} acciones · obj. ${nf(1).format(O.params.targetReturn*100)}% · riesgo ${nf(1).format(O.params.maxVol*100)}%`;
    openModal(`<div class="mhead"><h3>Guardar escenario</h3><button data-close>✕</button></div>
      <label class="field" style="margin-top:12px"><span class="req">Nombre</span><input id="scName" maxlength="80" value="${esc(def)}"></label>
      <div class="form-error" id="scErr"></div><div class="mfoot"><button data-close>Cancelar</button><button class="btn-primary" id="scOk">Guardar</button></div>`,'sm');
    $('scName').select();
    $('scOk').onclick=async()=>{
      const name=$('scName').value.trim(); if(!name) return $('scErr').textContent='El nombre es obligatorio.';
      const q=O.result.recommended;
      const result={status:O.result.status,ret:q.ret,vol:q.vol,sharpe:q.sharpe,weights:Object.fromEntries(O.params.tickers.map((t,i)=>[t,+q.w[i].toFixed(6)])),
        observations:O.model.observations,from:O.model.from,to:O.model.to,minVar:{ret:O.result.minVar.ret,vol:O.result.minVar.vol},maxRet:O.result.maxRet.ret};
      const {error}=await sb.from('optimization_scenarios').insert({name,params:O.params,result});
      if(error) return $('scErr').textContent=errMsg(error);
      closeModal(); toast('✓ Escenario guardado.'); await loadScenarios(); renderScenarios();
    };
  }
  function loadScenario(s){
    const p=s.params; O.tickers=[...p.tickers]; save();
    $('optTarget').value=+(p.targetReturn*100).toFixed(4); $('optMaxVol').value=+(p.maxVol*100).toFixed(4);
    $('optProfile').value=['12','18','25'].includes(String(+(p.maxVol*100).toFixed(4)))?String(+(p.maxVol*100).toFixed(4)):'custom';
    $('optMinW').value=+(p.minWeight*100).toFixed(4); $('optMaxW').value=+(p.maxWeight*100).toFixed(4);
    $('optRf').value=+(p.riskFree*100).toFixed(4); $('optCapital').value=p.capital; $('optCapital').dataset.touched='1'; $('optWindow').value=String(p.windowYears);
    renderChips(); toast(`Escenario “${s.name}” cargado. Recalculando con el histórico actual…`); run();
  }

  /* ---------- Exportar ---------- */
  function exportCSV(){
    if(!O.result) return toast('Calcula una asignación primero.','error');
    const p=O.params, w=O.result.recommended.w;
    const lines=['Accion,Rend_esperado_anual,Volatilidad_anual,Peso_actual,Peso_optimo,Monto_USD',
      ...p.tickers.map((t,i)=>[t,O.model.mu[i].toFixed(6),O.model.vol[i].toFixed(6),O.result.current.w[i].toFixed(6),w[i].toFixed(6),(w[i]*p.capital).toFixed(2)].join(',')),
      '',`Rendimiento esperado,${O.result.recommended.ret.toFixed(6)}`,`Volatilidad,${O.result.recommended.vol.toFixed(6)}`,`Sharpe,${(O.result.recommended.sharpe??0).toFixed(4)}`,
      `Objetivo,${p.targetReturn}`,`Riesgo maximo,${p.maxVol}`,`Periodo,${O.model.from} a ${O.model.to}`];
    const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['﻿'+lines.join('\n')],{type:'text/csv;charset=utf-8'}));
    a.download=`pesos_optimos_${new Date().toISOString().slice(0,10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  /* ---------- Eventos ---------- */
  const s=$('optSearch');
  s.addEventListener('input',showResults);
  s.addEventListener('keydown',e=>{ const n=O.results.length;
    if(e.key==='ArrowDown'&&n){ e.preventDefault(); O.active=(O.active+1)%n; } else if(e.key==='ArrowUp'&&n){ e.preventDefault(); O.active=(O.active-1+n)%n; }
    else if(e.key==='Enter'){ e.preventDefault(); const r=O.results[O.active]; if(r&&!O.tickers.includes(r.ticker)){ add(r.ticker); s.value=''; $('optResults').hidden=true; } return; }
    else if(e.key==='Escape'){ $('optResults').hidden=true; return; } else return;
    $('optResults').querySelectorAll('.opt').forEach((o,i)=>o.classList.toggle('active',i===O.active)); });
  $('optResults').addEventListener('mousedown',e=>{ const o=e.target.closest('.opt[data-t]'); if(o&&!o.classList.contains('disabled')){ e.preventDefault(); add(o.dataset.t); s.value=''; $('optResults').hidden=true; s.focus(); } });
  document.addEventListener('click',e=>{ if(!e.target.closest('#optimizerView .cmp-search')) $('optResults').hidden=true; });
  $('optChips').addEventListener('click',e=>{ const rm=e.target.closest('[data-rm]');
    if(rm) remove(rm.dataset.rm); });
  $('optUsePf').onclick=()=>{ const t=[...O.held.entries()].sort((a,b)=>b[1]-a[1]).map(x=>x[0]).slice(0,MAX_ASSETS);
    if(!t.length) return toast('Tu portafolio no tiene posiciones valorizadas.','error');
    O.tickers=t; save(); renderChips(); toast(`Se cargaron ${t.length} acciones de tu portafolio${O.held.size>MAX_ASSETS?` (las ${MAX_ASSETS} de mayor valor)`:''}.`); };
  $('optSync').onclick=()=>{ if(!O.tickers.length) return toast('Agrega acciones primero.','error'); syncHistory(O.tickers); };
  $('optProfile').onchange=e=>{ if(e.target.value!=='custom') $('optMaxVol').value=e.target.value; };
  $('optMaxVol').addEventListener('input',e=>{ const v=String(num(e.target.value)); $('optProfile').value=['12','18','25'].includes(v)?v:'custom'; });
  $('optCapital').addEventListener('input',e=>e.target.dataset.touched='1');
  $('optWindow').onchange=()=>{ renderChips(); markStale(); };
  ['optTarget','optMaxVol','optMinW','optMaxW','optRf','optCapital'].forEach(id=>$(id).addEventListener('input',()=>{ $(id).classList.remove('invalid'); markStale(); }));
  $('optForm').addEventListener('submit',e=>{ e.preventDefault(); run(); });
  $('optRun').onclick=run; $('optSave').onclick=saveScenario; $('optExportBtn').onclick=exportCSV;
  $('optScenTbl').addEventListener('click',async e=>{
    const ld=e.target.closest('[data-load]'), dl=e.target.closest('[data-delsc]');
    if(ld) return loadScenario(O.scenarios.find(x=>x.id==ld.dataset.load));
    if(dl){ const sc=O.scenarios.find(x=>x.id==dl.dataset.delsc);
      if(!await confirmDialog({title:'Eliminar escenario',body:`¿Eliminar el escenario <b>${esc(sc.name)}</b>?`,confirmText:'Eliminar',danger:true})) return;
      const {data,error}=await sb.from('optimization_scenarios').delete().eq('id',sc.id).select('id');
      if(error||!data?.length) return toast(errMsg(error||{message:'No se eliminó el escenario.'}),'error');
      toast('Escenario eliminado.'); await loadScenarios(); renderScenarios(); }
  });
  document.querySelector('.viewnav [data-view="optimizer"]').addEventListener('click',()=>setTimeout(enter,0));
  $('themeBtn').addEventListener('click',()=>setTimeout(()=>{ if(isVisible()&&O.result){ renderCharts(); renderCorr(); } },0));
  sb.auth.onAuthStateChange(ev=>{ if(ev==='SIGNED_OUT'){ Object.assign(O,{tickers:[],result:null,model:null,params:null,scenarios:[],restored:false,loaded:false}); } });

  function setHelp(on){ $('optimizerView').classList.toggle('no-help',!on); $('optHelpToggle').textContent=`💡 Explicaciones: ${on?'sí':'no'}`; $('optHelpToggle').setAttribute('aria-pressed',on); try{ localStorage.setItem('optHelp',on?'1':'0'); }catch(_){} }
  $('optHelpToggle').onclick=()=>setHelp($('optimizerView').classList.contains('no-help'));
  try{ setHelp(localStorage.getItem('optHelp')!=='0'); }catch(_){ setHelp(true); }

  window.Optimizer={open:enter};
})();
