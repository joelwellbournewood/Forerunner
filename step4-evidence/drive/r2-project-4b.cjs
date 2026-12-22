// R2 part B (route (i)): the app-made project 'swap-money' on /home/frp/fr-4b: Home -> New project,
// name 'swap-money', a short brief, the "Repository link" left empty (no folder, no repository: the
// app makes <profile>/data/projects/<id>/workspace). Modelled on r-06-project.cjs (app-made mode).
// Reads what Create does (a planning call may follow: the ledger is read before and after), the
// project page, the Inbox and the tasks. Never presses "Create a repository".
// Usage: S4_PROFILE=/home/frp/fr-4b S4_RUN=r2 PROJ_EST=0.1 node r2-project-4b.cjs
"use strict";
const R = require("./r2-common.cjs");
if (R.PROF !== "fr-4b") { console.error("REFUSED: r2-project-4b runs on /home/frp/fr-4b only"); process.exit(2); }
const NAME = "swap-money";
const BRIEF = "Notes for our stairwell book swap shelf: what a calendar file of our opening times needs, written as plain Markdown notes.";
R.run("r2-project-4b", async () => {
  if (process.env.PROJ_EST) R.precheck(process.env.PROJ_EST);
  const l0 = R.ledgerShow();
  const out = { name: NAME, brief: BRIEF };
  const { page, close } = await R.open();
  await R.goto(page, "/");
  await R.sleep(1500);
  await R.click(page, "new-project", { expect: { visible: "new-project-dialog" }, nth: 0 });
  const dlg = R.tid(page, "new-project-dialog");
  out.dialog = R.clean(await dlg.innerText()).slice(0, 1200);
  R.log(`NEW PROJECT DIALOG: ${out.dialog}`);
  await dlg.locator('input[name="name"]').fill(NAME);
  await dlg.locator('textarea[name="brief"]').fill(BRIEF);
  const repo = dlg.locator('input[name="repo"]');
  await repo.fill("");
  R.log(`app-made: "Repository link" left empty (placeholder "${await repo.getAttribute("placeholder")}")`);
  await R.both(page, "b2-project-01-filled");
  const t0 = Date.now();
  out.create_utc = new Date(t0).toISOString();
  await R.tid(page, "create-project").click();
  const landed = await R.waitFor(page, async (p) => /\/projects\/[^/]+/.test(p.url()) || (await p.locator('[data-testid="new-project-dialog"] [role="alert"]').count()) > 0, 120000);
  R.log(`after Create (${((Date.now() - t0) / 1000).toFixed(1)} s): url ${page.url()} landed ${landed}`);
  if (!/\/projects\//.test(page.url())) {
    R.log(`DIALOG: ${R.clean(await dlg.innerText().catch(() => ""))}`);
    await R.both(page, "b2-project-x-refused");
    throw new Error("the project was not created");
  }
  const id = decodeURIComponent(/\/projects\/([^/?#]+)/.exec(page.url())[1]);
  out.id = id;
  R.recordId("project", id, `${NAME} on fr-4b, app-made (no folder, no repository)`);
  const st = R.readState();
  R.writeState({ projects: { ...(st.projects ?? {}), "fr-4b": { id, name: NAME, made_utc: out.create_utc } } });
  await R.sleep(3000);
  out.page = R.clean(await page.locator("main").innerText().catch(() => "")).slice(0, 1500);
  R.log(`PROJECT PAGE: ${out.page}`);
  out.create_repo_buttons = await R.vis(page, "create-repo").count();
  R.log(`"Create a repository" button shown: ${out.create_repo_buttons} (never pressed)`);
  await R.both(page, "b2-project-02-page");
  // Wait for any planning to settle (at most 120 s): the tasks list and the ledger.
  for (let i = 0; i < 24; i++) {
    const t = (await R.get(`/projects/${encodeURIComponent(id)}/tasks`)).json;
    const tl = Array.isArray(t) ? t : (t?.tasks ?? []);
    const l = R.ledgerShow();
    R.log(`+${(i + 1) * 5} s: tasks ${tl.map((x) => `${x.title.slice(0, 40)}=${x.status}`).join("; ") || "none"}; ledger rows ${l.rows}`);
    if (i >= 3 && l.rows === l0.rows && tl.length === 0) break;
    if (i >= 5 && l.rows > l0.rows) {
      const l2 = R.ledgerShow();
      if (l2.rows === l.rows) break;
    }
    await R.sleep(5000);
  }
  const p = await R.get(`/projects/${encodeURIComponent(id)}`);
  out.project_api = p.json;
  R.log(`GET project: ${R.clean(JSON.stringify(p.json)).slice(0, 900)}`);
  await R.goto(page, "/inbox");
  await R.sleep(2500);
  out.inbox = R.clean(await page.locator("main").innerText().catch(() => "")).slice(0, 2500);
  R.log(`INBOX: ${out.inbox}`);
  await R.both(page, "b2-project-03-inbox");
  const l1 = R.ledgerShow();
  out.ledger_rows = [l0.rows, l1.rows];
  out.ledger_usd = [l0.usd, l1.usd];
  R.saveJson("b2-project-4b", out);
  await close();
});
