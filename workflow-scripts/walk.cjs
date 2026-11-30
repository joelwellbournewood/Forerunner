// fixup-w8f-start-money bench re-walk: the stopped bar's month's cap sentence before
// "Continue where it stopped" (B1), stand-in model only.
const path = require("node:path");
const R = require(path.join(process.argv[2], "scripts/bench/recorder.cjs"));
const NAME = "fixup-w8f-start-money";
const PAUSE =
  "This month's cap has CHF 1.60 left: the work pauses there until you raise the cap or the month ends.";

(async () => {
  const out = { checks: [] };
  const check = (name, ok, detail) => {
    out.checks.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`);
  };
  const agents = await R.api(NAME, "GET", "/agents");
  const agentId = agents[0].id;
  const project = await R.api(NAME, "POST", "/projects", {
    name: "Garden club",
    goal: "A small page for the garden club",
  });
  for (const title of ["Write the about page in about.md", "Write the FAQ in faq.md"])
    await R.api(NAME, "POST", `/projects/${project.id}/tasks`, {
      title,
      outcome: `${title.split(" in ")[1]} exists`,
      riskTier: 0,
      status: "ready",
    });
  // The month's cap as Settings sets it: CHF 1.60.
  const set = await R.api(NAME, "POST", "/commands/execute", {
    commands: [{ name: "budget.set", params: { scope: "month", amountChf: 1.6 } }],
    source: "ui",
  });
  if (set.status === "pending")
    await R.api(NAME, "POST", `/commands/${set.pendingId}/confirm`, { answer: "device" });
  const before = await R.api(NAME, "GET", "/kill");
  check("GET /kill while sessions run says nothing", before.monthPause === null, JSON.stringify(before));
  // A start that names no budget: not refused; its answer says the pause.
  const started = await R.api(NAME, "POST", "/sessions", {
    agentId,
    projectId: project.id,
    trigger: "manual",
  });
  check("POST /sessions without a budget answers the pause", started.monthPause === PAUSE, started.monthPause);
  await R.api(NAME, "POST", "/kill", { scope: "all", reason: "stop all from the UI" });
  const stopped = await R.api(NAME, "GET", "/kill");
  check(
    "GET /kill after Stop all names the project and the pause",
    stopped.killActive && stopped.stoppedProjects.includes(project.id) && stopped.monthPause === PAUSE,
    JSON.stringify(stopped),
  );
  const { browser, page } = await R.openApp(NAME);
  await page.goto(`${R.bench ? "" : ""}${page.url().split("#")[0]}`);
  const bar = page.getByTestId("kill-banner");
  await bar.waitFor({ timeout: 20_000 });
  const said = page.getByTestId("kill-month-pause");
  await said.waitFor({ timeout: 20_000 });
  const text = await said.textContent();
  check("the stopped bar says the cap before the press", text === PAUSE, text);
  const sessionsBefore = (await R.api(NAME, "GET", `/sessions?projectId=${project.id}`)).length;
  await R.step(page, "fx-01-stopped-bar-says-the-cap");
  await page.getByTestId("kill-continue").click();
  await page.getByTestId("kill-banner").waitFor({ state: "detached", timeout: 20_000 });
  await R.until(
    async () => (await R.api(NAME, "GET", `/sessions?projectId=${project.id}`)).length > sessionsBefore,
    30_000,
    1000,
    "Continue's session",
  );
  check("Continue still starts a session (not refused)", true, "");
  await R.step(page, "fx-02-after-continue", { waitMs: 1500 });
  // Stop all again and raise the cap: the bar no longer says it.
  await R.api(NAME, "POST", "/kill", { scope: "all", reason: "stop all from the UI" });
  const raise = await R.api(NAME, "POST", "/commands/execute", {
    commands: [{ name: "budget.set", params: { scope: "month", amountChf: 80 } }],
    source: "ui",
  });
  if (raise.status === "pending")
    await R.api(NAME, "POST", `/commands/${raise.pendingId}/confirm`, { answer: "device" });
  await page.reload();
  await page.getByTestId("kill-banner").waitFor({ timeout: 20_000 });
  await page.waitForTimeout(2000);
  const after = await page.getByTestId("kill-month-pause").count();
  check("with the cap raised the bar says nothing of it", after === 0, String(after));
  await R.step(page, "fx-03-stopped-bar-cap-raised");
  await R.api(NAME, "POST", "/kill/resume", {});
  require("node:fs").writeFileSync(
    path.join("/tmp/frbench", NAME, "steps", "fixup-walk.json"),
    JSON.stringify(out, null, 2),
  );
  await browser.close();
  process.exit(out.checks.every((c) => c.ok) ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(2);
});
