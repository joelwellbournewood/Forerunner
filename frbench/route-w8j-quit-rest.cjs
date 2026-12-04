// Routes what W8j's w8j-quit-wait (area 2) fix stage left (session lead, 2026-12-04 04:40 UTC): fix b1a14689,
// not_done (2) and new_problems (3). A REVIEW SECTION follows once the review is in. Tag "(w8j-quit-wait rest)".
// Idempotent: run it twice, the second run changes nothing.
const fs = require("fs");
const TAG = "(w8j-quit-wait rest)";
const SRC = "Source: runW8-W8j-fix-w8j-quit-wait.json (b1a14689) not_done and new_problems.";
const NC = [
  { id: "W8j-quit-interrupted", area: "w8j-carried-rest", severity: "major", never_cut: true, text: "A sentence the person reads that overstates what happened (never cut): after Quit waited for a push and the process ended cleanly, the next start's recovery still ends the session as 'Interrupted: Forerunner closed while this session ran.' (quit-walk-after.json, part 1 after restart; w8j-quit-wait not_done). The process exits right after the last push settles, before the session's own end is written. Fix: when Quit (POST /shutdown) stops a session, write its end as stopped by Quit ('Stopped when you quit.' or the words design section 5 gives) before the process exits, so the restart's Update, the Sessions row and the session's Last result say the person quit, and keep 'Interrupted' for a crash or a hard end; Quit now keeps its own true words (what it leaves). Failing-first cases: a session runtime case (clean Quit vs hard end) and a real-daemon case through the UI client reading the Update and the Sessions row." },
];
const MINOR = [
  { id: "W8j-quit-benchstop", area: "w8j-carried-rest", severity: "tests", text: "The bench's stopDaemon (scripts/bench/lib.mjs about line 529) ends the daemon's process group 10 s after POST /shutdown and ignores /health.closing, so a bench stopped while a push is held cuts the push (the work stays kept), unlike the desktop shell since w8j-quit-wait. Make stopDaemon wait while /health.closing.finishing is set (with an upper bound and a --hard to cut it, as restart-daemon.mjs --hard does), and say it in scripts/bench/README.md." },
];
const G = [
  { id: "W8j-quit-changelog", note: "UPDATE-LOG and CHANGELOG lines for w8j-quit-wait: see /tmp/frbench/runW8-W8j-fix-w8j-quit-wait.json notes_for_other_areas item 6 (three suggested UPDATE-LOG lines: Quit finishes a push or sync first with one small window and Quit now; a push Quit cuts short is kept and finished at the next Start, never paid twice; the restart's Update names work kept on this computer). " + TAG },
  { id: "W8j-quit-ownerwalk", note: "Owner's install walk (before release): the closing window was never seen in a real installed desktop build (no display here; the cargo tests check its HTML and the bench rendered the same page in Chromium). Add to the U-entry's 'Check in the app' steps: start a task that pushes to GitHub, press Quit while it pushes: one small window says 'Finishing a push to GitHub; Forerunner quits when it is done.' with Quit now; Forerunner quits by itself when the push is done; the next Start opens the pull request without running the task again. " + TAG },
];
const FINAL = { id: "W8j-quit-notes", run: "F-W8-1", never_cut: false, text: "w8j-quit-wait notes: packages/runtime/src/daemon/closing.ts (createFinishing, closingHealth, FINISHING_LINE, QUIT_NOW_LINE) is the one place for 'finishing' state; any new long GitHub write Quit should wait for goes through finishing.around('push'|'sync', ...). GET /health has closing only after POST /shutdown. The desktop shell's QUIT_TIMEOUT counts only once the daemon finishes nothing. F walks Quit during a real push once on the real-model run. " + TAG };
const line = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const ALL = [...NC, ...MINOR];
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const touched = [...new Set(ALL.map((i) => i.area))];
  for (const k of touched) {
    const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`);
    a.problems = a.problems.filter((p) => !String(p).includes(TAG)); a.items = a.items.filter((x) => !ALL.some((i) => i.id === x));
  }
  const isNc = (p) => /never cut\]/.test(String(p));
  for (const i of NC) {
    const a = d.areas.find((x) => x.key === i.area);
    let pi = 0; while (pi < a.problems.length && isNc(a.problems[pi])) pi++;
    a.problems.splice(pi, 0, line(i));
    const ncIds = a.items.filter((x) => x !== i.id && a.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`)));
    let ii = 0; while (ii < a.items.length && ncIds.includes(a.items[ii])) ii++;
    a.items.splice(ii, 0, i.id);
  }
  for (const i of MINOR) { const a = d.areas.find((x) => x.key === i.area); a.problems.push(line(i)); a.items.push(i.id); }
  for (const k of touched) {
    const a = d.areas.find((x) => x.key === k);
    a.counts = { items: a.items.length, never_cut: a.problems.filter(isNc).length };
    a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
    a.decisions.push(`Session lead, 2026-12-04 04:40 UTC ${TAG}: from w8j-quit-wait's fix report: ${ALL.filter((i) => i.area === k).map((i) => i.id).join(", ")}. The never-cut item comes right after the area's earlier never-cut items.`);
    if (k === "w8j-carried-rest") a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut.`;
  }
  if (Array.isArray(d.triage)) {
    d.triage = d.triage.filter((t) => !String(t.note || "").includes(TAG));
    d.triage.push(...ALL.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.area, evidence: SRC, note: `${TAG}${i.never_cut ? " never cut" : ""}` })));
  }
  if (d.final_check_additions) {
    if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
    d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => x.id !== FINAL.id);
    d.final_check_additions.w8j_leftovers.push(FINAL);
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 2));
  for (const k of touched) { const a = d.areas.find((x) => x.key === k); console.log(P.split("/").pop(), k, JSON.stringify(a.counts), a.items.slice(0, 9).join(",")); }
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

// ===== REVIEW SECTION (session lead, 2026-12-04 06:05 UTC): review:w8j-quit-wait was fix-needed (B1: the approvals sync
// and its take-out push); the fixup (fdfb938f, runW8-W8j-fixup-w8j-quit-wait.json) fixed B1 and left the review's
// non-blocking items and four held GitHub writes (not_done). Never cut: two money items (NB2, NB3) and the GitHub writes
// Quit still cuts after 8 s (NB1 and the fixup's not_done), which write to the person's work. Tag
// "(w8j-quit-wait review rest)". Idempotent; runs after the section above.
{
  const RTAG = "(w8j-quit-wait review rest)";
  const RSRC = "Sources: runW8-W8j-review-w8j-quit-wait.json (review of b1a14689, fix-needed) non_blocking; runW8-W8j-fixup-w8j-quit-wait.json (fdfb938f) not_done and new_problems.";
  const RNC = [
    { id: "W8j-rvquit-nocritic", area: "w8j-carried-rest", severity: "major", never_cut: true, text: "Money (never cut; review NB2): with no critic configured, the PR executor's keepResult keeps nothing, so a task Quit cut short is run again at the next Start (building on its work in progress) and paid for twice. Keep the run's result ahead of its push whether or not a critic is set (the held file as with a critic), so the next Start pushes it without a second specialist run; failing-first runtime case with no critic configured (count the specialist calls) and the user-guide Quit paragraph true for both set-ups." },
    { id: "W8j-rvquit-failedpush", area: "w8j-carried-rest", severity: "major", never_cut: true, text: "Money (never cut; review NB3): a push that fails for another reason (refused, no access, a conflict) after a stop or Quit reads as 'killed' and is kept, so the next Start pays for a critic review and then the push fails again. Keep only a push Quit or a stop actually cut (the process signal, not any failure); a push refused for another reason takes the existing refused-push path (its words and holds) with no second review; failing-first case for a refused push after a stop." },
    { id: "W8j-rvquit-heldwrites", area: "w8j-carried-rest", severity: "major", never_cut: true, text: "Writing to the person's work (never cut; review NB1 and the fixup's not_done): four GitHub writes are held by Quit for at most 8 s and then cut with no word: a Merge pressed in the app (pullRequests.idle) and the approvals sync's mergeApproved; repo.create (RepoProposals; a cut one is refused as existing when retried); the intake docs pull request (writeDocsAsPullRequest; not written again at the next start); and a Take this work out pressed on a Tasks row (not taken up again; the row offers the button again). For each one: either make it finish at the next start (then count it with finishing.around and its true Quit now words), or have Quit say what it leaves (the closing words and the restart's Update name it and what the person does next: 'Press Merge again', 'Take this work out again', the docs pull request offered again), and make a cut repo.create's retry find the repository it made instead of refusing. Failing-first cases per write (shutdown-route with the real call in flight) and the user guide's Quit paragraph true for all of them." },
  ];
  const RMINOR = [
    { id: "W8j-rvquit-closex", area: "w8j-carried-rest", severity: "major", text: "Closing the closing window with its X destroys it, and Quit keeps waiting with no window and no Quit now (review NB0): lib.rs on_window_event handles only MAIN, and capabilities/*.json grant only main and splash. Catch CloseRequested on the closing window and treat it as Quit now (with its words) or keep the window; a cargo test for the event handling; the owner's install walk checks it (W8j-quit-ownerwalk)." },
    { id: "W8j-rvquit-keepahead", area: "w8j-carried-rest", severity: "minor", text: "keepAhead runs twice, before the fetch and again before git push; a crash between the rebase and the second write could leave a stale hold that readHeld drops (review NB4). Write the hold once with what the push will send, or make readHeld keep a hold whose commit is still the branch's tip; a case that crashes between the two writes." },
    { id: "W8j-rvquit-eventtext", area: "w8j-carried-rest", severity: "minor", text: "With W8j-quit-interrupted (review NB8): the session.ended event text ('Interrupted: Forerunner closed: 1 done. CHF 0.03.') differs from the session's summary; make both one sentence from one helper and true for a clean Quit and a crash." },
    { id: "W8j-rvquit-mirrorcase", area: "w8j-carried-rest", severity: "tests", text: "The shutdown-route sync case drives rt.finishing.around directly (review NB9): add a boundary case with a real mirror run in flight (as the fixup did for the approvals sync), so a mirror sync is shown counted." },
    { id: "W8j-rvquit-winhook", area: "w8j-carried-rest", severity: "tests", text: "The git-hook loop the quit cases use to hold a push (a shell loop with sleep 0.1) has not run on Windows CI (review NB10). Check the cases run on windows-latest (not skipped) and pass there, or hold the push in a way that works on both (a node hook)." },
    { id: "W8j-rvquit-prword", area: "w8j-plain-words", severity: "words", text: "When the push finished while Quit waited and the pull request opened, the restart's Update says only that the task 'keeps its work on this computer; your next Start reviews it' (review NB5): true, but it leaves out that the pull request is already open. Say the open pull request (#N) when there is one, in one sentence (review NB6: the kept-work Update is about 180 characters in two sentences; design section 5 asks one short sentence)." },
    { id: "W8j-rvquit-staleupdate", area: "w8j-plain-words", severity: "words", text: "After a second Quit the Inbox keeps two kept-work Updates and the older one is stale (review NB7; pre-existing for Updates of this kind). The newer Update replaces the older one for the same task, or the older one reads as done." },
  ];
  const RFINAL = { id: "W8j-rvquit-notes", run: "F-W8-1", never_cut: false, text: "w8j-quit-wait review and fixup notes: Finishing.holding(work) holds work Quit lets finish with no word (at most HELD_AT_MOST_MS 8 s once nothing counted runs); finishing.around('push'|'sync') only where the Quit now sentence is true (finished at the next start). The fixup's bench capture right after Quit showed the page still 'connected' with the daemon gone (/tmp/frbench/fixup-w8j-quit-wait-keep/03-after-after-quit.txt): W8i-rv8-connectedpill covers it. " + RTAG };
  const rline = (i) => `[${i.severity}${i.never_cut ? ", never cut" : ""}] ${i.id}: ${i.text} ${RTAG} ${RSRC}`;
  const ALLR = [...RNC, ...RMINOR];
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    const touched = [...new Set(ALLR.map((i) => i.area))];
    for (const k of touched) { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(`${k} not in ${P}`); a.problems = a.problems.filter((p) => !String(p).includes(RTAG)); a.items = a.items.filter((x) => !ALLR.some((i) => i.id === x)); }
    const isNc = (p) => /never cut\]/.test(String(p));
    for (const i of RNC) {
      const a = d.areas.find((x) => x.key === i.area);
      let pi = 0; while (pi < a.problems.length && isNc(a.problems[pi])) pi++;
      a.problems.splice(pi, 0, rline(i));
      const ncIds = a.items.filter((x) => x !== i.id && a.problems.some((p) => isNc(p) && String(p).includes(`] ${x}:`)));
      let ii = 0; while (ii < a.items.length && ncIds.includes(a.items[ii])) ii++;
      a.items.splice(ii, 0, i.id);
    }
    for (const i of RMINOR) { const a = d.areas.find((x) => x.key === i.area); a.problems.push(rline(i)); a.items.push(i.id); }
    for (const k of touched) {
      const a = d.areas.find((x) => x.key === k);
      a.counts = { items: a.items.length, never_cut: a.problems.filter(isNc).length };
      a.decisions = (a.decisions || []).filter((x) => !String(x).includes(RTAG));
      a.decisions.push(`Session lead, 2026-12-04 06:05 UTC ${RTAG}: from the w8j-quit-wait review and fixup: ${ALLR.filter((i) => i.area === k).map((i) => i.id).join(", ")}.${k === "w8j-carried-rest" ? " Never-cut items first (money, then the person's work, then false sentences), then the rest in the listed order; this area is large: say which items were reached and leave the rest in not_done with a reason." : ""}`);
      if (k === "w8j-carried-rest") a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut. Never-cut items first; then as many as room allows in the listed order; say which were reached.`;
      if (k === "w8j-plain-words") a.size = `One area, ${a.items.length} items, none never cut (words). Last W8j area: as many as room allows, in the listed order; say which were reached.`;
    }
    { const a = d.areas.find((x) => x.key === "w8j-carried-rest"); a.decisions.push(`Session lead, 2026-12-04 06:05 UTC ${RTAG}: W8i-rv8-connectedpill was seen again by the w8j-quit-wait fixup (a page captured right after Quit still read 'connected' with the daemon gone: /tmp/frbench/fixup-w8j-quit-wait-keep/03-after-after-quit.txt).`); }
    if (Array.isArray(d.triage)) {
      d.triage = d.triage.filter((t) => !String(t.note || "").includes(RTAG));
      d.triage.push(...ALLR.map((i) => ({ n: i.id, item: `${i.id}: ${i.text}`, decision: "fix", area: i.area, evidence: RSRC, note: `${RTAG}${i.never_cut ? " never cut" : ""}` })));
    }
    if (d.final_check_additions) {
      if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
      d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => x.id !== RFINAL.id);
      d.final_check_additions.w8j_leftovers.push(RFINAL);
    }
    fs.writeFileSync(P, JSON.stringify(d, null, 2));
    for (const k of touched) { const a = d.areas.find((x) => x.key === k); console.log(P.split("/").pop(), k, JSON.stringify(a.counts), a.items.slice(0, 11).join(",")); }
  }
  const NCF = "/tmp/frbench/w8h-never-cut.json";
  const n = JSON.parse(fs.readFileSync(NCF, "utf8")); const arr = Array.isArray(n) ? n : n.items;
  const keep = arr.filter((x) => !String(JSON.stringify(x)).includes(RTAG)); keep.push(...RNC.map((i) => ({ ...i, note: RTAG })));
  fs.writeFileSync(NCF, JSON.stringify(Array.isArray(n) ? keep : { ...n, items: keep }, null, 2)); console.log("never-cut list", keep.length);
}

// ===== MERGE SECTION (session lead, 2026-12-04 06:45 UTC): merge-2 (6afcf07a, runW8-W8j-merge-2.json) pushed with every
// suite green; its problems_left are all routed already (W8j-quit-interrupted, W8j-rvquit-prword, W8j-quit-benchstop,
// W8j-quit-ownerwalk). One final-check note with what the merged walk saw. Tag "(w8j-quit-wait merge rest)". Idempotent.
{
  const MTAG = "(w8j-quit-wait merge rest)";
  const MFINAL = { id: "W8j-merge2-notes", run: "F-W8-1", never_cut: false, text: "Merge-2 walk (6afcf07a, bench merge-w43b; runW8-W8j-merge-2.json): Quit waited for a held push (finishing 'push' on /shutdown and /health, still there at 18 s, gone 500 ms after release, PR opened) and for the approvals sync's take-out push (finishing 'sync', one take-out PR); Quit now left the README task kept and the next Start opened its PR with no specialist call. Seen again, already routed: a clean Quit still ends the session 'Interrupted: Forerunner closed while this session ran.' (W8j-quit-interrupted); a PR that opened while Quit waited reads 'keeps its work on this computer' and is not under 'Waiting for you to merge' until the next Start's critic accepts it (W8j-rvquit-prword; the critic had not run before the push, so the next Start's review is its first, not a second payment); bench stop/restart ignore /health.closing (W8j-quit-benchstop); the installed closing window (W8j-quit-ownerwalk). F re-walks Quit once in the installed app. " + MTAG };
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    if (d.final_check_additions) {
      if (!Array.isArray(d.final_check_additions.w8j_leftovers)) d.final_check_additions.w8j_leftovers = [];
      d.final_check_additions.w8j_leftovers = d.final_check_additions.w8j_leftovers.filter((x) => x.id !== MFINAL.id);
      d.final_check_additions.w8j_leftovers.push(MFINAL);
      fs.writeFileSync(P, JSON.stringify(d, null, 2));
      console.log(P.split("/").pop(), "w8j_leftovers", d.final_check_additions.w8j_leftovers.length);
    }
  }
}
