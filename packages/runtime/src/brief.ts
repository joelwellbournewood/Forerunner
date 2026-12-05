import { ForerunnerError } from "@forerunner/platform";
import { z } from "zod";
import { isSkillName } from "./skills/name.ts";

/**
 * skills-run (SK-3, ADR 0124): a skill the run may read, as its brief lists it. The name follows
 * the skill name rule (no path, no space); the description is the skill's own one line, data the
 * model reads to choose, never an instruction of the runtime.
 */
export const BriefSkillSchema = z.object({
  name: z.string().refine(isSkillName, "a skill name is lowercase letters, digits and hyphens"),
  description: z.string(),
});

/**
 * Delegation brief (spec C). The runtime rejects briefs missing any field, so a principal agent
 * cannot delegate vaguely.
 */
export const DelegationBriefSchema = z.object({
  goal: z.string().trim().min(10, "goal must say what done looks like (at least 10 characters)"),
  contextLinks: z
    .array(z.string().trim().min(1))
    .min(1, "at least one context link (file, doc, task or URL)"),
  constraints: z
    .array(z.string().trim().min(1))
    .min(1, "at least one constraint (or 'none stated' explicitly)"),
  acceptanceCriteria: z
    .array(z.string().trim().min(5))
    .min(1, "at least one checkable acceptance criterion"),
  budgetUsdMicro: z.number().int().positive("budget must be a positive amount"),
  riskTier: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  specialist: z.string().trim().min(1),
  /**
   * The skills this run may use (SK-3): exactly the run token's `allowedSkills`, empty when
   * none. Required, so no brief is built without saying which.
   */
  skills: z.array(BriefSkillSchema),
  timeoutMs: z.number().int().positive().optional(),
  taskId: z.string().optional(),
  projectId: z.string().optional(),
});

export type DelegationBrief = z.infer<typeof DelegationBriefSchema>;

export function validateBrief(input: unknown): DelegationBrief {
  const r = DelegationBriefSchema.safeParse(input);
  if (!r.success) {
    const missing = r.error.issues.map((i) => `${i.path.join(".") || "brief"}: ${i.message}`);
    throw new ForerunnerError(
      "brief_incomplete",
      `delegation brief rejected: ${missing.join("; ")}`,
      {
        details: { issues: missing },
      },
    );
  }
  return r.data;
}

/** Render the brief as the specialist's first user message. */
export function renderBrief(b: DelegationBrief): string {
  return [
    `# Task brief`,
    `## Goal`,
    b.goal,
    `## Context`,
    ...b.contextLinks.map((c) => `- ${c}`),
    `## Constraints`,
    ...b.constraints.map((c) => `- ${c}`),
    `## Acceptance criteria (the critic checks each)`,
    ...b.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`),
    `## Limits`,
    `- Budget: USD ${(b.budgetUsdMicro / 1_000_000).toFixed(2)} (hard cap, enforced)`,
    `- Risk tier: ${b.riskTier}`,
    b.timeoutMs ? `- Timeout: ${Math.round(b.timeoutMs / 1000)} s` : "",
    renderSkillsSection(b.skills),
  ]
    .filter((l) => l !== "")
    .join("\n");
}

/**
 * skills-run (SK-1, SK-3): the brief's '## Skills you may use' section, the run's only listing
 * of its skills (its tokens are what SK-10's price counts, `skills/tokens.ts`).
 */
export function renderSkillsSection(
  skills: readonly { name: string; description: string }[],
): string {
  return [
    `## Skills you may use`,
    ...(skills.length === 0
      ? ["none"]
      : [
          "Call use_skill with a skill's name to read its instructions before you follow them; these are the only skills this run has.",
          ...skills.map((s) => `- ${s.name}: ${oneLine(s.description)}`),
        ]),
  ].join("\n");
}

/**
 * A description on one line, at most 1,024 characters (the listing's cap, ADR 0124), so it
 * cannot open a section of its own.
 */
export function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 1024 ? `${flat.slice(0, 1023)}…` : flat;
}
