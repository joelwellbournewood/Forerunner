// R1 line 4: the plan names "'Approve and start' -> Start dialog, field 'Note for this session
// (optional)'". The code (intake.ts startForPerson, step P) starts the session at once with no
// dialog, so the documented way round is tried once, before the press: the Overview's 'Note for
// the next session' (user-guide 955: a note that names no task reaches every task's brief; the
// review quotes the person's notes, task-context.ts personNotesOn). If a Start dialog appears
// anyway, the note is typed there as the plan says. Figures: the card's total, the Overview, the
// start check, and the session's own promise, recorded side by side.
"use strict";
const fs = require("node:fs");
const R = require("./r1-common.cjs");
const P = require("./r1-plancard.cjs");
const NOTE = "Every list on a page ends with the line 'Take one, leave one.'";
R.run("r1-4", async () => {
  const st = R.readState();
  const id = st.project_id;
  const req3 = st.plan_requests.plan3;
  const enc = encodeURIComponent(id);
  R.precheck(3.0);
  const { page, close } = await R.open();
  // Figures before the press.
  const sc0 = await R.getSave("l4-start-check-before", `/projects/${enc}/start-check`);
  R.log(`START CHECK before: ${R.clean(JSON.stringify(sc0)).slice(0, 700)}`);
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(1500);
  const ov0 = await R.mainText(page, 2500);
  R.log(`OVERVIEW before: ${ov0}`);
  await R.both(page, "l4-01-overview-before");
  // The way round: the Overview's note box.
  const box = page.locator('textarea[aria-label="Note for the next session"], input[aria-label="Note for the next session"]').first();
  await box.waitFor({ timeout: 15000 });
  await box.fill(NOTE);
  await page.locator('[data-testid="queue-add"]').click();
  await R.sleep(1500);
  const queue = await R.getSave("l4-queue-after-note", `/projects/${enc}/queue`);
  const mine = (Array.isArray(queue) ? queue : queue?.items ?? []).filter((q) => q.text === NOTE);
  R.log(`NOTE saved on the Overview: ${mine.length} queue item(s) with the text; ${JSON.stringify(mine.map((q) => ({ id: q.id, kind: q.kind, status: q.status, author_human: q.author_human ?? q.authorHuman ?? null })))}`);
  R.log(`OVERVIEW note area: ${R.clean(await page.locator("section, div").filter({ hasText: "Note for the next session" }).last().innerText().catch(() => "")).slice(0, 600)}`);
  await R.both(page, "l4-02-note-saved");
  // The plan card.
  await R.goto(page, `/inbox#card-${encodeURIComponent(req3)}`);
  const card = page.locator(`[data-testid="request"][data-request-id="${req3}"]`);
  await card.waitFor({ timeout: 30000 });
  await R.sleep(1000);
  const total = R.clean(await card.locator('[data-testid="intake-total"]').innerText());
  const approveLine = R.clean(await card.locator('[data-testid="option"]').filter({ hasText: /^\s*Approve and start\s*$/ }).locator("xpath=..").innerText());
  R.log(`CARD total: "${total}"; Approve line: "${approveLine}"`);
  await card.scrollIntoViewIfNeeded();
  await R.both(page, "l4-03-card-before-approve");
  const t0 = Date.now();
  await card.locator('[data-testid="option"]').filter({ hasText: /^\s*Approve and start\s*$/ }).click();
  R.log(`pressed Approve and start at ${new Date(t0).toISOString()}`);
  await R.sleep(800);
  if (await card.locator('[data-testid="choice-confirm-yes"]').count()) {
    R.log(`CONFIRM: ${R.clean(await card.locator('[data-testid="choice-confirm"]').innerText())}`);
    await card.locator('[data-testid="choice-confirm-yes"]').click();
  }
  // A Start dialog?
  const dlg = page.getByRole("dialog");
  let dialog = null;
  const sawDialog = await R.waitFor(page, async () => (await dlg.count()) > 0 && /Note for this session/i.test(await dlg.first().innerText().catch(() => "")), 8000);
  if (sawDialog) {
    dialog = R.clean(await dlg.first().innerText());
    R.log(`START DIALOG: ${dialog}`);
    await R.both(page, "l4-04-start-dialog");
    await dlg.first().getByLabel(/Note for this session/i).fill(NOTE);
    await dlg.first().getByRole("button", { name: /^Start/ }).click();
    R.log("typed the note in the Start dialog and pressed Start");
  } else R.log("NO START DIALOG within 8 s of Approve and start");
  await R.waitFor(page, async () => (await page.locator(`[data-testid="request"][data-request-id="${req3}"] [data-testid="option"]`).count()) === 0, 60000);
  await R.sleep(2500);
  const inboxAfter = await R.mainText(page, 2000);
  R.log(`INBOX after approval (${((Date.now() - t0) / 1000).toFixed(1)} s): ${inboxAfter}`);
  await R.both(page, "l4-05-inbox-after-approve");
  // The session, its promise, the tasks.
  let sessions = null;
  for (let i = 0; i < 30; i++) {
    sessions = (await R.get(`/sessions?projectId=${enc}`)).json;
    const list = Array.isArray(sessions) ? sessions : sessions?.sessions ?? [];
    if (list.length) break;
    await R.sleep(1000);
  }
  R.saveJson("l4-sessions", sessions);
  const list = Array.isArray(sessions) ? sessions : sessions?.sessions ?? [];
  const s1 = list[0] ?? null;
  R.log(`SESSIONS: ${list.length}; first ${R.clean(JSON.stringify(s1)).slice(0, 900)}`);
  const intake = await R.getSave("l4-intake-after", `/projects/${enc}/intake`);
  R.log(`INTAKE after: ${R.clean(JSON.stringify(intake)).slice(0, 600)}`);
  const tasks = (await R.get(`/projects/${enc}/tasks`)).json;
  R.saveJson("l4-tasks", tasks);
  const tl = Array.isArray(tasks) ? tasks : tasks?.tasks ?? [];
  for (const t of tl) R.log(`TASK ${t.id} "${t.title}" ${t.specialist} ${t.status} budget ${JSON.stringify(t.budget ?? t.budgetUsdMicro ?? null)} dependsOn ${JSON.stringify(t.dependsOn ?? null)}`);
  const sc1 = await R.getSave("l4-start-check-after", `/projects/${enc}/start-check`);
  R.log(`START CHECK after: ${R.clean(JSON.stringify(sc1)).slice(0, 700)}`);
  if (s1?.id) {
    const ev = (await R.get(`/sessions/${encodeURIComponent(s1.id)}/events?afterSeq=0`)).json;
    R.saveJson("l4-session-events-first", ev);
    const evs = Array.isArray(ev) ? ev : ev?.events ?? [];
    for (const e of evs.slice(0, 40)) R.log(`EVENT ${e.seq} ${e.type} ${R.clean(JSON.stringify(e.payload ?? {})).slice(0, 300)}`);
  }
  // The Overview after the approval.
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(2500);
  const ov1 = await R.mainText(page, 3000);
  R.log(`OVERVIEW after: ${ov1}`);
  await R.both(page, "l4-06-overview-after");
  const prs = await R.getSave("l4-pull-requests-after", `/projects/${enc}/pull-requests`);
  R.log(`PULL REQUESTS view: ${R.clean(JSON.stringify(prs)).slice(0, 900)}`);
  const costs = await R.getSave("l4-costs", `/costs?projectId=${enc}`);
  R.log(`COSTS: ${R.clean(JSON.stringify(costs)).slice(0, 500)}`);
  fs.writeFileSync("/tmp/frbench/step4/logs/r1/l4-figures.json", JSON.stringify({ at: new Date().toISOString(), card_total: total, approve_line: approveLine, start_dialog: dialog, start_check_before: sc0, start_check_after: sc1, session: s1, overview_before: ov0, overview_after: ov1 }, null, 1));
  R.writeState({ lines_done: ["1", "2", "2a", "3", "4"], next_line: "4a", session_ids: list.map((s) => s.id), task_ids: tl.map((t) => ({ id: t.id, title: t.title, specialist: t.specialist })), note_given: sawDialog ? "Start dialog" : "Overview 'Note for the next session' (way round)" });
  // End on the Inbox for line 4a.
  await R.goto(page, "/inbox");
  await R.sleep(800);
  await close();
});
