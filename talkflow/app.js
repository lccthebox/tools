(function () {
  "use strict";
  const KEYS={data:"tb_talkflow_v1",settings:"tb_talkflow_settings_v1",gistToken:"tb_talkflow_gist_token_v1",drafts:"tb_talkflow_drafts_v1",versions:"tb_talkflow_versions_v1",feedback:"tb_talkflow_feedback_v1",articleHistory:"tb_talkflow_article_history_v1",pageOneHistory:"tb_talkflow_page_one_history_v1",topicReset:"tb_talkflow_topic_reset_v43",publishedReset:"tb_talkflow_published_reset_v43",resetBackup:"tb_talkflow_reset_backup"};
  const STANDARD={version:"2",studentTemplate:"student-v4",leaderTemplate:"leader-v4"};
  const SECTION_KEYS=["hook","goal","smallTalk","quickActivity","easyEntry","mainDiscussion","midGame","usefulPhrases","finalRound"];
  const SECTION_LABELS=["Topic Hook","Today's Goal","Small Talk","Quick Activity","Easy Entry","Main Discussion","Mid-game","Useful Phrases","Final Round"];
  const BAD_ENGLISH=["say the truth","different with","go spontaneous","star point","if nobody would know"];
  const SENSITIVE=["big secret","income","salary","work mistake","dating conflict","family problem","disease","political view","religion","appearance","trauma","큰 비밀","소득","연봉","직장 실수","연애 갈등","가족 문제","질병","정치 성향","종교","외모","트라우마"];
  const Generation=window.TalkFlowGeneration;
  const Simple=window.TalkFlowSimpleGeneration;
  const TopicV4=window.TalkFlowTopicV4;
  const AnthropicModels=window.TalkFlowAnthropicModels;
  const AiClient=window.TalkFlowAiClient;
  const $=s=>document.querySelector(s);
  const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const koTitle=value=>esc(value).replace(/ (?=\S+$)/,"&nbsp;");
  const clone=value=>JSON.parse(JSON.stringify(value));
  // Server and Gist calls give up after a bounded wait so login, publish and delete never hang the screen.
  const timedFetch=(url,init={},milliseconds=20000)=>fetch(url,{...init,signal:init.signal||(AbortSignal.timeout?AbortSignal.timeout(milliseconds):undefined)});
  let legacyApiKeyPresent=false,aiServerState={checked:false,configured:false,authenticated:false,model:"Claude Sonnet 4.6"};
  let topicViewsByDate={},topicViewsMonth="";
  let topics=loadTopics(),settings=loadSettings(),activeDate=Object.keys(topics).sort()[0]||today(),cursor=new Date("2026-08-01T12:00:00"),view="prepare",prepareMode="tasks",prepareFilter="all",drawerDate="",drawerReturnFocusDate="",detailTab="review",previewPage="1",previewZoom="fit",settingsPanel="ai",historyIndex=0,isRestoringRoute=false,dirty=false;
  let savedTopicBase=loadRecord(KEYS.data);
  let printDates=new Set();
  let publishedPrint={active:false,loading:false,error:"",copies:1};
  const generationsInFlight=new Set();
  const POSTER_CATEGORY_COLORS={
    "WORK & CAREER":"#2A4B8D",
    "TECH & DIGITAL":"#2A4B8D",
    "DINING & LIFESTYLE":"#B8860B",
    "SOCIAL TRENDS":"#B8860B",
    "CULTURE":"#B8860B",
    "CONSUMER & ECONOMY":"#7A2333",
    "RELATIONSHIPS & FAMILY":"#B23A5C",
    "LIFE":"#2F6F4F",
    "ICEBREAKERS":"#2F6F4F"
  };
  const categoryPreference=value=>{const category=String(value||"").trim().toUpperCase();return TopicV4?.CATEGORIES?.[category]?category:"auto"};
  const articleCategoryPreference=value=>{const category=categoryPreference(value);return category==="ICEBREAKERS"?"auto":category};
  const hasCategoryConflict=(page1Category,articleCategory)=>page1Category!=="auto"&&articleCategory!=="auto"&&page1Category===articleCategory;
  const categoryOptions=(kind="page1")=>{const options=kind==="page1"?[['auto','자동 선택'],['LIFE','라이프'],['RELATIONSHIPS & FAMILY','관계·가족'],['DINING & LIFESTYLE','라이프스타일'],['CULTURE','컬처·연예'],['SOCIAL TRENDS','소셜 트렌드'],['WORK & CAREER','일·커리어'],['TECH & DIGITAL','테크·디지털'],['ICEBREAKERS','아이스브레이커']]:[['auto','자동 추천'],['SOCIAL TRENDS','소셜 트렌드'],['CULTURE','컬처·연예'],['LIFE','라이프'],['DINING & LIFESTYLE','라이프스타일'],['RELATIONSHIPS & FAMILY','관계·가족'],['WORK & CAREER','일·커리어'],['TECH & DIGITAL','테크·디지털'],['CONSUMER & ECONOMY','금융·경제']];return options.map(([value,label])=>`<option value="${value}">${label}</option>`).join("")};
  let timerSeconds=0,timerHandle=null;
  let connectionTestController=null,connectionTestPromise=null,modelsRefreshPromise=null;

  function today(){return new Date().toISOString().slice(0,10)}
  function printCopies(value){const count=Number.parseInt(value,10);return Number.isFinite(count)?Math.min(80,Math.max(1,count)):1}
  function isPublishedPrintRoute(){return publishedPrint.active&&view==="print"}
  // Name cleanup runs per month so one star is not repeated across a month's topics.
  function migrateTopicMap(map){const entries=Object.entries(map||{}),migrated=TopicV4.migrateMonthTopics(entries.map(([,topic])=>topic));return Object.fromEntries(entries.map(([date],index)=>[date,migrated[index]]))}
  function loadTopics(){
    try{
      const fixture=new URLSearchParams(location.search).get("fixtures");
      if(!fixture&&localStorage.getItem(KEYS.topicReset)!==TopicV4.TEMPLATE_VERSION){
        const previous={data:localStorage.getItem(KEYS.data),drafts:localStorage.getItem(KEYS.drafts),versions:localStorage.getItem(KEYS.versions)};
        try{if(previous.data||previous.drafts||previous.versions)localStorage.setItem(KEYS.resetBackup,JSON.stringify({savedAt:new Date().toISOString(),fromVersion:localStorage.getItem(KEYS.topicReset)||"",...previous}))}catch{}
        localStorage.removeItem(KEYS.data);
        localStorage.removeItem(KEYS.drafts);
        localStorage.removeItem(KEYS.versions);
        localStorage.setItem(KEYS.topicReset,TopicV4.TEMPLATE_VERSION);
        return{};
      }
      const raw=localStorage.getItem(KEYS.data);
      if(!raw){
        const samples=clone(window.TALKFLOW_SAMPLE_TOPICS||{});
        if(!fixture)return{};
        const conversations=window.TalkFlowConversation.applyFixtures(samples);
        return window.TalkFlowSessions.applyTopics(conversations,fixture==="sessions");
      }
      let parsed=JSON.parse(raw);
      if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed)){
        const interruptedAt=new Date().toISOString(),staleBefore=Date.now()-5*60*1000;let recovered=false;
        Object.values(parsed).forEach(topic=>{const timestamp=Date.parse(topic?.updatedAt||topic?.createdAt||"");if(topic?.operatorStatus?.generationStatus!=="running"||Number.isFinite(timestamp)&&timestamp>staleBefore)return;topic.operatorStatus={...topic.operatorStatus,generationStatus:"interrupted"};topic.status="generation_interrupted";topic.failedSection=topic.failedSection||"plan";topic.generationFailure={stage:topic.failedSection,section:topic.failedSection,message:"이전 생성 작업이 완료되지 않았습니다.",issues:[],error:{type:"generation_interrupted",stage:topic.failedSection,lastAttemptAt:topic.updatedAt||topic.createdAt||interruptedAt}};topic.quality={status:"review",score:0,issues:["이전 생성 작업이 완료되지 않았습니다."]};topic.updatedAt=interruptedAt;recovered=true});
        if(recovered)localStorage.setItem(KEYS.data,JSON.stringify(parsed));
        const migrated=migrateTopicMap(parsed);
        if(JSON.stringify(migrated)!==JSON.stringify(parsed)){parsed=migrated;localStorage.setItem(KEYS.data,JSON.stringify(parsed));}
        if(fixture==="conversation"||fixture==="sessions")return window.TalkFlowSessions.applyTopics(window.TalkFlowConversation.applyFixtures(parsed),fixture==="sessions");
        return window.TalkFlowSessions.applyTopics(parsed);
      }
      return clone(window.TALKFLOW_SAMPLE_TOPICS||{});
    }catch(error){setTimeout(()=>notify(`저장 데이터 복원 실패: ${error.message}`,true));return clone(window.TALKFLOW_SAMPLE_TOPICS||{})}
  }
  function loadSettings(){try{const value=JSON.parse(localStorage.getItem(KEYS.settings)||"{}"),legacyGistToken=typeof value.gistToken==="string"?value.gistToken:"";legacyApiKeyPresent=typeof value.apiKey==="string"&&Boolean(value.apiKey.trim());delete value.apiKey;delete value.gistToken;localStorage.setItem(KEYS.settings,JSON.stringify(value));if(legacyGistToken)sessionStorage.setItem(KEYS.gistToken,legacyGistToken);return{...value,gistToken:sessionStorage.getItem(KEYS.gistToken)||""}}catch{legacyApiKeyPresent=false;return{gistToken:sessionStorage.getItem(KEYS.gistToken)||""}}}
  function aiReady(){return aiServerState.configured&&aiServerState.authenticated}
  function modelById(id){return(settings.availableModels||[]).find(model=>model.id===id)}
  function selectedModelLabel(id=settings.anthropicModel){const model=modelById(id);return model?.displayName||id||"선택 안 됨"}
  function safeProviderMeta(value){if(!value||typeof value!=="object")return null;return{requestId:String(value.requestId||"").slice(0,200),stopReason:String(value.stopReason||"").slice(0,80),usage:{inputTokens:Number(value.usage?.inputTokens)||0,outputTokens:Number(value.usage?.outputTokens)||0},maxTokens:Number(value.maxTokens)||0,elapsedMs:Math.max(0,Number(value.elapsedMs)||0),httpStatus:Number(value.httpStatus)||null}}
  function safeDiagnostics(value){if(!value)return null;return{httpStatus:value.httpStatus||null,type:value.type||"unknown_error",message:value.message||"",requestId:value.requestId||"",modelId:value.modelId||"",stage:value.stage||"",malformedField:value.malformedField||"",expectedType:value.expectedType||"",receivedType:value.receivedType||"",stopReason:value.stopReason||"",schemaValidationType:value.schemaValidationType||"",providerMeta:safeProviderMeta(value.providerMeta)}}
  async function fetchAvailableModels({persist=true,signal}={}){
    let payload;try{payload=await AiClient.listModels({signal})}catch(error){error.stage="models";throw error}
    let models;try{models=AnthropicModels.parseModels(payload)}catch(cause){cause.stage="models";cause.type="response_format_error";throw cause}
    const previous=settings.anthropicModel||"",selection=AnthropicModels.chooseModel(models,previous);
    settings={...settings,availableModels:models,anthropicModel:selection.modelId,modelsCheckedAt:new Date().toISOString(),modelFallback:selection.fallback?{from:previous,to:selection.modelId}:null};
    if(persist)saveSettings();return models;
  }
  async function preflightModel({signal}={}){
    if(!aiReady()){const error=new Error(aiServerState.configured?"관리자 로그인이 필요합니다.":"AI 서버 설정이 필요합니다.");error.stage="plan";error.type=aiServerState.configured?"login_required":"server_not_configured";throw error}
    await fetchAvailableModels({signal});const modelId=settings.anthropicModel;
    if(!modelId||AnthropicModels.isRetired(modelId)||!modelById(modelId)){const error=new Error("선택된 AI 모델을 현재 사용할 수 없습니다. 고급 설정에서 사용 가능한 모델을 다시 선택하세요.");error.stage="plan";error.type="model_unavailable";error.modelId=modelId;throw error}
    return modelId;
  }
  function saveTopics(message="저장했습니다.",{preserveDraft=false,snapshot=topics,editedTopicDate=null}={}){
    // When storage is full, the one-time reset backup is the first thing given up for current topics.
    const editedDate=dirty?activeDate:"";
    const write=()=>localStorage.setItem(KEYS.data,JSON.stringify(snapshot));
    try{try{write()}catch(error){if(!localStorage.getItem(KEYS.resetBackup))throw error;localStorage.removeItem(KEYS.resetBackup);write()}if(editedTopicDate)savedTopicBase[editedTopicDate]=clone(snapshot[editedTopicDate]);else savedTopicBase=clone(snapshot);dirty=false;if(!preserveDraft)clearSavedDraft(editedDate);notify(message);render();if(backupSnapshot===null&&aiServerState.authenticated)void restoreServerBackup();else scheduleServerBackup()}
    catch(error){notify(`저장 실패: ${error.message}`,true)}
  }
  // Server copy of the working topics. localStorage stays the editing store; after login the server copy
  // restores topics a cleared or new browser is missing, and every save pushes the changed dates back.
  let backupSnapshot=null,backupTimer=0,backupRunning=false,backupFailureShown=false;
  const backupFingerprint=topic=>JSON.stringify(topic);
  // The server answered 401 login_required while this screen still showed "logged in" (the session lasts 8 hours).
  // Without this the login form stayed hidden and every generation and backup kept failing until a page reload.
  function handleSessionExpired(){
    if(!aiServerState.authenticated)return;
    aiServerState={...aiServerState,authenticated:false};renderServerControls();
    notify("관리자 로그인이 만료됐습니다. 설정에서 다시 로그인해 주세요. 작성한 토픽은 이 컴퓨터에 저장되어 있습니다.",true);
  }
  function scheduleServerBackup(){if(backupSnapshot===null||!aiServerState.authenticated)return;clearTimeout(backupTimer);backupTimer=setTimeout(pushServerBackup,1500)}
  function backupBatches(upserts,deletes,fingerprints){
    const batches=[];let batch={upserts:[],deletes:[]},bytes=0;
    const flush=()=>{if(batch.upserts.length||batch.deletes.length)batches.push(batch);batch={upserts:[],deletes:[]};bytes=0};
    for(const date of deletes){if(batch.deletes.length>=60)flush();batch.deletes.push(date)}
    for(const item of upserts){const size=fingerprints[item.date].length;if(batch.upserts.length+batch.deletes.length>=60||bytes&&bytes+size>3000000)flush();batch.upserts.push(item);bytes+=size}
    flush();return batches;
  }
  async function pushServerBackup(){
    if(backupSnapshot===null||!aiServerState.authenticated)return;
    if(backupRunning){scheduleServerBackup();return}
    backupRunning=true;
    try{
      // Only explicitly saved work may leave the browser, including after re-login.
      const stored=localStorage.getItem(KEYS.data);
      if(stored===null)return;
      const saved=JSON.parse(stored);
      if(!saved||typeof saved!=="object"||Array.isArray(saved))return;
      const fingerprints=Object.fromEntries(Object.entries(saved).map(([date,topic])=>[date,backupFingerprint(topic)]));
      const upserts=Object.keys(fingerprints).filter(date=>backupSnapshot[date]!==fingerprints[date]).map(date=>({date,topic:saved[date]}));
      const deletes=Object.keys(backupSnapshot).filter(date=>!(date in fingerprints));
      for(const body of backupBatches(upserts,deletes,fingerprints)){
        const response=await timedFetch("/api/talkflow/admin-topics/",{method:"PUT",credentials:"same-origin",headers:{"content-type":"application/json","x-talkflow-request":"app"},body:JSON.stringify(body)});
        if(response.status===401){handleSessionExpired();return}
        if(!response.ok)throw new Error(`HTTP ${response.status}`);
        for(const item of body.upserts)backupSnapshot[item.date]=fingerprints[item.date];
        for(const date of body.deletes)delete backupSnapshot[date];
      }
      backupFailureShown=false;
    }catch{
      if(!backupFailureShown){backupFailureShown=true;notify("서버 백업에 실패했습니다. 이 컴퓨터에는 저장되어 있고, 다음 저장 때 다시 시도합니다.",true)}
    }finally{backupRunning=false}
  }
  // Returns how many topics came from the server, or null when the backup could not be read.
  async function restoreServerBackup(force=false){
    if(!aiServerState.authenticated){backupSnapshot=null;return null}
    // Logging in again on an open screen: send whatever changed while the session was expired.
    if(backupSnapshot!==null&&!force){backupFailureShown=false;scheduleServerBackup();return 0}
    if(dirty)return null;
    try{
      const response=await timedFetch("/api/talkflow/admin-topics/",{credentials:"same-origin",headers:{"x-talkflow-request":"app"}});
      if(response.status===401){handleSessionExpired();return null}
      if(!response.ok)return null;
      const payload=await response.json().catch(()=>null);
      if(dirty||!Array.isArray(payload?.topics))return null;
      const rows=payload.topics,snapshot={},restored=[];
      for(const row of rows){
        if(!row?.topic||typeof row.topic!=="object"||row.topic.date!==row.date)continue;
        snapshot[row.date]=backupFingerprint(row.topic);
        const local=topics[row.date];
        if(!local||String(row.topic.updatedAt||"")>String(local.updatedAt||"")){topics[row.date]=row.topic;restored.push(row.date)}
      }
      backupSnapshot=snapshot;
      if(restored.length){topics=migrateTopicMap(topics);if(!topics[activeDate])activeDate=Object.keys(topics).sort()[0]||today();saveTopics(`서버 백업에서 ${restored.length}개 토픽을 불러왔습니다.`,{preserveDraft:true})}
      else scheduleServerBackup();
      return restored.length;
    }catch{return null}
  }
  // Each document writes only its own draft, including when opened by duplicating a tab.
  const draftOwner=crypto.randomUUID();
  const draftPrefix=KEYS.drafts+":";
  const ownDraftKey=date=>draftPrefix+draftOwner+":"+date;
  const topicVersion=topic=>topic?{id:topic.id,updatedAt:topic.updatedAt??null}:null;
  let directSavePending=false;
  async function saveDirectTopic(prepare){
    if(directSavePending)return;
    const date=activeDate,topic=topics[date];
    if(!topic)return;
    const write=()=>{
      if(activeDate!==date||topics[date]!==topic)return;
      const stored=JSON.parse(localStorage.getItem(KEYS.data)||"{}");
      if(JSON.stringify(stored[date])!==JSON.stringify(savedTopicBase[date])){
        notify("다른 탭에서 먼저 저장했습니다. 최신 저장본은 그대로 두었고, 이 탭의 편집은 초안으로 남아 있습니다.",true);
        return;
      }
      const message=prepare(topic);
      topic.updatedAt=new Date().toISOString();
      dirty=true;
      saveTopics(message,{snapshot:{...stored,[date]:topic},editedTopicDate:date});
    };
    directSavePending=true;
    try{
      if(navigator.locks)await navigator.locks.request(KEYS.data,write);
      else write();
    }catch(error){notify(`저장 실패: ${error.message}`,true)}
    finally{directSavePending=false}
  }
  function saveDraft(){
    if(!dirty)return;
    try{localStorage.setItem(ownDraftKey(activeDate),JSON.stringify({activeDate,topic:topics[activeDate],baseVersion:topicVersion(savedTopicBase[activeDate]),savedAt:new Date().toISOString()}))}
    catch{notify("초안을 이 브라우저에 임시 저장하지 못했습니다. 창을 닫기 전에 내용을 보관해 주세요.",true)}
  }
  function readDraft(key){
    const draft=loadRecord(key),date=draft?.activeDate;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date||"")||!draft.topic||draft.topic.date!==date||!draft.topic.id)return null;
    return draft;
  }
  function draftEntries(){
    try{
      return Object.keys(localStorage).filter(key=>key===KEYS.drafts||key.startsWith(draftPrefix))
        .map(key=>({key,draft:readDraft(key)})).filter(entry=>entry.draft)
        .sort((a,b)=>String(b.draft.savedAt||"").localeCompare(String(a.draft.savedAt||"")));
    }catch{return[]}
  }
  function clearSavedDraft(editedDate){
    if(!editedDate)return;
    const key=ownDraftKey(editedDate),draft=readDraft(key);
    if(draft&&topics[editedDate]?.id===draft.topic.id)localStorage.removeItem(key);
  }
  function renderDraftRecovery(){
    const button=$("#recover-topic-draft"),select=$("#topic-draft-choice"),selected=select.value;
    const entries=dirty||view==="print"||view==="poster"?[]:draftEntries();
    select.replaceChildren(...entries.map(({key,draft},index)=>{
      const time=Date.parse(draft.savedAt||"");
      return new Option(draft.activeDate+" · "+(Number.isFinite(time)?new Date(time).toLocaleTimeString("ko-KR"):"이전 초안")+" · "+(index+1),key);
    }));
    if(entries.some(entry=>entry.key===selected))select.value=selected;
    select.hidden=entries.length<2;
    button.hidden=entries.length===0;
    $("#download-topic-draft").hidden=entries.length===0;
    button.textContent=entries.length===1?entries[0].draft.activeDate+" 임시 저장 복구":"선택한 임시 저장 복구";
  }
  function recoverTopicDraft(){
    const draft=readDraft($("#topic-draft-choice").value);
    if(!draft||dirty){renderDraftRecovery();return;}
    const localSaved=loadRecord(KEYS.data)[draft.activeDate];
    const previous=topics[draft.activeDate];
    const baseChanged=Object.hasOwn(draft,"baseVersion")&&JSON.stringify(draft.baseVersion)!==JSON.stringify(topicVersion(localSaved));
    if(baseChanged||[previous,localSaved].some(topic=>topic&&(topic.id!==draft.topic.id||String(topic.updatedAt||"")>String(draft.topic.updatedAt||draft.savedAt||"")))){
      notify("최신 저장본은 그대로 유지했습니다. 이전 초안은 내려받을 수 있습니다.",true);return;
    }
    topics[draft.activeDate]=draft.topic;
    activeDate=draft.activeDate;dirty=true;
    navigateTo({section:"topics",view:"month",month:activeDate.slice(0,7),date:activeDate,tab:"review"});
    drawerDate="";view="admin";render();
    notify("임시 저장한 편집을 복구했습니다. 내용을 확인한 뒤 저장해 주세요.");
  }
  function loadRecord(key){try{return JSON.parse(localStorage.getItem(key)||"{}")}catch{return{}}}
  function articleHistoryFor(date){const entries=loadRecord(KEYS.articleHistory)[String(date||"").slice(0,7)];return(Array.isArray(entries)?entries:[]).map(normalizeArticleSource).filter(Boolean)}
  function allArticleHistory(date){const target=String(date||"").slice(0,7),records=loadRecord(KEYS.articleHistory),entries=Object.entries(records).filter(([month])=>/^\d{4}-\d{2}$/.test(month)).sort(([left],[right])=>left===target?-1:right===target?1:right.localeCompare(left)).flatMap(([,items])=>Array.isArray(items)?items:[]).map(normalizeArticleSource).filter(Boolean),seen=new Set;return entries.filter(item=>{const key=item.url||item.titleKey;if(!key||seen.has(key))return false;seen.add(key);return true}).slice(0,240)}
  function mergeArticleHistory(incoming){if(!incoming||typeof incoming!=="object"||Array.isArray(incoming))return;const current=loadRecord(KEYS.articleHistory),next={...current};for(const [month,items] of Object.entries(incoming)){if(!/^\d{4}-\d{2}$/.test(month)||!Array.isArray(items))continue;const seen=new Set,merged=[...(Array.isArray(current[month])?current[month]:[]),...items].map(normalizeArticleSource).filter(Boolean).filter(item=>{const key=item.url||item.titleKey;if(!key||seen.has(key))return false;seen.add(key);return true});next[month]=merged.slice(-120)}localStorage.setItem(KEYS.articleHistory,JSON.stringify(next))}
  function rememberArticleSource(date,source){const normalized=normalizeArticleSource(source);if(!normalized)return;const month=String(date||"").slice(0,7),records=loadRecord(KEYS.articleHistory),existing=allArticleHistory(date);if(existing.some(item=>item.url===normalized.url||item.titleKey&&normalized.titleKey&&item.titleKey===normalized.titleKey))return;records[month]=[...articleHistoryFor(date),normalized].slice(-120);localStorage.setItem(KEYS.articleHistory,JSON.stringify(records))}
  function pageOneReference(topic){const titleEn=String(topic?.titleEn||topic?.page1?.title?.en||topic?.topicPlan?.titleEn||topic?.title?.en||"").trim(),titleKo=String(topic?.titleKo||topic?.page1?.title?.ko||topic?.topicPlan?.titleKo||topic?.title?.ko||"").trim(),premise=String(topic?.premise||topic?.topicPlan?.page1Premise||topic?.page1?.story?.en||(topic?.page1?.randomQuestions||[]).join(" ")||"").trim();return titleEn?{date:String(topic?.date||""),titleEn:titleEn.slice(0,180),titleKo:titleKo.slice(0,180),premise:premise.slice(0,500)}:null}
  function allPageOneHistory(date){const target=String(date||"").slice(0,7),records=loadRecord(KEYS.pageOneHistory),entries=Object.entries(records).filter(([month])=>/^\d{4}-\d{2}$/.test(month)&&(!target||month<=target)).sort(([left],[right])=>right.localeCompare(left)).flatMap(([,items])=>Array.isArray(items)?items:[]).map(pageOneReference).filter(Boolean),seen=new Set;return entries.filter(item=>{const key=item.titleEn.toLowerCase();if(seen.has(key))return false;seen.add(key);return true}).slice(0,240)}
  function mergePageOneHistory(incoming){if(!incoming||typeof incoming!=="object"||Array.isArray(incoming))return;const current=loadRecord(KEYS.pageOneHistory),next={...current};for(const [month,items] of Object.entries(incoming)){if(!/^\d{4}-\d{2}$/.test(month)||!Array.isArray(items))continue;const seen=new Set,merged=[...(Array.isArray(current[month])?current[month]:[]),...items].map(pageOneReference).filter(Boolean).filter(item=>{const key=item.titleEn.toLowerCase();if(seen.has(key))return false;seen.add(key);return true});next[month]=merged.slice(-120)}localStorage.setItem(KEYS.pageOneHistory,JSON.stringify(next))}
  function rememberPageOneTitle(topic){const normalized=pageOneReference(topic);if(!normalized)return;const month=normalized.date.slice(0,7),records=loadRecord(KEYS.pageOneHistory),existing=allPageOneHistory(normalized.date);if(existing.some(item=>item.titleEn.toLowerCase()===normalized.titleEn.toLowerCase()))return;records[month]=[...(Array.isArray(records[month])?records[month]:[]),normalized].slice(-120);localStorage.setItem(KEYS.pageOneHistory,JSON.stringify(records))}
  function preserveVersion(topic){
    const versions=loadRecord(KEYS.versions),list=versions[topic.id]||[];
    versions[topic.id]=[{savedAt:new Date().toISOString(),topic:clone(topic)},...list].slice(0,5);
    localStorage.setItem(KEYS.versions,JSON.stringify(versions));
  }
  function notify(message,isError=false){const el=$("#notice");if(!el)return;el.textContent=message;el.className=`notice show${isError?" error":""}`;clearTimeout(notify.handle);notify.handle=setTimeout(()=>el.className="notice",Math.min(12000,Math.max(3400,String(message).length*90)))}
  function monthPrefix(){return `${cursor.getFullYear()}-${String(cursor.getMonth()+1).padStart(2,"0")}`}
  function monthFile(kind="json"){return `thebox-talkflow-${monthPrefix()}${kind==="viewer"?"-viewer.html":".json"}`}
  function current(){return topics[activeDate]}
  function hasV43HandoutShape(topic){return topic?.topicVersion==="topic-v4.3"&&topic?.page1&&topic?.page2?.template==="ARTICLE"&&typeof topic.page1.title?.en==="string"&&typeof topic.page2.title==="string"}
  function isApprovedHistoricalV43Topic(topic){return hasV43HandoutShape(topic)&&topic?.quality?.status==="approved"&&!["running","failed","interrupted"].includes(topic.operatorStatus?.generationStatus)}
function canPreviewTopic(topic){if(!topic||["running","failed","interrupted"].includes(topic.operatorStatus?.generationStatus))return false;return isApprovedHistoricalV43Topic(topic)||!topic.generatedConversation||topic.generationEngine===TopicV4.VERSION&&TopicV4.evaluate(topic).ready||topic.generationEngine===Simple.VERSION&&Simple.evaluate(topic,Object.values(topics)).ready||topic.generationEngine===Generation.VERSION&&Generation.evaluate(topic,Object.values(topics)).ready}
  function operationConfig(){
    const knownHolidays=["2026-08-15","2026-08-17","2026-09-24","2026-09-25","2026-09-26","2026-10-03","2026-10-05","2026-10-09"];
    return{weekdays:settings.operatingWeekdays||[1,4],included:settings.additionalDates||[],excluded:[...(settings.excludedDates||[]),...(settings.excludePublicHolidays?knownHolidays:[])]}
  }
  function operatingDatesFor(prefix){const config=operationConfig(),scheduled=window.TalkFlowSessions.operatingDates(prefix,config.weekdays,config.excluded);return[...new Set([...scheduled,...config.included.filter(date=>date.startsWith(prefix)&&!config.excluded.includes(date))])].sort()}
  function operatingDates(){return operatingDatesFor(monthPrefix())}
  function lifecycleState(topic){
    if(!topic)return{key:"empty",label:"미작성",action:"토픽 만들기"};
    if(topic.operatorStatus?.generationStatus==="failed")return{key:"generation-failed",label:"생성 실패",action:"실패 확인"};
    if(topic.operatorStatus?.generationStatus==="interrupted")return{key:"generation-failed",label:"생성 중단",action:"복구하기"};
    if(!isApprovedHistoricalV43Topic(topic)&&![TopicV4.VERSION,Simple.VERSION].includes(topic.generationEngine)&&Generation.isLegacyOrInvalidDraft(topic))return{key:"invalid",label:"이전 형식",action:"내용 보기"};
    if(topic.operatorStatus?.generationStatus==="running")return{key:"draft",label:"생성 중",action:"진행 보기"};
    if(topic.quality?.status==="approved")return{key:"approved",label:"승인 완료",action:"미리보기"};
    if(canPreviewTopic(topic))return{key:"print-ready",label:"승인 가능",action:"검수하기"};
    return{key:"review",label:"검수 필요",action:"검수하기"};
  }
  function workState(topic){const state=lifecycleState(topic);return[state.key,state.label]}

  function validateTopic(topic,allTopics=topics){
    const issues=[];
    if(!topic||typeof topic!=="object")return{status:"regenerate",score:0,issues:["토픽 데이터가 객체가 아닙니다."]};
    if(topic.generationEngine===TopicV4.VERSION){
      const evaluation=TopicV4.evaluate(topic),messages=evaluation.issues.map(item=>`${item.id} · ${item.location}: ${item.message}`);
      return{status:evaluation.ready?"approved":"regenerate",score:evaluation.ready?100:Math.max(0,100-messages.length*10),issues:messages,evaluation};
    }
    if(topic.generationEngine===Simple.VERSION){
      const evaluation=Simple.evaluate(topic,Object.values(allTopics)),messages=evaluation.issues.map(item=>`${item.id} · ${item.location}: ${item.message}`);
      return{status:evaluation.ready?"approved":"regenerate",score:evaluation.ready?100:Math.max(0,100-messages.length*10),issues:messages,evaluation};
    }
    if(topic.generationEngine===Generation.VERSION){
      const evaluation=Generation.evaluate(topic,Object.values(allTopics)),messages=evaluation.issues.map(item=>`${item.id} · ${item.location}: ${item.message}`);
      return{status:evaluation.ready?"approved":"regenerate",score:evaluation.ready?100:Math.max(0,100-messages.length*10),issues:messages,evaluation};
    }
    if(topic.generatedConversation){
      return{status:"regenerate",score:0,issues:["generationEngine: 구형 v1 fallback 또는 지원하지 않는 자동 생성 초안입니다."],evaluation:{ready:false,statuses:{structure:"fail",content:"fail",speaking:"fail"}}};
    }
    const required=["id","date","title","hook","goal","smallTalk","quickActivity","easyEntry","mainDiscussion","midGame","usefulPhrases","finalRound","leaderNotes"];
    required.forEach(key=>{if(!topic[key])issues.push(`필수 섹션 누락: ${key}`)});
    if(topic.smallTalk?.length!==3)issues.push("Small Talk은 정확히 3개여야 합니다.");
    if(topic.easyEntry?.length!==3)issues.push("Easy Entry는 정확히 3개여야 합니다.");
    if(topic.mainDiscussion?.length!==4)issues.push("Main Discussion은 정확히 4개여야 합니다.");
    if(topic.usefulPhrases?.length!==3)issues.push("Useful Phrases는 정확히 3개여야 합니다.");
    [...(topic.easyEntry||[]),...(topic.mainDiscussion||[])].forEach((q,i)=>{
      if(!q.questionEn||!q.questionKo||!q.starter)issues.push(`질문 ${i+1}의 영문·한글·Starter가 비어 있습니다.`);
    });
    (topic.mainDiscussion||[]).forEach((q,i)=>{
      if(!q.exampleFollowUp||!q.deeperFollowUp)issues.push(`Main Discussion ${i+1}의 후속 질문이 누락되었습니다.`);
    });
    [topic.quickActivity,topic.midGame].forEach((activity,i)=>{
      if(!activity?.type||!activity?.titleEn||!activity?.instructionEn)issues.push(`${i?"Mid-game":"Quick Activity"} 설명이 불완전합니다.`);
      if(!Array.isArray(activity?.options)||activity.options.length<2)issues.push(`${i?"Mid-game":"Quick Activity"} 선택지가 부족합니다.`);
    });
    const text=JSON.stringify(topic).toLowerCase();
    BAD_ENGLISH.forEach(term=>{if(text.includes(term))issues.push(`부자연스러운 영어 표현 감지: ${term}`)});
    SENSITIVE.forEach(term=>{if(text.includes(term))issues.push(`민감 소재 검토 필요: ${term}`)});
    Object.values(allTopics).forEach(other=>{if(other.date!==topic.date&&other.id===topic.id)issues.push("중복 ID가 있습니다.")});
    const normalizedTitle=(topic.title?.en||"").toLowerCase().replace(/[^a-z0-9]/g,"");
    Object.values(allTopics).forEach(other=>{if(other.date!==topic.date&&(other.title?.en||"").toLowerCase().replace(/[^a-z0-9]/g,"")===normalizedTitle)issues.push("월간 제목이 중복됩니다.")});
    if(topic.conversationFlow)issues.push(...window.TalkFlowConversation.issues(topic.conversationFlow));
    if(topic.sessionOne||topic.sessionTwo){
      issues.push(...window.TalkFlowSessions.diagnostics(topic).map(item=>`${item.location}: ${item.message}`));
      issues.push(...window.TalkFlowSessions.speakingDiagnostics(topic).map(item=>`${item.location}: ${item.message}`));
    }
    const score=Math.max(0,100-issues.length*9);
    return{status:issues.length===0?"approved":issues.length<=3?"review":"regenerate",score,issues:[...new Set(issues)]};
  }
  function validateAll(){Object.values(topics).forEach(t=>{const result=validateTopic(t);t.quality={status:result.status==="approved"?"approved":"review",score:result.score,issues:result.issues}});saveTopics("월간 품질검사를 완료했습니다.")}

  function render(){
    if(aiServerState.authenticated&&topicViewsMonth!==monthPrefix())void loadManagerTopicViews();
    document.body.classList.toggle("drawer-open",Boolean(drawerDate));
    $("#month-label").textContent=new Intl.DateTimeFormat("ko-KR",{year:"numeric",month:"long"}).format(cursor);
    renderList();
    $(".app-shell").classList.toggle("wide-mode",view==="prepare"||view==="print"||view==="poster");
    $("#calendar-view").innerHTML=view==="prepare"?renderPreparationWorkspace():"";
    $("#topic-view").innerHTML=view==="topic"?renderTopicView(current()):"";
    $("#admin-view").innerHTML=view==="admin"?renderAdmin(current()):"";
    $("#print-view").innerHTML=view==="print"?renderPrintCollection():"";
    $("#poster-view").innerHTML=view==="poster"?renderMonthlyPoster():"";
    $("#calendar-view").hidden=view!=="prepare";
    $("#topic-view").hidden=view!=="topic";$("#admin-view").hidden=view!=="admin";
    $("#print-view").hidden=view!=="print";
    $("#poster-view").hidden=view!=="poster";
    syncPosterPrintPage();
    document.querySelectorAll(".tab").forEach(button=>{const active=button.dataset.view==="prepare"&&view==="prepare";button.classList.toggle("is-active",active);button.setAttribute("aria-current",active?"page":"false")});
    updateDocumentTitle();
    renderDraftRecovery();
    bindDynamic();
    if(view==="poster")requestAnimationFrame(()=>{setPosterGridRows();fitPosterPhrases()});
  }
  function monthValue(){return monthPrefix()}
  function routeFromState(){
    if(view==="poster")return{section:"poster",month:monthValue()};
    if(view==="print")return{section:"print",date:activeDate};
    if($("#settings-dialog")?.open)return{section:"settings",panel:settingsPanel};
    const route={section:"topics",view:prepareMode,month:monthValue()};
    const date=drawerDate||(["admin","topic"].includes(view)?activeDate:"");
    if(date){route.date=date;route.tab=view==="topic"?"topic":"review";if(route.tab==="topic")route.page=previewPage}
    return route;
  }
  function normalizeRoute(input){
    const nowMonth=monthValue(),route={section:["topics","print","poster","settings"].includes(input.section)?input.section:"topics"};
    if(route.section==="print"){if(/^\d{4}-\d{2}-\d{2}$/.test(input.date||"")&&(topics[input.date]||input.published)){route.date=input.date;route.published=Boolean(input.published);route.copies=printCopies(input.copies);return route}return{section:"topics",view:"tasks",month:nowMonth}}
    if(route.section==="poster"){route.month=/^\d{4}-\d{2}$/.test(input.month||"")?input.month:nowMonth;return route}
    if(route.section==="settings"){route.panel=["ai","gist","schedule","print","data"].includes(input.panel)?input.panel:"ai";return route}
    const legacyView={prepare:"tasks",admin:"month",student:"month",leader:"month"}[input.view],validMonth=/^\d{4}-\d{2}$/.test(input.month||"")?input.month:nowMonth;
    route.view=["tasks","month","calendar"].includes(input.view)?input.view:legacyView||"tasks";route.month=validMonth;
    const validDate=/^\d{4}-\d{2}-\d{2}$/.test(input.date||"")&&(topics[input.date]||operatingDatesFor(validMonth).includes(input.date));
    if(validDate){route.date=input.date;route.tab=input.tab==="review"?"review":"topic";if(route.tab==="topic")route.page=["1","2"].includes(String(input.page))?String(input.page):"1"}
    return route;
  }
  function parseRouteFromUrl(){const params=new URLSearchParams(location.search),legacy=params.get("view");return normalizeRoute({section:params.get("section")||(legacy==="batch"||legacy==="print"?"print":"topics"),view:legacy||"tasks",month:params.get("month"),date:params.get("date"),tab:params.get("tab")||({admin:"review",student:"student",leader:"leader"}[legacy]),page:params.get("page"),panel:params.get("panel"),role:params.get("role"),published:params.get("published")==="1",copies:params.get("copies")})}
  function routeUrl(route){const url=new URL(location.pathname,location.origin),params=url.searchParams;params.set("section",route.section);if(route.section==="topics"){params.set("view",route.view);params.set("month",route.month);if(route.date){params.set("date",route.date);params.set("tab",route.tab);if(route.page)params.set("page",route.page)}}else if(route.section==="poster")params.set("month",route.month);else if(route.section==="settings")params.set("panel",route.panel);else if(route.date){params.set("date",route.date);if(route.published){params.set("published","1");params.set("copies",String(printCopies(route.copies)))}}return url}
  function applyRoute(route){
    const normalized=normalizeRoute(route),previousDrawerDate=drawerDate;isRestoringRoute=true;
    if(normalized.section!=="settings"&&$("#settings-dialog")?.open)$("#settings-dialog").close();
    if(normalized.section==="topics"){
      cursor=new Date(`${normalized.month}-01T12:00:00`);prepareMode=normalized.view;prepareFilter=history.state?.ui?.filter||prepareFilter;previewZoom=history.state?.ui?.zoom||previewZoom;drawerDate="";detailTab=normalized.tab||"review";previewPage=normalized.page||"1";
      if(normalized.date){activeDate=normalized.date;if(normalized.tab==="topic")view="topic";else{view="prepare";drawerDate=normalized.date}}
      else view="prepare";
    }else if(normalized.section==="print"){drawerDate="";activeDate=normalized.date;printDates=new Set([activeDate]);view="print"}else if(normalized.section==="poster"){cursor=new Date(`${normalized.month}-01T12:00:00`);drawerDate="";view="poster"}else{settingsPanel=normalized.panel;view="prepare";drawerDate=""}
    render();document.body.classList.toggle("drawer-open",Boolean(drawerDate));
    if(normalized.section==="settings")openSettingsDialog(false);
    requestAnimationFrame(()=>{scrollTo(0,history.state?.scrollY||0);const focusDate=!normalized.date&&(drawerReturnFocusDate||previousDrawerDate);if(focusDate){document.querySelector(`[data-drawer-date="${focusDate}"]`)?.focus();drawerReturnFocusDate=""}isRestoringRoute=false});return normalized;
  }
  function navigateTo(input,mode="push"){
    const route=normalizeRoute(input),url=routeUrl(route),current=`${location.pathname}${location.search}`,next=`${url.pathname}${url.search}`;
    const ui={filter:prepareFilter,zoom:previewZoom};history.replaceState({...history.state,talkflow:true,index:historyIndex,route:routeFromState(),scrollY:scrollY,ui},"",location.href);
    if(next===current&&mode==="push")mode="replace";
    if(mode==="push"){historyIndex+=1;history.pushState({talkflow:true,index:historyIndex,route,scrollY:0,ui},"",url)}else history.replaceState({...history.state,talkflow:true,index:historyIndex,route,scrollY:history.state?.scrollY||0,ui},"",url);
    applyRoute(route);notifyRoute(route);
  }
  function notifyRoute(route){const labels={tasks:"해야 할 일",month:"전체 월",calendar:"달력",topic:"오늘의 토픽",review:"내용 검수"};notify(route.section==="print"?"토픽 인쇄":route.section==="poster"?"월간 게시판 포스터":route.section==="settings"?"설정":labels[route.tab]||labels[route.view]||"토픽 준비")}
  function managerTopicTitle(topic){return String(topic?.title?.en||"Untitled topic")}
  function updateDocumentTitle(){const topic=topics[activeDate],month=`${cursor.getMonth()+1}월`,singlePrint=view==="print"&&topic,section=new URLSearchParams(location.search).get("section"),label=section==="settings"?"설정":view==="poster"?`${month} 게시판 포스터`:view==="topic"?`${managerTopicTitle(topic)||"토픽"} · 오늘의 토픽`:singlePrint?`${topic.date}_TheBox_Topic_${managerTopicTitle(topic)}`:drawerDate?`${managerTopicTitle(topic)||drawerDate} · 내용 검수`:prepareMode==="month"?`${month} 전체 월`:prepareMode==="calendar"?`${month} 달력`:"관리자";document.title=`${label} · TheBox Topic`}
  function renderList(){
    const prefix=monthPrefix(),entries=Object.values(topics).filter(t=>t.date.startsWith(prefix)).sort((a,b)=>a.date.localeCompare(b.date));
    $("#topic-list").innerHTML=entries.length?entries.map(t=>{
      const state=lifecycleState(t);
      return `<button class="topic-day ${t.date===activeDate?"is-active":""}" data-date="${t.date}"><time>${t.date.slice(8)}</time><span><strong>${esc(managerTopicTitle(t))}</strong></span><i class="status-pill ${state.key}">${state.label}</i></button>`;
    }).join(""):`<p class="ko">이 달에는 작성된 토픽이 없습니다.</p>`;
  }
  function weekday(date){return new Intl.DateTimeFormat("ko-KR",{weekday:"short",timeZone:"UTC"}).format(new Date(`${date}T12:00:00Z`))}
  function preparationDates(){return [...new Set([...operatingDates(),...Object.keys(topics).filter(date=>date.startsWith(monthPrefix()))])].sort()}
  function primaryAction(date,topic){const state=lifecycleState(topic),labels={"generation-failed":"문제 해결",review:"확인하기","print-ready":"승인하기",empty:"토픽 만들기",approved:"토픽 보기",invalid:"이전 형식 보기",draft:"진행 보기"};if(!topic)return `<button class="button primary" data-custom-date="${date}">${labels.empty}</button>`;if(topic.operatorStatus?.generationStatus==="interrupted")return `<button class="button primary" data-action="regenerate-v2">다시 생성</button><button class="button secondary" data-open="${date}:admin">초안 보기</button>`;const target=state.key==="approved"?"topic":"admin";return `<button class="button ${state.key==="approved"?"secondary":"primary"}" data-open="${date}:${target}">${labels[state.key]||"확인하기"}</button>`}
  function preparationRow(date,className="task-row"){const topic=topics[date],state=lifecycleState(topic);return `<article class="${className} ${state.key}" data-drawer-date="${date}" tabindex="0"><time><b>${Number(date.slice(5,7))}/${Number(date.slice(8))}</b><span>${weekday(date)}</span></time><div class="preparation-topic"><strong>${topic?esc(managerTopicTitle(topic)):"아직 토픽이 없습니다"}</strong></div><span class="status-pill ${state.key}">${state.label}</span><div class="row-primary">${primaryAction(date,topic)}</div></article>`}
  function taskPriority(date){const state=lifecycleState(topics[date]),rank={"generation-failed":0,review:1,"print-ready":2,empty:4,draft:1,invalid:5,approved:9}[state.key]??8,todayTime=new Date(`${today()}T12:00:00`).getTime(),distance=Math.abs(new Date(`${date}T12:00:00`).getTime()-todayTime);return[rank,distance,date]}
  function comparePriority(a,b){const left=taskPriority(a),right=taskPriority(b);return left[0]-right[0]||left[1]-right[1]||left[2].localeCompare(right[2])}
  function weekDates(){const now=new Date(`${today()}T12:00:00`),start=new Date(now);start.setDate(now.getDate()-((now.getDay()+6)%7));const end=new Date(start);end.setDate(start.getDate()+7);return operatingDates().filter(date=>{const value=new Date(`${date}T12:00:00`);return value>=start&&value<end})}
  function renderPrepareViews(){return `<nav class="workspace-views" aria-label="토픽 준비 화면"><button class="${prepareMode==="tasks"?"is-active":""}" data-prepare-mode="tasks" aria-pressed="${prepareMode==="tasks"}">토픽 준비</button><button class="${prepareMode==="month"?"is-active":""}" data-prepare-mode="month" aria-pressed="${prepareMode==="month"}">전체 월 보기</button><button class="${prepareMode==="calendar"?"is-active":""}" data-prepare-mode="calendar" aria-pressed="${prepareMode==="calendar"}">달력 보기</button></nav>`}
  function weekStatus(date){const state=lifecycleState(topics[date]),complete=state.key==="approved";return `<div class="week-status ${state.key}"><time>${weekday(date)}</time><span aria-hidden="true"></span><strong>${complete?"준비 완료":state.label}</strong></div>`}
  function renderTaskHome(){const all=operatingDates(),actionable=all.filter(date=>lifecycleState(topics[date]).key!=="approved").sort(comparePriority),shown=actionable.slice(0,8),missing=all.filter(date=>!topics[date]),week=weekDates(),weekDone=week.length&&week.every(date=>lifecycleState(topics[date]).key==="approved"),published=Object.values(topics).filter(topic=>topic?.date?.startsWith(monthValue()));if(!published.length){const first=shown[0]||all[0];return `<div class="task-home manager-zero-state"><section class="manager-zero-hero"><div><p class="eyebrow">TOPIC SYSTEM · V4.3</p><h2>새 토픽 기준으로<br>이번 달을 시작하세요</h2><p>이전 토픽은 초기화되었습니다. 첫 장은 대화형 토픽, 두 번째 장은 고정 Article 형식으로 만들어집니다.</p><div class="manager-zero-actions">${first?`<button class="button primary" data-auto-date="${first}">첫 토픽 만들기</button>`:""}<button class="button secondary" data-prepare-mode="calendar">달력에서 날짜 선택</button></div></div><div class="manager-page-map" aria-label="새 토픽 구성"><article><span>01</span><b>CONVERSATION</b><strong>Story 또는 Random</strong><small>말하기 중심 첫 번째 장</small></article><article><span>02</span><b>ARTICLE</b><strong>Read &amp; Discuss</strong><small>읽기와 의견 중심 두 번째 장</small></article></div></section></div>`}return `<div class="task-home"><section class="task-section"><header><div><p class="eyebrow">ACTION</p><h2>지금 확인할 것 <span>${actionable.length}건</span></h2></div></header><div class="task-list">${shown.length?shown.map(date=>preparationRow(date)).join(""):`<p class="empty-task">지금 확인할 항목이 없습니다.</p>`}</div>${missing.length>shown.filter(date=>!topics[date]).length?`<button class="text-action" data-show-missing>미작성 ${missing.length}건 전체 월에서 보기</button>`:""}</section><section class="this-week"><header><div><p class="eyebrow">THIS WEEK</p><h2>이번 주</h2></div></header>${weekDone?`<p class="week-complete">이번 주 토픽 준비가 모두 끝났습니다.</p>`:`<div class="week-status-list">${week.length?week.map(weekStatus).join(""):`<p class="empty-task">이번 주 운영일 없음</p>`}</div>`}</section></div>`}
  function weekLabel(dates){const first=Number(dates[0].slice(8)),last=Number(dates.at(-1).slice(8));return`${cursor.getMonth()+1}월 ${first}일–${last}일`}
  function renderMonthList(){const filtered=operatingDates().filter(date=>{const key=lifecycleState(topics[date]).key;if(prepareFilter==="attention")return["generation-failed","review","print-ready","draft"].includes(key);if(prepareFilter==="missing")return key==="empty";if(prepareFilter==="approved")return key==="approved";if(prepareFilter==="legacy")return key==="invalid";return true}),groups=[];filtered.forEach(date=>{const value=new Date(`${date}T12:00:00`),week=Math.floor((value.getDate()+((new Date(`${monthPrefix()}-01T12:00:00`).getDay()+6)%7)-1)/7);(groups[week]??=[]).push(date)});return `<section class="compact-month"><div class="month-filters" aria-label="월 보기 필터">${[["all","전체"],["attention","확인 필요"],["missing","미작성"],["approved","승인 완료"],["legacy","이전 형식"]].map(([key,label])=>`<button class="${prepareFilter===key?"is-active":""}" data-month-filter="${key}">${label}</button>`).join("")}</div>${groups.filter(Boolean).map(dates=>`<section class="week-group"><h2>${weekLabel(dates)}</h2><div>${dates.map(date=>preparationRow(date,"month-row")).join("")}</div></section>`).join("")||'<p class="empty-task">조건에 맞는 운영일이 없습니다.</p>'}</section>`}
  function renderCompactCalendar(){const days=new Date(cursor.getFullYear(),cursor.getMonth()+1,0).getDate(),prefix=monthPrefix(),operation=new Set(operatingDates()),offset=(new Date(`${prefix}-01T12:00:00`).getDay()+6)%7,currentDate=today();return `<section class="calendar-workspace" aria-label="${cursor.getFullYear()}년 ${cursor.getMonth()+1}월 달력"><div class="weekday-row" aria-hidden="true">${["월","화","수","목","금","토","일"].map(day=>`<span>${day}</span>`).join("")}</div><section class="simple-month-grid">${Array.from({length:offset},()=>'<span aria-hidden="true"></span>').join("")}${Array.from({length:days},(_,index)=>{const date=`${prefix}-${String(index+1).padStart(2,"0")}`,topic=topics[date],state=lifecycleState(topic),available=operation.has(date),isEmpty=state.key==="empty",isToday=date===currentDate,isPastEmpty=isEmpty&&date<currentDate,matches=prepareFilter==="all"||(prepareFilter==="approved"&&state.key==="approved")||(prepareFilter==="attention"&&!isEmpty&&state.key!=="approved")||(prepareFilter==="missing"&&isEmpty),title=topic?managerTopicTitle(topic):"새 토픽 만들기",classes=["simple-calendar-cell",available?state.key:"off",isToday?"is-today":"",isPastEmpty?"is-past-empty":"",available&&!matches?"is-filter-muted":""].filter(Boolean).join(" ");return `<button class="${classes}" ${available?`data-drawer-date="${date}" aria-label="${date} ${esc(title)} ${state.label}"`:`disabled aria-label="${date} 휴무"`}><time>${index+1}${isToday?`<span class="calendar-today">오늘</span>`:""}</time>${available?(isEmpty?`<span class="calendar-create">+ 만들기</span>`:`<strong>${esc(title)}</strong><span class="calendar-state">${state.label}</span>`):`<span class="calendar-day-off">휴무</span>`}</button>`}).join("")}</section></section>`}
  function posterTopicFor(date){const topic=topics[date];return topic&&!topic.hidden&&topic.quality?.status==="approved"&&topic.operatorStatus?.generationStatus!=="failed"?topic:null}
  function posterTopicColor(topic){const category=String(topic?.page1?.category||topic?.topicPlan?.category||"").toUpperCase();return POSTER_CATEGORY_COLORS[category]||"#2F6F4F"}
  function posterPhrase(topic){
    const provided=String(topic?.posterPhrase||"").trim();
    if(provided)return provided;
    const title=String(topic?.page1?.title?.en||topic?.title?.en||"").trim();
    if(!title)return"Today’s conversation";
    const question=/[?]$/.test(title),words=title.replace(/[?!.,:;]+$/," ").replace(/^should\s+/i,"").split(/\s+/).filter(Boolean);
    return `${words.slice(0,6).join(" ")}${question?"?":""}`;
  }
  function renderMonthlyPoster(){
    const year=cursor.getFullYear(),month=cursor.getMonth(),firstWeekday=new Date(year,month,1).getDay(),daysInMonth=new Date(year,month+1,0).getDate(),numRows=Math.ceil((firstWeekday+daysInMonth)/7),monthName=new Intl.DateTimeFormat("en-US",{month:"long"}).format(new Date(year,month,1)),totalCells=numRows*7;
    const calendarCells=Array.from({length:totalCells},(_,index)=>{
      const day=index-firstWeekday+1;
      if(day<1||day>daysInMonth)return'<div class="poster-cell poster-empty" aria-hidden="true"></div>';
      const date=`${year}-${String(month+1).padStart(2,"0")}-${String(day).padStart(2,"0")}`,topic=posterTopicFor(date);
      return `<article class="poster-cell"><time datetime="${date}">${day}</time>${topic?`<div class="poster-topic-line"><i class="poster-category-dot" style="background:${posterTopicColor(topic)}" aria-hidden="true"></i><p class="poster-q">${esc(posterPhrase(topic))}</p></div>`:""}</article>`;
    }).join("");
    return `<section class="poster-shell" aria-label="${monthName} ${year} monthly poster"><div class="poster-toolbar"><button class="button secondary" data-action="poster-back">← 월간 토픽으로</button><span>B4 가로 · 승인 완료 토픽</span><button class="button primary" data-action="poster-print">PDF 저장 / 인쇄</button></div><div class="poster-preview-canvas"><article class="poster-page"><header class="poster-header"><h1><span>${monthName}</span> <b>${year}</b></h1><strong>THE BOX TOPIC</strong></header><div class="poster-weekdays" aria-label="weekdays">${["SUN","MON","TUE","WED","THU","FRI","SAT"].map(day=>`<span>${day}</span>`).join("")}</div><section class="poster-grid" aria-label="${monthName} ${year} calendar">${calendarCells}</section><footer class="poster-footer"><b>B</b><span>THE BOX</span></footer></article></div></section>`;
  }
  function setPosterGridRows(){
    const grid=document.querySelector(".poster-grid");
    if(!grid)return;
    const year=cursor.getFullYear(),month=cursor.getMonth();
    const firstWeekday=new Date(year,month,1).getDay();
    const daysInMonth=new Date(year,month+1,0).getDate();
    const numRows=Math.ceil((firstWeekday+daysInMonth)/7);
    grid.style.gridTemplateRows=`repeat(${numRows}, 1fr)`;
  }
  function fitPosterPhrases(){
    document.querySelectorAll(".poster-q").forEach(el=>{
      let size=16.5;
      const minSize=11;
      el.style.fontSize="";
      while(el.scrollHeight>el.clientHeight&&size>minSize){
        size-=0.5;
        el.style.fontSize=`${size}px`;
      }
    });
  }
  function syncPosterPrintPage(){
    const id="poster-print-page-size",existing=document.getElementById(id);
    if(view!=="poster"){
      existing?.remove();
      document.body.classList.remove("poster-print-mode");
      return;
    }
    const style=existing||document.head.appendChild(document.createElement("style"));
    style.id=id;
    style.textContent="@page{size:364mm 257mm;margin:0}";
    document.body.classList.add("poster-print-mode");
  }
  function renderDateDrawer(){if(!drawerDate)return"";const topic=topics[drawerDate],state=lifecycleState(topic);return `<div class="drawer-backdrop" data-drawer-close></div><aside class="date-drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title"><header><button class="drawer-back" data-drawer-close>← ${cursor.getMonth()+1}월 전체 월</button><button class="icon-button" data-drawer-close aria-label="닫기">×</button></header><div class="drawer-title"><span>${drawerDate} · ${weekday(drawerDate)}</span><h2 id="drawer-title">${topic?esc(managerTopicTitle(topic)):"아직 토픽이 없습니다"}</h2><span class="status-pill ${state.key}">${state.label}</span></div>${topic?`<nav class="drawer-tabs" aria-label="토픽 화면"><button class="is-active" data-open="${drawerDate}:admin">내용 검수</button><button data-open="${drawerDate}:topic" ${canPreviewTopic(topic)?"":"disabled"}>오늘의 토픽</button></nav><section class="drawer-summary"><h3>${topic.operatorStatus?.generationStatus==="interrupted"?"생성이 중단되었습니다.":state.key==="generation-failed"?"생성 문제를 해결해 주세요":state.key==="approved"?"멤버에게 보여줄 토픽이 준비됐습니다.":"내용을 확인해 주세요"}</h3><p>${topic.operatorStatus?.generationStatus==="interrupted"?"이전 생성 작업이 완료되지 않았습니다. 작성 중이던 상태는 보존되어 있습니다.":state.key==="generation-failed"?"실패한 부분만 다시 생성하거나 AI 설정을 확인할 수 있습니다.":state.key==="approved"?"오늘의 토픽 한 화면과 인쇄 자료가 같은 승인 데이터를 사용합니다.":"확인 항목을 검토한 뒤 승인할 수 있습니다."}</p>${primaryAction(drawerDate,topic)}</section>`:`<section class="drawer-create"><h3>토픽을 준비하세요</h3><p>최근 주제와 이번 달 구성을 보고 새로운 토픽을 자동으로 만듭니다.</p><button class="button primary" data-auto-date="${drawerDate}">자동으로 만들기</button><span>직접 원하는 주제가 있나요?</span><button class="button secondary" data-guided-date="${drawerDate}">직접 주제 지정</button></section>`}</aside>`}
  function renderPreparationWorkspace(){const dates=operatingDates(),counts=dates.reduce((acc,date)=>{const key=lifecycleState(topics[date]).key;acc[key]=(acc[key]||0)+1;return acc},{}),attention=dates.length-(counts.approved||0)-(counts.empty||0),filterChip=(key,label,count)=>`<button class="status-filter-chip ${prepareFilter===key?"is-active":""}" type="button" data-status-filter="${key}" data-month-filter="${prepareFilter===key?"all":key}" aria-pressed="${prepareFilter===key}"><i aria-hidden="true"></i><span>${label}</span><b>${count}</b></button>`;return `<header class="workspace-heading compact-heading"><div class="product-intro"><h1>이번 달 토픽 운영</h1></div><div class="month-title"><div class="month-navigation"><button class="button ghost icon-button" data-action="previous-month" aria-label="이전 달"><span aria-hidden="true">‹</span></button><h2>${cursor.getFullYear()}년 ${cursor.getMonth()+1}월</h2><button class="button ghost icon-button" data-action="next-month" aria-label="다음 달"><span aria-hidden="true">›</span></button><button class="button secondary" data-action="today">이번 달</button></div><div class="workspace-month"><button class="button secondary poster-launch" data-action="monthly-poster">게시판 포스터</button><button class="button primary" data-action="auto-compose-month">전체 달 토픽 만들기</button></div></div><div class="status-filters" aria-label="토픽 상태 필터">${filterChip("approved","승인 완료",counts.approved||0)}${filterChip("attention","확인 필요",attention)}${filterChip("missing","미작성",counts.empty||0)}</div>${renderPrepareViews()}</header>${prepareMode==="tasks"?renderTaskHome():prepareMode==="month"?renderMonthList():renderCompactCalendar()}${renderDateDrawer()}`}
  function closeDateDrawer(){drawerReturnFocusDate=drawerDate;if(history.state?.talkflow&&historyIndex>0){history.back();return}navigateTo({section:"topics",view:prepareMode,month:monthValue()},"replace")}
  function renderCalendar(){
    const year=cursor.getFullYear(),month=cursor.getMonth(),days=new Date(year,month+1,0).getDate(),prefix=monthPrefix();
    const monthTopics=Object.values(topics).filter(t=>t.date?.startsWith(prefix));
    const operationDays=new Set(operatingDates()),targets=[...operationDays].filter(date=>!topics[date]);
    const offset=(new Date(`${prefix}-01T12:00:00`).getDay()+6)%7;
    return `<header class="calendar-toolbar"><button class="icon-button" data-action="previous-month" aria-label="이전 달">←</button><div><h1>${year}년 ${month+1}월</h1><p>${operationDays.size}개 운영일 · ${targets.length}개 미작성</p></div><button class="icon-button" data-action="next-month" aria-label="다음 달">→</button><div class="calendar-actions"><button class="button secondary" data-action="today">오늘로 이동</button><button class="button primary" data-action="auto-compose-month">전체 달 토픽 만들기</button><button class="button secondary" data-action="settings">고급 설정</button></div></header>
      <div class="weekday-row" aria-hidden="true">${["월","화","수","목","금","토","일"].map(day=>`<span>${day}</span>`).join("")}</div>
      <section class="month-calendar">${Array.from({length:offset},()=>'<span class="calendar-spacer"></span>').join("")}${Array.from({length:days},(_,i)=>{
        const date=`${prefix}-${String(i+1).padStart(2,"0")}`,t=topics[date];
        const isOperating=operationDays.has(date),status=lifecycleState(t),state=status.key,label=status.label;
        if(!isOperating&&!t)return `<article class="calendar-day is-off"><header><time>${i+1}일 · ${weekday(date)}</time></header><p>운영 없음</p></article>`;
        if(!t)return `<article class="calendar-day is-empty"><header><time>${i+1}일 · ${weekday(date)}</time><span class="status-pill">${label}</span></header><h2>토픽 미작성</h2><div class="date-actions empty-actions"><button class="button ghost" data-auto-date="${date}">자동 생성</button><button class="text-action" data-custom-date="${date}">주제 지정</button></div></article>`;
        const primaryTarget=["approved","print-ready","completed"].includes(state)?"print":"admin";
        return `<article class="calendar-day is-complete ${t.hidden?"is-hidden":""}"><header><time>${i+1}일 · ${weekday(date)}</time><span class="status-pill ${state}">${label}</span></header><h2>${esc(managerTopicTitle(t))}</h2><div class="date-actions"><button class="button ${state==="print-ready"?"primary":"secondary"}" data-open="${date}:${primaryTarget}">${status.action}</button><details class="card-overflow"><summary aria-label="추가 작업">⋯</summary><div><button data-open="${date}:admin">수정</button>${state==="print-ready"?`<button data-used="${date}">사용 완료로 표시</button>`:""}<button data-toggle-hidden="${date}">${t.hidden?"공개":"숨김"}</button><button data-clone-from="${date}">복제</button></div></details></div></article>`;
      }).join("")}</section><details class="quick-help"><summary>처음 사용하시나요?</summary><p>빈 날짜에서 자동 생성 → 두 페이지 확인 → 필요한 부분만 수정 → 승인 → PDF 출력 순서로 진행하세요.</p></details>`;
  }
  function nextOpenDate(){
    const prefix=monthPrefix(),days=new Date(cursor.getFullYear(),cursor.getMonth()+1,0).getDate();
    return Array.from({length:days},(_,i)=>`${prefix}-${String(i+1).padStart(2,"0")}`).find(date=>!topics[date])||`${prefix}-01`;
  }
  function renderOperatorWorkflow(){
    const selected=topics[activeDate],review=selected?.conversationFlow?window.TalkFlowConversation.evaluate(selected.conversationFlow):null;
    const stage=["approved","print-ready","completed"].includes(lifecycleState(selected).key)?5:selected?.conversationFlow?4:2;
    return `<section class="operator-workflow" aria-label="토픽 제작 5단계">
      <ol class="workflow-steps">${["날짜","주제","생성","확인","승인·출력"].map((label,index)=>`<li class="${index+1<stage?"complete":index+1===stage?"current":""}"><b>${index+1}</b>${label}</li>`).join("")}</ol>
      <div class="operator-grid">
        <label>날짜<input id="operator-date" type="date" value="${esc(selected?.date||nextOpenDate())}"></label>
        <label>주제 또는 키워드<input id="operator-topic" placeholder="예: 온라인 리뷰, 주말 계획"></label>
        <label>피하고 싶은 소재<input id="operator-avoid" placeholder="선택 입력"></label>
        <label>분위기<select id="operator-mood"><option>가볍고 편하게</option><option selected>경험 중심</option><option>생각 확장</option><option>함께 결정하기</option></select></label>
        <label>1부 대화 카테고리<select id="operator-page1-category">${categoryOptions("page1")}</select></label>
        <label>2부 Article 카테고리<select id="operator-article-category">${categoryOptions("article")}</select></label>
      </div>
      <div class="operator-actions create-actions"><span><button class="button secondary" data-action="recommend-topic">추천 주제 넣기</button><small>최근 사용하지 않은 주제를 입력합니다.</small></span><span><button class="button primary" data-action="operator-create" disabled>토픽 생성하기</button><small>입력한 주제로 오늘의 토픽을 만듭니다.</small></span>${canPreviewTopic(selected)?`<span class="preview-action"><button class="button secondary" data-open="${selected.date}:print">토픽 A4 미리보기</button></span>`:""}</div>
      <div class="operator-status ${review?.status||"pending"}"><strong>${review?review.status==="ready"?"바로 사용 가능":review.status==="review"?"확인할 부분 있음":"다시 생성 권장":"날짜와 주제를 선택해 시작하세요."}</strong><span>${review?`${review.issues.length}개 확인 항목 · ${review.issues[0]||"토픽 A4 미리보기 후 승인하세요."}`:"추천 주제를 넣거나 직접 입력하면 생성 버튼이 활성화됩니다."}</span></div>
    </section>`;
  }
  function validatePrint(t){
    const issues=[];
    if(!/^\d{4}-\d{2}-\d{2}$/.test(t?.date||""))issues.push("날짜");
    if(!t?.title?.en||!t?.title?.ko)issues.push("제목");
    if(t?.generationEngine===TopicV4.VERSION){const evaluation=TopicV4.evaluate(t);if(!evaluation.ready)issues.push(...evaluation.blockers.map(item=>`${item.id} · ${item.location}: ${item.message}`));}
    else if(t?.generationEngine===Simple.VERSION){const evaluation=Simple.evaluate(t,Object.values(topics));if(!evaluation.ready)issues.push(...evaluation.blockers.map(item=>`${item.id} · ${item.location}: ${item.message}`));}
    else if(t?.generationEngine===Generation.VERSION){
      const evaluation=Generation.evaluate(t,Object.values(topics));if(!evaluation.ready)issues.push(...evaluation.blockers.map(item=>`${item.id} · ${item.location}: ${item.message}`));
    }else if(t?.generatedConversation)issues.push("구형 v1 fallback");
    else if(t?.conversationFlow)issues.push(...window.TalkFlowConversation.issues(t.conversationFlow));
    else{
      if(t?.smallTalk?.length!==3||t?.easyEntry?.length!==3||t?.mainDiscussion?.length!==4)issues.push("질문");
      if((t?.mainDiscussion||[]).some(q=>!q.starter||!q.exampleFollowUp||!q.deeperFollowUp))issues.push("후속 질문");
      if(!t?.midGame?.options?.length)issues.push("Mid-game");
      if(!t?.finalRound?.questionEn)issues.push("Final Round");
    }
    if(t?.generationEngine===TopicV4.VERSION&&(t.standardVersion!==TopicV4.STANDARD_VERSION||t.templateVersion!==TopicV4.TEMPLATE_VERSION))issues.push("v4-topic 연결");
    else if(t?.generationEngine===Simple.VERSION&&(t.standardVersion!==Simple.STANDARD_VERSION||t.templateVersion!==Simple.TEMPLATE_VERSION))issues.push("v3-simple 연결");
    else if((t?.conversationFlow||t?.generationEngine===Generation.VERSION)&&(t.standardVersion!==STANDARD.version||t.templateVersion!=="4"))issues.push("v2/v4 연결");
    if(t?.quality?.status!=="approved"||t?.hidden)issues.push("승인");
    return issues.length?{status:"review",label:"PRINT REVIEW REQUIRED",issues}:{status:"ready",label:"PRINT READY",issues:[]};
  }
  function evaluateRenderedPrint(t){
    const handout=document.querySelector(`.topic-v4-handout[data-print-topic="${CSS.escape(t.date)}"],.simple-handout[data-print-topic="${CSS.escape(t.date)}"],.v4-handout[data-print-topic="${CSS.escape(t.date)}"],.fc-handout[data-print-topic="${CSS.escape(t.date)}"]`);
    if(!handout)return {status:"review",issues:["v4 인쇄물이 화면에 없습니다."]};
    const pages=[...handout.querySelectorAll(".a4-page")],issues=[];
    const expectedPages=t.facilitationVersion===Simple.SELF_RUNNING_VERSION?3:2;
    if(pages.length!==expectedPages)issues.push(`A4 페이지가 ${pages.length}개입니다.`);
    if(pages.some(page=>page.scrollHeight-page.clientHeight>1||page.scrollWidth-page.clientWidth>1))issues.push("A4 페이지에 넘치는 내용이 있습니다.");
    const pointSize=node=>Math.round(Number.parseFloat(getComputedStyle(node).fontSize)*72/96*100)/100;
    const minimum=selector=>{const values=[...handout.querySelectorAll(selector)].map(pointSize);return values.length?Math.min(...values):0};
    const type=t.generationEngine===TopicV4.VERSION?{
      title:minimum(".topic-v4-title h1"),
      question:minimum(".topic-v4-questions li,.topic-v4-prompt,.topic-v4-balance span"),
      englishInstruction:minimum(".topic-v4-story p,.topic-v4-vote span"),
      koreanGuidance:minimum(".topic-v4-title p,.topic-v4-words small"),
      meta:minimum(".topic-v4-header,.topic-v4-block h2")
    }:t.generationEngine===Simple.VERSION?{
      title:minimum(".simple-title h1"),
      question:minimum(".simple-questions strong,.simple-final>strong"),
      englishInstruction:minimum(".simple-story-copy p:first-child,.simple-english strong,.simple-materials p"),
      koreanGuidance:minimum(".simple-questions>li>span,.simple-instruction,.simple-steps,.simple-participation,.simple-result>span,.simple-final>span"),
      meta:minimum(".simple-header,.simple-help,.simple-options,.simple-leader-note")
    }:{
      title:minimum(".handout-title h1,.bound-title h1"),
      question:minimum(".start-card>strong,.story-card>strong,.round-card>strong,.timed-round>strong,.main-activity>strong,.group-decision>strong,.bound-question-main>strong,.bound-section>header h3"),
      englishInstruction:minimum(".timed-round>p,.bilingual-steps b,.assigned-opposition>p,.assigned-role-briefs span,.bound-starter,.bound-followup,.bound-rule,.bound-expression b"),
      koreanGuidance:minimum(".timed-round>small,.timed-round>p small,.start-card>small,.story-card>small,.round-card>small,.session-reset small,.main-activity>small,.assigned-opposition>small,.assigned-opposition>p small,.group-decision>small,.everyone-rule small,.material-card small,.leader-inline span,.bound-why p,.bound-pop-item p,.bound-bingo-rule,.bound-bingo span,.bound-rule span,.bound-situation p,.bound-situation div span,.bound-expression span"),
      meta:minimum(".session-banner span,.turn-rule,.material-card b,.evidence-choice,.section-hint,.bound-section>header span,.bound-session span,.bound-qtag")
    };
    const minimums=t.generationEngine===TopicV4.VERSION?{title:24,question:12,englishInstruction:11,koreanGuidance:9,meta:8}:t.facilitationVersion===Simple.SELF_RUNNING_VERSION?{title:20,question:13,englishInstruction:9.5,koreanGuidance:10.5,meta:9.5}:t.generationEngine===Simple.VERSION?{title:20,question:11,englishInstruction:9,koreanGuidance:9,meta:8}:{title:18,question:10.5,englishInstruction:9,koreanGuidance:8.5,meta:7.5};
    if(Object.entries(minimums).some(([key,value])=>type[key]<value))issues.push("인쇄 글자 크기 최소 기준을 충족하지 않습니다.");
    return {status:issues.length?"review":"ready",issues,pages:pages.length,type,checkedAt:new Date().toISOString()};
  }
  function printHeader(t,page,leader=false){
    return `<header class="handout-header"><div class="handout-brand"><strong>THEBOX</strong><span>TOPIC</span></div><div class="handout-title"><span>${esc(t.date)} · ${weekday(t.date)}</span><h1>${esc(t.title.en)}</h1><p>${esc(t.title.ko)}</p></div><div class="handout-label">TODAY'S TOPIC<b>Page ${page} / 2</b></div></header>`;
  }
  function handoutSection(title,body,className=""){return `<section class="handout-section ${className}"><h2>${title}</h2>${body}</section>`}
  function handoutQuestions(items,{follow=false,deep=false}={}){
    return `<ol class="handout-questions">${items.map(q=>`<li><strong>${esc(q.questionEn)}</strong><span>${esc(q.questionKo)}</span>${q.starter?`<p><b>STARTER</b> ${esc(q.starter)}</p>`:""}${follow&&q.followUp?`<p><b>FOLLOW-UP</b> ${esc(q.followUp)}</p>`:""}${deep?`<div class="handout-follow"><p><b>EXAMPLE</b> ${esc(q.exampleFollowUp)}</p><p><b>DEEPER</b> ${esc(q.deeperFollowUp)}</p></div>`:""}</li>`).join("")}</ol>`;
  }
  function handoutActivity(a){return `<div class="handout-activity"><strong>${esc(a.titleEn)} <small>${esc(a.titleKo)}</small></strong><p>${esc(a.instructionEn)}</p><span>${esc(a.instructionKo)}</span><div>${a.options.map(o=>`<i>${esc(o)}</i>`).join("")}</div></div>`}
  const GENERATED_QTAG={quick_choice:"QUICK CHOICE",recent_experience:"RECENT EXPERIENCE",light_opinion:"LIGHT OPINION"};
  function generatedHeader(t,leader,page){return `<header class="bound-header"><div class="bound-brand"><b>THEBOX</b><span>TOPIC</span></div><div class="bound-meta">${esc(t.date)} · ${esc(t.weekday)} <em>|</em> ${esc(t.category.en)} · ${esc(t.category.ko)}</div><div class="bound-role">TOPIC · ${page} / 2</div></header>`}
  function generatedFooter(t,page){return `<footer class="bound-footer"><b>${esc(t.title.en)}</b><span>${esc(t.title.ko)} · Page ${page} / 2</span></footer>`}
  function generatedTitle(t){return `<div class="bound-title"><h1>${esc(t.title.en)}</h1><p>${esc(t.title.ko)}</p></div>`}
  function generatedLeaderBox(label,notes){return `<aside class="bound-leader"><b>${esc(label)}</b>${notes.map(note=>`<p>${esc(note)}</p>`).join("")}</aside>`}
  function generatedSection(id,title,time,body){return `<section class="fc-section bound-section" data-section="${esc(id)}"><header><h3>${esc(title)}</h3>${time?`<span>${esc(time)}</span>`:""}</header>${body}</section>`}
  function generatedQuestion(question,index){return `<div class="bound-question"><div class="bound-number">${index+1}</div><div class="bound-question-main"><div class="bound-qtag">${GENERATED_QTAG[question.type]} · ${question.minutes} MIN</div><strong>${esc(question.en)}</strong>${question.options?`<div class="bound-options">${question.options.map(option=>`<span><i></i>${esc(option)}</span>`).join("")}</div>`:""}${question.escape?`<div class="bound-escape">${esc(question.escape)}</div>`:""}<div class="bound-starter">${esc(question.starter)}</div><div class="bound-followup">↳ ${esc(question.followup)}</div><div class="bound-ladder"><p><b>BASIC</b>${esc(question.ladder.basic)}</p><p><b>PLUS</b>${esc(question.ladder.plus)}</p></div></div></div>`}
  function generatedGameMaterials(game){
    const options=game.options?`<div class="bound-game-options">${game.options.map(item=>`<div><b><i></i>${esc(item.label)}</b><span>${esc(item.ko)}</span></div>`).join("")}</div>`:"";
    const roles=game.roles?`<div class="bound-game-roles">${game.roles.map(item=>`<div><b>${esc(item.name)}</b><span>${esc(item.task_en)}</span><small>${esc(item.task_ko)}</small></div>`).join("")}</div>`:"";
    const inputs=game.inputs?`<div class="bound-game-inputs">${game.inputs.map(item=>`<label>${esc(item.label)}${Array.from({length:item.lines},()=>"<i></i>").join("")}</label>`).join("")}</div>`:"";
    const starters=game.starters?`<div class="bound-game-starters">${game.starters.map(item=>`<span>${esc(item)}</span>`).join("")}</div>`:"";
    return options+roles+inputs+starters;
  }
  function renderGeneratedHandout(t,leader=false){
    const s1=t.session1,s2=t.session2,game=s2.game;
    const timeline=s1.icebreakers.map((question,index)=>`Q${index+1} ${question.minutes}분`).join(" · ");
    const popQuiz=s1.popQuiz.map((item,index)=>`<div class="bound-pop-item"><b>${index+1}</b><div><del>${esc(item.wrong)}</del><strong><i>✓</i>${esc(item.right)}</strong><p>${esc(item.why_ko)}</p></div></div>`).join("");
    const icebreakers=s1.icebreakers.map(generatedQuestion).join("");
    const bingoRows=[0,3,6].map(start=>`<tr>${s1.bingo.words.slice(start,start+3).map(word=>`<td><b>${esc(word.en)}</b><em>${esc(word.pos)}</em><span>${esc(word.ko)}</span></td>`).join("")}</tr>`).join("");
    const bingoTable=`<table class="bound-bingo">${bingoRows}</table>`;
    const bingoBody=`<p class="bound-bingo-rule">${esc(s1.bingo.rule_ko)}</p>${leader?`<div class="bound-bingo-leader">${bingoTable}${generatedLeaderBox("LEADER · SESSION 1",t.leader.s1_notes)}</div>`:bingoTable}`;
    const pageOne=[
      generatedSection("why","WHY THIS TOPIC","",`<div class="bound-why"><p>${esc(s1.why.ko)}</p><span>${esc(s1.why.en)}</span></div>`),
      generatedSection("popQuiz","POP QUIZ — DOES THIS SOUND NATURAL?","10 MIN",`<div class="bound-pop-grid">${popQuiz}</div>`),
      generatedSection("icebreakers","ICEBREAKER QUESTIONS","한 명씩 순서대로 · 다음 사람이 ↳ 질문을 읽어요",icebreakers),
      generatedSection("bingo","SPARK WORDS BINGO","상시 진행",bingoBody)
    ].join("");
    const rules=game.rules.map((rule,index)=>`<div class="bound-rule"><b>${index+1}</b>${esc(rule.en)}<span>${esc(rule.ko)}</span></div>`).join("");
    const factsEn=s2.situation.facts.map(item=>esc(item.en)).join(" · "),factsKo=s2.situation.facts.map(item=>esc(item.ko)).join(" · ");
    const discussion=s2.discussion.map((item,index)=>`<div class="bound-question bound-discussion"><div class="bound-number">${index+1}</div><div class="bound-question-main"><strong>${esc(item.en)}</strong><div class="bound-starter">${esc(item.starter)}</div><div class="bound-followup">↳ ${esc(item.followup)}</div></div></div>`).join("");
    const expressions=s2.expressions.map(item=>`<div class="bound-expression"><em>${esc(item.fn.replace(/_/g," "))}</em><b>${esc(item.en)}</b><span>${esc(item.ko)}</span></div>`).join("");
    const pageTwo=[
      generatedSection("game",`${game.type.en} · ${game.type.ko}`,"", `<div class="bound-game-name">${esc(game.name)}</div><div class="bound-how-to"><h4>HOW TO PLAY</h4><span>${game.minutes} MIN</span></div><div class="bound-rules">${rules}</div>${generatedGameMaterials(game)}`),
      generatedSection("situation","SITUATION","게임과 DISCUSSION이 함께 사용해요",`<div class="bound-situation"><b>${esc(s2.situation.en)}</b><p>${esc(s2.situation.ko)}</p><div>${factsEn}<span>${factsKo}</span></div></div>`),
      generatedSection("discussion","DISCUSSION","15 MIN · 답이 끝나면 다음 사람이 ↳ 질문",discussion),
      generatedSection("expressions","USEFUL EXPRESSIONS","5 MIN · 오늘 써 볼 여섯 문장",`<div class="bound-expressions">${expressions}</div>`)
    ].join("");
    const timeCut=t.leader.timeCut.map(item=>`${item.block} ${item.from}→${item.to}분`).join(" · ");
    const pageOneLeader="";
    const pageTwoLeader=leader?generatedLeaderBox("LEADER · SESSION 2",[...t.leader.s2_notes,`시간 부족 시 — ${timeCut}. ${game.name}은 최소 ${game.minFloor}분을 유지하세요.`]):"";
    const page=(number,minutes,sections,leaderNotes)=>`<section class="a4-page">${generatedHeader(t,leader,number)}<div class="bound-body">${generatedTitle(t)}<div class="bound-session"><b>SESSION ${number} · ${minutes} MINUTES</b><span>${number===1?`POP QUIZ 10분 · ${timeline} · BINGO 상시`:`GAME ${game.minutes}분 · DISCUSSION 15분 · EXPRESSIONS 5분`}</span></div>${sections}${leaderNotes}</div>${generatedFooter(t,number)}</section>`;
    return `<article class="a4-topic fc-handout bound-handout${leader?" bound-leader-handout":""}" data-print-topic="${esc(t.date)}" data-generation-engine="${Generation.VERSION}">${page(1,s1.minutes,pageOne,pageOneLeader)}${page(2,s2.minutes,pageTwo,pageTwoLeader)}</article>`;
  }
  function simpleHeader(t,leader,page,total=2,label=""){return `<header class="simple-header"><b>THEBOX · TOPIC</b><span>${esc(t.date)} · ${esc(t.category.en)} · CORE</span><em>${esc(label||`TOPIC ${page} / ${total}`)}</em></header><div class="simple-title"><h1>${esc(t.title.en)}</h1><p lang="ko">${esc(t.title.ko)}</p></div>`}
  function simpleLeader(note){return `<aside class="simple-leader-note"><b>LEADER</b><span>${esc(note)}</span></aside>`}
  function simpleQuestions(items,showKorean=true){return `<ol class="simple-questions">${items.map(item=>`<li><strong>${esc(item.en)}</strong>${showKorean?`<span>${esc(item.ko)}</span>`:""}${item.options?.length?`<p class="simple-options">${item.options.map(option=>`□ ${esc(option)}`).join(" · ")}</p>`:""}${item.example?`<p class="simple-help">${esc(item.example)}</p>`:""}</li>`).join("")}</ol>`}
  function selfRoundTitle(label,round){return `<h2 class="simple-round-title"><span>${esc(label)}</span><small>${round.number} · ${round.minutes} MIN · HOST #${round.host}</small></h2>${round.formatEn?`<p class="simple-format-en">${esc(round.formatEn)}</p>`:""}${round.instructionKo?`<p class="simple-round-instruction-ko" lang="ko">${esc(round.instructionKo)}</p>`:""}`}
  function simpleKeyWords(t){const text=[...(t.session1?.story?.en||[]),...(t.session1?.easyTalk||[]).map(item=>item.en),...(t.session1?.realTalk||[]).map(item=>item.en),...(t.session2?.activity?.materials||[]).map(item=>item.en)].join(" ").toLowerCase(),dictionary={crowded:"붐비는",calm:"조용한",regret:"후회하다",trust:"신뢰하다",misleading:"오해하게 하는",reliable:"믿을 만한",ordinary:"평범한",compromise:"타협하다"},words=Object.keys(dictionary).filter(word=>text.includes(word)).slice(0,5);return `<section class="simple-section simple-key-words"><b>KEY WORDS</b><p>${words.map(word=>`<span><strong>${esc(word)}</strong> <em lang="ko">${esc(dictionary[word])}</em></span>`).join(" · ")}</p></section>`}
  function renderSimpleHandout(t,leader=false){
    const one=t.session1,two=t.session2,a=two.activity,decisionFlow=t.contentQualityVersion==="quality-v2"&&one.quickVote&&two.thinkHarder,self=t.facilitationVersion===Simple.SELF_RUNNING_VERSION&&t.facilitation,rounds=self?.rounds;
    const timelineNames={story:"STORY",easy:"EASY",real:"REAL",activity:"JURY VERDICT",practice:"SAY IT KINDLY",wrap:"WRAP"};
    const setup=self?`<section class="simple-section simple-self-setup"><div class="simple-timeline"><span>SETUP <b>${self.setup.minutes}'</b></span>${Object.entries(rounds).map(([key,item])=>`<span>${esc(timelineNames[key]||key.toUpperCase())} <b>${item.minutes}'</b></span>`).join("")}<span>BUFFER <b>${self.transitionBufferMinutes}'</b></span></div><div class="simple-golden-rule"><strong>${esc(self.setup.goldenRuleEn)}</strong><span lang="ko">${esc(self.setup.goldenRuleKo)}</span></div><div class="simple-setup-grid"><p><strong>${esc(self.setup.instructionEn)}</strong><span lang="ko">${esc(self.setup.instructionKo)}</span></p><p><strong>${esc(self.setup.hostRuleEn)}</strong><span lang="ko">${esc(self.setup.hostRuleKo)}</span></p></div></section>`:"";
    const story=`<section class="simple-section simple-story">${self?selfRoundTitle(one.story.heading,rounds.story):`<h2>${esc(one.story.heading)}</h2>`}<div class="simple-story-copy"><p>${one.story.en.map(esc).join(" ")}</p>${!self?`<p lang="ko">${one.story.ko.map(esc).join(" ")}</p>`:""}</div>${leader&&!self?simpleLeader(t.leader.story):""}</section>`;
    const keyWords=self?simpleKeyWords(t):"";
    const easy=`<section class="simple-section">${self?selfRoundTitle("EASY TALK",rounds.easy):"<h2>EASY TALK</h2>"}${simpleQuestions(one.easyTalk,!self)}${leader&&!self?simpleLeader(`${t.leader.easyTalk} ${(t.leader.easyTalkFollowups||[]).join(" · ")}`):""}</section>`;
    const real=`<section class="simple-section">${self?selfRoundTitle("REAL TALK",rounds.real):"<h2>REAL TALK</h2>"}${self?`<p class="simple-culture-swap"><strong>${esc(self.cultureSwapEn)}</strong></p>`:""}${simpleQuestions(one.realTalk,!self)}${leader&&!self?simpleLeader(`${t.leader.realTalk} ${(t.leader.realTalkFollowups||[]).join(" · ")}`):""}</section>`;
    const expressionBody=`<h2>TODAY’S ENGLISH</h2><div>${one.expressions.map(item=>`<p><strong>${esc(item.en)}</strong>${!self?`<span>${esc(item.ko)}</span>`:""}</p>`).join("")}</div>`;
    const expressions=self?`<div class="simple-english">${expressionBody}</div>`:`<section class="simple-section simple-english">${expressionBody}</section>`;
    const quickVote=decisionFlow?`<section class="simple-section simple-reset"><h2>QUICK VOTE · FINGERS 1–2–3</h2><strong>${esc(one.quickVote.en)}</strong>${!self?`<span>${esc(one.quickVote.ko)}</span>`:""}<div class="simple-vote-options">${one.quickVote.options.map((option,index)=>`<b><i>${index+1}</i>${esc(option)}</b>`).join(self?"":" · ")}</div>${!self?`<small>${esc(one.quickVote.noReasonKo)}</small>`:""}</section>`:"";
    const legacyReset=!decisionFlow?`<section class="simple-section simple-reset"><h2>RESET</h2><strong>${esc(two.reset.en)}</strong><span>${esc(two.reset.ko)}</span></section>`:"";
    const sourceMaterial=a.materials[0],reviewMaterials=a.materials.slice(1,5),materials=`${sourceMaterial?`<article class="simple-source-material"><p>${esc(sourceMaterial.en)}</p><span>${esc(sourceMaterial.ko)}</span></article>`:""}<div class="simple-materials${self?" simple-private-cards":""}">${reviewMaterials.map((item,index)=>`<article><b>${self?String.fromCharCode(65+index):index+1}</b><p>${esc(item.en)}</p><span>${esc(item.ko)}</span></article>`).join("")}</div>`;
    const roles=a.roles?.length?`<div class="simple-roles">${a.roles.map(item=>`<p><strong>${esc(item.en)}</strong><span>${esc(item.ko)}</span></p>`).join("")}</div>`:"";
    const support=t.leader.activitySupport,activityNote=support?`${t.leader.activity} 시범: ${support.demoKo} 조용한 참가자: ${support.quietKo} 긴 답변: ${support.longKo} 시간 부족: ${support.timeCutKo} 빠른 합의: ${support.fastAgreementKo}`:t.leader.activity;
    const gap="";
    const stepMinutes=a.stepMinutes||[5,3,10,4,3];
    const selfSteps=["Take one card and retell it in your own words.","Vote at the same time.","Hear the minority view and ask one question.","Decide whether to change your vote. Write the verdict.","Answer Think Harder. (Optional)"];
    const activity=`<section class="simple-section simple-activity">${self?selfRoundTitle("JURY VERDICT",rounds.activity):"<h2>TODAY’S ACTIVITY</h2>"}${!self?`<h3>${esc(a.name)}</h3><p class="simple-instruction">${esc(a.instructionKo)}</p>`:""}${gap}${self?(sourceMaterial?`<article class="simple-source-material"><p>${esc(sourceMaterial.en)}</p></article>`:""):materials}${roles}<ol class="simple-steps">${(self?selfSteps:a.stepsKo).map((step,index)=>`<li>${self?`<small>${stepMinutes[index]} MIN</small>`:""}${esc(step)}</li>`).join("")}</ol><div class="simple-phrases">${a.phrases.map(line=>`<span>${esc(line)}</span>`).join("")}</div><p class="simple-participation">${esc(self?"Everyone speaks once. Listen, then ask a question or add a reason.":a.participationKo)}</p>${leader&&!self?simpleLeader(activityNote):""}</section>`;
    const result=`<section class="simple-section simple-result"><h2>GROUP RESULT</h2><strong>${esc(two.groupResult.en)}</strong>${!self?`<span>${esc(two.groupResult.ko)}</span>`:""}${self?`<p class="simple-verdict-frame">${esc(self.verdictTemplateEn)}</p>`:""}<i></i></section>`;
    const thinkHarder=decisionFlow?`<section class="simple-section simple-think"><h2>THINK HARDER</h2><strong>${esc(two.thinkHarder.en)}</strong>${!self?`<span>${esc(two.thinkHarder.ko)}</span>`:""}</section>`:"";
    const closing=self?`<section class="simple-section simple-practice">${selfRoundTitle("SAY IT KINDLY",rounds.practice)}<strong>${esc(self.practice.promptEn)}</strong><p class="simple-kind-check"><b>□ KIND</b><b>□ HONEST</b></p></section>`:"";
    const final=`<section class="simple-section simple-final">${self?selfRoundTitle("WRAP",rounds.wrap):"<h2>FINAL QUESTION</h2>"}<strong>${esc(two.finalQuestion.en)}</strong>${!self?`<span>${esc(two.finalQuestion.ko)}</span>`:""}${self?`<p>${esc(self.wrap.stemEn)}</p>`:""}${leader&&!self?simpleLeader(t.leader.final):""}</section>`;
    const storyTranslation=self?`<div class="simple-story-translation"><h2>STORY 해석</h2><p lang="ko">${one.story.ko.map(esc).join(" ")}</p></div>`:"";
    const operatingHelp=self?`<section class="simple-section simple-operating-help"><h2>STUCK?</h2><p>${self.stuck.map(esc).join(" · ")}</p><strong>RUNNING LATE</strong><div class="simple-running-late"><p>${esc(self.runningLateEn)}</p><p class="simple-running-late-ko" lang="ko">${esc(self.runningLateKo)}</p></div>${leader?`<small class="simple-leader-note">LEADER NOTE · Confirm the host, timer, and card handout before class.</small>`:""}</section>`:"";
    const emergency=leader&&!self?`<footer class="simple-emergency">${t.leader.emergency.map(line=>`<span>${esc(line)}</span>`).join("")}<b>${esc(t.leader.timeCutKo)}</b></footer>`:"";
    const page=(number,body,label="")=>`<section class="a4-page">${simpleHeader(t,leader,number,self?3:2,label)}<main class="simple-body simple-page-${number}">${body}</main>${emergency}</section>`;
    const cardSheet=self?`<section class="simple-card-sheet"><header><h2>PRIVATE CARD SHEET</h2><p>Print one copy per group. Print two for groups of 5 or more. Cut cards A-D before class.<span lang="ko">그룹당 한 부를 인쇄하세요. 5명 이상이면 두 부를 인쇄하고, 수업 전에 A-D 카드를 잘라 주세요.</span></p></header><div>${reviewMaterials.map((item,index)=>`<article><b>CARD ${String.fromCharCode(65+index)}</b><p>${esc(item.en)}</p><small>Keep this card private. Explain it in your own words.</small></article>`).join("")}</div></section>`:"";const pageOne=self?setup+story+keyWords+quickVote+easy+real+expressions:setup+story+quickVote+easy+real;const pageTwo=self?activity+result+thinkHarder+closing+final+storyTranslation+operatingHelp:legacyReset+activity+result+thinkHarder+closing+final+expressions+operatingHelp;return `<article class="a4-topic simple-handout${leader?" simple-leader-handout":""}${self?" simple-self-running":""}" data-print-topic="${esc(t.date)}" data-generation-engine="${Simple.VERSION}" data-template-version="${Simple.TEMPLATE_VERSION}">${page(1,pageOne)}${page(2,pageTwo)}${self?page(3,cardSheet,"CARDS 3 / 3"):""}</article>`;
  }
  function renderTopicV4Handout(t){
    const one=t.page1||{},two=t.page2||{};
    const pageOneOrder=TopicV4.participantOrderFor(t,"page1"),articleOrder=TopicV4.participantOrderFor(t,"article");
    const questions=items=>`<ol class="v41-questions">${(items||[]).map(item=>`<li>${esc(item)}</li>`).join("")}</ol>`;
    const articleDiscussion=items=>(items||[]).map(item=>{const text=String(item||""),markers=[/#\s*1\s+(?:reads?|starts?\s+reading)/i,/group\s+continues/i,/one\s+sentence\s+at\s+a\s+time/i,/votes?\s+without\s+(?:giving\s+)?reasons?/i];return markers.filter(pattern=>pattern.test(text)).length>=2?"What part of this article stands out to you most?":item});
    const words=items=>`<div class="v41-words">${(items||[]).map(item=>`<span><b>${esc(item.en)}</b><small>${esc(item.ko)}</small></span>`).join("")}</div>`;
    const options=items=>`<div class="v41-options">${(items||[]).map((value,index)=>`<span><i aria-hidden="true">${index+1}</i>${esc(value)}</span>`).join("")}</div>`;
    const header=(category,color,title,subtitle="")=>`<header class="v41-header" style="--category:${esc(color)}"><div><b>THEBOX</b><span>${esc(category)}</span><time>${esc(t.date)}</time></div><h1>${esc(title)}</h1>${subtitle?`<p>${esc(subtitle)}</p>`:""}</header>`;
    // Members asked what each story is about, so a short Korean point line sits under the title.
    const point=one.point?.situation&&one.point?.talk?`<p class="v41-point"><b>오늘의 포인트</b><span>상황 · ${esc(one.point.situation)}</span><span>이야기할 것 · ${esc(one.point.talk)}</span></p>`:"";
    const storyPage=`${header(one.category,one.categoryColor,one.title?.en,one.title?.ko)}${point}<section class="v41-block" data-participant-order="${esc(pageOneOrder.id)}"><h2>TODAY'S STORY</h2><p class="v41-instruction">${esc(pageOneOrder.en)} Read aloud. Vote without reasons.</p><p class="v41-ko">→ ${esc(pageOneOrder.ko)} 이야기를 읽고 질문에 선택해주세요.</p><p class="v41-story">${esc(one.story?.en)}</p><h3 class="v41-story-keywords">KEY WORDS</h3>${words(one.keyWords)}<h3>QUICK VOTE</h3><b>${esc(one.quickVote?.question)}</b>${options(one.quickVote?.options)}</section><div class="v41-columns"><section class="v41-block"><h2>EASY TALK</h2>${questions(one.easyTalk)}</section><section class="v41-block"><h2>REAL TALK</h2>${questions(one.realTalk)}<p class="v41-culture">MY TURN<br>In my life or at work…</p></section></div><section class="v41-block v41-english-section"><h2>TODAY'S ENGLISH</h2><div class="v41-english">${(one.todayEnglish||[]).map(value=>`<p>${esc(value)}</p>`).join("")}</div></section>`;
    const randomPage=`${header("ICEBREAKERS",one.categoryColor,one.title?.en,one.title?.ko)}<section class="v41-block" data-participant-order="${esc(pageOneOrder.id)}"><h2>RANDOM QUESTIONS</h2><p class="v41-instruction">${esc(pageOneOrder.en)} #1 reads the question aloud; everyone answers in order.</p><p class="v41-ko">→ ${esc(pageOneOrder.ko)} 1번이 질문을 읽고 순서대로 한 명씩 답하세요.</p>${questions(one.randomQuestions)}</section><section class="v41-block"><h2>BALANCE GAME</h2><p class="v41-instruction">Circle your own answer first. Then vote by show of hands and talk about it.</p><p class="v41-ko">→ 먼저 각자 답에 동그라미 한 뒤, 손을 들어 투표하고 이유를 이야기하세요.</p><div class="v41-balance">${(one.balanceGame||[]).map(item=>`<p><b>${esc(item.left)}</b><i>OR</i><b>${esc(item.right)}</b><small>${esc(item.ko)}</small></p>`).join("")}</div></section>`;
    const pageOne=`<section class="a4-page topic-v4-page-one v41-page" style="--category:${esc(one.categoryColor)}">${one.template==="B"?randomPage:storyPage}<footer>© THEBOX</footer></section>`;
    // The 12/1 review could not check the Article against its original, so the printed page names the source.
    const sourceUrl=(()=>{try{const url=new URL(String(two.source?.url||""));return url.protocol==="https:"?`${url.hostname.replace(/^www\./,"")}${url.pathname}`:""}catch{return""}})(),sourceLine=sourceUrl?`<p class="v41-source">SOURCE · ${esc(two.source?.publisher)} · “${esc(two.source?.title)}” · ${esc(sourceUrl)}</p>`:"";
    const pageTwo=`<section class="a4-page topic-v4-page-two v41-page" style="--category:${esc(two.categoryColor)}">${header(two.category,two.categoryColor,two.title)}<section class="v41-block" data-participant-order="${esc(articleOrder.id)}"><h2>TODAY'S ARTICLE</h2><p class="v41-instruction">${esc(articleOrder.en)} #1 starts reading — continue in that direction, one sentence at a time.</p><p class="v41-ko">→ ${esc(articleOrder.ko)} 1번부터 그 방향으로 한 문장씩 이어 읽으세요.</p><p class="v41-article">${esc(two.article)}</p>${sourceLine}<h3>KEY WORDS</h3>${words(two.keyWords)}</section><section class="v41-block"><h2>YOUR STANCE</h2><b>${esc(two.stance?.question)}</b>${options(two.stance?.options)}</section><section class="v41-block"><h2>DISCUSSION</h2>${questions(articleDiscussion(two.discussion))}</section><footer>© THEBOX</footer></section>`;
    return `<article class="a4-topic topic-v4-handout" data-print-topic="${esc(t.date)}" data-generation-engine="${TopicV4.VERSION}" data-template-version="${TopicV4.TEMPLATE_VERSION}">${pageOne}${pageTwo}</article>`;
  }
  function renderReviewArticleSource(source){
    const item=normalizeArticleSource(source);
    if(!item)return "";
    const published=new Intl.DateTimeFormat("en-CA",{timeZone:"UTC"}).format(new Date(item.publishedAt));
    return `<aside class="review-article-source"><span>ORIGINAL SOURCE</span><a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">${esc(item.publisher)} · ${esc(item.title)} <b aria-hidden="true">↗</b></a><small>${esc(published)} · Manager review only</small></aside>`;
  }
  function topicViewSummary(topic){
    if(!topic?.date)return "";
    if(!aiServerState.authenticated)return `<p class="topic-view-summary" role="status">관리자 로그인 후 열람 수 확인</p>`;
    if(topicViewsMonth!==String(topic.date).slice(0,7))return `<p class="topic-view-summary" role="status">멤버 열람 수 불러오는 중</p>`;
    return `<p class="topic-view-summary" aria-label="멤버 고유 열람 인원">멤버 열람 ${Number(topicViewsByDate[topic.date]||0)}명</p>`;
  }
  // TheBox topic criteria (12 common + A1-A5). Items with an automatic check show its result; the rest are for the operator to read.
  const TOPIC_CRITERIA=Object.freeze([
    ["1","다양한 답변 가능성","한쪽이 당연한 정답이 되지 않고, 서로 다른 선택에 납득할 이유가 있는가?"],
    ["2","20~60대 참여 가능성","나이에 관계없이 자신의 경험이나 생각으로 답할 수 있는가?"],
    ["3","실제 이야기 거리","읽은 뒤 할 말이 떠오르는가?"],
    ["4","흥미와 호기심","이야기를 꺼내거나 다른 사람의 답을 듣고 싶게 만드는가?"],
    ["5","민감한 소재 배제","정치·범죄·종교 등 불편해질 수 있는 소재가 없는가?",item=>item.location==="page2.safety"],
    ["6","배경지식 없이 참여","특정 뉴스·문화를 몰라도 참여할 수 있는가?"],
    ["7","쉬운 영어로 표현 가능","쉬운 영어로도 생각을 말할 수 있는가? (선택지 10단어 이내)",item=>item.location==="criteria.options"],
    ["8","다양한 생활방식 포용","학생·직장인·자영업자, 기혼·미혼을 전제하지 않는가?",item=>item.location==="criteria.lifestyle"],
    ["9","대화 확장성","단답으로 끝나지 않고 이유·경험으로 이어지는가?",item=>item.location==="criteria.openQuestions"],
    ["10","사생활 공개 부담 방지","소득·질병·가족 갈등·연애 상처를 밝히지 않아도 답할 수 있는가?",item=>item.location==="criteria.privacy"],
    ["11","질문별 역할과 다양성","질문마다 경험·선택·가치관·가정 상황 등 다른 이야기를 끌어내는가?",item=>item.location==="criteria.realTalk"],
    ["12","국가·문화 존중","특정 국가·문화의 우열이나 고정관념이 없는가?"],
    ["A1","캐주얼함","일상 경험·취향·습관·소소한 선택 중심인가?",null,"A"],
    ["A2","대화 의도의 명확성","본문만 읽어도 무엇을 이야기할지 바로 보이는가?",item=>item.location==="page1.point"||/결론 없이/.test(item.message),"A"],
    ["A3","답변 접근성","오래 고민하지 않아도 경험이나 생각이 떠오르는가?",null,"A"],
    ["A4","가볍지만 충분한 이야기 거리","취향 확인을 넘어 이유·경험·선택의 차이로 이어지는가?",null,"A"],
    ["A5","본문과 질문의 연결성","본문에서 자연스럽게 질문이 이어지는가?",null,"A"]
  ]);
  function renderSelfReview(topic){
    const review=topic.selfReview;if(!review||!Number.isInteger(review.scorePage1))return"";
    const pass=Number(review.passScore)||96,score=(label,value)=>`<span class="${value>=pass?"pass":"warn"}"><b>${esc(label)}</b>${esc(value)}점</span>`;
    const history=(review.history||[]).map(item=>`${item.scorePage1}/${item.scorePage2}`).join(" → ");
    const issues=(review.issues||[]).map(item=>`<li><b>${esc(item.location)}${item.severity?` · ${({major:"큰 문제 -8",minor:"작은 문제 -3",polish:"참고(감점 없음)"})[item.severity]||""}`:""}</b> ${esc(item.message)}</li>`).join("");
    return`<section class="self-review"><p class="eyebrow">AI 자체 검수 · 통과 기준 ${esc(pass)}점</p><div class="self-review-scores">${score("1부",review.scorePage1)}${score("2부",review.scorePage2)}</div>${history?`<p class="self-review-history">검수 기록(1부/2부): ${esc(history)}</p>`:""}${issues?`<ul>${issues}</ul>`:"<p>남은 지적이 없습니다.</p>"}<p class="self-review-note">AI가 원장님 평가 기준으로 세 번 채점한 중간 점수입니다. 최종 판단은 직접 확인해 주세요.</p></section>`;
  }
  // Editing (2026-11-12): fix only some parts of a generated topic instead of regenerating whole pages.
  function v43Field(path,label,value,multiline=false){const id=`v43-${path.replace(/\./g,"-")}`;return`<label for="${id}">${esc(label)}<textarea id="${id}" data-v43-path="${path}" rows="${multiline?6:2}">${esc(value)}</textarea></label>`}
  function v43EditFields(topic){
    const one=topic.page1||{},two=topic.page2||{},list=(path,label,items,count)=>Array.from({length:count},(_,index)=>v43Field(`${path}.${index}`,`${label} ${index+1}`,items?.[index]||"")).join("");
    const pageOne=one.template==="B"
      ?`${list("page1.randomQuestions","Random question",one.randomQuestions,6)}${Array.from({length:6},(_,index)=>`${v43Field(`page1.balanceGame.${index}.left`,`Balance ${index+1} · 왼쪽`,one.balanceGame?.[index]?.left||"")}${v43Field(`page1.balanceGame.${index}.right`,`Balance ${index+1} · 오른쪽`,one.balanceGame?.[index]?.right||"")}`).join("")}`
      :`${v43Field("page1.title.en","제목 · 영어",one.title?.en)}${v43Field("page1.title.ko","제목 · 한국어",one.title?.ko)}${v43Field("page1.point.situation","오늘의 포인트 · 상황",one.point?.situation)}${v43Field("page1.point.talk","오늘의 포인트 · 이야기할 것",one.point?.talk)}${v43Field("page1.story.en","Story · 영어",one.story?.en,true)}${v43Field("page1.story.ko","Story · 한국어",one.story?.ko,true)}${v43Field("page1.quickVote.question","Quick Vote 질문",one.quickVote?.question)}${list("page1.quickVote.options","Quick Vote 선택지",one.quickVote?.options,3)}${list("page1.easyTalk","EASY TALK",one.easyTalk,3)}${list("page1.realTalk","REAL TALK",one.realTalk,3)}`;
    const pageTwo=`${v43Field("page2.title","2부 제목",two.title)}${v43Field("page2.article","Article",two.article,true)}${v43Field("page2.stance.question","Stance 질문",two.stance?.question)}${list("page2.stance.options","Stance 선택지",two.stance?.options,3)}${list("page2.discussion","Discussion",two.discussion,5)}${v43Field("page2.quiz.question","Quiz 질문",two.quiz?.question)}${list("page2.quiz.options","Quiz 선택지",two.quiz?.options,3)}`;
    return`<fieldset><legend>1부</legend>${pageOne}</fieldset><fieldset><legend>2부</legend>${pageTwo}</fieldset>`;
  }
  function renderV43Editor(topic){
    if(topic.generationEngine!==TopicV4.VERSION||!topic.page1||!topic.page2)return"";
    const approved=topic.quality?.status==="approved";
    return`<section class="v43-editor" aria-labelledby="v43-editor-title"><p class="eyebrow">고치기</p><h2 id="v43-editor-title">원하는 부분만 고치기</h2>${approved?`<p class="v43-editor-note">승인된 토픽을 고치면 다시 승인해야 멤버 화면에 반영됩니다.</p>`:""}<div class="v43-edit-request"><label for="v43-edit-request">AI에게 수정 요청</label><textarea id="v43-edit-request" rows="10" maxlength="3800" placeholder="예: REAL TALK 2번을 경험을 묻는 질문으로 바꿔줘. 투표 3번 선택지는 덜 뻔하게."></textarea><div class="v43-editor-actions"><button class="button primary" data-v43-edit-request>요청한 부분만 고치기</button><span>적은 부분만 고치고 나머지(직접 고친 내용 포함)는 그대로 둡니다. 1~2분 걸립니다. 최대 3,800자까지 쓸 수 있습니다.</span></div></div><details class="v43-direct-edit"><summary>직접 수정</summary><div class="v43-edit-fields">${v43EditFields(topic)}</div><div class="v43-editor-actions"><button class="button primary" data-v43-save>수정 내용 저장</button><span>저장하면 미리보기와 검사가 새로 반영됩니다.</span></div></details><div class="v43-editor-actions"><button class="button secondary" data-v43-rescore>검수 다시 하기</button><span>직접 고친 뒤 AI 자체 검수 점수를 다시 매깁니다. 글은 바꾸지 않으며 1분쯤 걸립니다.</span></div></section>`;
  }
  function renderTopicCriteria(topic,evaluation){
    const findings=[...(evaluation.issues||[]),...(evaluation.warnings||[])],template=topic.page1?.template;
    const rows=TOPIC_CRITERIA.filter(([, , , , only])=>!only||only===template).map(([id,name,question,auto])=>{const hit=auto?findings.find(auto):null,status=!auto?"직접 확인":hit?"확인 필요":"자동 확인 통과";return`<li class="${!auto?"manual":hit?"warn":"pass"}"><b>${esc(id)}</b><span><strong>${esc(name)}</strong>${esc(question)}${hit?`<em>${esc(hit.message)}</em>`:""}</span><i>${status}</i></li>`}).join("");
    return`<details class="topic-criteria" open><summary>토픽 기준표 · ${template==="A"?"공통 12 + A 5":"공통 12"}</summary><ol>${rows}</ol></details>`;
  }
  function renderV43ReviewCard(topic){
    const card=topic.reviewCard||TopicV4.reviewCard(topic),final=card.final||{};
    const rows=[
      ["이 토픽의 핵심 상황",card.coreSituation],
      ["Page 1 질문이 실제로 묻는 것",card.pageOneQuestion],
      ["Page 2 기사 요지와 원문 링크",`${card.article||""}${card.sourceLink?` · <a href="${esc(card.sourceLink)}" target="_blank" rel="noopener noreferrer">원문 열기 ↗</a>`:""}`],
      ["토론이 한쪽 답으로 유도되는가",card.leading],
      ["20~60대가 자기 경험으로 답할 수 있는가",card.allAges],
      ["영어 난이도·어색한 문장 여부",card.english],
      ["1페이지·2페이지 소재가 실제로 겹치는가",card.overlap],
      ["최종 판단",`${final.status||"수정 필요"} · ${final.reason||"검수 정보가 없습니다."}`]
    ];
    return `<section class="v43-review-card ${final.status==="공개 가능"?"is-ready":"needs-edit"}"><header><p class="eyebrow">OWNER REVIEW · NOT FOR PRINT</p><h2>원장 검수 카드</h2><strong>${esc(final.status||"수정 필요")}</strong></header>${topicViewSummary(topic)}<ol>${rows.map(([label,value],index)=>`<li><b>${index+1}</b><div><h3>${esc(label)}</h3><p>${value}</p></div></li>`).join("")}</ol></section>`;
  }
  function renderHandout(t,leader=false){
    if(t.generationEngine===TopicV4.VERSION||hasV43HandoutShape(t))return renderTopicV4Handout(t);
    if(t.generationEngine===Simple.VERSION)return renderSimpleHandout(t,leader);
    if(t.generationEngine===Generation.VERSION)return renderGeneratedHandout(t,leader);
    if(t.conversationFlow)return renderConversationHandout(t,leader);
    return `<article class="a4-topic" data-print-topic="${esc(t.date)}">
      <section class="a4-page">${printHeader(t,1,leader)}<div class="handout-body page-one">
        ${handoutSection("TODAY'S GOAL",bilingual(t.goal.en,t.goal.ko),"goal")}
        ${handoutSection("TOPIC HOOK",bilingual(t.hook.en,t.hook.ko),"hook")}
        ${handoutSection("SMALL TALK",handoutQuestions(t.smallTalk))}
        ${handoutSection("QUICK ACTIVITY",handoutActivity(t.quickActivity))}
        ${handoutSection("EASY ENTRY",handoutQuestions(t.easyEntry,{follow:true}))}
        ${leader?handoutSection("LEADER CHECK","<p>Small Talk 10 min · Quick Activity 10 min · Easy Entry 20 min</p>","leader-only"):""}
      </div><footer>${esc(t.title.en)}<span>1 / 2</span></footer></section>
      <section class="a4-page">${printHeader(t,2,leader)}<div class="handout-body page-two">
        ${handoutSection("MAIN DISCUSSION",handoutQuestions(t.mainDiscussion,{deep:true}))}
        ${handoutSection("MID-GAME",handoutActivity(t.midGame))}
        ${handoutSection("USEFUL PHRASES",`<div class="handout-phrases">${t.usefulPhrases.map(p=>`<div><strong>${esc(p.en)}</strong><span>${esc(p.ko)}</span><small>${esc(p.usage)}</small></div>`).join("")}</div>`)}
        ${handoutSection("FINAL ROUND",`${bilingual(t.finalRound.questionEn,t.finalRound.questionKo)}<p class="final-starter"><b>STARTER</b> ${esc(t.finalRound.starter)}</p>`)}
        ${leader?handoutSection("LEADER NOTES",`<p>${esc(t.leaderNotes.recommendedSkip)}</p><p>${esc(t.leaderNotes.sensitiveWarning)}</p><p>${t.leaderNotes.whenConversationStops.map(esc).join(" · ")}</p>`,"leader-only"):""}
      </div><footer>${esc(t.title.en)}<span>2 / 2</span></footer></section>
    </article>`;
  }
  function actionCue(label,text){
    const meta={START:["1","시작"],SAY:["●","말하기"],ADD:["+","덧붙이기"],ASK:["→","질문하기"],REACT:["↺","반응하기"]}[label]||["•",""];
    return `<p class="action-cue ${label.toLowerCase()}"><b><i aria-hidden="true">${meta[0]}</i>${label}<small>${meta[1]}</small></b><span>${esc(text)}</span></p>`;
  }
  const safeMinutes=(value,fallback)=>Number.isFinite(Number(value))?Math.max(0,Math.min(90,Number(value))):fallback;
  function actionRow(item){
    const story=Boolean(item.storySteps);
    return `<div class="action-row">${actionCue("START",item.sayFrame||item.storySteps?.[0]||"My answer is...")}${actionCue("ADD","Add one detail.")}${actionCue("GO FURTHER","Ask and react.")}</div>`;
  }
  function materialCards(items){
    return `<div class="material-grid">${(items||[]).map(item=>`<article class="material-card"><b>${esc(item.title)}</b><p>${esc(item.contentEn)}</p><small>${esc(item.contentKo)}</small>${item.type==="reviewText"?`<div class="evidence-choice"><span>□ BUY</span><span>□ DON'T BUY</span><i>MARK ONE DETAIL · 근거 한 곳 표시</i></div>`:""}</article>`).join("")}</div>`;
  }
  function renderEvidenceSessionOne(t,one,leader){
    const [real,evidence,story]=one.rounds,storyItem=one.storyPrompts[0];
    const evidenceStepsEn=["Read all three reviews.","For each review, choose BUY or DON'T BUY.","Mark one detail that influenced your choice.","Choose one review and explain your decision for 30 seconds.","Ask someone with the opposite choice.","Decide whether to change your mind."];
    const evidenceStepsKo=["리뷰 3개를 모두 읽으세요.","각 리뷰마다 살지 말지 고르세요.","선택에 영향을 준 문장 하나를 표시하세요.","리뷰 하나를 골라 30초 동안 이유를 말하세요.","반대 선택을 한 사람에게 질문하세요.","상대 의견을 듣고 선택을 바꿀지 정하세요."];
    return `<section class="session-banner"><b>SESSION 1 · 50 MINUTES</b><span>ITEM · 실제 물건 → EVIDENCE · 리뷰 판단 → STORY · 경험 이야기</span></section>
      <section class="timed-round real-item"><h2>${esc(real.title)} · ${safeMinutes(real.minutes,12)} MIN</h2><strong>${esc(real.goalEn)}</strong><small>${esc(real.goalKo)}</small><p>${esc(real.instructionEn)}<small>${esc(real.instructionKo)}</small></p><div class="prompt-line">${real.prompts.map(prompt=>`<span>${esc(prompt)}</span>`).join("")}</div><b class="turn-rule">45 SEC EACH · NEXT PERSON ASKS ONE QUESTION · EVERYONE FINISHES BEFORE THE NEXT ROUND<small>한 명당 45초 · 다음 사람이 질문 1개 · 전원이 끝난 뒤 이동</small></b>${leader?`<aside class="leader-inline"><b>LEADER</b><span>시계 방향 · 45초씩 · 다음 사람이 질문 1개 · 전원 완료 전 이동 금지</span><i>“Let’s hear from someone new.” · “You have 20 seconds left.”</i></aside>`:""}</section>
      <section class="timed-round evidence-round"><h2>${esc(evidence.title)} · ${safeMinutes(evidence.minutes,18)} MIN</h2><strong>${esc(evidence.goalEn)}</strong><small>${esc(evidence.goalKo)}</small>${materialCards(t.conversationMaterials)}<ol class="bilingual-steps">${evidenceStepsEn.map((step,index)=>`<li><b>${esc(step)}</b><span>${esc(evidenceStepsKo[index])}</span></li>`).join("")}</ol><div class="activity-language"><b>I would buy it because...</b><b>I would skip it because...</b><b>Can you change my mind?</b><b>I still disagree because...</b></div>${leader?`<aside class="leader-inline"><b>LEADER</b><span>A/B/C를 모두 판단하게 하고 반대 선택끼리 연결하세요. 시간이 부족하면 Review C를 생략할 수 있습니다.</span></aside>`:""}</section>
      <section class="timed-round story-round"><h2>${esc(story.title)} · ${safeMinutes(story.minutes,20)} MIN</h2><strong>${esc(storyItem.questionEn)}</strong><small>${esc(storyItem.questionKo)}</small><div class="story-path-inline">${storyItem.storySteps.map(step=>`<span>${esc(step)}</span>`).join("")}</div><p class="alternative">${esc(storyItem.noExperienceAlternative)}</p><b class="turn-rule">60 SEC EACH · NEXT PERSON MUST ASK A FOLLOW-UP · USE A DIFFERENT PHRASE FROM “SAY THIS.”<small>한 명당 60초 · 다음 사람은 후속 질문 · SAY THIS에서 서로 다른 표현 사용</small></b>${leader?`<aside class="leader-inline"><b>LEADER</b><span>짧은 답은 명사+이유도 인정하고, 여유 있는 참가자는 후속 질문을 추가하게 하세요.</span></aside>`:""}</section>
      <section class="words"><h2>SAY THIS</h2><ul>${one.phrases.map(item=>`<li>${item.purpose?`<i>${esc(item.purpose)}</i>`:""}<strong>${esc(item.en)}</strong><span>${esc(item.ko)}</span></li>`).join("")}</ul></section>
      ${leader?"":`<section class="notes-lines"><h2>NOTES · 기억하고 싶은 표현</h2><i></i><i></i><i></i></section>`}
      ${leader?`<section class="leader-strip"><h2>TIME CUT</h2><ul><li>Real Item 12 → 8분</li><li>Evidence 18 → 12분</li><li>Story 20 → 12분</li><li>Write the Fake는 최소 15분 유지</li></ul></section>`:""}`;
  }
  function renderSessionTwo(two,leader){
    const main=two.mainActivity,secondary=two.secondaryActivity,decision=two.groupDecision;
    const stepsKo=main.stepsKo||main.steps.map(()=>main.goalKo||"순서대로 활동을 진행하세요.");
    return `<section class="session-banner"><b>SESSION 2 · ${safeMinutes(two.minutes,40)} MINUTES</b><span>RESET · 환기 → CREATE · 만들기 → DEBATE · 대결 → DECIDE · 결정</span></section>
      <section class="session-reset"><h2>${esc(two.reset.titleEn)} · ${safeMinutes(two.reset.minutes,5)} MIN</h2><strong>${esc(two.reset.instructionEn)}</strong><small>${esc(two.reset.instructionKo)}</small></section>
      <section class="main-activity"><h2>${esc(main.titleEn)} · ${safeMinutes(main.minutes,20)} MIN</h2><strong>${esc(main.goalEn)}</strong><small>${esc(main.goalKo)}</small><ol class="bilingual-steps">${main.steps.map((step,index)=>`<li><b>${esc(step)}</b><span>${esc(stepsKo[index])}</span></li>`).join("")}</ol>${main.roles?.length?`<div class="assigned-role-briefs">${main.roles.map(role=>`<b>${esc(role.name)}<span>${esc(role.brief)}</span><small>${esc(role.briefKo)}</small></b>`).join("")}</div>`:""}<div class="mission-options sentence-options">${main.options.map(option=>`<span>${esc(option)}</span>`).join("")}</div>${main.privateAnswer?`<div class="private-answer"><b>${esc(main.privateAnswer.labelEn)}</b><small>${esc(main.privateAnswer.labelKo)}</small>${main.privateAnswer.choices.map(choice=>`<span>□ ${esc(choice)}</span>`).join("")}</div>`:""}<div class="activity-language">${main.use.map(line=>`<b>${esc(line)}</b>`).join("")}</div>${leader?`<aside class="leader-inline"><b>LEADER</b><span>${main.titleEn==="WRITE THE FAKE"?"예시 한 쌍을 먼저 보여주고 종이를 가리게 하세요. 전원이 추측과 이유를 말한 뒤 공개합니다.":"모든 참가자의 준비·발화·질문·반박을 확인하세요."}</span>${main.titleEn==="WRITE THE FAKE"?`<i>Sentence 1: It arrived two days late. · Sentence 2: The seller sent a handwritten apology.</i>`:""}</aside>`:""}</section>
      ${secondary?`<section class="assigned-opposition"><h2>${esc(secondary.titleEn)} · ${safeMinutes(secondary.minutes,10)} MIN</h2><strong>${esc(secondary.contextEn)}</strong><small>${esc(secondary.contextKo)}</small><p>${esc(secondary.scenarioEn)}<small>${esc(secondary.scenarioKo)}</small></p><p class="team-assignment">${esc(secondary.assignmentEn)}<small>${esc(secondary.assignmentKo)}</small></p><div>${secondary.roles.map(role=>`<b>${esc(role.name)} · ${esc(role.nameKo)}<span>${esc(role.brief)}</span><small>${esc(role.briefKo)}</small></b>`).join("")}</div><p>${esc(secondary.rule)}<small>${esc(secondary.ruleKo)}</small></p><div class="activity-language">${secondary.use.map(line=>`<b>${esc(line)}</b>`).join("")}</div>${leader?`<aside class="leader-inline"><b>LEADER</b><span>팀을 배정하고 홀수 인원은 Judge로 지정하세요. 전원 한 문장, 팀별 반박 한 번을 확인하세요.</span></aside>`:""}</section>`:""}
      <section class="group-decision"><h2>${secondary?"FINAL DECISION":"GROUP DECISION"} · ${safeMinutes(decision.minutes,10)} MIN</h2><strong>${esc(decision.promptEn)}</strong><small>${esc(decision.promptKo)}</small><b class="everyone-rule">${esc(decision.everyoneSpeaksRule)}<small>${esc(decision.everyoneSpeaksRuleKo||"모두 한 번 이상 말한 뒤 결정하세요.")}</small></b><div class="result-line">OUR RESULT:</div></section>
      ${two.finalRound?.minutes?`<section class="conversation-final"><h2>FINAL ROUND · ${safeMinutes(two.finalRound.minutes,5)} MIN</h2><strong>${esc(two.finalRound.questionEn)}</strong><small>${esc(two.finalRound.questionKo)}</small>${actionCue("SAY",two.finalRound.sayFrame)}</section>`:""}
      ${leader?`<section class="leader-strip leader-page-two"><h2>LEADER TIME · SESSION 2</h2><ul><li>${secondary?"Reset Vote 5 · Write the Fake 20 · Star Fight 10 · Final Decision 5":"Reset 5 · Main Activity 20 · Group Decision 10 · Final Round 5"}</li><li>어려운 참가자는 명사+짧은 이유를 인정하고, 가능한 참가자는 follow-up 또는 반박을 추가합니다.</li><li>Write the Fake는 최소 15분, Final Decision은 5분을 유지하세요.</li></ul></section>`:""}`;
  }
  function renderConversationHandout(t,leader=false){
    const flow=t.conversationFlow,one=t.sessionOne||{minutes:50,quickStarts:flow.quickStarts,storyPrompts:flow.storyPrompts,talkRounds:flow.talkRounds.slice(0,1),phrases:flow.topicPhrases},two=t.sessionTwo;
    const quick=one.quickStarts.map((item,index)=>`<article class="start-card"><strong>${index+1}. ${esc(item.questionEn)}</strong><small>${esc(item.questionKo)}</small>${item.options?.length?`<div class="choice-row">${item.options.map(option=>`<span>□ ${esc(option)}</span>`).join("")}</div>`:""}${actionRow(item)}</article>`).join("");
    const stories=one.storyPrompts.map((item,index)=>`<article class="story-card"><strong>${index+1}. ${esc(item.questionEn)}</strong><small>${esc(item.questionKo)}</small><ol>${item.storySteps.map(step=>`<li>${esc(step)}</li>`).join("")}</ol>${actionRow(item)}<p class="alternative">${esc(item.noExperienceAlternative)}</p></article>`).join("");
    const rounds=one.talkRounds.map((item,index)=>`<article class="round-card"><strong>${index+1}. ${esc(item.questionEn)}</strong><small>${esc(item.questionKo)}</small>${actionRow(item)}</article>`).join("");
    const phrases=one.phrases.map(item=>`<li><strong>${esc(item.en)}</strong><span>${esc(item.ko)}</span></li>`).join("");
    const guide=flow.leaderGuide||{};
    return `<article class="a4-topic conversation-handout v4-handout ${t.topicMode==="context"?"context-handout":""} ${one.format==="evidenceRounds"?"evidence-handout":""} ${leader?"leader-handout":""}" data-print-topic="${esc(t.date)}" data-talkflow-standard="v2" data-template-version="${leader?STANDARD.leaderTemplate:STANDARD.studentTemplate}">
      <section class="a4-page">${printHeader(t,1,leader)}<div class="handout-body conversation-page page-one">
        ${one.format==="evidenceRounds"?renderEvidenceSessionOne(t,one,leader):`<section class="session-banner"><b>SESSION 1 · ${one.minutes} MINUTES</b><span>START → STORY → TALK</span></section>
        ${t.topicMode==="context"?`<section class="common-brief"><div><h2>60-SECOND BRIEF</h2>${t.commonGround.briefEn.map((line,index)=>`<p><b>${index+1}</b>${esc(line)}<small>${esc(t.commonGround.briefKo[index])}</small></p>`).join("")}<div class="brief-extra"><span>EXAMPLE · ${esc(t.commonGround.exampleEn)}</span><b>${t.commonGround.keywords.map(esc).join(" · ")}</b></div><div class="brief-source">${esc(t.sourceMaterial.publisher)} · ${esc(t.sourceMaterial.title)} · ${esc(t.sourceMaterial.publishedAt)}</div></div>${t.sourceMaterial.qrEnabled&&t.sourceMaterial.qrAsset?`<a class="brief-qr" href="${esc(t.sourceMaterial.url)}"><img src="${esc(t.sourceMaterial.qrAsset)}" alt="More context QR"><span>More context<br>선택 자료 보기</span></a>`:""}</section>`:""}
        <section class="how-to-use"><h2>HOW TO USE</h2><p><b>START</b><b>ADD</b><b>GO FURTHER</b></p></section><b class="turn-rule">CHOOSE PRIVATELY · 45 SEC EACH · NEXT PERSON ASKS · EVERYONE BEFORE THE NEXT STEP</b>
        ${t.conversationMaterials?.length?`<section class="conversation-material"><h2>USE THIS EVIDENCE</h2>${materialCards(t.conversationMaterials)}</section>`:""}
        <section><h2>START NOW</h2><div class="start-grid">${quick}</div></section>
        <section><h2>TELL YOUR STORY</h2><div class="story-grid">${stories}</div></section>
        <section><h2>TALK TOGETHER</h2><div class="round-grid">${rounds}</div></section>
        <section class="words"><h2>SAY THIS</h2><p class="section-hint">Use one phrase when you share your answer.</p><ul>${phrases}</ul></section>
        ${leader?`<section class="leader-strip"><h2>LEADER CHECK · SESSION 1</h2><ul><li>Start 10 · Story 20 · Talk 15 · Wrap 5.</li><li>One turn each; use the no-experience path without pressure.</li></ul></section>`:""}`}
      </div><footer>${esc(t.title.en)}<span>1 / 2</span></footer></section>
      <section class="a4-page">${printHeader(t,2,leader)}<div class="handout-body conversation-page page-two">
        ${renderSessionTwo(two,leader)}
      </div><footer>${esc(t.title.en)}<span>2 / 2</span></footer></section>
    </article>`;
  }
  function renderPrintCollection(){
    if(isPublishedPrintRoute()&&publishedPrint.loading)return `<div class="generation-blocked"><p class="eyebrow">THEBOX TOPIC</p><h1>승인된 오늘의 토픽을 불러오는 중입니다.</h1><p>잠시만 기다려 주세요.</p></div>`;
    if(isPublishedPrintRoute()&&publishedPrint.error)return `<div class="generation-blocked"><p class="eyebrow">THEBOX TOPIC</p><h1>승인된 토픽을 불러오지 못했습니다.</h1><p>${esc(publishedPrint.error)}</p></div>`;
    const items=[topics[activeDate]].filter(Boolean);
    if(!items.length)return empty();
    const published=isPublishedPrintRoute(),blocked=published?[]:items.filter(topic=>!canPreviewTopic(topic));
    if(blocked.length)return `<div class="generation-blocked"><p class="eyebrow">PRINT BLOCKED</p><h1>완성되지 않은 토픽은 PDF로 출력할 수 없습니다.</h1><p>${blocked.map(topic=>`${esc(topic.date)} · ${esc(lifecycleState(topic).label)}`).join("<br>")}</p><button class="button secondary" data-action="calendar">월 목록으로 돌아가기</button></div>`;
    document.title=`${items[0].date}_TheBox_Topic_${safeFilename(managerTopicTitle(items[0]))}`;
    const canConfirm=!published&&items[0].quality?.status==="approved"&&!["checked","printed"].includes(items[0].operatorStatus?.printStatus);
    const copies=published?publishedPrint.copies:1,pagesPerTopic=2,roleLabel=published?"승인된 원본 토픽":"오늘의 토픽";
    const pages=items.flatMap(topic=>Array.from({length:copies},()=>renderHandout(topic,false))).join("");
    return `<div class="print-toolbar">${published?"":`<button class="button secondary" data-action="calendar">← 월 목록으로</button>`}<span>${roleLabel} · ${copies}부 · ${pagesPerTopic*copies}페이지</span>${canConfirm?`<button class="button secondary" data-action="confirm-print">A4 확인 완료</button>`:""}<button class="button primary" data-action="print-now">PDF 저장 / 인쇄</button></div><div class="paper-stack">${pages}</div>`;
  }
  function safeFilename(value){return String(value||"topic").replace(/[\\/:*?"<>|]/g,"").replace(/\s+/g,"_")}
  function empty(){return `<div class="empty-state"><p class="eyebrow">OPEN A DATE</p><h1>선택한 날짜에 토픽이 없습니다.</h1><p>관리 화면에서 새 토픽을 만들거나 JSON을 가져와 시작하세요.</p><button class="button primary" data-action="create">새 토픽 만들기</button></div>`}
  function hero(t){return `<header class="topic-hero"><p class="eyebrow">${esc(t.date)} · ${esc(t.category).toUpperCase()}</p><h1>${esc(t.title.en)}<span class="ko-title">${esc(t.title.ko)}</span></h1><div class="topic-meta"><span class="chip">◷ ${t.leaderNotes.estimatedMinutes} min</span><span class="chip">같은 질문 · 다양한 깊이</span>${t.quality.status==="approved"?'<span class="chip">✓ Approved</span>':""}</div></header>`}
  function progress(){return `<nav class="progress-strip" aria-label="진행 섹션">${SECTION_LABELS.map((label,i)=>`<button data-scroll="section-${i+1}">${i+1}. ${label}</button>`).join("")}</nav>`}
  function heading(i,title){return `<div class="section-heading"><div><span class="section-num">STEP ${String(i).padStart(2,"0")}</span><h2>${title}</h2></div><button class="collapse" aria-label="${title} 접기 또는 펼치기">−</button></div>`}
  function dailyNav(t,mode){
    const dates=Object.keys(topics).sort(),index=dates.indexOf(t.date);
    const printActions=canPreviewTopic(t)?`<button data-open="${t.date}:print">토픽 A4</button>`:"";
    const pageSwitch=mode==="topic"?`<div class="route-page-switch" aria-label="미리보기 페이지"><button class="${previewPage==="1"?"is-active":""}" data-preview-page="1">1페이지</button><button class="${previewPage==="2"?"is-active":""}" data-preview-page="2">2페이지</button></div>`:"";
    return `<div class="daily-nav"><button data-action="calendar">← 토픽 목록</button><div><strong>${t.date} · ${weekday(t.date)}</strong><span>${lifecycleState(t).label} · 마지막 저장 ${new Date(t.updatedAt||t.createdAt).toLocaleString("ko-KR")}</span>${t.generatedConversation&&![TopicV4.VERSION,Simple.VERSION].includes(t.generationEngine)?'<small class="legacy-format-badge">이전 형식</small>':""}</div><nav class="topic-tabs" aria-label="선택한 토픽"><button class="${mode==="admin"?"is-active":""}" data-open="${t.date}:admin">내용 검수</button><button class="${mode==="topic"?"is-active":""}" data-open="${t.date}:topic" ${canPreviewTopic(t)?"":"disabled"}>오늘의 토픽</button></nav>${pageSwitch}<button data-prev-next="${dates[index-1]||""}" ${index<=0?"disabled":""} aria-label="이전 날짜">←</button><button data-prev-next="${dates[index+1]||""}" ${index<0||index>=dates.length-1?"disabled":""} aria-label="다음 날짜">→</button></div>`;
  }
  function bilingual(en,ko){return `<div class="bilingual"><div class="en">${esc(en)}</div><div class="ko" lang="ko">${esc(ko)}</div></div>`}
  function questions(items,mode="easy",leader=false){
    return `<div class="question-list">${items.map((q,i)=>`<article class="question">${leader?`<label class="checkline"><input type="checkbox" data-check="${mode}-${i}"><span>`:""}${bilingual(q.questionEn,q.questionKo)}<div class="starter"><b>STARTER</b>${esc(q.starter)}</div>${mode==="main"?`<div class="followups"><div class="followup"><b>KEEP IT GOING</b>${esc(q.exampleFollowUp)}</div><div class="followup"><b>GO DEEPER</b>${esc(q.deeperFollowUp)}</div></div>`:q.followUp?`<div class="followups"><div class="followup"><b>KEEP IT GOING</b>${esc(q.followUp)}</div></div>`:""}${leader?"</span></label>":""}</article>`).join("")}</div>`;
  }
  function activity(a){return `<div class="activity">${bilingual(a.titleEn,a.titleKo)}<p>${esc(a.instructionEn)}</p><p class="ko">${esc(a.instructionKo)}</p><div class="option-grid">${a.options.map(o=>`<div class="option">${esc(o)}</div>`).join("")}</div></div>`}
  function card(i,title,body){return `<section class="flow-card" id="section-${i}">${heading(i,title)}${body}</section>`}
  function failedSection(failure){if(failure?.type==="structured_content_error"||failure?.error?.type==="structured_content_error"||typeof failure?.candidate?.session1==="string"||typeof failure?.candidate?.session2==="string")return"content";const location=String(failure?.issues?.[0]?.location||failure?.issues?.[0]||failure?.stage||"content");if(location.includes("story"))return"story";if(location.includes("easyTalk"))return"easyTalk";if(location.includes("realTalk"))return"realTalk";if(location.includes("expressions"))return"expressions";if(location.includes("activity")||location.includes("groupResult")||location.includes("thinkHarder")||location.includes("finalQuestion"))return"activity";return failure?.stage==="plan"?"plan":"content"}
  function generationBlocked(t,detailed=false){
    const interrupted=t.operatorStatus?.generationStatus==="interrupted",failed=t.operatorStatus?.generationStatus==="failed"||interrupted,title=interrupted?"GENERATION INTERRUPTED":failed?"GENERATION FAILED":"LEGACY OR INVALID DRAFT",failure=t.generationFailure||{},section=failedSection(failure),source=t.originalDraft||t,issues=(failure.issues||[]).map(item=>typeof item==="string"?{location:section,message:item}:item),bilingualFailure=issues.some(item=>item.id==="Q7"&&String(item.location||"").includes("session1.story")),participationFailure=issues.some(item=>String(item.location||"")==="session2.activity.participationKo"),malformedField=failure.malformedField||failure.error?.malformedField||(["session1","session2"].find(field=>typeof failure.candidate?.[field]==="string")||""),failureType=failure.error?.type||failure.type||"",structuralFailure=failureType==="structured_content_error"||Boolean(malformedField),incompleteFailure=failureType==="incomplete_response",refusalFailure=failureType==="refusal",displayTitle=incompleteFailure?"본문 생성이 중간에 끝났습니다.":refusalFailure?"이 주제로는 내용을 생성할 수 없습니다.":structuralFailure?"생성된 내용의 형식을 확인해야 합니다.":bilingualFailure?"내용 확인 필요":participationFailure?"활동 참여 단계 확인":title;
    if(!detailed)return `<section class="generation-blocked"><p class="eyebrow">CONTENT UNAVAILABLE</p><h1>아직 준비 중인 토픽입니다.</h1><p>관리자가 내용을 확인한 뒤 공개할 예정입니다.</p></section>`;
    const issueList=incompleteFailure?`<p class="approval-warning">본문 생성이 중간에 끝났습니다.</p>`:refusalFailure?`<p class="approval-warning">이 주제로는 내용을 생성할 수 없습니다.</p>`:structuralFailure?`<p class="approval-warning">생성된 내용의 형식을 확인해야 합니다.</p>`:bilingualFailure?`<p class="approval-warning">영어와 한국어 Story의 핵심 정보가 일치하지 않아 저장하지 않았습니다.</p>`:participationFailure?`<p class="approval-warning">활동 진행에 필요한 참여 단계가 빠졌습니다.</p>`:issues.length?`<ul class="issue-list">${issues.map(item=>`<li class="critical"><strong>${esc(item.location||section)}</strong><span>${esc(item.message||String(item))}</span></li>`).join("")}</ul>`:`<p class="approval-warning">${esc(failure.message||"생성 응답을 받지 못했습니다.")}</p>`;
    const error=failure.error||{},details=failed?`<dl class="failure-meta"><div><dt>실패 단계</dt><dd>${esc(error.stage||failure.stage||section)}</dd></div><div><dt>오류 유형</dt><dd>${esc(error.type||"generation_error")}</dd></div>${error.stopReason||failure.stopReason?`<div><dt>종료 상태</dt><dd>${esc(error.stopReason||failure.stopReason)}</dd></div>`:""}${error.schemaValidationType||failure.schemaValidationType?`<div><dt>형식 검증</dt><dd>${esc(error.schemaValidationType||failure.schemaValidationType)}</dd></div>`:""}${structuralFailure?`<div><dt>형식 오류 필드</dt><dd>${esc(malformedField||"-")}</dd></div><div><dt>예상 형식</dt><dd>${esc(error.expectedType||failure.expectedType||"object")}</dd></div><div><dt>받은 형식</dt><dd>${esc(error.receivedType||failure.receivedType||(malformedField?"string":"-"))}</dd></div>`:""}<div><dt>사용 모델</dt><dd>${esc(error.modelId||failure.modelId||"선택 안 됨")}</dd></div><div><dt>HTTP 상태</dt><dd>${esc(error.httpStatus||"-")}</dd></div><div><dt>마지막 시도</dt><dd>${esc(error.lastAttemptAt||t.updatedAt||"-")}</dd></div></dl>`:"";
    const failedGenerationEngine=t.generationEngine===TopicV4.VERSION?TopicV4:Simple;
    const separationFailure=issues.some(item=>String(item.location||"")==="content.separation");
    const canRetryContent=!separationFailure&&(failure.stage==="content"||failure.error?.stage==="content")&&failure.plan&&failedGenerationEngine.validatePlan(failure.plan,t.generationRequest||{}).ok;
    const actions=interrupted?`<button class="button primary" data-action="regenerate-v2">다시 생성</button><details><summary class="button secondary">초안 보기</summary><pre>${esc(JSON.stringify(source,null,2))}</pre></details>`:failed?bilingualFailure?`<button class="button primary" data-action="regenerate-v2">전체 다시 생성</button><button class="button secondary" data-action="settings">모델 설정 확인</button>`:canRetryContent?`<button class="button primary" data-failed-regenerate="content">본문 다시 생성</button><button class="button secondary" data-action="regenerate-v2">전체 다시 생성</button><button class="button secondary" data-action="settings">모델 설정 확인</button>`:section==="content"?`<button class="button primary" data-action="regenerate-v2">전체 다시 생성</button><button class="button secondary" data-action="settings">모델 설정 확인</button>`:`<button class="button primary" data-failed-regenerate="${esc(section)}">${esc(section)} 섹션만 다시 생성</button><button class="button secondary" data-action="regenerate-v2">전체 다시 생성</button><button class="button secondary" data-action="settings">모델 설정 확인</button>`:`<button class="button primary" data-action="regenerate-v2">새 Conversation-First 구조로 다시 생성</button><button class="button danger" data-action="delete">기존 초안 삭제</button>`;
    return `<section class="generation-blocked"><p class="eyebrow">${displayTitle}</p><h1>${incompleteFailure?"본문 생성이 중간에 끝났습니다.":refusalFailure?"이 주제로는 내용을 생성할 수 없습니다.":structuralFailure?"생성된 내용의 형식을 확인해야 합니다.":interrupted?"생성이 중단되었습니다.":failed?"토픽 내용을 완성하지 못했습니다.":"구형 또는 불완전한 자동 생성 초안입니다."}</h1><p>${interrupted?"이전 생성 작업이 완료되지 않았습니다.<br>작성 중이던 상태는 보존되어 있습니다.":failed?incompleteFailure||refusalFailure||structuralFailure?"성공한 Topic Plan이 보존된 경우 본문만 한 번 다시 생성할 수 있습니다.":bilingualFailure?`실패한 섹션: <b>${esc(section)}</b>`:`실패한 섹션: <b>${esc(section)}</b><br>작성된 초안은 보존했습니다.`:"이 초안은 자동 승인·미리보기·PDF 대상이 아닙니다."}</p>${details}${failed&&!interrupted?issueList:""}<div class="button-row">${actions}</div>${interrupted?"":`<details><summary>${failed?"실패 이유와 생성 진단 보기":"원문 보기"}</summary><pre>${esc(JSON.stringify(failed?safeDiagnostics(error):source,null,2))}</pre></details>`}</section>`;
  }
  function renderGeneratedScreen(t,leader=false){
    return `<header class="generated-topic-hero"><p class="eyebrow">${esc(t.date)} · TODAY’S TOPIC</p><h1>${esc(t.title.en)}</h1><p lang="ko">${esc(t.title.ko)}</p></header><div class="generated-screen">${renderGeneratedHandout(t,false)}</div>`;
  }
  function renderSimpleScreen(t,leader=false){
    return `<header class="preview-toolbar reading-toolbar"><div><strong>오늘의 토픽</strong><span>한 화면에서 읽고 바로 대화하세요 · 인쇄는 A4 2페이지</span></div><button class="button primary" data-open="${t.date}:print">PDF 저장 / 인쇄</button></header><div class="generated-screen preview-surface show-page-${previewPage}">${renderHandout(t,false)}</div>`;
  }
  function renderTopicView(t){
    if(!t)return empty();
    if(!canPreviewTopic(t))return dailyNav(t,"topic")+generationBlocked(t);
    if([TopicV4.VERSION,Simple.VERSION].includes(t.generationEngine)||hasV43HandoutShape(t))return dailyNav(t,"topic")+renderSimpleScreen(t);
    if(t.generationEngine===Generation.VERSION)return dailyNav(t,"topic")+renderGeneratedScreen(t);
    if(t.conversationFlow)return dailyNav(t,"topic")+renderConversationScreen(t);
    return dailyNav(t,"topic")+hero(t)+progress()+
      card(1,"Topic Hook",bilingual(t.hook.en,t.hook.ko))+
      card(2,"Today's Goal",bilingual(t.goal.en,t.goal.ko))+
      card(3,"Small Talk",questions(t.smallTalk,"small"))+
      card(4,"Quick Activity",activity(t.quickActivity))+
      card(5,"Easy Entry",questions(t.easyEntry,"easy"))+
      card(6,"Main Discussion",questions(t.mainDiscussion,"main"))+
      card(7,"Mid-game",activity(t.midGame))+
      card(8,"Useful Phrases",`<div class="phrase-grid">${t.usefulPhrases.map(p=>`<div class="phrase"><strong>${esc(p.en)}</strong><span class="ko">${esc(p.ko)}</span><small>${esc(p.usage)}</small></div>`).join("")}</div>`)+
      card(9,"Final Round",`${bilingual(t.finalRound.questionEn,t.finalRound.questionKo)}<div class="starter"><b>STARTER</b>${esc(t.finalRound.starter)}</div>`);
  }
  function renderConversationScreen(t){
    const flow=t.conversationFlow;
    return `${hero(t)}<nav class="conversation-path" aria-label="회화 진행 순서"><b>CHOOSE</b><b>SAY</b><b>ADD</b><b>ASK</b><b>REACT</b><b>DECIDE</b></nav>
      ${card(1,"Start Now",flow.quickStarts.map(item=>`<article class="screen-conversation-card"><h3>${esc(item.questionEn)}</h3><p class="ko">${esc(item.questionKo)}</p><div class="choice-row">${item.options.map(option=>`<span>${esc(option)}</span>`).join("")}</div>${actionCue("SAY",item.sayFrame)}</article>`).join(""))}
      ${card(2,"Tell Your Story",flow.storyPrompts.map(item=>`<article class="screen-conversation-card"><h3>${esc(item.questionEn)}</h3><ol>${item.storySteps.map(step=>`<li>${esc(step)}</li>`).join("")}</ol>${actionCue("ASK",item.askSomeone)}<p class="ko">${esc(item.noExperienceAlternative)}</p></article>`).join(""))}
      ${card(3,"Talk Together",flow.talkRounds.map(item=>`<article class="screen-conversation-card"><h3>${esc(item.questionEn)}</h3>${actionCue("SAY",item.sayFrame)}${actionCue("ASK",item.askPrompt)}${actionCue("REACT",item.reactionPrompts.join(" / "))}</article>`).join(""))}
      ${card(4,"Group Mission",`<article class="screen-conversation-card mission"><h3>${esc(flow.groupMission.titleEn)}</h3><p>${esc(flow.groupMission.instructionEn)}</p><div class="option-grid">${flow.groupMission.options.map(option=>`<span class="option">${esc(option)}</span>`).join("")}</div><strong>${esc(flow.groupMission.everyoneSpeaksRule)}</strong></article>`)}
      ${card(5,"Final Round",`<article class="screen-conversation-card"><h3>${esc(flow.finalRound.questionEn)}</h3>${actionCue("SAY",flow.finalRound.sayFrame)}</article>`)}`;
  }
  function renderFeedback(t){
    return `<form class="feedback-card" data-feedback-form="${esc(t.id)}"><h2>10초 사용 피드백</h2>
      <label>첫 발화가 쉬웠나요?<select name="firstSpeech"><option>쉬움</option><option>보통</option><option>어려움</option></select></label>
      <label>대화가 이어졌나요?<select name="continuity"><option>잘 이어짐</option><option>보통</option><option>자주 끊김</option></select></label>
      <label>다시 사용할 만한가요?<select name="reuse"><option>추천</option><option>수정 후 사용</option><option>재사용하지 않음</option></select></label>
      <fieldset><legend>문제가 있었던 이유</legend>${["주제가 어려움","질문이 추상적","비슷한 질문 반복","영어가 어려움","활동이 재미없음","개인 경험이 부족함","대화가 짧게 끝남","기타"].map(tag=>`<label><input type="checkbox" name="reason" value="${tag}">${tag}</label>`).join("")}</fieldset>
      <button class="button primary" type="submit">피드백 저장</button></form>`;
  }
  function formatTime(total){const m=String(Math.floor(total/60)).padStart(2,"0"),s=String(total%60).padStart(2,"0");return`${m}:${s}`}
  function sessionSummary(t){
    const one=t.sessionOne,two=t.sessionTwo,oneRows=one.rounds||[
      {title:"START NOW",minutes:10},{title:"TELL YOUR STORY",minutes:20},{title:"TALK TOGETHER",minutes:15},{title:"WRAP",minutes:5}
    ];
    const twoRows=[two.reset,two.mainActivity,two.secondaryActivity,two.groupDecision,two.finalRound].filter(item=>Number(item?.minutes)>0).map((item,index)=>({
      title:item.titleEn||(item===two.groupDecision?(two.secondaryActivity?"FINAL DECISION":"GROUP DECISION"):item===two.finalRound?"FINAL ROUND":`ACTIVITY ${index+1}`),
      minutes:item.minutes
    }));
    const mechanismLabels={personalArtifact:"실제 물건 사용",timedTurn:"순서대로 말하기",informationGap:"서로 다른 정보",assignedOpposition:"반대 역할",openEndedDecision:"그룹 최종 결정"};
    return `<div class="session-meta"><section><h3>SESSION 1 · ${safeMinutes(one.minutes,50)} MIN</h3>${oneRows.map(row=>`<p><b>${esc(row.title)}</b><span>${safeMinutes(row.minutes,0)}분</span></p>`).join("")}</section><section><h3>SESSION 2 · ${safeMinutes(two.minutes,40)} MIN</h3>${twoRows.map(row=>`<p><b>${esc(row.titleEn||row.title)}</b><span>${safeMinutes(row.minutes,0)}분</span></p>`).join("")}</section><section><h3>말하기 장치</h3>${Object.entries(t.speakingMechanisms||{}).filter(([,enabled])=>enabled).map(([key])=>`<p><b>${mechanismLabels[key]||key}</b></p>`).join("")}</section></div>`;
  }

  function renderAdmin(t){
    if(!t)return empty();
    if(t.operatorStatus?.generationStatus==="running")return `${dailyNav(t,"admin")}<section class="generation-blocked"><p class="eyebrow">GENERATION IN PROGRESS</p><h1>Conversation-First 토픽을 생성하고 있습니다.</h1><p>Topic Plan과 Content Fill을 순서대로 처리합니다. 이 화면을 닫았다가 다시 열어 진행이 중단됐다면 아래 버튼으로 같은 요청을 다시 시작하세요.</p><div class="button-row"><button class="button primary" data-action="regenerate-v2">생성 다시 시작</button></div></section>`;
    if(["failed","interrupted"].includes(t.operatorStatus?.generationStatus)||t.generatedConversation&&![TopicV4.VERSION,Simple.VERSION,Generation.VERSION].includes(t.generationEngine))return dailyNav(t,"admin")+generationBlocked(t,true);
    if(t.generationEngine===TopicV4.VERSION){
      const evaluation=TopicV4.evaluate(t),state=evaluation.ready?"사용 가능":"확인 필요",issues=evaluation.issues.map(item=>`<li class="${item.severity}"><strong>${esc(item.location)}</strong><span>${esc(item.message)}</span></li>`).join("");
      return `${dailyNav(t,"admin")}<section class="simple-review-status ${evaluation.ready?"is-ready":"has-errors"}"><p class="eyebrow">THE BOX TOPIC V4.3</p><h2>${state}</h2>${issues?`<ul class="issue-list">${issues}</ul>`:"<p>v4.3 콘텐츠·소재 분리·인쇄 계약을 통과했습니다.</p>"}</section>${renderSelfReview(t)}${renderTopicCriteria(t,evaluation)}${renderV43ReviewCard(t)}<section class="operator-review simple-operator-review"><div class="review-heading"><div><p class="eyebrow">승인 전 확인</p><h2>A4 첫 장 + Article</h2></div></div>${renderReviewArticleSource(t.page2?.source)}<button class="review-preview-grid" data-preview-modal aria-label="오늘의 토픽 A4 두 페이지 크게 보기">${renderTopicV4Handout(t)}</button></section>${renderV43Editor(t)}<section class="pinned-article"><label for="pinned-article-url">2부 기사 주소 지정 <span>선택</span></label><input id="pinned-article-url" type="url" inputmode="url" autocomplete="off" placeholder="https://… 기사 주소를 붙여넣고 'Article 다시 생성'을 누르세요"><p>비워 두면 자동으로 고릅니다. 기사 목록에 있는 최근 기사만 쓸 수 있고, 지정한 기사는 겹침 검사를 건너뜁니다.</p></section><section class="review-actions simple-review-actions"><button class="button secondary" data-v41-regenerate="page1">첫 장 다시 생성</button><button class="button secondary" data-v41-regenerate="page2">Article 다시 생성</button><button class="button secondary" data-action="regenerate-v2">전체 다시 생성</button><button class="button secondary" data-open="${t.date}:print" ${evaluation.ready?"":"disabled"}>미리보기</button><button class="button primary approve-button" data-action="approve-save" ${evaluation.ready?"":"disabled aria-disabled=\"true\""}>승인하고 저장</button>${t.quality?.status==="approved"?`<button class="button primary" data-publish-topic="${t.date}">멤버에게 공개</button>`:""}<button class="button danger" data-action="delete">삭제</button></section><dialog class="a4-preview-dialog"><button class="dialog-close" data-preview-close>닫기</button><div>${renderTopicV4Handout(t)}</div></dialog><details class="advanced-editor"><summary>생성 데이터</summary><pre>${esc(JSON.stringify(t,null,2))}</pre></details>`;
    }
    if(t.generationEngine===Simple.VERSION){
      const evaluation=Simple.evaluate(t,Object.values(topics)),state=evaluation.blockers.length?"생성 실패":evaluation.issues.length?"확인 필요":"사용 가능";
      const issues=evaluation.issues.map(item=>`<li class="${item.severity}"><strong>${esc(item.location)}</strong><span>${esc(item.message)}</span></li>`).join("");
      const score=evaluation.quality||t.contentQuality,scoreRows=score?Object.entries(score.scores).map(([key,value])=>`<li><strong>${esc(key)}</strong><span>${value}</span></li>`).join(""):"";
      return `${dailyNav(t,"admin")}<section class="simple-review-status ${evaluation.blockers.length?"has-errors":"is-ready"}"><p class="eyebrow">SIMPLE CONVERSATION</p><h2>${state}</h2>${issues?`<ul class="issue-list">${issues}</ul>`:"<p>멤버에게 공개할 오늘의 토픽을 확인한 뒤 승인하세요.</p>"}</section><section class="operator-review simple-operator-review"><div class="review-heading"><div><p class="eyebrow">승인 전 확인</p><h2>오늘의 토픽 A4 1·2페이지</h2></div></div><button class="review-preview-grid" data-preview-modal aria-label="오늘의 토픽 A4 두 페이지 크게 보기">${renderSimpleHandout(t)}</button></section><section class="review-actions simple-review-actions"><details class="regeneration-menu"><summary class="button secondary">부분 다시 생성 ▾</summary><div>${[["story","Story만 다시 만들기"],["easyTalk","Easy Talk만 다시 만들기"],["realTalk","Real Talk만 다시 만들기"],["expressions","Today’s English만 다시 만들기"],["activity","Activity만 다시 만들기"],["korean","한국어만 다시 확인하기"]].map(([key,label])=>`<button data-simple-regenerate="${key}">${label}</button>`).join("")}</div></details><button class="button secondary" data-action="regenerate-v2">전체 다시 생성</button><button class="button secondary" data-open="${t.date}:print" ${evaluation.blockers.length?"disabled":""}>미리보기</button><button class="button primary approve-button" data-action="approve-save" ${evaluation.blockers.length?"disabled aria-disabled=\"true\"":""}>승인하고 저장</button>${t.quality?.status==="approved"?`<button class="button primary" data-publish-topic="${t.date}">멤버에게 공개</button>`:""}</section><dialog class="a4-preview-dialog"><button class="dialog-close" data-preview-close>닫기</button><div>${renderSimpleHandout(t)}</div></dialog><details class="advanced-editor"><summary>고급 QA 및 생성 데이터${score?` · ${score.total}/100`:""}</summary>${scoreRows?`<ul class="simple-score-list">${scoreRows}</ul>`:""}<pre>${esc(JSON.stringify(t,null,2))}</pre></details>`;
    }
    if(t.generationEngine===Generation.VERSION){
      const evaluation=Generation.evaluate(t,Object.values(topics)),printReady=t.operatorStatus?.printValidation?.status==="ready"&&["checked","printed"].includes(t.operatorStatus?.printStatus);
      const gateClass=evaluation.blockers.length?"draft":evaluation.warnings.length?"warning":"approved";
      const gateLabel=evaluation.blockers.length?`승인 차단 · BLOCKER ${evaluation.blockers.length}개`:evaluation.warnings.length?`경고 ${evaluation.warnings.length}개 · 승인 가능`:"승인 가능 · 검사 통과";
      const renderSafe=!evaluation.blockers.some(item=>item.id==="B1");
      const issueItems=evaluation.issues.map(item=>`<li class="${item.severity==="blocker"?"critical":"warning"}"><strong>${esc(item.id)} · ${esc(item.location)}</strong><span>${esc(item.message)}</span></li>`).join("");
      return `${dailyNav(t,"admin")}<section class="quality-panel ${gateClass}"><h2>${gateLabel}</h2><div class="readiness-split"><span class="${evaluation.blockers.length?"":"ready"}">BLOCKER ${evaluation.blockers.length}</span><span class="${evaluation.warnings.length?"warning":"ready"}">WARNING ${evaluation.warnings.length}</span><span class="${printReady?"ready":""}">PRINT ${printReady?"READY":"REVIEW"}</span></div>${issueItems?`<ul class="issue-list">${issueItems}</ul>`:`<p lang="ko">B1~B11과 W1~W12 검사를 모두 통과했습니다.</p>`}</section><section class="operator-review"><div class="review-heading"><div><p class="eyebrow">BOUND-FIELD APPROVAL GATE · 승인 전 확인</p><h2>토픽 A4 1·2페이지</h2></div><span>${evaluation.issues.length}개 확인 항목</span></div>${renderSafe?`<button class="review-preview-grid" data-preview-modal aria-label="토픽 A4 두 페이지 크게 보기">${renderGeneratedHandout(t)}</button>`:`<p class="approval-warning">필수 섹션 누락으로 미리보기를 만들 수 없습니다.</p>`}</section><section class="review-actions"><button class="button secondary" data-action="regenerate-v2">새 형식으로 다시 생성</button>${evaluation.ready?`<button class="button secondary" data-open="${t.date}:print">토픽 A4 미리보기</button>`:""}<button class="button primary approve-button" data-action="approve-save" ${evaluation.blockers.length?"disabled aria-disabled=\"true\"":""}>승인하고 저장</button><button class="button danger" data-action="delete">삭제</button></section>${renderSafe?`<dialog class="a4-preview-dialog"><button class="dialog-close" data-preview-close>닫기</button><div>${renderGeneratedHandout(t)}</div></dialog>`:""}<details class="advanced-editor"><summary>생성 데이터 및 원문 보기</summary><pre>${esc(JSON.stringify(t,null,2))}</pre></details>`;
    }
    const result=validateTopic(t),qStatus=result.status==="approved"?"approved":result.status==="review"?"review":"draft";
    const conversation=t.conversationFlow?window.TalkFlowConversation.evaluate(t.conversationFlow):null;
    const speaking=window.TalkFlowSessions.speakingEvaluate(t);
    const diagnostics=[...(conversation?.diagnostics||[]),...window.TalkFlowSessions.diagnostics(t),...speaking.diagnostics];
    const structureReady=conversation?.status==="ready"&&!window.TalkFlowSessions.diagnostics(t).length;
    const printReady=validatePrint(t).status==="ready"&&["checked","printed"].includes(t.operatorStatus?.printStatus)&&t.operatorStatus?.printValidation?.status==="ready";
    const finalLabel=structureReady&&speaking.status==="ready"&&printReady?"CONVERSATION READY":structureReady&&speaking.status==="ready"?"PRINT REVIEW REQUIRED":structureReady?"STRUCTURE READY · SPEAKING REVIEW REQUIRED":speaking.label;
    const speakingChecks=[["material","실제 말할 재료가 있습니다."],["axes","질문이 서로 다른 내용을 다룹니다."],["turns","모든 참가자의 순번이 있습니다."],["opposition","반대 의견이 생기는 활동이 있습니다."],["decision","정답 없는 그룹 결론이 있습니다."]];
    const repairLabel=item=>item.target==="sessionTwo.mainActivity"?"활동 다시 만들기":item.target?.includes("options")?"선택지 보완":item.target==="commonGround"?"설명 줄이기":"이 부분만 다시 만들기";
    return `${dailyNav(t,"admin")}${t.conversationFlow?"":`<div class="admin-toolbar"><button class="button primary" data-action="save">저장</button><button class="button secondary" data-action="validate">자동 검수</button><button class="button secondary" data-action="convert-flow">회화형 구조로 변환</button><span class="spacer"></span><button class="button danger" data-action="delete">삭제</button></div>`}
      <div class="quality-panel ${qStatus}"><h3>${esc(finalLabel)}</h3><b class="topic-mode-label">${t.topicMode==="context"?"60초 설명이 포함된 정보형":"바로 대화 가능한 생활형"}</b><div class="readiness-split"><span class="${structureReady?"ready":""}">STRUCTURE ${structureReady?"READY":"REVIEW"}</span><span class="${speaking.status==="ready"?"ready":""}">${esc(speaking.label)}</span><span class="${printReady?"ready":""}">PRINT ${printReady?"READY":"REVIEW"}</span></div><ul class="speaking-checks">${speakingChecks.map(([key,label])=>`<li class="${speaking.checks[key]?"ready":"review"}"><b>${speaking.checks[key]?"✓":"!"}</b>${label}</li>`).join("")}</ul><div class="ko">${diagnostics.length?`${diagnostics.length}개 문제를 확인하세요.`:"구조와 실제 발화 준비가 완료됐습니다."}</div>${diagnostics.length?`<ul class="issue-list">${diagnostics.map(item=>`<li class="${item.critical?"critical":""}"><strong>${esc(item.location)}</strong><span>${esc(item.message)}</span><button class="mini" data-regenerate="${esc(item.target)}">${repairLabel(item)}</button></li>`).join("")}</ul>`:""}</div>
      ${t.conversationFlow?`<section class="operator-review"><div class="review-heading"><div><p class="eyebrow">${esc(lifecycleState(t).label)} · 승인 전 확인</p><h2>토픽 A4 1·2페이지</h2></div><span>${diagnostics.length}개 확인 항목</span></div><p class="review-preview-help">두 페이지를 함께 확인하세요. 페이지를 누르면 큰 A4 미리보기가 열립니다.</p><button class="review-preview-grid" data-preview-modal aria-label="토픽 A4 두 페이지 크게 보기">${renderConversationHandout(t)}</button></section><section class="review-actions"><button class="button secondary preview-button" data-open="${t.date}:print">토픽 A4 미리보기</button><details class="regeneration-menu"><summary class="button secondary">다시 생성 ▾</summary><div><button data-regenerate="all">문제 자동 수정</button><button data-regenerate="sessionOne">질문만 다시 만들기</button><button data-regenerate="sessionTwo.mainActivity">활동만 다시 만들기</button><button data-regenerate="sessionTwo.mainActivity.options">선택지만 보완</button><button data-regenerate="translation">번역만 다시 확인</button></div></details><button class="button primary approve-button" data-action="approve-save">승인하고 저장</button><details class="admin-overflow"><summary class="button secondary">⋯</summary><div><button data-toggle-hidden="${t.date}">${t.hidden?"공개":"숨김"}</button><button data-clone-from="${t.date}">복제</button><button data-action="export">월 JSON</button><button data-action="advanced-open">고급 편집</button></div></details></section>${diagnostics.length&&!conversation.critical?`<p class="approval-warning">현재 확인이 필요한 항목이 있습니다. 문제를 확인한 뒤 승인하세요.</p>`:""}<dialog class="a4-preview-dialog"><button class="dialog-close" data-preview-close aria-label="미리보기 닫기">닫기</button><div>${renderConversationHandout(t)}</div><button class="button primary" data-open="${t.date}:print">토픽 PDF 열기</button></dialog>`:""}
      ${t.conversationFlow?`<section class="conversation-flow-summary"><h2>실제 세션 구성</h2>${sessionSummary(t)}</section>`:""}
      <div class="${t.conversationFlow?"conversation-editor-summary":""}"><div class="editor-section"><h3>기본 정보</h3><div class="form-grid">${field("date","날짜",t.date,"date")}${field("category","카테고리",t.category)}${field("title.en","English title",t.title.en)}${field("title.ko","한국어 제목",t.title.ko)}${area("hook.en","Topic Hook · English",t.hook.en)}${area("hook.ko","Topic Hook · 한국어",t.hook.ko)}${area("goal.en","Today's Goal · English",t.goal.en)}${area("goal.ko","Today's Goal · 한국어",t.goal.ko)}</div></div>
      ${editQuestionSection("smallTalk","Small Talk",t.smallTalk,false)}
      ${editActivity("quickActivity","Quick Activity",t.quickActivity)}
      ${editQuestionSection("easyEntry","Easy Entry",t.easyEntry,false)}
      ${editQuestionSection("mainDiscussion","Main Discussion",t.mainDiscussion,true)}
      ${editActivity("midGame","Mid-game",t.midGame)}
      <div class="editor-section"><h3>Useful Phrases <button class="mini" data-regenerate="usefulPhrases">이 섹션 재생성</button></h3>${t.usefulPhrases.map((p,i)=>`<div class="editor-item form-grid">${field(`usefulPhrases.${i}.en`,"English",p.en)}${field(`usefulPhrases.${i}.ko`,"한국어",p.ko)}${area(`usefulPhrases.${i}.usage`,"Usage",p.usage)}</div>`).join("")}</div>
      <div class="editor-section"><h3>Final Round <button class="mini" data-regenerate="finalRound">이 섹션 재생성</button></h3><div class="form-grid">${area("finalRound.questionEn","English",t.finalRound.questionEn)}${area("finalRound.questionKo","한국어",t.finalRound.questionKo)}${area("finalRound.starter","Starter",t.finalRound.starter)}</div></div></div>
      <details class="advanced-editor" ${t.conversationFlow?"":"open"}><summary>고급 편집 및 기술 데이터</summary><div class="editor-section"><h3>Leader Notes</h3><div class="form-grid">${field("leaderNotes.estimatedMinutes","예상 진행 시간",t.leaderNotes.estimatedMinutes,"number")}${area("leaderNotes.sensitiveWarning","민감도 주의",t.leaderNotes.sensitiveWarning)}${area("leaderNotes.recommendedSkip","건너뛰기 권장",t.leaderNotes.recommendedSkip)}<label>승인 상태<select data-path="quality.status"><option value="draft" ${t.quality.status==="draft"?"selected":""}>초안</option><option value="review" ${t.quality.status==="review"?"selected":""}>검토</option><option value="approved" ${t.quality.status==="approved"?"selected":""}>승인</option></select></label><label>공개 숨김<select data-path="hidden"><option value="false" ${!t.hidden?"selected":""}>공개</option><option value="true" ${t.hidden?"selected":""}>숨김</option></select></label></div><div class="button-row">${t.conversationFlow?'<button class="button secondary" data-action="restore-version">이전 버전 복원</button>':""}<button class="button secondary" data-action="export">월 JSON</button><button class="button secondary" data-action="import">JSON 가져오기</button><button class="button secondary" data-action="viewer">공개 뷰어</button><button class="button secondary" data-action="generate-all">전체 다시 생성</button></div></div></details>`;
  }
  function field(path,label,value,type="text"){return `<label>${label}<input type="${type}" data-path="${path}" value="${esc(value)}"></label>`}
  function area(path,label,value){return `<label>${label}<textarea data-path="${path}">${esc(value)}</textarea></label>`}
  function editQuestionSection(key,title,items,deep){
    return `<div class="editor-section"><h3>${title} <button class="mini" data-add="${key}">＋ 질문</button> <button class="mini" data-regenerate="${key}">이 섹션 재생성</button></h3>${items.map((q,i)=>`<div class="editor-item"><div class="item-actions"><button class="mini" data-move="${key}:${i}:-1">↑</button><button class="mini" data-move="${key}:${i}:1">↓</button><button class="mini" data-remove="${key}:${i}">삭제</button></div><div class="form-grid">${area(`${key}.${i}.questionEn`,"Question · English",q.questionEn)}${area(`${key}.${i}.questionKo`,"Question · 한국어",q.questionKo)}${area(`${key}.${i}.starter`,"Starter",q.starter)}${deep?`${area(`${key}.${i}.exampleFollowUp`,"Example Follow-up",q.exampleFollowUp)}${area(`${key}.${i}.deeperFollowUp`,"Deeper Follow-up",q.deeperFollowUp)}`:area(`${key}.${i}.followUp`,"Follow-up",q.followUp||"")}</div></div>`).join("")}</div>`;
  }
  function editActivity(key,title,a){return `<div class="editor-section"><h3>${title} <button class="mini" data-regenerate="${key}">이 섹션 재생성</button></h3><div class="form-grid">${field(`${key}.type`,"Type",a.type)}${field(`${key}.titleEn`,"Title · English",a.titleEn)}${field(`${key}.titleKo`,"Title · 한국어",a.titleKo)}${area(`${key}.instructionEn`,"Instruction · English",a.instructionEn)}${area(`${key}.instructionKo`,"Instruction · 한국어",a.instructionKo)}${area(`${key}.optionsText`,"Options · 한 줄에 하나",a.options.join("\n"))}</div></div>`}

  function setPath(object,path,value){
    const parts=path.split(".");let target=object;
    for(let i=0;i<parts.length-1;i++){if(!target[parts[i]]||typeof target[parts[i]]!=="object")target[parts[i]]={};target=target[parts[i]]}
    const key=parts.at(-1);
    if(key==="estimatedMinutes")target[key]=Number(value);
    else if(path==="hidden")target[key]=value==="true";
    else if(key==="optionsText")target.options=value.split("\n").map(x=>x.trim()).filter(Boolean);
    else target[key]=value;
  }
  function bindDynamic(){
    document.querySelectorAll("[data-date]").forEach(b=>b.onclick=()=>{if(confirmDirty()){activeDate=b.dataset.date;render()}});
    document.querySelectorAll(".collapse").forEach(b=>b.onclick=()=>{const card=b.closest(".flow-card");card.classList.toggle("is-collapsed");b.textContent=card.classList.contains("is-collapsed")?"+":"−"});
    document.querySelectorAll("[data-scroll]").forEach(b=>b.onclick=()=>document.getElementById(b.dataset.scroll)?.scrollIntoView({behavior:"smooth",block:"start"}));
    document.querySelectorAll("[data-path]").forEach(input=>input.oninput=()=>{setPath(current(),input.dataset.path,input.value);current().updatedAt=new Date().toISOString();dirty=true;saveDraft()});
    document.querySelectorAll("[data-action]").forEach(b=>b.onclick=()=>handleAction(b.dataset.action));
    document.querySelectorAll("[data-prepare-mode]").forEach(button=>button.onclick=()=>navigateTo({section:"topics",view:button.dataset.prepareMode,month:monthValue()}));
    document.querySelectorAll("[data-month-filter]").forEach(button=>button.onclick=()=>{prepareFilter=button.dataset.monthFilter;navigateTo(routeFromState(),"replace")});
    document.querySelectorAll("[data-show-missing]").forEach(button=>button.onclick=()=>{prepareFilter="missing";navigateTo({section:"topics",view:"month",month:monthValue()})});
    document.querySelectorAll("[data-drawer-date]").forEach(element=>{const open=event=>{const control=event.target.closest("button,details,input");if(control&&control!==element)return;drawerReturnFocusDate=element.dataset.drawerDate;navigateTo({section:"topics",view:prepareMode,month:monthValue(),date:element.dataset.drawerDate,tab:"review"});setTimeout(()=>document.querySelector(".date-drawer [data-drawer-close]")?.focus())};element.onclick=open;element.onkeydown=event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();open(event)}}});
    document.querySelectorAll("[data-drawer-close]").forEach(button=>button.onclick=closeDateDrawer);
    document.querySelectorAll("[data-preview-page]").forEach(button=>button.onclick=()=>navigateTo({section:"topics",view:prepareMode,month:monthValue(),date:activeDate,tab:"topic",page:button.dataset.previewPage==="all"?"1":button.dataset.previewPage}));
    document.querySelectorAll("[data-preview-zoom]").forEach(select=>select.onchange=()=>{previewZoom=select.value;const handout=document.querySelector(".preview-surface .simple-handout");if(handout)handout.style.setProperty("--preview-zoom",previewZoom==="fit"?"1":String(Number(previewZoom)/100));navigateTo(routeFromState(),"replace")});
    const operatorTopic=$("#operator-topic"),operatorCreate=document.querySelector("[data-action='operator-create']");
    if(operatorTopic&&operatorCreate){operatorCreate.disabled=!operatorTopic.value.trim()||!aiReady();operatorTopic.oninput=()=>{operatorCreate.disabled=!operatorTopic.value.trim()||!aiReady()}}
    document.querySelectorAll("[data-open]").forEach(b=>b.onclick=()=>{const[date,target]=b.dataset.open.split(":");if(target==="print"&&!canPreviewTopic(topics[date])){notify("완성되지 않은 토픽은 미리보기·PDF를 사용할 수 없습니다.",true);return}activeDate=date;printDates.clear();if(target==="print"){navigateTo({section:"print",date});return}const reviewEditor=target==="admin";navigateTo({section:"topics",view:prepareMode,month:date.slice(0,7),date,tab:target==="topic"?"topic":"review",page:target==="topic"?"1":undefined});if(reviewEditor){view="admin";drawerDate="";render()}});
    document.querySelectorAll("[data-print-date]").forEach(input=>input.onchange=()=>{input.checked?printDates.add(input.dataset.printDate):printDates.delete(input.dataset.printDate);render()});
    document.querySelectorAll("[data-create-date]").forEach(b=>b.onclick=()=>createTopic(b.dataset.createDate));
    document.querySelectorAll("[data-auto-date]").forEach(b=>{b.disabled=!aiReady();b.title=aiReady()?"":aiServerState.configured?"관리자 로그인이 필요합니다.":"AI 서버 설정이 필요합니다.";b.onclick=()=>openCustomTopic(b.dataset.autoDate)});
    document.querySelectorAll("[data-custom-date]").forEach(b=>{b.disabled=!aiReady();b.title=aiReady()?"":aiServerState.configured?"관리자 로그인이 필요합니다.":"AI 서버 설정이 필요합니다.";b.onclick=()=>openCustomTopic(b.dataset.customDate)});document.querySelectorAll("[data-guided-date]").forEach(b=>{b.disabled=!aiReady();b.title=aiReady()?"":aiServerState.configured?"관리자 로그인이 필요합니다.":"AI 서버 설정이 필요합니다.";b.onclick=()=>openCustomTopic(b.dataset.guidedDate,true)});
    document.querySelectorAll("[data-new-topic-date]").forEach(b=>{b.disabled=!aiReady();b.title=aiReady()?"":aiServerState.configured?"관리자 로그인이 필요합니다.":"AI 서버 설정이 필요합니다.";b.onclick=()=>openCustomTopic(b.dataset.newTopicDate)});
    document.querySelectorAll("[data-used]").forEach(b=>b.onclick=()=>{const topic=topics[b.dataset.used];topic.operatorStatus={...topic.operatorStatus,used:true};saveTopics("사용 완료로 표시했습니다.")});
    document.querySelectorAll("[data-preview-modal]").forEach(button=>button.onclick=()=>document.querySelector(".a4-preview-dialog")?.showModal());
    document.querySelectorAll("[data-preview-close]").forEach(button=>button.onclick=()=>button.closest("dialog")?.close());
    document.querySelectorAll("[data-publish-topic]").forEach(button=>button.onclick=async()=>{button.disabled=true;try{await publishTopic(button.dataset.publishTopic)}finally{button.disabled=false}});
    document.querySelectorAll("[data-clone-from]").forEach(b=>b.onclick=()=>cloneTopicFrom(b.dataset.cloneFrom));
    document.querySelectorAll("[data-move-to]").forEach(b=>b.onclick=()=>moveTopicTo(b.dataset.moveTo));
    document.querySelectorAll("[data-toggle-hidden]").forEach(b=>b.onclick=()=>{const t=topics[b.dataset.toggleHidden];t.hidden=!t.hidden;saveTopics(t.hidden?"토픽을 숨겼습니다.":"토픽을 공개했습니다.")});
    document.querySelectorAll("[data-prev-next]").forEach(b=>b.onclick=()=>{if(b.dataset.prevNext)navigateTo({section:"topics",view:prepareMode,month:b.dataset.prevNext.slice(0,7),date:b.dataset.prevNext,tab:view==="topic"?"topic":"review",page:view==="topic"?previewPage:undefined})});
    document.querySelectorAll("[data-approve]").forEach(b=>b.onclick=()=>{const t=topics[b.dataset.approve],result=validateTopic(t);if(result.status!=="approved"){notify(`승인 전 ${result.issues.length}개 품질 항목을 확인하세요.`,true);return}t.quality={status:"approved",score:result.score,issues:[]};saveTopics("토픽을 승인했습니다.")});
    document.querySelectorAll("[data-add]").forEach(b=>b.onclick=()=>{current()[b.dataset.add].push({questionEn:"",questionKo:"",starter:"",followUp:"",exampleFollowUp:"",deeperFollowUp:""});dirty=true;render()});
    document.querySelectorAll("[data-remove]").forEach(b=>b.onclick=()=>{const[k,i]=b.dataset.remove.split(":");current()[k].splice(Number(i),1);dirty=true;render()});
    document.querySelectorAll("[data-move]").forEach(b=>b.onclick=()=>{const[k,rawI,rawD]=b.dataset.move.split(":"),i=Number(rawI),to=i+Number(rawD),arr=current()[k];if(to<0||to>=arr.length)return;[arr[i],arr[to]]=[arr[to],arr[i]];dirty=true;render()});
    document.querySelectorAll("[data-regenerate]").forEach(b=>{b.disabled=!aiReady();b.onclick=()=>regenerate(b.dataset.regenerate)});
    document.querySelectorAll("[data-simple-regenerate]").forEach(b=>{b.disabled=!aiReady();b.onclick=()=>regenerateSimpleSection(b.dataset.simpleRegenerate)});
    document.querySelectorAll("[data-v41-regenerate]").forEach(b=>{b.disabled=!aiReady();b.onclick=()=>regenerateV41Page(b.dataset.v41Regenerate)});
    document.querySelectorAll("[data-v43-path]").forEach(input=>input.oninput=()=>{setPath(current(),input.dataset.v43Path,input.value);current().updatedAt=new Date().toISOString();dirty=true;saveDraft()});
    document.querySelectorAll("[data-v43-save]").forEach(b=>b.onclick=()=>saveV43DirectEdit());
    document.querySelectorAll("[data-v43-rescore]").forEach(b=>{b.disabled=!aiReady();b.onclick=()=>rescoreV43()});
    document.querySelectorAll("[data-v43-edit-request]").forEach(b=>{b.disabled=!aiReady();b.onclick=()=>requestV43Edit()});
    document.querySelectorAll("[data-failed-regenerate]").forEach(b=>{b.disabled=b.disabled||!aiReady();b.onclick=()=>regenerateFailedSection(b.dataset.failedRegenerate)});
    document.querySelectorAll("[data-feedback-form]").forEach(form=>form.onsubmit=event=>{
      event.preventDefault();
      const data=new FormData(form),records=loadRecord(KEYS.feedback);
      records[current().id]=[...(records[current().id]||[]),{createdAt:new Date().toISOString(),firstSpeech:data.get("firstSpeech"),continuity:data.get("continuity"),reuse:data.get("reuse"),reasons:data.getAll("reason")}].slice(-20);
      localStorage.setItem(KEYS.feedback,JSON.stringify(records));notify("사용 피드백을 저장했습니다.");
    });
  }
  function confirmDirty(){return!dirty||confirm("저장하지 않은 변경사항이 있습니다. 이동할까요?")}
  function handleAction(action){
    if(action==="save")void saveDirectTopic(()=>"저장했습니다.");
    if(action==="validate"){const r=validateTopic(current());current().quality={status:r.status==="approved"?"approved":"review",score:r.score,issues:r.issues};dirty=true;saveTopics("품질검사를 완료하고 저장했습니다.")}
    if(action==="delete")deleteTopic();
    if(action==="create")createTopic(activeDate);
    if(action==="export")exportMonth();
    if(action==="import")$("#json-import").click();
    if(action==="viewer")openViewer();
    if(action==="print")window.print();
    if(action==="monthly-poster")navigateTo({section:"poster",month:monthValue()});
    if(action==="poster-back")navigateTo({section:"topics",view:prepareMode,month:monthValue()});
    if(action==="poster-print")window.print();
    if(action==="timer-start")toggleTimer();
    if(action==="timer-reset"){timerSeconds=0;clearInterval(timerHandle);timerHandle=null;render()}
    if(action==="generate-all")regenerate("all");
    if(action==="calendar"){printDates.clear();navigateTo({section:"topics",view:prepareMode,month:monthValue()})}
    if(action==="today"){const value=new Date();navigateTo({section:"topics",view:prepareMode,month:`${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,"0")}`})}
    if(action==="previous-month"){const value=new Date(cursor.getFullYear(),cursor.getMonth()-1,1,12);navigateTo({section:"topics",view:prepareMode,month:`${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,"0")}`})}
    if(action==="next-month"){const value=new Date(cursor.getFullYear(),cursor.getMonth()+1,1,12);navigateTo({section:"topics",view:prepareMode,month:`${value.getFullYear()}-${String(value.getMonth()+1).padStart(2,"0")}`})}
    if(action==="auto-compose-month")autoComposeMonth();
    if(action==="settings"){navigateTo({section:"settings",panel:settingsPanel})}
    if(action==="create-for-month"){const date=prompt("새 토픽 날짜 (YYYY-MM-DD)",`${monthPrefix()}-01`);if(date&&/^\d{4}-\d{2}-\d{2}$/.test(date))createTopic(date)}
    if(action==="recommend-topic"){
      const feedback=loadRecord(KEYS.feedback),blocked=new Set(Object.entries(feedback).filter(([,items])=>items.at(-1)?.reuse==="재사용하지 않음").map(([id])=>id));
      const learned=Object.values(topics).filter(topic=>!blocked.has(topic.id)&&feedback[topic.id]?.at(-1)?.reuse==="추천").map(topic=>topic.title.ko);
      const recommendations=[...learned,"작은 선택이 하루를 바꾸는 순간","새로운 장소를 고르는 기준","메시지를 더 편하게 주고받는 법","함께 정하는 주말 계획"];
      $("#operator-topic").value=recommendations[new Date().getDate()%recommendations.length];
      const createButton=document.querySelector("[data-action='operator-create']");if(createButton)createButton.disabled=false;
      notify("추천 주제를 입력했습니다. 내용을 확인한 뒤 토픽 생성하기를 누르세요.");
    }
    if(action==="operator-create")createConversationTopic();
    if(action==="regenerate-v2")regenerateV2();
    if(action==="convert-flow")convertCurrentToConversation();
    if(action==="restore-version")restoreVersion();
    if(action==="approve-save")approveAndSave();
    if(action==="advanced-open"){const advanced=document.querySelector(".advanced-editor");if(advanced){advanced.open=true;advanced.scrollIntoView({behavior:"smooth",block:"start"})}}
    if(action==="confirm-print"){
      const topic=topics[[...printDates][0]];
      if(topic?.quality?.status!=="approved"){notify("승인된 토픽만 인쇄 준비 완료로 표시할 수 있습니다.",true);return}
      if(!canPreviewTopic(topic)){notify("콘텐츠 검증을 통과하지 못해 인쇄 확인을 진행할 수 없습니다.",true);return}
      const printValidation=evaluateRenderedPrint(topic);
      if(printValidation.status!=="ready"){notify(`A4 확인 실패: ${printValidation.issues.join(" ")}`,true);return}
      topic.operatorStatus={...topic.operatorStatus,printStatus:"checked",printValidation};
      saveTopics("A4 확인을 완료해 인쇄 준비 상태로 변경했습니다.");
    }
    if(action==="print-now"){const selected=[...printDates].map(date=>topics[date]).filter(Boolean);if(selected.some(topic=>!canPreviewTopic(topic))){notify("완성되지 않은 토픽은 PDF로 출력할 수 없습니다.",true);return}window.print()}
  }
  function createTopic(date){
    const base=clone(Object.values(window.TALKFLOW_SAMPLE_TOPICS)[0]);base.id=`talkflow-${date}-${crypto.randomUUID()}`;base.date=date;base.title={en:"New Conversation Flow",ko:"새 대화 흐름"};base.quality={status:"draft",score:0,issues:["내용을 작성하고 품질검사를 실행하세요."]};base.createdAt=base.updatedAt=new Date().toISOString();topics[date]=base;activeDate=date;dirty=true;navigateTo({section:"topics",view:"month",month:date.slice(0,7),date,tab:"review"});view="admin";drawerDate="";render();
  }
  async function createConversationTopic(){
    const date=$("#operator-date").value,keyword=$("#operator-topic").value.trim(),mood=$("#operator-mood").value,page1Category=categoryPreference($("#operator-page1-category")?.value),articleCategory=articleCategoryPreference($("#operator-article-category")?.value);
    if(!date||!keyword){notify("날짜와 주제를 입력해 주세요.",true);return}
    if(topics[date]){notify("선택한 날짜에 토픽이 있습니다. 기존 토픽을 열거나 다른 날짜를 선택하세요.",true);return}
    if(hasCategoryConflict(page1Category,articleCategory)){notify("1부와 2부는 서로 다른 카테고리를 선택해 주세요.",true);return}
    await generateAndStore({date,generationMode:"guided",topicHint:keyword,conversationDirection:mood,page1Category,articleCategory,avoid:$("#operator-avoid")?.value.trim()||""});
  }
  function normalizeArticleSource(value){if(!value||typeof value!=="object")return null;try{const url=new URL(String(value.url||""));if(url.protocol!=="https:"||!String(value.publisher||"").trim()||!String(value.title||"").trim()||!String(value.excerpt||"").trim()||!Number.isFinite(Date.parse(value.publishedAt)))return null;return{publisher:String(value.publisher).trim().slice(0,120),category:TopicV4.canonicalArticleCategory(value.category),title:String(value.title).trim().slice(0,240),titleKey:String(value.titleKey||"").trim().slice(0,240),subjectKey:String(value.subjectKey||"").trim().slice(0,320),url:url.href.slice(0,2048),excerpt:String(value.excerpt).trim().slice(0,500),popularityScore:Math.max(0,Number(value.popularityScore)||0),publishedAt:new Date(value.publishedAt).toISOString()}}catch{return null}}
  function articleTokens(source){return[...new Set(String(source?.subjectKey||source?.titleKey||source?.title||"").toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g)||[])].filter(token=>token.length>2)}
  // "exact" = same URL or title key (never reused); "similar" = shares the subject with a recent Article (within 45 days).
  function articleRepeatKind(candidate,knownSources,recentSources=knownSources){const normalized=normalizeArticleSource(candidate);if(!normalized)return"exact";if((knownSources||[]).some(previous=>previous.url===normalized.url||previous.titleKey&&normalized.titleKey&&previous.titleKey===normalized.titleKey))return"exact";return(recentSources||[]).some(previous=>{const left=articleTokens(previous),right=articleTokens(normalized),shared=right.filter(token=>left.includes(token)).length,smaller=Math.min(left.length,right.length);return shared>=3||smaller>=3&&shared/smaller>=.8})?"similar":""}
  function repeatsKnownArticle(candidate,knownSources,recentSources=knownSources){return Boolean(articleRepeatKind(candidate,knownSources,recentSources))}
  function recentArticleSources(date){const target=Date.parse(`${String(date||"").slice(0,7)}-01T00:00:00Z`),fromTopics=Object.values(topics).filter(item=>withinPageOneWindow(item,date)).map(item=>normalizeArticleSource(item?.page2?.source||item?.generationRequest?.articleSource)).filter(Boolean),fromHistory=Object.entries(loadRecord(KEYS.articleHistory)).filter(([month])=>/^\d{4}-\d{2}$/.test(month)&&Math.abs(Date.parse(`${month}-01T00:00:00Z`)-target)<=62*86400000).flatMap(([,items])=>Array.isArray(items)?items:[]).map(normalizeArticleSource).filter(Boolean);return[...fromTopics,...fromHistory]}
  function usedArticleSources(date){const month=String(date||"").slice(0,7),active=Object.values(topics).filter(item=>item?.date?.startsWith(month)).map(item=>({source:normalizeArticleSource(item?.page2?.source||item?.generationRequest?.articleSource),category:String(item?.page2?.category||"").trim()})).filter(item=>item.source),monthlySources=[...active,...articleHistoryFor(date).map(source=>({source,category:source.category}))],otherMonths=Object.values(topics).filter(item=>item?.date&&!item.date.startsWith(month)).map(item=>({source:normalizeArticleSource(item?.page2?.source||item?.generationRequest?.articleSource),category:String(item?.page2?.category||"").trim()})).filter(item=>item.source),sources=[...new Map([...active,...allArticleHistory(date).map(source=>({source,category:source.category})),...otherMonths].map(item=>[item.source.url,item])).values()],categoryCounts=monthlySources.reduce((counts,item)=>{const category=item.source.category||item.category;if(category)counts[category]=(counts[category]||0)+1;return counts},{}),publisherCounts=monthlySources.reduce((counts,item)=>{const publisher=item.source.publisher;if(publisher)counts[publisher]=(counts[publisher]||0)+1;return counts},{}),subject=value=>String(value||"").split(/\s+/).filter(Boolean).slice(0,12).join(" ");return{excludeUrls:sources.slice(0,40).map(item=>item.source.url),excludeTitles:sources.slice(0,40).map(item=>item.source.title),excludeSubjects:sources.slice(0,40).map(item=>subject(item.source.subjectKey||item.source.titleKey||item.source.title)),usedCategories:Object.keys(categoryCounts),categoryCounts,publisherCounts,knownSources:sources.map(item=>item.source),recentKnownSources:recentArticleSources(date)}}
  async function ensureArticleSource(request){
    const normalized=normalizeGenerationRequest(request);
    if(normalized.articleSource)return normalized;
    const options=usedArticleSources(normalized.date),known=[...options.knownSources],recent=[...options.recentKnownSources];delete options.knownSources;delete options.recentKnownSources;let similarOnly=null;
    if(normalized.page1Category!=="auto")options.excludedCategories=[normalized.page1Category];
    if(normalized.articleCategory!=="auto")options.preferredCategories=[normalized.articleCategory];
    for(let attempt=0;attempt<8;attempt++){
      const articleSource=normalizeArticleSource(await AiClient.articleSource(options));
      const repeat=articleSource?articleRepeatKind(articleSource,known,recent):"exact";if(articleSource&&!repeat){rememberArticleSource(normalized.date,articleSource);return {...normalized,articleSource}}if(repeat==="similar"&&!similarOnly)similarOnly=articleSource;
      if(articleSource){options.excludeUrls=[articleSource.url,...options.excludeUrls].slice(0,40);options.excludeTitles=[articleSource.title,...options.excludeTitles].slice(0,40);options.excludeSubjects=[articleSource.subjectKey||articleSource.titleKey||articleSource.title,...options.excludeSubjects].slice(0,40)}
    }
    if(similarOnly){rememberArticleSource(normalized.date,similarOnly);notify("최근 기사와 주제가 비슷할 수 있는 기사를 골랐습니다. 2부를 한 번 확인해 주세요.");return {...normalized,articleSource:similarOnly}}
    throw Object.assign(new Error("duplicate RSS article"),{type:"rss_duplicate_exhausted"});
  }
  function normalizeGenerationRequest(input={}){const topicHint=String(input.topicHint??input.keyword??"").trim(),generationMode=input.generationMode==="auto"?"auto":input.generationMode==="guided"?"guided":topicHint?"guided":"auto",page1Category=categoryPreference(input.page1Category),articleCategory=articleCategoryPreference(input.articleCategory),requestedTemplate=input.page1Template==="B"?"B":input.page1Template==="A"?"A":TopicV4.chooseTemplate(),page1Template=page1Category==="ICEBREAKERS"?"B":page1Category!=="auto"?"A":requestedTemplate,planVariant=Math.max(0,Math.floor(Number(input.planVariant)||0));return{date:String(input.date||""),generationMode,topicHint:generationMode==="guided"?topicHint:"",conversationDirection:String(input.conversationDirection??input.mood??"auto"),source:String(input.source||""),articleSource:normalizeArticleSource(input.articleSource),avoid:String(input.avoid||""),repairSection:String(input.repairSection||""),page1Category,articleCategory,page1Template,planVariant}}
  function recentTopicContext(date){const target=new Date(`${date}T12:00:00`);return Object.values(topics).filter(item=>item?.date&&item.date!==date&&Math.abs(target-new Date(`${item.date}T12:00:00`))<=60*86400000).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,20).map(item=>({date:item.date,title:String(item.title?.ko||item.title?.en||""),category:String(item.category?.ko||item.category?.en||""),activityType:String(item.session2?.activity?.name||item.midGame?.name||"")}))}
  // Only Page 1s within 45 days of the date count as recent (11/24: every topic since October plus saved versions used up all lanes).
  const PAGE_ONE_HISTORY_DAYS=45;
  function withinPageOneWindow(item,date){const day=Date.parse(`${String(item?.date||"").slice(0,10)}T00:00:00Z`),target=Date.parse(`${String(date||"").slice(0,10)}T00:00:00Z`);return Number.isFinite(day)&&Number.isFinite(target)&&Math.abs(day-target)<=PAGE_ONE_HISTORY_DAYS*86400000}
  function recentPageOneContext(date){const versions=Object.values(loadRecord(KEYS.versions)).flatMap(list=>Array.isArray(list)?list.map(entry=>entry?.topic):[]),snapshots=[...Object.values(topics),...versions].map(pageOneReference).filter(Boolean),seen=new Set;return[...snapshots,...allPageOneHistory(date)].filter(item=>withinPageOneWindow(item,date)).filter(item=>{const key=item.titleEn.toLowerCase();if(seen.has(key))return false;seen.add(key);return true}).slice(0,240)}
  function recentStars(date){return Object.values(topics).filter(item=>item?.date?.startsWith(date.slice(0,7))&&item.date!==date).map(item=>TopicV4.canonicalStar(item?.page1?.story?.star)).filter(star=>TopicV4.STARS.includes(star))}
  function selectedStar(date){return TopicV4.selectStarForDate(date,recentStars(date))}
  function categoryCounts(date){return Object.values(topics).filter(item=>item?.date?.startsWith(date.slice(0,7))).reduce((counts,item)=>{const category=String(item.category?.ko||item.category?.en||"기타");counts[category]=(counts[category]||0)+1;return counts},{})}
  function pendingGeneration(request,originalDraft=null){
    const createdAt=new Date().toISOString();
    return{id:`topic-${request.date}-${crypto.randomUUID()}`,date:request.date,weekday:weekday(request.date),category:{en:"",ko:request.conversationDirection||"auto"},title:{en:"",ko:request.topicHint},generatedConversation:true,generationEngine:TopicV4.VERSION,generationRequest:clone(request),originalDraft:originalDraft?clone(originalDraft):undefined,quality:{status:"draft",score:0,issues:[]},operatorStatus:{generationStatus:"running",reviewStatus:"review",printStatus:"unchecked",used:false},hidden:false,createdAt,updatedAt:createdAt};
  }
  function generationTopic(request){return{date:request.date,weekday:weekday(request.date),generationMode:request.generationMode,topicHint:request.topicHint,conversationDirection:request.conversationDirection,source:request.source,articleSource:request.articleSource,avoid:request.avoid,repairSection:request.repairSection,page1Category:request.page1Category,articleCategory:request.articleCategory,page1Template:request.page1Template,planVariant:request.planVariant,recentTopics:recentTopicContext(request.date),recentPageOnes:recentPageOneContext(request.date),recentStars:recentStars(request.date),selectedStar:TopicV4.STARS.includes(request.retainedStar)?request.retainedStar:TopicV4.selectStarForDate(request.date,recentStars(request.date),request.planVariant),categoryCounts:categoryCounts(request.date)}}
  function planForGeneration(plan,request){return plan?{...plan,star:generationTopic(request).selectedStar}:null}
  function stablePlanForRequest(request){
    const plan=TopicV4.buildStablePlan(generationTopic(request));
    if(!plan||!TopicV4.validatePlan(plan,generationTopic(request)).ok)throw Object.assign(new Error("자동 생성용 로컬 Topic Plan을 만들지 못했습니다."),{stage:"plan",type:"generation_error"});
    return plan
  }
  function retainedPageOnePlan(previous,candidatePlan,request){
    const retained=planForGeneration(previous?.topicPlan,request),pageOne=previous?.page1||{},story=pageOne.story||{};
    const fallbackPremise=[pageOne.title?.en,story.en,...(pageOne.randomQuestions||[])].filter(Boolean).join(" ").trim();
    return {...candidatePlan,titleEn:String(pageOne.title?.en||retained?.titleEn||candidatePlan?.titleEn||"").trim(),titleKo:String(pageOne.title?.ko||retained?.titleKo||candidatePlan?.titleKo||"").trim(),category:String(pageOne.category||retained?.category||candidatePlan?.category||"").trim(),page1Template:pageOne.template==="B"?"B":"A",page1Premise:String(retained?.page1Premise||fallbackPremise||candidatePlan?.page1Premise||"").trim()}
  }
  // Page 1 is kept, so the plan only needs the new Article half; asking for a fresh Page 1 lane failed once most lanes were used.
  function articleOnlyPlan(request){
    const source=TopicV4.sourceReference(request.articleSource);if(!source)throw Object.assign(new Error("Article 원문을 찾지 못했습니다."),{stage:"plan",type:"generation_error"});
    return{star:generationTopic(request).selectedStar,articleTitle:String(source.title||"").trim(),articleCategory:String(source.category||"").trim(),page2Premise:`A balanced everyday conversation about ${String(source.subjectKey||source.titleKey||source.title||"").trim()}.`}
  }
  // Returns the pinned Article, null when the field is empty, or false when the address could not be used (already notified).
  async function pinnedArticleFromInput(input){
    const value=String(input?.value||"").trim();if(!value)return null;
    try{const article=normalizeArticleSource(await AiClient.pinnedArticle(value));if(!article)throw new Error("기사 정보를 읽지 못했습니다.");return article}
    catch(error){notify(`기사 지정 실패: ${error?.message||"기사 주소를 확인해 주세요."}`,true);input?.focus?.();return false}
  }
  async function articlePlanForRetainedPage(previous,request,modelId,pinnedSource=null){
    let candidate=request,lastValidation=null;
    for(let attempt=0;attempt<(pinnedSource?1:2);attempt++){
      // The kept Page 1 category is excluded so the new Article cannot land in the same category.
      // A pinned Article is the operator's own choice, so it skips the automatic pick and its repeat checks. It also brings its
      // own category: the one chosen when the topic was made (12/15: DINING & LIFESTYLE) must not reject it.
      candidate=pinnedSource?normalizeGenerationRequest({...candidate,articleSource:pinnedSource,articleCategory:"auto"}):await ensureArticleSource({...candidate,articleSource:null,page1Category:previous?.page1?.category||candidate.page1Category});
      // Page 1 is kept as-is, so the plan must keep its star instead of the date's next one.
      const retainedStar=TopicV4.canonicalStar(previous?.page1?.story?.star);if(previous?.page1?.template!=="B"&&TopicV4.STARS.includes(retainedStar))candidate={...candidate,retainedStar};
      const generatedPlan=articleOnlyPlan(candidate),plan=retainedPageOnePlan(previous,generatedPlan,candidate),validation=TopicV4.validatePlan(plan,generationTopic(candidate));
      if(validation.ok)return{request:candidate,plan};
      lastValidation=validation;
    }
    const error=new Error(pinnedSource?`지정한 기사를 쓸 수 없습니다: ${(lastValidation?.issues||[]).map(item=>item.message).join(" ")||"기존 첫 장과 맞지 않습니다."}`:"기존 첫 장과 겹치지 않는 Article을 찾지 못했습니다. 잠시 후 다시 시도해 주세요.");error.stage="plan";error.type="generation_error";error.issues=lastValidation?.issues||[];throw error;
  }
  function generationMessages(stage,request,plan=null,issues=[],draft=null){
    const topic=generationTopic(request);
    return [{role:"user",content:JSON.stringify(TopicV4.buildPromptPayload({stage,topic,approvedPlan:plan,repairIssues:issues,repairDraft:draft}))}];
  }
  function generationTokenBudget(stage){return stage==="plan"?900:2800}
  async function requestGenerationStage(stage,request,plan=null,modelId,repairIssues=[],repairDraft=null){
    const tool=stage==="plan"?TopicV4.PLAN_TOOL:TopicV4.CONTENT_TOOL,normalize=stage==="plan"?value=>({...clone(value),articleCategory:request.articleSource?.category||value?.articleCategory}):clone,validate=stage==="plan"?value=>TopicV4.validatePlan(value,generationTopic(request)):value=>{
      const result=TopicV4.validateContent(value,plan);
      if(value?.date===request.date)return result;
      const mismatch={severity:"blocker",id:"B1",group:"structure",location:"date",message:"요청 날짜와 생성 날짜가 일치하지 않습니다."};
      return{...result,ok:false,issues:[...result.issues,mismatch],blockers:[...result.blockers,mismatch]};
    };
    let lastRaw=null,lastNormalized=null,lastProviderMeta=null;
    try{
      const payload=await AiClient.generate({model:modelId,max_tokens:generationTokenBudget(stage),messages:generationMessages(stage,request,plan,repairIssues,repairDraft),tools:[tool],tool_choice:{type:"tool",name:tool.name}});
      lastProviderMeta=safeProviderMeta(payload.provider_meta);
      const output=stage==="content"?TopicV4.adaptStructuredContentTransport(TopicV4.parseStructuredContentResponse(payload),plan,{...request,weekday:weekday(request.date)}):payload.content?.find(item=>item.type==="tool_use"&&item.name===tool.name)?.input;
      if(!output)throw new Error(`${tool.name} result is missing.`);
      lastRaw=clone(output);lastNormalized=normalize(lastRaw);
      const result=validate(lastNormalized);
      if(result.ok)return lastNormalized;
      const error=new Error(result.issues.map(item=>`${item.location}: ${item.message}`).join(" "));error.issues=result.issues.map(item=>clone(item));const factMismatch=result.quality?.signals?.storyFactMismatch;error.factMismatch=factMismatch&&(factMismatch.missingInEn?.length||factMismatch.missingInKo?.length)?factMismatch:null;throw error;
    }catch(cause){
      const error=new Error(`${stage==="plan"?"Topic Plan":"Content Fill"} failed: ${cause?.message||"unknown error"}`);
      error.stage=stage;error.issues=cause?.issues||[];error.diagnostics={raw:lastRaw,normalized:lastNormalized};error.httpStatus=cause?.httpStatus||lastProviderMeta?.httpStatus||null;error.type=cause?.type||"generation_error";error.requestId=cause?.requestId||lastProviderMeta?.requestId||"";error.modelId=modelId;error.payload=cause?.payload;error.factMismatch=cause?.factMismatch||null;error.malformedField=cause?.malformedField||"";error.expectedType=cause?.expectedType||"";error.receivedType=cause?.receivedType||"";error.stopReason=cause?.stopReason||lastProviderMeta?.stopReason||"";error.schemaValidationType=cause?.schemaValidationType||"";error.providerMeta=lastProviderMeta||safeProviderMeta(cause?.providerMeta);throw error;
    }
  }
  function hasRepairableGenerationIssues(error,stage){return error?.type==="generation_error"&&Array.isArray(error.issues)&&error.issues.length>0&&!(stage==="content"&&error.issues.some(item=>String(item?.location||"")==="content.separation"))}
  async function requestValidatedGenerationStage(stage,request,plan=null,modelId,initialIssues=[],repairDraft=null){
    // The topic criteria checks (2026-11-12) catch more on the first draft, so the model gets up to two repairs,
    // each told only the issues still left.
    let lastError;
    try{return await requestGenerationStage(stage,request,plan,modelId,initialIssues,repairDraft)}catch(error){lastError=error}
    for(let repair=0;repair<2;repair++){
      if(!hasRepairableGenerationIssues(lastError,stage))throw lastError;
      try{return await requestGenerationStage(stage,request,plan,modelId,lastError.issues,repairDraft)}catch(repairError){repairError.repairAttempted=true;lastError=repairError}
    }
    throw lastError;
  }
  // Self-review (2026-11-12): rules alone took the editor's scores to 84-91, not the 96 pass line. After a draft passes
  // the automatic checks, the model scores it like the editor; below 96 it is rewritten with the reviewer's notes
  // (at most twice) and the best-scoring version is kept. A failed review or rewrite keeps the draft already made.
  const SELF_REVIEW_ROUNDS=2;
  // Second look at the issues that cost points. When it fails the stricter, unchecked review is kept.
  async function checkedReview(draft,review,modelId){
    if(!TopicV4.reviewCheckItems(review.issues).length)return review;
    try{return TopicV4.applyReviewCheck(review,await AiClient.generate({model:modelId,max_tokens:1500,messages:[{role:"user",content:JSON.stringify(TopicV4.buildReviewCheckPayload({draft,items:review.issues}))}],tools:[TopicV4.REVIEW_CHECK_TOOL],tool_choice:{type:"tool",name:TopicV4.REVIEW_CHECK_TOOL.name}}))}
    catch(error){console.warn("Self-review check skipped",error?.message||error);return review}
  }
  async function requestSelfReview(draft,modelId){
    // Three reviews at once; a failed one is left out and the middle score is kept.
    const once=async()=>checkedReview(draft,TopicV4.parseReviewResponse(await AiClient.generate({model:modelId,max_tokens:2500,messages:[{role:"user",content:JSON.stringify(TopicV4.buildReviewPayload({draft}))}],tools:[TopicV4.REVIEW_TOOL],tool_choice:{type:"tool",name:TopicV4.REVIEW_TOOL.name}}),draft),modelId);
    const results=await Promise.allSettled(Array.from({length:TopicV4.REVIEW_RUNS},once)),reviews=results.filter(item=>item.status==="fulfilled").map(item=>item.value);
    if(!reviews.length)throw results[0].reason;return TopicV4.combineReviews(reviews);
  }
  function selfReviewScore(review,focus){return focus==="page1"?review.scorePage1:focus==="page2"?review.scorePage2:Math.min(review.scorePage1,review.scorePage2)}
  function selfReviewIssues(review,focus){return review.issues.filter(item=>item.severity!=="polish").filter(item=>!focus||String(item.location).startsWith(focus)||!/^page[12]/.test(String(item.location))).map(item=>({location:item.location,message:`Editor review: ${item.quote?`"${item.quote}" - `:""}${item.message}`}))}
  async function selfReviewedContent(request,plan,content,modelId,{focus="",compose=topic=>topic}={}){
    const draftFor=value=>compose(buildTopicFromPlan(request,plan,value,modelId));
    let best=null;const history=[];
    try{const review=await requestSelfReview(draftFor(content),modelId);best={content,review};history.push({scorePage1:review.scorePage1,scorePage2:review.scorePage2})}catch(error){console.warn("Self-review skipped",error?.message||error);return{content,selfReview:null}}
    for(let round=0;round<SELF_REVIEW_ROUNDS&&selfReviewScore(best.review,focus)<TopicV4.REVIEW_PASS_SCORE;round++){
      const issues=selfReviewIssues(best.review,focus);if(!issues.length)break;
      notify(`자체 검수 ${selfReviewScore(best.review,focus)}점: 지적 ${issues.length}개를 반영해 고쳐 쓰고 있습니다 (${round+1}/${SELF_REVIEW_ROUNDS}).`);
      try{
        const rewritten=await requestValidatedGenerationStage("content",request,plan,modelId,issues,draftFor(best.content)),review=await requestSelfReview(draftFor(rewritten),modelId);
        history.push({scorePage1:review.scorePage1,scorePage2:review.scorePage2});
        if(selfReviewScore(review,focus)>selfReviewScore(best.review,focus))best={content:rewritten,review};
      }catch(error){console.warn("Self-review rewrite skipped",error?.message||error);break}
    }
    return{content:best.content,selfReview:{passScore:TopicV4.REVIEW_PASS_SCORE,focus:focus||"all",scorePage1:best.review.scorePage1,scorePage2:best.review.scorePage2,issues:clone(best.review.issues),history,reviewedAt:new Date().toISOString()}};
  }
  async function reviewedTopicFromPlan(request,plan,content,modelId){
    const reviewed=await selfReviewedContent(request,plan,content,modelId),topic=buildTopicFromPlan(request,plan,reviewed.content,modelId);
    if(reviewed.selfReview)topic.selfReview=reviewed.selfReview;return topic;
  }
  function buildTopicFromPlan(request,plan,content,modelId){
    let topic;try{topic=TopicV4.buildTopic(generationTopic(request),plan,content,Object.values(topics))}catch(error){error.stage="content";error.diagnostics={raw:content,normalized:TopicV4.normalizeContent(content)};error.approvedPlan=clone(plan);throw error}
    topic.generationRequest=clone(request);topic.anthropicModel=modelId;return topic;
  }
  async function generateV2Topic(request){
    const modelId=await preflightModel();
    const plan=stablePlanForRequest(request);
    if(!plan)throw Object.assign(new Error("Topic Plan 결과가 없습니다."),{stage:"plan",type:"response_format_error",modelId});
    try{return await reviewedTopicFromPlan(request,plan,await requestValidatedGenerationStage("content",request,plan,modelId),modelId)}catch(error){error.approvedPlan=clone(plan);throw error}
  }
  function applyGenerationFailure(pending,request,error,plan=null){
    const publicFailure=AnthropicModels.publicError(error,error.stage||"plan",error.modelId||settings.anthropicModel||""),candidate=error.diagnostics?.normalized??error.diagnostics?.raw;
    Object.assign(publicFailure,{malformedField:error.malformedField||"",expectedType:error.expectedType||"",receivedType:error.receivedType||"",stopReason:error.stopReason||"",schemaValidationType:error.schemaValidationType||"",providerMeta:safeProviderMeta(error.providerMeta)});
    pending.status="generation_failed";pending.failedSection=error.stage||"plan";pending.requestedTopic=request.topicHint;pending.lastAttemptAt=publicFailure.lastAttemptAt;pending.operatorStatus.generationStatus="failed";
    pending.generationFailure={stage:publicFailure.stage,section:failedSection(error),message:publicFailure.message,modelId:publicFailure.modelId,issues:error.issues||[],candidate:candidate===null||candidate===undefined?undefined:clone(candidate),plan:plan?clone(plan):error.approvedPlan?clone(error.approvedPlan):undefined,factMismatch:error.factMismatch?clone(error.factMismatch):undefined,malformedField:error.malformedField||"",expectedType:error.expectedType||"",receivedType:error.receivedType||"",stopReason:error.stopReason||"",schemaValidationType:error.schemaValidationType||"",providerMeta:safeProviderMeta(error.providerMeta),error:publicFailure};
    pending.quality={status:"review",score:0,issues:[publicFailure.message]};pending.updatedAt=publicFailure.lastAttemptAt;topics[request.date]=pending;dirty=true;
    const participationFailure=(error.issues||[]).some(item=>String(item.location||"")==="session2.activity.participationKo"),storyFailure=(error.issues||[]).some(item=>item.id==="Q7"&&String(item.location||"").includes("session1.story")),separationFailure=(error.issues||[]).some(item=>String(item.location||"")==="content.separation");
    const message=error.type==="incomplete_response"?"본문 생성이 중간에 끝났습니다.":error.type==="refusal"?"이 주제로는 내용을 생성할 수 없습니다.":error.type==="structured_content_error"?"생성된 내용의 형식을 확인해야 합니다.":separationFailure&&error.repairAttempted?"1페이지와 Article 소재를 분리하도록 자동 보정을 한 번 시도했지만 완료하지 못했습니다. 전체 다시 생성에서 새 Article로 다시 시도해 주세요.":separationFailure?"1페이지와 Article 소재가 겹쳐 새 Article가 필요합니다. 전체 다시 생성에서 다시 시도해 주세요.":participationFailure?"활동 진행에 필요한 참여 단계가 빠졌습니다.":storyFailure?"Story 영어와 한국어의 핵심 정보가 일치하지 않아 저장하지 않았습니다.":"토픽 내용을 완성하지 못했습니다. 작성된 초안은 보존했습니다. 실패 이유를 확인하거나 해당 섹션만 다시 생성하세요.";
    saveTopics(message);
  }
  // Some Articles leave no unused Page 1 lane (12/13 failed on a fuel-price story), so an auto pick tries the next Article.
  async function articleSourceWithPlan(request){
    const fixed=Boolean(normalizeGenerationRequest(request).articleSource);let lastError=null;
    for(let attempt=0;attempt<(fixed?1:4);attempt++){
      const candidate=await ensureArticleSource(attempt?{...request,articleSource:null}:request);
      try{stablePlanForRequest(candidate);return candidate}catch(error){if(error?.stage!=="plan")throw error;lastError=error}
    }
    throw lastError;
  }
  async function generateAndStore(request,originalDraft=null){
    request=normalizeGenerationRequest(request);if(hasCategoryConflict(request.page1Category,request.articleCategory)){notify("1부와 2부는 서로 다른 카테고리를 선택해 주세요.",true);return null}if(generationsInFlight.has(request.date)){notify("이 날짜의 토픽을 이미 생성하고 있습니다.",true);return null}generationsInFlight.add(request.date);
    try{
      if(originalDraft){rememberArticleSource(originalDraft.date,originalDraft.page2?.source||originalDraft.generationRequest?.articleSource);rememberPageOneTitle(originalDraft)}request=await articleSourceWithPlan(request);const pending=pendingGeneration(request,originalDraft);topics[request.date]=pending;activeDate=request.date;dirty=true;navigateTo({section:"topics",view:"month",month:request.date.slice(0,7),date:request.date,tab:"review"});view="admin";drawerDate="";saveTopics("최신 RSS 기사를 선택하고 Topic Plan 생성을 시작했습니다.");
      const topic=await generateV2Topic(request);topics[request.date]=topic;dirty=true;saveTopics("새 TheBox Topic 생성과 승인 게이트 검사를 완료했습니다.");return topic;
    }catch(error){
      if(!topics[request.date]||topics[request.date]?.operatorStatus?.generationStatus!=="running"){notify(error?.type==="rate_limited"||error?.httpStatus===429?"Article 후보 요청이 잠시 몰렸습니다. 잠시 후 다시 시도해 주세요.":error?.type==="rss_category_unavailable"?"선택한 카테고리에서 사용할 수 있는 새 기사를 찾지 못했습니다. 다른 카테고리를 선택하거나 잠시 후 다시 시도해 주세요.":error?.type==="rss_duplicate_exhausted"?"이미 사용한 기사와 겹치지 않는 새 RSS 후보를 찾지 못했습니다. 잠시 뒤 다시 시도해 주세요.":error?.stage==="plan"?"기사 4개를 시도했지만 1부와 겹치지 않는 계획을 만들지 못했습니다. 잠시 뒤 다시 시도해 주세요.":"최신 RSS 기사를 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.",true);return null}applyGenerationFailure(topics[request.date],request,error);return null;
    }finally{generationsInFlight.delete(request.date)}
  }
  async function regenerateV2(){
    const previous=current(),request=previous.generationRequest||{date:previous.date,keyword:previous.title?.ko||previous.title?.en||"새 대화 주제",mood:previous.category?.ko||previous.category||"경험 중심"};
    preserveVersion(previous);
    await generateAndStore({...request,date:previous.date,articleSource:previous.generationEngine===TopicV4.VERSION?null:request.articleSource,planVariant:(Number(request.planVariant)||0)+1},previous);
  }
  async function regenerateFailedSection(section){
    const previous=current();if(previous?.operatorStatus?.generationStatus!=="failed")return;
    const request=normalizeGenerationRequest({...previous.generationRequest,date:previous.date,articleSource:previous.generationRequest?.articleSource||previous.page2?.source,keyword:previous.generationRequest?.keyword||previous.title?.ko||"새 대화 주제",mood:previous.generationRequest?.mood||previous.category?.ko||"경험 중심"}),plan=planForGeneration(previous.generationFailure?.plan,request);
    const separationFailure=(previous.generationFailure?.issues||[]).some(item=>String(item?.location||"")==="content.separation");
    if(section!=="content"||separationFailure){preserveVersion(previous);await generateAndStore({...request,date:previous.date,repairSection:separationFailure?"plan":section},previous);return}
    if(!request.articleSource){preserveVersion(previous);await generateAndStore({...request,date:previous.date},previous);return}
    if(!plan||!TopicV4.validatePlan(plan,request).ok){notify("재사용할 수 있는 성공한 Topic Plan이 없습니다. 전체 다시 생성을 사용해 주세요.",true);return}
    if(generationsInFlight.has(request.date)){notify("이 날짜의 토픽을 이미 생성하고 있습니다.",true);return}
    preserveVersion(previous);generationsInFlight.add(request.date);const pending=clone(previous);pending.operatorStatus={...pending.operatorStatus,generationStatus:"running"};pending.updatedAt=new Date().toISOString();topics[request.date]=pending;dirty=true;saveTopics("성공한 Topic Plan을 유지하고 Content Fill만 다시 생성합니다.");
    try{
      const modelId=previous.generationFailure.modelId||previous.anthropicModel||settings.anthropicModel,content=await requestValidatedGenerationStage("content",request,plan,modelId),topic=await reviewedTopicFromPlan(request,plan,content,modelId);
      topics[request.date]=topic;dirty=true;saveTopics("기존 Topic Plan으로 본문 생성과 승인 게이트 검사를 완료했습니다.");
    }catch(error){applyGenerationFailure(pending,request,error,plan)}
    finally{generationsInFlight.delete(request.date)}
  }
  function reopenAfterEdit(topic){if(topic.quality?.status==="approved"){topic.quality={...topic.quality,status:"review"};topic.operatorStatus={...topic.operatorStatus,reviewStatus:"review",printStatus:"unchecked"};return true}return false}
  // 12/15: a direct edit kept the old self-review score, so there was no way to see whether the edit reached the pass line.
  // This only scores the saved text again; it never rewrites it.
  async function rescoreV43(){
    const topic=current();if(!topic||topic.generationEngine!==TopicV4.VERSION){notify("v4.3 토픽만 다시 검수할 수 있습니다.",true);return}
    if(generationsInFlight.has(topic.date)){notify("이 날짜의 토픽을 이미 생성하고 있습니다.",true);return}
    generationsInFlight.add(topic.date);notify("검수를 다시 하고 있습니다. 1분쯤 걸립니다.");
    try{
      const review=await requestSelfReview(topic,topic.anthropicModel||settings.anthropicModel),latest=topics[topic.date];if(!latest)return;
      latest.selfReview={passScore:TopicV4.REVIEW_PASS_SCORE,focus:"all",scorePage1:review.scorePage1,scorePage2:review.scorePage2,issues:clone(review.issues),history:[...(latest.selfReview?.history||[]),{scorePage1:review.scorePage1,scorePage2:review.scorePage2}],reviewedAt:new Date().toISOString()};
      latest.updatedAt=new Date().toISOString();dirty=true;saveTopics(`다시 검수했습니다: 1부 ${review.scorePage1}점 · 2부 ${review.scorePage2}점`);render();
    }catch(error){notify(`다시 검수하지 못했습니다: ${error?.message||"잠시 후 다시 시도해 주세요."}`,true)}finally{generationsInFlight.delete(topic.date)}
  }
  function saveV43DirectEdit(){
    void saveDirectTopic(topic=>{
      const reopened=reopenAfterEdit(topic);
      topic.reviewCard=TopicV4.reviewCard(topic);
      return reopened?"직접 수정을 저장했습니다. 다시 승인해 주세요.":"직접 수정을 저장했습니다.";
    });
  }
  async function requestV43Edit(){
    const previous=current(),text=String(document.querySelector("#v43-edit-request")?.value||"").trim().slice(0,3800);
    if(!text){notify("고치고 싶은 내용을 적어 주세요.",true);return}
    if(previous.generationEngine!==TopicV4.VERSION){notify("v4.3 토픽에서만 수정 요청을 할 수 있습니다.",true);return}
    if(generationsInFlight.has(previous.date)){notify("이 날짜의 토픽을 이미 생성하고 있습니다.",true);return}
    generationsInFlight.add(previous.date);notify("요청한 부분만 고치고 있습니다. 1~2분 걸립니다.");
    try{
      const retainedStar=TopicV4.canonicalStar(previous.page1?.story?.star),request={...normalizeGenerationRequest({...previous.generationRequest,date:previous.date,articleSource:previous.generationRequest?.articleSource||previous.page2?.source,page1Template:previous.page1?.template==="B"?"B":"A"}),...(previous.page1?.template!=="B"&&TopicV4.STARS.includes(retainedStar)?{retainedStar}:{})},plan=planForGeneration(previous.topicPlan,request),modelId=previous.anthropicModel||settings.anthropicModel;
      if(!plan||!TopicV4.validatePlan(plan,generationTopic(request)).ok)throw new Error("이 토픽의 계획을 다시 쓸 수 없습니다. 전체 다시 생성을 사용해 주세요.");
      const editIssue={location:"editor request",message:`Editor request (change only this, keep everything else): ${text}`},titleAsked=/제목|타이틀|title/i.test(text),titleOk=value=>typeof value==="string"&&value.trim().length>0&&value.trim().length<=90,separate=topic=>TopicV4.reviewCard(topic).final?.status==="공개 가능";
      // 12/21: "이 제목 바꿔줘" did nothing because the old title was always put back. The title changes only when the request asks for it.
      const assemble=(content,allowTitle)=>{const fresh=buildTopicFromPlan(request,plan,content,modelId),next=clone(previous),proposed=content?.proposedPageOneTitle,newTitle=allowTitle&&titleAsked&&titleOk(proposed?.en)&&titleOk(proposed?.ko)&&proposed.en.trim()!==String(previous.page1.title?.en||"").trim()?{en:proposed.en.trim(),ko:proposed.ko.trim()}:null;next.page1={...clone(fresh.page1),title:newTitle||clone(previous.page1.title)};next.page2={...clone(fresh.page2),source:clone(previous.page2.source)};next.title=clone(next.page1.title);if(newTitle&&next.topicPlan)next.topicPlan={...next.topicPlan,titleEn:newTitle.en,titleKo:newTitle.ko};return{next,newTitle}};
      const content=await requestValidatedGenerationStage("content",request,plan,modelId,[editIssue],previous);let{next,newTitle}=assemble(content,true),rejectedTitle="";
      // 12/21 (later the same day): a title that fits a Christmas story shared words with the Christmas Article, the page-overlap check
      // refused the topic and the whole edit was thrown away. Ask once for a title without the Article's words; if that fails too, keep the edit and the old title.
      if(newTitle&&!separate(next)&&separate(assemble(content,false).next)){
        rejectedTitle=newTitle.en;let retried=null;
        try{retried=assemble(await requestValidatedGenerationStage("content",request,plan,modelId,[editIssue,{location:"page1.title",message:`The new Page 1 title "${newTitle.en}" shares subject words with the Page 2 Article ("${String(previous.page2?.title||"")}"), so it cannot be printed. Write a different Page 1 title that names the Page 1 situation and uses no word from the Article title, the Article key words or the Article topic. Keep everything else exactly as it is in repair.previousDraft.`}],next),true)}catch(error){console.warn("Title retry skipped",error?.message||error)}
        if(retried?.newTitle&&separate(retried.next)){({next,newTitle}=retried);rejectedTitle=""}else({next,newTitle}=assemble(content,false));
      }
      reopenAfterEdit(next);next.quality={...next.quality,score:100,issues:[]};next.updatedAt=new Date().toISOString();next.reviewCard=TopicV4.reviewCard(next);
      try{const review=await requestSelfReview(next,modelId);next.selfReview={passScore:TopicV4.REVIEW_PASS_SCORE,focus:"all",scorePage1:review.scorePage1,scorePage2:review.scorePage2,issues:clone(review.issues),history:[...(previous.selfReview?.history||[]),{scorePage1:review.scorePage1,scorePage2:review.scorePage2}],reviewedAt:new Date().toISOString()}}catch(error){console.warn("Self-review skipped",error?.message||error)}
      const result=TopicV4.evaluate(next);if(!result.ready)throw Object.assign(new Error(`고친 뒤 v4.3 검사를 통과하지 못했습니다: ${result.issues.slice(0,3).map(item=>item.message).join(" / ")}`),{issues:result.issues});
      preserveVersion(previous);topics[previous.date]=next;dirty=true;saveTopics(newTitle?`요청한 부분을 고쳤습니다. 제목: ${newTitle.en}`:rejectedTitle?`요청한 부분은 고쳤지만 제목은 그대로입니다. 새 제목 "${rejectedTitle}"이 2부 기사와 소재 단어가 겹쳐 쓸 수 없었습니다. '직접 수정'의 제목 칸에 2부와 겹치지 않는 제목을 적어 주세요.`:titleAsked?"요청한 부분을 고쳤지만 제목은 그대로입니다. 아래 '직접 수정'의 제목 칸에서 바꿀 수 있습니다.":"요청한 부분만 고쳤습니다. 미리보기를 확인해 주세요.");
    }catch(error){notify(`수정 요청 실패: ${error.message||"알 수 없는 오류"}`,true)}finally{generationsInFlight.delete(previous.date)}
  }
  async function regenerateV41Page(page){
    const previous=current();
    if(previous.generationEngine!==TopicV4.VERSION){notify("v4.3 토픽에서만 부분 재생성할 수 있습니다.",true);return}
    if(generationsInFlight.has(previous.date)){notify("이 날짜의 토픽을 이미 생성하고 있습니다.",true);return}
    const pinnedSource=page==="page2"?await pinnedArticleFromInput($("#pinned-article-url")):null;if(pinnedSource===false)return;
    if(pinnedSource&&hasCategoryConflict(previous.page1?.category,pinnedSource.category)){notify("지정한 기사가 첫 장과 같은 카테고리입니다. 다른 기사를 지정해 주세요.",true);return}
    if(generationsInFlight.has(previous.date)){notify("이 날짜의 토픽을 이미 생성하고 있습니다.",true);return}
    generationsInFlight.add(previous.date);notify(`${page==="page1"?"첫 장":"Article"}을 다시 생성하고 있습니다.`);
    try{
      let request=normalizeGenerationRequest({...previous.generationRequest,date:previous.date,articleSource:previous.generationRequest?.articleSource||previous.page2?.source,planVariant:(Number(previous.generationRequest?.planVariant)||0)+(page==="page1"?1:0)}),plan=planForGeneration(previous.topicPlan,request),modelId=previous.anthropicModel||settings.anthropicModel;
      if(page==="page1")plan=stablePlanForRequest(request);
      if(page==="page2"){
        rememberArticleSource(previous.date,previous.page2?.source||previous.generationRequest?.articleSource);
        const articlePlan=await articlePlanForRetainedPage(previous,request,modelId,pinnedSource);request=articlePlan.request;plan=articlePlan.plan;
        if(pinnedSource)rememberArticleSource(previous.date,pinnedSource);
      }
      if(!request.articleSource){preserveVersion(previous);await generateAndStore({...request,date:previous.date},previous);return}
      if(!plan||!TopicV4.validatePlan(plan,generationTopic(request)).ok)throw new Error("재사용할 수 있는 v4.3 Topic Plan이 없습니다.");
      const merge=fresh=>{const merged=clone(previous);merged[page]=clone(fresh[page]);return merged};
      const reviewed=await selfReviewedContent(request,plan,await requestValidatedGenerationStage("content",request,plan,modelId),modelId,{focus:page,compose:merge});
      const fresh=buildTopicFromPlan(request,plan,reviewed.content,modelId),next=clone(previous);
      next[page]=clone(fresh[page]);if(reviewed.selfReview)next.selfReview=reviewed.selfReview;else delete next.selfReview;next.topicPlan=page==="page2"?{...previous.topicPlan,articleTitle:plan.articleTitle,articleCategory:plan.articleCategory,page2Premise:plan.page2Premise}:clone(plan);next.generationRequest=page==="page2"?clone(request):next.generationRequest;next.title=clone(next.page1.title);next.category={en:next.page1.category,ko:"",color:next.page1.categoryColor};next.quality={status:"review",score:100,issues:[]};next.operatorStatus={...next.operatorStatus,reviewStatus:"review",printStatus:"unchecked"};next.updatedAt=new Date().toISOString();next.reviewCard=TopicV4.reviewCard(next);
      const result=TopicV4.evaluate(next);if(!result.ready)throw Object.assign(new Error("부분 재생성 후 v4.3 전체 검사를 통과하지 못했습니다."),{issues:result.issues});preserveVersion(previous);topics[activeDate]=next;dirty=true;saveTopics(`${page==="page1"?"첫 장":"Article"}만 다시 생성했습니다.`)
    }catch(error){notify(`${page==="page1"?"첫 장":"Article"} 다시 생성 실패: ${error.message||"알 수 없는 오류"}`,true)}finally{generationsInFlight.delete(previous.date)}
  }
  async function regenerateSimpleSection(section){
    const previous=current();if(previous.generationEngine!==Simple.VERSION)return;
    const request=previous.generationRequest||{date:previous.date,keyword:previous.title?.ko||previous.title?.en,mood:previous.category?.ko||"경험 중심"};preserveVersion(previous);notify(`${section} 부분을 다시 생성하고 있습니다.`);
    try{
      const fresh=await generateV2Topic({...request,date:previous.date,repairSection:section,source:JSON.stringify({story:previous.session1.story,activity:previous.session2.activity})}),next=clone(previous);
      if(section==="story")next.session1.story=fresh.session1.story;
      if(section==="easyTalk")next.session1.easyTalk=fresh.session1.easyTalk;
      if(section==="realTalk")next.session1.realTalk=fresh.session1.realTalk;
      if(section==="expressions")next.session1.expressions=fresh.session1.expressions;
      if(section==="activity"){next.session2.activity=fresh.session2.activity;next.session2.activity.sourceRef=next.session1.story.id}
      if(section==="korean"){const copyKo=(target,source)=>{if(Array.isArray(target))target.forEach((item,index)=>copyKo(item,source?.[index]));else if(target&&typeof target==="object")Object.keys(target).forEach(key=>{if(key==="ko"||key.endsWith("Ko"))target[key]=clone(source?.[key]);else copyKo(target[key],source?.[key])})};copyKo(next,fresh)}
      if(section==="story")next.session2.activity.sourceRef=next.session1.story.id;
      next.contentQualityVersion=previous.contentQualityVersion||"quality-v1";const evaluation=Simple.evaluate(next,Object.values(topics));if(!evaluation.ready)throw Object.assign(new Error("부분 재생성 후 전체 연결성 검사를 통과하지 못했습니다."),{issues:evaluation.issues});next.contentQuality=evaluation.quality;next.quality={status:"review",score:evaluation.quality.total,issues:[]};next.operatorStatus={...next.operatorStatus,reviewStatus:"review",printStatus:"unchecked"};next.updatedAt=new Date().toISOString();topics[activeDate]=next;dirty=true;saveTopics("선택한 부분만 다시 생성하고 전체 연결성을 확인했습니다.");
    }catch(error){notify(`부분 재생성 실패: ${error.message}`,true)}
  }
  function setTopicCreateMode(guided=false){const autoPanel=$(".topic-create-default"),panel=$("#guided-topic-fields"),button=$("#show-guided-topic"),error=$("#custom-keyword-error");autoPanel.hidden=guided;panel.hidden=!guided;button.setAttribute("aria-expanded",String(guided));error.hidden=true;$("#custom-keyword").removeAttribute("aria-invalid");if(guided)$("#custom-keyword").focus()}
  function openCustomTopic(date,guided=false){
    $("#custom-date").value=date;$("#custom-keyword").value="";$("#custom-source").value="";$("#custom-article-url").value="";$("#custom-avoid").value="";$("#custom-mood").value="auto";$("#custom-page1-category").value="auto";$("#custom-article-category").value="auto";$("#topic-create-options").open=false;setTopicCreateMode(guided);$("#custom-topic-dialog").showModal();
  }
  async function autoComposeMonth(){
    const targets=operatingDates().filter(date=>!topics[date]);
    if(!targets.length){notify("이번 달 미작성 운영일이 없습니다.");return}
    if(!confirm(`생성 대상 ${targets.length}개\n${targets.join(", ")}\n기존 토픽과 승인 토픽은 제외합니다.\n미작성 운영일에만 초안을 만들까요?`))return;
    for(let index=0;index<targets.length;index++)await generateAndStore({date:targets[index],generationMode:"auto",conversationDirection:"auto"});
    notify(`${targets.length}개 운영일의 2단계 생성을 완료했습니다.`);
  }
  function convertCurrentToConversation(){
    const topic=current();if(topic.conversationFlow){notify("이미 회화형 구조를 사용하고 있습니다.");return}
    preserveVersion(topic);topic.conversationFlow=window.TalkFlowConversation.fromLegacy(topic);topic.quality={...topic.quality,status:"review"};topic.updatedAt=new Date().toISOString();topics[activeDate]=window.TalkFlowSessions.upgradeTopic(topic);dirty=true;saveTopics("직전 버전을 보존하고 회화형 구조를 만들었습니다.");
  }
  function restoreVersion(){
    const versions=loadRecord(KEYS.versions),previous=versions[current().id]?.[0];
    if(!previous){notify("복원할 이전 버전이 없습니다.",true);return}
    topics[activeDate]=clone(previous.topic);versions[current().id]=versions[current().id].slice(1);localStorage.setItem(KEYS.versions,JSON.stringify(versions));saveTopics("이전 버전을 복원했습니다.");
  }
  async function approveAndSave(){
    const topic=current(),result=validateTopic(topic);
    if(topic.generationEngine===TopicV4.VERSION){
      const evaluation=TopicV4.evaluate(topic);
      if(evaluation.blockers.length){notify(`BLOCKER ${evaluation.blockers.length}개를 해결해야 승인할 수 있습니다.`,true);return}
      topic.quality={status:"approved",score:100,issues:[]};topic.operatorStatus={...topic.operatorStatus,reviewStatus:"approved"};saveTopics("토픽을 이 컴퓨터에 승인 저장했습니다. Gist는 변경하지 않았습니다.");await publishTopic(topic.date);return;
    }
    if(topic.generationEngine===Simple.VERSION){
      const evaluation=Simple.evaluate(topic,Object.values(topics));
      if(evaluation.blockers.length){notify(`BLOCKER ${evaluation.blockers.length}개를 해결해야 승인할 수 있습니다.`,true);return}
      topic.contentQuality=evaluation.quality;topic.quality={status:"approved",score:evaluation.quality?.total||100,issues:[]};
      topic.operatorStatus={...topic.operatorStatus,reviewStatus:"approved"};
      saveTopics("토픽을 이 컴퓨터에 승인 저장했습니다. Gist는 변경하지 않았습니다.");
      return;
    }
    if(topic.generationEngine===Generation.VERSION){
      const evaluation=Generation.evaluate(topic,Object.values(topics));
      if(evaluation.blockers.length){notify(`BLOCKER ${evaluation.blockers.length}개를 해결해야 승인할 수 있습니다.`,true);return}
      topic.quality={status:"approved",score:100,issues:[]};
      topic.operatorStatus={...topic.operatorStatus,reviewStatus:"approved"};
      saveTopics("토픽을 이 컴퓨터에 승인 저장했습니다. Gist는 변경하지 않았습니다.");
      return;
    }
    const review=topic.conversationFlow?window.TalkFlowConversation.evaluate(topic.conversationFlow):null;
    const conversationIssues=new Set((review?.diagnostics||[]).map(item=>`${item.location}: ${item.message}`));
    const sessionDiagnostics=window.TalkFlowSessions.diagnostics(topic),sessionIssues=new Set(sessionDiagnostics.map(item=>`${item.location}: ${item.message}`));
    const speakingDiagnostics=window.TalkFlowSessions.speakingDiagnostics(topic),speakingIssues=new Set(speakingDiagnostics.map(item=>`${item.location}: ${item.message}`));
    const legacyCritical=result.issues.filter(issue=>!conversationIssues.has(issue)&&!sessionIssues.has(issue)&&!speakingIssues.has(issue));
    if(review?.critical||sessionDiagnostics.some(item=>item.critical)||speakingDiagnostics.some(item=>item.critical)||legacyCritical.length){notify("치명 오류가 있어 승인할 수 없습니다. 표시된 문제 위치를 먼저 수정해 주세요.",true);return}
    topic.quality={status:"approved",score:result.score,issues:[]};
    topic.operatorStatus={...topic.operatorStatus,reviewStatus:"approved"};
    saveTopics("토픽을 이 컴퓨터에 승인 저장했습니다. Gist는 변경하지 않았습니다.");
  }
  async function publishTopic(date,{announce=true}={}){
    const topic=topics[date];
    if(!topic||topic.quality?.status!=="approved"){if(announce)notify("승인된 토픽만 멤버에게 공개할 수 있습니다.",true);return false}
    let response,payload;
    try{response=await timedFetch("/api/talkflow/published-topics",{method:"PUT",credentials:"same-origin",headers:{"content-type":"application/json","x-talkflow-request":"app"},body:JSON.stringify({topic})});payload=await response.json().catch(()=>({}))}
    catch{if(announce)notify("공유 저장소 응답이 없어 동기화하지 못했습니다. 잠시 후 다시 시도해 주세요.",true);return false}
    if(response.status===409&&payload.error?.type==="stale_topic"){if(announce)notify(payload.error.message,true);return"stale"}
    if(!response.ok){if(announce)notify(payload.error?.message||"공유 토픽 저장에 실패했습니다.",true);return false}
    topic.publishedAt=payload.publishedAt;if(announce)saveTopics("캘린더 승인 토픽을 멤버·인쇄 화면에 동기화했습니다.");return true;
  }

  // The month's member copies by date, or null when they could not be read.
  async function loadPublishedCopies(month){
    try{
      const response=await timedFetch(`/api/talkflow/published-topics?month=${encodeURIComponent(month)}&published=1`,{credentials:"same-origin"});
      const payload=await response.json().catch(()=>null);
      return response.ok&&Array.isArray(payload?.topics)?new Map(payload.topics.map(topic=>[topic?.date,topic])):null;
    }catch{return null}
  }
  // Sends only topics that differ from what members already see. If the member copies cannot be read, sends all as before.
  async function syncApprovedTopicsForCurrentMonth(){
    if(!aiServerState.authenticated||dirty)return;
    const approved=Object.values(topics).filter(topic=>topic?.topicVersion==="topic-v4.3"&&topic.quality?.status==="approved"&&topic.date?.startsWith(monthPrefix())).map(topic=>topic.date);
    if(!approved.length)return;
    const published=await loadPublishedCopies(approved[0].slice(0,7));
    // Editing may have started while waiting; unsaved text must not reach members.
    if(!aiServerState.authenticated||dirty)return;
    const dates=approved.filter(date=>topics[date]&&!(published&&TopicV4.samePublishedCopy(topics[date],published.get(date))));
    if(!dates.length)return;
    const results=await Promise.all(dates.map(date=>publishTopic(date,{announce:false}))),sent=results.filter(result=>result===true).length,stale=results.filter(result=>result==="stale").length;
    if(sent&&!dirty)saveTopics(`${sent}개의 승인 토픽을 멤버·인쇄 화면에 동기화했습니다.`,{preserveDraft:true});
    if(stale)notify(`이 컴퓨터의 토픽 ${stale}개가 서버 최신본보다 오래되어 멤버 화면에 보내지 않았습니다. 새로고침해 최신본을 받아 주세요.`,true);
    if(results.some(result=>result===false))notify("일부 승인 토픽을 공용 인쇄 데이터에 동기화하지 못했습니다.",true);
  }
  async function deleteTopic(){
    const topic=current();
    if(!topic||!confirm("이 토픽을 삭제할까요? 이미 멤버에게 공개됐다면 멤버 화면에서도 함께 사라집니다."))return;
    rememberArticleSource(topic.date,topic.page2?.source||topic.generationRequest?.articleSource);rememberPageOneTitle(topic);
    let response,payload;
    try{response=await timedFetch("/api/talkflow/published-topics",{method:"DELETE",credentials:"same-origin",headers:{"content-type":"application/json","x-talkflow-request":"app"},body:JSON.stringify({date:topic.date})});payload=await response.json().catch(()=>({}))}
    catch{notify("공유 저장소 응답이 없어 토픽을 삭제하지 않았습니다. 잠시 후 다시 시도해 주세요.",true);return}
    const sharedStoreUnavailable=payload.error?.type==="shared_topic_store_not_configured";
    if(!response.ok&&!sharedStoreUnavailable){notify(payload.error?.message||"공개 토픽 삭제에 실패했습니다.",true);return}
    delete topics[activeDate];activeDate=Object.keys(topics).sort()[0]||today();saveTopics(response.ok?"토픽을 삭제했습니다. 멤버 공개 데이터도 함께 삭제했습니다.":"생성한 토픽을 삭제했습니다.");
  }
  function cloneTopicFrom(sourceDate){
    if(!topics[sourceDate]){notify("복제할 토픽을 찾을 수 없습니다.",true);return}
    const targetDate=prompt("복제할 새 날짜 (YYYY-MM-DD)");
    if(!targetDate)return;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)){notify("날짜를 YYYY-MM-DD 형식으로 입력해 주세요.",true);return}
    if(topics[targetDate]){notify("선택한 날짜에 토픽이 있습니다. 다른 날짜를 선택하세요.",true);return}
    const copy=clone(topics[sourceDate]);copy.id=`talkflow-${targetDate}-${crypto.randomUUID()}`;copy.date=targetDate;copy.quality={...copy.quality,status:"draft"};copy.operatorStatus={...copy.operatorStatus,reviewStatus:"review",printStatus:"unchecked",used:false};copy.hidden=false;copy.createdAt=copy.updatedAt=new Date().toISOString();topics[targetDate]=copy;activeDate=targetDate;saveTopics("토픽을 새 날짜로 복제했습니다.")
  }
  function moveTopicTo(targetDate){
    const sourceDate=prompt("이동할 기존 토픽 날짜 (YYYY-MM-DD)",activeDate);
    if(!sourceDate||!topics[sourceDate]){if(sourceDate)notify("해당 날짜의 토픽을 찾을 수 없습니다.",true);return}
    if(topics[targetDate]){notify("이동할 날짜에 이미 토픽이 있습니다.",true);return}
    topics[targetDate]={...topics[sourceDate],date:targetDate,updatedAt:new Date().toISOString()};delete topics[sourceDate];activeDate=targetDate;saveTopics("토픽 날짜를 이동했습니다.")
  }
  function toggleTimer(){if(timerHandle){clearInterval(timerHandle);timerHandle=null}else timerHandle=setInterval(()=>{timerSeconds++;const el=$("#timer-display");if(el)el.textContent=formatTime(timerSeconds)},1000)}

  async function regenerate(section){
    if(!aiReady()){notify(aiServerState.configured?"관리자 로그인이 필요합니다. 작성된 내용은 그대로 보존했습니다.":"AI 서버 설정이 필요합니다. 작성된 내용은 그대로 보존했습니다.",true);return}
    const topic=current(),scope=section==="all"?"complete topic":section;
    notify("말하기 흐름을 만들고 있습니다.");
    const target=section.split(".").reduce((value,key)=>value?.[key],topic);
    const topicContext={title:topic.title,category:topic.category,topicMode:topic.topicMode,target};
    const prompt=window.TalkFlowLegacyRepairPrompt.build(scope,topicContext);
    try{
      preserveVersion(topic);
      const modelId=await preflightModel(),payload=await AiClient.generate({operation:"legacy_repair",model:modelId,max_tokens:6000,scope,topicContext,prompt});
      const text=payload.content?.map(c=>c.text||"").join("")||"",match=text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);if(!match)throw new Error("응답에서 JSON을 찾지 못했습니다.");
      const result=JSON.parse(match[0]);if(section==="all"){result.id=topic.id;result.date=topic.date;result.createdAt=topic.createdAt;result.updatedAt=new Date().toISOString();result.quality={status:"draft",score:0,issues:[]};result.standardVersion=STANDARD.version;result.templateVersion="4";topics[activeDate]=window.TalkFlowSessions.upgradeTopic(result)}else setPath(topic,section,result);
      dirty=true;const quality=validateTopic(current());current().quality={status:"review",score:quality.score,issues:quality.issues};current().operatorStatus={...current().operatorStatus,reviewStatus:"review",printStatus:"unchecked",used:false};saveTopics(`${scope} 생성과 품질검사를 완료했습니다.`);
    }catch(error){notify("토픽 내용을 완성하지 못했습니다. 작성된 부분은 보존했으며 문제가 있는 구간만 다시 생성할 수 있습니다.",true)}
  }

  function exportMonth(){
    const data=Object.fromEntries(Object.entries(topics).filter(([date])=>date.startsWith(monthPrefix())));
    download(monthFile(),JSON.stringify({schema:"thebox-talkflow-v1",month:monthPrefix(),topics:data,articleHistory:loadRecord(KEYS.articleHistory)},null,2),"application/json");
    notify("월간 JSON을 내보냈습니다.");
  }
  function isRecoverableFailedTopic(topic){
    if(![TopicV4.VERSION,Simple.VERSION].includes(topic?.generationEngine)||topic?.operatorStatus?.generationStatus!=="failed"||topic?.generationFailure?.stage!=="content")return false;
    const request=normalizeGenerationRequest(topic.generationRequest||{date:topic.date,generationMode:"auto",topicHint:""});
    if((topic.generationFailure?.issues||[]).some(item=>String(item?.location||"")==="content.separation"))return false;
    const engine=topic.generationEngine===TopicV4.VERSION?TopicV4:Simple;return request.date===topic.date&&engine.validatePlan(topic.generationFailure.plan,request).ok;
  }
  function mergeIncomingTopics(incoming){
    if(!incoming||typeof incoming!=="object"||Array.isArray(incoming))throw new Error("topics 객체가 없습니다.");
    const next=clone(topics);for(const [date,topic] of Object.entries(incoming)){if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw new Error(`잘못된 날짜: ${date}`);if(topic?.date!==date)throw new Error(`${date}: 토픽 날짜가 일치하지 않습니다.`);const result=validateTopic(topic,{...next,[date]:topic});if(result.score===0&&!isRecoverableFailedTopic(topic))throw new Error(`${date}: 필수 구조가 누락되었습니다.`);
      // A Gist or file may be older than this computer; keep the newer local topic (12/2: an old Gist could replace December topics).
      if(next[date]?.updatedAt&&String(next[date].updatedAt)>String(topic.updatedAt||''))continue;next[date]=topic}return next;
  }
  function importJson(file){
    const reader=new FileReader();reader.onload=()=>{
      try{
        const parsed=JSON.parse(reader.result),incoming=parsed.topics||parsed,next=mergeIncomingTopics(incoming);
        mergeArticleHistory(parsed.articleHistory);mergePageOneHistory(parsed.pageOneHistory);topics=next;activeDate=Object.keys(incoming).sort()[0]||activeDate;saveTopics(`${Object.keys(incoming).length}개 토픽을 가져왔습니다.`);
      }catch(error){notify(`JSON 가져오기 실패: ${error.message}`,true)}
    };reader.onerror=()=>notify("파일을 읽을 수 없습니다.",true);reader.readAsText(file);
  }
  function approvedMonth(){return Object.fromEntries(Object.entries(topics).filter(([date,t])=>date.startsWith(monthPrefix())&&t.quality?.status==="approved"&&!t.hidden))}
  function openViewer(){
    const approved=approvedMonth();if(!Object.keys(approved).length){notify("공개 가능한 승인 토픽이 없습니다.",true);return}
    const html=viewerHtml(approved);const url=URL.createObjectURL(new Blob([html],{type:"text/html"}));window.open(url,"_blank","noopener");download(monthFile("viewer"),html,"text/html");notify(`승인 토픽 ${Object.keys(approved).length}개만 공개 뷰어에 포함했습니다.`);
  }
  function viewerHtml(data){
    const normalized=Object.fromEntries(Object.entries(data||{}).filter(([date])=>/^\d{4}-\d{2}-\d{2}$/.test(date)).map(([date,topic])=>[date,{...topic,date}]));
    const css=`*{box-sizing:border-box}body{margin:0;background:#fbfcf8;color:#17211b;font:16px/1.55 Arial,sans-serif}.topbar{padding:18px 5vw;border-bottom:1px solid #dde5dc;background:#fff}.brand{display:flex;gap:10px;align-items:center}.brand-mark{display:grid;place-items:center;width:38px;height:38px;border-radius:11px;background:#286644;color:#fff;font-weight:800}.brand small{display:block;color:#66746a;font-size:10px}main{max-width:920px;margin:auto;padding:32px 18px 70px;overflow-wrap:anywhere}.topic-hero{padding:36px;border-radius:24px;background:linear-gradient(135deg,#e4f2e8,#f8f2d7);margin:20px 0}.topic-hero h1{font-size:clamp(30px,6vw,50px);line-height:1.08;margin:0}.ko-title{display:block;font-size:.45em;color:#56705f;margin-top:10px}.eyebrow{font-size:11px;color:#286644;font-weight:800}.flow-card{background:#fff;border:1px solid #dde5dc;border-radius:18px;padding:clamp(20px,4vw,32px);margin:12px 0}.question-list{display:grid;gap:12px;counter-reset:q}.question{counter-increment:q;position:relative;padding:18px 18px 18px 50px;background:#f7f9f6;border-radius:13px}.question:before{content:counter(q);position:absolute;left:16px;top:18px;background:#286644;color:#fff;padding:3px 8px;border-radius:8px;font-size:11px}.en{font-weight:600}.ko{color:#66746a;font-size:13px;word-break:keep-all}.starter{margin-top:10px;padding:10px;border-left:3px solid #f4c95d;background:#fffaf0;font-size:12px}.followups{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:9px}.followup{padding:10px;border:1px dashed #cdd7cd;border-radius:8px;font-size:11px}.followup b{display:block;color:#286644;font-size:9px}@media(max-width:520px){main{padding:16px 12px 50px}.topic-hero{padding:24px}.followups{grid-template-columns:1fr}.question{padding-left:45px}}`;
    const esc=v=>String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
    const q=(a,m)=>'<div class="question-list">'+a.map((x,i)=>'<article class="question"><div class="en">'+esc(x.questionEn)+'</div><div class="ko">'+esc(x.questionKo)+'</div><div class="starter"><b>STARTER</b> '+esc(x.starter)+'</div>'+(m?'<div class="followups"><div class="followup"><b>KEEP IT GOING</b>'+esc(x.exampleFollowUp)+'</div><div class="followup"><b>GO DEEPER</b>'+esc(x.deeperFollowUp)+'</div></div>':'')+'</article>').join('')+'</div>';
    const simpleQ=a=>'<div class="question-list">'+a.map(x=>'<article class="question"><div class="en">'+esc(x.en)+'</div><div class="ko">'+esc(x.ko)+'</div></article>').join('')+'</div>';
    const simple=t=>'<header class="topic-hero"><p class="eyebrow">'+esc(t.date)+' · SIMPLE CONVERSATION</p><h1>'+esc(t.title.en)+'<span class="ko-title">'+esc(t.title.ko)+'</span></h1></header><section class="flow-card"><h2>'+esc(t.session1.story.heading)+'</h2><p class="en">'+t.session1.story.en.map(esc).join(' ')+'</p><p class="ko">'+t.session1.story.ko.map(esc).join(' ')+'</p></section><section class="flow-card"><h2>EASY TALK</h2>'+simpleQ(t.session1.easyTalk)+'</section><section class="flow-card"><h2>REAL TALK</h2>'+simpleQ(t.session1.realTalk)+'</section><section class="flow-card"><h2>TODAY’S ENGLISH</h2>'+t.session1.expressions.map(x=>'<p><b>'+esc(x.en)+'</b><br><span class="ko">'+esc(x.ko)+'</span></p>').join('')+'</section><section class="flow-card"><h2>TODAY’S ACTIVITY · '+esc(t.session2.activity.name)+'</h2><p class="ko">'+esc(t.session2.activity.instructionKo)+'</p>'+t.session2.activity.materials.map(x=>'<p><b>'+esc(x.en)+'</b><br><span class="ko">'+esc(x.ko)+'</span></p>').join('')+'<h3>GROUP RESULT</h3><p>'+esc(t.session2.groupResult.en)+'</p><p class="ko">'+esc(t.session2.groupResult.ko)+'</p><h3>FINAL QUESTION</h3><p>'+esc(t.session2.finalQuestion.en)+'</p><p class="ko">'+esc(t.session2.finalQuestion.ko)+'</p></section>';
    const legacyCards=t=>t.generationEngine==="v3-simple"?simple(t):'<header class="topic-hero"><p class="eyebrow">'+t.date+'</p><h1>'+esc(t.title.en)+'<span class="ko-title">'+esc(t.title.ko)+'</span></h1></header><section class="flow-card"><h2>Topic Hook</h2><p class="en">'+esc(t.hook.en)+'</p><p class="ko">'+esc(t.hook.ko)+'</p></section><section class="flow-card"><h2>Small Talk</h2>'+q(t.smallTalk,false)+'</section><section class="flow-card"><h2>Easy Entry</h2>'+q(t.easyEntry,false)+'</section><section class="flow-card"><h2>Main Discussion</h2>'+q(t.mainDiscussion,true)+'</section><section class="flow-card"><h2>Final Round</h2><p class="en">'+esc(t.finalRound.questionEn)+'</p></section>';
    const list=items=>Array.isArray(items)?items:[];
    const itemText=item=>typeof item==='string'?item:item?.en||'';
    const words=items=>list(items).map(item=>'<p><b>'+esc(item?.en)+'</b> <span class="ko">'+esc(item?.ko)+'</span></p>').join('');
    const questions=items=>'<div class="question-list">'+list(items).map(item=>'<article class="question"><div class="en">'+esc(itemText(item))+'</div></article>').join('')+'</div>';
    const options=items=>list(items).map(item=>'<p>'+esc(itemText(item))+'</p>').join('');
    const v4Cards=t=>{
      const one=t.page1,two=t.page2;
      if(!one||!two)throw new Error('Incomplete viewer topic');
      const opening=one.template==='B'?'<h2>RANDOM QUESTIONS</h2>'+questions(one.randomQuestions)+'<h2>BALANCE GAME</h2>'+list(one.balanceGame).map(item=>'<p><b>'+esc(item.left)+' OR '+esc(item.right)+'</b><br><span class="ko">'+esc(item.ko)+'</span></p>').join(''):'<h2>TODAY’S STORY</h2><p class="en">'+esc(one.story?.en)+'</p><p class="ko">'+esc(one.story?.ko)+'</p><h3>KEY WORDS</h3>'+words(one.keyWords)+'<h3>QUICK VOTE</h3><p>'+esc(one.quickVote?.question)+'</p>'+options(one.quickVote?.options)+'<h3>EASY TALK</h3>'+questions(one.easyTalk)+'<h3>REAL TALK</h3>'+questions(one.realTalk)+'<h3>TODAY’S ENGLISH</h3>'+options(one.todayEnglish);
      return '<header class="topic-hero"><p class="eyebrow">'+esc(t.date)+'</p><h1>'+esc(one.title?.en||t.title?.en)+'<span class="ko-title">'+esc(one.title?.ko||t.title?.ko)+'</span></h1></header><section class="flow-card">'+opening+'</section><section class="flow-card"><h2>'+esc(two.title||'TODAY’S ARTICLE')+'</h2><p class="en">'+esc(two.article)+'</p><h3>KEY WORDS</h3>'+words(two.keyWords)+'<h3>YOUR STANCE</h3><p>'+esc(two.stance?.question)+'</p>'+options(two.stance?.options)+'<h3>DISCUSSION</h3>'+questions(two.discussion)+'</section>';
    };
    const renderTopic=topic=>{
      try{return topic.topicVersion==='topic-v4.3'||topic.generationEngine==='v4-topic-v43'?v4Cards(topic):legacyCards(topic)}
      catch{const unsupported=topic.generationEngine&&!['v3-simple','v4-topic-v43'].includes(topic.generationEngine)&&topic.topicVersion!=='topic-v4.3';return '<section class="flow-card viewer-format-note"><p class="eyebrow">'+esc(topic.date)+'</p><h2>'+esc(topic.title?.en||topic.page1?.title?.en||'Topic')+'</h2><p class="ko">'+(unsupported?'공개 뷰어에서 지원하지 않는 형식입니다.':'이 토픽의 형식이 완전하지 않아 일부 내용을 표시할 수 없습니다.')+' 관리자 인쇄 화면에서 확인해 주세요. 원본 JSON 백업은 그대로 보존됩니다.</p></section>'}
    };
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TheBox Topic</title><style>${css}</style></head><body><header class="topbar"><div class="brand"><span class="brand-mark">T</span><span><strong>TheBox Topic</strong><small>One Topic. Better Conversation.</small></span></div></header><main id="main">${Object.values(normalized).map(renderTopic).join("")}</main></body></html>`;
  }
  function download(name,content,type){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([content],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}

  function gistCredentialsFromForm(){
    const enteredToken=$("#gist-token")?.value.trim()||"",enteredId=$("#gist-id")?.value.trim()||"",gistToken=enteredToken||settings.gistToken||"",gistId=enteredId||settings.gistId||"";
    if(enteredToken||enteredId){settings={...settings,gistToken,gistId};saveSettings()}
    return{gistToken,gistId};
  }
  async function gistPush(){
    const {gistToken,gistId}=gistCredentialsFromForm();
    if(!gistToken){notify("Gist 토큰을 입력하세요.",true);return}
    try{
      const files={[monthFile()]:{content:JSON.stringify({schema:"thebox-talkflow-v1",topics:Object.fromEntries(Object.entries(topics).filter(([d])=>d.startsWith(monthPrefix()))),articleHistory:loadRecord(KEYS.articleHistory),pageOneHistory:loadRecord(KEYS.pageOneHistory)},null,2)},[monthFile("viewer")]:{content:viewerHtml(approvedMonth())}};
      const url=gistId?`https://api.github.com/gists/${gistId}`:"https://api.github.com/gists",response=await timedFetch(url,{method:gistId?"PATCH":"POST",headers:{Authorization:`Bearer ${gistToken}`,"Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"},body:JSON.stringify({description:`TheBox Topic ${monthPrefix()}`,public:false,files})});
      const payload=await response.json();if(!response.ok)throw new Error(payload.message||`HTTP ${response.status}`);settings.gistId=payload.id;settings.lastShareUrl=`https://gist.githack.com/${payload.owner?.login||"anonymous"}/${payload.id}/raw/${monthFile("viewer")}`;saveSettings();navigator.clipboard?.writeText(settings.lastShareUrl).catch(()=>{});notify("TheBox Topic 전용 Gist 저장 및 공개 링크 복사를 완료했습니다.");
    }catch(error){notify(`Gist 저장 실패: ${error.message}`,true)}
  }
  async function parseGistTopicFile(id,gistToken){
    const response=await timedFetch("/api/talkflow/login/",{method:"POST",headers:{"Content-Type":"application/json","x-talkflow-request":"app"},body:JSON.stringify({operation:"gist_file",gistId:id,filename:monthFile(),token:gistToken})}),payload=await response.json().catch(()=>({}));
    if(!response.ok){const error=new Error(payload?.error?.message||`HTTP ${response.status}`);error.type=String(payload?.error?.type||"");throw error}
    const parsed=JSON.parse(String(payload.content||""));
    if(!parsed||typeof parsed!=="object"||Array.isArray(parsed)||!parsed.topics||typeof parsed.topics!=="object"||Array.isArray(parsed.topics))throw new Error("토픽 데이터 형식이 올바르지 않습니다.");
    return parsed;
  }
  function showGistPullHelp(message){const el=$("#gist-pull-help");if(!el)return;el.querySelector("span").textContent=message;el.hidden=!message}
  // Topics are kept in the server backup; the Gist file exists only for months someone pressed "Gist 저장".
  async function gistPullFallback(error){
    const reason=`Gist 불러오기 실패: ${error.message}`;
    if(!aiServerState.authenticated){showGistPullHelp(`${reason} 토픽은 서버에도 백업되어 있습니다. 'AI 연결' 탭에서 관리자 로그인을 하면 서버 백업에서 자동으로 불러옵니다.`);notify(reason,true);return}
    if(error.type!=="gist_file_missing"){showGistPullHelp("");notify(reason,true);return}
    const count=await restoreServerBackup(true);
    if(count===null){showGistPullHelp(`${reason} 서버 백업도 읽지 못했습니다. 잠시 후 다시 눌러 주세요.`);notify(reason,true);return}
    const message=count?`Gist에 이번 달 파일이 없어 서버 백업에서 ${count}개 토픽을 불러왔습니다.`:"Gist에 이번 달 파일이 없습니다. 이 화면의 토픽은 이미 서버 백업과 같습니다.";
    showGistPullHelp(message);notify(message);
  }
  async function gistPull(){
    const {gistToken,gistId:id}=gistCredentialsFromForm();if(!id){notify("Gist ID를 입력하세요.",true);return}if(!gistToken){notify("비공개 Gist를 불러오려면 이 컴퓨터에서 Gist 토큰을 입력하세요.",true);return}
    try{
      const parsed=await parseGistTopicFile(id,gistToken);mergeArticleHistory(parsed.articleHistory);mergePageOneHistory(parsed.pageOneHistory);topics=migrateTopicMap(mergeIncomingTopics(parsed.topics));settings.gistId=id;saveSettings();showGistPullHelp("");saveTopics("TheBox Topic 전용 Gist에서 불러왔습니다.");
    }catch(error){await gistPullFallback(error)}
  }
  function saveSettings(){const persisted={...settings};delete persisted.apiKey;delete persisted.gistToken;localStorage.setItem(KEYS.settings,JSON.stringify(persisted));if(settings.gistToken)sessionStorage.setItem(KEYS.gistToken,settings.gistToken);else sessionStorage.removeItem(KEYS.gistToken)}
  function renderModelControls(){
    const select=$("#anthropic-model"),models=settings.availableModels||[],selected=settings.anthropicModel||"";
    select.innerHTML=models.length?models.map(model=>`<option value="${esc(model.id)}" ${model.id===selected?"selected":""}>${esc(model.displayName)} · ${esc(model.id)}</option>`).join(""):`<option value="">모델 목록을 새로고침하세요</option>`;select.disabled=!models.length;
    const retired=AnthropicModels.isRetired(selected),status=$("#ai-connection-status"),connectionValid=settings.connectionStatus==="success"&&settings.connectionModelId===selected;
    status.textContent=connectionValid?`AI 연결 정상 · ${selectedModelLabel(selected)}`:retired?"사용 종료된 모델":models.some(model=>model.id===selected)?"AI 모델 선택됨":"AI 연결 확인 전";
    const checkedAt=connectionValid?settings.connectionCheckedAt:settings.modelsCheckedAt;$("#model-last-checked").textContent=`확인 시각: ${checkedAt?new Date(checkedAt).toLocaleString("ko-KR"):"없음"}`;
    const notice=$("#model-fallback-notice");if(settings.modelFallback?.to){notice.hidden=false;notice.textContent=`기존 모델${AnthropicModels.isRetired(settings.modelFallback.from)?"(사용 종료됨)":""}을 사용할 수 없어 ${selectedModelLabel(settings.modelFallback.to)}으로 변경했습니다.`}else{notice.hidden=true;notice.textContent=""}
  }
  function showModelDiagnostic(error){const details=$("#model-diagnostics"),safe=safeDiagnostics(error);details.hidden=false;details.querySelector("pre").textContent=JSON.stringify(safe)}
  function showAuthenticationError(error,{loginAttempt=false}={}){
    if(error?.type==="rate_limit_unavailable"){
      $("#ai-connection-status").textContent=loginAttempt?"요청 확인이 잠시 중단됐습니다. 잠시 후 다시 로그인해 주세요.":"요청 확인이 잠시 중단됐습니다. 로그인은 유지됩니다. 잠시 후 다시 시도해 주세요.";
      $("#api-key-guidance").hidden=true;showModelDiagnostic(error);return;
    }
    $("#ai-connection-status").textContent=error?.type==="server_not_configured"?"서버 설정 필요":"로그인 필요";$("#api-key-guidance").hidden=false;showModelDiagnostic(error)
  }
  async function refreshModelsFromSettings(){
    settings={...settings,connectionStatus:"unchecked"};try{await fetchAvailableModels();renderModelControls();$("#ai-connection-status").textContent="사용 가능한 모델을 확인했습니다.";$("#api-key-guidance").hidden=true;$("#model-diagnostics").hidden=true}catch(error){if([401,403,503].includes(error.httpStatus)||["login_required","server_not_configured"].includes(error.type))showAuthenticationError(error);else{$("#ai-connection-status").textContent=`모델 목록 연결 실패${error.httpStatus?` · HTTP ${error.httpStatus}`:""} · ${error.type||"unknown_error"}`;showModelDiagnostic(error)}}
  }
  function startModelsRefresh(){if(modelsRefreshPromise)return;modelsRefreshPromise=refreshModelsFromSettings().finally(()=>{modelsRefreshPromise=null})}
  async function testAiConnection(){
    connectionTestController?.abort();const controller=new AbortController(),button=$("#test-ai-connection"),timeout=setTimeout(()=>controller.abort(),30000);connectionTestController=controller;
    button.disabled=true;button.setAttribute("aria-busy","true");button.textContent="연결 확인 중…";
    settings={...settings,anthropicModel:$("#anthropic-model").value||settings.anthropicModel,connectionStatus:"checking"};
    try{
      const modelId=await preflightModel({signal:controller.signal}),payload=await AiClient.generate({model:modelId,max_tokens:8,messages:[{role:"user",content:"Reply with OK."}]},{signal:controller.signal});
      if(!Array.isArray(payload.content))throw Object.assign(new Error("응답 형식 오류"),{type:"response_format_error",stage:"connection",modelId});
      settings={...settings,connectionStatus:"success",connectionModelId:modelId,connectionCheckedAt:new Date().toISOString()};saveSettings();$("#api-key-guidance").hidden=true;$("#model-diagnostics").hidden=true;renderModelControls();
    }catch(error){if(controller.signal.aborted&&!error.type)error.type="request_aborted";settings={...settings,connectionStatus:"failed"};saveSettings();if([401,403,503].includes(error.httpStatus)||["login_required","server_not_configured"].includes(error.type))showAuthenticationError(error);else{$("#ai-connection-status").textContent=`연결 실패${error.httpStatus?` · HTTP ${error.httpStatus}`:""} · ${error.type||"unknown_error"}`;showModelDiagnostic(error)}
    }finally{clearTimeout(timeout);if(connectionTestController===controller){connectionTestController=null;connectionTestPromise=null}button.disabled=false;button.removeAttribute("aria-busy");button.textContent="연결 테스트"}
  }
  function startConnectionTest(){if(connectionTestPromise)return;connectionTestPromise=testAiConnection()}
  function renderServerControls(){
    const badge=$("#ai-server-badge"),guidance=$("#ai-server-guidance"),login=$("#admin-login-form"),logout=$("#admin-logout");
    try{legacyApiKeyPresent=legacyApiKeyPresent||Boolean(JSON.parse(localStorage.getItem(KEYS.settings)||"{}").apiKey)}catch{}
    badge.textContent=!aiServerState.checked?"확인 중":!aiServerState.configured?"설정 필요":aiServerState.authenticated?"정상":"로그인 필요";
    guidance.textContent=!aiServerState.checked?"서버 연결 상태를 확인하고 있습니다.":!aiServerState.configured?"서버 환경변수를 설정하면 AI 생성을 사용할 수 있습니다.":aiServerState.authenticated?`서버 연결 정상 · ${aiServerState.model}`:"관리자 로그인 후 AI 생성을 사용할 수 있습니다.";
    login.hidden=!aiServerState.checked||!aiServerState.configured||aiServerState.authenticated;logout.hidden=!aiServerState.authenticated;
    $("#legacy-key-migration").hidden=!legacyApiKeyPresent;$("#refresh-models").disabled=!aiReady();$("#test-ai-connection").disabled=!aiReady();
  }
  async function resetPublishedTopicsOnce(){
    if(localStorage.getItem(KEYS.publishedReset)===TopicV4.TEMPLATE_VERSION||!aiServerState.authenticated)return;
    try{
      const response=await timedFetch("/api/talkflow/published-topics",{method:"DELETE",credentials:"same-origin",headers:{"content-type":"application/json","x-talkflow-request":"app"},body:JSON.stringify({legacy:true,confirm:"DELETE_LEGACY_PUBLISHED_TOPICS"})});
      if(!response.ok)return;
      localStorage.setItem(KEYS.publishedReset,TopicV4.TEMPLATE_VERSION);
      notify("이전 버전의 멤버 공개 토픽을 정리했습니다. v4.3 토픽은 그대로 유지됩니다.");
    }catch{}
  }
  async function loadPublishedPrintTopic(date){
    const response=await timedFetch(`/api/talkflow/board-topic?date=${encodeURIComponent(date)}`,{credentials:"same-origin"});
    const payload=await response.json().catch(()=>null);
    if(!response.ok)throw new Error(payload?.error?.message||"발행된 토픽을 불러오지 못했습니다.");
    const topic=payload?.topic;
    if(!topic||topic.topicVersion!=="topic-v4.3"||topic.date!==date||!topic.page1||!topic.page2)throw new Error("발행된 토픽 형식이 올바르지 않습니다.");
    topics={...topics,[date]:TopicV4.migrateLegacyRmTopic(topic)};
  }
  async function loadManagerTopicViews(){
    const month=monthPrefix();
    if(!aiServerState.authenticated||topicViewsMonth===month)return;
    topicViewsMonth=month;topicViewsByDate={};
    try{
      const response=await timedFetch(`/api/talkflow/published-topics?month=${encodeURIComponent(month)}`,{credentials:"same-origin"});
      const payload=await response.json().catch(()=>({}));
      if(!response.ok||month!==monthPrefix())return;
      topicViewsByDate=payload.views&&typeof payload.views==="object"?payload.views:{};
      render();
    }catch{}
  }
  async function refreshServerStatus(){try{aiServerState={checked:true,...await AiClient.status()}}catch{aiServerState={checked:true,configured:false,authenticated:false,model:"Claude Sonnet 4.6"}}await resetPublishedTopicsOnce();await restoreServerBackup();await syncApprovedTopicsForCurrentMonth();await loadManagerTopicViews();renderServerControls();render()}

  document.querySelectorAll(".tab[data-view]").forEach(button=>button.onclick=()=>{if(!confirmDirty())return;navigateTo({section:"topics",view:"tasks",month:monthValue()})});
  $("#prev-month").onclick=()=>{cursor=new Date(cursor.getFullYear(),cursor.getMonth()-1,1,12);render()};
  $("#next-month").onclick=()=>{cursor=new Date(cursor.getFullYear(),cursor.getMonth()+1,1,12);render()};
  $("#month-label").onclick=()=>{cursor=new Date();render()};
  $("#new-topic").onclick=()=>{const date=prompt("새 토픽 날짜 (YYYY-MM-DD)",`${monthPrefix()}-01`);if(date&&/^\d{4}-\d{2}-\d{2}$/.test(date)){activeDate=date;createTopic(date)}};
  function openSettingsDialog(push=true){
    if(push){navigateTo({section:"settings",panel:settingsPanel});return}
    renderServerControls();$("#admin-password").value="";$("#gist-token").value="";$("#gist-token").placeholder=settings.gistToken?"이 탭에서만 Gist token이 유지됩니다.":"gist 권한 토큰";$("#gist-id").value="";$("#gist-id").placeholder=settings.gistId?"Gist ID가 저장되어 있습니다.":"gist 파일 ID";$("#print-backgrounds").checked=settings.printBackgrounds!==false;
    const weekdays=settings.operatingWeekdays||[1,4];
    document.querySelectorAll("[name='operating-day']").forEach(input=>input.checked=weekdays.includes(Number(input.value)));
    $("#excluded-dates").value=(settings.excludedDates||[]).join(", ");
    $("#additional-dates").value=(settings.additionalDates||[]).join(", ");
    $("#exclude-public-holidays").checked=Boolean(settings.excludePublicHolidays);renderModelControls();renderServerControls();
    document.querySelectorAll("[data-settings-section]").forEach(item=>item.classList.toggle("is-active",item.dataset.settingsSection===settingsPanel));document.querySelectorAll("[data-settings-panel]").forEach(panel=>panel.hidden=panel.dataset.settingsPanel!==settingsPanel);
    if(!$("#settings-dialog").open)$("#settings-dialog").showModal()
  }
  $("#settings-button").onclick=()=>openSettingsDialog(true);
  $("#settings-form").addEventListener("submit",event=>{
    if(event.submitter?.value==="cancel")return;
    const operatingWeekdays=[...document.querySelectorAll("[name='operating-day']:checked")].map(input=>Number(input.value));
    if(!operatingWeekdays.length){event.preventDefault();notify("운영 요일을 하나 이상 선택해 주세요.",true);return}
    const parseDates=id=>$(id).value.split(",").map(value=>value.trim()).filter(value=>/^\d{4}-\d{2}-\d{2}$/.test(value));
    const excludedDates=parseDates("#excluded-dates"),additionalDates=parseDates("#additional-dates"),excludePublicHolidays=$("#exclude-public-holidays").checked;
    settings={...settings,anthropicModel:$("#anthropic-model").value||settings.anthropicModel||AnthropicModels.DEFAULT_MODEL,gistToken:$("#gist-token").value.trim()||settings.gistToken||"",gistId:$("#gist-id").value.trim()||settings.gistId||"",operatingWeekdays,excludedDates,additionalDates,excludePublicHolidays,printBackgrounds:$("#print-backgrounds").checked,lastSchedule:{operatingWeekdays,excludedDates,additionalDates,excludePublicHolidays}};
    saveSettings();notify("TheBox Topic 설정을 저장했습니다.");render()
  });
  $("#admin-login").onclick=async()=>{const password=$("#admin-password").value,button=$("#admin-login");if(!password)return;button.disabled=true;try{await AiClient.login(password);$("#admin-password").value="";await refreshServerStatus();notify("관리자 로그인이 완료됐습니다.")}catch(error){showAuthenticationError(error,{loginAttempt:true})}finally{button.disabled=false}};
  window.addEventListener("talkflow:session-expired",handleSessionExpired);
  $("#admin-logout").onclick=async()=>{try{await AiClient.logout()}finally{settings={...settings,gistToken:"",connectionStatus:"unchecked"};saveSettings();await refreshServerStatus()}};
  $("#remove-legacy-api-key").onclick=()=>{try{const value=JSON.parse(localStorage.getItem(KEYS.settings)||"{}");delete value.apiKey;localStorage.setItem(KEYS.settings,JSON.stringify(value));legacyApiKeyPresent=false;renderServerControls();notify("이전 브라우저 API 키를 삭제했습니다.")}catch{notify("이전 API 키를 삭제하지 못했습니다.",true)}};
  $("#refresh-models").onclick=startModelsRefresh;$("#test-ai-connection").onclick=startConnectionTest;$("#anthropic-model").onchange=event=>{settings={...settings,anthropicModel:event.target.value,modelFallback:null,connectionStatus:"unchecked"};saveSettings();renderModelControls()};
  document.querySelectorAll("[data-settings-section]").forEach(button=>button.onclick=()=>{settingsPanel=button.dataset.settingsSection;navigateTo({section:"settings",panel:settingsPanel})});
  $("#copy-schedule").onclick=()=>{
    const previous=settings.lastSchedule;
    if(!previous){notify("복사할 이전 운영 설정이 없습니다.",true);return}
    document.querySelectorAll("[name='operating-day']").forEach(input=>input.checked=previous.operatingWeekdays.includes(Number(input.value)));
    $("#excluded-dates").value=previous.excludedDates.join(", ");$("#additional-dates").value=previous.additionalDates.join(", ");$("#exclude-public-holidays").checked=previous.excludePublicHolidays;
    notify("이전 운영일 설정을 불러왔습니다.")
  };
  $("#show-guided-topic").onclick=()=>setTopicCreateMode(true);$("#use-auto-topic").onclick=()=>setTopicCreateMode(false);$("#custom-keyword").oninput=()=>{if($("#custom-keyword").value.trim()){$("#custom-keyword-error").hidden=true;$("#custom-keyword").removeAttribute("aria-invalid")}};
  $("#custom-topic-form").addEventListener("submit",async event=>{
    if(event.submitter?.value==="cancel")return;
    event.preventDefault();
    const date=$("#custom-date").value,generationMode=event.submitter?.value==="guided"?"guided":"auto",topicHint=$("#custom-keyword").value.trim(),source=$("#custom-source").value.trim(),conversationDirection=$("#custom-mood").value,page1Category=categoryPreference($("#custom-page1-category").value),articleCategory=articleCategoryPreference($("#custom-article-category").value);
    if(!date){notify("날짜를 확인해 주세요.",true);return}
    if(generationMode==="guided"&&!topicHint){const error=$("#custom-keyword-error"),input=$("#custom-keyword");error.hidden=false;input.setAttribute("aria-invalid","true");input.focus();return}
    if(hasCategoryConflict(page1Category,articleCategory)){notify("1부와 2부는 서로 다른 카테고리를 선택해 주세요.",true);return}
    if(topics[date]){notify("선택한 날짜에 토픽이 있습니다.",true);return}
    const submitter=event.submitter;submitter.disabled=true;try{
      // A pasted Article address is resolved first, so a wrong address fails here and the dialog stays open.
      const articleSource=await pinnedArticleFromInput($("#custom-article-url"));if(articleSource===false)return;
      if(articleSource&&hasCategoryConflict(page1Category,articleSource.category)){notify("지정한 기사와 1부 카테고리가 같습니다. 1부 카테고리를 바꿔 주세요.",true);return}
      await generateAndStore({date,generationMode,topicHint:generationMode==="guided"?topicHint:"",conversationDirection,source,page1Category,articleCategory:articleSource?"auto":articleCategory,articleSource:articleSource||null,avoid:$("#custom-avoid").value.trim()});$("#custom-topic-dialog").close()}finally{submitter.disabled=false}
  });
  $("#recover-topic-draft").onclick=recoverTopicDraft;
  $("#download-topic-draft").onclick=()=>{
    const draft=readDraft($("#topic-draft-choice").value);
    if(draft)download("talkflow-draft-"+draft.activeDate+".json",JSON.stringify(draft.topic,null,2),"application/json");
    else renderDraftRecovery();
  };
  window.addEventListener("storage",event=>{if(!event.key||event.key===KEYS.drafts||event.key.startsWith(draftPrefix))renderDraftRecovery()});
  $("#gist-push").onclick=gistPush;$("#gist-pull").onclick=gistPull;$("#settings-export").onclick=()=>handleAction("export");$("#settings-import").onclick=()=>$("#json-import").click();
  $("#json-import").onchange=event=>{const file=event.target.files?.[0];if(file)importJson(file);event.target.value=""};
  window.addEventListener("beforeunload",event=>{if(dirty){event.preventDefault();event.returnValue=""}});
  window.addEventListener("error",event=>notify(`오류: ${event.message}`,true));
  $("#settings-dialog").addEventListener("close",()=>{if(isRestoringRoute||parseRouteFromUrl().section!=="settings")return;if(history.state?.talkflow&&historyIndex>0)history.back();else navigateTo({section:"topics",view:"tasks",month:monthValue()},"replace")});
  document.addEventListener("keydown",event=>{if(!drawerDate)return;if(event.key==="Escape"){closeDateDrawer();return}if(event.key==="Tab"){const drawer=document.querySelector(".date-drawer"),focusable=[...drawer.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')];if(!focusable.length)return;const first=focusable[0],last=focusable.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}}});
  window.addEventListener("popstate",event=>{if(dirty&&!confirmDirty()){history.go(1);return}historyIndex=Number(event.state?.index||0);applyRoute(parseRouteFromUrl())});
  const initialRoute=parseRouteFromUrl();historyIndex=Number(history.state?.index||0);history.replaceState({...history.state,talkflow:true,index:historyIndex,route:initialRoute,scrollY:history.state?.scrollY||0,ui:history.state?.ui||{filter:prepareFilter,zoom:previewZoom}},"",routeUrl(initialRoute));
  if(initialRoute.section==="print"&&initialRoute.published){publishedPrint={active:true,loading:true,error:"",copies:initialRoute.copies};applyRoute(initialRoute);loadPublishedPrintTopic(initialRoute.date).then(()=>{publishedPrint.loading=false;applyRoute(initialRoute)}).catch(error=>{publishedPrint.loading=false;publishedPrint.error=error.message||"발행된 토픽을 불러오지 못했습니다.";applyRoute(initialRoute)});}else{applyRoute(initialRoute);refreshServerStatus();}
  window.TalkFlow={KEYS,STANDARD,validateTopic,validateAll,validatePrint,evaluateRenderedPrint,getTopics:()=>clone(topics),approvedMonth,monthFile,viewerHtml,lifecycle:topic=>clone(lifecycleState(topic)),conversation:window.TalkFlowConversation,sessions:window.TalkFlowSessions,generation:TopicV4,legacyGeneration:Generation,generateForTest:request=>generateV2Topic(request),articleSourceForTest:request=>ensureArticleSource(request),renderForTest:topic=>renderHandout(topic,false),canPreviewTopic,getVersions:()=>loadRecord(KEYS.versions),getFeedback:()=>loadRecord(KEYS.feedback)};
})();
