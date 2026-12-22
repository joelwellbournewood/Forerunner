// R2 part B: the setup assistant on the fresh profile /home/frp/fr-4b (route (i)), modelled on
// p0-06-setup.cjs. Welcome (name, agent name, time zone) -> Claude: API key (the real key only) ->
// GitHub: 'Skip for now' (fr-4b gets no GitHub token) -> Done: read every line, press 'Start using
// Forerunner'. Then reads /setup, /me (monthly cap), /health and /sandbox.
//
// Secrets: FORERUNNER_ANTHROPIC_API_KEY is read from this process's environment into memory and
// deleted from process.env at once (no child process inherits it); FORERUNNER_TEST_* and the
// GitHub variables are deleted unread. The key is typed with fill() and never printed, logged or
// saved: every log line goes through lib4's scrub and through hide() (the exact value). No
// screenshot while the key box may hold a value: the box is checked empty before each shot.
"use strict";
const fs = require("node:fs");
const KEY = process.env.FORERUNNER_ANTHROPIC_API_KEY || "";
for (const n of Object.keys(process.env)) if (/^(FORERUNNER_ANTHROPIC|FORERUNNER_TEST|ANTHROPIC|GH_TOKEN|GITHUB_TOKEN)/.test(n)) delete process.env[n];
const R = require("./r2-common.cjs");
if (R.PROF !== "fr-4b") { console.error("REFUSED: r2-setup-4b runs on /home/frp/fr-4b only"); process.exit(2); }
const hide = (s) => {
  let o = String(s ?? "");
  if (KEY) o = o.split(KEY).join("<redacted>");
  return o;
};
const log = (...a) => R.log(hide(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")));
function save(name, obj) {
  const body = hide(JSON.stringify(obj));
  if (KEY && body.includes(KEY)) throw new Error(`refusing to save ${name}: holds a secret`);
  R.saveJson(name, JSON.parse(body));
}
async function boxEmpty(page, id) {
  const v = await R.tid(page, `${id}-input`).inputValue().catch(() => "");
  if (v) throw new Error(`the ${id} box still holds a value: no screenshot, stopping`);
}
async function setupView() {
  const s = await R.get("/setup");
  const j = s.json || {};
  return { status: s.status, credentials: j.credentials, restartNeeded: j.restartNeeded, showAssistant: j.showAssistant, complete: j.complete, name: j.name, agentName: j.agentName, timezone: j.timezone };
}
R.run("r2-setup-4b", async () => {
  if (!KEY) throw new Error("FORERUNNER_ANTHROPIC_API_KEY is not set in this process (name only)");
  log(`ls -d /home/frp/.claude*: ${["/home/frp/.claude", "/home/frp/.claude.json"].filter((p) => fs.existsSync(p)).join(", ") || "none"}`);
  const l0 = R.ledgerShow();
  const { page, close } = await R.open();
  await R.goto(page, "/setup");
  await R.waitVisible(page, "setup-page", { timeout: 60000 });
  const out = { at: new Date().toISOString(), profile: R.PROF, before: await setupView() };
  log(`GET /setup before: ${JSON.stringify(out.before)}`);
  // 1. Welcome
  await R.waitVisible(page, "setup-name", { timeout: 30000 });
  await R.both(page, "b1-setup-01-welcome-empty");
  await R.tid(page, "setup-name").fill("Step Four Tester");
  await R.tid(page, "setup-agent-name").fill("Step Four Agent");
  await R.tid(page, "setup-timezone").fill("Europe/Zurich");
  await R.both(page, "b1-setup-02-welcome-filled");
  await R.click(page, "setup-next", { expect: (p) => p.getByRole("radiogroup", { name: "How you pay for Claude" }).isVisible() });
  out.claudeStep = R.clean(await R.text(page, "setup-page")).slice(0, 900);
  log(`CLAUDE STEP: ${out.claudeStep}`);
  // 2. Claude: API key
  await page.getByRole("radio", { name: "API key" }).click();
  await R.waitVisible(page, "setup-anthropic-input");
  await boxEmpty(page, "setup-anthropic");
  await R.both(page, "b1-setup-03-claude-step");
  const before = (await R.vis(page, "setup-check-result").count()) ? await R.text(page, "setup-check-result") : "";
  await R.tid(page, "setup-anthropic-input").fill(KEY);
  const t0 = Date.now();
  await R.tid(page, "setup-anthropic-check").click();
  log("API KEY: pressed Check and save");
  const changed = await R.waitFor(page, async function resultChanged(p) {
    if (!(await R.vis(p, "setup-check-result").count())) return false;
    const busy = await R.tid(p, "setup-anthropic-check").innerText().catch(() => "");
    if (/Checking/.test(busy)) return false;
    const now = await R.text(p, "setup-check-result");
    return now && now !== before;
  }, 90000);
  await R.sleep(800);
  await boxEmpty(page, "setup-anthropic");
  out.key = {
    changed,
    ms: Date.now() - t0,
    result: hide((await R.vis(page, "setup-check-result").count()) ? await R.text(page, "setup-check-result") : "(no check result shown)"),
    saved: hide((await R.vis(page, "setup-saved").count()) ? await R.text(page, "setup-saved") : "(none)"),
  };
  log(`API KEY: result ${changed ? "changed" : "DID NOT CHANGE"} after ${out.key.ms} ms: RESULT: ${out.key.result} | SAVED LINE: ${out.key.saved}`);
  out.afterKey = await setupView();
  log(`GET /setup after the key: ${JSON.stringify(out.afterKey.credentials)} restartNeeded ${out.afterKey.restartNeeded}`);
  await R.both(page, "b1-setup-04-key-saved");
  // 3. GitHub: skipped (no token on fr-4b)
  await R.click(page, "setup-next", { expect: { visible: "setup-github-input" } });
  out.githubStep = R.clean(await R.text(page, "setup-page")).slice(0, 900);
  log(`GITHUB STEP: ${out.githubStep}`);
  out.githubNext = await R.text(page, "setup-next");
  log(`GitHub step next button reads: ${out.githubNext}`);
  if (!/Skip for now/.test(out.githubNext)) throw new Error(`GitHub step button reads '${out.githubNext}', not 'Skip for now': a token is already there?`);
  await R.both(page, "b1-setup-05-github-step");
  await R.click(page, "setup-next", { expect: { visible: "setup-done" } });
  await R.sleep(1500);
  out.done = R.clean(await R.text(page, "setup-done")).slice(0, 1500);
  log(`DONE STEP: ${out.done}`);
  await R.both(page, "b1-setup-06-done");
  await R.click(page, "setup-finish", { expect: async (p) => !(await R.vis(p, "setup-done").count()) });
  await R.sleep(4000);
  out.afterFinishUrl = page.url().replace(/token=[^&#]*/g, "token=<hidden>");
  out.afterFinish = R.clean(await page.locator("body").innerText()).slice(0, 900);
  log(`AFTER FINISH (${out.afterFinishUrl}): ${out.afterFinish}`);
  await R.both(page, "b1-setup-07-after-finish");
  out.setupAfter = await setupView();
  out.me = (await R.get("/me")).json;
  out.health = (await R.get("/health")).json;
  out.sandbox = (await R.get("/sandbox")).json;
  log(`GET /setup after: ${JSON.stringify(out.setupAfter)}`);
  log(`GET /me monthlyCap ${JSON.stringify(out.me?.monthlyCap ?? null)} sessionCapDefault ${JSON.stringify(out.me?.sessionCapDefault ?? null)}`);
  log(`GET /sandbox ${R.clean(JSON.stringify(out.sandbox)).slice(0, 600)}`);
  const l1 = R.ledgerShow();
  out.ledger_rows_before = l0.rows;
  out.ledger_rows_after = l1.rows;
  log(`ledger rows ${l0.rows} -> ${l1.rows}`);
  save("b1-setup-4b", out);
  await close();
});
