import { describe, expect, it } from "vitest";
import {
  closingHealth,
  createFinishing,
  FINISHING_LINE,
  QUIT_NOW_LINE,
} from "../src/daemon/closing.ts";

/**
 * w8j-quit-wait (W8i-cm-quitwait): what Quit waits for. The daemon's `/shutdown` asks the
 * process to end once `settled` resolves, and `/health`'s `closing` says `now()` in the
 * closing window's words.
 */
describe("Finishing: the pushes and syncs with GitHub Quit waits for (W8i-cm-quitwait)", () => {
  const gate = () => {
    let open: () => void = () => undefined;
    const shut = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { shut, open: () => open() };
  };

  it("says a push before a sync, and nothing once both are done", async () => {
    const f = createFinishing();
    expect(f.now()).toBeNull();
    const sync = gate();
    const push = gate();
    const s = f.around("sync", () => sync.shut);
    expect(f.now()).toBe("sync");
    const p = f.around("push", () => push.shut);
    expect(f.now()).toBe("push");
    expect(closingHealth(f)).toEqual({
      finishing: "push",
      line: "Finishing a push to GitHub; Forerunner quits when it is done.",
      quitNow:
        "Quitting now stops the push: your work stays on this computer, and your next Start pushes it.",
    });
    push.open();
    await p;
    expect(f.now()).toBe("sync");
    sync.open();
    await s;
    expect(f.now()).toBeNull();
    expect(closingHealth(f)).toEqual({ finishing: null, line: null, quitNow: null });
  });

  it("settles once nothing runs, waiting for work that began meanwhile, and counts a failed push down", async () => {
    const f = createFinishing();
    await f.settled();
    const first = gate();
    const second = gate();
    let settled = false;
    const failing = f.around("push", async () => {
      await first.shut;
      throw new Error("push refused");
    });
    const done = f.settled().then(() => {
      settled = true;
    });
    const later = f.around("sync", () => second.shut);
    first.open();
    await expect(failing).rejects.toThrow("push refused");
    expect(f.now()).toBe("sync");
    expect(settled).toBe(false);
    second.open();
    await later;
    await done;
    expect(settled).toBe(true);
  });

  // fixup-w8j-quit-wait: an approvals sync under way is held with no word of its own; what it
  // does with GitHub counts (`around`) and is named while it runs.
  it("holds work with no word: settled waits for it, now() never names it, and its GitHub step is named while it runs", async () => {
    const f = createFinishing();
    const local = gate();
    const github = gate();
    let settled = false;
    const held = f.holding(async () => {
      await local.shut;
      return f.around("sync", () => github.shut);
    });
    const done = f.settled().then(() => {
      settled = true;
    });
    expect(f.now()).toBeNull();
    expect(closingHealth(f)).toEqual({ finishing: null, line: null, quitNow: null });
    local.open();
    await new Promise((r) => setTimeout(r, 0));
    expect(f.now()).toBe("sync");
    expect(settled).toBe(false);
    github.open();
    await held;
    await done;
    expect(settled).toBe(true);
    expect(f.now()).toBeNull();
  });

  it("with heldAtMostMs, gives up on held work after the limit but still waits for counted work", async () => {
    const f = createFinishing();
    const local = gate();
    const push = gate();
    const held = f.holding(() => local.shut);
    let settled = false;
    const startedAt = Date.now();
    await f.settled({ heldAtMostMs: 50 }).then(() => {
      settled = true;
    });
    expect(settled).toBe(true);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(45);
    // Counted work is waited for however long, held work beside it or not.
    const pushing = f.around("push", () => push.shut);
    let second = false;
    const done = f.settled({ heldAtMostMs: 0 }).then(() => {
      second = true;
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(second).toBe(false);
    push.open();
    await pushing;
    await done;
    expect(second).toBe(true);
    local.open();
    await held;
  });

  it("is closing only once Quit began", () => {
    const f = createFinishing();
    expect(f.closing).toBe(false);
    f.beginClosing();
    expect(f.closing).toBe(true);
  });

  it("says one sentence each, with no ids or codes (design section 5)", () => {
    for (const line of [...Object.values(FINISHING_LINE), ...Object.values(QUIT_NOW_LINE)]) {
      expect(line).toMatch(/^[A-Z][^.]*\.$/);
    }
  });
});
