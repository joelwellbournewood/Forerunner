// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, ForerunnerError, isInside, join, run, SystemClock } from "@forerunner/platform";
import type { HealthView } from "@forerunner/runtime/daemon/api-types";
import { composeRuntime, type RuntimeApp } from "@forerunner/runtime/daemon/compose";
import { MERGE_PRESS_LOST_FILE } from "@forerunner/runtime/daemon/pull-requests";
import { createDaemonApp, SHUTDOWN_DELAY_MS } from "@forerunner/runtime/daemon/server";
import { latestWorkRun, pendingOfRun } from "@forerunner/runtime/session/review-pending";
import { SECRET_NAMES } from "@forerunner/runtime/setup/wizard";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it, vi } from "vitest";
import { GitOps } from "../../../packages/capabilities/src/githost/git.ts";
import { GitHubHost } from "../../../packages/capabilities/src/githost/github.ts";
import { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import { PUSH_HELD_FILE } from "../../../packages/capabilities/src/githost/pr-executor.ts";
import { EXIT_DEADLINE_MS } from "../../../packages/runtime/src/cli/main.ts";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import { benchOptionsFromEnv, createRolePlayer } from "../../../testenv/src/bench/role-player.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import { FakeGitHost } from "../../../testenv/src/githost/fake-git-host.ts";
import { createClient, type DaemonClient } from "../src/api/client.ts";
import { subscribeDaemonEvents } from "../src/api/sse.ts";
import {
  displayNow,
  nextLineNow,
  openSessionLabel,
  runKnownOf,
  statusLineNow,
} from "../src/lib/run-known.ts";
import { memoryStorage } from "../src/lib/storage.ts";
import { displayOf } from "../src/lib/task-actions.ts";
import { planningFailedLine } from "../src/pages/project/IntakeBanner.tsx";
import { firstSessionLead } from "../src/pages/project/SummaryTab.tsx";
import { RUN_NOT_KNOWN, workingNowHeading } from "../src/shell/RunIndicator.tsx";
import { bootstrapStore, connectionHandlers, refreshProjects } from "../src/store/context.tsx";
import { createStore, type UiState } from "../src/store/store.ts";
import {
  composeWithRolePlayer,
  eventually,
  NO_ENGINE,
  REGISTRY,
  ShiftedClock,
  youPressMerge,
} from "./real-daemon-harness.ts";

/**
 * The UI's own client against the real daemon (U-008 in docs/status/UPDATE-LOG.md). The screen
 * tests run against `fake-daemon.ts`, which answered routes the daemon never had (the
 * next-session queue, the docs, the import) and a session from `POST /sessions` where the daemon
 * answers the scheduler's outcome; the screens passed their tests and failed in the app
 * (U-003 to U-006). Here the whole runtime is composed as `fr daemon` composes it, the client
 * the screens use calls it through `app.request`, and every answer is parsed with the UI's
 * schemas: a route the daemon lacks or an answer of another shape fails this file.
 *
 * Here: Quit and the service stopping (what Quit waits for and says, a push or a
 * sync it cuts short, the daemon starting again).
 */

describe("the UI client against the real daemon: Quit during 'Being reviewed', then the daemon starts again (stops, L-1)", () => {
  it("the task reads Ready, the Update says its work is kept for the next Start, which reviews it without running it again", async () => {
    // Live check of phase C (2026-11-02): Quit while the critic reviewed "Contact page", then
    // reopen: the row and drawer read "Being reviewed · The critic is checking the work." for
    // good, Start had nothing to run, and the Update said "Nothing was left half done." Quit's
    // stop had released the task's claim, which leaves a task in review in review, and the
    // next start freed only the tasks still claimed.
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-quit-review-"));
    const env = { FORERUNNER_HOME: home };
    const dirs = appDirs({ env });
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    // The review holds where the live one was: opening the page in a browser, a step that
    // does not end when the process is asked to stop.
    let trying = false;
    const first = await composeWithRolePlayer(
      {},
      {
        env,
        dirs,
        stateUrl,
        tryIt: {
          tryPages: () => {
            trying = true;
            return new Promise(() => undefined);
          },
        },
      },
    );
    let projectId = "";
    let taskId = "";
    try {
      const project = await first.client.createProject({ name: "Garden club", goal: "Pages" });
      projectId = project.id;
      const page = await first.client.createTask(project.id, {
        title: "Contact page in contact.html",
        outcome: "contact.html says how to reach the club",
        riskTier: 1,
        specialist: "coder",
      });
      taskId = page.id;
      const agentId = (await first.client.agents())[0]?.id ?? "";
      await first.client.startSession({ agentId, projectId });
      await eventually(
        async () =>
          trying &&
          (await first.client.tasks(projectId)).find((t) => t.id === taskId)?.display?.label ===
            "Being reviewed",
        "the task to read Being reviewed",
        async () => (await first.client.tasks(projectId)).map((t) => t.status).join(", "),
        30_000,
      );
      // Quit, as the desktop shell's Quit asks the daemon (`POST /shutdown`): every run stops
      // and every claim is released; then the process ends.
      const { app, token } = createDaemonApp(first.rt, { onShutdown: () => undefined });
      const quit = await app.request("/shutdown", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(quit.status).toBe(202);
    } finally {
      await first.rt.close();
    }

    // Forerunner opens again on the same home.
    const second = await composeWithRolePlayer({}, { env, dirs, stateUrl, tryIt: false });
    try {
      const row = (await second.client.tasks(projectId)).find((t) => t.id === taskId);
      expect(row?.display?.label).toBe("Ready");
      const me = await second.client.me();
      const updates = (await second.client.inbox(me.id)).messages.map((m) => m.body);
      // w8j-quit-wait: the coder's result is kept on this computer for the review Quit cut
      // (W8h-ghwd-recovery), and the Update says what the next Start does with it (before:
      // '... is ready again.', which said nothing of it).
      expect(updates).toContain(
        'Your last session was interrupted when Forerunner closed. On Garden club, "Contact page in contact.html" keeps its work on this computer; your next Start reviews it without running it again.',
      );
      expect(updates.join("\n")).not.toContain("Nothing was left half done.");
      const check = await second.client.startCheck(projectId);
      expect(check.runnable.map((t) => t.taskId)).toContain(taskId);
      // l4-starts-sessions (L4-money-207, design §5's crash example): the Update offers Continue
      // (before: only Mark read), the person's Start that goes on with the interrupted session.
      const crashUpdate = (await second.client.inbox(me.id)).messages.find((m) =>
        m.body.startsWith("Your last session was interrupted when Forerunner closed."),
      );
      expect(crashUpdate?.action).toMatchObject({
        kind: "continue",
        label: "Continue",
        projectId,
        explain: expect.stringMatching(
          /^Opens Start with the rest of your last session and the \$\d+\.\d{2} left of its budget\.$/,
        ),
      });
      // The next Start, through that Continue, runs it and the critic reviews it.
      const agentId = (await second.client.agents())[0]?.id ?? "";
      const started = await second.client.startSession({
        agentId,
        projectId,
        continues: crashUpdate?.action?.sessionId ?? "",
      });
      await eventually(
        async () => (await second.client.session(started.session?.id ?? "")).status !== "running",
        "the next session to end",
        async () => (await second.client.tasks(projectId)).map((t) => t.status).join(", "),
        30_000,
      );
      const done = await second.client.task(taskId);
      expect(done.task.status).toBe("done");
      expect(done.runs.some((r) => r.kind === "review")).toBe(true);
      expect(second.criticCalls.length).toBeGreaterThan(0);
      // As the Update said: reviewed without running it again.
      expect(second.specialistCalls).toHaveLength(0);
      // The Continue goes on with the interrupted session; once its task is done it is gone.
      expect(
        (await second.client.sessionEvents(started.session?.id ?? "")).some(
          (e) =>
            e.type === "session.started" &&
            (e.payload as { continues?: string }).continues === crashUpdate?.action?.sessionId,
        ),
      ).toBe(true);
      expect(
        (await second.client.inbox(me.id)).messages.find((m) => m.id === crashUpdate?.id)?.action,
      ).toBeUndefined();
    } finally {
      await second.rt.close();
    }
  }, 120_000);
});

describe("w8-shared-repo, wave 8: the app's Quit while a plan is drafted reads as the daemon closing, not as a Stop (W8c-left-13)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("POST /shutdown while the plan of an Add to brief is drafted: after the start the banner and the project's line say 'Forerunner closed before the plan from your brief was drafted', never 'Planning was stopped', with Try again", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fr-ui-real-w8d-quit-"));
    homes.push(dir);
    const player = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(dir, "model-calls.jsonl") }),
      ),
    );
    // The planning call waits until the Quit stops it (its abort signal ends the call, as a
    // real provider's request ends).
    let atModel: () => void = () => undefined;
    const reached = new Promise<void>((r) => {
      atModel = r;
    });
    const plain = player.stream.bind(player);
    player.stream = (req) => {
      if (detectRole(req).role !== "intake") return plain(req);
      atModel();
      return {
        [Symbol.asyncIterator]: () => ({
          next: () =>
            new Promise<IteratorResult<never>>((_resolve, reject) => {
              const stop = () => reject(req.signal?.reason ?? new Error("aborted"));
              if (req.signal?.aborted) stop();
              else req.signal?.addEventListener("abort", stop, { once: true });
            }),
        }),
      };
    };
    const open = async (provider: ReturnType<typeof createRolePlayer>) => {
      const rt = await composeRuntime({
        env: { FORERUNNER_HOME: dir },
        dirs: appDirs({ env: { FORERUNNER_HOME: dir } }),
        config: null,
        clock: new SystemClock(),
        stateUrl: `sqlite:${join(dir, "state.sqlite")}`,
        vault: new MemoryVault(),
        provider,
        registryDir: REGISTRY,
        identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.0.0-ui-contract",
        sandboxDetection: NO_ENGINE,
        startServices: false,
      });
      const { app, token } = createDaemonApp(rt, { onShutdown: () => undefined });
      const client = createClient(
        {
          baseUrl: "http://daemon.test",
          token,
          source: "env",
          installId: null,
          platform: null,
          shellVersion: null,
        },
        (input, init) => Promise.resolve(app.request(input, init)),
      );
      return { rt, client, app, token };
    };
    let { rt, client, app, token } = await open(player);
    let projectId = "";
    try {
      const project = await client.createProject({
        name: "Shop",
        goal: "A shop",
        brief: "A shop for the village market.",
      });
      projectId = project.id;
      await client.proposeIntakeInBackground(project.id, {
        brief: "A shop page with three products and a contact form.",
      });
      await reached;
      // The desktop shell's Quit.
      const res = await app.request("/shutdown", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(202);
      await rt.intake.inFlight(project.id)?.catch(() => undefined);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
    ({ rt, client, app, token } = await open(
      createRolePlayer(
        benchOptionsFromEnv(
          { FORERUNNER_BENCH_DELAY_MS: "0" },
          new ModelCallLog({ file: join(dir, "model-calls.jsonl") }),
        ),
      ),
    ));
    try {
      const status = await client.intakeStatus(projectId);
      expect(status.state).toBe("failed");
      expect(status.error).toBe("Forerunner closed before the plan from your brief was drafted.");
      expect(planningFailedLine(status.error)).toBe(
        "Planning failed: Forerunner closed before the plan from your brief was drafted.",
      );
      const card = (await client.projects()).find((p) => p.id === projectId);
      expect(card?.statusLine).toEqual({
        kind: "planning_failed",
        text: "Planning failed: Forerunner closed before the plan from your brief was drafted",
        action: { kind: "retry", label: "Try again", to: null },
      });
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

// w8j-quit-wait, wave 8 (W8i-ma-quitpush, never cut; W8i-cm-quitwait): Quit (`POST /shutdown`)
// while a run's push is under way. The push is held at GitHub (the bare repository's pre-receive
// hook waits), then let through or cut short (the hook refuses). Cut short, as when the desktop
// shell ends the daemon before the push is through (Quit now): the work must stay kept on this
// computer, the next Start must finish it with no specialist call, and no sentence (the task
// row, the Last result, the Inbox, the session log) may say it was pushed or opened. Let
// through: Quit says what it waits for (`/shutdown`'s answer and `/health`'s `closing`, the
// shell's closing window reads them) and asks the process to end only once the push is done.
describe("w8j-quit-wait, wave 8: a push Quit cuts short is kept on this computer and finished at the next Start (W8i-ma-quitpush); Quit waits for a push and says so (W8i-cm-quitwait)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  /** Words that say the work reached GitHub: pushed, opened, a pull request's number. */
  const SAYS_PUSHED = /\bpushed\b|\bopened\b|has its pull request|pull request #\d|\/pull\/\d/i;
  const TITLE = "Write the notes page in notes.md";

  /**
   * A project on `o/site` with one task, a session started on it, and its push held at GitHub:
   * GitHub holds the push of the task's branch (`fr/<id>-write-the-notes-page...`) while
   * `gate/hold` is there; it says so (`gate/held`) and waits until the case lets it through
   * (`gate/release`) or cuts it short (`gate/cut`). Other pushes (the docs scaffold) go through.
   */
  async function heldPush(label: string) {
    const home = mkdtempSync(join(tmpdir(), `fr-ui-real-w8j-${label}-`));
    homes.push(home);
    const bare = join(home, "site.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const seed = new GitOps({
      cwd: join(home, "seed"),
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await seed.clone(bare);
    writeFileSync(join(home, "seed", "README.md"), "# site\n");
    await seed.commitAll("seed");
    await seed.push("main");
    const gate = join(home, "gate");
    mkdirSync(gate);
    const g = gate.replace(/\\/g, "/");
    writeFileSync(
      join(bare, "hooks", "pre-receive"),
      [
        "#!/bin/sh",
        "grep -q ' refs/heads/fr/[0-9a-f]*-write-the-notes-page' || exit 0",
        `[ -e '${g}/hold' ] || exit 0`,
        `: > '${g}/held'`,
        `while [ ! -e '${g}/release' ] && [ ! -e '${g}/cut' ]; do sleep 0.1; done`,
        `[ -e '${g}/cut' ] && exit 1`,
        "exit 0",
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    const memory = new MemoryGitHost("alice");
    await memory.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
    const env = { FORERUNNER_HOME: home };
    const over = {
      env,
      dirs: appDirs({ env }),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      gitHost: memory,
    };
    // The task's pull requests on GitHub (the docs scaffold's own is not one of them).
    const taskPullRequests = async () =>
      (await memory.listPullRequests({ owner: "o", name: "site" }, { state: "all" })).filter((p) =>
        p.head.ref.includes("write-the-notes-page"),
      );
    const first = await composeWithRolePlayer({}, over);
    const ids = { projectId: "", taskId: "", sessionId: "" };
    const said = async (c: DaemonClient, sessionIds: string[]) => {
      const rows = await c.tasks(ids.projectId);
      const summary = await c.projectSummary(ids.projectId);
      const me = await c.me();
      const box = await c.inbox(me.id);
      const inbox = [
        ...box.messages.map((m) => m.body),
        ...box.requests.map((r) => JSON.stringify(r)),
      ];
      const log: string[] = [];
      for (const id of sessionIds)
        log.push(
          ...(await c.sessionEvents(id)).filter((e) => e.audience === "person").map((e) => e.text),
        );
      return {
        row: rows.find((t) => t.id === ids.taskId),
        texts: [
          JSON.stringify(rows.find((t) => t.id === ids.taskId)?.display ?? null),
          summary.lastSession?.summary ?? "",
          ...(summary.next ?? []),
          ...inbox,
          ...log,
        ],
      };
    };
    // What the end of the process leaves now: the work kept in the task's folder for its pull
    // request, and the run's result kept for its review.
    const keptNow = async (rt: RuntimeApp) => {
      const holdFile = join(rt.dirs.worktrees, ids.taskId, ".git", PUSH_HELD_FILE);
      const kept = await latestWorkRun(rt.store, ids.taskId);
      return {
        hold: existsSync(holdFile)
          ? (JSON.parse(readFileSync(holdFile, "utf8")) as { waitsForGitHub?: boolean })
              .waitsForGitHub === true
          : false,
        result: !!kept && !!pendingOfRun(kept),
      };
    };
    const startHeld = async () => {
      const site = await first.client.createProject({
        name: "Notes site",
        goal: "A site",
        repos: ["o/site"],
      });
      ids.projectId = site.id;
      const task = await first.client.createTask(site.id, {
        title: TITLE,
        outcome: "notes.md holds the notes",
        riskTier: 1,
        specialist: "coder",
      });
      ids.taskId = task.id;
      writeFileSync(join(gate, "hold"), "");
      const started = await first.client.startSession({
        agentId: first.rt.agent.id,
        projectId: ids.projectId,
      });
      ids.sessionId = started.session?.id ?? "";
      await eventually(
        async () => existsSync(join(gate, "held")),
        "the run's push to reach GitHub",
        async () => (await first.client.tasks(ids.projectId)).map((t) => t.status).join(", "),
        30_000,
      );
      expect(first.specialistCalls.length).toBeGreaterThan(0);
    };
    /** Never left held: a failed expectation still lets the session end. */
    const closeFirst = async () => {
      writeFileSync(join(gate, "cut"), "");
      await settleSessions(first.rt);
      await first.rt.close();
    };
    return {
      gate,
      over,
      first,
      ids,
      said,
      keptNow,
      startHeld,
      closeFirst,
      taskPullRequests,
    };
  }

  /** The next Start on the same home: a review with no specialist call; one pull request. */
  async function nextStartFinishes(w: Awaited<ReturnType<typeof heldPush>>) {
    const second = await composeWithRolePlayer({}, w.over);
    try {
      const reopened = await w.said(second.client, [w.ids.sessionId]);
      const started = await second.client.startSession({
        agentId: second.rt.agent.id,
        projectId: w.ids.projectId,
      });
      expect(started.result).toBe("started");
      await settleSessions(second.rt);
      expect(second.specialistCalls).toHaveLength(0);
      expect(second.criticCalls.length).toBeGreaterThan(0);
      const done = await second.client.task(w.ids.taskId);
      expect(done.task.status).toBe("done");
      const prs = await w.taskPullRequests();
      expect(prs).toHaveLength(1);
      expect(done.task.prUrl).toBe(prs[0]?.htmlUrl);
      const log = (await second.client.sessionEvents(started.session?.id ?? ""))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(existsSync(join(second.rt.dirs.worktrees, w.ids.taskId, ".git", PUSH_HELD_FILE))).toBe(
        false,
      );
      return { reopened, log, prs };
    } finally {
      await settleSessions(second.rt);
      await second.rt.close();
    }
  }

  it("Quit during the push: the work is kept (its hold and its kept result), the next Start reviews it with no specialist call and opens its pull request; nothing said it was pushed or opened before", async () => {
    const w = await heldPush("quitpush");
    // w8j-carried-rest (W8j-rvquit-failedpush): the push is cut short, never refused. The task's
    // git push ends by a signal (its process killed) once the case cuts it, as when the push's
    // process is ended under Quit; a push GitHub refuses is not kept (the next case).
    const realPush = GitOps.prototype.push;
    const cutPush = vi.spyOn(GitOps.prototype, "push").mockImplementation(async function (
      this: GitOps,
      ...args: Parameters<GitOps["push"]>
    ) {
      try {
        return await realPush.apply(this, args);
      } catch (e) {
        if (!args[0].includes("write-the-notes-page") || !existsSync(join(w.gate, "cut"))) throw e;
        throw new ForerunnerError("provider_error", `git push ${args[0]} failed: Killed`, {
          details: { code: null, signal: "SIGKILL" },
        });
      }
    });
    try {
      await w.startHeld();
      // Quit, as the desktop shell asks it.
      const { app, token } = createDaemonApp(w.first.rt, { onShutdown: () => undefined });
      const quit = await app.request("/shutdown", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(quit.status).toBe(202);
      expect(await w.keptNow(w.first.rt)).toEqual({ hold: true, result: true });
      // The push is cut short: its git ends by a signal before GitHub answered it.
      writeFileSync(join(w.gate, "cut"), "");
      await settleSessions(w.first.rt);
      expect(await w.keptNow(w.first.rt)).toEqual({ hold: true, result: true });
      const before = await w.said(w.first.client, [w.ids.sessionId]);
      expect(before.texts.filter((t) => SAYS_PUSHED.test(t))).toEqual([]);
      expect(before.row?.prUrl ?? null).toBeNull();
      expect(await w.taskPullRequests()).toEqual([]);
    } finally {
      await w.closeFirst();
      cutPush.mockRestore();
    }

    // Forerunner opens again on the same home; GitHub takes pushes again.
    rmSync(join(w.gate, "hold"));
    const { reopened, log, prs } = await nextStartFinishes(w);
    expect(reopened.texts.filter((t) => SAYS_PUSHED.test(t))).toEqual([]);
    expect(reopened.row?.status).toBe("ready");
    expect(reopened.row?.display?.label).toBe("Ready");
    // The log says the pull request opened, as a fact of this session; never "GitHub
    // answered" (GitHub was not what it waited for).
    expect(log).toContain(`"${TITLE}" has its pull request #${prs[0]?.number} now.`);
    expect(log.filter((t) => /GitHub answered/.test(t))).toEqual([]);
  }, 120_000);

  // w8j-carried-rest, wave 8 (W8j-rvquit-failedpush, never cut: money): a push GitHub refused
  // after Quit read as cut short: its work and result were kept, so the next Start paid for a
  // critic review and the push was refused again. GitHub's refusal takes the refused-push path,
  // as with no Quit: the task fails with what GitHub said and its card (Try again, Mark done
  // anyway, Cancel task), nothing is kept, and the next Start runs nothing of it.
  it("w8j-carried-rest: Quit during the push and GitHub refuses it: the task fails with GitHub's words and its card, nothing is kept, nothing says it is ready again, and the next Start pays for nothing of it", async () => {
    const w = await heldPush("quitrefused");
    const failedLine = `"${TITLE}" failed: Forerunner could not push the work to o/site: git said "pre-receive hook declined".`;
    try {
      await w.startHeld();
      const { app, token } = createDaemonApp(w.first.rt, { onShutdown: () => undefined });
      const quit = await app.request("/shutdown", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(quit.status).toBe(202);
      expect(await w.keptNow(w.first.rt)).toEqual({ hold: true, result: true });
      // GitHub answers the push with a refusal (its pre-receive hook declines it).
      writeFileSync(join(w.gate, "cut"), "");
      await settleSessions(w.first.rt);
      // Nothing kept for a next Start: no hold, no kept result.
      expect(await w.keptNow(w.first.rt)).toEqual({ hold: false, result: false });
      const after = await w.said(w.first.client, [w.ids.sessionId]);
      expect(after.row?.status).toBe("failed");
      expect(after.texts).toContain(failedLine);
      // Never "ready again" or "ready to continue" beside it.
      expect(after.texts.filter((t) => /ready again|ready to continue/i.test(t))).toEqual([]);
      expect(after.texts.filter((t) => SAYS_PUSHED.test(t))).toEqual([]);
      // The failed task's one card, as for a push refused with no Quit.
      const box = await w.first.client.inbox((await w.first.client.me()).id);
      expect(box.requests.filter((r) => r.taskId === w.ids.taskId)).toHaveLength(1);
      expect(await w.taskPullRequests()).toEqual([]);
    } finally {
      await w.closeFirst();
    }

    // Forerunner opens again on the same home; a Start pays for nothing of the refused task.
    rmSync(join(w.gate, "hold"));
    const second = await composeWithRolePlayer({}, w.over);
    try {
      expect((await second.client.task(w.ids.taskId)).task.status).toBe("failed");
      await second.client
        .startSession({ agentId: second.rt.agent.id, projectId: w.ids.projectId })
        .catch(() => null);
      await settleSessions(second.rt);
      expect(second.specialistCalls).toHaveLength(0);
      expect(second.criticCalls).toHaveLength(0);
      expect((await second.client.task(w.ids.taskId)).task.status).toBe("failed");
      expect(await w.taskPullRequests()).toEqual([]);
    } finally {
      await settleSessions(second.rt);
      await second.rt.close();
    }
  }, 120_000);

  it("Quit while the push is under way waits for it: /shutdown and /health say it finishes a push in the closing window's words, the process is asked to end only once the push is through, and the next Start reviews it with no specialist call", async () => {
    const w = await heldPush("quitwait");
    let endedAfterRelease: boolean | null = null;
    try {
      await w.startHeld();
      const { app, token } = createDaemonApp(w.first.rt, {
        // Whether GitHub had let the push through when the process was asked to end.
        onShutdown: () => {
          endedAfterRelease ??= existsSync(join(w.gate, "release"));
        },
      });
      const health = async () => (await (await app.request("/health")).json()) as HealthView;
      // Nothing of closing before Quit.
      expect((await health()).closing).toBeUndefined();
      const quit = await app.request("/shutdown", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(quit.status).toBe(202);
      expect(await quit.json()).toMatchObject({ stopping: true, finishing: "push" });
      // What the desktop shell's closing window says while it waits.
      expect((await health()).closing).toEqual({
        finishing: "push",
        line: "Finishing a push to GitHub; Forerunner quits when it is done.",
        quitNow:
          "Quitting now stops the push: your work stays on this computer, and your next Start pushes it.",
      });
      // The work is kept all the same, in case the person quits now.
      expect(await w.keptNow(w.first.rt)).toEqual({ hold: true, result: true });
      expect(endedAfterRelease).toBeNull();
      // GitHub takes the push.
      writeFileSync(join(w.gate, "release"), "");
      await eventually(
        async () => endedAfterRelease !== null,
        "Quit to ask the process to end once the push is through",
        async () => JSON.stringify((await health()).closing ?? null),
        30_000,
      );
      expect(endedAfterRelease).toBe(true);
      expect((await health()).closing).toEqual({ finishing: null, line: null, quitNow: null });
      await settleSessions(w.first.rt);
      // Pushed and opened: the pull request is there, and the task names it.
      const prs = await w.taskPullRequests();
      expect(prs).toHaveLength(1);
      const after = await w.said(w.first.client, [w.ids.sessionId]);
      expect(after.row?.prUrl).toBe(prs[0]?.htmlUrl);
      // The session was stopped by Quit; nothing says the task was moved while it ran, or that
      // it failed.
      const events = await w.first.client.sessionEvents(w.ids.sessionId);
      expect(events.filter((e) => e.type === "task.moved_while_running")).toEqual([]);
      expect(after.texts.filter((t) => /\bfailed\b/i.test(t))).toEqual([]);
    } finally {
      await w.closeFirst();
    }
    // The next Start: the review the Quit stopped, with no specialist call; still one pull
    // request.
    rmSync(join(w.gate, "hold"));
    await nextStartFinishes(w);
  }, 120_000);

  // w8j-carried-rest, wave 8 (W8j-quit-interrupted, never cut): Quit waited for the push, then
  // the process ended as `fr daemon` ends it (cli/main.ts `shutdown`: the runtime closes at once,
  // then the process exits). The session Quit stopped must have written its end first, so the
  // restart reads it as stopped by Quit ("Stopped: Forerunner was closed", design §4.9) on the
  // Sessions row, in the Last result and in the Inbox, never as interrupted. Before, `/shutdown`
  // asked the process to end 100 ms after the push was through while the session still wrote
  // its end; the store closed under it, the row stayed running and the restart's recovery ended
  // it "Interrupted: Forerunner closed while this session ran." with the Update "Your last
  // session was interrupted when Forerunner closed."
  it("w8j-carried-rest: Quit that waited for a push ends its session as stopped by Quit before the process ends; the restart says the person quit, never 'Interrupted'", async () => {
    const w = await heldPush("quitclean");
    const end: { closed?: Promise<void> } = {};
    try {
      await w.startHeld();
      // The session's own end takes a while to write, as on the bench (a store with more in
      // it, the end's reads and writes): its end status is written 1.5 s after it is asked.
      const sessions = w.first.rt.store.session;
      const setStatus = sessions.setStatus.bind(sessions);
      sessions.setStatus = (async (...args: Parameters<typeof setStatus>) => {
        if (args[0] === w.ids.sessionId && args[2] !== "running")
          await new Promise((r) => setTimeout(r, 1_500));
        return setStatus(...args);
      }) as typeof sessions.setStatus;
      const { app, token } = createDaemonApp(w.first.rt, {
        // As `fr daemon` ends the process once Quit asks it to: the runtime closes at once.
        onShutdown: () => {
          end.closed ??= w.first.rt.close();
        },
      });
      const quit = await app.request("/shutdown", {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(quit.status).toBe(202);
      expect(await quit.json()).toMatchObject({ stopping: true, finishing: "push" });
      // GitHub takes the push; Quit then ends the process.
      writeFileSync(join(w.gate, "release"), "");
      await eventually(
        async () => end.closed !== undefined,
        "Quit to end the process once the push is through",
        async () => (await w.first.rt.store.session.get(w.ids.sessionId))?.status ?? "no row",
        30_000,
      );
      await end.closed;
    } finally {
      if (end.closed) {
        writeFileSync(join(w.gate, "cut"), "");
        await end.closed;
      } else await w.closeFirst();
    }

    // Forerunner opens again on the same home.
    rmSync(join(w.gate, "hold"));
    const second = await composeWithRolePlayer({}, w.over);
    try {
      const summary = await second.client.projectSummary(w.ids.projectId);
      const last = summary.lastSession?.summary ?? "";
      expect(last).toContain("Stopped: Forerunner was closed.");
      expect(last).not.toMatch(/Interrupted/);
      const row = (await second.client.projectSessions(w.ids.projectId)).rows.find(
        (r) => r.id === w.ids.sessionId,
      );
      expect(row?.endedWords).toBe("Stopped: Forerunner was closed");
      const me = await second.client.me();
      const box = await second.client.inbox(me.id);
      // No Update says it was interrupted (your own Quit leaves no Inbox line, as your own Stop).
      const bodies = box.messages.map((m) => m.body);
      expect(bodies.filter((b) => /interrupted/i.test(b))).toEqual([]);
      const lines = (await second.client.sessionEvents(w.ids.sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      expect(lines.filter((t) => /Interrupted/.test(t))).toEqual([]);
      // The push went through before the process ended: its pull request is there, once.
      const prs = await w.taskPullRequests();
      expect(prs).toHaveLength(1);
      expect((await second.client.task(w.ids.taskId)).task.prUrl).toBe(prs[0]?.htmlUrl);
    } finally {
      await settleSessions(second.rt);
      await second.rt.close();
    }
  }, 120_000);
});

// fixup-w8j-quit-wait (the review's blocking finding on W8i-cm-quitwait, area 3 review NB5): the
// approvals sync is the sync this item was opened for. An answer in the Inbox runs it, and its
// Take this work out pushes a branch to GitHub and opens a pull request there. Before, Quit
// (`POST /shutdown`) neither waited for it nor said so: the answer read `finishing: null`, the
// process was asked to end 100 ms later while the sync still ran, `/health` stopped answering,
// and the take-out was cut after the daemon's 8 s stop with no word.
describe("w8j-quit-wait, wave 8 (fixup): Quit waits for the approvals sync under way and says so while it syncs with GitHub (W8i-cm-quitwait)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it("Take this work out answered in the Inbox, then Quit: the daemon waits for that answer's sync; while its take-out pushes, /health says it finishes a sync with GitHub in the closing window's words; the process is asked to end only once the take-out is through, and its one pull request is open", async () => {
    const work = mkdtempSync(join(tmpdir(), "fr-ui-real-w8j-sync-"));
    homes.push(work);
    const clock = new SystemClock();
    const host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: "alice@example.test" });
    const name = "w8jsync";
    await host.createRepo({
      owner: "alice",
      name,
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": `# ${name}\n` },
    });
    const REPO = { owner: "alice", name };
    const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    const github = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const homeEnv = { FORERUNNER_HOME: home };
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const vault = new MemoryVault();
    await vault.set(SECRET_NAMES.github, token);
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        env: homeEnv,
        dirs: appDirs({ env: homeEnv }),
        stateUrl,
        gitHost: new GitHubHost({ token, baseUrl: host.baseUrl, clock }),
        vault,
        tryIt: false,
        githostWatch: { enabled: true, pollMs: 86_400_000 },
        config: {
          version: 1,
          profile: "default",
          timezone: "UTC",
          githubApiBase: host.baseUrl,
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl,
        },
      },
    );
    // GitHub holds the push of a take-out branch while `gate/hold` is there; it says so
    // (`gate/held`) and waits until the case lets it through (`gate/release`) or cuts it
    // (`gate/cut`). The tasks' own pushes go through.
    const gate = join(work, "gate");
    mkdirSync(gate);
    const g = gate.replace(/\\/g, "/");
    const bare = host.repo(`alice/${name}`)?.dir ?? "";
    writeFileSync(
      join(bare, "hooks", "pre-receive"),
      [
        "#!/bin/sh",
        "grep -q ' refs/heads/.*-take-out$' || exit 0",
        `[ -e '${g}/hold' ] || exit 0`,
        `: > '${g}/held'`,
        `while [ ! -e '${g}/release' ] && [ ! -e '${g}/cut' ]; do sleep 0.1; done`,
        `[ -e '${g}/cut' ] && exit 1`,
        "exit 0",
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    // The answer's sync is held before it does anything (as a slow store would hold it), so the
    // Quit comes while it runs and before it reaches GitHub.
    let syncHeld = false;
    let letSyncGo: () => void = () => undefined;
    const syncGate = new Promise<void>((resolve) => {
      letSyncGo = resolve;
    });
    let ended: { afterRelease: boolean } | null = null;
    try {
      const me = await client.me();
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Kite club",
          goal: "The club's pages",
          repos: [`alice/${name}`],
        }),
      );
      const a = await client.createTask(project.id, {
        title: "Write kite/club.txt with one line",
        outcome: "kite/club.txt holds one line",
        riskTier: 1,
        specialist: "coder",
      });
      const b = await client.createTask(project.id, {
        title: "Write kite/club-day.txt after the club file",
        outcome: "kite/club-day.txt names the club day",
        riskTier: 1,
        specialist: "coder",
        dependsOn: [a.id],
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      await eventually(
        async () => (await client.session(started.session?.id ?? "")).status !== "running",
        "the session to end (at least 60 s)",
        async () =>
          (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", "),
        60_000,
      );
      await settleSessions(rt);
      const prOf = (url: string | null | undefined) => Number(/\/pull\/(\d+)/.exec(url ?? "")?.[1]);
      const [prA, prB] = [
        prOf((await rt.store.task.mustGet(a.id)).pr_url),
        prOf((await rt.store.task.mustGet(b.id)).pr_url),
      ];
      // A is closed on GitHub and B, which holds A's change, is merged there; one poll files
      // A's card with Take this work out.
      await github.updatePullRequest(REPO, prA, { state: "closed" });
      expect((await github.mergePullRequest(REPO, prB)).merged).toBe(true);
      await host.settle();
      await rt.githostWatcher?.pollOnce();
      await host.settle();
      const [card] = (await client.inbox(me.id)).requests.filter(
        (r) => r.taskId === a.id && r.status === "open",
      );
      expect(card?.choices?.map((x) => x.label)).toEqual(["Take this work out", "Keep it"]);

      writeFileSync(join(gate, "hold"), "");
      const real = rt.schemaSync.assertCanSync.bind(rt.schemaSync);
      vi.spyOn(rt.schemaSync, "assertCanSync").mockImplementation(async (what) => {
        if (what === "approvals.sync" && !syncHeld) {
          syncHeld = true;
          await syncGate;
        }
        return real(what);
      });
      // The person presses Take this work out in the Inbox; the answer's sync runs.
      const answering = client.answerRequest(card?.id ?? "", {
        version: card?.version ?? 0,
        answer: "Take this work out",
      });
      await eventually(
        async () => syncHeld,
        "the answer's sync to begin",
        async () => "not begun",
        30_000,
      );

      // Quit, as the desktop shell asks it.
      const { app, token: bearer } = createDaemonApp(rt, {
        onShutdown: () => {
          ended ??= { afterRelease: existsSync(join(gate, "release")) };
        },
      });
      const health = async () => (await (await app.request("/health")).json()) as HealthView;
      const quit = await app.request("/shutdown", {
        method: "POST",
        headers: { authorization: `Bearer ${bearer}` },
      });
      expect(quit.status).toBe(202);
      // Nothing is said while the sync has not reached GitHub (it does nothing there yet) ...
      expect(await quit.json()).toMatchObject({ stopping: true, finishing: null });
      expect((await health()).closing).toEqual({ finishing: null, line: null, quitNow: null });
      // ... but the process is not asked to end while it runs (before: 100 ms after the answer).
      await new Promise((r) => setTimeout(r, SHUTDOWN_DELAY_MS * 5));
      expect(ended).toBeNull();

      // The sync goes on and reaches GitHub: the take-out's push is held there.
      letSyncGo();
      await eventually(
        async () => existsSync(join(gate, "held")),
        "the take-out's push to reach GitHub (at least 30 s)",
        async () => JSON.stringify((await health()).closing ?? null),
        30_000,
      );
      // What the desktop shell's closing window says while it waits.
      expect((await health()).closing).toEqual({
        finishing: "sync",
        line: "Finishing a sync with GitHub; Forerunner quits when it is done.",
        quitNow: "Quitting now stops the sync; Forerunner syncs again when it starts.",
      });
      expect(ended).toBeNull();
      expect(
        (await github.listPullRequests(REPO, { state: "all" })).filter((p) =>
          p.title.startsWith("Take out:"),
        ),
      ).toEqual([]);

      // GitHub takes the push: the take-out opens its pull request, then the process is asked
      // to end.
      writeFileSync(join(gate, "release"), "");
      await eventually(
        async () => ended !== null,
        "Quit to ask the process to end once the take-out is through (at least 30 s)",
        async () => JSON.stringify((await health()).closing ?? null),
        30_000,
      );
      expect(ended).toEqual({ afterRelease: true });
      expect((await health()).closing).toEqual({ finishing: null, line: null, quitNow: null });
      const outs = (await github.listPullRequests(REPO, { state: "open" })).filter((p) =>
        p.title.startsWith("Take out:"),
      );
      expect(outs.map((p) => p.title)).toEqual(["Take out: Write kite/club.txt with one line"]);
      const n = outs[0]?.number ?? 0;
      // The answer the Inbox gets back says what came of it.
      expect((await answering).outcome).toBe(
        `Opened #${n} to take "Write kite/club.txt with one line" out: merge it to remove the work and check "Write kite/club-day.txt after the club file", which built on it, or close it to keep the work.`,
      );
    } finally {
      letSyncGo();
      writeFileSync(join(gate, "cut"), "");
      vi.restoreAllMocks();
      await settleSessions(rt);
      await rt.close();
      await host.stop();
    }
  }, 240_000);
});

// w8j-carried-rest, wave 8 (W8j-rvquit-heldwrites, never cut): a Merge pressed in the app runs in
// the background. Before, Quit neither waited for it nor said so: `/shutdown` answered
// `finishing: null` and asked the process to end at once, and the daemon's close held the merge
// at most 8 s and then cut it with no word. Now Quit waits for the merge GitHub is making, and
// the closing window says what quitting at once leaves: a task's pull request (its approval is on
// its merge record) is finished by the next start; a docs pull request merged as it is (nothing
// records it) is merged by pressing Merge again.
describe("w8j-carried-rest, wave 8: Quit waits for a Merge pressed in the app and says so (W8j-rvquit-heldwrites)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));
  const identity = { name: "Alice (Forerunner)", email: "alice@example.test" };

  /** alice/<name> on the fake GitHub and a daemon on a store the next start opens again. */
  async function world(name: string) {
    const work = mkdtempSync(join(tmpdir(), "fr-ui-real-w8j-merge-"));
    homes.push(work);
    const clock = new SystemClock();
    const host = await FakeGitHost.start({ rootDir: join(work, "host"), clock });
    host.createUser({ login: "alice", name: "Alice", email: identity.email });
    await host.createRepo({
      owner: "alice",
      name,
      private: true,
      defaultBranch: "main",
      initialFiles: { "README.md": `# ${name}\n` },
    });
    const token = host.createToken({ owner: "alice", kind: "classic", scopes: ["repo"] }).token;
    const gitHost = new GitHubHost({ token, baseUrl: host.baseUrl, clock });
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const homeEnv = { FORERUNNER_HOME: home };
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const start = async (over: { mergeSettleMs?: readonly number[] } = {}) => {
      const vault = new MemoryVault();
      await vault.set(SECRET_NAMES.github, token);
      return composeWithRolePlayer(
        {},
        {
          env: homeEnv,
          dirs: appDirs({ env: homeEnv }),
          stateUrl,
          gitHost,
          vault,
          tryIt: false,
          config: {
            version: 1,
            profile: "default",
            timezone: "UTC",
            githubApiBase: host.baseUrl,
            anthropicApiBase: "http://an.test",
            repos: [],
            credentials: { github: true, anthropic: false, anthropicSubscription: false },
            stateUrl,
          },
          // As in real-daemon-merge.test.ts: the cases drive the retry, never the minute's clock.
          githostWatch: { enabled: true, pollMs: 86_400_000 },
          ...over,
        },
      );
    };
    return {
      work,
      host,
      token,
      gitHost,
      start,
      full: `alice/${name}`,
      repo: { owner: "alice", name },
    };
  }

  /** GitHub holds the merge call until the case lets it through. */
  function holdMerges(gitHost: GitHubHost) {
    let released = false;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = () => {
        released = true;
        resolve();
      };
    });
    let entered = false;
    const real = gitHost.mergePullRequest.bind(gitHost);
    const spy = vi.spyOn(gitHost, "mergePullRequest").mockImplementation(async (...args) => {
      entered = true;
      await gate;
      return real(...args);
    });
    return {
      entered: () => entered,
      released: () => released,
      release,
      restore: () => {
        release();
        spy.mockRestore();
      },
    };
  }

  /** Quit, as the desktop shell asks it: its answer, `/health`, and when it asks the process to end. */
  async function quit(rt: RuntimeApp, held: { released: () => boolean }) {
    const ended: { afterRelease: boolean }[] = [];
    const { app, token: bearer } = createDaemonApp(rt, {
      onShutdown: () => {
        if (!ended.length) ended.push({ afterRelease: held.released() });
      },
    });
    const res = await app.request("/shutdown", {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}` },
    });
    expect(res.status).toBe(202);
    const health = async () => (await (await app.request("/health")).json()) as HealthView;
    return { answer: (await res.json()) as { finishing: unknown }, health, ended };
  }

  it("Merge on a task's pull request, then Quit: /shutdown and /health say it finishes a merge (the next start finishes a cut one); the process is asked to end only once GitHub merged it, and the app's own record says merged before it ends and after the restart", async () => {
    const w = await world("quitmerge");
    let { rt, client } = await w.start();
    const held = holdMerges(w.gitHost);
    try {
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Quit merge",
          goal: "A page",
          repos: [w.full],
        }),
      );
      const task = await rt.store.task.insert({
        project_id: project.id,
        title: "Add the page",
        outcome: "The page is there",
        acceptance_criteria: ["works"],
        risk_tier: 1,
        status: "done",
        priority: 1,
        depends_on: [],
        budget_usd_micro: 1_000_000,
        est_cost_usd_micro: 0,
        actual_cost_usd_micro: 0,
        attempt: 0,
        reason: "critic accepted",
        author_agent: rt.agent.id,
      });
      const dir = join(w.work, `wt-${task.id}`);
      const git = new GitOps({ cwd: dir, identity, auth: { token: w.token } });
      await git.clone(w.host.cloneUrl(w.full));
      await git.createBranch("fr/page", "origin/main");
      writeFileSync(join(dir, "page.ts"), 'export const page = "page";\n');
      await git.commitAll("Add page.ts");
      await git.push("fr/page");
      const pr = await w.gitHost.createPullRequest(w.repo, {
        title: "Add the page",
        body: "",
        head: "fr/page",
        base: "main",
      });
      await rt.store.task.patch(task.id, { pr_url: pr.htmlUrl, branch: "fr/page" });
      await rt.store.mergeRecord.pin({
        task_id: task.id,
        project_id: project.id,
        agent_id: rt.agent.id,
        pr_number: pr.number,
        pr_url: pr.htmlUrl,
        reviewed_head_sha: pr.head.sha,
        author_agent: rt.agent.id,
      });
      expect(await client.mergePullRequest(project.id, pr.number)).toMatchObject({
        state: "queued",
      });
      await eventually(
        async () => held.entered(),
        "the merge to reach GitHub",
        async () => JSON.stringify(await rt.store.mergeRecord.forTask(task.id)),
        30_000,
      );
      const q = await quit(rt, held);
      expect(q.answer).toMatchObject({ stopping: true, finishing: "merge" });
      expect((await q.health()).closing).toEqual({
        finishing: "merge",
        line: "Finishing a merge on GitHub; Forerunner quits when it is done.",
        quitNow: "Quitting now stops the merge; Forerunner finishes it when it starts.",
      });
      await new Promise((r) => setTimeout(r, SHUTDOWN_DELAY_MS * 5));
      expect(q.ended).toEqual([]);
      held.release();
      await eventually(
        async () => q.ended.length > 0,
        "Quit to ask the process to end once the merge is through",
        async () => JSON.stringify((await q.health()).closing),
        30_000,
      );
      expect(q.ended).toEqual([{ afterRelease: true }]);
      expect((await w.gitHost.getPullRequest(w.repo, pr.number)).merged).toBe(true);
      expect((await q.health()).closing).toEqual({ finishing: null, line: null, quitNow: null });
      // sk-carried-nc (W8j-rvcr-mergequit, never cut): the app's own record says what GitHub
      // answered before the process ends: merged, and the task's reason says so. Before, Quit's
      // stop revoked the merge's token while GitHub merged, the merge's audit step threw
      // "capability token revoked", and the record read "#N merges once GitHub's checks pass." with
      // the task's reason "PR left open for you" until the next start's first watcher poll.
      expect((await rt.store.mergeRecord.forTask(task.id))?.state).toBe("merged");
      expect((await client.task(task.id)).task.reason).toContain(`merged ${pr.htmlUrl} as `);
      await rt.close();
      ({ rt, client } = await w.start());
      // No retry by hand after the restart: what the person reads is the merge.
      expect((await client.task(task.id)).task.reason).toContain(`merged ${pr.htmlUrl} as `);
      expect(
        (await client.projectPullRequests(project.id)).waiting.map((r) => r.number),
      ).not.toContain(pr.number);
      expect((await rt.store.mergeRecord.forTask(task.id))?.state).toBe("merged");
    } finally {
      held.restore();
      await rt.close();
      await w.host.stop();
    }
  }, 120_000);

  // F19 fixup (review of the fix): a Merge now waits a few seconds while GitHub refuses it with
  // "Base branch was modified" (main moved a moment before). Quit and Stop all end that wait at
  // once: before, no stop reached the wait, so Quit waited it out and the merge asked GitHub
  // again after the stop (after Stop all too, and merged).
  /** A long wait on GitHub, so a stop that waits it out shows. */
  const longWaits = { mergeSettleMs: [20_000, 20_000] };
  /**
   * A done task's pull request whose Merge was pressed right after another change reached main:
   * GitHub refused the first merge call with 405 "Base branch was modified. Review and try the
   * merge again." (and keeps refusing until the case sets `baseModifiedRefusals` back to 0), so
   * the merge now waits on GitHub.
   */
  async function pressedWhileGitHubUpdates(
    w: Awaited<ReturnType<typeof world>>,
    rt: RuntimeApp,
    client: DaemonClient,
  ) {
    const project = await youPressMerge(
      rt,
      await client.createProject({
        name: "Merge while GitHub updates",
        goal: "A page",
        repos: [w.full],
      }),
    );
    const task = await rt.store.task.insert({
      project_id: project.id,
      title: "Add the page",
      outcome: "The page is there",
      acceptance_criteria: ["works"],
      risk_tier: 1,
      status: "done",
      priority: 1,
      depends_on: [],
      budget_usd_micro: 1_000_000,
      est_cost_usd_micro: 0,
      actual_cost_usd_micro: 0,
      attempt: 0,
      reason: "critic accepted",
      author_agent: rt.agent.id,
    });
    const dir = join(w.work, `wt-${task.id}`);
    const git = new GitOps({ cwd: dir, identity, auth: { token: w.token } });
    await git.clone(w.host.cloneUrl(w.full));
    await git.createBranch("fr/page", "origin/main");
    writeFileSync(join(dir, "page.ts"), 'export const page = "page";\n');
    await git.commitAll("Add page.ts");
    await git.push("fr/page");
    const pr = await w.gitHost.createPullRequest(w.repo, {
      title: "Add the page",
      body: "",
      head: "fr/page",
      base: "main",
    });
    await rt.store.task.patch(task.id, { pr_url: pr.htmlUrl, branch: "fr/page" });
    await rt.store.mergeRecord.pin({
      task_id: task.id,
      project_id: project.id,
      agent_id: rt.agent.id,
      pr_number: pr.number,
      pr_url: pr.htmlUrl,
      reviewed_head_sha: pr.head.sha,
      author_agent: rt.agent.id,
    });
    w.host.ops.baseModifiedRefusals = 1_000;
    await w.host.seedCommit(w.full, { "docs/other.md": "other\n" }, "Other change", "main");
    /** GitHub's answers to the merge calls of the pull request (its REST log). */
    const puts = () =>
      w.host
        .requests()
        .filter((r) => r.method === "PUT" && r.path === `/repos/${w.full}/pulls/${pr.number}/merge`)
        .map((r) => r.status);
    expect(await client.mergePullRequest(project.id, pr.number)).toMatchObject({
      state: "queued",
    });
    await eventually(
      async () => puts().length > 0,
      "GitHub to refuse the first merge call",
      async () => JSON.stringify(await rt.store.mergeRecord.forTask(task.id)),
      30_000,
    );
    expect(puts()).toEqual([405]);
    return { project, task, pr, puts };
  }

  it("F19 fixup: Merge while GitHub answers 'Base branch was modified', then Quit during the wait: the wait ends at once and no merge call follows, the process is asked to end in a moment rather than after the wait, nothing says 'changed after the review', and the next start finishes the merge", async () => {
    const w = await world("quitwait");
    let { rt, client } = await w.start(longWaits);
    try {
      const { project, task, pr, puts } = await pressedWhileGitHubUpdates(w, rt, client);
      const quitAt = Date.now();
      const q = await quit(rt, { released: () => true });
      expect(q.answer).toMatchObject({ stopping: true, finishing: "merge" });
      await eventually(
        async () => q.ended.length > 0,
        "Quit to ask the process to end",
        async () => JSON.stringify((await q.health()).closing),
        30_000,
      );
      // Before: Quit waited out the 20 s wait, and the merge asked GitHub again after it.
      expect(Date.now() - quitAt).toBeLessThan(5_000);
      w.host.ops.baseModifiedRefusals = 0;
      expect(puts()).toEqual([405]);
      expect((await w.gitHost.getPullRequest(w.repo, pr.number)).merged).toBe(false);
      // As the closing window says of a merge Quit stops: Forerunner finishes it when it starts.
      const waiting = await rt.store.mergeRecord.forTask(task.id);
      expect(waiting).toMatchObject({
        state: "waiting_checks",
        sentence: `#${pr.number} merges once GitHub's checks pass.`,
      });
      expect(JSON.stringify(waiting)).not.toMatch(/changed after the review|host_updating/);
      await rt.close();
      ({ rt, client } = await w.start(longWaits));
      // The next start finishes it: the retry pass merges it.
      await rt.merge.retryWaiting();
      await w.host.settle();
      expect(puts()).toEqual([405, 200]);
      expect((await w.gitHost.getPullRequest(w.repo, pr.number)).merged).toBe(true);
      expect(await rt.store.mergeRecord.forTask(task.id)).toMatchObject({
        state: "merged",
        sentence: "",
      });
      expect(
        (await client.projectPullRequests(project.id)).waiting.map((r) => r.number),
      ).not.toContain(pr.number);
    } finally {
      w.host.ops.baseModifiedRefusals = 0;
      await rt.close();
      await w.host.stop();
    }
  }, 120_000);

  it("F19 fixup: Merge while GitHub answers 'Base branch was modified', then Stop all during the wait: no merge call follows, the Overview row and the Tasks row say Stop all stopped it and that it merges once sessions are allowed again, also after a restart, nothing is tried while Stop all holds, and Allow sessions again merges it", async () => {
    const w = await world("stopwait");
    let { rt, client } = await w.start(longWaits);
    try {
      const me = await client.me();
      const { project, task, pr, puts } = await pressedWhileGitHubUpdates(w, rt, client);
      const stoppedAt = Date.now();
      expect((await client.kill({ scope: "all" })).killActive).toBe(true);
      await eventually(
        async () => (await rt.store.mergeRecord.forTask(task.id))?.state === "waiting_checks",
        "the merge to stop",
        async () => JSON.stringify(await rt.store.mergeRecord.forTask(task.id)),
        30_000,
      );
      // Before: the merge waited out the 20 s and asked GitHub again after Stop all, which
      // merged it once GitHub was done.
      expect(Date.now() - stoppedAt).toBeLessThan(5_000);
      w.host.ops.baseModifiedRefusals = 0;
      await rt.pullRequests.idle();
      expect(puts()).toEqual([405]);
      expect((await w.gitHost.getPullRequest(w.repo, pr.number)).merged).toBe(false);
      const sentence = `Stop all stopped the merge of #${pr.number}: it merges once you allow sessions again.`;
      const seen = async () => {
        const row = (await client.projectPullRequests(project.id)).waiting.find(
          (r) => r.number === pr.number,
        );
        const shown = (await client.tasks(project.id)).find((t) => t.id === task.id);
        const cards = (await client.inbox(me.id)).requests.filter(
          (r) => r.taskId === task.id && r.status === "open",
        );
        expect(JSON.stringify({ row, shown, cards })).not.toMatch(/changed after the review/);
        expect(row?.merge).toMatchObject({ state: "waiting_checks", canMerge: false, sentence });
        expect(shown?.display).toMatchObject({
          label: "Accepted · merges once you allow sessions again",
          detail: sentence,
        });
        expect(cards).toEqual([]);
      };
      await seen();
      // Stop all holds after a restart too (its kill file, applied a moment after the start, as
      // the stopped bar reads it), and so do these words.
      await rt.close();
      ({ rt, client } = await w.start(longWaits));
      await eventually(
        async () => (await client.killState()).killActive,
        "Stop all to hold again after the restart",
        async () => JSON.stringify(await client.killState()),
        30_000,
      );
      await seen();
      expect(await rt.merge.retryWaiting()).toEqual([]);
      expect(puts()).toEqual([405]);
      // Allow sessions again: the retry pass merges it.
      expect((await client.resume()).killActive).toBe(false);
      await rt.merge.retryWaiting();
      await w.host.settle();
      expect(puts()).toEqual([405, 200]);
      expect((await w.gitHost.getPullRequest(w.repo, pr.number)).merged).toBe(true);
      expect((await client.tasks(project.id)).find((t) => t.id === task.id)?.display?.label).toBe(
        "Merged",
      );
    } finally {
      w.host.ops.baseModifiedRefusals = 0;
      await rt.close();
      await w.host.stop();
    }
  }, 120_000);

  /**
   * U-112 (W8j-mgsk-mergehang): Merge pressed while GitHub is slow to list the project's pull
   * requests (the press reads them before anything else), then Quit before GitHub answers. Before,
   * nothing counted the press until its merge call: `/shutdown` and `/health` said nothing was
   * finishing, the process ended at once, and the press was lost with no word; after the restart
   * the pull request still waited. Now Quit waits for the press from the moment it is pressed and
   * says so in the closing window's words (quitting now means pressing Merge again: nothing of
   * the press is kept yet); once GitHub answers, the press keeps the person's approval on the
   * merge record before the process ends, and the next start merges it.
   */
  it("U-112: Merge while GitHub holds the pull-request listing, then Quit: the closing window says it finishes a merge and that quitting now means pressing Merge again; the process is asked to end only once the press is through, and the next start merges it", async () => {
    const w = await world("quitlist");
    let { rt, client } = await w.start();
    // GitHub holds every listing of the pull requests from the press on.
    let release: () => void = () => undefined;
    let released = false;
    const listing = new Promise<void>((resolve) => {
      release = () => {
        released = true;
        resolve();
      };
    });
    let listed = 0;
    let listingHeld = false;
    try {
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Quit listing",
          goal: "A page",
          repos: [w.full],
        }),
      );
      const task = await rt.store.task.insert({
        project_id: project.id,
        title: "Add the page",
        outcome: "The page is there",
        acceptance_criteria: ["works"],
        risk_tier: 1,
        status: "done",
        priority: 1,
        depends_on: [],
        budget_usd_micro: 1_000_000,
        est_cost_usd_micro: 0,
        actual_cost_usd_micro: 0,
        attempt: 0,
        reason: "critic accepted",
        author_agent: rt.agent.id,
      });
      const dir = join(w.work, `wt-${task.id}`);
      const git = new GitOps({ cwd: dir, identity, auth: { token: w.token } });
      await git.clone(w.host.cloneUrl(w.full));
      await git.createBranch("fr/page", "origin/main");
      writeFileSync(join(dir, "page.ts"), 'export const page = "page";\n');
      await git.commitAll("Add page.ts");
      await git.push("fr/page");
      const pr = await w.gitHost.createPullRequest(w.repo, {
        title: "Add the page",
        body: "",
        head: "fr/page",
        base: "main",
      });
      await rt.store.task.patch(task.id, { pr_url: pr.htmlUrl, branch: "fr/page" });
      await rt.store.mergeRecord.pin({
        task_id: task.id,
        project_id: project.id,
        agent_id: rt.agent.id,
        pr_number: pr.number,
        pr_url: pr.htmlUrl,
        reviewed_head_sha: pr.head.sha,
        author_agent: rt.agent.id,
      });
      // The Overview's Merge on it, as the person sees it before pressing.
      expect(
        (await client.projectPullRequests(project.id)).waiting.find((r) => r.number === pr.number)
          ?.merge,
      ).toMatchObject({ canMerge: true });
      const realList = w.gitHost.listPullRequests.bind(w.gitHost);
      const spy = vi.spyOn(w.gitHost, "listPullRequests").mockImplementation(async (...args) => {
        listed += 1;
        listingHeld = true;
        await listing;
        return realList(...args);
      });
      try {
        const pressed = client.mergePullRequest(project.id, pr.number);
        await eventually(
          async () => listingHeld,
          "the press to ask GitHub for the pull requests",
          async () => `listed ${listed}`,
          30_000,
        );
        const q = await quit(rt, { released: () => released });
        expect(q.answer).toMatchObject({ stopping: true, finishing: "merge_again" });
        expect((await q.health()).closing).toEqual({
          finishing: "merge_again",
          line: "Finishing a merge on GitHub; Forerunner quits when it is done.",
          quitNow: "Quitting now stops the merge: press Merge again once Forerunner has started.",
        });
        await new Promise((r) => setTimeout(r, SHUTDOWN_DELAY_MS * 5));
        expect(q.ended).toEqual([]);
        // GitHub answers: the press is answered, and Quit ends only once it is through.
        release();
        expect(await pressed).toMatchObject({ state: "queued" });
        await eventually(
          async () => q.ended.length > 0,
          "Quit to ask the process to end once the press is through",
          async () => JSON.stringify((await q.health()).closing),
          30_000,
        );
        expect(q.ended).toEqual([{ afterRelease: true }]);
        // The person's approval is on the merge record before the process ends.
        expect((await rt.store.mergeRecord.forTask(task.id))?.approved_by).toBeTruthy();
      } finally {
        release();
        spy.mockRestore();
      }
      await rt.close();
      ({ rt, client } = await w.start());
      // The next start merges it: the press was not lost.
      await rt.merge.retryWaiting();
      await w.host.settle();
      expect((await w.gitHost.getPullRequest(w.repo, pr.number)).merged).toBe(true);
      expect((await rt.store.mergeRecord.forTask(task.id))?.state).toBe("merged");
      expect(
        (await client.projectPullRequests(project.id)).waiting.map((r) => r.number),
      ).not.toContain(pr.number);
    } finally {
      release();
      await rt.close();
      await w.host.stop();
    }
  }, 120_000);

  /**
   * U-112 fixup (W8j-mgsk-mergehang, a hang that ends in GitHub giving up): Merge pressed while
   * GitHub hangs on the pull-request listing, then Quit; GitHub's client gives up (its 30 s limit,
   * "did not answer in time"), so the press is refused and no approval is written. Its answer
   * went to the main window, which Quit had hidden. Before, the closing window had said it was
   * finishing a merge, the process ended, and after the restart the row offered Merge with no
   * word: the person could take the Merge for done. Now the row says the Merge pressed before
   * Forerunner quit did not go through, until Merge is pressed again or the pull request merges.
   */
  it("U-112: Merge while GitHub hangs on the pull-request listing, then Quit, and GitHub gives up: after the restart the row says the Merge did not go through, until Merge is pressed again", async () => {
    const w = await world("quitlost");
    let { rt, client } = await w.start();
    let fail: () => void = () => undefined;
    let failed = false;
    const listing = new Promise<void>((resolve) => {
      fail = () => {
        failed = true;
        resolve();
      };
    });
    let listingHeld = false;
    const lostLine =
      "The Merge you pressed before quitting did not go through: GitHub did not answer. Press Merge again.";
    try {
      const project = await youPressMerge(
        rt,
        await client.createProject({
          name: "Quit lost",
          goal: "A page",
          repos: [w.full],
        }),
      );
      const task = await rt.store.task.insert({
        project_id: project.id,
        title: "Add the page",
        outcome: "The page is there",
        acceptance_criteria: ["works"],
        risk_tier: 1,
        status: "done",
        priority: 1,
        depends_on: [],
        budget_usd_micro: 1_000_000,
        est_cost_usd_micro: 0,
        actual_cost_usd_micro: 0,
        attempt: 0,
        reason: "critic accepted",
        author_agent: rt.agent.id,
      });
      const dir = join(w.work, `wt-${task.id}`);
      const git = new GitOps({ cwd: dir, identity, auth: { token: w.token } });
      await git.clone(w.host.cloneUrl(w.full));
      await git.createBranch("fr/page", "origin/main");
      writeFileSync(join(dir, "page.ts"), 'export const page = "page";\n');
      await git.commitAll("Add page.ts");
      await git.push("fr/page");
      const pr = await w.gitHost.createPullRequest(w.repo, {
        title: "Add the page",
        body: "",
        head: "fr/page",
        base: "main",
      });
      await rt.store.task.patch(task.id, { pr_url: pr.htmlUrl, branch: "fr/page" });
      await rt.store.mergeRecord.pin({
        task_id: task.id,
        project_id: project.id,
        agent_id: rt.agent.id,
        pr_number: pr.number,
        pr_url: pr.htmlUrl,
        reviewed_head_sha: pr.head.sha,
        author_agent: rt.agent.id,
      });
      const rowOf = async () =>
        (await client.projectPullRequests(project.id)).waiting.find((r) => r.number === pr.number)
          ?.merge;
      expect(await rowOf()).toMatchObject({ canMerge: true, sentence: null });
      // GitHub hangs on the listing from the press on, then its client gives up, as it does
      // after GITHUB_REQUEST_TIMEOUT_MS.
      const spy = vi.spyOn(w.gitHost, "listPullRequests").mockImplementation(async () => {
        listingHeld = true;
        await listing;
        throw new ForerunnerError(
          "provider_error",
          `GitHub API at ${w.host.baseUrl} did not answer in time`,
          { retryable: true, details: { reason: "github_did_not_answer" } },
        );
      });
      try {
        const pressed = client.mergePullRequest(project.id, pr.number);
        await eventually(
          async () => listingHeld,
          "the press to ask GitHub for the pull requests",
          async () => `held ${listingHeld}`,
          30_000,
        );
        const lostFile = join(rt.dirs.data, "projects", project.id, MERGE_PRESS_LOST_FILE);
        // `afterRelease` is read when Quit asks the process to end (`onShutdown`): true only if
        // GitHub had given up on the press by then and its lost press was already on disk.
        const q = await quit(rt, { released: () => failed && existsSync(lostFile) });
        expect(q.answer).toMatchObject({ stopping: true, finishing: "merge_again" });
        expect((await q.health()).closing).toMatchObject({
          quitNow: "Quitting now stops the merge: press Merge again once Forerunner has started.",
        });
        // While GitHub holds the press, the process is not asked to end.
        await new Promise((r) => setTimeout(r, SHUTDOWN_DELAY_MS * 5));
        expect(q.ended).toEqual([]);
        expect(existsSync(lostFile)).toBe(false);
        // GitHub gives up: the press is refused, in the window Quit hid.
        fail();
        expect(await pressed).toMatchObject({
          state: "refused",
          sentence: "GitHub did not answer, so the pull requests are not listed. Try again later.",
        });
        await eventually(
          async () => q.ended.length > 0,
          "Quit to ask the process to end once the press ended",
          async () => JSON.stringify((await q.health()).closing),
          30_000,
        );
        // The lost press was kept before the process was asked to end.
        expect(q.ended).toEqual([{ afterRelease: true }]);
        expect(existsSync(lostFile)).toBe(true);
        expect((await rt.store.mergeRecord.forTask(task.id))?.approved_by ?? null).toBeNull();
      } finally {
        fail();
        spy.mockRestore();
      }
      await rt.close();
      ({ rt, client } = await w.start());
      // After the restart the row offers Merge and says the Merge pressed before quitting did
      // not go through (before: a bare Merge, as if nothing had been pressed).
      expect(await rowOf()).toMatchObject({
        state: "left_to_you",
        canMerge: true,
        sentence: lostLine,
      });
      expect((await w.gitHost.getPullRequest(w.repo, pr.number)).merged).toBe(false);
      // It stays across another restart until Merge is pressed again.
      await rt.close();
      ({ rt, client } = await w.start());
      expect((await rowOf())?.sentence).toBe(lostLine);
      // Merge pressed again: the line goes, and the pull request merges.
      expect(await client.mergePullRequest(project.id, pr.number)).toMatchObject({
        state: "queued",
      });
      expect((await rowOf())?.sentence ?? null).not.toBe(lostLine);
      await rt.pullRequests.idle();
      await w.host.settle();
      expect((await w.gitHost.getPullRequest(w.repo, pr.number)).merged).toBe(true);
      expect(
        (await client.projectPullRequests(project.id)).waiting.map((r) => r.number),
      ).not.toContain(pr.number);
      // Nothing of the line is left for a later start.
      await rt.close();
      ({ rt, client } = await w.start());
      expect(
        (await client.projectPullRequests(project.id)).waiting.map((r) => r.number),
      ).not.toContain(pr.number);
    } finally {
      fail();
      await rt.close();
      await w.host.stop();
    }
  }, 120_000);

  /**
   * The join of U-112 and ci-win-skillsauth (2026-12-14): Quit while a Merge is held by a slow
   * GitHub (U-112: Quit waits for the press and keeps the press GitHub gave up on) and while a
   * read of the project's skills runs a slow git in this computer's copy of the repository
   * (ci-win-skillsauth: the close waits for that read). Both must hold together: the lost press
   * is kept before the process is asked to end, the close returns only once the read's git has
   * ended (no process with its working folder under the app's home is left), well within the
   * `fr daemon` stop's bound (`EXIT_DEADLINE_MS`), and after the restart the row says the Merge
   * did not go through. The slow git is a `git` first on `PATH` that holds a fetch in the copy
   * until the case lets it go; the probe reads `/proc/<pid>/cwd`, so the case runs on Linux.
   */
  it.skipIf(process.platform !== "linux")(
    "U-112 with ci-win-skillsauth: Quit while GitHub holds a Merge and a skills read runs a slow git in the project's copy: the lost press is kept, the close ends only after that git, within the exit bound, and the restart's row says the Merge did not go through",
    async () => {
      const w = await world("quitboth");
      await w.host.seedCommit(
        w.full,
        {
          ".claude/skills/release-notes/SKILL.md":
            "---\nname: release-notes\ndescription: Writes the release notes.\n---\nList each change.\n",
        },
        "Add a skill",
        "main",
      );
      // The slow git: a fetch run in the project's copy waits for the gate file. Until the case
      // names the copy (FR_SLOW_DIR set and not empty) it is plain git: with FR_SLOW_DIR empty,
      // "$FR_SLOW_DIR"/* would match every folder.
      const shim = join(w.work, "slow-git");
      mkdirSync(shim, { recursive: true });
      const realGit = (await run(["sh", "-c", "command -v git"])).stdout.trim();
      writeFileSync(
        join(shim, "git"),
        [
          "#!/bin/sh",
          // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell script's source, as text.
          'if [ -n "${FR_SLOW_DIR:-}" ]; then',
          '  case " $* " in *" fetch "*)',
          '    case "$(pwd -P)" in "$FR_SLOW_DIR"|"$FR_SLOW_DIR"/*)',
          '      : > "$FR_SLOW_MARK"; n=0',
          '      while [ ! -e "$FR_SLOW_GATE" ] && [ "$n" -lt 1200 ]; do sleep 0.05; n=$((n+1)); done ;;',
          "    esac ;;",
          "  esac",
          "fi",
          'exec "$FR_REAL_GIT" "$@"',
          "",
        ].join("\n"),
        { mode: 0o755 },
      );
      const mark = join(w.work, "fetch-held");
      const gate = join(w.work, "fetch-go");
      const savedPath = process.env.PATH;
      const slowEnv = ["FR_SLOW_DIR", "FR_SLOW_MARK", "FR_SLOW_GATE", "FR_REAL_GIT"] as const;
      const unslow = () => {
        process.env.PATH = savedPath;
        for (const k of slowEnv) delete process.env[k];
      };
      /** Processes whose working folder is under `dir` (Linux: /proc/<pid>/cwd). */
      const processesUnder = (dir: string): string[] => {
        const root = realpathSync(dir);
        const found: string[] = [];
        for (const pid of readdirSync("/proc")) {
          if (!/^\d+$/.test(pid)) continue;
          let cwd: string;
          try {
            cwd = readlinkSync(join("/proc", pid, "cwd"));
          } catch {
            continue;
          }
          if (cwd !== root && !isInside(root, cwd)) continue;
          let cmd = "";
          try {
            cmd = readFileSync(join("/proc", pid, "cmdline"), "utf8")
              .replace(/\0/g, " ")
              .trim();
          } catch {
            // ended meanwhile
          }
          found.push(`${pid} ${cmd} (in ${cwd})`);
        }
        return found;
      };
      process.env.FR_REAL_GIT = realGit;
      process.env.PATH = `${shim}:${savedPath ?? ""}`;
      let { rt, client } = await w.start();
      let fail: () => void = () => undefined;
      let failed = false;
      const listing = new Promise<void>((resolve) => {
        fail = () => {
          failed = true;
          resolve();
        };
      });
      let listingHeld = false;
      const lostLine =
        "The Merge you pressed before quitting did not go through: GitHub did not answer. Press Merge again.";
      const home = join(w.work, "home");
      try {
        const project = await youPressMerge(
          rt,
          await client.createProject({
            name: "Quit both",
            goal: "A page",
            repos: [w.full],
          }),
        );
        // The project's first skills read makes this computer's copy of the repository.
        expect(
          (await rt.skills.catalog.forProject(project.id))
            .filter((e) => e.projectId === project.id)
            .map((e) => e.name),
        ).toEqual(["release-notes"]);
        const copy = rt.docs.copyDir(project.id);
        expect(existsSync(join(copy, ".git"))).toBe(true);
        const task = await rt.store.task.insert({
          project_id: project.id,
          title: "Add the page",
          outcome: "The page is there",
          acceptance_criteria: ["works"],
          risk_tier: 1,
          status: "done",
          priority: 1,
          depends_on: [],
          budget_usd_micro: 1_000_000,
          est_cost_usd_micro: 0,
          actual_cost_usd_micro: 0,
          attempt: 0,
          reason: "critic accepted",
          author_agent: rt.agent.id,
        });
        const dir = join(w.work, `wt-${task.id}`);
        const git = new GitOps({ cwd: dir, identity, auth: { token: w.token } });
        await git.clone(w.host.cloneUrl(w.full));
        await git.createBranch("fr/page", "origin/main");
        writeFileSync(join(dir, "page.ts"), 'export const page = "page";\n');
        await git.commitAll("Add page.ts");
        await git.push("fr/page");
        const pr = await w.gitHost.createPullRequest(w.repo, {
          title: "Add the page",
          body: "",
          head: "fr/page",
          base: "main",
        });
        await rt.store.task.patch(task.id, { pr_url: pr.htmlUrl, branch: "fr/page" });
        await rt.store.mergeRecord.pin({
          task_id: task.id,
          project_id: project.id,
          agent_id: rt.agent.id,
          pr_number: pr.number,
          pr_url: pr.htmlUrl,
          reviewed_head_sha: pr.head.sha,
          author_agent: rt.agent.id,
        });
        const rowOf = async () =>
          (await client.projectPullRequests(project.id)).waiting.find((r) => r.number === pr.number)
            ?.merge;
        expect(await rowOf()).toMatchObject({ canMerge: true, sentence: null });
        // A skills read now runs a fetch in the copy that git holds (a slow GitHub).
        process.env.FR_SLOW_DIR = realpathSync(copy);
        process.env.FR_SLOW_MARK = mark;
        process.env.FR_SLOW_GATE = gate;
        const order: string[] = [];
        const reading = rt.skills.catalog.forProject(project.id).then((entries) => {
          order.push("read ended");
          return entries;
        });
        reading.catch(() => undefined);
        await eventually(
          async () => existsSync(mark),
          "the skills read's fetch to start in the copy",
          async () => `processes in the copy: ${processesUnder(copy).join("; ")}`,
          30_000,
        );
        // The probe sees the held git in the copy (so an empty probe after the close means it).
        expect(processesUnder(copy).length).toBeGreaterThan(0);
        // GitHub hangs on the pull-request listing from the press on, then gives up.
        const spy = vi.spyOn(w.gitHost, "listPullRequests").mockImplementation(async () => {
          listingHeld = true;
          await listing;
          throw new ForerunnerError(
            "provider_error",
            `GitHub API at ${w.host.baseUrl} did not answer in time`,
            { retryable: true, details: { reason: "github_did_not_answer" } },
          );
        });
        try {
          const pressed = client.mergePullRequest(project.id, pr.number);
          await eventually(
            async () => listingHeld,
            "the press to ask GitHub for the pull requests",
            async () => `held ${listingHeld}`,
            30_000,
          );
          const lostFile = join(rt.dirs.data, "projects", project.id, MERGE_PRESS_LOST_FILE);
          // `afterRelease` is read when Quit asks the process to end (`onShutdown`): true only if
          // GitHub had given up on the press by then and its lost press was already on disk.
          const q = await quit(rt, { released: () => failed && existsSync(lostFile) });
          expect(q.answer).toMatchObject({ stopping: true, finishing: "merge_again" });
          // While GitHub holds the press, the process is not asked to end.
          await new Promise((r) => setTimeout(r, SHUTDOWN_DELAY_MS * 5));
          expect(q.ended).toEqual([]);
          expect(existsSync(lostFile)).toBe(false);
          fail();
          expect(await pressed).toMatchObject({ state: "refused" });
          await eventually(
            async () => q.ended.length > 0,
            "Quit to ask the process to end once the press ended",
            async () => JSON.stringify((await q.health()).closing),
            30_000,
          );
          // The lost press was kept before the process was asked to end; the read still runs.
          expect(q.ended).toEqual([{ afterRelease: true }]);
          expect(existsSync(lostFile)).toBe(true);
          expect(order).toEqual([]);
        } finally {
          fail();
          spy.mockRestore();
        }
        // What `fr daemon` does once Quit asks the process to end (cli/main.ts `shutdown`).
        const started = Date.now();
        const closing = rt.close().then(() => {
          order.push("closed");
        });
        await Promise.race([closing, new Promise((resolve) => setTimeout(resolve, 1_000))]);
        expect(order, "the close ended while the skills read's git ran in the copy").toEqual([]);
        writeFileSync(gate, "");
        await closing;
        const closeMs = Date.now() - started;
        expect(order).toEqual(["read ended", "closed"]);
        expect(closeMs).toBeLessThan(EXIT_DEADLINE_MS);
        expect(
          processesUnder(home),
          "a process still has its working folder in the app's home after the close",
        ).toEqual([]);
        // The read ended with what it read: the runtime was still open for it.
        expect(
          (await reading).filter((e) => e.projectId === project.id).map((e) => e.name),
        ).toEqual(["release-notes"]);
        unslow();
        ({ rt, client } = await w.start());
        // After the restart the row offers Merge and says the Merge did not go through.
        expect(await rowOf()).toMatchObject({
          state: "left_to_you",
          canMerge: true,
          sentence: lostLine,
        });
        expect((await w.gitHost.getPullRequest(w.repo, pr.number)).merged).toBe(false);
      } finally {
        fail();
        writeFileSync(gate, "");
        unslow();
        await rt.close();
        await w.host.stop();
      }
    },
    120_000,
  );

  it("Merge on Forerunner's docs pull request, then Quit: the closing window says it finishes a merge and that quitting now means pressing Merge again; the process is asked to end only once GitHub merged it", async () => {
    const w = await world("quitdocs");
    const { rt, client } = await w.start();
    const held = holdMerges(w.gitHost);
    try {
      const project = await client.createProject({
        name: "Quit docs",
        goal: "A page",
        repos: [w.full],
      });
      const docs = (await client.projectPullRequests(project.id)).waiting.find(
        (x) => x.kind === "docs",
      );
      expect(docs?.merge).toMatchObject({ canMerge: true });
      expect(await client.mergePullRequest(project.id, docs?.number ?? 0)).toMatchObject({
        state: "queued",
      });
      await eventually(
        async () => held.entered(),
        "the docs merge to reach GitHub",
        async () => "not yet",
        30_000,
      );
      const q = await quit(rt, held);
      expect(q.answer).toMatchObject({ stopping: true, finishing: "merge_again" });
      expect((await q.health()).closing).toEqual({
        finishing: "merge_again",
        line: "Finishing a merge on GitHub; Forerunner quits when it is done.",
        quitNow: "Quitting now stops the merge: press Merge again once Forerunner has started.",
      });
      await new Promise((r) => setTimeout(r, SHUTDOWN_DELAY_MS * 5));
      expect(q.ended).toEqual([]);
      held.release();
      await eventually(
        async () => q.ended.length > 0,
        "Quit to ask the process to end once the docs merge is through",
        async () => JSON.stringify((await q.health()).closing),
        30_000,
      );
      expect(q.ended).toEqual([{ afterRelease: true }]);
      expect((await w.gitHost.getPullRequest(w.repo, docs?.number ?? 0)).merged).toBe(true);
    } finally {
      held.restore();
      await rt.close();
      await w.host.stop();
    }
  }, 120_000);
});

/**
 * sk-carried-nc (W8j-rvpw-stalerealcase, never cut: a missing test of a false sentence; with
 * W8j-rvpw-crashrunning's hard-crash case). W8j-fxcr-stalerun's run bar and Working now ("Not
 * known now" while Forerunner's background service does not answer) had a fake-daemon case only.
 * Here the window's own pieces run against the real daemon as `fr daemon --provider bench`
 * composes it, on a home on disk: the UI's client, its store, its stream (polling, as a window
 * whose live stream dropped) with the window's own connection handlers (`connectionHandlers`, as
 * `AppProvider` passes them), and the words each place says (`lib/run-known.ts`, the run bar's
 * heading, the Last result's lead). The stand-in holds the coder mid-task, so a session is in
 * flight when the service stops: once by a hard kill (no Quit: the process is gone and nothing
 * ended), once by Quit (`POST /shutdown`, then the process ends). While it does not answer, every
 * place says "Not known now" or nothing; when Forerunner starts again on the same home, each reads
 * the true state: the session ended, nothing runs.
 */
describe("sk-carried-nc: the service stops while a session runs; the window says what is known (W8j-rvpw-stalerealcase)", () => {
  const homes: string[] = [];
  const open: RuntimeApp[] = [];
  const holds: Array<() => void> = [];
  afterAll(async () => {
    // Every held coder call goes on, so each runtime can end what it runs.
    for (const release of holds) release();
    for (const rt of open) {
      await settleSessions(rt).catch(() => undefined);
      await rt.close().catch(() => undefined);
    }
    removeHomes(homes);
  });

  interface Forerunner {
    rt: RuntimeApp;
    token: string;
    request(req: Request): Promise<Response>;
    /** Lets this Forerunner's held coder calls go on. */
    release(): void;
  }

  /** Forerunner on `home`; the coder's calls wait until the case lets them go. */
  async function startForerunner(home: string): Promise<Forerunner> {
    const model = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(home, "model-calls.jsonl") }),
      ),
    );
    let release = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    holds.push(release);
    const stream = model.stream.bind(model);
    model.stream = (req) =>
      detectRole(req).role === "specialist"
        ? (async function* () {
            await gate;
            yield* stream(req);
          })()
        : stream(req);
    const rt = await composeRuntime({
      env: { FORERUNNER_HOME: home },
      dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
      config: null,
      clock: new ShiftedClock("2026-03-05T08:00:00Z"),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault(),
      provider: model,
      registryDir: REGISTRY,
      identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-ui-contract",
      sandboxDetection: NO_ENGINE,
    });
    open.push(rt);
    const { app, token } = createDaemonApp(rt, { onShutdown: () => undefined });
    return { rt, token, release, request: (req) => Promise.resolve(app.request(req)) };
  }

  const config = {
    baseUrl: "http://daemon.test",
    token: "set-per-daemon",
    source: "env" as const,
    installId: null,
    platform: null,
    shellVersion: null,
  };

  it("a hard kill, then Forerunner again; Quit, then Forerunner again: never 'runs' while it does not answer, the truth after", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-stale-run-"));
    homes.push(home);
    // The window's client, to whichever Forerunner answers now; none: the request fails as a
    // browser's does when nothing listens on the port.
    const live: { now: Forerunner | null } = { now: await startForerunner(home) };
    const client = createClient(config, async (input, init) => {
      const daemon = live.now;
      if (!daemon) throw new TypeError("fetch failed");
      const req = new Request(input, init);
      req.headers.set("authorization", `Bearer ${daemon.token}`);
      return daemon.request(req);
    });
    const project = await client.createProject({ name: "Club site", goal: "A note" });
    for (const title of ["Write the club motto", "Write the club rules"])
      await client.createTask(project.id, {
        title,
        outcome: `${title} is written`,
        acceptanceCriteria: ["it is written"],
        priority: "medium",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 0,
        specialist: "coder",
        riskTier: 0,
      });
    const agentId = (await client.agents())[0]?.id ?? "";

    // The window: its store, bootstrapped, and its stream with the window's own handlers.
    const store = createStore(config, memoryStorage());
    expect(await bootstrapStore(client, store)).toBe(true);
    const me = store.getState().me;
    if (!me) throw new Error("no /me");
    const sub = subscribeDaemonEvents(
      client,
      me.id,
      {
        onEvent: (event) => {
          if (event.event !== "run.changed") return;
          store.dispatch({ type: "running", running: event.data });
          void refreshProjects(client, store).catch(() => {});
        },
        ...connectionHandlers(client, store),
      },
      { pollIntervalMs: 50 },
    );

    /**
     * What the window says now, from what it read while the service answered (a page keeps the
     * last Last result, Next and Tasks it read): each place in its own words.
     */
    const read = {
      summary: await client.projectSummary(project.id),
      tasks: await client.tasks(project.id),
    };
    const reread = async () => {
      read.summary = await client.projectSummary(project.id);
      read.tasks = await client.tasks(project.id);
    };
    const says = (state: UiState) => {
      const known = runKnownOf(state);
      const card = state.projects.find((p) => p.id === project.id);
      const running = state.running.filter((r) => r.projectId === project.id);
      return {
        pill: state.connection.status,
        bar: running.length === 0 ? null : known ? running.map((r) => r.what) : RUN_NOT_KNOWN,
        workingNow: running.length === 0 ? null : workingNowHeading(running, known),
        header: card?.statusLine ? (statusLineNow(card.statusLine, known)?.text ?? null) : null,
        button: card?.working ? openSessionLabel(card.working, known) : "Start session",
        lastResult: read.summary.lastSession
          ? "the last session's result"
          : card?.working
            ? `${firstSessionLead(card.working, running, known)}: Open the session`
            : "No session yet.",
        next: (read.summary.next ?? read.summary.nextSteps).map((l) => nextLineNow(l, known)),
        tasks: read.tasks.map((t) => displayNow(displayOf(t), known).label),
      };
    };

    const works = async (sessionId: string) => {
      await eventually(
        async () => {
          const card = store.getState().projects.find((p) => p.id === project.id);
          return (
            card?.working?.sessionId === sessionId &&
            store.getState().running.some((r) => r.sessionId === sessionId && r.state === "working")
          );
        },
        "the window to read the session working (20 s)",
        async () => JSON.stringify(says(store.getState())),
        20_000,
      );
      await reread();
      const now = says(store.getState());
      expect(now.pill).toBe("connected");
      expect(now.bar?.[0]).toMatch(/^the coder works on "Write the club (motto|rules)"$/);
      expect(now.workingNow).toBe("Working now");
      expect(now.header).toMatch(
        /^The coder works on "Write the club (motto|rules)" \(\d of 2 done\)$/,
      );
      expect(now.button).toBe("Open running session");
      expect(now.next.some((l) => /": Running$/.test(l))).toBe(true);
      expect(now.tasks).toContain("Running");
      return now;
    };

    const notKnown = async () => {
      await eventually(
        async () => store.getState().connection.status === "disconnected",
        "the window to say not connected (10 s)",
        async () => store.getState().connection.status,
        10_000,
      );
      const now = says(store.getState());
      // The run bar keeps the last entry under its one line; Working now says "Last known".
      expect(now.bar).toBe("Not known now: Forerunner's background service does not answer.");
      expect(now.workingNow).toBe("Last known");
      // W8j-rvpw-crashrunning: the header says nothing of a run, its button opens the session
      // without saying it runs, Last result and Next say what the bar says, and so does the row.
      expect(now.header).toBeNull();
      expect(now.button).toBe("Open the session");
      expect(now.next.some((l) => /": not known now$/.test(l))).toBe(true);
      expect(now.tasks).toContain("Not known now");
      expect(JSON.stringify(now)).not.toMatch(/Running|works on|Open running session/);
      return now;
    };

    const truth = async (endedId: string) => {
      await eventually(
        async () => {
          const state = store.getState();
          const card = state.projects.find((p) => p.id === project.id);
          return (
            state.connection.status === "connected" &&
            !card?.working &&
            !state.running.some((r) => r.projectId === project.id)
          );
        },
        "the window to read the true state once Forerunner answers (20 s)",
        async () => JSON.stringify(says(store.getState())),
        20_000,
      );
      // The page reads Last result, Next and Tasks again when the project's line changes.
      await reread();
      const now = says(store.getState());
      expect(now.bar).toBeNull();
      expect(now.workingNow).toBeNull();
      expect(now.button).toBe("Start session");
      expect(now.lastResult).toBe("the last session's result");
      expect(JSON.stringify(now)).not.toMatch(/Running|works on|Not known now|not known now/);
      expect((await client.session(endedId)).status).not.toBe("running");
    };

    try {
      const firstStart = await client.startSession({ agentId, projectId: project.id });
      expect(firstStart.result, JSON.stringify(firstStart)).toBe("started");
      const first = firstStart.session?.id ?? "";
      const before = await works(first);
      // The project's first session: the Last result leads with it.
      expect(before.lastResult).toBe("Running now: Open the session");

      // A hard kill (no Quit): the process is gone with its session mid-task.
      live.now = null;
      const killed = await notKnown();
      expect(killed.lastResult).toBe("Not known now: Open the session");

      // Forerunner starts again on the same home; its recovery ends what the kill left.
      live.now = await startForerunner(home);
      await truth(first);

      // A second session, then Quit as the shell's Quit asks, and the process ends.
      const secondStart = await client.startSession({ agentId, projectId: project.id });
      expect(secondStart.result, JSON.stringify(secondStart)).toBe("started");
      const second = secondStart.session?.id ?? "";
      await works(second);
      const quitting = live.now;
      const quit = await quitting.request(
        new Request("http://daemon.test/shutdown", {
          method: "POST",
          headers: { authorization: `Bearer ${quitting.token}` },
        }),
      );
      expect(quit.status).toBe(202);
      live.now = null;
      await notKnown();
      quitting.release();
      await settleSessions(quitting.rt);
      await quitting.rt.close();

      live.now = await startForerunner(home);
      await truth(second);
    } finally {
      sub.close();
    }
  }, 180_000);
});
