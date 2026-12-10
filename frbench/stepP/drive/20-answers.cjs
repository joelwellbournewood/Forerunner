// Step 20: answer the person task's questions in the Inbox.
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
const NAMES = "Yes, first names only, and only for these: Anna leads both Lake days, Marco leads the Hill day and Lea leads Night flying. Show no name for the other club days.";
const EMAIL = "kite-club@example.org";
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/inbox", page.url()).href);
  const card = tid(page, "person-questions").first();
  await card.waitFor({ timeout: 20000 });
  console.log("CARD:", clean(await card.innerText()).slice(0, 1200));
  const boxes = card.locator('[data-testid="person-answer"]');
  const n = await boxes.count();
  console.log("answer boxes:", n);
  const labels = [];
  for (let i = 0; i < n; i++) labels.push(clean(await boxes.nth(i).evaluate((el) => (el.closest("label")?.innerText ?? el.getAttribute("aria-label") ?? el.previousElementSibling?.innerText ?? ""))));
  console.log("labels:", JSON.stringify(labels));
  if (n === 1) await boxes.first().fill(`${NAMES} Questions go to ${EMAIL}.`);
  else for (let i = 0; i < n; i++) await boxes.nth(i).fill(/mail|contact|write/i.test(labels[i]) ? EMAIL : /name|leader/i.test(labels[i]) ? NAMES : "");
  await shot(page, "20a-answers-typed");
  for (let i = 0; i < n; i++) console.log(` box ${i}:`, await boxes.nth(i).inputValue());
  await card.locator('[data-testid="send-answers"]').click();
  await page.waitForTimeout(5000);
  console.log("INBOX AFTER:", clean(await page.locator("main").first().innerText()).slice(0, 700));
  await shot(page, "20b-answers-sent");
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
