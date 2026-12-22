// R4 (step 4 run R4): shared helpers on top of r-common.cjs / lib4.cjs, copied from r2-common.cjs.
// S4_RUN=r4 and S4_PROFILE=/home/frp/fr-4 are required (fr-4b must not be started in R4)
// (shots/r4, real-shots/r4, api/r4). The ledger goes through r4-ledger.sh.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const C = require("./r-common.cjs");

if (C.PROFILE !== "/home/frp/fr-4") throw new Error(`R4 drivers run on /home/frp/fr-4 only (got ${C.PROFILE})`);
if (C.RUN !== "r4") throw new Error(`R4 drivers need S4_RUN=r4 (got ${C.RUN})`);
const PROF = path.basename(C.PROFILE);

const BASE = "/tmp/frbench/step4";
const STATE = path.join(BASE, "state", "r4.json");
const API = path.join(BASE, "api", "r4");
fs.mkdirSync(API, { recursive: true });
fs.mkdirSync(path.dirname(STATE), { recursive: true });

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE, "utf8"));
  } catch {
    return { items_done: [], next_item: "R4-01", projects: {}, tasks: {}, sessions: {}, open_questions: [], running: [], ledger: {} };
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
  const r = spawnSync("bash", [path.join(BASE, "drive", "r4-ledger.sh"), PROF, "show"], { encoding: "utf8", timeout: 30000 });
  const t = C.clean(r.stdout);
  C.log(`LEDGER: ${t}`);
  const m = new RegExp(`${PROF} cost_ledger USD ([0-9.]+) CHF ([0-9.]+) rows (\\d+)`).exec(r.stdout || "");
  return m ? { usd: Number(m[1]), chf: Number(m[2]), rows: Number(m[3]), text: t } : { usd: null, chf: null, rows: null, text: t };
}
function precheck(est) {
  const r = spawnSync("bash", [path.join(BASE, "drive", "r4-ledger.sh"), PROF, "precheck", String(est)], { encoding: "utf8", timeout: 30000 });
  C.log(`PRECHECK: ${C.clean(r.stdout)} (exit ${r.status})`);
  if (r.status !== 0) throw new Error(`STOP: ledger precheck refused (exit ${r.status}): ${C.clean(r.stdout)}`);
}
function ledgerLine(item, note) {
  const r = spawnSync("bash", [path.join(BASE, "drive", "r4-ledger.sh"), PROF, "line", item, note], { encoding: "utf8", timeout: 60000 });
  C.log(`LEDGER LINE: ${C.clean(r.stdout)} ${C.clean(r.stderr)} (exit ${r.status})`);
  return r.stdout;
}
function ledgerRows(since) {
  const r = spawnSync("bash", [path.join(BASE, "drive", "r4-ledger.sh"), PROF, "rows", since], { encoding: "utf8", timeout: 30000 });
  return r.stdout || "";
}
async function readMain(page, n = 6000) {
  return C.mainText(page, n);
}
// R4 runs its paid items in Book swap shelf (forerunner-sandbox), the only project on fr-4 that holds it.
const BSS = "01a29b6b-91ad-7796-adb0-6982453dc90f";
function projectOf() {
  return BSS;
}
module.exports = { ...C, C, PROF, STATE, API, readState, writeState, saveJson, getSave, ledgerShow, precheck, ledgerLine, ledgerRows, readMain, projectOf, BSS };
