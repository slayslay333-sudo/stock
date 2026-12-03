// 주문 하나 내고 체결 확인 → 안 된 만큼 취소 (주간 규칙·단타 공용)
const {sleep}=require('../kis.js');const C=require('./core.js');
const r2=x=>Math.round(x*100)/100;
// side 'buy'|'sell', px 현재가, slip 지정가 여유(0.01 = 1%)
async function execOrder(kis,{side,sym,excg,qty,px,slip=0.01,now=new Date(),pollMs=5000,tries=12,say=()=>{}}){
  const lim=r2(side==='buy'?px*(1+slip):px*(1-slip));const t=C.et(now);
  const ymd0=C.dstr(C.dnum(t.date)-1).replace(/-/g,''),ymd1=t.ymd;
  let r;try{r=await kis.order(side,excg,sym,qty,lim)}catch(e){say('  주문 실패: '+e.message);return {filled:0,price:px,lim,error:e.message}}
  const odno=String(r&&r.ODNO||'').replace(/^0+/,'');
  let f=null;for(let k=0;k<tries;k++){f=(await kis.fills(ymd0,ymd1)).find(x=>x.odno===odno);if(f&&f.left===0)break;await sleep(pollMs)}
  if(f&&f.left>0){try{await kis.cancel(excg,sym,odno,f.left);say('  미체결 '+f.left+'주 취소')}catch(e){say('  취소 실패: '+e.message)}
    f=(await kis.fills(ymd0,ymd1)).find(x=>x.odno===odno)||f}
  if(!f)return {filled:0,price:px,lim,odno,unknown:true};
  return {filled:f.filled,price:f.filled?f.price:px,lim,odno,reject:f.reject}}
module.exports={execOrder,r2};
