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
const OUT = path.join(benchDir, "steps", "n1-walk.json");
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
  const created = await R.api(name, "POST", "/projects", {
    name: "Kite notes",
    goal: "A small notes site",
    brief: "A small notes site with a home page.",
    repos: ["bench/seeded"],
    intake: true,
    switch: true,
  });
  const projectId = created.id;
  result.projectId = projectId;
  const pending = await R.until(
    async () => {
      const s = await R.api(name, "GET", `/projects/${projectId}/intake`);
      if (s.state === "failed") throw new Error(`intake failed: ${s.error}`);
      return s.state === "pending" ? s : null;
    },
    120_000,
    1000,
    "the plan",
  );
  const me = await R.api(name, "GET", "/me");
  const inbox = await R.api(name, "GET", `/inbox?humanId=${me.id}`);
  const card = inbox.requests.find((r) => r.id === pending.requestId);
  await R.api(name, "POST", `/requests/${card.id}/answer`, { version: card.version, answer: "approve" });
  await R.until(
    async () => {
      const tasks = await R.api(name, "GET", `/projects/${projectId}/tasks`);
      const s = await R.api(name, "GET", `/projects/${projectId}/summary`);
      const busy = tasks.some((t) => ["running", "in_review", "ready", "claimed"].includes(t.status));
      return tasks.length > 0 && !busy && s.lastSession && s.lastSession.stopReason ? s : null;
    },
    600_000,
    2000,
    "the first session to end",
  );
  const tasks0 = await R.api(name, "GET", `/projects/${projectId}/tasks`);
  log("N1: first session ended", {
    pulls: await pulls(),
    tasks: tasks0.map((t) => ({ title: t.title, status: t.status })),
  });
  const { browser, context, page } = await R.openApp(name, { path: `/projects/${projectId}` });
  try {
    await R.skipSetup(page).catch(() => undefined);
    const overview = `${R.bench(name).uiUrl}/projects/${projectId}`;
    await page.goto(overview, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await sleep(1500);
    const before = await R.step(page, "N1 overview before GitHub's limit", { waitMs: 400 });
    log("N1: overview before", { lines: lines(before, WORDS).slice(0, 25) });

    // GitHub's secondary rate limit on every request, Retry-After 10 minutes.
    const n0 = requestsSince(0).total;
    fs.writeFileSync(limitFile, JSON.stringify({ status: 403, retryAfterSec: 600 }));
    await sleep(500);
    const limitAt = new Date();
    log("N1: GitHub's limit on", { at: limitAt.toISOString(), liftsAtUtc: new Date(limitAt.getTime() + 600_000).toISOString() });
    const pr = await R.apiRaw(name, "GET", `/projects/${projectId}/pull-requests`);
    log("N1: GET pull-requests while limited", { status: pr.status, body: JSON.stringify(pr.body).slice(0, 1500) });
    await page.goto(overview, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await sleep(2500);
    const read = await R.step(page, "N1 overview On GitHub read at GitHub's limit", { waitMs: 400 });
    log("N1: overview while limited (a read)", { lines: lines(read, WORDS).slice(0, 25) });

    // A change: Merge pressed in the app while the limit holds.
    const merge = page.getByTestId("pr-merge").first();
    const mergeCount = await merge.count();
    log("N1: Merge buttons", { count: mergeCount });
    if (mergeCount > 0) {
      await merge.click();
      await sleep(600);
      const dlg = page.getByRole("dialog");
      if (await dlg.count()) {
        log("N1: a dialog opened", { text: await dlg.innerText() });
        await dlg.getByRole("button", { name: /Merge/ }).first().click();
      }
      await sleep(3000);
      const pressed = await R.step(page, "N1 overview after Merge at GitHub's limit", { waitMs: 400 });
      log("N1: overview after Merge (a change)", { lines: lines(pressed, WORDS).slice(0, 25) });
    }
    const tasks1 = await R.api(name, "GET", `/projects/${projectId}/tasks`);
    log("N1: tasks while limited", {
      tasks: tasks1.map((t) => ({ title: t.title, status: t.status, reason: t.reason ?? null, display: t.display ?? null })),
    });
    const tasksPage = `${R.bench(name).uiUrl}/projects/${projectId}/tasks`;
    await page.goto(tasksPage, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await sleep(1500);
    const tasksText = await R.step(page, "N1 tasks after Merge at GitHub's limit", { waitMs: 400 });
    log("N1: tasks page", { lines: lines(tasksText, WORDS).slice(0, 25) });
    const reqs = requestsSince(n0);
    log("N1: GitHub requests while limited", {
      lines: reqs.lines.map((r) => `${r.method} ${r.path} ${r.status}`).slice(0, 40),
    });
  } finally {
    fs.rmSync(limitFile, { force: true });
    log("N1: GitHub's limit off");
    await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
  }
}

main().catch((e) => {
  fs.rmSync(limitFile, { force: true });
  log("walk failed", { error: String(e.stack || e) });
  process.exit(1);
});
