const fs = require("fs");
const f = process.argv[2];
const lines = fs.readFileSync(f, "utf8").replace(/\x1b\[[0-9;]*m/g, "").split("\n");
let inFirst = false, out = [];
for (const l of lines) {
  if (l.includes("w8-journey, wave 8: scenario 10")) inFirst = true;
  if (l.includes("w8f-start-money, wave 8: scenario 10")) break;
  if (!inFirst) continue;
  const m = l.match(/^\S+Z \d (?:\S+ )?\[([a-z:-]+)\] ([^{]*)(\{.*\})?/) || l.match(/\d{4}-\d\d-\d\dT(\d\d:\d\d:\d\d)\.\d+Z\s+(?:INFO|WARN|ERROR)\s+\[([a-z:-]+)\] ([^{]*)(\{.*\})?/);
  const t = (l.match(/T(\d\d:\d\d:\d\d)/) || [])[1];
  const tag = (l.match(/\[([a-z][a-z:-]+)\]/) || [])[1];
  if (!tag || !/pr-executor|merge|notify|intake|critic|session|executor|review/.test(tag)) continue;
  const msg = l.slice(l.indexOf("[" + tag + "]") + tag.length + 3).replace(/"prUrl":"http:\/\/127\.0\.0\.1:\d+\/team\/shared\/pull\//, "#").replace(/"sourceId":"[^"]*",?/, "").slice(0, 170);
  out.push(`${t} [${tag}] ${msg}`);
}
console.log(out.join("\n"));
