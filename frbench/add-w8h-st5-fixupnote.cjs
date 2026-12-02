// Adds ARGS.fixupNotes['w8h-start-tests'] to the W8h script (session lead, 2026-12-02 16:00 UTC). Idempotent.
// Only that key's fixup prompt changes; the fixup has no saved result, so the resume cache is unaffected.
const fs = require("fs");
const S = "/home/user/Forerunner/.claude/worktrees/_wf-scripts/forerunner-phase-e6-W8h.js";
const lines = fs.readFileSync(S, "utf8").split("\n");
const l = lines[12]; const i = l.indexOf("{"), j = l.lastIndexOf("}");
const a = JSON.parse(l.slice(i, j + 1));
a.fixupNotes = a.fixupNotes || {};
a.fixupNotes["w8h-start-tests"] = [
  "SESSION LEAD NOTES (2026-12-02 16:00 UTC), read before the review's findings:",
  "(1) Decision (review NB1): the session lead CONFIRMS the ADR 0118 amendment: the monthly handover test's session keeps no continuation (the owner's money rule allows a session nobody pressed only for the person's own session going on). In docs/decisions/0118-who-starts-a-session.md change 'for the session lead to confirm' to 'confirmed by the session lead, 2026-12-02'. Do not restore personSchedule.",
  "(2) The blocking finding (never cut, a false sentence): every place the handover session's credential wait is read (session row summary, Overview Last session and the spoken summary, GET /sessions and /sessions/:id summary and handoff.outcome.credentialWait, the Inbox Update's Limits line, and the log line about the seed) must say what the app now does: the handover test stopped at the subscription's limit, nothing waits, and the test runs again next month. Assert the exact words in the handover case before and after a restart.",
  "(3) Also in the same handover session (review NB2, pre-existing, never cut: false sentences the person reads): its log says 'Took \"Write the changelog\", made ready while it ran (about CHF 0.10).' and its summary '\"Write the changelog\" is ready to continue.' although the person's task was ready before the test and the handover session never runs it. Make the handover session's log and summary name only what it did (the seed), and a case for it.",
  "(4) Test at the person's boundary (review NB7): the handover case turns the test on through store.project.update and calls rt.jobs.handover.run. Drive it through the person's boundary instead: the settings.set 'handover' command and the scheduler, or `fr jobs handover --force`. Keep the internal handle only where no boundary reaches (the readmit pair), and say why in the test.",
  "The review's other non-blocking items (NB3-NB6, the rate family and two word items) are routed to later areas by the session lead; leave them.",
].join("\n");
lines[12] = l.slice(0, i) + JSON.stringify(a) + l.slice(j + 1);
fs.writeFileSync(S, lines.join("\n"));
console.log("fixupNotes keys", Object.keys(a.fixupNotes), "note chars", a.fixupNotes["w8h-start-tests"].length);
