// Routes what W8j's w8j-carried-rest (area 4) fix stage left (session lead, 2026-12-04 13:08 UTC): fix 5b6051e5 (20 commits),
// all 11 never-cut items fixed; not_done = 21 items not reached (none never cut; one major: W8j-rvquit-closex); new_problems 3
// (a stale Working now row after Quit: a false sentence, never cut; other answer syncs read every answered card; watchheld
// evidence). They go to w8j-plain-words, the last W8j area, which has not started: the never-cut item after its never-cut
// items, the major item after those, the rest after its own items, as room allows. What plain-words leaves is routed again
// to SK or F (never dropped). A REVIEW SECTION follows once the review is in. Tag "(w8j-carried-rest rest)". Idempotent.
const fs = require("fs");
const TAG = "(w8j-carried-rest rest)";
const SRC = "Source: runW8-W8j-fix-w8j-carried-rest.json (5b6051e5) not_done and new_problems.";
const NC = [
  { id: "W8j-fxcr-stalerun", area: "w8j-plain-words", severity: "minor", never_cut: true, text: "A false sentence after Quit (never cut; seen by the w8j-carried-rest fix on the bench, not fixed): with the app still open after Forerunner was closed, the project page's header reads 'Ready: 1 task. Sessions are stopped.' and Last result reads 'Stopped: Forerunner was closed.', yet Working now and the run bar still show 'Notes site two · picks the next task, just started' with a red Stop button, while the pill says 'not connected'. The store has that session ended (killed at 11:57:41, Quit summary). The run bar's re-read on session.ended seems to lose the race with the process exit, and a disconnected page keeps its last running rows. When the stream drops with the service stopped, the page must not show a running session as running: re-read once the service answers, or mark the rows 'not known while Forerunner is closed'; a real-daemon case through the client that quits during a run and reads Working now and the run bar (after-shot /tmp/frbench/fix-w8j-carried-rest-shots/after/08-after-c-daemon-stopped-app-still-open.png)." },
];
const MAJOR = ["W8j-rvquit-closex"];
const CARRIED = ["W8i-tc-watchheld", "W8i-ma-zonesetting", "W8i-f3-inboxrace", "W8i-f3-stopallrace", "W8i-mb-holdthinui", "W8i-wnc-tests", "W8i-rw-repeatcases", "W8i-fd-fakearchived", "W8i-fd-left36twin", "W8h-ct8-tests", "W8i-mb-e2eguard", "W8i-rt-uitsc", "W8i-rv8-phoneclient", "W8j-chf-keycapscreen", "W8j-chf-fakeoldstore", "W8j-rvquit-keepahead", "W8j-rvquit-eventtext", "W8j-rvquit-mirrorcase", "W8j-rvquit-winhook", "W8j-rvst-queuedstart"];
const NEWMINOR = [
  { id: "W8j-fxcr-othersyncs", area: "w8j-plain-words", severity: "minor", text: "The other answer syncs still read all of a person's answered cards at every sync (seen by the w8j-carried-rest fix): packages/runtime/src/session/person-questions.ts (~1203), task-proposal.ts (~353) and repo-create.ts (~551). In the composed case of pr-answers-page.test.ts there were 4 reads of answered cards per sync before W8i-ma-syncpage narrowed the pull-request one. Use HumanRequestRepo.answeredDecisions with a watermark the same way (answeredCardsWatermark, WATERMARK_MARGIN_MS); a case that counts the reads per sync." },
];
const EVID = { "W8i-tc-watchheld": " The w8j-carried-rest fix read it: triggers.ts markFired records the period as fired when the start leaves the line, whatever the outcome, so a held run cannot leave the period not done; runOnce turns eval errors into unrun and still writes the report. Fix: detect unavailable or provider_usage_limit (as calibration.ts heldReviewsReason does), write no report, log one line, and add a scheduler re-fire or un-fire." };
const G = [{ id: "W8j-fxcr-changelog", note: "UPDATE-LOG and CHANGELOG lines for w8j-carried-rest: /tmp/frbench/runW8-W8j-fix-w8j-carried-rest.json fixed (14 items, all 11 never cut) and notes_for_other_areas (12). CHANGELOG lines: a red Desktop app run hands over no installers; the connection pill says 'not connected' as soon as the service stops; the monthly jobs' default run caps (CHF 8.00, CHF 4.00) and the allowance typed at fr setup are CHF, their USD at the day's rate; an approved plan runs on its filing session's CHF; Quit writes the end of the session it stops ('Stopped: Forerunner was closed.'), finishes a cut push even with no critic, never keeps a push GitHub refused as cut short, and waits for a merge, a new repository, the plan's documents and a take-out. No new migration (0012's Postgres fill case only). " + TAG }];
const FINAL = { id: "W8j-fxcr-notes", run: "F-W8-1", never_cut: false, text: "w8j-carried-rest notes: check 6918 passed / 7 skipped (lint 0 warnings), integration 117 (Postgres migrations 5/5), e2e 28, UI 2171, Playwright 48; no apps/desktop change. Bench before/after: restart-daemon.mjs and stop.mjs wait while a push finishes (16 s) instead of ending the group at 10 s; PR #5 open; Last result 'Stopped: Forerunner was closed.'; session log 'Session over: 2 done. CHF 0.05.'. Reusable walk /tmp/frbench/w8j-carried-walks/carried-walk.cjs. F re-checks on the real-model run: Quit during a push (it waits and says what it waits for), the pill after Quit, and an approved plan's CHF at 1.25. Whatever w8j-plain-words leaves of the carried items listed with " + TAG + " goes to SK (code items) or F (checks), never dropped. " + TAG };
const line = (id, sev, nc, text) => `[${sev}${nc ? ", never cut" : ""}] ${id}: ${text} ${TAG} ${SRC}`;
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const cr = d.areas.find((x) => x.key === "w8j-carried-rest"); const a = d.areas.find((x) => x.key === "w8j-plain-words");
  if (!cr || !a) throw new Error(`area missing in ${P}`);
  const MOVED = [...MAJOR, ...CARRIED];
  const ALLIDS = [...NC.map((i) => i.id), ...MOVED, ...NEWMINOR.map((i) => i.id)];
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !ALLIDS.includes(x));
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  const isNc = (p) => /never cut\]/.test(String(p));
  const crLine = (id) => { const p = cr.problems.find((q) => String(q).includes(`] ${id}:`)); if (!p) throw new Error(`${id} not in carried-rest of ${P}`); return String(p); };
  // never-cut item after the area's never-cut items
  for (const i of NC) {
    let pi = 0; while (pi < a.problems.length && isNc(a.problems[pi])) pi++;
    a.problems.splice(pi, 0, line(i.id, i.severity, true, i.text));
    const ncIds = a.items.filter((x) => x !== i.id && a.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`)));
    let ii = 0; while (ii < a.items.length && ncIds.includes(a.items[ii])) ii++;
    a.items.splice(ii, 0, i.id);
  }
  // the major carried item right after the never-cut items
  for (const id of MAJOR) {
    let pi = 0; while (pi < a.problems.length && isNc(a.problems[pi])) pi++;
    const t = crLine(id).replace(/\s+$/, "");
    a.problems.splice(pi, 0, `${t} Carried from w8j-carried-rest (not reached there). ${TAG} ${SRC}`);
    const ncIds = a.items.filter((x) => a.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`)));
    let ii = 0; while (ii < a.items.length && ncIds.includes(a.items[ii])) ii++;
    a.items.splice(ii, 0, id);
  }
  // the rest after the area's own items
  for (const id of CARRIED) {
    let t = crLine(id).replace(/\s+$/, "");
    if (EVID[id]) t = `${t}${EVID[id]}`;
    a.problems.push(`${t} Carried from w8j-carried-rest (not reached there). ${TAG} ${SRC}`); a.items.push(id);
  }
  for (const i of NEWMINOR) { a.problems.push(line(i.id, i.severity, false, i.text)); a.items.push(i.id); }
  a.counts = { items: a.items.length, never_cut: a.problems.filter(isNc).length };
  a.decisions.push(`Session lead, 2026-12-04 13:08 UTC ${TAG}: from w8j-carried-rest's fix report: ${NC.map((i) => i.id).join(", ")} (never cut: a false sentence) after this area's never-cut items; ${MAJOR.join(", ")} (major, carried) next; then this area's own items; then the ${CARRIED.length} carried items w8j-carried-rest did not reach and ${NEWMINOR.map((i) => i.id).join(", ")}, as room allows. Say which were reached; the session lead routes what is left to SK or F.`);
  a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, 1 major. Last W8j area: never-cut items first, then the major item, then its own word items, then the carried items as room allows, in the listed order; say which were reached.`;
  cr.decisions = (cr.decisions || []).filter((x) => !String(x).includes(TAG));
  cr.decisions.push(`Session lead, 2026-12-04 13:08 UTC ${TAG}: the fix (5b6051e5) fixed 14 items, all 11 never cut; the ${MOVED.length} items it did not reach moved to w8j-plain-words (${MOVED.join(", ")}).`);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...NC.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.area, evidence: SRC, note: `${TAG} never cut` })));
    d.triage.push(...NEWMINOR.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.area, evidence: SRC, note: TAG })));
    d.triage.push(...MOVED.map((id) => ({ n: id, item: `${id}: moved from w8j-carried-rest (not reached)`, decision: "fix", area: "w8j-plain-words", evidence: SRC, note: TAG })));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
    d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8j_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P.split("/").pop(), "w8j-plain-words", JSON.stringify(a.counts), a.items.slice(0, 6).join(","), "... last:", a.items.slice(-2).join(","));
}
{
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG)); keep.push(...NC.map((i) => ({ ...i, note: TAG })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
  const GF = "/tmp/frbench/phaseG-notes.json";
  const g = JSON.parse(fs.readFileSync(GF, "utf8"));
  g.items = g.items.filter((x) => !String(x.note || "").includes(TAG)); g.items.push(...G);
  fs.writeFileSync(GF, JSON.stringify(g, null, 2)); console.log("phaseG notes", g.items.length);
}

// ===== REVIEW SECTION (session lead, 2026-12-04 13:55 UTC): review:w8j-carried-rest passed (no blocking; 16 claims hold).
// fix:w8j-plain-words started at 13:43 (it read the 44-item list), so the review's 8 non-blocking items go to a new SK area
// "sk-w8j-carried" in skills-area-plan.json (W8j leftovers SK fixes after its skills areas; never-cut first) and to F/G notes.
// NB1 (zonesetting, watchheld) is already in w8j-plain-words (evidence only); NB7 (pgfill unchecked) goes to the merge (it runs
// Postgres) and F. Tag "(w8j-carried-rest review rest)". Idempotent; runs after the section above.
{
  const RTAG = "(w8j-carried-rest review rest)";
  const RSRC = "Source: runW8-W8j-review-w8j-carried-rest.json (review of 5b6051e5, pass) non_blocking.";
  const RNC = [
    { id: "W8j-rvcr-mergequit", severity: "minor", never_cut: true, text: "A false record after Merge then Quit (never cut; review NB2): POST /shutdown's kill.stop revokes the capability tokens before Quit waits. GitHub completes the merge, but the daemon then logs 'merge in the app failed: capability token revoked' and writes the record as waiting_checks with '#3 merges when its checks pass.'. Until the next start's first watcher poll (about 60 s on the bench), the task's reason stays 'PR left open for you' and Last result has no 'Since then' line, while the pull request is merged. Revoke after the wait, or record from GitHub's answer, so Quit's 'quits when it is done' is true in the app's own record; the real-daemon case must stop calling retryWaiting by hand after the restart and read the record the person sees." },
    { id: "W8j-rvcr-allowdefault", severity: "minor", never_cut: true, text: "Money (never cut; review NB5, sibling of W8j-chf-jobdefaults): the subscription allowance default is still the USD 50 constant said at the day's rate. Settings reads 'Now: CHF 62.50 a month (the default).' at 1.25 and 'CHF 40.00' at 0.80, and fr setup asks 'about CHF 40.00 a month at today's rate'. Under ADR 0008 point 2 (a budget the person sets or is offered is CHF) make the default a CHF constant (like DEFAULT_CALIBRATION_RUN_CHF), its USD at the day's rate; a dated ADR 0008 amendment line; cases at 0.80 and 1.25 that read the same CHF in Settings and the setup question; an old store whose default was never set reads the CHF constant." },
    { id: "W8j-rvcr-macosstep", severity: "docs", never_cut: true, text: "A false step in a check the owner walks (never cut; review NB4): the W8i-rv8-redinstallers U-entry's 'Check in the app' step names desktop-macos-latest, but the Desktop app matrix has only ubuntu-22.04 and windows-latest, so a green run lists two desktop-* artifacts (desktop-ubuntu-22.04, desktop-windows-latest). Name the artifacts the run makes; check docs/requirements.md and release.md say the same." },
  ];
  const RMINOR = [
    { id: "W8j-rvcr-testingdoc", severity: "docs", text: "docs/maintainers/testing.md:3106 still says the window job downloads `desktop-windows-latest`; since W8i-rv8-redinstallers it downloads build-windows-latest (review NB3)." },
    { id: "W8j-rvcr-allowformat", severity: "words", text: "The setup summary 'Plan allowance CHF 160/month accepted.' uses '/month' and no decimals; design §5 money reads 'CHF 160.00 a month' (review NB6). One formatter for the setup summary and Settings; a case." },
    { id: "W8j-rvcr-readyopenpr", severity: "words", text: "After a Quit that waited for a push, the task reads Ready while its pull request (#4) is already open on GitHub and not reviewed; the next Start reviews it without a second specialist run (correct), but the Overview does not mention that pull request until then (review NB8). Say it on the task row or Next: 'its pull request is open; your next Start reviews it (no new work)'; a real-daemon case." },
  ];
  const EVID = { "W8i-ma-zonesetting": " The w8j-carried-rest review (NB1) notes this was an acceptance line of the area's fix_scope (Settings time zone row with read-back, Undo, Changes entry).", "W8i-tc-watchheld": " The w8j-carried-rest review (NB1) notes it was one of the three behaviour changes of the area's fix_scope." };
  const RFINAL = { id: "W8j-rvcr-notes", run: "F-W8-1", never_cut: false, text: "w8j-carried-rest review (pass): its walk is the reference for Quit during a held push (/health closing.finishing 'push' and the quitNow sentence; 'waited 13 s while it finished push; quit by itself'; Last result 'Stopped: Forerunner was closed.'; no 'interrupted' message; PR open; no second specialist run), a push GitHub refuses after Quit (Failed with Try again, not run again), job defaults at 1.25 (CHF 8.00 / 4.00), and the pill after stop. W8j-rvchf-pgfill was not checked by the review (no Postgres): merge-4 runs the Postgres migration cases; F confirms. " + RTAG };
  const SF = "/tmp/frbench/skills-area-plan.json";
  const s = JSON.parse(fs.readFileSync(SF, "utf8"));
  let sa = s.areas.find((x) => x.key === "sk-w8j-carried");
  if (!sa) {
    sa = { key: "sk-w8j-carried", title: "W8j leftovers: what the last W8j areas did not reach or their reviews found", problems: [], decisions: [], u_entries: [], root_causes: [], fix_scope: "Never-cut items first, then the rest in the listed order, as room allows. Each item: failing test first at the boundary the person uses, then the fix; docs touched where the module changes.", files: [], acceptance: ["Every never-cut item fixed with a case that fails on the base and passes now; the rest as reached, with a list of what was not reached."], depends_on: [], handoff_items: [], owner_questions: [], size: "", cut_line: "Never-cut items are never cut; the rest in listed order.", sub_run: "SK-carried", wave: "SK", items: [], counts: { items: 0, never_cut: 0 } };
    s.areas.push(sa);
  }
  if (Array.isArray(s.order) && !s.order.some((o) => o.key === "sk-w8j-carried")) s.order.push({ key: "sk-w8j-carried", why: "Independent of the skills areas (it touches Quit, money defaults, setup and docs, not the skills reader); runs after them, or beside them when the files do not overlap. Holds the W8j leftovers the session lead routes here (never cut first)." });
  const ALLR = [...RNC, ...RMINOR];
  sa.problems = sa.problems.filter((p) => !String(p).includes(RTAG)); sa.items = sa.items.filter((x) => !ALLR.some((i) => i.id === x));
  sa.decisions = sa.decisions.filter((x) => !String(x).includes(RTAG));
  const isNc = (p) => /never cut\]/.test(String(p));
  const rl = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${RTAG} ${RSRC}`;
  for (const i of RNC) {
    let pi = 0; while (pi < sa.problems.length && isNc(sa.problems[pi])) pi++;
    sa.problems.splice(pi, 0, rl(i));
    const ncIds = sa.items.filter((x) => x !== i.id && sa.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`)));
    let ii = 0; while (ii < sa.items.length && ncIds.includes(sa.items[ii])) ii++;
    sa.items.splice(ii, 0, i.id);
  }
  for (const i of RMINOR) { sa.problems.push(rl(i)); sa.items.push(i.id); }
  sa.counts = { items: sa.items.length, never_cut: sa.problems.filter(isNc).length };
  sa.size = `One area, ${sa.items.length} items, ${sa.counts.never_cut} never cut. Never-cut items first; then as many as room allows in the listed order; say which were reached.`;
  sa.decisions.push(`Session lead, 2026-12-04 13:55 UTC ${RTAG}: from the w8j-carried-rest review (pass): ${ALLR.map((i) => i.id).join(", ")}. Placed here because w8j-plain-words had started (13:43). Never-cut items first.`);
  fs.writeFileSync(SF, JSON.stringify(s, null, 2)); console.log("sk-w8j-carried", JSON.stringify(sa.counts), sa.items.join(","));
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    const a = d.areas.find((x) => x.key === "w8j-plain-words");
    a.problems = a.problems.map((p) => { for (const [id, ev] of Object.entries(EVID)) { if (String(p).includes(`] ${id}:`) && !String(p).includes(ev.trim())) return String(p).replace(` Carried from w8j-carried-rest`, `${ev} Carried from w8j-carried-rest`); } return p; });
    const cr = d.areas.find((x) => x.key === "w8j-carried-rest");
    cr.decisions = (cr.decisions || []).filter((x) => !String(x).includes(RTAG));
    cr.decisions.push(`Session lead, 2026-12-04 13:55 UTC ${RTAG}: the review passed (no blocking). Its non-blocking items went to skills-area-plan.json area sk-w8j-carried (${ALLR.map((i) => i.id).join(", ")}); NB1's two items are already in w8j-plain-words; NB7 (pgfill unchecked) goes to merge-4 and F.`);
    if (Array.isArray(d.triage)) {
      d.triage = d.triage.filter((t) => !String(t.note || "").includes(RTAG));
      d.triage.push(...ALLR.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: "sk-w8j-carried (skills-area-plan.json)", evidence: RSRC, note: `${RTAG}${i.never_cut ? " never cut" : ""}` })));
    }
    if (d.final_check_additions) {
      if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
      d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => x.id !== RFINAL.id);
      d.final_check_additions.w8j_leftovers.push(RFINAL);
    }
    fs.writeFileSync(P, JSON.stringify(d, null, 2));
  }
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(RTAG)); keep.push(...RNC.map((i) => ({ ...i, area: "sk-w8j-carried", note: RTAG })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
}

// ===== MERGE SECTION (session lead, 2026-12-04 14:30 UTC): merge-4 pushed 9f0d2587 (runW8-W8j-merge-4.json). Its problems_left:
// (1) a session page's log lines convert their recorded USD at today's rate (money, never cut) -> sk-w8j-carried (plain-words
// started at 13:43); (2) the stale Working now row is W8j-fxcr-stalerun (in plain-words; evidence only); (3) the allowance
// default is W8j-rvcr-allowdefault (evidence added); (4)-(6) audit lows, no Docker, no cargo: final note only.
// Tag "(w8j-carried-rest merge rest)". Idempotent; runs after the sections above.
{
  const MTAG = "(w8j-carried-rest merge rest)";
  const MSRC = "Source: runW8-W8j-merge-4.json (9f0d2587) problems_left and money.";
  const MNC = [
    { id: "W8j-mg4-loglines", severity: "minor", never_cut: true, text: "Money (never cut; seen by merge-4's money check): a session page's log lines convert the USD recorded with each line at today's rate (packages/runtime/src/daemon/event-lines.ts: 'Money is CHF at the day's rate'), while ADR 0008 point 2 says CHF totals never change retroactively because the rate used is stored with the entry. After a move from 1.25 to 0.70 the same page shows the header 'CHF 0.03 of CHF 7.30' and summary 'CHF 0.03' beside 'The critic accepted ... CHF 0.01' (was CHF 0.02) and 'Session over: 1 done. CHF 0.02.' (was CHF 0.03); the started line's estimate moved from 'about CHF 0.20' to 'about CHF 0.11'. Each money line reads the CHF stored with its entry (or the entry's stored rate), never today's rate; the started-line estimate likewise. W8j-mg3-startedline (in w8j-plain-words) changes the same file for the started line's budget: build on what it merged. Cases: a session whose lines were written at 1.25, read at 0.70, every CHF figure on the page unchanged (shots /tmp/frbench/merge-w47-shots/money/money-r125plan-plan-session.png and money-r070-plan-session.png). The same holds for every spent figure, not only the log lines: ADR 0008 point 2 says each ledger entry stores usd_micro, chf_micro and rate_chf_per_usd and that CHF totals never change retroactively, yet a paused task reads 'CHF 0.11 of CHF 0.12' at 1.25 and 'CHF 0.06 of CHF 0.12' at 0.70 (w8j-chf-budgets review walk). W8j-rvchf-spentrate (w8j-plain-words, 0e82d33d) wrongly took that as following ADR 0008 and wrote in docs/user-guide.md's money section that what you spent 'is shown in CHF at today's rate, so it can change a little from day to day': once spent figures read the stored CHF, that sentence must say the opposite (what you spent is shown in CHF at the rate of the day it was spent and does not change; your budgets stay as you set them), and the ADR 0008 amendments must not say spent amounts move. Sum chf_micro of the entries (or each entry's usd at its stored rate) for every spent figure the person reads: session meter and tooltip, task budget line, project and month totals, Last result, summaries, log lines; one case per reader at a rate change." },
  ];
  const MEVID_SK = { "W8j-rvcr-allowdefault": " Merge-4 saw it too: the default reads CHF 40.00 at 0.80, CHF 62.50 at 1.25 and CHF 35.00 at 0.70; a typed allowance is stored as the CHF typed." };
  const MEVID_PW = { "W8j-fxcr-stalerun": " Merge-4 saw it too (stale 'Working now' row and two Stop buttons beside 'Sessions are stopped.')." };
  const MFINAL = { id: "W8j-mg4-notes", run: "F-W8-1", never_cut: false, text: "Merge-4 (9f0d2587, W8j area 4): check 6918 / 7 skipped (lint 0 warnings), UI 2171, integration with Postgres 16 117 (+4 skipped: no Docker for the container sandbox cases), migrations on Postgres 5/5 incl. the 0012 CHF fill, e2e 28, injection 114/114, approvals-web 59, Playwright 48, desktop-workflow test 8/8; no migration and no apps/desktop change. Money at 0.80/1.25/0.70: job defaults CHF 8/4, session cap, an approved plan's CHF 7.30 and the fr setup allowance CHF 160 kept; no USD on screen. Quit walk: waits 16 s for a held push and quits by itself; 'Stopped: Forerunner was closed.'; no second specialist run; pill 'not connected'. F re-checks: the sandbox integration cases on a machine with Docker; pnpm audit (2 low, 7 moderate) at hand-over. " + MTAG };
  const SF = "/tmp/frbench/skills-area-plan.json";
  const s = JSON.parse(fs.readFileSync(SF, "utf8"));
  const sa = s.areas.find((x) => x.key === "sk-w8j-carried"); if (!sa) throw new Error("sk-w8j-carried missing");
  sa.problems = sa.problems.filter((p) => !String(p).includes(MTAG)); sa.items = sa.items.filter((x) => !MNC.some((i) => i.id === x));
  sa.decisions = sa.decisions.filter((x) => !String(x).includes(MTAG));
  sa.problems = sa.problems.map((p) => { for (const [id, ev] of Object.entries(MEVID_SK)) { if (String(p).includes(`] ${id}:`) && !String(p).includes(ev.trim())) return String(p).replace(" (w8j-carried-rest review rest)", `${ev} (w8j-carried-rest review rest)`); } return p; });
  const isNc = (p) => /never cut\]/.test(String(p));
  for (const i of MNC) {
    let pi = 0; while (pi < sa.problems.length && isNc(sa.problems[pi])) pi++;
    sa.problems.splice(pi, 0, `[${i.severity}, never cut] ${i.id}: ${i.text} ${MTAG} ${MSRC}`);
    const ncIds = sa.items.filter((x) => x !== i.id && sa.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`)));
    let ii = 0; while (ii < sa.items.length && ncIds.includes(sa.items[ii])) ii++;
    sa.items.splice(ii, 0, i.id);
  }
  sa.counts = { items: sa.items.length, never_cut: sa.problems.filter(isNc).length };
  sa.size = `One area, ${sa.items.length} items, ${sa.counts.never_cut} never cut. Never-cut items first; then as many as room allows in the listed order; say which were reached.`;
  sa.decisions.push(`Session lead, 2026-12-04 14:30 UTC ${MTAG}: from merge-4's problems_left: ${MNC.map((i) => i.id).join(", ")} (money, never cut), after the never-cut items already here.`);
  fs.writeFileSync(SF, JSON.stringify(s, null, 2)); console.log("sk-w8j-carried", JSON.stringify(sa.counts), sa.items.join(","));
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    const a = d.areas.find((x) => x.key === "w8j-plain-words");
    a.problems = a.problems.map((p) => { for (const [id, ev] of Object.entries(MEVID_PW)) { if (String(p).includes(`] ${id}:`) && !String(p).includes(ev.trim())) return String(p).replace(" (w8j-carried-rest rest)", `${ev} (w8j-carried-rest rest)`); } return p; });
    if (Array.isArray(d.triage)) {
      d.triage = d.triage.filter((t) => !String(t.note || "").includes(MTAG));
      d.triage.push(...MNC.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: "sk-w8j-carried (skills-area-plan.json)", evidence: MSRC, note: `${MTAG} never cut` })));
    }
    if (d.final_check_additions) {
      if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
      d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => x.id !== MFINAL.id);
      d.final_check_additions.w8j_leftovers.push(MFINAL);
    }
    fs.writeFileSync(P, JSON.stringify(d, null, 2));
  }
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(MTAG)); keep.push(...MNC.map((i) => ({ ...i, area: "sk-w8j-carried", note: MTAG })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
}
