// R1 line 5 (no model call): Extensions -> Skills, the skill 'review-links' (put in before Start
// with the switch Off, Use in: the critic) is switched On; its 'Use in' is opened and read (only the
// critic ticked; changed only if it is not). The first session had already ended (01:57:53Z) when
// part B began, so the switch is made between sessions (deviation recorded by the runner).
"use strict";
const R = require("./r1-common.cjs");
const NAME = "review-links";
const skillOf = (v, n) => (v?.skills ?? []).find((x) => x.name === n) ?? null;
R.run("r1-5", async () => {
  const l0 = R.ledgerShow();
  const before = (await R.get("/skills")).json;
  R.saveJson("l5-skills-before", before);
  R.log(`API before: ${JSON.stringify(skillOf(before, NAME))?.slice(0, 600)}`);
  const sess = (await R.get(`/sessions?projectId=${encodeURIComponent(R.readState().project_id)}`)).json;
  const sl = Array.isArray(sess) ? sess : (sess?.sessions ?? sess?.items ?? []);
  R.log(`sessions running now: ${sl.filter((x) => /running|active|starting/.test(String(x.state ?? x.status))).map((x) => x.id).join(", ") || "none"}`);
  const { page, close } = await R.open();
  await R.goto(page, "/extensions");
  await R.sleep(2500);
  const row = page.locator('[data-testid="extensions-group-skill"] [data-testid="extension"]', { hasText: NAME }).first();
  await row.waitFor({ timeout: 15000 });
  await row.scrollIntoViewIfNeeded();
  R.log(`ROW before: ${R.clean(await row.innerText()).slice(0, 500)}`);
  await R.both(page, "l5-01-row-before");
  // 'Use in': open the editor and read the ticks.
  const useBtn = row.locator('[data-testid="skill-use-in"]').first();
  if (await useBtn.count()) {
    await useBtn.click();
    const ed = row.locator('[data-testid="skill-use-in-editor"]').first();
    await ed.waitFor({ timeout: 10000 });
    const allP = await ed.locator('[data-testid="skill-use-in-all-projects"]').isChecked().catch(() => null);
    const agents = ed.locator('[data-testid="skill-use-in-agent"]');
    const n = await agents.count();
    const ticks = [];
    for (let i = 0; i < n; i++) ticks.push({ id: await agents.nth(i).getAttribute("data-agent-id"), label: R.clean(await agents.nth(i).locator("xpath=..").innerText()), on: await agents.nth(i).isChecked() });
    R.log(`USE IN editor: all projects ${allP}; agents ${JSON.stringify(ticks)}`);
    await R.both(page, "l5-02-use-in-editor");
    const onlyCritic = ticks.filter((t) => t.on).length === 1 && ticks.find((t) => t.on && /critic/i.test(t.label));
    if (!onlyCritic) {
      for (let i = 0; i < n; i++) {
        const want = /critic/i.test(ticks[i].label);
        if (ticks[i].on !== want) await agents.nth(i).setChecked(want);
      }
      await ed.locator('[data-testid="skill-use-in-save"]').click();
      await R.sleep(1500);
      R.log("USE IN changed to only the critic and saved");
    } else {
      await ed.getByRole("button", { name: "Cancel" }).click();
      R.log("USE IN already only the critic: Cancel (nothing changed)");
    }
    await R.sleep(800);
  } else R.log("no 'Use in' button on the row");
  // The switch.
  const sw = row.locator('[data-testid="extension-toggle"]');
  const label = R.clean(await sw.innerText());
  R.log(`switch reads "${label}" (aria-checked ${await sw.getAttribute("aria-checked")})`);
  const tPress = Date.now();
  if (label !== "On") {
    await sw.click();
    await R.waitFor(page, async () => R.clean(await sw.innerText()) === "On", 15000);
  }
  R.log(`switch On after ${Date.now() - tPress} ms`);
  await R.sleep(1500);
  const notice = await page.locator('[data-testid="extensions-notice"]').allInnerTexts().catch(() => []);
  R.log(`NOTICE after the switch: ${JSON.stringify(notice.map(R.clean))}`);
  R.log(`ROW after: ${R.clean(await row.innerText()).slice(0, 500)}`);
  await R.both(page, "l5-03-row-after");
  const after = (await R.get("/skills")).json;
  R.saveJson("l5-skills-after", after);
  const s = skillOf(after, NAME);
  R.log(`API after: enabled ${s?.enabled} usedIn "${s?.usedIn}" uses ${JSON.stringify(s?.uses ?? null)}`);
  if (s?.enabled !== true) throw new Error("review-links is not On in the API");
  const l1 = R.ledgerShow();
  if (l1.rows !== l0.rows) R.log(`NOTE: ledger rows moved ${l0.rows} -> ${l1.rows} during line 5 (not from line 5: no call made here)`);
  const st = R.readState();
  R.writeState({ lines_done: [...new Set([...(st.lines_done ?? []), "5"])], next_line: "6", review_links_on_utc: new Date().toISOString() });
  await close();
});
