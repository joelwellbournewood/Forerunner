// Step 4 (R0-03) proof with no app started: connect to up4.sh's Chromium over CDP, load the UI
// built at 037648c9, wait for it to render, take one screenshot; then, in a separate throwaway
// browser context, check lib4's init script with a DUMMY config (no daemon, no token): the shape
// inject.rs sets, frozen and not enumerable, only on the UI origin, and a newer script replaces an
// older one (configurable:true). Run: S4_PROFILE=/home/frp/fr-4smoke S4_RUN=R0-03-proof node 00-proof4.cjs
const lib = require("./lib4.cjs");
const { log } = lib;
(async () => {
  const { browser, page, close } = await lib.open({ requireDaemon: false });
  // Wait on visible state: the React root has rendered something visible.
  await page.waitForFunction(() => {
    const r = document.getElementById("root");
    return !!r && r.innerText.trim().length > 0;
  }, null, { timeout: 30000 });
  log("page url:", page.url(), "| title:", await page.title());
  log("page text (first 300):", (await page.locator("#root").innerText()).replace(/\s+/g, " ").slice(0, 300));
  log("window.__FORERUNNER__ on this page (no daemon.json, so none):", JSON.stringify(await lib.pageDaemon(page)));
  const testids = await page.locator("[data-testid]:visible").evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")).slice(0, 15));
  log("visible data-testids:", testids.join(", ") || "(none)");
  const p = await lib.shot(page, "ui-no-daemon");

  // Injection check in a throwaway context, with dummy values only.
  const ctx = await browser.newContext();
  const dummy = (u) => ({ daemonUrl: u, daemonToken: "dummy-not-a-token", installId: "00000000-0000-4000-8000-000000000000", platform: "linux", shellVersion: "1.0.4" });
  await ctx.addInitScript(lib._injection(dummy("http://127.0.0.1:9")));
  await ctx.addInitScript(lib._injection(dummy("http://127.0.0.1:7"))); // newer one must win
  const pg = await ctx.newPage();
  await pg.route("http://127.0.0.1:7/**", (r) => r.abort());
  await pg.route("http://127.0.0.1:9/**", (r) => r.abort());
  await pg.goto(lib.UI);
  const seen = await pg.evaluate(() => {
    const d = Object.getOwnPropertyDescriptor(window, "__FORERUNNER__");
    const f = window.__FORERUNNER__;
    return {
      keys: f ? Object.keys(f) : null,
      daemonUrl: f?.daemonUrl, platform: f?.platform, shellVersion: f?.shellVersion, installId: f?.installId,
      frozen: f ? Object.isFrozen(f) : null,
      enumerable: d?.enumerable, writable: d?.writable, configurable: d?.configurable,
      inKeys: Object.keys(window).includes("__FORERUNNER__"),
    };
  });
  log("injection on the UI origin:", JSON.stringify(seen));
  await pg.goto("about:blank");
  log("injection on about:blank (another origin):", JSON.stringify(await pg.evaluate(() => typeof window.__FORERUNNER__)));
  await ctx.close();
  const ok = seen.keys?.join(",") === "daemonUrl,daemonToken,installId,platform,shellVersion" && seen.daemonUrl === "http://127.0.0.1:7" && seen.frozen && seen.enumerable === false && seen.writable === false && seen.configurable === true && !seen.inKeys;
  log(ok ? "INJECTION CHECK PASSED" : "INJECTION CHECK FAILED");
  log("screenshot:", p);
  await close();
  process.exit(ok ? 0 : 1);
})().catch((e) => {
  console.error("FAILED:", e.message.split("\n")[0]);
  process.exit(1);
});
