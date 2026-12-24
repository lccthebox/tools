// Opening the admin page used to publish every approved topic of the month again (about 30 PUTs on 2026-12-22).
// It must send only topics that differ from the stored member copy, and fall back to sending all when that copy is unreadable.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname,join,normalize} from "node:path";
import {homedir} from "node:os";
import {fileURLToPath} from "node:url";

const require=createRequire(import.meta.url);
Object.assign(process.env,{SUPABASE_URL:"https://example.supabase.co",SUPABASE_ANON_KEY:"anon",SUPABASE_SERVICE_ROLE_KEY:"service",TALKFLOW_SESSION_SECRET:"qa-session-secret",TALKFLOW_APP_EVENTS:"off"});
const Topics=require("../server/talkflow/topics-store.js"),Security=require("../server/talkflow/security.js"),handler=require("../api/talkflow/published-topics.js");
const root=fileURLToPath(new URL(".",import.meta.url)),fixture=JSON.parse(await readFile(join(root,"fixtures","member-topic.json"),"utf8"));
// Postgres jsonb returns keys in its own order.
const jsonb=value=>Array.isArray(value)?value.map(jsonb):value&&typeof value==="object"?Object.fromEntries(Object.keys(value).reverse().map(key=>[key,jsonb(value[key])])):value;
const approved=(date,updatedAt="2026-12-01T00:00:00.000Z")=>({...structuredClone(fixture),id:`publish-qa-${date}`,date,topicVersion:"topic-v4.3",updatedAt,quality:{status:"approved",score:100,issues:[]},operatorStatus:{generationStatus:"complete",reviewStatus:"approved",printStatus:"unchecked"}});

// 1. The API returns the month's stored copies to a logged-in admin only.
const realFetch=globalThis.fetch;let upstream="",upstreamStatus=200;
globalThis.fetch=async url=>{upstream=decodeURIComponent(String(url));return new Response(JSON.stringify([{date:"2026-12-05",topic:{date:"2026-12-05"}}]),{status:upstreamStatus,headers:{"content-type":"application/json"}})};
async function get(query,cookie=""){
  const res={statusCode:0,headers:{},body:"",setHeader(name,value){this.headers[name.toLowerCase()]=value},getHeader(name){return this.headers[name.toLowerCase()]},writeHead(status){this.statusCode=status;return this},end(chunk=""){this.body+=chunk},status(code){this.statusCode=code;return this}};
  await handler({method:"GET",query,headers:{host:"thebox-talkflow.vercel.app",cookie},socket:{remoteAddress:"127.0.0.1"}},res);return{status:res.statusCode,json:JSON.parse(res.body)};
}
const cookie=`__Host-talkflow_session=${encodeURIComponent(Security.createSession())}`;
assert.equal((await get({month:"2026-12",published:"1"})).status,401,"login is required");
assert.equal(upstream,"");
const listed=await get({month:"2026-12",published:"1"},cookie);
assert.deepEqual([listed.status,listed.json],[200,{topics:[{date:"2026-12-05"}]}]);
assert.match(upstream,/date=gte\.2026-12-01&date=lt\.2027-01-01/,"the range ends at the next month, across the year");
assert.equal((await get({month:"2026-13",published:"1"},cookie)).status,400);
upstreamStatus=400;assert.equal((await get({month:"2026-12",published:"1"},cookie)).status,502,"a failed read is an error, not an empty month");
globalThis.fetch=realFetch;

// 2. The admin page.
let playwright;
try{playwright=require("playwright")}catch{playwright=createRequire(join(homedir(),".cache","codex-runtimes","codex-primary-runtime","dependencies","node","node_modules","playwright","index.js"))("playwright")}
const mime={".html":"text/html; charset=utf-8",".css":"text/css",".js":"text/javascript",".json":"application/json"};
const server=createServer(async(req,res)=>{try{const pathname=new URL(req.url,"http://localhost").pathname,path=normalize(join(root,pathname==="/"?"index.html":pathname.slice(1)));if(!path.startsWith(normalize(root)))throw new Error("invalid path");res.setHeader("Content-Type",mime[extname(path)]||"application/octet-stream");res.end(await readFile(path))}catch{res.statusCode=404;res.end("Not found")}});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const origin=`http://127.0.0.1:${server.address().port}`,browser=await playwright.chromium.launch({headless:true});
const reply=(route,status,body)=>route.fulfill({status,contentType:"application/json",body:JSON.stringify(body)});
const dates=["2026-12-05","2026-12-06","2026-12-07"];
// Opens the admin page with these local topics and returns the dates it published.
async function open(local,published,{readable=true,editWhileReading=false}={}){
  const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage(),puts=[],errors=[];page.setDefaultTimeout(8000);let reads=0,views=0,release;
  const edited=new Promise(resolve=>release=resolve);
  await page.clock.setFixedTime(new Date("2026-12-10T03:00:00.000Z"));
  await page.addInitScript(map=>{localStorage.setItem("tb_talkflow_topic_reset_v43","topic-v4.3");localStorage.setItem("tb_talkflow_v1",JSON.stringify(map))},Object.fromEntries(local.map(topic=>[topic.date,topic])));
  await page.route("https://fonts.googleapis.com/**",route=>route.fulfill({status:200,contentType:"text/css",body:""}));
  await page.route("**/api/talkflow/**",route=>reply(route,200,{}));
  await page.route("**/api/talkflow/status/",route=>reply(route,200,{configured:true,authenticated:true,model:"Claude Sonnet 4.6"}));
  await page.route("**/api/talkflow/admin-topics/",route=>reply(route,200,route.request().method()==="GET"?{topics:local.map(topic=>({date:topic.date,topic}))}:{saved:1,deleted:0}));
  await page.route("**/api/talkflow/published-topics**",async route=>{
    const request=route.request(),url=new URL(request.url());
    if(request.method()==="PUT"){puts.push(request.postDataJSON().topic.date);return reply(route,200,{publishedAt:"2026-12-10T03:00:00.000Z"})}
    if(request.method()==="DELETE")return reply(route,200,{deleted:true,legacy:true});
    if(url.searchParams.get("published")!=="1"){views++;return reply(route,200,{views:{}})}
    reads++;assert.equal(url.searchParams.get("month"),"2026-12");
    if(editWhileReading)await edited;
    return readable?reply(route,200,{topics:published.map(topic=>jsonb(Topics.publishableTopic(topic)))}):reply(route,502,{error:{type:"shared_topic_store_failed"}});
  });
  page.on("pageerror",error=>errors.push(error.message));
  const date=local[0].date;
  await page.goto(`${origin}/?section=topics&view=month&month=2026-12${editWhileReading?`&date=${date}&tab=review`:""}`);
  if(editWhileReading){
    await page.locator(`.drawer-tabs [data-open="${date}:admin"]`).click();
    // The field sits in a folded section; typing is what matters here.
    await page.locator("textarea[data-v43-path]").first().evaluate(input=>{input.value+=" unsaved";input.dispatchEvent(new Event("input"))});
    assert.equal(reads,1,"the edit happens while the member copies are being read");release();
  }
  // Wait for the read, then for a second without requests: nothing more is coming.
  for(let i=0;i<100&&!(reads&&views);i++)await page.waitForTimeout(50);
  assert.ok(reads&&views,"the member copies were read");
  await page.waitForLoadState("networkidle");await page.waitForTimeout(1000);assert.deepEqual(errors,[]);
  await context.close();return{puts:puts.sort(),reads};
}
try{
  // The page gives each topic of a month its own star when it loads, so start from topics that already went through that.
  const local=require("./topic-v4-generation.js").migrateMonthTopics(dates.map(date=>approved(date)));
  const edited=structuredClone(local);edited[1].page1.story.en+=" One more line.";
  const [same,changed,newer,missing,unreadable,editing]=await Promise.all([
    open(local,local),
    open(edited,local),
    open([local[0],{...local[1],updatedAt:"2026-12-02T00:00:00.000Z"}],local),
    open(local,local.slice(0,2)),
    open(local,local,{readable:false}),
    open(local,[],{editWhileReading:true})
  ]);
  assert.deepEqual(same,{puts:[],reads:1},"nothing is sent when members already have the same topics");
  assert.deepEqual(changed.puts,["2026-12-06"],"changed text is sent even when the edit time is the same");
  assert.deepEqual(newer.puts,["2026-12-06"],"a newer edit time is sent");
  assert.deepEqual(missing.puts,["2026-12-07"],"an approved topic members do not have is sent");
  assert.deepEqual(unreadable.puts,dates,"every topic is sent when the member copies cannot be read");
  assert.deepEqual(editing.puts,[],"unsaved text typed while waiting is never published");
  console.log("PASS publish-changed-only-browser-qa: opening the admin page publishes only topics that differ from the member copy");
}finally{await browser.close();server.close()}
