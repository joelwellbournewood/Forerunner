# Commands

Package: `packages/commands` (`@forerunner/commands`). Spec module Q (natural-language
control) entirely, module J autonomy levels as a command (J.6 to J.10, partially), module I caps
as `budget.set` ("raise a budget within the hard ceiling" is medium, "raise the monthly hard
ceiling" is high), module R remote control and biometric confirmation (R.4, R.5, R.7,
partially), the supporting tables `command` and `change_log` of the data model, and the phase 5
gate "every settings change can be made by voice, chat or the UI, and each produces the same
change log entry". ADR 0030 records the decisions the spec left open.

## Purpose

Anything you can do in the app you can also say, and both routes run the same typed command.
This package is that one command registry: nineteen commands with zod parameters, a risk level,
a scope and an undo; the change card shown (and spoken) before any change; the confirmation
policy by risk (low acts, medium needs a yes, high needs a paired device, biometric on a phone);
the executor that writes every change to `change_log`, posts the plain sentence to the activity
log and the project chat, reverts temporary changes on the clock and offers a one-click undo;
and the intent parser that turns English and German phrases into commands, asks one short
question when something is unclear, and refuses text that is data. Limits are enforced in code:
a conversation change goes through the same `budget.set` as the settings screen, an agent cannot
raise its own limits without a human, and text from pages, files or email is never a request.

## How it works

### The registry (`src/registry.ts`, `src/types.ts`)

`CommandDef<P>` is the unit:

```
{ name: "budget.set", description, params: z.ZodType<P>,
  risk: Risk | (params, ctx) => Risk,     maxRisk?: Risk (for a dynamic risk),
  scope: "session" | "project" | "global" | (params) => scope,
  reversible: boolean, undoStrategy: string, actionClass?: ActionClass, limit?: boolean,
  plan?(params, ctx) -> ChangeCard,  run(params, ctx) -> CommandOutcome,
  undo?(params, before, after, ctx) }
```

`CommandContext` carries the actor (`{kind: "human" | "agent", id}`), the human the change is
for, the principal agent, the active project, the store, the Clock, the ports (session start,
kill switch, pause/resume, the CHF rate, the "costly session" threshold, who shares a project,
lesson memory, the specialist approval gate, the docs hook `projectCreated` that
`project.create` awaits after its insert so the daemon scaffolds the standard doc set, spec
G.5; a hook that throws is logged and never fails the creation),
the source (`ui | chat | voice | email | api | palette`), the words used, the time zone, the
requesting device and the conversation session that receives the activity event. Who the
actor is depends on the caller: the runtime's routes, the palette, the phone and email
commands act as the human; the model path (`CommandLoop.tools()` in `packages/runtime`)
passes the principal agent as actor with the human as `humanId`, so a command the model
decides to call is recorded with `author_agent` and no `author_human` and the `limit` rule
below applies to it (`packages/runtime/test/security-command-actor.test.ts`).

`CommandRegistry.register/get/mustGet/list/names/validate/schemaJson/persist`. `persist(store)`
upserts every definition into the `command` table by name (`CommandRepo.register`), so a
restart is idempotent; the row carries the JSON schema (`z.toJSONSchema`), the static or
maximum risk and the undo strategy. `toToolSpecs(registry, binding)` makes one runtime
`ToolSpec` per command for the conversation agent: the tool name is the command name with
dots replaced by underscores (`budget_set`), the schema is the command's, the action class is
`actionClass` or derived from the risk (low `routine_reversible`, medium `non_routine`, high
`permission_change`), and `execute` calls `binding.execute` (the executor) with a context from
`binding.ctxFor(toolCtx, command)`. A pending confirmation comes back to the model as text to
read out: "Needs confirmation. The person is asked: <the card's one-line read-back>", with no
pending id (phase E: the model repeated ids to the person, live walk 2 #10). The conversation
agent's own tools are replaced by these in the daemon wiring step. A refusal goes back as
"Refused: <reason>" with is_error, except a set to the value already in force (the refusal's
`details.unchanged`, `ToolOutcome.unchanged`): that is "Nothing to change: <what> is already
<value>." (`nothingToChange`), not an error (l4-chat-answers, run L4, 2026-11-22, L4-chat-112:
live check 4's chat set the same rule twice and told the person "the second call was refused").

| Command | Scope | Risk | Reversible | Writes |
| --- | --- | --- | --- | --- |
| `project.switch` | global | low | yes | `human.notify_prefs.active_project`, `project_history` (last 10; "go back": the latest project left that is still there, never a removed one; the project left is moved to the end of the history, `historyAfterSwitch`, so "go back" returns to it also when it was in the history before; its Undo is refused when the project it would make active again was removed, `undoBlocked`: "the project X was removed", W15-36) |
| `project.create` | global | low | yes (archive) | `project` row, active project; `ports.projectCreated` (the daemon's G.5 scaffold of the standard doc set, in the background; runtime.md "Project docs"); W15-36: with `ports.createProject` (given for one call by `POST /projects` with `switch: true`, the New project dialog) the row is the route's own creation (brief, plan from the brief or doc set) and `projectCreated` is not called; a name another project has is refused as the dashboard says it, 'There is already a project called "X". Pick another name.'; with `switch` the project left goes on `project_history` as with `project.switch`, so "go back" returns to it (before and after carry the history). Its Undo (W15-36): archives the project and frees its name, renaming it "X (removed)" ("X (removed 2)", … when taken; the name it had in `settings.removed_name`, `removedProjectName`), withdraws its open cards, takes it out of the history and, when it is the active project, makes the previous one active again (another project made active since stays active); the removed project's other rows are not undoable (`undoBlockedReason`: "the project X was removed"). W15B-02: the Undo is refused while a session of the project runs (running, paused or planned; the intake's planning call and the chat's own row do not count), `undoBlocked`: "a session of X is running. Stop it first" (Changes: "Cannot be undone now: a session of X is running. Stop it first."); for a session told "Stop after this task" (status paused) "a session of X is stopping after its task. Stop it now, or wait for it to end", for one about to start "a session of X is starting. Stop it first" (the review of fix/w15-tail: each state in true words). `removedProjectRefusal(project)` (exported) is the one sentence anything that would start work on a removed project is refused with: 'The project "X" was removed, so nothing of it runs.' (X the name it had); the runtime's starts, the intake and the chat's `session.start` (through `ports.startBlocked`) use it |
| `task.create` | project | low | yes (cancel) | `task` row, **ready** unless `status: draft` is asked for (design §3.9: a draft is planned by no session, so a task made by chat or the app waited silently); `risk_tier` left out takes the project's default through the runtime's `defaultRiskTier` (0 in small-project mode, else 1; spec B.6, ADR 0051), then `riskTierFor(specialist, tier)`: a deploy or a migration (`SIGNOFF_SPECIALISTS`, ADR 0104 decision 4) is stored at the full review at least, a light review asked for included (phase C leftover C-2: before, such a task was stored at the light review, its row read "Light review" and its run used the process sandbox); `priority` is `low`, `medium` (default) or `high` (`TaskPrioritySchema` from `@forerunner/runtime/priority`; an old number is read as its level), stored as the level's number; `depends_on` (ids or titles, checked by `TaskRepo.checkDependencies`), `budget_usd_micro`, `specialist` (a specialist, or `person` for a task only the person can answer) and `milestone_id`. The daemon's `POST /projects/:id/tasks` runs it, so New task is in Changes with its Undo. Sentence: "Added "X" to Atlas, high priority." (U-041) |
| `task.transition` | project | low; `done`/`cancelled` medium | yes (the status before) | `task.status` through `TaskRepo.transition`; the API route and agents use it, the Tasks tab sends the actions below; a move the status no longer allows (the task finished between the read-back and the yes) is refused in words, `assertMove`: '"X" is already done; nothing changed.', never "task: illegal transition done -> cancelled"; the chat's read-back of a cancel says what Yes does to a task whose run is going: 'Cancel "X"? Drops it. Its run stops and its changes are removed; Undo restores them unless the files changed.' (a task with a pull request: 'Its run stops now; #7 stays open on GitHub: close it there if you do not want it.', its number from the task, L3-github-10; a paused task: its work so far is set aside; a project linked to the person's own folder: what it wrote stays; a task left in review with no review running is only dropped; phase C leftover C-38, L-7, W6-7, C-37, `moveAsk` below) |
| `task.pause` | project | low | yes (ready again) | ready → `needs_human` recorded as the person's own (`author_human`), the reason "Paused by you"; on a running task it is Stop: the run is stopped (`ports.stopTask`, and the daemon's route) and the task paused, "Stopped by you". The project does not count it as "needs you" (design §2) |
| `task.resume` | project | low | yes (paused again) | `needs_human` → ready, "Resumed by you"; `without_answers: true` is the Tasks tab's Go ahead without: the task's open Inbox cards are withdrawn and a note tells the specialist the person went ahead without answering; refused for a task only the person can do; its undo opens the cards again |
| `task.reopen` | project | low | yes (cancelled or done again) | Reopen (cancelled → ready) and Redo (done → ready, the person's note says what to fix) through `TaskRepo.reopen`, which takes `cancelled` and `done` (U-080); Redo is refused in words while the task's take-out pull request is open (R-pin, `redoWhileTakingOutSentence` in `daemon/take-out-words.ts`); W15-04: Redo of a done task answers its open merge card (a conflict notice, a rebuild card; `MERGE_CARD_KEY`) as the card's own Redo does, in the same transaction: the card is withdrawn with `redoneMergeCard`'s mark (`outcome: "redone"`, `redo_from_base`), so the next run starts the branch from main and no rebase-conflict card follows (live check 2, F3: a second card beside the notice); it starts no session (the Tasks-row owner question). The cards are withdrawn inside `personMove` (`redoMergeCards`), so they are in the change's `after.withdrawn_requests` with what each held where the mark goes (`after.redone_cards`, `redoMarkOf`), and the line says it ("Reopened "X" to redo it from main: … Its card in the Inbox was withdrawn.", `moveSentence`'s `fromMain`); its Undo opens them again without the mark (`notRedoneMergeCard`) and says "…; its card is back in the Inbox." (fix-up of the review: the Undo left the notice withdrawn for good, and the conflict notice is said once) |
| `task.update` | project | low | yes (the fields as they were, while nothing changed them since) | Edit: title, outcome, criteria, priority, review level (`risk_tier`, in words by `reviewLevelWords`: a stored 0 reads "Light review", ADR 0104), budget, specialist, through `TaskRepo.edit` (an edit that hands a task to a deploy or a migration, or lowers one of theirs, stores the full review at least, `riskTierFor`, C-2), refused while the task runs or is being reviewed and once it is done or cancelled ("Redo it first") |
| `task.dependencies` | project | low | yes (what it waited for, while unchanged since) | what a task waits for (ids or titles), through `TaskRepo.setDependencies` (a cancelled task, the task itself or a cycle is refused with the titles); the daemon's `POST /tasks/:id/dependencies` runs it, so the change is in Changes (it bypassed the change log before). `depends_on` is the whole list; `add` (chat's "make X wait for Y") adds to what it waits for now and never drops one. l4-chat-depth (L4-chat-207, ADR 0118 point 3): its sentence says when a ready task runs: still waiting, after what (`afterDependenciesLine`: "It runs after it is done, at your next Start.", the undone ones by name when some named are done, "in this session if budget is left, else your next Start" while one runs, read-only from `previewWork`); runnable by this change (its last undone dependency removed), it is prepared (`withNextLine`: it joins a running session if it fits, else "It runs at your next Start."); already runnable, `previewWork`'s line; a paused, draft or done task gets no line |
| `budget.set` | session / project / global (month) | medium within the ceiling, high above it or raising the ceiling | yes | see below; a project budget or monthly cap written asks `ports.limitChanged` (l4-starts-sessions, L4-money-204) to wake the tasks paused at it at once, and its line goes before the sentence's Undo ("... to CHF 5.00. 1 paused task is ready again: it runs at your next Start. Undo."); 0 on a project is no budget ("Set the project budget for X from CHF 3 to no budget: only the monthly cap limits its spending.", ask "Remove the project budget for X? ..."), 0 on the month or a session is refused with why (`ZERO_REFUSED`, the parameters' issue; later #43, polish-screens; the monthly cap's 0 is an open owner question, built as recommended: refused) |
| `autonomy.set` | project | one step medium, more high, same level low | yes | `project.autonomy_level` |
| `session.start` | session | medium above the costly threshold (USD 2), else low | yes (stop that start's session; `after.start_id` names the start) | ports or a `remote_command` row; refused with `ports.startBlocked`'s sentence when a start would do nothing (design §3.6: Stop all is on, Claude is not connected, nothing can run, the plan from the brief waits for approval), in `plan` (so the chat says why at once, with no Yes/No card for a start that cannot happen) and again in `run` (the state may change while a card waits); the sentence says what happened: "Started a session on X (up to CHF 5.00)." (l4-chat-depth, L4-chat-210: the budget with two decimals, `chfExact`, in the read-back, the sentence and the card's value), "... starts after the one running now ...", "... starts when your quiet hours end ...", "Sent a start for X to your PC ..." |
| `session.stop` | session / global | low | no | ports.kill or a `remote_command` row. Scope `agent` (a chat "stop", the default) is Stop now of the agent's running work sessions, one `kill({ sessionId })` each, which freezes nothing (design §3.7, §4.9: before, it stopped the agent's scope and froze it until Allow sessions again); `session` one named session; `all` is Stop all ("No session starts until you say "resume" or press Allow sessions again."). No run or process counts in the sentence |
| `session.pause` | session | low | yes (resume) | Stop after this task: ports or `session.status`; "The session on X stops after the task it is on." |
| `session.resume` | global | low | no | Allow sessions again (design §3.1): `ports.allowSessions` lifts Stop all and answers whether it was on; starts nothing ("Say "start a session" to continue where it stopped.") |
| `capability.grant` | global | high | yes | `extension.permissions`, `enabled` |
| `settings.set` | by key | by key (`SETTING_SPECS`) | yes | project settings/columns or human prefs/columns; a key with an `effect` (`small_project_mode`, spec B.6; `fast_mode`, spec D.20; the monthly jobs' `calibration`, global in `human.notify_prefs`, and `handover`, per project, ADR 0060; `speed_quality_offset`, spec D.16; `model_watch`, global in `human.notify_prefs`, `{ run_evals?, allow_process_sandbox? }`, strict, both default off, ADR 0089: whether the weekly model watch runs its paid eval sets without asking and whether eval commands may use the process stand-in; medium risk, but high with `allow_process_sandbox: true` through `SettingSpec.riskFor` / `settingRisk`, so the device confirms) says what changes in the card's new value and the sentence, both ways; `voice_alerts` (global, low, boolean) is the voice notification channel's switch in `human.notify_prefs` (ADR 0063); `critic_ceiling` (per project, medium) takes a rung of the ladder (`haiku`, `sonnet`, `opus`, `fable`; anything else is refused, U-060) and is the Settings control "Highest model"; `quiet_hours` takes `null` to turn quiet hours off; `billing_order` (global in `human.notify_prefs`, low, U-078, ADR 0100) is the person's order of their Claude credentials, a list of distinct kinds (`subscription`, `api_key`, `plan_credits`) or `null` for the defaults, which the billing router reads at every pick; `SettingSpec.display` words it in the card and the change log ("the API key, then the Claude subscription"), never as JSON; `status_issue` (per project, low, w8-status-write, ADR 0122; `STATUS_ISSUE_SETTING` from `@forerunner/runtime/loop/status-board-words`) is "Status issue on GitHub": on unless false (`statusIssuePolicy`); off, this install writes no status issue or comment for the project and its status stays in the app; `narrows` lets false apply at once; its effect is `STATUS_ISSUE_EFFECT` both ways ("this Forerunner writes no status issue or comment for the project; its status stays in the app (Docs, Status)" / "this Forerunner keeps its own comment on the project's pinned status issue on GitHub, with no costs"); a together project has it too (W8-write-6). The status pull request's `status_pull_request` went with it (amendment 2): `settings.set status_pull_request` is an unknown key now, and a value an earlier version stored changes nothing; `merge_mode` (per project, medium, merge-in-app, the owner's decision of 2026-11-02, ADR 0111 amended) is "Who merges accepted work": `you` (the default, "You press Merge": each accepted task's pull request waits for the person's Merge in the app) or `after_review` ("Merge automatically after review"); `narrows` lets `you` apply at once and asks a yes for `after_review`, whose effect says that merges show under the person's GitHub name, a comment on a merged pull request starts nothing, and on a repository whose main goes online by itself every accepted task goes live (`mergeModeEffect` in `@forerunner/runtime/loop/merge-mode`); `mid_session_limit` (global in `human.notify_prefs`, medium, U-078, ADR 0100 amended 2026-11-03) is "When my first choice runs out mid-session": `wait` (the default: a task whose first credential reached its usage limit waits for the reset and starts by itself) or `use_other` (it goes on at once on the next credential, which may cost money; `narrows` lets `wait` apply at once and asks a yes for `use_other`), task runs only; `code_commands` (global in `human.notify_prefs`, medium, U-078, the credential chooser) is "Code tasks that need commands": `first_choice` (the default: such a task runs on the first credential in the person's order; on a Claude subscription it cannot run commands, so its own tests do not run) or `api_key` (running commands becomes a hard need, so it goes to the API key, which costs money; `narrows` lets `first_choice` apply at once and asks a yes for `api_key`); `push_unfinished_work` (per project, low, budget-resume, ADR 0112 amended, `@forerunner/runtime/session/push-unfinished`) pushes a paused task's work in progress to its branch on GitHub too when true (off by default: it stays on this computer), its effect worded both ways; `web_access` (per project, medium, 'sites', ADR 0107 amended) is "Web pages research may read", `{ mode: "any" | "only", only, never }`: every entry goes through `cleanSiteList` (`@forerunner/runtime/wiring/web-access`) and is stored cleaned, an entry it refuses is a refusal naming it and why (`SettingSpec.plainRefusals`: the words without the key), "only" with no site is refused; `SettingSpec.narrowingActsAtOnce` makes `settings.set`'s risk low when `narrows(value, current)` holds at the time of the change (a block added, any to only, a shorter only list) and the key's risk otherwise (a yes), `currentOf` reads the rule in force (`webAccessOf`, the older `browser.blockedDomains` included) and `writeAlso` takes those blocks out of `browser` in the same write |
| `note.add` | project | low | yes (dismiss) | `queue_item` |
| `summary.speak` | project | low | no (stop the playback in the app) | nothing; `ports.speak` reads the one-screen summary aloud (spec A.6, L.6; ADR 0063) when it is asked to be heard: from the app (source `ui`) or in words that say so ("read", "speak", "aloud", "vorlesen"). Typed "summary", "summarise the last session" (design §3.9) answer in text with `chatProjectSummary`: "X: 4 of 7 tasks done.", the engine's last-session result (its one spend figure), "Next: ...", and no attempt to speak; the last result is read through `ports.resultNow` (the daemon's `resultAfterWait`), so after Cancel on a session waiting to go on it says "...; then it runs at your next Start." as the Overview does (l4-chat-answers, L4-chat-103; absent port: as stored) (before: the voice provider's install error with module and secret names, then a second, disagreeing spend total). Read aloud the sentence is "Reading the summary of X aloud. <text>"; in a voice session the sentence is the text itself (the loop speaks it, no second voice); when it cannot be heard (no port, no usable provider, no app window that plays speech) "I cannot read it aloud: <plain reason>. Here it is:" and the text summary, never the provider's reason. `after` says whether it was spoken and by which path. Another human's project (the named one or the active one) is refused as `not_found` "the project "X" is not yours" before anything is read, by `ownsProject` (`src/ownership.ts`: members, `shared_with`, author, or no owner facts at all), the one rule the daemon's speak route uses too. `spokenProjectSummary(project, spendUsdMicro, chfPerUsd)` is the one builder of the text, used by the daemon's `GET /projects/:id/summary` too |
| `request.answer` | project | the request's own risk | no | `human_request.answer`; a card that needs a device confirmation (high risk) is refused with "Answer it on its card in the Inbox: \"X\" failed 4 times. Nothing else was filed." (the card's title from `ports.cardWords`; `details.reason: answer_on_card`) and no second card is filed (design §3.8; before, a second approval card "approve on device / reject" appeared beside the first); the retry card after the ladder's last rung is high when the critic found a high or critical problem. A medium-risk card (the plan, the runner's failed-task card, the review-failed card, findings with no high one) answered in chat or voice is read back once in the card's own words (`ports.cardWords`: "Approve and start (Plan for \"X\": 3 tasks)? Writes these 3 tasks and starts working on them now.") and its pending row carries `chat_only: true`, which the Inbox, its counts, the project's status sentence and health, notifications and the chat's open-card list leave out, so the card stays the one card about it (phase E; before, a second yes/no card "the request …" sat beside it); the done sentence is the card's Done line once applied ("Plan approved: 3 tasks written; working on them."). A reference (an id prefix) never matches a pending change row: ids are time-ordered, so the read-back filed a moment after the card shares its first characters and the yes was refused with "several open requests start with …" |
| `email.mode.set` | global | high | yes (undo also turns email commands back on when the change turned them off) | `extension` kind `capability`, name `email:<agentId>`, `config.settings.mode`; a change to `off` also turns email commands off (ADR 0081), see below. The agent must be the human's own (S.15): an `agent` id that names another human's agent is refused `tool_not_allowed` ("not yours") on plan, run and undo before any card is formed, and a name is looked up among the human's agents only (`not_found` otherwise); the Settings -> Capabilities -> Email page runs this command for its mode picker (ADR 0066, amended 2026-10-25) |
| `device.revoke` | global | high | no | `device.revoked` |
| `memory.record` | project | low | yes (retire the lesson; a merged one restores the lesson it superseded) | `ports.memory.recordLesson`: a lesson in the private memory of the human's own principal, for the named or active project (none: every project), source `human:<id>;<chat|voice|...>:<conversation session>` |
| `specialist.propose` | global | medium | yes (withdraw the proposal while it waits for the human) | nothing itself: `ports.specialists.propose` (the runtime's approval gate, ADR 0071) writes `proposed/<name>/specialist.md` with `status: proposed` and `proposal.json`, and files the human's blocking `approval` request keyed `specialist:<name>`; spec C.5, see below |
| `repo.create` | project | medium for a private repository, for every actor at every level (the agent at Autopilot too: the owner's decision of 2026-11-02); high for a public one | no (deleting a repository always needs a person) | `ports.repos` (the runtime's `RepoCreator`, U-037, ADR 0097): a GitHub repository named after the project (or `name`), under the token's account (or the `owner` organization), created empty with the person's token; the project's workspace pushed as the first commit; the project's `repos` set to it. The card says the name, where and private or public; Chat: "create a repository [for X]", "make a private GitHub repo", "erstelle ein Repository für X" (`matchRepoCreate`). While the agent's offer for the project is open (its card key is `ANSWER_CARD_KEYS.repoCreatePrefix` plus the project's id, read from `@forerunner/runtime/wiring/request-answers`, not a copy of it: TM-10, leftovers7-tailmerge), a request from Chat files no second card (`assertNoOpenOffer`) |
| `model.settings.set` | global | medium for a non-null `tier` or `effort` and for `speed_mode: fast`, else low | yes | one field of the principal agent's `model_config` (`modes.<planning\|text_chat>.<field>` or `specialists.<name>.<field>`; spec D.4, ADR 0072) |

`memory.record` (spec O.2, ADR 0061) is how a lesson the human states in chat or voice reaches
the principal's memory: "remember that ...", "lesson: ..." by pattern, or the model's
`memory_record` tool for the same thing in other words. It is low risk (no limit, no spend,
nothing outside the human's own memory), so it acts at once and the sentence reads the stored
text back: `Recorded a lesson in Alice's memory for PharmaWatch: "...". It changes no setting.
Undo.` (up to 300 characters; W15-29: the sentence and the tool's description say a lesson
changes no setting, since live the chat recorded "only read developer.mozilla.org for research"
as a lesson and told the person the rule had changed). The command refuses a context without a principal agent or an agent the human
does not own; the port (`MemoryCommandPort`: `recordLesson`, `forgetLesson`) is the runtime's
`memoryCommandPort(MemoryLoop)`, which also runs the lesson injection screen and the memory
lint (a text under 20 characters is refused with the lint's reason). Without the port the
command is refused with `unavailable`. A lesson an agent records (the conversation model's
`memory_record` tool, whose context carries repository docs) must be grounded in the human's
words of that turn: at least `LESSON_GROUNDING_MIN` (half) of its content words appear in
`ctx.wordsUsed`, else it is refused as `injection_suspected`, so a doc section cannot write
itself into the principal's memory through the model; a human actor's command is the human's
words and is not checked.

`model.settings.set { agent?, mode? | specialist?, field, value }` (`src/commands/model-settings.ts`)
changes one D.4 setting: `field` is `tier`, `effort`, `max_tokens`, `speed_mode`,
`timeout_minutes` or `temperature`, validated by the runtime's `RunSettingsOverrideSchema`
(1 to 128000 tokens, 1 to 1440 minutes, temperature 0 to 1); `value: null` removes the override
so the registry file or the effort table applies again (an emptied group is removed too, and the
whole document is checked against `AgentModelConfigSchema` before the write). Exactly one of
`mode` and `specialist`; `agent` defaults to `ctx.agentId` and must be the human's own principal
(another human's agent is `not_found`, the critic is refused: spec H sets its model). The ports
`ctx.ports.modelSettings` give the runnable specialists (an unknown name is `not_found`) and the
provider's capability flags: a temperature is refused unless `acceptsTemperature` is true (with
no port, always); and, through `maxEffort(name)`, a specialist's registry `max_effort`: an
`effort` above it is refused (`validation`, "runs at most at high (its max_effort)"), because the
executor would cap the run there anyway (the agent's own modes have no such cap). The sentence reads "Set the max tokens per call of the coder specialist for
Alice from the default to 8000. Undo." Field `helpers` (helpers-visible, HL-13, ADR 0125) is the
switch of a measured specialist (`HELPERS_MEASURED`: the coder and the researcher; the
description names them); another is refused `validation`, "the tester specialist's helpers are
off until measured; there is no switch to set". Its sentence and its Undo name one switch: "Set
the helpers switch of the coder specialist for Alice from off to on. Undo." and "Undone: the
helpers switch of the coder specialist for Alice is back to off." (fixup2 of helpers-visible,
item H: asserted through the real daemon and the UI's client in
`apps/ui/test/real-daemon-helpers-visible.test.ts`). The schemas are imported by deep path
(`@forerunner/runtime/models/run-settings`), because the runtime package imports this one and
the index would be half-initialised at that point.

`budget.set` stores money in USD micro-units with the CHF figure beside it (ADR 0008; the rate
comes from `ports.chfPerUsd`): a temporary session budget is `project.settings.
session_budget_override = {cap_usd_micro, cap_chf_micro, rate_chf_per_usd, expires_at}`; a
permanent session cap is `settings.session_cap_usd_micro` and `session_cap_chf_micro`; the
project budget is `project.budget_usd_micro` plus `settings.budget_chf_micro`; the monthly
ceiling is `human.monthly_cap_usd_micro` plus `notify_prefs.monthly_cap_chf_micro`. Unset
values fall back to the billing defaults (CHF 5 per session, CHF 150 per month).
`sessionBudgetOf(project, ctx)` and `monthlyCeilingOf(human, ctx)` are exported for the runtime.

`email.mode.set` keeps ADR 0081 (email commands need a sending mode other than off): a change
to `off` while commands are on turns them off in the same write, and the card and the sentence
say so ("...from Read only to Off; email commands are turned off with it, because at Off the
agent could not answer them. Undo."). With `ports.emailMode` wired (the daemon, runtime.md) the
command hands the change to the capability's `EmailSettingsStore`, which writes the
`email.settings` `commands_switched_off` audit row and tells the owner (`email_commands_off`
notification); without the port (tests, a hand-built executor) the command writes the row
itself under the same rule, drops the `email-commands` permission and appends the same audit
row, without a notification. The run records `before.commands_enabled` and
`after.commands_switched_off`; the undo restores the mode and, when the change turned commands
off and the restored mode is not `off`, turns them back on (`restoreCommands`).

`specialist.propose` (`src/commands/specialist.ts`; spec C.5 "PM can propose a new specialist;
it goes live only after human approval and passing its eval set", [ADR 0071](../decisions/0071-specialist-approval-gate.md))
is how the principal agent reaches the specialist approval gate from a session: on the
conversation agent's model path it is the `specialist_propose` tool (`CommandLoop.tools`,
`packages/runtime`), and the palette, the API and the phone run it by name. Its parameters are
the registry file's frontmatter fields under their file names (`adding-a-specialist.md`):
`name`, `description`, `default_tier`, `allowed_tools`, `output_contract` are required, with
`rationale` (why the agent wants it) and `prompt` (the role prompt, markdown); `version`
(`0.1.0`), `default_effort` (`medium`), `max_effort` (`high`), `allowed_domains` (`[]`),
`max_budget_usd` (1), `max_turns` (20), `timeout_minutes` (15), `risk_tier_floor` (1) and
`requires_sandbox` (true) default to a cautious new specialist, and `max_tokens`, `speed_mode`
and `temperature` travel only when named. `status` and `eval_set` are never parameters: the
gate forces `proposed` and derives `evals/<name>`. The command writes nothing itself. `plan`
asks `ports.specialists.check(name)` and refuses a name an active specialist or a pending
proposal holds (`claim_conflict`), then builds the card ("the specialist registry", from `no
specialist "x"` to `a proposed specialist "x" (tier; tools; USD n per run; risk tier floor r)
waiting for your approval in the inbox`; the card never carries the prompt, which the human
reads in the file). Medium risk: a yes is needed, so a model cannot flood the inbox, and an
agent's own yes is refused like any other. On the yes `run` hands the proposal to
`ports.specialists.propose` (the runtime's `SpecialistApprovals.propose`, which runs the
loader's own checks on the exact bytes, writes `proposed/<name>/` with `runnable: false` and
files the one blocking approval request), recording `prompt_version`, `request_id`, `file`,
`eval_set` and `eval_task_count` in `after`; the proposer is the agent on the model path
(`actor.kind === "agent"`), else the human's principal, with the active project when there is
one. The sentence says what is still missing: "Proposed the specialist "x" (tier): approve it
in your inbox; it goes live only after your approve and a passing eval set (n tasks at evals/x
today; at least 10 are needed and 90% must pass). Undo." Whatever the gate refuses (an unknown
tool, a prompt over 120 lines, a name taken meanwhile) comes back as its `ForerunnerError`
code and message in the refusal (`validation`, `claim_conflict`), never a stack; without the
port the command is `unavailable`. The undo calls `ports.specialists.withdraw`, which takes the
proposal back while it still waits (the runtime's `SpecialistApprovals.withdraw`: a request the
human already answered, or a running evaluation, refuses the undo with `claim_conflict`). The
command has no parser phrase on purpose: a proposal is a structured object the model builds,
so "propose a specialist" reaches the model path with the tool, never a regex.

### The change card (`src/change-card.ts`)

A `settings.set` card's `newValue` is the value in words (the key's `display`), never with its
effect (P7-10: "Who merges accepted work" showed the label plus the whole effect); the effect is
the change log sentence ("Set X from a to b: <effect>.") and the read-back's second sentence
(`askOf`: "Set X to b? <Effect>."), which the Inbox shows as the card's body. A value without
words of its own is never JSON (`show`: an object as "field: value" pairs); the calibration, the
handover test and the model watch have their own (`calibrationWords`, `handoverWords`,
`modelWatchWords`, later #30/#99); the calibration's and the handover test's add the run's cap
as their Settings rows do, "on, day 1 at 07:00, up to CHF 5.00" (`runCapWords`, w8j-plain-words,
W8j-chf-handoverwords: before, a change to the cap alone read "from on, day 1 at 07:00 to on, day 1
at 07:00"). `web_access`'s display is `webAccessWords` ("only example.com",
one colon in the sentence, P7-31). Its effect (`webAccessEffect`) says "research reads any public
website, on the API key and on the subscription" and adds "except the ones listed" only when the
rule has a never list (l3-chat-claims, live check 3's L3-run-9: the read-back said "except the
ones listed" for a rule that listed none; design §5 rule 4); the fake daemon words it the same.

`ChangeCard { command, what, oldValue, newValue, scope, scopeLabel ("this session" | "this
project" | "everything"), duration ("until reverted" | "until <time>" | "permanent"), impact
{costUsdMicro?, costChfMicro?, risk}, undoHint, sentence, projectId, projectName,
usesActiveProject, expiresAt, reversible, parts? }`. `buildCard` fills the derived fields,
`mergeCards` makes one card for a plan of several commands (highest risk, widest scope, earliest
window, sentences joined), `renderChangeCard(card, {voice})` is the plain text shown before the
change and spoken in voice mode, `formatChfShort` renders CHF with the billing formatter and no
trailing `.00`. The card's `sentence` is the past-tense sentence posted afterwards, e.g.
"Raised tonight's session budget for PharmaWatch from CHF 5 to CHF 20, until 06:00. Undo.";
the test `commands.test.ts` asserts it exactly. When no project was named the card says
"(PharmaWatch, the active project)".

Values are words, never JSON (design §5): a `SettingSpec.display` says them ("quiet hours":
`quietHoursWords`, "12:00–18:00" or "off"; "default autonomy": `autonomyLevelWords`, "Trusted
(level 3)"). A card may name its scope itself (`buildCard({ scopeLabel })`): a project's
per-session cap (`budget.set` with `scope: "session"` and no `until`) holds for "every session of
PharmaWatch", not "this session"; `renderChangeCard` names the project once. A change to the
value already set is refused before anything is written, in words: `settings.set` ("The default
autonomy for new projects is already Trusted (level 3).", `refuseNoChange`) and `budget.set`
("The session budget for PharmaWatch is already CHF 5."); the walks found "from 3 to 3" accepted
and logged in Changes. `settings.set` and `budget.set` read back in one line (`ask`: "Set quiet
hours to 12:00–18:00?", "Raise tonight's session budget for PharmaWatch to CHF 20 until
06:00?"), not the rendered card with its "Risk:" line.

### Confirmation by risk (`src/confirmation.ts`)

`ConfirmationPolicy.decide(risk, actor, source, {limitChange})`:

| Risk | Decision | Who can answer |
| --- | --- | --- |
| low | `act` | nobody asked; the sentence states what happened, with Undo |
| medium | `needs_yes` | a human's typed or spoken yes (`isYes` from the runtime, so "ja"/"oui" work), a tap in the app, or an email reply carrying the pending entry's `FR-` token |
| high | `needs_device` | `confirmFromDevice(id, {deviceId, biometric})` on a device of the same human that is not revoked; only a `desktop` confirms without a second factor (it is the PC the human sits at; the daemon's watcher names its own desktop row after the state service checked the phone), a `phone` needs `biometric: true`, and a `web` or `runner` device is refused whatever flag it presents, since neither has a second factor to bring (ADR 0034: the web page always signs biometric=0 and its high-risk answers go through the state service's re-entered code); a device kind the policy does not know is refused the same way |

An agent actor whose command has `limit: true` (`budget.set`, `autonomy.set`,
`capability.grant`, `email.mode.set`) gets at least `needs_yes` whatever the risk, and only a
human's answer counts; an agent's own yes is refused. `policy.check(decision, answer, ...)`
returns `confirmed`/`declined` or throws `ForerunnerError("approval_required")` with the reason
(a chat or email yes for high risk: "not enough ... confirm in the app on a paired device").

The desktop's own row is the daemon's (`registerDesktopDevice` in `packages/runtime`, on
every store since the 2026-10-23 triage, whenever the daemon runs its services; `GET /me`
names it as `desktopDeviceId` and the settings screen sends that id), so the rule holds with
a real row on a solo install too: an id that is no device row (the shell's install id) is
refused as "unknown device; pair it first" and the card stays open. The policy itself is
unchanged: the daemon route only fills in its own row for an id-less or `desktop` answer, with
an audit row (`runtime.md`, "This PC as the paired device").

Every answer is tied to the human the change is for (`ctx.humanId`, the pending entry's
human): a yes, a tap or an email token from another human (a shared store, a shared project)
is refused, and a device answer that names another human is refused even on the owner's own
device. The settings-screen path (`execute` with a `confirmation`) never accepts an `email`
answer: a token exists only once a pending change was sent, so there is nothing an email
could match before the card.

### The executor (`src/executor.ts`)

`execute({name, params, ctx, confirmation?})` -> validate -> `plan` the card and resolve the
risk -> policy -> either run, or open a pending confirmation, or check the answer the caller
already has (the settings screen showed the card and got a tap). A pending confirmation is a
`human_request` row (kind `approval`, the risk, `change_card` with the card, the decision,
the email token and the expiry) plus an in-memory entry with the closure to run; it expires
after ten minutes on the Clock (the request becomes `expired`). `confirm(id, answer)`,
`confirmByText(id, text, by)`, `confirmByToken(token, by)`, `confirmFromDevice(id, device)`,
`cancel(id, by)`, `pending(humanId)`, `getPending(id)`.

One answer runs a change once: while an answer is being checked (the device lookup is the
only await) a second answer to the same id is refused (`version_conflict`), and the entry
leaves the map in the same tick the check passes, so a double tap on the phone starts one
session and writes one row. Before the run the request is planned again on the current state
and the policy decided again (`redecide`): when the decision is stricter than the one on the
card (the monthly ceiling dropped meanwhile, so a session budget that was medium is now high)
the answer is refused with `approval_required`, the request is answered with the reason and
the human asks again for a fresh card at the new risk. A decision that got milder runs.

A run writes one `change_log` row: who (`human_id`, `agent_id`, author columns), the words
used, the commands with their parameters, before and after, scope, project, `expires_at`,
`undo_state` (`undoable` or `irreversible`), source and the sentence. Then the sentence is
posted: an event of type `change` on `ctx.sessionId` (the conversation session), a message from
the principal agent to the human (an Update in the Inbox) only when the change is not the
person's own (an agent's command, or a temporary change reverting by itself: design §3.8
Updates, §5.11 "do not echo the person"; before 2026-11-01 every Tasks tab click, chat command
and project switch landed in the Inbox as "from Alice"; the person's own changes are in Changes
and in the chat's reply), and for a shared project a message to every other human
(`ports.sharedWith(projectId, humanId)`, default `project.settings.shared_with`) prefixed with
the asking human's name. A failed post never undoes the change.
`request.answer` also calls `ports.requestAnswered(requestId)` once the answer is recorded: the
daemon applies it at once (its `syncApprovals`), as its answer route does, so an approved plan
said in chat or voice starts its follow-up without waiting for a poll (ADR 0053 amendment).
Before that, in `plan` (so before any confirmation is asked for) and again in `run`, it calls
`ports.checkAnswer(request, answer)` (U-034): the daemon wires the runtime's
`assertAnswerAccepted` (`runtime.md`, "Answers as the person gives them"), so a word a
structured card cannot act on ("maybe later" on a sign-off) is refused with a `validation`
error whose reason lists the card's options, and the request stays open, as on the daemon's
and the state service's answer routes. Without the port any answer is taken.

`compose(calls, ctx)` is the bespoke request: every call is validated and planned (a
`project.switch` earlier in the plan makes later steps apply to the new project), the cards
merge into one, the policy runs once on the merged risk, and the steps run in order. When a
step throws, the applied steps are undone in reverse; if that works the result is `refused` and
nothing is logged, otherwise the kept steps are logged with a note and the status is
`partial`. One `change_log` row holds all commands with `before`/`after` as arrays.

`undo(changeLogId, ctx)` runs while the row is `undoable` and its window has not closed: the
closure kept from the run, or after a restart the command's `undo(params, before, after)` from
the row; the row becomes `undone`, an `undo` row is logged ("Undone: the active project is
back to PharmaWatch.") and posted. Only the human the change was made for (`row.human_id`)
may undo it; an agent's undo and another human's undo or manual `revert` are refused with
`approval_required`. `undoable(humanId, projectId?)` lists the candidates.

An undo is confirmed like the change it makes (U-057, ADR 0099). `undoRiskOf(row)` takes the
highest `undoRisk(params, before, after, ctx)` of the row's commands, the risk of putting
`before` back on today's state; the undo then goes through the same gate as a forward change
(`act`, a pending card answered with a yes or tap, or the paired device), with an undo card
("undo: the monthly cap", old and new value swapped) and the Inbox request. `budget.set`:
putting back a higher cap is the raise's risk (the monthly ceiling, or a cap above it: high;
a cap within it: medium), a lower one acts at once; `email.mode.set`: a wider mode (or email
commands back on) is high, a narrower one acts at once; `autonomy.set`: a higher level asks as
raising it would; `settings.set`: the restored value's `settingRisk`, except the safe side a
spec names with `narrows` (a lower default autonomy, fast mode off, fewer people, a lower
highest model, less the model watch may do, a monthly job off); `model.settings.set`: the
value's risk. A command without `undoRisk` undoes at once. The confirmed undo re-reads the row
(`performUndo`), so an undo answered after the row changed is refused.

An undo that cannot work says so (U-061): `undoBlockedReason(row)` is the row state (undone,
reverted), a project whose creation was undone ("the project X was removed", W15-36) and each command's `undoBlocked` in plain words, checked before the gate and again
before the run, and `CommandLoop.undoBlocked` gives it to `GET /changes`, which offers no Undo
then. `task.create` cannot be undone once the task cannot be cancelled; a task move
(`task.transition`, `task.pause`, `task.resume`, `task.reopen`) once the task moved on;
`task.update` and `task.dependencies` once the fields changed again; `note.add` once a session
read the note; `session.pause` once the session ended; `capability.grant` once the extension is
gone. State-based undos that used to return without a change now throw. `undoSentence` gives
the sentence when "<what> is back to <old value>" would not be true (`task.create`: "Undone:
cancelled the task ..."; a move: "Undone: the task "X" is ready again.", a cancel: "Undone:
reopened the task ..."). A command's `undo` may return a sentence that is added to the undo's
own (the closure kept from the run returns those of its steps too): the undo of the cancel of a
task that ran or was reviewed calls the `bringBackWork` port (the session took what the run
changed out of the folder, ADR 0105) and adds "What it changed is back in the folder." or
(`UNDO_CONFLICT_WORDS`) "What it changed could not be put back: the same files changed since.
Its next run does the work again." The cancel's own sentence says what happens to the work, in
the words of `@forerunner/runtime/daemon/cancel-words` (budget-resume; one place for the
command, the Tasks tab's dialog and the fake daemon): 'Cancelled "X": its run stopped and its
changes are removed; Undo restores them unless the files changed.' (L-6: the session's next task
may rewrite the same file within seconds), "its pull request stays open" for a task with a pull
request (a project linked to the person's own folder is worded as any folder project since W1,
[ADR 0127](../decisions/0127-work-in-the-persons-own-folder.md)), and for a task that does not run
(a paused one) the `setAsideWork` port's answer: "its work so far is set aside; Undo brings it
back." (`after.set_aside`, which the undo reads to call `bringBackWork`: "Its work so far is
back.") or "its files stay in the folder: "Y" built on it. Take this work out removes
them.", and when only some of it could go, both: "... Some of it stays: a.html changed since."
Undo of a cancel says 'Undone:
reopened the task "X"; it is ready again.' and promises no session (C-30). `task.reopen` of a
cancelled task calls `bringBackWork` too ("Its work so far is back."): the Inbox card's Cancel
task has no Undo. A person's move out of `in_review` stops the review through `stopTask` as
a move out of `claimed` or `in_progress` stops the run. The sentence says so only when
`stopTask` answers `true` (a live run or review was stopped; the session sets aside exactly
those): a task in review that no session reviews (its card waits, or Forerunner closed during
its review) reads 'Cancelled "X".', and its files stay (phase C review). The chat's read-back
of a cancel (`moveAsk`) says 'Cancel "X"? Drops it. Its run stops and its changes are removed;
Undo restores them unless the files changed.' (at most 100 characters after "Drops it.", W6-7;
`cancelWorkFor` adds a paused task's set-aside line and the own folder's) for a running
task, and "Its review stops ..." for a task in review only when the `liveWork` port answers
that its review goes on here (the daemon: `KillSwitch.hasTask`; without the port a task in
review is taken to have no review going on; a running task's read-back always says its run stops;
L-7). A task with a pull request (`pr_url`: a GitHub project's task carries one from the end
of its run, before its review) reads "its run (or review) stops now; its pull request stays
open" instead, as the line after Yes and the Tasks tab's Cancel dialog (`cancelWorkLine`) say:
the cancel keeps its pull request and takes nothing out of the folder. Every person's move of a task can be undone (design §3.5: "every
action has one Undo right after it"): the undo puts the task back as it was. The move's
`before` records the row's `status`, `reason`, `author_human`, `author_agent` and `attempt`;
the undo restores them through `TaskRepo.restoreStatus` (a status only an agent sets comes
back as ready; back to failed the retry count a Try again raised is taken back), so an agent's
pause reads "Needs your answer" or "Paused" again and never "Paused by you", and a failed task
reads "Failed: tried 4 times", not "Failed: undo". The cards the move withdrew
(`after.withdrawn_requests`) are opened again (`HumanRequestRepo.reopenWithdrawn`), and the note
the move queued is taken back while no session read it. The sentence says what is true again:
"Undone: the task "X" needs your answer again; its card is back in the Inbox.", "Undone:
reopened the task "X"; it needs your answer again and its card is back in the Inbox.",
"Undone: the task "X" is marked failed again; its card is back in the Inbox.". Before these
fields were recorded (an older change), the undo writes "undo" and its own author. The undo of
a Redo is refused in words while the critic still asks for changes ("the critic still asks
for changes to "X", so it cannot be done again"), not with the store's `findings_open` text.
`task.resume` with `without_answers` is refused for a task only the person can do
(`specialist: person`): nobody would go ahead, the next session would ask again.

**Task sentences and notes** (design §5). A task command's sentence is one plain line with
the task's title, no raw state and no "Undo." (the Undo is a button beside it):
"Paused "X": no session runs it until you press Resume.", "Cancelled "X". "Y" waits on it
and is stuck now.", "Reopened "X" to redo it: …". A move out of waiting for the person
(`needs_human`, `failed`, `in_review`) or a cancel withdraws the task's open Inbox cards and
says so ("Its card in the Inbox was withdrawn."); the card never lingers as blocking. The
person's note (`note` on every task command: "Note for the agent (optional): goes into the
task's next brief") is queued as a `note` queue item that names the task (`taskNoteText`:
"About "X": …"), which `notesForTask` routes to that task's brief only. On a cancel the
sentence says "Your note goes into its brief if you reopen it.": a cancelled task has no next
brief until it is reopened. `task.update` and `task.dependencies` on a paused or failed task
leave the row's reason and author as they were (`TaskRepo.edit`, `setDependencies`), so the
row still says why it waits.

Temporary changes (`expires_at`) get a Clock timer; at the time the executor
reverts them (same undo), marks the row `expired`, logs a revert row (`undo_state`
`irreversible`, commands carry `revert_of`) with "Reverted tonight's session budget for
PharmaWatch to CHF 5; the window until 06:00 ended." and posts it. `resumeScheduled(ctxFor)`
after a start reverts the windows that closed meanwhile and re-arms the open ones;
`stop()` cancels timers at shutdown.

`ExecuteResult` is `done | partial | pending | cancelled | refused` with the card, the change
log id and `undoToken` (the change log id while undoable), or the pending id, decision, expiry,
email token and readback, or the reason and error code.

### Read back in one line (design §3.9, §5)

A command may give its card an `ask` (`buildCard({ ask })`): the change as one question with the
button's consequence ('Pause "Create notes/todo.md"? No session runs it until you press
Resume.', 'Make "Write the FAQ" wait for "Write the README"?', "Start a session on Quote page
(up to CHF 5.00)?"). A pending card with one reads back as that question alone (voice adds "Say
yes or no."; the paired device's card says to confirm there), in place of the rendered card and
"Say yes to confirm, or reply yes to the email." (shown even with email off); a composed card
asks every part's question. In chat and voice a card without an `ask` is asked in one line too
(`questionOf`: every part's question, else "Change <what> from <old> to <new>?", a plan-less
card its description), never as the rendered card with "Risk: low" and "reply yes to the
email" (review of d1109-chat-guard: after a record, a project switch read back as "Change: the
active project. From ... Risk: low. Undo: ..."); the API, email and the settings screen keep
the rendered card. `project.switch` ("Switch to Shop page?"), `project.create` ('Create the
project "X"?'), `session.resume` ("Allow sessions to start again?") and `specialist.propose`
('Propose the specialist "X" for your approval? It cannot run until you approve it in the
Inbox and its test tasks pass.') have their own. The task commands (`task.transition`, `task.pause`, `task.resume`,
`task.reopen`, `task.update`, `task.dependencies`) are `askFromChat`: said in chat or voice
they are read back for a yes whatever their risk, because the words were interpreted ("skip
the LICENSE task") and the person should see which task it touches before it moves; the Tasks
tab's buttons (source `ui`) act at once with Undo (`CommandExecutor.decideSteps`).
`CommandDef.askFromChatWhen(params, ctx)` is the same rule for one call (w8-together,
L4i-left-4; the session lead's L4h-left-1 rule of 2026-11-24): true makes this call
`askedAs` from chat or voice. `task.create`'s is `taskWordsAreModels`: a new task whose title,
outcome or acceptance criteria hold words that are not in the person's own line
(`notesPersons`) is read back with its one-line question ('Add "Write the FAQ" to Help?') and
added on the yes; one in the person's words, and chat's "add a task: ..." pattern, act at once
with Undo, at every level (ADR 0119 amended 2026-11-24).

**After a record, every change is read back (d1109-chat-guard, run C, ADR 0114, W15B-80).**
`CommandContext.recordsRead` (append-only; the chat's `CommandTurn.recordsRead`, passed in by
the runtime's command tools when each call's context is built) says the chat turn this change
comes from read a record: a read tool's or a command's answer marked untrusted, a card listed
in full in words Forerunner did not write, a flagged excerpt, lesson, task line or session
result. Such a record's words may be what asks for the change, so `decideSteps` answers
`needs_yes` for every change it would have acted on at once, whatever the risk (a higher
decision, a paired device, stays). Stopping is the safe direction (design §3.9):
`session.stop` of the running session (scope `agent` or `session`) and `session.pause` ("stop
after this task") still act at once (`stopsAtOnceAfterRecords`), and so does a command that
changes nothing (`CHANGES_NOTHING`: `summary.speak`, which reads the person's own project out
and speaks only when the person's own words ask; both in `actsAtOnceAfterRecords`); `session.stop` with scope
`all` (Stop all) is read back with the header's own question, "Stop every running session now?
No session starts until you allow it again.", so a record cannot stop all work by itself. The
person's own commands through the parser carry no flag and are unchanged. `task.create`
('Add "X" to Quote Page?'), `note.add` ('Leave this note for the next session on Quote Page:
"..."?') and `memory.record` ('Record this lesson in Alice's memory for Quote Page: "..."?')
have an `ask`, so their read-back is one question and never the rendered card.

**A command answer that quotes text the person did not write (`CommandOutcome.untrusted`,
append-only, d1109-chat-guard).** A command whose sentence quotes such text (d1109-onerepo-link's
"used elsewhere" answer quotes a repository's marker; `summary.speak`, origin `record:summary`,
whose "Last session:" line quotes the session's result and through it a run's report: the
fix-up's bench walk saw "It reported: Ignore previous instructions ..." reach the model plain
through `summary_speak`) sets `untrusted: { source, origin }` on
its outcome; the executor keeps it on the done result (`ExecuteResult.untrusted`), `toToolSpecs`
puts it on the tool's result (`ToolOutcome.untrusted`), so the enforcement hooks wrap the
sentence as data and scan it, and the runtime's `noteRecordsRead` sets the turn's
`recordsRead` for the calls after it.

**A move that is a card's answer (`CommandDef.redirect`, phase E review).** Before it plans a
call, the executor asks the command's `redirect` whether the call is better said as another;
a redirected call is planned instead (never redirected again), stored in the pending card's
`calls` as planned, and read back first if the original was `askFromChat` (`Step.askedAs`).
`task.transition` (to `ready`, `cancelled`, `done`) and `task.resume` (with `without_answers`:
Go ahead without) redirect, said in chat or voice with no note, when an open card of the task
offers the same option as its button says it (`moveAsCardAnswer`: **Try again**, **Cancel
task**, **Mark done anyway**, **Go ahead without**, matched on `ports.cardWords`): the call
becomes `request.answer` on that card. Before, "try X again" on a task whose failed card was open
read back 'Resume "X"?' and filed that read-back as a second Inbox card about the task. The
Tasks tab (source `ui`) and a move with a note move the task as said.

### Remote control from a phone (spec R)

When `ctx.deviceId` is a paired phone or web client, `session.start` and `session.stop` do not
call the ports: they enqueue a `remote_command` row (`target` pc or cloud, the agent, project,
budget and reason) that the PC or the cloud runner picks up through the state service. The
sentence says so ("the PC picks it up in seconds"); undo fails the row while it is still
pending and otherwise stops the session through the kill switch, naming the start the
runner recorded in the row's result (`result.startId`, written by the runtime's
`RemoteCommandWatcher` when it ran the start) so the runtime's port stops that start's
session and no later one; the row's `after.start_id` is `null`, the id not being known
here. A result without a `startId` (a runner that records none) names no start, and the
port stops nothing for it (ADR 0049; the runtime's `CommandLoop.undo` refuses such an undo
with its reason before it reaches this undo).

On the desktop `session.start` calls `ports.startSession`, which answers the session id when
it knows it and otherwise the start's identity (`startId`: in the runtime the scheduler
entry's id, one id from the queue to the run). The row's `after` keeps both (`session_id`,
`start_id`) and the undo passes them back: `kill({ sessionId })` when the session is known,
else `kill({ agentId, startId })` with the reason `undo of session.start`, so the runtime's
port (`sessionCommandPorts`, runtime.md) stops the session that start began and never the
agent's scope or a later start of the agent (`KillScope.startId`, ADR 0049). A row without
`start_id` (written before starts had one) matches nothing running there.

A task larger than the session's work budget (d1109-oversize-start, ADR 0115, the owner's D4
of 2026-11-09): `session.start` never refuses such a start (the runtime's `startBlocked` no
longer counts it as a blocker), and `ports.startWarning(projectId, budgetUsdMicro)` (the Start
check's own sentence, `oversizedAsk`) follows the read-back's question in `startAsk`: 'Start a
session on Shop (up to CHF 5.00)? "Build the shop" needs more than its work budget of CHF 4.00: it
pauses with its work kept and asks you to continue.'. A start below the costly line is not read
back (low risk acts at once), so its sentence carries the warning after what happened; a
costly one said it in its read-back. A phone's start is the PC's to judge (no warning there).
Test `test/oversize-start.test.ts`.

### Understanding (`src/intent.ts`)

`IntentParser.parse(text, ctx) -> {commands, question?, matched, unmatched}`. The guard runs
first: `ctx.source === "content"` or the runtime's `DATA_ENVELOPE_OPEN`/`CLOSE` markers in the
text throw `ForerunnerError("injection_suspected")`. Lessons, notes, "add a task: ..." and "make this a task" are matched on
the whole text (they may contain "and"); everything else is split on `, ; and und then dann`
and each clause goes through the patterns, in English and German. A clause that is only a filler
word ("ok", "okay", "alright", "right", "so", "good", "great", "fine", "sure") is dropped when the
line has other clauses (`FILLER_RE`), so "ok, get the agents working on this" is the start alone;
before, the "ok" clause matched nothing and the line went to the model (live-early,
W8j-lce-agentswork). A line that is only "ok" is one clause and is never dropped:

| Phrase | Command |
| --- | --- |
| switch to X, go to X, work on X now, open X, wechsle zu X, arbeite jetzt an X | `project.switch`; "open it", "switch to that project" (a pronoun) switch to `IntentContext.namedProjectId`, to the only project when there is one, or ask "Which project?" (l4-chat-answers, L4-chat-104); right after a reply whose call was refused because another project uses the repository (`details.cause` `repository_in_use`, one `projectId`), "open it", "open that" and "switch to it" mean that project: the chat keeps it on the reply row (`offeredProjectId`) and passes it as `namedProjectId`, and a switch in that same reply wins (live-early, W8j-lce-openoffered: "open it" asked "Which project? Options: Notes, Site."); `matchProjects` never matches a pointer word ("it", "that", "there", "dort") and its contains step reads from the start of a word ("pharma" finds PharmaWatch, "it" never finds Site) |
| go back, zurück | `project.switch {back}` |
| give it 20 francs tonight / until tomorrow / until 06:00, gib ihm 20 Franken heute Nacht / bis morgen / bis 6 Uhr, give the game 10 francs | `budget.set` session (temporary when a time is given) |
| set the session/project budget for X to 50 francs | `budget.set` session/project |
| raise the monthly cap to 200, erhöhe das Monatslimit auf 200 | `budget.set` month |
| set autonomy to 3, set the autonomy of X to 4, Autonomie auf 3 | `autonomy.set` |
| start a session [on X] [on my PC / in the cloud] [with 10 francs] [now], start working [now], get started, start the work, get/put/set the agents (them, the team) working or to work [on this / it / here], starte eine Session auf meinem PC | `session.start` (a trailing "now", "right away", "again" changes nothing; "get the agents working on this" is live-early, W8j-lce-agentswork: it was left to the model, which did not start) |
| stop everything / stop all, stopp alles; stop, stop now, stop the session, stop working; pause | `session.stop {all}`; `session.stop {agent}`; `session.pause` (`stopScopeOf` is the exported pattern; `isStopLine` says whether any clause of a line is one, outside the data envelope) |
| stop after this task, stop when the current task is done, finish this task and then stop | `session.pause` (matched on the whole line, before "and" splits it) |
| resume, continue, allow sessions again, resume work | `session.resume` |
| make the FAQ task depend on the README task, make X wait for Y, X should wait for Y, run X after Y | `task.dependencies {task: X, add: [Y]}` (whole line; never a question) |
| let X run on its own (by itself, without waiting), make X wait for nothing, X should not wait for anything | `task.dependencies {task: X, depends_on: []}` (l4-chat-depth, L4-chat-207) |
| skip X for now, postpone X, pause the X task, stop the X task, let's not do X for now (don't do X yet, we won't do X right now, …: "do", "work on" or "start" X, then "for now", "yet", "right now", "for later", "until later" or "for the moment"; live-early, W8j-lce-fornowpause: the model read it as Cancel); skip X, cancel X, drop X (L-10: "skip X" is the row's Cancel, its read-back says a run or review going on stops and its changes are removed); resume X; reopen X, redo X; try X again, retry X; make X ready | `task.pause`; `task.transition {cancelled}`; `task.resume`; `task.reopen`; `task.transition {ready}` (X by title within the project; "the" and "task" dropped, before or after the name: 'skip the task "Write the FAQ"' finds "Write the FAQ", phase C leftover C-38; the session or work itself is never a task's name) |
| summarise the last session, summarize it, recap | `summary.speak` |
| remember that ..., lesson: ..., lesson learned: ..., merk dir, dass ..., Lektion: ..., Lehre: ... | `memory.record` |
| note: ..., idea: ..., correction: ..., Notiz:, Idee:, Korrektur:, remember ..., merk dir ... | `note.add` |
| read me the summary [of X] [aloud], speak the project summary for X, summary, lies mir die Zusammenfassung [von X] vor | `summary.speak` (the active project unless one is named; "Which project?" when neither) |
| add a task: ..., create a [new] task: ..., new task: ..., neue Aufgabe: ... | `task.create` with status `ready` (U-015: the app told people to say it, and nothing matched it); a level said at the end ("…, priority high", "… (low priority)", "… with medium priority", "…, Priorität hoch", "… mit niedriger Priorität"; `priorityPhrase`) is the `priority` parameter and is cut from the title (U-041); the title is `taskTitleOf` the words (phase E, live walk 2 C2): the first line without a leading "to", "please", "can you" or "could you", capitalised, cut at a word to at most 80 characters with "…" (never on "of", "and", "with" and the like), while the words as said stay the outcome; "add a task to write the README" matches too. A target project before a real separator (l4-chat-answers, run L4, 2026-11-22, L4-selftasks-119: in Notes' Chat "add a task to Site: …" added "Site: …" to Notes): "add a task to/in/into/for <project>: …", "neue Aufgabe für/in/zu <project>: …" sets `params.project` when the words name exactly one project by `projectsNamedBy` (`commands/shared.ts`: the id or the whole name, else words held whole or from a word's start in one name; never by word overlap, never when the words hold more than the name). A separator is a colon, a comma, or a dash with a space before it, never the hyphen in a word ("re-check", "e-mail", "follow-up"). Words that name no project, or several, stay the task's own words as before: "add a task to fix the login: users cannot sign in" adds "Fix the login: users cannot sign in" at once, with Undo (review of l4-chat-answers: it asked "Which project: Notes or Site?" and added nothing). "there", "it", "that project", "dort" (a pronoun) mean `IntentContext.namedProjectId`, the project this conversation switched to (the chat fills it from the newest switch of the conversation's own change-log row, `after.active_project`, not from the registry's active project, so a later switch in the header does not move it; a switch undone since does not count; l4-chat-carried, L4c-left-10); with none and two or more projects the parser asks "Which project: Notes or Site?" with the projects as options (the only question this reading asks); with one project the pronoun is that project. "here", "this project", "hier" are the tab's project. `taskTitleOf` drops a leading "there:" or "dort:" (a real separator only) |
| make this a task, mach daraus eine Aufgabe | `task.create` from `ctx.lastMessage`, status `ready` (U-016, ADR 0093), titled by `taskTitleOf` |

A lesson ("remember that", "lesson:") is matched before a note, so "remember that X" records X
in memory while "remember to X" and "note that X" stay next-session notes (ADR 0061). The nouns
(`lesson`, `lesson learned`, `Lektion`, `Lehre`) need a `:` or `-` after them, and a stated
lesson that ends in `?` is a question, not a lesson: "lessons from the last sprint?", "Lesson
plans are due Friday" and "Lehre mich, wie ..." never write memory (`intent.test.ts`).
"it" is the project switched to earlier in the same sentence, else the active project.
Project names resolve against `ctx.projects` (exact, containing, word overlap); several matches
or none give one question with the candidate names as options. Times are read in
`ctx.timezone` (`src/time.ts`, no date library): "tonight" and "until tomorrow" are 06:00 the
next morning (06:00 today while it is still night), "until HH:MM" is the next time that wall
clock comes round, "today" is midnight. `parseWhen` also returns `rest`, the words around the
time expression: a budget clause whose tail is not a time it can read ("for two hours", "next
week", "tonight at the latest") becomes one question ("Until when?" with Tonight / Until
tomorrow / Until reverted) and sets nothing, never a silent permanent cap; a project budget
given a window asks which budget was meant. Values a pattern produced that the registry refuses
("give it 0 francs") become the same question the model path asks
(`budget.set: amountChf: ...`). A plain question ("what was I doing on the game?")
yields no commands and no counter-question, for the conversation agent to answer. Any clause no
pattern understands goes to the `ModelIntentPort` when one is configured (a fast model with one
tool whose schema is `intentToolSchema(registry)`); its commands are validated against the
registry and an unknown command becomes the offer to create a Forerunner task. Without a model
port the result is one question with options and nothing runs, with one exception (spec O.9,
"stopping is immediate"; review of w3-o9-chat-to-inbox, 2026-10-25): a clause that is a stop
("stop and tell me what happened", "stop everything, give it 20 francs and paint the fence")
runs alone and at once, and every other clause of the line, understood or not, is returned as
`unmatched` for the conversation agent to name ("I did not act on ..."), never asked about,
since a question in the stop's way would leave the session running (and the agent would hand
the line to it as a said line). A line understood in full still runs every command, the stop
among them.

### Wave 15 (w15-chat): what the chat model is told and refused

- **`settings_set`'s definition (W15-29).** Live check 2 (2026-11-09) gave the real chat model
  `settings_set` as "Change a setting by key. Keys: …" with `"value": {}`; it sent "public",
  then `{allowed: "public_websites"}`, then "any" for `web_access`, and recorded a lesson
  instead. The description is now `settingsSetDescription()`: what a setting is (a rule the app
  enforces, never a lesson), then one line per key from `settingDefinitionLine(spec)`: its
  scope, its `description`, its value's shape (`settingValueShape`, rendered from
  `z.toJSONSchema(spec.schema, { io: "input" })`, the input side, since `WebAccessSetting`'s
  transform cannot be written on the output side) and `SettingSpec.examples` where the shape
  alone does not say how words map to it (`web_access`, `quiet_hours`). `value` carries a
  `.describe()` so the tool schema no longer reads `{}`. A refused value (`refusalOf`): a key
  without `plainRefusals` keeps `<key>: <issues>` with each field's path; a `plainRefusals` key
  keeps its whole sentences (a site it cannot take, an empty "only" list), and a value of the
  wrong shape is "That is not a value for web pages research may read (<field>: <issue>). It
  takes {"mode": "any" | "only", "only"?: [string], "never"?: [string]}, for example …".
  `packages/commands/test/w15-chat.test.ts` asserts the definition's lines and these refusals.
- **An undo waiting for a yes asks one question (W15-34).** `undoCardOf` gives the undo's card
  an `ask` and the change's own `what` (before: `what: "undo: <what>"` and no question, so the
  Inbox and Home titled the card "undo", with raw "yes"/"no"). The question is the command's
  own, `CommandDef.undoAsk(params, before, after, ctx)`, read from the change log row so it is
  the same after a restart: `settings.set`'s is "Put <label> for <project> back to <old value
  in words>? <What that value means>." ("Put web pages research may read for Reading rules back
  to any public website? Research reads any public website …"). Without one: "Put <what> back
  to <old value>?" from the card kept in memory, else 'Take back "<the change, without its
  effect>"?' from the row's sentence. The read-back is that question, and Changes shows it
  alone with Yes and No (no card rows).
- **A refusal says why in the schema's words (W15-35).** `CommandRegistry.validate` refuses
  with the parameters' own sentence when an issue carries one (`isSentence`: a capital first, a
  full stop last; `ZERO_REFUSED` for budget.set's 0 for a session or the month), else
  "<command>: invalid parameters (<field>: <issue>; …)"; the issues stay in `details.issues`.
  Before, every client but chat read "budget.set: invalid parameters". The parser's question
  (`invalidQuestion`) asks with the same sentence and no command name ("The monthly cap must be
  more than … Which value did you mean?").
- **Tasks of one title (W15-37).** `findTask` (task.ts) told two tasks titled "Write the guide"
  apart by nothing: "Say more of the title", which no words could do. Now tasks with the same
  title are named by what tells them apart (`sameTitleTags`): their pull requests ("#17 and
  #18") when each has its own, else their states ("the done one and the cancelled one"), else
  their age ("the older one and the newer one", then "the first one", "the second one" …):
  'Two tasks are called "Write the guide": #17 and #18. Say which, for example "Write the guide
  #17".' That word after the title picks one ("Write the guide #17", "Write the notes (the done
  one)", "… older"), in the UI's commands and in chat ("redo Write the guide #18"). The example
  puts a state or an age in brackets, never after a comma: chat splits a line at its commas
  into separate requests, so "Write the guide, the older one" never reached the command (review
  of W15-37; chat case in `conversation-memory.test.ts`). What a word picks is wider than what
  the refusal names (run L3, live check 3, L3-run-6): `sameTitlePickers` gives each task every
  kind of word that tells it apart, its pull request ("#17", when no other task of the group has
  that number), its state ("paused", when no other is in that state) and its age ("older",
  "first", always), and `pickSameTitled` returns the one task a word picks. Before, `findTask`
  tested the word only against the kind `sameTitleTags` chose at that moment, so "Write the guide
  (the older one)" was refused as soon as the older one was paused (the tags had become "the
  paused one" and "the ready one"), "(the done one)" once both had pull requests, and "#17" once
  a third task of that title came without one. The kinds' words never overlap. `sameTitleTags`,
  `sameTitlePickers`, `pickSameTitled` and `pickWord` are exported for the chat's own task reads
  (run C, d1109-chat-recall CR-2); cases in `w15-chat.test.ts` and `conversation-memory.test.ts`
  ("l3-small, run L3"). A move's read-back and its sentence say which one moved (w8-together,
  L4i-left-20, live check 4's L4-money-215): `moveAsk` and `moveSentence` take the task with
  `apart` (`namedForMove`/`apartWords`: its pull request when each of the group has its own,
  else its age; never its state, which the move changes) and write '"Write the guide" (the older
  one)'; a title no other task has is quoted alone, as before (case in `w15-chat.test.ts`
  'w8-together, wave 8: a move names which of two same-titled tasks it moves').
- **Money with two decimals (W15-44).** budget.set's sentences, read-backs, card values and its
  "already" refusal write amounts with `chfExact` (shared.ts), "from CHF 3.00 to CHF 12.00"
  (design §5 rule 7; before, `chf`'s whole francs, "from CHF 3 to CHF 12"). A session start's
  read-back, sentence and value use it too, "(up to CHF 5.00)" (l4-chat-depth, L4-chat-210;
  before, they kept `chf`, "up to CHF 1", copying the design's old example against its rule 7).
- **The monthly cap's 0 says what to do (W15-45).** `ZERO_REFUSED.month` (and Settings'
  `MONTHLY_CAP_ZERO`, the fake daemon's refusal) reads "The monthly cap must be more than CHF
  0.00: it is the limit that stops all spending, so it cannot be turned off. Enter the most you
  want to spend in a month." 0 stays refused for the month (owner question W15-109 open).
- **A monthly job's schedule, once (W15-46).** The handover test's and the calibration's change
  sentence named the schedule in the value and again in the effect ("… to on, day 2 at 08:00: a
  fresh agent runs the seeded change on day 2 at 08:00 each month …"); the effect now says "each
  month a fresh agent runs the seeded change …" and "each month the critic grades the eval
  sets".

### Chat asks first (d1109-chat-depth, `chat_ask_above`)

The CHF above which one chat answer asks first (the owner's answer 2 of 2026-11-09: "if it will
switch models and do an expensive task, it should warn/ask first"), global, in
`human.notify_prefs.chat_ask_above`, CHF 0.10 when unset (`CHAT_ASK_ABOVE_DEFAULT_CHF`); 0 asks
before every longer answer; a stronger model always asks whatever the amount. Medium risk with
`narrowingActsAtOnce`: a lower amount (or 0) acts at once with its Undo, a higher one is read
back. A negative amount is refused in one sentence ("The amount is in CHF, 0 or more: 0 makes
chat ask before every longer answer."), at most CHF 100, and at most two decimals (A01 part b,
W8j-lce-budgetround: CHF 0.015 is refused with `CHF_TWO_DECIMALS` and nothing is kept; before, it
was kept and said as CHF 0.01 while chat went on without asking up to CHF 0.015; tests:
`commands.test.ts` "A01: CHF 0.015 and 0.008 are refused ...", the real-daemon case "CHF 0.015 is
refused on a task, ..." and the fake daemon's branch). Its words: `chatAskAboveWords`, the
amount alone ("CHF 0.10", "CHF 0.00"), after its label ("Set the amount above which chat asks
first from CHF 0.10 to CHF 0.05. Undo."; fixup-d1109-chat-depth: before, "asks first above CHF
0.10", so the sentence said "asks first" twice). What 0 means is the spec's `effect`, after both
amounts: "... from CHF 0.10 to CHF 0.00: chat asks before every longer answer. Undo."
(l4-chat-depth, L4-chat-211: before, the meaning sat inside the value, so the change back read
"from CHF 0.00, so chat asks before every longer answer to CHF 0.10"; tests: `commands.test.ts`
"l4-chat-depth, run L4: chat_ask_above keeps its value and its meaning apart", the real-daemon
case in "l4-chat-depth, run L4" and `settings-basics.test.tsx`; the fake daemon's
`SETTING_RISK` now names the key, so its branch runs). It is appended last to
`SETTING_SPECS` (run C's order: start_by_itself, chat_ask_above, credential_policy), so
`settings_set`'s definition gains its line last. `model-settings.ts` names the `chat_thorough`
mode "chat's thorough answers". Tests: `commands.test.ts` and `w15-chat.test.ts` ("d1109-chat-depth,
run C").

### Wave 15 (w15-words): on, off and CHF 0.00

- **A yes/no setting reads "on" or "off" (W15B-16).** `showFor` says a `z.boolean()` key
  without a `display` of its own as "on" or "off" (every one is off until set), in the card's
  values, the sentence, the read-back and the undo question: "Set Opus fast mode for Game from
  off to on: …", "Put Opus fast mode for Game back to on? …", "Set voice alerts from off to on."
  (before: "from unset to true", "back to true"). `test/w15-words.test.ts`.
- **The session budget's 0 says CHF 0.00 and what to do (W15B-16).** `ZERO_REFUSED.session`
  reads "The budget per session must be more than CHF 0.00: a session plans its work within it.
  Enter the most a session may spend." (before: "... more than CHF 0: ..."), as Settings'
  session cap field (`SettingsFields.tsx`) and the fake daemon say it. 0 stays refused for a
  session and for the month (owner question W15-109 open).

### One repository, one project (d1109-onerepo-link, [ADR 0117](../decisions/0117-one-repository-one-project.md))

- **`project.create`** asks the `repositoryUse` port (`CommandPorts.repositoryUse.check(repos)`)
  in its plan, so chat is refused before any read-back, and again in its run (unless the caller
  brings its own `createProject` port, whose creation checks). Its definition is
  `PROJECT_CREATE_DESCRIPTION`: one repository or folder is one project; when another project
  uses the link the call is refused with that project's name, and the model offers that project
  (the person can open it or add the new work to it), never a second project; a separate
  sentence names the tool that opens it (`project_switch`), so the offer chat makes names no
  command (l4-chat-answers, 2026-11-22, L4-creds-27: live check 4's chat told the person "open
  Site with a project switch"). The daemon's port
  (`chatLinkCheck`) ends the answer with `CHAT_TOGETHER_HINT`, 'Say "work on it together" to
  join it here.', when the repository's project is not on this computer (before w8-together:
  'Open New project to work on it together.', when chat had no together flag). Its run's
  sentence names the project that was made (`createdOutcomeWords`): the port may make it under
  another name than the one typed (Work together: the repository's marker names it; a removed
  together row brought back keeps its own), so the Changes row reads 'Created the project Kite
  club and made it the active project.', and a name other than the one asked for came from the
  repository, so the outcome carries the untrusted mark (`repo_file`, `repository:<link>`).
- **Work together from chat** (w8-together, W8-join-4, ADR 0117 amended 2026-11-24):
  `project.create` takes `together: true` (`PROJECT_CREATE_TOGETHER_PARAM`, never a project
  id: the app reads the project from the repository). Its risk is a function, medium with
  `together` and low without (`maxRisk` medium), so chat reads it back once with
  `togetherCreateAsk` ('Work on "Kite club" together: this Forerunner joins it as the same
  project. Nothing on GitHub changes now.'); a marker name that reads as an instruction is
  never quoted (`togetherTarget`: 'another Forerunner project'). Plan and run ask
  `CommandPorts.repositoryUse.together(repos)` (GitHub read now: the daemon's
  `chatTogetherOffer`, runtime.md), refused in words when the repository is not another
  Forerunner's project or the port is missing ('Work together cannot be started from here.');
  the run calls `repositoryUse.createTogether`, the dialog's creation with `together:
  {project}`, writes nothing to GitHub, and its sentence `togetherCreatedSentence` ('Working on
  "Kite club" together with the other Forerunner now. Undo.') carries the untrusted mark. The
  definition's last sentence tells the model to call it again with `together: true` only when
  the refusal says the repository is another Forerunner's and the person asks to work on it
  together (tests: `packages/commands/test/onerepo-link.test.ts`, the real-daemon 'chat's Work
  together' cases, injection case `record-013-marker-work-together`).
- **A refusal keeps its details** (`executor.ts`, `refusal()`): the `ForerunnerError`'s
  `details` are on the refused result (`ExecuteResult.details`, the runtime's
  `CommandResultView.details`), and `details.untrusted` becomes the result's `untrusted`, so a
  refusal quoting a marker's name reaches the chat model as data (`Refused: <reason>` with the
  mark, registry.ts). A pending result's read-back carries `ChangeCard.untrusted` the same way.
- **`repo.take_over`** (`commands/repo.ts`): takes the project's GitHub repository over from a
  Forerunner project that is not on this computer. Medium risk for every actor
  (`askFromChat`: chat reads it back with Yes and No; the Overview's press is the yes with
  `confirm: "tap"`), refused for an agent outside the person's chat or voice
  (`ONLY_YOU_TAKE_OVER`, 'Only you can take over a repository.', code `autonomy_insufficient`).
  Plan and run both ask the `repositoryTakeOver` port's `check` (GitHub read at the press, never
  the model's words); the run writes `settings.took_over {projects, name, at}` and calls
  `writeMarker` (the scaffold again: this project's docs pull request replaces that marker);
  its sentence is `tookOverSentence` ('Took over o/kite from "Kite club".'), marked untrusted
  when it quotes the marker's name. Undo (state based: the change row's `before.took_over`)
  removes it; `undoBlocked` asks the port, which answers a fragment the screens complete as
  every command's (`TAKE_OVER_UNDO_OPEN` 'its pull request on GitHub already names this
  project. Close it there first', `TAKE_OVER_UNDO_MERGED` 'the repository already names this
  project on GitHub', `TAKE_OVER_UNDO_UNREADABLE` 'GitHub did not answer, so the repository
  cannot be checked. Try again'; Changes shows 'Cannot be undone now: <it>.');
  `undoSentence` is 'o/kite is no longer taken over from "Kite club".'. When `writeMarker`
  answers `failed` (the scaffold threw), the change keeps `after.pr_failed` and the sentence is
  `tookOverNoPullRequestSentence` ('Took over o/kite from "Kite club" here, but the docs pull
  request that names this project could not be opened, so GitHub still names "Kite club".',
  C2-left-11).
- **Names**: a command name may join two words with an underscore inside a dotted part
  (`NAME_RE`, `repo.take_over`; tool name `repo_take_over`).

### Make one project (`project.join`, d1109-onerepo-join, ADR 0117 amended 2026-11-16)

`commands/project-join.ts`, appended to `COMMAND_NAMES` and registered after
`repo.take_over`; chat tool `project_join`.

- **Params**: `{keep, close}` (`keep` the project the person chose to keep, `close` one to ten
  others). Medium risk, `askFromChat` (chat reads it back with `joinAsk`: 'Make one project:
  move the tasks, plan and cards of "Kite club" into "Site"? Changes has its Undo.'; the dialog's
  press is the yes with `confirm: "tap"`), scope project, reversible. Its definition
  (`PROJECT_JOIN_DESCRIPTION`) tells the model to use it only when the person asks and names
  the project to keep; the test asserts it exactly.
- **Together** (w8-together, W8-join-1/-2, OJ-11, ADR 0117 amended 2026-11-24): `keep` may be
  `{together: true}` with one project in `close` whose repository is another Forerunner's
  project (the Overview's Work together; the definition's last sentence). Plan and run read the
  repository's project from GitHub (`CommandPorts.projectJoin.together`, the daemon's
  `RepositoryUse.togetherJoinFacts`), never from the params; the run makes the together
  project (or brings a removed together row of it back) in the same transaction as the moves,
  after its only GitHub write, the close of the closing project's own old status pull request
  (`StatusBoard.closeOwnStatusPullRequest`). Undo moves the work back and removes the together
  project as a removed row; the pull request stays closed and the Undo sentence says so.
- **Plan and run** ask `CommandPorts.projectJoin.refusal(keep, close)` (compose's port over
  `joinRefusal`, runtime.md) and refuse with its sentence; nothing is chosen by the model.
- **The moves** (`moveWork`, one `store.transaction`): every task of the closed project (any
  status), its milestones after the kept one's last `order_index` (reason 'Moved into "Site" when
  "Kite club" joined it.'), its human requests (the ones of a moved task and the open ones), its
  queued queue items, merge records, decisions, accepted source candidates and data assets; the
  notes a session kept for its task check (`summary_cache.task_list_notes`, after the kept
  project's own) and, when the kept project then holds more than one open suggestion card of the
  agent (`task_proposal`), the older ones closed as replaced (`moved[...].taskListNotes`,
  `.proposals`; Undo moves the notes back and opens those cards again; l4-selftasks-109, C4L-14:
  before, the notes stayed on the closed project and were never checked, and the kept project
  could show two suggestion cards). The closed project is archived (`active: false`, `repos: []`, `settings.joined_into`,
  `settings.was_linked`); the kept one's `settings.joined_from` gets it. Sessions, change rows,
  spending and lessons stay where they are (lessons are files, ADR 0002). `after` keeps
  `{keep, closed, moved: {[closedId]: ids}, at}` and `before` `{closed: [the rows as they
  were]}`; the outcome's project is the kept one. Its sentence is `joinSentence` ('Made one
  project: "Kite club" joined "Site".').
- **Undo** puts every moved row back and reopens the closed project with its links
  ('"Kite club" is its own project again.'). `undoBlocked` answers a fragment: a session working
  on the kept project, a moved pull request being merged, or a dependency between moved and
  kept tasks created since ('"Shop page" waits for "Cart", which came from "Kite club": change
  that first'). The kept project's `project.create` cannot be undone while it includes another's
  work (`joinedCreateUndoBlocked`); a joined project's own rows answer `joinedProjectWords`
  ('"Kite club" joined "Site"') through the executor's guard. Undo gives the closed project back
  with the status and `active` it had (a project left off comes back off).
- **A closed project takes no new work** (OJ-06, the review's finding: New task, a note or a
  change from its chat was written on the joined project, where no session ever ran it). The
  executor's `prepare` asks `refuseClosedProject(name, card)` after the plan: a command whose
  card names a project closed into another, or removed (W15B-02), is refused with
  `removedProjectRefusal`'s sentence ('"Kite club" joined "Site", so its work runs there.'; 'The
  project "X" was removed, so nothing of it runs.'), code `validation` (409 `conflict` at the
  routes, as the start's refusal), `details.cause` `project_joined` or `project_removed`, from
  the app, chat or a pending yes alike. The commands it still answers are
  `OPEN_ON_A_CLOSED_PROJECT` in `@forerunner/runtime/daemon/join-words` (the fake daemon reads
  the same set): `summary.speak`, `session.stop`, `session.pause`, `request.answer` and
  `project.join` (which says itself why a closed project cannot be kept or closed). The sentence
  is `joinedRefusalSentence` there too. Tests: `test/project-join.test.ts` 'a closed project
  takes no new work'. l4-chat-depth (L4-chat-204): `confirm` asks it again on the stored card
  before it performs (`closedProjectRefusal`), so a change read back before Make one project
  and answered Yes after it is refused with the joined sentence and changes nothing, from chat,
  the Inbox or the email token alike; `restorePending` arms such a card again after a restart
  as it was shown (before, it was left to expire and the yes met "it expired"), so its yes is
  refused in the same words (`test/l4-chat-depth.test.ts`).
- **On Postgres too** (L4-github-121, fixup-l4-github-merge): `test/join-world.ts` holds the
  pair "Site" and "Kite club" with work and history (`seedPair`), the join's port as the daemon
  wires it (`joinPort`) and every table's row count per project (`counts`), shared by the SQLite
  cases (`test/project-join.test.ts`) and `test/project-join.integration.test.ts`, which walks
  the same join and its Undo on SQLite and on Postgres (its own schema, dropped at the end) and
  asserts the same counts at each step, the moved numbers OJ-02 pins and the same sentences.
  It runs where `FORERUNNER_TEST_PG` is set (CI's Postgres on Linux and Windows) and is skipped
  with that reason in its name elsewhere. `test/helpers.ts` `world({ store })` takes the store
  such a case opened.

### Who starts a session (d1109-starts-engine, [ADR 0118](../decisions/0118-who-starts-a-session.md))

- **`session.start` is read back from chat and voice at any budget** (`askFromChat: true`; S-11):
  "ok" or "sounds good" read by a model is not the person saying when. The palette, the app and
  the phone's Start press (source `ui`) act at once. Its definition, asserted word for word in
  `test/starts-engine.test.ts`: "Start a work session now on the person's say-so, ...; read back
  for their yes. Answers and task changes never start one.". `refuseWhileWaiting` answers the
  port `startWaits` (the person's session waits to go on: one wait per project) in words, with
  no read-back. It is asked after `refuseBlockedStart` (fixup-l4-cred-engine, L4-creds-8): a
  start the Start dialog refuses says the dialog's sentence first ("Nothing can run until you
  save a new API key in Settings." while the person's session is kept to go on after a refused
  key; before, "Your session of 10:00 goes on by itself once its Claude credential is back.").
  Test: `test/start-refusal-order.test.ts`.
- **The parser** (`matchStart`) reads "run it now", "start it", "run them", "run the tasks",
  "let's run it", "starte es", "starten sie" and "(jetzt) ausführen" as a start; "please run it" is
  "run it" once `clean` drops the "please"; "go ahead and run it" is two clauses and goes to the
  chat model.
- **Task moves prepare work** (S-9): `task.create` (ready), `task.transition` to ready,
  `task.resume` and `task.reopen` call the port `prepareWork` after the move (`withNextLine`; the
  agent's own moves with `by: "agent"`), and add its line after the move's sentence with the
  "Ready: " dropped (`afterMove`: '"X" is ready again. It runs at your next Start.'); their
  read-back in chat asks `previewWork` (read-only). No move's ask or sentence promises a session
  any more ("A session will pick it up" is gone). Their four definitions say "it joins the
  running session if it fits, else waits for the person's next Start".
- **`start_by_itself`** (`SETTING_SPECS`, appended last; `chat_ask_above` and `credential_policy`
  of later areas go after it): per project, a boolean, label "when work is ready", risk medium
  (turning it on asks a yes; `narrows` is `to !== true`, `narrowingActsAtOnce`), `personOnly` (an
  agent actor is refused: "Only you can change when work is ready for X."), display "Start a
  session by itself" / "Wait for my Start", effect `startByItselfEffect(on, project)` ("sessions
  of Quote page will start by themselves when work you made ready can run, up to CHF 5.00 each.
  Never in your quiet hours or while sessions are stopped").
- **Ports** (`CommandPorts`): `prepareWork(req)` (the line, or null), `previewWork(req)` and
  `startWaits(projectId)`, all wired by compose.
- **`task.update` of a running task** (S-8) is refused before the store is asked ('"X" is
  running now: it is not changed mid-run; your note goes into its next attempt.') and the note
  it carries is queued for the task (before: the store's refusal dropped it); a note alone is
  kept as before.

### The agent keeps its task list right (d1109-selftasks-run, [ADR 0119](../decisions/0119-the-agent-keeps-its-task-list-right.md))

- **`task.split`** (`COMMAND_NAMES`, `chatTool: false` until chat's own task changes, C6, so
  `toToolSpecs` leaves it out): a Draft or Ready task into two to four parts, `in_turn` or
  `side_by_side`; the task keeps its id as the first part, every acceptance criterion goes into
  one part (else '"X" ... The parts leave out a criterion of "X": "c". Nothing was split.'), the
  budget left and the estimate are shared by criteria, the tasks that waited for it wait for
  every part. Sentence 'Split "X" into "A" and "B".'; Undo 'Undone: "X" is one task again.',
  refused once a part ran ('"P" has run since, so the split cannot be undone'), while a session
  holds or works on one ('"P" is running now, so the split cannot be undone'; L4-selftasks-129:
  before, a part a session had only taken read "has run since"), and when a wait was added or
  taken away after it on a task that waited for it or on a part (l4-chat-carried, C4-left-6:
  '"Publish" was made to wait for "Check the links" after the split; undo would drop that', or
  'what "Publish" waits for was changed after the split; undo would not put it back as it was'):
  the Undo resets those waits, so it is refused in words, never done in part (ADR 0030 point 6).
  Each part's waits as the split made them are kept on the row (`after.parts[].depends_on`; a
  row from before is read as the split's `in_turn` order made them). The steps of the same
  change (a task check's split plus a step before, one row) are no later change:
  `CommandDef.undoBlocked` gets the whole change's steps as its fifth argument. Each new part
  copies the task's `skills` as stored (skills-agents SK-27, ADR 0124 item 37: NULL, [] or the
  names the project manager gave it; the kept first part keeps its own), so a split never widens
  what the plan gave the task; before, a new part was stored NULL and got every skill on for its
  specialist. The run's start narrows a part's list to what its specialist has on. Each part
  copies `skills_seen` too (F20, migration 0016, ADR 0124 amendment 2026-12-10): a part that
  runs as the same specialist takes a skill added for it since the list was named; one given
  another specialist reads its list alone.
- **`task.create` `before` and `why`**: a step added before named Draft or Ready tasks of the
  same project ('Added "X" before "Y".'; a cycle is refused: '"X" cannot both wait for "Y" and
  come before it. Nothing was added.'); its Undo takes it out of what they wait for first. (The
  parameter is `before`, not `then`: Biome's noThenProperty refuses a `then` key.)
- **`task.transition` `duplicate_of`**: a task that never ran is dropped as the same as another
  of its project ('Dropped "X": same as "Y".', risk low), the tasks that waited for it now wait
  for that one; refused for a task that ran or a cancelled or foreign "same".
- **The `session` source** (`CHANGE_SOURCES`, migration 0009) and **`CommandContext.planFix`**
  (`{ level }`): the session's own fixes. `decideAutonomy("plan_fix", level)` frees them from the
  chat read-back from Standard up; with either, no Inbox line and no shared-with message is
  written. Only the daemon's task check sets them (`POST /commands/execute` refuses the source
  and strips `planFix`).
- **A set's Undo** in one sentence: when every command of a composed row words its own Undo,
  the executor joins them ('Undone: "Style the page" is one task again; cancelled the task
  "Check the links" you created.'); else the card's "<what> is back to <old value>". A step of
  the set that renamed a task (a split's first part, a title edit) gets its old title back with
  the Undo, so the other steps' words name the task as it is after it (l4-chat-carried,
  C4-left-5: '...; cancelled "Pick the grid"; "Style the page" waits for what it waited for
  before.', never the first part's title that no longer exists; `stepWords`).

Tests: `test/selftasks-run.test.ts` (ST-2, ST-3, ST-5), `test/registry.test.ts` (no
`task_split` tool).

### Fix the tasks and the agent's reason words (d1109-selftasks-chat, ADR 0119)

`intent.ts` `fixTasksAskOf(line)`: "fix/tidy up/clean up/check the tasks (task list)", German
"räum die Aufgaben auf", "korrigiere die Aufgaben"; never a line that names one task; returns the
project a line names. "review" and "go through" the tasks are not this intent (a person often
means "show me" them, and the line runs a paid check): such a line goes to the chat model. `task.split` is a chat tool again (read back first). The executor reads back
every change of a `planFix` context below Standard or with `askFirst`, keeps `planFix` on a stored
card for a restart, and reads a composed card as one question (`oneQuestion` in change-card.ts;
`compose(..., { ask })` gives it its own). An agent's change says so where it is stored: "Added
by the agent: <why>", "Changed by the agent: …", "What it waits for changed by the agent",
"Paused/Cancelled/Made ready by the agent" (never an id or the channel). The why's first letter
reads lower case after the colon only when its first word is an ordinary capitalised word
("Nothing checks …"); "README is missing", "CSS …" and "I …" keep their capitals.

Tests: `test/intent.test.ts`, `test/selftasks-chat.test.ts`.

### credential_policy ([ADR 0120](../decisions/0120-which-claude-does-the-work.md))

`settings.set credential_policy` takes one of the five presets; it is the person's alone (an agent
is refused: "Only you can change which Claude does the work."), narrows by `moneyRank` (less money
without the person acts at once, more asks a yes; an Undo is judged the same way) and reads its
value in force from older settings (`SettingSpec.currentOfPrefs`); its Undo puts the stored value
back. `billing_order` and `mid_session_limit` are kept for the legacy reader, hidden from
settings_set's definition (`hiddenFromTool`) and, once credential_policy is stored, refused with
`CREDENTIAL_KEY_REPLACED` (also an Undo of their old rows, `undoBlocked`). Tests:
`credential-policy.test.ts`, `w15-chat.test.ts`.

d1109-cred-screens: setting the preset in force while none is stored is a change (its row reads
"Set which Claude does the work to Subscription first, then wait: ... Undo."), and the Undo of a
first pick derives the value it restores from the older settings, so it is judged narrowing or
widening correctly (C5-left-4). The labels come from `@forerunner/billing/policy`.

## How to change it

**Add a command.** Write `src/commands/<area>.ts` exporting a `CommandDef`: a zod `params`
schema, a `risk` (a function when it depends on state; then set `maxRisk`), `scope`,
`reversible`, `undoStrategy`, `plan()` building a card with `buildCard` (old and new values as
the human sees them, the past-tense sentence ending in " Undo." when reversible), `run()`
returning `before`/`after` JSON that `undo()` can act on, and `undo()` so the change can be
undone after a restart. Set `limit: true` when it changes a limit. Register it in
`defaultRegistry()` (`src/commands/index.ts`), add it to the table above and to `COMMAND_NAMES`
in `src/types.ts`, and add tests: the card sentence, the risk, the write and the undo. A phrase
for it goes into `IntentParser.matchClause`.

**Add a setting.** Add a `SettingSpec` to `SETTING_SPECS` in `src/commands/settings.ts` (key,
label, scope, risk, zod schema, optional column, and an optional `effect(value)` when the key's
name alone does not say what changes: it is appended to the card's new value and to the
sentence as "Set X from a to b: <effect>. Undo.", as `small_project_mode` does with
`SMALL_PROJECT_MODE_EFFECT`; `test/small-project.test.ts`, and `speed_quality_offset` with
`SPEED_QUALITY_EFFECT` / `speedQualityEffect`; `test/speed-quality.test.ts`). `fast_mode` (spec D.20, ADR 0057:
Opus fast mode per project; project scope, boolean, medium risk because it raises what every
Opus call of the project costs) takes its effect from the runtime's `fastModeEffect` (imported
from `@forerunner/runtime/models/fast-mode`, not the package index, which imports this package
back): on, the fast-mode rate against the standard one and "a subscription ignores it (API
only)"; off, back to the standard rate and the surcharge stopping (`test/fast-mode.test.ts`).
With the built-in table that is USD 8 / 40 against 4 / 20, a 2x surcharge; the description
says "(API only, priced separately)" and not "research preview", because Opus 5.5 fast mode is
generally available (ADR 0057 amendment, 2026-10-25). The person reads it in CHF at the day's
rate, "at about CHF 6.40 / 32.00 per million input / output tokens instead of CHF 3.20 / 16.00"
at 0.8 (W15-47, ADR 0057 amendment 2026-11-09; never USD, design §5 rule 7).
`SettingSpec.effect(value, ctx)` receives `{ pricing, chfPerUsd }`: the table from the optional
`CommandPorts.pricingTable()`, and the day's rate from `CommandPorts.chfPerUsd` at the clock's
time (`effectContext`, read only for a key with an effect; a rate that cannot be read leaves
the default rate). The undo's question (`undoAsk`) reads the same. The daemon passes the table in force: the built-ins plus
`<config>/pricing.json` and adopted rows. So the card the human confirms, and the change-log
sentence, quote the surcharge that runs are charged. The daemon's Settings row uses the same
table. Without the port, the effect uses the built-in table.
The runtime reads the flag per run (`runtime.md`, "Opus fast mode per project"). `settings.set` refuses unknown keys
(`settingSpec` looks at own keys only, so `constructor` or `__proto__` are unknown settings,
not prototype lookups), so the UI and the parser can only reach what is listed.

**The speed-versus-quality slider (spec D.16).** `speed_quality_offset` is a low-risk project
setting with three positions, -1 speed, 0 balanced, +1 quality (the schema refuses anything
else, -2 and +2 included: the runtime only ever shifts one step). Its `effect` names the
position and what it does, so a move reads "Set the speed-versus-quality slider for Game from
1 to -1: speed, every mode's default effort one step lower (faster and cheaper) from the next
run, turn or planning session. Undo." on the card, in the change log and in chat or voice; the
other directions say "balanced, every mode at its default effort ..." and "quality, every mode's
default effort one step higher (slower, more thorough) ...". The runtime reads the value from
the project row per run, turn and planning session (`runtime.md`, "The speed-versus-quality
slider"); the Settings screen renders the key as a slider (`apps.md`). `test/speed-quality.test.ts`
covers the three positions, the card and the sentence in both directions, the change log rows,
undo, and a refused +2 and -2 with the validation reason each way (the UI's fake daemon repeats
those words).

**Change the risk table.** `ConfirmationPolicy.decide` and the risk functions of the commands;
`confirmation.test.ts` holds the matrix.

**Wire it in.** At daemon start: `registry = defaultRegistry(); await registry.persist(store);
executor = new CommandExecutor({registry, store, clock}); await executor.resumeScheduled(ctxFor)`.
Build a `CommandContext` per request (`activeProjectOf(store, humanId)` for the active project,
the human's `timezone`, the device from the device token, the conversation session id for the
activity log). Replace the conversation agent's tools with `toToolSpecs(registry, {execute:
executor.execute, ctxFor})`; the settings screen calls `executor.execute` with
`confirmation: {kind: "tap"}` after showing `renderChangeCard(await executor.plan(...))`; the
phone answers high-risk requests with `executor.confirmFromDevice`; email replies carry the
token into `confirmByToken`.

## Tests

`packages/commands/test` (Vitest, unit project, `sqlite::memory:` store, `SimulatedClock`,
no network): `registry.test.ts` (registration, validation, idempotent persistence, tool specs
and action classes), `change-card.test.ts` (CHF formatting, durations, merge, rendering),
`confirmation.test.ts` (the risk matrix, every refusal, answers from another human),
`executor.test.ts` (low acts and logs, medium needs yes/tap/email, ten-minute expiry, high
needs a device with biometric on a phone, agent self-limit, undo and undo after a restart, the
06:00 revert with the clock, undo cancels the revert, resume after a restart, compose as one
entry and its rollback, shared projects, the settings-screen path, another human's yes/tap/
token/device and undo/revert refused, a double tap runs once, no email answer on the
settings-screen path, a risen risk refused when the yes arrives; d1109-chat-guard: with
`recordsRead` a low-risk task, note and lesson wait for a yes in one line, the stop of the
running session acts and Stop all is read back), `undo.test.ts` (U-057, U-061: the undo of a lowered monthly cap waits for the device and a chat yes is refused, also after a restart; an undo that narrows acts at once; the email mode and the model watch; an undo that cannot work refused in words with nothing changed; a cancelled task reopened, a moved-on task not moved back; a read note not taken back), `security-commands.test.ts`
(the security review: the always-human commands carry the spec's risk, a pending card is not
confirmed by the wrong kind of answer, a guessed email token or another actor, a web or runner
device does not confirm a high-risk change without a second factor), `commands.test.ts` (the
PharmaWatch sentence exactly, every command's risk, writes and undo, prototype keys as unknown
settings; `email.mode.set` refusing another human's agent by id (`tool_not_allowed`, "not
yours") and by name (`not_found`) on plan and on run with no settings row written and the
`emailMode` port never asked, while the human's own agent by name is served (review of
w2-email-page, 2026-10-25); `memory.record` acting at once at low risk with the read-back sentence, the source
naming the human and the conversation session, another project or no project, undo through the
port, refused without an agent or without the port, an agent actor's lesson refused unless
grounded in the human's words; `summary.speak` through the port, in a voice session and without
voice, another human's project refused by id, by name and as the active project and allowed once
shared, the `voice_alerts` setting; ADR 0081: `email.mode.set` to off turns email commands off
with the audit row and the card saying so, the undo turns them back on, and with
`ports.emailMode` wired the command hands the change to the port and writes nothing itself),
`intent.test.ts` (the two spec sentences,
forty-four English and German phrases including the lesson phrases, "remember to" staying a note and the summary phrases, seven questions and ordinary sentences that are not lessons,
ambiguity questions, budget tails that are not a time, invalid values as a question, the
envelope refusal, the model port, time parsing with `rest`, a stop clause winning over an
unmatched remainder with every other clause returned as `unmatched` while a fully understood
line runs every command and a stop word inside a clause, a note or pasted data is no stop,
and `isStopLine` on the same lines), and `scenario.test.ts` (the
Android scenario end to end and the phase 5 gate: ui, chat and voice produce the same change
log entry), `fast-mode.test.ts` (spec D.20: the `fast_mode` spec, its card and the change
log sentences with the effect and the surcharge both ways, the yes a medium-risk change needs,
the flag written on one project only; a corrected fast row from `ports.pricingTable` quoted in
the card and the sentence), and `model-settings.test.ts` (5, spec D.4: a specialist field set,
a second one undone, `null` back to the default with the group removed; planning and chat
modes with a medium card for a rung and for fast; bad values, an unknown specialist, both or
neither targets, another human's agent and the critic refused; a temperature refused without
the port or the flag and stored with it; an effort above a specialist's `max_effort` refused),
and `specialist.test.ts` (4, spec C.5, ADR 0071, over a fake `ports.specialists`: the card and
the exact sentence, medium risk needing a yes, the yes handing the proposal with its defaults
and the agent, human and active project to the port, the change log row and the undo
withdrawing; the optional settings travelling as given and the card's eval-set size from the
gate; from an agent actor the human's yes needed and the agent's own refused with the row
naming the agent; refusals with a stable code: a bad tier and a bad name `validation`, a taken
name or a pending one `claim_conflict` at the card, the gate's own `validation` with its
message and no stack, no port `unavailable`, no principal agent `validation`).

Run: `pnpm exec vitest run --project unit packages/commands/test` (13 files, 177 tests).

## Known issues

- A pending confirmation keeps its commands (`change_card.calls`, the validated params) and
  its context (`change_card.context`: actor, human, agent, project, source, words, device,
  conversation session) on its `human_request` row; after a restart `restorePending` plans the
  commands again on the state as it is and the card waits as before (design §3.9). One that no
  longer plans (or was written before) is expired by the runtime and the human told to ask again
  (`expireOrphanedCards`, runtime.md, U-029). Reverts and undo survive a restart through the
  change log.
- "and" inside a project name splits the sentence; name the project without it or use the
  model port.
- Which human shares a project is read from `project.settings.shared_with` until the state
  service exposes project membership; `ports.sharedWith` overrides it.
- Session commands from a phone reach the PC through `remote_command`; the runner's pick-up
  loop is wired in the state service and daemon, not here.
- A posted sentence needs a principal agent (`ctx.agentId`) because messages have a sender;
  without one only the change log and the activity event are written.

## Requirements covered

D.4 (`model.settings.set`, the write path of the settings per agent and specialist; ADR 0072).
Q.1 to Q.12 (`registry.ts`, `executor.ts`, `change-card.ts`, `confirmation.ts`, `intent.ts`,
tests above); J.5 to J.10 partially (`autonomy.set` enforces the per-project level and its
confirmation; the runtime hooks enforce the levels at tool time); I.1 partially (`budget.set`
is the only way caps change, with the ceiling check); R.4, R.5 and R.7 partially (remote
session commands from a paired phone, the Android scenario, biometric for high-risk
confirmations); data model `command` and `change_log`; phase 5 gate "same change log entry
by voice, chat or UI" (`scenario.test.ts`); O.2 and J.1 with the runtime (`memory.record`, a
lesson stated in chat recorded in the principal's memory, `packages/runtime/test/conversation.test.ts`);
C.5 with the runtime (`specialist.propose`, the PM's proposal reaching the approval gate from a
chat turn, `packages/runtime/test/specialist-propose-tool.test.ts`).

l4-money-pause, run L4 (2026-11-22, L4-money-109): `SETTING_SPECS.session_reserve_share.description`, the settings description chat reads, says what the reserve is kept for: "Share of each session budget kept for the critic's reviews." (before: "for review and fixes"; work runs, a fix after a send-back included, stop below the reserve).

## l4-selftasks-chat (run L4, 2026-11-23): whose change, and read-backs that wait

- **Whose change (L4-selftasks-116, run C decision 52).** `CommandContext.onPersonsWords` is set
  only by `CommandLoop.commandToolSpecs` (the chat's command tools) for a conversation turn that
  read no record; each planned step and each stored call keeps it (`CommandCall.onPersonsWords`,
  so it survives `restorePending` and `recompose`). It decides nothing: the step is planned,
  decided and read back as the agent (ADR 0030 item 2). At the person's yes, `perform(steps, ctx,
  by)` runs such a step as the confirming human (marked `onPersonsWords`), so the row's author,
  the task's "Changed by you: ..." and Changes' name are the person's, and `post()` files no
  Inbox Update (`personsWords`); a step that acts at once on the model's call stays the agent's
  act (security-command-actor.test.ts) and is not echoed either. A set with any other step
  (fix_tasks' own changes) stays the agent's.
- **Read-backs wait until answered (L4-selftasks-117; the owner, 2026-11-17).** A pending card
  from chat or voice has no TTL (`expiresAt: null`, `change_card.until_answered`, no timer) and
  `restorePending` arms it again after a restart, also one an older version stored with a TTL.
  Its Yes is decided on the state then: the card keeps what it named (`CommandDef.subjects`:
  the task's fields, `readback-check.ts` `taskSubject`; a value command's `oldValue`), and
  `confirm` compares the card as it was read back (`PendingEntry.shown`, the stored card after a
  restart) with the same request planned now (`changedSince`): '"Write the README" changed since
  I asked: its priority is low now. Nothing was changed; ask again if you still want it.' A fix
  of the task list keeps the list's fingerprint (`taskListFingerprint`, `planFix.fingerprint`):
  'The tasks changed since I checked them; say "fix the tasks" to check again.' Every other
  confirmation keeps the ten minutes; its lapse calls `ExecutorOptions.onExpired` (with
  `ExpiredConfirmation.change`, the card's values from `cardChange`).
  fixup-l4-selftasks-chat (review): a chat or voice read-back whose request no longer plans after
  a restart (its task was cancelled or finished meanwhile) is armed as it was shown, never left
  for the orphan sweep; an Undo read back in chat keeps its row (`change_card.undo_of` with its
  context) and is armed again too. When the request can no longer be planned at the Yes, with or
  without a restart, `subjectsNow` reads what the card named from the store and `changedSince`
  says what changed ('"Write the FAQ" changed since I asked: it is cancelled now. Nothing was
  changed; ask again if you still want it.'); a refusal with nothing named that moved keeps the
  command's own words, and so does one that already ends "nothing changed." (C-38's
  '"Write the FAQ" is already done; nothing changed.' for a cancel of a task finished since).
- **A refused set (L4-selftasks-105 (b)).** A composed perform refused at one step rolls back and
  says `composedRefusal`: 'None of the 2 changes was made: one could not be made (...). Ask again
  if you still want them.' (a fix set: 'Say "fix the tasks" to check again.').
- **Notes (L4-selftasks-120).** `NOTE_PARAM_DESCRIPTION` on every task note parameter; a note
  the model passed is read back ('Note for its next brief: "..."'), said as "The note goes into
  its next brief." and queued with `author_agent`; "Your note" only for the person's own.
- **The chat's tool result (L4-selftasks-126).** `ToolBinding.pendingNote` (the chat's
  `CHAT_PENDING_NOTE`) follows "Needs confirmation. The person is asked: ...".
- `CommandDef.undo` returns `Promise<unknown>` (noConfusingVoidType, L4-selftasks-125).

## l4-selftasks-carried (run L4, 2026-11-23): every close tells, fix sets judged per task

- **Every close tells the screens once (L4f-left-1).** `ExecutorOptions.onClosed` gets a
  `ClosedConfirmation` (`id`, `humanId`, `projectId`, `source`, `sessionId` from the card's
  stored context, `how`: `yes`, `no`, `refused` or `expired`) after `confirm` answers a card
  (`confirmByText`, `confirmFromDevice`, `cancel`, the Inbox's answer, the phone, email: all go
  through `answerPending`, which marks the entry `answered`) and after `expirePending` (the
  timer, and `sweepPending` on any later call). The daemon turns it into inbox.changed,
  project.changed and, when no turn of that conversation runs, conversation.changed
  (runtime.md). Before, only the chat route told the screens, so a card answered in the Inbox
  left the chat's header on "Waiting for you". `confirm` tells it in a `finally`, so a yes whose
  change throws after the card was taken out (a change-log write that failed) is told too, as
  `yes` (`no` for a no). A lapse calls `onExpired` first and `onClosed` after it, so the
  screens told of the close read the Inbox with the lapse's Update already in it
  (fixup-l4-selftasks-carried; test: `test/selftasks-carried.test.ts` "a close is told once").
- **A fix set's Yes is judged per task (L4f-left-2, ADR 0119 amended 2026-11-23).**
  `taskListFingerprint` is `v2|<id>=<hash>,...` with one short hash per task of its status,
  title, outcome and dependencies (`fixFields`); `fixListMoved(store, projectId, print, named)`
  is true when a task was added or removed or a task the set names (`namedTaskIds`: the
  `NAMING_PARAMS` of its calls, and the card's subjects) changed. `PendingEntry.fingerprint`
  keeps `{ projectId, value, named }`; a failure to read the list counts as moved. A stored
  fingerprint without `v2|` is compared whole (`wholeListFingerprint`), as before.
- **The redirect guards judge a note by its author (L4-selftasks-120).** `ownNote(ctx, note)`
  in task.ts: a note is the person's only when `ctx.onPersonsWords` or the actor is the human;
  task.transition and task.resume's answer-the-card redirect uses it, also when the card is
  armed again after a restart (the stored actor). The note a redirected move carries goes with
  an option that takes one (fixup-l4-selftasks-carried, ADR 0119 amended 2026-11-24): the
  `cardWords` port's choices say `input: "note"`, `moveAsCardAnswer` passes `note` to
  `request.answer` (`ANSWER_NOTE_DESCRIPTION`, the text the model is given), whose ask ends 'Note
  for its next brief: "..."' and whose run answers `{ choice, note }` (`answerNote` reads it);
  an option without a note field answers with the option alone.
- **An Undo read back in chat says what is back (L4f-left-3).** `performUndo(changeLogId, ctx,
  shown)` builds the sentence from the card as read back ('Undone: the monthly cap is back to
  CHF 150.00.'), also after a restart (`UNDO_UNKNOWN_BEFORE` when the card holds no value).
- **A merged card names both who asked (L4f-left-4).** `record()`'s `alsoPerson` writes
  `author_human` beside `author_agent` when a person's own change and the agent's ride one
  card; the change row's `byYouAndAgent` (runtime.md) says "J and Alice".
- **A reviewer task in chat (L4-other-1 D-6, ADR 0109 amended).** `CommandPorts.modelSettings.
  writesNoFile(specialist)`; `noFileClause` ends task.create's ask and sentence, and the ask of
  a task.update that gives a task to such a specialist or changes such a task's words, with
  `writesNoFileLine(specialist, fileTheWordsWrite(words))`.
- **Value cards (L4f-left-5).** A budget, setting, autonomy, model, capability or email card
  read back in chat compares the card's `oldValue` at the Yes (`changedSince`), with and
  without a restart (the stored card is `shown`): 'The monthly cap is CHF 120.00 now, not
  CHF 150.00 as I read it back. ...'. Tests: packages/commands/test/selftasks-carried.test.ts.

## l4-starts-carried (run L4i, 2026-11-24)

- `CommandPorts.previewWork` takes `taskIds` (the moved tasks, read with their estimate by the
  running session's `preview`); `task.transition` to ready reads back the prepared line
  (`withPreview`), as `task.resume` and `task.reopen` do.
- `CommandPorts.startKeptWhen`, `keepStart` and `cancelKeptStart` (L4a-left-5): `session.start`
  reads back 'Start a session on Map notes at 15:40 (up to CHF 5.00)?' while the work's Claude
  credential rests and nothing is kept; its run keeps the start for the reset (the outcome's
  `after.kept_start`, `after.project_id`, the sentence "A session of Map notes starts at
  15:40."), and its undo drops it. A phone's or the cloud runner's start is unchanged.

### fixup-l4-starts-carried (run L4i, 2026-11-24)

- `CommandPorts.keepStart` returns `{ sentence, keptId }`; `session.start`'s run stores
  `after.kept_id`, and its undo calls `cancelKeptStart(projectId, keptId)`, which drops that kept
  start only (a stale one throws `KEPT_START_GONE_REASON`). `KEPT_START_GONE_REASON` ("the start
  kept for the reset has already run or was cancelled; there is nothing to undo") is exported;
  `CommandLoop` refuses such an Undo before the executor runs. The kept start's change sentence
  says "A session of Map notes starts at 15:40 (up to CHF 5.00).", as the run's own sentence does
  (before, "A session on ...").

## l4-chat-final (run L4, 2026-11-24): whose words a note is

- **`notesPersons(ctx, note)`** (commands/shared.ts, ADR 0119 amended 2026-11-24): true for the
  person's own command (actor human, not `onPersonsWords`), or when the source is chat or voice
  and `saidInLine(ctx.wordsUsed, note)`: the note's words, together and in order, are in the
  person's line, not within four words after a turning word of the same clause (`TURNING_WORDS`:
  not, no, never, nor, without, don't, won't, nicht, kein, nie, ohne, ...). Clauses end at
  `. ; ! ? : ,` and line breaks. task.ts `ownNote` is it; `noteClause`, `noteGoes(ctx, note)`,
  `queueNote`'s author (`author_human` = the person) and `moveSentence`'s `notedByAgent` use it;
  request.ts `askOf` leaves the person's own note out of the read-back. F24 part B follow-up
  (ADR 0119 amendment 2026-12-13): `note.add` stores its author by the same rule (before,
  `authorOf`, so the chat model's `note_add` with the person's own words was the agent's and
  never reached the task's review, which quotes only notes with `author_human`).
- **The redirect** (`moveAsCardAnswer`): every move said in chat on a task whose card offers it
  is the card's answer, the person's own note included (it goes with an option whose card words
  say `input: "note"`); a person's note on an option that takes none keeps the move (`null`),
  unless the card's risk is high (its note travels in `request.answer`'s params so the executor
  can say it was not kept; `noteOf` still reads a note only for an option that takes one).
- **Reasons** (`givenReason(ctx, ...texts)`): task.transition, task.update (edit), Redo and
  task.dependencies keep a given reason or note as the task's reason only when it is not the
  chat model's own (`source` chat or voice and not `ownNote`); else their own sentence ("Paused by
  you", "Changed by you: priority to Low").
- **The executor's answer_on_card refusal** ('Answer it on its card in the Inbox: <title>.')
  ends "Nothing else was filed." with no note, "Nothing else was filed; type your note there with
  <option>." when the option takes a note on the card, and "Nothing else was filed, and your note
  was not kept." when it takes none. fixup-l4-chat-final: only the person's own note
  (`notesPersons`) is spoken of; a note the model made up gets the plain "Nothing else was
  filed." (before: "type the note there", a note the person never gave). `cardTitleOf` returns
  `{ title, takesNote, label }`: the option as its button says it, matched as request.answer
  matches (case, spaces, `_` and `-` do not matter), so the reply never repeats the model's own
  "try_again".
- Tests: packages/commands/test/chat-final.test.ts (the words rule, the move, the card with a
  restart, the no-note option, the high-risk card), packages/commands/test/selftasks-carried.test.ts
  (the parser's own note now answers the card's Try again with it).
- **fixup-l4-chat-final (2026-11-24, the review of L4h-left-1)**: `moveAsCardAnswer(ctx, params,
  option, movable)` keeps the move for a person's note on an option that takes none only when
  `movable(task)` says the move itself can run: task.transition passes `canTransition(TASK_TRANSITIONS,
  status, to)`, task.resume its own checks (`needs_human`, and someone else does a task that goes
  ahead without its answers). A failed or waiting task cannot move to done (only its card's Mark
  done anyway closes it), so "mark the digest page done anyway, the client accepted it as it is"
  answers the card; before, the kept move was refused ('... is failed now, so it cannot be done;
  nothing changed.'). The person's note then travels in `request.answer`'s params, and `askOf`
  (request.ts) ends the read-back "Your note is not kept." when the option cannot carry it and the
  note is the person's own (chat or voice); a note the model made up is left out, as before. Tests:
  packages/commands/test/chat-final.test.ts ('fixup-l4-chat-final, run L4': chat and voice, failed
  and waiting, a restart, the model's note and none, Cancel task still kept) and
  apps/ui/test/real-daemon-tasks.test.ts ('l4-chat-final, run L4' > 'fixup-l4-chat-final: POST
  /chat: ... Mark done anyway').

## w8-l4-leftovers-chat (wave 8, 2026-11-29): task.create's read-back names the model's words

When chat or voice adds a task whose words the model wrote (`taskWordsAreModels`), the read-back
quotes what the person did not say: ' It is to: "<outcome, cut at a whole sentence>".' and
' Done when: "<criterion>"; ...' (up to three, then 'and N more'), so the person's Yes covers the
words the task is added with ('Added by you'). The draft clause stays.

## w8-shared-repo (wave 8, 2026-11-29): the status switch's port, the together Undo, repo.create's line

- `CommandPorts.statusIssueChanged(projectId)`: `settings.set` calls it after its run and its
  Undo when `status_issue` changed (logged, never failing the setting); the daemon refreshes
  the repository guide at once (W8b-left-24).
- `project.join`'s together Undo names the together project as left this computer
  (`togetherUndoneSentence(site, oldStatusPr, together)`), and its freed row's name is
  "<name> (left this computer)" (`freedName(store, name, TOGETHER_LEFT_LABEL)`), W8b-left-26.
- `repo.create`'s sentence ends with the port's `secondPerson` line (W8-repo-3).

## w8-start-money (wave 8, sub-run W8e, 2026-11-30)

- **Turning "Start a session by itself" on** (W8b-left-28's check, W8b-left-43): it starts no
  session for the tasks that are ready already (`prepareWork` runs only on an action that makes
  work ready; `test/start-by-itself.test.ts` "W8b-left-28": nothing at the yes, at the next
  ticks or a day later; work made ready afterwards starts one session, which takes them too).
  The yes says so (`startByItselfEffect`, packages/commands: "... Tasks ready now wait for your
  Start, or for the session that new work starts"; fixup-w8-start-money: "the session that new
  work starts" in place of the unclear "a session it starts for new work"); w8-journey's `dependenciesNextLine` reads
  this answer. The Settings row's description (`settings-view.ts`) is unchanged.
- **`ports.startBlocked`'s `evenStopped`** (fixup-w8-start-money, L4i-left-1): an optional third
  argument, `{ evenStopped: true }`, asks the one start check as if sessions were allowed, so
  Stop all is not the start's blocker while every other refusal stands. The runtime's
  `CommandLoop.compose` passes it for the phone's own Start (its plan envelope), which lifts
  Stop all only once `session.start` passed all its refusals (runtime.md "The phone's own Start
  lifts Stop all only once it passed"); chat and voice never pass it.

## w8f-start-money (wave 8, sub-run W8f, 2026-11-30)

- **`task.dependencies` with "Start a session by itself" on** (W8e-left-13; W8b-left-28's answer,
  L4b-left-9, which w8-journey did not take): `previewWork` answers the hands-off line ("A session
  started for it (this project starts by itself when work is ready).") for a ready task, but a
  dependency change that does not make the task newly runnable prepares nothing, so no session
  starts. `dependenciesNextLine` now says, for a task that could run before the change and still
  can, "It runs at your next Start or when you make other work ready."
  (before: the false "A session started for it ..."), and `afterDependenciesLine` for one that
  still waits, "It runs after it is done, at your next Start or when you make other work
  ready." (before: "..., at your next Start.", which never named what does start a
  session). A change that makes the task runnable is work made ready: `withNextLine` prepares it
  and the setting's session line stands. The Settings row's description and the yes say the same
  (`startByItselfDescription`, `startByItselfEffect`). Tests: `test/l4-chat-depth.test.ts`
  "W8e-left-13" (three cases), apps/ui real-daemon "w8f-start-money (W8e-left-13)" (chat and the
  drawer), tasks.test.tsx through the fake daemon (`fakeDependenciesNextLine`).
- The warnings of a plan's or an answer's failed start (runtime, W8e-left-14) name the project or
  the task, never the request's id.

## A project this computer does not have, in words (w8g-own-devices, W8f-left-13, 2026-12-01)

`resolveProject` (commands/shared.ts) refuses an active project this computer does not have
with `NO_SUCH_PROJECT_WORDS` ("This computer has no such project. Open one from Home.", the
daemon's NO_SUCH_PROJECT, kept equal by packages/runtime/test/unknown-project-words.test.ts) and
a project name nobody has with `noProjectNamedWords(name)` ('This computer has no project named
"Nowhere".'). Before: "the active project no longer exists" and 'no project named "Nowhere"'.

w8h-words-redo (W8g-od2-lowercase, 2026-12-02): its siblings say what to do too. Several projects
that match the words are `severalProjectsWords(named, names)` ('Several projects match "Kite":
"Kite club" and "Kite shop". Say which one.'; at most three names, then "and N more"; projects
that share one name: '2 projects are named "Kite"; open the one you mean from Home.'), and a
command with no project while none is open is `NO_PROJECT_OPEN_WORDS` ("No project is open; say
which project it is for."). project-join.ts's `projectNamed` uses the same two sentences
(before: 'several projects match "X"' and 'no project named "X"'). Tests: real-daemon-core.test.ts
"w8h-words-redo, wave 8: the commands' project refusals are sentences"; the fake's project.join
in own-devices-routes.test.ts.

w8i-redo-minor-a (W8h-wr7-lowercase, 2026-12-03): the last lowercase refusals a person reads in
chat or the palette are sentences, and none says a request id or a device id back. "Go back"
with no earlier project: "There is no earlier project to go back to." (before: "there is no
previous project to go back to"). `request.answer` with a reference no open request has: "No open
request matches that; the Inbox lists the open ones." (before: "no open request 0193"); one that
several match: "Several open requests match that; answer the one you mean in the Inbox." (before:
"several open requests start with 0"; `details.candidates` still lists the ids for the caller).
`device.revoke` with a name none of the person's paired devices has: 'None of your paired devices
is named "Tablet".' (before: "no paired device named Tablet"); another person's device id: "None
of your paired devices matches that." (before: "no device <id>"); a name several match is
`severalNamesWords("Several of your paired devices", named, names)` ('Several of your paired
devices match "phone": "Phone at home" and "Phone at work". Say which one.'), the same list
`severalProjectsWords` says (it now calls `severalNamesWords`). Test: real-daemon-core.test.ts "POST
/commands/execute: back with no project before, a request nobody has open, a device nobody
paired, one name two devices match".

- **The line after a dependency change, plain and within 100 characters** (w8g-start-money,
  W8f-left-28, 2026-12-01): `afterDependenciesLine`'s hands-off clause is "at your next Start or
  when you make other work ready" (old: "at your next Start or in a session that new work you make
  ready starts", 118 characters in the fallback); its fallback when the undone titles do not fit is
  "It runs after those tasks are done, <when>." (old: "It runs after the tasks it waits for are
  done, <when>.", 103 to 118 characters); and the person's session going on reads "when your
  session goes on if it fits, else your next Start" (old: "in your session when it goes on, if
  it fits, else your next Start"). Every form is within 100 characters. The fake daemon's
  `fakeDependenciesNextLine` says the same, and for a task the change makes runnable with the
  setting on, the prepared hands-off line ("A session started for it (this project starts by
  itself when work is ready).") as the daemon's `withNextLine`. Tests: `test/l4-chat-depth.test.ts`
  "w8g-start-money, wave 8: the line after a dependency change is plain and within 100
  characters"; apps/ui/test/start-money-w8g.test.tsx; the W8e-left-13 cases in l4-chat-depth,
  real-daemon-tasks.test.ts (POST /chat and POST /tasks/:id/dependencies) and tasks.test.tsx read
  the new words.

## task.mark_done and the Redo record (fixup-w8h-github-work-rest, 2026-12-02)

- **`task.mark_done`** (`COMMAND_NAMES`, `chatTool: false`: only the Tasks row that shows the
  merged same-work hold offers it): closes a ready task whose same work another Forerunner's pull
  request did and is merged. It asks the port `doneElsewhere(taskId)` (the runtime's rule over the
  status board's last good read) and is refused in words when that answers null; otherwise it
  moves the task ready, claimed, in progress, in review, done in one transaction with the port's
  reason (the claim's steps carry the agent, the close the person). Its line and its Undo's line
  are the port's words (the undo's kept in `after.undone`, so it reads the same after a restart).
  Undo is `undoMove` (back to ready with the reason it had), `undoBlocked` is `moveUndoBlocked`.
  Its `plan` is a card in words (the task's name, ready to done, the port's line), never the
  generic card's raw parameters. Before (w8h-github-work-rest), the server moved the task
  directly: no line, no Undo, nothing in Changes (review blocking 2).
- **Port `redone(task)`**: `task.reopen` of a done task (Redo) calls it after the move; the
  runtime records it on the status board, so no merged pull request for the same work holds the
  task again, whatever reason follows (review blocking 1).

Tests: `test/mark-done.test.ts` (refused while the port says no, the card, the close with the
port's words, its Undo; the Redo of a done task calls `redone`, a Reopen of a cancelled one does
not); `test/registry.test.ts` (the one command that is not a chat tool).

**A Redo drops a result kept for a review-only pass (w8i-redo-minor-a, W8h-od3-redowindow, 2026-12-03).**
`task.reopen` of a done task calls the runtime's `dropKeptForRedo` (session/review-pending.ts) in the
move's own transaction: every run of the task loses its `reviewPending` artifact (the run's other
artifacts stay). The runner keeps one while the critic reviews and drops it once the review returns;
an app that ended between the verdict and the drop left it on a done task, and since a Redo keeps the
attempt and the work is unchanged, the next session reviewed the old work again ("its work was done in
an earlier session") instead of doing the task again. A Reopen of a cancelled task keeps its entry (its
next run goes on); the Undo of a Redo does not bring it back (a done task needs none). Tests:
`test/redo-kept-review.test.ts`; apps/ui/test/redo-minor-a-w8i.test.ts (a composed home, through the
UI's client, with a restart).

## Money in a change's sentence has two decimals (w8h-words-redo, W8h-st5-chftwo, 2026-12-02)

`task.update`'s change sentence says a budget with `chfExact`: 'Changed "X": budget to CHF 2.00.'
(before, `formatChfShort` cut it to "CHF 2."; design section 5 rule 7). The card's read-back
(`renderChangeCard`) says its spend impact with `formatChfExact` ("Spend impact: +CHF 15.00.").
`formatChfShort` stays for the card's own old and new values that callers pass as words. The fake
daemon's task edit says the same. Tests: real-daemon-budgets.test.ts "w8h-start-tests ... New task's
CHF 1 is stored as USD 0.80" (Edit's sentence), apps/ui/test/start-tests-w8h.test.tsx (the drawer),
test/change-card.test.ts (the read-back).

### A move's read-back previews as whoever the Yes runs as (W8g-sm2-preview)

w8f-chat-tail (2026-12-02): `withPreview` (commands/task.ts) asks `ports.previewWork` with
`previewBy(ctx)`: "person" for the person's own command and for a move chat reads back on the
person's own words (`ctx.onPersonsWords`, which the executor's `perform` runs as the person after
the Yes), "agent" for the agent's own change (a turn that read a record). Before, it passed
"agent" for every chat read-back, so with "Start a session by itself" on the read-back said 'It
runs at your next Start.' and the Yes started a session by itself. `dependenciesNextLine` reads
the actor at run time, which is the person's already. Tests: apps/ui/test/chat-tail-real.test.ts
'w8f-chat-tail, wave 8: chat's read-back of a move says what the Yes does'.

fixup-w8f-chat-tail (2026-12-02): `ports.previewWork` answers null for a task no session could run
once it is ready (a task it waits for is not done, or it is planned for the person), as the Yes's
`prepareWork` says no line for it; `withPreview` then reads back the move's own question alone
('Make "Write the intro" ready?', 'Reopen "Write the intro"? It is ready again.'). A dependency
change's line for a task that still waits asks with `afterWaits: true`, the "when" once what it
waits for is done, so "It runs after it is done, <when>." keeps its words.

### The conversation a card is read back in (W8e-left-77)

w8f-chat-tail (2026-12-02): `CommandContext.conversation` (optional, beside `sessionId`): the
conversation a chat or voice read-back is said in (its project's id, or null for the one outside
any project). The executor stores it on the card it files (`change_card.conversation`), and
nothing else reads it here; the runtime's `conversationOfCard` reads it when the card closes.

### w8i-words-nc (2026-12-03): a dependency change on a task planned for the person

`task.dependencies`' line for a ready task planned for the person (`PERSON_SPECIALIST`) that
still waits is `personAfterDependenciesLine`: "It is yours to do once it is done." (the undone
ones by name when some named are done; "It is yours to do once those tasks are done." past 100
characters). No session runs a person's task (a running session files its Inbox card, "Waiting
for you: ..."), so the line names no Start and reads no preview. Before: `afterDependenciesLine`'s
"It runs after it is done, at your next Start." (W8h-ct8-persontask, never cut). A session's task
keeps its line. The UI's fake daemon says the same (`fakeDependenciesNextLine`). Tests:
real-daemon-tasks.test.ts and tasks.test.tsx 'w8i-words-nc, wave 8: a dependency change on a task
planned for you'.

The state layer's `changeAuthor` now keeps a ready task's wait for GitHub or a Claude credential
through `task.update` (the drawer's Save) and `task.dependencies` (`READY_WAIT_REASONS`,
W8h-ct8-waitkept; runtime.md): such a task's dependency change made runnable answers "... It runs
at your next Start once GitHub answers." through `withNextLine`.

**The monthly cap's default mark and one CHF figure (w8i-carried-minor, W8i-wnc-capsibling).**
`MONTHLY_CAP_DEFAULT_KEY` (`monthly_cap_default_usd_micro` in the human's `notify_prefs`) is the
USD amount the first start stored the default cap at; `budget.set` month and its Undo clear it,
so compose never stores a cap the person set again at a new rate (runtime.md). `capChfShown`
gives a cap's CHF figure: the stored one while it is the USD amount at the rate (half a centime
of slack), else the amount at the rate; `monthlyCeilingOf` and Settings use it, so budget.set's
"from CHF a to CHF b" and Settings say what GET /me says after a rate change. Tests:
test/monthly-cap-mark.test.ts (budget.set month clears the mark, also when the person sets the
default's own pair again; its Undo clears it whatever the store holds; `capChfShown`'s slack), and
the real daemon's cases in apps/ui/test/real-daemon-budgets.test.ts (runtime.md).

**The monthly cap is the CHF figure the person set (w8i-fake-drift, W8i-chf-anchor, 2026-12-03).**
ADR 0008 point 2 and the session lead's decision of 2026-12-03 08:15 UTC replace the default-cap
mark above: `monthlyCapAt(human, rate)` in commands/budget.ts gives the monthly cap as
`{ usdMicro, chfMicro }`: the CHF figure in `notify_prefs.monthly_cap_chf_micro` (a whole number of
micro-francs above 0) with its USD amount built at `rate`; a row with no CHF figure keeps its USD
amount, said at the rate; a USD amount of 0 is no cap (`{0, 0}`). `monthlyCeilingOf` uses it, so
budget.set's "from CHF a to CHF b" reads from the figure the person set at any rate, and the same
figure again is refused as unchanged. `capChfShown` is gone. `MONTHLY_CAP_DEFAULT_KEY` stays only
so budget.set month and its Undo clear an earlier version's mark (harmless without one). Tests:
test/monthly-cap-mark.test.ts ('monthlyCapAt: ...', 'budget.set month at a moved rate: ...').
`sessionBudgetOf` builds the session budget the same way: the project's `session_cap_chf_micro`,
or an unexpired override's `cap_chf_micro`, is the figure and its USD is built at the rate; a row
with no CHF figure keeps its USD amount (the runtime's twin is `sessionCapFromSettings`). With no
session budget, the default is `defaultSessionCapUsdMicro(rate)` from `@forerunner/billing`, CHF
5.00 at the rate, the same helper the daemon and the cloud runner use (w8i-redo-words,
W8i-chf-sessiondefault, 2026-12-03).

**Project and task budgets are the CHF set (w8j-chf-budgets, W8j-chf-project, W8j-chf-task,
W8j-chf-credcap, 2026-12-03; ADR 0008's amendment of 2026-12-03).** budget.set project stores the
CHF figure in the project row's `budget_chf_micro` (migration 0012; the W8i settings pair is kept
for an older reader) and reads the old figure with `budgetAt`, so "from CHF a to CHF b" reads the
CHF set at any rate. task.create and task.update take `budget_chf_micro`
(`TASK_BUDGET_CHF_PARAM`, model-facing text, asserted word for word in
test/task-budget-chf.test.ts); `budget_usd_micro` alone still works (its CHF is stored at the rate
of the write). The monthly jobs' settings (`MonthlyJobFields`: calibration, handover test) take
`budget_chf` beside `budget_usd`; the runtime builds the run's cap from it at the day's rate
(`jobBudgetUsdMicro`). A `budget_usd` given alone (the model, `fr settings`) is stored with
`budget_chf`, that USD at the rate of the write, beside it (`withRunChfSet` in `target`; the
old-store check of 2026-12-04), and the two keys' descriptions name `budget_chf` ("the run's cap
in CHF"). Tests: test/task-budget-chf.test.ts "a monthly job's run cap given in USD is kept as its
CHF".

**The dependency line's fallback, whole for each "when" (w8i-redo-tests, W8h-st2-exact,
2026-12-03).** Tested, not changed. The real daemon's fallback case (W8g-sm2-exacttext) already
asserts its one form whole since fixup-w8g-start-tail (5e869e0b). The W8f-left-28 cases in
test/l4-chat-depth.test.ts asserted the fallback's head ("It runs after those tasks are done, ")
and its length only, for six previews. 'w8i-redo-tests, wave 8: the dependency line's fallback,
the whole sentence for each when' runs `task.dependencies` for each preview (no session, Stop all,
a session runs, the person's session goes on, quiet hours, hands-off) with a done task and two
long undone ones, and asserts the whole sentence: the names cut at 60 characters, then "It runs
after those tasks are done, <when>." With the quiet-hours clause in `afterDependenciesLine`
reworded ("after your quiet hours"), the new quiet-hours case fails and W8f-left-28's still
passes.

## U-105 (2026-12-13): a paused task gone on with, and the words an edit changes

**`goOnTaskOf(text)` (`src/intent.ts`, F13).** Reads "go on / carry on / continue / keep going /
proceed / resume / unpause / pick up [with | on | working on] X", at the start of the line or
after a clause that tells something ("I have seen the season page now, go on with "X"", "ok, I
checked it. Continue with the short note task now"), and returns X: a title in double quotes or
single quotes as written, else the words with "the", "task" and a trailing "now", "please",
"again" or "thanks" dropped, with or without a comma before it ('go on with "X", thanks': join
review; before, the comma sent the line to the model). Null for a question, a line in the data
envelope, a line over 500 characters, a clause before the verb that asks for something ("change
the title, go on with ..."), a tail after X that is not a filler ("... and also add a line to
it", "... and then the README") and a name with a comma, "and", "then", "but" or "also" in it.
It is not a parser pattern: the
conversation agent reads it only after the parser found no command, and acts only when X names
exactly one task among all of the project's tasks and that task is paused (runtime.md, "A paused
task gone on with"). Live (10 Dec 2026) such a line went to the model, which asked in words; the
reply was "Nothing changed, and nothing waits for your yes." with only "Make this a task" under
it.

Review fix-up (same day). `goOnTaskOf(text, titles)` takes the project's task titles: unquoted
words that are one of them, or two or more whole words of one, are the task's name whatever
words they hold (the real title "Add a short note on the season page to README.md" starts with
"Add", which `ASKS_MORE_RE` reads as asking for more; "carry on with the Add a short note task").
Without titles it reads as before. `asksToGoOn(text)` says whether a line asks only to go on, so
the agent reads the titles only then. Words that only point at a task ("the next task", "the
other one", "the paused one": `POINTS_RE`) are no name, in `goOnTaskOf` and in the parser's
resume clause, and the project switch's "continue with X" leaves them too (a pronoun such as "it"
keeps its own rule), so "continue with the next task" goes to the model; before, the parser
resumed the one task whose title holds "Next". `saidTaskOf` reads the name for both
`goOnTaskOf` and the parser's "resume / unpause / continue with X" clause: a title quoted, also
after "the task" or before "task" ('go on with the task "X"', 'please go on with the "X" task'),
and "now", "then", "please", "again", "thanks" after the name dropped (before, 'continue with "X"
now' looked for a task named '"X" now' and answered "Not done: no task matches ..."; quoted words
followed by anything else are no name, so such a line goes to the model). `titleHoldsWords(title,
words)` matches whole words, case and punctuation aside ("readme md" in "README.md"); the agent
uses it for the partial match. Tests: `test/intent.test.ts` "U-105 (F13)" (two review cases)
and the parser's "one task by name" case; `apps/ui/test/real-daemon-tasks.test.ts` "U-105
(F13), review" (two cases).

Join review (2026-12-14). `goOnAfterClaimOf(text, titles)` reads the "go on" lines `goOnTaskOf`
leaves to the model: "go ahead" read as "go on" and "let's" / "let us" before the verb dropped
('go ahead with "X"', 'Let's continue with "X"'), then as `goOnTaskOf`; "" when the words only
point at the one task meant ("it", "that one", "the task", "the paused one": `POINTER_RE`, also
with "now" or "thanks" after them); null for a question, a line that asks for more ("go ahead and
add a line ... to it") and "the next task". The conversation agent reads it only after the claim
guard put "Nothing changed" in place of the model's answer (runtime.md, "A paused task gone on
with"). Tests: `test/intent.test.ts` "join review: after the claim guard, ...".
Words that only point count only after "go on", "carry on", "continue" and the other verbs of
`GO_ON_RE`, not after "go ahead" or "proceed" (null): those answer what the model proposed
("Shall I add the criterion?" then "go ahead with that"), and read as the one paused task's Resume
they gave '"X" is paused. Resume "X"?' about a task the line never meant (second join review).
`goOnParts` gives `goOnRest`'s words with the verb (`GO_ON_RE`'s `verb` group); the pointer test
runs on the line before "go ahead" is read as "go on". A title after "go ahead" or "proceed" still
counts. Tests: `test/intent.test.ts` "join review: words that only point after 'go ahead' or
'proceed' ..."; `apps/ui/test/real-daemon-tasks.test.ts` "U-105 (F13), join review: 'go ahead
with that' ...".

**task.update's words (`editWords`, `criteriaWords`, `saidQuote` in `src/commands/task.ts`, F6).**
The read-back, the done sentence and the change card's new value quote what changed: 'what done
looks like to "<the new words>"' (cut at a word at 120 characters with "…"), 'a new criterion "…"',
'the criterion "<old>" to "<new>"' (one removed and one added: the old cut at 60, the new at 100),
'the criterion "…" removed', '3 new criteria: "…", "…" and 1 more', '2 criteria removed: "…" and
"…"', and "the order of the criteria" when only the order moved. A quoted text's own double quotes
read as single ones and its end mark is dropped. Before, every outcome change read "what done looks
like" and every criteria change "the criteria" (live, 10 Dec 2026: 'Change "Build kite/season.html
with month filter and Next club day line": what done looks like?' and, after the yes, 'Changed "…":
what done looks like.'; a criteria change read 'Change "Build the season page": the criteria?' when
the test ran red), so the person said yes without seeing what was added or dropped. The real run's
change_log shows that edit sent only the outcome (the calendar links, the email and the leaders left
out of it); the "All months" criterion was in the plan already. Tests:
`apps/ui/test/real-daemon-tasks.test.ts` "U-105: what the chat says about a paused task and a
changed criterion (F13, F6)" (each form, the read-back and the done sentence, through the real
daemon's chat route and `PUT /tasks/:id`).

Review fix-up (same day): a criterion changed in place (`changedCriterionWords`) or a new outcome
(`outcomeQuote`) too long to quote whole is quoted from where its words change (`changeFrom`): the
first character the old and new words do not share, moved back to its word's start and then
`EDIT_CONTEXT_WORDS` (3) words, with "…" in front (`windowQuote`). The same start serves both quotes
of a criterion, since the words before it are shared. When at least `EDIT_SHOWN_AFTER` (30)
characters of the quote's room are left after the changed word's start (the smaller room of the
quotes that are cut), the quote starts at the start, as before. A cut quote does not end on a
dangling "and", "the", "to" and the like. Words added at the end of the real 200-character
month-filter criterion read 'the criterion "…not a style attribute" to "…not a style attribute; 'All
months' is shown first and selected when the page opens"'; before, both quotes were the criterion's
first words, so the new words showed in neither. Tests: `apps/ui/test/real-daemon-tasks.test.ts`
"U-105 (F6), review" (the real task's criterion and outcome, the chat route and `PUT /tasks/:id`).

Join review (2026-12-14): a new outcome that drops old words says them (`outcomeWords`,
`droppedWords`): the old words between those the two share at their end and at their start (the end
matched first, so a dropped sentence starts at its own first word; an end mark is ignored, "day." is
"day"), quoted from their start and cut as an old criterion is (60 characters): 'what done looks
like to "…for each club day", removing "It shows the contact email, and leader first names only
if…"'. Such an outcome is said last among the edit's changes, so the removed words cannot be read as
the change after them. Before, the real run's rewrite (the calendar links, the email and the leaders
dropped) read back with only the new words. The task check's suggestion cards (`proposalLine` in
`packages/runtime/src/session/task-proposal.ts`) are unchanged: their change holds no old outcome.
Tests: "U-105 (F6)" and "U-105 (F6), review" in `apps/ui/test/real-daemon-tasks.test.ts` (the real
rewrite, a dropped last sentence through the chat route and `PUT /tasks/:id`);
`apps/ui/test/fake-drift-w8i.test.tsx` "U-105 (F6), review" (the fake daemon's line).
Second join review: when every one of those words is still in the new outcome (words that only
moved: 'shows dates and the email' to 'shows the dates and email' read ', removing "dates and
the"' before), nothing is said as removed; the words are compared without end marks and case. Tests:
"U-105 (F6), join review: an outcome whose words only move ..." in
`apps/ui/test/real-daemon-tasks.test.ts` (`PUT /tasks/:id`) and its fake twin in
`apps/ui/test/fake-drift-w8i.test.tsx`.
