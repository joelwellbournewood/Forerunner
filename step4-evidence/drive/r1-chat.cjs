// R1 part B: one chat turn on the project's Chat tab, as a person types it, with what the person
// sees around it. Usage:
//   S4_PROFILE=/home/frp/fr-4 S4_RUN=r1 node r1-chat.cjs <label> <line> [yes|no|none] [estimate_usd]
// Before the turn: the Tasks tab rows (UI) and GET tasks (the counts the answer must equal).
// The turn: time from Enter to the first answer text in the agent bubble (MutationObserver in the
// page, the person's view; the response headers of POST /chat/stream are timed as well), the
// read-back (when one comes) and the answer as it settles. After: the Tasks tab rows again, the
// conversation saved to api/r1/<label>-conversation.json and a timing line appended to
// logs/r1/chat-timing.tsv (utc, label, first_text_ms, headers_ms, settled_ms, uptime load).
"use strict";
const fs = require("node:fs");
const R = require("./r1-common.cjs");
const [label, line, answerArg, estArg] = process.argv.slice(2);
if (!label || !/^[A-Za-z0-9._-]{1,60}$/.test(label) || !line) throw new Error("usage: r1-chat.cjs <label> <line> [yes|no|none] [estimate]");
const answer = answerArg === "yes" || answerArg === "no" ? answerArg : null;
const est = estArg ?? "0.02";
function load() {
  try {
    return fs.readFileSync("/proc/loadavg", "utf8").split(" ").slice(0, 3).join(" ");
  } catch {
    return "?";
  }
}
async function tasksView(page, id, tag) {
  const enc = encodeURIComponent(id);
  const t = await R.get(`/projects/${enc}/tasks`);
  const list = Array.isArray(t.json) ? t.json : (t.json?.tasks ?? []);
  const byState = {};
  for (const x of list) { x.state = x.state ?? x.status; byState[x.state] = (byState[x.state] ?? 0) + 1; }
  R.log(`API TASKS ${tag}: ${JSON.stringify(byState)} | ${list.map((x) => `${x.title.slice(0, 40)}: ${x.state}`).join("; ")}`);
  await R.goto(page, `/projects/${enc}/tasks`);
  await page.locator('[data-testid="task-row"]').first().waitFor({ timeout: 15000 }).catch(() => {});
  await R.sleep(1200);
  const rows = (await page.locator('[data-testid="task-row"]').allInnerTexts()).map(R.clean);
  R.log(`TASKS TAB ${tag} (${rows.length} rows): ${JSON.stringify(rows)}`);
  R.log(`TASKS TAB ${tag} header: ${(await R.mainText(page, 500))}`);
  await R.both(page, `${label}-tasks-${tag}`);
  return { byState, rows, api: list.map((x) => ({ id: x.id, title: x.title, state: x.state })) };
}
R.run(`r1-chat-${label}`, async () => {
  const st = R.readState();
  const id = st.project_id;
  const enc = encodeURIComponent(id);
  R.precheck(est);
  if (fs.existsSync("/tmp/frbench/step4/logs/r1/watch-stop.flag")) throw new Error("STOP: the spend watcher's flag is set (logs/r1/watch-stop.flag): look before any paid step");
  const { page, close } = await R.open();
  const before = await tasksView(page, id, "before");
  await R.goto(page, `/projects/${enc}/chat`);
  const input = page.locator('input[aria-label="Chat message"]').first();
  await input.waitFor({ timeout: 15000 });
  await R.sleep(1500);
  const header = R.clean(await page.locator("main").first().innerText()).slice(0, 400);
  R.log(`CHAT TAB header: ${header}`);
  // Timing hooks.
  let headersMs = null;
  let tSend = 0;
  const onResp = (res) => {
    if (headersMs === null && /\/chat\/stream$/.test(new URL(res.url()).pathname) && res.request().method() === "POST") headersMs = Date.now() - tSend;
  };
  page.on("response", onResp);
  await page.evaluate(() => {
    const agents = () => Array.from(document.querySelectorAll('[data-testid$="-agent"]'));
    const n0 = agents().length;
    window.__r1ft = { n0, ft: null, t0: null };
    const has = () => {
      const list = agents();
      for (let i = n0; i < list.length; i++) {
        const c = list[i].cloneNode(true);
        c.querySelectorAll("output").forEach((o) => o.remove());
        if (c.textContent.trim().length > 0) return true;
      }
      return false;
    };
    const obs = new MutationObserver(() => {
      if (window.__r1ft.t0 === null || window.__r1ft.ft !== null) return;
      if (has()) {
        window.__r1ft.ft = performance.now() - window.__r1ft.t0;
        obs.disconnect();
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  const t0 = Date.now();
  await input.fill(line);
  await page.evaluate(() => {
    window.__r1ft.t0 = performance.now();
  });
  tSend = Date.now();
  // R.chat types the line again: send by hand here and settle with the same rules.
  const main = page.locator("main").first();
  const yesBefore = await page.locator('[data-testid="confirm-yes"]').count();
  const textBefore = R.clean(await main.innerText());
  await input.press("Enter");
  R.log(`CHAT SENT: ${line}`);
  const tail = async () => {
    const t = R.clean(await main.innerText());
    const i = t.lastIndexOf(line.slice(0, 25));
    return t.slice(Math.max(0, i)).slice(0, 2500);
  };
  let readback = null;
  // Settle first: either a new read-back (confirm-yes) comes, or the answer settles without one.
  {
    let l = R.clean(await main.innerText());
    let still = Date.now();
    const s0 = Date.now();
    for (;;) {
      await R.sleep(300);
      if ((await page.locator('[data-testid="confirm-yes"]').count()) > yesBefore) {
        await R.sleep(800);
        readback = R.clean(await page.locator('[data-testid="pending-confirmation"]').last().innerText());
        R.log(`CHAT READ-BACK (${Date.now() - t0} ms): ${readback}`);
        await R.both(page, `${label}-readback`);
        const tasksAtReadback = await R.get(`/projects/${enc}/tasks`);
        R.saveJson(`${label}-tasks-at-readback`, tasksAtReadback.json);
        const at = (Array.isArray(tasksAtReadback.json) ? tasksAtReadback.json : (tasksAtReadback.json?.tasks ?? [])).map((x) => ({ id: x.id, state: x.status ?? x.state, criteria: JSON.stringify(x.acceptanceCriteria ?? null) }));
        const changed = at.filter((x) => { const b = before.api.find((y) => y.id === x.id); return !b || b.state !== x.state; });
        R.log(`NOTHING-BEFORE-YES check: task states changed between before and the read-back: ${changed.length ? JSON.stringify(changed.map((x) => [x.id, x.state])) : "none"}`);
        R.saveJson(`${label}-criteria-at-readback`, at);
        if (answer) {
          await page.locator(`[data-testid="confirm-${answer}"]`).last().click();
          R.log(`CHAT pressed ${answer}`);
        } else R.log("read-back left unanswered (answer none)");
        break;
      }
      const now = R.clean(await main.innerText());
      if (now !== l) { l = now; still = Date.now(); }
      const busy = await page.locator('[aria-busy="true"], [data-testid$="-waiting"], [data-streaming="true"]').count().catch(() => 0);
      if (l !== textBefore && !busy && Date.now() - still > 2500) { R.log(`no read-back: the answer settled after ${Date.now() - t0} ms`); break; }
      if (Date.now() - s0 > 180000) { R.log("CHAT: nothing settled within 180 s"); break; }
    }
  }
  let last = R.clean(await main.innerText());
  let stillSince = Date.now();
  const w0 = Date.now();
  for (;;) {
    await R.sleep(400);
    const now = R.clean(await main.innerText());
    if (now !== last) {
      last = now;
      stillSince = Date.now();
    }
    const busy = await page.locator('[aria-busy="true"], [data-testid$="-waiting"], [data-streaming="true"]').count().catch(() => 0);
    if (last !== textBefore && !busy && Date.now() - stillSince > 2000) break;
    if (Date.now() - w0 > 180000) {
      R.log("CHAT: no settled answer within 180 s");
      break;
    }
  }
  const settledMs = Date.now() - t0;
  const ft = await page.evaluate(() => window.__r1ft?.ft ?? null);
  page.off("response", onResp);
  const after = await tail();
  R.log(`CHAT AFTER: ${after}`);
  R.log(`TIMING first text ${ft === null ? "none seen" : `${Math.round(ft)} ms`}; /chat/stream headers ${headersMs} ms; settled ${settledMs} ms; load ${load()}`);
  await R.both(page, `${label}-after`);
  const make = await page.locator('[data-testid="make-task"]').count();
  R.log(`'Make this a task' buttons on the page: ${make}`);
  fs.appendFileSync("/tmp/frbench/step4/logs/r1/chat-timing.tsv", `${new Date().toISOString()}\t${label}\t${ft === null ? "" : Math.round(ft)}\t${headersMs ?? ""}\t${settledMs}\t${load()}\t${line.replace(/\s+/g, " ").slice(0, 80)}\n`);
  const conv = await R.getSave(`${label}-conversation`, `/projects/${enc}/conversation`);
  const msgs = Array.isArray(conv.json) ? conv.json : (conv.json?.turns ?? conv.json?.messages ?? []);
  for (const m of msgs.slice(-2)) R.log(`CONV TURN: ${R.clean(JSON.stringify(m)).slice(0, 2500)}`);
  const afterView = await tasksView(page, id, "after");
  R.saveJson(`${label}-views`, { line, readback, answer: after, first_text_ms: ft, headers_ms: headersMs, settled_ms: settledMs, before, after: afterView });
  await close();
});
