import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createHarness, renderApp } from "./helpers.tsx";

/**
 * w8-github-feed, wave 8 (W8-feed-1, -7, L4i-left-10): the Overview's 'On GitHub' block shows the
 * other Forerunner's lines in the daemon's words, with Open on GitHub only (no Merge, no Stop, no
 * page of this app); PeersSection names tasks by title, never by id or raw state.
 */
describe("w8-github-feed, wave 8: the 'On GitHub' block", () => {
  it("names ada's Forerunner, says what it works on with its end 'in 30 min', lists its pull request waiting for her Merge with Open on GitHub only", async () => {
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
                text: 'Works on "Write the about page" (about.md); its announcement ends in 30 min.',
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
      'Works on "Write the about page" (about.md); its announcement ends in 30 min.',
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
