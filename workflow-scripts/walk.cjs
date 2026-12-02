// w8f-chat-tail bench walk (after): chat's read-back with "Start a session by itself" on, the
// switch reply's "Open" link, and a reply that names no tool.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-22/scripts/bench/recorder.cjs");
const NAME = "fix-w8f-chat-tail";

async function chatSay(page, text) {
  const input = page.getByTestId("chat-input");
  await input.waitFor({ state: "visible" });
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="chat-input"]');
    return el && !el.disabled;
  });
  await input.fill(text);
  await page.getByTestId("chat-send").click();
}

(async () => {
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  try {
    await R.skipSetup(page).catch(() => undefined);
    const me = await R.api(NAME, "GET", "/me");
    const agents = await R.api(NAME, "GET", "/agents");
    const quote = await R.api(NAME, "POST", "/projects", { name: "Quote page", goal: "A quote page" });
    const site = await R.api(NAME, "POST", "/projects", { name: "Site", goal: "A site" });
    const asked = await R.api(NAME, "POST", "/commands/execute", {
      commands: [{ name: "settings.set", params: { key: "start_by_itself", value: true, project: quote.id } }],
      source: "ui",
    });
    await R.api(NAME, "POST", `/commands/${asked.pendingId}/confirm`, { answer: "yes" });
    await R.api(NAME, "POST", `/projects/${quote.id}/tasks`, {
      title: "Write the intro",
      outcome: "The intro is written",
      acceptanceCriteria: ["it is written"],
      riskTier: 1,
      specialist: "coder",
      status: "draft",
    });
    void me;
    void agents;
    await page.goto(`${R.bench(NAME).uiUrl ?? "http://127.0.0.1:3147"}/projects/${quote.id}/chat`);
    await page.getByTestId("chat-input").waitFor();
    await R.step(page, "chat-before");
    await chatSay(page, 'tool: task_transition {"task": "Write the intro", "to": "ready"}');
    await page.getByText("A session starts for it").first().waitFor({ timeout: 30_000 });
    await R.step(page, "readback-handsoff-starts");
    await chatSay(page, "switch to Site");
    await page.getByTestId("chat-reply-link").first().waitFor({ timeout: 30_000 });
    await R.step(page, "switch-open-site-link");
    await chatSay(page, "tool: session_last {} then say: The session_last lookup also reported no session.");
    await page.getByText("The last session also reported no session.").first().waitFor({ timeout: 30_000 });
    await R.step(page, "reply-names-no-tool");
    await page.getByTestId("chat-reply-link").first().click();
    await page.waitForURL(/\/projects\//);
    await R.step(page, "open-site-clicked");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
