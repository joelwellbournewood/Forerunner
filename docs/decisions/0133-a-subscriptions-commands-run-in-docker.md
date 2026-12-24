# 0133 — A subscription's commands run in Docker, and nobody is asked for a shell

Date: 2026-12-24
Status: accepted

Deciders: the agent, for the owner's plan of 2026-12-22 (Part 1, the try on the owner's PC).
Amends ADR 0043 and 0124.

## Context

On the owner's Windows PC, Docker ready and the Claude subscription first, a small project got a plan
with a task for the tester. A run on a subscription was offered no commands (ADR 0043 item 4: no sandbox
covers Claude Code's own shell), and nobody had told the planner, the run or the critic. The tester was
refused Bash and PowerShell and asked the person for them in the Inbox. After "Go ahead without" it did
the same again; the critic sent the work back for want of commands, and the agent added a second task
that could not succeed either. About $0.50 was spent on it.

## Decision

1. Where the Docker sandbox is ready, a subscription's run of a specialist that runs commands is offered
   `run_command`, served by the SDK's tool server on the run's own container lease, as a helper's is
   (ADR 0125). The hooks, the egress list, the mounted folder and the audit rows are those of a run on
   the API key. Claude Code's own Bash stays off.
2. Never in the process stand-in: if Docker is gone when the run starts, the tool answers that no
   command can run.
3. The run's brief says which of the two holds, and never to ask the person for a shell.
4. Where the credential tasks go to first can run no command, the planner is told to plan no tester's
   task and no criterion that needs one.
5. Whether Docker is ready is asked again before a plan and before such a run: Docker Desktop often starts
   after the app.
6. A command that ends with an error is a result like any other: recorded for the critic, scrubbed of
   secrets and marked as data. Claude Code reports an answer marked as an error to another hook, which
   records none of its text, so the served command tool never marks one.
7. "Code tasks that need commands: the API key" holds, Docker ready or not.

## Consequences

- A subscription's tasks run their own tests on a computer with Docker.
- Without Docker less is checked, and the decision record of the plan says so.

## Alternatives

- Claude Code's Bash on the person's computer by default: rejected, nothing would contain it.
- Sending such tasks to the API key by themselves: rejected, it costs the person money unasked.
