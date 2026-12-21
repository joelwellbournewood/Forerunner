// R0-04 step 12: the skills route of R1-04 on the stand-in. A skill made as frp in a local folder
// (/home/frp/fr4-rehearsal-work/skills-src/club-style/SKILL.md) is added through Extensions ->
// Find skills: first the default source anthropics/skills is removed (R1-04's method, so the
// search reads no GitHub repository), then "Add a source" with the folder, search, fetch. Then the
// skill's switch in Extensions -> Skills (the extension row's extension-toggle, "On"/"Off") goes
// Off, then On, read back from GET /skills each time.
// No model call: the ledger row count must not change.
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const C = require("./r-common.cjs");
const SRC = "/home/frp/fr4-rehearsal-work/skills-src";
const NAME = "club-style";
const SKILL = `---\nname: ${NAME}\ndescription: House style for the club notes site. Every page ends with a footer that names the club.\n---\nEvery page ends with exactly this footer: <footer>Club notes · run by readers</footer>\n`;
async function skillState() {
  const r = (await C.get("/skills")).json;
  const s = (r?.skills ?? []).find((x) => x.name === NAME);
  return s ? { enabled: s.enabled, usedIn: s.usedIn ?? null, from: s.from ?? null } : null;
}
C.run("r-12-skills", async () => {
  if (C.PROFILE !== "/home/frp/fr-4-rehearsal") throw new Error("this driver is for the rehearsal profile only");
  if (!fs.existsSync(`${SRC}/${NAME}/SKILL.md`)) {
    const sh = `mkdir -p '${SRC}/${NAME}' && cat > '${SRC}/${NAME}/SKILL.md'`;
    const r = spawnSync("runuser", ["-u", "frp", "--", "env", "-i", "PATH=/usr/bin:/bin", "sh", "-c", sh], { input: SKILL, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`writing the skill as frp failed: ${r.stderr}`);
  }
  C.log(`skill file ${SRC}/${NAME}/SKILL.md (uid ${fs.statSync(`${SRC}/${NAME}/SKILL.md`).uid})`);
  const l0 = C.ledger();
  const { page, close } = await C.open();
  await C.goto(page, "/extensions");
  await C.sleep(1500);
  if (!(await skillState())) {
    await C.click(page, "find-skills", { expect: { visible: "find-skills-dialog" } });
    const dlg = C.tid(page, "find-skills-dialog");
    await C.sleep(1000);
    C.log(`FIND SKILLS: ${C.clean(await dlg.innerText()).slice(0, 700)}`);
    await C.both(page, "r12a-find-skills");
    const def = dlg.locator('[data-testid="skill-source"]', { hasText: "anthropics/skills" });
    if (await def.count()) {
      await def.locator('[data-testid="skill-source-remove"]').click();
      await C.waitFor(page, async () => (await def.count()) === 0, 15000);
      C.log(`removed the default source: ${await C.text(page, "find-skills-notice").catch(() => "")}`);
    }
    await C.tid(dlg, "skill-source-address").fill(SRC);
    await C.tid(dlg, "skill-source-add").click();
    await C.waitFor(page, async () => (await dlg.locator('[data-testid="skill-source"]', { hasText: "skills-src" }).count()) > 0, 30000);
    await C.sleep(1000);
    C.log(`ADDED SOURCE: notice "${await C.text(page, "find-skills-notice").catch(() => "")}" | sources ${JSON.stringify((await dlg.locator('[data-testid="skill-source"]').allInnerTexts()).map(C.clean))}`);
    await C.tid(dlg, "skill-search").fill("club");
    await C.tid(dlg, "skill-search-submit").click();
    await C.waitFor(page, async () => (await dlg.locator('[data-testid="skill-result"]').count()) > 0, 60000);
    C.log(`RESULTS: ${JSON.stringify((await dlg.locator('[data-testid="skill-result"]').allInnerTexts()).map(C.clean))}`);
    C.log(`USE IN: ${C.clean(await C.tid(dlg, "find-use-in").innerText().catch(() => ""))}`);
    await C.both(page, "r12b-search-result");
    await dlg.locator('[data-testid="skill-result"]', { hasText: NAME }).locator('[data-testid="skill-fetch"]').click();
    await C.waitFor(page, async () => !!(await skillState()), 30000);
    await C.sleep(800);
    C.log(`FETCHED: notice "${await C.text(page, "find-skills-notice").catch(() => "")}"`);
    await C.both(page, "r12c-fetched");
    await page.keyboard.press("Escape");
    await C.sleep(800);
  }
  await page.reload();
  const row = page.locator('[data-testid="extensions-group-skill"] [data-testid="extension"]', { hasText: NAME }).first();
  await row.waitFor({ timeout: 15000 });
  const sw = row.locator('[data-testid="extension-toggle"]');
  const isOn = async () => /^On$/.test(C.clean(await sw.innerText()));
  C.log(`SKILL ROW: ${C.clean(await row.innerText())} | switch "${C.clean(await sw.innerText())}" | API ${JSON.stringify(await skillState())}`);
  await C.both(page, "r12d-skill-row");
  if (!(await isOn())) {
    await sw.click();
    await C.waitFor(page, async () => isOn(), 15000);
    C.log(`it was Off at first: switched On before the Off/On walk (API ${JSON.stringify(await skillState())})`);
  }
  await sw.click();
  await C.waitFor(page, async () => !(await isOn()), 15000);
  await C.sleep(500);
  const off = await skillState();
  C.log(`SWITCHED OFF: row "${C.clean(await row.innerText()).slice(0, 120)}", API ${JSON.stringify(off)}`);
  await C.both(page, "r12e-skill-off");
  if (off?.enabled !== false) throw new Error("GET /skills does not say Off");
  await sw.click();
  await C.waitFor(page, async () => isOn(), 15000);
  await C.sleep(500);
  const on = await skillState();
  C.log(`SWITCHED ON: row "${C.clean(await row.innerText()).slice(0, 120)}", API ${JSON.stringify(on)}`);
  await C.both(page, "r12f-skill-on");
  if (on?.enabled !== true) throw new Error("GET /skills does not say On");
  const l1 = C.ledger();
  C.log(`ledger rows ${l0.rows} -> ${l1.rows}`);
  if (l1.rows !== l0.rows) throw new Error("the skills route made a model call");
  await C.stepApi("12-skills");
  await close();
});
