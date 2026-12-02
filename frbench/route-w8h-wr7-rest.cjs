// Routes what W8h's w8h-words-redo (area 7) fix left (session lead, 2026-12-02 20:45 UTC): fix 66a63d1 not_done and
// new_problems. Tag "(w8h-words-redo rest)". Idempotent. Review items: re-run with additions.
const fs = require("fs");
const TAG = "(w8h-words-redo rest)";
const SRC = "Sources: runW8-W8h-fix-w8h-words-redo.json (66a63d1).";
const NC = [
  { id: "W8h-wr7-leftboth", severity: "major", never_cut: false, text: "The Last result leaves out a task (area 7's new problem): result.ts's 'Left for next time' branch (~:668-689) returns before leftBehindSentences, so a session that left one task for its budget and another for someone's pull request (or GitHub) says nothing of the second in the Last result or the Update. Say both; a unit case and the Overview case." },
];
const RW = [
  { id: "W8h-wr7-oneplace", severity: "words", never_cut: false, text: "W8h-ghwd-oneplace (not done in area 7): the Overview's Last result and Next repeat the identical sentence for a waiting pull request ('\"Write the opening hours in open.md\": its pull request opens at your next Start once GitHub answers.' in both). The per-title sentence in the stored Last result anchors the shown-time rewrites (run-indicator.ts resultAfterWait/keptWorkGoneNow :86-131), so drop the repeat at display time (Next keeps it; Last result says it once in a shorter form) without breaking those rewrites; UI case." },
  { id: "W8h-wr7-doneline", severity: "words", never_cut: false, text: "Design section 5 rule 1 (area 7's new problem, pre-existing since W8h-ghwd-header): the header's Done line can reach about 140 characters ('Done: all 2 tasks. 1 pull request waits for you to merge, the docs pull request too, and 1 opens at your next Start once GitHub answers.'). Keep it within 80 (one count sentence, the rest in the Overview); also the header's docs count lags the Overview's list until the header is read again (W8d-left-8): read it with the same listing." },
  { id: "W8h-wr7-handoverids", severity: "words", never_cut: false, text: "Design section 5 rule 6 (area 7's new problem): the handover report's stuck lines still name tool ids and hook codes ('read_file docs/missing.md failed: ERROR: ENOENT ...', 'refused: path_not_allowed ...'), and they feed the docs task's brief. Split the person's words (what the agent could not do, in plain words) from the agent detail (kept for the docs task's brief only); exact-text case." },
  { id: "W8h-wr7-mobilechf", severity: "words", never_cut: false, text: "Design section 5 rule 7 (area 7's new problem, W8h-st5-chftwo's sibling): the state service and the phone say 'the current budget to CHF 15' / 'from CHF 150 to CHF 250' without two decimals (services/state-api, apps/ui/test/fake-state-service.ts, the mobile remote). Two decimals everywhere; cases on both." },
];
const FD = [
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
  a.decisions.push(`Session lead, 2026-12-02 20:45 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8h-words-redo's fix. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8i-words-nc"), NC);
  add(A("w8i-redo-words"), RW);
  add(A("w8i-fake-drift"), FD);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...NC.map((i) => tri(i, "w8i-words-nc")), ...RW.map((i) => tri(i, "w8i-redo-words")), ...FD.map((i) => tri(i, "w8i-fake-drift")));
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "words-nc", A("w8i-words-nc").counts, "redo-words", A("w8i-redo-words").counts, "fake-drift", A("w8i-fake-drift").counts);
}
