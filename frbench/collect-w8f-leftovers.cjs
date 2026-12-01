// Collects every W8f leftover (fix/fixup not_done, new_problems, notes_for_other_areas, review non_blocking,
// merge problems_left, the open never-cut list /tmp/frbench/w8g-never-cut.json and the session lead's notes)
// into /tmp/frbench/leftovers-W8f-raw.json for the routing workflow (session lead, 2026-12-01).
const fs = require("fs");
const rd = (f) => { let v = JSON.parse(fs.readFileSync(f, "utf8")); if (typeof v === "string") v = JSON.parse(v); return v; };
const S = (x) => (typeof x === "string" ? x : JSON.stringify(x));
const out = [];
const KEYS = ["w8f-feed-nc", "w8f-start-money", "w8f-own-devices", "w8f-own-devices-tail", "w8f-journey"];
for (const k of KEYS) {
  for (const st of ["fix", "fixup"]) {
    const f = `/tmp/frbench/runW8-W8f-${st}-${k}.json`;
    if (!fs.existsSync(f)) continue;
    const v = rd(f);
    (v.not_done || []).forEach((x) => out.push({ src: `${st}:${k}:not_done`, text: S(x) }));
    (v.new_problems || []).forEach((x) => out.push({ src: `${st}:${k}:new`, text: S(x) }));
    (v.notes_for_other_areas || []).forEach((x) => out.push({ src: `${st}:${k}:note_for_other_areas`, text: S(x) }));
  }
  const rf = `/tmp/frbench/runW8-W8f-review-${k}.json`;
  if (fs.existsSync(rf)) (rd(rf).non_blocking || []).forEach((x) => out.push({ src: `review:${k}:non_blocking`, text: S(x) }));
}
const mf = "/tmp/frbench/runW8-W8f-merge.json";
if (fs.existsSync(mf)) (rd(mf).problems_left || []).forEach((x) => out.push({ src: "merge:problems_left", text: S(x) }));
// The open never-cut list (W8f areas, classed by the session lead): these are never cut and never below a cut line.
const nc = "/tmp/frbench/w8g-never-cut.json";
if (fs.existsSync(nc)) (rd(nc).items || []).forEach((x) => out.push({ src: `never-cut:${x.area}`, text: S(x) }));
out.push({ src: "session-lead:note", text: "Feature status table (owner, 30 Nov) is information only: nothing from it is routed here unless it is already a leftover of a W8f area." });
out.push({ src: "session-lead:note", text: "Handover already made by w8f-journey: W8e-left-95 (several of Bob's sessions ending inside one feed interval: Ada's Updates tell only the last one; github-feed.ts tellNew) goes to w8f-feed-tail with its failing case /tmp/frbench/w8f-journey-W8e-left-45-failing-case.patch; the journey check of Ada's per-session Updates lines is handed over with it. W8e-left-46's failing case is /tmp/frbench/w8f-journey-W8e-left-46-failing-case.patch." });
fs.writeFileSync("/tmp/frbench/leftovers-W8f-raw.json", JSON.stringify(out, null, 1));
const c = {}; out.forEach((o) => (c[o.src] = (c[o.src] || 0) + 1));
console.log(out.length, JSON.stringify(c));
