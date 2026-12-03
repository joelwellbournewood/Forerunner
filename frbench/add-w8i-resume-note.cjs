// Prepends a RESUME note to ARGS.fixNotes['w8i-words-nc'] in the W8i script (session lead, 2026-12-03 01:10 UTC,
// after container restart 4). Idempotent. Only that key's fix prompt changes; it has no saved result.
const fs = require("fs");
const S = "/home/user/Forerunner/.claude/worktrees/_wf-scripts/forerunner-phase-e6-W8i.js";
const lines = fs.readFileSync(S, "utf8").split("\n");
const n = lines.findIndex((l) => l.startsWith("const ARGS = "));
const l = lines[n]; const i = l.indexOf("{"), j = l.lastIndexOf("}");
const a = JSON.parse(l.slice(i, j + 1));
const TAG = "RESUME (session lead, 2026-12-03 01:10 UTC)";
const note = `${TAG}: the container restarted at about 01:00 UTC while the first fixer of this area was working. Its nine signed, committed fixes are on fix/w8i-words-nc at f664fe10 (on f8e8bb60): W8g-jt2-guide-only, W8h-st2-grouped, W8h-wf6-capmigrate, W8h-wr7-ghwaitline, W8h-ct8-waitkept, W8h-ct8-persontask, W8h-ct8-explainwaits, W8e-left-65, W8h-wr7-leftboth. This overrides setup step 1 for this area: fix/w8i-words-nc is NOT stale. In your worktree run 'git checkout -B fix/w8i-words-nc f664fe10' (it already contains f8e8bb60) and build on it; never 'git branch -f fix/w8i-words-nc HEAD' to an older commit (a backup is on origin as claude/nifty-knuth-f9udt0-backup/w8i-fix-w8i-words-nc). Its uncommitted work on W8e-left-73 (a session that spent nothing names no amount: SpendBar nothingSpent, SessionPage, session-list spentWords, recall, apps/ui/test/words-nc-w8i.test.tsx) is saved, NOT validated, as one signed commit 2b158d7b on branch wip/w8i-words-nc-restart: read it, take what is right (cherry-pick or redo), failing test first as always. Still to do: W8e-left-67, W8e-left-72, W8e-left-73, then validation and the bench walk. Before you report, check every committed fix above still holds after your changes (the full suites) and list all twelve items in your report with the earlier commits named.`;
const old = a.fixNotes["w8i-words-nc"] || "";
a.fixNotes["w8i-words-nc"] = old.startsWith(TAG) ? old : note + "\n\n" + old;
lines[n] = l.slice(0, i) + JSON.stringify(a) + l.slice(j + 1);
fs.writeFileSync(S, lines.join("\n"));
console.log("fixNotes w8i-words-nc chars", a.fixNotes["w8i-words-nc"].length);
