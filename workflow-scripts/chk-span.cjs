// Independent check: Ada's first session in a scenario 10 log (--silent=false): from the first
// "[intake] intake applied" line to the first session_ended line after it; and the count of
// "pull request ready" lines per branch in that window.
const fs = require("node:fs");
const lines = fs.readFileSync(process.argv[2], "utf8").split("\n");
const at = (l) => Date.parse(l.slice(0, 24));
const stamped = lines.filter((l) => /^\d{4}-\d\d-\d\dT/.test(l));
const start = stamped.find((l) => l.includes("[intake] intake applied"));
if (!start) {
  console.log(JSON.stringify({ error: "no intake applied line" }));
  process.exit(0);
}
const end = stamped.find((l) => l.includes('"kind":"session_ended"') && at(l) >= at(start));
const prs = {};
for (const l of stamped) {
  if (at(l) < at(start) || (end && at(l) > at(end))) continue;
  const m = /pull request ready.*"branch":"fr\/[0-9a-f]+-([^"]+)"/.exec(l);
  if (m) prs[m[1]] = (prs[m[1]] ?? 0) + 1;
}
console.log(
  JSON.stringify({
    start: start.slice(0, 24),
    end: end ? end.slice(0, 24) : null,
    seconds: end ? (at(end) - at(start)) / 1000 : null,
    prs,
  }),
);
