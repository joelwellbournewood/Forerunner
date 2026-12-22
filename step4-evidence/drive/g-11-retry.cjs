// Gaps pass (21 Dec), gap 2: put needs_human tasks back to Ready from their Inbox card, so the
// Stop kinds can be pressed on a fresh session. The card's "Try again" sets the task ready and
// nothing more (packages/runtime/src/session/findings.ts:38 BLOCKED_FINDINGS_OPTIONS, :620-640
// "revise": needs_human -> ready, "you asked to try again in the Inbox"); no model call happens
// until the next Start. Only the option whose words are exactly "Try again" is pressed
// (InboxPage.tsx:1191-1203 data-testid="option"); a confirm step ("choice-confirm-yes") is pressed
// only when it reads "Yes, try again". G11_TASKS holds the task titles, separated by "|".
// Checks: each task is ready in GET /projects/:id/tasks and the cost ledger has no new row.
const C = require("./r-common.cjs");
C.run("g-11-retry", async () => {
  if (C.PROFILE !== "/home/frp/fr-4-rehearsal2") throw new Error(`wrong profile ${C.PROFILE}`);
  const id = await C.projectId();
  const titles = String(process.env.G11_TASKS || "").split("|").map((s) => s.trim()).filter(Boolean);
  if (!titles.length) throw new Error("G11_TASKS must hold 1+ task titles");
  const { page, close } = await C.open();
  const l0 = C.ledger();
  let n = 0;
  for (const title of titles) {
    n++;
    const t = (await C.tasks(id)).find((x) => x.title === title);
    if (!t) throw new Error(`no task "${title}"`);
    if (t.status === "ready") { C.log(`"${title}" is ready already`); continue; }
    if (t.status !== "needs_human") throw new Error(`"${title}" is ${t.status}, not needs_human`);
    await C.goto(page, "/inbox");
    await C.sleep(1200);
    const cards = page.locator('[data-testid="request"]');
    const count = await cards.count();
    let card = null;
    for (let i = 0; i < count; i++) {
      const head = C.clean(await cards.nth(i).locator('[data-testid="request-title"]').innerText().catch(() => ""));
      if (head.includes(`"${title}"`)) { card = cards.nth(i); C.log(`CARD ${n}: ${C.clean(await card.innerText()).slice(0, 600)}`); break; }
    }
    if (!card) throw new Error(`no Inbox card for "${title}" (${count} cards)`);
    const opts = card.locator('[data-testid="option"]');
    const words = (await opts.allInnerTexts()).map(C.clean);
    C.log(`options: ${JSON.stringify(words)}`);
    const k = words.indexOf("Try again");
    if (k < 0) throw new Error(`card for "${title}" has no "Try again" option`);
    await C.both(page, `g11-card${n}`);
    await opts.nth(k).click();
    C.log(`pressed "Try again" for "${title}" at ${C.utc()}`);
    await C.sleep(600);
    const confirm = card.locator('[data-testid="choice-confirm-yes"]');
    if (await confirm.count()) {
      const cw = C.clean(await confirm.innerText());
      C.log(`confirm step: ${C.clean(await card.locator('[data-testid="choice-confirm"]').innerText().catch(() => ""))} [${cw}]`);
      if (cw !== "Yes, try again") throw new Error(`unexpected confirm "${cw}": not pressed`);
      await confirm.click();
    }
    if (await card.locator('[data-testid="choice-pending"] textarea, [data-testid="choice-pending"] input').count()) throw new Error("the option asks for words: not sent");
    await C.waitTasks(id, (ts) => ts.some((x) => x.title === title && x.status === "ready"), { timeout: 20000, what: `"${title}" ready` });
    C.log(`"${title}" is ready`);
    await C.both(page, `g11-after${n}`);
  }
  const l1 = C.ledger();
  if (l1.rows !== l0.rows) throw new Error(`"Try again" made a model call: ledger rows ${l0.rows} -> ${l1.rows}`);
  C.log(`TASKS: ${JSON.stringify((await C.tasks(id)).map((t) => `${t.title}: ${t.status}`))}`);
  C.log(`ledger rows unchanged: ${l1.rows}`);
  await close();
});
