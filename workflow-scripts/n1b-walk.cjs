// fixup2-live-early walk, N1 (W8j-stf-sourcewords): a project on bench/seeded, one session that
// ends with a pull request waiting for the person, then the stand-in GitHub at its secondary rate
// limit (githost-limit.json): the Overview's On GitHub read, and a Merge pressed in the app.
//   FR_REPO=<checkout> node n1-walk.cjs
"use strict";
const fs = require("node:fs");
const path = require("node:path");

const REPO = process.env.FR_REPO;
const R = require(`${REPO}/scripts/bench/recorder.cjs`);
const name = "fixup2-live-early";
const benchDir = path.join("/tmp/frbench", name);
const limitFile = path.join(benchDir, "githost-limit.json");
const OUT = path.join(benchDir, "steps", "n1b-walk.json");
const result = { steps: [] };
const log = (what, data) => {
  result.steps.push({ at: new Date().toISOString(), what, ...(data ? { data } : {}) });
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
  console.log(what, data ? JSON.stringify(data).slice(0, 2500) : "");
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const githost = () => JSON.parse(fs.readFileSync(path.join(benchDir, "githost.json"), "utf8"));
async function pulls() {
  const g = githost();
  const res = await fetch(`${g.url}/repos/bench/seeded/pulls?state=all&per_page=100`, {
    headers: { authorization: `token ${g.token}` },
  });
  if (!res.ok) return { status: res.status };
  return (await res.json()).map((p) => ({ number: p.number, head: p.head.ref, state: p.state, merged: p.merged ?? null }));
}
function requestsSince(n) {
  const lines = fs.readFileSync(path.join(benchDir, "githost-requests.jsonl"), "utf8").trim().split("\n");
  return { total: lines.length, lines: lines.slice(n).map((l) => JSON.parse(l)) };
}
const lines = (text, re) =>
  text
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => re.test(l));
const WORDS = /GitHub|limit|token|access|answer|merge|Merge|read|lifts|Try again/;

async function main() {
  const prior = JSON.parse(fs.readFileSync(path.join(benchDir, "steps", "n1-walk.json"), "utf8"));
  const projectId = prior.projectId;
  result.projectId = projectId;
  const { browser, context, page } = await R.openApp(name, { path: `/projects/${projectId}` });
  try {
    await R.skipSetup(page).catch(() => undefined);
    const overview = `${R.bench(name).uiUrl}/projects/${projectId}`;
    await page.goto(overview, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await sleep(2500);
    const before = await R.step(page, "N1 overview after the limit lifted", { waitMs: 400 });
    log("N1b: overview after the limit lifted", { lines: lines(before, WORDS).slice(0, 25) });
    // GitHub's limit on a merge only (PUT .../merge), Retry-After 10 minutes: the list reads.
    const n0 = requestsSince(0).total;
    fs.writeFileSync(limitFile, JSON.stringify({ status: 403, retryAfterSec: 600, method: "PUT", path: "/merge$" }));
    await sleep(500);
    const limitAt = new Date();
    log("N1b: GitHub's limit on merges", { at: limitAt.toISOString(), liftsAtUtc: new Date(limitAt.getTime() + 600_000).toISOString() });
    const merge = page.getByTestId("pr-merge").first();
    log("N1b: Merge buttons", { count: await page.getByTestId("pr-merge").count() });
    await merge.click();
    await sleep(600);
    const dlg = page.getByRole("dialog");
    if (await dlg.count()) {
      log("N1b: a dialog opened", { text: await dlg.innerText() });
      await R.step(page, "N1 merge dialog", { waitMs: 300 });
      await dlg.getByRole("button", { name: /Merge/ }).first().click();
    }
    await R.until(
      () => requestsSince(n0).lines.some((r) => r.method === "PUT" && /\/merge$/.test(r.path)),
      30_000,
      250,
      "the app's merge request to GitHub",
    );
    await sleep(2500);
    const pressed = await R.step(page, "N1 overview after Merge at GitHub's limit", { waitMs: 400 });
    log("N1b: overview after Merge (a change)", { lines: lines(pressed, WORDS).slice(0, 25) });
    const tasks1 = await R.api(name, "GET", `/projects/${projectId}/tasks`);
    log("N1b: tasks while merges are limited", {
      tasks: tasks1.map((t) => ({ title: t.title, status: t.status, display: t.display?.label ?? null, detail: t.display?.detail ?? null })),
    });
    const tasksPage = `${R.bench(name).uiUrl}/projects/${projectId}/tasks`;
    await page.goto(tasksPage, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await sleep(1500);
    const tasksText = await R.step(page, "N1 tasks after Merge at GitHub's limit", { waitMs: 400 });
    log("N1b: tasks page", { lines: lines(tasksText, WORDS).slice(0, 25) });
    const reqs = requestsSince(n0);
    log("N1b: GitHub requests while merges are limited", {
      lines: reqs.lines.filter((r) => r.status >= 400 || r.method !== "GET").map((r) => `${r.method} ${r.path} ${r.status}`).slice(0, 40),
    });
    log("N1b: pulls", { pulls: await pulls() });
  } finally {
    fs.rmSync(limitFile, { force: true });
    log("N1b: GitHub's limit off");
    await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
  }
}

main().catch((e) => {
  fs.rmSync(limitFile, { force: true });
  log("walk failed", { error: String(e.stack || e) });
  process.exit(1);
});
