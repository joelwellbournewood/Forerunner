// Adds the session lead's working notes to every area's ARGS.fixNotes in a wave 8 sub-run's workflow script (line 13).
// Usage: node add-w8f-fixnotes.cjs W8f
const fs = require("fs");
const name = process.argv[2];
const P = `/home/user/Forerunner/.claude/worktrees/_wf-scripts/forerunner-phase-e6-${name}.js`;
const s = fs.readFileSync(P, "utf8").split("\n");
if (!s[12].startsWith("const ARGS = ")) throw new Error("line 13 is not ARGS");
const a = JSON.parse(s[12].replace(/^const ARGS = /, "").replace(/;\s*$/, ""));
const NOTE = " Session lead's working notes (learned in W8d and W8e): do the never-cut items first, in the order the area lists them; commit (signed) after each item and run git branch -f as your prompt says, so a restart or a full context loses nothing; keep each item's failing-first proof in your report. Run pnpm check with DOCS_CHECK_BASE=origin/claude/nifty-knuth-f9udt0 set in the environment, never with --base. A test that sorts an expected array holding expect.stringMatching is flaky (W8e's b059e8b): compare sets or match each element. Anything you truly cannot reach goes in not_done with the reason and its file:line, so the session lead can route it.";
for (const k of a.keys) if (!String(a.fixNotes[k]).includes("Session lead's working notes")) a.fixNotes[k] += NOTE;
s[12] = "const ARGS = " + JSON.stringify(a) + ";";
fs.writeFileSync(P, s.join("\n"));
console.log("fixNotes updated for", a.keys.join(","));
