// node walk-minor-a.cjs <bench>
// w8i-redo-minor-a bench walk: a project on the stand-in GitHub, two tasks, one Start; the
// Overview's Last result ("This session left 2 reviewed pull requests for you to merge."), the
// Sessions tab's row, the session page, Chat.
const R = require(`${process.env.REPO}/scripts/bench/recorder.cjs`);
const fs = require("node:fs");
const enc = encodeURIComponent;
(async () => {
  const [NAME] = process.argv.slice(2);
  const out = {};
  const project = await R.api(NAME, "POST", "/projects", {
    name: "Club site",
    goal: "Pages for the club",
    repos: ["ada/shared"],
  });
  out.projectId = project.id;
  for (const [title, file] of [
    ["Write the about page in about.md", "about.md"],
    ["Write the news page in news.md", "news.md"],
  ])
    await R.api(NAME, "POST", `/projects/${enc(project.id)}/tasks`, {
      title,
      outcome: `${file} says what the club does`,
      acceptanceCriteria: [`${file} exists`],
      riskTier: 1,
      specialist: "coder",
    });
  const started = await R.startSession(NAME, project.id);
  out.sessionId = started.sessionId ?? started.id ?? started.session?.id;
  const ended = await R.waitForSession(NAME, out.sessionId, 300_000);
  out.status = ended.status;
  out.summary = ended.summary;
  const overview = await R.api(NAME, "GET", `/projects/${enc(project.id)}/summary`).catch(
    (e) => ({ error: String(e) }),
  );
  out.lastResult = overview.lastSession?.summary;
  out.header = overview.header ?? overview.headline;
  const sessions = await R.api(NAME, "GET", `/projects/${enc(project.id)}/sessions`).catch(
    (e) => ({ error: String(e) }),
  );
  out.sessions = sessions;
  const { browser, page } = await R.openApp(NAME);
  try {
    const shot = async (p, label) => {
      await page.goto(`${R.bench(NAME).uiUrl}${p}`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => undefined);
      await R.skipSetup(page).catch(() => undefined);
      const text = await R.step(page, label, { settleMs: 2500 });
      out[label] = text.slice(0, 3000);
    };
    await shot(`/projects/${enc(project.id)}`, "after-overview-last-result");
    await shot(`/projects/${enc(project.id)}?tab=sessions`, "after-sessions-tab");
    await shot(`/sessions/${enc(out.sessionId)}`, "after-session-page");
  } finally {
    await browser.close();
  }
  fs.writeFileSync("/tmp/frbench/fix-w8i-redo-minor-a/walk-minor-a.json", JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2).slice(0, 6000));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
