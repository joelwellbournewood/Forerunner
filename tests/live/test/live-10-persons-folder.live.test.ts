import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SystemClock } from "@forerunner/platform";
import {
  composeRuntime,
  type RuntimeApp,
  SDK_RUN_PROVIDER,
  SECRET_NAMES,
} from "@forerunner/runtime";
import type {
  SessionView,
  TaskTakeOutAnswer,
  TaskView,
} from "@forerunner/runtime/daemon/api-types";
import { createDaemonApp } from "@forerunner/runtime/daemon/server";
import { MemoryVault } from "@forerunner/vault";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { budgetLine } from "../src/budget.ts";
import { loadBuildEnv } from "../src/env.ts";
import {
  type LiveProvider,
  liveProvider,
  RM_TREE,
  repositoryRegistryDir,
  scrubHostSessionEnv,
  subscriptionSpendRow,
} from "../src/harness.ts";
import { liveEnabled, reportDir, SKIP_REASON, writeReport } from "../src/report.ts";

/**
 * W1 (ADR 0127): a project in the person's own folder, with the real model through the real daemon
 * and its routes: on the API key, and on the subscription (Claude Code's own tools and hooks). One task adds opening hours to a shop's page while the
 * person saves files of their own beside it; the work is taken out and put back; a second task is
 * cancelled while it runs, and the cancel is undone. About USD 0.30.
 */
const LIVE = liveEnabled();

const PAGE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Ada's Bookshop</title>
    <link rel="stylesheet" href="style.css">
  </head>
  <body>
    <h1>Ada's Bookshop</h1>
    <p>New and second-hand books in the old town of Zürich.</p>
    <h2>Visit us</h2>
    <p>Münstergasse 12, Zürich</p>
  </body>
</html>
`;

describe.each(["key", "subscription"] as const)(
  `a project in the person's own folder, live, on the %s${LIVE ? "" : ` (${SKIP_REASON})`}`,
  (how) => {
    const token = how === "subscription" ? (loadBuildEnv()?.subscriptionToken ?? null) : null;
    const on = LIVE && (how === "key" || !!token);
    const live = it.skipIf(!on);
    let model: LiveProvider;
    let rt: RuntimeApp;
    /** A route of the daemon, as the app calls it. */
    let call: <T>(method: "GET" | "POST", path: string, body?: object) => Promise<T>;
    let root = "";
    let folder = "";
    const evidence: Record<string, unknown> = {};
    const sessions: string[] = [];
    const list = () => readdirSync(folder, { recursive: true }).map(String).sort();
    const read = (f: string) => readFileSync(join(folder, f), "utf8");

    async function until(what: string, ok: () => Promise<boolean> | boolean, ms = 600_000) {
      const end = performance.now() + ms;
      while (performance.now() < end) {
        if (await ok()) return;
        await new Promise((r) => setTimeout(r, 200));
      }
      throw new Error(`timed out waiting for ${what}`);
    }
    const lines = async (id: string) =>
      (await call<{ text: string }[]>("GET", `/sessions/${id}/events`)).map((e) => e.text);
    const taskOf = async (projectId: string, id: string) => {
      const t = (await call<TaskView[]>("GET", `/projects/${projectId}/tasks`)).find(
        (x) => x.id === id,
      );
      if (!t) throw new Error("no such task");
      return t;
    };
    async function start(projectId: string) {
      const agentId = (await call<{ id: string }[]>("GET", "/agents"))[0]?.id ?? "";
      const started = await call<{ session: SessionView | null }>("POST", "/sessions", {
        agentId,
        projectId,
      });
      sessions.push(started.session?.id ?? "");
      return started.session?.id ?? "";
    }
    const ended = async (id: string) =>
      !["running", "paused", "planned"].includes(
        (await call<SessionView>("GET", `/sessions/${id}`)).status,
      );

    beforeAll(async () => {
      if (!on) return;
      model = liveProvider();
      // Claude Code runs as a process of its own: not as the session this may itself run in.
      if (token) scrubHostSessionEnv();
      root = mkdtempSync(join(tmpdir(), "fr-live-folder-"));
      const home = join(root, "home");
      folder = join(root, "Adas Büro", "Bookshop site");
      mkdirSync(home, { recursive: true });
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, "index.html"), PAGE);
      writeFileSync(join(folder, "style.css"), "body { font-family: Georgia, serif; }\n");
      writeFileSync(join(folder, "Preise für März.csv"), "Roman;12\nKrimi;10\n");
      const env = { FORERUNNER_HOME: home };
      rt = await composeRuntime({
        env,
        dirs: appDirs({ env }),
        config: null,
        clock: new SystemClock(),
        stateUrl: `sqlite:${join(home, "state.sqlite")}`,
        vault: new MemoryVault({
          [SECRET_NAMES.anthropic]: model.credentials.apiKey,
          ...(token ? { [SECRET_NAMES.anthropicOauth]: token } : {}),
        }),
        provider: model.provider,
        billing: { personalRunner: true, hostCommands: false },
        registryDir: repositoryRegistryDir(),
        identity: { humanName: "Ada", timezone: "Europe/Zurich", agentName: "Alice" },
        appVersion: "0.0.0-live",
      });
      const { app, token: pass } = createDaemonApp(rt);
      call = async (method, path, body) => {
        const res = await app.request(`http://daemon.test${path}`, {
          method,
          headers: { authorization: `Bearer ${pass}`, "content-type": "application/json" },
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        const answer = await res.json();
        if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(answer)}`);
        return answer as never;
      };
    });
    afterAll(async () => {
      if (!model) return;
      const file = writeReport(reportDir(), `persons-folder-live-${how}`, {
        run: model.run,
        ...evidence,
        budget: model.budget.snapshot(),
        totals: model.provider.totals(),
      });
      console.log(`persons-folder live report: ${file}\n${budgetLine(model.budget)}`);
      for (const id of sessions)
        for (const run of await rt.store.run.forSession(id))
          if (run.provider === SDK_RUN_PROVIDER)
            model.ledger.append(
              subscriptionSpendRow(run, model.run, new SystemClock().nowIso().slice(0, 10)),
            );
      await rt.close();
      rmSync(root, RM_TREE);
    });

    live(
      "a task's work lands in the folder and nothing else does; it goes out and comes back; a cancel takes the run's work out and its Undo brings it back",
      async () => {
        const project = await call<{ id: string }>("POST", "/projects", {
          name: "Ada's Bookshop",
          goal: "A small, clear website for the shop",
          repos: [folder],
        });
        const add = (title: string, outcome: string, acceptanceCriteria: string[]) =>
          call<{ id: string }>("POST", `/projects/${project.id}/tasks`, {
            ...{ title, outcome, acceptanceCriteria, priority: "high", status: "ready" },
            ...{ dependsOn: [], budgetUsdMicro: 1_000_000, specialist: "coder", riskTier: 0 },
          });
        const before = list();
        const hours = await add(
          "Add the opening hours to the page",
          "index.html shows when the shop is open",
          [
            "index.html says the shop is open Monday to Friday 9:00 to 18:00 and Saturday 10:00 to 16:00",
          ],
        );
        const first = await start(project.id);
        await until("the first step", async () =>
          (await lines(first)).some((l) => /^read /.test(l)),
        );
        writeFileSync(join(folder, "Notizen.txt"), "Drucker anrufen\n");
        writeFileSync(join(folder, "Preise für März.csv"), "Roman;13\nKrimi;10\n");
        await until("the session to end", () => ended(first));
        evidence.first = await lines(first);
        const done = await taskOf(project.id, hours.id);
        evidence.firstTask = { status: done.status, display: done.display };
        evidence.page = read("index.html");
        evidence.files = list();
        const runs = await rt.store.run.forSession(first);
        evidence.runs = runs.map((x) => [x.specialist, x.model, x.provider]);
        expect(runs.some((x) => x.provider === SDK_RUN_PROVIDER)).toBe(how === "subscription");
        expect(done.status, (evidence.first as string[]).join("\n")).toBe("done");
        expect(read("index.html")).toMatch(/18:00/);
        expect(read("index.html")).toContain("Münstergasse 12, Zürich");
        expect(list()).toEqual([...before, "Notizen.txt"].sort());
        expect(read("Notizen.txt")).toBe("Drucker anrufen\n");
        expect(read("Preise für März.csv")).toBe("Roman;13\nKrimi;10\n");

        const withHours = read("index.html");
        const out = await call<TaskTakeOutAnswer>("POST", `/tasks/${hours.id}/take-out`, {});
        evidence.takenOut = out.sentence;
        expect(read("index.html")).toBe(PAGE);
        const back = await call<TaskTakeOutAnswer>("POST", `/tasks/${hours.id}/put-back`, {});
        evidence.putBack = back.sentence;
        expect(read("index.html")).toBe(withHours);

        const about = await add(
          "Write an about page",
          "about.html tells who runs the shop, and index.html links to it",
          [
            "about.html has a heading and two short paragraphs about Ada, who runs the shop since 2009",
            "index.html links to about.html",
          ],
        );
        const second = await start(project.id);
        await until("the page to be written", () => existsSync(join(folder, "about.html")));
        await until("the step to end", async () =>
          (await lines(second)).some((l) => l.includes("about.html")),
        );
        const running = await taskOf(project.id, about.id);
        const cancelled = await call<{
          change?: { sentence: string; undoToken?: string | null };
        }>("POST", `/tasks/${about.id}/action`, { action: "cancel", version: running.version });
        evidence.cancelled = cancelled.change?.sentence;
        await until("the session to end", () => ended(second));
        evidence.second = await lines(second);
        expect(existsSync(join(folder, "about.html"))).toBe(false);
        expect(read("index.html")).toBe(withHours);
        const undone = await call("POST", `/changes/${cancelled.change?.undoToken}/undo`, {});
        evidence.undone = undone;
        await until("the page to be back", () => existsSync(join(folder, "about.html")), 30_000);
        expect(list().filter((f) => f.includes("forerunner"))).toEqual([]);
      },
      1_200_000,
    );
  },
);
