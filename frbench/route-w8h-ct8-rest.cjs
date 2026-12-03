// Routes what W8h's w8f-chat-tail (area 8) left (session lead, 2026-12-02 23:35 UTC): fix 3207f8f not_done and
// new_problems, review fix-needed non-blocking items (the blocking W8g-sm2-preview half is the fixup's).
// Tag "(w8f-chat-tail rest)". Idempotent.
const fs = require("fs");
const TAG = "(w8f-chat-tail rest)";
const SRC = "Sources: runW8-W8h-fix-w8f-chat-tail.json (3207f8f), runW8-W8h-review-w8f-chat-tail.json (fix-needed), runW8-W8h-fixup-w8f-chat-tail.json (3075763).";
const NC = [
  { id: "W8h-ct8-waitkept", severity: "major", never_cut: true, text: "Money and a false row (never cut; area 8's new problem, review NB2 and NB3): a ready task that waits for GitHub loses that wait when the person edits it or changes what it waits for: setDependencies and update replace the reason on a ready row (changeAuthor in packages/state/src/repos/task.ts:76-88 keeps the reason only for needs_human and failed). Its row then reads 'Ready' while GitHub has not answered, and the hands-off setting counts it as work (a session could start and pay for work that is kept and waits only for GitHub). Keep GITHUB_WAIT_REASON on a ready row through an edit (state layer, or the callers), with a restart case and a hands-off case (no session starts). Then the user guide's clause (docs/user-guide.md:2524-2525) that chat's question before a change reads 'It runs at your next Start once GitHub answers' becomes reachable: add the chat case with exact text at the person's boundary (the spec's W8g-sm2-preview case), or reword the clause if it still cannot be reached; and drop the internal tool name 'session_last' from that paragraph." },
  { id: "W8h-ct8-persontask", severity: "words", never_cut: true, text: "A false sentence (never cut; area 8 fixup's new problem): a dependency change on a task planned for the person that still waits says 'It runs after it is done, at your next Start.' (commands' dependenciesNextLine and afterDependenciesLine), but no session runs a person's task (a running session files its Inbox card, 'Waiting for you: \"Call the printer\"'). Say what happens for a person's task (it is yours to do once the other is done); exact-text cases at the person's boundary." },
  { id: "W8h-ct8-explainwaits", severity: "words", never_cut: true, text: "A possible false promise (never cut until shown not to happen; area 8 fixup's new problem, not reproduced): an Inbox option's explain (preparedContextOf and preparedExplain in packages/runtime/src/daemon/request-words.ts, and the Tasks route's readyClause) reads only facts about the project, never the task's own waits, so a Redo or Try again of a task whose dependency was reopened after it ran could say 'a session starts for it by itself' and start none. Write the case first (dependency reopened, hands-off on, Redo); if it shows the promise, make the explain read the task's own waits as previewWork now does; if not, keep the case." },
];
const RW = [
  { id: "W8h-ct8-nomodellink", severity: "words", never_cut: false, text: "A reply that says where to go but has no link (area 8's new problem and review NB8, W8e-left-76's sibling): U-047's NO_MODEL_CHAT_REPLY (packages/runtime/src/conversation/agent.ts, the 'without a model' reply) names the setup assistant without a link; give it ChatReply.link ({ label: 'Open Settings', to: '/settings#accounts' } or '/setup'); a UI case." },
  { id: "W8h-ct8-toolnames", severity: "words", never_cut: false, text: "Garbled words after a tool name is removed (area 8 review NB4): withoutToolNames only absorbs 'the' before a tool name and every replacement starts with 'the', so 'a recall_open lookup' becomes 'a the record' and 'my session_last call' becomes 'my the last session'; a task title equal to a tool name ('Fix the files_list output') is rewritten too. Absorb any article or possessive, and leave quoted task titles alone; unit cases." },
];
const RT = [
  { id: "W8h-ct8-tests", severity: "tests", never_cut: false, text: "Tests area 8 did not reach (W8e-left-53 and -54, above the cut line there): L4a-left-6 (L4-creds-6's composed test on the subscription: the plan-form footer and ask line on an answered chat, the ledger row kind 'subscription' with planUsageShare; packages/runtime/test/cred-world.ts); L4i-left-41 (L4-selftasks-109's restart composed twice on one home, -111's critic-notes body at the real daemon, a CostsTab render test for -114, -112 (a) quoting two sentences); L4i-left-46 (the suggestion card's Answered lines, L4h-left-4's Done line with waits_for_you and appliedChanges and L4h-left-5's recovery: a GET /inbox case, a UI case and a compose-twice case); L4i-left-55 (L4-chat-208's at least three lookups before the wrap-up on a 10,000-token context, L4-chat-202's eval file and words-only offer check, L4-chat-201's optional floor without the ask line); L4i-left-56 rest (the stepped history window's and Go ahead's restart cases with composeRuntime twice on one home, not w.restart()); and review NB5: a compose-twice case that reads chat.reply's link and change_card.conversation after a restart." },
];
const FD = [
  { id: "W8h-ct8-fakesplit", severity: "tests", never_cut: false, text: "Fake daemon drift (W8e-left-53 L4i-left-42, not reached in area 8): the fake's split Undo lacks the daemon's refusal for a wait changed since the split (daemon rule waitsChangedSinceSplit, packages/commands/src/commands/task.ts:2893; the fake refuses only 'is running now' and 'has run since' at apps/ui/test/fake-daemon.ts:9313-9314 and records no split parts' waits); and re-check the fake's 'there' words after a switch against the daemon's (no switchedHere exists in the fake at this base)." },
];
const MN = [
  { id: "W8h-ct8-minor", severity: "minor", never_cut: false, text: "Area 8 leftovers, code: (W8e-left-54 L4-chat-101) when the model still says a record is not there after the absence nudge, the app runs recall itself: in packages/runtime/src/conversation/agent.ts after the claim loop (nudgedKinds, ~:2356), when claimGuard.kind is 'absent', recall was offered and !lookedItUp(), call the recall tool with the person's words and replace the claim with the strong hits' titles and dates; (review NB6) questionsDetail's 'Answer: a1; a2; a3.' no longer pairs each answer with its question when cut: keep the pairs; (review NB7) joinedFromOf reads one level only: lessons of a project joined into B do not reach C after B is joined into C: follow the chain." },
];
const FINAL = { id: "W8h-ct8-live", run: "F-W8-2", never_cut: true, text: "w8f-chat-tail live checks (review NB9): two installs of one login asking 'what did my other computer do?'; no tool name over a turn of lookups with the real model; the read-back with 'Start a session by itself' on, including a draft that waits for another task (it must not promise a session). " + TAG };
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
  a.decisions.push(`Session lead, 2026-12-02 23:35 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8f-chat-tail's fix, review and fixup. Items in this order: ${a.items.join(", ")}.`);
}
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8i-words-nc"), NC);
  add(A("w8i-redo-words"), RW);
  add(A("w8i-redo-tests"), RT);
  add(A("w8i-fake-drift"), FD);
  add(A("w8i-carried-minor"), MN);
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...NC.map((i) => tri(i, "w8i-words-nc")), ...RW.map((i) => tri(i, "w8i-redo-words")), ...RT.map((i) => tri(i, "w8i-redo-tests")), ...FD.map((i) => tri(i, "w8i-fake-drift")), ...MN.map((i) => tri(i, "w8i-carried-minor")));
  }
  if (d.final_check_additions && Array.isArray(d.final_check_additions.w8f_leftovers)) {
    d.final_check_additions.w8f_leftovers = d.final_check_additions.w8f_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8f_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, ["w8i-words-nc","w8i-redo-words","w8i-redo-tests","w8i-fake-drift","w8i-carried-minor"].map((k) => `${k} ${JSON.stringify(A(k).counts)}`).join(" | "));
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8"));
const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...NC.map((i) => ({ ...i, area: "w8i-words-nc", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("w8h-never-cut", keep.length);
