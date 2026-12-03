import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, renderApp } from "./helpers.tsx";

/**
 * w8f-chat-tail, wave 8: chat's carried work on the screen the person uses (the fake daemon,
 * in step with the real one's `link` on POST /chat and the conversation). Each later area
 * appends its own describe block, '<key>, wave 8'.
 */

describe("w8f-chat-tail, wave 8: a chat reply's link (L4-chat-104, W8e-left-76)", () => {
  it("'switch to Beacon' in Atlas's Chat tab keeps the tab on Atlas and shows 'Open Beacon' under the reply, which opens Beacon", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "switch to Beacon");
    await user.click(screen.getByTestId("chat-send"));
    const bubble = await waitFor(() => {
      const b = screen.getAllByTestId("chat-agent")[0] as HTMLElement;
      expect(b).toHaveTextContent("This chat stays about Atlas.");
      return b;
    });
    expect(await screen.findByTestId("project-header")).toHaveTextContent("Atlas");
    const link = within(bubble).getByTestId("chat-reply-link");
    expect(link).toHaveTextContent("Open Beacon");
    await user.click(link);
    await waitFor(() => expect(screen.getByTestId("project-header")).toHaveTextContent("Beacon"));
  });

  it("'Fixing the tasks needs Claude: connect it in Settings, Basics.' shows 'Open Settings', which opens Settings at Accounts and keys", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.nextChatTurn = {
      reply: "Fixing the tasks needs Claude: connect it in Settings, Basics.",
      link: { label: "Open Settings", to: "/settings#accounts" },
    };
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "fix the tasks");
    await user.click(screen.getByTestId("chat-send"));
    const bubble = await waitFor(() => {
      const b = screen.getAllByTestId("chat-agent")[0] as HTMLElement;
      expect(b).toHaveTextContent("Fixing the tasks needs Claude: connect it in Settings, Basics.");
      return b;
    });
    const link = within(bubble).getByTestId("chat-reply-link");
    expect(link).toHaveTextContent("Open Settings");
    expect(link).toHaveAttribute("href", "/settings#accounts");
    await user.click(link);
    const accounts = await screen.findByTestId("settings-accounts");
    expect(accounts).toHaveAttribute("id", "accounts");
    expect(within(accounts).getByText("Accounts and keys")).toBeInTheDocument();
  });

  it("a plain answer shows no link", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "what is left?");
    await user.click(screen.getByTestId("chat-send"));
    await waitFor(() => expect(screen.getAllByTestId("chat-agent").length).toBeGreaterThan(0));
    expect(screen.queryByTestId("chat-reply-link")).toBeNull();
  });
});

// w8i-redo-minor-a, wave 8 (W8h-ct8-nomodellink, W8e-left-76's sibling): the reply that says a
// Claude key is missing and where to add one has the link that opens it. Before: the words named
// "Settings → Accounts and keys → Open the setup assistant" and nothing under them opened it.
describe("w8i-redo-minor-a, wave 8: the no-model reply opens Settings (W8h-ct8-nomodellink)", () => {
  it("without a Claude key, a line only Claude can answer shows 'Open Settings', which opens Settings at Accounts and keys", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ noModel: true });
    renderApp("/projects/proj_atlas/chat", harness);
    const input = await screen.findByTestId("chat-input");
    await waitFor(() => expect(input).toBeEnabled());
    await user.type(input, "What should we do first?");
    await user.click(screen.getByTestId("chat-send"));
    const bubble = await waitFor(() => {
      const b = screen.getAllByTestId("chat-agent")[0] as HTMLElement;
      expect(b).toHaveTextContent("No Claude key or subscription is set up yet");
      return b;
    });
    const link = within(bubble).getByTestId("chat-reply-link");
    expect(link).toHaveTextContent("Open Settings");
    expect(link).toHaveAttribute("href", "/settings#accounts");
    await user.click(link);
    const accounts = await screen.findByTestId("settings-accounts");
    expect(within(accounts).getByText("Accounts and keys")).toBeInTheDocument();
  });
});
