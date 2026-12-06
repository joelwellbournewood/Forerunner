// Independent check of the real-daemon split: names, bodies, hooks, expects, top-level code.
const ts = require("/tmp/frbench/wt-sk-stopfix-split/node_modules/typescript");
const fs = require("node:fs");
const path = require("node:path");
const dir = process.argv[2];
const NEW = ["core", "sessions", "quit", "tasks", "start-check", "budgets", "merge", "takeout", "repository", "github-waits", "skills"];

const TEST_FNS = new Set(["describe", "it", "test", "beforeAll", "afterAll", "beforeEach", "afterEach", "suite", "bench"]);

function parse(file) {
  const text = fs.readFileSync(path.join(dir, file), "utf8");
  return { text, sf: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS) };
}

/** Root identifier of a callee chain: it.each(...)(...) -> it; describe.skip -> describe. */
function rootOf(expr) {
  while (true) {
    if (ts.isIdentifier(expr)) return expr.text;
    if (ts.isPropertyAccessExpression(expr)) expr = expr.expression;
    else if (ts.isCallExpression(expr)) expr = expr.expression;
    else if (ts.isElementAccessExpression(expr)) expr = expr.expression;
    else return null;
  }
}

/** Collect test-API calls: the outermost call of each chain only (it.each([..])("t", fn) counted once). */
function collect(sf) {
  const items = [];
  let expects = 0, expectIdents = 0, asym = 0;
  const flags = [];
  function visit(node, pathTitles) {
    if (ts.isIdentifier(node) && node.text === "expect") {
      const p = node.parent;
      if (!(ts.isImportSpecifier(p))) expectIdents++;
    }
    if (ts.isCallExpression(node)) {
      const root = rootOf(node.expression);
      if (root === "expect") {
        // count each call whose callee is exactly expect(...) or expect.X(...)
        if (ts.isIdentifier(node.expression) && node.expression.text === "expect") expects++;
        else if (ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === "expect") asym++;
      }
      // Outermost test-API call: parent is not a call whose expression is this node
      const isInner = ts.isCallExpression(node.parent) && node.parent.expression === node;
      const isInnerProp = ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node;
      if (root && TEST_FNS.has(root) && !isInner && !isInnerProp) {
        const calleeText = node.expression.getText(sf).replace(/\s+/g, " ");
        const kind = calleeText.startsWith(root + ".each") || calleeText.startsWith(root + ".for") ? root + ".each(...)" : calleeText;
        if (/\.(skip|only|todo|skipIf|runIf|fails|concurrent|retry)\b/.test(calleeText)) flags.push(calleeText.slice(0, 80));
        const title = node.arguments[0] ? node.arguments[0].getText(sf) : "";
        const full = node.getText(sf);
        const item = { kind, root, path: pathTitles.join(" > "), title, full, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 };
        items.push(item);
        const nextPath = root === "describe" || root === "suite" ? [...pathTitles, title] : pathTitles;
        node.arguments.forEach((a) => visit(a, nextPath));
        // callee chain args (it.each table) visited with current path
        visit(node.expression, pathTitles);
        return;
      }
    }
    ts.forEachChild(node, (c) => visit(c, pathTitles));
  }
  visit(sf, []);
  return { items, expects, expectIdents, asym, flags };
}

function topLevel(sf) {
  return sf.statements.map((s) => ({ kind: ts.SyntaxKind[s.kind], text: s.getText(sf), start: s.getStart(sf) }));
}

const old = parse("old.ts");
const oldC = collect(old.sf);
const news = NEW.map((n) => ({ n, ...parse(`new-${n}.ts`) }));
const harness = parse("harness.ts");
const harnessC = collect(harness.sf);

const key = (i) => `${i.kind}\u0001${i.path}\u0001${i.title}\u0001${i.full}`;
const ms = (arr) => { const m = new Map(); for (const k of arr) m.set(k, (m.get(k) || 0) + 1); return m; };
const oldMs = ms(oldC.items.map(key));
const newItems = [];
let newExpects = 0, newExpectIdents = 0, newAsym = 0;
const newFlags = [];
for (const f of news) {
  const c = collect(f.sf);
  f.c = c;
  newItems.push(...c.items.map((i) => ({ ...i, file: f.n })));
  newExpects += c.expects; newExpectIdents += c.expectIdents; newAsym += c.asym; newFlags.push(...c.flags);
}
const newMs = ms(newItems.map(key));
let missing = 0, extra = 0;
for (const [k, v] of oldMs) { const w = newMs.get(k) || 0; if (w < v) { missing += v - w; if (missing < 5) console.log("MISSING in new:", k.slice(0, 300).replace(/\u0001/g, " | ")); } }
for (const [k, v] of newMs) { const w = oldMs.get(k) || 0; if (w < v) { extra += v - w; if (extra < 5) console.log("EXTRA in new:", k.slice(0, 300).replace(/\u0001/g, " | ")); } }
const byKind = (items) => { const m = {}; for (const i of items) m[i.kind.replace(/\(.*$/, "").replace(/\..*$/, (s) => s.startsWith(".each") ? s : s)] = (m[i.kind] || 0); for (const i of items) m[i.kind] = (m[i.kind] || 0) + 1; return m; };
const countKinds = (items) => items.reduce((m, i) => ((m[i.kind] = (m[i.kind] || 0) + 1), m), {});
console.log("old test-API calls:", oldC.items.length, JSON.stringify(countKinds(oldC.items)));
console.log("new test-API calls:", newItems.length, JSON.stringify(countKinds(newItems)));
console.log("harness test-API calls:", harnessC.items.length);
console.log("multiset diff: missing", missing, "extra", extra);
console.log("expect(...) calls old", oldC.expects, "new", newExpects, "harness", harnessC.expects);
console.log("expect.X(...) calls old", oldC.asym, "new", newAsym, "harness", harnessC.asym);
console.log("expect identifiers old", oldC.expectIdents, "new", newExpectIdents, "harness", harnessC.expectIdents);
console.log("skip/only/etc flags old", JSON.stringify(oldC.flags), "new", JSON.stringify(newFlags));

// Per-case names (it/test) multiset by path+title
const caseKey = (i) => `${i.path} > ${i.title}`;
const oldCases = oldC.items.filter((i) => i.root === "it" || i.root === "test");
const newCases = newItems.filter((i) => i.root === "it" || i.root === "test");
console.log("case calls old", oldCases.length, "new", newCases.length);

// Top-level statements
const oldTop = topLevel(old.sf);
const isDescribeStmt = (t) => t.kind === "ExpressionStatement" && /^describe\b/.test(t.text);
const oldDescribes = oldTop.filter(isDescribeStmt);
const oldOther = oldTop.filter((t) => !isDescribeStmt(t));
console.log("old top-level: describes", oldDescribes.length, "other", oldOther.length, JSON.stringify(oldOther.reduce((m, t) => ((m[t.kind] = (m[t.kind] || 0) + 1), m), {})));
const harnessTop = topLevel(harness.sf);
const harnessTexts = new Set(harnessTop.map((t) => t.text.replace(/^export /, "")));
const newTopAll = [];
for (const f of news) for (const t of topLevel(f.sf)) newTopAll.push({ ...t, file: f.n });
const newOther = newTopAll.filter((t) => !isDescribeStmt(t));
const newOtherNonImport = newOther.filter((t) => t.kind !== "ImportDeclaration");
console.log("new files top-level non-import non-describe statements:", newOtherNonImport.length);
for (const t of newOtherNonImport) console.log("  ", t.file, t.kind, t.text.slice(0, 160).replace(/\n/g, " "));
for (const t of oldOther) {
  if (t.kind === "ImportDeclaration") continue;
  const inHarness = harnessTexts.has(t.text);
  const inNew = newTopAll.some((n) => n.text === t.text);
  if (!inHarness && !inNew) console.log("OLD top-level statement not found verbatim:", t.kind, t.text.slice(0, 200).replace(/\n/g, " "));
}
for (const t of harnessTop) {
  if (t.kind === "ImportDeclaration") continue;
  const txt = t.text.replace(/^export /, "");
  if (!oldOther.some((o) => o.text === txt)) console.log("HARNESS statement not verbatim in old:", t.kind, txt.slice(0, 200).replace(/\n/g, " "));
}
// Describe statements: verbatim and order preserved
const oldDescIdx = new Map();
oldDescribes.forEach((d, i) => { const a = oldDescIdx.get(d.text) || []; a.push(i); oldDescIdx.set(d.text, a); });
let used = new Set(), totalNewDesc = 0;
for (const f of news) {
  const ds = topLevel(f.sf).filter(isDescribeStmt);
  totalNewDesc += ds.length;
  let last = -1, inOrder = true;
  for (const d of ds) {
    const idxs = (oldDescIdx.get(d.text) || []).filter((i) => !used.has(i));
    if (!idxs.length) { console.log("NEW describe not verbatim in old:", f.n, d.text.slice(0, 120)); continue; }
    const i = idxs[0]; used.add(i);
    if (i < last) inOrder = false;
    last = i;
  }
  console.log(`file ${f.n}: top describes ${ds.length}, kept old order: ${inOrder}`);
}
console.log("top describes old", oldDescribes.length, "new", totalNewDesc, "matched", used.size);

// Leading comments of describes (trivia) also moved?
const triv = (sf, t) => sf.text.slice(0, t.start).match(/\/\*\*[\s\S]*?\*\/\s*$|(?:\/\/[^\n]*\n\s*)+$/);
// env directive: first match of vitest's regex in each new file
for (const f of news) {
  const m = f.text.match(/@(?:vitest|jest)-environment\s+([\w-]+)\b/);
  console.log(`env ${f.n}: ${m && m[1]} at index ${m && m.index}`);
}
{ const m = old.text.match(/@(?:vitest|jest)-environment\s+([\w-]+)\b/); console.log(`env old: ${m && m[1]} at index ${m && m.index}`); }

// Imports per file
const importsOf = (sf) => sf.statements.filter(ts.isImportDeclaration).map((s) => s.getText(sf).replace(/\s+/g, " "));
console.log("OLD imports:\n  " + importsOf(old.sf).join("\n  "));
console.log("HARNESS imports:\n  " + importsOf(harness.sf).join("\n  "));
const specs = new Set();
for (const f of news) for (const s of f.sf.statements.filter(ts.isImportDeclaration)) specs.add(s.moduleSpecifier.text);
console.log("NEW files import specifiers:", [...specs].join(", "));
// side-effect imports
for (const s of old.sf.statements.filter(ts.isImportDeclaration)) if (!s.importClause) console.log("OLD side-effect import:", s.getText(old.sf));
fs.writeFileSync(path.join(dir, "old-cases.txt"), oldCases.map(caseKey).sort().join("\n") + "\n");
fs.writeFileSync(path.join(dir, "new-cases.txt"), newCases.map(caseKey).sort().join("\n") + "\n");
