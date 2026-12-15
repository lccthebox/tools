import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require("playwright"); } catch { playwright = require(join(process.env.USERPROFILE || "", ".cache", "codex-runtimes", "codex-primary-runtime", "dependencies", "node", "node_modules", "playwright", "index.js")); }

const root = fileURLToPath(new URL(".", import.meta.url));
const mime = { ".css": "text/css", ".html": "text/html", ".js": "text/javascript", ".json": "application/json" };
const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname.replace(/^\/talkflow\//, "/");
    const path = normalize(join(root, pathname === "/" ? "index.html" : pathname.slice(1)));
    if (!path.startsWith(normalize(root))) throw new Error("invalid path");
    response.setHeader("content-type", mime[extname(path)] || "application/octet-stream");
    response.end(await readFile(path));
  } catch {
    response.statusCode = 404;
    response.end("Not found");
  }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));

const fixture = JSON.parse(await readFile(join(root, "fixtures", "member-topic.json"), "utf8"));
const source = {
  publisher: "BBC News · Technology",
  category: "TECH & DIGITAL",
  title: "Libraries test a simpler digital borrowing service",
  titleKey: "libraries test simpler digital borrowing service",
  subjectKey: "libraries digital borrowing service readers routines",
  url: "https://www.bbc.co.uk/news/technology-library-service",
  excerpt: "Libraries are testing a digital borrowing service designed to make everyday reading easier.",
  popularityScore: 20,
  publishedAt: "2026-09-29T08:00:00.000Z"
};
const alternateSource = {
  ...source,
  publisher: "The Guardian · Culture",
  category: "CULTURE",
  title: "Neighbourhood cinemas make room for local film clubs",
  titleKey: "neighbourhood cinemas local film clubs",
  subjectKey: "neighbourhood cinemas local film clubs shared screenings",
  url: "https://www.theguardian.com/culture/neighbourhood-film-clubs",
  excerpt: "Local cinemas are offering regular screenings and discussion groups for nearby residents."
};
const repairSource = {
  ...source,
  publisher: "BBC News · Health",
  category: "LIFE",
  title: "Community gardens help neighbours share a weekly routine",
  titleKey: "community gardens neighbours weekly routine",
  subjectKey: "community gardens neighbours weekly routine shared outdoor activity",
  url: "https://www.bbc.co.uk/news/community-gardens-routine",
  excerpt: "Community gardens are giving neighbours a simple way to spend time outdoors together."
};
const deletedSource = {
  ...source,
  title: "A deleted Article must remain unavailable this month",
  titleKey: "deleted article must remain unavailable this month",
  subjectKey: "deleted article source monthly exclusion",
  url: "https://www.bbc.co.uk/news/deleted-article-source"
};
const plan = {
  titleEn: fixture.page1.title.en,
  titleKo: fixture.page1.title.ko,
  star: "Namjoon",
  category: fixture.page1.category,
  page1Template: "A",
  page1Premise: "A completely different temporary plan that must not replace the retained first page.",
  articleTitle: source.title,
  articleCategory: source.category,
  page2Premise: "A practical discussion about how digital library borrowing can fit into ordinary routines."
};
const content = {
  pointSituationKo: fixture.page1.point.situation,
  pointTalkKo: fixture.page1.point.talk,
  storyEn: fixture.page1.story.en,
  storyKo: fixture.page1.story.ko,
  keyWords: fixture.page1.keyWords,
  quickVoteQuestion: fixture.page1.quickVote.question,
  quickVoteOptions: fixture.page1.quickVote.options,
  easyTalk: fixture.page1.easyTalk,
  realTalk: fixture.page1.realTalk,
  todayEnglish: fixture.page1.todayEnglish,
  randomQuestions: ["One", "Two", "Three", "Four", "Five", "Six"],
  balanceGame: Array.from({ length: 6 }, (_, index) => ({ left: `Left ${index + 1}`, right: `Right ${index + 1}`, ko: `선택 ${index + 1}` })),
  articleBody: "Digital borrowing can make it easier for readers to find a book without travelling far. Some libraries hope a simpler service will help busy adults return to regular reading. Others worry that a digital-first system could leave out people who prefer personal help. Supporters say staff can spend more time recommending books when routine tasks are easier. The question is how libraries can add convenience while keeping a welcoming local space.",
  articleKeyWords: [{ en: "borrowing", ko: "대출" }, { en: "routine", ko: "일상" }, { en: "convenience", ko: "편의" }, { en: "recommend", ko: "추천하다" }, { en: "local", ko: "지역의" }],
  stanceQuestion: "Should libraries make digital borrowing their main service?",
  stanceOptions: ["Yes, convenience comes first", "Use both services equally", "No, keep in-person service first"],
  discussion: ["What makes a library useful in your routine?", "Who could benefit most from digital borrowing?", "What might people miss without staff help?", "How should a public service balance speed and access?", "What would make you visit a library more often?"],
  quizQuestion: "What is one concern about a digital-first service?",
  quizOptions: ["Some people may prefer personal help", "Books would disappear", "Readers would stop borrowing"],
  quizAnswer: 0
};
content.articleBody += " A balanced service can keep both options open for different readers.";
const overlappingContent = {
  ...content,
  articleBody: "Digital borrowing can help readers find books without travelling far. Libraries want a simpler service for busy adults. Some people still prefer personal help from staff. The question is how to keep both choices available.",
  keyWords: [
    { en: "digital borrowing", ko: "디지털 대출" },
    { en: "library service", ko: "도서관 서비스" },
    { en: "reader routines", ko: "독서 습관" },
    { en: "local library", ko: "지역 도서관" }
  ]
};
const shortArticleContent = {
  ...content,
  articleBody: content.articleBody.split(/(?<=[.!?])\s+/).slice(0, 4).join(" ")
};
const topic = {
  ...fixture,
  id: "article-regeneration-qa",
  page1: fixture.page1,
  topicPlan: fixture.topicPlan,
  generationRequest: { date: fixture.date, generationMode: "auto", topicHint: "", conversationDirection: "auto", source: "", articleSource: fixture.page2.source, avoid: "", repairSection: "", page1Template: "A" },
  generatedConversation: true,
  generationEngine: "v4-topic-v43",
  quality: { status: "review", score: 100, issues: [] },
  operatorStatus: { generationStatus: "complete", reviewStatus: "review", printStatus: "unchecked", used: false },
  hidden: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString()
};
const browser = await playwright.chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
let sourceRequests = 0;
let generationRequests = 0;
let reviewRequests = 0;
let checkRequests = 0;
const reviewScores = [];
let resolveNextSourceRequest = null;
let nextInvalidContentMode = "";
const contentRepairIssues = [];
const contentRepairDrafts = [];
const contentPlanPremises = [];
const generationTokenBudgets = [];
const contentRules = [];
const waitForSourceRequest = () => new Promise(resolve => { resolveNextSourceRequest = resolve; });
try {
  await page.route("**/api/talkflow/status/**", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ configured: true, authenticated: true, model: "claude-sonnet-4-6" }) }));
  await page.route("**/api/talkflow/models/**", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: [{ id: "claude-sonnet-4-6", display_name: "Claude Sonnet 4.6" }] }) }));
  // 12/15: the operator pastes an Article address. It is looked up with ?url= and must skip the automatic pick.
  const pinnedSource = { ...alternateSource, url: "https://www.theguardian.com/lifeandstyle/2026/dec/14/charge-guests-for-a-meal", title: "Would you charge guests for a meal?", titleKey: "would charge guests meal", subjectKey: "charge guests meal hosting friends split costs", category: "CONSUMER & ECONOMY", publisher: "BBC News · Business" };
  const pinnedLookups = [];
  let automaticPicks = 0;
  let pinnedFailure = null;
  await page.route("**/api/talkflow/article-source/**", route => {
    const url = new URL(route.request().url());
    if (!url.searchParams.has("url")) { automaticPicks += 1; return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ article: source }) }); }
    pinnedLookups.push(url.searchParams.get("url"));
    assert.equal(url.searchParams.getAll("exclude").length, 0, "a pinned Article lookup must not send repeat-exclusion lists");
    if (pinnedFailure) return route.fulfill({ status: pinnedFailure.status, contentType: "application/json", body: JSON.stringify({ error: { type: pinnedFailure.type, message: pinnedFailure.message } }) });
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ article: pinnedSource }) });
  });
  await page.route("**/api/talkflow/messages/**", async route => {
    const body = route.request().postDataJSON();
    // Self-review (2026-11-12): the reviewer passes this draft, so no rewrite follows.
    if (body.tools?.[0]?.name === "submit_topic_v43_review_check") { checkRequests += 1; const items = JSON.parse(body.messages[0].content).items; await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ checks: items.map(item => ({ id: item.id, reason: "real", real: true })) }) }] }) }); return; }
    if (body.tools?.[0]?.name === "submit_topic_v43_review") { reviewRequests += 1; const majors = reviewScores.length ? reviewScores.shift() : 0; if (majors === "fail") { await route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: { type: "network_error", message: "down" } }) }); return; } const draft = JSON.parse(body.messages[0].content).draft, issues = Array.from({ length: majors }, () => ({ location: "page1.story", quote: draft.page1.story.en.slice(0, 30), message: `Make the limit realistic (${majors}).`, severity: "major" })); if (majors) issues.push({ location: "page1.title", quote: draft.page1.title.en, message: "Only a preference.", severity: "polish" }); await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ issues }) }] }) }); return; }
    generationRequests += 1;
    const tool = body.tools?.[0]?.name;
    const repair = JSON.parse(body.messages?.[0]?.content || "{}").repair;
    const approvedPlan = JSON.parse(body.messages?.[0]?.content || "{}").approvedPlan;
    const prompt = JSON.parse(body.messages?.[0]?.content || "{}");
    generationTokenBudgets.push(body.max_tokens);
    if (tool === "submit_topic_v43_content") { contentPlanPremises.push(approvedPlan?.page1Premise); contentRules.push(prompt.rules || []); }
    if (tool === "submit_topic_v43_content" && repair?.issues?.length) { contentRepairIssues.push(repair.issues); contentRepairDrafts.push(repair.previousDraft || null); }
    const invalidContentMode = tool === "submit_topic_v43_content" ? nextInvalidContentMode : "";
    if (invalidContentMode) nextInvalidContentMode = "";
    const input = tool === "submit_topic_v43_plan" ? plan : invalidContentMode === "separation" ? overlappingContent : invalidContentMode === "short" ? shortArticleContent : content;
    // A real model writes Page 1 with the approved star, so the fixture story follows the plan star too.
    const star = approvedPlan?.star || fixture.page1.story.star;
    const answer = tool === "submit_topic_v43_content" ? JSON.parse(JSON.stringify(input).replaceAll(fixture.page1.story.star, star).replace(/\bYuna\b(?! Kim)/g, star)) : input;
    // It also ties the Quick Vote to the approved Page 1 title, as the title-fit rule asks.
    if (tool === "submit_topic_v43_content" && approvedPlan?.titleEn) answer.quickVoteQuestion = `What would you do in "${approvedPlan.titleEn}"?`;
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "tool_use", name: tool, input: answer }] }) });
  });
  // The pinned Article shares three subject words with an Article already used this month, which the automatic pick would reject as "similar".
  const similarUsed = { ...deletedSource, title: "Screen time boundary for guests?", titleKey: "screen time boundary guests", subjectKey: "screen time boundary guests hosting friends", url: "https://www.bbc.co.uk/news/screen-time-guests" };
  await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: "networkidle" });
  assert.equal(await page.locator("#custom-article-url").count(), 1, "the topic-create dialog must offer an Article address field");
  await page.evaluate(value => {
    localStorage.setItem("tb_talkflow_v1", JSON.stringify({ [value.topic.date]: value.topic }));
    localStorage.setItem("tb_talkflow_article_history_v1", JSON.stringify({ [value.month]: [value.similarUsed] }));
  }, { topic, month: topic.date.slice(0, 7), similarUsed });
  const reviewUrl = `http://127.0.0.1:${server.address().port}/?section=topics&view=month&month=${topic.date.slice(0, 7)}&date=${topic.date}&tab=review`;
  await page.goto(reviewUrl, { waitUntil: "networkidle" });
  await page.locator(`.drawer-tabs [data-open="${topic.date}:admin"]`).click();
  const button = page.getByRole("button", { name: "Article 다시 생성" });
  await button.waitFor({ state: "visible" });
  const field = page.locator("#pinned-article-url");
  await field.waitFor({ state: "visible" });

  // 1. A wrong address stops before any generation and leaves the topic untouched.
  pinnedFailure = { status: 404, type: "rss_pinned_not_found", message: "이 주소의 기사를 기사 목록에서 찾지 못했습니다." };
  await field.fill("https://www.theguardian.com/not-in-the-feeds");
  await button.click();
  await page.getByText("기사 지정 실패:", { exact: false }).waitFor({ state: "visible" });
  assert.equal(generationRequests, 0, "an Article address that is not in the RSS pool must not spend a generation request");
  assert.equal(automaticPicks, 0, "a failed pinned lookup must not fall back to an automatic Article");
  assert.equal((await page.evaluate(date => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date], topic.date)).page2.source.url, fixture.page2.source.url, "a failed pinned lookup must keep the current Article");

  // 2. A valid address replaces the Article, keeps Page 1 and skips the repeat checks.
  pinnedFailure = null;
  await page.locator("#pinned-article-url").fill(pinnedSource.url);
  await button.click();
  await page.waitForFunction(expected => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[expected.date]?.page2?.source?.url === expected.url, { date: topic.date, url: pinnedSource.url });
  const saved = await page.evaluate(date => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date], topic.date);
  assert.equal(automaticPicks, 0, "a pinned Article must not ask the server for an automatic pick");
  assert.deepEqual(pinnedLookups, ["https://www.theguardian.com/not-in-the-feeds", pinnedSource.url], "each click looks the pasted address up once");
  assert.equal(saved.page1.title.en, fixture.page1.title.en, "a pinned Article replacement must preserve Page 1");
  assert.equal(saved.page2.source.title, pinnedSource.title, "the pinned Article is used even though an Article with three shared subject words was used this month");
  assert.equal(saved.reviewCard.sourceLink, pinnedSource.url, "the manager review card must link the pinned Article");
  const history = await page.evaluate(month => JSON.parse(localStorage.getItem("tb_talkflow_article_history_v1") || "{}")[month] || [], topic.date.slice(0, 7));
  assert.ok(history.some(item => item.url === pinnedSource.url), "the pinned Article is remembered so a later automatic pick does not repeat it");
  assert.ok(history.some(item => item.url === fixture.page2.source.url), "the replaced Article stays remembered");

  // 12/15: 1/30 was made with "DINING & LIFESTYLE" chosen, and a pinned CONSUMER & ECONOMY Article was refused as "overlapping".
  await page.evaluate(({ date, category }) => { const all = JSON.parse(localStorage.getItem("tb_talkflow_v1")), item = all[date]; item.generationRequest.articleCategory = category; item.page2.source = { ...item.page2.source, url: "https://www.bbc.co.uk/news/before-pin" }; localStorage.setItem("tb_talkflow_v1", JSON.stringify(all)); }, { date: topic.date, category: "DINING & LIFESTYLE" });
  await page.goto(reviewUrl, { waitUntil: "networkidle" });
  await page.locator(`.drawer-tabs [data-open="${topic.date}:admin"]`).click();
  await page.locator("#pinned-article-url").fill(pinnedSource.url);
  await page.getByRole("button", { name: "Article 다시 생성" }).click();
  await page.waitForFunction(expected => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[expected.date]?.page2?.source?.url === expected.url, { date: topic.date, url: pinnedSource.url }, { timeout: 10000 });
  assert.equal((await page.evaluate(date => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date], topic.date)).page2.category, pinnedSource.category, "a pinned Article brings its own category");
  assert.equal(automaticPicks, 0, "the category change must not trigger an automatic pick");

  // 3. An empty field keeps the automatic pick.
  await page.locator("#pinned-article-url").fill("");
  await page.getByRole("button", { name: "Article 다시 생성" }).click();
  await page.waitForFunction(expected => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[expected.date]?.page2?.source?.url === expected.url, { date: topic.date, url: source.url });
  assert.equal(automaticPicks, 1, "an empty address field must keep the automatic Article pick");

  // 4. The create dialog passes the pinned Article into a new topic.
  await page.keyboard.press("Escape");
  await page.goto(`http://127.0.0.1:${server.address().port}/?section=topics&view=month&month=${topic.date.slice(0, 7)}`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "토픽 만들기", exact: true }).first().click();
  await page.locator("#topic-create-options > summary").click();
  const lookupsBefore = pinnedLookups.length, picksBefore = automaticPicks;
  pinnedFailure = { status: 422, type: "rss_pinned_unsuitable", message: "이 기사는 수업에 맞지 않는 주제어가 있어 쓸 수 없습니다." };
  await page.locator("#custom-article-url").fill(pinnedSource.url);
  await page.getByRole("button", { name: "자동으로 만들기" }).click();
  await page.getByText("기사 지정 실패:", { exact: false }).last().waitFor({ state: "visible" });
  assert.equal(await page.locator("#custom-topic-dialog").evaluate(dialog => dialog.open), true, "the dialog stays open when the pinned Article cannot be used");
  pinnedFailure = null;
  await page.getByRole("button", { name: "자동으로 만들기" }).click();
  await page.waitForFunction(expected => Object.values(JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")).some(item => item.date !== expected.date && (item.generationRequest?.articleSource?.url === expected.url || item.page2?.source?.url === expected.url)), { date: topic.date, url: pinnedSource.url });
  assert.equal(pinnedLookups.length - lookupsBefore, 2, "the dialog looks the pasted address up once per submit");
  assert.equal(automaticPicks, picksBefore, "a new topic with a pinned Article must not request an automatic pick");
  console.log("PASS pinned-article-browser-qa: a pasted Article address replaces the Article and seeds a new topic without the repeat checks; a wrong address stops before generation");
} finally {
  await browser.close();
  server.close();
}
