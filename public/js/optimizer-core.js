/* =====================================================================
   Motor de optimización de portafolios (Markowitz, media-varianza)
   - Solo posiciones largas, suma de pesos = 100 %, límites mín./máx. por activo
   - Rendimientos y covarianzas anualizados a partir de rendimientos diarios
   Sin dependencias: se usa en el navegador (window.OptCore) y en Node (tests).
   ===================================================================== */
(function(root){
  'use strict';
  const dot=(a,b)=>{ let s=0; for(let i=0;i<a.length;i++) s+=a[i]*b[i]; return s; };
  const matVec=(M,v)=>M.map(r=>dot(r,v));
  const quad=(S,w)=>dot(w,matVec(S,w));

  // Modelo anual a partir de la salida de return_stats (orden = ids)
  function buildModel(stats, ids){
    const ppy=stats.periods_per_year||252, idx=new Map(ids.map((id,i)=>[id,i])), n=ids.length;
    const mu=new Array(n).fill(NaN), S=[...Array(n)].map(()=>new Array(n).fill(0)), total=new Array(n).fill(NaN);
    for(const a of stats.assets){ const i=idx.get(a.instrument_id); if(i===undefined) continue; mu[i]=a.mu_daily*ppy; total[i]=a.total_return; }
    for(const c of stats.cov){ const i=idx.get(c.i), j=idx.get(c.j); if(i===undefined||j===undefined) continue; S[i][j]=S[j][i]=c.c*ppy; }
    const vol=S.map((r,i)=>Math.sqrt(Math.max(r[i],0)));
    const corr=S.map((r,i)=>r.map((c,j)=>vol[i]>0&&vol[j]>0?c/(vol[i]*vol[j]):(i===j?1:0)));
    return {n,mu,S,vol,corr,total,observations:stats.observations,from:stats.from,to:stats.to};
  }

  // Proyección euclidiana sobre {sum w = 1, lb <= w <= ub}
  function project(v,lb,ub){
    let lo=Math.min(...v.map((x,i)=>x-ub[i]))-1, hi=Math.max(...v.map((x,i)=>x-lb[i]))+1;
    const f=t=>v.reduce((s,x,i)=>s+Math.min(ub[i],Math.max(lb[i],x-t)),0)-1;
    for(let k=0;k<100;k++){ const m=(lo+hi)/2; if(f(m)>0) lo=m; else hi=m; }
    const t=(lo+hi)/2; return v.map((x,i)=>Math.min(ub[i],Math.max(lb[i],x-t)));
  }
  function maxEig(S){ let v=S.map(()=>1), l=0; for(let k=0;k<200;k++){ const w=matVec(S,v), nrm=Math.sqrt(dot(w,w))||1; v=w.map(x=>x/nrm); l=nrm; } return l; }

  // min  w'Sw - lam*mu'w   s.a. sum w = 1, lb <= w <= ub   (FISTA con proyección)
  function solve(model,lam,lb,ub,warm){
    const {S,mu,n}=model; if(!model._L) model._L=maxEig(S); const step=1/(2*model._L);
    let x=warm?project(warm,lb,ub):project(new Array(n).fill(1/n),lb,ub), y=x.slice(), t=1;
    for(let k=0;k<20000;k++){
      const g=matVec(S,y).map((v,i)=>2*v-lam*mu[i]);
      const xn=project(y.map((v,i)=>v-step*g[i]),lb,ub);
      const tn=(1+Math.sqrt(1+4*t*t))/2;
      y=xn.map((v,i)=>v+((t-1)/tn)*(v-x[i]));
      let d=0; for(let i=0;i<n;i++) d=Math.max(d,Math.abs(xn[i]-x[i]));
      x=xn; t=tn;
      if(d<1e-12&&k>50) break;
      if(k%200===0){ // reinicio adaptativo
        const fx=quad(S,x)-lam*dot(mu,x), fy=quad(S,y)-lam*dot(mu,y); if(fy>fx){ y=x.slice(); t=1; } }
    }
    return x;
  }
  const stats=(model,w,rf)=>{ const r=dot(model.mu,w), v=Math.sqrt(Math.max(quad(model.S,w),0)); return {ret:r,vol:v,sharpe:v>0?(r-rf)/v:null}; };

  // Máximo retorno alcanzable con los límites (programa lineal: llenar por mayor rendimiento)
  function maxReturnPortfolio(model,lb,ub){
    const w=lb.slice(); let rem=1-w.reduce((a,b)=>a+b,0);
    const order=model.mu.map((m,i)=>i).sort((a,b)=>model.mu[b]-model.mu[a]);
    for(const i of order){ const add=Math.min(ub[i]-w[i],rem); w[i]+=add; rem-=add; if(rem<=1e-15) break; }
    return w;
  }

  function optimize(model,opt){
    const n=model.n, rf=opt.riskFree, target=opt.targetReturn, maxVol=opt.maxVol;
    const lb=new Array(n).fill(opt.minWeight), ub=new Array(n).fill(opt.maxWeight);
    if(opt.lb) opt.lb.forEach((v,i)=>{ if(v!=null) lb[i]=v; });
    if(opt.ub) opt.ub.forEach((v,i)=>{ if(v!=null) ub[i]=v; });
    const sLb=lb.reduce((a,b)=>a+b,0), sUb=ub.reduce((a,b)=>a+b,0);
    if(sLb>1+1e-9) return {error:`Los pesos mínimos suman ${(sLb*100).toFixed(1)} % (más de 100 %). Reduce el mínimo por acción.`};
    if(sUb<1-1e-9) return {error:`Los pesos máximos suman ${(sUb*100).toFixed(1)} % (menos de 100 %). Aumenta el máximo por acción o agrega más acciones.`};
    if(lb.some((l,i)=>l>ub[i])) return {error:'El peso mínimo no puede ser mayor que el máximo.'};

    const cache=new Map();
    const at=lam=>{ const k=lam.toPrecision(10); if(!cache.has(k)){ const w=solve(model,lam,lb,ub,cache.size?[...cache.values()].pop().w:null); cache.set(k,{lam,w,...stats(model,w,rf)}); } return cache.get(k); };
    const minVar=at(0);
    const wMax=maxReturnPortfolio(model,lb,ub), maxRet={lam:Infinity,w:wMax,...stats(model,wMax,rf)};
    // λ alto que ya está prácticamente en el máximo retorno
    let lamHi=1; while(at(lamHi).ret<maxRet.ret-1e-7&&lamHi<1e7) lamHi*=2;
    const byLam=(cond)=>{ let lo=0,hi=lamHi; for(let k=0;k<80;k++){ const m=(lo+hi)/2; if(cond(at(m))) hi=m; else lo=m; } return at(hi); };

    // Frontera eficiente (para el gráfico y el máximo Sharpe)
    const frontier=[minVar];
    for(let k=1;k<=60;k++){ const lam=lamHi*Math.pow(k/60,3); frontier.push(at(lam)); }
    frontier.push(maxRet);
    let best=frontier.reduce((b,p)=>p.sharpe!=null&&(b==null||p.sharpe>b.sharpe)?p:b,null);
    if(best){ // refinamiento por sección dorada alrededor del mejor punto
      const i=frontier.indexOf(best); let a=frontier[Math.max(0,i-1)].lam, b=Math.min(frontier[Math.min(frontier.length-1,i+1)].lam,lamHi);
      if(!isFinite(b)) b=lamHi; const g=(Math.sqrt(5)-1)/2;
      for(let k=0;k<60;k++){ const c=b-g*(b-a), d=a+g*(b-a); if((at(c).sharpe??-1e9)>(at(d).sharpe??-1e9)) b=d; else a=c; }
      const cand=at((a+b)/2); if((cand.sharpe??-1e9)>best.sharpe) best=cand;
    }
    const maxSharpe=best;

    // Portafolio de mínimo riesgo que alcanza la rentabilidad objetivo
    let forTarget=null, reachable=target<=maxRet.ret+1e-9;
    if(reachable){
      if(minVar.ret>=target) forTarget=minVar;
      else if(maxRet.ret-target<1e-6) forTarget=maxRet;
      else forTarget=byLam(p=>p.ret>=target);
    }
    // Portafolio de mayor rendimiento dentro del riesgo máximo
    let withinRisk=null, riskFeasible=minVar.vol<=maxVol+1e-9;
    if(riskFeasible){
      if(maxRet.vol<=maxVol) withinRisk=maxRet;
      else { let lo=0,hi=lamHi; for(let k=0;k<80;k++){ const m=(lo+hi)/2; if(at(m).vol<=maxVol) lo=m; else hi=m; } withinRisk=at(lo); }
    }

    let status, recommended, alternative=null;
    if(!riskFeasible){ status='risk_infeasible'; recommended=minVar; alternative=reachable?forTarget:maxRet; }
    else if(reachable&&forTarget.vol<=maxVol+1e-9){ status='ok'; recommended=forTarget; }
    else if(reachable){ status='risk_limited'; recommended=withinRisk; alternative=forTarget; }
    else { status='unreachable'; recommended=withinRisk; alternative=maxRet; }

    return {status,recommended,alternative,minVar,maxSharpe,maxRet,forTarget,withinRisk,lb,ub,
            frontier:frontier.filter((p,i,a)=>i===0||Math.abs(p.vol-a[i-1].vol)>1e-6||Math.abs(p.ret-a[i-1].ret)>1e-6).sort((a,b)=>a.vol-b.vol)};
  }

  const api={buildModel,optimize,solve,project,portfolioStats:stats,maxReturnPortfolio};
  if(typeof module!=='undefined'&&module.exports) module.exports=api; else root.OptCore=api;
})(typeof window!=='undefined'?window:globalThis);
