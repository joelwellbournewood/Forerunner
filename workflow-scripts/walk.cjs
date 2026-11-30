// w8f-start-money bench walk: Settings' "When work is ready" row (W8e-left-12) and the Tasks
// drawer's "Change what it waits for" with "Start a session by itself" on (W8e-left-13).
// Usage: node walk.cjs <bench name> <label>
const R = require("/home/user/Forerunner/.claude/worktrees/wf_639b5613-dc5-4/scripts/bench/recorder.cjs");

async function main() {
  const [name, label] = process.argv.slice(2);
  const out = { label, checks: [] };
  const project = await R.api(name, "POST", "/projects", { name: label === "after" ? "Quote page" : `Quote page ${label}`, goal: "A page that shows a random quote" });
  const readme = await R.api(name, "POST", `/projects/${project.id}/tasks`, {
    title: "Write the README",
    outcome: "README.md says what the page is",
  });
  const faq = await R.api(name, "POST", `/projects/${project.id}/tasks`, {
    title: "Write the FAQ",
    outcome: "faq.md answers three questions",
  });
  const on = await R.api(name, "POST", "/commands/execute", {
    commands: [{ name: "settings.set", params: { key: "start_by_itself", value: true, project: project.id } }],
    source: "ui",
  });
  if (on.pendingId) await R.api(name, "POST", `/commands/${on.pendingId}/confirm`, { answer: "yes" });
  const { browser, page } = await R.openApp(name, { freshProfile: true });
  try {
    await R.skipSetup(page).catch(() => undefined);
    await page.goto(`${R.bench(name).uiUrl}/settings`);
    await page.waitForTimeout(1500);
    const row = page.getByText("Wait for my Start (the default)", { exact: false }).first();
    await row.scrollIntoViewIfNeeded().catch(() => undefined);
    out.settingsRow = (await row.textContent().catch(() => null)) ?? null;
    await R.step(page, `${label}-settings-when-work-is-ready`);
    await page.goto(`${R.bench(name).uiUrl}/projects/${project.id}/tasks`);
    await page.waitForTimeout(1500);
    const rows = page.getByTestId("task-row");
    const faqRow = rows.filter({ hasText: "Write the FAQ" }).first();
    await faqRow.getByTestId("task-title").click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.getByTestId("drawer-action-dependencies").click();
    const dialog = page.getByTestId("dependencies-dialog");
    await dialog.getByLabel(/Write the README/).check();
    await R.step(page, `${label}-dependencies-dialog`);
    await dialog.getByTestId("save-dependencies").click();
    const sentence = page.getByTestId("task-moved-sentence");
    await sentence.waitFor({ timeout: 15_000 });
    out.dependencySentence = await sentence.textContent();
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.waitForTimeout(500);
    await R.step(page, `${label}-dependency-line`);
    const sessions = await R.api(name, "GET", `/projects/${project.id}/sessions`).catch(() => null);
    out.sessionsAfter = sessions?.rows?.length ?? null;
    out.checks.push({
      name: "W8e-left-13: the line promises no start and names what does",
      ok:
        out.dependencySentence?.includes(
          "It runs after it is done, at your next Start or in a session that new work you make ready starts.",
        ) ?? false,
    });
    out.checks.push({
      name: "W8e-left-12: the row says the tasks ready now wait for your Start",
      ok: (out.settingsRow ?? "").includes("tasks already ready wait for your Start"),
    });
    out.readme = readme.task?.id ?? readme.id ?? null;
    out.faq = faq.task?.id ?? faq.id ?? null;
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(out, null, 2));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
