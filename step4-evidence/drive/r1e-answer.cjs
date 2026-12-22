// R1 part E (R1-00): the Inbox card of a watch-check task (by its request id from GET /tasks/<id>):
// read it; unless E_READ=1, put the person's answer in each answer box and send it.
// Usage: node r1e-answer.cjs <task key> <answer>
"use strict";
const E = require("./r1e-common.cjs");
const [key, ANSWER] = process.argv.slice(2);
E.run(`r1e-answer-${key}`, async () => {
  const TASK = E.partE().tasks?.[key]?.id;
  const t = (await E.get(`/tasks/${TASK}`)).json?.task;
  const req = t?.display?.blocker?.requestId;
  if (!req) throw new Error(`no card for ${key}: ${JSON.stringify(t?.display)}`);
  const { page, close } = await E.open();
  await E.goto(page, `/inbox#card-${encodeURIComponent(req)}`);
  const card = page.locator(`[data-testid="request"][data-request-id="${req}"]`);
  await card.waitFor({ timeout: 30000 });
  await E.sleep(1500);
  await card.scrollIntoViewIfNeeded();
  E.log(`CARD ${req}: ${E.clean(await card.innerText()).slice(0, 3000)}`);
  const form = card.locator('[data-testid="person-questions"]');
  const boxes = form.locator('[data-testid="person-answer"]');
  const n = await boxes.count();
  const qs = [];
  for (let i = 0; i < n; i++) qs.push(E.clean(await boxes.nth(i).locator("xpath=..").innerText()));
  E.log(`QUESTIONS (${n}): ${JSON.stringify(qs)}`);
  E.log(`OPTIONS: ${JSON.stringify((await card.locator('[data-testid="option"]').allInnerTexts()).map(E.clean))}`);
  await card.screenshot({ path: `${E.SHOTS}/e-${key}-card.png` }).catch(() => {});
  await E.both(page, `e-${key}-01-card`);
  if (process.env.E_READ === "1" || !ANSWER) return close();
  if (!n) throw new Error("the card has no answer box");
  for (let i = 0; i < n; i++) await boxes.nth(i).fill(ANSWER);
  E.log(`FILLED ${n} box(es) with "${ANSWER}"`);
  await E.both(page, `e-${key}-02-typed`);
  await form.locator('[data-testid="send-answers"]').click();
  await E.waitFor(page, async () => (await page.locator(`[data-testid="request"][data-request-id="${req}"] [data-testid="person-questions"]`).count()) === 0, 30000);
  await E.sleep(2000);
  E.log(`INBOX after: ${await E.mainText(page, 1500)}`);
  await E.both(page, `e-${key}-03-after-send`);
  const t2 = (await E.get(`/tasks/${TASK}`)).json?.task;
  E.log(`TASK after: status ${t2?.status} (${t2?.display?.label}) reason ${t2?.reason}`);
  await close();
});
