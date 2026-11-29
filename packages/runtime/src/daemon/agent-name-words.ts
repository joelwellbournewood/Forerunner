import { PLACEHOLDER_HUMAN_NAME } from "./human-name.ts";

/**
 * w8-shared-repo (W8-repo-2, W8a-left-13; D-W8-36, D-W8-41): the words of the agent's name and
 * of the commit identity, browser-safe (no Node), so the setup assistant shows the default name
 * as the daemon gives it. The commit email's reader is `agent-name.ts`.
 */

/** The audit row of a rename from Settings (U-025): a name the person chose. */
export const AGENT_RENAME_AUDIT_TOOL = "agent.rename";

/** The name every install's agent had before w8-shared-repo (compose.ts' old default). */
export const LEGACY_DEFAULT_AGENT_NAME = "Alice";

/** The agent's name while the person has not named themselves: it names no person. */
export const NEUTRAL_AGENT_NAME = "Agent";

/** The commit email without a GitHub account to name (no token, or GitHub did not say). */
export const LOCAL_COMMIT_EMAIL = "forerunner@localhost";

/**
 * The setup assistant's profile step, under the agent's name (D-W8-41, exact text): the name is
 * public on GitHub, and where it is changed.
 */
export const AGENT_NAME_GITHUB_LINE =
  "Your agent's name appears on GitHub, in its commits and its status comment; change it here or later in Settings.";

/**
 * The first name of a person's name as the agent's default uses it, or null when it names no
 * one: empty, the placeholder, or a word that is no name (an address, a link, digits only).
 */
export function firstNameOf(humanName: string | null | undefined): string | null {
  const name = (humanName ?? "").trim();
  if (!name || name === PLACEHOLDER_HUMAN_NAME) return null;
  const first = name.split(/\s+/)[0] ?? "";
  // An address or a link is never put on GitHub as a name (D-W8-36: no emails on GitHub).
  if (/[@/:\\<>"`]/.test(first)) return null;
  const clean = first.replace(/[^\p{L}\p{M}\p{N}'.-]/gu, "").slice(0, 40);
  if (!clean || !/\p{L}/u.test(clean)) return null;
  return clean;
}

/** "<first name>'s agent", or "Agent" when the person's name names no one (W8a-left-13). */
export function defaultAgentName(humanName: string | null | undefined): string {
  const first = firstNameOf(humanName);
  return first ? `${first}'s agent` : NEUTRAL_AGENT_NAME;
}

/**
 * Whether `agentName` is a default no one chose: "Alice" (every install's before), "Agent", or
 * the default of the person's name before it changed (`humanName`). Such a name follows the
 * person's name at the profile step; any other was chosen and is kept.
 */
export function isDefaultAgentName(
  agentName: string | null | undefined,
  humanName?: string | null,
): boolean {
  const n = (agentName ?? "").trim();
  if (!n) return true;
  return (
    n === LEGACY_DEFAULT_AGENT_NAME ||
    n === NEUTRAL_AGENT_NAME ||
    (humanName !== undefined && n === defaultAgentName(humanName))
  );
}

/** A commit's author: "<agent name> (Forerunner)". */
export function commitAuthorName(agentName: string): string {
  return `${agentName.trim() || NEUTRAL_AGENT_NAME} (Forerunner)`;
}

/**
 * The GitHub account's noreply address (D-W8-36): "<id>+<login>@users.noreply.github.com", the
 * form GitHub links to the account; "<login>@users.noreply.github.com" without an id. Null for a
 * login that is not one.
 */
export function noreplyAddress(account: { login: string; id?: number }): string | null {
  const login = account.login.trim();
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(login)) return null;
  return account.id && Number.isSafeInteger(account.id) && account.id > 0
    ? `${account.id}+${login}@users.noreply.github.com`
    : `${login}@users.noreply.github.com`;
}
