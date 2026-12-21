// R0-04 step 10: start a session (project header -> Start session -> Start) and watch it on the
// stand-in: the session and task states from GET /sessions and /projects/:id/tasks every 2 s,
// the session page, and the ledger. R0-14: if the create-repository card shows in the Inbox,
// press "Not now" (C.repoCardNotNow; never "Create the repository"). The session is left running for step 11
// (Stop) unless it ends by itself first.
const C = require("./r-common.cjs");
const WATCH_MS = Number(process.env.R10_WATCH_MS || 90000);
async function sessions(id) {
  const r = await C.get(`/sessions?projectId=${encodeURIComponent(id)}`);
  return Array.isArray(r.json) ? r.json : (r.json?.sessions ?? r.json?.items ?? []);
}
// Found on the first run (2026-12-21 09:40Z, api/rehearsal-10-session/): with a saved Claude
// subscription the coder does not run on the stand-in. billing-pick names the "sdk" driver for a
// subscription source (packages/runtime/src/wiring/billing-pick.ts:778), the fake source is
// disabled beside a real one (:636-657), so FORERUNNER_DAEMON_PROVIDER=fake covers chat and the
// intake but not the coder: the Agent SDK sent the placeholder sign-in to Anthropic (run row
// provider anthropic-sdk, model claude-sonnet-5-5, outcome credential_refused, 0 tokens, 3.2 s).
// Gaps pass (21 Dec): the guard refuses Start while ANY credential is saved (API key,
// subscription, sign-in, GitHub token: any one makes a real billing source, :636-657), or when
// GET /setup does not say; the old R10_ALLOW_SDK_ROUTE override is gone (rule 3).
async function sdkRouteGuard() {
  const s = (await C.get("/setup")).json;
  const cred = s?.credentials ?? s?.status?.credentials ?? null;
  C.log(`GUARD before Start: GET /setup credentials ${JSON.stringify(cred)}`);
  if (!cred || typeof cred !== "object" || !Object.keys(cred).length) return true;
  return Object.values(cred).some((v) => v !== false);
}
const REFUSED = "Start not pressed: a credential is saved (or GET /setup did not say), so the coder would not run on the stand-in (a subscription: through the Agent SDK, billing-pick.ts:778; the first walk's press did that: api/rehearsal-10-session/, shots rehearsal/r10c-session-page)";
C.run("r-10-session", async () => {
  const id = await C.projectId();
  const refuse = await sdkRouteGuard();
  const { page, close } = await C.open();
  if (refuse) {
    // Read the Start dialog (no model call: the ledger is compared), then close it unpressed.
    const l0 = C.ledger();
    await C.goto(page, `/projects/${encodeURIComponent(id)}`);
    await C.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
    await C.sleep(1500);
    const dlg = C.tid(page, "start-session-dialog");
    C.log(`START DIALOG: ${C.clean(await dlg.innerText()).slice(0, 1200)}`);
    C.log(`START budget field: "${await dlg.locator('input[name="budget"]').inputValue()}"`);
    await C.both(page, "r10a-start-dialog");
    await page.keyboard.press("Escape");
    await dlg.waitFor({ state: "hidden", timeout: 10000 });
    C.log("Start dialog closed with Escape; Start not pressed");
    const l1 = C.ledger();
    if (l1.rows !== l0.rows) throw new Error(`opening the Start dialog made a model call: ledger rows ${l0.rows} -> ${l1.rows}`);
    await C.stepApi("10-session");
    await close();
    throw new C.NotReachable(REFUSED);
  }
  const l0 = C.ledger();
  await C.goto(page, `/projects/${encodeURIComponent(id)}`);
  await C.click(page, "start-session", { expect: { visible: "start-session-dialog" } });
  await C.sleep(1500);
  const dlg = C.tid(page, "start-session-dialog");
  C.log(`START DIALOG: ${C.clean(await dlg.innerText()).slice(0, 1200)}`);
  C.log(`START budget field: "${await dlg.locator('input[name="budget"]').inputValue()}"`);
  await C.both(page, "r10a-start-dialog");
  const t0 = Date.now();
  await C.click(page, "confirm-start-session", { expect: { visible: "start-session-notice" }, settle: 20000 });
  C.log(`START NOTICE (${((Date.now() - t0) / 1000).toFixed(1)} s): ${await C.text(page, "start-session-notice")}`);
  await C.both(page, "r10b-start-notice");
  let sid = null;
  const open = C.tid(page, "start-session-open");
  if (await open.count()) {
    const href = await open.getAttribute("href");
    sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec(href)?.[1] ?? "");
  }
  if (!sid) sid = (await sessions(id)).map((s) => s.id).at(-1) ?? null;
  if (!sid) throw new Error("no session id after Start");
  C.recordId("session", sid, "r-10 Start session");
  await open.click().catch(() => C.goto(page, `/sessions/${encodeURIComponent(sid)}`));
  // Watch: state changes of the session and the tasks.
  let last = "";
  let ended = false;
  const w0 = Date.now();
  while (Date.now() - w0 < WATCH_MS) {
    const s = (await C.get(`/sessions/${encodeURIComponent(sid)}`)).json;
    const ss = s?.session ?? s;
    const ts = await C.tasks(id).catch(() => []);
    const now = `session ${ss?.status ?? "?"}${ss?.stopReason ? ` (${ss.stopReason})` : ""} | ${ts.map((t) => `${t.title.slice(0, 22)}: ${t.status}`).join("; ")}`;
    if (now !== last) {
      C.log(`WATCH +${((Date.now() - w0) / 1000).toFixed(0)} s: ${now}`);
      last = now;
    }
    if (/^(ended|stopped|done|finished|failed|completed)/i.test(String(ss?.status ?? ""))) {
      ended = true;
      break;
    }
    await C.sleep(2000);
  }
  await C.sleep(1000);
  C.log(`SESSION PAGE: ${await C.mainText(page, 1800)}`);
  await C.both(page, "r10c-session-page");
  await C.goto(page, `/projects/${encodeURIComponent(id)}/tasks`);
  await C.sleep(1500);
  C.log(`TASK ROWS: ${JSON.stringify((await page.locator('[data-testid="task-row"]').allInnerTexts()).map(C.clean))}`);
  await C.both(page, "r10d-tasks");
  const card = await C.repoCardNotNow(page, "r10e-repo");
  const said = card.seen;
  C.log(`INBOX: ${await C.mainText(page, 900)} | create-repository card seen: ${said}`);
  await C.both(page, "r10e-inbox");
  C.sdkLeftovers();
  if (C.realProviderLines().length) throw new Error("STOP: a billing source other than the stand-in, or a real provider, is named in daemon-shell.log");
  const l1 = C.ledger();
  C.log(`ledger rows ${l0.rows} -> ${l1.rows} (stand-in calls in the session, priced in USD by the stand-in's bookkeeping); session ${ended ? "ended by itself" : "still running (left for step 11)"}`);
  await C.stepApi("10-session");
  await close();
  const ev = (await C.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
  const evs = Array.isArray(ev) ? ev : (ev?.events ?? ev?.items ?? []);
  const endEv = evs.find((e) => e.type === "session.ended");
  if (endEv?.payload?.stopReason === "credential_wait" || evs.some((e) => e.type === "billing.fallback"))
    throw new Error(`the session did not run on the stand-in: ${endEv?.text ?? ""} (${evs.filter((e) => e.type === "billing.fallback").map((e) => e.text).join(" | ")})`);
});
