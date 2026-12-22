// R3b (copied from r1-plancard.cjs): helpers for reading a plan card (lines 2, 2a, 3): open it through the project banner's 'Open
// the plan', read the card as a person sees it (every task row, the totals, the decision line,
// the full decision record), screenshot the card, and dump the proposal (criteria, dependsOn,
// skills) with the count of criteria that freeze a file (R1-02: /leave the rest|keep the rest|
// unchanged|as it is|as it was|no other change/i).
"use strict";
const R = require("./r3b-common.cjs");
const FREEZE = /leave the rest|keep the rest|unchanged|as it is|as it was|no other change/i;

async function openPlanFromBanner(page, projectId, label) {
  await R.goto(page, `/projects/${encodeURIComponent(projectId)}`);
  const open = page.locator('[data-testid="intake-open"]:visible').first();
  await open.waitFor({ timeout: 30000 });
  const banner = R.clean(await page.locator('[data-testid="intake-banner"]').first().innerText());
  R.log(`BANNER: ${banner}`);
  await R.both(page, `${label}-a-banner`);
  const href = await open.getAttribute("href");
  await open.click();
  R.log(`clicked 'Open the plan' (href ${href})`);
  const reqId = decodeURIComponent((/#card-(.+)$/.exec(href ?? "") ?? [])[1] ?? "");
  const card = reqId ? page.locator(`[data-testid="request"][data-request-id="${reqId}"]`) : page.locator('[data-testid="request"]').filter({ has: page.locator('[data-testid="intake-card"]') }).first();
  await card.waitFor({ timeout: 30000 });
  await R.sleep(1500);
  return { card, reqId, banner, href };
}

async function readPlanCard(page, card, label) {
  const out = { title: null, body: null, tasks: [], total: null, helpers: [], decision: null, fullDecision: null, options: [], text: null };
  out.title = R.clean(await card.locator('[data-testid="request-title"]').innerText().catch(() => ""));
  out.body = R.clean(await card.locator('[data-testid="request-body"]').innerText().catch(() => ""));
  const rows = card.locator('[data-testid="intake-task"]');
  const n = await rows.count();
  for (let i = 0; i < n; i++) out.tasks.push(R.clean(await rows.nth(i).innerText()));
  out.total = R.clean(await card.locator('[data-testid="intake-total"]').innerText().catch(() => ""));
  out.helpers = (await card.locator('[data-testid="intake-helpers"]').allInnerTexts().catch(() => [])).map(R.clean);
  out.decision = R.clean(await card.locator('[data-testid="intake-decision-line"]').innerText().catch(() => ""));
  // The full decision record (one click away).
  const dec = card.locator('[data-testid="intake-decision"]');
  if (await dec.count()) {
    const sum = dec.locator("summary, button").first();
    if (await sum.count()) {
      await sum.click().catch(() => {});
      await R.sleep(500);
    }
    out.fullDecision = R.clean(await dec.innerText().catch(() => ""));
  }
  const opts = card.locator('[data-testid="option"]');
  for (let i = 0; i < (await opts.count()); i++) {
    const li = opts.nth(i).locator("xpath=..");
    out.options.push(R.clean(await li.innerText()));
  }
  out.text = R.clean(await card.innerText());
  await card.scrollIntoViewIfNeeded().catch(() => {});
  const p = `${R.SHOTS}/${label}-b-card.png`;
  await card.screenshot({ path: p }).then(() => R.log(`card shot ${p}`)).catch((e) => R.log(`card shot failed: ${e.message}`));
  await R.both(page, `${label}-c-inbox`);
  R.log(`PLAN CARD title "${out.title}" body "${out.body}"`);
  out.tasks.forEach((t, i) => R.log(`  task ${i + 1}: ${t}`));
  R.log(`  total: ${out.total}`);
  R.log(`  helpers: ${JSON.stringify(out.helpers)}`);
  R.log(`  decision line: ${out.decision}`);
  R.log(`  options: ${JSON.stringify(out.options)}`);
  return out;
}

// The proposal from GET /inbox: every task's title, specialist, criteria, dependsOn, skills, budget.
async function proposalOf(requestId) {
  const me = (await R.get("/me")).json;
  const inbox = (await R.get(`/inbox?humanId=${encodeURIComponent(me.id)}`)).json;
  const req = (inbox?.requests ?? []).find((r) => r.id === requestId) ?? null;
  return { inbox, req };
}
function freezeCount(req) {
  const plan = req?.changeCard?.proposal?.plan ?? {};
  const tasks = [...(plan.tasks ?? []), ...((plan.milestones ?? []).flatMap((m) => m.tasks ?? []))];
  const hits = [];
  for (const t of tasks) for (const c of t.acceptanceCriteria ?? t.criteria ?? []) if (FREEZE.test(String(c))) hits.push({ task: t.title, criterion: c });
  return { tasks: tasks.length, hits };
}
module.exports = { openPlanFromBanner, readPlanCard, proposalOf, freezeCount, FREEZE };
