// Review walk 2 (W8f-left-8, -16, -13): another desktop "vm" of the same person runs a session.
// argv: phase ("gone" | "nolastseen")
const { execFileSync } = require("node:child_process");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_fe3a49b9-5a5-5/scripts/bench/recorder.cjs");
const N = "review-w8g-own-devices";
const WT = "/home/user/Forerunner/.claude/worktrees/wf_fe3a49b9-5a5-5";
const STORE = "sqlite:/tmp/frbench/review-w8g-own-devices/home/data/state.sqlite";
const phase = process.argv[2];
const seed = (projectId, lastSeen, started) =>
  JSON.parse(
    execFileSync(
      "npx",
      ["tsx", "zz-review-seed.ts", STORE, projectId, String(lastSeen), String(started)],
      { cwd: WT, encoding: "utf8" },
    )
      .trim()
      .split("\n")
      .pop(),
  );
(async () => {
  const name = phase === "gone" ? "Club site" : "Band site";
  const project = await R.api(N, "POST", "/projects", {
    name,
    goal: "Menus that work",
    activate: true,
  });
  const s =
    phase === "gone"
      ? seed(project.id, 35, 50) // other computer last seen 35 min ago; session started 50 min ago
      : seed(project.id, "null", 50); // presence never ran there (a SQLite store): last_seen null
  console.log("seeded", phase, JSON.stringify(s));
  const { browser, page } = await R.openApp(N);
  try {
    await page.goto(`${new URL(page.url()).origin}/projects/${project.id}/sessions`);
    await page.waitForTimeout(2500);
    console.log("--- sessions tab ---\n" + (await R.step(page, `${phase}-sessions-tab`)));
    const bar = page.getByTestId("run-indicator-bar");
    if (await bar.count()) {
      console.log("BAR:", await bar.innerText());
      await page.getByTestId("run-stop").first().click();
      await page.waitForTimeout(500);
      console.log("--- stop menu ---\n" + (await R.step(page, `${phase}-stop-menu`)));
      const now = page.getByTestId("run-stop-now");
      if (await now.count()) {
        await now.first().click();
        await page.waitForTimeout(300);
        const confirm = page.getByTestId("run-stop-now-confirm");
        if (await confirm.count()) await confirm.first().click();
        await page.waitForTimeout(1500);
        console.log("--- after stop now ---\n" + (await R.step(page, `${phase}-stop-now-answer`)));
      }
    } else console.log("no run bar");
    await page.keyboard.press("Escape").catch(() => undefined);
    await page.goto(`${new URL(page.url()).origin}/settings`);
    await page.waitForTimeout(2000);
    const devices = page.getByTestId("devices-section");
    if (await devices.count()) await devices.scrollIntoViewIfNeeded();
    console.log("--- settings ---\n" + (await R.step(page, `${phase}-settings-devices`)).slice(0, 3000));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
