import type { SandboxState } from "@forerunner/runtime/sandbox/readiness-types";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createHarness, postedCalls, renderApp } from "./helpers.tsx";

// The setup assistant (ADR 0092). 1.0.0 had none: a new user of the installer had to find a
// terminal and `fr setup` before the agent could do anything.

// Credential-shaped values built by concatenation so no scanner sees a token. // not-a-secret
const API_KEY = ["sk-ant-api03-", "ui", "2".repeat(40)].join(""); // not-a-secret
const BAD_KEY = ["sk-ant-api03-", "bad", "2".repeat(40)].join(""); // not-a-secret
const GH_TOKEN = ["github_pat_", "ui_", "1".repeat(40)].join(""); // not-a-secret

const FRESH = {
  setup: {
    complete: false,
    showAssistant: true,
    name: "Dada-",
    timezone: "UTC",
    credentials: { github: false, anthropicApiKey: false, subscription: false },
  },
};

describe("setup assistant", () => {
  it("a fresh install opens the assistant instead of the home page", async () => {
    renderApp("/", createHarness(FRESH));
    expect(await screen.findByTestId("setup-page")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Set up Forerunner" })).toBeInTheDocument();
    expect(screen.getByTestId("setup-name")).toHaveValue("Dada-");
  });

  it("says where keys are kept as the vault reports it, and leaves a name the daemon does not know empty (U-077)", async () => {
    const harness = createHarness({ setup: { ...FRESH.setup, name: "" } });
    renderApp("/", harness);
    const page = await screen.findByTestId("setup-page");
    // The fixture daemon's vault is the encrypted file: the page does not say "never in a file".
    await waitFor(() =>
      expect(page).toHaveTextContent("stored in an encrypted file on this computer"),
    );
    expect(page).not.toHaveTextContent("never in a file");
    expect(screen.getByTestId("setup-name")).toHaveValue("");
    expect(screen.getByTestId("setup-next")).toBeDisabled();
    const health = harness.store.getState().connection.health;
    if (!health) throw new Error("no health");
    harness.store.dispatch({
      type: "connection",
      patch: { health: { ...health, vaultBackend: "keyring" } },
    });
    await waitFor(() =>
      expect(page).toHaveTextContent(
        "stored in your computer's secure credential store, never in a file",
      ),
    );
  });

  it("a step passed with Skip for now reads 'skipped', not ✓ (walk first-project 04)", async () => {
    const user = userEvent.setup();
    renderApp("/", createHarness(FRESH));
    await screen.findByTestId("setup-page");
    await user.type(screen.getByTestId("setup-name"), "Robin");
    await user.click(screen.getByTestId("setup-next"));
    // Claude: no key, so the button skips it.
    await waitFor(() => expect(screen.getByTestId("setup-next")).toHaveTextContent("Skip for now"));
    await user.click(screen.getByTestId("setup-next"));
    await waitFor(() => expect(screen.getByTestId("setup-next")).toHaveTextContent("Skip for now"));
    await user.click(screen.getByTestId("setup-next"));
    await waitFor(() =>
      expect(screen.getByTestId("setup-step-Claude")).toHaveTextContent("Claude (skipped)"),
    );
    expect(screen.getByTestId("setup-step-Claude")).not.toHaveTextContent("✓");
    expect(screen.getByTestId("setup-step-GitHub")).toHaveTextContent("GitHub (skipped)");
    expect(screen.getByTestId("setup-step-Welcome")).toHaveTextContent("✓ Welcome");
  });

  it("a set-up install and a daemon without the routes stay where the app opened", async () => {
    renderApp("/settings");
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByTestId("setup-page")).not.toBeInTheDocument();
    // Settings links to the assistant for later changes.
    expect(screen.getByRole("link", { name: "Open the setup assistant" })).toHaveAttribute(
      "href",
      "/setup",
    );
  });

  it("an older daemon without /setup leaves the app alone", async () => {
    renderApp("/settings", createHarness({ ...FRESH, missingRoutes: ["/setup"] }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("setup-page")).not.toBeInTheDocument();
  });

  it("walks through name, Claude key and GitHub token, checks each on paste and restarts once", async () => {
    const user = userEvent.setup();
    const harness = createHarness(FRESH);
    renderApp("/", harness);
    await screen.findByTestId("setup-page");

    await user.clear(screen.getByTestId("setup-name"));
    await user.type(screen.getByTestId("setup-name"), "Joel");
    await user.clear(screen.getByTestId("setup-timezone"));
    await user.type(screen.getByTestId("setup-timezone"), "Europe/Zurich");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-anthropic-input");
    // w8-shared-repo (W8-repo-2): the agent's name follows the person's and goes with it.
    expect(postedCalls(harness, "/setup/profile").map((c) => c.body)).toEqual([
      { name: "Joel", timezone: "Europe/Zurich", agentName: "Joel's agent" },
    ]);
    // The link to the Claude Console leaves the app.
    expect(screen.getByTestId("setup-anthropic-link")).toHaveAttribute(
      "href",
      "https://console.anthropic.com/settings/keys",
    );

    // A wrong key is explained and nothing is marked saved.
    await user.click(screen.getByTestId("setup-anthropic-input"));
    await user.paste(BAD_KEY);
    expect(await screen.findByTestId("setup-check-result")).toHaveTextContent(/rejected/);
    expect(screen.queryByTestId("setup-saved")).not.toBeInTheDocument();
    // Pasting checks at once; the field is emptied and the key is not shown anywhere.
    await user.click(screen.getByTestId("setup-anthropic-input"));
    await user.paste(API_KEY);
    await waitFor(() =>
      expect(screen.getByTestId("setup-check-result")).toHaveTextContent("✓ Key works"),
    );
    expect(screen.getByTestId("setup-anthropic-input")).toHaveValue("");
    expect(document.body.textContent).not.toContain(API_KEY);
    expect(screen.getByTestId("setup-saved")).toHaveTextContent("An API key is saved.");
    expect(postedCalls(harness, "/setup/anthropic").map((c) => c.body)).toEqual([
      { value: BAD_KEY },
      { value: API_KEY },
    ]);

    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-github-input");
    expect(screen.getByTestId("setup-github-link").getAttribute("href")).toContain(
      "github.com/settings/personal-access-tokens/new",
    );
    // An Anthropic key in the GitHub box says where it belongs.
    await user.click(screen.getByTestId("setup-github-input"));
    await user.paste(API_KEY);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Anthropic credential/);
    await user.type(screen.getByTestId("setup-github-input"), GH_TOKEN);
    await user.click(screen.getByTestId("setup-github-check"));
    await waitFor(() =>
      expect(screen.getByTestId("setup-check-result")).toHaveTextContent("✓ Token works"),
    );

    await user.click(screen.getByTestId("setup-next"));
    expect(await screen.findByTestId("setup-done")).toHaveTextContent("Claude is connected");
    expect(screen.getByTestId("setup-done")).toHaveTextContent("GitHub is connected");
    await user.click(screen.getByTestId("setup-finish"));
    // The fake comes back at once, so the app lands on Home after the restart wait.
    await waitFor(() => expect(screen.queryByTestId("setup-page")).not.toBeInTheDocument(), {
      timeout: 5000,
    });
    expect(postedCalls(harness, "/setup/finish")).toHaveLength(1);
  });

  it("the restart after setup is announced as such, not as an update", async () => {
    const harness = createHarness();
    renderApp("/settings", harness);
    await screen.findByRole("heading", { name: "Settings" });
    harness.store.dispatch({
      type: "restart",
      restart: { reason: "setup", targetVersion: "1.0.1", fromVersion: "1.0.1", exitCode: 86 },
    });
    const banner = await screen.findByTestId("restart-banner");
    expect(banner).toHaveTextContent("to use your new keys");
    expect(banner).not.toHaveTextContent("1.0.1 → 1.0.1");
  });

  it("a first key saved and the assistant left through the sidebar still restarts the service once (U-049)", async () => {
    const user = userEvent.setup();
    const harness = createHarness(FRESH);
    renderApp("/", harness);
    await screen.findByTestId("setup-page");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-anthropic-input");
    await user.click(screen.getByTestId("setup-anthropic-input"));
    await user.paste(API_KEY);
    expect(await screen.findByTestId("setup-in-use")).toHaveTextContent(
      "Forerunner restarts its background service once when you finish or leave this assistant",
    );
    // The person goes Home through the sidebar instead of finishing.
    await user.click(screen.getByRole("link", { name: "Home" }));
    await waitFor(() => expect(postedCalls(harness, "/setup/finish")).toHaveLength(1));
    // The person stays where they went: the assistant does not come back once finish is sent.
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByTestId("setup-page")).not.toBeInTheDocument();
  });

  it("the assistant opens when the app starts, not again on every page the person opens (ADR 0092)", async () => {
    // CI: the gate ran again on every navigation (react-router gives a new navigate function
    // per path), so a person who left the assistant through the sidebar was sent back to its
    // first step, and one who left it after a first key raced the restart's finish.
    const user = userEvent.setup();
    renderApp("/", createHarness(FRESH));
    await screen.findByTestId("setup-page");
    await user.click(screen.getByRole("link", { name: /^Inbox/ }));
    expect(await screen.findByRole("heading", { name: "Inbox" })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByTestId("setup-page")).not.toBeInTheDocument();
    await user.click(screen.getByTestId("more-nav"));
    await user.click(await screen.findByRole("menuitem", { name: "Memory" }));
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByTestId("setup-page")).not.toBeInTheDocument();
    // Settings → Accounts and keys still opens it.
    await user.click(screen.getByRole("link", { name: "Settings" }));
    await screen.findByRole("heading", { name: "Settings" });
  });

  it("a replaced key is in use at once: the assistant says so and nothing restarts (U-049)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/setup", harness);
    await screen.findByTestId("setup-page");
    await user.click(screen.getByTestId("setup-next"));
    expect(await screen.findByTestId("setup-saved")).toHaveTextContent("An API key is saved.");
    await user.click(screen.getByTestId("setup-anthropic-input"));
    await user.paste(API_KEY);
    expect(await screen.findByTestId("setup-in-use")).toHaveTextContent(
      "In use from the next request. No restart needed.",
    );
    await user.click(screen.getByRole("link", { name: "Home" }));
    await waitFor(() => expect(screen.queryByTestId("setup-page")).not.toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 50));
    expect(postedCalls(harness, "/setup/finish")).toHaveLength(0);
  });

  it("the GitHub check lists the repositories the token reaches with its access, and warns (U-051)", async () => {
    const user = userEvent.setup();
    const harness = createHarness(FRESH);
    renderApp("/", harness);
    await screen.findByTestId("setup-page");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-anthropic-input");
    await user.click(screen.getByTestId("setup-next"));
    await user.click(await screen.findByTestId("setup-github-input"));
    await user.paste(GH_TOKEN);
    const list = await screen.findByTestId("setup-github-repos");
    expect(list).toHaveTextContent("Repositories this token reaches:");
    expect(list).toHaveTextContent("joel/site: read and write");
    expect(list).toHaveTextContent("joel/notes: read only");
    expect(screen.getByTestId("setup-check-result")).toHaveTextContent(
      "joel/notes: read only. Your agent cannot push there",
    );
    expect(postedCalls(harness, "/setup/github").map((c) => c.body)).toEqual([{ token: GH_TOKEN }]);

    // A token that reaches nothing says what to change on GitHub.
    await user.click(screen.getByTestId("setup-github-input"));
    await user.paste(`${GH_TOKEN}none`);
    await waitFor(() =>
      expect(screen.getByTestId("setup-check-result")).toHaveTextContent(
        "The token reaches no repository. On GitHub, edit the token",
      ),
    );
    expect(screen.queryByTestId("setup-github-repos")).not.toBeInTheDocument();
  });

  it("a key pasted with a line break inside is not sent and never shown (U-053)", async () => {
    const user = userEvent.setup();
    const harness = createHarness(FRESH);
    renderApp("/", harness);
    await screen.findByTestId("setup-page");
    await user.click(screen.getByTestId("setup-next"));
    await user.click(await screen.findByTestId("setup-anthropic-input"));
    await user.paste(`${API_KEY.slice(0, 25)}\n${API_KEY.slice(25)}`);
    expect(
      await screen.findByText(/It has a line break inside, so it was not checked or saved/),
    ).toBeInTheDocument();
    expect(postedCalls(harness, "/setup/anthropic")).toHaveLength(0);
    expect(screen.getByTestId("setup-anthropic-input")).toHaveValue("");
    expect(document.body.textContent).not.toContain(API_KEY.slice(0, 25));
    expect(document.body.textContent).not.toContain(API_KEY.slice(25));
    // Pasted again in one piece, it is checked as usual.
    await user.paste(API_KEY);
    await waitFor(() =>
      expect(screen.getByTestId("setup-check-result")).toHaveTextContent("✓ Key works"),
    );
    expect(screen.queryByText(/line break inside/)).not.toBeInTheDocument();
  });

  it("set up later closes the assistant without a restart", async () => {
    const user = userEvent.setup();
    const harness = createHarness(FRESH);
    renderApp("/", harness);
    await screen.findByTestId("setup-page");
    await user.click(screen.getByTestId("setup-later"));
    await waitFor(() => expect(screen.queryByTestId("setup-page")).not.toBeInTheDocument());
    expect(postedCalls(harness, "/setup/finish")).toHaveLength(1);
    expect(postedCalls(harness, "/setup/anthropic")).toHaveLength(0);
  });

  // The live run of 2026-11-01: an install with a Claude key and no GitHub token read "Until
  // Claude is connected your agent cannot start work" on the Done step, under "✓ Claude is
  // connected". The sentence showed whenever either credential was missing.
  const toDone = async (credentials: { anthropicApiKey: boolean; github: boolean }) => {
    const user = userEvent.setup();
    const harness = createHarness({
      setup: { ...FRESH.setup, credentials: { ...credentials, subscription: false } },
    });
    renderApp("/", harness);
    await screen.findByTestId("setup-page");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-anthropic-input");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-github-input");
    await user.click(screen.getByTestId("setup-next"));
    return screen.findByTestId("setup-done");
  };

  it("with a Claude key and no GitHub token, the Done step says what is true: work starts, in the project's folder", async () => {
    const done = await toDone({ anthropicApiKey: true, github: false });
    expect(done).toHaveTextContent("✓ Claude is connected.");
    expect(done).toHaveTextContent("✗ GitHub is not connected yet.");
    expect(done).not.toHaveTextContent("Until Claude is connected");
    expect(done).toHaveTextContent(
      "Without GitHub your agent works in each project's own folder on this computer.",
    );
  });

  it("without a Claude key the Done step says work cannot start", async () => {
    const none = await toDone({ anthropicApiKey: false, github: true });
    expect(none).toHaveTextContent("Until Claude is connected your agent cannot start work.");
    expect(none).not.toHaveTextContent("Without GitHub");
  });

  it("with a Claude key and a GitHub token the Done step says neither sentence", async () => {
    const both = await toDone({ anthropicApiKey: true, github: true });
    expect(both).toHaveTextContent("✓ Claude is connected.");
    expect(both).toHaveTextContent("✓ GitHub is connected.");
    expect(both).not.toHaveTextContent("Until Claude is connected");
    expect(both).not.toHaveTextContent("Without GitHub");
    expect(screen.queryByTestId("setup-done-missing")).toBeNull();
  });
});

/**
 * U-106 (F1 of the real project, 10 Dec 2026): the Done step said "For safer coding tasks,
 * install Docker Desktop; Forerunner works without it." as fixed text, while Docker 29.9.3 ran on
 * that Linux computer and only the sandbox image was missing ("Docker is ready; the sandbox is
 * not downloaded yet" in Settings). "Works without it" was not true either: full-review tasks
 * wait until the sandbox is ready. The Done step asks the Settings card's source afresh (its
 * Check again) and says where it stands, what waits, and the one next step for this computer.
 */
describe("U-106: the Done step says where the Docker sandbox stands", () => {
  const toDoneWith = async (sandbox: { state: SandboxState; platform: string }) => {
    const user = userEvent.setup();
    const harness = createHarness({
      setup: {
        ...FRESH.setup,
        credentials: { anthropicApiKey: true, github: true, subscription: false },
      },
      sandbox,
    });
    renderApp("/", harness);
    await screen.findByTestId("setup-page");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-anthropic-input");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-github-input");
    await user.click(screen.getByTestId("setup-next"));
    const done = await screen.findByTestId("setup-done");
    return { done, harness };
  };
  const WAITS =
    "Full-review tasks run their tests and builds in the Docker sandbox; until it is ready they wait, and other tasks run without it.";

  it("Linux, Docker running, the image not downloaded (the real project): says so, what waits, and Download the sandbox in Settings", async () => {
    const { done, harness } = await toDoneWith({ state: "image_missing", platform: "linux" });
    const line = await within(done).findByTestId("setup-done-sandbox");
    expect(line).toHaveTextContent(
      `Docker is ready; the sandbox is not downloaded yet. ${WAITS} Next: click Download the sandbox (about 640 MB) in Settings → Sandbox (Docker).`,
    );
    // The Start dialog's link to the place the step names (join review of U-106).
    expect(
      within(line).getByRole("link", { name: "Open Settings → Sandbox (Docker)" }),
    ).toHaveAttribute("href", "/settings#sandbox");
    expect(done).toHaveTextContent("✗ The Docker sandbox is not ready yet.");
    expect(done).not.toHaveTextContent("Docker Desktop");
    expect(done).not.toHaveTextContent("works without it");
    // Looked at afresh, as Settings' Check again does.
    expect(postedCalls(harness, "/sandbox/check")).toHaveLength(1);
  });

  it("the link to Settings → Sandbox (Docker) opens the card, and leaving the assistant through it after a first key still restarts the service once (U-049)", async () => {
    const user = userEvent.setup();
    const harness = createHarness({
      ...FRESH,
      sandbox: { state: "image_missing", platform: "linux" },
    });
    renderApp("/", harness);
    await screen.findByTestId("setup-page");
    await user.click(screen.getByTestId("setup-next"));
    await user.click(await screen.findByTestId("setup-anthropic-input"));
    await user.paste(API_KEY);
    expect(await screen.findByTestId("setup-in-use")).toHaveTextContent(
      "Forerunner restarts its background service once when you finish or leave this assistant",
    );
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-github-input");
    await user.click(screen.getByTestId("setup-next"));
    const line = await within(await screen.findByTestId("setup-done")).findByTestId(
      "setup-done-sandbox",
    );
    await user.click(within(line).getByRole("link", { name: "Open Settings → Sandbox (Docker)" }));
    const card = await screen.findByTestId("sandbox-settings");
    expect(await within(card).findByTestId("sandbox-download")).toHaveTextContent(
      "Download the sandbox (about 640 MB)",
    );
    await waitFor(() => expect(postedCalls(harness, "/setup/finish")).toHaveLength(1));
    expect(screen.queryByTestId("setup-page")).not.toBeInTheDocument();
  });

  /**
   * U-106 join review: with no first key added here (a subscription found at start, GitHub
   * skipped), nothing needed a restart, so leaving through the link sent no finish and the
   * assistant opened again at the next start. The person reached the last step: the link
   * finishes the assistant as Start using Forerunner does.
   */
  it("the link to Settings → Sandbox (Docker) with no new key finishes the assistant: it does not open again at the next start", async () => {
    const user = userEvent.setup();
    const harness = createHarness({
      setup: {
        ...FRESH.setup,
        credentials: { anthropicApiKey: false, github: false, subscription: true },
      },
      sandbox: { state: "image_missing", platform: "linux" },
    });
    const first = renderApp("/", harness);
    await screen.findByTestId("setup-page");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-anthropic-input");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-github-input");
    await user.click(screen.getByTestId("setup-next"));
    const line = await within(await screen.findByTestId("setup-done")).findByTestId(
      "setup-done-sandbox",
    );
    await user.click(within(line).getByRole("link", { name: "Open Settings → Sandbox (Docker)" }));
    expect(
      await within(await screen.findByTestId("sandbox-settings")).findByTestId("sandbox-download"),
    ).toHaveTextContent("Download the sandbox (about 640 MB)");
    await waitFor(() => expect(postedCalls(harness, "/setup/finish")).toHaveLength(1));
    // The next start: the app stays where it opens, not on the assistant.
    first.unmount();
    renderApp("/settings", harness);
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 200));
    expect(screen.queryByTestId("setup-page")).not.toBeInTheDocument();
  });

  it("Windows without Docker: install Docker Desktop, with its page", async () => {
    const { done } = await toDoneWith({ state: "not_installed", platform: "windows" });
    expect(await within(done).findByTestId("setup-done-sandbox")).toHaveTextContent(
      `Docker is not installed on this computer. ${WAITS} Next: install Docker Desktop and start it, then Check again in Settings → Sandbox (Docker).`,
    );
    expect(within(done).getByTestId("setup-done-docker-link")).toHaveAttribute(
      "href",
      "https://www.docker.com/products/docker-desktop/",
    );
  });

  it("Linux without Docker: Docker (or Podman), never Docker Desktop", async () => {
    const { done } = await toDoneWith({ state: "not_installed", platform: "linux" });
    expect(await within(done).findByTestId("setup-done-sandbox")).toHaveTextContent(
      `Docker is not installed on this computer. ${WAITS} Next: install Docker (or Podman) and start it, then Check again in Settings → Sandbox (Docker).`,
    );
    expect(done).not.toHaveTextContent("Docker Desktop");
    expect(within(done).queryByTestId("setup-done-docker-link")).toBeNull();
  });

  it("Linux, Docker installed but not running: start Docker", async () => {
    const { done } = await toDoneWith({ state: "not_running", platform: "linux" });
    expect(await within(done).findByTestId("setup-done-sandbox")).toHaveTextContent(
      `Docker is installed but not running. ${WAITS} Next: start Docker, then Check again in Settings → Sandbox (Docker).`,
    );
  });

  it("ready: one line says so, no step, and no Docker sentence in the money line", async () => {
    const { done } = await toDoneWith({ state: "ready", platform: "linux" });
    expect(await within(done).findByText("✓ The Docker sandbox is ready.")).toBeInTheDocument();
    expect(within(done).queryByTestId("setup-done-sandbox")).toBeNull();
    expect(within(done).getByTestId("setup-done-spending")).not.toHaveTextContent("Docker");
  });
});

/**
 * live-early (W8j-lce-setupcap, never cut: a false money sentence). The Done step said 'CHF 150 a
 * month and CHF 5 per session to start with' while this install's cap was CHF 23.06 (fixed text
 * that never read GET /me). It names the cap /me returns, with two decimals; the real daemon's
 * figure after budget.set: real-daemon-setup-cap.test.ts.
 */
describe("live-early: the Done step names this install's monthly cap (W8j-lce-setupcap)", () => {
  it("with the cap at CHF 23.06, Done reads 'CHF 23.06 a month, and CHF 5.00 per session for each new project'", async () => {
    const user = userEvent.setup();
    const harness = createHarness({
      ...FRESH,
      me: { monthlyCap: { usdMicro: 28_825_000, chfMicro: 23_060_000 } },
    });
    renderApp("/setup", harness);
    await screen.findByTestId("setup-page");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-anthropic-input");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-github-input");
    await user.click(screen.getByTestId("setup-next"));
    const done = await screen.findByTestId("setup-done");
    await waitFor(() =>
      expect(done).toHaveTextContent(
        "Spending is capped by the program, not by the agent: CHF 23.06 a month, and CHF 5.00 per session for each new project.",
      ),
    );
    expect(done).not.toHaveTextContent("CHF 150");
    // Every figure has two decimals (design §5 rule 7).
    expect(done.textContent ?? "").not.toMatch(/CHF \d+(?![.\d])/);
  });

  /**
   * fixup2 live-early (N6, W8j-lce-setupcap): the session budget the sentence names is the one
   * GET /me answers (`sessionCapDefault`, the daemon's `DEFAULT_SESSION_CAP_CHF`), never a figure
   * of the page's own. Before, SetupPage.tsx kept `SESSION_DEFAULT_CHF_MICRO = 5_000_000`: had the
   * daemon's default moved, the page would still have said CHF 5.00. The real daemon's answer:
   * real-daemon-setup-cap.test.ts.
   */
  it("names the session budget GET /me answers for a new project (CHF 7.50 here), not one of its own", async () => {
    const user = userEvent.setup();
    const harness = createHarness({
      ...FRESH,
      me: {
        monthlyCap: { usdMicro: 28_825_000, chfMicro: 23_060_000 },
        sessionCapDefault: { usdMicro: 9_375_000, chfMicro: 7_500_000 },
      },
    });
    renderApp("/setup", harness);
    await screen.findByTestId("setup-page");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-anthropic-input");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-github-input");
    await user.click(screen.getByTestId("setup-next"));
    const done = await screen.findByTestId("setup-done");
    await waitFor(() =>
      expect(done).toHaveTextContent(
        "Spending is capped by the program, not by the agent: CHF 23.06 a month, and CHF 7.50 per session for each new project.",
      ),
    );
    expect(done).not.toHaveTextContent("CHF 5.00");
  });
});

describe("w8-shared-repo, wave 8: the profile step names the agent (W8-repo-2)", () => {
  const LINE =
    "Your agent's name appears on GitHub, in its commits and its status comment; change it here or later in Settings.";

  it("the agent's name follows the name the person types ('Ada's agent'), says it appears on GitHub, and Continue sends it", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ setup: { ...FRESH.setup, name: "" } });
    renderApp("/", harness);
    await screen.findByTestId("setup-page");
    expect(screen.getByTestId("setup-agent-name")).toHaveValue("Agent");
    expect(screen.getByTestId("setup-agent-name-line")).toHaveTextContent(LINE);
    await user.type(screen.getByTestId("setup-name"), "Ada Lovelace");
    expect(screen.getByTestId("setup-agent-name")).toHaveValue("Ada's agent");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-anthropic-input");
    expect(postedCalls(harness, "/setup/profile").map((c) => c.body)).toEqual([
      { name: "Ada Lovelace", timezone: "UTC", agentName: "Ada's agent" },
    ]);
    const principal = harness.daemon.state.agents.find((a) => a.kind === "principal");
    expect(principal?.name).toBe("Ada's agent");
  });

  it("a name the person types for the agent stops following theirs and is sent as typed", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ setup: { ...FRESH.setup, name: "" } });
    renderApp("/", harness);
    await screen.findByTestId("setup-page");
    await user.clear(screen.getByTestId("setup-agent-name"));
    await user.type(screen.getByTestId("setup-agent-name"), "Kite");
    await user.type(screen.getByTestId("setup-name"), "Ada");
    expect(screen.getByTestId("setup-agent-name")).toHaveValue("Kite");
    await user.click(screen.getByTestId("setup-next"));
    await screen.findByTestId("setup-anthropic-input");
    expect(postedCalls(harness, "/setup/profile").map((c) => c.body)).toEqual([
      { name: "Ada", timezone: "UTC", agentName: "Kite" },
    ]);
  });

  it("an agent the person named before keeps its name in the field when they rename themselves", async () => {
    const user = userEvent.setup();
    const harness = createHarness({ setup: { ...FRESH.setup, name: "Ada" } });
    const principal = harness.daemon.state.agents.find((a) => a.kind === "principal");
    if (principal) principal.name = "Kite";
    renderApp("/", harness);
    await screen.findByTestId("setup-page");
    expect(screen.getByTestId("setup-agent-name")).toHaveValue("Kite");
    await user.clear(screen.getByTestId("setup-name"));
    await user.type(screen.getByTestId("setup-name"), "Adele");
    expect(screen.getByTestId("setup-agent-name")).toHaveValue("Kite");
  });
});
