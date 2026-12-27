import { describe, expect, it } from "vitest";
import { emptyRunFold, foldRunEvents, othersAtWork, runWhat } from "../src/daemon/run-words.ts";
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
    for (const other of [
      ...["src/./index.html", "src//index.html", "./src/index.html", "src/index.html (header)"],
      "/home/ada/shop/src/index.html",
    ])
      expect(why(t("a", [other]), t("b", ["src/index.html"])), other).toBe("same_files");
    expect(why(t("a", ["B\u00fcro.html"]), t("b", ["Bu\u0308ro.html"]))).toBe("same_files");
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

describe("what the person reads while more than one works", () => {
  const ev = (seq: number, type: string, payload: Record<string, unknown> = {}) => ({
    ...{ seq, type, payload },
  });
  const said = (...events: ReturnType<typeof ev>[]) => {
    const f = foldRunEvents(emptyRunFold(), events);
    return runWhat({
      ...{ state: f.phase, taskTitle: f.taskTitle, specialist: f.specialist },
      others: othersAtWork(f),
    });
  };
  const a = ev(1, "task.started", { taskId: "a", title: "About", specialist: "writer" });
  const b = ev(2, "task.started", { taskId: "b", title: "Menu", specialist: "coder" });
  it("the bar names both, then the one left, also while the critic checks the first", () => {
    expect(said(a)).toBe('the writer works on "About"');
    expect(said(a, b)).toBe('2 agents work on "Menu" and "About"');
    const checked = ev(3, "task.finished", { taskId: "a", title: "About", review: true });
    expect(said(a, b, checked)).toBe('the critic checks "About", an agent works on "Menu"');
    const verdict = ev(4, "critic.verdict", { taskId: "a" });
    expect(said(a, b, checked, verdict)).toBe('the coder works on "Menu"');
    expect(said(a, b, checked, verdict, ev(5, "task.clash", { taskId: "b" }))).toBe(
      "picks the next task",
    );
    // The one the bar names ends first, with no review.
    expect(said(a, b, ev(3, "task.finished", { taskId: "b" }))).toBe('the writer works on "About"');
    // The one that was told to wrap up is the one the bar names; a review goes on being said.
    const told = ev(3, "task.step", {
      taskId: "a",
      text: "Told the writer to wrap up: $0.10 left.",
    });
    expect(said(a, b, told)).toBe('wraps up "About" at its budget, an agent works on "Menu"');
    expect(
      said(a, ev(2, "task.finished", { taskId: "a", title: "About", review: true }), {
        ...b,
        seq: 3,
      }),
    ).toBe('the critic checks "About", an agent works on "Menu"');
  });
});
