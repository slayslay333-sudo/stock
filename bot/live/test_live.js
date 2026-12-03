// 자동매매(규칙별 장부) 전체 시험 — 가짜 한투 서버 사용, 실제 계좌·인터넷 필요 없음
const fs=require('fs'),os=require('os'),path=require('path');
const BROKER=process.env.BROKER||'kis';const M=require(BROKER==='ls'?'../mock_ls.js':'../mock_kis.js');const {KIS}=require('../kis.js');const {LS}=require('../ls.js');
const isOrder=x=>BROKER==='ls'?x.path==='/overseas-stock/order'&&x.body.COSAT00301InBlock1.OrdPtnCode!=='08':x.path.endsWith('/order');
const isCancel=x=>BROKER==='ls'?x.path==='/overseas-stock/order'&&x.body.COSAT00301InBlock1.OrdPtnCode==='08':x.path.endsWith('order-rvsecncl');const C=require('./core.js');const R=require('./run.js');const S=require('./store.js');
let fail=0,n=0;const ok=(c,m)=>{n++;console.log((c?'통과':'실패')+' · '+m);if(!c)fail++};
const W=JSON.parse(fs.readFileSync(path.join(__dirname,'..','data','weekly.json'),'utf8'));
const ORIG=['QQQ','SPY','GLD','TLT'];
// 주간 자료 → 그럴듯한 일봉 (겹치는 주는 주간 값과 똑같이 끝나게) + 그 뒤 몇 주 이어서 생성
function mkDaily(k,{scale=1,drift=0.002,until='2026-12-07',drift2=null,from2='9999'}={}){
  const out=[];const di=W.dates.findIndex(d=>d>='2026-06-01');
  for(let i=di;i<W.dates.length;i++){const [o,l,c]=W.assets[k][i].map(x=>x*scale);const end=W.dates[i];const mon=C.monday(end);
    const days=[];for(let d=C.dnum(mon);d<=C.dnum(end);d++)days.push(C.dstr(d));
    days.forEach((d,j)=>{const a=o+(c-o)*j/days.length,b=o+(c-o)*(j+1)/days.length;out.push({d,o:+a.toFixed(4),h:+(Math.max(a,b)*1.004).toFixed(4),l:+(j===0?l:Math.min(a,b)*0.998).toFixed(4),c:+b.toFixed(4)})})}
  let last=out.at(-1).c,d=C.dnum(out.at(-1).d)+1;
  while(C.dstr(d)<=until){const wd=new Date(d*864e5).getUTCDay();if(wd>=1&&wd<=5){const dr=C.dstr(d)>=from2?drift2:drift;const o=last,c=+(last*(1+dr)).toFixed(4);out.push({d:C.dstr(d),o,h:c*1.003,l:Math.min(o,c)*0.997,c});last=c}d++}
  return out}
const tmp=()=>fs.mkdtempSync(path.join(os.tmpdir(),'at'));
const NOW=new Date('2026-12-08T15:10:00Z'); // 미국 화요일 10:10
function setup(dir,ch={}){const s=JSON.parse(fs.readFileSync(path.join(__dirname,'settings.example.json'),'utf8'));Object.assign(s,{자동주문:true,증권사:BROKER},ch);fs.writeFileSync(path.join(dir,'settings.json'),JSON.stringify(s))}
const mk=(srv,mode)=>{const c={mode,baseUrl:srv.url,appkey:'k',appsecret:'s',cano:'12345678',prdt:'01',tokenFile:path.join(os.tmpdir(),'t_'+Math.random()+'.json'),gap:0};return BROKER==='ls'?new LS(c):new KIS(c)};
const quiet=async f=>{const l=console.log;console.log=()=>{};try{return await f()}finally{console.log=l}};
const daily=(o)=>Object.fromEntries(ORIG.map(k=>[k,mkDaily(k,o)]));
const ledSum=L=>{const s={};for(const id in L.rules)for(const [k,q] of Object.entries(L.rules[id].pos||{}))s[k]=(s[k]||0)+q;return s};
const ledCash=L=>Object.values(L.rules).reduce((a,x)=>a+x.cash,0);
(async()=>{
  // ── 계산부 단위 시험 ──
  const t=C.et(new Date('2026-12-08T15:10:00Z'));ok(t.date==='2026-12-08'&&t.hm===610&&t.dow===2,'미국 동부 시간 계산 (겨울 '+t.hm+'분)');
  ok(C.et(new Date('2026-07-07T14:00:00Z')).hm===600,'미국 동부 여름 시간 계산');
  ok(C.inSession(NOW)&&!C.inSession(new Date('2026-12-12T15:10:00Z'))&&!C.inSession(new Date('2026-12-08T13:00:00Z')),'정규장 시간 판단 (토요일·장 전 제외)');
  const wk=C.weeksFromDaily([{d:'2026-12-01',o:1,h:2,l:0.9,c:1.5},{d:'2026-12-04',o:1.5,h:2,l:1.2,c:1.8},{d:'2026-12-07',o:1.8,h:2,l:1.7,c:1.9}],NOW);
  ok(wk.length===1&&wk[0].d==='2026-12-04'&&wk[0].o===1&&wk[0].l===0.9&&wk[0].c===1.8,'일봉 → 주봉, 안 끝난 주는 뺌');
  const D0={dates:W.dates.slice(0,-3),assets:Object.fromEntries(ORIG.map(k=>[k,W.assets[k].slice(0,-3)]))};
  const add=k=>W.dates.slice(-6).map((d,j)=>{const r=W.assets[k][W.dates.length-6+j];return {d,o:r[0],l:r[1],c:r[2]}});
  let m=C.mergeWeekly(D0,Object.fromEntries(ORIG.map(k=>[k,add(k)])));
  ok(m.added===3&&m.D.dates.at(-1)===W.dates.at(-1)&&Math.abs(m.D.assets.QQQ.at(-1)[2]-W.assets.QQQ.at(-1)[2])<1e-6,'주간 자료 이어 붙이기 ('+m.added+'주)');
  m=C.mergeWeekly(D0,Object.fromEntries(ORIG.map(k=>[k,add(k).map(x=>({...x,o:x.o*1.01,l:x.l*1.01,c:x.c*1.01}))])));
  ok(Math.abs(m.D.assets.SPY[0][2]/D0.assets.SPY[0][2]-1.01)<1e-3,'배당 조정 차이(1%)는 옛 자료 전체를 같은 배율로 맞춤');
  let threw=null;try{C.mergeWeekly(D0,Object.fromEntries(ORIG.map(k=>[k,add(k).map(x=>({...x,c:x.c*1.06}))])))}catch(e){threw=e.message}
  ok(threw&&threw.includes('자료 오류'),'한투 시세와 6% 다르면 멈춤');
  m=C.mergeWeekly(D0,Object.fromEntries(ORIG.map(k=>[k,add(k).map(x=>k==='QQQ'?{...x,o:x.o/2,l:x.l/2,c:x.c/2}:x)])));
  ok(m.notes.some(x=>x.includes('분할')),'주식 분할(÷2)은 알아보고 반영');
  // 장부끼리 넘기기 + 수수료 나누기 + 돈 보존
  const L={rules:{a:{cash:100,pos:{X:2}},b:{cash:500,pos:{}},c:{cash:500,pos:{}}}};
  const o={sym:'X',side:'sell',qty:1,alloc:{a:-2,b:1}};const c0=ledCash(L);
  C.allocate(L,o,1,100,{fee:0.0025,sec:0});
  ok(L.rules.a.pos.X===undefined&&L.rules.b.pos.X===1&&Math.abs(ledCash(L)-c0-(100-0.25))<1e-9,'한 규칙은 팔고 다른 규칙은 살 때: 1주는 장부끼리, 1주만 시장에 매도 (수수료도 맞음)');
  const L2={rules:{a:{cash:1000,pos:{}},b:{cash:1000,pos:{}}}};C.allocate(L2,{sym:'X',side:'buy',qty:5,alloc:{a:3,b:2}},4,10,{fee:0.0025});
  ok(L2.rules.a.pos.X===3&&L2.rules.b.pos.X===1&&Math.abs(ledCash(L2)-(2000-40-0.1))<1e-9,'일부만 체결되면 앞 규칙부터 채우고 나머지는 못 산 것으로 남김');
  const dz=C.desired({cash:750/1.0,pos:{}},{kind:'fixed',weights:{QQQ:0.5,GLD:0.5},rebal:true},{QQQM:274.35,GLDM:72.43},{QQQ:'QQQM',GLD:'GLDM'});
  const spent=dz.pos.QQQM*274.35+dz.pos.GLDM*72.43;
  ok(dz.pos.QQQM>=1&&dz.pos.GLDM>=1&&spent<=750&&750-spent<80,'적은 돈 반반: 남는 돈을 최소로 ('+dz.pos.QQQM+'주+'+dz.pos.GLDM+'주, 남은 '+(750-spent).toFixed(0)+'달러)');
  const dk=C.desired({cash:10,pos:{QQQM:2}},{kind:'rotate',weights:{QQQ:1}},{QQQM:274.35},{QQQ:'QQQM'});ok(!dk.changed,'이미 같은 상품을 들고 있으면 사고팔지 않음 (자잘한 주문 방지)');

  // ── 가짜 한투 서버로 전체 흐름 ──
  const dir=tmp();setup(dir);
  const s1=await M.start({mode:'demo',cash:10000,daily:daily()});const k1=mk(s1,'demo');
  let r=await quiet(()=>R.main({dir,kis:k1,now:NOW,check:true,noLock:true}));
  ok(!s1.seen.some(x=>isOrder(x))&&r.plan.length>0&&fs.existsSync(path.join(dir,'check.json')),'지금확인: 계획만 보여 주고 주문은 안 냄 (계획 '+r.plan.length+'건)');
  ok(!fs.existsSync(path.join(dir,'ledger_demo.json')),'지금확인은 장부도 만들지 않음');
  const cash0=s1.acct.cash;
  r=await quiet(()=>R.main({dir,kis:k1,now:NOW,noLock:true,pollMs:1,tries:2}));
  const Lf=S.rj(path.join(dir,'ledger_demo.json'));const sum=ledSum(Lf);
  ok(Object.keys(sum).length>0&&Object.entries(sum).every(([k,q])=>s1.acct.pos[k]===q),'주문 후 계좌 주식 수 = 장부 합 ('+JSON.stringify(sum)+')');
  ok(Math.abs((cash0-s1.acct.cash)-(Lf.budgetUSD-ledCash(Lf)))<0.05,'쓴 돈 = 장부에서 빠진 돈 (수수료 포함, 차이 '+((cash0-s1.acct.cash)-(Lf.budgetUSD-ledCash(Lf))).toFixed(4)+'달러)');
  ok(Math.abs(Lf.budgetUSD*Lf.fx-3000000)<1,'처음 예산은 설정한 300만원만 (계좌에 돈이 더 있어도)');
  ok(Lf.rules.r10.pos.QQQM>=1&&Lf.rules.r5.pos.QQQM>=1&&Lf.rules.r5.pos.GLDM>=1,'나스닥 보유·반반 규칙이 싼 상품(큐큐큐엠·지엘디엠)으로 삼');
  ok(Object.values(Lf.rules).every(x=>x.cash>=-1e-9),'어느 규칙 장부도 현금이 마이너스가 아님');
  const ordersSent=s1.seen.filter(x=>isOrder(x)).length;
  ok(r.orders.every(o=>o.side!=='buy'||s1.orders.find(x=>x.odno===o.odno).px<=r.Q[o.sym]*1.0101),'매수 지정가는 현재가+1% 이내');
  r=await quiet(()=>R.main({dir,kis:k1,now:NOW,noLock:true,pollMs:1,tries:2}));
  ok(s1.seen.filter(x=>isOrder(x)).length===ordersSent,'같은 날 다시 돌려도 주문 안 냄 (이미 목표대로)');
  r=await quiet(()=>R.main({dir,kis:k1,now:new Date('2026-12-12T15:10:00Z'),noLock:true}));ok(r.skipped,'장 시간이 아니면 건너뜀');
  // 누가 직접 팔면 멈춤
  s1.acct.pos.QQQM-=1;threw=null;try{await quiet(()=>R.main({dir,kis:k1,now:NOW,noLock:true}))}catch(e){threw=e.message}
  ok(threw&&threw.includes('장부'),'계좌 주식이 장부보다 적으면(직접 팜) 멈춤');s1.acct.pos.QQQM+=1;
  s1.acct.pos.SPY=(s1.acct.pos.SPY||0)+3;r=await quiet(()=>R.main({dir,kis:k1,now:NOW,noLock:true}));
  ok(r.warn.some(w=>w.includes('프로그램 밖')),'프로그램 밖에서 산 주식은 건드리지 않고 알려 줌');s1.srv.close();

  // 절반만 체결 → 나머지 취소, 장부는 체결된 만큼만
  const d2=tmp();setup(d2);const s2=await M.start({mode:'demo',cash:10000,daily:daily(),fillMode:'half'});const k2=mk(s2,'demo');
  r=await quiet(()=>R.main({dir:d2,kis:k2,now:NOW,noLock:true,pollMs:1,tries:1}));const L2f=S.rj(path.join(d2,'ledger_demo.json'));
  ok(s2.seen.some(x=>isCancel(x))&&Object.entries(ledSum(L2f)).every(([k,q])=>s2.acct.pos[k]===q),'일부만 체결되면 나머지 취소하고 장부는 체결된 만큼만');
  ok(Math.abs((10000-s2.acct.cash)-(L2f.budgetUSD-ledCash(L2f)))<0.05,'일부 체결 때도 돈 계산 맞음');
  s2.st.fillMode='all';const nBefore=s2.seen.filter(x=>isOrder(x)).length;
  await quiet(()=>R.main({dir:d2,kis:k2,now:NOW,noLock:true,pollMs:1,tries:1}));const L2g=S.rj(path.join(d2,'ledger_demo.json'));
  ok(s2.seen.filter(x=>isOrder(x)).length>nBefore&&Object.entries(ledSum(L2g)).every(([k,q])=>s2.acct.pos[k]===q)&&L2g.rules.r10.pos.QQQM===2,'다음 실행 때 못 산 만큼 채워 삼 (팔지 않고 더 사기만)');s2.srv.close();
  // 주문 결과를 못 찾으면 멈추고, 다음 실행 때 체결 내역으로 맞춤 (두 번 사지 않게)
  const d8=tmp();setup(d8);const s8=await M.start({mode:'demo',cash:10000,daily:daily()});s8.st.hideFills=true;const k8=mk(s8,'demo');
  threw=null;try{await quiet(()=>R.main({dir:d8,kis:k8,now:NOW,noLock:true,pollMs:1,tries:1}))}catch(e){threw=e.message}
  const n8=s8.seen.filter(x=>isOrder(x)).length;
  ok(threw&&threw.includes('확인하지 못해')&&n8===1&&S.rj(path.join(d8,'ledger_demo.json')).needsCheck,'주문 결과를 확인 못 하면 더 주문하지 않고 멈춤');
  threw=null;try{await quiet(()=>R.main({dir:d8,kis:k8,now:NOW,noLock:true,pollMs:1,tries:1}))}catch(e){threw=e.message}
  ok(threw&&threw.includes('아직 확인하지 못했')&&s8.seen.filter(x=>isOrder(x)).length===n8,'확인될 때까지는 다음 실행도 주문 안 냄');
  s8.st.hideFills=false;await quiet(()=>R.main({dir:d8,kis:k8,now:NOW,noLock:true,pollMs:1,tries:1}));const L8=S.rj(path.join(d8,'ledger_demo.json'));
  ok(!L8.needsCheck&&Object.entries(ledSum(L8)).every(([k,q])=>s8.acct.pos[k]===q)&&s8.acct.pos.QQQM===5,'확인되면 장부에 반영하고 나머지만 주문 (두 번 사지 않음)');s8.srv.close();

  // 추세 꺾임: 나스닥·에스앤피가 크게 내리면 1번 규칙만 팔고 나머지는 그대로
  const d3=tmp();setup(d3);const s3=await M.start({mode:'demo',cash:10000,daily:daily()});const k3=mk(s3,'demo');
  await quiet(()=>R.main({dir:d3,kis:k3,now:NOW,noLock:true,pollMs:1,tries:2}));const before=S.rj(path.join(d3,'ledger_demo.json'));
  const down=daily({drift2:-0.025,from2:'2026-12-07',until:'2026-12-28'});s3.srv.close();
  const s3b=await M.start({mode:'demo',cash:s3.acct.cash,pos:s3.acct.pos,daily:down,prices:{...s3.prices,QQQM:s3.prices.QQQM*0.7,SPYM:s3.prices.SPYM*0.75},base:{QQQM:s3.prices.QQQM*0.72,SPYM:s3.prices.SPYM*0.77}});const k3b=mk(s3b,'demo');
  r=await quiet(()=>R.main({dir:d3,kis:k3b,now:new Date('2026-12-29T15:10:00Z'),noLock:true,pollMs:1,tries:2}));const after=S.rj(path.join(d3,'ledger_demo.json'));
  const r1Had=Object.values(before.rules.r1.pos).some(q=>q>0);
  ok(r1Had&&Object.keys(after.rules.r1.pos).length===0&&after.rules.r10.pos.QQQM===before.rules.r10.pos.QQQM,'추세 꺾임: 1번 규칙만 전부 팔고, 나스닥 보유 규칙은 그대로 ('+r.T.r1.why+')');
  ok(Object.entries(ledSum(after)).every(([k,q])=>s3b.acct.pos[k]===q),'팔고 난 뒤에도 계좌 = 장부');s3b.srv.close();

  // 실전 안전장치
  const d4=tmp();setup(d4,{모드:'real'});const s4=await M.start({mode:'real',cash:10000,daily:daily()});const k4=mk(s4,'real');
  threw=null;try{await quiet(()=>R.main({dir:d4,kis:k4,now:NOW,noLock:true}))}catch(e){threw=e.message}
  ok(threw&&threw.includes('실전확인')&&!s4.seen.some(x=>isOrder(x)),'실전 모드는 확인 문구가 없으면 주문 안 냄');
  setup(d4,{모드:'real',실전확인:R.PHRASE});r=await quiet(()=>R.main({dir:d4,kis:k4,now:NOW,noLock:true,pollMs:1,tries:2}));
  const o4=s4.seen.filter(x=>isOrder(x));
  if(BROKER==='kis'){ok(o4.length>0&&o4.every(x=>['TTTT1002U','TTTT1006U'].includes(x.tr)&&x.body.ORD_DVSN==='00'),'실전: 확인 문구가 있으면 실전 코드·지정가로 주문');
    ok(s4.seen.filter(x=>x.path.endsWith('inquire-balance')).every(x=>x.q.OVRS_EXCG_CD==='NASD'),'실전 잔고는 미국 전체(NASD) 한 번만 물음 (두 번 세지 않게)')}
  else ok(o4.length>0&&o4.every(x=>x.body.COSAT00301InBlock1.OrdprcPtnCode==='00'&&['81','82'].includes(x.body.COSAT00301InBlock1.OrdMktCode)),'실전: 확인 문구가 있으면 지정가(00)·시장코드(81/82)로 주문');
  s4.srv.close();
  const d5=tmp();setup(d5,{한번주문최대원:500000});const s5=await M.start({mode:'demo',cash:10000,daily:daily()});
  threw=null;try{await quiet(()=>R.main({dir:d5,kis:mk(s5,'demo'),now:NOW,noLock:true}))}catch(e){threw=e.message}
  ok(threw&&threw.includes('상한')&&!s5.seen.some(x=>isOrder(x)),'한 번 주문 상한을 넘으면 주문 안 냄');s5.srv.close();
  const d6=tmp();setup(d6);const s6=await M.start({mode:'demo',cash:10000,daily:{}});
  threw=null;try{await quiet(()=>R.main({dir:d6,kis:mk(s6,'demo'),now:NOW,noLock:true}))}catch(e){threw=e.message}
  ok(threw&&threw.includes('시세'),'새 시세를 못 받으면 멈춤');s6.srv.close();
  const d7=tmp();setup(d7);const s7=await M.start({mode:'demo',cash:0,daily:daily()});
  threw=null;try{await quiet(()=>R.main({dir:d7,kis:mk(s7,'demo'),now:NOW,noLock:true}))}catch(e){threw=e.message}
  ok(threw&&threw.includes('달러'),'계좌에 달러가 없으면 무엇을 해야 하는지 알려 주고 멈춤');s7.srv.close();
  // 가상주문: 증권사에 주문하지 않고 장부에만 (모의투자가 미국 주식을 지원하지 않을 때)
  const d9=tmp();setup(d9,{자동주문:false,가상주문:true,모드:'real'});const s9=await M.start({mode:'real',cash:0,daily:daily()});const k9=mk(s9,'real');
  r=await quiet(()=>R.main({dir:d9,kis:k9,now:NOW,noLock:true}));const L9=S.rj(path.join(d9,'ledger_real_virtual.json'),null);
  ok(L9&&!s9.seen.some(isOrder)&&Object.keys(ledSum(L9)).length>0&&!fs.existsSync(path.join(d9,'ledger_real.json')),'가상주문: 실전 키여도 주문은 하나도 안 나가고 가상 장부에만 기록');
  ok(Math.abs(L9.budgetUSD*L9.fx-3000000)<1&&Object.values(L9.rules).every(x=>x.cash>=-1e-9),'가상주문: 계좌에 달러가 없어도 300만원으로 시작');
  const n9=s9.seen.length;r=await quiet(()=>R.main({dir:d9,kis:k9,now:NOW,noLock:true}));
  ok(!s9.seen.some(isOrder)&&r.plan.length===0,'가상주문: 다시 돌려도 이미 목표대로라 그대로');s9.srv.close();
  // 비밀값이 기록에 남지 않는지
  const all=[dir,d2,d3,d4].flatMap(d=>[...fs.readdirSync(d).map(f=>path.join(d,f)),...(fs.existsSync(path.join(d,'logs'))?fs.readdirSync(path.join(d,'logs')).map(f=>path.join(d,'logs',f)):[])]).filter(f=>fs.statSync(f).isFile());
  ok(all.every(f=>!/appsecret|"s"|tok\d/.test(fs.readFileSync(f,'utf8'))),'기록·장부·설정 파일에 앱키·시크릿·토큰이 없음 ('+all.length+'개 확인)');
  console.log(fail?'\n문제 '+fail+'개 / '+n:'\n전부 통과 ('+n+'개'+(BROKER==='ls'?', 엘에스증권':'')+')');process.exit(fail?1:0)})().catch(e=>{console.error(e);process.exit(1)});
