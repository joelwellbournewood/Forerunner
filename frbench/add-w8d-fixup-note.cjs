// Adds the session lead's fixup note for w8-github-feed to the W8d workflow script's ARGS (line 13).
// Only ARGS.fixupNotes changes, so the cached fix stage still replays on resume.
const fs = require("fs");
const P = "/home/user/Forerunner/.claude/worktrees/_wf-scripts/forerunner-phase-e6-W8d.js";
const s = fs.readFileSync(P, "utf8").split("\n");
if (!s[12].startsWith("const ARGS = ")) throw new Error("line 13 is not ARGS");
const a = JSON.parse(s[12].replace(/^const ARGS = /, "").replace(/;\s*$/, ""));
a.fixupNotes = a.fixupNotes || {};
a.fixupNotes["w8-github-feed"] = [
  "Session lead note for this fixup (2026-11-29). The fix stage (report /tmp/frbench/runW8-W8d-fix-w8-github-feed.json, head 0540a09, both commits signed) ran out of time and context. It left these undone; the review below says which are blocking, but the never-cut ones are never deferred:",
  "(1) W8b-left-23 (never cut, money): the rule is ALREADY DECIDED by the session lead in /tmp/frbench/wave8-plan.json area w8-l4-leftovers, decisions (2026-11-24): a run counts in the period its cost falls in, and a paused run that no run continued yet counts as one try in progress ('1 waiting to go on'), never '0 / 1 (0%)'; one function holds it for GET /costs (daemon/views.ts taskRunFacts and costFacts). Build it with exact-text cases; no go-ahead is needed. Change the L4-money-301 cases only where the rule changes them, and list them in tests_changed_for_design.",
  "(2) W8c-left-25 (never cut): the composed same-second race through two homes, the older-comment case, and announcedAt across a restart. Add the smallest hold you need (a StatusBoard dep or a harness helper) to make the race deterministic.",
  "(3) The area's acceptance rules: a real-daemon.test.ts case for GET /projects/:id/github (and the fake daemon agreeing); the composed chat-guard case D-W8-39 (an Updates line quoting ada's comment makes a chat task change read back); a pnpm test:injection case for the new channel (Updates and On GitHub lines quoting GitHub text); W8-feed-4 UI cases (Overview, Talk and the Pull requests rows follow a feed frame without a reload); W8c-left-2's composed paused-work case and bench step 11 (remove its known mark); bench walks before and after with both homes' screenshots.",
  "Work order: (1), (2), the chat-guard and injection cases, the real-daemon case, then the rest. Commit (signed) after each item so a restart loses nothing. Run pnpm check with DOCS_CHECK_BASE=origin/claude/nifty-knuth-f9udt0 set in the environment, never with --base (that flag reaches only secrets:scan and crashes it). Anything you truly cannot reach goes in not_done with the reason and its file:line, so the session lead can route it to W8e.",
].join("\n");
s[12] = "const ARGS = " + JSON.stringify(a) + ";";
fs.writeFileSync(P, s.join("\n"));
console.log("fixupNotes set, length", a.fixupNotes["w8-github-feed"].length);
