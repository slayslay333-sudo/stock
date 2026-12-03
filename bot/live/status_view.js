// 현황 보기: 마지막 실행 결과, 규칙별 장부, 단타 기록, 예약 실행 기록을 한글로 보여 줌
const fs=require('fs'),path=require('path');const S=require('./store.js');
const won=x=>Math.round(x).toLocaleString('ko-KR')+'원';
const NM={QQQM:'나스닥(큐큐큐엠)',SPYM:'에스앤피500(에스피와이엠)',GLDM:'금(지엘디엠)',TLT:'미국 장기국채'};
const p=S.P();let s;try{s=S.settings()}catch(e){console.log('설정 오류: '+e.message);process.exit(1)}
const BRN={ls:'엘에스증권',kis:'한국투자증권'}[s.증권사||'kis'];
console.log('\n== 자동매매 현황 ('+BRN+' · '+(s.모드==='real'?'실전 — 실제 돈':'모의투자')+') ==');
console.log('자동 주문: '+(s.가상주문===true?'가상 주문 (실제 주문 없음)':s.자동주문?'켜짐':'꺼짐 (확인만)')+' · 시작일 '+(s.시작일||'아직 없음'));
const st=S.rj(p.status,null);
if(!st)console.log('\n아직 주간 실행 기록이 없습니다.');
else{console.log('\n마지막 주간 실행: '+new Date(st.at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'})+' · 시세 자료 '+st.dataUntil+'까지');
  for(const r of st.rules){const pos=Object.entries(r.pos||{}).map(([k,q])=>(NM[k]||k)+' '+q+'주').join(', ')||'현금만';
    console.log('· '+r.name+': '+won(r.valueKRW)+' — '+pos+(r.why?' ('+r.why+')':''))}
  console.log('합계: '+won(st.totalKRW));
  if(st.warn&&st.warn.length)console.log('주의: '+st.warn.join(' / '))}
const L=S.rj(path.join(p.dir,'ledger_'+s.모드+(s.가상주문===true?'_virtual':'')+'.json'),null);
if(L){const start=L.budgetUSD*L.fx;console.log('\n처음 넣은 돈: '+won(start)+(st?' → 지금 '+won(st.totalKRW)+' ('+((st.totalKRW/start-1)*100).toFixed(2)+'%)':''))}
const d=S.rj(path.join(p.dir,'daytrade_'+s.모드+'.json'),null);
if(d){const days=Object.values(d.days).sort((a,b)=>a.date<b.date?-1:1);const tr=days.filter(x=>x.entry&&!x.entry.failed);
  console.log('\n단타: '+days.length+'일 지켜봄, '+tr.length+'번 거래, 합계 '+won(tr.reduce((a,x)=>a+x.pnlKRW,0))+' (수수료 뺀 값'+(days.some(x=>x.virtual)?', 가상 기록 포함':'')+')');
  for(const x of days.slice(-5))console.log('  '+x.date+' '+(x.why||'')+(x.entry&&!x.entry.failed?' · '+won(x.pnlKRW):''))}
const lf=path.join(p.logs,new Date().toISOString().slice(0,7)+'.log');
if(fs.existsSync(lf)){const ls=fs.readFileSync(lf,'utf8').trim().split('\n').slice(-12);console.log('\n최근 기록:');for(const l of ls)console.log('  '+l)}
console.log('');
