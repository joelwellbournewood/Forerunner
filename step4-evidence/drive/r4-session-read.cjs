// R4 (copied from r3b-session-read.cjs; free, no model call): the session page with Details off and on, the project's Costs tab, and
// the project folder's git diff of the session's commit (read-only, as frp). Copied from the session
// and costs part of r2-pause-read.cjs.
// Usage: S4_RUN=r4 S4_PKEY=<project key> node r4-session-read.cjs <label> <session id>
"use strict";
const { execFileSync } = require("node:child_process");
const R = require("./r4-common.cjs");
const [label, sid] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,40}$/.test(label || "") || !sid) throw new Error("usage: r4-session-read.cjs <label> <sid>");
R.run(`r4-session-read-${label}`, async () => {
  const pid = R.projectOf();
  const enc = encodeURIComponent(pid);
  const out = { at: new Date().toISOString(), sid, project: pid };
  const { page, close } = await R.open();
  await R.goto(page, `/sessions/${encodeURIComponent(sid)}`);
  await R.sleep(3000);
  const toggle = page.locator('[data-testid="details-toggle"]').first();
  if ((await toggle.count()) && (await toggle.isChecked())) await toggle.uncheck();
  await R.sleep(1200);
  out.session_off = R.clean(await page.locator("main").first().innerText()).slice(0, 8000);
  R.log(`SESSION PAGE (Details off): ${out.session_off.slice(0, 3000)}`);
  await R.both(page, `${label}-01-session-details-off`);
  if (await toggle.count()) {
    await toggle.check();
    await R.sleep(1500);
    out.session_on = R.clean(await page.locator("main").first().innerText()).slice(0, 12000);
    R.log(`SESSION PAGE (Details on): ${out.session_on.slice(0, 5000)}`);
    await R.both(page, `${label}-02-session-details-on`);
    await toggle.uncheck();
  }
  await R.goto(page, `/projects/${enc}/costs`);
  await R.sleep(3000);
  out.costs_total = R.clean(await R.tid(page, "cost-total").innerText().catch(() => "?"));
  out.costs_by_task = R.clean(await R.tid(page, "cost-by-task").innerText().catch(() => "?")).slice(0, 3000);
  R.log(`COSTS total ${out.costs_total}; by task: ${out.costs_by_task.slice(0, 1500)}`);
  await R.both(page, `${label}-03-costs`);
  await close();
  const ws = `/home/frp/fr-4/data/projects/${pid}/workspace`;
  const git = (...a) => execFileSync("runuser", ["-u", "frp", "--", "git", "--no-optional-locks", "-C", ws, ...a], { encoding: "utf8" });
  try {
    out.git_log = git("log", "--format=%h %cI %s", "-5");
    out.git_show = git("show", "--stat", "-p", "HEAD").slice(0, 12000);
    out.git_status = git("status", "--short");
  } catch (e) { out.git_error = String(e.message).slice(0, 400); }
  R.log(`GIT LOG: ${out.git_log}`);
  R.log(`GIT STATUS: ${JSON.stringify(out.git_status)}`);
  R.saveJson(`${label}-session-read`, out);
});
