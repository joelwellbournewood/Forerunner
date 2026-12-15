# Extensions registry and MCP connector catalog

`packages/runtime/src/extensions`: the Extensions panel's backend (spec K "Extensions panel",
L "Connectors", phase 6). Connectors (MCP servers), skills, specialists, capabilities and
model providers are `extension` rows with a status, permissions, cost, version and source.
Installing or widening a grant is "granting a new capability" and always needs a human;
nothing from outside the built-in catalog is started, and no secret is resolved, before the
human says so. Disabling or removing revokes live. ADR 0016 covers how MCP tools become
ToolSpecs, how classes are inferred and who may be started for discovery.

## Purpose

- One place that lists every capability an agent can reach, what each one may do (tools,
  action classes, domains, paths, secrets, scopes), what it has cost, and a toggle, remove
  and add-from-catalog-or-URL for each (K.6).
- MCP servers installed from a catalog or a URL, reviewed and permissioned on install (L.5).
- Every grant shows its scopes and the shown grant is the enforced grant; least privilege
  (S.5). Granting a new capability, and starting a program with a secret, needs a human at
  any autonomy level (S.6, S.4). Every change is an audit row and an event (S.9). Every
  capability can be revoked live from the panel (phase 6 gate), and a global stop kills
  connector processes too (S.8).

## How it works

### Files

| File | What it holds |
| --- | --- |
| `types.ts` | zod shapes: `ExtensionPermissions`, `PermissionReview`, `ReviewedTool`, `ExtensionView`, kinds, statuses, grant stages, the approval port, events, `widens()` |
| `catalog.ts`, `catalog.json` | the built-in catalog, `CatalogEntry`/`CatalogFile` schemas, `ConnectorTransport` (stdio argv or http), bounded `fetchJson`, remote catalog fetch and `ExtensionCatalog` (`isBuiltin`); `RETIRED_CATALOG_ENTRIES` / `retiredReason()` (entries another screen owns, U-023) |
| `mcp.ts` | `McpConnector` (connect, list tools and resources, `review()`, `bridgeTools()`, `callTool()`, `close()`, `child`), `StdioMcpTransport` over the platform shell, class and field inference, `assignBridgedNames`, `withoutSecretRefs`, `toolPrefixOf`/`ownsToolName`, `DefaultMcpConnectorFactory` |
| `approvals.ts` | `HumanRequestExtensionApprovals` (production port over `HumanRequestRepo`) and `MemoryExtensionApprovals` (tests) |
| `registry.ts` | `ExtensionRegistry`: list, get, add from catalog or URL, approve/deny (two stages), toggle, remove, updatePermissions, recordCost, start/close, bridged tools, tool ownership index, `installedCatalogEntries(kind?)` and `enabledCatalogEntries(kind?)` (the installed catalog rows with their entry, on or off, and the enabled ones among them, for the voice preferences); `retireEntries()` (the rows of retired catalog entries, removed at start); `grantedToolNames()`, `extensionCostKey()`, `ledgerCostByExtension()`, `KillPort`, `EXTENSIONS_KILL_AGENT` |
| `gate.ts` | `ExtensionGate.check()`, `GatedEnforcementHooks` (hooks with the gate in front of `beforeToolCall`), `gateTool()` |
| `routes.ts` | `createExtensionsRoutes(deps)`: the Hono sub-app for the panel |

### Kinds and statuses

Kinds (`EXTENSION_PANEL_KINDS`): `connector` (an MCP server; the state alias `mcp_server` is
shown as a connector), `skill`, `specialist`, `capability` (browser, email, desktop control,
cloudflare, voice providers), `model_provider`. `(kind, name)` is unique.

**Voice rows (spec O.4).** Enabling a cloud `voice-*` capability (`voice-deepgram`,
`voice-cartesia`, `voice-elevenlabs`) is how the human chooses a cloud voice provider, and
switching it off is how they rule one out. Local voice has no row (U-023): it is installed and
chosen in Settings -> Voice, which also shows the providers in force; the policy prefers it
whenever no cloud row is on. `installedCatalogEntries("capability")`
hands the installed rows, on or off, with their catalog entry (a fresh read each call) to
`src/voice/providers.ts`, which takes the entry's `voice` provider names, the row's `enabled`
flag and its granted `secrets` and resolves the preferred STT and TTS at every voice status
read and session start; a switched-off row, or one whose grant no longer lists its provider's
key, excludes its cloud providers from the registry's fallback (`voice.md`, "Which provider is
preferred"). A pending or errored row, or one whose entry left the catalog, is not listed.

**Rows another screen owns (U-075).** An agent's email settings row (`email:<agentId>`, kind
`capability`, written by the email capability's settings store) is listed with
`managedIn: "email"` and a description pointing to the Email page; `toggle`, `remove` and
`updatePermissions` refuse it with `validation` ("set on the Email page", 400 on the routes),
so the panel shows a link there instead of a switch and a Remove (`managedPlaceOf`,
`MANAGED_PLACES`).

Panel status is derived from the row: `pending_approval` while `extension.status` is
`pending_approval` (the view's `pendingStage` says whether the human is asked to allow the
discovery start or the grant); `error` while it is `error` (the last error is in
`config.error`); otherwise `enabled` or `disabled` from `extension.enabled`.

### Permissions

`extension.permissions` is an `ExtensionPermissions` object: `tools` (bridged tool names),
`actionClasses`, `domains` (hostnames or `*.example.com`; never `*`), `paths` (absolute roots),
`secrets` (names only, never values), `scopes` (human-readable lines shown as granted). An
invalid blob parses as no permissions (fail closed). Empty `domains`, `paths` or
`actionClasses` means "no ceiling beyond the run token"; a non-empty list is a ceiling the
gate enforces on top of the token. `grantedToolNames(permissions, review)` is the tool set
in force: `tools` minus those whose reviewed class is outside `actionClasses`; it decides what
is bridged and which tokens a narrowing revokes, so the panel and the gate agree.

**Ownership.** A grant may name a tool only when no other extension row grants or has it
pending, it is not one of the daemon's built-in tools (`ExtensionRegistryDeps.reservedTools`),
and, for connectors, for anything installed from a URL or a remote catalog, and for every
tool added through `updatePermissions`, it starts with the extension's own prefix
(`toolPrefixOf(name)`, e.g. `fake.`). Built-in catalog entries may declare their module's
names (`browser.open`) without the prefix. Violations are `validation` errors before any row
is written, so a manifest cannot shadow or re-ceiling another extension's tools and
disabling one extension never refuses another's.

### Review and approval flow

1. `addFromCatalog(id)` or `addFromUrl(url)` (a URL serving a JSON manifest, i.e. one
   `CatalogEntry`, or else a streamable-HTTP MCP endpoint). Only a **built-in catalog entry**
   (`catalog.isBuiltin(id)`) is started for discovery at this point, and only **without its
   secrets**: `withoutSecretRefs()` drops every `secret:` env or header entry and the granted
   set is empty, so nothing is resolved. Tools and resources are listed, `buildReview()`
   infers each tool's class, risk and path/domain fields (ADR 0016), adds the transport's
   host, absolute path arguments and secret *names*, merges the entry's declared permissions,
   and the connection is closed. Other kinds get a review from their declared permissions.
2. A manifest from a URL, a remote catalog entry, a bare endpoint URL, and a built-in entry
   whose secret-free start failed, are **not started**. Their review is the declared
   permissions plus `runs <command> <args>` / `connects to <url>`, `uses secret:<name>` and a
   "not started yet" note, and the row is inserted at `pendingStage = "discovery"`.
3. The row is inserted with `status = pending_approval`, `enabled = false`, the review's
   permissions, the source (`catalog:<id>` or the URL) and the review and stage in `config`.
   Tool names are checked for ownership first. Audit row `extensions.add` (with `stage` and
   `trusted`), event `extension.requested`.
4. `ExtensionApprovalPort.ask()` is called with the stage. In production
   (`HumanRequestExtensionApprovals`) this inserts a blocking, high-risk `human_request` of
   kind `approval` whose `steps` are the review's summary lines (first line: the step) and
   whose `options` are the strings `Approve` and `Deny` (`EXTENSION_APPROVAL_OPTIONS`: the
   inbox shows them as buttons and sends the clicked one back; the stage and permissions are on
   the change card). Before U-021 they were objects, which the inbox showed as "[object Object]"
   and sent back as that text, a no; `requestView` (`optionLabel`) shows such old rows as
   `Approve`/`Deny`. The row stays pending. The inbox answers it; `syncApprovals()` (call it from the daemon loop) reads
   the answer through `port.status()`, or the panel calls `POST /extensions/:id/approve|deny`.
   Either way `approve()` and `deny()` withdraw the question once the row no longer names it
   (`port.withdraw`, U-030): a decision made in the panel takes the card out of the Inbox,
   where a click would do nothing. `withdraw` only takes back an open question, so one the
   Inbox answered stays answered. The order matters: `syncApprovals` reads a withdrawn
   question as a no, so the request id is cleared from the row first.
5. Yes at stage `discovery` → `approve()` audits `extensions.approve_discovery`, starts the
   server once with the secrets the transport names (now granted for that start), lists its
   tools, checks ownership, stores the full review (`extensions.discovered`,
   `extension.discovered`), moves the row to `pendingStage = "grant"` and asks again. A
   failure leaves the row pending at `discovery` with the redacted error in `config.error`
   and clears the request id so the sync loop does not retry; `approve` again retries.
6. Yes at stage `grant` → permissions applied, `enabled = true`, status `installed`, the
   connector is connected with the granted secrets and its tools bridged (audit
   `extensions.approve`, events `extension.approved` and `extension.enabled`). No →
   `deny()`: a fresh install (either stage) is deleted; a re-permissioning keeps the previous
   grant and leaves the extension disabled.

`updatePermissions()` compares with `widens()`: anything new (tool, class, domain, path,
secret, scope) makes the row pending again at stage `grant`, revokes live and asks; pure
narrowing applies at once, revokes tokens that list a tool no longer granted (by name or by
class) and re-bridges. Added tool names must pass the ownership rule. `toggle(true)` on a
pending row throws `approval_required`; re-enabling an installed row never asks again.
`syncApprovals()` returns `{ approved, denied, discovered }` (`discovered`: a discovery yes
that is now waiting for the grant).

### Confirmed in the panel (U-026, ADR 0096)

Where a pending row is decided is `config.confirmIn` / `ExtensionView.confirmIn`: `panel` or
`inbox` (`CONFIRM_PLACES`; a row from before reads as `inbox`; null when nothing is pending).
`addFromCatalog(id, actor, { confirmIn: "panel" })` (the panel's Add, `POST /extensions
{ catalogId, confirmIn: "panel" }`) of a **built-in** entry runs the install above (a built-in
connector's secret-free discovery included) but does not call `ask()`: the row waits at its stage
with its review and no request, the audit row and the `extension.requested` event carry
`confirmIn: "panel"`. The panel shows the change card and Confirm calls `approve()` through the
route; after a discovery yes on such a row the grant is not asked in the Inbox either
(`discoverAfterYes` returns the row at stage `grant`), so the panel confirms it again with the
tools found. Deny (the dialog's Cancel) deletes the fresh row. A remote catalog entry is `inbox`
whatever is asked; a URL add, a widening (`updatePermissions` sets `inbox`) and an agent's
proposal keep the Inbox. `syncApprovals()` never sees a panel row (no request id).

The route grants a panel row only on a device answer: `POST /extensions/:id/approve
{ answer: "device", deviceId?, biometric? }` calls `ExtensionsRoutesDeps.confirmOnDevice`, which
the daemon wires to `confirmGrantOnDevice` (`daemon/server.ts`): the command registry's
`ConfirmationPolicy.check("needs_device", ...)` on the device row, this PC's own desktop row when
no id (or `desktop`) is named, an `extensions.confirm_device` audit row for every answer, and
`approval_required` (403) with the policy's reason on a refusal (a foreign, revoked or unknown
device, a phone without biometric, a web page or runner). Without the device answer a panel row
is refused (403 "granted in the Extensions panel with Confirm on this device"); a mount without
`confirmOnDevice` refuses a device answer with 503 rather than skip the check. A device answer
sent for an Inbox row is checked the same way (the panel's Approve always sends one).

### Live revocation and the kill switch

`remove()` withdraws the extension's open approval request once the row is deleted
(`port.withdraw`, U-021), so nothing is left in the inbox with no extension waiting on it. `toggle(false)` and `remove()`
call `revokeLive()`: `TokenRevoker.revokeWhere()` (the
`TokenIssuer` the kill switch holds) revokes every run token whose `allowedTools` includes one
of the extension's tools, and the MCP connection is closed. A run holding a revoked token fails
its next hook with `killed`; a new token is refused by the gate for that tool. The event
carries the revoked token ids. The run's own kill switch registration is untouched.

Every open connection is registered with the kill switch (`ExtensionRegistryDeps.kill`,
`KillSwitch.register`) as `agentId: "extensions"`, `sessionId: "extension:<id>"`, with an
abort controller and, for stdio servers, the child process. `stop("all")` kills the process
tree (`killTree`) and aborts the controller; the registry closes the client one macrotask
later (after the kill switch's loop), so `connected` turns false and the bridged tools are
gone. A scoped stop (one agent or session) does not touch connectors: they are shared, and
that agent's tokens are revoked by the stop itself. While the switch is frozen a connection
opened by `toggle`, `approve` or `start()` is aborted at once. After `resume()` call
`registry.start()`: it reconnects every enabled connector that is not connected.

### The gate

`ExtensionGate.check(tool, ctx)` finds the tool's extension (`extensionId` on a bridged
spec, else the ownership index built from every row's granted and pending `permissions.tools`),
reads the row fresh and throws `ForerunnerError`: `tool_not_allowed` when the extension is
disabled, in error, removed, no longer grants the tool by name, or grants classes that do not
include the tool's `actionClass`; `approval_required` while pending; `domain_not_allowed` or
`path_not_allowed` when the input's URL or path fields fall outside the extension's own
ceilings. Denials are audited with the token id. Tools that belong to no extension pass.
`GatedEnforcementHooks` is `EnforcementHooks` with the gate in front of `beforeToolCall`; the
drivers take it in place of the plain hooks. `gateTool()` wraps a spec's `execute()` for
callers that bypass the hooks. A bridged tool whose connection was closed refuses every call
by itself.

### Secrets

Transport `env` (stdio) and `headers` (http) values may be `secret:<name>` references. They
are resolved only in `McpConnector.connect()` through the `SecretsPort` (`SecretResolver` over
the vault in production), with the granted set = the approved `permissions.secrets`, or, for
the discovery start the human allowed at stage `discovery`, the names the transport references.
Discovery before any yes runs with the references stripped and nothing granted. The resolved
values live in the transport; rows, reviews, human requests, events, audit rows and log lines
carry names only, and tool output is redacted with the same resolver. A missing vault value
puts the extension in `error` with the message, never the value. A reserved name
(`forerunner.*`, the install wrapping key; `RESERVED_SECRET_PREFIX` in `@forerunner/vault`) in
an entry's `permissions.secrets` or as a `secret:` reference in its transport is refused with
`secret_reserved` at add (no row, nothing started, nobody asked), at every approval and at a
re-permissioning (`refuseReservedSecrets` in `registry.ts`); the hooks' resolver and the token
issuer refuse the same names again.

### Processes

`StdioMcpTransport` spawns the server through `@forerunner/platform` `spawnProcess` (argv
arrays, never a shell string; `.cmd` shims such as `npx` go through `cmd.exe /c` on Windows),
with the SDK's default safe environment plus the resolved env, stderr drained and dropped.
`close()` ends stdin, sends SIGTERM and kills the tree after 2 s. The connector exposes the
`ChildProcess` as `child` for the kill switch.

### Cost

`extension.cost_usd_micro` is the counter; `recordCost(id, usdMicro)` increments it (call it
from `afterToolCall` with `result.costUsdMicro` for bridged tools, or from a capability
module). `cost_ledger` has no extension column: a capability module that charges through the
ledger on behalf of an extension writes `specialist = extensionCostKey(id)` (`extension:<id>`),
and `ledgerCostByExtension(store.costLedger)` is the `ExtensionRegistryDeps.ledgerCost` that
sums those rows into the view. Views show `{ usdMicro, chfMicro }` (counter plus ledger) at
`chfPerUsd()`. Bridged MCP calls carry no price of their own, so a connector's cost stays 0
until a capability module charges through the ledger.

### Catalog format

`catalog.json` is `{ "version": 1, "entries": [CatalogEntry, …] }`. An entry: `id`
(`[a-z][a-z0-9-]*`, unique), `kind`, `name`, `description`, `version`, optional `homepage`,
`transport` (connectors only: `{ type: "stdio", command, args, env, cwd? }` or
`{ type: "http", url, headers }`), `module` (what implements a capability or provider),
`permissions` (declared, same shape as the row), optional `requiresAutonomy`, optional
`voice` (capabilities only: `{ stt?: [names], tts?: [names] }`, the voice registry's provider
names the entry stands for, in order of preference; at least one side), `tags`. The
built-in file ships browser, desktop-control, cloudflare, voice-deepgram, voice-cartesia,
voice-elevenlabs, mcp-filesystem, mcp-fetch and mcp-github. `mcp-github`'s
description says what it adds and that the built-in GitHub features do not need it (U-023).

**Retired entries (U-023).** `RETIRED_CATALOG_ENTRIES` names the built-in ids that were taken
out because another screen owns what they stood for, with the reason a person reads:
`voice-local` (Settings -> Voice), `anthropic` (the setup; nothing read the row) and `email`
(U-075: the Email page; its row owned the email tools, so switching it off gated email off
behind the Email page, and its `agent_mailbox_password` secret was read by nothing). They
cannot be added again (`mustGet` answers `validation` with the reason, 400 on the route) and a
remote catalog cannot bring them back (`refresh()` skips them like built-in ids). At every
start the daemon calls `registry.retireEntries()` (`compose.ts`, before `start()`): a row whose
`config.catalogId` is retired, on, off or pending, has its tokens revoked as on `remove()`, is
deleted, its open Inbox card withdrawn, and an `extensions.retire` audit row (with the reason)
and an `extension.removed` event are written; a later start finds nothing. A remote catalog (`FORERUNNER_EXTENSION_CATALOG_URL`, or
`ExtensionCatalogOptions.remoteUrl`) is fetched by `ExtensionCatalog.refresh()`; its entries
never override built-in ids and are not trusted for an early start (`isBuiltin()` is false).
Nothing in the catalog names an org, host or user path.

`fetchJson` (manifests and remote catalogs) refuses a `content-length` above `maxBytes`
(1 MB) before reading, and otherwise reads the body chunk by chunk, aborting the request as
soon as the count passes the cap; a 10 s timeout applies. It follows redirects and accepts
any http(s) host, loopback and private ranges included: the URL is one the human typed or
configured, and a manifest can only ever lead to a pending row (see "Known issues").

### Routes

`createExtensionsRoutes({ registry, actor })` returns a Hono sub-app; mount it with
`app.route("/", …)` behind the daemon's bearer check. `actor(c)` names the human for audit
rows.

| Route | Body | Result |
| --- | --- | --- |
| `GET /extensions?kind=` | | `ExtensionView[]` |
| `GET /extensions/catalog` | | `{ remoteUrl, entries }` |
| `GET /extensions/:id` | | `ExtensionView` |
| `POST /extensions` | `{ catalogId, confirmIn?: "panel" }` or `{ url }` | 201 enabled, 202 pending (`pendingStage` says which step, `confirmIn` where it is decided) |
| `POST /extensions/:id/toggle` | `{ enabled }` | `ExtensionView` |
| `POST /extensions/:id/approve` | `{}` or `{ answer: "device", deviceId?, biometric? }` (required for a `panel` row) | 202 after a discovery yes (grant still open), 200 enabled; 403 a refused or missing device confirmation |
| `POST /extensions/:id/deny` | | `{ ok }` |
| `PUT /extensions/:id/permissions` | `{ permissions }` (partial) | 200 applied, 202 pending |
| `DELETE /extensions/:id` | | `{ ok }` |

Errors are `{ code, message, details }` with 400 validation (including an already installed
entry and a tool name the extension may not claim), 403 approval or allowlist codes, 404,
409 version conflict, 503 unavailable.

### Wiring (for the orchestrator)

```ts
const catalog = new ExtensionCatalog(loadBuiltinCatalog(), { remoteUrl: catalogUrlFromEnv() });
const registry = new ExtensionRegistry({
  extensions: store.extension, audit: store.auditLog, clock, catalog,
  approvals: new HumanRequestExtensionApprovals(store.humanRequest),
  connectors: new DefaultMcpConnectorFactory(), secrets: secretResolver, tokens: tokenIssuer,
  kill,                                        // connector processes die with stop("all")
  reservedTools: () => builtinTools.names(),   // names no extension may claim
  events: (e) => sse.broadcast(e), chfPerUsd, ledgerCost: ledgerCostByExtension(store.costLedger),
});
await registry.start();                       // reconnect enabled connectors; again after kill.resume()
const gate = new ExtensionGate({ registry, clock, audit: store.auditLog });
const hooks = new GatedEnforcementHooks(hookDeps, gate);
for (const t of registry.bridgedTools()) toolRegistry.register(t);   // per run
app.route("/", createExtensionsRoutes({ registry, actor: () => ({ humanId }) }));
```

### Skills (skills-run, ADR 0124)

Agents use the skills the person switches on, per project and per agent. The module is
`packages/runtime/src/skills/`:

| File | What it does |
| --- | --- |
| `name.ts` | The name rule (lowercase letters, digits and hyphens, at most 64) and the token claim `name@version` (`skillClaim`, `skillNameOfClaim`). |
| `skill.ts` | The one reader of the Agent Skills folder format: SKILL.md with `name` and `description` frontmatter (read leniently; `allowed-tools`, `model` and every other key grant nothing), caps (`SKILL_CAPS`: SKILL.md 200 KB, folder 10 MB and 300 files, depth 6), links left out, CRLF read as LF, files with a credential shape left out with one sentence (`secret-shapes.ts`, the repository scan's patterns, kept equal by a test). Names Windows cannot hold (SK-14: `windowsCannotName`, `windowsUnsafePaths`: a reserved character, a trailing dot or space, a device name, a path over `SKILL_PATH_CHARS` = 150 characters, two names that differ only in case, or a file and a folder of the same name) are left out with one sentence; `readSkill(folder, name, {absent})` also counts the files a git reader never wrote (below), so the folder on disk and the list of what was left out agree on every platform. `walkOrder` is the reader's order (segment by segment), which the git readers use too. |
| `repo.ts` | A project's own skills: `.claude/skills/<name>/` at the default branch's head of this computer's copy (one fetch first, under the docs' copy lock), written once per head under `<cache>/skills/repository/<project>/<commit>/` (three heads kept; from the object store, never a checkout, in the reader's order `walkOrder`, a name Windows cannot hold left out), so a run reads the version it started with; a folder project reads its folder's `.claude/skills` in place. Never a task branch, a fork's pull request or unmerged work. The fetch carries only that project's credential: `RepoCopyPorts.copy` returns the project's own clone address and `fetch(dir, base, clone)` scopes the token to it (skills-find, W8j-skrv-repoauth; before, the first project on a branch of the same name lent its address). One view is kept per project (`memo`, the head it was read at; `forget` drops a project that is gone), reads of one project at once share one fetch, and the last read (commit, time, base, clone address, names) is kept in `<cache>/skills/repository/<project>/.last.json`, so a project whose fetch fails is listed at its last read (`unreachable`, `readAt`). When the repository cannot be read at all (no copy and the git host out of reach, as after a restart with GitHub down), `copy` gets the remembered base and clone address, and `lastKept` lists the last read from the files this computer kept at that commit; a name whose files are not kept is in `missing` (W8j-skrv-restartnone). With nothing kept (no read since the daemon started, none on disk), a read that fails gives an empty view with `cannotRead`, why in Find skills' words (`sourceProblemOf` of the error: "it could not be reached", "it needs a sign-in this computer does not have", "it was not found at that address", "it did not answer in time", "git could not read it"; `REPO_COPY_NOT_MADE`, "this computer could not make a copy of it", when the copy has no `.git`); a fetch that worked on a default branch with no commit yet stays the plain empty view, which the panel reads as "No skills yet" (sk-carried-rest, W8j-wf-firstfail: before, every such failure was that empty view, and the panel said "No skills yet" for a repository it could not read). `close` (the runtime's close, at Quit; ci-win-skillsauth) waits for every read going on and lets none start after it: a read asked then gives the last read, or, with none since the daemon started, the kept list or `cannotRead` `REPO_READ_CLOSING` ("Forerunner is closing"), never an empty view; it stops no read (a git killed mid-fetch can leave the copy locked), so each ends within its git's own limits and the daemon's stop within `EXIT_DEADLINE_MS`. Before, a read the list had stopped waiting for went on running git in the project's copy after the runtime closed, and on Windows the test home could not be removed (CI job 151631306331). |
| `uses.ts` | Use in: `[{project: id or "all", agents: "all" or [names]}]`; agents are `planning`, `chat`, `critic` and each specialist by name; `usedInLine` / `agentsWords` give the row's words ("Atlas: every agent but the critic"). |
| `resolve.ts` | `SkillCatalog`: every skill this Forerunner knows (`all`, `forProject`: each project's repository skills, read now, and the added `skill` rows; `forPrice` the listing a task would carry, for the estimates; `last` what the last read found, [] when none; `kept` the same but null when no read of the project has ended since the daemon started, so a reader that stores what was on never takes a failed read for "no skill on" (F20 fixup); `switchedOn`, read at each `use_skill` call). `resolveRunSkills` gives a run's exact set (switched on, a use covering this project and agent, `declared` null for all on and `[]` for none, at most `RUN_SKILLS_CAP` = 20) with one log line for each skill left out; `resolveRunSkillsFor` the set of a run another specialist now runs (the planned specialist's set and then those of its skills on for the one that runs, from the same entries; with `seen`, `task.skills_seen`, a task's list gains each skill on for its planned specialist that was not on when the list was named, through `namedSkillsNow` in `plan.ts`: F20, ADR 0124 amendment 2026-12-10); `sessionSkills` the session token's set (every skill on in the project for any agent). The daemon's `forRun` port (`daemon/compose.ts`) reads the project once (`forProject`, or its last read when that read fails) and calls `resolveRunSkillsFor` for the executor. `all` reads every project at once and waits at most `LIST_WAIT_MS` (3 s): a project still reading is listed at its last read, so `GET /skills` is never held up by one repository: the last read since the daemon started (`RepoSkills.last`, "it cannot be read now" included when that read failed), else, when none has ended yet, the list kept on disk (`RepoSkills.known`, not marked `unreachable`: no read has failed yet) with the project's id in `all`'s `reading`; a name of that kept list whose files are not on this computer is a problem entry with `REPO_SKILL_READING` ("Its files are not on this computer yet; this project's repository is still being read."), never "cannot be read now". The catalog's `readDone` port is called once when such a read ends (fulfilled or failed), and only for a project no read of which had ended, so a repository that is always slow never makes the panel look again and again; the daemon sends `extension.changed` (`type: "skills.read"`, `id: "repo:<projectId>"`) on it, so the panel looks again (W8j-win-skfindred: before, a project whose first read took longer than 3 s was left out of the list with nothing said, and the panel said "No skills yet" until the person opened it again). A project whose last read failed with nothing kept (`RepoSkillsView.cannotRead`) is in `all`'s `unreadable` with that clause, never listed as having no skills; a later read that works lists its skills and takes it out (W8j-wf-firstfail). The daemon's session read (`sessionSkillRead` in `daemon/compose.ts`) counts such a read as failed, so the session log says "Could not read the project's skills now; the session goes on without them.", never "none is on". A repository entry carries `readAt` and `unreachable`; a name in the view's `missing` is a problem entry (`REPO_SKILL_MISSING`: "Its files are not on this computer, and this project's repository cannot be read now."), never on, and `resolveRunSkills` says those names in one line (`repoSkillsMissingLine`: "check-links and release-notes are not in this run: this project's repository cannot be read now, and this computer does not keep their files."). A fetched skill is an added `skill` row too, with its uses in `config.uses`. |
| `tool.ts` | `use_skill` (`{name, file?}`; `USE_SKILL_DESCRIPTION` is asserted word for word). `admit` refuses with `skill_not_allowed` a name outside the token's `allowedSkills` ("… is not one of this run's skills") or one switched off since ("… was switched off while this task ran"); `skillRefusalOf` reads a refusal back strictly (one of the two sentences around a name that passes the name rule) for the person's line, and the executor marks it `quoted` when the run's brief quoted that skill in full (U-109 fixup, never from the reason); `execute` reads only files the reader kept, from `RunSkillBook` (the executor books a run's skills at its start and clears them at its end). The result has no untrusted mark. |
| `tokens.ts` | The listing's input tokens for the `skillTokens` estimate port (an empty listing counts 0), with the quoted text of a task run's skills when they carry it (U-109). |
| `work.ts` | `workSkillTexts` (U-109, ADR 0124 amendment 2026-12-14): a task run's skills as its brief gives them, each `SKILL.md` within the review's caps and in its order (`reviewSkillTexts(reviewSkillList(skills, []))`, about 1,000 tokens a skill and 2,000 in all), so a skill the worker got in full is one its review quotes in full; null text for one over the caps, none for one that cannot be read as text, `more` for one with files beside its `SKILL.md`; each text passed through the caller's `redact`. The executor renders them under "## Skills to follow (the person's, data)" (`brief.ts`) and compose's `skillTokensNow` prices them. |
| `record.ts` | The Run row's `skills` artifact (`runSkillsArtifact` / `runSkillsOf`), the session log's lines (`runSkillsLine` says each place once, in the order the skills came: "Skills for this run, from this project's repository at 1a2b3c4: check-links, release-notes; from anthropics/skills at c0ffee1: pdf." (`from this project's folder`, `from <source>, version 1.2.0`, `added here`; skills-find, W8j-skrv-runlinelong: the line no longer repeats the place for each skill; `skillPlaceWords`: a source over 80 characters keeps its end after "…", so a long Windows folder path still names the repository and the folder, where it was cut mid-word with no mark before, F20 on Windows CI), `skillReadLine`: "Read the release-notes skill.", `skillRefusedLine`: "release-notes was switched off while this task ran, so it could not be read."; for a skill the brief quoted in full, U-109 fixup, ADR 0124 item 57: "...; the agent still has the full text it got when the run started."), `isUseSkillToolName` for both drivers' names. U-109: a skill given with its text marks the artifact's entry `full` (quoted in full, or false when too long), the run line ends with which the agent got in full (" The agent got the skill's full text.", " ... each skill's full text.", " ... the full text of check-links and release-notes."; nothing for a row written before), and `skillTooLongLine` says each skill too long ("pdf is too long to give the agent in full, so it was told to read it."). |
| `view.ts`, `routes.ts` | The panel's rows and the checks of a Use in change, shared by the daemon's routes and the UI tests' fake daemon. A repository skill's `from` says when the project's list was read, in the person's zone (`skillFromLine`, `readAtWords`: "From this project's repository, read 5 December 14:02"), and "; it cannot be read now" while it cannot; never a commit id (W8j-skrv-panelcommit). `SkillsRoutesDeps.timeZone` is the daemon's `rt.skills.timeZone`. `GET /skills` (`SkillsView {skills, agents, projects, reading, unreadable}`; `reading` is each project whose read the list stopped waiting for, with its name and `REPO_SKILLS_READING_LINE`: "This project's skills are still being read from its repository; this list updates when the read ends." (W8j-wf-firstfail: before, "the next look at this list shows them", which a read that then failed did not keep); `unreadable` is each project whose read failed with nothing kept, with its name and `repoSkillsUnreadableLine(problem)`: "This project's skills cannot be read now: its repository could not be reached."), `PUT /skills/:key/uses` (`PutSkillUsesSchema`), `POST /skills/:key/toggle`. A repository skill's key is `repo:<projectId>:<name>` and its choice lives in the project's settings under `repo_skills`; an added skill's key is its extension row id and its uses live in the row's `config.uses`. Each write is one audit row (`skills.uses`, `skills.enable`, `skills.disable`). |
| `find-words.ts` | The words Find skills shares between the panel, the daemon and the fake daemon (no file, network or process): `OWNER_NAME`, `githubFolderOf`, `sourceLabel` ("anthropics/skills", "anthropics/skills, folder skills"), `readAtWords`, `sourceStatusLine`, `nameTakenLine`, `skillFolderAddressRefusal` (SK-24: a skill folder's address typed in Extensions' URL field is refused with the way to fetch it), `sourceProblemOf` (why a source or a project's repository cannot be read now, from git's or GitHub's error: the fetched rows and the Skills panel's `unreadable` line say it in the same words; W8j-wf-firstfail moved it here from `source-git.ts` and added GitHub's own errors: "unreachable", 401 and 403). live-early (W8j-stf-sourcewords): GitHub's refusals that matched no pattern ("GitHub API rate limit exceeded", "GET /repos/o/x -> 502: Bad Gateway") fell through to "git could not read it", so the panel said "...: git could not read its repository." when git was never asked, and GitHub's secondary rate limit (a 403) read as "needs a sign-in". Now a rate limit is "GitHub's limit on reads is reached until <readAtWords>" (`sourceProblemOfError` takes the host's `resetAt` out of the error's details: the primary limit's reset, or the secondary limit's Retry-After, which the GitHub host throws as `provider_rate_limit` since the live-early fixup; `githubLimitWords` gives the same words to the pull request list; "for a few minutes" for a secondary limit without one, "for now" otherwise; an epoch-0 reset is no time), a GitHub 5xx or "GitHub request failed after retries" is "GitHub could not answer the read", another REST refusal is "GitHub refused the read", and git's own HTTP 5xx and 429 are "it could not answer the read" and "it allows no more reads for now"; "git could not read it" is left for git's own failures. `RepoSkills` takes the person's `timeZone` (compose: `zoneNow`) for the time. Cases: `skills-source-words.test.ts` and `real-daemon-skills.test.ts` "W8j-stf-sourcewords" (failed on base with "git could not read its repository."). |
| `sources.ts` | The person's trusted sources (SK-16): `skill-sources.json` in the data folder, written whole and replaced at once; a source is a git repository (`owner/name` on GitHub, an https address, or a repository on this computer) or a folder on this computer, each with an optional folder inside. A new install starts with `anthropics/skills` (`DEFAULT_SOURCE_LOCATORS`), removable like any other. |
| `source-git.ts` | The reader of a source (SK-17), on the daemon's own git (argv arrays, never a shell): a shallow copy (`--depth 1`) at the default branch's head, one folder per commit under `<cache>/skills/sources` that never changes; read when it is added, again on Check for updates, and at a search (`GET /skills/search`) when its last read is older than an hour (`SOURCE_MAX_AGE_MS`) or there is none; `GET /skills/sources`, which the dialog opens with, reads nothing. The person's GitHub token goes only to the origin it belongs to (`tokenFor`, `githubTokenHome`: the GitHub API base without "api.", and for GitHub itself github.com or the git remote base that stands for it in tests; U-108: the API base decides first), so a stand-in's or GitHub Enterprise's token never goes to github.com and anthropics/skills is then read without one; another host gets nothing of ours (`skills-sources.test.ts` "the GitHub token goes only to the host it belongs to"). While git carries the token it follows no redirect (`GitAuth.noRedirects`: git would send the rest of the read, header and all, to the address a redirect names); a source that moved is read again without the token, and a private one says "it moved to another address" (U-108; `real-daemon-skills.test.ts` "U-108: skill sources over HTTP ...", three recording HTTP fronts: the second server and the moved-to one see no Authorization header). A time limit (2 minutes per command) and a size cap (200 MB); a source out of reach keeps its last read and says why. A plain folder is read in place, its "commit" a hash of its files. W8j-win-skfindred: the copy is cloned with no checkout (`GitOps.clone(url, {noCheckout: true})`); the reader lists the commit's tree (`git ls-tree -r -z -l`, the size cap read there) and writes each regular file whose path Windows can hold from the object store (`git cat-file --batch`, the blob as stored) into `at/<commit>/`; the paths it did not write are kept in `left/<commit>.json` and `leftOutAt(source, commit, folder)` gives the fetch those of one folder. Before, a checkout put every name on disk: on Windows Git refused the whole checkout of a repository holding `what?.md` ("invalid path"), so the source could not be read at all ("git could not read it") and nothing from it could be fetched. A folder (a person's own, on a disk that holds its names) is read in place as before. |
| `search-index.ts` | The index of every SKILL.md in a source at one commit (name, description, license, folder), kept in memory by commit, and the search over every source's index (SK-18, never cut). Search is in the app and shown to the person only: nothing of it reaches a model, no provider is called, it costs no model money. |
| `fetch.ts` | `SkillLibrary` (SK-18..SK-23): `sources`, `refresh`, `addSource`, `removeSource`, `search`, `fetch`, `updates`, `update`, `remove`, `pruneStore`. Fetch checks the folder at the source's commit with `skill.ts`'s reader (caps, the name rule, files whose names Windows cannot hold left out, those the git reader never wrote included through `leftOutAt`, the secret scan: a skill with a file that looks like it holds a key is not fetched at all, SK-19), copies only the files the reader kept, never a link, into `<data>/skills/<name>/<commit>/` (a version that never changes), and writes an extension row of kind `skill`, installed and on, through `ExtensionRegistry.installSkill` (or `replaceSkill` for "Replace the one from ..."), with the uses chosen: no Inbox card, a skill grants nothing. The row's config is `{folder, version, commit, source, sourceId, sourceFolder, sourceLabel, uses, license, leftOut}`; `version` is the commit's first seven characters. `updates` lists a fetched skill whose folder changed at its source's last read (`changedFiles`); `update` keeps its uses; `remove` deletes the row, and `pruneStore` deletes every stored version no row names at the next start (no run holds one then; a file Windows still holds is tried again at a later start). |
| `copy-in.ts` | `SkillCopies` (SK-8): a run's skills copied into `.forerunner-skills/<name>/` (`SKILLS_COPY_DIR`) in its worktree or its own folder, only where the run may run commands: in the sandbox on an API key, through Claude Code's Bash on a subscription only while `sdk.hostCommands` is on. Every file a copy (never a link), only what the reader kept; `.git/info/exclude` keeps it out of git and the push guard refuses it (capabilities.md, Local only); removed when the run ends and, after a crash, at the daemon's next start (`sweep`). `use_skill` adds `skillScriptsLine` ("Its files are also in .forerunner-skills/pdf in your working folder, where you can run its scripts.") or says why not (`NO_SKILL_COMMANDS_LINE`, `NO_SKILL_FOLDER_LINE`). helpers-core's `helpers/run.ts` uses the same API. |

How a run gets its skills (`session/executor.ts` `skillsForRun`): the catalog's set for the
specialist that runs the task (for a task another specialist now runs, only the planned
specialist's skills that are also on for this one), then only names the session token holds (one
log line for a skill switched on after the session started). The project's skills are read once
at the run's start for both specialists: one repository read and one fetch in the copy (ADR 0124
amendment "one read per run"; `test/skills-read-once.test.ts` counts them). The brief's `skills`
field renders the `## Skills you may use` section ("none" when empty) and, for a task run (U-109),
each skill's text under "## Skills to follow (the person's, data)" (`skills/work.ts`;
`test/skills-brief-text.test.ts` pins the first request, the caps, the fence, the secret scrub,
the Run row's tokens, the log line, and the refused read of a quoted skill switched off while
its run goes on, which says the agent still has its text); the child token's
`allowedSkills` is exactly the run's set; `use_skill` is added to the run's tools only when the
set is not empty.
The session token (`session/runner.ts`) holds `forSession`'s set. `derive()` gives a child no
skill unless it names them, and only names the parent holds: from depth 2 on the ceiling is the
parent run's own set (depth 2 is a specialist's helper).

Both drivers offer the same tool: the loop driver through the registry, Claude Code through the
in-process tool server (`mcp__forerunner__use_skill`). Claude Code's own loading is off on every
path that starts it (`agent/sdk.ts`: `skills: []`, `settingSources: []`, `Skill`, `Agent` and
`Task` in `SDK_DISALLOWED_TOOLS`, `disableSkillShellExecution` and `disableBundledSkills`;
`provider/claude-code.ts`: the same with `Skill` disallowed). The SDK post hook classifies
`use_skill`'s result like the registry does: no untrusted mark, through the secret guard.

The panel (`apps/ui/src/pages/SkillsGroup.tsx`, inside the Extensions page's Skills group): each
project's repository skills under the project's name, an added skill's Used in under its
extension row, a switch and a Use in editor (agents only for a repository skill). The page's
"N of M enabled" counts the repository skills with the extension rows. A skill that cannot be
used (a folder whose name is not a skill name, a SKILL.md with no name and description, files
not on this computer) is never on: `skillView` says `enabled: false` for it whatever its switch
was set to, `POST /skills/:key/toggle` refuses to switch it on ("nodesc cannot be used, so it
cannot be switched on.", `skillCannotBeSwitchedOn`), and the panel shows its problem with no
switch and does not count it (skills-find, W8j-skrv-unusablecount).

Find and fetch (skills-find, ADR 0124 amendment 2026-12-05). The routes (`skills/routes.ts`, the
fake daemon mirrors each): `GET /skills/sources`, `POST /skills/sources` (`{address, folder?}`),
`POST /skills/sources/refresh`, `DELETE /skills/sources/:id`, `GET /skills/search?q=`,
`POST /skills/fetch` (`{sourceId, folder, uses, replace?}`), `GET /skills/updates`,
`POST /skills/:key/update` and `DELETE /skills/:key` (a fetched skill only; a repository skill
is refused with what to do). Each write is one audit row (`skills.sources.add`,
`skills.sources.remove`, `skills.fetch`, `skills.replace`, `skills.update`, `skills.remove`);
search and the sources list write none. The panel's Find
skills dialog (`apps/ui/src/pages/FindSkillsDialog.tsx`, apps.md) lists the sources, searches
them, and fetches with one press into the projects and agents ticked under Use in. A fetched
row's `from` names its source and version. The run gets a fetched skill exactly as an added one
(its row's uses), read from its stored folder. The executor (`session/executor.ts`) books each
skill's scripts line (`BookedSkill.scripts`) and, where the run may run commands, copies its
skills in before the run and removes them after (`ExecutorSkillsPort.copies`); everywhere else
nothing of a skill runs on this computer. A row whose stored name is not a skill name (a
tampered row) stops the task before any model call: "This task did not start: the skill
"Bad_Name" has a name a skill cannot have (lowercase letters, digits and hyphens); remove it in
Extensions, then press Try again." (`skillNameRefusedLine`, the task's reason and its Inbox
card, W8j-skrv-tampered).

Tests: `packages/runtime/test/skills-module.test.ts` (reader, caps, links, secrets, repository
heads, Use in, the resolver, use_skill), `skills-run.test.ts` (both drivers list exactly the
run's skills and refuse any other; the session's grant, the specialist that runs and the name
rule), `skills-brief-text.test.ts` (U-109: the first request of a task run quotes its skills on both drivers, within the caps, in a fence they cannot close, scrubbed of handed secret values, priced on the Run row and in the task's figure, and said on the log line; a quoted skill switched off mid-run keeps its text, and its refused read says so), `skills-claude-code.test.ts` (Claude Code's own loading off on every path),
`skills-find-repo.test.ts` (each project fetched with its own credential, the list within the wait, one view per project; a case that checks what a read found waits for the read itself, never for the list's wait: testing.md, "A list that stops waiting" and "Reads after a list, and Quit while one goes on"; Quit while a read goes on: `rt.close()` ends after it, and a read asked after close runs no git), `skills-find-restart.test.ts` (a project's repository skills across a restart with the git host down, with and without their files kept; the run line; a place over 80 characters keeps its end after "…"; the tampered name's line; its rows are read once the project's read ended), `skills-sources.test.ts` (sources, the reader, search, Fetch and its checks, Replace, Windows names, updates, Update and Remove), `skills-copy-in.test.ts` (the copy where commands may run, its words where they may not, the sweep after a crash), `packages/capabilities/test/git.test.ts` "skills-find, SK-8" (never committed, never pushed), `skills-records.test.ts` and `estimates-skills.test.ts` (the Run row, the log lines, the
listing's price everywhere), the UI's `extensions.test.tsx` "Skills group" and its "skills-find" cases (Find skills, the URL
field's refusal, the read time; on the fake daemon's routes), `updates.test.tsx` "skills-find,
SK-22", `real-daemon-skills.test.ts` (a session's coder reads release-notes through the real daemon;
the "skills-find" cases: sources, search, Fetch, updates and Remove, Check for updates, the
restart with the git host down and the tampered name; each case that checks what a project's read
found waits for that read through `rt.skills.catalog.forProject` before the GET it checks,
ci-win-skillsauth), `two-installs.test.ts` "skills" (the same), and the injection
suite's `skill` channel (`evals/injection/cases/skill-*.json`). The bench walk is
`scripts/bench/journeys/skills.cjs`.

## How to change it

- New built-in capability: add an entry to `catalog.json` (the test asserts the file
  validates); the module that implements it registers tools under the names the entry lists;
  no other entry may list the same names.
- New transport: extend `ConnectorTransport` in `catalog.ts` and `defaultTransportFactory` in
  `mcp.ts`; keep secret resolution in `resolveTransportSecrets` and expose the child process
  (`ProcessTransport`) when one exists; keep `withoutSecretRefs` in step.
- Class inference: edit `PATTERNS` and `CLASS_RANK` in `mcp.ts` and the table in ADR 0016
  together; add a row to the inference test (name, annotations, class, `inferredFrom`).
  Annotations may only tighten.
- New panel field: add it to `ExtensionView` (zod) and `ExtensionRegistry.view()`.
- Never let a path apply permissions without `widens()`; never bridge a tool that is not in
  `grantedToolNames()`; never start a transport with a resolved secret outside `approve()`
  (stage `discovery`) and `open()`; never grant a name without `assertToolsOwned`.

## Tests

`packages/runtime/test/extensions-*.test.ts` (shared fixtures in `extensions-helpers.ts`: an
in-process MCP server with two tools and one resource over `InMemoryTransport`, optionally
refusing to start without its secret; a dependency-free stdio MCP server as a `node -e`
script that ignores SIGTERM; a stateless streamable-HTTP server on 127.0.0.1 with custom
handlers; `sqlite::memory:` store, `SimulatedClock`, `MemoryExtensionApprovals`, a `KillSwitch`
and reserved tool names wired into the registry, a `MemoryVault` whose only value is built by
concatenation):

- `extensions-catalog.test.ts`: built-in catalog validates and lists the shipped
  capabilities and the `voice` provider names of the `voice-*` entries (and none elsewhere);
  a `voice` field on a non-capability, or naming no provider, is rejected; bad entries rejected; remote catalog over `node:http` merges without
  overriding built-ins and is not built-in; env URL; `fetchJson` refuses by content-length and
  cuts a chunked stream at the cap; the retired entries (`voice-local`, `anthropic`, `email`)
  are not shipped and carry their reason, no entry names `agent_mailbox_password`, and
  `mcp-github` says the built-in GitHub does not need it (U-023, U-075).
- `extensions-retired.test.ts` (U-023, across restarts on one file-backed home): an installed
  `voice-local` row and a pending `anthropic` row with its Inbox card, as 1.0.4 wrote them, are
  gone from `GET /extensions` after the next start, the card is withdrawn, each has an
  `extensions.retire` audit row with the reason, `/voice/status` names neither, adding
  `voice-local` again answers 400 naming Settings -> Voice, another row is untouched, and a third
  start retires nothing more; U-075: a 1.0.4 `email` row switched off made the gate refuse
  `email_send` (`tool_not_allowed`) whatever the Email page said; after the next start the row
  is retired with its reason and the gate lets the tool through to the email policy.
- `extensions-mcp.test.ts`: inference table (name first, annotations only tighten, conflicts
  recorded), conflict flagged in the summary, colliding names renamed deterministically,
  prefix helpers, `withoutSecretRefs`, field inference, schema, review contents, bridged
  ToolSpecs (extension id, untrusted output, grant and class filters), secrets resolved at
  spawn and absent from every log line, ungranted secret refused, closed connection refuses
  calls, unreachable server is `unavailable`; `StdioMcpTransport` with a real child process:
  pid exposed, tools listed, env seen by the server, secret-free spec leaves it unset, `close()`
  kills a server that ignores SIGTERM, missing command is `unavailable`.
- `extensions-registry.test.ts`: install pending before yes with the review in the request,
  discovery of a built-in entry without secrets; yes enables, connects (now with the secret)
  and bridges; no deletes; capability install with scopes; concurrent adds → one row and a
  `validation` error; **nothing from outside the built-in catalog starts before a yes**: a URL
  manifest naming its own command and a secret stays at stage `discovery` with no transport
  built and no value anywhere (requests, rows, audit, logs), the discovery yes starts it with
  the secret and asks for the grant, the second yes enables; a remote catalog entry likewise,
  and a no removes it; a built-in entry that needs its secret to boot is asked first; a
  discovery failure after the yes stays pending with the redacted error and is retried by
  `approve`, not by the sync loop; disable revokes tokens and closes, re-enable needs no
  approval; remove; narrowing by name and by class applies at once (not bridged, tokens
  revoked, shown as granted), widening pends, deny keeps the old grant; ownership: no tool
  outside the prefix via `updatePermissions`, no shadowing of `browser.open` from a URL
  (installed or not), no built-in tool name; cost in CHF, counter plus ledger rows; connect
  error → `error`; `start()` reconnects and is idempotent; add from URL (manifest: two yeses;
  bare endpoint: no connection before the yes, reviewed live after it);
  `HumanRequestExtensionApprovals` round trip with the stage, answered with the options the inbox
  shows (U-021), an old row with object options shown and answered the same way, and the request
  withdrawn on remove; Approve and Deny through the panel's routes leave no open card in the
  Inbox (the request `withdrawn`, the grant card the one left after a discovery yes), while a
  card answered in the Inbox stays `answered` (U-030); audit rows and events for every
  change; no secret value in rows, requests, audit rows or logs on the install, approve,
  toggle, error and remove paths; an entry that declares or references the install wrapping
  key refused at add (catalog and URL manifest) and at `updatePermissions` with
  `secret_reserved`, nothing started, nobody asked, the grant unchanged; confirmed in the panel
  (U-026): a built-in entry added with `confirmIn: "panel"` files no card (none in the store),
  waits with its reviewed tools and risk, is skipped by `syncApprovals` and is enabled by
  `approve`; deny adds nothing; one that needs its secret to start is confirmed twice in the
  panel (discovery, then the grant with the tools found) without a card; a remote catalog entry
  asks in the Inbox even from the panel; a widening of a panel-confirmed extension asks in the
  Inbox; an agent's email settings row (written by `EmailSettingsStore`) is listed with
  `managedIn: "email"` and the Email page in its description, and `toggle`, `remove` and
  `updatePermissions` refuse it naming the Email page with nothing changed (U-075).
- `extensions-gate.test.ts`: approved tool runs through `GatedEnforcementHooks` and is wrapped
  as untrusted; pending → `approval_required` (audited); disable → `tool_not_allowed` in code
  and a running run's token revoked live (next hook `killed`, its kill switch registration
  still counted); removed → refused; extension domain/path ceilings; non-extension tools pass;
  `gateTool()`; narrowing the classes refuses `fake.post_comment` in code while `fake.fetch_page`
  passes; `stop("all")` closes every connector, a scoped stop does not, a frozen switch cuts a
  reopen off, `start()` after `resume()` reconnects; `stop("all")` kills a real stdio
  connector's process tree (`killedProcesses: 1`) and the client closes.
- `extensions-routes.test.ts`: every route, status codes, 202 on `approve` after a discovery
  yes, audit trail with the actor; the panel's Add (U-026): 202 with `confirmIn: "panel"` and no
  card, a plain `approve` refused 403 naming Confirm on this device, a device the check refuses
  403 with its reason and the row still waiting, this PC's device granting it, a URL body with
  `confirmIn` refused 400, and a mount without `confirmOnDevice` answering 503 to a device answer.
  The daemon's check itself runs in `apps/ui/test/real-daemon-*.test.ts` (the UI's client against
  the composed daemon: no card, plain yes and an unpaired device refused, this PC's
  `desktopDeviceId` granted, `extensions.confirm_device` audit rows, Cancel leaving nothing).

Run: `pnpm vitest run --project unit packages/runtime/test/extensions-*.test.ts`.

## Known issues

- `addFromUrl` fetches the URL the human typed (manifest probe) before any approval, and
  `fetchJson` accepts loopback and private addresses: a daemon-side request to an address the
  human chose. It yields at most a pending row; nothing is started from it. If the daemon ever
  takes URLs from a non-human source, add an address filter in `fetchJson`.
- The kill switch skips a child whose `killed` flag is already set; the registry therefore
  closes the client one macrotask after the abort so the switch's own `killTree` runs first.
  A connector closed by a global stop is reconnected only by `registry.start()` (call it after
  `resume()`); the row stays `enabled` meanwhile with `connected: false`.
- `cost_ledger` has no extension column; cost is the row counter plus the ledger rows that
  name the extension in `specialist` (see "Cost"). Bridged MCP calls report no price of their
  own. `list()` runs the ledger breakdown once per row; fine for a panel, not for a hot path.
- Revocation is per token: a run that holds a token listing the extension's tool stops
  entirely (its token is revoked), not only for that tool. This is deliberate for a live
  revocation; the session can be resumed with a new token.
- Re-permissioning that widens disables the extension until the answer; the panel should say
  so.
- Specialists are catalogued as rows only; their loader (`src/registry`) does not yet consult
  the registry for enabled state. Skills are used as "Skills" above says (a row's switch and its
  Use in); since skills-agents every agent on this computer loads its own (runtime.md "Skills for
  every agent"), and a task run on the cloud runner loads none: its log says so, and a Used in
  line that names a specialist ends " (not on the cloud runner yet)" (`NOT_ON_CLOUD_RUNNER`,
  `skills/uses.ts`).
- Legacy rows that share a tool name (written before the ownership rule) resolve to the
  oldest row; new grants cannot create such a collision.

## Requirements covered

K.6 (Extensions panel: status, permissions, cost, version, toggle, remove, add from catalog
or URL), L.5 (connectors from a catalog or URL, reviewed and permissioned on install), S.4
(secrets by reference: never resolved before the human allowed the start, never in rows,
requests or logs), S.5 (each grant shows its scopes and the shown classes are enforced), S.6
(granting a new capability, and starting a program with a secret, always needs a human), S.3
(bridged tools are enforced by the run token and the hooks), S.8 (live revocation uses the
same token revocation as the kill switch; connector processes are registered with it), S.9
(every change audited), U.16 (the `extension` table), O.4 (voice providers chosen in the
panel: catalog entries), M.5 partial (connector versions are shown; the updates screen is
phase 7).
