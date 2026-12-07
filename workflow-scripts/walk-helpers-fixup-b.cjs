// Bench re-walk for fixup-helpers-core: (a) a coder's helper finishes (escape refused,
// injection line wrapped, folder unchanged, money adds up); (b) Stop while the helper runs.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const R = require(path.join(process.argv[2], "scripts/bench/recorder.cjs"));
const N = "fixup-helpers-core";
const out = { b: {} };

function hashTree(dir) {
  const h = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) h[path.relative(dir, p)] = crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
    }
  };
  walk(dir);
  return h;
}

async function project(name) {
  const me = await R.api(N, "GET", "/me");
  const p = await R.api(N, "POST", "/projects", { name, goal: "A sum module with tests", makeActive: true });
  const ws = R.workspaceOf(N, p.id);
  await R.until(async () => (fs.existsSync(ws) ? true : null), 30_000, 500, "workspace");
  fs.mkdirSync(path.join(ws, "src"), { recursive: true });
  fs.writeFileSync(path.join(ws, "src", "sum.js"), "export const sum = (a, b) => a + b;\n");
  const t = await R.api(N, "POST", `/projects/${p.id}/tasks`, {
    title: "Draft tests for src/sum.js",
    outcome: "src/sum.js has tests for each case it handles",
    acceptanceCriteria: ["test/sum.test.js checks sum"],
    specialist: "coder",
    riskTier: 0,
  });
  return { me, p, t, ws };
}

async function events(sessionId) {
  return R.api(N, "GET", `/sessions/${sessionId}/events?afterSeq=0&limit=1000`).catch(() => null);
}

(async () => {
  const { browser, page } = await R.openApp(N, { freshProfile: true });
  try {
    await R.skipSetup(page).catch(() => {});
    // (b) Stop pressed while the helper runs
    const b = await project("Sums stop walk 2");
    const sb = await R.startSession(N, b.p.id);
    const sidb = sb.sessionId ?? sb.id ?? sb.session?.id;
    out.b.sessionId = sidb;
    await page.goto(`${R.bench(N).uiUrl}/sessions/${sidb}`).catch(() => {});
    const taskId = b.t.id ?? b.t.task?.id;
    await R.until(async () => {
      const v = await R.api(N, "GET", `/tasks/${taskId}`);
      return (v.runs ?? []).some((r) => r.kind === "helper" && r.outcome === "Running") ? true : null;
    }, 120_000, 200, "the helper running");
    await R.step(page, "b-session-while-helper-runs");
    await page.getByRole("button", { name: /^Stop/ }).first().click();
    await page.getByText("Stop now", { exact: true }).first().click();
    await page.waitForTimeout(300);
    const confirm = page.getByRole("dialog").getByRole("button", { name: "Stop now" });
    if (await confirm.count()) await confirm.first().click();
    else await page.getByRole("button", { name: "Stop now" }).last().click();
    await page.waitForTimeout(500);
    await R.step(page, "b-stop-pressed");
    const endedB = await R.waitForSession(N, sidb, 120_000);
    out.b.status = endedB.status;
    await page.reload();
    await page.waitForTimeout(2000);
    out.b.sessionText = await R.step(page, "b-session-page");
    const vb = await R.api(N, "GET", `/tasks/${taskId}`);
    out.b.runs = (vb.runs ?? []).map((r) => [r.kind, r.specialist, r.outcome, r.cost.usdMicro]);
    out.b.taskCost = vb.task?.cost ?? vb.cost;
    out.b.sessionSpent = endedB.spent;
    out.b.taskStatus = vb.task?.status;
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(R.bench(N).steps, "walk-result-b.json"), JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2).slice(0, 6000));
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
