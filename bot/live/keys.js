// 증권사 앱키 넣기 (미니피씨에서 사장님이 직접 실행). 채팅·저장소에는 절대 들어가지 않고 이 컴퓨터에만 저장
// 사용: 바탕화면 "자동매매" 폴더의 "키입력" 더블클릭. 설정의 "증권사"(ls=엘에스증권, kis=한국투자증권)를 따름
const fs=require('fs'),path=require('path'),os=require('os'),readline=require('readline'),cp=require('child_process');
const {KIS}=require('../kis.js');const {LS}=require('../ls.js');const S=require('./store.js');const BR=require('../broker.js');
const NM={QQQM:'나스닥(큐큐큐엠)',SPYM:'에스앤피500(에스피와이엠)',GLDM:'금(지엘디엠)',QQQ:'나스닥 추종',SPY:'에스앤피500',GLD:'금',TLT:'미국 장기국채'};
const rl=readline.createInterface({input:process.stdin,output:process.stdout,terminal:true});
let mute=false;const w=rl._writeToOutput.bind(rl);rl._writeToOutput=s=>{if(!mute||/\n|\r/.test(s))w(mute?'\n':s);else w('*')};
const ask=(q,hide=false)=>new Promise(r=>{rl.question(q,a=>{mute=false;r(a.trim())});mute=hide});
const won=x=>Math.round(x).toLocaleString('ko-KR')+'원';
(async()=>{
  let s;try{s=S.settings()}catch(e){s={증권사:'ls'}}const b=s.증권사||'kis';
  console.log('\n== '+BR.NAME[b]+' 앱키 넣기 ==');
  console.log('앱키·시크릿은 이 컴퓨터에만 저장됩니다. 채팅창에는 절대 붙여넣지 마세요.\n');
  let m='';while(!['1','2'].includes(m))m=await ask('어느 계좌인가요?  1 = 모의투자,  2 = 실전(실제 돈)  → 숫자 입력 후 엔터: ');
  const mode=m==='1'?'demo':'real';
  const appkey=await ask('\n앱키를 붙여넣고 엔터 (마우스 오른쪽 클릭 = 붙여넣기): ');
  const appsecret=await ask('앱시크릿을 붙여넣고 엔터 (화면에는 * 로만 보임): ',true);
  const c={mode,appkey,appsecret};
  if(b==='kis'){let acct='';while(!/^\d{8}-?\d{2}$/.test(acct))acct=(await ask((mode==='demo'?'모의투자 ':'')+'계좌번호 10자리 (예: 12345678-01): ')).replace(/\s/g,'');
    c.cano=acct.replace('-','').slice(0,8);c.prdt=acct.replace('-','').slice(8,10)}
  if(appkey.length<20||appsecret.length<20)console.log('\n(앱키나 시크릿 길이가 짧습니다. 다 붙여넣었는지 확인하세요. 그래도 한 번 연결해 봅니다.)');
  const f=b==='ls'?LS.file(mode):KIS.file(mode);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(c),{mode:0o600});
  // 윈도우: 이 사용자만 읽을 수 있게 권한 제한
  if(process.platform==='win32'){try{cp.execFileSync('icacls',[f,'/inheritance:r','/grant:r',os.userInfo().username+':F'],{stdio:'ignore'})}catch(e){}}
  try{fs.unlinkSync(path.join(path.dirname(f),'token_'+mode+'.json'))}catch(e){}
  console.log('\n저장했습니다. 연결을 시험합니다...');
  try{const k=b==='ls'?new LS(c):new KIS(c);const h=await k.balanceUS();
    let cash=null;try{const r=await k.resolve('QQQM');cash=await k.buyable(r.o,'QQQM',r.price)}catch(e){console.log('(주문 가능 금액 조회 실패: '+e.message+')')}
    console.log('\n연결 성공 ('+BR.NAME[b]+' '+(mode==='demo'?'모의투자':'실전')+')');
    console.log('· 미국 주식 보유: '+(h.length?h.map(x=>(NM[x.symb]||x.symb)+' '+x.qty+'주').join(', '):'없음'));
    if(cash){console.log('· 주문 가능한 달러: '+cash.cash.toFixed(2)+'달러 (약 '+won(cash.cash*(cash.fx||1350))+')');
      if(!(cash.cash>0))console.log('  → 달러가 없습니다. 증권사 앱에서 원화를 달러로 바꿔(환전) 두어야 미국 주식을 살 수 있습니다.')}
    console.log('\n이제 "지금확인"을 눌러 프로그램이 무엇을 살지 먼저 보세요.')}
  catch(e){console.log('\n연결 실패: '+e.message);
    console.log('· 앱키·시크릿을 다시 확인하고 "키입력"을 다시 실행하세요.');
    if(b==='ls')console.log('· 엘에스는 xingAPI → OPEN API → 해외주식 API 순서로 신청돼 있어야 합니다. 모의투자는 모의투자 앱키를 따로 받아야 합니다.');
    else console.log('· 토큰은 1분에 1번만 받을 수 있어서, 바로 다시 하면 1분 기다리라는 오류가 날 수 있습니다.')}
  rl.close()})();
