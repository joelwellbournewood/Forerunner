import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "@forerunner/platform";
import { afterAll, describe, expect, it, onTestFailed } from "vitest";
import {
  DEVELOPMENT_CERT_CN,
  escapeProperty,
  KEYTOOL_TIMEOUT_MS,
  PROPERTIES_FILE,
  propertiesText,
  resolveKeytool,
  setupKeystore,
  // @ts-expect-error plain JS module
} from "./android-keystore.mjs";

const repoRoot = resolve(
  dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
  "..",
);
const read = (...parts: string[]) => readFileSync(join(repoRoot, ...parts), "utf8");

const temps: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), "fr-keystore-"));
  temps.push(d);
  return d;
}
afterAll(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

const keytoolPresent = (() => {
  const r = spawnSync(resolveKeytool(process.env), ["-help"], { encoding: "utf8" });
  return !r.error;
})();

type KeytoolCall = {
  cmd: string;
  args: string[];
  opts: {
    env: Record<string, string>;
    shell?: boolean;
    timeout?: number;
    killSignal?: NodeJS.Signals;
    encoding?: BufferEncoding;
    windowsHide?: boolean;
  };
};

/** A fake keytool that records its calls; by default every call succeeds like `keytool -list` does. */
function fakeKeytool(
  reply: (args: string[]) => {
    status: number | null;
    signal?: string | null;
    stdout?: string;
    stderr?: string;
    error?: Error;
  } = () => ({ status: 0, stdout: "forerunner, Oct 25, 2026, PrivateKeyEntry," }),
) {
  const calls: KeytoolCall[] = [];
  const spawn = (cmd: string, args: string[], opts: KeytoolCall["opts"]) => {
    calls.push({ cmd, args, opts });
    const r = reply(args);
    return {
      stdout: r.stdout ?? "",
      stderr: r.stderr ?? "",
      status: r.status,
      signal: r.signal ?? null,
      error: r.error,
    };
  };
  return { spawn, calls };
}

/** What spawnSync returns when its `timeout` stopped the child (Node 22: error.code ETIMEDOUT). */
function timedOutError(): Error {
  return Object.assign(new Error("spawnSync keytool ETIMEDOUT"), { code: "ETIMEDOUT" });
}

/** The thrown message of `fn`, or "" when it returns. */
function thrownBy(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return String(e);
  }
  return "";
}

describe("android-keystore helpers", () => {
  it("resolves keytool from JAVA_HOME when it exists there, else from PATH", () => {
    const exists = (p: string) => p.includes("jdk-here");
    expect(resolveKeytool({ JAVA_HOME: join("x", "jdk-here") }, "linux", exists)).toBe(
      join("x", "jdk-here", "bin", "keytool"),
    );
    expect(resolveKeytool({ JAVA_HOME: join("x", "jdk-here") }, "win32", exists)).toBe(
      join("x", "jdk-here", "bin", "keytool.exe"),
    );
    expect(resolveKeytool({ JAVA_HOME: join("x", "missing") }, "linux", exists)).toBe("keytool");
    expect(resolveKeytool({}, "win32", exists)).toBe("keytool.exe");
  });

  it("escapes Java properties specials", () => {
    expect(escapeProperty("a=b:c#d!e\\f")).toBe("a=b:c#d!e\\\\f");
    expect(escapeProperty(" lead")).toBe("\\ lead");
  });

  it("writes characters outside printable ASCII as \\uXXXX, since Gradle loads the file as ISO-8859-1", () => {
    // Properties.load(InputStream) reads Latin-1: a UTF-8 "ä" would arrive as two characters and
    // the password would be wrong at signing time. Properties.store escapes exactly like this.
    expect(escapeProperty("pässwörd")).toBe("p\\u00e4ssw\\u00f6rd");
    expect(escapeProperty("tab\there\nnew\rret\fff")).toBe("tab\\there\\nnew\\rret\\fff");
    expect(escapeProperty("日本")).toBe("\\u65e5\\u672c");
    const text = propertiesText({ storeFile: "k.jks", password: "pä\n", alias: "ü" });
    expect(text).toMatch(/^[ -~\n]*$/);
    expect(text).toContain("password=p\\u00e4\\n");
    expect(text).toContain("keyAlias=\\u00fc");
  });

  it("writes the properties Tauri's gradle expects with forward slashes", () => {
    const text = propertiesText({
      storeFile: ["C:", "x", "keystore.jks"].join("\\"),
      password: "p=w",
      alias: "forerunner",
    });
    expect(text).toContain("storeFile=C:/x/keystore.jks");
    expect(text).toContain("keyAlias=forerunner");
    expect(text).toContain("password=p=w");
    expect(text).toContain("storePassword=p=w");
    expect(text).toContain("keyPassword=p=w");
    expect(text.endsWith("\n")).toBe(true);
  });
});

describe("android-keystore from a secret", () => {
  it("decodes ANDROID_KEYSTORE_BASE64 and writes keystore.properties without printing the password", () => {
    const dir = tempDir();
    const bytes = randomBytes(300);
    const password = ["dev", "pass", randomBytes(6).toString("hex")].join("-"); // not-a-secret
    const lines: string[] = [];
    const { spawn, calls } = fakeKeytool();
    const res = setupKeystore({
      androidDir: dir,
      env: {
        ANDROID_KEYSTORE_BASE64: bytes.toString("base64"),
        ANDROID_KEYSTORE_PASSWORD: password,
      },
      log: (l: string) => lines.push(l),
      spawn,
    });
    expect(res.mode).toBe("secret");
    expect(readFileSync(join(dir, "keystore.jks")).equals(bytes)).toBe(true);
    const props = readFileSync(join(dir, "keystore.properties"), "utf8");
    expect(props).toContain(`password=${password}`);
    expect(props).toContain("keyAlias=forerunner");
    expect(lines.join("\n")).not.toContain(password);
    expect(lines.join("\n")).not.toContain(bytes.toString("base64").slice(0, 20));
    if (process.platform !== "win32") {
      expect(statSync(join(dir, "keystore.properties")).mode & 0o077).toBe(0);
    }
    // the decoded keystore, the alias and the password are checked with keytool before the
    // build, with an argv array, the password in the environment and never on the command line
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual([
      "-list",
      "-keystore",
      join(dir, "keystore.jks"),
      "-alias",
      "forerunner",
      "-storepass:env",
      "FORERUNNER_KEYSTORE_PASSWORD_TMP",
    ]);
    expect(calls[0]?.opts.env.FORERUNNER_KEYSTORE_PASSWORD_TMP).toBe(password);
    expect(calls[0]?.opts.shell).toBe(false);
    expect(lines.join("\n")).toContain("keytool");
  });

  it("honours ANDROID_KEYSTORE_ALIAS, in the properties and in the keytool check", () => {
    const dir = tempDir();
    const { spawn, calls } = fakeKeytool();
    const res = setupKeystore({
      androidDir: dir,
      env: {
        ANDROID_KEYSTORE_BASE64: randomBytes(64).toString("base64"),
        ANDROID_KEYSTORE_PASSWORD: "x".repeat(12),
        ANDROID_KEYSTORE_ALIAS: "upload",
      },
      log: () => {},
      spawn,
    });
    expect(res.alias).toBe("upload");
    expect(readFileSync(join(dir, "keystore.properties"), "utf8")).toContain("keyAlias=upload");
    expect(calls[0]?.args.slice(3, 5)).toEqual(["-alias", "upload"]);
  });

  it("fails before the build, leaving nothing behind, when keytool rejects the keystore, password or alias", () => {
    const dir = tempDir();
    const password = ["dev", "pass", randomBytes(6).toString("hex")].join("-"); // not-a-secret
    const env = {
      ANDROID_KEYSTORE_BASE64: randomBytes(300).toString("base64"),
      ANDROID_KEYSTORE_PASSWORD: password,
    };
    const { spawn } = fakeKeytool(() => ({
      status: 1,
      stderr: `keytool error: java.io.IOException: keystore password was incorrect (${password})`,
    }));
    let message = "";
    try {
      setupKeystore({ androidDir: dir, env, log: () => {}, spawn });
    } catch (e) {
      message = String(e);
    }
    expect(message).toMatch(/ANDROID_KEYSTORE_BASE64[\s\S]*keystore password was incorrect/);
    expect(message).toContain("[REDACTED]");
    expect(message).not.toContain(password);
    expect(existsSync(join(dir, "keystore.jks"))).toBe(false);
    expect(existsSync(join(dir, "keystore.properties"))).toBe(false);

    const missing = () => ({ status: null, stdout: "", stderr: "", error: new Error("ENOENT") });
    expect(() => setupKeystore({ androidDir: dir, env, log: () => {}, spawn: missing })).toThrow(
      /keytool could not be started/,
    );
    expect(existsSync(join(dir, "keystore.jks"))).toBe(false);
  });

  it("refuses to generate a development key when the secret is required (a release build)", () => {
    const dir = tempDir();
    const { spawn, calls } = fakeKeytool();
    expect(() =>
      setupKeystore({ androidDir: dir, env: {}, log: () => {}, spawn, requireSecret: true }),
    ).toThrow(/ANDROID_KEYSTORE_BASE64 is not set[\s\S]*release/);
    expect(calls).toHaveLength(0);
    expect(existsSync(join(dir, "keystore.jks"))).toBe(false);
    expect(existsSync(join(dir, "keystore.properties"))).toBe(false);
    // an existing development keystore is no substitute either
    const dev = tempDir();
    setupKeystore({ androidDir: dev, env: {}, log: () => {}, spawn });
    expect(() =>
      setupKeystore({ androidDir: dev, env: {}, log: () => {}, spawn, requireSecret: true }),
    ).toThrow(/ANDROID_KEYSTORE_BASE64 is not set/);
    // with the secret the flag changes nothing
    const res = setupKeystore({
      androidDir: dir,
      env: {
        ANDROID_KEYSTORE_BASE64: randomBytes(64).toString("base64"),
        ANDROID_KEYSTORE_PASSWORD: "x".repeat(12),
      },
      log: () => {},
      spawn,
      requireSecret: true,
    });
    expect(res.mode).toBe("secret");
  });

  it("fails without ANDROID_KEYSTORE_PASSWORD and never echoes the secret", () => {
    const dir = tempDir();
    const b64 = randomBytes(64).toString("base64");
    expect(() =>
      setupKeystore({ androidDir: dir, env: { ANDROID_KEYSTORE_BASE64: b64 }, log: () => {} }),
    ).toThrow(/ANDROID_KEYSTORE_PASSWORD is required/);
    try {
      setupKeystore({ androidDir: dir, env: { ANDROID_KEYSTORE_BASE64: b64 }, log: () => {} });
    } catch (e) {
      expect(String(e)).not.toContain(b64.slice(0, 16));
    }
    expect(existsSync(join(dir, "keystore.jks"))).toBe(false);
  });
});

describe("android-keystore bounds every keytool call and names it", () => {
  const LIST_CALL = "keytool -list (checking ANDROID_KEYSTORE_BASE64)";
  const GENERATE_CALL = "keytool -genkeypair (development key)";
  const escaped = (text: string) => text.replace(/[()]/g, "\\$&");
  const secretEnv = (password: string) => ({
    ANDROID_KEYSTORE_BASE64: randomBytes(300).toString("base64"),
    ANDROID_KEYSTORE_PASSWORD: password,
  });

  it("starts every keytool call with a bound and a kill signal, and logs each call by name with how long it took", () => {
    // A keytool that never answers held android.yml or release.yml until the job's own limit,
    // with nothing saying which call it was. Each call is bounded far above keytool's normal
    // 0.2 to 5 s and stopped for certain when the bound passes.
    expect(Number.isFinite(KEYTOOL_TIMEOUT_MS)).toBe(true);
    expect(KEYTOOL_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000);
    expect(KEYTOOL_TIMEOUT_MS).toBeLessThanOrEqual(300_000);
    let clock = 5_000;
    const { spawn, calls } = fakeKeytool(() => {
      clock += 1234;
      return { status: 0, stdout: "forerunner, Oct 25, 2026, PrivateKeyEntry," };
    });
    const lines: string[] = [];
    const password = ["dev", "pass", randomBytes(6).toString("hex")].join("-"); // not-a-secret
    setupKeystore({
      androidDir: tempDir(),
      env: secretEnv(password),
      log: (l: string) => lines.push(l),
      spawn,
      now: () => clock,
    });
    setupKeystore({
      androidDir: tempDir(),
      env: {},
      log: (l: string) => lines.push(l),
      spawn,
      now: () => clock,
    });
    expect(calls.map((c) => c.args[0])).toEqual(["-list", "-genkeypair"]);
    for (const call of calls) {
      expect(call.opts.timeout).toBe(KEYTOOL_TIMEOUT_MS);
      expect(call.opts.killSignal).toBe("SIGKILL");
      expect(call.opts.shell).toBe(false);
    }
    const text = lines.join("\n");
    expect(text).toMatch(new RegExp(`${escaped(LIST_CALL)} took 1234 ms`));
    expect(text).toMatch(new RegExp(`${escaped(GENERATE_CALL)} took 1234 ms`));
    expect(text).not.toContain(password);

    // a refusal says how long the call took, as a stall would show it
    const refused = fakeKeytool(() => {
      clock += 2345;
      return {
        status: 1,
        stderr: "keytool error: java.io.IOException: keystore password was incorrect",
      };
    });
    const listMessage = thrownBy(() =>
      setupKeystore({
        androidDir: tempDir(),
        env: secretEnv(password),
        log: () => {},
        spawn: refused.spawn,
        now: () => clock,
      }),
    );
    expect(listMessage).toMatch(/keytool -list exited with 1 after 2345 ms/);
    const genMessage = thrownBy(() =>
      setupKeystore({
        androidDir: tempDir(),
        env: {},
        log: () => {},
        spawn: refused.spawn,
        now: () => clock,
      }),
    );
    expect(genMessage).toMatch(
      /keytool exited with 1 \(keytool -genkeypair \(development key\), after 2345 ms\)/,
    );
  });

  it("stops a keytool that never answers at the bound: the error names the call and the bound, and nothing is left behind", () => {
    // A real process that hangs, started with exactly the options the script passes, so only the
    // script's own bound can stop it. It first writes the password it was given to stderr (a leak
    // the message must redact). It gives up by itself after HOLD_MS, so a script without a bound
    // does not hang the worker: the call then returns 0 late, as if keytool had succeeded, and
    // the test fails on the missing error.
    const HOLD_MS = 8_000;
    const BOUND_MS = 500;
    const password = ["dev", "pass", randomBytes(6).toString("hex")].join("-"); // not-a-secret
    const calls: KeytoolCall[] = [];
    const hanging = (cmd: string, args: string[], opts: KeytoolCall["opts"]) => {
      calls.push({ cmd, args, opts });
      return spawnSync(
        process.execPath,
        [
          "-e",
          `process.stderr.write("waiting " + (process.env.FORERUNNER_KEYSTORE_PASSWORD_TMP || "")); setTimeout(() => {}, ${HOLD_MS});`,
        ],
        opts,
      );
    };

    const secretDir = tempDir();
    const listMessage = thrownBy(() =>
      setupKeystore({
        androidDir: secretDir,
        env: secretEnv(password),
        log: () => {},
        spawn: hanging,
        keytoolTimeoutMs: BOUND_MS,
      }),
    );
    expect(listMessage).toMatch(new RegExp(`${escaped(LIST_CALL)} did not finish within 0\\.5 s`));
    expect(listMessage).not.toMatch(/could not be started/);
    expect(listMessage).not.toContain(password);
    expect(existsSync(join(secretDir, "keystore.jks"))).toBe(false);
    expect(existsSync(join(secretDir, "keystore.properties"))).toBe(false);

    const generatedDir = tempDir();
    const genMessage = thrownBy(() =>
      setupKeystore({
        androidDir: generatedDir,
        env: {},
        log: () => {},
        spawn: hanging,
        keytoolTimeoutMs: BOUND_MS,
      }),
    );
    expect(genMessage).toMatch(
      new RegExp(`${escaped(GENERATE_CALL)} did not finish within 0\\.5 s`),
    );
    expect(genMessage).not.toMatch(/could not be started/);
    expect(existsSync(join(generatedDir, "keystore.jks"))).toBe(false);
    expect(existsSync(join(generatedDir, "keystore.properties"))).toBe(false);
    expect(calls.map((c) => c.opts.timeout)).toEqual([BOUND_MS, BOUND_MS]);
  });

  it("reports a stopped call with keytool's output redacted, and a call ended by a signal as such, never as 'could not be started'", () => {
    const password = ["dev", "pass", randomBytes(6).toString("hex")].join("-"); // not-a-secret
    const stopped = fakeKeytool(() => ({
      status: null,
      signal: "SIGKILL",
      stderr: `Generating 2048-bit RSA key pair ${password}`,
      error: timedOutError(),
    }));
    const seconds = `${KEYTOOL_TIMEOUT_MS / 1000} s`;
    const secretDir = tempDir();
    const listMessage = thrownBy(() =>
      setupKeystore({
        androidDir: secretDir,
        env: secretEnv(password),
        log: () => {},
        spawn: stopped.spawn,
      }),
    );
    expect(listMessage).toContain(`${LIST_CALL} did not finish within ${seconds}`);
    expect(listMessage).toContain("[REDACTED]");
    expect(listMessage).not.toContain(password);
    expect(listMessage).not.toMatch(/could not be started/);
    expect(existsSync(join(secretDir, "keystore.jks"))).toBe(false);
    expect(existsSync(join(secretDir, "keystore.properties"))).toBe(false);

    // the generated key's password is random: the fake echoes it from the child's environment
    const generatedDir = tempDir();
    const echo = (_cmd: string, _args: string[], opts: KeytoolCall["opts"]) => ({
      status: null,
      signal: "SIGKILL",
      stdout: "",
      stderr: `Generating 2048-bit RSA key pair ${opts.env.FORERUNNER_KEYSTORE_PASSWORD_TMP}`,
      error: timedOutError(),
    });
    const genMessage = thrownBy(() =>
      setupKeystore({ androidDir: generatedDir, env: {}, log: () => {}, spawn: echo }),
    );
    expect(genMessage).toContain(`${GENERATE_CALL} did not finish within ${seconds}`);
    expect(genMessage).toContain("[REDACTED]");
    expect(genMessage).not.toMatch(/key pair [A-Za-z0-9_-]{20,}/);
    expect(genMessage).not.toMatch(/could not be started/);
    expect(existsSync(join(generatedDir, "keystore.jks"))).toBe(false);
    expect(existsSync(join(generatedDir, "keystore.properties"))).toBe(false);

    // ended by a signal from elsewhere (no bound passed): said as such, not "exited with null"
    const killed = fakeKeytool(() => ({ status: null, signal: "SIGTERM" }));
    const killedMessage = thrownBy(() =>
      setupKeystore({ androidDir: tempDir(), env: {}, log: () => {}, spawn: killed.spawn }),
    );
    expect(killedMessage).toMatch(
      new RegExp(`${escaped(GENERATE_CALL)} was ended by SIGTERM after \\d+ ms`),
    );
    expect(killedMessage).not.toMatch(/exited with null/);
  });
});

describe("android-keystore generated development key", () => {
  it.skipIf(!keytoolPresent)(
    "generates a keystore with keytool, keeps the password out of stdout, and is idempotent",
    () => {
      // Every line the five setupKeystore calls log, each with the wall clock it arrived at: the
      // script logs each real keytool call with how long it took. When this case fails (on
      // windows-latest, CI 48023368569, it timed out at 20.6 s against 2.2 to 5 s in every
      // other run, its body having finished), the failure prints them, so the slow call and its
      // time can be read beside the other workers' log lines.
      const timeline: string[] = [`${new Date().toISOString()} case started`];
      const traced =
        (step: string, into?: string[]) =>
        (line: string): void => {
          into?.push(line);
          timeline.push(`${new Date().toISOString()} [${step}] ${line}`);
        };
      onTestFailed(() => {
        timeline.push(`${new Date().toISOString()} case failed`);
        console.error(
          `android-keystore: the real keytool calls of this case, by wall clock:\n${timeline.join("\n")}`,
        );
      });
      const dir = tempDir();
      const lines: string[] = [];
      const first = setupKeystore({
        androidDir: dir,
        env: { JAVA_HOME: process.env.JAVA_HOME ?? "" },
        log: traced("generate", lines),
      });
      expect(first.mode).toBe("generated");
      expect(existsSync(join(dir, "keystore.jks"))).toBe(true);
      const props = readFileSync(join(dir, "keystore.properties"), "utf8");
      const password = /^password=(.+)$/m.exec(props)?.[1];
      expect(password).toBeTruthy();
      expect(password?.length).toBeGreaterThan(20);
      expect(lines.join("\n")).not.toContain(password as string);
      expect(lines.join("\n")).toContain("NOTE");
      expect(lines.join("\n")).toContain("not for distribution");
      const firstBytes = readFileSync(join(dir, "keystore.jks"));
      const kept: string[] = [];
      const second = setupKeystore({ androidDir: dir, env: {}, log: traced("kept", kept) });
      expect(second.mode).toBe("existing");
      expect(readFileSync(join(dir, "keystore.jks")).equals(firstBytes)).toBe(true);
      // the kept key may be a generated one or the release key of an earlier run with the secret
      expect(kept.join("\n")).toContain("keeping the existing keystore");
      expect(kept.join("\n")).toContain("earlier run with the secret");

      // the generated keystore offered as the secret passes the real keytool check; a wrong
      // password or alias is found here, in a second, not inside Gradle at the end of the build
      const secretEnv = {
        JAVA_HOME: process.env.JAVA_HOME ?? "",
        ANDROID_KEYSTORE_BASE64: firstBytes.toString("base64"),
        ANDROID_KEYSTORE_PASSWORD: password as string,
      };
      const viaSecret = setupKeystore({
        androidDir: tempDir(),
        env: secretEnv,
        log: traced("secret"),
      });
      expect(viaSecret.mode).toBe("secret");
      const wrongPassword = tempDir();
      expect(() =>
        setupKeystore({
          androidDir: wrongPassword,
          env: { ...secretEnv, ANDROID_KEYSTORE_PASSWORD: `${password}-wrong` },
          log: traced("wrong password"),
        }),
      ).toThrow(/password/i);
      expect(existsSync(join(wrongPassword, "keystore.properties"))).toBe(false);
      expect(() =>
        setupKeystore({
          androidDir: tempDir(),
          env: { ...secretEnv, ANDROID_KEYSTORE_ALIAS: "nope" },
          log: traced("wrong alias"),
        }),
      ).toThrow(/nope/);

      // each of the four real keytool calls was logged with its time, and no line carries the
      // password
      const timed = timeline.filter((l) =>
        /android-keystore: keytool -\w+ \(.*\) took \d+ ms/.test(l),
      );
      expect(timed.map((l) => /keytool (-\w+)/.exec(l)?.[1])).toEqual([
        "-genkeypair",
        "-list",
        "-list",
        "-list",
      ]);
      expect(timeline.join("\n")).not.toContain(password as string);
    },
  );

  it("redacts the password from a keytool failure and reports a missing keytool clearly", () => {
    const dir = tempDir();
    let genArgs: string[] = [];
    const leaky = (_cmd: string, args: string[], opts: { env: Record<string, string> }) => {
      genArgs = args;
      return {
        status: 1,
        stdout: "",
        stderr: `boom ${opts.env.FORERUNNER_KEYSTORE_PASSWORD_TMP}`,
        error: undefined,
      };
    };
    let message = "";
    try {
      setupKeystore({ androidDir: dir, env: {}, log: () => {}, spawn: leaky });
    } catch (e) {
      message = String(e);
    }
    expect(message).toContain("keytool exited with 1");
    expect(message).toContain("[REDACTED]");
    expect(message).not.toMatch(/boom [A-Za-z0-9_-]{20,}/);
    // the generated key carries the DN the verifier refuses on a release
    expect(genArgs[genArgs.indexOf("-dname") + 1]?.startsWith(`${DEVELOPMENT_CERT_CN},`)).toBe(
      true,
    );
    expect(DEVELOPMENT_CERT_CN).toBe("CN=Forerunner development key");

    const missing = () => ({ status: null, stdout: "", stderr: "", error: new Error("ENOENT") });
    expect(() =>
      setupKeystore({ androidDir: dir, env: {}, log: () => {}, spawn: missing }),
    ).toThrow(/keytool could not be started/);
  });
});

describe("the Android project's release signing config (build.gradle.kts)", () => {
  // Tauri keeps gen/android/app/build.gradle.kts after `android init` (only tauri.build.gradle.kts
  // and tauri.properties are regenerated, see gen/android/.gitignore), so the signing config
  // lives in the committed file and must read what scripts/android-keystore.mjs writes.
  const gradle = read("apps", "mobile", "src-tauri", "gen", "android", "app", "build.gradle.kts");
  const releaseBlock = gradle.slice(gradle.indexOf('getByName("release")'));

  it("loads keystore.properties from the Android project root only when it exists", () => {
    expect(gradle).toContain(`rootProject.file("${PROPERTIES_FILE}")`);
    expect(gradle).toMatch(/keystorePropertiesFile\.exists\(\)/);
    // the properties are loaded the way tauri.properties is, with the stream closed
    expect(gradle).toMatch(/keystorePropertiesFile\.inputStream\(\)\.use \{ load\(it\) \}/);
  });

  it("declares a release signing config from the keys the keystore script writes", () => {
    expect(gradle).toMatch(/signingConfigs\s*\{[\s\S]*?create\("release"\)/);
    const written = propertiesText({ storeFile: "k.jks", password: "p", alias: "a" });
    for (const key of ["storeFile", "keyAlias", "storePassword", "keyPassword"]) {
      expect(written).toMatch(new RegExp(`^${key}=`, "m"));
      expect(gradle).toContain(`keystoreProperty("${key}")`);
    }
    // the store file is resolved against the Android project root, where the script writes it
    expect(gradle).toMatch(/storeFile = rootProject\.file\(keystoreProperty\("storeFile"\)\)/);
    // a half-written properties file fails the build with the key named, never silently
    expect(gradle).toMatch(/fun keystoreProperty\(name: String\): String/);
    expect(gradle).toMatch(/getProperty\(name\)\s*\?:\s*error\(/);
  });

  it("signs the release build type with it and says so when the file is missing", () => {
    expect(releaseBlock).toMatch(
      /signingConfig\s*=\s*[^\n]*signingConfigs\.getByName\("release"\)/,
    );
    expect(releaseBlock).toMatch(/logger\.warn\(/);
    expect(releaseBlock).toContain("scripts/android-keystore.mjs");
  });

  it("keeps the Tauri-generated content intact", () => {
    expect(gradle).toContain('id("rust")');
    expect(gradle).toContain('file("tauri.properties")');
    expect(gradle).toContain('apply(from = file("tauri.build.gradle.kts"))');
    expect(gradle).toContain('rootDirRel = "../../../"');
    expect(gradle).toContain('namespace = "app.forerunner.mobile"');
    // the debug build type stays as generated (debug key, debuggable, JNI symbols kept)
    const debugBlock = gradle.slice(
      gradle.indexOf('getByName("debug")'),
      gradle.indexOf('getByName("release")'),
    );
    expect(debugBlock).toContain("isDebuggable = true");
    expect(debugBlock).not.toContain("signingConfig");
  });

  it("never carries a password or a store path itself", () => {
    expect(gradle).not.toMatch(/(?:storePassword|keyPassword)\s*=\s*"/);
    expect(gradle).not.toMatch(/\.jks/);
  });
});

describe("the workflows verify the release APK signature", () => {
  for (const workflow of ["android.yml", "release.yml"]) {
    it(`${workflow}: keystore, then the build, then apksigner through scripts/android-apk-verify.mjs`, () => {
      const text = read(".github", "workflows", workflow);
      const keystore = text.indexOf("node scripts/android-keystore.mjs");
      const build = text.indexOf("tauri android build --apk");
      const verify = text.indexOf("node scripts/android-apk-verify.mjs");
      expect(keystore).toBeGreaterThan(-1);
      expect(build).toBeGreaterThan(keystore);
      expect(verify).toBeGreaterThan(build);
      // the verify step is a plain run step (no `continue-on-error`, no `if:` that could skip it)
      const step = text.slice(
        text.lastIndexOf("\n      - ", verify),
        text.indexOf("\n      - ", verify),
      );
      expect(step).not.toMatch(/continue-on-error|\bif:/);
      // the artefact upload comes after the verification, so an unsigned APK is never uploaded
      expect(text.indexOf("upload-artifact", verify)).toBeGreaterThan(verify);
      // build-tools (apksigner) are installed by the job
      expect(text).toContain("build-tools;34.0.0");
    });

    it(`${workflow}: the SDK setup action names its packages (the legacy "tools" package is gone, cb6097e)`, () => {
      const text = read(".github", "workflows", workflow);
      const uses = [...text.matchAll(/android-actions\/setup-android/g)].map((m) => m.index);
      expect(uses.length).toBeGreaterThan(0);
      for (const at of uses) {
        const step = text.slice(
          text.lastIndexOf("\n      - ", at),
          text.indexOf("\n      - ", at + 1),
        );
        expect(step).toMatch(/packages:\s*platform-tools/);
      }
    });
  }

  it("release.yml requires the release keystore secret and refuses the development key; android.yml allows it", () => {
    const release = read(".github", "workflows", "release.yml");
    const android = read(".github", "workflows", "android.yml");
    // a v* tag never ships the build-generated key: the keystore step fails without the secret
    // and the verifier refuses the development key's certificate after the build
    expect(release).toMatch(/node scripts\/android-keystore\.mjs --require-secret\s*\n/);
    expect(release).toMatch(/node scripts\/android-apk-verify\.mjs\s*\n/);
    expect(release).not.toContain("--allow-development-key");
    expect(release).not.toContain("--allow-debug");
    // the PR and push workflow (also fork PRs, whose secrets are empty) builds with the
    // development key and says so; the debug key is refused there too
    expect(android).not.toContain("--require-secret");
    expect(android).toMatch(/node scripts\/android-apk-verify\.mjs --allow-development-key\s*\n/);
    expect(android).not.toContain("--allow-debug");
  });
});
