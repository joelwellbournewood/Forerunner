// w8i-words-nc walk: a queued start's Overview (375 px and desktop), a refused card in the Inbox,
// a session that spent nothing. Usage: node walk67.cjs <bench> <label>
"use strict";
const R = require("/home/user/Forerunner/.claude/worktrees/wf_79365c51-005-1/scripts/bench/recorder.cjs");
const NAME = process.argv[2];
const LABEL = process.argv[3] || "before";
const enc = encodeURIComponent;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const me = await R.api(NAME, "GET", "/me");
  const agents = await R.api(NAME, "GET", "/agents").catch(() => null);
  const agentId = me.agentId ?? me.agent?.id ?? (Array.isArray(agents) ? agents[0]?.id : null);
  const stamp = new Date().toISOString().slice(11, 19);
  const a = await R.api(NAME, "POST", "/projects", { name: `Garden ${LABEL} ${stamp}`, goal: "A garden page" });
  const b = await R.api(NAME, "POST", "/projects", { name: `Bird notes ${LABEL} ${stamp}`, goal: "Bird notes" });
  for (const p of [a, b])
    for (const t of ["Create the page skeleton in index.html", "Style the page in styles.css"])
      await R.api(NAME, "POST", `/projects/${enc(p.id)}/tasks`, {
        title: t,
        outcome: `${t} done`,
        acceptanceCriteria: ["it exists"],
        budgetUsdMicro: 500_000,
      });
  const startA = await R.api(NAME, "POST", "/sessions", { agentId, projectId: a.id, budgetUsdMicro: 2_000_000 });
  console.log("start A", JSON.stringify(startA).slice(0, 300));
  await sleep(1500);
  const startB = await R.api(NAME, "POST", "/sessions", { agentId, projectId: b.id, budgetUsdMicro: 2_000_000 });
  console.log("start B", JSON.stringify(startB).slice(0, 300));
  const { browser, page } = await R.openApp(NAME, { viewport: { width: 375, height: 900 } });
  try {
    await page.goto(`${R.bench(NAME).uiUrl}/`);
    await page.waitForTimeout(1500);
    const later = page.getByRole("button", { name: "Set up later" });
    if (await later.count()) {
      await later.first().click();
      await page.waitForTimeout(800);
    }
    await page.goto(`${R.bench(NAME).uiUrl}/projects/${enc(b.id)}/summary`);
    await page.waitForTimeout(2500);
    await R.step(page, `${LABEL}-queued-overview-375`);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(1000);
    await R.step(page, `${LABEL}-queued-overview-1280`);
    // The refused card: two cards for the same change; the second Yes has nothing left to do.
    for (let i = 0; i < 2; i++) {
      const asked = await R.api(NAME, "POST", "/commands/execute", {
        commands: [{ name: "settings.set", params: { key: "merge_mode", value: "after_review", project: a.id } }],
        wordsUsed: "Settings: Who merges accepted work to Merge automatically after review",
        source: "ui",
        projectId: a.id,
      });
      console.log("asked", asked.status);
    }
    const inbox = await R.api(NAME, "GET", `/inbox?humanId=${enc(me.id)}`).catch(() => R.api(NAME, "GET", "/inbox"));
    const cards = inbox.requests.filter((r) => r.projectId === a.id && r.status === "open");
    console.log("cards", cards.length);
    if (cards[0]) await R.api(NAME, "POST", `/requests/${enc(cards[0].id)}/answer`, { version: cards[0].version, answer: "Yes" });
    await page.goto(`${R.bench(NAME).uiUrl}/inbox`);
    await page.waitForTimeout(2000);
    const card = page.locator('[data-testid="request"]').first();
    const yes = card.getByRole("button", { name: /^Yes$/ });
    if (await yes.count()) {
      await yes.first().click();
      await page.waitForTimeout(2500);
    } else console.log("no Yes button found");
    await R.step(page, `${LABEL}-refused-card-inbox`);
    // W8e-left-73: a session stopped before it spent anything: its page's meter and its row.
    await R.api(NAME, "POST", `/projects/${enc(b.id)}/continuation/cancel`, {}).catch(() => undefined);
    const c = await R.api(NAME, "POST", "/projects", { name: `Quiet ${LABEL} ${stamp}`, goal: "Nothing yet" });
    await R.api(NAME, "POST", `/projects/${enc(c.id)}/tasks`, {
      title: "Write the notes page",
      outcome: "Notes page done",
      acceptanceCriteria: ["it exists"],
      budgetUsdMicro: 500_000,
    });
    for (let i = 0; i < 60; i++) {
      const running = await R.api(NAME, "GET", "/running");
      if (!running.length) break;
      await sleep(2000);
    }
    const startC = await R.api(NAME, "POST", "/sessions", { agentId, projectId: c.id, budgetUsdMicro: 5_000_000 });
    const sid = startC.session?.id;
    console.log("start C", startC.result, sid);
    if (sid) {
      await R.api(NAME, "POST", `/sessions/${enc(sid)}/stop`, {}).catch((e) => console.log("stop", String(e).slice(0, 200)));
      await sleep(3000);
      const sess = await R.api(NAME, "GET", `/sessions/${enc(sid)}`);
      console.log("C spent", JSON.stringify(sess.spent), sess.status);
      for (const w of [375, 1280]) {
        await page.setViewportSize({ width: w, height: 900 });
        await page.goto(`${R.bench(NAME).uiUrl}/sessions/${enc(sid)}`);
        await page.waitForTimeout(2000);
        await R.step(page, `${LABEL}-zero-spend-session-${w}`);
      }
      await page.goto(`${R.bench(NAME).uiUrl}/projects/${enc(c.id)}/sessions`);
      await page.waitForTimeout(2000);
      await R.step(page, `${LABEL}-zero-spend-sessions-tab`);
    }
    // Stop both, so the walk leaves nothing running.
    await R.api(NAME, "POST", `/projects/${enc(b.id)}/continuation/cancel`, {}).catch(() => undefined);
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify({ a: a.id, b: b.id }));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
