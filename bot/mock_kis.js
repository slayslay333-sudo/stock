// 가짜 한투 서버: 공식 형식대로 요청이 오는지 엄격하게 검사하고 계좌를 흉내 냄 (시험 전용)
// 지정가 주문은 현재가에 닿으면 바로 체결, 아니면 미체결로 남음. fillMode: 'all' | 'half'(절반만 체결) | 'none'
const http=require('http');
const EX0={QQQ:['NASD','NAS'],SPY:['AMEX','AMS'],TLT:['NASD','NAS'],GLD:['AMEX','AMS'],QQQM:['NASD','NAS'],SPYM:['AMEX','AMS'],GLDM:['AMEX','AMS']};
function start({mode='demo',cash=7400,prices={QQQ:715.34,SPY:681.2,TLT:88.1,GLD:245.6,QQQM:274.35,SPYM:86.97,GLDM:72.43},base={},daily={},
    rejectDemoSell1001=false,fillMode='all',EX=EX0,fee=0.0025,pos={}}={}){
  const acct={cash,pos:{...pos}},seen=[],orders=[];let tokens=0,seq=0;
  const st={fillMode};
  const err=(res,code,msg)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({rt_cd:'1',msg_cd:code,msg1:msg}))};
  const okj=(res,o)=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({rt_cd:'0',msg_cd:'OK',msg1:'정상',...o}))};
  const V=mode==='demo';
  const fill=(o,q,px)=>{if(q<=0)return;
    if(o.side==='buy'){const cost=q*px*(1+fee);if(cost>acct.cash+1e-6){o.reject='잔고 부족';return}acct.cash-=cost;acct.pos[o.sym]=(acct.pos[o.sym]||0)+q}
    else{if((acct.pos[o.sym]||0)<q){o.reject='수량 부족';return}acct.pos[o.sym]-=q;acct.cash+=q*px*(1-fee-0.0000206)}
    o.amt+=q*px;o.filled+=q;o.left-=q};
  const tryFill=o=>{if(o.left<=0||o.cancelled)return;const p=prices[o.sym];const ok=o.side==='buy'?o.px>=p:o.px<=p;if(!ok)return;
    const q=st.fillMode==='none'?0:st.fillMode==='half'?Math.ceil(o.left/2):o.left;fill(o,q,p)};
  const srv=http.createServer((req,res)=>{let b='';req.on('data',c=>b+=c);req.on('end',()=>{
    const u=new URL(req.url,'http://x');const q=Object.fromEntries(u.searchParams);const body=b?JSON.parse(b):{};const h=req.headers;
    seen.push({path:u.pathname,tr:h.tr_id,q,body});
    if(u.pathname==='/oauth2/tokenP'){if(body.grant_type!=='client_credentials'||!body.appkey||!body.appsecret)return err(res,'EGW','토큰 요청 형식 오류');tokens++;
      return okj(res,{access_token:'tok'+tokens,access_token_token_expired:'2099-01-01 00:00:00',token_type:'Bearer'})}
    if(!/^Bearer tok\d+$/.test(h.authorization||'')||!h.appkey||!h.appsecret||h.custtype!=='P')return err(res,'EGW00123','인증 헤더 오류');
    if(u.pathname==='/uapi/overseas-price/v1/quotations/price'){if(h.tr_id!=='HHDFS00000300')return err(res,'TR','시세 tr_id 오류');
      if(!EX[q.SYMB]||EX[q.SYMB][1]!==q.EXCD)return okj(res,{output:{last:'',base:''}});   // 거래소가 틀리면 빈 값 (실제와 비슷하게)
      return okj(res,{output:{last:String(prices[q.SYMB]),base:String(base[q.SYMB]??prices[q.SYMB])}})}
    if(u.pathname==='/uapi/overseas-price/v1/quotations/dailyprice'){if(h.tr_id!=='HHDFS76240000')return err(res,'TR','기간별시세 tr_id 오류');
      for(const k of ['AUTH','EXCD','SYMB','GUBN','BYMD','MODP'])if(!(k in q))return err(res,'BD','기간별시세 항목 누락 '+k);
      if(!EX[q.SYMB]||EX[q.SYMB][1]!==q.EXCD)return okj(res,{output1:{},output2:[]});
      const rows=(daily[q.SYMB]||[]).slice().reverse().slice(0,100).map(r=>({xymd:r.d.replace(/-/g,''),clos:String(r.c),open:String(r.o),high:String(r.h),low:String(r.l)}));
      return okj(res,{output1:{rsym:'D'+q.EXCD+q.SYMB},output2:rows})}
    if(u.pathname==='/uapi/overseas-stock/v1/trading/inquire-balance'){if(h.tr_id!==(V?'VTTS3012R':'TTTS3012R'))return err(res,'TR','잔고 tr_id 오류 '+h.tr_id);
      if(!/^\d{8}$/.test(q.CANO)||!/^\d{2}$/.test(q.ACNT_PRDT_CD))return err(res,'AC','계좌번호 형식');
      if(V&&!['NASD','NYSE','AMEX'].includes(q.OVRS_EXCG_CD))return err(res,'EX','모의 잔고 거래소 코드 오류');
      const all=!V&&q.OVRS_EXCG_CD==='NASD';  // 실전 NASD = 미국 전체
      return okj(res,{output1:Object.entries(acct.pos).filter(([s,n])=>n>0&&(all||EX[s][0]===q.OVRS_EXCG_CD)).map(([s,n])=>({ovrs_pdno:s,ovrs_cblc_qty:String(n),ord_psbl_qty:String(n),pchs_avg_pric:'0',ovrs_excg_cd:EX[s][0]})),output2:{}})}
    if(u.pathname==='/uapi/overseas-stock/v1/trading/inquire-psamount'){if(h.tr_id!==(V?'VTTS3007R':'TTTS3007R'))return err(res,'TR','매수가능 tr_id 오류');
      return okj(res,{output:{ord_psbl_frcr_amt:acct.cash.toFixed(2),ovrs_ord_psbl_amt:acct.cash.toFixed(2),max_ord_psbl_qty:String(Math.floor(acct.cash/+q.OVRS_ORD_UNPR)),exrt:'1319.47'}})}
    if(u.pathname==='/uapi/overseas-stock/v1/trading/order'){
      const buy=h.tr_id===(V?'VTTT1002U':'TTTT1002U'),sell=V?(h.tr_id==='VTTT1001U'||h.tr_id==='VTTT1006U'):h.tr_id==='TTTT1006U';
      if(!buy&&!sell)return err(res,'TR','주문 tr_id 오류 '+h.tr_id);
      if(sell&&V&&h.tr_id==='VTTT1001U'&&rejectDemoSell1001)return err(res,'TR','(시험) VTTT1001U 거절');
      const need=['CANO','ACNT_PRDT_CD','OVRS_EXCG_CD','PDNO','ORD_QTY','OVRS_ORD_UNPR','CTAC_TLNO','MGCO_APTM_ODNO','SLL_TYPE','ORD_SVR_DVSN_CD','ORD_DVSN'];
      for(const k of need)if(!(k in body))return err(res,'BD','주문 항목 누락 '+k);
      if(!EX[body.PDNO]||EX[body.PDNO][0]!==body.OVRS_EXCG_CD)return err(res,'EX','주문 거래소 코드 오류');
      if(V&&body.ORD_DVSN!=='00')return err(res,'DV','모의는 지정가(00)만');
      if(!V&&buy&&!['00','32','34'].includes(body.ORD_DVSN))return err(res,'DV','실전 매수 주문구분 오류');
      if(buy&&body.SLL_TYPE!=='')return err(res,'SL','매수는 SLL_TYPE 빈칸');if(sell&&body.SLL_TYPE!=='00')return err(res,'SL','매도는 SLL_TYPE 00');
      const n=+body.ORD_QTY,px=+body.OVRS_ORD_UNPR;if(!Number.isInteger(n)||n<=0)return err(res,'QT','수량 오류');
      if(!/^\d+\.\d{2}$/.test(body.OVRS_ORD_UNPR))return err(res,'PX','가격은 소수 둘째 자리까지');
      if(buy&&n*px*(1+fee)>acct.cash+1e-6)return err(res,'CA','주문가능금액 초과');
      if(sell&&(acct.pos[body.PDNO]||0)<n+orders.filter(o=>o.side==='sell'&&o.sym===body.PDNO&&!o.cancelled).reduce((s,o)=>s+o.left,0))return err(res,'QT','보유수량 초과');
      const o={odno:String(1e7+(++seq)),sym:body.PDNO,side:buy?'buy':'sell',qty:n,px,filled:0,left:n,amt:0,cancelled:false,excg:body.OVRS_EXCG_CD};orders.push(o);tryFill(o);
      return okj(res,{output:{KRX_FWDG_ORD_ORGNO:'01790',ODNO:'00'+o.odno,ORD_TMD:'093000'}})}
    if(u.pathname==='/uapi/overseas-stock/v1/trading/order-rvsecncl'){if(h.tr_id!==(V?'VTTT1004U':'TTTT1004U'))return err(res,'TR','취소 tr_id 오류');
      if(body.RVSE_CNCL_DVSN_CD!=='02'||body.OVRS_ORD_UNPR!=='0')return err(res,'BD','취소 형식 오류');
      const o=orders.find(x=>x.odno===String(body.ORGN_ODNO).replace(/^0+/,''));if(!o)return err(res,'NO','원주문 없음');
      if(o.left<=0)return err(res,'DONE','이미 체결됨');o.cancelled=true;o.left=0;return okj(res,{output:{ODNO:String(1e7+(++seq))}})}
    if(u.pathname==='/uapi/overseas-stock/v1/trading/inquire-ccnl'){if(h.tr_id!==(V?'VTTS3035R':'TTTS3035R'))return err(res,'TR','체결내역 tr_id 오류');
      if(V&&(q.PDNO!==''||q.SLL_BUY_DVSN!=='00'||q.CCLD_NCCS_DVSN!=='00'||q.OVRS_EXCG_CD!==''))return err(res,'BD','모의는 전체 조회만');
      if(!/^\d{8}$/.test(q.ORD_STRT_DT)||!/^\d{8}$/.test(q.ORD_END_DT))return err(res,'DT','날짜 형식');
      for(const o of orders)tryFill(o);   // 시간이 지나 체결되는 것 흉내
      return okj(res,{output:orders.filter(o=>!st.hideFills).map(o=>({odno:'00'+o.odno,pdno:o.sym,sll_buy_dvsn_cd:o.side==='sell'?'01':'02',ft_ord_qty:String(o.qty),ft_ccld_qty:String(o.filled),nccs_qty:String(o.left),ft_ccld_unpr3:o.filled?String(o.amt/o.filled):'0',prcs_stat_name:o.cancelled?'취소':o.left?'미체결':'완료',rjct_rson_name:o.reject||''}))})}
    err(res,'404','없는 주소 '+u.pathname)})});
  return new Promise(r=>srv.listen(0,'127.0.0.1',()=>r({srv,acct,seen,orders,st,url:'http://127.0.0.1:'+srv.address().port,prices,tokens:()=>tokens})))}
module.exports={start,EX0};
