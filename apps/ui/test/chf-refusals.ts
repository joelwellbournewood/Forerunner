import { ApiError, type DaemonClient } from "../src/api/client.ts";

/**
 * A01 fixup1 (W8j-lce-budgetround; validation rule 3): every way the UI's client sends a CHF
 * typed with more than two decimals, and how the daemon answers each one. The same probe runs
 * against the real daemon (real-daemon-budgets.test.ts) and the fake (money-typed-a01.test.tsx)
 * and both must give `CHF_REFUSALS_EXPECTED`, so a screen tested against the fake meets the
 * daemon's own answer. Before, the fake answered a body with 400 "validation" where the daemon
 * says 409 "conflict" with `details.reason` "chf_decimals", and it took the commands' 0.015.
 */
export interface ChfRefusal {
  what: string;
  status: number | null;
  code: string | null;
  reason: string | null;
  said: boolean;
}

const SAID = "A CHF amount has at most two decimals, like 0.01 or 0.02.";

async function bodyAnswer(what: string, call: () => Promise<unknown>): Promise<ChfRefusal> {
  try {
    await call();
    return { what, status: 200, code: null, reason: null, said: false };
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    const reason = e.details?.reason;
    return {
      what,
      status: e.status,
      code: e.code,
      reason: typeof reason === "string" ? reason : null,
      said: e.message === SAID,
    };
  }
}

export async function probeChfRefusals(
  client: DaemonClient,
  ids: { projectId: string; taskId: string; taskVersion: number; agentId: string },
): Promise<ChfRefusal[]> {
  const out: ChfRefusal[] = [];
  out.push(
    await bodyAnswer("POST /projects/:id/tasks", () =>
      client.createTask(ids.projectId, {
        title: "Write the index",
        outcome: "index.md lists the parts",
        budgetChfMicro: 15_000,
      }),
    ),
    await bodyAnswer("PUT /tasks/:id", () =>
      client.updateTask(ids.taskId, {
        version: ids.taskVersion,
        budgetChfMicro: 15_000,
      } as never),
    ),
    await bodyAnswer("POST /sessions", () =>
      client.startSession({
        agentId: ids.agentId,
        projectId: ids.projectId,
        trigger: "manual",
        budgetChfMicro: 4_985_000,
      }),
    ),
  );
  for (const [what, command] of [
    ["budget.set", { name: "budget.set", params: { scope: "project", amountChf: 0.015 } }],
    ["session.start", { name: "session.start", params: { budgetChf: 0.015 } }],
    [
      "task.create",
      {
        name: "task.create",
        params: { title: "Write the index", outcome: "index.md", budget_chf_micro: 15_000 },
      },
    ],
    [
      "task.update",
      { name: "task.update", params: { task: ids.taskId, budget_chf_micro: 15_000 } },
    ],
    [
      "settings.set calibration",
      { name: "settings.set", params: { key: "calibration", value: { budget_chf: 0.015 } } },
    ],
    [
      "settings.set handover",
      {
        name: "settings.set",
        params: { key: "handover", project: ids.projectId, value: { budget_chf: 0.015 } },
      },
    ],
    [
      "settings.set chat_ask_above",
      { name: "settings.set", params: { key: "chat_ask_above", value: 0.015 } },
    ],
  ] as const) {
    const params = { ...command.params } as Record<string, unknown>;
    if (["budget.set", "session.start", "task.create"].includes(command.name)) {
      params.project = ids.projectId;
    }
    const answer = JSON.stringify(
      await client.executeCommands({
        commands: [{ name: command.name, params }],
        source: "ui",
        confirm: "tap",
      }),
    );
    out.push({
      what,
      status: 200,
      code: null,
      reason: null,
      said: answer.includes(SAID),
    });
  }
  return out;
}

/** What the daemon answers each probe with: a body 409 "conflict" chf_decimals, a command refused in the sentence. */
export const CHF_REFUSALS_EXPECTED: ChfRefusal[] = [
  ...["POST /projects/:id/tasks", "PUT /tasks/:id", "POST /sessions"].map((what) => ({
    what,
    status: 409,
    code: "conflict",
    reason: "chf_decimals",
    said: true,
  })),
  ...[
    "budget.set",
    "session.start",
    "task.create",
    "task.update",
    "settings.set calibration",
    "settings.set handover",
    "settings.set chat_ask_above",
  ].map((what) => ({ what, status: 200, code: null, reason: null, said: true })),
];
