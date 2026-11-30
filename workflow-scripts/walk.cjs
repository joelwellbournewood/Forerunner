// w8-own-devices fix-up bench walk: the identity guard on two bench homes, after the claim change.
const R = require("/home/user/Forerunner/.claude/worktrees/wf_318427d6-af4-12/scripts/bench/recorder.cjs");
const phase = process.argv[2];
const A = "fixup-w8-own-devices";
const B = "fixup-w8-own-devices-bob";
const out = {};

async function open(name) {
  const o = await R.openApp(name, { profile: false });
  return { page: o.page ?? o, close: o.close ?? (async () => o.browser?.close()) };
}

(async () => {
  if (phase === "ada") {
    await R.api(A, "POST", "/setup/profile", { name: "Ada" });
    const { page, close } = await open(A);
    await R.skipSetup(page);
    await page.goto(`${R.bench(A).uiUrl}/settings`);
    await R.step(page, "01-ada-settings", { waitMs: 1500 });
    out.me = await R.api(A, "GET", "/me");
    await close();
  } else if (phase === "bob") {
    out.health = (await R.apiRaw(B, "GET", "/health")).body;
    out.profile = await R.apiRaw(B, "POST", "/setup/profile", { name: "Bob" });
    out.projects = await R.apiRaw(B, "GET", "/projects");
    const { page, close } = await open(B);
    await page.waitForTimeout(1500);
    await R.step(page, "02-bob-refused-home", { waitMs: 500 });
    out.homeText = await page.evaluate(() => document.querySelector('[data-testid="identity-refused"]')?.textContent ?? null);
    await page.goto(`${R.bench(B).uiUrl}/settings`);
    await R.step(page, "03-bob-refused-settings", { waitMs: 1500 });
    out.settingsText = await page.evaluate(() => document.querySelector('[data-testid="identity-refused"]')?.textContent ?? null);
    await close();
  } else if (phase === "ada-again") {
    out.me = await R.api(A, "GET", "/me");
    const humans = await R.apiRaw(A, "GET", "/agents");
    out.agents = humans.body;
    const { page, close } = await open(A);
    await page.goto(`${R.bench(A).uiUrl}/settings`);
    await R.step(page, "04-ada-after-bob", { waitMs: 1500 });
    await close();
  }
  console.log(JSON.stringify(out, null, 1).slice(0, 3000));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
