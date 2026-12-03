"use strict";
const path = require("node:path");
const fs = require("node:fs");
const R = require(path.join(process.env.REPO, "scripts/bench/recorder.cjs"));
const NAME = process.argv[2];
const count = () =>
  fs
    .readFileSync(R.bench(NAME).logs.daemon, "utf8")
    .split("\n")
    .filter((l) => l.includes("billing source picked")).length;
(async () => {
  const walk = JSON.parse(
    fs.readFileSync(path.join(R.bench(NAME).home, "..", "steps", "review-walk.json"), "utf8"),
  );
  const pid = walk.projectId;
  const tasks = await R.api(NAME, "GET", `/projects/${pid}/tasks`);
  const ready = tasks.filter((t) => t.status === "ready").length;
  for (let i = ready; i < 3; i++)
    await R.api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: `Write note ${i + 1}`,
      outcome: "a note",
      acceptanceCriteria: [],
      riskTier: 0,
      priority: "medium",
      status: "ready",
      budgetUsdMicro: 0,
    });
  await new Promise((r) => setTimeout(r, 3000));
  const before = count();
  await R.api(NAME, "GET", `/projects/${pid}/start-check`);
  await R.api(NAME, "GET", `/projects/${pid}/start-check`);
  await new Promise((r) => setTimeout(r, 1500));
  console.log(JSON.stringify({ readyTasks: 3, picksForTwoOpens: count() - before }));
})();
