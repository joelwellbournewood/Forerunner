// Routes what W8i's w8i-redo-tests (area 8, the last W8i area) left (session lead, 2026-12-03 21:35 UTC): fix 95d5e62a
// not_done (12 items, none never cut) and new_problems. They become the fifth W8j area, w8j-carried-rest, after
// w8j-plain-words: their text is copied from w8i-redo-tests (which keeps the record). A REVIEW SECTION follows once the review
// is in. Tag "(w8i-redo-tests rest)". Idempotent.
const fs = require("fs");
const TAG = "(w8i-redo-tests rest)";
const SRC = "Sources: runW8-W8i-fix-w8i-redo-tests.json (95d5e62a) not_done and new_problems.";
const CARRY = ["W8i-ma-syncpage", "W8i-tc-watchheld", "W8i-ma-zonesetting", "W8i-f3-inboxrace", "W8i-f3-stopallrace", "W8i-mb-holdthinui",
  "W8i-wnc-tests", "W8i-rw-repeatcases", "W8i-fd-fakearchived", "W8i-fd-left36twin", "W8h-ct8-tests", "W8i-mb-e2eguard", "W8i-mb-biome"];
const WHY = {
  "W8i-tc-watchheld": " Area 8 found this is a behaviour change, not a missing test: runOnce (packages/runtime/src/models/watch.ts from about line 906) catches price-list and listModels errors into 'skipped' and writes the run; it has no branch for a credential-router hold. Do it as d8105e53 did for calibration under W8h-st5-heldjob: failing-first case, runtime.md entry.",
  "W8h-ct8-tests": " Area 8: about ten separate tests (cred-world, real-daemon, CostsTab, chat evals), each with its own fixtures; split across the area's room and say which were reached.",
  "W8i-mb-biome": " Also the noNonNullAssertion warnings in packages/runtime tests (anthropic-provider, billing-ports, sdk-driver, session, setup-validators): pnpm check's 22 lint warnings should end at 0.",
};
const NEW = [
  { id: "W8i-rt-uitsc", severity: "minor", never_cut: false, text: "Vitest strips types, so a UI test can pass in the UI suite while pnpm check (tsc over apps/ui) fails on it (it happened twice in area 8, fixed in 95d5e62a). Make the apps/ui test script typecheck first (or add the apps/ui tsc to the UI suite's command and to docs/maintainers/validation.md), so the suite a fixer runs catches it." },
];
const AREA = {
  key: "w8j-carried-rest", title: "What W8i left: the missing tests and fake drift, the press-time knobs, the Settings time zone row, the model watch's held call, and an Inbox sync that reads only what changed.",
  items: [], problems: [], decisions: [], u_entries: [], root_causes: ["W8i's last area ran out of room after its never-cut and earlier items; these were carried through several areas without being reached."],
  fix_scope: "Wave 8 area w8j-carried-rest, sub-run W8j (wave 43), the last W8j area: W8i's carried tests, fakes, guards and three small behaviour changes (time zone row, model watch held call, Inbox sync watermark).",
  files: ["apps/ui/test (fake-daemon.ts, inbox, small-fixes, real-daemon, CostsTab), packages/runtime (models/watch.ts, pr-answers.ts, cred-world), packages/state (human-request repo), apps/ui Settings, tests/e2e/src/gate5-daemon.ts, docs/maintainers (validation, runtime, state, apps)"],
  acceptance: ["Each item has a failing-first case or a stated reason; the Settings time zone row has a read-back, Undo and a Changes entry; the Inbox sync reads only cards changed since its watermark after the first read; pnpm check shows 0 lint warnings."],
  depends_on: ["W8i merged"], handoff_items: [], owner_questions: [], size: "One area, fourteen items, none never cut.", sub_run: "W8j", wave: 43,
};
const FINAL = { id: "W8i-rt-notes", run: "F-W8-1", never_cut: false, text: "w8i-redo-tests notes: no app source changed in area 8 (tests, test hygiene, CI and scripts only), so its before and after walks match; the refreshcase behaviour was already right on the base. " + TAG };
const tri = (id, text, area) => ({ n: id, item: `${id}: ${text}`, decision: "fix", area, evidence: SRC, note: TAG });
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  if (!d.areas.find((a) => a.key === AREA.key)) d.areas.push(JSON.parse(JSON.stringify(AREA)));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  const from = A("w8i-redo-tests"), to = A(AREA.key);
  to.problems = to.problems.filter((p) => !String(p).includes(TAG)); to.items = to.items.filter((x) => !CARRY.includes(x) && !NEW.some((i) => i.id === x));
  const lines = [];
  for (const id of CARRY) {
    const p = from.problems.find((x) => String(x).includes(`] ${id}:`));
    if (!p) throw new Error(`${id} not in w8i-redo-tests (${P})`);
    let s = String(p).replace(/ \(carry zonesetting\)/g, "").replace(/ \(w8i-redo-minor-b rest\)/g, "").replace(/ \(w8i-win-flake3 rest\)/g, "");
    lines.push(`${s}${WHY[id] || ""} Carried: area 8 (w8i-redo-tests) did not reach it. ${TAG}`); to.items.push(id);
  }
  to.problems.push(...lines);
  for (const i of NEW) { to.problems.push(`[${i.severity}] ${i.id}: ${i.text} ${TAG} ${SRC}`); to.items.push(i.id); }
  to.counts = { items: to.items.length, never_cut: to.problems.filter((p) => /never cut\]/.test(String(p))).length };
  to.decisions = (to.decisions || []).filter((x) => !String(x).includes(TAG));
  to.decisions.push(`Session lead, 2026-12-03 21:35 UTC ${TAG}: carried ${CARRY.join(", ")} from w8i-redo-tests (not reached there) and added ${NEW.map((i) => i.id).join(", ")}. Order: the three behaviour changes first (syncpage, watchheld, zonesetting), then the knobs and tests, then guards. Items: ${to.items.join(", ")}.`);
  if (Array.isArray(d.sub_runs)) { const s = d.sub_runs.find((x) => x.name === "W8j"); if (s && !s.keys.includes(AREA.key)) s.keys.push(AREA.key); }
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...CARRY.map((id) => tri(id, "carried from w8i-redo-tests", AREA.key)), ...NEW.map((i) => tri(i.id, i.text, AREA.key)));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
    d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8i_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, AREA.key, JSON.stringify(to.counts), "W8j keys", JSON.stringify((d.sub_runs || []).find((x) => x.name === "W8j")?.keys));
}
