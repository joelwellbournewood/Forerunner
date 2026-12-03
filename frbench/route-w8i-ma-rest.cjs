// Routes what W8i's w8i-redo-minor-a (area 6) fix left (session lead, 2026-12-03 15:20 UTC): fix dc8d7dc4 not_done and
// new_problems, plus the two area 5 review items it started before (W8i-rw-groupedrepeat, -blockerlength). The quit item
// (W8i-cm-quitwait) needs the shell, the daemon and the UI: it becomes W8j's second area, w8j-quit-wait.
// Review notes are added by a second section once the review is in. Tag "(w8i-redo-minor-a rest)". Idempotent.
const fs = require("fs");
const TAG = "(w8i-redo-minor-a rest)";
const SRC = "Sources: runW8-W8i-fix-w8i-redo-minor-a.json (dc8d7dc4) not_done and new_problems.";
const QW = [
  { id: "W8i-ma-quitpush", severity: "major", never_cut: true, text: "Quit can cut a push (never cut: the person's own work; area 6 fix): the desktop shell ends the daemon 15 s after POST /shutdown whatever is in flight (apps/desktop/src-tauri supervisor.rs QUIT_TIMEOUT), a held git push included, and finish_quit (actions.rs) hides every window first. Show with a case what a push cut by Quit leaves: the work must stay kept on this computer, the next start must finish it, and no sentence (Last result, task row, Inbox, chat) may say it was pushed or opened. Fix whatever does not hold, with cargo and real-daemon cases." },
  { id: "W8i-cm-quitwait", severity: "major", never_cut: false, text: "Quit says what it waits for (area 3 review NB5, area 6 not_done): when Quit has to wait for a sync or a push, the daemon reports 'closing: finishing <what>' on /health or the event stream; the shell keeps one small window (or the tray) saying 'Finishing a push to GitHub; Forerunner quits when it is done.' and waits for it (a longer or open-ended wait while a push is held), with a way to quit now that says what that leaves; cargo tests and a real-daemon case." },
];
const MB = [
  { id: "W8i-ma-reviewusd", severity: "major", never_cut: true, text: "Money in USD in words the person reads (never cut, money; area 6 fix): the session review's correction says 'a cost of USD 0.00' and the review card's steps say 'Summary claims 2 task(s) done'. Say money in CHF with two decimals at the day's rate and plurals in words; a case for each, and a guard that no person-facing review sentence holds 'USD' or '(s)'." },
  { id: "W8i-rw-groupedrepeat", severity: "minor", never_cut: false, text: "(area 5 review; area 6 started before it was added) lastResultBesideNext only rewrites a sentence equal to Next word for word; with two or more waiting pull requests the Last result's grouped sentence still repeats Next, and a 60-character title ending on punctuation makes shortLine and shortLine(shortTitle(...)) differ. Compare by meaning (same tasks, same wait); cases." },
  { id: "W8i-rw-blockerlength", severity: "minor", never_cut: false, text: "(area 5 review; area 6 started before it was added) keptGoneBlockedSentence can reach about 230 characters (name one task and a count, as heldByOthersSentence does); while it shows the Start dialog drops the 'Make ready' hint for drafts (keep it); monthKeptAtSentence's Math.max(12, ...) fallback can pass 100 characters (cap it). Cases." },
  { id: "W8i-ma-askquote", severity: "minor", never_cut: false, text: "ASK_FORM in daemon/run-indicator.ts matches a quoted title with \"[^\"\\n]*\", so a title with double quotes garbles the ask-form rewrite (W8i-wnc-quoteregex's sibling): use the same whole-title match; a case." },
  { id: "W8i-ma-failurelink", severity: "minor", never_cut: false, text: "depth.ts failureReply: the provider_auth reply ('check it in Settings.') and the unavailable reply ('check Settings.') have no Settings link (W8h-ct8-nomodellink's sibling); link them the same way; a case." },
  { id: "W8i-ma-jobzone", severity: "minor", never_cut: false, text: "Scheduled jobs (scheduleModelWatch, its reminders, scheduleMemoryConsolidation in wiring/compose.ts) still use the time zone the daemon started with (W8g-feed2-zone's sibling): read the zone at each use; a case." },
  { id: "W8i-ma-holdthin", severity: "minor", never_cut: false, text: "After W8i-rw-holdrepeat, a Start whose only news is holds that earlier sessions already said gets 'Nothing ran.' or 'Nothing could run: no task is ready.' while Next says why: give the Last result a short 'X still waits for ...' form there; a case." },
  { id: "W8i-ma-reasonids", severity: "minor", never_cut: false, text: "Request ids are still stored in reasons by several card modules (stripped only when shown): store the reason without the id (the id has its own field) so no later reader can show it; a case per module." },
  { id: "W8i-ma-syncpage", severity: "minor", never_cut: false, text: "syncPrAnswers pages all answered decision cards at every sync (bounded and paged, but it grows with history): read only cards answered since the last sync (or not yet applied); a case with many old cards." },
];
const FINAL = { id: "W8i-ma-notes", run: "F-W8-1", never_cut: false, text: "w8i-redo-minor-a notes: (1) W8i-rw-gonenames: when only some of the Did line's tasks are gone, the gone sentence names those again on purpose (the names say which tasks it means). (2) W8i-rw-heldbyempty: for one task with no login kept and a number, the per-task line drops the number; only reachable for a merged pull request without an author. (3) fr jobs reports still prints each handover report's file path (kept on purpose for the CLI). " + TAG };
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
  a.decisions.push(`Session lead, 2026-12-03 15:20 UTC ${TAG}: added ${items.map((i) => i.id).join(", ")} from w8i-redo-minor-a. Items in this order: ${a.items.join(", ")}.`);
}
const QAREA = {
  key: "w8j-quit-wait", title: "Quit never cuts a push or a sync short without saying so, and never loses the person's work.",
  items: [], problems: [], decisions: [], u_entries: [], root_causes: ["The shell ends the daemon 15 s after asking it to stop and hides every window first, so a push or sync still running is cut and nothing says what Quit waits for."],
  fix_scope: "Wave 8 area w8j-quit-wait, sub-run W8j (wave 43), after w8j-chf-budgets: the person's own work through Quit (the shell, the daemon, the UI).",
  files: ["apps/desktop/src-tauri (supervisor.rs, actions.rs), packages/runtime (daemon shutdown, /health or events), apps/ui (the closing window or tray line), docs/maintainers (desktop, runtime), docs/user-guide.md"],
  acceptance: ["A push held when the person quits is never lost and never reported as done; Quit says what it waits for and waits for it, or says what quitting now leaves."],
  depends_on: ["W8i merged"], handoff_items: [], owner_questions: [], size: "One area, two items, one never cut.", sub_run: "W8j", wave: 43,
};
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  if (!d.areas.find((a) => a.key === QAREA.key)) d.areas.push(JSON.parse(JSON.stringify(QAREA)));
  const A = (k) => { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); return a; };
  add(A("w8j-quit-wait"), QW); add(A("w8i-redo-minor-b"), MB);
  if (Array.isArray(d.sub_runs)) { const s = d.sub_runs.find((x) => x.name === "W8j"); if (s && !s.keys.includes("w8j-quit-wait")) s.keys.push("w8j-quit-wait"); }
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...QW.map((i) => tri(i, "w8j-quit-wait")), ...MB.map((i) => tri(i, "w8i-redo-minor-b")));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
    d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8i_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  console.log(P, ["w8j-quit-wait", "w8i-redo-minor-b"].map((k) => `${k} ${JSON.stringify(A(k).counts)}`).join("; "), "W8j keys", JSON.stringify((d.sub_runs || []).find((x) => x.name === "W8j")?.keys));
}
const NCF = "/tmp/frbench/w8h-never-cut.json";
const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(TAG));
keep.push(...QW.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8j-quit-wait", note: TAG })), ...MB.filter((i) => i.never_cut).map((i) => ({ ...i, area: "w8i-redo-minor-b", note: TAG })));
fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2));
console.log("never-cut list", keep.length);
