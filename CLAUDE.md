# CLAUDE.md

**First read `docs/status/handoff/NEXT-SESSION.md`**: the most recent branch is
`claude/nifty-knuth-f9udt0` (1.1.0-beta.1), not this one.

Read `AGENTS.md` first; it is the single source of working rules for this repository.
Then read `docs/status/UPDATE-LOG.md`, `docs/status/PROGRESS.md`, `docs/requirements.md`, `docs/status/BLOCKERS.md`,
`docs/status/gates.md`, `docs/status/COST.md` and the recent git log before picking up work.

Quick reference:
- `pnpm check` runs lint, typecheck, unit tests, the docs check and the secret scan.
- Maintainer docs are in `docs/maintainers/`; a PR that changes a module must touch its doc.
- Decisions go in `docs/decisions/NNNN-title.md` (ADR template in `docs/decisions/README.md`).
