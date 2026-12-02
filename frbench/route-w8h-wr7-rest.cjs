// Routes what W8h's w8h-words-redo (area 7) fix left (session lead, 2026-12-02 20:45 UTC): fix 66a63d1 not_done and
// new_problems. Tag "(w8h-words-redo rest)". Idempotent. Review items: re-run with additions.
const fs = require("fs");
const TAG = "(w8h-words-redo rest)";
const SRC = "Sources: runW8-W8h-fix-w8h-words-redo.json (66a63d1), runW8-W8h-review-w8h-words-redo.json (fix-needed), runW8-W8h-fixup-w8h-words-redo.json (8c46510).";
const NC = [
  { id: "W8h-wr7-leftboth", severity: "major", never_cut: false, text: "The Last result leaves out a task (area 7's new problem): result.ts's 'Left for next time' branch (~:668-689) returns before leftBehindSentences, so a session that left one task for its budget and another for someone's pull request (or GitHub) says nothing of the second in the Last result or the Update. Say both; a unit case and the Overview case." },
];
NC.push({ id: "W8h-wr7-ghwaitline", severity: "words", never_cut: true, text: "A sentence that stops being true (never cut; area 7 review NB1): once GitHub answers again, the project line still reads 'Waiting for GitHub: 1 task' until the next Start (the same pattern W8h-wf6-headeropens fixed for pull requests). Say what is true after GitHub returns (the task runs at the next Start); a case with GitHub cut and restored, before the Start." });
const RW = [
  { id: "W8h-wr7-oneplace", severity: "words", never_cut: false, text: "W8h-ghwd-oneplace (not done in area 7): the Overview's Last result and Next repeat the identical sentence for a waiting pull request ('\"Write the opening hours in open.md\": its pull request opens at your next Start once GitHub answers.' in both). The per-title sentence in the stored Last result anchors the shown-time rewrites (run-indicator.ts resultAfterWait/keptWorkGoneNow :86-131), so drop the repeat at display time (Next keeps it; Last result says it once in a shorter form) without breaking those rewrites; UI case." },
  { id: "W8h-wr7-doneline", severity: "words", never_cut: false, text: "Design section 5 rule 1 (area 7's new problem, pre-existing since W8h-ghwd-header): the header's Done line can reach about 140 characters ('Done: all 2 tasks. 1 pull request waits for you to merge, the docs pull request too, and 1 opens at your next Start once GitHub answers.'). Keep it within 80 (one count sentence, the rest in the Overview); also the header's docs count lags the Overview's list until the header is read again (W8d-left-8): read it with the same listing. Also (area 7 review NB2, NB7 and fixup new problems): mixes with a needs-you task or an unopened pull request still pass 80 ('Done: all 2 tasks. 1 pull request and the docs one wait for you to merge, and 1 opens at your next Start once GitHub answers.', 125); a '1' without its noun ('..., and 1 opens at your next Start ...' after the docs-only clause; '1 needs you on the Overview' after a pull-request count); a waiting take-out pull request ('Taken out in #9 (waiting for you to merge)') is not counted among those that wait for Merge. Give the Done line one short form within 80 with nouns on every count." },
  { id: "W8h-wr7-lowercase", severity: "words", never_cut: false, text: "Refusals in lower case (area 7 review NB4, W8g-od2-lowercase's siblings): packages/runtime/src/.../project.ts:160 'there is no previous project to go back to', request.ts:58/62 and device.ts:21-36. Make them sentences the person reads; exact-text cases." },
  { id: "W8h-wr7-gistscope", severity: "words", never_cut: false, text: "Two readings that look like they disagree (area 7 review NB8, NB9): after a Start that only opened a kept pull request, the Last result says 'Left 1 reviewed pull request for you to merge.' (this session) while the header says '2 pull requests wait ...' (the project); and the Sessions row gist of a GitHub-away Start reads 'Nothing finished.' while its result says GitHub still did not answer. Make the session's words say they are about this session and let the gist name the GitHub wait; UI cases." },
  { id: "W8h-wr7-handoverids", severity: "words", never_cut: false, text: "Design section 5 rule 6 (area 7's new problem): the handover report's stuck lines still name tool ids and hook codes ('read_file docs/missing.md failed: ERROR: ENOENT ...', 'refused: path_not_allowed ...'), and they feed the docs task's brief; `fr jobs reports` (packages/runtime/src/jobs/cli.ts:111) still prints '<n> stuck place(s), session <raw status>, docs task <id> (<path>)' (area 7 review NB5). Split the person's words (what the agent could not do, in plain words) from the agent detail (kept for the docs task's brief only); exact-text case." },
  { id: "W8h-wr7-mobilechf", severity: "words", never_cut: false, text: "Design section 5 rule 7 (area 7's new problem, W8h-st5-chftwo's sibling): the state service and the phone say 'the current budget to CHF 15' / 'from CHF 150 to CHF 250' without two decimals (services/state-api, apps/ui/test/fake-state-service.ts, the mobile remote). Two decimals everywhere; cases on both." },
];
const MN = [
  { id: "W8h-wr7-minor", severity: "minor", never_cut: false, text: "Area 7 review minor items: (NB6) result.ts:345 leftBehindSentences sits between leftToOthersLines' doc comment and its function: move the comment back; (NB10) the handover report's sessionTime is in the person's zone while its date (notification title, docs task title) is UTC now.slice(0,10), so they can disagree near midnight: use the person's zone for both; (NB11) scripts/handover-live.test.ts asserts 'It made the change in pull request #N', which is printed for in_review too: assert the outcome as before." },
];
const FINAL = { id: "W8h-wr7-live", run: "F-W8-1", never_cut: true, text: "w8h-words-redo live checks (area 7 review NB12): the handover test at a real subscription limit (the Inbox report's words, no docs task filed, no paid Start after); the continuation's run bar at a real reset; the conflict card's steps on real GitHub; the two-home Update line. " + TAG };
const FD = [
  { id: "W8h-wr7-fakeresolve", severity: "tests", never_cut: false, text: "Fake daemon drift (area 7 review NB3, W8g-od2-lowercase's siblings): the fake's repo.take_over, repo.create, budget.set and project.switch resolve by exact name (projectByRef) and answer NO_SUCH_PROJECT_WORDS where the daemon says NO_PROJECT_OPEN_WORDS (no project open) or severalProjectsWords (partial match). Resolve as the daemon does; fake-vs-real cases." },
  { id: "W8h-wr7-fakeplanning", severity: "tests", never_cut: false, text: "Fake daemon gap (area 7's new problem): the fake never models a running session in its planning phase, so the continuation's run bar words (W8g-sm2-runbar) are covered only by real-daemon and unit cases. Model the planning phase in apps/ui/test/fake-daemon.ts and add the UI case." },
];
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
  a.decisions.push(`Session lead, 2026-12-02 20:45 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8h-words-redo's fix, review and fixup. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8i-words-nc"), NC);
  add(A("w8i-redo-words"), RW);
  add(A("w8i-fake-drift"), FD);
  add(A("w8i-carried-minor"), MN);
  if (d.final_check_additions && Array.isArray(d.final_check_additions.w8f_leftovers)) {
    d.final_check_additions.w8f_leftovers = d.final_check_additions.w8f_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8f_leftovers.push(FINAL);
  }
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...NC.map((i) => tri(i, "w8i-words-nc")), ...RW.map((i) => tri(i, "w8i-redo-words")), ...FD.map((i) => tri(i, "w8i-fake-drift")), ...MN.map((i) => tri(i, "w8i-carried-minor")));
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "words-nc", A("w8i-words-nc").counts, "redo-words", A("w8i-redo-words").counts, "fake-drift", A("w8i-fake-drift").counts, "carried-minor", A("w8i-carried-minor").counts);
}

const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...NC.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8i-words-nc", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
