// Merge live-early: the area walk on a bench started with --provider bench --githost <port>
// (stand-in model, stand-in GitHub) and the knobs below.
//   node le-merge-walk.cjs <bench> <out.json>
// Bench env: FORERUNNER_BENCH_CACHES="cache notes", FORERUNNER_BENCH_CRITIC_REJECT="retry guide",
// FORERUNNER_BENCH_ASK="page colour", FORERUNNER_BENCH_THOROUGH_SAYS=<absence sentence>,
// FORERUNNER_BENCH_CHAT_SAYS={"was merged": ..., "decisions for conflicts": ...}.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const R = require("/home/user/Forerunner/scripts/bench/recorder.cjs");

const NAME = process.argv[2] || "merge-le-walk";
const OUT = process.argv[3] || path.join(process.cwd(), "le-merge-walk.json");
const ONLY = (process.argv[4] || "").split(",").filter(Boolean);
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const result = { bench: NAME, startedAt: new Date().toISOString(), checks: [], cases: {} };
const save = () => fs.writeFileSync(OUT, `${JSON.stringify(result, null, 2)}\n`);
function check(name, ok, detail) {
  result.checks.push({ name, ok: !!ok, detail: detail ?? null });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${String(detail).slice(0, 600)}` : ""}`);
  save();
}
const b0 = R.bench(NAME);
const benchDir = path.dirname(b0.home);
const UI = b0.uiUrl;
const REPO = "bench/seeded";

function ghInfo() {
  return JSON.parse(fs.readFileSync(path.join(benchDir, "githost.json"), "utf8"));
}
/** The stand-in GitHub's REST answer, with the stand-in's own token (never printed). */
async function gh(route) {
  const info = ghInfo();
  const res = await fetch(`${info.url}${route}`, {
    headers: { authorization: `token ${info.token}`, accept: "application/vnd.github+json" },
  });
  const text = await res.text();
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {}
  return { status: res.status, body };
}
const callsNow = () => R.modelCalls(NAME);
function microOf(c) {
  const u = c.reply?.usage;
  if (!u) return Number.NaN;
  return (
    (u.input_tokens ?? 0) +
    (u.cache_read_input_tokens ?? 0) +
    (u.cache_creation_input_tokens ?? 0) +
    (u.output_tokens ?? 0)
  );
}
const msgText = (m) =>
  typeof m.content === "string"
    ? m.content
    : m.content
        .map((b) =>
          b.type === "text"
            ? b.text
            : b.type === "tool_result"
              ? typeof b.content === "string"
                ? b.content
                : JSON.stringify(b.content)
              : "",
        )
        .join("\n");
const sent = (c) => [c.system ?? "", ...(c.messages ?? []).map(msgText)].join("\n");
function toolResults(turn, name) {
  const ids = new Map();
  const out = [];
  for (const call of turn)
    for (const m of call.messages ?? []) {
      if (typeof m.content === "string") continue;
      for (const b of m.content) {
        if (b.type === "tool_use") ids.set(b.id, b.name);
        if (b.type === "tool_result" && ids.get(b.tool_use_id) === name) {
          const t = typeof b.content === "string" ? b.content : JSON.stringify(b.content);
          if (!out.includes(t)) out.push(t);
        }
      }
    }
  return out;
}

async function newTask(projectId, title, extra = {}) {
  return R.api(NAME, "POST", `/projects/${enc(projectId)}/tasks`, {
    title,
    outcome: `${title} is done`,
    acceptanceCriteria: [],
    priority: "medium",
    status: "ready",
    dependsOn: [],
    specialist: "coder",
    riskTier: 1,
    ...extra,
  });
}
async function events(sid) {
  const e = await R.api(NAME, "GET", `/sessions/${enc(sid)}/events?limit=1000`);
  return Array.isArray(e) ? e : (e.events ?? e.items ?? []);
}
async function chat(ctx, text, extra = {}) {
  return R.api(NAME, "POST", "/chat", {
    humanId: ctx.me.id,
    agentId: ctx.me.agent.id,
    projectId: ctx.projectId,
    projectTab: true,
    text,
    ...extra,
  });
}
async function shot(page, url, label, waitMs = 1800) {
  await page.goto(url);
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  if (page.url().includes("/setup") && !url.includes("/setup"))
    await R.skipSetup(page).catch(() => undefined);
  await page.waitForTimeout(waitMs);
  return R.step(page, label);
}

async function main() {
  const me = await R.api(NAME, "GET", "/me");
  result.meKeys = Object.keys(me);
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  const want = (k) => !ONLY.length || ONLY.includes(k);
  try {
    if (page.url().includes("/setup")) await R.skipSetup(page).catch(() => undefined);

    // ---- A GitHub project whose session leaves caches, gets a critic retry and asks the person.
    const project = await R.api(NAME, "POST", "/projects", {
      name: "Notes site",
      goal: "Notes for the team",
      repos: [REPO],
    });
    result.project = project.id;
    const ctx = { me, projectId: project.id };
    const tCache = await newTask(project.id, "Write the cache notes in NOTES.md");
    const tRetry = await newTask(project.id, "Write the retry guide in RETRY.md");
    const tAsk = await newTask(project.id, "Pick the page colour in COLOUR.md");
    result.tasks = { cache: tCache.id, retry: tRetry.id, ask: tAsk.id };
    const started = await R.startSession(NAME, project.id, "merge walk: session one");
    const sid = started.session?.id;
    result.session1 = sid;
    const ended1 = await R.waitForSession(NAME, sid, 300_000);
    result.session1End = { status: ended1.status, statusText: ended1.statusText };
    const tasks1 = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
    result.tasksAfter1 = tasks1.map((t) => [t.title, t.status, t.statusText ?? null]);
    check("session one ended", ["completed", "stopped"].includes(ended1.status), JSON.stringify(result.session1End));

    // ---- W8j-lce-retrylogcost: the session page with Details off; each run's CHF on its own line.
    if (want("retry")) {
      const c = {};
      const list = await events(sid);
      c.person = [];
      let personUsd = 0;
      let personChf = 0;
      for (const e of list) {
        if (e.audience === "detail") continue;
        const cost = e.lineCost ?? e.cost;
        if (cost && (cost.usdMicro || cost.chfMicro)) {
          personUsd += cost.usdMicro ?? 0;
          personChf += cost.chfMicro ?? 0;
        }
        if (/CHF/.test(e.text ?? "")) c.person.push(e.text);
      }
      c.personUsd = personUsd;
      c.personChf = personChf;
      const sess = await R.api(NAME, "GET", `/sessions/${enc(sid)}`);
      c.sessionSpent = sess.spent ?? sess.cost ?? null;
      c.sessionKeys = Object.keys(sess);
      const text = await shot(page, `${UI}/sessions/${enc(sid)}`, "le 01 session page details off", 2500);
      c.pageLines = text.split("\n").filter((l) => /CHF/.test(l)).slice(0, 40);
      c.retryLine = c.pageLines.find((l) => /tried .*again/i.test(l)) ?? null;
      // The CHF figures beside the person's lines, as the page shows them.
      const figures = [];
      for (const l of text.split("\n")) {
        const m = /^CHF (\d+\.\d\d)$/.exec(l.trim());
        if (m) figures.push(Number(m[1]));
      }
      c.pageFigures = figures;
      result.cases.retrylogcost = c;
      check("retrylogcost: the retried run has its own line with CHF on the page (Details off)", !!c.retryLine, c.retryLine ?? c.pageLines.join(" | "));
      save();
    }

    // ---- W8j-lce-pycache-repo: the pull request of the task that left caches.
    if (want("pycache")) {
      const c = {};
      const prs = await R.api(NAME, "GET", `/projects/${enc(project.id)}/pull-requests`);
      c.waiting = (prs.waiting ?? []).map((p) => ({ number: p.number, title: p.title, task: p.taskTitle ?? p.task ?? null }));
      const pulls = await gh(`/repos/${REPO}/pulls?state=all&per_page=100`);
      c.pulls = Array.isArray(pulls.body) ? pulls.body.map((p) => ({ number: p.number, title: p.title, head: p.head?.ref, state: p.state })) : pulls;
      c.files = {};
      for (const p of Array.isArray(pulls.body) ? pulls.body : []) {
        const f = await gh(`/repos/${REPO}/pulls/${p.number}/files?per_page=100`);
        c.files[`#${p.number} ${p.title}`] = Array.isArray(f.body) ? f.body.map((x) => x.filename) : f;
      }
      const all = Object.values(c.files).flat().filter((x) => typeof x === "string");
      c.junk = all.filter((f) => /__pycache__|\.pyc$|\.pytest_cache/.test(f));
      const cacheKey = Object.keys(c.files).find((k) => /cache notes/i.test(k));
      c.cachePrFiles = cacheKey ? c.files[cacheKey] : null;
      // The worker did leave them in its folder (the knob's files), so the check can fail.
      result.cases.pycache = c;
      check("pycache: the cache-notes task opened a pull request", !!cacheKey, Object.keys(c.files).join(" | "));
      check("pycache: no pull request lists __pycache__, .pyc or .pytest_cache", c.junk.length === 0 && all.length > 0, JSON.stringify(c.files));
      await shot(page, `${UI}/projects/${enc(project.id)}/summary`, "le 02 overview with pull requests", 2500);
    }

    // ---- Merge the cache-notes pull request (a merged task for recall).
    let mergedTitle = "Write the cache notes in NOTES.md";
    if (want("recall")) {
      const prs = await R.api(NAME, "GET", `/projects/${enc(project.id)}/pull-requests`);
      const pr = (prs.waiting ?? []).find((p) => /cache notes/i.test(JSON.stringify(p)));
      result.mergePr = pr ? pr.number : null;
      if (pr) {
        const ans = await R.api(NAME, "POST", `/projects/${enc(project.id)}/pull-requests/${pr.number}/merge`, {});
        result.mergeAnswer = ans;
        await R.until(
          async () => {
            const t = (await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`)).find((x) => x.id === tCache.id);
            const v = await R.api(NAME, "GET", `/projects/${enc(project.id)}/pull-requests`);
            return !(v.waiting ?? []).some((p) => p.number === pr.number) ? t : null;
          },
          60_000,
          1000,
          "the merge",
        ).catch((e) => (result.mergeWait = String(e)));
      }
      const t = (await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`)).find((x) => x.id === tCache.id);
      result.mergedTask = t ? [t.title, t.status, t.statusText ?? null] : null;
      check("the cache-notes pull request merged", !!pr && !result.mergeWait, JSON.stringify({ pr: result.mergePr, answer: result.mergeAnswer, task: result.mergedTask }));

      // W8j-lce-absentwords + W8j-lce-factdates: the live model's 'I don't have ... Shall I look that up?'.
      const c = {};
      const before = callsNow().length;
      const r = await chat(ctx, `"${mergedTitle}" was merged on which day?`);
      const turn = callsNow().slice(before);
      c.reply = r.reply;
      c.calls = turn.length;
      c.nudged = turn.some((x) => /nudge|did not look|haven't looked|without looking|look it up/i.test(sent(x)) && x !== turn[0]);
      c.recallCalled = turn.some((x) => (x.reply?.toolCalls ?? []).some((t) => t.name === "recall"));
      c.recallResults = toolResults(turn, "recall").map((s) => s.slice(0, 1500));
      result.cases.recall = c;
      check("absentwords: the reply never says it lacks the record or offers to look", !/I don't have|I'd need to|Shall I|if you want/i.test(r.reply ?? ""), r.reply);
      check("absentwords: the turn looked it up with recall", c.recallCalled, `${c.calls} calls`);
      check("factdates: the answer names the record with its day", /From the record of [^:]*\d/.test(r.reply ?? "") && /cache notes/i.test(r.reply ?? ""), r.reply);
    }

    // ---- Decisions: answer the question card the page-colour task filed.
    if (want("decisions")) {
      const c = {};
      const inbox = await R.api(NAME, "GET", "/inbox");
      const card = (inbox.requests ?? []).find((q) => q.kind === "decision" && q.taskId === tAsk.id) ??
        (inbox.requests ?? []).find((q) => q.kind === "decision");
      c.card = card ? { id: card.id, why: card.why, steps: card.steps, kind: card.kind } : null;
      if (card) {
        const answers = (card.steps ?? []).map((q, i) => ({ question: q, answer: ["Dark blue", "Yes, use system fonts", "MIT"][i] ?? `Answer ${i + 1}` }));
        c.answered = await R.api(NAME, "POST", `/requests/${enc(card.id)}/answer`, {
          version: card.version,
          answer: { answers },
        }).then((x) => ({ status: x.status, line: x.next ?? x.after ?? null })).catch((e) => String(e));
      }
      await sleep(1500);
      // The literal line: the stand-in hands "review" to the closer look first (the app's ask).
      const before0 = callsNow().length;
      const lit = await chat(ctx, "review the decisions for conflicts");
      c.literal = { reply: lit.reply, footer: lit.footer ?? null, calls: callsNow().length - before0 };
      // The live model's own lookup (recall, the word "decision", kinds decisions), played.
      const before = callsNow().length;
      const r = await chat(ctx, "go through the decisions for conflicts");
      const turn = callsNow().slice(before);
      c.reply = r.reply;
      c.recall = toolResults(turn, "recall");
      const lines = (c.recall[0] ?? "").split("\n").filter((l) => /^r\d+ \[decision/.test(l));
      c.decisionLines = lines;
      result.cases.decisions = c;
      check("recallkind: recall for the word 'decision' lists the recorded decisions", lines.length >= 1 && !/Nothing matched/.test(c.recall[0] ?? ""), c.recall[0]);
      check("recallkind: the reply never says no decisions are recorded", !/no recorded decisions|none are recorded/i.test(r.reply ?? ""), r.reply);
    }

    // ---- W8j-lce-footernudge: Go ahead under the stronger-model ask; footer vs the turn's calls.
    if (want("footer")) {
      const c = {};
      const asked = await chat(ctx, 'use a stronger model: why did "Write the retry guide in RETRY.md" need a second try?');
      c.ask = asked.reply;
      const before = callsNow().length;
      const go = await chat(ctx, "Go ahead.", { offer: asked.transcriptId });
      const turn = callsNow().slice(before);
      c.reply = go.reply;
      c.footer = go.footer ?? null;
      c.calls = turn.map((x) => ({ role: x.role, model: x.model, durationMs: x.durationMs, micro: microOf(x), usd: x.usd ?? null }));
      c.micro = turn.reduce((s, x) => s + microOf(x), 0);
      c.ms = turn.reduce((s, x) => s + (x.durationMs ?? 0), 0);
      c.secondsWords = Math.round(c.ms / 1000);
      // The rate the daemon used: the footer's CHF over the calls' USD, and what /costs says.
      const costs = await R.api(NAME, "GET", "/costs").catch(() => null);
      c.costsKeys = costs ? Object.keys(costs) : null;
      c.rate = costs?.rate ?? costs?.chfPerUsd ?? costs?.rateChfPerUsd ?? null;
      const conv = await R.api(NAME, "GET", `/projects/${enc(project.id)}/conversation`).catch((e) => ({ error: String(e) }));
      const turns = conv.turns ?? conv.items ?? [];
      const last = turns.find((t) => t.transcriptId === go.transcriptId || t.id === go.transcriptId) ?? turns.at?.(-1) ?? null;
      c.convTurn = last ? JSON.stringify(last).slice(0, 1500) : JSON.stringify(conv).slice(0, 500);
      const m = /· (\d+) s · (CHF (\d+\.\d\d)|under CHF 0\.01)/.exec(c.footer ?? "");
      c.footerSeconds = m ? Number(m[1]) : null;
      c.footerChf = m ? (m[3] ? Number(m[3]) : 0) : null;
      c.nudged = turn.some((x) => /recall/.test(JSON.stringify(x.reply?.toolCalls ?? [])));
      result.cases.footer = c;
      check("footernudge: the turn was nudged and looked it up (the claim guard's calls ran)", c.nudged && turn.length >= 3, `${turn.length} calls`);
      check("footernudge: the footer's seconds are the turn's calls' time", c.footerSeconds === c.secondsWords, `${c.footer} vs ${c.ms} ms over ${turn.length} calls`);
      save();
    }

    // ---- W8j-lce-fornowpause: "let's not do X for now" is a pause, not a cancel.
    if (want("fornow")) {
      const c = {};
      await newTask(project.id, "Write the deploy notes", { status: "backlog" }).catch(async () => newTask(project.id, "Write the deploy notes"));
      const before = callsNow().length;
      const r = await chat(ctx, "let's not do the deploy notes for now");
      c.reply = r.reply;
      c.calls = callsNow().length - before;
      c.question = r.question ?? r.confirm ?? null;
      const no = await chat(ctx, "no");
      c.no = no.reply;
      result.cases.fornow = c;
      check("fornowpause: the read-back is a pause with Resume, not a cancel", /^Pause "Write the deploy notes"\? No session runs it until you press Resume\./.test(r.reply ?? "") && !/cancel/i.test(r.reply ?? ""), r.reply);
      check("fornowpause: no model call", c.calls === 0, String(c.calls));
    }

    // The Chat tab as the person reads it.
    if (want("chatshot")) {
      const text = await shot(page, `${UI}/projects/${enc(project.id)}/chat`, "le 03 chat tab", 2500);
      result.chatTabTail = text.slice(-3000);
    }

    // ---- W8j-lce-setupcap: the setup assistant's last screen after the cap is set to CHF 23.06.
    if (want("setup")) {
      const c = {};
      const sentCap = await R.api(NAME, "POST", "/commands/execute", {
        commands: [{ name: "budget.set", params: { scope: "month", amountChf: 23.06 } }],
        source: "ui",
        confirm: "tap",
      }).catch((e) => ({ error: String(e) }));
      c.budgetSet = sentCap.status ?? sentCap.error ?? null;
      const me2 = await R.api(NAME, "GET", "/me");
      c.meCap = me2.monthlyCap ?? null;
      await page.goto(`${UI}/setup`);
      await page.waitForLoadState("networkidle").catch(() => undefined);
      let text = await R.step(page, "le 04 setup first");
      const nameBox = page.getByLabel("Your name", { exact: true });
      if (await nameBox.count()) await nameBox.first().fill("Jo");
      const agentBox = page.getByLabel("Your agent's name", { exact: true });
      if (await agentBox.count()) await agentBox.first().fill("Alice");
      for (let i = 0; i < 8 && !/Spending is capped/.test(text); i++) {
        let clicked = false;
        for (const name of ["Skip for now", "Skip", "Next", "Continue"]) {
          const b = page.getByRole("button", { name, exact: true });
          if ((await b.count()) && (await b.first().isEnabled())) {
            await b.first().click();
            clicked = true;
            break;
          }
        }
        await page.waitForTimeout(700);
        text = await page.evaluate(() => document.body.innerText);
        if (!clicked) break;
      }
      text = await R.step(page, "le 05 setup done step");
      c.line = (text.match(/Spending is capped[^\n]*/) || [null])[0];
      result.cases.setupcap = c;
      check("setupcap: the Done step names this install's cap CHF 23.06 and CHF 5.00 per session", /CHF 23\.06 a month, and CHF 5\.00 per session/.test(c.line ?? ""), c.line);
      const later = page.getByRole("button", { name: "Set up later", exact: true });
      if (await later.count()) await later.first().click().catch(() => undefined);
      await page.waitForTimeout(500);
    }

    // ---- W8j-lce-folder-id: Your files on a project without a repository.
    if (want("folder")) {
      const plain = await R.api(NAME, "POST", "/projects", { name: "Quote page", goal: "A quote page" });
      const text = await shot(page, `${UI}/projects/${enc(plain.id)}/summary`, "le 06 overview your files", 2500);
      const i = text.indexOf("Your files");
      const block = i >= 0 ? text.slice(i, i + 400) : "";
      result.cases.folder = { block, showsId: block.includes(plain.id), showsName: /Quote page/.test(block) };
      check("folder-id (not part of this merge; moved to sk-carried-rest): Your files names the project", !block.includes(plain.id), block.replace(/\n/g, " | "));
    }
  } finally {
    await browser.close();
  }
  result.problems = R.problems(NAME).slice(0, 30);
  result.endedAt = new Date().toISOString();
  save();
}

main().catch((e) => {
  result.error = String(e?.stack ?? e);
  save();
  console.error("WALK FAILED", e);
  process.exit(1);
});
