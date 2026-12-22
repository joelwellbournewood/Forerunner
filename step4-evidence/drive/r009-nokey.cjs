// R0-09 part 3: a profile with NO provider variable and no key (frenv-fr-4-nokey.sh). First the
// daemon API must show no saved key (GET /setup credentials all false); if any is saved this
// stops before typing anything. Then: Set up later -> Talk (the conversation outside any project)
// -> "add a task: x" -> record the answer, which must say a key is needed and where. The ledger is
// read before and after (a profile without a key cannot spend).
const C = require("./r-common.cjs");
const LINE = "add a task: x";
C.run("r009-nokey", async () => {
  if (!C.PROFILE.endsWith("/fr-4-nokey")) throw new Error(`wrong profile ${C.PROFILE}`);
  const s = (await C.get("/setup")).json;
  const cred = s?.credentials ?? s?.status?.credentials ?? null;
  C.log(`GET /setup credentials: ${JSON.stringify(cred)} showAssistant ${s?.showAssistant}`);
  if (!cred || typeof cred !== "object") throw new Error("STOP: GET /setup did not say which credentials are saved; typing nothing");
  const saved = Object.entries(cred).filter(([, v]) => v === true).map(([k]) => k);
  if (saved.length) throw new Error(`STOP: a key is saved on fr-4-nokey (${saved.join(", ")}); typing nothing`);
  const h = (await C.get("/health")).json;
  C.log(`GET /health: profile ${h?.profile}, vault ${h?.vaultBackend}, version ${h?.version}`);
  const { page, close } = await C.open();
  await C.goto(page, "/");
  await C.waitVisible(page, "setup-page", { timeout: 60000 });
  C.log(`SETUP PAGE: ${C.clean(await C.text(page, "setup-page")).slice(0, 500)}`);
  await C.both(page, "n01-setup");
  await C.click(page, "setup-later", { expect: { hidden: "setup-page" }, settle: 20000 });
  await C.sleep(2000);
  C.log(`url after Set up later: ${page.url()}`);
  C.log(`AFTER SET UP LATER: ${(await C.mainText(page)).slice(0, 900)}`);
  await C.both(page, "n02-after-setup-later");
  const s2 = (await C.get("/setup")).json;
  C.log(`GET /setup after Set up later: credentials ${JSON.stringify(s2?.credentials ?? null)} showAssistant ${s2?.showAssistant}`);
  const l0 = C.ledger();
  await C.click(page, "talk-open", { expect: { visible: "conversation" } });
  const panel = C.tid(page, "conversation");
  const input = C.tid(page, "conversation-input");
  await input.waitFor({ state: "visible", timeout: 15000 });
  await page.waitForFunction(() => !document.querySelector('[data-testid="conversation-input"]')?.disabled, null, { timeout: 30000 });
  C.log(`TALK PANEL before: ${C.clean(await panel.innerText()).slice(0, 700)}`);
  await C.both(page, "n03-talk-open");
  const agents0 = await C.tid(page, "conversation-agent").count();
  const t0 = Date.now();
  await input.fill(LINE);
  await input.press("Enter");
  C.log(`CHAT SENT: ${LINE}`);
  // An answer: a new agent line, a read-back card or a go-ahead offer; then still for 2 s.
  await page.waitForFunction(
    (n) =>
      document.querySelectorAll('[data-testid="conversation-agent"]').length > n ||
      document.querySelector('[data-testid="conversation"] [data-testid="pending-confirmation"]') ||
      document.querySelector('[data-testid="conversation-offer"]'),
    agents0,
    { timeout: 90000 },
  );
  let last = "";
  for (let i = 0; i < 60; i++) {
    await C.sleep(1000);
    const now = C.clean(await panel.innerText());
    const busy = await page.locator('[data-testid="conversation-waiting"], [data-testid="conversation"] [aria-busy="true"]').count();
    if (now === last && !busy) break;
    last = now;
  }
  C.log(`answer after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const agentLines = await C.tid(page, "conversation-agent").allInnerTexts();
  C.log(`NO-KEY ANSWER (last agent line): ${C.clean(agentLines.at(-1) ?? "(none)")}`);
  const rb = C.tid(page, "pending-confirmation");
  if (await rb.count()) C.log(`READ-BACK shown (not answered): ${C.clean(await rb.last().innerText())}`);
  C.log(`TALK PANEL after: ${C.clean(await panel.innerText()).slice(0, 1500)}`);
  await C.both(page, "n04-answer");
  const l1 = C.ledger();
  C.log(`ledger rows ${l0.rows} -> ${l1.rows}`);
  const answer = C.clean(agentLines.at(-1) ?? "");
  const saysKey = /\b(key|sign[- ]?in|subscription|token|credential)/i.test(answer);
  const saysWhere = /Settings|setup assistant|Accounts and keys/i.test(answer);
  C.log(`answer names a key: ${saysKey}; names where: ${saysWhere}`);
  await C.stepApi("09-nokey");
  await close();
  if (!saysKey || !saysWhere) throw new Error(`the no-key answer does not say a key is needed and where: "${answer}"`);
});
