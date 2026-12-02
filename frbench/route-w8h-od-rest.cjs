// Routes what W8h's w8h-own-devices-rest left (session lead, 2026-12-02 06:15 UTC): fix e410c16 (new_problems, not_done),
// review fix-needed (1 blocking: the Overview's 'Running now' for a gone session, for the fixup). Routed before w8g-start-tail
// starts. Idempotent: tagged "(w8h-own-devices-rest rest)".
const fs = require("fs");
const TAG = "(w8h-own-devices-rest rest)";
const SRC = "Sources: runW8-W8h-fix-w8h-own-devices-rest.json (e410c16), runW8-W8h-review-w8h-own-devices-rest.json (fix-needed: the Overview's Running now, for the fixup).";
const WF = [
  { id: "W8h-od3-taskrunning", severity: "words", never_cut: true, text: "A false status (never cut; the fixer's new problem and not_done, review non-blocking 1): a task held by a gone computer's session still reads 'Running' in the session page's 'Tasks in this session' (session-list.ts hereOf about :829), on its Tasks row, group and drawer (task-words.ts in_progress), in the Overview's Next line and in chat's task list; chat's facts also say 'running_sessions: 1' next to the gone '# Working now' line; the task stays in_progress in the store until a start check lapses its claim. Use the gone words wherever the session is gone (W8f-left-8's rule), with UI, real-daemon and chat cases; screenshots in /tmp/frbench/review-w8h-own-devices-rest/steps (16, 18, 19)." },
  { id: "W8h-od3-sofar", severity: "words", never_cut: true, text: "A sentence that says the work goes on (never cut; review non-blocking 2): the Sessions row of a gone session reads '05:46 · under a minute · CHF 0.00 so far' (session-list spentWords); 'so far' implies it continues. Drop 'so far' for a gone session; a UI case." },
  { id: "W8h-od3-runline", severity: "words", never_cut: true, text: "A present-tense promise on a gone session (never cut; review non-blocking 3): the session page of a gone session keeps 'This run may spend CHF 2.40: before a step that could take it past CHF 1.92 it is told to wrap up ...' under 'Its task when last seen'. Say it in the past or leave it out for a gone session; a UI case." },
  { id: "W8h-od3-stale", severity: "words", never_cut: true, text: "A stale view (never cut; review non-blocking 4): a session page left open while the other computer goes quiet keeps the seen state ('This session runs on your other computer ...', 'Working', 'Live'), because the SSE stream sends session.changed only when steps, spend or status change. Send a change (or re-read) when the device's last-seen crosses the gone line; a composed case with a fake clock." },
];
const ST = [{ id: "W8h-od3-estimate", severity: "words", never_cut: true, text: "A money estimate that is too low (never cut; review non-blocking 6): a cross-device lapsed review on a local (no-repository) project: the other computer's Start dialog prices only the review (reviewWaitsFor), but reviewOnlyResult cannot prepare the workspace there and the specialist reruns, so the shown estimate is low for that run (the session budget still holds). Price the specialist too when the review cannot run here, or say so; a composed two-home case." }];
const WR = [
  { id: "W8h-od3-adr", severity: "words", never_cut: false, text: "ADR 0123's amendment says the id hint is 'never written anywhere' but also names the daemon's start line, which goes into the daemon log (review non-blocking 5). Tighten the wording to what is true." },
  { id: "W8h-od3-redowindow", severity: "minor", never_cut: false, text: "A process death in the tiny window between a verdict and dropKeptForReview leaves a review-pending entry; a later Redo of a done task (attempt unchanged) could be reviewed instead of rerun when the work hash is unchanged (fixer and review non-blocking 7). Clear the entry in the Redo command (commands/task.ts); a unit case." },
  { id: "W8h-od3-recalltest", severity: "tests", never_cut: false, text: "The compose wiring ConversationDeps.sessionDevice -> RecallDeps.deviceId is covered at the daemon boundary only for '# Working now', not for a recall hit (review non-blocking 8). Add a real-daemon chat case where recall answers about a gone session." },
  { id: "W8h-od3-blank", severity: "minor", never_cut: false, text: "While the first /health is pending the main area is blank instead of each page's Loading (review non-blocking 9). Show one Loading line." },
];
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const tri = (i, area) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` });
function counts(a) { a.counts = { items: a.items.length, never_cut: a.problems.filter((p) => /never cut\]/.test(String(p))).length }; }
function add(a, items, pos) {
  a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !items.some((i) => i.id === x));
  if (pos === "first") { a.problems.unshift(...items.map(line)); a.items.unshift(...items.map((i) => i.id)); }
  else if (pos === "afterNC") { const k = a.problems.filter((p) => /never cut\]/.test(String(p))).length; a.problems.splice(k, 0, ...items.map(line)); a.items.splice(k, 0, ...items.map((i) => i.id)); }
  else { a.problems.push(...items.map(line)); a.items.push(...items.map((i) => i.id)); }
  counts(a);
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  a.decisions.push(`Session lead, 2026-12-02 06:15 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8h-own-devices-rest's fix and review. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8f-words-fake"), WF, "first");
  add(A("w8g-start-tail"), ST, "afterNC");
  add(A("w8h-words-redo"), WR, "end");
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...WF.map((i) => tri(i, "w8f-words-fake")), ...ST.map((i) => tri(i, "w8g-start-tail")), ...WR.map((i) => tri(i, "w8h-words-redo")));
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, "words-fake", A("w8f-words-fake").counts, "start-tail", A("w8g-start-tail").counts, "words-redo", A("w8h-words-redo").counts);
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...WF.map((i) => ({ ...i, area: "w8f-words-fake", note: TAG })), ...ST.map((i) => ({ ...i, area: "w8g-start-tail", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
