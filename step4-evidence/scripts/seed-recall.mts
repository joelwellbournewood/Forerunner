// Seeds the recall home (testenv/src/bench/recall-home.ts) into a STOPPED bench home, through
// composeRuntime with a stand-in provider (no model call, no service started). Every date is
// shifted by SHIFT_DAYS so the seeded "last week" (2-8 Nov) is the real last week.
// Usage (from the worktree): node --import tsx /tmp/frbench/live-early/scripts/seed-recall.mts <home> <shiftDays>
import { cpSync, mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const WT = "/tmp/frbench/audit-fix";
const { SimulatedClock } = await import(`${WT}/packages/platform/src/index.ts`);
const { composeRuntime } = await import(`${WT}/packages/runtime/src/daemon/compose.ts`);
const { fakeProvider } = await import(`${WT}/packages/runtime/src/daemon/fake-provider-shim.ts`);
const { seedRecallHome, RECALL_HOME_NOW } = await import(`${WT}/testenv/src/bench/recall-home.ts`);

const home = process.argv[2];
const shiftDays = Number(process.argv[3] ?? 21);
if (!home) throw new Error("home?");
const SHIFT = shiftDays * 86_400_000;
const sh = (iso: string) => new Date(Date.parse(iso) + SHIFT).toISOString();

const clock = new SimulatedClock(sh("2026-10-19T06:00:00.000Z"));
const env: NodeJS.ProcessEnv = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  FORERUNNER_HOME: home,
  FORERUNNER_VAULT_BACKEND: "file",
  FORERUNNER_CHF_PER_USD: "0.80",
};
const app = await composeRuntime({
  env,
  clock,
  provider: fakeProvider(),
  startServices: false,
  recoverSessions: false,
  statusDaemon: false,
  tryIt: false,
});
const store = app.store;
const shiftRow = (row: Record<string, unknown>) => ({
  ...row,
  ...(typeof row.started_at === "string" ? { started_at: sh(row.started_at) } : {}),
  ...(typeof row.ended_at === "string" ? { ended_at: sh(row.ended_at) } : {}),
});
const wrapped = new Proxy(store, {
  get(target, prop, recv) {
    if (prop === "session")
      return new Proxy(target.session, {
        get(s, p, r) {
          if (p === "insert") return (row: Record<string, unknown>) => s.insert(shiftRow(row));
          const v = Reflect.get(s, p, r);
          return typeof v === "function" ? v.bind(s) : v;
        },
      });
    const v = Reflect.get(target, prop, recv);
    return typeof v === "function" ? v.bind(target) : v;
  },
});
const docsTmp = mkdtempSync(path.join(tmpdir(), "le-recall-docs-"));
const seeded = await seedRecallHome({
  store: wrapped as never,
  at: (iso: string) => clock.set(sh(iso)),
  humanId: app.human.id,
  agentId: app.agent.id,
  conversationSession: (agentId: string, projectId: string | null) =>
    app.conversation
      ? app.conversation.conversationSessionId(agentId, projectId)
      : Promise.reject(new Error("no conversation agent")),
  recordLesson: async (agentId: string, projectId: string | null, text: string) => {
    await app.memory.record({
      agentId,
      sessionId: "seed",
      projectId,
      scope: "agent_private",
      lessons: [{ text }],
    } as never);
  },
  docsRoot: docsTmp,
});
const quote = await store.project.mustGet(seeded.quote);
// step 4 (R5a): an app-made project has no folder until its first session; the docs go into
// its workspace folder (ProjectDocs.workspaceDir), which docsDirsFor then reads.
const docsDir = app.docs.docsDirsFor(quote)[0] ?? app.docs.workspaceDir(quote.id);
mkdirSync(docsDir, { recursive: true });
cpSync(docsTmp, docsDir, { recursive: true });
console.log(
  JSON.stringify(
    {
      now: clock.nowIso(),
      expectedNow: sh(RECALL_HOME_NOW),
      human: app.human,
      agent: app.agent,
      quote: seeded.quote,
      bakery: seeded.bakery,
      docsDir,
      tasks: Object.keys(seeded.tasks).length,
    },
    null,
    1,
  ),
);
await app.close();
process.exit(0);
