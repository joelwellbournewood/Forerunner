// Session lead, 2026-12-02 12:50 UTC: W8h's areas 5-7 grew past one fixer's room (11, 23, 28 items). W8h's script cannot change
// its keys without losing its resume cache, so the overflow moves to new areas in a new sub-run W8i (after W8h); W8h keeps its
// keys and runs the trimmed areas. Never-cut items stay in W8h where possible; W8i's first area takes the two that do not fit.
// Idempotent: tagged "(W8i split)".
const fs = require("fs");
const TAG = "(W8i split)";
const MOVES = [
  { src: "w8f-words-fake", key: "w8i-words-nc", title: "Words that must be true, carried from W8h: the guide's 'names only whose work holds the brief', a grouped pull-request promise kept after one is gone, a crash after the take-out pull request, one place per fact for refused cards, repository-create refusals, no money words for a session that spent nothing.", move: ["W8g-jt2-guide-only", "W8h-st2-grouped", "W8e-left-65", "W8e-left-67", "W8e-left-72", "W8e-left-73"] },
  { src: "w8f-words-fake", key: "w8i-tests-carried", title: "Carried tests: sessions settled before close, exact texts at the real daemon, 'Nothing ran.' and the money words of a session's end.", move: ["W8e-left-66", "W8e-left-70", "W8e-left-71", "W8e-left-74", "W8e-left-75"] },
  { src: "w8f-words-fake", key: "w8i-carried-minor", title: "Carried minor items: read points when a repository is linked, a joined project's docs pull requests, the host clock and rename-row reads.", move: ["W8e-left-68", "W8e-left-69", "W8e-left-78", "W8e-left-79"] },
  { src: "w8h-start-tests", key: "w8i-fake-drift", title: "The fake daemon in step with the real one for start words, waits and limits; the plan card's repeated title; the start check's wait read.", move: ["W8f-left-34", "W8f-left-36", "W8f-left-37", "W8f-left-39", "W8f-left-38"] },
  { src: "w8h-words-redo", key: "w8i-redo-words", title: "Words the W8h areas left: three names then 'and N more' for left-to-others lines, the gone-mark result and refusal, ADR 0123's wording, held lines once, a stale test comment, misplaced doc comments.", move: ["W8h-ghwd-lefttoothers", "W8h-st2-polish", "W8h-od3-adr", "W8h-ghw3-repeat", "W8g-jt2-stale", "W8h-st2-doccomments"] },
  { src: "w8h-words-redo", key: "w8i-redo-minor-a", title: "Minor corners the W8h areas left: a zone change used at once, the feed's clock, a Loading line before /health, a redo after Mark done, the review-pending window.", move: ["W8g-feed2-zone", "W8h-ghwd-clock", "W8h-od3-blank", "W8h-ghw3-redomark", "W8h-od3-redowindow"] },
  { src: "w8h-words-redo", key: "w8i-redo-minor-b", title: "Minor corners the W8h areas left: the fake daemon's closed field and mark_done code, the review worktree's GitHub read, the gone-sweep race.", move: ["W8g-jt2-fakeclosed", "W8h-ghw3-fakecode", "W8h-st2-reviewhere", "W8h-st2-race"] },
  { src: "w8h-words-redo", key: "w8i-redo-tests", title: "Tests the W8h areas left: the lapsed-line cases at the person's boundary, test hygiene, the intake banner's close error, recall's compose wiring, an exact sentence.", move: ["W8g-feed2-tests", "W8g-sm2-tmpdir", "W8g-jt2-closeerror", "W8h-od3-recalltest", "W8h-st2-exact"] },
];
const nc = (p) => /never cut\]/.test(String(p));
const idOf = (p) => { const m = String(p).match(/\]\s*([A-Za-z0-9-]+):/); return m ? m[1] : null; };
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => d.areas.find((a) => a.key === k);
  for (const m of MOVES) {
    const src = A(m.src); if (!src) throw new Error(`${m.src} not in ${P}`);
    let dst = A(m.key);
    if (!dst) {
      dst = JSON.parse(JSON.stringify(src)); dst.key = m.key; dst.title = m.title; dst.items = []; dst.problems = []; dst.acceptance = [];
      dst.decisions = (src.decisions || []).filter((x) => !String(x).includes(TAG)); dst.sub_run = "W8i"; dst.wave = 42; dst.depends_on = ["W8h merged"];
      d.areas.push(dst);
    }
    const moving = src.problems.filter((p) => m.move.includes(idOf(p)));
    src.problems = src.problems.filter((p) => !m.move.includes(idOf(p)));
    src.items = src.items.filter((x) => !m.move.includes(x));
    src.acceptance = (src.acceptance || []).filter((a) => !m.move.some((id) => String(a).startsWith(id + ":")));
    for (const p of moving) if (!dst.problems.includes(p)) dst.problems.push(p);
    dst.problems.sort((a, b) => (nc(b) ? 1 : 0) - (nc(a) ? 1 : 0) || m.move.indexOf(idOf(a)) - m.move.indexOf(idOf(b)));
    dst.items = dst.problems.map(idOf);
    dst.acceptance = dst.items.map((id) => `${id}: built with its failing-first case at the person's boundary, as the item says.`);
    for (const a of [src, dst]) a.counts = { items: a.items.length, never_cut: a.problems.filter(nc).length };
    dst.size = `${dst.counts.items} items, ${dst.counts.never_cut} never cut ${TAG}. Cut line: the never-cut items first, then the rest in order; the last may end in not_done with the evidence.`;
    dst.fix_scope = `Wave 8 area ${m.key}, sub-run W8i (wave 42), split from ${m.src} ${TAG}. Items in this order: ${dst.items.join(", ")}.`;
    const dec = `Session lead, 2026-12-02 12:50 UTC ${TAG}: ${m.src} was too large; ${m.key} (sub-run W8i, after W8h's merge) takes ${dst.items.join(", ")}. It owns, for these items, the files they name; build on W8h merged.`;
    dst.decisions = (dst.decisions || []).filter((x) => !String(x).includes(TAG)); dst.decisions.push(dec);
    if (Array.isArray(d.triage)) for (const t of d.triage) if (m.move.includes(t.n) && t.area === m.src) { t.area = m.key; t.note = `${String(t.note || "").replace(` ${TAG}`, "")} ${TAG}`; }
  }
  for (const k of ["w8h-start-tests", "w8f-words-fake", "w8h-words-redo"]) {
    const a = A(k);
    a.size = `Trimmed ${TAG}: ${a.counts.items} items, ${a.counts.never_cut} never cut. Cut line: the never-cut items first, then the rest in order; the last may end in not_done with the evidence. Items moved to W8i are not this area's.`;
    a.fix_scope = `Wave 8 area ${k}, sub-run W8h (wave 41) ${TAG}. Items in this order: ${a.items.join(", ")}.`;
    a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
    a.decisions.push(`Session lead, 2026-12-02 12:50 UTC ${TAG}: this area is trimmed to ${a.items.join(", ")}; the items it held before that are not listed here moved to W8i areas (${MOVES.filter((m) => m.src === k).map((m) => m.key).join(", ")}). Build only this list; the size line in your notes from the sub-run's start is out of date.`);
  }
  if (Array.isArray(d.sub_runs)) {
    let s = d.sub_runs.find((x) => x.name === "W8i");
    const keys = MOVES.map((m) => m.key);
    if (!s) { s = { name: "W8i", wave: 42, keys, depends_on_sub_runs: ["W8h"], note: "" }; d.sub_runs.push(s); }
    s.keys = keys;
    s.note = `W8i (session lead, 2026-12-02 ${TAG}): the overflow of W8h's areas 5-7, which grew past one fixer's room. Sequential, each from the branch of the one before, one merge at the end. Base: W8h merged. Never-cut items first (w8i-words-nc). Same rules as W8h.`;
    console.log(P, "W8i keys:", s.keys.join(", "));
  }
  for (const k of ["w8h-start-tests", "w8f-words-fake", "w8h-words-redo", ...MOVES.map((m) => m.key)]) { const a = A(k); console.log(" ", k, a.counts.items, "items,", a.counts.never_cut, "nc"); }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
for (const x of arr) for (const m of MOVES) if (m.move.includes(x.id) && x.area === m.src) x.area = m.key;
fs.writeFileSync(NCF, JSON.stringify(n, null, 2));
console.log("never-cut areas:", [...new Set(arr.map((x) => x.area))].join(", "));
