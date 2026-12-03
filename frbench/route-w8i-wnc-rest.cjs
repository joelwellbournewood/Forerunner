// Routes what W8i's w8i-words-nc (area 1) left (session lead, 2026-12-03 02:20 UTC): fix 4c22a86 not_done and
// new_problems. Tag "(w8i-words-nc rest)". Idempotent. Review items: re-run with additions.
const fs = require("fs");
const TAG = "(w8i-words-nc rest)";
const SRC = "Sources: runW8-W8i-fix-w8i-words-nc.json (4c22a86), runW8-W8i-review-w8i-words-nc.json (fix-needed).";
const RW = [
  { id: "W8i-wnc-usdtip", severity: "words", never_cut: true, text: "Money in the wrong currency (never cut; area 1 review NB10, pre-existing): when something was spent, the Session page meter's title tooltip reads 'USD 0.00 at the day's rate; cap USD 6.25 at the day's rate'. Money the person reads is CHF only (design section 5 rule 7): say it in CHF or drop the tooltip; a UI case." },
  { id: "W8i-wnc-answered", severity: "words", never_cut: false, text: "An applied change card's Inbox line reads 'Done: You answered \"Yes\".' (area 1 review NB11, pre-existing), which echoes the click; say what happened or happens next (design section 3.8); exact-text case." },
];
const MN = [
  { id: "W8i-wnc-capsibling", severity: "major", never_cut: true, text: "Money figures that disagree (never cut; area 1 review NB5, W8h-wf6-capmigrate's sibling): defaultCapAtRate re-stores only the 0.80 pair (CHF 150 / USD 187.50), so a store first made at another rate and later started at a different one still disagrees (made with FORERUNNER_CHF_PER_USD=1.25, USD 120, then started without it: Settings CHF 150, /me CHF 96). Re-store whenever the stored CHF figure is the default CHF 150 the person never changed, keeping the CHF they saw; a case for each direction." },
  { id: "W8i-wnc-waitfield", severity: "minor", never_cut: false, text: "Sturdier than a regex (area 1's new problem, review NB8): pointAtWorkingNow (apps/ui SummaryTab.tsx:338) rewrites the daemon's stored wait sentence with a regex ending at '; then your session goes on.' (a period inside the wait clause leaves part of it behind). Give the summary a daemon field (for example lastSession.waitsToGoOn) and read it; the fake daemon in step." },
];
const MA = [
  { id: "W8i-wnc-takeoutpage", severity: "minor", never_cut: false, text: "Cost that grows with history (area 1 review NB6): finishTakeOuts lists merged-through records with limit 2000 without paging and queries each task's answered decision cards at every sync. Read only rows marked taken out (as W8e-left-65 asked), with paging; a case with more than the limit." },
  { id: "W8i-wnc-quoteregex", severity: "minor", never_cut: false, text: "A title with a double quote (area 1 review NB9): keptWorkGoneNow's GROUPED_PR_WAITS (run-indicator.ts) matches quoted names with [^\"\\n]*, so a task title containing a double quote can match mid-sentence and garble the rewrite. Match on the stored task ids or escape the titles; a unit case with such a title." },
];
const RT = [
  { id: "W8i-wnc-tests", severity: "tests", never_cut: false, text: "Tests area 1 left (review NB1, NB7): a real-daemon Overview case for W8h-wr7-leftboth (a task left for its budget and one left for someone else, both named in the Last result); a case for the chat or voice path's refused verdict ('Your Yes was not applied: ...', was 'Not changed: ...') and one for the remote watcher's drain recording not_applied on the card." },
];
const FINAL = { id: "W8i-wnc-live", run: "F-W8-1", never_cut: false, text: "w8i-words-nc live checks (review NB3, NB4, NB12): the persontask line needs a ready person task that waits on another task (from a real plan, or chat's task_dependencies); a task made with Who does it = Me is 'Needs your answer' and has no 'Change what it waits for'. The 'Nothing spent' line shows only when Stop now comes before the first model call returns (2 s after Start the in-flight call is billed, 'less than CHF 0.01'). " + TAG };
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
  a.decisions.push(`Session lead, 2026-12-03 03:00 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8i-words-nc. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  { const a = A("w8i-redo-words"); a.items = a.items.filter((x) => x !== "W8i-wnc-oneplace"); }
  add(A("w8i-redo-words"), RW);
  add(A("w8i-carried-minor"), MN);
  add(A("w8i-redo-minor-a"), MA);
  add(A("w8i-redo-tests"), RT);
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
    d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8i_leftovers.push(FINAL);
  }
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...RW.map((i) => tri(i, "w8i-redo-words")), ...MN.map((i) => tri(i, "w8i-carried-minor")), ...MA.map((i) => tri(i, "w8i-redo-minor-a")), ...RT.map((i) => tri(i, "w8i-redo-tests")));
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, ["w8i-redo-words","w8i-carried-minor","w8i-redo-minor-a","w8i-redo-tests"].map((k) => k + " " + JSON.stringify(A(k).counts)).join(" | "));
}
const GF = "/tmp/frbench/phaseG-notes.json";
const g = JSON.parse(fs.readFileSync(GF, "utf8"));
const garr = Array.isArray(g) ? g : (g.items || g.notes);
const gid = "W8i-wnc-oneplace-decision";
const gnote = { id: gid, note: "Session lead decision, 2026-12-03 02:20 UTC, revised 03:00 after area 1's review (NB2): ADR 0118's amendment of 2026-11-23 (L4-money-208) stands: a session's wait to go on stays on the run bar and Working now (each with its Cancel) and on the project's line (without a button); only the Overview's Last result points to it ('It waits to go on (see Working now).'). No further change. Also accepted: CancelWaitButton's one-line consequence shows on Home project rows too (design section 3). UPDATE-LOG line for phase G. " + TAG };
const gi = garr.findIndex((x) => x.id === gid); if (gi >= 0) garr[gi] = gnote; else garr.push(gnote);
fs.writeFileSync(GF, JSON.stringify(g, null, 2));
console.log("phaseG-notes", garr.length);

const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...RW.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8i-redo-words", note: TAG })), ...MN.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8i-carried-minor", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("never-cut list", keep.length);
