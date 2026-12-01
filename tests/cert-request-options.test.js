const {test}=require('node:test');
const assert=require('node:assert/strict');
const rules=require('../cert/form-rules');
const labels=Object.fromEntries(rules.types.map(type=>[type,{label:type}]));
const draft={name:'가상 학생',birth:'1990-01-01',phone:'010-0000-0000',email:'demo@example.invalid',course:'',from:'',to:'',docs:['enroll'],dates:[],total:'',receipt:{},hold:{},memo:'',options:{courseUnknown:true,periodMode:'academy',attendanceMode:'academy',enrollmentAmountMode:'omit'}};
for(let mask=1;mask<128;mask++)test(`미정 정보 조합 ${mask}/127`,()=>{
 const docs=rules.types.filter((type,index)=>mask&(1<<index));const input={...draft,docs};
 const issues=rules.issues(input,'2026-12-01');
 if(docs.includes('hold'))assert.ok(issues.some(issue=>issue.field==='hold_sign_pad'));else assert.deepEqual(issues,[]);
 const payload=rules.requestData(input,labels),details=JSON.parse(payload.details);
 assert.equal(payload.course,'');assert.equal(payload.period,'');assert.equal(details['attend.total'],undefined);assert.equal(details['attend.rate'],undefined);
});
test('등록증 단독은 생년월일과 학적 없이 접수하고 숨은 값도 보내지 않는다',()=>{
 const input={...draft,birth:'',course:'숨은 강좌',from:'2026-01-01',to:'2026-12-31',docs:['bizreg']};assert.deepEqual(rules.issues(input),[]);const payload=rules.requestData(input,labels);assert.equal(payload.birth,'');assert.equal(payload.course,'');assert.equal(payload.period,'');
});
test('결제정보를 모르면 금액·날짜 대신 학원 확인 요청을 보낸다',()=>{
 const details=JSON.parse(rules.requestData({...draft,docs:['receipt','invoice']},labels).details);assert.equal(details['request.receiptConfirmation'],true);assert.equal(details['request.invoiceConfirmation'],true);assert.equal(details['receipt.amount'],undefined);assert.equal(details['invoice.amount'],undefined);
});
test('월별 기간은 윤년 말일까지 명시적으로 전송한다',()=>{
 assert.deepEqual(rules.monthPeriod('2024-02'),{from:'2024-02-01',to:'2024-02-29'});assert.equal(rules.monthPeriod('2026-13'),null);
 const payload=rules.requestData({...draft,options:{...draft.options,periodMode:'month',month:'2026-12'}},labels);assert.equal(payload.period,'2026. 12. 01 ~ 2026. 12. 31');
});
test('출석일은 알지만 총횟수는 모르면 출석률을 만들지 않는다',()=>{
 const input={...draft,docs:['attend'],dates:['2026-11-22'],total:'잘못된 숨은 값',options:{...draft.options,attendanceMode:'manual',totalUnknown:true}};assert.deepEqual(rules.issues(input),[]);const details=JSON.parse(rules.requestData(input,labels).details);assert.equal(details['attend.count'],1);assert.equal(details['attend.total'],undefined);assert.equal(details['attend.rate'],undefined);
});
test('학원 출석확인으로 바꾸면 이전에 입력한 날짜는 사실로 보내지 않는다',()=>{
 const input={...draft,docs:['attend'],dates:['2026-11-22'],total:'4'};const details=JSON.parse(rules.requestData(input,labels).details);assert.equal(details['attend.days'],undefined);assert.equal(details['attend.count'],undefined);
});
test('금액 표시 요청은 미표시·상담 요청과 구분하고 잘못된 금액을 알려준다',()=>{
 const options={...draft.options,enrollmentAmountMode:'include',enrollmentAmountUnknown:false,enrollmentAmount:'200,000'};assert.deepEqual(rules.issues({...draft,options}),[]);assert.equal(JSON.parse(rules.requestData({...draft,options},labels).details)['enroll.amount'],'200000');
 assert.ok(rules.issues({...draft,options:{...options,enrollmentAmount:'-1'}}).some(issue=>issue.field==='r_enrollment_amount'));
 assert.equal(JSON.parse(rules.requestData({...draft,options:{...options,enrollmentAmountMode:'omit'}},labels).details)['enroll.amount'],undefined);
});
test('알려준 제출처·희망일·재발급 이유를 별도 요청으로 보존한다',()=>{
 const options={...draft.options,destination:'회사 인사팀',neededBy:'2026-12-15',issueKind:'reissue',reissueNote:'금액 추가'};const details=JSON.parse(rules.requestData({...draft,options},labels).details);assert.equal(details['request.destination'],'회사 인사팀');assert.equal(details['request.reissueNote'],'금액 추가');assert.equal(details['request.neededBy'],'2026-12-15');
});
test('월별 선택 뒤 홀딩을 추가하면 숨은 월 대신 서명하는 직접 기간을 쓴다',()=>{
 const input={...draft,course:'회화스터디',from:'2026-01-01',to:'2026-12-31',docs:['hold'],hold:{from:'2026-12-01',to:'2027-01-01',signature:'signed'},options:{...draft.options,courseUnknown:false,periodMode:'month',month:''}};assert.deepEqual(rules.issues(input,'2026-12-01'),[]);const payload=rules.requestData(input,labels,'signed');assert.equal(payload.period,'2026. 01. 01 ~ 2026. 12. 31');assert.equal(JSON.parse(payload.details)['request.periodMode'],'custom');
});
