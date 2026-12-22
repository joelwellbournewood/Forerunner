// R1 part E (R1-00) step A: Home -> New project 'watch-check' linked to /home/frp/fr4-work/watch-check
// with the brief 'A small club notes page.'; wait for the plan (intake, paid); Reject it at once on its
// Inbox card (the five runs stay alone). R0-14: a create-repository card is answered 'Not now' only.
// Logs the daemon-shell.log lines that name fr4-work (R0-15: no GitHub ask about fr4-work/watch-check).
"use strict";
const fs = require("node:fs");
const E = require("./r1e-common.cjs");
const P = require("./r1-plancard.cjs");
const NAME = "watch-check";
const BRIEF = "A small club notes page.";
const DLOG = "/home/frp/fr-4/logs/daemon-shell.log";
E.run("r1e-1-project", async () => {
  if (E.partE().project_id) throw new Error(`part E project exists already: ${E.partE().project_id}`);
  E.precheck(0.15);
  const l0 = E.ledgerShow();
  const dlogBefore = fs.readFileSync(DLOG, "utf8").length;
  E.folderState("before-project");
  const { page, close } = await E.open();
  await E.goto(page, "/");
  await E.sleep(1200);
  await E.click(page, "new-project", { expect: { visible: "new-project-dialog" }, nth: 0 });
  const dlg = E.tid(page, "new-project-dialog");
  await dlg.locator('input[name="name"]').fill(NAME);
  await dlg.locator('textarea[name="brief"]').fill(BRIEF);
  await dlg.locator('input[name="repo"]').fill(E.FOLDER);
  E.log(`NEW PROJECT DIALOG (filled): ${E.clean(await dlg.innerText()).slice(0, 700)}`);
  await E.both(page, "e1-01-new-project-filled");
  const tCreate = Date.now();
  await E.tid(page, "create-project").click();
  E.log(`pressed Create project at ${new Date(tCreate).toISOString()}`);
  await E.waitFor(page, async (p) => /\/projects\/[^/]+/.test(p.url()) || (await E.vis(p, "link-offer").count()) > 0 || (await p.locator('[data-testid="new-project-dialog"] [role="alert"]').count()) > 0, 120000);
  if ((await E.vis(page, "link-offer").count()) > 0) {
    E.log(`OFFER BOX (not expected for a folder): ${E.clean(await E.tid(page, "link-offer").innerText())}`);
    await E.both(page, "e1-01b-offer");
    throw new Error("an offer box came for a local folder; nothing pressed");
  }
  if (!/\/projects\//.test(page.url())) {
    E.log(`DIALOG: ${E.clean(await dlg.innerText().catch(() => ""))}`);
    await E.both(page, "e1-x-create-refused");
    throw new Error("the project was not created");
  }
  const id = decodeURIComponent(/\/projects\/([^/?#]+)/.exec(page.url())[1]);
  E.recordId("project", id, `R1 part E ${NAME}, folder ${E.FOLDER}`);
  E.setE({ project_id: id, name: NAME, folder: E.FOLDER, created_utc: new Date(tCreate).toISOString() });
  await E.sleep(2500);
  E.log(`PROJECT PAGE: ${await E.mainText(page, 1500)}`);
  await E.both(page, "e1-02-project-page");
  const pj = await E.getSave("e1-project", `/projects/${encodeURIComponent(id)}`);
  E.log(`GET project: repos ${JSON.stringify((pj.json?.project ?? pj.json)?.repos)} defaultRiskTier ${(pj.json?.project ?? pj.json)?.defaultRiskTier}`);
  // The plan.
  let st = null;
  const t0 = Date.now();
  for (;;) {
    st = (await E.get(`/projects/${encodeURIComponent(id)}/intake`)).json;
    if (st?.state && st.state !== "drafting") break;
    if (Date.now() - t0 > 300000) break;
    await E.sleep(1000);
  }
  E.saveJson("e1-intake", st);
  E.log(`INTAKE after ${((Date.now() - tCreate) / 1000).toFixed(1)} s: ${E.clean(JSON.stringify(st)).slice(0, 700)}`);
  if (st?.state !== "pending") {
    await E.both(page, "e1-x-intake");
    throw new Error(`the plan is not pending: ${st?.state}`);
  }
  const { card, reqId } = await P.openPlanFromBanner(page, id, "e1-03");
  const seen = await P.readPlanCard(page, card, "e1-04");
  E.saveJson("e1-plan-card", seen);
  const rej = card.locator('[data-testid="option"]').filter({ hasText: /^\s*Reject\s*$/ });
  if ((await rej.count()) !== 1) throw new Error(`Reject buttons: ${await rej.count()}`);
  await rej.click();
  E.log(`pressed Reject at ${new Date().toISOString()}`);
  await E.sleep(800);
  const box = card.locator('[data-testid="choice-pending"]');
  if (await box.count()) {
    E.log(`AFTER Reject a box: ${E.clean(await box.innerText())}`);
    if (await box.locator('[data-testid="choice-confirm-yes"]').count()) await box.locator('[data-testid="choice-confirm-yes"]').click();
    else if (await box.locator('[data-testid="choice-send"]').count()) await box.locator('[data-testid="choice-send"]').click();
  }
  await E.waitFor(page, async () => (await page.locator(`[data-testid="request"][data-request-id="${reqId}"] [data-testid="option"]`).count()) === 0, 30000);
  await E.sleep(1500);
  await E.both(page, "e1-05-after-reject");
  const rc = await E.repoCardNotNow(page, "e1-06-repo-card");
  E.log(`R0-14: card seen ${rc.seen}, Not now pressed ${rc.pressed}`);
  await E.goto(page, `/projects/${encodeURIComponent(id)}`);
  await E.sleep(2500);
  E.log(`PROJECT PAGE after Reject: ${await E.mainText(page, 1500)}`);
  await E.both(page, "e1-07-project-after-reject");
  E.saveJson("e1-intake-after-reject", (await E.get(`/projects/${encodeURIComponent(id)}/intake`)).json);
  E.saveJson("e1-tasks-after-reject", (await E.get(`/projects/${encodeURIComponent(id)}/tasks`)).json);
  const dl = fs.readFileSync(DLOG, "utf8").slice(dlogBefore);
  const hits = dl.split("\n").filter((x) => /fr4-work|watch-check/.test(x));
  E.log(`daemon-shell.log since Create: ${dl.split("\n").length} lines; lines naming fr4-work or watch-check: ${hits.length}`);
  for (const h of hits.slice(0, 20)) E.log(`  DLOG: ${E.scrub(h).slice(0, 400)}`);
  E.log(`daemon-shell.log lines naming api.github.com/repos/fr4-work: ${dl.split("\n").filter((x) => /repos\/fr4-work/.test(x)).length}`);
  E.folderState("after-project-and-reject");
  E.setE({ plan_request: reqId, plan_rejected_utc: new Date().toISOString() });
  const l1 = E.ledgerShow();
  E.log(`ledger rows ${l0.rows} -> ${l1.rows}, USD ${l0.usd} -> ${l1.usd}`);
  await close();
});
