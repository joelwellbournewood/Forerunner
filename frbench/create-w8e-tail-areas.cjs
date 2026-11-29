// Creates the two new W8e areas proposed by the W8d leftovers routing (wf_f55fe9e8-3fc, checked and revised):
// w8-feed-tail and w8-carried-tail, in wave8-plan.json and phaseE.json, from w8d-leftovers-routed.json area_additions,
// and puts them first in sub_runs W8e (then w8-own-devices, then w8-journey). Idempotent.
const fs = require("fs");
const R = JSON.parse(fs.readFileSync("/tmp/frbench/w8d-leftovers-routed.json", "utf8"));
const NEW = ["w8-feed-tail", "w8-carried-tail"];
const arr = (v) => (Array.isArray(v) ? v : v ? [String(v)] : []);
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  const at = d.areas.findIndex((a) => a.key === "w8-own-devices");
  if (at < 0) throw new Error(`w8-own-devices missing in ${P}`);
  for (const [n, key] of NEW.entries()) {
    const add = R.area_additions[key];
    if (!add) throw new Error(`no area_additions for ${key}`);
    const area = {
      key,
      title: add.title,
      problems: [],
      decisions: [
        "Session lead, 2026-11-29: this area was made from W8d's leftovers by the routing workflow wf_f55fe9e8-3fc (route, independent check, revise; /tmp/frbench/w8d-leftovers-routed.json), because W8d's w8-github-feed fixer and fixup ran out of context with a similar load. Its never-cut items are never left in not_done.",
      ],
      u_entries: [],
      root_causes: [],
      fix_scope: `Wave 8 area ${key}, sub-run W8e (wave 38). ${add.runs}`,
      files: arr(add.files),
      acceptance: arr(add.acceptance),
      depends_on: arr(add.depends_on),
      handoff_items: [],
      owner_questions: [],
      size: `${typeof add.size === "string" ? add.size : JSON.stringify(add.size)} Cut line: ${typeof add.cut_line === "string" ? add.cut_line : JSON.stringify(add.cut_line)}`,
      sub_run: "W8e",
      wave: 38,
      items: [],
      counts: {},
    };
    const old = d.areas.findIndex((a) => a.key === key);
    if (old >= 0) {
      // keep placed problems/items, refresh the rest
      area.problems = d.areas[old].problems;
      area.items = d.areas[old].items;
      d.areas[old] = area;
    } else d.areas.splice(at + n, 0, area);
  }
  if (Array.isArray(d.sub_runs)) {
    const s = d.sub_runs.find((x) => x.name === "W8e");
    s.keys = ["w8-feed-tail", "w8-carried-tail", "w8-own-devices", "w8-journey"];
    const extra = " W8d leftovers (session lead, 2026-11-29): two areas run first, made from W8d's leftovers: w8-feed-tail (the never-cut security, money, feed and status-board items on w8-github-feed's and w8-shared-repo's files, with their two-home tests and one bench walk of its own screens) and w8-carried-tail (the carried L4i, W8b and W8c words and tests on those files, and the agent name's corners); then w8-own-devices and w8-journey as planned. Four areas, sequential, each from the branch of the one before.";
    if (!s.note.includes("W8d leftovers (session lead")) s.note += extra;
  }
  fs.writeFileSync(P, JSON.stringify(d, null, 1));
  console.log(P, "areas", d.areas.map((a) => a.key).filter((k) => k.startsWith("w8-")).slice(-4).join(","));
}
