// Review walk 3: Settings' "When work is ready" row (W8e-left-12), turned on through Settings, and
// the dependency line with "Start a session by itself" on (W8e-left-13) through the Tasks drawer.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_639b5613-dc5-5/scripts/bench/recorder.cjs");
const N = "review-w8f-start-money";
const enc = encodeURIComponent;
const out = (...a) => console.log(...a);

(async () => {
  const project = await R.api(N, "POST", "/projects", { name: "Quote page", goal: "A quote page" });
  const ids = [];
  for (const title of ["Write the README in README.md", "Write the FAQ in faq.md"]) {
    const t = await R.api(N, "POST", `/projects/${enc(project.id)}/tasks`, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: [],
      priority: "medium",
      status: "ready",
      dependsOn: [],
      specialist: "coder",
      riskTier: 0,
    });
    ids.push(t.id);
  }
  const { browser, page } = await R.openApp(N);
  try {
    await page.goto(`${R.bench(N).uiUrl}/settings`);
    await page.waitForTimeout(1500);
    // Advanced, if the section is folded.
    const adv = page.getByRole("button", { name: /Advanced/ }).first();
    if (await adv.isVisible().catch(() => false)) await adv.click().catch(() => undefined);
    await page.waitForTimeout(800);
    const row = page.locator('[data-testid="setting-row"][data-key="project.start_by_itself"]').filter({ hasText: "Quote page" }).first();
    let rowText = await row.innerText().catch(() => "");
    if (!rowText) {
      const all = await page.locator("body").innerText();
      rowText = all.split("\n").filter((l) => /When work is ready|Quote page/.test(l)).join("\n");
    }
    out("--- settings row ---\n", rowText);
    await row.scrollIntoViewIfNeeded().catch(() => undefined);
    await R.step(page, "rv-06-settings-when-work-is-ready");
    // Turn it on as Settings does (the change card's yes).
    const on = await R.api(N, "POST", "/commands/execute", {
      commands: [{ name: "settings.set", params: { key: "start_by_itself", value: true, project: project.id } }],
      source: "ui",
    });
    if (on.pendingId) {
      const yes = await R.api(N, "POST", `/commands/${on.pendingId}/confirm`, { answer: "yes" }).catch((e) => ({ err: String(e) }));
      out("start_by_itself on:", JSON.stringify(yes.status ?? yes));
    } else out("start_by_itself:", on.status, on.reason ?? "");
    const before = (await R.api(N, "GET", `/sessions?projectId=${project.id}`));
    const nBefore = (before.sessions ?? before).length;
    await page.goto(`${R.bench(N).uiUrl}/projects/${project.id}/tasks`);
    await page.waitForTimeout(1500);
    await page.getByText("Write the FAQ in faq.md").first().click();
    await page.getByTestId("task-drawer").waitFor();
    await page.getByTestId("drawer-action-dependencies").click();
    const dlg = page.getByTestId("dependencies-dialog");
    await dlg.waitFor();
    await dlg.getByLabel(/Write the README in README.md/).check();
    await R.step(page, "rv-07-dependencies-dialog");
    await dlg.getByTestId("save-dependencies").click();
    await page.getByTestId("task-moved-sentence").waitFor({ timeout: 10_000 });
    out("--- line (waits) ---\n", await page.getByTestId("task-moved-sentence").innerText());
    await R.step(page, "rv-08-dependency-line");
    await page.waitForTimeout(3000);
    const after = await R.api(N, "GET", `/sessions?projectId=${project.id}`);
    out("sessions before/after:", nBefore, (after.sessions ?? after).length);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
