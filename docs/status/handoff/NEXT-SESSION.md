# Next session: start here

Written 2027-01-02.

- **Most recent branch: `claude/nifty-knuth-f9udt0`** (tag `v1.1.0-beta.1`, commit `3d1db1e9`).
  It has 1.1.0-beta.1. This branch and GitHub's default branch grew out of 1.0.4 and lack it.
- **To do: release `v1.1.0-beta.2`** = beta 1 plus the fixes below. The owner asked for a beta
  number, not 1.0.5. Never tag this branch as beta 2: it would take beta 1's work away.
- **Fixes to carry over**, on `claude/charming-shannon-k6trlm`: `8662261` (model watch finds
  Opus 5.6), `e5ac599` (MCP sign-in and pasted commands, project delete, effort for several),
  `99279ea` (package updates for the audit). Beta 1 has none of them.
- **How:** merge the two (common base `d938d48`, 1.0.4). A trial merge had conflicts in 34 files;
  take beta 1's side of `pnpm-lock.yaml` and run `pnpm install`. It was not resolved or kept.
- **Renumber ours:** beta 1 already uses U-018 to U-134 and ADRs 0094 to 0139. U-018 to U-022
  here become U-135 and up; ADRs 0094 to 0096 become 0140 and up, in code comments too.
- Beta 1's `AGENTS.md` has newer rules ("Validation", "Check in the app"); follow those. Money is
  in US dollars there.
- Not tested: the real OpenArt and Blender servers.
