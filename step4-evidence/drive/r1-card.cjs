// R1 part C: act on one Inbox card as a person: find the request card whose task line contains
// <task part>, then either press the option <label> (with an optional note in 'Note for the agent'),
// answering a confirm step with its Yes, or (label "free-text") type <text> in 'Answer in your own
// words…' and Send. Reads the card before and after, and the Inbox afterwards.
// Usage: S4_PROFILE=/home/frp/fr-4 S4_RUN=r1 node r1-card.cjs <shot-label> "<task part>" "<option label|free-text>" ["<note or text>"]
"use strict";
const R = require("./r1-common.cjs");
const [label, part, option, text] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,50}$/.test(label || "") || !part || !option) throw new Error("usage: r1-card.cjs <label> <task part> <option|free-text> [note|text]");
R.run(`r1-card-${label}`, async () => {
  const { page, close } = await R.open();
  await R.goto(page, "/inbox");
  await page.locator('[data-testid="request"]').first().waitFor({ timeout: 15000 });
  await R.sleep(2000);
  const card = page.locator('[data-testid="request"]').filter({ has: page.locator('[data-testid="request-task"]', { hasText: part }) }).first();
  if (!(await card.count())) throw new Error(`no card for task "${part}"`);
  R.log(`CARD before: ${R.clean(await card.innerText()).slice(0, 2500)}`);
  await card.scrollIntoViewIfNeeded();
  await R.both(page, `${label}-01-card`);
  const t0 = Date.now();
  if (option === "free-text") {
    await card.locator('[data-testid="free-text"]').fill(text);
    await card.locator('[data-testid="send-free-text"]').click();
    R.log(`typed "${text}" and pressed Send at ${new Date(t0).toISOString()}`);
  } else {
    if (text) {
      const note = card.locator('[data-testid="choice-note"]');
      if (await note.count()) { await note.fill(text); R.log(`note typed: ${text}`); } else R.log("no note field on this card");
    }
    const btn = card.locator('[data-testid="option"]').filter({ hasText: new RegExp(`^\\s*${option.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`) });
    if ((await btn.count()) !== 1) throw new Error(`option "${option}" found ${await btn.count()} times`);
    await btn.click();
    R.log(`pressed "${option}" at ${new Date(t0).toISOString()}`);
    await R.sleep(800);
    const pend = card.locator('[data-testid="choice-pending"]');
    if (await pend.count()) {
      R.log(`CONFIRM step: ${R.clean(await pend.innerText())}`);
      await R.both(page, `${label}-02-confirm`);
      const yes = pend.locator('[data-testid="choice-confirm-yes"]');
      if (await yes.count()) { await yes.click(); R.log(`pressed "${R.clean(await yes.innerText().catch(() => "Yes"))}"`); }
    }
  }
  for (let i = 0; i < Number(process.env.CARD_WAIT_S || 3); i++) {
    await R.sleep(1000);
    const w = R.clean(await page.locator('[data-testid="choice-working"]').allInnerTexts().then((a) => a.join(" | ")).catch(() => ""));
    if (w) R.log(`+${i + 1} s working line: ${w}`);
    if (!(await card.count())) { R.log(`card gone after ${i + 1} s`); break; }
  }
  R.log(`CARD after (${Date.now() - t0} ms): ${R.clean(await card.innerText().catch(() => "(card gone)")).slice(0, 2000)}`);
  R.log(`WORKING/ERROR: ${R.clean(await page.locator('[data-testid="choice-working"]').allInnerTexts().then((a) => a.join(" | ")).catch(() => ""))}`);
  await R.both(page, `${label}-03-after`);
  R.log(`INBOX now: ${R.clean(await page.locator("main").first().innerText()).slice(0, 1500)}`);
  await close();
});
