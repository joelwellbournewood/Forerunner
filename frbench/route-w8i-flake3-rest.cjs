// (w8i-win-flake3 rest) leftovers of fix/w8i-win-flake3 (f8d69d15): two sibling tests with the same click-after-change shape
// go to w8i-redo-tests (area 8, not started); the double list read on mount goes to w8j-start-truth; one note to final check. Idempotent.
const fs = require("fs");
const TAG = "(w8i-win-flake3 rest)", SRC = "Source: runW8-W8i-fix-w8i-win-flake3.json (f8d69d15) problems_left and same_pattern_elsewhere.";
const RT = [
  { id: "W8i-f3-inboxrace", severity: "minor", never_cut: false, text: "Same race shape as the Windows project-overview failure: apps/ui/test/inbox.test.tsx ('an answer the card cannot act on shows its options under the card, which stays open (U-034)', about lines 348-350) changes the stored request's options behind the page and then clicks 'Approve' on the card; an Inbox re-read in between replaces the button the test holds. Make the fake change the options when the answer arrives (a press-time knob, as pullRequestGoneAtPreview in apps/ui/test/fake-daemon.ts), keep every assertion; a case that holds the re-read proves it." },
  { id: "W8i-f3-stopallrace", severity: "minor", never_cut: false, text: "Same race shape: apps/ui/test/small-fixes.test.tsx ('starting a session under Stop all says what to do, from the daemon's 409', about lines 66-67) sets killActive then clicks confirm-start-session; a re-read of the start check or /health in between would disable the button and the click would send nothing. Add a press-time knob in the fake's POST /sessions; keep every assertion." },
];
const ST = [
  { id: "W8i-f3-doubleread", severity: "minor", never_cut: false, text: "The Overview reads each list twice every time it opens: RepositoryFiles (apps/ui/src/pages/project/SummaryTab.tsx) reads GET /projects/:id/pull-requests from useAsync and again from the effect `useEffect(() => { if (version) reload(); }, [version, reload])`, which also runs on mount; SummaryCard (/summary) and useOnGitHub (/github) do the same. With the real daemon each list read is a GitHub call. Skip the version effect's first run (or key it on a changed version) so one open is one read; a case that counts reads on open (pullRequestReads) and after a version change." },
];
const FINAL = { id: "W8i-f3-notes", run: "F-W8-1", never_cut: false, text: "w8i-win-flake3 notes: (1) Check the project-overview 'a pull request that no longer waits' case and the new 'W8i-win-flake3' reproduction case on windows-latest in the Desktop app run after merge-6. (2) The reproduction's answer() gives the client one timer turn inside act to read the held body; if the client ever reads bodies in a macrotask it needs a second turn. " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: TAG });
function add(a, items) {
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = (a.items || []).filter((x) => !items.some((i) => i.id === x));
  a.problems.push(...items.map(line)); a.items.push(...items.map((i) => i.id));
  a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-03 16:25 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from the Windows test fix. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8i-redo-tests"), RT); add(A("w8j-start-truth"), ST);
  if (Array.isArray(d.triage)) { d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG)); d.triage.push(...RT.map((i) => tri(i, "w8i-redo-tests")), ...ST.map((i) => tri(i, "w8j-start-truth"))); }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
    d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8i_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, ["w8i-redo-tests", "w8j-start-truth"].map((k) => `${k} ${JSON.stringify(A(k).counts)}`).join("; "));
}
