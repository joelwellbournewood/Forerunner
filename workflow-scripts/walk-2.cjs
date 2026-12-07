// fixup-live-early walk, part 2 (before local midnight in Halifax): Cancel task on the Inbox
// card of "Style the page in styles.css", then B2 on the session that did the planned tasks.
const path = require("node:path");
const fs = require("node:fs");
const R = require(path.resolve("scripts/bench/recorder.cjs"));
const NAME = "fixup-live-early";
const P = "01a24e90-be07-72ed-80e5-bd0ca4f02ced";
const S = "01a24e90-c240-7283-993e-defabc099742";
const OUT = "/tmp/frbench/fixup-live-early/steps/walk-2.json";

(async () => {
  const result = {};
  const ui = JSON.parse(fs.readFileSync("/tmp/frbench/fixup-live-early/bench.json", "utf8")).uiUrl;
  const { browser, context, page } = await R.openApp(NAME, { path: "/inbox" });
  try {
    await R.skipSetup(page);
    await page.goto(`${ui}/inbox`);
    await R.step(page, "B3 Inbox before Cancel task", { waitMs: 1000 });
    const card = page
      .locator("article, li, section, div")
      .filter({ hasText: '"Style the page in styles.css" failed 4 times' })
      .last();
    await card.getByRole("button", { name: "Cancel task", exact: true }).click();
    await page.waitForTimeout(1500);
    // A confirm step, when there is one.
    const confirm = page.getByRole("button", { name: /^Cancel task$|^Cancel it$|^Yes/ });
    if ((await confirm.count()) > 0 && (await confirm.first().isVisible())) {
      result.confirmPressed = await confirm.first().innerText();
      await confirm.first().click().catch(() => undefined);
      await page.waitForTimeout(1500);
    }
    await R.step(page, "B3 Inbox after Cancel task", { waitMs: 500 });
    const tasks = await R.api(NAME, "GET", `/projects/${P}/tasks`);
    result.tasks = tasks.map((t) => ({ title: t.title, status: t.status, updated_at: t.updated_at ?? t.updatedAt }));
    result.cancelledAt = new Date().toISOString();
    await page.goto(`${ui}/projects/${P}/tasks`);
    await R.step(page, "B3 Tasks: one failed, one cancelled, before midnight", { waitMs: 1500 });

    // B2: the session that did both planned tasks, each reviewed by the critic.
    const session = await R.api(NAME, "GET", `/sessions/${S}`);
    result.spent = session.spent;
    const ev = await R.api(NAME, "GET", `/sessions/${S}/events`);
    const list = Array.isArray(ev) ? ev : (ev.events ?? []);
    let detail = 0;
    let line = 0;
    const lines = [];
    for (const e of list) {
      const d = (e.detailCost ?? e.cost)?.chfMicro ?? 0;
      const l = (e.lineCost ?? e.cost)?.chfMicro ?? 0;
      detail += d;
      line += l;
      if (d || l || e.cost?.chfMicro)
        lines.push({
          kind: e.kind ?? e.type,
          text: String(e.text ?? e.summary ?? "").slice(0, 100),
          cost: e.cost?.chfMicro,
          detailCost: e.detailCost?.chfMicro,
          lineCost: e.lineCost?.chfMicro,
        });
    }
    result.detailSum = detail;
    result.lineSum = line;
    result.costLines = lines;
    await page.goto(`${ui}/sessions/${S}`);
    await R.step(page, "B2 session log, Details off", { waitMs: 1500 });
    await page.getByTestId("details-toggle").check();
    result.detailsText = (await R.step(page, "B2 session log, Details on", { waitMs: 1500 }))
      .split("\n")
      .filter((l) => /CHF|[Rr]eview|[Cc]ritic|verdict|approved/.test(l))
      .slice(0, 40);
  } finally {
    await context.close().catch(() => undefined);
    if (browser) await browser.close().catch(() => undefined);
  }
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
