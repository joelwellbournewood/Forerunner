/**
 * The skill name rule (skills-run, SK-4; the Agent Skills format Claude Code and anthropics/skills
 * use): lowercase letters, digits and hyphens, at most 64 characters, no hyphen at either end. A
 * name that fails it is no skill at all: a tampered row, a path, a word with spaces. The brief,
 * the run token's claim and the reader all check it here.
 */
const SKILL_NAME = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;

/** A skill's version as the token's claim and the run's record carry it (a commit, a semver). */
const SKILL_VERSION = /^[A-Za-z0-9._+-]{1,64}$/;

export function isSkillName(name: unknown): name is string {
  return typeof name === "string" && SKILL_NAME.test(name);
}

/** `name@version`, the run token's `allowedSkills` entry. */
export function skillClaim(name: string, version: string): string {
  return `${name}@${version}`;
}

/** The name and version of a claim entry, or null when it is not `name@version`. */
export function parseSkillClaim(entry: string): { name: string; version: string } | null {
  const at = entry.lastIndexOf("@");
  if (at <= 0) return null;
  const name = entry.slice(0, at);
  const version = entry.slice(at + 1);
  return isSkillName(name) && SKILL_VERSION.test(version) ? { name, version } : null;
}

/** The skill name of a claim entry, or null when it is not one. */
export function skillNameOfClaim(entry: string): string | null {
  return parseSkillClaim(entry)?.name ?? null;
}
