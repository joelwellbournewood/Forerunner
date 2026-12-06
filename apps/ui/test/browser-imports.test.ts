/**
 * d1109-run-visible (found on the bench walk): the app the person opens is the browser build,
 * and a value import from the runtime package that reaches a Node module ("node:crypto" through
 * task-words.ts) makes Vite externalize it and the whole page throws at load ("Module
 * "node:crypto" has been externalized for browser compatibility"): a blank window. The unit
 * suite runs in Node, so it never saw it. This walks every value import the UI makes into the
 * workspace's packages, through their own relative imports, and fails on any Node built-in it
 * reaches, naming the chain.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import { win32 } from "node:path"; // path-ok: path.win32 names files as Windows does, on any platform (the platform module has no win32 form)
import { dirname, join, relative, resolve, toPosix } from "@forerunner/platform/paths";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..", "..", "..");
const UI_SRC = join(ROOT, "apps", "ui", "src");
const BUILTINS = new Set(builtinModules);

type Relative = (from: string, to: string) => string;

/**
 * A file as the chains name it: its path from the repository root with "/", whatever the
 * platform's separator (W8i-win-pathsep: on Windows `relative` gives "packages\state\...", and the
 * case comparing it with "packages/state/src/db/sqlite.ts" failed there only). `rel` is the
 * platform's unless a case asks for Windows' own.
 */
function repoPath(file: string, rel: Relative = relative): string {
  return toPosix(rel(ROOT, file));
}

function filesOf(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...filesOf(p));
    else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) out.push(p);
  }
  return out;
}

/** The specifiers a file imports for its values (no `import type`, no dynamic import). */
function valueImports(file: string): string[] {
  const src = readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  const out: string[] = [];
  const re = /(?:^|[;\n])\s*(import|export)\s+(type\s+)?(?:[^;'"]*?\s+from\s+)?["']([^"']+)["']/g;
  for (const m of src.matchAll(re)) if (!m[2]) out.push(m[3] as string);
  return out;
}

function resolveFile(base: string): string | null {
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")])
    if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}

/** A workspace package's file (`@forerunner/x` → src/index.ts, `@forerunner/x/y` → src/y.ts). */
function resolvePackage(spec: string): string | null {
  const m = /^@forerunner\/([^/]+)(?:\/(.+))?$/.exec(spec);
  if (!m) return null;
  const dir = join(ROOT, "packages", m[1] as string, "src");
  return resolveFile(m[2] ? join(dir, m[2]) : join(dir, "index"));
}

/** The first chain from `file` to a Node built-in, or null. */
function nodeChain(file: string, seen: Set<string>, trail: string[]): string[] | null {
  if (seen.has(file)) return null;
  seen.add(file);
  for (const spec of valueImports(file)) {
    const bare = spec.replace(/^node:/, "");
    if (spec.startsWith("node:") || BUILTINS.has(bare.split("/")[0] as string))
      return [...trail, repoPath(file), spec];
    const next = spec.startsWith(".")
      ? resolveFile(resolve(dirname(file), spec))
      : resolvePackage(spec);
    if (!next) continue;
    const chain = nodeChain(next, seen, [...trail, repoPath(file)]);
    if (chain) return chain;
  }
  return null;
}

describe("the browser build reaches no Node module (d1109-run-visible)", () => {
  it("every value import of a workspace package from apps/ui/src stays browser-safe", () => {
    const found: string[] = [];
    for (const file of filesOf(UI_SRC)) {
      for (const spec of valueImports(file)) {
        if (!spec.startsWith("@forerunner/")) continue;
        const target = resolvePackage(spec);
        if (!target) continue;
        const chain = nodeChain(target, new Set(), [`${repoPath(file)} (${spec})`]);
        if (chain) found.push(chain.join(" -> "));
      }
    }
    expect(found).toEqual([]);
  });

  it("the walk finds a Node module where there is one (the check itself)", () => {
    const chain = nodeChain(
      join(ROOT, "packages", "runtime", "src", "daemon", "task-words.ts"),
      new Set(),
      [],
    );
    expect(chain?.at(-1)).toMatch(/^(node:)?[a-z_]+/);
  });
});

/**
 * w8i-redo-minor-b, wave 8 (W8i-tc-uiguard): the UI's screen tests run in jsdom, and Vite there
 * refuses any Node built-in it is asked to bundle, a dynamic `import("node:sqlite")` included:
 * "Cannot bundle built-in module "node:sqlite" imported from packages/state/src/db/sqlite.ts",
 * and every case in the file fails. It happened twice in w8i-tests-carried, when a runtime module
 * the fake daemon imports (estimates/model.ts, request-words.ts) gained a value import from
 * @forerunner/state's index or a module that pulls it in. The test files that run in Node
 * (`@vitest-environment node`: the real daemon's) may reach it; no jsdom one may.
 */
const UI_TEST = join(ROOT, "apps", "ui", "test");

/** Value imports, re-exports and dynamic imports (Vite bundles all three for jsdom). */
function bundledImports(file: string): string[] {
  const src = readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  const out = valueImports(file);
  for (const m of src.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) out.push(m[1] as string);
  return out;
}

/** The first chain from `file` to node:sqlite, or null; `known` remembers files without one. */
function sqliteChain(
  file: string,
  known: Set<string>,
  trail: string[],
  rel: Relative = relative,
): string[] | null {
  if (known.has(file)) return null;
  known.add(file);
  const here = [...trail, repoPath(file, rel)];
  for (const spec of bundledImports(file)) {
    if (spec === "node:sqlite" || spec === "sqlite") return [...here, spec];
    const next = spec.startsWith(".")
      ? resolveFile(resolve(dirname(file), spec))
      : resolvePackage(spec);
    if (!next) continue;
    const chain = sqliteChain(next, known, here, rel);
    if (chain) return chain;
  }
  return null;
}

/**
 * The UI's test files that run in jsdom (the config's environment): every one that does not name
 * node. The pragma is read as vitest reads it: the first `@vitest-environment` (or
 * `@jest-environment`) in the file names the environment, so a later mention of
 * "@vitest-environment node" (in a comment, a string) does not make a jsdom file a node one.
 */
function jsdomTestFiles(): string[] {
  return filesOf(UI_TEST).filter((f) => {
    if (!/\.test\.tsx?$/.test(f)) return false;
    const env = /@(?:vitest|jest)-environment\s+([\w-]+)/.exec(readFileSync(f, "utf8"))?.[1];
    return env !== "node";
  });
}

describe("w8i-redo-minor-b, wave 8: no jsdom test reaches node:sqlite (W8i-tc-uiguard)", () => {
  it("every jsdom test file of apps/ui, through the fake daemon and the runtime modules it imports, stays clear of node:sqlite", () => {
    const files = jsdomTestFiles();
    expect(files.length).toBeGreaterThan(50);
    const found: string[] = [];
    // One walk for all: a file reached once without node:sqlite is not walked again.
    const known = new Set<string>();
    for (const file of files) {
      const chain = sqliteChain(file, known, []);
      if (chain) found.push(chain.join(" -> "));
    }
    expect(found).toEqual([]);
  });

  it("the walk finds node:sqlite where there is one: through @forerunner/state's index, a dynamic import included (the check itself)", () => {
    const state = resolvePackage("@forerunner/state");
    expect(state).not.toBeNull();
    const chain = sqliteChain(state as string, new Set(), []);
    expect(chain?.at(-1)).toBe("node:sqlite");
    expect(chain?.at(-2)).toBe("packages/state/src/db/sqlite.ts");
    // The real daemon's files run in Node and are not walked: none of them, now that its cases
    // are split by topic into real-daemon-*.test.ts (W8j-ci-uiwinsplit), and there are such files.
    const realDaemon = /real-daemon[^/\\]*\.test\.ts$/;
    expect(filesOf(UI_TEST).filter((f) => realDaemon.test(f)).length).toBeGreaterThanOrEqual(8);
    expect(jsdomTestFiles().filter((f) => realDaemon.test(f))).toEqual([]);
  });

  it("the same walk on Windows, where relative() gives '\\': the chain still ends at packages/state/src/db/sqlite.ts then node:sqlite (W8i-win-pathsep)", () => {
    // Desktop app run 47200440610 (windows-latest): the case above got 'packages\state\src\db\sqlite.ts'
    // before the walk named files with "/". Windows' relative gives "\" on this machine too:
    expect(win32.relative(ROOT, join(ROOT, "packages", "state"))).toBe("packages\\state");
    const state = resolvePackage("@forerunner/state") as string;
    const chain = sqliteChain(state, new Set(), [], win32.relative);
    expect(chain?.at(-1)).toBe("node:sqlite");
    expect(chain?.at(-2)).toBe("packages/state/src/db/sqlite.ts");
    expect(chain?.filter((name) => name.includes("\\"))).toEqual([]);
  });
});
