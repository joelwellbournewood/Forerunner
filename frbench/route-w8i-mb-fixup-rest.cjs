// (w8i-redo-minor-b fixup rest) Area 7 fixup (36099c37) left: applied160 and capbuttons (already W8i-mb-applied160 and
// W8i-mb-capbuttons in w8j-plain-words) and one by-design note. Only the note is new. Idempotent.
const fs = require("fs");
const TAG = "(w8i-redo-minor-b fixup rest)";
const FINAL = { id: "W8i-mb-fixupnotes", run: "F-W8-1", never_cut: false, text: "w8i-redo-minor-b fixup notes: a paused card whose limit is the project's (source 'project') offers only 'Open Settings' and 'Cancel task', no Continue (pre-existing, by design for outer limits): check in F that its body says what raising the budget does. withoutSpokenUndo keeps 'Undo.' in the stored card, the command result and the change log (voice). " + TAG };
for (const P of ["/tmp/frbench/wave8-plan.json", "/tmp/frbench/phaseE.json"]) {
  const d = JSON.parse(fs.readFileSync(P, "utf8"));
  if (!d.final_check_additions) { console.log(P, "no final_check_additions"); continue; }
  if (!Array.isArray(d.final_check_additions.w8i_leftovers)) d.final_check_additions.w8i_leftovers = [];
  d.final_check_additions.w8i_leftovers = d.final_check_additions.w8i_leftovers.filter((x) => x.id !== FINAL.id);
  d.final_check_additions.w8i_leftovers.push(FINAL);
  fs.writeFileSync(P, JSON.stringify(d, null, 2)); console.log(P, "w8i_leftovers", d.final_check_additions.w8i_leftovers.length);
}
