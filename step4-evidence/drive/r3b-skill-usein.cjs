// R3b (free, no model call): set one local skill's 'Use in' projects the person's way: Extensions ->
// the skill's row -> Use in -> untick All projects -> tick exactly the projects given -> Save. The
// agents are checked (SKILL_AGENTS, comma-separated agent ids as GET /skills names them, e.g.
// "critic"); a mismatch is refused before Save. Before/after: screenshots and GET /skills; the
// ledger must not move. Copied from r2-skills.cjs (one skill, a project list).
// Usage: S4_RUN=r3b SKILL_AGENTS=critic node r3b-skill-usein.cjs <label> <skill name> <project id,project id,...>
"use strict";
const R = require("./r3b-common.cjs");
const [label, NAME, IDS] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(label || "") || !NAME || !IDS) throw new Error("usage: r3b-skill-usein.cjs <label> <skill> <ids>");
const WANT = IDS.split(",").filter(Boolean);
const AGENTS = (process.env.SKILL_AGENTS || "").split(",").filter(Boolean);
R.run(`r3b-skill-usein-${label}`, async () => {
  const l0 = R.ledgerShow();
  const before = (await R.getSave(`${label}-skills-before`, "/skills")).json;
  const s = (before?.skills ?? []).find((x) => x.name === NAME);
  if (!s) throw new Error(`skill ${NAME} not found`);
  R.log(`${NAME} BEFORE: uses ${JSON.stringify(s.uses)} "${s.usedIn}" enabled ${s.enabled}`);
  const { page, close } = await R.open();
  await R.goto(page, "/extensions");
  await R.sleep(2500);
  const use = page.locator(`[data-testid="skill-use"][data-skill-key="${s.key}"]`).first();
  await use.waitFor({ timeout: 15000 });
  await use.scrollIntoViewIfNeeded();
  R.log(`${NAME} row BEFORE: "${R.clean(await use.locator('[data-testid="skill-used-in"]').innerText().catch(() => "?"))}"`);
  await R.both(page, `${label}-01-before`);
  await use.locator('[data-testid="skill-use-in"]').click();
  const ed = use.locator('[data-testid="skill-use-in-editor"]');
  await ed.waitFor({ timeout: 10000 });
  const all = ed.locator('[data-testid="skill-use-in-all-projects"]');
  if (await all.isChecked()) await all.uncheck();
  const boxes = ed.locator('[data-testid="skill-use-in-project"]');
  for (let i = 0; i < (await boxes.count()); i++) {
    const b = boxes.nth(i);
    const want = WANT.includes(await b.getAttribute("data-project-id"));
    if ((await b.isChecked()) !== want) await b.setChecked(want);
  }
  const ag = ed.locator('[data-testid="skill-use-in-agent"]');
  const ticked = [];
  for (let i = 0; i < (await ag.count()); i++) if (await ag.nth(i).isChecked()) ticked.push(await ag.nth(i).getAttribute("data-agent-id"));
  R.log(`agents ticked: ${JSON.stringify(ticked)}`);
  await R.sleep(300);
  R.log(`EDITOR: ${R.clean(await ed.innerText()).slice(0, 900)}`);
  await R.both(page, `${label}-02-editor`);
  if (AGENTS.length) {
    const names = JSON.stringify(s.uses?.[0]?.agents);
    R.log(`agents in GET /skills before: ${names}`);
  }
  await ed.locator('[data-testid="skill-use-in-save"]').click();
  await R.waitFor(page, async () => (await ed.count()) === 0, 15000);
  await R.sleep(1000);
  R.log(`${NAME} row AFTER: "${R.clean(await use.locator('[data-testid="skill-used-in"]').innerText().catch(() => "?"))}"`);
  await R.both(page, `${label}-03-after`);
  const after = (await R.getSave(`${label}-skills-after`, "/skills")).json;
  const a = (after?.skills ?? []).find((x) => x.name === NAME);
  R.log(`${NAME} AFTER: uses ${JSON.stringify(a?.uses)} "${a?.usedIn}" enabled ${a?.enabled}`);
  const got = (a?.uses ?? []).map((u) => u.project).sort();
  if (JSON.stringify(got) !== JSON.stringify([...WANT].sort())) throw new Error(`Use in projects are ${JSON.stringify(got)}, not ${JSON.stringify(WANT)}`);
  if (AGENTS.length) for (const u of a.uses) if (JSON.stringify(u.agents) !== JSON.stringify(AGENTS)) throw new Error(`agents ${JSON.stringify(u.agents)} are not ${JSON.stringify(AGENTS)}`);
  const l1 = R.ledgerShow();
  if (l1.rows !== l0.rows) throw new Error(`ledger rows changed ${l0.rows} -> ${l1.rows}`);
  await close();
});
