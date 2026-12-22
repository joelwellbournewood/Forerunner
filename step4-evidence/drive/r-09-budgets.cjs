// R0-04 step 9: budgets. (a) The chat line "set the project budget to 0.50 CHF" -> read-back ->
// Yes. intent.ts matchScopedBudget (packages/commands/src/intent.ts:1088-1124) reads it with a
// fixed pattern, so no model call may happen: the cost ledger's row count (every stand-in call is
// booked there; the stand-in itself writes no log line) must not change, and the daemon-shell.log
// lines added are listed. (b) Settings -> Basics -> "Budget per session" (this project's row) ->
// Change -> CHF 3 -> Preview and apply -> Yes, again with no ledger change.
const C = require("./r-common.cjs");
const LINE = "set the project budget to 0.50 CHF";
C.run("r-09-budgets", async () => {
  const id = await C.projectId();
  const { page, close } = await C.open();
  const proj0 = (await C.get(`/projects/${encodeURIComponent(id)}`)).json;
  C.log(`project budget before: ${JSON.stringify(proj0?.budget ?? proj0?.project?.budget ?? null)}`);
  // (a) chat (skipped on a rerun when the budget is already CHF 0.50: the chat then answers
  // "already CHF 0.50" with no read-back, which the first run of this walk recorded)
  const already = (proj0?.budget ?? proj0?.project?.budget)?.chfMicro === 500000;
  const l1 = already ? C.ledger() : await chatPart();
  if (already) C.log("project budget is already CHF 0.50 (an earlier run of this step set it): chat part skipped");
  async function chatPart() {
  const l0 = C.ledger();
  const d0 = C.daemonLogLines();
  const r = await C.chat(page, id, LINE, { answer: "yes", timeout: 60000, label: "r09a-chat-budget" });
  C.log(`BUDGET READ-BACK: ${r.readback}`);
  C.log(`BUDGET ANSWER: ${r.after}`);
  const l1 = C.ledger();
  const d1 = C.daemonLogLines();
  const added = require("node:fs").readFileSync(`${C.PROFILE}/logs/daemon-shell.log`, "utf8").split("\n").slice(d0 - 1, d1 - 1);
  C.log(`chat budget: ledger rows ${l0.rows} -> ${l1.rows}; daemon-shell.log lines ${d0} -> ${d1}; added: ${JSON.stringify(added.map((x) => x.replace(/^\S+\s+\S+\s+/, "").slice(0, 60)))}`);
  if (!r.readback) throw new Error("no read-back for the budget line");
  if (l1.rows !== l0.rows) throw new Error(`the budget line made a model call: ledger rows ${l0.rows} -> ${l1.rows}`);
  const proj1 = (await C.get(`/projects/${encodeURIComponent(id)}`)).json;
  C.log(`project budget after: ${JSON.stringify(proj1?.budget ?? proj1?.project?.budget ?? null)}`);
  return l1;
  }
  // (b) Settings -> Budget per session
  await C.goto(page, "/settings");
  await C.waitVisible(page, "settings-basics", { timeout: 20000 });
  const row = page.locator(`[data-testid="setting-row"][data-key="project.session_cap"]:visible`).first();
  await row.waitFor({ timeout: 15000 });
  C.log(`SESSION CAP ROW: ${C.clean(await row.innerText())}`);
  await row.locator('[data-testid="setting-change"]').click();
  await C.waitVisible(page, "setting-value", { timeout: 10000 });
  const dlg = C.openDialog(page);
  C.log(`SESSION CAP CHANGE DIALOG: ${C.clean(await dlg.innerText()).slice(0, 700)}`);
  await C.tid(dlg, "setting-value").fill("3");
  await C.both(page, "r09b-session-cap-typed-3");
  // Walk rehearsal2 (09:53Z): Preview and apply stayed busy over 10 s with no read-back. Log
  // every request this press sends (path and timing only) and give the answer up to 45 s.
  const t0 = Date.now();
  const netLog = (kind) => (rq) => {
    const u = new URL(rq.url());
    if (u.port === "2870") return;
    C.log(`net ${kind} +${Date.now() - t0} ms ${rq.method()} ${u.pathname}${kind === "failed" ? ` (${rq.failure()?.errorText})` : ""}`);
  };
  page.on("request", netLog("sent"));
  page.on("requestfinished", netLog("done"));
  page.on("requestfailed", netLog("failed"));
  await C.tid(page, "setting-apply").click();
  await C.waitVisible(page, "command-pending", { timeout: 45000 });
  C.log(`Preview and apply -> read-back in ${Date.now() - t0} ms`);
  if (Date.now() - t0 > 10000) C.log(`SLOW: the read-back took ${Date.now() - t0} ms`);
  page.removeAllListeners("request");
  page.removeAllListeners("requestfinished");
  page.removeAllListeners("requestfailed");
  C.log(`SESSION CAP READ-BACK (decision ${await C.tid(page, "command-pending").getAttribute("data-decision")}): ${await C.text(page, "command-pending")}`);
  C.log(`SESSION CAP yes button: "${await C.text(page, "command-yes")}"`);
  await C.both(page, "r09c-session-cap-readback");
  await C.click(page, "command-yes", { expect: { visible: "command-done" } });
  C.log(`SESSION CAP DONE: ${await C.text(page, "command-done")}`);
  await C.both(page, "r09d-session-cap-done");
  await C.tid(page, "command-close").click().catch(() => page.keyboard.press("Escape"));
  await page.reload();
  await row.waitFor({ timeout: 15000 });
  const after = C.clean(await row.innerText());
  C.log(`SESSION CAP ROW AFTER: ${after}`);
  await C.both(page, "r09e-session-cap-row");
  if (!/CHF 3\.00/.test(after)) throw new Error(`Budget per session does not read CHF 3.00 after: ${after}`);
  const l2 = C.ledger();
  C.log(`settings budget: ledger rows ${l1.rows} -> ${l2.rows}`);
  if (l2.rows !== l1.rows) throw new Error("the Settings change made a model call");
  await C.stepApi("09-budgets");
  await close();
});
