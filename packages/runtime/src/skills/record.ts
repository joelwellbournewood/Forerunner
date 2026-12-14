import type { BriefSkill } from "../brief.ts";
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
  /**
   * U-109: the brief quoted the skill's whole text (true) or named it as too long to quote
   * (false); absent for a skill only listed (its file could not be read as text) and on a row
   * written before.
   */
  full?: boolean;
};

export type RunSkillsArtifact = {
  [SKILLS_ARTIFACT_KEY]: { list: RunSkillRecord[]; tokens: number };
};

type RecordInput = Pick<SkillEntry, "name" | "version" | "origin" | "source" | "description"> &
  Pick<BriefSkill, "text" | "more">;

/**
 * The Run row artifact of a run with skills; none for a run without. U-109: a skill given with
 * its text (`workSkillTexts`) says whether the brief quoted it in full, and the tokens count the
 * quote as sent.
 */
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
          ...(s.text !== undefined ? { full: s.text !== null } : {}),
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

/**
 * A fetched skill's place in the log's words: the source without its scheme or trailing slash,
 * at most 80 characters. A longer one keeps its end after an ellipsis
 * ("…\Temp\fr-src\kite-skills.git, folder skills"), so a long folder path (a Windows one under
 * AppData) still names the repository and the folder; before, it was cut at 80 characters with
 * no mark, mid-word ("…\kite-s at 1376a8f"), and read as another place (F20, CI on Windows).
 */
export function skillPlaceWords(source: string | null): string {
  const place = source ? source.replace(/^https?:\/\//, "").replace(/\/+$/, "") : "";
  return place.length > 80 ? `…${place.slice(-79)}` : place;
}

/** Where a skill came from, in the log's words ("this project's repository, 1a2b3c4"). */
export function skillWhereWords(s: Pick<RunSkillRecord, "origin" | "version" | "source">): string {
  if (s.origin === "repository") return `this project's repository, ${s.version.slice(0, 7)}`;
  if (s.origin === "folder") return "this project's folder";
  const source = skillPlaceWords(s.source);
  return source ? `${source}, version ${s.version}` : `added here, version ${s.version}`;
}

/**
 * The session log's line when a run with skills starts, the skills grouped by where they come
 * from, each place said once (skills-find, W8j-skrv-runlinelong): 'Skills for this run, from
 * this project's repository at bdda29e: check-links, notes, release-notes; from
 * anthropics/skills at c0ffee1: pdf.' One sentence; a name is a skill name (the name rule). The
 * commit is said here, never on the Extensions row (W8j-skrv-panelcommit).
 */
export function runSkillsLine(skills: readonly RunSkillRecord[]): string {
  const groups = new Map<string, string[]>();
  for (const s of skills) {
    const where = skillGroupWords(s);
    const names = groups.get(where);
    if (names) names.push(s.name);
    else groups.set(where, [s.name]);
  }
  const parts = [...groups].map(([where, names]) => `${where}: ${names.join(", ")}`);
  return `Skills for this run, ${parts.join("; ")}.${fullTextWords(skills)}`;
}

/**
 * U-109: which skills the agent got in full in its brief, after the line's sentence: " The agent
 * got the skill's full text.", " ... got each skill's full text." or " ... got the full text of
 * check-links and release-notes." (the others are each said on a line of their own,
 * `skillTooLongLine`); "" when none was, or for a row written before.
 */
function fullTextWords(skills: readonly RunSkillRecord[]): string {
  const full = skills.filter((s) => s.full === true).map((s) => s.name);
  if (full.length === 0) return "";
  if (full.length < skills.length) return ` The agent got the full text of ${namesWords(full)}.`;
  return full.length === 1
    ? " The agent got the skill's full text."
    : " The agent got each skill's full text.";
}

function namesWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * U-109: the session log's line for a skill of the run too long to give in its brief: "pdf is
 * too long to give the agent in full, so it was told to read it." Its read then says "Read the
 * pdf skill." as any read does.
 */
export function skillTooLongLine(name: string): string {
  return `${name} is too long to give the agent in full, so it was told to read it.`;
}

/** One place a run's skills come from, in the line's words ("from this project's repository at bdda29e"). */
function skillGroupWords(s: Pick<RunSkillRecord, "origin" | "version" | "source">): string {
  if (s.origin === "repository")
    return `from this project's repository at ${s.version.slice(0, 7)}`;
  if (s.origin === "folder") return "from this project's folder";
  const source = skillPlaceWords(s.source);
  const at = /^[0-9a-f]{7,64}$/.test(s.version)
    ? ` at ${s.version.slice(0, 7)}`
    : `, version ${s.version}`;
  return source ? `from ${source}${at}` : `added here${at}`;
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
 *
 * U-109 fixup (ADR 0124 item 57): a skill the run's brief quoted in full is in its context from
 * its first message, so the switch cannot take it back; the line says so: 'release-notes was
 * switched off while this task ran, so it could not be read; the agent still has the full text
 * it got when the run started.' (before, the bare line read as if the switch had stopped it).
 */
export function skillRefusedLine(refusal: SkillRefusal): string {
  const why = refusal.switchedOff ? switchedOffLine(refusal.name) : notOneOfLine(refusal.name);
  if (refusal.switchedOff && refusal.quoted)
    return `${why}, so it could not be read; the agent still has the full text it got when the run started.`;
  return `${why}, so it could not be read.`;
}

/** use_skill as either driver names it (the loop's registry; the Agent SDK's tool server). */
export function isUseSkillToolName(name: string): boolean {
  return name === "use_skill" || name === "mcp__forerunner__use_skill";
}
