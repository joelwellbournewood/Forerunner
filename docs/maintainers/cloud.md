# Work in the cloud

A project's ready tasks can be done in Anthropic's cloud (Claude Managed Agents) while the PC is off
([ADR 0138](../decisions/0138-run-in-the-cloud.md), U-130). This is not the [cloud runner](cloud-runner.md), which is a server
of one's own.

## The parts

| File | What it does |
|---|---|
| `packages/capabilities/src/githost/cloud-copy.ts` | Packs one snapshot of the project without history or files that hold keys, reads the commits that come back, and puts one task's change into a folder by comparing three versions |
| `packages/runtime/src/cloud/api.ts` | Every call to Anthropic, with the person's API key only |
| `packages/runtime/src/cloud/order.ts` | Which tasks go, in which order; the texts and the two scripts that go along (`begin.sh`, `save.sh`) |
| `packages/runtime/src/cloud/work.ts` | `CloudWork`: one record per piece of work in `<data>/cloud/<id>/work.json`, moved on by `tick()` |
| `packages/runtime/src/cloud/executor.ts` | `withCloudWork`: in a session here, a finished task's change goes in where an agent would run |
| `packages/runtime/src/cloud/wire.ts`, `view.ts` | The app's stores behind it; every sentence the screens and Chat say |
| `testenv/src/cloud/index.ts` | `startFakeCloud`: a stand-in over HTTP that runs the scripts for real |

## How a piece of work moves

`sending` (snapshot, uploads, session) → `working` (the app looks every 30 seconds: cost, which tasks are saved) → `fetching`
(it ended: files down, cost booked) → `here`, or `failed` if it never began. Each step can be done again after a crash: the
record is written before and after every call that makes something, and a session is found again by the work's id in its metadata.

- **Money.** The whole limit counts as spent (`heldUsdMicro`) until the work ended. Then what Anthropic reports is booked in the
  ledger as specialist `cloud`, with ids made from the work's id, so nothing is booked twice.
- **Nothing here meanwhile.** `cloudHolds` in `compose.ts` refuses every start on the project, by hand or by itself.
- **Coming in.** `startHere` asks for a session with the finished tasks. Each runs the usual way (branch or folder, checks,
  review, joining), with no agent and no cost for the work itself. A task changed since (`taskPrint`) or a change that does
  not fit is done by an agent here, and the session says so.
- **Faults.** A fault of this computer (a full disk, a lost line) is tried again in the next round; only what the cloud handed back
  wrong marks a task `bad`. `keyPrint` tells whether a 404 means "deleted" or "another account's key". `canGiveUp` says when the
  person may let the work go; `gaveUp` then keeps the rest of its limit counted for the month.
- **A task's row** says where it is meanwhile (`cloudTaskLabels`, display key `held`): "In the cloud now", "Waits for its turn in the
  cloud", "Done in the cloud, not added here yet", "Not done in the cloud so far" for one it passed over (`atWorkOn`).
- **Said as it is.** `leftOutHere` gives the reason for each finished task that is not added (changed, cancelled, done again); the
  card, the Update and Chat show it and do not count it as coming. When tasks are left undone, the cloud's last report comes along.
- **From elsewhere.** The run bar names each project in the cloud on every page. Chat in another project knows it too
  (`cloudShort`). "Stop the cloud" there means the open project, else the only one, else it asks. Stop all says that it stops
  the cloud as well. The Start window opened from the palette gives `cloudHolds` as its reason.
- **Not twice.** `waitsHere` keeps finished work out of the next start, `redone` keeps old work out of a Redo, and starts run one
  after the other so that two never pass the month's cap together.
- **`save.sh` refuses** a repository made inside the project and more than 190 MB, while the lead can still put it right.
- **At Anthropic** the session and the uploads are deleted once the work is here. Agents, skills and the environment stay, to be
  used again (`made.json`).

## Tests

`cloud-copy.test.ts` (the copy and the three versions), `cloud-view.test.ts` (what is said), `cloud-work.test.ts` (every state, lost answers, two presses, limits, a
restart), `apps/ui/test/real-daemon-cloud.test.ts` (the whole app: folder, GitHub only, a clash, Stop, Chat, no key),
`apps/ui/test/cloud-work.test.tsx` (the screens), `packages/commands/test/cloud.test.ts` (Chat's words).
