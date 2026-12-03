// 자동매매 저장소: 설정·장부·기록·잠금·알림. 프로그램 폴더와 따로 둬서 업데이트해도 지워지지 않음
const fs=require('fs'),path=require('path'),os=require('os');
const DIR=process.env.AUTOTRADE_DATA||path.join(os.homedir(),'autotrade-data');
const BOT=path.join(__dirname,'..');
const P=(dir=DIR)=>({dir,settings:path.join(dir,'settings.json'),ledger:path.join(dir,'ledger.json'),weekly:path.join(dir,'weekly_live.json'),
  exch:path.join(dir,'exchanges.json'),status:path.join(dir,'status.json'),lock:path.join(dir,'lock.json'),logs:path.join(dir,'logs'),day:path.join(dir,'daytrade.json')});
const rj=(f,d)=>{try{return JSON.parse(fs.readFileSync(f,'utf8'))}catch(e){if(d!==undefined)return d;throw e}};
// 다 쓴 뒤 이름을 바꿔서, 쓰다가 꺼져도 파일이 깨지지 않게
const wj=(f,o)=>{fs.mkdirSync(path.dirname(f),{recursive:true});const t=f+'.tmp';fs.writeFileSync(t,JSON.stringify(o,null,1));fs.renameSync(t,f)};
function settings(dir){const p=P(dir);if(!fs.existsSync(p.settings)){fs.mkdirSync(p.dir,{recursive:true});fs.copyFileSync(path.join(__dirname,'settings.example.json'),p.settings)}
  const s=rj(p.settings);
  const sum=s.규칙.reduce((a,r)=>a+r.비중,0);if(sum>100.0001)throw new Error('규칙 비중 합이 100을 넘습니다 ('+sum+')');
  if(!['demo','real'].includes(s.모드))throw new Error('모드는 demo 또는 real');
  return s}
function saveSettings(s,dir){wj(P(dir).settings,s)}
// 잠금: 주간 실행과 단타가 동시에 장부를 고치지 않게. 15분 넘은 잠금은 죽은 것으로 봄
async function lock(name,dir,waitMs=120000){const f=P(dir).lock;const t0=Date.now();
  for(;;){try{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify({name,pid:process.pid,at:Date.now()}),{flag:'wx'});return ()=>{try{fs.unlinkSync(f)}catch(e){}}}
    catch(e){if(e.code!=='EEXIST')throw e;const o=rj(f,{at:0});if(Date.now()-o.at>15*60e3){try{fs.unlinkSync(f)}catch(e){}continue}
      if(Date.now()-t0>waitMs)throw new Error('다른 작업('+o.name+')이 끝나지 않아 기다리다 멈춤');await new Promise(r=>setTimeout(r,2000))}}}
function logger(dir,tag){const p=P(dir);fs.mkdirSync(p.logs,{recursive:true});const lines=[];
  const f=path.join(p.logs,new Date().toISOString().slice(0,7)+'.log');
  const say=m=>{const l=new Date().toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' ['+tag+'] '+m;lines.push(m);console.log(m);fs.appendFileSync(f,l+'\n')};
  return {say,lines}}
// 알림: 재피어 받는 주소(웹훅)로 보냄. 주소가 없으면 안 보냄. 비밀값은 절대 넣지 않음
async function notify(s,title,body){if(!s.알림주소)return false;
  try{const r=await fetch(s.알림주소,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({제목:title,내용:body,모드:s.모드==='real'?'실전':'모의투자',시각:new Date().toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})})});return r.ok}
  catch(e){console.log('알림 실패: '+e.message);return false}}
module.exports={DIR,BOT,P,rj,wj,settings,saveSettings,lock,logger,notify};
