// Ada's specialist runs per task in a two-person walk: distinct run ids of calls labelled
// "<specialist> on <title>", from her bench's model-call log (detectRole's label format).
const { modelCalls } = require("/tmp/frbench/wt-sc10/scripts/bench/recorder.cjs");
const name = process.argv[2];
const runs = {};
for (const r of modelCalls(name)) {
  const label = r.origin?.label ?? r.label ?? "";
  const m = /^([a-z-]+) on (.+)$/.exec(label);
  if (!m || /^critic/.test(label) || m[1] === "critic") continue;
  const runId = r.origin?.runId ?? r.runId;
  (runs[m[2]] ??= new Set()).add(runId);
}
const out = Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, v.size]));
console.log(JSON.stringify(out, null, 1));
