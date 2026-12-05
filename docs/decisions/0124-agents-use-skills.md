# 0124 — Agents use the skills the person switches on, per project and per agent

Date: 2026-12-05
Status: accepted

Deciders: the owner (D10 of 2026-11-30 and its three addenda), the session lead (the skills and
helpers plans, sub-run SK). Notes ADR 0004 (agent drivers), ADR 0016 (tool mapping), ADR 0043
(Claude Code tool names), ADR 0100 (an API key never runs through Claude Code) and ADR 0120
(which Claude does the work). Sub-run SK, area skills-run.

## Context

Before this ADR the Extensions panel had a Skills group and the data model a `skill` kind, but no
run loaded a skill: the Claude Agent SDK was started with `settingSources: []` (agent/sdk.ts,
provider/claude-code.ts), the loop driver had no skill tool, and a project's
`.claude/skills/` folder was never read.

The owner, 2026-11-30 (D10), verbatim: "Of course, agents should be able to use skills, and they
should be able to use them as we decide and declare. And we don't need to worry that much about a
repository's files because they're our repositories. So chill out." The addendum: "we should be
able to easily fetch and search for trusted skills and implement them per project and per agent
(with agents who spawn sub agents able to declare which skills it can use)". Addenda 2 and 3 give
each specialist one helper at a time that reads and drafts, never writes, with "a subset of
skills from the parent".

A run uses one of two paths: an API key runs Forerunner's own loop driver (ADR 0100), a Claude
subscription runs Claude Code through the Agent SDK. Chat, planning, the task check and the critic
run Forerunner's own tool loop on both. The Messages API has no native skills without uploading
each one to Anthropic's Skills API and its code-execution container.

## Decision

1. **One mechanism on every path.** A run's skills reach the model as a listing in the brief's
   `## Skills you may use` section (the first user message, so the system prompt stays cached)
   and through Forerunner's own tool `use_skill` (`{name, file?}`), offered to the loop driver
   as a registry tool and to Claude Code through the in-process tool server, as `web_fetch` is.
   A run with no skills lists "none" and is not offered `use_skill`. The listing holds at most
   20 skills and 1,024 characters per description; over that the session log says which were
   left out.
2. **Claude Code loads no skill of its own.** Every path that starts it (the SDK task runs and
   the provider calls of chat, planning, the task check and the critic) passes `skills: []`,
   `settingSources: []`, `disableSkillShellExecution` and `disableBundledSkills`, and disallows
   its `Skill` tool. The task runs also disallow `Agent` and `Task` (its own sub-agents), so no
   run starts a sub-agent the hooks do not see. Nothing Claude Code finds by itself (bundled
   skills, skills synced to the person's account, `~/.claude/skills`) slips in, and a skill's
   inline shell commands never run outside the hooks.
3. **What a skill is.** The Agent Skills folder format Claude Code and anthropics/skills use:
   `SKILL.md` with `name` and `description` frontmatter, and files beside it. Caps: SKILL.md at
   most 200 KB, the folder at most 10 MB and 300 files, at most 6 folders deep; a link is left
   out, never followed. The frontmatter is read leniently; `allowed-tools`, `model` and every
   other key are kept as text and grant nothing.
4. **A skill grants nothing.** No tool, path, domain, secret, budget or autonomy. Its text is
   instructions the person chose; every action it asks for goes through the run's token and the
   hooks like any other ("a prompt may ask; only code can allow", AGENTS.md).
5. **A project's own skills.** `.claude/skills/<name>/SKILL.md` on the project's default branch,
   read from this computer's copy at the default branch's head (one fetch first) on every
   `GET /skills` and at every run's start, cached by the head commit; never from a task branch,
   a fork's pull request or unmerged work. A project linked to a folder reads the folder's own
   `.claude/skills`. They are on for every agent of that project at once, with the normal
   switch and Use in. Only people with write access reach the default branch, so the rule for
   issue comments from people without write access stays as it is.
6. **Use in.** A list of `{project or all projects; all agents or a list}`; the agents are
   planning (the project manager), chat, the critic and each specialist by name. A skill added
   from elsewhere keeps its uses in its extension row's config, a repository skill its switch and
   agents in the project's settings under `repo_skills` (no migration). A chat without a project
   uses only skills used in all projects; the critic's monthly check, the model watch's eval runs
   and the specialist-approval evals load none. In the first area (skills-run) only a task run
   loads skills; chat, planning and the critic load none until the skills-agents area gives them
   theirs by the same rule.
7. **The panel is the one place the person declares.** The registry's specialist, principal and
   critic files get no skills key. Those files ship with Forerunner and are what the model watch
   and the specialist-approval evals measure, and those runs load no skill, so a skill named there
   would be a declaration no eval checks; a changed specialist file goes through the specialist
   approval, ceremony the owner did not ask for; one row shows where a skill is used; and a
   person's own registry is a trusted source for fetching (skills-find), declared in the panel.
8. **A run's set.** Switched on, a use covering this project and this agent, for a run another
   agent started named in its brief, and inside the session token; read fresh at each run's start.
   A skill switched on after the session started is left out with one log line ("… was switched
   on after this session started; it is used from the next session"): the session token is issued
   once at the start. A repository skill and an added one with the same name: the project's own
   is used and the log names the one left out. A name that fails the name rule refuses the run.
9. **The token claim and its default.** `allowedSkills` (`name@version`) is optional in
   `issue()` and `[]` when absent; `derive()` gives no skill when the child names none (tools copy
   the parent's set; skills do not) and keeps only names the parent holds. Every token issued
   outside the skills areas (the critic, the monthly check, planning, the task check, the eval
   runner, the merge, chat) carries none until an area gives it one, and a token derived for one
   tool (`merge_pr`) never inherits the session's skills.
10. **"Never more than the parent itself may use".** The session token holds every skill on in
    the project for any agent: that is the project manager's authority to delegate, not its own
    use (its own use is what is on for planning), so the person need not tick each specialist's
    skills for the project manager too. The project manager hands a specialist only skills on for
    that specialist in that project. From depth 2 on the ceiling is the parent run's own set, and
    depth 2 is a specialist's helper. `derive()` enforces it at every level.
11. **Switching off stops a skill at once.** `use_skill` reads the switch at each call, so a
    running task's next read is refused ("… was switched off while this task ran"); what the run
    already read stays in its context, and its token is not revoked.
12. **Trust.** `use_skill`'s result is the person's chosen text: it is not wrapped or scanned as
    untrusted and raises no injection note, and it still passes the secret output guard. The same
    file read through `read_file` or `cc:Read` stays repository data. The injection suite's
    `skill` channel proves that the refusals in code hold whatever the text says.
13. **Records.** The Run row of a run with skills names each with its version and origin and the
    listing's tokens (`run.artifacts`); the session log says "Skills for this run: release-notes
    (this project's repository, 1a2b3c4)." at the run's start and "Read the release-notes
    skill." (or "Read templates/notes.md of the release-notes skill.") for each read.
14. **Money.** The listing is priced as the brief's GitHub sections are: one `skillTokens` port
    into the estimate, the plan figure, the start check and the plan card, its tokens kept on each
    work run's skills artifact and taken out of the samples. There is no extra charge for a skill;
    reading one is a normal tool result in the run's own budget.
15. **Secrets.** A repository skill's file with a credential shape (the repository's own secret
    scan's patterns, no `not-a-secret` allowance) is left out of the skill with one sentence
    naming the file.

## Consequences

- A skill merged to the default branch is listed at the next run's start without a restart, and
  the person sees on the Extensions page where each is used and can untick an agent or switch it
  off; the session log and the Run row say which skills each run had.
- Both billing paths load exactly the same skills through the same hook check, and one set of
  tests proves both. Claude Code's own `Skill`, `Agent` and `Task` tools are gone from task runs;
  a later area that wants Claude Code sub-agents must route them through the hooks first.
- A skill's text can ask for anything; only the token and the hooks decide. The injection suite
  carries a `skill` channel for that reason.
- Every brief carries the section, so a run with no skills pays for "none" once in every sample;
  the listing of a run with skills is priced on top.

## Alternatives considered

- **Anthropic's Skills API and its code-execution container.** Rejected: each skill uploaded to
  Anthropic, a container outside Forerunner's sandbox and worktree, a beta and an extra cost, and
  the subscription path would still need its own mechanism.
- **Claude Code's own skill loading (`settingSources`, `.claude/skills` in the worktree).**
  Rejected: an API key never runs through Claude Code (ADR 0100), so the two paths would differ;
  Claude Code would also load skills nobody declared and run their shell commands outside the
  hooks.
- **A skills key in the registry's specialist files.** Rejected for the reasons in item 7.
- **Re-issuing the session token on every switch.** Rejected: it reaches into a running session
  for nothing the person asked for; a skill switched on mid-session waits for the next one.
- **Wrapping a skill's text as untrusted data.** Rejected by the owner's words ("they're our
  repositories. So chill out"); the refusals in code hold either way, and a wrap would tell the
  model to ignore the instructions the person chose.

## Amendment 2026-12-05: a refused or left-out skill is a line the person sees

The first build told a refused `use_skill` read only in Details, and the task's card said "was
not allowed to use use skill"; a skill left out of a run or switched on after the session
started was a Details note too. Items 7, 11 and 13 now read:

- A read the hooks refuse (item 11) is one person line in the session log and one step on the
  task's card, in Forerunner's own words: "release-notes was switched off while this task ran, so
  it could not be read." or "pdf is not one of this run's skills, so it could not be read." The
  runner writes it (`task.skill_note`) from the refusal's code and the name read back strictly
  from `admit`'s own sentence (`skillRefusalOf`: the name must pass the name rule and the reason
  must be exactly one of the two sentences), never from the model's text; anything else stays
  "was not allowed to read a skill" in Details.
- A skill left out of a run (switched on after the session started, not on for the specialist
  the task now goes to, shadowed by the repository's own skill, or over the run's limit) is the
  same kind of person line: "release-notes was switched on after this session started; it is
  used from the next session."
- No step line names the tool: a read, a failed read and a refused read say what was read
  ("could not read templates/notes.md of the release-notes skill").

## Amendment 2026-12-05: one read per run

A run whose task another specialist now runs than the one it was planned for (the retry
ladder's stand-in, a web hand-over) read the project's skills twice at its start, one read after
the other: once for the planned specialist's set and once for the set of the one that runs. Each
read is a repository read on GitHub and a `git fetch --prune origin` in this computer's copy
under the copy's lock (the lock the docs' session end also waits for), for the same head. A
Windows CI run (47493468618) that timed out a docs session-end case had this in question; that
case runs no skill read and makes the same git work before and after skills-run, so it was not
the cause (runner load: its sibling case with the same pull-request work also ran about four
times its usual time in that run), but the second read was work the person waited for at a
run's start for nothing.

Items 5 and 8 now read, for a run's start: the project's skills are read once, at the default
branch's current head (one fetch first, cached by the head commit, as before), and both the
planned specialist's set and the set of the one that runs come from that one read
(`resolveRunSkillsFor`, `session/executor.ts` `skillsForRun`). What is read, when, and from
which branch is unchanged: a merge made after the session started is still listed at the next
run's start. The test `packages/runtime/test/skills-read-once.test.ts` counts, for a ladder run,
one read of the skills, one fetch in the copy and no more repository reads on GitHub than a run
by its planned specialist makes (before: two reads, two fetches).

Still open (W8j-sg-skillreadwait): when GitHub does not answer, the run's start waits for the
repository read and the fetch to fail before it uses the copy's last fetch, and the session log
does not say so; neither the wait with GitHub held nor a shorter wait has been measured or built.
