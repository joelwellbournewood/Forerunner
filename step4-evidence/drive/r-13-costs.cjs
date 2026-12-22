// R0-04 step 13: the costs screens with (next to) nothing spent: the month (Home and Settings ->
// Monthly spending cap / plan allowance), the project (Project -> More -> Costs) and the session
// (the session page's spend line). Each screen's CHF figures are read and put beside GET /costs,
// GET /costs?projectId and the cost ledger. On the stand-in the ledger holds the fake models'
// bookkeeping rows (USD/CHF fractions of a cent, no real money), so "0" here means: every screen
// says nothing or less than CHF 0.01 was spent, and no screen shows a figure the ledger does not.
const C = require("./r-common.cjs");
const chf = (t) => [...String(t).matchAll(/(?:CHF\s?-?[0-9][0-9'.,]*|less than CHF 0\.01|under CHF 0\.01|Nothing spent[^.]*)/gi)].map((m) => m[0]);
C.run("r-13-costs", async () => {
  const id = await C.projectId();
  const sid = C.lastId("session");
  const led = C.ledger();
  const all = (await C.get("/costs")).json;
  const proj = (await C.get(`/costs?projectId=${encodeURIComponent(id)}`)).json;
  C.log(`GET /costs: ${JSON.stringify(all).slice(0, 600)}`);
  C.log(`GET /costs?projectId: ${JSON.stringify(proj).slice(0, 600)}`);
  const { page, close } = await C.open();
  const screens = [
    ["r13a-home", "/"],
    ["r13b-settings", "/settings"],
    ["r13c-project-costs", `/projects/${encodeURIComponent(id)}/costs`],
    ["r13d-project-overview", `/projects/${encodeURIComponent(id)}/summary`],
    ...(sid ? [["r13e-session", `/sessions/${encodeURIComponent(sid)}`]] : []),
  ];
  const seen = {};
  for (const [label, url] of screens) {
    await C.goto(page, url);
    await C.sleep(2000);
    const t = await C.mainText(page, 6000);
    seen[label] = chf(t);
    C.log(`${label} ${url}: money words ${JSON.stringify(seen[label])}`);
    if (label === "r13c-project-costs") {
      C.log(`COST TOTAL: "${await C.text(page, "cost-total").catch(() => "(none)")}" | PERIOD: "${await C.text(page, "cost-period").catch(() => "")}" | BY CREDENTIAL: ${JSON.stringify((await page.locator('[data-testid="cost-credential"]').allInnerTexts()).map(C.clean))}`);
    }
    if (label === "r13b-settings") {
      const capRow = page.locator('[data-testid="setting-row"][data-key="human.monthly_cap"]').first();
      C.log(`CAP ROW: ${C.clean(await capRow.innerText().catch(() => ""))}`);
      C.log(`PLAN ALLOWANCE: ${C.clean(await page.getByText(/plan allowance/i).first().innerText({ timeout: 3000 }).catch(() => "(not on the page)")).slice(0, 400)}`);
    }
    await C.both(page, label);
  }
  // Any figure of a cent or more on a costs screen would be more than the ledger holds.
  const big = Object.entries(seen).flatMap(([k, v]) => v.filter((x) => !/^less than|^under/i.test(x) && /CHF\s?0\.0[1-9]|CHF\s?0\.[1-9]|CHF\s?[1-9]/.test(x)).map((x) => `${k}: ${x}`));
  C.log(`ledger CHF ${led.chf} (${led.rows} rows, stand-in bookkeeping); figures of a cent or more seen (budgets and caps included, judge by context): ${JSON.stringify(big)}`);
  await C.stepApi("13-costs");
  await close();
});
