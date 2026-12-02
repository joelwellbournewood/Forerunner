import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createHarness, renderApp } from "./helpers.tsx";

/**
 * w8-github-feed, wave 8 (W8-feed-1, -7, L4i-left-10): the Overview's 'On GitHub' block shows the
 * other Forerunner's lines in the daemon's words, with Open on GitHub only (no Merge, no Stop, no
 * page of this app); PeersSection names tasks by title, never by id or raw state.
 */
describe("w8-github-feed, wave 8: the 'On GitHub' block", () => {
  it("names ada's Forerunner, says what it works on and holds 'for 30 more min' (w8f-feed-tail, W8e-left-64), lists its pull request waiting for her Merge with Open on GitHub only", async () => {
    const harness = createHarness();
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
              {
                kind: "waiting",
                text: '#3 "Build the skeleton" waits for ada to merge it.',
                url: "https://github.test/team/shared/pull/3",
              },
            ],
          },
        ],
        readLine: "Read from GitHub just now.",
      },
    };
    renderApp("/projects/proj_atlas/summary", harness);
    const block = await screen.findByTestId("on-github");
    expect(within(block).getByTestId("on-github-name")).toHaveTextContent("ada's Forerunner");
    const lines = within(block).getAllByTestId("on-github-line");
    expect(lines.map((l) => l.textContent)).toEqual([
      'Works on "Write the about page" and holds about.md for 30 more min.',
      '#3 "Build the skeleton" waits for ada to merge it.Open on GitHub',
    ]);
    expect(within(block).getByTestId("on-github-open")).toHaveAttribute(
      "href",
      "https://github.test/team/shared/pull/3",
    );
    // Information only: no Merge, no Stop, no "you".
    expect(within(block).queryByRole("button")).toBeNull();
    expect(block.textContent).not.toMatch(/\byou\b|Merge\b(?! it)|Stop/);
    expect(within(block).getByTestId("on-github-read")).toHaveTextContent(
      "Read from GitHub just now.",
    );
  });

  it("shows nothing when no other Forerunner works on the project", async () => {
    renderApp("/projects/proj_atlas/summary", createHarness());
    await screen.findByTestId("summary");
    await waitFor(() => expect(screen.queryByTestId("on-github")).toBeNull());
  });

  it("W8-feed-7: Peers names a task by its title and its state in words, never its id", async () => {
    renderApp("/projects/proj_atlas/summary", createHarness());
    const peer = await screen.findByTestId("peer");
    expect(within(peer).getByTestId("peer-files")).toHaveTextContent(
      '"Add the search box to the header": src/header.tsx, src/search.ts',
    );
    expect(peer.textContent).not.toContain("task_2");
    expect(peer.textContent).not.toContain("in_review");
    expect(within(peer).getByTestId("peer-claim")).toHaveTextContent("· in review");
  });
});

/**
 * w8-feed-tail, wave 8 (W8d-left-32a): another Forerunner's pull request is never under "Your
 * files" ('you' only for the person looking), and each pull request has one place: one the 'On
 * GitHub' block lists (its author's status comment names it, with Open on GitHub) is not listed
 * again as a row; one the block does not list (its author writes no status comment) is listed
 * under its own heading, "ada's pull requests", outside "Your files": information only, Open on
 * GitHub, no Merge. GET /projects/:id/pull-requests keeps its 'other' rows as before.
 */
describe("w8-feed-tail, wave 8: one place per pull request (W8d-left-32a)", () => {
  const otherRow = (n: number, by: string, title: string) => ({
    kind: "other" as const,
    by,
    taskId: null,
    title,
    number: n,
    url: `https://github.test/team/shared/pull/${n}`,
    branch: `fr/${by}-${n}`,
    review: null,
    merge: {
      state: "blocked" as const,
      canMerge: false,
      sentence: `${by}'s Forerunner opened #${n}; ${by} merges it.`,
      first: [],
    },
  });
  const adaWriter = {
    name: "ada's Forerunner",
    login: "ada",
    lapsed: null,
    lines: [
      {
        kind: "waiting" as const,
        text: '#3 "Write the about page in index.html" waits for ada to merge it.',
        url: "https://github.test/team/shared/pull/3",
      },
    ],
  };

  it("a pull request the 'On GitHub' block lists is shown there only: no row of ada's under Your files, no second row anywhere", async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [otherRow(3, "ada", "Write the about page in index.html")],
      error: null,
    };
    harness.daemon.state.onGitHub = {
      proj_atlas: { writers: [adaWriter], readLine: "Read from GitHub just now." },
    };
    renderApp("/projects/proj_atlas/summary", harness);
    const block = await screen.findByTestId("on-github");
    expect(
      within(block)
        .getAllByTestId("on-github-line")
        .map((l) => l.textContent),
    ).toEqual(['#3 "Write the about page in index.html" waits for ada to merge it.Open on GitHub']);
    const files = await screen.findByTestId("your-files");
    await waitFor(() => expect(within(files).getByTestId("prs-none")).toBeInTheDocument());
    expect(within(files).getByTestId("prs-none")).toHaveTextContent(
      /^No pull request waits for you\.$/,
    );
    expect(files.textContent).not.toMatch(/ada|#3/);
    expect(screen.queryByTestId("prs-other")).toBeNull();
    expect(screen.queryAllByTestId("pr-other")).toEqual([]);
    expect(screen.getAllByText(/#3/)).toHaveLength(1);
  });

  it('a pull request the block does not list (carol writes no status comment) is under its own heading "carol\'s pull requests" outside Your files, with Open on GitHub and its line, and no Merge', async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        otherRow(3, "ada", "Write the about page in index.html"),
        otherRow(4, "carol", "Add the contact form"),
      ],
      error: null,
    };
    harness.daemon.state.onGitHub = {
      proj_atlas: { writers: [adaWriter], readLine: "Read from GitHub just now." },
    };
    renderApp("/projects/proj_atlas/summary", harness);
    const group = await screen.findByTestId("prs-other");
    expect(group.dataset.login).toBe("carol");
    expect(within(group).getByRole("heading")).toHaveTextContent(/^carol's pull requests$/);
    const rows = within(group).getAllByTestId("pr-other");
    expect(rows.map((r) => r.textContent)).toEqual([
      '"Add the contact form" · pull request #4Open on GitHubcarol\'s Forerunner opened #4; carol merges it.',
    ]);
    expect(within(group).getByTestId("pr-other-link")).toHaveAttribute(
      "href",
      "https://github.test/team/shared/pull/4",
    );
    expect(within(group).queryByRole("button")).toBeNull();
    const files = screen.getByTestId("your-files");
    expect(files.contains(group)).toBe(false);
    expect(files.textContent).not.toMatch(/carol|ada|#3|#4/);
    // ada's #3 is in the block only.
    expect(screen.getAllByTestId("prs-other")).toHaveLength(1);
    expect(screen.getAllByText(/#3/)).toHaveLength(1);
  });
});

/**
 * w8h-github-words, wave 8 (W8g-feed2-cutline, never cut): while GitHub cannot be read, the block
 * says so in one line with since when, above its last read's line; the fake daemon says it as the
 * daemon does (`githubReadFailed`, `githubReadFailedAt`). Before, only "Read from GitHub 1 minute
 * ago." and the old lines, as if they were current.
 */
describe("w8h-github-words, wave 8: the On GitHub block says GitHub cannot be read now (W8g-feed2-cutline)", () => {
  const withBob = () => {
    const harness = createHarness();
    harness.daemon.state.onGitHub = {
      proj_atlas: {
        writers: [
          {
            name: "bob's Forerunner",
            login: "bob",
            lapsed: null,
            lines: [
              {
                kind: "last",
                text: 'Last session: did 1 task ("Write the team page").',
                url: null,
              },
            ],
          },
        ],
        readLine: "Read from GitHub 9 minutes ago.",
      },
    };
    return harness;
  };

  // w8f-words-fake (W8h-ghwd-cutread): the last read's line under it now says "Last read".
  it("GitHub cannot be read since 14:05: the line is shown above 'Last read from GitHub 9 minutes ago.'", async () => {
    const harness = withBob();
    const failedAt = new Date();
    failedAt.setUTCHours(14, 5, 0, 0);
    if (failedAt.getTime() > Date.now()) failedAt.setTime(Date.now() - 60_000);
    harness.daemon.state.githubReadFailed = { proj_atlas: true };
    harness.daemon.state.githubReadFailedAt = { proj_atlas: failedAt.toISOString() };
    const hhmm = `${String(failedAt.getUTCHours()).padStart(2, "0")}:${String(failedAt.getUTCMinutes()).padStart(2, "0")}`;
    renderApp("/projects/proj_atlas/summary", harness);
    const block = await screen.findByTestId("on-github");
    const unread = await within(block).findByTestId("on-github-unread");
    expect(unread).toHaveTextContent(`GitHub cannot be read right now (since ${hhmm}).`);
    const texts = [...block.querySelectorAll("p")].map((p) => p.textContent);
    expect(texts.slice(-2)).toEqual([
      `GitHub cannot be read right now (since ${hhmm}).`,
      "Last read from GitHub 9 minutes ago.",
    ]);
  });

  it("GitHub can be read: no such line", async () => {
    renderApp("/projects/proj_atlas/summary", withBob());
    const block = await screen.findByTestId("on-github");
    expect(within(block).queryByTestId("on-github-unread")).toBeNull();
  });
});

/**
 * w8f-words-fake, wave 8 (W8h-ghwd-cutread, never cut: two lines that read as a contradiction).
 * Right after GitHub was cut, the On GitHub block read "GitHub cannot be read right now (since
 * 03:22)." directly above "Read from GitHub just now." (the review's bench steps 15 and 16).
 * While the cannot-be-read line shows, the read line says "Last read from GitHub ..."; once GitHub
 * answers, "Read from GitHub ..." again. At the phone's width and the desktop's.
 */
describe("w8f-words-fake, wave 8: the last read's line says 'Last read' while GitHub cannot be read (W8h-ghwd-cutread)", () => {
  const setWidth = (px: number) => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: px });
    window.dispatchEvent(new Event("resize"));
  };
  const justCut = () => {
    const harness = createHarness();
    harness.daemon.state.onGitHub = {
      proj_atlas: {
        writers: [
          {
            name: "bob's Forerunner",
            login: "bob",
            lapsed: null,
            lines: [
              {
                kind: "last",
                text: 'Last session: did 1 task ("Write the team page").',
                url: null,
              },
            ],
          },
        ],
        readLine: "Read from GitHub just now.",
      },
    };
    return harness;
  };
  for (const width of [1280, 375])
    it(`at ${width} px: 'GitHub cannot be read right now (since HH:MM).' then 'Last read from GitHub just now.'; after GitHub answers, 'Read from GitHub just now.' alone`, async () => {
      setWidth(width);
      const harness = justCut();
      const failedAt = new Date(Date.now() - 60_000);
      const hhmm = `${String(failedAt.getUTCHours()).padStart(2, "0")}:${String(failedAt.getUTCMinutes()).padStart(2, "0")}`;
      harness.daemon.state.githubReadFailed = { proj_atlas: true };
      harness.daemon.state.githubReadFailedAt = { proj_atlas: failedAt.toISOString() };
      const view = renderApp("/projects/proj_atlas/summary", harness);
      const block = await screen.findByTestId("on-github");
      await within(block).findByTestId("on-github-unread");
      const texts = () => [...block.querySelectorAll("p")].map((p) => p.textContent);
      expect(texts().slice(-2)).toEqual([
        `GitHub cannot be read right now (since ${hhmm}).`,
        "Last read from GitHub just now.",
      ]);
      expect(block).not.toHaveTextContent(/(^|\. )Read from GitHub/);
      view.unmount();
      setWidth(1024);

      // GitHub answers again: the mark is gone, and the read line says "Read" again.
      harness.daemon.state.githubReadFailed = {};
      renderApp("/projects/proj_atlas/summary", harness);
      const again = await screen.findByTestId("on-github");
      await within(again).findByText("Read from GitHub just now.");
      expect(within(again).queryByTestId("on-github-unread")).toBeNull();
      expect(again).not.toHaveTextContent("Last read");
    });
});
