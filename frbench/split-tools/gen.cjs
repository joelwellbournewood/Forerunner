// Splits apps/ui/test/real-daemon.test.ts into a helper module and several test files.
// Every top-level describe is copied verbatim (its leading comments included) into the file the
// plan names, in the old file's order; every top-level helper is copied verbatim into the harness
// with `export ` put before it; each file imports only what it uses, from the same modules.
// Usage: node gen.cjs <old.ts> <deps.json> <plan.json> <outDir>
const fs = require("node:fs");
const path = require("node:path");
const [oldFile, depsFile, planFile, outDir] = process.argv.slice(2);
const text = fs.readFileSync(oldFile, "utf8");
const deps = JSON.parse(fs.readFileSync(depsFile, "utf8"));
const plan = JSON.parse(fs.readFileSync(planFile, "utf8"));
const HARNESS = plan.harness; // e.g. "real-daemon-harness.ts"
const { imports, decls } = deps;
const stmts = deps.stmts;
const byIndex = new Map(stmts.map((s) => [s.index, s]));

// Import declarations' order in the old file (by module specifier, first appearance).
const specOrder = [];
for (const name of Object.keys(imports)) {
  const spec = imports[name].spec;
  if (!specOrder.includes(spec)) specOrder.push(spec);
}

// The file comment: the leading comment of the first statement after the imports.
const first = stmts[0];
const firstLeading = text.slice(first.fullStart, text.indexOf("const REGISTRY", first.fullStart));
const FILE_COMMENT = firstLeading.trim();
if (!FILE_COMMENT.startsWith("/**") || !FILE_COMMENT.endsWith("*/")) throw new Error("file comment?");

// Statement text with its leading comments, leading blank lines dropped.
function withLeading(s) {
  const raw = text.slice(s.fullStart, s.endPos);
  return raw.replace(/^\s*\n/, "");
}

function importLines(names, harnessNames) {
  const bySpec = new Map();
  for (const n of names) {
    const im = imports[n];
    if (!im) continue;
    if (!bySpec.has(im.spec)) bySpec.set(im.spec, []);
    bySpec.get(im.spec).push(n);
  }
  const lines = [];
  for (const spec of specOrder) {
    const ns = bySpec.get(spec);
    if (!ns) continue;
    const defaults = ns.filter((n) => imports[n].kind === "default");
    const spaces = ns.filter((n) => imports[n].kind === "namespace");
    const named = ns.filter((n) => imports[n].kind === "named");
    for (const d of defaults) lines.push(`import ${d} from "${spec}";`);
    for (const d of spaces) lines.push(`import * as ${d} from "${spec}";`);
    if (named.length) {
      const allType = named.every((n) => imports[n].typeOnly);
      const parts = named
        .map((n) => {
          const im = imports[n];
          const base = im.imported === n ? n : `${im.imported} as ${n}`;
          return !allType && im.typeOnly ? `type ${base}` : base;
        })
        .sort((a, b) => a.replace(/^type /, "").localeCompare(b.replace(/^type /, "")));
      lines.push(`import ${allType ? "type " : ""}{ ${parts.join(", ")} } from "${spec}";`);
    }
  }
  if (harnessNames.length) {
    const typeKinds = new Set(["InterfaceDeclaration", "TypeAliasDeclaration"]);
    const allType = harnessNames.every((n) => typeKinds.has(byIndex.get(decls[n]).kind));
    const parts = harnessNames
      .map((n) => (!allType && typeKinds.has(byIndex.get(decls[n]).kind) ? `type ${n}` : n))
      .sort((a, b) => a.replace(/^type /, "").localeCompare(b.replace(/^type /, "")));
    lines.push(`import ${allType ? "type " : ""}{ ${parts.join(", ")} } from "./${HARNESS}";`);
  }
  return lines.join("\n");
}

// The harness: every top-level statement that is not a describe.
const helpers = stmts.filter((s) => s.callee !== "describe");
const helperNames = new Set(helpers.flatMap((s) => s.names));
const harnessUses = new Set(helpers.flatMap((s) => s.uses).filter((u) => imports[u]));
const harnessBody = helpers
  .map((s) => {
    let t = s === first ? text.slice(text.indexOf("const REGISTRY", s.fullStart), s.endPos) : withLeading(s);
    // `export ` before the declaration keyword (after its comments).
    const m = t.match(/^((?:\s*(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)\s*)*)((?:async\s+)?(?:const|let|function|class|interface|type)\b)/);
    if (!m) throw new Error(`no declaration keyword in helper ${s.names}`);
    return `${m[1]}export ${t.slice(m[1].length)}`;
  })
  .join("\n\n");
const harnessHeader = plan.harnessHeader.join("\n");
const harness = `${harnessHeader}\n${importLines([...harnessUses], [])}\n\n${harnessBody}\n`;
fs.writeFileSync(path.join(outDir, HARNESS), harness);

// The test files.
const describes = stmts.filter((s) => s.callee === "describe");
const placed = new Map();
for (const f of plan.files) {
  for (const i of f.describes) {
    if (placed.has(i)) throw new Error(`describe ${i} placed twice`);
    placed.set(i, f.name);
  }
}
describes.forEach((s, i) => {
  if (!placed.has(i)) throw new Error(`describe ${i} (${s.title}) not placed`);
});
for (const f of plan.files) {
  const mine = [...f.describes].sort((a, b) => a - b).map((i) => describes[i]);
  const uses = new Set(mine.flatMap((s) => s.uses));
  const fromImports = [...uses].filter((u) => imports[u]);
  const fromHarness = [...uses].filter((u) => helperNames.has(u));
  const body = mine.map((s) => withLeading(s)).join("\n\n");
  const header = [
    "// @vitest-environment node",
    importLines(fromImports, fromHarness),
    "",
    FILE_COMMENT.replace(/\n \*\/$/, `\n *\n${f.comment.map((l) => ` * ${l}`.trimEnd()).join("\n")}\n */`),
  ].join("\n");
  fs.writeFileSync(path.join(outDir, f.name), `${header}\n\n${body}\n`);
}
console.log(`harness: ${helpers.length} helpers; files: ${plan.files.length}; describes: ${describes.length}`);
