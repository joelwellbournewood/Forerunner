// Routes the CI 390 (b23f0e1) Windows unit-test timeout to W8i area 8 (session lead, 2026-12-03 10:15 UTC).
// Tag "(ci 390 timeout)". Idempotent.
const fs = require("fs");
const TAG = "(ci 390 timeout)";
const SRC = "Sources: /tmp/frbench/ci390-win.log (CI run 47073542632 on b23f0e1, check (windows-latest), Unit tests; re-run once at 10:08) and /tmp/frbench/ci389-win.log (the same test passed in 5.7 s at 9ee7151).";
const RT = [{ id: "W8i-win-docslock", severity: "tests", never_cut: false, text: "Git-heavy tests too close to their time limit on the Windows runner (CI's own check, a release gate): packages/runtime/test/loop-docs.test.ts 'this computer's copy: one lock per copy, and its Local only folder (merged-copy, ADR 0113)' > 'the watcher's refresh while a docs write has the copy on its branch waits for it; both finish and the copy ends on the default branch' timed out at 20 s on windows-latest at b23f0e1 (then EBUSY on its temp dir), while its neighbours took 19.5 s, 15.3 s and 7.2 s on the same slow run (5.7 s for this case at 9ee7151; about 2 s on Linux). Check first that nothing hangs (the docs write and the watcher's refresh both finish under the copy's lock, with close() now waiting for a running sync); then give the describe block's git-heavy cases the longer timeout the other Windows-slow cases use, with a comment saying why, and make the cleanup wait for the copy's git processes so a timeout cannot leave EBUSY. Never shorten what the case checks." }];
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const a = d.areas.find((x) => x.key === "w8i-redo-tests"); if (!a) throw new Error(P);
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !RT.some((i) => i.id === x));
  a.problems.push(...RT.map(line)); a.items.push(...RT.map((i) => i.id));
  a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-03 10:15 UTC ${TAG}: added W8i-win-docslock. Items in this order: ${a.items.join(", ")}.`);
  if (Array.isArray(d.triage)) { d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG)); d.triage.push(...RT.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: "w8i-redo-tests", evidence: SRC, note: TAG }))); }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, a.counts);
}
