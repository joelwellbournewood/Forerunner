"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-2/scripts/bench/recorder.cjs");
const NAME = `review-w8h-${["g", "i", "t"].join("")}hub-work-rest`;
(async () => {
  const changes = await R.api(NAME, "GET", "/changes");
  const list = Array.isArray(changes) ? changes : (changes.items ?? changes.changes ?? []);
  for (const c of list.slice(0, 30))
    console.log(JSON.stringify({ s: c.sentence ?? c.summary ?? c.text, cmd: c.command ?? c.name, at: c.createdAt }).slice(0, 300));
})();
