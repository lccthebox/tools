'use strict';
// Opt-in browser regression. Serve cert/ on loopback; all provider requests are mocked.
// CERT_QA_PLAYWRIGHT may point to an existing @playwright/test installation.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {createRequire}=require('node:module');
const runtime=createRequire(require.resolve(process.env.CERT_QA_PLAYWRIGHT||'@playwright/test'));
const {chromium,webkit}=runtime('@playwright/test');
const base=new URL(process.env.CERT_QA_BASE||'http://127.0.0.1:4385/');
assert.ok(['127.0.0.1','localhost'].includes(base.hostname),'Only a local test server is allowed');
const out=path.resolve(process.env.CERT_QA_OUT||'tmp/cert-accessibility-browser');
const results=[];
const labels={enroll:'수강확인서',attend:'출석확인서',hold:'수업 홀딩신청서',receipt:'영수증',bizreg:'사업자등록증'};
async function identity(page){for(const [id,value] of Object.entries({r_name:'가상 접근성점검',r_birth:'1990-01-01',r_phone:'010-0000-0000',r_email:'demo@example.invalid'}))await page.locator('#'+id).fill(value);await page.locator('#r_course').selectOption('원어민 회화스터디');await page.locator('#r_period_from').fill('2026-01-01');await page.locator('#r_period_to').fill('2026-12-31');}
async function scenario(engine,browser,name,work){
 const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
 const posts=[],errors=[],blocked=[];let mode='success';
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===base.origin)return route.continue();
  if(url.hostname==='script.google.com'&&req.method()==='POST'){
   posts.push(JSON.parse(req.postData()));
   if(mode==='reject')return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/json',body:JSON.stringify({ok:false,error:'격리 데모 거절'})});
   if(mode==='html')return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'},contentType:'text/html',body:'<!doctype html><title>격리 응답 오류</title>'});
   await new Promise(resolve=>setTimeout(resolve,100));
   return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'},contentType:'application/json',body:'{"ok":true}'});
  }
  blocked.push(url.origin);return route.abort();
 });
 const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));await page.clock.setFixedTime(new Date('2026-12-01T03:00:00Z'));await page.goto(base.href);
 try{await work({page,posts,setMode:value=>{mode=value;}});assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);results.push({engine,name,passed:true,providerNetworkWrites:0});}catch(error){await page.screenshot({path:path.join(out,engine+'-'+name+'-failed.png'),fullPage:true});results.push({engine,name,passed:false,error:error.message});throw error;}finally{await context.close();}
}
async function run(){await fs.mkdir(out,{recursive:true});for(const [engine,type] of [['chromium',chromium],['webkit',webkit]]){
 const browser=await type.launch();try{
  await scenario(engine,browser,'required-and-landmarks',async({page})=>{
   assert.equal(await page.getByRole('main').count(),1);assert.equal(await page.getByRole('heading',{level:1,name:'서류 신청'}).count(),1);
   await page.getByText(labels.enroll,{exact:true}).click();for(const id of ['r_name','r_birth','r_phone','r_email','r_course','r_period_from','r_period_to'])assert.equal(await page.locator('#'+id).evaluate(el=>el.required),true,id);
   await page.locator('#r_period_mode').selectOption('month');assert.equal(await page.locator('#r_month').evaluate(el=>el.required),true);assert.equal(await page.locator('#r_period_from').evaluate(el=>el.required),false);
   await page.getByText(labels.enroll,{exact:true}).click();await page.getByText(labels.bizreg,{exact:true}).click();for(const id of ['r_birth','r_course','r_period_from','r_period_to','r_month'])assert.equal(await page.locator('#'+id).evaluate(el=>el.required),false,id);
  });
  await scenario(engine,browser,'calendar-keyboard',async({page})=>{
   await page.getByText(labels.attend,{exact:true}).click();await page.locator('#att_mode').selectOption('manual');await page.locator('#att_month').selectOption('2026-12');
   assert.equal(await page.locator('#daygrid button.blank').count(),0);assert.equal(await page.locator('#daygrid button[tabindex="0"]').count(),1);
   await page.locator('[data-date="2026-12-01"]').focus();await page.keyboard.press('ArrowRight');assert.equal(await page.locator('[data-date="2026-12-02"]').evaluate(el=>el===document.activeElement),true);await page.keyboard.press('Space');assert.equal(await page.locator('[data-date="2026-12-02"]').getAttribute('aria-pressed'),'true');
   await page.keyboard.press('ArrowDown');assert.equal(await page.locator('[data-date="2026-12-09"]').evaluate(el=>el===document.activeElement),true);await page.keyboard.press('Home');assert.equal(await page.locator('[data-date="2026-12-06"]').evaluate(el=>el===document.activeElement),true);await page.keyboard.press('End');assert.equal(await page.locator('[data-date="2026-12-12"]').evaluate(el=>el===document.activeElement),true);await page.keyboard.press('Tab');assert.equal(await page.locator('#att_unknown').evaluate(el=>el===document.activeElement),true);
   await page.locator('#att_month').selectOption('2026-11');await page.locator('#att_month').selectOption('2026-12');assert.equal(await page.locator('[data-date="2026-12-02"]').getAttribute('aria-pressed'),'true');assert.equal(await page.getByRole('button',{name:'2026년 12월 2일',exact:true}).textContent(),'2일');
  });
  await scenario(engine,browser,'calendar-touch-edges',async({page})=>{
   for(const width of [320,390]){await page.setViewportSize({width,height:900});if(!await page.locator('#att_mode').isVisible())await page.getByText(labels.attend,{exact:true}).click();await page.locator('#att_mode').selectOption('manual');await page.locator('#daygrid').scrollIntoViewIfNeeded();
    const overlaps=await page.locator('#daygrid button[data-date]').evaluateAll(buttons=>buttons.flatMap(button=>{const r=button.getBoundingClientRect();return [r.left+1,r.right-1].flatMap(x=>{const hit=document.elementFromPoint(x,r.top+r.height/2)?.closest('[data-date]');return hit&&hit!==button?[button.dataset.date]:[];});}));assert.deepEqual(overlaps,[],String(width));
    const first=page.locator('[data-date="2026-12-01"]');await first.scrollIntoViewIfNeeded();const box=await first.boundingBox();await page.touchscreen.tap(box.x+box.width-1,box.y+box.height/2);assert.equal(await first.getAttribute('aria-pressed'),'true');await first.tap();assert.equal(await first.getAttribute('aria-pressed'),'false');
   }
  });
  await scenario(engine,browser,'company-amount-and-autocomplete',async({page,posts})=>{
   await page.getByText(labels.enroll,{exact:true}).click();await identity(page);assert.equal(await page.locator('#r_phone').getAttribute('inputmode'),'tel');assert.equal(await page.locator('#r_email').getAttribute('autocomplete'),'email');assert.equal(await page.locator('#r_birth').getAttribute('autocomplete'),'bday');
   await page.locator('#r_amount_mode').selectOption('include');await page.locator('#r_amount_unknown').uncheck();assert.equal(await page.locator('#r_enrollment_amount').evaluate(el=>el.required),true);await page.locator('#r_enrollment_amount').fill('200,000');await page.locator('#request-options summary').click();await page.locator('#r_destination').fill('가상 회사');await page.locator('#r_issue_kind').selectOption('reissue');await page.locator('#r_reissue_note').fill('금액 포함 요청');
   await page.locator('#r_submit').dblclick();await page.locator('#r_msg.ok').waitFor();assert.equal(posts.length,1);const details=JSON.parse(posts[0].details);assert.equal(details['enroll.amount'],'200000');assert.equal(details['request.destination'],'가상 회사');assert.equal(details['request.reissueNote'],'금액 포함 요청');
  });
  await scenario(engine,browser,'monthly-partial-information',async({page,posts})=>{
   await page.getByText(labels.receipt,{exact:true}).click();await identity(page);await page.locator('#r_period_mode').selectOption('month');await page.locator('#r_month').fill('2026-12');await page.locator('#x_receipt_amount').fill('0.5');await page.locator('#r_submit').click();assert.equal(posts.length,0);assert.equal(await page.locator('#x_receipt_amount').getAttribute('aria-invalid'),'true');assert.equal(await page.locator('#x_receipt_amount').evaluate(el=>el===document.activeElement),true);
   await page.locator('#x_receipt_amount').fill('20,000');await page.locator('#r_submit').click();await page.locator('#r_msg.ok').waitFor();assert.equal(posts[0].period,'2026. 12. 01 ~ 2026. 12. 31');const details=JSON.parse(posts[0].details);assert.equal(details['receipt.amount'],'20000');assert.equal(details['receipt.pay_date'],undefined);assert.equal(details['request.receiptConfirmation'],true);
  });
  await scenario(engine,browser,'short-viewport-and-zoom',async({page})=>{
   await page.getByText(labels.enroll,{exact:true}).click();await page.setViewportSize({width:390,height:360});await page.locator('#r_email').click();await page.keyboard.type('demo@example.invalid');const rect=await page.locator('#r_email').boundingBox();assert.ok(rect.y>=0&&rect.y+rect.height<=360);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   await page.evaluate(()=>{document.documentElement.style.zoom='2';});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:path.join(out,engine+'-zoom200-short.png'),fullPage:true});
  });
  await scenario(engine,browser,'rejected-request-keeps-input',async({page,posts,setMode})=>{
   await page.getByText(labels.enroll,{exact:true}).click();await identity(page);setMode('reject');await page.locator('#r_submit').click();await page.getByText('격리 데모 거절',{exact:true}).waitFor();assert.equal(await page.locator('#r_name').inputValue(),'가상 접근성점검');assert.equal(await page.locator('#r_submit').isEnabled(),true);setMode('success');await page.locator('#r_submit').click();await page.locator('#r_msg.ok').waitFor();assert.equal(posts.length,2);assert.equal(posts[0].requestId,posts[1].requestId);
  });
  await scenario(engine,browser,'uncertain-request-explicit-retry',async({page,posts,setMode})=>{
   await page.getByText(labels.enroll,{exact:true}).click();await identity(page);setMode('html');await page.locator('#r_submit').click();await page.locator('#r_retry').waitFor();assert.equal(await page.locator('#r_submit').isEnabled(),false);assert.equal(posts.length,1);assert.equal(await page.locator('#r_name').inputValue(),'가상 접근성점검');setMode('success');await page.locator('#r_retry').click();await page.locator('#r_submit').click();await page.locator('#r_msg.ok').waitFor();assert.equal(posts.length,2);assert.equal(posts[0].requestId,posts[1].requestId);
  });
  await scenario(engine,browser,'signature-hint-and-preservation',async({page,posts})=>{
   await page.getByText(labels.hold,{exact:true}).click();await identity(page);await page.locator('#x_hold_hold_from').fill('2026-12-01');await page.locator('#x_hold_hold_to').fill('2027-01-01');await page.locator('#r_email').fill('invalid');await page.locator('#r_submit').click();assert.match(await page.locator('#hold_sign_pad').getAttribute('aria-describedby'),/hold_sign_help.*hold_sign_pad_error/);
   const canvas=page.locator('#hold_sign_pad');await canvas.scrollIntoViewIfNeeded();const box=await canvas.boundingBox();await page.mouse.move(box.x+20,box.y+50);await page.mouse.down();await page.mouse.move(box.x+120,box.y+70);await page.mouse.up();const signature=await canvas.evaluate(el=>el.toDataURL());await page.locator('#r_email').fill('still-invalid');assert.equal(await canvas.getAttribute('aria-describedby'),'hold_sign_help');await page.setViewportSize({width:844,height:390});await page.setViewportSize({width:390,height:844});assert.equal(await canvas.evaluate(el=>el.toDataURL()),signature);await page.locator('#r_email').fill('demo@example.invalid');await page.locator('#r_submit').click();await page.locator('#r_msg.ok').waitFor();assert.ok(JSON.parse(posts[0].details)['hold.sign'].startsWith('data:image/png;base64,'));
  });
 }finally{await browser.close();}}
}
run().then(async()=>{await fs.writeFile(path.join(out,'journeys.json'),JSON.stringify({results,physicalDeviceTest:false,realStudentParticipants:0},null,2));console.log(`PASS: ${results.length} browser journeys; provider network writes 0`);}).catch(async error=>{await fs.writeFile(path.join(out,'journeys.json'),JSON.stringify({results,error:error.message},null,2));console.error(error);process.exitCode=1;});
