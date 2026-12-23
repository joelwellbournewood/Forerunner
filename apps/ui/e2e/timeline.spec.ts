import { expect, type Page, test } from "@playwright/test";
import type { ProjectTimelineView } from "../src/api/client.ts";
import { daemonUrl, resetDaemon } from "./helpers.ts";

/**
 * The Timeline tab in a real browser (ADR 0129, W3b): what jsdom cannot measure. The map keeps
 * its days in sight while it scrolls, nothing done stands right of Now, nothing planned left of
 * it, the text can be read in both colour schemes, and a phone's width needs no sideways scroll.
 */
test.beforeEach(async ({ request }) => resetDaemon(request));

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 18, 14, 24);
const iso = (ms: number) => new Date(ms).toISOString();

/** A project of ten weeks: 6 stages, 60 tasks and 600 entries. */
function long(): ProjectTimelineView {
  const stages = Array.from({ length: 6 }, (_, s) => ({
    id: `s${s}`,
    name: s === 2 ? "Ordering, with a long name that has to break over lines" : `Stage ${s + 1}`,
    targetDate: s === 5 ? "2027-01-15" : null,
    closed: false,
    done: s < 4 ? 10 : 0,
    total: 10,
    costUsdMicro: s < 4 ? 1_250_000 : 0,
  }));
  const tasks = Array.from({ length: 60 }, (_, i) => {
    const from = NOW - (45 - i) * 1.6 * DAY;
    const look = i < 40 ? "done" : i === 40 ? "waiting" : i === 41 ? "running" : "plain";
    const begun = i <= 41;
    return {
      id: `t${i}`,
      title: `Task ${i + 1}: a page of the shop`,
      stageId: `s${Math.floor(i / 10)}`,
      status: look === "done" ? "Done" : look === "plain" ? "Ready" : "Being worked on now",
      look,
      spans: begun
        ? [
            { from: iso(from), to: iso(from + 1_200_000), look: "bad" },
            { from: iso(from + 1_300_000), to: i < 40 ? iso(from + 5_000_000) : null, look },
          ]
        : [],
      order: begun ? null : i - 41,
      costUsdMicro: begun ? 125_000 : 0,
    };
  });
  const kinds = ["work", "decisions", "questions", "changes", "sessions"] as const;
  const looks = ["done", "decision", "waiting", "plain", "running", "bad"] as const;
  const entries = Array.from({ length: 600 }, (_, i) => ({
    id: `e${i}`,
    at: iso(NOW - i * 0.11 * DAY),
    dayOnly: false,
    kind: kinds[i % 5],
    look: looks[i % 6],
    text: `Entry ${i}: The critic sent "Task ${(i % 42) + 1}: a page of the shop" back: the prices lost their last zero`,
    who: "the critic",
    taskId: `t${i % 42}`,
    sessionId: null,
    costUsdMicro: i % 5 === 4 ? 90_000 : 0,
    link: null,
  }));
  return {
    projectId: "proj_atlas",
    projectName: "Bookshop",
    now: iso(NOW),
    spentUsdMicro: 5_250_000,
    stages,
    tasks,
    entries,
    wholeSince: null,
  } as ProjectTimelineView;
}

async function openLong(page: Page): Promise<void> {
  const daemon = new URL(daemonUrl());
  await page.route(
    (url) => url.host === daemon.host && url.pathname === "/projects/proj_atlas/timeline",
    (route) => route.fulfill({ json: long(), headers: { "access-control-allow-origin": "*" } }),
  );
  await page.goto("/projects/proj_atlas/timeline");
  await expect(page.getByTestId("timeline-map")).toBeVisible();
}

const boxes = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((all) =>
    all.map((e) => {
      const r = e.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width, planned: e.getAttribute("data-look") };
    }),
  );

for (const width of [1280, 375]) {
  test(`a long project at ${width} px: no sideways scroll, days in sight, Now between done and planned`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openLong(page);
    // The stage where something goes on is open; opening the last one shows planned work too.
    await expect(page.getByTestId("timeline-task")).toHaveCount(10);
    await page.locator('[data-stage-id="s5"] button').first().click();
    await expect(page.getByTestId("timeline-task")).toHaveCount(20);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(0);
    const now = (await page.getByText("Now", { exact: true }).boundingBox()) as {
      x: number;
      width: number;
    };
    const line = now.x + now.width / 2;
    const bars = await boxes(page, "[data-testid=timeline-bar]");
    expect(bars.length).toBeGreaterThan(80);
    for (const b of bars) {
      expect(b.width).toBeGreaterThanOrEqual(3);
      if (b.planned === "planned") expect(b.left).toBeGreaterThanOrEqual(line);
      else expect(b.right).toBeLessThanOrEqual(line + 1.5);
    }
    // The days' names stand beside each other and beside Now, never over one another.
    const names = (await boxes(page, "[data-testid=timeline-day]")).filter((b) => b.width > 0);
    expect(names.length).toBeGreaterThanOrEqual(2);
    for (const [i, n] of names.entries()) expect(n.right).toBeLessThan(names[i + 1]?.left ?? now.x);
    // The map scrolls in its own box, its days stay, and the story is on the same page.
    const map = page.getByTestId("timeline-map");
    const top = (await map.boundingBox())?.y ?? 0;
    await map.evaluate((e) => e.scrollTo(0, e.scrollHeight));
    const label = (await page.getByText("Now", { exact: true }).boundingBox())?.y ?? -1;
    expect(label).toBeGreaterThanOrEqual(top);
    expect(label).toBeLessThan(top + 40);
    expect((await map.boundingBox())?.height ?? 9999).toBeLessThanOrEqual(900 * 0.55 + 2);
  });
}

test("a task chosen low in the map brings its story into sight; 600 entries stay quick", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await openLong(page);
  const row = page.locator('[data-task-id="t47"] button').first();
  await row.scrollIntoViewIfNeeded();
  const before = Date.now();
  await row.click();
  const heading = page.getByRole("heading", { name: "Task 48: a page of the shop" });
  await expect(heading).toBeInViewport();
  await expect(page.getByTestId("timeline-none")).toContainText("number 6 in the order");
  // The slowest computer here takes a fraction of this; a tab that renders everything does not.
  expect(Date.now() - before).toBeLessThan(3_000);
});

for (const scheme of ["light", "dark"] as const) {
  test(`every word on the map and in the story can be read (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1280, height: 900 });
    await openLong(page);
    await page.locator('[data-task-id="t41"] button').first().click();
    const read = await page.getByTestId("timeline").evaluate((root) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext("2d", { willReadFrequently: true }) as CanvasRenderingContext2D;
      const rgba = (css: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        return [...ctx.getImageData(0, 0, 1, 1).data] as [number, number, number, number];
      };
      const lum = ([r, g, b]: number[]) => {
        const f = (v = 0) => {
          const c = v / 255;
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const behind = (e: Element | null): number[] => {
        for (let n = e; n; n = n.parentElement) {
          const c = rgba(getComputedStyle(n).backgroundColor);
          if (c[3] === 255) return c;
        }
        return rgba(
          getComputedStyle(document.documentElement).colorScheme === "dark" ? "#000" : "#fff",
        );
      };
      const out: string[] = [];
      let seen = 0;
      for (const e of root.querySelectorAll("*")) {
        const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim());
        if (!own || e.closest("[aria-hidden=true]") || !e.getClientRects().length) continue;
        seen++;
        const a = lum(rgba(getComputedStyle(e).color));
        const b = lum(behind(e));
        const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (ratio < 4.5) out.push(`${ratio.toFixed(2)} ${e.textContent?.slice(0, 40)}`);
      }
      return { out, seen };
    });
    expect(read.out).toEqual([]);
    expect(read.seen).toBeGreaterThan(60);
  });
}
