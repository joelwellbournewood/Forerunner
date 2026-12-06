const ts = require("/tmp/frbench/wt-sk-stopfix-split/node_modules/typescript");
const fs = require("node:fs");
function fnText(file, name) {
  const t = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, t, ts.ScriptTarget.Latest, true);
  const s = sf.statements.find((s) => ts.isFunctionDeclaration(s) && s.name && s.name.text === name);
  return s.getText(sf).replace(/^export /, "");
}
function tokens(text) {
  const sc = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
  const out = [];
  while (sc.scan() !== ts.SyntaxKind.EndOfFileToken) out.push(sc.getTokenText());
  return out;
}
const a = tokens(fnText("src/old.ts", "daemonEventSource")), b = tokens(fnText("src/harness.ts", "daemonEventSource"));
const strip = (x) => { const y = [...x]; // trailing comma in params allowed by formatter
  return y; };
console.log(a.length, b.length, JSON.stringify(a) === JSON.stringify(b));
for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) { console.log(i, a.slice(i-3, i+3), b.slice(i-3, i+3)); break; }
