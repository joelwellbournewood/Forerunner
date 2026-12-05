// Routes what SK's first area sk-carried-nc left (session lead, 2026-12-05 01:30 UTC): fix e58de070 (16 commits; all 12 never-cut
// items, the major approvals web item), review PASS with no blocking finding (no fixup). skills-run's fix has already started, so
// everything goes to the front (never cut) or the tail of sk-carried-rest, the last SK area, in phaseE.json (areas + triage) and
// wave8-plan.json (areas). place-sk-areas.cjs is NOT re-run (fix agents have read the areas). Tag "(sk-carried-nc rest)". Idempotent.
const fs = require("fs");
const TAG = "(sk-carried-nc rest)";
const SRC = "Source: /tmp/frbench/runW8-SK-fix-sk-carried-nc.json (e58de070) and runW8-SK-review-sk-carried-nc.json (pass).";
const AREA = "sk-carried-rest";
const NC = [
  { id: "W8j-sknc-askcardchf", severity: "minor", text: "Money (never cut; fix new problem 0): the ask card's own startCheck still passes no CHF. W8j-rvpw-floorpaths moved only the readers it named to startCheckNow with the CHF set (CommandPorts.startBlocked opts.budgetChfMicro, StartGateDeps.startCheck). Make the ask card read its figures from the CHF set like every other Start reader; a real-daemon case at 1.25 and 0.70 that reads the ask card's figure and the Start dialog's figure and finds them equal." },
  { id: "W8j-sknc-modelcallcap", severity: "minor", text: "Money (never cut; fix new problem 1, review NB5): the month cap check at model-call time still compares USD totals, not the CHF set less the CHF booked. Start readers are CHF-first now (StartGate.monthLeftMoney), so after a rate change the start check and the call-time check can disagree at the edge: a Start allowed, then the first call refused, or a call allowed past the CHF set. Use the one month-left figure (StartGate.monthLeftMoney: CHF set less CHF booked) at call time; a case that sets the cap, books spend at 1.25, restarts at 0.70 and checks that the call-time refusal and the Start dialog agree to the centime (ADR 0008 point 2)." },
  { id: "W8j-sknc-usd50row", severity: "minor", text: "Money and the person's own setting (never cut; review NB4): isEarlierDefault treats any subscription row holding exactly USD 50 with no CHF as the earlier default and replaces it with CHF 40.00 at the next start, so a USD 50 the person typed on the row is lost. Tell the earlier default apart by a mark written with it (as W8i-wnc-capsibling did for the monthly cap), never by its value; a case where a typed USD 50 survives a restart and the unmarked old default still becomes CHF 40.00." },
  { id: "W8j-sknc-sessionpagerun", severity: "minor", text: "A false sentence (never cut; fix new problem 5, sibling of W8j-rvpw-crashrunning): the session page while the background service does not answer is not covered by run-known (lib/run-known.ts runKnownOf/useRunKnown); only the header, Home, Overview, Tasks, drawer and Sessions tab are. Make the session page say what it knows (last known, not running) the same way; a UI case with the service cut that reads the session page." },
  { id: "W8j-sknc-guidehome", severity: "words", text: "A false sentence in the user guide (never cut; review NB1): docs/user-guide.md says during an outage 'its button reads Open the session', which is true only on the project page; the Home card has no status line and no button then. Make the guide say what each screen shows, or give the Home card the same line and button; a docs check or UI case." },
  { id: "W8j-sknc-macosuentry", severity: "docs", text: "A false step the owner reads (never cut; review NB6): the U-entry for W8j-rvcr-macosstep still tells the owner to check a 'desktop-macos-latest' step in 'Check in the app'; no workflow makes it. The guard test keeps only the repo pages right. Correct the U-entry text in docs/requirements.md (and docs/status where quoted) to name only the installer artifacts the Desktop app workflow makes; extend the guard test to the U-entries." },
  { id: "W8j-sknc-oversizerate", severity: "minor", text: "Money figure (never cut, check first; fix new problem 6): packages/runtime daemon oversize-view.ts prices with today's rate, not the booked CHF. First read what it shows: if it is a spent figure, read the stored chf_micro (views.ts bookedMoney) as every other spent figure now does; if it is an estimate, today's rate is right under ADR 0008 point 2, so say so in the area report and in docs/maintainers and close it." },
];
const MAJOR = [
  { id: "W8j-sknc-approvalsplan", severity: "major", text: "The approvals web page shows no planTasks, links or Continue, and the user guide has no section on it (fix new problem 9, review NB8). A plan card there cannot be judged as on the desktop or the phone. Show the plan's tasks, figures, total and decision as the phone now does (W8j-pm5-phoneplan), the links, and Continue for a crash Update (or say plainly that Continue is on the computer); add a user guide section on the approvals web page; approvals-web cases per card kind." },
  { id: "W8j-sknc-phonecontinue", severity: "major", text: "The phone's Continue on a crash Update starts a new session of the project with the budget left; the remote plan cannot name `continues`, so it is not a true continuation (fix new problem 2): the new session does not know what the crashed one kept, and the line says 'what is left of that session's budget'. Let the remote plan carry `continues` (state-api views.ts, the Remote screen's location.state.continueStart) so the desktop's start is the same Continue as the desktop's own; a case through the real state-api and a real-daemon case." },
];
const CARRIED_IDS = ["W8j-rvcr-readyopenpr", "W8j-chf-fakeoldstore", "W8j-rvquit-keepahead", "W8j-rvquit-eventtext", "W8j-rvquit-mirrorcase", "W8j-rvquit-winhook"];
const NEWMINOR = [
  { id: "W8j-sknc-tasksouterr", severity: "minor", text: "After a hard end (and while the service does not answer) a Tasks tab opened then shows no rows; after the hard end nothing says the rows could not be read (fix new problem 10, review NB2; /tmp/frbench/fix-sk-carried-nc-shots/after/04-after-tasks-after-the-hard-end.png). Say that the tasks could not be read and offer Retry, or keep the last rows marked as last known; a UI case." },
  { id: "W8j-sknc-lastknowntense", severity: "words", text: "Under 'Not known now', the run bar's and Overview's 'Last known' line keeps 'the coder works on ...' in the present tense (fix new problem 11, review NB0; by design in W8j-fxcr-stalerun). Say 'was working on' so nothing reads as running; one sentence, a UI case." },
  { id: "W8j-sknc-foryes", severity: "words", text: "PHONE_CONTINUE_LINE reads 'Shows a start on your computer with what is left of that session's budget, for your yes.' ('for your yes' is awkward; review NB3). Use the desktop's plainer words." },
  { id: "W8j-sknc-docssiblings", severity: "minor", text: "docslag siblings (fix new problem 4): other places that open or update the docs pull request outside the session's docs step and guide refreshes (for example a status write from elsewhere) may still leave the Done count lagging until the next listing. Check each place that opens or updates the docs pull request calls recountDocs (compose) / docsSettled; a case for any that does not." },
  { id: "W8j-sknc-summaryrate", severity: "minor", text: "Stored session summary text written with an amount is never rewritten after a rate change (fix new problem 7). Check the amount stored is the booked CHF (then it stays true and nothing is needed: say so in docs/maintainers) or rebuild the sentence from the stored chf_micro when shown." },
  { id: "W8j-sknc-phoneplanold", severity: "minor", text: "Phone plan cards: figures are those at filing (acceptable for estimates under ADR 0008, review NB9); older cards have no plan_figures; the phone shows no runsOn, note or oversized line (fix new problem 8). Older cards say plainly that figures are on the computer; add runsOn, note and the oversized line as the desktop shows them; a state-api case." },
  { id: "W8j-sknc-fakeaction", severity: "tests", text: "The fake state service's Update views lack `action`, so the fake shows no Continue on the phone (fix new problem 3). Add it so UI cases see what the real state-api serves; a drift case." },
  { id: "W8j-sknc-warningwrites", severity: "minor", text: "startWarning now goes through startCheckNow, which also runs forgetGoneKeptWork, so a warning read can write (review NB7). Keep reads read-only (split the side effect out, or call it only where a start is decided); a case that reads a warning twice and finds the store unchanged." },
];
const MERGE_NOTE = "cargo clippy and cargo test were not run for either shell in sk-carried-nc (review NB10); the mobile shell change is one string (cargo fmt --check passed). The per-area merge runs cargo fmt --check, cargo clippy --all-targets -- -D warnings and cargo test in apps/desktop/src-tauri, and the same in the mobile shell if it has a Cargo.toml.";
const line = (i) => `[${i.severity}${i.never_cut === false ? "" : NC.includes(i) ? ", never cut" : ""}] ${i.id}: ${i.text} ${TAG} ${SRC}`;
const isNc = (p) => /never cut\]/.test(String(p));
const triageOf = (i, nc) => ({ n: i.id, item: line(i), decision: "fix", area: AREA, evidence: "/tmp/frbench/runW8-SK-fix-sk-carried-nc.json; /tmp/frbench/runW8-SK-review-sk-carried-nc.json", note: `${nc ? "never cut " : ""}${TAG}` });
const ALLNEW = [...NC, ...MAJOR, ...NEWMINOR];
const P1 = "/tmp/frbench/phaseE.json", P2 = "/tmp/frbench/wave8-plan.json";
const d = JSON.parse(fs.readFileSync(P1, "utf8"));
// carried lines from sk-carried-nc's triage
const ncTri = d.triage.filter((x) => x.area === "sk-carried-nc" || x.area === AREA);
const carried = CARRIED_IDS.map((id) => { const t = ncTri.find((x) => x.n === id); if (!t) throw new Error(`${id} not in sk-carried-nc or ${AREA} triage`); return { ...t, item: String(t.item).split(" Not started in sk-carried-nc")[0] }; });
const carriedLine = (t) => `${String(t.item).replace(/\s+$/, "")} Not started in sk-carried-nc (room ran out after the never-cut items, the major item and validation). ${TAG} ${SRC}`;
for (const t of carried) if (isNc(t.item)) throw new Error(`${t.n} is never cut`);
function placeArea(a) {
  const ids = [...ALLNEW.map((i) => i.id), ...CARRIED_IDS];
  a.problems = a.problems.filter((p) => !String(p).includes(TAG));
  a.items = a.items.filter((x) => !ids.includes(x));
  a.decisions = (a.decisions || []).filter((x) => !String(x).includes(TAG));
  // never cut first (in the order listed), then the two major items, then the old list, then carried, then new minor
  a.problems = [...NC.map(line), ...MAJOR.map(line), ...a.problems, ...carried.map(carriedLine), ...NEWMINOR.map(line)];
  a.items = [...NC.map((i) => i.id), ...MAJOR.map((i) => i.id), ...a.items, ...CARRIED_IDS, ...NEWMINOR.map((i) => i.id)];
  a.counts = { items: a.items.length, never_cut: a.problems.filter(isNc).length, major: a.problems.filter((p) => /^\[major/.test(String(p))).length };
  a.size = `One area, ${a.items.length} items, ${a.counts.never_cut} never cut, ${a.counts.major} major. Never-cut items first (money first), then the major items, then as many as room allows in the listed order; say which were reached. Last SK area.`;
  a.decisions.push(`Session lead, 2026-12-05 01:30 UTC ${TAG}: sk-carried-nc's fix (e58de070) passed review with no blocking finding. skills-run had already started, so its leftovers come here: never cut first: ${NC.map((i) => i.id).join(", ")}; major: ${MAJOR.map((i) => i.id).join(", ")}; then the ${CARRIED_IDS.length} items it did not start (${CARRIED_IDS.join(", ")}) after this area's own list, and the new minor items (${NEWMINOR.map((i) => i.id).join(", ")}). W8j-chf-keycapscreen was answered with no code (no screen writes a key's monthly cap; billing.md says so) and is closed.`);
}
placeArea(d.areas.find((x) => x.key === AREA));
// triage: drop old tagged rows, move carried rows' area, insert never cut + major before the area's first row, append the rest
d.triage = d.triage.filter((x) => !(String(x.note || "").includes(TAG) && ALLNEW.some((i) => i.id === x.n)));
for (const t of d.triage) if (CARRIED_IDS.includes(t.n) && (t.area === "sk-carried-nc" || t.area === AREA)) { t.area = AREA; t.note = `${String(t.note || "").replace(` ${TAG}`, "")} ${TAG}`.trim(); t.item = carriedLine({ item: String(t.item).split(" Not started in sk-carried-nc")[0] }); }
const firstRest = d.triage.findIndex((x) => x.area === AREA && !CARRIED_IDS.includes(x.n));
d.triage.splice(firstRest < 0 ? d.triage.length : firstRest, 0, ...NC.map((i) => triageOf(i, true)), ...MAJOR.map((i) => triageOf(i, false)));
// carried rows: move to the end of the area's rows, then the new minor rows
const carriedRows = d.triage.filter((x) => CARRIED_IDS.includes(x.n) && x.area === AREA);
d.triage = d.triage.filter((x) => !(CARRIED_IDS.includes(x.n) && x.area === AREA));
let lastRest = -1; d.triage.forEach((x, k) => { if (x.area === AREA) lastRest = k; });
d.triage.splice(lastRest + 1, 0, ...carriedRows, ...NEWMINOR.map((i) => triageOf(i, false)));
// keycapscreen closed
for (const t of d.triage) if (t.n === "W8j-chf-keycapscreen" && t.area === "sk-carried-nc") { t.decision = "closed"; t.note = `${String(t.note || "").replace(` answered with no code in sk-carried-nc ${TAG}`, "")} answered with no code in sk-carried-nc ${TAG}`.trim(); }
// sk-carried-nc's own record
const an = d.areas.find((x) => x.key === "sk-carried-nc");
an.decisions = (an.decisions || []).filter((x) => !String(x).includes(TAG));
an.decisions.push(`Session lead, 2026-12-05 01:30 UTC ${TAG}: fix e58de070 (16 commits) fixed all 12 never-cut items and the major W8j-fxpw-approvalsraw (+ approvalscount); review PASS, no blocking finding, so no fixup. Not started: ${CARRIED_IDS.join(", ")} (moved to ${AREA}). W8j-chf-keycapscreen answered with no code. New problems and review notes became ${ALLNEW.map((i) => i.id).join(", ")} in ${AREA}. Merge note: ${MERGE_NOTE}`);
fs.writeFileSync(P1, JSON.stringify(d, null, 1));
// wave8-plan.json mirror
const w = JSON.parse(fs.readFileSync(P2, "utf8"));
const wa = w.areas.find((x) => x.key === AREA); const pa = d.areas.find((x) => x.key === AREA);
for (const k of ["problems", "items", "counts", "size", "decisions"]) wa[k] = JSON.parse(JSON.stringify(pa[k]));
const wn = w.areas.find((x) => x.key === "sk-carried-nc"); wn.decisions = JSON.parse(JSON.stringify(an.decisions));
fs.writeFileSync(P2, JSON.stringify(w, null, 2));
const rows = d.triage.filter((x) => x.area === AREA);
console.log(AREA, JSON.stringify(pa.counts), "triage rows", rows.length, "first:", rows.slice(0, 9).map((x) => x.n).join(","), "last:", rows.slice(-3).map((x) => x.n).join(","));
