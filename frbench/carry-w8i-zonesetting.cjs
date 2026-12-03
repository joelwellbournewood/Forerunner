// (carry zonesetting) W8i-ma-zonesetting was routed to w8i-redo-minor-b at 15:48 UTC, after area 7's fix had started
// (its fixer never saw it). Move it to w8i-redo-tests (area 8, not started). Idempotent. Run after route-w8i-ma-rest.cjs.
const fs = require("fs");
const TAG = "(carry zonesetting)", ID = "W8i-ma-zonesetting";
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  const from = A("w8i-redo-minor-b"), to = A("w8i-redo-tests");
  const hit = (p) => String(p).includes(`] ${ID}:`);
  let line = from.problems.find(hit) || to.problems.find(hit);
  if (!line) throw new Error(`${ID} line not found in ${P}`);
  line = String(line).replace(` ${TAG}`, "").replace(" Carried here: area 7 (w8i-redo-minor-b) had started before it was routed.", "");
  from.problems = from.problems.filter((p) => !hit(p)); from.items = from.items.filter((x) => x !== ID);
  to.problems = to.problems.filter((p) => !hit(p)); to.items = to.items.filter((x) => x !== ID);
  to.problems.push(`${line} Carried here: area 7 (w8i-redo-minor-b) had started before it was routed. ${TAG}`); to.items.push(ID);
  for (const a of [from, to]) a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
  to.decisions = (to.decisions || []).filter((x) => !String(x).includes(TAG));
  to.decisions.push(`Session lead, 2026-12-03 15:55 UTC ${TAG}: ${ID} carried from w8i-redo-minor-b (its fix started before the item was routed). Add a Time zone row to Settings with read-back, Undo and a Changes entry, and a case.`);
  if (Array.isArray(d.triage)) for (const t of d.triage) if (t.n === ID) { t.area = "w8i-redo-tests"; if (!String(t.note || "").includes(TAG)) t.note = `${t.note || ""} ${TAG}`.trim(); }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "minor-b", JSON.stringify(from.counts), "redo-tests", JSON.stringify(to.counts));
}
