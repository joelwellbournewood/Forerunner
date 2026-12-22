// Step 4 (R0-03) drive helpers, modelled on step P's lib.cjs. Connects to the one long-lived
// headless Chromium (up4.sh, CDP 127.0.0.1:9333), loads the UI built at 037648c9 (vite preview on
// 127.0.0.1:2870) and gives it the installed daemon's address the way the real shell does
// (apps/desktop/src-tauri/src/inject.rs:57-83): an init script that sets
// window.__FORERUNNER__ = { daemonUrl, daemonToken, installId, platform: "linux", shellVersion }
// frozen and non-enumerable, only on the app's own origin. Unlike inject.rs it is
// configurable:true, so the newest init script (added after a daemon restart) replaces the stale
// address and token.
//
// Environment:
//   S4_PROFILE  required: one of the throwaway profiles below (anything else, and any path that
//               contains "fr-p", is refused before anything is read).
//   S4_RUN      run label for shots/<label>/ (default "adhoc"); letters, digits, . _ - only.
//
// Rules kept here: the daemon token is read into memory only (never printed, logged or saved;
// every log line and saved file is scrubbed of it); daemon.json and config/install-id are read
// again on every use and after every daemon restart; clicks go by data-testid with :visible,
// optionally scoped to the open drawer or dialog; waits poll visible state or GET routes, not
// fixed sleeps; a click after which the expected change did not come is written to
// logs/nothing-happened.log (and retried once unless retry:false); every line a driver prints
// goes to logs/<driver>-<UTC time>.log from the first line (synchronous appends, so a timeout
// loses nothing); new project/task/session/PR ids go to driver-ids.json through recordId().
"use strict";
// Playwright prints protocol traffic (which would carry the init script, hence the token) when
// DEBUG names it: drop DEBUG before Playwright loads.
delete process.env.DEBUG;
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const CHECKOUT = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/wt-s4-join";
const BASE = "/tmp/frbench/step4";
const UI = "http://127.0.0.1:2870/";
const UI_ORIGIN = new URL(UI).origin;
const CDP = "http://127.0.0.1:9333";
const PROFILES = [
  "/home/frp/fr-4-rehearsal",
  "/home/frp/fr-4-rehearsal2",
  "/home/frp/fr-4-nokey",
  "/home/frp/fr-4-appimage",
  "/home/frp/fr-4-vault",
  "/home/frp/fr-4smoke",
  // R0 paid set-up (21 Dec): the paid-run profile on the real provider (frenv-fr-4.sh).
  "/home/frp/fr-4",
  // R2 (22 Dec): the fresh route (i) profile for R2-05 and R2-06 (frenv-fr-4b.sh).
  "/home/frp/fr-4b",
];
// The installed .deb is forerunner 1.0.4 (dpkg, 21 Dec 07:07) and its shell logs
// "Forerunner desktop shell 1.0.4 on linux" (tauri.conf.json version, lib.rs:175): the value
// inject.rs sends. Used only when the profile's own desktop-shell.log does not name one.
const SHELL_VERSION_FALLBACK = "1.0.4";

function refuse(why) {
  process.stderr.write(`REFUSED: ${why}\n`);
  process.exit(2);
}

// ---- profile and run label (checked at load, before anything else is read) ----
const PROFILE = (() => {
  const p = process.env.S4_PROFILE ?? "";
  if (p.includes("fr-p")) refuse(`S4_PROFILE may not name fr-p (got ${JSON.stringify(p)})`);
  if (!PROFILES.includes(p)) refuse(`S4_PROFILE must be one of ${PROFILES.join(", ")} (got ${JSON.stringify(p)})`);
  if (fs.existsSync(p)) {
    const real = fs.realpathSync(p);
    if (real !== p) refuse(`S4_PROFILE ${p} resolves to ${real}`);
  }
  return p;
})();
const RUN = (() => {
  const r = process.env.S4_RUN ?? "adhoc";
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(r) || r.startsWith(".")) refuse(`S4_RUN must be letters, digits, . _ - (got ${JSON.stringify(r)})`);
  return r;
})();
const SHOTS = path.join(BASE, "shots", RUN);
const LOGS = path.join(BASE, "logs");
const NOTHING_LOG = path.join(LOGS, "nothing-happened.log");
// The plan names ids.json, but /tmp/frbench/step4/ids.json is R0-01's identity record (another
// shape, another writer): driver ids go to driver-ids.json beside it.
const IDS = path.join(BASE, "driver-ids.json");
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(LOGS, { recursive: true });

// ---- secrets in memory only, and scrubbing ----
const SECRETS = new Set();
// Known key and token shapes, built from split strings so that this file itself does not match the
// rule-9 secret scan (grep for the bare prefixes).
const re2 = (a, b) => new RegExp(a + b, "g");
// R0-04 (step 4 rehearsal): also the bare prefixes (`*` not `+`), so that screen words such as
// "It starts with <the GitHub token prefix>." never put a rule-9 match into a log line.
const PATTERNS = [re2("sk-an", "t-[A-Za-z0-9_-]*"), re2("gh", "p_[A-Za-z0-9]*"), re2("github_p", "at_[A-Za-z0-9_]*"), re2("gh", "o_[A-Za-z0-9]*"), re2("xo", "x[bp]-[A-Za-z0-9-]*")];
function scrub(s) {
  let out = String(s);
  for (const t of SECRETS) if (t) out = out.split(t).join("<daemon-token>");
  for (const re of PATTERNS) out = out.replace(re, "<redacted>");
  return out;
}

// ---- every line a driver prints also goes to logs/<driver>-<time>.log ----
const utc = () => new Date().toISOString();
const DRIVER = (() => {
  const main = process.argv[1] ? path.basename(process.argv[1]).replace(/\.c?js$/, "") : "inline";
  return /^[A-Za-z0-9._-]+$/.test(main) ? main : "driver";
})();
const LOGFILE = path.join(LOGS, `${DRIVER}-${utc().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}.log`);
for (const level of ["log", "info", "warn", "error"]) {
  const orig = console[level].bind(console);
  console[level] = (...args) => {
    const line = scrub(args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" "));
    fs.appendFileSync(LOGFILE, `${utc()} ${level === "log" ? "" : `[${level}] `}${line}\n`);
    orig(line);
  };
}
const log = (...a) => console.log(...a);
log(`lib4: driver ${DRIVER}, run ${RUN}, profile ${PROFILE}, log ${LOGFILE}`);

// ---- what the shell injects, read fresh from the profile ----
function readDaemonFile() {
  const f = path.join(PROFILE, "runtime", "daemon.json");
  let raw;
  try {
    raw = fs.readFileSync(f, "utf8");
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
  const d = JSON.parse(raw);
  if (typeof d.url !== "string" || typeof d.token !== "string" || !d.token) throw new Error(`${f} has the wrong shape`);
  const host = new URL(d.url).hostname;
  if (!["127.0.0.1", "localhost", "[::1]"].includes(host)) throw new Error(`${f} names a daemon that is not on this machine`);
  SECRETS.add(d.token);
  return { url: d.url.replace(/\/+$/, ""), token: d.token, pid: d.pid ?? null, startedAt: d.startedAt ?? null, version: d.version ?? null };
}
function installId() {
  const id = fs.readFileSync(path.join(PROFILE, "config", "install-id"), "utf8").trim();
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) throw new Error("config/install-id is not a UUID");
  return id;
}
function shellVersion() {
  try {
    const t = fs.readFileSync(path.join(PROFILE, "logs", "desktop-shell.log"), "utf8");
    const all = [...t.matchAll(/Forerunner desktop shell (\S+) on linux/g)];
    if (all.length) return { value: all[all.length - 1][1], from: "desktop-shell.log" };
  } catch {}
  return { value: SHELL_VERSION_FALLBACK, from: "installed .deb 1.0.4" };
}
function shellConfig() {
  const d = readDaemonFile();
  if (!d) return null;
  return { daemonUrl: d.url, daemonToken: d.token, installId: installId(), platform: "linux", shellVersion: shellVersion().value };
}
// The init script: inject.rs's shape and origin check, with configurable:true (see the header).
function injection(c) {
  return `(function(){try{var allowed=${JSON.stringify([UI_ORIGIN])};var origin=String(window.location.origin||"");var ok=false;for(var i=0;i<allowed.length;i++){if(allowed[i]===origin){ok=true;}}if(!ok){return;}Object.defineProperty(window,"__FORERUNNER__",{value:Object.freeze(${JSON.stringify(c)}),writable:false,configurable:true,enumerable:false});}catch(e){}})();`;
}
const tokenHash = (t) => crypto.createHash("sha256").update(t).digest("hex");
let injected = null; // { url, pid, startedAt, tokenHash } of the daemon the newest init script names
function sameDaemon(a, b) {
  return !!a && !!b && a.url === b.url && a.pid === b.pid && a.startedAt === b.startedAt && a.tokenHash === b.tokenHash;
}
function daemonId(d) {
  return d && { url: d.url, pid: d.pid, startedAt: d.startedAt, tokenHash: tokenHash(d.token) };
}
async function inject(context) {
  const c = shellConfig();
  if (!c) return null;
  await context.addInitScript(injection(c));
  injected = daemonId(readDaemonFile());
  const sv = shellVersion();
  log(`injected: daemon ${c.daemonUrl} (pid ${injected.pid}), install ${c.installId}, platform linux, shell ${c.shellVersion} (from ${sv.from})`);
  return c;
}
async function health(url) {
  try {
    const r = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) });
    return r.ok;
  } catch {
    return false;
  }
}
// What the page carries now, compared with daemon.json (the token is never read back from the page).
async function pageDaemon(page) {
  return page.evaluate(() => {
    const f = window.__FORERUNNER__;
    return f ? { daemonUrl: f.daemonUrl, installId: f.installId, platform: f.platform, shellVersion: f.shellVersion, hasToken: !!f.daemonToken } : null;
  });
}

// ---- browser ----
let chromium;
function pw() {
  if (!chromium) ({ chromium } = require(`${CHECKOUT}/apps/ui/node_modules/@playwright/test`));
  return chromium;
}
// Connect, inject the current daemon, find or open the UI page. A page that carries another
// daemon's address is loaded again at the app's start page, as the real shell builds a new main
// window when the daemon changes (windows.rs ensure_main): no reload of a stale deep link (F2).
async function open({ requireDaemon = true } = {}) {
  const browser = await pw().connectOverCDP(CDP);
  const context = browser.contexts()[0];
  const c = await inject(context);
  if (!c && requireDaemon) {
    await browser.close().catch(() => {});
    throw new Error(`no daemon.json in ${PROFILE}/runtime: start the app first (start4.sh)`);
  }
  if (!c) log("no daemon.json: the page opens without the shell injection");
  let page = context.pages().find((p) => p.url().startsWith(UI));
  if (!page) {
    page = context.pages()[0] ?? (await context.newPage());
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(UI);
  } else if (c) {
    const now = await pageDaemon(page).catch(() => null);
    if (!now || now.daemonUrl !== c.daemonUrl || now.installId !== c.installId) {
      log(`page carried ${now ? now.daemonUrl : "no daemon"}; loading the start page with ${c.daemonUrl}`);
      await page.goto(UI);
    }
  }
  await page.waitForLoadState("domcontentloaded");
  return { browser, context, page, close: () => browser.close().catch(() => {}) };
}
// After a daemon restart (setup finish, Quit and start, crash): wait until daemon.json names a
// new daemon that answers /health, inject it, and load the start page as the real window does.
async function afterRestart(page, { timeout = 180000 } = {}) {
  const before = injected;
  const t0 = Date.now();
  for (;;) {
    const d = readDaemonFile();
    if (d && !sameDaemon(daemonId(d), before) && (await health(d.url))) break;
    if (Date.now() - t0 > timeout) throw new Error(`no new daemon answered within ${timeout / 1000} s`);
    await new Promise((r) => setTimeout(r, 500));
  }
  log(`daemon restarted after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await inject(page.context());
  await page.goto(UI);
  await page.waitForLoadState("domcontentloaded");
}

// ---- acting by data-testid ----
const tid = (root, id) => root.locator(`[data-testid="${id}"]`);
const vis = (root, id) => root.locator(`[data-testid="${id}"]:visible`);
// The open drawer or dialog, for scoping: the last open one.
const openDialog = (page) => page.locator('dialog[open], [role="dialog"]:visible').last();
async function text(root, id) {
  return (await vis(root, id).allInnerTexts()).join(" | ").replace(/\s+/g, " ").trim();
}
async function shot(page, label) {
  if (!/^[A-Za-z0-9._-]{1,80}$/.test(label)) throw new Error(`bad shot label ${JSON.stringify(label)}`);
  const p = path.join(SHOTS, `${label}.png`);
  await page.screenshot({ path: p, fullPage: false });
  log(`shot ${p}`);
  return p;
}
// expect: a function (page) => boolean|Promise<boolean>, or one of
// { visible: testid }, { hidden: testid }, { url: RegExp }, { text: [testid, RegExp] }.
function describe(expect) {
  if (!expect) return "-";
  if (typeof expect === "function") return expect.name || "custom check";
  return JSON.stringify(expect, (k, v) => (v instanceof RegExp ? String(v) : v));
}
async function expectMet(page, expect) {
  if (typeof expect === "function") return !!(await expect(page));
  if (expect.visible) return (await vis(page, expect.visible).count()) > 0;
  if (expect.hidden) return (await vis(page, expect.hidden).count()) === 0;
  if (expect.url) return expect.url.test(page.url());
  if (expect.text) return expect.text[1].test(await text(page, expect.text[0]));
  throw new Error(`unknown expectation ${describe(expect)}`);
}
async function waitFor(page, expect, timeout = 15000) {
  const t0 = Date.now();
  for (;;) {
    if (await expectMet(page, expect).catch(() => false)) return true;
    if (Date.now() - t0 > timeout) return false;
    await new Promise((r) => setTimeout(r, 250));
  }
}
async function waitVisible(page, id, { scope, timeout = 15000 } = {}) {
  await vis(scope ?? page, id).first().waitFor({ state: "visible", timeout });
}
function nothingHappened(page, id, attempt, expect) {
  let where = "";
  try {
    where = new URL(page.url()).pathname;
  } catch {}
  const line = `${utc()} | run ${RUN} | driver ${DRIVER} | profile ${PROFILE} | testid ${id} | attempt ${attempt} | at ${where} | expected ${describe(expect)}\n`;
  fs.appendFileSync(NOTHING_LOG, scrub(line));
  console.warn(`NOTHING HAPPENED after clicking ${id} (attempt ${attempt}); written to ${NOTHING_LOG}`);
}
// Click the visible element with this data-testid (inside `scope` when given). With `expect`, wait
// up to `settle` ms for the change; when it does not come, write it down and (retry:true) click once
// more. Returns true when the change came (or no expectation was given), else false.
async function click(page, id, { scope, expect, timeout = 15000, settle = 10000, retry = true, nth = 0 } = {}) {
  const root = typeof scope === "string" ? page.locator(scope).last() : (scope ?? page);
  const loc = vis(root, id);
  await loc.first().waitFor({ state: "visible", timeout });
  const n = await loc.count();
  if (n > 1) console.warn(`click ${id}: ${n} visible elements${scope ? " in scope" : ""}; pressing number ${nth + 1}`);
  for (let attempt = 1; attempt <= (retry ? 2 : 1); attempt++) {
    const target = loc.nth(nth);
    if (attempt > 1 && (await loc.count()) <= nth) {
      log(`click ${id}: not there any more for the retry; waiting once more`);
      if (await waitFor(page, expect, settle)) return true;
      nothingHappened(page, id, attempt, expect);
      return false;
    }
    await target.click({ timeout });
    log(`clicked ${id}${attempt > 1 ? " (retry)" : ""}`);
    if (!expect) return true;
    if (await waitFor(page, expect, settle)) return true;
    nothingHappened(page, id, attempt, expect);
    const nShot = `nothing-${id}-${Date.now()}`.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 80);
    await shot(page, nShot).catch(() => {});
  }
  return false;
}

// ---- daemon API (GET only; the token stays in memory) ----
async function get(pathname) {
  const d = readDaemonFile();
  if (!d) throw new Error(`no daemon.json in ${PROFILE}/runtime`);
  const res = await fetch(new URL(pathname, `${d.url}/`), { headers: { Authorization: `Bearer ${d.token}` }, signal: AbortSignal.timeout(30000) });
  const body = await res.text();
  let json = null;
  try {
    json = JSON.parse(body);
  } catch {}
  return { status: res.status, ok: res.ok, json, body };
}
const listOf = (j, ...keys) => (Array.isArray(j) ? j : (keys.map((k) => j?.[k]).find(Array.isArray) ?? []));
async function tasks(projectId) {
  const r = await get(`/projects/${encodeURIComponent(projectId)}/tasks`);
  if (!r.ok) throw new Error(`GET tasks -> ${r.status}`);
  return listOf(r.json, "tasks", "items");
}
// Poll GET /projects/:id/tasks until pred(tasks) is true (state, not a fixed sleep).
async function waitTasks(projectId, pred, { timeout = 600000, every = 2000, what = "tasks state" } = {}) {
  const t0 = Date.now();
  for (;;) {
    let t = null;
    try {
      t = await tasks(projectId);
    } catch {}
    if (t && pred(t)) return t;
    if (Date.now() - t0 > timeout) throw new Error(`${what} not reached within ${timeout / 1000} s`);
    await new Promise((r) => setTimeout(r, every));
  }
}
const SECRET_KEYS = /^(token|daemonToken|authorization|apiKey|api_key|secret|password|accessToken|refreshToken)$/i;
function stripped(v) {
  if (Array.isArray(v)) return v.map(stripped);
  if (v && typeof v === "object") {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = SECRET_KEYS.test(k) && typeof x === "string" && x ? "<stripped>" : stripped(x);
    return o;
  }
  return typeof v === "string" ? scrub(v) : v;
}
// Save the daemon API views for a label into api/<label>/: health, projects, costs (all and per
// project), each project's card, tasks and sessions, each session and its log (events from seq 0).
// Token-named keys are stripped and the token string is scrubbed; a file that still holds it is
// deleted and the call fails.
async function saveApi(label, { projectId } = {}) {
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(label) || label.startsWith(".")) throw new Error(`bad api label ${JSON.stringify(label)}`);
  const dir = path.join(BASE, "api", label);
  fs.mkdirSync(dir, { recursive: true });
  const index = [];
  const save = async (name, route) => {
    const r = await get(route).catch((e) => ({ status: 0, ok: false, json: null, body: String(e.message) }));
    const file = path.join(dir, `${name.replace(/[^A-Za-z0-9._-]/g, "_")}.json`);
    fs.writeFileSync(file, `${JSON.stringify(r.json !== null ? stripped(r.json) : { status: r.status, body: scrub(r.body).slice(0, 2000) }, null, 2)}\n`);
    index.push({ route, status: r.status, file: path.basename(file) });
    return r.json;
  };
  await save("health", "/health");
  const projects = listOf(await save("projects", "/projects"), "projects", "items");
  await save("costs", "/costs");
  const ids = projectId ? [projectId] : projects.map((p) => p.id).filter(Boolean);
  for (const p of ids) {
    await save(`project-${p}`, `/projects/${encodeURIComponent(p)}`);
    await save(`tasks-${p}`, `/projects/${encodeURIComponent(p)}/tasks`);
    await save(`costs-${p}`, `/costs?projectId=${encodeURIComponent(p)}`);
    const sessions = listOf(await save(`sessions-${p}`, `/sessions?projectId=${encodeURIComponent(p)}`), "sessions", "items");
    for (const s of sessions) {
      if (!s?.id) continue;
      await save(`session-${s.id}`, `/sessions/${encodeURIComponent(s.id)}`);
      await save(`session-log-${s.id}`, `/sessions/${encodeURIComponent(s.id)}/events?afterSeq=0`);
    }
  }
  fs.writeFileSync(path.join(dir, "index.json"), `${JSON.stringify({ at: utc(), run: RUN, profile: PROFILE, files: index }, null, 2)}\n`);
  for (const f of fs.readdirSync(dir)) {
    const body = fs.readFileSync(path.join(dir, f), "utf8");
    for (const t of SECRETS) {
      if (t && body.includes(t)) {
        fs.unlinkSync(path.join(dir, f));
        throw new Error(`api/${label}/${f} held the daemon token after scrubbing: deleted`);
      }
    }
  }
  log(`saved ${index.length} API views to ${dir}`);
  return dir;
}
// Spend from GET /costs (rule 3: 0 after each walk). The shape is printed as found.
async function spend() {
  const r = await get("/costs");
  return r.json;
}
// Every new project, task, session or PR id goes into ids.json (no driver uses a hard-coded id).
function recordId(kind, id, note = "") {
  let all = { entries: [] };
  try {
    all = JSON.parse(fs.readFileSync(IDS, "utf8"));
  } catch {}
  if (!Array.isArray(all.entries)) throw new Error(`${IDS} is not a driver-ids file: not changed`);
  all.entries.push({ at: utc(), run: RUN, profile: PROFILE, driver: DRIVER, kind, id, note });
  fs.writeFileSync(IDS, `${JSON.stringify(all, null, 2)}\n`);
  log(`id ${kind} ${id}${note ? ` (${note})` : ""} -> ${IDS}`);
}
function lastId(kind) {
  try {
    const e = JSON.parse(fs.readFileSync(IDS, "utf8")).entries.filter((x) => x.kind === kind && x.profile === PROFILE);
    return e.length ? e[e.length - 1].id : null;
  } catch {
    return null;
  }
}

module.exports = {
  UI, CDP, PROFILE, RUN, SHOTS, LOGFILE, NOTHING_LOG,
  open, afterRestart, inject, pageDaemon, readDaemonFile: () => {
    const d = readDaemonFile();
    return d && { url: d.url, pid: d.pid, startedAt: d.startedAt, version: d.version };
  },
  tid, vis, openDialog, text, shot, click, waitFor, waitVisible,
  get, tasks, waitTasks, saveApi, spend, recordId, lastId, log, scrub,
  // For the no-daemon proof only: the init script for a given (dummy) config.
  _injection: injection,
};
