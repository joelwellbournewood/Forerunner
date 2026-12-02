import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { appDirs, isForerunnerError, join, SimulatedClock } from "@forerunner/platform";
import { openStore } from "@forerunner/state";
import { FakeProvider, textReply } from "@forerunner/testenv";
import { MemoryVault } from "@forerunner/vault";
import { describe, expect, it } from "vitest";
import { composeRuntime } from "../src/daemon/compose.ts";
import { IDENTITY_FOREIGN_SENTENCE } from "../src/daemon/identity.ts";
import { createRefusedDaemonApp } from "../src/daemon/refused.ts";

const REGISTRY = join(process.cwd(), "evals", "registry");
const D_W8_1 =
  "This computer points at another person's Forerunner data. Use your own Forerunner, link the repository and choose Work together.";
/**
 * w8g-own-devices (W8f-left-68): Bob's install has no record, so nothing tells it from Ada's own
 * install from before the record: the refusal adds what to set to open one's own data.
 * w8h-own-devices-rest (W8g-od2-humanhint; changed for the design): it names the exact value, the
 * id the data has for its one person.
 */
const sentenceFor = (humanId: string) =>
  `${D_W8_1} If this is your own data from an earlier Forerunner, set FORERUNNER_HUMAN to ${humanId}, your id there, then start Forerunner again.`;

/**
 * w8-own-devices, wave 8 (W8-own-1, D-W8-1): an install pointed at another person's store does
 * not compose; its daemon still answers, and /health and the setup state say why in one
 * sentence; the setup assistant's Save renames nobody.
 */
describe("w8-own-devices, wave 8: the refused start's daemon", () => {
  const clock = new SimulatedClock("2026-11-30T09:00:00Z");

  it("answers /health with the sentence and every other route, the setup state and Save included, with 409 and the same sentence; Ada is not renamed", async () => {
    const adaHome = mkdtempSync(join(tmpdir(), "fr-refused-ada-"));
    const adaEnv = { FORERUNNER_HOME: adaHome };
    const adaStore = `sqlite:${join(adaHome, "state.sqlite")}`;
    const compose = (home: string) =>
      composeRuntime({
        env: { FORERUNNER_HOME: home },
        dirs: appDirs({ env: { FORERUNNER_HOME: home } }),
        config: null,
        clock,
        stateUrl: adaStore,
        vault: new MemoryVault(),
        provider: new FakeProvider({ replies: [textReply("ok")], clock, latency: "none" }),
        registryDir: REGISTRY,
        appVersion: "0.1.0-test",
        startServices: false,
        identity: { humanName: "Ada" },
      });
    const ada = await compose(adaEnv.FORERUNNER_HOME);
    const adaId = ada.human.id;
    await ada.close();
    const bobHome = mkdtempSync(join(tmpdir(), "fr-refused-bob-"));
    const refusal = await compose(bobHome).then(
      () => null,
      (e: unknown) => e,
    );
    expect(isForerunnerError(refusal) ? refusal.code : null).toBe("identity_foreign");
    expect((refusal as Error).message).toBe(sentenceFor(adaId));
    expect(IDENTITY_FOREIGN_SENTENCE).toBe(D_W8_1);

    const { app, token } = createRefusedDaemonApp({
      dirs: appDirs({ env: { FORERUNNER_HOME: bobHome } }),
      appVersion: "0.1.0-test",
      profile: "default",
      stateUrl: "postgres://bob:secret@db.example.test/forerunner",
      sentence: (refusal as Error).message,
      clock,
    });
    const auth = { authorization: `Bearer ${token}` };
    const health = (await (await app.request("/health")).json()) as Record<string, unknown>;
    expect(health.refused).toEqual({ code: "identity_foreign", sentence: sentenceFor(adaId) });
    expect(health.stateUrl).toBe("postgres://[REDACTED]@db.example.test/forerunner");
    expect(health.ok).toBe(true);

    const setup = await app.request("/setup", { headers: auth });
    expect(setup.status).toBe(409);
    expect(await setup.json()).toEqual({
      code: "identity_foreign",
      message: sentenceFor(adaId),
      details: {},
    });
    const save = await app.request("/setup/profile", {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ name: "Bob" }),
    });
    expect(save.status).toBe(409);
    expect(((await save.json()) as { message: string }).message).toBe(sentenceFor(adaId));
    // Without the token nothing but /health answers.
    expect((await app.request("/setup")).status).toBe(401);

    const store = await openStore({ url: adaStore, clock });
    expect(await store.human.count()).toBe(1);
    expect((await store.human.mustGet(adaId)).name).toBe("Ada");
    await store.close();
  });
});
