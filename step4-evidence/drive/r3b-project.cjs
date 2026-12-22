// R3b: Home -> New project, app-made (no folder, no repository: the "Repository link" left empty),
// with a name and a brief; waits for the plan (the intake, a paid call), opens it through the
// banner's 'Open the plan', reads the plan card as a person sees it (every task row, totals,
// decision line, full decision record; screenshot), saves the proposal from GET /inbox (criteria,
// dependsOn, specialists, budgets), then presses Reject (plans only; the R1 checker: Reject has no
// reason box). R0-14: a 'Create a repository' card is answered 'Not now' only, never 'Create'.
// Modelled on r1e-1-project.cjs and r2-project-4b.cjs.
// Usage: S4_PROFILE=/home/frp/fr-4 S4_RUN=r3b PROJ_EST=0.15 node r3b-project.cjs <key> <name> <brief>
"use strict";
const R = require("./r3b-common.cjs");
const P = require("./r3b-plancard.cjs");
const [KEY, NAME, BRIEF] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(KEY || "") || !NAME || !BRIEF) throw new Error("usage: r3b-project.cjs <key> <name> <brief>");
R.run(`r3b-project-${KEY}`, async () => {
  const st0 = R.readState();
  if (st0.projects?.[KEY]?.id) throw new Error(`project ${KEY} exists already: ${st0.projects[KEY].id}`);
  R.precheck(process.env.PROJ_EST || "0.15");
  const l0 = R.ledgerShow();
  const out = { key: KEY, name: NAME, brief: BRIEF };
  const { page, close } = await R.open();
  await R.goto(page, "/");
  await R.sleep(1500);
  await R.click(page, "new-project", { expect: { visible: "new-project-dialog" }, nth: 0 });
  const dlg = R.tid(page, "new-project-dialog");
  await dlg.locator('input[name="name"]').fill(NAME);
  await dlg.locator('textarea[name="brief"]').fill(BRIEF);
  const repo = dlg.locator('input[name="repo"]');
  await repo.fill("");
  out.dialog = R.clean(await dlg.innerText()).slice(0, 1200);
  R.log(`NEW PROJECT DIALOG (filled; "Repository link" left empty, placeholder "${await repo.getAttribute("placeholder")}"): ${out.dialog}`);
  await R.both(page, `${KEY}-p01-filled`);
  const t0 = Date.now();
  out.create_utc = new Date(t0).toISOString();
  await R.tid(page, "create-project").click();
  R.log(`pressed Create project at ${out.create_utc}`);
  await R.waitFor(page, async (p) => /\/projects\/[^/]+/.test(p.url()) || (await R.vis(p, "link-offer").count()) > 0 || (await p.locator('[data-testid="new-project-dialog"] [role="alert"]').count()) > 0, 120000);
  if ((await R.vis(page, "link-offer").count()) > 0) {
    R.log(`OFFER BOX (not expected with no link): ${R.clean(await R.tid(page, "link-offer").innerText())}`);
    await R.both(page, `${KEY}-p01b-offer`);
    throw new Error("an offer box came for an app-made project; nothing pressed");
  }
  if (!/\/projects\//.test(page.url())) {
    R.log(`DIALOG: ${R.clean(await dlg.innerText().catch(() => ""))}`);
    await R.both(page, `${KEY}-px-refused`);
    throw new Error("the project was not created");
  }
  const id = decodeURIComponent(/\/projects\/([^/?#]+)/.exec(page.url())[1]);
  out.id = id;
  R.recordId("project", id, `R3b ${KEY} '${NAME}', app-made (no folder, no repository)`);
  R.writeState({ projects: { ...(R.readState().projects ?? {}), [KEY]: { id, name: NAME, brief: BRIEF, made_utc: out.create_utc } } });
  await R.sleep(2500);
  out.page = await R.mainText(page, 1500);
  R.log(`PROJECT PAGE: ${out.page}`);
  await R.both(page, `${KEY}-p02-page`);
  const pj = await R.getSave(`${KEY}-project`, `/projects/${encodeURIComponent(id)}`);
  const prj = pj.json?.project ?? pj.json;
  R.log(`GET project: repos ${JSON.stringify(prj?.repos)} folder ${JSON.stringify(prj?.folder ?? null)} defaultRiskTier ${prj?.defaultRiskTier}`);
  // The plan.
  let st = null;
  for (;;) {
    st = (await R.get(`/projects/${encodeURIComponent(id)}/intake`)).json;
    if (st?.state && st.state !== "drafting") break;
    if (Date.now() - t0 > 300000) break;
    await R.sleep(1000);
  }
  out.intake = st;
  out.plan_after_s = (Date.now() - t0) / 1000;
  R.log(`INTAKE after ${out.plan_after_s.toFixed(1)} s: ${R.clean(JSON.stringify(st)).slice(0, 900)}`);
  if (st?.state !== "pending") {
    await R.both(page, `${KEY}-px-intake`);
    R.saveJson(`${KEY}-project-run`, out);
    throw new Error(`the plan is not pending: ${st?.state}`);
  }
  const { card, reqId } = await P.openPlanFromBanner(page, id, `${KEY}-p03`);
  out.request_id = reqId;
  out.card = await P.readPlanCard(page, card, `${KEY}-p04`);
  const prop = await P.proposalOf(reqId);
  out.proposal = prop.req;
  out.freeze = P.freezeCount(prop.req);
  R.saveJson(`plan-${KEY}`, { at: new Date().toISOString(), project: id, name: NAME, brief: BRIEF, card: out.card, request: prop.req });
  R.log(`FREEZE criteria: ${JSON.stringify(out.freeze)}`);
  if (process.env.NO_REJECT !== "1") {
    const rej = card.locator('[data-testid="option"]').filter({ hasText: /^\s*Reject\s*$/ });
    if ((await rej.count()) !== 1) throw new Error(`Reject buttons: ${await rej.count()}`);
    await rej.click();
    out.reject_utc = new Date().toISOString();
    R.log(`pressed Reject at ${out.reject_utc}`);
    await R.sleep(800);
    const box = card.locator('[data-testid="choice-pending"]');
    if (await box.count()) {
      out.after_reject_box = R.clean(await box.innerText());
      R.log(`AFTER Reject a box: ${out.after_reject_box}`);
      if (await box.locator('[data-testid="choice-confirm-yes"]').count()) await box.locator('[data-testid="choice-confirm-yes"]').click();
      else if (await box.locator('[data-testid="choice-send"]').count()) await box.locator('[data-testid="choice-send"]').click();
    }
    await R.waitFor(page, async () => (await page.locator(`[data-testid="request"][data-request-id="${reqId}"] [data-testid="option"]`).count()) === 0, 30000);
    await R.sleep(1500);
    await R.both(page, `${KEY}-p05-after-reject`);
  }
  const rc = await R.repoCardNotNow(page, `${KEY}-p06-repo-card`);
  out.repo_card = rc;
  R.log(`R0-14: card seen ${rc.seen}, Not now pressed ${rc.pressed}`);
  await R.goto(page, `/projects/${encodeURIComponent(id)}`);
  await R.sleep(2500);
  out.page_after = await R.mainText(page, 1500);
  R.log(`PROJECT PAGE after: ${out.page_after}`);
  await R.both(page, `${KEY}-p07-project-after`);
  out.intake_after = (await R.get(`/projects/${encodeURIComponent(id)}/intake`)).json;
  out.tasks_after = (await R.get(`/projects/${encodeURIComponent(id)}/tasks`)).json;
  const l1 = R.ledgerShow();
  out.ledger = { rows: [l0.rows, l1.rows], usd: [l0.usd, l1.usd] };
  R.log(`ledger rows ${l0.rows} -> ${l1.rows}, USD ${l0.usd} -> ${l1.usd}`);
  R.saveJson(`${KEY}-project-run`, out);
  await close();
});
