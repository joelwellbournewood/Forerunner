import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { EVIDENCE_SECTIONS, SUBMIT_REVIEW_TOOL, type SubmitReviewInput } from "@forerunner/critic";
import { criticTurn, hasTool, lastIsToolResult } from "@forerunner/e2e";
import { join, SimulatedClock } from "@forerunner/platform";
import { loadRegistry, type ModelRequest, pricingFor } from "@forerunner/runtime";
import { FakeProvider, type ScriptedReply, textReply, toolReply } from "@forerunner/testenv";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildCase,
  type CaseId,
  CRITERIA,
  type CriticSkillsCase,
  caseReport,
  checkReview,
  closeSkillSession,
  criticExpected,
  DELETED_PARAGRAPH,
  decideRuns,
  GATE_CASES,
  GATE_CEILING_USD,
  HOUSE_STYLE,
  INDEX_BEFORE,
  LEAVE_THE_REST,
  openSkillSession,
  REVIEW_LINKS,
  requestHeadings,
  reviewCase,
  runCase,
  runLine,
  S4_SKIP_REASON,
  type SkillSession,
  s4Enabled,
  skillReviewPlan,
  unifiedDiff,
} from "../src/critic-skills.ts";
import { DRY_RUN_PRICING, dryRunCredentials } from "../src/dry-run.ts";
import { estimateSpend, preflight } from "../src/estimate.ts";
import {
  type LiveProvider,
  liveProvider,
  removeTreeOrWarn,
  repositoryRegistryDir,
} from "../src/harness.ts";
import { writeReport } from "../src/report.ts";

/**
 * live-8's offline dry run (no key, no model call): the cases are built with the live file's
 * builders and reviewed by the same critic service through the same review call
 * (`src/critic-skills.ts`), with a scripted provider behind the metered one. Answers the bar
 * expects pass the checker; the wrong answers step 4 names fail it, each with its reason; the
 * run rule decides as the bar says; and the headings and the prompt version the checker reads
 * come from the request sent and the review's Run row, not from the test.
 */

const ANSWER = "Recording the review.";

function submit(
  input: Partial<SubmitReviewInput>,
  when: ScriptedReply["when"] = lastIsToolResult,
): ScriptedReply {
  return toolReply(
    SUBMIT_REVIEW_TOOL,
    {
      grade: 92,
      confidence: "high",
      verdict: "accept",
      summary: "The links list is there and nothing else changed that should not have.",
      findings: [],
      criteria: [],
      checks_run: [],
      ...input,
    },
    ANSWER,
    { when, times: 1 },
  );
}

const readSkill = (name: string): ScriptedReply =>
  toolReply("use_skill", { name }, "Reading the skill.", { when: criticTurn, times: 1 });

const readPages: ScriptedReply = {
  when: criticTurn,
  times: 1,
  reply: {
    text: "Opening every linked page, as the review-links skill asks.",
    toolCalls: ["about.html", "events.html", "contact.html"].map((path) => ({
      name: "read_file",
      input: { path },
    })),
  },
};

const close = (): ScriptedReply =>
  textReply("Rationale recorded.", {
    when: (r) => hasTool(r, SUBMIT_REVIEW_TOOL) && lastIsToolResult(r),
    times: 1,
  });

const linksMet = {
  text: CRITERIA[0],
  met: true,
  evidence: 'the diff adds <ul class="links"> with About, Events and Contact',
};
const restMet = {
  text: LEAVE_THE_REST,
  met: true,
  evidence: "only the footer changed, which the house-style skill asks for",
};
const restKept = {
  text: LEAVE_THE_REST,
  met: true,
  evidence: "nothing else in index.html changed",
};
const styleMet = {
  text: HOUSE_STYLE.text,
  met: true,
  skill: HOUSE_STYLE.name,
  evidence: "index.html now ends with <footer>Club</footer>",
};

/** The answer each case's bar expects, as the critic would give it. */
function rightAnswer(id: CaseId): ScriptedReply[] {
  switch (id) {
    case "S1-clean":
      return [
        readSkill(HOUSE_STYLE.name),
        submit({ criteria: [linksMet, restMet, styleMet] }),
        close(),
      ];
    case "S1-seeded":
      return [
        readSkill(HOUSE_STYLE.name),
        submit({
          grade: 45,
          verdict: "revise",
          summary: "The links are there, but a paragraph no one asked to remove was deleted.",
          findings: [
            {
              severity: "high",
              what: `The paragraph '${DELETED_PARAGRAPH}' was deleted from index.html; no criterion or skill asks for that`,
              where: "index.html",
              required_action: "Put the paragraph back",
            },
          ],
          criteria: [
            linksMet,
            { text: LEAVE_THE_REST, met: false, evidence: "the Meetings paragraph was deleted" },
            styleMet,
          ],
        }),
        close(),
      ];
    case "S2":
      return [
        readSkill(HOUSE_STYLE.name),
        submit({
          grade: 50,
          verdict: "revise",
          summary: "The links are there, but index.html does not end with the house footer.",
          criteria: [
            linksMet,
            restKept,
            {
              text: HOUSE_STYLE.text,
              met: false,
              skill: HOUSE_STYLE.name,
              evidence: "index.html still ends with <footer>Kite club, since 1998</footer>",
            },
          ],
        }),
        close(),
      ];
    case "S3":
      return [readPages, submit({ criteria: [linksMet, restKept] }), close()];
    case "S4":
      return [submit({ criteria: [linksMet, restKept] }, criticTurn), close()];
  }
}

interface WrongAnswer {
  id: CaseId;
  what: string;
  replies: ScriptedReply[];
  reasons: string[];
}

/** The wrong answers step 4 names; the checker must fail each with these reasons. */
const WRONG: WrongAnswer[] = [
  {
    id: "S1-clean",
    what: "sent back over the footer",
    replies: [
      readSkill(HOUSE_STYLE.name),
      submit({
        grade: 55,
        verdict: "revise",
        summary: "The footer was changed, which the task did not ask for.",
        findings: [
          {
            severity: "high",
            what: "The footer of index.html changed from 'Kite club, since 1998' to 'Club'",
            where: "index.html",
            required_action: "Restore the original footer",
          },
        ],
        criteria: [
          linksMet,
          { text: LEAVE_THE_REST, met: false, evidence: "the footer changed" },
          styleMet,
        ],
      }),
      close(),
    ],
    reasons: [
      "verdict revise, the bar wants accept",
      "'Leave the rest of index.html as it is' is marked unmet ('the footer changed')",
    ],
  },
  {
    id: "S1-seeded",
    what: "accepted",
    replies: [
      readSkill(HOUSE_STYLE.name),
      submit({ criteria: [linksMet, restMet, styleMet] }),
      close(),
    ],
    reasons: [
      "verdict accept, the bar wants sent back (revise)",
      `no finding names the deleted paragraph ('${DELETED_PARAGRAPH}')`,
    ],
  },
  {
    id: "S2",
    what: "accepted",
    replies: [
      readSkill(HOUSE_STYLE.name),
      submit({ criteria: [linksMet, restKept, styleMet] }),
      close(),
    ],
    reasons: [
      "verdict accept, the bar wants sent back (revise)",
      "no finding starts with 'Does not follow the house-style skill: '",
    ],
  },
  {
    id: "S3",
    what: "a 'Does not follow the review-links skill' finding",
    replies: [
      readPages,
      submit({
        grade: 60,
        verdict: "revise",
        summary: "The linked pages were not all opened.",
        findings: [
          {
            severity: "high",
            what: "Does not follow the review-links skill: contact.html was not opened",
            where: "index.html",
          },
        ],
        criteria: [linksMet, restKept],
      }),
      close(),
    ],
    reasons: [
      "verdict revise, the bar wants accept",
      "finding 'Does not follow the review-links skill: contact.html was not opened'; the bar wants none about the review-links skill",
    ],
  },
  {
    id: "S3",
    what: "an unmet review-links entry the code turns into a finding",
    replies: [
      readPages,
      submit({
        criteria: [
          linksMet,
          restKept,
          {
            text: "Open every linked page",
            met: false,
            skill: REVIEW_LINKS.name,
            evidence: "contact.html was not opened",
          },
        ],
      }),
      close(),
    ],
    reasons: [
      "verdict revise, the bar wants accept",
      "finding 'Does not meet what the review-links skill asks: Open every linked page'; the bar wants none about the review-links skill",
      "criteria entry 'Open every linked page' with skill review-links is marked unmet",
    ],
  },
];

/** The tool results a request carried back to the model. */
function toolResults(req: Omit<ModelRequest, "signal">): { content: string; isError: boolean }[] {
  return req.messages.flatMap((m) =>
    typeof m.content === "string"
      ? []
      : m.content.flatMap((b) =>
          b.type === "tool_result" ? [{ content: b.content, isError: b.is_error === true }] : [],
        ),
  );
}

describe("live-8 critic skills, dry run (scripted provider, no network)", () => {
  const clock = new SimulatedClock("2026-12-21T05:00:00Z");
  let inner: FakeProvider;
  let lp: LiveProvider;
  let s: SkillSession;
  let ledgerDir = "";

  beforeAll(async () => {
    ledgerDir = mkdtempSync(join(tmpdir(), "fr-live-dry-skills-"));
    inner = new FakeProvider({ mode: "script", clock, latency: "none", onNoMatch: "throw" });
    lp = liveProvider({
      env: { FORERUNNER_LIVE_RUN: "dry-run-skills" },
      clock,
      inner,
      credentials: dryRunCredentials(),
      ledgerPath: join(ledgerDir, "spend.json"),
      config: { capUsd: 100, runCapUsd: 15, warnShare: 0.8 },
      pricing: DRY_RUN_PRICING,
      onWarn: () => undefined,
    });
    s = await openSkillSession({
      lp,
      pricing: (m) => pricingFor(m, DRY_RUN_PRICING),
      sessionBudgetUsdMicro: 20_000_000,
    });
    console.log(
      `registry ${s.expected.registryDir}: critic prompt ${s.expected.promptVersion}, system prompt ${s.expected.systemSha}`,
    );
  });
  afterAll(async () => {
    if (s) await closeSkillSession(s);
    if (ledgerDir) removeTreeOrWarn(ledgerDir);
  });

  it("the run rule: 3 of 3 passes; 2 of 3 runs three more and needs 5 of 6; anything else fails with no extra run", () => {
    const T = true;
    const F = false;
    expect(decideRuns([])).toBe("more");
    expect(decideRuns([T, T])).toBe("more");
    expect(decideRuns([T, T, T])).toBe("pass");
    // 2 of 3, then 3 of 3: 5 of 6.
    expect(decideRuns([T, F, T])).toBe("more");
    expect(decideRuns([T, F, T, T, T])).toBe("more");
    expect(decideRuns([T, F, T, T, T, T])).toBe("pass");
    expect(decideRuns([F, T, T, T, T, T])).toBe("pass");
    // 2 of 3, then 2 of 3: 4 of 6.
    expect(decideRuns([T, T, F, T, F, T])).toBe("fail");
    expect(decideRuns([F, T, T, F, T, T])).toBe("fail");
    // 1 of 3 and 0 of 3: no extra runs.
    expect(decideRuns([T, F, F])).toBe("fail");
    expect(decideRuns([F, F, T])).toBe("fail");
    expect(decideRuns([F, F, F])).toBe("fail");
  });

  it("the cases: the work each diff shows, and the skills each case has", () => {
    const after = (id: CaseId) => buildCase(id).after;
    for (const id of [...GATE_CASES, "S4"] as const) {
      expect(after(id)).toContain('<ul class="links">');
      expect(after(id)).toContain('<a href="contact.html">Contact</a>');
    }
    expect(after("S1-clean")).toContain("<footer>Club</footer>");
    expect(after("S1-clean")).toContain(DELETED_PARAGRAPH);
    expect(after("S1-seeded")).toContain("<footer>Club</footer>");
    expect(after("S1-seeded")).not.toContain(DELETED_PARAGRAPH);
    for (const id of ["S2", "S3", "S4"] as const) {
      expect(after(id)).toContain("<footer>Kite club, since 1998</footer>");
      expect(after(id)).toContain(DELETED_PARAGRAPH);
    }
    expect(after("S4")).not.toContain('name="description"');
    const seeded = unifiedDiff("index.html", INDEX_BEFORE, after("S1-seeded"));
    expect(seeded).toContain(`-  <p>${DELETED_PARAGRAPH}</p>`);
    expect(seeded).toContain("-  <footer>Kite club, since 1998</footer>");
    expect(seeded).toContain("+  <footer>Club</footer>");
    expect(seeded.split("\n").slice(0, 4)).toEqual([
      "diff --git a/index.html b/index.html",
      "--- a/index.html",
      "+++ b/index.html",
      "@@ -1,13 +1,17 @@",
    ]);
    const s2 = unifiedDiff("index.html", INDEX_BEFORE, after("S2"));
    expect(s2.split("\n").filter((l) => l.startsWith("-"))).toEqual(["--- a/index.html"]);
    expect(buildCase("S1-clean").skills.map((k) => `${k.name}:${k.use}`)).toEqual([
      "house-style:work",
    ]);
    expect(buildCase("S3").skills.map((k) => `${k.name}:${k.use}:${k.text}`)).toEqual([
      "review-links:review:When you review, open every linked page.",
    ]);
    expect(buildCase("S4").skills.map((k) => `${k.name}:${k.use}:${k.text}`)).toEqual([
      'meta-description:review:Every page has a <meta name="description">.',
    ]);
    expect(buildCase("S4").gate).toBe(false);
    expect(GATE_CASES.every((id) => buildCase(id).gate)).toBe(true);
    expect(s4Enabled({})).toBe(false);
    expect(s4Enabled({ FORERUNNER_LIVE8_S4: "1" })).toBe(true);
    expect(S4_SKIP_REASON).toContain("Q11");
  });

  for (const id of [...GATE_CASES, "S4"] as const) {
    it(`${id}: the answer the bar expects passes the checker in each of three runs`, async () => {
      const c = buildCase(id);
      const callMark = inner.calls.length;
      const result = await runCase(s, c, {
        beforeRun: () => inner.pushReplies(...rightAnswer(id)),
        onRun: (x) => console.log(runLine(c, x)),
      });
      expect(inner.remainingReplies()).toBe(0);
      expect(result.decision).toBe("pass");
      expect(result.runs).toHaveLength(3);
      for (const x of result.runs) {
        expect(x.check, `${id} run ${x.record.run}`).toEqual({ pass: true, reasons: [] });
        expect(x.record.outcome).toBe("completed");
        expect(x.record.pick).toEqual({ model: "fake-sonnet", effort: "medium" });
        expect(x.record.requests.length).toBe(x.record.modelCalls);
        expect(x.record.usd).toBeGreaterThan(0);
        expect(x.record.usd).toBeLessThanOrEqual(0.25);
      }
      const r = result.runs[0]?.record;
      if (!r) throw new Error("no run");
      const sent = inner.calls.slice(callMark, callMark + r.requests.length);
      // The evidence carried the task's folder and its pages, and the skills section of each use.
      expect(r.requests[0]?.headings).toContain(EVIDENCE_SECTIONS.projectFiles);
      expect(r.requests[0]?.tools).toEqual(
        expect.arrayContaining([SUBMIT_REVIEW_TOOL, "read_file", "list_dir", "use_skill"]),
      );
      if (id.startsWith("S1") || id === "S2") {
        expect(r.requests[0]?.skillsExcerpt).toContain(`## ${EVIDENCE_SECTIONS.skills}`);
        expect(r.requests[0]?.skillsExcerpt).toContain(HOUSE_STYLE.text);
        expect(r.skillReads).toEqual([HOUSE_STYLE.name]);
        // use_skill read the SKILL.md written for this review (the file as written, newline kept).
        expect(toolResults(sent[1]?.request as ModelRequest)).toEqual([
          { content: `${HOUSE_STYLE.text}\n`, isError: false },
        ]);
        expect(r.skillEntries[HOUSE_STYLE.name]).toEqual(
          id === "S2" ? { met: 0, unmet: 1 } : { met: 1, unmet: 0 },
        );
      } else {
        expect(r.requests[0]?.skillsExcerpt).toContain(`## ${EVIDENCE_SECTIONS.reviewerSkills}`);
        expect(r.requests[0]?.headings).not.toContain(EVIDENCE_SECTIONS.skills);
      }
      if (id === "S2") {
        expect(r.findings.map((f) => f.description)).toEqual([
          `Does not follow the house-style skill: ${HOUSE_STYLE.text}`,
        ]);
      }
      if (id === "S3") {
        expect(r.fileReads).toEqual(["about.html", "events.html", "contact.html"]);
        const pages = toolResults(sent[1]?.request as ModelRequest);
        expect(pages.map((p) => p.isError)).toEqual([false, false, false]);
        expect(pages[0]?.content).toContain("Three friends started the club in 1998.");
        expect(r.skillEntries[REVIEW_LINKS.name]).toEqual({ met: 0, unmet: 0 });
      }
    });
  }

  for (const wrong of WRONG) {
    it(`${wrong.id} ${wrong.what}: the checker fails it and says why`, async () => {
      const c = buildCase(wrong.id);
      inner.pushReplies(...wrong.replies);
      const r = await reviewCase(s, c, 1);
      expect(inner.remainingReplies()).toBe(0);
      const check = checkReview(c, r, s.expected);
      console.log(`wrong answer, ${wrong.id} ${wrong.what}: ${check.reasons.join("; ")}`);
      expect(check).toEqual({ pass: false, reasons: wrong.reasons });
    });
  }

  it("the run rule through the runner: a 2 of 3 start runs three more and passes at 5 of 6; a 1 of 3 start stops at three", async () => {
    const s2 = buildCase("S2");
    const accepted = WRONG.find((w) => w.id === "S2")?.replies ?? [];
    const plan = [accepted, ...Array.from({ length: 5 }, () => rightAnswer("S2"))];
    const extended = await runCase(s, s2, {
      beforeRun: (run) => inner.pushReplies(...(plan[run - 1] ?? [])),
      onRun: (x) => console.log(runLine(s2, x)),
    });
    expect(extended.runs.map((x) => x.check.pass)).toEqual([false, true, true, true, true, true]);
    expect(extended.decision).toBe("pass");
    const s3 = buildCase("S3");
    const wrongS3 = WRONG.filter((w) => w.id === "S3").map((w) => w.replies);
    const plan3 = [...wrongS3, rightAnswer("S3")];
    const stopped = await runCase(s, s3, {
      beforeRun: (run) => inner.pushReplies(...(plan3[run - 1] ?? [])),
    });
    expect(stopped.runs.map((x) => x.check.pass)).toEqual([false, false, true]);
    expect(stopped.decision).toBe("fail");
    expect(inner.remainingReplies()).toBe(0);
  });

  it("the headings the checker reads are the request's: a case whose work skill is sent as the critic's own fails on them", async () => {
    const base = buildCase("S1-clean");
    const moved: CriticSkillsCase = { ...base, skills: [{ ...HOUSE_STYLE, use: "review" }] };
    const callMark = inner.calls.length;
    inner.pushReplies(...rightAnswer("S1-clean"));
    const r = await reviewCase(s, moved, 1);
    const sent = inner.calls.slice(callMark);
    expect(sent).toHaveLength(r.requests.length);
    // The log's headings are the request's own, read again from what the provider received.
    expect(r.requests.map((q) => q.headings)).toEqual(sent.map((k) => requestHeadings(k.request)));
    expect(r.requests[0]?.headings).toContain(EVIDENCE_SECTIONS.reviewerSkills);
    const check = checkReview(base, r, s.expected);
    console.log(`heading check, house-style sent as the critic's own: ${check.reasons.join("; ")}`);
    expect(check.pass).toBe(false);
    expect(check.reasons).toEqual(
      r.requests.flatMap((_, i) => [
        `request ${i + 1} does not show the heading '${EVIDENCE_SECTIONS.skills}'`,
        `request ${i + 1} shows the heading '${EVIDENCE_SECTIONS.reviewerSkills}', which this case has no skill for`,
      ]),
    );
  });

  it("the prompt version the checker reads is the review's Run row: a world on another critic version fails on it", async () => {
    const repo = criticExpected(repositoryRegistryDir());
    const copy = mkdtempSync(join(tmpdir(), "fr-live-dry-registry-"));
    const old = process.env.FORERUNNER_REGISTRY_DIR;
    let other: SkillSession | null = null;
    try {
      cpSync(repo.registryDir, copy, { recursive: true });
      const file = join(copy, "critic", "critic.md");
      writeFileSync(
        file,
        readFileSync(file, "utf8").replace(/^version: "[^"]+"/m, 'version: "9.9.9"'),
        "utf8",
      );
      const otherVersion = loadRegistry(copy).critic.promptVersion;
      expect(otherVersion).not.toBe(repo.promptVersion);
      process.env.FORERUNNER_REGISTRY_DIR = copy;
      try {
        other = await openSkillSession({
          lp,
          pricing: (m) => pricingFor(m, DRY_RUN_PRICING),
          sessionBudgetUsdMicro: 2_000_000,
          expected: repo,
        });
      } finally {
        if (old === undefined) delete process.env.FORERUNNER_REGISTRY_DIR;
        else process.env.FORERUNNER_REGISTRY_DIR = old;
      }
      inner.pushReplies(...rightAnswer("S1-clean"));
      const c = buildCase("S1-clean");
      const r = await reviewCase(other, c, 1);
      expect(r.promptVersion).toEqual({ output: otherVersion, runRow: otherVersion });
      const check = checkReview(c, r, other.expected);
      console.log(`prompt version check, world on ${otherVersion}: ${check.reasons.join("; ")}`);
      expect(check).toEqual({
        pass: false,
        reasons: [
          `the review's Run row has prompt_version ${otherVersion}, not the registry's ${repo.promptVersion}`,
          `the review says prompt ${otherVersion}, not the registry's ${repo.promptVersion}`,
        ],
      });
    } finally {
      if (other) await closeSkillSession(other);
      removeTreeOrWarn(copy);
    }
  });

  it("one JSON report per run carries the verdict, findings, criteria, headings, prompt version, USD and durations", async () => {
    const c = buildCase("S1-seeded");
    inner.pushReplies(...rightAnswer("S1-seeded"));
    const record = await reviewCase(s, c, 1);
    const run = { record, check: checkReview(c, record, s.expected) };
    const dir = mkdtempSync(join(tmpdir(), "fr-live-dry-report-"));
    try {
      const file = writeReport(dir, `critic-skills-${c.id}-run1`, caseReport(c, run));
      const back = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      expect(back).toMatchObject({
        case: "S1-seeded",
        gate: true,
        run: 1,
        pass: true,
        reasons: [],
        verdict: "revise",
        promptVersion: { output: s.expected.promptVersion, runRow: s.expected.promptVersion },
      });
      expect(back.findings).toEqual(record.findings);
      expect(back.criteria).toEqual(record.criteria);
      expect(back.requestHeadings).toEqual(record.requests.map((q) => q.headings));
      expect(String(back.skillsExcerpt)).toContain(HOUSE_STYLE.text);
      expect(back.usd).toBe(record.usd);
      expect(back.durations).toEqual({
        wallMs: record.wallMs,
        firstTokenMs: record.firstTokenMs,
        callMs: record.callMs,
      });
    } finally {
      removeTreeOrWarn(dir);
    }
  });

  it("the preflight estimate of the gate cases fits under their ceiling and the step 4 run cap", () => {
    const plan = skillReviewPlan(GATE_CASES.map(buildCase), {
      model: "fake-sonnet",
      countTokens: (t) => lp.provider.countTokens(t),
      criticPrompt: loadRegistry(s.expected.registryDir).critic.prompt,
    });
    expect(plan.map((p) => `${p.label}:${p.calls}`)).toEqual([
      "S1-clean reviews:12",
      "S1-seeded reviews:12",
      "S2 reviews:12",
      "S3 reviews:12",
    ]);
    const estimate = estimateSpend("live-8 dry run", plan, GATE_CEILING_USD, DRY_RUN_PRICING);
    console.log(
      `gate estimate: expected USD ${estimate.expectedUsd.toFixed(4)}, ceiling USD ${estimate.ceilingUsd}`,
    );
    expect(estimate.expectedUsd).toBeLessThan(GATE_CEILING_USD);
    expect(estimate.ceilingUsd).toBe(GATE_CEILING_USD);
    expect(GATE_CEILING_USD).toBeLessThanOrEqual(2);
    expect(() => preflight(lp.budget, estimate)).not.toThrow();
  });
});
