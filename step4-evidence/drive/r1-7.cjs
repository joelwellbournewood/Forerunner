// R1 line 7 (no model call): while the session runs (here the second session, the first having
// ended before part B), Extensions -> Skills: switch 'page-language' On (put in before Start with
// the switch Off; Use in: every agent, read in its editor). It waits until the session has read
// its skills (session.skills_read) so the switch comes after the session started.
"use strict";
const R = require("./r1-common.cjs");
const NAME = "page-language";
const skillOf = (v, n) => (v?.skills ?? []).find((x) => x.name === n) ?? null;
R.run("r1-7", async () => {
  const st = R.readState();
  const sid = st.session2?.id;
  if (!sid) throw new Error("no session2 id in the state file");
  const w0 = Date.now();
  let seen = null;
  for (;;) {
    const ev = (await R.get(`/sessions/${encodeURIComponent(sid)}/events?afterSeq=0`)).json;
    const el = Array.isArray(ev) ? ev : (ev?.events ?? []);
    seen = el.find((e) => /skills_read/.test(e.kind ?? e.type ?? ""));
    const started = el.find((e) => /task\.started/.test(e.kind ?? e.type ?? ""));
    if (seen && started) {
      R.log(`session read its skills: ${R.clean(seen.text ?? seen.message ?? "")} at ${seen.at ?? seen.createdAt}; first task.started: ${R.clean(started.text ?? "")} at ${started.at ?? started.createdAt}`);
      break;
    }
    if (Date.now() - w0 > 120000) {
      R.log(`no skills_read + task.started within 120 s (skills_read ${!!seen}); switching anyway`);
      break;
    }
    await R.sleep(1000);
  }
  const sess = (await R.get(`/sessions/${encodeURIComponent(sid)}`)).json;
  R.log(`session state before the switch: ${(sess?.session ?? sess)?.status ?? (sess?.session ?? sess)?.state}`);
  const before = (await R.get("/skills")).json;
  R.saveJson("l7-skills-before", before);
  R.log(`API before: ${JSON.stringify(skillOf(before, NAME))?.slice(0, 500)}`);
  const { page, close } = await R.open();
  await R.goto(page, "/extensions");
  await R.sleep(2000);
  const row = page.locator('[data-testid="extensions-group-skill"] [data-testid="extension"]', { hasText: NAME }).first();
  await row.waitFor({ timeout: 15000 });
  await row.scrollIntoViewIfNeeded();
  R.log(`ROW before: ${R.clean(await row.innerText()).slice(0, 500)}`);
  const useBtn = row.locator('[data-testid="skill-use-in"]').first();
  if (await useBtn.count()) {
    await useBtn.click();
    const ed = row.locator('[data-testid="skill-use-in-editor"]').first();
    await ed.waitFor({ timeout: 10000 });
    const agents = ed.locator('[data-testid="skill-use-in-agent"]');
    const n = await agents.count();
    const ticks = [];
    for (let i = 0; i < n; i++) ticks.push({ id: await agents.nth(i).getAttribute("data-agent-id"), on: await agents.nth(i).isChecked() });
    R.log(`USE IN editor: all projects ${await ed.locator('[data-testid="skill-use-in-all-projects"]').isChecked().catch(() => null)}; agents ticked ${ticks.filter((t) => t.on).length} of ${n}: ${JSON.stringify(ticks)}`);
    await R.both(page, "l7-01-use-in-editor");
    if (ticks.some((t) => !t.on)) {
      for (let i = 0; i < n; i++) if (!ticks[i].on) await agents.nth(i).setChecked(true);
      await ed.locator('[data-testid="skill-use-in-save"]').click();
      R.log("USE IN: ticked every agent and saved");
    } else {
      await ed.getByRole("button", { name: "Cancel" }).click();
      R.log("USE IN already every agent: Cancel (nothing changed)");
    }
    await R.sleep(800);
  }
  const sw = row.locator('[data-testid="extension-toggle"]');
  const tPress = new Date().toISOString();
  if (R.clean(await sw.innerText()) !== "On") {
    await sw.click();
    await R.waitFor(page, async () => R.clean(await sw.innerText()) === "On", 15000);
  }
  R.log(`page-language switched On at ${tPress}`);
  await R.sleep(1200);
  R.log(`NOTICE: ${JSON.stringify((await page.locator('[data-testid="extensions-notice"]').allInnerTexts().catch(() => [])).map(R.clean))}`);
  R.log(`ROW after: ${R.clean(await row.innerText()).slice(0, 500)}`);
  await R.both(page, "l7-02-row-after");
  const after = (await R.get("/skills")).json;
  R.saveJson("l7-skills-after", after);
  const s = skillOf(after, NAME);
  R.log(`API after: enabled ${s?.enabled} usedIn "${s?.usedIn}"`);
  if (s?.enabled !== true) throw new Error("page-language is not On");
  const sess2 = (await R.get(`/sessions/${encodeURIComponent(sid)}`)).json;
  R.log(`session state after the switch: ${(sess2?.session ?? sess2)?.status ?? (sess2?.session ?? sess2)?.state}`);
  R.writeState({ lines_done: [...new Set([...(R.readState().lines_done ?? []), "7"])], next_line: "8", page_language_on_utc: tPress });
  await close();
});
