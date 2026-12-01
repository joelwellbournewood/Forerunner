// Routes what the W8g redo of w8g-start-money left (session lead, 2026-12-01 20:25 UTC): fix 9f049a5, review PASS (no fixup).
// runW8-W8g-{fix,review}-w8g-start-money.json. w8g-journey-tail had already started, so the start-money items go to W8h's
// w8g-start-tail (first, never-cut ones first) and chat's to w8f-chat-tail. Idempotent: tagged "(w8g-start-money redo rest)".
const fs = require("fs");
const TAG = "(w8g-start-money redo rest)";
const SRC = "Sources: runW8-W8g-fix-w8g-start-money.json (9f049a5), runW8-W8g-review-w8g-start-money.json (pass).";
const START_NC = [
  { id: "W8g-sm2-rate", severity: "major", never_cut: true, text: "Money (never cut; the fixer's new problem, W8e-left-11's sibling): the Inbox plan card converts its USD figures to CHF with the UI's default rate (apps/ui InboxPage.tsx intakeCardTotal: usdMicroToChfMicro with no reference, 0.8), while the daemon's start line uses its own rate (compose.ts lastRate, settable by FORERUNNER_CHF_PER_USD, or the ledger rate). With that variable set the card's CHF and the start line's differ silently. Give planTasks a Money per task, or a rate reference on the plan view, so both use the daemon's rate; a composed case with the variable set (card and start line show the same CHF), the fake daemon in step." },
  { id: "W8g-sm2-monthkept", severity: "words", never_cut: true, text: "A sentence that states as fact what only one button does (never cut; review non-blocking 2): monthKeptAtSentence ('A session of Atlas starts at 09:30 only if this month's cap has its CHF 5.00 budget left (CHF 2.40 now).') says a session starts at 09:30 before the press, true only if the person presses Continue, not Allow sessions again; and it is at least 104 characters (over 120 with a long name or a day), while its sibling monthPauseSentence is exactly 100. Make it conditional on the press and at most 100 characters (design section 5 rule 1); exact-text cases in commands and real-daemon." },
  { id: "W8g-sm2-holdgone", severity: "words", never_cut: true, text: "A promise the app cannot keep (never cut; review non-blocking 3, B3's edge): pullRequestsWaiting is read from task.reason === PR_WAITS_REASON only; if the kept work's hold file is gone, openWaitingPullRequest returns 'none' and the reason stays, so the Start dialog promises 'opens the waiting pull request' on every Start while each session ends 'Nothing could run'. When the hold file is gone, clear the reason and say what happened in one line (the kept work is not here any more), and the dialog promises nothing; a composed case with the hold file removed." },
  { id: "W8g-sm2-adaside", severity: "tests", never_cut: true, text: "A missing test of a never-cut line (review non-blocking 6): B3's two-home composed case asserts nothing about Ada's side: that the pull request Bob's Start opens once GitHub answers never writes to, comments on, closes or rebuilds Ada's pull requests (two.writesBy('bob') touches none of hers). Add the assertion to the composed case." },
];
const START_LOW = [
  { id: "W8g-sm2-exacttext", severity: "tests", never_cut: false, text: "Exact-text cases for changed start sentences (review non-blocking 1): the goes-on clause 'when your session goes on if it fits, else your next Start' is asserted nowhere with exact text (only length and a regex), and the fallback 'It runs after those tasks are done, <when>.' is exact only in the commands case. Add one real-daemon exact-text case for each." },
  { id: "W8g-sm2-morecap", severity: "words", never_cut: false, text: "B3's 'kept pull requests' result builder adds one sentence per kept pull request on result line 2 with no 'and N more' cap (design section 5 rule 5). Cap it; a case with four kept pull requests." },
  { id: "W8g-sm2-prupdate", severity: "tests", never_cut: false, text: "A Start whose only work was opening a waiting pull request ends 'completed' and posts one Inbox Update ('Kept site: GitHub answered: \"...\" has its pull request #4 now.'); no test asserts it (the fixer's new problem, seen on the bench by the review). Add a composed case." },
];
const CHAT = [{ id: "W8g-sm2-preview", severity: "words", never_cut: true, text: "A false read-back (never cut; the fixer's new problem): previewWork (chat's read-back of a move) still answers the hands-off 'A session started for it ...' for a task that waits for GitHub with the hands-off setting on, because it reads no task rows; prepareWork itself starts nothing for such a task now (W8g-ghw2-handsoff). Make the read-back say what will happen (nothing starts until GitHub answers); a chat case with exact text." }];
const WORDS = [
  { id: "W8g-sm2-runbar", severity: "words", never_cut: false, text: "The run indicator bar says '<project> · plans the session' while a continuation plans; the Sessions row already says whose session it goes on with (the fixer's new problem; run-indicator.ts). Say the same on the bar." },
  { id: "W8g-sm2-badge", severity: "words", never_cut: false, text: "A Start made while GitHub is still away shows the badge 'Ended: nothing could run' and the log line 'Ended: nothing could run: nothing done.' next to the 'GitHub still did not answer ...' result: true but redundant (review non-blocking 5). Let the result line carry it once." },
  { id: "W8g-sm2-tmpdir", severity: "tests", never_cut: false, text: "Test hygiene (review non-blocking 7): the W8f-left-25 real-daemon case creates mkdtempSync('fr-ui-real-w8g-kept-continue-') and never removes it; remove it in afterEach (removeHomes or rmSync)." },
];
const FINALS = [
  { id: "W8g-sm2-live2", run: "F-W8-2", never_cut: false, text: "Real GitHub (w8g-start-money redo): GitHub away during a run, then back: Start opens the kept pull request at no model cost and never touches the other person's pull requests. " + TAG },
  { id: "W8g-sm2-live1", run: "F-W8-1", never_cut: false, text: "Real model and a real subscription limit (w8g-start-money redo): W8f-left-24's start line figure against the real ledger; W8f-left-25 and -26 (a Continue kept for the reset, the missed line) with a real subscription limit. " + TAG },
];
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
function strip(a, items) { a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !items.some((i) => i.id === x)); }
function counts(a) { a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length }; }
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  const s = A("w8g-start-tail");
  strip(s, [...START_NC, ...START_LOW]);
  s.problems.unshift(...START_NC.map(line)); s.items.unshift(...START_NC.map((i) => i.id));
  s.problems.push(...START_LOW.map(line)); s.items.push(...START_LOW.map((i) => i.id));
  counts(s);
  s.size = `Medium-large: ${s.counts.items} items, ${s.counts.never_cut} never cut (the W8g redo's start-money leftovers, first). Cut line: the never-cut items first; then the original items in their order; W8g-sm2-exacttext, -morecap, -prupdate may end in not_done with the evidence (the last first to fall). ${TAG}`;
  s.decisions = (s.decisions || []).filter((x) => !String(x).includes(TAG));
  s.decisions.push(`Session lead, 2026-12-01 20:25 UTC ${TAG}: w8g-start-money (W8g redo) passed its review at 9f049a5; what it left goes here because w8g-journey-tail had already started. Never-cut items first: ${START_NC.map((i) => i.id).join(", ")}. Items in this order: ${s.items.join(", ")}. This area may touch InboxPage.tsx's plan-card total and planTasks for W8g-sm2-rate only.`);
  const c = A("w8f-chat-tail");
  strip(c, CHAT);
  const k = c.problems.filter((p) => /never cut\]/.test(String(p))).length;
  c.problems.splice(k, 0, ...CHAT.map(line)); c.items.splice(k, 0, ...CHAT.map((i) => i.id)); counts(c);
  c.decisions = (c.decisions || []).filter((x) => !String(x).includes(TAG));
  c.decisions.push(`Session lead, 2026-12-01 20:25 UTC ${TAG}: added ${CHAT[0].id} (never cut) from the W8g redo of w8g-start-money, right after the other never-cut item.`);
  const w = A("w8f-words-fake");
  strip(w, WORDS); w.problems.push(...WORDS.map(line)); w.items.push(...WORDS.map((i) => i.id)); counts(w);
  w.decisions = (w.decisions || []).filter((x) => !String(x).includes(TAG));
  w.decisions.push(`Session lead, 2026-12-01 20:25 UTC ${TAG}: added ${WORDS.map((i) => i.id).join(", ")} from the W8g redo of w8g-start-money, below the cut line's never-cut items.`);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...[...START_NC, ...START_LOW].map((i) => tri(i, "w8g-start-tail")), ...CHAT.map((i) => tri(i, "w8f-chat-tail")), ...WORDS.map((i) => tri(i, "w8f-words-fake")));
  }
  if (d.final_check_additions && Array.isArray(d.final_check_additions.w8f_leftovers)) {
    d.final_check_additions.w8f_leftovers = d.final_check_additions.w8f_leftovers.filter((x) => !FINALS.some((f) => f.id === x.id));
    d.final_check_additions.w8f_leftovers.push(...FINALS);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "start-tail", s.counts, "chat", c.counts, "words", w.counts);
}
const NC = "/tmp/frbench/w8h-never-cut.json";
const nc = JSON.parse(fs.readFileSync(NC, "utf8"));
const arr = Array.isArray(nc) ? nc : nc.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...START_NC.map((i) => ({ ...i, area: "w8g-start-tail", note: TAG })), ...CHAT.map((i) => ({ ...i, area: "w8f-chat-tail", note: TAG })));
fs.writeFileSync(NC, JSON.stringify(Array.isArray(nc) ? keep : { ...nc, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
