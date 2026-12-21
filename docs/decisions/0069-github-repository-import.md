# 0069 — GitHub repository import: the worktree layout, the migration branch rule and the token path

Date: 2026-10-23
Status: accepted

## Context

Spec A.3: "Import from ZIP, local folder, or existing GitHub repo. Original is preserved
untouched; migration runs on a branch." ZIP and folder import were built in phase 5
(`packages/runtime/src/data/import.ts`); the GitHub clause was open
(`docs/status/BLOCKERS.md`). The stand-in was the project's `repos` link plus the PR executor:
every code change goes through a branch and a PR, so the original is never written directly,
but nothing cloned a repository for a project and nothing opened the branch the migration
runs on. Four points needed deciding: where the checkout lives, how the branch is named and
kept, how a token reaches git, and what the import records.

## Decision

1. **The checkout lives beside the project's data, under the install's data dir.**
   `DataImporter.importGitHubRepo()` clones into
   `<projectsRoot>/<project id>/repos/<owner>/<name>` (`DataAssets.projectReposDir()`;
   `projectsRoot` is `<data>/projects`, `FORERUNNER_HOME` honoured), two `safeSegment()`
   levels so `a-b/c` and `a/b-c` never collide. It is not under the data dir
   (`<projectsRoot>/<id>/data`) so the gitignore guard and the "nothing under the data dir is
   a worktree" rule stay true, and not under `appDirs().worktrees`, which holds the per-task
   worktrees the PR executor clones fresh. One checkout per `owner/name` and project: a
   re-import first reads the checkout's `origin` URL and refuses (`validation`, the URL shown
   without userinfo) when it names another repository, so the same slug on another host never
   reuses, fetches or reports somebody else's checkout. A fresh clone that does not reach the
   migration branch (a checkout git refused, an empty repository, a clone killed at the time
   limit) is removed whole; a checkout that was already there is kept as it was.
2. **The migration branch is `forerunner/migration-<YYYY-MM-DD>` from the Clock, and it is
   kept.** A first import creates it from `origin/<default branch>` (the default branch as the
   clone recorded it in `refs/remotes/origin/HEAD`; an empty repository is `validation`). A
   later import of the same repository into the same project fetches, keeps the worktree and
   stays on the migration branch the checkout sits on (or checks out the newest
   `forerunner/migration-*` branch it finds) with every commit made on it; it never resets, never
   creates a second branch per day, and never writes a second asset row or `repos` entry. The
   import checks out the default branch under no circumstance, commits nothing and pushes
   nothing: after it, the code asserts the checkout is on the migration branch and not on the
   default one (`internal` otherwise). Pushing the branch and opening the PR stay with the PR
   executor (F.5), which is what later turns the migration into a reviewable change.
3. **The token goes by reference and reaches git through the environment.** The request names
   `tokenRef: secret:<name>` (or nothing, in which case the daemon's own
   `secret:github_token` from setup is used when the vault holds it **and the clone URL is on
   the git remote base's origin**, `https://github.com` unless composed otherwise; any other
   origin, and an install without the secret, clone anonymously, so a request naming some
   other server never receives the install's token). A reference the human names explicitly
   is used for whatever host the URL names. The value is resolved by `resolveSecretRefs` with
   that one name granted, at call time, and handed to `GitOps` with the repository's origin,
   which passes it as `http.<origin>/.extraheader` through `GIT_CONFIG_COUNT` /
   `GIT_CONFIG_KEY_n` / `GIT_CONFIG_VALUE_n` (git 2.31+) instead of a `-c` argument: a process
   listing never shows it, git never writes it into the clone's config, and git attaches it to
   URLs under that origin only, so a `url.*.insteadOf` rewrite in the user's git config or a
   remote on another host reaches that host without it. A clone URL with userinfo is refused
   (`validation`); so is any non-http(s) scheme. The audit row, the log line and the result
   carry the reference, never the value.
5. **A repository's content is data, and the import is bounded.** git itself refuses to check
   out a tree with `..` or `.git` entries (the import fails `provider_error` and the clone is
   removed) and never writes through a symlink; the walk, the folder asset and the sample skip
   symlinks (where the OS has none, git writes the link text as a plain file). Every git
   command runs under `DataImporterDeps.gitTimeoutMs` (default 10 minutes) through the
   platform runner, which kills the process at the limit and returns then, even while git's
   remote helper still holds the pipes; the import is `timeout` and a fresh clone is removed.
   The walk's entry, byte and depth limits bound what is listed, not what git downloads: a
   repository's size on disk is bounded by the time limit only.
4. **One folder asset and one `repos` entry record the import.** The checkout is registered
   as a `folder` data asset (`storage: linked`, locator the worktree, name `owner/name`) so the
   Data tab, `data_list`, `data_describe` and `data_sample` see the repository's files like a
   linked folder; the file list in the result comes from the same bounded walk (the clone's
   own `.git` left out). The project's `repos` list gains `owner/name`, the form
   `compose.ts`'s `repoFor` reads for the PR executor, once. A `github` import answers on the
   same route as the other kinds (`POST /projects/:id/data/import` with `source: "github"`,
   `path|locator` an `owner/name` or an http(s) URL, `tokenRef?`), and `ImportResultView` gains
   `repository` (slug, url, worktree, branch, default branch, head, asset id, reused), null
   for zip and folder.

## Consequences

- A.3 closes with `packages/runtime/test/data-import-github.test.ts` (against the fake git
  host over git smart HTTP; skipped with the reason when `git http-backend` is missing: the
  clone, the branch, the untouched default branch, the token on no surface, the idempotent
  re-import, the token origin rule including an `insteadOf` rewrite, the origin-mismatch
  refusal, a hostile tree, symlinks, an empty repository and a clone that never answers),
  `data-routes.test.ts` (the body and the dispatch), `data-wiring.test.ts` (the daemon route
  with the install's own reference), `packages/capabilities/test/git.test.ts` (the token on
  the environment, never on the command line, scoped to the origin; `timeout`; the
  default-branch, remote-URL and branch-listing helpers) and
  `packages/platform/test/shell.test.ts` (the runner back at the limit while a grandchild
  holds the pipes).
- `GitOps` behaves the same for the PR executor: the header moved from argv to env, and
  without `auth.origin` it still applies to every http(s) remote. Git older than 2.31 ignores
  `GIT_CONFIG_*` and would clone anonymously; Git for Windows and every supported Linux
  distribution ship newer.
- `@forerunner/platform`'s `run()` now resolves at a killed child's `exit` instead of `close`
  (`platform-notes.md`): before, a clone whose remote helper outlived the killed `git` held
  every caller of `run()` for as long as the helper lived, so no time limit on a process held.
- A user who wants the migration on the remote runs a task: the PR executor clones its own
  per-task worktree from the same remote and branches from the base; the import's checkout is
  the project's reference copy on the migration branch, not the task worktree. Making the PR
  executor reuse the import checkout is a later change (noted in `data.md` Known issues).
- `owner/name` resolves against `DataImporterDeps.gitRemoteBase` (default
  `https://github.com`; `ComposeOptions.data.gitRemoteBase` in the daemon); another host is
  reached by a full URL with an explicit `tokenRef` when it is private. Nothing is hardcoded
  to an org or account.

## Alternatives considered

- **Clone into `appDirs().worktrees` next to the task worktrees.** Those are per task and
  disposable; the import's checkout is per project and meant to stay, and the sandbox's
  allowed paths list the worktrees root for runs, which should not silently cover it.
- **Push the migration branch during the import.** The spec says the migration runs on a
  branch, not that the import publishes it; a push needs write access the token may not have,
  and the PR executor is the one path that pushes and opens PRs (F.5). Pushing nothing keeps
  "the original untouched" a property of the import alone.
- **A new migration branch per import (per date).** A second import would strand the earlier
  commits; keeping the branch found is what makes a re-import idempotent.
- **Register every file as its own asset, like a folder import.** Thousands of rows for a
  repository, and no row to reuse on a re-import; one folder row gives the same tab and tool
  view with the folder sample and the extension histogram.
- **Keep the token on `-c http.extraheader=`.** It was on the command line of every git
  process, visible in a process listing for the clone's whole duration.
- **Send the install's default token to any URL the request names.** Simpler, but a request
  naming another server would receive the human's GitHub token in its Authorization header.
- **Accept a token inside the clone URL.** git stores the remote URL in `.git/config`, which
  would put the value on disk and into every later `git remote -v`.
- **Key the checkout on host, owner and name.** It would let one project hold the same slug
  from two hosts, but the project's `repos` list (what the PR executor reads) is `owner/name`
  without a host, so the two would be indistinguishable there; one checkout per slug and a
  loud refusal is the honest shape until `repos` carries hosts.
- **Bound the clone's size with a partial clone (`--filter=blob:limit`).** The checkout
  fetches the filtered blobs lazily anyway, so the limit would not hold; the time limit is
  the bound that does.

## Amendment 2026-12-14 (U-108): the install's token server is the one setup names

Items 1 to 5 stand, with item 3's "git remote base" and the consequence "`owner/name` resolves
against `DataImporterDeps.gitRemoteBase`" read as below. On an install set up for a company
GitHub server (Settings, the GitHub API address `https://ghe.example.com/api/v3`), an
`owner/name` import resolved on `https://github.com` and sent the company server's token there,
because the daemon passed the importer `ComposeOptions.data.gitRemoteBase` only (never set
outside tests) and never read `githubApiBase`; a private repository of that server then failed
to import (W8j-skfind-importtoken).

6. **The server the token belongs to.** The daemon builds the importer with
   `gitRemoteBase: githubTokenHome({ githubApiBase, gitRemoteBase })`
   (`packages/runtime/src/skills/source-git.ts`): the GitHub API base's server without a leading
   `api.` (`https://ghe.example.com/api/v3` is `https://ghe.example.com`), and for GitHub itself
   (no API base, or `api.github.com`) `https://github.com`, or the address that stands for it in
   tests (`ComposeOptions.data.gitRemoteBase`). `owner/name` resolves there, and the install's
   own `secret:github_token` goes only there: a github.com address on such an install clones
   without it. An explicit `tokenRef` still goes to whatever host the URL names. The skills
   reader uses the same function, which now lets the API base decide first; before, a git
   remote base won over it.

7. **No hook sees the token** (the review of W8j-skchk-pushtoken). Item 3's environment is
   inherited by every hook git runs, and a task's folder is a clone whose `.git` a run can write
   (the sandbox mounts the folder): a `pre-push` hook planted there ran during the pull request
   step's push with the header in its environment and pushed main itself. Every `GitOps`
   command now runs with no hook and no file-system monitor, and a push names its destination
   (ADR 0007, amendment of 2026-12-14).

Known limit: the import's git, like the PR executor's clone, fetch and push, follows a redirect
on the first request of a command (git's default) and then sends the rest of that command,
token and all, to the address the redirect named. GitHub answers a renamed repository with a
redirect on its own host, so these keep following; only the skills reader, which reads other
people's servers, turns it off (ADR 0124, amendment of 2026-12-14).

Tests: `apps/ui/test/real-daemon-repository.test.ts` ("U-108: the Data tab's import on a company
GitHub server sends the token to that server only"), with two recording HTTP fronts (the
company server and github.com) before one fake GitHub host: `acme/service` is imported from
the company server with the token and github.com receives nothing; a private repository by the
company server's own address is imported with the token; a public one by its github.com address
is imported without it. All three failed before the change (the import named github.com's
address; "no token configured"; github.com received the token three times).

Alternatives considered for this amendment:

- **Refuse a short name on a company server's install.** Rejected: setup names that server as
  the person's GitHub, so `owner/name` means a repository there, as it does everywhere else the
  install reads GitHub.
- **Follow no redirect in the import too.** Rejected for now: a renamed repository on GitHub
  itself would stop importing, and the token's server is the person's own GitHub.

## Amendment 2026-12-21 (U-115): a project's own repository is the one its link names

8. **A folder is never a repository.** Item 6 says which server the install's token goes to; this
   item decides which repository there a project's own link sends it about. For a project's own
   repository, the token goes only to the repository its link names (`repositoryOfLink`,
   `packages/runtime/src/sources/locators.ts`); a folder linked on this computer names none,
   whatever its last two folders are called, so nothing about its path is sent to GitHub (the
   projects mirror, whose board's owner is by default that repository's owner, gets none from a
   folder either; a person who sets `settings.github_mirror.owner` still mirrors the project's tasks
   to that owner's board). Every reader of `project.repos[0]` (the intake, the PR executor, the
   docs, the status issue, the watcher, the chat, Settings, the projects mirror, the cloud runner)
   reads the link with that rule, which is null for a folder in any system's form. This item narrows
   nothing else: the token still goes to the skills reader's sources (item 6), to a repository typed
   in the Data tab's import before any project names it, and to the account read and repository
   create, as before. Before, a folder at `.../fr4-work/watch-check` made the daemon read, clone and
   try to push to the GitHub repository `fr4-work/watch-check` with the person's token (ADR 0058,
   amendment of 2026-12-21). Tests: `apps/ui/test/real-daemon-repository.test.ts` ("U-115 (R0-15)":
   the stand-in GitHub gets no repository read and no git request for the folder project) and
   `packages/runtime/test/repo-link.test.ts`.
