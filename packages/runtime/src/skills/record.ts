import { SKILLS_ARTIFACT_KEY } from "../estimates/model.ts";
import type { SkillEntry } from "./resolve.ts";
import { listingTokens } from "./tokens.ts";
import { notOneOfLine, type SkillRefusal, switchedOffLine } from "./tool.ts";

/**
 * skills-run (SK-9, ADR 0124): what a run's records say about its skills. The Run row keeps each
 * skill's name, version and where it came from, and the tokens of the listing its brief carried
 * (SK-10's fold takes their price out of the sample); the session log says which skills the run
 * had when it starts, and each one it read with use_skill. Pure, with no store: the runner, the
 * executor and the tests read the same words.
 */
export type RunSkillRecord = {
  name: string;
  version: string;
  origin: SkillEntry["origin"];
  /** A fetched skill's source as the person added it; null for one from the project. */
  source: string | null;
};

export type RunSkillsArtifact = {
  [SKILLS_ARTIFACT_KEY]: { list: RunSkillRecord[]; tokens: number };
};

type RecordInput = Pick<SkillEntry, "name" | "version" | "origin" | "source" | "description">;

/** The Run row artifact of a run with skills; none for a run without. */
export function runSkillsArtifact(skills: readonly RecordInput[]): RunSkillsArtifact[] {
  if (skills.length === 0) return [];
  return [
    {
      [SKILLS_ARTIFACT_KEY]: {
        list: skills.map((s) => ({
          name: s.name,
          version: s.version,
          origin: s.origin,
          source: s.source,
        })),
        tokens: listingTokens(skills),
      },
    },
  ];
}

/** A Run row's skills, as its artifact keeps them (none for a run without). */
export function runSkillsOf(run: { artifacts?: readonly unknown[] | null }): RunSkillRecord[] {
  for (const a of run.artifacts ?? []) {
    if (!a || typeof a !== "object" || Array.isArray(a)) continue;
    const g = (a as Record<string, unknown>)[SKILLS_ARTIFACT_KEY] as
      | { list?: unknown }
      | null
      | undefined;
    if (g && Array.isArray(g.list)) return g.list as RunSkillRecord[];
  }
  return [];
}

/** Where a skill came from, in the log's words ("this project's repository, 1a2b3c4"). */
export function skillWhereWords(s: Pick<RunSkillRecord, "origin" | "version" | "source">): string {
  if (s.origin === "repository") return `this project's repository, ${s.version.slice(0, 7)}`;
  if (s.origin === "folder") return "this project's folder";
  const source = s.source ? s.source.replace(/^https?:\/\//, "").replace(/\/+$/, "") : "";
  return source
    ? `${source.slice(0, 80)}, version ${s.version}`
    : `added here, version ${s.version}`;
}

/**
 * The session log's line when a run with skills starts: 'Skills for this run: release-notes
 * (this project's repository, 1a2b3c4).' One sentence; a name is a skill name (the name rule).
 */
export function runSkillsLine(skills: readonly RunSkillRecord[]): string {
  return `Skills for this run: ${skills.map((s) => `${s.name} (${skillWhereWords(s)})`).join(", ")}.`;
}

/**
 * The session log's line when a run reads one of its skills with use_skill: 'Read the
 * release-notes skill.', or one of its files: 'Read templates/notes.md of the release-notes
 * skill.' Only a read use_skill answered is said (its name is one of the run's skills).
 */
export function skillReadLine(name: string, path?: string | null): string {
  const file = path?.trim();
  if (!file) return `Read the ${name} skill.`;
  const cut = file.length > 80 ? `${file.slice(0, 79)}…` : file;
  return `Read ${cut} of the ${name} skill.`;
}

/**
 * skills-run fixup (SK-2, ADR 0124 item 11): the session log's line when the hooks refused a
 * use_skill read: 'pdf is not one of this run's skills, so it could not be read.' or
 * 'release-notes was switched off while this task ran, so it could not be read.' Written from
 * `skillRefusalOf`'s strict read of the refusal (a name that passes the name rule).
 */
export function skillRefusedLine(refusal: SkillRefusal): string {
  const why = refusal.switchedOff ? switchedOffLine(refusal.name) : notOneOfLine(refusal.name);
  return `${why}, so it could not be read.`;
}

/** use_skill as either driver names it (the loop's registry; the Agent SDK's tool server). */
export function isUseSkillToolName(name: string): boolean {
  return name === "use_skill" || name === "mcp__forerunner__use_skill";
}
