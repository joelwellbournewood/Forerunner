import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { helpersCommand } from "../src/pages/ModelSettingsSection.tsx";
import { createHarness, type Harness, postedCalls, renderApp } from "./helpers.tsx";

/**
 * helpers-visible (HL-13, HL-22; ADR 0125): Settings → Models has a Helpers column where this
 * install offers helpers. A measured specialist's switch runs `model.settings.set` with field
 * `helpers` (one change log row); a specialist whose helpers were not measured reads "Helpers:
 * Off until measured" and has no switch. Walked on Linux and Windows by the UI job.
 */

const rowOf = async (name: string) => {
  const rows = await screen.findAllByTestId("model-settings-row");
  const row = rows.find((r) => r.dataset.kind === "specialist" && r.dataset.name === name);
  if (!row) throw new Error(`no row ${name}`);
  return row as HTMLElement;
};

/** A harness offering helpers, with an unmeasured specialist (the tester) beside the two. */
function offering(): Harness {
  const harness = createHarness({ acceptsTemperature: false });
  harness.daemon.state.helpers = { offered: true, share: {} };
  const coder = harness.daemon.state.modelSettings.specialists.find((s) => s.name === "coder");
  if (!coder) throw new Error("fixture");
  harness.daemon.state.modelSettings.specialists.push({
    ...structuredClone(coder),
    name: "tester",
    description: "Writes and runs tests.",
  });
  return harness;
}

describe("Settings: a specialist's helpers switch (HL-13)", () => {
  it("switches the coder's helpers off through model.settings.set, one change log row, and the row says Off", async () => {
    const user = userEvent.setup();
    const harness = offering();
    renderApp("/settings", harness);
    const section = await screen.findByTestId("model-settings");
    expect(await within(section).findByTestId("model-settings-col-helpers")).toHaveTextContent(
      "Helpers",
    );
    const coder = await rowOf("coder");
    const cell = within(coder).getByTestId("model-setting-helpers");
    expect(cell).toHaveTextContent("Helpers: On");
    expect(cell).toHaveAttribute("data-source", "default");
    const changesBefore = harness.daemon.state.changes.length;
    await user.click(within(cell).getByTestId("model-setting-helpers-change"));
    const dialog = await screen.findByTestId("setting-dialog");
    const select = within(dialog).getByTestId("setting-value");
    expect(select.tagName).toBe("SELECT");
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["On", "Off"]);
    await user.selectOptions(select, "off");
    await user.click(within(dialog).getByTestId("setting-apply"));
    await waitFor(() => expect(postedCalls(harness, "/commands/execute")).toHaveLength(1));
    const body = postedCalls(harness, "/commands/execute")[0]?.body as {
      commands: { name: string; params: Record<string, unknown> }[];
    };
    expect(body.commands).toEqual([
      {
        name: "model.settings.set",
        params: { agent: "agent_alice", specialist: "coder", field: "helpers", value: false },
      },
    ]);
    const done = await within(dialog).findByTestId("command-done");
    expect(within(done).getByTestId("command-sentence")).toHaveTextContent(
      "Set the helpers switch of the coder specialist for Alice from the default (on) to off.",
    );
    expect(harness.daemon.state.changes.length).toBe(changesBefore + 1);
    await user.click(within(done).getByTestId("command-close"));
    await waitFor(async () =>
      expect(within(await rowOf("coder")).getByTestId("model-setting-helpers")).toHaveTextContent(
        "Helpers: Off",
      ),
    );
    expect(within(await rowOf("coder")).getByTestId("model-setting-helpers")).toHaveAttribute(
      "data-source",
      "agent",
    );
    // The researcher's switch is its own.
    expect(
      within(await rowOf("researcher")).getByTestId("model-setting-helpers"),
    ).toHaveTextContent("Helpers: On");
  });

  it("a specialist whose helpers were not measured reads 'Helpers: Off until measured' and has no switch", async () => {
    renderApp("/settings", offering());
    const tester = await rowOf("tester");
    const cell = within(tester).getByTestId("model-setting-helpers");
    expect(cell).toHaveTextContent("Helpers: Off until measured");
    expect(cell).toHaveAttribute("data-on", "false");
    expect(within(cell).queryByTestId("model-setting-helpers-change")).toBeNull();
  });

  it("an install that offers no helpers shows no Helpers column", async () => {
    renderApp("/settings", createHarness({ acceptsTemperature: false }));
    const section = await screen.findByTestId("model-settings");
    await within(section).findAllByTestId("model-settings-row");
    expect(within(section).queryByTestId("model-settings-col-helpers")).toBeNull();
    expect(within(section).queryAllByTestId("model-setting-helpers")).toHaveLength(0);
  });

  it("maps On and Off to the command's value and refuses anything else", () => {
    const target = { agent: "agent_alice", specialist: "coder", subject: "the coder specialist" };
    const { setting, command } = helpersCommand(target, {
      words: "Helpers: On",
      on: true,
      switchable: true,
      source: "default",
    });
    expect(command.name).toBe("model.settings.set");
    expect(command.params("off")).toEqual({
      agent: "agent_alice",
      specialist: "coder",
      field: "helpers",
      value: false,
    });
    expect(command.params("on")).toMatchObject({ value: true });
    expect(command.params("maybe")).toBeNull();
    expect(setting.risk).toBe("low");
    expect(setting.value).toBe("on");
  });
});
