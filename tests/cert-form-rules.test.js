const {test}=require('node:test');
const assert=require('node:assert/strict');
const rules=require('../cert/form-rules');
const valid={name:'데모김서류',birth:'1990-04-16',phone:'010-0000-1234',email:'student@example.invalid',course:'원어민 회화스터디',customCourse:false,from:'2026-01-01',to:'2026-12-31',docs:['enroll'],dates:['2026-11-01','2026-11-08'],total:'4',receipt:{amount:'797,500',date:'2026-11-24',method:'카드'},hold:{from:'2026-10-01',to:'2026-11-30',signature:'demo signature'},memo:''};
for(let mask=1;mask<128;mask++)test(`서류 조합 ${mask}/127: 선택한 서류의 정상 입력을 접수한다`,()=>{
 const docs=rules.types.filter((type,index)=>mask&(1<<index));assert.deepEqual(rules.issues({...valid,docs},'2026-12-01'),[]);
});
test('미선택 서류의 남겨 둔 입력은 다른 신청을 막지 않는다',()=>{assert.deepEqual(rules.issues({...valid,dates:[],total:'-1',receipt:{amount:'잘못됨'},hold:{}},'2026-12-01'),[]);});
test('음수·0·소수·너무 큰 총횟수와 출석일보다 작은 총횟수를 필드명으로 안내한다',()=>{for(const total of ['-1','0','0.5','1','9007199254740992','367'])assert.ok(rules.issues({...valid,docs:['attend'],total},'2026-12-01').some(issue=>issue.field==='att_total'),total);});
test('기간 밖·미래 출석일은 관리자와 같은 경고 정책으로 입력 자체를 거부하지 않는다',()=>{assert.deepEqual(rules.issues({...valid,docs:['attend'],dates:['2025-12-31','2027-01-01']},'2026-12-01'),[]);});
test('받는 이메일 한 개만 허용하고 입력 없이 조용히 넘어가지 않는다',()=>{for(const email of ['', 'a,b@example.com','a;b@example.com','a@example.com,b@example.com','a b@example.com','a@example.com\nBcc:evil@example.com'])assert.ok(rules.issues({...valid,email},'2026-12-01').some(issue=>issue.field==='r_email'),email);});
test('날짜·생년월일·기간 순서와 윤년을 확인한다',()=>{assert.equal(rules.validDate('2024-02-29'),true);assert.equal(rules.validDate('2026-02-29'),false);assert.ok(rules.issues({...valid,birth:'2026-12-02'},'2026-12-01').some(issue=>issue.field==='r_birth'));assert.ok(rules.issues({...valid,to:'2025-01-01'},'2026-12-01').some(issue=>issue.field==='r_period_to'));});
test('월말 홀딩 3개월은 말일에 맞춰 계산하고 하루 초과를 안내한다',()=>{for(const [from,to] of [['2026-01-31','2026-04-30'],['2026-08-31','2026-11-30'],['2024-02-29','2024-05-29']])assert.equal(rules.holdLimit(from),to);assert.ok(rules.issues({...valid,docs:['hold'],hold:{from:'2026-01-31',to:'2026-05-01',signature:'demo'}},'2026-12-01').some(issue=>issue.field==='x_hold_hold_to'));});
test('서울 자정의 날짜가 외국 브라우저 시간대에 좌우되지 않는다',()=>{assert.equal(rules.seoulToday(new Date('2026-11-30T15:30:00Z')),'2026-12-01');});
test('선택한 영수증의 빈 항목은 담당자가 보완할 수 있고 잘못 입력한 금액은 안내한다',()=>{assert.deepEqual(rules.issues({...valid,docs:['receipt'],receipt:{}},'2026-12-01'),[]);assert.equal(rules.money('797,500'),797500);assert.equal(rules.money('-1'),null);assert.ok(rules.issues({...valid,docs:['receipt'],receipt:{amount:'0.5'}},'2026-12-01').some(issue=>issue.field==='x_receipt_amount'));});
