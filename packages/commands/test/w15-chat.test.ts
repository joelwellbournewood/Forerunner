import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ZERO_REFUSED } from "../src/commands/budget.ts";
import { settingsSet } from "../src/commands/settings.ts";
import {
  ACTIVE_PROJECT_KEY,
  CommandExecutor,
  type ExecuteResult,
  IntentParser,
} from "../src/index.ts";
import { world } from "./helpers.ts";

/**
 * w15-chat (wave 15): the fix wave for live check 2 (the real model on the bench, 2026-11-09)
 * and wave 13's leftovers, in the commands: what the chat model is told and refused, the undo
 * card's words, the refusals' reasons, one Changes row for a new project, same-titled tasks and
 * the money words.
 */
function refused(r: ExecuteResult): Extract<ExecuteResult, { status: "refused" }> {
  if (r.status !== "refused")
    throw new Error(`expected refused, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}
function done(r: ExecuteResult): Extract<ExecuteResult, { status: "done" }> {
  if (r.status !== "done") throw new Error(`expected done, got ${r.status}: ${JSON.stringify(r)}`);
  return r;
}

describe("w15-chat, wave 15", () => {
  // W15-29. Live (2026-11-09, research F2): the chat model got settings_set as "Change a setting
  // by key. Keys: …" with `"value": {}`, sent "public", {allowed: "public_websites"} and "any"
  // for web_access, was refused three times with "Invalid input: expected object, received
  // string", and recorded a lesson instead.
  it("settings_set's definition gives each key's value shape; web_access's line names mode, only and never (W15-29)", () => {
    const lines = settingsSet.description.split("\n");
    expect(lines[0]).toBe(
      "Change a setting by key: a rule the app enforces, such as what research may read on the web (web_access), who merges accepted work, fast mode or quiet hours. Such a rule is a setting: change it here, never record it as a lesson instead (a lesson changes no setting). value takes the shape given for its key. A change that narrows what the app may do acts at once; one that widens it waits for the person's yes. Keys:",
    );
    expect(lines).toContain(
      '- web_access (per project): What research reads on the web: mode any (any public website, except the never list) or only (only the websites on the only list); each entry covers the site and its subdomains. Never this computer or the local network. Value: {"mode": "any" | "only", "only"?: [string], "never"?: [string]}. For example {"mode":"only","only":["developer.mozilla.org"]} or {"mode":"any","never":["facebook.com"]} or {"mode":"any"}.',
    );
    expect(lines).toContain(
      '- quiet_hours (for the person): No notifications and no non-manual session starts between start and end (local time). Value: {"start": "HH:MM", "end": "HH:MM"} | null. For example {"start":"22:00","end":"07:00"} or null.',
    );
    expect(lines).toContain(
      "- speed_quality_offset (per project): Shifts every mode's default effort one step per project: -1 speed, 0 balanced, +1 quality. Value: integer from -1 to 1.",
    );
    // d1109-starts-engine S-5: the project's "When work is ready" key, then d1109-cred-engine's
    // credential_policy (its line: credential-policy.test.ts).
    expect(lines.at(-2)).toBe(
      "- start_by_itself (per project): When work is ready: false (the default) waits for the person's Start; true starts a session by itself when work the person made ready can run, never in quiet hours or while sessions are stopped, never for the agent's own tasks. Only the person sets it. Value: true | false.",
    );
    // Every key the person may still set has its line (billing_order and mid_session_limit are no
    // longer offered; chat_ask_above went with ADR 0129).
    expect(lines.filter((l) => l.startsWith("- "))).toHaveLength(22);
    // What the model's tool schema says of `value` (before: `{}`).
    const schema = z.toJSONSchema(settingsSet.params) as {
      properties: Record<string, { description?: string }>;
    };
    expect(schema.properties.value?.description).toBe(
      "The new value, in the shape the description gives for the key (an object, a list, a number, true or false, a string or null).",
    );
  });

  it("a web_access value of the wrong shape is refused naming mode, only and never (W15-29)", async () => {
    const w = await world();
    const send = async (value: unknown) =>
      refused(
        await w.executor.execute({
          name: "settings.set",
          params: { key: "web_access", value, project: "Game" },
          ctx: w.ctx({ actor: { kind: "agent", id: w.agent.id } }),
        }),
      ).reason;
    // The three values the live model sent, in order.
    expect(await send("public")).toBe(
      'That is not a value for web pages research may read (Invalid input: expected object, received string). It takes {"mode": "any" | "only", "only"?: [string], "never"?: [string]}, for example {"mode":"only","only":["developer.mozilla.org"]}.',
    );
    expect(await send({ allowed: "public_websites" })).toBe(
      'That is not a value for web pages research may read (mode: Invalid option: expected one of "any"|"only"; Unrecognized key: "allowed"). It takes {"mode": "any" | "only", "only"?: [string], "never"?: [string]}, for example {"mode":"only","only":["developer.mozilla.org"]}.',
    );
    expect(await send("any")).toContain('"mode": "any" | "only"');
    // A site the rule cannot take keeps its own sentence (Settings shows it as it is).
    expect(await send({ mode: "only", only: ["127.0.0.1"] })).toMatch(/^"127\.0\.0\.1" is .+\.$/);
    expect(await send({ mode: "only", only: [] })).toBe(
      "Only these websites needs at least one website, or research would be stuck.",
    );
    // The shape the model reads: {mode, only} parses, and a narrowing acts at once.
    const r = done(
      await w.executor.execute({
        name: "settings.set",
        params: {
          key: "web_access",
          value: { mode: "only", only: ["developer.mozilla.org"] },
          project: "Game",
        },
        ctx: w.ctx({ actor: { kind: "agent", id: w.agent.id } }),
      }),
    );
    expect(r.sentence).toBe(
      "Set web pages research may read for Game from any public website to only developer.mozilla.org: research reads only these websites and their subdomains, on the API key and on the subscription. Undo.",
    );
  });

  it("memory.record's sentence says a lesson changes no setting (W15-29)", async () => {
    const w = await world();
    const r = done(
      await w.executor.execute({
        name: "memory.record",
        params: { text: "only read developer.mozilla.org for research" },
        ctx: w.ctx({ wordsUsed: "only read developer.mozilla.org for research" }),
      }),
    );
    expect(r.sentence).toBe(
      'Recorded a lesson in Alice\'s memory for PharmaWatch: "only read developer.mozilla.org for research". Every task of it is told it from now on. It changes no setting. Undo.',
    );
    const def = w.registry.mustGet("memory.record");
    expect(def.description).toContain(
      "A lesson changes no setting: a rule the app enforces (what research may read on the web, who merges, fast mode, quiet hours, a budget) is changed with settings_set or budget_set, never recorded here instead.",
    );
  });

  // W15-34 (live check 2, research F13): Undo on Changes for a site rule change waited for a yes
  // as a card titled "undo" ("undo: web pages research may read for Reading rules", no
  // question), raw "yes"/"no", read on Home and in the Inbox.
  it("an undo waiting for a yes asks one plain question, also when its card was made before a restart (W15-34)", async () => {
    const w = await world();
    const set = done(
      await w.executor.execute({
        name: "settings.set",
        params: {
          key: "web_access",
          value: { mode: "any", only: [], never: ["facebook.com"] },
          project: "Game",
        },
        ctx: w.ctx({ source: "ui" }),
      }),
    );
    // l3-chat-claims (L3-run-9): the rule put back lists no site, so none is "listed".
    const QUESTION =
      "Put web pages research may read for Game back to any public website? Research reads any public website, on the API key and on the subscription.";
    const asked = await w.executor.undo(set.changeLogId, w.ctx({ source: "ui" }));
    if (asked.status !== "pending") throw new Error(`expected pending, got ${asked.status}`);
    expect(asked.card.ask).toBe(QUESTION);
    expect(asked.readback).toBe(QUESTION);
    // The change's own name, never the command's: "undo: …" was the card's title.
    expect(asked.card.what).toBe("web pages research may read for Game");
    const row = await w.store.humanRequest.get(asked.pendingId);
    expect(row?.why).not.toMatch(/^undo:/);
    expect((row?.change_card as { ask?: string } | null)?.ask).toBe(QUESTION);
    // A daemon started again has no card in memory: the row's command says it the same way.
    const fresh = new CommandExecutor({ registry: w.registry, store: w.store, clock: w.clock });
    const again = await fresh.undo(set.changeLogId, w.ctx({ source: "ui" }));
    if (again.status !== "pending") throw new Error(`expected pending, got ${again.status}`);
    expect(again.readback).toBe(QUESTION);
    // A command without words of its own for its undo: the change it takes back, in quotes.
    const note = done(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "month", amountUsd: 100 },
        ctx: w.ctx({ source: "ui" }),
        confirmation: { kind: "tap", by: { kind: "human", id: w.human.id } },
      }),
    );
    const back = await fresh.undo(note.changeLogId, w.ctx({ source: "ui" }));
    if (back.status !== "pending") throw new Error(`expected pending, got ${back.status}`);
    expect(back.card.ask).toMatch(
      /^Take back "Lowered the monthly cap from \$150(\.00)? to \$100(\.00)?"\?$/,
    );
    expect(back.card.what).not.toMatch(/^undo:/);
  });

  // W15-35 (wave 13 polish-screens): a refused command through POST /commands/execute read
  // "budget.set: invalid parameters", the words hidden in details.issues.
  it("a refusal by the parameters' schema reads the schema's own sentence; chat asks with it, without the command's name (W15-35)", async () => {
    const w = await world();
    const month = refused(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "month", amountUsd: 0 },
        ctx: w.ctx({ source: "ui" }),
      }),
    );
    expect(month.reason).toBe(ZERO_REFUSED.month);
    expect(month.code).toBe("validation");
    // A field of the wrong type has no sentence of its own: the command and the field, never
    // the bare "invalid parameters".
    const typed = refused(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "month", amountUsd: "ten" },
        ctx: w.ctx({ source: "ui" }),
      }),
    );
    expect(typed.reason).toBe(
      "budget.set: invalid parameters (amountUsd: Invalid input: expected number, received string)",
    );
    // Chat's question says the same sentence.
    const parsed = await new IntentParser(w.registry).parse("set the monthly cap to 0", {
      source: "chat",
      timezone: "Europe/Zurich",
      now: w.clock.now(),
      activeProjectId: null,
      projects: [],
    });
    expect(parsed.question?.text).toBe(`${ZERO_REFUSED.month} Which value did you mean?`);
    expect(parsed.question?.text).not.toContain("budget.set");
  });

  // W15-37 (wave 13 polish-words W14-7; live check 2 made two same-titled tasks): "redo Write
  // the guide" with two tasks of that title asked to "say more of the title", which cannot help.
  it("two tasks with the same title are told apart by their pull request, state or age, and that word picks one (W15-37)", async () => {
    const w = await world();
    const task = (over: Record<string, unknown>) =>
      w.store.task.insert({
        project_id: w.game.id,
        title: "Write the guide",
        status: "done",
        ...over,
      } as never);
    const a = await task({ pr_url: "https://github.com/o/game/pull/17" });
    w.clock.advance(60_000);
    const b = await task({ pr_url: "https://github.com/o/game/pull/18" });
    const redo = (words: string) =>
      w.executor.execute({
        name: "task.reopen",
        params: { task: words, project: "Game" },
        ctx: w.ctx({ source: "ui" }),
      });
    const asked = refused(await redo("Write the guide"));
    expect(asked.reason).toBe(
      'Two tasks are called "Write the guide": #17 and #18. Say which, for example "Write the guide #17".',
    );
    expect(asked.reason).not.toMatch(/more of the title/);
    // The word the sentence gave picks that one.
    const picked = await redo("Write the guide #17");
    expect(picked.status).toBe("done");
    expect((await w.store.task.mustGet(a.id)).status).toBe("ready");
    expect((await w.store.task.mustGet(b.id)).status).toBe("done");
    // Through chat's words, as the parser hands them on.
    const parsed = await new IntentParser(w.registry).parse("redo Write the guide #18", {
      source: "chat",
      timezone: "Europe/Zurich",
      now: w.clock.now(),
      activeProjectId: w.game.id,
      projects: [{ id: w.game.id, name: "Game" }],
    });
    expect(parsed.commands).toEqual([
      { name: "task.reopen", params: { task: "Write the guide #18" } },
    ]);
    expect(
      (await w.executor.compose(parsed.commands, w.ctx({ activeProjectId: w.game.id }))).status,
    ).not.toBe("refused");

    // Without pull requests: the state tells them apart ("the done one").
    const w2 = await world();
    const t2 = (status: string) =>
      w2.store.task.insert({ project_id: w2.game.id, title: "Write the notes", status } as never);
    const done2 = await t2("done");
    await t2("cancelled");
    const again = refused(
      await w2.executor.execute({
        name: "task.reopen",
        params: { task: "Write the notes", project: "Game" },
        ctx: w2.ctx({ source: "ui" }),
      }),
    );
    expect(again.reason).toBe(
      'Two tasks are called "Write the notes": the done one and the cancelled one. Say which, for example "Write the notes (the done one)".',
    );
    const pickedDone = await w2.executor.execute({
      name: "task.reopen",
      params: { task: "Write the notes, the done one", project: "Game" },
      ctx: w2.ctx({ source: "ui" }),
    });
    expect(pickedDone.status).toBe("done");
    expect((await w2.store.task.mustGet(done2.id)).status).toBe("ready");

    // Same state, no pull request: their age ("the older one").
    const w3 = await world();
    const older = await w3.store.task.insert({
      project_id: w3.game.id,
      title: "Write the intro",
      status: "done",
    } as never);
    w3.clock.advance(60_000);
    await w3.store.task.insert({
      project_id: w3.game.id,
      title: "Write the intro",
      status: "done",
    } as never);
    const third = refused(
      await w3.executor.execute({
        name: "task.reopen",
        params: { task: "Write the intro", project: "Game" },
        ctx: w3.ctx({ source: "ui" }),
      }),
    );
    expect(third.reason).toBe(
      'Two tasks are called "Write the intro": the older one and the newer one. Say which, for example "Write the intro (the older one)".',
    );
    await w3.executor.execute({
      name: "task.reopen",
      params: { task: "Write the intro, the older one", project: "Game" },
      ctx: w3.ctx({ source: "ui" }),
    });
    expect((await w3.store.task.mustGet(older.id)).status).toBe("ready");
  });

  // W15-44 (wave 13 polish-screens): budget.set's sentences wrote whole dollars ("from $3 to
  // $12") against design §5 rule 7's two decimals.
  it("budget.set's sentences, read-backs and values show two decimals (W15-44)", async () => {
    const w = await world();
    const human = { kind: "human" as const, id: w.human.id };
    const set = async (amountUsd: number) => {
      const r = await w.executor.execute({
        name: "budget.set",
        params: { scope: "project", amountUsd, project: "game" },
        ctx: w.ctx(),
      });
      return r.status === "pending"
        ? done(await w.executor.confirmByText(r.pendingId, "yes", human))
        : done(r);
    };
    await set(3);
    const card = await w.executor.plan(
      { name: "budget.set", params: { scope: "project", amountUsd: 12, project: "game" } },
      w.ctx(),
    );
    expect(card.ask).toBe("Raise the project budget for Game to $12.00?");
    expect([card.oldValue, card.newValue]).toEqual(["$3.00", "$12.00"]);
    expect((await set(12)).sentence).toBe(
      "Raised the project budget for Game from $3.00 to $12.00. Undo.",
    );
    expect((await set(12.5)).sentence).toBe(
      "Raised the project budget for Game from $12.00 to $12.50. Undo.",
    );
  });

  // W15-45 (wave 13 polish-screens): the monthly cap's 0 was refused with why but not what to do.
  // The owner's question on the cap and 0 (W15-109) stays open: 0 stays refused.
  it("the monthly cap's 0 is refused with why and what to do (W15-45)", async () => {
    const w = await world();
    const r = refused(
      await w.executor.execute({
        name: "budget.set",
        params: { scope: "month", amountUsd: 0 },
        ctx: w.ctx({ source: "ui" }),
      }),
    );
    expect(r.reason).toBe(
      "The monthly cap must be more than $0.00: it is the limit that stops all spending, so it cannot be turned off. Enter the most you want to spend in a month.",
    );
    expect(await w.store.changeLog.list()).toEqual([]);
  });

  // W15-46 (wave 13 polish-screens review): "… to on, day 2 at 08:00: a fresh agent runs the
  // seeded change on day 2 at 08:00 each month …" said the schedule twice; the calibration too.
  it("a monthly job's change names its schedule once (W15-46)", async () => {
    const w = await world();
    const handover = await w.executor.plan(
      {
        name: "settings.set",
        params: {
          key: "handover",
          value: { enabled: true, day: 2, time: "08:00" },
          project: "Game",
        },
      },
      w.ctx(),
    );
    expect(handover.sentence).toBe(
      "Set the monthly handover test for Game from off to on, day 2 at 08:00: each month a fresh agent runs the seeded change and its stuck places become a docs task. Undo.",
    );
    expect(handover.sentence.match(/day 2 at 08:00/g)).toHaveLength(1);
    const calibration = await w.executor.plan(
      {
        name: "settings.set",
        params: { key: "calibration", value: { enabled: true, day: 3, time: "05:30" } },
      },
      w.ctx(),
    );
    expect(calibration.sentence.match(/day 3 at 05:30/g)).toHaveLength(1);
    expect(calibration.sentence).toBe(
      "Set the monthly critic calibration from on, day 1 at 06:00 (the default) to on, day 3 at 05:30: each month the critic grades the eval sets. Undo.",
    );
  });

  // W15-47 (design §5 rule 7): fast mode's card says an amount as every screen does ("$8.00"),
  // not as the provider's table does ("USD 8 / 40 per million input / output tokens").
  it("fast mode's card and its undo quote the price table's dollars (W15-47)", async () => {
    const w = await world();
    const human = { kind: "human" as const, id: w.human.id };
    const params = { key: "fast_mode", value: true, project: "game" };
    const card = await w.executor.plan({ name: "settings.set", params }, w.ctx());
    expect(card.ask).toContain(
      "at about $8.00 / $40.00 per million input / output tokens instead of $4.00 / $20.00, a 2x surcharge",
    );
    expect(card.ask).not.toMatch(/USD/);
    const asked = await w.executor.execute({ name: "settings.set", params, ctx: w.ctx() });
    if (asked.status !== "pending") throw new Error(`expected pending, got ${asked.status}`);
    const on = await w.executor.confirmByText(asked.pendingId, "yes", human);
    if (on.status !== "done") throw new Error(`expected done, got ${on.status}`);
    expect(on.sentence).not.toMatch(/USD/);
    expect(on.sentence).toContain("about $8.00 / $40.00");
    // Turning it off; its undo turns it back on, so it waits for a yes and its question
    // quotes the fast price too.
    const askedOff = await w.executor.execute({
      name: "settings.set",
      params: { ...params, value: false },
      ctx: w.ctx(),
    });
    if (askedOff.status !== "pending") throw new Error(`expected pending, got ${askedOff.status}`);
    const off = await w.executor.confirmByText(askedOff.pendingId, "yes", human);
    if (off.status !== "done") throw new Error(`expected done, got ${off.status}`);
    expect(off.sentence).toContain("at about $4.00 / $20.00 per million input / output tokens");
    const undo = await w.executor.undo(off.changeLogId, w.ctx());
    if (undo.status !== "pending") throw new Error(`expected pending, got ${undo.status}`);
    // W15B-16 (w15-words): a yes/no setting reads "on" or "off", never true, false or unset.
    expect(undo.card.ask).toContain("Put Opus fast mode for Game back to on?");
    expect(undo.card.ask).toContain("about $8.00 / $40.00");
    expect(JSON.stringify(undo)).not.toMatch(/USD/);
  });

  // W15-36, review of the fix: the New project dialog's project.create (switch on) set the
  // active project without the history project.switch keeps, so "go back" answered "there is no
  // previous project to go back to" (requirements Q.3).
  it("project.create with switch keeps 'go back': the project you were on is the one go back returns to (W15-36)", async () => {
    const w = await world();
    const active = async () =>
      (await w.store.human.mustGet(w.human.id)).notify_prefs[ACTIVE_PROJECT_KEY];
    done(
      await w.executor.execute({
        name: "project.switch",
        params: { project: "supplement" },
        ctx: w.ctx(),
      }),
    );
    // Supplement Site is active, PharmaWatch was before it; New project "Garden club".
    const created = done(
      await w.executor.execute({
        name: "project.create",
        params: { name: "Garden club", goal: "A page for the club" },
        ctx: w.ctx({ activeProjectId: w.supplement.id, source: "ui" }),
      }),
    );
    const garden = await w.store.project.byName("Garden club");
    expect(await active()).toBe(garden?.id);
    const back = done(
      await w.executor.execute({
        name: "project.switch",
        params: { back: true },
        ctx: w.ctx({ activeProjectId: garden?.id }),
      }),
    );
    expect(back.sentence).toBe("Switched back to Supplement Site. Undo.");
    expect(await active()).toBe(w.supplement.id);
    // Back again from there is Garden club, the project just left (not an older one).
    const again = done(
      await w.executor.execute({
        name: "project.switch",
        params: { back: true },
        ctx: w.ctx({ activeProjectId: w.supplement.id }),
      }),
    );
    expect(again.sentence).toBe("Switched back to Garden club. Undo.");
    // The creation's Undo while Garden club is active: Supplement Site is active again, and
    // "go back" never returns to the removed project.
    done(await w.executor.undo(created.changeLogId, w.ctx({ activeProjectId: garden?.id })));
    expect(await active()).toBe(w.supplement.id);
    const afterUndo = done(
      await w.executor.execute({
        name: "project.switch",
        params: { back: true },
        ctx: w.ctx({ activeProjectId: w.supplement.id }),
      }),
    );
    expect(afterUndo.sentence).toBe("Switched back to PharmaWatch. Undo.");
    await w.store.close();
  });

  // W15-36, review of the fix: the creation's Undo archived the project under its own name, so
  // New project with that name was refused ('There is already a project called "Garden club".')
  // for a project the person can no longer see.
  it("the creation's Undo frees the name: the removed project reads '<name> (removed)' and the name can be used again (W15-36)", async () => {
    const w = await world();
    const create = async () =>
      done(
        await w.executor.execute({
          name: "project.create",
          params: { name: "Garden club", goal: "A page for the club" },
          ctx: w.ctx({ source: "ui" }),
        }),
      );
    const first = await create();
    const firstId = (await w.store.project.byName("Garden club"))?.id as string;
    done(await w.executor.undo(first.changeLogId, w.ctx({ activeProjectId: firstId })));
    const removed = await w.store.project.mustGet(firstId);
    expect(removed.status).toBe("archived");
    expect(removed.name).toBe("Garden club (removed)");
    // The same name again works, and its Undo frees it once more without a clash.
    const second = await create();
    const secondId = (await w.store.project.byName("Garden club"))?.id as string;
    expect(secondId).not.toBe(firstId);
    done(await w.executor.undo(second.changeLogId, w.ctx({ activeProjectId: secondId })));
    expect((await w.store.project.mustGet(secondId)).name).toBe("Garden club (removed 2)");
    done(await create());
    // A name a live project has is still refused.
    expect(
      refused(
        await w.executor.execute({
          name: "project.create",
          params: { name: "Garden club" },
          ctx: w.ctx(),
        }),
      ).reason,
    ).toBe('There is already a project called "Garden club". Pick another name.');
    await w.store.close();
  });

  // W15-36, review of the fix: after the creation's Undo, the removed project's own changes
  // still offered Undo on Changes, as if the project were there, and its open cards stayed in
  // the Inbox.
  it("a removed project's other changes cannot be undone and say why; its open cards leave the Inbox (W15-36)", async () => {
    const w = await world();
    const created = done(
      await w.executor.execute({
        name: "project.create",
        params: { name: "Garden club", goal: "A page for the club" },
        ctx: w.ctx({ source: "ui" }),
      }),
    );
    const id = (await w.store.project.byName("Garden club"))?.id as string;
    const asked = await w.executor.execute({
      name: "budget.set",
      params: { scope: "project", amountUsd: 5, project: id },
      ctx: w.ctx({ activeProjectId: id, source: "ui" }),
    });
    if (asked.status !== "pending") throw new Error(`expected pending, got ${asked.status}`);
    const budget = done(
      await w.executor.confirmByText(asked.pendingId, "yes", { kind: "human", id: w.human.id }),
    );
    const card = await w.store.humanRequest.insert({
      kind: "approval",
      why: "Approve the plan for Garden club?",
      options: ["Approve and start", "Change the plan", "Reject"],
      human_id: w.human.id,
      project_id: id,
      risk: "low",
    });
    done(await w.executor.undo(created.changeLogId, w.ctx({ activeProjectId: id })));
    const row = await w.store.changeLog.mustGet(budget.changeLogId);
    expect(await w.executor.undoBlockedReason(row, w.ctx())).toBe(
      "the project Garden club was removed",
    );
    expect(refused(await w.executor.undo(budget.changeLogId, w.ctx())).reason).toMatch(
      /Garden club was removed/,
    );
    expect((await w.store.humanRequest.mustGet(card.id)).status).toBe("withdrawn");
    await w.store.close();
  });

  // ADR 0129 took "Chat asks first above" out; an install that changed it before still has the row.
  it("a change to a setting this version no longer has offers no Undo", async () => {
    const w = await world();
    const set = done(
      await w.executor.execute({
        name: "settings.set",
        params: { key: "quiet_hours", value: { start: "22:00", end: "07:00" } },
        ctx: w.ctx({ source: "ui" }),
      }),
    );
    const row = await w.store.changeLog.mustGet(set.changeLogId);
    const old = { ...row, before: { ...(row.before as object), key: "chat_ask_above" } };
    expect(await w.executor.undoBlockedReason(row, w.ctx())).toBeNull();
    expect(await w.executor.undoBlockedReason(old as typeof row, w.ctx())).toBe(
      "this version of Forerunner no longer has that setting",
    );
    await w.store.close();
  });

  // W15-36, the fix-up's bench walk: after "go back" from the new project and the creation's
  // Undo, the "Switched back to Old garden." row still offered Undo, which would make the
  // removed project the active one again.
  it("a switch away from a project whose creation was undone cannot be undone back to it (W15-36)", async () => {
    const w = await world();
    const created = done(
      await w.executor.execute({
        name: "project.create",
        params: { name: "Garden club", goal: "A page for the club" },
        ctx: w.ctx({ source: "ui" }),
      }),
    );
    const id = (await w.store.project.byName("Garden club"))?.id as string;
    const back = done(
      await w.executor.execute({
        name: "project.switch",
        params: { back: true },
        ctx: w.ctx({ activeProjectId: id }),
      }),
    );
    expect(back.sentence).toBe("Switched back to PharmaWatch. Undo.");
    done(await w.executor.undo(created.changeLogId, w.ctx({ activeProjectId: w.pharma.id })));
    // PharmaWatch was made active since: it stays active.
    expect((await w.store.human.mustGet(w.human.id)).notify_prefs[ACTIVE_PROJECT_KEY]).toBe(
      w.pharma.id,
    );
    const row = await w.store.changeLog.mustGet(back.changeLogId);
    expect(await w.executor.undoBlockedReason(row, w.ctx())).toBe(
      "the project Garden club was removed",
    );
    await w.store.close();
  });
});

/**
 * l3-chat-claims (live check 3, L3-run-9): "research may read any public website again" on a
 * project limited to one site was read back as "Research reads any public website except the
 * ones listed, …", and the change's sentence said the same, with no never list set (design §5
 * rule 4: true now).
 */
describe("l3-chat-claims, run L3", () => {
  it("the web access read-back and change sentence say 'except the ones listed' only when some are listed (L3-run-9)", async () => {
    const w = await world();
    const human = { kind: "human" as const, id: w.human.id };
    const set = (value: unknown) =>
      w.executor.execute({
        name: "settings.set",
        params: { key: "web_access", value, project: "Game" },
        ctx: w.ctx({ actor: { kind: "agent", id: w.agent.id } }),
      });
    done(await set({ mode: "only", only: ["developer.mozilla.org"] }));
    // Widening to any public website, no never list: the yes is asked in true words.
    const asked = await set({ mode: "any" });
    if (asked.status !== "pending") throw new Error(`expected pending, got ${asked.status}`);
    expect(asked.readback).toBe(
      "Set web pages research may read for Game to any public website? Research reads any public website, on the API key and on the subscription.",
    );
    const yes = done(await w.executor.confirmByText(asked.pendingId, "yes", human));
    expect(yes.sentence).toBe(
      "Set web pages research may read for Game from only developer.mozilla.org to any public website: research reads any public website, on the API key and on the subscription. Undo.",
    );
    // With a never list, its sites are the ones listed.
    const never = done(await set({ mode: "any", never: ["facebook.com"] }));
    expect(never.sentence).toBe(
      "Set web pages research may read for Game from any public website to any public website, never facebook.com: research reads any public website except the ones listed, on the API key and on the subscription. Undo.",
    );
    expect(`${asked.readback} ${yes.sentence}`).not.toContain("except");
  });
});

/**
 * l3-small, run L3 (live check 3, L3-run-6): a word a same-title refusal offered stopped picking
 * its task once the tasks changed, because `findTask` tested it only against the kind of tag the
 * refusal would name now. Any word that tells the tasks apart picks one; the refusal's sentence
 * is the one W15-37 built.
 */
describe("l3-small, run L3: same-title words keep picking after a change (L3-run-6)", () => {
  const reopen = (w: Awaited<ReturnType<typeof world>>, words: string) =>
    w.executor.execute({
      name: "task.reopen",
      params: { task: words, project: "Game" },
      ctx: w.ctx({ source: "ui" }),
    });

  it("'(the done one)' still picks the done task after both got their own pull request", async () => {
    const w = await world();
    const t = (status: string) =>
      w.store.task.insert({ project_id: w.game.id, title: "Write the notes", status } as never);
    const doneOne = await t("done");
    const cancelledOne = await t("cancelled");
    const offered = refused(await reopen(w, "Write the notes"));
    expect(offered.reason).toBe(
      'Two tasks are called "Write the notes": the done one and the cancelled one. Say which, for example "Write the notes (the done one)".',
    );
    // Each gets its own pull request: the refusal now names them by number...
    for (const [row, n] of [
      [doneOne, 17],
      [cancelledOne, 18],
    ] as const)
      await w.store.task.patch(row.id, { pr_url: `https://github.com/o/game/pull/${n}` });
    expect(refused(await reopen(w, "Write the notes")).reason).toBe(
      'Two tasks are called "Write the notes": #17 and #18. Say which, for example "Write the notes #17".',
    );
    // ...and the word it offered before still picks the done one.
    done(await reopen(w, "Write the notes (the done one)"));
    expect((await w.store.task.mustGet(doneOne.id)).status).toBe("ready");
    expect((await w.store.task.mustGet(cancelledOne.id)).status).toBe("cancelled");
    await w.store.close();
  });

  it("'#17' still picks its task after a third task of that title arrives without a pull request", async () => {
    const w = await world();
    const t = (pr?: number) =>
      w.store.task.insert({
        project_id: w.game.id,
        title: "Write the guide",
        status: "done",
        ...(pr ? { pr_url: `https://github.com/o/game/pull/${pr}` } : {}),
      } as never);
    const a = await t(17);
    w.clock.advance(60_000);
    const b = await t(18);
    w.clock.advance(60_000);
    const c = await t();
    expect(refused(await reopen(w, "Write the guide")).reason).toBe(
      'Three tasks are called "Write the guide": the first one, the second one and the third one. Say which, for example "Write the guide (the first one)".',
    );
    done(await reopen(w, "Write the guide #17"));
    expect((await w.store.task.mustGet(a.id)).status).toBe("ready");
    expect((await w.store.task.mustGet(b.id)).status).toBe("done");
    // Now "the done one" is not one task (two are done), the age words still are.
    expect(refused(await reopen(w, "Write the guide (the done one)")).reason).toMatch(
      /^Three tasks are called "Write the guide"/,
    );
    done(await reopen(w, "Write the guide (the newest one)"));
    expect((await w.store.task.mustGet(c.id)).status).toBe("ready");
    expect((await w.store.task.mustGet(b.id)).status).toBe("done");
    await w.store.close();
  });
});

/**
 * w8-together (L4i-left-20, live check 4's L4-money-215): "pause Write the guide (the older one)"
 * with two tasks of that title read back 'Pause "Write the guide"? ...' and the line after Yes
 * named the title only, so the person could not tell which of the two moved. A move's read-back
 * and its sentence name the task as the same-title words do: its pull request when each has
 * its own, else its age (a state word would change with the move itself).
 */
describe("w8-together, wave 8: a move names which of two same-titled tasks it moves (L4i-left-20)", () => {
  it("chat's pause of 'the older one' reads back and says '\"Write the guide\" (the older one)'; a task whose title is its own is named as before", async () => {
    const w = await world();
    const human = { kind: "human" as const, id: w.human.id };
    const older = await w.store.task.insert({
      project_id: w.game.id,
      title: "Write the guide",
      status: "ready",
    } as never);
    w.clock.advance(60_000);
    const newer = await w.store.task.insert({
      project_id: w.game.id,
      title: "Write the guide",
      status: "ready",
    } as never);
    await w.store.task.insert({
      project_id: w.game.id,
      title: "Write the FAQ",
      status: "ready",
    } as never);
    const pause = (task: string) =>
      w.executor.execute({
        name: "task.pause",
        params: { task, project: "Game" },
        // Read back (after a record, as on a question), so both its lines are seen.
        ctx: w.ctx({ source: "chat", wordsUsed: `pause ${task}`, recordsRead: true }),
      });
    const asked = await pause("Write the guide (the older one)");
    if (asked.status !== "pending") throw new Error(`expected pending, got ${asked.status}`);
    expect(asked.readback).toBe(
      'Pause "Write the guide" (the older one)? No session runs it until you press Resume.',
    );
    const yes = done(await w.executor.confirmByText(asked.pendingId, "yes", human));
    expect(yes.sentence).toBe(
      'Paused "Write the guide" (the older one): no session runs it until you press Resume.',
    );
    expect((await w.store.task.mustGet(older.id)).status).toBe("needs_human");
    expect((await w.store.task.mustGet(newer.id)).status).toBe("ready");
    // Each with its own pull request: the number tells them apart.
    await w.store.task.update(newer.id, (await w.store.task.mustGet(newer.id)).version, {
      pr_url: "https://github.com/o/game/pull/18",
    } as never);
    await w.store.task.update(older.id, (await w.store.task.mustGet(older.id)).version, {
      pr_url: "https://github.com/o/game/pull/17",
    } as never);
    const byNumber = await pause("Write the guide #18");
    if (byNumber.status !== "pending") throw new Error(`expected pending, got ${byNumber.status}`);
    expect(byNumber.readback).toBe(
      'Pause "Write the guide" (#18)? No session runs it until you press Resume.',
    );
    // A title no other task has: named by its title alone.
    const own = await pause("Write the FAQ");
    if (own.status !== "pending") throw new Error(`expected pending, got ${own.status}`);
    expect(own.readback).toBe('Pause "Write the FAQ"? No session runs it until you press Resume.');
  });
});
