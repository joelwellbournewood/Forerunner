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

// ===== REVIEW SECTION (session lead, 2026-12-03 22:14 UTC): review:w8i-redo-tests passed with nothing blocking
// (runW8-W8i-review-w8i-redo-tests.json). Its non-blocking items are classed by the never-cut rule: a red run that still
// uploads installers while the setup guide says it has none, a 'connected' pill that stays green with the service stopped,
// and a Last result that may still read two pull requests waiting are false things the person reads: never cut, first in
// w8j-carried-rest. Tag "(w8i-redo-tests review rest)". Idempotent; runs after the section above.
{
  const RTAG = "(w8i-redo-tests review rest)";
  const RSRC = "Source: runW8-W8i-review-w8i-redo-tests.json (review of 95d5e62a, verdict pass) non_blocking.";
  const RNC = [
    { id: "W8i-rv8-redinstallers", area: "w8j-carried-rest", severity: "major", never_cut: true, text: "A false sentence the person reads, about what they install (never cut): W8i-win-jobtime (37fb3b4e) moved the Desktop app workflow's UI and approvals-web unit tests into their own ui-unit job beside build, so a run whose UI unit tests fail still uploads installers from the build job, while docs/setup-guide.md (about line 388) says 'A red run has no installers: something failed its tests' (already untrue when only the window job fails). The owner installs from these runs before a release. Fix: installers are uploaded only when every test job of the run passed (for example a last job that needs build, ui-unit and the window check and uploads the installers build left, or build's upload gated on ui-unit), keeping W8i-win-jobtime's job-time gain on Windows; a scripts/desktop-workflow.test.ts case pins the needs; the setup guide sentence stays true (or says exactly what a red run means). Check on GitHub: one run with a deliberately failing UI unit test on a scratch branch has no installers (or say why that cannot be run, for F)." },
    { id: "W8i-rv8-connectedpill", area: "w8j-carried-rest", severity: "major", never_cut: true, text: "A false status the person reads (never cut; pre-existing): on the bench the 'connected' pill stays green while Forerunner's background service is stopped (area 8 review, walk B, screens 14-15 in /tmp/frbench/review-w8i-redo-tests/steps/). Find the pill in apps/ui, make it follow the real connection (the event stream or /health failing) within a few seconds and come back when the service does, with a UI case through the fake daemon and a real-daemon or Playwright case that stops the service; the words follow design section 5." },
    { id: "W8i-rv8-lastresultmerged", area: "w8j-carried-rest", severity: "major", never_cut: true, text: "Possibly a false sentence the person reads (never cut; pre-existing): after task A's pull request was closed and task B's merged on GitHub (A's change reached main through B), the Overview's Last result still says 'This session left 2 reviewed pull requests for you to merge' (area 8 review, walk C, screens 22 and 25). W8d's L4i-left-9 added a 'Since then' line for closed records (packages/runtime/src/daemon/views.ts mergedSinceLine; merged and merged_through counted). Walk this case on the bench: if no 'Since then' line says what happened to both (#A closed without merging, #B merged), or the paragraph can be read as two still waiting, fix it so the Last result says what is true now, with an exact-text case (views test and a UI case) for closed + merged, merged_through, and both closed." },
  ];
  const RMINOR = [
    { id: "W8i-rv8-phoneclient", area: "w8j-carried-rest", severity: "tests", text: "W8i-tc-refreshcase's phone case enqueues the remote command straight into the store (remoteCommand.enqueue plus watcher.drain); drive it through the phone's own client (apps/approvals-web's API client or the relay path the phone uses), so the case starts where the person starts." },
    { id: "W8i-rv8-takeoutdone", area: "w8j-plain-words", severity: "words", text: "The take-out card's Done line is three sentences (area 8 review, walk C, screen 20: 'Opened #5 ...'). Design section 5: one sentence read at a glance. Make it one sentence that keeps the pull request number and what merging it does; update its assertions (inbox and real-daemon take-out cases)." },
  ];
  const RG = [
    { id: "W8i-rv8-docscheckbase", note: "At hand-over: scripts/docs-check.mjs BASE_CANDIDATES (W8i-fd-docscheck, 148d30f3) names this round's branch ('origin/claude/nifty-knuth-f9udt0', 'claude/nifty-knuth-f9udt0') before 'origin/main'. After the round it goes stale, and on main a leftover remote-tracking ref of that name would widen the diff the check reads. Read the base from config (or DOCS_CHECK_BASE only) or drop the round's names when the round is merged to main; keep the 'fails with a sentence when no base is found' case. " + RTAG },
    { id: "W8i-rt-changelog", note: "UPDATE-LOG and CHANGELOG lines for w8i-redo-tests (tests, CI and scripts only; the Desktop app workflow now runs the UI unit tests in their own job; the docs check finds its base and fails without one): see /tmp/frbench/runW8-W8i-fix-w8i-redo-tests.json notes_for_other_areas and the review's claims_checked. " + RTAG },
  ];
  const RFINAL = { id: "W8i-rv8-notes", run: "F-W8-1", never_cut: false, text: "w8i-redo-tests review notes: the fixer left W8h-ct8-tests, W8i-wnc-tests and W8i-tc-watchheld undone while doing later items (its 'room ran out ... in the given order' for W8i-wnc-tests is not accurate); all three are in w8j-carried-rest. The 'Also' part of W8i-tc-refreshcase (per-reader cases after a Redo) is covered by the w8i-carried-minor fixup (packages/runtime/test/credential-ask-figure.test.ts, kept-start-estimates.test.ts, the real-daemon cases). The recall case checks the absence of 'works on' only on recall_open's record (the hit line is asserted exactly). The UI-typecheck guard is W8i-rt-uitsc and the 22 lint warnings are W8i-mb-biome, both in w8j-carried-rest. " + RTAG };
  const rline = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${RTAG} ${RSRC}`;
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    const touched = new Set([...RNC, ...RMINOR].map((i) => i.area));
    for (const k of touched) { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); a.problems = a.problems.filter((p) => !String(p).includes(RTAG)); a.items = a.items.filter((x) => ![...RNC, ...RMINOR].some((i) => i.id === x)); }
    for (const i of [...RNC].reverse()) {
      const a = d.areas.find((x) => x.key === i.area);
      const k = a.problems.filter((p) => /never cut\]/.test(String(p))).length;
      const kItems = a.items.filter((x) => a.problems.some((p) => /never cut\]/.test(String(p)) && String(p).includes(`] ${x}:`))).length;
      a.problems.splice(0, 0, rline(i)); a.items.splice(0, 0, i.id); void k; void kItems;
    }
    for (const i of RMINOR) { const a = d.areas.find((x) => x.key === i.area); a.problems.push(rline(i)); a.items.push(i.id); }
    for (const k of touched) {
      const a = d.areas.find((x) => x.key === k);
      a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
      a.decisions = (a.decisions || []).filter((x) => !String(x).includes(RTAG));
      const mine = [...RNC, ...RMINOR].filter((i) => i.area === k).map((i) => i.id);
      a.decisions.push(`Session lead, 2026-12-03 22:14 UTC ${RTAG}: from the area 8 review's non-blocking items: ${mine.join(", ")}.${k === "w8j-carried-rest" ? " The three never-cut items come first (redinstallers, connectedpill, lastresultmerged), then the three behaviour changes, then the rest." : ""}`);
      if (k === "w8j-carried-rest") { a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut.`; a.title = "What W8i left: a red Desktop run never ships installers, a 'connected' pill and a Last result that say what is true, then the missing tests and fake drift, the press-time knobs, the Settings time zone row, the model watch's held call, and an Inbox sync that reads only what changed."; }
    }
    if (Array.isArray(d.triage)) {
      d.triage = d.triage.filter((t) => !String(t.note || "").includes(RTAG));
      d.triage.push(...[...RNC, ...RMINOR].map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.area, evidence: RSRC, note: `${RTAG}${i.never_cut ? " never cut" : ""}` })));
    }
    if (d.final_check_additions) {
      if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
      d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== RFINAL.id);
      d.final_check_additions.w8i_leftovers.push(RFINAL);
    } else console.log(P, "no final_check_additions");
    fs.writeFileSync(P, JSON.stringify(d, null, 2));
    for (const k of touched) { const a = d.areas.find((x) => x.key === k); console.log(P.split("/").pop(), k, JSON.stringify(a.counts), a.items.slice(0, 4).join(",")); }
  }
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(RTAG)); keep.push(...RNC.map((i) => ({ ...i, note: RTAG })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
  const GF = "/tmp/frbench/phaseG-notes.json";
  const g = JSON.parse(fs.readFileSync(GF, "utf8"));
  g.items = g.items.filter((x) => !String(x.note || "").includes(RTAG)); g.items.push(...RG);
  fs.writeFileSync(GF, JSON.stringify(g, null, 2)); console.log("phaseG notes", g.items.length);
}
