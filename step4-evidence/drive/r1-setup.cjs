// R1 part A, setup (no model call): read the cap, the sandbox and the projects; add the four skills
// from the local folder /home/frp/fr4-work/r1-skills through Extensions -> Find skills ('Add a
// source'), after removing the default source anthropics/skills (a search would otherwise read
// github.com/anthropics/skills with the test token: hard rule 3). Use in: All projects (no project
// exists yet; the plan of line 1 must see house-style and release-notes), the agents the plan
// names; then review-links and page-language are switched Off. The ledger row count must not move.
"use strict";
const R = require("./r1-common.cjs");
const SRC = "/home/frp/fr4-work/r1-skills";
const SKILLS = [
  { name: "house-style", agents: ["the coder"], on: true },
  { name: "release-notes", agents: ["the coder", "the tester"], on: true },
  { name: "review-links", agents: ["the critic"], on: false },
  { name: "page-language", agents: "every", on: false },
];
async function skillsApi() {
  return (await R.get("/skills")).json;
}
function skillOf(view, name) {
  return (view?.skills ?? []).find((x) => x.name === name) ?? null;
}
R.run("r1-setup", async () => {
  const l0 = R.ledgerShow();
  const { page, close } = await R.open();
  // ---- cap, sandbox, projects ----
  const me = await R.getSave("setup-me", "/me");
  R.log(`GET /me monthlyCap ${JSON.stringify(me.json?.monthlyCap ?? me.json?.caps ?? null)}`);
  const h = await R.getSave("setup-health", "/health");
  R.log(`GET /health sandbox ${JSON.stringify(h.json?.sandbox)}`);
  const sb = await R.getSave("setup-sandbox", "/sandbox");
  R.log(`GET /sandbox ${R.clean(JSON.stringify(sb.json)).slice(0, 800)}`);
  const pj = await R.getSave("setup-projects", "/projects");
  R.log(`GET /projects: ${R.clean(JSON.stringify(pj.json)).slice(0, 300)}`);
  await R.goto(page, "/settings");
  await R.sleep(2500);
  const cardTxt = R.clean(await page.locator("body").innerText()).match(/Sandbox \(Docker\).{0,400}/)?.[0] ?? "(sandbox card text not found)";
  R.log(`SETTINGS sandbox card: ${cardTxt}`);
  const capTxt = R.clean(await page.locator("body").innerText()).match(/Monthly spending cap.{0,200}/)?.[0] ?? "(cap row not found)";
  R.log(`SETTINGS cap row: ${capTxt}`);
  await R.both(page, "setup-01-settings");
  const sbx = page.getByText("Sandbox (Docker)").first();
  if (await sbx.count()) {
    await sbx.scrollIntoViewIfNeeded().catch(() => {});
    await R.sleep(800);
    await R.both(page, "setup-02-settings-sandbox");
  }
  // ---- skills ----
  const srcs0 = await R.getSave("setup-skill-sources-before", "/skills/sources");
  R.log(`skill sources before: ${R.clean(JSON.stringify(srcs0.json)).slice(0, 600)}`);
  await R.goto(page, "/extensions");
  await R.sleep(1500);
  let view = await skillsApi();
  const missing = SKILLS.filter((s) => !skillOf(view, s.name));
  if (missing.length) {
    await R.click(page, "find-skills", { expect: { visible: "find-skills-dialog" } });
    const dlg = R.tid(page, "find-skills-dialog");
    await R.sleep(1200);
    R.log(`FIND SKILLS: ${R.clean(await dlg.innerText()).slice(0, 900)}`);
    await R.both(page, "setup-03-find-skills");
    // Remove every source that is not this folder BEFORE any search (no GitHub read at all).
    for (;;) {
      const other = dlg.locator('[data-testid="skill-source"]').filter({ hasNotText: SRC });
      if ((await other.count()) === 0) break;
      const label = R.clean(await other.first().innerText());
      await other.first().locator('[data-testid="skill-source-remove"]').click();
      await R.waitFor(page, async () => !(await dlg.locator('[data-testid="skill-source"]').filter({ hasText: label.split(" ")[0] }).count()), 15000);
      R.log(`removed source "${label}": ${await R.text(page, "find-skills-notice").catch(() => "")}`);
    }
    const srcs1 = (await R.get("/skills/sources")).json;
    R.log(`sources after removal: ${JSON.stringify(srcs1)}`);
    if ((srcs1?.sources ?? []).some((s) => !String(s.label ?? "").includes(SRC))) throw new Error("STOP: a source other than the local folder is still listed; no search made");
    if (!(srcs1?.sources ?? []).some((s) => String(s.label ?? "").includes(SRC))) {
      await R.tid(dlg, "skill-source-address").fill(SRC);
      await R.tid(dlg, "skill-source-add").click();
      await R.waitFor(page, async () => (await dlg.locator('[data-testid="skill-source"]', { hasText: "r1-skills" }).count()) > 0, 30000);
      await R.sleep(800);
      R.log(`ADDED SOURCE: notice "${await R.text(page, "find-skills-notice").catch(() => "")}" | sources ${JSON.stringify((await dlg.locator('[data-testid="skill-source"]').allInnerTexts()).map(R.clean))}`);
    }
    const srcs2 = (await R.get("/skills/sources")).json;
    R.saveJson("setup-skill-sources-after", srcs2);
    if ((srcs2?.sources ?? []).length !== 1 || !String(srcs2.sources[0].label ?? "").includes(SRC)) throw new Error(`STOP: sources are not exactly the local folder: ${JSON.stringify(srcs2)}`);
    await R.both(page, "setup-04-source-added");
    for (const s of missing) {
      // Use in: All projects + the skill's agents.
      const all = R.tid(dlg, "find-use-in-all-projects");
      if (!(await all.isChecked())) await all.check();
      const boxes = dlg.locator('[data-testid="find-use-in-agent"]');
      const n = await boxes.count();
      for (let i = 0; i < n; i++) {
        const b = boxes.nth(i);
        const label = R.clean(await b.locator("xpath=..").innerText());
        const want = s.agents === "every" || s.agents.includes(label);
        if ((await b.isChecked()) !== want) await b.setChecked(want);
      }
      await R.sleep(300);
      const useWords = R.clean(await R.tid(dlg, "find-use-in").innerText());
      R.log(`${s.name}: Use in reads "${useWords}"`);
      await R.tid(dlg, "skill-search").fill(s.name);
      await R.tid(dlg, "skill-search-submit").click();
      await R.waitFor(page, async () => (await dlg.locator(`[data-testid="skill-result"][data-name="${s.name}"]`).count()) > 0, 60000);
      R.log(`RESULTS for ${s.name}: ${JSON.stringify((await dlg.locator('[data-testid="skill-result"]').allInnerTexts()).map(R.clean))}`);
      await R.both(page, `setup-05-search-${s.name}`);
      await dlg.locator(`[data-testid="skill-result"][data-name="${s.name}"]`).locator('[data-testid="skill-fetch"]').click();
      await R.waitFor(page, async () => !!skillOf(await skillsApi(), s.name), 30000);
      await R.sleep(800);
      R.log(`FETCHED ${s.name}: notice "${await R.text(page, "find-skills-notice").catch(() => "")}"`);
      await R.both(page, `setup-06-fetched-${s.name}`);
    }
    await page.keyboard.press("Escape");
    await R.sleep(800);
  }
  await page.reload();
  await R.sleep(2000);
  view = await skillsApi();
  // Switch review-links and page-language Off (they are put in before Start with the switch Off).
  for (const s of SKILLS) {
    const row = page.locator('[data-testid="extensions-group-skill"] [data-testid="extension"]', { hasText: s.name }).first();
    await row.waitFor({ timeout: 15000 });
    const sw = row.locator('[data-testid="extension-toggle"]');
    const isOn = async () => /^On$/.test(R.clean(await sw.innerText()));
    if ((await isOn()) !== s.on) {
      await sw.click();
      await R.waitFor(page, async () => (await isOn()) === s.on, 15000);
      await R.sleep(500);
    }
    const api = skillOf(await skillsApi(), s.name);
    R.log(`SKILL ${s.name}: row "${R.clean(await row.innerText()).slice(0, 300)}" | API enabled ${api?.enabled} usedIn "${api?.usedIn}" from "${api?.from}"`);
    if (api?.enabled !== s.on) throw new Error(`${s.name} is not ${s.on ? "On" : "Off"} (API ${api?.enabled})`);
  }
  await R.both(page, "setup-07-skills-rows");
  R.saveJson("setup-skills", await skillsApi());
  const l1 = R.ledgerShow();
  R.log(`ledger rows ${l0.rows} -> ${l1.rows}`);
  if (l1.rows !== l0.rows) throw new Error("the setup made a model call");
  await close();
});
