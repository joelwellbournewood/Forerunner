// @vitest-environment node
import { cpSync, existsSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, run } from "@forerunner/platform";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, describe, expect, it } from "vitest";
import { GitOps } from "../../../packages/capabilities/src/githost/git.ts";
import { MemoryGitHost } from "../../../packages/capabilities/src/githost/memory.ts";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import { composeWithRolePlayer, eventually } from "./real-daemon-harness.ts";

/**
 * The UI's own client against the real daemon (U-008 in docs/status/UPDATE-LOG.md).
 *
 * Here: Forerunner (or the computer) dies in the middle of a run, with nothing closed (ADR 0131).
 * The home is copied while the run waits for its next model call, and Forerunner opens on the copy
 * (in the home's place): the database and the folders are what a crash leaves at that moment.
 */
describe("Forerunner dies while an agent writes, and opens again (ADR 0131, the walk of 2026-12-23)", () => {
  const homes: string[] = [];
  afterAll(() => removeHomes(homes));

  it.each([
    { name: "a project in a folder", github: false },
    { name: "a GitHub project", github: true },
  ])(
    "$name: the page says what was half done and names the files; the next run goes on from them",
    async ({ github }) => {
      const home = mkdtempSync(join(tmpdir(), "fr-ui-real-crash-"));
      const copy = mkdtempSync(join(tmpdir(), "fr-ui-real-crash-copy-"));
      homes.push(home, copy, `${copy}-ended`);
      const gitHost = new MemoryGitHost("alice");
      if (github) {
        const host = mkdtempSync(join(tmpdir(), "fr-ui-real-crash-host-"));
        homes.push(host);
        const bare = join(host, "site.git");
        await run(["git", "init", "--bare", "-b", "main", bare]);
        const identity = { name: "Seed", email: "seed@example.test" };
        const seed = new GitOps({ cwd: join(host, "seed"), identity });
        await seed.clone(bare);
        writeFileSync(join(host, "seed", "README.md"), "# site\n");
        await seed.commitAll("seed");
        await seed.push("main");
        await gitHost.createRepo({ owner: "o", name: "site", private: true, cloneUrl: bare });
      }
      const over = (at: string) => ({
        env: { FORERUNNER_HOME: at },
        dirs: appDirs({ env: { FORERUNNER_HOME: at } }),
        stateUrl: `sqlite:${join(at, "state.sqlite")}`,
        vault: new MemoryVault(),
        gitHost,
        tryIt: false as const,
      });

      const first = await composeWithRolePlayer({}, over(home));
      let projectId = "";
      let taskId = "";
      let sessionId = "";
      try {
        // The agent writes its page; its next call never gets an answer.
        let waits: () => void = () => undefined;
        const written = new Promise<void>((r) => {
          waits = r;
        });
        const plain = first.provider.stream.bind(first.provider);
        first.provider.stream = (req) => {
          const answers = plain(req);
          if (
            detectRole(req).role !== "specialist" ||
            !JSON.stringify(req.messages).includes("write_file")
          )
            return answers;
          waits();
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
        const project = await first.client.createProject({
          name: "Garden club",
          goal: "Pages",
          ...(github ? { repos: ["o/site"] } : {}),
        });
        projectId = project.id;
        const page = await first.client.createTask(projectId, {
          title: "Contact page in contact.html",
          outcome: "contact.html says how to reach the club",
          riskTier: 1,
          specialist: "coder",
        });
        taskId = page.id;
        const started = await first.client.startSession({ agentId: first.rt.agent.id, projectId });
        sessionId = started.session?.id ?? "";
        await written;
        const dir = join(first.rt.dirs.worktrees, taskId);
        if (github) {
          // A run's note in the folder that stays on this computer.
          expect(existsSync(join(dir, "Local only"))).toBe(true);
          writeFileSync(join(dir, "Local only", "plan.txt"), "written before the crash\n");
        }
        // Every booking of the first call is in the database before the copy is taken.
        await eventually(
          async () => (await first.rt.store.costLedger.sum({ sessionId })).entries > 0,
          "the first call's cost",
          async () => "",
        );
        cpSync(home, copy, { recursive: true, verbatimSymlinks: true });
      } finally {
        if (sessionId) await first.client.stopSession(sessionId, "the case is over");
        await settleSessions(first.rt);
        await first.rt.close();
      }
      renameSync(home, `${copy}-ended`);
      renameSync(copy, home);

      const second = await composeWithRolePlayer({}, over(home));
      try {
        const { client, rt } = second;
        const session = await client.session(sessionId);
        expect(session.summary).toBe(
          'Interrupted: Forerunner closed while this session ran. "Contact page in contact.html" is ready again: its work so far is kept.',
        );
        const log = (await client.sessionEvents(sessionId)).filter((e) => e.audience === "person");
        expect(log.at(-1)?.text).toMatch(
          /^Interrupted: Forerunner closed: 1 half done\. (Less than )?\$\d+\.\d{2}\.$/,
        );
        expect(log.map((e) => e.text).join("\n")).toContain("contact.html");
        const me = await client.me();
        const update = (await client.inbox(me.id)).messages.find((m) => m.action);
        expect(update?.body).toBe(
          'Your last session was interrupted when Forerunner closed. On Garden club, "Contact page in contact.html" is ready again: its work so far is kept.',
        );
        if (github)
          expect(
            readFileSync(
              join(rt.dirs.worktrees, "docs", projectId, "Local only", "plan.txt"),
              "utf8",
            ),
          ).toBe("written before the crash\n");

        const next = await client.startSession({
          agentId: rt.agent.id,
          projectId,
          continues: sessionId,
        });
        expect(next.result, JSON.stringify(next)).toBe("started");
        await settleSessions(rt);
        const brief = JSON.stringify(second.specialistCalls[0]?.messages ?? []);
        expect(brief).toContain("## Where the last run stopped");
        expect(brief).toContain('Files it changed: \\"contact.html\\"');
        expect((await client.task(taskId)).task.status).toBe("done");
        // The Inbox line is not left saying that it waits.
        expect((await client.inbox(me.id)).messages.find((m) => m.id === update?.id)?.body).toBe(
          'Your last session was interrupted when Forerunner closed. On Garden club, "Contact page in contact.html" is done now.',
        );
      } finally {
        await settleSessions(second.rt);
        await second.rt.close();
      }
    },
    120_000,
  );
});
