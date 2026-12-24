import { describe, expect, it } from "vitest";
import {
  apart,
  type BesideTask,
  expectedFiles,
  plannedTogether,
  sideBySideOf,
} from "../src/session/beside.ts";

const t = (id: string, files: string[] | null, depends_on: string[] = []): BesideTask => ({
  ...{ id, depends_on },
  files: files && expectedFiles(files),
});
const why = (a: BesideTask, b: BesideTask, ...more: BesideTask[]) =>
  apart(a, b, new Map([a, b, ...more].map((x) => [x.id, x])));

describe("which tasks may work side by side (ADR 0136)", () => {
  it("different files and neither needs the other: together", () => {
    expect(why(t("a", ["about.html"]), t("b", ["menu.html", "css/menu.css"]))).toBeNull();
    // A name that only begins the same is another file.
    expect(why(t("a", ["src/menu"]), t("b", ["src/menu-card.ts"]))).toBeNull();
  });
  it("one needs the other, directly or through a third: one after the other", () => {
    expect(why(t("a", ["a"]), t("b", ["b"], ["a"]))).toBe("needs");
    expect(why(t("c", ["c"], ["b"]), t("a", ["a"]), t("b", ["b"], ["a"]))).toBe("needs");
  });
  it("the same file, a folder that holds it, another case, the whole project", () => {
    expect(why(t("a", ["index.html"]), t("b", ["./index.html"]))).toBe("same_files");
    expect(why(t("a", ["src/"]), t("b", ["src\\a.ts"]))).toBe("same_files");
    expect(why(t("a", ["src/**/*.ts"]), t("b", ["src/x/a.css"]))).toBe("same_files");
    expect(why(t("a", ["Readme.md"]), t("b", ["README.md"]))).toBe("same_files");
    expect(why(t("a", ["*.html"]), t("b", ["css/a.css"]))).toBe("same_files");
    expect(why(t("a", ["../other"]), t("b", ["b"]))).toBe("same_files");
  });
  it("two that add packages share the lock file, though each names another one", () => {
    expect(why(t("a", ["package.json"]), t("b", ["pnpm-lock.yaml", "b"]))).toBe("same_files");
  });
  it("nobody said which files, or it puts something online: alone", () => {
    expect(why(t("a", null), t("b", ["b"]))).toBe("not_named");
    expect(why(t("a", []), t("b", ["b"]))).toBe("not_named");
    expect(why({ ...t("a", ["a"]), specialist: "ops-deploy" }, t("b", ["b"]))).toBe("alone");
  });
  it("a plan's groups: what fits goes together, at most the project's number at once", () => {
    const plan = [
      t("shell", ["index.html"]),
      t("about", ["about.html"], ["shell"]),
      t("menu", ["menu.html"], ["shell"]),
      t("map", ["map.html"], ["shell"]),
      t("check", null, ["about", "menu"]),
    ];
    expect(plannedTogether(plan, 3)).toEqual([["shell"], ["about", "menu", "map"], ["check"]]);
    expect(plannedTogether(plan, 2)).toEqual([["shell"], ["about", "menu"], ["map"], ["check"]]);
    expect(plannedTogether(plan, 1)).toHaveLength(5);
  });
  it("the project's number: two unless said, never more than three", () => {
    expect([sideBySideOf({}), sideBySideOf({ side_by_side: 1 })]).toEqual([2, 1]);
    expect([sideBySideOf({ side_by_side: 9 }), sideBySideOf({ side_by_side: 0 })]).toEqual([3, 2]);
  });
});
