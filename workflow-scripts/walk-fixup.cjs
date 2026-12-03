// Fixup walk for w8i-words-nc: (1) take-out after a crash left its pull request open,
// (2) the chat's refused yes on the Inbox card, (3) the default cap after a rate change
// (run with arg "cap" after restart-daemon clears FORERUNNER_CHF_PER_USD).
const path = require("node:path");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const repoRoot = process.argv[2];
const phase = process.argv[3];
const R = require(path.join(repoRoot, "scripts/bench/recorder.cjs"));
const NAME = "fixup-w8i-words-nc";
const out = (k, v) => {
  const file = path.join("/tmp/frbench", NAME, "steps", "walk-fixup.json");
  const all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  all[k] = v;
  fs.writeFileSync(file, JSON.stringify(all, null, 2));
  console.log(k, JSON.stringify(v));
};

async function main() {
  const gh = JSON.parse(fs.readFileSync(path.join("/tmp/frbench", NAME, "githost.json"), "utf8"));
  const ghApi = async (method, route, body) => {
    const r = await fetch(`${gh.url}${route}`, {
      method,
      headers: {
        authorization: `token ${gh.token}`,
        "content-type": "application/json",
        accept: "application/vnd.github+json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : null };
  };
  if (phase === "cap") {
    for (const width of [1280, 375]) {
      const o = await R.openApp(NAME, { viewport: { width, height: 900 } }); const page = o.page; const close = async () => { await o.context.close(); if (o.browser) await o.browser.close(); };
      try {
        await R.skipSetup(page);
        await page.goto(`${R.bench(NAME).uiUrl}/settings`);
        await page.waitForTimeout(1500);
        const text = await page.evaluate(() => document.body.innerText);
        const m = /Monthly[^\n]*\n?[^\n]*CHF [\d.,]+/i.exec(text);
        out(`cap-settings-${width}`, m ? m[0] : text.slice(0, 600));
        await R.step(page, `cap settings after rate change ${width}`);
      } finally {
        await close();
      }
    }
    const me = await R.api(NAME, "GET", "/me");
    out("cap-me", me.monthlyCap);
    const projects = await R.api(NAME, "GET", "/projects");
    const p = projects[0];
    if (p) {
      const check = await R.api(NAME, "GET", `/projects/${p.id}/start-check`);
      out("cap-start-check-monthLeft", check.monthLeft);
      const o = await R.openApp(NAME, { viewport: { width: 1280, height: 900 } }); const page = o.page; const close = async () => { await o.context.close(); if (o.browser) await o.browser.close(); };
      try {
        await page.goto(`${R.bench(NAME).uiUrl}/projects/${p.id}`);
        await page.waitForTimeout(1500);
        const start = page.getByRole("button", { name: /Start session/ }).first();
        if (await start.count()) {
          await start.click();
          await page.waitForTimeout(1500);
          const dialog = await page.evaluate(() => document.body.innerText);
          out("cap-start-dialog", (/Left this month[^\n]*\n?[^\n]*/.exec(dialog) || [""])[0]);
          await R.step(page, "cap start dialog after rate change");
        }
      } finally {
        await close();
      }
    }
    return;
  }

  // (1) Take this work out after a crash left its pull request open on GitHub.
  const project = await R.api(NAME, "POST", "/projects", {
    name: "Shelf",
    goal: "A shelf page",
    repos: ["bench/seeded"],
  });
  const task = await R.api(NAME, "POST", `/projects/${project.id}/tasks`, {
    title: "Write the shelf page in shelf.md",
    outcome: "shelf.md lists the shelf",
    riskTier: 1,
    specialist: "coder",
  });
  const taskId = task.task?.id ?? task.id;
  out("project", { id: project.id, taskId });
  const started = await R.startSession(NAME, project.id);
  await R.waitForSession(NAME, started.session.id, 180_000);
  let row = (await R.api(NAME, "GET", `/projects/${project.id}/tasks`)).find((t) => t.id === taskId);
  out("after-session", { status: row.status, label: row.display?.label, prUrl: row.prUrl });
  const prNumber = Number(/\/pull\/(\d+)/.exec(row.prUrl || "")?.[1]);
  const o = await R.openApp(NAME, { viewport: { width: 1280, height: 900 } }); const page = o.page; const close = async () => { await o.context.close(); if (o.browser) await o.browser.close(); };
  try {
    await R.skipSetup(page);
    // Merge on the Overview, as the person does.
    await page.goto(`${R.bench(NAME).uiUrl}/projects/${project.id}`);
    await page.waitForTimeout(1500);
    const merge = page.getByRole("button", { name: /^Merge$/ }).first();
    out("merge-button", await merge.count());
    await merge.click();
    await R.until(
      async () => {
        const r = (await R.api(NAME, "GET", `/projects/${project.id}/tasks`)).find((t) => t.id === taskId);
        return r.display?.label === "Merged" ? r : null;
      },
      60_000,
      1000,
      "the task to read Merged",
    );
    await R.step(page, "take-out merged task row", { waitMs: 500 });
    // What a crash left: the take-out branch and its pull request open on GitHub, no record.
    const branch = `${(await R.api(NAME, "GET", `/tasks/${taskId}`)).task?.branch ?? row.branch}-take-out`;
    const work = fs.mkdtempSync("/tmp/frbench/fixup-w8i-words-nc/crash-");
    const auth = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${gh.token}`).toString("base64")}`;
    execFileSync("git", ["-c", `http.extraheader=${auth}`, "clone", "-q", `${gh.url}/bench/seeded.git`, work]);
    execFileSync("git", ["-C", work, "checkout", "-q", "-b", branch]);
    fs.writeFileSync(path.join(work, "left-by-the-crash.txt"), "the first try's commit\n");
    execFileSync("git", ["-C", work, "add", "."]);
    execFileSync("git", ["-C", work, "-c", "user.name=Bench", "-c", "user.email=bench@example.test", "commit", "-q", "-m", "first try"]);
    execFileSync("git", ["-C", work, "-c", `http.extraheader=${auth}`, "push", "-q", "origin", `HEAD:refs/heads/${branch}`]);
    fs.rmSync(work, { recursive: true, force: true });
    const crashed = await ghApi("POST", "/repos/bench/seeded/pulls", {
      title: "Take out: Write the shelf page in shelf.md",
      body: "Opened by the first try before the crash.",
      head: branch,
      base: "main",
    });
    out("crash-left-pr", { status: crashed.status, number: crashed.body?.number, branch });
    const logFile = path.join("/tmp/frbench", NAME, "githost-requests.jsonl");
    const before = fs.readFileSync(logFile, "utf8").split("\n").filter(Boolean).length;
    // The person presses Take this work out on the row.
    await page.goto(`${R.bench(NAME).uiUrl}/projects/${project.id}/tasks`);
    await page.waitForTimeout(1500);
    const take = page.getByRole("button", { name: /Take this work out/ }).first();
    out("take-out-button", await take.count());
    await take.click();
    await page.waitForTimeout(500);
    const confirm = page.getByRole("button", { name: /Take this work out|Take it out/ });
    if ((await confirm.count()) > 1) await confirm.last().click();
    await R.until(
      async () => {
        const r = (await R.api(NAME, "GET", `/projects/${project.id}/tasks`)).find((t) => t.id === taskId);
        return /Taken out/.test(r.display?.label || "") ? r : null;
      },
      60_000,
      1000,
      "the row to read Taken out",
    );
    row = (await R.api(NAME, "GET", `/projects/${project.id}/tasks`)).find((t) => t.id === taskId);
    out("after-take-out", { label: row.display?.label, takeOut: row.display?.takeOut });
    await R.step(page, "take-out row after the crash state", { waitMs: 500 });
    const lines = fs.readFileSync(logFile, "utf8").split("\n").filter(Boolean).slice(before).map((l) => JSON.parse(l));
    out("requests-after-press", lines.filter((l) => l.method !== "GET" || /pulls/.test(l.path)).map((l) => `${l.method} ${l.path}?${l.query || ""} ${l.status}`));
    const pulls = await ghApi("GET", "/repos/bench/seeded/pulls?state=all&per_page=100");
    out(
      "take-out-pulls",
      pulls.body.filter((p) => p.head.ref === branch).map((p) => ({ number: p.number, state: p.state })),
    );
    out("task-pr", prNumber);

    // (2) Chat's yes refused: the answered card's line in the Inbox.
    const first = await R.api(NAME, "POST", "/commands/execute", {
      commands: [{ name: "settings.set", params: { key: "merge_mode", value: "after_review", project: project.id } }],
      wordsUsed: "merge Shelf's accepted work by itself after the review",
      source: "text",
      projectId: project.id,
    });
    const second = await R.api(NAME, "POST", "/commands/execute", {
      commands: [{ name: "settings.set", params: { key: "merge_mode", value: "after_review", project: project.id } }],
      wordsUsed: "merge Shelf's accepted work by itself after the review",
      source: "text",
      projectId: project.id,
    });
    out("cards", { first: first.status, second: second.status });
    const yes1 = await R.api(NAME, "POST", `/commands/${first.pendingId}/confirm`, { answer: "yes" });
    const yes2 = await R.api(NAME, "POST", `/commands/${second.pendingId}/confirm`, { answer: "yes" });
    out("confirms", { first: yes1.status, second: yes2.status, reason: yes2.reason });
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${R.bench(NAME).uiUrl}/inbox`);
      await page.waitForTimeout(1500);
      const text = await page.evaluate(() => document.body.innerText);
      out(`inbox-${width}`, text.split("\n").filter((l) => /applied|Who merges|Done:/.test(l)));
      await R.step(page, `inbox chat yes refused ${width}`);
    }
  } finally {
    await close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
