// Acceptance walk for w8i-redo-words on a bench the smoke journey has filled (a project with
// sessions run by the stand-in):
//   node walk-w8i-redo.cjs <bench> <label>
// Reads, as the person sees them: the session budget row in Settings and the Start dialog's
// figure (W8i-chf-sessiondefault), the session page meter's hover text (W8i-wnc-usdtip), the
// "When work is ready" row after Yes then x before the answer is back (W8g-jt2-stale), and the
// Overview's Last result and Next (W8h-wr7-oneplace and the log's held lines).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require(path.join(process.env.REPO, "scripts/bench/recorder.cjs"));
const { api } = require(path.join(process.env.REPO, "scripts/bench/recorder.cjs"));

const NAME = process.argv[2];
const LABEL = process.argv[3] ?? "walk";
const b = R.bench(NAME);
const out = path.join(b.home, "..", "steps", `w8i-redo-${LABEL}.json`);
const result = {};

async function rowText(page, key) {
  const row = page.locator(`[data-testid="setting-row"][data-key="${key}"]`).first();
  await row.waitFor({ timeout: 15_000 });
  return (await row.innerText()).replace(/\s+/g, " ").trim();
}

async function main() {
  const { browser, page } = await R.openApp(NAME);
  try {
    const projects = await (api ?? R.api)(NAME, "GET", "/projects");
    const list = Array.isArray(projects) ? projects : (projects.projects ?? []);
    const project = list[0];
    if (!project) throw new Error("no project on the bench: run the smoke journey first");
    result.project = project.name;

    // Settings: the session budget row (CHF 5.00 at the day's rate).
    await page.goto(`${b.uiUrl}/settings`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
    result.settingsText = await R.step(page, `${LABEL} settings`);
    result.sessionBudgetRow = await rowText(page, "project.session_cap").catch((e) => String(e));

    // "When work is ready": Yes, then x right away; the row read again once the answer is back.
    const key = "project.start_by_itself";
    const row = page.locator(`[data-testid="setting-row"][data-key="${key}"]`).first();
    // The row is under Advanced (collapsed): open it as a person does.
    const det = page.locator("details").filter({ has: row }).first();
    if ((await det.count()) && !(await det.evaluate((d) => d.open)))
      await det.locator("summary").first().click();
    await row.scrollIntoViewIfNeeded();
    const value = async () =>
      (await row.getByTestId("setting-value-cell").innerText().catch(() => "")).trim();
    const change = async (to, close) => {
      await row.getByTestId("setting-change").click();
      const dialog = page.getByTestId("setting-dialog");
      await dialog.getByTestId("setting-value").selectOption(to);
      await dialog.getByTestId("setting-apply").click();
      const pending = dialog.getByTestId("command-pending");
      const asked = await pending
        .waitFor({ timeout: 5_000 })
        .then(() => true)
        .catch(() => false);
      if (asked) {
        if (close) await R.step(page, `${LABEL} when work is ready card`);
        await dialog.getByTestId("command-yes").click();
      }
      if (close) await dialog.getByRole("button", { name: "Close" }).click();
      else {
        await page.waitForTimeout(1500);
        await page.keyboard.press("Escape");
      }
      await page.getByTestId("setting-dialog").waitFor({ state: "hidden", timeout: 10_000 });
    };
    if ((await value()) !== "Wait for my Start") await change("false", false);
    result.startByItselfBefore = await value();
    await change("true", true);
    result.startByItselfRightAfterClose = await value();
    // At least 10 s for the answer and the read after it, then the page as the person sees it.
    let after = "";
    for (let i = 0; i < 20; i++) {
      after = await value();
      if (after === "Start a session by itself") break;
      await page.waitForTimeout(500);
    }
    result.startByItselfAfterClose = after;
    await R.step(page, `${LABEL} when work is ready after close`);

    // The Overview: Last result and Next.
    await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(project.id)}/summary`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
    result.overviewText = await R.step(page, `${LABEL} overview`);

    // The Start dialog's budget figure.
    const start = page.getByRole("button", { name: /^Start/ }).first();
    if (await start.count()) {
      await start.click();
      await page.waitForTimeout(1500);
      result.startDialogText = await R.step(page, `${LABEL} start dialog`);
      await page.keyboard.press("Escape");
    }

    // The last session's page: the meter's hover text.
    const sessions = await (api ?? R.api)(NAME, "GET", `/sessions?projectId=${project.id}`);
    const rows = Array.isArray(sessions) ? sessions : (sessions.sessions ?? []);
    const last = rows.find((s) => (s.spent?.usd ?? s.spentUsd ?? 1) !== 0) ?? rows[0];
    if (last) {
      await page.goto(`${b.uiUrl}/sessions/${encodeURIComponent(last.id)}`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
      result.sessionText = await R.step(page, `${LABEL} session page`);
      result.meterTitles = await page
        .locator("[title]")
        .evaluateAll((els) =>
          els.map((e) => e.getAttribute("title")).filter((t) => /CHF|USD/.test(t ?? "")),
        );
    }
  } finally {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(result, null, 2));
    await browser.close();
  }
  console.log(JSON.stringify({ ...result, settingsText: undefined, overviewText: undefined, startDialogText: undefined, sessionText: undefined }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
