// Step 13: read the plan card in the Inbox in full.
const fs = require("node:fs");
const { open, shot, tid, text } = require("./lib.cjs");
const clean = (s) => s.replace(/\s+/g, " ").trim();
(async () => {
  const { browser, page } = await open();
  await page.goto(new URL("/inbox", page.url()).href);
  const card = tid(page, "intake-card").first();
  const ok = await card.waitFor({ timeout: Number(process.argv[2] || 5000) }).then(() => true, () => false);
  if (!ok) { console.log("NO PLAN CARD YET:", clean(await page.locator("main").first().innerText()).slice(0, 600)); process.exit(5); }
  // open every details element inside the card
  for (const d of await card.locator("details").all()) { if (!(await d.getAttribute("open"))) await d.locator("summary").first().click().catch(() => {}); }
  await page.waitForTimeout(800);
  const full = await card.innerText();
  fs.writeFileSync("/tmp/frbench/stepP/plan-card-1.txt", full);
  console.log("CARD chars", full.length);
  for (const id of ["intake-total", "intake-helpers", "intake-decision-line"]) console.log(id + ":", clean(await text(page, id)));
  console.log("SKILLS lines:", (await tid(page, "intake-task-skills").allInnerTexts()).map(clean).join(" | "));
  await card.screenshot({ path: "/tmp/frbench/stepP/shots/13a-plan-card.png" });
  await browser.close().catch(() => {});
})().catch((e) => { console.error("FAILED:", e.message.split("\n")[0]); process.exit(1); });
