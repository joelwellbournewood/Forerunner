// Review walk C (w8i-redo-tests, W8i-tc-takeouttests case 1): a task whose change reached main
// through another task's pull request; Take this work out pressed on its Inbox card; the card,
// the Tasks row and the Overview after a daemon restart; Merge on the Overview.
// Phases: "press" (up to the press), "after" (after the caller restarted the daemon).
"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-19/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const NAME = "review-w8i-redo-tests";
const PHASE = process.argv[2];
const enc = encodeURIComponent;
const out = (s) => console.log(`[walk-c ${PHASE}] ${s}`);
const STATE = "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/walk-c.json";
const GH = JSON.parse(fs.readFileSync(`/tmp/frbench/${NAME}/githost.json`, "utf8"));
const gh = async (method, route, body) => {
  const r = await fetch(`${GH.url}${route}`, {
    method,
    headers: { Authorization: `token ${GH.token}`, "Content-Type": "application/json", Accept: "application/vnd.github+json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const gitDir = `/tmp/frbench/${NAME}/githost/bench/seeded.git`;
const mainFiles = () =>
  execFileSync("git", ["--git-dir", fs.existsSync(gitDir) ? gitDir : gitDir.replace(/\.git$/, ""), "ls-tree", "-r", "--name-only", "main"], {
    encoding: "utf8",
  })
    .trim()
    .split("\n");

(async () => {
  const { browser, page } = await R.openApp(NAME);
  const b = R.bench(NAME);
  const open = async (route) => {
    await page.goto(`${b.uiUrl}${route}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
    await page.waitForTimeout(1500);
  };
  try {
    if (PHASE === "press") {
      const project = await R.api(NAME, "POST", "/projects", {
        name: "Club pages",
        goal: "The club's pages",
        repos: ["bench/seeded"],
      });
      const a = await R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
        title: "Write kite/club.txt with one line",
        outcome: "kite/club.txt holds one line",
        specialist: "coder",
        riskTier: 1,
      });
      const aId = a.task?.id ?? a.id;
      const bb = await R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
        title: "Write kite/club-day.txt after the club file",
        outcome: "kite/club-day.txt names the club day",
        specialist: "coder",
        riskTier: 1,
        dependsOn: [aId],
      });
      const bId = bb.task?.id ?? bb.id;
      const s = await R.startSession(NAME, project.id, "both tasks");
      await R.waitForSession(NAME, s.session?.id, 240_000);
      const tasks = await R.api(NAME, "GET", `/projects/${enc(project.id)}/tasks`);
      const prOf = (id) => Number(/\/pull\/(\d+)/.exec(tasks.find((t) => t.id === id)?.prUrl ?? tasks.find((t) => t.id === id)?.pr_url ?? "")?.[1]);
      out(`tasks: ${JSON.stringify(tasks.map((t) => [t.title, t.status, t.prUrl ?? t.pr_url ?? null]))}`);
      const prA = prOf(aId);
      const prB = prOf(bId);
      out(`prA ${prA} prB ${prB}`);
      const closed = await gh("PATCH", `/repos/bench/seeded/pulls/${prA}`, { state: "closed" });
      const merged = await gh("PUT", `/repos/bench/seeded/pulls/${prB}/merge`, {});
      out(`close A ${closed.status}, merge B ${merged.status} ${JSON.stringify(merged.body?.merged)}`);
      out(`main has: ${JSON.stringify(mainFiles().filter((f) => f.startsWith("kite/")))}`);
      // Wait for the watcher's poll to file the card.
      const me = await R.api(NAME, "GET", "/me");
      const card = await R.until(
        async () => {
          const inbox = await R.api(NAME, "GET", `/inbox?humanId=${enc(me.human?.id ?? me.id)}`).catch(() => R.api(NAME, "GET", "/inbox"));
          return (inbox.requests ?? []).find((r) => r.taskId === aId && r.status === "open") ?? null;
        },
        90_000,
        1000,
        "the card for A",
      );
      out(`card: ${JSON.stringify({ title: card.title, body: card.body, choices: card.choices?.map((c) => [c.label, c.explain, c.confirm ?? null]) })}`);
      fs.writeFileSync(STATE, JSON.stringify({ projectId: project.id, aId, bId, prA, prB, cardId: card.id }));
      await open("/inbox");
      await R.step(page, "C1 Inbox with the take-out card");
      const cardEl = page.locator(`#card-${card.id}`);
      await cardEl.getByRole("button", { name: "Take this work out" }).click();
      await page.waitForTimeout(800);
      // Asked once when it is the destructive choice.
      const confirm = cardEl.getByRole("button", { name: /Take this work out|Yes/ });
      const n = await confirm.count();
      out(`buttons after the first press: ${n}`);
      await R.step(page, "C2 after pressing Take this work out");
      if (n > 0 && (await cardEl.getByTestId("option").count()) === 0) {
        await confirm.last().click();
        await page.waitForTimeout(2000);
      }
      const done = await R.step(page, "C3 the card's Done line");
      out(`done text: ${(done ?? "").split("\n").filter((l) => /Opened #|Done|take/i.test(l)).join(" | ")}`);
      const outs = (await gh("GET", "/repos/bench/seeded/pulls?state=open")).body.filter((p) => p.title.startsWith("Take out:"));
      out(`open take-outs: ${JSON.stringify(outs.map((p) => [p.number, p.title]))}`);
      await open(`/projects/${enc(project.id)}/tasks`);
      await R.step(page, "C4 Tasks tab after the take-out");
      await open(`/projects/${enc(project.id)}`);
      await R.step(page, "C5 Overview after the take-out");
    } else if (PHASE === "after") {
      const st = JSON.parse(fs.readFileSync(STATE, "utf8"));
      await page.waitForTimeout(8000); // a poll and the start's sync
      const outs = (await gh("GET", "/repos/bench/seeded/pulls?state=open")).body.filter((p) => p.title.startsWith("Take out:"));
      out(`open take-outs after restart: ${JSON.stringify(outs.map((p) => [p.number, p.title]))}`);
      await open("/inbox");
      const inboxText = await R.step(page, "C6 Inbox after restart");
      await open(`/projects/${enc(st.projectId)}/tasks`);
      const tasksText = await R.step(page, "C7 Tasks tab after restart");
      out(`row: ${(tasksText ?? "").split("\n").filter((l) => /Taken out/.test(l)).join(" | ")}`);
      await open(`/projects/${enc(st.projectId)}`);
      const ov = await R.step(page, "C8 Overview after restart");
      out(`overview lines: ${(ov ?? "").split("\n").filter((l) => /Take out|take out|Taken out/i.test(l)).join(" | ")}`);
      // Merge on the Overview, on the take-out's row.
      const n = outs[0]?.number;
      const row = page.locator("li, tr, div").filter({ hasText: `Take out: Write kite/club.txt with one line` }).filter({ has: page.getByRole("button", { name: "Merge" }) }).last();
      await row.getByRole("button", { name: "Merge" }).click();
      await page.waitForTimeout(1500);
      const dlg = page.getByRole("dialog");
      if (await dlg.isVisible().catch(() => false)) {
        await R.step(page, "C9 Merge asks");
        await dlg.getByRole("button", { name: /Merge/ }).last().click();
      }
      await R.until(
        async () => (!mainFiles().includes("kite/club.txt") ? true : null),
        60_000,
        1000,
        `#${n} merged`,
      );
      await page.waitForTimeout(3000);
      const after = mainFiles().filter((f) => f.startsWith("kite/"));
      out(`main kite files after Merge: ${JSON.stringify(after)}`);
      await open(`/projects/${enc(st.projectId)}/tasks`);
      const t2 = await R.step(page, "C10 Tasks tab after the take-out's Merge");
      out(`row: ${(t2 ?? "").split("\n").filter((l) => /Taken out/.test(l)).join(" | ")}`);
    }
  } catch (e) {
    out(`error: ${e?.stack ?? e}`);
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
