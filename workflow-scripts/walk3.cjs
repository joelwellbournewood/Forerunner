// Review walk for W8f-left-43: Change in "Which Claude does the work", then Home before the
// answer returns: exactly one answer goes out (the yes), and the preset is changed.
const path = require("node:path");
const REPO = process.argv[2];
const N = process.argv[3];
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));

async function main() {
  const { browser, page } = await R.openApp(N);
  await page.waitForLoadState("networkidle").catch(() => {});
  await R.skipSetup(page);
  const confirms = [];
  page.on("request", (req) => {
    if (/\/confirm$/.test(new URL(req.url()).pathname) && req.method() === "POST")
      confirms.push({ url: new URL(req.url()).pathname, body: req.postData() });
  });
  // The answer to Change is slow: held 4 s in the page before it goes on to the daemon.
  await page.route("**/commands/**/confirm", async (route) => {
    const body = route.request().postData() ?? "";
    if (body.includes('"tap"')) await new Promise((r) => setTimeout(r, 4000));
    await route.continue();
  });
  await page.goto(new URL("/settings", page.url()).toString());
  await page.waitForLoadState("networkidle").catch(() => {});
  const section = page.getByTestId("credential-policy");
  await section.waitFor({ state: "visible", timeout: 20_000 });
  await section.scrollIntoViewIfNeeded();
  const before = await R.api(N, "GET", "/settings").catch(() => null);
  const presets = await section.locator('[data-testid^="credential-preset-"]').evaluateAll((els) =>
    els.map((e) => ({ id: e.getAttribute("data-testid"), checked: !!e.querySelector("input:checked") })),
  );
  console.log("presets:", JSON.stringify(presets));
  const target = presets.find((p) => !p.checked);
  if (!target) throw new Error("no other preset to choose");
  await section.getByTestId(target.id).getByRole("radio").click();
  const panel = section.getByTestId("credential-policy-confirm");
  await panel.waitFor({ state: "visible", timeout: 15_000 });
  await R.step(page, "credential-readback");
  console.log("read-back:", (await panel.innerText()).replace(/\s+/g, " ").trim());
  await panel.getByRole("button", { name: "Change" }).click();
  // Leave Settings at once, before the answer returns.
  await page.getByRole("link", { name: "Home" }).first().click();
  await page.waitForTimeout(7000);
  console.log("confirm requests:", JSON.stringify(confirms));
  await page.goto(new URL("/settings", page.url()).toString());
  await page.waitForLoadState("networkidle").catch(() => {});
  await section.waitFor({ state: "visible", timeout: 20_000 });
  await section.scrollIntoViewIfNeeded();
  await page.waitForTimeout(1000);
  const after = await section.locator('[data-testid^="credential-preset-"]').evaluateAll((els) =>
    els.map((e) => ({ id: e.getAttribute("data-testid"), checked: !!e.querySelector("input:checked") })),
  );
  console.log("presets after:", JSON.stringify(after));
  console.log("chosen now is the target:", after.find((p) => p.checked)?.id === target.id);
  await R.step(page, "credential-after");
  await page.goto(new URL("/inbox", page.url()).toString());
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1000);
  const inbox = await R.step(page, "credential-inbox");
  console.log("inbox Needs you:", inbox.split("\n").filter((l) => /Needs you|Which Claude|approval/i.test(l)));
  void before;
  await browser.close();
}

main().catch((e) => {
  console.error("WALK FAILED:", e);
  process.exit(1);
});
