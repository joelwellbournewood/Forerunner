// Lists the top-level statements of a test file: kind, lines, name, and for describe calls the
// title and the identifiers they use that are declared at the top level.
// Usage: node toplevel.cjs <file> <out.json>
const ts = require("/tmp/frbench/wt-sk-stopfix/node_modules/typescript");
const fs = require("node:fs");
const [file, out] = process.argv.slice(2);
const text = fs.readFileSync(file, "utf8");
const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
const line = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;

function declNames(st) {
  if (ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) return st.name ? [st.name.text] : [];
  if (ts.isVariableStatement(st)) {
    const names = [];
    const walk = (n) => {
      if (ts.isIdentifier(n)) names.push(n.text);
      else if (ts.isObjectBindingPattern(n) || ts.isArrayBindingPattern(n))
        for (const e of n.elements) if (!ts.isOmittedExpression(e)) walk(e.name);
    };
    for (const d of st.declarationList.declarations) walk(d.name);
    return names;
  }
  if (ts.isTypeAliasDeclaration(st) || ts.isInterfaceDeclaration(st) || ts.isEnumDeclaration(st)) return [st.name.text];
  return [];
}

const stmts = [];
for (const st of sf.statements) {
  const start = st.getStart(sf);
  const fullStart = st.getFullStart();
  const entry = {
    kind: ts.SyntaxKind[st.kind],
    from: line(fullStart),
    start: line(start),
    end: line(st.getEnd()),
    names: declNames(st),
  };
  if (ts.isExpressionStatement(st) && ts.isCallExpression(st.expression)) {
    const call = st.expression;
    let callee = call.expression;
    entry.callee = callee.getText(sf).slice(0, 60);
    const first = call.arguments[0];
    if (first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) entry.title = first.text;
    else if (first) entry.title = first.getText(sf).slice(0, 200);
  }
  stmts.push(entry);
}
fs.writeFileSync(out, JSON.stringify(stmts, null, 1));
const counts = {};
for (const s of stmts) {
  const k = s.callee ? `call:${s.callee.split("(")[0]}` : s.kind;
  counts[k] = (counts[k] ?? 0) + 1;
}
console.log(counts);
