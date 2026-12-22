// R1 (step 4 paid run, book swap shelf on fr-4): shared helpers on top of r-common.cjs / lib4.cjs.
// S4_PROFILE=/home/frp/fr-4 and S4_RUN=r1 are required (shots/r1, real-shots/r1, api/r1-*).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const C = require("./r-common.cjs");

if (C.PROFILE !== "/home/frp/fr-4") throw new Error(`R1 drivers run on /home/frp/fr-4 only (got ${C.PROFILE})`);
if (C.RUN !== "r1") throw new Error(`R1 drivers need S4_RUN=r1 (got ${C.RUN})`);

const BASE = "/tmp/frbench/step4";
const STATE = path.join(BASE, "state", "r1.json");
const API = path.join(BASE, "api", "r1");
fs.mkdirSync(API, { recursive: true });
fs.mkdirSync(path.dirname(STATE), { recursive: true });

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE, "utf8"));
  } catch {
    return { lines_done: [], next_line: "1", project_id: null, tasks: [], pull_requests: [], open_questions: [], running: [], ledger: {} };
  }
}
function writeState(patch) {
  const s = { ...readState(), ...patch, updated_at: new Date().toISOString() };
  fs.writeFileSync(STATE, `${JSON.stringify(s, null, 1)}\n`);
  C.log(`state written: ${STATE}`);
  return s;
}
// Save one JSON body (already fetched) into api/r1/<name>.json, scrubbed.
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
  const r = spawnSync("bash", [path.join(BASE, "drive", "r1-ledger.sh"), "show"], { encoding: "utf8", timeout: 30000 });
  const t = C.clean(r.stdout);
  C.log(`LEDGER: ${t}`);
  const m = /fr-4 cost_ledger USD ([0-9.]+) CHF ([0-9.]+) rows (\d+)/.exec(r.stdout || "");
  return m ? { usd: Number(m[1]), chf: Number(m[2]), rows: Number(m[3]), text: t } : { usd: null, chf: null, rows: null, text: t };
}
function precheck(est) {
  const r = spawnSync("bash", [path.join(BASE, "drive", "r1-ledger.sh"), "precheck", String(est)], { encoding: "utf8", timeout: 30000 });
  C.log(`PRECHECK: ${C.clean(r.stdout)} (exit ${r.status})`);
  if (r.status !== 0) throw new Error(`STOP: ledger precheck refused (exit ${r.status}): ${C.clean(r.stdout)}`);
}
function ledgerLine(item, note) {
  const r = spawnSync("bash", [path.join(BASE, "drive", "r1-ledger.sh"), "line", item, note], { encoding: "utf8", timeout: 60000 });
  C.log(`LEDGER LINE: ${C.clean(r.stdout)} ${C.clean(r.stderr)} (exit ${r.status})`);
  return r.stdout;
}
// One frame of what a person reads: main text of the page.
async function readMain(page, n = 6000) {
  return C.mainText(page, n);
}
module.exports = { ...C, C, STATE, API, readState, writeState, saveJson, getSave, ledgerShow, precheck, ledgerLine, readMain };
