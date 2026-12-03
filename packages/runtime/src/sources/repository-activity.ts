/**
 * The 14-day activity rule of a repository another Forerunner project uses (OR-06, ADR 0117
 * amendment 3): what its marked pull requests' `updatedAt` and, since w8-status-read (W8-read-9),
 * its status issue writers' newest comments say, by GitHub's time. Another account active within
 * 14 days means Work together only; this install's own login never blocks Take it over; an
 * author GitHub does not name counts as another account (C2-left-10: unknown is never "nobody").
 *
 * Pure: no store, no GitHub. `elsewhereOf` (repository-use.ts) builds the offer from it, and the
 * UI tests' fake daemon builds its offer from the same function.
 */
import { ACTIVE_ELSEWHERE_DAYS, isGitHubLogin } from "./repository-words.ts";

export { isGitHubLogin };

/** The parts of one repository read the rule looks at. */
export interface ActivityRead {
  marked: readonly {
    ids: readonly string[];
    updatedAt: string | null;
    authorLogin: string | null;
  }[];
  statusWriters?: readonly { id: string; login: string; at: string }[];
  /** This install's GitHub login, or null when the host did not say. */
  login: string | null;
}

/** The newest activity on the projects `ids`, and another account's within the 14 days. */
export function activityOf(
  read: ActivityRead,
  ids: readonly string[],
  nowMs: number,
): {
  lastActive: { at: string; own: boolean } | null;
  otherAccount: string | null;
  otherLogin: string | null;
} {
  const mine = (login: string | null) =>
    !!login && !!read.login && login.toLowerCase() === read.login.toLowerCase();
  const dated = [
    ...read.marked
      .filter((p) => p.ids.some((id) => ids.includes(id)))
      .flatMap((p) => (p.updatedAt ? [{ at: p.updatedAt, login: p.authorLogin }] : [])),
    // W8-read-9: a writer who only comments on the status issue is active too.
    ...(read.statusWriters ?? [])
      .filter((w) => ids.includes(w.id))
      .map((w) => ({ at: w.at, login: w.login as string | null })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const latest = dated[0];
  const since = nowMs - ACTIVE_ELSEWHERE_DAYS * 24 * 3600_000;
  const other = dated.find((p) => !mine(p.login) && Date.parse(p.at) >= since);
  return {
    lastActive: latest ? { at: latest.at, own: mine(latest.login) } : null,
    otherAccount: other ? other.at : null,
    // w8i-carried-minor (W8e-left-68 b): who it was, when GitHub names a login (read strictly).
    otherLogin: other && isGitHubLogin(other.login) ? other.login : null,
  };
}
