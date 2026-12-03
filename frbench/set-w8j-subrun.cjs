// Session lead, 2026-12-03 22:55 UTC (W8j launch): the W8j sub-run note was written when W8j had one area; it now has five.
// Order: never-cut weight first (chf-budgets 10, quit-wait 1 but the person's own work, start-truth 3, carried-rest 3, plain-words 0),
// so the area with no never-cut item is last. Idempotent: sets keys and note outright. Copies both into phaseE.json if it has sub_runs.
const fs = require("fs");
const KEYS = ["w8j-chf-budgets", "w8j-quit-wait", "w8j-start-truth", "w8j-carried-rest", "w8j-plain-words"];
const NOTE = "W8j (session lead, 2026-12-03 22:55 UTC (W8j launch)): five areas after W8i's merge (e40e2edb). Sequential, each from the branch of the one before; the session lead merges each area as soon as its review (and fixup) is done, and the end merge takes the last. Order by never-cut weight: w8j-chf-budgets (ADR 0008's CHF anchoring for every budget the person sets: project, task, credential caps, wrap-up; a migration with the next free number and one helper for the USD at the day's rate), w8j-quit-wait (Quit never cuts a push, and says what it waits for), w8j-start-truth (Start says only what is true), w8j-carried-rest (what W8i left: never-cut items first), w8j-plain-words (no ids, raw codes or USD in what the person reads). Never-cut items first in every area. Same rules as W8i. Fix agents: pnpm check finds its docs base itself since W8i-fd-docscheck; DOCS_CHECK_BASE=origin/claude/nifty-knuth-f9udt0 is still fine. The Desktop app workflow now runs the UI and approvals-web unit tests in their own ui-unit job (W8i-win-jobtime).";
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  if (!Array.isArray(d.sub_runs)) { console.log(P, "no sub_runs"); continue; }
  const s = d.sub_runs.find((x) => x.name === "W8j"); if (!s) throw new Error("no W8j in " + P);
  for (const k of KEYS) if (!d.areas.find((a) => a.key === k)) throw new Error(`${k} missing in ${P}`);
  s.keys = KEYS.slice(); s.note = NOTE;
  fs.writeFileSync(P, JSON.stringify(d, null, 2)); console.log(P, s.keys.join(","));
}
// Sizes written when the areas were made went stale as items were routed in; set them from the counts. Idempotent.
{
  const SIZE = {
    "w8j-chf-budgets": "One area, 11 items, 10 never cut (money). Cut line: none for the never-cut items; the one minor item (W8i-mb-stateapichf) goes last.",
    "w8j-start-truth": "One area, six items, three never cut. Never-cut items first.",
    "w8j-plain-words": "One area, ten items, none never cut (words). Last W8j area: as many as room allows, in the listed order; say which were reached.",
  };
  for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
    const d = JSON.parse(fs.readFileSync(P, "utf8"));
    for (const [k, v] of Object.entries(SIZE)) { const a = d.areas.find((x) => x.key === k); if (!a) throw new Error(k); a.size = v; }
    fs.writeFileSync(P, JSON.stringify(d, null, 2)); console.log(P, "sizes set");
  }
}
