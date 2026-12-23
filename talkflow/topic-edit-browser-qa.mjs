// Editing a generated v4.3 topic (2026-11-12): the manager fixes only some parts instead of regenerating whole pages.
// (1) Direct edits are saved, and an approved topic goes back to review. (2) An edit request sends the current topic,
// including direct edits, as the previous draft with the request as the only issue; the result keeps the title,
// source and untouched edits, and is re-scored.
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
  } catch { response.statusCode = 404; response.end("Not found"); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));

const fixture = JSON.parse(await readFile(join(root, "fixtures", "member-topic.json"), "utf8"));
const topic = {
  ...fixture,
  id: "topic-edit-qa",
  generationRequest: { date: fixture.date, generationMode: "auto", topicHint: "", conversationDirection: "auto", source: "", articleSource: fixture.page2.source, avoid: "", repairSection: "", page1Template: "A" },
  generatedConversation: true,
  generationEngine: "v4-topic-v43",
  quality: { status: "approved", score: 100, issues: [] },
  operatorStatus: { generationStatus: "complete", reviewStatus: "approved", printStatus: "checked", used: false },
  hidden: false,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString()
};
const directEdit = "What is one thing you always pack for a day out?";
// 11/12: the manager could not fit a full prompt (3 rows, 1000 characters); a long request must reach the model whole.
const requestText = `Make REAL TALK 2 ask about a real experience. ${"Keep the tone light and casual for adults of all ages. ".repeat(60)}End of request.`;
const aiRewrite = "Tell us about a time a small change of plan made your day better.";
// The model always returns a Page 1 title; the screen takes it only when the editor asked for a title change (12/21).
const proposedTitle = { en: "A Cosy Get-Together", ko: "아늑한 모임" };
// titleMode: "good" = a usable title, "overlap-once" = first a title that repeats the Article, then a usable one when asked again, "overlap" = always the Article's words.
let titleMode = "good";
const retryTitle = { en: "Where Should We Meet?", ko: "어디서 만날까?" };
const titleFor = (draft, prompt) => { const asked = prompt.repair.issues.some(item => item.location === "page1.title"), overlapping = { en: [draft.page2.title, ...draft.page2.keyWords.map(item => item.en)].join(" ").slice(0, 88), ko: "기사와 같은 제목" }; return titleMode === "good" ? proposedTitle : titleMode === "overlap" ? overlapping : asked ? retryTitle : overlapping; };
const contentFrom = (draft, prompt) => ({
  pageOneTitleEn: titleFor(draft, prompt).en, pageOneTitleKo: titleFor(draft, prompt).ko,
  pointSituationKo: draft.page1.point.situation, pointTalkKo: draft.page1.point.talk,
  storyEn: draft.page1.story.en, storyKo: draft.page1.story.ko, keyWords: draft.page1.keyWords,
  quickVoteQuestion: draft.page1.quickVote.question, quickVoteOptions: draft.page1.quickVote.options,
  easyTalk: draft.page1.easyTalk, realTalk: [draft.page1.realTalk[0], aiRewrite, draft.page1.realTalk[2]], todayEnglish: draft.page1.todayEnglish,
  randomQuestions: ["One", "Two", "Three", "Four", "Five", "Six"],
  balanceGame: Array.from({ length: 6 }, (_, index) => ({ left: `Left ${index + 1}`, right: `Right ${index + 1}`, ko: `선택 ${index + 1}` })),
  articleTitleEn: draft.page2.title, articleBody: draft.page2.article, articleKeyWords: draft.page2.keyWords,
  stanceQuestion: draft.page2.stance.question, stanceOptions: draft.page2.stance.options, discussion: draft.page2.discussion,
  quizQuestion: draft.page2.quiz.question, quizOptions: draft.page2.quiz.options, quizAnswer: draft.page2.quiz.answer ?? 0
});

const browser = await playwright.chromium.launch({ headless: true });
const contentRequests = [];
let reviewRequests = 0;
let checkRequests = 0;
try {
  for (const width of [1280, 375]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/api/talkflow/status/**", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ configured: true, authenticated: true, model: "claude-sonnet-4-6" }) }));
    await page.route("**/api/talkflow/models/**", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ data: [{ id: "claude-sonnet-4-6", display_name: "Claude Sonnet 4.6" }] }) }));
    await page.route("**/api/talkflow/messages/**", async route => {
      const body = route.request().postDataJSON(), tool = body.tools?.[0]?.name, prompt = JSON.parse(body.messages?.[0]?.content || "{}");
      if (body.tools?.[0]?.name === "submit_topic_v43_review_check") { checkRequests += 1; const items = JSON.parse(body.messages[0].content).items; await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ checks: items.map(item => ({ id: item.id, reason: "real", real: true })) }) }] }) }); return; }
      if (tool === "submit_topic_v43_review") { reviewRequests += 1; await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ issues: [{ location: "page2.discussion", quote: JSON.parse(body.messages[0].content).draft.page2.discussion[3], message: "Widen question 4.", severity: "minor" }] }) }] }) }); return; }
      contentRequests.push(prompt);
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ stop_reason: "end_turn", content: [{ type: "tool_use", name: tool, input: contentFrom(prompt.repair.previousDraft, prompt) }] }) });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: "networkidle" });
    await page.evaluate(value => localStorage.setItem("tb_talkflow_v1", JSON.stringify({ [value.date]: value })), topic);
    await page.goto(`http://127.0.0.1:${server.address().port}/?section=topics&view=month&month=${topic.date.slice(0, 7)}&date=${topic.date}&tab=review`, { waitUntil: "networkidle" });
    await page.locator(`.drawer-tabs [data-open="${topic.date}:admin"]`).click();
    await page.locator(".v43-editor").waitFor();
    assert.ok(await page.locator(".v43-editor-note").isVisible(), "an approved topic warns that edits need approval again");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `no horizontal scroll at ${width}px`);
    await page.locator(".v43-editor").screenshot({ path: join(root, "artifacts", `topic-edit-${width}.png`) });
    assert.ok(await page.locator("#v43-edit-request").evaluate(element => element.getBoundingClientRect().height >= 200 && element.maxLength >= 3800), "the request box is large and takes a long prompt");
    await page.locator(".v43-direct-edit summary").click();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `the open edit form fits at ${width}px`);
    await page.locator(".v43-direct-edit").screenshot({ path: join(root, "artifacts", `topic-edit-open-${width}.png`) });
    if (width === 375) { assert.deepEqual(errors, []); await page.close(); continue; }

    // (1) Direct edit
    await page.locator('[data-v43-path="page1.realTalk.0"]').fill(directEdit);
    await page.locator("[data-v43-save]").click();
    // The save waits for a cross-tab lock, so it finishes just after the click.
    await page.waitForFunction(([date, text]) => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date]?.page1?.realTalk?.[0] === text, [topic.date, directEdit], { timeout: 5000 }).catch(() => {});
    const saved = await page.evaluate(date => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date], topic.date);
    assert.equal(saved.page1.realTalk[0], directEdit, "a direct edit is saved");
    assert.equal(saved.quality.status, "review", "editing an approved topic sends it back to review");

    // (2) Edit request
    await page.locator("#v43-edit-request").fill(requestText);
    await page.locator("[data-v43-edit-request]").click();
    await page.waitForFunction(({ date, text }) => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date]?.page1?.realTalk?.[1] === text, { date: topic.date, text: aiRewrite }, { timeout: 10000 });
    const request = contentRequests.at(-1);
    assert.ok(request.repair.issues[0].message.includes(requestText), "the request is sent as the only issue");
    assert.equal(request.repair.previousDraft.page1.realTalk[0], directEdit, "the model edits the topic including the direct edit");
    assert.ok(request.rules.some(rule => rule.startsWith("EDIT MODE")), "the model is told to change only what was asked");
    const edited = await page.evaluate(date => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date], topic.date);
    assert.equal(edited.page1.realTalk[0], directEdit, "the direct edit survives the edit request");
    assert.deepEqual(edited.page1.title, topic.page1.title, "the Page 1 title is kept");
    assert.equal(edited.page2.source.url, topic.page2.source.url, "the Article source is kept");
    assert.equal(edited.page1.story.star, topic.page1.story.star, "the star is kept");
    assert.deepEqual([edited.selfReview?.scorePage1, edited.selfReview?.scorePage2], [100, 97], "the edited topic is re-scored");
    // (3) 12/15: re-score after a direct edit, without changing the text.
    const contentBefore = contentRequests.length, textBefore = edited.page1.realTalk.join("|");
    await page.locator("[data-v43-rescore]").click();
    await page.waitForFunction(({ date, count }) => (JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date]?.selfReview?.history || []).length === count, { date: topic.date, count: (edited.selfReview?.history || []).length + 1 }, { timeout: 10000 });
    const rescored = await page.evaluate(date => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date], topic.date);
    assert.equal(contentRequests.length, contentBefore, "re-scoring does not ask for new text");
    assert.equal(rescored.page1.realTalk.join("|"), textBefore, "re-scoring keeps the text");
    assert.deepEqual([rescored.selfReview.scorePage1, rescored.selfReview.scorePage2], [100, 97], "the new score is saved");
    // (4) 12/21: "제목 바꿔줘" left the old title because the edit always put the previous title back.
    await page.locator("#v43-edit-request").fill(`${topic.page1.title.en} 이라는 제목 바꿔줘`);
    await page.locator("[data-v43-edit-request]").click();
    await page.waitForFunction(({ date, title }) => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date]?.page1?.title?.en === title, { date: topic.date, title: proposedTitle.en }, { timeout: 10000 });
    const retitled = await page.evaluate(date => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date], topic.date);
    assert.deepEqual(retitled.page1.title, proposedTitle, "a title request changes the Page 1 title");
    assert.deepEqual(retitled.title, proposedTitle, "the topic title follows the Page 1 title");
    assert.deepEqual([retitled.topicPlan.titleEn, retitled.topicPlan.titleKo], [proposedTitle.en, proposedTitle.ko], "the plan keeps the new title for later edits");
    assert.equal(retitled.proposedPageOneTitle, undefined, "the proposal itself is not stored on the topic");
    assert.equal(retitled.page1.realTalk[0], directEdit, "the rest of the topic is kept");
    assert.ok(contentRequests.at(-1).rules.some(rule => rule.startsWith("PAGE 1 TITLE")), "the model is told when it may change the title");
    assert.equal(contentRequests.at(-1).approvedPlan.titleEn, topic.page1.title.en, "the model is shown the title it is asked to replace");
    assert.ok(await page.getByText(`제목: ${proposedTitle.en}`, { exact: false }).count() > 0, "the notice names the new title");
    // (5) 12/21: a title that fits the story repeated the Article's words, the page-overlap check refused the topic and the whole edit was lost.
    const stored = () => page.evaluate(date => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date], topic.date);
    titleMode = "overlap-once";
    let before = contentRequests.length;
    await page.locator("#v43-edit-request").fill("제목 다시 바꿔줘");
    await page.locator("[data-v43-edit-request]").click();
    await page.waitForFunction(({ date, title }) => JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date]?.page1?.title?.en === title, { date: topic.date, title: retryTitle.en }, { timeout: 15000 });
    assert.equal(contentRequests.length, before + 2, "an overlapping title is asked for once more");
    assert.ok(contentRequests.at(-1).repair.issues.some(item => item.location === "page1.title" && item.message.includes(topic.page2.title.slice(0, 20))), "the second request says why the title was refused");
    assert.equal((await stored()).reviewCard.final.status, "공개 가능", "the saved topic still passes the page-overlap check");
    // (6) Still overlapping after the retry: the rest of the edit is kept with the old title, and the notice says why.
    titleMode = "overlap"; before = contentRequests.length;
    const keptUpdatedAt = (await stored()).updatedAt;
    await page.locator("#v43-edit-request").fill("title 한 번 더 바꿔줘");
    await page.locator("[data-v43-edit-request]").click();
    await page.waitForFunction(({ date, stamp }) => { const value = JSON.parse(localStorage.getItem("tb_talkflow_v1") || "{}")[date]; return value && value.updatedAt !== stamp; }, { date: topic.date, stamp: keptUpdatedAt }, { timeout: 15000 });
    const kept = await stored();
    assert.equal(contentRequests.length, before + 2, "the retry happens only once");
    assert.deepEqual(kept.page1.title, retryTitle, "a title that still overlaps is not saved");
    assert.equal(kept.topicPlan.titleEn, retryTitle.en, "the plan title stays with the saved title");
    assert.equal(kept.reviewCard.final.status, "공개 가능", "the edit is saved in a printable state");
    assert.match(await page.locator("#notice").textContent(), /제목은 그대로입니다.*2부 기사와 소재 단어가 겹쳐/, "the notice says why the title was not changed");
    assert.ok(await page.locator("#notice").evaluate(element => element.classList.contains("show")) && await page.waitForTimeout(4000).then(() => page.locator("#notice").evaluate(element => element.classList.contains("show"))), "a long notice stays long enough to read");
    const versions = await page.evaluate(() => JSON.parse(localStorage.getItem("tb_talkflow_versions_v1") || "{}"));
    assert.ok(versions[topic.id]?.length, "the version before the edit request is kept");
    assert.deepEqual(errors, []);
    await page.close();
  }
  assert.equal(reviewRequests, 15, "each edit request and the re-score are reviewed three times");
  assert.equal(checkRequests, 15, "each review with a costly issue gets one second look");
  console.log("PASS topic-edit-browser-qa: direct edits save and reopen review; an edit request changes only what was asked and is re-scored");
} finally {
  await browser.close();
  server.close();
}
