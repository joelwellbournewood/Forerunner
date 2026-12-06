// Critic verdicts per task key, in order, from a bench's model-call log.
const { modelCalls } = require("/tmp/frbench/wt-sc10/scripts/bench/recorder.cjs");
const out = {};
for (const r of modelCalls(process.argv[2])) {
  const label = r.origin?.label ?? r.label ?? "";
  const m = /^critic tier \d+ on task (.+)$/.exec(label);
  if (!m) continue;
  const s = JSON.stringify(r.reply ?? {});
  const v = /\\?"verdict\\?"\s*:\s*\\?"(\w+)/.exec(s)?.[1];
  if (v) (out[m[1]] ??= []).push(v);
}
console.log(JSON.stringify(out));
