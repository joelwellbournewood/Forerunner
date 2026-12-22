// R1 line 16: Chat "Write a 600-word plan for a book swap opening party."; press Stop about 2 s
// after the answer's first text. Measures in the page (MutationObserver, performance.now): the
// first text, the Stop press, and every later change of the new agent bubble's text, so "text stops
// within 1 s" is the time from the press to the last text change. Reads the kept part and its
// stopped line (chat-footer), the transcript turn, the cost_ledger rows of the turn (read-only, as
// frp) and the Costs tab.
"use strict";
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
const LINE = "Write a 600-word plan for a book swap opening party.";
function rowsSince(iso) {
  const r = spawnSync("runuser", ["-u", "frp", "--", "env", "-i", "PATH=/usr/bin:/bin", "python3", "-I", "-c",
    `import sqlite3,json,sys; c=sqlite3.connect('file:/home/frp/fr-4/data/state.sqlite?mode=ro',uri=True); print(json.dumps([dict(zip(['created_at','model','kind','usd_micro','chf_micro','tokens_in','tokens_out','run_id','task_id','session_id'],r)) for r in c.execute("select created_at,model,kind,usd_micro,chf_micro,tokens_in,tokens_out,run_id,task_id,session_id from cost_ledger where created_at >= ? order by created_at", (sys.argv[1],))]))`, iso], { encoding: "utf8", cwd: "/tmp", timeout: 20000 });
  try { return JSON.parse(r.stdout); } catch { return { err: r.stderr }; }
}
R.run("r1-16", async () => {
  const id = R.readState().project_id;
  const enc = encodeURIComponent(id);
  R.precheck("0.03");
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/chat`);
  const input = page.locator('input[aria-label="Chat message"]').first();
  await input.waitFor({ timeout: 15000 });
  await R.sleep(1500);
  await page.evaluate(() => {
    const agents = () => Array.from(document.querySelectorAll('[data-testid="chat-agent"]'));
    const n0 = agents().length;
    const textOf = () => {
      const list = agents();
      if (list.length <= n0) return "";
      const c = list[list.length - 1].cloneNode(true);
      c.querySelectorAll("output").forEach((o) => o.remove());
      return c.textContent.trim();
    };
    window.__r16 = { n0, t0: null, ft: null, stop: null, changes: [] };
    let last = "";
    const obs = new MutationObserver(() => {
      if (window.__r16.t0 === null) return;
      const t = textOf();
      if (t !== last) {
        last = t;
        const now = performance.now();
        if (t.length && window.__r16.ft === null) window.__r16.ft = now;
        window.__r16.changes.push([Math.round(now), t.length]);
      }
    });
    obs.observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  const startIso = new Date(Date.now() - 1000).toISOString();
  await input.fill(LINE);
  await page.evaluate(() => { window.__r16.t0 = performance.now(); });
  await input.press("Enter");
  R.log(`CHAT SENT: ${LINE} at ${new Date().toISOString()}`);
  let ft = null;
  for (let i = 0; i < 300 && ft === null; i++) {
    await R.sleep(100);
    ft = await page.evaluate(() => window.__r16.ft);
  }
  if (ft === null) throw new Error("no answer text within 30 s");
  R.log(`first text at +${Math.round(ft - (await page.evaluate(() => window.__r16.t0)))} ms after Enter`);
  await R.sleep(2000);
  const stopBtn = page.locator('[data-testid="chat-stop"]');
  R.log(`Stop button visible: ${await stopBtn.isVisible().catch(() => false)}; text so far ${await page.evaluate(() => window.__r16.changes.at(-1)?.[1])} chars`);
  await stopBtn.click();
  await page.evaluate(() => { window.__r16.stop = performance.now(); });
  R.log(`pressed Stop at ${new Date().toISOString()}`);
  await R.sleep(6000);
  const m = await page.evaluate(() => window.__r16);
  const after = m.changes.filter(([t]) => t > m.stop);
  const lastChange = after.length ? after.at(-1)[0] - m.stop : 0;
  R.log(`TEXT CHANGES after the Stop press: ${after.length}; last one ${Math.round(lastChange)} ms after the press; chars at press ${m.changes.filter(([t]) => t <= m.stop).at(-1)?.[1]}, final ${m.changes.at(-1)?.[1]}`);
  const bubble = page.locator('[data-testid="chat-agent"]').last();
  const kept = R.clean(await bubble.innerText());
  R.log(`KEPT PART (${kept.length} chars): ${kept.slice(0, 2500)}`);
  R.log(`FOOTER line: ${R.clean(await bubble.locator('[data-testid="chat-footer"]').innerText().catch(() => "(none)"))}`);
  await R.both(page, "l16-01-after-stop");
  await R.sleep(4000);
  const conv = await R.getSave("l16-conversation", `/projects/${enc}/conversation`);
  const turns = Array.isArray(conv.json) ? conv.json : (conv.json?.turns ?? []);
  R.log(`TRANSCRIPT TURN: ${R.clean(JSON.stringify(turns.at(-1))).slice(0, 2500)}`);
  const rows = rowsSince(startIso);
  R.saveJson("l16-ledger-rows", rows);
  R.log(`LEDGER ROWS since ${startIso}: ${JSON.stringify(rows)}`);
  await R.goto(page, `/projects/${enc}/costs`);
  await R.sleep(3000);
  R.log(`COSTS TAB: ${(await R.mainText(page, 2500))}`);
  await R.both(page, "l16-02-costs");
  R.saveJson("l16-timing", { first_text_ms: Math.round(ft - m.t0), stop_ms_after_t0: Math.round(m.stop - m.t0), changes_after_stop: after.length, last_change_after_stop_ms: Math.round(lastChange), changes: m.changes.map(([t, n]) => [Math.round(t - m.t0), n]) });
  await close();
});
