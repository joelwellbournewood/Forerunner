import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import {
  columnsFor,
  modelSettingCommand,
  optionsFor,
  rowsOf,
} from "../src/pages/ModelSettingsSection.tsx";
import { MODEL_SETTINGS, SETTINGS } from "./fixtures.ts";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * Settings → Models (spec D.4, ADR 0072): model, effort, max tokens, speed mode and timeout per
 * agent and specialist with the defaults from the effort table or the registry file; the
 * temperature column only for a provider whose capability flag says it accepts one; changes
 * through `model.settings.set` with the change card and the change log.
 */

const rowOf = async (kind: string, name: string, mode?: string) => {
  const rows = await screen.findAllByTestId("model-settings-row");
  const row = rows.find(
    (r) => r.dataset.kind === kind && r.dataset.name === name && (!mode || r.dataset.mode === mode),
  );
  if (!row) throw new Error(`no row ${kind} ${name} ${mode ?? ""}`);
  return row as HTMLElement;
};

describe("Settings: models per agent and specialist", () => {
  it("shows model, effort, max tokens, speed mode and timeout with their defaults and sources", async () => {
    renderApp("/settings", createHarness({ acceptsTemperature: false }));
    const section = await screen.findByTestId("model-settings");
    await within(section).findAllByTestId("model-settings-row");
    for (const field of ["tier", "effort", "max_tokens", "speed_mode", "timeout_minutes"])
      expect(within(section).getByTestId(`model-settings-col-${field}`)).toBeInTheDocument();
    const planning = await rowOf("agent", "Alice", "planning");
    expect(within(planning).getByTestId("model-setting-tier")).toHaveTextContent(
      "sonnet (fake-sonnet)",
    );
    expect(within(planning).getByTestId("model-setting-max_tokens")).toHaveTextContent("16000");
    expect(within(planning).getByTestId("model-setting-max_tokens")).toHaveTextContent(
      "effort table",
    );
    expect(within(planning).getByTestId("model-setting-timeout_minutes")).toHaveTextContent("5");
    // An agent override is marked and says the default it replaced.
    const chat = await rowOf("agent", "Alice", "text_chat");
    const chatTokens = within(chat).getByTestId("model-setting-max_tokens");
    expect(chatTokens).toHaveAttribute("data-source", "agent");
    expect(within(chatTokens).getByText("set")).toHaveAttribute(
      "title",
      "default 400 from the effort table",
    );
    // A specialist's own values come from its registry file.
    const coder = await rowOf("specialist", "coder");
    expect(within(coder).getByTestId("model-setting-timeout_minutes")).toHaveTextContent(
      "45 registry file",
    );
    expect(within(coder).getByTestId("model-setting-speed_mode")).toHaveTextContent("standard");
    // The critic is shown but not editable here (spec H sets its model).
    const critic = await rowOf("agent", "Critic", "critic_t1");
    expect(within(critic).queryAllByTestId("model-setting-change")).toHaveLength(0);
    expect(within(critic).getByTestId("model-settings-note")).toHaveTextContent(/review tiers/);
  });

  it("hides temperature for a provider that does not accept one", async () => {
    renderApp("/settings", createHarness({ acceptsTemperature: false }));
    const section = await screen.findByTestId("model-settings");
    await within(section).findAllByTestId("model-settings-row");
    expect(within(section).queryByTestId("model-settings-col-temperature")).toBeNull();
    expect(within(section).queryAllByTestId("model-setting-temperature")).toHaveLength(0);
    expect(within(section).getByTestId("model-provider")).toHaveTextContent("takes no temperature");
  });

  it("shows temperature for a provider that accepts one", async () => {
    renderApp("/settings", createHarness({ acceptsTemperature: true }));
    const section = await screen.findByTestId("model-settings");
    await within(section).findAllByTestId("model-settings-row");
    expect(within(section).getByTestId("model-settings-col-temperature")).toBeInTheDocument();
    const researcher = await rowOf("specialist", "researcher");
    expect(within(researcher).getByTestId("model-setting-temperature")).toHaveTextContent("0.2");
    expect(within(section).getByTestId("model-provider")).toHaveTextContent(
      "accepts a temperature",
    );
  });

  it("changes a specialist's max tokens through model.settings.set and shows the new value", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ acceptsTemperature: false });
    renderApp("/settings", harness);
    const coder = await rowOf("specialist", "coder");
    await user.click(
      within(within(coder).getByTestId("model-setting-max_tokens")).getByTestId(
        "model-setting-change",
      ),
    );
    const dialog = await screen.findByTestId("setting-dialog");
    const input = within(dialog).getByTestId("setting-value");
    expect(input).toHaveValue("default");
    await user.clear(input);
    await user.type(input, "8000");
    await user.click(within(dialog).getByTestId("setting-apply"));
    await waitFor(() => expect(postedCalls(harness, "/commands/execute")).toHaveLength(1));
    expect(postedCalls(harness, "/commands/execute")[0]?.body).toEqual({
      commands: [
        {
          name: "model.settings.set",
          params: { agent: "agent_alice", specialist: "coder", field: "max_tokens", value: 8000 },
        },
      ],
      wordsUsed: "Settings: specialist.coder.max_tokens to 8000",
      source: "ui",
    });
    const done = await within(dialog).findByTestId("command-done");
    expect(within(done).getByTestId("command-sentence")).toHaveTextContent(
      "Set the max tokens per call of the coder specialist for Alice from the default to 8000. Undo.",
    );
    await user.click(within(done).getByTestId("command-close"));
    await waitFor(async () =>
      expect(
        within(await rowOf("specialist", "coder")).getByTestId("model-setting-max_tokens"),
      ).toHaveAttribute("data-source", "agent"),
    );
    expect(
      within(await rowOf("specialist", "coder")).getByTestId("model-setting-max_tokens"),
    ).toHaveTextContent("8000");
  });

  it("picks a speed mode from a list; fast asks for a yes on the change card", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ acceptsTemperature: false });
    renderApp("/settings", harness);
    const coder = await rowOf("specialist", "coder");
    await user.click(
      within(within(coder).getByTestId("model-setting-speed_mode")).getByTestId(
        "model-setting-change",
      ),
    );
    const dialog = await screen.findByTestId("setting-dialog");
    const select = within(dialog).getByTestId("setting-value");
    expect(select.tagName).toBe("SELECT");
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["default (standard, effort table)", "standard", "fast"]);
    await user.selectOptions(select, "fast");
    await user.click(within(dialog).getByTestId("setting-apply"));
    const pending = await within(dialog).findByTestId("command-pending");
    expect(within(pending).getByTestId("change-card")).toHaveAttribute("data-risk", "medium");
    await user.click(within(pending).getByTestId("command-yes"));
    await within(dialog).findByTestId("command-done");
  });

  it("maps every field to the command's parameters and refuses values out of range", () => {
    const target = { agent: "agent_alice", mode: "planning", subject: "Alice · planning" };
    const planning = MODEL_SETTINGS.agents[0]?.modes[0];
    if (!planning) throw new Error("fixture");
    const tokens = modelSettingCommand(target, "max_tokens", planning.maxTokens);
    expect(tokens.command.name).toBe("model.settings.set");
    expect(tokens.command.params("20000")).toEqual({
      agent: "agent_alice",
      mode: "planning",
      field: "max_tokens",
      value: 20000,
    });
    expect(tokens.command.params("default")).toMatchObject({ value: null });
    expect(tokens.command.params("0")).toBeNull();
    expect(tokens.command.params("200000")).toBeNull();
    expect(tokens.command.params("1.5")).toBeNull();
    expect(tokens.setting.risk).toBe("low");
    const tier = modelSettingCommand(target, "tier", planning.tier);
    expect(tier.command.params("opus")).toMatchObject({ field: "tier", value: "opus" });
    expect(tier.command.params("gpt")).toBeNull();
    expect(tier.setting.risk).toBe("medium");
    const temp = modelSettingCommand(target, "temperature", planning.temperature ?? planning.tier);
    expect(temp.command.params("0.7")).toMatchObject({ value: 0.7 });
    expect(temp.command.params("1.2")).toBeNull();
    // Rows: two of Alice's modes, the critic's, then the specialists.
    expect(rowsOf(MODEL_SETTINGS).map((r) => r.label)).toEqual([
      "Alice · planning",
      "Alice · chat",
      "Critic · review tier 1",
      "coder",
      "researcher",
    ]);
    expect(columnsFor(MODEL_SETTINGS).map((c) => c.field)).toContain("temperature");
    expect(
      columnsFor({ provider: { ...MODEL_SETTINGS.provider, acceptsTemperature: false } }).map(
        (c) => c.field,
      ),
    ).not.toContain("temperature");
  });

  it("offers a specialist's effort only up to its max_effort", async () => {
    const user = userEvent.setup();
    renderApp("/settings", createHarness({ acceptsTemperature: false }));
    const coder = await rowOf("specialist", "coder");
    await user.click(
      within(within(coder).getByTestId("model-setting-effort")).getByTestId("model-setting-change"),
    );
    const dialog = await screen.findByTestId("setting-dialog");
    const options = within(within(dialog).getByTestId("setting-value"))
      .getAllByRole("option")
      .map((o) => o.getAttribute("value"));
    // The fixture's coder says max_effort high: no xhigh, no max.
    expect(options).toEqual(["default", "low", "medium", "high"]);
    const target = {
      agent: "agent_alice",
      specialist: "coder",
      subject: "coder",
      maxEffort: "high",
    };
    const effort = MODEL_SETTINGS.specialists[0]?.settings.effort;
    if (!effort) throw new Error("fixture");
    expect(modelSettingCommand(target, "effort", effort).command.params("max")).toBeNull();
    expect(optionsFor("effort", {})).toEqual(["low", "medium", "high", "xhigh", "max"]);
    expect(optionsFor("tier", { maxEffort: "low" })).toEqual(["haiku", "sonnet", "opus", "fable"]);
  });

  it("names the missing route on an older daemon and keeps the rest of the page", async () => {
    renderApp("/settings", createHarness({ missingRoutes: ["/settings/models"] }));
    const section = await screen.findByTestId("model-settings");
    await waitFor(() => expect(section).toHaveTextContent("/settings/models"));
    // Every row of "All settings" is still there (the fixture's, the D.16 slider row included).
    expect(await screen.findAllByTestId("setting-row")).toHaveLength(SETTINGS.length);
  });

  it("sets the effort of several rows in one change (ADR 0096)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/settings", harness);
    const coder = await rowOf("specialist", "coder");
    const planning = await rowOf("agent", "Alice", "planning");
    const button = screen.getByTestId("model-effort-selected");
    expect(button).toBeDisabled();
    await user.click(within(planning).getByTestId("model-settings-select"));
    await user.click(within(coder).getByTestId("model-settings-select"));
    expect(button).toHaveTextContent("Set effort for 2 selected");
    await user.click(button);
    const dialog = await screen.findByTestId("setting-dialog");
    await user.selectOptions(within(dialog).getByTestId("setting-value"), "low");
    await user.click(within(dialog).getByTestId("setting-apply"));
    await within(dialog).findByTestId("command-pending");
    const sent = postedCalls(harness, "/commands/execute");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toMatchObject({
      commands: [
        {
          name: "model.effort.set",
          params: { targets: [{ mode: "planning" }, { specialist: "coder" }], value: "low" },
        },
      ],
    });
    // The critic's rows follow the review rules: no box, and "all" leaves them out.
    const critic = await rowOf("agent", "Critic", "critic_t1");
    expect(within(critic).queryByTestId("model-settings-select")).toBeNull();
    await user.click(screen.getByTestId("model-settings-select-all"));
    expect(button).toHaveTextContent(
      `Set effort for ${screen.getAllByTestId("model-settings-select").length} selected`,
    );
  });
});
