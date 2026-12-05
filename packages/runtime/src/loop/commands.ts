import { chfToUsdMicro } from "@forerunner/billing";
import {
  type Actor,
  activeProjectOf,
  type ChangeCard,
  type CommandCall,
  type CommandContext,
  CommandExecutor,
  type CommandPorts,
  type CommandRegistry,
  type CommandSource,
  type ConfirmationAnswer,
  cardToJson,
  defaultRegistry,
  type ExecuteResult,
  type ExecutorOptions,
  IntentParser,
  KEPT_START_GONE_REASON,
  type ModelIntentPort,
  type PendingConfirmation,
  SESSION_CAP_CHF_KEY,
  SESSION_CAP_KEY,
  SESSION_OVERRIDE_KEY,
  type StoredCardContext,
  toToolSpecs,
} from "@forerunner/commands";
import { type Clock, errorMessage, log } from "@forerunner/platform";
import type {
  ChangeLogRow,
  JsonObject,
  JsonValue,
  SessionRow,
  StateStore,
} from "@forerunner/state";
import type { ToolSpec } from "../agent/tools.ts";
import type { KillScope, StopOptions } from "../enforcement/killswitch.ts";
import type {
  Scheduler,
  SchedulerLogEntry,
  StartOutcome,
  StartRequest,
} from "../session/triggers.ts";
import type {
  CommandCallLike,
  CommandResultView,
  CommandTurn,
  ConversationCommands,
  ParsedIntent,
  PendingCardView,
} from "./ports.ts";

/**
 * Commands in the loop (spec Q, phase 5). The conversation agent, the daemon routes (the UI,
 * the palette, the phone) and email commands all change state through this one object over
 * `@forerunner/commands`: the registry (typed commands with a risk and an undo), the intent
 * parser (deterministic first, a model port when configured), the executor (change card,
 * confirmation by risk, change log, undo, timed reverts). Every route builds its
 * `CommandContext` here, so the actor, the human, the active project, the time zone and the
 * device are never chosen by the caller's text.
 */
export interface CommandLoopDeps {
  store: StateStore;
  clock: Clock;
  registry?: CommandRegistry;
  executor?: CommandExecutor;
  ports: CommandPorts;
  /** A model-backed intent parser for phrases the patterns do not understand. */
  model?: ModelIntentPort;
  /**
   * What the undo of a `session.start` would do (`sessionCommandPorts().startUndoState`, asked
   * with the start's identity from the row's `after.start_id`): the undo of a start whose
   * session already ended is refused with `SESSION_START_ENDED_REASON` and the row marked
   * irreversible, before the executor runs anything.
   */
  startUndoState?: SessionCommandPorts["startUndoState"];
  /**
   * fixup-l4-starts-carried: whether the start a `session.start` kept for the credential's reset
   * (`after.kept_id`) still waits for it. Once it ran or was cancelled, its Undo is refused with
   * `KEPT_START_GONE_REASON` and the row marked irreversible (before, the Undo said "Undone" and
   * dropped whatever the project had kept then).
   */
  keptStartWaits?(projectId: string, keptId: string): Promise<boolean>;
  /**
   * l4-selftasks-chat (L4-selftasks-117): a confirmation lapsed unanswered (a settings-screen or
   * email card; chat read-backs wait until answered). The daemon tells the screens and the person.
   */
  onExpired?: ExecutorOptions["onExpired"];
  /**
   * l4-selftasks-carried (L4f-left-1): a card left the executor (a yes, a no, a refused Yes, a
   * lapse), whatever route answered it. The daemon tells the open screens once.
   */
  onClosed?: ExecutorOptions["onClosed"];
}

/**
 * L4-selftasks-126: what a chat command tool's "Needs confirmation" adds for the model. Live check
 * 4's chat restated every read-back in its own words above the card ("Pausing "Write the FAQ"
 * needs your yes. Press Yes on the read-back ..."), so the person read each change twice.
 */
export const CHAT_PENDING_NOTE =
  "The app shows this question under your reply with Yes and No. Write nothing about it: no restating, no asking for a yes, no 'press Yes'; answer only what else was asked.";

/** The daemon's view of a pending change card. */
export interface PendingView extends PendingConfirmation {
  cardJson: Record<string, unknown>;
}

/** The change log source of a turn: the settings screen and the Changes screen are `ui`. */
export const SOURCE_OF: Record<CommandTurn["source"], CommandSource> = {
  text: "chat",
  voice: "voice",
  phone: "chat",
  ui: "ui",
};

/**
 * d1109-chat-guard (ADR 0114): a tool of a chat turn whose result carries the untrusted mark
 * (a read tool's record, a command answer that quotes text the person did not write) sets
 * `turn.recordsRead`, so the command tools read back every change the model asks for after it
 * in the same turn (`CommandContext.recordsRead`, the executor's `decideSteps`).
 */
export function noteRecordsRead<T extends ToolSpec>(spec: T, turn: CommandTurn): T {
  return {
    ...spec,
    async execute(input, ctx) {
      const result = await spec.execute(input, ctx);
      if (result.untrusted) turn.recordsRead = true;
      return result;
    },
  };
}

export class CommandLoop implements ConversationCommands {
  private readonly logger = log("command-loop");
  readonly registry: CommandRegistry;
  readonly executor: CommandExecutor;
  readonly parser: IntentParser;

  constructor(private readonly deps: CommandLoopDeps) {
    this.registry = deps.registry ?? defaultRegistry();
    this.executor =
      deps.executor ??
      new CommandExecutor({
        registry: this.registry,
        store: deps.store,
        clock: deps.clock,
        ...(deps.onExpired ? { onExpired: deps.onExpired } : {}),
        ...(deps.onClosed ? { onClosed: deps.onClosed } : {}),
      });
    this.parser = new IntentParser(this.registry, deps.model ? { model: deps.model } : {});
  }

  /**
   * Persist the command table, re-arm the reverts of temporary changes, and arm again the
   * change cards still waiting for a yes (design §3.9: a Yes/No card survives a restart; the
   * daemon's `expireOrphanedCards` then expires only the ones that could not be armed).
   */
  async start(): Promise<{
    commands: number;
    reverted: number;
    scheduled: number;
    cards: number;
  }> {
    const rows = await this.registry.persist(this.deps.store);
    const resumed = await this.executor.resumeScheduled((row) => this.contextForRow(row));
    let cards = 0;
    try {
      const open = await this.deps.store.humanRequest.list(
        { status: "open", kind: "approval" } as never,
        { limit: 500 },
      );
      cards = (
        await this.executor.restorePending(open, async (stored) => {
          const human = await this.deps.store.human.get(stored.humanId);
          return {
            actor: stored.actor,
            humanId: stored.humanId,
            agentId: stored.agentId,
            activeProjectId: stored.activeProjectId,
            store: this.deps.store,
            clock: this.deps.clock,
            ports: this.deps.ports,
            source: stored.source,
            wordsUsed: stored.wordsUsed,
            timezone: human?.timezone || "UTC",
            deviceId: stored.deviceId,
            sessionId: stored.sessionId,
            // d1109-selftasks-chat: the agent's own fix keeps its rule across the restart.
            ...(stored.planFix
              ? {
                  planFix: {
                    level: stored.planFix.level,
                    ...(stored.planFix.askFirst ? { askFirst: true } : {}),
                    ...(stored.planFix.fingerprint
                      ? { fingerprint: stored.planFix.fingerprint }
                      : {}),
                  },
                }
              : {}),
          };
        })
      ).length;
    } catch (e) {
      this.logger.warn("waiting change cards not armed again", { error: errorMessage(e) });
    }
    return { commands: rows.length, ...resumed, cards };
  }

  stop(): void {
    this.executor.stop();
  }

  // -------------------------------------------------------------------------------------
  // Contexts

  async contextFor(turn: CommandTurn, over: Partial<CommandContext> = {}): Promise<CommandContext> {
    const human = await this.deps.store.human.get(turn.humanId);
    return {
      actor: { kind: "human", id: turn.humanId },
      humanId: turn.humanId,
      agentId: turn.agentId,
      activeProjectId: turn.activeProjectId,
      store: this.deps.store,
      clock: this.deps.clock,
      ports: this.deps.ports,
      source: SOURCE_OF[turn.source],
      wordsUsed: turn.wordsUsed,
      timezone: human?.timezone || "UTC",
      deviceId: turn.deviceId ?? null,
      sessionId: turn.sessionId,
      // d1109-chat-guard: read when each call's context is built, so a record read earlier in
      // the turn makes the executor read this change back.
      ...(turn.recordsRead ? { recordsRead: true } : {}),
      // w8f-chat-tail (W8e-left-77): the conversation a read-back's card is filed from.
      ...(turn.conversation !== undefined ? { conversation: turn.conversation } : {}),
      ...over,
    };
  }

  /**
   * The ports of a start that lifts Stop all once it passes (`compose`'s `startLiftsStop`):
   * `startBlocked` reads as if sessions were allowed (every other refusal stands), and Stop all
   * is lifted only on the way to `keepStart` or `startSession`, which `session.start` reaches
   * after all its refusals. The pending card of such a start keeps these ports (its context).
   */
  private portsLiftingStop(lift: () => void): CommandPorts {
    const base = this.deps.ports;
    const ports: CommandPorts = { ...base };
    if (base.startBlocked)
      ports.startBlocked = (projectId, budgetUsdMicro, opts) =>
        base.startBlocked?.(projectId, budgetUsdMicro, { ...opts, evenStopped: true }) ??
        Promise.resolve(null);
    if (base.keepStart)
      ports.keepStart = async (projectId, budgetUsdMicro, budgetChfMicro) => {
        lift();
        return (await base.keepStart?.(projectId, budgetUsdMicro, budgetChfMicro)) ?? null;
      };
    if (base.startSession)
      ports.startSession = async (req) => {
        lift();
        return base.startSession?.(req);
      };
    return ports;
  }

  /** The context a change log row's own human: timed reverts and resumed windows run in it. */
  private async contextForRow(row: ChangeLogRow): Promise<CommandContext> {
    const humanId = row.human_id ?? "";
    const human = humanId ? await this.deps.store.human.get(humanId) : undefined;
    return {
      actor: { kind: "human", id: humanId },
      humanId,
      agentId: row.agent_id,
      activeProjectId: row.project_id,
      store: this.deps.store,
      clock: this.deps.clock,
      ports: this.deps.ports,
      source: row.source,
      wordsUsed: "",
      timezone: human?.timezone || "UTC",
      deviceId: null,
      sessionId: null,
    };
  }

  // -------------------------------------------------------------------------------------
  // The conversation agent's port

  async parse(text: string, turn: CommandTurn): Promise<ParsedIntent> {
    const human = await this.deps.store.human.get(turn.humanId);
    const projects = await this.deps.store.project.active({ limit: 200 });
    const lastMessage = turn.lastMessage ?? (await this.lastMessage(turn));
    const parsed = await this.parser.parse(text, {
      source: SOURCE_OF[turn.source],
      timezone: human?.timezone || "UTC",
      now: this.deps.clock.now(),
      activeProjectId: turn.activeProjectId,
      projects: projects.map((p) => ({ id: p.id, name: p.name })),
      ...(lastMessage ? { lastMessage } : {}),
      ...(turn.namedProjectId ? { namedProjectId: turn.namedProjectId } : {}),
    });
    return {
      commands: parsed.commands.map((c) => ({ name: c.name, params: c.params })),
      ...(parsed.question ? { question: parsed.question } : {}),
      matched: parsed.matched,
      // What a stop left not acted on (spec O.9): the clauses beside it, for the reply to name.
      ...(parsed.commands.length && parsed.unmatched.length ? { unmatched: parsed.unmatched } : {}),
    };
  }

  async compose(
    calls: CommandCallLike[],
    turn: CommandTurn,
    opts: {
      confirmation?: ConfirmationAnswer;
      /**
       * fixup-w8-start-money (L4i-left-1, ADR 0033): the phone's Start lifts Stop all, but only a
       * start that passed its own refusals. With this, `session.start` asks the one start check
       * as if sessions were allowed, and this is called right before the start is kept for the
       * reset or asked of the scheduler; a refused start never calls it.
       */
      startLiftsStop?: () => void;
    } = {},
  ): Promise<CommandResultView> {
    const { startLiftsStop, ...rest } = opts;
    const ctx = await this.contextFor(
      turn,
      startLiftsStop ? { ports: this.portsLiftingStop(startLiftsStop) } : {},
    );
    const r = await this.executor.compose(calls as CommandCall[], ctx, rest);
    return viewOf(
      r,
      calls.map((c) => c.name),
    );
  }

  async execute(
    call: CommandCallLike,
    turn: CommandTurn,
    opts: {
      confirmation?: ConfirmationAnswer;
      actor?: Actor;
      /** Ports for this one call beside the loop's (W15-36: the dialog's `createProject`). */
      ports?: Partial<CommandPorts>;
    } = {},
  ): Promise<CommandResultView> {
    const ctx = await this.contextFor(turn, {
      ...(opts.actor ? { actor: opts.actor } : {}),
      ...(opts.ports ? { ports: { ...this.deps.ports, ...opts.ports } } : {}),
    });
    const r = await this.executor.execute({
      name: call.name,
      params: call.params,
      ctx,
      confirmation: opts.confirmation,
    });
    return viewOf(r, [call.name]);
  }

  /**
   * The command tools for the model path. Each is gated by the registry (`gate: "registry"`):
   * the executor confirms by risk and the change card is the one approval, so the hooks file
   * no second request for a high-risk command (RT-P5-3; the always-human rule of the autonomy
   * table keeps applying to every tool that is not a registry command). The actor is the
   * agent, not the human: a command the model decides to call is logged as the agent's act
   * (`author_agent`, no `author_human`) and a `limit` command always asks (ADR 0030 item 2);
   * the human stays `humanId`, whose yes confirms (security-command-actor.test.ts).
   */
  tools(turn: CommandTurn, onResult: (r: CommandResultView) => void): ToolSpec[] {
    return this.commandToolSpecs(turn, onResult).map((spec) =>
      noteRecordsRead({ ...spec, gate: "registry" }, turn),
    );
  }

  private commandToolSpecs(
    turn: CommandTurn,
    onResult: (r: CommandResultView) => void,
  ): ToolSpec[] {
    return toToolSpecs(this.registry, {
      // L4-selftasks-126: the chat shows the read-back under the reply with Yes and No.
      pendingNote: CHAT_PENDING_NOTE,
      execute: async (call) => {
        const r = await this.executor.execute({
          name: call.name,
          params: call.params,
          ctx: call.ctx,
        });
        onResult(viewOf(r, [call.name]));
        return r.status === "pending"
          ? { status: "pending", pendingId: r.pendingId, card: r.card, readback: r.readback }
          : r.status === "refused"
            ? {
                status: "refused",
                reason: r.reason,
                // l4-chat-answers (L4-chat-112): a set to the value in force is said as nothing to
                // change (registry.ts' `nothingToChange`), not as an error to retry.
                ...(r.details?.unchanged === true ? { unchanged: true } : {}),
                // d1109-onerepo-link: a refusal quoting repository text goes to the model as data.
                ...(r.untrusted ? { untrusted: r.untrusted } : {}),
              }
            : r.status === "cancelled"
              ? { status: "cancelled" }
              : {
                  status: r.status,
                  sentence: r.sentence,
                  // A sentence quoting text the person did not write goes to the model as data.
                  ...(r.untrusted ? { untrusted: r.untrusted } : {}),
                };
      },
      // The model's call is the agent's act (ADR 0030 item 2, security-command-actor.test.ts).
      // L4-selftasks-116: in a conversation turn that read no record, the change is one the
      // person named in their own words: once they say yes it is theirs (`onPersonsWords`, set
      // here in code only). A turn that read a record keeps every change the agent's.
      ctxFor: () =>
        this.contextFor(turn, {
          actor: { kind: "agent", id: turn.agentId },
          ...(turn.source !== "ui" && !turn.recordsRead ? { onPersonsWords: true } : {}),
        }),
    });
  }

  async planFix(
    changes: readonly (readonly CommandCallLike[])[],
    turn: CommandTurn,
    opts: {
      level: number;
      readBack: boolean;
      askFirst?: boolean;
      ask?: string;
      fingerprint?: string;
    },
  ): Promise<CommandResultView[]> {
    const level = Math.max(0, Math.min(4, Math.round(opts.level))) as 0 | 1 | 2 | 3 | 4;
    // The agent's change (never "by you"), told by chat's reply: no Inbox line (the executor's
    // planFix rule). The planFix context is built here, in code, never from a request.
    const ctx = await this.contextFor(turn, {
      actor: { kind: "agent", id: turn.agentId },
      planFix: {
        level,
        ...(opts.askFirst ? { askFirst: true } : {}),
        ...(opts.fingerprint ? { fingerprint: opts.fingerprint } : {}),
      },
    });
    const calls = changes.flat() as CommandCall[];
    if (!calls.length) return [];
    const names = (cs: readonly CommandCallLike[]) => cs.map((c) => c.name);
    if (opts.readBack) {
      const r = await this.executor.compose(calls, ctx, opts.ask ? { ask: opts.ask } : {});
      return [viewOf(r, names(calls))];
    }
    const out: CommandResultView[] = [];
    for (const change of changes) {
      const r = await this.executor.compose(change as CommandCall[], ctx);
      // Made at once or not at all: a change that would wait for a yes here is cancelled (the
      // caller decided it acts at once; a record read meanwhile reads the whole set back).
      if (r.status === "pending") {
        await this.executor.cancel(r.pendingId, { kind: "agent", id: turn.agentId });
        out.push({
          status: "refused",
          reason: "it would wait for your yes",
          commands: names(change),
        });
        continue;
      }
      out.push(viewOf(r, names(change)));
    }
    return out;
  }

  async recompose(
    pendingIds: readonly string[],
    turn: CommandTurn,
  ): Promise<CommandResultView | null> {
    if (pendingIds.length < 2) return null;
    const rows = [];
    for (const id of pendingIds) {
      const row = await this.deps.store.humanRequest.get(id);
      const card = row?.change_card as { calls?: unknown } | null | undefined;
      if (row?.status !== "open" || !Array.isArray(card?.calls) || !card.calls.length) return null;
      rows.push(row);
    }
    const calls = rows.flatMap(
      (r) => (r.change_card as unknown as { calls: CommandCall[] }).calls,
    ) as CommandCall[];
    // L4-selftasks-122: the one card keeps the strictest context of the cards it folds: a fix of
    // the task list (planFix, its ask-first and its fingerprint) stays one, so its set is read
    // back and decided by the planFix rules, also after a restart. Each call keeps whose words
    // it was said in (its stored `onPersonsWords`), so only the person's own changes become
    // theirs at the yes.
    const contexts = rows.map(
      (r) => (r.change_card as { context?: StoredCardContext } | null)?.context ?? null,
    );
    const fix = contexts.find((c) => c?.planFix)?.planFix;
    const askFirst = contexts.some((c) => c?.planFix?.askFirst === true);
    // The separate cards are the conversation's own from here (out of the Inbox and its
    // Answered list), then cancelled: the one composed card is the turn's read-back.
    for (const row of rows) {
      try {
        await this.deps.store.humanRequest.patch(row.id, {
          change_card: { ...(row.change_card as JsonObject), chat_only: true },
        });
      } catch (e) {
        this.logger.warn("a separate read-back was not folded into the turn's one", {
          id: row.id,
          error: errorMessage(e),
        });
      }
      await this.executor.cancel(row.id, { kind: "human", id: turn.humanId });
    }
    const ctx = await this.contextFor(turn, {
      actor: { kind: "agent", id: turn.agentId },
      ...(fix
        ? {
            planFix: {
              level: fix.level,
              ...(askFirst ? { askFirst: true } : {}),
              ...(fix.fingerprint ? { fingerprint: fix.fingerprint } : {}),
            },
          }
        : {}),
    });
    const r = await this.executor.compose(calls, ctx);
    return viewOf(
      r,
      calls.map((c) => c.name),
    );
  }

  async confirmByText(
    pendingId: string,
    text: string,
    turn: CommandTurn,
  ): Promise<CommandResultView> {
    const pending = this.executor.getPending(pendingId);
    const r = await this.executor.confirmByText(pendingId, text, {
      kind: "human",
      id: turn.humanId,
    });
    return viewOf(r, commandsOf(pending?.card));
  }

  /**
   * Why a row's Undo would not work now, in plain words, or null when it would (U-061): what
   * the change log shows in place of the button. The row's own human is the context.
   */
  async undoBlocked(row: ChangeLogRow): Promise<string | null> {
    try {
      // A start whose session ended (later #36): the row says so instead of offering an Undo
      // whose click could only say it cannot. The row is marked only when an undo is tried.
      const start = await this.startUndoRefusal(row);
      if (start) return start.reason;
      return await this.executor.undoBlockedReason(row, await this.contextForRow(row));
    } catch (e) {
      this.logger.warn("could not check whether a change can be undone", {
        changeLogId: row.id,
        error: errorMessage(e),
      });
      return null;
    }
  }

  /**
   * Undo a change (spec Q.11). The undo is confirmed like the change it makes (U-057): one that
   * raises or widens a limit comes back `pending` with its card, answered like any other.
   */
  async undo(
    changeLogId: string | null,
    turn: CommandTurn,
    opts: { confirmation?: ConfirmationAnswer; projectId?: string } = {},
  ): Promise<CommandResultView> {
    const ctx = await this.contextFor(turn);
    // A project's conversation undoes that project's latest change only (design §3.9).
    const id = changeLogId ?? (await this.executor.undoable(turn.humanId, opts.projectId))[0]?.id;
    if (!id) {
      return {
        status: "refused",
        reason: "nothing to undo",
        code: "not_found",
        commands: ["undo"],
      };
    }
    const ended = await this.endedStart(id, turn.humanId);
    if (ended) return ended;
    const r = await this.executor.undo(
      id,
      ctx,
      opts.confirmation ? { confirmation: opts.confirmation } : {},
    );
    return viewOf(r, ["undo"]);
  }

  /**
   * The undo of a change that is one `session.start` with nothing left to undo (phase 5
   * follow-up RT-P5-2): the row is marked irreversible (the Changes screen stops offering it)
   * and the human is told why, before the executor runs anything. The check is made for that
   * start (`after.start_id`, the scheduler entry the port answered with), so a later start of
   * the same agent, running or not, never stands in for it. A start made from a phone is a
   * remote row (`after.remote_command_id`) the PC runs: while it is `pending` the executor
   * cancels it; while it is `picked_up` the PC is starting the session this instant, so the
   * undo is refused as in flight and the row stays undoable for the next try; once `done`,
   * the id the PC's watcher recorded in the row's result (`startId`) names the start, and a
   * result without one (a runner that records none) cannot be tied to a session, so that undo
   * is refused as such rather than stopping something by guesswork; a `failed` row never ran.
   * A start whose port named the session (the chat's start waits for its run) is checked by
   * that session: still running, the executor stops it; ended, it is refused as above. A
   * composed change (the start is one part; its undo is a no-op inside the whole) goes to the
   * executor as before.
   */
  private async endedStart(
    changeLogId: string,
    humanId: string,
  ): Promise<CommandResultView | null> {
    const { store } = this.deps;
    const row = await store.changeLog.get(changeLogId);
    if (!row || row.human_id !== humanId) return null;
    const refusal = await this.startUndoRefusal(row);
    if (!refusal) return null;
    const refused: CommandResultView = {
      status: "refused",
      reason: refusal.reason,
      code: refusal.code,
      card: null,
      commands: ["undo"],
    };
    if (!refusal.ended) {
      this.logger.info("undo of a session.start deferred: the PC is picking the start up", {
        changeLogId,
      });
      return refused;
    }
    await store.changeLog.update(row.id, row.version, { undo_state: "irreversible" });
    this.logger.info("undo of a session.start refused: nothing left to undo", {
      changeLogId,
      reason: refusal.reason,
    });
    return refused;
  }

  /**
   * Why the undo of a change that is one `session.start` cannot work now (`endedStart`), with
   * the code the refusal carries, and whether nothing is left to undo (`ended`: the start's
   * session ended, it never ran, or it cannot be tied to a session) rather than in flight. Null
   * when it can, or when the executor decides (a named session that still runs, a composed
   * change, a row that is not undoable). Reads only: `endedStart` marks the row, and the change
   * log shows the reason in place of Undo (`undoBlocked`, later #36).
   */
  private async startUndoRefusal(
    row: ChangeLogRow,
  ): Promise<{ reason: string; code: string; ended: boolean } | null> {
    const { store } = this.deps;
    if (row.undo_state !== "undoable") return null;
    const commands = row.commands as { name?: unknown }[];
    if (commands.length !== 1 || commands[0]?.name !== "session.start") return null;
    const after =
      row.after && typeof row.after === "object" && !Array.isArray(row.after)
        ? (row.after as JsonObject)
        : {};
    // l4-starts-carried (L4a-left-5): a start kept for the credential's reset has no session yet:
    // while it waits, its Undo drops it (the command's own undo; nothing has run to stop).
    // fixup-l4-starts-carried: once it no longer waits (it ran at the reset, it was cancelled),
    // there is nothing left to undo: refused, never "Undone" over a later wait of the project.
    if (after.kept_start === true) {
      const waits = this.deps.keptStartWaits;
      if (!waits) return null;
      const projectId = typeof after.project_id === "string" ? after.project_id : null;
      const keptId = typeof after.kept_id === "string" ? after.kept_id : null;
      if (projectId && keptId && (await waits(projectId, keptId).catch(() => true))) return null;
      return { reason: KEPT_START_GONE_REASON, code: "validation", ended: true };
    }
    const check = this.deps.startUndoState;
    if (!check) return null;
    // A start that waited for its run names its session ('answers', phase E: the chat's start
    // and `POST /sessions`' way): while that session runs the executor's undo stops it; once it
    // ended there is nothing to undo, as for a start found through the scheduler.
    if (typeof after.session_id === "string") {
      const session = await store.session.get(after.session_id);
      if (session && LIVE_SESSION.has(session.status)) return null;
      return { reason: SESSION_START_ENDED_REASON, code: "validation", ended: true };
    }
    let startId = typeof after.start_id === "string" ? after.start_id : undefined;
    let reason = SESSION_START_ENDED_REASON;
    if (typeof after.remote_command_id === "string") {
      const remote = await store.remoteCommand.get(after.remote_command_id);
      if (remote?.status === "pending") return null;
      if (remote?.status === "picked_up")
        return { reason: SESSION_START_IN_FLIGHT_REASON, code: "unavailable", ended: false };
      if (remote?.status === "failed") {
        startId = undefined;
        reason = SESSION_START_NOT_RUN_REASON;
      } else {
        startId = remoteStartId(remote?.result);
        if (!startId) reason = SESSION_START_UNKNOWN_REASON;
      }
    }
    const agentId = typeof after.agent_id === "string" ? after.agent_id : row.agent_id;
    if (!agentId || (await check(agentId, startId)) !== "ended") return null;
    return { reason, code: "validation", ended: true };
  }

  activeProject(humanId: string): Promise<string | null> {
    return activeProjectOf(this.deps.store, humanId);
  }

  // -------------------------------------------------------------------------------------
  // The daemon's routes (the UI, the palette, the phone, email replies)

  /** A yes, a tap, an email token or a paired device answers the pending change card. */
  async confirm(pendingId: string, answer: ConfirmationAnswer): Promise<CommandResultView> {
    const pending = this.executor.getPending(pendingId);
    const r = await this.executor.confirm(pendingId, answer);
    return viewOf(r, commandsOf(pending?.card));
  }

  async cancel(pendingId: string, by: Actor): Promise<CommandResultView> {
    const pending = this.executor.getPending(pendingId);
    const r = await this.executor.cancel(pendingId, by);
    return viewOf(r, commandsOf(pending?.card));
  }

  /** A change card still waiting for its yes (a conversation's card after a restart). */
  pendingCard(id: string): PendingCardView | null {
    const p = this.executor.getPending(id);
    if (!p) return null;
    const cost = p.card.impact.costUsdMicro;
    return {
      readback: p.readback,
      commands: commandsOf(p.card),
      decision: p.decision,
      ...(typeof cost === "number" ? { costUsdMicro: cost } : {}),
      what: p.card.what,
    };
  }

  pending(humanId?: string): PendingView[] {
    return this.executor.pending(humanId).map((p) => ({ ...p, cardJson: cardToJson(p.card) }));
  }

  /** The change log (spec Q.11), newest first; `undoable` lists only what can still be undone. */
  async changeLog(
    filter: { humanId?: string; projectId?: string; undoable?: boolean; limit?: number } = {},
  ): Promise<ChangeLogRow[]> {
    const { store, clock } = this.deps;
    if (filter.undoable) {
      return store.changeLog.undoable(
        {
          ...(filter.humanId ? { humanId: filter.humanId } : {}),
          ...(filter.projectId ? { projectId: filter.projectId } : {}),
        },
        clock.nowIso(),
        { limit: filter.limit ?? 100 },
      );
    }
    return store.changeLog.list(
      {
        ...(filter.humanId ? { human_id: filter.humanId } : {}),
        ...(filter.projectId ? { project_id: filter.projectId } : {}),
      } as never,
      { orderBy: [{ column: "created_at", direction: "desc" }], limit: filter.limit ?? 100 },
    );
  }

  /** The last chat line before the current one, for "make this a task". */
  private async lastMessage(turn: CommandTurn): Promise<string | undefined> {
    try {
      const seq = await this.deps.store.event.latestSeq(turn.sessionId);
      const rows = await this.deps.store.event.list(turn.sessionId, Math.max(0, seq - 30), 30);
      for (const e of [...rows].reverse()) {
        if (e.type !== "chat.reply" && e.type !== "chat.human") continue;
        // A notice about the app ("No Claude key …", U-047) is no message to make a task of.
        if ((e.payload as { notice?: unknown } | null)?.notice === true) continue;
        const text = (e.payload as { text?: unknown } | null)?.text;
        if (typeof text === "string" && text.trim() && text !== turn.wordsUsed) return text;
      }
    } catch (e) {
      this.logger.warn("could not read the last chat line", { error: errorMessage(e) });
    }
    return undefined;
  }
}

function commandsOf(card: ChangeCard | null | undefined): string[] {
  if (!card) return [];
  return card.parts?.length ? card.parts.map((p) => p.command) : [card.command];
}

/** The port's view of an executor result; the card travels as JSON for the UI. */
export function viewOf(r: ExecuteResult, commands: string[]): CommandResultView {
  const cost = r.card?.impact.costUsdMicro;
  const base: CommandResultView = {
    status: r.status,
    commands,
    card: r.card ? cardToJson(r.card) : null,
    ...(typeof cost === "number" ? { costUsdMicro: cost } : {}),
  };
  switch (r.status) {
    case "done":
      return { ...base, sentence: r.sentence, changeLogId: r.changeLogId, undoToken: r.undoToken };
    case "partial":
      return {
        ...base,
        sentence: r.sentence,
        changeLogId: r.changeLogId,
        undoToken: r.undoToken,
        reason: r.note,
      };
    case "pending":
      return {
        ...base,
        readback: r.readback,
        pendingId: r.pendingId,
        decision: r.decision,
        // L4-selftasks-117: a chat read-back waits until it is answered: it has no expiry.
        ...(r.expiresAt ? { expiresAt: r.expiresAt } : {}),
      };
    case "cancelled":
      return { ...base, pendingId: r.pendingId };
    default:
      return {
        ...base,
        reason: r.reason,
        code: r.code,
        ...(r.pendingId ? { pendingId: r.pendingId } : {}),
        ...(r.status === "refused" && r.details ? { details: r.details } : {}),
      };
  }
}

/**
 * The reason `session.start`'s undo passes to the kill port (`@forerunner/commands`,
 * `commands/session.ts`); the registry test below pins the coupling.
 */
export const SESSION_START_UNDO_REASON = "undo of session.start";
/** What the undo of a `session.start` whose session already ended answers with. */
export const SESSION_START_ENDED_REASON =
  "the session this start began has already ended; there is nothing to undo";
/** The statuses of a session that still runs: an undo of its start stops it. */
const LIVE_SESSION: ReadonlySet<string> = new Set(["planned", "running", "paused"]);
/**
 * The undo of a phone's `session.start` while the PC has taken the remote row but not
 * recorded its result yet: refused for the moment, the row stays undoable.
 */
export const SESSION_START_IN_FLIGHT_REASON =
  "your PC is picking this start up right now; undo it again in a moment";
/** The undo of a phone's `session.start` whose remote row the PC failed: nothing ran. */
export const SESSION_START_NOT_RUN_REASON =
  "this start never ran (the PC refused or dropped it); there is nothing to undo";
/**
 * The undo of a phone's `session.start` whose remote row completed without a start identity
 * (a runner that records none, such as the cloud runner): its session cannot be found from
 * here, so nothing is stopped by guesswork.
 */
export const SESSION_START_UNKNOWN_REASON =
  "the runner that picked this start up recorded no identity for its session, so it cannot be undone from here; stop the session by hand if it still runs";
/** The principal's conversation session is never a work session (`summary` marks it). */
const CONVERSATION_SUMMARY = "conversation";

/**
 * How long a start from chat, voice or the palette waits for its run to begin: the daemon's
 * `SESSION_START_WAIT_MS` (`POST /sessions`), the same 15 s.
 */
export const START_WAIT_MS = 15_000;

/**
 * The start id a remote `start` row's result carries (`RemoteCommandWatcher.runStart` writes
 * `{ kind: "start", result, startId }`), or undefined for a result without one.
 */
export function remoteStartId(result: JsonValue | null | undefined): string | undefined {
  if (!result || typeof result !== "object" || Array.isArray(result)) return undefined;
  const id = (result as JsonObject).startId;
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

export interface SessionStartOutcome {
  /** Never known synchronously: the scheduler starts the runner in the background. */
  sessionId?: string;
  /**
   * The identity of the start: the scheduler's entry id, the same through the queue and the
   * run. `session.start` keeps it in its change log row (`after.start_id`) and its undo names
   * it (`KillScope.startId`), so the undo acts on this start and never on a later one.
   */
  startId: string;
  outcome: StartOutcome;
}

/**
 * What the undo of a `session.start` would do: drop the request still waiting (`pending`:
 * queued behind a running session or deferred by quiet hours), stop the session that start
 * began and that still runs (`running`), or nothing because that session ended, or the row
 * names no start the scheduler knows (`ended`).
 */
export type StartUndoState = "pending" | "running" | "ended";

export interface SessionCommandPorts extends Pick<CommandPorts, "startSession" | "kill"> {
  /**
   * The state of one start of the agent: `startId` is the identity `startSession` answered
   * with. Without it (a row written before starts had one) nothing running is ever matched,
   * so the answer is `ended`.
   */
  startUndoState(agentId: string, startId?: string): Promise<StartUndoState>;
}

const nothingStopped = () => ({ stoppedRuns: 0, killedProcesses: 0 });

/**
 * The session row a running start began, if its run has made it yet: the agent's active row of
 * this install's runner kind with the start's trigger, begun at or after the start (the
 * earliest such). The undo of a `session.start` stops it; `POST /sessions` answers with it.
 */
export async function sessionOfStart(
  store: Pick<StateStore, "session">,
  agentId: string,
  start: Pick<SchedulerLogEntry, "at" | "req">,
  runner: SessionRow["runner"] = "pc",
): Promise<SessionRow | undefined> {
  const rows = (await store.session.active(agentId)).filter(
    (s) =>
      s.summary !== CONVERSATION_SUMMARY &&
      s.runner === runner &&
      s.trigger === start.req.trigger &&
      (s.started_at ?? s.created_at) >= start.at,
  );
  rows.sort((a, b) =>
    (a.started_at ?? a.created_at) < (b.started_at ?? b.created_at)
      ? -1
      : (a.started_at ?? a.created_at) > (b.started_at ?? b.created_at)
        ? 1
        : a.id < b.id
          ? -1
          : 1,
  );
  return rows[0];
}

/**
 * The `startSession` and `kill` ports of the command registry over the scheduler, the kill
 * switch and the store's sessions. `session.start` reports the scheduler's outcome and the
 * start's identity (`startId`; the session id is never known synchronously); its undo
 * arrives as a kill of the agent's scope naming that start (`{ agentId, startId }`) with
 * `SESSION_START_UNDO_REASON` and is answered by `startUndoState`: a start still waiting
 * (queued or deferred, wherever it waits in the line) is dropped, and no other
 * (`Scheduler.cancelPending` with its id); a start whose session still runs
 * (`Scheduler.activeStart` carries its id) is stopped as that session only
 * (`{ agentId, sessionId }`, the row this runner began for it: the agent's active row of this
 * install's runner kind with the start's trigger, begun at or after the start), never as
 * the agent's scope, so the kill switch holds nothing else and the next scheduled session
 * runs; a start that is neither (its session ended) is a no-op that never reaches the kill
 * switch (`CommandLoop.undo` marks such a
 * row irreversible with `SESSION_START_ENDED_REASON`). A later start of the same agent, by
 * hand, from the phone or by schedule, is never mistaken for the one undone, and an undo
 * whose row names no start matches nothing running. A start made from a phone is a remote
 * row the PC's `RemoteCommandWatcher` runs through this same scheduler; the id it records in
 * the row's result is what `session.start`'s undo passes here for such a row. `session.stop`
 * reaches the kill switch with its scope and words, and with whose stop it is (design §4.9):
 * everything or the agent (both freeze) is Stop all, one session is the person's Stop now, as
 * is the undo of their own start. The words ("human <id> via chat") are never read for that.
 */
export function sessionCommandPorts(deps: {
  scheduler: Pick<Scheduler, "requestStart" | "cancelPending" | "waitingAhead" | "activeStart"> &
    Partial<Pick<Scheduler, "runOutcome">>;
  kill: {
    stop(
      scope: KillScope | "all",
      reason: string,
      opts?: StopOptions,
    ): Promise<{ stoppedRuns: number; killedProcesses: number }>;
  };
  /** The sessions of the store: the row of the running session an undo stops. */
  store: Pick<StateStore, "session">;
  /** The runner this scheduler starts sessions on (the rows' `runner`); default `pc`. */
  runner?: SessionRow["runner"];
  /**
   * Waiting for a started run as `POST /sessions` does (phase E): the daemon's `session` events
   * (`session.started` with the agent's id), its clock, and how long at most
   * (`START_WAIT_MS`). Absent (a one-shot), the start answers the scheduler's outcome at once.
   */
  wait?: {
    events: {
      on(event: "session", listener: (e: { type?: string; agentId?: string }) => void): unknown;
      off(event: "session", listener: (e: { type?: string; agentId?: string }) => void): unknown;
    };
    clock: Pick<Clock, "sleep">;
    timeoutMs?: number;
  };
}): SessionCommandPorts {
  const logger = log("session-ports");
  const runner = deps.runner ?? "pc";
  const startUndoState = async (agentId: string, startId?: string): Promise<StartUndoState> => {
    if (!startId) return "ended";
    // Any waiting start, not only the first (U-043: several wait in order now).
    if (deps.scheduler.waitingAhead(agentId, startId) !== undefined) return "pending";
    if (deps.scheduler.activeStart(agentId)?.id === startId) return "running";
    return "ended";
  };
  const sessionOf = (agentId: string, start: SchedulerLogEntry) =>
    sessionOfStart(deps.store, agentId, start, runner);
  return {
    startSession: async (req) => {
      // Phase E: a started run is waited for as `POST /sessions` waits (its `session.started`,
      // its end, or the wait's limit), so the chat's "Started a session" names the session it
      // started and a run that fails before its session begins is said as that failure (before,
      // the reply came with the scheduler's outcome alone: no session to link, and "started"
      // for a run that never began). Listening starts before asking: the run can begin first.
      const wait = deps.wait;
      let begun: () => void = () => undefined;
      const sessionBegun = new Promise<"begun">((resolve) => {
        begun = () => resolve("begun");
      });
      const onSession = (e: { type?: string; agentId?: string }) => {
        if (e.type === "session.started" && e.agentId === req.agentId) begun();
      };
      wait?.events.on("session", onSession);
      const waited = new AbortController();
      try {
        const entry = await deps.scheduler.requestStart({
          agentId: req.agentId,
          projectId: req.projectId,
          trigger: req.trigger,
          // S-1: the registry's session.start is the person's own start (chat and voice only
          // after their yes, the palette, the phone): it runs inside quiet hours too.
          by: "person",
          reason: req.reason,
          ...(req.budgetUsdMicro ? { budgetUsdMicro: req.budgetUsdMicro } : {}),
          // sk-carried-nc (W8j-rvpw-floorpaths): the CHF set, which the session runs on.
          ...(req.budgetChfMicro ? { budgetChfMicro: req.budgetChfMicro } : {}),
        } as StartRequest);
        let sessionId: string | undefined;
        if (wait && entry.result === "started") {
          const ended =
            deps.scheduler.runOutcome?.(entry.id) ?? new Promise<never>(() => undefined);
          const timedOut = wait.clock.sleep(wait.timeoutMs ?? START_WAIT_MS, waited.signal).then(
            () => "timeout" as const,
            () => "timeout" as const,
          );
          const first = await Promise.race([sessionBegun, ended, timedOut]);
          if (typeof first === "object" && !first.ok) throw first.error;
          sessionId = (await sessionOf(req.agentId, entry))?.id;
        }
        return {
          sessionId,
          startId: entry.id,
          outcome: entry.result,
        } satisfies SessionStartOutcome;
      } finally {
        waited.abort();
        wait?.events.off("session", onSession);
      }
    },
    kill: async (scope, reason) => {
      if (
        reason === SESSION_START_UNDO_REASON &&
        scope !== "all" &&
        scope.agentId &&
        !scope.sessionId
      ) {
        const { agentId, startId } = scope;
        const state = await startUndoState(agentId, startId);
        if (state === "pending") {
          deps.scheduler.cancelPending(agentId, reason, startId);
          return nothingStopped();
        }
        if (state === "ended") return nothingStopped();
        const start = deps.scheduler.activeStart(agentId);
        const session = start ? await sessionOf(agentId, start) : undefined;
        if (!session) {
          logger.warn("undo of a session.start: the running start has no session row yet", {
            agentId,
            startId,
          });
          return nothingStopped();
        }
        return deps.kill.stop({ agentId, sessionId: session.id }, reason, { by: "you" });
      }
      if (scope === "all") return deps.kill.stop(scope, reason, { by: "stop_all" });
      // The kill switch's scope is the agent and the session; a start id is the port's. One
      // session is the person's Stop now (design §3.7): it freezes nothing, so the next start
      // works; the agent's scope is Stop all's freeze.
      const { startId: _startId, ...killScope } = scope;
      return killScope.sessionId
        ? deps.kill.stop(killScope, reason, { by: "you", freeze: false })
        : deps.kill.stop(killScope, reason, { by: "stop_all" });
    },
    startUndoState,
  };
}

/**
 * The session cap a project's settings hold, as the command registry writes it (spec Q, I):
 * a temporary override ("give it 20 francs tonight") while its window is open, else the
 * permanent `session_cap_usd_micro`, else the given default. The scheduler-started session
 * and the settings screen therefore read the same cap.
 */
export function sessionCapFromSettings(
  settings: JsonObject | null | undefined,
  nowMs: number,
  fallback: number,
  /**
   * w8i-fake-drift (W8i-chf-anchor's sibling, ADR 0008 point 2): the day's CHF per USD. With it, a
   * budget the person set in CHF is that figure at this rate (as the monthly cap, `monthlyCapAt`),
   * so CHF 5.00 set at 0.80 never lets a session spend more than CHF 5.00 at 1.25. Without it (a
   * caller with no rate), the USD amount stored beside it.
   */
  chfPerUsd?: number,
): {
  usdMicro: number;
  /**
   * w8j-plain-words (W8j-fxst-floorfirst): the CHF the person set, when the settings hold one
   * (an override's or the setting's `*_chf_micro`); null for the default and for a store an
   * earlier version wrote with USD only (the caller knows its default's CHF).
   */
  chfMicro: number | null;
  origin: "override" | "setting" | "default";
  expiresAt: string | null;
} {
  const chfOf = (chf: unknown): number | null =>
    typeof chf === "number" && Number.isInteger(chf) && chf > 0 ? chf : null;
  const atRate = (usd: number, chf: unknown): number => {
    const set = chfOf(chf);
    return chfPerUsd && set !== null ? chfToUsdMicro(set, chfPerUsd) : usd;
  };
  const override = settings?.[SESSION_OVERRIDE_KEY];
  if (override && typeof override === "object" && !Array.isArray(override)) {
    const o = override as JsonObject;
    const cap = o.cap_usd_micro;
    const expires = o.expires_at;
    if (
      typeof cap === "number" &&
      Number.isInteger(cap) &&
      cap > 0 &&
      typeof expires === "string" &&
      Date.parse(expires) > nowMs
    )
      return {
        usdMicro: atRate(cap, o.cap_chf_micro),
        chfMicro: chfOf(o.cap_chf_micro),
        origin: "override",
        expiresAt: expires,
      };
  }
  const cap = settings?.[SESSION_CAP_KEY];
  if (typeof cap === "number" && Number.isInteger(cap) && cap > 0)
    return {
      usdMicro: atRate(cap, settings?.[SESSION_CAP_CHF_KEY]),
      chfMicro: chfOf(settings?.[SESSION_CAP_CHF_KEY]),
      origin: "setting",
      expiresAt: null,
    };
  return { usdMicro: fallback, chfMicro: null, origin: "default", expiresAt: null };
}
