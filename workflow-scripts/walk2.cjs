const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-22/scripts/bench/recorder.cjs");
const NAME = "fix-w8f-chat-tail";
(async () => {
  const { browser, page } = await R.openApp(NAME);
  try {
    const projects = await R.api(NAME, "GET", "/projects");
    const quote = projects.find((p) => p.name === "Quote page");
    await page.goto(`http://127.0.0.1:3147/projects/${quote.id}/chat`);
    await page.getByTestId("chat-reply-link").first().waitFor({ timeout: 30_000 });
    await R.step(page, "switch-link-under-its-line");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
