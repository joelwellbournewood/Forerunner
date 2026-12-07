// Plan card: the intake's plan in the Inbox says who may use helpers.
const fs = require("node:fs");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_ae64943e-52d-2/scripts/bench/recorder.cjs");
const NAME = "review-helpers-core";
const out = {};
async function main() {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    const p = await R.createPlannedProject(NAME, {
      project: "Sums planned",
      goal: "A sum module with tests",
      brief: "A small JavaScript module that adds numbers, with tests for each case.",
      approve: false,
    });
    out.projectId = p.projectId;
    await page.goto(`${b.uiUrl}/inbox`);
    await page.waitForTimeout(2500);
    const txt = await R.step(page, "P inbox plan card");
    out.helperLines = await page.getByTestId("intake-helpers").allInnerTexts().catch(() => []);
    out.cardExcerpt = txt.split("\n").filter((l) => /helper|specialist|coder|writer|CHF/i.test(l)).slice(0, 20);
  } catch (e) {
    out.error = String(e.stack || e).slice(0, 1500);
  } finally {
    fs.writeFileSync("/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/helpers-walk-plan.json", JSON.stringify(out, null, 2));
    await browser.close();
  }
}
main();
