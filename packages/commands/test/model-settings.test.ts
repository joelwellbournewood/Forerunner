import { describe, expect, it } from "vitest";
import { type ExecuteResult, MODEL_SETTING_LABELS } from "../src/index.ts";
import { world } from "./helpers.ts";

/** model.settings.set (spec D.4, ADR 0072): one field of the agent's model_config per change. */

function done(r: ExecuteResult): Extract<ExecuteResult, { status: "done" }> {
  if (r.status !== "done") throw new Error(`expected done, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}
function refused(r: ExecuteResult): Extract<ExecuteResult, { status: "refused" }> {
  if (r.status !== "refused") throw new Error(`expected refused, got ${r.status}`);
  return r;
}
const tap = (humanId: string) => ({
  kind: "tap" as const,
  by: { kind: "human" as const, id: humanId },
});

const withPorts = (acceptsTemperature: boolean) => ({
  specialists: () => ["coder", "researcher"],
  capabilities: () => ({ acceptsTemperature, fastMode: false }),
});

describe("model.settings.set", () => {
  it("sets and clears one field of a specialist override, with a sentence and an undo", async () => {
    const w = await world();
    w.ports.modelSettings = withPorts(false);
    const set = done(
      await w.executor.execute({
        name: "model.settings.set",
        params: { specialist: "coder", field: "max_tokens", value: 8000 },
        ctx: w.ctx({ source: "ui" }),
      }),
    );
    expect(set.sentence).toBe(
      "Set the max tokens per call of the coder specialist for Alice from the default to 8000. Undo.",
    );
    const timeout = done(
      await w.executor.execute({
        name: "model.settings.set",
        params: { specialist: "coder", field: "timeout_minutes", value: 30 },
        ctx: w.ctx(),
      }),
    );
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({
      specialists: { coder: { max_tokens: 8000, timeout_minutes: 30 } },
    });
    done(await w.executor.undo(timeout.changeLogId, w.ctx()));
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({
      specialists: { coder: { max_tokens: 8000 } },
    });
    // null goes back to the default: the key is removed, and an emptied group with it.
    const reset = done(
      await w.executor.execute({
        name: "model.settings.set",
        params: { specialist: "coder", field: "max_tokens", value: null },
        ctx: w.ctx(),
      }),
    );
    expect(reset.sentence).toBe(
      "Set the max tokens per call of the coder specialist for Alice from 8000 to the default. Undo.",
    );
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({});
    await w.store.close();
  });

  it("changes the agent's own planning and chat modes; a costlier rung or fast mode needs a yes", async () => {
    const w = await world();
    w.ports.modelSettings = withPorts(false);
    const plan = await w.executor.plan(
      { name: "model.settings.set", params: { mode: "planning", field: "tier", value: "opus" } },
      w.ctx(),
    );
    expect(plan.impact.risk).toBe("medium");
    expect(plan.what).toBe("the model of Alice's planning");
    expect(
      (
        await w.executor.plan(
          {
            name: "model.settings.set",
            params: { specialist: "coder", field: "speed_mode", value: "fast" },
          },
          w.ctx(),
        )
      ).impact.risk,
    ).toBe("medium");
    expect(
      (
        await w.executor.plan(
          {
            name: "model.settings.set",
            params: { mode: "text_chat", field: "max_tokens", value: 600 },
          },
          w.ctx(),
        )
      ).impact.risk,
    ).toBe("low");
    done(
      await w.executor.execute({
        name: "model.settings.set",
        params: { mode: "planning", field: "tier", value: "opus" },
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      }),
    );
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({
      modes: { planning: { tier: "opus" } },
    });
    await w.store.close();
  });

  it("refuses bad values, unknown specialists, both or neither targets, and other people's agents", async () => {
    const w = await world();
    w.ports.modelSettings = withPorts(false);
    const run = (params: Record<string, unknown>) =>
      w.executor.execute({ name: "model.settings.set", params, ctx: w.ctx() });
    expect(refused(await run({ specialist: "coder", field: "max_tokens", value: 0 })).code).toBe(
      "validation",
    );
    expect(
      refused(await run({ specialist: "coder", field: "speed_mode", value: "warp" })).reason,
    ).toMatch(/"standard" or "fast"/);
    expect(refused(await run({ specialist: "ghost", field: "max_tokens", value: 10 })).code).toBe(
      "not_found",
    );
    expect(refused(await run({ field: "max_tokens", value: 10 })).code).toBe("validation");
    expect(
      refused(await run({ mode: "planning", specialist: "coder", field: "max_tokens", value: 10 }))
        .code,
    ).toBe("validation");
    const theirs = await w.store.agent.insert({
      name: "Bob",
      owner_human_id: w.other.id,
      kind: "principal",
      memory_location: "",
    });
    expect(
      refused(await run({ agent: theirs.id, mode: "planning", field: "max_tokens", value: 10 }))
        .code,
    ).toBe("not_found");
    const critic = await w.store.agent.insert({
      name: "Critic",
      owner_human_id: w.human.id,
      kind: "critic",
      memory_location: "",
    });
    expect(
      refused(await run({ agent: critic.id, mode: "planning", field: "max_tokens", value: 10 }))
        .reason,
    ).toMatch(/critic/);
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({});
    await w.store.close();
  });

  it("stores a temperature only where the provider in use accepts one", async () => {
    const w = await world();
    const run = () =>
      w.executor.execute({
        name: "model.settings.set",
        params: { specialist: "coder", field: "temperature", value: 0.3 },
        ctx: w.ctx(),
      });
    // No port: nothing is known to accept a temperature.
    expect(refused(await run()).reason).toMatch(/does not accept a temperature/);
    w.ports.modelSettings = withPorts(false);
    expect(refused(await run()).reason).toMatch(/does not accept a temperature/);
    w.ports.modelSettings = withPorts(true);
    done(await run());
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({
      specialists: { coder: { temperature: 0.3 } },
    });
    expect(MODEL_SETTING_LABELS.temperature).toBe("the temperature");
    await w.store.close();
  });

  it("refuses a specialist's effort above its max_effort; the agent's own modes have no such cap", async () => {
    const w = await world();
    w.ports.modelSettings = {
      ...withPorts(false),
      maxEffort: (name) => (name === "coder" ? "high" : undefined),
    };
    const set = (params: Record<string, unknown>) =>
      w.executor.execute({
        name: "model.settings.set",
        params,
        ctx: w.ctx(),
        confirmation: tap(w.human.id),
      });
    const over = refused(await set({ specialist: "coder", field: "effort", value: "max" }));
    expect(over.reason).toMatch(/coder specialist runs at most at high \(its max_effort\)/);
    done(await set({ specialist: "coder", field: "effort", value: "high" }));
    done(await set({ specialist: "researcher", field: "effort", value: "max" }));
    done(await set({ mode: "planning", field: "effort", value: "max" }));
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({
      modes: { planning: { effort: "max" } },
      specialists: { coder: { effort: "high" }, researcher: { effort: "max" } },
    });
    await w.store.close();
  });
});

describe("model.settings.set, field helpers (helpers-visible HL-13, ADR 0125)", () => {
  const ports = {
    specialists: () => ["coder", "researcher", "tester"],
    capabilities: () => ({ acceptsTemperature: false, fastMode: false }),
  };

  it("switches one specialist's helpers off and on with one change log row each, a sentence and an undo", async () => {
    const w = await world();
    w.ports.modelSettings = ports;
    const before = (await w.store.changeLog.list()).length;
    const plan = await w.executor.plan(
      {
        name: "model.settings.set",
        params: { specialist: "coder", field: "helpers", value: false },
      },
      w.ctx(),
    );
    expect(plan.impact.risk).toBe("low");
    const off = done(
      await w.executor.execute({
        name: "model.settings.set",
        params: { specialist: "coder", field: "helpers", value: false },
        ctx: w.ctx({ source: "ui" }),
      }),
    );
    expect(off.sentence).toBe(
      "Set the helpers switch of the coder specialist for Alice from the default (on) to off. Undo.",
    );
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({
      helpers: { coder: { enabled: false } },
    });
    expect((await w.store.changeLog.list()).length).toBe(before + 1);
    const on = done(
      await w.executor.execute({
        name: "model.settings.set",
        params: { specialist: "coder", field: "helpers", value: true },
        ctx: w.ctx(),
      }),
    );
    expect(on.sentence).toBe(
      "Set the helpers switch of the coder specialist for Alice from off to on. Undo.",
    );
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({
      helpers: { coder: { enabled: true } },
    });
    // One switch, one verb (fixup of helpers-visible: "the helpers ... is back to off" before).
    expect(done(await w.executor.undo(on.changeLogId, w.ctx())).sentence).toBe(
      "Undone: the helpers switch of the coder specialist for Alice is back to off.",
    );
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({
      helpers: { coder: { enabled: false } },
    });
    // null goes back to the default (on): the entry goes, and the emptied key with it.
    done(
      await w.executor.execute({
        name: "model.settings.set",
        params: { specialist: "coder", field: "helpers", value: null },
        ctx: w.ctx(),
      }),
    );
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({});
    await w.store.close();
  });

  it("refuses an unmeasured specialist, a value that is not on or off, and an agent mode", async () => {
    const w = await world();
    w.ports.modelSettings = ports;
    const run = (params: Record<string, unknown>) =>
      w.executor.execute({ name: "model.settings.set", params, ctx: w.ctx() });
    const tester = refused(await run({ specialist: "tester", field: "helpers", value: true }));
    expect(tester.code).toBe("validation");
    expect(tester.reason).toContain(
      "the tester specialist's helpers are off until measured; there is no switch to set",
    );
    expect(refused(await run({ specialist: "coder", field: "helpers", value: "off" })).code).toBe(
      "validation",
    );
    expect(refused(await run({ mode: "planning", field: "helpers", value: false })).code).toBe(
      "validation",
    );
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({});
    await w.store.close();
  });

  it("helpers-core's older all-off form becomes one entry per measured specialist, so switching one on keeps the other off", async () => {
    const w = await world();
    w.ports.modelSettings = ports;
    await w.store.agent.patch(w.agent.id, { model_config: { helpers: false } });
    const on = done(
      await w.executor.execute({
        name: "model.settings.set",
        params: { specialist: "coder", field: "helpers", value: true },
        ctx: w.ctx(),
      }),
    );
    expect(on.sentence).toBe(
      "Set the helpers switch of the coder specialist for Alice from off to on. Undo.",
    );
    expect((await w.store.agent.mustGet(w.agent.id)).model_config).toEqual({
      helpers: { coder: { enabled: true }, researcher: { enabled: false } },
    });
    await w.store.close();
  });
});

describe("l4-money-pause, run L4: the reserve setting's description, as chat reads it (L4-money-109)", () => {
  it("says the share is kept for the critic's reviews: work, a fix after a send-back included, stops below it", async () => {
    const { SETTING_SPECS } = await import("../src/commands/settings.ts");
    expect(SETTING_SPECS.session_reserve_share?.description).toBe(
      "Share of each session budget kept for the critic's reviews.",
    );
  });
});
