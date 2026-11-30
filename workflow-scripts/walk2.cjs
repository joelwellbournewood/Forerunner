// Review walk 2 for w8f-start-money: Settings row, held work in the Start dialog, dependency line.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_639b5613-dc5-5/scripts/bench/recorder.cjs");
const fs = require("node:fs");
const path = require("node:path");
const N = "review-w8f-start-money";
const out = {};
const log = (k, v) => {
  out[k] = v;
  console.log(`== ${k}:`, typeof v === "string" ? v : JSON.stringify(v, null, 1));
};
const ui = () => R.bench(N).uiUrl;

(async () => {
  const { browser, page } = await R.openApp(N);
  try {
    // Let the running session (from walk 1) end first.
    await R.until(async () => (await R.api(N, "GET", "/running")).length === 0, 240_000, 2000, "no session running").catch(
      (e) => log("still running", String(e)),
    );
    const mkProject = async (name, titles) => {
      const p = await R.api(N, "POST", "/projects", { name, goal: "Team pages" });
      const ids = [];
      for (const [title, file] of titles) {
        const t = await R.api(N, "POST", `/projects/${p.id}/tasks`, {
          title,
          outcome: `${file} is written`,
          acceptanceCriteria: [`${file} exists`],
          riskTier: 0,
          priority: "medium",
          status: "ready",
          budgetUsdMicro: 0,
        });
        ids.push(t.id);
      }
      return { p, ids };
    };
    const writeBoard = (projectId, title) => {
      const now = Date.now();
      const at = (m) => new Date(now - m * 60_000).toISOString();
      const file = path.join(R.bench(N).projectsRoot, projectId, "status-issue.json");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        JSON.stringify({
          lastRead: {
            at: at(1),
            issue: 1,
            writers: [],
            announced: [
              {
                login: "ada",
                kind: "working",
                title,
                files: ["about.md"],
                seenAt: at(2),
                until: at(-30),
                flagged: false,
              },
            ],
            merged: [],
          },
        }),
      );
    };

    // W8e-left-94: one held and one free ready task.
    const about = "Write the about page in about.md";
    const contact = "Write the contact page in contact.md";
    const both = await mkProject("Team pages", [
      [about, "about.md"],
      [contact, "contact.md"],
    ]);
    writeBoard(both.p.id, about);
    const mixed = await R.api(N, "GET", `/projects/${both.p.id}/start-check?budgetUsdMicro=1000000`);
    log("mixed check", {
      ready: mixed.ready,
      runnable: mixed.runnable.map((t) => [t.title, t.estimate?.chfMicro]),
      blocked: mixed.blocked,
    });
    await page.goto(`${ui()}/projects/${both.p.id}`);
    await page.waitForTimeout(2000);
    const overviewMixed = await R.step(page, "held-mixed-overview");
    log("mixed overview header/next", overviewMixed.split("\n").filter((l) => /Ready|waits|ada/.test(l)));
    await page.getByTestId("start-session").first().click();
    await page.getByTestId("start-session-dialog").waitFor();
    await page.waitForTimeout(1500);
    const dlgMixed = await R.step(page, "held-mixed-start-dialog");
    log("mixed dialog names the held task", dlgMixed.includes(about));
    log("mixed dialog names the free task", dlgMixed.includes(contact));
    await page.keyboard.press("Escape");

    // Only the held task.
    const only = await mkProject("About page", [[about, "about.md"]]);
    writeBoard(only.p.id, about);
    await page.goto(`${ui()}/projects/${only.p.id}`);
    await page.waitForTimeout(2000);
    const overviewOnly = await R.step(page, "held-only-overview");
    log("only overview lines", overviewOnly.split("\n").filter((l) => /Ready|waits|ada/.test(l)));
    await page.getByTestId("start-session").first().click();
    await page.getByTestId("start-session-dialog").waitFor();
    await page.waitForTimeout(1500);
    const dlgOnly = await R.step(page, "held-only-start-dialog");
    log("only dialog lines", dlgOnly.split("\n").filter((l) => /waits|Start|Give your agent|Nothing/.test(l)));
    const confirm = page.getByTestId("confirm-start-session");
    log("confirm start disabled", (await confirm.count()) ? await confirm.isDisabled() : "absent");
    await page.keyboard.press("Escape");
    const refused = await R.apiRaw(N, "POST", "/sessions", {
      agentId: (await R.api(N, "GET", "/me")).agent.id,
      projectId: only.p.id,
      trigger: "manual",
    });
    log("POST /sessions held only", { status: refused.status, message: refused.body?.message });

    // W8e-left-12: Settings, Advanced, the 'When work is ready' row.
    await page.goto(`${ui()}/settings`);
    await page.waitForTimeout(1500);
    await page.getByText(/^Advanced/).first().click().catch(() => {});
    await page.waitForTimeout(1000);
    const per = page.getByText(/Per project/).first();
    if (await per.count()) await per.click().catch(() => {});
    await page.waitForTimeout(800);
    const row = page.getByText("When work is ready").first();
    if (await row.count()) await row.scrollIntoViewIfNeeded().catch(() => {});
    const settingsText = await R.step(page, "settings-advanced-when-work-is-ready");
    log(
      "settings row lines",
      settingsText.split("\n").filter((l) => /Wait for my Start|tasks already ready/.test(l)),
    );

    // W8e-left-13: tasks ready first, then 'Start a session by itself' on, then a dependency change.
    const deps = await mkProject("Deps check", [
      ["Write the README in README.md", "README.md"],
      ["Write the FAQ in faq.md", "faq.md"],
    ]);
    const on = await R.api(N, "POST", "/commands/execute", {
      commands: [
        { name: "settings.set", params: { key: "start_by_itself", value: true, project: deps.p.id } },
      ],
      source: "ui",
    });
    if (on.pendingId) await R.api(N, "POST", `/commands/${on.pendingId}/confirm`, { answer: "yes" });
    const before = (await R.api(N, "GET", `/sessions?projectId=${deps.p.id}`)).length;
    await page.goto(`${ui()}/projects/${deps.p.id}/tasks`);
    await page.waitForTimeout(1500);
    await page.getByText("Write the FAQ in faq.md").first().click();
    const drawer = page.getByTestId("task-drawer");
    await drawer.waitFor();
    await drawer.getByTestId("drawer-action-dependencies").click();
    const dialog = page.getByTestId("dependencies-dialog");
    await dialog.waitFor();
    await dialog.getByLabel(/Write the README/).check();
    await R.step(page, "deps-dialog");
    await dialog.getByTestId("save-dependencies").click();
    await page.getByTestId("task-moved-sentence").waitFor({ timeout: 10_000 });
    const moved = await page.getByTestId("task-moved-sentence").textContent();
    log("dependency line", moved);
    await R.step(page, "deps-line");
    await page.waitForTimeout(3000);
    const after = (await R.api(N, "GET", `/sessions?projectId=${deps.p.id}`)).length;
    log("sessions before/after the dependency change", [before, after]);
    fs.writeFileSync(path.join(R.bench(N).steps, "walk2.json"), JSON.stringify(out, null, 1));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error("WALK FAILED", e);
  process.exit(1);
});
