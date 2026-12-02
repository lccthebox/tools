// 12/2: another desktop's admin screen held October copies of December topics. Opening the admin page publishes every
// approved topic of the month, so an old copy could replace what members see. The server refuses a publish that is
// older than the admin backup or the current published copy; a Gist pull keeps a newer local topic.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {readFile} from "node:fs/promises";
import {Readable} from "node:stream";

const require=createRequire(import.meta.url);
Object.assign(process.env,{SUPABASE_URL:"https://example.supabase.co",SUPABASE_ANON_KEY:"anon",SUPABASE_SERVICE_ROLE_KEY:"service",TALKFLOW_SESSION_SECRET:"qa-session-secret"});
const Security=require("../server/talkflow/security.js");
const handler=require("../api/talkflow/published-topics.js");
const fixture=JSON.parse(await readFile(new URL("./fixtures/member-topic.json",import.meta.url),"utf8"));

const LATEST="2026-11-24T06:14:00.000Z";
let backupUpdatedAt=LATEST,publishedUpdatedAt="";
const calls=[];
globalThis.fetch=async(url,init)=>{
  const target=String(url);calls.push({url:target,method:init.method,body:init.body?JSON.parse(init.body):undefined});
  if(init.method==="GET"&&target.includes("talkflow_admin_topic_backups"))return new Response(JSON.stringify(backupUpdatedAt?[{topic:{updatedAt:backupUpdatedAt}}]:[]),{status:200,headers:{"content-type":"application/json"}});
  if(init.method==="GET"&&target.includes("talkflow_published_topics"))return new Response(JSON.stringify(publishedUpdatedAt?[{topic:{updatedAt:publishedUpdatedAt}}]:[{topic:{}}]),{status:200,headers:{"content-type":"application/json"}});
  return new Response(JSON.stringify([{}]),{status:201,headers:{"content-type":"application/json"}});
};
function request(body,cookie){
  const raw=JSON.stringify(body),req=Readable.from([Buffer.from(raw)]);
  req.method="PUT";req.query={};req.headers={host:"thebox-talkflow.vercel.app",origin:"https://thebox-talkflow.vercel.app","content-length":String(Buffer.byteLength(raw)),"content-type":"application/json",cookie,"x-talkflow-request":"app"};
  req.socket={remoteAddress:"127.0.0.1"};return req;
}
function response(){
  const res={statusCode:0,headers:{},body:"",setHeader(name,value){this.headers[name.toLowerCase()]=value},getHeader(name){return this.headers[name.toLowerCase()]},writeHead(status,headers={}){this.statusCode=status;Object.assign(this.headers,headers);return this},end(chunk=""){this.body+=chunk}};
  Object.defineProperty(res,"status",{value(code){this.statusCode=code;return this}});return res;
}
const cookie=`__Host-talkflow_session=${encodeURIComponent(Security.createSession())}`;
const topicAt=updatedAt=>({...fixture,date:"2026-12-01",topicVersion:"topic-v4.3",quality:{status:"approved",score:100,issues:[]},updatedAt});
async function publish(updatedAt){calls.length=0;const res=response();await handler(request({topic:topicAt(updatedAt)},cookie),res);return{status:res.statusCode,json:res.body?JSON.parse(res.body):null,wrote:calls.some(call=>call.method==="POST"&&call.url.includes("talkflow_published_topics"))}}

const stale=await publish("2026-10-29T12:34:00.000Z");
assert.equal(stale.status,409,"an October copy is refused when the admin backup is from November");
assert.equal(stale.json.error.type,"stale_topic");
assert.equal(stale.wrote,false,"the member copy is not touched");
const fresh=await publish(LATEST);
assert.equal(fresh.status,200,"the same or a newer edit is published");
assert.equal(fresh.wrote,true);
assert.equal(calls.find(call=>call.method==="POST").body.topic.updatedAt,LATEST,"the published copy records its edit time for the next comparison");
backupUpdatedAt="";publishedUpdatedAt="2026-11-30T00:00:00.000Z";
assert.equal((await publish("2026-11-20T00:00:00.000Z")).status,409,"an edit older than the published copy is refused even without a backup");
publishedUpdatedAt="";
assert.equal((await publish("2026-11-20T00:00:00.000Z")).status,200,"a date with no known edit time can be published");

// Admin page: a refused publish is reported, not counted as success; a Gist or file never replaces a newer local topic.
const app=await readFile(new URL("./app.js",import.meta.url),"utf8");
assert.match(app,/payload\.error\?\.type==="stale_topic"\)\{if\(announce\)notify\(payload\.error\.message,true\);return"stale"\}/);
assert.match(app,/stale=results\.filter\(result=>result==="stale"\)\.length/);
assert.match(app,/if\(next\[date\]\?\.updatedAt&&String\(next\[date\]\.updatedAt\)>String\(topic\.updatedAt\|\|''\)\)continue;/);
console.log("PASS stale-publish-qa: older copies cannot replace member topics; Gist pulls keep newer local topics");
