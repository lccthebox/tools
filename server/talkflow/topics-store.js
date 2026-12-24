"use strict";
const TopicV4=require("../../talkflow/topic-v4-generation");

function configuration(){
  const url=String(process.env.SUPABASE_URL||"").replace(/\/$/,"");
  const anonKey=String(process.env.SUPABASE_ANON_KEY||"");
  const serviceKey=String(process.env.SUPABASE_SERVICE_ROLE_KEY||"");
  return{url,anonKey,serviceKey,memberConfigured:Boolean(url&&anonKey),configured:Boolean(url&&anonKey&&serviceKey)};
}

const retryableStatus=status=>[502,503,504].includes(status);
const wait=milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds));
const requestTimeout=milliseconds=>Number.isInteger(milliseconds)&&milliseconds>0?milliseconds:5000;
const requestTimeoutError=()=>Object.assign(new Error("shared_topic_store_timeout"),{code:"upstream_timeout",status:504});
const retryableError=error=>!error?.status||retryableStatus(error.status)||error.code==="upstream_timeout";
function recordFailure(route,error){
  const status=Number.isInteger(error?.status)?error.status:null;
  const code=error?.code==="upstream_timeout"?"upstream_timeout":status===null?"upstream_connection_failed":"upstream_request_failed";
  console.error(JSON.stringify({event:"talkflow_upstream_failure",route,status,code}));
}
async function supabaseRequest(path,{key,method="POST",body,prefer="return=representation",retries=0,timeoutMs}={},fetchImpl=fetch){
  const {url}=configuration(),request={method,headers:{apikey:key,authorization:`Bearer ${key}`,"content-type":"application/json",prefer},body:body===undefined?undefined:JSON.stringify(body)},timeout=requestTimeout(timeoutMs);
  for(let attempt=0;;attempt++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
    try{
      const response=await fetchImpl(`${url}/rest/v1/${path}`,{...request,signal:controller.signal}),payload=await response.json().catch(()=>null);
      if(response.ok)return payload;
      const error=new Error("shared_topic_store_failed");error.status=response.status;error.payload=payload;
      throw error;
    }catch(error){
      const failure=controller.signal.aborted?requestTimeoutError():error;
      if(attempt>=retries||!retryableError(failure))throw failure;
    }finally{
      clearTimeout(timer);
    }
    await wait(250*(attempt+1));
  }
}

async function memberLogin(credentials){const {anonKey}=configuration();return supabaseRequest("rpc/conversation_member_portal",{key:anonKey,body:{p_action:"verify",p_payload:credentials},retries:1})}
async function memberHandoff(code){const {anonKey}=configuration(),result=await supabaseRequest("rpc/conversation_topic_sso",{key:anonKey,body:{p_action:"exchange",p_payload:{handoff:code}}});return{token:result?.session||"",expiresAt:result?.expiresAt||null}}
async function memberTopics(token,month){const {anonKey}=configuration(),result=await supabaseRequest("rpc/conversation_member_topics",{key:anonKey,body:{p_action:"list",p_payload:{token,month}},retries:1});return Array.isArray(result?.topics)?{...result,topics:TopicV4.migrateMonthTopics(result.topics)}:result}
async function memberProgress(token,action,payload){const {anonKey}=configuration();return supabaseRequest("rpc/conversation_member_topic_progress",{key:anonKey,body:{p_action:action,p_payload:{token,...payload}},retries:1})}
async function memberTopicView(token,date){const {anonKey}=configuration();return supabaseRequest("rpc/conversation_member_topic_view",{key:anonKey,body:{p_payload:{token,date}},retries:1})}
async function managerTopicViews(month){const {serviceKey}=configuration();return supabaseRequest("rpc/conversation_talkflow_view_summary",{key:serviceKey,body:{p_month:month}})}

function publishableTopic(topic){
  const copy=value=>JSON.parse(JSON.stringify(value??null));
  if(topic.topicVersion==="topic-v4.3")return TopicV4.publishedCopy(topic);
  return{id:String(topic.id||""),date:String(topic.date||""),title:copy(topic.title),category:copy(topic.category),style:String(topic.style||""),generationEngine:String(topic.generationEngine||""),session1:{story:copy(topic.session1?.story),easyTalk:copy(topic.session1?.easyTalk||[]),realTalk:copy(topic.session1?.realTalk||[]),expressions:copy(topic.session1?.expressions||[]),quickVote:copy(topic.session1?.quickVote)},session2:{reset:copy(topic.session2?.reset),activity:copy(topic.session2?.activity),groupResult:copy(topic.session2?.groupResult),thinkHarder:copy(topic.session2?.thinkHarder),finalQuestion:copy(topic.session2?.finalQuestion)}};
}

async function publishTopic(topic){
  const {serviceKey}=configuration(),published=publishableTopic(TopicV4.migrateLegacyRmTopic(topic)),publishedAt=new Date().toISOString();
  await supabaseRequest("talkflow_published_topics?on_conflict=date",{key:serviceKey,method:"POST",prefer:"resolution=merge-duplicates,return=representation",body:{date:published.date,topic:published,published_at:publishedAt}});
  return{publishedAt};
}

// Stored rows as they are (not migrated), so the admin page can tell which topics differ from the member copy.
async function publishedMonth(month){
  const {serviceKey}=configuration(),[year,number]=String(month).split("-").map(Number),next=new Date(Date.UTC(year,number,1)).toISOString().slice(0,10);
  const rows=await supabaseRequest(`talkflow_published_topics?date=gte.${month}-01&date=lt.${next}&select=date%2Ctopic&order=date.asc`,{key:serviceKey,method:"GET",retries:1});
  if(!Array.isArray(rows))throw new Error("shared_topic_store_failed");
  return rows.filter(row=>row?.topic).map(row=>row.topic);
}

// Newest known edit time of a date: the admin backup (saved by the browser that edits) and the published copy.
async function latestTopicUpdate(date){
  const {serviceKey}=configuration(),day=encodeURIComponent(date);
  const [backups,published]=await Promise.all([
    supabaseRequest(`talkflow_admin_topic_backups?date=eq.${day}&select=topic`,{key:serviceKey,method:"GET",retries:1}),
    supabaseRequest(`talkflow_published_topics?date=eq.${day}&select=topic`,{key:serviceKey,method:"GET",retries:1})
  ]);
  return[...(Array.isArray(backups)?backups:[]),...(Array.isArray(published)?published:[])].map(row=>String(row?.topic?.updatedAt||"")).filter(Boolean).sort().at(-1)||"";
}

async function deletePublishedTopic(date){
  const {serviceKey}=configuration();
  await supabaseRequest(`talkflow_published_topics?date=eq.${encodeURIComponent(date)}`,{key:serviceKey,method:"DELETE"});
}

// Removes only pre-v4.3 rows, so repeating the reset from another browser never deletes current topics.
async function deleteLegacyPublishedTopics(){
  const {serviceKey}=configuration(),filter=encodeURIComponent("(topic->>topicVersion.is.null,topic->>topicVersion.neq.topic-v4.3)");
  await supabaseRequest(`talkflow_published_topics?or=${filter}`,{key:serviceKey,method:"DELETE"});
}

// Admin working copies (drafts included) so a cleared browser can restore them after login.
async function listAdminTopicBackups(){
  const {serviceKey}=configuration();
  const rows=await supabaseRequest("talkflow_admin_topic_backups?select=date%2Ctopic%2Cupdated_at&order=date.asc",{key:serviceKey,method:"GET",retries:1});
  return(Array.isArray(rows)?rows:[]).filter(row=>row&&row.topic&&/^\d{4}-\d{2}-\d{2}$/.test(String(row.date))).map(row=>({date:String(row.date),topic:row.topic,updatedAt:row.updated_at||null}));
}
async function saveAdminTopicBackups(items){
  if(!items.length)return;
  const {serviceKey}=configuration(),updatedAt=new Date().toISOString();
  await supabaseRequest("talkflow_admin_topic_backups?on_conflict=date",{key:serviceKey,method:"POST",prefer:"resolution=merge-duplicates,return=minimal",body:items.map(item=>({date:item.date,topic:item.topic,updated_at:updatedAt})),retries:1});
}
async function deleteAdminTopicBackups(dates){
  if(!dates.length)return;
  const {serviceKey}=configuration(),list=dates.map(date=>encodeURIComponent(date)).join(",");
  await supabaseRequest(`talkflow_admin_topic_backups?date=in.(${list})`,{key:serviceKey,method:"DELETE",prefer:"return=minimal",retries:1});
}

// Print reads the whole month, like the member list, so star names match the member screen.
async function boardTopic(date){
  const {serviceKey}=configuration(),[year,month]=String(date).split("-").map(Number),next=new Date(Date.UTC(year,month,1)).toISOString().slice(0,10);
  const rows=await supabaseRequest(`talkflow_published_topics?date=gte.${encodeURIComponent(`${String(date).slice(0,7)}-01`)}&date=lt.${encodeURIComponent(next)}&select=date%2Ctopic%2Cpublished_at&order=date.asc`,{key:serviceKey,method:"GET"});
  const monthTopics=(Array.isArray(rows)?rows:[]).map(row=>row?.topic).filter(Boolean);
  const topic=TopicV4.migrateMonthTopics(monthTopics).find(item=>item?.date===date);
  if(!topic||topic.topicVersion!=="topic-v4.3")return null;
  return JSON.parse(JSON.stringify(topic));
}

module.exports={configuration,listAdminTopicBackups,saveAdminTopicBackups,deleteAdminTopicBackups,memberLogin,memberHandoff,memberTopics,memberProgress,memberTopicView,managerTopicViews,publishableTopic,publishTopic,publishedMonth,latestTopicUpdate,deletePublishedTopic,deleteLegacyPublishedTopics,boardTopic,recordFailure,__test:{supabaseRequest,recordFailure}};
