/**
 * Release scenario 10: two people, two Forerunners, one repository (w8-journey, wave 8:
 * W8-journey-1, -6, -7, W8c-left-26; the owner's D9 of 2026-11-09: "if multiple people will be
 * running it they will be using their own api and subscription and running it on their pc" and
 * "if 2 people are working on the same project they should be able to work seamlessly in the same
 * git").
 *
 * Two homes composed as `fr daemon` composes them, each on its own FORERUNNER_HOME with its own
 * SQLite store, vault, identity, install and GitHub login (`composeTwo`, apps/ui/test/
 * two-installs.ts), meet only on the stand-in GitHub over HTTP (users ada and bob, organisation
 * team, repository team/shared). Every action goes through the daemon routes the UI calls (the
 * UI's own client); the stores are read only to check that nothing of one person is in the other's.
 * Inside it: a restart of each home, and GitHub unreachable for Bob's home only.
 *
 * W8-journey-7 per person (fixup-w8-journey; amendment 12: "the credential policy, its grants and
 * the ask card are each person's own; the agent's task check changes only its own Forerunner's
 * tasks and never the other Forerunner's announced work; a Continue spends only its presser's
 * budget"): Bob's "fix the tasks" naming Ada's announced task reads and changes only his own list;
 * his credential policy's read-back card is in his Inbox only; Ada's paused task's card (Continue,
 * Cancel task) is in her Inbox only, and her Continue raises her task's budget and her spend, never
 * Bob's. The ask card and its grant, "Use your API key until HH:MM?", are the last describe here
 * (w8f-start-money, W8e-left-10): each home composed with its own Claude subscription at its limit
 * (composeTwo's `credentials` option, mode 'subscription'), Ada's card in her Inbox only, her yes
 * on her credential row only while Bob's own limit still asks him, nothing of it on GitHub. The
 * live half, with the owner's two accounts and a real subscription limit, is W8e-left-86 in
 * F-W8-2. (w8g-journey-tail, W8f-left-47: before, this said the stand-in had no path for it.)
 *
 * Waits never rely on how long real work takes: each waits for the state it names and fails
 * when nothing it sees has moved for 60 s, and every session is let go and settled before the homes close.
 */
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, run } from "@forerunner/platform";
import { describe, expect, it } from "vitest";
import { ApiError, type DaemonClient } from "../../../apps/ui/src/api/client.ts";
import { composeTwo, type Home, type TwoHomes } from "../../../apps/ui/test/two-installs.ts";
import { readStatusIssueKey } from "../../../packages/runtime/src/loop/status-board-words.ts";
import { clockTime } from "../../../packages/runtime/src/session/credential-wait.ts";
import { removeHomes, settleSessions } from "../../../packages/runtime/test/helpers.ts";
import { detectRole } from "../../../testenv/src/bench/roles.ts";
import { readCheckRequest } from "../../../testenv/src/bench/task-check-play.ts";

const BRIEF =
  "A small static site for the team: a home page, an about page and a contact page; plain HTML and CSS; no build step";
const GOAL = "A small site for the team";
const TOGETHER_LINE = "Shared on GitHub with another Forerunner: each keeps its own tasks.";
/** Ada's task larger than its budget: the stand-in writes one part per call until the wrap-up. */
const LONG = "Write the guide for members";
const ADA_CHAT = "Note for me only: the private quarterly budget idea";
const ADA_EMAIL = "ada.lovelace@example.com";
const BOB_EMAIL = "bob.builder@example.org";
const ISSUE_TITLE = "Forerunner status: Team site";
/** A UUID or a 16-hex writer key, outside the hidden marker lines (D-W8-35). */
const RAW_ID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\b[0-9a-f]{16}\b/i;

async function until(what: string, ok: () => Promise<boolean>, saw: () => Promise<string>) {
  let last = await saw();
  let end = Date.now() + 60_000;
  while (!(await ok())) {
    const now = await saw();
    if (now !== last) {
      last = now;
      end = Date.now() + 60_000;
    }
    if (Date.now() > end) throw new Error(`nothing moved for 60 s, waiting for ${what}: ${now}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const principalOf = async (client: DaemonClient) => {
  const me = await client.me();
  const agent = (await client.agents()).find(
    (a) => a.ownerHumanId === me.id && a.kind === "principal",
  );
  if (!agent) throw new Error("no principal agent");
  return agent;
};

const statusesOf = (home: Home, projectId: string) => async () =>
  (await home.client.tasks(projectId)).map((t) => `${t.title}=${t.status}`).join(", ");

/** One session the person starts, waited for until it ends. */
async function startAndWait(home: Home, projectId: string) {
  const agent = await principalOf(home.client);
  const started = await home.client.startSession({ agentId: agent.id, projectId });
  const sessionId = started.session?.id ?? "";
  expect(sessionId, await statusesOf(home, projectId)()).not.toBe("");
  await until(
    `${home.humanName}'s session to end`,
    async () => (await home.client.session(sessionId)).status !== "running",
    statusesOf(home, projectId),
  );
  await settleSessions(home.rt);
  await home.rt.statusBoard.settled();
  return sessionId;
}

/** The plan card of the project, waited for after the intake ran. */
async function planCard(home: Home, projectId: string) {
  await home.rt.intake.inFlight(projectId);
  const me = await home.client.me();
  const card = (await home.client.inbox(me.id)).requests.find(
    (r) => r.projectId === projectId && r.status === "open",
  );
  if (!card) throw new Error(`no plan card in ${home.humanName}'s Inbox`);
  return card;
}

/** The status issue and its comments, read with Ada's GitHub client (no home's screen). */
async function statusIssue(two: TwoHomes) {
  const issues = (await two.ada.rt.gitHost.listIssues(two.repo, { state: "all" })).filter(
    (i) => i.title === ISSUE_TITLE && readStatusIssueKey(i.body) !== null,
  );
  const open = issues.filter((i) => i.state === "open");
  const comments = open[0]
    ? (await two.ada.rt.gitHost.listIssueComments(two.repo, open[0].number)).comments
    : [];
  return { issues, open, comments };
}

/** A line's text without the hidden marker lines (the one place an id is written, D-W8-35). */
const visible = (text: string) =>
  text
    .split("\n")
    .filter((l) => !/^<!-- \/?forerunner:[\w-]+.*-->$/.test(l.trim()))
    .join("\n");

/**
 * Money, an email address or an @mention (D-W8-36). The one address allowed is ada's or bob's
 * noreply address (GitHub's, or the stand-in's for its merges on the website; fixup-w8-journey:
 * before, any login's noreply address passed).
 */
function privateIn(text: string): string[] {
  const found: string[] = [];
  if (/\b(CHF|USD|EUR)\s?\d|[$€]\s?\d/i.test(text)) found.push("a money figure");
  const emails = (text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []).filter(
    (e) => !/^(?:\d+\+)?(?:ada|bob)@users\.noreply\./i.test(e) && e !== "forerunner@localhost",
  );
  if (emails.length) found.push(`an email address (${emails.join(", ")})`);
  if (/(^|[\s(])@[A-Za-z0-9-]{1,39}\b/.test(text)) found.push("an @mention");
  return found;
}

describe("w8-journey, wave 8: scenario 10, two people, two Forerunners, one repository", () => {
  it("Ada and Bob each run their own Forerunner on team/shared: Bob works together without a write to GitHub, plans around Ada's announced work, both race for one file and one keeps it; each home restarts and keeps its person, project and comment; Bob's GitHub goes away and comes back; Ada's paused task is left to her; nothing private or about money reaches GitHub; neither store holds the other's data", async () => {
    const two = await composeTwo({
      host: "http",
      bench: { ada: { FORERUNNER_BENCH_LONG: LONG } },
      // Each person gave their own email at setup (`fr setup --email`), so the search at the end
      // would find one written to GitHub (fixup-w8-journey).
      setup: { emails: { ada: ADA_EMAIL, bob: BOB_EMAIL } },
    });
    const { ada, bob } = two;
    const homes = [ada.home, bob.home];
    try {
      // 1 Set up: each Forerunner greets its own person; the agents' names and installs differ.
      const [adaMe, bobMe] = [await ada.client.me(), await bob.client.me()];
      expect([adaMe.name, bobMe.name]).toEqual(["Ada", "Bob"]);
      expect([adaMe.email, bobMe.email]).toEqual([ADA_EMAIL, BOB_EMAIL]);
      expect(adaMe.desktopDeviceId).toBeTruthy();
      expect(adaMe.desktopDeviceId).not.toBe(bobMe.desktopDeviceId);
      const [adaAgent, bobAgent] = [await principalOf(ada.client), await principalOf(bob.client)];
      expect(adaAgent.name).not.toBe(bobAgent.name);

      // 2 Ada makes "Team site" from a brief on team/shared and presses Approve and start.
      const made = await ada.client.createProject({
        name: "Team site",
        goal: GOAL,
        repos: ["team/shared"],
        brief: BRIEF,
        intake: true,
        switch: true,
      });
      // Her work waits for her Merge, so Bob finds it announced and not on main (W4: accepted
      // work joins by itself unless "You press Merge" is chosen).
      const hers = await ada.rt.store.project.mustGet(made.id);
      await ada.rt.store.project.update(hers.id, hers.version, {
        settings: { ...hers.settings, merge_mode: "you" },
      });
      const adaCard = await planCard(ada, made.id);
      // The harness composes each home without its background services (as every composed
      // two-home case does), so the card says "press Start on the project to work on them" and the
      // person presses Start.
      const adaAnswer = await ada.client.answerRequest(adaCard.id, {
        version: adaCard.version,
        answer: "Approve and start",
      });
      expect(adaAnswer.status).toBe("answered");
      await startAndWait(ada, made.id);
      const adaTasks = await ada.client.tasks(made.id);
      expect(adaTasks.length, await statusesOf(ada, made.id)()).toBeGreaterThan(2);
      // W8j-ci-sc10retries (C-10: the stand-in's own plans meet their criteria): every task of
      // Ada's first session is accepted in its first run. Runs are counted from her stand-in's
      // model calls, one per run id of a specialist call labelled with the task's title (a run
      // the retry ladder gives another specialist counts for the same task), and the status is
      // the one her Tasks tab reads. Before, the sitemap and README tasks named index.html, which
      // only the home task's pull request holds: each ran 4 times, was sent back each time and
      // ended needing her, and the six extra runs pushed this session past the 60 s wait on a
      // slow Windows runner (CI 47653778539).
      const adaRuns = new Map<string, Set<string>>();
      for (const r of ada.modelCalls) {
        const role = detectRole(r);
        if (role.role !== "specialist" || !role.task) continue;
        const runId = r.origin?.runId;
        if (!runId) throw new Error(`a specialist call on "${role.task}" has no run id`);
        adaRuns.set(role.task, (adaRuns.get(role.task) ?? new Set()).add(runId));
      }
      expect(
        adaTasks.map(
          (t) => `${t.title}=${t.status} after ${adaRuns.get(t.title)?.size ?? 0} run(s)`,
        ),
      ).toEqual(adaTasks.map((t) => `${t.title}=done after 1 run(s)`));

      // 3 Bob's New project on team/shared: refused with Work together only; Work together
      // makes the same project and writes nothing to GitHub; his Overview says what it means.
      const bobWritesBefore = two.writesBy("bob").length;
      const refused = await bob.client
        .createProject({ name: "Team site", goal: GOAL, repos: ["team/shared"], switch: true })
        .then(
          () => null,
          (e: unknown) => e,
        );
      expect(refused).toBeInstanceOf(ApiError);
      expect((refused as ApiError).status).toBe(409);
      expect((refused as ApiError).details).toMatchObject({
        canWorkTogether: true,
        canTakeOver: false,
      });
      const together = await bob.client.createProject({
        name: "Team site",
        goal: GOAL,
        repos: ["team/shared"],
        switch: true,
        together: { project: made.id },
      });
      expect(together.id).toBe(made.id);
      expect(two.writesBy("bob").length).toBe(bobWritesBefore);
      expect((await bob.client.project(made.id)).repositoryElsewhere?.text).toBe(TOGETHER_LINE);

      // 4 Ada's private project and her chat there stay hers (searched on GitHub and in Bob's
      // store at the end).
      const adaPrivate = await ada.client.createProject({
        name: "Ada private",
        goal: "Notes for Ada only",
      });
      await ada.client.chat({
        humanId: adaMe.id,
        agentId: adaAgent.id,
        projectId: adaPrivate.id,
        projectTab: true,
        text: ADA_CHAT,
        source: "text",
      });
      expect((await bob.client.projects()).map((p) => p.name)).not.toContain("Ada private");

      // 5 Bob plans once Ada's work is announced (each task she did waits for her Merge): his
      // planner's block quotes her announced titles inside the data markers, and his plan leaves
      // them out (W8-read-3). His brief adds a random quote, which is his own work.
      const announced = (await statusIssue(two)).comments.find((c) => c.author === "ada")?.body;
      const adaWaiting = adaTasks.filter((t) => ["done", "in_review"].includes(t.status));
      expect(adaWaiting.length, await statusesOf(ada, made.id)()).toBeGreaterThan(0);
      for (const t of adaWaiting) expect(announced).toContain(`"${t.title}"`);
      // Ada's own brief first: all of it is announced by her, so no plan Bob is offered names any
      // of it (W8c-left-24; before, the stand-in planned the whole brief again when the block
      // covered all of it, and Bob's card offered her five tasks a second time).
      // w8f-journey (W8e-left-42): his planner leaves all of it out, and he is told there is
      // nothing new to plan and whose work holds it (before: the intake refused the empty plan,
      // "Claude's plan was missing its tasks.", and this call was caught and ignored).
      const me = await bob.client.me();
      expect(await bob.client.proposeIntake(made.id, { brief: BRIEF })).toEqual({
        pending: false,
        projectId: made.id,
        nothingNew:
          "Nothing new to plan: everything this brief asks for is already announced by ada's Forerunner.",
        costUsdMicro: expect.any(Number),
      });
      expect(await bob.client.intakeStatus(made.id)).toMatchObject({
        state: "nothing_new",
        note: "Nothing new to plan: everything this brief asks for is already announced by ada's Forerunner.",
        error: null,
      });
      await bob.rt.intake.inFlight(made.id);
      const offered = (await bob.client.inbox(me.id)).requests
        .filter((r) => r.projectId === made.id && r.status === "open")
        .flatMap((r) => r.steps)
        .join("\n");
      for (const t of adaWaiting) expect(offered).not.toContain(t.title);
      const callsAt = bob.modelCalls.length;
      await bob.client.proposeIntake(made.id, {
        brief: `${BRIEF}; a random quote on the home page`,
      });
      const intake = bob.modelCalls.slice(callsAt).find((r) => detectRole(r).role === "intake");
      const asked = JSON.stringify(intake?.messages ?? "");
      const block = /<<<TASKS\\n([\s\S]*?)\\nTASKS>>>/.exec(asked)?.[1] ?? "";
      for (const t of adaWaiting)
        expect(block).toContain(`- Announced on GitHub by ada's Forerunner: \\"${t.title}\\"`);
      const bobCard = await planCard(bob, made.id);
      await bob.client.answerRequest(bobCard.id, {
        version: bobCard.version,
        answer: "Approve and start",
      });
      await startAndWait(bob, made.id);
      const bobTasks = await bob.client.tasks(made.id);
      const announcedTitles = new Set(adaWaiting.map((t) => t.title.toLowerCase()));
      expect(bobTasks.length).toBeGreaterThan(0);
      expect(bobTasks.filter((t) => announcedTitles.has(t.title.toLowerCase()))).toEqual([]);
      // No task done twice (by title) across both homes.
      const adaDone = new Set(
        (await ada.client.tasks(made.id))
          .filter((t) => t.status === "done")
          .map((t) => t.title.toLowerCase()),
      );
      expect(
        bobTasks.filter((t) => t.status === "done" && adaDone.has(t.title.toLowerCase())),
      ).toEqual([]);

      // 6 Both press Start within a second on a task naming the same file: the earlier
      // announcement keeps it; the later home stops before its first commit with one line.
      const contact = (title: string) => ({
        title,
        outcome: "contact.md says how to reach the team.",
        riskTier: 1 as const,
        specialist: "coder",
        priority: "high" as const,
      });
      const adaContact = await ada.client.createTask(
        made.id,
        contact("Write the contact page in contact.md"),
      );
      const bobContact = await bob.client.createTask(
        made.id,
        contact("Add the contact page in contact.md"),
      );
      const raced = await Promise.all([startAndWait(ada, made.id), startAndWait(bob, made.id)]);
      const rows = [
        await ada.rt.store.task.mustGet(adaContact.id),
        await bob.rt.store.task.mustGet(bobContact.id),
      ];
      expect(
        rows.filter((r) => r.branch).length,
        rows.map((r) => `${r.title}=${r.status}`).join(", "),
      ).toBe(1);
      // fixup-w8-journey (the review: the race was asserted on the stored branch only): the home
      // that did not get it says so in its session's log, the one line its person reads, naming
      // the other Forerunner and its task (as the later announcement, or as work left to it).
      const later = rows[0]?.branch ? 1 : 0;
      const [laterHome, laterTitle] = later === 0 ? [ada, rows[0]?.title] : [bob, rows[1]?.title];
      const [winner, winnerTitle] = later === 0 ? ["bob", rows[1]?.title] : ["ada", rows[0]?.title];
      const laterLines = (await laterHome.client.sessionEvents(raced[later] ?? ""))
        .filter((e) => e.audience !== "detail")
        .map((e) => e.text);
      expect(
        laterLines.filter(
          (l) =>
            l ===
              `${winner}'s Forerunner announced "${winnerTitle}" first; nothing was done here.` ||
            l ===
              `"${laterTitle}" left to ${winner}'s Forerunner: announced on GitHub as "${winnerTitle}".` ||
            // ADR 0137: the plan the other wrote first is read before the start.
            l ===
              `"${laterTitle}" left to ${winner}'s Forerunner: planned there first as "${winnerTitle}".`,
        ),
        laterLines.join("\n"),
      ).toHaveLength(1);

      // W8c-left-26: a task made ready says what it meets, from the project's prepared context
      // (composeRuntime wires it): one readyClause line on a ready row.
      const ready = await bob.client.createTask(made.id, {
        title: "Write the team page in team.md",
        outcome: "team.md lists the team.",
        riskTier: 1,
        specialist: "coder",
      });
      const readyRow = (await bob.client.tasks(made.id)).find((t) => t.id === ready.id);
      expect(readyRow?.readyClause).toBe("it runs at your next Start");

      // W8-journey-7 (fixup-w8-journey; D7 per person): Bob asks his agent in chat to fix the
      // tasks and names one of Ada's announced tasks beside his own ready one. His agent's task
      // check (one planning call on his stand-in) reads his own task list only; it changes his
      // task and nothing of Ada's, in either home, and Ada's Forerunner makes no call for it.
      const theirs = adaWaiting[0]?.title ?? "";
      const adaRows = async () =>
        JSON.stringify(
          (await ada.client.tasks(made.id)).map((t) => [t.id, t.title, t.status, t.priority]),
        );
      const adaRowsBefore = await adaRows();
      const adaChangesBefore = (await ada.client.changes({ projectId: made.id })).length;
      const adaCallsBefore = ada.modelCalls.length;
      const checkAt = bob.modelCalls.length;
      const fixed = await bob.client.chat({
        humanId: bobMe.id,
        agentId: bobAgent.id,
        projectId: made.id,
        projectTab: true,
        text: `fix the tasks: "${theirs}" is urgent; "${ready.title}" is urgent`,
        source: "text",
      });
      const checks = bob.modelCalls
        .slice(checkAt)
        .filter((r) => detectRole(r).role === "task_check");
      expect(checks.length, fixed.reply).toBe(1);
      const listed = readCheckRequest(checks[0] as (typeof checks)[number]).tasks.map(
        (t) => t.title,
      );
      expect(listed).toContain(ready.title);
      for (const t of adaTasks) expect(listed).not.toContain(t.title);
      // Bob's task is his own (he made it), so the change is read back for his yes; nothing is
      // read back about Ada's task, and Ada's Forerunner has nothing waiting.
      expect(fixed.reply).toBe(`Change "${ready.title}": priority to High?`);
      expect(fixed.pendingConfirmation?.readback ?? "").not.toContain(theirs);
      expect(await ada.client.pendingCommands()).toEqual([]);
      const yes = await bob.client.chat({
        humanId: bobMe.id,
        agentId: bobAgent.id,
        projectId: made.id,
        projectTab: true,
        text: "yes",
        source: "text",
      });
      expect(
        (await bob.client.tasks(made.id)).find((t) => t.id === ready.id)?.priority,
        yes.reply,
      ).toBe("high");
      const bobChanges = (await bob.client.changes({ projectId: made.id })).map((r) => r.sentence);
      expect(bobChanges.filter((s) => s.includes(theirs))).toEqual([]);
      expect(await adaRows()).toBe(adaRowsBefore);
      expect((await ada.client.changes({ projectId: made.id })).length).toBe(adaChangesBefore);
      expect(ada.modelCalls.length).toBe(adaCallsBefore);

      // Status issue: one open issue, pinned, with the marker; one comment per install, by its
      // login, with no money and no raw id.
      const board = await statusIssue(two);
      expect(board.open.map((i) => i.title)).toEqual([ISSUE_TITLE]);
      expect(two.http?.pinnedIssues(two.repo)).toEqual([board.open[0]?.number]);
      expect(board.open[0]?.body.split("\n")[0]).toBe(
        `<!-- forerunner:status v1 key=${made.id} -->`,
      );
      expect(board.comments.map((c) => c.author)).toEqual(["ada", "bob"]);
      const commentIds = board.comments.map((c) => c.id);

      // W8-journey-7: Ada's task larger than its budget pauses in her home ('Push unfinished
      // work to GitHub' on); Bob's next session leaves it and his brief quotes her paused line
      // and its handoff as data. Bob's credential policy is his own.
      const turned = await ada.client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: { key: "push_unfinished_work", value: true, project: made.id },
          },
        ],
        source: "ui",
      });
      expect(turned.status).toBe("done");
      const guide = await ada.client.createTask(made.id, {
        title: LONG,
        outcome: "members.md explains the club to members",
        acceptanceCriteria: ["members.md exists"],
        priority: "high",
        status: "ready",
        dependsOn: [],
        budgetUsdMicro: 50_000,
        specialist: "coder",
        riskTier: 1,
      });
      await startAndWait(ada, made.id);
      const paused = (await ada.client.tasks(made.id)).find((t) => t.id === guide.id);
      expect(paused?.display?.label, await statusesOf(ada, made.id)()).toMatch(/^Paused/);
      const policy = await bob.client.executeCommands({
        commands: [
          {
            name: "settings.set",
            params: { key: "credential_policy", value: "subscription_then_ask" },
          },
        ],
        source: "ui",
      });
      // A change of which credential pays first is read back for the person's yes (Settings
      // asks it the same way): the card is in Bob's Inbox only, Bob says yes on it, and Ada's
      // Inbox never holds it (fixup-w8-journey, W8-journey-7: each person's read-back card).
      const policyCards = async (home: Home) =>
        (await home.client.inbox((await home.client.me()).id)).requests.filter(
          (r) =>
            r.status === "open" && JSON.stringify(r.changeCard ?? {}).includes("credential_policy"),
        );
      expect(policy.status).toBe("pending");
      const [policyCard] = await policyCards(bob);
      expect(policyCard?.options, JSON.stringify(policyCard)).toContain("yes");
      expect(await policyCards(ada)).toEqual([]);
      await bob.client.answerRequest(policyCard?.id ?? "", {
        version: policyCard?.version ?? 0,
        answer: "yes",
      });
      expect(await policyCards(bob)).toEqual([]);
      const policyOf = async (client: DaemonClient) => (await client.credentialPolicy()).selected;
      expect(await policyOf(ada.client)).toBe("subscription_then_wait");
      const briefAt = bob.modelCalls.length;
      await startAndWait(bob, made.id);
      const bobBrief = JSON.stringify(
        bob.modelCalls.slice(briefAt).find((r) => detectRole(r).role === "specialist")?.messages,
      );
      expect(bobBrief).toContain(
        `- ada's Forerunner: ${JSON.stringify(LONG).replaceAll('"', '\\"')}`,
      );
      expect(bobBrief).toContain("paused); done: ");
      expect((await bob.client.tasks(made.id)).map((t) => t.title)).not.toContain(LONG);
      expect(await policyOf(bob.client)).toBe("subscription_then_ask");
      expect(await policyOf(ada.client)).toBe("subscription_then_wait");

      // fixup-w8-journey (W8-journey-7; the D5 to D7 amendment: "a Continue spends only its
      // presser's budget"): Ada's paused task asks Ada only. Her Inbox holds its one card with
      // Continue and Cancel task; Bob's Inbox holds nothing about it. Ada presses Continue: her
      // session goes on with it and her spend grows; Bob's spend and Inbox stay as they were.
      const cardsAbout = async (home: Home, title: string) =>
        (await home.client.inbox((await home.client.me()).id)).requests.filter(
          (r) => r.status === "open" && JSON.stringify(r).includes(title),
        );
      const pauseCards = (await cardsAbout(ada, LONG)).filter((r) => r.taskId === guide.id);
      expect(pauseCards.length, JSON.stringify(await cardsAbout(ada, LONG))).toBe(1);
      const pauseCard = pauseCards[0];
      const goOn = pauseCard?.options.find((o) => /^Continue \(\$\d+\.\d\d more\)$/.test(o));
      expect(goOn, JSON.stringify(pauseCard?.options)).toBeTruthy();
      expect(pauseCard?.options).toContain("Cancel task");
      expect(await cardsAbout(bob, LONG)).toEqual([]);
      const spentBy = async (home: Home) => (await home.client.costs()).totals.usdMicro;
      const [adaSpent, bobSpent] = [await spentBy(ada), await spentBy(bob)];
      const guideBudget = async (home: Home) =>
        (await home.rt.store.task.get(guide.id))?.budget_usd_micro ?? null;
      const adaBudgetBefore = await guideBudget(ada);
      const answered = await ada.client.answerRequest(pauseCard?.id ?? "", {
        version: pauseCard?.version ?? 0,
        answer: goOn ?? "",
      });
      expect(answered.status, JSON.stringify(answered)).toBe("answered");
      // Continue raised the budget of Ada's task in her own home only.
      expect(await guideBudget(ada)).toBeGreaterThan(adaBudgetBefore ?? 0);
      expect(await guideBudget(bob)).toBeNull();
      // The harness composes each home without its background services (as for Approve and
      // start above), so Continue starts no session here; Ada presses Start, and her session
      // goes on with her task. With the services (`fr daemon`) Continue starts it at once.
      const wentOn = await startAndWait(ada, made.id);
      expect(
        await spentBy(ada),
        (await ada.client.sessionEvents(wentOn)).map((e) => e.text).join("\n"),
      ).toBeGreaterThan(adaSpent);
      expect(await spentBy(bob)).toBe(bobSpent);
      expect(await cardsAbout(bob, LONG)).toEqual([]);
      expect((await bob.client.tasks(made.id)).map((t) => t.title)).not.toContain(LONG);

      // A restart of each home: each keeps its own person, the together project and its comment;
      // nothing runs by itself afterwards.
      const runsOf = async (home: Home) =>
        (await home.client.sessions({ projectId: made.id })).length;
      const before = { ada: await runsOf(ada), bob: await runsOf(bob) };
      await ada.restart();
      await bob.restart();
      expect((await ada.client.me()).name).toBe("Ada");
      expect((await bob.client.me()).name).toBe("Bob");
      expect((await bob.client.project(made.id)).repositoryElsewhere?.kind).toBe("together");
      expect({ ada: await runsOf(ada), bob: await runsOf(bob) }).toEqual(before);

      // GitHub unreachable for Bob only: his work goes on and his status waits, in one sentence
      // where he reads it; Ada still reads GitHub. When it answers, his comment is sent once.
      bob.githubOff();
      const offline = await bob.client.createTask(made.id, {
        title: "Write the offline note in offline.md",
        outcome: "offline.md holds one line",
        riskTier: 1,
        specialist: "coder",
        priority: "high",
      });
      await startAndWait(bob, made.id);
      // W8e-left-46: "his work goes on", as Bob reads it through his client: the task's row is in
      // review or done (its work kept, not failed), and its line says so in words.
      const offlineRow = (await bob.client.tasks(made.id)).find((t) => t.id === offline.id);
      expect({ status: offlineRow?.status, label: offlineRow?.display?.label }).toEqual({
        status: expect.stringMatching(/^(in_review|done)$/),
        label: expect.not.stringMatching(/Failed|https?:|unreachable/),
      });
      const docsNote = JSON.stringify(await bob.client.docs(made.id));
      expect(docsNote).toMatch(
        /Status on GitHub: last updated [^"]+; it updates when GitHub answers\./,
      );
      expect((await ada.client.projectPullRequests(made.id)).error ?? null).toBeNull();
      const edits = () => two.writesBy("bob").filter((w) => w.action === "comment.update").length;
      const editsAt = edits();
      bob.githubOn();
      // Opening the Docs tab sends what waited (w8-status-write): one edit of his one comment.
      await until(
        "Bob's status comment edit after GitHub came back",
        async () => {
          await bob.client.docs(made.id);
          await bob.rt.statusBoard.settled();
          return edits() > editsAt;
        },
        async () => (await statusIssue(two)).comments.map((c) => c.body).join("\n---\n"),
      );
      await bob.client.docs(made.id);
      await bob.rt.statusBoard.settled();
      expect(edits()).toBe(editsAt + 1);
      const after = await statusIssue(two);
      expect(after.comments.map((c) => c.id)).toEqual(commentIds);
      expect(after.open.length).toBe(1);

      // Never a write to the other's pull requests or comment, from either home.
      const prs = await two.pullRequests();
      for (const [login, other] of [
        ["ada", "bob"],
        ["bob", "ada"],
      ] as const) {
        const theirs = prs.filter((p) => p.authorLogin === other).map((p) => p.number);
        expect(two.writesBy(login).filter((w) => w.number && theirs.includes(w.number))).toEqual(
          [],
        );
      }

      // W8-journey-6: every issue, comment and pull request on the host, and the author and
      // committer of every commit of every branch, hold no money, no email address other than
      // the noreply ones, no @mention, no raw id and nothing of Ada's private project or chat.
      const texts: string[] = [];
      // Every "no ids" check skips exactly the hidden marker lines (D-W8-35).
      for (const pr of prs) texts.push(`${pr.title}\n${visible(pr.body ?? "")}`);
      for (const i of after.issues) texts.push(`${i.title}\n${visible(i.body)}`);
      for (const c of after.comments) texts.push(visible(c.body));
      const mirror = mkdtempSync(join(tmpdir(), "fr-scenario10-"));
      homes.push(mirror);
      const token =
        two.http?.createToken({ owner: "ada", kind: "classic", scopes: ["repo"] }).token ?? "";
      await run([
        "git",
        "clone",
        "--quiet",
        "--mirror",
        two.http?.cloneUrl(two.repo, token) ?? "",
        mirror,
      ]);
      // Every commit pushed to the repository, without the stand-in's own first commit on main
      // (the repository as the organisation made it, before either Forerunner).
      const roots = (
        await run(["git", "-C", mirror, "rev-list", "--max-parents=0", "--all"])
      ).stdout
        .split("\n")
        .filter(Boolean)
        .map((sha) => `^${sha}`);
      const people = (
        await run(["git", "-C", mirror, "log", "--all", ...roots, "--format=%an <%ae>%n%cn <%ce>"])
      ).stdout
        .split("\n")
        .filter(Boolean);
      expect(people.length).toBeGreaterThan(0);
      texts.push([...new Set(people)].join("\n"));
      const all = texts.join("\n");
      expect(privateIn(all), all.slice(0, 2000)).toEqual([]);
      expect(all).not.toContain("Ada private");
      expect(all).not.toContain(ADA_CHAT);
      for (const id of [adaMe.desktopDeviceId, bobMe.desktopDeviceId, adaMe.id, bobMe.id])
        expect(all).not.toContain(id);
      expect(texts.filter((t) => RAW_ID.test(t))).toEqual([]);

      // Neither store holds the other's person, agent, install, budgets or chat.
      for (const [mine, theirs] of [
        [ada, bob],
        [bob, ada],
      ] as const) {
        const them = await theirs.client.me();
        expect(await mine.rt.store.human.get(them.id)).toBeFalsy();
        expect(await mine.rt.store.agent.get((await principalOf(theirs.client)).id)).toBeFalsy();
      }
      expect(await bob.rt.store.project.get(adaPrivate.id)).toBeFalsy();
      // W8-journey-7: no task of Ada's is in Bob's store, so nothing in his home (his runner, his
      // task check, his chat) can change one; her announced work reached him only as data.
      for (const t of adaTasks) expect(await bob.rt.store.task.get(t.id)).toBeFalsy();
      // fixup-w8-journey (W8-journey-6): each home's SQLite files, read as bytes, hold none of the
      // other person's ids, setup email, chat or private project; Ada's own files hold her chat
      // and email (the search finds what is there). Before, the chat check read Bob's
      // conversation of the together project, where Ada's line could never be.
      const storeBytes = (home: Home) =>
        readdirSync(home.home)
          .filter((f) => /^state\.sqlite/.test(f))
          .map((f) => readFileSync(join(home.home, f)).toString("latin1"))
          .join("");
      const [adaStore, bobStore] = [storeBytes(ada), storeBytes(bob)];
      expect(adaStore).toContain(ADA_CHAT);
      expect(adaStore).toContain(ADA_EMAIL);
      expect(bobStore).toContain(BOB_EMAIL);
      const ofAda = [adaMe.id, adaAgent.id, adaMe.desktopDeviceId, adaPrivate.id];
      const ofBob = [bobMe.id, bobAgent.id, bobMe.desktopDeviceId];
      expect(
        [...ofAda, ADA_CHAT, ADA_EMAIL].filter((x) => !!x && bobStore.includes(x)),
        "Ada's data in Bob's store",
      ).toEqual([]);
      expect(
        [...ofBob, BOB_EMAIL].filter((x) => !!x && adaStore.includes(x)),
        "Bob's data in Ada's store",
      ).toEqual([]);
    } finally {
      await settleSessions(ada.rt).catch(() => undefined);
      await settleSessions(bob.rt).catch(() => undefined);
      await two.close();
      removeHomes(homes.slice(2));
    }
  }, 900_000);
});

/**
 * w8f-start-money, wave 8 (W8e-left-10; W8-journey-7's rest, amendment 12: "the credential policy,
 * its grants and the ask card are each person's own"): scenario 10 with each home's own Claude
 * subscription (composeTwo's credential option, mode 'subscription', W8e-left-1; reused as it
 * is, W8f-1). Ada's subscription reaches its limit under "Subscription first, then ask me": the
 * "Use your API key until HH:MM?" card is in her Inbox only; her yes stands on her own credential
 * row only, while Bob's next limit still asks him; nothing of it reaches GitHub. Through each
 * home's client, on the stand-in GitHub.
 */
describe("w8f-start-money, wave 8: scenario 10, each person's API-key question stays in their own Forerunner (W8e-left-10)", () => {
  /**
   * The card's title for a reset at `resetMs`, its time said in Zurich (the homes' zone) by the
   * app's own formatter: "Use your API key until 15:40?" on the day it is read, "Use your API
   * key until Wed 2 Dec, 00:30?" once the reset falls on the next day there (W8f-flake-1: a
   * time-only formatter failed this case between 22:00 and 24:00 Zurich). The words are
   * computed when the card is read, so the title is said at each moment from `fromMs` to now:
   * one title unless midnight in Zurich passed in between.
   */
  const titlesSaid = (resetMs: number, fromMs: number) => [
    ...new Set(
      [fromMs, Date.now()].map(
        (nowMs) =>
          `Use your API key until ${clockTime(new Date(resetMs).toISOString(), "Europe/Zurich", nowMs)}?`,
      ),
    ),
  ];
  /** The open "Use your API key until ...?" cards of a home's Inbox, by title. */
  const asks = async (home: Home) => {
    const me = await home.client.me();
    return (await home.client.inbox(me.id)).requests.filter(
      (r) => r.status === "open" && (r.title ?? "").startsWith("Use your API key until"),
    );
  };

  it("http: Ada's ask card is in her Inbox only; her yes stands on her credential row only and runs her work on her key; Bob's own limit then still asks him; nothing of it is written to GitHub", async () => {
    const two = await composeTwo({
      host: "http",
      credentials: {
        ada: { mode: "subscription", policy: "ask" },
        bob: { mode: "subscription", policy: "ask" },
      },
    });
    const { ada, bob } = two;
    try {
      const made = await ada.client.createProject({
        name: "Team site",
        goal: "A small site for the team",
        repos: ["team/shared"],
      });
      await bob.client.createProject({
        name: "Bob's site",
        goal: "The team's site",
        repos: ["team/shared"],
        switch: true,
        together: { project: made.id },
      });
      const resetMs = Math.ceil((Date.now() + 2 * 3_600_000) / 60_000) * 60_000;
      const adaFrom = Date.now();
      // 1 Ada's subscription is at its limit: her session ends to wait and asks her only.
      ada.credential?.limit(resetMs);
      await ada.client.createTask(made.id, {
        title: "Add the contact page in contact.md",
        outcome: "contact.md has the team's contact page",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(ada, made.id);
      const adaCards = await asks(ada);
      expect(adaCards).toHaveLength(1);
      expect(titlesSaid(resetMs, adaFrom)).toContain(adaCards[0]?.title);
      expect(await asks(bob)).toEqual([]);
      expect(ada.credential?.keyCalls()).toBe(0);
      // 2 Her yes: it stands on her credential row only; Bob's has none.
      const card = adaCards[0];
      if (!card) throw new Error("no ask card in Ada's Inbox");
      await ada.client.answerRequest(card.id, { version: card.version, answer: "Use API key" });
      await settleSessions(ada.rt);
      expect((await ada.client.credentialPolicy()).grant).toBe(true);
      expect((await bob.client.credentialPolicy()).grant).toBe(false);
      // 3 Bob's own subscription reaches its limit: his Forerunner asks him; Ada's yes is not his.
      bob.credential?.limit(resetMs);
      const bobFrom = Date.now();
      await bob.client.createTask(made.id, {
        title: "Add the about page in about.md",
        outcome: "about.md has the team's about page",
        riskTier: 1,
        specialist: "coder",
      });
      await startAndWait(bob, made.id);
      const bobCards = await asks(bob);
      expect(bobCards).toHaveLength(1);
      expect(titlesSaid(resetMs, bobFrom)).toContain(bobCards[0]?.title);
      expect(bob.credential?.keyCalls()).toBe(0);
      expect((await bob.client.credentialPolicy()).grant).toBe(false);
      // 4 Nothing of the question, the yes or its money reaches GitHub: no write by either
      // login names the key, the card or a figure.
      for (const login of ["ada", "bob"]) {
        const written = JSON.stringify(two.writesBy(login));
        expect(written).not.toMatch(/API key|Use your|until \d\d:\d\d\?/);
        expect(privateIn(written)).toEqual([]);
      }
    } finally {
      await settleSessions(ada.rt);
      await settleSessions(bob.rt);
      await two.close();
    }
  }, 300_000);
});
