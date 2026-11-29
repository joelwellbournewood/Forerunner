// Review walk, part 4: Ada works on about.md again (same session stamp: no new Updates line);
// Bob adds "Add the menu to index.html" (shares index.html with Ada's waiting #4: heads-up, runs)
// and "Write the about page in about.md" (Ada's fresh Working on now line covers it: left to her),
// starts a session, and reads his session page, his Overview and his status comment.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const N = "review-w8-github-feed";
const S = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad";
const state = JSON.parse(fs.readFileSync(`${S}/walk-state.json`, "utf8"));
const TSX = "/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2/node_modules/.bin/tsx";
const ada = (step) =>
  execFileSync(TSX, [`${S}/ada.ts`, step], {
    encoding: "utf8",
    cwd: "/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2",
  });

(async () => {
  console.log(ada("working-again"));
  const pid = state.pid;
  for (const title of ["Add the menu to index.html", "Write the about page in about.md"]) {
    const t = await R.api(N, "POST", `/projects/${encodeURIComponent(pid)}/tasks`, {
      title,
      outcome: `${title} is done`,
      riskTier: 1,
      specialist: "coder",
    });
    console.log("task", title, t.id ?? t.task?.id);
  }
  const started = await R.startSession(N, pid);
  const sid = started.session?.id ?? started.id;
  console.log("session", sid);
  const s = await R.waitForSession(N, sid, 300_000);
  console.log("ended", s.status);
  const tasks = await R.api(N, "GET", `/projects/${encodeURIComponent(pid)}/tasks`);
  console.log(tasks.map((t) => `${t.title}=${t.status}`).join(" | "));
  const { browser, page } = await R.openApp(N);
  try {
    const ui = R.bench(N).uiUrl.replace(/\/$/, "");
    await page.goto(`${ui}/sessions/${sid}`);
    await page.waitForTimeout(3000);
    const details = page.getByRole("button", { name: /Details/ });
    if (await details.count()) await details.first().click().catch(() => undefined);
    await page.waitForTimeout(1000);
    const sp = await R.step(page, "bob-session-2", { fullPage: true });
    fs.writeFileSync(`${S}/session2.txt`, sp ?? "");
    await page.goto(`${ui}/projects/${pid}`);
    await page.waitForTimeout(4000);
    const ov = await R.step(page, "bob-overview-after-session-2", { fullPage: true });
    fs.writeFileSync(`${S}/overview-s2.txt`, ov ?? "");
    await page.goto(`${ui}/inbox`);
    await page.waitForTimeout(3000);
    const ib = await R.step(page, "bob-inbox-after-session-2", { fullPage: true });
    fs.writeFileSync(`${S}/inbox-3.txt`, ib ?? "");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
