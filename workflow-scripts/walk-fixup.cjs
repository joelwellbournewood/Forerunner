// Re-walk of fixup-w8f-chat-tail: chat's read-back of a move to ready, with "Start a session by
// itself" on, for a task that waits for an unfinished task, a task planned for the person, a plain
// task (one session starts) and the Reopen sibling. Real daemon + real UI, stand-in model.
const R = require(process.argv[2]);
const NAME = "fixup-w8f-chat-tail";

async function chatSay(page, text) {
  const before = await page.getByTestId("project-chat-messages").count().catch(() => 0);
  const input = page.getByLabel("Chat message");
  await input.fill(text);
  await input.press("Enter");
  await page.waitForTimeout(2500);
  return before;
}

async function main() {
  const { browser, page } = await R.openApp(NAME, { freshProfile: true });
  await R.skipSetup(page);
  const project = await R.api(NAME, "POST", "/projects", { name: "Notes", goal: "Short notes" });
  const draft = (title, extra = {}) =>
    R.api(NAME, "POST", `/projects/${project.id}/tasks`, {
      title,
      outcome: `${title} is done`,
      acceptanceCriteria: ["it is done"],
      riskTier: 1,
      specialist: "coder",
      status: "draft",
      ...extra,
    });
  const outline = await draft("Write the outline");
  const intro = await draft("Write the intro", { dependsOn: [outline.task?.id ?? outline.id] });
  await draft("Call the printer", { specialist: "person" });
  await draft("Write the summary");
  // "When work is ready: Start a session by itself", as Settings sends it.
  const asked = await R.api(NAME, "POST", "/commands/execute", {
    commands: [
      { name: "settings.set", params: { key: "start_by_itself", value: true, project: project.id } },
    ],
    source: "ui",
  });
  if (asked.pendingId)
    await R.api(NAME, "POST", `/commands/${asked.pendingId}/confirm`, { answer: "yes" });
  const out = {};
  const sessions = async () =>
    (await R.api(NAME, "GET", `/sessions?projectId=${project.id}`)).length ?? 0;
  const b = JSON.parse(require("node:fs").readFileSync(`/tmp/frbench/${NAME}/bench.json`, "utf8"));
  await page.goto(`${b.uiUrl}/projects/${project.id}/chat`, { waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await R.step(page, "notes chat open");

  // 1. A task that waits for an unfinished task.
  await chatSay(page, 'tool: task_transition {"task": "Write the intro", "to": "ready"}');
  out.waitsReadback = await page.getByTestId("pending-confirmation").innerText();
  await R.step(page, "readback task that waits for the outline");
  await page.getByTestId("confirm-yes").click();
  await page.waitForTimeout(2500);
  await R.step(page, "yes task that waits for the outline");
  out.waitsSessions = await sessions();

  // 2. A task planned for the person.
  await chatSay(page, 'tool: task_transition {"task": "Call the printer", "to": "ready"}');
  out.personReadback = await page.getByTestId("pending-confirmation").innerText();
  await R.step(page, "readback task planned for the person");
  await page.getByTestId("confirm-yes").click();
  await page.waitForTimeout(2500);
  await R.step(page, "yes task planned for the person");
  out.personSessions = await sessions();

  // 3. The Reopen sibling: cancel the intro (a Tasks-row action), then reopen it in chat.
  const t = await R.api(NAME, "GET", `/tasks/${intro.task?.id ?? intro.id}`);
  const version = t.version ?? t.task?.version;
  out.cancel = await R.apiRaw(NAME, "POST", `/tasks/${intro.task?.id ?? intro.id}/action`, {
    version,
    action: "cancel",
  });
  await chatSay(page, 'tool: task_reopen {"task": "Write the intro"}');
  out.reopenReadback = await page.getByTestId("pending-confirmation").innerText();
  await R.step(page, "readback reopen task that waits for the outline");
  await page.getByTestId("confirm-yes").click();
  await page.waitForTimeout(2500);
  await R.step(page, "yes reopen task that waits for the outline");
  out.reopenSessions = await sessions();

  // 4. A plain task: one session starts after the Yes.
  await chatSay(page, 'tool: task_transition {"task": "Write the summary", "to": "ready"}');
  out.plainReadback = await page.getByTestId("pending-confirmation").innerText();
  await R.step(page, "readback plain task hands-off starts");
  await page.getByTestId("confirm-yes").click();
  await page.waitForTimeout(4000);
  await R.step(page, "yes plain task one session started");
  out.plainSessions = await sessions();

  // Reload: the conversation keeps every line.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => undefined);
  await R.step(page, "chat after reload");
  out.problems = R.problems(NAME).length;
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
