// Routes the Desktop app run 47033070006 (7544f56) Windows UI failure to W8i area 3 (session lead, 2026-12-03 05:20 UTC).
// Tag "(desktop 7544 flake)". Idempotent.
const fs = require("fs");
const TAG = "(desktop 7544 flake)";
const SRC = "Sources: /tmp/frbench/desktop-7544-win.log (Desktop app run 47033070006 on 7544f56, tauri build (windows-latest), step UI unit tests; re-run once at 05:20).";
const NC = [{ id: "W8i-win-takeout", severity: "tests", never_cut: true, text: "A test of a never-cut line that fails on the release gate's Windows runner (never cut: writing to another person's work): apps/ui/test/two-installs.test.ts 'w8i-words-nc, wave 8: a take-out cut by a crash after its pull request opened opens no second one (W8e-left-65)' > 'http: ...' failed at :3443 on windows-latest in the Desktop app run on 7544f56 (UI suite 1936 s): the card's outcome read 'Taking the work out: the answer comes in a moment.' where 'Opened #5 to take \\\"Write the about page in about.md\\\" out: merge it to remove the work, or close it to keep the work.' was expected. It passed on Linux and in CI's own Windows check. The case reads the card before the restart's sync has finished: wait on the sync's end (or poll GET /inbox until the outcome changes, with the suite's longer timeout), never a fixed sleep; check the file's other take-out cases the same way; run the file 10 times under load (or with the CPU limited) to show it holds; the assertion's words stay exactly as they are." }];
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const a = d.areas.find((x) => x.key === "w8i-carried-minor"); if (!a) throw new Error(P);
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !NC.some((i) => i.id === x));
  a.problems.splice(0, 0, ...NC.map(line)); a.items.splice(0, 0, ...NC.map((i) => i.id));
  a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-03 05:20 UTC ${TAG}: W8i-win-takeout first (a never-cut line's test that can turn the release gate red). Items in this order: ${a.items.join(", ")}.`);
  if (Array.isArray(d.triage)) { d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG)); d.triage.push(...NC.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: "w8i-carried-minor", evidence: SRC, note: `${TAG} never cut` }))); }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, a.counts, a.items.slice(0, 3));
}
