/* =====================================================================
   Mi Portafolio de Inversiones
   Reutiliza el cliente Supabase (sb), el estado (S) y los componentes
   de app.js: openModal, confirmDialog, toast, loading, mk, baseOpts, fmt…
   ===================================================================== */
'use strict';
(function(){
  const P = { tx:[], instruments:[], byTicker:new Map(), byId:new Map(), hist:new Map(),
              positions:[], totals:null, tab:'positions',
              sort:{positions:{k:'value',d:-1}, history:{k:'trade_date',d:-1}} };

  /* ---------- Formatos ---------- */
  const qf = new Intl.NumberFormat('es-PE',{maximumFractionDigits:6});
  const money = v => !isNum(v) ? '—' : Math.abs(v)>=1e9 ? big(v) : (v<0?'-':'')+'$'+nf(2).format(Math.abs(v));
  const sMoney = v => !isNum(v) ? '—' : (v>0?'+':'')+money(v);
  const pct = v => !isNum(v) ? '—' : (v>0?'+':'')+nf(2).format(v*100)+'%';
  const sgn = v => !isNum(v) ? '' : v>0 ? 'pos' : v<0 ? 'neg' : '';
  const limaToday = () => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima'}).format(new Date());

  /* ---------- Carga desde Supabase ---------- */
  async function loadInstruments(){
    const {data,error}=await sb.from('v_latest_prices').select('instrument_id,ticker,name,sector,quote_type_code,price,as_of_date').order('ticker').range(0,9999);
    if(error) throw error;
    P.instruments=data; P.byTicker=new Map(data.map(i=>[i.ticker,i])); P.byId=new Map(data.map(i=>[i.instrument_id,i]));
  }
  async function loadTx(){
    const {data,error}=await sb.from('v_portfolio_transactions').select('*').order('trade_date',{ascending:false}).order('id',{ascending:false}).range(0,9999);
    if(error) throw error;
    P.tx=data;
  }
  async function loadHistory(){
    P.hist=new Map();
    const ids=[...new Set(P.tx.map(t=>t.instrument_id))]; if(!ids.length) return;
    const {data,error}=await sb.from('v_dashboard').select('instrument_id,as_of_date,PRICE').in('instrument_id',ids).order('as_of_date').range(0,99999);
    if(error) throw error;
    data.forEach(r=>{ if(!isNum(r.PRICE)) return; if(!P.hist.has(r.instrument_id)) P.hist.set(r.instrument_id,[]); P.hist.get(r.instrument_id).push({d:r.as_of_date,p:r.PRICE}); });
  }
  async function refresh(){
    if(!S.user) return;
    try{ await Promise.all([loadInstruments(),loadTx()]); await loadHistory(); compute(); if(isVisible()) render(); syncMarket(); }
    catch(e){ toast('Portafolio: '+errMsg(e),'error',7000); }
  }
  // Mantiene al día el filtro "Mi portafolio" y la marca 💼 de la pestaña Mercado
  function syncMarket(){
    const v=$('appView').dataset.view||'market';
    if(v!=='market'){ window._mineDirty=true; window.updateMineFilter?.(); return; }
    if($('fMine').value) window.applyFilters?.(); else { window.updateMineFilter?.(); window.renderTable?.(); }
  }
  function reset(){ P.tx=[]; P.positions=[]; P.totals=null; P.hist=new Map(); }

  /* ---------- Cálculos (todos dinámicos) ---------- */
  function compute(){
    const map=new Map();
    // P.tx viene ordenado de la compra más reciente a la más antigua
    for(const t of P.tx){
      let p=map.get(t.instrument_id);
      if(!p){ p={instrument_id:t.instrument_id,ticker:t.ticker,company:t.company_name,sector:t.sector||'Sin sector',qty:0,gross:0,fees:0,invested:0,
                 price:t.market_price,priceDate:t.market_price_date,count:0,first:t.trade_date,last:t.trade_date}; map.set(t.instrument_id,p); }
      p.qty+=t.quantity; p.gross+=t.price*t.quantity; p.fees+=t.fees; p.invested+=t.invested; p.count++;
      if(t.trade_date<p.first) p.first=t.trade_date; if(t.trade_date>p.last) p.last=t.trade_date;
    }
    const pos=[...map.values()];
    pos.forEach(p=>{ p.avgCost=p.gross/p.qty; p.hasPrice=isNum(p.price); p.value=p.hasPrice?p.qty*p.price:null;
      p.pnl=p.hasPrice?p.value-p.invested:null; p.ret=p.hasPrice&&p.invested>0?p.pnl/p.invested:null; });
    const priced=pos.filter(p=>p.hasPrice);
    const invested=pos.reduce((a,p)=>a+p.invested,0), value=priced.reduce((a,p)=>a+p.value,0), investedPriced=priced.reduce((a,p)=>a+p.invested,0);
    pos.forEach(p=>p.weight=p.hasPrice&&value>0?p.value/value:null);
    const dates=priced.map(p=>p.priceDate).filter(Boolean).sort();
    P.positions=pos;
    P.totals={invested,value,pnl:value-investedPriced,ret:investedPriced>0?(value-investedPriced)/investedPriced:null,
      positions:pos.length,purchases:P.tx.length,noPrice:pos.length-priced.length,priceFrom:dates[0],priceTo:dates[dates.length-1]};
  }

  // Precio de un instrumento en la fecha d: el dato más reciente <= d entre cortes de la plataforma y las propias compras
  function priceAt(instId,d){
    let best=null;
    for(const h of (P.hist.get(instId)||[])) if(h.d<=d && (!best||h.d>=best.d)) best={d:h.d,p:h.p,src:'corte'};
    for(const t of P.tx) if(t.instrument_id===instId && t.trade_date<=d && (!best||t.trade_date>best.d)) best={d:t.trade_date,p:t.price,src:'compra'};
    return best;
  }
  function timeline(){
    if(!P.tx.length) return [];
    const first=P.tx.reduce((m,t)=>t.trade_date<m?t.trade_date:m,P.tx[0].trade_date);
    const dates=new Set(P.tx.map(t=>t.trade_date));
    for(const arr of P.hist.values()) arr.forEach(h=>{ if(h.d>=first) dates.add(h.d); });
    return [...dates].sort().map(d=>{
      let inv=0,val=0;
      for(const t of P.tx){ if(t.trade_date>d) continue; inv+=t.invested; const pa=priceAt(t.instrument_id,d); val+=t.quantity*(pa?pa.p:t.price); }
      return {d,invested:inv,value:val};
    });
  }

  /* ---------- Render ---------- */
  const isVisible = () => $('appView').dataset.view==='portfolio';
  function render(){
    const empty=!P.tx.length; $('pfEmpty').hidden=!empty; $('pfBody').hidden=empty;
    const T=P.totals;
    $('subtitle').textContent = empty ? 'Mi Portafolio de Inversiones · sin compras registradas'
      : `Mi Portafolio de Inversiones · ${T.positions} posiciones · valorizado con precios ${T.priceFrom===T.priceTo?'al '+fmtDate(T.priceTo):'del '+fmtDate(T.priceFrom)+' al '+fmtDate(T.priceTo)}`;
    if(empty) return;
    renderKpis(); renderCharts(); renderTable();
  }

  function renderKpis(){
    const T=P.totals, ranked=P.positions.filter(p=>isNum(p.ret)).sort((a,b)=>b.ret-a.ret);
    const best=ranked[0], worst=ranked[ranked.length-1];
    const k=[
      ['Capital invertido',money(T.invested),'',`${T.purchases} compras · incluye comisiones`],
      ['Valor actual',money(T.value),'',T.noPrice?`${T.noPrice} posición(es) sin precio en la plataforma`:`Precios al ${fmtDate(T.priceTo)}`],
      ['Ganancia / pérdida',sMoney(T.pnl),sgn(T.pnl),'Acumulada, no realizada'],
      ['Rentabilidad',pct(T.ret),sgn(T.ret),'Sobre el capital invertido'],
      ['Posiciones',nf(0).format(T.positions),'',(n=>`${n} ${n===1?'sector':'sectores'}`)(new Set(P.positions.map(p=>p.sector)).size)],
      ['Mejor posición',best?best.ticker:'—',best?sgn(best.ret):'',best?`${pct(best.ret)}${worst&&worst!==best?` · Peor: ${worst.ticker} ${pct(worst.ret)}`:''}`:'']
    ];
    $('pfKpis').innerHTML=k.map(([l,v,c,h])=>`<div class="kpi"><div class="l">${l}</div><div class="v ${c}">${esc(v)}</div><div class="h">${esc(h)}</div></div>`).join('');
  }

  function distribution(id,entries,total){
    const s1=css('--s1');
    const o=baseOpts(); o.indexAxis='y'; o.scales.x.ticks.callback=v=>v+'%'; o.scales.y.grid.display=false;
    o.plugins.tooltip.callbacks={label:c=>[`${nf(1).format(c.raw)}% del portafolio`,`Valor: ${money(entries[c.dataIndex][1])}`]};
    mk(id,{type:'bar',data:{labels:entries.map(e=>e[0]),datasets:[{data:entries.map(e=>total>0?e[1]/total*100:0),backgroundColor:s1,borderRadius:4,barPercentage:.7}]},options:o});
  }

  function renderCharts(){
    if(!isVisible()||!P.tx.length) return;
    const priced=P.positions.filter(p=>p.hasPrice), total=P.totals.value;
    const bySec={}; priced.forEach(p=>bySec[p.sector]=(bySec[p.sector]||0)+p.value);
    distribution('pfSector',Object.entries(bySec).sort((a,b)=>b[1]-a[1]),total);
    const byCo=priced.map(p=>[p.ticker,p.value]).sort((a,b)=>b[1]-a[1]);
    const top=byCo.slice(0,10), rest=byCo.slice(10).reduce((a,e)=>a+e[1],0);
    if(rest>0) top.push([`Otros (${byCo.length-10})`,rest]);
    distribution('pfCompany',top,total);

    // Evolución del patrimonio
    const tl=timeline(), s1=css('--s1'), s2=css('--s2'), t2=css('--text-2');
    const o=baseOpts(); o.interaction={mode:'index',intersect:false};
    o.plugins.legend={display:true,position:'top',align:'start',labels:{color:t2,boxWidth:14,boxHeight:3,font:{size:12}}};
    o.scales.y.ticks.callback=v=>money(v); o.scales.x.grid.display=false;
    o.plugins.tooltip.displayColors=true;
    o.plugins.tooltip.callbacks={title:c=>fmtDate(tl[c[0].dataIndex].d),
      label:c=>`${c.dataset.label}: ${money(c.raw)}`,
      footer:c=>{ const p=tl[c[0].dataIndex]; const g=p.value-p.invested; return `G/P: ${sMoney(g)} (${pct(p.invested?g/p.invested:null)})`; }};
    mk('pfEvolution',{type:'line',data:{labels:tl.map(p=>fmtDate(p.d)),datasets:[
      {label:'Valor de mercado',data:tl.map(p=>p.value),borderColor:s1,backgroundColor:s1,borderWidth:2,pointRadius:3,pointHoverRadius:6,tension:0},
      {label:'Capital invertido',data:tl.map(p=>p.invested),borderColor:s2,backgroundColor:s2,borderWidth:2,borderDash:[5,4],pointRadius:0,pointHoverRadius:5,stepped:'before'}]},options:o});
    $('pfEvoCap').textContent=`Valor de mercado vs. capital invertido acumulado · ${tl.length} puntos (fechas de compra y cortes de precios). Entre cortes se usa el último precio conocido.`;
  }

  const POS_COLS=[['ticker','Ticker','txt'],['company','Empresa','txt'],['sector','Sector','txt'],['qty','Cantidad'],['avgCost','Costo prom.'],['price','Precio actual'],
    ['invested','Capital invertido'],['value','Valor actual'],['pnl','G/P'],['ret','Rentab.'],['weight','Peso']];
  const HIS_COLS=[['trade_date','Fecha','txt'],['ticker','Ticker','txt'],['company_name','Empresa','txt'],['quantity','Cantidad'],['price','Precio compra'],['fees','Comisión'],
    ['invested','Total invertido'],['market_price','Precio actual'],['market_value','Valor actual'],['pnl','G/P'],['ret','Rentab.'],['_act','','txt']];

  function sortRows(rows,{k,d}){
    return rows.sort((a,b)=>{const x=a[k],y=b[k],nx=x==null,ny=y==null; if(nx&&ny) return 0; if(nx) return 1; if(ny) return -1;
      return (typeof x==='string'?x.localeCompare(y):x-y)*d;});
  }
  function head(cols,s){ return '<tr>'+cols.map(([k,l,c])=>`<th class="${c||''}" data-k="${k}">${l}${k===s.k?`<span class="arr">${s.d>0?'▲':'▼'}</span>`:''}</th>`).join('')+'</tr>'; }

  function renderTable(){
    const q=$('pfQ').value.trim().toLowerCase(), match=(...v)=>!q||v.some(x=>x&&String(x).toLowerCase().includes(q));
    document.querySelectorAll('#pfTabs .tab').forEach(b=>b.classList.toggle('active',b.dataset.pft===P.tab));
    const tbl=$('pfTbl');
    if(P.tab==='positions'){
      const s=P.sort.positions, rows=sortRows(P.positions.filter(p=>match(p.ticker,p.company,p.sector)),s);
      tbl.tHead.innerHTML=head(POS_COLS,s);
      tbl.tBodies[0].innerHTML=rows.map(p=>`<tr class="clickable" data-inst="${p.instrument_id}">
        <td><b>${esc(p.ticker)}</b></td><td class="txt">${esc(p.company)}</td><td class="txt">${esc(p.sector)}</td>
        <td>${qf.format(p.qty)}</td><td>${money(p.avgCost)}</td><td title="${p.priceDate?'Precio al '+fmtDate(p.priceDate):'Sin precio en la plataforma'}">${money(p.price)}</td>
        <td>${money(p.invested)}</td><td>${money(p.value)}</td><td class="${sgn(p.pnl)}">${sMoney(p.pnl)}</td><td class="${sgn(p.ret)}">${pct(p.ret)}</td>
        <td>${isNum(p.weight)?nf(1).format(p.weight*100)+'%':'—'}</td></tr>`).join('')||`<tr><td colspan="11" class="muted txt" style="padding:20px">Sin resultados.</td></tr>`;
      const inv=rows.reduce((a,p)=>a+p.invested,0), val=rows.filter(p=>p.hasPrice).reduce((a,p)=>a+p.value,0), invP=rows.filter(p=>p.hasPrice).reduce((a,p)=>a+p.invested,0);
      tbl.tFoot.innerHTML=rows.length?`<tr><td>Total</td><td class="txt" colspan="5">${rows.length} posiciones</td><td>${money(inv)}</td><td>${money(val)}</td>
        <td class="${sgn(val-invP)}">${sMoney(val-invP)}</td><td class="${sgn(val-invP)}">${pct(invP?(val-invP)/invP:null)}</td><td>${P.totals.value?nf(1).format(val/P.totals.value*100)+'%':'—'}</td></tr>`:'';
    } else {
      const s=P.sort.history;
      const rows=sortRows(P.tx.filter(t=>match(t.ticker,t.company_name,t.notes)).map(t=>({...t,pnl:isNum(t.market_value)?t.market_value-t.invested:null,ret:isNum(t.market_value)?(t.market_value-t.invested)/t.invested:null})),s);
      tbl.tHead.innerHTML=head(HIS_COLS,s);
      tbl.tBodies[0].innerHTML=rows.map(t=>`<tr data-tx="${t.id}">
        <td class="txt">${fmtDate(t.trade_date)}</td><td class="txt"><b>${esc(t.ticker)}</b></td><td class="txt" title="${esc(t.notes||'')}">${esc(t.company_name)}${t.notes?' 📝':''}</td>
        <td>${qf.format(t.quantity)}</td><td>${money(t.price)}</td><td>${money(t.fees)}</td><td>${money(t.invested)}</td><td>${money(t.market_price)}</td><td>${money(t.market_value)}</td>
        <td class="${sgn(t.pnl)}">${sMoney(t.pnl)}</td><td class="${sgn(t.ret)}">${pct(t.ret)}</td>
        <td class="txt"><button class="icon-btn" data-edit="${t.id}" title="Editar">✎</button> <button class="icon-btn" data-del="${t.id}" title="Eliminar">🗑</button></td></tr>`).join('')
        ||`<tr><td colspan="12" class="muted txt" style="padding:20px">Sin resultados.</td></tr>`;
      const inv=rows.reduce((a,t)=>a+t.invested,0);
      tbl.tFoot.innerHTML=rows.length?`<tr><td class="txt">Total</td><td class="txt" colspan="5">${rows.length} compras</td><td>${money(inv)}</td><td colspan="5"></td></tr>`:'';
    }
  }

  /* ---------- Ficha de una posición ---------- */
  function openPosition(instId){
    const p=P.positions.find(x=>x.instrument_id===instId); if(!p) return;
    const txs=P.tx.filter(t=>t.instrument_id===instId).sort((a,b)=>a.trade_date<b.trade_date?1:-1);
    const row=(l,v,c='')=>`<div class="row"><span>${l}</span><span class="${c}">${v}</span></div>`;
    openModal(`<div class="mhead"><div><h3>${esc(p.ticker)} <span class="muted" style="font-weight:400;font-size:14px">${esc(p.company)} · ${esc(p.sector)}</span></h3>
        <div style="font-size:26px;font-weight:650;margin-top:4px">${money(p.value)} <span class="${sgn(p.pnl)}" style="font-size:14px">${sMoney(p.pnl)} (${pct(p.ret)})</span></div></div><button data-close>✕</button></div>
      <div class="mgrid">
        <div class="mgroup"><h4>Posición</h4>${row('Cantidad',qf.format(p.qty))}${row('Costo promedio',money(p.avgCost))}${row('Comisiones',money(p.fees))}${row('Capital invertido',money(p.invested))}</div>
        <div class="mgroup"><h4>Valoración</h4>${row('Precio actual',money(p.price))}${row('Fecha del precio',p.priceDate?fmtDate(p.priceDate):'—')}${row('Valor actual',money(p.value))}${row('Peso en portafolio',isNum(p.weight)?nf(1).format(p.weight*100)+'%':'—')}</div>
        <div class="mgroup"><h4>Compras</h4>${row('N° de compras',p.count)}${row('Primera compra',fmtDate(p.first))}${row('Última compra',fmtDate(p.last))}</div>
      </div>
      <h4 style="margin:18px 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.04em;color:var(--text-2)">Historial de compras</h4>
      <div class="table-wrap" style="max-height:300px"><table class="list-table"><thead><tr><th>Fecha</th><th>Cantidad</th><th>Precio</th><th>Comisión</th><th>Total</th><th>G/P</th><th>Notas</th><th></th></tr></thead><tbody>
      ${txs.map(t=>{const g=isNum(t.market_value)?t.market_value-t.invested:null; return `<tr><td>${fmtDate(t.trade_date)}</td><td>${qf.format(t.quantity)}</td><td>${money(t.price)}</td><td>${money(t.fees)}</td><td>${money(t.invested)}</td>
        <td class="${sgn(g)}">${sMoney(g)}</td><td style="white-space:normal;max-width:200px">${esc(t.notes||'')}</td>
        <td><button class="icon-btn" data-edit="${t.id}">✎</button> <button class="icon-btn" data-del="${t.id}">🗑</button></td></tr>`;}).join('')}
      </tbody></table></div>
      <div class="mfoot"><button class="btn-danger left" id="posDel">Eliminar posición completa</button><button data-close>Cerrar</button><button class="btn-primary" id="posAdd">＋ Nueva compra de ${esc(p.ticker)}</button></div>`);
    $('posAdd').onclick=()=>openForm({ticker:p.ticker});
    $('modal').querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>openForm({tx:P.tx.find(t=>t.id==b.dataset.edit)}));
    $('modal').querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>deleteTx(P.tx.find(t=>t.id==b.dataset.del)));
    $('posDel').onclick=async()=>{
      if(!await confirmDialog({title:'Eliminar posición',body:`Se eliminarán las <b>${txs.length}</b> compras de <b>${esc(p.ticker)}</b> de tu portafolio. No se puede deshacer.`,confirmText:'Eliminar posición',danger:true,requireText:p.ticker})) return;
      await mutate(()=>sb.from('portfolio_transactions').delete().eq('instrument_id',instId).select('id'),`Posición ${p.ticker} eliminada.`);
    };
  }

  /* ---------- Alta / edición de compras ---------- */
  function openForm({ticker='',tx=null}={}){
    const isNew=!tx, today=limaToday();
    const inst=P.byTicker.get(tx?tx.ticker:ticker);
    const lastName=t=>{ const prev=P.tx.find(x=>x.ticker===t); return prev?prev.company_name:(P.byTicker.get(t)?.name||''); };
    openModal(`<div class="mhead"><div><h3>${isNew?'Registrar compra':'Editar compra'}</h3>
        <div class="muted small">Los campos con * son obligatorios. Solo tú puedes ver tu portafolio.</div></div><button data-close>✕</button></div>
      <form id="pfForm" novalidate>
        <div class="fgrid" style="margin-top:14px">
          <div class="field"><span class="req">Ticker</span><input id="pfTicker" list="dlPfTicker" value="${esc(tx?tx.ticker:ticker)}" maxlength="15" style="text-transform:uppercase" autocomplete="off" placeholder="Ej. AAPL"><span class="hint" id="pfTickerHint"></span></div>
          <div class="field" style="grid-column:span 2"><span class="req">Nombre de la empresa</span><input id="pfName" maxlength="120" value="${esc(tx?tx.company_name:lastName(ticker))}" placeholder="Ej. Apple Inc."><span class="hint"></span></div>
          <div class="field"><span class="req">Fecha de compra</span><input type="date" id="pfDate" max="${today}" min="1970-01-01" value="${tx?tx.trade_date:today}"><span class="hint"></span></div>
          <div class="field"><span class="req">Cantidad de acciones</span><input id="pfQty" inputmode="decimal" value="${tx?tx.quantity:''}" autocomplete="off"><span class="hint">Admite fracciones (hasta 6 decimales)</span></div>
          <div class="field"><span class="req">Precio de compra <span class="unit">USD por acción</span></span><input id="pfPrice" inputmode="decimal" value="${tx?tx.price:''}" autocomplete="off"><span class="hint"><a href="#" id="pfUseMkt" hidden>Usar precio de mercado</a></span></div>
          <div class="field"><span>Comisión <span class="unit">USD</span></span><input id="pfFees" inputmode="decimal" value="${tx?tx.fees:'0'}" autocomplete="off"><span class="hint"></span></div>
        </div>
        <label class="field" style="margin-top:10px"><span>Notas</span><textarea id="pfNotes" rows="2" maxlength="500">${esc(tx?.notes||'')}</textarea></label>
        <datalist id="dlPfTicker">${P.instruments.map(i=>`<option value="${esc(i.ticker)}">${esc(i.name||i.sector||'')}</option>`).join('')}</datalist>
        <div class="notice" id="pfPreview"></div>
        <div class="notice err" id="pfErr" hidden></div>
        <div class="mfoot"><button type="button" data-close>Cancelar</button><button type="submit" class="btn-primary" id="pfSave">${isNew?'Registrar':'Guardar cambios'}</button></div>
      </form>`,'sm');
    const f={t:$('pfTicker'),n:$('pfName'),d:$('pfDate'),q:$('pfQty'),p:$('pfPrice'),c:$('pfFees'),no:$('pfNotes')};
    const num=s=>{ s=String(s).trim().replace(/\s/g,'').replace(/,/g,'.'); if(s==='') return null; return /^\d*\.?\d+(e[-+]?\d+)?$/i.test(s)?Number(s):NaN; };
    const curInst=()=>P.byTicker.get(f.t.value.trim().toUpperCase());
    function preview(){
      const i=curInst(), q=num(f.q.value), p=num(f.p.value), c=num(f.c.value)||0;
      $('pfTickerHint').textContent = i ? `${i.sector||i.quote_type_code} · precio ${money(i.price)} al ${fmtDate(i.as_of_date)}` : f.t.value ? 'No está en la plataforma' : '';
      $('pfUseMkt').hidden=!i;
      if(isNum(q)&&isNum(p)&&q>0&&p>0){
        const inv=q*p+(isNum(c)?c:0), val=i?q*i.price:null, g=isNum(val)?val-inv:null;
        $('pfPreview').innerHTML=`Total invertido: <b>${money(inv)}</b>${i?` · Valor actual: <b>${money(val)}</b> · G/P: <b class="${sgn(g)}">${sMoney(g)} (${pct(g/inv)})</b>`:''}`;
      } else $('pfPreview').innerHTML='<span class="muted">Ingresa cantidad y precio para ver el total invertido y la valoración actual.</span>';
    }
    f.t.addEventListener('input',()=>{ const v=f.t.value.trim().toUpperCase(); if(isNew&&P.byTicker.has(v)&&!f.n.dataset.touched) f.n.value=lastName(v); preview(); });
    f.n.addEventListener('input',()=>f.n.dataset.touched='1');
    [f.q,f.p,f.c].forEach(x=>x.addEventListener('input',()=>{x.classList.remove('invalid');preview();}));
    $('pfUseMkt').onclick=e=>{ e.preventDefault(); const i=curInst(); if(i){ f.p.value=i.price; preview(); } };
    preview();

    $('pfForm').onsubmit=async e=>{
      e.preventDefault();
      Object.values(f).forEach(x=>x.classList.remove('invalid'));
      const errs=[], bad=(el,m)=>{errs.push(m);el.classList.add('invalid');};
      const tk=f.t.value.trim().toUpperCase(), i=P.byTicker.get(tk), name=f.n.value.trim(), d=f.d.value;
      const q=num(f.q.value), p=num(f.p.value), c=num(f.c.value), notes=f.no.value.trim();
      if(!tk) bad(f.t,'Ticker: obligatorio.'); else if(!i) bad(f.t,`Ticker: ${tk} no está en la plataforma, así que no hay precio para valorizarlo. Pide a un administrador que lo agregue.`);
      if(!name) bad(f.n,'Nombre de la empresa: obligatorio.'); else if(name.length>120) bad(f.n,'Nombre de la empresa: máximo 120 caracteres.');
      if(!d) bad(f.d,'Fecha de compra: obligatoria.'); else if(d>today) bad(f.d,'Fecha de compra: no puede ser futura.'); else if(d<'1970-01-01') bad(f.d,'Fecha de compra: no válida.');
      if(q===null) bad(f.q,'Cantidad: obligatoria.'); else if(!isNum(q)||q<=0) bad(f.q,'Cantidad: debe ser un número mayor que 0.');
      else if(Math.round(q*1e6)/1e6!==q) bad(f.q,'Cantidad: máximo 6 decimales.'); else if(q>=1e12) bad(f.q,'Cantidad: valor demasiado grande.');
      if(p===null) bad(f.p,'Precio: obligatorio.'); else if(!isNum(p)||p<=0) bad(f.p,'Precio: debe ser un número mayor que 0.'); else if(p>=1e12) bad(f.p,'Precio: valor demasiado grande.');
      if(c!==null&&(!isNum(c)||c<0)) bad(f.c,'Comisión: debe ser un número mayor o igual a 0.');
      if(notes.length>500) bad(f.no,'Notas: máximo 500 caracteres.');
      if(errs.length){ $('pfErr').hidden=false; $('pfErr').textContent='Revisa los siguientes campos:\n• '+errs.join('\n• '); return; }
      $('pfErr').hidden=true;
      if(isNum(i.price)&&Math.abs(p/i.price-1)>0.5 && !await confirmSoft(`El precio ingresado (${money(p)}) difiere más de 50% del precio de mercado de ${tk} (${money(i.price)} al ${fmtDate(i.as_of_date)}). ¿Es correcto?`)) return;
      const row={instrument_id:i.instrument_id,company_name:name,trade_date:d,price:p,quantity:q,fees:c||0,notes:notes||null};
      $('pfSave').disabled=true;
      const req = isNew ? sb.from('portfolio_transactions').insert(row).select('id') : sb.from('portfolio_transactions').update(row).eq('id',tx.id).select('id');
      await mutate(()=>req, isNew?`Compra de ${qf.format(q)} ${tk} registrada.`:`Compra de ${tk} actualizada.`, ()=>{ $('pfSave').disabled=false; });
    };
    // El aviso suave no debe cerrar el formulario: se muestra en línea
    function confirmSoft(msg){ return new Promise(res=>{ $('pfErr').hidden=false; $('pfErr').className='notice warn';
      $('pfErr').innerHTML=`${esc(msg)}<div style="margin-top:8px"><button type="button" id="pfSoftNo">Revisar</button> <button type="button" class="btn-primary" id="pfSoftYes">Sí, guardar</button></div>`;
      $('pfSoftNo').onclick=()=>{ $('pfErr').hidden=true; $('pfErr').className='notice err'; res(false); };
      $('pfSoftYes').onclick=()=>{ $('pfErr').className='notice err'; res(true); }; }); }
  }

  async function deleteTx(t){
    if(!t) return;
    if(!await confirmDialog({title:'Eliminar compra',body:`¿Eliminar la compra de <b>${qf.format(t.quantity)} ${esc(t.ticker)}</b> del ${fmtDate(t.trade_date)} por <b>${money(t.invested)}</b>?`,confirmText:'Eliminar',danger:true})) return;
    await mutate(()=>sb.from('portfolio_transactions').delete().eq('id',t.id).select('id'),'Compra eliminada.');
  }

  async function mutate(fn,okMsg,onError){
    loading(true,'Guardando…');
    try{ const {data,error}=await fn(); if(error) throw error;
      if(!data||!data.length) throw new Error('No se modificó ningún registro (puede que ya no exista).');
      closeModal(); toast('✓ '+okMsg); await loadTx(); await loadHistory(); compute(); render(); syncMarket();
    }catch(e){ const m=/future|futura/i.test(e.message||'')?'La fecha de compra no puede ser futura.':errMsg(e);
      if($('pfErr')){ $('pfErr').hidden=false; $('pfErr').className='notice err'; $('pfErr').textContent=m; } else toast(m,'error',7000);
      onError&&onError();
    }finally{ loading(false); }
  }

  /* ---------- Importar compras desde Excel ---------- */
  const IMP_COLS={ticker:['ticker','simbolo','symbol','accion'],company_name:['nombredelaempresa','nombreempresa','empresa','nombre','company','companyname','compania'],
    trade_date:['fechadecompra','fechacompra','fecha','date','tradedate'],quantity:['cantidaddeacciones','cantidad','acciones','nacciones','quantity','shares','titulos'],
    price:['preciodecompra','preciocompra','precio','price','preciounitario'],fees:['comision','comisiones','fees','fee','costo'],notes:['notas','nota','notes','observaciones']};
  const IMP_LABEL={ticker:'Ticker',company_name:'Nombre de la empresa',trade_date:'Fecha de compra',quantity:'Cantidad de acciones',price:'Precio de compra',fees:'Comisión',notes:'Notas'};
  const normH=s=>String(s??'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
  const pad=n=>String(n).padStart(2,'0');
  function parseNum(v){
    if(v===null||v===undefined||v==='') return null;
    if(typeof v==='number') return isFinite(v)?v:NaN;
    let s=String(v).trim().replace(/\s|\$|US\$|USD/gi,''); if(s==='') return null;
    const c=s.lastIndexOf(','), d=s.lastIndexOf('.');
    if(c>-1&&d>-1){ s = c>d ? s.replace(/\./g,'').replace(',','.') : s.replace(/,/g,''); }
    else if(c>-1){ s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g,'') : s.replace(',','.'); }
    return /^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(s)?Number(s):NaN;
  }
  // Fechas: número de serie de Excel, texto dd/mm/aaaa (formato Perú) o aaaa-mm-dd
  function parseDate(v){
    if(v===null||v===undefined||v==='') return null;
    let y,m,d;
    if(typeof v==='number'&&isFinite(v)){ const dt=new Date(Math.round((v-25569)*864e5)); y=dt.getUTCFullYear(); m=dt.getUTCMonth()+1; d=dt.getUTCDate(); }
    else if(v instanceof Date){ y=v.getFullYear(); m=v.getMonth()+1; d=v.getDate(); }
    else { const s=String(v).trim(); let k;
      if((k=s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) { y=+k[1]; m=+k[2]; d=+k[3]; }
      else if((k=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) { d=+k[1]; m=+k[2]; y=+k[3]; if(y<100) y+=2000; }
      else return 'invalid'; }
    const dt=new Date(Date.UTC(y,m-1,d));
    if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==m-1||dt.getUTCDate()!==d) return 'invalid';
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  function readSheet(buf){
    const wb=XLSX.read(buf,{type:'array'});
    const ws=wb.Sheets[wb.SheetNames[0]];
    const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:null,blankrows:false});
    let hi=-1, map=null;
    for(let i=0;i<Math.min(aoa.length,15)&&hi<0;i++){
      const m={}; (aoa[i]||[]).forEach((h,j)=>{ const n=normH(h); for(const [k,al] of Object.entries(IMP_COLS)) if(m[k]===undefined&&al.includes(n)) m[k]=j; });
      if(['ticker','trade_date','quantity','price'].every(k=>m[k]!==undefined)){ hi=i; map=m; }
    }
    if(hi<0) throw new Error('No se encontraron los encabezados. El archivo debe tener las columnas: Ticker, Nombre de la empresa, Fecha de compra, Cantidad de acciones, Precio de compra y Comisión.');
    const rows=[];
    for(let i=hi+1;i<aoa.length;i++){
      const a=aoa[i]||[], get=k=>map[k]===undefined?null:a[map[k]];
      if(['ticker','trade_date','quantity','price'].every(k=>get(k)===null||String(get(k)).trim()==='')) continue;
      rows.push({row:i+1, ticker:String(get('ticker')??'').trim().toUpperCase(), company_name:String(get('company_name')??'').trim(),
        rawDate:get('trade_date'), trade_date:parseDate(get('trade_date')), quantity:parseNum(get('quantity')), price:parseNum(get('price')),
        fees:map.fees===undefined?0:(parseNum(get('fees'))??0), notes:map.notes===undefined?null:(String(get('notes')??'').trim()||null)});
    }
    return {rows, sheet:wb.SheetNames[0], missing:Object.keys(IMP_LABEL).filter(k=>map[k]===undefined&&k!=='notes')};
  }

  async function closesFor(rows){
    // Cierre real (sin ajustar) del día de compra, o el hábil anterior, para detectar precios mal digitados
    const ids=[...new Set(rows.map(r=>P.byTicker.get(r.ticker)?.instrument_id).filter(Boolean))];
    const dates=rows.map(r=>r.trade_date).filter(d=>d&&d!=='invalid').sort();
    const out=new Map(); if(!ids.length||!dates.length) return out;
    const from=new Date(dates[0]); from.setUTCDate(from.getUTCDate()-7);
    for(let k=0;;k+=1000){
      const {data,error}=await sb.from('price_history').select('instrument_id,price_date,close').in('instrument_id',ids)
        .gte('price_date',from.toISOString().slice(0,10)).lte('price_date',dates[dates.length-1]).order('instrument_id').order('price_date').range(k,k+999);
      if(error) throw error;
      data.forEach(x=>{ if(!out.has(x.instrument_id)) out.set(x.instrument_id,[]); out.get(x.instrument_id).push(x); });
      if(data.length<1000) break;
    }
    return out;
  }
  const closeOn=(hist,id,d)=>{ const arr=hist.get(id)||[]; let best=null; for(const x of arr){ if(x.price_date<=d) best=x; else break; } return best; };

  function validateImportRows(rows,hist){
    const today=limaToday(), existing=new Set(P.tx.map(t=>`${t.ticker}|${t.trade_date}|${(+t.quantity).toFixed(6)}|${(+t.price).toFixed(6)}`));
    const seen=new Map();
    for(const r of rows){
      r.errors=[]; r.warnings=[]; r.dup=false;
      const inst=P.byTicker.get(r.ticker);
      if(!r.ticker) r.errors.push('Falta el ticker');
      else if(!inst) r.errors.push(`${r.ticker} no está en la plataforma`);
      if(!r.company_name){ const prev=lastCompany(r.ticker); if(prev){ r.company_name=prev; r.warnings.push('Nombre de empresa vacío: se usará el registrado antes'); } else r.errors.push('Falta el nombre de la empresa'); }
      else if(r.company_name.length>120) r.errors.push('Nombre de empresa de más de 120 caracteres');
      if(r.trade_date===null) r.errors.push('Falta la fecha de compra');
      else if(r.trade_date==='invalid') r.errors.push(`Fecha no válida (“${r.rawDate}”); usa dd/mm/aaaa`);
      else if(r.trade_date>today) r.errors.push('La fecha de compra es futura');
      else if(r.trade_date<'1970-01-01') r.errors.push('Fecha anterior a 1970');
      if(r.quantity===null) r.errors.push('Falta la cantidad'); else if(!isNum(r.quantity)) r.errors.push('Cantidad no numérica');
      else if(r.quantity<=0) r.errors.push('La cantidad debe ser mayor que 0'); else if(Math.round(r.quantity*1e6)/1e6!==r.quantity) r.warnings.push('Cantidad redondeada a 6 decimales');
      if(r.price===null) r.errors.push('Falta el precio'); else if(!isNum(r.price)) r.errors.push('Precio no numérico'); else if(r.price<=0) r.errors.push('El precio debe ser mayor que 0');
      if(!isNum(r.fees)) r.errors.push('Comisión no numérica'); else if(r.fees<0) r.errors.push('La comisión no puede ser negativa');
      if(r.notes&&r.notes.length>500) r.errors.push('Notas de más de 500 caracteres');
      if(!r.errors.length&&inst){
        const c=closeOn(hist,inst.instrument_id,r.trade_date);
        if(c&&c.close>0){ r.close=c.close; r.closeDate=c.price_date; const dev=r.price/c.close-1;
          if(Math.abs(dev)>0.15) r.warnings.push(`Precio ${dev>0?'mayor':'menor'} en ${nf(0).format(Math.abs(dev)*100)}% al cierre del ${fmtDate(c.price_date)} (${money(c.close)}): revisa si está bien digitado`); }
        const key=`${r.ticker}|${r.trade_date}|${r.quantity.toFixed(6)}|${r.price.toFixed(6)}`;
        if(existing.has(key)){ r.dup=true; r.warnings.push('Ya está registrada en tu portafolio'); }
        if(seen.has(key)) r.warnings.push(`Igual a la fila ${seen.get(key)} del archivo`); else seen.set(key,r.row);
      }
    }
    return rows;
  }
  function lastCompany(t){ const prev=P.tx.find(x=>x.ticker===t); return prev?prev.company_name:(P.byTicker.get(t)?.name||''); }

  function downloadTemplate(){
    const ws=XLSX.utils.aoa_to_sheet([Object.values(IMP_LABEL).slice(0,6)]);
    ws['!cols']=[{wch:10},{wch:30},{wch:16},{wch:20},{wch:17},{wch:11}];
    const wb=XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb,ws,'Compras');
    XLSX.writeFile(wb,'plantilla_mi_portafolio.xlsx');
  }

  function openImport(){
    let parsed=null, fileName='';
    openModal(`<div class="mhead"><div><h3>Importar compras desde Excel</h3>
        <div class="muted small">Columnas: <b>Ticker</b>, <b>Nombre de la empresa</b>, <b>Fecha de compra</b> (dd/mm/aaaa), <b>Cantidad de acciones</b>, <b>Precio de compra</b> (USD por acción) y <b>Comisión</b> (USD). Se lee la primera hoja. <a href="#" id="imTpl">Descargar plantilla</a></div></div><button data-close>✕</button></div>
      <div class="drop" id="pfDrop">Arrastra tu archivo .xlsx, .xls o .csv aquí o haz clic para seleccionarlo<input type="file" id="pfFile" accept=".xlsx,.xls,.csv" hidden></div>
      <div id="pfImInfo"></div>
      <div class="mfoot"><button data-close>Cancelar</button><button class="btn-primary" id="pfImGo" disabled>Importar</button></div>`);
    $('imTpl').onclick=e=>{ e.preventDefault(); downloadTemplate(); };
    const drop=$('pfDrop'), file=$('pfFile');
    drop.onclick=()=>file.click();
    ['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('over');}));
    ['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('over');}));
    drop.addEventListener('drop',e=>handle(e.dataTransfer.files[0]));
    file.onchange=e=>handle(e.target.files[0]);

    function show(){
      const R=parsed.rows, err=R.filter(r=>r.errors.length), warn=R.filter(r=>!r.errors.length&&r.warnings.length), dup=R.filter(r=>r.dup);
      const mode=$('pfImMode')?.value||'add', skipErr=$('pfImSkipErr')?.checked??false, skipDup=$('pfImSkipDup')?.checked??true;
      const sel=R.filter(r=>!r.errors.length&&!(mode==='add'&&skipDup&&r.dup));
      const total=sel.reduce((a,r)=>a+r.price*r.quantity+(r.fees||0),0);
      const status=r=>r.errors.length?`<span class="neg">✗ ${esc(r.errors.join(' · '))}</span>`:r.warnings.length?`<span style="color:var(--warn)">⚠ ${esc(r.warnings.join(' · '))}</span>`:'<span class="pos">✓ Lista</span>';
      $('pfImInfo').innerHTML=`
        <div class="notice"><b>${esc(fileName)}</b> · hoja “${esc(parsed.sheet)}”: <b>${R.length}</b> compras leídas · <span class="pos">${R.length-err.length-warn.length} listas</span> · <span style="color:var(--warn)">${warn.length} con advertencias</span> · <span class="neg">${err.length} con errores</span>${dup.length?` · ${dup.length} ya registradas`:''}
          ${parsed.missing.length?`<br><span class="muted">Columnas no encontradas (opcionales): ${esc(parsed.missing.map(k=>IMP_LABEL[k]).join(', '))}${parsed.missing.includes('fees')?' → comisión = 0':''}.</span>`:''}</div>
        <div class="fgrid" style="margin-top:12px">
          <label class="field"><span>Modo</span><select id="pfImMode"><option value="add" ${mode==='add'?'selected':''}>Agregar a mi portafolio</option><option value="replace" ${mode==='replace'?'selected':''}>Reemplazar todo mi portafolio (${P.tx.length} compras actuales)</option></select></label>
          <label class="inline" style="align-self:end;padding-bottom:8px"><input type="checkbox" id="pfImSkipDup" ${skipDup?'checked':''} ${mode==='replace'?'disabled':''}> Omitir compras ya registradas</label>
          ${err.length?`<label class="inline" style="align-self:end;padding-bottom:8px"><input type="checkbox" id="pfImSkipErr" ${skipErr?'checked':''}> Importar solo las filas sin errores</label>`:''}
        </div>
        <div class="table-wrap" style="max-height:340px;margin-top:10px"><table class="list-table"><thead><tr><th>Fila</th><th>Ticker</th><th>Empresa</th><th>Fecha</th><th>Cantidad</th><th>Precio</th><th>Comisión</th><th>Total</th><th>Estado</th></tr></thead><tbody>
          ${[...R].sort((a,b)=>(b.errors.length?2:b.warnings.length?1:0)-(a.errors.length?2:a.warnings.length?1:0)||a.row-b.row).map(r=>`<tr${r.errors.length?' style="background:color-mix(in srgb,var(--danger) 7%,transparent)"':''}><td>${r.row}</td><td><b>${esc(r.ticker||'—')}</b></td><td>${esc(r.company_name||'—')}</td>
            <td>${r.trade_date&&r.trade_date!=='invalid'?fmtDate(r.trade_date):esc(r.rawDate??'—')}</td><td>${isNum(r.quantity)?qf.format(r.quantity):'—'}</td><td>${isNum(r.price)?money(r.price):'—'}</td>
            <td>${isNum(r.fees)?money(r.fees):'—'}</td><td>${isNum(r.price)&&isNum(r.quantity)?money(r.price*r.quantity+(r.fees||0)):'—'}</td>
            <td style="white-space:normal;min-width:220px">${status(r)}</td></tr>`).join('')}
        </tbody></table></div>
        ${err.length&&!skipErr?`<div class="notice err">Hay ${err.length} fila(s) con errores. Corrige el archivo y vuelve a cargarlo, o marca “Importar solo las filas sin errores”.</div>`:''}
        ${mode==='replace'?`<div class="notice warn">Se <b>eliminarán tus ${P.tx.length} compras actuales</b> y se reemplazarán por las ${sel.length} del archivo.</div>`:''}
        <div class="muted small" style="margin-top:8px">Se importarán <b>${sel.length}</b> compras por un total invertido de <b>${money(total)}</b>. Las advertencias no impiden importar. La importación es “todo o nada”: si algo falla, no se guarda ninguna fila.</div>`;
      $('pfImMode').onchange=show; $('pfImSkipDup').onchange=show; if($('pfImSkipErr')) $('pfImSkipErr').onchange=show;
      $('pfImGo').disabled=!sel.length||(err.length&&!skipErr);
      $('pfImGo').textContent=sel.length?`Importar ${sel.length} compra(s)`:'Importar';
      parsed.selected=sel; parsed.mode=mode;
    }
    async function handle(f){
      if(!f) return;
      if(f.size>10*1024*1024) return toast('El archivo supera 10 MB.','error');
      fileName=f.name; drop.firstChild.textContent=`📄 ${f.name} — clic para cambiar`;
      loading(true,'Leyendo y validando el archivo…');
      try{
        const res=readSheet(new Uint8Array(await f.arrayBuffer()));
        if(!res.rows.length) throw new Error('El archivo no tiene compras debajo de los encabezados.');
        if(res.rows.length>2000) throw new Error('Máximo 2000 compras por importación.');
        if(!P.instruments.length) await loadInstruments();
        const hist=await closesFor(res.rows.filter(r=>P.byTicker.has(r.ticker)&&r.trade_date&&r.trade_date!=='invalid'));
        parsed={...res,rows:validateImportRows(res.rows,hist)}; show();
      }catch(e){ parsed=null; $('pfImGo').disabled=true; $('pfImInfo').innerHTML=`<div class="notice err">${esc(errMsg(e))}</div>`; }
      finally{ loading(false); }
    }
    $('pfImGo').onclick=async()=>{
      const sel=parsed?.selected||[]; if(!sel.length) return;
      if(parsed.mode==='replace'&&P.tx.length&&!await confirmDialog({title:'Reemplazar portafolio',body:`Se eliminarán tus <b>${P.tx.length}</b> compras actuales y se cargarán <b>${sel.length}</b> desde el archivo. No se puede deshacer.`,confirmText:'Reemplazar',danger:true,requireText:'REEMPLAZAR'})) return openImport();
      loading(true,`Importando ${sel.length} compras…`);
      try{
        const payload=sel.map(r=>({row:r.row,ticker:r.ticker,company_name:r.company_name,trade_date:r.trade_date,quantity:Math.round(r.quantity*1e6)/1e6,price:r.price,fees:r.fees||0,notes:r.notes}));
        const {data,error}=await sb.rpc('import_portfolio',{p_rows:payload,p_replace:parsed.mode==='replace'});
        if(error) throw error;
        closeModal(); toast(`✓ ${data.inserted} compras importadas${data.removed?` · ${data.removed} reemplazadas`:''}.`,'',6000);
        await loadTx(); await loadHistory(); compute(); render(); syncMarket();
      }catch(e){ toast('No se importó ninguna compra: '+errMsg(e),'error',9000); }
      finally{ loading(false); }
    };
  }

  /* ---------- Exportar ---------- */
  function exportCSV(){
    const cols=['trade_date','ticker','company_name','sector','quantity','price','fees','invested','market_price','market_price_date','market_value','notes'];
    const e=v=>v==null?'':/[",\n;]/.test(String(v))?`"${String(v).replace(/"/g,'""')}"`:v;
    const csv=[cols.join(','),...P.tx.map(t=>cols.map(c=>e(t[c])).join(','))].join('\n');
    const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8'}));
    a.download=`mi_portafolio_${limaToday()}.csv`; a.click(); URL.revokeObjectURL(a.href);
  }

  /* ---------- Navegación y eventos ---------- */
  function setView(v){
    $('appView').dataset.view=v;
    document.querySelectorAll('.viewnav [data-view]').forEach(b=>{ b.classList.toggle('active',b.dataset.view===v); b.setAttribute('aria-selected',b.dataset.view===v); });
    try{ localStorage.setItem('view',v); }catch(_){}
    if(v==='portfolio') render();
    else if(v==='market'&&window._mineDirty&&typeof window.applyFilters==='function'){ window._mineDirty=false; window.applyFilters(); }
    else if(typeof window.render==='function') window.render(); // render() del mercado (app.js)
  }
  document.querySelectorAll('.viewnav [data-view]').forEach(b=>b.onclick=()=>setView(b.dataset.view));
  $('pfAddBtn').onclick=()=>openForm(); $('pfEmptyAdd').onclick=()=>openForm();
  $('pfImportBtn').onclick=openImport; $('pfEmptyImport').onclick=openImport;
  $('pfExportBtn').onclick=exportCSV;
  $('pfQ').addEventListener('input',renderTable);
  $('pfTabs').addEventListener('click',e=>{ const t=e.target.dataset.pft; if(t){ P.tab=t; renderTable(); } });
  $('pfTbl').tHead.addEventListener('click',e=>{ const th=e.target.closest('th'); if(!th||th.dataset.k==='_act') return; const s=P.sort[P.tab], k=th.dataset.k;
    if(s.k===k) s.d*=-1; else { s.k=k; s.d=['ticker','company','sector','company_name'].includes(k)?1:-1; } renderTable(); });
  $('pfTbl').tBodies[0].addEventListener('click',e=>{
    const ed=e.target.closest('[data-edit]'), del=e.target.closest('[data-del]');
    if(ed) return openForm({tx:P.tx.find(t=>t.id==ed.dataset.edit)});
    if(del) return deleteTx(P.tx.find(t=>t.id==del.dataset.del));
    const tr=e.target.closest('tr[data-inst]'); if(tr) openPosition(Number(tr.dataset.inst));
  });
  try{ const v=localStorage.getItem('view'); if(v==='portfolio') $('appView').dataset.view='portfolio'; }catch(_){}
  setTimeout(()=>setView($('appView').dataset.view||'market'),0);

  // Tickers con posición (para el filtro "Mi portafolio" de Mercado)
  const tickers=()=>P.positions.map(p=>p.ticker);
  window.Portfolio={refresh,reset,openForm,renderCharts,setView,tickers};
})();
