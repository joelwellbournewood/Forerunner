// Review of w8h-own-devices-rest: a session on the person's other computer, seen then gone, seen
// from this computer's app as a person. Usage: node rv-elsewhere.cjs <repo> <A> <B> <phase>
const path = require("node:path");
const fs = require("node:fs");
const [repo, A, B, phase] = process.argv.slice(2);
const R = require(path.join(repo, "scripts/bench/recorder.cjs"));
const OUT = "/tmp/frbench/review-w8h-own-devices-rest/steps/rv-elsewhere-result.json";
const enc = encodeURIComponent;
const TITLE = "Write the menu page in menu.md";

async function withPage(url, fn) {
  const { browser, page } = await R.openApp(A, { path: url });
  try {
    await page.waitForTimeout(2500);
    return await fn(page);
  } finally {
    await browser.close();
  }
}

async function main() {
  const result = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : {};
  if (phase === "start") {
    const project = await R.api(A, "POST", "/projects", { name: "Menu site", goal: "Menus that work" });
    await R.api(A, "POST", `/projects/${enc(project.id)}/tasks`, {
      title: TITLE,
      outcome: "menu.md lists the dishes",
      acceptanceCriteria: [],
      riskTier: 1,
      priority: "medium",
      status: "ready",
      specialist: "coder",
    });
    const started = await R.startSession(B, project.id, "pressed Start on the other computer");
    const sid = started.session?.id;
    await R.until(
      async () => {
        const s = await R.api(B, "GET", `/sessions/${enc(sid)}`);
        return s.status === "running" && s.currentTask ? s : null;
      },
      60_000,
      1000,
      "B's task to start",
    );
    result.projectId = project.id;
    result.sessionId = sid;
  }
  const projectId = result.projectId;
  const sid = result.sessionId;
  if (phase === "seen" || phase === "gone") {
    const tag = phase;
    // Home: the block and the run bar.
    await withPage("/", async (page) => {
      result[`${tag}Home`] = await R.step(page, `${tag}-home`);
      await page.getByTestId("run-stop").first().click();
      await page.waitForTimeout(500);
      result[`${tag}Menu`] = await page.getByTestId("run-stop-menu").innerText();
      result[`${tag}MenuItems`] = await page
        .getByTestId("run-stop-menu")
        .locator("[data-testid]")
        .evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
      result[`${tag}StopTitle`] = await page.getByTestId("run-stop").first().getAttribute("title");
      await R.step(page, `${tag}-run-bar-stop-menu`);
      // From the bar to the session page, as a person clicks the words.
      await page.keyboard.press("Escape");
      await page.getByTestId("run-text").first().click();
      await page.waitForTimeout(2500);
      result[`${tag}SessionUrl`] = page.url();
      result[`${tag}Session`] = await R.step(page, `${tag}-session-page-from-bar`);
      result[`${tag}SessionButtons`] = await page
        .getByTestId("session-header")
        .locator("button")
        .allInnerTexts();
    });
    await withPage(`/projects/${enc(projectId)}/sessions`, async (page) => {
      result[`${tag}Sessions`] = await R.step(page, `${tag}-sessions-tab`);
      result[`${tag}Pulse`] = await page
        .locator('[data-testid="session-row-working"] .animate-pulse')
        .count();
    });
    await withPage(`/projects/${enc(projectId)}`, async (page) => {
      result[`${tag}Overview`] = await R.step(page, `${tag}-project-overview`);
      result[`${tag}OpenLabel`] = await page
        .getByTestId("open-running-session")
        .allInnerTexts()
        .catch(() => null);
    });
    await withPage(`/projects/${enc(projectId)}/tasks`, async (page) => {
      result[`${tag}Tasks`] = await R.step(page, `${tag}-project-tasks`);
    });
    result[`${tag}Api`] = {
      running: (await R.api(A, "GET", "/running")).map((r) => ({
        text: r.text,
        stop: r.stop,
        explain: r.explain,
        elsewhere: r.elsewhere,
      })),
      session: await R.api(A, "GET", `/sessions/${enc(sid)}`).then((s) => ({
        status: s.status,
        statusText: s.statusText,
        elsewhere: s.elsewhere,
      })),
      card: await R.api(A, "GET", `/projects/${enc(projectId)}`).then((p) => ({
        working: p.working,
        statusLine: p.statusLine,
      })),
    };
    // Stop sent anyway (an old page, the phone): refused with the same sentence, nothing ends.
    result[`${tag}StopRoute`] = await R.apiRaw(A, "POST", `/sessions/${enc(sid)}/stop`, {}).then(
      (r) => ({ status: r.status, body: r.body }),
    );
  }
  if (phase === "chat") {
    const me = await R.api(A, "GET", "/me");
    const before = R.modelCalls(A).length;
    await withPage(`/projects/${enc(projectId)}/chat`, async (page) => {
      const box = page.getByRole("textbox").first();
      await box.fill("What is running now?");
      await box.press("Enter");
      await page.waitForTimeout(6000);
      result.chat = await R.step(page, "gone-chat-what-runs-now");
    });
    const calls = R.modelCalls(A).slice(before);
    const facts = calls.map((c) => JSON.stringify(c.messages || c.system || "")).find((m) => m.includes("# Working now"))
      ?? calls.map((c) => JSON.stringify(c)).find((m) => m.includes("# Working now"));
    const idx = facts ? facts.indexOf("# Working now") : -1;
    result.chatWorkingNow = idx >= 0 ? facts.slice(idx, idx + 600) : null;
    result.chatMe = me.id;
  }
  fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
