// R0-04 step 7: a plan through chat and the plan card. On the stand-in (an echo provider that
// answers "Echo: <last message>") the project's intake plan cannot be read, so the plan card is
// expected to be out of reach: this driver presses the intake banner's "Try again", asks for a
// plan in chat, looks for the plan card on the project page and in the Inbox, and writes down
// what it saw (exit 5 = not reachable on the stand-in).
const C = require("./r-common.cjs");
C.run("r-07-plan", async () => {
  const id = await C.projectId();
  const { page, close } = await C.open();
  await C.goto(page, `/projects/${encodeURIComponent(id)}`);
  await C.sleep(1500);
  const banner = page.locator('[data-testid="intake-banner"]').first();
  const l0 = C.ledger();
  const d0 = C.daemonLogLines();
  C.log(`BANNER BEFORE: state ${await banner.getAttribute("data-state").catch(() => null)}: ${C.clean(await banner.innerText().catch(() => "(none)"))}`);
  await C.both(page, "r07a-banner-before");
  if ((await page.locator('[data-testid="intake-retry"]').count()) > 0) {
    const t0 = Date.now();
    await page.locator('[data-testid="intake-retry"]').first().click();
    C.log("clicked intake-retry (Try again)");
    // State wait: the banner leaves "failed" (drafting) and settles again, or a plan card shows.
    await C.waitFor(page, async (p) => (await p.locator('[data-testid="intake-banner"][data-state="failed"]').count()) === 0, 15000);
    const settled = await C.waitFor(
      page,
      async (p) => (await p.locator('[data-testid="intake-banner"][data-state="failed"], [data-testid="intake-retry-error"], [data-testid="intake-card"], [data-testid="option"]').count()) > 0,
      120000,
    );
    C.log(`after Try again (${((Date.now() - t0) / 1000).toFixed(1)} s, settled ${settled}): ${C.clean(await banner.innerText().catch(() => "(no banner)"))}`);
    await C.both(page, "r07b-after-try-again");
  } else C.log("no intake-retry button on the page");
  const l1 = C.ledger();
  C.log(`ledger rows ${l0.rows} -> ${l1.rows} (Try again asks the stand-in model again); daemon-shell.log lines ${d0} -> ${C.daemonLogLines()}`);
  // Ask for a plan in chat.
  const r = await C.chat(page, id, "Please make a plan for this project", { timeout: 60000, label: "r07c-chat-plan" });
  C.log(`CHAT ANSWER (plan request): ${r.after}`);
  let l2 = C.ledger();
  C.log(`ledger rows ${l1.rows} -> ${l2.rows} after the chat line`);
  // The chat offers a stronger model ("This needs a stronger model: about CHF ... Go ahead?"): on
  // the stand-in that is fake-sonnet (no real money), so press Go ahead and see what comes back.
  const go = page.locator('[data-testid="chat-go-ahead"]').last();
  if ((await go.count()) > 0) {
    C.log(`OFFER: ${C.clean(await page.locator('[data-testid="chat-offer"]').last().innerText().catch(() => ""))}`);
    const n0 = await page.locator('[data-testid="chat-agent"]').count();
    await go.click();
    C.log("clicked chat-go-ahead (Go ahead)");
    await C.waitFor(page, async (p) => (await p.locator('[data-testid="chat-agent"]').count()) > n0 && (await p.locator('[data-testid="chat-waiting"]').count()) === 0, 90000);
    await C.sleep(1500);
    C.log(`GO AHEAD ANSWER: ${C.clean(await page.locator('[data-testid="chat-agent"]').last().innerText().catch(() => ""))}`);
    await C.both(page, "r07c2-chat-go-ahead");
    const l3 = C.ledger();
    C.log(`ledger rows ${l2.rows} -> ${l3.rows} after Go ahead`);
    l2 = l3;
  } else C.log("no Go ahead offer in the chat");
  // Look for the plan card: on the project page (options with "Approve and start") and in the Inbox.
  await C.goto(page, `/projects/${encodeURIComponent(id)}`);
  await C.sleep(1500);
  const optsHere = await page.locator('[data-testid="option"]').allInnerTexts().catch(() => []);
  await C.goto(page, "/inbox");
  await C.sleep(1500);
  const cards = await page.locator('[data-testid="intake-card"]').count();
  const opts = await page.locator('[data-testid="option"]').allInnerTexts().catch(() => []);
  C.log(`INBOX: intake-card ${cards}, options ${JSON.stringify(opts.map(C.clean))}; project page options ${JSON.stringify(optsHere.map(C.clean))}`);
  C.log(`INBOX TEXT: ${await C.mainText(page, 1200)}`);
  await C.both(page, "r07d-inbox");
  await C.stepApi("07-plan");
  await close();
  if (cards === 0 && !opts.concat(optsHere).some((t) => /Approve/i.test(t))) {
    throw new C.NotReachable("no plan card: the stand-in echoes the brief ('Echo: ...'), so the intake reply is not a JSON plan and the banner reads 'Planning failed: Claude's plan could not be read'");
  }
});
