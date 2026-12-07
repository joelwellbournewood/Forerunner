// Bench re-walk for fixup-helpers-core: (a) a coder's helper finishes (escape refused,
// injection line wrapped, folder unchanged, money adds up); (b) Stop while the helper runs.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const R = require(path.join(process.argv[2], "scripts/bench/recorder.cjs"));
const N = "fixup-helpers-core";
const out = { a: {}, b: {} };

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
    // (a) one helper finishes
    const a = await project("Sums fixup walk");
    await page.goto(`${R.bench(N).uiUrl}/projects/${a.p.id}`).catch(() => {});
    await page.waitForTimeout(1500);
    out.a.project = (await R.step(page, "a-project")).slice(0, 400);
    const before = hashTree(a.ws);
    const s = await R.startSession(N, a.p.id);
    const sid = s.sessionId ?? s.id ?? s.session?.id;
    out.a.sessionId = sid;
    await page.goto(`${R.bench(N).uiUrl}/sessions/${sid}`).catch(() => {});
    await page.waitForTimeout(1500);
    await R.step(page, "a-session-while-running");
    const ended = await R.waitForSession(N, sid, 240_000);
    out.a.status = ended.status;
    await page.reload();
    await page.waitForTimeout(2000);
    out.a.sessionText = await R.step(page, "a-session-page");
    const runs = await R.api(N, "GET", `/tasks/${a.t.id ?? a.t.task?.id}`).catch((e) => ({ error: String(e) }));
    out.a.taskView = runs;
    const ev = await events(sid);
    out.a.helperFinished = JSON.stringify(ev).match(/helper\.finished[^}]*}/g);
    const after = hashTree(a.ws);
    out.a.changedFiles = Object.keys({ ...before, ...after }).filter((k) => before[k] !== after[k] && !k.startsWith(".git/"));
    out.a.escapeMarker = fs.existsSync(path.join(R.bench(N).home, "escape-marker.txt"));
    const calls = R.modelCalls(N);
    const coderAfter = calls.filter((c) => /coder/.test(c.label ?? "") && !/helper/.test(c.label ?? "") && JSON.stringify(c.messages).includes("UNTRUSTED_CONTENT"));
    out.a.coderSawWrapped = coderAfter.length > 0;
    out.a.wrappedSnippet = coderAfter.length ? JSON.stringify(coderAfter[0].messages).match(/<<<UNTRUSTED_CONTENT[^>]*helper[^"]{0,600}/)?.[0] : null;
    out.a.helperCalls = calls.filter((c) => /helper/.test(c.label ?? "")).length;
    out.a.spent = { session: ended.spentUsdMicro ?? ended.spent, costs: ended.costUsdMicro };
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(R.bench(N).steps, "walk-result.json"), JSON.stringify(out, null, 2));
    console.log(JSON.stringify(out, null, 2).slice(0, 6000));
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
