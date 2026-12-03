"use strict";
const fs = require("node:fs");
const path = require("node:path");
const rec = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-6/scripts/bench/recorder.cjs");
const NAME = "fix-w8i-carried-minor";

(async () => {
  const { openApp, step, api } = rec;
  const { browser, page } = await openApp(NAME);
  const out = {};
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await step(page, "home");
    const later = page.getByText("Set up later");
    if (await later.count()) {
      await later.first().click();
      await page.waitForTimeout(1000);
    }
    // Settings: the monthly cap's one figure (W8i-wnc-capsibling).
    await page.goto(new URL("/settings", page.url()).toString());
    await page.waitForTimeout(1500);
    out.settings = await step(page, "settings-monthly-cap");
    const me = await api(NAME, "GET", "/me");
    out.meCap = me.monthlyCap;
    const rows = await api(NAME, "GET", "/settings");
    out.settingsCap = (rows.find ? rows : rows.rows || []).find((r) => r.key === "human.monthly_cap")?.value;
    // New project on bench/seeded (W8e-left-68 a: the status read at the link).
    const benchDir = path.join("/tmp/frbench", NAME);
    const reqFile = path.join(benchDir, "githost-requests.jsonl");
    const before = fs.existsSync(reqFile) ? fs.readFileSync(reqFile, "utf8").split("\n").length : 0;
    await page.goto(new URL("/", page.url()).toString());
    await page.waitForTimeout(1000);
    await page.getByTestId("new-project").first().click();
    const dialog = page.getByTestId("new-project-dialog");
    await dialog.getByLabel("Name").fill("Site");
    await dialog.getByLabel(/Goal/).fill("A small site");
    await dialog.getByLabel(/Repository link/).fill("bench/seeded");
    await step(page, "new-project-dialog");
    const t0 = Date.now();
    await dialog.getByTestId("create-project").click();
    await page.waitForTimeout(4000);
    out.overview = await step(page, "overview-after-create");
    const lines = fs.existsSync(reqFile)
      ? fs.readFileSync(reqFile, "utf8").split("\n").slice(before - 1).filter(Boolean).map((l) => JSON.parse(l))
      : [];
    out.requestsAfterCreate = lines.map((l) => `${l.at} ${l.method} ${l.path}${l.query ? `?${l.query}` : ""} ${l.status}`);
    out.writesAfterCreate = lines.filter((l) => l.method !== "GET" && l.method !== "HEAD").map((l) => `${l.method} ${l.path}`);
    out.createdAt = new Date(t0).toISOString();
    // Docs tab: the Status row before the first session (W8e-left-78 b).
    const projects = await api(NAME, "GET", "/projects");
    const site = (projects.projects || projects).find((p) => p.name === "Site");
    out.siteId = site && site.id;
    await page.goto(new URL(`/projects/${site.id}/docs`, page.url()).toString());
    await page.waitForTimeout(2500);
    out.docs = await step(page, "docs-status-row");
    const docs = await api(NAME, "GET", `/projects/${site.id}/docs`);
    out.statusRow = docs.find((d) => d.path === "docs/status.md");
    // GET /costs/estimates (W8i-tc-estlag): the reader answers.
    out.estimates = (await api(NAME, "GET", "/costs/estimates")).overall;
    await page.setViewportSize({ width: 375, height: 800 });
    await page.waitForTimeout(800);
    await step(page, "docs-status-row-375");
  } finally {
    fs.writeFileSync(path.join("/tmp/frbench", NAME, "steps", "walk-result.json"), JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
