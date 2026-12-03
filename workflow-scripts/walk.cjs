// w8i-redo-minor-b bench walk: a planned project, a session, then what the person sees of this
// area's items: the Inbox (session review card if any), Tasks (no Mark done on a ready row), the
// intake status answers and a refused task action's answer.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-15/scripts/bench/recorder.cjs");

const NAME = "fix-w8i-redo-minor-b";
const TAG = process.argv[2] || "walk";
const out = {};

(async () => {
  const b = R.bench(NAME);
  const { browser, page } = await R.openApp(NAME);
  try {
    await R.skipSetup(page);
    await R.step(page, `${TAG}-home`);
    const { projectId, tasks } = await R.createPlannedProject(NAME, {
      project: `Quote page ${TAG}`,
      goal: "A page that shows a random quote each time it is opened",
      brief: "A one-page website that shows a random quote each time it is opened; plain HTML",
    });
    out.projectId = projectId;
    out.tasks = tasks.map((t) => ({ title: t.title, status: t.status }));
    // W8g-jt2-fakeclosed (real side): the intake status after the plan was approved.
    out.intake = await R.api(NAME, "GET", `/projects/${projectId}/intake`);
    await page.goto(`${b.uiUrl}/projects/${projectId}/tasks`);
    await R.step(page, `${TAG}-tasks`, { waitMs: 1500 });
    // W8h-ghw3-fakecode (real side): a task action the row does not offer.
    const t = tasks.find((x) => x.status === "ready") ?? tasks[0];
    const refused = await (async () => {
      const res = await fetch(`${b.daemonUrl}/tasks/${t.id}/action`, {
        method: "POST",
        headers: { authorization: `Bearer ${b.token}`, "content-type": "application/json" },
        body: JSON.stringify({ version: t.version, action: "mark_done" }),
      });
      return { status: res.status, body: await res.json() };
    })();
    out.markDoneRefused = {
      status: refused.status,
      code: refused.body.code,
      message: refused.body.message,
      cause: refused.body.details?.cause,
      reason: refused.body.details?.reason,
      taskIsNow: refused.body.details?.task?.status,
    };
    // A session, then the Overview and the Inbox.
    const started = await R.startSession(NAME, projectId);
    const sessionId = started.session?.id;
    out.sessionId = sessionId;
    if (sessionId) out.session = (await R.waitForSession(NAME, sessionId)).status;
    await page.goto(`${b.uiUrl}/projects/${projectId}`);
    await R.step(page, `${TAG}-overview`, { waitMs: 2000 });
    await page.goto(`${b.uiUrl}/inbox`);
    const inbox = await R.step(page, `${TAG}-inbox`, { waitMs: 2000 });
    out.inboxHasUsd = /\bUSD\b|\(s\)/.test(inbox);
    const reqs = await R.api(NAME, "GET", "/inbox");
    out.inboxCards = (reqs.requests ?? []).map((r) => ({
      title: r.title ?? r.why,
      details: r.details,
    }));
    await page.goto(`${b.uiUrl}/projects/${projectId}/tasks`);
    await R.step(page, `${TAG}-tasks-after`, { waitMs: 1500 });
  } finally {
    fs.writeFileSync(
      path.join(path.dirname(b.logs.daemon), "steps", `${TAG}-result.json`),
      JSON.stringify(out, null, 2),
    );
    console.log(JSON.stringify(out, null, 2));
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
