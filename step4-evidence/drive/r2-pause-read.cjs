// R2: free read of a paused task as a person sees it (no model call): the Inbox card for the task
// (title, sections, buttons; no press), the Tasks row and drawer, the session page with Details off
// and on (text, and the person lines' CHF figures added up against the session's spend), the Costs
// tab (Total spend, By task), the Files tab (and Open folder's answer when PR_OPEN_FOLDER=1), and the
// notifications. Screenshots in shots/r2 and real-shots/r2; JSON in api/r2/<label>-pause-read.json.
// Usage: S4_PROFILE=... S4_RUN=r2 node r2-pause-read.cjs <label> <task label> <session state key>
"use strict";
const R = require("./r2-common.cjs");
const [label, TL, SK] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,50}$/.test(label || "") || !TL || !SK) throw new Error("usage: r2-pause-read.cjs <label> <task label> <session key>");
const chfs = (s) => [...String(s).matchAll(/CHF (\d+\.\d\d)/g)].map((m) => Number(m[1]));
R.run(`r2-pause-read-${label}`, async () => {
  const l0 = R.ledgerShow();
  const st = R.readState();
  const id = R.projectOf();
  const enc = encodeURIComponent(id);
  const task = st.tasks?.[TL];
  const sid = st.sessions?.[SK]?.id;
  if (!task || !sid) throw new Error(`no task ${TL} or session ${SK} in state`);
  const out = { at: new Date().toISOString(), task, session: sid };
  const tj = await R.getSave(`${label}-task`, `/tasks/${task.id}`);
  const t = tj.json?.task;
  out.api_task = { status: t?.status, display: t?.display, spent: t?.spent, budget: t?.budget, cap: t?.cap, capSource: t?.capSource, branch: t?.branch, prUrl: t?.prUrl, reason: t?.reason };
  R.log(`API task: ${JSON.stringify(out.api_task).slice(0, 1500)}`);
  const sj = await R.getSave(`${label}-session`, `/sessions/${sid}`);
  const ss = sj.json?.session ?? sj.json;
  out.api_session = { status: ss?.status, spent: ss?.spent, stopReason: ss?.stopReason, statusText: ss?.statusText, summary: ss?.summary, result: ss?.result };
  R.log(`API session: ${JSON.stringify(out.api_session).slice(0, 1500)}`);
  const ev = await R.getSave(`${label}-session-log`, `/sessions/${sid}/events?afterSeq=0`);
  const evl = Array.isArray(ev.json) ? ev.json : (ev.json?.events ?? []);
  const personCost = evl.filter((e) => e.audience === "person").reduce((a, e) => a + (e.cost?.chfMicro ?? 0), 0);
  out.events_person_cost_chf_micro = personCost;
  R.log(`events: ${evl.length}; person events' cost CHF micro sum ${personCost}; session spent ${JSON.stringify(ss?.spent)}`);
  await R.getSave(`${label}-notifications`, "/notifications").catch(() => {});
  const { page, close } = await R.open();
  // ---- Inbox card ----
  await R.goto(page, "/inbox");
  await R.sleep(3000);
  const titlePart = task.title.slice(0, 30);
  const card = page.locator('[data-testid="request"]').filter({ hasText: titlePart }).first();
  if (await card.count()) {
    await card.scrollIntoViewIfNeeded();
    const g = async (tid) => R.clean(await card.locator(`[data-testid="${tid}"]`).allInnerTexts().then((a) => a.join(" | ")).catch(() => ""));
    out.card = { title: await g("request-title"), task: await g("request-task"), body: await g("request-body"), options: await g("options"), option_buttons: (await card.locator('[data-testid="option"]').allInnerTexts()).map(R.clean), text: R.clean(await card.innerText()).slice(0, 4000) };
    R.log(`CARD: ${JSON.stringify(out.card).slice(0, 4000)}`);
    await R.both(page, `${label}-01-inbox-card`);
    const opts = card.locator('[data-testid="option"]');
    for (let i = 0; i < (await opts.count()); i++) {
      const o = opts.nth(i);
      const tt = await o.getAttribute("title").catch(() => null);
      if (tt) R.log(`option ${i} title (hover): ${tt}`);
    }
  } else {
    out.card = null;
    R.log(`NO INBOX CARD with "${titlePart}"; inbox: ${R.clean(await page.locator("main").first().innerText()).slice(0, 1500)}`);
    await R.both(page, `${label}-01-inbox-nocard`);
  }
  out.inbox_head = R.clean(await page.locator("main").first().innerText()).slice(0, 600);
  // ---- Tasks row and drawer ----
  await R.goto(page, `/projects/${enc}/tasks`);
  const row = page.locator(`[data-testid="task-row"][data-task-id="${task.id}"]`);
  await row.waitFor({ timeout: 15000 });
  await R.sleep(1500);
  out.row = R.clean(await row.innerText());
  R.log(`ROW: ${out.row}`);
  out.row_buttons = (await row.locator("button, a").allInnerTexts()).map(R.clean).filter(Boolean);
  R.log(`ROW buttons/links: ${JSON.stringify(out.row_buttons)}`);
  for (const b of await row.locator("button, a").all()) {
    const tt = await b.getAttribute("title").catch(() => null);
    if (tt) R.log(`row control "${R.clean(await b.innerText())}" title: ${tt}`);
  }
  await R.both(page, `${label}-02-row`);
  await row.locator('[data-testid="task-title"]').click();
  const drawer = page.locator('[data-testid="task-drawer"]');
  await drawer.waitFor({ timeout: 15000 });
  await drawer.locator('[data-testid="task-drawer-body"]').waitFor({ timeout: 30000 }).catch(() => {});
  await R.sleep(1500);
  out.drawer = R.clean(await drawer.innerText()).slice(0, 6000);
  R.log(`DRAWER: ${out.drawer}`);
  await R.both(page, `${label}-03-drawer`);
  await page.keyboard.press("Escape");
  // ---- session page, Details off then on ----
  await R.goto(page, `/sessions/${encodeURIComponent(sid)}`);
  await R.sleep(3000);
  const toggle = page.locator('[data-testid="details-toggle"]').first();
  if ((await toggle.count()) && (await toggle.isChecked())) await toggle.uncheck();
  await R.sleep(1200);
  out.session_off = R.clean(await page.locator("main").first().innerText()).slice(0, 8000);
  R.log(`SESSION PAGE (Details off): ${out.session_off.slice(0, 4000)}`);
  await R.both(page, `${label}-04-session-details-off`);
  if (await toggle.count()) {
    await toggle.check();
    await R.sleep(1500);
    out.session_on = R.clean(await page.locator("main").first().innerText()).slice(0, 12000);
    R.log(`SESSION PAGE (Details on): ${out.session_on.slice(0, 6000)}`);
    await R.both(page, `${label}-05-session-details-on`);
    await toggle.uncheck();
  }
  // ---- Costs tab ----
  await R.goto(page, `/projects/${enc}/costs`);
  await R.sleep(3000);
  out.costs_total = R.clean(await R.tid(page, "cost-total").innerText().catch(() => "?"));
  out.costs_by_task = R.clean(await R.tid(page, "cost-by-task").innerText().catch(() => "?")).slice(0, 4000);
  out.costs_period = R.clean(await R.tid(page, "cost-period").innerText().catch(() => "?"));
  R.log(`COSTS total ${out.costs_total} (${out.costs_period}); by task: ${out.costs_by_task.slice(0, 2000)}`);
  await R.both(page, `${label}-06-costs`);
  const byTask = page.locator('[data-testid="cost-by-task"]');
  if (await byTask.count()) {
    await byTask.scrollIntoViewIfNeeded();
    await R.sleep(500);
    await R.both(page, `${label}-07-costs-by-task`);
  }
  // ---- Files tab ----
  await R.goto(page, `/projects/${enc}/files`);
  await R.sleep(3000);
  out.files = R.clean(await page.locator("main").first().innerText()).slice(0, 3000);
  R.log(`FILES: ${out.files.slice(0, 1500)}`);
  await R.both(page, `${label}-08-files`);
  R.saveJson(`${label}-pause-read`, out);
  const l1 = R.ledgerShow();
  if (l1.rows !== l0.rows) R.log(`NOTE: ledger rows changed ${l0.rows} -> ${l1.rows} during the read`);
  await close();
});
