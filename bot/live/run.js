// 주간 규칙 자동매매 (한투 계좌 하나를 규칙별 장부로 나눠 씀)
// 사용: node live/run.js            → 미국 정규장 시간이면 실행 (예약 실행이 매일 부름. 이미 목표대로면 아무것도 안 함)
//       node live/run.js --check    → 장 시간과 상관없이 계산만 하고 주문 안 냄 (지금확인)
// 안전장치: 설정의 "자동주문": true 일 때만 주문. 실전은 "실전확인" 문구까지 있어야 함. 한 번 주문 금액 상한. 자료 10일 넘으면 멈춤.
const fs=require('fs'),path=require('path');
const C=require('./core.js'),S=require('./store.js');const BR=require('../broker.js');const {execOrder}=require('./exec.js');
const ORIG=['QQQ','SPY','GLD','TLT'];
const PHRASE='실제 돈으로 주문합니다';
const r2=x=>Math.round(x*100)/100;
const won=x=>Math.round(x).toLocaleString('ko-KR')+'원';

async function main(opt={}){
  const dir=opt.dir||S.DIR,p=S.P(dir),now=opt.now||new Date(),check=!!opt.check;
  const s=S.settings(dir);const mode=s.모드;const {say,lines}=S.logger(dir,check?'확인':'주간');
  const fee=(s.수수료??0.25)/100;
  const NM=Object.assign({QQQM:'나스닥(큐큐큐엠)',SPYM:'에스앤피500(에스피와이엠)',GLDM:'금(지엘디엠)',TLT:'미국 장기국채',QQQ:'나스닥 추종',SPY:'에스앤피500',GLD:'금'},s.상품이름||{});const nm=k=>NM[k]||k;
  const warn=[];const stop=m=>{throw Object.assign(new Error(m),{stop:true})};
  const t=C.et(now);
  if(!check&&!opt.force&&!C.inSession(now)){say('미국 정규장 시간이 아니라 건너뜀 (미국 '+t.date+' '+Math.floor(t.hm/60)+':'+String(t.hm%60).padStart(2,'0')+')');return {skipped:true}}
  // 가상주문: 실제 시세로 계산하고 체결도 현재가로 가정해 장부에만 적음 (증권사에 주문 안 냄). 모의투자가 미국 주식을 지원하지 않을 때 쓰는 2주 시험용
  const virt=s.가상주문===true;
  const live=!check&&(s.자동주문===true||virt);
  if(live&&!virt&&mode==='real'&&s.실전확인!==PHRASE)stop('실전 모드인데 "실전확인" 칸에 \''+PHRASE+'\' 문구가 없어 주문하지 않습니다');
  const kis=opt.kis||BR.load(s,mode);const exf=p.exch.replace(/\.json$/,'_'+(kis.broker||'kis')+'.json');
  const unlock=opt.noLock?()=>{}:await S.lock('주간',dir);
  try{
    say('== '+(BR.NAME[s.증권사||'kis']||'')+' '+(mode==='real'?'실전':'모의투자')+' · '+(virt&&live?'가상 주문 (증권사에 주문 안 냄, 장부에만 기록)':live?'자동 주문':'확인만 (주문 안 냄)')+' · 미국 '+t.date);
    // 1) 주간 자료: 마지막으로 끝난 주까지 한투 일봉으로 채움
    let D=S.rj(p.weekly,null);
    if(!D){const R=S.rj(path.join(S.BOT,'data','weekly.json'));D={updated:R.updated,dates:R.dates,assets:Object.fromEntries(ORIG.map(k=>[k,R.assets[k]]))}}
    const lastDoneFri=(()=>{const f=C.friday(t.date);const done=t.dow===6||t.dow===0||(t.dow===5&&t.hm>=16*60+30);return done?f:C.dstr(C.dnum(f)-7)})();
    if(C.monday(D.dates.at(-1))<C.monday(lastDoneFri)){
      const EX0=S.rj(exf,{});const add={};
      for(const k of ORIG){if(!EX0[k]){EX0[k]=await kis.resolve(k);delete EX0[k].price;S.wj(exf,EX0)}add[k]=C.weeksFromDaily(await kis.daily(EX0[k].q,k,'0'),now)}
      const m=C.mergeWeekly(D,add);D=m.D;S.wj(p.weekly,D);say('주간 자료 '+m.added+'주 추가 → '+D.dates.at(-1)+(m.notes.length?' ('+m.notes.join(', ')+')':''))}
    const age=C.dnum(t.date)-C.dnum(D.dates.at(-1));
    if(age>10)stop('주간 자료가 '+age+'일 전 것이라 멈춥니다 ('+D.dates.at(-1)+')');
    // 2) 시작일 (처음 실행 때 정함)
    if(!s.시작일){s.시작일=D.dates.at(-1);if(!check){S.saveSettings(s,dir);say('시작일을 '+s.시작일+'로 정함')}else say('(처음 실행하면 시작일은 '+s.시작일+'로 정해짐)')}
    // 3) 규칙별 목표
    const SJ=S.rj(path.join(S.BOT,'strategies.json'));
    const weekly=s.규칙.filter(r=>r.전략);const T={};
    for(const r of weekly){const st=SJ.strategies.find(x=>x.id===r.전략);if(!st)stop('전략 '+r.전략+'번이 없습니다');T[r.id]=C.ruleTarget(D,st,s.시작일)}
    // 4) 주문 상품 거래소·현재가
    const twin=s.주문상품;const syms=new Set(Object.values(twin));
    const L0=S.rj(path.join(dir,'ledger_'+mode+(s.가상주문===true?'_virtual':'')+'.json'),null);
    if(L0)for(const id in L0.rules)for(const k in L0.rules[id].pos||{})syms.add(k);
    const EXC=S.rj(exf,{});const Q={};
    for(const k of syms){if(!EXC[k]){EXC[k]=await kis.resolve(k);delete EXC[k].price;S.wj(exf,EXC)}
      const q=await kis.quote(EXC[k].q,k);if(!(q.last>0))stop(k+' 현재가를 못 받았습니다');
      if(q.base>0&&Math.abs(q.last/q.base-1)>0.15)stop(k+' 현재가가 어제보다 15% 넘게 달라 멈춥니다 (자료 오류 의심)');Q[k]=q.last}
    // 5) 장부 (처음이면 계좌 달러를 규칙 비중대로 나눔)
    const lf=path.join(dir,'ledger_'+mode+(virt?'_virtual':'')+'.json');let L=L0;
    const first=[...syms][0];let b0={cash:0,fx:0};try{b0=await kis.buyable(EXC[first].o,first,r2(Q[first]))}catch(e){if(!virt)throw e}const fx=b0.fx||1350;
    if(!L){const budget=virt?s.전체최대원/fx:Math.min(b0.cash,s.전체최대원/fx);
      if(!(budget>1))stop('주문 가능한 달러가 없습니다 (달러 '+b0.cash+'). 한투 앱에서 환전하거나 원화로 바로 사는 서비스(통합증거금)를 확인하세요');
      L={mode,created:new Date().toISOString(),budgetUSD:r2(budget),fx,rules:{},history:[]};
      for(const r of s.규칙)L.rules[r.id]={name:r.이름,cash:budget*r.비중/100,pos:{}};
      say((check?'(확인만이라 저장 안 함) 처음 실행하면 장부를 이렇게 만듦: ':'장부 새로 만듦: ')+won(budget*fx)+' ('+budget.toFixed(2)+'달러)을 '+s.규칙.map(r=>r.이름+' '+r.비중+'%').join(', ')+'로 나눔');
      if(!check)S.wj(lf,L)}
    if(L.needsCheck){const nc=L.needsCheck;const f=(await kis.fills(C.dstr(C.dnum(nc.at)-3).replace(/-/g,''),t.ymd)).find(x=>x.odno===nc.odno);
      if(!f&&!check)stop('지난번 주문(번호 '+nc.odno+') 결과를 아직 확인하지 못했습니다. 한투 앱에서 확인 후 클로드에게 알려 주세요');
      if(f&&f.left>0&&!check){try{await kis.cancel(EXC[nc.o.sym].o,nc.o.sym,nc.odno,f.left)}catch(e){}}
      if(f&&!check){C.allocate(L,nc.o,f.filled,f.filled?f.price:Q[nc.o.sym],{fee});delete L.needsCheck;S.wj(lf,L);say('지난번 확인 못 한 주문을 체결 내역으로 맞춤 ('+f.filled+'주)')}}
    for(const r of s.규칙)if(!L.rules[r.id])stop('장부에 '+r.이름+' 칸이 없습니다 — 규칙을 바꿨으면 장부를 새로 만들어야 합니다');
    // 6) 계좌와 장부 맞춰 보기: 계좌 주식이 장부 합보다 적으면 누가 따로 팔았거나 기록이 어긋난 것 → 멈춤
    const acct={};if(!virt)for(const h of await kis.balanceUS())acct[h.symb]=h.qty;
    const sum={};for(const id in L.rules)for(const [k,q] of Object.entries(L.rules[id].pos||{}))sum[k]=(sum[k]||0)+q;
    if(!virt)for(const k in sum)if((acct[k]||0)<sum[k])stop(nm(k)+' 계좌에는 '+(acct[k]||0)+'주인데 장부에는 '+sum[k]+'주입니다. 직접 팔았거나 기록이 어긋났습니다');
    for(const k in acct)if(acct[k]>(sum[k]||0))warn.push(nm(k)+' '+(acct[k]-(sum[k]||0))+'주는 프로그램 밖에서 산 것 — 건드리지 않음');
    // 7) 규칙별 원하는 수량 → 합친 주문
    const want={};
    for(const r of weekly){const tg=T[r.id];const d=C.desired(L.rules[r.id],tg,Q,twin,{fee});want[r.id]=d;
      const tn=Object.keys(tg.weights).map(k=>nm(twin[k]||k)).join('+')||'현금';
      say('· '+r.이름+': 목표 '+tn+' ('+tg.why+') · 지금 '+(Object.entries(L.rules[r.id].pos||{}).map(([k,q])=>nm(k)+' '+q+'주').join(', ')||'현금')+' · 장부 '+won(d.V*fx)+(d.changed?' → '+(Object.entries(d.pos).filter(([,q])=>q).map(([k,q])=>nm(k)+' '+q+'주').join(', ')||'전부 팔고 현금'):''))}
    const orders=C.netOrders(L,want);
    const buyKRW=orders.filter(o=>o.side==='buy').reduce((a,o)=>a+o.qty*Q[o.sym]*1.01*fx,0);
    if(!orders.length)say('주문할 것 없음 — 이미 목표대로');
    for(const o of orders)say('주문 계획: '+(o.side==='buy'?'매수':o.side==='sell'?'매도':'장부끼리 넘김')+' '+nm(o.sym)+' '+o.qty+'주 (약 '+won(o.qty*Q[o.sym]*fx)+') · '+Object.entries(o.alloc).map(([id,d])=>L.rules[id].name+' '+(d>0?'+':'')+d).join(', '));
    if(buyKRW>s.한번주문최대원)stop('이번 매수 금액 '+won(buyKRW)+'이 한 번 주문 상한 '+won(s.한번주문최대원)+'을 넘어 멈춥니다');
    const result={mode,live,orders:[],warn,dataUntil:D.dates.at(-1)};
    if(live&&orders.length){
      const pollMs=opt.pollMs??5000,tries=opt.tries??12;
      const exec=async(o,qty)=>{const x=await execOrder(kis,{side:o.side,sym:o.sym,excg:EXC[o.sym].o,qty,px:Q[o.sym],now,pollMs,tries,say});
        if(!x.error)say('  '+(o.side==='buy'?'매수':'매도')+' '+nm(o.sym)+' '+qty+'주 주문 (지정가 '+won(x.lim*fx)+', 주문번호 '+x.odno+')');
        if(x.unknown)say('  체결 내역에서 주문을 못 찾음 — 다음 실행 때 계좌로 다시 맞춤');return x};
      for(const o of orders){
        let qty=o.qty;
        if(o.side==='buy'&&!virt){const lim=r2(Q[o.sym]*1.01);const b=await kis.buyable(EXC[o.sym].o,o.sym,lim);const can=Math.floor(b.cash/(lim*(1+fee)));
          if(can<qty){say('  '+nm(o.sym)+' 살 돈이 모자라 '+qty+'주 → '+can+'주로 줄임');qty=can}}
        const x=o.side==='none'||qty<=0?{filled:0,price:Q[o.sym]}:virt?{filled:qty,price:Q[o.sym],odno:'가상'}:await exec(o,qty);
        if(x.unknown){L.needsCheck={o,odno:x.odno,at:t.date};S.wj(lf,L);stop(nm(o.sym)+' 주문(번호 '+x.odno+') 결과를 확인하지 못해 멈춥니다. 다음 실행 때 체결 내역으로 다시 확인합니다')}
        const got=C.allocate(L,o,x.filled,x.price,{fee});
        result.orders.push({sym:o.sym,side:o.side,want:o.qty,sent:qty,filled:x.filled,price:x.price,odno:x.odno,alloc:got});
        L.history.push({at:new Date().toISOString(),sym:o.sym,side:o.side,filled:x.filled,price:x.price,alloc:got});
        if(o.side!=='none')say('  체결 '+x.filled+'/'+qty+'주, 1주 평균 '+won(x.price*fx))}
      for(const r of weekly)if(want[r.id].changed)L.rules[r.id].last=t.date;
      // 장부 현금이 계좌보다 많으면(수수료 차이 등) 비율대로 줄임
      const bc=virt?{cash:Infinity}:await kis.buyable(EXC[first].o,first,r2(Q[first]));const lc=Object.values(L.rules).reduce((a,x)=>a+x.cash,0);
      if(bc.cash<lc-1)warn.push('계좌 주문 가능 달러('+bc.cash.toFixed(2)+')가 장부 현금 합('+lc.toFixed(2)+')보다 적음 — 매도 대금 정산 대기일 수 있음. 계속되면 점검 필요');
      S.wj(lf,L)}
    // 8) 현황 저장
    const val=id=>{const x=L.rules[id];return x.cash+Object.entries(x.pos||{}).reduce((a,[k,q])=>a+q*(Q[k]||0),0)};
    const status={at:new Date().toISOString(),mode,live,check,dataUntil:D.dates.at(-1),start:s.시작일,fx,
      rules:s.규칙.map(r=>({id:r.id,name:r.이름,valueKRW:Math.round(val(r.id)*fx),cashKRW:Math.round(L.rules[r.id].cash*fx),pos:L.rules[r.id].pos,target:T[r.id]?Object.keys(T[r.id].weights):null,why:T[r.id]?T[r.id].why:null})),
      totalKRW:Math.round(Object.keys(L.rules).reduce((a,id)=>a+val(id),0)*fx),orders:result.orders.length?result.orders:orders,warn,log:lines};
    S.wj(check?path.join(dir,'check.json'):p.status,status);
    for(const w of warn)say('주의: '+w);
    if(live&&result.orders.some(o=>o.filled>0))await S.notify(s,virt?'자동매매 가상 주문 (실제 주문 아님)':'자동매매 주문 체결',result.orders.filter(o=>o.filled>0).map(o=>(o.side==='buy'?'매수 ':'매도 ')+nm(o.sym)+' '+o.filled+'주, 1주 '+won(o.price*fx)).join('\n')+'\n합계 '+won(status.totalKRW));
    else if(!live&&!check&&orders.length)await S.notify(s,'자동매매 주문 예정 (확인만 모드)',orders.map(o=>(o.side==='buy'?'매수 ':o.side==='sell'?'매도 ':'장부끼리 ')+nm(o.sym)+' '+o.qty+'주').join('\n'));
    say('== 끝 · 장부 합계 '+won(status.totalKRW));
    return {...result,status,plan:orders,L,T,Q}}
  catch(e){say('!! 멈춤: '+e.message);if(!check)await S.notify(s,'자동매매 멈춤',e.message);throw e}
  finally{unlock()}}
if(require.main===module)main({check:process.argv.includes('--check'),force:process.argv.includes('--force')}).then(()=>process.exit(0)).catch(e=>{console.error('오류: '+e.message);process.exit(1)});
module.exports={main,PHRASE};
