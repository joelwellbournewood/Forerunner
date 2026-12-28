import { readdirSync } from "node:fs";
import { join } from "@forerunner/platform/paths";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { PutSkillUsesSchema } from "../../../packages/runtime/src/skills/uses.ts";
import type { VoiceStatusView } from "../src/api/client.ts";
import { specialistName } from "../src/lib/task-actions.ts";
import { summarizePermissions, voiceBadges } from "../src/pages/ExtensionsPage.tsx";
import { EXTENSIONS, VOICE_STATUS } from "./fixtures.ts";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * The daemon's status once the `voice-deepgram` row is no longer the panel's choice (switched
 * off or removed): nothing preferred, the local STT in force by the policy, Kokoro unchanged.
 */
const LOCAL_STT_STATUS: VoiceStatusView = {
  ...VOICE_STATUS,
  reason:
    'local provider "faster-whisper": faster_whisper importable; local provider "kokoro": kokoro importable',
  stt: {
    name: "faster-whisper",
    kind: "local",
    policy: "local",
    reason: 'local provider "faster-whisper": faster_whisper importable',
  },
  preferences: { stt: null, tts: null, skipped: [] },
};

describe("Extensions panel", () => {
  it("summarises permissions by count", () => {
    const github = EXTENSIONS[0];
    if (!github) throw new Error("fixture");
    expect(summarizePermissions(github.permissions)).toBe(
      "2 tools · 2 action classes · 1 domains · 1 secrets · 2 scopes",
    );
    expect(
      summarizePermissions({
        tools: [],
        actionClasses: [],
        domains: [],
        paths: [],
        secrets: [],
        scopes: [],
      }),
    ).toBe("no permissions");
  });

  it("lists every kind with status, version, cost and permissions, pending first for approval", async () => {
    renderApp("/extensions");
    const rows = await screen.findAllByTestId("extension");
    expect(rows).toHaveLength(6);
    const github = rows.find((r) => r.dataset.extensionId === "ext_github");
    if (!github) throw new Error("no github row");
    expect(github).toHaveAttribute("data-kind", "connector");
    expect(within(github).getByTestId("extension-status")).toHaveTextContent("enabled");
    expect(github).toHaveTextContent("v1.4.0");
    expect(github).toHaveTextContent("$1.00");
    expect(within(github).getByTestId("extension-permissions")).toHaveTextContent("2 tools");
    expect(within(github).getByTestId("extension-toggle")).toHaveAttribute("aria-checked", "true");
    // U-023: the model provider is set in setup; the group says so and lists no switch.
    const models = screen.getByTestId("extensions-group-model_provider");
    expect(within(models).getByTestId("extensions-model-pointer")).toHaveTextContent(
      "set in Settings",
    );
    expect(within(models).queryByTestId("extension")).toBeNull();
    expect(screen.getByTestId("extensions-group-skill")).toHaveTextContent("pdf-tools");
    expect(screen.getByTestId("extensions-group-specialist")).toHaveTextContent("researcher");
    expect(screen.getByTestId("extensions-pending")).toHaveTextContent(
      "1 waiting for your approval",
    );
    const slack = rows.find((r) => r.dataset.extensionId === "ext_slack");
    if (!slack) throw new Error("no slack row");
    expect(within(slack).getByTestId("extension-review")).toHaveTextContent("high risk");
    expect(within(slack).getByTestId("extension-review")).toHaveTextContent(
      "needs secret:slack_token",
    );
    expect(within(slack).getByTestId("extension-approve")).toBeInTheDocument();
  });

  it("toggles an extension and removes one after a confirmation", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const rows = await screen.findAllByTestId("extension");
    const github = rows.find((r) => r.dataset.extensionId === "ext_github");
    if (!github) throw new Error("no github row");
    await user.click(within(github).getByTestId("extension-toggle"));
    await waitFor(() =>
      expect(within(github).getByTestId("extension-toggle")).toHaveAttribute(
        "aria-checked",
        "false",
      ),
    );
    expect(postedCalls(harness, "/extensions/ext_github/toggle")[0]?.body).toEqual({
      enabled: false,
    });
    expect(within(github).getByTestId("extension-status")).toHaveTextContent("disabled");

    const browser = rows.find((r) => r.dataset.extensionId === "ext_browser");
    if (!browser) throw new Error("no browser row");
    await user.click(within(browser).getByTestId("extension-remove"));
    await user.click(within(browser).getByTestId("extension-remove-confirm"));
    await waitFor(() => expect(screen.getAllByTestId("extension")).toHaveLength(5));
    expect(postedCalls(harness, "/extensions/ext_browser")[0]?.method).toBe("DELETE");
  });

  it("points to Settings → Voice for voice, and each cloud voice row says whether it is in force (U-023, spec O.4)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const rows = await screen.findAllByTestId("extension");
    // One place for voice: the providers in force are shown in Settings -> Voice, not here.
    const capabilities = screen.getByTestId("extensions-group-capability");
    expect(screen.queryByTestId("voice-providers")).toBeNull();
    const pointer = within(capabilities).getByTestId("extensions-voice-pointer");
    expect(pointer).toHaveTextContent("Settings → Voice");
    expect(within(pointer).getByRole("link", { name: "Settings → Voice" })).toHaveAttribute(
      "href",
      "/settings",
    );
    const deepgram = rows.find((r) => r.dataset.extensionId === "ext_voice_deepgram");
    if (!deepgram) throw new Error("no voice row");
    await waitFor(() =>
      expect(within(deepgram).getByTestId("extension-voice")).toHaveTextContent("in force for STT"),
    );
    const browser = rows.find((r) => r.dataset.extensionId === "ext_browser");
    expect(browser && within(browser).queryByTestId("extension-voice")).toBeNull();

    // Switched off in the panel: the daemon reports the row skipped as switched off and the
    // toggle re-reads the status, so the row says why it is no longer in force.
    harness.daemon.state.voiceStatus = {
      ...LOCAL_STT_STATUS,
      preferences: {
        stt: null,
        tts: null,
        skipped: [
          {
            extensionId: "ext_voice_deepgram",
            extension: "voice-deepgram",
            side: "stt",
            provider: "deepgram",
            reason: "switched off in Extensions",
          },
        ],
      },
    };
    await user.click(within(deepgram).getByTestId("extension-toggle"));
    await waitFor(() =>
      expect(within(deepgram).getByTestId("extension-voice")).toHaveTextContent(
        "not in force for STT: switched off in Extensions",
      ),
    );
    // A change the daemon reports (no toggle here) re-reads it too.
    harness.daemon.state.voiceStatus = LOCAL_STT_STATUS;
    harness.store.dispatch({ type: "extension.changed" });
    await waitFor(() => expect(within(deepgram).queryByTestId("extension-voice")).toBeNull());
  });

  it("voiceBadges: in force, preferred but fallen back, skipped with the reason, nothing for other rows", () => {
    const row = { id: "ext_voice_deepgram" };
    expect(voiceBadges(row, null)).toEqual([]);
    expect(voiceBadges({ id: "ext_browser" }, VOICE_STATUS)).toEqual([]);
    expect(voiceBadges(row, VOICE_STATUS)).toEqual([{ tone: "good", text: "in force for STT" }]);
    // Preferred by the row but the registry fell back (the probe failed): say so with its reason.
    expect(
      voiceBadges(row, {
        ...VOICE_STATUS,
        stt: {
          name: "faster-whisper",
          kind: "local",
          policy: "local",
          reason:
            'preferred "deepgram" unavailable (socket refused); local provider "faster-whisper": ok',
        },
      }),
    ).toEqual([
      {
        tone: "warn",
        text: 'preferred for STT, not in force: preferred "deepgram" unavailable (socket refused); local provider "faster-whisper": ok',
      },
    ]);
    expect(
      voiceBadges(row, {
        ...VOICE_STATUS,
        preferences: {
          stt: null,
          tts: null,
          skipped: [
            {
              extensionId: "ext_voice_deepgram",
              extension: "voice-deepgram",
              side: "stt",
              provider: "deepgram",
              reason: "overridden by FORERUNNER_VOICE_STT=fake-stt",
            },
          ],
        },
      }),
    ).toEqual([
      { tone: "warn", text: "not in force for STT: overridden by FORERUNNER_VOICE_STT=fake-stt" },
    ]);
    // A switched-off row carries the daemon's reason like any other row not in force.
    expect(
      voiceBadges(row, {
        ...VOICE_STATUS,
        preferences: {
          stt: null,
          tts: null,
          skipped: [
            {
              extensionId: "ext_voice_deepgram",
              extension: "voice-deepgram",
              side: "stt",
              provider: "deepgram",
              reason: "switched off in Extensions",
            },
          ],
        },
      }),
    ).toEqual([{ tone: "warn", text: "not in force for STT: switched off in Extensions" }]);
  });

  it("voiceBadges: a row is in force when the pick is any provider it stands for (Piper for voice-local)", () => {
    // The local row stands for Kokoro and Piper. Kokoro is preferred first; when it does not
    // import and the policy picks Piper, the human's choice (local TTS) is in force, so the
    // row must not be flagged as fallen back.
    const local = { id: "ext_voice_local" };
    const piper: VoiceStatusView = {
      ...VOICE_STATUS,
      tts: {
        name: "piper",
        kind: "local",
        policy: "local",
        reason:
          'preferred "kokoro" unavailable (kokoro not importable); local provider "piper": piper on PATH',
      },
      preferences: {
        stt: null,
        tts: {
          name: "kokoro",
          source: "extension",
          extensionId: "ext_voice_local",
          extension: "voice-local",
          providers: ["kokoro", "piper"],
        },
        skipped: [],
      },
    };
    expect(voiceBadges(local, piper)).toEqual([{ tone: "good", text: "in force for TTS" }]);
    // A pick outside the row's providers is still a fallback away from it, with the reason.
    const cloud: VoiceStatusView = {
      ...piper,
      tts: {
        name: "cartesia",
        kind: "cloud",
        policy: "cloud",
        reason: 'preferred "kokoro" unavailable (kokoro not importable); no local TTS provider',
      },
    };
    expect(voiceBadges(local, cloud)).toEqual([
      {
        tone: "warn",
        text: 'preferred for TTS, not in force: preferred "kokoro" unavailable (kokoro not importable); no local TTS provider',
      },
    ]);
  });

  /** Add on the catalog entry "linear" in the panel: the confirmation dialog it opens. */
  const addLinear = async (user: ReturnType<typeof userEvent.setup>) => {
    await screen.findAllByTestId("extension");
    await user.click(screen.getByTestId("add-extension"));
    const dialog = await screen.findByTestId("add-extension-dialog");
    await waitFor(() => expect(within(dialog).getAllByTestId("catalog-entry").length).toBe(4));
    await user.type(within(dialog).getByTestId("catalog-search"), "linear");
    await waitFor(() => expect(within(dialog).getAllByTestId("catalog-entry")).toHaveLength(1));
    await user.click(within(dialog).getByTestId("catalog-add"));
    return screen.findByTestId("grant-dialog");
  };

  it("Add on a built-in entry opens a confirmation in the panel with the change card; Confirm grants it on this device, with no Inbox card (U-026)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const confirm = await addLinear(user);
    expect(postedCalls(harness, "/extensions")[0]?.body).toEqual({
      catalogId: "linear",
      confirmIn: "panel",
    });
    expect(screen.queryByTestId("add-extension-dialog")).toBeNull();
    // The change card: risk, tools with their class and risk, domains, secrets, scopes.
    const card = within(confirm).getByTestId("grant-card");
    expect(card).toHaveAttribute("data-risk", "high");
    expect(card).toHaveTextContent("high risk");
    expect(within(card).getByTestId("grant-tools")).toHaveTextContent(
      "linear.list_issues (read, low risk)",
    );
    const permissions = within(card).getByTestId("grant-permissions");
    expect(permissions).toHaveTextContent("api.linear.app");
    expect(permissions).toHaveTextContent("secret:linear_key");
    expect(permissions).toHaveTextContent("read, routine_reversible");
    expect(within(confirm).getByTestId("grant-needs-device")).toHaveTextContent(
      "confirmed in the app, on this PC or a paired device",
    );
    expect(within(confirm).getByTestId("grant-needs-device")).toHaveTextContent(
      "Cancel adds nothing",
    );
    // Nothing went to the Inbox for what the person is doing right here.
    expect(harness.daemon.state.requests.some((r) => r.kind === "capability_grant")).toBe(false);
    await user.click(within(confirm).getByTestId("grant-confirm"));
    await waitFor(() => expect(screen.queryByTestId("grant-dialog")).toBeNull());
    const approve = harness.daemon.state.calls.find((c) =>
      /\/extensions\/ext_\d+\/approve$/.test(c.path),
    );
    // The high-risk answer is a device answer naming this PC, as on a change card.
    expect(approve?.body).toEqual({ answer: "device", deviceId: "device_this_pc" });
    expect(await screen.findByTestId("extensions-notice")).toHaveTextContent(
      "Linear is added and enabled.",
    );
    const linear = (await screen.findAllByTestId("extension")).find((r) =>
      r.textContent?.includes("Linear"),
    );
    if (!linear) throw new Error("no linear row");
    expect(linear).toHaveAttribute("data-status", "enabled");
    expect(within(linear).getByTestId("extension-toggle")).toHaveAttribute("aria-checked", "true");
    expect(harness.daemon.state.requests.some((r) => r.kind === "capability_grant")).toBe(false);
  });

  it("Cancel in the confirmation adds nothing (U-026)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const confirm = await addLinear(user);
    await user.click(within(confirm).getByTestId("grant-cancel"));
    await waitFor(() => expect(screen.queryByTestId("grant-dialog")).toBeNull());
    expect(
      harness.daemon.state.calls.some((c) => /\/extensions\/ext_\d+\/deny$/.test(c.path)),
    ).toBe(true);
    expect(harness.daemon.state.calls.some((c) => c.path.endsWith("/approve"))).toBe(false);
    expect(await screen.findByTestId("extensions-notice")).toHaveTextContent(
      "Cancelled: Linear was not added.",
    );
    expect(screen.getAllByTestId("extension").some((r) => r.textContent?.includes("Linear"))).toBe(
      false,
    );
    expect(harness.daemon.state.extensions.some((e) => e.name === "Linear")).toBe(false);
    expect(harness.daemon.state.requests.some((r) => r.kind === "capability_grant")).toBe(false);
  });

  it("a confirmation the daemon refuses says why in the dialog and grants nothing (U-026)", async () => {
    const user = userEvent.setup();
    // `/me` names a device this daemon does not have (a stale id): the policy refuses it.
    const harness = createHarness({ me: { desktopDeviceId: "device_gone" } });
    renderApp("/extensions", harness);
    const confirm = await addLinear(user);
    await user.click(within(confirm).getByTestId("grant-confirm"));
    expect(await within(confirm).findByTestId("grant-error")).toHaveTextContent(
      "unknown device; pair it first",
    );
    expect(screen.getByTestId("grant-dialog")).toBeInTheDocument();
    expect(harness.daemon.state.extensions.find((e) => e.name === "Linear")?.status).toBe(
      "pending_approval",
    );
  });

  it("Approve on a row waiting from a URL opens the same confirmation and sends the device answer", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const rows = await screen.findAllByTestId("extension");
    const slack = rows.find((r) => r.dataset.extensionId === "ext_slack");
    if (!slack) throw new Error("no slack row");
    // Its card is in the Inbox: the review says so.
    expect(within(slack).getByTestId("extension-review")).toHaveTextContent("also in the inbox");
    await user.click(within(slack).getByTestId("extension-approve"));
    const confirm = await screen.findByTestId("grant-dialog");
    expect(within(confirm).getByTestId("grant-tools")).toHaveTextContent(
      "slack.post_message (external_send, high risk)",
    );
    expect(within(confirm).getByTestId("grant-needs-device")).not.toHaveTextContent(
      "Cancel adds nothing",
    );
    await user.click(within(confirm).getByTestId("grant-confirm"));
    await waitFor(() => expect(slack).toHaveAttribute("data-status", "enabled"));
    expect(postedCalls(harness, "/extensions/ext_slack/approve")[0]?.body).toEqual({
      answer: "device",
      deviceId: "device_this_pc",
    });
  });

  it("explains an empty Specialists group instead of 'None installed' (U-077)", async () => {
    const harness = createHarness();
    harness.daemon.state.extensions = harness.daemon.state.extensions.filter(
      (e) => e.kind !== "specialist",
    );
    renderApp("/extensions", harness);
    const group = await screen.findByTestId("extensions-group-specialist");
    const note = within(group).getByTestId("specialists-builtin");
    expect(note).toHaveTextContent(
      "None added here. The built-in specialists come with Forerunner and are not listed as extensions; their models are in Settings → Models per agent and specialist.",
    );
    expect(within(note).getByRole("link")).toHaveAttribute("href", "/settings");
    expect(group).not.toHaveTextContent("None installed");
  });

  it("adds an MCP server from a URL and denies it", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    await screen.findAllByTestId("extension");
    await user.click(screen.getByTestId("add-extension"));
    const dialog = await screen.findByTestId("add-extension-dialog");
    await user.type(within(dialog).getByTestId("add-url"), "https://mcp.example.test/tools");
    await user.click(within(dialog).getByTestId("add-url-submit"));
    await waitFor(() => expect(postedCalls(harness, "/extensions")).toHaveLength(1));
    expect(postedCalls(harness, "/extensions")[0]?.body).toEqual({
      url: "https://mcp.example.test/tools",
    });
    const row = (await screen.findAllByTestId("extension")).find((r) =>
      r.textContent?.includes("mcp.example.test"),
    );
    if (!row) throw new Error("no url row");
    expect(row).toHaveAttribute("data-status", "pending_approval");
    await user.click(within(row).getByTestId("extension-deny"));
    await waitFor(() =>
      expect(
        screen.getAllByTestId("extension").some((r) => r.textContent?.includes("mcp.example.test")),
      ).toBe(false),
    );
  });

  it("reloads when the daemon reports an extension change", async () => {
    const harness = createHarness();
    renderApp("/extensions", harness);
    await screen.findAllByTestId("extension");
    harness.daemon.state.extensions = harness.daemon.state.extensions.filter(
      (e) => e.id !== "ext_slack",
    );
    harness.store.dispatch({ type: "extension.changed" });
    await waitFor(() => expect(screen.getAllByTestId("extension")).toHaveLength(5));
  });

  it("the agent's email row is read-only and points to the Email page (U-075)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const browser = harness.daemon.state.extensions.find((e) => e.id === "ext_browser");
    if (!browser) throw new Error("fixture");
    // The row the daemon lists once the Email page has been opened (the agent's settings).
    harness.daemon.state.extensions.push({
      ...browser,
      id: "ext_email_alice",
      name: "email:agent_alice",
      status: "enabled",
      enabled: true,
      description:
        "Your agent's own mailbox: its mode, limits and mailbox are set on the Email page.",
      permissions: { ...browser.permissions, tools: [], domains: [] },
      source: null,
      managedIn: "email",
    });
    renderApp("/extensions", harness);
    const rows = await screen.findAllByTestId("extension");
    const email = rows.find((r) => r.dataset.extensionId === "ext_email_alice");
    if (!email) throw new Error("no email row");
    // No switch that does nothing and no Remove that would delete the mailbox settings.
    expect(within(email).queryByTestId("extension-toggle")).toBeNull();
    expect(within(email).queryByTestId("extension-remove")).toBeNull();
    const link = within(email).getByRole("link", { name: "set on the Email page" });
    expect(link).toHaveAttribute("href", "/settings/capabilities/email");
    await user.click(link);
    expect(await screen.findByTestId("email-intro")).toBeInTheDocument();
    expect(postedCalls(harness, "/extensions/ext_email_alice/toggle")).toEqual([]);
  });
});

/**
 * skills-run (U-089, SK-6; ADR 0124): the Skills group lists a project's repository skills under
 * the project and a skill added from elsewhere under its row, each with a "Used in" line and a
 * "Use in" editor that sends exactly the body PUT /skills/:key/uses parses.
 */
describe("Skills group (U-089, SK-6)", () => {
  const usesCalls = (harness: ReturnType<typeof createHarness>, key: string) =>
    harness.daemon.state.calls.filter(
      (c) => c.method === "PUT" && decodeURIComponent(c.path) === `/skills/${key}/uses`,
    );

  it("lists the project's repository skill under the project, on for every agent", async () => {
    renderApp("/extensions");
    const group = await screen.findByTestId("extensions-group-skill");
    const project = await within(group).findByTestId("skills-project");
    expect(project).toHaveAttribute("data-project-id", "proj_atlas");
    expect(within(project).getByRole("heading", { level: 3 })).toHaveTextContent("Atlas");
    const row = within(project).getByTestId("skill");
    expect(row).toHaveTextContent("release-notes");
    // skills-find (W8j-skrv-panelcommit): when the list was read, never the commit id.
    expect(within(row).getByTestId("skill-from")).toHaveTextContent(
      "From this project's repository, read 5 December 14:02",
    );
    expect(within(row).getByTestId("skill-used-in")).toHaveTextContent(
      "Used in: Atlas: every agent (not on the cloud runner yet)",
    );
    expect(within(row).getByTestId("skill-toggle")).toHaveAttribute("aria-checked", "true");
    expect(group).not.toHaveTextContent("None installed");
  });

  it("unticking the critic in Use in sends the uses the route parses and the row says so", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const row = await screen.findByTestId("skill");
    await user.click(within(row).getByTestId("skill-use-in"));
    const editor = within(row).getByTestId("skill-use-in-editor");
    // A repository skill is used in its own project only: the editor offers agents, no projects.
    expect(within(editor).queryByTestId("skill-use-in-project")).toBeNull();
    const ticks = within(editor).getAllByTestId("skill-use-in-agent");
    expect(ticks.map((t) => t.dataset.agentId)).toEqual([
      "coder",
      "researcher",
      "reviewer",
      "planning",
      "chat",
      "critic",
    ]);
    for (const t of ticks) expect(t).toBeChecked();
    const critic = ticks.find((t) => t.dataset.agentId === "critic");
    if (!critic) throw new Error("no critic tick");
    await user.click(critic);
    await user.click(within(editor).getByTestId("skill-use-in-save"));
    await waitFor(() =>
      expect(within(row).getByTestId("skill-used-in")).toHaveTextContent(
        "Used in: Atlas: every agent but the critic (not on the cloud runner yet)",
      ),
    );
    const calls = usesCalls(harness, "repo:proj_atlas:release-notes");
    expect(calls).toHaveLength(1);
    const parsed = PutSkillUsesSchema.safeParse(calls[0]?.body);
    expect(parsed.success).toBe(true);
    expect(calls[0]?.body).toEqual({
      uses: [
        { project: "proj_atlas", agents: ["coder", "researcher", "reviewer", "planning", "chat"] },
      ],
    });
    expect(within(row).queryByTestId("skill-use-in-editor")).toBeNull();
    // The choice is the daemon's now: a second look reads it back.
    expect(harness.daemon.state.repoSkills[0]?.agents).toEqual([
      "coder",
      "researcher",
      "reviewer",
      "planning",
      "chat",
    ]);
  });

  it("skills-agents (W8j-skrv-labelcase, W8j-skdoc-untickmidrun): Use in names every registry specialist one way, as the cards do, and says an untick applies from the agent's next run", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const registry = readdirSync(
      join(process.cwd(), "..", "..", "evals", "registry", "specialists"),
    );
    expect(registry).toContain("writer-marketing");
    const like = harness.daemon.state.modelSettings.specialists[0];
    if (!like) throw new Error("no specialist in the fake daemon");
    harness.daemon.state.modelSettings.specialists = registry.map((name) => ({ ...like, name }));
    renderApp("/extensions", harness);
    const row = await screen.findByTestId("skill");
    await user.click(within(row).getByTestId("skill-use-in"));
    const editor = within(row).getByTestId("skill-use-in-editor");
    const labels = within(editor)
      .getAllByTestId("skill-use-in-agent")
      .map((t) => ({ id: t.dataset.agentId, label: t.closest("label")?.textContent }));
    // Before: "Coder", "Writer marketing", "Ops deploy" beside "the critic".
    expect(labels).toEqual([
      ...[...registry].sort().map((id) => ({ id, label: `the ${specialistName(id)}` })),
      { id: "planning", label: "the project manager" },
      { id: "chat", label: "the chat" },
      { id: "critic", label: "the critic" },
    ]);
    expect(labels.find((l) => l.id === "writer-marketing")?.label).toBe("the writer");
    expect(within(editor).getByTestId("skill-use-in-when")).toHaveTextContent(
      // U-109 fixup: a task's run gets its skills' text when it starts, so switching a skill off
      // cannot take it out of a task already running (before: "stops it at once").
      "An agent you untick stops using this skill from its next run. Switching the skill off takes it out of every later run and stops further reads at once; a task already running keeps the text it got when it started.",
    );
    // Unticking the writer names the writer as the rest of the app does.
    const writer = within(editor)
      .getAllByTestId("skill-use-in-agent")
      .find((t) => t.dataset.agentId === "writer-marketing");
    if (!writer) throw new Error("no writer tick");
    await user.click(writer);
    await user.click(within(editor).getByTestId("skill-use-in-save"));
    await waitFor(() =>
      expect(within(row).getByTestId("skill-used-in")).toHaveTextContent(
        "Used in: Atlas: every agent but the writer (not on the cloud runner yet)",
      ),
    );
  });

  it("switching a repository skill off sends its toggle and the row reads Off", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const row = await screen.findByTestId("skill");
    await user.click(within(row).getByTestId("skill-toggle"));
    await waitFor(() => expect(row).toHaveAttribute("data-enabled", "false"));
    expect(within(row).getByTestId("skill-toggle")).toHaveTextContent("Off");
    const calls = harness.daemon.state.calls.filter(
      (c) => decodeURIComponent(c.path) === "/skills/repo:proj_atlas:release-notes/toggle",
    );
    expect(calls.map((c) => c.body)).toEqual([{ enabled: false }]);
  });

  it("the header's count includes the project's repository skill and follows its switch", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const row = await screen.findByTestId("skill");
    const count = screen.getByTestId("extensions-count");
    const read = () => {
      const m = /^(\d+) of (\d+) enabled$/.exec(count.textContent ?? "");
      if (!m) throw new Error(`count reads "${count.textContent}"`);
      return { on: Number(m[1]), all: Number(m[2]) };
    };
    const extensionRows = screen.getAllByTestId("extension").length;
    await waitFor(() => expect(read().all).toBe(extensionRows + 1));
    const before = read();
    await user.click(within(row).getByTestId("skill-toggle"));
    await waitFor(() => expect(row).toHaveAttribute("data-enabled", "false"));
    expect(read()).toEqual({ on: before.on - 1, all: before.all });
  });

  it("a skill added from elsewhere gets Used in and a Use in editor with the projects under its row", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const rows = await screen.findAllByTestId("extension");
    const pdf = rows.find((r) => r.dataset.extensionId === "ext_pdf_skill");
    if (!pdf) throw new Error("no pdf-tools row");
    const use = await within(pdf).findByTestId("skill-use");
    expect(within(use).getByTestId("skill-used-in")).toHaveTextContent(
      "Used in: Not used by any agent yet.",
    );
    await user.click(within(use).getByTestId("skill-use-in"));
    const editor = within(use).getByTestId("skill-use-in-editor");
    const projects = within(editor).getAllByTestId("skill-use-in-project");
    expect(projects.map((p) => p.dataset.projectId)).toEqual(
      harness.daemon.state.projects.filter((p) => p.status !== "archived").map((p) => p.id),
    );
    const atlas = projects.find((p) => p.dataset.projectId === "proj_atlas");
    if (!atlas) throw new Error("no Atlas tick");
    await user.click(atlas);
    for (const t of within(editor).getAllByTestId("skill-use-in-agent")) {
      if (t.dataset.agentId === "coder" || t.dataset.agentId === "critic") await user.click(t);
    }
    await user.click(within(editor).getByTestId("skill-use-in-save"));
    await waitFor(() =>
      expect(within(use).getByTestId("skill-used-in")).toHaveTextContent(
        "Used in: Atlas: the coder and the critic (not on the cloud runner yet)",
      ),
    );
    const calls = usesCalls(harness, "ext_pdf_skill");
    expect(calls.map((c) => c.body)).toEqual([
      { uses: [{ project: "proj_atlas", agents: ["coder", "critic"] }] },
    ]);
    expect(PutSkillUsesSchema.safeParse(calls[0]?.body).success).toBe(true);
  });

  it("with no skill at all the group says where one comes from", async () => {
    const harness = createHarness();
    harness.daemon.state.repoSkills = [];
    harness.daemon.state.extensions = harness.daemon.state.extensions.filter(
      (e) => e.kind !== "skill",
    );
    renderApp("/extensions", harness);
    const group = await screen.findByTestId("extensions-group-skill");
    expect(await within(group).findByTestId("skills-none")).toHaveTextContent(
      "A skill in a project's repository (.claude/skills/ on its default branch) shows here under the project",
    );
    expect(group).not.toHaveTextContent("None installed");
  });

  it("a project whose repository is still being read says so under its name, never 'No skills yet', and its skills show when the daemon says the read ended", async () => {
    // W8j-win-skfindred: GET /skills waits at most 3 s for a project's read. Before, a project
    // whose first read took longer was left out of the list, and with no other skill the group
    // said "No skills yet"; nothing made the list look again when the read ended.
    const harness = createHarness();
    const atlas = harness.daemon.state.repoSkills.filter((r) => r.projectId === "proj_atlas");
    expect(atlas.map((r) => r.name)).toEqual(["release-notes"]);
    harness.daemon.state.repoSkills = [];
    harness.daemon.state.extensions = harness.daemon.state.extensions.filter(
      (e) => e.kind !== "skill",
    );
    harness.daemon.state.skillsReading = ["proj_atlas"];
    renderApp("/extensions", harness);
    const group = await screen.findByTestId("extensions-group-skill");
    const project = await within(group).findByTestId("skills-project");
    expect(project).toHaveAttribute("data-project-id", "proj_atlas");
    expect(within(project).getByRole("heading", { level: 3 })).toHaveTextContent("Atlas");
    // W8j-wf-firstfail: the line promises only what follows (the read may end in failure).
    expect(within(project).getByTestId("skills-reading")).toHaveTextContent(
      "This project's skills are still being read from its repository; this list updates when the read ends.",
    );
    expect(within(group).queryByTestId("skills-none")).toBeNull();
    expect(group).not.toHaveTextContent("No skills yet");
    // The read ends: the daemon sends extension.changed and the list is read again.
    harness.daemon.state.skillsReading = [];
    harness.daemon.state.repoSkills = atlas;
    harness.store.dispatch({ type: "extension.changed" });
    await waitFor(() => expect(within(group).queryByTestId("skills-reading")).toBeNull());
    const row = within(group).getByTestId("skill");
    expect(row).toHaveAttribute("data-skill-key", "repo:proj_atlas:release-notes");
    expect(within(row).getByTestId("skill-from")).toHaveTextContent(
      "From this project's repository, read",
    );
  });

  it("a project whose repository read fails with nothing kept says under its name that its skills cannot be read now and why, never 'No skills yet', and its skills show once a read works (W8j-wf-firstfail)", async () => {
    // sk-carried-rest (W8j-wf-firstfail, never cut): before, a project whose first read of its
    // repository failed (out of reach, a refused credential, no copy) with nothing kept was
    // left out of the list, and with no other skill the group said "No skills yet"; after a
    // slow read that then failed, the "still being read" line was followed by "No skills yet".
    const harness = createHarness();
    const atlas = harness.daemon.state.repoSkills.filter((r) => r.projectId === "proj_atlas");
    expect(atlas.map((r) => r.name)).toEqual(["release-notes"]);
    harness.daemon.state.repoSkills = [];
    harness.daemon.state.extensions = harness.daemon.state.extensions.filter(
      (e) => e.kind !== "skill",
    );
    // The first read outlasts the list's wait.
    harness.daemon.state.skillsReading = ["proj_atlas"];
    const first = renderApp("/extensions", harness);
    let group = await screen.findByTestId("extensions-group-skill");
    let project = await within(group).findByTestId("skills-project");
    expect(within(project).getByTestId("skills-reading")).toHaveTextContent(
      "This project's skills are still being read from its repository; this list updates when the read ends.",
    );
    // That read ends in failure: the daemon sends extension.changed and the list is read again.
    harness.daemon.state.skillsReading = [];
    harness.daemon.state.skillsUnreadable = [
      { projectId: "proj_atlas", problem: "it could not be reached" },
    ];
    harness.store.dispatch({ type: "extension.changed" });
    await waitFor(() => expect(within(group).queryByTestId("skills-reading")).toBeNull());
    project = within(group).getByTestId("skills-project");
    expect(project).toHaveAttribute("data-project-id", "proj_atlas");
    expect(within(project).getByRole("heading", { level: 3 })).toHaveTextContent("Atlas");
    expect(within(project).getByTestId("skills-unreadable")).toHaveTextContent(
      "This project's skills cannot be read now: its repository could not be reached.",
    );
    expect(within(group).queryByTestId("skills-none")).toBeNull();
    expect(group).not.toHaveTextContent("No skills yet");
    expect(within(group).queryByTestId("skill")).toBeNull();
    // A refused credential, the next time the person opens Extensions: said with its why.
    harness.daemon.state.skillsUnreadable = [
      { projectId: "proj_atlas", problem: "it needs a sign-in this computer does not have" },
    ];
    first.unmount();
    const second = renderApp("/extensions", harness);
    group = await screen.findByTestId("extensions-group-skill");
    expect(await within(group).findByTestId("skills-unreadable")).toHaveTextContent(
      "This project's skills cannot be read now: its repository needs a sign-in this computer does not have.",
    );
    expect(group).not.toHaveTextContent("No skills yet");
    // A read that works: the next time the person opens Extensions its skills show, and the
    // line is gone.
    harness.daemon.state.skillsUnreadable = [];
    harness.daemon.state.repoSkills = atlas;
    second.unmount();
    renderApp("/extensions", harness);
    group = await screen.findByTestId("extensions-group-skill");
    const row = await within(group).findByTestId("skill");
    expect(row).toHaveAttribute("data-skill-key", "repo:proj_atlas:release-notes");
    expect(within(group).queryByTestId("skills-unreadable")).toBeNull();
    expect(within(group).queryByTestId("skills-reading")).toBeNull();
  });
});

/**
 * skills-find (W8j-skrv-unusablecount, never cut; skills-run review NB3): a skill that cannot be
 * used (a folder whose name is not a skill name, a SKILL.md with no name and description) is
 * never counted as enabled and never shows On. Before, the header read "3 of 4 enabled"
 * counting them, and their rows showed a green On on a disabled switch next to the problem.
 */
describe("W8j-skrv-unusablecount, SK: a skill that cannot be used is never counted or On", () => {
  const BAD_NAME = "Its folder's name is not a skill name (lowercase letters, digits and hyphens).";
  const NO_DESC =
    "Its SKILL.md does not start with a name and a description, so it cannot be used.";

  const withUnusable = () => {
    const harness = createHarness();
    harness.daemon.state.repoSkills.push(
      {
        projectId: "proj_atlas",
        name: "Bad_Name",
        description: "",
        version: "1a2b3c4d5e6f708192a3b4c5d6e7f80912a3b4c5",
        enabled: true,
        agents: "all",
        problem: BAD_NAME,
      },
      {
        projectId: "proj_atlas",
        name: "nodesc",
        description: "",
        version: "1a2b3c4d5e6f708192a3b4c5d6e7f80912a3b4c5",
        enabled: true,
        agents: "all",
        problem: NO_DESC,
      },
    );
    return harness;
  };

  it("the header counts only the usable skill that is on, and each unusable row says why with no On", async () => {
    const harness = withUnusable();
    renderApp("/extensions", harness);
    const group = await screen.findByTestId("extensions-group-skill");
    await waitFor(() => expect(within(group).getAllByTestId("skill")).toHaveLength(3));
    const extensionRows = harness.daemon.state.extensions;
    const rowsOn = extensionRows.filter((e) => e.enabled).length;
    // release-notes is the one usable repository skill, and it is on.
    expect(screen.getByTestId("extensions-count")).toHaveTextContent(
      `${rowsOn + 1} of ${extensionRows.length + 3} enabled`,
    );
    for (const [name, problem] of [
      ["Bad_Name", BAD_NAME],
      ["nodesc", NO_DESC],
    ] as const) {
      const row = within(group)
        .getAllByTestId("skill")
        .find((r) => r.dataset.skillKey === `repo:proj_atlas:${name}`);
      if (!row) throw new Error(`no ${name} row`);
      expect(row).toHaveAttribute("data-enabled", "false");
      expect(within(row).getByTestId("skill-problem")).toHaveTextContent(problem);
      expect(within(row).queryByTestId("skill-toggle")).toBeNull();
      expect(within(row).queryByText("On")).toBeNull();
      expect(within(row).queryByTestId("skill-use-in")).toBeNull();
    }
  });

  it("a skill added from elsewhere whose files are not here is not counted and shows no switch", async () => {
    const harness = createHarness();
    harness.daemon.state.skillProblems.ext_pdf_skill = "Its files are not on this computer.";
    renderApp("/extensions", harness);
    const rows = await screen.findAllByTestId("extension");
    const pdf = rows.find((r) => r.dataset.extensionId === "ext_pdf_skill");
    if (!pdf) throw new Error("no pdf-tools row");
    expect(await within(pdf).findByTestId("skill-problem")).toHaveTextContent(
      "Its files are not on this computer.",
    );
    expect(within(pdf).queryByTestId("extension-toggle")).toBeNull();
    const extensionRows = harness.daemon.state.extensions;
    // pdf-tools' row is on in the registry, but it cannot be used: not counted.
    const rowsOn = extensionRows.filter((e) => e.enabled && e.id !== "ext_pdf_skill").length;
    await waitFor(() =>
      expect(screen.getByTestId("extensions-count")).toHaveTextContent(
        `${rowsOn + 1} of ${extensionRows.length + 1} enabled`,
      ),
    );
  });
});

/**
 * skills-find (SK-20, SK-21, SK-23, SK-24; ADR 0124 amendment 2026-12-05): Find skills in the
 * Skills group. Each control is pressed and what goes over the wire is asserted: the sources
 * (Add, Remove), the search, Use in (starting at the open project and every agent), Fetch,
 * a refusal in words, a name fetched already (Replace keeps its uses), Remove of a fetched row
 * and the URL field's refusal of a skill folder address.
 */
describe("skills-find, SK-20: the Find skills dialog", () => {
  const openFind = async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const group = await screen.findByTestId("extensions-group-skill");
    // The Skills group's view (its agents and projects) is read before Use in is shown.
    await within(group).findByTestId("skill");
    await user.click(within(group).getByTestId("find-skills"));
    const dialog = await screen.findByTestId("find-skills-dialog");
    await within(dialog).findByTestId("skill-source");
    return { user, harness, dialog };
  };
  const searchFor = async (
    user: ReturnType<typeof userEvent.setup>,
    dialog: HTMLElement,
    q: string,
  ) => {
    const box = within(dialog).getByTestId("skill-search");
    await user.clear(box);
    await user.type(box, q);
    await user.click(within(dialog).getByTestId("skill-search-submit"));
    return within(dialog).findByTestId("skill-results");
  };

  it("lists Anthropic's skills as a source with when it was read, and finds pdf with its license and source", async () => {
    const { user, dialog } = await openFind();
    const source = within(dialog).getByTestId("skill-source");
    expect(source).toHaveAttribute("data-source-id", "src_anthropic");
    expect(source).toHaveTextContent("anthropics/skills");
    expect(within(source).getByTestId("skill-source-status")).toHaveTextContent(
      "Read 5 December 14:02.",
    );
    const results = await searchFor(user, dialog, "pdf");
    const rows = within(results).getAllByTestId("skill-result");
    expect(rows.map((r) => r.dataset.name)).toEqual(["pdf"]);
    const pdf = rows[0] as HTMLElement;
    expect(pdf).toHaveTextContent(
      "Extract text and tables from PDF files, fill PDF forms and merge documents.",
    );
    expect(within(pdf).getByTestId("skill-result-source")).toHaveTextContent(
      "from anthropics/skills",
    );
    expect(within(pdf).getByTestId("skill-result-license")).toHaveTextContent(
      "License: Proprietary. LICENSE.txt has complete terms",
    );
    expect(within(pdf).getByTestId("skill-fetch")).toHaveTextContent("Fetch");
  });

  it("Use in starts at the open project and every agent; Fetch for the coder sends those uses and the row lists it", async () => {
    const { user, harness, dialog } = await openFind();
    expect(within(dialog).getByTestId("find-use-in")).toHaveTextContent("Atlas: every agent");
    expect(within(dialog).getByTestId("find-use-in-all-projects")).not.toBeChecked();
    const projects = within(dialog).getAllByTestId("find-use-in-project");
    expect(
      projects.filter((p) => (p as HTMLInputElement).checked).map((p) => p.dataset.projectId),
    ).toEqual(["proj_atlas"]);
    for (const tick of within(dialog).getAllByTestId("find-use-in-agent"))
      if (tick.dataset.agentId !== "coder") await user.click(tick);
    expect(within(dialog).getByTestId("find-use-in")).toHaveTextContent("Atlas: the coder");
    const results = await searchFor(user, dialog, "pdf");
    await user.click(within(results).getByTestId("skill-fetch"));
    expect(await within(dialog).findByTestId("find-skills-notice")).toHaveTextContent(
      "pdf fetched. Used in: Atlas: the coder (not on the cloud runner yet).",
    );
    expect(postedCalls(harness, "/skills/fetch").map((c) => c.body)).toEqual([
      {
        sourceId: "src_anthropic",
        folder: "skills/pdf",
        uses: [{ project: "proj_atlas", agents: ["coder"] }],
      },
    ]);
    // Fetched: the result says so and offers nothing more.
    await waitFor(() => {
      const pdf = within(dialog).getByTestId("skill-result");
      expect(pdf).toHaveTextContent("Fetched");
      expect(within(pdf).queryByTestId("skill-fetch")).toBeNull();
    });
    // The Skills group lists it under the rows, used in Atlas by the coder, with its version.
    await user.click(within(dialog).getByRole("button", { name: /close/i }));
    const group = screen.getByTestId("extensions-group-skill");
    const row = await waitFor(() => {
      const found = within(group)
        .getAllByTestId("extension")
        .find((r) => r.textContent?.includes("pdf") && r.dataset.extensionId !== "ext_pdf_skill");
      if (!found) throw new Error("no fetched pdf row yet");
      return found;
    });
    expect(row).toHaveTextContent("c0ffee1");
    expect(await within(row).findByTestId("skill-used-in")).toHaveTextContent(
      "Used in: Atlas: the coder (not on the cloud runner yet)",
    );
  });

  it("with no project open, Use in starts at all projects", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.projects.splice(0);
    renderApp("/extensions", harness);
    const group = await screen.findByTestId("extensions-group-skill");
    await user.click(await within(group).findByTestId("find-skills"));
    const dialog = await screen.findByTestId("find-skills-dialog");
    await waitFor(() =>
      expect(within(dialog).getAllByTestId("find-use-in-agent").length).toBeGreaterThan(0),
    );
    expect(within(dialog).getByTestId("find-use-in-all-projects")).toBeChecked();
    expect(within(dialog).getByTestId("find-use-in")).toHaveTextContent(
      "All projects: every agent",
    );
  });

  it("Add sends the address and folder and lists the source; Remove sends its id and it goes", async () => {
    const { user, harness, dialog } = await openFind();
    await user.type(within(dialog).getByTestId("skill-source-address"), "team/skills");
    await user.type(within(dialog).getByTestId("skill-source-folder"), "skills");
    await user.click(within(dialog).getByTestId("skill-source-add"));
    expect(await within(dialog).findByTestId("find-skills-notice")).toHaveTextContent(
      /^team\/skills, folder skills added\. Read \d{1,2} \w+ \d\d:\d\d\.$/,
    );
    expect(postedCalls(harness, "/skills/sources").map((c) => c.body)).toEqual([
      { address: "team/skills", folder: "skills" },
    ]);
    await waitFor(() =>
      expect(
        within(dialog)
          .getAllByTestId("skill-source")
          .map((s) => s.textContent),
      ).toEqual([
        expect.stringContaining("anthropics/skills"),
        expect.stringContaining("team/skills, folder skills"),
      ]),
    );
    const anthropic = within(dialog)
      .getAllByTestId("skill-source")
      .find((s) => s.dataset.sourceId === "src_anthropic");
    if (!anthropic) throw new Error("no anthropic source");
    await user.click(within(anthropic).getByTestId("skill-source-remove"));
    expect(await within(dialog).findByTestId("find-skills-notice")).toHaveTextContent(
      "anthropics/skills is no longer a source.",
    );
    expect(
      harness.daemon.state.calls
        .filter((c) => c.method === "DELETE" && c.path.startsWith("/skills/sources/"))
        .map((c) => c.path),
    ).toEqual(["/skills/sources/src_anthropic"]);
    await waitFor(() =>
      expect(
        within(dialog)
          .getAllByTestId("skill-source")
          .map((s) => s.dataset.sourceId),
      ).not.toContain("src_anthropic"),
    );
  });

  it("a refused address and a refused skill are said in the daemon's words, and nothing is listed", async () => {
    const { user, harness, dialog } = await openFind();
    await user.type(within(dialog).getByTestId("skill-source-address"), "anthropics/skills");
    await user.click(within(dialog).getByTestId("skill-source-add"));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "That source is already in the list.",
    );
    const pdf = harness.daemon.state.skillSources[0]?.skills.find((s) => s.name === "pdf");
    if (!pdf) throw new Error("fixture");
    pdf.refusal = "scripts/env.txt looks like it holds a key, so pdf was not fetched.";
    const results = await searchFor(user, dialog, "pdf");
    await user.click(within(results).getByTestId("skill-fetch"));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "scripts/env.txt looks like it holds a key, so pdf was not fetched.",
    );
    expect(harness.daemon.state.extensions.some((e) => e.name === "pdf")).toBe(false);
    // Use in with no agent: said before anything is sent.
    for (const tick of within(dialog).getAllByTestId("find-use-in-agent")) await user.click(tick);
    await user.click(within(results).getByTestId("skill-fetch"));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Choose at least one project and one agent in Use in.",
    );
    expect(postedCalls(harness, "/skills/fetch")).toHaveLength(1);
  });

  it("a name fetched already is refused in words and offers Replace the one from its source, which keeps its uses", async () => {
    const { user, harness, dialog } = await openFind();
    const results = await searchFor(user, dialog, "pdf");
    // Fetched from another source meanwhile (another window, the other computer).
    const base = harness.daemon.state.extensions.find((e) => e.id === "ext_pdf_skill");
    if (!base) throw new Error("fixture");
    harness.daemon.state.extensions.push({
      ...base,
      id: "ext_team_pdf",
      name: "pdf",
      source: "team/skills",
      version: "abc1234",
    });
    harness.daemon.state.skillUses.ext_team_pdf = [{ project: "proj_beacon", agents: ["chat"] }];
    await user.click(within(results).getByTestId("skill-fetch"));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "A skill named pdf is already fetched from team/skills.",
    );
    const replace = await within(dialog).findByTestId("skill-replace");
    expect(replace).toHaveTextContent("Replace the one from team/skills");
    await user.click(replace);
    expect(await within(dialog).findByTestId("find-skills-notice")).toHaveTextContent(
      "pdf now comes from anthropics/skills; it keeps where it was used.",
    );
    const fetches = postedCalls(harness, "/skills/fetch").map((c) => c.body);
    expect(fetches).toHaveLength(2);
    expect(fetches[1]).toEqual({
      sourceId: "src_anthropic",
      folder: "skills/pdf",
      uses: [{ project: "proj_atlas", agents: "all" }],
      replace: true,
    });
    const row = harness.daemon.state.extensions.find((e) => e.id === "ext_team_pdf");
    expect(row?.source).toBe("anthropics/skills");
    expect(harness.daemon.state.skillUses.ext_team_pdf).toEqual([
      { project: "proj_beacon", agents: ["chat"] },
    ]);
  });

  it("Remove on a fetched row sends DELETE /skills/:key and the row goes", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const rows = await screen.findAllByTestId("extension");
    const pdf = rows.find((r) => r.dataset.extensionId === "ext_pdf_skill");
    if (!pdf) throw new Error("no pdf-tools row");
    await user.click(within(pdf).getByTestId("extension-remove"));
    await user.click(within(pdf).getByTestId("extension-remove-confirm"));
    await waitFor(() =>
      expect(
        screen.queryAllByTestId("extension").some((r) => r.dataset.extensionId === "ext_pdf_skill"),
      ).toBe(false),
    );
    const deletes = harness.daemon.state.calls.filter((c) => c.method === "DELETE");
    expect(deletes.map((c) => c.path)).toEqual(["/skills/ext_pdf_skill"]);
    expect(harness.daemon.state.skillUses.ext_pdf_skill).toBeUndefined();
  });
});

describe("skills-find, SK-24: the URL field refuses a skill folder address", () => {
  it("says to add the repository in Find skills and sends nothing", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    await screen.findAllByTestId("extension");
    await user.click(screen.getByTestId("add-extension"));
    const dialog = await screen.findByTestId("add-extension-dialog");
    await user.type(
      within(dialog).getByTestId("add-url"),
      "https://github.com/anthropics/skills/tree/main/skills/pdf",
    );
    await user.click(within(dialog).getByTestId("add-url-submit"));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "That is a skill folder: open Find skills and add anthropics/skills as a source.",
    );
    expect(postedCalls(harness, "/extensions")).toEqual([]);
  });
});

/**
 * skills-find (W8j-skrv-panelcommit, W8j-skrv-restartnone): a repository skill's row says when
 * the project's list was read, never a commit id; while the repository cannot be read it says
 * so, and a skill whose files this computer does not keep says why it cannot be used.
 */
describe("skills-find, W8j-skrv-panelcommit / W8j-skrv-restartnone: when the repository's list was read", () => {
  const MISSING =
    "Its files are not on this computer, and this project's repository cannot be read now.";

  it("the row says when the list was read in the person's zone, and no commit id", async () => {
    renderApp("/extensions");
    const group = await screen.findByTestId("extensions-group-skill");
    const row = await within(group).findByTestId("skill");
    const from = within(row).getByTestId("skill-from");
    expect(from).toHaveTextContent(/^From this project's repository, read 5 December 14:02$/);
    expect(from).not.toHaveTextContent("1a2b3c4");
  });

  it("while the repository cannot be read, the rows say so; a skill whose files are not kept says why and has no switch", async () => {
    const harness = createHarness();
    const notes = harness.daemon.state.repoSkills[0];
    if (!notes) throw new Error("no repository skill");
    notes.unreachable = true;
    harness.daemon.state.repoSkills.push({
      projectId: "proj_atlas",
      name: "check-links",
      description: "",
      version: notes.version,
      enabled: true,
      agents: "all",
      problem: MISSING,
      readAt: notes.readAt ?? null,
      unreachable: true,
    });
    renderApp("/extensions", harness);
    const group = await screen.findByTestId("extensions-group-skill");
    await waitFor(() => expect(within(group).getAllByTestId("skill")).toHaveLength(2));
    const rowOf = (name: string) => {
      const row = within(group)
        .getAllByTestId("skill")
        .find((r) => r.dataset.skillKey === `repo:proj_atlas:${name}`);
      if (!row) throw new Error(`no ${name} row`);
      return row;
    };
    for (const name of ["release-notes", "check-links"])
      expect(within(rowOf(name)).getByTestId("skill-from")).toHaveTextContent(
        /^From this project's repository, read 5 December 14:02; it cannot be read now$/,
      );
    // The kept one stays on and usable; the one without its files says why, with no switch.
    expect(within(rowOf("release-notes")).getByTestId("skill-toggle")).toHaveAttribute(
      "aria-checked",
      "true",
    );
    const missing = rowOf("check-links");
    expect(missing).toHaveAttribute("data-enabled", "false");
    expect(within(missing).getByTestId("skill-problem")).toHaveTextContent(MISSING);
    expect(within(missing).queryByTestId("skill-toggle")).toBeNull();
  });
});

/**
 * skills-find (SK-25, found on the bench walk): a fetched skill's row says where it came from and
 * its version, once ("From anthropics/skills, version c0ffee1"), as the user guide says. Before:
 * the row under "Added from elsewhere" said only "vc0ffee1"; the source was nowhere on the page.
 */
describe("skills-find, SK-25: a fetched skill's row says its source and version once", () => {
  it("a skill fetched in Find skills says From anthropics/skills, version <commit>; the version is not said twice", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/extensions", harness);
    const group = await screen.findByTestId("extensions-group-skill");
    await within(group).findByTestId("skill");
    await user.click(within(group).getByTestId("find-skills"));
    const dialog = await screen.findByTestId("find-skills-dialog");
    await within(dialog).findByTestId("skill-source");
    await user.type(within(dialog).getByTestId("skill-search"), "pdf");
    await user.click(within(dialog).getByTestId("skill-search-submit"));
    const results = await within(dialog).findByTestId("skill-results");
    await user.click(within(results).getByTestId("skill-fetch"));
    await within(dialog).findByTestId("find-skills-notice");
    await user.click(within(dialog).getByRole("button", { name: /close/i }));
    const row = await waitFor(() => {
      const found = within(screen.getByTestId("extensions-group-skill"))
        .getAllByTestId("extension")
        .find((r) => r.textContent?.includes("pdf") && r.dataset.extensionId !== "ext_pdf_skill");
      if (!found) throw new Error("no fetched pdf row yet");
      return found;
    });
    expect(await within(row).findByTestId("skill-from")).toHaveTextContent(
      /^From anthropics\/skills, version c0ffee1$/,
    );
    expect(row.textContent?.split("c0ffee1").length).toBe(2);
  });

  it("a skill added by its address says Added here or its catalog, with its version once", async () => {
    renderApp("/extensions", createHarness());
    const group = await screen.findByTestId("extensions-group-skill");
    const row = await waitFor(() => {
      const found = within(group)
        .getAllByTestId("extension")
        .find((r) => r.dataset.extensionId === "ext_pdf_skill");
      if (!found) throw new Error("no pdf-tools row yet");
      return found;
    });
    expect(await within(row).findByTestId("skill-from")).toHaveTextContent(
      "From catalog:pdf-tools, version 0.3.0",
    );
    expect(row.textContent?.split("0.3.0").length).toBe(2);
  });
});
