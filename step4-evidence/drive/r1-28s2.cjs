// R1 line 28: the session pages that were still "Loading Forerunner…" in r1-28s.cjs, read again with a
// longer wait; their rows are merged into l28-sessions-details-off.json.
"use strict";
const fs = require("node:fs");
const R = require("./r1-common.cjs");
R.run("r1-28s2", async () => {
  const f = `${R.API}/l28-sessions-details-off.json`;
  const d = JSON.parse(fs.readFileSync(f, "utf8"));
  const { page, close } = await R.open();
  for (const s of d.filter((x) => /Loading Forerunner/.test(x.summary))) {
    await R.goto(page, `/sessions/${encodeURIComponent(s.id)}`);
    for (let i = 0; i < 60 && !(await page.locator('[data-testid="event-row"]').count()); i++) await R.sleep(500);
    await R.sleep(1500);
    s.rows = await page.locator('[data-testid="event-row"]').evaluateAll((ls) => ls.map((l) => ({ seq: Number(l.getAttribute("data-seq")), level: l.getAttribute("data-level"), audience: l.getAttribute("data-audience"), text: l.innerText.replace(/\s+/g, " ").trim() })));
    const main = await R.mainText(page, 1200);
    s.summary = main.slice(0, 600);
    s.spentShown = /Spent of this session's budget CHF (\d+\.\d\d)/.exec(main)?.[1] ?? null;
    R.log(`SESSION ${s.id}: ${s.rows.length} rows, shown ${s.spentShown}`);
    await R.both(page, `l28-07-session-${s.id.slice(0, 13)}`);
  }
  fs.writeFileSync(f, JSON.stringify(d, null, 1));
  await close();
});
