// Gaps pass (21 Dec), gap 7: try to reproduce the 31.5 s stall of Settings -> Basics -> "Budget per
// session" -> Preview and apply pressed right after the chat budget line (findings.md 10:05:06Z;
// walks rehearsal2 and rehearsal3), in the same order as r-09-budgets.cjs, G07_TRIES times on one
// page. Each try: chat "set the project budget to <v> CHF" -> Yes, then at once /settings ->
// Budget per session -> Change -> <cap> -> Preview and apply -> Yes. Timed and logged:
//   - every browser request to the daemon (sent/done/failed, ms, and Playwright's timing:
//     requestStart after startTime = time queued before the request went out), with the
//     EventSource streams still open at the press (Chromium allows 6 connections per host);
//   - from outside the browser, during each press: GET /health every 250 ms (latency) and the
//     daemon process's CPU ticks (/proc/<pid>/stat), and daemon-shell.log lines added.
// No model call may happen (both are fixed-pattern commands): the ledger row count is compared.
const fs = require("node:fs");
const C = require("./r-common.cjs");
const TRIES = Math.min(Number(process.env.G07_TRIES || 3), 6);
const CHAT_VALUES = ["0.50", "0.60", "0.70", "0.80", "0.90", "1.10"];
const CAP_VALUES = ["3", "4", "5", "6", "7", "8"];
const ticks = (pid) => {
  try {
    const f = fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
    return Number(f[11]) + Number(f[12]);
  } catch {
    return null;
  }
};
C.run("g-07-stall", async () => {
  if (C.PROFILE !== "/home/frp/fr-4-rehearsal2") throw new Error(`wrong profile ${C.PROFILE}`);
  const id = await C.projectId();
  const dpid = C.readDaemonFile()?.pid;
  const daemonUrl = new URL(C.readDaemonFile().url);
  C.log(`project ${id}; daemon pid ${dpid} at port ${daemonUrl.port}`);
  const { page, close } = await C.open();
  const t00 = Date.now();
  const open = new Map();
  const done = [];
  const rel = () => Date.now() - t00;
  const daemonReq = (rq) => {
    try {
      return new URL(rq.url()).port === daemonUrl.port;
    } catch {
      return false;
    }
  };
  page.on("request", (rq) => {
    if (!daemonReq(rq)) return;
    open.set(rq, { at: rel(), path: new URL(rq.url()).pathname, method: rq.method(), type: rq.resourceType() });
  });
  const fin = (kind) => (rq) => {
    const o = open.get(rq);
    if (!o) return;
    open.delete(rq);
    let queued = null;
    try {
      const t = rq.timing();
      queued = t.requestStart >= 0 ? Math.round(t.requestStart) : null;
    } catch {}
    done.push({ ...o, end: rel(), kind, queued });
  };
  page.on("requestfinished", fin("done"));
  page.on("requestfailed", fin("failed"));
  const results = [];
  for (let i = 0; i < TRIES; i++) {
    const v = CHAT_VALUES[i];
    const cap = CAP_VALUES[i];
    C.log(`---- try ${i + 1} of ${TRIES}: chat budget ${v}, session cap ${cap}`);
    const l0 = C.ledger();
    const tc = Date.now();
    const r = await C.chat(page, id, `set the project budget to ${v} CHF`, { answer: "yes", timeout: 60000, label: `g07-try${i + 1}-chat` });
    C.log(`try ${i + 1}: chat read-back+Yes in ${Date.now() - tc} ms; read-back: ${C.clean(r.readback).slice(0, 200)}; answer: ${C.clean(r.after).slice(0, 200)}`);
    await C.goto(page, "/settings");
    await C.waitVisible(page, "settings-basics", { timeout: 20000 });
    const row = page.locator(`[data-testid="setting-row"][data-key="project.session_cap"]:visible`).first();
    await row.waitFor({ timeout: 15000 });
    await row.locator('[data-testid="setting-change"]').click();
    await C.waitVisible(page, "setting-value", { timeout: 10000 });
    const dlg = C.openDialog(page);
    await C.tid(dlg, "setting-value").fill(cap);
    const streams = [...open.values()].filter((o) => o.type === "eventsource");
    const others = [...open.values()].filter((o) => o.type !== "eventsource");
    C.log(`try ${i + 1}: at the press ${open.size} daemon request(s) open: ${streams.length} EventSource stream(s) [${streams.map((o) => `${o.path} (open ${rel() - o.at} ms)`).join(", ")}], ${others.length} other [${others.map((o) => `${o.method} ${o.path} (${rel() - o.at} ms)`).join(", ")}]`);
    const d0 = C.daemonLogLines();
    const c0 = ticks(dpid);
    const samples = [];
    let tp = Date.now();
    let sampling = true;
    const sampler = (async () => {
      while (sampling) {
        const s0 = Date.now();
        let st = 0;
        try {
          st = (await fetch(new URL("/health", daemonUrl), { signal: AbortSignal.timeout(40000) })).status;
        } catch {}
        samples.push({ at: Date.now() - tp, ms: Date.now() - s0, st, cpu: ticks(dpid) });
        await C.sleep(250);
      }
    })();
    const doneBefore = done.length;
    tp = Date.now();
    await C.tid(page, "setting-apply").click();
    let ok = true;
    await C.waitVisible(page, "command-pending", { timeout: 45000 }).catch(() => (ok = false));
    const ms = Date.now() - tp;
    sampling = false;
    await sampler;
    const c1 = ticks(dpid);
    const d1 = C.daemonLogLines();
    const added = fs.readFileSync(`${C.PROFILE}/logs/daemon-shell.log`, "utf8").split("\n").slice(d0 - 1, d1 - 1);
    const reqs = done.slice(doneBefore).filter((x) => x.end >= tp - t00 - 50);
    C.log(`try ${i + 1}: Preview and apply -> read-back ${ok ? `in ${ms} ms` : `NOT SHOWN within 45 s`}`);
    for (const x of reqs) C.log(`try ${i + 1}:   req ${x.method} ${x.path} [${x.type}] sent +${x.at - (tp - t00)} ms, ${x.kind} +${x.end - (tp - t00)} ms, queued ${x.queued ?? "?"} ms`);
    const still = [...open.values()].filter((o) => o.type !== "eventsource");
    if (still.length) C.log(`try ${i + 1}:   still open: ${still.map((o) => `${o.method} ${o.path}`).join(", ")}`);
    const maxH = Math.max(0, ...samples.map((s) => s.ms));
    C.log(`try ${i + 1}: outside the browser GET /health x${samples.length}: max ${maxH} ms, statuses ${[...new Set(samples.map((s) => s.st))].join("/")}; daemon CPU ticks ${c0} -> ${c1} (${c1 - c0} x 10 ms in ${ms} ms); daemon-shell.log +${d1 - d0} line(s): ${JSON.stringify(added.map((x) => x.slice(0, 140)))}`);
    await C.both(page, `g07-try${i + 1}-after-apply`);
    if (ok) {
      C.log(`try ${i + 1}: READ-BACK: ${await C.text(page, "command-pending")}`);
      await C.click(page, "command-yes", { expect: { visible: "command-done" } });
      C.log(`try ${i + 1}: DONE: ${await C.text(page, "command-done")}`);
      await C.tid(page, "command-close").click().catch(() => page.keyboard.press("Escape"));
    } else {
      await page.keyboard.press("Escape").catch(() => {});
    }
    const l1 = C.ledger();
    if (l1.rows !== l0.rows) throw new Error(`try ${i + 1}: a model call happened (ledger rows ${l0.rows} -> ${l1.rows})`);
    results.push({ try: i + 1, ms, ok, streams: streams.length, healthMax: maxH, cpuTicks: c1 - c0, daemonLines: d1 - d0 });
  }
  C.log(`SUMMARY ${JSON.stringify(results)}`);
  const slow = results.filter((r) => !r.ok || r.ms > 10000);
  C.log(slow.length ? `STALL REPEATED in ${slow.length} of ${TRIES} tries` : `stall did NOT repeat in ${TRIES} tries (slowest ${Math.max(...results.map((r) => r.ms))} ms)`);
  await C.stepApi("g07-stall");
  await close();
});
