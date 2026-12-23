import { cpSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, SimulatedClock } from "@forerunner/platform";
import type { StateStore } from "@forerunner/state";
import { afterAll, describe, expect, it, vi } from "vitest";
import { composeSandbox, installMark } from "../src/daemon/sandbox-wiring.ts";
import { FakeContainerEngine } from "../src/sandbox/fake-engine.ts";

/**
 * F103 (ADR 0131), the review of 2026-12-23: what a crashed Forerunner left in Docker is ended
 * by its own install only, and an engine that refuses once is asked again before the next plan.
 */
const root = mkdtempSync(join(tmpdir(), "fr-left-over-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("what a stopped Forerunner left in Docker", () => {
  it("each data folder is an install of its own, also at the same path on a shared engine", () => {
    const data = join(root, "data");
    const mine = installMark(data);
    expect(installMark(data)).toBe(mine);
    // Another computer's folder at the same path (here: this one moved away and made anew).
    renameSync(data, join(root, "moved"));
    expect(installMark(data)).not.toBe(mine);
    // A copied folder keeps the file, and is another install at its own path.
    cpSync(data, join(root, "copy"), { recursive: true });
    expect(installMark(join(root, "copy"))).not.toBe(installMark(data));
  });

  it("is asked for again before the next plan when the engine refused, and not after it worked", async () => {
    const engine = new FakeContainerEngine({ registry: {} });
    let refuse = true;
    const lists: string[] = [];
    const run: typeof engine.run = async (argv, opts) => {
      if (argv[1] === "ps" && argv.includes("label=forerunner.home=abc")) {
        lists.push(refuse ? "refused" : "listed");
        if (refuse) return { ...(await engine.run(["docker", "version"], opts)), code: 1 };
        return { ...(await engine.run(["docker", "version"], opts)), code: 0, stdout: "" };
      }
      return engine.run(argv, opts);
    };
    const sandbox = await composeSandbox({
      env: { FORERUNNER_RUNNER_IMAGE: "registry.example/forerunner-runner:test" },
      clock: new SimulatedClock("2026-10-31T08:00:00Z"),
      store: { humanRequest: { list: async () => [] } } as unknown as StateStore,
      humanId: "human",
      home: "abc",
      clearLeft: true,
      run,
      which: engine.which,
    });
    await sandbox.readiness.check();
    await vi.waitFor(() => expect(lists).toEqual(["refused"]));
    refuse = false;
    // The warning is written once the refusal is known: the next plan asks again.
    await vi.waitFor(async () => {
      await sandbox.gate.check();
      expect(lists).toEqual(["refused", "listed"]);
    });
    await sandbox.gate.check();
    await sandbox.gate.check();
    expect(lists).toEqual(["refused", "listed"]);
    await sandbox.close();
  });
});
