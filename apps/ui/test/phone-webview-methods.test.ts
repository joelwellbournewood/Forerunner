/**
 * A01 merge, Android emulator run 48430368735: the phone's Remote screen showed
 * "clause.replace(...).replaceAll is not a function" and never drew its change card. The
 * Android test image's WebView is Chrome 83 (Android 11; the app's minSdk is 29, Android 10),
 * and String.prototype.replaceAll arrived in Chrome 85. Vite's build target only rewrites
 * syntax, never library methods, and the unit suites run in a current Node, so nothing before
 * the emulator saw it.
 *
 * This walks every module the phone app reaches from MobileApp.tsx (relative imports and
 * workspace packages, value imports only) and fails on a call to a built-in method a Chrome 83
 * WebView does not have, naming the file and line.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, toPosix } from "@forerunner/platform/paths";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..", "..", "..");
const PHONE_ENTRY = join(ROOT, "apps", "ui", "src", "mobile", "MobileApp.tsx");

/** Built-ins newer than Chrome 83, with the Chrome version that added each. */
const NEWER_THAN_CHROME_83: { name: string; re: RegExp }[] = [
  { name: "String.prototype.replaceAll (Chrome 85)", re: /\.replaceAll\(/ },
  { name: "Promise.any (Chrome 85)", re: /\bPromise\.any\(/ },
  { name: "Array.prototype.at / String.prototype.at (Chrome 92)", re: /\.at\(\s*-?\d/ },
  { name: "Object.hasOwn (Chrome 93)", re: /\bObject\.hasOwn\(/ },
  { name: "structuredClone (Chrome 98)", re: /\bstructuredClone\(/ },
  { name: "Array.prototype.findLast / findLastIndex (Chrome 97)", re: /\.findLast(Index)?\(/ },
  {
    name: "Array.prototype.toSorted / toReversed / toSpliced (Chrome 110)",
    re: /\.to(Sorted|Reversed|Spliced)\(/,
  },
];

function repoPath(file: string): string {
  return toPosix(relative(ROOT, file));
}

/** The source without comments, so a comment naming a method is not a call. */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

/** The specifiers a file imports for its values (no `import type`, no dynamic import). */
function valueImports(src: string): string[] {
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

function resolvePackage(spec: string): string | null {
  const m = /^@forerunner\/([^/]+)(?:\/(.+))?$/.exec(spec);
  if (!m) return null;
  const dir = join(ROOT, "packages", m[1] as string, "src");
  return resolveFile(m[2] ? join(dir, m[2]) : join(dir, "index"));
}

/** Every file the phone app reaches from its entry. */
function phoneFiles(entry: string): string[] {
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length > 0) {
    const file = stack.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    for (const spec of valueImports(code(file))) {
      const next = spec.startsWith(".")
        ? resolveFile(resolve(dirname(file), spec))
        : resolvePackage(spec);
      if (next) stack.push(next);
    }
  }
  return [...seen];
}

/** "file:line: method" for each call to a method a Chrome 83 WebView lacks. */
function newerMethodCalls(files: string[]): string[] {
  const found: string[] = [];
  for (const file of files) {
    code(file)
      .split("\n")
      .forEach((line, i) => {
        for (const m of NEWER_THAN_CHROME_83)
          if (m.re.test(line)) found.push(`${repoPath(file)}:${i + 1}: ${m.name}`);
      });
  }
  return found;
}

describe("the phone app calls no built-in its oldest WebView lacks (A01 merge, Android run 48430368735)", () => {
  it("no module the phone reaches calls a method newer than Chrome 83", () => {
    expect(newerMethodCalls(phoneFiles(PHONE_ENTRY))).toEqual([]);
  });

  it("the walk reaches the Remote screen's sentence reader (the check itself)", () => {
    const files = phoneFiles(PHONE_ENTRY).map(repoPath);
    expect(files).toContain("apps/ui/src/mobile/intent.ts");
    expect(files.length).toBeGreaterThan(10);
  });

  it("the scan finds such a call where there is one (the check itself)", () => {
    const sample = join(ROOT, "apps", "ui", "src", "components", "RichText.tsx");
    expect(newerMethodCalls([sample]).join("\n")).toMatch(
      /RichText\.tsx:\d+: Array\.prototype\.at/,
    );
  });
});
