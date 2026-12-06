// Usage: node build-sk-area.cjs <key> <wave> <base sha> [base note] [extra fix note file]
// Builds a one-area SK workflow (fix, review, fix-up; no merge) for <key> from the SK3 script's body
// (which carries the continuation-capable setup step) and the same note build-sk-args.cjs makes.
// Writes /home/user/Forerunner/.claude/worktrees/_wf-scripts/forerunner-sk-<key>.js (launch it with Workflow scriptPath).
const fs = require("fs");
const [key, waveS, base, baseNote = "", extraFile = ""] = process.argv.slice(2);
if (!key || !waveS || !/^[0-9a-f]{40}$/.test(base || "")) throw new Error("usage: node build-sk-area.cjs <key> <wave> <base sha 40 hex> [base note] [extra fix note file]");
const wave = Number(waveS);
const p = JSON.parse(fs.readFileSync("/tmp/frbench/wave8-plan.json", "utf8"));
const s = p.sub_runs.find((x) => x.name === "SK");
if (!s.keys.includes(key)) throw new Error(`${key} is not in the SK sub_run keys`);
const done = p.sub_runs.filter((x) => x.name !== "SK").map((x) => x.name);
const ph = JSON.parse(fs.readFileSync("/tmp/frbench/phaseE.json", "utf8"));
const a = ph.areas.find((x) => x.key === key);
if (!a) throw new Error(`area ${key} is not in phaseE.json`);
const nItems = ph.triage.filter((t) => t.area === key).length;
if (nItems === 0) throw new Error(`no triage rows for ${key}`);
const w8j = JSON.parse(fs.readFileSync("/tmp/frbench/runW8-W8j-args.json", "utf8")).note;
const from = w8j.indexOf("The common rule holds");
const to = w8j.indexOf("Merge order:");
if (from < 0 || to < 0 || to < from) throw new Error("W8j note shape changed");
let generic = w8j.slice(from, to).trim();
generic = generic.replace("(0011 at c15d75e)", "(the next free one on your base)");
if (generic.includes("0011 at c15d75e")) throw new Error("migration line not replaced");
const merged = s.keys.slice(0, s.keys.indexOf(key));
const note = [
  `This is sub-run SK (skills and helpers), wave ${wave}, after wave 8's ten sub-runs (${done.join(", ")}), all merged, and the SK areas ${merged.join(", ")}, merged into the work branch before you. Base ${base}.${baseNote ? " Base note: " + baseNote : ""}`,
  `Read first, whole: /tmp/frbench/owner-decisions-2026-11-09.md (the owner's words; later sections overrule earlier ones; D10 and its three addenda decide skills and helpers). Your area spec is in /tmp/frbench/phaseE.json areas by key (copied from /tmp/frbench/wave8-plan.json areas, sub-run SK). Your area's items are in /tmp/frbench/phaseE.json triage (area = your key): each names the report and finding that found it; read that entry first.`,
  `shared_files: /tmp/frbench/phaseE.json shared_files_sk for the files they name, and the wave 8 rules for the rest; your sub-run's note: ${s.note}`,
  `Earlier runs merged before yours: their results are /tmp/frbench/runW8-<sub-run>-{fix,review,fixup}-<key>.json and runW8-<sub-run>-merge*.json (the SK areas: runW8-SK-*-<key>.json): read the notes_for_other_areas of every area whose files you touch first, then its not_done. Keep their fixes and tests: a change to one of their sentences updates its assertion and keeps its intent.`,
  generic,
  `Merge order: ${s.keys.join(", ")}. In a conflict, keep each area's owned part as shared_files says and both areas' intent; in the append-only test files keep every area's describe block ('<key>, SK'); a later area that rewords a sentence updates the earlier area's assertion.`,
  `Reviewers: besides the acceptance lines, check every new or changed person-facing sentence against design section 5, the siblings of each fix (validation rule 8), a restart case wherever a state must survive (validation rule 4), that nothing a Forerunner writes to GitHub could touch the other Forerunner's work or carry money, ids or chat, and the owner's words for the decision the area builds (quote them): no less and no more.`,
].join(" ");
const extra = extraFile ? fs.readFileSync(extraFile, "utf8").trim() : "";
const fixNote = `${extra ? extra + "\n\n" : ""}Your area builds ${a.title} (${nItems} items). Its size and cut line: ${typeof a.size === "string" ? a.size : JSON.stringify(a.size)} ${typeof a.cut_line === "string" ? a.cut_line : JSON.stringify(a.cut_line || "")}`.trim();
const args = { wave, keys: [key], noMerge: true, note, fixNotes: { [key]: fixNote }, sequential: true, order: [key] };
const srcPath = "/home/user/Forerunner/.claude/worktrees/_wf-scripts/forerunner-phase-e6-SK3.js";
const src = fs.readFileSync(srcPath, "utf8").split("\n");
if (!src[12].startsWith("const ARGS = ")) throw new Error("SK3 script shape changed (line 13 is not ARGS)");
const metaEnd = src.indexOf("}");
let head = src.slice(0, metaEnd + 1).join("\n");
head = head.replace("name: 'forerunner-phase-e6-SK3'", `name: 'forerunner-sk-${key}'`)
  .replace(/description: '[^']*'/, `description: 'SK area ${key}: fix, review on the bench, fix up (no merge)'`);
if (!head.includes(`forerunner-sk-${key}`)) throw new Error("meta name not replaced");
const body = src.slice(13).join("\n");
const out = `${head}\n\n// Generated by /tmp/frbench/build-sk-area.cjs for ${key}: settings built in.\nconst ARGS = ${JSON.stringify(args)}\n${body}`;
new (Object.getPrototypeOf(async function () {}).constructor)("args", "agent", "pipeline", "parallel", "log", "phase", out.replace(/^export const meta = /m, "const meta = "));
const path = `/home/user/Forerunner/.claude/worktrees/_wf-scripts/forerunner-sk-${key}.js`;
fs.writeFileSync(path, out);
fs.writeFileSync(`/tmp/frbench/runW8-SK-args-${key}.json`, JSON.stringify(args, null, 2));
console.log(path, "note chars", note.length, "fixNote chars", fixNote.length, "items", nItems);
