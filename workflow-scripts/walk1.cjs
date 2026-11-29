// Review walk for w8-status-read: Ada works on about.md; Bob, in his app, adds two tasks and
// presses Start; his session page should say the first is left to Ada and the second gets a heads-up.
"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d8d47626-344-2/scripts/bench/recorder.cjs");
const A = "review-w8-status-read";
const B = "review-w8-status-read-bob";

(async () => {
  const projects = await R.api(A, "GET", "/projects");
  const list = Array.isArray(projects) ? projects : projects.projects;
  const team = list.find((p) => p.name === "Team site");
  console.log("project", team.id);
  // Ada: one task naming about.md, started (her specialist reply waits 90 s).
  const t = await R.api(A, "POST", `/projects/${team.id}/tasks`, {
    title: "Write the about page in about.md",
    outcome: "about.md says who the team is.",
    riskTier: 1,
    specialist: "coder",
  });
  console.log("ada task", t.id ?? t.task?.id);
  const s = await R.startSession(A, team.id, "review walk: Ada works on about.md");
  console.log("ada session", JSON.stringify(s).slice(0, 200));
  // Wait for Ada's Working on now line on GitHub (the stand-in's issue comments).
  const gh = JSON.parse(require("fs").readFileSync(`/tmp/frbench/${A}/githost.json`, "utf8"));
  console.log("githost keys", Object.keys(gh));
  require("fs").writeFileSync("/tmp/frbench/review-w8-status-read/walk1-project.json", JSON.stringify({ id: team.id, session: s }));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
