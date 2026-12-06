// For each top-level statement of a test file: the top-level bindings it references (imports and
// top-level declarations), resolved by TypeScript's checker so a local of the same name is not
// counted. Writes <out.json>: { imports: {name: {spec, kind, imported, typeOnly}}, decls: {name:
// stmtIndex}, stmts: [{index, kind, from, end, names, callee, title, uses: [names]}] }.
// Usage: node deps.cjs <file> <out.json>
const ts = require("/tmp/frbench/wt-sk-stopfix/node_modules/typescript");
const fs = require("node:fs");
const [file, out] = process.argv.slice(2);
const text = fs.readFileSync(file, "utf8");
const host = ts.createCompilerHost({ noResolve: true, noLib: true, allowJs: false });
const orig = host.getSourceFile;
host.getSourceFile = (name, lang) =>
  name === file ? ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS) : undefined;
host.fileExists = (name) => name === file;
const program = ts.createProgram([file], { noResolve: true, noLib: true, types: [] }, host);
const sf = program.getSourceFile(file);
const checker = program.getTypeChecker();
const line = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;

// Top-level bindings.
const imports = {};
const decls = {};
const declNodes = new Map(); // declaration node -> name
sf.statements.forEach((st, index) => {
  if (ts.isImportDeclaration(st)) {
    const spec = st.moduleSpecifier.text;
    const clause = st.importClause;
    if (!clause) return;
    const typeOnlyDecl = !!clause.isTypeOnly;
    if (clause.name) {
      imports[clause.name.text] = { spec, kind: "default", typeOnly: typeOnlyDecl };
      declNodes.set(clause, clause.name.text);
    }
    const nb = clause.namedBindings;
    if (nb && ts.isNamespaceImport(nb)) {
      imports[nb.name.text] = { spec, kind: "namespace", typeOnly: typeOnlyDecl };
      declNodes.set(nb, nb.name.text);
    } else if (nb) {
      for (const el of nb.elements) {
        imports[el.name.text] = {
          spec,
          kind: "named",
          imported: el.propertyName ? el.propertyName.text : el.name.text,
          typeOnly: typeOnlyDecl || el.isTypeOnly,
        };
        declNodes.set(el, el.name.text);
      }
    }
    return;
  }
  const add = (n, name) => {
    decls[name] = index;
    declNodes.set(n, name);
  };
  if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st) ||
       ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st)) && st.name) add(st, st.name.text);
  if (ts.isVariableStatement(st)) {
    const walk = (n) => {
      if (ts.isIdentifier(n)) add(n.parent, n.text);
      else for (const e of n.elements) if (!ts.isOmittedExpression(e)) walk(e.name);
    };
    for (const d of st.declarationList.declarations) walk(d.name);
  }
});

function topName(symbol) {
  if (!symbol) return null;
  for (const d of symbol.declarations ?? []) {
    if (declNodes.has(d)) return declNodes.get(d);
  }
  return null;
}

const stmts = [];
sf.statements.forEach((st, index) => {
  if (ts.isImportDeclaration(st)) return;
  const uses = new Set();
  const visit = (n) => {
    if (ts.isIdentifier(n)) {
      let sym = checker.getSymbolAtLocation(n);
      if (n.parent && ts.isShorthandPropertyAssignment(n.parent) && n.parent.name === n)
        sym = checker.getShorthandAssignmentValueSymbol(n.parent);
      const name = topName(sym);
      if (name) uses.add(name);
    }
    ts.forEachChild(n, visit);
  };
  visit(st);
  const entry = {
    index,
    kind: ts.SyntaxKind[st.kind],
    from: line(st.getFullStart()),
    start: line(st.getStart(sf)),
    end: line(st.getEnd()),
    fullStart: st.getFullStart(),
    endPos: st.getEnd(),
  };
  if (ts.isExpressionStatement(st) && ts.isCallExpression(st.expression)) {
    entry.callee = st.expression.expression.getText(sf);
    const first = st.expression.arguments[0];
    if (first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) entry.title = first.text;
    else if (first) entry.title = first.getText(sf);
  }
  // Names the statement declares (to drop self-use).
  const own = Object.entries(decls).filter(([, i]) => i === index).map(([n]) => n);
  entry.names = own;
  entry.uses = [...uses].filter((u) => !own.includes(u)).sort();
  stmts.push(entry);
});
fs.writeFileSync(out, JSON.stringify({ imports, decls, stmts }, null, 1));
console.log(`imports ${Object.keys(imports).length}, decls ${Object.keys(decls).length}, stmts ${stmts.length}`);
