import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, join, SimulatedClock } from "@forerunner/platform";
import { FakeProvider } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { afterEach, describe, expect, it } from "vitest";
import { composeRuntime, type RuntimeApp } from "../src/daemon/compose.ts";
import { createDaemonApp } from "../src/daemon/server.ts";

/** The daemon around a deleted project (ADR 0095), a sign-in's return (0094), bulk effort (0096). */

const apps: RuntimeApp[] = [];
afterEach(async () => {
  for (const rt of apps.splice(0)) await rt.close();
});

async function daemon() {
  const home = mkdtempSync(join(tmpdir(), "fr-project-delete-"));
  const clock = new SimulatedClock("2027-01-02T08:00:00Z");
  const rt = await composeRuntime({
    env: { FORERUNNER_HOME: home },
    dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
    config: null,
    clock,
    stateUrl: "sqlite::memory:",
    vault: new MemoryVault(),
    provider: new FakeProvider({ clock, latency: "none" }),
    registryDir: join(process.cwd(), "evals", "registry"),
    identity: { humanName: "J", timezone: "Europe/Zurich", agentName: "Alice" },
    appVersion: "0.1.0-test",
  });
  apps.push(rt);
  const { app, token } = createDaemonApp(rt);
  const call = async (path: string, body?: unknown) => {
    const res = await app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, json: (await res.json()) as never as Record<string, unknown> };
  };
  const run = (name: string, params: Record<string, unknown>) =>
    call("/commands/execute", { commands: [{ name, params }], source: "ui", confirm: "tap" });
  const names = async (query = "") =>
    ((await call(`/projects${query}`)).json as never as { name: string }[]).map((p) => p.name);
  return { rt, app, call, run, names };
}

describe("a deleted project in the daemon", () => {
  it("leaves the lists, the inbox and the schedules, starts nothing, and comes back whole", async () => {
    const d = await daemon();
    const created = await d.call("/projects", { name: "Old idea", goal: "x" });
    const id = created.json.id as string;
    await d.rt.store.project.patch(id, {
      settings: { handover: { enabled: true }, browser: { allowedDomains: ["old.example"] } },
    });
    await d.rt.store.humanRequest.insert({
      kind: "info",
      human_id: d.rt.human.id,
      project_id: id,
      why: "Which one?",
      blocking: true,
      status: "open",
    });
    const blocking = async () => (await d.call("/inbox")).json.blockingCount;
    expect(await blocking()).toBe(1);
    expect((await d.rt.jobs.refreshSchedules()).handover).toHaveLength(1);

    expect((await d.run("project.archive", { project: id })).json.status).toBe("done");
    expect(await d.names()).not.toContain("Old idea");
    expect(await d.names("?status=archived")).toEqual(["Old idea"]);
    expect(await blocking()).toBe(0);
    expect((await d.rt.jobs.refreshSchedules()).handover).toEqual([]);
    const start = await d.call("/sessions", { agentId: d.rt.agent.id, projectId: id });
    expect(start.status).toBe(409);
    expect(start.json.message).toMatch(/Old idea is deleted/);
    const again = await d.call("/projects", { name: "Old idea", goal: "y" });
    expect(again.status).toBe(409);
    expect(again.json.message).toMatch(/deleted project named Old idea/);

    expect((await d.run("project.restore", { project: "Old idea" })).json.status).toBe("done");
    expect(await d.names()).toContain("Old idea");
    expect(await blocking()).toBe(1);
  });

  it("sets every specialist's effort in one command, within each one's limit", async () => {
    const d = await daemon();
    const r = await d.run("model.effort.set", { targets: "all", value: "max" });
    expect(r.json.status).toBe("done");
    const view = (await d.call("/settings/models")).json as never as {
      specialists: { maxEffort: string; settings: { effort: { value: string } } }[];
    };
    expect(view.specialists.length).toBeGreaterThan(5);
    for (const s of view.specialists) expect(s.settings.effort.value).toBe(s.maxEffort);
  });

  it("lets a browser without the token reach the sign-in's return and nothing else", async () => {
    const d = await daemon();
    const at = (path: string, method = "GET") =>
      d.app.request(`http://127.0.0.1:4000${path}`, { method });
    const back = await at("/extensions/oauth/callback?code=c&state=made-up");
    expect(back.status).toBe(400);
    expect(await back.text()).toContain("no longer waiting");
    expect((await at("/extensions/oauth/callback", "POST")).status).toBe(401);
    expect((await at("/extensions/oauth/callback/../catalog")).status).toBe(401);
    expect((await at("/extensions")).status).toBe(401);
  });
});
