// R1 line 17: Chat "Should books.html be made by build.py or written by hand, if the pages must open
// by double-click?" In this build 'Think it through' is a button under the newest reply (no box to
// tick before sending), so: send the line; read the reply (an ask line 'This needs a stronger
// model ... Go ahead?' with a Go ahead button, or an answer with a Think it through button). If
// the reply is an answer, press Think it through; if an ask comes, press Go ahead (after the
// precheck). After each press: the new bubble, its footer, the transcript turn and the cost_ledger
// rows since the line was sent (read-only, as frp), then the Costs tab.
"use strict";
const { spawnSync } = require("node:child_process");
const R = require("./r1-common.cjs");
const LINE = "Should books.html be made by build.py or written by hand, if the pages must open by double-click?";
function rowsSince(iso) {
  const r = spawnSync("runuser", ["-u", "frp", "--", "env", "-i", "PATH=/usr/bin:/bin", "python3", "-I", "-c",
    `import sqlite3,json,sys; c=sqlite3.connect('file:/home/frp/fr-4/data/state.sqlite?mode=ro',uri=True); print(json.dumps([dict(zip(['created_at','model','kind','usd_micro','chf_micro','tokens_in','tokens_out','run_id','specialist'],r)) for r in c.execute("select created_at,model,kind,usd_micro,chf_micro,tokens_in,tokens_out,run_id,specialist from cost_ledger where created_at >= ? order by created_at", (sys.argv[1],))]))`, iso], { encoding: "utf8", cwd: "/tmp", timeout: 20000 });
  try { return JSON.parse(r.stdout); } catch { return { err: r.stderr }; }
}
async function settle(page, nBefore, tag) {
  const t0 = Date.now();
  let ft = null;
  let last = "";
  let still = Date.now();
  for (;;) {
    await R.sleep(250);
    const n = await page.locator('[data-testid="chat-agent"]').count();
    const busy = await page.locator('[data-testid="chat-stop"]').isVisible().catch(() => false);
    const txt = n > nBefore ? R.clean(await page.locator('[data-testid="chat-agent"]').last().innerText()) : "";
    if (txt && ft === null) ft = Date.now() - t0;
    if (txt !== last) { last = txt; still = Date.now(); }
    if (n > nBefore && !busy && Date.now() - still > 2500) break;
    if (Date.now() - t0 > 240000) { R.log(`${tag}: nothing settled within 240 s`); break; }
  }
  const b = page.locator('[data-testid="chat-agent"]').last();
  const out = {
    first_text_ms: ft,
    settled_ms: Date.now() - t0,
    text: R.clean(await b.innerText()),
    offer: R.clean(await b.locator('[data-testid="chat-offer"]').innerText().catch(() => "")),
    goAhead: await b.locator('[data-testid="chat-go-ahead"]').count(),
    think: await b.locator('[data-testid="chat-think"]').count(),
    thinkExplain: R.clean(await b.locator('[data-testid="chat-think-explain"]').innerText().catch(() => "")),
    footer: R.clean(await b.locator('[data-testid="chat-footer"]').innerText().catch(() => "")),
  };
  R.log(`${tag}: ${JSON.stringify(out).slice(0, 3000)}`);
  await R.both(page, `l17-${tag}`);
  return out;
}
R.run("r1-17", async () => {
  const id = R.readState().project_id;
  const enc = encodeURIComponent(id);
  R.precheck("0.07");
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${enc}/chat`);
  const input = page.locator('input[aria-label="Chat message"]').first();
  await input.waitFor({ timeout: 15000 });
  await R.sleep(1500);
  const startIso = new Date(Date.now() - 1000).toISOString();
  let n = await page.locator('[data-testid="chat-agent"]').count();
  await input.fill(LINE);
  await input.press("Enter");
  R.log(`CHAT SENT: ${LINE} at ${new Date().toISOString()}`);
  let r = await settle(page, n, "a-reply");
  R.saveJson("l17-rows-a", rowsSince(startIso));
  let presses = 0;
  while (presses < 2 && (r.goAhead || r.think)) {
    const which = r.goAhead ? "chat-go-ahead" : "chat-think";
    if (which === "chat-go-ahead") R.precheck("0.07");
    n = await page.locator('[data-testid="chat-agent"]').count();
    const pressIso = new Date(Date.now() - 500).toISOString();
    await page.locator('[data-testid="chat-agent"]').last().locator(`[data-testid="${which}"]`).click();
    presses++;
    R.log(`pressed ${which} at ${new Date().toISOString()}`);
    r = await settle(page, n, `${presses === 1 ? "b" : "c"}-after-${which}`);
    const rows = rowsSince(pressIso);
    R.saveJson(`l17-rows-after-${which}`, rows);
    const sum = Array.isArray(rows) ? rows.reduce((a, x) => a + x.usd_micro, 0) : null;
    const chf = Array.isArray(rows) ? rows.reduce((a, x) => a + x.chf_micro, 0) : null;
    R.log(`LEDGER after ${which}: ${JSON.stringify(rows)} | sum USD ${sum / 1e6} CHF ${chf / 1e6}`);
    if (which === "chat-go-ahead") break;
  }
  await R.sleep(3000);
  const conv = await R.getSave("l17-conversation", `/projects/${enc}/conversation`);
  const turns = Array.isArray(conv.json) ? conv.json : (conv.json?.turns ?? []);
  for (const t of turns.slice(-3)) R.log(`TRANSCRIPT TURN: ${R.clean(JSON.stringify(t)).slice(0, 3000)}`);
  R.saveJson("l17-rows-all", rowsSince(startIso));
  await R.goto(page, `/projects/${enc}/costs`);
  await R.sleep(3000);
  R.log(`COSTS TAB: ${(await R.mainText(page, 1800))}`);
  await R.both(page, "l17-costs");
  await close();
});
