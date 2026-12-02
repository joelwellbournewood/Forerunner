// w8g-start-tail bench walk: the plan card's CHF and Approve and start's start line with the
// daemon at FORERUNNER_CHF_PER_USD=1.25 (W8g-sm2-rate), then the Start dialog's typed budget
// (its sibling). Usage: node walk-rate.cjs <repo> <bench> <label>
"use strict";
const [repo, NAME, LABEL] = process.argv.slice(2);
const R = require(`${repo}/scripts/bench/recorder.cjs`);

(async () => {
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  try {
    await page.waitForTimeout(1500);
    if (/Set up later/.test(await page.content())) await R.skipSetup(page);
    await page.goto(page.url().replace(/\/[^/]*$/, "/"));
    await page.waitForTimeout(1000);
    await page.getByRole("button", { name: "New project", exact: true }).first().click();
    await page.waitForTimeout(500);
    await page.getByLabel("Name").fill("Quote rate");
    await page.getByLabel(/^Brief/).fill("A page that shows a random quote");
    await page.getByRole("button", { name: "Create project", exact: true }).click();
    await page.waitForURL(/\/projects\/[^/]+/, { timeout: 15_000 });
    const projectId = decodeURIComponent(/\/projects\/([^/?#]+)/.exec(page.url())[1]);
    await R.until(
      async () => {
        const s = await R.api(NAME, "GET", `/projects/${encodeURIComponent(projectId)}/intake`);
        return s.state === "pending" ? s : null;
      },
      120_000,
      1000,
      "the plan card",
    );
    await page.goto(page.url().replace(/\/projects\/.*$/, "/inbox"));
    await page.waitForTimeout(2000);
    const card = await R.step(page, `${LABEL} plan card at 1.25 CHF per USD`);
    console.log("CARD", (/[^\n]*About CHF[^\n]*/.exec(card) ?? [""])[0]);
    for (const line of card.split("\n").filter((l) => / · about CHF| · less than CHF/.test(l)))
      console.log("ROW", line);
    await page.getByRole("button", { name: "Approve and start", exact: true }).first().click();
    await page.waitForTimeout(1500);
    const sessions = await R.until(
      async () => {
        const s = await R.api(NAME, "GET", `/sessions?projectId=${encodeURIComponent(projectId)}`);
        const work = (Array.isArray(s) ? s : []).filter(
          (x) => x.projectId === projectId && !("planning" in x) && x.status !== "running",
        );
        return work.length ? work : null;
      },
      300_000,
      2000,
      "the session to end",
    );
    const sid = sessions[0].id;
    const events = await R.api(NAME, "GET", `/sessions/${encodeURIComponent(sid)}/events`);
    const promised = (Array.isArray(events) ? events : events.events ?? [])
      .filter((e) => e.type === "session.promised")
      .map((e) => e.text);
    console.log("START LINE", JSON.stringify(promised));
    await page.goto(page.url().replace(/\/inbox.*$/, `/sessions/${encodeURIComponent(sid)}`));
    await page.waitForTimeout(2000);
    const details = page.getByRole("button", { name: /Details/ }).first();
    if (await details.count()) await details.click().catch(() => undefined);
    await page.waitForTimeout(800);
    await R.step(page, `${LABEL} session page start line`);

    // The sibling: a project with no budget of its own, the Start dialog's typed budget.
    const other = await R.api(NAME, "POST", "/projects", { name: "Budget page", goal: "A page" });
    await R.api(NAME, "POST", `/projects/${encodeURIComponent(other.id)}/tasks`, {
      title: "Write the budget page",
      outcome: "budget.md is written",
      acceptanceCriteria: [],
      riskTier: 0,
      priority: "medium",
      status: "ready",
      budgetUsdMicro: 0,
    });
    await page.goto(page.url().replace(/\/sessions\/.*$/, `/projects/${encodeURIComponent(other.id)}`));
    await page.waitForTimeout(2000);
    await page.getByTestId("start-session").click();
    const dialog = page.getByTestId("start-session-dialog");
    await dialog.waitFor();
    await page.waitForTimeout(1500);
    const box = dialog.getByRole("textbox", { name: /Session budget/ });
    console.log("DEFAULT BUDGET", await box.inputValue());
    await box.fill("5");
    await page.waitForTimeout(1500);
    await R.step(page, `${LABEL} start dialog with CHF 5 typed`);
    await dialog.getByTestId("confirm-start-session").click();
    await page.waitForTimeout(2500);
    const all = await R.api(NAME, "GET", `/sessions?projectId=${encodeURIComponent(other.id)}`);
    const s2 = (Array.isArray(all) ? all : []).filter((x) => x.projectId === other.id);
    console.log("SESSION BUDGET", JSON.stringify(s2.map((x) => x.budgetCap ?? x.budget ?? x.cap)));
    await R.step(page, `${LABEL} after start`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
