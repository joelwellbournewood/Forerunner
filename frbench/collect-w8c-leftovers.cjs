// Collects every W8c leftover (fix/fixup not_done and new_problems, review non_blocking, merge problems_left,
// and the session lead's notes) into /tmp/frbench/leftovers-W8c-raw.json for the routing workflow.
const fs = require("fs");
const rd = (f) => { let v = JSON.parse(fs.readFileSync(f, "utf8")); if (typeof v === "string") v = JSON.parse(v); return v; };
const S = (x) => (typeof x === "string" ? x : JSON.stringify(x));
const out = [];
for (const k of ["w8-status-read", "w8-l4-leftovers-chat"]) {
  for (const st of ["fix", "fixup"]) {
    const f = `/tmp/frbench/runW8-W8c-${st}-${k}.json`;
    if (!fs.existsSync(f)) continue;
    const v = rd(f);
    (v.not_done || []).forEach((x) => out.push({ src: `${st}:${k}:not_done`, text: S(x) }));
    (v.new_problems || []).forEach((x) => out.push({ src: `${st}:${k}:new`, text: S(x) }));
  }
  const rf = `/tmp/frbench/runW8-W8c-review-${k}.json`;
  if (fs.existsSync(rf)) (rd(rf).non_blocking || []).forEach((x) => out.push({ src: `review:${k}:non_blocking`, text: S(x) }));
}
const mf = "/tmp/frbench/runW8-W8c-merge.json";
if (fs.existsSync(mf)) (rd(mf).problems_left || []).forEach((x) => out.push({ src: "merge:problems_left", text: S(x) }));
out.push({ src: "session-lead:note", text: "Never cut (money): the estimate shown to the person does not count the brief's new GitHub sections (status issue lines, merged-since, announced work); review B8 of w8-status-read, left by its fix-up for the session lead to decide the mechanism." });
out.push({ src: "session-lead:note", text: "Never cut: W8-read-6, the runner's session-start read calls readBoard(project) without {wip:true}, so a session start reads no new work-in-progress notes; only the intake reads them (w8-status-read fix-up not_done)." });
fs.writeFileSync("/tmp/frbench/leftovers-W8c-raw.json", JSON.stringify(out, null, 1));
const c = {}; out.forEach((o) => (c[o.src] = (c[o.src] || 0) + 1));
console.log(out.length, JSON.stringify(c));
