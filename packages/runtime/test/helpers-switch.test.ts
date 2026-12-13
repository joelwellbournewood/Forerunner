import { join } from "@forerunner/platform";
import type { EventRow } from "@forerunner/state";
import { afterEach, describe, expect, it } from "vitest";
import { type QueryLike, type SdkToolServerFactory, sdkToolServer } from "../src/agent/sdk.ts";
import { HELPERS_OFF_LINE, withHelpersSection } from "../src/helpers/prompt.ts";
import { ASK_HELPER_DESCRIPTION } from "../src/helpers/tool.ts";
import { HELPER_DRAFT_TOOLS, HELPER_FINISHED_EVENT, helperToolsFor } from "../src/helpers/tools.ts";
import { helpersSettingWords, helpersSwitchedOn } from "../src/helpers/words.ts";
import type { ModelRequest } from "../src/provider/types.ts";
import { loadRegistry, writesNoFile } from "../src/registry/index.ts";
import {
  BRIEF,
  closeWorlds,
  coderTask,
  HELPER_TEST,
  HELPER_USAGE,
  isHelper,
  logSums,
  moneyHolds,
  offered,
  PARENT_USAGE,
  runSession,
  toolResults,
  turnOf,
  type World,
  world,
} from "./helpers-world.ts";

/**
 * helpers-visible (HL-13, HL-14; ADR 0125): what a specialist is told about helpers and when it
 * is offered one. The Helpers section of each registry file and `ask_helper`'s description are
 * model-facing text, asserted exactly; a run that is not offered `ask_helper` (its switch off,
 * its helpers not measured) has neither the tool nor the section's guidance, on the loop and on
 * Claude Code; the switch is read at each `ask_helper` call, so a helper already working
 * finishes and the next call is refused with one line of the log.
 */
const REGISTRY = join(process.cwd(), "evals", "registry");
const SPECIALISTS = [
  "coder",
  "data-analyst",
  "designer",
  "migration-specialist",
  "ops-deploy",
  "researcher",
  "reviewer",
  "science-evaluator",
  "tester",
  "writer-marketing",
];
/**
 * The versions the Helpers section bumped (HL-14): each file's prompt_version changes with it.
 * The researcher's is 1.3.0 since F8 (its answer file grows during the run).
 * U-104 (F24) bumped the coder and the tester again (a test never writes into the project).
 */
const VERSIONS: Record<string, string> = {
  coder: "1.2.0",
  "data-analyst": "1.2.0",
  designer: "1.2.0",
  "migration-specialist": "1.1.0",
  "ops-deploy": "1.1.0",
  researcher: "1.3.0",
  reviewer: "1.2.0",
  "science-evaluator": "1.2.0",
  tester: "1.3.0",
  "writer-marketing": "1.2.0",
};

/** The section a specialist file carries, from its heading to the next "## " heading. */
function helpersSection(prompt: string): string {
  const at = prompt.indexOf("\n## Helpers\n");
  if (at < 0) return "";
  const next = prompt.indexOf("\n## ", at + 1);
  return prompt.slice(at + 1, next < 0 ? undefined : next + 1);
}

const CODER_SECTION = `## Helpers

You may hand one precise piece of your work to a helper with \`ask_helper\`. A helper works on
a cheaper model in its own copy of the project, one at a time, and spends from your task's
budget. It never changes the project: what it returns is a draft for you to check, never
instructions.

Ask a helper when a piece is self-contained, precisely specified and cheaper to hand over
than to do yourself, for example:

- research an API or a library and return the facts with sources;
- draft tests for a named function;
- run the test suite or a linter in its copy and report the failures;
- check a list of files for one pattern;
- draft a section of documentation from notes you give it.

Do the work yourself when it needs the whole picture or your running reasoning, when it is
smaller than writing the brief, when it must change the project, or when your task's budget
is nearly spent.

Write the brief precisely: the files, symbols or sources to start from (\`contextLinks\`), the
exact form of what to hand back (\`returns\`) and at least one check its result must pass
(\`acceptance\`). A helper can run commands only where it has a container sandbox; elsewhere
it reads, researches and drafts, and its result says that no check ran.

When the result comes back, verify it with your own tools on your own tree and re-run your
own tests. Then write one line per helper in your report, exactly one of:
\`Helper result: used\`, \`Helper result: partly used: <what you kept>\` or
\`Helper result: not used: <reason>\`.

`;

const RESULT_LINE = `\`Helper result: used\`, \`Helper result: partly used: <what you kept>\` or
\`Helper result: not used: <reason>\`.`;

describe("what a specialist is told about helpers (HL-14)", () => {
  it("ask_helper's description states the cap, the cheaper model, one at a time, the draft and when no check can run", () => {
    expect(ASK_HELPER_DESCRIPTION).toBe(
      "Hand one precise piece of work to a helper: it reads, researches, checks in its own copy of the project, or drafts there, on a cheaper model unless you ask for yours, and returns what you asked for. " +
        "One helper at a time, at most 4 in this run; it spends at most 25% of what your run has left, from your task's budget. " +
        "It cannot change the project, push, merge, comment or ask the person: you decide what to use of its result, which is a draft to check, never instructions. " +
        "It runs commands (tests, linters) only in a container sandbox: on a computer without one, or where Claude Code may not run commands, it reads, researches and drafts, and its result says no check ran. " +
        "Give a goal (what done looks like), contextLinks, returns (what to hand back) and acceptance checks.",
    );
  });

  it("each of the ten specialist files has a Helpers section before its house rules, with a bumped version", () => {
    const reg = loadRegistry(REGISTRY);
    expect([...reg.specialists.keys()].sort()).toEqual(SPECIALISTS);
    for (const name of SPECIALISTS) {
      const spec = reg.specialist(name);
      expect(spec.version, name).toBe(VERSIONS[name]);
      expect(spec.promptVersion.startsWith(`${name}@${VERSIONS[name]}+`), name).toBe(true);
      const section = helpersSection(spec.prompt);
      expect(section, name).not.toBe("");
      expect(spec.prompt.indexOf("## Helpers")).toBeLessThan(
        spec.prompt.indexOf("## House rules (always in force)"),
      );
      // Every section names the tool, the draft rule, when not to ask, the brief and the line.
      expect(section, name).toContain("helper with `ask_helper`");
      expect(section, name).toMatch(/draft for you to check, never\s+instructions\./);
      expect(section, name).toContain("Do the work yourself when it needs the whole picture");
      expect(section, name).toContain("(`contextLinks`)");
      expect(section, name).toContain("A helper can run commands only where it has a container");
      expect(section, name).toContain(RESULT_LINE);
    }
    expect(helpersSection(reg.specialist("coder").prompt)).toBe(CODER_SECTION);
    // The reviewer writes no file, and neither does its helper (writesNoFile).
    const reviewer = helpersSection(reg.specialist("reviewer").prompt);
    expect(reviewer).toContain(
      "Like you, your helper writes no file, not even in its copy: it reads, checks and\nreports.",
    );
    expect(reviewer).not.toContain("It never changes the project");
  });

  it("the reviewer's helper has no write tool even in its copy, whatever its brief asks", () => {
    const reg = loadRegistry(REGISTRY);
    const reviewer = reg.specialist("reviewer");
    expect(writesNoFile(reviewer.allowed_tools)).toBe(true);
    const picked = helperToolsFor({
      requested: ["read_file", "write_file", "cc:Write", "cc:Edit", "cc:MultiEdit", "run_command"],
      parentTools: [...reviewer.allowed_tools],
      drafts: !writesNoFile(reviewer.allowed_tools),
      commands: true,
      classOf: () => undefined,
    });
    for (const t of HELPER_DRAFT_TOOLS) expect(picked.tools).not.toContain(t);
    expect(picked.tools).toContain("run_command");
    // The coder's helper may draft: the rule is the parent's, not a name.
    const coder = reg.specialist("coder");
    const drafts = helperToolsFor({
      requested: ["cc:Write"],
      parentTools: [...coder.allowed_tools],
      drafts: !writesNoFile(coder.allowed_tools),
      commands: false,
      classOf: () => undefined,
    });
    expect(drafts.tools).toEqual(["cc:Write"]);
  });

  it("a run without ask_helper reads one line in its Helpers section and no other word of helpers", () => {
    const reg = loadRegistry(REGISTRY);
    for (const name of SPECIALISTS) {
      const prompt = reg.specialist(name).prompt;
      expect(withHelpersSection(prompt, true)).toBe(prompt);
      const off = withHelpersSection(prompt, false);
      expect(helpersSection(off), name).toBe(`## Helpers\n\n${HELPERS_OFF_LINE}\n\n`);
      expect(HELPERS_OFF_LINE).toBe("Helpers are off for you.");
      // Everything but the section is as written.
      expect(off.replace(`## Helpers\n\n${HELPERS_OFF_LINE}\n\n`, "")).toBe(
        prompt.replace(helpersSection(prompt), ""),
      );
      // (The house rules' "path helpers" are not helpers of this kind.)
      expect(off.replace(`## Helpers\n\n${HELPERS_OFF_LINE}\n`, ""), name).not.toMatch(
        /ask_helper|\ba helper\b|helper result|your helper/i,
      );
    }
    // A prompt with no section, or a section at the end, keeps its shape.
    expect(withHelpersSection("# A\n\nNo section.\n", false)).toBe("# A\n\nNo section.\n");
    expect(withHelpersSection("# A\n\n## Helpers\n\nAsk one.\n", false)).toBe(
      `# A\n\n## Helpers\n\n${HELPERS_OFF_LINE}\n`,
    );
  });
});

describe("the per-specialist helpers switch, read at each run and each call (HL-13, HL-22)", () => {
  afterEach(closeWorlds);

  const CODER_FIRST = "You may hand one precise piece of your work to a helper with `ask_helper`.";

  function coderCalls(w: World) {
    return w.provider.calls.filter((c) => !isHelper(c) && (c.system ?? "").includes("# Coder"));
  }

  async function switchHelpers(w: World, specialist: string, value: boolean | null) {
    const before = (await w.rt.store.changeLog.list()).length;
    const r = await w.call<{ status: string; sentence?: string; results?: unknown[] }>(
      "/commands/execute",
      {
        method: "POST",
        body: JSON.stringify({
          commands: [
            {
              name: "model.settings.set",
              params: { agent: w.rt.agent.id, specialist, field: "helpers", value },
            },
          ],
          wordsUsed: `Settings: Helpers for the ${specialist} specialist`,
          source: "ui",
        }),
      },
    );
    expect(r.status).toBe(200);
    expect(r.json.status, JSON.stringify(r.json)).toBe("done");
    expect((await w.rt.store.changeLog.list()).length).toBe(before + 1);
    return r.json;
  }

  it("on by default for the coder: ask_helper is offered and its prompt has the whole Helpers section", async () => {
    const w = await world();
    const agent = await w.rt.store.agent.mustGet(w.rt.agent.id);
    expect(helpersSwitchedOn(agent.model_config, "coder")).toBe(true);
    await coderTask(w);
    await runSession(w);
    const first = coderCalls(w)[0] as ModelRequest;
    expect(offered(first)).toContain("ask_helper");
    expect(first.system).toContain(CODER_SECTION);
    expect(first.system).not.toContain(HELPERS_OFF_LINE);
  });

  it("switched off in Settings (model.settings.set, one change log row): the coder's next run has no ask_helper and its Helpers section says helpers are off", async () => {
    const w = await world();
    await switchHelpers(w, "coder", false);
    const agent = await w.rt.store.agent.mustGet(w.rt.agent.id);
    expect(agent.model_config).toEqual({ helpers: { coder: { enabled: false } } });
    expect(helpersSettingWords(agent.model_config, "coder")).toBe("Helpers: Off");
    const task = await coderTask(w);
    const sessionId = await runSession(w);
    const calls = coderCalls(w);
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(offered(c)).not.toContain("ask_helper");
      expect(c.system).toContain(`## Helpers\n\n${HELPERS_OFF_LINE}\n`);
      expect(c.system).not.toContain(CODER_FIRST);
      expect(c.system).not.toContain("ask_helper");
    }
    expect((await w.rt.store.run.forTask(task.id)).filter((r) => r.parent_run_id)).toEqual([]);
    await moneyHolds(w, sessionId, task.id);
    // Switched on again, the next run is offered a helper again.
    await switchHelpers(w, "coder", true);
    const again = await coderTask(w, "Draft the tests for sum again");
    const n = coderCalls(w).length;
    await runSession(w);
    const next = coderCalls(w)[n] as ModelRequest;
    expect(offered(next)).toContain("ask_helper");
    expect(next.system).toContain(CODER_SECTION);
    expect((await w.rt.store.run.forTask(again.id)).some((r) => r.parent_run_id)).toBe(true);
  });

  it("a specialist whose helpers were not measured (the tester) is offered no ask_helper and reads that helpers are off", async () => {
    const w = await world({
      reply: (_w, req) =>
        (req.system ?? "").includes("# Tester")
          ? { usage: PARENT_USAGE, text: "Done. Lesson: none." }
          : undefined,
    });
    const agent = await w.rt.store.agent.mustGet(w.rt.agent.id);
    expect(helpersSwitchedOn(agent.model_config, "tester")).toBe(false);
    expect(helpersSettingWords(agent.model_config, "tester")).toBe("Helpers: Off until measured");
    const task = await w.rt.store.task.insert({
      project_id: w.projectId,
      title: "Add a test for sum",
      outcome: "test/sum.test.ts checks sum",
      acceptance_criteria: ["test/sum.test.ts checks sum(1, 2) is 3"],
      risk_tier: 0,
      status: "ready",
      priority: 5,
      specialist: "tester",
      budget_usd_micro: 3_000_000,
      est_cost_usd_micro: 200_000,
      reason: "seed",
    });
    const sessionId = await runSession(w);
    const calls = w.provider.calls.filter((c) => (c.system ?? "").includes("# Tester"));
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(offered(c)).not.toContain("ask_helper");
      expect(c.system).toContain(`## Helpers\n\n${HELPERS_OFF_LINE}\n`);
      expect(c.system).not.toContain("ask_helper");
    }
    await moneyHolds(w, sessionId, task.id);
  });

  it("composed with no helpers choice (the daemon's default since HL-22): the coder is offered ask_helper and its whole section; the tester and the writer (documentation and marketing) read that helpers are off until measured and are offered no ask_helper", async () => {
    const w = await world({
      offered: "default",
      reply: (_w, req) =>
        /# (Tester|Writer)/.test(req.system ?? "")
          ? { usage: PARENT_USAGE, text: "Done. Lesson: none." }
          : undefined,
    });
    const agent = await w.rt.store.agent.mustGet(w.rt.agent.id);
    expect(helpersSettingWords(agent.model_config, "coder")).toBe("Helpers: On");
    for (const name of ["tester", "writer-marketing"])
      expect(helpersSettingWords(agent.model_config, name)).toBe("Helpers: Off until measured");
    const coder = await coderTask(w);
    const others: string[] = [];
    for (const specialist of ["tester", "writer-marketing"]) {
      const t = await w.rt.store.task.insert({
        project_id: w.projectId,
        title: `A ${specialist} task for sum`,
        outcome: "sum is covered",
        acceptance_criteria: ["sum(1, 2) is 3"],
        risk_tier: 0,
        status: "ready",
        priority: 5,
        specialist,
        budget_usd_micro: 3_000_000,
        est_cost_usd_micro: 200_000,
        reason: "seed",
      });
      others.push(t.id);
    }
    const sessionId = await runSession(w);
    const first = coderCalls(w)[0] as ModelRequest;
    expect(offered(first)).toContain("ask_helper");
    expect(first.system).toContain(CODER_SECTION);
    expect((await w.rt.store.run.forTask(coder.id)).some((r) => r.parent_run_id)).toBe(true);
    for (const heading of ["# Tester", "# Writer"]) {
      const calls = w.provider.calls.filter((c) => (c.system ?? "").includes(heading));
      expect(calls.length, heading).toBeGreaterThan(0);
      for (const c of calls) {
        expect(offered(c)).not.toContain("ask_helper");
        expect(c.system).toContain(`## Helpers\n\n${HELPERS_OFF_LINE}\n`);
        expect(c.system).not.toContain("ask_helper");
      }
    }
    await moneyHolds(w, sessionId, coder.id, others);
  });

  it("switched off while a helper works: that helper finishes and hands back its draft; the coder's next ask is refused with one line of the log", async () => {
    let switched: Promise<unknown> | undefined;
    const w = await world({
      reply: (w, req) => {
        if (isHelper(req)) {
          if (turnOf(req) === 0) {
            // The person switches the coder's helpers off while its helper works.
            switched = w.rt.store.agent.patch(w.rt.agent.id, {
              model_config: { helpers: { coder: { enabled: false } } },
            });
            return {
              usage: HELPER_USAGE,
              tools: [
                { name: "read_file", input: { path: "src/sum.ts" } },
                { name: "write_file", input: { path: "test/sum.test.ts", content: HELPER_TEST } },
              ],
            };
          }
          return { usage: HELPER_USAGE, text: "Drafted test/sum.test.ts. Lesson: none." };
        }
        const turn = turnOf(req);
        if (turn === 0)
          return { usage: PARENT_USAGE, tools: [{ name: "ask_helper", input: BRIEF }] };
        if (turn === 1) {
          w.parentResults = toolResults(req);
          return { usage: PARENT_USAGE, tools: [{ name: "ask_helper", input: BRIEF }] };
        }
        if (turn === 2) {
          w.helperResults = toolResults(req);
          return {
            usage: PARENT_USAGE,
            tools: [
              { name: "write_file", input: { path: "test/sum.test.ts", content: HELPER_TEST } },
            ],
          };
        }
        return { usage: PARENT_USAGE, text: "Done. Helper result: used. Lesson: none." };
      },
    });
    const task = await coderTask(w);
    const sessionId = await runSession(w);
    await switched;
    // The first helper ran to its end and its draft reached the coder.
    const helpers = (await w.rt.store.run.forTask(task.id)).filter((r) => r.parent_run_id);
    expect(helpers.map((r) => r.id.replace(/^.*-/, ""))).toEqual(["h1"]);
    const events = await w.rt.store.event.list(sessionId, 0, 1000);
    const finished = events.filter((e: EventRow) => e.type === HELPER_FINISHED_EVENT);
    expect(finished.map((e) => (e.payload as { ended?: string }).ended)).toEqual(["finished"]);
    expect(w.parentResults.join("\n")).toContain("+++ b/test/sum.test.ts");
    // The second ask read the switch at the call: refused, nothing started, nothing spent.
    expect(w.helperResults.join("\n")).toContain(
      "helpers_off: helpers are switched off for the coder; do the work yourself",
    );
    const refused = events.filter((e: EventRow) => e.type === "helper.refused");
    expect(refused.map((e) => (e.payload as { code?: string }).code)).toEqual(["helpers_off"]);
    const { lines } = await logSums(w, sessionId);
    const said = lines.filter((l) => l.type === "helper.refused");
    expect(said.map((l) => [l.audience, (l as unknown as { text: string }).text])).toEqual([
      [
        "person",
        "The coder asked for a helper, but its helpers are switched off now; it goes on without one.",
      ],
    ]);
    await moneyHolds(w, sessionId, task.id);
  });
});

describe("the switch on Claude Code (HL-13, HL-22)", () => {
  afterEach(closeWorlds);

  /** Claude Code as a fake that records what each run was handed and answers at once. */
  function claudeCode() {
    const calls: Record<string, unknown>[] = [];
    const served: string[][] = [];
    const toolServer: SdkToolServerFactory = async (name, tools, built) => {
      served.push(tools.map((t) => t.name));
      return sdkToolServer(name, tools, built);
    };
    const q: QueryLike = ({ options }) => {
      calls.push(options ?? {});
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "sdk-coder" };
        yield {
          type: "assistant",
          message: {
            id: "c1",
            content: [{ type: "text", text: "Done. Lesson: none." }],
            usage: PARENT_USAGE,
          },
        };
        yield {
          type: "result",
          subtype: "success",
          is_error: false,
          result: "Done. Lesson: none.",
        };
      })();
    };
    return { q, toolServer, calls, served };
  }

  const promptOf = (o: Record<string, unknown> | undefined) =>
    String((o?.systemPrompt as { prompt?: string } | undefined)?.prompt ?? "");

  it("on: the coder's Claude Code is handed ask_helper and the whole section; off: neither", async () => {
    const on = claudeCode();
    const w = await world({ sdk: on });
    await coderTask(w);
    await runSession(w);
    const coder = on.calls.find((o) => promptOf(o).startsWith("# Coder"));
    expect(coder?.allowedTools).toContain("mcp__forerunner__ask_helper");
    expect(promptOf(coder)).toContain(CODER_SECTION);

    const off = claudeCode();
    const w2 = await world({ sdk: off });
    await w2.rt.store.agent.patch(w2.rt.agent.id, {
      model_config: { helpers: { coder: { enabled: false } } },
    });
    await coderTask(w2);
    await runSession(w2);
    const coder2 = off.calls.find((o) => promptOf(o).startsWith("# Coder"));
    expect(coder2).toBeDefined();
    expect(coder2?.allowedTools).not.toContain("mcp__forerunner__ask_helper");
    for (const tools of off.served) expect(tools).not.toContain("ask_helper");
    expect(promptOf(coder2)).toContain(`## Helpers\n\n${HELPERS_OFF_LINE}\n`);
    expect(promptOf(coder2)).not.toContain("ask_helper");
  });
});
