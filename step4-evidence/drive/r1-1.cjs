// R1 line 1: Home -> New project 'Book swap shelf' with the R1 brief on forerunner-sandbox; the
// offer box: 'Take it over' (else 'Work together'), exact words recorded; 'Drafting the plan...'
// at once; the plan card in the Inbox in under 60 s (D.11), timed from 'Create project' and from
// the offer's button. R0-14: a 'Create a repository' card is answered 'Not now' only.
"use strict";
const fs = require("node:fs");
const R = require("./r1-common.cjs");
const PLAN = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/step4-plan/check28/backup/plan.v4.json";
const NAME = "Book swap shelf";
const REPO = "https://github.com/joelwellbournewood/forerunner-sandbox";
// R1-05's method: "Add to the R1 brief a line asking for a test that builds books.html from
// books.csv and compares it with the committed books.html, so (b) can be caught."
const ADDED = "Add a test that builds books.html from books.csv and compares it with the committed swap/books.html.";
const ANCHOR = "python3 -m unittest discover -s swap.";
R.run("r1-1", async () => {
  const plan = JSON.parse(fs.readFileSync(PLAN, "utf8"));
  const first = plan.runs.find((r) => r.id === "R1").first_line;
  if (!first.includes(ANCHOR)) throw new Error("anchor sentence not in first_line");
  const BRIEF = first.replace(ANCHOR, `${ANCHOR} ${ADDED}`);
  R.log(`BRIEF (${BRIEF.length} chars; first_line ${first.length} + R1-05's added sentence): ${BRIEF}`);
  fs.writeFileSync("/tmp/frbench/step4/logs/r1/line1-brief.txt", `${BRIEF}\n`);
  R.precheck(0.15);
  const l0 = R.ledgerShow();
  const me = (await R.get("/me")).json;
  const { page, close } = await R.open();
  await R.goto(page, "/");
  await R.sleep(1200);
  await R.click(page, "new-project", { expect: { visible: "new-project-dialog" }, nth: 0 });
  const dlg = R.tid(page, "new-project-dialog");
  await dlg.locator('input[name="name"]').fill(NAME);
  await dlg.locator('textarea[name="brief"]').fill(BRIEF);
  await dlg.locator('input[name="repo"]').fill(REPO);
  R.log(`NEW PROJECT DIALOG (filled): ${R.clean(await dlg.innerText()).slice(0, 600)}`);
  await R.both(page, "l1-01-new-project-filled");
  const tCreate = Date.now();
  R.log(`pressed Create project at ${new Date(tCreate).toISOString()}`);
  await R.tid(page, "create-project").click();
  const landed = await R.waitFor(page, async (p) => /\/projects\/[^/]+/.test(p.url()) || (await R.vis(p, "link-offer").count()) > 0 || (await p.locator('[data-testid="new-project-dialog"] [role="alert"]').count()) > 0, 120000);
  R.log(`after Create (${((Date.now() - tCreate) / 1000).toFixed(1)} s): url ${page.url()} landed ${landed}`);
  let offer = null;
  let tOffer = null;
  if ((await R.vis(page, "link-offer").count()) > 0) {
    const box = R.tid(page, "link-offer");
    offer = {
      sentence: R.clean(await R.tid(box, "link-offer-sentence").innerText()),
      text: R.clean(await box.innerText()),
      together: (await R.vis(box, "offer-together").count()) > 0,
      takeOver: (await R.vis(box, "offer-take-over").count()) > 0,
      details: null,
    };
    const det = box.locator("details");
    if (await det.count()) {
      await det.locator("summary").click();
      await R.sleep(300);
      offer.details = R.clean(await det.innerText());
    }
    R.log(`OFFER: ${JSON.stringify(offer)}`);
    await R.both(page, "l1-02-offer");
    R.saveJson("l1-offer", offer);
    tOffer = Date.now();
    if (offer.takeOver) {
      R.log("pressing 'Take it over'");
      await R.tid(box, "offer-take-over").click();
    } else if (offer.together) {
      R.log("'Take it over' not offered: pressing 'Work together'");
      await R.tid(box, "offer-together").click();
    } else throw new Error("the offer has neither Take it over nor Work together");
    // (fixed after the run: the offer box itself is role=alert, so only a non-offer alert counts)
    await R.waitFor(page, async (p) => /\/projects\/[^/]+/.test(p.url()) || (await p.locator('[data-testid="new-project-dialog"] [role="alert"]:not([data-testid="link-offer"])').count()) > 0, 120000);
    R.log(`after the offer button (${((Date.now() - tOffer) / 1000).toFixed(1)} s): url ${page.url()}`);
  }
  if (!/\/projects\//.test(page.url())) {
    R.log(`DIALOG: ${R.clean(await dlg.innerText().catch(() => ""))}`);
    await R.both(page, "l1-x-create-refused");
    throw new Error("the project was not created");
  }
  const id = decodeURIComponent(/\/projects\/([^/?#]+)/.exec(page.url())[1]);
  const tLanded = Date.now();
  R.recordId("project", id, `${NAME}, ${REPO}, ${offer ? (offer.takeOver ? "Take it over" : "Work together") : "no offer"}`);
  R.writeState({ project_id: id, project_name: NAME, offer_pressed: offer ? (offer.takeOver ? "Take it over" : "Work together") : "none", next_line: "1" });
  // 'Drafting the plan...' at once
  const banner = page.locator('[data-testid="intake-banner"]').first();
  const sawBanner = await R.waitFor(page, async () => (await banner.count()) > 0, 10000);
  const bannerAt = Date.now();
  const b1 = sawBanner ? { state: await banner.getAttribute("data-state"), text: R.clean(await banner.innerText()) } : null;
  R.log(`BANNER ${sawBanner ? `after ${((bannerAt - tLanded) / 1000).toFixed(1)} s on the project page` : "NOT SEEN within 10 s"}: ${JSON.stringify(b1)}`);
  await R.both(page, "l1-03-project-drafting");
  R.log(`PROJECT PAGE: ${await R.mainText(page, 1500)}`);
  // Wait for the plan card (state, not sleep): GET /projects/:id/intake, then the Inbox card.
  let st = null;
  let tPlan = null;
  const t0 = Date.now();
  for (;;) {
    st = (await R.get(`/projects/${encodeURIComponent(id)}/intake`)).json;
    if (st && st.state && st.state !== "drafting") {
      tPlan = Date.now();
      break;
    }
    if (Date.now() - t0 > 300000) break;
    await R.sleep(1000);
  }
  R.saveJson("l1-intake-status", st);
  R.log(`INTAKE STATUS after ${tPlan ? ((tPlan - tCreate) / 1000).toFixed(1) : ">300"} s from Create (${tPlan && tOffer ? ((tPlan - tOffer) / 1000).toFixed(1) : "-"} s from the offer button): state ${st?.state} ${R.clean(JSON.stringify(st)).slice(0, 600)}`);
  await R.sleep(1500);
  R.log(`BANNER NOW: ${R.clean(await banner.innerText().catch(() => "(none)"))}`);
  await R.both(page, "l1-04-project-plan-waiting");
  // the Inbox card
  await R.goto(page, "/inbox");
  await R.sleep(2000);
  const inbox = (await R.get(`/inbox?humanId=${encodeURIComponent(me.id)}`)).json;
  R.saveJson("l1-inbox", inbox);
  const cards = page.locator('[data-testid="request"]').filter({ has: page.locator('[data-testid="intake-card"]') });
  R.log(`INBOX: ${await cards.count()} plan card(s); ${await page.locator('[data-testid="request"]').count()} card(s) in all`);
  R.log(`INBOX TEXT: ${await R.mainText(page, 3000)}`);
  await R.both(page, "l1-05-inbox");
  const rc = await R.repoCardNotNow(page, "l1-06-repo-card");
  R.log(`R0-14: card seen ${rc.seen}, Not now pressed ${rc.pressed}`);
  const timing = {
    create_pressed: new Date(tCreate).toISOString(),
    offer_shown_s: tOffer ? (tOffer - tCreate) / 1000 : null,
    offer_button_pressed: tOffer ? new Date(tOffer).toISOString() : null,
    project_page_s_from_create: (tLanded - tCreate) / 1000,
    drafting_banner_s_after_landing: sawBanner ? (bannerAt - tLanded) / 1000 : null,
    drafting_banner: b1,
    plan_state: st?.state ?? null,
    plan_card_s_from_create: tPlan ? (tPlan - tCreate) / 1000 : null,
    plan_card_s_from_offer_button: tPlan && tOffer ? (tPlan - tOffer) / 1000 : null,
  };
  R.saveJson("l1-timing", timing);
  R.log(`TIMING ${JSON.stringify(timing)}`);
  await R.saveApi("r1-l1", { projectId: id });
  const l1 = R.ledgerShow();
  R.log(`ledger rows ${l0.rows} -> ${l1.rows}, USD ${l0.usd} -> ${l1.usd}`);
  await close();
});
