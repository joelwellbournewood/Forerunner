// Session lead, 2026-12-01 22:30 UTC: split three W8h areas that grew past one fixer's room (w8g-github-work's first
// fixer ran out of context at 6 items). Idempotent: tagged "(W8h split)". Each new area copies its source's files and
// decisions; never-cut items stay first; triage rows and w8h-never-cut.json move with their items.
const fs = require("fs");
const TAG = "(W8h split)";
const SPLITS = [
  { src: "w8h-github-work-rest", key: "w8h-github-words", title: "What the W8g redo left on GitHub words and reads: a held task's row at both widths, the guide's GitHub lines, the Status filter's own group, the On GitHub block saying GitHub cannot be read now, each session told on first sight, and the plainer last-result and Next lines.",
    move: ["W8g-ghw-4ui", "W8g-ghw-guide", "W8g-ghw2-filter", "W8g-feed2-cutline", "W8g-feed2-firstsight", "W8g-ghw2-lastresult", "W8g-ghw2-nextclause", "W8g-feed2-reads"] },
  { src: "w8g-start-tail", key: "w8h-start-tests", title: "The start-money tail carried from W8f: the start words bundle, the tests bundle, and the fake daemon's start drift.",
    move: ["W8f-left-34", "W8f-left-36", "W8f-left-37", "W8f-left-39", "W8f-left-35", "W8f-left-44", "W8f-left-38"] },
  { src: "w8f-words-fake", key: "w8h-words-redo", title: "Words and tests the W8g redo left: lower-case refusals, the lapsed-line cases at the person's boundary, a zone change used at once, the Inbox Update that names a left task, the run bar's continuation line, one redundant badge, test hygiene, the intake banner's close error and fake drift.",
    move: ["W8g-od2-lowercase", "W8g-feed2-tests", "W8g-feed2-zone", "W8g-feed2-inbox", "W8g-sm2-runbar", "W8g-sm2-badge", "W8g-sm2-tmpdir", "W8g-jt2-closeerror", "W8g-jt2-fakeclosed", "W8g-jt2-stale"] },
];
const nc = (p) => /never cut\]/.test(String(p));
const idOf = (p) => { const m = String(p).match(/\]\s*([A-Za-z0-9-]+):/); return m ? m[1] : null; };
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  for (const s of SPLITS) {
    const src = d.areas.find((a) => a.key === s.src);
    let dst = d.areas.find((a) => a.key === s.key);
    if (!dst) {
      dst = JSON.parse(JSON.stringify(src));
      dst.key = s.key; dst.title = s.title; dst.items = []; dst.problems = []; dst.acceptance = [];
      dst.decisions = (src.decisions || []).filter((x) => !String(x).includes(TAG));
      d.areas.splice(d.areas.indexOf(src) + 1, 0, dst);
    }
    // move from src to dst (idempotent: anything already in dst stays)
    const moving = src.problems.filter((p) => s.move.includes(idOf(p)));
    src.problems = src.problems.filter((p) => !s.move.includes(idOf(p)));
    src.items = src.items.filter((x) => !s.move.includes(x));
    src.acceptance = (src.acceptance || []).filter((a) => !s.move.some((id) => String(a).startsWith(id + ":")));
    for (const p of moving) if (!dst.problems.includes(p)) dst.problems.push(p);
    dst.problems.sort((a, b) => (nc(b) ? 1 : 0) - (nc(a) ? 1 : 0) || s.move.indexOf(idOf(a)) - s.move.indexOf(idOf(b)));
    dst.items = dst.problems.map(idOf);
    dst.acceptance = dst.items.map((id) => `${id}: built with its failing-first case at the person's boundary, as the item says.`);
    for (const a of [src, dst]) a.counts = { items: a.items.length, never_cut: a.problems.filter(nc).length };
    src.size = `Split ${TAG}: ${src.counts.items} items, ${src.counts.never_cut} never cut. Cut line: the never-cut items first, then the rest in order; the last may end in not_done with the evidence.`;
    dst.size = `${dst.counts.items} items, ${dst.counts.never_cut} never cut ${TAG}. Cut line: the never-cut items first, then the rest in order; the last may end in not_done with the evidence.`;
    dst.fix_scope = `Wave 8 area ${s.key}, sub-run W8h (wave 41), split from ${s.src} ${TAG}. Items in this order: ${dst.items.join(", ")}.`;
    src.fix_scope = `Wave 8 area ${s.src}, sub-run W8h (wave 41) ${TAG}. Items in this order: ${src.items.join(", ")}.`;
    const dec = `Session lead, 2026-12-01 22:30 UTC ${TAG}: ${s.src} grew to ${src.counts.items + dst.counts.items} items and is split; ${s.key} takes ${dst.items.join(", ")} and runs right after ${s.src}, from its branch. Both own the same files as before; ${s.key} touches them only for its items.`;
    for (const a of [src, dst]) { a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG)); a.decisions.push(dec); }
    if (Array.isArray(d.triage)) for (const t of d.triage) if (s.move.includes(t.n) && t.area === s.src) { t.area = s.key; t.note = `${String(t.note || "").replace(` ${TAG}`, "")} ${TAG}`; }
    if (Array.isArray(d.sub_runs)) {
      const h = d.sub_runs.find((x) => x.name === "W8h");
      const ks = h.keys.filter((k) => k !== s.key); ks.splice(ks.indexOf(s.src) + 1, 0, s.key); h.keys = ks;
    }
  }
  if (Array.isArray(d.sub_runs)) {
    const h = d.sub_runs.find((x) => x.name === "W8h");
    if (!String(h.note).includes(TAG)) h.note += ` Session lead, 2026-12-01 22:30 UTC ${TAG}: three areas split for size; W8h order: ${h.keys.join(", ")}. Base: W8g merged at 63948f9 plus the dependency audit fix (fix/w8g-audit) when it is merged.`;
    console.log(P, "W8h keys:", h.keys.join(", "));
  }
  for (const k of ["w8h-github-work-rest", "w8h-github-words", "w8h-own-devices-rest", "w8g-start-tail", "w8h-start-tests", "w8f-words-fake", "w8h-words-redo", "w8f-chat-tail"]) {
    const a = d.areas.find((x) => x.key === k); if (a) console.log(" ", k, a.counts.items, "items,", a.counts.never_cut, "never cut:", a.items.join(","));
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
for (const x of arr) for (const s of SPLITS) if (s.move.includes(x.id) && x.area === s.src) x.area = s.key;
fs.writeFileSync(NCF, JSON.stringify(n, null, 2));
console.log("never-cut areas:", [...new Set(arr.map((x) => x.area))].join(", "));
