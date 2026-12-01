// After the daemon restart (holdsForWords in minutes up to two hours): the block once more.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const WT = "/home/user/Forerunner/.claude/worktrees/wf_a3771eea-0b7-6";
const R = require(path.join(WT, "scripts/bench/recorder.cjs"));
const NAME = "fix-w8f-feed-tail";

async function main() {
  const b = R.bench(NAME);
  const projects = await R.api(NAME, "GET", "/projects");
  const p = (projects.projects ?? projects).find((x) => x.name === "Team site");
  const app = await R.openApp(NAME, { path: `/projects/${encodeURIComponent(p.id)}/summary` });
  try {
    await R.skipSetup(app.page).catch(() => undefined);
    const text = await R.until(
      async () => {
        const t = await app.page.locator('[data-testid="on-github"]').innerText().catch(() => "");
        return /holds about\.md for \d+ more min\./.test(t) ? t : null;
      },
      180_000,
      2000,
      "the block's hold in minutes",
    ).catch(() => "");
    console.log("URL", app.page.url(), (await app.page.evaluate(() => document.body.innerText)).slice(0, 600));
    await R.step(app.page, "05-on-github-hold-in-minutes", { waitMs: 500 });
    console.log("stepped");
    fs.writeFileSync(`/tmp/frbench/${NAME}/steps/walk2-result.txt`, text);
    console.log(text);
  } finally {
    await app.browser.close().catch(() => undefined);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
