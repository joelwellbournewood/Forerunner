// Routes what the W8g redo of w8f-feed-tail left (session lead, 2026-12-01 18:20 UTC): fix d1b8e3b, review fix-needed (1 blocking,
// fixed by the fixup at cbff8ce), runW8-W8g-{fix,review,fixup}-w8f-feed-tail.json. Idempotent: tagged "(w8f-feed-tail redo rest)".
const fs = require("fs");
const TAG = "(w8f-feed-tail redo rest)";
const SRC = "Sources: runW8-W8g-fix-w8f-feed-tail.json (d1b8e3b), runW8-W8g-review-w8f-feed-tail.json, runW8-W8g-fixup-w8f-feed-tail.json (fixup head cbff8ce).";
const GHW_NC = [
  { id: "W8g-feed2-cutline", severity: "words", never_cut: true, text: "A false impression the person reads (never cut; review non-blocking 3, the fixup's note): while GitHub cannot be read and the lines have lapsed, the Overview's On GitHub block still says 'Read from GitHub 1 minute ago.' (the last good read) and shows the old line, with no word that GitHub cannot be read now (bench step 10 of the review). Add one line saying GitHub cannot be read right now and since when, using the persisted last-read-failed mark W8g-ghw2-lapsed added to status-board.ts; a composed case with GitHub cut at the client, and the fake daemon in step." },
  { id: "W8g-feed2-firstsight", severity: "words", never_cut: true, text: "A missing sentence the user guide promises (never cut; W8e-left-95's sibling, the fixer's new problem): sessionsSince tells only the current line when nothing was told yet for a writer (first sight with no Last session line, then several of the other Forerunner's sessions before the next read), so Ada's Updates name only the last of Bob's sessions. Tell each session not yet told, also on first sight; a composed two-home case with three sessions before the first read." },
];
const GHW_LOW = [
  { id: "W8g-feed2-reads", severity: "perf", never_cut: false, text: "Reads (review non-blocking 5 and the fixer's note): the Overview's pull request listing (not the feed) reads GET /repos/<owner>/<repo>, rules/branches/main and branches/main unconditionally every minute while shown; and the feed reads every repository project every five minutes while the app runs, listing open issues in full each pass for a project whose status issue was never found. Make the listing's reads conditional (ETag) and the not-found issue search back off; request-count cases on the stand-in." },
];
const CHAT = [{ id: "W8g-feed2-recall-login", severity: "words", never_cut: true, text: "A sentence the person reads that names them in the third person (never cut; the fixup's not_done, W8e-left-60's sibling through the model): with one person on two computers and one GitHub login, chat's recall records (packages/runtime/src/conversation/recall.ts: 'ada's Forerunner works on ...') and the briefs' 'Announced on GitHub by ada's Forerunner: ...' (status-read.ts announcedBriefLines and the plan-only block) name the person's own other computer by their login, so chat can answer Ada 'ada's Forerunner works on X'. Give these model-facing lines 'your other computer' when the login is this install's own, assert the exact text the model receives, and a chat case where the answer names the other computer. The status comment on GitHub keeps the login (everyone reads GitHub)." }];
const WORDS = [
  { id: "W8g-feed2-tests", severity: "tests", never_cut: false, text: "The W8g-ghw2-lapsed composed cases trigger the failing read by calling statusBoard.readBoard directly and age the line by rewriting status-issue.json (review non-blocking 2): drive them through the feed's tick() or a Start with the clock moved, as W8f-left-21 did for the feed cases." },
  { id: "W8g-feed2-zone", severity: "minor", never_cut: false, text: "A view right after a time zone change uses the old zone once (refreshZone runs in the background); the next view is right (review non-blocking 6). Use the new zone at once; a UI case." },
  { id: "W8g-feed2-inbox", severity: "words", never_cut: false, text: "A session that did a task has an Inbox Update naming only what it did, not the task it left for another Forerunner's pull request (the fixup's new problem; there before W8g, for every login). Add the left task to the Update; a composed case." },
];
const FINAL = { id: "W8g-feed2-live", run: "F-W8-1", never_cut: false, text: "Two Forerunners on forerunner-sandbox (w8f-feed-tail redo): (1) the two-bench journey's new check ada-told-per-session (several of Bob's sessions, one Updates line each); (2) count the feed's GitHub requests over an hour with several repository projects; (3) one person on two computers with one login and the same task on both: the block, the task row, Next and the header name 'your other computer', never the login; (4) time zone steps: set the zone in the setup assistant's first step (POST /setup/profile), not in Settings (there is no Time zone row). " + TAG };
const DECISION = `Session lead, 2026-12-01 18:20 UTC ${TAG}: W8-feed-4's acceptance line 'the same frame updates Talk's line' is corrected, not built. Talk's first line is the run indicator's compact form for this computer (apps/ui/src/shell/ConversationPanel.tsx, RunIndicator form='compact'); it holds nothing the On GitHub feed reads, and the owner's decision D8/D9 never asked for the other person's work in Talk. The feed frame updates the Overview's block, the pull request rows and Updates; Talk's line stays what runs here.`;
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
function add(a, items, pos) {
  a.problems = a.problems.filter((p) => !String(p).includes(TAG));
  a.items = a.items.filter((x) => !items.some((i) => i.id === x));
  let k, pk;
  if (pos === "beforeAdr") { k = a.items.indexOf("W8g-ghw-adr"); pk = a.problems.findIndex((p) => String(p).includes("W8g-ghw-adr:")); }
  else if (pos === "afterNeverCut") { k = a.problems.filter((p) => /never cut\]/.test(String(p))).length; pk = k; }
  else { k = a.items.length; pk = a.problems.length; }
  if (k < 0) k = a.items.length; if (pk < 0) pk = a.problems.length;
  a.items.splice(k, 0, ...items.map((i) => i.id)); a.problems.splice(pk, 0, ...items.map(line));
  a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length };
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  const r = A("w8h-github-work-rest");
  add(r, GHW_NC, "afterNeverCut"); add(r, GHW_LOW, "beforeAdr");
  r.size = `Medium-large: ${r.counts.items} items, ${r.counts.never_cut} never cut. Cut line: the never-cut items first; then W8g-ghw2-lastresult, -nextclause, -title, W8g-feed2-reads (first to fall); the ADR line is last.`;
  r.decisions = r.decisions.filter((x) => !String(x).includes(TAG));
  r.decisions.push(`Session lead, 2026-12-01 18:20 UTC ${TAG}: added ${[...GHW_NC, ...GHW_LOW].map((i) => i.id).join(", ")} from the W8g redo of w8f-feed-tail (the feed's files are w8f-feed-tail's, merged in W8g; this area takes these lines of status-board.ts, the feed's session lines and the Overview listing's reads). Items in this order: ${r.items.join(", ")}.`);
  const c = A("w8f-chat-tail");
  c.problems = c.problems.filter((p) => !String(p).includes(TAG)); c.items = c.items.filter((x) => !CHAT.some((i) => i.id === x));
  c.problems.unshift(...CHAT.map(line)); c.items.unshift(...CHAT.map((i) => i.id));
  c.counts = { items: c.items.length, never_cut: c.problems.filter((p) => /never cut\]/.test(String(p))).length };
  c.decisions = (c.decisions || []).filter((x) => !String(x).includes(TAG));
  c.decisions.push(`Session lead, 2026-12-01 18:20 UTC ${TAG}: added ${CHAT[0].id} first (never cut) from the W8g redo of w8f-feed-tail; it touches status-read.ts's announcedBriefLines (w8g-github-work's file, merged) only for the own-login words.`);
  const w = A("w8f-words-fake");
  add(w, WORDS, "end");
  w.decisions = (w.decisions || []).filter((x) => !String(x).includes(TAG));
  w.decisions.push(`Session lead, 2026-12-01 18:20 UTC ${TAG}: added ${WORDS.map((i) => i.id).join(", ")} from the W8g redo of w8f-feed-tail, below the cut line's never-cut items.`);
  const f = A("w8f-feed-tail");
  f.decisions = f.decisions.filter((x) => !String(x).includes(TAG)); f.decisions.push(DECISION);
  if (Array.isArray(d.decisions)) { d.decisions = d.decisions.filter((x) => !JSON.stringify(x).includes(TAG)); d.decisions.push(typeof d.decisions[0] === "string" || d.decisions.length === 0 ? DECISION : { id: "W8-feed-4-talk", decision: DECISION }); }
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...[...GHW_NC, ...GHW_LOW].map((i) => tri(i, "w8h-github-work-rest")), ...CHAT.map((i) => tri(i, "w8f-chat-tail")), ...WORDS.map((i) => tri(i, "w8f-words-fake")));
  }
  if (d.final_check_additions && Array.isArray(d.final_check_additions.w8f_leftovers)) {
    d.final_check_additions.w8f_leftovers = d.final_check_additions.w8f_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8f_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "rest", r.counts, "chat", c.counts, "words", w.counts, "decisions", Array.isArray(d.decisions) ? d.decisions.length : typeof d.decisions);
}
const NC = "/tmp/frbench/w8h-never-cut.json";
const nc = JSON.parse(fs.readFileSync(NC, "utf8"));
const arr = Array.isArray(nc) ? nc : nc.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...GHW_NC.map((i) => ({ ...i, area: "w8h-github-work-rest", note: TAG })), ...CHAT.map((i) => ({ ...i, area: "w8f-chat-tail", note: TAG })));
fs.writeFileSync(NC, JSON.stringify(Array.isArray(nc) ? keep : { ...nc, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
