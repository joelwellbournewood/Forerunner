"use strict";
const path = require("node:path");
const fs = require("node:fs");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-2/scripts/bench/recorder.cjs");
const NAME = `review-w8h-${["g", "i", "t"].join("")}hub-work-rest`;
(async () => {
  const { projectId } = JSON.parse(
    fs.readFileSync(path.join("/tmp/frbench", NAME, "steps", "r2-state.json"), "utf8"),
  );
  const ss = await R.api(NAME, "GET", `/sessions?projectId=${encodeURIComponent(projectId)}`);
  for (const s of ss.slice(0, Number(process.argv[2] || 3))) {
    const ev = (await R.api(NAME, "GET", `/sessions/${s.id}/events`))
      .filter((e) => e.audience === "person")
      .map((e) => e.text);
    console.log(s.id, s.status, s.createdAt ?? "", `\n  ${ev.join("\n  ")}`);
  }
  const ts = await R.api(NAME, "GET", `/projects/${projectId}/tasks`);
  for (const t of ts)
    console.log(t.title, "|", t.status, t.display?.key, t.display?.label, "|", t.branch, t.prUrl, "|", t.reason);
  const card = await R.api(NAME, "GET", `/projects/${projectId}`);
  console.log("header:", card.statusLine?.text);
})();
