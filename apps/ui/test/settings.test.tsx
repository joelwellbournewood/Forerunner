import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { describeSetting } from "../src/pages/SettingsFields.tsx";
import { commandForSetting, groupByScope } from "../src/pages/SettingsPage.tsx";
import { ME, SETTINGS } from "./fixtures.ts";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

describe("Settings", () => {
  it("groups settings by scope", () => {
    const groups = groupByScope(SETTINGS);
    expect(groups.global.map((s) => s.key)).toEqual(["runtime.provider"]);
    expect(groups.project.map((s) => s.key)).toEqual([
      "project.autonomy",
      "project.session_cap",
      "project.critic_ceiling",
      "project.small_project_mode",
      "project.handover",
      "project.speed_quality_offset",
    ]);
  });

  it("maps settings to the registry's commands and leaves the rest read-only", () => {
    const autonomy = commandForSetting({
      key: "project.autonomy",
      scope: "project",
      scopeId: "proj_atlas",
      value: 2,
      description: "",
      risk: "medium",
    });
    expect(autonomy?.name).toBe("autonomy.set");
    expect(autonomy?.params("3")).toEqual({ level: 3, project: "proj_atlas" });
    expect(autonomy?.params("7")).toBeNull();
    const cap = commandForSetting({
      key: "human.monthly_cap",
      scope: "human",
      scopeId: "human_alice",
      value: { usdMicro: 187_500_000, chfMicro: 150_000_000 },
      description: "",
      risk: "high",
    });
    expect(cap?.name).toBe("budget.set");
    expect(cap?.initial({ usdMicro: 187_500_000, chfMicro: 150_000_000 })).toBe("150.00");
    expect(cap?.params("200")).toEqual({ scope: "month", amountChf: 200 });
    const budget = commandForSetting({
      key: "project.budget",
      scope: "project",
      scopeId: "proj_atlas",
      value: { usdMicro: 0, chfMicro: 0 },
      description: "",
      risk: "medium",
    });
    expect(budget?.params("12.5")).toEqual({
      scope: "project",
      amountChf: 12.5,
      project: "proj_atlas",
    });
    // The highest model is a list of the ladder's rungs (U-060), not free text.
    const spec = commandForSetting({
      key: "project.critic_ceiling",
      scope: "project",
      scopeId: "proj_atlas",
      value: null,
      description: "",
      risk: "medium",
    });
    expect(spec?.name).toBe("settings.set");
    expect(spec?.options?.map((o) => o.value)).toEqual(["haiku", "sonnet", "opus", "fable"]);
    expect(spec?.initial(null)).toBe("opus");
    expect(spec?.params("fable")).toEqual({
      key: "critic_ceiling",
      value: "fable",
      project: "proj_atlas",
    });
    expect(spec?.params("3")).toBeNull();
    // The monthly jobs' settings are objects (ADR 0060): labelled fields, never JSON (U-060).
    const handover = commandForSetting({
      key: "project.handover",
      scope: "project",
      scopeId: "proj_atlas",
      value: { enabled: false },
      description: "",
      risk: "medium",
    });
    expect(handover?.name).toBe("settings.set");
    expect(handover?.inputType).toBe("fields");
    expect(handover?.fields?.map((f) => f.label)).toContain("Day of the month");
    const fields = (v: Record<string, string>) => JSON.stringify(v);
    expect(
      handover?.params(
        // later #38: the run's cap is typed in CHF and sent in the USD it is stored in.
        fields({
          enabled: "true",
          day: "2",
          time: "08:00",
          budget_chf: "4",
          usd_per_chf: "1.25",
          title: "",
        }),
      ),
    ).toEqual({
      key: "handover",
      // w8j-chf-budgets: the CHF typed is sent beside the USD and is the cap kept.
      value: { enabled: true, day: 2, time: "08:00", budget_usd: 5, budget_chf: 4 },
      project: "proj_atlas",
    });
    // A half-filled seed is not sent (the daemon would refuse it).
    expect(
      handover?.params(
        fields({
          enabled: "true",
          day: "2",
          time: "08:00",
          budget_chf: "4",
          usd_per_chf: "1.25",
          title: "Fix it",
        }),
      ),
    ).toBeNull();
    const calibration = commandForSetting({
      key: "human.calibration",
      scope: "human",
      scopeId: "human_alice",
      value: null,
      description: "",
      risk: "medium",
    });
    expect(JSON.parse(calibration?.initial(null) ?? "{}")).toEqual({
      enabled: "true",
      day: "1",
      time: "06:00",
      budget_chf: "8.00",
      usd_per_chf: "1.25",
      tier: "1",
    });
    expect(
      calibration?.params(
        fields({
          enabled: "false",
          day: "1",
          time: "06:00",
          budget_chf: "8",
          usd_per_chf: "1.25",
          tier: "1",
        }),
      ),
    ).toEqual({
      key: "calibration",
      // w8j-chf-budgets: the CHF typed is sent beside the USD and is the cap kept.
      value: { enabled: false, day: 1, time: "06:00", budget_usd: 10, budget_chf: 8, tier: 1 },
    });
    // A time that is not HH:MM is not sent.
    expect(
      calibration?.params(
        fields({
          enabled: "true",
          day: "1",
          time: "6 am",
          budget_chf: "8",
          usd_per_chf: "1.25",
          tier: "1",
        }),
      ),
    ).toBeNull();
    // Review levels in words, never a tier number (ADR 0104); no level below the light review.
    const levels = ["Light review", "Full review", "Full review and your sign-off"];
    const graded = calibration?.fields?.find((f) => f.name === "tier");
    expect(graded?.label).toBe("Review graded");
    expect(graded?.options?.map((o) => o.label)).toEqual(levels);
    const seedLevel = handover?.fields?.find((f) => f.name === "riskTier");
    expect(seedLevel?.label).toBe("Review level");
    expect(seedLevel?.options?.map((o) => [o.value, o.label])).toEqual([
      ["1", "Light review"],
      ["2", "Full review"],
      ["3", "Full review and your sign-off"],
    ]);
    // later #38: the run's cap in CHF (the daemon's `budget_chf`), never USD.
    expect(describeSetting({ key: "human.calibration", value: { tier: 2 } })).toBe(
      "on, day 1 at 06:00, grades the full review",
    );
    expect(
      describeSetting({
        key: "human.calibration",
        value: { tier: 1, budget_usd: 10, budget_chf: 8 },
      }),
    ).toBe("on, day 1 at 06:00, up to CHF 8.00, grades the light review");
    // w8j-plain-words (W8j-chf-handoverwords): the handover test's row says its cap the same
    // way; before, "on, day 1 at 07:00, change: Rename the docs page" with the CHF set only
    // under Change.
    expect(
      describeSetting({
        key: "project.handover",
        value: {
          enabled: true,
          day: 1,
          time: "07:00",
          budget_usd: 6.25,
          budget_chf: 5,
          seed: { title: "Rename the docs page" },
        },
      }),
    ).toBe("on, day 1 at 07:00, up to CHF 5.00, change: Rename the docs page");
    expect(describeSetting({ key: "project.handover", value: { enabled: true } })).toBe(
      "on, day 1 at 07:00",
    );
    expect(describeSetting({ key: "project.handover", value: { budget_chf: 5 } })).toBe("off");
    expect(
      JSON.stringify(
        [...(calibration?.fields ?? []), ...(handover?.fields ?? [])].map((f) => [
          f.label,
          f.options?.map((o) => o.label),
        ]),
      ),
    ).not.toMatch(/tier/i);
    // Stored but read by nothing yet: shown as information, without a control (rule 7).
    expect(
      commandForSetting({
        key: "human.language",
        scope: "human",
        scopeId: "human_alice",
        value: "en",
        description: "",
        risk: "low",
      }),
    ).toBeNull();
    expect(
      commandForSetting({
        key: "runtime.provider",
        scope: "global",
        scopeId: null,
        value: "x",
        description: "",
        risk: "low",
      }),
    ).toBeNull();
  });

  // w8j-carried-rest, wave 8 (W8j-chf-jobdefaults): with no run cap set the daemon sends the
  // job's default CHF (8.00, 4.00) and its USD at the day's rate; the dialog shows that CHF and
  // sends the USD the CHF allows at that rate (at 1.25, CHF 8.00 is USD 6.40, never USD 10).
  it("opens the monthly jobs' dialogs at the default CHF the daemon sends, at the day's rate", () => {
    const calibration = commandForSetting({
      key: "human.calibration",
      scope: "human",
      scopeId: "human_alice",
      value: { budget_chf: 8, budget_usd: 6.4 },
      description: "",
      risk: "medium",
    });
    const initial = JSON.parse(
      calibration?.initial({ budget_chf: 8, budget_usd: 6.4 }) ?? "{}",
    ) as Record<string, string>;
    expect(initial.budget_chf).toBe("8.00");
    expect(Number(initial.usd_per_chf)).toBeCloseTo(0.8, 6);
    expect(calibration?.params(JSON.stringify({ ...initial, enabled: "true" }))).toMatchObject({
      value: { budget_chf: 8, budget_usd: 6.4 },
    });
    const handover = commandForSetting({
      key: "project.handover",
      scope: "project",
      scopeId: "proj_atlas",
      value: { enabled: true, day: 1, time: "07:00", budget_chf: 4, budget_usd: 5.71 },
      description: "",
      risk: "medium",
    });
    const opened = JSON.parse(
      handover?.initial({ enabled: true, budget_chf: 4, budget_usd: 5.71 }) ?? "{}",
    ) as Record<string, string>;
    expect(opened.budget_chf).toBe("4.00");
    expect(
      handover?.params(JSON.stringify({ ...opened, enabled: "true", title: "" })),
    ).toMatchObject({ value: { budget_chf: 4, budget_usd: 5.71 } });
    // Without a figure from the daemon (an older one): CHF 8.00 and CHF 4.00, never USD 10 or 5.
    const old = commandForSetting({
      key: "project.handover",
      scope: "project",
      scopeId: "proj_atlas",
      value: { enabled: true },
      description: "",
      risk: "medium",
    });
    expect(JSON.parse(old?.initial({ enabled: true }) ?? "{}")).toMatchObject({
      budget_chf: "4.00",
    });
  });

  it("shows the scope on every row, the daemon status and the same-command hint", async () => {
    renderApp("/settings");
    const rows = await screen.findAllByTestId("setting-row");
    // The fixture's 18 (U-078 added "When my first choice runs out mid-session" and "Code tasks
    // that need commands"), Beacon's autonomy (the daemon lists every project's rows), Atlas's
    // Status issue on GitHub and Who merges accepted work (a project on a host repository, C-57,
    // merge-in-app), "Web pages research may read" for Atlas and Beacon ('sites'), less the three
    // that change nothing (language, the model provider, chat.model): design §6 hides them.
    // polish-screens: each project's budget row too (Atlas and Beacon), as the daemon lists it.
    // d1109-chat-depth: "Chat asks first" (chat_ask_above) is one more.
    // d1109-cred-screens (CS-2): "When my first choice runs out mid-session" is one less (the one
    // choice is Basics' "Which Claude does the work").
    // w8-start-money (W8b-left-43): "When work is ready" for Atlas and Beacon, as the daemon
    // lists it for every project (the fake had left it out).
    expect(rows).toHaveLength(24);
    const advanced = screen.getByTestId("settings-advanced");
    for (const row of rows) {
      // Every row under Advanced names its scope; in Basics a project's row names the project
      // (the person's own rows need no "you").
      const scope = within(row).queryByTestId("setting-scope");
      if (!advanced.contains(row) && row.dataset.scope !== "project") continue;
      // Names, never ids (U-074).
      expect(scope?.textContent).toMatch(/^(everyone|you|Alice's agent|Atlas|Beacon)$/);
      expect(scope?.textContent).not.toMatch(/human_|agent_|proj_/);
    }
    expect(screen.getByTestId("scope-group-project")).toBeInTheDocument();
    expect(screen.getByTestId("edit-hint")).toHaveTextContent(/asking in chat or voice/);
    const cap = rows.find((r) => r.dataset.key === "human.monthly_cap");
    expect(within(cap as HTMLElement).getByTestId("setting-value-cell")).toHaveTextContent(
      "CHF 150.00",
    );
    expect(within(cap as HTMLElement).getByTestId("setting-change")).toBeInTheDocument();
    // A row no command changes is not listed (validation rule 7): before, "Model provider" sat
    // there with "read-only".
    expect(rows.find((r) => r.dataset.key === "runtime.provider")).toBeUndefined();
    expect(screen.queryByText("read-only")).toBeNull();
    const status = screen.getByTestId("daemon-status");
    expect(status).toHaveTextContent("http://127.0.0.1:9");
    expect(status).toHaveTextContent("from env");
    expect(status).toHaveTextContent("present (never shown)");
    expect(status).not.toHaveTextContent("test-token");
    expect(status).toHaveTextContent("v0.1.0-fake");
    expect(within(status).getByTestId("desktop-device")).toHaveTextContent(
      `paired device ${ME.desktopDeviceId}`,
    );
    expect(within(status).getByTestId("sandbox-health")).toHaveTextContent(
      "process stand-in fake daemon",
    );
    expect(within(status).getByTestId("extensions-health")).toHaveTextContent(
      "4 enabled · 1 waiting for your approval",
    );
  });

  it("changes autonomy by one step through the command registry: card, yes, sentence, undo, change log", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/settings", harness);
    const rows = await screen.findAllByTestId("setting-row");
    const autonomy = rows.find((r) => r.dataset.key === "project.autonomy");
    await user.click(within(autonomy as HTMLElement).getByTestId("setting-change"));
    const dialog = await screen.findByTestId("setting-dialog");
    // Autonomy is chosen by name (design §2, §6), the level's value stays the command's.
    await user.selectOptions(within(dialog).getByTestId("setting-value"), "3");
    await user.click(within(dialog).getByTestId("setting-apply"));
    await waitFor(() => expect(postedCalls(harness, "/commands/execute")).toHaveLength(1));
    // The settings screen names its channel (RT-P5-4): the row is logged as `ui`, not `chat`.
    expect(postedCalls(harness, "/commands/execute")[0]?.body).toEqual({
      commands: [{ name: "autonomy.set", params: { level: 3, project: "proj_atlas" } }],
      wordsUsed: "Settings: Autonomy to 3",
      source: "ui",
      projectId: "proj_atlas",
    });
    // Medium risk: the change card, then a yes.
    const pending = await within(dialog).findByTestId("command-pending");
    expect(pending).toHaveAttribute("data-decision", "needs_yes");
    expect(within(pending).getByTestId("change-card")).toHaveAttribute("data-risk", "medium");
    expect(within(pending).getByTestId("card-old")).toHaveTextContent("2");
    expect(within(pending).getByTestId("card-new")).toHaveTextContent("3");
    // The app has the Yes button: no "say yes" or "reply to the email" (U-074).
    expect(within(pending).getByTestId("command-readback")).not.toHaveTextContent(
      /Say yes|reply yes|email/,
    );
    expect(within(pending).getByTestId("command-readback")).not.toHaveTextContent(/^$/);
    await user.click(within(pending).getByTestId("command-yes"));
    const confirmCalls = () =>
      postedCalls(harness, `/commands/${postedCallPendingId(harness)}/confirm`);
    await waitFor(() => expect(confirmCalls()).toHaveLength(1));
    expect(confirmCalls()[0]?.body).toEqual({ answer: "tap" });
    const done = await within(dialog).findByTestId("command-done");
    expect(within(done).getByTestId("command-sentence")).toHaveTextContent(
      "Set autonomy for Atlas from 2 to 3.",
    );
    expect(harness.daemon.state.projects[0]?.autonomyLevel).toBe(3);
    // The change log row is the one voice and chat would write, with its own source.
    const entry = harness.daemon.state.changes[0];
    expect(entry?.source).toBe("ui");
    expect(entry?.sentence).toBe("Set autonomy for Atlas from 2 to 3. Undo.");
    expect(entry?.wordsUsed).toBe("Settings: Autonomy to 3");
    expect(entry?.commands).toEqual([
      { name: "autonomy.set", params: { level: 3, project: "proj_atlas" } },
    ]);
    expect(entry?.before).toEqual({ autonomyLevel: 2 });
    expect(entry?.after).toEqual({ autonomyLevel: 3 });
    await user.click(within(done).getByTestId("command-undo"));
    await waitFor(() => expect(postedCalls(harness, `/changes/${entry?.id}/undo`)).toHaveLength(1));
    expect(await within(dialog).findByTestId("setting-undone")).toHaveTextContent(
      "Undone: Set autonomy for Atlas from 2 to 3.",
    );
    expect(harness.daemon.state.projects[0]?.autonomyLevel).toBe(2);
  });

  it("needs this paired device for a high-risk change and shows a refusal as such", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/settings", harness);
    const rows = await screen.findAllByTestId("setting-row");
    const cap = rows.find((r) => r.dataset.key === "human.monthly_cap");
    await user.click(within(cap as HTMLElement).getByTestId("setting-change"));
    const dialog = await screen.findByTestId("setting-dialog");
    const input = within(dialog).getByTestId("setting-value");
    await user.clear(input);
    await user.type(input, "200");
    await user.click(within(dialog).getByTestId("setting-apply"));
    const pending = await within(dialog).findByTestId("command-pending");
    expect(pending).toHaveAttribute("data-decision", "needs_device");
    expect(within(pending).getByTestId("needs-device")).toHaveTextContent("paired device");
    await user.click(within(pending).getByTestId("command-yes"));
    const pendingId = postedCallPendingId(harness);
    await waitFor(() =>
      expect(postedCalls(harness, `/commands/${pendingId}/confirm`)).toHaveLength(1),
    );
    // The device named is this PC's own row as `/me` names it (ADR 0030), never the shell's
    // install id: the daemon knows the row, not the shell.
    expect(postedCalls(harness, `/commands/${pendingId}/confirm`)[0]?.body).toEqual({
      answer: "device",
      deviceId: ME.desktopDeviceId,
    });
    expect(await within(dialog).findByTestId("command-sentence")).toHaveTextContent(
      // W15B-16 (w15-words): the fake says the daemon's sentence ("the monthly cap", CHF 0.00).
      "Raised the monthly cap from CHF 150.00 to CHF 200.00.",
    );
  });

  it("shows the daemon's refusal when the device it names is not paired, and the card stays open", async () => {
    // A daemon that names a row this fake does not know (a stale `/me`, another install's
    // row): the fake refuses like the real executor does, the dialog shows it as a refusal
    // and nothing changed.
    const user = userEvent.setup();
    const harness = createHarness({ me: { desktopDeviceId: "device_from_another_install" } });
    renderApp("/settings", harness);
    const rows = await screen.findAllByTestId("setting-row");
    const cap = rows.find((r) => r.dataset.key === "human.monthly_cap");
    await user.click(within(cap as HTMLElement).getByTestId("setting-change"));
    const dialog = await screen.findByTestId("setting-dialog");
    const input = within(dialog).getByTestId("setting-value");
    await user.clear(input);
    await user.type(input, "200");
    await user.click(within(dialog).getByTestId("setting-apply"));
    const pending = await within(dialog).findByTestId("command-pending");
    await user.click(within(pending).getByTestId("command-yes"));
    const pendingId = postedCallPendingId(harness);
    await waitFor(() =>
      expect(postedCalls(harness, `/commands/${pendingId}/confirm`)).toHaveLength(1),
    );
    expect(postedCalls(harness, `/commands/${pendingId}/confirm`)[0]?.body).toEqual({
      answer: "device",
      deviceId: "device_from_another_install",
    });
    expect(await within(dialog).findByTestId("command-refused")).toHaveTextContent(
      "Not done: unknown device; pair it first.",
    );
    expect(harness.daemon.state.pendingCommands.has(pendingId)).toBe(true);
    expect(harness.daemon.state.changes).toHaveLength(2);
  });

  it("confirms without a device id while /me is not loaded, and the daemon answers with its own row", async () => {
    // `/me` failed (or has not answered yet) while the daemon has its desktop row: the dialog
    // sends the device answer without an id and the daemon-token route answers with that row.
    const user = userEvent.setup();
    const harness = createHarness({
      failing: { "/me": { status: 503, code: "unavailable", message: "me down" } },
    });
    renderApp("/settings", harness);
    const rows = await screen.findAllByTestId("setting-row");
    const cap = rows.find((r) => r.dataset.key === "human.monthly_cap");
    await user.click(within(cap as HTMLElement).getByTestId("setting-change"));
    const dialog = await screen.findByTestId("setting-dialog");
    const input = within(dialog).getByTestId("setting-value");
    await user.clear(input);
    await user.type(input, "200");
    await user.click(within(dialog).getByTestId("setting-apply"));
    const pending = await within(dialog).findByTestId("command-pending");
    await user.click(within(pending).getByTestId("command-yes"));
    const pendingId = postedCallPendingId(harness);
    await waitFor(() =>
      expect(postedCalls(harness, `/commands/${pendingId}/confirm`)).toHaveLength(1),
    );
    expect(postedCalls(harness, `/commands/${pendingId}/confirm`)[0]?.body).toEqual({
      answer: "device",
    });
    expect(await within(dialog).findByTestId("command-sentence")).toHaveTextContent(
      // W15B-16 (w15-words): the fake says the daemon's sentence ("the monthly cap", CHF 0.00).
      "Raised the monthly cap from CHF 150.00 to CHF 200.00.",
    );
  });

  it("says a daemon without a desktop row cannot confirm here and shows its refusal, nothing changed", async () => {
    // A daemon whose `/me` names no row (one composed without its services) refuses an
    // id-less device answer with 409 `conflict`, as the real route does: the status line says
    // so, the dialog shows the daemon's message and the card stays pending.
    const user = userEvent.setup();
    const harness = createHarness({ me: { desktopDeviceId: null } });
    renderApp("/settings", harness);
    expect(await screen.findByTestId("desktop-device")).toHaveTextContent(
      "high-risk changes cannot be confirmed on this PC",
    );
    const rows = await screen.findAllByTestId("setting-row");
    const cap = rows.find((r) => r.dataset.key === "human.monthly_cap");
    await user.click(within(cap as HTMLElement).getByTestId("setting-change"));
    const dialog = await screen.findByTestId("setting-dialog");
    const input = within(dialog).getByTestId("setting-value");
    await user.clear(input);
    await user.type(input, "200");
    await user.click(within(dialog).getByTestId("setting-apply"));
    const pending = await within(dialog).findByTestId("command-pending");
    await user.click(within(pending).getByTestId("command-yes"));
    const pendingId = postedCallPendingId(harness);
    await waitFor(() =>
      expect(postedCalls(harness, `/commands/${pendingId}/confirm`)).toHaveLength(1),
    );
    expect(postedCalls(harness, `/commands/${pendingId}/confirm`)[0]?.body).toEqual({
      answer: "device",
    });
    expect(await within(dialog).findByTestId("error-banner")).toHaveTextContent(
      "no desktop device row to answer for",
    );
    expect(within(dialog).queryByTestId("command-sentence")).toBeNull();
    expect(harness.daemon.state.pendingCommands.has(pendingId)).toBe(true);
    expect(harness.daemon.state.changes).toHaveLength(2);
  });

  it("shows a cancelled change and a refused one without changing anything", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/settings", harness);
    const rows = await screen.findAllByTestId("setting-row");
    const autonomy = rows.find((r) => r.dataset.key === "project.autonomy");
    await user.click(within(autonomy as HTMLElement).getByTestId("setting-change"));
    const dialog = await screen.findByTestId("setting-dialog");
    await user.selectOptions(within(dialog).getByTestId("setting-value"), "1");
    await user.click(within(dialog).getByTestId("setting-apply"));
    const pending = await within(dialog).findByTestId("command-pending");
    await user.click(within(pending).getByTestId("command-no"));
    expect(await within(dialog).findByTestId("command-cancelled")).toHaveTextContent(
      "Nothing changed",
    );
    expect(harness.daemon.state.projects[0]?.autonomyLevel).toBe(2);
    expect(harness.daemon.state.changes).toHaveLength(2);
  });

  it("has a Devices section: pair a phone with the QR, list the devices, revoke one at once (spec R.2)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/settings", harness);
    const section = await screen.findByTestId("devices-section");
    expect(within(section).getByRole("heading", { name: "Devices" })).toBeInTheDocument();
    await within(section).findAllByTestId("device-row");
    expect(within(section).getByTestId("device-current")).toHaveTextContent("this device");

    await user.click(within(section).getByTestId("pairing-start"));
    expect(await within(section).findByTestId("qr-code")).toBeInTheDocument();
    expect(within(section).getByTestId("pairing-code")).toHaveTextContent("K7QX-2MPA");
    expect(within(section).getByTestId("pairing-link")).toHaveTextContent("fr://pair?");
    await user.click(within(section).getByTestId("pairing-done"));

    const phone = within(section)
      .getAllByTestId("device-row")
      .find((r) => r.dataset.device === "dev_phone") as HTMLElement;
    await user.click(within(phone).getByTestId("device-revoke"));
    await user.click(
      within(await screen.findByTestId("revoke-dialog")).getByTestId("revoke-confirm"),
    );
    await waitFor(() =>
      expect(
        within(section)
          .getAllByTestId("device-row")
          .filter((r) => r.dataset.revoked === "false")
          .map((r) => r.dataset.device),
      ).toEqual(["dev_desktop"]),
    );
    expect(postedCalls(harness, "/devices/dev_phone/revoke")).toHaveLength(1);
    expect(harness.daemon.state.devices.find((d) => d.id === "dev_phone")?.revoked).toBe(true);
  });
});

/** The pending id the fake handed out last (the confirm path carries it). */
function postedCallPendingId(harness: ReturnType<typeof createHarness>): string {
  const ids = [...harness.daemon.state.pendingCommands.keys()];
  const last = ids[ids.length - 1];
  if (last) return last;
  const confirm = harness.daemon.state.calls.find((c) =>
    /\/commands\/[^/]+\/confirm$/.test(c.path),
  );
  return confirm?.path.split("/")[2] ?? "";
}
