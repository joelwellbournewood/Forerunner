"use strict";
const path = require("node:path");
const R = require(path.join(process.env.REPO, "scripts/bench/recorder.cjs"));
const fs = require("node:fs");
const NAME = process.argv[2];
const usd = Number(process.argv[3]);
(async () => {
  const walk = JSON.parse(
    fs.readFileSync(path.join(R.bench(NAME).home, "..", "steps", "review-walk.json"), "utf8"),
  );
  const agents = await R.api(NAME, "GET", "/agents");
  const r = await R.apiRaw(NAME, "POST", "/sessions", {
    agentId: agents[0].id,
    projectId: walk.projectId,
    trigger: "manual",
    budgetUsdMicro: usd,
  });
  console.log(JSON.stringify({ status: r.status, body: r.body }));
  console.log(JSON.stringify((await R.api(NAME, "GET", `/sessions?projectId=${walk.projectId}`)).length));
})();
