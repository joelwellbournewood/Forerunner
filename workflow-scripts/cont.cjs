// Continue a paused-at-its-budget task from the Inbox after the rate moved.
const path = require("node:path");
const fs = require("node:fs");
const REPO = process.env.REPO_ROOT;
const R = require(path.join(REPO, "scripts/bench/recorder.cjs"));
const name = process.argv[2];
const label = process.argv[3] ?? "cont";
const out = { label };
const ui = () => R.bench(name).uiUrl;

(async () => {
  const { browser, page } = await R.openApp(name);
  try {
    await R.skipSetup(page).catch(() => undefined);
    const cranes = (await R.api(name, "GET", "/projects")).find((p) => p.name === "Cranes");
    const before = await R.api(name, "GET", `/projects/${cranes.id}/tasks`);
    out.before = before.map((t) => ({ title: t.title, status: t.status, budget: t.budget, spent: t.spent }));
    await page.goto(`${ui()}/projects/${cranes.id}/tasks`);
    await page.waitForTimeout(2500);
    const tt = await R.step(page, `${label}-tasks-before`);
    out.tasksBefore = tt.split("\n").filter((l) => /CHF/.test(l)).slice(0, 6);
    await page.goto(`${ui()}/inbox`);
    await page.waitForTimeout(2500);
    const ib = await R.step(page, `${label}-inbox-before`);
    out.inboxBefore = ib.split("\n").filter((l) => /CHF|budget/i.test(l)).slice(0, 10);
    const sessionsBefore = new Set((await R.api(name, "GET", "/sessions")).map((s) => s.id));
    const card = page.locator("article, li, div").filter({ hasText: "Write the heron essay" });
    await page.getByRole("button", { name: /^Continue/ }).first().click();
    await page.waitForTimeout(3000);
    await R.step(page, `${label}-inbox-after-continue`);
    out.afterClick = (await R.api(name, "GET", `/projects/${cranes.id}/tasks`)).map((t) => ({
      title: t.title,
      status: t.status,
      budget: t.budget,
      spent: t.spent,
    }));
    let id = null;
    await R.until(
      async () => {
        const all = await R.api(name, "GET", "/sessions");
        const s = all.find((x) => !sessionsBefore.has(x.id) && x.projectId === cranes.id);
        id = s?.id ?? null;
        return Boolean(id);
      },
      60000,
      1000,
      "continuation session",
    ).catch((e) => (out.noSession = String(e)));
    if (id) {
      await R.waitForSession(name, id, 240000).catch((e) => (out.waitErr = String(e)));
      const s = await R.api(name, "GET", `/sessions/${id}`);
      out.session = { status: s.status, statusText: s.statusText, budgetCap: s.budgetCap, spent: s.spent, summary: s.summary };
      await page.goto(`${ui()}/sessions/${id}`);
      await page.waitForTimeout(3000);
      const sp = await R.step(page, `${label}-session`);
      out.sessionPage = sp.split("\n").filter((l) => /CHF|budget/i.test(l)).slice(0, 14);
    }
    out.after = (await R.api(name, "GET", `/projects/${cranes.id}/tasks`)).map((t) => ({
      title: t.title,
      status: t.status,
      budget: t.budget,
      spent: t.spent,
    }));
    await page.goto(`${ui()}/projects/${cranes.id}/tasks`);
    await page.waitForTimeout(2500);
    const ta = await R.step(page, `${label}-tasks-after`);
    out.tasksAfter = ta.split("\n").filter((l) => /CHF/.test(l)).slice(0, 6);
    void card;
  } catch (e) {
    out.error = String(e?.stack ?? e);
    await R.step(page, `${label}-error`).catch(() => undefined);
  } finally {
    fs.writeFileSync(path.join(process.env.OUT_DIR, `${label}.json`), JSON.stringify(out, null, 2));
    await browser.close();
  }
})();
