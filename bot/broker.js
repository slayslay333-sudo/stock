// 증권사 고르기: 설정 "증권사" 가 "ls"(엘에스증권) 또는 "kis"(한국투자증권). 둘 다 같은 모양의 함수를 가짐
function load(s,mode){const b=(s&&s.증권사)||'kis';
  if(b==='ls')return require('./ls.js').LS.loadMode(mode);
  if(b==='kis')return require('./kis.js').KIS.loadMode(mode);
  throw new Error('설정의 증권사는 ls 또는 kis 여야 합니다 ('+b+')')}
const NAME={ls:'엘에스증권',kis:'한국투자증권'};
module.exports={load,NAME};
