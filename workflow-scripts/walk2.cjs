// Review walk for W8f-left-48: the stand-in's task check orders a step it adds.
const path = require("node:path");
const REPO = process.argv[2];
const N = process.argv[3];
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));

async function main() {
  const made = await R.api(N, "POST", "/projects", { name: "Page", goal: "One page for the team" });
  const pid = made.id;
  const create = await R.api(N, "POST", `/projects/${pid}/tasks`, {
    title: "Create the page",
    outcome: "index.html holds the page",
    riskTier: 0,
    priority: "high",
    specialist: "coder",
  });
  await R.api(N, "POST", `/projects/${pid}/tasks`, {
    title: "Style the page",
    outcome: "styles.css styles the page",
    riskTier: 0,
    specialist: "coder",
    dependsOn: [create.id],
  });
  const { browser, page } = await R.openApp(N);
  await page.goto(new URL(`/projects/${pid}`, page.url()).toString());
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.getByTestId("start-session").first().click();
  const dialog = page.getByTestId("start-session-dialog");
  await dialog.waitFor({ state: "visible", timeout: 15_000 });
  await R.step(page, "order-start-dialog");
  await dialog.getByTestId("confirm-start-session").click();
  await dialog.getByTestId("start-session-notice").waitFor({ state: "visible", timeout: 30_000 });
  console.log("notice:", (await dialog.getByTestId("start-session-notice").innerText()).trim());
  // Wait for the session to end.
  const sessionId = await R.until(
    async () => {
      const list = await R.api(N, "GET", `/projects/${pid}/sessions`).catch(() => null);
      const rows = list?.sessions ?? list?.rows ?? list ?? [];
      const row = Array.isArray(rows) ? rows[0] : null;
      return row?.id ?? null;
    },
    60_000,
    1000,
    "a session row",
  );
  console.log("session", sessionId);
  await R.waitForSession(N, sessionId, 300_000);
  await page.goto(new URL(`/sessions/${sessionId}`, page.url()).toString());
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.getByLabel("Details").check();
  await page.waitForTimeout(1500);
  const text = await R.step(page, "order-details");
  const lines = text.split("\n").filter((l) => /Left out|order of|Check the finished/.test(l));
  console.log("details lines:", JSON.stringify(lines, null, 1));
  await page.goto(new URL("/inbox", page.url()).toString());
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1500);
  const inbox = await R.step(page, "order-card");
  console.log(
    "card lines:",
    JSON.stringify(
      inbox.split("\n").filter((l) => /Page|suggests|Add "|Check the finished|before|Asks/.test(l)),
      null,
      1,
    ),
  );
  await browser.close();
}

main().catch((e) => {
  console.error("WALK FAILED:", e);
  process.exit(1);
});
