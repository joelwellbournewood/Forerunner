// Review walk, part 1: Bob's project on team/shared with one task run to its pull request.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_028deb88-6e0-2/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const N = "review-w8-github-feed";
const out = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/walk-state.json";

(async () => {
  const made = await R.api(N, "POST", "/projects", {
    name: "Team site",
    goal: "A small site for the team",
    repos: ["team/shared"],
    switch: true,
  });
  const pid = made.id;
  console.log("project", pid);
  const me = await R.api(N, "GET", "/me");
  const t1 = await R.api(N, "POST", `/projects/${encodeURIComponent(pid)}/tasks`, {
    title: "Write the team page in team.md",
    outcome: "team.md lists who is on the team",
    riskTier: 1,
    specialist: "coder",
  });
  console.log("task", t1.id ?? t1.task?.id);
  const started = await R.startSession(N, pid);
  const sid = started.session?.id ?? started.id;
  console.log("session", sid);
  const s = await R.waitForSession(N, sid, 300_000);
  console.log("session ended", s.status);
  const tasks = await R.api(N, "GET", `/projects/${encodeURIComponent(pid)}/tasks`);
  console.log(tasks.map((t) => `${t.title}=${t.status}`).join(", "));
  fs.writeFileSync(out, JSON.stringify({ pid, sid, agentId: me.agent?.id }, null, 2));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
