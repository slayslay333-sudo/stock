// 한국투자증권 오픈API 연결 (공식 저장소 koreainvestment/open-trading-api 기준, 2026-12 다시 확인)
// 비밀값은 저장소에 넣지 않음: ~/.kis/kis_<모드>.json (또는 예전 이름 ~/.kis/kis.json, 환경변수 KIS_CONFIG)
// { "mode":"demo", "appkey":"...", "appsecret":"...", "cano":"8자리", "prdt":"01" }
const fs=require('fs'),path=require('path'),os=require('os');
const URLS={real:'https://openapi.koreainvestment.com:9443',demo:'https://openapivts.koreainvestment.com:29443'};
// 시세 거래소 코드(NAS·NYS·AMS) ↔ 주문 거래소 코드(NASD·NYSE·AMEX)
const Q2O={NAS:'NASD',NYS:'NYSE',AMS:'AMEX'},O2Q={NASD:'NAS',NYSE:'NYS',AMEX:'AMS'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
class KIS{
  constructor(c){this.c=c;this.base=c.baseUrl||URLS[c.mode];if(!this.base)throw new Error('mode는 demo 또는 real');
    this.tokenFile=c.tokenFile||path.join(os.homedir(),'.kis','token_'+c.mode+'.json');this.calls=[];
    // 모의투자는 호출 제한이 낮음(초당 1~2번 정도) → 간격을 둠
    this.gap=c.gap??(c.baseUrl?0:(c.mode==='demo'?600:80));this.last=0}
  static file(mode){return path.join(os.homedir(),'.kis','kis_'+mode+'.json')}
  static load(p){
    if(!p&&process.env.KIS_CONFIG)p=process.env.KIS_CONFIG;
    if(!p)p=path.join(os.homedir(),'.kis','kis.json');
    return new KIS(JSON.parse(fs.readFileSync(p,'utf8')))}
  static loadMode(mode){const f=KIS.file(mode);if(fs.existsSync(f))return KIS.load(f);
    const old=path.join(os.homedir(),'.kis','kis.json');if(fs.existsSync(old)){const k=KIS.load(old);if(k.c.mode===mode)return k}
    throw new Error((mode==='real'?'실전':'모의투자')+' 앱키가 아직 없습니다. "키입력"을 먼저 실행하세요.')}
  tr(real){return this.c.mode==='demo'?'V'+real.slice(1):real}
  get demo(){return this.c.mode==='demo'}
  async token(){
    try{const t=JSON.parse(fs.readFileSync(this.tokenFile,'utf8'));if(new Date(t.exp.replace(' ','T')+'+09:00')-Date.now()>3600e3)return t.token}catch(e){}
    const res=await fetch(this.base+'/oauth2/tokenP',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({grant_type:'client_credentials',appkey:this.c.appkey,appsecret:this.c.appsecret})});
    const j=await res.json();
    // 토큰은 1분에 1번만 받을 수 있음(EGW00133). 다른 작업이 방금 받았을 수 있으니 1분 쉬고 파일을 다시 봄
    if(!j.access_token&&!this.retried&&/EGW00133|1분/.test(JSON.stringify(j))){this.retried=true;await sleep(this.c.baseUrl?10:61000);return this.token()}
    if(!j.access_token)throw new Error('토큰 발급 실패 (앱키·시크릿 확인. 토큰은 1분에 1번만 받을 수 있음): '+(j.error_description||j.msg1||JSON.stringify(j)));
    fs.mkdirSync(path.dirname(this.tokenFile),{recursive:true});fs.writeFileSync(this.tokenFile,JSON.stringify({token:j.access_token,exp:j.access_token_token_expired}),{mode:0o600});return j.access_token}
  async call(method,api,trId,params,tries=3){
    const wait=this.last+this.gap-Date.now();if(wait>0)await sleep(wait);this.last=Date.now();
    const h={'content-type':'application/json; charset=utf-8',authorization:'Bearer '+await this.token(),appkey:this.c.appkey,appsecret:this.c.appsecret,tr_id:trId,custtype:'P',tr_cont:''};
    let url=this.base+api,opt={method,headers:h};
    if(method==='GET')url+='?'+new URLSearchParams(params);else opt.body=JSON.stringify(params);
    const res=await fetch(url,opt);const j=await res.json().catch(()=>({rt_cd:'-1',msg1:'응답 해석 실패 '+res.status}));
    this.calls.push({api,trId,status:res.status,rt_cd:j.rt_cd,msg:j.msg1});
    if(j.rt_cd!=='0'){
      // 초당 호출 한도 초과(EGW00201)면 잠깐 쉬고 다시
      if(j.msg_cd==='EGW00201'&&tries>1){await sleep(1100);return this.call(method,api,trId,params,tries-1)}
      throw Object.assign(new Error((j.msg_cd||'')+' '+(j.msg1||'오류')),{kis:j,trId})}
    return j}
  // 현재가 (실전·모의 공통 HHDFS00000300). excd: NAS / NYS / AMS. 미국은 무료 실시간(0분 지연)
  async price(excd,symb){const j=await this.call('GET','/uapi/overseas-price/v1/quotations/price','HHDFS00000300',{AUTH:'',EXCD:excd,SYMB:symb});return +j.output.last}
  async quote(excd,symb){const j=await this.call('GET','/uapi/overseas-price/v1/quotations/price','HHDFS00000300',{AUTH:'',EXCD:excd,SYMB:symb});
    return {last:+j.output.last,base:+(j.output.base||0)}}           // base = 전일 종가
  // 종목이 어느 거래소인지 찾기 (가격이 나오는 곳)
  async resolve(symb,hint){for(const q of [hint,'NAS','AMS','NYS'].filter(Boolean)){try{const p=await this.price(q,symb);if(p>0)return {q,o:Q2O[q],price:p}}catch(e){}}
    throw new Error(symb+' 거래소를 찾지 못했습니다')}
  // 기간별 시세 (실전·모의 공통 HHDFS76240000). gubn 0 일 / 1 주 / 2 월, 수정주가 반영. 최근 100개
  async daily(excd,symb,gubn='0',bymd=''){const j=await this.call('GET','/uapi/overseas-price/v1/quotations/dailyprice','HHDFS76240000',{AUTH:'',EXCD:excd,SYMB:symb,GUBN:gubn,BYMD:bymd,MODP:'1'});
    return (j.output2||[]).filter(r=>r&&r.xymd&&+r.clos>0).map(r=>({d:r.xymd.slice(0,4)+'-'+r.xymd.slice(4,6)+'-'+r.xymd.slice(6,8),o:+r.open,h:+r.high,l:+r.low,c:+r.clos}))}
  // 잔고 한 거래소 (실전 TTTS3012R / 모의 VTTS3012R)
  async balance(excg){const j=await this.call('GET','/uapi/overseas-stock/v1/trading/inquire-balance',this.tr('TTTS3012R'),
      {CANO:this.c.cano,ACNT_PRDT_CD:this.c.prdt,OVRS_EXCG_CD:excg,TR_CRCY_CD:'USD',CTX_AREA_FK200:'',CTX_AREA_NK200:''});
    return (j.output1||[]).filter(x=>+x.ovrs_cblc_qty>0).map(x=>({symb:x.ovrs_pdno,qty:+x.ovrs_cblc_qty,sellable:+(x.ord_psbl_qty??x.ovrs_cblc_qty),avg:+x.pchs_avg_pric,excg:x.ovrs_excg_cd||excg}))}
  // 미국 전체 잔고. 실전은 NASD 한 번이 미국 전체, 모의는 거래소별로 따로 물어야 함 (공식 설명). 같은 종목은 한 번만 셈
  async balanceUS(){const ex=this.demo?['NASD','NYSE','AMEX']:['NASD'];const seen={};
    for(const e of ex)for(const h of await this.balance(e))if(!seen[h.symb])seen[h.symb]=h;
    return Object.values(seen)}
  // 매수 가능 금액 (실전 TTTS3007R / 모의 VTTS3007R)
  async buyable(excg,symb,price){const j=await this.call('GET','/uapi/overseas-stock/v1/trading/inquire-psamount',this.tr('TTTS3007R'),
      {CANO:this.c.cano,ACNT_PRDT_CD:this.c.prdt,OVRS_EXCG_CD:excg,OVRS_ORD_UNPR:String(price),ITEM_CD:symb});
    const o=j.output;return {cash:+o.ord_psbl_frcr_amt,ovrs:+(o.ovrs_ord_psbl_amt||0),maxQty:+(o.max_ord_psbl_qty??o.ovrs_max_ord_psbl_qty??0),fx:+(o.exrt||0)}}
  // 주문. 매수 실전 TTTT1002U / 모의 VTTT1002U. 매도 실전 TTTT1006U / 모의 VTTT1001U(공식 설명; 실패 시 VTTT1006U 재시도)
  // 모의는 지정가(00)만 가능. 실전도 장 중에 지정가(00)로 넣음
  async order(side,excg,symb,qty,price,ordDvsn='00'){
    const body={CANO:this.c.cano,ACNT_PRDT_CD:this.c.prdt,OVRS_EXCG_CD:excg,PDNO:symb,ORD_QTY:String(qty),OVRS_ORD_UNPR:price.toFixed(2),
      CTAC_TLNO:'',MGCO_APTM_ODNO:'',SLL_TYPE:side==='sell'?'00':'',ORD_SVR_DVSN_CD:'0',ORD_DVSN:ordDvsn};
    if(side==='buy')return (await this.call('POST','/uapi/overseas-stock/v1/trading/order',this.demo?'VTTT1002U':'TTTT1002U',body)).output;
    if(!this.demo)return (await this.call('POST','/uapi/overseas-stock/v1/trading/order','TTTT1006U',body)).output;
    try{return (await this.call('POST','/uapi/overseas-stock/v1/trading/order','VTTT1001U',body)).output}
    catch(e){console.log('  모의 매도 VTTT1001U 실패('+e.message+') → VTTT1006U로 다시 시도');return (await this.call('POST','/uapi/overseas-stock/v1/trading/order','VTTT1006U',body)).output}}
  // 주문 취소 (실전 TTTT1004U / 모의 VTTT1004U). 취소는 단가 "0"
  async cancel(excg,symb,odno,qty){return (await this.call('POST','/uapi/overseas-stock/v1/trading/order-rvsecncl',this.tr('TTTT1004U'),
      {CANO:this.c.cano,ACNT_PRDT_CD:this.c.prdt,OVRS_EXCG_CD:excg,PDNO:symb,ORGN_ODNO:odno,RVSE_CNCL_DVSN_CD:'02',ORD_QTY:String(qty),OVRS_ORD_UNPR:'0',MGCO_APTM_ODNO:'',ORD_SVR_DVSN_CD:'0'})).output}
  // 주문 체결 내역 (실전 TTTS3035R / 모의 VTTS3035R). 날짜는 미국 현지 날짜 YYYYMMDD. 모의는 전체 조회만 가능
  async fills(fromYmd,toYmd){const p=this.demo
      ?{CANO:this.c.cano,ACNT_PRDT_CD:this.c.prdt,PDNO:'',ORD_STRT_DT:fromYmd,ORD_END_DT:toYmd,SLL_BUY_DVSN:'00',CCLD_NCCS_DVSN:'00',OVRS_EXCG_CD:'',SORT_SQN:'',ORD_DT:'',ORD_GNO_BRNO:'',ODNO:'',CTX_AREA_NK200:'',CTX_AREA_FK200:''}
      :{CANO:this.c.cano,ACNT_PRDT_CD:this.c.prdt,PDNO:'%',ORD_STRT_DT:fromYmd,ORD_END_DT:toYmd,SLL_BUY_DVSN:'00',CCLD_NCCS_DVSN:'00',OVRS_EXCG_CD:'%',SORT_SQN:'DS',ORD_DT:'',ORD_GNO_BRNO:'',ODNO:'',CTX_AREA_NK200:'',CTX_AREA_FK200:''};
    const j=await this.call('GET','/uapi/overseas-stock/v1/trading/inquire-ccnl',this.tr('TTTS3035R'),p);
    return (j.output||[]).map(x=>({odno:String(x.odno).replace(/^0+/,''),symb:x.pdno,side:x.sll_buy_dvsn_cd==='01'?'sell':'buy',qty:+x.ft_ord_qty,filled:+x.ft_ccld_qty,left:+x.nccs_qty,price:+x.ft_ccld_unpr3,status:x.prcs_stat_name,reject:x.rjct_rson_name||''}))}
}
module.exports={KIS,URLS,Q2O,O2Q,sleep};
