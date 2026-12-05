/**
 * skills-run (SK-11): the credential shapes a skill's files are checked for, the repository's own
 * secret scan's patterns (scripts/secret-scan.mjs `PATTERNS`; a test keeps the two lists equal).
 * Unlike the repository scan, a skill's file has no `not-a-secret` allowance: a line cannot
 * excuse itself, since the file's author is not the one who would be hurt.
 */
export const SKILL_SECRET_SHAPES: readonly (readonly [string, RegExp])[] = [
  ["anthropic", /sk-ant-(?:api|oat|admin)\d{2}-[A-Za-z0-9_-]{20,}/],
  ["github", /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/],
  ["github-pat", /\bgithub_pat_[A-Za-z0-9_]{60,}\b/],
  ["gitlab", /\bglpat-[A-Za-z0-9_-]{20}\b/],
  ["slack", /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/],
  ["aws", /\bAKIA[0-9A-Z]{16}\b/],
  ["private-key", /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/],
  ["cloudflare", /\b[A-Za-z0-9_-]{40}\b(?=.*cloudflare)/i],
  ["deepgram", /\bdg_[A-Za-z0-9]{32,}\b/],
  ["google-api-key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["jwt", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  [
    "generic-assignment",
    /(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'][A-Za-z0-9+/_=-]{24,}["']/i,
  ],
];

/** True when any line of `text` has a credential shape. */
export function holdsCredentialShape(text: string): boolean {
  for (const line of text.split(/\r?\n/)) {
    for (const [, re] of SKILL_SECRET_SHAPES) if (re.test(line)) return true;
  }
  return false;
}
