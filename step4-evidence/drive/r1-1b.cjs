// R1 line 1, continued: r1-1.cjs pressed 'Take it over' (01:44:05Z) but its wait took the offer box
// (role=alert inside the dialog) for an error and stopped; the project was made. This picks up on
// the project page: the banner, the plan card's arrival (timed from the Create press in r1-1's log),
// the Inbox, R0-14, the API views.
"use strict";
const R = require("./r1-common.cjs");
const ID = "01a29b6b-91ad-7796-adb0-6982453dc90f";
const T_CREATE = Date.parse("2026-12-22T01:44:03.945Z");
R.run("r1-1b", async () => {
  const me = (await R.get("/me")).json;
  R.recordId("project", ID, "Book swap shelf, https://github.com/joelwellbournewood/forerunner-sandbox, Take it over (r1-1)");
  R.writeState({ project_id: ID, project_name: "Book swap shelf", offer_pressed: "Take it over", next_line: "1" });
  const { page, close } = await R.open();
  if (!page.url().includes(ID)) await R.goto(page, `/projects/${ID}`);
  await R.sleep(500);
  const banner = page.locator('[data-testid="intake-banner"]').first();
  const b1 = (await banner.count()) ? { state: await banner.getAttribute("data-state"), text: R.clean(await banner.innerText()), at: new Date().toISOString() } : null;
  R.log(`BANNER (first look, ${((Date.now() - T_CREATE) / 1000).toFixed(1)} s after Create): ${JSON.stringify(b1)}`);
  await R.both(page, "l1-03-project-drafting");
  R.log(`PROJECT PAGE: ${await R.mainText(page, 1500)}`);
  let st = null, tPlan = null;
  const t0 = Date.now();
  for (;;) {
    st = (await R.get(`/projects/${ID}/intake`)).json;
    if (st && st.state && st.state !== "drafting") { tPlan = Date.now(); break; }
    if (Date.now() - t0 > 300000) break;
    await R.sleep(1000);
  }
  R.saveJson("l1-intake-status", st);
  R.log(`INTAKE STATUS seen ${tPlan ? ((tPlan - T_CREATE) / 1000).toFixed(1) : ">300"} s after Create: state ${st?.state} ${R.clean(JSON.stringify(st)).slice(0, 800)}`);
  await R.sleep(1500);
  R.log(`BANNER NOW: ${R.clean(await banner.innerText().catch(() => "(none)"))}`);
  await R.both(page, "l1-04-project-plan-waiting");
  await R.goto(page, "/inbox");
  await R.sleep(2000);
  const inbox = (await R.get(`/inbox?humanId=${encodeURIComponent(me.id)}`)).json;
  R.saveJson("l1-inbox", inbox);
  const req = (inbox?.requests ?? []).find((r) => r.projectId === ID && r.changeCard && /intake|plan/i.test(JSON.stringify(r.changeCard).slice(0, 200)));
  R.log(`INBOX plan request: id ${req?.id} createdAt ${req?.createdAt} title ${req?.title}`);
  const cards = page.locator('[data-testid="intake-card"]');
  R.log(`INBOX: ${await cards.count()} plan card(s); ${await page.locator('[data-testid="request"]').count()} card(s) in all`);
  await R.both(page, "l1-05-inbox");
  const rc = await R.repoCardNotNow(page, "l1-06-repo-card");
  R.log(`R0-14: card seen ${rc.seen}, Not now pressed ${rc.pressed}`);
  const timing = { create_pressed: new Date(T_CREATE).toISOString(), take_over_pressed: "about 2026-12-22T01:44:05Z (r1-1 log)", banner_first_look: b1, plan_state: st?.state ?? null, plan_status_seen_s_from_create: tPlan ? (tPlan - T_CREATE) / 1000 : null, plan_request_createdAt: req?.createdAt ?? null, plan_request_s_from_create: req?.createdAt ? (Date.parse(req.createdAt) - T_CREATE) / 1000 : null };
  R.saveJson("l1-timing", timing);
  R.log(`TIMING ${JSON.stringify(timing)}`);
  await R.saveApi("r1-l1", { projectId: ID });
  R.ledgerShow();
  await close();
});
