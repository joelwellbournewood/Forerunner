const R = require("/home/user/Forerunner/.claude/worktrees/wf_318427d6-af4-6/scripts/bench/recorder.cjs");
const { execFileSync } = require("node:child_process");
const n = "fixup-w8-carried-tail";
const repo = "/home/user/Forerunner/.claude/worktrees/wf_318427d6-af4-6";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const retry = async (fn) => {
  for (let i = 0; i < 10; i++) {
    try {
      return await fn();
    } catch (e) {
      await sleep(1000);
    }
  }
  return fn();
};
const principal = async () =>
  retry(async () => {
    const me = await R.api(n, "GET", "/me");
    const agents = await R.api(n, "GET", "/agents");
    return agents.find((a) => a.ownerHumanId === me.id && a.kind === "principal")?.name;
  });
(async () => {
  const out = {};
  out.now = await principal();
  out.me = (await retry(() => R.api(n, "GET", "/me"))).name;
  // Settings, Your name: Save sends the name alone (the second run already renamed to Alice).
  await retry(() => R.api(n, "POST", "/setup/profile", { name: "Bobby" }));
  out.afterSaveName = await principal();
  execFileSync("node", ["scripts/bench/restart-daemon.mjs", "--name", n], { cwd: repo, stdio: "pipe" });
  await sleep(2000);
  out.afterRestart = await principal();
  out.setupAgentName = (await retry(() => R.api(n, "GET", "/setup"))).agentName;
  const renames = await retry(() => R.api(n, "GET", "/changes?limit=20")).catch(() => null);
  out.changesSeen = Array.isArray(renames) ? renames.length : typeof renames;
  const { browser, page } = await R.openApp(n, { path: "/settings" });
  await page.waitForTimeout(2000);
  const t = await R.step(page, "w3-settings-alice-after-save-and-restart");
  out.settingsAgent = t.match(/Your agent[\s\S]{0,260}/)?.[0]?.replace(/\n+/g, " | ") ?? null;
  await browser.close();
  console.log(JSON.stringify(out, null, 1));
})().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
