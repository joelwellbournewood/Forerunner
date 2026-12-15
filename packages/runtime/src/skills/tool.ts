import { readFileSync } from "node:fs";
import { join } from "@forerunner/platform/paths";
import { z } from "zod";
import type { ToolSpec } from "../agent/tools.ts";
import { isSkillName, skillNameOfClaim } from "./name.ts";
import { SKILL_FILE } from "./skill.ts";

/**
 * skills-run (SK-1, SK-12; ADR 0124): `use_skill`, Forerunner's own tool for reading one of the
 * run's skills, offered to the loop driver as a registry tool and to Claude Code through the
 * in-process tool server. The hooks admit a call only for a skill in the run token's
 * `allowedSkills` that is still switched on (`admit`); the tool reads only files the skill's
 * reader kept, from the version the run started with. Its result is the person's chosen text:
 * no untrusted mark (not wrapped, not scanned), and it passes the secret output guard like every
 * tool result.
 */
export const USE_SKILL_TOOL = "use_skill";

/** The tool's description, exactly as the model receives it (asserted in tests). */
export const USE_SKILL_DESCRIPTION =
  "Read one of the skills listed in your brief under 'Skills you may use': its SKILL.md instructions, or one of its files. Give the skill's name; to read one of its files instead, also give the file's path as the skill lists it.";

const Input = z
  .object({
    name: z.string().min(1).max(64).describe("The skill's name, as the brief lists it."),
    file: z
      .string()
      .min(1)
      .max(512)
      .optional()
      .describe("A file of the skill to read instead of its SKILL.md, as the skill lists it."),
  })
  .strict();
export type UseSkillInput = z.infer<typeof Input>;

/** Text a read returns at most (SKILL.md itself is at most 200 KB). */
const MAX_TEXT = 200 * 1024;

export interface BookedSkill {
  name: string;
  version: string;
  folder: string;
  files: readonly string[];
  /**
   * skills-find (SK-8): the sentence after its SKILL.md saying where its files are in the run's
   * working folder and whether its scripts can run there (`copy-in.ts`); absent: none is said.
   */
  scripts?: string;
}

/** The skills each running run read at its start, by run id (the executor books and clears). */
export class RunSkillBook {
  private readonly runs = new Map<string, Map<string, BookedSkill>>();

  set(runId: string, skills: readonly BookedSkill[]): void {
    if (skills.length === 0) return;
    this.runs.set(runId, new Map(skills.map((s) => [s.name, s] as const)));
  }

  get(runId: string, name: string): BookedSkill | null {
    return this.runs.get(runId)?.get(name) ?? null;
  }

  clear(runId: string): void {
    this.runs.delete(runId);
  }
}

export function notOneOfLine(name: string): string {
  return `${name} is not one of this run's skills`;
}

export function switchedOffLine(name: string): string {
  return `${name} was switched off while this task ran`;
}

/** Which of `admit`'s two refusals a refused use_skill call met, and for which skill. */
export interface SkillRefusal {
  name: string;
  /** True: the skill was switched off while the task ran; false: not one of the run's skills. */
  switchedOff: boolean;
  /**
   * U-109 fixup: the run's brief quoted this skill in full, so the agent still has its text
   * after the switch (set by the executor, never read from the hook's reason).
   */
  quoted?: boolean;
}

/**
 * skills-run fixup (SK-2, ADR 0124 item 11): the refusal a `tool_denied` with code
 * `skill_not_allowed` carries, read back strictly: exactly one of `admit`'s two sentences around a
 * name that passes the name rule; anything else is null. The name is the model's, so the person's
 * line (`skillRefusedLine`) is written from this, never from the reason's text.
 */
export function skillRefusalOf(reason: string): SkillRefusal | null {
  for (const [line, switchedOff] of [
    [notOneOfLine, false],
    [switchedOffLine, true],
  ] as const) {
    const tail = line("");
    if (!reason.endsWith(tail)) continue;
    const name = reason.slice(0, reason.length - tail.length);
    if (isSkillName(name) && line(name) === reason) return { name, switchedOff };
  }
  return null;
}

export function useSkillTool(deps: {
  book: RunSkillBook;
  /** The switch, read at every call (a repository skill's project choice, a fetched row). */
  switchedOn(projectId: string | undefined, name: string): Promise<boolean>;
}): ToolSpec<UseSkillInput> {
  return {
    name: USE_SKILL_TOOL,
    description: USE_SKILL_DESCRIPTION,
    schema: Input,
    actionClass: "read",
    risk: "low",
    async admit(input, claims) {
      const held = (claims.allowedSkills ?? []).some((c) => skillNameOfClaim(c) === input.name);
      if (!held) return { code: "skill_not_allowed", message: notOneOfLine(input.name) };
      if (!(await deps.switchedOn(claims.projectId, input.name))) {
        return { code: "skill_not_allowed", message: switchedOffLine(input.name) };
      }
      return null;
    },
    async execute(input, ctx) {
      const skill = deps.book.get(ctx.runId, input.name);
      if (!skill) return { content: notOneOfLine(input.name), isError: true };
      const file = input.file ?? SKILL_FILE;
      if (!skill.files.includes(file)) {
        return {
          content: `The ${skill.name} skill has no file ${file}; its files are: ${skill.files.join(", ")}.`,
          isError: true,
        };
      }
      let bytes: Buffer;
      try {
        bytes = readFileSync(join(skill.folder, ...file.split("/")));
      } catch {
        return {
          content: `The ${skill.name} skill's file ${file} cannot be read now.`,
          isError: true,
        };
      }
      if (bytes.includes(0)) {
        return { content: `${file} is not text (${bytes.length} bytes).` };
      }
      let text = bytes.toString("utf8").replace(/\r\n?/g, "\n");
      if (text.length > MAX_TEXT) text = `${text.slice(0, MAX_TEXT)}\n(cut at 200 KB)`;
      if (file !== SKILL_FILE) return { content: text };
      const others = skill.files.filter((f) => f !== SKILL_FILE);
      // skills-find (SK-8): a skill with files beyond its SKILL.md says where they are and
      // whether its scripts can run on this run.
      const scripts = others.length && skill.scripts ? `\n\n${skill.scripts}` : "";
      return {
        content: others.length
          ? `${text}\n\nFiles in this skill:\n${others.map((f) => `- ${f}`).join("\n")}${scripts}`
          : text,
      };
    },
  };
}
