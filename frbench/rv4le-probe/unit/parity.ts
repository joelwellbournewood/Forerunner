import { lastResultBesideNext, prWaitsNext } from "/tmp/frbench/rv4le-head/packages/runtime/src/session/github-wait.ts";
const t = ["Write kite/one.txt", "Write kite/two.txt", "Write kite/three.txt"];
const stored = 'Did 4 tasks: "Write kite/one.txt", "Write kite/two.txt", "Write kite/three.txt" and 1 more. "Write kite/one.txt", "Write kite/two.txt", "Write kite/three.txt" and 1 more: their pull requests open at your next Start once GitHub answers.\nCHF 0.06.';
console.log(JSON.stringify(lastResultBesideNext(stored, [...t.map(prWaitsNext), "and 1 more"])));
