import { SAME_WORK_REASON } from "@forerunner/runtime/loop/status-board-words";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { EventSourceLike, StreamOptions } from "../src/api/sse.ts";
import { createHarness, type Harness, renderApp } from "./helpers.tsx";

/** The daemon's `/events` stream from the fake daemon's listeners, open at once. */
function liveEvents(harness: Harness): StreamOptions {
  const factory = (_url: string): EventSourceLike => {
    const listeners = new Map<string, Array<(ev: MessageEvent) => void>>();
    const fromDaemon = (event: string, data: unknown) => {
      for (const l of listeners.get(event) ?? []) l({ data: JSON.stringify(data) } as MessageEvent);
    };
    const es: EventSourceLike & { readyState: number } = {
      readyState: 0,
      onerror: null,
      onopen: null,
      addEventListener(type, listener) {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
      close() {
        es.readyState = 2;
        harness.daemon.state.listeners.delete(fromDaemon);
      },
    };
    harness.daemon.state.listeners.add(fromDaemon);
    queueMicrotask(() => {
      es.readyState = 1;
      es.onopen?.(new Event("open"));
    });
    return es;
  };
  return { eventSource: factory, setTimer: () => 0, clearTimer: () => {} };
}

/**
 * w8f-feed-tail, wave 8: the 'On GitHub' block and what the other person's Forerunner holds,
 * on the screens the person uses (the fake daemon answers as the daemon does).
 */

const rowOf = async (id: string) =>
  (await screen.findAllByTestId("task-row")).find(
    (r) => r.getAttribute("data-task-id") === id,
  ) as HTMLElement;

/** One ready task (task_3) of proj_atlas; nothing else open. */
function oneReady(reason: string) {
  const harness = createHarness();
  harness.daemon.state.requests = harness.daemon.state.requests.filter(
    (r) => r.projectId !== "proj_atlas",
  );
  harness.daemon.state.sessions = harness.daemon.state.sessions.filter(
    (x) => x.projectId !== "proj_atlas" || !["planned", "running", "paused"].includes(x.status),
  );
  for (const t of harness.daemon.state.tasks.filter((x) => x.projectId === "proj_atlas")) {
    t.status = t.id === "task_3" ? "ready" : "done";
    t.dependsOn = [];
    t.riskTier = 1;
    if (t.id === "task_3") t.reason = reason;
  }
  const title = harness.daemon.state.tasks.find((t) => t.id === "task_3")?.title ?? "";
  return { harness, title };
}

/**
 * W8g-ghw2-lapsed (never cut: a false sentence the person reads): while the last status read
 * could not reach GitHub, a task whose wait is kept on it says that wait on its row, in its
 * drawer and in the Overview's Next, without a login or a number, never "Ready" with Pause.
 */
describe("w8f-feed-tail, wave 8: a kept wait while GitHub cannot be read (W8g-ghw2-lapsed)", () => {
  const CASES = [
    [
      "the same work",
      SAME_WORK_REASON,
      (t: string) =>
        `"${t}" waits for another Forerunner's pull request, which does the same work.`,
    ],
    [
      "the other's files",
      "Needs index.html from another Forerunner's pull request that waits for Merge.",
      (t: string) => `"${t}" waits for another Forerunner's pull request to be merged.`,
    ],
  ] as const;
  for (const [what, reason, sentence] of CASES) {
    it(`${what}: the row reads 'Waits for another Forerunner's pull request' with no Pause, the drawer and Next say the wait; a read that works again gives 'Ready'`, async () => {
      const user = userEvent.setup();
      const { harness, title } = oneReady(reason);
      harness.daemon.state.githubReadFailed = { proj_atlas: true };
      renderApp("/projects/proj_atlas/tasks", harness);
      const row = await rowOf("task_3");
      expect(row.getAttribute("data-status")).toBe("held");
      expect(within(row).getByTestId("task-status")).toHaveTextContent(
        "Waits for another Forerunner's pull request",
      );
      expect(within(row).queryByTestId("action-pause")).toBeNull();
      await user.click(within(row).getByTestId("task-title"));
      const drawer = await screen.findByTestId("task-drawer");
      expect(within(drawer).getByTestId("task-drawer-body")).toHaveTextContent(sentence(title));
      expect(drawer.textContent ?? "").not.toMatch(/next Start|Ready to run/);
      const summary = await harness.client.projectSummary("proj_atlas");
      expect(summary.next).toEqual([sentence(title)]);
      // GitHub answers again (the mark is cleared): the task is ready, as a Start would run it.
      delete harness.daemon.state.githubReadFailed;
      expect((await harness.client.projectSummary("proj_atlas")).next).toEqual([
        `"${title}": Ready`,
      ]);
    });
  }
});

/**
 * W8e-left-57 (W8-feed-4's acceptance): one feed frame (the daemon's `project.changed` after its
 * read of GitHub changed) brings the other people's pull requests to the open Overview without
 * a reload or a remount: the 'On GitHub' block reads again, and so do the pull request rows
 * (`ON_GITHUB_CHANGED`), so carol's pull request (her Forerunner writes no status comment) is
 * listed under "carol's pull requests".
 */
describe("w8f-feed-tail, wave 8: the Overview's rows follow one feed frame (W8e-left-57)", () => {
  it("ada's line in the block and carol's pull request row appear after one project.changed frame, on the same mounted page", async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = { waiting: [], error: null };
    harness.daemon.state.onGitHub = { proj_atlas: { writers: [], readLine: null } };
    renderApp("/projects/proj_atlas/summary", harness, liveEvents(harness));
    const files = await screen.findByTestId("your-files");
    await waitFor(() => expect(within(files).getByTestId("prs-none")).toBeInTheDocument());
    const summary = screen.getByTestId("summary");
    expect(screen.queryByTestId("prs-other")).toBeNull();
    // GitHub changed: ada's Forerunner works on the project, and carol opened a pull request.
    harness.daemon.state.onGitHub = {
      proj_atlas: {
        writers: [
          {
            name: "ada's Forerunner",
            login: "ada",
            lapsed: null,
            lines: [
              {
                kind: "working",
                text: 'Works on "Write the about page" and holds about.md for 30 more min.',
                url: null,
              },
            ],
          },
        ],
        readLine: "Read from GitHub just now.",
      },
    };
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        {
          kind: "other" as const,
          by: "carol",
          taskId: null,
          title: "Add the contact form",
          number: 4,
          url: "https://github.test/team/shared/pull/4",
          branch: "fr/carol-4",
          review: null,
          merge: {
            state: "blocked" as const,
            canMerge: false,
            sentence: "carol's Forerunner opened #4; carol merges it.",
            first: [],
          },
        },
      ],
      error: null,
    };
    // The daemon's feed says so with one frame.
    for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    const block = await screen.findByTestId("on-github");
    expect(within(block).getByTestId("on-github-name")).toHaveTextContent("ada's Forerunner");
    const group = await screen.findByTestId("prs-other");
    expect(within(group).getByRole("heading")).toHaveTextContent(/^carol's pull requests$/);
    expect(
      within(group)
        .getAllByTestId("pr-other")
        .map((r) => r.textContent),
    ).toEqual([
      '"Add the contact form" · pull request #4Open on GitHubcarol\'s Forerunner opened #4; carol merges it.',
    ]);
    // The same page: nothing was remounted.
    expect(screen.getByTestId("summary")).toBe(summary);
  });
});

/**
 * W8e-left-60 (design §5): the person's own pull request from their other computer (the same
 * GitHub login) is under "Your other computer's pull requests" with the daemon's sentence, never
 * under their own login's name; information only, no Merge.
 */
describe("w8f-feed-tail, wave 8: your other computer's pull requests (W8e-left-60)", () => {
  it("a row marked yours is under 'Your other computer's pull requests' with 'Your other computer opened #5; merge it there.' and Open on GitHub only", async () => {
    const harness = createHarness();
    harness.daemon.state.onGitHub = { proj_atlas: { writers: [], readLine: null } };
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        {
          kind: "other" as const,
          by: "ada",
          yours: true,
          taskId: null,
          title: "Write the news page in news.md",
          number: 5,
          url: "https://github.test/team/shared/pull/5",
          branch: "fr/ada-5",
          review: null,
          merge: {
            state: "blocked" as const,
            canMerge: false,
            sentence: "Your other computer opened #5; merge it there.",
            first: [],
          },
        },
      ],
      error: null,
    };
    renderApp("/projects/proj_atlas/summary", harness);
    const group = await screen.findByTestId("prs-other");
    expect(within(group).getByRole("heading")).toHaveTextContent(
      /^Your other computer's pull requests$/,
    );
    expect(within(group).getByTestId("pr-other-sentence")).toHaveTextContent(
      "Your other computer opened #5; merge it there.",
    );
    expect(within(group).queryByRole("button")).toBeNull();
    expect(group.textContent).not.toMatch(/ada's/);
  });
});

/**
 * fixup-w8f-feed-tail (W8e-left-60's sibling, design §5: "you" only for the person looking): a
 * task the person's other computer's pull request holds (the daemon's `HeldByOther.yours`) says
 * so on its Tasks row, in its drawer, in Next and in the header, never "ada's pull request" on
 * Ada's own screen. The fake daemon answers with the daemon's own words functions.
 */
describe("w8f-feed-tail, wave 8 (fixup): a task your other computer's pull request holds (W8e-left-60's sibling)", () => {
  it("the row reads 'Waits for your other computer's pull request #5' with no Pause; the drawer, Next and the header say the same wait", async () => {
    const user = userEvent.setup();
    const { harness, title } = oneReady(SAME_WORK_REASON);
    harness.daemon.state.heldByOthers = { proj_atlas: { task_3: "ada" } };
    harness.daemon.state.heldWhy = {
      proj_atlas: { task_3: { login: "ada", why: "same_work", number: 5, yours: true } },
    };
    const said = `"${title}" waits for your other computer's pull request #5, which does the same work.`;
    renderApp("/projects/proj_atlas/tasks", harness);
    expect(await screen.findByTestId("project-status")).toHaveTextContent(
      "Ready: 1 task waits for your other computer's pull request #5",
    );
    const row = await rowOf("task_3");
    expect(row.getAttribute("data-status")).toBe("held");
    expect(within(row).getByTestId("task-status")).toHaveTextContent(
      "Waits for your other computer's pull request #5",
    );
    expect(within(row).queryByTestId("action-pause")).toBeNull();
    await user.click(within(row).getByTestId("task-title"));
    const drawer = await screen.findByTestId("task-drawer");
    expect(within(drawer).getByTestId("task-drawer-body")).toHaveTextContent(said);
    expect((await harness.client.projectSummary("proj_atlas")).next).toEqual([said]);
    expect((await harness.client.startCheck("proj_atlas")).blocked?.sentence).toBe(said);
    expect(document.body.textContent ?? "").not.toMatch(/ada's pull request|ada's Forerunner/);
  });
});
