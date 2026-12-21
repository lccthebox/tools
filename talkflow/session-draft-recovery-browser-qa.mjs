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
const saved = { ...fixture, date, id: "qa-draft-reload", updatedAt: "2026-12-21T01:00:00.000Z", quality: { status: "draft" } };
const draft = { ...saved, title: { ...saved.title, en: "Synthetic unsaved edit" }, updatedAt: "2026-12-21T02:00:00.000Z" };
const browser = await playwright.chromium.launch({ headless: true, ...(process.env.QA_BROWSER_PATH ? { executablePath: process.env.QA_BROWSER_PATH } : {}) });
try {
  const page = await browser.newPage();
  const errors = [], writes = [], unexpected = [];
  let authenticated = false;
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    const json = body => route.fulfill({ json: body });
    if (url.origin !== origin) return route.abort();
    const path = url.pathname.replace(/\/$/, "");
    if (!path.startsWith("/api/")) return route.continue();
    if (path === "/api/talkflow/status") return json({ configured: true, authenticated });
    if (path === "/api/talkflow/login") { authenticated = true; return json({ authenticated }); }
    if (path === "/api/talkflow/admin-topics" && request.method() === "PUT") {
      writes.push(request.postDataJSON()); return json({ saved: 1 });
    }
    if (path === "/api/talkflow/admin-topics") return json({ topics: [{ date, topic: saved }] });
    if (path === "/api/talkflow/published-topics" && request.method() === "GET") return json({ views: {} });
    unexpected.push(`${request.method()} ${path}`);
    return json({});
  });
  await page.addInitScript(({ date, saved, draft }) => {
    if (localStorage.getItem("qa-recovery-seeded")) return;
    localStorage.setItem("qa-recovery-seeded", "yes");
    localStorage.setItem("tb_talkflow_topic_reset_v43", "topic-v4.3");
    localStorage.setItem("tb_talkflow_published_reset_v43", "topic-v4.3");
    localStorage.setItem("tb_talkflow_v1", JSON.stringify({ [date]: saved }));
    localStorage.setItem("tb_talkflow_drafts_v1", JSON.stringify({ activeDate: date, topic: draft, savedAt: draft.updatedAt }));
  }, { date, saved, draft });
  await page.goto(origin);
  await page.reload();
  const recovery = page.getByRole("button", { name: `${date} 임시 저장 복구` });
  await recovery.waitFor({ timeout: 4000 });
  await recovery.click();
  assert.equal(await page.evaluate(date => window.TalkFlow.getTopics()[date].title.en, date), draft.title.en);
  assert.notEqual(await page.evaluate(date => JSON.parse(localStorage.getItem("tb_talkflow_v1"))[date].title.en, date), draft.title.en);
  await page.evaluate(() => {
    document.querySelector("#admin-password").value = "synthetic-only";
    document.querySelector("#admin-login").click();
  });
  await page.waitForFunction(() => document.querySelector("#admin-login-form").hidden);
  assert.equal(await page.evaluate(date => window.TalkFlow.getTopics()[date].title.en, date), draft.title.en);
  assert.equal(await page.evaluate(() => Boolean(localStorage.getItem("tb_talkflow_drafts_v1"))), true);
  assert.deepEqual(writes, []);
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log("PASS: reload recovers the unsaved edit; re-login preserves it without writing to shared storage");
} finally {
  await browser.close();
  server.close();
}
