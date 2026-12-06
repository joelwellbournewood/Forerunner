// Routes the stop fix's outcome (workflow wf_be90143c-5ea, report /tmp/frbench/runW8-SK-stopfix.json; merge wf_3dd11b00-c9d):
// (1) the five items it fixed leave sk-carried-rest (W8j-sgfu-stopmiss, W8j-sgfu-laterow, W8j-sgfu-stopcleanup, W8j-wf-firstfail,
//     W8j-ci-uiwinsplit): their triage rows move to area "sk-stopfix (done)" with decision "done";
// (2) three never-cut notes go to live-early, at the end of its never-cut block (after W8j-lce-readycount);
// (3) the other notes go to sk-carried-rest: one major after the last major, the rest at the tail.
// Tag "(stopfix notes)". Idempotent: back up first, run twice, compare md5. Run LAST in the routing order (after route-sc10-notes.cjs).
const fs = require("fs");
const TAG = "(stopfix notes)";
const SRC = "Source: /tmp/frbench/runW8-SK-stopfix.json (fields reviews, fixup.not_done, review2.non_blocking).";
const EVID = "/tmp/frbench/runW8-SK-stopfix.json";
const DONE = ["W8j-sgfu-stopmiss", "W8j-sgfu-laterow", "W8j-sgfu-stopcleanup", "W8j-wf-firstfail", "W8j-ci-uiwinsplit"];
const DONE_AREA = "sk-stopfix (done)";
const LIVE = [
  { id: "W8j-stf-sourcewords", severity: "minor", never_cut: true,
    text: "A false sentence the person reads (firstfail review and fix-up not_done). packages/runtime/src/skills/find-words.ts sourceProblemOf maps a GitHub API refusal that matches no pattern ('GitHub API rate limit exceeded', 'GET /repos/o/x -> 502: Bad Gateway') to 'git could not read it', so the skills panel says \"This project's skills cannot be read now: git could not read its repository.\" when git was never asked; and a 403 for GitHub's secondary rate limit reads as 'needs a sign-in'. Fix: say what happened ('GitHub is not answering reads now', a rate limit with when it lifts), and add those reasons to the user guide's list. A failing-first case through the UI client for each (rate limit, 5xx, secondary-limit 403)." },
  { id: "W8j-stf-pauselevels", severity: "minor", never_cut: true,
    text: "A false sentence the person reads (stop fix review2, not new: same on b259884a). At the Assisted and Advisor levels (0 and 1), 'Stop after this task' pressed while a session prepares starts no task and spends nothing, but the session still files a plan card in the Inbox, ends 'Ended with a plan for you to approve: nothing done.' and notifies '\"<task>\" is ready to continue'. The user guide (Stopping and crashes) says a pause pressed before the first task ends 'Stopped after the task, as asked: N not started.', which holds only from level 2 up. Fix: the runner honours a pending pause before it files the plan card (the person asked to stop; preferred), or the guide names the exception. A failing-first real-daemon case at level 0 and at level 1 (real-daemon-stop-window.test.ts)." },
  { id: "W8j-stf-pausesender", severity: "minor", never_cut: true,
    text: "Security (stop fix review2). The brief's inbox take-in in packages/runtime/src/session/runner.ts skips any message whose body matches the pause format and names this session (pausedSessionOf(m.body) === session.id) without checking that the sender is this session's own agent; resumeSession checks from_agent_id. A peer's message shaped like a pause stays unread and stops the session at the next re-check, now also in the preparing window. Fix: also require m.from_agent_id === the session's agent id, as resumeSession does. A failing-first unit case with a peer-sent pause-shaped message." },
];
const REST = [
  { id: "W8j-stf-statusretry", severity: "minor", never_cut: true, place: "after-nc",
    text: "A false sentence other people read on GitHub (stop-fix merge walk, pre-existing; /tmp/frbench/runW8-SK-merge-stopfix.json problems_left 1). When the status issue's trailing body rebuild fails because GitHub cannot be reached (daemon.log 'status issue body not rebuilt ... ECONNREFUSED'), nothing retries it until the next session event: the issue's summary kept 'Working on now: <task> ... until 00:12 UTC' after both sessions were stopped, while the writer's own comment said 'Nothing in progress'. Code: StatusBoard.maybeBody / rebuildBody in packages/runtime/src/loop/status-board.ts. Fix: a failed rebuild is kept as pending and retried when GitHub answers again (the same read point that lifts the GitHub wait), and on start. A failing-first case: cut GitHub, stop the session, restore GitHub, and the summary says nothing is in progress without a new session event." },
  { id: "W8j-stf-doublestop", severity: "major", place: "after-majors",
    text: "Stop pressed twice while a session prepares (stop fix review and review2, base the same): the second press takes the endDeadSession path and answers 'stopped / Stopped by you' while the run has not yet reached its next check; the run ends 'stopped', not 'killed', and two session.ended events are recorded. No model call follows, but the user guide's 'it never says \"Stopped by you\" while the session still works' is only loosely true in that window. Fix: KillSwitch remembers a run that is stopping after stop() removes its registration, so a second Stop answers running until the run ends, with one session.ended. A failing-first real-daemon case." },
  { id: "W8j-stf-freezewindow", severity: "minor", place: "tail",
    text: "Stop all pressed in the milliseconds between runner.start()'s isFrozen check and kill.register: register aborts the run ('Stopped: Stop all') but does not add it to stoppedByFreeze, so the Stop all answer leaves out that run and its project (the run is stopped either way). register is shared by calibration and review runs: count only session runs. Needs its own failing case at that exact point (a hook between the check and register)." },
  { id: "W8j-stf-startgate", severity: "minor", place: "tail",
    text: "The POST /sessions start gate still waits on getRepo before requestStart (20 s in the review's probe): nothing runs and no row exists while it waits, so no money is at risk, but the Start answer is as slow as GitHub, with no word. Check against W8j-sg-skillreadwait first and merge the two if they are the same; else answer the Start at once and read the repository inside the run (after its row and its stop, as the skills read now is)." },
  { id: "W8j-stf-readpromise", severity: "minor", place: "tail",
    text: "firstfail review notes: the skills panel's 'still being read; this list updates when the read ends' promise depends on the extension.changed frame reaching the UI; check it holds after an SSE reconnect or a missed frame (else re-read on reconnect or poll while a read is pending). Also: REPO_COPY_NOT_MADE is rarely reachable (say when, or remove it), and the session log's skills count includes fetched skills (decide what the count means and make the words say it)." },
  { id: "W8j-stf-ownpauselog", severity: "words", place: "tail",
    text: "Every stop after the task, now also one pressed while the session prepares, logs 'Read a request message from <agent>.' for the session's own pause message. Plainer: 'Read your Stop after this task.' or no line, since the stop line follows." },
];
const isNc = (p) => /never cut\]/.test(String(p));
const sev = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}]`;
const line = (i) => `${sev(i)} ${i.id}: ${i.text} ${TAG} ${SRC}`;
const rowOf = (i, area) => ({ n: i.id, item: line(i), decision: "fix", area, evidence: EVID, note: `${i.never_cut ? "never cut " : ""}${TAG}` });
function recount(a) {
  const c = { ...(a.counts || {}) };
  c.items = a.items.length;
  for (const p of a.problems) { const m = /^\[([a-zA-Z]+)[,\]]/.exec(String(p)); if (m && !(m[1] in c)) c[m[1]] = 0; }
  for (const s of Object.keys(c)) if (!["items", "never_cut"].includes(s)) c[s] = a.problems.filter((p) => new RegExp(`^\\[${s}[,\\]]`).test(String(p))).length;
  c.never_cut = a.problems.filter(isNc).length;
  a.counts = c;
  const firstNon = a.problems.findIndex((p) => !isNc(p));
  if (firstNon >= 0 && a.problems.slice(firstNon).some(isNc)) throw new Error(`${a.key}: never-cut items are not one block at the front`);
}
const P1 = "/tmp/frbench/phaseE.json", P2 = "/tmp/frbench/wave8-plan.json";
const d = JSON.parse(fs.readFileSync(P1, "utf8"));
const byKey = (k) => d.areas.find((x) => x.key === k);
const rowsOf = (area) => d.triage.map((x, n) => [n, x]).filter(([, x]) => x.area === area);

// (0) take out this router's own earlier lines and rows
for (const k of ["live-early", "sk-carried-rest"]) {
  const a = byKey(k);
  const keep = a.items.map((id, j) => [id, a.problems[j]]).filter(([, p]) => !String(p).includes(TAG));
  a.items = keep.map(([id]) => id); a.problems = keep.map(([, p]) => p);
}
d.triage = d.triage.filter((x) => !(String(x.note || "").includes(TAG) && x.decision === "fix"));

// (1) done items leave sk-carried-rest
const r = byKey("sk-carried-rest");
const present = DONE.filter((id) => r.items.includes(id));
if (present.length) {
  d.triage = d.triage.filter((x) => !(x.area === DONE_AREA && present.includes(x.n)));
  for (const x of d.triage) if (x.area === "sk-carried-rest" && present.includes(x.n)) {
    x.area = DONE_AREA; x.decision = "done";
    x.note = `${x.note ? x.note + "; " : ""}fixed by the stop fix (09c903df, a6a1f155, b259884a, 99b3f05f; reviews pass) ${TAG}`;
  }
  const keep = r.items.map((id, j) => [id, r.problems[j]]).filter(([id]) => !present.includes(id));
  r.items = keep.map(([id]) => id); r.problems = keep.map(([, p]) => p);
}
const doneRows = d.triage.filter((x) => x.area === DONE_AREA).map((x) => x.n).sort();
if (JSON.stringify(doneRows) !== JSON.stringify([...DONE].sort())) throw new Error("done rows: " + doneRows.join(","));

// (2) live-early: never-cut notes after W8j-lce-readycount
const le = byKey("live-early");
let at = le.items.indexOf("W8j-lce-readycount"); if (at < 0) throw new Error("anchor W8j-lce-readycount");
let tr = d.triage.findIndex((x) => x.area === "live-early" && x.n === "W8j-lce-readycount"); if (tr < 0) throw new Error("no triage row W8j-lce-readycount");
for (const e of LIVE) {
  at += 1; tr += 1;
  le.items.splice(at, 0, e.id); le.problems.splice(at, 0, line(e));
  d.triage.splice(tr, 0, rowOf(e, "live-early"));
}
recount(le);
le.size = `One area, ${le.items.length} items, ${le.counts.never_cut} never cut, ${le.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached.`;

// (3) sk-carried-rest: one major after the last major, the rest at the tail
for (const e of REST) {
  if (r.items.includes(e.id)) throw new Error("already present without tag: " + e.id);
  if (e.place === "after-nc") {
    let k = -1; r.problems.forEach((p, j) => { if (isNc(p)) k = j; });
    const anchor = r.items[k];
    r.items.splice(k + 1, 0, e.id); r.problems.splice(k + 1, 0, line(e));
    const t = d.triage.findIndex((x) => x.area === "sk-carried-rest" && x.n === anchor); if (t < 0) throw new Error("no triage row " + anchor);
    d.triage.splice(t + 1, 0, rowOf(e, "sk-carried-rest"));
  } else if (e.place === "after-majors") {
    let k = -1; r.problems.forEach((p, j) => { if (/^\[major[,\]]/.test(String(p))) k = j; });
    const anchor = r.items[k];
    r.items.splice(k + 1, 0, e.id); r.problems.splice(k + 1, 0, line(e));
    const t = d.triage.findIndex((x) => x.area === "sk-carried-rest" && x.n === anchor); if (t < 0) throw new Error("no triage row " + anchor);
    d.triage.splice(t + 1, 0, rowOf(e, "sk-carried-rest"));
  } else {
    r.items.push(e.id); r.problems.push(line(e));
    let j = -1; d.triage.forEach((x, n) => { if (x.area === "sk-carried-rest") j = n; });
    d.triage.splice(j + 1, 0, rowOf(e, "sk-carried-rest"));
  }
}
recount(r);
r.size = `One area, ${r.items.length} items, ${r.counts.never_cut} never cut, ${r.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
const dec = `Session lead, 2026-12-06 22:15 UTC ${TAG}: the stop fix (09c903df, a6a1f155, b259884a, 99b3f05f; reviews stop/firstfail/split pass after one fix-up, review2 pass; merge wf_3dd11b00-c9d) fixed ${DONE.join(", ")}; their triage rows are in area "${DONE_AREA}". Its notes: ${LIVE.map((i) => i.id).join(", ")} (never cut) in live-early after W8j-lce-readycount; ${REST.map((i) => i.id).join(", ")} in sk-carried-rest (statusretry never cut at the end of the never-cut block, from the merge walk; doublestop after the majors; the rest at the tail). The test file apps/ui/test/real-daemon.test.ts no longer exists: apps/ui/test/real-daemon-harness.ts plus real-daemon-<topic>.test.ts; never re-create it.`;
for (const a of [le, r]) { a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG)); a.decisions.push(dec); }
fs.writeFileSync(P1, JSON.stringify(d, null, 1));

const w = JSON.parse(fs.readFileSync(P2, "utf8"));
for (const k of ["live-early", "sk-carried-rest"]) {
  const wa = w.areas.find((x) => x.key === k); const a = byKey(k);
  for (const f of ["problems", "items", "counts", "size", "decisions"]) wa[f] = JSON.parse(JSON.stringify(a[f]));
}
fs.writeFileSync(P2, JSON.stringify(w, null, 2));

for (const k of ["live-early", "sk-carried-rest"]) {
  const a = byKey(k); const rows = rowsOf(k);
  console.log(k, JSON.stringify(a.counts), "rows", rows.length, "order==", JSON.stringify(a.items) === JSON.stringify(rows.map(([, x]) => x.n)));
}
console.log("done rows", doneRows.length, "| triage total", d.triage.length);
