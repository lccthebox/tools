import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import vm from 'node:vm';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const config=JSON.parse(await readFile(join(root,'vercel.json'),'utf8'));
const headers=config.headers.find(item=>item.source==='/talkflow/(.*)').headers;
const policy=headers.find(item=>item.key.toLowerCase()==='content-security-policy')?.value||'';
const directives=Object.fromEntries(policy.split(';').map(value=>value.trim().split(/\s+/)).filter(parts=>parts[0]).map(([key,...values])=>[key,values]));
assert.deepEqual(directives['script-src'],["'self'"],'scripts must be enforced as same-origin, without inline/eval/any-https');
assert.deepEqual(directives['script-src-attr'],["'none'"]);
assert.deepEqual(directives['connect-src'],["'self'",'https://api.github.com']);
assert.deepEqual(directives['object-src'],["'none'"]);
assert.deepEqual(directives['frame-ancestors'],["'none'"]);
assert.deepEqual(directives['frame-src'],["'none'"]);
assert.deepEqual(directives['worker-src'],["'none'"]);
assert.deepEqual(directives['form-action'],["'self'"]);
assert.deepEqual(directives['base-uri'],["'self'"]);
assert.ok(directives['style-src']?.includes("'unsafe-inline'"),'existing print and viewer styles remain supported');
assert.ok(!headers.some(item=>item.key.toLowerCase()==='content-security-policy-report-only'));

const baseline=JSON.parse(await readFile(join(root,'talkflow/artifacts/csp-20261229/viewer-baseline.json'),'utf8'));
const flow=JSON.parse(await readFile(join(root,'talkflow/artifacts/csp-20261229/flow-fixtures.json'),'utf8'));
const inventory=JSON.parse(await readFile(join(root,'talkflow/artifacts/csp-20261229/client-inventory.json'),'utf8'));
assert.equal(inventory.files.length,11);assert.equal(inventory.dynamicCodeHits,0);assert.equal(inventory.dynamicScriptHits,0);assert.equal(inventory.inlineAttributeHits,0);
const source=await readFile(join(root,'talkflow/app.js'),'utf8');
const start=source.indexOf('  function viewerHtml(data){'),end=source.indexOf('  function download(',start);
assert.ok(start>=0&&end>start);
const viewer=vm.runInNewContext(`(${source.slice(start,end).trim()})`,{}, {timeout:1000});
const rendered=Object.fromEntries(Object.entries(baseline.fixtures).map(([name,fixture])=>[name,viewer(fixture.input)]));
for(const html of Object.values(rendered)){
  assert.doesNotMatch(html,/<script\b/i,'public viewer must not require any script');
  assert.doesNotMatch(html,/<[^>]+\son\w+\s*=/i,'public viewer has no inline event attributes');
  assert.match(html,/<main id="main">[\s\S]+<\/main>/);
}
const mixed={...baseline.fixtures.legacy.input,'2027-01-06':{...flow.fixture,date:'2027-01-06'},'2027-01-07':{title:{en:'Malformed synthetic topic'}}};
assert.match(viewer(mixed),/TODAY’S STORY/);assert.match(viewer(mixed),/viewer-format-note/);assert.match(viewer(mixed),/What helps you decide/);
let mixedGist;
const gistStart=source.indexOf('  async function gistPush(){'),gistEnd=source.indexOf('  async function parseGistTopicFile(',gistStart);
const gistFn=vm.runInNewContext(`(${source.slice(gistStart,gistEnd).trim()})`,{gistCredentialsFromForm:()=>({gistToken:'synthetic-only',gistId:''}),topics:mixed,monthPrefix:()=>'2027-01',monthFile:kind=>kind==='viewer'?'synthetic_viewer.html':'synthetic.json',loadRecord:()=>({}),KEYS:{articleHistory:'a',pageOneHistory:'b'},viewerHtml:viewer,approvedMonth:()=>mixed,timedFetch:async(_url,init)=>{mixedGist=JSON.parse(init.body);return{ok:true,json:async()=>({id:'synthetic',owner:{login:'synthetic'}})}},settings:{},saveSettings:()=>{},notify:()=>{},navigator:{clipboard:{writeText:async()=>{}}}},{timeout:1000});
await gistFn();assert.deepEqual(Object.keys(JSON.parse(mixedGist.files['synthetic.json'].content).topics),Object.keys(mixed));assert.match(mixedGist.files['synthetic_viewer.html'].content,/viewer-format-note/);

let playwright;
try{playwright=createRequire(import.meta.url)('playwright')}catch{playwright=createRequire(join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.js'))('playwright')}
const evidence=join(root,'.omo/evidence/talkflow-csp');
await mkdir(evidence,{recursive:true});
const resumeUI=process.argv.includes('--resume-ui');
const selected=new Set((process.argv.find(arg=>arg.startsWith('--groups='))?.slice(9)||'ui,negative,viewer,member,print').split(','));
const checks=['enforced-policy-contract','script-free-static-viewers','all-client-script-inventory','mixed-and-malformed-viewer-isolation','mixed-gist-json-and-viewer-preserved'],unexpected=[],pageErrors=[],consoleErrors=[],mockCalls=[],gistPayloads=[];
let authenticated=resumeUI,storedTopics={};
let revision=1;
const memberProgress={};
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};
const json=(res,value)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(value))};
const server=createServer(async(req,res)=>{
  for(const item of headers)res.setHeader(item.key,item.value);
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/favicon.ico'){res.statusCode=204;res.end();return}
  if(url.pathname==='/talkflow/__csp-eval-probe.js'){
    res.setHeader('content-type','application/javascript');
    res.end('window.cspEvalDenied=false;try{eval("window.cspEvalRan=true")}catch{window.cspEvalDenied=true}');return;
  }
  if(url.pathname.startsWith('/api/talkflow/')){
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const input=chunks.length?JSON.parse(Buffer.concat(chunks).toString()):{};
    mockCalls.push({method:req.method,path:url.pathname,tool:input.tools?.[0]?.name||''});
    const allowedMockWrites=['/api/talkflow/login/','/api/talkflow/member-login','/api/talkflow/member-progress','/api/talkflow/messages/','/api/talkflow/admin-topics/','/api/talkflow/published-topics'];
    if(req.method!=='GET'&&!allowedMockWrites.includes(url.pathname)){unexpected.push('unexpected local API write '+url.pathname);res.statusCode=405;json(res,{error:{type:'test_write_forbidden'}});return}
    if(url.pathname.includes('/status'))json(res,{configured:true,authenticated,model:'claude-sonnet-4-6'});
    else if(url.pathname==='/api/talkflow/login/'){
      if(input.operation==='gist_file')json(res,{content:JSON.stringify({topics:storedTopics})});
      else{authenticated=true;json(res,{authenticated:true,configured:true})}
    }
    else if(url.pathname.includes('/messages')){
      const tool=input.tools?.[0]?.name,prompt=JSON.parse(input.messages?.[0]?.content||'{}');
      if(tool==='submit_topic_v43_review_check')json(res,{content:[{type:'text',text:JSON.stringify({checks:(prompt.items||[]).map(item=>({id:item.id,reason:'real',real:true}))})}]});
      else if(tool==='submit_topic_v43_review')json(res,{content:[{type:'text',text:'{"issues":[]}'}]});
      else{
        const star=prompt.approvedPlan?.star||flow.fixture.page1.story.star;
        const answer=tool==='submit_topic_v43_plan'?flow.plan:JSON.parse(JSON.stringify(flow.content).replaceAll(flow.fixture.page1.story.star,star).replace(/\bYuna\b(?! Kim)/g,star));
        if(tool==='submit_topic_v43_content'&&prompt.approvedPlan?.titleEn)answer.quickVoteQuestion=`What would you do in "${prompt.approvedPlan.titleEn}"?`;
        json(res,{stop_reason:'end_turn',content:[{type:'tool_use',name:tool,input:answer}]});
      }
    }
    else if(url.pathname.includes('/article-source'))json(res,{article:flow.source});
    else if(url.pathname.includes('/admin-topics')){
      if(req.method==='PUT'){for(const item of input.upserts||[])storedTopics[item.date]=item.topic;for(const date of input.deletes||[])delete storedTopics[date];revision++}
      json(res,{topics:Object.entries(storedTopics).map(([date,topic])=>({date,topic})),revision:String(revision),backups:[]});
    }
    else if(url.pathname.includes('/member-login'))json(res,{token:'synthetic-member-session'});
    else if(url.pathname.includes('/member-topics'))json(res,{topics:[flow.fixture]});
    else if(url.pathname.includes('/member-progress')){
      if(req.method==='POST'&&input.action!=='view')memberProgress[input.date]={date:input.date,reflection:input.reflection,completedAt:'2026-12-30T00:00:00Z'};
      json(res,req.method==='GET'?{progress:Object.values(memberProgress)}:{progress:memberProgress[input.date]||{date:input.date,counted:true}});
    }
    else if(url.pathname.includes('/board-topic'))json(res,{topic:baseline.printTopic});
    else if(url.pathname.includes('/models'))json(res,{data:[{id:'claude-sonnet-4-6',display_name:'Claude Sonnet 4.6'}]});
    else json(res,{topics:{},views:{},backups:[],revision:'synthetic-csp-revision'});
    return;
  }
  try{
    const path=resolve(root,'.'+decodeURIComponent(url.pathname.endsWith('/')?url.pathname+'index.html':url.pathname));
    if(!path.startsWith(root+sep))throw new Error('outside fixture root');
    res.setHeader('content-type',mime[extname(path)]||'application/octet-stream');
    res.end(await readFile(path));
  }catch{res.statusCode=404;res.end('not found')}
});
await new Promise(resolveListen=>server.listen(0,'127.0.0.1',resolveListen));
const base=`http://127.0.0.1:${server.address().port}`;
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser=await playwright.chromium.launch({headless:true,...(existsSync(chrome)?{executablePath:chrome}:{})});
let context;
try{
  context=await browser.newContext({viewport:{width:1280,height:900}});
  context.setDefaultTimeout(10000);
  context.setDefaultNavigationTimeout(30000);
  await context.addInitScript(()=>{try{localStorage.setItem('tb_talkflow_published_reset_v43','topic-v4.3')}catch{}window.cspViolations=[];document.addEventListener('securitypolicyviolation',event=>window.cspViolations.push({directive:event.effectiveDirective,blocked:event.blockedURI}))});
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.protocol==='file:'&&fileURLToPath(url).startsWith(evidence+sep)){await route.continue();return}
    if(url.origin===base){await route.continue();return}
    if(url.hostname==='fonts.googleapis.com'){mockCalls.push({method:request.method(),path:'mock:google-font-styles'});await route.fulfill({status:200,contentType:'text/css',body:'/* isolated font mock */'});return}
    if(url.hostname==='api.github.com'){mockCalls.push({method:request.method(),path:'mock:github'});gistPayloads.push(request.postDataJSON());await route.fulfill({status:200,contentType:'application/json',body:'{"id":"synthetic-gist","owner":{"login":"synthetic-owner"},"ok":true}'});return}
    unexpected.push(`${request.method()} ${url.origin}`);await route.abort();
  });
  context.on('page',page=>{
    page.on('pageerror',error=>pageErrors.push(error.message));
    page.on('console',message=>{if(message.type()==='error'&&!/Content Security Policy|violates.*policy|Refused to|unsafe-eval|EvalError/i.test(message.text()))consoleErrors.push(message.text())});
  });
  const page=await context.newPage();
  const response=await page.goto(`${base}/talkflow/`,{waitUntil:'networkidle'});
  assert.equal(response.headers()['content-security-policy'],policy);
  await page.waitForSelector('.app-shell');
  if(selected.has('ui')){
  assert.equal(await page.locator('#settings-dialog').isVisible(),false);
  await page.locator('#settings-button').click();
  await page.waitForSelector('#settings-dialog[open]');
  if(!resumeUI){
    await page.locator('#admin-password').fill('synthetic-admin-password');
    await page.locator('#admin-login').click();
    await page.waitForFunction(()=>document.querySelector('#admin-login-form').hidden);
    checks.push('admin-login-mocked-under-csp');
  }
  await page.locator('#settings-dialog button[value="cancel"]').click();
  checks.push('self-scripts-and-existing-function-event-handlers');
  assert.ok(mockCalls.some(call=>call.path==='mock:google-font-styles'));
  assert.ok(await page.locator('.app-shell').evaluate(el=>getComputedStyle(el).display!=='none'));
  checks.push('permitted-font-css-and-existing-styles');

  assert.equal(await page.evaluate(async()=>(await fetch('/api/talkflow/status/')).ok),true);checks.push('same-origin-api-allowed');

  const generated=resumeUI?JSON.parse(await readFile(join(evidence,'generated-synthetic-topic.json'),'utf8')):await page.evaluate(async articleSource=>TalkFlow.generateForTest({date:'2027-01-11',generationMode:'auto',topicHint:'',conversationDirection:'auto',source:'',articleSource,avoid:'',repairSection:'',page1Template:'A',page1Category:'WORK & CAREER',articleCategory:'TECH & DIGITAL'}),flow.source);
  assert.equal(generated.topicVersion,'topic-v4.3');
  if(!resumeUI){assert.ok(mockCalls.some(call=>call.tool==='submit_topic_v43_content'));await writeFile(join(evidence,'generated-synthetic-topic.json'),JSON.stringify(generated,null,2)+'\n');console.log('PASS CSP synthetic generation transport')}
  Object.assign(generated,{generatedConversation:true,generationEngine:'v4-topic-v43',operatorStatus:{generationStatus:'complete',reviewStatus:'review',printStatus:'unchecked'},quality:{status:'review',score:100,issues:[]}});
  storedTopics[generated.date]=generated;
  await page.evaluate(topic=>localStorage.setItem('tb_talkflow_v1',JSON.stringify({[topic.date]:topic})),generated);
  await page.goto(`${base}/talkflow/?section=topics&view=month&month=2027-01&date=2027-01-11&tab=review`,{waitUntil:'domcontentloaded'});
  await page.locator('.date-drawer [data-open="2027-01-11:admin"]').first().click();
  await page.waitForSelector('.v43-editor');
  await page.locator('.v43-direct-edit summary').click();
  const edit='A synthetic question saved under the enforced policy?';
  await page.locator('[data-v43-path="page1.easyTalk.0"]').fill(edit);
  await page.locator('[data-v43-save]').click();
  await page.waitForFunction(value=>TalkFlow.getTopics()['2027-01-11']?.page1?.easyTalk?.[0]===value,edit);
  const approve=page.locator('[data-action="approve-save"]');
  await approve.click();
  await page.waitForFunction(()=>TalkFlow.getTopics()['2027-01-11']?.quality?.status==='approved');
  assert.equal((await page.evaluate(()=>window.cspViolations)).length,0);
  checks.push(resumeUI?'prior-synthetic-generator-proof-reused':'real-generator-synthetic-transport-under-csp','direct-edit-under-csp','approval-under-csp');
  await page.locator('#settings-button').click();
  await page.locator('[data-settings-section="gist"]').click();
  await page.locator('#gist-token').fill('synthetic-csp-token');
  await page.locator('#gist-id').fill('synthetic-gist');
  await page.locator('#gist-push').click();
  await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('Gist 저장 및'));
  const payload=gistPayloads.at(-1);assert.ok(payload?.files);
  const jsonFile=Object.entries(payload.files).find(([name])=>name.endsWith('.json'));
  const viewerFile=Object.entries(payload.files).find(([name])=>name.endsWith('.html'));
  assert.ok(jsonFile&&viewerFile);assert.ok(JSON.parse(jsonFile[1].content).topics['2027-01-11']);
  assert.doesNotMatch(viewerFile[1].content,/<script\b/i);
  await page.locator('#gist-pull').click();
  await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('불러왔')||document.querySelector('#notice').textContent.includes('복원'));
  assert.equal((await page.evaluate(()=>window.cspViolations)).length,0);
  checks.push('gist-json-and-static-viewer-files-under-csp','gist-pull-same-origin-under-csp');
  await page.locator('#settings-dialog button[value="cancel"]').click();

  }
  let violations=[];
  if(selected.has('negative')){
  await page.evaluate(()=>{
    const inline=document.createElement('script');inline.textContent='window.cspInlineRan=true';document.body.append(inline);
    const eventButton=document.createElement('button');eventButton.setAttribute('onclick','window.cspAttributeRan=true');document.body.append(eventButton);eventButton.click();eventButton.remove();
    const remote=document.createElement('script');remote.src='https://unapproved.example.invalid/probe.js';document.body.append(remote);
  });
  await page.evaluate(()=>new Promise(resolveProbe=>{const script=document.createElement('script');script.src='/talkflow/__csp-eval-probe.js';script.onload=resolveProbe;script.onerror=()=>resolveProbe();document.body.append(script)}));
  const blockedFetch=await page.evaluate(()=>fetch('https://unapproved.example.invalid/probe').then(()=>false,()=>true));
  await page.waitForFunction(()=>window.cspViolations.some(event=>event.directive==='connect-src')&&window.cspViolations.some(event=>event.directive==='script-src-attr'));
  assert.equal(await page.evaluate(()=>window.cspInlineRan),undefined);
  assert.equal(await page.evaluate(()=>window.cspAttributeRan),undefined);
  assert.equal(await page.evaluate(()=>window.cspEvalRan),undefined);
  assert.equal(await page.evaluate(()=>window.cspEvalDenied),true);
  assert.equal(blockedFetch,true);
  violations=await page.evaluate(()=>window.cspViolations);
  assert.ok(violations.some(event=>event.directive==='script-src-elem'&&event.blocked.startsWith('https://unapproved.example.invalid')));
  checks.push('inline-script-blocked','inline-event-attribute-blocked','eval-blocked','unlisted-script-blocked','unlisted-connect-blocked');

  }
  if(selected.has('viewer'))for(const[name,html]of Object.entries(rendered)){
    const popupPromise=context.waitForEvent('page');
    await page.evaluate(html=>window.open(URL.createObjectURL(new Blob([html],{type:'text/html'})),'_blank','noopener'),html);
    const popup=await popupPromise;await popup.waitForLoadState('domcontentloaded');
    await popup.setViewportSize({width:name==='legacy'?375:1280,height:900});
    await popup.waitForSelector('#main .flow-card');
    const expected=await popup.evaluate(expected=>{const node=document.createElement('div');node.innerHTML=expected;return node.innerHTML},baseline.fixtures[name].expectedMain);
    assert.equal(await popup.locator('#main').innerHTML(),expected);
    assert.equal(await popup.locator('script,[onclick],[onerror],[onload]').count(),0);
    assert.equal(await popup.evaluate(()=>window.cspInjected),undefined);
    assert.equal(await popup.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    await popup.screenshot({path:join(evidence,`viewer-${name}.png`),fullPage:true});
    await popup.emulateMedia({media:'print'});
    assert.ok((await popup.locator('#main').innerText()).length>100);
    const bytes=await popup.pdf({path:join(evidence,`viewer-${name}.pdf`),format:'A4',printBackground:true});
    assert.equal(bytes.subarray(0,4).toString(),'%PDF');
    checks.push(`${name}-blob-viewer-original-dom`,`${name}-script-free-inherited-csp`,`${name}-viewer-print`);
    await writeFile(join(evidence,`viewer-${name}.html`),html);
    const standalone=await context.newPage();
    await standalone.goto(new URL(`file:///${join(evidence,`viewer-${name}.html`).replaceAll('\\','/')}`).href);
    assert.equal(await standalone.locator('#main').innerHTML(),expected);
    assert.equal(await standalone.locator('script').count(),0);
    checks.push(`${name}-downloaded-standalone-html`);await standalone.close();await popup.close();
  }

  if(selected.has('member')){
  const member=await context.newPage();
  await member.goto(`${base}/talkflow/member.html`,{waitUntil:'networkidle'});
  assert.ok((await member.locator('body').innerText()).includes('THEBOX')||(await member.locator('body').innerText()).includes('TheBox'));
  await member.locator('#member-name').fill('합성회원');await member.locator('#member-phone').fill('01000000000');await member.locator('#member-birth').fill('19900101');
  await member.locator('#member-login-form button[type="submit"]').click();
  await member.waitForSelector('#member-topic-view:not([hidden])');
  await member.waitForSelector('.topic-accordions');
  await member.locator('.member-completion textarea').fill('Synthetic reflection under CSP.');
  const savedProgress=member.waitForResponse(response=>response.url().includes('/member-progress')&&response.request().method()==='POST'&&Boolean(response.request().postDataJSON()?.reflection));
  await member.locator('[data-save-progress="thought"]').click();
  await savedProgress;
  assert.ok(memberProgress[flow.fixture.date]?.reflection.includes('Synthetic reflection'));
  assert.equal((await member.evaluate(()=>window.cspViolations)).length,0);
  checks.push('member-entry-under-enforced-policy','member-login-reading-and-progress-under-csp');await member.close();

  }
  let pageCount=null;
  if(selected.has('print')){
  const print=await context.newPage();
  await print.goto(`${base}/talkflow/?section=print&date=2026-10-01&published=1&copies=1`,{waitUntil:'networkidle'});
  await print.waitForSelector('.topic-v4-handout');
  assert.equal(await print.locator('.a4-page').count(),2);
  assert.ok((await print.locator('.topic-v4-handout').innerText()).includes('Published Topic'));
  await print.emulateMedia({media:'print'});
  await print.screenshot({path:join(evidence,'topic-print.png'),fullPage:true});
  const pdf=await print.pdf({path:join(evidence,'topic-print.pdf'),format:'A4',printBackground:true,preferCSSPageSize:true});
  pageCount=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length;
  assert.equal(pageCount,2);assert.equal((await print.evaluate(()=>window.cspViolations)).length,0);
  checks.push('v4-print-two-pages','v4-pdf-two-pages','print-no-csp-violations');
  const poster=await context.newPage();
  await poster.goto(`${base}/talkflow/?section=poster&month=2026-10`,{waitUntil:'domcontentloaded'});
  await poster.waitForFunction(()=>[...document.querySelectorAll('style')].some(node=>node.textContent.includes('364mm 257mm')));
  const posterPdf=await poster.pdf({path:join(evidence,'poster-print.pdf'),printBackground:true,preferCSSPageSize:true});
  const box=posterPdf.toString('latin1').match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
  assert.ok(box&&Number(box[1])>1000&&Number(box[2])>700);
  assert.equal((await poster.evaluate(()=>window.cspViolations)).length,0);
  checks.push('poster-dynamic-print-style-allowed');
  }
  assert.deepEqual(pageErrors,[]);assert.deepEqual(consoleErrors,[]);assert.deepEqual(unexpected,[]);
  checks.push('no-unexpected-network-or-page-errors','isolated-synthetic-api-only');
  const result={result:'PASS',groups:[...selected],checks,policy,browser:browser.version(),fixtures:'synthetic-only',reusedGenerationProof:resumeUI?'tmp/csp-new-policy-run-5.log and generated-synthetic-topic.json':null,existingQaSuitesReexecuted:0,operatingConnections:0,operatingWrites:0,aiCalls:0,externalGistWrites:0,pageErrors,consoleErrors,unexpectedRequests:unexpected,mockCalls,expectedBlockedViolations:violations,pdfPages:pageCount};
  await writeFile(join(evidence,'result-'+[...selected].join('-')+'.json'),JSON.stringify(result,null,2)+'\n');
  console.log(`PASS TalkFlow enforced CSP groups ${[...selected].join(',')}: ${checks.length} assertions; operating requests/writes 0`);
}catch(error){
  const last=context?.pages().at(-1);
  const ui=last?await last.evaluate(()=>({body:document.body.innerText.slice(0,9000),topicKeys:Object.keys(window.TalkFlow?.getTopics()||{}),stored:localStorage.getItem('tb_talkflow_v1'),resets:Object.fromEntries(Object.keys(localStorage).filter(key=>key.includes('reset')).map(key=>[key,localStorage.getItem(key)]))})).catch(()=>null):null;
  if(last)await last.screenshot({path:join(evidence,'last-failure.png'),fullPage:true}).catch(()=>{});
  await writeFile(join(evidence,'last-failure.json'),JSON.stringify({message:error.message,completedChecks:checks,pageErrors,consoleErrors,unexpectedRequests:unexpected,mockCalls,urls:context?.pages().map(page=>page.url()),ui},null,2)+'\n');
  throw error;
}finally{await browser.close();server.closeAllConnections();await new Promise(resolveClose=>server.close(resolveClose))}
