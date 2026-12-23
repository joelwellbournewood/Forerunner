import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { createClient } from "../src/api/client.ts";
import type { EventSourceLike, StreamOptions } from "../src/api/sse.ts";
import { ON_GITHUB_CHANGED } from "../src/pages/project/SummaryTab.tsx";
import { AppRoutes } from "../src/routes.tsx";
import { AppProvider } from "../src/store/context.tsx";
import { createHarness, type Harness, postedCalls, renderApp, testConfig } from "./helpers.tsx";

/**
 * w8i-tests-carried (W8h-win-flake2): what appears after a click waits on the fake daemon's
 * answer for up to 10 s, as the slow cases here always did. findBy's default 1 s ran out on
 * windows-latest in the Desktop app run on bf9f595 while the UI suite took 1957 s
 * ("pr-preview-error"); it passes as soon as the answer is shown.
 */
const ANSWER = { timeout: 10_000 };

/**
 * Today at this time on the person's clock (l4-cred-screens, L4-creds-20: Files writes times in
 * the person's zone, and the fake's person is in Zurich; before, in the computer's).
 */
function personToday(h: number, m: number): Date {
  const zone = { timeZone: "Europe/Zurich" };
  const day = new Date().toLocaleDateString("en-CA", zone);
  const pad = (n: number) => String(n).padStart(2, "0");
  const guess = new Date(`${day}T${pad(h)}:${pad(m)}:00Z`);
  const [sh, sm] = guess
    .toLocaleTimeString("en-GB", { ...zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .split(":")
    .map(Number);
  return new Date(guess.getTime() - ((sh ?? 0) * 60 + (sm ?? 0) - (h * 60 + m)) * 60_000);
}

/** The daemon's `/events` stream from the fake daemon's listeners, open at once. */
function liveEvents(harness: Harness): StreamOptions {
  const factory = (_url: string): EventSourceLike => {
    const listeners = new Map<string, Array<(ev: MessageEvent) => void>>();
    const fromDaemon = (event: string, data: unknown) => {
      for (const l of listeners.get(event) ?? []) l({ data: JSON.stringify(data) } as MessageEvent);
    };
    const es: EventSourceLike & { readyState: number } = {
      readyState: 0,
      onerror: null,
      onopen: null,
      addEventListener(type, listener) {
        listeners.set(type, [...(listeners.get(type) ?? []), listener]);
      },
      close() {
        es.readyState = 2;
        harness.daemon.state.listeners.delete(fromDaemon);
      },
    };
    harness.daemon.state.listeners.add(fromDaemon);
    queueMicrotask(() => {
      es.readyState = 1;
      es.onopen?.(new Event("open"));
    });
    return es;
  };
  return { eventSource: factory, setTimer: () => 0, clearTimer: () => {} };
}

/**
 * W8i-win-flake3: a harness whose second read of `path` waits until `answer()`. The Overview
 * read its pull requests twice when it opened (the read of `useAsync`, then again for the
 * project's version), and the rows showed from the first read while the second was on its way:
 * windows-latest went on with the test there before the second read was even sent. Since
 * w8j-start-truth (W8i-f3-doubleread) it opens with one read, and the case sends the second
 * itself, as the 'On GitHub' block does when it reads something new. `held()`
 * says the second read waits; `answer()` lets the fake answer it as its state is then, and
 * returns once the Overview has applied that answer (every promise job runs before the timer,
 * and act renders what they set).
 */
function holdSecondRead(path: string): Harness & {
  held: () => boolean;
  answer: () => Promise<void>;
} {
  const harness = createHarness();
  const { app } = harness.daemon;
  let reads = 0;
  let held = false;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const client = createClient(testConfig(), (input, init) => {
    const get = (init?.method ?? "GET") === "GET";
    if (get && new URL(String(input)).pathname === path && ++reads === 2) {
      held = true;
      return gate.then(() => {
        held = false;
        return app.fetch(new Request(input, init));
      });
    }
    return Promise.resolve(app.fetch(new Request(input, init)));
  });
  return {
    ...harness,
    client,
    held: () => held,
    answer: () =>
      act(async () => {
        release();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }),
  };
}

/**
 * The project page as a person uses it to see progress and results (design §3.4, §3.10): the
 * walks found no screen that showed the project's folder, Docs refusing index.html, a header
 * reading "planning · good · active · autonomy" while a session ran, Start session enabled
 * during a run, and a header that kept an old "needs you" until a reload.
 */
describe("Files (design §3.10)", () => {
  it("lists the project's folder as a tree with change dates and opens a text file inline", async () => {
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas/files");
    const tab = await screen.findByTestId("files-tab");
    expect(within(tab).getByTestId("folder-path")).toHaveTextContent(
      "/home/alice/.local/share/forerunner/worktrees/proj_atlas",
    );
    // Atlas is linked to org/atlas: the folder is this computer's copy, and the page says where
    // the work in pull requests is (ADR 0106). Not brought to what is merged yet (no time):
    // it claims nothing about merges (review of merged-copy).
    const line = await within(tab).findByTestId("files-repository");
    expect(line).toHaveTextContent(
      "This computer's copy of org/atlas. Work waiting in a pull request is on the Overview.",
    );
    expect(line).not.toHaveTextContent("as merged");
    // In a browser the path is to copy; Open folder is the desktop app's.
    expect(within(tab).getByTestId("folder-copy")).toHaveTextContent("Copy path");
    expect(within(tab).queryByTestId("folder-open")).toBeNull();
    const rows = within(tab).getAllByTestId("file-row");
    expect(rows.map((r) => r.dataset.path)).toEqual([
      "README.md",
      "site/index.html",
      "site/logo.png",
      "site/search.js",
    ]);
    expect(within(tab).getByTestId("file-dir")).toHaveTextContent("site/");
    await user.click(within(rows[1] as HTMLElement).getByText("index.html"));
    const view = await screen.findByTestId("file-view", {}, ANSWER);
    expect(within(view).getByTestId("file-view-path")).toHaveTextContent("site/index.html");
    expect(await within(view).findByTestId("file-content", {}, ANSWER)).toHaveTextContent(
      "<h1>Atlas docs</h1>",
    );
    await user.click(within(rows[2] as HTMLElement).getByText("logo.png"));
    expect(await screen.findByTestId("file-binary", {}, ANSWER)).toHaveTextContent(
      "Not a text file",
    );
  });

  it("a link with ?path= opens that file; a project with nothing written says so", async () => {
    const first = renderApp("/projects/proj_atlas/files?path=README.md");
    expect(await screen.findByTestId("file-content", {}, ANSWER)).toHaveTextContent(
      "The documentation site.",
    );
    first.unmount();
    renderApp("/projects/proj_beacon/files");
    expect(await screen.findByTestId("files-empty")).toHaveTextContent("Nothing written yet.");
  });

  it("a copy that stopped following what is merged says so and why, never 'As merged'; once it follows again the line says when (R-copystuck)", async () => {
    const harness = createHarness();
    const today = personToday(14, 5);
    const line =
      "You changed README.md in this copy, and a merge changed it too: move your change out of the way and the copy follows again.";
    harness.daemon.state.copies.proj_atlas = {
      updatedAt: today.toISOString(),
      localOnly: null,
      stopped: { reason: "changed", files: ["README.md"], line },
    };
    render(
      <AppProvider
        client={harness.client}
        store={harness.store}
        streamOptions={liveEvents(harness)}
      >
        <MemoryRouter initialEntries={["/projects/proj_atlas/files"]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );
    const tab = await screen.findByTestId("files-tab");
    const said = await within(tab).findByTestId("files-repository");
    // W14-5 (polish-words): what happened, then what to do; the pull requests' line, which has
    // nothing to do with the stuck copy, is left out (it was three sentences).
    expect(said.textContent).toBe(
      `This computer's copy of org/atlas has not followed merges since 14:05. ${line}`,
    );
    expect(said).not.toHaveTextContent("As merged");
    // The person moved their change away; the next merge brought the copy up to date.
    const later = new Date(today);
    later.setMinutes(9);
    harness.daemon.state.copies.proj_atlas = { updatedAt: later.toISOString(), localOnly: null };
    for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    await waitFor(() =>
      expect(within(tab).getByTestId("files-repository")).toHaveTextContent(
        "This computer's copy of org/atlas. As merged on GitHub, updated 14:09.",
      ),
    );
  });

  // U-110 (W8j-wf-wincopy): a repository whose names Windows cannot hold gets no copy here; the
  // Files tab says so with the names and what to do (the daemon's line), never that a copy is
  // there and nothing was written.
  it("no copy because the repository holds names Windows cannot hold: the Files tab says the daemon's line alone (U-110)", async () => {
    const harness = createHarness();
    const line =
      "Windows cannot hold CON.txt, a:b.txt and what?.md from org/atlas, so this computer makes no copy of it: rename them in the repository, then try again. Windows refuses a name it keeps, such as CON, a name with a character such as : or ?, and two names that differ only in capitals.";
    harness.daemon.state.copies.proj_atlas = {
      updatedAt: null,
      localOnly: null,
      stopped: { reason: "names", files: ["CON.txt", "a:b.txt", "what?.md"], line },
    };
    render(
      <AppProvider
        client={harness.client}
        store={harness.store}
        streamOptions={liveEvents(harness)}
      >
        <MemoryRouter initialEntries={["/projects/proj_atlas/files"]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );
    const tab = await screen.findByTestId("files-tab");
    const said = await within(tab).findByTestId("files-repository");
    expect(said.textContent).toBe(line);
    expect(said).not.toHaveTextContent("has not followed merges");
  });

  it("a repository project's copy says when it is as merged on GitHub, lists Local only with its line and Open folder, and follows a merge without a reload (merged-copy, U-037)", async () => {
    // Before (2026-11-03, bench): a pull request merged on the git host stayed out of Files
    // until a session ended, the page never said when the copy was brought up to date, and
    // there was no folder of the person's own that Forerunner never uploads.
    const harness = createHarness();
    const today = personToday(14, 5);
    const copyDir = "/home/alice/.local/share/forerunner/worktrees/proj_atlas";
    harness.daemon.state.copies.proj_atlas = {
      updatedAt: today.toISOString(),
      localOnly: {
        folder: `${copyDir}/Local only`,
        line: "Stays on this computer. Agents can read and change it, and use what it says in work that goes to GitHub.",
      },
    };
    const atlasFiles = harness.daemon.state.files.proj_atlas ?? [];
    atlasFiles.push({
      path: "Local only/notes.txt",
      content: "my notes",
      updatedAt: today.toISOString(),
    });
    const opened: string[] = [];
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: { path: string }) => {
        if (cmd === "open_folder") opened.push(args.path);
        return null;
      },
    };
    const user = userEvent.setup();
    try {
      render(
        <AppProvider
          client={harness.client}
          store={harness.store}
          streamOptions={liveEvents(harness)}
        >
          <MemoryRouter initialEntries={["/projects/proj_atlas/files"]}>
            <AppRoutes />
          </MemoryRouter>
        </AppProvider>,
      );
      const tab = await screen.findByTestId("files-tab");
      expect(await within(tab).findByTestId("files-repository")).toHaveTextContent(
        "This computer's copy of org/atlas. As merged on GitHub, updated 14:05. Work waiting in a pull request is on the Overview.",
      );
      const local = within(tab).getByTestId("local-only");
      expect(within(local).getByTestId("local-only-line")).toHaveTextContent(
        "Local only · Stays on this computer. Agents can read and change it, and use what it says in work that goes to GitHub.",
      );
      expect(within(local).getByTestId("local-only-folder-path")).toHaveTextContent(
        `${copyDir}/Local only`,
      );
      // Open folder opens the Local only folder itself, and says so.
      const open = within(local).getByTestId("local-only-folder-open");
      expect(open).toHaveAttribute("title", "Opens the Local only folder.");
      await user.click(open);
      await waitFor(() => expect(opened).toEqual([`${copyDir}/Local only`]));
      // Its files are listed with the others.
      expect(
        within(tab)
          .getAllByTestId("file-row")
          .map((r) => r.dataset.path),
      ).toContain("Local only/notes.txt");

      // A merge brought the copy up to date (the daemon says the project changed): the list
      // and the time follow without a reload.
      atlasFiles.push({
        path: "site/footer.html",
        content: "<footer></footer>",
        updatedAt: today.toISOString(),
      });
      const later = new Date(today);
      later.setMinutes(7);
      (harness.daemon.state.copies.proj_atlas ?? { updatedAt: null }).updatedAt =
        later.toISOString();
      for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
      await waitFor(() =>
        expect(
          within(tab)
            .getAllByTestId("file-row")
            .map((r) => r.dataset.path),
        ).toContain("site/footer.html"),
      );
      expect(within(tab).getByTestId("files-repository")).toHaveTextContent(
        "As merged on GitHub, updated 14:07.",
      );
    } finally {
      delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });

  it("a repository that already has a folder named Local only gets none, with one sentence (merged-copy)", async () => {
    const harness = createHarness();
    harness.daemon.state.copies.proj_atlas = {
      updatedAt: null,
      localOnly: {
        folder: null,
        line: "No Local only folder here: this repository already has a folder of that name.",
      },
    };
    renderApp("/projects/proj_atlas/files", harness);
    const local = await screen.findByTestId("local-only");
    expect(within(local).getByTestId("local-only-line")).toHaveTextContent(
      "No Local only folder here: this repository already has a folder of that name.",
    );
    expect(within(local).queryByTestId("local-only-folder")).toBeNull();
    // Not brought up to date yet: the line says what the folder is, without a time or a claim
    // about merges.
    expect(screen.getByTestId("files-repository")).toHaveTextContent(
      "This computer's copy of org/atlas. Work waiting in a pull request is on the Overview.",
    );
  });

  it("the Overview's Your files names the folder and links to Files (a project's folder)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    // Atlas without its repository: a project whose work is in its folder on this computer.
    (harness.daemon.state.projects[0] as { repos: string[] }).repos = [];
    renderApp("/projects/proj_atlas/summary", harness);
    const files = await screen.findByTestId("your-files");
    // U-111 (W8j-lce-folder-id): the folder by a name the person knows, its path on hover
    // (before: the path, which ends in the project's id).
    expect(within(files).getByTestId("folder-path")).toHaveTextContent("Atlas's folder");
    expect(within(files).getByTestId("folder-path").getAttribute("title")).toContain("proj_atlas");
    expect(within(files).queryByTestId("repository")).toBeNull();
    await user.click(within(files).getByText("See every file"));
    expect(await screen.findByTestId("files-tab", {}, ANSWER)).toBeInTheDocument();
  });
});

describe("a project linked to a repository: its pull requests on the Overview (ADR 0106)", () => {
  // GitHub walk (2026-11-02): "5 reviewed pull requests wait for you to merge" on the session
  // page and the Overview led nowhere; the only links were the small "PR" on a Tasks row and
  // the drawer's; the repository was named nowhere on the project page.
  it("Your files names the repository with its link and lists each PR waiting for a merge with its link", async () => {
    const harness = createHarness();
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    expect(within(files).getByTestId("repository-link")).toHaveAttribute(
      "href",
      "https://github.com/org/atlas",
    );
    const rows = await within(files).findAllByTestId("pr-waiting");
    // merge-in-app: each row has Merge (before: Open only, merging was GitHub's); merged-actions:
    // and Open this version (before: the PR could be looked at on GitHub only).
    expect(rows.map((r) => r.textContent)).toEqual([
      '"Index the documentation pages" · pull request #11OpenMergeOpen this version',
    ]);
    expect(within(rows[0] as HTMLElement).getByTestId("pr-waiting-link")).toHaveAttribute(
      "href",
      "https://example.test/org/atlas/pull/11",
    );
    expect(within(files).getByTestId("prs-waiting")).toHaveTextContent(
      "Merge puts the work into main with a merge commit; one that builds on others merges them first.",
    );
    expect(within(files).getByTestId("prs-critic")).toHaveTextContent("Reviewed by the critic");
    // No folder of this computer is offered as the project's files.
    expect(within(files).queryByTestId("folder-path")).toBeNull();
  });

  it("says who checked each waiting PR: the critic's, yours, one done without a review, and Forerunner's docs on their own line without a review claim", async () => {
    // Review (2026-11-02): every PR was listed under "Reviewed by the critic.", Forerunner's
    // status PR and the plan's docs PR too, which no critic reviewed, and a task marked done
    // without a review would have read the same.
    const harness = createHarness();
    const pr = (n: number, title: string, kind: "task" | "docs", review: string | null) => ({
      kind,
      taskId: kind === "task" ? `task_${n}` : null,
      title,
      number: n,
      url: `https://example.test/org/atlas/pull/${n}`,
      branch: `fr/${n}`,
      review: review as "critic" | "you" | "none" | null,
    });
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        pr(1, "The project's docs from the plan", "docs", null),
        pr(2, "Create the page skeleton in index.html", "task", "critic"),
        pr(3, "Style the page in styles.css", "task", "critic"),
        pr(4, "Write the README", "task", "none"),
        pr(5, "Add the deploy script", "task", "you"),
        pr(6, "Project status (docs/status.md)", "docs", null),
      ],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const group = async (id: string) =>
      (await within(files).findByTestId(id)).querySelectorAll("[data-testid=pr-waiting]");
    const titles = (rows: NodeListOf<Element>) => [...rows].map((r) => r.textContent);
    expect(await within(files).findByTestId("prs-critic")).toHaveTextContent(
      "Reviewed by the critic",
    );
    expect(titles(await group("prs-critic"))).toEqual([
      '"Create the page skeleton in index.html" · pull request #2OpenMergeOpen this version',
      '"Style the page in styles.css" · pull request #3OpenMergeOpen this version',
    ]);
    expect(within(files).getByTestId("prs-you")).toHaveTextContent("Accepted by you at sign-off");
    expect(titles(await group("prs-you"))).toEqual([
      '"Add the deploy script" · pull request #5OpenMergeOpen this version',
    ]);
    expect(within(files).getByTestId("prs-not-reviewed")).toHaveTextContent(
      "Marked done without the critic's review",
    );
    expect(titles(await group("prs-not-reviewed"))).toEqual([
      '"Write the README" · pull request #4OpenMergeOpen this version',
    ]);
    const docs = within(files).getByTestId("prs-docs");
    expect(docs).toHaveTextContent("Forerunner's docs, merge them when you like");
    expect(docs).not.toHaveTextContent("Reviewed");
    expect(titles(await group("prs-docs"))).toEqual([
      `"The project's docs from the plan" · pull request #1OpenMergeOpen this version`,
      '"Project status (docs/status.md)" · pull request #6OpenMergeOpen this version',
    ]);
    // Each one opens on GitHub.
    expect(within(docs).getAllByTestId("pr-waiting-link")[1]).toHaveAttribute(
      "href",
      "https://example.test/org/atlas/pull/6",
    );
  });

  it("no PR waiting says so; a git host that does not answer says that in words, without the raw error; no token or a refused one offers Connect GitHub (C-56)", async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = { waiting: [], error: null };
    const first = renderApp("/projects/proj_atlas", harness);
    expect(await screen.findByTestId("prs-none")).toHaveTextContent(
      "No pull request waits for you.",
    );
    first.unmount();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [],
      error: "GitHub did not answer, so the pull requests are not listed. Try again later.",
      errorKind: "unreachable",
    };
    const second = renderApp("/projects/proj_atlas", harness);
    expect(await screen.findByTestId("prs-error")).toHaveTextContent(
      "GitHub did not answer, so the pull requests are not listed. Try again later.",
    );
    expect(screen.queryByTestId("prs-none")).toBeNull();
    expect(screen.queryByTestId("prs-connect")).toBeNull();
    second.unmount();
    // No token: GitHub was never asked, and the button that fixes it is there.
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [],
      error: "Add a GitHub token in Settings to see the pull requests.",
      errorKind: "no_token",
    };
    renderApp("/projects/proj_atlas", harness);
    expect(await screen.findByTestId("prs-error")).toHaveTextContent(
      "Add a GitHub token in Settings to see the pull requests.",
    );
    expect(screen.getByTestId("prs-connect")).toHaveTextContent("Connect GitHub");
    expect(screen.getByTestId("prs-connect")).toHaveAttribute("href", "/setup");
  });
});

describe("Merge in the app (merge-in-app, the owner's decision of 2026-11-02)", () => {
  const row = (n: number, title: string, merge: Record<string, unknown> = {}) => ({
    kind: "task" as const,
    taskId: `task_${n}`,
    title,
    number: n,
    url: `https://example.test/org/atlas/pull/${n}`,
    branch: `fr/${n}`,
    review: "critic" as const,
    merge: { state: "ready" as const, canMerge: true, sentence: null, first: [], ...merge },
  });

  it("says who merges with Change; Merge on the last of a chain is answered at once, shows Merging while the list is read again, then says what was merged; what was sent is the PR's number", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        row(2, "Add the page"),
        row(3, "Add the footer", { first: [2] }),
        row(4, "Add the test", { first: [2, 3] }),
      ],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    expect(await within(files).findByTestId("merge-mode")).toHaveTextContent(
      "Merging: you press Merge · Change",
    );
    expect(within(files).getByTestId("merge-mode-change")).toHaveAttribute(
      "href",
      "/settings#setting-merge_mode-proj_atlas",
    );
    const rows = await within(files).findAllByTestId("pr-waiting");
    const last = rows[2] as HTMLElement;
    expect(within(last).getByTestId("pr-merge-first")).toHaveTextContent("Merges #2 and #3 first.");
    expect(within(last).getByTestId("pr-merge")).toHaveAttribute(
      "title",
      "Merges #2 and #3 first, then this one.",
    );
    await user.click(within(last).getByTestId("pr-merge"));
    expect(await within(files).findByTestId("merge-answer", {}, ANSWER)).toHaveTextContent(
      "Merging #2, #3 and #4 in order.",
    );
    expect(postedCalls(harness, "/projects/proj_atlas/pull-requests/4/merge")).toHaveLength(1);
    // While the daemon merges, the rows say so and offer no second Merge.
    await waitFor(() => expect(within(files).getAllByTestId("pr-merging")).toHaveLength(3));
    expect(within(files).queryAllByTestId("pr-merge")).toEqual([]);
    // The list is read again until they are gone: merged.
    expect(await within(files).findByTestId("prs-none", {}, { timeout: 10_000 })).toHaveTextContent(
      "No pull request waits for you.",
    );
    expect(within(files).getByTestId("merge-answer")).toHaveTextContent("Merged #2, #3 and #4.");
  });

  // The walk of 2026-12-23, point 17: "Since then: merged #116." stood above "Merged #116 and
  // #117." until a reload; a merge moves neither the status line nor the progress.
  it("Last result names every pull request a Merge merged, without a reload", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const session = harness.daemon.state.sessions.find((s) => s.id === "sess_1");
    if (!session) throw new Error("no sess_1");
    session.handoff = {
      merges: [
        { task_id: "task_1", status: "left_to_you" },
        { task_id: "task_2", status: "left_to_you" },
      ],
    };
    const left = { approval: "none", state: "left_to_you", last_outcome: null, sentence: "" };
    harness.daemon.state.taskMeta.merges?.set("task_1", { ...left, pr_number: 1 } as never);
    harness.daemon.state.taskMeta.merges?.set("task_2", { ...left, pr_number: 2 } as never);
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [row(1, "Add the page"), row(2, "Add the footer", { first: [1] })],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const rows = await within(files).findAllByTestId("pr-waiting");
    expect(screen.queryByTestId("last-result-since")).toBeNull();
    await user.click(within(rows[1] as HTMLElement).getByTestId("pr-merge"));
    await waitFor(
      () =>
        expect(within(files).getByTestId("merge-answer")).toHaveTextContent("Merged #1 and #2."),
      { timeout: 10_000 },
    );
    await waitFor(() =>
      expect(screen.getByTestId("last-result-since")).toHaveTextContent(
        "Since then: merged #1 and #2.",
      ),
    );
  });

  // The trial with the real Claude and GitHub (23 Dec 2026): GitHub took more than 2.5 s to
  // answer a press, and until then the buttons only turned grey.
  it("says Merging… on the pressed row and those it merges first before GitHub has answered; a refusal gives Merge back", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const { app } = harness.daemon;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const client = createClient(testConfig(), async (input, init) => {
      if (init?.method === "POST" && new URL(String(input)).pathname.endsWith("/merge")) {
        await held;
        const refused = { state: "refused", order: [], sentence: "GitHub refused the merge." };
        return new Response(JSON.stringify(refused), {
          headers: { "content-type": "application/json" },
        });
      }
      return app.fetch(new Request(input, init));
    });
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        row(2, "Add the page"),
        row(3, "Add the footer", { first: [2] }),
        row(4, "Another page"),
      ],
      error: null,
    };
    renderApp("/projects/proj_atlas", { ...harness, client });
    const files = await screen.findByTestId("your-files");
    const rows = await within(files).findAllByTestId("pr-waiting");
    await user.click(within(rows[1] as HTMLElement).getByTestId("pr-merge"));
    expect(within(rows[0] as HTMLElement).getByTestId("pr-merging")).toHaveTextContent("Merging…");
    expect(within(rows[1] as HTMLElement).getByTestId("pr-merging")).toHaveTextContent("Merging…");
    expect(within(rows[1] as HTMLElement).queryByTestId("pr-merge-first")).toBeNull();
    expect(within(rows[2] as HTMLElement).queryByTestId("pr-merging")).toBeNull();
    expect(within(rows[2] as HTMLElement).getByTestId("pr-merge")).toBeDisabled();
    await act(async () => release());
    expect(await within(files).findByText("GitHub refused the merge.")).toBeVisible();
    expect(within(files).queryAllByTestId("pr-merging")).toEqual([]);
    expect(within(files).getAllByTestId("pr-merge")).toHaveLength(3);
  });

  it("a merge the step leaves to the person ends with its sentence on the row, and Merge is offered again", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.pullRequestMergeOutcome = {
      state: "left_to_you",
      sentence:
        "#11 waits for you: main changed since the review, and this repository has no automatic checks to test the two together. Press Merge if it should go in.",
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    await user.click(await within(files).findByTestId("pr-merge", {}, ANSWER));
    expect(
      await within(files).findByTestId("pr-merge-sentence", {}, { timeout: 10_000 }),
    ).toHaveTextContent("main changed since the review");
    expect(within(files).getByTestId("pr-merge")).toBeEnabled();
    // The line above says the outcome, not the click's "Merging #11." (review, 2026-11-08).
    expect(within(files).getByTestId("merge-answer")).toHaveTextContent(
      "#11 is not merged yet: the row below says why.",
    );
  });

  it("a chain whose Merge stops without merging anything says so above the rows, never 'Merging' (review W5: a failed check on the first)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [row(12, "Add the page"), row(13, "Add the footer", { first: [12] })],
      error: null,
    };
    harness.daemon.state.pullRequestMergeOutcome = {
      state: "blocked",
      sentence: "A check failed on #12 (ci/test): fix it, or merge it on GitHub.",
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const rows = await within(files).findAllByTestId("pr-waiting");
    await user.click(within(rows[1] as HTMLElement).getByTestId("pr-merge"));
    expect(await within(files).findByTestId("merge-answer", {}, ANSWER)).toHaveTextContent(
      "Merging #12 and #13 in order.",
    );
    await waitFor(() => expect(within(files).getAllByTestId("pr-merge-sentence")).toHaveLength(2), {
      timeout: 10_000,
    });
    expect(within(files).queryAllByTestId("pr-merging")).toEqual([]);
    const answer = within(files).getByTestId("merge-answer");
    expect(answer).toHaveTextContent("#12 and #13 are not merged yet: each row below says why.");
    expect(answer).not.toHaveTextContent("Merging");
  });

  it("a Merge whose first pull request waits for its checks: the one after it says it waits its turn (not 'Merging…'), and the Overview stops reading the list (review W2, W4)", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [row(5, "Add the page"), row(6, "Add the footer", { first: [5] })],
      error: null,
    };
    harness.daemon.state.pullRequestMergeOutcome = { state: "waiting_checks" };
    renderApp("/projects/proj_atlas", harness, liveEvents(harness));
    const files = await screen.findByTestId("your-files");
    const rows = await within(files).findAllByTestId("pr-waiting");
    await user.click(within(rows[1] as HTMLElement).getByTestId("pr-merge"));
    await waitFor(() => expect(within(files).getAllByTestId("pr-merge-sentence")).toHaveLength(2), {
      timeout: 10_000,
    });
    const after = within(files).getAllByTestId("pr-waiting");
    expect(within(after[0] as HTMLElement).getByTestId("pr-merge-sentence")).toHaveTextContent(
      "#5 merges once GitHub's checks pass.",
    );
    expect(within(after[1] as HTMLElement).getByTestId("pr-merge-sentence")).toHaveTextContent(
      "#6 merges after #5, once #5's checks pass.",
    );
    expect(within(files).queryAllByTestId("pr-merging")).toEqual([]);
    expect(within(files).getByTestId("merge-answer")).toHaveTextContent(
      "#5 and #6 are not merged yet: each row below says why.",
    );
    // Nothing is in flight: the list is not read again until the project changes (before, every
    // 1.5 s for as long as #5's checks ran: 19 reads in 30 s on the bench).
    const reads = harness.daemon.state.pullRequestReads.proj_atlas ?? 0;
    await new Promise((r) => setTimeout(r, 4_000));
    expect(harness.daemon.state.pullRequestReads.proj_atlas ?? 0).toBe(reads);
    // #5's checks pass and the watcher's retry merges both: the daemon says the project changed,
    // and the Overview reads the list again (bench: without this, the rows stayed until a reload).
    const prs = harness.daemon.state.pullRequests.proj_atlas;
    if (prs) prs.waiting = prs.waiting.filter((r) => r.number !== 5 && r.number !== 6);
    for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    expect(await within(files).findByTestId("prs-none", {}, { timeout: 10_000 })).toHaveTextContent(
      "No pull request waits for you.",
    );
    expect(within(files).getByTestId("merge-answer")).toHaveTextContent("Merged #5 and #6.");
  }, 30_000);

  it("a list that cannot be read after a Merge does not claim the merge: the line goes, the error says why", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    await user.click(await within(files).findByTestId("pr-merge", {}, ANSWER));
    expect(await within(files).findByTestId("merge-answer", {}, ANSWER)).toHaveTextContent(
      "Merging #11.",
    );
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [],
      error: "GitHub did not answer, so the pull requests are not listed. Try again later.",
    };
    expect(
      await within(files).findByTestId("prs-error", {}, { timeout: 10_000 }),
    ).toHaveTextContent("GitHub did not answer");
    expect(within(files).queryByTestId("merge-answer")).toBeNull();
  });

  it("a row whose rules Forerunner cannot meet says why instead of a Merge; the automatic mode's line says so", async () => {
    const harness = createHarness();
    harness.daemon.state.settingValues["merge_mode:proj_atlas"] = "after_review";
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        row(7, "Add the page", {
          state: "blocked",
          canMerge: false,
          sentence:
            "This repository needs an approving review before merging, and GitHub does not let you approve your own pull request: merge it on GitHub once someone else approved it.",
        }),
        row(8, "Add the footer", {
          state: "waiting_checks",
          canMerge: false,
          sentence: "#8 merges once GitHub's checks pass.",
        }),
      ],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    expect(await within(files).findByTestId("merge-mode")).toHaveTextContent(
      "Merging: automatically after review · Change",
    );
    const rows = await within(files).findAllByTestId("pr-waiting");
    expect(within(files).queryAllByTestId("pr-merge")).toEqual([]);
    expect(within(rows[0] as HTMLElement).getByTestId("pr-merge-sentence")).toHaveTextContent(
      "needs an approving review before merging",
    );
    expect(within(rows[1] as HTMLElement).getByTestId("pr-merge-sentence")).toHaveTextContent(
      "#8 merges once GitHub's checks pass.",
    );
  });
});

describe("Open this version on a waiting pull request (merged-actions, the owner's decision of 2026-11-02)", () => {
  it("each waiting row offers Open this version with its line; a click sends the PR's number and the row shows the folder with its sentence and Open folder, which opens that folder; a second PR replaces it", async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        {
          kind: "task",
          taskId: "task_1",
          title: "Index the documentation pages",
          number: 11,
          url: "https://example.test/org/atlas/pull/11",
          branch: "fr/task_1",
          review: "critic",
          merge: { state: "ready", canMerge: true, sentence: null, first: [] },
        },
        {
          kind: "docs",
          taskId: null,
          title: "The project's standard docs",
          number: 12,
          url: "https://example.test/org/atlas/pull/12",
          branch: "fr/docs-scaffold",
          review: null,
          merge: { state: "ready", canMerge: true, sentence: null, first: [] },
        },
      ],
      error: null,
    };
    const opened: string[] = [];
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: { path: string }) => {
        if (cmd === "open_folder") opened.push(args.path);
        return null;
      },
    };
    const user = userEvent.setup();
    try {
      renderApp("/projects/proj_atlas", harness);
      const files = await screen.findByTestId("your-files");
      const rows = await within(files).findAllByTestId("pr-waiting");
      const first = rows[0] as HTMLElement;
      // Before: the row offered Open (on GitHub) and Merge only.
      const button = within(first).getByTestId("pr-preview");
      expect(button).toHaveTextContent("Open this version");
      expect(button).toHaveAttribute(
        "title",
        "Puts its files in a folder on this computer, to try before you merge it.",
      );
      expect(within(rows[1] as HTMLElement).getByTestId("pr-preview")).toBeInTheDocument();
      expect(within(files).queryByTestId("pr-preview-block")).toBeNull();
      await user.click(button);
      const block = await within(first).findByTestId("pr-preview-block", {}, ANSWER);
      expect(within(block).getByTestId("pr-preview-sentence")).toHaveTextContent(
        "#11 as it would be merged. Changes here are not kept.",
      );
      const folder = "/home/you/.forerunner/worktrees/docs/previews/proj_atlas/pr-11";
      expect(within(block).getByTestId("pr-preview-folder-path")).toHaveTextContent(folder);
      expect(postedCalls(harness, "/projects/proj_atlas/pull-requests/11/preview")).toHaveLength(1);
      // Open folder opens that folder, and says so on the button.
      const open = within(block).getByTestId("pr-preview-folder-open");
      expect(open).toHaveAttribute("title", "Opens #11's version on this computer.");
      await user.click(open);
      expect(opened).toEqual([folder]);
      // The docs pull request's version replaces it: one preview per project.
      await user.click(within(rows[1] as HTMLElement).getByTestId("pr-preview"));
      expect(
        await within(rows[1] as HTMLElement).findByTestId("pr-preview-sentence", {}, ANSWER),
      ).toHaveTextContent("#12 as it would be merged. Changes here are not kept.");
      await waitFor(() => expect(within(first).queryByTestId("pr-preview-block")).toBeNull());
    } finally {
      delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });

  it("a pull request that no longer waits: the row says why, and no folder is shown", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const row = (await within(files).findAllByTestId("pr-waiting"))[0] as HTMLElement;
    // Merged on GitHub meanwhile: the daemon's read at the press no longer lists it as waiting.
    // W8i-win-flake3: the fake's list changes when the press arrives, not before the click (the
    // Overview's second read could answer first and take the row, and the click, away).
    harness.daemon.state.pullRequestGoneAtPreview["proj_atlas#11"] = true;
    await user.click(within(row).getByTestId("pr-preview"));
    // W8h-win-flake2: the press reached the fake daemon (its answer is what the row shows).
    await waitFor(
      () =>
        expect(postedCalls(harness, "/projects/proj_atlas/pull-requests/11/preview")).toHaveLength(
          1,
        ),
      ANSWER,
    );
    expect(await within(row).findByTestId("pr-preview-error", {}, ANSWER)).toHaveTextContent(
      "#11 does not wait to be merged: it may be merged or closed already.",
    );
    expect(within(row).queryByTestId("pr-preview-block")).toBeNull();
    // The press found it gone, so the daemon no longer lists it.
    const waiting = harness.daemon.state.pullRequests.proj_atlas?.waiting ?? [];
    expect(waiting.map((r) => r.number)).not.toContain(11);
  });

  it("W8i-win-flake3: a read of the list that answers between the rows showing and the press keeps the row, and the press reaches the daemon", async () => {
    const user = userEvent.setup();
    const list = "/projects/proj_atlas/pull-requests";
    const harness = holdSecondRead(list);
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const row = (await within(files).findAllByTestId("pr-waiting"))[0] as HTMLElement;
    // The order windows-latest ran in (run 47123901357): the rows show from the first read,
    // the second read answers after the test set what the press finds, then the click.
    // w8j-start-truth (W8i-f3-doubleread): the Overview opens with one read now, so the second
    // comes from the 'On GitHub' block reading something new (before: from the opening).
    act(() => {
      window.dispatchEvent(
        new CustomEvent(ON_GITHUB_CHANGED, { detail: { projectId: "proj_atlas" } }),
      );
    });
    await waitFor(() => expect(harness.held()).toBe(true));
    harness.daemon.state.pullRequestGoneAtPreview["proj_atlas#11"] = true;
    await harness.answer();
    expect(harness.daemon.state.pullRequestReads.proj_atlas).toBe(2);
    await user.click(within(row).getByTestId("pr-preview"));
    await waitFor(() => expect(postedCalls(harness, `${list}/11/preview`)).toHaveLength(1), ANSWER);
    expect(await within(row).findByTestId("pr-preview-error", {}, ANSWER)).toHaveTextContent(
      "#11 does not wait to be merged: it may be merged or closed already.",
    );
    expect(within(row).queryByTestId("pr-preview-block")).toBeNull();
    expect(row.isConnected).toBe(true);
  });
});

describe("the project header (design §2, §3.4)", () => {
  it("while a session works: the sentence says on what, and Open running session replaces Start session", async () => {
    const harness = createHarness();
    harness.daemon.state.sessions.push({
      ...(harness.daemon.state.sessions[0] as (typeof harness.daemon.state.sessions)[0]),
      id: "sess_live",
      agentName: "Alice",
      status: "running",
      endedAt: null,
      startedAt: new Date().toISOString(),
      currentTask: { id: "task_3", title: "Decide the versioning scheme", specialist: "coder" },
    });
    // Nothing waits on the person, so the work comes first.
    for (const r of harness.daemon.state.requests) r.status = "answered";
    renderApp("/projects/proj_atlas/tasks", harness);
    const header = await screen.findByTestId("project-header");
    // l4-starts-sessions (L4-money-208): the bar's words with the count (it read 'Working on').
    expect(await within(header).findByTestId("project-status")).toHaveTextContent(
      'The coder works on "Decide the versioning scheme" (1 of 3 done)',
    );
    expect(within(header).queryByTestId("start-session")).toBeNull();
    expect(within(header).getByTestId("open-running-session")).toHaveAttribute(
      "href",
      "/sessions/sess_live",
    );
    // Overview's Working now says the same and opens it.
    await userEvent.setup().click(screen.getByTestId("tab-summary"));
    // d1109-run-visible (V-3): in the run indicator's words, with its Stop.
    expect(await screen.findByTestId("overview-working")).toHaveTextContent(
      'Atlas · the coder works on "Decide the versioning scheme"',
    );
  });

  it("follows the live card: when the session ends, Start session comes back without a reload", async () => {
    const harness = createHarness();
    const live = {
      ...(harness.daemon.state.sessions[0] as (typeof harness.daemon.state.sessions)[0]),
      id: "sess_live",
      status: "running",
      endedAt: null,
      currentTask: null,
    };
    harness.daemon.state.sessions.push(live);
    renderApp("/projects/proj_atlas/summary", harness, { pollIntervalMs: 40 });
    await screen.findByTestId("open-running-session");
    live.status = "completed";
    await waitFor(() => expect(screen.getByTestId("start-session")).toBeInTheDocument());
    expect(screen.queryByTestId("open-running-session")).toBeNull();
  });

  it("a tab keeps the address's filters: Tasks → Overview → Tasks keeps ?status=ready", async () => {
    const user = userEvent.setup();
    renderApp("/projects/proj_atlas/tasks?status=ready");
    await screen.findByTestId("tab-panel-tasks");
    await user.click(screen.getByTestId("tab-summary"));
    await screen.findByTestId("tab-panel-summary", {}, ANSWER);
    expect(screen.getByTestId("tab-tasks").getAttribute("href")).toBe(
      "/projects/proj_atlas/tasks?status=ready",
    );
  });
});

describe("the Overview's Last result is true now (C-54, design §5 rule 4)", () => {
  it("a task the session left for the person that moved on since gets a 'Since then' line", async () => {
    // Before: after Mark done anyway the Overview still read the session's '"Write the README
    // ..." needs your decision (Inbox).' with no such card in the Inbox.
    const harness = createHarness();
    const session = harness.daemon.state.sessions.find((s) => s.id === "sess_1");
    if (session) session.handoff = { blocked: ["task_1", "task_3"] };
    renderApp("/projects/proj_atlas", harness);
    const since = await screen.findByTestId("last-result-since");
    expect(
      within(since)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toContain('Since then: "Index the documentation pages" is done.');
    expect(screen.getByTestId("last-result")).toHaveTextContent(
      "Indexed the docs and opened a PR for the search box.",
    );
  });

  // w8j-carried-rest, wave 8 (W8i-rv8-lastresultmerged, never cut): the session left two
  // reviewed pull requests; since then one was closed and the other merged (the first one's
  // change reached main through it), or both were closed. The Last result keeps the session's
  // words and says under them what is true now (the daemon's `mergedSinceWords`); before, the
  // fake daemon gave no such line, so no UI case read it.
  it.each([
    {
      shape: "#12 closed, #13 merged",
      a: {
        state: "left_to_you",
        last_outcome: "closed",
        sentence: "#12 was closed without merging.",
      },
      b: { state: "merged", last_outcome: null, sentence: "#13 was merged." },
      line: "Since then: merged #13. #12 was closed without merging.",
    },
    {
      shape: "#12's change reached main through #13",
      a: {
        state: "merged",
        last_outcome: "merged_through",
        sentence: "#12 was closed, but its change reached main through #13.",
      },
      b: { state: "merged", last_outcome: null, sentence: "#13 was merged." },
      line: "Since then: merged #13. #12's change reached main through #13.",
    },
    {
      shape: "both closed",
      a: {
        state: "left_to_you",
        last_outcome: "closed",
        sentence: "#12 was closed without merging.",
      },
      b: {
        state: "left_to_you",
        last_outcome: "closed",
        sentence: "#13 was closed without merging.",
      },
      line: "Since then: #12 and #13 were closed without merging.",
    },
  ] as const)("the pull requests the session left: $shape", async ({ a, b, line }) => {
    const harness = createHarness();
    const session = harness.daemon.state.sessions.find((s) => s.id === "sess_1");
    if (!session) throw new Error("no sess_1");
    session.handoff = {
      merges: [
        { task_id: "task_1", status: "left_to_you" },
        { task_id: "task_2", status: "left_to_you" },
      ],
    };
    const merges = harness.daemon.state.taskMeta.merges;
    merges?.set("task_1", { approval: "none", pr_number: 12, ...a });
    merges?.set("task_2", { approval: "none", pr_number: 13, ...b });
    renderApp("/projects/proj_atlas", harness);
    const since = await screen.findByTestId("last-result-since");
    expect(
      within(since)
        .getAllByRole("listitem")
        .map((l) => l.textContent),
    ).toContain(line);
  });
});

/**
 * R-overviewcalls (leftovers7-merge): while a pull request waits for its checks (up to a day),
 * the Overview read the list again on every new copy of its project's card, and the project
 * list is read again for any project's change (a card in the Inbox, a session): every Overview
 * of a repository project asked GitHub four times for each such event.
 */
describe("the Overview reads its pull requests again only when its own project changes (R-overviewcalls)", () => {
  const waitingRow = (n: number, title: string) => ({
    kind: "task" as const,
    taskId: `task_${n}`,
    title,
    number: n,
    url: `https://example.test/org/atlas/pull/${n}`,
    branch: `fr/${n}`,
    review: "critic" as const,
    merge: {
      state: "waiting_checks" as const,
      canMerge: false,
      sentence: `#${n} merges once GitHub's checks pass.`,
      first: [],
    },
  });

  it("a row that waits for its checks: ten refreshes of the project list for other changes add no read; this project's change reads it again", async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [waitingRow(5, "Add the page")],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness, liveEvents(harness));
    const files = await screen.findByTestId("your-files");
    expect(await within(files).findByTestId("pr-merge-sentence")).toHaveTextContent(
      "#5 merges once GitHub's checks pass.",
    );
    await new Promise((r) => setTimeout(r, 500));
    const reads = harness.daemon.state.pullRequestReads.proj_atlas ?? 0;
    const listed = harness.daemon.state.projectListReads;
    // A card came and went ten times elsewhere: the project list is read again each time.
    for (let i = 0; i < 10; i++) {
      for (const l of harness.daemon.state.listeners)
        l("inbox.changed", { needsYouCount: i + 1, blockingCount: 0 });
      await new Promise((r) => setTimeout(r, 60));
    }
    await waitFor(() => expect(harness.daemon.state.projectListReads).toBeGreaterThan(listed + 3), {
      timeout: 10_000,
    });
    await new Promise((r) => setTimeout(r, 500));
    expect(harness.daemon.state.pullRequestReads.proj_atlas ?? 0).toBe(reads);
    // This project changed (a merge the watcher's retry made): the list is read again.
    for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    await waitFor(
      () => expect(harness.daemon.state.pullRequestReads.proj_atlas ?? 0).toBeGreaterThan(reads),
      { timeout: 10_000 },
    );
  }, 30_000);
});

describe("the Overview's 'Research reads:' line follows the project (R-researchreads)", () => {
  it("after a change from the Overview, a later change made in chat shows on the line while the page is open", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    render(
      <AppProvider
        client={harness.client}
        store={harness.store}
        streamOptions={liveEvents(harness)}
      >
        <MemoryRouter initialEntries={["/projects/proj_atlas/summary"]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );
    const line = await screen.findByTestId("research-reads");
    await user.click(within(line).getByTestId("research-reads-change"));
    const dialog = await screen.findByTestId("setting-dialog", {}, ANSWER);
    await user.type(within(dialog).getByTestId("web-access-never"), "facebook.com");
    await user.click(within(dialog).getByTestId("setting-apply"));
    await within(dialog).findByTestId("command-done", {}, ANSWER);
    await user.click(within(dialog).getByTestId("command-close"));
    await waitFor(() =>
      expect(screen.getByTestId("research-reads-line")).toHaveTextContent(
        "Research reads: any public website, never facebook.com",
      ),
    );
    // Then the person narrows it in chat (Talk): the daemon stores the rule and says the project
    // changed. The line follows the daemon, not the value the Overview set.
    harness.daemon.state.settingValues["web_access:proj_atlas"] = {
      mode: "only",
      only: ["developer.mozilla.org"],
      never: [],
    };
    for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    await waitFor(
      () =>
        expect(screen.getByTestId("research-reads-line")).toHaveTextContent(
          "Research reads: only developer.mozilla.org",
        ),
      { timeout: 10_000 },
    );
  }, 30_000);
});

/**
 * leftovers7-tailrun, wave 13 (TR-9): the Overview kept its own line while the card still said
 * the line it had replaced; a later change elsewhere that restored exactly that earlier line
 * (Chat undoing the Overview's change) left the stale line showing.
 */
describe("leftovers7-tailrun, wave 13: the 'Research reads:' line shows a restored rule (TR-9)", () => {
  it("Overview change, then Chat restores the earlier rule: the line shows the restored rule", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    render(
      <AppProvider
        client={harness.client}
        store={harness.store}
        streamOptions={liveEvents(harness)}
      >
        <MemoryRouter initialEntries={["/projects/proj_atlas/summary"]}>
          <AppRoutes />
        </MemoryRouter>
      </AppProvider>,
    );
    const line = await screen.findByTestId("research-reads");
    expect(within(line).getByTestId("research-reads-line")).toHaveTextContent(
      /^Research reads: any public website$/,
    );
    await user.click(within(line).getByTestId("research-reads-change"));
    const dialog = await screen.findByTestId("setting-dialog", {}, ANSWER);
    await user.type(within(dialog).getByTestId("web-access-never"), "facebook.com");
    await user.click(within(dialog).getByTestId("setting-apply"));
    await within(dialog).findByTestId("command-done", {}, ANSWER);
    await user.click(within(dialog).getByTestId("command-close"));
    await waitFor(() =>
      expect(screen.getByTestId("research-reads-line")).toHaveTextContent(
        /^Research reads: any public website, never facebook\.com$/,
      ),
    );
    // Chat undoes it: the rule is the earlier one again, and the project changed.
    delete harness.daemon.state.settingValues["web_access:proj_atlas"];
    for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    // Before: the Overview's own line stayed, since the card said what it had replaced.
    await waitFor(
      () =>
        expect(screen.getByTestId("research-reads-line")).toHaveTextContent(
          /^Research reads: any public website$/,
        ),
      { timeout: 10_000 },
    );
  }, 30_000);
});

describe("w15-merge, wave 15", () => {
  it("a merge that waits for what is left in its task's folder says so on its row with the folder and Open folder, and offers no bare Merge (W15-05)", async () => {
    const harness = createHarness();
    const sentence =
      "#8 waits for changes left in its task's folder: take them out or redo the task.";
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        {
          kind: "task",
          taskId: "task_8",
          title: "Write the footer",
          number: 8,
          url: "https://example.test/org/atlas/pull/8",
          branch: "fr/8",
          review: "critic",
          merge: { state: "waiting_checks", canMerge: false, sentence, first: [] },
          folder: "/home/pat/.forerunner/worktrees/task_8",
        },
      ],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const row = await within(files).findByTestId("pr-waiting");
    expect(within(row).getByTestId("pr-merge-sentence")).toHaveTextContent(sentence);
    expect(within(row).getByTestId("pr-wait-folder-path")).toHaveTextContent(
      "/home/pat/.forerunner/worktrees/task_8",
    );
    expect(within(row).queryByTestId("pr-merge")).toBeNull();
    expect(within(row).queryByTestId("pr-merging")).toBeNull();
  });

  it("the task folder's Open folder says it opens the task's folder, not the project's (W15-05 fix-up)", async () => {
    const harness = createHarness();
    const folder = "/home/pat/.forerunner/worktrees/task_8";
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        {
          kind: "task",
          taskId: "task_8",
          title: "Write the footer",
          number: 8,
          url: "https://example.test/org/atlas/pull/8",
          branch: "fr/8",
          review: "critic",
          merge: {
            state: "waiting_checks",
            canMerge: false,
            sentence:
              "#8 waits for changes left in its task's folder: take them out or redo the task.",
            first: [],
          },
          folder,
        },
      ],
      error: null,
    };
    const opened: string[] = [];
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args: { path: string }) => {
        if (cmd === "open_folder") opened.push(args.path);
        return null;
      },
    };
    const user = userEvent.setup();
    try {
      renderApp("/projects/proj_atlas", harness);
      const files = await screen.findByTestId("your-files");
      const row = await within(files).findByTestId("pr-waiting");
      // Before: "Opens the project's folder." (FolderPath's default) on the task's folder.
      const open = within(row).getByTestId("pr-wait-folder-path-open");
      expect(open).toHaveAttribute("title", "Opens this task's folder on this computer.");
      await user.click(open);
      expect(opened).toEqual([folder]);
    } finally {
      delete (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });
});

describe("l3-merge, run L3", () => {
  const row = (
    n: number,
    title: string,
    kind: "task" | "cancelled" = "task",
    merge: Record<string, unknown> = {},
  ) => ({
    kind,
    taskId: `task_${n}`,
    title,
    number: n,
    url: `https://example.test/org/atlas/pull/${n}`,
    branch: `fr/${n}`,
    review: kind === "task" ? ("critic" as const) : null,
    merge: { state: "ready" as const, canMerge: true, sentence: null, first: [], ...merge },
  });

  it("L3-github-3: Merge on a pull request whose branch got a commit on GitHub shows the refusal at once, never 'Merging #40.'; the row then offers no Merge and says why", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const sentence =
      "#40 changed after the review: look at the new commits, then merge it yourself on GitHub, or redo the task from its row in Tasks.";
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [row(40, "Link trips page")],
      error: null,
    };
    harness.daemon.state.pullRequestPressFinds["proj_atlas#40"] = { row: "blocked", sentence };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    await user.click(await within(files).findByTestId("pr-merge", {}, ANSWER));
    expect(await within(files).findByRole("alert", {}, ANSWER)).toHaveTextContent(sentence);
    expect(within(files).queryByTestId("merge-answer")).toBeNull();
    expect(within(files).queryByText(/Merging #40/)).toBeNull();
    expect(postedCalls(harness, "/projects/proj_atlas/pull-requests/40/merge")).toHaveLength(1);
    const shown = await within(files).findByTestId("pr-waiting", {}, ANSWER);
    await waitFor(() =>
      expect(within(shown).getByTestId("pr-merge-sentence")).toHaveTextContent(sentence),
    );
    expect(within(shown).queryByTestId("pr-merge")).toBeNull();
  });

  it("L3-github-1: Merge on a pull request that still holds a closed one's work shows at once that it was rebuilt without it, merges nothing, and offers Merge again for after the person's look", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const sentence =
      "#48 was rebuilt without #46, which was closed. It was reviewed with #46's changes, so it waits for you: look at it, then merge it or redo the task.";
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [row(48, "Write kite/club-day.txt", "task", { first: [46] })],
      error: null,
    };
    harness.daemon.state.pullRequestPressFinds["proj_atlas#48"] = { row: "left_to_you", sentence };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    await user.click(await within(files).findByTestId("pr-merge", {}, ANSWER));
    expect(await within(files).findByRole("alert", {}, ANSWER)).toHaveTextContent(sentence);
    expect(within(files).queryByText(/Merging #48/)).toBeNull();
    const shown = await within(files).findByTestId("pr-waiting", {}, ANSWER);
    await waitFor(() =>
      expect(within(shown).getByTestId("pr-merge-sentence")).toHaveTextContent(sentence),
    );
    expect(within(shown).getByTestId("pr-merge")).toBeEnabled();
    expect(within(shown).queryByTestId("pr-merge-first")).toBeNull();
  });

  it("L3-github-10: a cancelled task's pull request still open on GitHub is named under its own heading with Open and no Merge; nothing else waits, so 'No pull request waits for you.' stays true", async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        row(43, "Write the About page in about.html", "cancelled", {
          state: "blocked",
          canMerge: false,
          sentence:
            "Its task was cancelled; #43 stays open on GitHub: close it there, or reopen the task.",
        }),
      ],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const block = await within(files).findByTestId("prs-cancelled");
    expect(block).toHaveTextContent("Cancelled, still open on GitHub");
    // l4-github-carried (L4-github-124 (b), L4-github-130): one pull request reads in the
    // singular, and the row's Close closes it (before: "Their tasks were cancelled and
    // Forerunner leaves them as they are: close them on GitHub, ...").
    expect(block).toHaveTextContent(
      "Its task was cancelled: close its pull request, or reopen the task in Tasks.",
    );
    const item = within(block).getByTestId("pr-cancelled");
    expect(item).toHaveTextContent('"Write the About page in about.html" · pull request #43');
    expect(within(item).getByTestId("pr-cancelled-link")).toHaveAttribute(
      "href",
      "https://example.test/org/atlas/pull/43",
    );
    expect(within(files).queryByTestId("pr-merge")).toBeNull();
    expect(within(files).queryByTestId("pr-waiting")).toBeNull();
    expect(within(files).getByTestId("prs-none")).toHaveTextContent(
      "No pull request waits for you.",
    );
  });

  it("L3-github-10: beside pull requests that wait for a Merge, the cancelled one is listed apart and only the others offer Merge", async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        row(40, "Link trips page"),
        row(43, "Write the About page in about.html", "cancelled", {
          state: "blocked",
          canMerge: false,
          sentence:
            "Its task was cancelled; #43 stays open on GitHub: close it there, or reopen the task.",
        }),
      ],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const waiting = await within(files).findByTestId("prs-waiting");
    expect(
      within(waiting)
        .getAllByTestId("pr-waiting")
        .map((r) => r.dataset.number),
    ).toEqual(["40"]);
    expect(within(waiting).getAllByTestId("pr-merge")).toHaveLength(1);
    expect(within(files).getByTestId("prs-cancelled")).toHaveTextContent("pull request #43");
  });
});

describe("l4-github-merge, run L4 (fixup)", () => {
  it("L4-github-124 (a): Merge on a pull request that builds on one closed on GitHub: the press is refused at once, and the Tasks row of the task it built on reads its pull request closed right after, with no poll", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    const sentence =
      "#48 was rebuilt without #11, which was closed. It was reviewed with #11's changes, so it waits for you: look at it, then merge it or redo the task.";
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        {
          kind: "task",
          taskId: "task_48",
          title: "Write kite/club-day.txt",
          number: 48,
          url: "https://example.test/org/atlas/pull/48",
          branch: "fr/48",
          review: "critic",
          merge: { state: "ready", canMerge: true, sentence: null, first: [11] },
        },
      ],
      error: null,
    };
    // "Index the documentation pages" (#11) was closed on GitHub; no poll read it yet.
    harness.daemon.state.pullRequestPressFinds["proj_atlas#48"] = {
      row: "left_to_you",
      sentence,
      closedDependency: { taskId: "task_1", number: 11 },
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    await user.click(await within(files).findByTestId("pr-merge", {}, ANSWER));
    expect(await within(files).findByRole("alert", {}, ANSWER)).toHaveTextContent(sentence);
    expect(postedCalls(harness, "/projects/proj_atlas/pull-requests/48/merge")).toHaveLength(1);
    // The Tasks tab, opened after the press: the closed one's row says so.
    await user.click(screen.getByTestId("tab-tasks"));
    await waitFor(() => {
      const row = screen
        .getAllByTestId("task-row")
        .find((r) => r.getAttribute("data-task-id") === "task_1") as HTMLElement;
      expect(within(row).getByTestId("task-status")).toHaveTextContent(
        "Accepted · pull request closed",
      );
    });
  });
});

describe("l4-github-carried, run L4", () => {
  const cancelledRow = (n: number, title: string) => ({
    kind: "cancelled" as const,
    taskId: `task_c${n}`,
    title,
    number: n,
    url: `https://example.test/org/atlas/pull/${n}`,
    branch: `fr/${n}`,
    review: null,
    merge: {
      state: "blocked" as const,
      canMerge: false,
      sentence: `Its task was cancelled; #${n} stays open on GitHub: close it there, or reopen the task.`,
      first: [],
    },
  });

  it("L4-github-130 (the owner's decision of 2026-11-18): Close beside Open on the 'Cancelled, still open on GitHub' row says what it does; one press closes that pull request (one close sent), the row goes and the answer says it can be reopened on GitHub", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [cancelledRow(43, "Write the About page in about.html")],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const block = await within(files).findByTestId("prs-cancelled");
    // L4-github-124 (b): one pull request, one sentence in the singular.
    expect(within(block).getByTestId("prs-cancelled-explain")).toHaveTextContent(
      "Its task was cancelled: close its pull request, or reopen the task in Tasks.",
    );
    const item = within(block).getByTestId("pr-cancelled");
    const close = within(item).getByTestId("pr-cancelled-close");
    expect(close).toHaveTextContent("Close");
    expect(close).toHaveAttribute(
      "title",
      "Closes this pull request on GitHub; you can reopen it there.",
    );
    // Beside Open, which still links the pull request on GitHub.
    expect(within(item).getByTestId("pr-cancelled-link")).toHaveAttribute(
      "href",
      "https://example.test/org/atlas/pull/43",
    );
    await user.click(close);
    expect(await within(files).findByTestId("pr-close-answer", {}, ANSWER)).toHaveTextContent(
      "Closed #43 on GitHub; you can reopen it there.",
    );
    await waitFor(() => expect(within(files).queryByTestId("prs-cancelled")).toBeNull());
    expect(postedCalls(harness, "/projects/proj_atlas/pull-requests/43/close")).toHaveLength(1);
    expect(harness.daemon.state.pullRequestCloses).toEqual([
      { projectId: "proj_atlas", number: 43 },
    ]);
    expect(postedCalls(harness, "/projects/proj_atlas/pull-requests/43/merge")).toHaveLength(0);
  });

  it("L4-github-130: a Close GitHub does not answer says so in one sentence on the row, and the row stays with its Close", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [cancelledRow(43, "Write the About page in about.html")],
      error: null,
    };
    harness.daemon.state.pullRequestCloseFails["proj_atlas#43"] = "unreachable";
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const item = await within(files).findByTestId("pr-cancelled");
    await user.click(within(item).getByTestId("pr-cancelled-close"));
    expect(await within(files).findByTestId("pr-close-error", {}, ANSWER)).toHaveTextContent(
      "GitHub did not answer, so #43 was not closed. Try again later.",
    );
    expect(within(files).queryByTestId("pr-close-answer")).toBeNull();
    expect(within(files).getByTestId("pr-cancelled")).toBeInTheDocument();
    expect(within(files).getByTestId("pr-cancelled-close")).toBeEnabled();
    expect(harness.daemon.state.pullRequestCloses).toEqual([]);
  });

  it("live-early fixup 2 (W8j-stf-sourcewords): a Close GitHub's rate limit turned away says it is GitHub's limit on changes and when it lifts, and the row keeps its Close", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [cancelledRow(43, "Write the About page in about.html")],
      error: null,
    };
    harness.daemon.state.pullRequestCloseFails["proj_atlas#43"] = {
      limitedUntil: "2026-12-05T14:02:00.000Z",
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const item = await within(files).findByTestId("pr-cancelled");
    await user.click(within(item).getByTestId("pr-cancelled-close"));
    const error = await within(files).findByTestId("pr-close-error", {}, ANSWER);
    expect(error.textContent).toMatch(
      /^GitHub's limit on changes is reached until 5 December \d\d:\d\d, so #43 was not closed\. Try again then\.$/,
    );
    expect(error.textContent).not.toMatch(/did not answer|token|reads/);
    expect(within(files).getByTestId("pr-cancelled-close")).toBeEnabled();
    expect(harness.daemon.state.pullRequestCloses).toEqual([]);
  });

  it("L4-github-124 (c): a pull request rebuilt without a closed one it built on is listed apart from 'Reviewed by the critic', with its Merge and line", async () => {
    const harness = createHarness();
    const sentence =
      "#48 was rebuilt without #11, which was closed. It was reviewed with #11's changes, so it waits for you: look at it, then merge it or redo the task.";
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        {
          kind: "task",
          taskId: "task_40",
          title: "Link trips page",
          number: 40,
          url: "https://example.test/org/atlas/pull/40",
          branch: "fr/40",
          review: "critic",
          merge: { state: "ready", canMerge: true, sentence: null, first: [] },
        },
        {
          kind: "task",
          taskId: "task_48",
          title: "Write kite/club-day.txt",
          number: 48,
          url: "https://example.test/org/atlas/pull/48",
          branch: "fr/48",
          review: "critic",
          rebuilt: true,
          merge: { state: "left_to_you", canMerge: true, sentence, first: [] },
        },
      ],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const critic = await within(files).findByTestId("prs-critic");
    expect(
      within(critic)
        .getAllByTestId("pr-waiting")
        .map((r) => r.dataset.number),
    ).toEqual(["40"]);
    const rebuilt = within(files).getByTestId("prs-rebuilt");
    expect(rebuilt).toHaveTextContent(
      "Rebuilt since the critic's review: look at each before you merge",
    );
    const row = within(rebuilt).getByTestId("pr-waiting");
    expect(row.dataset.number).toBe("48");
    expect(within(row).getByTestId("pr-merge-sentence")).toHaveTextContent(sentence);
    expect(within(row).getByTestId("pr-merge")).toBeEnabled();
  });

  it("L4-github-124 (b): two cancelled pull requests read in the plural, each with its own Close", async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [cancelledRow(43, "Write the About page"), cancelledRow(44, "Write the FAQ")],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const block = await within(files).findByTestId("prs-cancelled");
    expect(within(block).getByTestId("prs-cancelled-explain")).toHaveTextContent(
      "Their tasks were cancelled: close each pull request, or reopen its task in Tasks.",
    );
    expect(within(block).getAllByTestId("pr-cancelled-close")).toHaveLength(2);
  });

  const noPrLine = {
    kind: "elsewhere" as const,
    text: 'Took over org/atlas from "Kite club" here, but the docs pull request that names this project could not be opened, so GitHub still names "Kite club".',
    canTakeOver: false,
    takeOverLine: null,
    details: null,
    outcome: "took_over_no_pull_request" as const,
    tryAgainLine: "Tries again to open the docs pull request that names this project.",
  };

  it("L4e-left-1 (OQ-L4e-1's default): the take-over's no-pull-request line on the Overview has Try again with its consequence line; a refused press says why and keeps the line; a press that opens it says so and the line goes", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.repositoryOverview.proj_atlas = noPrLine;
    harness.daemon.state.takeOverRetryFails.proj_atlas = "refused";
    renderApp("/projects/proj_atlas", harness);
    const section = await screen.findByTestId("repository-elsewhere");
    expect(within(section).getByTestId("repository-elsewhere-line")).toHaveTextContent(
      noPrLine.text,
    );
    // Before: the line alone, with no next step (design §5 rule 8).
    const button = within(section).getByTestId("repository-try-again-button");
    expect(button).toHaveTextContent("Try again");
    expect(within(section).getByTestId("repository-try-again-line")).toHaveTextContent(
      "Tries again to open the docs pull request that names this project.",
    );
    expect(within(section).queryByTestId("repository-take-over")).toBeNull();
    await user.click(button);
    expect(
      await within(section).findByTestId("repository-try-again-refused", {}, ANSWER),
    ).toHaveTextContent(
      "The docs pull request still could not be opened: check that the saved GitHub token can push to org/atlas, then try again.",
    );
    expect(within(section).getByTestId("repository-elsewhere-line")).toBeInTheDocument();
    await user.click(within(section).getByTestId("repository-try-again-button"));
    expect(await screen.findByTestId("repository-try-again-opened", {}, ANSWER)).toHaveTextContent(
      /^Opened #\d+: once you merge it, GitHub names this project\.$/,
    );
    await waitFor(() => expect(screen.queryByTestId("repository-elsewhere-line")).toBeNull());
    expect(postedCalls(harness, "/projects/proj_atlas/take-over/retry")).toHaveLength(2);
    // The bench walk (l4-github-carried): the docs pull request it opened is listed at once
    // under Waiting for you to merge (before: "No pull request waits for you." until a reload).
    const opened = Number(
      /#(\d+)/.exec(screen.getByTestId("repository-try-again-opened").textContent ?? "")?.[1],
    );
    await waitFor(() =>
      expect(screen.getByTestId("your-files")).toHaveTextContent(`pull request #${opened}`),
    );
  });

  it("L4e-left-4 (the session lead's decision of 2026-11-23) with L4e-left-1: Docs shows the take-over's outcome line with its Try again, and never OR-07's offer, which stays on the Overview with Take it over", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.repositoryOverview.proj_atlas = noPrLine;
    renderApp("/projects/proj_atlas/docs", harness);
    const docs = await screen.findByTestId("docs");
    expect(within(docs).getByTestId("docs-repository-line")).toHaveTextContent(noPrLine.text);
    await user.click(within(docs).getByTestId("docs-try-again-button"));
    expect(await within(docs).findByTestId("docs-try-again-opened", {}, ANSWER)).toHaveTextContent(
      /^Opened #\d+: once you merge it, GitHub names this project\.$/,
    );
    await waitFor(() => expect(within(docs).queryByTestId("docs-repository-line")).toBeNull());
  });

  it("L4e-left-4: OR-07's offer ('... is also the Forerunner project ...') is not repeated on Docs", async () => {
    const harness = createHarness();
    harness.daemon.state.repositoryOverview.proj_atlas = {
      kind: "elsewhere",
      text: 'org/atlas is also the Forerunner project "Kite club", which is not on this computer.',
      canTakeOver: true,
      takeOverLine:
        "Makes this project the repository's project; Kite club's work stays on GitHub.",
      details: null,
    };
    renderApp("/projects/proj_atlas/docs", harness);
    const docs = await screen.findByTestId("docs");
    await within(docs).findByTestId("docs-present");
    // Before: the offer's line stood on Docs too, without its Take it over.
    expect(within(docs).queryByTestId("docs-repository-line")).toBeNull();
    expect(within(docs).queryByTestId("docs-try-again-button")).toBeNull();
  });

  it("L4c-left-4: after Add to on a project with tasks, 'Waiting for you: approve the plan' shows once on its page (the plan's banner), not again as the status line", async () => {
    // What Add to it leaves (onerepo-link.test.tsx "Add to it sends the brief to Atlas's plan"):
    // Atlas, which has tasks, with a plan from the brief waiting in the Inbox.
    const harness = createHarness();
    harness.daemon.state.intake.proj_atlas = {
      projectId: "proj_atlas",
      state: "pending",
      requestId: "req_intake",
      outcome: null,
      appliedAt: null,
      docs: null,
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const header = await screen.findByTestId("project-header");
    expect(header).toHaveTextContent("Atlas");
    const banner = await screen.findByTestId("intake-banner");
    expect(banner).toHaveAttribute("data-state", "pending");
    await waitFor(() => {
      const text = document.body.textContent ?? "";
      expect(text.split("Waiting for you: approve the plan").length - 1).toBe(1);
    });
    expect(within(header).queryByTestId("project-status")).toBeNull();
  });
});

describe("w8-repo-guide, wave 8", () => {
  // fixup-w8-repo-guide (review of L4i-left-2): a docs pull request that names no project is
  // listed as information only, under its own heading, with a title that claims nothing about
  // it. Before, it sat under "Waiting for you to merge" > "Forerunner's docs, merge them when you
  // like" as '"The project's standard docs" · pull request #12', three untrue claims about
  // another person's pull request beside a line saying it names no project.
  const listedRow = (n: number) => ({
    kind: "listed" as const,
    taskId: null,
    title: `Docs pull request #${n}`,
    number: n,
    url: `https://example.test/org/atlas/pull/${n}`,
    branch: "fr/docs-scaffold",
    review: null,
    merge: {
      state: "blocked" as const,
      canMerge: false,
      sentence: `#${n} names no project, so it is only listed here: open it on GitHub to see whose it is.`,
      first: [],
    },
  });
  const docsRow = (n: number) => ({
    kind: "docs" as const,
    taskId: null,
    title: "The project's standard docs",
    number: n,
    url: `https://example.test/org/atlas/pull/${n}`,
    branch: "fr/docs-scaffold-atlas",
    review: null,
    merge: { state: "ready" as const, canMerge: true, sentence: null, first: [] },
  });

  it("L4i-left-2: a docs pull request that names no project is listed apart under 'Also open on GitHub' as 'Docs pull request #12' with Open and its one line, never under 'Waiting for you to merge' or Forerunner's docs, with no Merge and no Open this version", async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [docsRow(5), listedRow(12)],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const block = await within(files).findByTestId("prs-listed");
    expect(within(block).getByRole("heading")).toHaveTextContent(/^Also open on GitHub$/);
    const item = within(block).getByTestId("pr-listed");
    expect(within(item).getByTestId("pr-listed-title")).toHaveTextContent(
      /^Docs pull request #12$/,
    );
    expect(within(item).getByTestId("pr-listed-link")).toHaveAttribute(
      "href",
      "https://example.test/org/atlas/pull/12",
    );
    expect(within(item).getByTestId("pr-listed-sentence")).toHaveTextContent(
      /^#12 names no project, so it is only listed here: open it on GitHub to see whose it is\.$/,
    );
    expect(within(item).queryByTestId("pr-merge")).toBeNull();
    expect(within(item).queryByTestId("pr-preview")).toBeNull();
    expect(item).not.toHaveTextContent("The project's standard docs");
    // The waiting list has only this project's own docs pull request, with its Merge.
    const waiting = within(files).getByTestId("prs-waiting");
    expect(
      within(waiting)
        .getAllByTestId("pr-waiting")
        .map((r) => r.dataset.number),
    ).toEqual(["5"]);
    expect(within(waiting).getByTestId("prs-docs")).not.toHaveTextContent("#12");
    expect(within(waiting).getAllByTestId("pr-merge")).toHaveLength(1);
  });

  it("L4i-left-2: when the only open docs pull request names no project, 'No pull request waits for you.' stays true and it is listed under 'Also open on GitHub'", async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = { waiting: [listedRow(12)], error: null };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    expect(await within(files).findByTestId("prs-listed")).toHaveTextContent(
      "Also open on GitHubDocs pull request #12Open#12 names no project",
    );
    expect(within(files).queryByTestId("prs-waiting")).toBeNull();
    expect(within(files).queryByTestId("pr-merge")).toBeNull();
    expect(within(files).getByTestId("prs-none")).toHaveTextContent(
      /^No pull request waits for you\.$/,
    );
  });

  // F18 (U-107, round 3): Forerunner's own docs pull request that clashes with main (someone put
  // one of its docs on main since) says what Merge does, keeps its Merge, and the press rebuilds
  // it on the current main before merging; one left with nothing to add is closed and the press
  // says so. Before, the row said nothing and the merge stopped on the clash.
  it("F18 (U-107): Forerunner's docs pull request that clashes with main says Merge rebuilds it; the press answers that it was rebuilt and merges it", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        {
          ...docsRow(5),
          merge: {
            state: "ready",
            canMerge: true,
            sentence:
              "#5 clashes with main: Merge rebuilds Forerunner's docs on the current main and merges them, or closes #5 if nothing is left to add.",
            first: [],
          },
        },
      ],
      error: null,
    };
    harness.daemon.state.pullRequestDocsRebuild["proj_atlas#5"] = "rebuilt";
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const item = await within(files).findByTestId("pr-waiting");
    expect(within(item).getByTestId("pr-merge-sentence")).toHaveTextContent(
      /^#5 clashes with main: Merge rebuilds Forerunner's docs on the current main and merges them, or closes #5 if nothing is left to add\.$/,
    );
    await user.click(within(item).getByTestId("pr-merge"));
    expect(await within(files).findByTestId("merge-answer", {}, ANSWER)).toHaveTextContent(
      /^Rebuilt #5 on main; merging it\.$/,
    );
    expect(postedCalls(harness, "/projects/proj_atlas/pull-requests/5/merge")).toHaveLength(1);
    expect(await within(files).findByTestId("prs-none", {}, { timeout: 10_000 })).toHaveTextContent(
      "No pull request waits for you.",
    );
    expect(within(files).getByTestId("merge-answer")).toHaveTextContent(/^Merged #5\.$/);
  });

  // Round 4: the closing is an outcome, said in the ordinary line (the one Close uses), not in red.
  it("F18 (U-107): a clashing docs pull request with nothing left to add is closed by the press, which says so in the ordinary line, and its row goes", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        {
          ...docsRow(5),
          merge: {
            state: "ready",
            canMerge: true,
            sentence:
              "#5 clashes with main: Merge rebuilds Forerunner's docs on the current main and merges them, or closes #5 if nothing is left to add.",
            first: [],
          },
        },
      ],
      error: null,
    };
    harness.daemon.state.pullRequestDocsRebuild["proj_atlas#5"] = "closed";
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    await user.click(await within(files).findByTestId("pr-merge", {}, ANSWER));
    expect(await within(files).findByTestId("pr-close-answer", {}, ANSWER)).toHaveTextContent(
      /^Closed #5: main already has everything it added\.$/,
    );
    expect(within(files).getByTestId("pr-close-answer")).toHaveAttribute("role", "status");
    expect(await within(files).findByTestId("prs-none", {}, { timeout: 10_000 })).toHaveTextContent(
      "No pull request waits for you.",
    );
    expect(within(files).queryByTestId("merge-error")).toBeNull();
    expect(within(files).queryByTestId("merge-answer")).toBeNull();
  });

  // Round 5: GitHub said the clash only at the merge itself, and the rebuild in the background
  // left nothing to add, so the pull request was closed after the press answered "Merging #5 as
  // it is on GitHub now.". Before, its row going read as "Merged #5.".
  it("F18 (U-107): a docs pull request the Merge's background closes reads as closed, not merged, once its row goes", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = { waiting: [docsRow(5)], error: null };
    harness.daemon.state.pullRequestDocsRebuild["proj_atlas#5"] = "closed_later";
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    await user.click(await within(files).findByTestId("pr-merge", {}, ANSWER));
    expect(await within(files).findByTestId("prs-none", {}, { timeout: 10_000 })).toHaveTextContent(
      "No pull request waits for you.",
    );
    expect(within(files).getByTestId("merge-answer")).toHaveTextContent(
      /^Closed #5: main already has everything it added\.$/,
    );
    expect(within(files).getByTestId("merge-answer")).not.toHaveTextContent(/Merged/);
    expect(within(files).queryByTestId("merge-error")).toBeNull();
  });

  // The join (J2): the fake daemon's checks outcome on a docs or a take-out row, as the daemon's
  // press leaves it (`docsChecksRunningSentence`, state left_to_you): nothing merges such a pull
  // request by itself, so the row says so and keeps its Merge. Before, the fake gave it a task's
  // "#5 merges once GitHub's checks pass." with no Merge.
  for (const kind of ["docs", "take_out"] as const)
    it(`F18 (U-107), the join: a ${kind === "docs" ? "docs" : "take-out"} pull request whose Merge found its checks still running says it was not merged and keeps its Merge, as the daemon's row does`, async () => {
      const user = userEvent.setup();
      const harness = createHarness();
      harness.daemon.state.pullRequests.proj_atlas = {
        waiting: [
          kind === "docs"
            ? docsRow(5)
            : { ...docsRow(5), kind, taskId: "task_1", title: "Take out: Add the page" },
        ],
        error: null,
      };
      harness.daemon.state.pullRequestMergeOutcome = { state: "waiting_checks" };
      renderApp("/projects/proj_atlas", harness, liveEvents(harness));
      const files = await screen.findByTestId("your-files");
      await user.click(await within(files).findByTestId("pr-merge", {}, ANSWER));
      expect(
        await within(files).findByTestId("pr-merge-sentence", {}, { timeout: 10_000 }),
      ).toHaveTextContent(
        /^#5 was not merged: its checks were still running\. Press Merge again once they pass\.$/,
      );
      expect(within(files).getByTestId("pr-merge")).toBeEnabled();
      expect(within(files).queryByText(/merges once GitHub's checks pass/)).toBeNull();
    });
});

describe("w8i-carried-minor, wave 8", () => {
  // W8e-left-69 (W8-join-3): the docs pull request of a project joined into this together project
  // (its own, still open on GitHub) is listed as information, as the daemon lists it
  // (pull-requests.ts joinedDocsSentence): under "Also open on GitHub", Open on GitHub only, no
  // Merge and no Open this version, with the line that it is the old project's.
  it("W8e-left-69: the joined project's docs pull request is listed under 'Also open on GitHub' with its line and Open on GitHub only", async () => {
    const harness = createHarness();
    harness.daemon.state.pullRequests.proj_atlas = {
      waiting: [
        {
          kind: "listed",
          taskId: null,
          title: "Docs pull request #9",
          number: 9,
          url: "https://example.test/org/atlas/pull/9",
          branch: "fr/docs-scaffold-site",
          review: null,
          merge: {
            state: "blocked",
            canMerge: false,
            sentence:
              '#9 is the docs pull request of "Site", which was joined into this project: it is only listed here.',
            first: [],
          },
        },
      ],
      error: null,
    };
    renderApp("/projects/proj_atlas", harness);
    const files = await screen.findByTestId("your-files");
    const block = await within(files).findByTestId("prs-listed");
    const item = within(block).getByTestId("pr-listed");
    expect(within(item).getByTestId("pr-listed-title")).toHaveTextContent(/^Docs pull request #9$/);
    expect(within(item).getByTestId("pr-listed-link")).toHaveAttribute(
      "href",
      "https://example.test/org/atlas/pull/9",
    );
    expect(within(item).getByTestId("pr-listed-sentence")).toHaveTextContent(
      /^#9 is the docs pull request of "Site", which was joined into this project: it is only listed here\.$/,
    );
    expect(within(item).queryByTestId("pr-merge")).toBeNull();
    expect(within(item).queryByTestId("pr-preview")).toBeNull();
    expect(within(files).getByTestId("prs-none")).toHaveTextContent(
      /^No pull request waits for you\.$/,
    );
  });
});

/**
 * w8j-start-truth (W8i-f3-doubleread): a client that counts the GET reads of each path, so a
 * case can say how often the Overview read a list. With `holdCardUntil`, the page's own read of
 * the project's card is answered only once a read of that path went out (the real daemon's
 * order on the bench: the Overview's reads first, the card after).
 */
function countingReads(holdCardUntil?: string): Harness & { reads: (path: string) => number } {
  const harness = createHarness();
  const { app } = harness.daemon;
  const counts = new Map<string, number>();
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const client = createClient(testConfig(), async (input, init) => {
    if ((init?.method ?? "GET") === "GET") {
      const path = new URL(String(input)).pathname;
      counts.set(path, (counts.get(path) ?? 0) + 1);
      if (path === holdCardUntil) release();
      if (holdCardUntil && path === "/projects/proj_atlas") await held;
    }
    return app.fetch(new Request(input, init));
  });
  return { ...harness, client, reads: (path) => counts.get(path) ?? 0 };
}

describe("w8j-start-truth, wave 8: the Overview reads each list once as it opens (W8i-f3-doubleread)", () => {
  it("opening the Overview reads Last result, the pull requests and On GitHub once each; a change to the project reads them again", async () => {
    const harness = countingReads();
    renderApp("/projects/proj_atlas", harness, liveEvents(harness));
    const files = await screen.findByTestId("your-files");
    await within(files).findAllByTestId("pr-waiting", {}, ANSWER);
    await screen.findByTestId("last-result", {}, ANSWER);
    await waitFor(
      () => expect(harness.reads("/projects/proj_atlas/github")).toBeGreaterThan(0),
      ANSWER,
    );
    // Every read the opening sends has been sent and answered by now.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // Before: two each (the read as it mounts, then again for the project's version).
    expect(harness.reads("/projects/proj_atlas/summary")).toBe(1);
    expect(harness.reads("/projects/proj_atlas/pull-requests")).toBe(1);
    expect(harness.reads("/projects/proj_atlas/github")).toBe(1);
    expect(harness.daemon.state.pullRequestReads.proj_atlas).toBe(1);

    // A task finished and the daemon says the project changed: each is read again.
    const t = harness.daemon.state.tasks.find((x) => x.id === "task_3");
    if (!t) throw new Error("fixture changed");
    t.status = "done";
    for (const l of harness.daemon.state.listeners) l("project.changed", { id: "proj_atlas" });
    await waitFor(() => {
      expect(harness.reads("/projects/proj_atlas/summary")).toBe(2);
      expect(harness.reads("/projects/proj_atlas/pull-requests")).toBe(2);
      expect(harness.reads("/projects/proj_atlas/github")).toBe(2);
    }, ANSWER);
  });

  it("opened with the project list already read (from the Inbox), On GitHub is read once", async () => {
    // The app read its project list before the person opened the project, and the page's own
    // read of the card came back, the same as the list's, after the Overview's reads went out
    // (bench, 2026-12-04: from the Inbox, On GitHub was read again for that same card).
    const harness = countingReads("/projects/proj_atlas/github");
    harness.store.dispatch({ type: "projects", projects: await harness.client.projects() });
    renderApp("/projects/proj_atlas", harness, liveEvents(harness));
    const files = await screen.findByTestId("your-files");
    await within(files).findAllByTestId("pr-waiting", {}, ANSWER);
    await screen.findByTestId("last-result", {}, ANSWER);
    const listed = harness.store.getState().projects.find((p) => p.id === "proj_atlas");
    await waitFor(() => {
      expect(harness.reads("/projects/proj_atlas/github")).toBeGreaterThan(0);
      expect(harness.reads("/projects/proj_atlas")).toBeGreaterThan(0);
    }, ANSWER);
    // The page's own read of the card has come back (it was held until On GitHub was read).
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(harness.store.getState().projects.find((p) => p.id === "proj_atlas")).toEqual(listed);
    expect(harness.reads("/projects/proj_atlas/summary")).toBe(1);
    expect(harness.reads("/projects/proj_atlas/pull-requests")).toBe(1);
    // Before: two (the read as it opened, then again for the page's same card).
    expect(harness.reads("/projects/proj_atlas/github")).toBe(1);
  });
});

// U-111: two of the four rough edges on the main screens, seen with the real model on the
// Overview a new person opens first.
describe("U-111: the Overview a new project opens on", () => {
  it("W8j-lce-plan-answer: a plan waiting for approval shows once, as the banner's Open the plan to its card; Needs you does not list it again with Answer", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    // What a brief files (the daemon's `POST /projects/:id/intake`): the plan's card in the Inbox.
    const filed = await harness.client.proposeIntake("proj_atlas", { brief: "Add a quote page." });
    const planId = filed.pending ? filed.requestId : "";
    expect(planId).toBeTruthy();
    renderApp("/projects/proj_atlas/summary", harness);
    const banner = await screen.findByTestId("intake-banner");
    await waitFor(() => expect(banner).toHaveAttribute("data-state", "pending"));
    expect(banner).toHaveTextContent("Waiting for you: approve the plan.");
    // Needs you lists Atlas's other two open cards, never the plan again (before: 'Plan for
    // ... Answer' under 'approve the plan. Open').
    const needs = await screen.findByTestId("overview-needs-you");
    await waitFor(() => expect(within(needs).getAllByTestId("overview-card")).toHaveLength(2));
    expect(
      within(needs)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).not.toContain(`/inbox#card-${encodeURIComponent(planId)}`);
    const open = within(banner).getByRole("link", { name: "Open the plan" });
    expect(open).toHaveAttribute("href", `/inbox#card-${encodeURIComponent(planId)}`);
    // It opens the plan's own card in the Inbox.
    await user.click(open);
    await waitFor(
      () =>
        expect(
          screen
            .getAllByTestId("request")
            .some((r) => r.getAttribute("data-request-id") === planId),
        ).toBe(true),
      ANSWER,
    );
  });

  it("W8j-lce-folder-id: Your files names Forerunner's own folder by the project's name, never its path with the project's id; hover and Copy path give the whole path, here and on Files", async () => {
    const user = userEvent.setup();
    const harness = createHarness();
    // A project without a repository whose folder Forerunner made (the daemon's workspace,
    // named by the project's id).
    (harness.daemon.state.projects[0] as { repos: string[] }).repos = [];
    const path =
      "/home/alice/.local/share/forerunner/projects/01a24ad4-2ab1-71d0-9805-4191a2c81439/workspace";
    harness.daemon.state.folders.proj_atlas = path;
    renderApp("/projects/proj_atlas/summary", harness);
    const files = await screen.findByTestId("your-files");
    const shown = within(files).getByTestId("folder-path");
    expect(shown).toHaveTextContent(/^Atlas's folder$/);
    expect(files).not.toHaveTextContent("01a24ad4");
    expect(files).not.toHaveTextContent("/workspace");
    expect(shown).toHaveAttribute("title", path);
    await user.click(within(files).getByTestId("folder-copy"));
    expect(await navigator.clipboard.readText()).toBe(path);
    expect(within(files).getByTestId("folder-note")).toHaveTextContent("Copied.");
    // Files shows the same folder by the same name.
    await user.click(within(files).getByText("See every file"));
    const tab = await screen.findByTestId("files-tab", {}, ANSWER);
    expect(within(tab).getByTestId("folder-path")).toHaveTextContent(/^Atlas's folder$/);
    expect(within(tab).getByTestId("folder-path")).toHaveAttribute("title", path);
  });

  it("W8j-lce-folder-id: a folder the person linked is named by its own name", async () => {
    const harness = createHarness();
    const path = "/home/alice/Sites/quote-site";
    (harness.daemon.state.projects[0] as { repos: string[] }).repos = [path];
    harness.daemon.state.folders.proj_atlas = path;
    renderApp("/projects/proj_atlas/summary", harness);
    const files = await screen.findByTestId("your-files");
    expect(within(files).getByTestId("folder-path")).toHaveTextContent(/^quote-site$/);
    expect(within(files).getByTestId("folder-path")).toHaveAttribute("title", path);
  });
});
