import { toPosix } from "@forerunner/platform/paths";

/**
 * Paths in text a test writes for git to read: a config file, a hook, a command a config names.
 * Written as git reads them on Windows and Linux alike (docs/maintainers/testing.md, "Paths in
 * text git reads").
 *
 * CI run 48009542949 (Windows): a planted `hooksPath = C:\Users\RUNNER~1\...` stopped git at
 * "bad config line": in a config file a backslash starts an escape, and `\U` is none. Doubling
 * the backslashes is not enough for a command: git runs a filter, a text conversion, a diff
 * command, an external diff, the file system monitor and a `!` alias with `sh -c`, and the
 * shell takes each backslash as an escape too (`C:\Users\x.sh` runs `C:Usersx.sh`). Forward
 * slashes are a path to Git for Windows and its shell, and what git writes itself.
 */

/** A value in a git config file: in double quotes, with `\`, `"`, newlines and tabs escaped. */
export function gitConfigValue(value: string): string {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t");
  return `"${escaped}"`;
}

/**
 * A path as one word of the shell git runs hooks and configured commands with: forward slashes,
 * in single quotes (spaces, `;`, `#` and `~` stay in the word).
 */
export function shellPath(path: string): string {
  return `'${toPosix(path).replace(/'/g, `'\\''`)}'`;
}

/** A path as a config value git reads as a path (`core.hooksPath`, `core.attributesFile`). */
export function gitConfigPath(path: string): string {
  return gitConfigValue(toPosix(path));
}

/**
 * A program as a config value git runs (`filter.<x>.clean`, `diff.<x>.textconv`, `diff.external`,
 * `core.fsmonitor`, ...): its path as one shell word, then quoted for the config file.
 */
export function gitConfigCommand(path: string): string {
  return gitConfigValue(shellPath(path));
}
