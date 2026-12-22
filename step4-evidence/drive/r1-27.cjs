// R1 line 27: task A's row -> 'Take this work out' (the confirm read and pressed), the line after it,
// the revert pull request on GitHub (REST, by gh) and on the Overview; then 'Open this version' on
// that row: the sentence and the folder; the folder's index.html is read from disk (as frp, read-only).
"use strict";
const fs = require("node:fs");
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
function gh(route, file) {
  const r = spawnSync("gh", ["api", route], { encoding: "utf8", timeout: 30000 });
  if (file) fs.writeFileSync(`${R.API}/${file}.json`, r.stdout);
  return r.status === 0 ? JSON.parse(r.stdout) : null;
}
R.run("r1-27", async () => {
  const st = R.readState();
  const enc = encodeURIComponent(st.project_id);
  const A = st.partD_tasks["l26-a"].id;
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/tasks`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${A}"]`);
  await row.waitFor({ timeout: 15000 });
  await R.sleep(1200);
  R.log(`A ROW before: ${R.clean(await row.innerText())}`);
  const btn = row.locator("button", { hasText: /^Take this work out$/ });
  R.log(`row button count: ${await btn.count()}`);
  await btn.first().click();
  const dlg = page.locator('[data-testid="take-out-dialog"]');
  await dlg.waitFor({ timeout: 10000 });
  R.log(`TAKE OUT dialog: ${R.clean(await dlg.innerText())}`);
  await R.both(page, "l27-01-takeout-dialog");
  const tp = Date.now();
  await dlg.locator('[data-testid="confirm-take-out"]').click();
  R.log(`TAKE OUT pressed at ${new Date(tp).toISOString()}`);
  await dlg.waitFor({ state: "hidden", timeout: 120000 }).catch(() => R.log(`dialog still open: ${R.clean(R.text ? "" : "")}`));
  R.log(`TAKE OUT answered after ${Date.now() - tp} ms`);
  if (await dlg.isVisible().catch(() => false)) R.log(`DIALOG still: ${R.clean(await dlg.innerText())}`);
  await R.sleep(1500);
  R.log(`TASK-MOVED line: ${R.clean(await page.locator('[data-testid="task-moved"]').innerText().catch(() => "(none)"))}`);
  R.log(`errors on page: ${R.clean(await page.locator('[role="alert"]').allInnerTexts().then((a) => a.join(" | ")).catch(() => ""))}`);
  R.log(`A ROW after: ${R.clean(await row.innerText())}`);
  await R.both(page, "l27-02-after-takeout");
  R.saveJson("l27-task-a", (await R.get(`/tasks/${A}`)).json);
  let rev = null;
  for (let i = 0; i < 30 && !rev; i++) {
    const pulls = gh("repos/joelwellbournewood/forerunner-sandbox/pulls?state=all&per_page=5&sort=created&direction=desc");
    rev = (pulls || []).find((p) => p.number > 94);
    if (!rev) await R.sleep(2000);
  }
  if (rev) {
    gh(`repos/joelwellbournewood/forerunner-sandbox/pulls/${rev.number}`, `l27-pr${rev.number}`);
    const files = gh(`repos/joelwellbournewood/forerunner-sandbox/pulls/${rev.number}/files`, `l27-pr${rev.number}-files`);
    R.log(`REVERT PR #${rev.number} "${rev.title}" state ${rev.state} head ${rev.head.ref} created ${rev.created_at}`);
    for (const f of files || []) R.log(`REVERT FILE ${f.filename} ${f.status}: ${R.clean(f.patch || "").slice(0, 600)}`);
    R.log(`REVERT BODY: ${R.clean(rev.body || "").slice(0, 1200)}`);
  } else R.log("no new pull request after 60 s");
  await R.goto(page, `/projects/${enc}`);
  await page.locator('[data-testid="your-files"]').waitFor({ timeout: 20000 });
  await R.sleep(3000);
  const li = rev ? page.locator(`[data-testid="pr-waiting"][data-number="${rev.number}"]`) : null;
  if (li && (await li.count())) {
    await li.scrollIntoViewIfNeeded();
    R.log(`OVERVIEW ROW #${rev.number}: ${R.clean(await li.innerText())}`);
    await R.both(page, "l27-03-overview-revert-row");
    const pv = li.locator('[data-testid="pr-preview"]');
    if (await pv.count()) {
      R.log(`Open this version title: ${await pv.getAttribute("title")}`);
      await pv.click();
      await li.locator('[data-testid="pr-preview-block"], [data-testid="pr-preview-error"]').first().waitFor({ timeout: 90000 }).catch(() => {});
      await R.sleep(1500);
      R.log(`AFTER Open this version: ${R.clean(await li.innerText())}`);
      await R.both(page, "l27-04-open-this-version");
      const folder = await li.locator('[data-testid="pr-preview-folder"]').innerText().catch(() => "");
      R.log(`FOLDER shown: ${R.clean(folder)}`);
      const m = /(\/home\/frp\/[^\s]+)/.exec(folder);
      if (m) {
        const ls = spawnSync("runuser", ["-u", "frp", "--", "bash", "-c", `cd /tmp && ls -la "$1" && grep -n "<h1\\|Stairwell\\|house" "$1/index.html"; git -C "$1" log --oneline -3 2>&1 | cat`, "x", m[1]], { encoding: "utf8", timeout: 20000 });
        R.log(`FOLDER on disk: ${R.clean(ls.stdout + ls.stderr).slice(0, 1500)}`);
      }
    } else R.log("no Open this version on the revert row");
  } else R.log(`revert PR not on the Overview list; merge-answer: ${await R.text(page, "merge-answer").catch(() => "")}`);
  const s = R.readState();
  R.writeState({ partD_line27: { pressed: new Date(tp).toISOString(), revert_pr: rev?.number ?? null } });
  await close();
});
