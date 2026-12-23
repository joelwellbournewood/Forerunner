import { type ScriptedReply, textReply, toolReply } from "@forerunner/testenv";
import { describe, expect, it } from "vitest";
import {
  CANCELLED_REPLY,
  NO_CHANGED,
  SURE_THIS,
  YES_TO_WHAT_REPLY,
} from "../src/conversation/agent.ts";
import { setup, task, type World } from "./chat-world.ts";

/**
 * What a person's walk through Chat with the real model found (2026-12-23), each with the line that
 * was typed: the words they read, the question that waits and what the store holds.
 */

/** The chat as on the person's own computer: a typed yes there may confirm a raised limit. */
async function pc(replies: ScriptedReply[] = []): Promise<World> {
  let device = "";
  const w = await setup({ replies, agentDeps: { pcDevice: () => device } });
  device = (
    await w.store.device.insert({
      owner_human_id: w.human,
      name: "PC",
      kind: "desktop",
      platform: "linux",
      paired_at: w.clock.nowIso(),
      public_key: "x",
      revoked: false,
    } as never)
  ).id;
  return w;
}
const ask = (w: World, text: string) =>
  w.agent.chat({ humanId: w.human, agentId: w.alice, projectId: w.quote, text });
/** The model renames a task, as a line the parser leaves to it. */
const rename = (task: string, title: string) => [
  toolReply("task_update", { task, title }),
  textReply("It is renamed."),
];
/** The model answers the question that waits; its reference is known once it was asked. */
function answers(answer: string, ...more: { name: string; input: Record<string, unknown> }[]) {
  const input = { request: "", answer };
  const reply = {
    reply: { toolCalls: [{ name: "request_answer", input }, ...more] },
  } satisfies ScriptedReply;
  return { reply, about: (id = "") => Object.assign(input, { request: id }) };
}
const cap = async (w: World) => (await w.store.human.mustGet(w.human)).monthly_cap_usd_micro;
const get = (w: World, id: string) => w.store.task.mustGet(id);

describe("a yes, a no and an undo in the person's own words", () => {
  it.each(["yes, go ahead", "ja, los", "sure, do it", "yes please do"])(
    "%s answers the question above it",
    async (line) => {
      const w = await pc();
      expect((await ask(w, "raise the monthly cap to 170")).pendingConfirmation).toBeTruthy();
      const yes = await ask(w, line);
      expect(yes.reply).toMatch(/^Raised the monthly cap from \$150\.00 to \$170\.00\./);
      expect(await cap(w)).toBe(170_000_000);
      expect(w.provider.calls).toHaveLength(0);
      await w.store.close();
    },
  );

  it("a no is said as what it is: nothing was changed, and no task was cancelled", async () => {
    const w = await pc();
    const t = await task(w, "Take the photo");
    await ask(w, 'cancel "Take the photo"');
    expect((await ask(w, "nein danke")).reply).toBe(CANCELLED_REPLY);
    expect(CANCELLED_REPLY).not.toMatch(/cancel/i);
    expect((await get(w, t.id)).status).toBe("ready");
    await w.store.close();
  });

  it("a no after something else was changed asks which it meant, and answers neither", async () => {
    const w = await pc(rename("Draw the brand mark", "Logo"));
    const brand = await task(w, "Draw the brand mark");
    const asked = await ask(w, "raise my monthly cap to 172");
    const renamed = await ask(w, 'rename "Draw the brand mark" to "Logo"');
    expect(renamed.actions).toHaveLength(1);
    const no = await ask(w, "no");
    expect(no.reply).toBe(`${NO_CHANGED} ${asked.pendingConfirmation?.readback}`);
    expect(no.pendingConfirmation?.id).toBe(asked.pendingConfirmation?.id);
    expect((await get(w, brand.id)).title).toBe("Logo");
    expect((await ask(w, "undo that")).reply).toMatch(/^Undone: /);
    expect((await get(w, brand.id)).title).toBe("Draw the brand mark");
    expect(await cap(w)).toBe(150_000_000);
    await w.store.close();
  });

  it("undo right under a question takes the question back, not an earlier change", async () => {
    const w = await pc(rename("Draw the brand mark", "Logo"));
    const brand = await task(w, "Draw the brand mark");
    const photo = await task(w, "Take the photo");
    await ask(w, 'rename "Draw the brand mark" to "Logo"');
    await ask(w, 'cancel "Take the photo"');
    const undo = await ask(w, "rückgängig machen bitte");
    expect(undo.reply).toBe(CANCELLED_REPLY);
    expect((await get(w, brand.id)).title).toBe("Logo");
    expect((await get(w, photo.id)).status).toBe("ready");
    expect((await ask(w, "yes")).reply).toBe(YES_TO_WHAT_REPLY);
    await w.store.close();
  });

  it("mach das rückgängig undoes the last change at once, as undo does", async () => {
    const w = await pc(rename("Check the page on a phone", "Auf dem iPhone prüfen"));
    const phone = await task(w, "Check the page on a phone");
    await ask(w, 'rename "Check the page on a phone" to "Auf dem iPhone prüfen"');
    const undo = await ask(w, "mach das rückgängig");
    expect(undo.pendingConfirmation).toBeNull();
    expect(undo.actions.map((a) => a.kind)).toEqual(["undo"]);
    expect((await get(w, phone.id)).title).toBe("Check the page on a phone");
    expect(w.provider.calls).toHaveLength(2);
    await w.store.close();
  });

  it("a longer line that starts with a yes: the model passes the yes on, and does the rest", async () => {
    const passed = answers("Yes", {
      name: "task_update",
      input: { task: "Write the FAQ", title: "Questions" },
    });
    const w = await pc([
      passed.reply,
      textReply("The cap is raised, and the FAQ is now called Questions."),
    ]);
    const faq = await task(w, "Write the FAQ");
    const asked = await ask(w, "raise the monthly cap to 170");
    passed.about(asked.pendingConfirmation?.id);
    const yes = await ask(w, "yes, raise it, and call the faq Questions please");
    // The facts name the question this conversation waits with, by the reference the tool takes.
    expect(w.last(0)).toContain(
      "Raise the monthly cap to $170.00? Options: Approve / Reject. Asked in this conversation",
    );
    expect(yes.actions.map((a) => a.kind)).toEqual(["budget.set", "task.update"]);
    expect(await cap(w)).toBe(170_000_000);
    expect((await get(w, faq.id)).title).toBe("Questions");
    expect((await ask(w, "yes")).reply).toBe(YES_TO_WHAT_REPLY);
    await w.store.close();
  });

  it.each([
    "yes, but only to 160",
    "what would that cost me per year?",
    "rename the FAQ, will you",
  ])("%s: the model cannot confirm for the person", async (line) => {
    const passed = answers("yes");
    const w = await pc([passed.reply, textReply("It still waits for your Yes.")]);
    const asked = await ask(w, "raise the monthly cap to 170");
    const id = asked.pendingConfirmation?.id ?? "";
    passed.about(id);
    await ask(w, line);
    expect(await cap(w)).toBe(150_000_000);
    expect(w.toolResults(1)).toContain("Only the person's plain yes confirms it.");
    expect((await w.store.humanRequest.mustGet(id)).status).toBe("open");
    await w.store.close();
  });

  it("a no with more to say drops the question and the model does the rest", async () => {
    const passed = answers("No");
    const w = await pc([
      passed.reply,
      toolReply("budget_set", { scope: "month", amountUsd: 200 }),
      textReply("The new amount is asked."),
    ]);
    const asked = await ask(w, "raise the monthly cap to 170");
    const id = asked.pendingConfirmation?.id ?? "";
    passed.about(id);
    const no = await ask(w, "no, make it 200");
    expect(no.pendingConfirmation?.readback).toBe("Raise the monthly cap to $200.00?");
    expect((await w.store.humanRequest.mustGet(id)).status).toBe("answered");
    await ask(w, "ok do it");
    expect(await cap(w)).toBe(200_000_000);
    await w.store.close();
  });
});

describe("a question that waits is not dropped by the next one", () => {
  it("another change is asked first, then the earlier one; the same change takes its place", async () => {
    const w = await pc();
    const guide = await task(w, "Write the guide", { status: "done" });
    const first = await ask(w, "raise the monthly cap to 180");
    const redo = await ask(w, 'redo "Write the guide"');
    expect(redo.reply).toBe(
      `The earlier question (the monthly cap) comes after this one. ${redo.pendingConfirmation?.readback}`,
    );
    await w.restart();
    const yes = await ask(w, "ok do it");
    expect((await get(w, guide.id)).status).toBe("ready");
    expect(yes.pendingConfirmation?.id).toBe(first.pendingConfirmation?.id);
    const other = await ask(w, "raise the monthly cap to 190");
    expect(other.reply).toBe(
      "This takes the place of the question before it. Raise the monthly cap to $190.00?",
    );
    await ask(w, "yes");
    expect(await cap(w)).toBe(190_000_000);
    expect((await ask(w, "yes")).reply).toBe(YES_TO_WHAT_REPLY);
    await w.store.close();
  });

  it("a yes after talk about something else asks the question again, and says why", async () => {
    const w = await pc([textReply("You gave no reason, and none is on record.")]);
    const asked = await ask(w, "raise the monthly cap to 180");
    await ask(w, "why would you redo the guide?");
    const yes = await ask(w, "ok do it");
    expect(yes.reply).toBe(`${SURE_THIS} ${asked.pendingConfirmation?.readback}`);
    await ask(w, "ok do it");
    expect(await cap(w)).toBe(180_000_000);
    await w.store.close();
  });
});

describe("what Chat is told on every turn", () => {
  const review = async (
    w: World,
    taskId: string,
    verdict: "accept" | "revise",
    points: readonly [severity: string, description: string][],
  ) => {
    const r = await w.store.review.insert({
      task_id: taskId,
      critic_model: "fake",
      tier: 1,
      verdict,
      summary: "The page exists and is linked.",
      evidence: [],
    } as never);
    for (const [severity, description] of points)
      await w.store.finding.insert({
        review_id: r.id,
        task_id: taskId,
        severity,
        description,
        required_action: "",
        status: verdict === "accept" ? "wontfix" : "resolved",
      } as never);
  };

  it("the points a review left, and what it sent work back for, by the most serious first", async () => {
    const w = await pc([textReply("Yes, two points.")]);
    const story = await task(w, "Write the story", { status: "done", attempt: 1 });
    await review(w, story.id, "revise", [
      ["low", "The page is a bit long."],
      ["high", 'The street number "Münstergasse 12" is invented. No other page has it.'],
    ]);
    await w.clock.advance(60_000);
    await review(w, story.id, "accept", [
      ["low", "Grammar slip: 'Au moment de emménager' should be 'd'emménager'."],
      ["info", "No browser was found."],
    ]);
    await ask(w, "did the critic find a mistake in the story?");
    const point = "Grammar slip: 'Au moment de emménager' should be 'd'emménager'";
    expect(w.last(0)).toContain(
      `"Write the story": status: done; finished 2 Mar; critic: The critic accepted it; points it left: ${point}`,
    );
    const told = JSON.stringify(w.provider.calls[0]).replaceAll("\\", "");
    expect(told).toContain('The critic sent "Write the story" back: The street number');
    expect(told).toContain("(and 1 more)");
    await w.store.close();
  });

  it("the limits below the month: one session's, one run's, and a task's own budget with its cost", async () => {
    const w = await setup({
      replies: [textReply("A session stops at $5.00.")],
      agentDeps: { runLimit: (name) => (name === "coder" ? 2_400_000 : undefined) },
    });
    await task(w, "Write the FAQ", { budget_usd_micro: 500_000 });
    await ask(w, "is there a limit for one session?");
    expect(w.last(0)).toContain(
      "One session on Quote Page may spend at most $5.00; it stops there.",
    );
    expect(w.last(0)).toContain("stops at its agent's limit: the coder's at $2.40.");
    expect(w.last(0)).toContain('"Write the FAQ": status: ready; its own budget: $0.50');
    await w.store.close();
  });

  it("where the conversation began, once the history no longer reaches back to it", async () => {
    const w = await pc(Array.from({ length: 30 }, (_, i) => textReply(`Answer ${i}.`)));
    await ask(w, "how many tasks are done?");
    for (let i = 0; i < 5; i++) await ask(w, `question ${i}?`);
    expect(w.last(5)).not.toContain("# This conversation");
    for (let i = 5; i < 24; i++) await ask(w, `question ${i}?`);
    await ask(w, "what was the first thing I wrote?");
    expect(w.last(25)).toContain(
      'The person has written 25 so far; the first, on 2 Mar, was "how many tasks are done?".',
    );
    await w.store.close();
  });
});

describe("a change asks only when it must", () => {
  it("a task whose criteria are worded like the last one's is added at once", async () => {
    const page = (file: string, what: string) =>
      toolReply("task_create", {
        title: `Add ${file}`,
        outcome: `A page ${file} about ${what}.`,
        acceptance_criteria: [
          `${file} exists in the project folder and shows ${what}`,
          "The page opens in a browser without errors",
        ],
      });
    const w = await pc([
      page("hours.html", "the opening hours"),
      textReply("It is added."),
      page("books.html", "a few books"),
      textReply("It is added too."),
    ]);
    await ask(w, "add a page about our opening hours");
    const second = await ask(w, "also a small page with a few book recommendations, please");
    expect(second.pendingConfirmation).toBeNull();
    expect(second.actions.map((a) => a.kind)).toEqual(["task.create"]);
    await w.store.close();
  });
});

describe("a limit that is lowered is a small change", () => {
  it("it happens at once with Undo, and only the cancel beside it is asked; bringing it back is a raise again", async () => {
    const w = await pc([
      {
        reply: {
          toolCalls: [
            { name: "budget_set", input: { scope: "month", amountUsd: 90 } },
            {
              name: "task_transition",
              input: { task: "Measure the page load time", to: "cancelled" },
            },
          ],
        },
      },
      textReply(""),
    ]);
    const t = await task(w, "Measure the page load time");
    const said = await ask(w, "set the monthly limit back to 90 and cancel the measuring task");
    expect(await cap(w)).toBe(90_000_000);
    expect(said.actions.map((a) => [a.kind, a.summary])).toEqual([
      [
        "budget.set",
        expect.stringMatching(/^Lowered the monthly cap from \$\d+\.00 to \$90\.00\./),
      ],
    ]);
    expect(said.actions[0]?.undoToken).toBeTruthy();
    expect(said.pendingConfirmation?.readback).toMatch(/^Cancel "Measure the page load time"\?/);
    expect((await get(w, t.id)).status).toBe("ready");
    await ask(w, "no");
    // The way back up is a raise: it is asked.
    const undo = await ask(w, "undo");
    expect(undo.pendingConfirmation?.readback).toBe("Put the monthly cap back to $150.00?");
    expect(await cap(w)).toBe(90_000_000);
    await ask(w, "yes");
    expect(await cap(w)).not.toBe(90_000_000);
    await w.store.close();
  });

  it("typed as a plain command it is done at once too; a project's first budget as well, and taking it away is asked", async () => {
    const w = await pc([
      toolReply("budget_set", { scope: "project", amountUsd: 20 }),
      textReply(""),
      toolReply("budget_set", { scope: "project", amountUsd: 0 }),
      textReply(""),
    ]);
    const lowered = await ask(w, "lower the monthly cap to 80");
    expect(lowered.pendingConfirmation ?? null).toBeNull();
    expect(await cap(w)).toBe(80_000_000);
    const raised = await ask(w, "raise the monthly cap to 85");
    expect(raised.pendingConfirmation?.readback).toBe("Raise the monthly cap to $85.00?");
    await ask(w, "no");
    const budget = async () => (await w.store.project.mustGet(w.quote)).budget_usd_micro;
    await ask(w, "spend at most 20 dollars on this project");
    expect(await budget()).toBe(20_000_000);
    const none = await ask(w, "take the budget of this project away, please");
    expect(none.pendingConfirmation?.readback).toMatch(/^Remove the project budget/);
    expect(await budget()).toBe(20_000_000);
    await w.store.close();
  });
});
