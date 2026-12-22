// R1 part D: merge a JSON object (argv[2], a file path) into the state file, with list fields
// lines_done and open_questions appended (no duplicates).
"use strict";
const fs = require("node:fs");
const p = "/tmp/frbench/step4/state/r1.json";
const s = JSON.parse(fs.readFileSync(p, "utf8"));
const add = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
for (const [k, v] of Object.entries(add)) {
  if ((k === "lines_done" || k === "open_questions") && Array.isArray(v)) s[k] = [...new Set([...(s[k] || []), ...v])];
  else if (k === "partD_tasks_patch") for (const [t, o] of Object.entries(v)) s.partD_tasks[t] = { ...s.partD_tasks[t], ...o };
  else s[k] = v;
}
fs.writeFileSync(p, JSON.stringify(s, null, 1));
console.log(`state written: next_line ${s.next_line}; lines_done ${s.lines_done.join(", ")}`);
