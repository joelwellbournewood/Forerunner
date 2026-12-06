// Ada's first session: from the first "intake applied" line to the first session_ended notice,
// and the "pull request ready" lines per branch in between.
const fs = require("node:fs");
const text = fs.readFileSync(process.argv[2], "utf8");
const lines = text.split("\n");
const t = (l) => Date.parse(l.slice(0, 24));
const start = lines.find((l) => /^\d{4}-.*\[intake\] intake applied/.test(l));
const end = lines.find((l) => /^\d{4}-.*"kind":"session_ended"/.test(l) && t(l) > t(start));
const prs = {};
for (const l of lines) {
  if (!/^\d{4}-/.test(l) || t(l) < t(start) || t(l) > t(end)) continue;
  const m = /pull request ready .*"branch":"fr\/[0-9a-f]+-([^"]+)"/.exec(l);
  if (m) prs[m[1]] = (prs[m[1]] ?? 0) + 1;
}
console.log(JSON.stringify({ start: start.slice(0, 24), end: end.slice(0, 24), seconds: (t(end) - t(start)) / 1000, prs }));
