// Routes what W8i's w8i-tests-carried (area 2) fix left (session lead, 2026-12-03 05:25 UTC): fix d8105e5 not_done and
// new_problems. Tag "(w8i-tests-carried rest)". Idempotent. Review items: re-run with additions.
const fs = require("fs");
const TAG = "(w8i-tests-carried rest)";
const SRC = "Sources: runW8-W8i-fix-w8i-tests-carried.json (d8105e5), runW8-W8i-review-w8i-tests-carried.json (pass).";
const CM = [
  { id: "W8i-tc-estlag", severity: "major", never_cut: true, text: "Money figures that can lag (never cut; area 2's new problem): the live estimates model is refreshed before the Start dialog, the plan card, every start check and the session start (compose.ts), but other readers of rt.estimates are not: the accuracy view, GET /costs/estimates, and chat or recall figures if any. After a Redo they can show figures the Start dialog no longer shows. Refresh at each reader (or once at the source when a task's estimate inputs change); a case per reader after a Redo." },
];
const RW = [
  { id: "W8i-tc-failedresult", severity: "words", never_cut: false, text: "A failed session that does not say it failed (area 2's new problem; design section 5 rule 8): a session that ends on an error before its first task reads only '\\\"X\\\" is ready to continue.' in its Last result, though its status is failed and the log says 'session failed'. Say in plain words that the session stopped on an error and what to do (Try again or Start), keeping the ready line; exact-text case at the real daemon." },
  { id: "W8i-tc-cutword", severity: "words", never_cut: false, text: "A cut inside a word (area 2 review NB4): cutAtSentence (packages/runtime/src/session/cut-words.ts) treats the end of its slice as a sentence boundary ((?=\\s|$)), so a cut just after a dot in a file name ends inside the word with no ellipsis ('...names notes/readme.' from 'notes/readme.txt'); an item cut at a whole sentence gives no sign that it continued. Treat a dot followed by a letter as no boundary, and mark a cut item; unit cases." },
  { id: "W8i-tc-heldreason", severity: "words", never_cut: false, text: "A held call read as a failure (area 2's new problem): the calibration job's reason for a critic call the credential router held reads '(error)', so the person's notice says the check failed with no word that it waits for the credential's reset. Say the hold ('waited for your subscription's reset; it runs again next month' or the router's own words); a case with a held critic call." },
];
const MB = [
  { id: "W8i-tc-replycut", severity: "minor", never_cut: false, text: "W8e-left-66 (c), not done in area 2: the budget card does not name a reply that was cut off. Carry the executor's reply_cut mark on the run's handoff (executor.ts) through budget-card.ts cardHandoff and request-words.ts pausedWorkLists, add a max_tokens mode to testenv/src/provider/messages-api.ts, and a real-daemon GET /requests exact-text case." },
  { id: "W8i-tc-tidy", severity: "minor", never_cut: false, text: "Area 2 review minor items: (NB5) in packages/runtime/src/daemon/request-words.ts the JSDoc 'A list's items as the card shows them...' now sits above LEFT_ITEM_SHOWN's own JSDoc, so shownItems lost its doc comment: move it back; (NB6) apps/ui/test/mobile-remote.test.tsx's 375 px case sets window.innerWidth and never restores it: restore it; (NB7) every start check now refreshes the estimates (two store queries), so GET /inbox with an open plan card refreshes twice per poll and GET /kill once per stopped project: refresh once per request." },
  { id: "W8i-tc-uiguard", severity: "minor", never_cut: false, text: "A guard for the UI's bundle (area 2's new problem, hit twice): the UI's jsdom bundle breaks with 'Cannot bundle built-in module node:sqlite' whenever a runtime module it imports (estimates/model.ts, request-words.ts) gains a value import from @forerunner/state's index or a module that pulls it in. Add a lint or test that fails when a runtime module the UI imports reaches node:sqlite." },
];
const RT = [
  { id: "W8i-tc-takeouttests", severity: "tests", never_cut: true, text: "Missing tests of lines that write to the person's work (never cut; W8e-left-70's rest, L4i-left-13, not done in area 2): four real-daemon cases, each composed twice on one home: Take this work out through the Inbox for a merged-through task; L4-github-122's case; the Redo-after-join count; a watcher case for a cancelled task's pull request merged on GitHub. They need FakeGitHost repository worlds with merges through another pull request and a join." },
  { id: "W8i-tc-refreshcase", severity: "tests", never_cut: true, text: "A missing failing-first case for a money figure (never cut; area 2 review NB1): compose.ts's refreshEstimates in startCheckNow and before runner.start has no case of its own (the BA-7 cases pass with compose.ts at base because server.ts already refreshes before GET start-check and the plan card). Add a case where a Redo is followed by POST /sessions (and one by chat's start, and the phone's start check) without the Start dialog opened first, and show the start's figure is the fresh one. Also (area 3's not_done for W8i-tc-estlag): per-reader cases after a Redo for the ask card, startKeptWhen and chat's start warning (the refresh is in each, covered so far only by the GET /costs/estimates case)." },
  { id: "W8i-tc-watchheld", severity: "tests", never_cut: false, text: "W8h-st5-heldjob's other half (not done in area 2): a held call in models/watch.ts runOnce leaves the period not done with one log line; a case." },
];
const FINAL = { id: "W8i-tc-notes", run: "F-W8-1", never_cut: false, text: "w8i-tests-carried notes and live checks (review NB9): BA-7 with the real model (Redo a done task, read another project's Start dialog, quit and start again, read it again: the two reads equal); W8e-left-71 on real GitHub with an organization you are not a member of; W8h-wf6-mobile375 with a paired phone and a state service at FORERUNNER_CHF_PER_USD=1.25. Also: (1) W8h-st5-benchlimit (a Claude Code stand-in on the bench that does work and reports the subscription limit) was not built: walk the subscription limit with the real Claude Code instead; (2) W8e-left-66 (a)'s 'green ten times in a row and on Windows CI' for the four settled test files is shown by CI on the merge, not run ten times here. Session lead decision: NOTHING_RAN stays as the last-resort result line (W8d-left-20's never empty); the guide no longer promises it. " + TAG };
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
  a.decisions.push(`Session lead, 2026-12-03 05:25 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8i-tests-carried. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8i-carried-minor"), CM);
  add(A("w8i-redo-words"), RW);
  add(A("w8i-redo-minor-b"), MB);
  add(A("w8i-redo-tests"), RT);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...CM.map((i) => tri(i, "w8i-carried-minor")), ...RW.map((i) => tri(i, "w8i-redo-words")), ...MB.map((i) => tri(i, "w8i-redo-minor-b")), ...RT.map((i) => tri(i, "w8i-redo-tests")));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
    d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8i_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, ["w8i-carried-minor","w8i-redo-words","w8i-redo-minor-b","w8i-redo-tests"].map((k) => k + " " + JSON.stringify(A(k).counts)).join(" | "));
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...CM.map((i) => ({ ...i, area: "w8i-carried-minor", note: TAG })), ...RT.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8i-redo-tests", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("never-cut list", keep.length);
