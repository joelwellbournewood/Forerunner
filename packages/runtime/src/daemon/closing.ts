/**
 * w8j-quit-wait (W8i-cm-quitwait): what Quit waits for. A push of a run's work to GitHub (the
 * PR executor's push and its pull request, `whilePushing` in compose) and a sync with GitHub
 * (a mirror run, and a Take this work out the approvals sync runs) each count here while they
 * run. `POST /shutdown` answers with what it finishes and asks the process to end only once
 * nothing is left (`settled`); while it waits, `GET /health` carries `closing` in the words the
 * desktop shell's closing window shows, with what quitting at once leaves. Before, Quit ended
 * the daemon 15 s after `/shutdown` whatever was in flight, and the shell said nothing about it.
 *
 * fixup-w8j-quit-wait: work Quit lets finish with no word of its own is `holding`: an approvals
 * sync under way (an answer in the Inbox, a session's end) and a Take this work out pressed on a
 * Tasks row. While it does something with GitHub that counts (`around`), `/health` says so; the
 * rest of it is waited for at most `HELD_AT_MOST_MS` (as long as the daemon's own stop waited
 * for a sync before). Before, `/shutdown` asked the process to end 100 ms after its answer while
 * the approvals sync still ran, so `/health` went quiet and its take-out was cut with no word.
 */

/**
 * What Quit finishes before the daemon ends: a push wins over a sync (its words say more).
 *
 * w8j-carried-rest (W8j-rvquit-heldwrites, never cut): four more GitHub writes Quit used to hold
 * for at most `HELD_AT_MOST_MS` and then cut with no word now count here, each with what quitting
 * at once leaves: a Merge (`merge`: a task's pull request, whose approval is on its merge record
 * and which the next start finishes; `merge_again`: a docs or take-out pull request merged as it
 * is, which nothing records, so the person presses Merge again; U-112: also any Merge press until
 * its approval is written, `ProjectPullRequests.merge`), a repository the Inbox's answer
 * creates (`repo`: the answer stays unapplied and the next start finishes it, finding the
 * repository it made), the first plan's documents pull request (`docs`: the next start sends
 * them again), and a Take this work out pressed on a Tasks row (`take_out`: pressed again; `folder`, W1:
 * one in the project's folder on this computer, or its Put it back, which take a moment).
 */
export type FinishingKind =
  | "push"
  | "merge"
  | "merge_again"
  | "repo"
  | "docs"
  | "take_out"
  | "folder"
  | "sync";

/** Which one `/health` names when several run: the first in this order. */
export const FINISHING_ORDER: readonly FinishingKind[] = [
  "push",
  "merge",
  "merge_again",
  "repo",
  "docs",
  "take_out",
  "folder",
  "sync",
];

/**
 * fixup-w8j-quit-wait: how long Quit waits for work it holds with no word (`holding`) once
 * nothing it counts runs: the bound `fr daemon`'s own stop gives a sync under way
 * (`EXIT_DEADLINE_MS` in cli/main.ts).
 */
export const HELD_AT_MOST_MS = 8_000;

export interface Finishing {
  /** Counts `work` as `kind` while it runs (whatever it returns or throws). */
  around<T>(kind: FinishingKind, work: () => Promise<T>): Promise<T>;
  /**
   * fixup-w8j-quit-wait: `work` Quit lets finish before the daemon ends, with no word of its own
   * (`now()` does not name it): an approvals sync under way, whose GitHub steps count through
   * `around` while they run.
   */
  holding<T>(work: () => Promise<T>): Promise<T>;
  /** What runs now, a push before a sync; null when nothing does. */
  now(): FinishingKind | null;
  /**
   * Resolves once nothing counted or held runs (work that begins meanwhile is waited for too).
   * With `heldAtMostMs`, held work is waited for at most that long; counted work always.
   */
  settled(o?: { heldAtMostMs?: number }): Promise<void>;
  /** Quit began (`POST /shutdown`): `/health` says `closing` from now on. */
  beginClosing(): void;
  readonly closing: boolean;
}

/** The closing window's line while Quit waits (design section 5: one sentence, what the app does). */
export const FINISHING_LINE: Record<FinishingKind, string> = {
  push: "Finishing a push to GitHub; Forerunner quits when it is done.",
  merge: "Finishing a merge on GitHub; Forerunner quits when it is done.",
  merge_again: "Finishing a merge on GitHub; Forerunner quits when it is done.",
  repo: "Finishing a new repository on GitHub; Forerunner quits when it is done.",
  docs: "Finishing the project's documents on GitHub; Forerunner quits when it is done.",
  take_out: "Finishing taking work out on GitHub; Forerunner quits when it is done.",
  folder: "Finishing a change in the project's folder; Forerunner quits when it is done.",
  sync: "Finishing a sync with GitHub; Forerunner quits when it is done.",
};

/**
 * What Quit now leaves, under the line. A push cut short keeps the work on this computer and the
 * next Start pushes it with no specialist call (`keepAhead` in the PR executor); a mirror run
 * cut short runs again at its next schedule or sync after the start.
 */
export const QUIT_NOW_LINE: Record<FinishingKind, string> = {
  push: "Quitting now stops the push: your work stays on this computer, and your next Start pushes it.",
  merge: "Quitting now stops the merge; Forerunner finishes it when it starts.",
  merge_again: "Quitting now stops the merge: press Merge again once Forerunner has started.",
  repo: "Quitting now stops it; Forerunner finishes the repository when it starts.",
  docs: "Quitting now stops it; Forerunner sends the documents again when it starts.",
  take_out: "Quitting now stops it: press Take this work out again once Forerunner has started.",
  folder:
    "Quitting now can leave it half done: press the task's button again once Forerunner has started.",
  sync: "Quitting now stops the sync; Forerunner syncs again when it starts.",
};

/** `GET /health`'s `closing` while the daemon closes; every field null once nothing is left. */
export interface ClosingHealth {
  finishing: FinishingKind | null;
  line: string | null;
  quitNow: string | null;
}

export function createFinishing(): Finishing {
  const counts: Record<FinishingKind | "held", number> = {
    push: 0,
    merge: 0,
    merge_again: 0,
    repo: 0,
    docs: 0,
    take_out: 0,
    folder: 0,
    sync: 0,
    held: 0,
  };
  const anyCounted = () => FINISHING_ORDER.some((k) => counts[k] > 0);
  /** Each `settled` caller's check: true once it resolved (it is then dropped). */
  const waiters = new Set<() => boolean>();
  let closing = false;
  const wake = () => {
    for (const check of [...waiters]) if (check()) waiters.delete(check);
  };
  const counted = async <T>(key: keyof typeof counts, work: () => Promise<T>): Promise<T> => {
    counts[key] += 1;
    try {
      return await work();
    } finally {
      counts[key] -= 1;
      wake();
    }
  };
  return {
    around: (kind, work) => counted(kind, work),
    holding: (work) => counted("held", work),
    now: () => FINISHING_ORDER.find((k) => counts[k] > 0) ?? null,
    settled: (o = {}) =>
      new Promise<void>((resolve) => {
        const limit = o.heldAtMostMs;
        // Past the limit, held work is no longer waited for (counted work still is).
        let heldGiven = limit !== undefined && limit <= 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const check = (): boolean => {
          if (anyCounted() || (counts.held > 0 && !heldGiven)) return false;
          if (timer) clearTimeout(timer);
          resolve();
          return true;
        };
        if (check()) return;
        waiters.add(check);
        if (limit !== undefined && !heldGiven)
          timer = setTimeout(() => {
            heldGiven = true;
            if (check()) waiters.delete(check);
          }, limit);
      }),
    beginClosing: () => {
      closing = true;
    },
    get closing() {
      return closing;
    },
  };
}

export function closingHealth(finishing: Pick<Finishing, "now">): ClosingHealth {
  const kind = finishing.now();
  return kind
    ? { finishing: kind, line: FINISHING_LINE[kind], quitNow: QUIT_NOW_LINE[kind] }
    : { finishing: null, line: null, quitNow: null };
}
