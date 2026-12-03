// 실시간 단타 (규칙 'day'): 한투 무료 실시간 시세로 장 시작 30분의 최고·최저를 보고, 위로 뚫으면 사고 그날 안에 판다
// 사용: node live/daytrade.js   (예약 실행이 미국 장 열리기 전에 부르면 장 끝날 때까지 돌고 스스로 끝남)
// 규칙(설정 "단타"): 9:30~10:00(시작분) 최고가를 넘고 어제 종가보다 높으면 매수(하루 1번, 14:30 전까지)
//   팔기: 목표 +1.5% / 손절 -0.75%(또는 장 시작 30분 최저가 아래) / 15:50 무조건 정리. 신호는 나스닥 추종, 주문은 큐큐큐엠
// 실전에서는 설정 "단타.실전허용": true 가 아니면 주문 없이 '가상 기록'만 남김. 수수료(사고팔 때 각 0.25%)를 빼고 남는지 보려는 것
const path=require('path');const C=require('./core.js'),S=require('./store.js');const {sleep}=require('../kis.js');const BR=require('../broker.js');const {execOrder}=require('./exec.js');
const hm=x=>{const [h,m]=x.split(':');return +h*60+(+m)};
const won=x=>Math.round(x).toLocaleString('ko-KR')+'원';
async function main(opt={}){
  const dir=opt.dir||S.DIR,p=S.P(dir);const now=()=>opt.clock?opt.clock():new Date();const wait=ms=>opt.sleep?opt.sleep(ms):sleep(ms);
  const s=S.settings(dir),cfg=s.단타,mode=s.모드,fee=(s.수수료??0.25)/100;const {say}=S.logger(dir,'단타');
  const rule=s.규칙.find(r=>r.종류==='단타');if(!rule||!cfg){say('단타 규칙이 설정에 없음');return {skipped:'없음'}}
  let t=C.et(now());if(t.dow<1||t.dow>5){say('주말이라 쉼');return {skipped:'주말'}}
  if(t.hm>=16*60){say('오늘 장이 끝나서 쉼');return {skipped:'장 끝'}}
  const virtual=!s.자동주문||s.가상주문===true||(mode==='real'&&!cfg.실전허용);
  const kis=opt.kis||BR.load(s,mode);const exf=p.exch.replace(/\.json$/,'_'+(kis.broker||'kis')+'.json');const sf=path.join(dir,'daytrade_'+mode+'.json');const st=S.rj(sf,{days:{}});
  if(st.days[t.date]&&st.days[t.date].done){say('오늘 단타는 이미 끝남');return {skipped:'끝남'}}
  const poll=(opt.pollSec??20)*1000,orEnd=9*60+30+(cfg.시작분||30),entryEnd=hm(cfg.진입마감||'14:30'),exitAt=hm(cfg.청산||'15:50');
  const sig=cfg.신호상품||'QQQ',tw=cfg.주문상품||'QQQM';
  const EXC=S.rj(exf,{});for(const k of [sig,tw])if(!EXC[k]){EXC[k]=await kis.resolve(k);delete EXC[k].price;S.wj(exf,EXC)}
  const D={date:t.date,mode,virtual,hi:null,lo:null,base:null,ticks:0,entry:null,exit:null,why:null,pnlKRW:0};st.days[t.date]=D;
  say('== 단타 시작 '+t.date+(virtual?' (가상 기록만 — 주문 안 냄)':' (모의투자 주문)'));
  while(C.et(now()).hm<9*60+30)await wait(60000);
  let hold=null;
  for(;;){t=C.et(now());if(t.hm>=16*60)break;
    let q,qt;try{q=await kis.quote(EXC[sig].q,sig);qt=await kis.price(EXC[tw].q,tw)}catch(e){say('시세 실패: '+e.message);await wait(poll);continue}
    if(!(q.last>0&&qt>0)){await wait(poll);continue}
    D.ticks++;D.base=q.base||D.base;
    if(t.hm<orEnd){D.hi=Math.max(D.hi??q.last,q.last);D.lo=Math.min(D.lo??q.last,q.last);await wait(poll);continue}
    if(!hold&&!D.entry&&t.hm<entryEnd&&D.hi&&q.last>D.hi&&(!D.base||q.last>D.base)){
      // 매수: 장부 'day' 칸의 현금으로 1주 단위
      let unlock;try{unlock=await S.lock('단타',dir,600000)}catch(e){say('장부 잠금 대기 초과 — 이번엔 건너뜀');await wait(poll);continue}
      try{
        const lf=path.join(dir,'ledger_'+mode+'.json');const L=S.rj(lf,null);
        if(!L||!L.rules.day){say('장부가 아직 없어 오늘은 쉼 (주간 실행이 처음 돌면 생김)');D.why='장부 없음';break}
        const qty=Math.floor(L.rules.day.cash/(qt*(1+fee+0.006)));if(qty<1){say('단타 장부 돈이 1주 값보다 적음');D.why='돈 부족';break}
        let x;if(virtual)x={filled:qty,price:qt};else x=await execOrder(kis,{side:'buy',sym:tw,excg:EXC[tw].o,qty,px:qt,slip:0.005,now:now(),pollMs:opt.orderPollMs??3000,tries:10,say});
        if(x.filled>0){if(!virtual){C.allocate(L,{sym:tw,side:'buy',qty:x.filled,alloc:{day:x.filled}},x.filled,x.price,{fee});S.wj(lf,L)}
          hold={qty:x.filled,px:x.price,sig:q.last,stop:Math.max(D.lo,q.last*(1-cfg.손절/100)),target:q.last*(1+cfg.목표수익/100)};
          D.entry={at:new Date(now()).toISOString(),sig:q.last,px:x.price,qty:x.filled};say('매수 '+x.filled+'주 (1주 '+won(x.price*(L.fx||1350))+') · 뚫은 값 '+D.hi.toFixed(2)+' · 손절선 '+hold.stop.toFixed(2)+' · 목표 '+hold.target.toFixed(2))}
        else{D.why='매수 체결 안 됨';D.entry={failed:true}}
      }finally{unlock()}}
    if(hold){const loss=(qt-hold.px)*hold.qty/(hold.px*hold.qty);
      const why=q.last>=hold.target?'목표 도달':q.last<=hold.stop?'손절':t.hm>=exitAt?'장 마감 전 정리':loss<=-(cfg.하루최대손실||2)/100?'하루 손실 한도':null;
      if(why){let unlock;try{unlock=await S.lock('단타',dir,600000)}catch(e){say('장부 잠금 대기 초과 — 다시 시도');await wait(poll);continue}
      try{
        const lf=path.join(dir,'ledger_'+mode+'.json');const L=S.rj(lf);
        let x;if(virtual)x={filled:hold.qty,price:qt};else x=await execOrder(kis,{side:'sell',sym:tw,excg:EXC[tw].o,qty:hold.qty,px:qt,slip:0.005,now:now(),pollMs:opt.orderPollMs??3000,tries:10,say});
        if(x.filled>0){if(!virtual){C.allocate(L,{sym:tw,side:'sell',qty:x.filled,alloc:{day:-x.filled}},x.filled,x.price,{fee});S.wj(lf,L)}
          const pnl=(x.price*(1-fee-0.0000206)-hold.px*(1+fee))*x.filled;D.pnlKRW+=Math.round(pnl*(L.fx||1350));
          hold.qty-=x.filled;say('매도 '+x.filled+'주 ('+why+') · 이번 손익 '+won(pnl*(L.fx||1350))+' (수수료 뺀 값)')}
        if(hold.qty<=0){D.exit={at:new Date(now()).toISOString(),sig:q.last,px:x.price,why};D.why=why;hold=null;break}
      }finally{unlock()}}}
    if(!hold&&D.entry)break;
    if(!hold&&t.hm>=entryEnd){D.why=D.why||'뚫지 못함 — 매매 없음';break}
    await wait(poll)}
  if(hold){D.why='정리 못 하고 남음';say('!! 단타 주식 '+hold.qty+'주가 남아 있습니다');await S.notify(s,'단타 정리 실패','큐큐큐엠 '+hold.qty+'주가 팔리지 않고 남아 있습니다. 한투 앱에서 확인하세요.')}
  D.done=true;S.wj(sf,st);
  const all=Object.values(st.days).filter(d=>d.entry&&!d.entry.failed);const tot=all.reduce((a,d)=>a+d.pnlKRW,0);
  say('== 단타 끝: '+(D.why||'')+' · 오늘 '+won(D.pnlKRW)+' · 지금까지 '+all.length+'번 거래, 합계 '+won(tot)+' (수수료 뺀 값)');
  if(D.entry&&!D.entry.failed)await S.notify(s,'단타 결과'+(virtual?' (가상)':''),D.why+' · 오늘 '+won(D.pnlKRW)+' · 누적 '+all.length+'번 '+won(tot));
  return D}
if(require.main===module)main().then(()=>process.exit(0)).catch(e=>{console.error('오류: '+e.message);process.exit(1)});
module.exports={main};
