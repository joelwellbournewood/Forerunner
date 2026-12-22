// Step 4 R0-06 (paid set-up, 21 Dec) on the paid profile /home/frp/fr-4 (S4_PROFILE), run label
// S4_RUN=r0: the setup assistant with the real key and the test token.
// Welcome (name, agent name, time zone) -> Claude: API key; the wrong key 'wrong-key-for-step4'
// (read the sentence), then the real key -> GitHub: the wrong token 'wrong-token-for-step4' (read
// the sentence), then the test token. Stops on the GitHub step (R0-07's driver reads Done).
//
// Secrets: FORERUNNER_ANTHROPIC_API_KEY and FORERUNNER_TEST_GITHUB_TOKEN are read from this
// process's environment into memory and deleted from process.env at once (so no child process,
// e.g. the real-window `import`, inherits them). They are typed into the boxes with fill() and
// never printed, logged or saved: every log line goes through lib4's scrub (key/token shapes) and
// through hide() below (the exact values). No screenshot is taken while a box may hold a value: the
// box is checked empty (the page clears it on submit, SetupPage.tsx SecretBox) before each shot.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const KEY = process.env.FORERUNNER_ANTHROPIC_API_KEY || "";
const TOKEN = process.env.FORERUNNER_TEST_GITHUB_TOKEN || "";
for (const n of Object.keys(process.env)) if (/^(FORERUNNER_ANTHROPIC|FORERUNNER_TEST|ANTHROPIC|GH_TOKEN|GITHUB_TOKEN)/.test(n)) delete process.env[n];
const C = require("./r-common.cjs");
if (C.PROFILE !== "/home/frp/fr-4") { console.error("REFUSED: p0-06 runs on /home/frp/fr-4 only"); process.exit(2); }
const hide = (s) => {
  let o = String(s ?? "");
  for (const v of [KEY, TOKEN]) if (v) o = o.split(v).join("<redacted>");
  return o;
};
const log = (...a) => C.log(hide(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")));
const API = "/tmp/frbench/step4/api/r0";
fs.mkdirSync(API, { recursive: true });
function saveJson(name, obj) {
  const f = path.join(API, `${name}.json`);
  const body = hide(JSON.stringify(obj, null, 2));
  if ((KEY && body.includes(KEY)) || (TOKEN && body.includes(TOKEN))) throw new Error(`refusing to save ${name}: holds a secret`);
  fs.writeFileSync(f, `${body}\n`);
  log(`saved ${f}`);
}
async function boxEmpty(page, id) {
  const v = await C.tid(page, `${id}-input`).inputValue().catch(() => "");
  if (v) throw new Error(`the ${id} box still holds a value: no screenshot, stopping`);
}
async function setupView() {
  const s = await C.get("/setup");
  const j = s.json || {};
  return { status: s.status, credentials: j.credentials, restartNeeded: j.restartNeeded, showAssistant: j.showAssistant, complete: j.complete, name: j.name, agentName: j.agentName, timezone: j.timezone };
}
// Type a value into a SecretBox and press its check; wait for the check result to change (or
// appear). Returns the result box text, the saved line and the box state.
async function check(page, id, value, label, { timeout = 90000 } = {}) {
  const before = (await C.vis(page, "setup-check-result").count()) ? await C.text(page, "setup-check-result") : "";
  const savedBefore = (await C.vis(page, "setup-saved").count()) ? await C.text(page, "setup-saved") : "";
  await C.waitVisible(page, `${id}-input`);
  await C.tid(page, `${id}-input`).fill(value);
  const t0 = Date.now();
  await C.tid(page, `${id}-check`).click();
  log(`${label}: pressed Check and save`);
  const changed = await C.waitFor(page, async function resultChanged(p) {
    if (!(await C.vis(p, "setup-check-result").count())) return false;
    const busy = await C.tid(p, `${id}-check`).innerText().catch(() => "");
    if (/Checking/.test(busy)) return false;
    const now = await C.text(p, "setup-check-result");
    return now && now !== before;
  }, timeout);
  const ms = Date.now() - t0;
  await C.sleep(800);
  await boxEmpty(page, id);
  const result = (await C.vis(page, "setup-check-result").count()) ? await C.text(page, "setup-check-result") : "(no check result shown)";
  const saved = (await C.vis(page, "setup-saved").count()) ? await C.text(page, "setup-saved") : "(none)";
  const repos = (await C.vis(page, "setup-github-repos").count()) ? await C.text(page, "setup-github-repos") : null;
  const hint = C.clean(await page.locator(`[data-testid="${id}-input"]`).locator("xpath=../..").locator("p.text-xs").allInnerTexts().catch(() => [])).slice(0, 400);
  log(`${label}: result ${changed ? "changed" : "DID NOT CHANGE"} after ${ms} ms`);
  log(`${label}: RESULT: ${result}`);
  log(`${label}: SAVED LINE: ${saved}${savedBefore && savedBefore !== saved ? ` (before: ${savedBefore})` : ""}`);
  if (repos) log(`${label}: REPOS: ${repos}`);
  if (hint) log(`${label}: HINT: ${hint}`);
  return { changed, ms, result, saved, repos, hint };
}
C.run("p0-06-setup", async () => {
  if (!KEY || !TOKEN) throw new Error("FORERUNNER_ANTHROPIC_API_KEY or FORERUNNER_TEST_GITHUB_TOKEN is not set in this process (names only)");
  log(`ls -d /home/frp/.claude*: ${["/home/frp/.claude", "/home/frp/.claude.json"].filter((p) => fs.existsSync(p)).join(", ") || "none"}`);
  const { page, close } = await C.open();
  await C.goto(page, "/setup");
  await C.waitVisible(page, "setup-page", { timeout: 60000 });
  const out = { at: new Date().toISOString(), profile: C.PROFILE, before: await setupView() };
  log(`GET /setup before: ${JSON.stringify(out.before)}`);
  // 1. Welcome
  await C.waitVisible(page, "setup-name", { timeout: 30000 });
  await C.both(page, "setup-01-welcome-empty");
  await C.tid(page, "setup-name").fill("Step Four Tester");
  await C.tid(page, "setup-agent-name").fill("Step Four Agent");
  await C.tid(page, "setup-timezone").fill("Europe/Zurich");
  out.agentNameLine = await C.text(page, "setup-agent-name-line");
  log(`agent name line: ${out.agentNameLine}`);
  await C.both(page, "setup-02-welcome-filled");
  await C.click(page, "setup-next", { expect: (p) => p.getByRole("radiogroup", { name: "How you pay for Claude" }).isVisible() });
  log(`CLAUDE STEP: ${C.clean(await C.text(page, "setup-page")).slice(0, 900)}`);
  // 2. Claude: API key
  await page.getByRole("radio", { name: "API key" }).click();
  await C.waitVisible(page, "setup-anthropic-input");
  await C.both(page, "setup-03-claude-step");
  out.wrongKey = await check(page, "setup-anthropic", "wrong-key-for-step4", "WRONG KEY");
  await C.both(page, "setup-04-wrong-key");
  out.afterWrongKey = await setupView();
  log(`GET /setup after the wrong key: ${JSON.stringify(out.afterWrongKey.credentials)}`);
  out.realKey = await check(page, "setup-anthropic", KEY, "REAL KEY");
  out.afterRealKey = await setupView();
  log(`GET /setup after the real key: ${JSON.stringify(out.afterRealKey.credentials)} restartNeeded ${out.afterRealKey.restartNeeded}`);
  await C.both(page, "setup-05-key-saved");
  // 3. GitHub
  await C.click(page, "setup-next", { expect: { visible: "setup-github-input" } });
  log(`GITHUB STEP: ${C.clean(await C.text(page, "setup-page")).slice(0, 900)}`);
  await C.both(page, "setup-06-github-step");
  out.wrongToken = await check(page, "setup-github", "wrong-token-for-step4", "WRONG TOKEN");
  await C.both(page, "setup-07-wrong-token");
  out.afterWrongToken = await setupView();
  log(`GET /setup after the wrong token: ${JSON.stringify(out.afterWrongToken.credentials)}`);
  out.realToken = await check(page, "setup-github", TOKEN, "TEST TOKEN", { timeout: 120000 });
  out.afterRealToken = await setupView();
  log(`GET /setup after the test token: ${JSON.stringify(out.afterRealToken.credentials)} restartNeeded ${out.afterRealToken.restartNeeded}`);
  await C.both(page, "setup-08-token-saved");
  out.githubNext = await C.text(page, "setup-next");
  log(`GitHub step next button reads: ${out.githubNext}`);
  saveJson("setup-r0-06", out);
  await close();
});
