// Near-cap refusal walk: tiny task budgets, see whether ask_helper is refused before anything starts.
const fs = require("node:fs");
const path = require("node:path");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_ae64943e-52d-2/scripts/bench/recorder.cjs");
const NAME = "review-helpers-core";
const enc = encodeURIComponent;
const out = {};

async function main() {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    for (const chf of (process.env.BUDGETS || "15000,10000").split(",").map(Number)) {
      const created = await R.api(NAME, "POST", "/projects", { name: `Sums tiny ${chf} ${process.env.TAG || ""}`.trim(), goal: "A sum module with tests" });
      const projectId = created.id;
      const ws = R.workspaceOf(NAME, projectId);
      fs.mkdirSync(path.join(ws, "src"), { recursive: true });
      fs.writeFileSync(path.join(ws, "src", "sum.js"), "export function sum(a, b) {\n  return a + b;\n}\n");
      const task = await R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
        title: "Draft tests for src/sum.js",
        outcome: "src/sum.js has tests for each case",
        acceptanceCriteria: ["test/sum.test.js covers each case"],
        priority: "medium", status: "ready", dependsOn: [], specialist: "coder", riskTier: 1,
        budgetChfMicro: chf,
      });
      const start = await R.apiRaw(NAME, "POST", "/sessions", { agentId: (await R.api(NAME, "GET", "/me")).agent.id, projectId, trigger: "manual", reason: "tiny budget" });
      const res = { start: { status: start.status, body: JSON.stringify(start.body).slice(0, 400) } };
      if (start.status < 400) {
        const sid = start.body.id ?? start.body.sessionId ?? start.body.session?.id;
        const ended = await R.waitForSession(NAME, sid, 300000);
        res.status = ended.status;
        const calls = R.modelCalls(NAME).filter((c) => c.sessionId === sid);
        res.helperCalls = calls.filter((c) => /-helper/.test(c.label ?? "")).length;
        res.askOffered = calls.some((c) => (c.tools ?? []).includes("ask_helper"));
        const m = calls.map((c) => JSON.stringify(c.messages)).find((x) => /no room|share is below|wrap up/i.test(x) && /ask_helper/.test(x));
        if (m) { const i = m.search(/no room|share is below/i); res.refusal = i >= 0 ? m.slice(Math.max(0, i - 400), i + 250) : null; }
        const events = await R.api(NAME, "GET", `/sessions/${enc(sid)}/events`);
        const evs = Array.isArray(events) ? events : events.events ?? [];
        res.events = evs.filter((e) => /helper|ask helper|wrap/i.test(JSON.stringify(e))).map((e) => `${e.type} ${e.audience} ${e.text} ${JSON.stringify(e.payload ?? {}).slice(0, 200)}`);
        const tasks = await R.api(NAME, "GET", `/projects/${enc(projectId)}/tasks`);
        res.task = tasks.map((t) => ({ status: t.status, spent: t.spent, label: t.display?.label }));
        await page.goto(`${b.uiUrl}/sessions/${enc(sid)}`);
        await page.waitForTimeout(2000);
        await page.getByTestId("details-toggle").check().catch(() => undefined);
        await page.waitForTimeout(1000);
        const txt = await R.step(page, `D ${chf} session details`);
        res.detailLines = txt.split("\n").filter((x) => /helper|refus|room/i.test(x));
        await page.goto(`${b.uiUrl}/projects/${enc(projectId)}/tasks`);
        await page.waitForTimeout(1500);
        await page.getByTestId("task-title").first().click();
        await page.waitForTimeout(1500);
        await R.step(page, `D ${chf} task drawer`);
        res.drawerRuns = await page.getByTestId("drawer-run").allInnerTexts().catch(() => []);
      }
      out[chf] = res;
    }
  } catch (e) {
    out.error = String(e.stack || e).slice(0, 1500);
  } finally {
    fs.writeFileSync("/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/helpers-walk-d.json", JSON.stringify(out, null, 2));
    await browser.close();
  }
}
main();
