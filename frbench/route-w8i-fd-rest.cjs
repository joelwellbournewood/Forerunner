// Routes what W8i's w8i-fake-drift (area 4) left (session lead, 2026-12-03 11:35 UTC): fix a992fa6 not_done and
// new_problems (the default session cap and the other budgets are already routed by plan-w8j-chf.cjs) and the review's
// non-blocking notes (review passed). Tag "(w8i-fake-drift rest)". Idempotent.
const fs = require("fs");
const TAG = "(w8i-fake-drift rest)";
const SRC = "Sources: runW8-W8i-fix-w8i-fake-drift.json (a992fa6), runW8-W8i-review-w8i-fake-drift.json (pass).";
const J = [
  { id: "W8i-fd-capmoneyusd", severity: "major", never_cut: true, text: "Money figure kept at an old rate (never cut; area 4 review): settings-view's capMoney returns the session-budget row's stored usdMicro, which goes stale once the day's rate moves (the CHF shown is right). Build every usdMicro a view returns from the CHF the person set at the day's rate with the same helper as the other budgets, so no reader (the UI, the phone, chat) can show or compare a stale dollar figure; a case at 0.70, 0.80 and 1.25." },
];
const RT = [
  { id: "W8i-fd-docscheck", severity: "tests", never_cut: false, text: "The docs check checks nothing in a worktree (area 4 fix and review): pnpm docs:check prints 'nothing was checked' in a worktree unless given --base, so pnpm check stays green without the docs check. Make it find the base itself (the merge-base with origin/claude/nifty-knuth-f9udt0, or DOCS_CHECK_BASE) and fail loudly when it cannot, so a module change without its doc is caught in every worktree; a case." },
  { id: "W8i-fd-fakearchived", severity: "minor", never_cut: false, text: "Fake drift (area 4 review): the fake daemon's resolveFake does not filter projects by status the way the daemon's matchProjects may (archived projects); match the daemon, with a fake case and its real twin." },
  { id: "W8i-fd-left36twin", severity: "minor", never_cut: false, text: "W8f-left-36's fake readyClauseOf change has no new real-daemon twin (area 4 review); S-9's real-daemon Make ready cases cover the daemon side: add a twin that reads the same clause through the real daemon." },
];
const MA = [
  { id: "W8i-fd-requestid", severity: "minor", never_cut: false, text: "An id in a sentence the person reads (area 4 review; was there before): the session review's correction text still carries a request id. Design section 5: no ids in person-facing words; say what was corrected in plain words; a case." },
];
const FINAL = { id: "W8i-fd-notes", run: "F-W8-1", never_cut: false, text: "w8i-fake-drift notes (review passed): (1) validation rule 3: the fake daemon changes landed in the commit after each daemon change (d6299268 then b8f0e6bf; 38b9b15a then fd9161ac), same branch, merged together. (2) The case 'the default CHF 150.00 made at 0.80, started at 1.25 and 0.70' passes on base too (W8i-wnc-capsibling already re-stored the marked default): a regression guard, not failing-first. (3) The plan card's under-row review note cannot be walked on the bench (the stand-in gives no small task budgets): unit and real-daemon cases only; the final check walks it with a small task budget. (4) With namesWaiting the start check's waiting-work figure under 'ask' or a mixed policy now includes tasks it used to subtract: it matches the line's words; the final check reads the line and figure together. " + TAG };
const G = { id: "W8i-fd-changelog", note: "CHANGELOG/UPDATE-LOG lines suggested by w8i-fake-drift (check against what merged; W8j covers project and task budgets): 'Your monthly cap and a session's budget are the CHF amounts you set; what they allow in US dollars follows the day's exchange rate (W8i-chf-anchor).' and 'The plan card's review note sits under its task without repeating the title; its foot line fits in 100 characters (W8f-left-34).' " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
function counts(a) { a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length }; }
function add(a, items) {
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = (a.items || []).filter((x) => !items.some((i) => i.id === x));
  const k = a.problems.filter((p) => /never cut\]/.test(String(p))).length;
  const kItems = a.items.filter((x) => a.problems.some((p) => /never cut\]/.test(String(p)) && String(p).includes(`] ${x}:`))).length;
  const nc = items.filter((i) => i.never_cut), rest = items.filter((i) => !i.never_cut);
  a.problems.splice(k, 0, ...nc.map(line)); a.items.splice(kItems, 0, ...nc.map((i) => i.id));
  a.problems.push(...rest.map(line)); a.items.push(...rest.map((i) => i.id));
  counts(a);
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-03 11:35 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8i-fake-drift's fix and review. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8j-chf-budgets"), J); add(A("w8i-redo-tests"), RT); add(A("w8i-redo-minor-a"), MA);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...J.map((i) => tri(i, "w8j-chf-budgets")), ...RT.map((i) => tri(i, "w8i-redo-tests")), ...MA.map((i) => tri(i, "w8i-redo-minor-a")));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
    d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8i_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, ["w8j-chf-budgets", "w8i-redo-tests", "w8i-redo-minor-a"].map((k) => `${k} ${JSON.stringify(A(k).counts)}`).join("; "));
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...J.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8j-chf-budgets", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
const GF = "/tmp/frbench/phaseG-notes.json"; const g = JSON.parse(fs.readFileSync(GF, "utf8")); const garr = Array.isArray(g) ? g : (g.items || g.notes);
const gi = garr.findIndex((x) => x.id === G.id); if (gi >= 0) garr[gi] = G; else garr.push(G); fs.writeFileSync(GF, JSON.stringify(g, null, 2));
console.log("never-cut list", keep.length, "phaseG", garr.length);
