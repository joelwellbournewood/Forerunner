// Fixup walk (w8g-start-tail, review blocking 1), part 2, the desk: the same store as the
// laptop's at the moment its work was kept for GitHub, with the desk's own folders and device.
"use strict";
const fs = require("node:fs");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-12";
const { openApp, step, api, skipSetup, until, waitForSession } = require(`${WT}/scripts/bench/recorder.cjs`);
const NAME = "fixup-w8g-start-tail-desk";
const laptop = JSON.parse(
  fs.readFileSync(
    "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/fu2-laptop.json",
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
      agentId: (await api(NAME, "GET", "/me")).agent.id,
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
    // The sibling: a session the desk runs for other work leaves the laptop's kept work waiting.
    const contact = await api(NAME, "POST", `/projects/${pid}/tasks`, {
      title: "Write the contact page in contact.md",
      outcome: "contact.md lists the contact",
      riskTier: 1,
      specialist: "coder",
    });
    await page.goto(`${base}/projects/${pid}`);
    await page.waitForTimeout(2000);
    await skipSetup(page);
    await page.getByTestId("start-session").first().click();
    const d2 = page.getByTestId("start-session-dialog");
    await d2.waitFor();
    await page.waitForTimeout(1500);
    const d2text = await step(page, "desk start dialog with other work ready");
    result.deskDialog2 = d2text
      .split("\n")
      .filter((l) => /pull request|Nothing|contact|opens/i.test(l));
    const before = new Set((await api(NAME, "GET", `/sessions?projectId=${pid}`)).map((s) => s.id));
    await d2.getByTestId("confirm-start-session").click();
    const sid = await until(
      async () =>
        (await api(NAME, "GET", `/sessions?projectId=${pid}`)).find((s) => !before.has(s.id))?.id ??
        null,
      30_000,
      500,
      "desk session",
    );
    await waitForSession(NAME, sid);
    const events = await api(NAME, "GET", `/sessions/${sid}/events`);
    const list = Array.isArray(events) ? events : (events.events ?? []);
    result.deskSessionLines = list.filter((e) => e.audience === "person").map((e) => e.text);
    result.deskSessionMentionsOffline = result.deskSessionLines.filter((l) => l.includes(OFFLINE));
    result.deskContact = (await api(NAME, "GET", `/tasks/${contact.id}`)).task?.status;
    const row2 = (await api(NAME, "GET", `/projects/${pid}/tasks`)).find((t) => t.title === OFFLINE);
    result.deskRowAfterSession = row2?.display;
    await page.goto(`${base}/projects/${pid}/tasks`);
    await page.waitForTimeout(2500);
    await step(page, "desk tasks after its own session");
    out(`desk session: contact ${result.deskContact}; lines about offline: ${JSON.stringify(result.deskSessionMentionsOffline)}; row ${row2?.display?.label}`);
  } finally {
    fs.writeFileSync(
      "/tmp/claude-0/-home-user/9d17d664-b8c3-5e0d-8f13-1f917f72dcc2/scratchpad/fu2-desk.json",
      JSON.stringify(result, null, 2),
    );
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
