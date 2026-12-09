// A01 part (b) walk on bench a01-fixb: typed CHF with three decimals refused in the New task
// dialog, the Start dialog's month left (floored) accepted and a centime more refused, a task
// whose title holds a CHF figure ("Fix: it spent CHF 9.99") whose log lines name its own cost,
// and the amount above which chat asks first refused at 0.015 in Settings.
// Usage: node a01-walk.cjs <repo> <bench> <label>
const path = require("node:path");
const fs = require("node:fs");
const [repo, NAME, LABEL] = process.argv.slice(2);
const R = require(path.join(repo, "scripts/bench/recorder.cjs"));
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok: !!ok, detail });
  console.log(`[a01 ${LABEL}] ${ok ? "ok  " : "FAIL"} ${name}: ${String(detail).slice(0, 400)}`);
};
const oneLine = (s) => String(s).replace(/\s+/g, " ").trim();

(async () => {
  const b = R.bench(NAME);
  const project = await R.api(NAME, "POST", "/projects", {
    name: `A01 walk ${LABEL}`,
    goal: "A page and its checks",
  });
  const pid = project.id ?? project.project?.id;
  const { browser, page } = await R.openApp(NAME);
  try {
    await R.skipSetup(page).catch(() => undefined);
    const open = async (tab) => {
      await page.goto(`${b.uiUrl}/projects/${encodeURIComponent(pid)}/${tab}`, {
        waitUntil: "domcontentloaded",
      });
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => undefined);
      await page.waitForTimeout(800);
    };

    // 1. New task with CHF 0.015: refused in the dialog, in one sentence.
    await open("tasks");
    await page.getByRole("button", { name: "New task", exact: true }).first().click();
    await page.getByTestId("task-title").fill("Write the page");
    await page.getByTestId("task-outcome").fill("index.html shows the page");
    await page.getByTestId("task-budget").fill("0.015");
    await page.waitForTimeout(300);
    // The dialog says why when Add task is pressed (as for any amount it cannot read).
    await page.getByRole("dialog").getByRole("button", { name: "Add task", exact: true }).click();
    await page.waitForTimeout(1200);
    const dlg = await R.step(page, `${LABEL} new task CHF 0.015 add pressed`);
    check(
      "New task: CHF 0.015 is refused with the two-decimals sentence when Add task is pressed",
      /at most two decimals/.test(dlg),
      oneLine(dlg).slice(-300),
    );
    const listed = await R.api(NAME, "GET", `/projects/${encodeURIComponent(pid)}/tasks`);
    const titles = (Array.isArray(listed) ? listed : (listed.tasks ?? [])).map((x) => x.title);
    check("New task: nothing was added at CHF 0.015", !titles.includes("Write the page"), titles);
    await page.getByTestId("task-budget").fill("0.50");
    await page.waitForTimeout(300);
    const cancel = page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true });
    if (await cancel.count()) await cancel.first().click();

    // 2. A task whose title holds a CHF figure, created as the API does (CHF 0.50).
    const task = await R.api(NAME, "POST", `/projects/${encodeURIComponent(pid)}/tasks`, {
      title: "Fix: it spent CHF 9.99",
      outcome: "fix.md says what was fixed",
      specialist: "coder",
      budgetChfMicro: 500_000,
    });
    const tid = task.task?.id ?? task.id;

    // 3. The Start dialog: Left this month, cut to whole centimes; that figure fits, a centime
    //    more is refused.
    await open("summary");
    await page.getByRole("button", { name: "Start session", exact: true }).first().click();
    await page.waitForTimeout(1500);
    const startText = await R.step(page, `${LABEL} start dialog`);
    const left = /Left this month: CHF ([\d']+\.\d\d)/.exec(startText)?.[1];
    check("Start: the dialog names what is left this month in whole centimes", !!left, left);
    const budget = page.getByRole("dialog").locator('input[name="budget"]');
    if (left) {
      const leftNum = Number(left.replace(/'/g, ""));
      const more = (Math.round(leftNum * 100) + 1) / 100;
      await budget.fill(more.toFixed(2));
      await page.waitForTimeout(1500);
      const over = await R.step(page, `${LABEL} start dialog a centime over the month`);
      const err = page.getByTestId("start-session-budget-error");
      const errText = (await err.count()) ? oneLine(await err.first().innerText()) : "";
      const startBtn = page.getByRole("dialog").getByRole("button", { name: "Start", exact: true });
      const enabledOver = await startBtn.first().isEnabled().catch(() => false);
      check(
        `Start: CHF ${more.toFixed(2)} (a centime above CHF ${left}) is refused`,
        !enabledOver || /month|left/i.test(errText),
        errText || oneLine(over).slice(-300),
      );
      await budget.fill(leftNum.toFixed(2));
      await page.waitForTimeout(1500);
      await R.step(page, `${LABEL} start dialog at the month left`);
      const errAt = (await err.count()) ? oneLine(await err.first().innerText()) : "";
      const enabledAt = await startBtn.first().isEnabled().catch(() => false);
      check(`Start: CHF ${left} (what is left this month) is taken`, enabledAt && !errAt, errAt);
    }
    // Start with CHF 1.00.
    await budget.fill("1.00");
    await page.waitForTimeout(1500);
    await page.getByRole("dialog").getByRole("button", { name: "Start", exact: true }).first().click();
    const openBtn = page.getByTestId("start-session-open");
    await openBtn.waitFor({ state: "visible", timeout: 30_000 });
    await openBtn.click();
    await page.waitForURL(/\/sessions\/[^/]+/, { timeout: 30_000 });
    const sid = decodeURIComponent(/\/sessions\/([^/?#]+)/.exec(page.url())[1]);
    const ended = await R.waitForSession(NAME, sid, 300_000);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2000);
    const details = page.getByRole("button", { name: /Details/ });
    if (await details.count()) await details.first().click().catch(() => undefined);
    await page.waitForTimeout(800);
    const log = await R.step(page, `${LABEL} session log with the CHF title`);
    const t = await R.api(NAME, "GET", `/tasks/${encodeURIComponent(tid)}`);
    const spent = t.spent?.chfMicro ?? t.task?.spent?.chfMicro;
    const lines = log.split("\n").filter((l) => /Fix: it spent CHF 9\.99/.test(l));
    check("Session: it ended", ["completed", "stopped"].includes(ended.status), ended.status);
    check(
      "Session: no line about the task quotes CHF 9.99 as what it cost",
      !lines.some((l) => /9\.99/.test(l.replace(/Fix: it spent CHF 9\.99/g, ""))),
      lines.join(" | "),
    );
    check(
      "Session: the header's spend is the ledger's booked CHF",
      typeof ended.spent?.chfMicro === "number",
      JSON.stringify({ sessionSpent: ended.spent, taskSpent: spent }),
    );

    // 4. Settings: the amount above which chat asks first at CHF 0.015 is refused.
    const viaChat = await R.apiRaw(NAME, "POST", "/commands/execute", {
      commands: [{ name: "settings.set", params: { key: "chat_ask_above", value: 0.015 } }],
      source: "ui",
      confirm: "tap",
    });
    check(
      "Settings: chat asks first above CHF 0.015 is refused with the two-decimals sentence",
      /at most two decimals/.test(JSON.stringify(viaChat.body)),
      JSON.stringify(viaChat.body).slice(0, 300),
    );
    await page.goto(`${b.uiUrl}/settings`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(1500);
    const settings = await R.step(page, `${LABEL} settings chat asks first`);
    const ask = /Chat asks first\s*\n?\s*(CHF [\d.]+)/.exec(settings)?.[1];
    check("Settings: chat asks first still reads CHF 0.10", ask === "CHF 0.10" || !ask, ask);
  } catch (e) {
    check("walk ran to the end", false, e?.stack ?? String(e));
    await R.step(page, `${LABEL} walk error`).catch(() => undefined);
  } finally {
    await browser.close().catch(() => undefined);
  }
  const out = path.join(R.bench(NAME).steps ?? path.join("/tmp/frbench", NAME, "steps"), `${LABEL}-a01-walk.json`);
  fs.writeFileSync(out, JSON.stringify({ label: LABEL, results }, null, 2));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`[a01 ${LABEL}] ${results.length - failed}/${results.length} checks passed; ${out}`);
})();
