# Part 2: where it was paused (2026-12-24)

The owner asked on 2026-12-24 to do Part 2 without trying Part 1 first, then to pause because
their usage limit was nearly reached. Part 1 is on the work branch and was tried on Linux and on
the owner's PC by the session that built it, not yet by the owner. The plan stays
`NEXT-SESSION.md` (decisions D1 to D11, acceptance in section 7).

| Piece | State | Where |
|---|---|---|
| 1. A folder and GitHub kept in step (U-127, ADR 0135) | Built, reviewed twice, fixed. Its own tests and the unit suite pass. UI, integration, e2e and browser suites and a small check with the real model are still to run. Not on the work branch. | `claude/nifty-knuth-f9udt0-backup/part2-folder-github` (`cd4815c`) |
| 2. Agents side by side (D8, ADR 0136 in draft) | The engine, the copies of the folder and the shared limit work in their tests. The screens are half done. No full suite, no review. | `claude/nifty-knuth-f9udt0-backup/part2-side-by-side` (on top of piece 1) |
| 3. Two people on one project | Not started | |
| 4. Cloud with the PC off (test outside the app first, at most USD 5) | Not started | |
| 5. Smaller faults | Not started | |
| 6. Full check on Linux and the owner's PC | Not started | |

Testing with the real model has cost about USD 16.4 so far, none of it in Part 2. The owner's line
to pause and ask is USD 25.

## To go on

1. Piece 1: run the rest of the suite on `cd4815c`, fix what it shows on a branch from that commit
   (the side-by-side branch builds on it), do the small check with the real model, then bring it
   to the work branch and push.
2. Piece 2, from the side-by-side branch (`wip-part2/` there holds the ADR draft, small notes and
   a script of edits; remove the folder before joining):
   - Run `packages/state/test` again, and the UI tests of the session page, the phone's session
     screen and `session-steps`.
   - The script stopped at `plan-tasks.ts`, where its anchor occurs twice; only its first edit
     (`beside` in `api-types.ts`) is in. It adds the "Agents at once" setting, "at the same time
     as" on the plan card, and `files` in task.create, task.split and the task check. The UI's
     fake daemon needs the setting's row too. Check that `packages/commands` may import
     `session/beside.ts` before using that line.
   - Then: the timeline with a clash and overlapping runs, recovery with two tasks in flight,
     tests with the real daemon (a folder project and a repository project), ADR 0136 with its
     README row, U-128, module docs, user guide, CHANGELOG and requirements, the full suite, two
     reviews, one fix round, a small check with the real model.
3. Pieces 3 to 6 in order.
