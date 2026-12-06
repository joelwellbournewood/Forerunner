import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { FakeRepoSkill } from "./fixtures.ts";
import { createHarness, renderApp } from "./helpers.tsx";

/**
 * skills-agents (SK-26, SK-32; ADR 0124's amendment of 2026-12-06): the project manager says
 * which of a specialist's skills each task gets, and the person sees it. The plan card's task
 * line says "Skills: release-notes" (nothing when the task gets none), a name the plan gave
 * that is not on for the task's specialist is dropped with one sentence, and the task drawer
 * says the same line first under its header. Before, the plan could not name a task's skills
 * and neither the card nor the drawer said which skills a task gets.
 */
describe("skills-agents, SK-32: the plan card and the task drawer say which skills a task gets", () => {
  const skill = (name: string, agents: string[]): FakeRepoSkill => ({
    projectId: "proj_atlas",
    name,
    description: `${name} steps.`,
    version: "1a2b3c4d5e6f708192a3b4c5d6e7f80912a3b4c5",
    enabled: true,
    agents,
    problem: null,
    readAt: "2026-12-05T13:02:00.000Z",
  });

  it("the plan card: one Skills line per task with skills, the drop sentence, nothing for none", async () => {
    const harness = createHarness();
    // release-notes is on for the writer, pdf for the coder; the tester has none.
    harness.daemon.state.repoSkills = [
      skill("release-notes", ["writer-marketing"]),
      skill("pdf", ["coder"]),
    ];
    harness.daemon.state.requests.unshift({
      id: "req_intake_skills",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: null,
      taskTitle: null,
      sessionId: null,
      kind: "approval",
      why: 'Intake for "Atlas": 4 tasks and a first-session plan.',
      steps: [],
      options: ["approve", "reject"],
      blocking: true,
      risk: "medium",
      changeCard: {
        key: "intake:proj_atlas",
        project_id: "proj_atlas",
        docs_target: "workspace",
        cost_usd_micro: 0,
        applied_at: null,
        proposal: {
          plan: {
            reason: "planned from the brief",
            milestones: [],
            tasks: [
              {
                key: "scope",
                title: "Write down the scope",
                outcome: "docs/scope.md",
                acceptanceCriteria: [],
                priority: "high",
                dependsOn: [],
                specialist: "writer-marketing",
                skills: ["pdf", "release-notes"],
              },
              {
                key: "build",
                title: "Build the first version",
                outcome: "src/main.js",
                acceptanceCriteria: [],
                priority: "high",
                dependsOn: [],
                specialist: "coder",
                skills: [],
              },
              {
                key: "test",
                title: "Add a check",
                outcome: "test/main.test.js",
                acceptanceCriteria: [],
                priority: "medium",
                dependsOn: [],
                specialist: "tester",
              },
              {
                key: "readme",
                title: "Write the README",
                outcome: "README.md",
                acceptanceCriteria: [],
                priority: "low",
                dependsOn: [],
                specialist: "writer-marketing",
              },
            ],
          },
          docs: { "README.md": "# Atlas\n" },
          firstSession: {
            summary: "The scope first.",
            items: [
              { key: "scope", estimateUsdMicro: 150_000 },
              { key: "build", estimateUsdMicro: 175_000 },
              { key: "test", estimateUsdMicro: 200_000 },
              { key: "readme", estimateUsdMicro: 225_000 },
            ],
          },
        },
      },
      status: "open",
      answer: null,
      createdAt: "2026-10-19T22:00:00.000Z",
      version: 1,
    });
    renderApp("/inbox", harness);
    const card = await screen.findByTestId("intake-card");
    await waitFor(() => expect(within(card).getAllByTestId("intake-task")).toHaveLength(4));
    const rows = within(card).getAllByTestId("intake-task");
    const line = (i: number, id: string) =>
      rows[i] ? (within(rows[i]).queryByTestId(id)?.textContent ?? null) : "no row";
    await waitFor(() => expect(line(0, "intake-task-skills")).toBe("Skills: release-notes"));
    expect(line(0, "intake-task-skills-note")).toBe(
      "pdf is not switched on for the writer in this project, so this task goes without it.",
    );
    // "skills": [] (none), the tester (no skill on), and the writer's task that names none
    // (every skill on for the writer).
    expect(line(1, "intake-task-skills")).toBeNull();
    expect(line(1, "intake-task-skills-note")).toBeNull();
    expect(line(2, "intake-task-skills")).toBeNull();
    expect(line(3, "intake-task-skills")).toBe("Skills: release-notes");
    expect(line(3, "intake-task-skills-note")).toBeNull();
  });

  it("the task drawer: Skills says the task's planned skill of the two on, first under the header", async () => {
    const harness = createHarness();
    // Two skills on for the researcher (task_3's specialist); the plan named one for task_3.
    harness.daemon.state.repoSkills = [
      skill("release-notes", ["researcher"]),
      skill("pdf", ["researcher"]),
    ];
    harness.daemon.state.taskSkills.task_3 = ["release-notes"];
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(await screen.findByText("Decide the versioning scheme"));
    const drawer = await screen.findByTestId("task-drawer");
    const body = await within(drawer).findByTestId("task-drawer-body");
    const line = await within(body).findByTestId("drawer-skills");
    expect(line).toHaveTextContent(/^Skills: release-notes$/);
    // First under the header: before what done looks like and the actions.
    const asks = within(body).getByTestId("drawer-asks");
    expect(line.compareDocumentPosition(asks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(body.children[1]).toBe(line);
  });

  /**
   * fixup-skills-agents (SK-27, "kept by edits and splits"): the agent's suggestion splits a
   * task the plan gave one of the researcher's two skills; after "Make these changes", the new
   * part's drawer says the same one skill, as the daemon's split copies the list to each part
   * (the real-daemon twin is in real-daemon-skills.test.ts, describe "skills-agents, SK: the
   * project manager names each task's skills"). Before, the part had no list and said both skills.
   */
  it("a split part's drawer says the skills the plan gave the task it came from, after Make these changes", async () => {
    const harness = createHarness();
    harness.daemon.state.repoSkills = [
      skill("release-notes", ["researcher"]),
      skill("pdf", ["researcher"]),
    ];
    harness.daemon.state.taskSkills.task_3 = ["release-notes"];
    const line =
      'Split "Decide the versioning scheme" into "Decide the versioning scheme: numbers" and "Decide the versioning scheme: tags".';
    harness.daemon.state.requests.unshift({
      id: "req_split",
      projectId: "proj_atlas",
      projectName: "Atlas",
      taskId: null,
      taskTitle: null,
      sessionId: "sess_1",
      kind: "decision",
      why: 'The researcher\'s report says "Decide the versioning scheme" is two jobs. Nothing changes until you say yes.',
      steps: [line],
      options: ["Make these changes", "Keep the tasks"],
      blocking: false,
      risk: "low",
      changeCard: {
        key: "task_proposal",
        project_id: "proj_atlas",
        session_id: "sess_1",
        fingerprint: "0123456789abcdef",
        changes: [
          {
            line,
            calls: [
              {
                name: "task.split",
                params: {
                  task: "task_3",
                  parts: [
                    { title: "Decide the versioning scheme: numbers", acceptance_criteria: [] },
                    { title: "Decide the versioning scheme: tags", acceptance_criteria: [] },
                  ],
                  order: "in_turn",
                  why: "The report says it is two jobs.",
                },
              },
            ],
          },
        ],
        quotes: [],
        reasons: [],
      },
      status: "open",
      answer: null,
      createdAt: "2026-10-31T09:00:00.000Z",
      version: 1,
    });
    const user = userEvent.setup();
    const inbox = renderApp("/inbox", harness);
    const card = (await screen.findAllByTestId("request")).find(
      (r) => r.getAttribute("data-request-id") === "req_split",
    ) as HTMLElement;
    await user.click(within(card).getByRole("button", { name: "Make these changes" }));
    expect(await screen.findByTestId("done-line")).toHaveTextContent(
      "Done: Changed 1 task; your next Start runs it.",
    );
    const part = (await harness.client.tasks("proj_atlas")).find(
      (t) => t.title === "Decide the versioning scheme: tags",
    );
    expect((await harness.client.task(part?.id ?? "")).skills).toEqual(["release-notes"]);
    inbox.unmount();
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(await screen.findByText("Decide the versioning scheme: tags"));
    const drawer = await screen.findByTestId("task-drawer");
    const body = await within(drawer).findByTestId("task-drawer-body");
    expect(await within(body).findByTestId("drawer-skills")).toHaveTextContent(
      /^Skills: release-notes$/,
    );
  });

  it("the task drawer: a task planned with no skill says nothing", async () => {
    const harness = createHarness();
    harness.daemon.state.repoSkills = [skill("release-notes", ["researcher"])];
    harness.daemon.state.taskSkills.task_3 = [];
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas/tasks", harness);
    await user.click(await screen.findByText("Decide the versioning scheme"));
    const drawer = await screen.findByTestId("task-drawer");
    const body = await within(drawer).findByTestId("task-drawer-body");
    await within(body).findByTestId("drawer-asks");
    expect(within(body).queryByTestId("drawer-skills")).toBeNull();
  });
});
