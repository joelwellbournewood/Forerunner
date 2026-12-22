// Step 4 R0-04 rehearsal: shared helpers for the r-NN-<step>.cjs drivers, on top of lib4.cjs
// (which refuses any profile but the five throwaway ones, and never prints the daemon token).
// Each step saves: a Chromium screenshot (shots/<run>/), a real-window screenshot of Xvfb :99
// (real-shots/<run>/, import -window root) and the daemon API views (api/<run>-<step>/).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const L = require("./lib4.cjs");

const BASE = "/tmp/frbench/step4";
const REAL = path.join(BASE, "real-shots", L.RUN);
fs.mkdirSync(REAL, { recursive: true });
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const utc = () => new Date().toISOString();

function realShot(label) {
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(label)) throw new Error(`bad label ${label}`);
  const p = path.join(REAL, `${label}.png`);
  const r = spawnSync("import", ["-window", "root", "-display", ":99", p], { timeout: 30000 });
  if (r.status !== 0) L.log(`real-window shot ${label} failed: ${clean(r.stderr)}`);
  else L.log(`real shot ${p}`);
  return p;
}
async function both(page, label) {
  await L.shot(page, label).catch((e) => L.log(`chromium shot ${label} failed: ${e.message}`));
  realShot(label);
}
// The profile's cost ledger (read-only, as frp), through ledger4.sh. Returns { usd, chf, rows, text }.
function ledger() {
  const prof = path.basename(L.PROFILE);
  const r = spawnSync("bash", [path.join(BASE, "drive", "ledger4.sh"), prof, "3"], { encoding: "utf8", timeout: 30000 });
  const text = clean(r.stdout) + (r.stderr ? ` ${clean(r.stderr)}` : "");
  const m = /USD ([0-9.]+) CHF ([0-9.]+) rows (\d+)/.exec(r.stdout || "");
  const out = m ? { usd: Number(m[1]), chf: Number(m[2]), rows: Number(m[3]), text } : { usd: null, chf: null, rows: null, text };
  L.log(`ledger: ${text}`);
  return out;
}
// Lines in the profile's daemon-shell.log (the shell writes the daemon's output there).
function daemonLogLines() {
  try {
    return fs.readFileSync(path.join(L.PROFILE, "logs", "daemon-shell.log"), "utf8").split("\n").length;
  } catch {
    return null;
  }
}
async function stepApi(step) {
  return L.saveApi(`${L.RUN}-${step}`).catch((e) => L.log(`saveApi ${step} failed: ${e.message}`));
}
async function mainText(page, n = 2000) {
  return clean(await page.locator("main").first().innerText().catch(() => page.locator("body").innerText())).slice(0, n);
}
async function goto(page, pathname) {
  await page.goto(new URL(pathname, L.UI).href);
  await page.waitForLoadState("domcontentloaded");
}
// The last id of a kind recorded by THIS run on this profile (driver-ids.json keeps every run's
// entries, and a later walk on a re-made profile of the same path must not pick the older ones).
function runId(kind) {
  try {
    const e = JSON.parse(fs.readFileSync(path.join(BASE, "driver-ids.json"), "utf8")).entries.filter((x) => x.kind === kind && x.profile === L.PROFILE && x.run === L.RUN);
    return e.length ? e[e.length - 1].id : null;
  } catch {
    return null;
  }
}
// The project this rehearsal made (driver-ids.json), else the only project the daemon has.
async function projectId() {
  // S4_PROJECT_ID: pick one of this run's projects when it made more than one (gaps pass, 21 Dec).
  const pick = process.env.S4_PROJECT_ID;
  if (pick) {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(pick)) throw new Error(`bad S4_PROJECT_ID ${JSON.stringify(pick)}`);
    return pick;
  }
  const id = runId("project");
  if (id) return id;
  const r = await L.get("/projects");
  const list = Array.isArray(r.json) ? r.json : (r.json?.projects ?? r.json?.items ?? []);
  if (list.length === 1) return list[0].id;
  throw new Error(`no recorded project and ${list.length} projects listed`);
}
// Wrap a driver: log start and end lines, exit 0 on success, 1 on failure, 5 on "the stand-in
// cannot do this" (written down as such).
const NOT_REACHABLE = 5;
class NotReachable extends Error {}
function run(name, fn) {
  const t0 = Date.now();
  L.log(`STEP ${name} start ${utc()}`);
  (async () => fn())()
    .then(() => {
      L.log(`STEP ${name} PASSED in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      process.exit(0);
    })
    .catch((e) => {
      if (e instanceof NotReachable) {
        L.log(`STEP ${name} NOT REACHABLE ON THE STAND-IN after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${e.message}`);
        process.exit(NOT_REACHABLE);
      }
      L.log(`STEP ${name} FAILED after ${((Date.now() - t0) / 1000).toFixed(1)} s: ${String(e.stack || e.message).split("\n").slice(0, 3).join(" | ")}`);
      process.exit(1);
    });
}

// Chat on the project page (step P's chat.cjs, with state waits): type one line, then either
// wait for a new read-back and answer it (answer: "yes"|"no"), or wait until the answer has
// come and the conversation is still for 2 s. Returns { readback, after, tail }.
async function chat(page, projectId, line, { answer = null, timeout = 90000, label = null } = {}) {
  if (!page.url().endsWith(`/projects/${encodeURIComponent(projectId)}/chat`)) await goto(page, `/projects/${encodeURIComponent(projectId)}/chat`);
  const input = page.locator('input[aria-label="Chat message"]').first();
  await input.waitFor({ timeout: 15000 });
  const main = page.locator("main").first();
  const yesBefore = await page.locator('[data-testid="confirm-yes"]').count();
  const before = clean(await main.innerText());
  await input.fill(line);
  await input.press("Enter");
  L.log(`CHAT SENT: ${line}`);
  const tail = async () => {
    const t = clean(await main.innerText());
    const i = t.lastIndexOf(line.slice(0, 25));
    return t.slice(Math.max(0, i)).slice(0, 1200);
  };
  let readback = null;
  if (answer) {
    const ok = await page
      .waitForFunction((n) => document.querySelectorAll('[data-testid="confirm-yes"]').length > n, yesBefore, { timeout })
      .then(() => true, () => false);
    if (!ok) {
      L.log(`CHAT NO READ-BACK within ${timeout / 1000} s; tail: ${await tail()}`);
      if (label) await both(page, `${label}-noreadback`);
      return { readback: null, after: null, tail: await tail() };
    }
    readback = clean(await page.locator('[data-testid="pending-confirmation"]').last().innerText());
    L.log(`CHAT READ-BACK: ${readback}`);
    if (label) await both(page, `${label}-readback`);
    await page.locator(`[data-testid="confirm-${answer}"]`).last().click();
    L.log(`CHAT pressed ${answer}`);
  }
  // Wait until the conversation changed and then stayed still for 2 s.
  const t0 = Date.now();
  let last = clean(await main.innerText());
  let stillSince = Date.now();
  for (;;) {
    await sleep(500);
    const now = clean(await main.innerText());
    if (now !== last) {
      last = now;
      stillSince = Date.now();
    }
    const busy = await page.locator('[aria-busy="true"], [data-testid="chat-waiting"]').count().catch(() => 0);
    if (last !== before && !busy && Date.now() - stillSince > 2000) break;
    if (Date.now() - t0 > timeout) {
      L.log(`CHAT: no settled answer within ${timeout / 1000} s`);
      break;
    }
  }
  const after = await tail();
  L.log(`CHAT AFTER: ${after}`);
  if (label) await both(page, `${label}-after`);
  return { readback, after, tail: after };
}

// ---- R0-04 gaps pass (fr-4-rehearsal2): guards and the R0-14 path ----
// Rule 3: before every Start (and anything that runs the coder or a review) GET /setup must show
// every credential false; when any is saved the coder leaves the stand-in (billing-pick.ts:636-657,
// :778), so the driver stops here and presses nothing.
async function credentialsGuard(what = "Start") {
  const s = (await L.get("/setup")).json;
  const cred = s?.credentials ?? s?.status?.credentials ?? null;
  L.log(`GUARD before ${what}: GET /setup credentials ${JSON.stringify(cred)}`);
  if (!cred || typeof cred !== "object" || !Object.keys(cred).length) throw new Error(`STOP: GET /setup did not say which credentials are saved; ${what} not pressed`);
  const saved = Object.entries(cred).filter(([, v]) => v !== false).map(([k]) => k);
  if (saved.length) throw new Error(`STOP: credential(s) saved (${saved.join(", ")}); ${what} not pressed (rule 3)`);
  return cred;
}
// Rule 3: the SDK's leftovers in frp's home mean a request went the Agent SDK route.
function sdkLeftovers() {
  const found = ["/home/frp/.claude", "/home/frp/.claude.json", "/tmp/claude-30033"].filter((p) => fs.existsSync(p));
  L.log(`SDK leftovers check: ${found.length ? `FOUND ${found.join(", ")}` : "none of /home/frp/.claude, /home/frp/.claude.json, /tmp/claude-30033"}`);
  if (found.length) throw new Error(`STOP: ${found.join(", ")} exist (an Agent SDK run happened)`);
}
// Rule 3: any billing pick that is not the stand-in, or a real provider named in the daemon's log.
function realProviderLines() {
  let t = "";
  try {
    t = fs.readFileSync(path.join(L.PROFILE, "logs", "daemon-shell.log"), "utf8");
  } catch {
    return [];
  }
  const bad = t.split("\n").filter((l) => /billing source picked/.test(l) && !/"kind":"fake"/.test(l))
    .concat(t.split("\n").filter((l) => /anthropic-sdk|api\.anthropic\.com|"driver":"sdk"|credential_refused|claude-(sonnet|opus|haiku)-/.test(l)));
  L.log(`real-provider lines in daemon-shell.log: ${bad.length}${bad.length ? ` (first: ${L.scrub(bad[0]).slice(0, 300)})` : ""}`);
  return bad;
}
// R0-14: the create-repository card (packages/runtime/src/loop/repo-create.ts RepoProposals.consider
// :488-548, filed after a session planned code work for a project without a repository, and only
// when the GitHub token lets creator.preview through: no token -> "unavailable", :203, :506-515).
// In the Inbox it is a [data-testid="request"] (apps/ui/src/pages/InboxPage.tsx:995) whose
// [data-testid="request-title"] (:1028) reads 'Create a repository for "<name>"?'
// (packages/runtime/src/daemon/request-words.ts repoOfferQuestion :1717, card :1749-1750), with
// one [data-testid="option"] button (InboxPage.tsx:1200) per REPO_PROPOSAL_OPTIONS
// (repo-create.ts:114): "Create the repository" and "Not now". This presses "Not now" only, after
// checking the button's own text; any other button is refused. Returns { seen, pressed, title }.
const REPO_CARD_TITLE = /^Create a repository for /;
async function repoCardNotNow(page, label = "repo-card") {
  if (!/\/inbox(\b|$)/.test(new URL(page.url()).pathname)) await goto(page, "/inbox");
  await sleep(1500);
  const cards = page.locator('[data-testid="request"]').filter({ has: page.locator('[data-testid="request-title"]', { hasText: REPO_CARD_TITLE }) });
  const n = await cards.count();
  if (!n) {
    L.log(`R0-14: no create-repository card in the Inbox (${await page.locator('[data-testid="request"]').count()} request card(s) in all)`);
    return { seen: false, pressed: false, title: null };
  }
  const card = cards.first();
  const title = clean(await card.locator('[data-testid="request-title"]').innerText());
  L.log(`R0-14: CREATE-REPOSITORY CARD: ${clean(await card.innerText()).slice(0, 900)}`);
  await both(page, `${label}-card`);
  const notNow = card.locator('[data-testid="option"]').filter({ hasText: /^\s*Not now\s*$/ });
  if ((await notNow.count()) !== 1) throw new Error(`R0-14: the card has ${await notNow.count()} "Not now" buttons; nothing pressed`);
  const words = clean(await notNow.innerText());
  if (words !== "Not now" || /create/i.test(words)) throw new Error(`R0-14: refusing to press a button that reads "${words}"`);
  await notNow.click();
  L.log('R0-14: pressed "Not now" on the create-repository card (never "Create the repository")');
  await L.waitFor(page, async function repoCardAnswered() { return (await cards.count()) < n; }, 15000);
  await both(page, `${label}-after-not-now`);
  return { seen: true, pressed: true, title };
}
// Write a cost_ledger dump of this profile to ledger/<walk>.tsv (R0-11 method step 2).
function ledgerTsv(walk) {
  const prof = path.basename(L.PROFILE);
  const r = spawnSync("bash", [path.join(BASE, "drive", "ledger-tsv.sh"), prof, walk], { encoding: "utf8", timeout: 30000 });
  L.log(`ledger-tsv ${walk}: exit ${r.status} ${clean(r.stdout).slice(0, 600)} ${clean(r.stderr).slice(0, 300)}`);
  return r.status;
}
module.exports = { ...L, credentialsGuard, sdkLeftovers, realProviderLines, repoCardNotNow, ledgerTsv, chat, runId, lastId: runId, L, clean, sleep, utc, realShot, both, ledger, daemonLogLines, stepApi, mainText, goto, projectId, run, NotReachable };
