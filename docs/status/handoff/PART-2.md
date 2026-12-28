# Part 2: where it stands (2026-12-27)

The owner asked on 2026-12-24 to do Part 2 without trying Part 1 first; it was paused that day for
their usage limit and went on on 2026-12-27. The plan stays `NEXT-SESSION.md` (decisions D1 to D11,
acceptance in section 7).

| Piece | State | Where |
|---|---|---|
| 1. A folder and GitHub kept in step (U-127, ADR 0135) | Done: reviewed twice, full suite green, tried with the real model on forerunner-sandbox (2026-12-27): finished work and a person's own edit went up, the public-repository question was asked first. A change made on GitHub coming down is proven with real git in tests only; the trial of it comes with piece 3. | The work branch |
| 2. Agents side by side (D8, ADR 0136) | Done: reviewed twice, full suite run and its leftovers fixed, tried with the real model (2026-12-27): two pages made at the same time, reviewed and in the folder in 38 seconds, $0.16. | The work branch |
| 3. Two people on one project (U-129, ADR 0137) | Done: reviewed twice, full suite run and its leftovers fixed (one was a real fault: a page planned in other words was done twice), tried with the real model by three setups on one repository (2026-12-27, $0.15). | The work branch |
| 4. Cloud with the PC off (U-130, ADR 0138) | Done: reviewed twice (11 and 14 points fixed), full suite green, tried with the real cloud twice through the installed app (2026-12-27): two pages made while the app was closed ($0.32), and a Stop after the first of two ($0.17). The second round of fixes was tried in tests only; it is looked at in piece 6. | The work branch |
| 5. Smaller faults (U-131) | Done, full suite green. | The work branch |
| 6. Full check on Linux and the owner's PC | Done but for one step. Linux, installed build (2026-12-27): three projects from brief to finished work, a crash, a budget reached, the cloud, and a folder with its own git and unsaved edits; two faults of Chat found and fixed (U-132). On 2026-12-28 the remaining checks with the real model ran there too (each kind of agent, limits and budgets, Docker off and on, every level but Autopilot, helpers, skills, a connected server, registered data, research limited to one site, a wrong key): six faults found and fixed (U-133, U-134). Not tried again: Podman, and a refused `git push` in a GitHub project (tests only). The owner's PC (Windows, build 5a86a56 unpacked beside the installed app): one project end to end, Docker Desktop off and on. **Left:** the install itself on the PC, which needs the owner's Yes in the Windows permission window. | The work branch |

Testing with the real model has cost about USD 29 so far. The owner's line to pause and ask was
USD 25; on 2026-12-28 the owner allowed "a bit more".
