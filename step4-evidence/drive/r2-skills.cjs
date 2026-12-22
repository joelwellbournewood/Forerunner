// R2 setup (free, no model call): each of the four local skills' 'Use in' set to 'Book swap shelf'
// only (the brief: they leaked into watch-check because R1 part A set All projects). Extensions ->
// the skill's row -> Use in -> untick All projects -> tick Book swap shelf -> Save. The agents stay
// as they are. Before/after: screenshots of each row and GET /skills. The ledger must not move.
// Usage: S4_PROFILE=/home/frp/fr-4 S4_RUN=r2 node r2-skills.cjs
"use strict";
const R = require("./r2-common.cjs");
const NAMES = ["house-style", "release-notes", "review-links", "page-language"];
const BOOK = "01a29b6b-91ad-7796-adb0-6982453dc90f";
R.run("r2-skills", async () => {
  const l0 = R.ledgerShow();
  const before = (await R.getSave("a0-skills-before-usein", "/skills")).json;
  const { page, close } = await R.open();
  await R.goto(page, "/extensions");
  await R.sleep(2500);
  await R.both(page, "a0-skills-01-before");
  for (const name of NAMES) {
    const s = (before?.skills ?? []).find((x) => x.name === name);
    if (!s) throw new Error(`skill ${name} not found`);
    const use = page.locator(`[data-testid="skill-use"][data-skill-key="${s.key}"]`).first();
    await use.waitFor({ timeout: 15000 });
    await use.scrollIntoViewIfNeeded();
    R.log(`${name} BEFORE: "${R.clean(await use.locator('[data-testid="skill-used-in"]').innerText().catch(() => "?"))}"`);
    await R.both(page, `a0-skills-02-${name}-before`);
    await use.locator('[data-testid="skill-use-in"]').click();
    const ed = use.locator('[data-testid="skill-use-in-editor"]');
    await ed.waitFor({ timeout: 10000 });
    const all = ed.locator('[data-testid="skill-use-in-all-projects"]');
    if (await all.isChecked()) await all.uncheck();
    const projBoxes = ed.locator('[data-testid="skill-use-in-project"]');
    const n = await projBoxes.count();
    for (let i = 0; i < n; i++) {
      const b = projBoxes.nth(i);
      const want = (await b.getAttribute("data-project-id")) === BOOK;
      if ((await b.isChecked()) !== want) await b.setChecked(want);
    }
    await R.sleep(300);
    R.log(`${name} EDITOR: ${R.clean(await ed.innerText()).slice(0, 600)}`);
    await R.both(page, `a0-skills-03-${name}-editor`);
    await ed.locator('[data-testid="skill-use-in-save"]').click();
    await R.waitFor(page, async () => (await ed.count()) === 0, 15000);
    await R.sleep(800);
    R.log(`${name} AFTER: "${R.clean(await use.locator('[data-testid="skill-used-in"]').innerText().catch(() => "?"))}"`);
    await R.both(page, `a0-skills-04-${name}-after`);
  }
  const after = (await R.getSave("a0-skills-after-usein", "/skills")).json;
  for (const name of NAMES) {
    const b = (before?.skills ?? []).find((x) => x.name === name);
    const a = (after?.skills ?? []).find((x) => x.name === name);
    R.log(`SKILL ${name}: before uses ${JSON.stringify(b?.uses)} "${b?.usedIn}" -> after uses ${JSON.stringify(a?.uses)} "${a?.usedIn}" enabled ${a?.enabled}`);
    if (!(a?.uses?.length === 1 && a.uses[0].project === BOOK)) throw new Error(`${name}: Use in is not Book swap shelf only`);
  }
  await page.reload();
  await R.sleep(2500);
  await R.both(page, "a0-skills-05-after-reload");
  const l1 = R.ledgerShow();
  if (l1.rows !== l0.rows) throw new Error(`ledger rows changed ${l0.rows} -> ${l1.rows}`);
  await close();
});
