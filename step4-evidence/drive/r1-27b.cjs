// R1 line 27, 'Open this version' (no revert pull request was opened, so on a waiting row: #N from
// argv): the sentence, the folder, and the folder's files and git head read from disk (as frp).
"use strict";
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
const N = Number(process.argv[2]);
R.run(`r1-27b-${N}`, async () => {
  const st = R.readState();
  const enc = encodeURIComponent(st.project_id);
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}`);
  await page.locator('[data-testid="your-files"]').waitFor({ timeout: 20000 });
  await R.sleep(3000);
  const li = page.locator(`[data-testid="pr-waiting"][data-number="${N}"]`);
  await li.scrollIntoViewIfNeeded();
  R.log(`ROW #${N}: ${R.clean(await li.innerText())}`);
  const pv = li.locator('[data-testid="pr-preview"]');
  R.log(`Open this version title: ${await pv.getAttribute("title")}`);
  const tp = Date.now();
  await pv.click();
  await li.locator('[data-testid="pr-preview-block"], [data-testid="pr-preview-error"]').first().waitFor({ timeout: 120000 });
  R.log(`answered after ${Date.now() - tp} ms`);
  await R.sleep(1000);
  R.log(`AFTER: ${R.clean(await li.innerText())}`);
  await R.both(page, `l27b-${N}-open-this-version`);
  const folder = R.clean(await li.locator('[data-testid="pr-preview-folder"]').innerText().catch(() => ""));
  R.log(`FOLDER shown: ${folder}`);
  const m = /(\/home\/frp\/\S+)/.exec(folder);
  if (m) {
    const ls = spawnSync("runuser", ["-u", "frp", "--", "bash", "-c", 'cd /tmp && ls -la "$1" "$1/swap" 2>&1 | head -40; git -C "$1" log --oneline -2 2>&1 | cat; git -C "$1" status --short 2>&1 | head -5', "x", m[1].replace(/[.,]$/, "")], { encoding: "utf8", timeout: 20000 });
    R.log(`FOLDER on disk: ${R.clean(ls.stdout + ls.stderr).slice(0, 2500)}`);
  }
  await close();
});
