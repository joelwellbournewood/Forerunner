# Capabilities

> Status: built. Git host adapters, browser, email, desktop control and connectors are in and
> pass the phase 6 gate on the fake provider and the in-process mail server; the live halves
> (a real mailbox and host) are pending rows in `docs/status/gates.md` phase 6.

## Purpose

`packages/capabilities`: what agents can reach outside the runtime. Each capability is
granted or revoked per run through the capability token (tools, domains, secrets). This file
covers the git host adapters; browser, email, desktop control and MCP connectors are added
with their milestone.

## Git hosts (`src/githost/`)

- `GitHost` (`types.ts`) is the contract: repositories, branches, file contents, pull requests
  (create, list, merge, comment, review), issues, check runs, releases with assets, rate limit.
- d1109-onerepo-link (ADR 0117): `listPullRequests(repo, { state: "all", sort: "updated" })`
  asks GitHub for `sort=updated&direction=desc` (the latest first, one page of 100), and every
  `PullRequestInfo` carries `updatedAt` (GitHub's `updated_at`) and `authorLogin`
  (`user.login`) when the host says them: whether a Forerunner project that is not on this
  computer is still worked on (the 14-day rule). `RepoInfo.id` is GitHub's repository id when
  read (not used yet: ADR 0117's cut line). `MemoryGitHost` stamps `updatedAt` on create and
  update from its `now`, sorts the same way, and `openPullRequestAs(repo, author, {...})` opens
  one as another account, in any state, with a given `updatedAt` (tests only).
- `GitHubHost` (`github.ts`) implements it for api.github.com, GitHub Enterprise and the fake
  git host in `testenv` (same REST shapes). The token is a bearer header taken from the vault by
  reference; it is never logged. With `tokenSource` (the daemon passes the vault read of
  `github_token`) the token is read again before every REST and GraphQL request, so a token
  replaced in the app is used by the next call without a restart (U-049). `listPullRequests`
  sends `head` as `owner:branch` (a bare branch is qualified with the repository's owner) and
  keeps only the pull requests of that branch: GitHub ignores a bare branch and returns every
  open pull request, so a task took the project's docs pull request for its own and failed at
  its start (U-083). Git over HTTPS does the
  same: every consumer of the person's token (`PrTaskExecutor`, project docs, the reviewed-PR
  merge, the intake's docs push, repository creation) takes a `GitTokenSource` (a token or a
  function) and resolves it with `resolveGitToken()` when the step runs; the daemon passes the
  vault read. Read once at start, a replaced token kept pushing as the old token's owner while
  the API worked as the new one (U-082). A request that gets
  no answer is a retryable `provider_error` "GitHub API unreachable at <origin>: <cause>"
  (`describeNetworkError`: DNS, refused, a proxy's certificate; never the token, U-053), not
  fetch's bare "fetch failed". 403 with an exhausted rate limit waits for the reset once
  (bounded by `maxRateLimitWaitSec`); 5xx retries with backoff; 401/403/404/405/409/422 map to
  `provider_auth`, `tool_not_allowed`, `not_found` and `validation` codes. A merge that GitHub
  refuses returns `{ merged: false, message }` instead of throwing so the caller can open a
  human request. `mergePullRequest(repo, n, { sha })` pins the head the caller checked (the
  reviewed commit, the one the checks ran on): GitHub and the fake host refuse with 409 ("Head
  branch was modified") when the head moved, `MemoryGitHost` answers the same message, so the
  runtime's merge step after an accepting review (`packages/runtime/src/loop/merge.ts`, spec
  J.9, ADR 0062) never merges a commit nobody reviewed. **Merge commits only** (ADR 0111): the
  method defaults to `"merge"` (it was `"squash"`, which copied a dependent branch's dependency
  commits into one new commit, so that pull request never merged); the in-memory host honours
  the method (`MemoryGitHost.merges` lists each merge with its method) and the fake git host
  makes a merge commit with two parents, a squash or a rebase as GitHub does.
  `getRepo` reads `allow_merge_commit` (`RepoInfo.allowMergeCommit`; the fake host and the
  in-memory host refuse a merge commit where it is off, "Merge commits are not allowed on this
  repository."); a merged pull request carries `mergeCommitSha` (an open one's test merge is
  never taken for it). `updatePullRequest(repo, n, { title?, body?, state? })` edits a pull
  request (a dependent's "Builds on" line, a close) and `getBranchHead(repo, branch)` reads the
  commit a branch points at, or null (the git host watcher's default-branch head; ADR 0111). `getBranchRules(repo, branch)` reads what a merge into the branch must
  meet: the rulesets' rules (`GET /rules/branches/{branch}`, read access; a server without the
  endpoint answers 404, read as none: approvals, code owners, `required_status_checks` with
  `strict`, `required_linear_history` and `allowed_merge_methods` as `allowedMethods`, and
  `blockers` in words for signed commits, a merge queue, required deployments, the `update`
  restriction, code scanning, resolved conversations) and classic protection (the branch's
  `protected` and visible required checks for anyone, the full `/protection` for an admin, the
  only one GitHub lets go around it; a protected branch whose protection an admin token cannot
  read is `unreadable`). The merge step reads it before every merge and never goes around it.
  `listCommitStatuses(repo, ref)` reads
  the combined status (`GET /commits/<ref>/status`, the latest status per context: the status
  API Jenkins and many external CIs report through) beside `listCheckRuns`, so the merge step
  refuses a red status as it refuses a red check run; `MemoryGitHost.setCommitStatuses` sets
  them for tests. `listRepos({ org })`, `listRepos({ user })` (a user's public repositories)
  and `listRepos()` (every repository the token is affiliated with) follow the `Link:
  rel="next"` header page by page up to `MAX_LIST_PAGES` (100), `pageSize` items per page
  (1 to 100, default 100; `nextPageUrl` parses the header), so a source scan (spec A.4,
  `packages/runtime/src/sources`) sees an organisation whole; `github.test.ts` serves two
  pages from its stub. A `next` URL, like every absolute URL the host answers, must be on
  `baseUrl`'s origin (`originOf`): otherwise `request` refuses it with `provider_error`
  before anything is sent, so the token goes to the API host of the install and nowhere the
  host points (the rule the A.3 import applies to git's `http.<origin>/.extraheader`). The
  release upload is the one explicit opt-in (`otherOrigin`): GitHub hands out
  `uploads.github.com` as `upload_url`, and the asset cannot go anywhere else.
  `github.test.ts` runs a second listener on its own origin: a `Link` to it stops the listing
  and it sees no request, while an `upload_url` on it receives the asset with the bearer.
- PR feedback (spec E.1, ADR 0075): `listPullRequestComments(repo, n, { since })` walks every
  page of the conversation comments (GitHub lists the oldest first, so a single page of 100
  would never show a new comment on a long PR) and passes `since` (comments updated at or
  after the instant); `listPullRequestReviews(repo, n)` lists the submitted reviews as
  `ReviewInfo` (`id`, `author`, `state`: `APPROVED`, `CHANGES_REQUESTED`, `COMMENTED`,
  `DISMISSED`, `PENDING`, `body`, `submittedAt`, `htmlUrl`). The runtime's
  `GitHostWatcher` reads both, plus `listCheckRuns` on the PR head, to fire the `ci` and
  `pr_comment` session triggers (`runtime.md` § Triggers). The fake git host honours `since`
  on `GET /repos/:o/:r/issues/:n/comments`; `MemoryGitHost` filters by `createdAt` and
  records reviews `reviewPullRequest` submits. `listPullRequestReviewComments(repo, n,
  { since })` lists the review line comments (`ReviewCommentInfo`: the comment plus
  `reviewId`, `path`, `line`, `inReplyTo`) from `GET /pulls/:n/comments`, every page, oldest
  first; `MemoryGitHost.addReviewComment` is its test seam. The agent's mark:
  `commentOnPullRequest` and `reviewPullRequest` append `AGENT_TEXT_MARKER`
  (`<!-- forerunner:agent -->`, hidden on GitHub; `markAgentText`, once) in both adapters, and
  `isAgentText` tells the poller the agent's own text from the human's when the token is the
  human's PAT and both write under one login. `githost-feedback.test.ts` proves paging,
  `since`, the reviews and review-comments mapping and the mark against the fake host and the
  memory host; `github.test.ts` the mark on the stub.
- `GitOps` (`git.ts`) runs local git with argv arrays: clone (`{depth, branch, noCheckout}`;
  `noCheckout` leaves the work tree empty for a reader that writes the files itself, as the skill
  sources' reader does, since a checkout on Windows refuses a whole tree that holds one name like
  `what?.md`: W8j-win-skfindred), fetch, branch, commit, rebase onto
  the base before a PR (conflicts are reported by file and the rebase aborted, leaving the tree
  clean), push with `--force-with-lease` only when asked and never on the default branch
  (U-108: the branch goes to the remote branch of its own name, `refs/heads/<b>:refs/heads/<b>`,
  so a push refspec in the folder's config never sends it elsewhere, and with `defaultBranch`
  declared a push to it is refused forced or not: "pushing main needs a human"),
  `isAncestor(base, of)` (has the base moved past the branch; any git failure throws rather
  than reading as "moved"), changed files, log, `remoteDefaultBranch()` (from
  `refs/remotes/origin/HEAD`; `validation` for an empty repository) and
  `localBranches(prefix)` and `remoteUrl(remote)` (null when there is no such remote). HTTPS
  auth passes an `http.extraheader` entry through the process environment (`gitConfigEnv()`:
  `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_n` / `GIT_CONFIG_VALUE_n`, git 2.31+, appended after any
  entries the caller's environment already carries), so the token is never on the command
  line where a process listing shows it and never touches disk (ADR 0069); with
  `GitAuth.origin` the key is `http.<origin>/.extraheader` (`tokenHeaderKey()`; a non-http(s)
  origin is `validation`), which git applies to URLs under that origin only, so a remote on
  another host or an `insteadOf` rewrite gets no token. The header is
  `AUTHORIZATION: basic base64("x-access-token:<token>")` (`tokenAuthHeader()`), never
  `bearer`: GitHub's git endpoint answers a bearer header with 401 "invalid credentials" even
  for a fine-grained PAT its REST API accepts (seen live on Windows, 2026-10-26: the setup
  check passed, every clone failed). Only network commands (clone, fetch, push) carry the
  header; local commands never see the token. Git's urlmatch lets the most specific matching
  `http.<url>.extraheader` win, so a header scoped to the origin would lose to a human's entry
  for the repository path: ours therefore sits on the repository URL itself (`tokenScope()`:
  credentials, query and fragment dropped, trailing slash added), and empty entries first reset
  every level that could carry an older header (the unscoped `http.extraheader`, the origin,
  the repository path). The repository path is written once, with its slash: git counts
  `<repo>` and `<repo>/` as equally specific, so that empty entry, read after every config
  file, also clears a header the human's config has on `<repo>`. Git LFS (the smudge filter
  of a checkout; a push's upload has `lfsTokenEnv()`'s entries since U-108) reads the same
  entries but takes the values of one key only, picking at random between keys that match a request equally well,
  sends every non-empty value of that key, and treats an empty value as no reset: so nothing is
  written at the repository's address without the token. Review of U-110 (round 2): an empty
  entry on `<repo>` as well made git-lfs send no token about one checkout in five ("Git
  credentials for ... not found", "smudge filter lfs failed"). Two limits remain with Git LFS
  only, both older than U-110 and seen in probes on 2026-12-14 and 15 (BLOCKERS.md, "A header
  in the person's own git config"): a header the human's own git config puts on `<repo>/` is
  sent by git-lfs beside ours on every LFS request (80 of 80), so a server that takes one
  Authorization header, as the stand-in does, refused all 40 clones; and one on `<repo>` is a
  key git-lfs may pick in place of ours (5 to 13 of 40 clones failed); one on an address inside
  the repository's (`<repo>/info/lfs`) matches the LFS request better than ours and replaces it
  every time (20 of 20 checkouts failed); git's own requests carried none of them. A remote
  outside `GitAuth.origin` gets no header at all. Every
  caller scopes the auth to its clone URL's origin (`gitAuthFor()` in intake, merge, the PR
  executor and project docs; the data import sets the origin itself). With
  `GitAuth.noRedirects` the command also gets `http.followRedirects=false`: by default git follows
  a redirect on a command's first request and sends the rest of the command, header and all, to
  the address it named, on any host. The skills reader sets it (a redirect then fails with
  "returned error: 302" and the reader tries once more without the token; U-108,
  `runtime.md`/`extensions.md`); the import, the PR executor and the merge do not, because GitHub
  answers a renamed repository with a redirect on its own host. A command that carries the
  header, other than a clone, also runs with `GIT_ALLOW_PROTOCOL=http:https` (`TOKEN_PROTOCOLS`;
  it overrides every `protocol.*.allow` setting) and `core.alternateRefsCommand` empty (U-108
  round 3): every command git starts inherits the header from git's environment, and in a task's
  folder, whose `.git` the run writes, a promisor remote's lazy fetch over a local path, ssh,
  ext::, git:// or a remote helper ran the upload-pack, ssh command, ext:: command,
  `core.gitProxy` or helper (`remote.<name>.vcs` holding a path into the folder) the folder
  named, and an alternates file made every fetch run `core.alternateRefsCommand`, each with the
  token's header in its environment (`git-auth.integration.test.ts`; `git.test.ts` pins both
  settings on a fetch and a push). The header and these two settings follow the URL git really
  uses, never the one written (U-108 round 4): `fetch` and `fetchRef` ask `git remote get-url`,
  `push` and `deleteRemoteBranch` ask `git remote get-url --push --all` (`pushUrlOf`), in the
  folder, where every include of the person's config applies as it does for the command. Only
  when that URL is http(s) inside `GitAuth.origin` does the command get the header and
  `GIT_ALLOW_PROTOCOL=http:https`. A `clone` gets no such rule (round 5): it makes a new
  repository and reads no folder's config, which is all the rule is for. With a token it places
  the header by `git ls-remote --get-url -- <url>` (`urlGitUses`), asked in an empty folder made
  in the temporary folder, with `GIT_DIR` set to it (no repository, so git looks for none) and
  `GIT_CEILING_DIRECTORIES` at its parent (a search would stop there too), so the person's global
  and system `url.<x>.insteadOf` apply and no repository's config does: a repository at the
  daemon's working folder steered `ls-remote` when it ran there, and one around the temporary
  folder would without both settings (the clone itself reads neither). When the folder cannot be
  made, or git gives no answer, the URL as given counts. A person whose git sends
  `https://github.com/` to ssh with `insteadOf` clones, fetches and pushes over ssh with their own
  key: at 4bdda6f3 the clone took its scope from the URL as written and carried the rule, and
  every clone failed with "transport 'ssh' not allowed" once a token was set; at 62024041 an
  `insteadOf` in a file an `includeIf "hasconfig:remote.*.url:..."` or `includeIf "gitdir:..."`
  pulls in still failed so, because it applies only once git has made the new repository, after
  `ls-remote` read the https URL. That clone keeps the header for the https URL in git's
  environment, where the person's own ssh command sees it; git sends it over no other transport
  and to no other address. The reset
  drops every `http.extraheader` in the human's own git config for our git calls, auth or not (a
  proxy or SSO header included): a deliberate choice for an agent's clone. Every command runs with
  `-c credential.helper=`, which
  empties the helper list from all config levels: Git Credential Manager (Git for Windows'
  system default) or any other helper is never asked for, never given and never told to
  erase a credential, so git uses exactly our token and the human's store is untouched. A
  consequence: a tokenless clone of a private repository no longer borrows the human's saved
  credentials; it fails with `provider_auth` "no token configured for <origin>". Every command
  also runs with `-c core.hooksPath=<the running program's own file>` and
  `-c core.fsmonitor=false` (U-108): no hook and no file-system monitor runs, neither one a
  run's command planted in its folder's `.git` (the process stand-in runs in the folder, and
  before U-114 the container mounted it whole, `.git` writable; since then the container's
  `.git` is read-only, ADR 0126 item 4; a planted
  `pre-push` hook ran on this computer during our push, the token's header in its
  environment) nor one in the person's own config. A file has nothing under it, so no hook is
  found, and nothing is made on disk. Every command also runs with
  `-c diff.ignoreSubmodules=all` (U-114, ADR 0126 item 2): `status` and `diff` never look into a
  repository inside the folder, which a run can make (`git init sub`) with a filter, a textconv
  or a monitor in its own `.git/config`; once tracked, git ran `git status` inside it, and so
  those, here. Nor does a fetch, so every command also runs with
  `-c fetch.recurseSubmodules=false` (U-114 round 3): `fetch` and `fetchRef` went on into the
  project's own submodule when the work tree's `.gitmodules` said `fetchRecurseSubmodules = true`,
  and ran the ssh command of a repository the run made in its folder, here
  (`pr-executor.test.ts`, "the project's submodule folder a repository of its own"). `git add`
  does not read `diff.ignoreSubmodules` either, so `commitAll` and
  `stageAll` add through `addAll`: `git add -A -- . ':(exclude,literal)<path>'` for each
  path `nestedRepositories()` names (the index's gitlinks, mode 160000, and each untracked folder
  `ls-files --others --exclude-standard` lists as "path/", which git does for a folder that holds
  a repository), plain `git add -A` when there is none. `nestedByKind()` keeps the two apart:
  a gitlink the index tracks whose folder still holds a `.git` (folder or file, by `lstat`) is
  left out of `git add -A` and then gets the pointer the run left with
  `git update-index -- <path>`, which reads that repository's HEAD (`resolve_gitlink_ref`) and
  runs nothing in it; one whose `.git` is gone (the run removed the submodule) is not left out,
  and `git add -A` records the removal. Red at 984fc809, which left every gitlink out: a new
  commit the run checked out in the project's own submodule kept the old pointer, and its
  removal was dropped. `commitAll` commits when
  `git diff --cached --quiet --ignore-submodules=dirty` says the index differs from HEAD (no
  work tree is read, and a gitlink the run staged itself counts), and `status()` lists each
  untracked file (`-uall`, up to 512 MB of output) with such a repository ("sub/") left out. The
  repository stays in the folder with its files and commits; none of it reaches the commit or
  the pull request, and a gitlink the branch already tracks is committed as the run left it
  (`test/git.test.ts`, "U-114", and "the project's own submodule"). The repository's own commit hooks (husky, lint-staged) and
  Git LFS's hooks do not run on our commits and pushes either, so `push()` uploads a task's Git
  LFS files itself before git pushes (U-108 round 2; `uploadLfs`, helpers in `lfs.ts`). Only a
  folder that may hold LFS files is looked at (`.git/lfs` exists, `.gitattributes` names
  `filter=lfs`, or `.git` is not a folder); no process runs for any other. `lfsPointersIn` lists
  the pointers the branch's commits carry that no branch of the remote has, with plumbing only
  (`rev-list --objects --filter=blob:limit=1024`, `cat-file --batch-check`, `cat-file --batch`;
  a blob under 1024 bytes in git-lfs's pointer form, as git-lfs's own `pre-push` read them).
  Each file's content is copied out of the folder's LFS storage (`<git-common-dir>/lfs/objects`;
  a regular file only, opened without following a link, its size and sha256 checked against the
  pointer while it is copied) into a repository made in the temporary folder, and
  `git lfs push --object-id <remote> <oids>` runs there, a hundred at a time, with
  `remote.<remote>.url` set to the push URL (the first line of `git remote get-url --push --all`
  in the folder), `core.askPass=`, and for an http(s) push URL `lfs.url` and `lfs.pushurl`
  pinned to its LFS address (`<url>.git/info/lfs`), and the token's header on one key at that
  address (`lfsTokenEnv()`: `tokenScope()`'s key with only the unscoped and origin resets, never
  the path's own; an address outside `GitAuth.origin` gets none). The person's own config does
  reach git-lfs there (probe of the join with U-110, 2026-12-15, git-lfs 3.4.1, 20 pushes each):
  a header it puts on `<repo>`, `<repo>/` or `<repo>/info` is less specific than ours and never
  went with the upload (20 of 20 pushes went through), but one on the LFS address is a key
  git-lfs may pick in place of ours (10 of 20 uploads failed), one on that address with its
  slash goes beside ours (20 of 20 failed at the stand-in, which takes one header) and one below
  it replaces ours (20 of 20 failed); git's own requests carried only ours (BLOCKERS.md, "A
  header in the person's own git config"). Git-lfs there reads none of the folder's config
  files, its `.lfsconfig` or its hooks: no `lfs.url`, `remote.<r>.lfsurl`,
  `lfs.standalonetransferagent`, `lfs.customtransfer.*`, `lfs.<url>.access`, credential helper,
  `http.<url>.extraheader`, `url.<x>.insteadOf`, `http.proxy` or `include.path` written there
  steers the upload. What guards that is the clean repository and the push URL check below; the
  two pins only repeat the address git-lfs derives from `remote.<remote>.url` by itself, and
  removing them fails no test. The push URL is the one setting it takes from the folder.
  `pushUrlOf` refuses every push URL of the remote that holds a control character (U+0000 to
  U+001F, U+007F), on every `push()` (token or none, Git LFS files or none) before anything is
  uploaded or pushed, and on `deleteRemoteBranch`, with `details.cause: "push_url"`
  (`PUSH_URL_CAUSE`, `holdsControlChar()`; U-108 rounds 3 and 4): it reads the raw values with
  `git config -z --get-regexp` (the `pushurl` entries, or the `url` entries when there are none),
  then every line of `git remote get-url --push --all` after `insteadOf`. Git-lfs reads its
  settings from `git config -l` one line at a time, so a line break in `remote.<r>.url` became
  more settings there (a transfer agent the run named ran with the token's header in its
  environment), while git read it as one URL; at 4bdda6f3 only the first push URL was checked,
  and only with a token or LFS files, so git still pushed to a second `pushurl` holding a line
  break. `pushFailure()` reads
  that refusal as "other" and `pushFailedWords()` gives "Forerunner did not push the work to
  o/sample: the push address in the task's folder holds a line break or another control
  character, which no real address has, so the task's run may have changed the folder's git
  settings. Cancel the task, and look at what it changed before you push its branch yourself."
  Refused before git pushes, with `details.cause: "lfs"` and `why`
  (`lfsPushRefusalOf()`): `not_installed` (asked in our own repository: in the folder, `git lfs`
  without git-lfs runs an `alias.lfs` the folder's config names), `missing` (a file's content is
  not here, or differs from its pointer, or is a link), `elsewhere` (the `.lfsconfig` on the
  branch, read as data with `git config --blob`, keeps the files on another server; the token
  goes to the push URL's host only, so Forerunner does not upload there) and `upload` (git-lfs
  failed; its words, redacted, end the message, and the sentence names the token and the
  repository's Git LFS storage only when that line names an HTTP status or a sign-in, access or
  storage problem, `LFS_SERVER_SAID`; otherwise it says "Press Try again; if it fails again,
  look at the repository on GitHub."). Only commits that hold pointers are refused:
  without a Git LFS filter in the person's git config (git-lfs not installed, or `git lfs
  install` never run), our `git add` stores the file whole and it is pushed as an ordinary
  file. `pushFailure()` reads an LFS refusal as "other"
  (never as a token without access, so no access hold) and a network failure of the upload as
  GitHub not answering; `pushFailedWords()` gives the task's sentence from `lfsPushWords()`
  (for example "Forerunner did not push the work to o/sample: the task changed files kept in
  Git LFS (logo.bin), and Git LFS is not installed on this computer, so it cannot upload them.
  Install Git LFS from git-lfs.com, then press Try again.").
  `GIT_TERMINAL_PROMPT=0`, `GIT_ASKPASS=""`, `SSH_ASKPASS=""` and `GCM_INTERACTIVE=never`
  keep it from prompting. Every command runs with `-c core.autocrlf=false -c core.safecrlf=false`
  (files byte for byte as committed, on both platforms), and every folder our git makes says the
  line endings in its own config (R-copystuck, ADR 0113 amendment of 2026-11-08): `clone` passes
  `--config core.autocrlf=false`, `init` and `pinLineEndings()` write `core.autocrlf=false` into
  `.git/config` (`pinLineEndings` reads it first with `--type=bool` and writes nothing when it
  already says so; true when it wrote). So any other git used in the folder (the person's own in
  this computer's copy or their project's folder, an agent's in its worktree) reads and writes
  files as ours does: the folder's config beats Git for Windows' system `core.autocrlf=true`,
  which wrote a file the person put back with CRLF that ours then read as changed. Only
  `core.autocrlf` is written: it is the one setting of ours that changes the bytes read or
  written; `core.safecrlf` only warns or refuses on the person's own `git add`. A folder made
  before the pin (W15-11) gets it at its next use: a reused task worktree at its next run's
  fetch (`PrTaskExecutor.executeIn`), an import checkout at its fetch (`data/import.ts`) and a
  project's folder at its session-end commit (`ProjectDocs.statusInFolder`); a failure to write
  it is logged, never fatal. Two runtime readers run git themselves, not through `GitOps`, and
  so rely on the folder's own config: the critic's diff (`loop/critic.ts`, `GitDiffPort`) and
  the project checks' "scripts before" read (`loop/project-checks.ts`, `scriptsBefore`). Error
  output is redacted (`redactToken()` removes the token raw and in its Basic form). git missing
  from PATH is `unavailable`, a spawn failure `provider_error`, a command the runner killed at
  `timeoutMs` (default 5 minutes) `timeout` naming the limit. `GitOpsOptions.runner` swaps the
  process runner (tests record argv and env). Every command gets `EMAIL=forerunner@localhost`
  unless `EMAIL` is set: git's own fallback, used only when no `user.email` is configured, so a
  commit never fails with "unable to auto-detect email address" on a machine whose person never
  set up git (Windows CI found it in the U-037 workspace commits), and a configured address is
  never overridden (`git.test.ts`). Git has no such fallback for the name: an account without
  one (a container user; Linux CI) fails every commit with "empty ident name not allowed". So a
  command that writes a commit (`commit`, `merge`, `rebase`, `cherry-pick`, `revert`, `am`,
  `stash`) first reads `git config --get user.name`, and only when no level sets it (and no
  `identity` was given) runs with `-c user.name=Forerunner`; a person's own name is never
  overridden. The data module's GitHub repository import
  (`data.md`) uses it to clone a project's repository onto its migration branch.
- `ensureBaseBranch` (`base-branch.ts`, ADR 0106) makes sure `origin/<base>` exists before a
  branch is made from it: an empty repository (no branch at all on the remote, as one just
  created on GitHub) gets one first commit on its default branch, written by the caller's
  `first(dir)` into a scratch repository and pushed (the doc set from `ProjectDocs` or the
  intake, a README with the project's name and goal from `PrTaskExecutor`), then the clone is
  fetched. A remote with branches but not `base` is `not_found` in words ("<repo> has no branch
  "<base>" to start from (it has main). Set its default branch on GitHub, then press Try
  again."); a first push that fails says, in words from `firstPushFailedWords` (`push-words.ts`)
  and never git's output, that the repository is empty and what to do: refused, `provider_auth`
  (not a transient code, so the runner does not try again at once): "<repo> is empty and GitHub
  refused Forerunner's first commit (the token may not write to it). Add a README on GitHub or
  check the token in Settings, then press Try again."; not reached, `provider_error`; anything
  else, `provider_error` with the host's one line ('git said "..."'). When someone else's first
  commit arrived meanwhile, theirs is used. Before, every task on an empty repository failed with
  git's "'origin/main' is not a commit", and then (review, 2026-11-02) a refused first push put
  git's multi-line output into the task's reason and its card.
- `push-words.ts`: `pushFailure(e)` sorts a failed push into unreachable, refused or other (with
  the one line that says why: the host's `remote:` line, else the reason after "[remote
  rejected]", else git's first line that is not its framing, redacted; the host's progress lines,
  "remote: Resolving deltas ...", are never the reason); `pushFailedWords` (a task's branch) and
  `firstPushFailedWords` (an empty repository's first commit) word them. The runner cuts a
  task's reason at 200 characters, so these stay under it for a usual name. Their git runs
  with `GitOpsOptions.untranslated` (the PR executor's `gitFor`, `ensureBaseBranch`'s scratch;
  TM-6, leftovers7-tailmerge: `UNTRANSLATED_ENV`, `LC_ALL=C` and an empty `LANGUAGE`), so
  git's words are read in English whatever the person's language; since W15-10 so does every
  GitOps of the runtime's merge step and docs copy (`loop/merge.ts`, `loop/docs.ts`; guard test
  `packages/runtime/test/git-untranslated-sites.test.ts`), whose words `must()` reads for a
  credential prompt; other GitOps keep the process's language. `GitOps` reports a
  failed command as `git push <branch> failed: <git's stderr>`, so git's first line shares a line
  with that header: `pushFailure` takes the header off before reading the lines. With git's
  default configuration the host's `remote:` line is git's first line; before (CI on 193e579), it
  was missed there and the person read git's generic "pre-receive hook declined" instead of the
  host's sentence. It was found only where `push.negotiate=true` makes git print two lines first
  ("fatal: expected 'acknowledgments'...", "warning: push negotiation failed..."), as in the
  development container's global config; `push-words.test.ts` feeds both shapes, and Windows'
  CRLF, through `GitOps.push` with a stub runner, so it does not depend on the machine's git.
  Over HTTPS a refused push (a token that may not write, an archived repository) ends with git's
  "fatal: unable to access '<url>': The requested URL returned error: 403" after the host's line:
  `HOST_REFUSED` (a 401 or 403, or a `remote:` line saying denied or permission) is read before
  "unable to access" counts as unreachable, and a refusal carries the host's line (`said`), which
  the words quote with what to do (R-2, polish-words: before, the person read "GitHub could not
  be reached"). A progress line is only a progress shape ("Writing objects", "Resolving deltas",
  "Total 3"): a host's reason that starts with such a word ("Writing to this repository is
  disabled") is the reason shown (R-3). `pushFailedWords` names no branch (C-59; the review of
  polish-words): the task's branch carries its id part ("fr/1a2b3c4d-write-the-guide"), and the
  sentence is the task's reason, read on its row, drawer and card, which name the task. A
  refusal leads with the host's line ('GitHub refused the push: "Permission to o/r.git denied to
  some-bot". Check the GitHub token in Settings and o/r on GitHub, then press Try again.'), so
  the Tasks row's "Failed: …", cut at 100 characters, reaches it; before, the head with the
  branch and the repository took the row.
  `GitOps.remoteBranches()` lists the remote's branches as last fetched; `changedFiles(base,
  head)` takes a head other than HEAD; `filesBetween(from, to)` compares two trees;
  `hasMergesSince(base, head)`, `setRef(ref, rev | null)`, `mergeFrom(ref, message?, {
  noFastForward })` (`--no-ff`: always a merge commit), `rebaseOntoFrom(onto, upstream, branch?)`
  (`git rebase --onto`: replays only the commits after `upstream`; aborted and the files named on
  a conflict), `refsUnder(prefix)` and `commitCount(from, to)` serve the dependent branches
  below. For the merge step and its record (ADR 0111): `resolveRef`,
  `mergeBase`, `mergeTree` (`git merge-tree --write-tree`, git 2.38 or later, null on a
  conflict), `conflictFiles` (the files such a merge conflicts in), `patchId(from, to)` (the
  patch id of a diff without context lines, "empty" for none) and `parentsOf`. For the hold of
  a person's commit (W15B-01): `commitsOnlyIn(rev, keep, max?)` (the commits `rev` has that
  nothing in `keep` reaches, oldest first, with parents and subject; `keep` goes to `git log
  --not` as given; null past `max`), `mergeAddsNothing(rev)` (a two-parent merge whose tree is
  the clean merge of its parents; false for a resolution or a change of its own, null when this
  git cannot tell) and `formerTips(ref)` (what the ref named before, from its reflog).
  `branch-rules.ts` holds what a task branch holds: `holdsMergedWork(git, base)` (the
  `DEPS_BASE_REF` marker, or a merge commit since `base`: such a branch is kept up to date by
  merging, never rebased) and `ownChangeId(git, base, head?)` (the patch id of the task's own
  change: from the marker, or from the marker merged with the base when the base was merged in
  since, or from where the branch left the base; the same change made another way keeps it, a
  commit on top changes it; null when it cannot be told). The merge step pins it at the accept;
  the PR executor uses both (dependent branches, below).
- `PrTaskExecutor.prepareReview(task)` (W15-27, the runner's review-only pass): a repository
  task's worktree put back on its branch (a local branch only; nothing fetched, committed or
  pushed), a project's folder as it is; null without a worktree or a branch, or when git refuses
  the checkout (the specialist then runs again). Test: `pr-executor.test.ts` 'w15-review, wave 15'.
- `PrTaskExecutor` (`pr-executor.ts`) forwards `chooseSpecialist` to its inner executor (the
  specialist the next attempt runs with, which the runner names on `task.started`; ADR 0108) and
  wraps any task executor in the branch-and-PR flow: clone
  or fetch into a per-task worktree (`ensureBaseBranch` for an empty repository), branch from
  the base (or the existing PR branch), run the
  inner executor inside the worktree, commit, rebase onto the base, push and open a pull
  request whose body carries the outcome, the acceptance criteria (no heading when there are
  none) and the report without its "Lesson:" lines (`withoutLessons`; the commit message is the
  report as plain text, `plainReport`, L-19); a second run on the same task updates the PR.
  No commit body that is pushed names the task by its id (W15B-13: the task's commit, the
  work-in-progress commit `workInProgressMessage` and the brought-back one; before: "Task
  <uuid>."): the title is the subject. Since run L3 no commit in the person's folder does
  either (live check 3, L3-run-11: git log read 'Workspace before "..." (task 01a1ddb7-…)' once
  per attempt): the snapshot is `snapshotSubject`, 'Workspace before "<title>"', and the
  set-aside and failed-run leftovers are 'Set aside: "<title>" was cancelled' and 'Left by a
  failed run of "<title>"'. What code found by the id in the message it finds by refs of its own:
  `snapshotRef` (`refs/forerunner/before/<task>`, the task's last snapshot, which
  `loop/critic.ts`'s diff of kept work reads) and `firstSnapshotRef` (`refs/forerunner/first/
  <task>`, the folder before the task, which `loop/project-checks.ts`'s `scriptsBefore` reads),
  set when the snapshot commit is made. A folder an earlier version wrote keeps its "(task <id>)"
  commits, which both lookups still read (`builtOnBy` reads both subjects; `WIP_SUBJECT` as before).
  A run that changed no file fails with "The run changed no file. It reported: …" in plain words
  (`emptyChangeSummary`, L-18, polish-words; before, the raw report and "(no changes were made in
  the worktree)"), with only the report's first sentence, cut at a word past 160 characters: two
  sentences in all, which the failed-task card quotes (W15-52: it quoted the whole report).
  w8i-tests-carried (W8e-left-66 b, L4-money-113): a full stop before a closing quote or
  parenthesis ends the first sentence ('... one line, "The kite club meets on Sundays." (the git
  status ...': before, it ran on into the parenthesis and was cut inside it, '...shows…'), and a
  sentence too long for the card is cut at a word outside any parenthesis (`cutOutsideParentheses`,
  local to pr-executor.ts, D-L4-30); `w15-words.test.ts` "w8i-tests-carried, wave 8".
  **One branch per task** (R-branch, leftovers7-merge): the branch is
  `taskBranchName(task)`, `fr/<the id's last 8 hex characters>-<title>`, stored on the task at
  its first run. Before, it took the id's first 8 characters, which are a UUIDv7's creation
  time and the same for 65 s: two tasks titled alike created within a minute got one branch,
  and the second found the first's open pull request by branch name, resumed it and pushed its
  work onto it. A pull request found on the task's branch whose body names another task
  (`openedForAnotherTask`: the hidden mark `forerunnerMarker`'s `task`, or the visible
  "Task <id>, session ..." line pull requests opened before wave 15 end with) is never resumed:
  a task that stored such a name before the fix moves to its own (`unusedBranch`, the name or
  `-r<n>`). Tests: `pr-executor.test.ts` "leftovers of wave 7, merge side"; the real daemon
  (`real-daemon-merge.test.ts`, same describe) lists two pull requests for two such tasks.
  **No id in what a person reads on GitHub** (W15-08, live check 2 F9): a task's pull request
  body ends "Opened by Forerunner in the session started 2026-11-09 04:12 UTC." and the hidden
  mark `<!-- forerunner:pr project=<id> task=<id> session=<id> -->` (`forerunnerMarker`,
  `readForerunnerMarker`; values URI-encoded; the same form ends the runtime's status and
  scaffold pull requests, W15-01); a later run's comment starts "Updated in the session started
  …" (`sessionWords`, the session's start, else its creation).
  **A task that waits for unmerged work builds on it** (C-49, ADR 0106; kept true by ADR
  0111, 'dependent-branches'): `unmergedDependencies` walks `depends_on` (deepest first) for
  done tasks of the project whose branch still has an open pull request on the host;
  `dependencyBase` merges their branches, in order, into the base on a detached HEAD, each with
  a merge commit (`--no-ff`, never a fast-forward, so a branch that brought a dependency in
  always shows it), and keeps the commit under `DEPS_BASE_REF` (`refs/forerunner/deps-base`) in
  the task's worktree, with one ref per dependency held (`depsHeldRef`,
  `refs/forerunner/deps/<task id>`, the commit of its branch merged in); the task's branch starts there, so its specialist sees the work. Since ADR 0130 that is every
  accepted, unmerged task of the project on that repository, not only the ones it depends on, and the
  task keeps their ids (`task.builds_on`). Its PR still targets the default branch and
  says `buildsOnText` ('Builds on #4 (not merged yet): this pull request includes its changes.
  Merge #4 first, or use Merge in Forerunner, which merges them in order.'; never "Merge in any
  order", which held only for GitHub's merge commits); `withBuildsOn` keeps that paragraph of
  the body true when what it builds on changes (`GitHost.updatePullRequest`). Its
  `changedFiles` are `GitOps.filesBetween(DEPS_BASE_REF)` (its own work only), and the critic's
  `GitDiffPort` diffs from that ref too (`runtime.md`). The marker is never removed while the
  branch holds a dependency's commits (only a rebuild onto main without open dependencies
  removes it; a marker the checked-out branch does not hold is stale and dropped). A branch
  that holds merged-in work (`holdsMergedWork`: the marker, or a merge commit since the base,
  such as GitHub's Update branch) is kept up to date by a merge, never rebased (`mergeMoved`
  after the run and in `continueResolved`, only when the base or a dependency moved; a later
  run reuses the base while nothing under it moved, `baseStillHolds`). **Rebuilds** (ADR 0111):
  `rebuildBranch` reads what each held dependency became (`heldState`: `open`; `in_main`, its
  commit is in the base, a merge commit, nothing to do; `copied`, merged by squash or rebase;
  `closed`; `redoing`, its task is being done again; `cancelled`) and, when one went away, rebuilds the
  branch: the base again with the
  dependencies still open, then `git rebase --onto <new base> DEPS_BASE_REF`, which replays only
  the task's own commits; the marker then names the new base, or is removed. A run does it
  before the inner executor (a resume) and again before its push; a rebuild that conflicts is
  aborted and files the rebase-conflict request with the dropped pull requests named
  (`droppedWords`). `rebuildDependents(projectId, changedDependencyTaskId, hooks)` does it for every done task of the
  project that builds on that one (`buildsOn`: `depends_on` and `builds_on`, directly or through
  others) and whose worktree holds it (`rebuildTask` for one task), a task before those that build on
  it. **While a task is done again nothing that builds on it moves** (`redoing`: kept, `waits`; ADR
  0130); accepted again, its branch is open with another head. A kept dependency whose branch has a
  new head, from a rebuild or a redo, is marked `rebuilt` (`HeldDependency.rebuilt`) and the dependent
  is rebuilt onto it (R-chain, leftovers7-merge2: when the
  middle of a chain could not be rebuilt at first, the third had been rebuilt onto the middle's
  old head, which still held the first task's pre-squash commits, and nothing rebuilt it again);
  `rebuildDependents` passes each task it rebuilt in the pass on to the tasks after it
  (`rebuildTask(task, hooks, onlyIfHolding)` takes one id or several). A task after one whose
  rebuild could not run cleanly in the pass (`STUCK_REBUILDS`: busy, held, failed, conflict) is
  not looked at (`waits`, W15-03): it still holds that one's old head, and rebuilding it onto
  that head merged into main gave a false add/add conflict and a card (live check 2, F1). Each: the branch as the
  host has it, rebuilt,
  `hooks.beforePush(rebuild, pr)` (the runtime settles the merge record there), then a push
  with a lease (never the default branch) and the "Builds on" line updated. A worktree a run or
  another rebuild uses is skipped (`busy`; the run rebuilds it itself), as is one the person
  left something in (`folderHold`, W15-02: uncommitted changes, `held: "changes"`, or a commit
  on the task's branch that GitHub's branch lacks, `held: "commits"`; Forerunner's own unpushed
  steps, a base merge before its push and work-in-progress commits, do not hold it; a commit
  nobody can tell holds it, never reset away). A rebuild whose push does not go through is put
  back at once (the branch as GitHub has it, the marker and held refs as they were), and one a
  stop of the app cut short is put back at the next try (`REBUILD_PENDING_REF` names its head
  until the push went through, `REBUILD_BEFORE_PREFIX` keeps what to put back,
  `undoUnpushedRebuild`); before, the local marker already named the new base, so the next try
  found nothing to rebuild and the pull request kept the work that went away. The same rule
  holds at a run's start (W15B-01): `executeIn` resets the task's branch with `checkout -B` at
  two places, the resume of a branch whose pull request is open (no work in progress: the
  branch as GitHub has it) and the start from the base, which runs over a local branch of the
  same name whenever the name is kept: the redo from the base while the pull request is open (a
  Redo that closed a merge card, "Do the task again"), and since the review
  of fix/w15-tail every Try again or Redo of a task whose earlier run opened no pull request (it
  failed, timed out, changed nothing or its push was refused; GitHub may have no branch of it).
  Before each, `personsCommitAtRisk(git, branch)` reads whether the reset would leave a commit
  of the person's on no branch: of the task's local branch, and of the folder's HEAD while it is
  on that branch or on no branch (a HEAD on another branch keeps its commits), the commits
  nothing else reaches (`GitOps.commitsOnlyIn`). Kept, so not at risk: every branch on GitHub as
  the folder fetched it, and what the task's branch on GitHub named before a later push replaced
  it (its reflog, `formerTips`: the person rewrote it there), the folder's other local branches
  (the person kept the commit there), Forerunner's own task commit whose push did not go through
  (`RUN_UNPUSHED_REF`, set from the commit until the push, in `executeIn` and `conflict`,
  cleared once pushed), its rebuild (`REBUILD_PENDING_REF`) and the base its work builds on
  (`DEPS_BASE_REF`, the held dependencies). Of the commits left, work in progress
  (`WIP_SUBJECT`) and a merge that holds nothing of its own (`mergeAddsNothing`; Forerunner's
  merge subjects where this git cannot tell) are not the person's; anything else, or a list too
  long to read, holds the run (fails closed): nothing is reset, no model is called, and the run
  returns `needs_human` with `HELD_FOR_COMMIT_RESUME` ("Its task folder has a commit that is not
  on GitHub: push it or undo it, then press Try again.") or, for any start from the base,
  `heldForCommitRedo(base)` ("…, and doing the task again from main would drop it: undo it or
  keep it on another branch, then press Try again."); the runner files the cannot-run card from
  it. An unpushed rebuild is put back first (`undoUnpushedRebuild`), but never while the
  folder's HEAD is on no branch past it (that HEAD holds a commit of its own, which the hold
  then reads). Changes nobody committed are set aside under `failedRef` before, as for any run
  cut short (kept, not said). **One lock per task folder** (`githost/worktree-lock.ts`, exported:
  `inWorktree` waits, `tryWorktree` skips a busy folder, `worktreeBusy`; keyed by the resolved
  path, in this process): every git step in a task's worktree takes it, the PR executor's run,
  a resolved conflict, a rebuild, setting work aside, and since leftovers7-merge2 (R-lock) the
  runtime's merge step too (`loop/merge.ts`: bringing the base in and pushing it, reading the
  reviewed commit, the files of a conflict), so a rebuild and a merge never interleave in one
  folder. `conflictsWithBase(task)` (R-conflict) reads, in the task's worktree under the lock,
  the files its branch on the host conflicts in with the base (null when busy or gone).
  `mergeMethodOf(task, mergeSha, head)` reads how a PR was merged on the
  host (two parents: `merge`; one: `rebase` when the PR had several commits and the last one is
  repeated, else `squash`). A redo of a task whose PR was merged or closed (none open) pushes to
  a fresh branch (`freshBranch`: the old name with `-r2`, `-r3`, ... that no host branch or PR
  used), so a branch GitHub keeps after a merge never makes the push fail. Dependencies whose work conflicts with the base or with each other end the run as
  `needs_human` before the inner executor runs, with `dependencyConflictWords` ("The work it
  builds on conflicts: "B" (pull request #2) and "A" (pull request #1) both change index.html.
  Merge them on GitHub, resolving the conflict, then press Try again."), which the runner's
  "could not run" card carries; nothing is dropped silently (a merge git refuses with no
  conflicting file, such as local changes in the way, fails the run with git's words). A task
  with nothing unmerged
  before it starts with no `DEPS_BASE_REF` and works as before. A rebase conflict pushes the branch as it is (so the person can fetch
  and resolve it; the steps name the worktree when the push fails) and becomes a blocking
  `decision` request (`change_card.key` `REBASE_CONFLICT_KEY`, the branch, base, files and
  whether it was pushed; W15-06: the open pull request's `pr_number`, the task's title and
  `again`) with the task outcome `needs_human`. With a pull request open on the branch its last
  step says the agent checks the branch and updates #N (before, it promised to open the pull
  request that already existed, live check 2 F6); the card's Inbox words are
  `rebaseConflictCard` in the runtime's `daemon/request-words.ts`. Its first sentence, the card's
  title, names the task ('"Write the guide" conflicts with main in README.md'), never the branch
  (W14-5, polish-words: it read "Rebase of fr/e34de89b-… onto main conflicts in …"); the steps
  name the branch, where the person fetches it. Its options each lead somewhere
  (U-028): the runtime's `syncPrAnswers` applies the answer (`runtime.md`), and the task's next
  run reads it from the card (`outcome`, then `consumed_at` once a run used it). "I resolved
  it" first finishes a rebase or merge the person left under way in the task's folder
  (`GitOps.finishUnfinished`: a resolved file is staged, a commit the resolution emptied is
  skipped, a file still holding conflict markers files the card again with the step left under
  way; git's messages are never parsed), then takes the person's branch: the folder's when a
  step was just finished there, or when it holds the base and the host's does not (committed
  here, not pushed), else the host's, else the folder's (`GitOps.hasRef`). The run reads the
  answer before its start's clean-up, which skips `cleanAfterCutShortRun` while "I put them together"
  waits (TM-2, leftovers7-tailmerge: before, the clean-up aborted the person's half-done
  rebase, the resolution was lost and the same conflict came back as a second card). It then
  checks the base is in it (rebasing when not; a conflict that is still there files a new
  request), pushes (with a lease when the person's rebase rewrote it)
  and opens the PR without running the inner executor again (`costUsdMicro: 0`); "Drop the
  branch and retry from scratch" starts the branch again from the base, runs the inner
  executor and replaces the old branch on the host (force with lease); "Cancel the task" is the
  runtime's alone. A request filed before the key (the same options) is read the same way. A
  later card of the task that the runtime marked `REDO_FROM_BASE_FIELD` (`redo_from_base`: a
  rebuild card's Redo, R-rebuildcard's fix-up) is read as "dropped" (`conflictAnswer`), so its
  next run starts again from the base and the open pull request gets the new work; before, that
  redo resumed the open branch, rebuilt it again and hit the same conflict. No
  changes means `failed`: the branch holds no file of the task's own from where its work
  started (`holdsOwnChange`: from `DEPS_BASE_REF`, else the base; Local only and the try folder
  never count; a git error falls back to "this run committed, or a pull request is open"), not
  "this run committed nothing" (TM-1, leftovers7-tailmerge, ADR 0111 amended 2026-11-09).
  Before, a redo from the base (Drop, a card's Redo) that changed nothing on a task with an
  open pull request force-pushed the base's head to it, and the empty pull request went to
  review and was offered for Merge; a run that continued a paused task's work and added
  nothing more failed "no changes" although its branch held that work. A pull request open on
  the branch is now closed instead (`closeEmptied`: one comment saying why, then the close;
  the branch on the host stays as it was) and the result's summary is one sentence
  (`emptiedSentence`: "The redo from main changed nothing, so #4 was closed."; W15-64); a close the
  host refuses leaves the pull request and the old summary. The same reading runs again after
  the branch is brought up to date with the base (the rebase or the merge before the push) and
  in `continueResolved` before its push (TM-1's sibling, the review fix-up): a branch whose
  change the base already has (the rebase drops a commit the base holds, a merge of the base
  leaves nothing, or the person's resolution kept the base's side only) is not pushed; its open
  pull request is closed (`endUpToDate`, `closeEmptied` with `up_to_date`: "Brought up to date
  with main, this task's work no longer changes anything, so this pull request is closed. Its
  branch is kept.") and the task fails in one sentence ("#4 no longer changes anything on
  main, so it was closed.", or "The main branch already has this change." with no pull request). Before,
  a Tasks-tab Redo or a rework of a task whose change had reached main force-pushed main's head
  to its pull request, which the critic accepted and the Overview offered for Merge, and a fresh
  task's push opened an empty pull request. A task without a repository runs in the folder `workspaceFor` names
  (U-037, ADR 0097: the runtime passes the project's workspace for a project with no repository
  link), kept as a local git repository: `inWorkspace` writes a `.gitignore` for caches when the
  folder has none (`ensureWorkspaceGitignore`, `WORKSPACE_GITIGNORE`: `__pycache__/`, `*.pyc`,
  `node_modules/`, `.venv/`, ...; live, 2026-11-02, a Python run's bytecode was staged into the
  project; a `.gitignore` link, dangling too, counts as one it has, U-113: a run can leave one,
  and the write made the file it points to), says our line endings in the folder's git config (`pinLineEndings`, for a folder
  made before `init` did; a failure is logged and the run goes on; R-copystuck), commits what is
  there as the baseline
  ("Workspace before ..."; an empty first commit for a fresh folder), runs the inner executor
  with that folder as its worktree, stages the run's change (`GitOps.stageAll`) and returns the
  folder as `worktree` with the staged files as `changedFiles`, so the critic's `git diff HEAD`
  there is that run's change; without `workspaceFor` the inner executor runs directly, as before.
  The workspace's commits use the executor's `identity`, else `WORKSPACE_IDENTITY`
  (Forerunner, forerunner@localhost). A task the person cancels while it runs or is reviewed
  (phase C, ADR 0105): `setAside(task)` takes what its run changed out of the folder it ran in
  (the workspace, else the task's own worktree of the repository; nothing for a project linked
  to the person's own folder) with `GitOps.setAside(ref, message)`: every change since HEAD,
  new and deleted files included, becomes one commit under `setAsideRef(task.id)`
  (`refs/forerunner/set-aside/<task>`, HEAD does not move) and the folder goes back to HEAD;
  with nothing to set aside an older commit under the ref is dropped. `bringBack(task)` (Undo
  of the cancel) applies that commit's diff on top of the folder as it is now
  (`GitOps.bringBack`: `git diff --binary --no-color --no-ext-diff`, so a person's
  `color.ui=always` or external diff tool cannot spoil the patch, then `git apply`, all or
  nothing; before, such a config made every bring-back a `conflict`): `restored` with the files, `conflict` when
  the folder changed in the same places since (the ref stays), `missing` when nothing is set
  aside. Ignored files stay where they are. `GitOps.commitFile(path, content, message)` commits
  one file's content on top of HEAD through a temporary index (`GIT_INDEX_FILE`), the files in
  the worktree untouched, and moves HEAD only if nothing moved it meanwhile; `fileAt(rev, path)`
  reads a file as a commit holds it. The runtime uses them for the person's answers in a
  workspace's decision record, so a run going on there never holds them in its change set (a
  cancel's `setAside` took them out before, phase C review). A variable a caller passes in
  `env` adds to the ones `GitOps` sets. **A paused task keeps its work** (budget-resume, [ADR
  0112](../decisions/0112-a-budget-stop-is-a-clean-pause.md) amended 2026-11-08): in
  `executeIn`, a result in `WIP_OUTCOMES` (`paused`, `needs_human`, `usage_limit`, `killed`)
  is saved by `saveWorkInProgress`: one commit on the task's own branch,
  `workInProgressMessage` ("Work in progress: <title> (paused at its budget)", then "Where I
  stopped" and "Left to do" from `result.handoff`, then the task), `wipRef(task)`
  (`refs/forerunner/wip/<task>`) set to it, the task's own files returned as `changedFiles`
  (`ownFiles`: from `DEPS_BASE_REF` or the base), and pushed (force, never the default branch,
  through the `neverPush` guard; `isNeverPushed(e)` is said in its own words) only when the
  `pushUnfinishedFor(task)` dep says the project's "Push unfinished work to GitHub" is on. The
  next run checks out that branch when `workInProgress` finds the marker in it (never `checkout
  -B` from the host), merges in what a person pushed to the host's copy and the base when it
  moved (`Bring in main`; never a rebase, ADR 0111), and a conflict goes to `conflict` (the
  rebase-conflict card); "Do the task again" and the fresh path drop the
  marker, and a run that went to review removes it. A run after the drop that pauses before
  review marks its work in progress as made from the base (`wipFromBaseRef`, beside `wipRef`):
  the next run continues it while the drop is still unused (`workInProgressFromBase`), never
  brings the host's branch (the dropped work) into it, and its pushes replace the host's branch
  (TM-3, leftovers7-tailmerge; before, every run after such a pause started from the base again
  and lost the work since the redo); a pushed work in progress with no pull
  request is replaced by a force-with-lease push. A `failed` or `timeout` result's leftovers go
  to `failedRef(task)` (`setLeftoversAside`, W6-24), so the next attempt starts clean. A run
  the app's close or a crash cut short does neither (both happen only after the inner executor
  returns): the next run first ends a git step left half done (`GitOps.abortUnfinished`: a
  rebase, merge, revert or cherry-pick) and sets uncommitted leftovers aside under the same ref
  (`cleanAfterCutShortRun`, R-dirtyworktree, leftovers7-merge), before any checkout; while the
  task's "I put them together" waits, a step under way is the person's and is finished instead (TM-2,
  above). Before, it
  carried them into its own work, git refused its `checkout -B` ("untracked working tree files
  would be overwritten"), or a half-done rebase made the next conflict card name no file. In a
  project's folder (`inWorkspace`) `FolderWork` keeps each run's change as a commit of its own with
  the same message, a pause's marked by `wipRef` too, so the task's next run is reviewed with it
  ([ADR 0127](../decisions/0127-work-in-the-persons-own-folder.md)). `setAsideWork(task)` (the runner's `setAside`
  for a stopped run, and the cancel of a paused task through the commands' `setAsideWork` port
  and the budget card's Cancel): in a repository the worktree's uncommitted changes as before,
  then the work in progress kept under `setAsideWipRef(task)`, the branch reset to where its work
  started, and a pushed branch with no open pull request deleted on the host
  (`GitOps.deleteRemoteBranch`); in the project's folder `FolderWork.setWorkAside`, only while no other task ran after it,
  else `{ files: [], kept: '"Y" built on it' }`. `bringBack(task)` restores the work in
  progress first (repository: `resetHard` to it and the marker again, pushed again when the
  setting is on; folder: `FolderWork.bringWorkBack`), then what a stopped run changed. Tests: `pr-executor.test.ts` "a
  paused task keeps its work and continues from it". `GitOps` gained `commitAll(message, { allowEmpty })`, `hasCommits`, `stageAll`, `stagedFiles`
  and `setRemote` for it and for the repository creation; `createRepo` takes `autoInit` (default
  true, the host's README commit; false: an empty repository for a first push).
- **A task in a copy of the folder** ([ADR 0136](../decisions/0136-agents-side-by-side.md)). `PrTaskExecutor.canWorkBeside`
  says whether a task may run beside others (a repository project: always, each task has its own worktree; a folder: only when
  `copyFits`, 20,000 files and 500 MB, and the task has not worked in the folder before). `inCopy` copies the folder
  (`githost/folder-copy.ts`) to `<worktree root>/beside/<task id>/`, runs there, and `joinCopy` brings it back: `FolderWork.bringIn` puts the result
  into the folder or answers `clash` with the files; `changedOutside` and `bringOutside` do the rest, from the marks of
  every file taken when the copy was made (`marks.json` beside it). `settleCopy` brings in what a crash or a fault
  left, at the start and before the task's next run. `besideRef` keeps which runs a run in a copy did not see. Tests:
  `packages/runtime/test/folder-beside.test.ts`.
- **A folder kept in step with GitHub** ([ADR 0135](../decisions/0135-folder-and-github-in-step.md)). `FolderInStep`
  (`githost/folder-in-step.ts`) extends `FolderWork`: `round` reads the folder and the branch, compares each file
  with the two trees kept from the last agreement (`refs/forerunner/in-step/folder` and `.../github`), moves
  what only one side changed, merges what both changed on different lines, and answers the conflicts. Files go
  into the folder only through `FolderWork`'s `move`; a commit goes up with a plain push, never forced, and
  a refused one starts the round again. `refs/forerunner/in-step/pushing` and its two trees name a push before it is made,
  so a crash after it is not taken for somebody else's change. A repository with no common commit any more is
  `new_history`; `goOn` is asked before anything is moved (`held` when it says no). It asks nobody and knows no words: `FolderGitHub` in the
  runtime does. `PrTaskExecutor.withFolderInStep` holds the folder for it (null when a task works there), and
  `beforeFolderRun` is called before a task takes the folder. Tests: `folder-in-step.test.ts`.
- **A pull request's preview and taking merged work out** (merged-actions, the owner's decisions
  of 2026-11-02 "pr_preview" and "merging"). `GitOps.fetchRef(ref)` fetches one ref of the
  remote (GitHub's `refs/pull/<n>/head` for a pull request whose branch is gone; false when the
  remote has none); `worktreeAdd(dir, rev)` makes a second working folder of the clone at a commit
  with no branch (`git worktree add --detach`), `worktreeRemove(dir)` removes it whatever was
  changed in it and prunes a folder that is gone (the runtime's `ProjectDocs.previewPullRequest`
  puts a waiting pull request's version beside the project's copy with them); `revert(commits,
  { mainline })` takes commits back on the current branch (`git revert --no-edit`, `-m 1` for a
  merge commit's change against its first parent), aborting on a conflict with the files named;
  `commitsNotIn(from, to)` lists a branch's own commits that `from` lacks, oldest first, without
  merge commits. A merge commit whose merged side carries a commit of a task this one waits for
  (`carriesDependencyWork`: the dependency's branch on the host or its record's reviewed commit,
  in the merged parent and not in the first) is `unknown_shape` (R-takeoutdep, leftovers7-merge:
  `-m 1` took the dependency's work out of main too). `PrTaskExecutor.takeOut({ task, number,
  mergeSha, headSha, branch })` (a new method; the runtime's `TaskTakeOut` calls it) works in a
  clone of its own
  (`<worktreeRoot>/<task>-take-out`, under the same per-folder lock as a worktree, never the
  task's worktree), fetches (and `refs/pull/<n>/head` when the head is on no branch), checks the
  merge commit is in the default branch, asks `takeOutPlan(git, mergeSha, headSha)` how to take it
  back (two parents: `revert -m 1`; one parent and the pull request's own commits copied onto the
  default branch ending at the merge commit, each matched by patch id: a rebase, the copies
  reverted newest first; one parent whose change is the pull request's whole change: a squash,
  reverted without `-m`; anything else null), makes `branch` from the default branch, reverts and
  pushes it (forced with a lease, never the default branch, through `neverPush`). It returns
  `TakeOutGitResult`: `pushed` (branch, base, repo, `how`, `sure`, the commits), `conflict` (the
  files; nothing pushed), `unknown_shape`, `not_in_main` or `no_repository`. A pull request of one
  commit squash-merged or rebase-merged leaves the same shape in git: its one commit is taken back
  either way and `sure` is false, so the runtime's words say "merged", not which (review of
  merged-actions: a rebase read "squash-merged"). The clone is removed once the push or the
  conflict is done (a failure to remove it is logged; the next take-out fetches into it). Test:
  `test/take-out.test.ts` on the fake GitHub's own merge, squash and rebase, of two commits and of
  one, and the clone gone after each.
- **Local only** (`local-only.ts`, merged-copy, [ADR 0113](../decisions/0113-the-copy-follows-every-merge-and-local-only.md),
  the owner's decision of 2026-11-02): a repository project's folder that never leaves this
  computer and that agents can use. `LOCAL_ONLY_DIR` ("Local only"), `TRY_DIR`
  (".forerunner-try", a review's try folder, W6-26), `SKILLS_DIR` (".forerunner-skills", the copy
  of a run's skills, skills-find SK-8, ADR 0124 amendment 2026-12-05) and `NEVER_PUSHED` (all
  three); `FORERUNNER_OWN_DIRS` is Forerunner's own two (`TRY_DIR`, `SKILLS_DIR`).
  `excludeNeverPushed(dir, folders)` appends `/<folder>/` to the clone's `.git/info/exclude`
  (idempotent; `.gitignore` untouched); with `{ dropOthers: true }` (the PR executor's task
  worktrees only: this computer's copy keeps the person's own files there out of git) it also
  removes Forerunner's line for a `NEVER_PUSHED` folder not in `folders` (R-exclude,
  leftovers7-merge: a reused worktree kept `/Local only/`
  after the repository started tracking a folder of that name, so the agent's new files there
  were silently left out of the commit). The PR executor's `excludedFolders(git, target)` is
  `FORERUNNER_OWN_DIRS` when the base tracks Local only, else all three, for the exclude and for
  the files a run reports as changed; a project without a repository has its workspace exclude
  `FORERUNNER_OWN_DIRS` (`inWorkspace`), so the skills' copy is never committed there either.
  `excludeCommandCaches(dir)` (live-early W8j-lce-pycache-repo) appends
  `COMMAND_CACHE_PATTERNS` (`@forerunner/platform` `command-caches.ts`: `__pycache__/`,
  `*.py[cod]`, `.pytest_cache/`, `.mypy_cache/`, `.ruff_cache/`, `.DS_Store`, `Thumbs.db`) under
  the line `COMMAND_CACHES_EXCLUDE_HEAD` to the same `.git/info/exclude` (idempotent, the
  person's `.gitignore` untouched, false without a git folder). Both write only into a `.git`
  that is a folder of its own (U-114, ADR 0126 item 3): a `.git` link or a `gitdir:` file, which a
  run's command can put in a task folder (in the process stand-in or with host commands; in the
  container the folder's `.git` is read-only, ADR 0126 item 4), and a link at `.git/info` or `.git/info/exclude` are
  refused with `path_not_allowed` ("The .git in <folder> is not a folder of its own ...;
  Forerunner writes nothing through it.", `gitNotOwnFolderSentence`; "... has a link at
  info/exclude; ..."); before, the lines went into `<path>/info/exclude` of the folder the file
  named, or where the link pointed. Only the skills copy (`SkillCopies.copyIn`, runtime.md)
  passes `{ linkedWorktree: true }`, so a person's own linked worktree (a `.git` file) gets its
  line in the repository's common folder, as before; a `.git` link is refused there too.
  `refuseForeignGit(dir)` is the same check alone: `executeIn` and `inWorkspace` (and the
  runtime's session commit in a project's folder, `statusInFolder`) ask it before any git
  command of Forerunner's in the folder, so a task folder or a workspace whose `.git` a
  run replaced fails with `path_not_allowed` and nothing is written where it points. The PR
  executor calls it in every task clone and in a workspace, the runtime in the docs clone, the project folder's session
  commit and `pushWorkspace` (repo-create); never in this computer's copy, which is the
  person's. A file of these names the repository already tracks stays tracked (git's excludes
  never hide a tracked file). Installs (`node_modules/`, `.venv/`) are not in the list: some
  repositories track them on purpose. Before (the real-model check on 7fd4024d) a Python task's
  `tests/__pycache__/*.pyc` and `.pytest_cache/` reached its pull request, since only a folder
  project had `WORKSPACE_GITIGNORE`. A push that would carry a file
  under `.forerunner-skills` is refused like Local only ("..., Forerunner's copy of a run's
  skills. Press Try again ..."; `packages/capabilities/test/git.test.ts` "skills-find, SK-8"). `GitOpsOptions.neverPush`: before every `push`,
  `neverPushedIn(branch, defaultBranch)` lists the paths under those folders the push would
  upload (tracked at the tip, or touched by any commit no remote branch has: `git log <branch>
  --not --remotes=origin`), a folder the remote's default branch already tracks being the
  repository's own; any is a `path_not_allowed` refusal with `neverPushedWords` ("Forerunner did
  not upload the branch ...: it holds "Local only/notes.txt", files of Local only, which never
  leave this computer. Press Try again to redo the work without them."), `isNeverPushed` tells it.
  The branch is named without its task-id part (`branchWords`: "fr/1a2b3c4d-write-the-guide" reads
  "write-the-guide", C-59, polish-words); the stored name keeps it, so same-titled tasks keep two
  branches.
  `trackedUnder(rev, folders)` reads the files a commit tracks under them (`-z`, raw names),
  the folders matched in any capitals (`sameFolderName`: NFC, then lower and upper case folded):
  it reads the top of the tree first and lists the names that match as the tree spells them, since
  git's pathspecs are exact and `ls-tree` takes no `:(icase)`. `underNeverPushed` matches a
  path's first name the same way, and `neverPushedIn`'s log passes `:(icase)<folder>` with
  `GIT_LITERAL_PATHSPECS=0` (the person's own setting would make it a literal name). On Windows
  and macOS a tree's `local only` is the folder `Local only`: before (U-113, review of 8d3b8014)
  a repository that tracked a link `local only` (to `~/.ssh`, say) read as tracking nothing
  there, the copy's `settle` recorded the folder, and each run's Local only files were copied
  back where the link pointed; an agent's `git add -f` of `local only/notes.txt` reached the
  remote.
  `PrTaskExecutorDeps.localOnlyFor(task)` names the project's folder (in its copy, runtime.md);
  `execute` wraps the inner run (`withLocalOnly`): a copy an earlier run left is copied back
  first, then `copyLocalOnlyIn` (the project's folder itself refused with `path_not_allowed`
  before any marker when it is not a folder of its own: `plainFolder`, `lstat` sees no link or
  junction and its real path is its parent's real path with its own name, so a link that answers
  to `Local only` on a disk that folds capitals is refused, while a folder above it may be a link,
  as macOS' /var is; regular files only, a link or a junction skipped with a log
  line, a path resolving outside the folder refused; the marker `.git/forerunner-local-only.json`
  written before, `copying` then `in`, with each file's hash), the run, and `copyLocalOnlyBack`
  in a `finally`: only files the run changed or added are written back (through a temporary file
  and a rename), a file the run deleted stays, nothing is written through a link in the
  person's folder, nor into a project's folder that is no longer a folder of its own
  (`plainFolder` again: a refresh of the copy during the run can put a link in its place, and
  `safeTarget` checks only the folders below it; nothing is copied back then, with a warning,
  U-113, review of 8d3b8014), and a file the person changed since the copy in keeps their version while the
  agent's is kept beside it (`besideName`: "notes (from Write the page).txt"); the worktree's
  copy and the marker are removed. `keptBesideSentence` is put first in the task's result
  summary (never the PR body or the commit). The marker is in the task folder's `.git`, which a
  run's command can write in the process stand-in or with host commands, and could in the
  container before U-114 (ADR 0126 items 3 and 4), so `copyLocalOnlyBack(worktree,
  expectedSource)` takes the project's own folder as `localOnlyFor` finds it now and copies back
  only when the marker's `source` resolves to it: a marker naming another folder (outside, or a
  path through a link), or a project with no Local only folder now, gets nothing written
  anywhere, the copy and the marker removed, and `refused` set to `localOnlyRefusedSentence`
  ("Local only was not copied back after this run: Forerunner's note in the task's git folder
  names another folder than this project's Local only, so nothing was written outside the task's
  folder and the run's changes to Local only files were not kept."), which goes into the task's
  result where `keptBesideSentence` would (`withLocalOnly` looks the folder up before its first
  copy back). Before, the copy back went into whatever folder the marker named. The marker is
  read only through a `.git` that is a folder of its own (`gitDirOf` uses `lstat`), and written
  through a temporary file made new (`wx`, a name a run left there removed first), so a link at
  `.git` or beside the marker gets nothing written where it points. `recoverLocalOnly()` (async;
  compose awaits it at the start) and the next run recover a copy a crash left by the same rules
  (`recoverLocalOnlyCopies(root, expectedFor)`: the expected folder is the one of the task whose
  folder it is, by the store; a refused copy is removed with a warning in the log only, since no
  task result is being written then). A copy whose task is no longer in the store (the person
  deleted the task) has no expected folder, so it is refused the same way: a deleted task's
  Local only changes that a crash left in its folder are lost, where before U-114 they were
  copied back into the folder the note named. The
  worktree excludes both folders (only the try's when the repository tracks a folder named Local
  only), `inWorkspace` excludes the try's, the executor's GitOps sets `neverPush`, and the
  changed files leave them out. A task branch whose HEAD tracks anything under `Local only/` (the
  repository started tracking such a folder before the copy's next refresh said so) gets no copy
  in, with a log line: the copy in would have replaced the repository's files and the pull
  request deleted them (review of merged-copy). `besideName` and `yoursName` count up until a
  name is free (no clock). The repository taking the folder over (review of merged-copy, bench
  W8; runtime.md `switchCopy`): `keepLocalOnlyFromCheckout(git, dir, ref)` renames, before a
  checkout of `ref`, each file or folder of the person's under `Local only/` that a file `ref`
  tracks would replace (the file at the path, a file where a folder goes, a folder where a file
  goes; a path HEAD tracks is the repository's and left to git; links moved as links; a path
  platform's `treePathUnder` refuses skipped: a ".", ".." or empty name, found with the CI fix
  on 4775831f, ".git", and on Windows a name with a backslash or a ":" (review of c0f4b8ab:
  GitHub takes `Local only/..\..\notes.txt`, and Windows reads the backslashes as folder breaks,
  so the walk renamed the file beside the copy, or with more `..\` any folder on the drive such
  as Documents, before Git for Windows refused the checkout; every route to the walk, the docs
  checkout and the take-over rebuild included, met it, only `backToBase` checks the names
  first). Git refuses each such path in a checkout, so nothing of the person's is in its way;
  each name walked and each new name is checked again with `treePathUnder` right before the
  `lstat` and the rename) to
  `yoursName` ("notes (yours).txt", "data (yours)"), returning `KeptYours[]`; `dropKeptSame`
  drops a kept file the checked-out one matches byte for byte, and never compares or removes a
  pair whose path `treePathUnder` refuses; `localOnlyTakenLine(kept)` is the
  Files tab's sentence. `GitOps.createBranch(name, from, { keepIgnored })` adds
  `--no-overwrite-ignore`, so an ignored file still in the way stops the checkout instead of
  being replaced (git's default replaces it without a word). Tests: `test/pr-executor.test.ts`
  "Local only" (read and written in the run, copied back, never pushed or in the PR or the
  changed files; the person's change kept with the agent's beside it and the sentence; an agent's
  own commit refused at the push; a link out of the folder, a junction on Windows, never
  followed; a run killed after the copy in recovered; a task branch that tracks a folder named
  Local only gets none and its PR keeps the repository's; and, red at 8d3b8014, a task branch
  that tracks `local only` gets none, an agent's commit of `local only/notes.txt` refused at the
  push, a project's folder that is a link, or becomes one during the run, has nothing copied in
  or back through it) and `test/git.test.ts` "a push never
  carries Local only", "a checkout never replaces the person's ignored file", "a tree whose
  Local only holds a '..' folder moves no file outside the copy" (a raw tree served by the
  remote; nothing beside the copy moves, and git refuses the checkout), "a tree whose Local only
  holds a name with backslashes moves nothing outside the copy" (red only on Windows; Windows'
  rules are walked on every computer in `packages/platform/test/tree-paths.test.ts`) and
  "dropKeptSame never compares or removes a pair whose path leads out of the copy".
- `MemoryGitHost` (`memory.ts`) is an in-memory implementation of the contract for unit tests
  of callers. It reads owner and repository names whatever their case, as GitHub does (kept
  under the lower-cased `owner/name`, answered with the name as made; `listRepos` by owner the
  same way; d1109-onerepo-join, C2-left-12).
- d1109-onerepo-join (C2-left-10): `GitHubHost` cuts every REST and GraphQL request at
  `requestTimeoutMs` (default `GITHUB_REQUEST_TIMEOUT_MS`, 30 s, `AbortSignal.timeout`); a
  request GitHub never answers throws `provider_error` 'GitHub API at <origin> did not answer in
  time' (retryable). Before, a GitHub that accepted the connection and never answered held
  `POST /projects` (the docs scaffold awaited it) for ever.
- Project operations on the same contract (`ensureProject`, `ensureFields`, `listProjectItems`,
  `findItem`, `upsertItem`, `setItemFields`, `archiveItem`) back the one-way task mirror below.
  `GitHubHost` serves them over the GraphQL endpoint (`github-graphql.ts` holds the documents;
  Projects V2 has no REST API); `MemoryGitHost` keeps them in maps and records every call in
  `projectCalls` so tests can count outward actions.

## GitHub Projects mirror (`src/githost/projects-mirror.ts`)

### Purpose

Spec, build order phase 2: "One-way mirror of tasks to GitHub Projects"; "Source of truth
rules": tasks live in the shared state service, GitHub is a mirror so the work is visible there.
`ProjectsMirror.sync(projectId)` reads the tasks of one Forerunner project from the store and
makes a GitHub Projects V2 board show them: one draft-issue item per task with title, status,
specialist and links to the PR and the review; done and cancelled tasks (and
deleted ones) are archived. Nothing flows the other way: the host's state only decides whether
an item already exists, the store decides what it says. Edits made on GitHub survive only until
the task next changes (or `full: true` re-asserts the whole board); they never reach the store.

### Operations

| Step | Host call | When |
| --- | --- | --- |
| Board | `ensureProject(owner, title)` | once; the id is stored in `settings.github_mirror.project_id` |
| Fields | `ensureFields(projectId, MIRROR_FIELDS)` | once per process per board, and again when `MIRROR_FIELDS_VERSION` moved |
| Item | `upsertItem(projectId, taskToItem(task, ledger, review))` | every task whose `version` differs from the cursor |
| Archive | `archiveItem(projectId, itemId)` | after the upsert of a done or cancelled task; for a task id in the persisted cursor whose row no longer exists (`findItem` first), on incremental and `full` runs alike |

`upsertItem` is idempotent by the `forerunner_task_id` text field: the GitHub adapter lists
the board once per process (100 items per page) and keeps an index task id -> item; a new item
is `addProjectV2DraftIssue` + one `MirrorSetFields` mutation that writes every field with
aliases (one request per item, not one per field); an existing item gets
`updateProjectV2DraftIssue` only when title or body changed, a field mutation only for values
that differ, and `unarchiveProjectV2Item` when it was archived. Items a human added (issues,
pull requests) carry no task id and are never written to.

Order of a run: settings check -> host -> board -> fields -> read tasks -> diff against the
cursor -> batches of `batchSize` (default 25) upserts, cursor saved after each batch ->
archive deleted -> save cursor and `last_sync_at` -> event -> result. The mirror runs on a
session of its own (trigger `manual` or `schedule`, agent = `opts.agentId` or the first active
principal) so the run event has a home; pass `sessionId` to write into a running session instead.
That row is created with its plan (`[{ kind: "mirror", project_id }]`), so it names its reason,
`GitHub projects mirror run (<trigger>)`, and the agent as author, as the store's B.5 insert
guard requires (data-model.md, Invariants).
A run that can get no session (no `sessionId`, no `agentId`, no active principal agent) is not
silent: the same counts go to the audit log as one `github.projects.sync` row
(`MIRROR_AUDIT_TOOL`, `runSummary` builds the line the session summary also uses) and the
result carries `sessionId: null, eventId: null`.

Enforcement in code, not prompts: `sync` throws `tool_not_allowed` unless
`project.settings.github_mirror.enabled === true` (the human's opt-in, set by `fr mirror enable`
or the UI); with a `MirrorHumanPort` wired, creating a board is asked once
(`approval_required` on a denial; `approved: true` is remembered). The port answers `approve`,
`deny` (the person's no) or `unanswered` (the wait timed out, the request was withdrawn or
expired). A no is kept (U-031): `sync` writes `settings.github_mirror.enabled = false` (the
owner, title and secret reference kept), the same setting `fr mirror disable` and the project
settings panel write, calls `deps.onDisabled(projectId)` (the daemon drops the project's
15-minute schedule) and throws `approval_required` with `details.mirrorDisabled: true` and a
message that says how to turn it on again; turning it on again asks again, since `approved`
was never set. Before, a no saved nothing and every scheduled run filed the same card again.
An `unanswered` question switches nothing off: the next run asks again
(`projects-mirror.test.ts`: the no through the production port and two more scheduled runs,
one card in all; the re-enable; the unanswered case). Unknown fields or options are
refused by the host before any request (`validation`). Every outward action appends an audit
row (`github.projects.ensure_project`, `ensure_fields`, `upsert_item`, `archive_item`; a denied
creation is logged with `allowed: false`).

Rate limits: the GitHub adapter waits for `Retry-After` (secondary limits, 403/429), for
`X-RateLimit-Reset` when `X-RateLimit-Remaining` is 0, and for `RATE_LIMITED` errors inside a
200 body, on the injected Clock, bounded by `maxRateLimitWaitSec` (default 120 s); past that it
throws a retryable `provider_rate_limit`. The mirror catches that, stops the run, keeps the
cursor of the finished batches, records `stopped: { reason: "rate_limit", retryAfterMs }` in the
result and the event, and the next run continues where it stopped without creating twins.

### Field mapping (`taskToItem`)

| Board field | Type | Value |
| --- | --- | --- |
| title | draft issue | `task.title` |
| body | draft issue | outcome, acceptance criteria, status, specialist, risk tier, milestone, PR and review links, and the sentence that edits here are not synced back; cut at `MIRROR_BODY_MAX_CHARS` (60 000, under GitHub's 65 536 cap) with `MIRROR_BODY_TRUNCATED_MARKER` at the end (`capBody`) |
| `Status` | single-select (GitHub's built-in field, options added) | `MIRROR_STATUS_LABELS[task.status]`: Draft, Ready, Claimed, In Progress, In Review, Needs Human, Done, Failed, Cancelled (title case so GitHub's own "In Progress" and "Done" options are reused) |
| `specialist` | text | `task.specialist`, cleared when null |
| `forerunner_task_id` | text | `task.id`; the idempotency key, written once on creation |
| `pr` | text | `task.pr_url` |
| `review` | text | `<verdict> <grade>/100 <link>` of the latest review (`deps.reviewLink`, default `forerunner://reviews/<id>`) |
| `milestone` | text | name of the task's milestone (`store.milestone`, loaded once per run), cleared when the task has none (added in field set version 2) |

Archived: `task.status` in `CLOSED_TASK_STATUSES` (`done`, `cancelled`) or the task row is gone.
Milestones are mirrored as a field on each task, not as items of their own: a board groups by
`milestone` the way it groups by `Status`.

### Cursor and settings

`project.settings.github_mirror` (type `MirrorSettings`, read by `mirrorSettingsOf`):
`enabled` (the only switch), `owner` (default: owner of the first repo locator,
`ownerFromLocator`, which reads it with the runtime's `repositoryOfLink`: a folder linked on this
computer, in any system's form, `file:///...` included, has no owner, so the mirror is
refused with a validation error instead of making a board for an owner read off the path, U-115),
`title` (default: project name), `secret_ref` (default
`secret:github_token`), `project_id` / `project_url` / `project_number` once the board exists,
`approved`, `fields_version`, `cursor` (task id -> task `version` last mirrored) and
`last_sync_at`. The cursor is exact (a per-row version, not a timestamp), so clock skew between
two installs writing the same Postgres cannot hide a change, and a run after no changes makes
zero host calls. Settings are written with optimistic concurrency and retried on
`version_conflict`; the cursor is persisted after every batch, so a crash mid-run redoes at most
one batch (upserts are idempotent anyway). The cursor follows the task row only: a change that
lives elsewhere (a milestone renamed, a new ledger entry, a new review) reaches the board when
the task next changes or on `fr mirror sync --full`. `fields_version` records which field set
(`MIRROR_FIELDS_VERSION`) a board was last ensured with; a board set up by an older build gets
the new fields on its next run.

A `full` run resets only the working cursor (so every present task is re-asserted); the ids of
tasks deleted since the last run are always computed from the cursor as persisted, and they
stay in the working cursor until their items are archived. A full run therefore archives a
task deleted since the previous incremental run instead of forgetting it, and a full run that
stops early (rate limit, crash) still hands the deleted ids to the next run.

Rate-limit arithmetic (`retryAfterMs`, or `resetAt` minus now) runs on the injected `Clock`,
never on the wall clock, so the stop reason in the event is right under a simulated clock too.

### Scopes

The token comes from the vault by reference (`githubHostForSecretRef`: the value goes into the
bearer header only; `resolveSecretRefs` audits the name, never the value). It needs, for a
fine-grained PAT, "Projects: Read and write" on the user or organisation that holds the board
(plus repository "Metadata: Read"); for a classic PAT, the `project` scope (`read:project` is
not enough). A GitHub App installation needs the organisation permission "Projects: write".
Insufficient scopes surface as `tool_not_allowed` (`INSUFFICIENT_SCOPES` / `FORBIDDEN`).

### Wiring

- Scheduler: `scheduleMirror(scheduler, { projectId, everyMinutes })` registers an `every`
  schedule under the pseudo agent `mirror:<projectId>` (one run at a time per project, quiet
  hours respected). The orchestrator wraps its session starter:
  `start: mirrorStartHandler(mirror, startSession)`; mirror requests run `sync`, everything else
  goes on to `startSession`. A manual `scheduler.request({ agentId: mirrorAgentId(id), projectId: id, trigger: "manual" })` runs it now.
- CLI: `registerMirrorCli(program, { open })` adds `fr mirror sync --project <name-or-id> [--all] [--full]`,
  `fr mirror enable --project ... [--owner] [--title] [--secret]` and `fr mirror disable`.
  `program` is typed structurally (`MirrorCliCommand`) so this package does not depend on
  commander; a commander `Command` satisfies it.
- Human port: `MirrorHumanPort { ask(request) }`; `HumanRequestMirrorPort` files a non-blocking
  `approval` human request with the two options and polls the store on the Clock until it is
  answered (timeout withdraws it and counts as deny).

### How to change it

- New field: add it to `MIRROR_FIELDS`, fill it in `taskToItem`, bump `MIRROR_FIELDS_VERSION`
  so existing boards get it on their next run, extend both hosts' tests.
- New status: `TASK_STATUSES` drives the Status options; add its label to
  `MIRROR_STATUS_LABELS` (the type forces it).
- Another git host: implement the project operations in its adapter; the mirror only uses the
  contract. The fake git host in `testenv` speaks classic REST projects only (retired by GitHub),
  so adapter tests use `test/helpers/fake-projects-graphql.ts`, a node:http GraphQL stand-in
  that records every request body.
- Never add a read-back: anything that copies board state into the store breaks the
  one-way test and the "Source of truth rules".

### Decisions (recorded here; no ADR number was reserved for this module)

- Projects V2 over GraphQL, not classic projects: classic projects were retired in 2024 and
  the only supported API is GraphQL. The fake git host's classic routes are therefore not used.
- Draft issues, not repository issues, as items: a draft issue belongs to the board and needs
  no repository permission; the one-way rule is easier to keep (no issue webhooks, no
  comments to reconcile). Linking real issues can come later as an opt-in.
- Cursor as a per-task version map in project settings rather than an `updated_at`
  watermark: exact under clock skew and concurrent writers; the cost is one small JSON entry per
  task.
- The spec's "edits there sync back only for status and comments" is deferred: phase 2 asks
  for the one-way mirror; a sync-back would be a separate, explicitly approved capability with
  its own tests. Until then the board is informational.

### Tests

`packages/capabilities/test/github-projects.test.ts` (adapter over the GraphQL stand-in:
endpoint derivation, ensureProject lookup-then-create and bearer header, ensureFields creating
fields and extending Status options with colours, idempotent upsert with batched aliased field
writes and a fresh-process lookup, archive/unarchive and item paging, Retry-After and
RATE_LIMITED waits on `SimulatedClock` with the give-up bound, error code mapping and
unknown-field refusal, `buildSetFieldsMutation`, memory host parity) and
`packages/capabilities/test/projects-mirror.test.ts` (first run creates board, fields, items with
status, specialist, PR and review, plus event and audit rows; cursor skips unchanged
tasks and re-mirrors only changes; archive on done, cancelled and deleted, unarchive on reopen;
one-way guarantee with a tampered board and a `full` re-assert; rate-limit stop with
per-batch cursor and continuation without twins; not-enabled refusal and owner derivation;
approval port deny/approve asked once; `HumanRequestMirrorPort` answer and timeout; scheduler
hook; CLI registration and commands; host from a vault reference; `taskToItem` for every
status; body cap with the cut marker; milestone name on the item, a milestone rename reaching
the board only through a task change or a full run, and a board with an older `fields_version`
getting its fields ensured again once; `resetAt` retry delay computed on the simulated clock;
a full run archiving a task deleted since the last run and dropping its id from the cursor; a
full run stopped by a rate limit keeping the deleted ids until the next run archives them; a
run without a principal agent writing its counts to the audit log instead of an event;
end-to-end run over GraphQL). Run: `pnpm vitest run --project unit packages/capabilities/test/github-projects.test.ts packages/capabilities/test/projects-mirror.test.ts`
(28 tests).

### Known issues

- The GitHub adapter's item index is per process; two processes mirroring the same board at
  the same time could each create an item for a task created between their listings. Run the
  mirror from one place (the scheduler) per project.
- A milestone rename, a new ledger entry or a new review does not bump the task's version, so
  the cursor hides it until the task changes or a `--full` run; the board is informational, so
  this is accepted rather than widening the cursor to those rows.
- Milestones are a text field, not a single-select: option ids would have to be kept in sync
  with milestone rows (creates, renames, deletes); a text field needs no reconciliation.
- The fake git host in `testenv` speaks classic (REST) projects only; the GraphQL stand-in
  lives in this package's test helpers and is not shared with other packages.
- A done or cancelled task that changes version while its item is already archived costs two
  extra mutations (`upsertItem` unarchives, `mirrorTask` re-archives). Kept on purpose: an
  archived item is read-only on GitHub until it is restored, and the API does not document
  field writes on one, so the unarchive is what lets the update land; two cheap mutations are
  preferred to an undocumented edge of the API.
- The "Decisions" subsection above belongs in `docs/decisions/` as an ADR; no number was
  reserved for this module yet, so it stays here until the orchestrator lifts it.

### Requirements

No row in `docs/requirements.md` names the mirror (it sits under "Source of truth rules" in
the Architecture section, outside the A-V scheme). It contributes to: B.1 (milestones and
tasks of a project, shown on the board), B.3 (every workflow status and side exit has exactly
one board option), B.7 (task log with cost, verdict and links to PR and review, reproduced on
the board), S.1 (enabled flag, approval and field checks enforced in code), S.4 (token by
reference, value only in the header), S.5 (scopes documented and insufficient scopes
surfaced), S.6 (creating the board can be routed through a human), S.9 (audit row per outward
action), U.9 (run event with counts on a session).

## Web research (`src/web/`, ADR 0107)

The researcher's and the science-evaluator's page reader on both credentials (the owner's
decisions of 2026-11-01 and 2026-11-02, 'sites'): `webFetchTool(opts)` is the `web_fetch` tool the
runtime maps `cc:WebFetch` to on the loop driver and, through the Agent SDK's tool server, on a
subscription (`packages/runtime/src/registry/tools.ts`, `WEB_FETCH_TOOL`; the name is spelled out
here because the runtime imports this package). The composition root registers it as a built-in
unless `FORERUNNER_WEB_FETCH=off`.

- **Rules (`policy.ts`, `WebReadPolicy`, ADR 0107 'sites' amendment).** `checkUrl`:
  `http:`/`https:` only, at most `WEB_MAX_URL_CHARS` (2,000), no user name or password; a name
  without a dot or a local name (`localhost`, `*.local`, `*.internal`, `*.lan`, `*.home.arpa`,
  ... `isLocalName`) refused whatever any list says; then the project's rule
  (`WebReadRules {mode, only, never}`): a host covered by a never entry refused, and in `only`
  mode a host no only entry covers refused, each refusal naming the list; `only` with nothing on
  its list stays `only` and reads no website (R-failopen), never any public one, and says so
  plainly: "example.org was not read: this project's \"only these websites\" list is empty" (W15-78;
  before: "... is not on ... list, which names no website"; test `test/w15-words.test.ts`). `siteCovers` is the
  reader's own matcher: an entry covers the site and its subdomains, case, `*.`, a leading `www.`
  and a trailing dot normalised (`hostOfUrl` strips one trailing dot too, C-70); the capability
  token's `domainCovered` is not used here and is unchanged. `addressAllowed`: only a public
  address (`isPublicAddress`: a `net.BlockList` of this computer, private, shared, link-local,
  CGNAT, multicast, documentation, benchmarking and reserved ranges, IPv4 and IPv6; IPv4 inside
  IPv6, NAT64 and 6to4 `2002::/16` judged as the IPv4 address they carry). No list opens a
  private address any more. The rule comes per call from `opts.rules(ctx)` (the daemon passes
  `webAccessOf(project.settings)`, `packages/runtime/src/wiring/web-access.ts`).
- **The loopback seam.** `opts.loopback` (policy option `loopback`) lets the reader reach this
  computer's loopback (127.0.0.0/8, `::1`, the name `localhost`), never the local network. Only
  the composition of the scripted development modes (`fr daemon --provider bench` and
  `bench-api`) and tests set it; no list, setting or environment variable does.
- **A proxy.** The reader connects directly. With `HTTPS_PROXY`/`HTTP_PROXY`/`ALL_PROXY` set
  (`proxySetIn(opts.env ?? process.env)`), a connection that never reached the site (not found,
  refused, reset, unreachable, timed out) adds `PROXY_SENTENCE` to its words, as a condition ("If
  this computer reaches the internet only through its proxy, …", P7-27: a mistyped host fails
  too, so the proxy is not said to be the cause).
- **The read (`fetch.ts`, `readWebPage`).** A GET over `node:http(s)` with `agent: false` and a
  `lookup` that resolves every address of the host (`opts.resolve`, default `dns.lookup` with
  `all: true`) and refuses the connection when one is not allowed, so the check is on the
  addresses the socket uses (an IP literal is checked before, as net resolves nothing for it).
  No cookie, no authorisation, the AI-agent user agent. Redirects followed here, each hop
  through `checkUrl` and the lookup, at most `WEB_MAX_REDIRECTS` (5). The body (gzip, deflate,
  br decompressed) up to `maxBytes` (2 MiB) within `timeoutMs` (30 s) and the run's signal;
  charset from the header. HTML through the browser's `extractFromHtml`/`renderExtract` (40
  links at most); text, JSON, XML, CSV, YAML, markdown as they are; other types `not_supported`.
  A long page is read in parts (F8): the text from `offset` (default 0, characters of the
  page's text: an HTML page's visible text, a text page's body), at most `maxChars` of it
  (`DEFAULT_WEB_MAX_CHARS` 12,000, about 3,000 tokens; the model may ask 500 to `WEB_MAX_CHARS`
  15,000, and a larger `maxChars` is refused by the schema; the description names `offset`, not
  `maxChars`). A part after the first leaves out the headings, links and forms the first part
  listed. An HTML part whose title, headings, links or hidden passages would push the answer
  past 15,000 characters is shortened. So one result, with its header, its note and the
  runtime's data envelope, stays within 4,000 tokens, what the loop's compressor let one tool
  result reach before F8 (ADR 0003, amendment 2026-12-13): every part arrives whole and one read
  costs no more than it could before. F8's review: the first version allowed 50,000 characters,
  about 12,500 tokens a call, sent again on every later call of the run.
- **Errors in words.** A refusal by the rules is `domain_not_allowed` "Refused: <why>." and
  an audit row (`allowed: false`, `deniedReason`); an error status, a non-text page, too many
  redirects, a host not found, a timeout are `unavailable` / `not_supported` with one
  sentence. The loop driver returns the message to the model as `ERROR: ...`.
- **The result.** `renderWebPage`: the final address, status and title, "redirected from" when
  it applies, the read time ("read 2026-11-09 04:24 UTC", `readAtWords`, W15-31: a brief that
  asks for access dates is answered from the page), the cut note on its own line, then the text;
  `untrusted: { source: "web_page", origin }`; `artifacts` with `readAt` (ISO), the address,
  final address, status, title, type, characters, `truncated`, `offset`, `totalChars`
  (the executor's source log reads them, `runtime.md` "Web research").
- **The cut note (`cutNote`, F8).** Where the part starts and ends, the length of the page's
  text, and the offset that reads on: "[Cut at 12,000 of 372,000 characters: read on with
  offset 12000.]", "[Characters 12,000 to 24,000 of 372,000: read on with offset 24000.]",
  "[Characters 360,000 to 372,000 of 372,000: the end of the page.]", "[Offset 400000 is past
  the end of the page: it has 372,000 characters.]". Over the byte limit it says so and gives
  no length it does not know: "[Cut at 1,000 characters: the page is larger than the 1 KiB this
  reader takes, so the rest cannot be read.]". No note for a whole page. Before F8 it said
  "only the first 2048 KiB or the requested characters were read" whichever had cut the page,
  and nothing could read past the cut. The loop's compressor keeps its default profile for
  `web_fetch`; a part is under its 4,000-token cap, so its truncation does not cut it and no
  later cut contradicts the note (`runtime.md`, "Web research"). Tests:
  `test/web-fetch.test.ts` "F8: ...".

Not here: web search (Anthropic's server tool on an API key, Claude Code's WebSearch on a
subscription: `runtime.md` "Web research"), reading through a proxy (only the sentence above),
the Windows system proxy setting, robots.txt, PDF text.

## How it works

## How to change it

## Tests

`web-fetch.test.ts` runs `web_fetch` against a real HTTP server on the loopback: a page read
as text with its title and the hidden passage apart, text, JSON, gzip and Latin-1 pages, a
redirect on the same site, the byte and character cuts; this computer and the local network
refused before any request (each refusal an audit row), a name resolving to a private address
(also one of several), this computer and the local network refused whatever the lists say
(`localhost`, `127.0.0.1`, IPv4 inside IPv6 and 6to4 on an only list; a dotless name), the
loopback seam reading the loopback and nothing else, a never entry covering its subdomains with or
without a trailing dot, only mode reading its sites and subdomains and refusing another with the
rule named, the never list winning over the only list, every redirect hop checked, other schemes,
credentials and long addresses refused; error status, non-text page, redirect loop, unknown host
(with the proxy sentence when a proxy is set), timeout and the run's stop in words; the address
table with 6to4 and the loopback. Test host names resolve to the loopback through
`opts.resolve`, and `opts.isPublic` counts the loopback public only behind them.

`github.test.ts` reads commit statuses from the combined-status endpoint, sends the merge's
`sha` pin to the stub and has `MemoryGitHost` refuse a merge
pinned to a head the PR no longer has; `merge-commits.test.ts` (the fake git host) merges with a
merge commit by default (two parents, `mergeCommitSha`), reads `allow_merge_commit` and is
refused where it is off, has a pull request whose commits reached main inside another marked
merged, reads a ruleset's and classic protection's rules (an admin's merge goes around classic
protection on the host, which is why the merge step reads them first; a collaborator who cannot
read the protection is not `unreadable`), and has `holdsMergedWork` and `ownChangeId` on real
git (main merged in keeps the id, a commit on top changes it, a branch built on a dependency is
measured from the marker, also after main was merged in); `git.test.ts` has `isAncestor` false while the base has
moved and true after the rebase. The runtime's merge step on the fake git host is
`packages/runtime/test/loop-merge.test.ts`.

`git.test.ts` also runs `GitOps` against local bare repositories: the token reaching git
through `GIT_CONFIG_*` and never argv (a recording runner), a caller's own `GIT_CONFIG_*`
entries kept, the key scoped to `GitAuth.origin` (`http.<origin>/.extraheader`, normalised;
non-http origins refused), a killed command reported as `timeout` with the limit,
`remoteDefaultBranch()`, `remoteUrl()` and `localBranches(prefix)`, no force-push of the
default branch, redacted errors. The recording runner also pins the auth shape: a Basic
`x-access-token` header after an empty reset entry, no `bearer`, no raw token in argv or env,
`-c credential.helper=` before the subcommand with or without a token, and
`http.followRedirects=false` only on a command that carries the token with `noRedirects` (U-108).
On a real clone whose `.git` holds a `pre-commit`, `post-checkout`, `pre-push` and
`reference-transaction` hook, a `core.fsmonitor` script and `remote.origin.push
refs/heads/fr/notes:refs/heads/main` (what a run can write), a branch, commit and push run none
of them, the branch lands under its own name, main stays, and an unforced push of the declared
default branch is refused (U-108). Git LFS (U-108 round 2): with the person's git as
`git lfs install` leaves it and a local bare repository (git-lfs's standalone file transfer
stands in for GitHub's LFS server), a committed `.bin` file's content lands in `<bare>/lfs` with
the push; content missing, differing from its pointer or behind a link, and an `.lfsconfig`
naming another server, are refused with nothing pushed. `git-lfs-push.integration.test.ts` runs
the upload over HTTP against a stand-in GitHub (git's smart HTTP and an LFS batch API that
accept only our token, uploads sent to a separate storage server with its own grant) with each
of twelve hostile settings in the folder's config: the content arrives, the token reaches only
the push URL's host, no folder command runs (POSIX; it needs `git http-backend` and git-lfs).
Round 3: a `remote.origin.pushurl` with line breaks that name a transfer agent, and a
`url.<x>.pushInsteadOf` that makes one out of `remote.origin.url`, are refused with `push_url`:
nothing reaches a server, nothing runs, and `pushFailedWords` says why (`git.test.ts` does the
other control characters on a local remote). Round 4 (`git.test.ts`): a single `pushurl` with a
line break is refused on a push with no token and no LFS file, a second `pushurl` with a line
break after a good first one is refused with and without the token and neither remote gets the
branch, and `deleteRemoteBranch` refuses the same and the branch stays; a clone with the token
goes where the person's global `insteadOf` sends it (a local path) with neither the header nor
`GIT_ALLOW_PROTOCOL` on the clone. Round 5 (`git.test.ts`, every platform): the same with the
`insteadOf` in a file an `includeIf "hasconfig:remote.*.url:..."` or `includeIf "gitdir:..."`
pulls in (at 62024041: "transport 'file' not allowed"); a fetch and a push with the token carry
`GIT_ALLOW_PROTOCOL` and the empty `core.alternateRefsCommand`, a clone neither; a push URL that
a `pushInsteadOf` base makes with a tab inside or a carriage return at its end is refused with
`push_url` and nothing pushed (the carriage return reached git at 62024041; the tab case fails
without the check of `remote get-url --push --all`'s lines); a clone with the token still works
when the temporary folder cannot be written (Node's "ENOENT ... mkdtemp" at 62024041). The proxy
case's title in `git-lfs-push.integration.test.ts`
names its exception (git's own push of the branch goes through the proxy with the token,
`security.md` limit 2). `push-words.test.ts` checks the `upload` sentence names the token and
the LFS storage for git-lfs lines with an HTTP status, a sign-in, access or storage word, and
says "Press Try again; if it fails again, look at the repository on GitHub." for "EOF".
`pr-executor.test.ts` ("U-108 round 2: ...") runs
the whole pull request step, with and without git-lfs on this computer, and with a run that
plants that push URL (round 3). git-lfs gets the token from `lfsTokenEnv`, not `tokenScope()`: it
takes the values of the one most specific matching `extraheader` key, picks at random between
`http.<url>.extraheader` and `http.<url>/.extraheader`, and reads an empty value as no header,
so git's layout (an empty reset at the path next to ours) sent no token on about one upload in
three (git-lfs 3.4.1; 4 to 9 of the twelve cases per run). `git.test.ts` pins the layout (one key
at the LFS address); the integration file passed 40 runs in a row with it. Line endings
(R-copystuck): a clone and an `init` say `core.autocrlf=false` in their own config, the
person's git set up as Git for Windows' default (`core.autocrlf=true` in a `GIT_CONFIG_GLOBAL`
file, never a `-c`, which would beat the folder's config) puts a file back as committed and our
`status` reads it unchanged, and `pinLineEndings` writes a folder made before (no setting, or
`true`) once and leaves `.git/config` untouched when it already says so. `pr-executor.test.ts`
"in a project's folder, the person's own git with Git for Windows' default puts a file back as
ours reads it" does the same in a project's folder, one made before the fix included.

`git-auth.integration.test.ts` runs `GitOps` against a real `git http-backend` behind a small
Node server that, like GitHub's git endpoint, takes only Basic with the right token and answers
anything else with 401 "invalid credentials". The human's config is simulated through
`GIT_CONFIG_GLOBAL`: a credential helper that offers a stale password and logs every call, and
a stale global `http.extraheader`. Clone, branch, push and fetch succeed with the token both
unscoped and scoped to the origin, every request carries our credential and nothing else, and
the helper is never called; a wrong token fails with the token redacted, the helper still not
called (the old code asked it to `get` and then `erase`) and the stale credential never sent.
Round 3 of U-108 (POSIX): in a clone whose config the test writes as a run would, a promisor
remote with a missing object (its upload-pack over a local path, its ssh command, an ext::
command the folder allows, a git:// remote's `core.gitProxy`, a remote helper named by a path)
on a push, and `core.alternateRefsCommand` with an alternates file on a fetch, never run with
the token; before the fix each ran with the token's header in its environment. Without
`GIT_ALLOW_PROTOCOL` the five promisor cases fail, without the empty `core.alternateRefsCommand`
the last; the alternates case also checks that the fetch itself succeeds (`origin/main` at the
seed). Round 4 (POSIX): with the person's global `insteadOf` sending the stand-in's repository
URL to ssh (a stand-in ssh command that logs what it gets and runs the upload-pack locally), a
clone with the token succeeds over ssh, the ssh command never sees the header and the server no
request; at 4bdda6f3 it failed with "transport 'ssh' not allowed". A repository at the daemon's
working folder with its own `insteadOf` for that URL does not change where the clone goes or
where its token is sent (with `ls-remote` run at the process's working folder it read that
repository and the clone failed). Round 5 (POSIX): the same ssh `insteadOf` in a file an
`includeIf "hasconfig:remote.*.url:..."` or `includeIf "gitdir:..."` pulls in: the clone with the
token and its later fetch go over the stand-in ssh and the server gets no request (at 62024041
"transport 'ssh' not allowed"); and a repository around the temporary folder, with its own
`insteadOf` for that URL, does not change where the token goes (the case fails only without both
`GIT_DIR` and `GIT_CEILING_DIRECTORIES` in `urlGitUses`; each alone keeps it out).

`pr-executor.test.ts` runs `PrTaskExecutor` against local bare repositories and
`MemoryGitHost`: the PR flow end to end, a push the host refuses (a pre-receive hook) failing
the task with `pushFailedWords` ('GitHub refused the push: "<the host's line>". Check the GitHub
token in Settings and <repo> on GitHub, then press Try again.', no branch named; the network and
other refusals have their own words; before, the reason was git's output), an empty repository getting its README commit on
`main` before the task's branch and PR (the branch holding only the task's change), a base
branch the remote lacks failing in words, an empty repository whose host refuses the first
commit (a pre-receive hook) failing with `firstPushFailedWords`' exact sentence and the inner
executor never run, a first commit refused for another reason naming the host's one line, a rebase conflict as a blocking human request with no
PR, and no changes as a failure. "a task that waits for unmerged work builds on it (C-49)": B
sees A's unmerged file, B's PR targets main and names A's PR, B's changed files and
`DEPS_BASE_REF` are its own; a chain C after B after A gets both, and a dependency merged on the
host meanwhile is no longer named; B's next attempt keeps its base (no new merge, its files its
own, the PR's comment names A's PR); two dependencies that conflict end `needs_human` with the
exact sentence and the inner executor never run; the PR body has no empty criteria heading and
no "Lesson:" line, and the commit message no markdown (L-19). The dependent branches against
the testenv fake GitHub (squash, rebase and close as GitHub makes them) are
`packages/runtime/test/dependent-branches.test.ts` (no replay after a squash, the merge commit
and marker of one dependency, a redo on a fresh branch, the PR words),
`dependent-branches-merge.test.ts`, `dependent-branches-merge-wave15.test.ts` and
`dependent-branches-merge-github.test.ts` (composed with the runner, the merge step and the
watcher; one file until 2026-12-15) and `dependent-branches-restart.test.ts`; `git.test.ts` has
`noFastForward` and
`rebaseOntoFrom`. What each of the conflict request's options does, answered
through the daemon's route with the strings the Inbox shows and followed by the task's next
run, is `packages/runtime/test/pr-answers.test.ts` (U-028). Like `git.test.ts` it spawns dozens of git processes, so both
suites carry a 120 s timeout rather than the unit default of 20 s: loaded Windows runners have
run them several times slower than usual.

## Known issues

- `GitOps` hands the token to git through `GIT_CONFIG_*`, which git older than 2.31 ignores
  (it then talks to the remote anonymously).
- The PR executor, the merge step and the docs writer construct `GitOps` without
  `GitAuth.origin`, so their header still applies to every http(s) remote the command
  reaches, as before; only the data module's import scopes it. Passing the repository's
  origin there too is a small follow-up.

### Changed files for peer awareness

After a successful rebase the PR executor records `git diff --name-only base...HEAD` as
`changedFiles` on the task result. The session runner appends a `task.files` event and stores
the list under `in_flight_files` in the session handoff, which is what peers use for overlap
detection (`runtime.md` § Peer awareness). The diff is informational: a failure to compute it
never fails the pull request.

## GitHubHost: a slow body is GitHub not answering in time (L4-github-120, run L4)

`send` puts the request under `AbortSignal.timeout(requestTimeoutMs)`, which also ends the body
reads. Every body is read through `json()`, which maps an abort to the same retryable
`provider_error` "GitHub API at <origin> did not answer in time" and a body cut short otherwise to
"unreachable", never with the token. `PrTaskExecutor.reachedBase(task, sha)` (read-only, under the
task folder's lock) tells whether a commit is on the default branch; `takeOut` with `through`
reverts only the task's own commits that another pull request's merge brought in (`throughPlan`).

A refusal the REST transport throws carries `details: { status, path }`. GitHub's secondary
rate limit (a 429, or a 403 with a `Retry-After` or GitHub's words for the limit: "secondary rate
limit", "abuse detection", "rate limit exceeded") is a rate limit, as the primary one is:
`provider_rate_limit`, retryable, with GitHub's own words in the message and `resetAt` (an ISO
time on the injected Clock) when GitHub sent a `Retry-After` in seconds. A `Retry-After` the host
may wait (`maxRateLimitWaitSec`, 120 s by default) is waited out and the request sent again, at
most twice, as the primary limit's reset is. Live-early's first fix kept the 403 as
`tool_not_allowed` with a `retryAt`, so every reader of that code told the person the token had
no access: the pull request list said "The saved GitHub token cannot read o/r" with Connect
GitHub, the status issue writer stopped as `no_permission`, and a role read failed closed as
"none" (the review of live-early, blocking finding 1). Now `issueRefusalOf` says `rate_limited`,
the status issue writer waits and tries again, the pull request list says "GitHub's limit on reads
is reached until <time>, so the pull requests are not listed." (`githubLimitWords`, the person's
zone; "for a few minutes" without a time) with no Connect GitHub, and the skills reader says
"GitHub's limit on reads is reached until <time>". A 403 without either ("Resource not accessible
by integration") stays `tool_not_allowed`. Cases: `github.test.ts` "a 403 for GitHub's secondary
rate limit is a rate limit ..." and "a short Retry-After on GitHub's secondary limit is waited out
once ..." (failed before the fix: `tool_not_allowed`), and `real-daemon-repository.test.ts`
"live-early, SK: GitHub's secondary rate limit on the pull request read ..." (the composed
daemon's own GitHub host, built from the saved token, through the UI client; failed before with
"The saved GitHub token cannot read alice/limits").

## l4-github-carried (run L4, 2026-11-24): branch segments and the merge that brought a change

- `branchSegment(text, fallback, max)` (`githost/pr-executor.ts`) is the one slug of a task's,
  intake's or scaffold's branch name: lower case, safe characters, dots as dashes, at most 40
  characters, no trailing dash (L4e-left-2: "Update yarn.lock" pushed a branch git refused).
- `Git.mergeThatBrought(sha, into)` returns the first-parent merge commit of `into` that brought
  `sha` in (two parents, `sha` not in the first, in the second), or null for a fast-forward or a
  squash. `takeOut` uses it when the record has no merge commit (a change merged through another
  pull request), and answers `no_merge_commit` when there is none (L4e-left-3).
- Tests: `test/pr-executor.test.ts` "l4-github-carried, run L4".

## w8-two-homes (wave 8, 2026-11-24): one in-memory GitHub, one view per account

- `MemoryGitHost.asLogin(login)` gives another GitHub account's view of the same host: one
  shared state (repositories, pull requests, issues, comments, ids, the `now` clock,
  `mergeableByDefault`, `merges`, `projectCalls`), with `whoAmI` and the author of every write
  (`authorLogin` on a pull request, `author` on a comment or review) the view's own. Two composed
  homes each get their own view, so a pull request Bob's Forerunner opens carries bob (W8-homes-2:
  `Object.create(host)` with `whoAmI` overridden wrote as alice). `openPullRequestAs` writes
  through that account's view.
- `writes` lists every write any view made, in order, as `{ login, op, repo, number?, detail? }`
  (`createRepo`, `putFile`, `createPullRequest`, `updatePullRequest`, `mergePullRequest`,
  `commentOnPullRequest`, `reviewPullRequest`, `createIssue`, `updateIssue`, `commentOnIssue`,
  the release and Projects writes); `writesBy(login)` reads one account's. The two-home harness
  (`apps/ui/test/two-installs.ts`) asserts with it that neither Forerunner wrote to the other's
  pull requests. Area ownership (wave 8): the per-login view is w8-two-homes'; the issue and
  comment methods are w8-issue-host's (which records its new writes the same way); the
  permissions per login are w8-shared-repo's.
- Tests: `test/githost-memory-views.test.ts` (describe "w8-two-homes, wave 8").

## w8-issue-host (wave 8, 2026-11-24): the status issue's host calls, ETag reads and write access

What it is for: the owner's status design of 2026-11-02 (D-W8-2, word for word: "GitHub issue
page only: one pinned issue per project ... each person/agent/install its own comment edited in
place ... untrusted text never instructions, author marked, no costs; stays in the app with one
sentence when issues are off / no permission / offline"). This section builds the host calls
only: nothing here writes an issue by itself (w8-status-write and w8-status-read are the
callers).

The port (`src/githost/types.ts`), on `GitHubHost`, `MemoryGitHost` and the stand-in GitHub:

- `getIssue(repo, number)`: node id (what a pin sends), state and `stateReason`, `locked`,
  `author` with `authorAssociation` and `authorType`, `createdAt`, `updatedAt`, `isPullRequest`
  (GitHub's issues endpoint answers a pull request's number too). Every `IssueInfo` carries
  these fields now (`createIssue`, `updateIssue`, `listIssues`).
- `listIssues(repo, { state, labels, creator, sort, direction })`: every page (one page of 100
  hid the 101st issue), pull requests left out; `sort` created (default, newest first), updated
  or comments.
- `listIssueComments(repo, number, { etag, since })` answers `{ notModified, etag, comments }`:
  each `IssueCommentInfo` has exactly GitHub's REST comment fields the board needs (`id`,
  `issueNumber`, `body`, `author`, `authorAssociation`, `authorType`, `createdAt`, `updatedAt`,
  `htmlUrl`). There is no editor: GitHub's REST comment does not say who edited it, and neither
  stand-in does; a writer finds a tampered comment by comparing the body with what it last sent.
  `newestCommentPerAuthor(comments)` gives each author's newest comment (amendment 3's activity
  rule) from that one paged read.
- `getIssueComment(repo, id)` (null when deleted), `updateIssueComment(repo, id, body)` (with the
  agent's mark, as every comment the port writes). No delete: Forerunner never deletes a comment.
  GitHub, and both stand-ins, let anyone with write access edit any comment; editing only its own
  is the caller's rule.
- `pinIssue(repo, number)` answers `pinned` (now or already), `limit` (three pinned; nothing is
  unpinned) or `forbidden` (a 401 or 403 on any of its reads or on the pin, the issue's own read
  included). GitHub pins only through GraphQL: the adapter reads `StatusPinnedIssues` first, then
  sends `StatusPinIssue` on the issue's node id (`src/githost/github-graphql.ts`), to
  `graphqlUrlFor(baseUrl)`. A pin refused as UNPROCESSABLE (the three pins taken meanwhile) reads
  the pins again: `limit` when three are pinned, `pinned` when this one is, else the refusal.
- `getRepoPermission(repo, login)` answers `admin`, `maintain`, `write`, `triage`, `read` or
  `none` from GitHub's collaborator permission read (`role_name`; a custom role by its base
  `permission`). It is the one source of write access (D-W8-37; `hasWriteAccess(role)`: write,
  maintain or admin). `authorAssociation` is only a first filter: MEMBER is any organisation
  member and COLLABORATOR includes the read role. A refused read (401, 403, 404: GitHub needs push
  access to read anyone's permission) is `none`, failing closed; GitHub not answering throws.
- `RepoInfo.hasIssues` (GitHub's `has_issues`).

ETag reads (the adapter): `getIssue`, `listIssues`, `listIssueComments`, `getIssueComment` and
`getRepoPermission` are conditional reads. The adapter keeps a copy of each answer per URL and
token (the token hashed into the key, so a replaced token never reads another's copy), offers its
ETag as `If-None-Match`, and answers GitHub's 304 from the copy (a 304 does not count against
GitHub's rate limit). The copy is in memory only (at most `ETAG_CACHE_MAX`, 500, least recently
used dropped first): nothing goes on disk, nothing to migrate, and a daemon start begins empty.
A list's ETag joins the ETags of the pages read; `notModified` is true when the caller's `etag`
equals it. GitHub's ETag covers a page's body only, so a full last page still answers 304 after an
item is added behind it, and its copy's `Link` names no next page (fixup-w8-issue-host). A full
page answered from the copy with no next page is never taken as the end: the adapter also reads
the page after it (`page` + 1, a conditional read of its own, free once it is a 304), which joins
the answer only when it holds items; under a cursor link (`after`, `before`), which has no page
number, it reads the full page again without `If-None-Match` and follows the fresh `Link`. So an
item added past a full last page, or taken away from the page after it, makes `notModified`
false. A next page on another origin is refused before the token goes there, as for every list.

Errors (W8-host-6), read with `issueRefusalOf(e)` for the one sentence a caller says:
`issues_off` (the new code `issues_disabled`: GitHub's 410 "Issues are disabled for this repo";
a deleted issue's 410 is `not_found`), `no_permission` (`tool_not_allowed`, a 403; or a
`not_found` the adapter marked `details.reason: "no_permission"`: a 404 on opening an issue in a
repository the token sees, found by one GET of the repository), `token_refused` (401),
`missing` (404), `rate_limited`, `unreachable` (no answer, or a 5xx after the retries). Every
refusal keeps `details.status`. The older codes are unchanged.

`MemoryGitHost`: the same calls. Roles decide once declared: `setOrg(org, { members,
basePermission })` and `setCollaboratorRole(repo, login, role)` (a repository with neither stays
open to every login, as its `permissions` say). `setIssuesEnabled`, `pinnedIssues`,
`removeIssueComment` (a comment deleted on GitHub's page) are test seams. Association is worked
out at each read (OWNER, MEMBER, COLLABORATOR, else NONE); a comment edit moves `updatedAt`; an
issue comment is stamped with `now` (a pull request comment keeps its fixed stamp); the ETag of a
comment list is a hash of the comments. `updateIssueComment` and `pinIssue` are recorded in
`writes` (the harness maps them to `comment.update` and `issue.pin`). The roles are the base
w8-shared-repo builds the per-login permissions on.

Security: comment and issue text comes back as data, with its author; no method parses or
follows it (the contract has a comment that gives orders, returned verbatim, and nothing moved).
GitHub is read and written with the configured host and token only. Nothing here writes to
GitHub by itself, so nothing here can carry money, ids or chat there.

Tests: `test/githost-issues.test.ts` (describe "w8-issue-host, wave 8: issue host contract
(http)" and "(memory)", the same cases on the stand-in over HTTP through `GitHubHost` and on
`MemoryGitHost`; "the adapter's errors, ETag cache and token"); the two-home case in
`apps/ui/test/two-installs.test.ts` ("w8-issue-host, wave 8: issue host"). What only real GitHub
shows (the pin's GraphQL answer, a fourth pin, the permission read's 404 for a read-only token,
a 304 on GitHub's own ETag) is in the area's live steps.

### Unfinished work and the guide line (w8-repo-guide, wave 8, ADR 0121)

`UNFINISHED_WORK_RULES` (`githost/pr-executor.ts`) is the one list of what an agent does when it
leaves work unfinished; the repository guide (`renderGuidePart`) and the work-in-progress commit
(`workInProgressMessage`, headings `WIP_STOPPED_HEADING` "Where I stopped:" and
`WIP_LEFT_HEADING` "Left to do:") read it (W8-guide-5). `guideChangeLine(changedFiles)` is the
sentence a task pull request's body and the critic's evidence carry when the task changed
AGENTS.md or CLAUDE.md: "This changes AGENTS.md, the guide other people's agents follow in this
repository: read it before merging." (W8-guide-6). Test: `pr-executor.test.ts` "W8-guide-6".

w8-status-write, wave 8 (W8-write-2; D-W8-13, owner question 7 of 2026-11-02): the GitHub
Projects mirror (`githost/projects-mirror.ts`) no longer creates or writes the `cost` field, and
an item's body no longer says "Cost": no money reaches GitHub. `TaskMirrorExtras` has no cost
any more and `itemFor` reads no ledger. A board an earlier version made keeps its old `cost`
field (and the values in it) until the person deletes the field on GitHub.

## Pull requests: the merge time (w8-github-feed, 2026-11-29)

`PullRequestInfo.mergedAt` is GitHub's `merged_at` (the REST adapter, the memory host at its merge and `openPullRequestAs`); later activity on a merged pull request never moves it. The status reader dates merged work by it.

## w8-shared-repo (wave 8, 2026-11-29): whoAmI's id, each login's permissions, access at the push

- `GitHost.whoAmI()` returns `WhoAmI` `{ login, id? }`: GitHub's numeric account id names the
  noreply address of every commit (D-W8-36). `MemoryGitHost` gives each login an id
  (`userIdOf`, 90001 first; `setUserId`), and a repository that follows roles answers `getRepo`
  with that login's own `permissions` (404 for a login with none), as GitHub does.
- `GitIdentity.ready()` (git.ts) runs before each command that writes a commit, so a name or
  email read from elsewhere is current when git reads it; it never throws.
- `PrTaskExecutorDeps.accessHold(task)`: before the clone, and when GitHub refuses the push
  (`pushFailure` kind `refused`), the sentence of what to ask for; the task then waits
  (`needs_human`) instead of failing (W8-repo-1).


## w8-feed-tail (2026-11-29): the pull request's author association and head repository; a refused push's kept work

- `PullRequestInfo.authorAssociation` and `headRepo` (`head.repo.full_name`, null for a fork that
  is gone) come through `toPr`, `MemoryGitHost` (`openForkPullRequest` seam) and the testenv
  stand-in. They are a first filter only for another Forerunner's pull request; write access is
  `getRepoPermission` (W8d-left-2).
- `PrTaskExecutor` (W8d-left-4): when GitHub refuses the push for the account's access after the
  model's work, the run's branch, commit, report and files are kept in the task folder's git
  directory (`PUSH_HELD_FILE`, and `RUN_UNPUSHED_REF` on the commit). The task's next run, once
  the access is back, pushes that branch and opens its pull request with no model call and no
  cost of its own (`pushHeldWork`); a branch that no longer holds the commit runs again. Both
  holds (the first refusal and a push refused again) return `workKept: true` (fixup-w8-feed-tail).

## Kept pushes and comment revisions (w8f-feed-nc, 2026-11-30)

- `pr-executor.ts` `pushHeldWork` (W8e-left-4): the finished work of a push GitHub refused for
  the account's access is brought up to date before it is pushed, the way the run's own push
  is (what it builds on rebuilt, the default branch merged in or rebased onto, a branch with no
  change of its own left closed), and pushed with the force the run's own push decided (kept as
  `force` in `forerunner-push-held.json`; a record without it forces for an open pull request).
  A conflict files the conflict card at no cost; a push that fails for another reason keeps the
  work for the next try. Nothing of it calls the model.
- `GitHost.listIssueCommentEdits(repo, id)` (optional, W8e-left-5): a comment's revisions with
  the times GitHub stamped them, oldest first (GitHubHost: the comment's node id, then GraphQL
  `StatusCommentEdits` over `userContentEdits`; MemoryGitHost keeps each revision in its world).

## Comment revisions in GitHub's order (fixup-w8f-feed-nc, 2026-11-30)

`GitHubHost.listIssueCommentEdits` reverses GitHub's newest-first `userContentEdits` before its
stable sort, so two revisions stamped in the same second stay oldest first (the status reader
walks back from the newest; githost-issues.test.ts, 'two edits GitHub stamped in the same second
keep their order', both stand-ins).

## When GitHub does not answer: the work goes on and is kept (w8g-github-work, 2026-12-01)

W8f-left-1 (rule (A)): `PrTaskExecutor` tells GitHub not answering apart from an answer that
refused (`githubDidNotAnswer`: `GitHubHost`'s errors now carry `details.reason`
`GITHUB_DID_NOT_ANSWER`; the same words from a client that does not mark them; git's network
failures of a clone, fetch or push, a GitHub 5xx included, never a 401, 403 or 404).

- The repository's address: `targetOf` remembers each project's clone URL, repository and
  default branch at each answer in `<worktrees>/forerunner-repositories.json`
  (`KNOWN_REPOSITORIES_FILE`, no token) and uses it when `repoFor` gets no answer, as long as
  the project still names that repository (`knownTarget` reads the link with the runtime's
  `repositoryOfLink`, as `repoFor` does, and compares owner and name without case; a folder names
  none, U-115). None known: the task waits (`githubWait`, no model
  call). `prepareReview` uses it too.
- Before the run: the start fetch failing goes on from the copy; a clone failing (or any no-answer
  before the paid run) waits. The open pull request unknown (`prUnknown`): the branch as the copy
  last saw it on GitHub stands in for it (a resume), the rename and fresh-branch reads wait, and
  `unmergedOrKnown` reads the dependencies from the copy.
- After the run: `pushAndOpen` holds everything from the fetch before the push to
  `openOrUpdatePr` (with `prUnknown`, the open pull request is read again first). A no-answer
  there keeps the paid work (`keepUntilGitHubAnswers`: the hold file with `waitsForGitHub`, the
  run's session and the force when known, and `RUN_UNPUSHED_REF`) and returns `in_review` with
  `prWaitsForGitHub`.
- `openWaitingPullRequest(ctx)`: reads the hold file first (no GitHub call when nothing is kept),
  then pushes it through `pushKept` (pushHeldWork's old body: brought up to date, the run's force,
  another task's pull request on the branch never used) with `conflictCard: false` (a base that
  moved and conflicts pushes the commit as the run left it; the merge step says the conflict) and
  opens or updates its pull request saying the session that did the work. GitHub still not
  answering: `waits`, the hold kept. GitHub's rate limit (at the open read before the push, or at
  the open itself; live-early fixup 3, W8j-stf-sourcewords): `waits` with `limit` (`githubLimitOf`
  of `@forerunner/runtime/github-limit-words`: when it lifts and whether it held a read or a
  change), logged at info, so the runner says it is GitHub's limit and never that GitHub did not
  answer. `ctx.heldBy` (live-early fixup 5, the flake of 2026-12-20): GitHub's limit that refused
  an earlier kept pull request of the same Start; a hold that keeps this task's work for GitHub
  (`keptForGitHub`: the hold file's `taskId` and `waitsForGitHub`, read with no git) answers
  `waits` with that limit, with no push and no GitHub call, so every kept pull request of the Start
  says the limit's one time (runtime.md); any other hold goes on as without it.
- `pushHeldWork`: a `waitsForGitHub` hold taken up by a run (a send-back, a Redo) becomes the
  run's work in progress (`wipRef`); an access hold's push while GitHub does not answer waits
  (`githubWait`), the hold kept. Its access branch is unchanged.

## A run a crash cut keeps its work (ADR 0131)

- `PullRequestExecutor` marks the task in its folder right before the paid part of a run
  (`markRunning`, `runningFromBaseRef(task)`) and takes the mark away when the run is over, however it
  ended. A mark that is still there at the next start is a run that a crash cut.
- `keepCutShortWork(task)` (called by the runtime's recovery) commits what changed as the task's work in
  progress (`WIP_SUBJECT`, "stopped when Forerunner closed"; `wipRef`, `wipFromBaseRef`) and answers the
  files; a folder project answers the files `settleFolder` found. `cleanAfterCutShortRun` calls it too,
  so a later run never cleans half-done work away. It leaves the folder alone when a push is held there
  (`readHeld`), when a git step was cut half way, or when another branch is checked out.
- Tests: `pr-executor.test.ts` ("diesIn"), `apps/ui/test/real-daemon-crash.test.ts` (both kinds of project).

## The pulls list is a conditional read (w8f-feed-tail, 2026-12-01)

- `GitHubHost.listPullRequests` reads its one page with the ETag (`conditionalGet`): a repeated read with nothing changed is GitHub's 304 (outside the rate limit), answered from the copy of the last list (W8e-left-58). Every caller gets it (the status reader, the 'On GitHub' feed, the executor's head lookups). The http stand-in answers every JSON GET with its ETag and a 304 already; the memory host has no ETag. Test: githost-issues.test.ts 'w8f-feed-tail, wave 8: the pulls list is a conditional read' (both stand-ins).
- `PullRequestInfo.headRepoId` and `baseRepoId` (GitHub's `head.repo.id`, `base.repo.id`; W8e-left-61, w8f-feed-tail): `GitHubHost` maps them, `MemoryGitHost` gives a pull request its repository's id and a fork's head an id of its own, and the http stand-in's fork JSON now carries an id of its own (before, the base's). Test: githost-issues.test.ts 'a pull request says the repository ids of its head and base' (both stand-ins).
- `IssueCommentInfo.nodeId` (GitHub's `node_id`; the memory host gives `IC_memory_<id>`) and `listIssueCommentEdits(repo, id, { nodeId })`: with the node id `GitHubHost` makes the one GraphQL query and no REST read of the comment first (W8f-left-22, w8f-feed-tail). The W8-host-1 contract case lists `nodeId` among the port's comment fields.

## A push never forces over a commit pushed to the task's branch meanwhile (w8h-github-work-rest, 2026-12-01)

W8g-ghw-push (never cut: writing to the person's own work on GitHub). `git.push`'s force is
`--force-with-lease` with no expected value, so it compares GitHub's branch with the
remote-tracking ref; every push path fetches first, which moves that ref to GitHub's head, so the
lease always agreed and a commit pushed to the task's branch while the work waited (or while the
run ran) was overwritten.

- `PrTaskExecutor.bringInPushedMeanwhile(git, branch, known)`: after the fetch, when GitHub's head
  of the branch is neither the head this computer knew (`known`) nor already in the checked-out
  branch, it is merged in ("Bring in <branch>"); the push that follows is then a fast-forward of
  what GitHub has, and a branch holding that merge is brought up to date by merging, never
  rebased (`holdsMergedWork`). The merge is aborted on a conflict and the conflicts reported.
- `PushHeld.hostSha` (appended): the branch's head on GitHub as this computer knew it when the
  work was kept: `executeIn` reads the remote-tracking ref before `pushAndOpen`'s fetch (the
  run's start fetch) and passes it to `keepUntilGitHubAnswers`; the access refusal's hold records
  the ref after its fetch. A record kept before it has no `hostSha` and is pushed as before.
- `pushKept` (the kept push of `pushHeldWork` and `openWaitingPullRequest`): brings in what was
  pushed meanwhile first. On a conflict, inside a run (`conflictCard`) the conflict card is filed
  ('What was pushed to the branch of "X" on GitHub conflicts with its work in about.md; ...'),
  its branch pushed only without force; for reviewed work whose pull request only waits for
  GitHub, the work goes on a branch of its own (`unusedBranch`, no force) with its own pull
  request, and the branch with the commit pushed meanwhile is left exactly as it was. Its
  conflict fallback ("as the run left it") is the kept work with what was brought in.
- The sibling in the run's own push (`pushAndOpen`): the same bring-in after its fetch, against
  the head read before it (a dropped branch is replaced, as before); a conflict files the same
  card with no force.
- `conflict()` takes `pushedMeanwhile` for that card's first sentence and first step ('The work is
  only on this computer, in <folder>: merge what was pushed to <branch> on GitHub into it there,
  resolving <files>, and commit'). w8h-words-redo (2026-12-02, W8h-ghw3-jargon): the steps are
  `conflictCardSteps` (exported, exact-text case in pr-executor.test.ts "w8h-words-redo, wave
  8"); neither form for work only on this computer names git's `origin/...` any more (before:
  "merge origin/<branch> into it", and the unpushed form's "rebase onto origin/<base>", now "bring
  in the latest <base> from GitHub there (rebase onto it or merge it)").

Tests: apps/ui/test/two-installs-feed-tail.test.ts "w8h-github-work-rest, wave 8: kept work is
pushed without overwriting a commit pushed to its branch meanwhile (W8g-ghw-push)": the commit
pushed after the work was kept survives under the kept rework on the same pull request; a
conflicting one is left exactly as it was and the rework opens a pull request of its own; and the
run's own push brings in a commit pushed during the run. All three failed on the base (the branch
held only Forerunner's commit).

`push(branch, { force: true, lease })` (F18, U-107 round 4): with `lease`, the commit the caller
last pushed there, the force is `--force-with-lease=<branch>:<lease>`, which git refuses when
GitHub's branch is anything else, whatever the fetch moved the remote-tracking ref to. The docs
pull request rebuilds pass the head Forerunner recorded (`summary_cache.docs_heads`); a force
without `lease` keeps the bare `--force-with-lease`. Test: `git.test.ts` "F18 round 4: a forced
push with a lease is refused when the branch moved past it, even after a fetch".

## A redo kept while GitHub was away opens on a fresh branch (w8h-github-work-rest, 2026-12-01)

W8g-ghw2-redo-branch (never cut until disproved: it was real). A Redo of a task whose pull request
was merged, run while GitHub did not answer, goes on from the task's old branch (`lastKnownPr`:
the merged pull request's), and its work is kept under that name. The run's own push gives a redo
after a merge a fresh name (`freshBranch`), but `pushKept` had no such rule: once GitHub answered,
the redo's pull request opened on the merged one's branch. `pushKept` now applies `freshBranch`
when no pull request is open on the kept branch: a merged or closed one there gives the work a
fresh name (`-r2`, ...), pushed without force, and the task names it. Test:
apps/ui/test/two-installs-feed-tail.test.ts "w8h-github-work-rest, wave 8: a redo kept while
GitHub was away opens its pull request on a fresh branch (W8g-ghw2-redo-branch)" (failed on the
base: the redo's pull request's head was the merged one's branch).

## The pull request listing's repository and rules reads are conditional (w8h-github-words, 2026-12-02)

W8g-feed2-reads: `GitHubHost.getRepo` and `getBranchRules`' reads of `rules/branches/<branch>` and
`branches/<branch>` go through `conditionalGet` (the token-keyed ETag copy, `If-None-Match`, a 304
answered from the copy; a 404 with `allow404` is still none). The Overview's pull request listing
(`daemon/pull-requests.ts` `rulesOf`) reads them at every listing, every minute while the Overview
is shown; before, each read was a full one counted against GitHub's rate limit. The merge step's
reads of the same are conditional too, and as fresh: a 304 means GitHub has nothing newer. The
classic protection read (admin only) stays a plain read. The feed's search for a status issue that
was never found already lists open issues with `pagedConditional` (a 304 per unchanged page), so
it was left as it is. Test: apps/ui/test/two-installs-feed-tail.test.ts "w8h-github-words, wave 8:
the pull request listing's repository and rules reads are conditional (W8g-feed2-reads)" (the http
stand-in: the second listing's three reads are 304s with If-None-Match).

## Whether a task still keeps work for its pull request (w8g-start-tail, 2026-12-02)

`PrTaskExecutor.keepsWorkFor(taskId)` answers whether the task's folder still holds the hold
file of work kept for a pull request (`PUSH_HELD_FILE`). It reads only the file system and
makes no git or GitHub call. The runtime calls it (`RuntimeApp.forgetGoneKeptWork`, runtime.md
W8g-sm2-holdgone) so that an accepted task whose kept work is gone stops promising a pull
request that `openWaitingPullRequest` can never open (it answers `none` there).

## Where a kept review's work is (w8g-start-tail, 2026-12-02)

`PrTaskExecutor.reviewWorktreeHere(task)` answers where the review-only pass would find the
task's kept work on this computer, or null. It reads `prepareReview`'s conditions only: for a
repository task, its worktree with its branch; for a local project, the project's folder with
`.git`. It does no checkout, no model call, no git or GitHub call and no write. Whether the
project is a repository's comes from the project's own record (`repos`, as `workspaceFor` reads
it): a project that names one is looked for in this computer's worktree of the task, on its
branch; one that names none in its folder. A project that names a local folder (or anything
`repoFor` would not resolve) has no worktree of the task here, so the answer is null, as
`prepareReview`'s would be. w8i-redo-minor-b (W8h-st2-reviewhere, 2026-12-03): before, a computer
that knew no address for the project read the repository from GitHub (`targetOf` through
`repoFor`, which also wrote the known-repositories file) at every start check and plan with a
review waiting, though this page said it made no GitHub call (fixup-w8g-start-tail had only put
the known address first). Test: pr-executor.test.ts "w8i-redo-minor-b, wave 8: reviewWorktreeHere
makes no GitHub read" (`repoFor` counted at zero, no known-repositories file written, on the
computer with the worktree, one without it, and a project without a repository). The runtime's
pricing uses it (runtime.md, W8h-od3-estimate) so a review kept on the person's other computer is
priced with the specialist's rerun.


## The work is kept ahead of its push (w8j-quit-wait, 2026-12-04)

W8i-ma-quitpush (never cut: money). Before, a run's paid work was kept on this computer only
when GitHub refused or did not answer its push. An end of the process during the push (the
desktop shell ends the daemon some seconds after Quit, a power cut, a crash) left nothing
kept: the next session reset the branch and ran the specialist again (paid twice). Now
`executeIn` keeps the work before it leaves for GitHub (`keepAhead`): the folder's hold file
with `waitsForGitHub` and `cutShort`, the branch's head, the force and GitHub's branch as known
(`hostSha`); and the run's result through the runner's `keepResult` (the Run row's
`reviewPending`, with `prWaitsForGitHub`). It is kept before the fetch ahead of the push, and
again right before `git push` with the head after the rebase.

The push's end settles it (`settleAhead`):
- Its pull request opened: the hold goes, and the kept result is written again with the pull
  request. A stop that comes before the runner's own keep still finds it.
- The session was stopped (`ctx.signal` aborted: Quit, Stop all) and the push was cut short
  (`pushCutShort`: git ended by a signal, its error's `details.signal` from `GitOps.must`; or the
  connection cut, "the remote end hung up unexpectedly"): the run returns `killed` (the log says
  '"X" was stopped.', never "failed"), and both stay kept. w8j-carried-rest
  (W8j-rvquit-failedpush, never cut: money): a push GitHub answered with a refusal (no access, a
  rejected update, a conflict, a declined hook) is never a cut, stopped or not. Before, any push
  that failed after a stop was kept as cut: the next Start paid for a critic review and the push
  was refused again. It takes the refused-push paths below, its result marked `pushRefused`, and
  the runner applies it although the stop gave the task back (runtime.md, "A push GitHub refused
  after a stop").
- GitHub did not answer: `keepUntilGitHubAnswers` rewrites the hold as before.
- Anything else (a conflict card, an access hold, a failure, nothing to push): the hold
  `keepAhead` wrote goes, and the kept result is dropped (`keepResult(null)`). An access hold
  keeps its own file.

The next Start reviews the kept result with no specialist call (`reviewOnlyResult`). On accept,
`openWaitingPullRequest` pushes the kept head and opens its pull request, answering `opened` with
`cutShort`; the runner's line then says '"X" has its pull request #N now.', with no "GitHub
answered". Tests: pr-executor.test.ts "w8j-quit-wait, wave 8: the work is kept ahead of its
push" (a stop with the push not through: `killed`, the hold with `cutShort`, the result kept
twice and never dropped, then `openWaitingPullRequest` opens it; a failure with no stop: no hold,
the result dropped; a push that goes through: no hold, the last kept result names the pull
request; a push GitHub refuses after a stop: `failed`, no hold, the result dropped; `pushCutShort`
on git's words); real-daemon-quit.test.ts "w8j-quit-wait, wave 8: a push Quit cuts short" (the cut
there is the push's git ended by a signal; GitHub's refusal after Quit is its own case).

## GitHub's limit says whether it held a read or a change (live-early fixup 2, 2026-12-07)

Every `provider_rate_limit` the GitHub host throws carries `details.github: true` and
`details.use`: `"reads"` for a GET or HEAD and for a GraphQL query, `"changes"` for any other
method and for a GraphQL mutation (`requestUse`). A 429 or 403 with `x-ratelimit-remaining: 0` is
the primary limit with `resetAt` from `x-ratelimit-reset`, whatever its status; GraphQL's
`RATE_LIMITED` error carries the same details. Readers word it through
`packages/runtime/src/github-limit-words.ts` (runtime.md), so a refused close, merge or status
write is never called a read. Case: `github.test.ts` "a limit says whether GitHub refused a read
or a change, and a 429 with no requests left or GraphQL's RATE_LIMITED says when it lifts" (failed
before: no `use`, and the 429 and GraphQL limits had no `resetAt`).

## A task's branch waits for Forerunner's docs pull requests to make room (F18 round 3, U-107)

`PrTaskExecutorDeps.beforeBranch(task)` runs in `executeIn` before a new task branch is made
from the default branch (not on a resume of the task's own branch). Compose passes the
runtime's `DocsRepair.beforeTaskBranch` (runtime.md, ADR 0058 amended 2026-12-14): a task that
writes a standard doc finds each of Forerunner's own open docs pull requests that adds or changes
that doc rebuilt without it, so the two never change the same file. A failure is logged ("the
docs pull requests were not checked before the task's branch") and the task goes on; absent, the
executor behaves as before. Case: `intake-docs-no-conflict.test.ts` ("F18 round 3"), through a
real `PrTaskExecutor` on the fake GitHub, which also checks that the composed executor has the
dep.

## U-110: GitHub's limit after a paid run, and names this computer cannot hold (step3-github, 2026-12-14)

**GitHub's rate limit keeps the paid work (W8j-lce-paidlimit).** In `pushAndOpen`, a
`provider_rate_limit` from GitHub (`githubLimitOf`: the primary limit, a 403 or 429 with
`x-ratelimit-remaining: 0`, or the secondary one) at the reads before the push or at the pull
request's open now takes the no-answer path: `keepUntilGitHubAnswers` writes the hold file
(`waitsForGitHub`) and returns `in_review` with `prWaitsForGitHub` and `prLimit` (the limit), logged
at info as "work kept on this computer: GitHub's limit refused its pull request" with `liftsAt`.
Before, it was rethrown after `settleAhead`, and the runner failed the paid task. Any other
refusal still fails as before. `openWaitingPullRequest` opens it later (`pushKept` is idempotent:
it finds a pull request already open on the branch); the runner does not call it while the limit
it was given still holds (runtime.md, U-110).

**Names this computer cannot hold (W8j-wf-wincopy).** On Windows, Git for Windows refuses to check
out a tree with a name Windows cannot hold as a file (`what?.md`, `a:b.txt`, `CON.txt`, and
`readme.md` beside `README.md` overwrite each other): the clone exits 128 ("invalid path") after
fetching, with a folder whose every file reads as deleted. Leaving the names out is no way either:
a sparse checkout that excludes them fails the same way ("invalid path"), because Git for Windows
refuses them in the index too unless `core.protectNTFS` (its guard for the `.git` folder) is
turned off. So such a repository gets no copy on that computer, and the refusal names the files:

- `GitOps.clone` always clones with `--no-checkout`. Unless the caller asked for no checkout, it
  then reads the tree's names (`pathsCannotHold("HEAD")`: `ls-tree -r -z --name-only`, then
  `pathsThisComputerCannotHold` of `@forerunner/platform`, platform-notes.md; a path with a `.` or
  `..` name is left to git, which refuses it on every computer, so a tree holding `../escape.txt`
  ends with git's `provider_error` on Windows too, CI on 4775831f). Any found: the folder is
  removed and a `ForerunnerError("validation", cannotHoldSentence(names))` is thrown with
  `details: { reason: CANNOT_HOLD_REASON, paths }` (`cannotHoldOf` reads it back). None: `reset
  --hard -q` checks the files out (an empty repository has nothing to check out); a checkout git
  still refuses removes the folder before the error. That checkout runs under the clone's token
  header (`git(args, extra, used)`, the address `urlGitUses` read since the join with U-108, so a
  person's insteadOf to ssh or a local path leaves it without the token as it leaves the clone),
  as the clone itself does: Git LFS's smudge filter
  downloads a private repository's LFS files during it, and its only token is that header
  (`credential.helper` is emptied). Review of U-110: the first version ran it without the URL, so
  such a copy failed at its first LFS file ("could not read Username"); at 04149e7e the clone
  checked out with the token. Round 2 of that review: with the header in place, git-lfs still
  sent it only about four checkouts in five (at 04149e7e too), because `tokenScope()` left an
  empty entry on a second key for the repository's address and git-lfs picks one of the two at
  random (the HTTPS auth paragraph above); now the only key there holds the token, and 40
  clones in a row check the LFS file out.
- `GitOps.pathsCannotHold(ref)`: the names of `ref`'s tree this computer cannot hold; none for a
  ref that is not there.
- `PrTaskExecutor.executeIn`: a clone refused for names, or `origin/<base>` holding such names in a
  folder that exists (a name added on GitHub since), returns `needs_human` with
  `cannotHoldSentence(names, "owner/name")` and no cost, before any model call; the runner makes
  its "could not run" card. Nothing is committed or pushed; a refused clone leaves no folder, and
  a folder that exists stays as it was (its files and its branch).
- The rules are Windows' (`useNameRulesOf` in `@forerunner/platform` picks them; the tests turn
  them on off Windows). Off Windows the computer's own rules hold and none of these names is
  refused, so a copy and a task folder are made and checked out as before.
- Known limit, older than U-110 (BLOCKERS.md, "Git LFS files in a folder that exists"): the other
  commands that check files out in a folder that exists (`checkout`, `checkout -B`, `reset --hard`
  after a fetch, `worktree add`, a merge or rebase) run without the token, as every local command
  does, so on a private repository a Git LFS file that reaches the default branch after the copy
  or the task folder was made asks git-lfs for a token it does not get, and that checkout fails.
  Seen in a probe on 2026-12-14 (not kept as a test): after an LFS clone, a second LFS file pushed
  to main, `fetch()` then `resetHard("origin/main")` failed with "batch response: Git credentials
  for http://127.0.0.1:.../acme/assets.git not found", "smudge filter lfs failed".

Cases: `packages/capabilities/test/windows-names-copy.test.ts`, on a repository made with git's
plumbing (`hash-object`, `update-index --cacheinfo` with `core.protectNTFS=false`) on every
platform, with Windows' rules off Windows (`useNameRulesOf("windows")`): the clone refuses and
leaves no folder, a tree Windows can hold is checked out as before, `pathsCannotHold` after a
fetch, and the executor's `needs_human` with no specialist run, no folder, no pull request and no
branch; and "the names check leaves what git refuses on every computer to git" (`.` and `..`
paths never listed, `windowsUnsafePaths` still flags them; red before: `../escape.txt`,
`a/../b.txt`, `a/./b.txt` and `./c.txt` were listed). On the Windows unit shards it also runs
Git for Windows' own clone of that tree, which fails with "invalid path" (the reason for the
refusal); the case runs that clone with `allowFailure`, since `run` throws on a non-zero exit
before its code and words could be read (seen with a tree Linux git refuses at checkout,
`git~1/config`: `ShellError` at exit 128 without it, green with it, red again when the clone
succeeds). Before: the clone succeeded off Windows
with these rules and the executor ran the specialist. Review of U-110: a task folder made before
such a name reached the default branch: the next run waits with the names, no specialist run, no
cost, the folder and its file kept and the name not checked out (red with the `origin/<base>` check
removed: the specialist ran and the task went to review); and
`packages/capabilities/test/git-auth.integration.test.ts`, a private repository whose `*.bin` is in
Git LFS (an LFS batch endpoint under `<repo>.git/info/lfs/objects/batch` that answers 401 without
the token, smudge on without `--skip` through the test's own global config; the seed's push skips
git-lfs's pre-push hook): 40 clones in a row (20 with the token scoped to the origin, 20 without)
each check the LFS file out, and every request, git's and the LFS batch, carries exactly the
token (none goes without it, no other credential is sent). Red with the checkout run without the
URL: "fatal: could not read Username for 'http://127.0.0.1:...': terminal prompts disabled",
"smudge filter lfs failed"; red at fea0761d (round 2), with the empty entry on `<repo>`: 7, 8 and
9 of 40 clones failed in three runs ("batch response: Git credentials for ... not found", "smudge
filter lfs failed"), and some clones that passed also sent an LFS batch request without the
token (answered 401). Beside it, "gives git-lfs our token on every key for the repository's
address, and only ours" lists the config a checkout hands git-lfs (`git config --includes -l`
under the checkout's environment, what git-lfs runs) and checks that every
`http.<url>.extraheader` key at the repository's address, with or without its slash, holds
exactly our header (red at fea0761d on every run: `<repo>` held only the empty entry); it needs
no git-lfs. `git.test.ts` checks the same for the entries of a clone, a fetch and a push
(`lfsPicks`).

## The copy for the cloud (U-130, ADR 0138)

`githost/cloud-copy.ts` (`CloudCopy`) packs a project for the cloud and puts what comes back into a folder. See [cloud.md](cloud.md).
`PrTaskExecutor.folderNow(dir)` gives the snapshot a folder project is packed from.
