// 2026-12-13: "Gist 불러오기" failed four times in a new browser (token rejected, then no December file in the Gist)
// and the screen only flashed an error. Topics live in the server backup, so the screen must point there
// (not logged in) or read it right away (logged in).
import {createRequire} from "node:module";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname,join,normalize} from "node:path";
import {homedir} from "node:os";
import {fileURLToPath} from "node:url";

let playwright;
try{playwright=createRequire(import.meta.url)("playwright")}catch{playwright=createRequire(join(homedir(),".cache","codex-runtimes","codex-primary-runtime","dependencies","node","node_modules","playwright","index.js"))("playwright")}
const root=fileURLToPath(new URL(".",import.meta.url)),mime={".html":"text/html; charset=utf-8",".css":"text/css",".js":"text/javascript",".json":"application/json"};
const server=createServer(async(req,res)=>{try{const pathname=new URL(req.url,"http://localhost").pathname,path=normalize(join(root,pathname==="/"?"index.html":pathname.slice(1)));if(!path.startsWith(normalize(root)))throw new Error("invalid path");res.setHeader("Content-Type",mime[extname(path)]||"application/octet-stream");res.end(await readFile(path))}catch{res.statusCode=404;res.end("Not found")}});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin=`http://127.0.0.1:${server.address().port}`,fixture=JSON.parse(await readFile(join(root,"fixtures","member-topic.json"),"utf8"));
const draft=(date,updatedAt)=>({...fixture,id:`gist-fallback-qa-${date}`,date,updatedAt,quality:{status:"draft",score:0,issues:[]},operatorStatus:{generationStatus:"complete",reviewStatus:"draft",printStatus:"unchecked"}});
const check=(name,pass,detail="")=>{if(!pass)throw new Error(`${name}: ${detail}`)};
const browser=await playwright.chromium.launch({headless:true});
const gistErrors={missing:{status:404,type:"gist_file_missing",message:"thebox-talkflow-2026-12.json 파일이 없습니다."},token:{status:403,type:"gist_fetch_failed",message:"Gist 토큰 권한을 확인해 주세요."}};
async function open({authenticated}){
  const page=await browser.newPage({viewport:{width:1280,height:900}}),state={serverTopics:[draft("2026-11-20","2026-11-02T01:00:00.000Z")],gets:0,gist:"missing",errors:[]};
  await page.route("https://fonts.googleapis.com/**",route=>route.fulfill({status:200,contentType:"text/css",body:""}));
  await page.route("**/api/talkflow/status/",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({configured:true,authenticated,model:"Claude Sonnet 4.6"})}));
  await page.route("**/api/talkflow/published-topics**",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify(route.request().method()==="GET"?{views:{}}:{deleted:true,legacy:true})}));
  await page.route("**/api/talkflow/models/",route=>route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({data:[{id:"claude-sonnet-4-6",display_name:"Claude Sonnet 4.6",created_at:"2026-01-01T00:00:00Z"}]})}));
  await page.route("**/api/talkflow/admin-topics/",route=>{
    if(!authenticated){route.fulfill({status:401,contentType:"application/json",body:JSON.stringify({error:{type:"login_required"}})});return}
    if(route.request().method()==="GET"){state.gets++;route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({topics:state.serverTopics.map(topic=>({date:topic.date,topic,updatedAt:topic.updatedAt}))})});return}
    const body=route.request().postDataJSON();route.fulfill({status:200,contentType:"application/json",body:JSON.stringify({saved:body.upserts?.length||0,deleted:body.deletes?.length||0})});
  });
  await page.route("**/api/talkflow/login/",route=>{const failure=gistErrors[state.gist];route.fulfill({status:failure.status,contentType:"application/json",body:JSON.stringify({error:{type:failure.type,message:failure.message}})})});
  page.on("pageerror",error=>state.errors.push(error.message));
  await page.goto(`${origin}/?section=settings&panel=gist`,{waitUntil:"networkidle"});
  return{page,state};
}
async function pull(page){
  await page.locator("#gist-token").fill("github_pat_newdesktop");await page.locator("#gist-id").fill("abcde1");
  await page.getByRole("button",{name:"Gist 불러오기"}).click();
}
const help=page=>page.locator("#gist-pull-help");
const helpShows=(page,text)=>page.waitForFunction(value=>{const el=document.querySelector("#gist-pull-help");return el&&!el.hidden&&getComputedStyle(el).display!=="none"&&el.textContent.includes(value)},text,{timeout:8000});
const stored=page=>page.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem("tb_talkflow_v1")||"{}")).sort());
try{
  // 1. Not logged in: the guidance to log in stays on screen after the toast is gone.
  {
    const {page,state}=await open({authenticated:false});
    for(const kind of ["token","missing"]){
      state.gist=kind;await pull(page);
      await helpShows(page,gistErrors[kind].message);
      const text=await help(page).textContent();
      check(`logged-out ${kind}: reason shown`,text.includes(gistErrors[kind].message),text);
      check(`logged-out ${kind}: points to the admin login`,/관리자 로그인/.test(text)&&/서버 백업/.test(text),text);
    }
    await page.waitForTimeout(4000);
    check("guidance stays after the toast disappears",await page.evaluate(()=>getComputedStyle(document.querySelector("#gist-pull-help")).display!=="none"));
    check("logged-out: no page errors",state.errors.length===0,state.errors.join(" | "));
    await page.close();
  }
  // 2. Logged in: a missing Gist file reads the server backup again instead of stopping.
  {
    const {page,state}=await open({authenticated:true});
    await page.waitForFunction(()=>Boolean(JSON.parse(localStorage.getItem("tb_talkflow_v1")||"{}")["2026-11-20"]),null,{timeout:8000});
    const getsAfterLogin=state.gets;
    state.gist="token";await pull(page);
    await page.waitForFunction(()=>document.querySelector("#notice")?.textContent.includes("Gist 토큰 권한"),null,{timeout:5000});
    check("token failure does not read the backup",state.gets===getsAfterLogin,String(state.gets));
    check("token failure when logged in shows no login guidance",await page.evaluate(()=>document.querySelector("#gist-pull-help").hidden));
    state.serverTopics.push(draft("2026-11-22","2026-11-03T01:00:00.000Z"));
    state.gist="missing";await pull(page);
    await page.waitForFunction(()=>Boolean(JSON.parse(localStorage.getItem("tb_talkflow_v1")||"{}")["2026-11-22"]),null,{timeout:8000});
    check("missing Gist file reads the server backup",state.gets===getsAfterLogin+1,String(state.gets));
    await helpShows(page,"서버 백업에서 1개 토픽을 불러왔습니다");
    check("says how many topics came from the backup",(await help(page).textContent()).includes("서버 백업에서 1개 토픽을 불러왔습니다"),await help(page).textContent());
    check("both topics kept",JSON.stringify(await stored(page))===JSON.stringify(["2026-11-20","2026-11-22"]),JSON.stringify(await stored(page)));
    await pull(page);
    await helpShows(page,"이미 서버 백업과 같습니다");
    check("logged-in: no page errors",state.errors.length===0,state.errors.join(" | "));
    await page.close();
  }
  console.log("PASS gist-pull-fallback-browser-qa: failed Gist pull points to the admin login or reads the server backup");
}finally{await browser.close();server.close()}
