// Review walk 3: Settings > Advanced > Devices (two "vm" rows: W8f-left-16), and an unknown
// project's pages (W8f-left-13).
const R = require("/home/user/Forerunner/.claude/worktrees/wf_fe3a49b9-5a5-5/scripts/bench/recorder.cjs");
const N = "review-w8g-own-devices";
(async () => {
  const { browser, page } = await R.openApp(N);
  try {
    const origin = new URL(page.url()).origin;
    await page.goto(`${origin}/settings`);
    await page.waitForTimeout(1500);
    await page.getByTestId("settings-advanced-summary").click();
    await page.waitForTimeout(1500);
    const apart = page.getByTestId("device-apart");
    console.log("apart rows:", await apart.count());
    for (let i = 0; i < (await apart.count()); i++) console.log(" -", await apart.nth(i).innerText());
    const first = apart.first();
    if (await first.count()) await first.scrollIntoViewIfNeeded();
    const t = await R.step(page, "devices-twins");
    const i = t.indexOf("Devices");
    console.log(t.slice(Math.max(0, i - 50), i + 900));
    for (const sub of ["", "/tasks", "/sessions", "/costs", "/files", "/data"]) {
      await page.goto(`${origin}/projects/01a00000-0000-7000-8000-000000000000${sub}`);
      await page.waitForTimeout(1500);
      const txt = await R.step(page, `unknown-project${sub.replace("/", "-") || "-overview"}`);
      const main = txt.split("\n").filter((l) => /project|computer|Home/i.test(l));
      console.log(`unknown ${sub || "/"}:`, JSON.stringify(main.slice(0, 6)));
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
