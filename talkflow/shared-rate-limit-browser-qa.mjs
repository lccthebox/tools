import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {join,extname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url);
let pw;try{pw=require('playwright')}catch{pw=require(join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))}
const root=fileURLToPath(new URL('.',import.meta.url)),evidence=resolve(root,'../tmp/shared-limiter-ui');
await mkdir(evidence,{recursive:true});
const server=createServer(async(req,res)=>{try{const name=new URL(req.url,'http://localhost').pathname;const path=resolve(root,name==='/'?'index.html':'.'+name);if(!path.startsWith(root))throw Error('path');res.setHeader('content-type',({'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css'})[extname(path)]||'application/octet-stream');res.end(await readFile(path))}catch{res.statusCode=404;res.end('Not found')}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`,browser=await pw.chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const draftOnly=process.argv.includes('--draft-only');
const loginOnly=process.argv.includes('--login-only');
let unavailable=true,messages=0,unexpected=0;const errors=[];
try{
 const page=await browser.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),path=url.pathname;
  const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
  if(path.startsWith('/api/')){
   if(path==='/api/talkflow/status/')return json({configured:true,authenticated:!loginOnly,model:'claude-sonnet-4-6'});
   if(loginOnly&&path.replace(/\/$/,'')==='/api/talkflow/login'){messages++;return json({error:{type:'rate_limit_unavailable',message:'요청 확인이 잠시 중단됐습니다. 잠시 후 다시 시도해 주세요.'}},503)}
   if(path==='/api/talkflow/models/')return json({data:[{id:'claude-sonnet-4-6',display_name:'Claude Sonnet 4.6'}]});
   if(path==='/api/talkflow/messages/'){messages++;return unavailable?json({error:{type:'rate_limit_unavailable',message:'요청 확인이 잠시 중단됐습니다. 로그인은 유지됩니다.'}},503):json({content:[{type:'text',text:'OK'}]})}
   if(path==='/api/talkflow/admin-topics/')return json({topics:[]});
   if(draftOnly&&path.replace(/\/$/,'')==='/api/talkflow/article-source')return json({article:{publisher:'BBC News · Technology',category:'TECH & DIGITAL',title:'Libraries test a simpler digital borrowing service',url:'https://www.bbc.co.uk/news/technology-library-service',excerpt:'Libraries are testing a digital borrowing service designed to make everyday reading easier.',publishedAt:'2026-12-01T08:00:00.000Z'}});
   if(path==='/api/talkflow/published-topics/'||path==='/api/talkflow/published-topics')return json({views:{}});
   unexpected++;console.error('Unexpected synthetic API path:',path);return route.abort();
  }
  if(url.origin!==origin)return route.fulfill({status:200,body:''});
  return route.continue();
 });
 if(loginOnly){
  await page.goto(origin);await page.locator('#settings-button').click();
  await page.locator('#admin-password').fill('synthetic-not-a-real-password');
  await page.locator('#admin-login').evaluate(e=>e.click());
  await page.waitForFunction(()=>document.querySelector('#admin-login')?.disabled===false);
  const status=await page.locator('#ai-connection-status').textContent();
  assert.match(status,/다시 로그인/);assert.doesNotMatch(status,/로그인은 유지/);
  assert.equal(await page.locator('#admin-login-form').isVisible(),true);
  assert.equal(await page.locator('#admin-login').isEnabled(),true);
  assert.equal(messages,1,'login is not automatically retried');
  assert.deepEqual(errors,[]);assert.equal(unexpected,0);
  await writeFile(join(evidence,'login-result.json'),JSON.stringify({result:'PASS',checks:['login 503 asks to retry login','no false logged-in claim','login form retained','button reenabled','one login request','pageerror zero','unexpected API zero'],operatingWrites:0},null,2));
  console.log('shared-rate-limit-browser-qa login-only: PASS');
 }else if(draftOnly){
  await page.goto(`${origin}/?section=topics&view=tasks&month=2026-12`);
  const fixture=JSON.parse(await readFile(join(root,'fixtures/member-topic.json'),'utf8'));
  await page.evaluate(topic=>{localStorage.setItem('tb_talkflow_v1',JSON.stringify({[topic.date]:topic}));localStorage.setItem('tb_talkflow_settings_v1',JSON.stringify({operatingWeekdays:[],additionalDates:['2026-12-03'],excludedDates:[]}))},fixture);
  await page.goto(`${origin}/?section=topics&view=tasks&month=2026-12`,{waitUntil:'networkidle'});
  const baseline=await page.evaluate(date=>TalkFlow.getTopics()[date],fixture.date);
  const trigger=page.locator('[data-auto-date],[data-custom-date]').first();
  await trigger.click();const date=await page.locator('#custom-date').inputValue();
  await page.locator('#custom-topic-form button[value="auto"]').click();
  await page.waitForFunction(date=>JSON.parse(localStorage.getItem('tb_talkflow_v1')||'{}')[date]?.operatorStatus?.generationStatus==='failed',date);
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('tb_talkflow_v1')||'{}'));
  assert.deepEqual(saved[fixture.date],baseline,'unrelated loaded topic preserved');
  assert.equal(saved[date].generationFailure.error.type,'rate_limit_unavailable');
  assert.ok(saved[date].generationFailure.plan,'approved plan survives 503');
  assert.equal(messages,1,'no automatic content retry');
  await page.locator('#settings-button').click();
  assert.equal(await page.locator('#admin-login-form').isVisible(),false);
  await page.reload();
  const persisted=await page.evaluate(date=>JSON.parse(localStorage.getItem('tb_talkflow_v1')||'{}')[date],date);
  assert.deepEqual(persisted,saved[date],'failed draft and plan survive reload');
  assert.deepEqual(errors,[]);assert.equal(unexpected,0);
  await writeFile(join(evidence,'draft-result.json'),JSON.stringify({result:'PASS',checks:['503 stored as failed draft','approved plan retained','unrelated topic unchanged','one content attempt','login retained','reload retains draft'],operatingWrites:0},null,2));
  console.log('shared-rate-limit-browser-qa draft-only: PASS');
 }else{
 await page.goto(origin);await page.locator('#settings-button').click();
 await page.waitForFunction(()=>document.querySelector('#admin-login-form')?.hidden===true);
 await page.evaluate(()=>localStorage.setItem('limiter-unrelated-draft','preserve-me'));
 await page.locator('#test-ai-connection').evaluate(e=>e.click());
 await page.waitForFunction(()=>document.querySelector('#test-ai-connection')?.disabled===false);
 assert.match(await page.locator('#ai-connection-status').textContent(),/로그인은 유지/);
 assert.equal(await page.locator('#api-key-guidance').isVisible(),false);
 assert.equal(await page.locator('#admin-login-form').isVisible(),false);
 assert.equal(messages,1,'no automatic retries');
 for(const width of [375,1440]){await page.setViewportSize({width,height:900});assert.equal(await page.locator('#settings-dialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);await page.screenshot({path:join(evidence,`unavailable-${width}.png`)})}
 unavailable=false;await page.locator('#test-ai-connection').evaluate(e=>e.click());
 await page.waitForFunction(()=>document.querySelector('#ai-connection-status')?.textContent.includes('AI 연결 정상'));
 assert.equal(messages,2);assert.equal(await page.evaluate(()=>localStorage.getItem('limiter-unrelated-draft')),'preserve-me');
 assert.deepEqual(errors,[]);assert.equal(unexpected,0);
 await writeFile(join(evidence,'result.json'),JSON.stringify({result:'PASS',checks:['503 preserves login UI','no irrelevant key guidance','one request without retry','375/1440 no overflow','manual retry succeeds','unrelated local storage preserved','pageerror zero','unexpected API zero'],operatingWrites:0},null,2));
 console.log('shared-rate-limit-browser-qa: PASS');
 }
}finally{await browser.close();await new Promise(r=>server.close(r))}
