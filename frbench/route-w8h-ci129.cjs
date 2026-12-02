// Routes the Desktop app run 46954823794 (bf9f595) Windows UI flake to W8i (session lead, 2026-12-02 20:45 UTC).
// Tag "(desktop 129 flake)". Idempotent.
const fs = require("fs");
const TAG = "(desktop 129 flake)";
const SRC = "Sources: /tmp/frbench/desktop129-win.log (Desktop app run 46954823794 on bf9f595, tauri build (windows-latest), step UI unit tests; re-run once).";
const TC = [{ id: "W8h-win-flake2", severity: "tests", never_cut: false, text: "A Windows timing failure in the release gate (the Desktop app workflow, whose build the owner installs): apps/ui/test/project-overview.test.tsx 'a pull request that no longer waits: the row says why, and no folder is shown' (:670-684) failed on windows-latest in the Desktop app run on bf9f595 with 'Unable to find an element by: [data-testid=\"pr-preview-error\"]' at :679 (findByTestId's default 1 s) while the UI suite took 1957 s; CI's own Windows check passed on the same commit, and area 6 did not touch the test. Make the case wait on the fake daemon's answer (or give it the suite's longer find timeout as other slow cases do), check the other findBy-after-click cases in the file the same way, and run the UI suite on windows under load (or with the runner's CPU limited) 10 times to show it holds." }];
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const a = d.areas.find((x) => x.key === "w8i-tests-carried"); if (!a) throw new Error(P);
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !TC.some((i) => i.id === x));
  const k = a.problems.filter((p) => /never cut\]/.test(String(p))).length;
  const kItems = a.items.filter((x) => a.problems.some((p) => /never cut\]/.test(String(p)) && String(p).includes(`] ${x}:`))).length;
  a.problems.splice(k, 0, ...TC.map(line)); a.items.splice(kItems, 0, ...TC.map((i) => i.id));
  a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-02 20:45 UTC ${TAG}: added W8h-win-flake2 right after the never-cut items (it can turn the release gate red). Items in this order: ${a.items.join(", ")}.`);
  if (Array.isArray(d.triage)) { d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG)); d.triage.push(...TC.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: "w8i-tests-carried", evidence: SRC, note: TAG }))); }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, a.counts, a.items.slice(0, 5));
}
