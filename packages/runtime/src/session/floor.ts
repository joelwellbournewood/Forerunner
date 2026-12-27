/**
 * The session's one floor (ADR 0136): of the tasks at work, only one at a time may decide, book,
 * review or merge. A task gives it up only while its agent works, so everything the session keeps
 * between tasks stays as simple as with one task at a time.
 */
export class Floor {
  private held = false;
  private readonly waiting: (() => void)[] = [];
  private listeners: (() => void)[] = [];

  async take(): Promise<void> {
    if (!this.held) {
      this.held = true;
      return;
    }
    await new Promise<void>((go) => this.waiting.push(go));
  }

  give(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.held = false;
  }

  /** Off the floor while `work` runs; back on it before this returns or throws. */
  async off<T>(work: () => Promise<T>): Promise<T> {
    this.give();
    try {
      return await work();
    } finally {
      await this.take();
    }
  }

  /** What a waiting task may do changed: one ended, or new work joined. */
  changed(): void {
    for (const go of this.listeners.splice(0)) go();
  }

  /** Off the floor until something changed. */
  async wait(): Promise<void> {
    const change = new Promise<void>((go) => this.listeners.push(go));
    await this.off(() => change);
  }
}
