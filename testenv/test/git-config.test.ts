import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "@forerunner/platform/paths";
import { describe, expect, it } from "vitest";
import { gitConfigCommand, gitConfigPath, gitConfigValue, shellPath } from "../src/git-config.ts";

/**
 * The paths a test plants in text git reads (helpers-copy.test.ts, HL-5): CI run 48009542949 on
 * Windows stopped at "bad config line" where the planted config named `C:\Users\RUNNER~1\...`.
 * Every case here feeds Windows paths, whatever the OS the test runs on, and asks git itself:
 * `git config -f` for the config file, and a `!` alias for the shell git runs a configured
 * command with (the same `sh -c` as a filter, a text conversion, a diff command, an external diff
 * and the file system monitor).
 */

/** The Windows runner's temp folder, as the failing run named it. */
const RUNNER = "C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\frt-tpptpf\\fr-helper-copy-ZbyP4i";
/** Another drive, spaces, letters beyond ASCII, and the characters a config or a shell reads. */
const AWKWARD = "D:\\Mes projets\\Zoë O'Neil; #1\\tmp ~x";
/** The same for the shell, in ASCII (what the shell's locale does to other letters is not git's). */
const SHELLY = "D:\\My projects\\O'Neil; #1 $HOME\\tmp ~x";

function configFile(text: string): string {
  const dir = mkdtempSync(join(tmpdir(), "fr-git-config-"));
  const file = join(dir, "planted.gitconfig");
  writeFileSync(file, text);
  return file;
}

/** Git with no config but the given file, run where no repository is. */
function git(file: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd: tmpdir(),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: file },
  });
}

function refusal(run: () => unknown): string {
  try {
    run();
  } catch (e) {
    return String((e as { stderr?: unknown }).stderr ?? e);
  }
  return "";
}

describe("paths in text git reads, on Windows and Linux alike", () => {
  it("a config file with Windows paths parses, and git reads each path back with forward slashes", () => {
    const file = configFile(
      [
        "[core]",
        `\thooksPath = ${gitConfigPath(`${RUNNER}\\planted-hooks`)}`,
        `\tattributesFile = ${gitConfigPath(`${AWKWARD}\\planted-attributes`)}`,
        `\tfsmonitor = ${gitConfigCommand(`${RUNNER}\\fsmonitor.sh`)}`,
        '[filter "evil"]',
        `\tclean = ${gitConfigCommand(`${AWKWARD}\\clean.sh`)}`,
        "\trequired = true",
        '[diff "evil"]',
        `\ttextconv = ${gitConfigCommand(`${RUNNER}\\textconv.sh`)}`,
        "",
      ].join("\n"),
    );
    const list = git(file, "config", "-f", file, "--list");
    expect(list.split("\n").filter(Boolean)).toEqual([
      "core.hookspath=C:/Users/RUNNER~1/AppData/Local/Temp/frt-tpptpf/fr-helper-copy-ZbyP4i/planted-hooks",
      "core.attributesfile=D:/Mes projets/Zoë O'Neil; #1/tmp ~x/planted-attributes",
      "core.fsmonitor='C:/Users/RUNNER~1/AppData/Local/Temp/frt-tpptpf/fr-helper-copy-ZbyP4i/fsmonitor.sh'",
      `filter.evil.clean='D:/Mes projets/Zoë O'\\''Neil; #1/tmp ~x/clean.sh'`,
      "filter.evil.required=true",
      "diff.evil.textconv='C:/Users/RUNNER~1/AppData/Local/Temp/frt-tpptpf/fr-helper-copy-ZbyP4i/textconv.sh'",
    ]);
    // Read as a path, as git reads core.hooksPath: the same path, nothing expanded.
    expect(git(file, "config", "-f", file, "--type=path", "--get", "core.hooksPath")).toBe(
      "C:/Users/RUNNER~1/AppData/Local/Temp/frt-tpptpf/fr-helper-copy-ZbyP4i/planted-hooks\n",
    );
  });

  it("the shell git runs a configured command with reads each planted path as one word, the path itself", () => {
    const words = [`${RUNNER}\\clean.sh`, `${SHELLY}\\textconv.sh`].map(shellPath).join(" ");
    const file = configFile(`[alias]\n\twords = ${gitConfigValue(`!printf '<%s>\\n' ${words}`)}\n`);
    expect(git(file, "words")).toBe(
      [
        "<C:/Users/RUNNER~1/AppData/Local/Temp/frt-tpptpf/fr-helper-copy-ZbyP4i/clean.sh>",
        "<D:/My projects/O'Neil; #1 $HOME/tmp ~x/textconv.sh>",
        "",
      ].join("\n"),
    );
  });

  it("counter-case: the native path as the test wrote it is the config git refused on CI, and doubled backslashes still reach the shell as escapes", () => {
    const native = configFile(`[core]\n\thooksPath = ${RUNNER}\\planted-hooks\n`);
    expect(refusal(() => git(native, "config", "-f", native, "--list"))).toMatch(
      /bad config line 2/,
    );
    // Quoted with doubled backslashes the file parses, but `sh -c` drops every backslash: the
    // planted command would never run on Windows, and a test on it could not fail there.
    const doubled = configFile(
      `[alias]\n\twords = ${gitConfigValue(`!printf '<%s>\\n' ${RUNNER}\\clean.sh`)}\n`,
    );
    expect(git(doubled, "config", "-f", doubled, "--get", "alias.words")).toContain(
      `${RUNNER}\\clean.sh`,
    );
    expect(git(doubled, "words")).toBe(
      "<C:UsersRUNNER~1AppDataLocalTempfrt-tpptpffr-helper-copy-ZbyP4iclean.sh>\n",
    );
  });
});
