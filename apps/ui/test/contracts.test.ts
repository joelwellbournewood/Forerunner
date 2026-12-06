import { DAEMON_ROUTES } from "@forerunner/runtime/daemon/api-types";
import { EstimateAccuracyViewSchema } from "@forerunner/runtime/estimates/view";
import { ExtensionView as RuntimeExtensionView } from "@forerunner/runtime/extensions/types";
import { UpdatesView as RuntimeUpdatesView } from "@forerunner/runtime/update/screen";
import { describe, expect, it } from "vitest";
import {
  CatalogView,
  EstimateAccuracyView,
  ExtensionView,
  ModelWatchReportSummary,
  PROPOSED_ROUTES,
  parseChangeCard,
  pathFromSpec,
  routeSpec,
  UpdatesView,
  verbFromSpec,
} from "../src/api/contracts.ts";
import {
  CATALOG,
  ESTIMATES,
  EXTENSIONS,
  MODEL_WATCH_REPORTS,
  UPDATES_FEED,
  UPDATES_STATUS,
} from "./fixtures.ts";

/**
 * Drift guard (ADR 0032): the UI mirrors schemas from runtime modules the browser cannot
 * import. Every fixture must satisfy both the runtime's schema and the mirror, so a field
 * added on one side fails here before it fails on a screen.
 */
describe("contract mirrors", () => {
  it("extensions: the fixtures satisfy the runtime schema and the mirror", () => {
    for (const e of EXTENSIONS) {
      expect(RuntimeExtensionView.safeParse(e).success).toBe(true);
      expect(ExtensionView.safeParse(e).success).toBe(true);
    }
    expect(CatalogView.safeParse(CATALOG).success).toBe(true);
    const mirrorKeys = Object.keys(ExtensionView.shape).sort();
    const runtimeKeys = Object.keys(RuntimeExtensionView.shape).sort();
    expect(mirrorKeys).toEqual(runtimeKeys);
  });

  it("updates: the fixtures satisfy the runtime schema and the mirror", () => {
    for (const v of [UPDATES_STATUS, UPDATES_FEED]) {
      expect(RuntimeUpdatesView.safeParse(v).success).toBe(true);
      expect(UpdatesView.safeParse(v).success).toBe(true);
    }
    expect(Object.keys(UpdatesView.shape).sort()).toEqual(
      Object.keys(RuntimeUpdatesView.shape).sort(),
    );
  });

  it("estimates: the fixture satisfies the runtime schema and the mirror", () => {
    expect(EstimateAccuracyViewSchema.safeParse(ESTIMATES).success).toBe(true);
    expect(EstimateAccuracyView.safeParse(ESTIMATES).success).toBe(true);
    const bad = { ...ESTIMATES, overall: { ...ESTIMATES.overall, within_25_pct_share: 2 } };
    expect(EstimateAccuracyView.safeParse(bad).success).toBe(false);
  });

  it("model watch summaries parse and reject a negative count", () => {
    for (const r of MODEL_WATCH_REPORTS)
      expect(ModelWatchReportSummary.safeParse(r).success).toBe(true);
    expect(
      ModelWatchReportSummary.safeParse({ ...MODEL_WATCH_REPORTS[0], recommendations: -1 }).success,
    ).toBe(false);
  });
});

describe("proposed routes", () => {
  it("are only the routes the daemon does not list, and follow the daemon's path once it does", () => {
    for (const name of Object.keys(PROPOSED_ROUTES)) {
      expect(name in DAEMON_ROUTES).toBe(false);
    }
    // Names the daemon serves now are no longer proposed here: the pages read `DAEMON_ROUTES`.
    for (const served of [
      "reviews",
      "memory",
      "updateLesson",
      "deleteLesson",
      "changes",
      "undoChange",
      "dataAssets",
      "registerDataAsset",
      "removeDataAsset",
      "milestones",
      "changeMilestone",
      "performance",
      // Served since U-004 to U-006 (docs/status/UPDATE-LOG.md).
      "queue",
      "enqueue",
      "dismissQueueItem",
      "docs",
      "doc",
      "importData",
    ]) {
      expect(served in DAEMON_ROUTES).toBe(true);
      expect(served in PROPOSED_ROUTES).toBe(false);
    }
    expect(routeSpec("reviews")).toBe(DAEMON_ROUTES.reviews);
    expect(routeSpec("queue")).toBe(DAEMON_ROUTES.queue);
  });

  it("fills params and drops the query hints", () => {
    expect(pathFromSpec(routeSpec("queue"), { id: "p 1" })).toBe("/projects/p%201/queue");
    expect(pathFromSpec(routeSpec("doc"), { id: "p", path: "docs/overview.md" })).toBe(
      "/projects/p/docs/docs%2Foverview.md",
    );
    expect(pathFromSpec("GET /performance?projectId= (PerformanceView)")).toBe("/performance");
    expect(verbFromSpec(DAEMON_ROUTES.removeDataAsset)).toBe("DELETE");
    expect(() => pathFromSpec(routeSpec("docs"), {})).toThrow(/missing param id/);
  });
});

describe("change cards", () => {
  it("parses the daemon's card leniently and rejects non-objects", () => {
    expect(parseChangeCard(null)).toBeNull();
    expect(parseChangeCard("x")).toBeNull();
    const card = parseChangeCard({
      command: "budget.set",
      what: "the session budget",
      oldValue: "CHF 5.00",
      newValue: "CHF 20.00",
      scope: "session",
      impact: { risk: "medium", costChfMicro: 15_000_000 },
      sentence: "Raised the session budget. Undo.",
      extra: "ignored but kept",
    });
    expect(card?.scopeLabel).toBe("");
    expect(card?.duration).toBe("permanent");
    expect(card?.impact.risk).toBe("medium");
    expect(card?.reversible).toBe(true);
    expect(parseChangeCard({ impact: { risk: "extreme" } })).toBeNull();
  });
});

/**
 * Source discovery (spec A.4): the UI reads the daemon's own schemas from `daemon/api-types`
 * (no mirror); the fixtures the fake daemon serves must satisfy them, and the route table
 * names every route the client calls.
 */
describe("source discovery contract", () => {
  it("the fixtures satisfy the daemon's schemas and the routes exist", async () => {
    const { SourceView, SourceCandidateView, SOURCES_ROUTES } = await import(
      "@forerunner/runtime/daemon/api-types"
    );
    const { SOURCES, SOURCE_CANDIDATES } = await import("./fixtures.ts");
    for (const s of SOURCES) expect(SourceView.safeParse(s).success).toBe(true);
    for (const c of SOURCE_CANDIDATES) expect(SourceCandidateView.safeParse(c).success).toBe(true);
    for (const name of [
      "sources",
      "addSource",
      "source",
      "scanSource",
      "sourceCandidates",
      "acceptCandidate",
      "removeSource",
    ] as const) {
      const spec = DAEMON_ROUTES[name];
      const verb = spec.slice(0, spec.indexOf(" "));
      const path = spec.slice(spec.indexOf(" ") + 1).split(/[ ?]/)[0];
      expect(SOURCES_ROUTES).toContain(`${verb} ${path}`);
    }
  });
});

/**
 * d1109-oversize-start (OS-3): the fake daemon's Start check answers the shapes the real one
 * does (`oversized` with its warning, each left-out task's `why` and `sentence`), parsed by the
 * daemon's own schema; the real daemon's answer is parsed the same way in
 * real-daemon-sessions.test.ts ("d1109-oversize-start, run C").
 */
describe("d1109-oversize-start, run C: the Start check's larger task", () => {
  it("the fake daemon's answer parses with the daemon's schema and carries the warning and the reasons", async () => {
    const { StartCheckView } = await import("@forerunner/runtime/daemon/api-types");
    const { createHarness } = await import("./helpers.tsx");
    const { money } = await import("./fixtures.ts");
    const harness = createHarness();
    const ready = harness.daemon.state.tasks.find((t) => t.id === "task_3");
    if (!ready) throw new Error("fixture changed");
    ready.title = "Build the shop";
    ready.estimate = money(7_500_000);
    harness.daemon.state.tasks.push({
      ...ready,
      id: "task_big2",
      title: "Big two",
      estimate: money(11_250_000),
      priority: "low",
    });
    const res = await harness.daemon.app.request("/projects/proj_atlas/start-check", {
      headers: { authorization: "Bearer test-token" },
    });
    const view = StartCheckView.parse(await res.json());
    expect(view.blocked).toBeNull();
    expect(view.oversized).toMatchObject({
      title: "Build the shop",
      // d1116-budget-all (BA-10): with its review part (before: 6_000_000).
      estimate: { chfMicro: 6_072_000 },
      room: { chfMicro: 4_000_000 },
      after: false,
      sentence:
        '"Build the shop" needs about CHF 6.07, more than this session\'s work budget of CHF 4.00: it works until that budget is used, keeps its work, and asks you to continue.',
    });
    // d1109-oversize-pause (OP-0): the second larger task comes after the first (before:
    // "one_large", 'one task that large runs a session, so it waits for the next one.').
    expect(view.overBudget.map((t) => [t.title, t.why])).toEqual([
      ["Build the shop", "oversized"],
      ["Big two", "after_large"],
    ]);
    expect(view.overBudget[1]?.sentence).toBe(
      '"Big two" comes after it: it runs if "Build the shop" leaves budget, else in your next session.',
    );
    expect(view.oversized?.comesAfter).toEqual(["Big two"]);
    expect(view.oversized?.afterSentence).toBe(view.overBudget[1]?.sentence);
  });
});

describe("d1109-chat-recall, run C: a reply's sources", () => {
  it("the fake daemon's chat reply and conversation turn carry the records a reply rests on, parsed by the daemon's schemas", async () => {
    const { ChatReplyView, ConversationView } = await import(
      "@forerunner/runtime/daemon/api-types"
    );
    const { createHarness } = await import("./helpers.tsx");
    const harness = createHarness();
    const source = {
      kind: "card",
      title: '"Ask for the opening hours" needs your answers',
      date: "5 Nov",
      link: "/inbox?answered=req_1",
    };
    harness.daemon.state.nextChatReply = "You answered Mon to Fri 9 to 18 on 5 Nov.";
    harness.daemon.state.nextChatSources = [source];
    const headers = { authorization: "Bearer test-token", "content-type": "application/json" };
    const res = await harness.daemon.app.request("/chat", {
      method: "POST",
      headers,
      body: JSON.stringify({
        humanId: "human_1",
        agentId: "agent_alice",
        projectId: "proj_atlas",
        projectTab: true,
        text: "what did I answer about the opening hours?",
        source: "text",
      }),
    });
    expect(ChatReplyView.parse(await res.json()).sources).toEqual([source]);
    const view = await harness.daemon.app.request("/projects/proj_atlas/conversation", { headers });
    expect(ConversationView.parse(await view.json()).turns.at(-1)?.reply?.sources).toEqual([
      source,
    ]);
  });
});

describe("l4-github-link, run L4 (L4-creds-23): the fake daemon's onerepo answers", () => {
  it("a together project's Docs rows and the import's link refusal parse with the daemon's schemas, in the daemon's shape (real-daemon-repository.test.ts asserts the daemon's own: C2-left-13 and OR-04)", async () => {
    const { DocView, ErrorBody } = await import("@forerunner/runtime/daemon/api-types");
    const { createHarness } = await import("./helpers.tsx");
    const harness = createHarness();
    const KITE = "01a1a000-0000-7000-8000-00000000c1ab";
    harness.daemon.state.repositoryElsewhere["o/kite"] = {
      ids: [KITE],
      name: "Kite club",
      lastActive: null,
      otherAccount: null,
      canWorkTogether: true,
      canTakeOver: false,
    };
    const call = (path: string, init: RequestInit = {}) =>
      harness.daemon.app.request(path, {
        ...init,
        headers: { authorization: "Bearer test-token", "content-type": "application/json" },
      });
    const made = await call("/projects", {
      method: "POST",
      body: JSON.stringify({
        name: "Kites",
        goal: "Kites",
        repos: ["o/kite"],
        together: { project: KITE },
      }),
    });
    expect(made.status).toBe(201);
    const rows = DocView.array().parse(await (await call(`/projects/${KITE}/docs`)).json());
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows.filter((d) => d.path !== "docs/status.md"))
      expect({ exists: r.exists, notWrittenHere: r.notWrittenHere, note: r.note }).toEqual({
        exists: false,
        notWrittenHere: true,
        note: 'The other Forerunner of "Kite club" writes this doc on GitHub; this project does not write docs.',
      });
    // w8-status-write (W8-write-6): the Status row is the project's own, as the daemon's.
    const status = rows.find((d) => d.path === "docs/status.md");
    expect({
      exists: status?.exists,
      notWrittenHere: status?.notWrittenHere,
      note: status?.note,
    }).toEqual({
      exists: false,
      notWrittenHere: undefined,
      note: "Status on GitHub: the status issue is written when a task starts or a session ends.",
    });
    const refused = await call("/projects/proj_beacon/data/import", {
      method: "POST",
      body: JSON.stringify({ source: "github", locator: "org/atlas" }),
    });
    expect(refused.status).toBe(409);
    const body = ErrorBody.parse(await refused.json());
    expect(body).toEqual({
      code: "conflict",
      message: 'org/atlas is already the project "Atlas". Open it, or add this to it as new work.',
      details: { cause: "repository_in_use", projectId: "proj_atlas", projectName: "Atlas" },
    });
  });
});

describe("l4-github-carried, run L4", () => {
  it("L4e-left-10: the fake daemon's import refuses a repository on another host in the daemon's shape (cause other_host), as it refuses one in use", async () => {
    const { ErrorBody } = await import("@forerunner/runtime/daemon/api-types");
    const { createHarness } = await import("./helpers.tsx");
    const harness = createHarness();
    const refused = await harness.daemon.app.request("/projects/proj_beacon/data/import", {
      method: "POST",
      headers: { authorization: "Bearer test-token", "content-type": "application/json" },
      body: JSON.stringify({ source: "github", locator: "https://gitlab.com/o/site" }),
    });
    // Before: 200 with a made-up clone of gitlab.com/o/site.
    expect(refused.status).toBe(409);
    expect(ErrorBody.parse(await refused.json())).toEqual({
      code: "conflict",
      message:
        "Forerunner works with repositories on github.com, not gitlab.com. Link a GitHub repository or a folder.",
      details: { cause: "other_host" },
    });
  });
});
