# 0138 — Run in the cloud: a copy goes out, finished work comes back as a file, the app checks it

Date: 2026-12-27
Status: accepted

Deciders: the owner (D5 of 2026-12-22, `docs/status/handoff/NEXT-SESSION.md`): agents can work in the cloud with skills and
helpers, without a server of one's own, and it must be unmistakable that the subscription does not pay for it.
Replaces the self-hosted runner of ADR 0033 as the way to work with the PC off; its removal is a decision of its own.

## Context

A session needs this computer on. Anthropic's Claude Managed Agents runs agents in containers of its own, billed to an API
key. A test on 2026-12-27 (USD 0.21) showed that skills, a second agent as reviewer and a stop work while nobody is connected.

## Options

1. **The cloud pushes to GitHub.** Needs a GitHub key in the cloud, leaves out projects that are only in a folder, and lets
   work reach GitHub past the push guard, the secret scan, the clash check and the review.
2. **The cloud gets a copy and hands back commits as a file.** The app takes them in through the same steps as its own work. Chosen.

## Decision

1. **Start** offers *On this PC* or *In the cloud*. The cloud is never chosen by the app itself, and always needs a Yes that names
   the limit. Without an API key it cannot be chosen.
2. **What goes out:** one snapshot of the project's files, without history: what is or could be on GitHub, so nothing from "Local only",
   nothing ignored, no file whose name says it holds a key. No key of the person goes along. The trusted skills go along.
3. **Which tasks:** the ready ones and those that only wait for these, in the plan's order, fixed at the start. Not: tasks for a
   person, tasks that wait for an answer, deploys and data changes. The dialog says which are left out.
4. **Who does it:** a lead hands each task to the agent of its kind and has another agent, which sees only the task and the change,
   review it. Accepted work becomes one commit per task, saved at once, so a stop or the limit loses only the task at hand.
5. **Coming back:** the app looks every 30 seconds while it is open, and at its start. Finished work is fetched, and a session on this
   computer takes it in: per task the change is put into the folder or branch *in place of the agent's run*. All that follows is as
   always: the app's own checks and review, the pull request, joining. A change that does not fit newer work is not forced in:
   the task is done here instead. The cloud's review makes the work good while nobody is there; it decides nothing here.
6. **One place at a time:** while the cloud works on a project, no session starts on it here. Other projects are free. The person may
   change files and tasks; a task changed meanwhile is not taken in.
7. **Money:** Anthropic enforces the limit, in whole cents rounded down. It may be passed by the requests already running. The app
   holds the whole limit back from the month's cap until the end, then books what Anthropic reports.
8. **Stop** interrupts, then takes in what was finished. The session and the uploaded copy are deleted at Anthropic once the work is
   saved here. Work that could not be fetched is kept there and tried again.
9. **Never stuck:** when the API key is gone or another account's, or the work cannot be fetched, the person can **give it up**.
   Nothing of it comes in, the project is free, and what is left of its limit counts as spent for that month, because the true
   cost is not known. If the key comes back, the session is stopped there and its real cost booked.
10. **Not twice:** finished work that waits to be added here is not sent out again, and a task the person redoes never gets the
   cloud's old work again.

## Consequences

- Nothing arrives in the project until the PC is on again.
- Reviewing at the door costs a little more, and the review here uses whatever pays for the PC's work.
- The container reaches package registries, no other site. Research tasks that need the web stay on the PC.
