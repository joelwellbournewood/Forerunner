import { errorMessage, log } from "@forerunner/platform";
import type { StateStore } from "@forerunner/state";
import {
  AGENT_RENAME_AUDIT_TOOL,
  type AgentNameRecord,
  agentNameRecordOf,
  LOCAL_COMMIT_EMAIL,
  noreplyAddress,
} from "./agent-name-words.ts";

/**
 * w8-shared-repo (W8-repo-2, W8a-left-13; D-W8-36, D-W8-41): the agent's name and the commit
 * identity two people's Forerunners are told apart by on GitHub. Before, every install's agent
 * was "Alice" (compose.ts) and every commit carried the setup email (`human.email`), which the
 * other person, anyone reading a public repository, and GitHub's email privacy check (GH007) saw.
 *
 * - The agent's default name is "<the person's first name>'s agent", from the setup assistant's
 *   profile step; before the person names themselves (the placeholder "me", or no name at all)
 *   it is "Agent", which names no person. A name already set (FORERUNNER_AGENT_NAME,
 *   identity.agentName, a rename in Settings) is kept.
 * - Every commit's author is "<agent name> (Forerunner)"; its author and committer email is the
 *   GitHub account's noreply address, "<id>+<login>@users.noreply.github.com", read from the
 *   token's account (`whoAmI`), else "forerunner@localhost"; never the setup email.
 */

export {
  AGENT_NAME_FOLLOWS_MARK,
  AGENT_NAME_GITHUB_LINE,
  AGENT_RENAME_AUDIT_TOOL,
  type AgentNameRecord,
  agentNameRecordOf,
  commitAuthorName,
  defaultAgentName,
  firstNameOf,
  isDefaultAgentName,
  LEGACY_DEFAULT_AGENT_NAME,
  LOCAL_COMMIT_EMAIL,
  NEUTRAL_AGENT_NAME,
  noreplyAddress,
} from "./agent-name-words.ts";

/**
 * w8-carried-tail (W8d-left-15): the principal's rename record (`AgentNameRecord`), read from its
 * `agent.rename` audit rows; a name FORERUNNER_AGENT_NAME gives (`envName`) is chosen. Never
 * throws: an unreadable log reads as no record (the name rule then decides by the name).
 */
export async function agentNameRecord(
  store: Pick<StateStore, "auditLog">,
  agent: { id: string; name: string },
  envName?: string | null,
): Promise<AgentNameRecord> {
  if (envName?.trim() && envName.trim() === agent.name.trim()) return "chosen";
  // w8i-carried-minor (W8e-left-79): the newest rename, read directly; before, at most 10,000
  // rows ascending and the last of them, which past 10,000 was not the newest.
  let newest: Awaited<ReturnType<StateStore["auditLog"]["latest"]>>;
  try {
    newest = await store.auditLog.latest({ agentId: agent.id, tool: AGENT_RENAME_AUDIT_TOOL });
  } catch {
    newest = undefined;
  }
  return agentNameRecordOf(newest ? [newest] : []);
}

export interface CommitEmailDeps {
  /** The token's account, or null when there is no GitHub to ask (no token saved). */
  account: () => Promise<{ login: string; id?: number } | null>;
  /** Which token answered: a new token is asked again (the person replaced it in Settings). */
  tokenKey: () => Promise<string | null>;
  now: () => number;
  /** How long a failed read waits before the next commit asks again (default one minute). */
  retryMs?: number;
}

/**
 * The commit email of this install (D-W8-36): the token account's noreply address once GitHub
 * said who the token is, else "forerunner@localhost". `current()` is read per git command (a
 * getter of the git identity); `refresh()` runs before each command that writes a commit, so the
 * first commit after the start already carries the address. One `GET /user` per token: a failed
 * read is asked again after `retryMs`, and the commit meanwhile carries "forerunner@localhost",
 * never the setup email.
 */
export class CommitEmail {
  private readonly logger = log("daemon:commit-email");
  private address: string | null = null;
  private forKey: string | null = null;
  private failedAt: number | null = null;
  private inFlight: Promise<void> | null = null;

  constructor(private readonly deps: CommitEmailDeps) {}

  current(): string {
    return this.address ?? LOCAL_COMMIT_EMAIL;
  }

  refresh(): Promise<void> {
    this.inFlight ??= this.read().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  private async read(): Promise<void> {
    let key: string | null;
    try {
      key = await this.deps.tokenKey();
    } catch {
      key = null;
    }
    if (key === null) {
      this.address = null;
      this.forKey = null;
      return;
    }
    if (key === this.forKey && this.address) return;
    if (
      key === this.forKey &&
      this.failedAt !== null &&
      this.deps.now() - this.failedAt < (this.deps.retryMs ?? 60_000)
    )
      return;
    try {
      const account = await this.deps.account();
      this.address = account ? noreplyAddress(account) : null;
      this.failedAt = this.address ? null : this.deps.now();
    } catch (e) {
      this.address = null;
      this.failedAt = this.deps.now();
      this.logger.warn(
        "GitHub did not say whose the token is; commits carry forerunner@localhost",
        {
          error: errorMessage(e),
        },
      );
    }
    this.forKey = key;
  }
}
