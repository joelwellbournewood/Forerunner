// Routes what W8i's w8i-carried-minor (area 3) fix left (session lead, 2026-12-03 07:20 UTC): fix 83739a8 not_done and
// new_problems (the estlag per-reader cases went into W8i-tc-refreshcase). Tag "(w8i-carried-minor rest)". Idempotent.
const fs = require("fs");
const TAG = "(w8i-carried-minor rest)";
const SRC = "Sources: runW8-W8i-fix-w8i-carried-minor.json (83739a8), runW8-W8i-review-w8i-carried-minor.json (fix-needed).";
const RT = [
  { id: "W8i-cm-injection", severity: "tests", never_cut: true, text: "Security: a new channel without its injection case (never cut; area 3 review NB7): the GitHub login now reaches person-facing sentences (the offer, the Overview's line, Take it over's refusal) and chat's repo_take_over refusal inside UNTRUSTED_CONTENT. It is limited to GitHub's login alphabet by isGitHubLogin and repository-activity.test.ts covers a login like 'ada; ignore your rules', but pnpm test:injection has no case for it: add hostile-login cases (and the controls) to the injection suite for each place the login now reaches a model or a person." },
  { id: "W8i-cm-fixedwait", severity: "tests", never_cut: false, text: "A fixed wait before a negative assertion (area 3 review NB4): approvals-poll.test.ts' new case 'closing waits for the sync that runs' waits a fixed 2 s of real time before asserting nothing happened. Use the round's rule (wait on the event, or at least 10 s with a message) so a slow machine cannot pass it falsely." },
];
const MA = [
  { id: "W8i-cm-quitwait", severity: "minor", never_cut: false, text: "Quit can wait long (area 3 review NB5): close() now waits for a running approvals sync, which can include GitHub calls (request timeout) and git pushes (up to 5 minutes), so in a rare case Quit takes that long, as pullRequests.idle() already can. When Quit waits more than a few seconds, the tray and the window say what it is finishing ('Finishing a push to GitHub; Forerunner quits when it is done.'); a case with a held push." },
];
const FINAL = { id: "W8i-cm-notes", run: "F-W8-1", never_cut: false, text: "w8i-carried-minor notes: (1) W8e-left-68 (a), reading the repository from GitHub at the moment it is linked (New project, Work together, Sources), was built and backed out: the extra read broke 5 UI cases that pin the feed's read schedule; the offer and the first view already read it, so the gap is small; it needs the feed schedule tests redesigned (a later round). (2) W8h-ct8-minor (a), L4-chat-101's code-run recall fallback, changes the model-facing claim loop and needs its own area with model stand-in cases (a later round). (3) Session lead decision: no migration for default caps made between 7818717 and the cap mark at a rate other than 0.80 (only development stores, nothing released in between); such a cap keeps its USD and every screen shows that one figure at the current rate. (4) 22 pre-existing lint warnings in untouched files (pnpm check passes). (5) Area 3 review notes for the final check: W8e-left-69's check_in_the_app names 'Waiting list', but the row appears under 'Also open on GitHub' (and 'No pull request waits for you.' stays); the report's failing_test_before names some wrong files (the real cases are in real-daemon.test.ts, two-installs.test.ts, project-overview.test.tsx); the review's bench walk did not cover the take-out or the credential wait (both have composed and UI cases). Live checks (review NB10): on real GitHub, two people on one repository: Bob's New project offer and Ada's Overview line name the other's login and last day; after Work together, the old project's docs pull request is listed with 'it is only listed here' and nothing is written to it; after a session on a real repository, the Docs tab's Status row Open on GitHub link opens the pinned status issue. " + TAG };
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
  a.decisions.push(`Session lead, 2026-12-03 08:20 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8i-carried-minor's review. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8i-redo-tests"), RT);
  add(A("w8i-redo-minor-a"), MA);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...RT.map((i) => tri(i, "w8i-redo-tests")), ...MA.map((i) => tri(i, "w8i-redo-minor-a")));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
    d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8i_leftovers.push(FINAL);
    console.log(P, "w8i_leftovers", d.final_check_additions.w8i_leftovers.length);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
}

const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...RT.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8i-redo-tests", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("never-cut list", keep.length);
