// Every describe and case title of the old file (at any depth, template literals as written),
// with the index of the top-level describe it is in. Usage: node titles.cjs <old.ts> <out.json>
const ts = require("/tmp/frbench/wt-sk-stopfix/node_modules/typescript");
const fs = require("node:fs");
const [file, out] = process.argv.slice(2);
const text = fs.readFileSync(file, "utf8");
const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const titles = [];
let top = -1;
// `it.each(rows)("title", fn)`: the callee is itself a call; its name is the inner callee's.
const nameOf = (call) => {
  let e = call.expression;
  while (ts.isCallExpression(e) || ts.isPropertyAccessExpression(e)) e = e.expression;
  return ts.isIdentifier(e) ? e.text : "";
};
const visit = (n, depth) => {
  if (ts.isCallExpression(n)) {
    const name = nameOf(n);
    if (name === "describe" || name === "it" || name === "test") {
      const a = n.arguments[0];
      let t = null;
      if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a))) t = a.text;
      else if (a && ts.isTemplateExpression(a)) t = a.getText(sf).slice(1, -1);
      if (t !== null) titles.push({ kind: name, title: t, top, depth });
    }
  }
  ts.forEachChild(n, (c) => visit(c, depth + 1));
};
sf.statements.forEach((st) => {
  if (ts.isExpressionStatement(st) && ts.isCallExpression(st.expression) && nameOf(st.expression) === "describe") {
    top++;
    visit(st, 0);
  }
});
fs.writeFileSync(out, JSON.stringify(titles, null, 1));
console.log(`${titles.length} titles in ${top + 1} top-level describes`);
