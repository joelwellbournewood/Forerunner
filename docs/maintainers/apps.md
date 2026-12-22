# Apps

The one React UI (`apps/ui`) that the Tauri desktop shell (`apps/desktop`, Windows and Linux)
and the Android shell (`apps/mobile`) wrap, plus the approvals web fallback
(`apps/approvals-web`, still a skeleton). The first part of this file covers the UI; the
"Desktop shell" section at the end covers `apps/desktop` (lifecycle, injection, tray,
notifications, restart, deep links).

## Purpose

The screens of spec module K against the local daemon API (ADR 0011, ADR 0025, ADR 0037):
Home, the Project page with its eight tabs (Summary with the next-session queue, the peers
feed and the decision log; Plan with the milestone timeline and the dependency graph; Tasks;
Docs; Reviews with the grade trend; Costs with savings and cost per accepted task; Data with
registration and imports; Chat), the Live session view, Inbox, Memory (one view per agent,
the critic, shared lessons; search, edit, delete, pin; consolidation), Extensions (every
connector, MCP server, skill, specialist, capability and model provider with status,
permissions, cost, version, toggle, remove, add from the catalog or a URL), Settings (every
setting with its scope; changes run through the command registry), the change log with undo,
the Performance view and the Updates screen; plus the shell with the active project, kill
switch, inbox badge, restart banner, command palette, keyboard shortcuts and dark mode. The UI
never touches the database: everything goes through the daemon client, every response is
validated with the zod schemas from `packages/runtime/src/daemon/api-types.ts` (or the
mirrors in `src/api/contracts.ts`), and money is shown in CHF only.

Requirements covered (see `docs/requirements.md`): K.1, K.2, K.3, K.4, K.5, K.6, K.7, K.8
(palette, shortcuts, dark mode, active project; notifications and the tray are the desktop
shell's), B.1 and B.7 (plan and task log), D.7 and D.19 (Performance view per mode against
target), D.6 and M.5 (model watch and model updates on the Updates screen), F.6 (peers feed),
G.1, G.2, G.4 and G.5 (memory views, consolidation, the doc set with drift), H.3 and H.5
(reviews, findings, patterns), I.3, I.6 and I.7 (estimate accuracy, allocation with cost per
accepted task, savings apart), J.1 (quick chat), J.2 (next-session queue), J.3 and J.4 (inbox,
decisions), L.1 (data by path or URI, imports), L.5 (connectors reviewed on install), M.3 and
M.4 (update available, changelog, "Update and restart", rollback), Q.1, Q.4 to Q.8, Q.10, Q.11
and Q.12 (the settings screen runs the same commands as chat and voice: change card,
confirmation by risk, the sentence, the change log with undo).

## How it works

### Structure

```
apps/ui/
  index.html, vite.config.ts, vitest.config.ts, playwright.config.ts, biome.json (nested:
  enables Biome's Tailwind CSS parser for this app only)
  src/
    main.tsx, App.tsx (client + store from the globals, BrowserRouter; the Android shell and
                       the /m path mount src/mobile instead), routes.tsx (AppRoutes)
    styles.css           Tailwind 4; dark variant bound to <html data-theme="dark">
    api/config.ts        DaemonConfig resolution (shell injection > Vite env > default)
    api/client.ts        createClient(): one typed method per DAEMON_ROUTES entry, plus the
                         proposed routes of contracts.ts; ApiError, isRouteMissing, describeError
    api/contracts.ts     mirrors of runtime schemas the browser cannot import (extensions,
                         updates, model watch, estimates), the change card, and PROPOSED_ROUTES
                         with their view schemas (queue, milestones, imports, docs)
    api/sse.ts           EventSource subscriptions with polling fallback; SseParser for fetch streams
    api/chat-stream.ts   streamChat(): POST /chat/stream tokens -> final reply
    store/store.ts       reducer + subscribe/getSnapshot (projects, active project, inbox count,
                         connection, kill state, theme, restart announcement, extensions version)
    store/context.tsx    AppProvider (bootstrap: /health, /me, /agents, /projects, /inbox, then
                         the /events stream), useClient, useUiState, useIdentity,
                         refreshIdentity (/me and /agents again, after a rename, U-025)
    store/theme.ts       prefers-color-scheme + stored override -> data-theme
    lib/                 money (CHF formatting), time, clock (UiClock, useNow, formatCountdown),
                         format (bytes, ms, shares), storage, use-async (data, error,
                         routeMissing, errorStatus), task-transitions,
                         runner-unlock (the cloud runner unlock bridge contract, ADR 0068)
    components/          ui.tsx (Button, Badge, SpendBar, Money, Loading, ErrorBanner, Field),
                         Dialog.tsx (native <dialog>), RouteMissing.tsx, charts.tsx (TrendLine,
                         TargetBar), ChangeCardDialog.tsx (ChangeCard, CommandResult),
                         UnlockCard.tsx (the cloud runner unlock card, useAutoUnlock and
                         useUnlockWindow, shared by the desktop and phone), RunnerAutoUnlock.tsx
                         (the desktop's app-wide auto-unlock, mounted in the Shell),
                         QrCode.tsx (uqr-encoded QR drawn as one SVG path)
    shell/               Shell.tsx (header, nav, switcher, kill switch, banners, RunnerAutoUnlock), CommandPalette,
                         commands.ts, shortcuts.ts (sequence matcher), ShortcutsHelp, ShellContext
    pages/               HomePage, NewProjectDialog, ProjectPage (+ project/*Tab, *Section,
                         NewTaskDialog, StartSessionDialog), SessionPage, InboxPage, MemoryPage,
                         ExtensionsPage, ChangesPage, PerformancePage, UpdatesPage, SettingsPage
                         (+ DevicesSection, SourcesSection), EmailSettingsPage (Settings -> Capabilities -> Email),
                         PlaceholderPages (NotFound only)
    mobile/              the phone screens (module R; its own doc section, not covered here)
  test/                  Vitest + Testing Library (jsdom); fixtures.ts, fake-daemon.ts, helpers.tsx,
                         contrast.ts (WCAG ratio of Tailwind text, background and border classes,
                         light and dark, from the v4 oklch values in tailwindcss/theme.css
                         converted to sRGB; throws on opacity forms, arbitrary colours and
                         opacity-* rather than skipping them)
  e2e/                   Playwright specs against the fake daemon
```

### Routes

| Route | Page | Data |
| --- | --- | --- |
| `/` | Home (design §3.2, `HomePage.tsx`): **Needs you** (every open card of every project from `GET /inbox`, one line each with its one button, `homeCardAction`: Answer to `/inbox#card-<id>`, or, for a card with no choice and no reply but a link of its own, that link (the refused key's **Save a new key** to `/setup`, P7-8: it said Answer, with nothing to answer); read again when the header's count moves), **Working now** (the cards' `working`: agent, task, elapsed, Open), then one row per project (`ProjectRow`): name (a link that opens the project; it no longer switches the active project, later #61: every look wrote "Switch project: …" to Changes), the status sentence with its one button (`ProjectStatus` in `components/ProjectState.tsx`: a link, Continue, which opens `StartSessionDialog` for that project, or Try again / Draft a new plan on a failed or rejected plan, which posts `POST /projects/:id/intake/retry` and re-reads the card, so the row says "Drafting the plan…"; a refusal shows beside it), "n of m done" (`progress`). No stage, grade, autonomy, spend or Make active. New project with its one-line explanation (the dialog: a pasted brief sends `intake: true`, so the PM intake drafts the plan, the doc set and the first-session plan in the background and the proposal lands in the inbox; spec A.2, ADR 0055; the Goal is optional with a brief: left empty, `goalFromBrief` sends the brief's first sentence without its full stop, cut at 160 characters at a word, and the field's hint says so; with neither the dialog says "Give a goal or a brief: the agent plans from them." and sends nothing; the Brief's hint says that without a repository a sentence or two gets a small plan of up to three tasks, the condition the intake applies, ADR 0103; W15-36: it sends `switch: true`, so the new project is the active one in the same change, one Changes row, "Created the project X and made it the active project.", whose Undo removes it and makes the previous one active again; before, a `project.switch` followed, and Changes offered that row's Undo for the click; tests `test/w15-chat.test.tsx`, `test/home.test.tsx`, real-daemon "w15-chat, wave 15"); empty: "No projects yet. New project". A card without `statusLine` (the state service) falls back to `ProjectStateBadge` | store (`GET /projects`, live), `GET /inbox`, `POST /projects` |
| `/projects/:id/:tab?` | Project page (design §3.4, §6); tabs Overview (`summary`, the address it had as Summary; `overview` redirects there; 'sites': a "Research reads: ... · Change" line under Your files, see `/settings`; after a Change from here the line shows the new rule until the project's card is read again (`refreshProjects`), then the card's line, so a later change elsewhere that restores the earlier rule shows, TR-9; test `test/project-overview.test.tsx` "the 'Research reads:' line shows a restored rule"), `tasks`, `chat`, `files`, and under More (a `<details>`, open while one of them is shown) `plan`, `docs`, `reviews`, `costs`, `data` (default `summary`); a tab link keeps only the Tasks tab's filters (`status`, `who`, `q`: `tasksFilters`), so they survive a look at another tab while a file's `?path=`, an open task's `?task=` or a review's `?review=` stays on its own tab (later #57: Files then Tasks gave `/tasks?path=script.js`; test `test/polish-screens.test.tsx`). The header is the name, the status sentence (`ProjectStatus`; hidden while the plan banner says the same; its start action is not shown here, later #56: "Continue" beside Start session opened the same dialog) and Start session, which is **Open running session** (a link to the session) while the card's `working` is set; a removed project (the card's `status` is `archived`, its creation undone; W15B-02) says "This project was removed." in place of the status sentence and offers no Start session, no Create a repository and no plan banner (an old notification or a bookmark still opens it; the daemon refuses any start of it anyway, the fake daemon's `POST /sessions` too; test `test/project.test.tsx` "w15-tail, wave 15 run B"); the card shown is the store's live copy first (`cached ?? project.data`), so it follows `project.changed`, the Inbox and the sessions. No stage, health, status or autonomy badges, no spend bar. The **Overview** (`SummaryTab.tsx`): this project's open cards with Answer, Working now, Last result (`lastSession.summary`, when it ended, Open the session, Read aloud; under it the daemon's `lastSession.since` lines, what became of the tasks it left for you, C-54), Next (`ProjectSummary.next`, computed by the daemon when read; re-read when the card's status or progress moves, and when this project's running entries change, `useRunning(projectId)`: Cancel on a session waiting to go on removes its entry while the status line can stay "Waiting for you", and Last result then reads "...; then it runs at your next Start." with no reload, l4-chat-answers L4-chat-103; test `test/project.test.tsx` "Last result after Cancel"), Your files (`FolderPath`: the card's `folder`, Open folder in the desktop shell through its `open_folder` command, Copy path everywhere; the last session's `changedFiles` linking to Files with `?path=`; for a card with `repository` instead `RepositoryFiles`: "On GitHub: <owner/name>" linking the repository's page, the merge mode's line "Merging: you press Merge · Change" (or "automatically after review"; Change links to `/settings#other-settings`, merge-in-app), and **Waiting for you to merge** from `GET /projects/:id/pull-requests` (l3-merge, run L3: a row of `kind: "cancelled"`, a cancelled task's pull request still open on GitHub, is listed apart under **Cancelled, still open on GitHub** with "Its task was cancelled: close its pull request, or reopen the task in Tasks." (one row; "Their tasks were cancelled: close each pull request, or reopen its task in Tasks." for several, `prs-cancelled-explain`, L4-github-124 (b)), '"<title>" · pull request #N', **Open** and **Close** (`pr-cancelled-close`, l4-github-carried L4-github-130: `POST /projects/:id/pull-requests/:number/close`, "Closing…" while it waits, the answer `pr-close-answer` or the refusal `pr-close-error` on the row), never Merge, `prs-cancelled`; a press the daemon refuses at once, a head that moved on GitHub or a branch rebuilt without a closed pull request, shows its sentence in `merge-error`, never "Merging #N."; tests `test/project-overview.test.tsx` "l3-merge, run L3"; a row of `kind: "listed"`, a docs pull request that names no project, is listed apart under **Also open on GitHub** as "Docs pull request #N" with **Open** and its line "#N names no project, so it is only listed here: open it on GitHub to see whose it is.", never Merge or Open this version, `prs-listed`; fixup-w8-repo-guide, L4i-left-2: it stood under "Waiting for you to merge" > "Forerunner's docs, merge them when you like" as "The project's standard docs"; tests `test/project-overview.test.tsx` "w8-repo-guide, wave 8"), each PR '"<title>" · pull request #N' with **Open** (`ExternalLink`) and **Merge** (merge-in-app: `POST /projects/:id/pull-requests/:number/merge`, answered at once; the answer's sentence shows, "Merging…" replaces the row's buttons while the view says `merging` or `queued`, the view is read again every `MERGE_POLL_MS` (1.5 s) while one of the merged rows is in flight (a row that waits for checks, its own or those of one it merges after, is not: "#6 merges after #5, once #5's checks pass."), then the line says what the click came to (`pressedOutcome`: "Merged #2, #3 and #4.", or "Merged #2. #3 and #4 are not merged yet: each row below says why.", or "#12 and #13 are not merged yet: each row below says why."; review 2026-11-08: it kept "Merging #12 and #13 in order." above rows that said neither could merge; F18 round 5: a docs pull request the view lists in `closed` reads its sentence, "Closed #5: main already has everything it added.", never "Merged #5."), the line gone while the list cannot be read; while a row changes without the person (it waits for checks or merges now) every new project card (`project.changed`, as a merge the watcher's retry makes) reads the list again, since the status sentence and progress (`version`) do not move on a merge (the store's `projects` reload keeps the object of a card that says the same, so another project's change reads nothing here: R-overviewcalls, leftovers7-merge; test `test/project-overview.test.tsx` "the Overview reads its pull requests again only when its own project changes"); a row that builds on others says "Merges #2 and #3 first."; a row whose `merge.canMerge` is false shows its sentence instead of Merge; a row whose merge waits for what is left in its task's folder also shows the view's `folder` with `FolderPath` (testId `pr-wait-folder`, Open folder titled "Opens this task's folder on this computer."), W15-05, test `test/project-overview.test.tsx` "w15-merge, wave 15"); each row also has **Open this version** (merged-actions, the owner's decision of 2026-11-02: `POST /projects/:id/pull-requests/:number/preview`, titled "Puts its files in a folder on this computer, to try before you merge it.", `OPEN_VERSION_EXPLAIN`), after which the row shows the view's `preview` (or the answer's until the list is read again): its sentence ("#7 as it would be merged. Changes here are not kept.") and the folder's `FolderPath` (testId `pr-preview-folder`, Open folder titled "Opens #7's version on this computer."); one per project, so the next replaces it, and a refusal shows under the row (`pr-preview-error`); test `test/project-overview.test.tsx` "Open this version on a waiting pull request" under "Merge puts the work into main with a merge commit; one that builds on others merges them first." (before: "Merging on GitHub puts the work into the default branch.", Open only), grouped by who checked it (`PR_GROUPS` from the view's `review`: "Reviewed by the critic", "Accepted by you at sign-off", "Marked done without the critic's review", and Forerunner's docs PRs as "Forerunner's docs, merge them when you like", which claim no review; and the take-out pull requests, kind `take_out`, as "Taking work out: merging one removes that work from main" (merged-actions); before, review 2026-11-02, every PR stood under "Reviewed by the critic."), "No pull request waits for you." when none, the host's error in words when it did not answer (C-56: no token or a refused one adds **Connect GitHub** to `/setup`), re-read when the card's status or progress moves; the changed files as plain text, ADR 0106), Decisions (each "Q? A. (who, 1 Nov)"; a question as short as its answer allows: the options after its colon are dropped when the answer names one of them, `shortQuestion`, no model call, later #79), **Note for the next session** (`QueueSection.tsx`: one box, `POST /projects/:id/queue {kind: "note", priority: 5}`, the queued items with Dismiss; the first-session plan item is not listed) and Peers only when another agent works on it. **Files** (`FilesTab.tsx`, design §3.10): `GET /projects/:id/files` as a tree with sizes and change dates (for a card with `repository`, a line first, `repositoryLine`: "This computer's copy of <owner/name>. As merged on GitHub, updated 14:05. Work waiting in a pull request is on the Overview." with the view's `copy.updatedAt`, `copyUpdatedWords`: "14:05" today, "2 Nov, 14:05" another day, 24 hours; before the copy was first brought up to date "This computer's copy of <owner/name>. Work waiting in a pull request is on the Overview.", with no claim about merges (review of merged-copy: it said "as merged" then, which was not true); merged-copy, ADR 0113; a copy that stopped following what is merged, the view's `copy.stopped` (R-copystuck, leftovers7-merge2), says that instead of "As merged": "This computer's copy of <owner/name> has not followed merges since 14:05. You changed README.md in this copy, and a merge changed it too: move your change out of the way and the copy follows again." (the daemon's `line`; the pull requests' line is left out there, W14-5, polish-words; test `test/project-overview.test.tsx` "a copy that stopped following what is merged says so and why"). Then `copy.localOnly` (`LocalOnly`): "Local only · Never uploaded. Agents can read and change it." with the folder's `FolderPath` (testId `local-only-folder`, its own Open folder titled "Opens the Local only folder.", `OPEN_LOCAL_ONLY_EXPLAIN`; `FolderPath` gained `explain`), or the daemon's sentence alone when the repository already has a folder of that name (or, after it started tracking one, the daemon's sentence naming the person's files kept as "(yours)"); its files are in the tree like any other. The list reloads when the store's copy of the project card changes, every `project.changed`, which the daemon sends when a merge moved the copy; test `test/project-overview.test.tsx` "a repository project's copy says when it is as merged on GitHub"); a file opens inline read-only from `GET /projects/:id/files/:path` (`?path=` in the address); "Nothing written yet" when empty. In-app links with a `#hash` (`/settings#sandbox`, `/settings#other-settings`, `/inbox#card-<id>`) scroll to it (`lib/use-hash-scroll.ts`): once the page is ready, and again, at once (not smoothly), whenever the page changes, until the person moves it (wheel, touch, a key, a click) or 15 s have passed, since the sections above a target load on their own and push it down (P7-12 review: one smooth scroll as Settings' rows came left "Other settings" 400 to 1900 px down; tests `test/polish-screens.test.tsx` and `e2e/settings-links.spec.ts`, which measures it in Chromium). Earlier: opening a project makes it active. Above the tabs, the plan from the brief (`IntakeBanner`, `useIntakeStatus`; U-046): "Drafting the plan from your brief… This usually takes about a minute, then it waits in your Inbox for you to approve." while the daemon drafts it (`DRAFTING_WORDS`, later #30: no word on how long, and live runs took about 42 s; read again every 3 s), "waits for your approval in the Inbox" with a link, or, failed, one line "Planning failed: <the daemon's reason in words>." (`planningFailedLine`, design §3.3) with **Try again** (`POST /projects/:id/intake/retry`, which answers `drafting`; a refusal shown under the button; while `/me.provider` is null the button is **Connect Claude** to `/setup`, since the daemon refuses the retry without a model); or, waiting for a Claude credential (`state: "waiting"`, U-078, ADR 0100 point 12), the daemon's `wait.text` ("Planning waits for a new API key: save one in Settings." with **Save a new key** to `/setup`, or "Planning waits until 15:40 (your API key's limit) and starts by itself." with no button) and no Try again; or, when the latest brief added nothing new (`state: "nothing_new"`, w8f-journey W8e-left-42), the daemon's `note` alone ("Nothing new to plan: everything this brief asks for is already announced by ada's Forerunner."), no Try again and no card (before: "Planning failed: Claude's plan was missing its tasks." with Try again, which planned the same again; test `test/nothing-new-plan.test.tsx`); w8g-journey-tail (W8f-left-42): beside the sentence (`intake-note`) is **Close** (`intake-close`, `POST /projects/:id/intake/close`, `client.closeIntakeNote`), which the daemon records, so the line is gone on every tab and after a restart (the status's `closed`) until a later brief's own line, and a refusal shows under it (`intake-close-error`); before, it stood above every tab until the next brief; the banner reads the plan again whenever the store's copy of the project card changes (every `project.changed`), so a plan the daemon drafts by itself after a new key or at the reset follows without a reload; nothing without an intake or once it was answered. **Create a repository** (`CreateRepoDialog`, U-037, ADR 0097) shows for a project whose card has empty `repos`: name (from the project's), organization (empty: the token's account), Private; Preview runs `repo.create` through `POST /commands/execute` (`source: "ui"`) and shows the daemon's change card, Yes confirms it (`tap`, or this device for a public one), and the project reloads without the button; closing the dialog after Preview without Yes (×, Escape, Close) answers the card No (`POST /commands/:id/confirm {answer: "no"}`, not while Yes is being sent), so its Inbox card does not stay open (TM-8, leftovers7-tailmerge; tests `test/create-repo.test.tsx` and the real daemon's "leftovers7-tailmerge, wave 13"). **Start session** (`StartSessionDialog`, design §3.6, 2026-11-01): first what the session will do (`planSentence`: "This session runs "X" (about CHF 0.12) and continues with up to N more as they become ready (about CHF 0.80)", from the start check's `runnable` and `later`; d1109-oversize-start (D4): a task larger than the work budget the session takes after the work that fits (the check's `oversized`) ends it through the daemon's `oversizedPlanClause`, '..., then works on "X" with what is left.', alone 'This session works on "X" until its work budget is used.', and an amber note (`start-session-oversized-note` / `start-session-oversized`) shows the daemon's warning with Start on; each other task left out reads the daemon's `overBudget[].sentence` (a second larger task, too little left; a task that only does not fit after the others keeps W15-38's list form for several), and "Give the session a larger budget, or the task a smaller one." is gone; the stopped bar's Continue where it stopped starts a project whose only work is such a task; test `test/d1109-oversize.test.tsx`; the other tasks ready now are "and 2 more (about CHF 0.40)", then ", then continues with up to …" for `later`, later #48: a task ready now was one "as they become ready"; not shown while the check is `blocked`, where it contradicted the disabled Start under "Claude is not connected" or "Sessions are stopped"); the budget field filled in with the real default (the check's `sessionBudget`; sent only when changed), refused in words when 0, negative or above the check's `monthLeft` (`budgetProblem`); "Note for this session (optional)" sent as `note`, which reaches every brief and the review of the work done in that session (F24 merge fixup); Start disabled with the check's `blocked` sentence and its button (also when every ready task's credential waits, R-startcred: "Nothing can run yet. Waits for a new API key: save one in Settings." with Save a new key; the fake daemon's `credentialWaitNow` plays it, test `test/project.test.tsx` "with ready tasks whose only key is refused"; except a blocker with `startable` (TR-2: a credential's reset no Start kept a wait for, "Nothing can run until 09:30 (your API key's limit). Press Start and it runs then."), which keeps Start on, and the stopped bar's Continue where it stopped starts that project too; tests `test/project.test.tsx` and `test/shell-live.test.tsx` "leftovers7-tailrun, wave 13") (`resume`: Allow sessions again, `POST /kill/resume`; `link`: Open it, Open Tasks, Set up Docker, Connect Claude) when sessions are stopped, Claude is not connected or nothing can run; at most three blocker lines (a task stuck on a failed, cancelled or person-held one, in words: '"X" waits on "A", which failed, so it cannot run. Try "A" again, or change what it waits for on the Tasks tab.' (`waitsOnText`; later #69: "(failed)", "(draft)" in parentheses); the Docker wait; a task over the budget: "needs about X, more than this session's work budget of Y" only when the task alone is larger, several such tasks in one line (C-45: one line each said the same), else, live walk 2 B3, "(about X) may be left for next time: the tasks that run first take about Z of this session's work budget of Y" with Z the check's `ahead` for that task, C-45, every runnable task's sum from an older daemon; several tasks left out are one line too, "...: the tasks that run first take about Z ... to be sure they run." with Z the first one's `ahead`, and either list names at most three tasks, then "and N more" (`namesWithEstimates`, W15-38: the same long sentence was said once per task left out, and the "each need more than" line named every task)) then "and N more", and none of the tasks that only wait on this session's own work; after Start the person stays on the page: the notice says it started (or is queued) with **Open the session** and Close, and no second Start, plan sentence, budget or note (P7-16: an enabled Start stood beside "Started: …", and the start check read again still said "This session runs …" above fields nothing would use; test `test/polish-screens.test.tsx`); while a session runs the line under Start reads "Starts after the current session", never beside a blocker; while the agent drafts a plan (the check's `planning`, TR-12: a planning call holds the agent) the line in place of `planSentence` reads "Your agent is drafting a plan; this session starts once the plan is ready." (`PLANNING_WAIT_LINE`; W15-39: "once it is ready") and a queued Start's notice "Queued: your agent is drafting a plan. This one starts when the plan is ready.", with starts ahead "Queued: your agent is drafting a plan, and 1 other start waits before this one; ... This one starts after them, once the plan is ready." (W15-39: it fell back to "your agent is in another session"; test `test/project.test.tsx` "Start while a plan is drafted (TR-12)", `w15-words.test.tsx` "W15-39") (another project's session makes nothing here runnable, so a project with nothing to run stays refused while it runs, the daemon's `busyHere`, later #38; test `test/project.test.tsx` "while the agent is in another project's session"). Before that redesign: a budget and a reason; when it opens (and as the budget is typed) it reads the start check: with no ready task it says a session would end at once and how to give the agent work (Tasks tab, Mark ready on a draft, "add a task: …" in Chat; U-009), and names the plan from the brief only as it stands: waiting in the Inbox, being drafted, waiting for a Claude credential (the daemon's one sentence with its Save a new key link, U-078), or failed with the project page's Retry (U-046: it named a plan in the Inbox for every project); with ready tasks of which none can run it says so (`start-session-cannot-run`) and names each one waiting on another task, with that task's title and state and what to do when it is cancelled, failed or missing, and each one larger than the work budget, with its estimate and the budget; when some can run, the others are listed under "Not in this session" (`start-session-left-out`; U-040); the full-review tasks (tier 2+) that wait for the Docker sandbox are one line there (`start-session-sandbox`, U-079: their titles, what is wrong, the step from `waitingForSandbox`, "It waits; nothing fails and no retry is used." and a link to Settings → Sandbox (Docker)); a started session opens its live view, a queued or deferred start says so in the dialog (`startNotice`, U-003), with how many waiting starts come before it from the answer's `ahead` ("This one starts when that one ends." only when none does; waiting starts run in order, none replaced, U-043) | `GET /projects/:id` and the tab routes below; `GET /projects/:id/intake`, `POST /projects/:id/intake/retry`; `GET /projects/:id/start-check?budgetUsdMicro=`, `POST /sessions` |
| `/projects/:id/sessions` | Project: Sessions (d1109-sessions, [ADR 0116](../decisions/0116-a-project-lists-its-sessions.md); `project/SessionsTab.tsx`), first behind More ▾ (`PROJECT_TABS`: Sessions, Plan, Docs, Reviews, Costs, Data): the heading is the count ("14 sessions", never a total), the working session(s) on top in the daemon's working sentence with "CHF … so far" and how long so far (no Stop on the row), one row per session as two lines that opens `/sessions/:id` (the gist; then when (`formatClock`), how long (`durationWords`: "under a minute", "12 min", "1 h 5 min"), the task counts, how it ended, the CHF on which credential and how it started, each left out when empty; every word but the clock and the length is the daemon's), **Show older sessions** with the page's `next` cursor (appended), "Chat about this project: CHF 0.30." with **Open Chat** when above zero, and "No sessions yet. Each session is listed here with what it did and what it cost." when empty; it reads the list again when the project's card changes and on the working session's frames at most every 5 s; once older pages are on screen a re-read reads on down to the oldest row shown (50 a request) and keeps that page's cursor, so a session that ends meanwhile joins the top and drops, shifts or repeats no row, and reads run one after the other so a re-read and Show older never cross (review of d1109-sessions: the old first page's 20th row fell between the re-read first page and the older page) | `GET /projects/:id/sessions?before=&limit=` |
| `summary` tab | the cached one-screen summary with Read aloud (the daemon's voice provider reads it, `POST /projects/:id/speak`; the text being read is shown and Stop cancels it; the browser's speech is the fallback on 503); one **Note for the next session** box (design §3.4: the person types one note, which goes into the next session's briefs; no typed or prioritised queue form, later #40, polish-words); **Peers** (per agent: online, active claims with expiry, open PRs, last handoff done/in flight/blocked/next, files in flight); **Decisions** (`DecisionsSection`, design §3.4: "Q? A. (Robin, 1 Nov)" per answered question and for the plan the person approved, newest first, five with "All N decisions", then "Decision record: <title>" links to Docs; no options not chosen, no ids, no JSON) | `GET /projects/:id/summary`, `GET /projects/:id/queue`, `POST /projects/:id/queue`, `POST /queue/:id/dismiss` (served since U-004), `GET /projects/:id/peers`, `GET /projects/:id/decisions` |
| `plan` tab | milestone **timeline** (SVG: dated milestones on a time axis with today's tick, undated ones after), milestones with status, success criteria and their tasks, the task **dependency graph** (layered SVG, a task after everything it depends on); without a milestones route the timeline and the list are derived from the tasks and the card (the card's dated next milestone on the axis, the ids the tasks reference after it) behind a route-missing notice; today's tick comes from a `now` prop (wall clock by default, injected in tests); in **small-project mode** (spec B.6, the card's `smallProjectMode`) the tab shows instead the one milestone (the open one from the route, or the card's next milestone without it; milestones on file from before the mode are named, not hidden), the tasks as a **flat list** in the daemon's order with no grouping and no timeline, and the graph; every milestone the route served (never a derived one) has **Edit**: a dialog with name, target date, status and success criteria (one per line) with an **optional reason** (U-010; left empty, `DEFAULT_MILESTONE_REASON`, "Milestone edited in the app", is sent, since the daemon keeps a reason on every change), posted with the row's `version` (spec B.5; the daemon's refusal, a stale version or a bad date, stays in the dialog), and the reason of the last change is shown under the milestone | `GET /projects/:id/tasks`, `GET /projects/:id/milestones`, `POST /milestones/:id` |
| `tasks` tab | (W1, ADR 0127: a done, failed or cancelled task whose work is in the project's folder offers **Take this work out**, `display.takeOut.where: "folder"`, and once out **Put it back**, at once and with no dialog.) The Tasks tab (design §3.5, ADR 0102; `TasksTab.tsx`, `TaskDrawer.tsx`, `lib/task-actions.ts`). One row per task in the daemon's run order: the title (a button that opens the drawer), the review level in words ("Light review", `reviewLevelName` of `reviewLevelValue` with the specialist, so a deploy or a migration stored lower by an older daemon reads the full review it gets; never "tier 2") and priority ("High priority", U-041), the PR (`ExternalLink`), the status in words from the daemon's `display` (`displayOf`, design §2: Ready, Waiting for "X", Stuck, Waiting for Docker, Running with the agent's name and minutes, Being reviewed, Needs your answer, Paused by you, Failed: reason, Done (with a pull request: Merged, "Accepted · waiting for you to merge", or "Accepted · conflicts with main" with what to do in the drawer, W14-5), Cancelled; never a raw state or an id), who does it (`whoName`: the specialist in words, "writer" for `writer-marketing` (W15-43, `specialistName`; the column, its filter and the drawer's runs; never the registry's key), "You" for `person`, "Agent's choice"), the cost (`spent`, what Costs > By task shows for it, every ledger row of the task whatever project it names, W15-20, BA-9; `actual` from an older daemon) with what stops its runs on an open task (`TaskCap`, U-042, its words from `taskCapWords`: "each run stops at CHF 2.40 (the writer's limit)", the specialist named as the session log names it, `specialistName`, and none for Agent's choice, later #74; with a budget of its own, d1116-budget-all (BA-9, the owner's answer of 2026-11-16: the budget counts its work, the critic's reviews and any fixes, one figure, `actual` equal to `spent`), "of CHF 0.20 budget" while that figure is below the budget and "CHF 0.20 budget used up" once the daemon's `cap` is 0 or the figure reached the budget, never "CHF 0.00", with the tooltip `TASK_BUDGET_TITLE` "Its work, the critic's reviews and any fixes all count. The task pauses at this budget and keeps its work." (before: "CHF 0.11 of CHF 0.20 budget left" with a clause that left the reviews out); the drawer's header reads "... · spent CHF 0.13 of CHF 0.20 budget", and New task's and Edit's Budget hint `TASK_BUDGET_HINT` "Its work, the critic's reviews and any fixes count. Empty: each run stops at its specialist's limit."; tests: `test/tasks.test.tsx` "l3-money-screens, run L3" and "d1116-budget-all, run C", `test/real-daemon-*.test.ts` "l3-money-screens, run L3" and "d1116-budget-all, run C"; nothing on a done or cancelled one), the critic's call in words, and for a done task how it was checked from the view's `check` ("Reviewed" or "Reviewed and tried", ADR 0104; nothing for "Done: accepted without review"), with a line under it when the review that accepted it left points (`check.pointsLine`, `task-check-points`: "Accepted, with 2 points from the critic", F24, U-104; notes alone add no line). A stored tier 0 reads "Light review" (every task is reviewed) and no screen offers or shows "Checks only". The row's buttons are the status's actions (`actionsFor`: Make ready, Pause, Resume, Stop, Try again, Answer (to its card in the Inbox, `/inbox#card-<id>` from `display.blocker`, as Home's Answer; the drawer's Open beside each of its cards too; later #55's sibling, polish-words), Go ahead without, Redo, Take this work out (merged-actions: a done task whose `display.takeOut.state` is `offered`, a merged one; `TakeOutDialog` says "Opens a pull request that takes its changes out of main; you merge it." and names the done tasks that built on it, then `POST /tasks/:id/take-out`; the answer's sentence stands in the `task-moved` line with no Undo and no In Changes link (`Moved.inChanges` false: nothing of it is in Changes), a refusal stays in the dialog; the drawer then links the take-out pull request, `drawer-take-out`; a conflict's Inbox notice and Home's line read `"<title>" could not be taken out` whole, a ": " in the title included (the daemon's `takeOutNoticeCard`; the fake daemon files the same notice); test `test/tasks.test.tsx` "Take this work out"), Reopen, Cancel; Edit and Change what it waits for are in the drawer; a task only the person can do, `specialist: person`, offers Answer and Cancel only, never Go ahead without, and so does a task whose questions card was filed after the person went ahead without answering (`display.blocker.goAhead: false`, live L-3: going ahead again only ran the same ask; test: `inbox.test.tsx` "asked again after Go ahead without"); a task paused at a budget, `cardKind: "budget"`, "Paused at its budget" with "Continue or cancel in the Inbox." (its card offers Continue (CHF N more) and Cancel task, budget-resume; at this month's cap, the project's budget or the subscription's share only Cancel task and an Open Settings link; tests: `inbox.test.tsx` "a task paused at its budget", "a task paused at this month's cap"), and a task a run left waiting without asking anything, `cardKind: "cannot_run"`, "Needs your decision: it could not run", offer Answer, Edit and Cancel and never Resume, live walk 2 B2 and live walk 4; a task in review whose retry card waits, its review failed or a finding open, reads "Needs your decision" and offers Answer and Cancel: no review runs, so its Cancel dialog says nothing about its files, phase C review; a task waiting on its sign-off, `cardKind: "signoff"`, reads "Needs your sign-off" with "Its card is in the Inbox: accept the work, send it back, or cancel it." and offers Answer and Cancel, never Try again, C-21, polish-words); each has its one-line explanation (`actionExplain` of `ACTIONS`, per task: the row's title, the drawer's "What you can do" and the dialog say the same line, Cancel with what becomes of the work, P7-21) as its title and in its dialog: "Pause "X"?", the explanation (Cancel adds the tasks that wait on it: "2 tasks will be stuck: …", `stuckLine`; on a running, reviewed or paused task what happens to its work, `cancelWorkLine`: the daemon's `display.cancelWork` (`daemon/cancel-words.ts`, budget-resume), else the same words from the status: "Its run stops and its changes are removed; Undo restores them unless the files changed." (L-6; at most 100 characters after "Drops it.", W6-7), "Its run stops now; #7 stays open on GitHub: close it there if you do not want it." (ADR 0105; the pull request named with what to do, L3-github-10), "Its run stops now; what it wrote stays in your folder." (a project linked to the person's own folder, C-37, daemon only), "Its work so far is set aside unless a later task built on it; Undo brings it back." (a task paused at a budget, or a ready one holding the work of a paused run that changed files, `TaskDisplayContext.heldWork` from the session's `task.files`, P7-20; a ready one whose paused run wrote nothing says nothing about its work; test: `real-daemon-tasks.test.ts` "Cancel on a ready task holding its work so far"); nothing about its work when the daemon's `display.live` is false, a task being reviewed with no review going on in the app, L-7), "Note for the agent (optional): goes into the task's next brief.", then `POST /tasks/:id/action`. Mark failed, Send to review, Mark done and Needs me are gone. After every change one line and one Undo (`task-moved`; the line never says "Undo."), and In Changes; the Undo puts the task back as it was, the Inbox cards the action withdrew included, and re-reads the Inbox count for the header (`GET /inbox`; the undo route sends no `inbox.changed`). A task that changed meanwhile: the dialog says "This task changed: it is now Running." once, updates the row from the 409's `details.task` and offers only what the new status offers. The drawer (`?task=` in the address): status, what done looks like and the criteria, every action with its explanation beside it, what it waits for and what waits on it, its Inbox cards, its runs (`RunEntry`: who ran it, start, outcome, cost and **Open the session** (the run's `sessionId`); the drawer reads `GET /tasks/:id` again when the row's version or status moves and, while a run goes on, when the row's `spent` or the Tasks tab's polled latest run of the task (`latestRun`, its id and cost) moves, since each model call's cost reaches the task and its run without a new version (ADR 0112 point 6), so the run line follows the spend at the tab's pace (its 5 s poll and `project.changed`) with no Loading line and no new version for a Stop sent after it (L3-run-4: it kept the figure it read at open; tests: `test/tasks.test.tsx` and `test/real-daemon-budgets.test.ts` "l3-money-screens, run L3"); the report, cut to a few lines with **The whole report** behind it (`fullReport`); the files changed of that run, each a link to the Files tab on that file (`/projects/:id/files?path=`, encoded; a file gone since says so there), or for a repository project named with "in its pull request" (the work is on its branch, ADR 0106); the pages a research run read and those it could not ("Read: <title> (<address>)", "Not read: <address> (<why>)", `webSources`, ADR 0107, C-72); while the task runs, the newest work run's last five step lines from the session's live log (`LiveSteps`: `useSessionLog` and `taskStepsFromLog` of `lib/session-steps.ts`, the session page's `currentFromLog` too; later #46); the critic's run reads "Review by the critic" with no report of its own, from the view's `kind`, and a review stopped from outside "Review stopped" with who stopped it, "The review stopped before the critic decided: you stopped the session." (`reviewStopWords`, C-41; never "verdict"); tests: `test/tasks.test.tsx` "the task drawer's runs lead somewhere", `test/real-daemon-tasks.test.ts` "screens that lead somewhere"), the critic's review in a sentence with the open findings and a link to the whole review ("Reviewed" with "The critic read the work against what done looks like, as written above." (F24, U-104: before, "against each point above", which claimed more than the critic reads), or "Reviewed and tried" with a line when the review accepted the work: "it was opened as you would open it" for a page, "it was run as you would run it" for a command, "it was started and called as you would use it" for a server, "it was tried as you would use it" for more than one kind, from the tries' `kind`, `triedLine`, ADR 0110; and **See what was checked** (`ReviewEvidence`): the project's checks with the end of their output (and, for a check whose run wrote into the project's files, `evidence-wrote`: the daemon's sentence that counts them and every file with what became of it, "kite/events.js: content changed, put back as it was", none cut; U-104 part A, F24; test: `test/tasks.test.tsx` "a check whose run wrote into the project's files", `test/real-daemon-tasks.test.ts` "a project test that rewrites a file of the project"), each page tried with what a person would meet and its screenshots, read with `GET /tasks/:id/evidence?file=` only when opened, each command run with its sample input and output and each server started with its calls and replies (no screenshot), and what could not be run or tried and why; test: `test/tasks.test.tsx` "a command line tool and an API are tried too"; and under **Points from the critic** (`drawer-points`, F24, U-104) at most three of the points the accepting review left, the most serious first, then "and N more in the review" linking to the review (`review.points`, `review.pointsMore`); test: `test/tasks.test.tsx` "f24-accepted-notes"), the PR; Edit in place (title, what done looks like, criteria, review level with Docker's state (light, full, full and your sign-off; no light review for a deploy or a migration, `FULL_REVIEW_SPECIALISTS`; the select shows the stored level, a stored tier 0 as the light review, never below what the chosen specialist keeps, and Save sends what it shows: a level left as it is goes back as stored, a planner's tier 0 included, except a deploy or a migration below the full review, which is raised to it while the form says so, `edit-full-review-note`; test: `test/tasks.test.tsx` "Edit keeps a deploy at the full review"), priority, budget in CHF with a point or a comma, who does it, a note; `PUT /tasks/:id`). Change what it waits for (`DependencyPicker`: titles with their state in words, "not done yet: …", a warning when a failed task is ticked; a cancelled one is not offered; `POST /tasks/:id/dependencies`, logged with its Undo). New task: title, what done looks like, criteria, waits for, review level ("Light review: the critic reads the work and tries it here; nothing runs in Docker" (C-23, polish-words: the project's checks and the try run for a light review too) / "Full review: needs Docker, not running on this computer" from `GET /sandbox`, `reviewLevelChoices`; a note when a full level is picked without Docker; for a deploy or a migration only the full levels, the full review chosen and sent, and "A deploy keeps the full review and your sign-off." (`task-full-review-note`), phase C leftover C-2), who does it (`useWhoChoices`: Let the agent choose, the runnable specialists from `GET /settings/models?project=<id>`, "Me: ask me in the Inbox" = `specialist: person`; a chosen specialist's `runsOn` sentence, where it runs for this project and why, the plan card's words, U-078, shows under it as `task-who-note`, in place of its `limitation`; the words typed so far go with the request, `?title=&outcome=&criteria=`, asked again 400 ms after typing stops (`useDebounced`), so words that need the owner's decision show "Runs on your API key: only it can ask you questions while it works here." before Create, TR-11; tests `test/tasks.test.tsx` and `test/real-daemon-core.test.ts` "leftovers7-tailrun, wave 13"), priority Low/Medium/High, budget (`chfToMicro` takes "1,50"); answers the change with its Undo; the list reloads so the task sits at its place in the run order. Filters (status in words, who does it, a search over title and outcome, never ids) live in the address (`?status=&who=&q=`), so a reload and Back keep them; the project's tab links carry no query, so the tab also keeps the last filters per project for the window (`rememberedFilters`, keyed by the UI store) and puts them back when the person returns to the tab with none in the address. Live: the store's card of the project changes on every `project.changed` (the daemon sends one when a session moves a task), and the rows reload; while a task runs they are read every 5 s too | `GET /projects/:id/tasks`, `/runs`, `GET /tasks/:id`, `GET /tasks/:id/evidence`, `POST /projects/:id/tasks`, `POST /tasks/:id/action`, `PUT /tasks/:id`, `POST /tasks/:id/dependencies`, `POST /changes/:id/undo`, `GET /sandbox`, `GET /settings/models` The Critic column of a task with no "Reviewed" check says what is true (W15-42, `criticColumn`): "Not reviewed" for a task marked done without a review, nothing for a person's own task (the critic never reviews it), "Failed review" for a failed task the critic sent back, nothing for any other failed or cancelled task, nothing for a task not under review (Ready again after a Redo, a draft, a paused one: l4-selftasks-112 (c), live check 4 showed "accepted" beside a redone FAQ; test `test/tasks.test.tsx` "l4-selftasks-check, run L4"), never a raw "accepted". The drawer's list of the pages a research run read names each page once, in the order it was first read (`webSourcesOnce`, W15-54); a long page read in parts says where they started (F8: `offset` on the rows of `GET /tasks/:id`, `webPartsWords`: "Read: RFC 5545 (<address>) in 3 parts, from character 0, 12,000 and 24,000", or "... from character 24,000" for one part past the start), so a run that went on with a later part is not taken for one that read the page again; tests: `test/tasks.test.tsx` "F8: a page read in parts ...", `test/real-daemon-tasks.test.ts` "F8: GET /tasks/:id and the session log ...". A task paused at its budget whose run wrote nothing reads only "Drops it." for Cancel on its row, drawer and dialog: `cancelWorkLine` trusts the daemon's `display.cancelWork` (sent only when the run wrote something, `taskHeldWork`) and guesses the set-aside line from the card only for a row without the daemon's `display` (W15-56; test: `test/w15-words.test.tsx`, "w15-words, wave 15 run B"). |
| `docs` tab | the standard doc set with present/missing/drift state ("7 of 8 present", and "1 drifted" only when a doc drifted: no zero count, W15-40), size and date, and where each was read (the linked folder, the project folder, or this PC's copy of the repository); a doc that waits in one of Forerunner's docs pull requests (`DocView.pullRequest`) reads "in a pull request" with the daemon's note ("waiting in pull request #1: merge it to add it") and **Open pull request #1** (`ExternalLink`) instead of "missing" (ADR 0106); a document opens in a reader | `GET /projects/:id/docs`, `GET /projects/:id/docs/:path` (served since U-005) |
| `reviews` tab | design §3.5, §5: counts over the tasks' reviews (reviews, open findings counted once per task and finding and none for a done or cancelled task, average grade, results in words), the grade trend with the accept line, each task's review newest first (the grade in the verdict's colour, so a sent-back review is never green; the verdict in words; the task; the summary; findings with severity and "to fix" / "closed: the task is done" / "accepted as it is"), **Details** per review (review level in words, confidence, model, session log, the evidence the daemon keeps for a person), the session self-checks folded under "Session checks (N)", a result filter; `?review=<id>` (the task drawer's link) highlights that review and scrolls to it (`data-highlighted`) | `GET /projects/:id/reviews` |
| `costs` tab | totals, by model / specialist / task with accepted share and cost per accepted task, savings apart ("Savings (not spend)", `savingsLines`: a line that saved nothing is left out, and the box with it when no line is left; tokens no price covers read "63,793 tokens" alone, never "CHF 0.00" beside them; design §5 rule 5, L3-run-13; tests: `test/project.test.tsx` "l3-money-screens, run L3", the fake daemon's `state.costs`) | `GET /costs?projectId=` |
| `data` tab | registered datasets (name, kind, size, locator, sample, who), register by path or URI, remove (two clicks), import from github/zip/folder with the result in one line (`importSummary`: the repository and its migration branch with the default branch untouched, or the files and bytes and where they went, and the daemon's note) | `GET /projects/:id/data`, `POST /projects/:id/data`, `DELETE /data/:id`, `POST /projects/:id/data/import` (since U-006) |
| `chat` tab | the project's one conversation (design §3.9; `components/Conversation.tsx`, the same component Talk shows): the turns the daemon keeps, streaming, a reply's changes as plain sentences (a start the chat made links the session it started, "Open the session", from the action's `sessionId`, phase E; test: `chat.test.tsx` "a start the chat made links the session") with one **Undo** each (`canUndo` from the daemon), the change waiting for a yes as one card with Yes and No (one figure, once: the estimate shows only when the question names no CHF amount of its own; it stays while other lines are typed; once answered the read-back says "(you said yes)" or "(you said no)", from the daemon's `card`, and one never answered "(not answered; ask again if you still want it)"), a parser question's options as buttons, three example phrases under the input ("what is left?", "add a task: …", "stop after this task"), make-this-a-task under the person's own requests and questions only (not under a command that acted, a read-back's yes or no, or an undo) (the New task dialog prefilled from the line, status `ready`: U-016, ADR 0093); no first-token badge, cost chip or `task.create:` chip; a reply that ran `session.stop` or `session.resume` ("stop everything", "resume") re-reads `GET /health` so the header's stopped bar follows at once (before, only a reload showed it); without a Claude key the commands that need no model still run and any other line is answered with where the setup assistant is (U-047; the fake's `noModel` option answers the same way); "open <project>" in a project's Chat tab opens that project's Chat once the reply's `project.switch` is in (`OPEN_PROJECT_RE`, l4-chat-answers L4-chat-104; test: `active-project.test.tsx` "l4-chat-answers, run L4"), while "switch to <project>" keeps the tab and the daemon's reply says "This chat stays about <tab's project>." | `GET /projects/:id/conversation`, `POST /chat/stream`, `POST /changes/:id/undo`, `GET /health` |
| `/sessions/:id` | Live session view (design §3.7): title "<project> · session at HH:MM" ("<project> · planning at HH:MM" for a planning call, `SessionView.planning`; d1109-sessions), **All sessions** beside **Open the project** (to `/projects/:id/sessions`), **Tasks in this session** (`GET /sessions/:id/tasks`: each task it worked on as a link that opens the Tasks tab with its drawer, what happened there, "now: …" when that changed, the CHF this session spent on it; no section when it worked on none, read again when a task starts or ends there, when the session ends and, while it works, when its spend moves, at most once a second (`TASKS_READ_MS`), so the running task's CHF follows "Spent of this session's budget" instead of reading CHF 0.00 until the run returns) (never the id; 24 hours whatever the browser's language, `startedAtWords`, later #66: an en-US browser wrote "12:01 AM"), the stream badge in plain words (`streamWords`: "Live", "Updates every 5 s" while it polls with the stream's own sentence under it, "Connecting…"; none once the session ended, whose status says so; P7-4: "finished", "live", "polling every 5 s" or the raw mode), the status in words (`statusText`: "Working", "Ended: 1 task needs you", "Stopped by you", ...), the agent and Open the project; the current task with its specialist and its last eight step lines, read from the log as it streams (`currentFromLog` in `lib/session-steps.ts`, which the task drawer shares: `task.started`, `task.step`'s `text`, `task.finished`), steps and the spend bar (moved by the stream's `session.changed`); Stop after this task and Stop now (asks once) only while it runs, none once it ended; the log in person-level lines (the events whose `audience` is `person`), with one **Details** checkbox (`details-toggle`) for the `detail` events in their own words (the brief, memory, each tool step, notifications; every event has a line, `fallbackLine` for a type no sentence knows) and the level filters, and under it **Show the raw events** (`raw-toggle`, only while Details is on) for the event types, `#seq` and the raw payloads (run L3, live check 3, L3-run-12: Details showed "#47 critic.session_review" and JSON with ids and USD micro-units; `session.test.tsx` "l3-small, run L3", `e2e/session.spec.ts`); follow/auto-scroll. An empty log says "Waiting for the first event…" only while the session runs; an ended one says "Nothing to show here. Details has the internal steps." (or "Nothing to show here." with no line at all; later #86: the planning session, ended, read "Waiting for the first event…"). **Pull requests** (`pullRequestsFromLog`, ADR 0106): each PR a task of the session went to, from the `task.files` events' `prUrl` and `branch` with the task's title from its `task.started`: '"<title>" · pull request #N · branch <branch>' with **Open** (`ExternalLink`). The fake daemon's started session emits the runner's event types (`task.started`, `task.step`, `task.finished`). A warning, an escalation or an error keeps its tone by colour, a dot named in words for a screen reader (`LEVEL_WORDS`: "Worth a look", "Needs you", "Something went wrong"), never the raw level as text on the line (W15B-15). The status reads "Ended: 2 paused" or "Ended: 1 task needs you, 2 paused" for a session that left tasks paused at a budget (W15B-10, the daemon's `statusText`); a spend under a centime reads "less than CHF 0.01" in the cost column and the meter (W15-74) | `GET /sessions/:id`, `GET /sessions/:id/events` (JSON backlog, then SSE), `POST /sessions/:id/stop` |
| `/inbox` | Design §3.8 (2026-11-01): two lists, **Needs you (n)** (the open cards, blocking first, newest first; n is `needsYouCount`, every open card, which the header badge shows too) and **Updates** (the messages, one line each with who and when, read marking, Mark all read; the crash Update's **Continue**, `message-continue` with its line `message-continue-explain`, from the message's `action`, which opens the Start dialog with `continues` and marks the Update read (the read keeps the row's `action` until the next read of the Inbox; the daemon drops it once a later session of the project began), L4-money-207; test `inbox.test.tsx` "the crash Update offers Continue"), then **Answered (n)** collapsed (the answered or withdrawn cards `GET /inbox` lists after the open ones, each with its title and its `outcome` line). A card shows the daemon's words (`request-words.ts` through the view): its project and task as links (`Task: <title>` opens the drawer, `?task=`; U-073), its `title` (naming the task), its `body` (one or two sentences: the specialist's words, what waits on the task), its `lists` under the body (`request-list`: a label and its items one per line, whole; a paused run's "Where it stopped" and "Left to do", L3-research-2; test `inbox.test.tsx` "l3-handoff-checks, run L3"), its `choices` as buttons, each with its consequence line beside it (`option-explain`), the primary one blue, a destructive one red, one with `confirm` asked once in place (`choice-confirm`, "Yes, mark done anyway" / Back) before anything is sent, one with `input: "note"` sent with the optional "Note for the agent" field as `{ choice, note }`, one with `input: "text"` (Change the plan) opening a text box sent as `{ choice, text }`; `links` as link buttons (Set up Docker; **Save a new key** or **Save a new sign-in** on the one card of a credential Anthropic refused, U-078, which has no choices and no text box); `details` behind a closed Details; a text box ("Answer in your own words…") only when `reply` is `text`; no risk or kind badges, never the change card's JSON. After an answer the card is replaced by its Done line (`done-line`: "Done: Trying "X" again: a session started.", the answer's `outcome`) for as long as the page is open; a card with `followUp` (answers that came after their task finished) offers "Redo with these answers" in its Done line and its Answered entry (`FollowUp`: `GET /tasks/:id` for the version, then `POST /tasks/:id/action` with the follow-up's action and a note). An older daemon without the words: the `why`, the options, a text box on every card. Reloads when the install stream reports a count the page has not seen. An intake proposal (spec A.2, ADR 0055: a card whose `key` is `intake:<project>`) shows the plan once (`IntakeCard`, `intakeCardOf`, design §3.3): the tasks in order, each with who does it in words ("writer", never "writer-marketing", W15-43; "you: answer its questions" for a person task, "the agent chooses who"), about what it costs (CHF: the daemon's `planTasks[].estimateUsdMicro`, the figure the Start dialog will show once the task is written, else the plan's own; leftovers7-session, `inbox.test.tsx` "the plan card's figures"; "cost not known" for an agent task the plan gave no estimate; a person task has no cost), what it comes after, and " · Needs Docker" beside a full-review task while `GET /sandbox` is not ready (live 2026-11-01 the chip ran into the title in the text), and beside a task whose specialist this install cannot run as planned the daemon's `limitation` from `GET /settings/models` (" · Cannot read the web on this computer", or " · Searches the web but opens no page on a Claude subscription" with a subscription and no API key, C-64; `cannotRunHere`, ADR 0107; the plan's name read as the registry's), each a chip (`intake-task-cannot-run`), and, from the card's `planTasks` (`GET /inbox`, U-078 and C-68), under a task where it runs and why when the credential chooser has something to say (`intake-task-runs-on`: "Runs on your API key: only it can read web pages here." (since 'web-search' the key reads pages and searches; with the key alone nothing is said), "On your subscription this task's tests will not run: commands cannot run there."; it takes the limitation chip's place, one place per fact), under it the task's `note` when the daemon gives one (`intake-task-note`, W15B-07: 'Reads no website: this project's "only these websites" list is empty. Add websites in Settings, or Change the plan.'; test `inbox.test.tsx` "w15-tail, wave 15 run B"), then its `oversized` note when the task's figure alone is more than the project's session work budget (`intake-task-oversized`, d1109-oversize-start: "More than a session's work budget (CHF 4.00): it pauses with its work kept and asks you to continue."; test `d1109-oversize.test.tsx` OS-5) and beside a task whose specialist this install does not have the chip "No specialist here is named "X": this task will wait for you; change who does it after you approve"; the total and what it covers (`planTotalWords`, `lib/plan-card.ts`: "About CHF 1.04 for 2 of the 3 tasks the agent does; the other one has no estimate yet."), the sum of the figures the rows show, each cut to whole centimes (`rowsTotal` of `lib/money.ts`, A01), so they add up as read (W15-72: three rows of about CHF 0.44 totalled CHF 1.33), and the start line and the review's estimate say the same total (ADR 0008 point 5), "Less than CHF 0.01" when every row is under a centime; the decision in one or two sentences (`intakeDecisionLine`, which the real-daemon test reads off the daemon's own card, "l4-github-link, run L4" L4-github-104; `decisionLine`: the record's "Decision: " line, else the first item under its first decision or choice heading, else its first paragraph that is not a status line; `intake-decision-line`; none on a plan-only card) and the full record behind a closed "The full decision record" (`markdownAsText`, single emphasis such as "_pending_" as plain words; U-073); the other docs are scaffolded without being listed. Tests: `inbox.test.tsx` (the live plan card), `plan-card.test.ts` (the six live decision records of the runtime's `test/fixtures/intake-live1.json`). Questions only the person can answer (U-022, ADR 0095: a `decision` whose `key` is `person_questions:<task>`, `personQuestionsOf`; the prefix is checked against the runtime's) render as a form (`PersonQuestionsForm`) with one answer field per question and Send answers (its label and the line beside it, `send-answers-explain`, are the daemon's `submit`: "The task goes on with your answers; it runs at your next Start.", read when the card is shown, L4-money-202; test `inbox.test.tsx` "l4-starts-sessions, run L4"), which sends `{ answers: [{ question, answer }] }` without the blank ones (disabled until one is typed); each question and the form's context line read without the specialist's markdown (`withoutMarks`, `lib/plain-words.ts`: ticks, bold, emphasis, a list or heading marker; W15B-17, `w15-words.test.tsx`), while the answer sent keeps each question as it was asked; the specialist's words are the card's body; the choices are Go ahead without (a specialist's questions only, and not on a card asked again after the person went ahead without: the daemon's `choices` leave it out; on the person's own card the daemon and the fake refuse a typed "go ahead" with "This card needs your answers: type them, or Cancel task.", phase E) and Cancel task (confirmed, naming what will be stuck). A cloud runner vault unlock (spec S.12, ADR 0068: a `credential` request whose card is the runner's challenge, `unlockChallengeOf`) renders as the **unlock card** (`UnlockCard`) instead of the options and the free-text box: the runner, the project, when it was filed, the challenge's age and time left; Unlock once / Unlock and allow for 1, 8 or 24 h / Unlock and clear the window / Deny. The key never reaches the page: `daemonRunnerKeys(client)` asks the daemon, which holds the OS keyring, to wrap it (`POST /runner-unlock/wrap { requestId }`: the page names the request, the daemon reads the challenge from its store) and the page sends the wrapped answer as the request's answer; the window it set is recorded in browser storage (`runnerUnlockWindow.<human>`) only after the answer was accepted. While that window is open the next challenge is answered once, without a choice, with a notice, on whatever page is open: `RunnerAutoUnlock` in the `Shell` (not the inbox page) reads the inbox on mount, on every streamed blocking count and every minute while the window is open, and runs `useAutoUnlock`; the page and the shell share the window record through `desktopUnlockWindowStore` / `useUnlockWindow`, so a window set on a card applies at once. Without the key on this computer (`GET /runner-unlock/:runnerId/key`) or after the challenge expired, the card is read-only with the reason. `InboxPage` takes `runnerKeys`, `unlockWindows` and `now` props for tests. Polish-words (wave 13): a choice may carry `working`, one line the card shows while its answer is sent (`choice-working`; L-20: the plan card's Approve and start says "Writing the plan…", on a repository "Writing the plan and its docs pull request…", where the docs pull request takes about 7 s), and a one-task plan starts working on "it"; a project budget's card links Open Settings to `/settings#other-settings` (P7-19); a card title cut at its first sentence keeps a quoted task title whole (P7-26); the plan card says a runs-on line shared by several tasks once (P7-14, W15-86: 'On your subscription the tests of "Build the page" and "Add the script" will not run: commands cannot run there.', under the first of them, naming up to three tasks, then "and N more"). | `GET /inbox?humanId=`, `POST /requests/:id/answer`, `POST /messages/:id/read`, `GET /runner-unlock/:runnerId/key`, `POST /runner-unlock/wrap` |
| `/memory` | one view per principal agent (the human's own first, then the peers' as listed-but-not-readable), the critic, shared lessons, each with active and pinned counts; search (debounced); per lesson: pin, tags, confidence, uses, last used, source, project, file; edit text and tags, delete (two clicks); Share (spec G.6: proposes the lesson for every project; shown for an active lesson that is not shared already, `canShare`: neither a global shared lesson nor a project copy of one accepted from an offer, whose `source` names its `promotion` origin, the rows the daemon refuses too; the row then says the critic reviews it at the next session end and gains the `general` tag); "Shared across projects": the proposals waiting for the critic and the offers of promoted lessons to the human's other projects (open first: Accept for that project / Dismiss, applied at once; decided ones with their outcome; its own route-missing notice when the daemon lacks the offers route); consolidation proposals with merged/contradictions/retired and "Run now" (its own route-missing notice, under the Consolidation heading, when the daemon lacks the consolidation routes) | `GET /memory/scopes`, `GET /memory?scope=&agentId=&q=`, `PUT /memory/lessons/:id`, `POST /memory/lessons/:id/pin`, `DELETE /memory/lessons/:id`, `POST /memory/lessons/:id/propose`, `GET /memory/promotions`, `GET /memory/offers`, `POST /memory/offers/:id/answer`, `GET /memory/consolidation`, `POST /memory/consolidation/run` |
| `/extensions` | grouped by kind (connectors and MCP servers, skills, specialists, capabilities, model providers): name, version, status, connected, cost, description, permissions summary with the full list behind details; On/Off switch; Remove (two clicks); pending rows show the review (stage, risk, summary, tools, requested permissions, and "also in the inbox" or, for a row confirmed here, "confirmed here with Approve, not in the inbox") with Approve/Deny; Add dialog: catalog with search and kind filter, or an MCP server URL; **Add on a catalog entry** (U-026, ADR 0096) posts `{ catalogId, confirmIn: "panel" }` and opens the confirmation in the panel (`grant-dialog`) with the change card (`GrantCard`: the step, the risk, the summary, every tool with its class and risk, the tools, action classes, domains, paths, secrets and scopes) and a note that a high-risk grant is confirmed on a paired device, this PC counting as one, and that Cancel adds nothing; **Confirm on this device** posts `POST /extensions/:id/approve { answer: "device", deviceId: /me.desktopDeviceId }` (no id when `/me` names none), shows a refusal in the dialog with the daemon's reason, shows the card again with the tools found after a discovery step ("Start it once on this device"), and closes with "<name> is added and enabled."; **Cancel** (or closing the dialog) posts `/deny` and says "Cancelled: <name> was not added."; Approve on any pending row opens the same dialog (Cancel there only closes it); an add from a URL still waits in the Inbox; the capabilities group opens with a line pointing to **Settings → Voice** (U-023: local voice and the providers in force live there) and saying a cloud voice capability is used instead while it is on; the model providers group says the model and its key are set in the setup and lists no switch; a row another screen owns (`managedIn: "email"`, an agent's email settings row, U-075) has no switch and no Remove but a link "set on the Email page" to `/settings/capabilities/email`; every cloud voice row carries a badge (in force for STT/TTS when the pick is any provider the row stands for; preferred but not in force with the registry's reason; or not in force with the daemon's reason: switched off, key not granted or without a value, another row preferred, an override); a daemon without the voice route shows no badge; reloads (list and voice status) on every `extension.changed` frame, after every toggle and after a removal; a row whose permissions name a cloud voice key (`deepgram_api_key`, `cartesia_api_key`, `elevenlabs_api_key`) has a key box (`SecretValueField`, U-054: a password field with Save or Replace, `POST /secrets/store { name, value }`, emptied after sending, "Saved in this computer's credential store as <name>." or whether one is saved from `GET /secrets/store`; the daemon's refusal as a banner) | `GET /extensions`, `GET /extensions/catalog`, `POST /extensions` (201 or 202; `confirmIn: "panel"` from Add), `POST /extensions/:id/toggle`, `/approve` (with the device answer), `/deny`, `DELETE /extensions/:id`, `GET /voice/status`, `GET /me`, `GET /secrets/store`, `POST /secrets/store` |
| `/changes` | the change log newest first: where it came from in words (`sourceWords`: "In the app" for a click or the palette, "Chat", "Voice", "Email"; never the stored `ui`, and no stored scope badge, W15-48), project (W15-36: its name from the view's `projectName`, else the store; a removed project, `projectRemoved`, reads "X (removed)" as plain text with no link, which opened it as a live project; never the project's id, and no project when no name is known), what Undo can do from the view (`undoBadge`: "Can be undone" only when the view's `undoable` says it would work, "Undone", "Reverted", else "Cannot be undone"; never the stored `undo_state`, later #36; no badge on a row that is itself an Undo, whose "Cannot be undone" with no reason read like a refusal), who asked (the view's `humanName`, else "another person"; an agent's `agentName`, else "the agent"; never an id) and when, the sentence without "Undo." as text (`withoutUndoWord`, design §5 rule 6), "Said: …" only for words a person said (sources chat, voice and email; a click in the app or the palette carries the button's words and shows none, later #90), revert time, no command name, no "before / after" and no JSON (W15-48: the row ended in "task.transition · before / after" over the stored commands and before and after; the sentence says what changed, the API keeps the rest; test `test/w15-chat.test.tsx`), Undo while undoable, else "Cannot be undone now: <why>." (a session start whose session ended says so, `CommandLoop.undoBlocked`); project filter and "Only what can be undone". An Undo that waits for a yes shows its one question (the read-back, the same words as its Inbox card: "Put web pages research may read for Reading rules back to any public website? …") with Yes and No, without the change card's rows (W15-34; test `test/w15-chat.test.tsx`). A refused command reads "Not done: <reason>." (`refusedWords` in `ChangeCardDialog.tsx`; before "Refused (validation): …"). Tests: `test/changes.test.tsx`, `e2e/changes.spec.ts`, `test/real-daemon-tasks.test.ts` "screens that lead somewhere" | `GET /changes?projectId=&undoable=`, `POST /changes/:id/undo` |
| `/performance` | per mode (spec D.7, D.19): target (first token / first audio / total / by task), the effort in force (`effortLabel`: the effort, the table's when the project's offset moved it, and the effort a risky task raises it to, e.g. "medium; high from risk tier 2"; the title says whether the offset reaches the mode and the registry `max_effort` it is held at), samples, first-token p50/p90 and total p50/p90 by nearest rank, within-target share, a bar of the p90 against the target (met/missed in words), the last measurement; the window (`performance-days`: last 1, 7, 30 or 90 days, sent as `?days=`; the line under the title names the window and the project's offset); recent measurements with their source (run, chat, voice); a daemon failure is an error with a retry (the route is served, so no "route not available" state); estimate accuracy (overall and per specialist and kind); project filter; "Audit log" with a format select (JSON lines / CSV) and **Export audit log** (spec S.9): fetches the daemon's file through `client.auditExport`, saves it under the daemon's name with `saveTextFile` (`src/lib/download.ts`: a Blob behind an object URL on a hidden anchor, clicked once) and reports `Exported N rows to <file>`; says so when the browser cannot save files or the daemon lacks the route, pointing at `fr audit export` | `GET /performance?projectId=&days=`, `GET /costs/estimates`, `GET /audit/export?format=` |
| `/updates` | app: running and installed version, channel, state, the available release with changelog, size and "Update and restart", previous version with "Roll back and restart", last rollback, rejected releases, last error; connector updates (installed vs available); model updates; model watch: latest report with recommendations to adopt/ignore/remind, "Run now" (the free check: `POST /model-watch/run` with no body makes no paid eval, ADR 0089), and, when the report withheld its paid evals (`evals_deferred`), a line saying so (only Run evaluations or the opt-in runs them; Adopt applies the price rows only) and **Run evaluations** (`model-watch-evaluate`, answers `evaluate`), recent reports. **Ask first (U-076;
| `/settings` | Settings opens on **Basics** (design §6; review of fix/progress-navigation: the page was one long list with read-only rows, risk badges and USD texts beside the monthly cap): **Your name** (`YourNameSection`: the name on `/me`, Save posts the setup assistant's `POST /setup/profile { name }`, which writes the human row, shows "Saved. Forerunner calls you <name>." and re-reads `/me`), **Your agent**, **Accounts and keys** (`AccountsSection`: "Claude: connected (API key)" / "(subscription)" from `/me.provider` and `GET /setup`'s credentials, or "Claude: not connected" with **Connect Claude**; "GitHub: connected" / "not connected"; Open the setup assistant), **Money, autonomy and quiet hours** (`BASIC_SETTING_KEYS` in this order: each project's budget per session, the monthly cap, the default autonomy by name, quiet hours; one row each with the value in words, Change and one line saying what it does) and the **Sandbox (Docker)** card. Everything else is under **Advanced**, a `<details>` collapsed by default whose summary names what it holds (opened at once when the address's `#hash` names a section inside it): the subscription allowance, which Claude credential is used first, appearance, shortcuts, the daemon connection, Devices, Sources, fast mode, models, Voice, the desktop allowlist, Capabilities and **Other settings** (the table of the remaining rows by scope, without a risk column). Only rows a command changes are listed (`changeableSettings`, validation rule 7): language, the review reserve, the model provider and the registry directory changed nothing and are gone. Autonomy is chosen by name everywhere (`AUTONOMY_OPTIONS` from `AUTONOMY_LEVELS` in `lib/plain-words.ts`: "Standard: routine, reversible actions run; the rest asks you"), for the default and for each project's level (a select, no longer a number from 0 to 4). The sections in order before that change: **Your agent** (U-025; `AgentNameSection.tsx`): the name of the signed-in human's principal agent (`ownPrincipal`: the human's principal on `/agents`), editable with **Save**, which is disabled while the field is blank or holds the current name; Save posts `POST /agents/:id/rename { name }` as typed (the daemon trims, checks and answers the agent), shows "Saved. Your agent is now called <name>." and re-reads `/me` and `/agents` (`refreshIdentity`), so every place that names the agent follows; the daemon's refusal (another of the human's agents has the name, case-insensitively; empty, over 60 characters, a control character) shows as an `ErrorBanner` in its words with the field kept, and a daemon without the route shows the route-missing state; then **Accounts and keys** (a link to the setup assistant, `/setup`), **Claude subscription allowance** (U-052; `PlanAllowanceSection.tsx`: the allowance in CHF a month from `GET /settings/plan-allowance`, "(the default)" while unset, in CHF only (the USD it is stored in is never shown, design §5 rule 7); a CHF field and Save, disabled while empty or not a positive amount, posting `POST /settings/plan-allowance { chfMonthly }` and showing "Saved. Subscription work stops at 95% of CHF … a month, from the next task on."; a note when no subscription token is saved; locked with the reason while `FORERUNNER_PLAN_USD_MONTHLY` decides), **Claude: which to use first** (U-078, ADR 0100; `BillingOrderSection.tsx`: the person's Claude credentials from `GET /settings/billing-order` in the order calls use them (a research task uses the API key first when one is saved, which the text above the list says, C-64), numbered, each with how it is used ("Through Claude Code" or "Straight to the API: promotional credits apply"), whether it can be used now ("Can be used now", "Not now: this month's allowance is reached", "Not now: its monthly cap is reached", "Resting until <time> (its usage limit); waiting work starts by itself then" (`formatClock`: "04:36" today, "4 Nov, 04:36" another day, P7-9), "Refused: Anthropic did not accept this key. Save a new one under Accounts and keys" (U-078: the source's refused mark; "this sign-in" for the subscription), "Not now: no key is saved" / "no subscription token is saved", "Turned off") and what it spent this month (the subscription's share of its allowance, a key in CHF, of its cap when it has one); **Move up** / **Move down** (labelled "Move <name> up/down", disabled at the ends) post `POST /settings/billing-order { order }` with the swapped order and show "Saved: the API key, then the Claude subscription. It is in Changes, where you can undo it."; while no order is chosen a line says what the defaults are; the route-missing state for either route), theme override, daemon connection status (with links to Updates and Extensions), the **Devices** section (spec R.2; `DevicesSection.tsx`: **Pair a phone** asks the daemon for a pairing and shows the QR of its `fr://pair?u=&c=&h=` link (`QrCode`, uqr, ECC M, quiet zone of 4), the code in two groups (`K7QX-2MPA`), the service URL, the link as selectable text and the expiry counting down through the section's `UiClock`; once expired the QR and code are gone and **Start a new pairing** asks again; while the code is live the list is re-read every `pollMs` (3 s), and when a device the list did not have at the start appears the panel closes with "<name> is paired and listed below"; a service URL on a loopback host (`isLoopbackUrl`: `localhost`, `127.0.0.0/8`, `::1`) gets a warning that a phone cannot reach it and what to set; Done closes the panel and reloads the list; the devices newest pairing first with name, kind and platform, paired at, last seen, this install marked "this device" and without Revoke; the revoked ones under a collapsed "Revoked (n)"; **Revoke** opens a confirmation that says the revocation is immediate, then the device leaves the list at once with "<name> is revoked; n session(s) ended" (or, when the daemon revoked the row in the shared store because the service failed, "<name> is revoked in the shared store (the state service failed: …); its next request is refused") and the list reloads; a failure stays in the dialog and the device stays listed; a daemon without a state service (or without its admin token) answers `pairingAvailable: false` with `pairingSetup` (U-055) and the section shows the plain steps still missing (`PairingSetupSteps.tsx`: run the shared state service and choose its admin token; the address as the `FORERUNNER_STATE_API_URL` environment variable, explained as a setting of the user account with where to add it on Windows and to quit and reopen Forerunner, or "✓ This PC uses the state service at …"; the admin token pasted in a `SecretValueField` stored as `state_api_admin`; the setup guide's section linked from `pairingSetup.guideUrl`) with the button disabled; a 503 from the pairing route is a banner with Retry; a daemon without the routes shows the route-missing state for `GET /devices`, or for `POST /devices/pairing` alone, ADR 0037), the **Sources** section (spec A.4: connected GitHub orgs, accounts, repositories and local folders with their last scan's counts; connect one by kind, locator, display name and, for a GitHub kind, the token's vault reference, sent to the daemon as typed and refused there when it is not a `secret:` reference, so a pasted value is never stored; a repository URL on another git host is refused the same way; Scan or Rescan, Candidates, Remove with a confirmation that says projects stay; each candidate with its status, the existing-install mark, a link to the project it is or duplicates, and Create project on a proposal, which refreshes the project list; a daemon without the route shows a note), a **Models per agent and specialist** section (spec D.4, ADR 0072; `ModelSettingsSection.tsx`): one row per mode of the principal agent (planning, chat), the critic's review modes (read-only, labelled "Critic · light review" and "Critic · full review" with the note that the review sets its model; no tier number, ADR 0104) and one per runnable specialist, columns Model (rung and the provider's model id; the daemon sends the rung that runs, so an agent mode set above the default ceiling shows Opus), Effort, Max tokens, Speed mode, Timeout (min) and **Temperature only when the daemon says the provider accepts one** (`provider.acceptsTemperature`; otherwise no column and the line says none is sent); each value shows its source (`effort table`, `registry file`, or a `set` badge whose title names the default it replaces); a click opens the shared change dialog (`SettingChangeDialog`, a select for rung, effort and speed with a "default (…)" entry, a specialist's efforts only up to its `max_effort`, a text input for the numbers with their range, "default" to clear) that runs `model.settings.set`; a daemon without the route shows the route-missing state, a malformed `model_config` the daemon's reason, a **Capabilities** section linking to Email (the browser and desktop control are switched in Extensions), the **Voice** card (ADR 0090; `VoiceSettingsCard.tsx`: the voice profile in force with the devices its check verified and a warning with the reason when the CPU stands in for a failed GPU check, the GPU found, the voice folder ("Installed in" or "Installs into" `folder`, with `folderNote` when it is the data folder because the install folder cannot be written; U-011), every profile with its disk size, download and trade-off, "recommended here" for the detected one; a switch is confirmed first (it names the download and the `fr voice install` command), then `POST /voice/install` and the job's progress read from `GET /voice/install/events` over fetch with the bearer header (`api/voice-install.ts`): a bar per download and the last messages; the card reloads when the job ends, re-attaches to a job still running when the page opens, and opens the stream again from the last event it has when it ends or fails while the job runs, with a backoff from 0.5 s to 10 s and the error cleared when events arrive again; **Cancel** while it runs calls `POST /voice/install/cancel`; under the profiles, **Voice providers in force** (spec O.4, U-023; moved from Extensions): the STT and TTS pair the next voice session uses with kind and reason, available or the reason it is not, and a note that local voice is used unless a cloud voice extension is on in Extensions (a link), that a cloud one needs its key, that a change applies at the next session and that `FORERUNNER_VOICE_STT` / `_TTS` override both; re-read on every `extension.changed` frame and when an install ends; a daemon without `GET /voice/status` shows nothing there), the **Sandbox (Docker)** card (U-079, ADR 0101; `SandboxSettingsCard.tsx`, `id="sandbox"`): a badge for the state (Docker not installed, Docker not running, Windows containers, not downloaded, downloading, ready), why the sandbox exists (full-review tasks run their tests and builds in it, isolated from the computer, so the critic sees real results; they wait until it is ready), the daemon's headline and numbered steps for the state (`sandboxWords`, the same words as the summary and the Start dialog), a **Get Docker Desktop** link when it is not installed (not on Linux), how many full-review tasks wait, the image (with "about N MB to download" from the registry) and the engine with what the check saw; **Download the sandbox (about N MB)** when only the image is missing and it can be pulled (a source checkout's `forerunner-runner:local` shows the `docker build` command instead) posts `POST /sandbox/pull` and follows `GET /sandbox/pull/events` over fetch with the bearer header (`api/sandbox.ts`, `followSandboxPull`): a bar with "n of m parts" and the last lines, then the card re-reads `GET /sandbox` until the state leaves "pulling" (U-106, F3 of the real project: one read when the stream ended said "pulling" 150 ms before the daemon published "ready", and the card kept "downloading", the bar and a disabled Check again until the person left Settings; the daemon now publishes before it ends the stream, sandbox.md): again after 0.25 s doubling to 4 s (`statusRereadDelay`), at most 8 more reads (about 20 s), then "The download has ended, but the sandbox still shows as downloading: click Check again." (`sandbox-still-pulling`); a download still running stops the reads: a new one is followed by the attach, and the same one (its stream dropped) is followed again from the last entry the card has, after 0.25 s doubling to 4 s (join review of U-106; before, the attach skipped a download it had followed and the card stopped getting progress), and following it again clears the dropped stream's error (a connection reset shows its error under the card until then; before, "network error" stayed under a card that had followed again and said ready; test "U-106: the stream drops with an error ...", the fake daemon's `sandboxDropFirstStream: "with an error"`); a download already running when the page opens (a session started it), or one the daemon is still re-checking (the state "pulling" with the download done: its stream stays open until the state after it is published; before, the card attached only to a running download and kept "downloading"), is followed the same way (tests `settings-sandbox.test.tsx` "U-106: Settings opened during the re-check ..." and "U-106: the stream drops ...", with the fake daemon's `sandboxRecheckingAfterPull` and `sandboxDropFirstStream`; the real daemon's window in `real-daemon-core.test.ts` "Settings opened during the re-check ..."); **Check again** posts `POST /sandbox/check` and shows the fresh state, and is disabled only while the card follows a download (before U-106: while the state said "pulling", so a stale "pulling" left it disabled for good; tests `settings-sandbox.test.tsx` "U-106: ...", with the fake daemon's `sandboxStaleReadsAfterPull`); a daemon without the route shows the route-missing state), every setting grouped by scope with the scope badge; rows that map to a command have Change: a dialog with the current value (a three-stop slider, speed / balanced / quality, for a project's speed-versus-quality row, spec D.16), the change card from the daemon, Yes/No (a tap; a high-risk card asks this paired device), the sentence with Undo, a link to Changes. Money rows (`project.budget`, the monthly cap, the budget per session) are `inputType: "money"`: a text field with `inputMode="decimal"` read by `chfToMicro` (`asChf`), so any amount with a point or a comma goes (150.40, 1,50), not only the number input's steps of 0.50 or 1; negatives are refused in words (`moneyProblem`), and 0 by what it means there (`SettingCommand.zero`, later #43; design §6): a project's budget takes it ("0 means no budget: only the monthly cap limits it." in the field's hint; the row reads "no budget"; `budget.set` stores 0, which the caps hook reads as no project cap), the monthly cap refuses it with why and what to do ("The monthly cap must be more than CHF 0.00: it is the limit that stops all spending, so it cannot be turned off. Enter the most you want to spend in a month."; W15-45; the owner's question in U-074, built as recommended) and so does the budget per session ("The budget per session must be more than CHF 0.00: a session plans its work within it. Enter the most a session may spend.", the daemon's `ZERO_REFUSED.session`; W15B-16). Every amount refusal says CHF with its decimals: "The amount must be CHF 0.00 or more.", "The amount must be more than CHF 0.00." (`moneyProblem`) and the Start dialog's "The budget must be more than CHF 0.00." (`budgetProblem`; W15B-16). The fake daemon's budget.set sentences are the daemon's ("Lowered the monthly cap from CHF 150.00 to CHF 3.00.", "Raised the session budget for Atlas from CHF 5.00 to CHF 8.00."), and a yes/no setting reads on and off there as in the daemon (W15B-16, `w15-words.test.tsx` beside `real-daemon-core.test.ts`). The monthly calibration's and the handover test's run cap is typed in CHF ("Budget for the run (CHF)", the daemon's `budget_chf` beside the stored `budget_usd`, sent back as `budget_usd` at the same rate; later #38: "up to USD 10"; with no cap set the daemon sends the job's default CHF 8.00 or CHF 4.00 and its USD at the day's rate, and `runChfInitial(value, defaultChf)` opens at that CHF, w8j-carried-rest W8j-chf-jobdefaults, test settings.test.tsx "opens the monthly jobs' dialogs at the default CHF the daemon sends"). A change card's value is the value in words; what it changes is the read-back under it (P7-10). Closing the change dialog while its change waits for a Yes (x, Escape, Cancel) answers it `no` (`POST /commands/:id/confirm {answer: "no"}`), so no card is left in the Inbox. **When my first choice runs out mid-session** (U-078, `human.mid_session_limit`) is a row in Other settings: a select between "Wait for its reset; the tasks start by themselves" (the default) and "Use the other one at once (may cost money)" (`MID_SESSION_LIMITS` in `SettingsFields.tsx`), sent as `settings.set mid_session_limit`; the daemon asks a yes for the second. **Code tasks that need commands** (U-078, `human.code_commands`, the credential chooser) is the row after it: "My first choice anyway (on a subscription their tests do not run)" (the default) or "The API key (runs their tests; costs money)" (`CODE_COMMANDS`), sent as `settings.set code_commands`, a yes for the second. **Claude: which to use first** (`BillingOrderSection.tsx`) says the person's order decides and that a task goes to another credential only when the first cannot do it properly, and ends with **What each can do here** (`AbilityTable`, `credential-table`: one row per need and one column per credential, the daemon's words from `GET /settings/models` `credentials`, "(not saved)" beside a credential that is not saved); with no credential saved while the daemon answers with the model it was started with (`startedWith`), it says so instead of only "No Claude credential is saved yet". **Accounts and keys** does not say "connected" through a key or sign-in Anthropic refused (`GET /settings/billing-order` `blocked: refused`): it names the refusal with **Save a new key** or **Save a new sign-in** (`account-claude-refused`, to `/setup`). A project on a host repository has a **Who merges accepted work** row in Other settings (merge-in-app, the owner's decision of 2026-11-02; `MERGE_MODES` in `SettingsFields.tsx`): "You press Merge" (the default) or "Merge automatically after review", sent as `settings.set merge_mode` with the project; the second asks a yes and its card says what it means (merges under the person's GitHub name, a comment on a merged pull request starts nothing, a main that goes online by itself puts every accepted task live); the Other settings block has `id="other-settings"`, so the Overview's Change opens Advanced there. It also has a **Status issue on GitHub** row in Other settings (w8-status-write, ADR 0122; on unless turned off; not for a project linked to a folder on this computer; a together project has it too): its description says what the switch does, where the status is now ("Status on GitHub: issue #12 (pinned)", or why it stays in the app) and, on a public repository, "Everyone who can see this repository can read it." (`statusIssueRowWords`); Change → Off sends `settings.set status_issue` false with the project and the dialog shows the daemon's sentence; the fake daemon lists the same row with the same words (seed `state.statusIssue[projectId] = { sentence, docsNote, public }`) and card (`STATUS_ISSUE_EFFECT`) (`settings-all.test.tsx`). The Status pull request row went (amendment 2). And a **Push unfinished work to GitHub** row (on/off, budget-resume, `push_unfinished_work`, off by default; only for a project on a host repository): Change → On sends `settings.set push_unfinished_work` with the project. Every project has a **Web pages research may read** row ('sites', `project.web_access`): its control is `WebAccessInput.tsx` (`inputType: "sites"`): Any public website or Only these websites, the two lists one site per line, and under them what will be saved (`cleanSiteList` from `@forerunner/runtime/wiring/web-access`, the daemon's own clean-up): "Saved as: only example.com" (every site, never "and N more", P7-32), each changed entry ("https://www.example.com/page becomes example.com") and each refused one in red ("Not taken: 192.168.1.1 is an IP address: name the website instead."); Preview and apply stays off while an entry is refused or "only" has no site; sent as `settings.set web_access` with the cleaned value; a narrowing is done at once, a widening asks a yes, read back as "Research reads any public website, on the API key and on the subscription." with "except the ones listed" only when a never list is set (l3-chat-claims, L3-run-9; the fake daemon words it as `webAccessEffect` does; test `test/web-access.test.tsx` "widening ... asks a yes first"). The Overview shows the same rule as one line, `ResearchReads` in `SummaryTab.tsx` ("Research reads: any public website · Change", the card's `researchReads`), whose Change opens this dialog for the project's row (`commandForSetting`, `SettingChangeDialog`) and shows the new line after it (`researchReadsLine`) until the card says something new: a later change made elsewhere (in chat) shows at once (R-researchreads; test `test/project-overview.test.tsx` "the Overview's 'Research reads:' line follows the project"). The research words in **Claude: which to use first** no longer name research as an exception (both credentials read pages, 'sites'). | `GET /me`, `GET /setup`, `POST /setup/profile`, `GET /agents`, `POST /agents/:id/rename`, `GET /settings/plan-allowance`, `POST /settings/plan-allowance`, `GET /settings/billing-order`, `POST /settings/billing-order`, `GET /settings`, `GET /settings/models`, `POST /commands/execute`, `POST /commands/:id/confirm`, `POST /changes/:id/undo`, `GET /devices`, `POST /devices/pairing`, `POST /devices/:id/revoke`, `GET /voice/install`, `POST /voice/install`, `GET /voice/install/events`, `GET /voice/status`, `GET /sandbox`, `POST /sandbox/check`, `POST /sandbox/pull`, `GET /sandbox/pull/events` |
| `/setup` | The setup assistant (ADR 0092; `SetupPage.tsx`): Welcome (name and time zone, the browser's zone when the daemon says UTC), Claude (API key or Claude subscription, with "Get an API key" to the Claude Console), GitHub ("Create a token on GitHub" opens GitHub's form with the permissions filled in; the permissions listed under details), Done (what is connected, where the Docker sandbox stands, the caps) with **Start using Forerunner**; the sandbox line (U-106, F1 of the real project: fixed text said "For safer coding tasks, install Docker Desktop; Forerunner works without it." while Docker ran on that Linux computer and only the image was missing, and full-review tasks wait rather than run without it) asks `POST /sandbox/check` when the step shows (Settings' Check again: the card's source, looked at afresh, since Docker may have been started during setup): a list item "✓ The Docker sandbox is ready." or "✗ The Docker sandbox is not ready yet.", and while not ready `setupSandboxWords` (`setup-done-sandbox`): the daemon's headline, "Full-review tasks run their tests and builds in the Docker sandbox; until it is ready they wait, and other tasks run without it.", and "Next: " with `sandboxNextStep` (the Start dialog's and the Inbox notice's words: Docker Desktop on Windows and macOS, Docker or Podman on Linux) and the download size for a missing image after the button's name ("click Download the sandbox (about 637 MB) in Settings → Sandbox (Docker)", never two brackets in a row), plus **Get Docker Desktop** when it is not installed (not on Linux), and the Start dialog's link **Open Settings → Sandbox (Docker)** (`/settings#sandbox`; join review of U-106: clicking it posts `/setup/finish`, with or without a first key, as **Start using Forerunner** does, since the person reached the last step; before, only a first key's `restartNeeded` sent it on unmount, so with no new key the assistant opened again at the next start; test "the link ... with no new key finishes the assistant ..."); nothing while the read is pending or failed; no Download button here, because Finish restarts the background service after a first key (`restartNeeded`) and the restarted service knows nothing of a download the earlier one started (no progress, no result; the card would say "not downloaded" while it may still run) (tests: `setup-assistant.test.tsx` "U-106: the Done step says where the Docker sandbox stands", `real-daemon-setup-cap.test.ts` "U-106: ..." against the real daemon); the caps sentence (`setupSpendingWords`, `setup-done-spending`) names this install's monthly cap as `GET /me` holds it, with two decimals ("CHF 23.06 a month"), and "CHF 5.00 per session for each new project", the default a new project starts with as `GET /me` answers it (`sessionCapDefault`, billing's `DEFAULT_SESSION_CAP_CHF`; fixup2 live-early N6: before, the page kept its own copy, `SESSION_DEFAULT_CHF_MICRO = 5_000_000`, which nothing checked against the daemon's), or "a monthly cap" and "a budget per session" with no figure while /me is not read or an older daemon leaves the field out (live-early W8j-lce-setupcap: before, fixed text said "CHF 150 a month" whatever was set; tests: `setup-assistant.test.tsx` "live-early: the Done step names this install's monthly cap", with a /me answering CHF 7.50, and `real-daemon-setup-cap.test.ts` after `budget.set` and against billing's constant, the Start check and Settings of a new project); under a missing credential only the sentence that is true: "Until Claude is connected your agent cannot start work." without a Claude key, "Without GitHub your agent works in each project's own folder on this computer." without a GitHub token (before, the Claude sentence showed whenever either was missing, under "✓ Claude is connected"; the live run of 2026-11-01). Each secret box (`SecretBox`) is a password field with Show, Paste (the clipboard when the webview allows it, else a Ctrl+V hint) and Check and save; a paste checks at once and the field is cleared after sending; a value with a line break or a space inside is not sent (the box is cleared and a hint says to copy it again in one piece, without showing it; U-053); the daemon's summary and problems are shown (amber when the value was saved with warnings), with, for a GitHub token, "Repositories this token reaches:" and each repository's access (read and write, read only, admin; the first 20, then "and n more"; U-051), a value in the wrong step is the daemon's 400 as a banner. Finish posts `/setup/finish`; when the daemon restarts to use a new key the page waits for `/health` (the desktop shell reloads the window itself). **Set up later** closes it. A saved check says when the key is used (U-049): "In use from the next request. No restart needed." for a replaced key (the daemon reads it per call), or that the service restarts once when the assistant is finished or left, for the first key of its kind (`restartNeeded`); leaving the page any other way (the sidebar, a link) with `restartNeeded` set posts `/setup/finish` on unmount, so the restart is not lost (the Done step's link to Settings → Sandbox (Docker) posts it on click in any case, below). The `Shell` opens it on mount while `GET /setup` says `showAssistant` (`useSetupGate`); a daemon without the route leaves the app as it was. Settings → **Accounts and keys** links here. External links are plain `<a href>` in the shell (`ExternalLink`: the navigation policy opens them in the OS browser), a new tab elsewhere. Reopened, it opens on the first step not done (`firstStep`, later #28): Claude while no Claude credential is saved or the saved one is refused (`GET /settings/billing-order`), then GitHub; on the Claude step a refused credential reads "Anthropic refused the saved API key. Paste a new one below." (or "… subscription token …") instead of "✓ An API key is saved.", until a new one passes its check (review of later #28: the refused card's **Save a new key** landed on a step that said the key was saved; test `test/polish-screens.test.tsx`). The step dots mark a step passed with Skip for now (no Claude key or subscription, no GitHub token) "(skipped)", not ✓. | `GET /setup`, `POST /setup/profile`, `POST /setup/anthropic`, `POST /setup/github`, `POST /setup/finish` |
| `/settings/capabilities/email` | Settings -> Capabilities -> Email (spec S.15, S.28, S.29, T.14; ADR 0066): one card per **principal** agent of the signed-in human (`/agents` filtered by `/me` and `kind: principal`; U-075: the daemon uses the principal's mailbox only, so the critic gets no card, and a line says email is used by your agent only) with the mode badge and the mailbox address; pause / resume with the state (the tray's routes); the **mode picker** over the five modes with their one-line meanings and the plain full-discretion sentence ("the agent can email strangers on your behalf …") under the option before any change; Apply runs the registry's `email.mode.set` (`POST /commands/execute`, `source: ui`, the agent's id named; spec Q: a mode change is high risk; ADR 0066 amended 2026-10-25) and opens the dialog with the daemon's card (`CommandResult`: old → new, high risk, "Confirm on this device" answering `{ answer: "device", deviceId: <me.desktopDeviceId> }`, No cancelling the card on the daemon with nothing changed, the done sentence shown as the mode note with Undo through `POST /changes/:id/undo`, a refusal as such with the card left open), the full-discretion sentence repeated in that dialog beside the card; the mode never travels in a `PUT` (the daemon and the fake answer 403 `mode_change_needs_command`), and after a done change or an undo the card re-reads the settings; the limits that stay on (daily and per-recipient caps, signature on/off and text, daily digest) and, in allowlist mode only, the allowlist editor (one entry per line); the mailbox form (address, IMAP, SMTP, passwords as `secret:<name>` references; the daemon's 400 for a value shown as such; the stored TLS flags and folders the form has no field for are carried as they are, because the daemon replaces the mailbox whole and would otherwise reset them to the schema's defaults, review of 2026-10-25); the command settings (toggle, the registered address, the private marker with Rotate, the task cap, the autonomy level; ADR 0081: a mode change to off that turns commands off says so in the card's sentence (the registry's words, shown as the mode note) and the toggle follows the stored value, and turning commands on at Off shows the daemon's 400 sentence; the fake daemon mirrors both rules, `email-settings.test.tsx`); the **command audit** newest first (when, from, subject, interpretation, result with a session link, the reason a mail was ignored); the sent copies newest first (to you / to others, the copy as sent). A daemon without the routes shows the route-missing state per card; another human's agent is not listed; per side a password box (`SecretValueField`, U-054) that stores the typed password with `POST /secrets/store` under the name the reference field names when it is a mailbox password name, else the agent's default (`agent_imap_password` for the principal, `<agent>_imap_password` for another agent; `mailboxPasswordName`), fills the reference in and is emptied | `GET|PUT /agents/:agentId/email/settings`, `POST /agents/:agentId/email/pause`, `.../resume`, `.../rotate-marker`, `GET /agents/:agentId/email/commands?limit=`, `GET /agents/:agentId/email/sent?limit=`; the mode through `POST /commands/execute` (`email.mode.set`), `POST /commands/:id/confirm`, `POST /changes/:id/undo`, `GET|POST /secrets/store` |
`UpdateConfirm.tsx`):** "Update and restart" and "Roll back and restart" read `GET /health` when pressed and, while
`activeSessions` is above 0, open a dialog that names how many sessions the restart stops (`updates-confirm`, "Not now"
sends nothing); with none running they act at once. "Run evaluations" names what the runs may spend before it runs them
(the report's `eval_budget_usd_micro` in CHF, on the button, in the deferred line and in its dialog) and answers
`evaluate` only after the dialog's yes. Opening the screen (the sidebar's **Updates** entry, `g u`, the command palette) reads local state only, with "last checked …" or "not checked yet"; **Check for updates** (`updates-check`) is the only thing that asks the release feed and keeps the local view with a banner when the feed is unreachable; installing stays the human's "Update and restart" click (the human's decision of 2026-10-25, ADR 0015 amendment); when the release's artefact for this platform is an OS installer (`isInstallerArtifact`: the desktop's MSI, AppImage or `.deb`, which the staged install cannot run), the screen shows **Download the installer** (`download-installer`, the view's `artifactUrl`) with a note to run it instead of the button (ADR 0092) | `GET /updates`, `GET /updates/status`, `POST /updates/check`, `POST /updates/apply`, `POST /updates/rollback`, `GET /model-watch/reports`, `/latest`, `POST /model-watch/run`, `POST /model-watch/reports/:id/answer` |

### API client

`createClient(config, fetchImpl?)` returns a `DaemonClient` with one method per entry of
`DAEMON_ROUTES` (phase-1 routes, `renameAgent(id, name)` over `POST /agents/:id/rename`
answering `AgentView`, U-025, decisions, peers, project settings and the mirror, estimates,
extensions, updates, model watch, reviews, memory and consolidation, commands and the change
log, `milestones` and `changeMilestone`, the data assets `dataAssets`, `registerDataAsset`,
`removeDataAsset`), the project page's panels (`queue`, `enqueue`, `dismissQueueItem`,
`docs`, `doc` over the daemon's routes since U-004 and U-005, with `QueueItemView`, `DocView`
and `DocContentView` from `api-types.ts`; `importProject` over `importData`,
`POST /projects/:id/data/import`, with the runtime's `ImportResultView`, since U-006),
`startSession` (`StartSessionView`: the scheduler's outcome, the start's id and the session it
began, U-003), `performance(filter?)` (`GET /performance?projectId=&days=`
from `DAEMON_ROUTES`, validated with the runtime's `PerformanceView`, no mirror), the source discovery methods (spec A.4: `sources`, `addSource`, `scanSource`,
`sourceCandidates`, `acceptCandidate`, `removeSource` over `DAEMON_ROUTES`, their schemas
read straight from `daemon/api-types`, no mirror), the agent email routes (`emailSettings`,
`updateEmailSettings`, `emailSent`, `pauseEmail`, `resumeEmail`, `rotateEmailMarker`,
`emailCommands`; views from `api-types.ts`, no mirror), the desktop control routes the banner
uses (`desktopStatus`, `desktopRevoke(reason?)`, `desktopResume`; `DesktopStatusView` and
`DesktopRevokeView` from `api-types.ts`, ADR 0067), the device methods (spec R.2:
`devices`, `startPairing`, `revokeDevice` over the daemon's `/devices` routes; the daemon,
not `state-client.ts`, is the path because the service's `pairing/start` and revoke routes
are admin-only and the admin token stays in the daemon, ADR 0009), `auditExport(filter?)` (spec S.9:
`GET /audit/export` with `agentId`, `sessionId`,
`from`, `to` and `format`; the body as text with the row count and the base name from
`Content-Disposition`, `filenameFromDisposition` / `countExportRows`) and `url()` / `raw()`
for the stream helpers. Paths come from `routePath(name,
params)` over `DAEMON_ROUTES` or `proposedPath(name, params)` over `PROPOSED_ROUTES` (which
follows the daemon's entry as soon as one exists; empty since U-004 to U-006), URL-encoded; the client sends
`Authorization: Bearer <token>` and validates every JSON body with the contract's zod schema.
Failures are `ApiError { code, status, details }`: the daemon's `ErrorBody.code` when it sent
one (flat, or wrapped under `error` as the capability routes for email and desktop answer
it), else `ui.network`, `ui.http_error`, `ui.invalid_response`, `ui.aborted`.
`isRouteMissing(error)` is true for a 404/405/501 that is not a typed `not_found` about an
entity; `useAsync` exposes it as `routeMissing` and the pages render `<RouteMissing>` (ADR
0032). `describeError()` turns an error into a banner line without leaking the token (a typed
403 keeps its message, an untyped one is the token). Types the contract exports only as
schemas are derived in `client.ts` with `z.infer`.

Config (`api/config.ts`): `window.__FORERUNNER__` from the shell, else
`import.meta.env.VITE_DAEMON_URL/_TOKEN`, else `http://127.0.0.1:8787` with no token; the Shell
shows a "Not connected" banner until `/health` answers. The import is
`@forerunner/runtime/daemon/api-types` (browser-safe); never import the runtime package index
from the UI. `contracts.ts` mirrors the schemas of `extensions/types.ts`, `update/screen.ts`,
`models/watch.ts` and `estimates/view.ts` field for field; `test/contracts.test.ts` parses the
fixtures with both sides and compares key sets so drift fails before a screen does.

### Commands from the UI

The New project dialog's **Repository link** takes a GitHub repository or a folder's full path
on this computer (the daemon reads it by `repositoryOfLink`, U-115), and its hint says both:
"Optional. A GitHub repository to import from, or a folder's full path on this computer."
(review of U-115; before, it named only a GitHub URL; test: `test/home.test.tsx`).

d1109-onerepo-link: the New project dialog (`NewProjectDialog.tsx`) reads a 409 with a link
cause (`linkOfferOf`) as an offer in place of the create button: the daemon's sentence, then
Open it (`project.switch`, then the project's page), Add to it when a brief or goal was typed
(`client.proposeIntakeInBackground(projectId, { brief })`, w8-together, L4i-left-48: `POST
/projects/:id/intake` with `background: true` answers at once with the status, so the project's
page says "Drafting the plan…" until the card is filed; before, `proposeIntake` held the dialog
on "Adding…" for the whole model call; then the project's page), Work together and Take
it over for a project that is not on this computer (the same create with `together` or
`takeOver`, each with its consequence line and Details), and Cancel. The Overview's line
(`SummaryTab.tsx`, `RepositoryElsewhere`) shows `ProjectCard.repositoryElsewhere` with Take it
over (`repo.take_over` with `confirm: "tap"`: the press is the yes) and Details; Sources show a
covered candidate as 'Already the project "Site"' with Open. The plan card of a plan-only plan
(Add to it, every plan of a project worked on together: `plan_only` on the card,
`IntakeCardView.planOnly`) says its cost alone: `intakeTotalLine` adds "the docs go to the
project's repository as a pull request" only for a first plan to a repository (the review of
the fix saw it on cards whose approval writes no document). Test: `test/onerepo-link.test.tsx`
and the real-daemon 'd1109-onerepo-link, run C' Add to it case. Every error path of the
Overview (Take it over, Research reads' Change, Merge, the preview) shows `describeError` (a
background service that does not answer reads "Forerunner's background service does not
answer.", never the raw request error; C2-left-13). The Docs tab shows no "missing" mark for a
row with `notWrittenHere` (a together project's doc, which the other Forerunner writes).
w8-together (ADR 0117 amended 2026-11-24): when the card's `repositoryElsewhere.canWorkTogether`
is set (a project here whose repository is another Forerunner's project), the line shows **Work
together** first, with `togetherLine` under it, then Take it over; the press opens
`JoinProjectsDialog.tsx` in its together form (`client.togetherPreview(id)`, `GET
/projects/:id/join-preview?together=1`: `togetherJoinSentence`, the GitHub line naming only
this project's own old status pull request, the name the together project gets, a refusal in
words in place of the button) and sends `project.join {keep: {together: true}, close: [id]}`
with `confirm: "tap"`. The Overview also shows `ProjectCard.guideStopped`
(`guide-stopped-line`, W8a-left-22) when the repository guide could not go out because every
branch the project may write its docs on holds someone else's pull request. Tests:
`test/onerepo-join.test.tsx` 'w8-together', the real-daemon 'w8-together, wave 8' cases.

d1109-onerepo-join (Make one project, ADR 0117 amended 2026-11-16): the Overview's
`SharedRepository` (`SummaryTab.tsx`) shows `ProjectCard.sharesRepositoryWith` ('"Site" and
"Kite club" both work in o/site.', testids `shared-repository`, `shared-repository-line`) with
**Make one project** and the line `MAKE_ONE_EXPLAIN` from `@forerunner/runtime/daemon/join-words`;
shown, not stopped. The press opens `JoinProjectsDialog.tsx`: it reads `client.joinPreview(id,
withIds)` (`GET /projects/:id/join-preview?with=...`), lists each project's facts with a
**Keep "Name"** radio, the moves line, the stays line and the setting that applies; a refusal
shows instead of the button, and **Make one project** (disabled until a project is chosen)
sends `project.join` with `source: "ui"`, `confirm: "tap"`, then opens the kept project; the
line under it says Changes has its Undo. A joined project's page (`ProjectPage.tsx`) says
'Joined into "Site" on 9 Nov.' with **Open it** (`project-joined`, `project-joined-open`) and
shows no Start, repository or intake; the kept project's Overview lists 'Includes the work of
"Kite club".' with links (`includes-work-of`), its Sessions tab the joined line with Open
(`sessions-joined`), its Costs tab the spend before the join (`cost-joined`). A closed project
(joined, or removed: `ProjectPage`'s `closed`) offers no new work: its Tasks tab has no **New
task** and, with no task, says 'Its tasks are in "Site".' with **Open it** (`TasksTab`'s
`closed`; a removed project: "No tasks: this project was removed."); its Chat tab
(`ChatTab`'s `closed`) keeps the conversation to read (`Conversation`'s `readOnly`: no message
box, no examples, no Make this a task, no Yes and No, Undo, question options or Go ahead; an
empty one says "Nothing was said here.") under
'This chat is kept to read; ask about its work in the Chat of "Site".' with **Open it**
(`chat-closed`); Talk opened on its pages says the same line (`conversation-closed`, l4-chat-carried
C4-left-9) over the conversation kept to read, with no message box and no voice turn (the line
is `closedChatOf` in `lib/closed-chat.ts`, shared with the Chat tab; Talk reads the project's
card when the projects list leaves it out, and a voice request from the hotkey or the palette
waits for that card (`closedKnown`), then starts no capture and no voice session on a closed
project; a turn that starts, listens or waits for its reply when the project closes is ended
with `endVoice`, its words sent nowhere, and no voice reason such as "or type below" shows;
`test/hotkey.test.tsx` 'l4-chat-carried, run L4'); its Overview shows no Research reads line and no Note for the next session,
and a joined project no Decisions (they moved with its work). The words are `joinedTasksSentence`
and `joinedChatSentence` in `join-words.ts`. Tests:
`test/onerepo-join.test.tsx` and the real-daemon 'd1109-onerepo-join, run C' cases; the fake
daemon mirrors the route, the command, its Undo and the lines (`state.sharedRepository`,
`joinPreviews`, `joined`, `joinRefusal`, `joinUndoBlocked`).


The email page's mode picker is a client of the registry too (ADR 0066, amended 2026-10-25
on review): Apply runs `email.mode.set` with the agent's id through `POST /commands/execute`
(`source: "ui"`), shows the daemon's high-risk card in its dialog through `CommandResult`,
answers it on this paired device, and offers the change log's Undo; the full-discretion
sentence is repeated in that dialog beside the card. The caps, the allowlist, the signature,
the digest, the mailbox and the command settings go through the capability's own `PUT
/agents/:agentId/email/settings`, which audits every change as an `email.settings` row and
which the policy reads on the next send; they have no change card and no undo (the spec's
risk table names the mode, not them), and a `PUT` carrying another mode is the daemon's 403
`mode_change_needs_command`, which the fake mirrors.

The settings screen is a client of the command registry (spec Q.1, ADR 0037):
`commandForSetting(row)` maps `project.autonomy` to `autonomy.set`, `project.budget` and
`human.monthly_cap` to `budget.set`, and the keys of `SETTING_SPECS` to `settings.set`; the
dialog posts `executeCommands({ commands: [one], wordsUsed: "Settings: <label> to <value>",
source: "ui" })` (the change log row reads `ui`, where chat and voice read theirs),
shows the daemon's card through `CommandResult`, answers `needs_yes` with `{ answer: "tap" }`
and `needs_device` with `{ answer: "device", deviceId: <me.desktopDeviceId> }` (this PC's own
device row as `GET /me` names it, ADR 0030: the daemon checks the row like any paired device
and refuses an id it does not know, which the dialog shows as a refusal with the card still
open; while `/me` has not loaded, or failed, the answer goes without an id and the
daemon-token route answers with its own desktop row; a daemon whose `/me` names no row, one
composed without its services, refuses that id-less answer with 409 `conflict` "deviceId is
required: this daemon has no desktop device row to answer for", shown as the dialog's error
with the card still pending), and shows the sentence with Undo (`POST /changes/:id/undo`). The
daemon status block shows the row as "This PC: paired device <id>", or, when `/me` names none,
that high-risk changes cannot be confirmed on this PC. `ChangeCard` renders the
spec Q.4 card (what, old → new, scope, duration, impact, undo hint, the parts of a plan) from
the daemon's `card` through `parseChangeCard` (lenient: unknown fields kept, missing ones
defaulted).

Every setting has a plain label and a control of its own (U-060): the table shows the daemon's
`label` (`settingLabel`, with `SETTING_LABELS` for an older daemon) and the value in words
(`describeSetting`: "from 22:00 to 07:00", "on", "asks before any paid evaluation"), never the
key or JSON; the monthly calibration's and the handover test's rows say the run's cap the same way,
"on, day 1 at 07:00, up to CHF 5.00, change: Rename the docs page" (w8j-plain-words,
W8j-chf-handoverwords: before, the handover row said no cap and the CHF set showed only under
Change); the dialog's title is "Change <label> for <project>". `structuredCommand`
(`pages/SettingsFields.tsx`) gives each structured setting its control: quiet hours (a check box
and two time fields; off sends `null`), the notification channel, voice alerts, small-project
mode and fast mode (lists), the highest model (the ladder's four rungs), the default autonomy
(the five levels by name), the budget per session (`budget.set` scope `session`, CHF), the model
watch (two check boxes) and the monthly calibration and handover test (labelled fields:
enabled, day, time, budget, the review graded or the seed's review level chosen by name, Light
review, Full review or Full review and your sign-off, never a tier number and never below the
light review (`REVIEW_LEVEL_OPTIONS`, ADR 0104; a stored seed tier 0 shows as the light review),
and the handover's seed as title, outcome, criteria and files one per line; a half-filled seed is
not sent). `inputType: "fields"` renders `FieldsInput`, which
keeps the values as JSON of name to text that `params` turns into the command's value. The
language and the review reserve are shown without a control (`INFORMATION_ONLY`: stored, read
by nothing yet; the daemon's description says so). Settings → **Desktop control: allowed
applications** (`DesktopAllowlistSection.tsx`, the heading `DESKTOP_ALLOWLIST_CONTROL` the
desktop approval card names) lists the allowlist (`GET /desktop/allowlist/:humanId`) and adds or
removes an application (`PUT` with the whole list; the daemon stores names as `{ app }`).

An undo from the setting dialog, the Changes screen or the Tasks tab can come back `pending`
(U-057: it puts back a higher limit): the dialog shows the card again, and Changes shows it in
`changes-undo-pending` with "Confirm on this device" (`{ answer: "device", deviceId }`), Yes
(`tap`) or No ("Undo cancelled. Nothing changed."). Changes offers Undo only while the row's
`undoable` is true and otherwise shows `undoBlockedReason` ("Cannot be undone now: ..."); a
refused undo reads "Not undone: <reason>." (U-061). A move in the Tasks tab shows its change log
sentence with Undo (`TaskTransitionView.change`) and a link to Changes.

The Opus fast mode card (spec D.20, ADR 0057) sits above "All settings" when the daemon lists
`project.fast_mode` rows (`fastModeRows`): the row's description is shown as written (what the
flag is, then "On: ..." and "Off: ..." with the two rates and the surcharge factor, priced by
the daemon from the table in force; the UI computes no price), then one line per project with
its name from the store's project cards, an on/off badge and a Turn on / Turn off button.
The button opens the same setting dialog with the other value prefilled (`fastModeToggle`, the
`settings.set` command of `commandForSetting` with a flipped `initial`), so the change card
the daemon returns carries the effect and the surcharge of the direction asked; medium risk,
so it needs a tap. Without the rows (an older daemon) there is no card. `fast_mode` is in
`SETTING_KEYS`, so the row in "All settings" opens the same command. With the built-in table
the card reads about CHF 6.40 / 32.00 against CHF 3.20 / 16.00 at the default rate, a 2x
surcharge (W15-47: never USD; the provider's USD 8 / 40 against 4 / 20 stays in ADR 0057), and
no longer says "research preview": Opus 5.5 fast mode is generally available (ADR 0057
amendment, 2026-10-25); `test/fast-mode.test.tsx` pins those sentences exactly, and
`test/w15-chat.test.tsx` opens Advanced and finds no "USD" anywhere on the page.

The project's speed-versus-quality slider (spec D.16; `project.speed_quality_offset` in
`GET /settings`) is the one row that is not a typed value: `commandForSetting` gives it
`inputType: "slider"` over `SPEED_QUALITY_POSITIONS` (-1 speed, 0 balanced, +1 quality) and
the dialog renders `SliderInput`, a range input from -1 to +1 in steps of 1 with the stop names
under it (each one a button that picks its stop, `aria-pressed` on the chosen one), the chosen
stop's effect, and "Current: balanced (0)" as the hint. The table cell reads the row by
position (`speedQualityLabel`: "quality (+1)"; unset or junk reads balanced, as the runtime
reads it). A move is still one `settings.set` through `executeCommands` with `source: "ui"`,
and the words used name the position ("Settings: Speed or quality to speed (-1)");
the sentence with the effect comes from the daemon (`commands.md`). The Performance view does
not move the slider: it shows response times per mode and, per mode, the effort in force that
the slider's position yields (held at the registry's `max_effort`), as the daemon computes it,
from the table's effort or the principal's own D.4 setting (`effortSource: "agent"`, which
`effortLabel` names "your setting", e.g. "medium (your setting low)").

The model settings section (spec D.4) uses the same dialog: `modelSettingCommand(target, field,
value)` builds a synthetic row (`specialist.<name>.<field>` or `agent.<mode>.<field>`, scope
`agent`) and a `SettingCommand` named `model.settings.set` whose `params` give `{ agent, mode |
specialist, field, value }` (`null` for "default"; numbers checked against the command's ranges
before the post; a rung or effort outside the lists refused); `SettingCommand.options` makes the
dialog a select. The rows say what runs (U-059): a row whose `speedModeApplies` is false (chat
and planning) shows "standard (always)" with no button; each row shows its `ceiling.note`; the
model list stops at a ceiling nothing raises (chat: no fable) and labels a rung above a raisable
one ("fable (runs only where a project's highest model is fable; else opus)").

### Realtime and streaming

`subscribeDaemonEvents(client, humanId, handlers)` and `subscribeSessionEvents(client,
sessionId, handlers, { afterSeq })` open an `EventSource` on `/events` or
`/sessions/:id/events` with the token as `?token=` (EventSource cannot send headers, ADR
0025). Events are parsed with `parseDaemonEvent` (`session.event`, `inbox.changed`,
`session.changed`, `project.changed`, `agent.changed`, `extension.changed`, `restart.requested`,
`desktop.indicator`, `speak.started`, `heartbeat`; unknown or malformed frames are dropped).
`agent.changed` (`{ id, name }`, an agent renamed in Settings here or in another window,
U-025) re-reads `/me` and `/agents` through `refreshIdentity`. `extension.changed`
bumps `extensionsVersion` in the store so the Extensions panel reloads (and re-reads desktop
control, which a panel toggle revokes or resumes); `desktop.indicator` sets `desktopControl`
(`desktopControlFromIndicator`), and because a frame sent while the stream was down is lost,
`refreshDesktopControl` re-reads `GET /desktop/status` at bootstrap and every time `onMode`
reports `sse` (first open and every reopen), and the polling fallback turns the status into
the frame it stands for (`indicatorFromStatus`, spec S.32, ADR 0067). The read and the stream
are two connections, so an answer given before a frame can arrive after it: the store orders
them (`desktopOrder`; a `desktopRead` action takes a token, and the read's answer applies only
if no frame or later read landed since), and a stale "off" never hides a running burst's
banner. When a frame turns control off, `refreshDesktopControl` re-reads the status so a stop
from any shell (the tray included) shows the "stopped" line; `restart.requested` sets `restart` (the shell shows a
banner on every page) until a heartbeat arrives from a daemon on the target version. When
`EventSource` is missing (jsdom) or closes, the helper polls every 5 s and retries SSE every
30 s; `onMode` reports `connecting | sse | polling | closed`. **The connection status follows
the daemon (U-071):** a poll the daemon does not answer, or refuses with 401, calls `onDown`
and the header reads "not connected" with **Retry** (`connection-retry`) and a banner saying
why in plain words (`NOT_REACHABLE`, `TOKEN_REFUSED`); the next poll that goes through, or the
live stream (re)opening, calls `onUp`: "connected" again, and `/health` (the kill switch) and
the project list are read again. A start where nothing answered retries on the poll cadence;
**Retry** dispatches `reconnect`, which bumps `connection.attempt` and makes `AppProvider`
bootstrap and reopen `/events` at once. A heartbeat alone no longer sets "connected".
**A dropped live stream asks the daemon at once (w8j-carried-rest, W8i-rv8-connectedpill):** a
browser's `EventSource` reconnects by itself after its stream drops (readyState CONNECTING), and
`runStream` used to count three such drops before it polled, so with the daemon stopped the
header stayed a green "connected" (bench, 2026-12-03). On the first drop the pill now reads
"connecting" and the poller's `probe` (`client.health()`) asks once; no answer calls `onDown`
("not connected", the banner and **Retry**) and starts the 5 s poll, whose first answer, or the
stream opening again, calls `onUp`. A probe that answers leaves the browser's own reconnect to
it (one probe at a time). Tests: shell.test.tsx "w8j-carried-rest, wave 8: the connection pill
follows the live stream" (a stream lost with the daemon down reads "not connected" and one
/health read; with the daemon up, "connecting" then "connected" when the stream opens), and the
browser test e2e/connection.spec.ts (it waits for its own window's `/events` response and for
the fake to count an open stream; the fake's `POST /__test/end-streams` then ends the open
streams as a stopped daemon's process does while `page.route` refuses every request: "not
connected" within 4 s, "connected" within 12 s of the service answering). The fake counts and
ends only streams whose client is still there: a stream whose page closed leaves the count the
moment its client goes, not at its next heartbeat (before, the stream of the page the test
before had closed could meet the wait and then leave before end-streams, which ended nothing:
the flake of 5 and 20 Dec; apps/ui/test/fake-daemon-streams.test.ts). The live
session view (`SessionPage`) does not subscribe to a session that has ended (`ENDED`:
completed, stopped, failed, killed; the daemon ends that stream, so an EventSource would
reconnect and the fallback poll for good) and shows no stream badge (its status says it ended); a session that ends while
the page is open (a `session.ended` event on the stream, or a `session.changed` with an ended
status from the poll) closes the stream after one last read of the header and the log. The page
reuses the provider's `streamOptions` (`useStreamOptions`), so tests poll fast. Its log shows
the events whose `audience` is `person` (design §3.7: names, no event type names, at most about
eight lines per task; the fake daemon splits its lines with the daemon's `eventAudience` and the
line's payload, `fakeEventAudience`, so the marks `again`, `handedFrom`, `review`, `couldNot` and
a killed run split them on the screen tests as on the daemon, `fake-daemon-audience.test.ts`;
the CHF beside a line is `shownCost`: the daemon's `lineCost` with Details off, so a critic's line
that tells a run that could not do the work shows that run's CHF too, and the daemon's
`detailCost`, else the line's own `cost`, under Details, where the review's CHF is on its own
"Critic review" line and the critic's verdict line shows none of it, so both views add up to the
session's spend, live-early W8j-lce-retrylogcost and its fixup (B2), `session.test.tsx`,
`real-daemon-session-log-money.test.ts`; each line shows not its own figure rounded alone but its
part of the session's spend, `shownFigures`: the running total of the view's lines (every line of
the view, before the level filters, so a filter never moves a figure) at the session's own rate
(its spend's CHF over its USD), cut to the centime toward zero (A01, ADR 0008's amendment of
2026-12-09; it was rounded half-up, so a session of CHF 0.0750 read CHF 0.08 in the header and
its lines), less the total before it, so the figures
add up at the centimes shown to the spend in the header and the last one ends on it; a line that
moves the rounded total by nothing reads "less than CHF 0.01", and a line whose text says its own
figure (the daemon's `costQuote`, at `costQuoteAt`) says this one in its place, so a line says one figure (fixup2
live-early, N5: three runs of CHF 0.015 read CHF 0.02 three times against a spend of CHF 0.05;
`session.test.tsx` 'fixup2 live-early', `session-log-figures.test.ts` over 600 random sessions
at real prices, `real-daemon-session-log-money.test.ts`); a run paused or stopped at a limit
says it in its sentence ("... ran out: it spent CHF 0.02 and listed 2 things left to do; CHF 0.03
is kept for its review."), its budget and the room kept for its review keeping their own figures,
and **Tasks in this session** says for each task the figures of its lines in the person's view
added up (`taskFigures` through `sessionTaskWords`, always the view with Details off, so a task's
share does not move when Details is ticked and is the figure its paused line says in both views:
W8j-lce-sharetasks, `real-daemon-session-log-money.test.ts`), where those lines hold all the task spent
in the session (the daemon's `spent` for it), else the daemon's `spentWords` (a run still in
flight, a log read in part): so the tasks with the lines of no task add up to the spend in the
header too (fixup3 live-early, R3: the paused guide read "it spent CHF 0.03" beside CHF 0.02 and
CHF 0.03 in Tasks in this session, the tasks CHF 0.08 against the session's CHF 0.07;
`session.test.tsx` 'fixup3 live-early', `real-daemon-session-log-money.test.ts` 'a run paused at
its budget after a priced task ...'). A01 (W8j-lce-quotematch, W8j-lce-stopquote; ADR 0008's
amendment of 2026-12-09 on a line's own figure): the page says a line's part only at the daemon's `costQuoteAt`
(before, a line without it had the last place its words appeared replaced, which could be in a
task's title or the model's words); a part above the daemon's `costQuoteMost` (the limit the
sentence names less the room it keeps, a helper's cap) reads that most and the centime goes to
the nearest line, earlier first, whose part was cut down (`keepWithinMost`), so the parts still
add up to the header; and a run's "this run spent CHF a, CHF b in all" whose part reaches what is
left of b after its helpers says it in one figure, "it spent CHF b" (`sayPart`: before, "this run
spent CHF 0.13, CHF 0.13 in all"). `session-log-figures.test.ts` over 400 random sessions of
paused runs at 0.70, 0.80 and 1.25, `session.test.tsx` 'A01: the page says a line's part only
where ...', `real-daemon-quote-anchor.test.ts`;
**Details** (`details-toggle`, the page's one Details checkbox) adds the
`detail` events with their seq and type (`event-type`), the level filters and the raw payloads
(`event-raw`). Its badge shows
the session's `statusText` ("Working", "Done", "Stopped by you", "Interrupted: Forerunner
closed", "Stopping after this task"), the raw status only for a row that has none (the state
service's). Its stops follow design §3.7: **Stop after this task** (`client.pauseSession`,
`POST /sessions/:id/pause`, "Finishes the current task, then ends.") while it runs, and **Stop
now**, which asks once ("Stops the current task at once. It goes back to Ready; what it wrote so
far stays in the folder.") before `POST /sessions/:id/stop`. The real daemon's session stream
now carries `session.changed` frames when the row's steps, spend or status change, so the steps
and spend move during a run. Chat uses `streamChat()` over
`POST /chat/stream`: `token` frames build the reply as they arrive, the `reply` frame finishes
it, `error` frames become `ApiError`; a plain JSON `ChatReplyView` is accepted as well.

**Speech player (ADR 0063).** The window is what makes the daemon's speech audible: the desktop
sidecar shows toasts but plays no audio and the daemon's own sink only paces the frames. Where
the window has EventSource and Web Audio (`canPlaySpeech()` in `lib/speech.ts`; tests pass
`AppProvider`'s `realtime: { eventSource, audio }`), `AppProvider` opens `/events` with
`?speech=play` (`subscribeDaemonEvents(..., { speechPlayer: true })`), so the daemon counts it
as someone who hears voice alerts and `summary.speak`, and hands every `speak.started` frame to
`createSpeechAnnouncer`: an utterance announced for any player (`player: "any"`: an urgent
alert, `summary.speak` by chat) is played with `playSpeech`, one at a time (a newer one
replaces it, as the daemon has one voice); one with `player: "requester"` is the Read aloud
button's own and left to it. `playSpeech` resumes the AudioContext (one created without a user
gesture may start suspended), decodes the base64 16-bit PCM frames and schedules them back to
back. The daemon holds playback until the stream attached (`runtime.md`, "Read aloud"), so the
first words are not lost. On `speak.done` with state `done` it keeps the output open until the
scheduled audio has played (what is left after `currentTime`, plus `baseLatency`,
`outputLatency` and `SPEECH_TAIL_MARGIN_MS`, 50 ms; a `setTimer` seam), then closes it and
resolves `done`; a cancel, a failure or `stop()` close at once. The daemon also announces the
end only once its sink's play-head has played out (`voice.md`, `AudioSink.drain`); before
both, closing on `speak.done` cut the last ~300 ms.

### State

`createStore(config, storage)` holds `UiState` (`connection`, `me`, `agents`, `projects`,
`activeProjectId`, `blockingCount`, `killActive`, `theme`, `restart`, `extensionsVersion`,
`desktopControl`: `{ active, app, sessionId, agentId, since, revoked }` or null before the
daemon said anything, set from a frame by `desktopControlFromIndicator` and from a status by
`desktopControlFromStatus`, where `revoked` is a stop the banner can resume and never a
revoke by the Extensions panel (reason "… disabled|removed in the Extensions panel"); and
`desktopOrder`, the frame/read order above; `conversations`: the conversations the daemon
keeps, below);
React reads it with `useUiState(selector)` over `useSyncExternalStore` (selectors must return
stable values). `activeProject` and `theme` persist in `localStorage` under
`forerunner.ui.<installId>.<name>` (`lib/storage.ts`, wrapped in try/catch; `memoryStorage()`
in tests). Page data stays in the page through `useAsync(loader, deps)` (`data`, `error`,
`routeMissing`, `errorStatus`, `loading`, `reload`, `setData`), which aborts stale loads.
The conversations are the exception (design §3.9, U-071): they live in
`conversations[key]` (`store/conversation.ts`; the key is the project id, "" for the
conversation outside any project), read from the daemon (`loadConversation`: `GET
/projects/:id/conversation` or `GET /conversation`) when a Chat tab or Talk shows one and again
after every line, with the line in flight and its streamed reply (`live`) beside it, so the
Chat tab and Talk always show the same lines and a reply still streaming after the tab closed
lands in the store. Nothing is kept in the browser: a reload or a restart reads the daemon's
turns. Before, the Chat tab kept its lines in `localStorage` (`store/chat-history.ts`, removed)
and Talk in its own memory, so the two disagreed and a restart of the app lost Talk's.

**While it answers, and under the answer (d1109-chat-depth).** `streamChat` reads the `turn` and
`step` frames (`onTurn`, `onStep`; a step with `reset` drops the streamed text, L3-left-9), and
the store's `live` keeps the turn's id, step, start and depth. The agent's bubble shows
"Thinking…", then the newest step, then " · 7 s" from 3 s on (`secondsSince`); Send becomes
**Stop** (title "Stops this answer. Changes it already made stay, each with Undo.",
`POST /chat/turns/:id/stop`), and a longer answer also has **Answer now**. A reload, or the other
surface, shows the same from the view's `answering` (the person's line with the waiting line and
Stop), and `conversation.changed` re-reads a conversation the store shows. Stop is a button of its
own (`type="button"`): Enter in the input while an answer is made neither stops it nor drops the
line typed meanwhile (fixup-d1109-chat-depth; before, Stop was the form's submit button). The
seconds tick from the UI clock (`useNow(systemClock)`). Under an answer:
its footer ("Thought it through with Sonnet · 34 s · CHF 0.06", "You stopped this answer: CHF 0.02
spent."), the offer line with **Go ahead** (sends "Go ahead." with `offer`) or **Think it
through** with its consequence line (sends "Think it through." with `depth: "longer"` and
`offer`), a cap line with nothing to press, and the From line (up to three records; a link only
where the page shows the record: a session, a task's drawer, a file; C2-left-7). An older ask
line, once another line follows it, reads in the past with no button (`pastOfferLine`: "Offered:
a stronger model, about CHF 0.15 (at most CHF 0.30). Not taken.", or "... You went ahead." when
the next line was its yes and its reply is not a quick one, `tookOffer`), also when the reply was
only its ask line (the daemon then sends the line as the text); a line of another shape stays,
and one ending "Go ahead?" that does not parse is left out (l4-chat-depth, L4-chat-212, C3L-8:
before, the old line kept "Go ahead?" with no button, a question the person could no longer
answer; tests: `chat-depth.test.tsx` "l4-chat-depth, run L4: an older ask line reads in the
past"). A line with no
reply says "Forerunner closed before answering this." or "I could not answer this." with **Ask
again**; a reply that says its answer failed (`turn.failed`, l4-cred-engine L4-creds-4) has Ask
again and never Think it through. A reply that is its changes' sentences joined shows them once (L3-left-10); a reply that is those sentences and then more ('Switched the active project to Beacon. This chat stays about Atlas.', or a stop's "I did not act on …") shows the changes once, on their lines with Undo, with the rest at the end of the last line (review of l4-chat-answers, 2026-11-22: the switch showed twice in one bubble; test `active-project.test.tsx` "l4-chat-answers, run L4, fixup"). Tests:
`chat-depth.test.tsx`, `e2e/chat.spec.ts` (the waiting line and Stop). Settings, Basics: "Chat asks
first" (`human.chat_ask_above`: "before a stronger model or an answer over CHF 0.10", the line
"Below that it thinks longer when it helps, on the same model.", any amount with a point or a
comma, 0 taken; `settings-basics.test.tsx`). The change dialog reads a description with one
period, whether or not it ends with one. Settings, Advanced, Models names the longer answers'
mode "Alice · chat, thorough answers" (`MODE_LABELS.chat_thorough`; before, its raw key;
`settings-models.test.tsx`).

**Model text** (`components/RichText.tsx`; design §3.7, §3.9, §5 rule 6). Text a model wrote is
rendered through `RichText`: a chat reply (the streamed one too), the session log lines that end
in a model's words (`EventText` with `MODEL_TEXT_EVENTS`: `session.planned`, `task.finished`,
`critic.verdict`, `critic.session_review`, `chat.reply`), and the Task drawer's run reports and
review summary. Every other session line is the runtime's own words (`task.step`, a detail
line shown under Details: "wrote <path>", "ran <command>: ok") and shows exactly as it came. `RichText` renders a safe markdown
subset (**bold** and __bold__, *italic* and _italic_, `code`, "- " and "1. " lists, a "#"
heading as a bold line, a rule dropped, a table as plain lines, its cells joined by " · " and its
"|---|" row dropped (W15-41: a tester's report showed "| # | Criterion |" rows), line breaks kept
with `whitespace-pre-wrap`); a link
shows its text and its address in brackets and is not clickable. A marker formats only where a
person reads it as one (`delimited`): no letter, digit, path separator or marker of its kind
touches it on the outside, no dot joins it to a name, no path separator sits right inside it,
and a lower-case `__name__` is a dunder name. So `__tests__/a.test.js`, `app/__init__.py`,
`test/**/*.test.js`, `2*3` and snake_case stay as typed, and the nearest closing marker ends a
bold part ("**2** of **3**" is two). Nothing is ever rendered as HTML (only text nodes and fixed
elements), and text without markers comes out unchanged. No lookbehind in its pattern
(WebKitGTK before 2.40). The chat model is also told to write plain sentences
(`CHAT_PLAN_RULES`, runtime.md). Before (the live run of 2026-11-01) both showed raw `**…**` and
"**Summary**:"; then (the review of 2026-11-02) every session line went through `RichText`, so
step lines lost the underscores of `__tests__` and bolded the path between two globs. The
mobile screens still show plain text. Tests: `test/rich-text.test.tsx` (a reply through the fake
daemon's `nextChatReply`, a session line, step lines with paths and globs kept as typed, names
and arithmetic kept, two bold parts on a line, plain text unchanged, raw HTML as text) and
`test/tasks.test.tsx` (a run report with markdown in the drawer). d1109-chat-recall: the fake
daemon's `nextChatSources` gives the next scripted reply the records it rests on
(`ChatReplyView.sources`), kept on its conversation turn as `reply.sources`, as the daemon does
(`test/contracts.test.ts` "d1109-chat-recall, run C: a reply's sources"); d1109-chat-depth draws
the From line from it.

### Money

`lib/money.ts` formats `chfMicro` as "CHF 12.34" (cut to whole centimes toward zero, A01 and
ADR 0008's amendment of 2026-12-09: a figure never reads more than it holds; Swiss `'`
grouping; `chfToMicro` refuses more than two decimals and `chfInputProblem` says why, used by the
Start dialog, the task drawer, New task and Settings' money fields; test:
money-floor-a01.test.tsx) and never prints USD, a tooltip included (w8i-redo-words, W8i-wnc-usdtip, design
section 5 rule 7: `moneyTooltip` and the USD `title` of `Money`, `AboutMoney` and `SpendBar` are
gone; `SpendBar`'s tooltip is its own line in CHF, "Spent of this session's budget: CHF 0.40 of
CHF 5.00 (8%)"; test: redo-words-w8i.test.tsx). `SpendBar` shows spent vs cap with the
percentage and colours at 80 % and 100 %. CHF inputs convert with `chfMicroToUsdMicro(chf,
referenceMoney)` at the rate implied by a Money pair (default 0.80, ADR 0008). A setting whose
value is a Money pair renders as CHF. What a person reads goes through `chfWords` (W15-74): an
amount above zero under a centime reads "less than CHF 0.01", never "CHF 0.00" (nothing spent
stays "CHF 0.00"); `formatMoney`, so `Money` and `SpendBar` (a running task's spend on its row
and in its drawer, the session log's cost column, the session's meter), uses it, and `aboutChf`
/ `AboutMoney` word an estimate ("about CHF 0.40", "less than CHF 0.01"): the Start dialog, the
plan card's rows and its total (`planTotalWords`: "Less than CHF 0.01 for the task.").
`formatChf` stays the plain formatter (`BillingOrderSection` and the Updates page's evaluation
cost still use it). Test: `test/w15-words.test.tsx`. w8i-words-nc (W8e-left-73, 2026-12-03; design
§5 rule 5): `SpendBar` takes `nothingSpent`, its one line (and title) while nothing is spent; the
session page's meter passes "Nothing spent of this session's budget of CHF 5.00" ("Nothing
spent" without a cap) in place of "Spent of this session's budget CHF 0.00 of CHF 5.00 (0%)".
The fake daemon's working Sessions row names no amount while nothing is spent, as the daemon's
`spentWords`. Tests: `test/words-nc-w8i.test.tsx` (375 and 1280 px), `test/gone-words.test.tsx`
W8h-od3-sofar (now with something spent).

**Plain words (U-074).** `lib/plain-words.ts` turns the daemon's every-channel texts into what
the app says: `inAppText` drops "Say yes to confirm, or reply yes to the email." and turns "Say
undo or tap Undo in the change log." into "Undo it from Changes." (the change card's undo line,
a command's read-back, a pending chat confirmation, an Inbox card's steps), and both of the
daemon's device lines, "Confirm in the app on a paired device." and its long form "...; on the
phone with biometric.", into "Confirm on this device." (W15B-24: the short form a one-question
read-back ends in stayed; voice and the phone keep the daemon's words), and keeps the text's
lines (l4-chat-answers, 2026-11-22, L4-chat-111: runs of spaces and tabs collapse, line ends are
trimmed, a run of blank lines is one; before, every blank line became a space, so a settled chat
reply glued its paragraphs into its list; test `rich-text.test.tsx` "l4-chat-answers, run L4");
`withoutMarks` drops a
specialist's markdown from what is shown (W15B-17); `withoutUndoWord`
strips a change sentence's spoken "Undo.": the settings dialog shows its Undo button, a Chat
reply an **Undo** button for each action with an `undoToken` (`POST /changes/:id/undo`, the
outcome said under the reply), an Inbox message a link to Changes. `reviewLevel`,
`verdictLabel` and `autonomyLabel` name the tier, the critic's call and the autonomy level
(Tasks, Plan, Reviews, the new-task dialog, the project header and card). Ids are shown as
names: a setting's scope (`scopeName`: you, the agent, the project), a lesson's project, a
task's dependencies (by title), the Inbox's answered list (the answer's words, never JSON). The
Chat header says what it can be asked and that a change to a task is read back once and waits
for Yes (design §3.9). The intake card's estimates are CHF (`usdMicroToChfMicro`).

### Charts

`components/charts.tsx` draws the two charts in SVG without a library: `TrendLine` (one series,
2 px line, 8 px markers with a hover title, a dashed reference line, recessive grid, text in
the text tokens, "No data yet" when empty) for the grade trend, and `TargetBar` (one thin bar
for the measured p95, a tick for the target, emerald/red only for met/missed and always with
the word beside it; blue when there is no target) for the Performance view. Both follow
`data-theme` for dark mode; the numbers always stand in a table next to the chart.

### Shell, palette, shortcuts, theme

**The header while work runs (design §3.1, §6; `shell/ShellBars.tsx`).** The bar is **Home**,
**Inbox** (the badge's label says "N need you") and **More ▾** (Memory, Extensions, Changes,
Performance, Updates: the same routes, `MORE_NAV`), with a gear link for **Settings**. The
switcher's label is the project on screen (`/projects/:id/...`), else the active project.

**The run indicator (d1109-run-visible, U-096; D8 of ADR 0118: "it should at least be very clear
to a user when a run is ongoing ... no matter where the person is").** One element,
`shell/RunIndicator.tsx`, says what runs now in the daemon's words: a bar directly under the
header (`run-indicator-bar`, role status: a pulsing dot, `RunningView.text` such as 'Quote page ·
the coder works on "Style the page"', the time since its state began, **Stop ▾**) on every route
and at every width, never inside the collapsed menu. It replaces the header's running chip
(`RunningChip`, 'Alice is working on ...', which named the agent, not the project) and its
**Stop all (N running)** button. The store's `running` list comes from `GET /running` at start
and from every `run.changed` frame on `/events` (and the poll), so a task, a review, a wrap-up
or a stop asked for change the words without a reload; a frame whose entries or their
`nextProject` changed (a start that waits behind a session, or left that line) also re-reads the
project cards, so the waiting project's line says 'Starts after the session on "Quote page"'
without a reload (the daemon also sends that project's `project.changed`). **Stop ▾** opens a menu headed by the
words (and, for the critic's monthly check, `explain`: what it is for, in the form of the
credential it runs on) with **Stop after this task** (`POST /sessions/:id/pause`), **Stop now**
(`POST /sessions/:id/stop`, asked once) and **Stop all** (`POST /kill {scope:"all"}`, asked once:
"Stops every running session now. No session starts until you allow it again."); the entry's
`stop` list says which apply (none for a session that waits, Stop now and Stop all for a stop
already asked for and the monthly check, whose Stop now reads "Stops the check at once. This
month's report is not written.": it has no task to send back to Ready). A person's session that ended to wait for its Claude
credential with its continuation kept reads "Beacon · waiting until 15:40, then it goes on" with
**Cancel** (`POST /projects/:id/continuation/cancel`; "Nothing starts when Claude is back; its
tasks wait for your Start.", `CANCEL_WAIT_EXPLAIN` from `daemon/run-wait-words.ts`, a file with
no imports: `run-words.ts` reaches Node modules through `task-words.ts`, and importing it into
the browser build blanked every page, `test/browser-imports.test.ts`). The text opens the
session. While a session runs `document.title` is "● Quote page · Forerunner" (a project's
session first; the monthly check alone: "● The critic's monthly check · Forerunner"; a waiting
one leaves it "Forerunner"). The same element in its **block** form is Home's and the Overview's
**Working now**, and in its **compact** form the first line of Talk (`ConversationPanel`, whose
modal covers the header). One place per fact (l4-starts-sessions, L4-money-208, D8): a wait
that goes on by itself keeps its Cancel and the Cancel's line on the bar and Working now only,
the project's line (`ProjectStatus`) says the wait with no button of its own; a working
project's line is the bar's `what` with the count (the daemon's `statusLine`); the session
page's Current task reads the bar's entry for the session while no task's run is in flight
(`currentWords`: 'The critic checks "X"', "Plans the session", "Picks the next task"; it read
"Choosing the next task…" during a review); the Overview's Last result during a project's first
session reads "Running now: Open the session" (`last-result-running`, from the card's `working`),
not "No session yet."; while a start of the project waits behind another project's session
(the card's `startsAfter`, L4-money-209) the header offers no Start session, the line's Cancel
(its title the action's `explain`) drops it, and the Start dialog says the daemon's sentence
for a start already in line. Tests: `test/run-indicator.test.tsx` "l4-starts-sessions, run L4",
`e2e/smoke.spec.ts` (one Cancel outside the bar at 1280 and 375 px; the fake daemon's
`POST /__test/waiting` seeds the wait, its `runReview` the critic's review).
w8i-words-nc (W8e-left-67, 2026-12-03; design §5 rule 10, one place per fact): the line's Cancel
(`CancelWaitButton`, `ProjectState.tsx`) shows what it does as visible text beside it
(`project-status-action-explain`; before, only its title); the Overview's Last result, while a
start of the project waits in line or is kept for later (the card's `startsAfter`, or `startWait:
'kept'`) and no session ended yet, reads "No session yet: yours waits to start (see above)."
(`NO_SESSION_YET_WAITS`, `last-result-none`; before, "No session yet."); while the project's
session waits to go on (a `waiting` entry in Working now), the Last result's stored wait sentence
("Waits until 09:30 (...); then your session goes on.") reads "It waits to go on (see Working
now)." (`pointAtWorkingNow`), the rest of the result as written. The Inbox's Done line of a Yes
that was not applied (`change_card.not_applied` or the executor's `verdict: refused`) is the
card's line alone, with no "Done:". Tests: `test/words-nc-w8i.test.tsx` (375 and 1280 px),
`test/project.test.tsx` "l4-chat-answers, run L4: Last result after Cancel". In Inbox > Answered
that line keeps the amber of its first place (`answered-line` with `data-not-applied`; before,
the list's grey, as an answer that was done; w8i-redo-minor-b, W8i-wnc-notapplied), and a change
card's Yes that was applied reads the change's sentence ("Done: Set who merges ... after
review."; before, 'Done: You answered "yes".'; W8i-wnc-answered), in the Done line and under
Answered, without the spoken "Undo." the daemon drops (`withoutSpokenUndo`, review fixup B1).
A paused card's cut replies are its "Where it stopped" list (`request-list`), its body two
sentences (W8i-tc-replycut, review fixup B2). Tests: `test/redo-minor-b-w8i.test.tsx`.
w8i-words-nc (W8e-left-72): the fake daemon's `repo.create` meets GitHub's refusals as the daemon
does when `state.repoCreateFails` is set (`{ status, message }`, or `{ firstPush: true }`): the
Yes answers `refused` with the daemon's sentence from `@forerunner/runtime/loop/repo-create-words`
and nothing is linked (`Planned.failsWith`); `test/create-repo.test.tsx` "w8i-words-nc, wave 8".
w8i-tests-carried (W8e-left-71): an organization the account may not create in (`{ status: 404 }`
with an owner typed in the dialog other than "alice") reads the organization's sentence in the
dialog, and the card names that owner ("w8i-tests-carried, wave 8: Create a repository in an
organization you may not create in", here and in `real-daemon-repository.test.ts` on the http
stand-in with an organization alice is no member of: its POST /orgs/:org/repos answers 404).
w8i-tests-carried (W8h-win-flake2): in `test/project-overview.test.tsx` what appears after a click
waits on the fake daemon's answer for up to 10 s (`ANSWER`), as its slow cases did; findBy's
default 1 s ran out on windows-latest while the whole UI suite took 1957 s ("pr-preview-error"),
and the Preview case also waits for its POST to reach the fake daemon before reading the row.
W8i-win-flake3: that case still failed on windows-latest (Desktop app run 47123901357, head
537dc8e9): the POST never came. The Overview reads its pull requests twice when it opens
(`useAsync`, then `RepositoryFiles`' version effect), and the rows show from the first read. On
a loaded runner the test emptied the fake's list before the second read was sent; that read
answered with no rows, React took the row away, and the click landed on a detached button. A
re-read with the same rows keeps the same keyed row, so a person's click is not lost; only a
test that changes the fake before the click can lose it. The fake now has
`pullRequestGoneAtPreview` (`<project id>#<number>`): the preview press takes that pull request
off the list when the POST arrives, as the daemon's `ProjectPullRequests.preview` reads GitHub
at the press, and is refused. Rule for these tests: change what the daemon finds at the moment
of the press (a press-time knob such as this one or `pullRequestPressFinds`), not before the
click on a row that a re-read could replace. The case "W8i-win-flake3: a read of the list that
answers between the rows showing and the press ..." holds the second read
(`holdSecondRead`), answers it after the knob is set, and then clicks. With 537dc8e9's steps it
fails as Windows did ("expected [] to have a length of 1").
The Inbox's Done line offers **Start** (V-6, `DoneStart`) when the
answer readied work for the person's next Start (`HumanRequestView.startOffer`) and no session of
that project runs or waits (the same `running` list); it opens that project's Start dialog.
The page of a session that ended to wait for its credential shows the daemon's
`SessionView.waitBlock` (`session-wait`) with Cancel, or after Cancel with **Continue**, which
opens Start with the rest of that session and what is left of its budget; its hint then reads
"What is left of that session's budget is filled in: it goes on with that, never more." (the
daemon sets a continuation's budget to what is left), not "The project's default is filled in."
Tests: `test/run-indicator.test.tsx` (every route at two widths, the menu, `run.changed`, the
waiting entry, the title, Home, the Overview, Talk, the session page's wait block, the Done
line's Start), real-daemon "d1109-run-visible, run C", `e2e/smoke.spec.ts` (two widths).

While stopped, the bar "Sessions are stopped" offers
**Allow sessions again** (`POST /kill/resume`) and **Continue where it stopped** (resume, then a
session on each project the answer's `stoppedProjects` names, the projects whose sessions Stop
all ended (never one the person undid or stopped themselves), while its start check would run
something; an older service without the field: every
project with work, as before; later #60: it started every project with work, so stopping one and
pressing it started the others too; test `test/shell-live.test.tsx`, real-daemon "Continue where
it stopped starts only what Stop all stopped"). `/me.provider` null shows
"Claude is not connected: planning and tasks need it. You can still add tasks. [Connect]"
(`/setup`), on every page but `/setup` itself, where Connect points (later #63). The project cards stay live: `project.changed` upserts one, `inbox.changed` (in SSE
mode, or when the count moved) and a session's start or end re-read the list
(`coalescedRefresh`: never two reads at once). The install-wide `/events` frame
`session.changed` carries `{ type, payload }` (server.ts `onSession`): `parseDaemonEvent` reads
it as `session.activity`; before, it failed the session view's schema and was dropped, so the
shell never heard of a session in SSE mode. The fake daemon's `/events` now sends that same
shape (and no `session.event` lines, which only a session's own stream carries).

The header shows the project on screen on a project page (design §3.1) and the active project
elsewhere, the one of every channel (U-056; corrected 2026-11-22: "always the active project" was
no longer true since design §3.1's change): at start the one
`/me.activeProjectId` names (the daemon's record) over this window's stored choice, and the
switcher, the palette's "Switch project" and a new project from the dialog run
`project.switch` (Home's Open no longer does, later #61) (`switchActiveProject` in `store/context.tsx`, `source: "ui"`,
logged in Changes) so chat, voice and the phone use it too; opening a project page does not
switch it, and that page's Chat tab sends `projectTab: true` so its turn is about that project
(the button opens a switcher listing every project and "+ New project"), the nav (Home, Inbox with the blocking badge, Memory, Extensions, Changes,
Performance, Updates, Settings; collapses behind a menu button under 768 px), the connection
badge, the palette button and the kill switch (`POST /kill {scope:"all"}`; the button then
reads "Resume" and posts `/kill/resume`), plus the kill banner and the restart banner.
Above the header, as the window's first child and outside the scrolling `<main>` (so on every
page and through navigation), `shell/DesktopControlBanner.tsx` shows desktop control while
`desktopControl.active` (spec S.32, ADR 0067): white on red with a yellow rule,
`role="alert"`, "Desktop control active", the agent's name (from `agents`, the id when
unknown), the application ("the desktop" until the controller names one) and the session as
a link to `/sessions/:id`, with "Stop desktop control" (`POST /desktop/revoke`: interrupts and
refuses desktop actions until resumed; the sessions keep running, unlike "Stop all"). After a
stop (from the banner, the tray or the route) an amber line says desktop control is stopped,
with "Resume desktop control" (`POST /desktop/resume`); a revoke by the Extensions panel shows
no such line (the panel is where it is undone, and resume alone would not undo it). A failed
stop keeps the banner with the error.
`Ctrl/Cmd+K` opens the palette (`shell/commands.ts` builds navigation, "Switch project: …", New
project, "Start session: <project>" (opens `StartSessionDialog` from the shell, U-077; it names
the project the dialog starts: the one on screen, hint "the project on screen", else the active
one, "the active project", since opening a project from Home does not make it active, later #61),
theme and shortcuts commands; `filterCommands` matches every word). As the header (later #59):
**Stop all (N running)** is listed only while something runs and opens the run indicator's own
question (d1109-run-visible: the menu's Stop all, asked once), so nothing stops before "Stop all"
in it; while sessions
are stopped it is **Allow sessions again** (`POST /kill/resume`); before, "Stop all sessions" was
listed while nothing ran, stopped at once and read "Resume all sessions" when stopped (test
`test/polish-screens.test.tsx`). The header's
palette button reads `paletteShortcut(config.platform)`: "⌘K" on macOS only, "Ctrl+K" on
Windows and Linux (U-077).

**Small fixes (U-077).** The setup assistant says where a pasted key is kept as `/health`'s
`vaultBackend` reports it (`vaultWhere`: the OS credential store only for `keyring`, "an
encrypted file on this computer" otherwise) and prefills the name the daemon sends (empty for its
placeholder, `shownHumanName` in `daemon/human-name.ts`). A failed **Check for updates** says
"the last check failed" and why, not "not checked yet". The Cancel-task dialog's buttons read
**Keep task** and **Cancel task**. Extensions' empty Specialists group says the built-in
specialists are not extensions and links to Settings; the note after adding an extension that
waits for approval goes once it no longer waits (approved here or in the Inbox, denied,
removed). The start dialog shows the daemon's 409 under Stop all (`KILL_ACTIVE_START_MESSAGE`).
Shortcuts (`shell/shortcuts.ts`): `g h` Home, `g i` Inbox, `g s` Settings, `g p` active
project, `g m` Memory, `g e` Extensions, `g c` Changes, `g t` Performance, `g u` Updates, `?`
help, `Escape` closes; sequences are ignored inside text fields, chords with a modifier are
not. Theme: `system | light | dark`, resolved to `<html data-theme>` and `color-scheme`;
`styles.css` binds Tailwind's `dark:` variant to that attribute with `@custom-variant`.

**Talk shows the conversation of the project on screen (design §3.9).** Typing in Talk is the
shared `Conversation` for the project of the page (`/projects/:id/...`; the conversation outside
any project elsewhere), with "About <project>: the same conversation as its Chat tab." above it,
and a voice session starts on that project; before, Talk kept its own lines, lost them on a
reload, showed read-backs and "Undo." as plain text and acted on the header's active project.
Spoken lines of the current opening show above it as they come (`conversation-lines`); the
stored spoken turns from that moment are left out of the thread (`hideVoiceSince`) so none
shows twice. Voice unavailable is said plainly (U-075: `VOICE_NOT_INSTALLED` "Voice is not
installed. Install it in Settings → Voice, or type below.", `VOICE_NO_MIC_WINDOW`,
`VOICE_MIC_FAILED`, `VOICE_DID_NOT_START`), never the provider's reason with module or secret
names.

**Conversation and the global hotkey (spec O.1, ADR 0064).** `shell/ConversationPanel.tsx` is
a dialog opened by the desktop shell's global hotkey (`forerunner://hotkey`, see "What the
Tauri shells inject"), the palette's "Talk to your agent" entry (hint: the chord) and the
header's Talk button (opens without starting voice). Every voice request (a hotkey press, the
palette, the panel's Talk button) toggles a push-to-talk turn through the daemon's `/voice`
routes: `GET /voice/status`, then `POST /voice/sessions { mode: "push_to_talk", replyMode,
projectId? }` once per panel (reused for later turns), `POST …/press { pressed: true,
replyMode }` (every press says it), the microphone
(`shell/voice-capture.ts`: getUserMedia + ScriptProcessorNode, 16-bit LE mono PCM, base64)
posted chunk by chunk to `…/audio`, one post after the other (the daemon appends chunks in
arrival order); the next request (or Send) stops the capture, waits until every chunk of the
turn was posted (the daemon's loop drops audio that arrives after the release), posts
`{ pressed: false }` and polls `GET /voice/sessions/:id` (500 ms, at most 60 s) until the turn
count grows (a press answer has no `recentTurns`, so a last `GET` fetches them when needed);
every ended turn in the answer's `recentTurns` not applied yet then completes its
lines (not only `lastTurn`: without the event stream, a turn cut short by a barge-in while the
panel waited for it would otherwise be lost), and a turn with nothing heard, no reply and no
error adds no "Agent:" line. A press while a session is live posts the press first, with no
status read before it, so a barge-in reaches the daemon at once. A press counts only when the
daemon's answer names a newer turn that is `listening` (the daemon queues a press that comes
while the last turn transcribes and answers once the new turn listens, `voice.md`); otherwise
the panel undoes the player's silencing (`interrupt()` returns the undo, compare-and-restore: it
leaves a bound a later press raised and a turn a real `barge_in`, `error` or cut-short
`turn_end` silenced in between) and, if it was waiting for a reply, goes back to waiting for it.
A press that gets 404, or 409 "has ended" (the daemon restarted, the session was stopped
elsewhere), forgets the session, takes the old player's audio output over
(`player.detachOutput()`: made in the click, it may start, where one made after the awaits may
not) and tries once more through the status read and a new session. A turn cut short by a press
while it transcribed carries its words into the next turn (`voice.md`): its `turn_end`
(`continued`) announces nothing, and the next turn's line is marked "(continued)"
(`data-continued`, from `transcript_final.carried`, or from the record's `carriedFrom` when the
panel only polls).
The text itself shows as it comes, from the session's event stream (below; the player hands
every frame but `audio` to the panel's `onFrame` after its seq check, so a reconnect's replay
shows nothing twice): the human's line from `transcript_partial` (italic, `data-partial`, as
often as the STT gives partials: faster-whisper re-transcribes once a second while the button
is held, a cost the daemon pays anyway) and then `transcript_final`; the agent's line from the
first non-empty `model_delta` (the conversation agent's sentence gate sends whole sentences
after an empty first piece, which adds no line), each finished `sentence` its own span and the part of the next sentence
generated so far after it (`consume` drops a sentence's text from that tail; the splitter's
sentences are trimmed substrings of the deltas). The sentence being heard is marked
(`data-speaking`, a highlight, `aria-current`; not a live region): the player's
`onSpeaking(turn, sentenceIndex)` fires by a timer when a sentence's first chunk is due at the
speaker (its scheduled start), not when the frame arrived, and silencing cancels what is not due
yet. The mark is cleared by the player's `onSpeakingEnd(turn)`: once the daemon said the turn's
audio is complete (`speaking_end` or `turn_end`) and the last node scheduled for it has ended,
not at the daemon's `turn_end` (the window plays on after it) and not when the queue runs dry in
the middle of the turn (an underrun); a reply cut short clears it at once. The visible lines are not a live region (they change with every
delta); a visually hidden `role="log" aria-live="polite"` (`conversation-announcer`, the last 20)
announces the human's final words, each finished `sentence` of a reply in text (a spoken
reply's sentences are heard; announcing them would talk over the TTS; the turn's mode comes from
its `turn_start`), every `error` in either mode, the end of each reply ("End of reply.", "Reply
interrupted; the rest was not spoken.", "Reply stopped.") and a typed chat's reply once it is
complete. A reply cut short (its `turn_end` carries
`unspokenText`) shows what was heard, then the unspoken rest (`conversation-unspoken`): a small
muted "not spoken" pill first (`conversation-unspoken-marker`, neutral-600 on neutral-100 in
light, neutral-400 on neutral-800 in dark, both above 4.5:1), so where speech stopped is
visible, then the words in the line's normal colour with a subtle dotted underline. No
strike-through and no grey text: the real-voice run of 2026-10-26 found struck-through text
hard to read, and the review of the first fix found a marker only at the end left the two parts
indistinguishable. The announcer still says "Reply interrupted; the rest was not spoken.". One
stopped with nothing unspoken (a text reply)
says "(stopped)". The lines of a voice turn are keyed by session and turn
(`<session>:<turn>:<role>`): the `voice.turn` frame and the polled record update them and add
them only when the stream showed nothing (no EventSource). **The reply mode** ("Reply:
[Voice | Text]", the `voice-reply-mode` `SegmentedControl` from `components/ui.tsx`: a
`role="radiogroup"` named "Reply" holding two visually hidden native radios, so one tab stop
and the arrow keys move the choice; the chosen side, `data-checked="true"`, is a raised pill
(white with a neutral-500 border, bold and a shadow in light; neutral-600 with white text and a
neutral-400 border in dark), not blue, so it does not read as a second primary button beside
Send; every side's text is above 4.5:1 and the chosen pill's outline above 3:1 against the
track in both themes, which `test/contrast.ts` checks from the class names; it replaced a "Reply in text" button with `aria-pressed` that did not read as
a toggle; `UiState.voiceReply`,
remembered per install like the theme under `STORAGE_NAMES.voiceReply`, default Voice) is sent
with the session start and with every press; the daemon applies it to the turn the press
starts (`voice.md`, "Reply in text"). In text nothing
plays and nothing is measured as heard (no audio frame comes; the release is forgotten at the
turn's `turn_end`). While a reply is generated or spoken (phase `waiting`) Talk and the hotkey
stay available: the press is the barge-in (`startTurn` bumps `waitRef`, so the release still
polling for the previous turn stops without touching the phase), which in text stops the
generation. The press silences more than the turn being played: `player.interrupt()` drops every
turn up to the newest one a frame named (the turn barged in on may still be thinking, with no
audio yet), and `player.silenceBefore(turn)` with the turn the press's answer names drops every
earlier one, so no late chunk of a turn cut short plays. The reply is
also heard: from the session's start the panel follows `GET /voice/sessions/:id/events`
(EventSource with `?token=`, `afterSeq` = the session's `lastSeq`; `shell/voice-playback.ts`)
and plays every `audio` frame (base64 16-bit LE PCM at its `sampleRate` and `channels`,
decoded with `decodeFrame` from `lib/speech.ts`) back to back through Web Audio, in arrival
order, behind a jitter buffer. A turn starts once `JITTER_START_MS` (200 ms) of audio is in
hand, or earlier once the buffered sentence is known to be complete (a chunk of the next
`sentenceIndex`, `speaking_end`, a normal `turn_end`) or nothing came for `JITTER_IDLE_MS`
(250 ms). A chunk that arrives after the queue ran dry inside a turn is an underrun: the turn
re-buffers to the target before resuming, so late audio (the real-audio run of 2026-10-26: a
gap inside a word at every late 100 ms chunk; the cause, `voice.md` "Known issues") pauses
once instead of at every chunk. When the late chunk belongs to the sentence of the last chunk
scheduled, the target first doubles, up to `JITTER_MAX_MS` (1 s); at a sentence boundary it
stays (that pause is the model or the TTS starting the next sentence, not the rate). The
target lives as long as the session's player and never shrinks (`player.bufferTargetMs`).
`player.interrupt()` silences what plays and drops what is buffered; `startTurn` calls it
before anything else, so a Talk press stops a reply the window still plays after the daemon's
turn ended (its buffer and lead: up to ~1.35 s once the target grew). Buffered
audio starts `PLAYBACK_LEAD_MS` (50 ms) after the context's current time, or right after what
still plays, so a main-thread stall between scheduling and rendering does not clip it into a
click; queued chunks follow without a gap and without a fade (consecutive chunks are one
waveform; a fade would dip every chunk). The cost is first-audio latency: about 200 ms of TTS
output at a session's start (with a fast TTS little more than the time to produce it, since
the daemon's sink sends the first 300 ms at once; `voice.md`), up to 1 s after underruns. The player keeps the last frame `seq` it
acted on and drops anything at or below it: an EventSource reconnects by itself (a stream
hiccup) and the daemon resumes after the `Last-Event-ID` it sends, but a replayed `barge_in`
must never silence the reply playing now. A `barge_in`, an `error` and a `turn_end` whose
latency says `interrupted` silence what is queued only when they are for the turn being played
(that turn's late frames are then dropped); `voice.stopped` always silences and also closes the
stream (the session is over; an open EventSource would reconnect every few seconds); a normal
`turn_end` lets the queue finish. The AudioContext is created and resumed synchronously at the
start of `startTurn` (`createVoiceOutput`), before its first await: in the Talk click itself,
and for the hotkey and the palette in the render their press causes (a global shortcut from
the shell carries no user activation in any case); the session's player then keeps it and a
later Talk only resumes it. What the human heard is measured here (`voice.md`, "Real-audio
run"): Send or the hotkey's release calls `player.turnEnded()` before anything is awaited, and
the next turn's first chunk posts `POST /voice/sessions/:id/heard { turn, heardFirstAudioMs }`
once: its scheduled start in context time mapped onto `performance.now()` (both read at
scheduling, when the buffer starts, so the buffering is included), plus `baseLatency` and `outputLatency` (consecutive stages), minus the release;
a turn played while the context is not `running` (its clock frozen) is not measured. A released turn that
ends without audio is not the reference for the next one. The page's clock is a seam too
(`realtime.now`). Nothing else plays these frames: the
desktop shell has no native audio path (`media.rs` only grants the microphone), so there is
no flag to defer to and the webview's player is the only one; without EventSource or Web
Audio (jsdom without the test seams) nothing plays and the text still shows. The seams are
`AppProvider`'s `realtime` (`useRealtime()`), the same as the speech player's. Closing the
panel (or unmounting the shell) stops the capture, silences and closes the player and posts
`…/stop`; a turn that is still
starting when the panel closes (status, session start, press, the microphone prompt) notices
it after every step and undoes what it began, so the microphone never stays on behind a
closed panel. The Android app's own Settings screen carries a "Global hotkey: unavailable"
row with the same reason (`hotkeyUnavailableReason`) and points to Chat. When voice is unavailable (the status's reason, a
503 from the start, a denied microphone, or a window that cannot capture audio) the panel
shows why and focuses the text input, which talks to the same agent over `/chat/stream`.
The chord's release is ignored. `shell/hotkey.ts` holds the chord grammar (the shell's, case
for case: both run `test/hotkey-chords.json`), `formatChord` (Ctrl on Windows and Linux, Win
on Windows) and the `HotkeyBridge`: live (`invoke` + `listen` from `@tauri-apps/api`) only
inside the Tauri shell on a desktop platform, otherwise an unavailable bridge with the reason.
Tests provide a bridge through `HotkeyContext` and a microphone through
`VoiceCaptureContext`. Settings → Global hotkey (`shell/HotkeySettings.tsx`) shows the chord,
whether the OS holds it ("active" / "not registered" with the shell's error), validates a new
one client-side (reason under the field, "Will register …" preview, Save disabled while
invalid), sends the canonical chord with `hotkey_set`, offers Reset to default and follows
`forerunner://hotkey-changed`; in a browser, the approvals page or the Android app it reads
"unavailable" and why. The chord is a per-install shell preference, not a daemon setting, so
it does not run through the command registry.

**A task larger than one session in its turn, and the pause card (d1109-oversize-pause, ADR
0115 appended).** The Start dialog's `planSentence` names the larger task at its place: with tasks
before it, "..., then works on "X" with what is left." (the tasks that become ready meanwhile come
after it, so they are not counted before it); first in order, `oversizedPlanClause(title, true,
oversized.comesAfter)` ('This session works on "X" until its work budget is used; "B" runs after it
only if budget is left.'). The amber note shows the daemon's `oversized.sentence` and, under it,
`oversized.afterSentence` (`start-session-comes-after`); `BlockerLines` lists no `after_large`
task (they are in that note). The Inbox's budget card needs no change of its own: its words come
from `requestWords` (the checks clause, the no-progress question with Continue's `input: "note"`,
whose note box sends `{ choice, note }`), as the fake daemon renders them; the fake daemon's start
check also takes a needs_human task whose open budget card a start continues (`fakeContinuing`),
and its `POST /sessions` closes that card as the daemon's `closeByStart` does (withdrawn with
`outcome: "went_on_at_start"`, so Answered reads "Your session of HH:MM went on with it.") and
moves the task to ready.
Tests: `test/d1109-oversize.test.tsx` and `test/inbox.test.tsx` ("d1109-oversize-pause, run C"),
`test/real-daemon-sessions.test.ts` ("d1109-oversize-pause, run C").

### Who starts a session (d1109-starts-engine, ADR 0118)

The screens never promise a start an action does not make. The Start dialog's plan sentence
counts the followers the work budget does not hold apart ("; 1 more waits for a later Start.",
`StartCheckView.laterBeyond`) and says under Start that work made ready while it runs joins it
only if its budget has room (`start-session-join`). The Tasks tab's Make ready and Resume explain
"Ready to run: the running session takes it if it fits, else your next Start." and "It is ready
again: ..." (`lib/task-actions.ts`), and every action's line comes from the daemon. Settings has
the project's "When work is ready" (`start_by_itself`: "Wait for my Start" or "Start a session by
itself", `SettingsFields.tsx`). The client's `cancelContinuation(projectId)` is `POST
/projects/:id/continuation/cancel`, and `startSession` takes `continues`. While the work's
Claude credential rests and nothing is kept, the Start button reads the check's `startLabel`
("Start at 15:40"); a Start then answers `kept` and the dialog's notice is the daemon's sentence
("A session of Quote page starts at 15:40.", no Open the session). The Inbox's explains come from
the daemon read when shown (a running session, the hands-off setting); the fake daemon mirrors
them from its sessions and `start_by_itself:<project>` setting, gives `startLabel`, and keeps a
Start on a startable wait as the daemon does. The billing order's
resting line says "your session that waits for it goes on then". The fake daemon answers cards as
prepared (`change_card.start: "waits_start"`, so their Done lines read "...: it runs at your next
Start."; Mark done anyway only when work after it can run), cuts `later` by the work budget into
`laterBeyond` as `cutFollowers` does, refuses `continues` on a session with nothing left, and
answers the cancel route with nothing waiting. Tests: `test/polish-screens.test.tsx` ("a follower
the work budget does not hold"), `test/tasks.test.tsx` ("Make ready and Resume say they start
nothing"), `test/inbox.test.tsx`, `test/real-daemon-*.test.ts` ("d1109-starts-engine, run C",
"credential-limits" S-10 cases).

### Fake daemon

A task paused at a budget (ADR 0112) reads as the daemon words it, "Paused at its budget" (or the limit its card names), since the fake builds every task's `display` with the daemon's own `taskDisplay`; `test/inbox.test.tsx` and `test/real-daemon-budgets.test.ts` ("a budget stop is a clean pause": the stand-in's wrap-up, no critic call, the run's report in the drawer) check it on both sides. A session a pause at this month's cap ended reads "Stopped at this month's cap" (the daemon's `statusText`, which the session page shows as it comes) with "Stopped at this month's cap of CHF ..." in its result and Update; the fake simulates no budget stop, so only `test/real-daemon-budgets.test.ts` ("a session ended at this month's cap names it") checks it.

d1109-sessions: the fake serves `GET /projects/:id/sessions` from `state.projectSessions` (each
project's ended rows as the daemon words them; Atlas has its session and a planning call) with
the working rows read from `state.sessions` in the project status's own working sentence (as the
daemon's `workingWords`), the daemon's cursor shape, 404 "No such project." and the 400 for a
cursor it cannot read; `state.projectSessionsChat` holds the chat line; `GET /sessions/:id/tasks`
reads `state.sessionTasks`; the summary carries `sessionCount`.

Sessions in the fake carry the real view's `stopReason` and `statusText` (design §3.7): a
started one reads "Working", `POST /sessions/:id/stop` ends it `stopped` with the stop reason
`you`, "Stopped by you" and a `session.stopped` line that is no error, as the daemon's Stop now.

`test/fake-daemon.ts` exports `createFakeDaemon(options)` (a Hono app over `test/fixtures.ts`
with mutable state: the agents (`POST /agents/:id/rename` as the daemon answers it, U-025: 404
unknown, 403 `forbidden` for another human's agent before the body is read, 409 `conflict`
with cause `validation` for a non-principal, a name `RenameAgentBody` refuses or one of the
human's other agents' names in any case, the same name unchanged, `agent.changed` emitted),
projects, tasks, sessions, events, requests, messages, kill flag, pending
chat confirmation, extensions, the daemon version, model watch reports, reviews, lessons,
consolidation proposals, the change log, pending commands, the queue, data assets, milestones
(`POST /milestones/:id` mirrors the daemon: the version check and a required reason, 409
`conflict` otherwise, the human as author), sources and their candidates (the `/sources`
routes: a scan of a fresh source finds two candidates named after the locator, one an
existing install, a scan of the fixture source changes nothing, accepting a proposal adds a
project card and emits `project.changed`, a token value instead of a reference is refused
with the daemon's message), the human's devices (`/devices`: `DEVICES` with this install
marked; `POST /devices/pairing` answers the `PAIRING` fixture with `expiresAt` ten minutes
after its `now` option, the wall clock by default, and counts pairings; `pairingAvailable:
false` makes it a daemon without a state service, 503 `unavailable`; `pairing` replaces
fixture fields such as the service URL; revoke marks the row, 400 for the current device, 404
unknown, and answers `via: "store"` with `revokeServiceError` set); the setup assistant's
routes (ADR 0092: `GET /setup` answers a set-up install unless `setup` overrides it, so the app
opens where a test mounts it; a pasted value is valid unless it contains "bad", a GitHub token
in the Claude step and an Anthropic credential in the GitHub step are 400s, finish answers
`restarting` when a key was stored); decisions, the peer feed
and docs are served read-only;
`GET /performance` serves the `PERFORMANCE` fixture in the runtime's `PerformanceView` shape
with the query's window and project, 400 for a bad `days` and 404 for an unknown project, as
the daemon answers; with a project, the slider position Settings left in
`state.speedQuality` shifts each mode with `offsetApplied` one step, held at its `maxEffort`,
and sets `effortOffset`; an effort `model.settings.set` left in `state.modelSettings` with
source `agent` for planning, text chat, `coder` or `researcher` is the base it shifts, with
`effortSource: "agent"`) and
`startFakeDaemon({ port })` (`@hono/node-server` on 127.0.0.1). Its `/health` answer is the
`HEALTH` fixture with the extension counts derived from the extension state (3 enabled, 1
pending with the fixtures). It requires the bearer token on every route (and accepts `?token=`
on the two SSE routes), answers CORS, records every POST/PUT/DELETE at `GET /__test/calls`,
resets at `POST /__test/reset`, can push an event with `POST /__test/emit`, can hide routes
(`missingRoutes` option or `POST /__test/missing`: a path and its children answer a typed 404
"no route"; the real daemon registers no `notFound` handler and answers Hono's plain-text 404,
which `isRouteMissing` reads the same way) and can fail exact routes with a status and body
(`failing` option or `POST /__test/fail`). `POST /sessions` starts a scripted run (six events
including a warning and an escalation, `eventDelayMs` apart, then `completed`) and answers
the real daemon's `202 StartSessionView`, parsed with its schema (`startOutcome: "queued"` or
`"deferred"` answers no session, U-003); `POST /projects/:id/data/import` answers the
runtime's `ImportResultView`, parsed with it (U-006);
`/chat/stream` streams word tokens and scripts a read-back confirmation when the text contains
"start a session", answered by "yes"/"no"; the yes begins a session as `POST /sessions` does
(`beginSession`), replies with the daemon's sentence ("Started a session on Atlas (up to CHF
5).", action kind `session.start`) and the conversation's turn carries that session's
`sessionId`, which the turn links (Open the session), as the daemon's conversation view does
from the start's change log row; like the daemon (W15-29), `POST /chat` and `/chat/stream` emit
`project.changed` for a turn that changed something and `inbox.changed` for a card waiting for
a yes, so the Overview follows a change made in Talk. The extension routes file a `capability_grant`
request in the inbox for pending installs (answering it approves or denies), widen permissions
into `pending_approval`, and emit `extension.changed`; `POST /updates/apply` emits
`restart.requested` and bumps the version `/health` reports, or, like the daemon (U-070), answers
400 `not_supported` (`reason: "installer_artifact"`) when the `updateArtifact` option names an
installer; the command routes mirror the
daemon (one card and one change log row per request, low risk acts, medium needs a yes or a
tap, high needs `{ answer: "device" }` naming the one device row the fake has, the fixture's
`ME.desktopDeviceId` (any other id is refused `approval_required` "unknown device; pair it
first" with the card kept, as the real executor does; no id, or the literal `desktop`, means
the row `/me` names, as the daemon's route does, and when `/me` names none, 409 `conflict`
with the daemon's message), `confirm: "tap"` runs a medium change at once, the `SOURCE_OF` mapping
`text → chat`, `voice → voice`, `phone → chat`, `ui → ui`, undo rows; the `me` option
overrides the `/me` answer, e.g. `desktopDeviceId: null` or a row the fake does not have). Run
directly (`pnpm exec tsx test/fake-daemon.ts`) it reads `FAKE_DAEMON_PORT`, `FAKE_DAEMON_TOKEN`
and `FAKE_DAEMON_EVENT_DELAY_MS`.

The fake's Opus fast mode (spec D.20): `state.fastMode` maps a project id to its flag, with
`null` for a flag never set; it is empty by default, so the fixtures' row counts stay. It adds
one `project.fast_mode` row per listed project to `/settings`: the value is off unless `true`,
and the description is the runtime's `fastModeDescription()`. `settings.set` with `fast_mode`
answers with the daemon's card and flips the flag on apply:
- what: "Opus fast mode for <project>";
- the old value, "unset" for `null`, as the daemon's card says;
- the new value with `fastModeEffect(value)`;
- the sentence.

The fake's `/voice` routes answer with the fixture's providers: `GET /voice/status` is
`state.voiceStatus` (the `VOICE_STATUS` answer the O.4 Extensions tests mutate) with
`sessions` counted live from the sessions below, and the `voice: { available: false, reason }`
option makes the status say why and the start answer 503. A press, audio chunks and a release make one turn
whose transcript is `state.nextVoiceLine` (else "what is next") and whose reply is the chat
reply for it; like the daemon's loop, audio counts for the turn only between the press and the
release (`lastTurn.audioChunks`); sessions and their chunk counts are in `state.voiceSessions`.

d1109-onerepo-link (ADR 0117): the fake's `POST /projects` checks a link as the daemon does,
with `fakeLinkOf` (lower-case `owner/name` for every GitHub spelling, a folder's path):
another project's link answers 409 with `inUseSentence` and its details; a repository listed
in `state.repositoryElsewhere` (by `owner/name`) answers the offer of a project that is not on
this computer (`elsewhereSentence`, Work together and Take it over by its `Elsewhere`), and
`together` or `takeOver` in the body creates it; another host answers `otherHostSentence`.
`POST /projects/:id/intake` answers 202 with a proposal, or with `background: true` (Add to it,
L4i-left-48) 202 with the status `drafting` and files the card next (`state.holdDrafting[id]`
keeps it drafting until the test calls `state.finishDrafting[id]()`), or 409 with
`openPlanSentence` while a plan is open (`draftingPlanSentence` while one is drafted, as the
daemon answers): its card is the daemon's shape (`INTAKE_OPTIONS`, a
one-task plan from the brief, `plan_only` with no `docs_target` for a project with tasks or worked
on together, `docsTarget` null in the answer). `state.repositoryOverview` (by project id) is the
Overview's line, the card's `repositoryElsewhere`; `repo.take_over` removes it (refused with
the daemon's words when there is nothing to take over or another account worked on it) and its
Undo from Changes puts it back; `state.takeOverUndoBlocked` is why that Undo would not work now
(`TAKE_OVER_UNDO_OPEN`, `_MERGED`, `_UNREADABLE`, as `RepositoryUse.takeOverUndoBlocked`
answers). Every sentence is imported from
`@forerunner/runtime/sources/repository-words`, so both sides say the same.

### What the Tauri shells inject

Before the bundle runs, a shell may set `window.__FORERUNNER__ = { daemonUrl, daemonToken,
installId, platform, shellVersion }` (type `ShellInjection` in `api/config.ts`). The desktop
shell reads `daemon.json` from the runtime directory (ADR 0011) and injects the URL and token
through an origin-guarded initialization script (see "Desktop shell" below); `installId`
namespaces the two persisted conveniences (it is not a device the daemon knows: a high-risk
confirmation names the daemon's own desktop row from `/me`); `platform` and `shellVersion`
show in Settings. The Android shell
does not reach the daemon directly (spec R): it injects `stateUrl` and mounts `src/mobile`.
The desktop CSP (`apps/desktop/src-tauri/tauri.conf.json`) already allows
`http://127.0.0.1:*`.

Besides the injected global, the desktop shell talks to the UI through Tauri IPC for the
global hotkey only (ADR 0064): the commands `hotkey_status` and `hotkey_set { chord }` (granted
to the main window by `capabilities/hotkey.json`; both answer `{ chord, defaultChord,
registered, error }`, `hotkey_set` rejects with the shell's message when the grammar or the OS
refuses the chord) and two events emitted to the main window: `forerunner://hotkey`
`{ chord, state: "pressed" }` after the window was shown and focused, and
`forerunner://hotkey-changed` with the status after a change or a failed registration. The
Android shell has no such commands; the UI's bridge is unavailable there. The desktop shell
also answers the main window's permission requests (`media.rs`): the microphone is allowed for
the shell's own pages only, so the conversation panel's `getUserMedia({ audio })` works
without a webview prompt (WebKitGTK would otherwise deny it).

### The credential policy in the fake daemon ([ADR 0120](../decisions/0120-which-claude-does-the-work.md))

The fake daemon rates `credential_policy` medium (as SETTING_SPECS) and records an ask card's
answer (`credential:ask`: Use API key granted, Wait waited) as the daemon's `syncAskAnswers` does,
so the card's Done line reads the same; the UI's real-daemon describe "d1109-cred-engine, run C"
answers the card with the option it shows.

### The policy's screens (d1109-cred-screens, [ADR 0120](../decisions/0120-which-claude-does-the-work.md))

- **Settings**: `pages/CredentialPolicySection.tsx` ("Which Claude does the work", after Accounts
  and keys) reads `GET /settings/credential-policy`; a pick goes through `executeCommands`
  (`settings.set credential_policy`), a pending one shows the read-back with **Change** (the tap)
  and **Cancel**; **Stop using it** ends a grant, with its line `credential-policy-end-grant-explain`
  (`CredentialPolicyView.grantEndLine`). Advanced keeps only the ability table
  (`credential-abilities`); the mid-session setting is gone. A read-back left unanswered when the
  person leaves Settings is answered "no" as the section goes (as the setting dialog's close
  does), so no approval card for it waits in the Inbox (W8e-left-51, `credential-policy.test.tsx`
  "leaving Settings with the read-back unanswered"). w8g-journey-tail (W8f-left-43): one whose
  Change or Cancel is on its way is answered already (the `answering` ref), so leaving before
  that answer returns sends nothing more; before, a second "no" went out for the same id and
  either could reach the daemon first (test "Change, then leaving Settings before its answer
  returns"). The setting dialog's close (`SettingChangeDialog`'s `finish`, `answerOnce`) has the same guard
  (`settings-all.test.tsx` "the setting dialog answers a change once"), as `CreateRepoDialog`'s
  has had since TM-8. `e2e/credential-start-widths.spec.ts` walks
  the presets, the read-back with its Change and Cancel, and the Start dialog with its Start at
  1280 and 375 px: each inside the window, no sideways scroll.
- **Start dialog**: `start-session-credential` (the line) and, while the first choice is out,
  `start-session-run-out` with **Use API key** (`useOtherCredential: true`) and **Start at 15:40**
  in the lean's order; the plain Start and its `start-session-explain` line are hidden then, and
  `start-session-blocked` is the stop alone. A kept start alone ("Start at 15:40") has its explain
  line begin with that label. `start-session-review-may-wait` lists a task whose budget may leave
  too little for its review (C4b-left-5). The daemon sends no `runOut` for a start that runs
  nothing or that Stop all refuses (the fake daemon mirrors it), so the dialog then shows only the
  start's own sentence.
- **Run bar** (`shell/RunIndicator.tsx`, CS-7): the run's links (Answer, Change the allowance) sit
  in `run-links` right after the words, apart from Cancel and its own line.
- **Inbox**: the plan card's `intake-credential-line`; the ask card through the generic card.
- **Session page**: `session-switch-line` under the spend; **drawer**: `drawer-run-switch`.
- **Chat and Talk** (`components/Conversation.tsx`): a hold reply's `<ids>-one-off` press and
  `<ids>-one-off-explain`; the press sends the same line with `oneOff: true`, disabled while an
  answer comes. l4-cred-screens (L4-creds-19): it also sends `heldTurn` (the held turn's id); the
  live bubble's `replaces` hides that turn while the answer comes, and the daemon drops it, so
  the question shows once (the fake's `dropHeldTurn` does the same). Tests:
  `test/credential-chat.test.tsx` (describe "the one-off press answers the held turn in place").
- **Costs**: `cost-by-credential` from `CostView.byCredential` (the fake's fixture carries it).

The fake daemon mirrors each route (`credentialPolicy` option, `startCredential`,
`credentialGrants`, `planCredentialLine`, `nextChatTurn.oneOff`/`reply`, `chatPosts`, runs'
`switchLine`, sessions' `switchLine`, costs' `byCredential`) with the daemon's words; the
real-daemon describe "d1109-cred-screens, run C" keeps it honest.

l4-cred-screens, run L4 ([ADR 0120](../decisions/0120-which-claude-does-the-work.md) amended
2026-11-22):

- **One figure (L4-creds-15).** The ask card, the Start dialog's "Use API key" line and the plan
  card's foot line say the daemon's one figure for the waiting work (`waitingWorkUsdMicro`). With
  the first choice out and "Use API key" offered, the dialog keeps `start-session-plan` (the plan
  sentence) beside the stop line (`runOutOffered` in `StartSessionDialog.tsx`), also beside a kept
  Start ("Starts at 04:28 (your subscription's limit).") while "Use API key" is still offered
  (fixup-l4-cred-screens: before, its figure named no task there); a stop with Start alone shows
  no plan sentence. Tests: `test/credential-start.test.tsx` (describe
  "l4-cred-screens, run L4"), `test/real-daemon-core.test.ts` (describe "l4-cred-screens, run L4").
- **The needs form (L4-creds-16).** A task only one credential can do here reads the daemon's
  needs label on its row ("Waits for your API key: only it can read web pages here."); the bar
  shows a waiting entry's `explain` beside its words (`run-wait-why`, `shell/RunIndicator.tsx`).
  Tests: `test/tasks.test.tsx` and `test/run-indicator.test.tsx` (describes "l4-cred-screens, run
  L4"; the fake's row words come from the daemon's `waitRowWords`).
- **Change the allowance (L4-creds-18).** The Overview's status line and the session page's wait
  block (`session-wait-answer`) show the daemon's link for the share's wait. Tests:
  `test/credential-screens-l4.test.tsx`.
- **Times in the person's zone (L4-creds-20).** `lib/time.ts` writes every time in the
  person's zone: the store's `me` action calls `setPersonZone(me.timezone)` (the phone's store
  does the same when it reads `/me`), and each helper (`formatTime`, `formatClock`,
  `formatDateTime`, `formatDate`, `formatDayMonth`) also takes a zone; `formatClock` says
  "today" by the person's day ("18 Nov, 00:30" across midnight in Zurich). An unknown zone keeps
  the computer's. Files' `copyUpdatedWords` uses `formatClock`. Tests:
  `test/person-zone.test.tsx` (the computer on UTC, the person in Zurich).
- **A kept person Start (L4-creds-26).** The Start dialog shows the daemon's "Starts at 04:28
  (your subscription's limit)." with Cancel the wait; the fake daemon's `credentialWaitNow` carries
  `startsAt` and `askFirst` as the daemon does. Tests: `test/credential-start.test.tsx` (describe
  "a kept person Start in the Start dialog").

## How to change it

- **Code the phone runs**: the phone app runs this bundle in Android's WebView, and the oldest
  one it meets (the emulator image of `android.yml`, Android 11) is Chrome 83. Vite's build target
  rewrites syntax, never library methods, so a call to `replaceAll`, `.at(`, `Object.hasOwn`,
  `structuredClone` or another built-in newer than Chrome 83 in a module the phone reaches throws
  on such a phone (A01 merge, Android run 48430368735: the Remote screen showed "replaceAll is
  not a function" and drew no change card). `test/phone-webview-methods.test.ts` walks every
  module reachable from `src/mobile/MobileApp.tsx` and fails on such a call, naming the file and
  line; use the older form (`replace` with a global pattern, `[a.length - 1]`,
  `Object.keys(o).includes(k)`).
- **Add a page**: create `src/pages/XPage.tsx`, add a `<Route>` in `src/routes.tsx`, a nav entry
  in `shell/Shell.tsx` (`NAV`) if it belongs in the header, a palette command in
  `shell/commands.ts` and, if it gets a shortcut, an entry in `shell/shortcuts.ts` (`SHORTCUTS`)
  and a case in the Shell's key handler. Load data with `useAsync` and the client; render
  `<Loading what=…>` while waiting, `<ErrorBanner>` on failure and `<RouteMissing route=…>`
  when `routeMissing` is set. Add a unit test in `test/` (render with `renderApp(route)` from
  `test/helpers.tsx`) and, for a user flow, a spec in `e2e/`.
- **Add a route to the client**: the contract changes first (`api-types.ts`, ADR); then add the
  method to `DaemonClient` in `api/client.ts` using `routePath` and the schema, the fixture in
  `test/fixtures.ts`, the handler in `test/fake-daemon.ts`, a round-trip assertion plus a
  malformed-body rejection in `test/client.test.ts`, and the call in the
  `test/real-daemon-<topic>.test.ts` file of its topic (the read sweep in
  `test/real-daemon-core.test.ts`, or a flow of its own; `testing.md`, "The real-daemon
  files"). A route the daemon does not serve yet goes into `PROPOSED_ROUTES` with its schema
  in `contracts.ts` and
  `proposedPath`; when the daemon gains it, `test/contracts.test.ts` fails until the proposal
  is removed and the page uses the daemon's shape. A screen never ships on a proposal alone:
  in 1.0.2 the Next session panel, the Docs tab and the Data tab's import did, and failed in
  the app while their fake-daemon tests passed (U-004 to U-006).
- **Mirror a runtime schema** the browser cannot import: copy it into `contracts.ts`, add the
  fixture to the two-sided parse in `test/contracts.test.ts`.
- **A new command from a screen**: build the body for `executeCommands`, show the result with
  `CommandResult` and confirm through `confirmCommand`; never bypass the card.
- **A new setting the UI can change**: extend `commandForSetting` in `SettingsPage.tsx` (and
  `SETTING_KEYS` when `SETTING_SPECS` in `@forerunner/commands` gains a key) and the fake's
  `SETTING_RISK`. The monthly jobs' `calibration` and `handover` keys (ADR 0060) are in
  `SETTING_KEYS` and the fake's risks (medium); their values are objects, edited as JSON.
  A setting with a few named positions can reuse `inputType: "slider"` with its own
  `positions` and `display`, as the speed-versus-quality slider does. A new
  D.4 field: `MODEL_SETTING_COLUMNS` and the option or number rules in
  `ModelSettingsSection.tsx`, the fake's `model.settings.set` key map and `MODEL_SETTINGS`.
- **Links that look like buttons**: use `buttonClassName(variant)` from `components/ui.tsx` on
  the `<Link>`; never put a `<Button>` inside a link (invalid HTML, double tab stop).
- **Change money display**: `lib/money.ts` and its test; keep USD out of any visible string.
- **Change the dark-mode binding**: `styles.css` (`@custom-variant dark`) and `store/theme.ts`.
- **Task transition buttons**: `lib/task-transitions.ts` mirrors `packages/state/src/workflow.ts`
  and `AGENT_ONLY_STATUSES` in `packages/state/src/repos/task.ts`; `test/tasks.test.tsx` fails
  when they drift.
- **Lint for this app** runs under `apps/ui/biome.json` (extends the root, enables
  `css.parser.tailwindDirectives`); keep every other rule from the root.

## Tests

```
cd apps/ui && pnpm typecheck      # tsc over src, test, e2e and the configs
cd apps/ui && pnpm test           # Vitest + Testing Library, jsdom, fake daemon in-process
cd apps/ui && pnpm test:ui        # Playwright, headless Chromium, fake daemon + Vite on free ports
```

`test/sessions-tab.test.tsx` (d1109-sessions, ADR 0116) clicks through Project: Sessions on the
fake daemon: More lists Sessions first and its address shows it; the count, the working row in
the project's words, each row's two lines (`HH:MM · 12 min · 2 done · Done · CHF 0.05 on your API
key`), a row opening the session's page, **Show older sessions** sending the daemon's cursor and
appending, a session ending after older pages were shown keeping every row once and in order with Show older going on from the oldest shown, the working row following the session's frames, the empty state, the chat line with
**Open Chat**, the Overview's **All N sessions** from two sessions on, the session page's **All
sessions** and **Tasks in this session** opening the task's drawer, the running task's CHF following the session's spend (one read for bookings close together, none for a frame that moves nothing), and a planning call's page.

No jsdom test may reach `node:sqlite` (w8i-redo-minor-b, W8i-tc-uiguard): Vite in jsdom refuses
any Node built-in it is asked to bundle, a dynamic `import()` included ("Cannot bundle built-in
module "node:sqlite" imported from packages/state/src/db/sqlite.ts"), and every case of the file
fails. It happened twice in w8i-tests-carried, when a runtime module the fake daemon imports
gained a value import from `@forerunner/state`'s index. `test/browser-imports.test.ts` walks every
test file without `// @vitest-environment node` through its value imports, re-exports and dynamic
imports (relative paths and `@forerunner/*` packages) and names the chain it finds, for example
`active-project.test.tsx -> helpers.tsx -> fake-daemon.ts -> request-words.ts ->
packages/state/src/index.ts -> packages/state/src/db/sqlite.ts -> node:sqlite`. Each file in a
chain is named from the repository root with `/` on every platform (`toPosix` from
`@forerunner/platform/paths`; W8i-win-pathsep: Windows' `relative()` gives `\`, and the check's
own case failed there only); one case runs the walk with Windows' `relative` so Linux sees it
too. A runtime module the fake daemon needs takes its types from `@forerunner/state` with
`import type`, or moves the value it needs into a module with no Node imports.

A real-daemon case that aborts a stream it opened through the client gives that client
`inProcessFetch(app)` (`test/real-daemon-harness.ts`; the harness's own worlds use it), not
`(input, init) => app.request(input, init)`: `app.request` ignores an abort once it has answered, so
the daemon's stream ran on after the case and a session's stream read the store the case had closed
("sqlite database is closed" in the Windows UI run at 6995f6c1). `testing.md`, "A stream a case
drops", has the measurements.

A real-daemon case that counts the GitHub writes of a press after a session ran waits for
`rt.statusBoard.settled()` before it starts counting and again after the press, in a world whose
status issue body has no 30-second timer (`FORERUNNER_STATUS_BODY_MS=0` in the daemon's env): the
fake host's `settle()` waits for the host, not for the daemon's status writes (L4-github-130 in
the Windows UI run at 894b872f). `testing.md`, "A press's GitHub writes and the status issue's
timer", has the evidence.

A real-daemon case that must show which server a request reached, with which Authorization
header, puts `recordingFront(target, moves)` (`test/real-daemon-harness.ts`, U-108) before a fake
host: a plain HTTP server on 127.0.0.1 that records each request's method, path and
Authorization header, answers a path that starts with a `moves` key with a 302 to that key's
address, and passes everything else to `target`. Two or three fronts before one `FakeGitHost`
stand for different servers (a company GitHub and github.com; a second server and the address a
moved source points to): `real-daemon-repository.test.ts` and `real-daemon-skills.test.ts`
"U-108: ...". `FakeGitHost.requests()` alone would not do: one host is one address, and its log
names an Authorization header only for a token it issued.

Every doc comment in apps/ui/src sits on its member (w8i-redo-minor-b, W8i-rw-jsdoc): a block
followed at once by another documents nothing in the editor. SummaryTab.tsx's Overview doc is on
`SummaryTab` and its On GitHub doc on `OnGitHub`, `withKeys` and `ON_GITHUB_CHANGED` keep their
own, as do Conversation.tsx's `Conversation`, SessionPage.tsx's `SessionPage`, IntakeBanner.tsx's
`planningFailedLine` and DevicesSection.tsx's `splitDevices`; the client's `modelSettings` has one
doc. packages/runtime/test/redo-words-w8i.test.ts checks every .ts and .tsx file of apps/ui/src
and packages/<name>/src.

The Vitest suite runs with CI's environment on every machine (`setupFiles` starts with
`testenv/src/ci-env.ts`: no git identity, `FORCE_COLOR=1`; testing.md, "Tests run as CI runs
them"): `real-daemon-github-waits.test.ts`'s C-57 case merged on the seed repository with a plain
`git merge` and passed only where the person had a git identity (CI on c8c16fb, both runners);
its merge now names the seed's identity.

The suite, and the real daemons and git it starts, write their temp files into one folder per
run, removed when the run ends: `vitest.config.ts`'s `globalSetup` is
`testenv/src/test-tmp-global-setup.ts` (testing.md, "Where test temp files go"), and
`test/test-tmp.test.ts` fails when it is not wired. `playwright.config.ts` does the same in the
runner process (below).

`setup-assistant` covers the setup assistant (ADR 0092): a fresh install opens it instead of
Home, a set-up install and a daemon without `/setup` stay where the app opened, Settings links
to it; the walk through name and time zone, a rejected and an accepted API key checked on paste
(the field emptied, the key nowhere on the page), the GitHub link and a token in the wrong step,
finish and the return to Home; "Set up later" closes it without a credential.

`settings-voice` covers the Voice card against the fake daemon's scripted install job (the
current profile and devices, sizes and trade-offs, the confirmation before any POST, the
streamed progress and the new devices, a stream that drops mid-job resumed from the last event
(`voiceInstallDropOnce`, `state.voiceInstallStreamsAfter`), Cancel on a held job
(`voiceInstallHold`), a failed stream's error shown then cleared (`voiceInstallStreamFailsOnce`),
`reattachDelay`, the GPU fallback warning, a 409
while a voice session is open, `installProgress`; the providers in force with their reasons,
the link to Extensions and the re-read on `extension.changed`, U-023).

Settings, undo and the change log (U-056 to U-061): `active-project` (the header's switcher
and the palette post `project.switch` with `source: "ui"` and the daemon records it; the header
starts on `/me`'s project; switch by chat to Beacon, then Atlas's Chat tab: the body carries
`projectTab: true`, the task lands in Atlas, the header stays Beacon; opening a project page
switches nothing), `default-autonomy` (Settings → default autonomy 3, then New project: no
level sent, the project starts at 3), `undo-confirm` (Changes: the undo of a lowered monthly
cap shows the device card, this PC confirms with its own row, the cap is back; No changes
nothing), `undo-changes` (a Tasks-tab cancel is in the change log with its reason and its Undo
reopens the task; Changes shows "Cannot be undone now" with no button; a refused undo reads
"Not undone"; an undo from Changes is logged `ui`), `settings-all` (every row with a plain
label and a value in words; quiet hours, the model watch, the per-session cap and the highest
model through their controls with the bodies sent; the language without a control; the
desktop allowlist under the heading the approval card names, added and removed), and
`settings-models`' U-059 cases (no speed choice for chat and planning; the highest model per
row; chat offers nothing above opus; fable labelled for a specialist; the Highest model row
exists). `real-daemon` adds the same journeys against the real daemon (`/me.activeProjectId`
and `projectTab`, the default autonomy, the pending undo confirmed on this PC and logged `ui`,
the task move's `change` and its reopen, `undoBlockedReason`, the settings labels and quiet
hours, the model rows, the desktop allowlist).

Unit tests (`test/*.test.ts[x]`): `real-daemon` (U-008: the whole runtime composed as
`fr daemon` composes it, with the scripted provider, and the UI's own `createClient` over
`app.request`; research on an API key (ADR 0107): with the bench's stand-in, a researcher
task reads a loopback page through the bench's loopback seam (`webReadLoopback`, which
`composeWithRolePlayer` sets as `--provider bench` does; 'sites'),
`docs/research.md` on the Files route cites and quotes it, the session's events name the page,
the critic's calls carry the page as an input file, and a private page not on the list is
refused in words in the log and the file (`composeWithRolePlayer` also returns
`criticCalls`); web search on the API key ('web-search'): composed as `--provider bench-api`
composes it (the routed provider over the vault's key, the Messages API stand-in playing
Anthropic's server, the role-player behind it), a researcher task searches, opens two of the
three results, cites only those, the stand-in sees `max_uses` of at most 10 and the block list's
`*.example.org` as `example.org` and gets the server blocks back unchanged, the session's events
say "searched the web for ...", the Run row counts the search, the critic is told the result it
never opened, and Settings' table says the key searches; 43 read calls of the screens parsed with the UI's schemas, a route missing or
an answer of another shape failing the test; the flows of U-003 to U-006: a start answered
with the session it began, the queue added, listed and dismissed, the docs listed and one
read, a folder imported; U-025: Settings' `renameAgent` renames the principal, trimmed, and
`/agents` and the runtime's own record follow, and a taken name is the daemon's 409 in its
words; the live view's Stop answered with the session it shows while Stop all stays in force
until Resume (U-032); Approve and Deny in the Extensions panel leaving no card for the
extension in the Inbox (U-030), which the fake mirrors: a panel decision or a removal
withdraws the extension's open card, one answered in the Inbox stays answered; the fake's
model watch answer likewise withdraws the report's open card, as the daemon does since U-035;
U-026: Add on a built-in entry with `confirmIn: "panel"` waits with no Inbox card, a plain yes
and an unpaired device are refused 403, this PC's `desktopDeviceId` grants it, and Cancel leaves
nothing, which the fake mirrors: every catalog add waits, only an `inbox` row gets a card, and
the approve route takes this PC's device only; U-078: Settings' Claude order, `billingOrder`
listing the person's credential rows with `name`, `via` and why one cannot be used,
`setBillingOrder` storing what Move up posts, the order read back and the change sentence in
Changes in words, an order naming a kind twice refused 400, which the fake mirrors:
`options.billingOrder` seeds its rows and a chosen order, its POST validates the same way and
writes the same change log sentence),
model watch answer likewise withdraws the report's open card, as the daemon does since U-035; a task only the person can do whose questions are in the Inbox, answered with what the form sends, closes (U-022: the fake's answer route mirrors `syncPersonQuestions`, done or back to ready, Cancel the task cancels); every card naming its task beside its project (U-073); a failed plan from the brief read with its error and retried, `drafting` then `failed` again on the scripted model (U-046: the fake serves `GET /projects/:id/intake` from `state.intake`, `drafting` after a creation with `intake: true` or a Retry of a failed one)),
`client` (config resolution, route paths, token header,
contract validation rejects malformed bodies, `/health` with its sandbox and extensions
sections, decisions and peers, phase-1 mutations, a missing route vs a typed not_found incl.
the real daemon's plain-text and empty-body 404 (on `docs`, which the fake is told to lack),
round trips for reviews / memory / commands /
the change log, the proposed routes, `performance` with its window and the daemon's 400 for a
`days` that is not decimal digits, extensions / updates / model watch), `contracts`
(two-sided parse of the extension, updates and estimate fixtures with key-set comparison,
proposed routes vs `DAEMON_ROUTES`, `parseChangeCard`), `money`, `sse` (parser, every event
name incl. `extension.changed`, `restart.requested` and `speak.started` (an unknown `player`
dropped), EventSource path, polling fallback, chat stream), `speech` (`playSpeech` with a fake
EventSource and a fake `AudioOutput`: the PCM decoded per channel, buffers scheduled back to
back, the sentence followed, `speak.done` / `error` / a cancelled record ending it, the tail
after `speak.done` played before the output closes and `stop()` during it closing at once; the speech
player playing `player: "any"` utterances one at a time and leaving `requester` ones alone;
`AppProvider` opening `/events?speech=play` and playing an announced alert's frames), `store`
(persistence, restart, extensions version), `app`, `home`, `project` (summary, Read aloud
through the daemon with Stop cancelling it, leaving the page cancelling it, the 503 notice,
derived milestones fallback, costs, every tab filled), `project-tabs` (graph layout
incl. a cut cycle, timeline positions, timeline and graph render, the milestone edit dialog:
the reason of the last change on the row, no Edit on a derived row, Save disabled without a
reason, the posted body with the version, the reason and every field, the row and the timeline
updated, and a stale version keeping the dialog open with the daemon's refusal (B.5), the
timeline and derived milestones when the route is missing, today's tick from an injected `now`, docs with drift
and a reader, data register / remove / import, queue add / dismiss, peers, decisions, solo
project and missing queue route, cost per accepted), `small-project` (B.6: the flat Plan tab
list with the one milestone from the route or, without it, the card, milestones from before
the mode named, the one milestone's Edit dialog posting the row's version and the reason and
the reason then shown under it (B.5), a small project without a milestone yet, the grouped tab
unchanged with the flag off; the dialog's "project default (tier N)" option from the card, no
`riskTier` in the
posted body unless picked and the picked one sent, a card without the field naming no number),
`fast-mode` (D.20: the Settings card with the effect and the surcharge both ways and each
project's state, no card without the rows, Turn on through the change card with the on effect,
a yes and the sentence, Turn off with the off effect, a never-set flag reading off with
"unset" as the card's old value and in the sentence, the row mapped to `settings.set` with a
boolean),
`reviews` (tones, trend, newest first,
findings, verdict filter, missing route), `tasks`, `session`, `inbox` (sorting, options,
free text, a typed answer that is none of a card's options shown under the card with the
options while the card stays (U-034: `fake-daemon.ts` refuses it with the runtime's own
`acceptsAnswer`, as the daemon does; `real-daemon-core.test.ts` checks the real 400), reload on a
streamed count, mark read, mark all read (U-020: one `POST
/messages/:id/read` per unread message, read ones untouched, the button gone after); an intake proposal rendered as the plan card
with phases, tasks with tier / priority / specialist / dependencies, docs and their target, the
first session with estimates and the call's cost, the ordinary options kept, and `intakeCardOf`
reading only intake cards that carry a proposal; spec A.2, ADR 0055; questions only the person can answer, U-022: one field per question, Send answers posting the typed answers only, Cancel the task posting the option the card shows), `unlock-card` (spec
S.12, ADR 0068: the cloud runner unlock card with the runner, project, filing time and the
challenge's age; Unlock once sends the key wrapped by the fake daemon's keyring and the test
unwraps it as the runner does; the key in neither the DOM nor any recorded call; a window set
with the answer and remembered, then the next challenge answered automatically with a notice;
the auto-answer from the home page too, including a challenge filed while the app sits there;
clear sends null and drops the record; deny never asks the keyring; no auto-answer after the
window; read-only without the key and for an expired challenge; over the bridge contract a key
holder's every handed-out copy is zeroed and a shell without a keyring is read-only), `chat`, `memory` (view
order, pinned first, search, critic and shared views, a peer's agent not readable, edit / pin
/ delete, consolidation, the offers and pending proposals with accept and dismiss posted and
the outcome shown, Share on a lesson row posting the proposal and joining the pending list
with no Share on a global shared lesson, missing memory routes with all three notices, missing
offers route alone, missing consolidation route alone), `extensions` (permission summary, every kind with status and
review, toggle and remove, Add on a catalog entry opening the confirmation with the change card
and no Inbox card, Confirm sending this PC's device answer, Cancel adding nothing, a refused
confirmation shown in the dialog, Approve on a row from a URL opening the same dialog (U-026),
add from a URL then deny, reload on `extension.changed`; the pointer to Settings → Voice in place of a providers card and the
model providers group's note (U-023), the cloud voice rows' badges, re-read after a toggle (the
row then switched off with the daemon's reason) and on `extension.changed`; `voiceBadges` in
force, fallen back, skipped, switched off, other rows, in force through any of the row's
providers),
`updates` (states, the Updates menu entry, nothing checked on open and the
check only on the button, available release with changelog, apply with the
restart banner, rollback, model watch adopt and run, a report with withheld evals answered
`evaluate`, feed failure kept local), `performance`
(formatting, the fixture parsed with the runtime schema, the p90 against each target, the
effort in force, every mode with the bar and the last measurement, the window select sent as
`?days=`, the project's slider shifting every mode it reaches held at the registry cap (the
title names the cap), a daemon failure as an error with no "route not available" state, estimates),
`audit-export` (the client's filename parsing and row counting, the fetch with the token and
the filters in both formats against the fake daemon, 401 without a token; the button downloads
the daemon's file in the chosen format and reports the count, says so when the browser cannot
save and names the missing route), `download` (`saveTextFile`: the Blob's type and size, the
anchor's `download` name clicked once and removed, the URL revoked later, false without object
URLs),
`changes` (rows with words, source and sentence, undo and the undo row, filters,
missing route), `settings` (scope on every row, the paired-device line, command mapping,
autonomy by one step: card → yes → sentence → undo → the change log row, high risk needs this
device: the `/me` row's id is posted and performs, an id the fake does not know is shown as
the daemon's refusal with the card kept, no id while `/me` failed and the change performs,
`/me` naming no row: the status line says this PC cannot confirm and the daemon's 409 is shown
with nothing changed, cancel and refusal; `client`: the literal `desktop` is this PC; the
Devices section in the whole app: pairing shows the QR and code, revoke removes the phone),
`settings-agent-name` (U-025: the field shows the principal's name, Save stays disabled for
the same or a blank name, a save posts the name as typed, says so and the field and the store
show the trimmed name read again from `/agents`; a taken name shows the daemon's refusal and
nothing changes; a rename from another window arrives as `agent.changed` and the field follows),
`settings-devices` (spec R.2: code grouping, countdown floor, the QR path drawing exactly the
encoded modules; Pair a phone → the QR equal to `uqr`'s encoding of the link, the link parsed
by the phone's `parsePairingPayload`, the code, service and `in 10:00`, the countdown at
`0:30` and expired on a stepped clock shared with the fake, a new pairing from the expired
state; the list with kind, platform, last seen, this device marked without Revoke, the
revoked one apart; revoke cancelled sends nothing, confirmed posts the route and the phone
leaves the list with the note; a failed revoke keeps it with the error; route-missing for the
list and for the pairing route alone; no state service: pairing off with what to set, a 503
banner with Retry; the phone completing the pairing closes the panel and lists it with no
click; the loopback warning and `isLoopbackUrl`; the store-fallback note of a revocation),
`settings-slider` (spec D.16: the speed-versus-quality row mapped to a three-stop slider
behind `settings.set`, out-of-range and fractional values refused, the row read by position,
a move by the range input up to quality and by the stop name down to speed, the posted body
with `source: "ui"` and the position in the words used, the effect sentence both ways in the
result and the fake's change log, undo back to the previous position; the fake refusing -2,
+2, 0.5 and "1" in the daemon's words with nothing written),
`settings-billing-order` (U-078: the rows with how each is used, why one cannot be used now
(resting until a time, the allowance, the monthly cap, no key) and this month's spend; Move up
reorders the rows, posts `{ order: ["api_key", "subscription"] }`, says it is saved and in
Changes and drops the defaults note; Move down puts it back; the ends disabled; the
route-missing state),
`settings-models` (8, spec D.4: model, effort, max tokens, speed mode and timeout per agent
mode and specialist with the table or registry-file source and the `set` badge naming the
default it replaced, the critic read-only with its note; no temperature column or cell for a
provider that takes none and the line saying so, the column and the value for one that does
(`createHarness({ acceptsTemperature })`); a specialist's max tokens changed through the dialog
posting `model.settings.set` with source `ui`, the sentence, the row then marked `set` with
8000; speed mode from a select with the default entry, fast answered with a medium card and a
yes; a specialist's effort list stopping at its `max_effort` (`optionsFor`; the fake refuses
more like the daemon); the parameter mapping and range refusals, the row and column lists; the
route-missing state with the rest of Settings intact),
`sources` (spec A.4: counts and kind labels; the fixture source with its reference and counts,
its candidates with statuses, the install mark and the duplicate's project link, Create
project on a proposal posting to the accept route with the project landing in the store and
the counts updated; a folder source connected (the posted body), scanned to two proposals,
removed after the confirmation; a pasted token refused by the daemon and shown; the missing
route), `contracts` also parses the source fixtures with the daemon's schemas and checks the
route table,
`email-settings` (the audit row formatting; reached from Settings, the human's agents with the
picker, the five meanings and the full-discretion sentence before any change; a switch to full
discretion as `email.mode.set` through `/commands/execute` (the body with the agent and
`source: ui`), the dialog repeating the sentence beside the `needs_device` card, No cancelling
the card with nothing changed, the device answer naming this PC's row with the sentence, the
change log row (`ui`, before and after) and the badge, Undo through `/changes/:id/undo` putting
the mode back, and no `PUT` carrying the mode; allowlist as the same card without the sentence,
then the allowlist editor appearing and saving with the caps through `PUT`; a daemon without a
desktop row refusing the device answer, shown in the dialog with the card left open; pause and
resume through the tray's routes with the state; the mailbox saved with
references and a value refused by the fake's 400 shown as such, the marker rotated; a mailbox
set up outside the page (IMAP without TLS in its own folder, SMTP over TLS on 465) saved from
the form with one reference changed and the `PUT` carrying `secure`, `folder` and
`draftsFolder` as stored; the
command audit newest first with when, from, interpretation, result, session link and the
ignored reason, the sent copies newest first, the empty states; the route-missing state per
card against a daemon without the routes), `client` (the capability routes' nested error body
read as a typed 403 with its own sentence),
`shell` (matcher, palette filter, g-sequences incl. `g c` / `g t` / `g u`, switcher, kill
switch, persistence), `hotkey` (O.1: every case of `hotkey-chords.json` accepted with the
shell's canonical form or refused for its reason, the platform labels, the bridge only inside
the desktop shell, the palette's Talk entry; Settings says unavailable in a browser, shows the
chord and its registration, refuses an invalid chord before sending, sends the canonical one,
resets, shows the shell's refusal and a failure arriving as an event; the Android app's
Settings screen says unavailable; a press opens the
conversation and starts a push-to-talk turn — session in `push_to_talk`, press, audio chunks
— a release does nothing, the next press sends and shows transcript and reply, a third reuses
the session; voice unavailable or no microphone focuses the text input and the text reaches
the agent; closing or unmounting stops the capture and the session; closing while the
microphone or the session is still starting turns the microphone off and ends the session;
the release waits for every chunk, posted in order, and the turn counts them all; the PCM
encoding),
`desktop-indicator` (spec S.32, ADR 0067; an EventSource stand-in wired
to the fake daemon's listeners, `setDesktopControl` emitting the frame as `BusIndicator`
does: no banner while off; an `on` frame showing the banner above the header, high contrast,
naming the agent, the app and the session with its link, `off` hiding it without a "stopped"
line; an app becoming known updating it and "the desktop" without one; the banner on every
page through navigation; a missed `on` and a missed `off` corrected by the re-read when the
stream reopens; a re-read answered before a newer `on` frame and landing after it dropped
(the banner stays); the banner at start-up from the bootstrap read; "Stop desktop control"
posting `/desktop/revoke` with its reason and not `/kill`, the banner gone and resume posting
`/desktop/resume`; a stop from the tray offering resume at once and a revoke by the
Extensions panel showing no stopped line; a failed stop keeping the banner; polling reading
the indicator from the status view). `store` also orders desktop frames and reads (a read
started before a frame or a later read is dropped) and maps a panel revoke to `revoked:
false`. `sse` also parses `desktop.indicator` (on with names, off, a malformed one
dropped).

Playwright (`e2e/*.spec.ts`, one worker, 6-minute global budget): home shows two projects and
connects; kill switch; nav collapse under 768 px; project tabs, task transition, plan timeline
and graph, costs, reviews; Start session dialog and the live view over real SSE; Stop; inbox
answer flow; chat confirmation and make-this-a-task; palette and shortcuts; extensions add → confirm
in the panel (the change card, the device answer) → toggle, Cancel adding nothing, and deny; updates apply with the restart banner arriving over SSE and the
new version after reload, model watch adopt; reviews list and filter; memory edit → pin →
delete and the not-readable peer view; summary queue / peers / decisions, data register and
import, docs reader; performance targets; a settings change → card → yes → change log → undo.
`playwright.config.ts` picks free ports and random tokens once and pins them in
`FORERUNNER_UI_FAKE_PORT`, `FORERUNNER_UI_PORT`, `FORERUNNER_UI_FAKE_TOKEN` (and the fake
state service's for the phone specs) so worker processes agree; the CI desktop workflow runs
`pnpm --filter @forerunner/ui test:ui` after `playwright install chromium`. The same file
makes the run's temp folder (`startTestTmp` from `testenv/src/test-tmp.ts`; testing.md, "Where
test temp files go") at load in the runner process, because Playwright starts the web servers
before any `globalSetup`: the fake daemon, the fake state service, Vite, the workers and the
browsers they launch inherit TMPDIR, TMP and TEMP (workers load the config again and find
`FORERUNNER_TEST_TMP_RUN` set). The runner removes the folder when it exits, after it has
stopped the web servers; a file still open then is reported and left for a later run to
remove once it is a day old. `e2e/temp-folder.spec.ts` checks a worker's temp folder is the
run's.

## Known issues

- The fast-mode card names projects from the store's project cards; a project the daemon
  lists in `/settings` but not in `/projects` (archived) shows its id.
- Settings → Devices pairs phones only: the daemon's `POST /devices/pairing` accepts
  `kind: "web"`, but the approvals web reads its code from `<page url>#code=`, and no page URL
  is configured anywhere (the service does not serve `apps/approvals-web/dist`), so there is
  no "Send web link" button yet. The new phone is noticed by polling `GET /devices` while a
  code is live (the daemon's `/events` carries no `device.changed` frame); outside a pairing
  the list changes on Refresh. The countdown compares the service's `expiresAt` with this
  PC's clock, so a skew between the two shifts it.
- The UI has so far only been run against the fake daemon. The first run against the real
  one should confirm the shapes end to end and goes into `docs/status/gates.md`.
- The real daemon registers no `notFound` handler (`packages/runtime/src/daemon/server.ts`),
  so a route it lacks answers Hono's plain-text 404 while the fake answers a typed
  `not_found` "no route" body. `isRouteMissing` accepts both (untyped 404/405/501, or a typed
  one saying "no route"), so the pages degrade the same way against either; an `app.notFound`
  in `server.ts` matching the fake would make the two identical and belongs to the daemon.
- No route is proposed at present. The queue, docs and import routes that were (and showed
  "route not available" in 1.0.2) are served since U-004 to U-006, and the state now reads
  "Not available in this version" without sending the human to Updates (U-007). `GET /projects/:id/milestones` is served since B.5 landed; the Plan tab
  still derives the timeline and the milestones from the tasks and the card against an older
  daemon without it, and offers no Edit on those derived rows. The data asset routes
  (`GET/POST /projects/:id/data`, `DELETE /data/:id`) and `GET /performance`
  (`views.ts#performanceView`, runtime.md) are served by the daemon now and left the proposed
  list; the page reads the runtime's `PerformanceView`.
- The settings screen's changes are logged with source `ui` (`POST /commands/execute` with
  `source: "ui"`), but the Changes screen's undo (`POST /changes/:id/undo`, no body) is still
  logged as `chat` by the daemon; a `source` on that route and on `undoChange` would close it.
- The daemon's `GET /memory/scopes` lists the human's own principals only; the peers' agents
  come from `GET /agents` and show the daemon's answer (403 or an empty list).
- Permissions are shown, approved and denied; narrowing or widening them from the panel
  (`PUT /extensions/:id/permissions`) has a client method but no control yet.
- Connector updates are listed; applying one is remove-and-add in the Extensions panel.
- The Inbox reloads on a changed blocking count only; a non-blocking request answered
  elsewhere shows up on Refresh or with the next blocking change.
- `Read aloud` (`components/ReadAloud.tsx`, on the project summary and the live session view)
  asks the daemon to read the summary through its voice provider and plays the utterance's
  `audio` frames in the webview with Web Audio (`lib/speech.ts`: EventSource on
  `GET /speak/:id/events`, buffers scheduled back to back; polling of `GET /speak/:id` where
  the browser has no EventSource or no AudioContext, so the screen still follows it). The
  browser's Web Speech API is used only when the daemon answers 503 (no voice provider); where
  that is missing too (WebKitGTK without voices) the notice says so. Leaving the page while it
  reads cancels the daemon's utterance too. The desktop sidecar does not play the frames, so a
  spoken alert or a `summary.speak` by chat is heard only while the app window is open (the
  speech player above); with it closed the daemon skips the voice (`notifications.md`) and
  the command answers with the text. A browser tab that blocks audio until clicked stays
  silent until then; with the desktop app and a browser tab both open, both play.
- The panel's reply player has been exercised in jsdom with a fake EventSource and a fake
  AudioContext (`test/voice-playback.test.tsx`), not yet in a real window with a real TTS.
  The heard figure maps context time to the page's clock by reading `currentTime` and
  `performance.now()` together; `currentTime` advances per render quantum (about 3 ms at
  48 kHz), so the figure is that coarse. `getOutputTimestamp()` would be finer but already
  includes the device latency the figure adds, so it is not mixed in. Where a browser reports
  no `outputLatency` (or 0; not checked in WebView2 or WebKitGTK yet) only `baseLatency` is
  counted and the device's own buffer is not, so the figure is low by that much there.
  A stream that stalls longer than the queued audio still leaves a pause (the jitter buffer
  turns many short gaps into one, and grows, but cannot invent audio); the buffer's numbers
  (200 ms start, doubling to 1 s, 250 ms pause rule) are chosen from one run's report, not
  tuned on real hardware yet, and a target that grew stays for the session.
- The text of a voice reply streams in the panel since 2026-10-26 (it used to appear only
  with the polled record, after the reply had been spoken); exercised in jsdom with the fake
  EventSource (`test/voice-playback.test.tsx`, "the reply's text as it comes", "reply in
  text"), not yet in a real window. The "not spoken" split is the daemon's (sentences whose
  playback started at its sink, `voice.md` "Known issues"), so it can count as spoken a
  sentence the window had not played yet; the `data-speaking` mark follows the window's own
  schedule. A barge-in reaches a reply the daemon still runs; a reply only the window still
  plays (its buffer) is silenced by the press as before.
- The microphone capture (`browserMicCapture`) uses ScriptProcessorNode, deprecated but
  present in WebView2 and WebKitGTK; it has been exercised in jsdom with a fake capture only,
  not yet in a real desktop window with a real voice provider (no provider key here).
- **Export audit log** saves through an anchor `download` on an object URL, which the dev
  server and WebView2 (Windows) honour; the Linux desktop shell (WebKitGTK) registers no
  download handler yet (`apps/desktop/src-tauri`), so the click may do nothing there. The page
  cannot tell, and `fr audit export` writes the same file from the command line meanwhile.
- The project page tab bar scrolls horizontally on narrow screens; the phone layout is
  `src/mobile`.
- Desktop notifications and the tray menu (K.8) live in the desktop shell (next section); the
  UI itself raises no OS notification.
- The nested `apps/ui/biome.json` exists only because the root config disables Biome's Tailwind
  CSS syntax; if the root enables `css.parser.tailwindDirectives`, delete the nested file.

## Desktop shell (`apps/desktop`)

### Purpose

The Tauri 2 shell for Windows and Linux that attaches the shared UI to the local daemon
(ADR 0026, ADR 0031): it resolves the app directories exactly as `appDirs()` does, reads
`<runtime>/daemon.json`, checks `/health`, starts `fr daemon` when nothing healthy is there,
injects the daemon address and token into the webview before the UI loads, keeps a tray with
the kill switch, "pause email", the desktop-control state with "Stop desktop control",
"Updates…" (opens the Updates screen; it never checks or installs by itself, ADR 0015
amendment of 2026-10-25) and Quit (which stops the daemon, ADR 0094), shows OS notifications for the daemon's `notification` events,
applies the restart contract, remembers the window, handles `fr://` deep links and registers
the global hotkey that brings up the conversation (ADR 0064). No TypeScript:
`apps/desktop/package.json` only runs the Tauri CLI; the UI comes from `apps/ui/dist`.

Requirements covered: K.8 (desktop notifications, tray menu; dark mode is the UI's), S.8 (kill
switch from the tray), S.28 (one-click "pause email" in the tray), S.32 (the tray shows desktop
control while active, with the UI's banner in the window; ADR 0067), M.3 and M.4 ("Update and
restart" and the relaunch after the staged install's health check or rollback), O.1 (the
global hotkey: the shell's half; the conversation panel is the UI's). The Android
client (R) is `apps/mobile`, not this shell.

### How it works

```
apps/desktop/src-tauri/
  Cargo.toml, build.rs (app manifest: hotkey_status, hotkey_set; an empty runtime/ for
  development builds; the Windows application manifest in every binary, below),
  windows-app-manifest.xml (tauri-build's default manifest; build.rs fails when they differ),
  build_support/windows_manifest.rs (which binaries get it and how; build.rs and the tests
  share it), tauri.conf.json (no static window; deep-link scheme "fr"; resources
  runtime/ -> runtime/, built by beforeBuildCommand), capabilities/default.json, capabilities/hotkey.json,
  capabilities/notification.json (the main window's notification permission read; below),
  permissions/autogenerated/ (generated by tauri-build for the two commands; committed)
  runtime/            the bundled runtime (ADR 0092; scripts/build-runtime-payload.mjs; gitignored)
  src/
    lib.rs            run(): directories, log plugin, plugins (single-instance, notification, dialog,
                      deep-link, opener without its page script: opener_plugin()), the frshell://
                      splash protocol, setup (install id, tray, deep links, bootstrap),
                      close-to-tray, "never exit while only the tray is left"
    main.rs           calls run(); windows_subsystem = "windows" in release
    env.rs            Env trait (ProcessEnv; MapEnv fixture in tests)
    dirs.rs           app_dirs(): mirror of packages/platform/src/paths.ts appDirs()
    secret.rs         Secret (Debug/Display print "[redacted]"), redact()
    daemon.rs         daemon.json parsing, /health parsing, precheck/decide, DaemonClient (reqwest)
    install.rs        locate_fr(): staged version (unless older than the bundle), FORERUNNER_INSTALL_DIR,
                      the bundled runtime, install.json, PATH -> argv (+ env); bundled_runtime()
    version.rs        compare(): semver order for the staged-vs-bundled and outdated-daemon checks
    selftest.rs       `--self-test [--report <file>]`: a launch's start path without a window,
                      JSON report, exit 0/1 (ADR 0092 amendment)
    supervisor.rs     spawn_daemon() (argv, env, detached, log file), wait_for_daemon(), watch_exit(),
                      stop_process() (an outdated daemon only, ADR 0092)
    restart.rs        restart.json parsing, decide_after_exit() (the restart budget)
    inject.rs         initialization_script(): origin-guarded window.__FORERUNNER__
    sse.rs            SseParser (mirror of apps/ui/src/api/sse.ts), typed daemon events
    deeplink.rs       fr:// -> UI route, is_safe_route(), navigate_script(), navigation policy,
                      on_app_origin()
    window_state.rs   <config>/window-state.json, placement() against the monitors
    state.rs          ShellState (shared), tray_view(): what the tray shows, derived from facts
    actions.rs        bootstrap() attach-or-start, attached(), handle_daemon_exit(), kill switch,
                      resume, probe_email(), email toggle, probe_desktop(), desktop_stop(),
                      update_and_restart(),
                      watch_external_restart() for a daemon the shell did not start
    events.rs         the Rust /events subscription and the 10 s /health monitor
    tray.rs           tray icon, menu items, refresh() from tray_view, menu dispatch
    windows.rs        main window (build/rebuild with the injection), splash, deep-link navigation;
                      new_window(): every window, with the same WebView2 arguments;
                      leave_action() / new_window_action(): browser, this window or refused
    devtools.rs       FORERUNNER_WEBVIEW_DEVTOOLS_PORT (development and CI only): the windows'
                      WebView2 arguments, read once at start (pure, unit-tested)
    hotkey.rs         the chord grammar, HotkeyState (registration state machine), <config>/hotkey.json,
                      startup_chord(), the event and status payloads (pure, unit-tested)
    hotkey_shell.rs   tauri-plugin-global-shortcut with one handler, install() at start, the
                      hotkey_status / hotkey_set commands, the press handler
    media.rs          the main window's permission answers: the microphone for the app's own
                      pages only (the conversation panel), the camera denied (pure, unit-tested)
    test_http.rs      tests only: a std-only HTTP server on 127.0.0.1 (canned, delayed, hung
                      answers; stops listening after a route) for the client and Quit tests
    webview_acl.rs    tests only: every plugin's page script and the commands it calls, held
                      against capabilities/ (the opener plugin puts none into the page)
    windows_manifest.rs  tests only: the Windows manifest and build_support's plan, on any OS
```

**Directories.** `dirs::app_dirs(env, opts)` returns `config, data, cache, logs, worktrees,
runtime` with the rules of `appDirs()`: `FORERUNNER_HOME` (resolved like `path.resolve`)
overrides everything; Windows uses `APPDATA`/`LOCALAPPDATA` (defaults under the home
directory); Linux uses `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_CACHE_HOME`, `XDG_STATE_HOME`,
`XDG_RUNTIME_DIR` with the XDG defaults; macOS is mirrored for parity. A set-but-empty variable
counts as set (Node's `??`), home is `HOME`, else `USERPROFILE`, else the OS home. The fixture
table in `dirs.rs` matches `packages/platform/test/paths.test.ts`; when `paths.ts` changes,
both tables change.

**Lifecycle (`actions::bootstrap`).** Read `daemon.json` (`url`, `token`, `pid`, `version`,
`startedAt`; the url must be loopback `http://`). A pid known to be dead (Linux `/proc`) is a
stale file; otherwise `GET /health` with a 1.5 s timeout. A time-out is not a refused
connection (U-065, `daemon::HealthError`): `Slow` (connected, no answer in time) means the
daemon runs, so the shell waits for it (`AttachDecision::Wait`, `settle_slow_daemon`: the splash
says "Waiting for the Forerunner background service to answer…", up to `SLOW_DAEMON_WAIT`,
60 s, probing through `supervisor::wait_for_answer`), attaches once it answers, starts a new one
only once it stops listening, and otherwise says it runs but does not answer, without starting
a second daemon on the same data; the health monitor only re-attaches. `Unreachable` (refused)
and `Bad` (a status or a body that is not a healthy `/health`) still lead to a start, and the
daemon's own lock refuses a second one on the same data folder (runtime.md). Healthy → attach,
unless the build
carries a runtime (`install::bundled_runtime`, `<resources>/runtime/runtime.json`) and the
daemon reports an older version or none (`daemon::outdated_reason`, ADR 0092): then the shell
shows "Updating the Forerunner background service…", ends that daemon
(`supervisor::stop_process`: `taskkill /PID <pid> /T /F` on Windows, `kill -TERM <pid>`
elsewhere, argv arrays) and waits up to 15 s for its `/health` to stop answering, then starts
the bundled one. A daemon that cannot be stopped gets a dialog and is attached to anyway; a
newer daemon (a staged update, a developer's checkout) is kept. Else, when starting
is allowed, show the splash window (served by the shell's own `frshell://` protocol, no
scripts), locate `fr` (`install::locate_fr`), spawn it with an argv array (`… daemon`),
detached (own process group on Unix, `CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP` on
Windows), stdout and stderr appended to `<logs>/daemon-shell.log` (rotated before a start once
it is above 5 MB, keeping `daemon-shell.log.1`; U-077), then poll every 250 ms for a
`daemon.json` that is fresh and answers `/health` (150 s budget, for the first `tsx` compile
of a fresh install; the child exiting first is a failure). Fresh (`daemon::is_fresh`) means a different `pid` or `startedAt` than the file on
disk before the spawn (else the last file attached to; any file when there was none). The pid
the shell spawned is accepted too but never required: `node …/tsx/dist/cli.mjs` runs the CLI
in a child node process and `fr.cmd` runs under `cmd.exe`, so the daemon records a grandchild
pid. Failures end in a native dialog with the log path; the tray stays and "Open" tries
again. The daemon is never killed by the shell, except an outdated one as above and on Quit.
During Quit (`ShellState.quitting`) nothing attaches or starts and no window comes up
(`state::open_action`, `begin_bootstrap`; U-062): a second launch or a deep link is remembered
(`defer_launch_during_quit`), and a start that raced Quit ends the child it just spawned
(`record_child` refuses it), so a spawn is either seen by Quit or ended by its spawner.
`fail_dialog` only logs during Quit.

**The bundled runtime (ADR 0092).** The installers carry `<resources>/runtime/`: Node
(`node/node[.exe]`), the runtime's and its workspace packages' sources, `evals/registry`, a
flat production `node_modules` and a `tsconfig.json` whose `paths` resolve `@forerunner/*`.
`locate_fr` runs it as `<runtime>/node/node <runtime>/node_modules/tsx/dist/cli.mjs
<runtime>/packages/runtime/src/cli/main.ts daemon` with the runtime as cwd and
`TSX_TSCONFIG_PATH` set (`FrCommand.env`). Order: the staged version of ADR 0015 unless it is
older than the bundle, `FORERUNNER_INSTALL_DIR`, the bundle, `install.json`, `PATH`; a staged
version without its own `node/` runs on the bundled Node. `release.md` covers how the payload
is built.

Node only gets plain paths (`install::without_verbatim_prefix`, applied in `bundled_runtime`,
`from_bundled` and `from_install_dir`). On Windows, Tauri's `resource_dir()` is
`\\?\D:\...`, and Node cannot run a script named that way: 1.0.1 died at once when
installed into `D:\AGENT\Forerunner`. **Self-test:** `forerunner-desktop --self-test [--report
<file>]` (`selftest.rs`, handled at the top of `run()` before any window or tray) runs a
launch's steps:
- Tauri's `resource_dir()`, `bundled_runtime` and `locate_fr`, which must pick the bundle;
- `spawn_daemon` and `wait_for_daemon`;
- `/health` with the bundle's version, `/me` with `desktopDeviceId`, and `/setup`.

It then stops the daemon and prints a JSON report, written to `--report` too, since a Windows
release build has no console. A failed report carries the end of `daemon-shell.log`.
`scripts/installed-check.ps1` and `.sh` run it from the installed MSI, `.deb` and AppImage in CI
(`release.md`). It uses the data folder `FORERUNNER_HOME` names, else the real one; on a user's
PC, run it only while the app is closed.

**Injection (`inject.rs`).** The main window is built in Rust (not from `tauri.conf.json`)
with an initialization script that defines a frozen, non-configurable
`window.__FORERUNNER__ = { daemonUrl, daemonToken, installId, platform, shellVersion }` only
when the page origin is one of `tauri://localhost`, `http(s)://tauri.localhost` or the dev
server. The window's navigation policy (`deeplink::navigation_allowed`) refuses every other
origin and opens `http(s)` targets in the OS browser (opener plugin; `windows::leave_action`).
A new-window request (`target="_blank"`, `window.open`, a link clicked with Ctrl or Shift)
goes through `on_new_window` (`windows::new_window_action`): an `http(s)` page opens in the OS
browser; one of the app's own pages (`deeplink::on_app_origin`) is shown in this window
(`LeaveAction::ShowHere`, below); `about:blank`, the splash and other schemes are refused; no
second window is ever created. The Tasks tab's PR link
(`target="_blank"` then) did nothing because the opener plugin's page script cancelled the
click before the webview asked for a window, and the ACL refused the script's own call
(below).

**How a link leaves the app: one way.** `on_navigation` and `on_new_window` on the main window
are the only path out, behind the app-origin allowlist, and they log every hand-off (below).
The opener plugin is registered without its page script (`lib.rs`, `opener_plugin`:
`tauri_plugin_opener::Builder::new().open_js_links_on_click(false)`). The plugin's default
build puts a click listener into every page (its `init-iife.js`) that cancels the click on a
`target="_blank"` link, or on any `http`, `https`, `mailto` or `tel` link clicked with Ctrl or
Shift held, and calls `plugin:opener|open_url` from the page. No window is granted an opener
command (`capabilities/`), so the ACL refused that call ("Command
plugin:opener|open_url not allowed by ACL") and the click did nothing; the window check found
it (Desktop app run 41442343517). Without the script, a Ctrl- or Shift-click is the webview's
own new-window request: an external page goes to the system browser ("handed to the system
browser (new window)"), and a Ctrl- or Shift-click on one of the app's own links (the
sidebar's Inbox) acts like a plain click (Q7, the owner's decision of 2026-11-02; ADR 0031,
amended). A second window would have no daemon token and the system browser cannot show the
app's page, so the shell moves this window instead: `windows::app_route` takes the page's
path, query and fragment (none for a path that starts with `//` or `/\`, which would read as
another host), and `show_here` evaluates `deeplink::navigate_script` on the main window
(`history.pushState` plus `popstate`, which React Router follows, as for a deep link), off the
webview's own new-window handler. The page keeps its token and what the person had typed, and
the log says "shown in this window (new window): <url>" (`windows::shown_in_window_line`,
query left out). Until then the shell refused it ("opening http from the window refused (new
window)", Desktop app run 41495902701) and the click did nothing. Granting the page
`opener:allow-open-url` instead would
open a second way out that skips the allowlist and the log. The capabilities give the page the
core IPC, the shell's own commands and one plugin command, the notification permission read
(below); never an opener command.

What the pages can call is tested on both sides. `webview_acl.rs` (cargo test) builds every
plugin `run()` registers, reads the commands its page script calls and fails on one the
window is refused unless `REFUSED_SCRIPT_CALLS` lists it with what in the page sets it off
(each window is held to its own list); it also fails if the opener plugin injects a script
again, if `run()` registers a plugin the test does not build, or if a capability grants a
window a plugin command other than `PLUGIN_PERMISSIONS`. The other scripts' refused calls are
reviewed there: tauri-plugin-dialog's replaces `window.alert` and `window.confirm` (`confirm`
then returns a Promise, always truthy) and tauri-plugin-notification's the web Notification
API (`notify`, `request_permission`), neither of which the UI uses. The notification script
also asks `is_permission_granted` by itself at every page load on Linux and macOS (on Windows
it takes the permission as granted); refused, that threw an uncaught rejection in every page,
which the window check fails on. So the main window is granted that one read,
`notification:allow-is-permission-granted` (`capabilities/notification.json`), and nothing
else of the plugin: the shell sends its notifications from Rust. The splash, which has no
script of its own, is not granted it (`SPLASH_ALSO_REFUSED`).
`apps/ui/test/shell-commands.test.ts` reads every `invoke` in the UI: a desktop screen's
command must be in `generate_handler!`, in `build.rs`'s app manifest and granted to the main
window; the desktop screens may import only `@tauri-apps/api/core` and
`@tauri-apps/api/event` (`listen`, in `core:default`) and use `__TAURI_INTERNALS__` only to
tell the shell apart; no screen may call `alert(` or `confirm(`, use the web Notification API
or mark a `data-tauri-drag-region` (Tauri's drag script calls `start_dragging`, not in
`core:default`); a phone screen's command must be one the Android shell registers or grants. The UI opens every
external link through `ExternalLink` (no target in the shell; `variant="inline"` for a text
link), and `apps/ui/test/external-links.test.tsx` fails on `_blank` anywhere else in the
desktop screens. `installId` is the UUID
in `<config>/install-id` (created on first run, mode 0600). A restarted daemon has a new token,
so `windows::ensure_main` rebuilds the window when the url or token changed.

**The Windows application manifest (`build.rs`, `windows-app-manifest.xml`).** Every binary
the shell links for Windows (MSVC) embeds one application manifest with one dependency,
`Microsoft.Windows.Common-Controls` 6.0.0.0, and nothing else (no `trustInfo`, DPI or long-path
settings). The app's manifest is the one tauri-build has always embedded: the file is
tauri-build's default byte for byte, and `build.rs` compares it with
`tauri_build::WindowsAttributes::new()` on every OS and target and fails the build when they
differ (the bytes in the exe can be laid out differently: tauri-winres wrote the lines trimmed
into its resource script, link.exe writes its own XML). What changed is which binaries get it. tauri-build links its manifest, in the resource
that also holds the icon and the version information, into the package's binaries only
(`cargo:rustc-link-arg-bins`), so test binaries ran without one and Windows gave them
comctl32.dll 5.82. tauri-plugin-dialog 2.8.0 always builds rfd with `common-controls-v6`, whose
message dialog imports `TaskDialogIndirect`, which only comctl32.dll v6 exports. Since
`webview_acl.rs` builds every plugin `run()` registers (f0e9852), the unit-test binary links
the dialog plugin's commands, rfd's message dialog with them, and imports that function; before,
no test reached the plugin and the linker left it out (the Linux test binary of 9a24edb has no
rfd symbol; the one of 0cf1a40 has 345 and imports `gtk_message_dialog_*`, rfd's Linux
counterpart). It did not start: exit 0xc0000139, STATUS_ENTRYPOINT_NOT_FOUND (Desktop app run
41465526965, windows-latest; the same failure and workaround: tauri-apps/tauri#13419). So on
the MSVC target `build.rs` builds tauri-build with `WindowsAttributes::new_without_app_manifest()`
(the icon and version information stay) and has the linker embed the file into everything it
links, the app, the unit-test binary and the cdylib, with `cargo:rustc-link-arg` (`/MANIFEST:EMBED`,
`/MANIFESTINPUT:<file>`, `/MANIFESTUAC:NO`). The `-bins` and `-tests` forms do not reach the
library's unit-test binary (cargo 1.97 passes `-bins` to `src/main.rs`'s targets only and
refuses `-tests` in a package without a `tests/` target), and `/MANIFESTUAC:NO` keeps the linker from adding a `trustInfo`
section tauri-build's manifest never had. The decision is `build_support/windows_manifest.rs`
(`plan`), by the target cargo builds (`CARGO_CFG_TARGET_OS` and `CARGO_CFG_TARGET_ENV`; a build
script's own `cfg(windows)` is the host's), shared with the tests in `src/windows_manifest.rs`.
The windows-gnu target, which Forerunner does not build, keeps tauri-build's own embedding.

**Tray (`tray.rs`, `state::tray_view`).** First, what runs now (d1109-run-visible V-7,
U-096; disabled, never clickable): `/health.running`'s words ("Quote page: the coder works on
"A"", or "No session runs"), the same line first in the tooltip; while a person's session only
waits to go on it reads "Quote page: waiting until 15:40, then it goes on" and the title and the
icon stay as when nothing runs. While a session runs the main window's title is "Forerunner —
Quote page is working" (`state::window_title`, `windows::set_main_title`; a project's session
before the critic's monthly check, which `/health.running.check` marks and the title names:
"Forerunner — the critic's monthly check") and the tray icon gets
a blue dot at its lower right (V-8: `tray::with_running_dot` draws it over the app's own icon
once, no new asset; `state::icon_dot` picks the icon on each refresh). The app's own icon is
`app.default_window_icon()`: on Linux the first PNG `tauri.conf.json` lists (`icons/32x32.png`),
on Windows the `icon.ico` resource at the system's icon size (see "The app icon" below). Then Open Forerunner;
**Stop all sessions** (confirm dialog "Stop every running session now? No session starts until
you allow it again." → `POST /kill { scope: "all" }`; the notification says how many stopped, in
words, `actions::stopped_words`; then disabled, **Allow sessions again** enabled →
`POST /kill/resume`; before: "Kill switch: stop everything" and "Resume"); Pause email / Resume
email (one item; `POST /agents/<id>/email/pause|resume`
where `<id>` is `/me`'s `agent.id`; enabled only after `GET /agents/<id>/email/settings`
answered 200, disabled with the reason in its text otherwise, since menu items have no
tooltips; a test reads `emailRouteTable()`'s source so a route rename fails it); Updates…
(opens the Updates screen; the shell posts no `/updates/apply` itself); Quit Forerunner (U-018,
ADR 0094: `actions::quit` reads `/health` right then (`sessions_running_now`; the tray's copy
can be 10 s old, U-077) and asks first while sessions run (`quit_confirm_text`), sets
`ShellState.quitting` so the daemon's exit triggers no restart or
dialog, hides the windows, then `supervisor::stop_for_quit`: `POST /shutdown`, wait up to 15 s
(`QUIT_TIMEOUT`) for `/health` to stop answering, else end `quit_targets` (the `daemon.json` pid
and the spawned pid, each once; `taskkill /T /F` on Windows, `kill -TERM` elsewhere) while it
still answers. Quit waits for a push or a sync (w8j-quit-wait, W8i-cm-quitwait): while
`/health.closing` says the daemon finishes a push to GitHub or a sync with GitHub
(`daemon::Closing`, `waits()`), `wait_while_closing` has no time limit and shows the daemon's
words through a `QuitWait`: in the app the closing window (`actions::ClosingWindow`,
`windows::show_closing`, served by the `frshell` protocol at `/closing` from
`ShellState.closing_words`: the line, what quitting now leaves, and a Quit now link), gone once
it finishes nothing more (`close_closing`); `QUIT_TIMEOUT` counts from then. Quit now
(`windows::quit_now_link`, caught by the window's navigation handler and never loaded) sets
`ShellState.quit_now`, and the wait ends: the daemon is ended as one that does not go (its push
is cut; the work stays kept on this computer and the next Start pushes it, runtime.md). An older
daemon (no `closing`) keeps the 15 s.
When nothing answers (no `daemon.json` yet during the splash, or a daemon that hangs) the
process the shell started is still ended with everything under it (U-062,
`supervisor::end_own_tree`: `taskkill /T /F`; on Unix `kill -s TERM -- -<pid>` to its process
group, `KILL` after 5 s), while a `daemon.json` pid is never ended without an answer (it may be
stale). That child pid is the shell's own: it is recorded only while the shell holds the
`Child` and cleared once the exit watcher reaped it, and Quit waits up to
`QUIT_CHILD_WAIT` (10 s) for that before ending its tree. Then `app.exit(0)`, or
`app.request_restart()` when Forerunner was launched again during Quit). Closing the window
hides it to the tray; the first close shows a
notification (`windows::closed_to_tray`, marker `<config>/tray-hint-shown`), written only once
the notice was shown (`first_close_hint`, U-077): it goes through `notify-rust` directly
(`actions::show_notification_now`, off the event loop), whose answer says whether the OS took
it, so a refused notice (no notification service, a toast Windows could not create) is tried
again at the next close. A toast Windows takes but keeps quiet (Focus Assist) counts as shown;
the shell cannot see that. Below Open, desktop control (spec S.32, ADR 0067): an item `Desktop
control:
active (<app>)` while the daemon reports it on (enabled; it opens the window, where the banner
names the session) and `Desktop control: off` (disabled) otherwise, and "Stop desktop control"
(`POST /desktop/revoke {reason}`; enabled only while on and reachable). The icon tooltip reads
"Forerunner <version> — N running sessions[, M waiting on you][; kill switch active][; email
paused]", preceded while desktop control is on by a first line `DESKTOP CONTROL ACTIVE: <app>
(session <id>)`; the icon title (`set_title`, shown beside the icon by Linux app indicators)
is `Desktop control active (<app>)` while on and unset when off. While the daemon is
unreachable the last report stays, marked "last reported", with stop disabled. The state is
`ShellState.desktop` (`state::DesktopControl`, `apply` replaces every name on `on` and
clears them on `off`), set through `ShellState::apply_desktop_frame` (a frame, the stop's
answer) and `apply_desktop_read` (the re-read, applied only if no frame or later read landed
since `begin_desktop_read`, so an answer that crossed an `on` frame never clears the tray);
`<app>` is "the desktop" until the controller names one. Left-click opens the window. Closing the window
hides it; the shell keeps running in the tray (`RunEvent::ExitRequested` without a code is
prevented).

**Notifications (`events.rs`).** The shell holds its own `GET /events` (reqwest, bearer
header, 60 s read timeout, backoff 1→15 s) and shows an OS notification (notification plugin)
for every `notification` event: `{ title, body?, level?, route? }`, title required, truncated
at 200/1000 characters, `route` kept only when `is_safe_route` accepts it. Quiet hours are the
daemon's: the shell shows what it receives. `inbox.changed` updates the tooltip,
`desktop.indicator` (`sse::DesktopIndicator`: names trimmed, control characters dropped,
capped at 80 characters) updates the desktop-control state and the tray, and every time the
stream opens `actions::probe_desktop` re-reads `GET /desktop/status`'s `desktopControl`
(frames sent while the stream was down are lost; a 404 or failure leaves the state),
`restart.requested` marks the next exit as expected and, for a daemon the shell did not start
that nothing watches yet (`state::needs_external_watch`: the human pressed "Update and
restart" in the UI, not the tray), starts `actions::watch_external_restart`. The `/health`
monitor (10 s) refreshes the tray; after three misses the daemon counts as unreachable and,
when the daemon was not the shell's own process and no restart is expected, the shell looks
for a new `daemon.json` without starting one.

**Restart (`restart.rs`, `actions::handle_daemon_exit`).** When the daemon the shell started
exits: read `<runtime>/restart.json`; the exit matches the request when it equals the file's
`exitCode` (86 and 75 when absent). `decide_after_exit(code, request, consecutive)`:
Restart (first time; or second time when the request says `rollback`), GiveUp (dialog with
the log path), Crashed (any other non-zero code or a signal; dialog), Stopped (code 0; no
dialog). The restart counter resets once the daemon has been healthy for 30 s. On Restart the
request file is removed, the splash says "Restarting…", the shell waits 3 s for a user service
to bring a fresh `daemon.json`, else runs `bootstrap` again; `locate_fr` prefers the version
`<data>/versions/current.json` names when its directory is a runnable install. For a daemon
the shell did not start (tray or UI request alike), `watch_external_restart` probes `/health`
every second for up to 90 s and applies the same path once `restart::external_daemon_gone`
says the daemon is gone: a pid the OS reports dead (Linux `/proc`) after any miss; a pid
reported alive is waited for however many probes it misses (it may be staging the update);
without a pid signal (Windows), three consecutive misses together with `restart.json`, or ten
misses on their own. One missed probe alone never relaunches, so two daemons never write
`daemon.json` side by side. The exit code fed to `decide_after_exit` is the request's
(`external_exit_code`; `None`, a crash, when the daemon left no request); `restart.json` is
removed only when a relaunch is decided.

**The installer's stop step (`wix/stop-running.wxs`; U-018, ADR 0094, U-066).** Linked through
`bundle.windows.wix.fragmentPaths` and `componentRefs`. Before `InstallValidate` (the
files-in-use check), only when a version is installed (`Installed OR WIX_UPGRADE_DETECTED`), as
the person installing (immediate) and never failing the install (`Return="ignore"`), it runs
64-bit PowerShell through WiX's `WixQuietExec64` (no console window; tauri-bundler always gives
light the util extension and gives candle each `http://schemas.microsoft.com/wix/<Name>`
namespace a fragment declares). The command line is the property `WixQuietExec64CmdLine`, which
the custom action formats once: `[INSTALLDIR]` and `[LocalAppDataFolder]` are passed as separate
quoted arguments (with a `.` appended, so the trailing backslash cannot escape the quote) after
a script that ends in `#`, and the script reads them from
`[Environment]::GetCommandLineArgs()`; an apostrophe, brackets or braces in a folder name
cannot break it. It first ends the daemon's own tree (`taskkill /T` on the pid `daemon.json`
names, under `FORERUNNER_HOME` or `<LocalAppData>\forerunner\runtime`, only while that pid runs
from the install folder), which takes what the daemon started outside it (the voice venv's
python, `npx` MCP servers, Chromium), then every process whose path starts with the install
folder (`StartsWith`, ordinal, ignoring case), and waits up to 10 s. A folder that is not a full
path, or a drive's root, stops nothing. `scripts/msi-stop-running.test.ts` formats the property
as Windows Installer does with an install folder named `It's [x] {y} & 100%`, splits it as
Windows does and checks the script; on Windows it runs it against real processes (a process
from the folder, a "daemon" there with a child outside it, and a bystander that must survive).
`scripts/installed-check.ps1` installs, starts, reinstalls and uninstalls with Forerunner running.

**What the uninstall removes (`wix/uninstall-cleanup.wxs`, U-067).** Two components linked
through `componentRefs` (per-machine and per-user data apart, for ICE57). `<install>\dependencies`
(the app's downloads, voice above all) goes with WiX's `util:RemoveFolderEx`: it runs before
costing, when `INSTALLDIR` is not resolved yet, so the install records the folder in
`HKLM\Software\Forerunner\Installer\DependenciesDir`, a `RegistrySearch` reads it back, and a
`SetProperty` after `AppSearch` hands it to the removal only when `REMOVE~="ALL" AND NOT
UPGRADINGPRODUCTCODE`, so an upgrade (which removes the old version with
`UPGRADINGPRODUCTCODE` set) keeps the downloads. On every other run the property is empty and
the util action logs "Missing folder property" and goes on (it is `Return="ignore"` in the util
library): an expected line in install logs. The folder removal follows no junction and is
rolled back with the rest of a failed uninstall. `HKCU\Software\Classes\fr`, which
`register_all()` writes for the person at every start, is removed with a `RemoveRegistryKey`
for the person who uninstalls; the MSI's own `HKLM` registration goes with Tauri's component.
Data in `%APPDATA%`/`%LOCALAPPDATA%` (dependencies kept there when the install folder could not
be written included) and the keys stay (`docs/setup-guide.md`, "Uninstall").
`scripts/msi-stop-running.test.ts` checks the conditions and the namespace that makes
tauri-bundler give candle the util extension; the installed-app check requires a downloaded
file to survive the reinstall, and the folder and the key to be gone after the uninstall.

**Deep links (`deeplink.rs`).** Scheme `fr`, registered by the bundler on Windows and Linux
(`tauri.conf.json` → `plugins.deep-link.desktop.schemes`) and at start with `register_all()`
(AppImage, dev); the single-instance plugin forwards a second launch to the running shell.
`fr://open` or `fr://` → `/`, `fr://inbox`, `fr://projects/<id>[/<tab>]`, `fr://sessions/<id>`,
`fr://settings`, `fr://memory`, `fr://extensions`; query and fragment dropped; segment
characters `A-Z a-z 0-9 . _ ~ -`. The UI is navigated with `history.pushState` + `popstate`
(`navigate_script`), which `BrowserRouter` follows. Unknown links only bring the window up.

**Window and theme.** `<config>/window-state.json` (`x, y, width, height, maximized`) is
written when the window closes to the tray, on Quit and at most every 2 s while it moves or
resizes, never while it is minimised (`window_state::capture`: Windows parks a minimised window
at -32000, -32000, which would make the next start open at the default place, U-077); on build the
size is lifted to the 900×600 minimum and the position is applied only
when it still lands on a connected monitor. Dark mode is the UI's toggle (ADR 0025): the shell
sets no theme and the webview follows the OS until the UI's stored override says otherwise.

**Global hotkey (`hotkey.rs`, `hotkey_shell.rs`; spec O.1, ADR 0064).** At start (in `setup`,
after the tray) the shell reads `<config>/hotkey.json` (`{ "chord": "…" }`); a missing file
means the default `CommandOrControl+Shift+Space` (Ctrl+Shift+Space on Windows and Linux), a
chord that no longer parses means the default plus a note for Settings. It registers the chord
with tauri-plugin-global-shortcut (`=2.4.0`, the pinned-plugin rule); a refusal (the chord is
taken by another application) or, on Linux, a missing X display (`DISPLAY` unset: the plugin
works through X11/XWayland and would "succeed" without firing) is logged, kept in
`HotkeyState` and emitted as `forerunner://hotkey-changed`; the shell never fails its start
over it. The plugin's one handler acts on `Pressed` only and only for the registered id:
`windows::show_main` (show, un-minimise, focus; without a main window it starts the attach
and the press is not queued), then `forerunner://hotkey { chord, state: "pressed" }` to the
main window. `hotkey_set { chord }` validates with the same grammar (`parse_chord`: modifiers
`CommandOrControl|CmdOrCtrl|Mod`, `Control|Ctrl`, `Alt|Option`, `Shift`, `Super|Command|Cmd|
Meta|Win`; keys A–Z, 0–9, F1–F24, Numpad0–9 and `NAMED_KEYS`; one key, last; a modifier other
than Shift unless the key is a function key; CommandOrControl not with Control or Super),
plans the change (`HotkeyState::plan_change`: the same registered chord is a no-op; another
spelling of the hotkey the OS already holds for us, e.g. `Control+Shift+Space` for the default
on Windows and Linux (one plugin id), is adopted and saved without registering it twice;
otherwise register the new chord first and release the old one only after that succeeded, so
a refused chord keeps the working one), saves the canonical chord and answers the status. The plugin's
own JS commands are not granted to any window; `hotkey_status` and `hotkey_set` are granted to
the main window only (`capabilities/hotkey.json`, enforced because `build.rs` declares them in
the app manifest).

**Open folder (`folder.rs`; design §3.4, §3.10).** The Overview's and Files' **Open folder**
call `invoke("open_folder", { path })` with the folder the project card names. `folder_to_open`
accepts only an absolute path to an existing folder (a file, a relative or empty path, or a
missing folder is refused in words), and the opener plugin's `open_path` shows it in the
system's file manager; so the webview can show a folder, never run or open a file. Granted to
the main window only (`capabilities/folder.json`, `allow-open-folder`; declared in `build.rs`).
Outside the desktop shell the UI shows the path with Copy path instead (`components/FolderPath.tsx`).

**Microphone (`media.rs`; ADR 0064).** The main window is built with a permission handler:
WebKitGTK denies a `getUserMedia` request nobody answers (verified against WebKitGTK 2.52 with
a virtual PulseAudio source: `NotAllowedError` unhandled, the stream once allowed) and WebView2
would prompt on every first press. `permission_decision` allows the microphone when the page
the window loaded last (`CurrentPage`, recorded from `on_page_load`, so the handler never calls
back into the webview) is on an app origin (`inject::app_origins`: the bundled UI, the dev
server in a dev build), denies it anywhere else or before the first load, denies the camera
(the UI never asks for it) and leaves every other kind to the webview. Every answer is logged.

**Time limits (`daemon::DaemonClient`, U-064).** `GET /health` is a probe with a 1.5 s limit
(`HEALTH_TIMEOUT`): slower counts as a miss. A time-out is checked against the port itself:
Windows refuses a connection to a port where nothing listens only after about 2 s, so a daemon
that had gone reached the probe as a time-out and was taken for a slow one, and the shell waited
for it instead of starting one (Windows CI). After a time-out the shell opens a plain TCP
connection to the port (up to `HEALTH_CONNECT_TIMEOUT`, 5 s): refused is `Unreachable`;
accepted, or still pending at the limit (a full listen queue), is `Slow`. A separate connect
limit on the HTTP client did not work: its limits count the connection too. Every other request has its own client with a 30 s
limit (`REQUEST_TIMEOUT`): the actions (`POST /shutdown`, `/kill`, `/kill/resume`, the email
toggle, `/desktop/revoke`) do their work before they answer, and an answer after the probe's
limit is not a failure (1.0.4 used one 1.5 s client for both, so a kill switch that worked
could be reported as failed, and Quit ended a daemon hard that was shutting down). `/events`
has a 60 s read timeout only.

**Hand-offs in the log.** Each link the window gives to the system browser is one info line,
`handed to the system browser (link|new window): <scheme://host:port/path>`
(`windows::handed_to_browser_line`; the query, the fragment and any user name or password are
never logged, `loggable_url`), and each folder Open folder gives to the file manager is
`handed to the file manager: <folder>` (`folder::handed_to_file_manager_line`); a refused link
is `opening <scheme> from the window refused (link|new window)` and a refused folder `open
folder refused: <why>`. The CI window check (`scripts/desktop-window-check.mjs`, `testing.md`)
asserts on these lines, so a change to their words changes the check's parser
(`parseHandoffs`) in the same commit; its unit test reads the constants from these files.

**The daemon on a stand-in model (`FORERUNNER_DAEMON_PROVIDER`, development and CI only).**
`spawn_daemon` appends `--provider <name>` to `daemon` when this variable names one of
`supervisor::DAEMON_PROVIDERS` (`fake`, `bench`, `bench-live`, the CLI's stand-ins), nothing when
it is unset or empty, and refuses any other value with a warning in both logs (the daemon then
starts as always: an argv entry the shell does not know is never forwarded; `daemon_flags`). A
daemon started on one says so in `daemon-shell.log`
(`[shell] the daemon runs on the stand-in model "bench" (FORERUNNER_DAEMON_PROVIDER)`). `bench`
and `bench-live` load the repository's `testenv/` and refuse to start without it, so on an
install they run only where a test copied it in (the window check does); a person never sets the
variable. The self-test forwards it too.

**The windows' DevTools port (`FORERUNNER_WEBVIEW_DEVTOOLS_PORT`, development and CI only;
`devtools.rs`).** Read once at start, from the process environment only, before any window
exists (`devtools::resolve` in `lib.rs`'s setup, kept as the managed `WebviewArgs`). Only a
decimal port from 1024 to 65535 is accepted (surrounding spaces ignored; no sign, no leading
zero, nothing after it); anything else is refused with a warning naming the value (escaped, cut
at 32 characters) and never reaches WebView2. Accepted on Windows, every window gets the WebView2
arguments `--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion
--autoplay-policy=no-user-gesture-required --remote-debugging-port=<port>`: the whole of wry's
own default, which naming arguments replaces and so is repeated (its feature list,
`WRY_DISABLED_FEATURES`, and its autoplay policy, `WRY_AUTOPLAY_POLICY`: wry adds it because its
`autoplay` attribute is on by default and Tauri never turns it off, and without it a spoken alert
waits for a click), plus occlusion tracking off so a window driven over DevTools keeps painting
while the system browser covers it, and the port. Both were read from wry 0.57.0, and a test
(`the_repeated_wry_default_is_from_the_wry_in_cargo_lock`) fails when Cargo.lock names another
wry until its default is read again (`WRY_DEFAULTS_READ_FROM`). The shell log says so
in a warning: `WebView2 DevTools on port <port> for every window
(FORERUNNER_WEBVIEW_DEVTOOLS_PORT, development and CI only): <arguments>`. Off Windows nothing
changes (WebKitGTK has no such port) and the log says the variable was ignored; unset or empty,
the windows get wry's default and nothing is logged. Every window (the main window and the
splash) is built by `windows::new_window`, which gives each the same arguments: WebView2 refuses
a second environment on one data folder with other options, and a test
(`every_window_is_built_in_one_place`) fails if a window is built anywhere else. The CI window
check sets it (`scripts/desktop-window-check.mjs`, `testing.md`): on the first Windows run,
WebView2's own `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` opened no DevTools port, so the check asks
both ways, on two ports, and reads which answered.

Why it is safe to ship: a DevTools port lets any local process drive the window, and the window
holds the daemon token (`inject.rs`). The variable gives nothing that a process able to set the
app's environment does not already have: such a process can set
`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=<n>`, which the WebView2 loader is
documented to honour for every WebView2 app, or start the app under a debugger; and a process of
the same user can already read the token itself from `<home>/runtime/daemon.json` (`url`,
`token`; ADR 0011). It is never set by the installer, the shell, the daemon or the UI; a person
never sets it. Chromium binds the port on 127.0.0.1 only and, without `--remote-allow-origins`
(never added), refuses DevTools WebSocket connections that carry a web page's Origin, so a page
in the system browser cannot drive the window through it. Development and CI only, like
`FORERUNNER_DAEMON_PROVIDER`.

**Logs and secrets.** The shell logs through `tauri-plugin-log` to `<logs>/desktop-shell.log`
(stdout as well in debug builds). The token is a `Secret` (`Debug`/`Display` print
`[redacted]`), every error string from the HTTP client passes through `redact()`, and the
token never appears in a URL or an argv; tests assert the derived `Debug` output of every
struct that carries it. `node scripts/secret-scan.mjs apps/desktop` is clean.

### The app icon

The master is `docs/design/icon/forerunner-icon.svg` (1024 x 1024), the owner's design confirmed
on 2026-11-18: a mahogany cut-stone kite on a crisp rounded square, cream at the centre fading
radially to tan at the edges, transparent outside the rounded corners. Every icon the apps ship
is generated from it; none is drawn by hand. Until 1.0.4 the apps shipped Tauri's stock icon
(yellow and blue rings).

- `apps/desktop/src-tauri/icons` and `apps/mobile/src-tauri/icons` (the same pictures; the
  `icon.icns` files may list their entries in a different order): the PNGs, `icon.ico`,
  `icon.icns`, the `Square*Logo.png` tiles and `StoreLogo.png`. Each
  `tauri.conf.json` lists the PNGs, the `.ico` and the `.icns`. On Windows the taskbar, the
  Start menu, the window and the tray show the `icon.ico` resource in the exe and the MSI (at the
  system's icon size); on Linux the window and the tray show the first PNG listed,
  `icons/32x32.png`, and the AppImage and the .deb install the PNGs.
- The Android launcher icons, `apps/mobile/src-tauri/gen/android/app/src/main/res/mipmap-*/`
  (`ic_launcher.png`, `ic_launcher_round.png`, `ic_launcher_foreground.png`). Only
  `ic_launcher.png` is shown: `AndroidManifest.xml` uses `@mipmap/ic_launcher` and names no
  round or adaptive icon.
- The UI's browser tab: `apps/ui/public/favicon.svg` is the master itself, linked from
  `apps/ui/index.html`. Vite copies `public/` into `dist/`, which both shells load.

To regenerate them after the master changes:

1. Render the master to a 1024 x 1024 PNG with a transparent background in Chromium (the icon
   tools may not draw every SVG feature). With Playwright (`@playwright/test` in `apps/ui`, or
   the machine's own `playwright`):
   ```js
   const browser = await chromium.launch();
   const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
   await page.setContent(`<style>html,body{margin:0;background:transparent}
     svg{display:block;width:1024px;height:1024px}</style>${svgText}`);
   await page.screenshot({ path: png, omitBackground: true });
   ```
2. `pnpm --filter @forerunner/desktop tauri icon <png>` and
   `pnpm --filter @forerunner/mobile tauri icon <png>`. The mobile run also writes the Android
   launcher icons into `gen/android`, because that folder exists.
3. Keep each app's files as they are. The CLI also writes `64x64.png` and `ios/` into both icons
   folders, `android/` into the desktop's, and an adaptive icon for the phone
   (`res/mipmap-anydpi-v26/ic_launcher.xml` and `res/values/ic_launcher_background.xml`, a white
   background). No config uses them: delete them, unless the change is meant to add them (an
   adaptive icon puts the tile on the launcher's white shape, which is the owner's choice).
4. Copy the master to `apps/ui/public/favicon.svg` and update `MASTER_SHA256` in
   `scripts/app-icon.test.ts`. Look at the 16, 32 and 256 px results (the `.ico` frames,
   `32x32.png`, `128x128@2x.png`) and check that the tray's running dot still reads on the
   32 px icon.

`scripts/app-icon.test.ts` (unit suite) decodes the shipped files: each PNG, each PNG frame in
`icon.ico` and `icon.icns`, the Android launcher icons. It asserts the design: a mahogany centre,
tan or cream just inside each edge, transparent corners (alpha under 32: the 16 and 32 px
frames keep a trace of 3 or 4 from resampling). It also checks that no file has the sha256 of
Tauri's stock icon, that each folder has the same files as before, that the favicon link points
at the master's bytes, and the master's own sha256.

### How to change it

- **A new tray action**: add the item id and `MenuItem` in `tray::install`, its text/enabled
  derivation to `state::tray_view` (with a test), the dispatch arm in `tray::on_menu` and the
  async action in `actions.rs`; call `tray::refresh` after every state change.
- **A new daemon event**: extend `sse::DaemonEvent` and `parse_daemon_event` (mirror the UI's
  `parseDaemonEvent`), handle it in `events::handle_event`.
- **A directory rule change**: change `packages/platform/src/paths.ts`, then `dirs.rs` and its
  fixture table in the same PR.
- **A new deep-link route**: add the root and its segment budget to `deeplink::ROOTS` and a
  case to the tests; document it in ADR 0031's list.
- **Another way to find `fr`**: add a step to `install::locate_fr` (keep the order of ADR 0026)
  with a `FakeFs` test.
- **The restart budget**: `restart::MAX_RESTARTS`, `STABLE_AFTER_SECS` and
  `decide_after_exit`; the tests enumerate every branch. The "gone" rule for a daemon the
  shell did not start is `restart::external_daemon_gone` and `MISSES_WITHOUT_REQUEST`; a
  test in `actions` pins that the misses fit the 90 s budget.
- **The desktop routes or the status field move**: change `actions::DESKTOP_STATUS_PATH` /
  `DESKTOP_REVOKE_PATH`; `actions::tests::desktop_paths_and_the_status_field_match_the_capability_source`
  reads `packages/capabilities/src/desktop/routes.ts` and `controller.ts`.
- **The hotkey grammar**: change `hotkey.rs` (`parse_chord`, `NAMED_KEYS`) and
  `apps/ui/src/shell/hotkey.ts` together and add the case to `apps/ui/test/hotkey-chords.json`;
  both test suites run every case, and
  `every_canonical_chord_is_accepted_by_the_plugin_parser` fails for a key the plugin does
  not know. **Another shell command**: add it to `build.rs`'s app manifest, the
  `generate_handler!` list in `lib.rs` and a capability (an unlisted command is refused);
  `apps/ui/test/shell-commands.test.ts` fails until all three are there. **Another plugin**:
  build it in `webview_acl.rs` (`page_scripts`, `REGISTERED_PLUGINS`); a page script that calls
  a command no window is granted does nothing in the page.
- **The Windows manifest**: a new setting (DPI awareness, long paths, a UAC level) changes the
  app's manifest, so it is a decision of its own: `windows-app-manifest.xml` would then differ
  from tauri-build's default and `build.rs`'s check and `windows_manifest`'s content test change
  with it, on purpose. When a tauri-build update changes its default, the build fails on every
  OS until the file is copied from tauri-build's `src/windows-app-manifest.xml` (and reviewed).
  Which binaries get it: `build_support/windows_manifest.rs`; any test binary that links
  tauri-plugin-dialog needs it on Windows.
- **The email routes move**: change `actions::email_settings_path` / `email_action_path`;
  `actions::tests::email_paths_match_the_route_table_source` fails until they match
  `packages/capabilities/src/email/routes.ts` again.

### Tests

```
cd apps/desktop/src-tauri && cargo fmt --check
cd apps/desktop/src-tauri && cargo clippy --all-targets -- -D warnings
cd apps/desktop/src-tauri && cargo test            # unit tests, no daemon, no network
cd apps/desktop/src-tauri && cargo check           # Linux here; Windows in CI (desktop.yml)
cd apps/desktop/src-tauri && cargo check --target x86_64-pc-windows-msvc --all-targets
                                                    # build.rs and the code for Windows; no linking
```

Unit tests live next to the code (`#[cfg(test)]`): `dirs` (override on every platform,
relative `FORERUNNER_HOME`, empty override ignored, the Windows/XDG cases of `paths.test.ts`,
the full fixture table per platform, home fallback, app name); `daemon` (a zombie counts as ended;
a refused connection, a time-out and a bad answer told apart and a slow daemon waited for, never
started beside, U-065; an action and a read answered after 2 s arrive while a
`/health` that slow is a miss, against a local HTTP server, and the two time limits, U-064; the file
`startDaemon` writes, missing/bad JSON/bad shape, off-machine URL refused, stale pid, attach vs
start, freshness as a changed file, a grandchild pid written after the spawn attaches, daemon
error bodies, client `Debug` hides the token, an older daemon replaced and a newer one kept);
`install` (install dir → node argv, Windows `node.exe` and `.cmd` shims, fall-through to PATH,
the tried list, `install.json` parsing and reading, staged version first, the bundled runtime
ahead of an old checkout's install record and of PATH on its own Node with
`TSX_TSCONFIG_PATH`, `FORERUNNER_INSTALL_DIR` still first, a bundle without Node skipped, a
staged version older than the bundle skipped and a newer one run on the bundled Node,
`runtime.json` parsing, verbatim `\\?\` drive and UNC paths made plain while other forms are
left alone, and no verbatim path in any part of the command Node gets); `version` (release and
pre-release order, non-versions); `selftest` (the flag and the report path, the log tail a
failed report carries); `restart` (file parsing, exit-code matching, one restart then
give up, rollback's extra relaunch, crash/stop, file round trip, the external "gone" rule per
signal, the external exit code); `actions` (email paths against the route table's source,
the desktop paths and `desktopControl.active` against the desktop module's source, the
external watch budget); `inject` (every field, JSON escaping, dev origin added once,
`Debug` hides the token); `sse` (frames across chunks and CRLF, bytes split inside a
character, invalid bytes, the line cap, comments, blank frames, notification validation and
truncation, restart/inbox/heartbeat/unknown, `desktop.indicator` on with names and off
without them, malformed refused, control characters and the cap, the status view's
`desktopControl` read the same way); `deeplink` (documented links, rejections,
safe routes, navigate script, navigation policy); `window_state` (monitor check, minimum size,
file round trip, a minimised window never remembered, U-077); `windows` (the first-close notice
marked only once shown, U-077; the hand-off line names how a link left and where, never a
query, a fragment or credentials); `devtools` (FORERUNNER_WEBVIEW_DEVTOOLS_PORT accepts only a
decimal port from 1024 to 65535 and refuses the rest in an escaped, shortened warning; the
arguments keep wry's whole default, its features and its autoplay policy, and add the port, on
Windows only; that default is from the wry Cargo.lock names; every window is built by
`windows::new_window`); `webview_acl` (the opener plugin puts no script into the page; every
plugin page script's refused calls are the reviewed ones, per window; the main window's one
plugin permission is the notification permission read, the splash has none);
`windows_manifest` (the manifest declares Common Controls 6.0.0.0 and nothing else; on
windows-msvc every binary gets it through `cargo:rustc-link-arg` with `/MANIFESTUAC:NO` and
tauri-build embeds none; every other target keeps tauri-build's own; `build.rs` decides by the
target, not the host, and checks the file against tauri-build's default; on Windows only, the
test binary reads its own resource 1 of type RT_MANIFEST and holds it to the same content);
`folder` (the hand-off line names the folder); `actions` (Quit asks from the count `/health` gives when it is
chosen, U-077); `state` (tray view for unreachable, kill/resume, email availability and
toggle, busy, desktop control on (title, tooltip first line, item, stop enabled) and cleared
on off, "the desktop" without an app and a new `on` replacing the names, the last report kept
but not stoppable while unreachable, a status read never overwriting a newer frame (and the
later of two reads winning), when a restart announcement starts the external watch, nothing
opening or starting during
Quit, a launch during Quit remembered, a spawn that raced Quit not recorded (U-062), `Debug`
hides the token); `supervisor` (log path, the log rotated above 5 MB keeping one older file
(U-077), spawn failure logged, `FORERUNNER_DAEMON_PROVIDER` forwarding only a known stand-in
and nothing without it, and the argv a real spawn gets with, without and with a refused value, the stop argv per OS, the group argv for the shell's own child;
Quit against real process trees: during the splash with no client, with a hung daemon (a local
HTTP server that accepts and never answers; the `daemon.json` pid is left alone) and with a daemon
that answers and goes after `POST /shutdown`, U-062; waiting for a slow daemon ends answered, gone
or still slow, U-065); `events` (reconnect backoff);
`secret`; `env`; `lib` (install id persisted, 0600); `hotkey` (O.1: the default chord is the
shared one; every accepted and refused case of `apps/ui/test/hotkey-chords.json` with the
same canonical form or reason as the UI; messages name the token; every canonical chord over
all keys and four modifier sets parses with the plugin's own parser; the state machine:
startup failure, retry of the same chord, no-op, register-then-release for another chord, a
refused change keeps the working chord, the press id check, another spelling of the held
hotkey adopted without a second registration; the startup fallback for a bad
saved chord; no X display reported; the preference file round trip and garbage; the event and
status JSON); `media` (the microphone allowed for the app origins only, the dev server only in
a dev build, unreadable or foreign pages denied, the decision follows the last loaded page,
the camera denied, other kinds left to the webview). The Tauri glue (window building, tray
wiring, dialogs, the plugin calls in `hotkey_shell.rs`, the permission handler's wiring in
`windows.rs`) is exercised by `tauri dev` and the CI build, not by unit tests. Last run
2026-10-23 on Linux (item w2-o1-hotkey, rebase onto the release head): `cargo fmt --check`
clean, `cargo clippy --all-targets -- -D warnings` clean, `cargo test` 90 passed, 0 failed
(74 of the base plus the 16 `hotkey` and `media` tests). Last run 2026-11-02 on Linux
(fix/win-tests, the Windows manifest): `cargo fmt --check`, `cargo clippy --all-targets -- -D
warnings` and `cargo test` (148 passed) clean; for `x86_64-pc-windows-msvc`, `cargo check
--all-targets` and `cargo clippy --all-targets -- -D warnings` clean (no linking).

### Known issues

- The tray's email item learns `settings.paused` from `probe_email` at start and when the
  daemon becomes reachable again; a pause or resume made on the Email page or from a phone is
  not pushed to it (the daemon's pause and resume routes emit no `/events` frame), so the
  item's text and the tooltip's "email paused" can lag until the next probe. A click still
  does the right thing: the routes are idempotent and the answer resyncs the state (review of
  w2-email-page, 2026-10-25, finding 4; an `email.paused` frame is the fix).
- A click on an OS notification does not open the window (the notification plugin reports no
  click on desktop); the `route` field is parsed for that day.
- Windows-only code (`creation_flags`, `node.exe`, `.cmd` shims, `http://tauri.localhost`)
  compiles by reasoning only: no Windows machine was available; the desktop CI workflow builds
  it on `windows-latest`.
- The Windows manifest's linking (`/MANIFEST:EMBED` into the app and the test binaries) is
  checked on `windows-latest` only, by the Desktop app workflow's "Rust unit tests" step (a
  test binary without it does not start, and `this_test_binary_embeds_the_manifest` reads what
  was embedded) and its installer steps. On Linux,
  `cargo check --target x86_64-pc-windows-msvc --all-targets` runs `build.rs` for that target
  and checks the code, and the `windows_manifest` tests check the plan, but nothing links. The
  app's own embedded manifest is not read back by a check: it gets the same linker arguments as
  the test binary.
- Global hotkey: on Linux it works through X11 (XWayland on a Wayland desktop); a pure Wayland
  session without XWayland gets "not registered" with the reason, and under XWayland some
  compositors deliver the chord only while an X window has focus. A `DISPLAY` that names no
  reachable X server reads as "active": global-hotkey's X11 thread exits and its `register`
  then answers Ok (global-hotkey 0.8 `x11/mod.rs`), so the shell cannot tell. A desktop-portal
  (`org.freedesktop.portal.GlobalShortcuts`) registration would close that and is not built.
- Global hotkey: a press while the main window does not exist yet (not attached, or being
  rebuilt after a daemon restart) starts the attach but is not queued; the human presses again
  once the window is up. The hotkey's registration and the press have been exercised through
  unit tests of the pure logic only; a run in a real desktop session is not recorded in
  `docs/status/gates.md` yet (no display here).
- Linux tray needs an AppIndicator host (GNOME needs the AppIndicator extension); without one
  the icon is invisible but the window and the daemon work.
- The first run against the real daemon end to end (attach, restart, deep link) is not yet
  recorded in `docs/status/gates.md`.
- `docs/requirements.md` rows K.8, S.8, S.28, M.3 and M.4 do not list the shell's test
  modules (`apps/desktop/src-tauri/src/{state,restart,sse,dirs,daemon,actions}.rs`) yet; same
  ownership.

## Approvals web

`apps/approvals-web`: the web fallback for approvals and chat (spec K.8), a separate React 19
+ Vite + Tailwind 4 page served by the state service (ADR 0024). It talks to the state
service as a `web` device (ADR 0009) and never to a daemon; ADR 0034 records the decisions
the spec left open (link and session, per-tab key, the re-entered code for high-risk answers,
chat as a remote command, presence, routes).

### When to use it

When no paired phone or desktop app is at hand: a human gets a link (desktop notification,
email, or copied from Settings → Devices), opens it in any current browser, answers the
requests that wait on them, asks the agent a quick question that the PC answers, or stops
everything. It is a fallback, not the app: no project pages, no settings, no voice, no
uploads, no reviews. Credentials are never entered here (a `credential` request shows a notice
instead of a field: secrets go into the vault from the desktop app).

### How the link is issued

The desktop runtime (admin) calls `POST /pairing/start { humanId, kind: "web", scopes,
ttlSeconds }` and sends `<service url>/<page path>#code=<code>` through the notification
channel. The default `web` scopes are `read`, `write:inbox`, `write:queue`,
`write:approvals`; add `write:remote` when the human should be able to chat and use the kill
switch from the web (the page disables both with the reason when it is missing). The code is
in the fragment: no server, proxy, log or referrer ever sees it, and the page strips it from
the address bar before doing anything else. The runtime side (issuing from the daemon, a
"Send web link" button in Settings → Devices) is not built yet; `scripts`/`fr` can call the
route by hand meanwhile.

### Auth

On load the page reads `#code=`, generates an Ed25519 key with WebCrypto, posts
`/pairing/complete { code, publicKey, proof, name, platform: "web" }` and receives the scoped
session token. Token, scopes, device id and the private key (JWK) are kept in
`sessionStorage` under `forerunner.approvals.session`, nowhere else: closing the tab signs
out, `Sign out` clears it, a session issued by another service URL or past its expiry is
dropped. Every mutation is signed (`X-Device-Signature` over
`METHOD\npath?query\nsha256(body)\ntimestamp\nbiometric=0`, `X-Device-Timestamp` in epoch
milliseconds); reads carry only `Authorization: Bearer`. The token never appears in a URL, an
error message, a cookie, `localStorage` or console output (asserted by
`test/app.test.tsx` and `test/client.test.ts`).

High-risk answers (`risk: "high"` or a change card with `risk: "high"`): the page never sends
the biometric flag; it asks `POST /confirm/challenge { requestId }`, tells the human where the
fresh code went (`channel`), and posts the answer with `confirmation: { challengeId, code }`.
`403 confirmation_invalid` keeps the dialog open with the reason and a "Send a new code"
button; a service without the route (`404`) gets "cannot send confirmation codes yet, confirm
from your phone or the desktop app". The route is specified in ADR 0034 and implemented by the
test fake; the state service still has to add it (listed under Known issues).

Config (`src/api/config.ts`): `window.__FORERUNNER__.stateUrl` → `VITE_STATE_API_URL` →
`window.location.origin` (the service serves the page). For the dev server (`pnpm dev`, port
1430) set `VITE_STATE_API_URL` and the service's `FORERUNNER_STATE_API_CORS_ORIGIN`.

### Screens

```
apps/approvals-web/
  index.html, vite.config.ts (base "./": dist/ mounts anywhere), vitest.config.ts, tsconfig.json
  src/
    main.tsx            StrictMode + MemoryRouter + App
    App.tsx             fragment code → exchange → session; sign-in states; routes / and /chat
    api/config.ts       service URL resolution
    api/crypto.ts       base64/hex, SHA-256, canonical request, WebCrypto Ed25519 (generate, import JWK, sign, verify)
    api/types.ts        zod schemas for every response (views mirrored from api-types.ts and the service), ChangeEvent
    api/session.ts      parseFragment, stripFragment, load/save/clear, exchangeCode
    api/client.ts       createClient(): me, health, projects, inbox, answerRequest, markRead, confirmChallenge,
                        devices, sessions, remoteCommands, remoteCommand, sendRemoteCommand, stream; ApiError, describeError
    api/events.ts       SseParser, subscribeChanges(): fetch-based SSE, Last-Event-ID resume, polling fallback
    lib/clock.ts, lib/storage.ts (sessionStorage behind try/catch), lib/presence.ts (pcPresence)
    store/AppContext.tsx AppProvider: projects + active project (sessionStorage), needs-you count, presence, feed mode,
                        onChange/onPoll subscriptions, go-live catch-up
    components/ui.tsx   Button, Badge, Banner, Loading, Dialog (native <dialog>)
    screens/SignIn.tsx, Shell.tsx, Inbox.tsx (RequestCard, MessageCard), ConfirmCodeDialog.tsx, Chat.tsx
  test/
    setup.ts, fake-state-service.ts (node:http), harness.tsx, *.test.ts[x]
```

| Screen | What it does | Routes used |
| --- | --- | --- |
| Sign-in | states: exchanging, error in plain words (used or expired link, unreachable service, unsupported browser), idle ("open this page from the link") | `POST /pairing/complete` |
| Header (Shell) | active project always shown (`<select>`, remembered per tab; defaults to the stored choice, else a blocked project, else the first), Inbox with the needs-you badge ("3 need you", every open card, the Inbox heading's count), Chat, feed badge (live / polling / connecting), kill switch (confirm dialog → `kill {scope:"all"}` to every runner that is present: `pc` when a PC is online, `cloud` when it runs sessions; enabled when either is there, so cloud-only work can be stopped from the web; one request per target, a refusal shown next to the other target's status; pick-up and outcome shown), Sign out | `GET /projects`, `GET /devices`, `GET /sessions?status=running,paused`, `GET /remote/commands`, `POST /remote/commands`, `GET /remote/commands/:id`, `GET /events` |
| Inbox | "Needs you (N)", every open card (`needsYouOf`: the service's `needsYouCount`, else the open cards listed), blocking first (then newest), each in the desktop's words the service sends (title, body, lists, buttons each with its line, asked once where the button says so, `input: "text"` taking words as `{ choice, text }`, a text box only where `reply` takes words, the steps under Details), with its project and the task it is about (`Task: <title>` from the service's `taskTitle`, U-073), and on a high-risk card the one line "This page asks for a fresh code before it sends your answer."; from a service older than the words, the reason as the title, the options as buttons and the steps under Details; answer posts `{ version, answer }`; `409` shows "changed on another device" with Reload; answered requests leave the list and are not asked again (the service lists open ones; the runtime records the decision, spec J.4); a credential request shows no answer controls, and a cloud runner vault unlock (`runnerUnlockOf`, spec S.12, ADR 0068) names the runner and says this page has no keyring, so unlock from the desktop or Android app; Updates with who sent each, its words, a warning by an amber dot ("Worth a look" for a screen reader, never the stored type as a word) and Mark read; reloads on `human_request.changed` / `message.changed` and on polls | `GET /inbox?humanId=`, `POST /requests/:id/answer`, `POST /confirm/challenge`, `POST /messages/:id/receipt` |
| Chat | read-only quick chat for the active project relayed as `chat` remote command; the reply arrives through the command's result (`{ reply }`); "answering…", "not picked up yet", failures in plain words; disabled with the reason when the link has no `write:remote`, when no PC is online, or when there is no project (the kill switch, by contrast, stays usable for a cloud runner alone) | `POST /remote/commands`, `GET /remote/commands/:id` |

Presence (`lib/presence.ts`): a PC counts as online when a `desktop` device was seen within
five minutes, a session runs or pauses on the `pc` runner, or a runner touched a remote
command within five minutes; cloud sessions set `cloudActive` for the kill switch. Refreshed on
`device.changed`, `session.changed`, `remote_command.changed` and every poll.

Catch-up rule for remote commands (Shell and Chat): the feed does not poll in live mode, and
a command's `remote_command.changed` events can arrive before the screen knows the command
(the POST response is still in flight, or the banner's subscription starts only after every
target answered). So the screen never relies on the event beating it: the kill banner fetches
each command once right after subscribing, the chat tracks the command id in a ref the moment
the POST answers and fetches the command once after adding the entry, and a fetched view
replaces the shown one only when its `version` is newer (two fetches overtaking each other
cannot roll a `done` back to `picked up`). Keep this when adding another command-driven
screen; `test/harness.tsx` `delayingFetch` reproduces the slow-response case.

### Tests

```
cd apps/approvals-web && pnpm typecheck   # tsc over src and test
cd apps/approvals-web && pnpm test        # Vitest, jsdom, fake state service on 127.0.0.1
```

Testing Library and Hono are not among this app's dependencies, so `test/harness.tsx` mounts
the page with `react-dom/client`, drives it with `act()` and a `waitFor`, can replace the
page's fetch (`delayingFetch`, `remoteCommandPost`: hold one response after the fake answered,
to reproduce races against the feed), and `test/fake-state-service.ts` is a `node:http` server: pairing codes, hashed tokens, Ed25519
signature verification (`node:crypto`, SPKI prefix), the five-minute window and replay guard,
scope checks, version conflicts, the high-risk rule with the `/confirm/challenge` stand-in, a
scripted PC that picks commands up and answers chat, SSE with `Last-Event-ID` replay, and a
record of every call. Options `supportsConfirm: false` and `supportsChat: false` make it
behave like the state service does today. `vitest.config.ts`'s `globalSetup` gives the run one
temp folder, removed at its end (testing.md, "Where test temp files go"); `test-tmp.test.ts`
fails when it is not wired.

| File | Covers |
| --- | --- |
| `crypto.test.ts` | base64/hex, SHA-256 against `node:crypto`, the canonical string (five lines, `biometric=0`), sign/verify round trip, pairing proof |
| `session.test.ts` | fragment parsing (fragment only, never the query string), strip, load/save/clear (expired, other service, malformed), exchange (single use, scopes, code only in the POST body), error wording |
| `client.test.ts` | bearer-only reads, signed mutations the fake accepts, a forged key refused, error codes and `describeError`, contract validation rejects bad bodies, dead service, token in no URL or message |
| `events.test.ts` | `SseParser`, frame validation, live stream with the token in the header only, polling fallback and retry, `Last-Event-ID` resume with replay of what was missed |
| `presence.test.ts` | each signal, stale/revoked/phone devices, cloud flag |
| `app.test.tsx` | exchange from the link, fragment stripped, token in `sessionStorage` only and never in cookie / `localStorage` / console / URLs / address bar, reload reuses the session without a second exchange, foreign session ignored, sign out, used or unknown code |
| `inbox.test.tsx` | blocking first with the title / Details / options, answer with version and signature then gone for good, free text where the card takes words, credential notice, one case per kind of card reading the daemon's `requestWords` (a failed task's sign-off card with Cancel task asked once, the monthly-cap change card through the fresh code, a decision with words, a card that only tells with Got it, a credential card, and a service older than the words), the Updates without stored types, "Needs you (N)" and the badge following answers, 409 → Reload → answer with the new version, high-risk code flow (wrong code, right code, `biometric` header never sent), service without the route, mark read, reload on another device's answer, read-only link |
| `chat.test.tsx` | relay as `chat` command with project and text, reply shown, a reply the feed announced before the POST response arrived is still shown in live mode (regression), disabled without a PC (and enabled when a session appears), disabled without `write:remote`, service without chat, failed answer |
| `shell.test.tsx` | active project shown and remembered, kill switch confirm/cancel/confirm → command with `scope: all`, outcome shown, PC status kept next to a cloud refusal, PC outcome still shown when the cloud POST answers late in live mode (regression), cloud-only kill when no PC is online (only `cloud` is posted), disabled without scope or without any runner |

### Requirement IDs covered

K.8 (web fallback for approvals; active project in the header), K.4 and J.3 (inbox, blocking
first, context, why, options, blocking flag), J.4 (answered requests are not asked again on
this surface), J.1 and O.1 partial (quick chat from the approvals page, relayed to the PC),
R.4 partial (remote commands from a device, pick-up visible), R.7 (scoped session token,
nothing but the session on the device, high-risk needs a fresh confirmation; biometrics
replaced by the code per ADR 0034), Q.8 partial (high risk never from a plain "yes"), S.8
(kill switch from the UI), S.4 (token and key never in logs; the tests assert it).

### Known issues (approvals web)

- The state service has no `POST /confirm/challenge` and no confirmation check in
  `answerRequestAs` yet; high-risk answers from the web fail with the explanation until it
  lands (ADR 0034 item 4).
- The page sends chat as `command: "chat"` with `{ projectId, text }`, but `REMOTE_COMMANDS`
  in the service (`services/state-api/src/routes/remote.ts`) has no `chat`, so the service
  refuses it (`validation`) and the page shows "does not relay chat yet" (ADR 0034 item 5).
  The daemon's `RemoteCommandWatcher` runs the phone's chat envelope (`command: "start"`,
  params `{ v: 1, kind: "chat", text, projectId, clientId }`); sending that envelope from the
  page, or adding `chat` to the service, would close it. The kill switch completes against
  the real service: the watcher consumes `kill` (ADR 0034 item 6).
- Nothing issues the link yet (no daemon route or Settings button calls `POST /pairing/start`
  with `kind: "web"`). The daemon registers its `desktop` device row (`registerDesktopDevice`
  in `packages/runtime/src/daemon/compose.ts`) on every store whenever its background
  services run (ADR 0030: the row the desktop app confirms a high-risk change on), and
  heartbeats it (`DesktopPresence`) only when remote commands are enabled
  (`remoteCommandsEnabled`): by default on a shared store; on a solo `sqlite:` store only
  with `FORERUNNER_REMOTE_COMMANDS=1`, so without the variable the row exists but is never
  heartbeated and no remote command is picked up.
- The service does not serve `dist/` yet; build with `pnpm --filter @forerunner/approvals-web
  build` and mount the folder (relative asset paths).
- Ed25519 in WebCrypto needs a current browser (Chrome 137+, Firefox 130+, Safari 17+); older
  ones get a plain message at sign-in.

## Android app (`apps/mobile` and `apps/ui/src/mobile`)

### Purpose

The phone client of spec module R (ADR 0009, ADR 0024, ADR 0026, ADR 0032): the same React
bundle as the desktop, mounted under `/m`, wrapped by a thin Tauri 2 Android shell. The phone
never talks to a PC's daemon. It pairs with the shared state service, reads its projects and
inbox, answers requests (high risk with the platform biometric prompt), relays quick chat,
push-to-talk voice turns and natural-language control to the PC as remote commands, uploads
photos, files and documents to a project, reviews PRs and critic findings (comment, approve,
reject), and shows the change log with Undo.
Heavy work stays on the PC or the cloud runner (R.8).

Requirements covered: R.1 (Tauri 2 Android target sharing the UI; the release APK signed by
Gradle with the keystore `scripts/android-keystore.mjs` prepares and verified by
`scripts/android-apk-verify.mjs` in CI, see `release.md` "Signing"; Play track and update
channel pending), R.2 (pairing by QR /
`fr://` deep link / typed code; own key; forget here, revoke on the desktop), R.3 (state
service client, live SSE with polling fallback, offline outbox flushed on reconnect), R.4
(start / pause / stop / kill as remote commands with `target: "pc"`; the live session log
screen), R.5 (quick chat as a remote command, natural-language control, notes to the
next-session queue, answering requests, uploads, PR and critic review, push-to-talk relayed to
the PC's voice loop, ADR 0080; the emulator run is open), R.6 partial
(in-app notices for approvals, sessions, budget warnings and messages with quiet hours; FCM
wired end to end and built in only when the `GOOGLE_SERVICES_JSON_BASE64` secret is set, so
the shipped APK is the polling stand-in until the human adds it), R.7 (biometric assertion inside the signed string for high-risk
answers, scoped 30-day tokens, no secret on the phone but its own wrapped key and token, lost
phone revoked from the desktop), R.8 (the phone only controls, contributes and reviews). On
the phone side also Q.2 to Q.4, Q.9 and Q.11 (understanding, active project in the header,
one change card for a plan, change log with undo), K.4 and J.3 (inbox, blocking first), F.3
(realtime), S.4 (no token or key in logs; tests assert it).

### How it works

```
apps/ui/src/api/
  state-signing.ts   canonical request string (= services/state-api/src/auth/crypto.ts), SHA-256 and
                     Ed25519 via WebCrypto, DeviceSigner and BiometricPort ports, the simulated prompt
  state-client.ts    typed client: pairing, /me, projects, inbox, requests, receipts, messages, queue,
                     remote commands (RemotePlanEnvelope / RemoteChatEnvelope / RemoteVoiceEnvelope,
                     verbForPlan), sessions, devices, /sync/outbox, uploads (signed multipart built by
                     multipartBody, so the bytes signed are the bytes sent), reviews (list, comment,
                     approve / reject); every mutation signed, biometric flag only from an assertion
  state-sse.ts       /events and /sessions/:id/events over fetch; live -> polling -> offline, resume
apps/ui/src/mobile/
  MobileApp.tsx      the /m route tree, header (active project, sync badge), bottom nav, the simulated
                     biometric dialog (outside the shell only)
  store.tsx          MobileController: bootstrap, pairing, refresh, change feed, outbox flush, answers,
                     receipts, notes, planCard/sendPlan/undo, chat; MobileProvider, useMobileState
  intent.ts          phrases -> module-Q commands (EN/DE, CHF/USD, tonight/tomorrow/until HH:MM), one
                     question with options when unclear, refuses content envelopes; a CHF with more
                     than two decimals is a `refusal` (CHF_TWO_DECIMALS) and no plan, a decimal
                     comma stays one amount (A01 fix-up 1, ADR 0008)
  change-card.ts     ONE card per plan (risk, scope, duration, cost), inversePlan, renderCard;
                     `planAmountProblem` refuses a plan whose CHF has more than two decimals (the
                     card builder and the controller's sendPlan check it), an undo restores a
                     stored figure in whole centimes (A01 fix-up 1)
  change-log.ts      per-install log (200 entries), remote status mapping, canUndo
  outbox.ts          offline queue, batches to /sync/outbox, duplicates never applied twice
  uploads.ts         offline upload queue: files picked while unreachable, resent under their clientId
                     on reconnect (persisted up to 2 MiB in total, the rest held in memory)
  voice.ts           push-to-talk ports: VoiceRecorder (webRecorder: getUserMedia + AudioContext, 16 kHz
                     mono PCM), Speaker (webSpeaker: speechSynthesis), encodeTurn (5 s cap), toRelayPcm
  pairing.ts         fr://pair?u=&c=&h=, web link, qr JSON, bare code; buildPairingLink
  push.ts            PushPort, PollingPush (the stand-in), quiet hours, noticeFor(feed event),
                     parsePushLink / safeAppPath (fr://open?link=), pushTokenFingerprint
  storage.ts         per-install localStorage keys, SecureStore (shell | browser | memory); the
                     cloud runner's vault key sits in the shell's secure store under
                     runner-vault-key-<runner> (ADR 0068)
  shell-bridge.ts    invoke wrappers: shell_info, device_key_*, secure_store_*, assert_biometric,
                     push_status, barcode scan, deep links
  screens/           Pairing, Home, Inbox, Chat (with push-to-talk), Reviews, Upload, Remote, Changes,
                     Settings, Session (live log);
                     Inbox names each card's project and task (`Task: <title>`, U-073) and
                     renders a cloud runner unlock as the shared UnlockCard with
                     `controller.runnerKeys` (secureStoreRunnerKeys in the shell, read-only
                     without one) and `controller.answerUnlock` (biometric first, the window
                     recorded on the phone after the service accepted the answer); the
                     auto-answer inside the phone's window runs in `MobileShell`
                     (MobileApp.tsx) over the controller's inbox, on every screen
apps/mobile/
  package.json       tauri CLI scripts; test:emulator -> e2e/run.mjs
  e2e/run.mjs        emulator run (build, boot, install, fake service, CDP smoke); README.md has the
                     adb / gradle commands by hand
  e2e/webview-console.mjs  forwardPageConsole: the page's console and uncaught exceptions as
                     `webview:` lines on the runner's stdout (ADR 0086); its own module, typed by
                     webview-console.d.mts, so the driver below is untouched; tested in cdp.test.ts
  e2e/cdp.mjs        raw CDP client and DOM driver for the smoke (ADR 0054): /json/list, page socket,
                     Runtime.evaluate queries, Input.* clicks and fills; no eval in the page (CSP);
                     click = a layout-settle wait, instant scrollIntoView, measure + hit test +
                     guard in one in-page call, then CDP mouse events; the click guard (ADR
                     0087): events that land outside the measured element are stopped in the
                     page (the guard stays up until the attempt's click arrives, and records
                     where the page saw the event) and the click is sent again; after three
                     guarded misses at one unchanged box the fallback ladder (ADR 0087
                     amendment of 2026-10-25: a mouse click shifted by the reported offset, an
                     Input.dispatchTouchEvent tap, element.click() in the page), each step a
                     `click fallback:` line on stdout; click({ modifiers: ["Control"] }) holds
                     the keys through every mouse event (a Ctrl+click; modifierMask) and ends
                     the ladder after the shifted mouse click, since a tap or element.click()
                     would drop the key; describePage for the runner's page:
                     lines; cdp.test.ts against a fake endpoint
  e2e/cdp.d.mts      types of cdp.mjs for the test (keep in step); e2e/jsdom.d.ts: the jsdom slice it uses
  src-tauri/
    Cargo.toml, tauri.conf.json (no static window; deep-link scheme "fr"; CSP allows 127.0.0.1 and 10.0.2.2)
    capabilities/default.json (core, deep-link, log), mobile.json (biometric:allow-status,
                       biometric:allow-authenticate, barcode-scanner; Android/iOS only)
    src/lib.rs         run(): plugins, KeystorePlugin registration (Android), Shell state, injection
                       script, deep links, the window
    src/commands.rs    the invoke commands, Shell (secure files, config, info, push), build_shell,
                       the Android KeystoreWrapper over the Kotlin plugin
    src/keystore.rs    DeviceKey (ed25519-dalek; Debug redacts), Wrapper trait, SecureFiles (0600,
                       atomic writes), SESSION_TOKEN_KEY
    src/biometric.rs   BiometricOutcome; asserted() only after the platform prompt succeeded;
                       refusal_from_status / outcome_from_auth (the plugin's reason, never empty);
                       wait_bounded + PROMPT_LIMIT (45 s); TicketBook
    src/config.rs      <config>/mobile.json (state_url, device_name, install_id), recover(), the
                       fr://pair link parser
    src/dirs.rs        app_dirs(): mirror of packages/platform/src/paths.ts appDirs()
    src/push.rs        PushPort: PollingPush, FcmPush, FcmPending; configured(token, fcm_configured); Shell::set_push_token
                       follows the token push_status re-reads from info
    gen/android/app/build.gradle.kts
                       the Tauri-generated Gradle module (kept after `android init`), plus the release
                       signing config read from gen/android/keystore.properties when the file exists,
                       and FCM (firebase-messaging, src/fcm, the google-services plugin,
                       BuildConfig.FCM_CONFIGURED) only when app/google-services.json exists
    gen/android/app/src/main/java/app/forerunner/mobile/KeystorePlugin.kt
                       AES-256-GCM key in the Android Keystore (StrongBox when present) that wraps the
                       seed and the token; info (model, strongBox, biometric, fcmToken or null,
                       fcmConfigured)
    gen/android/app/src/main/java/app/forerunner/mobile/MainActivity.kt
                       notification tap -> fr://open?link=; POST_NOTIFICATIONS asked once (FCM builds);
                       the content view padded by the window insets (edge to edge, below)
    gen/android/app/src/main/java/app/forerunner/mobile/SafeArea.kt
                       Edges, SafeArea.padding: per edge the largest of system bars, cutout, keyboard
    gen/android/app/src/main/java/app/forerunner/mobile/PushLinks.kt, PushTokenStore.kt
                       pure link, kind and channel rules (JVM-tested); the token in private prefs
    gen/android/app/src/fcm/   ForerunnerMessagingService, FcmStartup, AndroidManifest.xml (FCM only)
    gen/android/app/src/test/  PushLinksTest, SafeAreaTest (JUnit 4)
scripts/android-google-services.mjs
                       GOOGLE_SERVICES_JSON_BASE64 -> gen/android/app/google-services.json (checked)
```

**Edge to edge.** Android 15+ draws every app targeting SDK 35+ (this one targets 37) under
the status and navigation bars, and `MainActivity` also calls `enableEdgeToEdge()`. The WebView
was laid out from y = 0, so on the signed rc.3 APK (Samsung SM-S911B) the header ran under the
clock and the sync badge under the battery icon. `MainActivity.padContentForInsets` sets an
insets listener on `android.R.id.content` (the WebView's parent): it pads that view by
`SafeArea.padding(systemBars, displayCutout, ime)`, per edge the largest of the three (they
overlap: the keyboard's bottom inset includes the navigation bar), and returns
`WindowInsetsCompat.CONSUMED`. The fix is native, not CSS: the page needs no
`env(safe-area-inset-*)` or inset variables, and because the insets are consumed a WebView that
reports `env(safe-area-inset-*)` itself sees zero, so nothing pads twice. The UI's fixed header
and bottom nav sit inside the padded WebView unchanged. The padded strips show the theme's
window background (Material 3 DayNight); the status bar icons follow `enableEdgeToEdge`'s
light/dark choice. The keyboard inset means the WebView shrinks above the keyboard, which
`adjustResize` no longer does for an edge-to-edge window. The activity uses `adjustResize` (so Android 10, the minimum, reports the keyboard as an inset
too), and the window background is the page's (white, `#0A0A0A` at night), so the padded strips
under the status and navigation bars match the header and the bottom navigation.

**Boot.** The shell resolves the app directories, loads `mobile.json`, builds the secure
files over the Keystore wrapper (Android) or the file wrapper (desktop dev builds; Settings
says "file"), and injects `window.__FORERUNNER__ = { platform: "android", shellVersion,
installId, stateUrl, deviceName }` before the bundle loads. `App.tsx` mounts `MobileApp`
when `platform` is `android` or the path starts with `/m`. `MobileController.bootstrap`
reads the saved session record (ids, scopes, expiry; never the token) and the token from the
secure store; with both it goes to Home, refreshes `/me`, projects and inbox, opens the change
feed and flushes the outbox; otherwise it shows Pairing. A deep link or a scan pre-fills the
code and the service URL.

**Pairing.** The desktop (admin) starts a pairing (`POST /pairing/start`); the phone posts the
code, its public key (`device_key_public`, generated on first use) and the proof
`sign("pair:<code>")`; the service answers with the device id and a scoped session token,
stored through `secure_store_set` (Keystore-wrapped). The same key signs every later
mutation (`X-Device-Signature`, `X-Device-Timestamp`, strictly increasing timestamps).

**High risk.** `MobileController.answerRequest` asks the `BiometricPort` first when the
request's `risk` or its change card's risk is `high`; only a returned assertion sets
`biometric=1` in the signed string and the `X-Biometric-Assertion` header, and the flag is
bound to the prompt in code (ADR 0032 item 3): a successful `assert_biometric` (Android's
BiometricPrompt through tauri-plugin-biometric; `asserted: false` with a reason on every
other target) issues a one-time ticket the shell keeps (`biometric::TicketBook`, 120 s),
and `device_key_sign` signs a canonical string whose last line is `biometric=1` only against
that ticket, consuming it. A screen that fabricates `{ asserted: true }` is refused by
`ShellSigner` before the IPC and by the shell (`biometric ticket missing` / `unknown or
already used`); the client reports `biometric_required` and sends nothing. Outside the shell
the simulated dialog says it is simulated and draws its ticket from `WebCryptoSigner.tickets`,
which applies the same rule. A cancelled prompt sends nothing. High-risk answers are never
queued.

**A phone that cannot confirm** (ADR 0086; `android.yml` run 39952987240, an emulator without
an enrolled fingerprint). Everything the biometric step can do other than resolve a ticketed
assertion in time is a refusal: `null`, a rejection of any shape (string, `Error`, a plugin's
`{ message, code }`), a synchronous throw, a malformed outcome, a prompt that does not answer.
`MobileController.assertHighRisk` races the port against `biometricTimeoutMs` (default
`BIOMETRIC_TIMEOUT_MS`, 60 s) and throws `biometric_required` with `details.reason`; the card
shows "This answer needs a biometric confirmation (<reason>)." under `m-request-error` and
its buttons work again; a success that arrives late is dropped, and a simulated prompt still
open when the bound runs out (web build) is closed with the refusal. In the shell,
`assert_biometric` runs the plugin's blocking `status` / `authenticate` on their own thread
behind `biometric::wait_bounded` (`PROMPT_LIMIT`, 45 s, inside the UI's bound), so it always
answers: the plugin's text for a not-available status ("Biometrics not enrolled.", else its
`errorCode`), "not confirmed: <the plugin's words>" for a failed prompt, "did not answer
within 45 s" or "failed without an answer" (a panic) otherwise. `shellBiometric` rejects with
`BiometricRefusedError(<reason>)` for a reasoned `asserted: false` and with "the shell's
prompt failed: <IPC error>" for a rejected invoke (`failureText`). Both ends of the step are
logged to the page console (`forerunner: high-risk answer: asking the biometric prompt` /
`... refused on the phone: <reason>`), which the emulator runner forwards; the shell logs
`assert_biometric: asserted=... method=... reason=...` to logcat, never the ticket.

**Remote control and the change card.** The Remote screen (and Chat, when a message is a
change sentence) parses the words with `intent.ts`, builds one `MobileChangeCard` for the
plan, and on Confirm sends ONE `POST /remote/commands` with the plan envelope (ADR 0032 item
4), logs the entry, follows the command through `remote_command.changed` events (or polling)
to `picked_up` / `done` / `failed`, and offers Undo while the entry is reversible: Undo sends
the inverse plan with `undoOf`. The scenario-9 sentence becomes `project.switch(proj_game)`,
`budget.set(scope session, 15 CHF, until 06:00 tomorrow, proj_game)` and
`session.start(proj_game, runner pc)`; the controls build the same plan, plus a Pause and a
Stop-everything control. Project names that contain a clause word ("Rock and Roll") are
guarded before the sentence is split. The card's old values come from service data, never
constants: project budgets from the cards, the human's monthly cap from `/me` `monthlyCap`
when the service sends it (it does not yet: the card then says "the current cap" and treats
a monthly change as high risk), the CHF rate from the cards' USD/CHF pairs
(`DEFAULT_CHF_PER_USD` only when none is known).

**Sync.** `subscribeStateEvents` streams `/events` with the bearer header through `fetch`
(EventSource cannot send it) and resumes with `Last-Event-ID`; when the stream is refused or
drops it polls the inbox and pending commands every 5 s and retries the stream every 30 s;
when polling fails too the mode is `offline`. The header badge and Settings show
`live / polling / offline` and the number of queued actions. An auth loss (`unauthorized`:
revoked on the desktop, or the token expired) runs `MobileController.lostAuth`: token,
session record and key go, the outbox and the change log stay, the notice and the pairing
screen count the queued actions, and `pair` flushes them under the new device. Only
`forgetDevice` ("Forget this device") clears them.

**Uploads, reviews and voice (spec R.5, [ADR 0080](../decisions/0080-phone-uploads-reviews-and-voice-relay.md)).**
The Upload screen (nav "Upload") picks a file through the web file input, or a photo through
the camera input (`accept="image/*" capture="environment"`; the Android shell has no picker
or share-target command yet), lets the human rename it, pick the project and the kind
(photo / document / file, guessed from the type), and shows the service's cap
(`GET /projects/:id/uploads` returns `maxBytes`) before and after the pick; a file over it is
refused on the phone (`MobileController.uploadFile`, `payload_too_large`) before a byte
leaves. The upload is `POST /projects/:id/uploads` as signed multipart with a fresh
`clientId`; the progress shows the phases (reading, sending, uploaded or queued; `fetch` has
no upload progress events). Unreachable, the file goes to `UploadQueue` and the header's
"n queued" counts it; a file over the queue's storage budget (`PERSIST_MAX_BYTES`, 2 MiB in
total) is held in memory only, and the screen (`m-upload-memory-only`) and the notice say it
is lost if the app closes before it is sent; `flushOutbox` sends it first on reconnect, a 4xx drops it with a notice,
and a resend after a lost answer is answered with the asset already made (the service's
`clientId` idempotency), so the project never gets a second copy. The Reviews screen (nav
"Reviews") lists `GET /reviews?projectId=` for the chosen project: task, PR link, verdict,
grade, tier, summary and every finding with severity, status and the required action ("Needed:
…", left out when the critic named no fix: the daemon sends it empty, run L3, L3-research-3); the
open approval request on the review's task (from the inbox) is shown as "waiting on you".
Comment is `POST /reviews/:id/comment` (a message to the agent responsible); Approve and
Reject are `POST /reviews/:id/approve|reject { body?, requestVersion? }`, which answer that
request at the version the phone saw, with the request's own option for the verdict (U-027:
Approve is the card's accept / yes / approve button, Reject its revise / rework / reject / no
button), so the outcome is the one that click has in the Inbox; the fake state service picks
the option with the same `reviewVerdictOption` (`mobile-reviews.test.tsx` asserts the stored
answer is the card's "Approve" / "Reject"). `MobileController.reviewVerdict` reads the inbox afresh
before it decides, so an approval filed after the last load is seen. When that request is high
risk the biometric prompt runs first and the flag is signed into the request (ADR 0045, the
rule of high-risk answers); a cancelled prompt sends nothing. Should the service still answer
`biometric_required` (a request the phone could not see, the inbox unreachable), the prompt
runs then and the verdict is sent once more with the flag. The service answers the request
before it messages the agent, so a refused verdict tells the agent nothing
(`state-service.md`). Verdicts are never queued. On Chat, "Hold to talk"
(pointer or Space / Enter held) records through `env.recorder`; the release (or the 5 s limit,
released for the human) sends ONE `POST /remote/commands` whose params are the voice envelope
`{ v: 1, kind: "voice", projectId, clientId, audio: { pcm, sampleRate: 16000, channels: 1,
durationMs } }`; the PC's watcher runs it through its voice loop (`runtime.md`, "The phone's
push-to-talk"), the result's `said` replaces the bubble's "Voice turn (n s)" and its `reply` is
shown and spoken through `env.speaker`. Where the page cannot record (the Android shell today:
`envFromGlobals` gives it no recorder; or a refused microphone, after which the screen switches
over) the button is "Say it" and relays the typed line as `transcript` instead. A PC without
voice answers `failed` and the screen says so; so does a PC that picks the turn up more than
two minutes late (`expired`, never run; `runtime.md`).

**Push.** `push.rs` and `push.ts` keep one port with two modes, decided by the Android build
(ADR 0085 point 9 and its amendment of 2026-10-25; ADR 0032 item 6).

The service half (ADR 0085, `state-service.md`, "Push to Android"): the state service
accepts `pushToken` at `POST /pairing/complete`, takes refreshed tokens at the signed
`PUT /devices/:id/push-token { pushToken }`, and sends approvals, finished sessions, budget
warnings and messages through FCM HTTP v1 to every device of the human with a token,
honouring the human's quiet hours, once a service account is configured by reference
(`FORERUNNER_FCM_SERVICE_ACCOUNT_REF`). The message carries a notification block with a
generic title and body and `data { kind, id, link, projectId? }` (kinds `approval`,
`session`, `budget`, `message`, the same names as the app's `PushCategory`); `link` is a
route the app opens.

The app half, the Android push wiring:

- **Gradle.** `gen/android/app/build.gradle.kts` checks for `google-services.json` in the app
  module. With the file it adds `com.google.firebase:firebase-messaging`, the `src/fcm`
  sources (`java.srcDir`) and manifest (merged as the `debug` and `release` build-type
  manifests, which this module does not otherwise have), applies the
  `com.google.gms.google-services` plugin (on the root classpath only) and sets
  `BuildConfig.FCM_CONFIGURED = true`. Without it none of that happens and the APK behaves as
  the polling stand-in: the FCM sources, the `firebase-messaging` dependency, the Google
  services plugin and the `POST_NOTIFICATIONS` permission are absent (the main source set
  still carries the small `PushLinks` and `PushTokenStore` and the notification icon). That is
  every build without the secret, fork PRs and the emulator smoke. `-PforerunnerFcmCompileCheck=true` adds the sources and the
  dependency without the file or the plugin, so CI compiles the FCM code on every run; that
  APK has no Firebase configuration and stays polling.
- **The file is a build secret.** It is gitignored (module and root `.gitignore`), never
  committed, and `pnpm secrets:scan` flags a Google API key shape. `scripts/android-google-services.mjs`
  decodes the Actions secret `GOOGLE_SERVICES_JSON_BASE64`, checks that it is a Firebase
  config with an Android client for `app.forerunner.mobile` (a wrong secret fails the step,
  not Gradle), and writes it mode 0600; without the secret it writes nothing and says push
  stays polling (a file a maintainer copied by hand is kept). `android.yml` and `release.yml`
  run it before the build, like `android-keystore.mjs` (`release.md`, "Signing").
- **`src/fcm`** (compiled only in the cases above): `ForerunnerMessagingService`
  (`FirebaseMessagingService`, registered in `src/fcm/AndroidManifest.xml`, not exported):
  `onNewToken` stores the token in `PushTokenStore` (app-private preferences);
  `onMessageReceived` (a message while the app is in the foreground) drops unknown kinds and
  any `link` that is not a plain app path, then posts the generic title and body on the
  `attention` channel (approval, budget; high importance) or `updates` (session, message),
  one notification per item, with a tap that opens `MainActivity` with the `link` extra.
  `FcmStartup` (a content provider after Firebase's own) creates both channels and stores
  `FirebaseMessaging.getInstance().token` at every launch. In the background the system tray
  shows the notification block on the channel the service names per kind
  (`android.notification.channel_id`, the same `attention` / `updates` split;
  `state-service.md`), falling back to the manifest's default channel (`updates`), with the
  icon `ic_notification`, and a tap launches `MainActivity` with the data as extras.
  `POST_NOTIFICATIONS` is declared there and `MainActivity` asks for it once per install on
  Android 13+, only when `FCM_CONFIGURED`.
- **Opening `link`.** `MainActivity` turns an intent with a `link` extra into
  `ACTION_VIEW fr://open?link=<path>` (`PushLinks.deepLink`; `onCreate` before the deep-link
  plugin reads the intent, `onNewIntent` for a running app). The UI's deep-link handler
  (`MobileController.offerDeepLink`) takes pairing links as before and `fr://open` through
  `parsePushLink` (a plain absolute app path only: no scheme, host, `//`, `..`, query or
  fragment); `pendingLink` is navigated to by `MobileShell` once the phone is paired.
- **`fcmToken`.** `KeystorePlugin.info` returns `PushTokenStore`'s token when
  `FCM_CONFIGURED`, `null` otherwise, and `fcmConfigured` (`BuildConfig.FCM_CONFIGURED`). The
  Rust shell reads both at setup and again on every `push_status` (on a blocking thread; a
  failed plugin call keeps the previous values): `push.rs` `configured(token, fcm_configured)`
  is `FcmPush` with a token, `FcmPending` (mode `fcm`, no token) in a Firebase build whose
  first token has not arrived, `PollingPush` otherwise.
- **Token at pairing and on refresh (TS).** `MobileController.pair` asks `push_status` and
  sends the token as `pushToken` on `POST /pairing/complete` when the mode is `fcm` with a
  token (the field is left out otherwise). The first token on a fresh install usually comes
  after that request, so `pair` ends with `syncPushToken`, and while the mode is `fcm`
  without a token it looks once more after `pushRetryMs` (10 s; cancelled by `close`).
  `syncPushToken` also runs after bootstrap and whenever the app returns to the foreground,
  on two signals: the shell's `tauri://resumed` (Tauri's `WindowEvent::Resumed`, from the
  Activity's `onResume`; `shellResumed` in `shell-bridge.ts`, `env.resumed`) and
  `visibilitychange` to visible, so the re-check does not depend on how the WebView reports
  visibility. When the token differs from the one registered for this device it sends
  `StateClient.setPushToken` (`PUT /devices/:id/push-token`, signed with the device key like
  every mutation; a token that disappeared from a build without Firebase is sent as null; a
  pending Firebase build never sends null), and a build without Firebase never sends.
  `forgetDevice` first sends `setPushToken(deviceId, null)` when a token is registered (best
  effort; the forget goes on when the service is unreachable), and dropping the identity
  clears `pendingLink`. The phone keeps only `{ deviceId, fingerprint }` (SHA-256 of
  the token) under `pushRegistration` to tell a refresh from the registered token; the
  state's `push` keeps mode and detail with `token: null`. Nothing logs the token on either
  side.

What the human still provides (ADR 0085 amendment): `google-services.json` as the
`GOOGLE_SERVICES_JSON_BASE64` secret, and on the state service the service account JSON in
the vault behind `FORERUNNER_FCM_SERVICE_ACCOUNT_REF`. Until then the shipped mode is
`polling`: the change feed raises in-app notices for approvals, finished sessions, budget
warnings and messages, suppressed inside quiet hours.

### How to change it

- **A new screen**: `src/mobile/screens/XScreen.tsx`, a `<Route>` in `MobileRoutes`, a nav
  entry in `NAV` when it belongs in the bottom bar, a `test/mobile-x.test.tsx` that mounts
  it through `renderMobile` in `test/mobile-helpers.tsx` against the in-process fake, and a
  Playwright spec when it is a flow.
- **The phone's microphone in the shell**: add a capture command to the shell (or grant the
  WebView's `RECORD_AUDIO` permission request), return a `VoiceRecorder` of kind `shell` from
  `envFromGlobals` when the shell reports it; the Chat screen and the envelope stay.
- **A share target or a native picker for uploads**: a shell command (or an intent filter
  feeding a deep link) that hands bytes to `MobileController.uploadFile`; the queue and the
  route stay.
- **A new phrase or command on the phone**: a matcher in `intent.ts` (keep the EN and DE
  forms), its card in `cardFor` and its inverse in `inversePlan` (`change-card.ts`), the fake
  PC's `executeOnPc` in `test/fake-state-service.ts`, and tests in `mobile-intent.test.ts`
  and `mobile-change-card.test.ts`. The PC's registry (`packages/commands`) must know the
  command; the phone never has the last word. Amounts on a card go through `chfShort`: two
  decimals always ("CHF 15.00"), as the daemon's `chfExact`, and a project budget of 0 reads
  "no budget" (later #43). w8i-redo-minor-b (W8h-wr7-mobilechf): it dropped ".00" ("the current
  budget to CHF 15"), and the fake state service's monthly cap card said "From CHF 150 to CHF
  250"; `mobile-remote.test.tsx` checks the card on screen, the card the phone leaves at the
  state service and the Inbox's.
- **A new shell command**: a `#[tauri::command]` in `commands.rs`, its name in
  `generate_handler!` (`lib.rs`), a wrapper in `shell-bridge.ts`, and a unit test in the
  Rust module. Errors cross the bridge as strings without key material. Anything that signs
  goes through `Shell::sign`, so the biometric ticket rule applies to it too.
- **Another prompt that may set the biometric flag**: it must issue its ticket from the same
  book the signer redeems (`Shell::issue_biometric_ticket` in the shell,
  `signer.tickets.issue()` on the web) and put it in the `BiometricAssertion`; nothing else
  gets a `biometric=1` signature.
- **Turn on FCM**: download `google-services.json` for the Android app
  `app.forerunner.mobile` from the Firebase console, store it base64-encoded as the Actions
  secret `GOOGLE_SERVICES_JSON_BASE64` (`base64 -w0 google-services.json`; for a local build
  copy the file to `gen/android/app/` or run `node scripts/android-google-services.mjs` with
  the variable set), and check that the build log says `google-services.json found: FCM push
  is built in`. On the state service set `FORERUNNER_FCM_SERVICE_ACCOUNT_REF` to the vault
  secret holding the service account JSON and check `/health` says `push.mode: "fcm"`. Then a
  phone paired with that APK shows `fcm — Firebase Cloud Messaging` in Settings.
- **A new push kind**: the state service's fan-out (`state-service.md`), `PushLinks.KINDS`,
  `channelFor` and `defaultTitle` (with `PushLinksTest`), and `PushCategory` in `push.ts`.
- **A new notification route**: it is a mobile route in `MobileRoutes`; `safeAppPath`
  (`push.ts`) and `PushLinks.safeLink` accept any plain absolute path, so only a route with
  characters outside `A-Z a-z 0-9 . _ ~ - /` needs both rules changed together.
- **Change where the key lives**: implement `Wrapper` in `keystore.rs` (or another Kotlin
  plugin) and pick it in `platform_bits`; `SecureFiles` and the tests stay.
- **Directory rules**: `dirs.rs` mirrors `packages/platform/src/paths.ts`; change both and
  their tests together.
- **The launcher icon**: generated with the desktop's from one master; see "The app icon" in
  the desktop shell section (`tauri icon` for `@forerunner/mobile` writes the `mipmap-*`
  launcher PNGs in `gen/android`).

### Tests

- `apps/ui/test/state-signing.test.ts`: the canonical string is byte for byte the service's,
  RFC 8032 vector, WebCrypto signer, the simulated biometric port is marked simulated, the
  ticket book redeems once inside its TTL, a fabricated assertion gets no `biometric=1`
  signature and a real one signs exactly once.
- `apps/ui/test/state-client.test.ts`: pairing with a verified proof, scoped token, every
  mutation signed and verified by the service's own crypto module, replay and clock-skew
  refusals, biometric flag only with a ticketed assertion (a forged one never reaches the
  service), revocation, contract validation, outbox.
- `apps/ui/test/mobile-shell-signer.test.ts`: the `ShellSigner` path with the Tauri bridge
  mocked: a literal assertion object is refused before the IPC, the ticket is forwarded to
  `device_key_sign`, the shell's refusal maps to `biometric_required`, an outcome without a
  ticket is no assertion; `shellBiometric` turns the not-enrolled outcome into a
  `BiometricRefusedError` with the shell's reason, a malformed or reasonless outcome into
  `null`, and an IPC rejection of every shape (permission string, plugin object, `Error`,
  other) into a refusal naming it.
- `apps/ui/test/mobile-inbox.test.tsx` ("a high-risk answer on a phone that cannot
  confirm is refused"): `InboxScreen` with a biometric port per candidate of run 39952987240
  (null; the real `shellBiometric` over a mocked bridge answering "Biometrics not enrolled."
  and rejecting with a permission error; the plugin's error object, a string, an `Error`, a
  synchronous throw; a prompt that never settles, ended by the bounded wait; the simulated
  dialog closed by that bound, then a second Confirm that passes; a late success
  that sends nothing; reloads under the refusal), each asserting the refusal names the
  biometric step, sits under `m-request-error` in the card that holds `m-request-high`, and
  no answer leaves the phone; plus the enrolled happy path (answer signed with the
  assertion's flag).
- `apps/ui/test/state-sse.test.ts`: frame parsing, live stream with heartbeats, per-human
  filtering, polling and offline fallback, session log polling.
- `apps/ui/test/mobile-*.test.ts(x)`: every screen (pairing, home, inbox, chat, remote with
  the Pause control, changes, session with polling and live modes, settings) and the logic
  modules (intent, including project names that contain "and"; change card, including the
  unknown ceiling and the service rate; change log, outbox, push, store);
  `mobile-upload.test.tsx` (nav link, cap shown, a renamed file signed as multipart to the
  chosen project with its bytes stored, a camera photo as kind photo, a file over the cap
  refused before a byte leaves, offline queued and sent once on reconnect even after a lost
  answer (with the harness's background poll off, so only the test's own flushes send), a queued file over the storage budget shown as held in memory only and still sent
  on reconnect); `mobile-reviews.test.tsx` (nav link, reviews of the project with PR link and
  findings, the waiting approval shown, a signed comment, approve with a comment answering the
  task's request at its version, a high-risk reject that asks the prompt first: cancel sends
  nothing, confirm signs `biometric=1`; a high-risk approval filed after the screen loaded
  still asks the prompt (the inbox is read afresh); a `biometric_required` answer for a request
  the phone could not see prompts and resends once, the refused post messaging nobody; the
  fake refuses a high-risk verdict without the flag);
  `mobile-voice.test.tsx` (hold to record and release to relay 16 kHz PCM signed as a
  `kind: "voice"` command, the PC's transcript and reply shown and the reply spoken, a press
  released at the 5 s limit, the typed line relayed where there is no recorder, a refused
  microphone switching to the typed line, a PC without voice reported, float to 16 kHz PCM);
  `mobile-store.test.ts` asserts the token and the key never reach state, storage or logs,
  that an auth loss keeps the queue until the next pairing, and that the monthly cap and
  the CHF rate come from `/me` and the project cards.
- `apps/ui/test/mobile-unlock.test.tsx` (spec S.12, ADR 0068): the phone's unlock card with
  the key from a secure store standing in for the Keystore: unlock once only after the
  biometric prompt (device-signed, biometric flag), the answer unwraps to the key and the key
  is in neither the DOM nor a call; a cancelled prompt sends nothing; the 24 h window set and
  persisted; clear sends null; deny; the auto-answer inside the phone's window (the prompt
  opens on its own), on the inbox and on the home screen; read-only in a browser and on a phone without the runner's key.
- `apps/ui/e2e/mobile-{pairing,inbox,remote}.spec.ts`: Playwright on a Pixel 7 viewport with
  the fake state service as a web server (real signature checks, simulated PC): pairing,
  approve, high risk needs the prompt, scenario 9 end to end with undo.
- `apps/mobile/src-tauri`: `cargo test` (dirs rules, config parsing and the pairing link,
  keystore round trip with a visible wrapper and the RFC vector, injection script without
  secrets, biometric outcomes, the ticket book, `Shell::sign` refusing a `biometric=1`
  string without the prompt's ticket and consuming it on use, the status and prompt
  mappings, `wait_bounded` ending a call that hangs or panics, the capability naming
  `biometric:allow-status` / `biometric:allow-authenticate` for the `main` window with the
  plugin and the command registered in `lib.rs`, push stand-in, the push status following the
  token the platform reports now); no workflow runs the mobile crate's `cargo test` (the
  Android job compiles the crate for the Android targets only);
- `apps/ui/test/mobile-push-token.test.ts` (ADR 0085): the shell's FCM token sent as
  `pushToken` at pairing, the field left out on the polling stand-in (and no PUT ever), a
  refreshed token sent with `PUT /devices/:id/push-token` signed by the device and not
  re-sent when unchanged, a token rotated while closed sent at the next launch, a vanished
  token sent as null, the foreground re-check on `visibilitychange` and on the shell's resume
  event, nothing while unpaired, a failed PUT retried; the first-launch token synced at the end
  of `pair` and by the one delayed retry (none on the stand-in, none after `close`), a pending
  Firebase build never clearing a token; `forgetDevice` clearing the token first (best effort)
  and `pendingLink`;
  the token in no console line, service log line, stored value, state or device view (only
  its fingerprint stored); `parsePushLink` refusals and the route opened on launch from a
  notification. `scripts/android-google-services.test.ts`: the secret written mode 0600 and
  checked (JSON, project id, the app's package) without printing it, nothing without it, the
  Gradle gating, no Firebase in the main source set or manifest, `fcmToken` in `info`, the
  gitignore entries and both workflows' steps. `scripts/android-insets.test.ts`: the activity
  pads `android.R.id.content` from system bars, cutout and keyboard through `SafeArea.padding`
  and consumes the insets; `SafeArea.kt` imports nothing from Android.
  `gen/android/app/src/test/.../PushLinksTest.kt` and `SafeAreaTest.kt` (status and navigation
  bar, a cutout taller than the bar, a landscape side cutout, the keyboard replacing the
  navigation bar, no insets) run in CI only (`android.yml`, `./gradlew :app:testX86_64DebugUnitTest
  -PforerunnerFcmCompileCheck=true`, which also compiles `src/fcm`);
  `cargo clippy -D warnings`, `cargo fmt --check`.
- `apps/mobile/e2e/run.mjs`: the emulator smoke (CI's Android job; skips visibly here, and
  every skip, the release-APK one included, fails under `FR_ANDROID_REQUIRE=1`). It attaches
  to the WebView over raw CDP on the page target (`e2e/cdp.mjs`, ADR 0054), not Playwright:
  the Android WebView refuses the browser-level commands `connectOverCDP` starts with.
  Steps: pairing by code, approve a request, high risk refused without the prompt, the R.5
  Reviews screen (the parser review's two findings, a signed comment and approve), the R.5
  Upload screen (the cap shown, Upload disabled without a file; picking a file needs
  `DOM.setFileInputFiles`, which the raw driver does not send, so the pick is covered by the
  jsdom tests only), scenario 9 with the change log's Undo, and the R.5 voice turn (the shell
  has no recorder, so Chat's "Say it" relays the typed line as a signed `kind: "voice"`
  command and the simulated PC's reply is shown). The R.5 steps have not run on an emulator
  yet (no Android SDK on the build box).
- `apps/mobile/e2e/cdp.test.ts` (unit project): the driver against a fake DevTools endpoint
  (`node:http` serving `/json/list` and `/json`, a `ws` server answering the page socket, a
  jsdom document with `data-box` layout boxes and `elementFromPoint` over them, real
  `requestAnimationFrame`, and a CSP stand-in whose `eval` and `Function` refuse): page-target
  selection (workers never, the preferred page over the first), socket URL on the forwarded
  port, id-correlated responses with events ignored, protocol errors, request timeout, close
  rejecting the pending requests, connect failure; `getByRole` (heading, button, link; name as
  substring, case-insensitive, `exact`, hidden excluded), chained scopes, innermost text
  match (the scope root included), `filter({ has })`, `first` / `nth`, `count`,
  `getAttribute`, `innerText`; `waitFor` timing out on an attached but hidden element,
  resolving only after it is unhidden, and timing out with the locator named; `click` as
  `mouseMoved` / `mousePressed` / `mouseReleased` at the box centre after `scrollIntoView`,
  a click with `modifiers` carrying the keys' bits on all three (Control 2, Shift 8; an
  unknown key refused before anything is sent) and, when it keeps missing, failing after the
  mouse path instead of a tap or `element.click()` that would drop the key,
  landing on the second position when the box moves once after the scroll, strict-mode
  refusal, an intercepting overlay reported; the click guard (ADR 0087, android.yml run
  40000764444): a nav that moves down between the measurement and the press (the base's
  driver clicked Home there) gets the click on its retry and Home sees no event, a page that
  never settles ends in `cdp.click_missed` naming what was at the point with no click
  received, a click with no event in the page is `cdp.click_lost`, release events that
  arrive after the CDP answer still meet the guard after a missed press (one click on Inbox,
  none on Home), a click that replaced the document counts as landed; the settled click and
  the fallback ladder (ADR 0087 amendment, android.yml run 40013402240): a page that keeps
  growing and re-rendering after the click starts gets one press, after the last box change
  and the last DOM mutation; a stable box whose mouse events the fake delivers 30 px lower
  (and reports there through `clientX`/`clientY`) gets three guarded misses, then one click
  shifted back through the mouse path and a `click fallback:` line; the same misses with no
  offset to learn go to the `Input.dispatchTouchEvent` tap (lands, one line); a tap that
  misses too goes to `element.click()` in the page (two lines); a page whose
  `element.click()` raises nothing and a WebView that refuses the touch domain end in
  `cdp.click_missed` naming everything tried; `describePage` (URL,
  title, capped screen text) and `run.mjs`'s step order (Home's list before the nav click,
  each screen's heading after it, the page read before the cleanups); `evaluate` with the function source spliced into
  the expression (no `eval` call sent, the CSP stand-in in force), `cdp.bad_function` for a
  non-function; `fill` through `Input.insertText` after focus and select-all, the
  native-setter fallback with `input` and `change`, `not_editable`; `connectPage` waiting for
  the target and giving up with `cdp.no_page_target`; `describeFailure` (the runner's `FAIL:`
  line) keeping a `CdpError`'s code and details; `forwardPageConsole`
  (`webview-console.mjs`; the fake's `Runtime.enable` hooks the jsdom page's console the way
  Chrome reports it, except that Chrome also replays the messages it kept from before the
  enable and the fake does not): `webview: [level]` lines with the call site on the head line
  for warnings and errors, every line of a stack prefixed, RemoteObject shapes, uncaught
  exceptions and unhandled rejections with
  location and stack, `stop()`, a refused `Runtime.enable` as one line that never fails the
  smoke, and `run.mjs` turning it on between the attach and the smoke.
- `scripts/android-keystore.test.ts` and `scripts/android-apk-verify.test.ts` (`release.md`
  "Tests"): the Gradle signing config reads what the keystore script writes, the workflows
  verify the release APK with `apksigner` before uploading it.

```
pnpm --filter @forerunner/ui test -- test/mobile- test/state-
pnpm --filter @forerunner/ui exec playwright test e2e/mobile-
cd apps/mobile/src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
pnpm exec vitest run --project unit apps/mobile/e2e
node apps/mobile/e2e/run.mjs
```

### Known issues

- The phone's screens run against the fake service's simulated PC in these tests; the PC's
  side of `kind: "plan"`, `"chat"` and `"voice"` is the daemon's `RemoteCommandWatcher`
  (`runtime.md`), tested on its own (`packages/runtime/test/remote-watcher.test.ts`,
  `voice-relay.test.ts`). The emulator run of the new screens (R.5) has not happened: no
  Android SDK or emulator on the build box (BLOCKERS.md, emulator row).
- The service's `/me` does not send the human's `monthlyCap` yet (`humans.monthly_cap_usd_micro`
  exists in the schema); the phone's card says "the current cap" and treats a monthly change
  as high risk until the route carries it (`MeView.monthlyCap` is already accepted).
- Settings → Devices on the desktop starts the pairing through the daemon
  (`POST /devices/pairing`, which needs `FORERUNNER_STATE_API_URL` and the service's admin
  token in the daemon's vault) and its QR encodes the same link `buildPairingLink` builds; the
  phone specs still start pairings from the fake's `/__test/pair`.
- The change log lives on the phone (per install); the service has no device-facing change
  log route, so the desktop's log and the phone's are joined only through the remote command
  rows and `undoOf`.
- Push is the polling stand-in until `GOOGLE_SERVICES_JSON_BASE64` is set and the state
  service has its service account (`docs/status/BLOCKERS.md`, Firebase row); until then notices
  appear only while the app is open. The FCM Kotlin (`src/fcm`, `MainActivity`'s intent
  rewrite, `KeystorePlugin.info`'s token) is compiled in CI but has run on no device yet; the
  first FCM build needs a manual check on a phone (token at pairing, a notification for each
  kind on its channel, the tap opening its route, a token rotated while the app was in the
  background sent on resume). That `tauri://resumed` reaches the page on every resume, and
  that `visibilitychange` does, are both unverified on a device; either one is enough.
- The emulator's WebView is too old for the app's stylesheet (ADR 0087): the API 30
  `aosp_atd` image ships a Chromium 83-class WebView with no Play Store to update it, and
  Tailwind v4 puts every rule in cascade layers (`@layer`, Chrome 99+), which Chromium 83
  drops. There the app renders unstyled: the bottom nav (`m-nav`) is `position: static`, in
  the flow under the screen's content, and moves when a list arrives; `#root` keeps
  `height: 100%` (a plain rule in `apps/ui/src/styles.css`, outside the layers), so it is
  viewport-tall while the unstyled content is shorter. `android.yml` run 40000764444
  (4ff4fb1) lost the "Inbox" click to that move (the click landed on Home, 0 `m-request`
  matches, nothing logged); with the click guard and the runner's wait for Home's list, run
  40013402240 (bc10bc8) printed `webview engine: ... Chrome/83.0.4103.120 Mobile` and then
  failed the same click as `cdp.click_missed`: for the whole 30 s every retry measured the
  same stable box, the in-page hit test found the nav item at (67, 453), and the dispatched
  events landed on bare `#root`, which exists only below the content. That is not the layout
  race of ADR 0087 but a disagreement between the WebView's input path and the page's own
  coordinates (the cause ADR 0086 suspected for scenario 3's Confirm, also below the first
  screen). The driver now waits for the layout to settle, measures and hit-tests in the same
  call as it arms the guard, and after three guarded misses at one unchanged box runs the
  fallback ladder of ADR 0087's amendment (a mouse click shifted by the offset the page
  reported, a tap, then `element.click()` in the page), each step a `click fallback:` line
  in the log; the next run's lines say which path the nav clicks took (dispatch pending).
  Still open: the layout itself on a pre-99 WebView (real phones update theirs through the
  Play Store). Either an emulator image with a current WebView in `android.yml`
  (`google_apis`, API 34) or a build step that flattens the layers for old WebViews.
- The raw CDP driver (`e2e/cdp.mjs`) met the real WebView in `android.yml` run 39952987240
  (82a6295): the attach, pairing by code (fills) and the approval (a click near the top of
  the inbox) passed; scenario 3 then saw no refusal on the high-risk card. ADR 0086 fixes
  the paths in the app that could leave the card without a refusal and makes the runner
  print the page's console; the cause of that run is not confirmed on a device (no emulator
  on the build box), so the next run's `webview:` lines decide between a biometric step that
  never settled (fixed) and a click that did not reach the scrolled-to Confirm button (the
  driver's assumption that `Input.dispatchMouseEvent` coordinates are the layout viewport's
  CSS pixels, untested below the fold: no "asking the biometric prompt" line would show it).
  Since ADR 0087 a click that lands on something else is stopped and retried, and one that
  keeps missing fails as `cdp.click_missed` naming what was at the point, so that second
  cause can no longer pass silently; since its amendment (2026-10-25) the driver no longer
  assumes that the input path's coordinates and the page's agree: the guard records where
  the page saw the misplaced event (`clientX`/`clientY`), then the shifted click, the tap
  and `element.click()` follow, and the `click fallback:` lines say which one landed (a
  "shifted by" line confirms a constant offset in the WebView's input path; an
  "element.click()" line means neither input path reaches that point on this image). The
  driver still assumes the page runs `requestAnimationFrame` and `MutationObserver` (the
  settle wait; a WebView that stalls frames ends in `cdp.click_unsettled`, named in the
  `FAIL:` line), and `Input.dispatchTouchEvent` is tried, never required (a refusal moves to
  the next step).
  The shell's `prompt()` / `platform_prompt()` compile only for Android and iOS; their first
  compile is that run.
- When the shell's `PROMPT_LIMIT` (45 s) runs out while the platform prompt is on screen, the
  phone has refused, but tauri-plugin-biometric 2.4.0's `BiometricActivity` stays up until
  the human dismisses it: the plugin has no cancel command (`status` and `authenticate`
  only), and the platform thread behind `wait_bounded` stays blocked in `run_mobile_plugin`
  until then. A touch after the bound confirms nothing (no ticket is issued for a late
  outcome); the human taps Confirm on the card again. Closing it needs a cancel in the plugin. The driver covers the
  calls `smoke()` makes and nothing more: no keyboard shortcuts, no frames, no screenshots
  (the tap exists only as a click's fallback, not as a step the smoke can ask for).
- The CI Android job builds twice: the release APK (signed from `keystore.properties`,
  verified by `scripts/android-apk-verify.mjs`, uploaded as the artefact) and then, inside
  `test:emulator`, a debug APK for the smoke (x86_64, a few minutes on top), because a release
  WebView has debugging off. Both are needed: the release build is the signature check,
  the debug one the smoke. Neither Gradle build has run on the build box (no Android SDK, no
  emulator, no KVM); the Kotlin plugin and the signing config compile against the
  `tauri-android` project the Tauri CLI generates, in the Android workflow.
- `test/fake-state-service.ts` imports the service's `auth/crypto.ts` by relative path; a
  workspace dependency on the service package would be cleaner once `apps/ui/package.json`
  may change.
- Push-to-talk in the Android shell relays the typed line: the shell has no microphone
  command and the WebView's permission request is not wired (ADR 0080); a browser on the
  phone (`/m`) records. The PC's reply is spoken by the phone's speech synthesis, not the
  PC's TTS audio (only text comes back in the command's result).
- Uploads use the web file input; the shell has no share target ("share to Forerunner")
  or native picker. A queued upload is persisted in browser storage up to 2 MiB in total; a
  larger queued file is held in memory and lost if the app closes before it is sent.
  Upload progress is by phase, not by byte.

## The agent's suggested task changes (d1109-selftasks-run, [ADR 0119](../decisions/0119-the-agent-keeps-its-task-list-right.md))

At Advisor and Assisted the session's task check asks first on ONE Inbox card per project
(`change_card.key` `task_proposal`): "Quote page: the agent suggests 2 changes to the tasks", its
body quoting what showed it, each change under Details, "Make these changes" (Changes the tasks as
listed; one Undo takes them back.) and "Keep the tasks" (Nothing changes.). The Inbox shows it
with the generic card component; no screen changed. The fake daemon (`apps/ui/test/fake-daemon.ts`)
answers it as the daemon's `syncTaskProposals` does: "Make these changes" makes the card's changes
as one `ui` Changes row with one Undo (a split of a task no longer Draft or Ready is left out and
named) and "Keep the tasks" changes nothing; nothing starts a session. Tests:
`apps/ui/test/selftasks.test.tsx` (the Inbox on the fake) and the real-daemon describe
"d1109-selftasks-run, run C". The Changes page shows the session's own rows (source `session`) as
"In the app" until chat's task changes (C6) give them their words.


## Undo where a change is shown (d1109-selftasks-chat, ADR 0119)

The session page's change lines carry their Undo (`ChangeUndo` in SessionPage.tsx, POST
/changes/:id/undo; a blocked one says "Cannot be undone now: …"; an undone one keeps the undo's
own sentence after a reload, `EventView.undoneSentence`, and reads "Undone." only when the daemon
has none, l4-chat-carried L4-selftasks-129); Changes shows "In a session"
for source `session` and the agent's name for `byAgent` rows; an Inbox card with `openDetails`
(the agent's suggested task changes) lists its details open. Tests: `test/session.test.tsx`,
`test/changes.test.tsx`, `test/selftasks.test.tsx`, `test/real-daemon-tasks.test.ts` (describe
"d1109-selftasks-chat, run C").

The task drawer shows `TaskView.agentChange` under the status line (`drawer-agent-change`):
what the agent did to the task when its last change was the agent's ("Added by the agent: …",
'Split from "Style the page" by the agent.'), in the daemon's words; the person's own changes
show no such line. The fake daemon sets it from the row's reason with the daemon's own
`agentChangeLine` (fake-tasks.ts). Tests: `test/tasks.test.tsx` and `test/real-daemon-tasks.test.ts`
(describe "d1109-selftasks-chat, run C", SC-8).

l4-money-pause, run L4 (2026-11-22, L4-money-112): the Reviews tab words a session check (a review with no task) "accepted", "noted" or "needs you" (the warn tone unless accepted) and its findings "noted", never a task review's "sent back" and "to fix" (`reviewLabel`, `reviewTone` in `pages/project/ReviewsTab.tsx`, local to the tab). l4c-workstate, run L4 (the review of l4-money-pause): a session check's finding has no "To fix" line under its "noted" badge either; its action ("Record the overrun against the estimate so the next plan is calibrated ...") is the agent's, no step for the person, and the daemon still sends it (the real-daemon L4-money-112 case pins it, and `reviews.test.tsx` feeds the fake the same).

l4-github-link, run L4 (ADR 0117 amended 2026-11-23): the Docs tab (`DocsTab.tsx`, given the project card by `ProjectPage`) shows the Overview's `repositoryElsewhere` line of kind `elsewhere` above its count (`docs-repository-line`), so after a take-over whose docs pull request could not be opened "8 of 8 present" is never read as the take-over having landed (L4-github-102; test `test/project-tabs.test.tsx` "L4-github-102"). Settings lists no Status pull request row for a project worked on together (the daemon's `settings-view.ts`; the fake daemon mirrors it and refuses `settings.set status_pull_request` to on there with `togetherStatusPullRequestSentence`, L4-github-103; test `test/settings-all.test.tsx` "l4-github-link, run L4"). The fake daemon mirrors
two more of the daemon's onerepo answers (L4-creds-23): a project made with Work together gets the
together Overview line, and its Docs rows, when no fixture sets them, are the standard set, each
not here with `togetherDocNote` and `notWrittenHere`; the Data tab's GitHub import of a repository
another project here uses answers 409 `conflict` with `inUseSentence` and `details {cause:
"repository_in_use", projectId, projectName}` (`linkInUse`, the same check `POST /projects` uses).
Tests: `test/onerepo-link.test.tsx` "L4-creds-23" (both through the screens) and
`test/contracts.test.ts` "L4-creds-23" (the answers parsed with the daemon's `DocView` and
`ErrorBody`; `real-daemon-repository.test.ts` C2-left-13 and OR-04 assert the daemon's own).

## Joined projects and Costs' tries (l4-github-merge, run L4)

The header (`Shell.tsx`) names the project on screen also when it is not in the active list (a
project joined into another or removed): it reads its card once (`client.project`). The
Overview's Your files of a joined project reads 'Its files are in "<kept>".' with a link
(`joined-files`). Costs' Accepted column reads `accepted / tries` (`CostBucket.tries`, `runs`
from an older daemon), titled "Accepted by the critic / tries; a run paused and continued is one
try". The fake daemon gives a joined project no folder, as the daemon does.

fixup-l4-github-merge (2026-11-23, L4-money-301): the fake daemon's Costs fixture (`COSTS` in
`test/fixtures.ts`) carries `tries` as the daemon gives it: every bucket the critic judges has
it, one with `accepted: null` has none. "Write the members guide" paused once and a later run
continued it (runs 2, tries 1, accepted 1), so the coder's and Sonnet's runs are one more than
their tries and the Accepted column ("7 / 9 (78%)", "5 / 6 (83%)") is read against the tries.
`project.test.tsx` ("l4-github-merge, run L4") reads those rows from the fake; the real daemon's
rule is pinned in `real-daemon-tasks.test.ts` beside "Costs: tasks by title ..." (a paused run and
the run a Continue started read runs 2, accepted 1, tries 1 for the task, the coder and the model).

fixup-l4-github-merge (2026-11-23, L4-github-124 (a)): the fake daemon's
`pullRequestPressFinds` takes `closedDependency` (`{ taskId, number }`): the press then settles
that task's merge record as the daemon's `closedAtPress` does ("#N was closed without merging.",
`last_outcome` closed) and emits `project.changed`, so its Tasks row reads "Accepted · pull
request closed" right after the refused press (`project-overview.test.tsx`, "l4-github-merge, run
L4 (fixup)").

## l4-selftasks-chat (run L4, 2026-11-23)

- New task and the drawer's Edit show `specialists[].writesNoFile` from `GET /settings/models`
  under Who does it (`task-who-writes-no-file`, `edit-who-writes-no-file`), beside the runs-on or
  limitation line; nothing is refused.
- The store reads every shown conversation with a waiting card again on `inbox.changed`, so a
  card answered in the Inbox (or one that lapsed) drops its Yes and No in an open chat.

## l4-selftasks-carried (run L4, 2026-11-23)

- **An open chat is read again only for its own card (L4f-left-6).** store/context.tsx reloads
  the conversations that show a waiting card on inbox.changed only in polling mode, and only
  when the count moved; on the live stream it waits for the conversation.changed the daemon
  sends for the conversation whose card closed. Before, every inbox.changed (and every periodic
  count) read GET /conversation again while a chat card waited, which is now as long as it is
  unanswered. Tests: apps/ui/test/selftasks-carried.test.tsx. The poll's inbox.changed also
  carries `openCards` (api/sse.ts: the open requests' ids in order, polling only), so a card
  that closed while another arrived in the same poll counts as moved although the count is the
  same (fixup-l4-selftasks-carried; before, the chat kept its Yes and No until the count next
  moved).
- **A closed chat card leaves no stale header (L4f-left-1).** The header and the Inbox badge
  follow at once after Yes or No in chat and after the Inbox's answer in another window.
- **Changes names both who asked (L4f-left-4).** ChangesPage's `whoOf` reads `byYouAndAgent` as
  "<your name> and <the agent's name>".
- **Edit's reviewer line (L4-other-1 D-5).** TaskDrawer's Edit calls `useWhoChoices(true,
  projectId, { title, outcome, criteria })`, as New task does, so its line names the file the
  words ask for.
- The fake daemon (apps/ui/test/fake-daemon.ts) follows: `state.gets` lists the paths read;
  `heardChat(reply, projectId, closed)` emits for a closed card; `/requests/:id/answer` closes a
  chat read-back and emits; change rows carry `byYouAndAgent`; `GET /settings/models` names the
  file.

## l4-starts-carried (run L4i, 2026-11-24)

- The project header offers no Start session while `ProjectCard.startWait` is set (the project's
  own session waits to go on, or a Start is kept for the reset), as it offers none while
  `startsAfter` is set (L4g-left-4). The run indicator's bar, or the project's line for a kept
  Start, carries the wait's Cancel.
- Fake daemon (`apps/ui/test/fake-daemon.ts`), in step with the daemon: `fakeHeld` and
  `heldBlocker` (the Start check's limit and own-pause words, L4g-left-1), `startWait` on the
  card and the 409 for a start while the project's own wait stands (L4g-left-4), the 400 for a
  start under a refused credential (L4d-left-2), and chat's "run it now" kept for the reset
  (`pendingConfirmation.keptAt`, L4a-left-5).

### fixup-l4-starts-carried (run L4i, 2026-11-24)

- The Start dialog (`StartSessionDialog.tsx`) words a waiting dependency that waits on the person
  by the daemon's `waitsOn[].held` (`state` after its name, `advice` as the line's last sentence),
  and shows "Give your agent work first" only when `blocked.holds` is absent (before, a task paused
  at the project's budget, with Open Settings, still got it). The fake daemon sends both through
  `heldDependency` and `heldBlocker`, and its `fakeHeld` words a pause no card asks about that the
  person did not make as "which is paused".
- Fake daemon: chat's start kept for the reset records a `session.start` change with
  `after.kept_start` and `kept_id`, and its Undo; the Undo is refused with the daemon's reason once
  the project's kept start is another one or none ("the start kept for the reset has already run
  or was cancelled; there is nothing to undo").

## l4-chat-final (run L4, 2026-11-24)

- **An Update's tone** (InboxPage's Updates list): a warning Update shows an amber dot
  (`data-testid="message-tone"`, role img, accessible name "Worth a look"), as the session log
  does, never the stored type "warning" as a word (design section 5 rule 6). Test:
  apps/ui/test/chat-final.test.tsx. The phone's InboxScreen still shows `message.type` (phone
  round).
- Real-daemon cases: apps/ui/test/real-daemon-tasks.test.ts describe "l4-chat-final, run L4" (the
  person's own note on a pause and on a failed task's card; a note the stand-in's model made up,
  `FORERUNNER_BENCH_CHAT_NOTE`). No route or shape changed, so the fake daemon is unchanged.

## l4-github-carried (run L4, 2026-11-24): Close, Try again, the rebuilt group

- **Close** on a cancelled task's open pull request (L4-github-130): `SummaryTab.tsx`'s cancelled
  rows call `client.closePullRequest(projectId, number)` and read the project again; the button's
  title is `CLOSE_PULL_REQUEST_EXPLAIN` ("Closes this pull request on GitHub; you can reopen it
  there."). Tests: `test/project-overview.test.tsx` "l4-github-carried, run L4" (closed,
  GitHub not answering, the plural explanation).
- **Try again** on the take-over's no-pull-request line (L4e-left-1, OQ-L4e-1's default):
  `pages/project/TakeOverTryAgain.tsx` (props `projectId`, `line`, `testId`, `onOpened`) renders
  the button (`<testId>-button`, "Trying again…"), its consequence line (`<testId>-line`, the
  view's `tryAgainLine`) and a refusal (`<testId>-refused`, role alert); it calls
  `client.retryTakeOver(projectId)` (`POST /projects/:id/take-over/retry`). The Overview's
  repository line (`repository-try-again`) and Docs (`docs-try-again`) both use it.
- **Docs shows only the take-over's outcome line** (L4e-left-4): `DocsTab.tsx` shows
  `repositoryElsewhere` only when `outcome === "took_over_no_pull_request"`
  (`docs-repository-line`); OR-07's offer stays on the Overview with its Take it over button.
- **Rebuilt since the critic's review** (L4-github-124 (c)): a task row with `rebuilt: true`
  (its branch was rebuilt without a closed pull request it built on) is listed in its own group
  after "Reviewed by the critic", never under it.
- **The plan banner once** (L4c-left-4): `ProjectPage.tsx` shows the plan banner only while the
  intake is pending, or with no tasks while a plan is drafted, failed, waiting or rejected.
- **The header** (L4e-left-10): when `GET /projects/:id` fails for the project on screen, the
  switcher reads "Switch project", never an empty button (`shell/Shell.tsx`).
- The fake daemon (`test/fake-daemon.ts`) answers both new routes (`pullRequestCloses`,
  `pullRequestCloseFails`, `takeOverRetryFails`) and its import refuses a link on another host
  with cause `other_host`, as the daemon does (`test/contracts.test.ts` "l4-github-carried, run
  L4").

## w8-two-homes (wave 8, 2026-11-24): state read from `/me` before it answers

- **The model watch's answer waits for `/me`** (L4i-left-3). `UpdatesPage.tsx` sent
  `me?.id ?? "human"` as the answer's `by`, so a press before `GET /me` answered recorded the
  decision for nobody (one `e2e/updates.spec.ts` failure). Adopt selected, Run evaluations,
  Ignore and Remind me later stay off (`answerOff`) until `/me` has answered, and `answer()`
  sends nothing without the person's id. The daemon never fills in a person for a missing actor.
- **The person's zone redraws every screen** (L4i-left-62). `setPersonZone` no longer runs
  inside the store's reducer: the store's `dispatch` sets it from `personZoneOf(state)`
  (`me.timezone`) before the listeners run, and `AppRoutes` reads `personZoneOf`, so every route
  draws its times again when the zone arrives or changes (pages keep their state; nothing is
  mounted again). The phone's store keeps `personZone` in its state and `MobileRoutes` reads it
  the same way. The setup assistant's profile step (`SetupPage.tsx`, Continue) reads `/me` again
  after `POST /setup/profile` (`refreshIdentity`), so a new zone or name reaches the app without
  a restart.
- Tests: `test/me-races.test.tsx` (describe "w8-two-homes, wave 8: state read from /me before it
  answers": a harness whose `fetch` holds `GET /me` back until the test lets it go; the answer
  sends nothing until `/me` answers, then `human_alice`; a session page on screen goes from
  21:00 to 15:00 when the person's zone moves from Zurich to New York; the setup assistant's
  zone reaches the store). No route or shape changed, so the fake daemon is unchanged.
- **The two-home harness** (W8-homes-1, -2, -4): `test/two-installs.ts` composes two whole
  runtimes, Ada's and Bob's, each on its own home with its own SQLite store, vault, identity,
  agent name, device row (`remote: { enabled: true }` beside `startServices: false`) and GitHub
  login, against one GitHub with the users ada and bob and the organisation team (team/shared
  with one commit, team/empty): `composeTwo({ host: "memory" })` (one `MemoryGitHost`, a
  per-login view for each home, bare repositories as clone URLs) or `{ host: "http" }` (the
  testenv stand-in GitHub, one classic token each). Each home is driven only through the UI's
  client (`home.client`); `home.restart()` composes it again on the same home and vault, with a
  new GitHub client (w8-issue-host: its in-memory ETag and permission copies end with the daemon);
  `home.githubOff()` / `githubOn()` make that home's GitHub calls fail as a refused connection
  does; `home.holdModelCalls(when)` holds its model calls; `two.writesBy(login)` lists that
  login's writes on the host with a normalised `action` (`pull_request.create`, `comment`,
  `push`, ...); `two.close()` settles, closes, stops and removes everything. Tests:
  `test/two-installs.test.ts` (describe "w8-two-homes, wave 8: harness"; later wave 8 areas
  append their own describe blocks and helpers, never change these).
  fixup-w8-status-write appended `home.quit()` (the desktop shell's Quit: `POST /shutdown` as the
  shell sends it, the route stops every run, then the runtime closes as `fr daemon` closes it; the
  home stays stopped) and `home.start()` (compose it again), so a test can change GitHub between
  Quit and the next start; the homes compose with `statusDaemon: true` (a daemon, not a one-shot
  beside one).
- **The Docs tab's line** (W8a-left-4 (c), fixup-w8-status-write): `DocsTab` shows
  `TOGETHER_DOCS_KEPT_BY` (`sources/repository-words.ts`, "The other Forerunner keeps these docs on
  GitHub; this project keeps only its status.") when the card's `repositoryElsewhere.kind` is
  `together`, and "Kept by the agent; ..." otherwise (test id `docs-kept-by`;
  `test/onerepo-link.test.tsx`).

## w8-issue-host (wave 8, 2026-11-24): the two-home harness and the status issue's host calls

- **A restart drops the GitHub client's in-memory copies** (`test/two-installs.ts`): an http home's
  `GitHubHost` was built once, outside compose, so `home.restart()` kept it, and with this area's
  ETag copy a read after the restart was answered from the copy (a 304) while `fr daemon` starts
  with an empty one (compose builds its own client from the vault token). The harness now builds
  the client at each compose (a memory home keeps its per-login view, which holds no copy). Before
  the change the two-home restart case read `[200, 200, 304, 304]`; after it `[200, 200, 304,
  200]`.
- **`writesBy`**: a GraphQL query is a read, not a write; the pin (`StatusPinIssue`) is
  `issue.pin`; the memory host's `updateIssueComment` and `pinIssue` are `comment.update` and
  `issue.pin`.
- Tests: `test/two-installs.test.ts`, describe "w8-issue-host, wave 8: issue host" (memory and
  http): Ada's comment on the status issue is listed to Bob's Forerunner with author ada and
  MEMBER, and the reverse with bob; each reads the other's role as write; a repeated read is not
  modified (a 304 on the stand-in); Bob's first read after his restart is a full read; neither
  home holds the ETag on disk. No screen changes: this area builds the host calls only.

w8-status-write, wave 8 (ADR 0122): Settings' **Status issue on GitHub** row replaces the Status
pull request row (`SettingsPage.tsx` `SETTING_KEYS`, `SettingsFields.tsx`: label, "on" unless
false, the on/off select); the Docs tab's Status row shows the daemon's note ("In the app; also
on GitHub: issue #12", or the sentence that says why the status stays in the app), a together
project's too (never "the other Forerunner writes this doc"). The fake daemon mirrors both
(`statusIssue` seed, `statusIssueRowWords`, `STATUS_ISSUE_EFFECT`, `STATUS_NOT_YET_SENTENCE` from
`@forerunner/runtime/loop/status-board-words`, a module with no imports, so the jsdom bundle stays
free of the store). `test/two-installs.test.ts` has the area's describe ('w8-status-write, wave
8': one issue, two comments, GitHub off and a restart, another project's marker, the switch and
the guide); the harness is unchanged.

## w8-l4-leftovers (wave 8, 2026-11-25)

- The Tasks tab's money cell shows nothing for a task that spent nothing (L4i-left-64, design
  section 5 rule 5): before, every such row read "CHF 0.00". Its cap line then reads on its own
  ("CHF 0.01 budget"; "of CHF 0.01 budget" only after an amount, `taskCapWords`), and the task
  drawer leaves out "spent CHF 0.00" (it names "budget CHF 0.01" for a task with its own budget).
  Test: `test/w8-l4-leftovers.test.tsx`.
- The Sessions row's `tasks` may carry `reviewWaits` (the daemon's count of done tasks whose
  review waits, L4i-left-31); the screen shows `countsWords` as it comes. The fake daemon's rows
  have none, which the optional field allows.
- The Start dialog's credential line and the plan card's foot line are the daemon's words; the
  UI shows them as they come (L4i-left-32, `runtime.md`). The real-daemon cases are under
  "w8-l4-leftovers, wave 8" in `test/real-daemon-core.test.ts`; no route or field changed, so the
  fake daemon is unchanged.

**w8-status-read (2026-11-29), two-home harness:** `composeTwo` takes an optional `logins` map
(memory host only): `{ bob: "ada" }` runs Bob's home as the GitHub login ada, one person on two
computers (W8b-left-5). Default: each person's own login, as before. The 'w8-status-read, wave 8'
describe block in `two-installs.test.ts` drives both homes through the UI's client.

**w8-status-read fix-up (2026-11-29), the fake daemon:** `elsewhereFromRead(read, nowMs)`
builds the New project offer from a repository read with the daemon's own rule
(`sources/repository-activity.ts`), so a test seeds `state.repositoryElsewhere` from a read
(marked pull requests, status issue writers) instead of a hand-made offer;
`statusIssueOfPlace(place)` gives a status place's Settings sentence and Docs note in the
daemon's words (`statusPlaceSentence`, `docsStatusNote`), for `state.statusIssue`. Cases:
`onerepo-link.test.tsx` and `settings-all.test.tsx` ('w8-status-read, wave 8'), and the
real-daemon describes 'the take-over's activity reads the status issue (W8-read-9)' and 'a
take-over's status before its marker is merged (W8b-left-8)'. `two-installs.test.ts` gains the
chat case 'W8-read-8: Bob asks his chat what ada's Forerunner did'.

## w8-l4-leftovers-chat (wave 8, 2026-11-29): Make ready and Resume read the daemon's clause

`actionExplain` (apps/ui/src/lib/task-actions.ts) ends Make ready ('Ready to run: <clause>.') and
Resume ('It is ready again: <clause>.') with the row's `readyClause` from GET
/projects/:id/tasks (`preparedExplain` on the project's prepared context: 'it joins the running
session if it fits', 'it runs at your next Start', ...). A view without it (an older daemon) keeps
the fixed line. The fake daemon words the clause from its own sessions (`readyClauseOf`).

fixup-w8-l4-leftovers-chat (W8b-left-14's rest): the other actions that make a task ready say the
same, from `READY_STEMS`: Try again ('Back to ready; your note goes into the next attempt;
<clause>.'), Go ahead without ('The specialist decides and says what it assumed; <clause>.', as
the Inbox card's line), Redo ('Reopens it; the next attempt fixes what you say is wrong;
<clause>.') and Reopen ('Brings it back as ready; <clause>.'). A line longer than a consequence
line's 100 characters (design §5 rule 1) keeps its fixed words, which promise no start; a unit case
in `test/tasks.test.tsx` checks every clause `preparedExplain` gives. The Inbox's person-questions
card body names its decision record and where it is kept (`plannedQuestionsBody`, from the
daemon); the fake daemon passes `recordPlace` (`recordPlaceOfFake`) and its person cards carry
`decision_doc`.

## The 'On GitHub' block and the other Forerunner's pull requests (w8-github-feed, wave 8, 2026-11-29)

- `SummaryTab.tsx` `OnGitHub`: the Overview's 'On GitHub' block (`client.onGitHub`, `GET
  /projects/:id/github`): each other Forerunner by name ("ada's Forerunner") with its lines in the
  daemon's words and Open on GitHub where a line has a pull request; no buttons. It reads again
  when the project card changes (the daemon's poller emits `project.changed` within about a
  minute) and every `ON_GITHUB_POLL_MS` while shown. The fake daemon serves `state.onGitHub`.
- `RepositoryFiles`: rows of `kind: "other"` are never under "Your files" or "Waiting for you to
  merge"; the cancelled row's Close shows its consequence as visible text
  (`pr-cancelled-close-explain`, L4i-left-10). w8-feed-tail (W8d-left-32a, 2026-11-29): it hands
  them up (`onOtherRows`) and `SummaryTab` lists them after the block in `OtherPullRequests`, one
  place per pull request: one whose URL a line of the 'On GitHub' block carries (Open on GitHub)
  is there only; any other is under its own heading "ada's pull requests" (`prs-other`, its rows
  `pr-other` with Open on GitHub and the daemon's sentence, no button). Before, every one stood
  under "Your files" as "Waiting for ada to merge" and again in the block. The block's read is
  `useOnGitHub` (shared by both). Tests `test/on-github.test.tsx` "w8-feed-tail, wave 8".
- `lib/time.ts` `relativeTime`: a time ahead reads "in 30 min", "in 2 h", "tomorrow".
- `PeersSection.tsx`: tasks by title (`peerTaskTitle`) and claim states in words
  (`peerClaimWords`), never a task id or a stored status.
- Tests: `test/on-github.test.tsx`, `test/time.test.ts`, `test/two-installs-feed.test.ts` (two
  composed homes through the UI's client: the block, the information row, a refused Merge, no
  write to the other's pull requests, one Updates line kept across a restart).

## fixup-w8-github-feed (2026-11-29)

- `pages/project/CostsTab.tsx` `acceptedWords`: the Accepted cell reads a try in progress
  (`CostBucket.waiting`, W8b-left-23) as "1 waiting to go on", never "0 / 1 (0%)", and both
  together as "2 / 3 (67%), 1 waiting to go on". The fixture's "Write the FAQ page" (task_faq)
  is a paused run nobody continued (runs 1, tries 0, waiting 1); `project.test.tsx`
  ("w8-github-feed, wave 8") reads it from the fake daemon.
- `pages/project/SummaryTab.tsx`: when the 'On GitHub' block reads something new it sends
  `ON_GITHUB_CHANGED` (a window event with the project id) and `RepositoryFiles` reads the pull
  request rows again, so the other Forerunner's pull request shows under 'Waiting for ada to
  merge' without a reload (W8-feed-4; before, only a reload or a version change re-read them).
- `scripts/bench/journeys/two-people.cjs` `own-prs-only`: rows offered with Merge are each
  person's own; the other's rows are information (kind "other", `by` its login, no Merge).

## w8-shared-repo (wave 8, 2026-11-29): the profile step names the agent

The setup assistant's Welcome step has "Your agent's name" (`setup-agent-name`), filled with
"<first name>'s agent" as the person types their name until they type one of their own, with
the daemon's `agentNameLine` under it (`setup-agent-name-line`); Continue sends `agentName`.
The fake daemon answers `GET /setup` and `POST /setup/profile` with the principal's name as the
daemon does, refuses Work together on a repository in `state.repositoryAccess` (`read`, `none`)
with the access sentences, and names a together project whose join was undone "<name> (left
this computer)". The two-home harness takes `setup: { names: false, emails }` (a new install's
names, the setup email), appended.

The Docs tab (W8c-left-14) opens the doc named by `?doc=<path>` and lists the decision records
the app keeps under the doc set (`doc-records`, each a `doc-record-open` button with its path),
read from `GET /projects/:id/decisions` (`kind: "record"`, as decision-views.ts decisionRecords
lists them, the first docs root winning on a name, newest first by the day each names, one that
names none last; never by its file's time: live-early fixup 3, R2). A record's `createdAt` is
that day alone ("2026-10-17") or "", so neither list shows a date for it; the fixture record
carries "2026-10-17". The Overview's "Decision record: ..." link
(`decision-record`) goes to `/projects/<id>/docs?doc=<record path>`, so it opens the record, not
only the tab; Close drops `?doc=`. The fake daemon serves the fixture record
(`docs/decisions/0001-static-search.md`) through `GET /projects/:id/docs/:path`.

## w8-carried-tail (wave 8, sub-run W8e, 2026-11-30): no zero figure on a session's page

The Session page's task list (`SessionPage.tsx`, `session-tasks`) shows a task's amount
(`session-task-spent`) only when the daemon sends words for it: `spentWords` is empty for a task
the session spent nothing on (design section 5 rule 5; before, the row of a task that only waited
on the access hold read "CHF 0.00" beside a summary that names no money). The running task's
figure appears with its first booked call. Test: `test/sessions-tab.test.tsx` "w8-carried-tail,
wave 8".

## w8-start-money (wave 8, sub-run W8e, 2026-11-30): the phone row says a refused start

- The phone's Remote screen (`mobile/screens/RemoteScreen.tsx`) shows a change the PC refused as
  "not done on your PC" with the PC's sentence under it (`m-result-refused`, `refusalOf` reads
  the row's `error`): a Start the one start check refuses (L4i-left-1, ADR 0118 amendment of
  2026-11-30) reads "That is more than what is left of your monthly cap (CHF 1.60). Give the
  session less, or raise the cap in Settings." and offers no Undo. The fake state service's
  simulated PC refuses a session start in the daemon's words with `pcRefusesStart`
  (`apps/ui/test/fake-state-service.ts`); test `apps/ui/test/mobile-remote.test.tsx`
  "w8-start-money, wave 8". The fake daemon's `POST /sessions` refuses a budget above
  `FAKE_MONTH_LEFT_USD_MICRO` with the daemon's 409 sentence.
- fixup-w8-start-money: a refused row says its sentence once; the raw result (`m-result-detail`)
  is no longer shown under it. The fake daemon's month refusal carries the daemon's 409 code
  (`conflict`, the runtime's code in `details.cause`), and its "When work is ready" yes card the
  daemon's own label ("Set when work is ready for Atlas to Start a session by itself? ...").

w8-journey (wave 8, 2026-11-30, W8b-left-33): the Settings change dialog's title names the
setting as its row does, in quotes, and the project after it: 'Change "Status issue on GitHub" for
Team site', 'Change "Quiet hours"' (`SettingsPage.tsx`, the dialog's `title`). Before, the label
was lowercased ('Change status issue on github for Team site'). Test: `settings-all.test.tsx`
"w8-journey, wave 8: the change dialog's title keeps the setting's label as written". Release
scenario 10 (`tests/e2e/scenarios/10-two-people.scenario.test.ts`) imports this app's client
through `test/two-installs.ts`, so `tsconfig.json` here typechecks it (it needs the DOM lib) and
the root `tsconfig.node.json` leaves it out.

## The fake daemon's held-for-a-pull-request copy (w8f-feed-nc, 2026-11-30)

The fake daemon's `state.heldWhy` (per project, task id to `{ login, why, number }`) is the
daemon's `heldByOthersWhy`: set beside `state.heldByOthers`, a task held for another
Forerunner's pull request reads in Next and the Ready line as the daemon says it ('"X" waits for
ada's pull request #7 to be merged.', 'Ready: 1 task waits for ada's pull request #7'). The case is in
`apps/ui/test/project.test.tsx` (W8e-left-6, -43).

## composeTwo's credentials and watcher options (fixup-w8f-feed-nc, 2026-11-30)

`apps/ui/test/two-installs.ts` gains two appended options; without them nothing changes.

- `credentials: { bob: { mode, policy } }` composes that home as `fr daemon` does with the
  person's own Claude credentials, with no injected provider: `mode: "api"` is the routed
  provider over the Messages API stand-in (the home's role player answers it), as
  `--provider bench-api`; `mode: "subscription"` is cred-world.ts' scripted Claude Code (its
  `providerReply`, `runReply` and `limitReply`) with the same stand-in as the API key.
  `policy: "wait" | "ask"` is chosen through the UI's client (settings.set credential_policy:
  "Subscription first, then wait" or "then ask me"). `home.credential` has `limit(untilMs)` (the
  first credential at its usage limit until then, or null), `sdkCalls` and `keyCalls()`.
- `watcher: { bob: true }` runs that home's services, so its GitHost watcher is the one compose
  wires (`rt.githostWatcher`); its clock poll is a day apart and the test drives `pollOnce()`.
  Sessions are not recovered at its start.

Cases using them: two-installs-feed-tail.test.ts, 'what the other person reads while your work
waits for Claude (W8e-left-1)' and 'a merge outside a session clears your Waiting for Merge line
(W8e-left-59)'.

## The fake daemon's start check and the month's cap (w8f-start-money, 2026-11-30)

- `FakeDaemonOptions.monthLeftUsdMicro` (default `FAKE_MONTH_LEFT_USD_MICRO`): what is left of
  the month's cap. `GET /projects/:id/start-check` without a budget and `POST /sessions` without
  one answer `monthPause` in the daemon's words (`monthPauseSentence`, daemon/start-words.ts); a
  larger named budget is refused as before.
- The start-check branch reads `state.heldByOthers` (and `state.heldWhy`): a held ready task is
  not counted, run or priced, and when nothing else runs the blocker is the daemon's
  (`heldByOthersSentence`) with `holds: "others"`, so the dialog shows no "Give your agent work
  first" beside it.
- The "When work is ready" row's description is the daemon's `startByItselfDescription`.

## The stopped bar says the month's cap before Continue where it stopped (fixup-w8f-start-money, 2026-11-30)

- `StoppedBar` (shell/ShellBars.tsx) reads `client.killState()` (`GET /kill`) while it shows, again
  as the projects move and every half minute, and shows its `monthPause` beside Continue where it
  stopped (`data-testid="kill-month-pause"`): "This month's cap has CHF 1.60 left: the work pauses
  there until you raise the cap or the month ends." Continue still sends `POST /sessions` with no
  budget (not refused). The fake daemon serves `GET /kill` from `stoppedByKill` and the
  `monthLeftUsdMicro` option. Cases: shell-live.test.tsx 'fixup-w8f-start-money, wave 8: the
  stopped bar says the month's cap ...', real-daemon-start-check.test.ts 'GET /kill says the month's
  cap before Continue where it stopped'.
- The fake daemon's kept `POST /sessions` answer (a credential wait the test set as startable)
  carries `monthPause` as the daemon's kept form (`monthKeptSentence`) when the start names no
  budget and the `monthLeftUsdMicro` option is below the session budget.

## Your data and devices stay yours (w8f-own-devices, 2026-11-30)

- The refused screen (W8e-left-31, `shell/Shell.tsx`): with `health.refused` the header badge reads
  "not connected to your data" (tone bad, never the green "connected"), and the header offers
  nothing that only leads back to the sentence: no menu toggle, project picker, navigation, Talk,
  palette button or Settings link, no palette or go-to keys, no stopped or no-key bar; the brand is
  plain text. The refused daemon's /health says the sentence once (`refused`); its
  `sandbox.reason` is "Not checked.". Tests: identity-refused.test.tsx and real-daemon-core.test.ts.
- Settings, Your name on the person's other computer (W8e-left-25): the save is refused in the
  daemon's sentence, shown in `your-name-error`; the name stays (settings-basics.test.tsx).
- Session page Stop now on a session another of the person's devices runs (W8e-left-26): the
  409 sentence is the page's error banner and the page still reads Working (session.test.tsx).
- The fake daemon (apps/ui/test/fake-daemon.ts): `humanMadeElsewhere`, `runsElsewhere`,
  `projectSettings` (the take-over record), `stateUrl`; POST /sessions' agent check first; 404
  for an unknown project on the pull request routes (own-devices-routes.test.ts).

## Your own devices' smaller corners (w8f-own-devices-tail, 2026-11-30)

- A name or zone saved in the setup assistant (or Settings, Your name) reaches every open window
  (W8e-left-35): the daemon's `POST /setup/profile` sends `agent.changed` after it writes, and the
  shell's handler reads `/me` again (`refreshIdentity`), so the clocks follow the new zone without
  a reload. The fake daemon's `POST /setup/profile` sends the frame alike after it writes `me`.
  In polling mode (no SSE) no frame arrives and a reload is still needed. Tests: me-races.test.tsx
  ("a session page on screen follows the person's new zone when /me is read again", now without a
  rename) and real-daemon-core.test.ts.
- A screen drawn before `/me` answers (W8e-left-36, W8a-left-15): the session page's heading
  reads "Session at 19:00" in this computer's zone while `/me` is held, then "Atlas · session at
  21:00" (the person's zone, Zurich) once it answers, without a reload (me-races.test.tsx).
- A project this computer does not have (W8e-left-38): the project page's banner is the daemon's
  `NO_SUCH_PROJECT` with Retry (the fallback is the same sentence); Talk (`ConversationPanel`)
  shows no message box until it knows the project on screen (a project not in the list shows
  "Loading the project…" while its card is read) and, for one this computer does not have, says
  the sentence in place of "About …" with no box. The fake daemon's project 404s say the same.
  Tests: unknown-project.test.tsx and real-daemon-core.test.ts.
- Review of 2026-12-01 (fixup-w8f-own-devices-tail): Talk offers no voice either until it knows
  the project on screen (`voiceOffered`: known and not closed). While a project not in the list
  is read, and for one this computer does not have, there is no voice row (no "Press Talk to
  speak", no Talk button, no Reply switch) and no reason line, so nothing says "type below" over
  a panel with no box. A voice request (the hotkey, the palette's Talk) waits for the read as
  before and is spent without a turn when the read fails; a turn that listens or waits when the
  project on screen stops being known (gone from this computer) is ended as for a closed project:
  the microphone stops, the voice session ends and nothing is sent. The fake daemon's `POST
  /voice/sessions`, `POST /chat` and `POST /chat/stream` answer 404 `NO_SUCH_PROJECT` for a
  `projectId` it does not have, as the daemon now does. Tests: unknown-project.test.tsx (no voice
  row for an unknown project, none while it is read) and hotkey.test.tsx
  "fixup-w8f-own-devices-tail, wave 8" (the hotkey and the palette start nothing; a listening
  turn is ended).

## composeTwo's git cut, and Next's reason (w8g-github-work, 2026-12-01)

`apps/ui/test/two-installs.ts` gains an appended option, `gitCut: { bob: true }` (http only):
that home's GitHub client answers each repository's clone URL on a door of its own (`gitDoor`, a
TCP forwarder to the stand-in), which `home.gitOff()` closes (a fetch, clone or push is then
refused, as when GitHub is gone) and `await home.gitOn()` opens again. `githubOff()` is unchanged
(the API only). The fake daemon's `GET /projects/:id/summary` passes each task's reason and pull
request to `overviewNext`, as the daemon does, so a task that waits for GitHub is said in Next.

### A held task on the Tasks tab (W8f-left-4, 2026-12-01)

`lib/task-actions.ts` `actionsFor` has a `held` branch (Edit, Change what it waits for, Cancel:
no Pause, which would promise a run no Start makes). The Tasks row and the drawer show the
daemon's label and sentence as for any status. The fake daemon's `taskViewsOf` applies
`heldDisplay` to a ready task of `state.heldWhy` (or of `state.heldByOthers` alone: "works on
it"), with no `readyClause`, as the daemon does. Test: held-row.test.tsx (three holds, at 1280
and 375 px).

## Your own devices, told apart truly (w8g-own-devices, 2026-12-01)

### A session on your other computer that is gone (W8f-left-8)

- `shell/RunIndicator.tsx`: an entry with `elsewhere: "gone"` shows no pulsing dot and no
  elapsed minutes, and `runTitle` never names it; Stop all's line (menu and question) reads
  "Stops every session running on this computer now. No session starts here until you allow it
  again." while any entry has `elsewhere` (the old line otherwise).
- `pages/project/SessionsTab.tsx` `sessionRowLine`: a working row with a `durationMs` (the
  daemon's gone computer) shows that length, not the growing elapsed time.
- Fake daemon: `state.goneElsewhere` (session id to last-seen ISO) answers the run bar's words,
  `elsewhere: "gone"` and the Stop and Stop after this task refusal as the daemon; a session in
  `runsElsewhere` reads `elsewhere: "running"`.
- Tests: run-indicator.test.tsx "w8g-own-devices, wave 8: a session on your other computer that
  is gone (W8f-left-8)".

### The fake's commands for a project this computer does not have (W8f-left-13)

The fake daemon's command branches that resolve a project answer as `resolveProject` does
(`noSuchProject`: 'This computer has no project named "X".' or NO_SUCH_PROJECT_WORDS) instead of
"no such project"; project.join keeps its own line (project-join.ts is not this area's).
w8h-words-redo (W8g-od2-lowercase, 2026-12-02): the fake's project.join now names each project as
the daemon's `projectNamed` does (by id, else `matchProjects`) and refuses in its sentences:
`noProjectNamedWords`, `severalProjectsWords`, and `JOIN_REFUSED_CHOOSE` for no other project
(test: own-devices-routes.test.ts "w8h-words-redo, wave 8").

### The refused screen reads nothing but /health (W8f-left-15)

`bootstrapStore` (store/context.tsx) returns after a `/health` that carries `refused`: no /me,
/agents, /projects, /running, desktop status or Inbox read, and no event stream (it starts only
with a `me`). `useSetupGate` (SetupPage.tsx) asks /setup only once /health answered and is not
refused. Before, each of those reads answered 409 with the sentence and the bench logged it as a
problem. Test: identity-refused.test.tsx "w8g-own-devices, wave 8: the refused screen reads
nothing but /health" (the fake's GET log holds /health only).

### Two devices with one name (W8f-left-16)

`pages/DevicesSection.tsx` `apartWords`: a row whose name another listed row shares (two
Forerunners of one person on one computer: one host name) shows under the name which Forerunner
it is and when it was added, to the second: "This Forerunner, added 30 Nov 2026, 10:00:05" /
"Another Forerunner, added 30 Nov 2026, 10:00:41" (another kind: "Added ..."). A row with a name
of its own shows nothing more. Test: settings-devices.test.tsx "w8g-own-devices, wave 8: two
devices with one name are told apart in words".

### A polling window follows a name or zone saved elsewhere (W8f-left-17)

`subscribeDaemonEvents`' poller (api/sse.ts) reads /me and /agents on each tick and passes
`agent.changed` on when the person's name or zone, or an agent's name, moved since the last tick
(the first tick only notes them); the store then reads /me and /agents again as on the event
stream's frame. Before, polling carried no such frame, and the user guide said a polling window
shows a new name or zone only after a reload (that qualification is gone). Test:
me-races.test.tsx "w8g-own-devices, wave 8: a name or zone saved in another window reaches a
polling window".

### The model watch's buttons say why they are off (W8f-left-18)

`pages/UpdatesPage.tsx` (rule W8g-11: `answerOff` and its line only): when /me failed (the
identity guard refused it, or the daemon does not answer), the line beside the disabled Adopt,
Run evaluations, Ignore and Remind me later says why (`model-watch-off-why`): the store's
connection error (the daemon's sentence), or "Forerunner is not answering." while disconnected;
nothing while /me is still on its way. Test: me-races.test.tsx "w8g-own-devices, wave 8: the
model watch's buttons say why they are off".

## The other Forerunner on screen: fresh, cheap and plain (w8f-feed-tail, 2026-12-01)

- The fake daemon (apps/ui/test/fake-daemon.ts): `state.githubReadFailed` (per project) is the
  daemon's `StatusBoard.lastReadFailed`: a ready task whose reason keeps a same-work or
  needs-files wait is held then too (`heldWhyFor` / `heldByFor`, `keptWaitOf` from
  held-display.ts), said without a login or a number, in the rows, the drawer, Next, the header
  and the start check (W8g-ghw2-lapsed). apps/ui/test/feed-tail.test.tsx is this area's UI case
  file.
- The Overview's other pull requests (`OtherPullRequests`, SummaryTab.tsx): a row with `yours` (the person's own GitHub login, from their other computer) is listed under "Your other computer's pull requests" (W8e-left-60, w8f-feed-tail).
- The fake daemon's `state.heldWhy[project][task].yours` is the daemon's `HeldByOther.yours`
  (the holder is the person's other computer): the row, drawer, Next and header say "your other
  computer's pull request #5" with the daemon's own words functions (fixup-w8f-feed-tail, 2026-12-01;
  apps/ui/test/feed-tail.test.tsx).

## Every start tells the money truth once (w8g-start-money, 2026-12-01)

apps/ui/test/start-money-w8g.test.tsx is this area's UI case file.

- The Start dialog (StartSessionDialog.tsx `planSentence`) says what a Start does when it only
  opens the pull requests of accepted work kept for GitHub (`StartCheckView.pullRequestsWaiting`):
  'This session opens the waiting pull request of "X" if GitHub answers; it costs nothing.'
  (`opensWaitingSentence`, session/github-wait.ts), with Start on (W8g-ghw-B3). The fake daemon's
  start check builds the list from done tasks with `PR_WAITS_REASON` and lets such a Start through,
  as the daemon's `startBlocked` does.
- The plan card's money (InboxPage.tsx) is one exported function, `intakeCardTotal(card,
  planTasks)`: each row's figure (the daemon's `planTasks[].estimateUsdMicro`, else the plan's
  own), the total as shown (the rows' figures cut to whole centimes and added, `rowsTotal`,
  W15-72 and A01; the daemon's start line adds them the same way) and the total line. IntakeCard renders from it, and the real-daemon case of W8e-left-11 reads the card's
  figure through it, so the start line is compared with what the person reads (W8f-left-24).
- The fake daemon's `state.startMissed` and `state.sessionBudgets` (W8f-left-27): a missed kept
  start's line and Next computed as the daemon does, and the project's own session budget in the
  start check, POST /sessions and GET /kill. GET /kill's `monthPause` also has the kept form for a
  project whose Continue would be kept for a credential's reset (W8f-left-25); the stopped bar shows
  it unchanged (`kill-month-pause`).
- The Start dialog's budget check (`budgetProblem`) refuses a budget above what is left of the
  month's cap in the daemon's own words, from `monthRefusalSentence` (daemon/month-words.ts, no
  imports, shared with the start gate and the fake daemon): "That is more than what is left of your
  monthly cap (CHF 1.60). Give the session less, or raise the cap in Settings." (W8f-left-30; old:
  without the second sentence). e2e/start-money-widths.spec.ts checks it whole at 1280 and 375 px.
- `BlockerLines` takes the box's sentence (`said`): a stuck waiter the sentence names already
  ('Nothing can run: "B" waits on "A", which you paused.') gets only what to do on its list line
  ('Resume "A", or change what it waits for on the Tasks tab.'); the others keep their whole line
  (W8f-left-31; before, the one blocker was said twice).

## What w8g-github-work left, finished (w8h-github-work-rest, 2026-12-01)

### Mark done on a task the other person's merged pull request did (W8f-left-2)

`lib/task-actions.ts`: `ACTIONS.mark_done` ('Mark done', 'Closes it as done: the merged pull
request did this work, so nothing runs.') and `actionsFor`'s `held` branch: a row whose
`display.mergedPr` is set (the daemon's merged same-work hold) offers Mark done, Edit and Cancel;
any other held row keeps Edit, Change what it waits for and Cancel. `TasksTab.tsx`'s
`ActionDialog` shows no "Note for the agent" field for Mark done (nothing runs, so no brief takes
it); Mark done sends `POST /tasks/:id/action { action: "mark_done", version }` like the other
actions, and the row then reads the daemon's done label ('Done in bob's merged pull request #7').
The fake daemon's `state.heldWhy` takes `why: "same_work_merged"` (with `number`, and `yours` for
the person's other computer) and answers `mark_done` as the daemon's `markDoneElsewhere` does
(409 in the daemon's words when the row does not show that hold). Test: merged-elsewhere.test.tsx
(the row and drawer at 1280 and 375 px, the dialog, the request, your other computer, and no Mark
done on a held task that only waits).

### fixup-w8h-github-work-rest (2026-12-02): Mark done's line and Undo; a Redo is never held again

Mark done now answers with `change` (its line and undo token) like every other task action, so
`TasksTab`'s moved line shows 'Marked "X" done: bob's merged pull request #7 did its work.' with
Undo and In Changes; Undo shows the daemon's 'Undone: "X" is open again; ... so no Start runs it.'
and the row is held again with Mark done. No UI code changed for it (the moved line is the one
every action uses). The fake daemon's `mark_done` records a `task.mark_done` change (its undo puts
the task back with its reason, the line kept in `after.undone`) and refuses with the daemon's code
`validation`; its Redo drops a `same_work_merged` hold of that task (and the fixture's
`heldByOthers` login that goes with it), as the daemon's record of a Redo does. Test:
merged-elsewhere.test.tsx "Mark done says its line with one Undo and In Changes; Undo puts the
row back as it was, with Mark done again".

## GitHub words the W8g redo left (w8h-github-words, 2026-12-02)

- W8h-ghw3-heldcost (never cut): `taskCapWords` (TasksTab.tsx) returns no per-run limit for a
  row whose display key is `held` (any wait another Forerunner's work makes, the merged same work
  too): no Start runs it, so 'each run stops at CHF 2.40 (the coder's limit)' promised a run. A
  task budget's line (a fact the person set) still shows. Test: held-row.test.tsx
  "w8h-github-words, wave 8: a held task's row shows no per-run limit (W8h-ghw3-heldcost)" at
  1280 and 375 px for each held wait, with the same task unheld saying its limit.
- W8g-ghw-4ui (never cut): the UI cases for a held task's row and drawer at both widths are
  held-row.test.tsx "w8g-github-work, wave 8: a task another Forerunner's work holds says so on its
  row and in its drawer (W8f-left-4)" (`heldWhy` set; the row label, the drawer's sentence in
  Next's words, no Pause), written by w8g-github-work beside the project.test.tsx heldWhy case.
- W8g-ghw2-filter (never cut): the Status filter offers "Waiting for GitHub" (display key `github`, appended after `held`); `actionsFor` treats it as a waiting task (Pause, Edit, Waits for, Cancel). See runtime.md. Test: tasks.test.tsx "w8h-github-words, wave 8: 'Waiting for GitHub' has its own Status filter entry (W8g-ghw2-filter)".
- W8g-feed2-cutline (never cut): SummaryTab's On GitHub block shows `view.unreadLine` ("GitHub cannot be read right now (since 14:05).", `data-testid="on-github-unread"`) above its read line while GitHub cannot be read; see runtime.md. Tests: on-github.test.tsx "w8h-github-words, wave 8: the On GitHub block says GitHub cannot be read now (W8g-feed2-cutline)".

## Own-device corners the W8g redo left (w8h-own-devices-rest, 2026-12-02)

- RunIndicator.tsx: an entry of another device's session (`RunningView.elsewhere`) comes with
  `stop: ["all"]` and its `explain` from the daemon, so its Stop menu shows Stop all alone under
  the daemon's sentence of where it runs (W8g-od2-stopmenu); its Stop button's title reads "Stop
  every session on this computer". The fake daemon's `runsElsewhere` / `goneElsewhere` entries
  answer the same. Tests: run-indicator.test.tsx "w8h-own-devices-rest, wave 8: the Stop menu of a
  session on your other computer asks nothing it cannot do (W8g-od2-stopmenu)"; the two
  W8f-left-8 cases that pressed Stop now and Stop after this task on a gone entry now assert the
  menu's sentence and no such item (changed for the design).
- SessionPage.tsx reads `SessionView.elsewhere` (W8g-od2-sessionpage): no Stop after this task and
  no Stop now, the daemon's sentence under the header (`session-elsewhere`); for a gone one the
  daemon's status ('On your other computer, last seen at 09:05'), no stream badge, and the task
  card's label "Its task when last seen" (`current-task-label`). The fake daemon's `sessionOut`
  decorates GET /sessions/:id and the stream's `session.changed` frames as `liveSessionView`
  does. Tests: session.test.tsx "w8h-own-devices-rest, wave 8: the page of a session on your
  other computer (W8g-od2-sessionpage)"; the W8e-left-26 cloud-runner case now expects no Stop
  now and the line before any press (changed for the design).
- SessionsTab.tsx `SessionRow` drops the pulsing dot for a working row with `elsewhere: "gone"`
  (W8g-od2-pulse); RunIndicator.tsx exports `workingNowHeading`, which Home's and the Overview's
  block use: "Not seen lately" when every entry is a gone computer's session, else "Working now".
  The fake daemon's working row carries `elsewhere` and a gone one's `durationMs` (to its last
  sign), as the daemon's. Tests: sessions-tab.test.tsx "w8h-own-devices-rest, wave 8: a gone
  computer's session does not pulse on the Sessions tab (W8g-od2-pulse)"; run-indicator.test.tsx
  "w8h-own-devices-rest, wave 8: Home's and the Overview's block never call a gone computer's
  session working".
- SummaryTab.tsx `firstSessionLead` (the review's blocking finding, W8g-od2-sessionpage's
  sibling): the Overview's Last result while the project's first session has no result yet
  (`last-result-running`) leads with "Running now", unless that session's run bar entry is
  `elsewhere: "gone"` (or, before the bar's list has the entry, the card's `working.elsewhere`
  is): then with the entry's `what`, capitalised ("On your other computer, last seen at 09:05:
  Open the session"; without an entry, runtime's `OTHER_COMPUTER_NOT_SEEN_WHAT`, the daemon's own
  fallback words). Before, it read "Running now" right under "Not seen lately". Sibling:
  RunIndicator.tsx's entry link is titled "Open the session" for a gone entry, never "Open the
  running session". Tests: run-indicator.test.tsx "w8h-own-devices-rest, wave 8: the Overview's
  Last result never calls a gone computer's session running".
- Shell.tsx (W8g-od2-routes): no page mounts (`<Outlet/>`) while the connection is `connecting`
  with no /health answer yet, and the header's read of a project not in the list waits for a
  /health that answered and was not refused. A full load at /settings, /inbox or a project page
  (the desktop shell reloads at the current route after a daemon restart) then sends nothing but
  /health to a refused daemon; before, the page mounted at once and each of its reads drew a 409.
  A daemon that does not answer still shows the page with its own error. Tests:
  identity-refused.test.tsx "w8h-own-devices-rest, wave 8: a refused start at another route reads
  nothing but /health (W8g-od2-routes)"; project-overview.test.tsx's PR-group case now waits for
  the group (it read it synchronously right after another element appeared).
- ProjectPage.tsx (W8g-od2-retry): a project this computer does not have (GET /projects/:id
  answers 404, `errorStatus`) shows the daemon's sentence with **Open Home** (a link to the
  project list, `unknown-project-home`) instead of Retry, which cannot help there; any other
  failure keeps Retry. `ErrorBanner` takes an optional `action` shown in Retry's place. Test:
  unknown-project.test.tsx "w8h-own-devices-rest, wave 8: a project this computer does not have
  offers the way home, not Retry (W8g-od2-retry)".
- store/context.tsx `bootstrapStore` (W8g-od2-routes, found on the bench walk): a /health read
  the start's own effect cleanup aborted (StrictMode runs the start twice, as main.tsx renders
  it; a Retry starts it again) no longer marks the connection "not connected". Before, that
  false state let the shell mount the page before the next /health answered, so the bench's
  load at /settings on a refused daemon still sent eleven reads. Test: identity-refused.test.tsx
  "in StrictMode, as main.tsx renders it, a load at /settings asks only /health" (a fetch that
  rejects on abort, as a browser's does).

## The start-money tail (w8g-start-tail, 2026-12-02)

- InboxPage.tsx `intakeCardTotal` (W8g-sm2-rate, never cut): each plan row's figure is the
  daemon's CHF (`planTasks[].estimate.chfMicro`, the Money the daemon sends at its own rate), and
  a figure it sent in USD only (an older service) is converted at the rate those Money pairs
  carry; it returns `chfOf(t)` and `rowWords(t)` (the row's "about CHF 0.50") beside `costOf`.
  Before, the card used the UI's default of 0.80 whatever the daemon's rate was, so with
  FORERUNNER_CHF_PER_USD set the card and the start line said two figures. The fake daemon's
  `state.chfPerUsd` (default 0.8) is the daemon's rate for `GET /inbox`'s plan tasks. Tests:
  start-tail-w8h.test.tsx "w8g-start-tail, wave 8: the plan card's CHF is the daemon's rate";
  real-daemon-budgets.test.ts's twin.
- StartSessionDialog.tsx (W8g-sm2-rate's sibling): the typed CHF budget goes to the daemon in USD
  at the daemon's rate: the first Money pair that carries a rate, the start check's
  `sessionBudget` first (kept while the dialog is open), then a Continue's budget, then the
  `reference` prop. Before, the dialog used only `reference` (the project's budget), and a
  project with no budget of its own (Money 0/0, the default) carries no rate, so the UI's 0.80
  was used: with the daemon at 1.25 a typed CHF 5.00 reached it as USD 6.25 (CHF 7.81 there).
  The fake's start check gives its budgets at `state.chfPerUsd` (option `chfPerUsd`). Test:
  start-tail-w8h.test.tsx "the Start dialog sends the typed budget at the daemon's rate".

## w8h-start-tests (wave 8, W8h, 2026-12-02)

- A CHF budget typed for a task goes at the daemon's rate (W8h-st2-typedbudget, never cut; the
  sibling of W8g-sm2-rate): `lib/money.ts` `rateOf(...pairs)` is the first Money pair that carries
  a rate (both figures above zero). ProjectPage.tsx passes `rateOf(view.rate, view.budget)` as the
  `reference` of the Tasks tab (New task, the drawer), the Chat tab (New task from a line) and the
  Start dialog. TaskDrawer.tsx's Edit shows the task budget's own CHF (`task.budget.chfMicro`, the
  daemon's figure) and sends a typed CHF at `rateOf(reference, task.budget)`. Before, both dialogs
  converted at the project's budget, which a project with no budget of its own (Money 0/0) does not
  carry, so the UI's 0.80 was used: at 1.25 a typed CHF 1.00 became USD 1.25 (CHF 1.56 there) and
  a CHF 1.00 budget read 0.64 in the drawer. The fake daemon's project card carries `rate` at
  `state.chfPerUsd`, and its New task and Edit store the budget at that rate (`moneyAtRate`), the
  change's sentence too. Tests: start-tests-w8h.test.tsx "a typed task budget is sent at the
  daemon's rate" (New task, the drawer's Edit, the Chat tab's New task); real-daemon-budgets.test.ts
  twin.
- UpdatesPage.tsx (the same bug class, a figure shown): Run evaluations' "(up to CHF x)" converts
  the report's USD eval budget at `rateOf(...projects' rate, ...projects' budget)`. Before, it took
  the first project with a budget, and with none the UI's 0.80. Test: start-tests-w8h.test.tsx
  "the same rate on Updates".

## The carried words and the fake daemon (w8f-words-fake, 2026-12-02)

- task-actions.ts `actionsFor` (W8h-od3-taskrunning, never cut): the new display key `gone` (a
  task a session of the person's other computer holds while that computer was not seen lately)
  offers Cancel only; Stop's line "Its run stops now" is nothing this computer can do, and
  `cancelWorkLine` says no run stops for it ("Drops it."). The Status filter's "Not seen lately"
  comes from `TASK_DISPLAY_FILTERS`. The Tasks row shows no "Agent, just now" for it (only the
  `running` key shows the agent and the time).
- SessionPage.tsx (W8h-od3-runline, never cut): a gone computer's session shows no live steps
  under "Its task when last seen": the run's steps said what it does now ("This run may spend CHF
  2.40: before a step ... it is told to wrap up"). The log below keeps each line with its time.
- Fake daemon (W8h-od3-taskrunning, W8h-od3-sofar): `taskViewsOf` gives `projectTaskViews` the
  tasks of `state.goneElsewhere`'s working sessions (their `currentTask`) as `gone`, so the
  daemon's own `taskDisplay` words them; `GET /sessions/:id/tasks` turns a gone session's
  "Running" entry into the gone words; a gone Sessions row's `spentWords` drops " so far".
- Fake daemon (fixup2 live-early, W8j-lce-factdates sweep): `taskViewsOf` gives
  `projectTaskViews` the fake's `state.runs`, and `latestRuns` (fake-tasks.ts) holds each task's
  latest run as the daemon's `TaskDisplayContext.runs` does (a run the drawer lists as "Running"
  is in flight): a running row's minutes count from that run only, as the daemon's.
- Desktop shell (W8h-od4-quit, never cut): `quit_confirm_text` says "A session is running on this
  computer. Quitting stops it ..." ("2 sessions are running on this computer. ..."), because
  `/health`'s `activeSessions` now counts only this computer's sessions; a session of the person's
  other computer on the same store goes on whatever this one does. Cargo test:
  actions.rs `quit_asks_only_about_this_computers_sessions` (the exact texts, and no question when
  `/health` says 0 while the tray's copy still says 1).
- Tests: gone-words.test.tsx "w8f-words-fake, wave 8: a task your gone computer's session holds
  is never called running" (the row and drawer at 1280 and 375 px, the filter, Cancel and no Stop,
  "Tasks in this session") and "... a gone computer's session says nothing of what goes on" (no
  live steps on its page, its Sessions row without "so far" at both widths; the seen and own
  controls keep "Running", Stop, the steps and "so far"). Six of its ten cases fail on the code
  before this area; the four controls pass on both.
- task-actions.ts (W8h-ghwd-credfilter): the display key `claude` (a ready task that waits for a
  Claude credential; Status filter "Waiting for Claude") offers what `waiting` offered: Pause, Edit,
  Change what it waits for and Cancel.
- TaskDrawer.tsx Edit (W8h-st5-drawerresend, never cut): the budget field remembers what it
  opened with, and Save sends `budgetUsdMicro` only when the person changed it. Before, every Save
  sent the field's CHF (rounded to cents) back in USD, so a planner's USD 1.50 at 1.25 (shown 1.88)
  came back as USD 1.504 when only the title changed, and the line said "budget to CHF 1.88".
  Tests: words-fake-money.test.tsx "the drawer's Save sends the budget only when you changed it";
  real-daemon-budgets.test.ts "an Edit without a budget leaves the budget as it is".
- mobile/store.tsx `cardContext` (W8h-st5-mobilerate, never cut): the phone's CHF per USD is the
  `rate` its project cards carry (one US dollar in CHF; the state service now sends it, as the
  daemon's card does), then a budget or spend pair, then 0.80. Before, only the pairs, so with no
  budgets a USD amount on a change card was shown at 0.80 whatever the service's rate.
  `chfPerUsdFrom` skips missing pairs. The fake state service's cards carry `rate` at its 0.80.
  Test: mobile-store.test.ts "the phone converts at the service's rate" (rate 1.25, no budgets: a
  USD 50 budget reads CHF 62.50; failed before with CHF 40).
  w8i-tests-carried (W8h-wf6-mobile375): the rendered card too, at 375 px: mobile-remote.test.tsx
  "the phone's change card reads CHF at the service's rate" says "set the project budget to 50
  USD" on /remote against the fake state service started as with FORERUNNER_CHF_PER_USD=1.25
  (`FakeStateOptions.chfPerUsd`: every card's budget, spend and `rate` at that rate, as the real
  service's `projectCard` builds them) and reads CHF 62.50 on the card (CHF 40.00 without the
  service's `rate`).
- Fake daemon (W8h-st5-capshown): the start check's `monthLeft` is at `state.chfPerUsd` (before,
  at 0.80 whatever the test set). Test: words-fake-money.test.tsx "the Start dialog's month left
  at the daemon's rate".
- StartSessionDialog.tsx (W8h-st5-refusedstarted, never cut): while the dialog stays open after a
  Start that began a session, it reads that session (GET /sessions/:id, each second) and, once it
  is no longer planned, running or paused, the notice becomes the first line of the session's
  result in the daemon's words (a refused key: "Waits for a new API key: save one in Settings;
  then your session goes on."), with Open the session beside it. Before, "Started: the session
  works until ..." stayed although the session had stopped to wait. Tests: words-fake-money.test.tsx
  "the Start dialog says when its session stopped to wait for a key" (exact text; a session that
  goes on keeps "Started: ..."); the daemon's line is asserted by real-daemon-core.test.ts "a
  refused API key: ..." (GET /sessions/:id's summary).
- Fixup (2026-12-02; W8h-od3-stale and W8h-od3-taskrunning, never cut; the review's blocking 1):
  SessionPage.tsx reads "Tasks in this session" again when where the session runs changes
  (`session.elsewhere.state`, or here): the frame that turned the header to "On your other
  computer, last seen at 17:41" left the section at '"Write the bread list" Running' until a
  reload. SummaryTab.tsx reads Last result and Next again when a running entry's `elsewhere`
  changes (it read them only on the entry's key and state), so Next stops saying "Running" of a
  gone computer's task; the daemon now sends that `run.changed` by itself (runtime.md).
- Fake daemon (fixup; validation rule 3 for W8h-od4-quit, the review's blocking 2): `/health`'s
  `activeSessions` counts running and paused sessions that are not in `state.runsElsewhere` or
  `state.goneElsewhere`, as the daemon counts only this computer's (it counted every running one).
  Its streams tick as the daemon's (W8h-od3-stale): a session's stream sends `session.changed` in
  the new words when `whereOf(id)` changes, and each `/events` heartbeat and that change run
  `elsewhereTick`, which sends `run.changed` and the project's `project.changed` when a working
  session changed where it runs. The summary's Next gets `goneTasks()` too, as the daemon's.
- Tests: gone-words.test.tsx "w8f-words-fake fixup, wave 8: a page left open hears when the other
  computer goes quiet" (the session page at 1280 and 375 px with polling, and on the live stream
  with no polling: the tasks section and the bar turn with no reload; the Overview at both widths:
  Next turns on the daemon's frames) and "... /health counts only this computer's sessions"
  (Settings says 0 active for the other computer's session, seen or gone; 1 for this computer's).
  Each failed before: the session page's at "Tasks in this session" ("Running"), the Overview's at
  Next, Settings' at "1 active".
- w8i-tests-carried (W8h-wf6-ssetest, never cut; validation rule 3): the real daemon's stream is
  read by the session page's own subscription too. real-daemon-core.test.ts "the session page's own
  stream hears the other computer go quiet" runs `subscribeSessionEvents` (what SessionPage.tsx
  calls) against the real daemon through the UI's client, live: `daemonEventSource(app)` is the
  browser's EventSource for node (the stream's URL with its token in the query, frames by event
  name, `close()` cancels the body so the daemon's stream ends). No frame while the other computer
  is seen; 31 minutes later the page gets a parsed SessionView with "On your other computer, last
  seen at 08:00" and `elsewhere.state` gone, and it never fell back to polling. It fails without
  the gone part of the stream's change key (server.ts). The two desktops on one store are
  `goneDesktopsWorld` (module level, shared with the W8h-od3-stale describe).

## A chat reply's link (w8f-chat-tail, L4-chat-104, W8e-left-76)

`Conversation.tsx` shows a reply's `link` (`ChatLinkView`: label and an in-app path; nothing else
is a link) under the reply's text (`chat-reply-link`): "Open Site" after "switch to Site" in
another project's Chat tab, "Open Settings" under "Fixing the tasks needs Claude: connect it in
Settings, Basics.". Settings, Basics' "Accounts and keys" has the id `accounts`
(`/settings#accounts` lands on it through `useScrollToHash`). The fake daemon sends the same
`link` (its "switch to" reply; `nextChatTurn.link`, also through `/__test/next-chat-turn` for
Playwright) and keeps it on the conversation's turn. Tests: chat-tail.test.tsx, e2e
settings-links.spec.ts.

### w8i-words-nc (2026-12-03): the UI-boundary cases of the words carried from W8h

These cases run the UI's own client against the real daemon (no UI source changed for them):

- apps/ui/test/two-installs.test.ts 'w8i-words-nc, wave 8': Bob's nothing-new sentence when the
  planner quotes no title (the stand-in's `bench.intakeBad = "unquoted-reason"`): his brief that
  is Ada's title names "ada's Forerunner" only; a brief no title matches reads "... already in the
  project.", also after his restart (W8g-jt2-guide-only).
- apps/ui/test/real-daemon-github-waits.test.ts 'w8i-words-nc, wave 8': a grouped pull-request
  promise after one task's kept work is gone, as the chat model is told it before any screen ran the
  sweep (W8h-st2-grouped); an old store's default monthly cap at the daemon's rate across two
  restarts, and a cap the person set kept as set (W8h-wf6-capmigrate). The w8g-github-work journey
  case reads the project's line with GitHub restored before the Start (W8h-wr7-ghwaitline).
- apps/ui/test/chat-tail-real.test.ts 'w8i-words-nc, wave 8': a task that waits for GitHub keeps
  its wait through the drawer's Save (PUT /tasks/:id) and chat's change of what it waits for,
  after a restart too; with "Start a session by itself" on no session starts, and chat's answer
  is '"Write the intro page" waits for no other task now. It runs at your next Start once GitHub
  answers.' (W8h-ct8-waitkept).

- apps/ui/test/real-daemon-*.test.ts 'w8i-words-nc, wave 8' also holds: a dependency change on a
  task planned for the person (W8h-ct8-persontask) and an action's explain that reads the task's own
  waits (GET /projects/:id/tasks readyClause and the Redo, W8h-ct8-explainwaits). The fake
  daemon's `fakeDependenciesNextLine` and `readyClauseOf` say the same (tasks.test.tsx
  'w8i-words-nc, wave 8').

- apps/ui/test/two-installs.test.ts 'w8i-words-nc, wave 8: a take-out cut by a crash ...'
  (w8i-carried-minor, W8i-win-takeout): a sync runs on Bob's daemon as it closes for the restart
  (as the approvals poll's tick did on the Windows runner), and the card is read once the
  restarted daemon's sync has ended (polled until the Inbox no longer says 'Taking the work out:
  the answer comes in a moment.', at most 60 s); the assertion's words are as before. The take-out
  block was run 10 times on one CPU (taskset -c 0).

- apps/ui/test/project-overview.test.tsx 'w8i-carried-minor, wave 8': a joined project's docs pull
  request listed under 'Also open on GitHub' with its line and Open on GitHub only (W8e-left-69).
  apps/ui/test/two-installs.test.ts 'w8i-carried-minor, wave 8: a joined project's docs pull
  request ...' is its two-home case.

- apps/ui/src/pages/project/DocsTab.tsx (w8i-carried-minor, W8e-left-78 b): no "missing" badge on a
  row the daemon marks `notYet` (the Status row before its first write), and Open on GitHub
  (`doc-issue-link`) on a row with `issue`. Tests: project-tabs.test.tsx 'w8i-carried-minor, wave
  8: the Docs tab's Status row'; fake-daemon.ts' docs route carries `notYet` and a seeded
  `statusIssue[id].issue`.

- apps/ui/src/pages/project/SummaryTab.tsx `pointAtWorkingNow(summary, waitsToGoOn)` (w8i-carried-
  minor, W8i-wnc-waitfield): replaces the daemon's named wait sentence; the old pattern only for an
  older service. Test: words-nc-w8i.test.tsx 'w8i-carried-minor, wave 8'.

## The fake daemon in step with the real one (w8i-fake-drift, 2026-12-03)

- apps/ui/test/fake-daemon.ts `rateNow()`, `chfAt(usd)`, `monthlyCapNow()`, `monthLeftNow()` (W8i-chf-anchor,
  W8h-wf6-fakerate): the fake's monthly cap is its CHF figure (`me.monthlyCap.chfMicro`, the one
  budget.set month stored), its USD at the daemon's rate (`state.chfPerUsd`, else 0.80), as the
  daemon's `monthlyCapAt`; GET /me answers it so. What is left of the month is that cap less the
  fixture's USD 37.50 spent (`FAKE_MONTH_SPENT_USD_MICRO`; USD 150 at 0.80, as before) unless a test
  sets `monthLeftUsdMicro`. Every sentence about the month (POST /sessions' refusal and kept start,
  `fakeMonthPause`, GET /kill's Continue line, a missed start's words) says CHF at that rate; before,
  at 0.80 whatever the rate. Tests: fake-drift-w8i.test.tsx (client and Start dialog at 1.25), its
  real twin in real-daemon-budgets.test.ts 'w8i-fake-drift, wave 8: the monthly cap is the CHF
  figure ...'. The project's session budget follows the same rule: `state.sessionBudgets` holds the
  CHF figure budget.set session stored (micro-francs) and `sessionBudgetUsdNow` reads its USD at the
  fake's rate for the start check, POST /sessions and GET /kill (before: USD at 0.80 when set).
  Test: fake-drift-w8i.test.tsx 'the fake's session budget is the CHF figure set, at the daemon's
  rate'.
- apps/ui/test/fake-daemon.ts `preparedOfFake(projectId)` (W8f-left-36): the prepared context as the daemon's
  `preparedContextOf` reads it: a session of the project running, another project's, the person's own
  session waiting to go on (a kept credential wait that is no kept Start, or a continuation in
  `startsWait`), and under "Start a session by itself" Stop all and quiet hours (`state.quietNow`, a test
  sets it). Task rows' `readyClause` and the cards' explains both read it. `oneWaitSentence` (W8f-left-37):
  POST /sessions while the project's own session waits answers the daemon's sentence, "Your session of 09:00
  goes on by itself at 11:40." (a kept Start: "A session of Atlas starts at 15:40."). `wakeLimitWaitsFake`
  (W8f-left-39): budget.set (month, project) and the start check wake the tasks an open `task:budget_stop`
  card of source `month` or `project` paused once the limit is above the card's `cap_usd_micro`; the card
  closes (`went_on`) and budget.set says "1 paused task is ready again: it runs at your next Start." before
  its Undo (`fakeWokenLine`, the daemon's `wokenLine` word for word: the browser bundle cannot import
  budget-card.ts). Tests: fake-drift-w8i.test.tsx; project.test.tsx's paused-at-budget fixture now keeps the
  project's budget at the card's figure.
- apps/ui/test/fake-daemon.ts `resolveFake(ref)` (W8h-wr7-fakeresolve): budget.set, repo.create, repo.take_over and
  project.switch name their project as the daemon's `resolveProject`: by id, else by its words (`matchProjects`),
  several refused with `severalProjectsWords`, none named with no project open "No project is open; say which project
  it is for." (before: the exact name only, and "This computer has no such project." for every miss). Tests:
  fake-drift-w8i.test.tsx and its real twin in real-daemon-core.test.ts.
- apps/ui/test/fake-daemon.ts `state.runPlanning` (W8h-wr7-fakeplanning): a running session in its planning phase, by
  session id, as the daemon's run fold; GET /running says "plans the session", and with `continues: { at }` "goes on
  with your session of 10:00" (W8g-sm2-runbar, the daemon's `runWhat`). Tests: fake-drift-w8i.test.tsx (the run bar
  through the UI); the real twin is real-daemon-sessions.test.ts' W8g-sm2-runbar case. sk-stopfix (W8j-sgfu-laterow):
  `preparing: "skills"` while the session reads the project's skills, as the daemon's run fold: the bar and the
  Sessions tab's working row say "Atlas · reads the project's skills". Test: sessions-tab.test.tsx "sk-stopfix" (the
  row, its line, the bar and Stop now); its real twin is real-daemon-stop-window.test.ts case (b).
- apps/ui/test/real-daemon-stop-window.test.ts (sk-stopfix, W8j-sgfu-stopmiss and W8j-sgfu-laterow): the UI client
  against the real daemon while a session prepares, each slow step held on real state the test releases (a Headroom
  probe stand-in that waits; the stand-in git host's `getRepo` that waits): Stop on the row and Stop all in the window
  between "started" and the registered kill, the row of a GitHub-linked project while it reads the project's skills,
  and Stop after this task pressed while it reads the skills or while the context step holds (no task starts; it ends
  "Stopped after the task, as asked" with no push and no pull request). Each counts the model calls where they leave
  the provider. runtime.md "Stop while a session prepares".
- apps/ui/test/fake-daemon.ts split Undo (W8h-ct8-fakesplit): an approved task proposal records `split_waits` (what
  each task that waited for the split task, and each part, waits for as the split left it); the Undo is refused as
  the daemon's `waitsChangedSinceSplit` refuses it: "\"X\" was made to wait for \"Y\" after the split; undo would drop
  that" and "what \"X\" waits for was changed after the split; undo would not put it back as it was" (`fakeNamesList`,
  the daemon's private `namesList`). Chat's "there" is the project the newest switch of this conversation made
  active while that switch is not undone (the daemon's `switchedHere`); else it asks which project. Tests:
  selftasks.test.tsx and fake-drift-w8i.test.tsx.
- apps/ui/src/pages/project/NewTaskDialog.tsx, TaskDrawer.tsx and pages/SettingsFields.tsx (w8j-chf-budgets,
  W8j-chf-task, W8j-chf-credcap): New task and Edit send the CHF typed (`budgetChfMicro`); the calibration's and the
  handover test's "Budget for the run (CHF)" send `budget_chf` beside `budget_usd`; the allowance sends the CHF. The
  fake daemon keeps each as the CHF set and says its USD at `rateNow()`, as the daemon. Before, the CHF typed was
  turned into USD at the day's rate and stored as that USD, so it read another CHF figure once the rate moved. Tests:
  real-daemon-budgets.test.ts "w8j-chf-budgets, wave 8" cases; settings.test.tsx expects `budget_chf` in the values sent.
- A01 fix-up 1 (W8j-lce-budgetround, ADR 0008): every field a CHF is typed in refuses more than two decimals in
  `CHF_TWO_DECIMALS`, said where the person typed it: New task and Edit (the form's alert), a Settings money row
  (`setting-value-problem`), a monthly job's "Budget for the run (CHF)" (now a text CHF field, `kind: "money"`, whose
  `runChfProblem` says the sentence, or why else it is refused, under it as `setting-field-budget_chf-problem`; before,
  Apply only greyed out), the subscription allowance (`plan-allowance-problem`, Save off). A stored figure off a centime
  opens and reads cut (`runChfInitial`, the chat-asks-first initial value, the rows' summaries). The fake daemon answers
  a refused body 409 `conflict` with `details.reason` `chf_decimals` and refuses a command's CHF in the sentence, as the
  daemon does; `test/chf-refusals.ts` is one probe both read (`money-typed-a01.test.tsx` against the fake,
  `real-daemon-budgets.test.ts` against the daemon).
- apps/ui/test/fake-daemon.ts `fakeSessionCapUsd(rate)` (w8i-redo-words, W8i-chf-sessiondefault): a start with no
  budget runs with CHF 5.00 at the fake's rate (`FAKE_SESSION_CAP_CHF_MICRO`, billing's `DEFAULT_SESSION_CAP_CHF` and
  `defaultSessionCapUsdMicro` imported by path, so it cannot drift; `GET /me`'s `sessionCapDefault` answers it unless
  `options.me` names one), as the daemon's `sessionCapNow`; a
  started session's `budgetCap` is said at the fake's rate (before: USD 6.25 at any rate and CHF at 0.80, so at 1.25
  the Start dialog filled in 7.81). Tests: redo-words-w8i.test.tsx and start-tail-w8h.test.tsx; the real twin is
  real-daemon-budgets.test.ts 'w8i-redo-words, wave 8: the default session budget is CHF 5.00 at any
  rate'.
- apps/ui/test/fake-daemon.ts (w8i-redo-words, W8h-st2-polish), as the daemon: the start check's blocker with no task
  ready and accepted tasks whose kept work is gone (`PR_KEPT_GONE_REASON`) is `keptGoneBlockedSentence` with `holds:
  "kept_gone"` (the Start dialog then says no "Give your agent work first"); `fakeResetAt` reads a reset on another
  day ("until Tue 1 Dec, 09:30"), so the stopped bar's `monthKeptAtSentence` is said with the day. Test:
  redo-words-w8i.test.tsx 'w8i-redo-words, wave 8: after the gone mark, and the stopped bar's project'.
- apps/ui/src/pages/project/StartSessionDialog.tsx and apps/ui/test/fake-daemon.ts (w8i-redo-minor-b,
  W8i-rw-blockerlength): beside the kept-gone blocker (one task and a count, at most 100 characters) the dialog keeps
  a Make ready hint when the blocker says the project has drafts (`blocked.drafts`: "Or click Make ready on your
  draft on the Tasks tab.", or "on one of your 2 drafts"); `start-session-make-ready`. The fake counts the
  project's drafts as the daemon's start gate does. Before, the hint went with "Give your agent work first", so a
  project with a draft was told only to Redo. Test: redo-minor-b-w8i.test.tsx 'the kept-gone blocker is one line and
  keeps the Make ready hint'; real twin in real-daemon-github-waits.test.ts.
- apps/ui/src/pages/SettingsPage.tsx `SettingChangeDialog` (w8i-redo-words, W8g-jt2-stale): a close (×, Escape,
  Cancel) while a Yes or No is on its way reads the rows again once that answer returns (`inFlight`), besides the
  read at the close. Before, the only read came at the close, before the change was applied, so the row kept the
  old value ("Wait for my Start") after the Yes had set it. Test: settings-all.test.tsx 'Yes, then × before its
  answer returns: exactly one answer, the yes, and the setting is changed' (it now asserts the daemon's value and
  the row; before, only the single tap).
- apps/ui/test/fake-daemon.ts `intakeOf(projectId)` (w8i-redo-minor-b, W8g-jt2-fakeclosed): every intake status the
  fake answers (GET /projects/:id/intake, Close, Retry, Add to it in the background) says `wait` and `note` (null when
  there is none) and `closed` (false unless the person closed the nothing-new line), as the daemon's
  `intakeStatusView`. Before, no plan yet, drafting, a filed card and Retry left the three out. Test:
  redo-minor-b-w8i.test.tsx; the real twin is real-daemon-tasks.test.ts 'w8i-redo-minor-b, wave 8: the intake status always
  says closed, note and wait'.
- apps/ui/test/fake-daemon.ts `notOffered` and fake-tasks.ts `actionTarget` (w8i-redo-minor-b, W8h-ghw3-fakecode): a
  task action the row does not offer (Mark done included) is answered as the daemon's error mapping answers its
  `validation` refusal (ADR 0025): 409, code "conflict", `details.cause: "validation"`, the refusal's `reason`
  (`not_offered`, or `taking_out` for Redo while the work is taken out) and, for an action the status does not offer,
  the task as it is now in `details.task`, which TasksTab's `changedMeanwhile` puts in the row and the dialog. Before,
  the fake's Mark done refusal said the code "validation" (the review item read the runtime's code, which the wire
  never carries) and no refusal carried details, so a dialog whose row changed meanwhile kept offering Mark done.
  Tests: redo-minor-b-w8i.test.tsx (the client and the Tasks tab's dialog); the real twin is real-daemon-tasks.test.ts
  'w8i-redo-minor-b, wave 8: a task action the row does not offer is refused with the task as it is now'.
- apps/ui/test/fake-daemon.ts GET /projects/:id/summary (w8i-redo-minor-b, W8i-rw-fakebeside): the Last result is
  read beside Next with the runtime's own `lastResultBesideNext` (session/github-wait.ts), as views.ts does, so a
  waiting pull request's sentence Next says word for word is said once, in Next, and the Last result keeps 'Did 1
  task: "X". Its pull request waits for GitHub.'. Before, the fake sent the stored text as it was and its Overview
  said the sentence twice. Tests: redo-minor-b-w8i.test.tsx (the route and the Overview); the real twin is
  real-daemon-github-waits.test.ts 'w8i-redo-minor-b, wave 8: the Last result beside Next says a waiting pull request once'.

**One Loading line while the first /health is on its way (w8i-redo-minor-a, W8h-od3-blank, 2026-12-03).**
Shell.tsx shows `<Loading what="Forerunner" />` ("Loading Forerunner…", testid `shell-loading`) in the main area
while the connection is `connecting` with no /health answer yet, where the page will mount; before, that area was
blank (no page mounts before the first /health since W8g-od2-routes). No page read is sent meanwhile; once /health
answers the page mounts and the line goes. Test: redo-minor-a-w8i.test.tsx "one Loading line while the first
/health is on its way".

### w8i-redo-tests (2026-12-03): the tests the W8h and W8i areas left

These cases add no UI source; they run the UI's own client (or render its screens) at the person's
boundary:

- apps/ui/test/real-daemon-takeout.test.ts 'w8i-redo-tests, wave 8: lines that write to the person's
  work' (W8i-tc-takeouttests, never cut; W8e-left-70's rest, L4i-left-13): four cases on real git
  and the fake GitHub, each composed twice on one home (`repoWorld(name).compose()`). (1) Take this
  work out pressed in the Inbox for a task merged through another's pull request: the answer's card
  says "Opened #N to take ... out: ...", one take-out pull request removes only that task's file
  (`git diff --name-status main <branch>` is `D kite/club.txt`), the row, the Overview and the card
  say the same after the restart, the start's sync opens no second one, and Merge on the Overview
  takes only that change out of main. (2) L4-github-122: the rebuild card filed before the restart,
  the pull request merged on GitHub after it, Merge pressed with no poll: "#N was merged on GitHub
  already.", the record `merged_on_host`, the row "Merged". (3) L4-github-116: a task moved by Make
  one project reads runs 1 / accepted 1 / tries 1 at its own cost, and 2 / 2 / 2 after a Redo and a
  session on the kept project; the closed project's totals stay as they were. (4) A cancelled task's
  pull request merged on GitHub: the poll records it merged on GitHub once (not again after the
  restart), the Last result says "Since then: merged #N.", the Overview lists it no more and chat's
  facts say "Merged:". Cases (1), (2) and (4) fail with the take-out answer, the merged-on-GitHub
  branch of the rebuild Merge or the cancelled pull requests' read taken out.
- apps/ui/test/real-daemon-start-check.test.ts 'w8i-redo-tests, wave 8: a start right after a Redo
  promises the fresh figure' (W8i-tc-refreshcase, never cut): one task runs and is done, Redo is
  pressed, and the start follows with nothing read between (no Start dialog, no plan card, no Costs
  view): POST /sessions, chat's "start a session" then "yes", and the phone's Start (`remoteCommand`
  "start" drained). Each start's line from GET /sessions/:id/events reads "It promised 1 task, about
  CHF 0.06." with the figure the Start dialog gave the task before anything ran (its own sample
  taken out), not the CHF 0.03 its first run taught. With `refreshEstimates` made a no-op all three
  fail;
  with only the start check's and `runSession`'s refresh taken out, POST /sessions and the phone fail
  and chat still passes (its read-back refreshes before the "yes").
- apps/ui/test/two-installs-feed-tail.test.ts 'w8f-feed-tail, wave 8: a kept wait is said, not
  'Ready', while GitHub cannot be read' (W8g-feed2-tests): the two W8g-ghw2-lapsed cases now come
  to the failing read as the person does. The clock the test controls (Date only, as W8f-left-21's
  `intervalPasses`) moves past the 14 days a line stays fresh (`ACTIVE_WINDOW_MS`), so the last good
  read's line lapses by the stand-in GitHub's own time; the read that fails is Ada's feed's pass
  (`githubFeed.tick()`) in the same-work case and Bob's Start dialog check (`client.startCheck`,
  which reads first, W8h-ghw3-dialogstale) in the other's-files case, where the check also leaves
  the task out of what a Start runs. When GitHub answers again the other's Forerunner writes its
  status comment today (`writesAgainToday`, the comment GitHub dates now) and the next pass or check
  names the pull request again. Before, the cases called `statusBoard.readBoard` directly and
  rewrote status-issue.json to age the line. With the failed-read mark never set
  (`markReadFailed` returning on a failure) both fail on the words the person reads ("Ready", "it
  runs at your next Start", the task offered by the Start dialog).
- apps/ui/test/real-daemon-start-check.test.ts 'w8g-start-money, wave 8: the stopped bar says a kept
  Continue's money condition' (W8g-sm2-tmpdir): the case's `fr-ui-real-w8g-kept-continue-` home is
  removed by the describe's afterEach (`removeHomes`, then a check that the folder is gone), so a
  close that throws no longer leaves it. w8g-start-tail had moved the removal into the case's
  finally, after `rt.close()`. With the removal taken out of the afterEach the case fails with
  "<home> is left".
- apps/ui/test/nothing-new-plan.test.tsx 'w8i-redo-tests, wave 8: Close on the nothing-new line,
  refused' (W8g-jt2-closeerror, validation rule 9): Close pressed while the close does not go
  through. The background service not answering (the client's fetch for the close fails) puts
  "Forerunner's background service does not answer." under the line (`intake-close-error`), the
  line and an enabled Close stay, the daemon still says the line is open, and Close pressed once it
  answers closes the line and the words go; the project removed from this computer meanwhile puts
  the daemon's 404 sentence "This computer has no such project. Open one from Home." there, exact.
  With the close's catch saying the raw error message the first case fails ("daemon unreachable at
  ..."); with it saying nothing both fail.
- apps/ui/test/real-daemon-core.test.ts 'w8i-redo-tests, wave 8: chat's recall of a gone computer's
  session says when it was last seen' (W8h-od3-recalltest): the person's two desktops on one store
  (as the W8g-od2 case), the other computer's session started and its computer not seen for 31
  minutes; POST /chat on this computer with the scripted model calling recall, then recall_open of
  its hit. The tool results the model receives say "r1 [session, Mon 30 Nov, Club site, strong] The
  session of Mon 30 Nov: Club site · on your other computer, last seen at 08:00" and "What it did:
  Club site · on your other computer, last seen at 08:00", never "works on" or "It is working".
  With the agent's recall built without this computer's device (`RecallDeps.deviceId`) the case
  fails with "the coder works on" and "It is working now.", while "# Working now" stays right.

## Quit waits for a push or a sync (w8j-quit-wait, 2026-12-04)

W8i-cm-quitwait: Quit (`supervisor::stop_for_quit`) reads `/health.closing` after `POST /shutdown`
(`daemon::Closing`: `finishing`, `line`, `quit_now`). While the daemon finishes a push to GitHub
or a sync with GitHub, the wait has no time limit and the closing window (`windows::CLOSING`, a
480x240 window like the splash, no script, the daemon's words escaped as text by `html_text`)
says "Finishing a push to GitHub; Forerunner quits when it is done." with "Quitting now stops the
push: your work stays on this computer, and your next Start pushes it." and a Quit now link. The
link (`quit-now`, relative, so `frshell://localhost/quit-now` or `http://frshell.localhost/
quit-now` on Windows) is caught by the window's `on_navigation` (`quit_now_link`), which sets
`ShellState.quit_now` and writes "Quitting now." in the window; the window loads nothing but its
own page (`closing_page`). Once the daemon finishes nothing more the window goes and the daemon
has `QUIT_TIMEOUT` (15 s) to end by itself, as before. Before, the shell ended the daemon 15 s
after `POST /shutdown` whatever was in flight and said nothing. Tests (cargo):
`supervisor::tests::quit_waits_while_the_daemon_finishes_a_push_and_shows_what_it_waits_for`
(a `/health` the case changes, `test_http::Route::live`, past the time a daemon has to go; the
daemon ends by itself, nothing is ended), `quit_now_ends_the_wait_for_a_push`,
`an_older_daemon_that_does_not_go_is_ended_after_the_quit_timeout`,
`daemon::tests::health_reads_what_a_closing_daemon_finishes`,
`windows::tests::the_closing_window_says_what_quit_waits_for_and_offers_quit_now` and
`quit_now_is_the_closing_windows_own_link`.

fixup-w8j-quit-wait (no shell change): an approvals sync under way when Quit comes (an answer in
the Inbox) keeps the daemon answering with `finishing: null` until it is done, at most 8 s
(`HELD_AT_MOST_MS`, runtime.md "Quit waits for the approvals sync under way"), well inside
`QUIT_TIMEOUT`; while its Take this work out pushes and opens its pull request, `/health` says
`sync`, so the closing window shows "Finishing a sync with GitHub; ..." and Quit now. The fake
daemon's `finishing` stands for the same. Test: apps/ui/test/real-daemon-quit.test.ts
"w8j-quit-wait, wave 8 (fixup)".

w8j-carried-rest (W8j-rvquit-heldwrites, no shell change): `finishing` also reads `merge`,
`merge_again`, `repo`, `docs` and `take_out` (runtime.md "Quit waits for a merge, a new
repository, the plan's documents and a take-out"). The shell keeps `finishing` as a string and
shows `line` and `quitNow` as the daemon words them, so the closing window says "Finishing a merge
on GitHub; ..." with its Quit now line without a shell release; `daemon::Closing`'s comment still
names only push and sync.

## The Start dialog says only what is true (w8j-start-truth, 2026-12-04)

- apps/ui/src/pages/project/StartSessionDialog.tsx `budgetHint` (W8i-ma-prefillwait, never cut):
  the budget field's first hint sentence says what the field holds. The project's default comes
  with the daemon's first start check, which reads GitHub first (W8h-ghw3-dialogstale) and can wait
  up to 5 s for it; until it answers the field is empty and the hint reads "Filling in the
  project's default…". Filled in: "The project's default is filled in."; emptied by the person:
  "Left empty, the session runs with the project's default."; another figure typed: "The project's
  default is CHF 5.00." (the figure filled in, kept as `filledChf`). Continue's figure (what is
  left of that session's budget) is the dialog's own prop and is filled in at once, with no start
  check. Before, "The project's default is filled in." stood beside an empty field while GitHub
  hung, and beside a figure the person typed. Tests: start-truth-w8j.test.tsx (the start check
  held as GitHub holds it, `holdStartChecks`; Continue's figure with the check held).
- StartSessionDialog.tsx `planSentence` and runtime session/github-wait.ts `opensAlsoSentence`
  (W8i-ma-dialogopens, never cut): beside the work a session runs, the plan names the pull
  requests of accepted work kept on this computer while GitHub did not answer
  (`StartCheck.pullRequestsWaiting`), which the session's start opens before its plan: 'This
  session runs "X" (about CHF 0.02). It also opens the waiting pull request of "Y" if GitHub
  answers; that costs nothing.' (at most three named, then "and N more"). Before, they were named
  only when nothing else ran, so the dialog said less than the Start did while the header ("1 pull
  request opens later") and Next said it. Tests: start-truth-w8j.test.tsx (one and two kept beside
  a ready task); real-daemon-github-waits.test.ts 'w8j-start-truth, wave 8: the Start dialog names
  the kept pull request the Start opens beside its work' (the real start check's answer through
  `planSentence`, then the Start opens both pull requests).
- StartSessionDialog.tsx (W8j-chf-queuedstart, never cut; ADR 0008's amendment of 2026-12-04):
  the dialog sends the CHF typed as `budgetChfMicro` on POST /sessions and asks the start check
  with it (`client.startCheck(projectId, { budgetChfMicro })`); the daemon builds the USD at the
  rate of the moment the session starts. The dialog no longer converts, so its `reference` prop
  (a Money pair that carried a rate) and the rate it kept from the first start check are gone, and
  the six callers no longer pass one. The fake daemon takes `budgetChfMicro` on both routes the
  same way and keeps the CHF on the session it starts; a USD sent beside it stands when it is that
  CHF's at the rate, as the daemon's `startBudgetAt` (fixup2 of helpers-visible). Tests changed for this design:
  project.test.tsx "starts a session from the dialog ..." (body `budgetChfMicro: 4_000_000`),
  d1109-oversize.test.tsx "the only ready task is larger ..." (`budgetChfMicro: 2_000_000`) and
  start-tail-w8h.test.tsx (a typed CHF 5 at 1.25 is sent as CHF 5.00, and the fake's session
  runs on USD 4.00 / CHF 5.00), and the browser test e2e/session.spec.ts "start a session from
  the project page ..." (the typed CHF 4 goes as `budgetChfMicro: 4_000_000`, no USD). The start
  check the dialog asks: start-truth-w8j.test.tsx "the Start dialog sizes its plan with the CHF
  typed" (at the fake's 1.25 the default shows the larger-task note; with 8 typed the query
  carries `budgetChfMicro=8000000` and no USD, and the plan runs the task), with its real-daemon
  twin "GET start-check with budgetChfMicro (CHF 8.00) at …" in real-daemon-budgets.test.ts
  (fixup-w8j-start-truth, validation rule 3).
- apps/ui/src/pages/project/SummaryTab.tsx and src/lib/use-async.ts `useReloadOnChange`
  (W8i-f3-doubleread): the Overview reads its summary (Last result, Next), its pull request list
  and the 'On GitHub' block once each when it opens. Before, each had an effect that called
  `reload()` as it mounted (`if (version) reload()`, `if (project) reload()`), right after
  `useAsync`'s own read, so each list was read twice. `useReloadOnChange(key, reload)` reads again
  only when the key changes from one known value to another (not for the key the view opens with,
  nor for the first one once the project is known; StrictMode's second effect run reads nothing).
  Test: project-overview.test.tsx "w8j-start-truth, wave 8: the Overview reads each list once as
  it opens" (one GET each of /summary, /pull-requests and /github; a task done and
  `project.changed` read them again). Changed for this design: the W8i-win-flake3 case there,
  whose second read of the list came from the opening; it now sends it with `ON_GITHUB_CHANGED`
  (the 'On GitHub' block read something new) before it waits for the held read.
  apps/ui/src/pages/ProjectPage.tsx: the page's own read of the card is put in the store only
  when it differs from the card the store holds (`project.upsert` always gives a new object).
  Opened from the Inbox with the list already read, the same card came back after the Overview's
  reads went out and the 'On GitHub' block (keyed on the card) read GitHub again (bench,
  2026-12-04: 3, 4 and 3 GETs of /summary, /github and /pull-requests per open in the dev build,
  now 2 each, one of them StrictMode's aborted first mount). Test: the same describe, "opened
  with the project list already read (from the Inbox), On GitHub is read once" (`countingReads`
  holds the card's read until /github was read, the real daemon's order). Live
  `project.changed` events still replace the card as before.

## A run the page cannot see is not said to run (w8j-plain-words, 2026-12-04)

W8j-fxcr-stalerun (never cut: a false sentence after Quit). With the app open after Forerunner was
closed, the pill said "not connected" while the run bar and Working now still showed the last
running entry with a pulsing dot, its minutes and a red Stop (the store had that session ended at
Quit; the page kept the rows it was last sent). `RunIndicator.tsx` now reads whether what runs is
known (`useRunKnown`: `connection.status` is not "disconnected"). While it is not, every form
(bar, block, compact) shows "Not known now: Forerunner's background service does not answer."
(`RUN_NOT_KNOWN`, `run-not-known`, the shell banner's `NOT_REACHABLE` words) above the entries,
which stay as the last known without dot, minutes, Stop or Cancel (`data-state="not-known"`);
Working now's heading reads "Last known" (`workingNowHeading(running, known)`) and the window's
title is "Forerunner" (`runTitle(running, known)`). The store's `onUp` reads `/running` again as
soon as the service answers (the stream's reopen already did; polling has no reopen), so an
ended session leaves at once. Test: shell.test.tsx "w8j-plain-words, wave 8: a run the page cannot
see is not said to run".

W8j-rvpw-crashrunning (sk-carried-nc, never cut: a false sentence after a crash). The run bar and
Working now followed `useRunKnown`; every other place that says a session runs kept the words it
last read, so after a hard kill with the app open the project header and Home's card kept 'The
coder works on "X" (1 of 2 done)', the header's button "Open running session", the Last result
"Running now", Next '"X": Running' and the Tasks row and drawer "Running". One helper,
`lib/run-known.ts`, now says each place's words while nothing is known: `runKnownOf(state)` /
`useRunKnown()` (RunIndicator re-exports it), `statusLineNow` (ProjectStatus: no working sentence,
on the project page and Home), `openSessionLabel` ("Open the session"), `firstSessionLead(working,
runs, known)` (SummaryTab: "Not known now: Open the session"), `nextLineNow` ('"X": not known now'
for a line ending in Running or Being reviewed) and `displayNow` (TasksTab row and TaskDrawer: label
"Not known now", no agent, minutes or detail; the key stays, so actions and filters are unchanged).
Sibling: the Sessions tab's working row has no pulse and no growing length while not known. Each
reads again on the store's `onUp`. `connectionHandlers(client, store)` (store/context.tsx) holds
the window's `onDown`/`onUp`, which `AppProvider` passes to its stream. Tests: shell.test.tsx
"sk-carried-nc: nothing says a session runs while the service does not answer" (a hard crash with
no Quit: the header and Next, the Tasks row and drawer, the Sessions tab, Home's card and the first
session's Last result; each failed on the base), and W8j-rvpw-stalerealcase's real-daemon case,
real-daemon-quit.test.ts "sk-carried-nc: the service stops while a session runs; the window says
what is known" (the UI's client, store, polling stream and `connectionHandlers` against the real
daemon with the coder held mid-task: a hard kill, then Forerunner again, then Quit, then again).

W8j-rvquit-closex (desktop shell). Closing the closing window with its X destroyed it, and Quit
kept waiting with no window and no Quit now (`on_window_event` handled only the main window).
`windows::on_close(label)` now decides what a close request does: the main window hides to the
tray (`HideToTray`), the closing window stays and is Quit now (`QuitNow`: `api.prevent_close()`,
then `quit_now_chosen`, which sets `ShellState.quit_now` and writes "Quitting now."), any other
window closes (`Close`). `close_closing` still destroys it (a destroy sends no close request).
Test (cargo): `windows::tests::the_closing_windows_x_is_quit_now_and_the_main_windows_hides_to_the_tray`.
The owner's install walk checks it (W8j-quit-ownerwalk).

## The phone's Inbox in the desktop's words (w8j-plain-words, 2026-12-04)

W8i-mb-phoneraw. The phone's Inbox (`apps/ui/src/mobile/screens/InboxScreen.tsx`) showed the
agent's raw `why` ("Retry ladder exhausted ... attempt(s) (ceiling opus) on task <id>"), the steps
with their "[high]" labels, "medium risk", the kind ("approval") and a "blocking" badge on every
card, the change card as JSON when it was not a known change card, a "N blocking" badge,
"Approvals and requests", "Messages" and each message's stored type. Root cause: the state
service sent the raw row (`humanRequestView` in services/state-api) and the screen rendered it;
the desktop's words (`requestWords`) existed only in the daemon's `requestView`.

- The state service's cards are the daemon's `requestView` with the daemon's `requestContexts`
  (services/state-api/src/views.ts `humanRequestViews`), so `title`, `body`, `choices`, `links`,
  `reply`, `details`, `lists` and `outcome` are what the desktop shows; `/inbox` also sends
  `needsYouCount` (every open card), as the daemon does.
- The phone card renders them as the desktop's `RequestCard` does: title (`m-request-title`),
  body (`m-request-body`), lists, the steps under a collapsed Details (`m-request-details`,
  open when `openDetails`), each choice as a button (`m-option`, `data-tone`) with its line
  (`m-option-explain`); a choice with `confirm` is asked once (`m-choice-confirm`,
  `m-choice-confirm-yes` "Yes, <label>", Back) and one with `input: "text"` takes its words
  (`m-choice-text`, sent as `{ choice, text }`); the text box only where the card takes words
  (`reply` is not `none`; the questions card takes one text on the phone). A change card is
  never dumped as JSON, nor shown as a raw block: its lines are the card's Details, as on the
  desktop (see the fixup below).
- Header "Needs you (N)" (`m-needs-you-heading`, `needsYouCount`, else the open cards), "Nothing
  needs you.", "Updates", "No updates."; a warning Update has the desktop's amber dot ("Worth a
  look") instead of the word "warning". The biometric prompt and the offline queue's label name
  the card by its title, and the Reviews tab's waiting line too.
- The fake state service (`apps/ui/test/fake-state-service.ts`) words its cards with
  `requestWords` (`worded`), as the fake daemon does; jsdom cannot load the daemon's `views.ts`.
- Tests: services/state-api/test/routes.test.ts "w8j-plain-words, wave 8: the state service's
  cards carry the desktop's words" (GET /inbox, /requests and /requests/:id equal `requestView`
  with `requestContexts`); apps/ui/test/mobile-inbox.test.tsx "w8j-plain-words, wave 8: the
  phone's card says what the desktop's says" (375 px). Changed for the design: the "1 blocking" /
  "0 blocking" checks (mobile-inbox.test.tsx, e2e/mobile-inbox.spec.ts, the Android smoke
  `apps/mobile/e2e/run.mjs` and its cdp fixture) now read "Needs you (N)", and
  mobile-push-token.test.ts waits for that heading instead of "Approvals and requests".
- Not changed then: the approvals web page (`apps/approvals-web`) still rendered the raw fields;
  sk-carried-nc (W8j-fxpw-approvalsraw) words it from what the service sends.

W8j-fxpw-phoneinbox (sk-carried-nc, never cut: a stale sentence on the phone). The phone's Updates
showed each Update's stored text, so after a wait resolved the phone still said "then your session
goes on" where the desktop says "then it runs at your next Start", and the restart's Update about
an interrupted session offered nothing where the desktop offers Continue. The state service now
builds the Updates with the daemon's helpers (state-service.md, `messageViews`). The phone's
`MessageRow` shows the `action` (`m-message-continue`, its line `m-message-continue-explain`); the
press goes to the Remote screen with `continueStart` (`ContinueStart`: the project and
`budgetLeft.chfMicro`), which shows the card of `session.start` on the PC with `budgetChf` = what
is left in whole cents (never more) and sends it only after Confirm, as any start there. The
session it starts is a new session of that project with that budget (the desktop's Continue goes
on with the interrupted one, `continues`, which the phone's remote plan cannot name). Test:
apps/ui/test/mobile-inbox.test.tsx "sk-carried-nc: a crash Update's Continue on the phone".
- The fake state service's high-risk card (`req_cap`, W8i-mb-fakeceiling) is the row the commands
  executor files for a raised monthly cap: `why` "the monthly cap", the rendered card as `steps`,
  the options "approve on device" and "reject", `change_card.ask` "Raise the monthly cap to CHF
  250.00?" and `decision: "needs_device"`; so the phone shows "Raise the monthly cap to CHF 250.00?"
  with Approve and Reject, as the daemon words them (W8i-mb-capbuttons). Before: "Raise the monthly
  hard ceiling from ...", with "Confirm" and "Decline", words the service never sends. The approvals
  page's fake says "monthly cap" too. Changed for the design: the clicks on the cap card's
  "Confirm" read "Approve" (mobile-inbox.test.tsx, e2e/mobile-inbox.spec.ts, `apps/mobile/e2e/run.mjs`),
  and the biometric prompt reads "Confirm: Raise the monthly cap to CHF 250.00?" (since
  sk-carried-nc, W8j-pm5-phonebiometric: the answer tapped, "Approve: Raise the monthly cap to
  CHF 250.00").

Fixup (review of w8j-plain-words, 2026-12-04):

- B1. The heading counted every open card ("Needs you (3)") while the nav badge beside it counted
  only the blocking ones ("Inbox 1", aria-label "1 blocking"): two numbers for one Inbox, and not
  the desktop's. The mobile store now keeps `needsYouCount` beside `blockingCount`, both set from
  `/inbox`; `needsYouOf(inbox)` (`apps/ui/src/mobile/store.tsx`: the service's `needsYouCount`,
  else the open cards it listed) feeds both the heading and the badge (`m-inbox-badge`, aria-label
  "N need(s) you"). `blockingCount` is left for the Home banner, which says the cards that block
  work. The desktop's palette hint for Go to Inbox (`apps/ui/src/shell/commands.ts`) called the
  same count "N blocking"; it now reads "N need(s) you · g i", as the header badge.
- B2. A card-like change card (the monthly cap's) rendered its `renderCard` lines in an always-open
  monospace block (`m-request-card`) above Details, which said the change again. The block is
  gone: the change lines are the card's Details (the service's `details`, else its `steps`, which
  the commands executor files as the rendered card). The high-risk line is the one line the phone
  adds, about what the phone does: "This phone asks for your fingerprint or face before it sends
  your answer." (before: "High risk: answering asks ...", a risk label that Details already says).
- Tests: apps/ui/test/mobile-inbox.test.tsx, in "w8j-plain-words, wave 8: the phone's card says
  what the desktop's says": "the nav badge counts what the Needs you heading counts, with blocking
  and other cards open at once" and "at 375 px: a change card reads as the desktop's card for the
  same request, with no raw block" (renders the desktop Inbox on the fake daemon and the phone on
  the fake state service with the same `req_cap` row and compares the text word for word);
  apps/ui/test/shell.test.tsx "w8j-plain-words, wave 8: the palette's Inbox hint says the badge's
  count in words (fixup B1)". Changed for the design: mobile-home.test.tsx and
  e2e/mobile-pairing.spec.ts read the badge as 3 (every open card), and mobile-inbox.test.tsx reads
  the cap card's change lines under Details.

## sk-carried-nc (SK, 2026-12-04): W8j leftovers, never-cut items first

- **W8j-rvcr-allowdefault (a money figure).** Settings -> Claude subscription allowance said the
  default as USD 50 at the day's rate ("CHF 62.50 a month (the default)" at 1.25). The daemon's
  default is CHF 40.00 at every rate now (runtime.md, sk-carried-nc), and the fake daemon's
  `allowanceView` mirrors it: the default CHF is 40 and its USD is built at `rateNow()`, as a
  saved CHF is. `PlanAllowanceSection` needed no change; it says the view's `chfMonthly`. Tests:
  real-daemon-budgets.test.ts "sk-carried-nc, SK: the default plan allowance is CHF 40.00 at the
  daemon's rate" (1.25, across a restart) and the U-052 case reads the default as CHF 40 at the
  daemon's rate.

- **W8j-mg4-loglines (a money figure).** Every figure of what was spent the UI shows now comes
  from the daemon as booked (runtime.md, sk-carried-nc), so the UI needed no change. The fake
  daemon's start check says `monthLeft` as the real one does (`monthLeftMoneyNow`: the CHF cap
  less the month's spend at the rate it was booked, 0.80 in the fake), and its refusals compare
  with the same figure (`monthLeftNow`: that CHF at the day's rate; CHF 70.00, USD 56 at 1.25,
  was USD 42.50). Test: real-daemon-budgets.test.ts
  "sk-carried-nc, SK: what was spent reads the CHF booked with it at every later rate" (the log
  lines, the meter, the task's spent, its runs in the drawer, the project, Costs, Settings' month
  on a credential and Left this month, at 1.25 and after a restart at 0.70).

- **W8j-pm5-phonebiometric (a false sentence on a money card).** On the phone, a high-risk answer
  asks for the fingerprint or face first (`MobileController.answerRequest`), and the prompt read
  "Confirm: Raise the monthly cap to CHF 250.00?" whichever button was tapped: a person who tapped
  Reject was asked to confirm the raise they refused, and one who cancelled to block it sent
  nothing. The prompt's words now come from the answer it sends (`answerPromptText` in
  `apps/ui/src/mobile/store.tsx`): the button's words, then the question without its "?"
  ("Reject: Raise the monthly cap to CHF 250.00", "Approve: ..."), the choice beside typed words,
  typed words quoted ('Send "..." as your answer to: ...'), and a cloud runner unlock's "Unlock"
  or "Deny" (`answerUnlock` passes the third argument, `chosen`, since its value is a wrapped
  answer). At most 200 characters, what `assert_biometric` passes on. The shell's prompt
  (`apps/mobile/src-tauri/src/commands.rs`, Android's BiometricPrompt and iOS's reason) keeps
  title "Forerunner" with the subtitle "Confirm your answer" (was "Confirm a high-risk change",
  which read as the raise); the reason it shows is the words above. The web build's simulated
  dialog shows the same reason. Tests: apps/ui/test/mobile-inbox.test.tsx "sk-carried-nc: the
  fingerprint or face prompt says the answer it sends" (at 375 px, per answer: the simulated
  dialog's words, Cancel sends nothing, Confirm sends the answer named; the shell port's
  `assert_biometric` reason; the words for typed words, a choice with words and an unlock), and
  e2e/mobile-inbox.spec.ts reads "Reject: ..." then "Approve: ..." in the dialog. Changed for the
  design: the two refusal cases ("candidate 1") read "Approve: Raise the monthly cap to CHF
  250.00" where they read "Confirm: ...?".

- **W8j-pm5-phoneplan (the phone's plan card said nothing of what it writes or costs).** The
  phone's card drew only the view's details, and a plan card has none (the desktop draws the plan
  from the change card), so it showed 'Plan for "Phone check": 2 tasks', "Nothing is written
  until you approve it." and the button. The plan card's reading moved from
  `pages/InboxPage.tsx` to `lib/intake-card.ts` (`intakeCardOf`, `intakeCardTotal`,
  `intakeTotalLine`, `intakeDecisionLine`, `planTaskOf`, `isDecisionDoc`; InboxPage re-exports
  the first four for the cases that import them from there). The phone's `RequestCard`
  (`mobile/screens/InboxScreen.tsx`) renders `PlanOfCard` from it: each task as "title · who ·
  about CHF x" (`m-plan-task`; "you: answer its questions" for the person's, "cost not known"
  without a figure), the total line (`m-plan-total`) and the decision line (`m-plan-decision`).
  The figures are the state service's `planTasks` (state-service.md), the ones the daemon priced
  the card at. The fake state service gives the same (`storedPlanTaskViews` at its
  `chfPerUsd`, 0.80 when unset). Tests: test/mobile-inbox.test.tsx "sk-carried-nc: the phone's
  plan card lists the tasks, their figures, the total and the decision" (at 375 px: two tasks
  about CHF 0.11 and 0.12, "About CHF 0.23 for the 2 tasks.", the decision line, never the
  plan's own guess; and GET /requests/:id's `planTasks`).

- **W8j-fxpw-approvalsraw and W8j-fxfu-approvalscount (the approvals web page showed raw fields
  and counted only the blocking cards).** `apps/approvals-web` drew each card from the raw row:
  the kind ("Approval"), "Blocks work" / "Does not block", "High risk: needs a fresh code", "Why
  it matters: <the agent's why>", the steps with their "[high]" labels under "Context" and the
  stored option values, and its heading and header badge said "Requests (5, 1 blocking)" and "1
  blocking". Root cause: its schema (`src/api/types.ts`, repeated from the runtime's because the
  page cannot import it) had none of the words the state service sends since W8i-mb-phoneraw, so
  they were dropped on parse, and `AppContext` kept `blockingCount`. The schema now carries
  `title`, `body`, `choices`, `reply`, `details`, `openDetails`, `lists` and `needsYouCount`;
  `needsYouOf` and `needsYouWords` are the count and the badge's words ("1 needs you", "5 need
  you"). `screens/Inbox.tsx` renders the card as the phone's does (`choicesOf`, `takesText`,
  buttons with `option-explain`, `choice-confirm` asked once, `input: "text"` sent as `{ choice,
  text }`, Details), drops the kind, blocking and risk badges for one line of what this page does
  before it sends a high-risk answer, says "Needs you (N)" and "Nothing needs you.", and names the
  Updates without the stored type (the phone's amber dot for a warning). `AppContext` keeps
  `needsYouCount` / `reportNeedsYouCount`; the Shell's badge is `needs-you-badge`. The test fake
  words its cards with the daemon's `requestWords` (a relative import of the runtime, test only)
  and sends `needsYouCount`; `wordedCards: false` behaves as a service from before. Tests:
  test/inbox.test.tsx "sk-carried-nc: the page's cards say what the desktop's say" (one case per
  kind of card against `requestWords`) and "sk-carried-nc: the page counts what needs you";
  services/state-api/test/routes.test.ts "the approvals web page's schema reads the service's
  cards with their words and the needs-you count" (the real service's `GET /inbox` through the
  page's schema). Changed for the design: inbox.test.tsx's first three cases (the title and
  Details for "Why it matters" and "Context", "5 need you" / "4 need you" for "1 blocking", and
  free text typed on the decision card, which takes words, since the info card answers with Got
  it). Not done: the page shows no plan card's tasks (`planTasks`), no links and no Continue on
  an Update; the user guide has no section on this page, since nothing issues its link yet.

## The Skills group and the session's skill lines (skills-run, 2026-12-05, [ADR 0124](../decisions/0124-agents-use-skills.md))

`/extensions`' Skills group (`pages/SkillsGroup.tsx`, rendered by `ExtensionsPage.tsx` from
`GET /skills`, `client.skills()`): each project's repository skills under the project's name
(`skills-project[data-project-id]`), each a `skill` row (`data-skill-key`, `data-enabled`) with
its "From this project's repository, read 5 December 14:02" line (`skill-from`: when the
project's list was read, in the person's zone, and "; it cannot be read now" while it cannot,
never a commit id, skills-find W8j-skrv-panelcommit; a fetched skill's says "From
anthropics/skills, version c0ffee1"), the description, an
On / Off switch (`skill-toggle`, `POST /skills/:key/toggle`, `client.toggleSkill`), its "Used in:
<project>: every agent" line (`skill-used-in`, the daemon's words, names never ids), a note of
the files left out because they look like they hold a key (`skill-note`) or why it cannot be used
(`skill-problem`), and **Use in** (`skill-use-in`), an editor (`skill-use-in-editor`) of the
agents (`skill-use-in-agent[data-agent-id]`; for a skill added from elsewhere also the projects)
saved with `PUT /skills/:key/uses` (`skill-use-in-save`, `client.setSkillUses`); a refusal shows
in the row in the daemon's words. The editor names each agent one way, as the cards do ("the
coder", "the writer", "the deployment specialist", then "the project manager", "the chat", "the
critic"; skills-agents W8j-skrun-useinnames, W8j-skrv-labelcase: before, specialists showed
their capitalised ids, "Coder", "Writer marketing", beside "the critic"), and says when an untick
applies under the boxes (`skill-use-in-when`: "An agent you untick stops using this skill from
its next run. Switching the skill off takes it out of every later run and stops further reads at
once; a task already running keeps the text it got when it started.", W8j-skdoc-untickmidrun;
U-109 fixup, ADR 0124 item 57: a task's run gets its skills' text at its start, so the old "...;
switching the skill off stops it at once." was no longer true for a task already running). A Used in line
that names a specialist ends " (not on the cloud runner yet)" (the daemon's words; skills-agents
W8j-skdoc-cloudrunner). A skill added as an extension row gets the same Used in line and
editor under its row (`SkillUse`), and above them its `skill-from` line ("From anthropics/skills,
version c0ffee1", "Added here, version 1.0.0"; skills-find SK-25, found on the bench walk: before,
the row under "Added from elsewhere" said only "vc0ffee1" and the source was nowhere); the row's
header then leaves its `v<version>` out, so the version is said once. The page's "N of M enabled" (`extensions-count`) counts the
repository skills with the extension rows (SK-6), and never one that cannot be used (skills-find,
W8j-skrv-unusablecount): a skill with a problem has no switch (no `skill-toggle`; a skill added
from elsewhere has no `extension-toggle`), only its problem sentence, and is counted as off, a
skill added from elsewhere by its `GET /skills` view rather than its row's switch. A project
whose repository the daemon is still reading when `GET /skills` stops waiting (3 s; the view's
`reading`) is shown under its name with the daemon's line (`skills-reading`: "This project's
skills are still being read from its repository; this list updates when the read ends."), and
"No skills yet" is not said while one is; the `extension.changed` frame the daemon sends when
that read ends makes the page read `GET /skills` again (W8j-win-skfindred: before, such a
project was left out with nothing said, and the page said "No skills yet" until it was opened
again). A project whose read failed with nothing kept (the view's `unreadable`) is shown under
its name with the daemon's line (`skills-unreadable`: "This project's skills cannot be read now:
its repository could not be reached."), and "No skills yet" is not said while one is; the line
goes once a read works (sk-carried-rest, W8j-wf-firstfail: before, such a project was left out
and the page said "No skills yet"; and the reading line promised "the next look at this list
shows them", which a read that then failed did not keep). The fake daemon's `skillsReading`
(project ids) and `skillsUnreadable` (`{projectId, problem}`, the line built by the daemon's
`repoSkillsUnreadableLine`) give such answers. The session page and the Home card's step list
(`lib/session-steps.ts`, `currentFromLog`) take a `task.skill_read` event ("Read the
release-notes skill.") as one of the task's steps, and a `task.skill_note` event (a read the
hooks refused: "release-notes was switched off while this task ran, so it could not be read.";
a skill the run left out) too (skills-run fixup; before, the card said "was not allowed to use
use skill"). Tests: `test/extensions.test.tsx` "Skills
group (U-089, SK-6)" on the fake daemon's `/skills` routes (which use the runtime's
`skills/uses.ts` and `skills/view.ts`), `test/real-daemon-skills.test.ts` "a project's repository
skills" (with "a project whose first read outlasts the list's wait": the host's answer held,
the stream's frame awaited) and "skills-run fixup, SK: a skill read the run may not make is told in the session
log" (the coder's first call held while `client.toggleSkill` switches the skill off or on, or
planted to read a skill the run was not given) and `test/two-installs.test.ts` "skills-run,
wave 8: skills". The drawer's "Skills:" line (`TaskDetailView.skills`) is the daemon's list
read with `task.skills_seen` (F20, ADR 0124 amendment 2026-12-10): a skill fetched for the
task's specialist after the plan is named in it; the route's shape is unchanged, and the
fake's `TaskRow` (`fake-tasks.ts`) carries `skills_seen: null`. Test:
`test/real-daemon-skills.test.ts` "F20: a skill fetched after the plan joins the planned task's
next run" (the plan card, Approve and start, a fetch with Use in, the drawer, Redo and the
session log's "Skills for this run" line; and "fetched while the plan card waits": the card's
"Skills:" line, the drawer and the first run name the late skill, and one the planner was shown
and left out, unticked before Approve and ticked again, stays out of the Redo run). The plan
card's `planTasks[].skills` reads the card's `skills_shown` (the route's shape is unchanged, so
the fake daemon is too).

### Find skills, Remove and Skill updates (skills-find, 2026-12-05, ADR 0124 amendment)

The Skills group's **Find skills** button (`find-skills`) opens `pages/FindSkillsDialog.tsx`
(`find-skills-dialog`). "Sources you trust" (`skill-sources`) lists each source
(`skill-source[data-source-id]`) with its status line (`skill-source-status`: when it was read
or why it cannot be read now) and **Remove** (`skill-source-remove`, `client.removeSkillSource`,
`DELETE /skills/sources/:id`); **Add a source** (`skill-source-address`: owner/name, an https
address of a git repository or a folder on this computer) with "Folder inside (optional)"
(`skill-source-folder`) and **Add** (`skill-source-add`, `client.addSkillSource`,
`POST /skills/sources`). The **Use in** fieldset ticks **All projects** (`find-use-in-all-projects`)
or projects (`find-use-in-project[data-project-id]`) and agents
(`find-use-in-agent[data-agent-id]`); Fetch is refused in the dialog until one project and one
agent are ticked ("Choose at least one project and one agent in Use in."). **Search every
source** (`skill-search`, `client.searchSkills`, `GET /skills/search`) lists results
(`skill-result[data-name][data-source-id]`) with the source, the description, the license
(`skill-result-license`, "Its SKILL.md names no license." when none) and **Fetch** (`skill-fetch`,
`client.fetchSkill`, `POST /skills/fetch`), "Fetched" once it is here, or "Replace the one from
<source>" (`skill-replace`) when the name is taken. The dialog opens with `client.skillSources`,
which reads no source (each shows its last read, or "Not read yet."); a search reads a source
again when its last read is more than an hour old. A daemon refusal shows in the dialog in the
daemon's words.

A fetched skill's extension row has **Remove** (`extension-remove`, then
`extension-remove-confirm`): `client.removeSkill`, `DELETE /skills/:key`. Extensions' URL field
refuses a skill folder's address with the way to fetch it (SK-24, `skillFolderAddressRefusal`).

`pages/UpdatesPage.tsx`'s **Skill updates** block (`skill-updates`) lists `UpdatesView.skills`
(`skill-update`: the skill with its source `skill-update-source`, installed and available
version, the changed files `skill-update-changed`) with **Update** (`skill-update-apply`,
`client.updateSkill`, `POST /skills/:key/update`); "Every fetched skill is on its source's newest
version." when empty. **Check for updates** reads every skill source again first (updates.md).

Tests: `test/extensions.test.tsx` "skills-find, SK-20: the Find skills dialog", "skills-find,
SK-24" and "skills-find, W8j-skrv-panelcommit / W8j-skrv-restartnone" (the fake daemon's
`/skills/sources`, `/skills/search`, `/skills/fetch`, `/skills/updates`, `/skills/:key/update` and
`DELETE /skills/:key`, with `FAKE_SKILL_SOURCES`), `test/updates.test.tsx` "skills-find, SK-22",
and `test/real-daemon-skills.test.ts` "skills-find, SK: ... sources, search, Fetch, updates and
Remove", "... Check for updates lists a fetched skill whose source changed" and "... repository
skills across a restart with the git host down, and a tampered skill name".


## A helper's run in the task drawer (helpers-core, HL-9, 2026-12-07, [ADR 0125](../decisions/0125-specialists-helpers.md))

`TaskDetailView.runs[].kind` gains `helper` (a test changed for the design: the enum was
`work | review`). A helper's run is one a task's run asked (`parent_run_id`); the drawer names it
"coder's helper" (`runWho` in `TaskDrawer.tsx`: the asker's name and "'s helper"), with how it
ended and what it spent, no report and no files of its own (it changes no file of the project).
Before, it read "Review by the critic". The fake daemon's runs take `parentRunId`
(`fake-tasks.ts`) and build the same view. Tests: `tasks.test.tsx` "a helper's run reads as the
coder's helper…" and `real-daemon-helpers.test.ts` (both drawer cases through the real daemon).

The Start dialog and the plan card show one line per specialist that may use helpers
(`helpers` on the start check, `planHelpers` on a plan card's view), when the daemon offers
them and one of the specialist's tasks has room for a helper; `helpers-sentence.test.tsx`. The
fake daemon's `helpersLineNow(specialist, tasks, workUsdMicro)` checks the room as the daemon
does, within the session's work budget (the dialog's typed budget, the project's for a plan
card, the session's own for its scripted helper), with a stand-in for the least first call
(`FAKE_HELPER_FLOOR_USD_MICRO`).

## Helpers the person sees, and the switch (helpers-visible, 2026-12-07, [ADR 0125](../decisions/0125-specialists-helpers.md))

- **Session page.** The four helper events are lines like any other (`text` is the daemon's
  sentence, `helperEventLine`); a helper's finished line carries its own CHF, the asker's end
  line its own run's, so the lines add up to the header's spend with Details off and on. The
  ended line of a helper has "What it returned".
- **Task drawer.** `Helpers` (`TaskDrawer.tsx`) lists `detail.helpers` below "Skills:": who asked
  and the ask, how it ended, what it spent, its checks, the used line and "What it returned". A
  page a helper read says "(read by its helper)" in the pages the review read.
- **Settings, Models.** `ModelSettingsSection.tsx` shows a Helpers column where the install
  offers helpers: "Helpers: On", "Helpers: Off" (a switch for a measured specialist, running
  `model.settings.set` with field `helpers`, one Changes row) or "Helpers: Off until measured"
  (no switch).
- **Fake daemon.** `fake-daemon.ts` and `fake-tasks.ts` build the same views from the daemon's
  own leaves (`helpers/entry.ts`, `helpers/event-line.ts`, `helpersSwitchedOn`).

Tests: `helpers-visible.test.tsx`, `settings-helpers.test.tsx` (the Settings walk, run on the
Linux and Windows CI jobs), `tasks.test.tsx` "a page the run's helper read says so",
`real-daemon-helpers-visible.test.ts` and `real-daemon-helpers.test.ts` (with a repository
project). fixup2 of helpers-visible (item C): "a helper stopped by this month's cap" lowers the
month's cap through the client's `budget.set` while the helper's first call is answered and
moves the app's clock a minute on (`SteppedClock`, the caps are read once a minute); the
helper's line and the drawer then say "this month's cap of CHF 0.01", the CHF `GET /me` shows.
Item H: the Settings case also reads the switch's sentence, switches the coder on again and
undoes it through the client ("Undone: the helpers switch of the coder specialist for Alice is
back to off."), and sends the tester's switch, refused in words with Settings still reading
"Helpers: Off until measured"; "a coder that asks a fifth helper" (`FORERUNNER_BENCH_HELPER_ASKS=5`)
has four helpers run and the fifth refused with "... a run may have at most four helpers; it goes
on without one." Both fail with 1ca8358c's two sources put back. Item E:
`real-daemon-helpers.test.ts` "helpers on by default, a coder that keeps asking under a task
budget" composes with no helpers choice (the default) and reads, for a coder task of USD 0.04
whose coder asks up to nine times: the task's and the session's budgets never passed; each helper's
cap (its `helper.started` line) at most a quarter of what its parent's run had left (the run's
`budget_line` and `model_call_end` events on `rt.events`, the helpers' rows) and its spend within
it; the parent with its helpers at or below its wrap-up line at each helper's end, so the reserve
is whole; the person's no-room line once, after the last helper; the lines adding up to the
header (`moneyAddsUp`). It fails with `HELPER_SHARE` at 0.5 ("helper 1: expected 16890 to be
less than or equal to 8445") and without the share-below-one-call refusal (a third helper
starts on a cap below one call). At USD 0.04 the wrap-up line never decides a helper's room (its
share is smaller each time), so it passes with that guard removed; fixup3 of helpers-visible
(item E) adds two cases there. "a coder that asks for a helper close to its wrap-up line" runs a
`FORERUNNER_BENCH_LONG` coder (one part of its file per call) at task budgets of USD 0.29 and
USD 0.30 and steers the stand-in to ask once, at the first call after which a quarter of what its
run has left would reach past its line (`w.bench.helper` set from the run's `budget_line` and
`model_call_end` events, read before each coder call): at USD 0.29 the helper starts with exactly
what is left below the line as its cap (and its line says that cap in CHF), at USD 0.30 that is
less than one helper call and the ask is refused with "your run is close to its wrap-up line";
each time the parent with its helper reaches its wrap-up with the reserve whole and the lines add
up. With `HelperRuns.room`'s `belowLine` replaced by infinity it fails ("USD 0.29: expected 13736
to be 9006"; USD 0.30 alone: "expected 13089 to be 4419", the helper started on its share), and
without the close-to-line refusal it fails on the reason the coder was told. "a coder task with a
budget whose coder has a helper and finishes" (USD 0.04, one ask): the review runs inside the
task's budget, and the task's figure is the coder's run, the helper's run and the critic's review
together, at or below the budget, as the drawer's rows and the session's spend say; it fails when
the review's calls are not booked to the task ("expected 25849 to be 34516"). Item D: "a page the researcher's helper read" serves a page on
127.0.0.1, runs a researcher task naming it with `FORERUNNER_BENCH_HELPER` on its title, and
reads `GET /tasks/:id` through the client: the work run's `webSources` hold the page twice, the
helper's read with `byHelper: true` and the researcher's own without, no page text, and the
drawer's Helpers section names the researcher's helper. It fails with the executor's `"helper"`
mark dropped from the helper's `withWebSourceLog` and with `runWebSources`' `byHelper` dropped.
`real-daemon-session-log-money.test.ts`'s rounding case runs on
the default again (its usages re-sized; it asserts every coder call was offered `ask_helper`).

## A run's start line says the least it keeps (F7, U-103, 2026-12-13, [ADR 0112](../decisions/0112-a-budget-stop-is-a-clean-pause.md))

The daemon's session log now says a run keeps "at least" its first reserve, because the reserve
grows with the run's context (ADR 0112's amendment of 2026-12-13): "This run may spend CHF 2.00:
before a step that could take it past CHF 1.60 it is told to wrap up, keeping at least CHF 0.40
to finish." The UI shows the daemon's line as it is; no route's shape changed, so the fake daemon
is as it was. The tests that pin the line read the new words: `real-daemon-budgets.test.ts`
(the start line, and the outer form "... it is told to wrap up before a step could pass CHF ...,
keeping at least CHF ... to finish."), `real-daemon-core.test.ts` and the gone computer's
fixture in `gone-words.test.tsx`. The wrap-up line may end ", keeping CHF 0.15 to finish." when
the reserve grew past the first one.
Two real-daemon cases move with it: `real-daemon-helpers.test.ts`'s coder task that has a helper
and finishes now has USD 0.045 (at USD 0.04 its coder heard the wrap-up before its last step:
17,235 spent and a step of 8,280 pass the line at 23,440, below the old one at 25,708), and in
`two-installs-feed-tail.test.ts` Ada's long guide pauses after 5 parts, not 6 (21,297 spent and
a step of 8,274 pass the line at 28,452, below the old one at 30,482).

## What the chat says about merges, a paused task and a changed criterion (U-105, 2026-12-13, [ADR 0114](../decisions/0114-chat-answers-from-now-looks-up-and-thinks-longer.md), [ADR 0030](../decisions/0030-command-registry-confirmation-and-undo.md))

No screen changed: the chat page already hides Make this a task and the zero estimate under a
reply that carries a read-back, so the daemon's new Resume read-back for 'go on with "X"' on a
task the person paused (runtime.md, "A paused task gone on with") shows as the question with
Yes and No. The fake daemon says what the daemon says now:
- **POST /chat:** 'go on with "X"', 'carry on with "X"' or 'continue with "X"' at the end of a
  line, on a task of the conversation's project that is Paused by you (`needs_human`) with that
  title, answers `Resume "X"? It is ready again. It runs at your next Start.` as the read-back
  (`commands: ["task.resume"]`, a zero estimate). The Yes makes the task Ready, drops it from
  `pausedByPerson`, writes the change row and answers `"X" is ready again. It runs at your next
  Start.` with its Undo (`pendingConfirmation.resumeTaskId`). It reads only a quoted title; the
  daemon also reads unquoted words and the clauses before (`goOnTaskOf`). Join review: "now",
  "then", "please", "again", "for me", "thanks", "thank you" or "as planned" after the title
  are read too, with or without a comma before them ('go on with "X", thanks'), as the daemon's
  `GO_ON_TAIL_RE`. Two things are left to the fake's stand-in model and covered through the
  real daemon only (`test/real-daemon-tasks.test.ts`, "U-105 (F13), join review"): the answer
  when the words fit two or more paused tasks ('2 paused tasks match "…": "…" and "…". Say more
  of the title, …'), and the Resume read-back after the claim guard (a 'go on' line the parser
  leaves to the model, whose answer claims or asks a change in words; never after "go ahead" or
  "proceed" with words that only point, which answer the model's own proposal). The fake's chat
  reads only quoted titles and has no claim guard. The '2 paused tasks match' answer carries no
  read-back, so the chat page shows Make this a task under its line, as under a task command's
  refusal ('2 tasks match …'); hiding it there would need a new reply field, so it was left as
  it is (second round of the join review).
- **PUT /tasks/:id:** the done line quotes what changed, as the daemon's task.update does
  (`fakeSaidQuote`, `fakeCriteriaWords`): 'what done looks like to "…"', 'a new criterion "…"',
  'the criterion "<old>" to "<new>"', 'the criterion "…" removed', '3 new criteria: "…", "…" and
  1 more', "the order of the criteria". Before, it said "what done looks like" and "the
  criteria", as the daemon did. Review fix-up: a criterion changed in place or a new outcome too
  long to quote whole is quoted from where it changes, with "…" in front (`fakeChangeFrom`,
  `fakeWindowQuote`, `fakeOutcomeQuote`, as the daemon's `changeFrom`, `windowQuote` and
  `outcomeQuote`); `test/fake-drift-w8i.test.tsx` "U-105 (F6), review" checks the real
  month-filter criterion and outcome against the words of its real-daemon twin. Join review: a
  new outcome that drops old words adds ', removing "…"' (`fakeDroppedWords`, as the daemon's
  `droppedWords`: the old words between those the two share at their start and end, cut at 60
  characters) and is said last, after the criteria's words; nothing is said as removed when
  every one of those words is still in the new outcome (words that only moved).
The chat's facts about the docs pull requests (F15) are on no screen; the header's docs count
already drops at once in the fake daemon after Merge (its row turns `merging`), as the daemon's
now does. Tests: `test/chat.test.tsx` "U-105 (F13)" (the question with Yes and no Make this a
task, then Yes and the row Ready) and "U-105 (F13), join review" (the same line with ', thanks');
`test/fake-drift-w8i.test.tsx` "U-105 (F6), review" (the fake's words, words that only move
included); `test/real-daemon-tasks.test.ts` "U-105 (F13)" and "U-105 (F6)", and
`test/real-daemon-merge.test.ts` "U-105 (F15)" through the composed daemon.

## F18 round 3 (U-107, 2026-12-14): a clashing docs pull request, and the words of Reject

- **The Overview's docs row.** Forerunner's own docs pull request that GitHub reports as
  conflicting with main carries, from `GET /projects/:id/pull-requests`, the sentence "#N clashes
  with main: Merge rebuilds Forerunner's docs on the current main and merges them." beside its
  Merge (`pr-merge-sentence`; no new field). Merge answers "Rebuilt #N on main; merging it." and
  merges as before; one left with nothing to add is closed by the press, refused with "Closed #N:
  main already has everything it added." (shown in `merge-error`) and its row goes. The words are
  in `packages/runtime/src/daemon/docs-rebuild-words.ts`, which the fake daemon imports. The fake
  daemon's `pullRequestDocsRebuild` (by `<project id>#<number>`, `rebuilt` or `closed`, a test
  sets it) plays the press; tests `project-overview.test.tsx` "F18 (U-107)" (two cases) and the
  real daemon's `real-daemon-merge.test.ts` "F18 (U-107)" (the person's doc on main, the row,
  the press, the merge, the person's doc kept).
- **Reject.** The plan card's Reject explains what a rejection still writes (the daemon's
  `request-words.ts`; the phone's Inbox shows the same `explain`): on a repository "Nothing from
  this plan is written. Forerunner opens a pull request with any standard docs the repository
  lacks. You can draft a new plan later from the project page.". The project page's plan banner
  (`IntakeBanner`) and Home's status line read "You rejected the plan. Nothing from it was
  written." (before, "Nothing was written.", which a rejection's docs pull request made untrue).
  Tests that pin the words: `inbox.test.tsx`, `home.test.tsx`, `project.test.tsx`,
  `real-daemon-tasks.test.ts`.
- **Round 4 (2026-12-14).** The row's sentence is now "#N clashes with main: Merge rebuilds
  Forerunner's docs on the current main and merges them, or closes #N if nothing is left to
  add.", and a row left after a press (its checks were running) says it too once main moves.
  A press that closes the docs pull request answers `state: "closed"` (a new value of
  `PullRequestMergeAnswer.state`), which `SummaryTab` shows as the status line a Close shows
  (`pr-close-answer`), not as an error: "Closed #N: main already has everything it added.", or
  "Closed #N: main has the rest, and docs/testing.md is left to the task that writes it." when a
  doc it added is left to an open task. The fake daemon's `closed` rebuild answers the same; test
  `project-overview.test.tsx` "F18 (U-107)"; the real daemon's cases are
  `real-daemon-merge.test.ts` "F18 round 4 (U-107)" (the UI's client reads the closed answer)
  and `packages/runtime/test/intake-docs-own-head.test.ts` ("what a closed docs pull request and
  its press say"). The phone reads no pull request view or merge answer.
- **Round 5 (2026-12-14).** When GitHub shows the clash only at the merge itself, the press
  answers "Merging #N as it is on GitHub now." first. If the rebuild in the background then
  finds nothing left to add, the pull request is closed. `GET /projects/:id/pull-requests`
  now carries `closed` (`[{ number, sentence }]`, absent when none). `pressedOutcome` in
  `SummaryTab` says that sentence, "Closed #5: main already has everything it added.", instead
  of "Merged #5." once the row has gone. Before, it read the row's going as a merge. The fake
  daemon's `closed_later` rebuild (`pullRequestDocsRebuild`) plays it through
  `pullRequestsClosed`. Test: `project-overview.test.tsx` "a docs pull request the Merge's
  background closes reads as closed, not merged". The real daemon's case is
  `real-daemon-merge.test.ts` "F18 round 5 (U-107)". A docs row whose Merge found a check still
  running now says "#5 was not merged: its checks were still running. Press Merge again once
  they pass." (the daemon's words, shown as the row's sentence; round 6: it said "#5's checks
  are still running: ...", which the row kept after the check had passed or failed). The UI's
  client reads it in `real-daemon-merge.test.ts` "F18 round 6 (U-107)", also after the check has
  passed, and the next Merge merges it. The fake daemon carries these words too: its
  `waiting_checks` outcome (`pullRequestMergeOutcome`) leaves a docs or take-out row
  `left_to_you` with this sentence and its Merge, as the daemon's press does (the join, J2;
  before, it gave such a row a task's "#5 merges when its checks pass." and no Merge). Test:
  `project-overview.test.tsx` "F18 (U-107), the join", for a docs and a take-out row. The phone
  reads neither.

## Four rough edges on the main screens (U-111, 2026-12-14, [ADR 0102](../decisions/0102-core-experience-round-decisions.md), [ADR 0112](../decisions/0112-a-budget-stop-is-a-clean-pause.md))

- **A waiting plan shows once.** `IntakeBanner`'s pending branch links **Open the plan** to the
  plan's card (`/inbox#card-<requestId>` from `GET /projects/:id/intake`; `/inbox` when the
  daemon names none). `ProjectPage` keeps the intake view it reads and passes the card's id to
  `SummaryTab` (`planCardId`, only while the state is `pending` and the project is open);
  `needsYouCards` (exported from `SummaryTab.tsx`) leaves that card out of the Overview's Needs
  you. Home's Needs you is unchanged. Tests: `project-overview.test.tsx` "U-111: the Overview a
  new project opens on", `project.test.tsx` (the banner's link), and the real daemon's
  `real-daemon-tasks.test.ts` "U-111 (W8j-lce-plan-answer)" (the intake route names the card the
  Inbox lists, and `needsYouCards` leaves it out).
- **The folder by its name.** `FolderPath` takes an optional `name` (shown in place of the path,
  with the path as its `title`; Copy path and Open folder use the path; a refused clipboard shows
  the path to select). `folderNameOf(card, path)` (in `FolderPath.tsx`) gives the linked folder's
  own name when the path is the project's `repos[0]`, else "<project name>'s folder". The
  Overview's Your files and the Files tab (only for a project without a repository; the tab reads
  the store's project card) pass it; a repository's copy, a task's folder, the preview folder and
  Local only keep their paths. Tests: `project-overview.test.tsx` "U-111" and "names the folder".
  The installed-app window check (`scripts/desktop-window-check.mjs`, "Open folder hands the
  project's folder to the file manager") reads the path from the name's `title`; so does the
  bench's smoke journey (`scripts/bench/journeys/smoke.cjs`, `overviewFolder` in
  `smoke-checks.cjs`), which also checks that the name is "Quote page's folder" (it compared
  the visible text with the path, so it failed once the screen was right).
- **Open Settings on a row paused at an outer limit.** `TaskActionKey` gains `open_settings`
  ("Open Settings": "Opens Settings, where you raise the limit that paused it."). `actionsFor`
  offers `["open_settings", "edit", "cancel"]` (the row hides Edit) when the daemon's
  `display.blocker` is a `budget` card with `settings` set; `TasksTab` navigates there. A budget
  card without `settings` (the task's own budget, the question after a pause that got no
  further) keeps Answer. The fake daemon's task displays come from the runtime's `taskDisplay`, so
  it carries `settings` with no change of its own. Tests: `tasks.test.tsx` "U-111: a task paused
  at a limit no answer lifts", and `real-daemon-budgets.test.ts` "a task paused at this month's
  cap offers Open Settings, not Answer (U-111)".
- **The phone.** No phone screen shows the Tasks rows, the Overview, the plan banner or the
  folder; its Inbox lists the plan card once, as before. The stop line (runtime.md, U-111) reaches
  the phone's Session screen as event text through the state service, unchanged in form.

## No copy for names Windows cannot hold (U-110, W8j-wf-wincopy, 2026-12-14, [ADR 0113](../decisions/0113-the-copy-follows-every-merge-and-local-only.md))

The Files tab's `repositoryLine` (`FilesTab.tsx`) reads `copy.stopped.reason`. A copy never made
because the repository holds names this computer cannot hold (`reason: "names"` with
`updatedAt: null`) shows the daemon's `line` alone: 'Windows cannot hold CON.txt, a:b.txt and
what?.md from org/atlas, so this computer makes no copy of it: rename them in the repository, then
try again. Windows refuses ...' (before: "This computer's copy of org/atlas." over an empty tree,
with no word of why). A copy that exists and stopped following for such names keeps R-copystuck's
form ("... has not followed merges since 14:05. Windows cannot hold a:b.txt: rename it in the
repository and the copy follows again. ..."). The fake daemon's copies accept `"names"`
(`apps/ui/test/fake-daemon.ts`). Tests: `project-overview.test.tsx` "no copy because the repository
holds names Windows cannot hold" and the real daemon's `real-daemon-wincopy.test.ts`. A task on
such a repository reads its "could not run" card and log line (runtime.md, U-110); the plan card's
added waits read as any "after" (`intakeCardOf`, desktop and phone), and a check the plan check
changed (a wait that would make a loop: '... (index.html comes from the task "..." and may not be
there yet)', review of U-110) reads as any criterion. The phone reads no copy line;
its Inbox and plan card read the same fields as before, so nothing changed there.

## Ready tasks that wait at an 80% line (U-116, R0-16, 2026-12-21, [ADR 0112](../decisions/0112-a-budget-stop-is-a-clean-pause.md))

Past 80% of this month's cap or the project's budget no new task starts (runtime.md, U-116), so
the daemon gives a ready task the display key `cap` ("Waits: this month's cap is past 80%", tone
`warn`, the detail "No new task starts past 80% of this month's cap of CHF 1.00: raise it in
Settings, or wait for next month.", blocker kind `limit` with `settings`: `/settings`, or
`/settings#other-settings` for the project's budget). The UI reads it as any display:

- `actionsFor` (`lib/task-actions.ts`) gives `cap` `["open_settings", "pause", "edit",
  "dependencies", "cancel"]` (the row hides Edit and Dependencies, as for every key), and
  `actionExplain` says "Opens Settings, where you raise the limit it waits for." for Open Settings
  on such a row (a pause at a limit keeps "... the limit that paused it."). `TasksTab` navigates
  to the blocker's `settings` as for U-111's pause.
- The status filter lists "Waiting at 80% of a limit" from the daemon's `TASK_DISPLAY_FILTERS`,
  and the project's status line ("1 task waits: this month's cap is past 80%", with Open
  Settings) comes from `project-status.ts` with no UI change.
- The fake daemon's tasks go through the runtime's `taskDisplay`; `FakeTaskMeta.moneyLines`
  (`test/fake-tasks.ts`, a map of project id to `{ level, capChfMicro }`) sets the
  `moneyLine` the real daemon reads from its caps, empty by default.
- The phone shows no Tasks rows. A session that ended there shows its result (with "No new task
  started past 80% ...") and its log line as event text, and the state service sends the
  normal "Budget warning" (state-service.md, U-116).

Tests: `tasks.test.tsx` "U-116: ready tasks wait past 80% of a limit" (the row, Open Settings
first and its explanation, the drawer's detail, the project's status line without "Start" or
"Ready", the click to Settings, the filter) and `real-daemon-budgets.test.ts` "at 80% of the
monthly cap or the project's budget no new task starts (U-116)".
