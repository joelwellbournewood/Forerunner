import { describe, expect, it } from "vitest";
import { decisionRecordDay } from "../src/daemon/decision-views.ts";

// live-early fixup 3 (R2): a decision record's day is the day it names, never its file's time.
// The person-facing cases (recall, recall_open, the documents, the Overview's order) are in
// apps/ui/test/real-daemon-chat-truth.test.ts; these are the ways a record names its day.
describe("decisionRecordDay: the day a decision record names", () => {
  it.each([
    ["2026-10-21-hosting.md", "# Hosting\n", "2026-10-21"],
    ["2026-10-21.md", "# Hosting\n", "2026-10-21"],
    // The name's day wins over a Date line.
    ["2026-10-21-hosting.md", "# Hosting\n\nDate: 2026-11-02\n", "2026-10-21"],
    ["0001-stack.md", "# 0001 — Stack\n\nDate: 2026-10-19\nStatus: accepted\n", "2026-10-19"],
    ["0002-fonts.md", "# Fonts\n\n- Date: 2026-10-28\n- Status: accepted\n", "2026-10-28"],
    ["0003-fonts.md", "# Fonts\n\n**Date:** 2026-10-29\n", "2026-10-29"],
    ["0004-fonts.md", "# Fonts\n\n**Date**: 2026-10-30\n", "2026-10-30"],
    ["0005-fonts.md", "# Fonts\n\ndate: 2026-10-31\n", "2026-10-31"],
  ])("%s with %j: %s", (name, head, day) => {
    expect(decisionRecordDay(name, head)).toBe(day);
  });

  it.each([
    // Neither a day in the name nor a Date line: no day (before, the file's time).
    ["0003-colours.md", "# Colours\n\nThe logo stays dark blue.\n"],
    // A day that does not exist is no day.
    ["2026-02-30-hosting.md", "# Hosting\n"],
    ["0006-fonts.md", "# Fonts\n\nDate: 2026-13-01\n"],
    // A number that only looks like a day, and a date inside a sentence, are not its day.
    ["20261021-hosting.md", "# Hosting\n"],
    ["0007-fonts.md", "# Fonts\n\nWe changed this on 2026-10-21 after the Date: was set.\n"],
  ])("%s with %j: none", (name, head) => {
    expect(decisionRecordDay(name, head)).toBeNull();
  });
});
