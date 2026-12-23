import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { ProjectCard } from "../src/api/client.ts";
import { PROJECTS } from "./fixtures.ts";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

const atlas = PROJECTS[0] as ProjectCard;

/** The fake daemon's Atlas switched to small-project mode, as the daemon's card would say. */
function smallAtlas(harness: Harness): ProjectCard {
  const card = harness.daemon.state.projects.find((p) => p.id === "proj_atlas") as ProjectCard;
  card.smallProjectMode = true;
  card.defaultRiskTier = 0;
  return card;
}

describe("small-project mode (B.6)", () => {
  it("the Timeline says what a new task gets here, and shows its one stage open", async () => {
    const harness = createHarness();
    smallAtlas(harness);
    renderApp("/projects/proj_atlas/timeline", harness);
    const notice = await screen.findByTestId("small-project-notice");
    // The review level in words, never "tier N" (design §2, §5 rule 6); ADR 0104: no task closes
    // on automatic checks alone.
    expect(notice).toHaveTextContent(
      "A small project: a new task gets the light review unless you choose another.",
    );
    expect(await screen.findAllByTestId("timeline-task")).toHaveLength(3);
  });

  it("with the mode off the Timeline has no such line", async () => {
    renderApp("/projects/proj_atlas/timeline");
    expect(await screen.findByTestId("timeline-map")).toBeInTheDocument();
    expect(screen.queryByTestId("small-project-notice")).not.toBeInTheDocument();
  });

  it("New task dialog: the tier is left to the project unless one is picked; the default is named", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    smallAtlas(harness);
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    const tier = within(dialog).getByTestId("task-risk-tier");
    expect(tier).toHaveValue("");
    expect(
      // ADR 0104: the mode's tier 0 is reviewed as the light review, and says so.
      within(dialog).getByRole("option", { name: "The project's default (Light review)" }),
    ).toBeInTheDocument();
    await user.type(within(dialog).getByTestId("task-title"), "Fix the typo on the home page");
    await user.type(within(dialog).getByTestId("task-outcome"), "The home page reads right");
    await user.click(within(dialog).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(1));
    const body = postedCalls(harness, "/projects/proj_atlas/tasks")[0]?.body as Record<
      string,
      unknown
    >;
    expect(body).not.toHaveProperty("riskTier");
    expect(body).toMatchObject({ title: "Fix the typo on the home page", status: "ready" });
    // The fake daemon applies the project's default like the real one: the light review, in words.
    await waitFor(() => expect(screen.getAllByTestId("task-row")).toHaveLength(4));
    const created = screen
      .getAllByTestId("task-row")
      .find((row) => row.textContent?.includes("Fix the typo on the home page"));
    expect(created).toHaveTextContent("Light review");
    expect(created).not.toHaveTextContent(/checks only/i);

    await user.click(screen.getByTestId("new-task"));
    const second = await screen.findByTestId("new-task-dialog");
    await user.type(within(second).getByTestId("task-title"), "Rotate the deploy key");
    await user.type(within(second).getByTestId("task-outcome"), "A new key is in the vault");
    await user.selectOptions(within(second).getByTestId("task-risk-tier"), "2");
    expect(within(second).getByTestId("task-risk-tier")).toHaveDisplayValue(
      "Full review: the work runs in Docker, isolated",
    );
    await user.click(within(second).getByTestId("create-task"));
    await waitFor(() => expect(postedCalls(harness, "/projects/proj_atlas/tasks")).toHaveLength(2));
    expect(postedCalls(harness, "/projects/proj_atlas/tasks")[1]?.body).toMatchObject({
      title: "Rotate the deploy key",
      riskTier: 2,
    });
  });

  it("New task dialog: with the flag off the project default is tier 1", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/tasks", harness);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const dialog = await screen.findByTestId("new-task-dialog");
    expect(
      within(dialog).getByRole("option", { name: "The project's default (Light review)" }),
    ).toBeInTheDocument();
  });

  it("New task dialog: a card without the field (an older daemon or the state service) names no number", async () => {
    const user = userEvent.setup();
    const older = createHarness();
    const card = older.daemon.state.projects.find((p) => p.id === atlas.id) as ProjectCard;
    delete (card as { defaultRiskTier?: number }).defaultRiskTier;
    delete (card as { smallProjectMode?: boolean }).smallProjectMode;
    renderApp("/projects/proj_atlas/tasks", older);
    await screen.findAllByTestId("task-row");
    await user.click(screen.getByTestId("new-task"));
    const plain = await screen.findByTestId("new-task-dialog");
    expect(
      within(plain).getByRole("option", { name: "The project's default" }),
    ).toBeInTheDocument();
  });
});
