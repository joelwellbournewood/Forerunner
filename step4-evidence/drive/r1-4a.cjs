// R1 line 4a: right after line 4, from the Inbox straight to the project's Chat tab (not the
// Overview) and ask "Which pull requests are still waiting?". The chat's header and the answer
// are read; the conversation is saved. GitHub is read by the shell after this driver.
"use strict";
const R = require("./r1-common.cjs");
const LINE = "Which pull requests are still waiting?";
R.run("r1-4a", async () => {
  const st = R.readState();
  const id = st.project_id;
  const enc = encodeURIComponent(id);
  R.precheck(0.05);
  const { page, close } = await R.open();
  await R.goto(page, "/inbox");
  await R.sleep(800);
  R.log(`INBOX: ${await R.mainText(page, 600)}`);
  // Straight to the Chat tab (the app's own route for the tab; the Overview is not opened).
  await R.goto(page, `/projects/${enc}/chat`);
  const input = page.locator('input[aria-label="Chat message"]').first();
  await input.waitFor({ timeout: 15000 });
  await R.sleep(1500);
  const header0 = R.clean(await page.locator("main").first().innerText()).slice(0, 900);
  R.log(`CHAT TAB before (header and top): ${header0}`);
  await R.both(page, "l4a-01-chat-before");
  const r = await R.chat(page, id, LINE, { timeout: 150000, label: "l4a-02" });
  R.log(`ANSWER: ${r.after}`);
  const header1 = R.clean(await page.locator("main").first().innerText()).slice(0, 900);
  R.log(`CHAT TAB after (header and top): ${header1}`);
  const conv = await R.getSave("l4a-conversation", `/projects/${enc}/conversation`);
  const msgs = Array.isArray(conv) ? conv : conv?.messages ?? conv?.turns ?? [];
  for (const m of msgs.slice(-4)) R.log(`CONV ${m.role ?? m.author ?? "?"}: ${R.clean(typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? m.text ?? m)).slice(0, 1500)}`);
  await R.getSave("l4a-pull-requests", `/projects/${enc}/pull-requests`);
  R.writeState({ lines_done: ["1", "2", "2a", "3", "4", "4a"], next_line: "5" });
  await close();
});
