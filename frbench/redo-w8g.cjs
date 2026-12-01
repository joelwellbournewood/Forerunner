// Session lead, 2026-12-01 ~10:55 UTC: the machine was replaced at ~10:26 and W8g's first run (wf_fe3a49b9-5a5) lost its code.
// Records the redo scope in phaseE.json and wave8-plan.json (idempotent; tag "(W8g redo)").
const fs = require("fs");
const TAG = "(W8g redo)";
const GHW = `Session lead, 2026-12-01 10:55 UTC ${TAG}: REDO. The cloud machine was replaced at about 10:26 UTC and this area's first build was lost before it was pushed (fix 10e6be7, review fix-needed with 7 blocking findings, fixup bf2e2b8: 11 signed commits). Nothing of it is in the repository; the base is 065fe44 as before. Its reports survive and are a map, not the truth: /tmp/frbench/runW8-W8g-lost-fix-w8g-github-work.json (what the fix built, where, its failing-first cases), runW8-W8g-lost-review-w8g-github-work.json (the reviewer's blocking B1 to B7 and non-blocking findings: avoid each from the start) and runW8-W8g-lost-fixup-w8g-github-work.json (how the fixup fixed B2 with W8f-left-3's lapsed line, B4, B5, B6, B7 and W8f-left-4). Check every file:line against the code before relying on it. Scope of the redo (the 08:25 routing stands): W8f-left-1 (rule (A), built from the start with what B4, B5, B6 and B7 found: never 'ready to continue' after 'could not begin'; a kept wait survives a review-only pass and a restart; a real-daemon case; a restart case for the kept repository address), then W8f-left-3 (the lapsed-line case, failing first), then W8f-left-4 (the held task's Tasks row and drawer in Next's words, no Pause, no 'runs at your next Start'), then W8f-left-6. W8f-left-2 and W8f-left-5 are NOT this area's in the redo: they are in W8h's first area w8h-github-work-rest with B5's composed case, W8f-left-4's UI width cases, the user-guide line, the push risk and the ADR 0122 line; B3 ('the next Start opens its pull request' while Start is refused) is the first item of w8g-start-money. The reviewer judges this area against this scope. The 06:20 UTC note that stood here was for the first run's fixup and is withdrawn.`;
const OD = `Session lead, 2026-12-01 10:55 UTC ${TAG}: REDO. The cloud machine was replaced at about 10:26 UTC and this area's first fix (c4c8f9e, 15 signed commits: 13 of 14 items, all six never-cut items built; the review had not finished) was lost before it was pushed. The base is the redone w8g-github-work branch. The first fix's report is a map, not the truth: /tmp/frbench/runW8-W8g-lost-fix-w8g-own-devices.json (what was built, where, the failing-first proofs, why W8f-left-9 case (b) stays a failing case with the quoted decision: /tmp/frbench/w8g-own-devices-W8f-left-9b-failing-case.patch, and why no migration was taken). Check every file:line against the code before relying on it. Same scope and order as before: the never-cut items first (W8f-left-7, -8, -9, -10, -68, -11), then the rest.`;
const REST = `Session lead, 2026-12-01 10:55 UTC ${TAG}: W8g was redone after the machine was replaced at about 10:26 UTC. This area's items were written against the first run's lost code (file:line in them may point at code that is no longer there): read them against the redone w8g-github-work (its reports are /tmp/frbench/runW8-W8g-{fix,review,fixup}-w8g-github-work.json once W8g has run; the lost run's are runW8-W8g-lost-*.json) and build what is still missing.`;
for (const f of ["/tmp/frbench/phaseE.json", "/tmp/frbench/wave8-plan.json"]) {
  const j = JSON.parse(fs.readFileSync(f, "utf8"));
  const area = (k) => j.areas.find((a) => a.key === k);
  const g = area("w8g-github-work");
  g.decisions = g.decisions.filter((d) => !d.includes(TAG) && !d.includes("(session lead, 06:20 UTC fixup note)"));
  g.decisions.unshift(GHW);
  const o = area("w8g-own-devices");
  o.decisions = o.decisions.filter((d) => !d.includes(TAG));
  o.decisions.unshift(OD);
  const r = area("w8h-github-work-rest");
  if (r) { r.decisions = (r.decisions || []).filter((d) => !d.includes(TAG)); r.decisions.unshift(REST); }
  if (Array.isArray(j.triage)) for (const t of j.triage) if (t.area === "w8g-github-work" && ["W8f-left-2", "W8f-left-5"].includes(t.n)) t.note = `${TAG} moved to w8h-github-work-rest for the redo (see the area's first decision). ` + String(t.note || "").replace(/^\(W8g redo\)[^.]*\. /, "");
  const s = j.sub_runs && j.sub_runs.find((x) => x.name === "W8g");
  if (s && !s.note.includes(TAG)) s.note += ` Session lead, 2026-12-01 10:55 UTC ${TAG}: the machine was replaced at about 10:26 UTC; the first run (wf_fe3a49b9-5a5) lost its code (github-work done, own-devices fixed); W8g runs again from 065fe44 with the first run's reports as maps (each area's first decision).`;
  fs.writeFileSync(f, JSON.stringify(j, null, 2));
  console.log(f, "ok", !!r, !!s);
}
