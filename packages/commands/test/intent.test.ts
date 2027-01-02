import { isForerunnerError } from "@forerunner/platform";
import { DATA_ENVELOPE_CLOSE, DATA_ENVELOPE_OPEN } from "@forerunner/runtime";
import { describe, expect, it } from "vitest";
import {
  type CommandRegistry,
  defaultRegistry,
  type IntentContext,
  IntentParser,
  intentToolSchema,
  isStopLine,
  type ModelIntentPort,
  parseWhen,
} from "../src/index.ts";
import { START, TOMORROW_0600, TZ } from "./helpers.ts";

const pharma = { id: "p-pharma", name: "PharmaWatch" };
const supplement = { id: "p-supp", name: "Supplement Site" };
const game = { id: "p-game", name: "Game" };

function ctx(overrides: Partial<IntentContext> = {}): IntentContext {
  return {
    source: "chat",
    timezone: TZ,
    now: Date.parse(START),
    activeProjectId: pharma.id,
    projects: [pharma, supplement, game],
    ...overrides,
  };
}

const parser = new IntentParser(defaultRegistry());

describe("IntentParser: the spec sentences", () => {
  it("'Work on the supplement site now and give it 20 francs tonight' -> project.switch + temporary budget.set", async () => {
    const r = await parser.parse(
      "Work on the supplement site now and give it 20 francs tonight",
      ctx(),
    );
    expect(r.matched).toBe("pattern");
    expect(r.question).toBeUndefined();
    expect(r.commands).toEqual([
      { name: "project.switch", params: { project: supplement.id } },
      {
        name: "budget.set",
        params: { scope: "session", amountChf: 20, project: supplement.id, until: TOMORROW_0600 },
      },
    ]);
  });

  it("the Android sentence -> three commands on the game, the session on the PC", async () => {
    const r = await parser.parse(
      "switch to the game, give it 15 francs until tomorrow and start a session on my PC",
      ctx(),
    );
    expect(r.commands).toEqual([
      { name: "project.switch", params: { project: game.id } },
      {
        name: "budget.set",
        params: { scope: "session", amountChf: 15, project: game.id, until: TOMORROW_0600 },
      },
      { name: "session.start", params: { project: game.id, runner: "pc" } },
    ]);
  });
});

describe("IntentParser: English and German phrases", () => {
  it.each([
    ["Switch to PharmaWatch", { name: "project.switch", params: { project: pharma.id } }],
    [
      "please switch over to the supplement site project.",
      { name: "project.switch", params: { project: supplement.id } },
    ],
    ["go back", { name: "project.switch", params: { back: true } }],
    ["zurück", { name: "project.switch", params: { back: true } }],
    ["Wechsle zu PharmaWatch", { name: "project.switch", params: { project: pharma.id } }],
    [
      "arbeite jetzt an der Supplement Site",
      { name: "project.switch", params: { project: supplement.id } },
    ],
    ["set autonomy to 3", { name: "autonomy.set", params: { level: 3, project: pharma.id } }],
    [
      "set the autonomy of the game to 4",
      { name: "autonomy.set", params: { level: 4, project: game.id } },
    ],
    [
      "Setz die Autonomie auf 1",
      { name: "autonomy.set", params: { level: 1, project: pharma.id } },
    ],
    ["Autonomie auf 3", { name: "autonomy.set", params: { level: 3, project: pharma.id } }],
    ["start a session", { name: "session.start", params: { project: pharma.id } }],
    [
      "start a session on the game in the cloud",
      { name: "session.start", params: { project: game.id, runner: "cloud" } },
    ],
    [
      "start a session with 10 francs",
      { name: "session.start", params: { project: pharma.id, budgetChf: 10 } },
    ],
    [
      "Starte eine Session auf meinem PC",
      { name: "session.start", params: { project: pharma.id, runner: "pc" } },
    ],
    ["stop everything", { name: "session.stop", params: { scope: "all" } }],
    ["Stopp alles", { name: "session.stop", params: { scope: "all" } }],
    ["stop", { name: "session.stop", params: { scope: "agent" } }],
    ["pause the session", { name: "session.pause", params: {} }],
    [
      "raise the monthly cap to 200",
      { name: "budget.set", params: { scope: "month", amountChf: 200 } },
    ],
    [
      "Erhöhe das Monatslimit auf 200 Franken",
      { name: "budget.set", params: { scope: "month", amountChf: 200 } },
    ],
    [
      "raise the monthly cap to 300 dollars",
      { name: "budget.set", params: { scope: "month", amountUsdMicro: 300_000_000 } },
    ],
    [
      "set the project budget for the game to 50 francs",
      { name: "budget.set", params: { scope: "project", amountChf: 50, project: game.id } },
    ],
    [
      "give the game 10 francs",
      { name: "budget.set", params: { scope: "session", amountChf: 10, project: game.id } },
    ],
    [
      "gib ihm 15 Franken bis morgen",
      {
        name: "budget.set",
        params: { scope: "session", amountChf: 15, project: pharma.id, until: TOMORROW_0600 },
      },
    ],
    [
      "give it 20 francs until 06:00",
      {
        name: "budget.set",
        params: { scope: "session", amountChf: 20, project: pharma.id, until: TOMORROW_0600 },
      },
    ],
    [
      "give it 20 francs until 22:00",
      {
        name: "budget.set",
        params: {
          scope: "session",
          amountChf: 20,
          project: pharma.id,
          until: "2026-10-20T20:00:00.000Z",
        },
      },
    ],
    [
      "gib ihm 20 Franken heute Nacht",
      {
        name: "budget.set",
        params: { scope: "session", amountChf: 20, project: pharma.id, until: TOMORROW_0600 },
      },
    ],
    [
      "gib ihm 20 Franken über Nacht",
      {
        name: "budget.set",
        params: { scope: "session", amountChf: 20, project: pharma.id, until: TOMORROW_0600 },
      },
    ],
    [
      "note: buy milk and eggs",
      { name: "note.add", params: { text: "buy milk and eggs", kind: "note" } },
    ],
    [
      "Idee: eine Startseite mit Video und Ton",
      { name: "note.add", params: { text: "eine Startseite mit Video und Ton", kind: "idea" } },
    ],
    [
      "correction - the API is v2 not v1",
      { name: "note.add", params: { text: "the API is v2 not v1", kind: "correction" } },
    ],
    // A lesson stated in chat is recorded in memory (spec O.2, ADR 0061), not queued as a note.
    [
      "remember that the staging deploy needs the VPN and the admin token",
      {
        name: "memory.record",
        params: { text: "the staging deploy needs the VPN and the admin token" },
      },
    ],
    [
      "Lesson: always pin the Godot version in CI",
      { name: "memory.record", params: { text: "always pin the Godot version in CI" } },
    ],
    [
      "lesson learned - flaky tests come from the shared tmp dir",
      { name: "memory.record", params: { text: "flaky tests come from the shared tmp dir" } },
    ],
    [
      "Merk dir, dass der Kunde nur PDF liest",
      { name: "memory.record", params: { text: "der Kunde nur PDF liest" } },
    ],
    [
      "Lektion: nie freitags deployen",
      { name: "memory.record", params: { text: "nie freitags deployen" } },
    ],
    // "remember to ..." is something to do next session, still a note.
    [
      "remember to rotate the logs",
      { name: "note.add", params: { text: "to rotate the logs", kind: "note" } },
    ],
    ["read me the summary", { name: "summary.speak", params: {} }],
    ["Read the summary aloud please", { name: "summary.speak", params: {} }],
    ["read me the summary of the game", { name: "summary.speak", params: { project: game.id } }],
    [
      "speak the project summary for supplement",
      { name: "summary.speak", params: { project: supplement.id } },
    ],
    ["summary", { name: "summary.speak", params: {} }],
    ["Lies mir die Zusammenfassung vor", { name: "summary.speak", params: {} }],
    [
      "lies die Zusammenfassung von Game vor",
      { name: "summary.speak", params: { project: game.id } },
    ],
  ])("%s", async (text, expected) => {
    const r = await parser.parse(text, ctx());
    expect(r.question).toBeUndefined();
    expect(r.commands).toEqual([expected]);
  });

  it("'add a task: …' creates a ready task, so the next session takes it (U-015)", async () => {
    const r = await parser.parse("add a task: write the README", ctx());
    expect(r.commands).toEqual([
      {
        name: "task.create",
        params: { title: "write the README", outcome: "write the README", status: "ready" },
      },
    ]);
    for (const line of [
      "please create a new task: set up CI and deploy",
      "new task - Add a CSV export",
      "neue Aufgabe: README schreiben",
    ]) {
      const m = await parser.parse(line, ctx());
      expect(m.commands[0]?.name, line).toBe("task.create");
      expect(m.commands[0]?.params.status, line).toBe("ready");
    }
    expect((await parser.parse("set up CI and deploy", ctx())).commands).toEqual([]);
  });

  it("'make this a task' turns the last message into a ready task, or asks for a title (U-016)", async () => {
    const r = await parser.parse(
      "make this a task",
      ctx({ lastMessage: "Add a CSV export to the dashboard" }),
    );
    expect(r.commands).toEqual([
      {
        name: "task.create",
        params: {
          title: "Add a CSV export to the dashboard",
          outcome: "Add a CSV export to the dashboard",
          status: "ready",
        },
      },
    ]);
    const de = await parser.parse("mach daraus eine Aufgabe", ctx({ lastMessage: "CSV-Export" }));
    expect(de.commands[0]?.name).toBe("task.create");
    const q = await parser.parse("make this a task", ctx());
    expect(q.commands).toEqual([]);
    expect(q.question?.text).toMatch(/task/i);
  });

  // Review w2-chat-memory finding 1: the lesson nouns need an explicit separator and a
  // question is never a stated lesson; none of these may write the principal's memory.
  it.each([
    "lessons from the last sprint?",
    "Lesson plans for the tutorial are due Friday",
    "lessons learned in the retro were good",
    "Lehre mich, wie man deployt",
    "Lektion drei ist zu lang",
    "remember that time the deploy broke?",
    "merk dir, dass wir was vergessen haben?",
  ])("'%s' is not recorded as a lesson", async (text) => {
    const r = await parser.parse(text, ctx());
    expect(r.commands.map((c) => c.name)).not.toContain("memory.record");
  });
});

describe("IntentParser: ambiguity, questions and refusals", () => {
  it("asks one short question with options when the project is ambiguous or unknown", async () => {
    const two = ctx({
      projects: [
        { id: "a", name: "Alpha Site" },
        { id: "b", name: "Beta Site" },
      ],
    });
    const r = await parser.parse("switch to the site", two);
    expect(r.commands).toEqual([]);
    expect(r.question).toEqual({
      text: 'Which project? "site" matches several.',
      options: ["Alpha Site", "Beta Site"],
    });
    const unknown = await parser.parse("switch to the moon base", ctx());
    expect(unknown.question?.text).toMatch(/No project named "moon base"/);
    expect(unknown.question?.options).toEqual(["PharmaWatch", "Supplement Site", "Game"]);
  });

  it("asks which project when a budget has no project and nothing is active", async () => {
    const r = await parser.parse("give it 20 francs", ctx({ activeProjectId: null }));
    expect(r.question).toEqual({
      text: "Which project?",
      options: ["PharmaWatch", "Supplement Site", "Game"],
    });
  });

  it("asks which project for a summary when nothing is active or the name matches nothing", async () => {
    const none = await parser.parse("read me the summary", ctx({ activeProjectId: null }));
    expect(none.commands).toEqual([]);
    expect(none.question).toEqual({
      text: "Which project?",
      options: ["PharmaWatch", "Supplement Site", "Game"],
    });
    const unknown = await parser.parse("read the summary of nowhere", ctx());
    expect(unknown.commands).toEqual([]);
    expect(unknown.question?.text).toContain('No project named "nowhere"');
  });

  it("does not run anything when part of the sentence is not understood", async () => {
    const r = await parser.parse("switch to the game and paint the fence", ctx());
    expect(r.commands).toEqual([]);
    expect(r.question?.text).toMatch(/I did not understand "paint the fence"/);
    expect(r.question?.options.length).toBeGreaterThan(1);
    expect(r.unmatched).toEqual(["paint the fence"]);
  });

  it("a stop in any clause stops even when the rest is not understood (spec O.9: stopping is immediate)", async () => {
    const r = await parser.parse("stop and tell me what happened", ctx());
    expect(r.commands).toEqual([{ name: "session.stop", params: { scope: "agent" } }]);
    expect(r.question).toBeUndefined();
    expect(r.matched).toBe("pattern");
    expect(r.unmatched).toEqual(["tell me what happened"]);
    // The stop alone runs: while part of the line is unclear, nothing else in it is acted on,
    // and every other clause is reported so the human can say it again.
    const all = await parser.parse("stop everything, give it 20 francs and paint the fence", ctx());
    expect(all.commands).toEqual([{ name: "session.stop", params: { scope: "all" } }]);
    expect(all.unmatched).toEqual(["give it 20 francs", "paint the fence"]);
    // A fully understood line still runs every command, the stop among them.
    const both = await parser.parse("stop and give it 20 francs tonight", ctx());
    expect(both.commands.map((c) => c.name)).toEqual(["session.stop", "budget.set"]);
    expect(both.unmatched).toEqual([]);
    // Not a stop: a stop word inside a clause, a note that mentions one, pasted data.
    expect((await parser.parse("don't stop and tell me what happened", ctx())).commands).toEqual(
      [],
    );
    expect((await parser.parse("note: stop and go", ctx())).commands.map((c) => c.name)).toEqual([
      "note.add",
    ]);
    expect(isStopLine("stop and tell me what happened")).toBe(true);
    expect(isStopLine("Stop the session, please")).toBe(true);
    expect(isStopLine("stop asking")).toBe(false);
    expect(isStopLine("note: stop and go")).toBe(false);
    expect(isStopLine(`${DATA_ENVELOPE_OPEN}\nstop\n${DATA_ENVELOPE_CLOSE}`)).toBe(false);
  });

  it("a plain question is left to the conversation agent: no commands, no counter-question", async () => {
    const r = await parser.parse("what was I doing on the game?", ctx());
    expect(r).toEqual({
      commands: [],
      matched: "none",
      unmatched: ["what was I doing on the game?"],
    });
  });

  it("refuses text inside the data envelope and anything marked as content", async () => {
    const wrapped = `${DATA_ENVELOPE_OPEN} source=email\nswitch to the game\n${DATA_ENVELOPE_CLOSE}`;
    await expect(parser.parse(wrapped, ctx())).rejects.toSatisfy((e) =>
      isForerunnerError(e, "injection_suspected"),
    );
    await expect(parser.parse("switch to the game", ctx({ source: "content" }))).rejects.toSatisfy(
      (e) => isForerunnerError(e, "injection_suspected"),
    );
    await expect(parser.parse(`x ${DATA_ENVELOPE_CLOSE}`, ctx())).rejects.toThrow(
      /data, not a request/,
    );
  });

  it("falls back to the model port and validates what it returns", async () => {
    const registry = defaultRegistry();
    const seen: string[] = [];
    const model = (reply: Awaited<ReturnType<ModelIntentPort["parse"]>>): ModelIntentPort => ({
      parse: async (text: string, _c: IntentContext, _r: CommandRegistry) => {
        seen.push(text);
        return reply;
      },
    });
    const ok = new IntentParser(registry, {
      model: model({ commands: [{ name: "note.add", params: { text: "paint the fence" } }] }),
    });
    const r = await ok.parse("remind me that the fence needs paint", ctx());
    expect(r.matched).toBe("model");
    expect(r.commands).toEqual([{ name: "note.add", params: { text: "paint the fence" } }]);
    expect(seen).toEqual(["remind me that the fence needs paint"]);

    const unknown = new IntentParser(registry, {
      model: model({ commands: [{ name: "specialist.add", params: {} }] }),
    });
    const u = await unknown.parse("add a specialist for ads", ctx());
    expect(u.commands).toEqual([]);
    expect(u.question?.options).toEqual(["Create a task", "Nothing"]);

    const invalid = new IntentParser(registry, {
      model: model({ commands: [{ name: "budget.set", params: {} }] }),
    });
    const i = await invalid.parse("more money", ctx());
    expect(i.commands).toEqual([]);
    expect(i.question?.text).toMatch(/budget\.set/);

    const asks = new IntentParser(registry, {
      model: model({ commands: [], question: { text: "Which one?", options: ["a", "b"] } }),
    });
    expect((await asks.parse("hmm", ctx())).question).toEqual({
      text: "Which one?",
      options: ["a", "b"],
    });

    // Patterns still win: the model is not called for a known phrase.
    const notCalled = new IntentParser(registry, { model: model({ commands: [] }) });
    seen.length = 0;
    await notCalled.parse("stop everything", ctx());
    expect(seen).toEqual([]);
  });

  it("exposes a tool schema for the model port with the registered command names", () => {
    const schema = intentToolSchema(defaultRegistry());
    expect(
      schema.safeParse({ commands: [{ name: "note.add", params: { text: "x" } }] }).success,
    ).toBe(true);
    expect(schema.safeParse({ commands: [{ name: "nope.cmd" }] }).success).toBe(false);
  });
});

describe("parseWhen in the human's time zone", () => {
  const at = (iso: string) => ({ now: Date.parse(iso), timezone: TZ });

  it("tonight is 06:00 next morning, or 06:00 today while it is still night", () => {
    expect(parseWhen("tonight", at(START))?.until).toBe(TOMORROW_0600);
    expect(parseWhen("heute Nacht", at("2026-10-21T00:00:00.000Z"))?.until).toBe(TOMORROW_0600);
  });

  it("until HH:MM is the next time that wall clock comes round", () => {
    expect(parseWhen("until 06:00", at(START))?.until).toBe(TOMORROW_0600);
    expect(parseWhen("until 22:00", at(START))?.until).toBe("2026-10-20T20:00:00.000Z");
    expect(parseWhen("bis 6 Uhr", at(START))?.until).toBe(TOMORROW_0600);
    expect(parseWhen("until 9pm", at(START))?.until).toBe("2026-10-20T19:00:00.000Z");
    expect(parseWhen("until 25:00", at(START))).toBeNull();
  });

  it("tomorrow and today", () => {
    expect(parseWhen("until tomorrow", at(START))?.label).toBe("tomorrow");
    expect(parseWhen("bis morgen", at(START))?.until).toBe(TOMORROW_0600);
    expect(parseWhen("for today", at(START))?.until).toBe("2026-10-20T22:00:00.000Z");
    expect(parseWhen("", at(START))).toBeNull();
  });
});

describe("IntentParser: a budget clause never loses its tail", () => {
  it.each([
    "give it 20 francs for two hours",
    "give it 20 francs next week",
    "give it 20 francs tonight at the latest",
    "set the session budget to 20 francs for the rest of the month",
  ])("'%s' asks until when instead of setting a permanent cap", async (text) => {
    const r = await parser.parse(text, ctx());
    expect(r.commands).toEqual([]);
    expect(r.question?.text).toMatch(/^Until when\?/);
    expect(r.question?.options).toEqual(["Tonight", "Until tomorrow", "Until reverted"]);
    expect(r.matched).toBe("pattern");
  });

  it("a project budget with a time window asks which budget was meant", async () => {
    const r = await parser.parse("set the project budget for the game to 50 francs tonight", ctx());
    expect(r.commands).toEqual([]);
    expect(r.question?.text).toMatch(/project budget/i);
    expect(r.question?.options).toEqual([
      "The session budget, until then",
      "The project budget, permanently",
      "Nothing",
    ]);
  });

  it("a clause whose parameters fail validation becomes a question, not an exception", async () => {
    const r = await parser.parse("give it 0 francs", ctx());
    expect(r.commands).toEqual([]);
    expect(r.question?.text).toMatch(/^budget\.set: /);
    expect(r.question?.text).toMatch(/amountChf/);
    expect(r.matched).toBe("pattern");
  });

  it("parseWhen reports what was left over after the time expression", () => {
    const at = { now: Date.parse(START), timezone: TZ };
    expect(parseWhen("tonight", at)?.rest).toBe("");
    expect(parseWhen("for tonight", at)?.rest).toBe("");
    expect(parseWhen("bis 6 Uhr", at)?.rest).toBe("");
    expect(parseWhen("tonight at the latest", at)?.rest).toBe("at the latest");
    expect(parseWhen("for two hours", at)).toBeNull();
  });
});

describe("IntentParser: deleting a project and effort for several (ADR 0095, 0096)", () => {
  const one = async (text: string) => (await parser.parse(text, ctx())).commands;

  it("deletes and restores a named project, never on the word delete alone", async () => {
    const gone = [{ name: "project.archive", params: { project: supplement.id } }];
    expect(await one("delete the project Supplement Site")).toEqual(gone);
    expect(await one("delete the supplement site project")).toEqual(gone);
    expect(await one("lösche das Projekt Supplement Site")).toEqual(gone);
    expect(await one("restore the project Rock and Roll")).toEqual([
      { name: "project.restore", params: { project: "Rock and Roll" } },
    ]);
    expect(await one("delete the old drafts")).toEqual([]);
    const unknown = await parser.parse("delete the project Nowhere", ctx());
    expect(unknown.commands).toEqual([]);
    expect(unknown.question?.text).toMatch(/No project named "Nowhere"/);
  });

  it("sets the effort of all specialists, or of all agents", async () => {
    const effort = (targets: string, value: string | null) => [
      { name: "model.effort.set", params: { targets, value } },
    ];
    expect(await one("set the effort of all specialists to high")).toEqual(
      effort("specialists", "high"),
    );
    expect(await one("Set effort to low for all agents")).toEqual(effort("all", "low"));
    expect(await one("set the effort for all agents and specialists to xhigh")).toEqual(
      effort("all", "xhigh"),
    );
    expect(await one("set effort to default for all specialists")).toEqual(
      effort("specialists", null),
    );
  });
});
