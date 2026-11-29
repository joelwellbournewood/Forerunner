// W2: the Tasks tab's lines from the daemon's clause (W8b-left-14) on a project without a repository.
const R = require(process.argv[2]);
const name = "fixup-w8-l4-leftovers-chat";
const out = {};
(async () => {
  const project = await R.api(name, "POST", "/projects", { name: "Hours page", goal: "A page with the opening hours" });
  const pid = project.id;
  out.projectId = pid;
  await R.api(name, "POST", `/projects/${pid}/tasks`, {
    title: "Broken link checker",
    outcome: "links.md lists the links of the page that do not answer",
    acceptanceCriteria: ["links.md exists"],
    specialist: "coder",
  });
  await R.api(name, "POST", `/projects/${pid}/tasks`, {
    title: "Sketch the footer",
    outcome: "footer.md sketches the footer",
    acceptanceCriteria: ["footer.md exists"],
    status: "draft",
    specialist: "writer-marketing",
  });
  const started = await R.startSession(name, pid);
  const sid = started.sessionId ?? started.id;
  if (sid) await R.waitForSession(name, sid, 240_000).catch((e) => (out.waitError = String(e)));
  const tasks = await R.api(name, "GET", `/projects/${pid}/tasks`);
  out.tasks = tasks.map((t) => [t.title, t.status, t.readyClause]);
  const { browser, page } = await R.openApp(name);
  try {
    await page.goto(`${R.bench(name).uiUrl}/projects/${pid}/tasks`);
    await page.waitForTimeout(2000);
    const rowOf = (title) => page.locator('[data-testid="task-row"]', { hasText: title });
    const drafted = rowOf("Sketch the footer");
    await drafted.getByTestId("action-make_ready").click();
    out.makeReady = await page.getByTestId("action-explain").innerText();
    await R.step(page, "w2-make-ready-no-session");
    await page.getByRole("button", { name: /^Cancel$|Close|Keep/ }).first().click().catch(() => page.keyboard.press("Escape"));
    await page.waitForTimeout(500);
    const failed = rowOf("Broken link checker");
    if (await failed.getByTestId("action-try_again").count()) {
      await failed.getByTestId("action-try_again").click();
      out.tryAgain = await page.getByTestId("action-explain").innerText();
      await R.step(page, "w2-try-again-no-session");
      await page.keyboard.press("Escape");
    } else {
      out.failedActions = await failed.innerText();
      await R.step(page, "w2-failed-row");
    }
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(out, null, 2));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
