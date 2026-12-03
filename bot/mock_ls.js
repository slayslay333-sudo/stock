// 가짜 엘에스증권 서버: 공식 형식(블록 이름·필드·코드)대로 요청이 오는지 엄격히 검사하고 계좌를 흉내 냄 (시험 전용)
// mock_kis.js 와 같은 모양(start → {srv,acct,seen,orders,st,url,prices})이라 같은 시험을 그대로 돌릴 수 있음
const http=require('http');
const EX0={QQQ:'82',SPY:'81',TLT:'82',GLD:'81',QQQM:'82',SPYM:'81',GLDM:'81'};
function start({mode='demo',cash=7400,prices={QQQ:715.34,SPY:681.2,TLT:88.1,GLD:245.6,QQQM:274.35,SPYM:86.97,GLDM:72.43},base={},daily={},
    fillMode='all',EX=EX0,fee=0.0025,pos={}}={}){
  const acct={cash,pos:{...pos}},seen=[],orders=[];let tokens=0,seq=0;const st={fillMode,hideFills:false};
  const send=(res,code,o)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(o))};
  const err=(res,cd,msg,code=200)=>send(res,code,{rsp_cd:cd,rsp_msg:msg});
  const fill=(o,q,px)=>{if(q<=0)return;
    if(o.side==='buy'){const cost=q*px*(1+fee);if(cost>acct.cash+1e-6)return;acct.cash-=cost;acct.pos[o.sym]=(acct.pos[o.sym]||0)+q}
    else{if((acct.pos[o.sym]||0)<q)return;acct.pos[o.sym]-=q;acct.cash+=q*px*(1-fee-0.0000206)}
    o.amt+=q*px;o.filled+=q;o.left-=q};
  const tryFill=o=>{if(o.left<=0||o.cancelled)return;const p=prices[o.sym];if(!(o.side==='buy'?o.px>=p:o.px<=p))return;
    fill(o,st.fillMode==='none'?0:st.fillMode==='half'?Math.ceil(o.left/2):o.left,p)};
  const srv=http.createServer((req,res)=>{let b='';req.on('data',c=>b+=c);req.on('end',()=>{
    const u=new URL(req.url,'http://x');const h=req.headers;let body={};
    if(u.pathname==='/oauth2/token'){const f=Object.fromEntries(new URLSearchParams(b));seen.push({path:u.pathname,tr:'token',body:f});
      if(!/x-www-form-urlencoded/.test(h['content-type']||'')||f.grant_type!=='client_credentials'||!f.appkey||!f.appsecretkey||f.scope!=='oob')return err(res,'IGW00121','토큰 요청 형식 오류',400);
      tokens++;return send(res,200,{access_token:'lstok'+tokens,token_type:'Bearer',scope:'oob',expires_in:86400})}
    try{body=JSON.parse(b||'{}')}catch(e){return err(res,'IGW','본문 해석 실패',400)}
    const tr=h.tr_cd;seen.push({path:u.pathname,tr,body});
    if(req.method!=='POST'||!/application\/json/.test(h['content-type']||''))return err(res,'IGW','POST/JSON 아님',400);
    if(!/^Bearer lstok\d+$/.test(h.authorization||''))return err(res,'IGW00121','인증 헤더 오류',401);
    if(h.tr_cont!=='N'||!('tr_cont_key' in h))return err(res,'IGW','연속거래 헤더 누락',400);
    const blk=(name,need)=>{const x=body[name];if(!x)throw new Error('블록 없음 '+name);for(const k of need)if(!(k in x))throw new Error(name+' 항목 누락 '+k);return x};
    try{
      if(u.pathname==='/overseas-stock/market-data'&&tr==='g3101'){const x=blk('g3101InBlock',['delaygb','keysymbol','exchcd','symbol']);
        if(x.delaygb!=='R'||x.keysymbol!==x.exchcd+x.symbol)throw new Error('g3101 값 형식 오류');
        if(EX[x.symbol]!==x.exchcd)return send(res,200,{rsp_cd:'00000',rsp_msg:'정상',g3101OutBlock:{price:'0',rate:0}});
        const p=prices[x.symbol],bs=base[x.symbol]??p;return send(res,200,{rsp_cd:'00000',rsp_msg:'정상',g3101OutBlock:{symbol:x.symbol,exchcd:x.exchcd,price:String(p),rate:+((p/bs-1)*100).toFixed(2)}})}
      if(u.pathname==='/overseas-stock/chart'&&tr==='g3204'){const x=blk('g3204InBlock',['sujung','delaygb','comp_yn','keysymbol','exchcd','symbol','gubun','qrycnt','sdate','edate','cts_date','cts_info']);
        if(x.gubun!=='2'||x.sujung!=='Y'||!/^\d{8}$/.test(x.sdate)||!/^\d{8}$/.test(x.edate)||x.qrycnt>500)throw new Error('g3204 값 형식 오류');
        if(EX[x.symbol]!==x.exchcd)return send(res,200,{rsp_cd:'00000',rsp_msg:'정상',g3204OutBlock:{},g3204OutBlock1:[]});
        const rows=(daily[x.symbol]||[]).slice(-x.qrycnt).reverse().map(r=>({date:r.d.replace(/-/g,''),open:r.o,high:r.h,low:r.l,close:r.c}));
        return send(res,200,{rsp_cd:'00000',rsp_msg:'정상',g3204OutBlock:{rec_count:rows.length},g3204OutBlock1:rows})}
      if(u.pathname==='/overseas-stock/accno'&&tr==='COSOQ00201'){const x=blk('COSOQ00201InBlock1',['RecCnt','BaseDt','CrcyCode','AstkBalTpCode']);
        if(!/^\d{8}$/.test(x.BaseDt))throw new Error('기준일자 형식');
        return send(res,200,{rsp_cd:'00000',rsp_msg:'조회완료',COSOQ00201OutBlock4:Object.entries(acct.pos).filter(([,n])=>n>0).map(([s,n])=>({ShtnIsuNo:s,IsuNo:s,AstkBalQty:n,AstkSellAbleQty:n,FcstckUprc:0,FcurrMktCode:EX[s]}))})}
      if(u.pathname==='/overseas-stock/accno'&&tr==='COSOQ02701'){const x=blk('COSOQ02701InBlock1',['RecCnt','CrcyCode']);if(x.CrcyCode!=='USD')throw new Error('통화코드');
        return send(res,200,{rsp_cd:'00000',rsp_msg:'조회완료',COSOQ02701OutBlock3:[{CrcyCode:'USD',FcurrOrdAbleAmt:+acct.cash.toFixed(2),PrexchOrdAbleAmt:0,BaseXchrat:1319.47}]})}
      if(u.pathname==='/overseas-stock/accno'&&tr==='COSAQ00102'){const x=blk('COSAQ00102InBlock1',['RecCnt','QryTpCode','BkseqTpCode','OrdMktCode','BnsTpCode','IsuNo','SrtOrdNo','OrdDt','ExecYn','CrcyCode','ThdayBnsAppYn','LoanBalHldYn']);
        if(!/^\d{8}$/.test(x.OrdDt))throw new Error('주문일자 형식');if(st.fillMode==='all')for(const o of orders)tryFill(o);
        return send(res,200,{rsp_cd:'00000',rsp_msg:'조회완료',COSAQ00102OutBlock3:orders.filter(()=>!st.hideFills).map(o=>({OrdNo:+o.odno,ShtnIsuNo:o.sym,IsuNo:o.sym,BnsTpCode:o.side==='sell'?'1':'2',
          OrdQty:o.qty,ExecQty:o.filled,UnercQty:o.left,OvrsExecPrc:o.filled?o.amt/o.filled:0,OrdTrxPtnNm:o.cancelled?'취소':o.left?'미체결':'체결'}))})}
      if(u.pathname==='/overseas-stock/order'&&tr==='COSAT00301'){const x=blk('COSAT00301InBlock1',['RecCnt','OrdPtnCode','OrdMktCode','IsuNo','OrdQty','OvrsOrdPrc','OrdprcPtnCode','BrkTpCode']);
        if(!['01','02','08'].includes(x.OrdPtnCode)||!['81','82'].includes(x.OrdMktCode))throw new Error('주문유형·시장코드 오류');
        if(!Number.isInteger(x.OrdQty)||x.OrdQty<=0)return err(res,'IGW40011','주문수량(OrdQty) data type을 확인하세요.',500);
        if(EX[x.IsuNo]!==x.OrdMktCode)return err(res,'03053','해당 종목번호가 없습니다.');
        if(x.OrdPtnCode==='08'){const o=orders.find(z=>z.odno===String(x.OrgOrdNo));if(!o)return err(res,'01','원주문 없음');if(o.left<=0)return err(res,'02','이미 체결');
          o.cancelled=true;o.left=0;return send(res,200,{rsp_cd:'00000',rsp_msg:'취소주문이 완료되었습니다.',COSAT00301OutBlock2:{OrdNo:1e7+(++seq)}})}
        if('OrgOrdNo' in x&&x.OrgOrdNo!=null)throw new Error('신규 주문에 원주문번호');
        if(x.OrdprcPtnCode!=='00')throw new Error('지정가(00)만 씀');
        const buy=x.OrdPtnCode==='02';if(buy&&x.OrdQty*x.OvrsOrdPrc*(1+fee)>acct.cash+1e-6)return err(res,'02714','주문가능금액이 부족합니다.');
        if(!buy&&(acct.pos[x.IsuNo]||0)<x.OrdQty)return err(res,'02715','주문가능수량이 부족합니다.');
        const o={odno:String(1e7+(++seq)),sym:x.IsuNo,side:buy?'buy':'sell',qty:x.OrdQty,px:x.OvrsOrdPrc,filled:0,left:x.OrdQty,amt:0,cancelled:false};orders.push(o);tryFill(o);
        return send(res,200,{rsp_cd:buy?'00040':'00039',rsp_msg:buy?'매수주문이 완료되었습니다.':'매도주문이 완료되었습니다.',COSAT00301OutBlock2:{OrdNo:+o.odno}})}
      return err(res,'404','없는 주소 '+u.pathname+' '+tr,404)}
    catch(e){return err(res,'IGW99999',e.message,400)}})});
  return new Promise(r=>srv.listen(0,'127.0.0.1',()=>r({srv,acct,seen,orders,st,url:'http://127.0.0.1:'+srv.address().port,prices,tokens:()=>tokens})))}
module.exports={start,EX0};
