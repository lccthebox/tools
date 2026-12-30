// Explicit postdeploy smoke only. Never part of the default QA runner.
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {homedir} from 'node:os';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
const origin='https://thebox-talkflow.vercel.app';
const expectedSha=process.argv[2];assert.match(expectedSha||'',/^[0-9a-f]{40}$/);
const deployment=JSON.parse(await readFile(join(root,'tmp/csp-production-verified.json'),'utf8'));
assert.equal(deployment.sha,expectedSha);assert.equal(deployment.projectId,'prj_4ny5VhlbGHih68ErkycPyAAjziI8');assert.equal(deployment.ownerId,'team_M86Rz5cpbQgSRdVL2Mljs3GP');assert.equal(deployment.target,'production');assert.equal(deployment.state,'READY');assert.ok(deployment.aliases.includes('thebox-talkflow.vercel.app'));
const config=JSON.parse(await readFile(join(root,'vercel.json'),'utf8'));
const policy=config.headers.find(row=>row.source==='/talkflow/(.*)').headers.find(row=>row.key==='Content-Security-Policy').value;
const evidence=join(root,'.omo/evidence/talkflow-csp-postdeploy');await mkdir(evidence,{recursive:true});
const hash=value=>createHash('sha256').update(value).digest('hex');
const files=['talkflow/app.js','talkflow/index.html','talkflow/member.html','talkflow/styles.css'];
const verified=[];
for(const path of files){
  const response=await fetch(`${origin}/${path}`,{redirect:'follow'});assert.equal(response.status,200);
  const content=Buffer.from(await response.arrayBuffer());
  const expected=execFileSync('git',['show',`HEAD:${path}`],{cwd:root});
  assert.equal(hash(content),hash(expected),`deployed source mismatch: ${path}`);
  verified.push({path,sha256:hash(content)});
}
const entries=[];
for(const path of ['/talkflow/','/talkflow/member/']){
  const response=await fetch(origin+path);assert.equal(response.status,200);
  assert.equal(response.headers.get('content-security-policy'),policy);
  assert.equal(response.headers.get('content-security-policy-report-only'),null);
  entries.push({path,status:response.status,policyMatches:true});
}
let playwright;try{playwright=createRequire(import.meta.url)('playwright')}catch{playwright=createRequire(join(homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.js'))('playwright')}
const chrome='C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser=await playwright.chromium.launch({headless:true,...(existsSync(chrome)?{executablePath:chrome}:{})});
const blocked=[],errors=[],violations=[],mockedApi=[],fontRequests=[];
const fixture=JSON.parse(await readFile(join(root,'talkflow/artifacts/csp-20261229/viewer-baseline.json'),'utf8'));
try{
  const context=await browser.newContext({viewport:{width:375,height:812}});
  context.setDefaultTimeout(10000);
  await context.addInitScript(()=>{document.addEventListener('securitypolicyviolation',event=>console.error('CSP_SMOKE:'+event.effectiveDirective));try{localStorage.setItem('tb_talkflow_published_reset_v43','topic-v4.3')}catch{}});
  await context.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin===origin&&url.pathname==='/favicon.ico'){await route.fulfill({status:204,body:''});return}
    if(url.origin===origin&&url.pathname.startsWith('/api/')){
      mockedApi.push({path:url.pathname,method:request.method()});
      if(request.method()!=='GET'){blocked.push('unexpected write '+url.pathname);await route.abort();return}
      const payload=url.pathname.includes('board-topic')?{topic:fixture.printTopic}:url.pathname.includes('status')?{configured:false,authenticated:false}:{topics:[],progress:[],views:{},backups:[]};
      await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(payload)});return;
    }
    if(url.origin===origin&&url.pathname.startsWith('/talkflow/')){await route.continue();return}
    if(['fonts.googleapis.com','fonts.gstatic.com'].includes(url.hostname)&&request.method()==='GET'){fontRequests.push(url.hostname);await route.continue();return}
    if(url.protocol==='blob:'){await route.continue();return}
    blocked.push(request.method()+' '+url.origin);await route.abort();
  });
  context.on('page',page=>{
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error'){if(message.text().startsWith('CSP_SMOKE:'))violations.push(message.text());else errors.push(message.text())}});
  });
  const page=await context.newPage();await page.goto(origin+'/talkflow/',{waitUntil:'domcontentloaded'});
  await page.waitForSelector('.app-shell');await page.locator('#settings-button').click();await page.waitForSelector('#settings-dialog[open]');
  await page.evaluate(()=>document.fonts.ready);
  await page.locator('#settings-dialog button[value="cancel"]').click();
  const popupPromise=context.waitForEvent('page');
  await page.evaluate(data=>{const html=TalkFlow.viewerHtml(data);window.open(URL.createObjectURL(new Blob([html],{type:'text/html'})),'_blank','noopener')},fixture.fixtures.legacy.input);
  const popup=await popupPromise;await popup.waitForLoadState('domcontentloaded');
  await popup.setViewportSize({width:375,height:812});await popup.waitForSelector('#main .flow-card');
  assert.equal(await popup.locator('script').count(),0);assert.equal(await popup.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await popup.screenshot({path:join(evidence,'deployed-viewer-375.png'),fullPage:true});
  const print=await context.newPage();await print.setViewportSize({width:1280,height:900});
  await print.goto(origin+'/talkflow/?section=print&date=2026-10-01&published=1&copies=1',{waitUntil:'domcontentloaded'});
  await print.waitForSelector('.topic-v4-handout');assert.equal(await print.locator('.a4-page').count(),2);
  const pdf=await print.pdf({path:join(evidence,'deployed-print.pdf'),format:'A4',printBackground:true,preferCSSPageSize:true});
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)||[]).length,2);
  const member=await context.newPage();await member.goto(origin+'/talkflow/member/',{waitUntil:'domcontentloaded'});await member.waitForSelector('#member-login-form');
  await member.evaluate(()=>document.fonts.ready);
  assert.ok(fontRequests.includes('fonts.gstatic.com'),'real allowed font host must be exercised');
  assert.deepEqual(errors,[]);assert.deepEqual(violations,[]);assert.deepEqual(blocked,[]);
  const result={result:'PASS',expectedDeploymentCommit:expectedSha,deploymentId:deployment.id,metadataFile:'tmp/csp-production-verified.json',sourceComparisonCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),staticFiles:verified,entries,deployedViewer:'375px static Blob, no scripts or overflow',deployedPrintPages:2,memberEntry:true,fontHosts:[...new Set(fontRequests)],realApiRequests:0,realWrites:0,realLoginOrGeneration:0,syntheticApi:mockedApi,errors,violations,blocked,recordedAt:new Date().toISOString()};
  await writeFile(join(evidence,'result.json'),JSON.stringify(result,null,2)+'\n');console.log('PASS deployed TalkFlow CSP: source/header match, mobile viewer and two-page print, actual API/writes 0');
}finally{await browser.close()}
