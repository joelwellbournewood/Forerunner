"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-23/scripts/bench/recorder.cjs");
const NAME = "review-w8f-chat-tail";

(async () => {
  const p = await R.api(NAME, "POST", "/projects", { name: "Docs", goal: "A README" });
  const id = p.id || p.project?.id;
  const { browser, page } = await R.openApp(NAME, { path: `/`, freshProfile: true });
  await R.skipSetup(page);
  await page.goto(page.url().replace(/(:\d+).*/, `$1/projects/${id}/chat`));
  await page.waitForTimeout(2500);
  await R.step(page, "docs-chat-no-claude");
  const input = page.getByTestId("chat-input");
  await input.fill("fix the tasks");
  await page.getByTestId("chat-send").click();
  await R.until(async () => (await page.getByTestId("chat-agent").count()) > 0, 60_000, 300, "reply");
  await page.waitForTimeout(1500);
  const all = page.getByTestId("chat-agent");
  console.log("REPLY:", (await all.nth((await all.count()) - 1).innerText()).trim());
  await R.step(page, "fix-needs-claude-link");
  const link = page.getByTestId("chat-reply-link");
  console.log("LINK:", await link.count(), (await link.count()) ? await link.last().innerText() : "");
  await link.last().click();
  await page.waitForTimeout(2500);
  console.log("URL:", page.url().replace(/token=[^&]+/, "token=x"));
  const acc = page.locator("#accounts");
  const box = await acc.boundingBox();
  console.log("ACCOUNTS box:", JSON.stringify(box), "targeted:", await acc.getAttribute("data-targeted"));
  await R.step(page, "settings-accounts-landed");
  // the reply after a reload keeps its link
  await page.goto(page.url().replace(/(:\d+).*/, `$1/projects/${id}/chat`));
  await page.waitForTimeout(2500);
  console.log("LINK after reload:", await page.getByTestId("chat-reply-link").count());
  await R.step(page, "fix-needs-claude-link-reloaded");
  await browser.close();
  console.log("PROBLEMS:", JSON.stringify(R.problems(NAME)).slice(0, 2000));
})().catch((e) => {
  console.error("WALK FAILED", e);
  process.exit(1);
});
