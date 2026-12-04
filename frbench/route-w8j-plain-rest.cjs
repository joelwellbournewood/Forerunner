// Routes what W8j's w8j-plain-words (area 5, the last W8j area) fix stage left (session lead, 2026-12-04 16:45 UTC): fix b78c31eb
// (20 commits), 14 fixed groups covering 21 items incl. all 4 never-cut items and the major W8j-rvquit-closex; not_done = 23 items
// (W8j-st-unreachcount, W8j-rvst-opensvague kept on purpose, 21 carried items); new_problems 13. W8j has no later area, so code
// items go to skills-area-plan.json area sk-w8j-carried (after its never-cut items for never-cut ones; the rest appended), and
// checks go to F notes (wave8-plan.json final_check_additions.w8j_leftovers); G gets the UPDATE-LOG and CHANGELOG lines.
// A REVIEW SECTION and a MERGE SECTION follow once those are in. Tag "(w8j-plain-words rest)". Idempotent.
const fs = require("fs");
const TAG = "(w8j-plain-words rest)";
const SRC = "Source: runW8-W8j-fix-w8j-plain-words.json (b78c31eb) not_done and new_problems.";
const NC = [
  { id: "W8j-fxpw-phoneinbox", severity: "minor", never_cut: true, text: "A stale sentence on the phone (never cut; seen by the w8j-plain-words fix, new problem 8): the state-api /inbox (services/state-api/src/routes/inbox.ts, views.ts) shows each Update's raw stored message body. The desktop rewrites an Update whose wait has since resolved (resultAfterWait) and offers Continue after a crash; the phone does neither, so after a GitHub wait resolves the phone still says the task waits, and after a crash it offers no way on. Build the phone's Update lines from the same helpers as the desktop (humanRequestViews already shares requestView words for cards: extend it to Updates), so the phone never says what the desktop has already corrected; a state-api case per rewrite (wait resolved, crash Continue) that reads the same sentence the desktop's case reads." },
  { id: "W8j-fxpw-docslag", severity: "minor", never_cut: true, text: "A wrong count for about a minute (never cut; seen on the w8j-plain-words fix bench after hard restarts, new problem 10): right after a session ended, the header Done line read '5 pull requests wait for you to merge.' and about a minute later '5 pull requests and the docs one wait for you to merge.'. docsWaiting lags until the docs read refreshes, so the count the person reads leaves out the docs pull request. Re-read the docs pull request on session.ended (as the pull-requests view is re-read), or build the count from the store's record of the docs pull request until GitHub's answer comes; a real-daemon case that reads the Done line right after the session ends (shots /tmp/frbench/fix-w8j-plain-words-shots/after-2/03-after2-e3-overview-done-line.png then 05-after2-e3b-overview-done-line.png)." },
];
const MAJOR = [
  { id: "W8j-fxpw-approvalsraw", severity: "major", text: "The approvals web app still shows the agent's raw why, steps with risk labels and the risk (new problem 0): apps/approvals-web does not use requestWords, unlike the desktop and, since W8i-mb-phoneraw, the phone's Inbox. Word its cards with the same requestWords / requestView helpers (the reason in words, no '[high]' labels, no 'medium risk', no JSON change cards, Approve and Reject); an approvals-web case per card kind that reads the desktop's words." },
];
const CARRIED = ["W8j-st-unreachcount", "W8i-tc-watchheld", "W8i-ma-zonesetting", "W8i-f3-inboxrace", "W8i-f3-stopallrace", "W8i-mb-holdthinui", "W8i-wnc-tests", "W8i-rw-repeatcases", "W8i-fd-fakearchived", "W8i-fd-left36twin", "W8h-ct8-tests", "W8i-mb-e2eguard", "W8i-rt-uitsc", "W8i-rv8-phoneclient", "W8j-chf-keycapscreen", "W8j-chf-fakeoldstore", "W8j-rvquit-keepahead", "W8j-rvquit-eventtext", "W8j-rvquit-mirrorcase", "W8j-rvquit-winhook", "W8j-rvst-queuedstart", "W8j-fxcr-othersyncs"];
const EVID = {
  "W8j-st-unreachcount": " The w8j-plain-words fix did not reach it: the pull-requests view's unreachable path (pull-requests.ts readView) returns waiting: []; a fix needs store-built waiting rows (merge records, display label), SummaryTab handling and a real-daemon cut case.",
};
const NEWMINOR = [
  { id: "W8j-fxpw-prepctx", severity: "words", text: "The phone's card words lack the daemon-only 'prepared' context, so a card the desktop words with it reads more generally on the phone (new problem 1). Pass the prepared context through humanRequestViews, or say in docs/maintainers why the phone cannot have it; a case." },
  { id: "W8j-fxpw-blockinglabel", severity: "words", text: "The mobile nav badge's aria-label still says 'N blocking' (new problem 5); the visible count says 'need you'. Use the same words for the screen reader; a case." },
  { id: "W8j-fxpw-interruptlead", severity: "words", text: "The interrupted Update's lead stays a separate sentence ahead of the kept sentence (new problem 7); one fact, one sentence (keptHereSentence)." },
  { id: "W8j-fxpw-interruptstale", severity: "words", text: "An interrupted Update stays in the Inbox after its task is done (new problem 11). It was true when written and Updates are history, but it can read as stale: mark it done (as replaceOlderUpdates does for a newer Update) or add the task's later outcome under it; a case." },
  { id: "W8j-fxpw-nothingrefused", severity: "minor", text: "A Start with nothing left is refused at POST /sessions (400) (new problem 12); the 'Ended: nothing was left to run' end is reachable only through a Start queued behind the last task's session. Check the Start dialog and the palette say the refusal in words that match ('Nothing is left to run'), not a raw 400; a real-daemon case through the UI client." },
  { id: "W8j-fxpw-answersmarker", severity: "minor", text: "The <!-- forerunner:answers <id> --> marker remains in the decision record committed to the person's repository (new problem 3). It is an HTML comment, not shown on GitHub, but it is a request id in a committed file, which W8i-mb-commitid set out to end. Find the record by the task instead, or keep the marker and say in docs/maintainers why it is needed; a case that reads the committed file." },
  { id: "W8j-fxpw-sdkecho", severity: "tests", text: "The SDK path's model echo of ask_person's result is not simulated; only the Claude Code driver path has an exact-text test that the result names the task and no request id (new problem 4). Add the SDK-path case." },
  { id: "W8j-fxpw-gatesdoc", severity: "docs", text: "docs/status/gates.md still quotes the old '(request <id>)' text (new problem 2); quote what the commit and the model result now say." },
  { id: "W8j-fxpw-cdpconfirm", severity: "tests", text: "apps/ui cdp.test.ts's fixture still says 'Confirm' in one place (new problem 6); the cap card says Approve and Reject since W8i-mb-capbuttons." },
];
const FNOTES = [
  { id: "W8j-fxpw-opensvague", run: "F-W8-1", never_cut: false, text: "W8j-rvst-opensvague was kept on purpose by the w8j-plain-words fix: the header's short Done form says '1 pull request opens later'; Next's words never fit beside a count within 80 characters (shortest 101), the full form uses Next's words when they fit, and Next names the pull request. With the docs pull request named on its own, the Done line drops the 'opens later' clause and Next names it (new problem 9). F reads the header, Next and the long form on the real-model run and says whether the person can tell when the pull request opens. " + TAG },
];
const G = [{ id: "W8j-fxpw-changelog", note: "UPDATE-LOG and CHANGELOG lines for w8j-plain-words: /tmp/frbench/runW8-W8j-fix-w8j-plain-words.json fixed (14 groups, 21 items, all 4 never cut and the major closex) and notes_for_other_areas (14). Suggested UPDATE-LOG line: '2026-12-04 w8j-plain-words: no request id or raw code reaches the person (commits, model results, Updates, phone Inbox); the phone Inbox says what the desktop says; the closing window's X is Quit now; the CHF shown is the CHF set; a hard end keeps saying where kept work is.' CHANGELOG lines: 'The phone's Inbox shows the same words and buttons as the desktop.' 'Closing the \"Forerunner is closing\" window now quits at once.' 'After a restart, the Inbox has one Update per task and it names the pull request that keeps the work.' 'While the background service does not answer, the run bar says it does not know what runs.' Also: a Start that waits behind the last task's session ends 'Ended: nothing was left to run'; an old session's start line keeps the CHF it was started with. Do not carry the user guide's spent-amount sentence (0e82d33d) into the CHANGELOG as a feature: W8j-mg4-loglines (sk-w8j-carried) changes it. " + TAG }];
const FINAL = { id: "W8j-fxpw-notes", run: "F-W8-1", never_cut: false, text: "w8j-plain-words notes: check 6925 passed / 7 skipped (lint clean), UI 2181, integration 30 (no Postgres: no packages/state change), e2e 28, Playwright 48, cargo fmt/clippy/test 165 passed (apps/desktop/src-tauri/src/windows.rs: on_close, quit_now_chosen). F re-checks on the real-model run: a Start queued behind the last task's session ends 'Ended: nothing was left to run'; after Quit with the app open no session is said to run (RUN_NOT_KNOWN 'Not known now'); the phone's Inbox words and buttons match the desktop's; no request id in a commit, a model result or the Updates screen; on the owner's desktop install, the closing window's X quits at once (U-entry 'Check in the app'). Whatever w8j-plain-words left is routed with " + TAG + " to sk-w8j-carried (code) or here (checks), never dropped. " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
// 1) the plain-words area lines for the carried items, from wave8-plan.json
const W8 = JSON.parse(fs.readFileSync("/tmp/frbench/wave8-plan.json", "utf8"));
const pw8 = W8.areas.find((x) => x.key === "w8j-plain-words"); if (!pw8) throw new Error("w8j-plain-words missing in wave8-plan.json");
const pwLine = (id) => { const p = pw8.problems.find((q) => String(q).includes(`] ${id}:`)); if (!p) throw new Error(`${id} not in w8j-plain-words`); return String(p).replace(/\s+$/, ""); };
const carriedLines = CARRIED.map((id) => `${pwLine(id)}${EVID[id] || ""} Carried from w8j-plain-words (not reached there). ${TAG} ${SRC}`);
for (const [k, l] of carriedLines.entries()) if (isNc(l)) throw new Error(`carried item ${CARRIED[k]} is never cut: place it with the never-cut items`);
// 2) sk-w8j-carried in skills-area-plan.json
{
  const SF = "/tmp/frbench/skills-area-plan.json";
  const s = JSON.parse(fs.readFileSync(SF, "utf8"));
  const sa = s.areas.find((x) => x.key === "sk-w8j-carried"); if (!sa) throw new Error("sk-w8j-carried missing");
  const ALLIDS = [...NC.map((i) => i.id), ...MAJOR.map((i) => i.id), ...CARRIED, ...NEWMINOR.map((i) => i.id)];
  sa.problems = sa.problems.filter((p) => !String(p).includes(TAG)); sa.items = sa.items.filter((x) => !ALLIDS.includes(x));
  sa.decisions = sa.decisions.filter((x) => !String(x).includes(TAG));
  const ncCount = () => { let pi = 0; while (pi < sa.problems.length && isNc(sa.problems[pi])) pi++; return pi; };
  const itemsAfter = (pred) => { let ii = 0; while (ii < sa.items.length && pred(sa.items[ii])) ii++; return ii; };
  const ncIdSet = () => new Set(sa.items.filter((x) => sa.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`))));
  for (const i of NC) {
    sa.problems.splice(ncCount(), 0, line(i));
    const set = ncIdSet(); set.delete(i.id);
    sa.items.splice(itemsAfter((x) => set.has(x)), 0, i.id);
  }
  // the major item right after all never-cut items
  for (const i of MAJOR) {
    sa.problems.splice(ncCount(), 0, line(i));
    const set = ncIdSet();
    sa.items.splice(itemsAfter((x) => set.has(x)), 0, i.id);
  }
  for (const [k, id] of CARRIED.entries()) { sa.problems.push(carriedLines[k]); sa.items.push(id); }
  for (const i of NEWMINOR) { sa.problems.push(line(i)); sa.items.push(i.id); }
  sa.counts = { items: sa.items.length, never_cut: sa.problems.filter(isNc).length };
  sa.size = `One area, ${sa.items.length} items, ${sa.counts.never_cut} never cut, 1 major. Never-cut items first, then the major item, then as many as room allows in the listed order; say which were reached. Large: split into two SK sub-runs (never-cut + major + money/Quit items first, then tests and words) if the plan needs it.`;
  sa.decisions.push(`Session lead, 2026-12-04 16:45 UTC ${TAG}: from w8j-plain-words's fix report (b78c31eb): ${NC.map((i) => i.id).join(", ")} (never cut: a stale sentence on the phone, a wrong count) after the never-cut items already here; ${MAJOR.map((i) => i.id).join(", ")} (major) next; then the ${CARRIED.length} items it did not reach (${CARRIED.join(", ")}) and the new minor items (${NEWMINOR.map((i) => i.id).join(", ")}). W8j-rvst-opensvague (kept on purpose) went to F.`);
  fs.writeFileSync(SF, JSON.stringify(s, null, 2)); console.log("sk-w8j-carried", JSON.stringify(sa.counts), "first:", sa.items.slice(0, 8).join(","));
}
// 3) the plain-words area's record, triage and F notes in wave8-plan.json and phaseE.json
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const a = d.areas.find((x) => x.key === "w8j-plain-words"); if (!a) throw new Error(`w8j-plain-words missing in ${P}`);
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-04 16:45 UTC ${TAG}: the fix (b78c31eb) fixed 21 items in 14 groups, all 4 never cut and the major W8j-rvquit-closex. Moved to skills-area-plan.json area sk-w8j-carried: ${CARRIED.join(", ")}; its new problems became ${[...NC, ...MAJOR, ...NEWMINOR].map((i) => i.id).join(", ")}. W8j-rvst-opensvague (kept on purpose) and new problem 9 went to F (W8j-fxpw-opensvague).`);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...[...NC, ...MAJOR, ...NEWMINOR].map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: "sk-w8j-carried (skills-area-plan.json)", evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` })));
    d.triage.push(...CARRIED.map((id) => ({ n: id, item: `${id}: moved from w8j-plain-words (not reached)`, decision: "fix", area: "sk-w8j-carried (skills-area-plan.json)", evidence: SRC, note: TAG })));
    d.triage.push(...FNOTES.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "final check", area: "F", evidence: SRC, note: TAG })));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
    const ids = [FINAL.id, ...FNOTES.map((i) => i.id)];
    d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => !ids.includes(x.id));
    d.final_check_additions.w8j_leftovers.push(...FNOTES, FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P.split("/").pop(), "plain-words decisions", a.decisions.length, "F leftovers", d.final_check_additions ? d.final_check_additions.w8j_leftovers.length : "-");
}
// 4) never-cut list and G notes
{
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG)); keep.push(...NC.map((i) => ({ ...i, area: "sk-w8j-carried", note: TAG })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
  const GF = "/tmp/frbench/phaseG-notes.json";
  const g = JSON.parse(fs.readFileSync(GF, "utf8"));
  g.items = g.items.filter((x) => !String(x.note || "").includes(TAG)); g.items.push(...G);
  fs.writeFileSync(GF, JSON.stringify(g, null, 2)); console.log("phaseG notes", g.items.length);
}
// ---------------------------------------------------------------------------------------------------------------
// REVIEW SECTION (session lead, 2026-12-04 18:15 UTC): review:w8j-plain-words, verdict fix-needed (2 blocking: the phone
// nav badge count, B1; the phone change card's raw block, B2; both go to the fix-up). Its 18 non-blocking notes:
// 0 crashrunning (never cut, a false sentence), 1 stale real-daemon case (never cut, a missing test of it), 2 floor paths
// (never cut, money), 3 applied cap stored value (never cut, a missing money test) go first into sk-w8j-carried; 4, 7, 8, 16
// are minor items there; 5, 6, 15, 17 are F checks; 9, 10, 11, 12 are already routed (answersmarker, gatesdoc,
// blockinglabel/B1, approvalsraw); 13 needs nothing (the fixer's new problems are routed above); 14 is covered by
// W8j-fxpw-sdkecho. Tag "(w8j-plain-words review rest)". Idempotent: removes its own entries, then adds them.
{
  const TAG2 = "(w8j-plain-words review rest)";
  const SRC2 = "Source: runW8-W8j-review-w8j-plain-words.json (review of b78c31eb), non_blocking.";
  const RNC = [
    { id: "W8j-rvpw-crashrunning", severity: "minor", never_cut: true, text: "A false sentence after a crash (never cut; review non-blocking 0, bench step 21, daemon hard-killed with the app open): the run bar says 'Not known now: Forerunner's background service does not answer.', but the project header 'The coder works on ...', the Last result 'Running now: Open the session', the task line '...: Running' and the 'Open running session' button still say a session runs. While the service does not answer, every place that says running must say what the run bar says (or nothing): one helper for 'is a run known now', used by the header, Last result, the task line and the button; a case per place, including the hard-crash case (no Quit). Screens: /tmp/frbench/review-w8j-plain-words/steps/ (step 21)." },
    { id: "W8j-rvpw-stalerealcase", severity: "tests", never_cut: true, text: "W8j-fxcr-stalerun's real-daemon case is missing (never cut, a missing test of a false sentence; review non-blocking 1): the fix delivered a fake-daemon UI case only. Add a real-daemon case through the UI client: a run in flight, the service stopped (Quit and a hard kill), the page's run bar, Working now and the items of W8j-rvpw-crashrunning read 'Not known now' or nothing, never running; after the restart they read the true state." },
    { id: "W8j-rvpw-floorpaths", severity: "minor", never_cut: true, text: "Money (never cut; review non-blocking 2): W8j-fxst-floorfirst floors the CHF budget before conversion in start-check, but the chat startWarning (packages/runtime compose.ts, about line 6224), the start gate and POST /sessions' useOtherCredential path still convert through their own floored-USD path. The text is the same after rounding today, but the paths are not one helper, so a later change can make them disagree. Route every Start reader through the one CHF-first helper; a case per reader at 0.70 that reads exactly 6400000 for CHF 8 and 4000000 for CHF 5." },
    { id: "W8j-rvpw-appliedcap", severity: "tests", never_cut: true, text: "Money test (never cut; review non-blocking 3): W8i-mb-applied160's test asserts the outcome line ('Done: Raised the monthly cap from CHF 150.00 to CHF 250.00.') but not the stored cap. Add the stored value (CHF set, its USD at the day's rate per ADR 0008 point 2) to the case, at a rate other than 1." },
  ];
  const RMINOR = [
    { id: "W8j-rvpw-stateapiself", severity: "tests", text: "services/state-api's routes test compares requestView with itself, so it cannot catch a wrong view (review non-blocking 4). Compare with the exact words the desktop's case reads (fixed strings)." },
    { id: "W8j-rvpw-takeoutopens", severity: "words", text: "takeoutdone: the header's short Done form drops 'opens later' (review non-blocking 7), so the person cannot tell from it that a pull request still opens. Say it within 80 characters, or say in the long form and Next only (decide with W8j-fxpw-opensvague, which F reads)." },
    { id: "W8j-rvpw-nullproject", severity: "minor", text: "replaceOlderUpdates skips Updates whose project is null (review non-blocking 8), so an older project-less Update can stay beside the newer one that replaces it. Replace by task when the project is null; a case." },
    { id: "W8j-rvpw-questionsperiod", severity: "words", text: "The questions card body has no period between the quoted text and '2 tasks wait on it' (review non-blocking 16; also on the base). One sentence each; a case." },
  ];
  const RF = [
    { id: "W8j-rvpw-phonereal", run: "F-W8-1", never_cut: false, text: "The phone Inbox after-shots of the w8j-plain-words fix came from the fake state service (review non-blocking 5). F reads the phone Inbox through the real services/state-api (and the approvals web app) and compares each card and Update with the desktop's words. " + TAG2 },
    { id: "W8j-rvpw-closexwalk", run: "F-W8-1", never_cut: false, text: "W8j-rvquit-closex has only a label-mapping cargo test (review non-blocking 6); the owner walks the closing window's X in the Desktop app build (U-entry 'Check in the app'): it quits at once, and what was kept is said at the next start. " + TAG2 },
    { id: "W8j-rvpw-prwordwalk", run: "F-W8-1", never_cut: false, text: "W8i-mb-prword's kept '#N' Update was not walked on a bench (review non-blocking 15; the session-recovery tests cover it). F walks a kept-work Update and reads that it names the pull request in words. " + TAG2 },
    { id: "W8j-rvpw-handoverrow", run: "F-W8-1", never_cut: false, text: "W8i-mb-handoverwords: the handover row in Settings, Advanced was not seen on the review bench (collapsed, the change pending a yes; only the read-back 'up to CHF 5.00' was read; review non-blocking 17). F opens Advanced after the yes and reads the row. " + TAG2 },
  ];
  const line2 = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG2} ${SRC2}`;
  const SF = "/tmp/frbench/skills-area-plan.json";
  const s = JSON.parse(fs.readFileSync(SF, "utf8"));
  const sa = s.areas.find((x) => x.key === "sk-w8j-carried"); if (!sa) throw new Error("sk-w8j-carried missing");
  const IDS2 = [...RNC, ...RMINOR].map((i) => i.id);
  sa.problems = sa.problems.filter((p) => !String(p).includes(TAG2)); sa.items = sa.items.filter((x) => !IDS2.includes(x));
  sa.decisions = sa.decisions.filter((x) => !String(x).includes(TAG2));
  const ncCount = () => { let pi = 0; while (pi < sa.problems.length && isNc(sa.problems[pi])) pi++; return pi; };
  const ncIdSet = () => new Set(sa.items.filter((x) => sa.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`))));
  const itemsAfter = (pred) => { let ii = 0; while (ii < sa.items.length && pred(sa.items[ii])) ii++; return ii; };
  for (const i of RNC) {
    sa.problems.splice(ncCount(), 0, line2(i));
    const set = ncIdSet(); set.delete(i.id);
    sa.items.splice(itemsAfter((x) => set.has(x)), 0, i.id);
  }
  for (const i of RMINOR) { sa.problems.push(line2(i)); sa.items.push(i.id); }
  sa.counts = { items: sa.items.length, never_cut: sa.problems.filter(isNc).length };
  sa.size = `One area, ${sa.items.length} items, ${sa.counts.never_cut} never cut, 1 major. Never-cut items first, then the major item, then as many as room allows in the listed order; say which were reached. Large: split into two SK sub-runs (never-cut + major + money/Quit items first, then tests and words) if the plan needs it.`;
  sa.decisions.push(`Session lead, 2026-12-04 18:15 UTC ${TAG2}: from w8j-plain-words's review (fix-needed; B1 and B2 went to its fix-up): ${RNC.map((i) => i.id).join(", ")} (never cut) after the never-cut items already here; ${RMINOR.map((i) => i.id).join(", ")} at the end. Its notes 9-12 were already here (W8j-fxpw-answersmarker, W8j-fxpw-gatesdoc, W8j-fxpw-blockinglabel, W8j-fxpw-approvalsraw); note 14 is covered by W8j-fxpw-sdkecho; F checks: ${RF.map((i) => i.id).join(", ")}.`);
  if (sa.problems.length !== sa.items.length) throw new Error(`sk-w8j-carried problems ${sa.problems.length} != items ${sa.items.length}`);
  fs.writeFileSync(SF, JSON.stringify(s, null, 2)); console.log("REVIEW: sk-w8j-carried", JSON.stringify(sa.counts), "first:", sa.items.slice(0, 12).join(","));
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    const a = d.areas.find((x) => x.key === "w8j-plain-words"); if (!a) throw new Error(`w8j-plain-words missing in ${P}`);
    a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG2));
    a.decisions.push(`Session lead, 2026-12-04 18:15 UTC ${TAG2}: the review (fix-needed) sent B1 (phone nav badge count) and B2 (phone change card raw block) to the fix-up; of its 18 non-blocking notes, ${[...RNC, ...RMINOR].map((i) => i.id).join(", ")} went to sk-w8j-carried (the first four never cut) and ${RF.map((i) => i.id).join(", ")} to F; notes 9-12 and 14 were already routed.`);
    if (Array.isArray(d.triage)) {
      d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG2));
      d.triage.push(...[...RNC, ...RMINOR].map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: "sk-w8j-carried (skills-area-plan.json)", evidence: SRC2, note: `${TAG2}${i.never_cut ? " never cut" : ""}` })));
      d.triage.push(...RF.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "final check", area: "F", evidence: SRC2, note: TAG2 })));
    }
    if (d.final_check_additions) {
      if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
      const ids = RF.map((i) => i.id);
      d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => !ids.includes(x.id));
      d.final_check_additions.w8j_leftovers.push(...RF);
    }
    fs.writeFileSync(P, JSON.stringify(d, null, 2));
    console.log("REVIEW:", P.split("/").pop(), "F leftovers", d.final_check_additions ? d.final_check_additions.w8j_leftovers.length : "-");
  }
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG2)); keep.push(...RNC.map((i) => ({ ...i, area: "sk-w8j-carried", note: TAG2 })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("REVIEW: never-cut list", keep.length);
}
// ---------------------------------------------------------------------------------------------------------------
// FIXUP SECTION (session lead, 2026-12-04 19:00 UTC): fixup:w8j-plain-words fixed the review's B1 (the phone's Inbox tab
// counts what Needs you counts; the palette hint says 'need you') and B2 (a phone change card keeps its lines under Details)
// at 96ad2411; every suite green. Its not_done (the phone walk used the fake state service: no Postgres here) is an F check
// and a post-merge check; new problem 0 (approvals-web counts only blocking cards) goes beside W8j-fxpw-approvalsraw in the
// first SK part; new problem 1 (the fake's generic approval card has no line under its buttons) is a fake-drift item; its
// UPDATE-LOG and CHANGELOG lines go to G. Tag "(w8j-plain-words fixup rest)". Idempotent.
{
  const TAG3 = "(w8j-plain-words fixup rest)";
  const SRC3 = "Source: runW8-W8j-fixup-w8j-plain-words.json (96ad2411), not_done and new_problems.";
  const FX = [
    { id: "W8j-fxfu-approvalscount", severity: "minor", text: "The approvals web app counts and labels only blocking cards (apps/approvals-web AppContext blockingCount, Inbox.tsx reportBlockingCount; fix-up new problem 0), while the desktop and, since the w8j-plain-words fix-up, the phone count every card that needs the person ('N need you'). Do it with W8j-fxpw-approvalsraw: the same needs-you count and words (needsYouOf / needsYouCount; never 'N blocking'); an approvals-web case that reads the count beside the heading." },
    { id: "W8j-fxfu-fakemerge", severity: "tests", text: "The fake state service's generic approval card (req_merge: Approve, Reject, Ask later) has no line under its buttons, because requestWords words that test row that way (fix-up new problem 1; /tmp/frbench/fixup-w8j-plain-words/steps/after-p1-phone-inbox-375-cap-card.png). Give the fake row the fields a real merge card has, so the phone tests read a real card's lines." },
  ];
  const FXF = [
    { id: "W8j-fxfu-phonereal", run: "F-W8-1", never_cut: false, text: "The w8j-plain-words fix-up walked the phone against the UI's fake state service (with the real daemon's cap row copied in), because the real services/state-api needs Postgres (FORERUNNER_STATE_URL) and none runs on the session machine (fix-up not_done). F (and the post-merge check, with a throwaway cluster) reads the phone Inbox through the real state-api: the Inbox tab's number equals 'Needs you (N)' and the desktop's count; a change card keeps its lines under Details; no raw block. With W8j-rvpw-phonereal. " + TAG3 },
  ];
  const GX = [{ id: "W8j-fxfu-changelog", note: "w8j-plain-words fix-up (96ad2411), add to its UPDATE-LOG line: 'the phone's Inbox tab counts what Needs you counts, and a change card on the phone keeps its lines under Details as on the desktop.' CHANGELOG: 'On the phone, the number on the Inbox tab matches Needs you, and a change card shows its details the way the desktop does.' " + TAG3 }];
  const line3 = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG3} ${SRC3}`;
  const SF = "/tmp/frbench/skills-area-plan.json";
  const s = JSON.parse(fs.readFileSync(SF, "utf8"));
  const sa = s.areas.find((x) => x.key === "sk-w8j-carried"); if (!sa) throw new Error("sk-w8j-carried missing");
  const IDS3 = FX.map((i) => i.id);
  sa.problems = sa.problems.filter((p) => !String(p).includes(TAG3)); sa.items = sa.items.filter((x) => !IDS3.includes(x));
  sa.decisions = sa.decisions.filter((x) => !String(x).includes(TAG3));
  // W8j-fxfu-approvalscount right after W8j-fxpw-approvalsraw (same files); the fake item at the end.
  const pi = sa.problems.findIndex((p) => String(p).includes("] W8j-fxpw-approvalsraw:")); const ii = sa.items.indexOf("W8j-fxpw-approvalsraw");
  if (pi < 0 || ii < 0) throw new Error("W8j-fxpw-approvalsraw not in sk-w8j-carried");
  sa.problems.splice(pi + 1, 0, line3(FX[0])); sa.items.splice(ii + 1, 0, FX[0].id);
  sa.problems.push(line3(FX[1])); sa.items.push(FX[1].id);
  sa.counts = { items: sa.items.length, never_cut: sa.problems.filter(isNc).length };
  sa.size = `One area, ${sa.items.length} items, ${sa.counts.never_cut} never cut, 1 major. Never-cut items first, then the major item, then as many as room allows in the listed order; say which were reached. Large: split into two SK sub-runs (never-cut + major + money/Quit items first, then tests and words) if the plan needs it.`;
  sa.decisions.push(`Session lead, 2026-12-04 19:00 UTC ${TAG3}: from w8j-plain-words's fix-up (96ad2411, B1 and B2 fixed): W8j-fxfu-approvalscount right after W8j-fxpw-approvalsraw (the same approvals-web files), W8j-fxfu-fakemerge at the end; F: W8j-fxfu-phonereal.`);
  if (sa.problems.length !== sa.items.length) throw new Error(`sk-w8j-carried problems ${sa.problems.length} != items ${sa.items.length}`);
  fs.writeFileSync(SF, JSON.stringify(s, null, 2)); console.log("FIXUP: sk-w8j-carried", JSON.stringify(sa.counts));
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    const a = d.areas.find((x) => x.key === "w8j-plain-words"); if (!a) throw new Error(`w8j-plain-words missing in ${P}`);
    a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG3));
    a.decisions.push(`Session lead, 2026-12-04 19:00 UTC ${TAG3}: the fix-up (96ad2411) fixed B1 and B2 with every suite green; ${FX.map((i) => i.id).join(", ")} went to sk-w8j-carried and ${FXF.map((i) => i.id).join(", ")} to F.`);
    if (Array.isArray(d.triage)) {
      d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG3));
      d.triage.push(...FX.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: "sk-w8j-carried (skills-area-plan.json)", evidence: SRC3, note: TAG3 })));
      d.triage.push(...FXF.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "final check", area: "F", evidence: SRC3, note: TAG3 })));
    }
    if (d.final_check_additions) {
      if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
      const ids = FXF.map((i) => i.id);
      d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => !ids.includes(x.id));
      d.final_check_additions.w8j_leftovers.push(...FXF);
    }
    fs.writeFileSync(P, JSON.stringify(d, null, 2));
  }
  const GF = "/tmp/frbench/phaseG-notes.json";
  const g = JSON.parse(fs.readFileSync(GF, "utf8"));
  g.items = g.items.filter((x) => !String(x.note || "").includes(TAG3)); g.items.push(...GX);
  fs.writeFileSync(GF, JSON.stringify(g, null, 2)); console.log("FIXUP: phaseG notes", g.items.length);
}
// ---------------------------------------------------------------------------------------------------------------
// POSTMERGE SECTION (session lead, 2026-12-04 19:55 UTC): postmerge:w8j-5 on d639a9e5 (nothing pushed). Services
// (state-api 188, cloud-runner 76), approvals-web 59, the old store at 0.80/1.25/0.70 (started lines and start-check exact),
// the phone through the real state-api on a throwaway Postgres (B1 and B2 hold) and the walks all held. Its problems_left:
// 1 the phone's biometric prompt says 'Confirm: Raise the monthly cap ...' after Reject, and 2 the phone's plan card no
// longer says what it writes or costs (both never cut, both from 577da5dd, W8i-mb-phoneraw) go first into sk-w8j-carried
// after the never-cut items already there; 3 (W8j-rvpw-crashrunning) and 4 (W8j-mg4-loglines) are already there and get
// this check's evidence; 5 (stale Settings dialog after its card was answered in the Inbox) is a minor item at the end;
// 6 (two words for 'nothing to run') is evidence for W8j-fxpw-nothingrefused; 7 (the USD-only started event not walked)
// is an F check. Tag "(w8j-plain-words postmerge rest)". Idempotent.
{
  const TAG4 = "(w8j-plain-words postmerge rest)";
  const SRC4 = "Source: runW8-W8j-postmerge-5.json (d639a9e5), problems_left.";
  const MARK = " Post-merge 5 adds:";
  const PNC = [
    { id: "W8j-pm5-phonebiometric", severity: "minor", never_cut: true, text: "A false sentence on a money card (never cut; post-merge 5 problem 1, from 577da5dd W8i-mb-phoneraw): on the phone, after the person taps Reject on 'Raise the monthly cap to CHF 250.00?', the fingerprint or face prompt reads 'Confirm: Raise the monthly cap to CHF 250.00?' (apps/ui/src/mobile/store.tsx:1144 at d639a9e5, assertHighRisk(`Confirm: ${(request.title ?? request.why).slice(0, 80)}`); at 9f0d2587, store.tsx:1122, it read 'Confirm: the monthly cap'). The answer sent is still Reject, but the person is asked to confirm the raise they refuse, and one who taps Cancel to block the raise sends nothing. Pass the chosen answer into MobileController.answerRequest and word the prompt by it ('Reject: raise the monthly cap to CHF 250.00' / 'Approve: ...', or 'Send your answer: No, keep CHF 150.00'), on iOS and Android (BiometricPrompt title and subtitle); a phone case per answer that reads the prompt text, at 375 px (shot /tmp/frbench/pm5-benches/pm5-pg/steps/phone-d5a-prompt-after-reject.png)." },
    { id: "W8j-pm5-phoneplan", severity: "minor", never_cut: true, text: "The phone's plan card no longer says what it writes or what it costs (never cut: writing to the person's work, and money; post-merge 5 problem 2, from 577da5dd): at d639a9e5 the phone shows only 'Plan for \"Phone check\": 2 tasks', 'Nothing is written until you approve it.' and 'Approve and start: Writes these 2 tasks and starts working on them now.', with no task, no doc and no estimate, while the desktop card lists both tasks (about CHF 0.11 and 0.12), 'About CHF 0.23 for the 2 tasks.' and the decision; at 9f0d2587 the phone at least showed the why and the steps. Cause: apps/ui/src/mobile/screens/InboxScreen.tsx:116 `const details = request.details ?? request.steps.map(inAppText)`, and the state service's view of a plan card (requestView) has details [] because the desktop draws the plan from changeCard.proposal. Give the phone (and services/state-api's view) the plan's tasks, docs, estimate and decision in words, from the same helper the desktop uses; a phone case at 375 px through the state-api view that reads each task's title, its CHF estimate and the total (shot /tmp/frbench/pm5-benches/pm5-pg/steps/phone-d3-inbox-375-cap-card.png and the GET /requests/:id body)." },
  ];
  const PMINOR = [
    { id: "W8j-pm5-staledialog", severity: "words", text: "A Settings change dialog left open while its card is answered in the Inbox (post-merge 5 problem 5; also at 9f0d2587; money safe): the dialog keeps asking 'Raise the monthly cap to CHF 400.00? Confirm on this device.'; Confirm then says 'Not done: no pending confirmation with that id (it may have expired).' (packages/commands/src/executor.ts:2049), which names an id and gives a wrong reason (the card was answered, not expired); and closing such a dialog with Escape quietly answers its Inbox card 'You said no; nothing changed.'. Close or re-word the dialog when its card is answered elsewhere ('You already answered this in the Inbox: ...'), say the refusal without 'id', and decide whether Escape should answer the card (say it in the dialog if so); a UI case (shots /tmp/frbench/pm5-benches/pm5-new/steps/24-e1-settings-dialog-after-the-inbox-approved.png, 32-e4-...)." },
  ];
  const ADD = {
    "W8j-rvpw-crashrunning": `${MARK} after a hard kill with the app open (stop.mjs --keep-ui --hard) on d639a9e5 the run bar and Overview rightly say 'Not known now', but the header 'The coder works on "Write the second long note" (1 of 2 done)', Next '"Write the second long note": Running' and the 'Open running session' button on the project page AND on Home still say it runs (shots /tmp/frbench/pm5-benches/pm5-new/steps/16-c2-..., 17-c3-home-...). ${TAG4}`,
    "W8j-mg4-loglines": `${MARK} on an old store (built at 9f0d2587, read at d639a9e5) the same spend reads Tasks Cost and 'Session over' CHF 0.01/0.03 at 0.80 and 0.70 but 0.02/0.05 at 1.25, 'about CHF' estimates 0.06/0.03, 0.09/0.04, 0.05/0.02, Left this month 149.95, 149.93, 149.96; at 1.25 the meter beside the 0.02/0.05 lines still reads 0.01/0.03 (shots /tmp/frbench/pm5-benches/oldstore-new-steps/10-18 against 01-09). ${TAG4}`,
    "W8j-fxpw-nothingrefused": `${MARK} the refusal is in words, not a raw 400: the Start dialog and POST /sessions say 'Nothing can run: no task is ready.', while a queued session that found nothing says 'Ended: nothing was left to run' (both true; shots /tmp/frbench/pm5-benches/pm5-new/steps/09-a9-..., 07-a7-...). Use one wording for the one fact. ${TAG4}`,
  };
  const PF = [
    { id: "W8j-pm5-startedusd", run: "F-W8-1", never_cut: false, text: "W8j-mg3-startedline's fallback for an older session.started event that names only USD was not walked (post-merge 5 problem 7): the 9f0d2587 store's events already carry budgetCapChfMicro, and the event table's append_only trigger stops editing one. Only apps/ui/test/real-daemon.test.ts covers it. F (or the SK first part's merge) builds an old store from a commit before the CHF was added to session.started (git log -S budgetCapChfMicro -- packages) and reads the session's first feed line at two rates. " + TAG4 },
    { id: "W8j-pm5-done", run: "F-W8-1", never_cut: false, text: "Post-merge 5 (d639a9e5) already saw these hold, so F only re-reads them on the real-model run: the phone at 375 px through the real services/state-api on Postgres (nav badge, aria '2 need you' and 'Needs you (2)' equal the desktop's; the cap card's words equal the desktop's, Details collapsed, no raw block: W8j-fxfu-phonereal and W8j-rvpw-phonereal); 'Ended: nothing was left to run' on a queued Start; the run bar after Quit and after a hard kill; the monthly cap card through Settings and the Inbox; the handover row 'up to CHF 5.00'; no request id in the committed answers file or the Updates screen; start-check exact (6400000 / 4000000) at three rates. " + TAG4 },
  ];
  const line4 = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG4} ${SRC4}`;
  const SF = "/tmp/frbench/skills-area-plan.json";
  const s = JSON.parse(fs.readFileSync(SF, "utf8"));
  const sa = s.areas.find((x) => x.key === "sk-w8j-carried"); if (!sa) throw new Error("sk-w8j-carried missing");
  const IDS4 = [...PNC, ...PMINOR].map((i) => i.id);
  sa.problems = sa.problems.filter((p) => !String(p).includes(TAG4) || Object.keys(ADD).some((k) => String(p).includes(`] ${k}:`)));
  sa.items = sa.items.filter((x) => !IDS4.includes(x));
  sa.decisions = sa.decisions.filter((x) => !String(x).includes(TAG4));
  // evidence on items already here: strip an earlier addendum, then add it
  for (const [id, add] of Object.entries(ADD)) {
    const k = sa.problems.findIndex((p) => String(p).includes(`] ${id}:`)); if (k < 0) throw new Error(`${id} not in sk-w8j-carried`);
    sa.problems[k] = String(sa.problems[k]).split(MARK)[0] + add;
  }
  const ncCount = () => { let pi = 0; while (pi < sa.problems.length && isNc(sa.problems[pi])) pi++; return pi; };
  const ncIdSet = () => new Set(sa.items.filter((x) => sa.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`))));
  const itemsAfter = (pred) => { let ii = 0; while (ii < sa.items.length && pred(sa.items[ii])) ii++; return ii; };
  for (const i of PNC) {
    sa.problems.splice(ncCount(), 0, line4(i));
    const set = ncIdSet(); set.delete(i.id);
    sa.items.splice(itemsAfter((x) => set.has(x)), 0, i.id);
  }
  for (const i of PMINOR) { sa.problems.push(line4(i)); sa.items.push(i.id); }
  sa.counts = { items: sa.items.length, never_cut: sa.problems.filter(isNc).length };
  sa.size = `One area, ${sa.items.length} items, ${sa.counts.never_cut} never cut, 1 major. Never-cut items first, then the major item, then as many as room allows in the listed order; say which were reached. Large: split into two SK sub-runs (never-cut + major + money/Quit items first, then tests and words) if the plan needs it.`;
  sa.decisions.push(`Session lead, 2026-12-04 19:55 UTC ${TAG4}: from post-merge 5 on d639a9e5 (all its checks held; nothing pushed): ${PNC.map((i) => i.id).join(", ")} (never cut, both from 577da5dd) after the never-cut items already here; ${PMINOR.map((i) => i.id).join(", ")} at the end; its evidence added to ${Object.keys(ADD).join(", ")}; F: ${PF.map((i) => i.id).join(", ")}.`);
  if (sa.problems.length !== sa.items.length) throw new Error(`sk-w8j-carried problems ${sa.problems.length} != items ${sa.items.length}`);
  for (let k = 0; k < sa.items.length; k++) if (!String(sa.problems[k]).includes(`] ${sa.items[k]}:`)) throw new Error(`order mismatch at ${k}: ${sa.items[k]}`);
  fs.writeFileSync(SF, JSON.stringify(s, null, 2)); console.log("POSTMERGE: sk-w8j-carried", JSON.stringify(sa.counts), "first:", sa.items.slice(0, 14).join(","));
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    const a = d.areas.find((x) => x.key === "w8j-plain-words"); if (!a) throw new Error(`w8j-plain-words missing in ${P}`);
    a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG4));
    a.decisions.push(`Session lead, 2026-12-04 19:55 UTC ${TAG4}: post-merge 5 (d639a9e5) held on services, approvals-web, the old store at three rates, the phone through the real state-api on Postgres and the walks; ${[...PNC, ...PMINOR].map((i) => i.id).join(", ")} went to sk-w8j-carried (the first two never cut), its evidence to ${Object.keys(ADD).join(", ")}, and ${PF.map((i) => i.id).join(", ")} to F.`);
    if (Array.isArray(d.triage)) {
      d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG4));
      d.triage.push(...[...PNC, ...PMINOR].map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: "sk-w8j-carried (skills-area-plan.json)", evidence: SRC4, note: `${TAG4}${i.never_cut ? " never cut" : ""}` })));
      d.triage.push(...PF.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "final check", area: "F", evidence: SRC4, note: TAG4 })));
    }
    if (d.final_check_additions) {
      if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
      const ids = PF.map((i) => i.id);
      d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => !ids.includes(x.id));
      d.final_check_additions.w8j_leftovers.push(...PF);
    }
    fs.writeFileSync(P, JSON.stringify(d, null, 2));
    console.log("POSTMERGE:", P.split("/").pop(), "F leftovers", d.final_check_additions ? d.final_check_additions.w8j_leftovers.length : "-");
  }
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG4)); keep.push(...PNC.map((i) => ({ ...i, area: "sk-w8j-carried", note: TAG4 })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("POSTMERGE: never-cut list", keep.length);
}
