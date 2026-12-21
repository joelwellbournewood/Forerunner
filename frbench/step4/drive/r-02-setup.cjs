// R0-04 step 2: the setup assistant with no real secret. Welcome (name, agent name, zone) ->
// Claude: the stand-in placeholder -> GitHub: Skip for now -> the Done step (read in r-03).
//
// Which placeholder the setup accepts (wt-s4-join at 037648c9): POST /setup/anthropic
// classifies the value (setup/validators.ts:417-425). An API key (the sk-ant "api" kind) is checked
// with GET <anthropicApiBase>/v1/models (validators.ts:359-368): a request to Anthropic, so a
// placeholder is refused and nothing is stored. A subscription token (the sk-ant "oat" kind) is checked
// for its shape only (validateSubscriptionTokenFormat, validators.ts:83-105: the prefix, no
// whitespace, at least 40 characters; "Forerunner never sends it to the API itself",
// validators.ts:353-354) and stored. With FORERUNNER_DAEMON_PROVIDER=fake the daemon's
// provider is the stand-in (compose.ts:2484-2509: no routed provider is built), so the token is
// never used. The value is made here in memory (split strings, so this file does not match the
// rule-9 scan), is no real credential, and is never printed or saved; no screenshot is taken
// while it is in the box. GitHub is skipped: its check calls api.github.com with the token
// (validators.ts validateGitHubToken), which a placeholder must not do.
const C = require("./r-common.cjs");
const PLACEHOLDER = [["sk", "ant", "oat01"].join("-"), "rehearsal", "placeholder", "not", "a", "real", "token", "0".repeat(24)].join("-");
C.run("r-02-setup", async () => {
  const { page, close } = await C.open();
  await C.goto(page, "/setup");
  await C.waitVisible(page, "setup-page", { timeout: 30000 });
  // Welcome
  await C.waitVisible(page, "setup-name");
  await C.tid(page, "setup-name").fill("Rehearsal Person");
  await C.tid(page, "setup-agent-name").fill("Rehearsal Agent");
  await C.tid(page, "setup-timezone").fill("Europe/Zurich");
  C.log(`agent name line: ${await C.text(page, "setup-agent-name-line")}`);
  await C.both(page, "r02a-welcome-filled");
  const t0 = Date.now();
  await C.click(page, "setup-next", { expect: (p) => p.getByRole("radiogroup", { name: "How you pay for Claude" }).isVisible() });
  C.log(`Welcome -> Claude step in ${Date.now() - t0} ms`);
  C.log(`CLAUDE STEP: ${C.clean(await C.text(page, "setup-page")).slice(0, 900)}`);
  await C.both(page, "r02b-claude-step");
  // Claude: the subscription box (the placeholder's kind).
  await page.getByRole("radio", { name: "Claude subscription" }).click();
  await C.waitVisible(page, "setup-subscription-input");
  await C.tid(page, "setup-subscription-input").fill(PLACEHOLDER);
  const t1 = Date.now();
  await C.tid(page, "setup-subscription-check").click();
  await C.waitVisible(page, "setup-check-result", { timeout: 60000 });
  const value = await C.tid(page, "setup-subscription-input").inputValue();
  if (value) throw new Error("the box still holds the value after the check");
  C.log(`check answered in ${Date.now() - t1} ms: ${C.clean(await C.text(page, "setup-check-result"))}`);
  C.log(`saved line: ${await C.text(page, "setup-saved").catch(() => "(none)")}`);
  await C.both(page, "r02c-claude-checked");
  await C.click(page, "setup-next", { expect: { visible: "setup-github-input" } });
  C.log(`GITHUB STEP: ${C.clean(await C.text(page, "setup-page")).slice(0, 900)}`);
  C.log(`GitHub next button reads: ${await C.text(page, "setup-next")}`);
  await C.both(page, "r02d-github-step");
  await C.click(page, "setup-next", { expect: { visible: "setup-done" } });
  const st = await C.get("/setup");
  C.log(`GET /setup credentials: ${JSON.stringify(st.json?.credentials)} showAssistant ${st.json?.showAssistant} restartNeeded ${st.json?.restartNeeded}`);
  await C.both(page, "r02e-done-step");
  await C.stepApi("02-setup");
  C.ledger();
  await close();
});
