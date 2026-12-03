import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { createHarness, renderApp } from "./helpers.tsx";

/**
 * w8i-tests-carried, wave 8 (W8e-left-70; W8d-left-23's L4i-left-10): the Overview's Close on a
 * cancelled task's pull request says what it does as visible text beside the button (design
 * section 3: each action with its one-line consequence), not only in its tooltip. Built in
 * SummaryTab.tsx (`pr-cancelled-close-explain`); no test read it.
 */
describe("w8i-tests-carried, wave 8: Close's consequence beside it on a cancelled task's pull request (W8e-left-70)", () => {
  const width = window.innerWidth;
  afterEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
  });

  for (const px of [1280, 375])
    it(`at ${px} px: "Closes this pull request on GitHub; you can reopen it there." under Close`, async () => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: px });
      const harness = createHarness();
      harness.daemon.state.pullRequests.proj_atlas = {
        waiting: [
          {
            kind: "cancelled",
            taskId: "task_c43",
            title: "Write the About page in about.html",
            number: 43,
            url: "https://example.test/org/atlas/pull/43",
            branch: "fr/43",
            review: null,
            merge: {
              state: "blocked",
              canMerge: false,
              sentence:
                "Its task was cancelled; #43 stays open on GitHub: close it there, or reopen the task.",
              first: [],
            },
          },
        ],
        error: null,
      };
      renderApp("/projects/proj_atlas", harness);
      const files = await screen.findByTestId("your-files");
      const item = within(await within(files).findByTestId("prs-cancelled")).getByTestId(
        "pr-cancelled",
      );
      expect(within(item).getByTestId("pr-cancelled-close")).toHaveTextContent("Close");
      expect(within(item).getByTestId("pr-cancelled-close-explain").textContent).toBe(
        "Closes this pull request on GitHub; you can reopen it there.",
      );
    });
});
