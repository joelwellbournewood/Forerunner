"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_203c4758-f16-7/scripts/bench/recorder.cjs");
const [name, projectId] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flat = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
(async () => {
  await R.api(name, "POST", `/projects/${projectId}/tasks`, {
    title: "Write the news page",
    outcome: "news page exists",
    criteria: ["news page exists"],
    riskTier: 0,
    status: "ready",
  });
  const agents = await R.api(name, "GET", "/agents");
  const agentId = (agents.agents ?? agents)[0].id;
  const a = await R.api(name, "POST", "/sessions", { agentId, projectId, trigger: "manual" });
  const b = await R.api(name, "POST", "/sessions", {
    agentId,
    projectId,
    trigger: "manual",
    budgetChfMicro: 8000000,
  });
  console.log("first", a.result, "second", b.result, b.ahead, b.message ?? "");
  const list = await R.until(
    async () => {
      const s = await R.api(name, "GET", `/sessions?projectId=${projectId}`);
      const all = s.sessions ?? s;
      return all.length >= 10 && all.every((x) => !!x.endedAt) ? all : null;
    },
    300000,
    1000,
    "both to end",
  );
  console.log(
    JSON.stringify(
      list.slice(0, 2).map((x) => ({ status: x.status, budgetCap: x.budgetCap, summary: x.summary })),
      null,
      1,
    ),
  );
  const { context, page } = await R.openApp(name, { path: `/projects/${projectId}` });
  await sleep(3500);
  await R.step(page, "G3 overview after the start that waited");
  console.log("header:", flat(await page.locator('[data-testid="project-header"]').innerText()));
  console.log("last:", flat(await page.locator('[data-testid="last-result"]').innerText()));
  await page.goto(`${R.bench(name).uiUrl}/sessions/${list[0].id}`, { waitUntil: "domcontentloaded" });
  await sleep(2500);
  const sp = await R.step(page, "G4 session page of the start that waited");
  console.log(sp.split("\n").filter((l) => l.trim()).slice(0, 25).join("\n"));
  console.log("problems", JSON.stringify(R.problems(name).slice(-10)));
  await context.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
