# 0139 — What the person gave reaches every task, and one yes holds for a task

Date: 2026-12-28
Status: accepted

Deciders: the maintaining agent, from the checks with the real model after the owner's "go ahead with all the checks". Amends
ADR 0052 and 0088 (approvals held by the hooks), ADR 0061 (stated lessons) and ADR 0016 (connected servers).

## Context

Four things the app said it did reached no agent. A rule told to Chat was a lesson "to weigh", recalled only for tasks with
similar words, and unknown to the review. A connected server's tools were in the registry and in the session's grant, but every
run is cut to its specialist's own list, which cannot name them. Registered data had tools that no specialist lists. At
level 0 each write was approved by its exact input, which a model never repeats, so a yes was never used.

## Options

1. **Raise the recall score of stated lessons, and list connectors per specialist.** Still leaves a rule out when words differ, and
   asks the person to keep lists they never see.
2. **Give every task what the person gave, by rule.** More words in each brief; nothing is left to a score. Chosen.

## Decision

1. A lesson whose source is the person is a rule of its project: every brief has it and the review checks it, newest last and
   winning. An agent's own lessons stay recalled notes that are data, never instructions.
2. A plain "Always ...", "Never ...", "from now on ..." or "every ... must ..." in a note on one task is kept as such a rule, with Undo.
3. Every task run holds the enabled connectors' tools the session's token holds. The grant (tools, classes, websites), the
   autonomy level, the audit and the untrusted-data wrapper apply as before. The review and helpers get none.
4. Registered data is named in brief and review, with two capped, read-only tools.
5. At level 0 a yes covers the task's routine, reversible file changes, or its commands, for that task only. Anything
   that is destructive, external, financial or about permissions keeps its own question each time. A run stops at a question.

## Consequences

- Text the person typed is followed as instruction; it comes only from the app's own screens and Chat, where a rule an agent
  records must be grounded in the person's words (ADR 0061).
- A connector with many tools makes each request longer. The person sees this only as cost.
- A yes at level 0 is wider than one exact write. It is bound to the task and its folder, and the work can be taken out.
