// Proves the split is faithful at the source level:
//  1. every top-level describe of the old file appears, byte for byte (its leading comments
//     included), in exactly one new file, and the new files hold no other describe;
//  2. every it/test call and every hook (beforeAll, afterAll, beforeEach, afterEach), at any
//     depth, has the same text, under the same describe path, in old and new (a multiset);
//  3. the count of expect calls (expect(...), expect.soft/poll/... and expect.<x>(...)) is equal,
//     in total and per top-level describe;
//  4. every helper of the old file is in the harness, its text the same apart from `export `.
// Usage: node verify.cjs <old.ts> <harness.ts> <new1.ts> [<new2.ts> ...]  (writes a report to stdout)
const ts = require("/tmp/frbench/wt-sk-stopfix/node_modules/typescript");
const fs = require("node:fs");
const path = require("node:path");
const [oldFile, harnessFile, ...newFiles] = process.argv.slice(2);

function parse(file) {
  const text = fs.readFileSync(file, "utf8");
  return { file, text, sf: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS) };
}
const HOOKS = new Set(["beforeAll", "afterAll", "beforeEach", "afterEach"]);
function calleeName(call) {
  let e = call.expression;
  // it.each(...)(...), it.skip, describe.each etc.
  while (ts.isCallExpression(e)) e = e.expression;
  const parts = [];
  while (ts.isPropertyAccessExpression(e)) {
    parts.unshift(e.name.text);
    e = e.expression;
  }
  // Only calls on a bare name (`it(...)`, `expect(...).toBe`, `describe.each`): `/x/.test(s)`
  // or `a.b.expect()` are not test-API calls.
  if (!ts.isIdentifier(e)) return `<expr>.${parts.join(".")}`;
  parts.unshift(e.text);
  return parts.join(".");
}
function titleOf(call, sf) {
  const a = call.arguments[0];
  return a ? a.getText(sf) : "";
}

// All test-API calls with their describe path; expect counts per top-level describe.
function scan({ sf }) {
  const calls = []; // {kind, path, title, text}
  const expects = new Map(); // top-level describe title -> count
  let total = 0;
  let all = 0;
  const visit = (n, describePath, top) => {
    if (ts.isCallExpression(n)) {
      const name = calleeName(n);
      const base = name.split(".")[0];
      if (name === "expect" || name === "expect.soft" || name === "expect.poll") {
        total++;
        if (top !== null) expects.set(top, (expects.get(top) ?? 0) + 1);
      }
      if (base === "expect") all++;
      if (base === "describe") {
        const t = titleOf(n, sf);
        calls.push({ kind: name, path: describePath.join(" > "), title: t, text: null });
        const nextTop = top === null ? `${t}` : top;
        for (const a of n.arguments) visit(a, [...describePath, t], nextTop);
        visit(n.expression, describePath, top);
        return;
      }
      if (base === "it" || base === "test" || HOOKS.has(base)) {
        calls.push({ kind: name, path: describePath.join(" > "), title: HOOKS.has(base) ? "" : titleOf(n, sf), text: n.getText(sf) });
      }
    }
    ts.forEachChild(n, (c) => visit(c, describePath, top));
  };
  visit(sf, [], null);
  return { calls, expects, total, all };
}

// The old file's comment (the leading comment of its first helper) heads every new file, before
// the file's first describe; it is taken off that describe's leading comments before comparing.
const FILE_COMMENT_START = "/**\n * The UI's own client against the real daemon (U-008";
const headers = [];
function topDescribes({ sf, text, file }) {
  const list = sf.statements
    .filter((st) => ts.isExpressionStatement(st) && ts.isCallExpression(st.expression) && calleeName(st.expression) === "describe")
    .map((st) => ({ title: titleOf(st.expression, sf), code: text.slice(st.getStart(sf), st.getEnd()), leading: text.slice(st.getFullStart(), st.getStart(sf)).trim() }));
  if (file !== oldFile && list.length && list[0].leading.startsWith(FILE_COMMENT_START)) {
    const end = list[0].leading.indexOf("*/") + 2;
    headers.push({ file, header: list[0].leading.slice(0, end) });
    list[0].leading = list[0].leading.slice(end).trim();
  }
  return list;
}

const old = parse(oldFile);
const news = newFiles.map(parse);
const harness = parse(harnessFile);
const report = [];
let problems = 0;
const fail = (msg) => {
  problems++;
  report.push(`PROBLEM: ${msg}`);
};

// 1. Top-level describes, byte for byte, each in one file.
const oldTop = topDescribes(old);
const newTop = news.flatMap((n) => topDescribes(n).map((d) => ({ ...d, file: path.basename(n.file) })));
const key = (d) => `${d.leading}\n${d.code}`;
const newByKey = new Map();
for (const d of newTop) newByKey.set(key(d), [...(newByKey.get(key(d)) ?? []), d.file]);
let matched = 0;
for (const d of oldTop) {
  const files = newByKey.get(key(d));
  if (!files || files.length === 0) fail(`old describe not found byte for byte in any new file: ${d.title.slice(0, 120)}`);
  else {
    matched++;
    files.shift();
  }
}
for (const [k, files] of newByKey) for (const f of files) fail(`new describe in ${f} not in the old file: ${k.slice(0, 160)}`);
report.push(`1. top-level describes: old ${oldTop.length}, new ${newTop.length}, matched byte for byte (with their leading comments) ${matched}`);

// 2. Every case and hook at any depth, by path, title and text.
const before2 = problems;
const so = scan(old);
const sn = news.map(scan);
const ser = (c) => JSON.stringify([c.kind, c.path, c.title, c.text]);
const count = (list) => {
  const m = new Map();
  for (const c of list) m.set(ser(c), (m.get(ser(c)) ?? 0) + 1);
  return m;
};
const co = count(so.calls);
const cn = count(sn.flatMap((s) => s.calls));
for (const [k, v] of co) if ((cn.get(k) ?? 0) !== v) fail(`old call x${v}, new x${cn.get(k) ?? 0}: ${k.slice(0, 200)}`);
for (const [k, v] of cn) if (!co.has(k)) fail(`new call not in old: ${k.slice(0, 200)}`);
const kinds = (list) => {
  const m = {};
  for (const c of list) m[c.kind] = (m[c.kind] ?? 0) + 1;
  return m;
};
report.push(`2. test-API calls (describe, it, test, hooks) old: ${JSON.stringify(kinds(so.calls))}`);
report.push(`   test-API calls new: ${JSON.stringify(kinds(sn.flatMap((s) => s.calls)))}`);
report.push(`   case and hook texts compared: ${so.calls.filter((c) => c.text !== null).length} old, ${sn.flatMap((s) => s.calls).filter((c) => c.text !== null).length} new; differences: ${problems - before2}`);

// 3. Expect calls.
const harnessScan = scan(harness);
const newTotal = sn.reduce((a, s) => a + s.total, 0);
if (so.total !== newTotal + harnessScan.total) fail(`expect calls: old ${so.total}, new files ${newTotal} + harness ${harnessScan.total}`);
const newExp = new Map();
for (const s of sn) for (const [t, c] of s.expects) newExp.set(t, (newExp.get(t) ?? 0) + c);
for (const [t, c] of so.expects) if (newExp.get(t) !== c) fail(`expect calls under ${t.slice(0, 100)}: old ${c}, new ${newExp.get(t)}`);
const harnessExp = harnessScan.total;
const newAll = sn.reduce((a, s) => a + s.all, 0);
if (so.all !== newAll + harnessScan.all) fail(`expect.* references: old ${so.all}, new files ${newAll} + harness ${harnessScan.all}`);
report.push(`   every expect call and expect.<x>(...) call (asymmetric matchers included): old ${so.all}, new files ${newAll} + harness ${harnessScan.all}`);
report.push(`3. expect calls in test files: old file ${so.total} (of which in helpers outside describes ${so.total - [...so.expects.values()].reduce((a, b) => a + b, 0)}), new files ${newTotal}; harness ${harnessExp}`);

// 4. Helpers: same text apart from `export `.
const helperTexts = old.sf.statements
  .filter((st) => !ts.isImportDeclaration(st) && !(ts.isExpressionStatement(st) && ts.isCallExpression(st.expression) && calleeName(st.expression) === "describe"))
  .map((st) => old.text.slice(st.getStart(old.sf), st.getEnd()));
const hStmts = harness.sf.statements.filter((st) => !ts.isImportDeclaration(st)).map((st) => harness.text.slice(st.getStart(harness.sf), st.getEnd()).replace(/^export /, ""));
// A helper the formatter re-wrapped (its first line grew by `export `) is compared with every
// run of whitespace dropped next to punctuation and collapsed elsewhere; it is named in a NOTE.
const squash = (t) => t.replace(/\s+/g, " ").replace(/ ?([(),:;{}\[\]]) ?/g, "$1").replace(/,([)\]}])/g, "$1");
let hSame = 0;
let hWrapped = 0;
for (const t of helperTexts) {
  let i = hStmts.indexOf(t);
  if (i >= 0) hSame++;
  else {
    i = hStmts.findIndex((h) => squash(h) === squash(t));
    if (i >= 0) {
      hWrapped++;
      report.push(`NOTE: helper re-wrapped by the formatter, same tokens: ${t.split("\n")[0].slice(0, 120)}`);
      report.push(`      old: ${JSON.stringify(t.split("\n")[0])}`);
      report.push(`      new: ${JSON.stringify(hStmts[i].split("\n").slice(0, 3).join("\n"))}`);
    }
  }
  if (i < 0) fail(`helper not in harness as it was: ${t.slice(0, 120)}`);
  else hStmts.splice(i, 1);
}
for (const t of hStmts) fail(`harness statement not in old file: ${t.slice(0, 120)}`);
report.push(`4. helpers: old ${helperTexts.length}, in harness byte for byte apart from 'export ': ${hSame}, re-wrapped only: ${hWrapped}`);

// 5. Every new file starts with the environment line and carries the old file comment whole.
const oldComment = old.text.slice(old.text.indexOf(FILE_COMMENT_START), old.text.indexOf("*/", old.text.indexOf(FILE_COMMENT_START)) + 2);
const oldCommentBody = oldComment.slice(0, oldComment.length - 3).trimEnd(); // without " */"
let envOk = 0;
for (const n of news) {
  if (n.text.startsWith("// @vitest-environment node\n")) envOk++;
  else fail(`${path.basename(n.file)} does not start with the environment line`);
  const h = headers.find((x) => x.file === n.file);
  if (!h || !h.header.startsWith(oldCommentBody)) fail(`${path.basename(n.file)}: the old file comment is not whole at its head`);
}
report.push(`5. files starting with '// @vitest-environment node': ${envOk} of ${news.length}; old file comment whole at the head of ${headers.filter((h) => h.header.startsWith(oldCommentBody)).length}`);

// Per file.
for (let i = 0; i < news.length; i++) {
  const s = sn[i];
  const its = s.calls.filter((c) => c.kind.startsWith("it") || c.kind.startsWith("test")).length;
  const desc = topDescribes(news[i]).length;
  report.push(`   ${path.basename(news[i].file)}: ${desc} top-level describes, ${its} it/test calls, ${s.total} expect calls, ${news[i].text.split("\n").length} lines`);
}
report.push(problems === 0 ? "RESULT: no differences" : `RESULT: ${problems} differences`);
console.log(report.join("\n"));
process.exit(problems === 0 ? 0 : 1);
