/**
 * w8-shared-repo (W8-repo-2): GitHub's email privacy check as a pre-receive hook of the stand-in.
 * GitHub refuses a push from the command line whose commits carry an address the pushing account
 * keeps private ("Keep my email addresses private" with "Block command line pushes that expose
 * my email"), in its own words: "GH007: Your push would publish a private email address." The
 * list file holds one "<login> <address>" line per address an account keeps private (lower
 * case); a push by that login (`REMOTE_USER`) whose new commits carry one as author or committer
 * is refused and nothing of it lands. POSIX sh, so Git for Windows runs it too.
 */
export function gh007PreReceiveHook(listPath: string): string {
  const quoted = `'${listPath.replace(/'/g, `'\\''`)}'`;
  return [
    "#!/bin/sh",
    "# fake-git-host (w8-shared-repo): GitHub's email privacy check (GH007).",
    `list=${quoted}`,
    `user=$(printf '%s' "$REMOTE_USER" | tr 'A-Z' 'a-z')`,
    `[ -n "$user" ] && [ -f "$list" ] || exit 0`,
    "zero=0000000000000000000000000000000000000000",
    "found=0",
    "while read -r old new ref; do",
    `  [ "$new" = "$zero" ] && continue`,
    `  if [ "$old" = "$zero" ]; then`,
    `    emails=$(git log --format='%ae%n%ce' "$new" --not --all)`,
    "  else",
    `    emails=$(git log --format='%ae%n%ce' "$old..$new")`,
    "  fi",
    "  while read -r login email; do",
    `    [ "$login" = "$user" ] || continue`,
    `    if printf '%s\\n' "$emails" | grep -qixF -- "$email"; then found=1; fi`,
    `  done < "$list"`,
    "done",
    `if [ "$found" -ne 0 ]; then`,
    `  echo "error: GH007: Your push would publish a private email address." >&2`,
    `  echo "You can make your email public or disable this protection by visiting:" >&2`,
    `  echo "https://github.com/settings/emails" >&2`,
    "  exit 1",
    "fi",
    "exit 0",
    "",
  ].join("\n");
}
