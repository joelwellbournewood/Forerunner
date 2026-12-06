const ts = require("/tmp/frbench/wt-sk-stopfix-split/node_modules/typescript");
const fs = require("node:fs");
const f = process.argv[2];
const text = fs.readFileSync(f, "utf8");
const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
for (const s of sf.statements) {
  if (ts.isImportDeclaration(s)) continue;
  if (ts.isExpressionStatement(s) && /^describe\b/.test(s.getText(sf))) continue;
  const line = sf.getLineAndCharacterOfPosition(s.getStart(sf)).line + 1;
  console.log(line, ts.SyntaxKind[s.kind], s.getText(sf).split("\n")[0].slice(0, 150));
}
