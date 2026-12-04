// Usage: node build-sk-args.cjs <base sha> [base note]
// Builds the SK sub-run's workflow (skills, helpers, W8j leftovers) from /tmp/frbench/wave8-plan.json sub_runs "SK"
// (placed by place-sk-areas.cjs). Writes /tmp/frbench/runW8-SK-args.json and
// /home/user/Forerunner/.claude/worktrees/_wf-scripts/forerunner-phase-e6-SK.js (launch it with Workflow scriptPath).
// The generic rules are taken word for word from the W8j note (/tmp/frbench/runW8-W8j-args.json), so they stay the same.
const fs = require("fs");
const p = JSON.parse(fs.readFileSync("/tmp/frbench/wave8-plan.json", "utf8"));
const [base, baseNote = ""] = process.argv.slice(2);
if (!base) throw new Error("usage: node build-sk-args.cjs <base sha> [base note]");
const s = p.sub_runs.find((x) => x.name === "SK");
if (!s) throw new Error("no SK sub_run: run place-sk-areas.cjs first");
const done = p.sub_runs.filter((x) => x.name !== "SK").map((x) => x.name);
const ph = JSON.parse(fs.readFileSync("/tmp/frbench/phaseE.json", "utf8"));
for (const k of s.keys) if (!ph.areas.find((a) => a.key === k)) throw new Error(`area ${k} is not in phaseE.json: run place-sk-areas.cjs first`);
const w8j = JSON.parse(fs.readFileSync("/tmp/frbench/runW8-W8j-args.json", "utf8")).note;
const from = w8j.indexOf("The common rule holds");
const to = w8j.indexOf("Merge order:");
if (from < 0 || to < 0 || to < from) throw new Error("W8j note shape changed");
let generic = w8j.slice(from, to).trim();
generic = generic.replace("(0011 at c15d75e)", "(0014 at the SK base unless an earlier SK area took it)");
if (generic.includes("0011 at c15d75e")) throw new Error("migration line not replaced");
const note = [
  `This is sub-run SK (skills and helpers), wave ${s.wave}, after wave 8's ten sub-runs (${done.join(", ")}), all merged. Base ${base}.${baseNote ? " Base note: " + baseNote : ""}`,
  `Read first, whole: /tmp/frbench/owner-decisions-2026-11-09.md (the owner's words; later sections overrule earlier ones; D10 and its three addenda decide skills and helpers), /tmp/frbench/skills-area-plan.json and /tmp/frbench/helpers-area-plan.json (each with check_answers, shared_files_rules, owner_questions, sdk_findings and how_a_person_uses_it). Your area spec is in /tmp/frbench/phaseE.json areas by key (copied from /tmp/frbench/wave8-plan.json areas, sub-run SK; a skills area carries helpers_plan_changes, which decide over its own text where they differ). Your area's items are in /tmp/frbench/phaseE.json triage (area = your key). The sk-carried areas' items each name the report that found them (/tmp/frbench/runW8-W8j-*.json): read that report's entry first.`,
  `shared_files: /tmp/frbench/phaseE.json shared_files_sk (both plans' rules, the helpers plan's amendments deciding) for the files they name, and the wave 8 rules for the rest; your sub-run's note: ${s.note}`,
  `Earlier sub-runs merged before yours: ${done.join(", ")}; their results are /tmp/frbench/runW8-<sub-run>-{fix,review,fixup}-<key>.json and runW8-<sub-run>-merge*.json: read the notes_for_other_areas of every area whose files you touch first, then its not_done. Keep their fixes and tests: a change to one of their sentences updates its assertion and keeps its intent.`,
  `Open owner questions in both plans are not decided unless the plan records the answer (SKQ-2 is answered by D10's addenda 2 and 3): build the default each names, so that the answer can change it in one place, and name it in notes_for_other_areas.`,
  generic,
  `Merge order: ${s.keys.join(", ")}. In a conflict, keep each area's owned part as shared_files says and both areas' intent; in the append-only test files keep every area's describe block ('<key>, SK'); a later area that rewords a sentence updates the earlier area's assertion.`,
  `Reviewers: besides the acceptance lines, check every new or changed person-facing sentence against design section 5, the siblings of each fix (validation rule 8), a restart case wherever a state must survive (validation rule 4), that nothing a Forerunner writes to GitHub could touch the other Forerunner's work or carry money, ids or chat, and the owner's words for the decision the area builds (quote them): no less and no more. For skills and helpers also: a run never loads a skill the person did not enable for it; a helper never gets a skill or a tool its parent lacks and never writes; a helper's cost counts in its task's budget and no budget or cap is passed; skill text and a helper's result reach the model as data (an injection case for each new channel).`,
].join(" ");
const args = { wave: s.wave, keys: s.keys, noMerge: false, note, fixNotes: {}, sequential: true };
for (const k of s.keys) {
  const a = p.areas.find((x) => x.key === k);
  args.fixNotes[k] = `Your area builds ${a.title}. Its size and cut line: ${typeof a.size === "string" ? a.size : JSON.stringify(a.size)} ${typeof a.cut_line === "string" ? a.cut_line : JSON.stringify(a.cut_line || "")}`.trim();
}
fs.writeFileSync(`/tmp/frbench/runW8-SK-args.json`, JSON.stringify(args, null, 2));
const src = fs.readFileSync("/home/user/Forerunner/.claude/worktrees/_wf-scripts/forerunner-phase-e6.js", "utf8");
const end = src.indexOf("\n}\n", src.indexOf("export const meta")) + 3;
const head = src.slice(0, end).replace("name: 'forerunner-phase-e6'", `name: 'forerunner-phase-e6-SK'`);
const body = src.slice(end).replace(/\bargs\b/g, "ARGS");
const out = `${head}\n// Generated by /tmp/frbench/build-sk-args.cjs for sub-run SK: settings built in.\nconst ARGS = ${JSON.stringify(args)}\n${body}`;
new (Object.getPrototypeOf(async function () {}).constructor)("args", "agent", "pipeline", "parallel", "log", "phase", out.replace(/^export const meta = /m, "const meta = "));
const path = `/home/user/Forerunner/.claude/worktrees/_wf-scripts/forerunner-phase-e6-SK.js`;
fs.writeFileSync(path, out);
console.log(path, "note chars", note.length, "keys", s.keys.join(","));
