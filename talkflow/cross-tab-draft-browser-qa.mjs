import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { dirname, extname, resolve, sep } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require("playwright");
} catch {
  playwright = require(resolve(homedir(), ".cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright"));
}
const root = dirname(fileURLToPath(import.meta.url));
const mime = { ".js": "text/javascript", ".html": "text/html", ".css": "text/css" };
const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const path = resolve(root, pathname === "/" ? "index.html" : "." + pathname);
    if (!path.startsWith(root + sep)) throw new Error("Outside fixture root");
    response.setHeader("content-type", mime[extname(path)] || "application/octet-stream");
    response.end(await readFile(path));
  } catch {
    response.statusCode = 404;
    response.end();
  }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const fixture = JSON.parse(await readFile(resolve(root, "fixtures/member-topic.json"), "utf8"));
const date = "2026-12-21";
const saved = { ...fixture, date, id: "qa-draft-reload", updatedAt: "2026-12-21T01:00:00.000Z", generationEngine: "v4-topic-v43", generatedConversation: true, quality: { status: "approved", score: 100, issues: [] }, operatorStatus: { generationStatus: "complete", reviewStatus: "approved", printStatus: "checked" } };
const draft = { ...saved, title: { ...saved.title, en: "Synthetic unsaved edit" }, updatedAt: "2026-12-21T02:00:00.000Z" };
const browser = await playwright.chromium.launch({ headless: true, ...(process.env.QA_BROWSER_PATH ? { executablePath: process.env.QA_BROWSER_PATH } : {}) });
try {
  const context = await browser.newContext();
  const errors = [], writes = [];
  await context.route("**/*", route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    if (!["GET", "HEAD"].includes(req.method())) writes.push(url.pathname);
    return route.fulfill({ json: { configured: true, authenticated: false, views: {} } });
  });
  await context.addInitScript(({ date, saved, draft }) => {
    if (localStorage.getItem("qa-cross-tab-seeded")) return;
    localStorage.setItem("qa-cross-tab-seeded", "yes");
    localStorage.setItem("tb_talkflow_topic_reset_v43", "topic-v4.3");
    localStorage.setItem("tb_talkflow_published_reset_v43", "topic-v4.3");
    localStorage.setItem("tb_talkflow_v1", JSON.stringify({ [date]: saved }));
    localStorage.setItem("tb_talkflow_drafts_v1", JSON.stringify({ activeDate: date, topic: draft, savedAt: draft.updatedAt }));
  }, { date, saved, draft });
  const a = await context.newPage(), b = await context.newPage();
  for (const page of [a,b]) {
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(origin);
    await page.getByRole("button", { name: `${date} 임시 저장 복구` }).click();
    await page.locator(".v43-direct-edit summary").click();
  }
  const field = page => page.locator('[data-v43-path="page1.realTalk.0"]').first();
  await field(a).fill("Synthetic tab A edit");
  await field(b).fill("Synthetic tab B edit");
  const texts = page => page.evaluate(() => Object.keys(localStorage)
    .filter(key => key.startsWith("tb_talkflow_drafts_v1"))
    .map(key => JSON.parse(localStorage.getItem(key)).topic.page1.realTalk[0]));
  assert.ok((await texts(a)).includes("Synthetic tab A edit"), "tab B typing must preserve tab A draft");
  assert.ok((await texts(a)).includes("Synthetic tab B edit"), "tab B draft must be available");
  await a.goto(origin);
  const choice = a.getByRole("combobox", { name: "복구할 임시 저장 선택" });
  await choice.waitFor();
  assert.equal(await choice.locator("option").count(), 3, "legacy draft and both tab copies are selectable");
  const optionFor = async (page,text) => page.evaluate(value => Object.keys(localStorage).find(key =>
    key.startsWith("tb_talkflow_drafts_v1") && JSON.parse(localStorage.getItem(key)).topic.page1.realTalk[0] === value),text);
  await choice.selectOption(await optionFor(a,"Synthetic tab A edit"));
  await a.getByRole("button", { name: "선택한 임시 저장 복구" }).click();
  assert.equal(await a.evaluate(date => window.TalkFlow.getTopics()[date].page1.realTalk[0], date), "Synthetic tab A edit");
  assert.equal(await field(b).inputValue(), "Synthetic tab B edit");

  await b.locator("[data-v43-save]").click();
  // The save waits for a cross-tab lock, so it finishes just after the click.
  await b.waitForFunction(() => !Object.keys(localStorage).some(key => key.startsWith("tb_talkflow_drafts_v1") && JSON.parse(localStorage.getItem(key)).topic.page1.realTalk[0] === "Synthetic tab B edit"), null, { timeout: 5000 }).catch(() => {});
  assert.ok((await texts(a)).includes("Synthetic tab A edit"), "saving tab B does not remove tab A draft");
  assert.ok(!(await texts(a)).includes("Synthetic tab B edit"), "saving tab B clears only its draft");
  await a.goto(origin);
  await choice.selectOption(await optionFor(a,"Synthetic tab A edit"));
  await a.getByRole("button", { name: "선택한 임시 저장 복구" }).click();
  const downloadReady = a.waitForEvent("download");
  await a.getByRole("button", { name: "초안 내려받기" }).click();
  const download = await downloadReady;
  const downloaded = JSON.parse(await readFile(await download.path(),"utf8"));
  assert.equal(downloaded.page1.realTalk[0], "Synthetic tab A edit", "stale draft remains available even when the latest saved topic is protected");
  assert.equal(await a.evaluate(date => JSON.parse(localStorage.getItem("tb_talkflow_v1"))[date].page1.realTalk[0], date), "Synthetic tab B edit");
  assert.deepEqual(writes, []);
  assert.deepEqual(errors, []);
  console.log("PASS: isolated tabs keep separate drafts without server writes");
} finally {
  await browser.close();
  server.close();
}
