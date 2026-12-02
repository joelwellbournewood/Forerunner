// Fixup walk, part 3, the laptop again (same store, after the desk's reads and session): its
// row and Start dialog still offer the waiting pull request, and its Start opens it.
"use strict";
const fs = require("node:fs");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-12";
const { api, waitForSession } = require(`${WT}/scripts/bench/recorder.cjs`);
const NAME = "fixup-w8g-start-tail";
const SP = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad";
const laptop = JSON.parse(fs.readFileSync(`${SP}/fu2-laptop.json`, "utf8"));
(async () => {
  const pid = laptop.projectId;
  const result = {};
  const me = await api(NAME, "GET", "/me");
  const row = (await api(NAME, "GET", `/projects/${pid}/tasks`)).find((t) => t.id === laptop.taskId);
  result.rowBefore = row?.display;
  const check = await api(NAME, "GET", `/projects/${pid}/start-check`);
  result.checkBefore = { blocked: check.blocked?.sentence ?? null, pullRequestsWaiting: check.pullRequestsWaiting, runnable: check.runnable };
  const before = (await api(NAME, "GET", `/inbox?humanId=${me.id}`)).messages?.map((m) => m.id) ?? [];
  const started = await api(NAME, "POST", "/sessions", { agentId: me.agent.id, projectId: pid, trigger: "manual" });
  const session = await waitForSession(NAME, started.session.id);
  result.session = { status: session.status };
  const events = await api(NAME, "GET", `/sessions/${started.session.id}/events`);
  result.lines = (Array.isArray(events) ? events : events.events ?? []).filter((e) => e.audience === "person").map((e) => e.text);
  const task = (await api(NAME, "GET", `/tasks/${laptop.taskId}`)).task;
  result.after = { prUrl: task.prUrl, label: task.display?.label };
  const inbox = await api(NAME, "GET", `/inbox?humanId=${me.id}`);
  result.updates = (inbox.messages ?? []).filter((m) => !before.includes(m.id) && m.projectId === pid).map((m) => m.body);
  fs.writeFileSync(`${SP}/fu2-laptop-end.json`, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
