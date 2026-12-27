import { isForerunnerError } from "@forerunner/platform";
import { DATA_ENVELOPE_CLOSE, DATA_ENVELOPE_OPEN } from "@forerunner/runtime";
import { describe, expect, it } from "vitest";
import {
  type CommandRegistry,
  defaultRegistry,
  fixTasksAskOf,
  goOnTaskOf,
  type IntentContext,
  IntentParser,
  intentToolSchema,
  isStopLine,
  type ModelIntentPort,
  parseWhen,
  taskTitleOf,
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
  it("'Work on the supplement site now and give it 20 dollars tonight' -> project.switch + temporary budget.set", async () => {
    const r = await parser.parse(
      "Work on the supplement site now and give it 20 dollars tonight",
      ctx(),
    );
    expect(r.matched).toBe("pattern");
    expect(r.question).toBeUndefined();
    expect(r.commands).toEqual([
      { name: "project.switch", params: { project: supplement.id } },
      {
        name: "budget.set",
        params: { scope: "session", amountUsd: 20, project: supplement.id, until: TOMORROW_0600 },
      },
    ]);
  });

  it("the Android sentence -> three commands on the game, the session on the PC", async () => {
    const r = await parser.parse(
      "switch to the game, give it 15 dollars until tomorrow and start a session on my PC",
      ctx(),
    );
    expect(r.commands).toEqual([
      { name: "project.switch", params: { project: game.id } },
      {
        name: "budget.set",
        params: { scope: "session", amountUsd: 15, project: game.id, until: TOMORROW_0600 },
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
      { name: "cloud.start", params: { project: game.id } },
    ],
    [
      "start a session with 10 dollars",
      { name: "session.start", params: { project: pharma.id, budgetUsd: 10 } },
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
      { name: "budget.set", params: { scope: "month", amountUsd: 200 } },
    ],
    [
      "set the monthly cap to 1,000",
      { name: "budget.set", params: { scope: "month", amountUsd: 1000 } },
    ],
    [
      "set the monthly cap to 50 cents",
      { name: "budget.set", params: { scope: "month", amountUsd: 0.5 } },
    ],
    [
      "set the monthly cap to 2k",
      { name: "budget.set", params: { scope: "month", amountUsd: 2000 } },
    ],
    [
      "Erhöhe das Monatslimit auf 200 Dollar",
      { name: "budget.set", params: { scope: "month", amountUsd: 200 } },
    ],
    [
      "raise the monthly cap to 300 dollars",
      { name: "budget.set", params: { scope: "month", amountUsd: 300 } },
    ],
    [
      "set the project budget for the game to 50 dollars",
      { name: "budget.set", params: { scope: "project", amountUsd: 50, project: game.id } },
    ],
    [
      "give the game 10 dollars",
      { name: "budget.set", params: { scope: "session", amountUsd: 10, project: game.id } },
    ],
    [
      "gib ihm 15 Dollar bis morgen",
      {
        name: "budget.set",
        params: { scope: "session", amountUsd: 15, project: pharma.id, until: TOMORROW_0600 },
      },
    ],
    [
      "give it 20 dollars until 06:00",
      {
        name: "budget.set",
        params: { scope: "session", amountUsd: 20, project: pharma.id, until: TOMORROW_0600 },
      },
    ],
    [
      "give it 20 dollars until 22:00",
      {
        name: "budget.set",
        params: {
          scope: "session",
          amountUsd: 20,
          project: pharma.id,
          until: "2026-10-20T20:00:00.000Z",
        },
      },
    ],
    [
      "gib ihm 20 Dollar heute Nacht",
      {
        name: "budget.set",
        params: { scope: "session", amountUsd: 20, project: pharma.id, until: TOMORROW_0600 },
      },
    ],
    [
      "gib ihm 20 Dollar über Nacht",
      {
        name: "budget.set",
        params: { scope: "session", amountUsd: 20, project: pharma.id, until: TOMORROW_0600 },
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

  it.each([
    "give it 20 francs",
    "give it 20 francs tonight",
    "gib ihm 20 Franken",
    "raise the monthly cap to CHF 200",
    "set the project budget for the game to 50 francs",
    "start a session with 10 euros",
  ])("%s: another currency is asked about, never taken as dollars", async (text) => {
    const r = await parser.parse(text, ctx());
    expect(r.commands).toEqual([]);
    expect(r.question?.text).toBe(
      'Forerunner counts in US dollars. Give the amount in dollars, like "$5".',
    );
  });

  it("'add a task: …' creates a ready task, so the next session takes it (U-015)", async () => {
    const r = await parser.parse("add a task: write the README", ctx());
    expect(r.commands).toEqual([
      {
        name: "task.create",
        params: { title: "Write the README", outcome: "write the README", status: "ready" },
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

  it("a task said in a sentence gets a title: no leading 'to' or 'please', cut at a word under 80 characters, the full words its outcome (phase E, live walk 2 C2)", async () => {
    const said =
      "to write a README that explains how to open the page and what each section of the page is for, with screenshots";
    const r = await parser.parse(`Add a task ${said}`, ctx());
    const title = "Write a README that explains how to open the page and what each section…";
    expect(r.commands).toEqual([
      { name: "task.create", params: { title, outcome: said, status: "ready" } },
    ]);
    expect(title.length).toBeLessThanOrEqual(80);
    for (const [line, expected] of [
      ["add a task: please write the FAQ", "Write the FAQ"],
      ["add a task: can you write the FAQ?", "Write the FAQ"],
      ["add a task for later: write the FAQ", "Write the FAQ"],
      [
        // Live walk 2 #8: the title was this sentence cut at 80 characters mid-word.
        "Please add a task: make a 404.html 'page not found' page in the same style as the others, with a link home",
        "Make a 404.html 'page not found' page in the same style as the others…",
      ],
    ] as const) {
      const m = await parser.parse(line, ctx());
      expect(m.commands[0]?.params.title, line).toBe(expected);
    }
    expect(taskTitleOf("to do it")).toBe("Do it");
    expect(taskTitleOf("x".repeat(120))).toBe(`X${"x".repeat(78)}…`);
  });

  it("a task with settings of its own is left to the agent, which can set them (ADR 0132)", async () => {
    for (const line of [
      "Add a task with full review: a small Node script that prints the next meeting date",
      "add a task: write the opening page, with a full review",
      "add a task after the shop page: a page with the opening hours",
      "add a task: write the opening page with a budget of $2",
      "add a task: write the opening page for at most $1.50",
      "add a task as a draft: rewrite the about page",
      "add a task: write the opening page with a $2 budget",
      "add a task: write the opening page, budget $2",
      "add a task: write the opening page, max $2",
      "add a task: write the opening page (draft)",
      "add a task: write the opening page, high risk",
      "add a task: write the opening page and let me sign it off",
      "add a task: write the opening page, critic review tier 3",
      "add a task: write the opening page, spend no more than 2 dollars",
      "add a task: write the opening page after the shop page",
      "add a task: write the opening page, depends on the shop page",
      "add a task: write the opening page, no review",
      "add a task: write the opening page without a review",
      "add a task: write the opening page once the shop page is done",
      "neue Aufgabe: Startseite schreiben, sobald die Preisliste fertig ist",
      "add a task: change the prices, with my sign-off",
      "neue Aufgabe: Startseite schreiben, mit voller Prüfung",
    ]) {
      const r = await parser.parse(line, ctx());
      expect(r.commands, line).toEqual([]);
    }
    // Words of the work itself that only look like a setting stay a task at once.
    for (const [line, title] of [
      ["add a task: review the shop page", "Review the shop page"],
      [
        "add a task: write a page with the budget of the fair",
        "Write a page with the budget of the fair",
      ],
      ["add a task: list the books after 1950", "List the books after 1950"],
    ] as const) {
      const r = await parser.parse(line, ctx());
      expect(r.commands[0]?.params.title, line).toBe(title);
    }
  });

  it("'add a task: …, priority high' sets the level, never as part of the title (U-041)", async () => {
    for (const [line, title, priority] of [
      ["add a task: fix the login, priority high", "fix the login", "high"],
      ["add a task: tidy the README (low priority)", "tidy the README", "low"],
      ["new task: write the docs with medium priority", "write the docs", "medium"],
      ["add a task: fix the login - priority: High", "fix the login", "high"],
      ["neue Aufgabe: Login reparieren, Priorität hoch", "Login reparieren", "high"],
      ["neue Aufgabe: Doku aufräumen mit niedriger Priorität", "Doku aufräumen", "low"],
    ] as const) {
      const r = await parser.parse(line, ctx());
      // The title as a title (phase E: capitalised), the words as said its outcome.
      const named = title.charAt(0).toUpperCase() + title.slice(1);
      expect(r.commands, line).toEqual([
        {
          name: "task.create",
          params: { title: named, outcome: title, status: "ready", priority },
        },
      ]);
    }
    // Without a level the command takes its default (medium); "priority" inside a title stays.
    const plain = await parser.parse("add a task: decide the priority of the backlog", ctx());
    expect(plain.commands[0]?.params).toEqual({
      title: "Decide the priority of the backlog",
      outcome: "decide the priority of the backlog",
      status: "ready",
    });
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
    const r = await parser.parse("give it 20 dollars", ctx({ activeProjectId: null }));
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
    const all = await parser.parse(
      "stop everything, give it 20 dollars and paint the fence",
      ctx(),
    );
    expect(all.commands).toEqual([{ name: "session.stop", params: { scope: "all" } }]);
    expect(all.unmatched).toEqual(["give it 20 dollars", "paint the fence"]);
    // A fully understood line still runs every command, the stop among them.
    const both = await parser.parse("stop and give it 20 dollars tonight", ctx());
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
    "give it 20 dollars for two hours",
    "give it 20 dollars next week",
    "give it 20 dollars tonight at the latest",
    "set the session budget to 20 dollars for the rest of the month",
  ])("'%s' asks until when instead of setting a permanent cap", async (text) => {
    const r = await parser.parse(text, ctx());
    expect(r.commands).toEqual([]);
    expect(r.question?.text).toMatch(/^Until when\?/);
    expect(r.question?.options).toEqual(["Tonight", "Until tomorrow", "Until reverted"]);
    expect(r.matched).toBe("pattern");
  });

  it("a project budget with a time window asks which budget was meant", async () => {
    const r = await parser.parse(
      "set the project budget for the game to 50 dollars tonight",
      ctx(),
    );
    expect(r.commands).toEqual([]);
    expect(r.question?.text).toMatch(/project budget/i);
    expect(r.question?.options).toEqual([
      "The session budget, until then",
      "The project budget, permanently",
      "Nothing",
    ]);
  });

  it("a clause whose parameters fail validation becomes a question, not an exception", async () => {
    const r = await parser.parse("give it 0 dollars", ctx());
    expect(r.commands).toEqual([]);
    // W15-35: the schema's own sentence, without the command's or the field's name.
    expect(r.question?.text).toBe(
      // W15B-16 (w15-words): $0.00 and what to do.
      "The budget per session must be more than $0.00: a session plans its work within it. Enter the most a session may spend. Which value did you mean?",
    );
    expect(r.question?.text).not.toMatch(/budget\.set|amountUsd/);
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

/**
 * Steering in plain words (design §3.9; the 2026-11-01 walk): one extra word sent a command to
 * the model ("start working now", "summarise the last session"), and dependencies, skipping,
 * resuming and "stop after this task" had no phrase at all.
 */
describe("IntentParser: steering phrases (design §3.9)", () => {
  const one = async (text: string) => {
    const r = await parser.parse(text, ctx());
    expect(r.matched, text).toBe("pattern");
    expect(r.commands, text).toHaveLength(1);
    return r.commands[0];
  };

  it("start: 'start working now', 'start a session now', 'get started'", async () => {
    for (const text of [
      "start working now",
      "start a session now",
      "get started",
      "start the work",
      // live-early (W8j-lce-agentswork): the live wording did not start.
      "get the agents working on this",
      "ok, get the agents working on this",
      "put them to work on it",
      "set the agents to work",
    ])
      expect(await one(text), text).toMatchObject({ name: "session.start" });
  });

  it("summary: 'summarise the last session', 'summarize it', 'recap'", async () => {
    for (const text of ["summarise the last session", "summarize it", "recap"])
      expect(await one(text), text).toMatchObject({ name: "summary.speak" });
  });

  it("dependencies: 'make the FAQ task depend on the README task', 'make X wait for Y', 'run X after Y'", async () => {
    expect(await one("make the FAQ task depend on the README task")).toEqual({
      name: "task.dependencies",
      params: { task: "FAQ", add: ["README"] },
    });
    expect(await one("make the FAQ wait for the README")).toEqual({
      name: "task.dependencies",
      params: { task: "FAQ", add: ["README"] },
    });
    expect(await one("run the deploy task after the tests")).toEqual({
      name: "task.dependencies",
      params: { task: "deploy", add: ["tests"] },
    });
    // A question is no change.
    expect((await parser.parse("what does the FAQ depend on?", ctx())).commands).toEqual([]);
  });

  it("'skip the X task' cancels it, as the row's Cancel; 'skip X for now' pauses it (L-10)", async () => {
    // Live check of phase C: "Skip the Credits page task" was read back as 'Stop "Credits
    // page in credits.html"? Its run stops now and it is paused', and Yes paused it.
    for (const text of ["Skip the Credits page task", "skip the LICENSE task", "drop the FAQ"])
      expect(await one(text), text).toMatchObject({
        name: "task.transition",
        params: { to: "cancelled" },
      });
    expect(await one("Skip the Credits page task")).toEqual({
      name: "task.transition",
      params: { task: "Credits page", to: "cancelled" },
    });
    expect(await one("überspringe die README Aufgabe")).toMatchObject({
      name: "task.transition",
      params: { to: "cancelled" },
    });
    for (const text of ["skip the LICENSE task for now", "skip the LICENSE task until later"])
      expect(await one(text), text).toEqual({ name: "task.pause", params: { task: "LICENSE" } });
    // live-early (W8j-lce-fornowpause): the live wording was read as Cancel by the chat model.
    for (const text of [
      "let's not do the LICENSE task for now",
      "don't do the LICENSE task yet",
      "we won't do the LICENSE task right now",
    ])
      expect(await one(text), text).toEqual({ name: "task.pause", params: { task: "LICENSE" } });
    // Without "for now" or "yet" it is no pause and no cancel here.
    expect((await parser.parse("let's not do the LICENSE task", ctx())).commands).toEqual([]);
  });

  it("one task by name: postpone / pause / stop / skip for now -> pause; cancel; resume; reopen; try again", async () => {
    expect(await one("skip the LICENSE task for now")).toEqual({
      name: "task.pause",
      params: { task: "LICENSE" },
    });
    expect(await one("postpone the README")).toEqual({
      name: "task.pause",
      params: { task: "README" },
    });
    expect(await one("stop the CSS task")).toEqual({ name: "task.pause", params: { task: "CSS" } });
    expect(await one("cancel the LICENSE task")).toEqual({
      name: "task.transition",
      params: { task: "LICENSE", to: "cancelled" },
    });
    expect(await one("resume the LICENSE task")).toEqual({
      name: "task.resume",
      params: { task: "LICENSE" },
    });
    expect(await one("reopen the FAQ")).toEqual({ name: "task.reopen", params: { task: "FAQ" } });
    expect(await one("try the style task again")).toEqual({
      name: "task.transition",
      params: { task: "style", to: "ready" },
    });
    // Phase C leftover C-38: the task named after the word "task", quoted or not, is found
    // (before: 'no task matches "task "Write the FAQ""'). Since L-10 (wave 6, stops) "skip" is
    // the row's Cancel and "skip … for now" the pause; either way the change is read back once
    // (design §3.9) and can be undone.
    expect(await one('Skip the task "Write the FAQ"')).toEqual({
      name: "task.transition",
      params: { task: "Write the FAQ", to: "cancelled" },
    });
    expect(await one('Skip the task "Write the FAQ" for now')).toEqual({
      name: "task.pause",
      params: { task: "Write the FAQ" },
    });
    expect(await one("cancel the task Write the FAQ")).toEqual({
      name: "task.transition",
      params: { task: "Write the FAQ", to: "cancelled" },
    });
    expect(await one('resume task "Write the FAQ"')).toEqual({
      name: "task.resume",
      params: { task: "Write the FAQ" },
    });
    // U-105 (F13), review: "now", "again" or "please" after the task, and "task" after a few
    // words of its title, are no part of its name (before: 'no task matches ""Write the FAQ"
    // now"' and 'no task matches "short note task now"').
    expect(await one('continue with "Write the FAQ" now')).toEqual({
      name: "task.resume",
      params: { task: "Write the FAQ" },
    });
    expect(await one("Continue with the short note task now")).toEqual({
      name: "task.resume",
      params: { task: "short note" },
    });
    expect(await one('resume the "Write the FAQ" task again')).toEqual({
      name: "task.resume",
      params: { task: "Write the FAQ" },
    });
    // Words that only point at a task name none: before, "continue with the next task" resumed
    // the one task whose title holds "next".
    for (const text of ["continue with the next task", "resume the other one"]) {
      const r = await parser.parse(text, ctx());
      expect(
        r.commands.map((c) => c.name),
        text,
      ).not.toContain("task.resume");
    }
  });

  it("the session: 'stop' and 'stop now' stop it; 'stop after this task' lets it finish; 'resume' allows sessions again", async () => {
    expect(await one("stop")).toEqual({ name: "session.stop", params: { scope: "agent" } });
    expect(await one("stop now")).toEqual({ name: "session.stop", params: { scope: "agent" } });
    expect(await one("stop everything")).toEqual({
      name: "session.stop",
      params: { scope: "all" },
    });
    for (const text of ["stop after this task", "finish this task and then stop"])
      expect(await one(text), text).toEqual({ name: "session.pause", params: {} });
    // "stop after this task" is no stop of the session now.
    expect(isStopLine("stop after this task")).toBe(false);
    for (const text of ["resume", "allow sessions again", "continue"])
      expect(await one(text), text).toEqual({ name: "session.resume", params: {} });
    // The work itself is never taken for a task's name.
    expect(await one("pause the session")).toEqual({ name: "session.pause", params: {} });
  });
});

describe("d1109-selftasks-chat, run C: 'fix the tasks' (SC-1)", () => {
  // The owner (2026-11-09): "I would also like that being talking to the agent would also allow
  // the agent to have dynamic control over its tasks." The person asks for the whole task list to
  // be put right in their own words, English or German; the parser reads it without a model call.
  it("reads the person's ways of asking for the whole task list, English and German", () => {
    for (const line of [
      "fix the tasks",
      "Fix the tasks.",
      "tidy up the tasks",
      "clean up the task list",
      "check the tasks",
      "please fix my tasks",
      "can you tidy the task list?",
      'fix the tasks: "Style the page" is two jobs',
      "räum die Aufgaben auf",
      "Räume die Aufgabenliste auf",
      "korrigiere die Aufgaben",
      "die Aufgaben aufräumen",
    ])
      expect(fixTasksAskOf(line), line).toEqual({});
  });

  it("names the project a line names", () => {
    expect(fixTasksAskOf("fix the tasks of Bakery site")).toEqual({ project: "Bakery site" });
    expect(fixTasksAskOf("tidy up the tasks in the project Quote page")).toEqual({
      project: "Quote page",
    });
    expect(fixTasksAskOf("korrigiere die Aufgaben von Bäckerei")).toEqual({ project: "Bäckerei" });
    expect(fixTasksAskOf("fix the tasks of this project")).toEqual({});
  });

  it("is never a line that names one task, a question about the tasks, or pasted content", () => {
    for (const line of [
      "fix the login task",
      'check the task "Style the page"',
      "what tasks are left?",
      "add a task: fix the tasks page",
      "why did the tasks fail?",
      "fix the bug",
      `${DATA_ENVELOPE_OPEN} fix the tasks ${DATA_ENVELOPE_CLOSE}`,
    ])
      expect(fixTasksAskOf(line), line).toBeNull();
  });
});

describe("d1109-selftasks-chat, run C: 'review' and 'go through' the tasks are not the paid check (review)", () => {
  // The review: "review the tasks" and "can you go through the tasks?" ran a paid check that at
  // Standard changes tasks at once, though a person often means "show me" or "walk me through"
  // them. They are beyond the spec's verbs (fix, tidy up, clean up, check, correct): such lines go
  // to the chat model, which calls fix_tasks only when the person asks for the list to be fixed.
  it("reads neither as 'fix the tasks'", () => {
    for (const line of [
      "review the tasks",
      "can you go through the tasks?",
      "go through my tasks",
      "please review the task list",
    ])
      expect(fixTasksAskOf(line), line).toBeNull();
    for (const line of ["correct the tasks", "check over the task list", "sort out the tasks"])
      expect(fixTasksAskOf(line), line).toEqual({});
  });
});

/**
 * l4-chat-answers, run L4 (live check 4: L4-selftasks-119, L4-chat-104). In Notes' Chat, "add a
 * task to Site: write the shop page" added "Site: write the shop page" to Notes, and after
 * "switch to Site", "add a task there: …" added "There: …" to Notes; "open it" switched to Site
 * because "site" holds "it".
 */
describe("l4-chat-answers, run L4: the project a line names", () => {
  const notes = { id: "p-notes", name: "Notes" };
  const site = { id: "p-site", name: "Site" };
  const two = (over: Partial<IntentContext> = {}) =>
    ctx({ activeProjectId: notes.id, projects: [notes, site], ...over });
  const created = async (line: string, c: IntentContext) => {
    const r = await parser.parse(line, c);
    return { params: r.commands[0]?.params as Record<string, unknown> | undefined, r };
  };

  it("'add a task to Site: …' adds to Site with the words after the colon as its title (L4-selftasks-119)", async () => {
    for (const line of [
      "add a task to Site: write the shop page",
      "add a task to the Site project: write the shop page",
      "add a task in Site - write the shop page",
      "add a task for Site: write the shop page",
      "neue Aufgabe für Site: write the shop page",
    ]) {
      const { params, r } = await created(line, two());
      expect(
        r.commands.map((c) => c.name),
        line,
      ).toEqual(["task.create"]);
      expect(params, line).toMatchObject({ title: "Write the shop page", project: site.id });
    }
  });

  it("'add a task there: …' adds to the project this conversation switched to, or asks which; 'there' is never a title (L4-selftasks-119)", async () => {
    const { params } = await created(
      "add a task there: write the shop page",
      two({ namedProjectId: site.id }),
    );
    expect(params).toMatchObject({ title: "Write the shop page", project: site.id });
    const asked = await parser.parse("add a task there: write the shop page", two());
    expect(asked.commands).toEqual([]);
    expect(asked.question).toEqual({
      text: "Which project: Notes or Site?",
      options: ["Notes", "Site"],
    });
    const de = await created(
      "neue Aufgabe dort: Shop-Seite schreiben",
      two({ namedProjectId: site.id }),
    );
    expect(de.params).toMatchObject({ title: "Shop-Seite schreiben", project: site.id });
    // "here" is the project the line is said in: no project param, the tab's own.
    const here = await created("add a task here: write the shop page", two());
    expect(here.params?.project).toBeUndefined();
    expect(here.params?.title).toBe("Write the shop page");
    expect(taskTitleOf("there: write the shop page")).toBe("Write the shop page");
    expect(taskTitleOf("there-and-back trip to the printer")).toBe(
      "There-and-back trip to the printer",
    );
  });

  it("without a separator today's reading stays; words that name no project are the task's own words (L4-selftasks-119)", async () => {
    const plain = await created("add a task to write the README", two());
    expect(plain.params).toMatchObject({ title: "Write the README" });
    expect(plain.params?.project).toBeUndefined();
    // fixup (review of l4-chat-answers): a name that is no project's is never asked about; the
    // line keeps today's reading, acting at once with Undo (U-015).
    const unknown = await created("add a task to Shop: write the page", two());
    expect(unknown.r.question).toBeUndefined();
    expect(unknown.params).toMatchObject({ title: "Shop: write the page" });
    expect(unknown.params?.project).toBeUndefined();
    const forFaq = await created("add a task for the FAQ: list the opening hours", two());
    expect(forFaq.params?.project).toBeUndefined();
    expect(forFaq.params?.title).toBe("For the FAQ: list the opening hours");
  });

  it("'open it' is never Site by the 'it' in its name; it opens the project this conversation switched to, or asks (L4-chat-104)", async () => {
    const asked = await parser.parse("open it", two());
    expect(asked.commands).toEqual([]);
    expect(asked.question?.text).toBe("Which project?");
    const named = await parser.parse("open it", two({ namedProjectId: site.id }));
    expect(named.commands).toEqual([{ name: "project.switch", params: { project: site.id } }]);
    const byName = await parser.parse("open Site", two());
    expect(byName.commands).toEqual([{ name: "project.switch", params: { project: site.id } }]);
  });
});

/**
 * l4-chat-answers, run L4, fixup (review): the target reading broke ordinary lines. A hyphen in
 * a word ("re-check") or a colon after a few words that name no project asked "Which project:
 * Notes or Site?" and added nothing; with one project it asked "Which project: Notes?".
 */
describe("l4-chat-answers, run L4, fixup: 'add a task …' names a project only when it names one", () => {
  const notes = { id: "p-notes", name: "Notes" };
  const site = { id: "p-site", name: "Site" };
  const login = { id: "p-login", name: "Login page" };
  const two = (over: Partial<IntentContext> = {}) =>
    ctx({ activeProjectId: notes.id, projects: [notes, site], ...over });

  it("a hyphen in a word, or a colon or dash after words that name no project, keeps today's task", async () => {
    for (const [line, title] of [
      ["add a task to re-check the prices", "Re-check the prices"],
      ["add a task to e-mail Anna about the opening hours", "E-mail Anna about the opening hours"],
      ["add a task to follow-up with the printer", "Follow-up with the printer"],
      ["add a task to fix the login: users cannot sign in", "Fix the login: users cannot sign in"],
      [
        "add a task to write the README: explain how to open the page",
        "Write the README: explain how to open the page",
      ],
      ["add a task to clean up - remove the old files", "Clean up - remove the old files"],
      ["add a task in two weeks: renew the domain", "In two weeks: renew the domain"],
      ["add a task to Site-wide search", "Site-wide search"],
    ] as const) {
      for (const c of [
        two(),
        two({ projects: [notes, site, login] }),
        two({ projects: [notes] }),
      ]) {
        const r = await parser.parse(line, c);
        expect(r.question, line).toBeUndefined();
        expect(
          r.commands.map((x) => x.name),
          line,
        ).toEqual(["task.create"]);
        const params = r.commands[0]?.params as Record<string, unknown>;
        expect(params.title, line).toBe(title);
        expect(params.project, line).toBeUndefined();
      }
    }
  });

  it("a project named before a real separator still gets the task; a name inside other words never does", async () => {
    const three = two({ projects: [notes, site, login] });
    const r = await parser.parse("add a task to Login page: users cannot sign in", three);
    expect(r.commands[0]?.params).toMatchObject({
      title: "Users cannot sign in",
      project: login.id,
    });
    const words = await parser.parse(
      "add a task to fix the login page: users cannot sign in",
      three,
    );
    expect(words.commands[0]?.params).toMatchObject({
      title: "Fix the login page: users cannot sign in",
    });
    expect(
      (words.commands[0]?.params as Record<string, unknown> | undefined)?.project,
    ).toBeUndefined();
  });

  it("with one project, 'there' and 'it' mean that project: no 'Which project: Notes?'", async () => {
    const one = two({ projects: [notes] });
    const there = await parser.parse("add a task there: write the about page", one);
    expect(there.question).toBeUndefined();
    expect(there.commands[0]?.params).toMatchObject({ title: "Write the about page" });
    const open = await parser.parse("open it", one);
    expect(open.question).toBeUndefined();
    expect(open.commands).toEqual([{ name: "project.switch", params: { project: notes.id } }]);
  });

  it("with two projects and none named in this conversation, a pronoun asks with the projects as options", async () => {
    const there = await parser.parse("add a task there: write the about page", two());
    expect(there.commands).toEqual([]);
    expect(there.question).toEqual({
      text: "Which project: Notes or Site?",
      options: ["Notes", "Site"],
    });
  });
});

describe("U-105 (F13): goOnTaskOf reads the task a line goes on with", () => {
  it("reads the task after clauses that only tell", () => {
    const title = "Add a short note on the season page to README.md";
    expect(goOnTaskOf(`I have seen the season page now, go on with "${title}"`)).toBe(title);
    expect(goOnTaskOf(`carry on with "${title}".`)).toBe(title);
    expect(goOnTaskOf("ok, I checked it. Continue with the README note task now")).toBe(
      "README note",
    );
    expect(goOnTaskOf("keep going with the FAQ please")).toBe("FAQ");
    expect(goOnTaskOf("go on with 'Write the club's page'")).toBe("Write the club's page");
  });

  it("review: reads the task quoted after 'the task' or before 'task', and a known title unquoted whatever words it holds", () => {
    const title = "Add a short note on the season page to README.md";
    expect(goOnTaskOf(`go on with the task "${title}"`)).toBe(title);
    expect(goOnTaskOf(`please go on with the "${title}" task`)).toBe(title);
    expect(goOnTaskOf(`continue with "${title}" now`)).toBe(title);
    // "Add" asks for more in other lines; inside the task's own title it is its name.
    expect(goOnTaskOf(`go on with ${title}`, [title])).toBe(title);
    expect(goOnTaskOf("carry on with the Add a short note task", [title])).toBe("Add a short note");
    // Without the titles the same words are left to the model, as before.
    expect(goOnTaskOf(`go on with ${title}`)).toBeNull();
    // A known title does not let other words through.
    expect(goOnTaskOf(`go on with ${title} and add a line`, [title])).toBeNull();
  });

  it("join review: a comma before the closing thanks, please or now changes nothing", () => {
    const title = "Add a short note on the season page to README.md";
    expect(goOnTaskOf(`go on with "${title}", thanks`)).toBe(title);
    expect(goOnTaskOf(`carry on with "${title}", please.`)).toBe(title);
    expect(goOnTaskOf("Continue with the README note task, now")).toBe("README note");
    expect(goOnTaskOf(`go on with ${title}, thank you`, [title])).toBe(title);
    // Words after the comma that ask for more are still the model's.
    expect(goOnTaskOf(`go on with "${title}", and add a line`)).toBeNull();
  });

  it("review: words that point at a task without naming it are no name", () => {
    const titles = ["Build kite/season.html with month filter and Next club day line"];
    for (const line of [
      "go on with the next task",
      "go on with the next one",
      "carry on with the other task",
      "continue with the paused one",
    ])
      expect(goOnTaskOf(line, titles), line).toBeNull();
  });

  it("leaves any other line to the model", () => {
    for (const line of [
      'go on with "Add a short note" and also add a line about the club days to it',
      'shall I go on with "Add a short note"?',
      'change the title, go on with "Add a short note"',
      "go on",
      "I think we should go on with the FAQ",
      "go on with the FAQ and then the README",
      `${DATA_ENVELOPE_OPEN}\ngo on with "Add a short note"\n${DATA_ENVELOPE_CLOSE}`,
    ])
      expect(goOnTaskOf(line), line).toBeNull();
  });
});
