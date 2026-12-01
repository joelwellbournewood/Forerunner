// Review walk 1: skip setup, make a project with a task, then show the screens with the store
// seeded by seed.ts (another desktop of the same person with a running session).
const R = require("/home/user/Forerunner/.claude/worktrees/wf_fe3a49b9-5a5-5/scripts/bench/recorder.cjs");
const N = "review-w8g-own-devices";
(async () => {
  const { browser, page } = await R.openApp(N, { freshProfile: true });
  try {
    await R.skipSetup(page).catch(() => undefined);
    await page.waitForTimeout(1000);
    console.log((await R.step(page, "01-home")).slice(0, 400));
    const me = await R.api(N, "GET", "/me");
    const agents = await R.api(N, "GET", "/agents");
    console.log(JSON.stringify({ me: { id: me.id, name: me.name, deviceId: me.deviceId }, agents: agents.map((a) => [a.id, a.kind, a.name]) }));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
