import { errorMessage } from "@forerunner/platform";
import { githubLimitSentence } from "../github-limit-words.ts";

/**
 * Repository create's sentences (U-037, ADR 0097), kept apart from the creator so the UI's fake
 * daemon says the same words without the creator's git and file system imports (w8i-words-nc,
 * W8e-left-72).
 */

/**
 * w8i-words-nc (W8e-left-72 c): the sentence of a repository GitHub created whose first push
 * failed; nothing is linked, and the person pushes and links it, or deletes it.
 */
export function firstPushFailedSentence(fullName: string): string {
  return `${fullName} was created on GitHub, but the project's folder could not be pushed to it, so it is not linked to the project. Push the folder to it yourself and link it, or delete it on GitHub.`;
}

/** What a token that may not create repositories needs (W8e-left-72), said after its cause. */
const TOKEN_CREATE_FIX =
  "Give it Administration: write (a fine-grained token) or the repo scope (a classic token), then try again.";

/**
 * w8-carried-tail (W8d-left-27): the sentence of a repository GitHub did not create. An
 * organization's repository route answers 404 (or 403) to an account that may not create
 * repositories there: that is said in words, with what to ask the organization's owner for; any
 * other failure keeps one plain sentence with no method, path or status line.
 */
export function createRefusedSentence(
  preview: { fullName: string; owner: string; accountKind: string },
  error: unknown,
  /** live-early fixup 2: the person's time zone, for when GitHub's rate limit lifts. */
  timeZone?: string,
): string {
  // live-early fixup 2 (W8j-stf-sourcewords): GitHub's rate limit (its 403 or 429) is said as
  // its limit on changes and when it lifts, never as a token or membership that may not create
  // (before: in an organization, "Your GitHub account cannot create repositories in ...").
  const limited = githubLimitSentence(error, `${preview.fullName} was not created`, {
    ...(timeZone ? { timeZone } : {}),
    use: "changes",
  });
  if (limited) return limited;
  const status = Number(
    (error as { details?: { status?: unknown } } | null)?.details?.status ?? Number.NaN,
  );
  const said = errorMessage(error);
  // w8i-words-nc (W8e-left-72 a): GitHub's 403 for a token that may not create repositories (a
  // fine-grained token without Administration: write, a classic one without the repo scope), on
  // an organization or the person's own account: the token's cause (before, in an organization,
  // the membership sentence below, a false cause).
  if (status === 403 && /resource not accessible by (personal access )?token/i.test(said))
    return preview.accountKind === "organization"
      ? `Your GitHub token may not create repositories in ${preview.owner}. ${TOKEN_CREATE_FIX}`
      : `Your GitHub token may not create repositories. ${TOKEN_CREATE_FIX}`;
  // w8i-words-nc (W8e-left-72 b): GitHub's 422 is a name the owner already has (a name is made
  // of GitHub's allowed characters only: `repoNameFor`, and `repo.create` refuses any other typed
  // one before GitHub is asked); the person picks another in the dialog (before: the token
  // sentence, the wrong fix).
  if (status === 422) {
    const name = preview.fullName.slice(preview.fullName.indexOf("/") + 1);
    return `A repository named ${name} already exists on ${preview.owner}; choose another name.`;
  }
  if (preview.accountKind === "organization" && (status === 404 || status === 403))
    return `Your GitHub account cannot create repositories in the organization ${preview.owner}. Ask an owner of ${preview.owner} to let members create repositories, or to create ${preview.fullName} and give you write access.`;
  return `GitHub did not create ${preview.fullName}. If your token may not create repositories, it needs a fine-grained token with Administration: write, or a classic token with the repo scope; then try again.`;
}
