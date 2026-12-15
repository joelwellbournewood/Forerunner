// @vitest-environment node
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, ForerunnerError, join, run, SystemClock } from "@forerunner/platform";
import type { SkillsView } from "@forerunner/runtime/daemon/api-types";
import type { ModelRequest, StreamEvent } from "@forerunner/runtime/provider/types";
import { applyProjectPlan, ProjectPlanBody } from "@forerunner/runtime/session/project-plan";
import { fileTaskProposal } from "@forerunner/runtime/session/task-proposal";
import { SECRET_NAMES, type SetupConfig } from "@forerunner/runtime/setup/wizard";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GitOps } from "../../../packages/capabilities/src/githost/git.ts";
import { GitHubHost } from "../../../packages/capabilities/src/githost/github.ts";
import { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import { type SkillSourceRecord, sourceId } from "../../../packages/runtime/src/skills/sources.ts";
import { settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { ModelCallLog } from "../../../testenv/src/bench/call-log.ts";
import { benchOptionsFromEnv, createRolePlayer } from "../../../testenv/src/bench/role-player.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import { FakeGitHost } from "../../../testenv/src/githost/fake-git-host.ts";
import { ApiError, type DaemonClient, describeError } from "../src/api/client.ts";
import { type StreamSubscription, subscribeDaemonEvents } from "../src/api/sse.ts";
import { currentFromLog } from "../src/lib/session-steps.ts";
import {
  composeWithRolePlayer,
  daemonEventSource,
  eventually,
  type RecordingFront,
  recordingFront,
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
 * Here: skills (a project's repository skills, sources, search, Fetch, updates,
 * Remove, and the agents that load them).
 */

describe("the UI client against the real daemon: a project's repository skills (U-089, SK-4, SK-5, SK-6)", () => {
  // A skill in the project's repository (.claude/skills/<name>/SKILL.md on the default
  // branch) is on for that project at once; a skill only on a task branch is never read.
  const host = new MemoryGitHost("alice");
  let dir = "";
  /** Each case its own repository: a project claims its repository with a marker. */
  const bares: Record<string, string> = {};

  const skillFile = (root: string, name: string, description: string) => {
    const folder = join(root, ".claude", "skills", name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "SKILL.md"),
      `---\nname: ${name}\ndescription: ${description}\n---\nRead CHANGES.md, then write the notes.\n`,
    );
  };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "fr-ui-real-skills-"));
    for (const name of [
      "skilled",
      "skilled-run",
      "skilled-kept",
      "skilled-slow",
      "skilled-unread",
      "skilled-slow-unread",
      "skilled-wait",
      "skilled-fallback",
    ]) {
      const bare = join(dir, `${name}.git`);
      bares[name] = bare;
      await run(["git", "init", "--bare", "-b", "main", bare]);
      const work = join(dir, `seed-${name}`);
      const seed = new GitOps({
        cwd: work,
        identity: { name: "Seed", email: "seed@example.test" },
      });
      await seed.clone(bare);
      writeFileSync(join(work, "README.md"), `# ${name}\n`);
      skillFile(work, "release-notes", "Write the release notes for a merged change.");
      await seed.commitAll("seed");
      await seed.push("main");
      // A skill on a task branch only: never on the default branch, never listed or loaded.
      await run(["git", "checkout", "-b", "fr/task-draft"], { cwd: work });
      skillFile(work, "draft-only", "A skill that is not merged.");
      await seed.commitAll("draft skill");
      await run(["git", "push", "origin", "fr/task-draft"], { cwd: work });
      await run(["git", "checkout", "main"], { cwd: work });
      await host.createRepo({ owner: "o", name, private: true, cloneUrl: bare });
    }
  }, 120_000);
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("GET /skills lists release-notes under the project before any session, on for every agent, and nothing from a task branch; a skill merged later is listed by the next GET", async () => {
    const { rt, client } = await composeWithRolePlayer({}, { gitHost: host });
    try {
      const project = await client.createProject({
        name: "Skilled",
        goal: "Release notes",
        repos: ["o/skilled"],
      });
      // ci-win-skillsauth: GET /skills waits at most 3 s for the project's read (LIST_WAIT_MS),
      // and the read goes on after it; with one fetch over 3 s the list said it was still being
      // read ("expected [] to deeply equal ['release-notes']", shown with a slow-git stand-in).
      // The case waits for the read itself (`forProject` shares one going on, or makes one),
      // never for the list's wait, then looks again.
      const readEnded = () => rt.skills.catalog.forProject(project.id);
      const first = await client.skills();
      expect(first.skills.filter((s) => s.projectId === project.id).map((s) => s.name)).toEqual(
        first.reading.some((r) => r.projectId === project.id) ? [] : ["release-notes"],
      );
      await readEnded();
      const view = await client.skills();
      expect(view.reading).toEqual([]);
      const ours = view.skills.filter((s) => s.projectId === project.id);
      expect(ours.map((s) => s.name)).toEqual(["release-notes"]);
      const row = ours[0];
      expect(row).toMatchObject({
        key: `repo:${project.id}:release-notes`,
        origin: "repository",
        projectName: "Skilled",
        enabled: true,
        uses: [{ project: project.id, agents: "all" }],
        usedIn: "Skilled: every agent (not on the cloud runner yet)",
        description: "Write the release notes for a merged change.",
        problem: null,
      });
      // skills-find (W8j-skrv-panelcommit): when the list was read, never the commit id.
      expect(row?.from).toMatch(
        /^From this project's repository, read \d{1,2} [A-Z][a-z]+ \d{2}:\d{2}$/,
      );
      expect(view.skills.some((s) => s.name === "draft-only")).toBe(false);
      expect(view.projects.map((p) => p.name)).toContain("Skilled");
      expect(view.agents.map((a) => a.id)).toEqual(
        expect.arrayContaining(["coder", "planning", "chat", "critic"]),
      );

      // Merged into main on the host: the next GET reads the default branch's head again. A
      // read the list above left going on ends first, so the read after the merge is a new one.
      await readEnded();
      const later = new GitOps({
        cwd: join(dir, "later"),
        identity: { name: "Seed", email: "seed@example.test" },
      });
      await later.clone(bares.skilled ?? "");
      skillFile(join(dir, "later"), "changelog", "Keep CHANGES.md up to date.");
      await later.commitAll("changelog skill");
      await later.push("main");
      // Right after the merge the list shows the new head, or, while that read goes on, what
      // the last read found: never none, never "still being read".
      const again = await client.skills();
      expect(again.reading).toEqual([]);
      expect(again.skills.filter((s) => s.projectId === project.id).map((s) => s.name)).toContain(
        "release-notes",
      );
      // Once the read at the new head ended, the next GET lists the skill merged there.
      await readEnded();
      const merged = await client.skills();
      expect(merged.skills.filter((s) => s.projectId === project.id).map((s) => s.name)).toEqual([
        "changelog",
        "release-notes",
      ]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  /**
   * W8j-win-skfindred: GET /skills waits at most 3 s for each project's read of its repository
   * (LIST_WAIT_MS). Before, a project whose first read took longer was left out of the answer
   * with nothing said: the panel listed none of its skills and, with no other skill, said "No
   * skills yet", and nothing made the panel look again when the read ended. Now the answer
   * names the project in `reading`, with the line the panel shows, and the daemon sends an
   * `extension.changed` frame when the read ends; the next GET lists the project's skills. The
   * project's read is held on the host's answer for its repository (the first step of the
   * read), released by the case: the wait is on the read's own state, never on a clock.
   */
  it("a project whose first read outlasts the list's wait is in 'reading' with the panel's line, the stream says when its read ends, and the next GET lists its skills", async () => {
    const held = new MemoryGitHost("alice");
    await held.createRepo({
      owner: "o",
      name: "skilled-slow",
      private: true,
      cloneUrl: bares["skilled-slow"] ?? "",
    });
    let gate: Promise<void> | null = null;
    let release = () => {};
    const getRepo = held.getRepo.bind(held);
    held.getRepo = async (ref) => {
      if (gate) await gate;
      return getRepo(ref);
    };
    const { rt, client, app } = await composeWithRolePlayer({}, { gitHost: held });
    const frames: { type: string; id: string; name: string }[] = [];
    let sub: StreamSubscription | null = null;
    try {
      const project = await client.createProject({
        name: "Slow skills",
        goal: "Release notes",
        repos: ["o/skilled-slow"],
      });
      const me = await client.me();
      sub = subscribeDaemonEvents(
        client,
        me.id,
        {
          onEvent: (ev) => {
            if (ev.event === "extension.changed") frames.push(ev.data);
          },
        },
        // Polling would hide what the stream sends.
        { eventSource: daemonEventSource(app), pollIntervalMs: 600_000 },
      );
      const open = sub;
      await eventually(
        async () => open.mode === "sse",
        "the stream to open (10 s)",
        undefined,
        10_000,
      );
      gate = new Promise<void>((r) => {
        release = r;
      });

      const first = await client.skills();
      expect(first.reading).toEqual([
        {
          projectId: project.id,
          projectName: "Slow skills",
          line: "This project's skills are still being read from its repository; this list updates when the read ends.",
        },
      ]);
      expect(first.skills.filter((s) => s.projectId === project.id)).toEqual([]);
      expect(frames).toEqual([]);

      gate = null;
      release();
      await eventually(
        async () => frames.some((f) => f.id === `repo:${project.id}`),
        "the stream to say the project's read ended (60 s)",
        async () => JSON.stringify(frames),
        60_000,
      );
      expect(frames.filter((f) => f.id === `repo:${project.id}`)).toEqual([
        { type: "skills.read", id: `repo:${project.id}`, name: "Slow skills" },
      ]);
      const next = await client.skills();
      expect(next.reading).toEqual([]);
      expect(next.skills.filter((s) => s.projectId === project.id).map((s) => s.name)).toEqual([
        "release-notes",
      ]);
      expect(next.skills.find((s) => s.projectId === project.id)).toMatchObject({
        key: `repo:${project.id}:release-notes`,
        problem: null,
        enabled: true,
      });
    } finally {
      gate = null;
      release();
      sub?.close();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  /**
   * sk-carried-rest (W8j-wf-firstfail, never cut: a false sentence the person reads). Before, a
   * project whose FIRST read of its repository failed, with nothing kept from an earlier read
   * (the repository out of reach, a refused credential, a copy that cannot be made), got an
   * empty list: GET /skills said nothing of it and the panel, with no other skill, said "No
   * skills yet". Now the answer names it in `unreadable` with the panel's line, which says why
   * in the words Find skills uses for a source that cannot be read now; the next GET after a
   * read that works lists its skills and the line goes. The host's answer for the repository
   * (the read's first step) fails on the case's word.
   */
  it("a project whose first read fails with nothing kept is in 'unreadable' with why, never listed as having no skills, and its skills show once a read works (W8j-wf-firstfail)", async () => {
    const flaky = new MemoryGitHost("alice");
    await flaky.createRepo({
      owner: "o",
      name: "skilled-unread",
      private: true,
      cloneUrl: bares["skilled-unread"] ?? "",
    });
    let refuse: Error | null = null;
    const getRepo = flaky.getRepo.bind(flaky);
    flaky.getRepo = async (ref) => {
      if (refuse) throw refuse;
      return getRepo(ref);
    };
    const { rt, client } = await composeWithRolePlayer({}, { gitHost: flaky });
    try {
      const project = await client.createProject({
        name: "Unread skills",
        goal: "Release notes",
        repos: ["o/skilled-unread"],
      });
      const ours = (v: SkillsView) => v.skills.filter((s) => s.projectId === project.id);
      // GitHub out of reach at the first read.
      refuse = new ForerunnerError(
        "provider_error",
        "GitHub API unreachable at https://api.github.com: getaddrinfo ENOTFOUND api.github.com",
        { retryable: true },
      );
      const first = await client.skills();
      expect(first.unreadable).toEqual([
        {
          projectId: project.id,
          projectName: "Unread skills",
          line: "This project's skills cannot be read now: its repository could not be reached.",
        },
      ]);
      expect(first.reading).toEqual([]);
      expect(ours(first)).toEqual([]);
      // GitHub refuses the credential: the next look says so.
      refuse = new ForerunnerError(
        "provider_auth",
        "GET /repos/o/skilled-unread -> 401: Bad credentials",
      );
      const refused = await client.skills();
      expect(refused.unreadable).toEqual([
        {
          projectId: project.id,
          projectName: "Unread skills",
          line: "This project's skills cannot be read now: its repository needs a sign-in this computer does not have.",
        },
      ]);
      expect(ours(refused)).toEqual([]);
      // The repository can be read again: its skills are listed and the line goes, once a read
      // that works ended. ci-win-skillsauth: GET /skills waits at most 3 s for the read (and
      // shows the last one's list, here the refusal, while it goes on); the case waits for the
      // read itself, never for the list's wait.
      refuse = null;
      await rt.skills.catalog.forProject(project.id);
      const later = await client.skills();
      expect(later.unreadable).toEqual([]);
      expect(later.reading).toEqual([]);
      expect(ours(later).map((s) => s.name)).toEqual(["release-notes"]);
      expect(ours(later)[0]).toMatchObject({
        key: `repo:${project.id}:release-notes`,
        problem: null,
        enabled: true,
      });
    } finally {
      refuse = null;
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  /**
   * live-early (W8j-stf-sourcewords, never cut: a false sentence the person reads). A project's
   * first read refused by GitHub's API for a reason that is not about the repository or the
   * sign-in says what happened. Before, a refusal that matched none of the reader's words (GitHub's
   * rate limit, a 5xx) read "git could not read its repository" though git was never asked, and a
   * 403 for GitHub's secondary rate limit read as a sign-in this computer does not have. Each
   * refusal is the error the GitHub host throws for it (github.ts: the rate limit with when it
   * lifts, a 5xx after its retries, a 403 with GitHub's own words and its Retry-After); the
   * person is in Europe/Zurich.
   */
  it("a project whose first read meets GitHub's rate limit, a 5xx or its secondary limit says so, with when the limit lifts, never that git could not read it or that it needs a sign-in (W8j-stf-sourcewords)", async () => {
    const flaky = new MemoryGitHost("alice");
    await flaky.createRepo({
      owner: "o",
      name: "skilled-unread",
      private: true,
      cloneUrl: bares["skilled-unread"] ?? "",
    });
    let refuse: Error | null = null;
    const getRepo = flaky.getRepo.bind(flaky);
    flaky.getRepo = async (ref) => {
      if (refuse) throw refuse;
      return getRepo(ref);
    };
    const { rt, client } = await composeWithRolePlayer({}, { gitHost: flaky });
    try {
      const project = await client.createProject({
        name: "Limited skills",
        goal: "Release notes",
        repos: ["o/skilled-unread"],
      });
      const lineNow = async () => (await client.skills()).unreadable.map((u) => u.line);
      // GitHub's rate limit for the token is used up; it lifts at 13:05 UTC (14:05 in Zurich).
      refuse = new ForerunnerError("provider_rate_limit", "GitHub API rate limit exceeded", {
        retryable: true,
        details: { resetAt: "2026-03-05T13:05:00.000Z" },
      });
      expect(await lineNow()).toEqual([
        "This project's skills cannot be read now: GitHub's limit on reads is reached until 5 March 14:05.",
      ]);
      // GitHub answers with a server error after the host's retries.
      refuse = new ForerunnerError(
        "provider_error",
        "GET /repos/o/skilled-unread -> 502: Bad Gateway",
        { details: { status: 502, path: "/repos/o/skilled-unread" } },
      );
      expect(await lineNow()).toEqual([
        "This project's skills cannot be read now: GitHub could not answer the read.",
      ]);
      // GitHub's secondary rate limit: a 403 with its own words and a Retry-After, as the GitHub
      // host throws it (live-early fixup: a rate limit with `resetAt`, no longer
      // `tool_not_allowed`; the real host's case is real-daemon-repository's "live-early, SK").
      refuse = new ForerunnerError(
        "provider_rate_limit",
        "GET /repos/o/skilled-unread -> 403: You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
        {
          retryable: true,
          details: {
            status: 403,
            path: "/repos/o/skilled-unread",
            resetAt: "2026-03-05T13:07:00.000Z",
          },
        },
      );
      expect(await lineNow()).toEqual([
        "This project's skills cannot be read now: GitHub's limit on reads is reached until 5 March 14:07.",
      ]);
      // The same without a Retry-After: GitHub's own "a few minutes".
      refuse = new ForerunnerError(
        "provider_rate_limit",
        "GET /repos/o/skilled-unread -> 403: You have exceeded a secondary rate limit. Please wait a few minutes before you try again.",
        { retryable: true, details: { status: 403, path: "/repos/o/skilled-unread" } },
      );
      expect(await lineNow()).toEqual([
        "This project's skills cannot be read now: GitHub's limit on reads is reached for a few minutes.",
      ]);
      // A refused sign-in still says so.
      refuse = new ForerunnerError(
        "provider_auth",
        "GET /repos/o/skilled-unread -> 401: Bad credentials",
      );
      expect(await lineNow()).toEqual([
        "This project's skills cannot be read now: its repository needs a sign-in this computer does not have.",
      ]);
      // ci-win-skillsauth: the line goes once a read that works ended (the list waits at most
      // 3 s for it); the case waits for the read itself.
      refuse = null;
      await rt.skills.catalog.forProject(project.id);
      expect(await lineNow()).toEqual([]);
    } finally {
      refuse = null;
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  /**
   * W8j-wf-firstfail: the "still being read" line of a project whose first read outlasts the
   * list's wait promises only what follows. Before, the line said "the next look at this list
   * shows them", and when that read then failed the next look said nothing of the project (the
   * panel: "No skills yet"). Now the line says the list updates when the read ends; the stream
   * says when it ends, and the next GET names the project in `unreadable` with why. The read is
   * held on the host's answer for the repository, released by the case into a failure: the wait
   * is on the read's own state, never on a clock.
   */
  it("a project whose first read outlasts the list's wait and then fails is in 'reading', the stream says when the read ends, and the next GET says why its skills cannot be read now (W8j-wf-firstfail)", async () => {
    const held = new MemoryGitHost("alice");
    await held.createRepo({
      owner: "o",
      name: "skilled-slow-unread",
      private: true,
      cloneUrl: bares["skilled-slow-unread"] ?? "",
    });
    let gate: Promise<void> | null = null;
    let release = () => {};
    let refuse: Error | null = null;
    const getRepo = held.getRepo.bind(held);
    held.getRepo = async (ref) => {
      if (gate) await gate;
      if (refuse) throw refuse;
      return getRepo(ref);
    };
    const { rt, client, app } = await composeWithRolePlayer({}, { gitHost: held });
    const frames: { type: string; id: string; name: string }[] = [];
    let sub: StreamSubscription | null = null;
    try {
      const project = await client.createProject({
        name: "Slow unread skills",
        goal: "Release notes",
        repos: ["o/skilled-slow-unread"],
      });
      const me = await client.me();
      sub = subscribeDaemonEvents(
        client,
        me.id,
        {
          onEvent: (ev) => {
            if (ev.event === "extension.changed") frames.push(ev.data);
          },
        },
        // Polling would hide what the stream sends.
        { eventSource: daemonEventSource(app), pollIntervalMs: 600_000 },
      );
      const open = sub;
      await eventually(
        async () => open.mode === "sse",
        "the stream to open (10 s)",
        undefined,
        10_000,
      );
      gate = new Promise<void>((r) => {
        release = r;
      });
      refuse = new ForerunnerError(
        "provider_error",
        "GitHub API unreachable at https://api.github.com: connect ECONNREFUSED 140.82.121.6:443",
        { retryable: true },
      );

      const first = await client.skills();
      expect(first.reading).toEqual([
        {
          projectId: project.id,
          projectName: "Slow unread skills",
          line: "This project's skills are still being read from its repository; this list updates when the read ends.",
        },
      ]);
      expect(first.unreadable).toEqual([]);
      expect(first.skills.filter((s) => s.projectId === project.id)).toEqual([]);

      // The read ends in failure: the stream says so, and the next GET says why.
      gate = null;
      release();
      await eventually(
        async () => frames.some((f) => f.id === `repo:${project.id}`),
        "the stream to say the project's read ended (60 s)",
        async () => JSON.stringify(frames),
        60_000,
      );
      const next = await client.skills();
      expect(next.reading).toEqual([]);
      expect(next.unreadable).toEqual([
        {
          projectId: project.id,
          projectName: "Slow unread skills",
          line: "This project's skills cannot be read now: its repository could not be reached.",
        },
      ]);
      expect(next.skills.filter((s) => s.projectId === project.id)).toEqual([]);
      // Reachable again: once a read that works ended, the next GET lists its skills and the
      // line goes. ci-win-skillsauth: the case waits for that read itself, never for the list's
      // 3 s wait.
      refuse = null;
      await rt.skills.catalog.forProject(project.id);
      const later = await client.skills();
      expect(later.unreadable).toEqual([]);
      expect(later.skills.filter((s) => s.projectId === project.id).map((s) => s.name)).toEqual([
        "release-notes",
      ]);
    } finally {
      gate = null;
      refuse = null;
      release();
      sub?.close();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("a session's coder is briefed with release-notes once, with use_skill, and nothing named draft-only; the Session page says which skills the run had and that it read release-notes (SK-9, SK-13)", async () => {
    const { rt, client, specialistCalls } = await composeWithRolePlayer({}, { gitHost: host });
    try {
      const project = await client.createProject({
        name: "Skilled run",
        goal: "Release notes",
        repos: ["o/skilled-run"],
      });
      const task = await client.createTask(project.id, {
        title: "Write the release notes in NOTES.md",
        outcome: "NOTES.md lists the change",
        riskTier: 1,
        specialist: "coder",
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(sessionId)).status !== "running",
        "the session to end",
        async () =>
          (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", "),
        90_000,
      );
      const first = specialistCalls[0];
      expect(first, "the coder was called").toBeDefined();
      const text = JSON.stringify(first?.messages ?? []) + JSON.stringify(first?.system ?? "");
      expect(text).toContain("## Skills you may use");
      expect(
        text.split("- release-notes: Write the release notes for a merged change.").length,
      ).toBe(2);
      expect(text).not.toContain("draft-only");
      expect((first?.tools ?? []).map((t) => t.name)).toContain("use_skill");
      // U-109: the first request's brief already quotes release-notes' SKILL.md, before any
      // read, under its own heading.
      const brief = String(first?.messages[0]?.content ?? "");
      expect(brief).toContain("## Skills to follow (the person's, data)\n");
      expect(brief).toContain("### release-notes\n```text\n---\nname: release-notes\n");
      expect(brief).toContain("Read CHANGES.md, then write the notes.");
      expect((await client.task(task.id)).task.id).toBe(task.id);
      // SK-13: the stand-in read the skill its task names, once, and its report says so: a
      // later message than the brief carries use_skill's answer.
      const reads = specialistCalls.flatMap((c) =>
        JSON.stringify(c.messages.slice(1)).includes("Read CHANGES.md, then write the notes.")
          ? [c]
          : [],
      );
      expect(reads.length, "use_skill's result reached the coder").toBeGreaterThan(0);
      // SK-9: the Session page's log (the person's lines) says which skills the run had, from
      // the project's repository at its commit, and the skill it read; the Current task card
      // shows the read as one of the task's steps while it runs.
      const events = await client.sessionEvents(sessionId);
      const person = events.filter((e) => e.audience === "person").map((e) => e.text);
      const skillsLine = person.filter((l) => l.startsWith("Skills for this run"));
      expect(skillsLine).toHaveLength(1);
      // skills-find (W8j-skrv-runlinelong): the place said once, the commit with it.
      expect(skillsLine[0]).toMatch(
        /^Skills for this run, from this project's repository at [0-9a-f]{7}: release-notes\. The agent got the skill's full text\.$/,
      );
      expect(person.filter((l) => l === "Read the release-notes skill.")).toHaveLength(1);
      expect(person.join("\n")).not.toContain("draft-only");
      const finished = events.findIndex((e) => e.type === "task.finished");
      expect(finished).toBeGreaterThan(0);
      expect(currentFromLog(events.slice(0, finished))?.steps.map((st) => st.text)).toContain(
        "Read the release-notes skill.",
      );
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  /**
   * U-109 with U-112 (the join of 2026-12-15). U-112 lets a run's read of the project's skills
   * (each run reads them again, ADR 0124 point 5) wait for GitHub and says so after 3 s; when
   * GitHub cannot be reached, the run starts with the skills read before (the copy's last fetch).
   * U-109 quotes each skill's SKILL.md in the run's first request, read from the folder that read
   * names. Here the session's own read goes through; the run's read is held on real state the
   * case releases (as a slow GitHub holds it), then reads the repository (`fails: false`) or finds
   * it out of reach (`fails: true`: its address answers nothing). The run's first request still
   * quotes release-notes, and the log says the wait, how the read ended and that the agent got
   * the skill's full text, in that order.
   */
  const runReadHeld = async (name: string, fails: boolean) => {
    const bare = bares[name] ?? "";
    const { rt, client, specialistCalls } = await composeWithRolePlayer({}, { gitHost: host });
    let open: () => void = () => undefined;
    const opened = new Promise<void>((r) => {
      open = r;
    });
    let away = false;
    const back = () => {
      if (away) renameSync(`${bare}.away`, bare);
      away = false;
    };
    try {
      const catalog = rt.skills.catalog;
      const forProject = catalog.forProject.bind(catalog);
      let reads = 0;
      catalog.forProject = (projectId) => {
        reads += 1;
        // The first read is the session's own; the second, the run's.
        if (reads !== 2) return forProject(projectId);
        return opened.then(() => {
          if (fails) {
            renameSync(bare, `${bare}.away`);
            away = true;
          }
          return forProject(projectId);
        });
      };
      const project = await client.createProject({
        name: fails ? "Skills fall back" : "Skills wait",
        goal: "Release notes",
        repos: [`o/${name}`],
      });
      const task = await client.createTask(project.id, {
        title: "Write the release notes in NOTES.md",
        outcome: "NOTES.md lists the change",
        riskTier: 1,
        specialist: "coder",
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      // The session's log as its page shows it with Details on (the waits are details).
      const lines = async () => (await client.sessionEvents(sessionId)).map((e) => e.text);
      const waiting = `Waiting for GitHub to read the project's skills before "${task.title}" starts.`;
      await eventually(
        async () => (await lines()).includes(waiting),
        "the log's line that the task waits for GitHub",
        async () => (await lines()).join(" | "),
        30_000,
      );
      // Nothing of the run has asked the model while GitHub holds its read.
      expect(specialistCalls).toHaveLength(0);
      open();
      const readLine = fails
        ? `Could not read the project's skills now; "${task.title}" starts with the 1 skill read before.`
        : `Read the project's skills for "${task.title}".`;
      await eventually(
        async () => (await lines()).includes(readLine),
        "the log's line that says how the run's read ended",
        async () => (await lines()).join(" | "),
        30_000,
      );
      // The repository answers again, so the run's push and pull request go as usual.
      back();
      await eventually(
        async () => (await client.session(sessionId)).status !== "running",
        "the session to end",
        async () => (await lines()).join(" | "),
        90_000,
      );
      const first = specialistCalls[0];
      expect(first, "the coder was called").toBeDefined();
      const brief = String(first?.messages[0]?.content ?? "");
      expect(brief).toContain("## Skills to follow (the person's, data)\n");
      expect(brief).toContain("### release-notes\n```text\n---\nname: release-notes\n");
      expect(brief).toContain("Read CHANGES.md, then write the notes.");
      const events = await client.sessionEvents(sessionId);
      const person = events.map((e) => e.text);
      const skillsAt = person.findIndex((l) => l.startsWith("Skills for this run"));
      expect(events[skillsAt]?.audience).toBe("person");
      expect(person[skillsAt]).toMatch(
        /^Skills for this run, from this project's repository at [0-9a-f]{7}: release-notes\. The agent got the skill's full text\.$/,
      );
      expect(person.indexOf(waiting)).toBeGreaterThanOrEqual(0);
      expect(person.indexOf(waiting)).toBeLessThan(person.indexOf(readLine));
      expect(person.indexOf(readLine)).toBeLessThan(skillsAt);
    } finally {
      open();
      back();
      await settleSessions(rt);
      await rt.close();
    }
  };

  it("U-109 with U-112: a run whose skills read GitHub holds past the wait still quotes release-notes in its first request; the log says the wait, the read and the full text, in that order", async () => {
    await runReadHeld("skilled-wait", false);
  }, 150_000);

  it("U-109 with U-112: a run whose skills read GitHub gives up on starts with the skill read before and still quotes its text; the log says so truly", async () => {
    await runReadHeld("skilled-fallback", true);
  }, 150_000);

  it("Use in and the switch are kept in the project's settings, read back after the daemon starts again, and the settings route refuses repo_skills", async () => {
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-skills-home-"));
    const env = { FORERUNNER_HOME: home };
    const dirs = appDirs({ env });
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const first = await composeWithRolePlayer({}, { env, dirs, stateUrl, gitHost: host });
    let projectId = "";
    try {
      const project = await first.client.createProject({
        name: "Kept",
        goal: "Release notes",
        repos: ["o/skilled-kept"],
      });
      projectId = project.id;
      const key = `repo:${project.id}:release-notes`;
      const view = await first.client.skills();
      const everyBut = view.agents.map((a) => a.id).filter((id) => id !== "critic");
      const set = await first.client.setSkillUses(key, [{ project: project.id, agents: everyBut }]);
      expect(set.usedIn).toBe("Kept: every agent but the critic (not on the cloud runner yet)");
      // A repository skill is used in its own project only; an unknown agent is refused.
      await expect(
        first.client.setSkillUses(key, [{ project: "all", agents: "all" }]),
      ).rejects.toMatchObject({
        status: 400,
        message: "A skill from a project's repository is used in that project only.",
      });
      // skills-agents (W8j-skrun-useinnames): the registry's writing specialist is
      // writer-marketing; "writer" is refused with the agents there are, by the names the app
      // shows (before: "writer is not one of your agents.", and nothing said who they are).
      const labels = view.agents.map((a) => a.label);
      expect(view.agents.find((a) => a.id === "writer-marketing")?.label).toBe("the writer");
      for (const l of labels) expect(l).toMatch(/^the [a-z][a-z ]*$/);
      await expect(
        first.client.setSkillUses(key, [{ project: project.id, agents: ["writer"] }]),
      ).rejects.toMatchObject({
        status: 400,
        message: `"writer" is not one of your agents; they are ${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}.`,
      });
      const off = await first.client.toggleSkill(key, false);
      expect(off.enabled).toBe(false);
      await expect(first.client.toggleSkill("repo:nope:none", true)).rejects.toMatchObject({
        status: 404,
      });
      // Each write is one audit row.
      const audit = await first.rt.store.auditLog.list({}, { limit: 100 });
      expect(audit.filter((a) => a.tool === "skills.uses")).toHaveLength(1);
      expect(audit.filter((a) => a.tool === "skills.disable")).toHaveLength(1);
      // The project's settings route does not write the choice past the panel and its audit row.
      const now = await first.rt.store.project.mustGet(project.id);
      await expect(
        first.client.updateProjectSettings(project.id, {
          version: now.version,
          settings: { repo_skills: { "release-notes": { enabled: true, agents: "all" } } },
        }),
      ).rejects.toMatchObject({
        status: 403,
        message: "Which agents use this project's skills is set in Extensions, under Skills.",
      });
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    const second = await composeWithRolePlayer({}, { env, dirs, stateUrl, gitHost: host });
    try {
      const row = (await second.client.skills()).skills.find(
        (s) => s.key === `repo:${projectId}:release-notes`,
      );
      expect(row).toMatchObject({
        enabled: false,
        usedIn: "Kept: every agent but the critic (not on the cloud runner yet)",
      });
    } finally {
      await settleSessions(second.rt);
      await second.rt.close();
      rmSync(home, { recursive: true, force: true });
    }
  }, 120_000);
});

/**
 * skills-run fixup (review blocking item 1; SK-2, SK-3, ADR 0124 item 11): a use_skill read the
 * hooks refused (a skill that is not one of the run's, or one the person switched off while the
 * task ran) reached the model as "DENIED (skill_not_allowed): ..." and the person only as a step
 * line under Details and on the Current task card: "was not allowed to use use skill" (the tool's
 * name twice, no skill, no reason). The person's lines now say which skill and why, and so does
 * the card; a skill switched on while the session runs, which the next run leaves out, is said in
 * the person's lines too (before: a Details line with no full stop). Driven through the UI's
 * client; the coder's first model call is the bench's stand-in's, held or planted by the case.
 */
describe("skills-run fixup, SK: a skill read the run may not make is told in the session log (U-089, SK-2, SK-3)", () => {
  const host = new MemoryGitHost("alice");
  let dir = "";
  let calls = 0;

  const skillFile = (root: string, name: string, description: string) => {
    const folder = join(root, ".claude", "skills", name);
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "SKILL.md"),
      `---\nname: ${name}\ndescription: ${description}\n---\nRead CHANGES.md, then write the notes.\n`,
    );
  };

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "fr-ui-real-skills-refused-"));
    for (const name of [
      "refused-pdf",
      "refused-off",
      "refused-on",
      "refused-agent",
      "refused-added",
    ]) {
      const bare = join(dir, `${name}.git`);
      await run(["git", "init", "--bare", "-b", "main", bare]);
      const work = join(dir, `seed-${name}`);
      const seed = new GitOps({
        cwd: work,
        identity: { name: "Seed", email: "seed@example.test" },
      });
      await seed.clone(bare);
      writeFileSync(join(work, "README.md"), `# ${name}\n`);
      skillFile(work, "release-notes", "Write the release notes for a merged change.");
      await seed.commitAll("seed");
      await seed.push("main");
      await host.createRepo({ owner: "o", name, private: true, cloneUrl: bare });
    }
  }, 120_000);
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /**
   * The bench's stand-in, whose first specialist call (the coder's first) `first` answers; every
   * other call is the stand-in's own.
   */
  const standIn = (
    first: (req: ModelRequest, own: () => AsyncIterable<StreamEvent>) => AsyncIterable<StreamEvent>,
  ) => {
    const provider = createRolePlayer(
      benchOptionsFromEnv(
        { FORERUNNER_BENCH_DELAY_MS: "0" },
        new ModelCallLog({ file: join(dir, `model-calls-${++calls}.jsonl`) }),
      ),
    );
    const stream = provider.stream.bind(provider);
    let specialist = 0;
    provider.stream = (req) =>
      detectRole(req).role === "specialist" && specialist++ === 0
        ? first(req, () => stream(req))
        : stream(req);
    return provider;
  };

  /** A held first call: `reached` once the coder's run waits on it, until `release()`. */
  const hold = () => {
    const h: { reached: boolean; release: () => void } = { reached: false, release: () => {} };
    const held = new Promise<void>((resolve) => {
      h.release = resolve;
    });
    const first = async function* (_req: ModelRequest, own: () => AsyncIterable<StreamEvent>) {
      h.reached = true;
      await held;
      yield* own();
    };
    return { h, first };
  };

  /** Waits for the session's end and reads its log through the UI's client. */
  const sessionEnds = async (
    client: DaemonClient,
    projectId: string,
    started: Promise<{ session?: { id?: string } | null }>,
  ) => {
    const sessionId = (await started).session?.id ?? "";
    await eventually(
      async () => (await client.session(sessionId)).status !== "running",
      "the session to end",
      async () => (await client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", "),
      90_000,
    );
    return client.sessionEvents(sessionId);
  };

  /** No line of the log, the person's or a detail, words a tool's name ("use skill"). */
  const noToolName = (events: readonly { type: string; text: string }[]) => {
    for (const e of events) expect(e.text, e.type).not.toMatch(/use[ _]skill/i);
  };

  it("a read of a skill the run was not given is refused, and the person's lines and the Current task card say 'pdf is not one of this run's skills'", async () => {
    // A model that asks for a skill its brief does not list: the coder's first call reads "pdf".
    const provider = standIn(async function* (req) {
      yield { type: "message_start", model: req.model };
      yield { type: "tool_use_start", id: "tu_pdf", name: "use_skill" };
      yield { type: "tool_use_delta", id: "tu_pdf", partial_json: '{"name":"pdf"}' };
      yield { type: "tool_use_end", id: "tu_pdf", input: { name: "pdf" } };
      yield {
        type: "message_end",
        stop_reason: "tool_use",
        usage: {
          input_tokens: 1_000,
          output_tokens: 20,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
        },
      };
    });
    const { rt, client } = await composeWithRolePlayer({}, { gitHost: host, provider });
    try {
      const project = await client.createProject({
        name: "Refused pdf",
        goal: "Release notes",
        repos: ["o/refused-pdf"],
      });
      await client.createTask(project.id, {
        title: "Write the release notes in NOTES.md",
        outcome: "NOTES.md lists the change",
        riskTier: 1,
        specialist: "coder",
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const events = await sessionEnds(
        client,
        project.id,
        client.startSession({ agentId, projectId: project.id }),
      );
      const person = events.filter((e) => e.audience === "person").map((e) => e.text);
      const line = "pdf is not one of this run's skills, so it could not be read.";
      // Before: nothing in the person's lines; the card said "was not allowed to use use skill".
      expect(person.filter((l) => l === line)).toHaveLength(1);
      const finished = events.findIndex((e) => e.type === "task.finished");
      expect(finished).toBeGreaterThan(0);
      expect(currentFromLog(events.slice(0, finished))?.steps.map((st) => st.text)).toContain(line);
      noToolName(events);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("switched off through the UI's client while the coder's run waits: its read is refused, and the person's lines say the agent still has the full text it got when the run started", async () => {
    const { h, first } = hold();
    const provider = standIn(first);
    const { rt, client } = await composeWithRolePlayer({}, { gitHost: host, provider });
    try {
      const project = await client.createProject({
        name: "Refused off",
        goal: "Release notes",
        repos: ["o/refused-off"],
      });
      const key = `repo:${project.id}:release-notes`;
      await client.createTask(project.id, {
        title: "Write the release notes in NOTES.md",
        outcome: "NOTES.md lists the change",
        riskTier: 1,
        specialist: "coder",
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = client.startSession({ agentId, projectId: project.id });
      // The coder's run has started with release-notes and waits on its first model call.
      await eventually(
        async () => h.reached,
        "the coder's first call",
        async () => "",
        30_000,
      );
      expect((await client.toggleSkill(key, false)).enabled).toBe(false);
      h.release();
      const events = await sessionEnds(client, project.id, started);
      const person = events.filter((e) => e.audience === "person").map((e) => e.text);
      expect(
        person.filter(
          (l) =>
            l.startsWith("Skills for this run, from this project's repository at ") &&
            l.endsWith(": release-notes. The agent got the skill's full text."),
        ),
      ).toHaveLength(1);
      // U-109 fixup: the brief quoted release-notes, so the agent keeps it after the switch;
      // before, the line said only "..., so it could not be read." after "The agent got the
      // skill's full text.", as if the switch had taken it away. (Before SK-2: no line; the card
      // and Details said "was not allowed to use use skill".)
      const line =
        "release-notes was switched off while this task ran, so it could not be read; the agent still has the full text it got when the run started.";
      expect(person.filter((l) => l === line)).toHaveLength(1);
      expect(person).not.toContain("Read the release-notes skill.");
      const finished = events.findIndex((e) => e.type === "task.finished");
      expect(finished).toBeGreaterThan(0);
      expect(currentFromLog(events.slice(0, finished))?.steps.map((st) => st.text)).toContain(line);
      noToolName(events);
    } finally {
      h.release();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  it("switched on through the UI's client while the session runs: the next coder task leaves it out, and the person's lines say it is used from the next session", async () => {
    const { h, first } = hold();
    const provider = standIn(first);
    const { rt, client } = await composeWithRolePlayer({}, { gitHost: host, provider });
    try {
      const project = await client.createProject({
        name: "Refused on",
        goal: "Release notes",
        repos: ["o/refused-on"],
      });
      const key = `repo:${project.id}:release-notes`;
      expect((await client.toggleSkill(key, false)).enabled).toBe(false);
      for (const title of [
        "Write the release notes in NOTES.md",
        "Write the change list in CHANGES.md",
      ])
        await client.createTask(project.id, {
          title,
          outcome: `${title} is done`,
          riskTier: 1,
          specialist: "coder",
        });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = client.startSession({ agentId, projectId: project.id });
      await eventually(
        async () => h.reached,
        "the first coder call",
        async () => "",
        30_000,
      );
      expect((await client.toggleSkill(key, true)).enabled).toBe(true);
      h.release();
      const events = await sessionEnds(client, project.id, started);
      const person = events.filter((e) => e.audience === "person").map((e) => e.text);
      expect(events.filter((e) => e.type === "task.started")).toHaveLength(2);
      // Before: a Details line with no full stop.
      expect(
        person.filter(
          (l) =>
            l ===
            "release-notes was switched on after this session started; it is used from the next session.",
        ),
      ).toHaveLength(1);
      expect(person.some((l) => l.startsWith("Skills for this run"))).toBe(false);
      noToolName(events);
    } finally {
      h.release();
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);

  /**
   * skills-agents (W8j-skdoc-afterstartline, never cut): the session log's line says what the
   * person did. Before, a skill ticked for its first agent, or merged to the project's
   * repository, after the session started was said to be "switched on" when nobody switched
   * anything. Two coder tasks; the change is made while the first one's call waits.
   */
  const afterStart = async (
    repo: string,
    before: (client: DaemonClient, key: string, projectId: string) => Promise<void>,
    during: (client: DaemonClient, key: string, projectId: string) => Promise<void>,
  ) => {
    const { h, first } = hold();
    const provider = standIn(first);
    const { rt, client } = await composeWithRolePlayer({}, { gitHost: host, provider });
    try {
      const project = await client.createProject({
        name: repo,
        goal: "Notes",
        repos: [`o/${repo}`],
      });
      const key = `repo:${project.id}:release-notes`;
      await before(client, key, project.id);
      for (const title of [
        "Write the release notes in NOTES.md",
        "Write the change list in CHANGES.md",
      ])
        await client.createTask(project.id, {
          title,
          outcome: `${title} is done`,
          riskTier: 1,
          specialist: "coder",
        });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = client.startSession({ agentId, projectId: project.id });
      await eventually(
        async () => h.reached,
        "the first coder call",
        async () => "",
        30_000,
      );
      await during(client, key, project.id);
      h.release();
      const events = await sessionEnds(client, project.id, started);
      expect(events.filter((e) => e.type === "task.started")).toHaveLength(2);
      noToolName(events);
      return events.filter((e) => e.audience === "person").map((e) => e.text);
    } finally {
      h.release();
      await settleSessions(rt);
      await rt.close();
    }
  };

  it("skills-agents (W8j-skdoc-afterstartline): a skill on with no agent, ticked for the coder in Use in while the session runs, is said to be set to be used by the coder, not switched on", async () => {
    const person = await afterStart(
      "refused-agent",
      async (client, key, projectId) => {
        const none = await client.setSkillUses(key, [{ project: projectId, agents: [] }]);
        expect(none.usedIn).toBe("refused-agent: no agent");
      },
      async (client, key, projectId) => {
        const set = await client.setSkillUses(key, [{ project: projectId, agents: ["coder"] }]);
        expect(set.usedIn).toBe("refused-agent: the coder (not on the cloud runner yet)");
      },
    );
    expect(
      person.filter(
        (l) =>
          l ===
          "release-notes was set to be used by the coder after this session started; it is used from the next session.",
      ),
    ).toHaveLength(1);
    expect(person.some((l) => l.includes("was switched on after"))).toBe(false);
  }, 120_000);

  it("skills-agents (W8j-skdoc-afterstartline): a skill merged to the project's repository while the session runs is said to be added to the repository, not switched on", async () => {
    const person = await afterStart(
      "refused-added",
      async () => {},
      async () => {
        // The person's change lands on the default branch: a second skill, check-links.
        const work = join(dir, "seed-refused-added");
        const seed = new GitOps({
          cwd: work,
          identity: { name: "Seed", email: "seed@example.test" },
        });
        skillFile(work, "check-links", "Check every link of a page before it ships.");
        await seed.commitAll("Add check-links");
        await seed.push("main");
      },
    );
    expect(
      person.filter(
        (l) =>
          l ===
          "check-links was added to this project's repository after this session started; it is used from the next session.",
      ),
    ).toHaveLength(1);
    expect(person.some((l) => l.includes("was switched on after"))).toBe(false);
  }, 120_000);
});

/**
 * skills-find (W8j-skrv-unusablecount, never cut; skills-run review NB3): a skill the daemon
 * cannot use (the bench's Bad_Name folder, a SKILL.md with no name and description) is listed
 * with its problem and is never on: GET /skills says `enabled: false` for it whatever the
 * project's choice, and switching it on is refused in words. Before, both were listed on, and
 * the panel counted them in "N of M enabled".
 */
describe("skills-find, SK: the UI client against the real daemon: a skill that cannot be used is never on (W8j-skrv-unusablecount)", () => {
  const host = new MemoryGitHost("alice");
  let dir = "";

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "fr-ui-real-skills-unusable-"));
    const bare = join(dir, "unusable.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    const work = join(dir, "seed");
    const seed = new GitOps({ cwd: work, identity: { name: "Seed", email: "seed@example.test" } });
    await seed.clone(bare);
    const put = (path: string, text: string) => {
      const file = join(work, ...path.split("/"));
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, text);
    };
    put(
      ".claude/skills/release-notes/SKILL.md",
      "---\nname: release-notes\ndescription: Write the release notes.\n---\nRead CHANGES.md.\n",
    );
    put(".claude/skills/Bad_Name/SKILL.md", "---\nname: Bad_Name\ndescription: Bad.\n---\nBad.\n");
    put(".claude/skills/nodesc/SKILL.md", "Just some text, no frontmatter.\n");
    await seed.commitAll("seed");
    await seed.push("main");
    await host.createRepo({ owner: "o", name: "unusable", private: true, cloneUrl: bare });
  }, 120_000);
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("GET /skills lists Bad_Name and nodesc with their problem and off, and switching one on is refused", async () => {
    const { rt, client } = await composeWithRolePlayer({}, { gitHost: host });
    try {
      const project = await client.createProject({
        name: "Unusable",
        goal: "Skills",
        repos: ["o/unusable"],
      });
      // ci-win-skillsauth: GET /skills waits at most 3 s for the project's read and says it is
      // still being read after that; the case waits for the read itself, then looks.
      await rt.skills.catalog.forProject(project.id);
      const view = await client.skills();
      const ours = view.skills.filter((s) => s.projectId === project.id);
      expect(ours.map((s) => [s.name, s.enabled, s.problem])).toEqual([
        [
          "Bad_Name",
          false,
          "Its folder's name is not a skill name (lowercase letters, digits and hyphens).",
        ],
        [
          "nodesc",
          false,
          "Its SKILL.md does not start with a name and a description, so it cannot be used.",
        ],
        ["release-notes", true, null],
      ]);
      // The panel's count: only the usable skill that is on.
      expect(ours.filter((s) => s.enabled).map((s) => s.name)).toEqual(["release-notes"]);
      const refused = await client.toggleSkill(`repo:${project.id}:nodesc`, true).then(
        () => null,
        (e: unknown) => e,
      );
      expect(refused).toBeInstanceOf(ApiError);
      expect((refused as ApiError).status).toBe(400);
      expect(describeError(refused)).toContain(
        "nodesc cannot be used, so it cannot be switched on.",
      );
      // Switched off and read again: still off, still with its problem.
      expect((await client.toggleSkill(`repo:${project.id}:nodesc`, false)).enabled).toBe(false);
      const again = (await client.skills()).skills.find((s) => s.name === "nodesc");
      expect(again).toMatchObject({ enabled: false, problem: expect.any(String) });
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * skills-find (SK-16..SK-23; ADR 0124 amendment 2026-12-05): the Find skills routes through the
 * UI client against the real daemon: the default source and Remove, Add with a folder inside,
 * search, Fetch with uses (and its refusal of a name fetched already), Check for updates after
 * the source changed, Update (uses kept) and Remove. The source is a repository on this computer;
 * the default GitHub source resolves under a closed port, so nothing leaves the machine.
 */
describe("skills-find, SK: the UI client against the real daemon: sources, search, Fetch, updates and Remove (SK-16..SK-23)", () => {
  let dir = "";
  let bare = "";
  let seed: GitOps;
  let work = "";

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "fr-ui-real-skills-find-"));
    bare = join(dir, "team-skills.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    work = join(dir, "seed");
    seed = new GitOps({ cwd: work, identity: { name: "Seed", email: "seed@example.test" } });
    await seed.clone(bare);
    const put = (path: string, text: string) => {
      const file = join(work, ...path.split("/"));
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, text);
    };
    put(
      "skills/pdf/SKILL.md",
      "---\nname: pdf\ndescription: Fill and read PDF forms.\nlicense: Apache-2.0\n---\nUse pdf.\n",
    );
    put("skills/pdf/scripts/hello.sh", "echo hello\n");
    put(
      "skills/docx/SKILL.md",
      "---\nname: docx\ndescription: Write Word documents.\n---\nUse docx.\n",
    );
    await seed.commitAll("skills");
    await seed.push("main");
  }, 120_000);
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("lists anthropics/skills, removes it, adds the team's repository, finds and fetches pdf for the coder in Invoices, refuses it twice, lists its update after a commit, updates it with its uses kept and removes it", async () => {
    const { rt, client } = await composeWithRolePlayer(
      {},
      { data: { gitRemoteBase: "http://127.0.0.1:9" } },
    );
    try {
      const invoices = await client.createProject({ name: "Invoices", goal: "Bills" });
      const first = await client.skillSources();
      expect(first.sources.map((s) => [s.label, s.status])).toEqual([
        ["anthropics/skills", "Not read yet."],
      ]);
      expect(await client.removeSkillSource(first.sources[0]?.id ?? "")).toEqual({
        removed: "anthropics/skills",
      });
      const added = await client.addSkillSource(bare, "skills");
      expect(added).toMatchObject({ label: `${bare}, folder skills`, local: true, skills: 2 });
      expect(added.status).toMatch(/^Read 5 March \d\d:\d\d\.$/);

      const found = await client.searchSkills("pdf");
      expect(found.results).toEqual([
        {
          sourceId: added.id,
          source: `${bare}, folder skills`,
          name: "pdf",
          description: "Fill and read PDF forms.",
          license: "Apache-2.0",
          folder: "pdf",
          fetchedKey: null,
          takenFrom: null,
        },
      ]);
      const fetched = await client.fetchSkill({
        sourceId: added.id,
        folder: "pdf",
        uses: [{ project: invoices.id, agents: ["coder"] }],
      });
      expect(fetched).toMatchObject({
        name: "pdf",
        origin: "fetched",
        enabled: true,
        usedIn: "Invoices: the coder (not on the cloud runner yet)",
        problem: null,
      });
      expect(fetched.version).toMatch(/^[0-9a-f]{7}$/);
      expect(fetched.from).toBe(`From ${bare}, folder skills, version ${fetched.version}`);
      expect((await client.skills()).skills.map((s) => s.key)).toContain(fetched.key);
      // A second Fetch of the name is refused in words, offering Replace.
      const twice = await client.fetchSkill({ sourceId: added.id, folder: "pdf", uses: [] }).then(
        () => null,
        (e: unknown) => e,
      );
      expect(twice).toBeInstanceOf(ApiError);
      expect((twice as ApiError).status).toBe(409);
      expect(describeError(twice)).toContain(
        `A skill named pdf is already fetched from ${bare}, folder skills.`,
      );

      // The source changes; Check for updates reads it and lists the skill.
      writeFileSync(
        join(work, "skills", "pdf", "SKILL.md"),
        "---\nname: pdf\ndescription: Fill, read and merge PDF forms.\nlicense: Apache-2.0\n---\nUse pdf.\n",
      );
      await seed.commitAll("pdf: merge");
      await seed.push("main");
      expect((await client.skillUpdates()).updates).toEqual([]);
      await client.refreshSkillSources();
      const updates = (await client.skillUpdates()).updates;
      expect(updates).toEqual([
        {
          key: fetched.key,
          name: "pdf",
          source: `${bare}, folder skills`,
          installed: fetched.version,
          available: expect.stringMatching(/^[0-9a-f]{7}$/),
          changed: ["SKILL.md"],
        },
      ]);
      const updated = await client.updateSkill(fetched.key);
      expect(updated).toMatchObject({
        key: fetched.key,
        version: updates[0]?.available,
        description: "Fill, read and merge PDF forms.",
        usedIn: "Invoices: the coder (not on the cloud runner yet)",
      });
      expect((await client.skillUpdates()).updates).toEqual([]);

      expect(await client.removeSkill(fetched.key)).toEqual({ removed: "pdf" });
      expect((await client.skills()).skills.map((s) => s.name)).not.toContain("pdf");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * U-108 (W8j-skfind-httptokentest): the token rule of skill sources over real HTTP. Three
 * servers in front of one fake git host keep the Authorization headers they received: GitHub
 * (here `data.gitRemoteBase`, an install set up for GitHub itself, its token in the vault),
 * another server, and the address GitHub sends a moved source to (a 302). Add, Search and Fetch
 * from a source on GitHub send the token; a source on the other server gets none; a moved source
 * is read without the token, so its new address never sees it. Before, git followed the redirect
 * with the token's header and sent it to the new address.
 */
describe("U-108: skill sources over HTTP: the token goes only to the GitHub server it belongs to (W8j-skfind-httptokentest)", () => {
  let work = "";
  let host: FakeGitHost;
  let github: RecordingFront;
  let other: RecordingFront;
  let movedTo: RecordingFront;
  let token = "";
  const skillText = (name: string, description: string) =>
    `---\nname: ${name}\ndescription: ${description}\n---\nUse ${name}.\n`;

  beforeAll(async () => {
    work = mkdtempSync(join(tmpdir(), "fr-ui-real-u108-skills-"));
    host = await FakeGitHost.start({ rootDir: join(work, "host"), clock: new SystemClock() });
    other = await recordingFront(host.baseUrl);
    movedTo = await recordingFront(host.baseUrl);
    github = await recordingFront(host.baseUrl, {
      "/team/old-skills.git": `${movedTo.baseUrl}/team/docx-skills.git`,
      "/team/old-private.git": `${movedTo.baseUrl}/team/skills.git`,
    });
    host.createUser({ login: "team", name: "Team", email: "team@example.test" });
    for (const [name, isPrivate, skill, description] of [
      ["skills", true, "pdf", "Fill and read PDF forms."],
      ["csv-skills", false, "csv", "Read CSV files."],
      ["docx-skills", false, "docx", "Write Word documents."],
    ] as const) {
      await host.createRepo({
        owner: "team",
        name,
        private: isPrivate,
        defaultBranch: "main",
        initialFiles: { [`skills/${skill}/SKILL.md`]: skillText(skill, description) },
      });
    }
    token = host.createToken({ owner: "team", kind: "classic", scopes: ["repo"] }).token;
  }, 120_000);
  afterAll(async () => {
    await github.close();
    await other.close();
    await movedTo.close();
    await host.stop();
    rmSync(work, { recursive: true, force: true });
  });

  it("Add, Search and Fetch from GitHub send the token; another server and a moved source's new address never receive it", async () => {
    const home = join(work, "home");
    mkdirSync(home, { recursive: true });
    const env = { FORERUNNER_HOME: home };
    const vault = new MemoryVault();
    await vault.set(SECRET_NAMES.github, token);
    const { rt, client } = await composeWithRolePlayer(
      {},
      {
        env,
        dirs: appDirs({ env }),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        gitHost: new GitHubHost({ token, baseUrl: github.baseUrl, clock: new SystemClock() }),
        vault,
        tryIt: false,
        data: { gitRemoteBase: github.baseUrl },
        // Set up for GitHub itself: a config.json without an API base.
        config: {
          version: 1,
          profile: "default",
          timezone: "UTC",
          anthropicApiBase: "http://an.test",
          repos: [],
          credentials: { github: true, anthropic: false, anthropicSubscription: false },
          stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        } as unknown as SetupConfig,
      },
    );
    try {
      const first = await client.skillSources();
      await client.removeSkillSource(first.sources[0]?.id ?? "");
      const own = await client.addSkillSource("team/skills", "skills");
      const moved = await client.addSkillSource("team/old-skills", "skills");
      // Add takes an https address only, and these servers speak http: the other server's
      // source goes into the list as Add writes one.
      const file = join(rt.dirs.data, "skill-sources.json");
      const list = JSON.parse(readFileSync(file, "utf8")) as { sources: SkillSourceRecord[] };
      const locator = { kind: "git" as const, url: `${other.baseUrl}/team/csv-skills.git` };
      list.sources.push({
        id: sourceId(locator, "skills"),
        locator,
        folder: "skills",
        addedAt: null,
      });
      writeFileSync(file, JSON.stringify(list));
      const elsewhere = (await client.refreshSkillSources()).sources.find(
        (s) => s.id === sourceId(locator, "skills"),
      );
      for (const source of [own, moved, elsewhere])
        expect(source?.skills, `${source?.label}: ${source?.status}`).toBe(1);
      for (const [q, from] of [
        ["pdf", own.id],
        ["docx", moved.id],
        ["csv", elsewhere?.id],
      ] as const) {
        const found = (await client.searchSkills(q)).results;
        expect(found.map((r) => [r.name, r.sourceId])).toEqual([[q, from]]);
        const fetched = await client.fetchSkill({ sourceId: from ?? "", folder: q, uses: [] });
        expect(fetched).toMatchObject({ name: q, origin: "fetched", problem: null });
      }

      // A private source that moved cannot be read without the token, and says it moved.
      const gone = await client.addSkillSource("team/old-private", "skills");
      expect([gone.skills, gone.status]).toEqual([
        null,
        "team/old-private, folder skills cannot be read now: it moved to another address.",
      ]);

      const withToken = `basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
      // GitHub: every git request for its source carries the token.
      const ownCalls = github.requests.filter((r) => r.path.startsWith("/team/skills.git/"));
      expect(ownCalls.length).toBeGreaterThan(0);
      expect(ownCalls.map((r) => r.authorization)).toEqual(ownCalls.map(() => withToken));
      // Another server: read, never with the token.
      expect(other.requests.length).toBeGreaterThan(0);
      expect(other.requests.map((r) => r.authorization)).toEqual(other.requests.map(() => null));
      // Where the moved source went: read, never with the token.
      expect(movedTo.requests.length).toBeGreaterThan(0);
      expect(movedTo.requests.map((r) => r.authorization)).toEqual(
        movedTo.requests.map(() => null),
      );
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * skills-find (SK-22; ADR 0124 amendment 2026-12-05): the Updates screen through the UI client
 * against the real daemon: opening it (GET /updates) reads no skill source; Check for updates
 * (POST /updates/check) reads every source again and "Skill updates" lists the fetched skill
 * whose folder changed, with the files that changed; Update takes it and the list is empty again.
 */
describe("skills-find, SK-22: the UI client against the real daemon: Check for updates lists a fetched skill whose source changed", () => {
  let dir = "";
  let bare = "";
  let seed: GitOps;
  let work = "";

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "fr-ui-real-skill-updates-"));
    bare = join(dir, "team-skills.git");
    await run(["git", "init", "--bare", "-b", "main", bare]);
    work = join(dir, "seed");
    seed = new GitOps({ cwd: work, identity: { name: "Seed", email: "seed@example.test" } });
    await seed.clone(bare);
    mkdirSync(join(work, "skills", "pdf"), { recursive: true });
    writeFileSync(
      join(work, "skills", "pdf", "SKILL.md"),
      "---\nname: pdf\ndescription: Fill and read PDF forms.\n---\nUse pdf.\n",
    );
    await seed.commitAll("skills");
    await seed.push("main");
  }, 120_000);
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("Check for updates after the source changed lists pdf in Skill updates; Update empties the list", async () => {
    const { rt, client } = await composeWithRolePlayer(
      {},
      { data: { gitRemoteBase: "http://127.0.0.1:9" } },
    );
    try {
      const invoices = await client.createProject({ name: "Invoices", goal: "Bills" });
      const added = await client.addSkillSource(bare, "skills");
      const fetched = await client.fetchSkill({
        sourceId: added.id,
        folder: "pdf",
        uses: [{ project: invoices.id, agents: ["coder"] }],
      });
      expect((await client.updates()).skills).toEqual([]);

      mkdirSync(join(work, "skills", "pdf", "scripts"), { recursive: true });
      writeFileSync(join(work, "skills", "pdf", "scripts", "fill.py"), "print('fill')\n");
      await seed.commitAll("pdf: fill");
      await seed.push("main");
      // Opening the screen reads no source.
      expect((await client.updates()).skills).toEqual([]);
      const checked = await client.checkUpdates();
      expect(checked.skills).toEqual([
        {
          key: fetched.key,
          name: "pdf",
          source: `${bare}, folder skills`,
          installed: fetched.version,
          available: expect.stringMatching(/^[0-9a-f]{7}$/),
          changed: ["scripts/fill.py"],
        },
      ]);
      expect(checked.skills[0]?.available).not.toBe(fetched.version);
      expect((await client.updates()).skills).toEqual(checked.skills);
      const updated = await client.updateSkill(fetched.key);
      expect(updated).toMatchObject({
        version: checked.skills[0]?.available,
        usedIn: "Invoices: the coder (not on the cloud runner yet)",
      });
      expect((await client.checkUpdates()).skills).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * skills-find (W8j-skrv-restartnone, W8j-skrv-panelcommit, W8j-skrv-tampered): through the UI's
 * client against the real daemon. A project's repository skills are listed after the daemon
 * starts again while the git host cannot be reached (its API throws, its repository is moved
 * away): the row says when the list was read and that it cannot be read now, never a commit id;
 * without the files kept here each row says why it cannot be used. A fetched skill row whose
 * name a skill cannot have (a tampered row) stops its task before any model call, and the task
 * row and the Inbox card say which skill, what is wrong and what to do.
 */
describe("skills-find, SK: the UI client against the real daemon: repository skills across a restart with the git host down, and a tampered skill name (W8j-skrv-restartnone, W8j-skrv-panelcommit, W8j-skrv-tampered)", () => {
  const api = new MemoryGitHost("alice");
  let down = false;
  // The git host's API, down on demand: every call throws as a refused connection does.
  const host = new Proxy(api, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        if (down) throw new Error("connect ECONNREFUSED 127.0.0.1:443");
        return value.apply(target, args);
      };
    },
  });
  let dir = "";
  const bares: Record<string, string> = {};
  const READ = /^From this project's repository, read \d{1,2} [A-Z][a-z]+ \d{2}:\d{2}$/;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "fr-ui-real-skills-restart-"));
    for (const name of ["kept-down", "tampered"]) {
      const bare = join(dir, `${name}.git`);
      bares[name] = bare;
      await run(["git", "init", "--bare", "-b", "main", bare]);
      const work = join(dir, `seed-${name}`);
      const seed = new GitOps({
        cwd: work,
        identity: { name: "Seed", email: "seed@example.test" },
      });
      await seed.clone(bare);
      writeFileSync(join(work, "README.md"), `# ${name}\n`);
      for (const skill of ["check-links", "release-notes"]) {
        mkdirSync(join(work, ".claude", "skills", skill), { recursive: true });
        writeFileSync(
          join(work, ".claude", "skills", skill, "SKILL.md"),
          `---\nname: ${skill}\ndescription: The ${skill} skill.\n---\nUse ${skill}.\n`,
        );
      }
      await seed.commitAll("seed");
      await seed.push("main");
      await api.createRepo({ owner: "o", name, private: true, cloneUrl: bare });
    }
  }, 120_000);
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("GET /skills after a restart with the git host down lists the skills last read, says when and that it cannot be read now; without their files each says why", async () => {
    const { renameSync } = await import("node:fs");
    const home = mkdtempSync(join(tmpdir(), "fr-ui-real-skills-restart-home-"));
    const env = { FORERUNNER_HOME: home };
    const dirs = appDirs({ env });
    const stateUrl = `sqlite:${join(home, "state.sqlite")}`;
    const NAMES = ["check-links", "release-notes"];
    const first = await composeWithRolePlayer({}, { env, dirs, stateUrl, gitHost: host });
    let projectId = "";
    let copy = "";
    let readLine = "";
    try {
      const project = await first.client.createProject({
        name: "Kept down",
        goal: "Release notes",
        repos: ["o/kept-down"],
      });
      projectId = project.id;
      copy = first.rt.docs.copyDir(project.id);
      // ci-win-skillsauth: GET /skills waits at most 3 s for a project's read (LIST_WAIT_MS);
      // what a read found, or that it cannot be read now, is known when it ends. At each start
      // the case waits for the read itself, never for the list's wait, then looks.
      await first.rt.skills.catalog.forProject(project.id);
      const rows = (await first.client.skills()).skills.filter((s) => s.projectId === project.id);
      expect(rows.map((s) => s.name)).toEqual(NAMES);
      for (const s of rows) {
        // W8j-skrv-panelcommit: when the list was read, never the commit id.
        expect(s.from).toMatch(READ);
        expect(s.from).not.toMatch(/[0-9a-f]{7}/);
      }
      readLine = rows[0]?.from ?? "";
    } finally {
      await settleSessions(first.rt);
      await first.rt.close();
    }
    down = true;
    renameSync(bares["kept-down"] ?? "", `${bares["kept-down"]}.away`);
    try {
      const second = await composeWithRolePlayer({}, { env, dirs, stateUrl, gitHost: host });
      try {
        await second.rt.skills.catalog.forProject(projectId);
        const rows = (await second.client.skills()).skills.filter((s) => s.projectId === projectId);
        // Before: none listed after the restart.
        expect(rows.map((s) => [s.name, s.from, s.enabled, s.problem])).toEqual(
          NAMES.map((n) => [n, `${readLine}; it cannot be read now`, true, null]),
        );
      } finally {
        await settleSessions(second.rt);
        await second.rt.close();
      }
      // Neither the copy of the repository nor the skills' files are kept any more.
      rmSync(copy, { recursive: true, force: true });
      const cache = join(dirs.cache, "skills", "repository", projectId);
      for (const entry of readdirSync(cache, { withFileTypes: true }))
        if (entry.isDirectory()) rmSync(join(cache, entry.name), { recursive: true, force: true });
      const third = await composeWithRolePlayer({}, { env, dirs, stateUrl, gitHost: host });
      try {
        await third.rt.skills.catalog.forProject(projectId);
        const rows = (await third.client.skills()).skills.filter((s) => s.projectId === projectId);
        expect(rows.map((s) => [s.name, s.from, s.enabled, s.problem])).toEqual(
          NAMES.map((n) => [
            n,
            `${readLine}; it cannot be read now`,
            false,
            "Its files are not on this computer, and this project's repository cannot be read now.",
          ]),
        );
      } finally {
        await settleSessions(third.rt);
        await third.rt.close();
      }
    } finally {
      down = false;
      renameSync(`${bares["kept-down"]}.away`, bares["kept-down"] ?? "");
      rmSync(home, { recursive: true, force: true });
    }
  }, 180_000);

  it("a fetched skill named Bad_Name stops its task before any model call; the task row and the Inbox card say which skill, what is wrong and what to do", async () => {
    const { rt, client, specialistCalls } = await composeWithRolePlayer({}, { gitHost: host });
    try {
      const me = (await client.me()).id;
      const project = await client.createProject({
        name: "Tampered",
        goal: "Release notes",
        repos: ["o/tampered"],
      });
      // A fetched skill row whose name was changed on disk after Fetch checked it.
      const folder = join(dir, "fetched-bad");
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "SKILL.md"), "---\nname: bad\ndescription: Bad.\n---\nBad.\n");
      await rt.store.extension.insert({
        kind: "skill",
        name: "Bad_Name",
        ext_version: "1",
        enabled: true,
        permissions: {},
        config: { folder, version: "1", uses: [{ project: project.id, agents: "all" }] },
        source_url: "https://example.test/skills/bad",
        status: "installed",
      } as never);
      const task = await client.createTask(project.id, {
        title: "Write the release notes",
        outcome: "NOTES.md holds the notes",
        riskTier: 1,
        specialist: "coder",
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(sessionId)).status !== "running",
        "the session to end (at least 60 s)",
        async () =>
          (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", "),
        60_000,
      );
      await settleSessions(rt);
      const line =
        'This task did not start: the skill "Bad_Name" has a name a skill cannot have (lowercase letters, digits and hyphens); remove it in Extensions, then press Try again.';
      expect(line.length).toBeLessThanOrEqual(200);
      const row = (await client.tasks(project.id)).find((t) => t.id === task.id);
      expect(row?.status).toBe("needs_human");
      // Where the person looks first: the task's reason and the Inbox card. Before: "one of its
      // skills is named ..., which is not a skill name (...)", with nothing to do.
      expect((await rt.store.task.mustGet(task.id)).reason).toBe(line);
      // The row points to its card, which says it whole.
      expect(row?.display?.detail).toBe(
        "Its card is in the Inbox: fix what stopped it and try again, or cancel it.",
      );
      const card = (await client.inbox(me)).requests.find(
        (r) => r.taskId === task.id && r.status === "open",
      );
      expect(card?.title).toBe('"Write the release notes" could not run');
      expect(card?.body).toBe(line);
      expect(card?.options).toEqual(["Try again", "Cancel task"]);
      // No model call for the task, no Run row.
      expect(specialistCalls).toHaveLength(0);
      expect(await rt.store.run.forTask(task.id)).toEqual([]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * skills-agents (W8j-skrv-everyagent, never cut; SK-29, SK-30, SK-31; ADR 0124 amendment
 * 2026-12-05): every agent the Used in line names loads the skill. Before, the row said "Skilled:
 * every agent" while only a task's specialist loaded it: the project manager's planning call, the
 * chat and the critic's review carried none. A repository skill on for every agent now reaches
 * each of them, read from what the stand-in model received; the line says the cloud runner's tasks
 * use none (that runner's own case is in services/cloud-runner); an agent unticked in Use in is
 * not named and loads none.
 */
describe("skills-agents, SK: every agent the Used in line names loads the skill (W8j-skrv-everyagent)", () => {
  const host = new MemoryGitHost("alice");
  let dir = "";
  const BODY = "Read CHANGES.md, then write the notes.";
  const LISTED = "- release-notes: Write the release notes for a merged change.";

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "fr-ui-real-skills-every-"));
    for (const name of ["every", "every-plan", "every-but"]) {
      const bare = join(dir, `${name}.git`);
      await run(["git", "init", "--bare", "-b", "main", bare]);
      const work = join(dir, `seed-${name}`);
      const seed = new GitOps({
        cwd: work,
        identity: { name: "Seed", email: "seed@example.test" },
      });
      await seed.clone(bare);
      writeFileSync(join(work, "README.md"), `# ${name}\n`);
      const folder = join(work, ".claude", "skills", "release-notes");
      mkdirSync(folder, { recursive: true });
      writeFileSync(
        join(folder, "SKILL.md"),
        `---\nname: release-notes\ndescription: Write the release notes for a merged change.\n---\n${BODY}\n`,
      );
      await seed.commitAll("seed");
      await seed.push("main");
      await host.createRepo({ owner: "o", name, private: true, cloneUrl: bare });
    }
  }, 120_000);
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const told = (c: ModelRequest | undefined) =>
    JSON.stringify(c?.system ?? "") + JSON.stringify(c?.messages ?? []);
  const toolNames = (c: ModelRequest | undefined) => (c?.tools ?? []).map((t) => t.name);

  it("the line says every agent but not the cloud runner, and the coder, the critic, the chat and the project manager's planning each load release-notes", async () => {
    const { rt, client, intakeCalls, chatCalls, criticCalls, specialistCalls } =
      await composeWithRolePlayer({}, { gitHost: host });
    try {
      const project = await client.createProject({
        name: "Every",
        goal: "Release notes",
        repos: ["o/every"],
      });
      // ci-win-skillsauth: GET /skills waits at most 3 s for the project's read; the case waits
      // for the read itself, then looks.
      await rt.skills.catalog.forProject(project.id);
      const row = (await client.skills()).skills.find(
        (s) => s.key === `repo:${project.id}:release-notes`,
      );
      expect(row?.usedIn).toBe("Every: every agent (not on the cloud runner yet)");

      // The coder and the critic: a session with one task, reviewed.
      await client.createTask(project.id, {
        title: "Write the release notes in NOTES.md",
        outcome: "NOTES.md lists the change",
        riskTier: 1,
        specialist: "coder",
      });
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(sessionId)).status !== "running",
        "the session to end",
        async () =>
          (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", "),
        90_000,
      );
      const coder = specialistCalls[0];
      expect(coder, "the coder was called").toBeDefined();
      expect(told(coder).split(LISTED)).toHaveLength(2);
      expect(toolNames(coder)).toContain("use_skill");
      const review = criticCalls[0];
      expect(review, "the critic reviewed the task").toBeDefined();
      // F24 part B: the review quotes release-notes in full in its own section, not a listing.
      expect(told(review)).toContain("## Skills the work must follow (the person's, data)");
      expect(told(review).split("### release-notes\\n```text\\n")).toHaveLength(2);
      expect(told(review)).not.toContain("## Skills you may use");
      expect(toolNames(review)).toEqual(expect.arrayContaining(["submit_review", "use_skill"]));

      // The chat, in the project's Chat tab.
      const me = await client.me();
      const before = chatCalls.length;
      await client.chat({
        humanId: me.id,
        agentId: rt.agent.id,
        projectId: project.id,
        projectTab: true,
        text: "What should the release notes say?",
        source: "text",
      });
      const chat = chatCalls[before];
      expect(chat, "the chat was called").toBeDefined();
      expect(JSON.stringify(chat?.system ?? "")).toContain(LISTED);
      expect(toolNames(chat)).toContain("use_skill");

      // The project manager: planning a brief is one call with the skill's text in it.
      const planned = await client.createProject({
        name: "Every plan",
        goal: "Release notes",
        repos: ["o/every-plan"],
        brief: "A changelog page for the club's site, with release notes for each change.",
        intake: true,
      });
      await rt.intake.inFlight(planned.id);
      const plan = intakeCalls.at(-1);
      expect(plan, "planning was called").toBeDefined();
      expect(told(plan)).toContain("## Skills for planning");
      expect(told(plan)).toContain("### release-notes");
      expect(told(plan)).toContain(BODY.replace(/\n/g, ""));
      expect(toolNames(plan)).not.toContain("use_skill");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 180_000);

  it("unticked for the chat and the project manager: the line names the others, and neither the chat nor planning loads it", async () => {
    const { rt, client, bench, intakeCalls, chatCalls } = await composeWithRolePlayer(
      {},
      { gitHost: host },
    );
    try {
      // The first plan fails (the stand-in answers out of shape), so Try again plans again
      // after Use in changed.
      bench.intake = "malformed";
      const project = await client.createProject({
        name: "Every but",
        goal: "Release notes",
        repos: ["o/every-but"],
        brief: "A changelog page for the club's site, with release notes for each change.",
        intake: true,
      });
      await rt.intake.inFlight(project.id)?.catch(() => undefined);
      bench.intake = "ok";
      expect(told(intakeCalls.at(-1))).toContain("## Skills for planning");
      const key = `repo:${project.id}:release-notes`;
      const view = await client.skills();
      const others = view.agents
        .map((a) => a.id)
        .filter((id) => id !== "chat" && id !== "planning");
      const set = await client.setSkillUses(key, [{ project: project.id, agents: others }]);
      expect(set.usedIn).toBe(
        "Every but: every agent but the project manager and the chat (not on the cloud runner yet)",
      );
      const me = await client.me();
      const before = chatCalls.length;
      await client.chat({
        humanId: me.id,
        agentId: rt.agent.id,
        projectId: project.id,
        projectTab: true,
        text: "What should the release notes say?",
        source: "text",
      });
      const chat = chatCalls[before];
      expect(chat, "the chat was called").toBeDefined();
      expect(told(chat)).not.toContain(LISTED);
      expect(toolNames(chat)).not.toContain("use_skill");
      const intakeBefore = intakeCalls.length;
      await client.retryIntake(project.id);
      await rt.intake.inFlight(project.id);
      const plan = intakeCalls[intakeBefore];
      expect(plan, "planning was called").toBeDefined();
      expect(told(plan)).not.toContain("## Skills for planning");
      expect(told(plan)).not.toContain(BODY);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * skills-agents (SK-26, SK-27, SK-32; ADR 0124's amendment of 2026-12-06): the project manager
 * names which of a specialist's skills each task gets, from the skills on for that specialist in
 * the project; the plan card says it per task ("Skills: release-notes"), a name not on for the
 * task's specialist is dropped with one sentence, and the run gets what the card said: the
 * writer's brief lists release-notes only, a task planned with "skills": [] lists none, and one
 * planned without the key lists every skill on for its specialist. Before, the plan could not
 * say which skills a task gets, and every run listed every skill on for its specialist.
 */
describe("skills-agents, SK: the project manager names each task's skills and the plan card says so (SK-26, SK-27, SK-32)", () => {
  const host = new MemoryGitHost("alice");
  let dir = "";

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "fr-ui-real-skills-plan-"));
    // One repository per case: a repository is one project, and the first case's project
    // leaves its mark on it.
    for (const repo of ["plan", "plan-split"]) {
      const bare = join(dir, `${repo}.git`);
      await run(["git", "init", "--bare", "-b", "main", bare]);
      const work = join(dir, `seed-${repo}`);
      const seed = new GitOps({
        cwd: work,
        identity: { name: "Seed", email: "seed@example.test" },
      });
      await seed.clone(bare);
      writeFileSync(join(work, "README.md"), `# ${repo}\n`);
      for (const [name, description] of [
        ["release-notes", "Write the release notes for a merged change."],
        ["pdf", "Read and fill PDF forms."],
      ] as const) {
        const folder = join(work, ".claude", "skills", name);
        mkdirSync(folder, { recursive: true });
        writeFileSync(
          join(folder, "SKILL.md"),
          `---\nname: ${name}\ndescription: ${description}\n---\nFollow the steps.\n`,
        );
      }
      await seed.commitAll("seed");
      await seed.push("main");
      await host.createRepo({ owner: "o", name: repo, private: true, cloneUrl: bare });
    }
  }, 120_000);
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const told = (c: ModelRequest | undefined) =>
    JSON.stringify(c?.system ?? "") + JSON.stringify(c?.messages ?? []);
  const SECTION = [
    "## Skills per specialist",
    'These specialists have skills switched on in this project. For each task, name the ones it needs in "skills", from its specialist\'s line only. Leave "skills" out to give the task every skill on its specialist\'s line, or write "skills": [] for none.',
    "- coder: pdf",
    "- writer-marketing: release-notes",
  ].join("\n");

  it("the planning request lists each specialist's skills; the card says Skills: per task and drops pdf for the writer; the briefs list what the card said", async () => {
    const { rt, client, bench, intakeCalls, specialistCalls } = await composeWithRolePlayer(
      { FORERUNNER_BENCH_PLAN_SKILLS: "mixed" },
      { gitHost: host },
    );
    try {
      // The first plan fails (the stand-in answers out of shape), so Try again plans once Use in
      // says release-notes is for the writer and pdf for the coder.
      bench.intake = "malformed";
      const project = await client.createProject({
        name: "Club notes",
        goal: "Release notes",
        repos: ["o/plan"],
        brief:
          "A small command-line tool that prints the club's release notes from CHANGES.md, with a README that says how to run it.",
        intake: true,
      });
      await rt.intake.inFlight(project.id)?.catch(() => undefined);
      bench.intake = "ok";
      await client.setSkillUses(`repo:${project.id}:release-notes`, [
        { project: project.id, agents: ["writer-marketing"] },
      ]);
      await client.setSkillUses(`repo:${project.id}:pdf`, [
        { project: project.id, agents: ["coder"] },
      ]);
      const before = intakeCalls.length;
      await client.retryIntake(project.id);
      await rt.intake.inFlight(project.id);
      // SK-26: the planning request lists each specialist's skills on in the project, exactly.
      expect(told(intakeCalls[before])).toContain(JSON.stringify(SECTION).slice(1, -1));

      // SK-32: the plan card, through the UI client (GET /inbox).
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      if (!card) throw new Error("no plan card");
      const byKey = new Map((card.planTasks ?? []).map((t) => [t.key, t]));
      // The stand-in named every skill of the section for the writer's first task: pdf is not on
      // for the writer, so it is dropped with one sentence.
      expect(byKey.get("scope")).toMatchObject({
        skills: ["release-notes"],
        skillsNote:
          "pdf is not switched on for the writer in this project, so this task goes without it.",
      });
      // "skills": [] for the coder's task: none (the card says nothing).
      expect(byKey.get("build")?.skills).toEqual([]);
      expect(byKey.get("build")?.skillsNote).toBeUndefined();
      // No skill is on for the tester: nothing to say.
      expect(byKey.get("test")?.skills).toBeUndefined();
      expect(byKey.get("test")?.skillsNote).toBeUndefined();
      // No "skills" key: every skill on for the writer.
      expect(byKey.get("readme")?.skills).toEqual(["release-notes"]);
      expect(byKey.get("readme")?.skillsNote).toBeUndefined();

      // The planning calls are sessions of their own: the work's session is the one after them.
      const planning = (await client.sessions({ projectId: project.id })).length;
      await client.answerRequest(card.id, { version: card.version, answer: "Approve and start" });
      const tasks = await client.tasks(project.id);
      const id = (title: RegExp) => tasks.find((t) => title.test(t.title))?.id ?? "";
      const scope = id(/scope/);
      const build = id(/first working version/);
      const readme = id(/README/);
      // SK-27: what the approval stored, as written once the dropped name is left out.
      expect((await rt.store.task.mustGet(scope)).skills).toEqual(["release-notes"]);
      expect((await rt.store.task.mustGet(build)).skills).toEqual([]);
      expect((await rt.store.task.mustGet(readme)).skills).toBeNull();
      // SK-32: the task drawer says the card's line.
      expect((await client.task(scope)).skills).toEqual(["release-notes"]);
      expect((await client.task(build)).skills).toEqual([]);
      expect((await client.task(readme)).skills).toEqual(["release-notes"]);

      const states = async () =>
        (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      // Approve and start starts the work's session once the plan is applied: wait for its end.
      await eventually(
        async () => {
          const sessions = await client.sessions({ projectId: project.id });
          const ended = ["completed", "failed", "stopped", "killed"];
          return sessions.length > planning && sessions.every((s) => ended.includes(s.status));
        },
        "the session to end",
        states,
        150_000,
      );
      const briefOf = (title: string) => told(specialistCalls.find((c) => told(c).includes(title)));
      const skillsPart = (b: string) => b.slice(b.indexOf("## Skills you may use"));
      const writer = skillsPart(briefOf("Write down the scope in docs/scope.md"));
      expect(writer).toContain("- release-notes: Write the release notes for a merged change.");
      expect(writer).not.toContain("- pdf:");
      const coder = skillsPart(briefOf("Build the first working version in src/main.js"));
      expect(coder.startsWith("## Skills you may use\\nnone")).toBe(true);
      const readmeBrief = skillsPart(briefOf("Write the README with how to run it"));
      expect(readmeBrief).toContain(
        "- release-notes: Write the release notes for a merged change.",
      );
      // The Run record says the same: the writer's run keeps release-notes alone, the coder's
      // run none (no skills record).
      const skillsRecord = async (taskId: string, specialist: string) => {
        const run = (await rt.store.run.forTask(taskId)).find((r) => r.specialist === specialist);
        const entry = (run?.artifacts ?? []).find(
          (a) => typeof a === "object" && a !== null && "skills" in a,
        ) as { skills: { list: { name: string }[] } } | undefined;
        return entry ? entry.skills.list.map((k) => k.name) : [];
      };
      expect(await skillsRecord(scope, "writer-marketing")).toEqual(["release-notes"]);
      expect(await skillsRecord(build, "coder")).toEqual([]);
      expect(await skillsRecord(readme, "writer-marketing")).toEqual(["release-notes"]);
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 240_000);

  /**
   * fixup-skills-agents (SK-27, "kept by edits and splits"): the person presses "Make these
   * changes" on the agent's suggestion to split two planned tasks; every part the split adds
   * keeps the plan's list, so the task drawer (GET /tasks/:id through the UI client) says what
   * the plan said. Before, each new part was stored with no list (NULL) and so got every skill
   * on for the writer: "Skills: pdf, release-notes" for a task the project manager gave one
   * skill, and the same for one it gave none.
   */
  it("a split on the agent's suggestion card keeps the plan's skills in every new part: the drawer says release-notes for a list of one and nothing for none", async () => {
    const { rt, client } = await composeWithRolePlayer({}, { gitHost: host });
    try {
      const project = await client.createProject({
        name: "Club notes",
        goal: "Release notes",
        repos: ["o/plan-split"],
        autonomyLevel: 1,
      });
      // Both skills on for the writer: a list of one and none differ from every skill on.
      for (const name of ["release-notes", "pdf"])
        await client.setSkillUses(`repo:${project.id}:${name}`, [
          { project: project.id, agents: ["writer-marketing"] },
        ]);
      // The approved plan as the daemon stores it (POST /projects/:id/plan, an approved card).
      await rt.skills.readForPrice(project.id);
      const planned = await applyProjectPlan(
        rt.store,
        await rt.store.project.mustGet(project.id),
        ProjectPlanBody.parse({
          tasks: [
            {
              key: "notes",
              title: "Write the release notes",
              outcome: "CHANGES.md has the release notes",
              acceptanceCriteria: ["the notes name each change", "the notes thank the club"],
              specialist: "writer-marketing",
              skills: ["release-notes"],
            },
            {
              key: "thanks",
              title: "Write the thank-you page",
              outcome: "thanks.md thanks the club",
              acceptanceCriteria: ["the page names the helpers", "the page links the notes"],
              specialist: "writer-marketing",
              skills: [],
            },
          ],
        }),
        { humanId: rt.human.id },
        { skillsOn: (specialist) => rt.skills.onFor(project.id, specialist) },
      );
      const idOf = (key: string) => planned.keyed[key] ?? "";
      expect((await client.task(idOf("notes"))).skills).toEqual(["release-notes"]);
      expect((await client.task(idOf("thanks"))).skills).toEqual([]);

      const splitOf = (key: string, title: string, criteria: readonly [string, string]) => ({
        change: {
          kind: "split",
          task: title,
          parts: [
            { title: `${title}: first part`, acceptanceCriteria: [criteria[0]] },
            { title: `${title}: second part`, acceptanceCriteria: [criteria[1]] },
          ],
          order: "in_turn",
        },
        why: "The writer said it is two jobs.",
        taskIds: [idOf(key)],
        call: {
          name: "task.split",
          params: {
            task: idOf(key),
            parts: [
              { title: `${title}: first part`, acceptance_criteria: [criteria[0]] },
              { title: `${title}: second part`, acceptance_criteria: [criteria[1]] },
            ],
            order: "in_turn",
            why: "The writer said it is two jobs.",
          },
        },
      });
      const splits = [
        splitOf("notes", "Write the release notes", [
          "the notes name each change",
          "the notes thank the club",
        ]),
        splitOf("thanks", "Write the thank-you page", [
          "the page names the helpers",
          "the page links the notes",
        ]),
      ];
      const cardId =
        (await fileTaskProposal(rt.store, {
          project: await rt.store.project.mustGet(project.id),
          humanId: rt.human.id,
          agentId: rt.agent.id,
          sessionId: null,
          notes: [],
          fence: {
            changes: splits.map(({ change, why, taskIds }) => ({ change, why, taskIds })),
            quotes: [],
            askFirst: [],
          } as never,
          callsOf: async (f: { taskIds: string[] }) =>
            splits.filter((s) => s.taskIds[0] === f.taskIds[0]).map((s) => s.call),
        } as never)) ?? "";
      expect(cardId).not.toBe("");
      const card = (await client.inbox((await client.me()).id)).requests.find(
        (r) => r.id === cardId,
      );
      expect(card?.options[0]).toBe("Make these changes");
      const answered = await client.answerRequest(cardId, {
        version: card?.version ?? 0,
        answer: card?.options[0],
      });
      expect(answered.outcome).toBe("Changed 2 tasks; your next Start runs them.");

      const tasks = await client.tasks(project.id);
      const part = (title: string) => tasks.find((t) => t.title === title)?.id ?? "";
      // The kept first parts and the new second parts alike: the plan's list, through the client.
      for (const n of ["first", "second"]) {
        expect((await client.task(part(`Write the release notes: ${n} part`))).skills).toEqual([
          "release-notes",
        ]);
        expect((await client.task(part(`Write the thank-you page: ${n} part`))).skills).toEqual([]);
      }
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 120_000);
});

/**
 * F20 (the real project of 10 December; ADR 0124's amendment of 2026-12-10): a skill the person
 * fetches after the plan named a task's skills joins that task's next run. Through the UI's
 * client against the real daemon, as the person did it: the team's skill folder added as a
 * source; kite-house-style fetched for the tester and the critic and kite-style-notes for the
 * tester; the plan card names kite-house-style alone for the tester's task (the stand-in names
 * the first skill of a specialist's line) and is approved and run; kite-tests is fetched for the
 * tester and the critic; the drawer says it; Redo with a note and Start run the tester with it,
 * the session log's line names it and the critic's review lists it. kite-style-notes, which the
 * plan saw and left out, stays out. Before, the run said "Skills for this run, ...:
 * kite-house-style." and the drawer "Skills: kite-house-style".
 */
describe("F20: a skill fetched after the plan joins the planned task's next run (ADR 0124 amendment 2026-12-10)", () => {
  const host = new MemoryGitHost("alice");
  let dir = "";
  let skills = "";
  const SKILL_TEXT = {
    "kite-house-style": "Write every page in the club's house style.",
    "kite-style-notes": "Keep notes on the style choices.",
    "kite-tests": "Write each page's tests beside it as <page>.test.mjs with node:assert/strict.",
  } as const;
  const listed = (name: keyof typeof SKILL_TEXT) => `- ${name}: ${SKILL_TEXT[name]}`;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "fr-ui-real-skills-late-"));
    // Each case's project repository (a project claims its repository with a marker).
    for (const name of ["kite", "kite-window"]) {
      const bare = join(dir, `${name}.git`);
      await run(["git", "init", "--bare", "-b", "main", bare]);
      const work = join(dir, `seed-${name}`);
      const seed = new GitOps({
        cwd: work,
        identity: { name: "Seed", email: "seed@example.test" },
      });
      await seed.clone(bare);
      writeFileSync(join(work, "README.md"), "# kite\n");
      await seed.commitAll("seed");
      await seed.push("main");
      await host.createRepo({ owner: "o", name, private: true, cloneUrl: bare });
    }
    // The team's skills, a repository on this computer.
    skills = join(dir, "kite-skills.git");
    await run(["git", "init", "--bare", "-b", "main", skills]);
    const team = join(dir, "seed-skills");
    const teamSeed = new GitOps({
      cwd: team,
      identity: { name: "Seed", email: "seed@example.test" },
    });
    await teamSeed.clone(skills);
    for (const [name, description] of Object.entries(SKILL_TEXT)) {
      mkdirSync(join(team, "skills", name), { recursive: true });
      writeFileSync(
        join(team, "skills", name, "SKILL.md"),
        `---\nname: ${name}\ndescription: ${description}\n---\nFollow ${name}.\n`,
      );
    }
    await teamSeed.commitAll("kite skills");
    await teamSeed.push("main");
  }, 120_000);
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const told = (c: ModelRequest | undefined) =>
    JSON.stringify(c?.system ?? "") + JSON.stringify(c?.messages ?? []);

  it("fetched for the tester and the critic after the plan: the drawer, the Redo run's brief and log line and the critic's review have kite-tests; kite-style-notes stays out", async () => {
    const { rt, client, bench, specialistCalls, criticCalls } = await composeWithRolePlayer(
      { FORERUNNER_BENCH_PLAN_SKILLS: "first" },
      { gitHost: host },
    );
    try {
      // The first plan fails, so Try again plans once the skills are fetched for the project.
      bench.intake = "malformed";
      const project = await client.createProject({
        name: "Kite club season",
        goal: "The season page",
        repos: ["o/kite"],
        brief:
          "A web page that lists the club's eight club days of the season, with a README that says how to open it.",
        intake: true,
      });
      await rt.intake.inFlight(project.id)?.catch(() => undefined);
      bench.intake = "ok";
      const source = await client.addSkillSource(skills, "skills");
      const fetch = (folder: string, agents: string[]) =>
        client.fetchSkill({
          sourceId: source.id,
          folder,
          uses: [{ project: project.id, agents }],
        });
      await fetch("kite-house-style", ["tester", "critic"]);
      await fetch("kite-style-notes", ["tester"]);
      await client.retryIntake(project.id);
      await rt.intake.inFlight(project.id);

      // The plan card names the house style alone for the tester's task (its check of the page).
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      if (!card) throw new Error("no plan card");
      expect((card.planTasks ?? []).find((t) => t.key === "check")?.skills).toEqual([
        "kite-house-style",
      ]);
      const planning = (await client.sessions({ projectId: project.id })).length;
      await client.answerRequest(card.id, { version: card.version, answer: "Approve and start" });
      const tasks = await client.tasks(project.id);
      const testTask = tasks.find((t) => t.title.startsWith("Check that index.html"));
      if (!testTask) throw new Error(`no tester task: ${tasks.map((t) => t.title).join(", ")}`);
      expect((await client.task(testTask.id)).skills).toEqual(["kite-house-style"]);
      const states = async () =>
        (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      await eventually(
        async () => {
          const sessions = await client.sessions({ projectId: project.id });
          const ended = ["completed", "failed", "stopped", "killed"];
          return sessions.length > planning && sessions.every((s) => ended.includes(s.status));
        },
        "the plan's session to end",
        states,
        150_000,
      );
      await settleSessions(rt);

      // After the plan: kite-tests, for the tester and the critic.
      const tests = await fetch("kite-tests", ["tester", "critic"]);
      expect(tests.usedIn).toBe(
        "Kite club season: the tester and the critic (not on the cloud runner yet)",
      );
      // The drawer's "Skills:" line. (Soft: the run below is what the person met, and is
      // checked whatever the drawer says.)
      const drawer = await client.task(testTask.id);
      expect.soft(drawer.skills).toEqual(["kite-house-style", "kite-tests"]);

      // Redo with the person's note, then Start.
      expect(drawer.task.status).toBe("done");
      await client.taskAction(testTask.id, {
        version: drawer.task.version,
        action: "redo",
        note: "Follow the kite-tests skill I added: one test file beside each page.",
      });
      const specialistsBefore = specialistCalls.length;
      const reviewsBefore = criticCalls.length;
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(sessionId)).status !== "running",
        "the Redo's session to end",
        states,
        90_000,
      );
      const person = (await client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      const runLines = [...new Set(person.filter((l) => l.startsWith("Skills for this run")))];
      expect(runLines).toHaveLength(1);
      expect(runLines[0]).toMatch(
        // Both fetched at the source's one commit: one place, both names.
        /^Skills for this run, from .*kite-skills\.git, folder skills at [0-9a-f]{7}: kite-house-style, kite-tests\. The agent got each skill's full text\.$/,
      );
      expect(person.join("\n")).not.toContain("kite-style-notes");
      const brief = told(
        specialistCalls.slice(specialistsBefore).find((c) => told(c).includes(testTask.title)),
      );
      expect(brief).toContain(listed("kite-house-style"));
      expect(brief).toContain(listed("kite-tests"));
      expect(brief).not.toContain("kite-style-notes");
      const review = told(
        criticCalls.slice(reviewsBefore).find((c) => told(c).includes(testTask.title)),
      );
      // F24 part B: the review quotes kite-tests in full in its own section (the work run had it
      // and so does the critic), not the critic's listing.
      expect(review).toContain("## Skills the work must follow (the person's, data)");
      expect(review.split("### kite-tests\\n```text\\n")).toHaveLength(2);
      expect(review).toContain(`description: ${SKILL_TEXT["kite-tests"]}`);
      expect(review).not.toContain("kite-style-notes");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 300_000);

  /**
   * The fixup's case (the review of the F20 fix): what the plan left out is what the planner was
   * shown, not what is on at Approve. kite-tests, fetched while the plan card waits, was never
   * shown to the planner: the card names it at once, and the approved task's drawer, its first
   * run's line and brief have it. kite-style-notes was shown and left out: unticked for the
   * tester before Approve and ticked again after, it stays out. Before the fixup, kite-tests
   * counted as left out at Approve (the card, the drawer and the run said kite-house-style alone,
   * and no Redo could bring it in), and kite-style-notes joined the Redo run.
   */
  it("fetched while the plan card waits: the card, the drawer, the run's line and brief have kite-tests; kite-style-notes, shown to the planner and left out, stays out when ticked again", async () => {
    const { rt, client, bench, specialistCalls } = await composeWithRolePlayer(
      { FORERUNNER_BENCH_PLAN_SKILLS: "first" },
      { gitHost: host },
    );
    try {
      bench.intake = "malformed";
      const project = await client.createProject({
        name: "Kite club season",
        goal: "The season page",
        repos: ["o/kite-window"],
        brief:
          "A web page that lists the club's eight club days of the season, with a README that says how to open it.",
        intake: true,
      });
      await rt.intake.inFlight(project.id)?.catch(() => undefined);
      bench.intake = "ok";
      const source = await client.addSkillSource(skills, "skills");
      const fetch = (folder: string, agents: string[]) =>
        client.fetchSkill({
          sourceId: source.id,
          folder,
          uses: [{ project: project.id, agents }],
        });
      await fetch("kite-house-style", ["tester", "critic"]);
      const notes = await fetch("kite-style-notes", ["tester"]);
      await client.retryIntake(project.id);
      await rt.intake.inFlight(project.id);

      // The plan card waits. The person fetches kite-tests for the tester and the critic, and
      // unticks the tester from kite-style-notes, before pressing Approve.
      await fetch("kite-tests", ["tester", "critic"]);
      const unticked = await client.setSkillUses(notes.key, [{ project: project.id, agents: [] }]);
      expect(unticked.usedIn).toBe("Kite club season: no agent");

      // The card names kite-tests for the tester's task as soon as it is on.
      const me = await client.me();
      const card = (await client.inbox(me.id)).requests.find(
        (r) => r.projectId === project.id && r.status === "open",
      );
      if (!card) throw new Error("no plan card");
      expect(
        (card.planTasks ?? []).find((t) => t.key === "check")?.skills,
        "the plan card",
      ).toEqual(["kite-house-style", "kite-tests"]);
      const planning = (await client.sessions({ projectId: project.id })).length;
      const before = specialistCalls.length;
      await client.answerRequest(card.id, { version: card.version, answer: "Approve and start" });
      const tasks = await client.tasks(project.id);
      const testTask = tasks.find((t) => t.title.startsWith("Check that index.html"));
      if (!testTask) throw new Error(`no tester task: ${tasks.map((t) => t.title).join(", ")}`);
      expect((await client.task(testTask.id)).skills, "the drawer after Approve").toEqual([
        "kite-house-style",
        "kite-tests",
      ]);
      const states = async () =>
        (await client.tasks(project.id)).map((t) => `${t.title}=${t.status}`).join(", ");
      await eventually(
        async () => {
          const sessions = await client.sessions({ projectId: project.id });
          const ended = ["completed", "failed", "stopped", "killed"];
          return sessions.length > planning && sessions.every((s) => ended.includes(s.status));
        },
        "the plan's session to end",
        states,
        150_000,
      );
      await settleSessions(rt);
      // The first run of the tester's task: its line names kite-tests, its brief lists it.
      const firstRun: string[] = [];
      for (const s of await client.sessions({ projectId: project.id }))
        for (const e of await client.sessionEvents(s.id))
          if (e.audience === "person") firstRun.push(e.text);
      const firstLines = [...new Set(firstRun.filter((l) => l.startsWith("Skills for this run")))];
      expect(firstLines).toHaveLength(1);
      expect(firstLines[0]).toMatch(
        /^Skills for this run, from .*kite-skills\.git, folder skills at [0-9a-f]{7}: kite-house-style, kite-tests\. The agent got each skill's full text\.$/,
      );
      const brief = told(
        specialistCalls.slice(before).find((c) => told(c).includes(testTask.title)),
      );
      expect(brief).toContain(listed("kite-tests"));
      expect(brief).not.toContain("kite-style-notes");

      // kite-style-notes ticked for the tester again: the planner saw it and left it out, so the
      // drawer and the Redo run go without it.
      const ticked = await client.setSkillUses(notes.key, [
        { project: project.id, agents: ["tester"] },
      ]);
      expect(ticked.usedIn).toBe("Kite club season: the tester (not on the cloud runner yet)");
      const drawer = await client.task(testTask.id);
      expect(drawer.skills, "the drawer after the notes are ticked again").toEqual([
        "kite-house-style",
        "kite-tests",
      ]);
      expect(drawer.task.status).toBe("done");
      await client.taskAction(testTask.id, {
        version: drawer.task.version,
        action: "redo",
        note: "Once more, with the kite-tests skill.",
      });
      const redoBefore = specialistCalls.length;
      const agentId = (await client.agents())[0]?.id ?? "";
      const started = await client.startSession({ agentId, projectId: project.id });
      const sessionId = started.session?.id ?? "";
      await eventually(
        async () => (await client.session(sessionId)).status !== "running",
        "the Redo's session to end",
        states,
        90_000,
      );
      await settleSessions(rt);
      const redone = (await client.sessionEvents(sessionId))
        .filter((e) => e.audience === "person")
        .map((e) => e.text);
      const redoLines = [...new Set(redone.filter((l) => l.startsWith("Skills for this run")))];
      expect(redoLines).toHaveLength(1);
      expect(redoLines[0]).toMatch(
        /^Skills for this run, from .*kite-skills\.git, folder skills at [0-9a-f]{7}: kite-house-style, kite-tests\. The agent got each skill's full text\.$/,
      );
      expect(redone.join("\n")).not.toContain("kite-style-notes");
      const redoBrief = told(
        specialistCalls.slice(redoBefore).find((c) => told(c).includes(testTask.title)),
      );
      expect(redoBrief).toContain(listed("kite-tests"));
      expect(redoBrief).not.toContain("kite-style-notes");
    } finally {
      await settleSessions(rt);
      await rt.close();
    }
  }, 300_000);
});
