// Review of w8h-own-devices-rest: a refused start loaded at other routes than '/', as the desktop
// shell reloads at the current route. Usage: node rv-refused.cjs <repo> <C>
const path = require("node:path");
const fs = require("node:fs");
const [repo, C] = process.argv.slice(2);
const R = require(path.join(repo, "scripts/bench/recorder.cjs"));
const OUT = "/tmp/frbench/review-w8h-own-devices-rest/steps/rv-refused-result.json";

(async () => {
  const result = {};
  for (const route of ["/settings", "/inbox", "/costs", "/projects/01a2c3d4-0000-7000-8000-00000000dead"]) {
    const before = R.problems(C).length;
    const { browser, page } = await R.openApp(C, { path: route, profile: false });
    const requests = [];
    page.on("request", (r) => requests.push(new URL(r.url()).pathname));
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    const text = await R.step(page, `refused-at-${route.replace(/\W+/g, "-")}`);
    result[route] = {
      refusedShown: text.includes("This computer points at another person's Forerunner data."),
      hint: text.split("\n").find((l) => l.includes("FORERUNNER_HUMAN")) ?? null,
      daemonReads: [...new Set(requests.filter((p) => !/\.(js|css|ts|tsx|svg|png|woff2?)$/.test(p) && !p.startsWith("/@") && !p.startsWith("/node_modules") && !p.startsWith("/src")))],
      problems: R.problems(C).slice(before).map((p) => `${p.status ?? p.kind} ${p.method ?? ""} ${p.url ?? p.text ?? ""}`),
    };
    await browser.close();
  }
  fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result, null, 1));
})();
