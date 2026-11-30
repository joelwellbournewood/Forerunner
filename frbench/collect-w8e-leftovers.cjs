// Collects every W8e leftover (fix/fixup not_done and new_problems, review non_blocking, merge problems_left,
// the open never-cut list and the session lead's notes) into /tmp/frbench/leftovers-W8e-raw.json for the routing workflow.
const fs = require("fs");
const rd = (f) => { let v = JSON.parse(fs.readFileSync(f, "utf8")); if (typeof v === "string") v = JSON.parse(v); return v; };
const S = (x) => (typeof x === "string" ? x : JSON.stringify(x));
const out = [];
for (const k of ["w8-feed-tail", "w8-carried-tail", "w8-start-money", "w8-own-devices", "w8-journey"]) {
  for (const st of ["fix", "fixup"]) {
    const f = `/tmp/frbench/runW8-W8e-${st}-${k}.json`;
    if (!fs.existsSync(f)) continue;
    const v = rd(f);
    (v.not_done || []).forEach((x) => out.push({ src: `${st}:${k}:not_done`, text: S(x) }));
    (v.new_problems || []).forEach((x) => out.push({ src: `${st}:${k}:new`, text: S(x) }));
    (v.notes_for_other_areas || []).forEach((x) => out.push({ src: `${st}:${k}:note_for_other_areas`, text: S(x) }));
  }
  const rf = `/tmp/frbench/runW8-W8e-review-${k}.json`;
  if (fs.existsSync(rf)) (rd(rf).non_blocking || []).forEach((x) => out.push({ src: `review:${k}:non_blocking`, text: S(x) }));
}
const mf = "/tmp/frbench/runW8-W8e-merge.json";
if (fs.existsSync(mf)) (rd(mf).problems_left || []).forEach((x) => out.push({ src: "merge:problems_left", text: S(x) }));
// The open never-cut list (W8d and W8e areas): these go to the W8f never-cut pass, never below a cut line.
const nc = "/tmp/frbench/w8f-never-cut.json";
if (fs.existsSync(nc)) (rd(nc).items || []).forEach((x) => out.push({ src: `never-cut:${x.area}`, text: S(x) }));
out.push({ src: "session-lead:note", text: "Feature status table (owner, 30 Nov) is information only: nothing from it is routed here unless it is already a leftover of a W8e area." });
fs.writeFileSync("/tmp/frbench/leftovers-W8e-raw.json", JSON.stringify(out, null, 1));
const c = {}; out.forEach((o) => (c[o.src] = (c[o.src] || 0) + 1));
console.log(out.length, JSON.stringify(c));
