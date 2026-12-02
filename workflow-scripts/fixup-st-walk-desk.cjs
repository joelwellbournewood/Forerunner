// Fixup walk (w8g-start-tail, review blocking 1), part 2, the desk: the same store as the
// laptop's at the moment its work was kept for GitHub, with the desk's own folders and device.
"use strict";
const fs = require("node:fs");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-12";
const { openApp, step, api, skipSetup } = require(`${WT}/scripts/bench/recorder.cjs`);
const NAME = "fixup-w8g-start-tail-desk";
const laptop = JSON.parse(
  fs.readFileSync(
    "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/fixup-st-laptop.json",
    "utf8",
  ),
);
const out = (s) => console.log(`[desk] ${s}`);
const OFFLINE = "Write the offline note in offline.md";

(async () => {
  const { browser, page } = await openApp(NAME);
  const base = new URL(page.url()).origin;
  await skipSetup(page);
  const pid = laptop.projectId;
  const result = {};
  try {
    const sessionsBefore = (await api(NAME, "GET", `/sessions?projectId=${pid}`)).length;
    const check = await api(NAME, "GET", `/projects/${pid}/start-check`);
    result.deskCheck = {
      blocked: check.blocked?.sentence ?? null,
      pullRequestsWaiting: check.pullRequestsWaiting,
      runnable: check.runnable,
    };
    out(`desk check: ${JSON.stringify(result.deskCheck)}`);
    await page.goto(`${base}/projects/${pid}/tasks`);
    await page.waitForTimeout(2500);
    await skipSetup(page);
    const tasksText = await step(page, "desk tasks laptop's kept work");
    result.deskTasks = tasksText.split("\n").filter((l) => /Accepted|offline|other computer/i.test(l));
    out(`desk tasks: ${result.deskTasks.join(" | ")}`);
    const row = (await api(NAME, "GET", `/projects/${pid}/tasks`)).find((t) => t.title === OFFLINE);
    result.deskRow = row?.display;
    await page.getByText(OFFLINE, { exact: false }).first().click();
    await page.waitForTimeout(1500);
    const drawer = await step(page, "desk drawer of the laptop's kept work");
    result.deskDrawer = drawer.split("\n").filter((l) => /kept|other computer|pull request/i.test(l));
    out(`desk drawer: ${result.deskDrawer.join(" | ")}`);
    await page.goto(`${base}/projects/${pid}`);
    await page.waitForTimeout(2500);
    await skipSetup(page);
    const ov = await step(page, "desk overview next and last result");
    result.deskOverview = ov
      .split("\n")
      .filter((l) => /offline|other computer|next Start|Did 1 task/i.test(l));
    out(`desk overview: ${result.deskOverview.join(" | ")}`);
    const summary = await api(NAME, "GET", `/projects/${pid}/summary`);
    result.deskNext = summary.next;
    result.deskLast = summary.lastSession?.summary;
    await page.getByTestId("start-session").first().click();
    const dialog = page.getByTestId("start-session-dialog");
    await dialog.waitFor();
    await page.waitForTimeout(1500);
    const dtext = await step(page, "desk start dialog promises nothing");
    result.deskDialog = dtext
      .split("\n")
      .filter((l) => /pull request|Nothing|session runs|opens|ready/i.test(l));
    result.deskStartDisabled = await dialog
      .getByTestId("confirm-start-session")
      .isDisabled()
      .catch(() => null);
    out(`desk dialog: ${result.deskDialog.join(" | ")}; Start disabled: ${result.deskStartDisabled}`);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click().catch(() => undefined);
    const refused = await api(NAME, "POST", "/sessions", {
      agentId: (await api(NAME, "GET", "/me")).agentId,
      projectId: pid,
      trigger: "manual",
    }).then(
      (r) => ({ ok: r }),
      (e) => ({ refused: String(e?.message ?? e) }),
    );
    result.deskPostSessions = refused;
    out(`desk POST /sessions: ${JSON.stringify(refused).slice(0, 300)}`);
    result.deskSessionsAfter = (await api(NAME, "GET", `/sessions?projectId=${pid}`)).length;
    result.deskSessionsBefore = sessionsBefore;
    out(`sessions before ${sessionsBefore}, after ${result.deskSessionsAfter}`);
  } finally {
    fs.writeFileSync(
      "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/fixup-st-desk.json",
      JSON.stringify(result, null, 2),
    );
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
