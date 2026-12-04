/**
 * w8j-quit-wait (W8i-cm-quitwait): what Quit waits for. A push of a run's work to GitHub (the
 * PR executor's push and its pull request, `whilePushing` in compose) and a sync with GitHub
 * (a mirror run) each count here while they run. `POST /shutdown` answers with what it
 * finishes and asks the process to end only once nothing is left (`settled`); while it waits,
 * `GET /health` carries `closing` in the words the desktop shell's closing window shows, with
 * what quitting at once leaves. Before, Quit ended the daemon 15 s after `/shutdown` whatever
 * was in flight, and the shell said nothing about it.
 */

/** What Quit finishes before the daemon ends: a push wins over a sync (its words say more). */
export type FinishingKind = "push" | "sync";

export interface Finishing {
  /** Counts `work` as `kind` while it runs (whatever it returns or throws). */
  around<T>(kind: FinishingKind, work: () => Promise<T>): Promise<T>;
  /** What runs now, a push before a sync; null when nothing does. */
  now(): FinishingKind | null;
  /** Resolves once nothing counted runs (work that begins meanwhile is waited for too). */
  settled(): Promise<void>;
  /** Quit began (`POST /shutdown`): `/health` says `closing` from now on. */
  beginClosing(): void;
  readonly closing: boolean;
}

/** The closing window's line while Quit waits (design section 5: one sentence, what the app does). */
export const FINISHING_LINE: Record<FinishingKind, string> = {
  push: "Finishing a push to GitHub; Forerunner quits when it is done.",
  sync: "Finishing a sync with GitHub; Forerunner quits when it is done.",
};

/**
 * What Quit now leaves, under the line. A push cut short keeps the work on this computer and the
 * next Start pushes it with no specialist call (`keepAhead` in the PR executor); a mirror run
 * cut short runs again at its next schedule or sync after the start.
 */
export const QUIT_NOW_LINE: Record<FinishingKind, string> = {
  push: "Quitting now stops the push: your work stays on this computer, and your next Start pushes it.",
  sync: "Quitting now stops the sync; Forerunner syncs again when it starts.",
};

/** `GET /health`'s `closing` while the daemon closes; every field null once nothing is left. */
export interface ClosingHealth {
  finishing: FinishingKind | null;
  line: string | null;
  quitNow: string | null;
}

export function createFinishing(): Finishing {
  const counts: Record<FinishingKind, number> = { push: 0, sync: 0 };
  let waiters: Array<() => void> = [];
  let closing = false;
  const idle = () => counts.push === 0 && counts.sync === 0;
  return {
    async around(kind, work) {
      counts[kind] += 1;
      try {
        return await work();
      } finally {
        counts[kind] -= 1;
        if (idle()) {
          const woken = waiters;
          waiters = [];
          for (const wake of woken) wake();
        }
      }
    },
    now: () => (counts.push > 0 ? "push" : counts.sync > 0 ? "sync" : null),
    settled: () =>
      idle()
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            waiters.push(resolve);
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
