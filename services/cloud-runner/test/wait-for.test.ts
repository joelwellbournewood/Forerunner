import { afterEach, describe, expect, it, vi } from "vitest";
import { waitFor } from "./helpers.ts";

/**
 * w8i-redo-tests, wave 8 (W8i-rw-runnerwait; area 5's review): runner.test.ts's case at 1.25 and
 * its neighbours waited for a completed session with waitFor's 5 s default and failed on a slow
 * Windows runner with "waitFor: nothing after 5000 ms", which named nothing it saw. The round's
 * rule for a wait on real work: at least 10 s, and a message that names the state it last saw.
 * The clock here is vitest's fake one, so the case takes no real time.
 */
describe("w8i-redo-tests, wave 8: the cloud runner tests' waitFor (W8i-rw-runnerwait)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("by default it waits 10 s, then fails naming the state it last saw", async () => {
    vi.useFakeTimers();
    let state = "sessions: none";
    const wait = waitFor(async () => undefined, { saw: () => state });
    const outcome = wait.then(
      () => "resolved",
      (e: Error) => e.message,
    );
    await vi.advanceTimersByTimeAsync(5_500);
    state = "sessions: running";
    await vi.advanceTimersByTimeAsync(4_000);
    let settled = false;
    void outcome.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await outcome).toBe("waitFor: nothing after 10000 ms; last seen: sessions: running");
  });

  it("a value ends the wait; an explicit limit still holds (the kill case's 2 s)", async () => {
    vi.useFakeTimers();
    let n = 0;
    const found = waitFor(async () => (++n >= 3 ? "done" : undefined));
    await vi.advanceTimersByTimeAsync(100);
    expect(await found).toBe("done");
    const short = waitFor(async () => undefined, 2_000).then(
      () => "resolved",
      (e: Error) => e.message,
    );
    await vi.advanceTimersByTimeAsync(2_100);
    expect(await short).toBe("waitFor: nothing after 2000 ms; last seen: nothing named");
  });
});
