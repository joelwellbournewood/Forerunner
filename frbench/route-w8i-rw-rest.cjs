// Routes what W8i's w8i-redo-words (area 5) fix left (session lead, 2026-12-03 13:05 UTC): fix fe44731d not_done (12 items
// below the cut, not started) and new_problems. Review notes are added by a second section once the review is in.
// Tag "(w8i-redo-words rest)". Idempotent.
const fs = require("fs");
const TAG = "(w8i-redo-words rest)";
const SRC = "Sources: runW8-W8i-fix-w8i-redo-words.json (fe44731d) not_done and new_problems.";
const CARRY_A = ["W8h-wr7-doneline", "W8h-wr7-lowercase", "W8h-wr7-gistscope", "W8h-wr7-handoverids", "W8h-ct8-nomodellink", "W8h-ct8-toolnames"];
const CARRY_B = ["W8h-wr7-mobilechf", "W8i-wnc-notapplied", "W8i-wnc-answered", "W8i-tc-failedresult", "W8i-tc-cutword", "W8i-tc-heldreason"];
const J = [
  { id: "W8i-rw-e2eusd", severity: "tests", never_cut: true, text: "A money constant in the release scenarios (never cut, money test; area 5 fix): tests/e2e/src/scenario-world.ts keeps DEFAULT_SCENARIO_SESSION_CAP_USD_MICRO = 6_250_000, a USD constant, while the runtime's default session budget is now CHF 5.00 at the day's rate (defaultSessionCapUsdMicro); the scenarios pass only because their world sets the rate to 0.80. Build it with the runtime's helper and run one scenario at a rate other than 0.80 (1.25) so a drift between CHF and USD fails a release scenario." },
];
const MA = [
  { id: "W8i-rw-holdrepeat", severity: "minor", never_cut: false, text: "A hold said again for each session (area 5 fix): W8h-ghw3-repeat quiets only the log's person lines; the Overview's Last result and the Inbox's Update still say a held task's line again for each session that met it. Say an unchanged hold once (Next and the row keep it); a case." },
  { id: "W8i-rw-gonenames", severity: "minor", never_cut: false, text: "Names said twice (area 5 fix): the grouped gone sentence (prKeptGoneResultLine) can repeat names the 'Did N tasks' line already lists when two or more tasks' kept work is gone. Name each task once; a case." },
  { id: "W8i-rw-heldbyempty", severity: "minor", never_cut: false, text: "Less specific words (area 5 fix): heldByPullRequestsLine with an empty `by` and a number reads \"another Forerunner's pull request\"; when the holder is your other computer or a known login, say it as the per-task line does; a case." },
];
const MB = [
  { id: "W8i-rw-jsdoc", severity: "minor", never_cut: false, text: "Doubled doc comments (area 5 fix): 33 more places where a JSDoc block sits on top of another member's JSDoc (for example task-words.ts:455, api-types.ts:881, server.ts:1165 and 2533, request-words.ts:144 and 1029, apps/ui SummaryTab.tsx:38 and 97). Move each onto its member and widen the guard in redo-words-w8i.test.ts from three files to every .ts/.tsx under packages/*/src and apps/ui/src." },
];
// REVIEW SECTION (session lead, 2026-12-03 13:45 UTC): area 5 review passed; its non-blocking notes.
const SRCR = " Source: runW8-W8i-review-w8i-redo-words.json (pass).";
MA.push(
  { id: "W8i-rw-groupedrepeat", severity: "minor", never_cut: false, text: "Said twice on the Overview (area 5 review): lastResultBesideNext only rewrites a sentence equal to Next word for word; with two or more waiting pull requests the Last result's grouped sentence ('their pull requests open ...') still repeats Next, and for a title over 60 characters that ends on punctuation shortLine and shortLine(shortTitle(...)) differ, so the sentence is said twice. Compare by meaning (same tasks, same wait), not by string; cases for two waiting pull requests and a 60-character title ending in a dot." + SRCR },
  { id: "W8i-rw-blockerlength", severity: "minor", never_cut: false, text: "Lines over 100 characters (area 5 review): keptGoneBlockedSentence names up to three titles of up to 60 characters (about 230 characters; one long title already passes the consequence-line limit): name one task and a count as heldByOthersSentence does; while it shows, the Start dialog drops the 'Make ready' hint for draft tasks: keep it. monthKeptAtSentence's Math.max(12, ...) fallback can pass 100 characters with very large budgets: cap it. Cases." + SRCR },
);
MB.push(
  { id: "W8i-rw-fakebeside", severity: "minor", never_cut: false, text: "Fake drift ahead (area 5 review): the fake daemon has no copy of lastResultBesideNext; its SUMMARIES never hold the waiting-pull-request sentence, so it does not drift yet. Mirror it in the fake with a fake case and its real twin." + SRCR },
);
const RT = [
  { id: "W8i-rw-runnerwait", severity: "tests", never_cut: false, text: "A short wait on Windows (area 5 review): services/cloud-runner/test/runner.test.ts's new case at 1.25 (and its neighbours) waits with waitFor's 5 s default and fails with 'waitFor: nothing after 5000 ms'. Use the round's rule: at least 10 s and a message that names the state it last saw." + SRCR },
  { id: "W8i-rw-repeatcases", severity: "tests", never_cut: false, text: "Missing cases (area 5 review): W8h-ghw3-repeat has no restart case for the once-per-Start read of earlier sessions and no composed case where a changed hold line (another pull request, now merged) is said again; add both." + SRCR },
];
const FINAL = { id: "W8i-rw-notes", run: "F-W8-1", never_cut: false, text: "w8i-redo-words notes: (1) The W8g-jt2-stale race (Yes, then x before the answer) cannot be shown on the bench (the stand-in answers first); only the gated unit case reproduces it; the final check tries it on a slow live model. (2) W8h-od3-adr was a wording change in an ADR with no test. (3) Seven tests changed for design (start-tail-w8h 7.81 to 5.00; money.test moneyTooltip removed; monthKeptAtSentence keeps the name; holdgone and oneplace words); the review passed. (4) Review: the fixer's report names packages/runtime/test/runner.test.ts for the cloud-runner default-cap case; it is services/cloud-runner/test/runner.test.ts (it fails on base, passes now). Nothing written to GitHub changed (the status comment's lastSessionText uses titles only). " + TAG };
const G = { id: "W8i-rw-changelog", note: "UPDATE-LOG and CHANGELOG lines suggested by w8i-redo-words (check against what merged): UPDATE-LOG: 'w8i-redo-words (wave 8, W8i): default session budget is CHF 5.00 at the day's rate everywhere; no USD tooltips; the result names at most three held tasks; gone-mark words and Redo in the Start dialog; the stopped bar names its project; ADR 0123 wording; a held line is said once in the log; a setting closed right after Yes shows its new value; doc comments back on their members; a waiting pull request is said once on the Overview; 12 items below the cut carried to w8i-redo-minor-a and -b.' CHANGELOG: 'A session with no budget of its own can spend CHF 5.00 at the day's rate, as Settings and the Start dialog say.' / 'No money is shown in USD, tooltips included; the session meter's tooltip says what was spent in CHF.' / 'A session's result names at most three tasks held by other pull requests, then \"and N more\".' / 'A task whose kept work is gone: the Start dialog says to Redo it; the result names it once.' / 'A held task's line is said once in the session log, not at every Start.' / 'A setting confirmed with Yes and closed right away shows its new value.' / 'The Overview says a waiting pull request once: Next says when it opens, Last result says it waits for GitHub.' " + TAG };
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
  a.decisions.push(`Session lead, 2026-12-03 13:05 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8i-redo-words (not reached below the cut, or new). Items in this order: ${a.items.join(", ")}.`);
}
const src = JSON.parse(fs.readFileSync("/tmp/frbench/phaseE.json", "utf8")).areas.find((a) => a.key === "w8i-redo-words");
function carried(id) {
  const p = src.problems.find((x) => String(x).includes(`] ${id}:`)) || src.problems.find((x) => String(x).includes(id));
  if (!p) throw new Error(`no problem text for ${id}`);
  const m = String(p).match(/^\[([^\]]+)\]\s*[^:]+:\s*([\s\S]*)$/); const sev = m ? m[1].replace(/, never cut/, "") : "minor";
  if (m && /never cut/.test(m[1])) throw new Error(`${id} is never cut; it must not be carried silently`);
  return { id, severity: sev, never_cut: false, text: `(carried from w8i-redo-words, not started there) ${(m ? m[2] : String(p)).replace(/\s*\([^()]*rest\)\s*Sources:[\s\S]*$/, "")}` };
}
const CA = CARRY_A.map(carried), CB = CARRY_B.map(carried);
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8j-chf-budgets"), J); add(A("w8i-redo-minor-a"), [...CA, ...MA]); add(A("w8i-redo-minor-b"), [...CB, ...MB]); add(A("w8i-redo-tests"), RT);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...J.map((i) => tri(i, "w8j-chf-budgets")), ...[...CA, ...MA].map((i) => tri(i, "w8i-redo-minor-a")), ...[...CB, ...MB].map((i) => tri(i, "w8i-redo-minor-b")), ...RT.map((i) => tri(i, "w8i-redo-tests")));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
    d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8i_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, ["w8j-chf-budgets", "w8i-redo-minor-a", "w8i-redo-minor-b", "w8i-redo-tests"].map((k) => `${k} ${JSON.stringify(A(k).counts)}`).join("; "));
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...J.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8j-chf-budgets", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
const GF = "/tmp/frbench/phaseG-notes.json"; const g = JSON.parse(fs.readFileSync(GF, "utf8")); const garr = Array.isArray(g) ? g : (g.items || g.notes);
const gi = garr.findIndex((x) => x.id === G.id); if (gi >= 0) garr[gi] = G; else garr.push(G); fs.writeFileSync(GF, JSON.stringify(g, null, 2));
console.log("never-cut list", keep.length, "phaseG", garr.length);
console.log("sample carried:", CA[0].severity, CA[0].text.slice(0, 200));
