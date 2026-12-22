// R2: one Chat line on the project page (r-common chat helper): type the line, wait for a read-back
// and answer it (CHAT_ANSWER=yes|no) or, with no CHAT_ANSWER, wait for the settled answer. Logs the
// read-back, the answer, the time to the read-back, and the ledger before/after (a chat turn may
// make a small model call: precheck with CHAT_EST, default 0.05).
// Usage: S4_PROFILE=... S4_RUN=r2 CHAT_ANSWER=no node r2-chat.cjs <label> "<line>"
"use strict";
const R = require("./r2-common.cjs");
const [label, LINE] = process.argv.slice(2);
if (!/^[A-Za-z0-9._-]{1,50}$/.test(label || "") || !LINE) throw new Error("usage: r2-chat.cjs <label> <line>");
const ANSWER = process.env.CHAT_ANSWER || null;
R.run(`r2-chat-${label}`, async () => {
  R.precheck(process.env.CHAT_EST || "0.05");
  const l0 = R.ledgerShow();
  const id = R.projectOf();
  const { page, close } = await R.open();
  await R.goto(page, `/projects/${encodeURIComponent(id)}/chat`);
  await R.sleep(2000);
  const t0 = Date.now();
  const res = await R.chat(page, id, LINE, { answer: ANSWER, timeout: 120000, label });
  const out = { line: LINE, answer: ANSWER, readback: res.readback, after: res.after, ms: Date.now() - t0, at: new Date(t0).toISOString() };
  R.saveJson(`${label}-chat`, out);
  const l1 = R.ledgerShow();
  out.ledger_rows = [l0.rows, l1.rows];
  out.ledger_usd = [l0.usd, l1.usd];
  R.log(`CHAT ledger rows ${l0.rows} -> ${l1.rows}, USD ${l0.usd} -> ${l1.usd}`);
  R.saveJson(`${label}-chat`, out);
  await close();
});
