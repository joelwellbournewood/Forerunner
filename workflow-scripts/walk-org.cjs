// Reviewer's walk of W8e-left-71 on the bench: Create a repository with an organization the
// account is not a member of as owner (the stand-in answers 404); the dialog's words.
"use strict";
const path = require("node:path");
const REPO = "/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-5";
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const N = "review-w8i-tests-carried";
const log = (s) => console.log(`[org] ${s}`);

async function main() {
  const { browser, page } = await R.openApp(N);
  await R.skipSetup(page);
  const p = await R.api(N, "POST", "/projects", { name: "Team Board", goal: "A board" });
  await page.goto(`${R.bench(N).uiUrl}/projects/${p.id}`);
  await page.getByTestId("create-repo").click();
  const dialog = page.getByTestId("create-repo-dialog");
  await dialog.waitFor({ timeout: 10000 });
  await R.step(page, "org-dialog-open");
  const owner = dialog.getByTestId("create-repo-owner");
  await owner.fill("team");
  await dialog.getByTestId("create-repo-preview").click();
  await dialog.getByTestId("command-yes").waitFor({ timeout: 15000 });
  await R.step(page, "org-dialog-card");
  await dialog.getByTestId("command-yes").click();
  await page.waitForTimeout(4000);
  const text = await R.step(page, "org-dialog-answer");
  log(text.split("\n").filter((l) => /GitHub|team|repositor/i.test(l)).join(" | "));
  const proj = await R.api(N, "GET", `/projects/${p.id}`);
  log(`repos: ${JSON.stringify(proj.repos)}`);
  await browser.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
