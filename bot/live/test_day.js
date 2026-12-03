// 단타 시험: 가짜 시계 + 가짜 한투 서버로 하루를 몇 초 만에 돌려 봄
const fs=require('fs'),os=require('os'),path=require('path');
const BROKER=process.env.BROKER||'kis';const M=require(BROKER==='ls'?'../mock_ls.js':'../mock_kis.js');const {KIS}=require('../kis.js');const {LS}=require('../ls.js');
const isOrder=x=>BROKER==='ls'?x.path==='/overseas-stock/order':x.path.endsWith('/order');const DT=require('./daytrade.js');const S=require('./store.js');
let fail=0,n=0;const ok=(c,m)=>{n++;console.log((c?'통과':'실패')+' · '+m);if(!c)fail++};
const quiet=async f=>{const l=console.log;console.log=()=>{};try{return await f()}finally{console.log=l}};
// path: 미국 시각(분) → 나스닥 추종 가격
async function day(pathFn,{mode='demo',auto=true,allow=false,ledger=true,startET=9*60}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dt'));const s=JSON.parse(fs.readFileSync(path.join(__dirname,'settings.example.json'),'utf8'));
  s.모드=mode;s.자동주문=auto;s.증권사=BROKER;s.단타.실전허용=allow;fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify(s));
  const ratio=274.35/666.26;const srv=await M.start({mode,cash:10000,base:{QQQ:660,QQQM:660*ratio}});
  if(ledger)S.wj(path.join(dir,'ledger_'+mode+'.json'),{mode,fx:1319.47,budgetUSD:2273.64,rules:{r1:{cash:568.41,pos:{}},r10:{cash:568.41,pos:{}},r5:{cash:568.41,pos:{}},day:{cash:568.41,pos:{}}},history:[]});
  let ms=Date.parse('2026-12-08T14:00:00Z')+(startET-9*60)*60e3;   // 미국 겨울: 9:00 = 14:00Z
  const set=()=>{const m=(ms-Date.parse('2026-12-08T14:00:00Z'))/60e3+9*60;const v=pathFn(m);srv.prices.QQQ=v;srv.prices.QQQM=+(v*ratio).toFixed(2)};set();
  const cfg={mode,baseUrl:srv.url,appkey:'k',appsecret:'s',cano:'12345678',prdt:'01',tokenFile:path.join(dir,'t.json'),gap:0};const kis=BROKER==='ls'?new LS(cfg):new KIS(cfg);
  const D=await quiet(()=>DT.main({dir,kis,clock:()=>new Date(ms),sleep:async x=>{ms+=x;set()},pollSec:20,orderPollMs:1}));
  const L=S.rj(path.join(dir,'ledger_'+mode+'.json'),null);srv.srv.close();return {D,L,srv,dir}}
const at=(m,h,mm)=>m>=h*60+mm;
(async()=>{
  // 1) 뚫고 올라가 목표 도달
  let r=await day(m=>m<600?664+((Math.floor(m)*7)%5)*0.5:m<630?666+(m-600)*0.05:Math.min(690,667.5+(m-630)*0.2));
  ok(r.D.entry&&r.D.why==='목표 도달'&&r.L.rules.day.pos.QQQM===undefined,'장 초반 최고가를 뚫으면 사고, 목표(+1.5%)에서 팜');
  ok(r.L.rules.day.cash>568.41&&r.D.pnlKRW>0,'수수료 빼고도 이익이 장부에 반영 ('+r.D.pnlKRW.toLocaleString()+'원)');
  ok(Object.values(r.srv.acct.pos).every(q=>!q),'장이 끝날 때 계좌에 단타 주식이 남지 않음');
  ok(r.L.rules.r1.cash===568.41&&r.L.rules.r10.cash===568.41,'다른 규칙 장부는 건드리지 않음');
  // 2) 사고 나서 떨어지면 손절
  r=await day(m=>m<600?664+((Math.floor(m)*7)%5)*0.5:m<615?667:667-(m-615)*0.15);
  ok(r.D.why==='손절'&&r.D.pnlKRW<0&&!r.srv.acct.pos.QQQM,'사고 나서 떨어지면 손절 ('+r.D.pnlKRW.toLocaleString()+'원)');
  // 3) 그대로 있으면 15:50에 정리
  r=await day(m=>m<600?664+((Math.floor(m)*7)%5)*0.5:m<615?667:667.5);
  ok(r.D.why==='장 마감 전 정리'&&!r.srv.acct.pos.QQQM,'목표·손절이 안 나면 15:50에 정리 (밤새 들고 있지 않음)');
  // 4) 뚫지 못하면 매매 없음
  r=await day(m=>664+((Math.floor(m)*7)%5)*0.5);
  ok(!r.D.entry&&!r.srv.seen.some(isOrder),'장 초반 최고가를 못 넘으면 매매 안 함');
  // 5) 실전인데 단타 허용 안 했으면 가상 기록만
  r=await day(m=>m<600?664+((Math.floor(m)*7)%5)*0.5:m<630?666+(m-600)*0.05:Math.min(690,667.5+(m-630)*0.2),{mode:'real'});
  ok(r.D.virtual&&r.D.entry&&!r.srv.seen.some(isOrder)&&r.L.rules.day.cash===568.41,'실전에서 단타 허용 전에는 주문 없이 가상 기록만');
  // 6) 장부가 없으면 쉼
  r=await day(m=>m<600?664:668,{ledger:false});ok(r.D.why==='장부 없음'&&!r.srv.seen.some(isOrder),'장부가 아직 없으면 쉼');
  console.log(fail?'\n문제 '+fail+'개 / '+n:'\n전부 통과 ('+n+'개'+(BROKER==='ls'?', 엘에스증권':'')+')');process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(1)});
