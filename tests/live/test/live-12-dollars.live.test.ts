import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SystemClock } from "@forerunner/platform";
import { composeRuntime, type RuntimeApp, SECRET_NAMES } from "@forerunner/runtime";
import type { CostView, SessionView, TaskView } from "@forerunner/runtime/daemon/api-types";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { budgetLine } from "../src/budget.ts";
import { type LiveProvider, liveProvider, repositoryRegistryDir } from "../src/harness.ts";
import { liveEnabled, reportDir, SKIP_REASON, writeReport } from "../src/report.ts";

/**
 * U-119 (ADR 0128): with the real model, every figure the app shows is what the model's own usage
 * numbers come to in US dollars: a task that is written and reviewed, its session, the project's
 * and everyone's costs, and what Chat answers when it is asked. Then the monthly limit is raised in
 * words, in dollars, after a yes. About USD 0.20. Its folder stays in the temporary directory.
 */
const LIVE = liveEnabled();
type Human = { id: string; monthlyCap: CostView["totals"] };

describe(`dollars, live${LIVE ? "" : ` (${SKIP_REASON})`}`, () => {
  const live = it.skipIf(!LIVE);
  let model: LiveProvider;
  let rt: RuntimeApp;
  let call: <T>(method: "GET" | "POST", path: string, body?: object) => Promise<T>;
  let folder = "";
  const evidence: Record<string, unknown> = {};

  beforeAll(async () => {
    if (!LIVE) return;
    model = liveProvider();
    const root = mkdtempSync(join(tmpdir(), "fr-live-dollars-"));
    const home = join(root, "home");
    folder = join(root, "Bookshop site");
    mkdirSync(home, { recursive: true });
    mkdirSync(folder, { recursive: true });
    writeFileSync(
      join(folder, "index.html"),
      "<!doctype html>\n<html lang=\"en\"><head><title>Ada's Bookshop</title></head>\n<body><h1>Ada's Bookshop</h1></body></html>\n",
    );
    const env = { FORERUNNER_HOME: home };
    rt = await composeRuntime({
      env,
      dirs: appDirs({ env }),
      config: null,
      clock: new SystemClock(),
      stateUrl: `sqlite:${join(home, "state.sqlite")}`,
      vault: new MemoryVault({ [SECRET_NAMES.anthropic]: model.credentials.apiKey }),
      provider: model.provider,
      billing: { personalRunner: true, hostCommands: false },
      registryDir: repositoryRegistryDir(),
      identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
      appVersion: "0.0.0-live",
    });
    const { app, token } = createDaemonApp(rt);
    call = async (method, path, body) => {
      const res = await app.request(`http://daemon.test${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const answer = await res.json();
      if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(answer)}`);
      return answer as never;
    };
  });
  afterAll(async () => {
    if (!model) return;
    const file = writeReport(reportDir(), "dollars-live", {
      run: model.run,
      ...evidence,
      budget: model.budget.snapshot(),
      totals: model.provider.totals(),
    });
    console.log(`dollars live report: ${file}\n${budgetLine(model.budget)}`);
    await rt.close();
  });

  live(
    "a reviewed task, its session, the Costs figures and Chat's answer say what the model's usage comes to; the limit goes up in dollars after a yes",
    async () => {
      const agentId = (await call<{ id: string }[]>("GET", "/agents"))[0]?.id ?? "";
      const project = await call<{ id: string }>("POST", "/projects", {
        name: "Ada's Bookshop",
        goal: "A small, clear website for the shop",
        repos: [folder],
      });
      const task = await call<{ id: string }>("POST", `/projects/${project.id}/tasks`, {
        title: "Add the opening hours to the page",
        outcome: "index.html shows when the shop is open",
        acceptanceCriteria: ["index.html says the shop is open Monday to Friday 9:00 to 18:00"],
        ...{ priority: "high", status: "ready", dependsOn: [], specialist: "coder" },
        ...{ budgetUsdMicro: 1_000_000, riskTier: 1 },
      });
      const started = await call<{ session: SessionView | null }>("POST", "/sessions", {
        agentId,
        projectId: project.id,
      });
      const id = started.session?.id ?? "";
      const end = performance.now() + 600_000;
      let session = await call<SessionView>("GET", `/sessions/${id}`);
      while (["running", "paused", "planned"].includes(session.status) && performance.now() < end) {
        await new Promise((r) => setTimeout(r, 300));
        session = await call<SessionView>("GET", `/sessions/${id}`);
      }
      const row = (await call<TaskView[]>("GET", `/projects/${project.id}/tasks`)).find(
        (t) => t.id === task.id,
      );
      const costs = await call<CostView>("GET", `/costs?projectId=${project.id}`);
      evidence.task = { status: row?.status, spent: row?.spent, actual: row?.actual };
      evidence.session = { status: session.status, spent: session.spent };
      evidence.costs = { totals: costs.totals, byModel: costs.byModel, byTask: costs.byTask };
      const micro = () => Math.round(model.provider.totals().usd * 1e6);
      const worked = micro();
      evidence.worked = worked;
      expect(worked).toBeGreaterThan(0);
      expect(row?.status).toBe("done");
      // Each call may round by a micro-dollar.
      const near = (n: number | undefined, to: number) =>
        expect(Math.abs((n ?? 0) - to), `${n} against ${to}`).toBeLessThanOrEqual(
          model.provider.totals().calls,
        );
      near(row?.spent?.usdMicro, worked);
      near(session.spent.usdMicro, worked);
      near(costs.totals.usdMicro, worked);
      near(
        costs.byModel.reduce((s, b) => s + b.cost.usdMicro, 0),
        worked,
      );

      const human = await call<Human>("GET", "/me");
      const say = (text: string) =>
        call<{ reply: string; pendingConfirmation?: { id: string } }>("POST", "/chat", {
          ...{ humanId: human.id, agentId, projectId: project.id, projectTab: true },
          ...{ text, source: "text" },
        });
      const answer = await say("What has the opening hours task cost so far?");
      evidence.answer = answer.reply;
      expect(answer.reply).toContain(`$${(worked / 1e6).toFixed(2)}`);
      expect(answer.reply).not.toMatch(/CHF|franc/i);

      const limit = human.monthlyCap.usdMicro / 1e6 + 10;
      const asked = await say(`raise my monthly limit to $${limit}`);
      evidence.asked = asked.reply;
      expect((await call<Human>("GET", "/me")).monthlyCap).toEqual(human.monthlyCap);
      // The card's Yes button on this PC.
      const yes = await call<{ status: string; sentence?: string }>(
        "POST",
        `/commands/${asked.pendingConfirmation?.id}/confirm`,
        { answer: "device" },
      );
      evidence.yes = yes;
      expect((await call<Human>("GET", "/me")).monthlyCap.usdMicro).toBe(limit * 1e6);
      expect(yes.sentence).toContain(`$${limit.toFixed(2)}`);

      const all = await call<CostView>("GET", "/costs");
      evidence.all = all.totals;
      near(all.totals.usdMicro, micro());
    },
    900_000,
  );
});
