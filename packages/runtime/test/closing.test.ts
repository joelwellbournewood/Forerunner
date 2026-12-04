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
