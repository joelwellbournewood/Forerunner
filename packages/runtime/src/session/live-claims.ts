/**
 * w8g-own-devices (W8f-left-7, money): the task claims this process's runs and reviews hold
 * right now, each with the function that renews it at once. The runner renews a claim on a
 * timer (every sixth of its TTL) through the task's run and through the critic's review; a
 * start check (the Start dialog, POST /sessions, the phone, start by itself) renews every claim
 * held here before it lapses anything, so a computer that slept through a review (its timer did
 * not fire) never sees its own task under review put back to ready and paid for again. One
 * registry is shared by every runner of the process (compose passes it in the runner's deps).
 */
export class LiveClaims {
  private readonly held = new Map<string, () => Promise<void>>();

  /** Registers a held claim; the returned function forgets it (the run or review ended). */
  hold(taskId: string, renewNow: () => Promise<void>): () => void {
    this.held.set(taskId, renewNow);
    return () => {
      if (this.held.get(taskId) === renewNow) this.held.delete(taskId);
    };
  }

  /** The tasks whose claims are held here now. */
  taskIds(): string[] {
    return [...this.held.keys()];
  }

  /** Renews every held claim now; a refused renewal is the holder's to handle (logged there). */
  async renewAll(): Promise<void> {
    await Promise.all([...this.held.values()].map((renew) => renew().catch(() => undefined)));
  }
}
