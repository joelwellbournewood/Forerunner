"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_d7627aa5-b94-23/scripts/bench/recorder.cjs");
const NAME = "review-w8f-chat-tail";

async function send(page, text) {
  const input = page.getByTestId("chat-input");
  await input.waitFor({ state: "visible" });
  const before = await page.getByTestId("chat-agent").count();
  await input.fill(text);
  await page.getByTestId("chat-send").click();
  await R.until(async () => (await page.getByTestId("chat-agent").count()) > before, 60_000, 300, `reply to ${text}`);
  await page.waitForTimeout(1500);
}

async function lastAgent(page) {
  const all = page.getByTestId("chat-agent");
  const n = await all.count();
  return (await all.nth(n - 1).innerText()).trim();
}

(async () => {
  const me = await R.api(NAME, "GET", "/me");
  const agents = await R.api(NAME, "GET", "/agents");
  const agentId = agents[0].id;
  const existing = await R.api(NAME, "GET", "/projects");
  const list = existing.projects || existing;
  const find = (n) => list.find((p) => p.name === n);
  const notes = find("Notes") || (await R.api(NAME, "POST", "/projects", { name: "Notes", goal: "Keep notes" }));
  const site = find("Site") || (await R.api(NAME, "POST", "/projects", { name: "Site", goal: "A small site" }));
  const notesId = notes.id || notes.project?.id;
  const siteId = site.id || site.project?.id;
  console.log("projects", notesId, siteId, me.id, agentId);

  const { browser, page } = await R.openApp(NAME, { path: `/projects/${notesId}/chat`, freshProfile: true });
  await R.skipSetup(page);
  await page.goto(page.url().replace(/(:\d+).*/, `$1/projects/${notesId}/chat`));
  await page.waitForTimeout(2500);
  await R.step(page, "notes-chat-open");

  // 1. switch to Site in Notes' own chat tab
  await send(page, "switch to Site");
  console.log("SWITCH REPLY:", await lastAgent(page));
  const links = page.getByTestId("chat-reply-link");
  console.log("LINKS:", await links.count(), (await links.count()) ? await links.last().innerText() : "");
  await R.step(page, "switch-to-site-link");
  await links.last().click();
  await page.waitForTimeout(1500);
  console.log("URL after Open Site:", page.url());
  await R.step(page, "open-site-clicked");

  // back to Notes chat; tool name slip
  await page.goto(page.url().replace(/\/projects\/.*/, `/projects/${notesId}/chat`));
  await page.waitForTimeout(2000);
  await send(page, "tool: session_last {} then say: The session_last lookup also reported no session.");
  console.log("TOOL REPLY:", await lastAgent(page));
  await R.step(page, "reply-names-no-tool");
  await page.reload();
  await page.waitForTimeout(2500);
  console.log("TOOL REPLY after reload:", await lastAgent(page));
  await R.step(page, "reply-names-no-tool-reloaded");

  // hands-off on for Notes, as Settings sends it
  const asked = await R.api(NAME, "POST", "/commands/execute", {
    commands: [{ name: "settings.set", params: { key: "start_by_itself", value: true, project: notesId } }],
    source: "ui",
  });
  if (asked.pendingId) await R.api(NAME, "POST", `/commands/${asked.pendingId}/confirm`, { answer: "yes" }).catch((e) => console.log("confirm err", String(e)));
  const proj = await R.api(NAME, "GET", `/projects/${notesId}`);
  console.log("start_by_itself:", JSON.stringify(proj.settings?.start_by_itself ?? proj.project?.settings?.start_by_itself));

  const draft = (title, extra = {}) =>
    R.api(NAME, "POST", `/projects/${notesId}/tasks`, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: ["it is done"],
      riskTier: 1,
      specialist: "coder",
      status: "draft",
      ...extra,
    });

  // 2. a draft with an undone dependency: read-back vs Yes
  const outline = await draft("Write the outline");
  const outlineId = outline.task?.id || outline.id;
  await draft("Write the intro", { dependsOn: [outlineId] });
  await send(page, 'tool: task_transition {"task": "Write the intro", "to": "ready"}');
  console.log("DEPS READBACK:", await lastAgent(page));
  await R.step(page, "readback-dependent-task");
  const yesBtn = page.getByRole("button", { name: /^Yes$/ }).last();
  if (await yesBtn.count()) await yesBtn.click(); else await send(page, "yes");
  await page.waitForTimeout(4000);
  console.log("DEPS AFTER YES:", await lastAgent(page));
  const s1 = await R.api(NAME, "GET", `/sessions?projectId=${notesId}`);
  console.log("SESSIONS after dependent Yes:", JSON.stringify((s1.sessions || s1).length));
  await R.step(page, "dependent-task-yes");

  // 3. a plain draft: read-back says a session starts; Yes starts one
  await draft("Write the summary");
  await send(page, 'tool: task_transition {"task": "Write the summary", "to": "ready"}');
  console.log("PLAIN READBACK:", await lastAgent(page));
  await R.step(page, "readback-handsoff-starts");
  const yes2 = page.getByRole("button", { name: /^Yes$/ }).last();
  if (await yes2.count()) await yes2.click(); else await send(page, "yes");
  await page.waitForTimeout(4000);
  console.log("PLAIN AFTER YES:", await lastAgent(page));
  const s2 = await R.api(NAME, "GET", `/sessions?projectId=${notesId}`);
  console.log("SESSIONS after plain Yes:", JSON.stringify((s2.sessions || s2).length));
  await R.step(page, "plain-task-yes");

  await browser.close();
  console.log("PROBLEMS:", JSON.stringify(R.problems(NAME)).slice(0, 2000));
})().catch((e) => {
  console.error("WALK FAILED", e);
  process.exit(1);
});
