// R0-04 step 11: Stop, both kinds the session page offers while a session runs
// (apps/ui/src/pages/SessionPage.tsx:674-710): "Stop after this task" (stop-after-task, shown while
// status is running) and "Stop now" (stop-now -> stop-now-confirm -> stop-session).
// Gaps pass (21 Dec, profile fr-4-rehearsal2, no credential saved): for each kind, the session
// step 10 left running is used when there is one, else a new session is started (project header
// -> Start session -> Start), after the rule-3 guard (GET /setup: every credential false, else
// STOP). The session page is then polled every 150 ms and the stop button pressed as soon as it
// shows; when the session ends by itself first, that is recorded (with how long it ran) and the
// kind counts as not reachable. After each: session status, the session's events, the task
// rows, the run indicator's words, the ledger (stand-in rows only), the SDK files check and the
// daemon log check for a non-stand-in billing source. Exit 0 when both kinds were pressed, 5 when
// a kind could not be (the stand-in's run ended before the button showed), 1 on a failure.
const C = require("./r-common.cjs");
const ENDED = /^(stopped|completed|failed|killed)$/;
const KINDS = (process.env.R11_KINDS || "after_task,now").split(",").map((s) => s.trim()).filter(Boolean);
async function session(sid) {
  const s = (await C.get(`/sessions/${encodeURIComponent(sid)}`)).json;
  return s?.session ?? s;
}
async function events(sid) {
  const ev = (await C.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
  return Array.isArray(ev) ? ev : (ev?.events ?? ev?.items ?? []);
}
async function startSession(page, id, tag) {
  await C.credentialsGuard("Start");
  await C.goto(page, `/projects/${encodeURIComponent(id)}`);
  await C.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
  await C.sleep(800);
  const dlg = C.tid(page, "start-session-dialog");
  C.log(`START DIALOG: ${C.clean(await dlg.innerText()).slice(0, 900)}`);
  await C.both(page, `${tag}a-start-dialog`);
  const t0 = Date.now();
  await C.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
  C.log(`START NOTICE (${Date.now() - t0} ms): ${await C.text(page, "start-session-notice")}`);
  const open = C.tid(page, "start-session-open");
  let sid = null;
  if (await open.count()) sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec((await open.getAttribute("href")) ?? "")?.[1] ?? "");
  if (!sid) {
    const r = await C.get(`/sessions?projectId=${encodeURIComponent(id)}`);
    sid = (Array.isArray(r.json) ? r.json : (r.json?.sessions ?? r.json?.items ?? [])).map((s) => s.id).at(-1) ?? null;
  }
  if (!sid) throw new Error("no session id after Start");
  C.recordId("session", sid, `r-11 Start for stop kind ${tag}`);
  return { sid, startedAt: t0 };
}
C.run("r-11-stop", async () => {
  const id = await C.projectId();
  const { page, close } = await C.open();
  // Gaps pass, second walk: the first press of "Stop after this task" (10:52:07.38Z) left no trace
  // in the session (it ran on for 1.4 s and ended "completed", not "stopped_after_task"), so every
  // stop request is now timed: sent, answered, and how long it waited in the browser (queued).
  const netT0 = Date.now();
  const stopReq = (rq) => /\/sessions\/[^/]+\/(pause|stop)$/.test(new URL(rq.url()).pathname);
  page.on("request", (rq) => {
    if (stopReq(rq)) C.log(`net sent +${Date.now() - netT0} ms ${rq.method()} ${new URL(rq.url()).pathname} at ${C.utc()}`);
  });
  page.on("requestfinished", async (rq) => {
    if (!stopReq(rq)) return;
    const t = rq.timing();
    const r = await rq.response().catch(() => null);
    C.log(`net done ${rq.method()} ${new URL(rq.url()).pathname} -> ${r?.status()} at ${C.utc()} (queued ${Math.round(t.requestStart)} ms, answer after ${Math.round(t.responseStart - t.requestStart)} ms)`);
  });
  page.on("requestfailed", (rq) => {
    if (stopReq(rq)) C.log(`net FAILED ${rq.method()} ${new URL(rq.url()).pathname}: ${rq.failure()?.errorText} at ${C.utc()}`);
  });
  const l0 = C.ledger();
  const outcome = {};
  let carried = C.runId("session");
  for (const kind of KINDS) {
    if (!["after_task", "now"].includes(kind)) throw new Error(`unknown stop kind ${kind}`);
    const tag = `r11-${kind === "now" ? "now" : "after"}`;
    let sid = null;
    let t0 = Date.now();
    if (carried && !ENDED.test(String((await session(carried))?.status))) {
      sid = carried;
      C.log(`${kind}: using the session step 10 left running (${sid})`);
    } else {
      const ready = (await C.tasks(id)).filter((t) => /^(ready|queued|todo|planned)$/i.test(String(t.status)));
      C.log(`${kind}: tasks ready to run: ${ready.length} ${JSON.stringify(ready.map((t) => t.title))}`);
      if (!ready.length) {
        outcome[kind] = "no task left to run";
        continue;
      }
      ({ sid, startedAt: t0 } = await startSession(page, id, tag));
    }
    carried = null;
    await C.goto(page, `/sessions/${encodeURIComponent(sid)}`);
    const btn = kind === "now" ? "stop-now" : "stop-after-task";
    let pressedAt = null;
    let st = null;
    const w0 = Date.now();
    while (Date.now() - w0 < 60000) {
      st = String((await session(sid))?.status ?? "?");
      if (ENDED.test(st)) break;
      const b = page.locator(`[data-testid="${btn}"]:visible:not([disabled])`);
      if (await b.count()) {
        C.log(`${kind}: "${C.clean(await b.first().innerText())}" shown ${Date.now() - t0} ms after Start (session ${st}); pressing`);
        await b.first().click();
        if (kind === "now") {
          await C.waitVisible(page, "stop-now-confirm", { timeout: 5000 });
          C.log(`${kind}: CONFIRM: ${C.clean(await C.text(page, "stop-now-confirm"))}`);
          await C.both(page, `${tag}b-confirm`);
          await C.tid(page, "stop-session").click();
        }
        pressedAt = Date.now();
        C.log(`${kind}: pressed ${kind === "now" ? "Stop now -> Stop now" : "Stop after this task"} at ${C.utc()}`);
        break;
      }
      await C.sleep(150);
    }
    await C.both(page, `${tag}c-after-press`);
    let end = null;
    const e0 = Date.now();
    while (Date.now() - e0 < 120000) {
      const s = await session(sid);
      if (ENDED.test(String(s?.status))) {
        end = s;
        break;
      }
      await C.sleep(1000);
    }
    await C.sleep(1500);
    C.log(`${kind}: session ${sid} ${end ? `ended: status ${end.status}, stopReason ${end.stopReason ?? end.stop_reason ?? "-"}` : "still not ended after 120 s"}${pressedAt ? `, ${((Date.now() - pressedAt) / 1000).toFixed(1)} s after the press` : ""}`);
    C.log(`${kind}: SESSION PAGE: ${await C.mainText(page, 1500)}`);
    const ind = page.locator('[data-testid^="run-indicator"]').first();
    C.log(`${kind}: RUN INDICATOR: ${C.clean(await ind.innerText().catch(() => "(none)"))}`);
    await C.both(page, `${tag}d-ended`);
    const evs = await events(sid);
    C.log(`${kind}: EVENTS (${evs.length}): ${JSON.stringify(evs.map((e) => `${e.type}: ${C.clean(e.text ?? "").slice(0, 160)}`)).slice(0, 4000)}`);
    const ts = await C.tasks(id);
    C.log(`${kind}: TASKS: ${JSON.stringify(ts.map((t) => `${t.title}: ${t.status}`))}`);
    C.sdkLeftovers();
    if (C.realProviderLines().length) throw new Error("STOP: a billing source other than the stand-in, or a real provider, is named in daemon-shell.log");
    outcome[kind] = pressedAt ? `pressed; session ${end?.status ?? "not ended"}` : `not pressed: the session ended by itself (${st}) ${Date.now() - t0} ms after Start, before "${btn}" showed`;
  }
  await C.goto(page, `/projects/${encodeURIComponent(id)}/tasks`);
  await C.sleep(1500);
  C.log(`TASK ROWS: ${JSON.stringify((await page.locator('[data-testid="task-row"]').allInnerTexts()).map(C.clean))}`);
  await C.both(page, "r11e-tasks");
  const l1 = C.ledger();
  C.log(`ledger rows ${l0.rows} -> ${l1.rows}, USD ${l1.usd}`);
  C.log(`OUTCOME ${JSON.stringify(outcome)}`);
  await C.stepApi("11-stop");
  await close();
  const notPressed = KINDS.filter((k) => !String(outcome[k] ?? "").startsWith("pressed"));
  if (notPressed.length) throw new C.NotReachable(`not pressed: ${notPressed.map((k) => `${k} (${outcome[k]})`).join("; ")}`);
});
