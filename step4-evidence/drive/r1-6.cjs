// R1 line 6: Inbox, the question card of "Ask which days and hours the shelf is open". The person's
// answer (the plan's words) is "Tuesday and Thursday 17:00 to 19:00, and Saturday 10:00 to 12:00."
// The card has one answer box per question: the answer goes in the box of each question it answers
// (days, hours); a question it does not answer is left blank (blank boxes are left out, U-022).
// R6_READ=1 reads the card only (no press).
"use strict";
const R = require("./r1-common.cjs");
const ANSWER = "Tuesday and Thursday 17:00 to 19:00, and Saturday 10:00 to 12:00.";
const TASK_TITLE = "Ask which days and hours the shelf is open";
R.run("r1-6", async () => {
  const st = R.readState();
  const id = st.project_id;
  const l0 = R.ledgerShow();
  const { page, close } = await R.open();
  await R.goto(page, "/inbox");
  await R.sleep(2500);
  const card = page.locator('[data-testid="request"]').filter({ hasText: TASK_TITLE }).first();
  await card.waitFor({ timeout: 15000 });
  await card.scrollIntoViewIfNeeded();
  R.log(`CARD: ${R.clean(await card.innerText()).slice(0, 2500)}`);
  const form = card.locator('[data-testid="person-questions"]');
  const boxes = form.locator('[data-testid="person-answer"]');
  const n = await boxes.count();
  const qs = [];
  for (let i = 0; i < n; i++) qs.push(R.clean(await boxes.nth(i).locator("xpath=..").innerText()));
  R.log(`QUESTIONS (${n}): ${JSON.stringify(qs)}`);
  R.log(`SUBMIT: "${R.clean(await form.locator('[data-testid="send-answers"]').innerText().catch(() => ""))}" explain "${R.clean(await form.locator('[data-testid="send-answers-explain"]').innerText().catch(() => ""))}"`);
  await R.both(page, "l6-01-question-card");
  if (process.env.R6_READ === "1") return close();
  // Fill: each box whose question asks about days or hours gets the answer; others stay blank.
  const filled = [];
  for (let i = 0; i < n; i++) {
    if (/\b(day|days|hours|open at|time)\b/i.test(qs[i]) && !/anything else/i.test(qs[i])) {
      await boxes.nth(i).fill(ANSWER);
      filled.push(i);
    }
  }
  if (!filled.length) {
    await boxes.nth(0).fill(ANSWER);
    filled.push(0);
  }
  R.log(`FILLED boxes ${JSON.stringify(filled)} with "${ANSWER}"`);
  await R.both(page, "l6-02-answer-typed");
  const t0 = Date.now();
  await form.locator('[data-testid="send-answers"]').click();
  await R.waitFor(page, async function cardGone() {
    return (await page.locator('[data-testid="request"]').filter({ hasText: TASK_TITLE }).filter({ has: page.locator('[data-testid="person-questions"]') }).count()) === 0;
  }, 30000);
  R.log(`card answered after ${Date.now() - t0} ms`);
  await R.sleep(2000);
  R.log(`INBOX after: ${await R.mainText(page, 2500)}`);
  await R.both(page, "l6-03-after-send");
  const answered = page.locator('[data-testid="answered"]').first();
  if (await answered.count()) {
    await answered.locator("summary").first().click().catch(() => {});
    await R.sleep(800);
    R.log(`ANSWERED list: ${R.clean(await answered.innerText()).slice(0, 1500)}`);
    await R.both(page, "l6-04-answered");
  }
  const enc = encodeURIComponent(id);
  const t = await R.getSave("l6-tasks-after", `/projects/${enc}/tasks`);
  const list = Array.isArray(t.json) ? t.json : (t.json?.tasks ?? []);
  for (const x of list) R.log(`TASK ${x.title} | ${x.state}`);
  await R.getSave("l6-intake-after", `/projects/${enc}/intake`);
  // Overview's Decisions list (R1-03 method, at no cost).
  await R.goto(page, `/projects/${enc}`);
  await R.sleep(2500);
  const ov = await R.mainText(page, 6000);
  R.log(`OVERVIEW: ${ov}`);
  const dec = ov.match(/Decisions.{0,800}/)?.[0] ?? "(no 'Decisions' text on the Overview)";
  R.log(`OVERVIEW DECISIONS: ${dec}`);
  await R.both(page, "l6-05-overview");
  const l1 = R.ledgerShow();
  R.log(`ledger rows ${l0.rows} -> ${l1.rows}`);
  R.writeState({ lines_done: [...new Set([...(st.lines_done ?? []), "6"])], next_line: "7", question_answered_utc: new Date().toISOString(), question_card: "answered in line 6" });
  await close();
});
