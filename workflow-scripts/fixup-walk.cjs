// Fix-up walk of w8f-feed-nc on two benches (stand-in model and stand-in GitHub).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_639b5613-dc5-3/scripts/bench/recorder.cjs");
const { openTwo, step, api, until, skipSetup, startSession, waitForSession, modelCalls } = R;

const A = "fixup-w8f-feed-nc";
const B = "fixup-w8f-feed-nc-bob";
const ada = R.bench(A);
const bob = R.bench(B);
const out = (s) => console.log(`[walk] ${s}`);
const results = { notes: [] };
const save = () =>
  fs.writeFileSync(path.join("/tmp/frbench", A, "steps", "fixup-walk.json"), JSON.stringify(results, null, 2));

async function shot(side, b, label, route) {
  if (route) await side.page.goto(`${b.uiUrl}${route}`, { waitUntil: "domcontentloaded" });
  await side.page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
  await skipSetup(side.page).catch(() => undefined);
  const text = await step(side.page, label, { settleMs: 4000, waitMs: 1500 });
  return text;
}

async function main() {
  const two = await openTwo(A, B);
  try {
    await api(A, "POST", "/setup/profile", { name: "Ada" });
    await api(B, "POST", "/setup/profile", { name: "Bob" });
    const made = await api(A, "POST", "/projects", {
      name: "Team site",
      goal: "A small site for the team",
      repos: ["team/shared"],
      switch: true,
    });
    const pid = made.id;
    results.projectId = pid;
    const joined = await api(B, "POST", "/projects", {
      name: "Team site",
      goal: "A small site for the team",
      repos: ["team/shared"],
      switch: true,
      together: { project: pid },
    });
    out(`project ${pid}, bob joined: ${joined.id === pid}`);

    // W8e-left-6: Bob does "Write the about page in about.md"; his pull request waits for Merge.
    const T6 = "Write the about page in about.md";
    await api(B, "POST", `/projects/${pid}/tasks`, {
      title: T6,
      outcome: `${T6} is done`,
      riskTier: 1,
      specialist: "coder",
    });
    const bs = await startSession(B, pid);
    await waitForSession(B, bs.session?.id ?? bs.id);
    out("bob's first session ended");
    // Ada has the same task.
    await api(A, "POST", `/projects/${pid}/tasks`, {
      title: T6,
      outcome: `${T6} is done`,
      riskTier: 1,
      specialist: "coder",
    });
    await shot(two.a, ada, "01-ada-overview-before-read", `/projects/${pid}`);
    const sameLine = await until(
      async () => {
        const s = await api(A, "GET", `/projects/${pid}/summary`);
        const n = (s.next ?? []).find((l) => l.includes("which does the same work"));
        return n ?? null;
      },
      200_000,
      3000,
      "Ada's Next to name bob's pull request",
    ).catch((e) => `NOT SEEN: ${e.message}`);
    results.sameWorkNext = sameLine;
    out(`Ada's Next: ${sameLine}`);
    const card = await api(A, "GET", `/projects/${pid}`);
    results.sameWorkStatus = card.statusLine?.text;
    out(`Ada's status line: ${card.statusLine?.text}`);
    await shot(two.a, ada, "02-ada-overview-same-work", `/projects/${pid}`);
    await shot(two.a, ada, "03-ada-tasks-same-work", `/projects/${pid}/tasks`);
    await shot(two.a, ada, "04-ada-inbox-same-work", "/inbox");
    // Ada presses Start (the route the Start button calls).
    const adaCallsBefore = modelCalls(A).filter((r) => (r.role ?? "") === "specialist").length;
    const as = await startSession(A, pid).catch((e) => ({ error: e.message }));
    results.adaStart = as.error ?? as.session?.status ?? as.status ?? "started";
    out(`Ada start: ${JSON.stringify(as).slice(0, 300)}`);
    const asid = as.session?.id ?? as.id;
    if (asid) {
      await waitForSession(A, asid);
      const ev = await api(A, "GET", `/sessions/${asid}/events`).catch(() => []);
      results.adaSessionLines = (Array.isArray(ev) ? ev : ev.events ?? [])
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      await shot(two.a, ada, "05-ada-session-same-work", `/sessions/${asid}`);
    }
    results.adaSpecialistCallsAfter = modelCalls(A).length;
    const prs = await fetch(`${JSON.parse(fs.readFileSync(path.join("/tmp/frbench", A, "githost.json"), "utf8")).url}/repos/team/shared/pulls?state=all`, {
      headers: { authorization: `Bearer ${JSON.parse(fs.readFileSync(path.join("/tmp/frbench", A, "githost.json"), "utf8")).users.ada.token}` },
    }).then((r) => r.json());
    results.prsAfterSix = prs.map((p) => `${p.number} ${p.user?.login} ${p.title} ${p.state}`);
    out(`PRs: ${results.prsAfterSix.join(" | ")}`);
    await shot(two.a, ada, "06-ada-overview-after-start", `/projects/${pid}`);
    const sum6 = await api(A, "GET", `/projects/${pid}/summary`);
    results.adaLastResult = sum6.lastSession?.summary ?? null;
    const me6 = await api(A, "GET", "/me").catch(() => null);
    const inbox6 = me6 ? await api(A, "GET", `/inbox?humanId=${me6.id}`).catch(() => null) : null;
    results.adaUpdates = (inbox6?.messages ?? []).map((m) => m.body);
    await shot(two.a, ada, "06b-ada-inbox-after-start", "/inbox");
    save();

    // Blocking 2: a task that only shares about.md with bob's waiting pull request, sent back
    // once by Ada's critic (FORERUNNER_BENCH_CRITIC_REJECT on her bench), runs its rework.
    const SHARE = "Add the team list to about.md";
    await api(A, "POST", `/projects/${pid}/tasks`, {
      title: SHARE,
      outcome: `${SHARE} is done`,
      riskTier: 1,
      specialist: "coder",
      priority: "high",
    });
    const as3 = await startSession(A, pid).catch((e) => ({ error: e.message }));
    const as3id = as3.session?.id ?? as3.id;
    if (as3id) {
      await waitForSession(A, as3id);
      const ev = await api(A, "GET", `/sessions/${as3id}/events`).catch(() => []);
      results.shareSessionLines = (Array.isArray(ev) ? ev : ev.events ?? [])
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      await shot(two.a, ada, "06c-ada-session-shares-only", `/sessions/${as3id}`);
    }
    const tShare = (await api(A, "GET", `/projects/${pid}/tasks`)).find((t) => t.title === SHARE);
    results.shareTask = tShare ? `${tShare.status} (${tShare.display?.label ?? ""})` : null;
    save();

    // W8e-left-43: Ada's pull request adds index.html; Bob's script.js task needs it.
    const ADA43 = "Build the page in index.html";
    await api(A, "POST", `/projects/${pid}/tasks`, {
      title: ADA43,
      outcome: `${ADA43} is done`,
      riskTier: 1,
      specialist: "coder",
      priority: "high",
    });
    const as2 = await startSession(A, pid).catch((e) => ({ error: e.message }));
    out(`Ada start 2: ${JSON.stringify(as2).slice(0, 200)}`);
    if (as2.session?.id ?? as2.id) await waitForSession(A, as2.session?.id ?? as2.id);
    const T43 = "Show a random quote on every load in script.js";
    const t43 = await api(B, "POST", `/projects/${pid}/tasks`, {
      title: T43,
      outcome: "index.html loads script.js, which shows a random quote on every load",
      riskTier: 1,
      specialist: "coder",
    });
    results.t43 = t43.task?.id ?? t43.id;
    // Bob's feed reads Ada's comment (his Overview open polls it).
    await shot(two.b, bob, "07-bob-overview-before", `/projects/${pid}`);
    await until(
      async () => {
        const g = await api(B, "GET", `/projects/${pid}/github`).catch(() => null);
        return JSON.stringify(g ?? {}).includes("index.html") ? true : null;
      },
      200_000,
      3000,
      "Bob's read of Ada's waiting line on index.html",
    ).catch((e) => results.notes.push(e.message));
    const bs2 = await startSession(B, pid).catch((e) => ({ error: e.message }));
    out(`Bob start 2: ${JSON.stringify(bs2).slice(0, 200)}`);
    const bsid = bs2.session?.id ?? bs2.id;
    if (bsid) {
      await waitForSession(B, bsid);
      const ev = await api(B, "GET", `/sessions/${bsid}/events`).catch(() => []);
      results.bobSessionLines = (Array.isArray(ev) ? ev : ev.events ?? [])
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      await shot(two.b, bob, "08-bob-session-43", `/sessions/${bsid}`);
    }
    const s43 = await api(B, "GET", `/projects/${pid}/summary`);
    results.waitsNext = s43.next;
    const c43 = await api(B, "GET", `/projects/${pid}`);
    results.waitsStatus = c43.statusLine?.text;
    const tasks = await api(B, "GET", `/projects/${pid}/tasks`);
    results.bobTasks = tasks.map((t) => `${t.title}=${t.status} (${t.display?.label ?? ""})`);
    const d = await api(B, "GET", `/tasks/${results.t43}`).catch(() => null);
    results.t43Drawer = d ? { status: d.status, reason: d.reason, attempt: d.attempt } : null;
    await shot(two.b, bob, "09-bob-overview-43", `/projects/${pid}`);
    await shot(two.b, bob, "10-bob-tasks-43", `/projects/${pid}/tasks`);
    await shot(two.b, bob, "11-bob-inbox-43", "/inbox");
    const s43b = await api(B, "GET", `/projects/${pid}/summary`);
    results.bobLastResult = s43b.lastSession?.summary ?? null;
    const meB = await api(B, "GET", "/me").catch(() => null);
    const inboxB = meB ? await api(B, "GET", `/inbox?humanId=${meB.id}`).catch(() => null) : null;
    results.bobUpdates = (inboxB?.messages ?? []).map((m) => m.body);
    save();
    out(JSON.stringify(results, null, 1));
  } finally {
    await two.close();
    save();
  }
}

main().catch((e) => {
  console.error(e);
  results.error = String(e?.stack ?? e);
  save();
  process.exit(1);
});
