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
