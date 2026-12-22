// R3b (step 4 run R3b): shared helpers on top of r-common.cjs / lib4.cjs, copied from r2-common.cjs.
// S4_RUN=r3b and S4_PROFILE=/home/frp/fr-4 are required (fr-4b must not be started in R3b)
// (shots/r3b, real-shots/r3b, api/r3b). The ledger goes through r3b-ledger.sh.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const C = require("./r-common.cjs");

if (C.PROFILE !== "/home/frp/fr-4") throw new Error(`R3b drivers run on /home/frp/fr-4 only (got ${C.PROFILE})`);
if (C.RUN !== "r3b") throw new Error(`R3b drivers need S4_RUN=r3b (got ${C.RUN})`);
const PROF = path.basename(C.PROFILE);

const BASE = "/tmp/frbench/step4";
const STATE = path.join(BASE, "state", "r3b.json");
const API = path.join(BASE, "api", "r3b");
fs.mkdirSync(API, { recursive: true });
fs.mkdirSync(path.dirname(STATE), { recursive: true });

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE, "utf8"));
  } catch {
    return { items_done: [], next_item: "R3b-00", projects: {}, tasks: {}, sessions: {}, open_questions: [], running: [], ledger: {} };
  }
}
function writeState(patch) {
  const s = { ...readState(), ...patch, updated_at: new Date().toISOString() };
  fs.writeFileSync(STATE, `${JSON.stringify(s, null, 1)}\n`);
  C.log(`state written: ${STATE}`);
  return s;
}
function saveJson(name, obj) {
  if (!/^[A-Za-z0-9._-]{1,100}$/.test(name)) throw new Error(`bad name ${name}`);
  const f = path.join(API, `${name}.json`);
  fs.writeFileSync(f, `${C.scrub(JSON.stringify(obj, null, 1))}\n`);
  C.log(`saved ${f}`);
  return f;
}
async function getSave(name, route) {
  const r = await C.get(route);
  saveJson(name, r.json ?? { status: r.status, body: C.scrub(r.body).slice(0, 4000) });
  return r;
}
function ledgerShow() {
  const r = spawnSync("bash", [path.join(BASE, "drive", "r3b-ledger.sh"), PROF, "show"], { encoding: "utf8", timeout: 30000 });
  const t = C.clean(r.stdout);
  C.log(`LEDGER: ${t}`);
  const m = new RegExp(`${PROF} cost_ledger USD ([0-9.]+) CHF ([0-9.]+) rows (\\d+)`).exec(r.stdout || "");
  return m ? { usd: Number(m[1]), chf: Number(m[2]), rows: Number(m[3]), text: t } : { usd: null, chf: null, rows: null, text: t };
}
function precheck(est) {
  const r = spawnSync("bash", [path.join(BASE, "drive", "r3b-ledger.sh"), PROF, "precheck", String(est)], { encoding: "utf8", timeout: 30000 });
  C.log(`PRECHECK: ${C.clean(r.stdout)} (exit ${r.status})`);
  if (r.status !== 0) throw new Error(`STOP: ledger precheck refused (exit ${r.status}): ${C.clean(r.stdout)}`);
}
function ledgerLine(item, note) {
  const r = spawnSync("bash", [path.join(BASE, "drive", "r3b-ledger.sh"), PROF, "line", item, note], { encoding: "utf8", timeout: 60000 });
  C.log(`LEDGER LINE: ${C.clean(r.stdout)} ${C.clean(r.stderr)} (exit ${r.status})`);
  return r.stdout;
}
function ledgerRows(since) {
  const r = spawnSync("bash", [path.join(BASE, "drive", "r3b-ledger.sh"), PROF, "rows", since], { encoding: "utf8", timeout: 30000 });
  return r.stdout || "";
}
async function readMain(page, n = 6000) {
  return C.mainText(page, n);
}
// The R3b project named by S4_PKEY (state.projects[<key>].id), e.g. S4_PKEY=watch-check-c.
function projectOf(key = process.env.S4_PKEY) {
  if (!key || !/^[A-Za-z0-9._-]{1,40}$/.test(key)) throw new Error("set S4_PKEY to the R3b project key");
  const st = readState();
  const id = st.projects?.[key]?.id;
  if (!id) throw new Error(`no R3b project recorded under ${key} in ${STATE}`);
  if (id === "01a29b6b-91ad-7796-adb0-6982453dc90f") throw new Error("R3b does not use Book swap shelf");
  return id;
}
module.exports = { ...C, C, PROF, STATE, API, readState, writeState, saveJson, getSave, ledgerShow, precheck, ledgerLine, ledgerRows, readMain, projectOf };
