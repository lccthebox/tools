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
    const options=input.options, signed=input.docs.includes('hold'), academic=input.docs.some(type=>type!=='bizreg');
    const result=[],add=(field,message)=>result.push({field,message});
    if(!input.name.trim())add('r_name','이름을 입력해 주세요.');else if(input.name.length>200)add('r_name','이름을 200자 이내로 입력해 주세요.');
    if(!options||academic){if(!validDate(input.birth))add('r_birth','생년월일을 입력해 주세요.');else if(input.birth>today)add('r_birth','생년월일은 오늘 이후일 수 없습니다.');}
    const digits=input.phone.replace(/\D/g,'');if(digits.length<8||digits.length>15||/[^\d+()\s.-]/.test(input.phone))add('r_phone','연락처를 확인해 주세요. 예: 010-1234-5678');
    if(!/^[^\s@<>,;:"()\\]+@[^\s@<>,;:"()\\]+\.[^\s@<>,;:"()\\]+$/.test(input.email)||input.email.length>254)add('r_email','받을 이메일 한 개를 정확히 입력해 주세요.');
    if((!options||academic)&&(!options?.courseUnknown||signed)&&!input.course.trim())add(input.customCourse?'r_course_etc':'r_course','강좌명을 입력하거나 선택해 주세요.');
    if(!options||academic&&(signed||options.periodMode==='custom')){
      if(!validDate(input.from))add('r_period_from','수강 시작일을 입력해 주세요.');
      if(!validDate(input.to))add('r_period_to','수강 종료일을 입력해 주세요.');else if(validDate(input.from)&&input.from>input.to)add('r_period_to','수강 종료일은 시작일 이후여야 합니다.');
    }
    if(options&&academic&&!signed&&options.periodMode==='month'&&!monthPeriod(options.month))add('r_month','필요한 월을 선택해 주세요.');
    if(!input.docs.length||input.docs.some(type=>!types.includes(type)))add('docpick','받을 서류를 한 개 이상 선택해 주세요.');
    if(input.docs.includes('attend')&&(!options||options.attendanceMode==='manual')){
      if(!input.dates.length||input.dates.some(date=>!validDate(date))||new Set(input.dates).size!==input.dates.length)add('daygrid','중복 없이 실제 출석한 날짜를 선택해 주세요.');
      const total=/^\d+$/.test(String(input.total))?Number(input.total):NaN;
      const days=(!options||options.periodMode==='custom'||signed)&&validDate(input.from)&&validDate(input.to)?Math.floor((Date.parse(input.to+'T00:00:00Z')-Date.parse(input.from+'T00:00:00Z'))/86400000)+1:Infinity;
      if(options?.totalUnknown){}else if(!Number.isSafeInteger(total)||total<1)add('att_total','총 수업 횟수를 1 이상의 정수로 입력해 주세요.');
      else if(total<input.dates.length)add('att_total',`총 수업 횟수는 선택한 출석일 ${input.dates.length}개 이상이어야 합니다.`);
      else if(total>days)add('att_total','총 수업 횟수는 수강기간의 날짜 수보다 많을 수 없습니다.');
    }
    if(input.docs.includes('receipt')){
      if(input.receipt.amount&&money(input.receipt.amount)===null)add('x_receipt_amount','결제금액을 양수 정수로 입력해 주세요. 예: 200000');
      if(input.receipt.date&&!validDate(input.receipt.date))add('x_receipt_pay_date','결제일을 확인해 주세요.');
    }
    if(input.docs.includes('invoice')){
      if(input.invoice?.amount&&money(input.invoice.amount)===null)add('x_invoice_amount','청구금액을 양수 정수로 입력해 주세요.');
      if(input.invoice?.due&&!validDate(input.invoice.due))add('x_invoice_due','납부기한을 확인해 주세요.');
    }
    if(input.docs.includes('hold')){
      if(!validDate(input.hold.from))add('x_hold_hold_from','홀딩 시작일을 입력해 주세요.');
      if(!validDate(input.hold.to))add('x_hold_hold_to','홀딩 종료일을 입력해 주세요.');
      else if(validDate(input.hold.from)&&input.hold.to<input.hold.from)add('x_hold_hold_to','홀딩 종료일은 시작일 이후여야 합니다.');
      else if(validDate(input.hold.from)&&input.hold.to>holdLimit(input.hold.from))add('x_hold_hold_to','최대 홀딩 기간은 3개월입니다.');
      if(!input.hold.signature)add('hold_sign_pad','신청인 서명을 입력해 주세요.');
    }
    if(options){
      if(options.neededBy&&!validDate(options.neededBy))add('r_needed','필요한 날짜를 확인해 주세요.');
      for(const [key,id] of [['destination','r_destination'],['teacher','r_teacher'],['schedule','r_schedule'],['reissueNote','r_reissue_note']])if(String(options[key]||'').length>200)add(id,'200자 이내로 입력해 주세요.');
      if(input.docs.includes('enroll')&&options.enrollmentAmountMode==='include'&&!options.enrollmentAmountUnknown&&money(options.enrollmentAmount)===null)add('r_enrollment_amount','표시할 수강료를 양수 정수로 입력하거나 학원 확인을 선택해 주세요.');
    }
    if(String(input.memo||'').length>2000)add('r_memo','요청 메모를 2,000자 이내로 줄여 주세요.');
    return result;
  }
  function monthPeriod(month){
    const from=month+'-01';if(!validDate(from))return null;
    const end=new Date(from+'T00:00:00Z');end.setUTCMonth(end.getUTCMonth()+1);end.setUTCDate(0);return {from,to:end.toISOString().slice(0,10)};
  }
  function requestData(input,labels,signature=''){
    const o=input.options||{},academic=input.docs.some(type=>type!=='bizreg'),signed=input.docs.includes('hold');
    const period=!academic?null:o.periodMode==='month'&&!signed?monthPeriod(o.month):!input.options||o.periodMode==='custom'||signed?{from:input.from,to:input.to}:null;
    const format=value=>value?value.replaceAll('-','. '):'';
    const details={};
    if(input.options){
      details['request.version']=2;
      for(const key of ['purpose','destination','neededBy','issueKind','reissueNote','teacher','schedule'])if(o[key])details['request.'+key]=o[key];
      if(academic){details['request.periodMode']=signed?'custom':o.periodMode;details['request.courseUnknown']=!!o.courseUnknown;if(o.periodMode==='month'&&!signed)details['request.month']=o.month;}
    }
    if(input.docs.includes('attend')){
      details['request.attendanceMode']=o.attendanceMode||'manual';
      if(!input.options||o.attendanceMode==='manual'){
        details['attend.month']=[...new Set(input.dates.map(day=>day.slice(0,7)))].join(',');details['attend.days']=input.dates.join(',');details['attend.count']=input.dates.length;
        if(!o.totalUnknown){details['attend.total']=Number(input.total);details['attend.rate']=Math.round(input.dates.length/Number(input.total)*100);}else details['request.totalUnknown']=true;
      }
    }
    if(input.docs.includes('hold'))Object.assign(details,{'hold.hold_from':format(input.hold.from),'hold.hold_to':format(input.hold.to),'hold.reason':input.hold.reason||'','hold.sign':signature});
    if(input.docs.includes('receipt')){
      if(input.options&&(!input.receipt.amount||!input.receipt.date||!input.receipt.method))details['request.receiptConfirmation']=true;
      for(const [key,value] of Object.entries({amount:input.receipt.amount,pay_date:input.receipt.date,method:input.receipt.method}))if(value)details['receipt.'+key]=key==='amount'?String(money(value)):key==='pay_date'?format(value):value;
    }
    if(input.docs.includes('invoice')){if(input.options&&(!input.invoice?.amount||!input.invoice?.due))details['request.invoiceConfirmation']=true;if(input.invoice?.amount)details['invoice.amount']=String(money(input.invoice.amount));if(input.invoice?.due)details['invoice.due']=format(input.invoice.due);}
    if(input.docs.includes('enroll')&&input.options){details['request.enrollmentAmountMode']=o.enrollmentAmountMode;if(o.enrollmentAmountMode==='include'&&!o.enrollmentAmountUnknown)details['enroll.amount']=String(money(o.enrollmentAmount));}
    return {action:'request',name:input.name,birth:academic?format(input.birth):'',phone:input.phone,email:input.email,course:academic&&!o.courseUnknown?input.course:'',period:period&&validDate(period.from)&&validDate(period.to)?`${format(period.from)} ~ ${format(period.to)}`:'',docs:input.docs.map(key=>labels[key].label).join(', '),docKeys:input.docs.join(','),details:JSON.stringify(details),memo:input.memo};
  }
  const rules=Object.freeze({types:Object.freeze(types),validDate,seoulToday,holdLimit,money,issues,monthPeriod,requestData});
  if(typeof module==='object'&&module.exports)module.exports=rules;else root.THEBOX_CERT_RULES=rules;
})(typeof globalThis!=='undefined'?globalThis:this);
