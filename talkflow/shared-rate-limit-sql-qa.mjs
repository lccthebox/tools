// Two fresh Node instances against the retained local SQL-test template. No hosted credentials.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createServer } from 'node:http';
import { spawn, spawnSync, fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { createSensitiveLimiter } = require('../server/talkflow/shared-rate-limit');

if (process.argv[2] === '--worker') {
  const endpoint = process.argv[3];
  if (!/^http:\/\/127\.0\.0\.1:\d+\/rpc$/.test(endpoint)) throw Error('Loopback RPC required');
  const limiter = createSensitiveLimiter({
    readConfiguration: () => ({ url: 'https://oualwikibctxvlscpuyn.supabase.co', key: 'local-test-service', secret: 'local-test-hmac', environment: 'development' }),
    fetchImpl: (_url, options) => fetch(endpoint, options),
  });
  process.send({ ready: true });
  await new Promise(resolve => process.once('message', resolve));
  let allowed = 0, denied = 0;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = { setHeader() {}, end() {} };
    if (await limiter({ headers: { 'x-vercel-forwarded-for': '192.0.2.40' } }, response, 'login')) allowed += 1;
    else { if (response.statusCode !== 429) throw Error('Unexpected limiter failure'); denied += 1; }
  }
  process.send({ done: true, allowed, denied }, () => process.exit(0));
} else {
  const sqlRoot = process.env.TALKFLOW_SQL_WORKTREE;
  if (!sqlRoot) throw Error('TALKFLOW_SQL_WORKTREE required');
  const container = fs.readFileSync(path.join(sqlRoot,'tmp/rate-sql-check/container.txt'),'utf8').trim();
  if (!/^thebox-rate-sql-\d{8}-[a-f0-9]{8}$/.test(container)) throw Error('Owned SQL-test container required');
  const identity = spawnSync('docker',['inspect',container,'--format','{{.Name}}|{{.Config.Image}}|{{.State.Running}}'],{encoding:'utf8'});
  if(identity.status!==0 || identity.stdout.trim()!==`/${container}|public.ecr.aws/supabase/postgres:17.6.1.159|true`) throw Error('Wrong local container');
  const database = 't_rate_nodes_'+crypto.randomBytes(4).toString('hex');
  const command = db => ['exec','-i',container,'psql','-U','postgres','-h','localhost','-d',db,'-X','-tA','-q','-v','ON_ERROR_STOP=1'];
  function syncSql(db,input) { const r=spawnSync('docker',command(db),{input,encoding:'utf8'});if(r.status!==0)throw Error('Local SQL failed');return r.stdout.trim(); }
  syncSql('postgres',`create database ${database} owner postgres template thebox_base;`);
  let rpcCalls = 0;
  const hashes = new Set();
  const server = createServer(async (request,response) => {
    const reply=(status,value)=>{response.writeHead(status,{'content-type':'application/json'});response.end(JSON.stringify(value));};
    if(request.method!=='POST'||request.url!=='/rpc'||request.headers.apikey!=='local-test-service'){reply(403,{});return;}
    let text='';for await (const chunk of request){text+=chunk;if(text.length>1024){reply(413,{});return;}}
    let body;try{body=JSON.parse(text);}catch{reply(400,{});return;}
    if(body.p_scope!=='login'||body.p_environment!=='development'||!/^[0-9a-f]{64}$/.test(body.p_bucket_hash)){reply(400,{});return;}
    rpcCalls+=1;hashes.add(body.p_bucket_hash);
    const child=spawn('docker',command(database),{stdio:['pipe','pipe','pipe']});let output='';
    child.stdout.on('data',chunk=>output+=chunk);child.stderr.resume();
    child.once('error',()=>reply(503,{}));
    child.once('close',code=>{try{reply(code===0?200:503,code===0?JSON.parse(output):{});}catch{reply(503,{});}});
    child.stdin.end(`set role service_role;select public.reserve_talkflow_sensitive_rate_limit('login','development','${body.p_bucket_hash}');`);
  });
  const workers=[];
  try {
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const endpoint=`http://127.0.0.1:${server.address().port}/rpc`;
    const ready=[],results=[];
    for(let index=0;index<2;index+=1){
      const child=fork(fileURLToPath(import.meta.url),['--worker',endpoint],{silent:true});workers.push(child);
      let acceptReady,acceptResult,rejectResult;
      ready.push(new Promise(resolve=>{acceptReady=resolve;}));results.push(new Promise((resolve,reject)=>{acceptResult=resolve;rejectResult=reject;}));
      child.stdout.resume();child.stderr.resume();
      child.on('message',message=>{if(message.ready)acceptReady();if(message.done)acceptResult(message);});
      child.on('error',rejectResult);child.on('exit',code=>{if(code!==0)rejectResult(Error('Node worker failed'));});
    }
    await Promise.all(ready);workers.forEach(child=>child.send({ start:true }));
    const outcomes=await Promise.all(results);
    const allowed=outcomes.reduce((sum,result)=>sum+result.allowed,0),denied=outcomes.reduce((sum,result)=>sum+result.denied,0);
    const count=Number(syncSql(database,"select max(attempt_count) from talkflow_rate_private.buckets where scope='login' and environment='development';"));
    const proof={nodeProcesses:2,requested:10,allowed,denied,rpcCalls,sameBucket:hashes.size===1,saturatedCount:count,productionRequests:0};
    fs.mkdirSync('tmp/shared-limiter-qa',{recursive:true});fs.writeFileSync('tmp/shared-limiter-qa/two-node-sql.json',JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));
    if(allowed!==5||denied!==5||hashes.size!==1||count!==6)throw Error('Shared quota contract failed');
  } finally {
    for(const child of workers)if(child.exitCode===null)child.kill();
    await new Promise(resolve=>server.close(resolve));
    syncSql('postgres',`drop database ${database};`);
  }
}
