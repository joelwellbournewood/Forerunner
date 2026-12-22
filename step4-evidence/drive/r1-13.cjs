// R1 line 13 (merge part; the chat part runs with r1-chat.cjs): 'Merge' on the first reviewed pull
// request. The Tasks tab is read first (its row and drawer show no Merge: the app's own words say
// "press Merge on the Overview"), then the Overview's 'Waiting for you to merge' row of #78 (the
// hosting research, the first review of R1) gets one press of Merge; its answer is read and the
// row is watched until it leaves the list or 120 s pass.
"use strict";
const R = require("./r1-common.cjs");
const PR = 78;
const TITLE = "Compare three free hosting options in hosting.md";
R.run("r1-13", async () => {
  const st = R.readState();
  const id = st.project_id;
  const enc = encodeURIComponent(id);
  R.precheck("0.01");
  const prs0 = await R.getSave("l13-prs-before", `/projects/${enc}/pull-requests`);
  for (const x of prs0.json?.waiting ?? []) R.log(`API waiting #${x.number} ${x.kind} merge ${JSON.stringify(x.merge)}`);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/tasks`);
  await page.locator('[data-testid="task-row"]').first().waitFor({ timeout: 15000 });
  await R.sleep(1200);
  const row = page.locator('[data-testid="task-row"]').filter({ hasText: TITLE }).first();
  R.log(`TASKS ROW: ${R.clean(await row.innerText())}`);
  R.log(`Merge buttons on the Tasks tab: ${await page.getByRole("button", { name: /^Merge$/ }).count()}`);
  await row.click();
  await R.sleep(1500);
  const drawer = page.locator('[role="dialog"], aside, [data-testid="task-drawer"]').last();
  const dtxt = R.clean(await drawer.innerText().catch(() => ""));
  R.log(`DRAWER buttons: ${JSON.stringify((await drawer.getByRole("button").allInnerTexts().catch(() => [])).map(R.clean))}`);
  R.log(`DRAWER merge words: ${(dtxt.match(/.{0,120}[Mm]erge.{0,160}/g) || []).slice(0, 4).join(" || ")}`);
  await R.both(page, "l13-01-tasks-drawer-no-merge");
  await page.keyboard.press("Escape");
  await R.goto(page, `/projects/${enc}`);
  await page.locator('[data-testid="prs-waiting"]').waitFor({ timeout: 15000 });
  await R.sleep(1500);
  const wait = page.locator('[data-testid="prs-waiting"]');
  R.log(`OVERVIEW 'Waiting for you to merge': ${R.clean(await wait.innerText())}`);
  await wait.scrollIntoViewIfNeeded();
  await R.both(page, "l13-02-overview-waiting");
  const li = page.locator(`[data-testid="pr-waiting"][data-number="${PR}"]`);
  R.log(`ROW #${PR}: ${R.clean(await li.innerText())} (merge-state ${await li.getAttribute("data-merge-state")})`);
  const t0 = Date.now();
  await li.locator('[data-testid="pr-merge"]').click();
  R.log(`pressed Merge on #${PR} at ${new Date(t0).toISOString()}`);
  let answer = "";
  for (let i = 0; i < 60; i++) {
    await R.sleep(500);
    answer = R.clean(await page.locator('[data-testid="merge-answer"], [data-testid="merge-error"]').allInnerTexts().then((a) => a.join(" | ")).catch(() => ""));
    if (answer) break;
  }
  R.log(`MERGE ANSWER (${Date.now() - t0} ms): ${answer || "(none within 30 s)"}`);
  await R.both(page, "l13-03-after-merge-press");
  let gone = false;
  for (let i = 0; i < 60; i++) {
    const p = (await R.get(`/projects/${enc}/pull-requests`)).json;
    if (!(p?.waiting ?? []).some((x) => x.number === PR)) {
      gone = true;
      break;
    }
    await R.sleep(2000);
  }
  R.log(`#${PR} left the waiting list: ${gone} after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await R.sleep(1500);
  R.log(`OVERVIEW after: ${R.clean(await page.locator("main").first().innerText()).match(/Waiting for you to merge.{0,1500}/)?.[0] ?? "(no waiting list)"}`);
  R.log(`merge-answer now: ${R.clean(await page.locator('[data-testid="merge-answer"]').allInnerTexts().then((a) => a.join(" | ")).catch(() => ""))}`);
  await R.both(page, "l13-04-overview-after");
  await R.getSave("l13-prs-after", `/projects/${enc}/pull-requests`);
  R.writeState({ merged: [{ pr: PR, pressed_utc: new Date(t0).toISOString(), answer, left_waiting: gone }] });
  await close();
});
