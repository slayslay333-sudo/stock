// 실전·모의 자동매매 계산부 (주문을 내지 않는 순수 계산만 — 시험하기 쉽게 분리)
const E=require('../engine.js');
const pad=n=>String(n).padStart(2,'0');

// ── 미국 동부 시간 ───────────────────────────────────────────
function et(now=new Date()){
  const f=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false,weekday:'short'});
  const p=Object.fromEntries(f.formatToParts(now).map(x=>[x.type,x.value]));
  const date=p.year+'-'+p.month+'-'+p.day,hm=(+p.hour%24)*60+(+p.minute);
  return {date,ymd:date.replace(/-/g,''),hm,dow:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(p.weekday)}}
// 정규장 안인지 (휴장일은 모름 → 휴장일엔 주문이 체결되지 않아 취소되고 다음 날 다시 시도)
function inSession(now,from=9*60+35,to=15*60+55){const t=et(now);return t.dow>=1&&t.dow<=5&&t.hm>=from&&t.hm<=to}

// ── 날짜 계산 (문자열 YYYY-MM-DD, 시간대 영향 없게 UTC로) ──────────
const dnum=d=>Date.UTC(+d.slice(0,4),+d.slice(5,7)-1,+d.slice(8,10))/864e5;
const dstr=n=>{const x=new Date(n*864e5);return x.getUTCFullYear()+'-'+pad(x.getUTCMonth()+1)+'-'+pad(x.getUTCDate())};
const monday=d=>{const n=dnum(d),w=(new Date(n*864e5).getUTCDay()+6)%7;return dstr(n-w)};
const friday=d=>dstr(dnum(monday(d))+4);

// 일봉 → 주봉 [시가, 최저가, 종가], 날짜는 그 주 마지막 거래일. 아직 안 끝난 주는 뺌 (금요일 16:30 이후면 완성)
function weeksFromDaily(rows,now=new Date()){
  const t=et(now),g={};
  for(const r of rows.slice().sort((a,b)=>a.d<b.d?-1:1)){const k=monday(r.d);(g[k]=g[k]||[]).push(r)}
  const out=[];
  for(const k of Object.keys(g).sort()){const a=g[k],fr=friday(k);
    const done=t.date>fr||(t.date===fr&&t.hm>=16*60+30);if(!done)continue;
    out.push({d:a.at(-1).d,o:a[0].o,l:Math.min(...a.map(x=>x.l)),c:a.at(-1).c})}
  return out}

// 주간 자료 D(dates, assets{종목:[[시가,최저가,종가]]})에 새 주를 이어 붙임.
// 겹치는 주의 종가 비율로 옛 자료 전체를 같은 배율로 맞춤(배당·분할 조정 차이 흡수, 신호는 비율이라 그대로).
function mergeWeekly(D,add,{maxGapDays=10,maxMove=0.35,maxRatioDiff=0.03}={}){
  const syms=Object.keys(D.assets),wk=D.dates.map(monday);const notes=[];
  const A={};for(const s of syms)A[s]=D.assets[s].map(r=>r.slice());
  for(const s of syms){const w=add[s];if(!w||!w.length)throw new Error(s+' 새 시세가 없습니다');
    const rs=[];for(const x of w){const i=wk.indexOf(monday(x.d));if(i>=0)rs.push(x.c/A[s][i][2])}
    if(!rs.length)throw new Error(s+' 기존 자료와 겹치는 주가 없습니다 (자료가 너무 오래됨)');
    rs.sort((a,b)=>a-b);let r=rs[Math.floor(rs.length/2)];
    if(Math.abs(r-1)>maxRatioDiff){const f=r>1?Math.round(r):1/Math.round(1/r);
      if(Math.abs(f-1)>0.4&&Math.abs(r/f-1)<0.03)notes.push(s+' 주식 분할 반영 ×'+r.toFixed(3));
      else throw new Error(s+' 한투 시세와 기존 자료가 '+((r-1)*100).toFixed(1)+'% 다릅니다 (자료 오류 의심)')}
    if(Math.abs(r-1)>1e-9)for(const row of A[s])for(let k=0;k<3;k++)row[k]=+(row[k]*r).toFixed(4)}
  // 새 주: 모든 종목에 다 있는 주만
  const lastWk=wk.at(-1);const cand={};
  for(const s of syms)for(const x of add[s]){const m=monday(x.d);if(m>lastWk)(cand[m]=cand[m]||{})[s]=x}
  const dates=D.dates.slice();
  for(const m of Object.keys(cand).sort()){const c=cand[m];if(!syms.every(s=>c[s]))break;
    const d=syms.map(s=>c[s].d).sort().at(-1);
    if(dnum(d)-dnum(dates.at(-1))>maxGapDays)throw new Error('주간 자료 빈 곳: '+dates.at(-1)+' → '+d);
    for(const s of syms){const prev=A[s].at(-1)[2],x=c[s];
      if(Math.abs(x.c/prev-1)>maxMove||Math.abs(x.o/prev-1)>maxMove)throw new Error(s+' 한 주에 35% 넘게 움직임(자료 오류 의심): '+d);
      if(x.l>Math.min(x.o,x.c)*1.001)throw new Error(s+' 최저가가 시가·종가보다 높음: '+d);
      A[s].push([x.o,x.l,x.c])}
    dates.push(d)}
  return {D:{updated:new Date().toISOString(),dates,assets:A},added:dates.length-D.dates.length,notes}}

// ── 규칙 하나의 목표 ─────────────────────────────────────────
// 가상계좌와 똑같이 '시작일'부터 돌려서 지금 들고 있어야 할 것(원래 상품 기준)을 구함
function ruleTarget(D,strat,from){
  const s={...strat.s,from};const r=E.runAny(D,s);const last=r.eq.length?r.eq.at(-1)[0]:null;
  if(s.kind==='fixed'){const pend=r.pending.length>0;
    return {kind:'fixed',weights:{...s.w},rebal:pend,why:pend?(r.pending[0].why):'유지',simWeek:last}}
  const core=r.sleeves[0];let tgt=core.asset,why='유지';
  for(const p of r.pending.filter(p=>p.kind==='장타')){if(p.act==='매도'){tgt=null;why=p.why}else{tgt=p.asset;why=p.why}}
  if(!tgt&&why==='유지')why='현금으로 기다림 (오르는 쪽이 없음)';
  return {kind:'rotate',weights:tgt?{[tgt]:1}:{},rebal:false,why,simWeek:last}}

// ── 규칙 장부 하나가 가져야 할 주식 수 (실제 주문 상품, 1주 단위) ───────────
// led={cash(달러),pos{종목:주}}, tgt=ruleTarget, px{주문상품:가격}, twin{원래:주문상품}
function desired(led,tgt,px,twin,{fee=0.0025,buffer=0.012}={}){
  const pos=led.pos||{},held=Object.keys(pos).filter(s=>pos[s]>0);
  const V=led.cash+held.reduce((a,s)=>a+pos[s]*px[s],0);
  const W={};for(const [k,w] of Object.entries(tgt.weights))if(w>0)W[twin[k]||k]=w;
  const want=Object.keys(W);const same=held.length===want.length&&want.every(s=>pos[s]>0);
  const out={};for(const s of held)out[s]=pos[s];
  const unit=s=>px[s]*(1+fee+buffer);
  // 이미 같은 상품을 들고 있으면 팔지 않고, 남은 현금으로 1주 이상 살 수 있을 때만 더 삼 (일부만 체결됐던 것 채우기)
  if(same&&(tgt.kind==='rotate'||!tgt.rebal)){let cash=led.cash,add=false;
    for(let k=0;k<50;k++){const c=want.filter(s=>unit(s)<=cash+1e-9).sort((a,b)=>(out[a]*px[a]/V-W[a])-(out[b]*px[b]/V-W[b]));if(!c.length)break;out[c[0]]++;cash-=unit(c[0]);add=true}
    return {pos:out,V,changed:add}}
  for(const s of held)out[s]=0;
  let cash=V;for(const s of want){const q=Math.floor(V*W[s]/unit(s));out[s]=q;cash-=q*unit(s)}
  // 남은 돈으로 목표보다 가장 모자란 쪽을 1주씩 더 (적은 돈일 때 놀리는 돈 줄이기)
  for(let k=0;k<50;k++){const c=want.filter(s=>unit(s)<=cash+1e-9).sort((a,b)=>(out[a]*px[a]/V-W[a])-(out[b]*px[b]/V-W[b]));if(!c.length)break;out[c[0]]++;cash-=unit(c[0])}
  const changed=Object.keys(out).some(s=>(out[s]||0)!==(pos[s]||0));
  return {pos:out,V,changed}}

// 규칙들의 원하는 수량 → 종목별로 합친 실제 주문 (같은 종목을 한 규칙은 팔고 다른 규칙은 사면 서로 상쇄)
function netOrders(ledger,want){
  const syms=new Set();for(const id in want)for(const s in want[id].pos)syms.add(s);
  const out=[];
  for(const s of syms){const alloc={};let net=0;
    for(const id in want){const d=(want[id].pos[s]||0)-((ledger.rules[id].pos||{})[s]||0);if(d){alloc[id]=d;net+=d}}
    if(Object.keys(alloc).length)out.push({sym:s,side:net>0?'buy':net<0?'sell':'none',qty:Math.abs(net),alloc})}
  return out.sort((a,b)=>(a.side==='sell'?0:a.side==='none'?1:2)-(b.side==='sell'?0:b.side==='none'?1:2))}

// 체결 결과를 규칙 장부에 나눠 적음. filled=시장에서 실제로 체결된 수량, price=체결 평균가(없으면 현재가)
// 시장 주문과 반대쪽 규칙은 장부끼리 넘겨받은 것(수수료 없음), 같은 쪽 규칙은 앞에서부터 채움. 수수료는 받은 수량 비율로 나눔
function allocate(ledger,o,filled,price,{fee=0.0025,sec=0.0000206}={}){
  const R=ledger.rules,side=o.side;const res={};
  const sign=side==='buy'?1:side==='sell'?-1:0;
  const opp=Object.entries(o.alloc).filter(([,d])=>sign===0||Math.sign(d)!==sign);
  const same=Object.entries(o.alloc).filter(([,d])=>sign!==0&&Math.sign(d)===sign);
  const apply=(id,d,feeAmt)=>{const L=R[id];L.pos=L.pos||{};L.pos[o.sym]=(L.pos[o.sym]||0)+d;if(!L.pos[o.sym])delete L.pos[o.sym];
    L.cash+=-d*price-feeAmt;res[id]=(res[id]||0)+d};
  let internal=0;for(const [id,d] of opp){apply(id,d,0);internal+=Math.abs(d)}
  let avail=internal+filled;const mkt=filled*price*(side==='buy'?fee:fee+sec);
  const got=[];for(const [id,d] of same){const q=Math.min(Math.abs(d),avail);avail-=q;got.push([id,q])}
  const tot=got.reduce((a,[,q])=>a+q,0);
  for(const [id,q] of got)if(q)apply(id,sign*q,tot?mkt*q/tot:0);
  return res}

module.exports={et,inSession,weeksFromDaily,mergeWeekly,ruleTarget,desired,netOrders,allocate,monday,friday,dnum,dstr};
