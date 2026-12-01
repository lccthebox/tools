(function(root){
  'use strict';
  const types=['enroll','attend','hold','invoice','cert','receipt','bizreg'];
  function validDate(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
    const date=new Date(value+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
  }
  function seoulToday(now=new Date()){return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);}
  function holdLimit(value){
    if(!validDate(value))return '';
    const [year,month,day]=value.split('-').map(Number),target=new Date(Date.UTC(year,month-1+3,1));
    const last=new Date(Date.UTC(target.getUTCFullYear(),target.getUTCMonth()+1,0)).getUTCDate();
    target.setUTCDate(Math.min(day,last));return target.toISOString().slice(0,10);
  }
  function money(value){const text=String(value??'').trim();if(!/^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/.test(text))return null;const n=Number(text.replaceAll(',',''));return Number.isSafeInteger(n)&&n>0?n:null;}
  function issues(input,today=seoulToday()){
    const result=[],add=(field,message)=>result.push({field,message});
    if(!input.name.trim())add('r_name','이름을 입력해 주세요.');else if(input.name.length>200)add('r_name','이름을 200자 이내로 입력해 주세요.');
    if(!validDate(input.birth))add('r_birth','생년월일을 입력해 주세요.');else if(input.birth>today)add('r_birth','생년월일은 오늘 이후일 수 없습니다.');
    const digits=input.phone.replace(/\D/g,'');if(digits.length<8||digits.length>15||/[^\d+()\s.-]/.test(input.phone))add('r_phone','연락처를 확인해 주세요. 예: 010-1234-5678');
    if(!/^[^\s@<>,;:"()\\]+@[^\s@<>,;:"()\\]+\.[^\s@<>,;:"()\\]+$/.test(input.email)||input.email.length>254)add('r_email','받을 이메일 한 개를 정확히 입력해 주세요.');
    if(!input.course.trim())add(input.customCourse?'r_course_etc':'r_course','강좌명을 입력하거나 선택해 주세요.');
    if(!validDate(input.from))add('r_period_from','수강 시작일을 입력해 주세요.');
    if(!validDate(input.to))add('r_period_to','수강 종료일을 입력해 주세요.');else if(validDate(input.from)&&input.from>input.to)add('r_period_to','수강 종료일은 시작일 이후여야 합니다.');
    if(!input.docs.length||input.docs.some(type=>!types.includes(type)))add('docpick','받을 서류를 한 개 이상 선택해 주세요.');
    if(input.docs.includes('attend')){
      if(!input.dates.length||input.dates.some(date=>!validDate(date))||new Set(input.dates).size!==input.dates.length)add('daygrid','중복 없이 실제 출석한 날짜를 선택해 주세요.');
      const total=/^\d+$/.test(String(input.total))?Number(input.total):NaN;
      const days=validDate(input.from)&&validDate(input.to)?Math.floor((Date.parse(input.to+'T00:00:00Z')-Date.parse(input.from+'T00:00:00Z'))/86400000)+1:Infinity;
      if(!Number.isSafeInteger(total)||total<1)add('att_total','총 수업 횟수를 1 이상의 정수로 입력해 주세요.');
      else if(total<input.dates.length)add('att_total',`총 수업 횟수는 선택한 출석일 ${input.dates.length}개 이상이어야 합니다.`);
      else if(total>days)add('att_total','총 수업 횟수는 수강기간의 날짜 수보다 많을 수 없습니다.');
    }
    if(input.docs.includes('receipt')){
      if(input.receipt.amount&&money(input.receipt.amount)===null)add('x_receipt_amount','결제금액을 양수 정수로 입력해 주세요. 예: 200000');
      if(input.receipt.date&&!validDate(input.receipt.date))add('x_receipt_pay_date','결제일을 확인해 주세요.');
    }
    if(input.docs.includes('hold')){
      if(!validDate(input.hold.from))add('x_hold_hold_from','홀딩 시작일을 입력해 주세요.');
      if(!validDate(input.hold.to))add('x_hold_hold_to','홀딩 종료일을 입력해 주세요.');
      else if(validDate(input.hold.from)&&input.hold.to<input.hold.from)add('x_hold_hold_to','홀딩 종료일은 시작일 이후여야 합니다.');
      else if(validDate(input.hold.from)&&input.hold.to>holdLimit(input.hold.from))add('x_hold_hold_to','최대 홀딩 기간은 3개월입니다.');
      if(!input.hold.signature)add('hold_sign_pad','신청인 서명을 입력해 주세요.');
    }
    if(String(input.memo||'').length>2000)add('r_memo','요청 메모를 2,000자 이내로 줄여 주세요.');
    return result;
  }
  const rules=Object.freeze({types:Object.freeze(types),validDate,seoulToday,holdLimit,money,issues});
  if(typeof module==='object'&&module.exports)module.exports=rules;else root.THEBOX_CERT_RULES=rules;
})(typeof globalThis!=='undefined'?globalThis:this);
