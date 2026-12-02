// Review walk C (w8g-start-tail): W8g-sm2-prupdate (a Start that only opens the waiting pull request
// posts one Update) and W8g-sm2-holdgone's session path (a session finds the hold gone: one log line).
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-11";
const { openApp, step, api, until, waitForSession } = require(`${WT}/scripts/bench/recorder.cjs`);
const NAME = "review-w8g-start-tail";
const HOME = "/tmp/frbench/review-w8g-start-tail/home";
const out = (s) => console.log(`[walk-c] ${s}`);
const cut = (state) =>
  execFileSync("node", [`${WT}/scripts/bench/cut.mjs`, NAME, "github", state], { stdio: "inherit" });

async function pressStart(page, base, pid) {
  await page.goto(`${base}/projects/${pid}`);
  await page.waitForTimeout(2000);
  await page.getByTestId("start-session").first().click();
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor();
  await page.waitForTimeout(1500);
  const before = new Set((await api(NAME, "GET", `/sessions?projectId=${pid}`)).map((s) => s.id));
  await dialog.getByTestId("confirm-start-session").click();
  const sid = await until(async () => (await api(NAME, "GET", `/sessions?projectId=${pid}`)).find((s) => !before.has(s.id))?.id ?? null, 30_000, 500, "session");
  return waitForSession(NAME, sid);
}

(async () => {
  const { browser, page } = await openApp(NAME);
  const base = new URL(page.url()).origin;
  try {
    const pid = (await api(NAME, "GET", "/projects")).find((p) => p.name === "Kept site").id;
    // prupdate: one more task kept while cut, then GitHub on and Start.
    const t1 = await api(NAME, "POST", `/projects/${pid}/tasks`, { title: "Write the help page in help.md", outcome: "help.md holds help", riskTier: 1, specialist: "coder" });
    cut("off");
    await pressStart(page, base, pid);
    cut("on");
    const me = await api(NAME, "GET", "/me");
    const msgsBefore = new Set(((await api(NAME, "GET", "/inbox")).messages ?? []).map((m) => m.id));
    const s = await pressStart(page, base, pid);
    out(`prupdate session status: ${s.status}`);
    const msgs = ((await api(NAME, "GET", "/inbox")).messages ?? []).filter((m) => !msgsBefore.has(m.id));
    out(`new updates: ${JSON.stringify(msgs.map((m) => m.body))}`);
    await page.goto(`${base}/inbox`);
    await page.waitForTimeout(2000);
    await step(page, "c inbox after the start that opened the pull request");
    // holdgone, session path: a kept task whose hold file goes, while another task is ready.
    const t2 = await api(NAME, "POST", `/projects/${pid}/tasks`, { title: "Write the about page in about.md", outcome: "about.md says who", riskTier: 1, specialist: "coder" });
    cut("off");
    await pressStart(page, base, pid);
    cut("on");
    const hold = path.join(HOME, "worktrees", t2.id, ".git", "forerunner-push-held.json");
    out(`hold exists: ${fs.existsSync(hold)}`);
    fs.rmSync(hold, { force: true });
    await api(NAME, "POST", `/projects/${pid}/tasks`, { title: "Write the contact page in contact.md", outcome: "contact.md lists the contact", riskTier: 1, specialist: "coder" });
    // Start straight from the route (the Start dialog's check would find it first).
    const started = await api(NAME, "POST", "/sessions", { agentId: me.agent.id, projectId: pid, trigger: "manual", reason: "review walk" });
    const sid = started.session?.id ?? started.id;
    await waitForSession(NAME, sid);
    await page.goto(`${base}/sessions/${sid}`);
    await page.waitForTimeout(2000);
    const text = await step(page, "c session that found the kept work gone");
    out(`session lines: ${text.split("\n").filter((l) => /kept|gone|pull request|started|over/i.test(l)).join(" | ")}`);
    const rows = await api(NAME, "GET", `/projects/${pid}/tasks`);
    out(`row: ${rows.find((t) => t.id === t2.id)?.display?.label}`);
    out(`t1 row: ${rows.find((t) => t.id === t1.id)?.display?.label}`);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
