// 엘에스증권 오픈에이피아이 연결 (한투 kis.js 와 같은 모양으로 맞춤 → 나머지 프로그램은 그대로)
// 명세 출처: 엘에스증권 공식 카탈로그(openapi.ls-sec.co.kr) 크롤 사본(LsApiHelper specs)과
//           공식 가이드를 옮긴 programgarden-finance 3.0.0 의 필드 정의 (2026-12 확인)
// 비밀값은 저장소에 넣지 않음: ~/.ls/ls_<모드>.json  { "mode":"demo|real", "appkey":"...", "appsecret":"..." }
// 엘에스는 앱키가 계좌에 묶여 있어 요청에 계좌번호를 넣지 않음. 모의투자는 같은 주소, 모의투자 앱키로 구분.
const fs=require('fs'),path=require('path'),os=require('os');
const URL0='https://openapi.ls-sec.co.kr:8080';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// TR별 초당 호출 한도(공식 카탈로그): 시세 10, 차트 1, 계좌 1, 주문 10
const LIMIT={g3101:10,g3204:1,COSOQ00201:1,COSOQ02701:1,COSAQ00102:1,COSAT00301:10};
const OK=new Set(['00000','00001','00136','00039','00040']);
const pad=n=>String(n).padStart(2,'0');
const kstYmd=(d=new Date())=>{const k=new Date(d.getTime()+9*3600e3);return k.getUTCFullYear()+pad(k.getUTCMonth()+1)+pad(k.getUTCDate())};
class LS{
  constructor(c){this.c=c;this.broker='ls';this.base=c.baseUrl||URL0;
    this.tokenFile=c.tokenFile||path.join(os.homedir(),'.ls','token_'+c.mode+'.json');this.calls=[];this.last={};this.fast=c.gap===0}
  static file(mode){return path.join(os.homedir(),'.ls','ls_'+mode+'.json')}
  static load(p){return new LS(JSON.parse(fs.readFileSync(p,'utf8')))}
  static loadMode(mode){const f=LS.file(mode);if(fs.existsSync(f))return LS.load(f);
    throw new Error('엘에스증권 '+(mode==='real'?'실전':'모의투자')+' 앱키가 아직 없습니다. "키입력"을 먼저 실행하세요.')}
  get demo(){return this.c.mode==='demo'}
  async token(){
    try{const t=JSON.parse(fs.readFileSync(this.tokenFile,'utf8'));if(t.exp-Date.now()>600e3)return t.token}catch(e){}
    const res=await fetch(this.base+'/oauth2/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({grant_type:'client_credentials',appkey:this.c.appkey,appsecretkey:this.c.appsecret,scope:'oob'})});
    const j=await res.json().catch(()=>({}));
    if(!j.access_token)throw new Error('엘에스 토큰 발급 실패 (앱키·시크릿 확인): '+(j.rsp_msg||j.error_description||res.status));
    fs.mkdirSync(path.dirname(this.tokenFile),{recursive:true});
    fs.writeFileSync(this.tokenFile,JSON.stringify({token:j.access_token,exp:Date.now()+(+j.expires_in||3600)*1000}),{mode:0o600});
    return j.access_token}
  async call(api,tr,body,tries=3){
    if(!this.fast){const gap=1000/(LIMIT[tr]||1)+100,w=(this.last[tr]||0)+gap-Date.now();if(w>0)await sleep(w)}this.last[tr]=Date.now();
    const res=await fetch(this.base+api,{method:'POST',headers:{'content-type':'application/json; charset=utf-8',authorization:'Bearer '+await this.token(),
      tr_cd:tr,tr_cont:'N',tr_cont_key:'',mac_address:''},body:JSON.stringify(body)});
    const j=await res.json().catch(()=>({rsp_cd:'-1',rsp_msg:'응답 해석 실패 '+res.status}));
    this.calls.push({api,tr,status:res.status,rsp_cd:j.rsp_cd,msg:j.rsp_msg});
    if((res.status===429||/초당|건수|IGW00201/.test(j.rsp_msg||''))&&tries>1){await sleep(1200);return this.call(api,tr,body,tries-1)}
    if(res.status!==200||(j.rsp_cd&&!OK.has(j.rsp_cd)&&!/없습니다|조회내역|없음/.test(j.rsp_msg||'')))
      throw Object.assign(new Error((j.rsp_cd||res.status)+' '+(j.rsp_msg||'오류')),{ls:j,tr});
    return j}
  // 현재가 g3101. excd: '82' 나스닥 / '81' 뉴욕(아멕스 포함). delaygb 'R' = 실시간
  async quote(excd,symb){const j=await this.call('/overseas-stock/market-data','g3101',{g3101InBlock:{delaygb:'R',keysymbol:excd+symb,exchcd:excd,symbol:symb}});
    const o=j.g3101OutBlock||{};const last=+o.price||0,rate=+o.rate||0;return {last,base:last&&rate>-99?last/(1+rate/100):0}}
  async price(excd,symb){return (await this.quote(excd,symb)).last}
  async resolve(symb,hint){for(const q of [hint,'82','81'].filter(Boolean)){try{const p=await this.price(q,symb);if(p>0)return {q,o:q,price:p}}catch(e){}}
    throw new Error(symb+' 거래소를 찾지 못했습니다')}
  // 일봉 g3204 (gubun '2' 일, 수정주가 Y). 최근 약 200일
  async daily(excd,symb){const now=new Date(),s=new Date(now.getTime()-200*864e5);
    const j=await this.call('/overseas-stock/chart','g3204',{g3204InBlock:{sujung:'Y',delaygb:'R',comp_yn:'N',keysymbol:excd+symb,exchcd:excd,symbol:symb,
      gubun:'2',qrycnt:200,sdate:kstYmd(s),edate:kstYmd(now),cts_date:'',cts_info:''}});
    return (j.g3204OutBlock1||[]).filter(r=>r&&r.date&&+r.close>0).map(r=>({d:r.date.slice(0,4)+'-'+r.date.slice(4,6)+'-'+r.date.slice(6,8),o:+r.open,h:+r.high,l:+r.low,c:+r.close}))
      .sort((a,b)=>a.d<b.d?-1:1)}
  // 잔고 COSOQ00201 (미국 전체가 한 번에 옴)
  async balanceUS(){const j=await this.call('/overseas-stock/accno','COSOQ00201',{COSOQ00201InBlock1:{RecCnt:1,BaseDt:kstYmd(),CrcyCode:'ALL',AstkBalTpCode:'00'}});
    return (j.COSOQ00201OutBlock4||[]).filter(x=>+x.AstkBalQty>0).map(x=>({symb:x.ShtnIsuNo||x.IsuNo,qty:+x.AstkBalQty,sellable:+(x.AstkSellAbleQty??x.AstkBalQty),avg:+x.FcstckUprc||0,excg:x.FcurrMktCode}))}
  async balance(){return this.balanceUS()}
  // 주문 가능 달러 COSOQ02701 (외화주문가능금액)
  async buyable(){const j=await this.call('/overseas-stock/accno','COSOQ02701',{COSOQ02701InBlock1:{RecCnt:1,CrcyCode:'USD'}});
    const b3=(j.COSOQ02701OutBlock3||[]).find(x=>x.CrcyCode==='USD')||{};
    return {cash:+b3.FcurrOrdAbleAmt||0,pre:+b3.PrexchOrdAbleAmt||0,fx:+b3.BaseXchrat||0,maxQty:0}}
  // 주문 COSAT00301: 매수 02 / 매도 01 / 취소 08, 지정가 00. 응답 COSAT00301OutBlock2.OrdNo
  async order(side,excg,symb,qty,price){
    const j=await this.call('/overseas-stock/order','COSAT00301',{COSAT00301InBlock1:{RecCnt:1,OrdPtnCode:side==='buy'?'02':'01',OrdMktCode:excg,IsuNo:symb,
      OrdQty:qty,OvrsOrdPrc:+(+price).toFixed(2),OrdprcPtnCode:'00',BrkTpCode:''}});
    const no=+(j.COSAT00301OutBlock2&&j.COSAT00301OutBlock2.OrdNo);if(!(no>0))throw new Error('주문번호를 받지 못함: '+(j.rsp_cd||'')+' '+(j.rsp_msg||''));
    return {ODNO:String(no)}}
  async cancel(excg,symb,odno,qty){
    const j=await this.call('/overseas-stock/order','COSAT00301',{COSAT00301InBlock1:{RecCnt:1,OrdPtnCode:'08',OrgOrdNo:+odno,OrdMktCode:excg,IsuNo:symb,
      OrdQty:qty,OvrsOrdPrc:0,OrdprcPtnCode:'00',BrkTpCode:''}});return j.COSAT00301OutBlock2||{}}
  // 주문 체결 내역 COSAQ00102. 주문일자 기준이 한국 날짜인지 미국 날짜인지 공식 설명이 없어 둘 다 물어 합침
  async fills(fromYmd,toYmd){const days=[...new Set([toYmd,kstYmd()])];const seen={},out=[];
    for(const d of days){const j=await this.call('/overseas-stock/accno','COSAQ00102',{COSAQ00102InBlock1:{RecCnt:1,QryTpCode:'1',BkseqTpCode:'1',OrdMktCode:'00',BnsTpCode:'0',
        IsuNo:'',SrtOrdNo:999999999,OrdDt:d,ExecYn:'0',CrcyCode:'000',ThdayBnsAppYn:'1',LoanBalHldYn:'0'}});
      for(const x of j.COSAQ00102OutBlock3||[]){const odno=String(x.OrdNo);if(!+x.OrdNo||seen[odno])continue;seen[odno]=1;
        out.push({odno,symb:x.ShtnIsuNo||x.IsuNo,side:x.BnsTpCode==='1'?'sell':'buy',qty:+x.OrdQty,filled:+x.ExecQty||0,left:+x.UnercQty||0,price:+x.OvrsExecPrc||0,status:x.OrdTrxPtnNm||'',reject:''})}}
    return out}
}
module.exports={LS,kstYmd};
