import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "@forerunner/platform";
import { afterAll, describe, expect, it } from "vitest";
import { planTries, TRY_FOLDER } from "../src/loop/try-plan.ts";
import { COMMAND_KEEPS_RUNNING_MS, runTries, SERVER_START_MS } from "../src/loop/try-run.ts";
import { FakeSandbox } from "../src/sandbox/fake.ts";
import { ProcessSandbox } from "../src/sandbox/process.ts";

/**
 * What a try leaves running once it is stopped (validation rule 4): a server try started the
 * task's server, and Stop, a session's end or the try's own time limit must take it down with
 * everything it started. Before, the driver started the server in a process group of its own,
 * the sandbox's kill reached only the driver, and the server kept listening on the person's
 * computer (the review of fix/verification, probe-abort).
 */
const folders: string[] = [];
const pids: number[] = [];
afterAll(() => {
  // A failed case leaves nothing behind for the next one either.
  for (const pid of pids) {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // gone
    }
  }
  for (const f of folders) rmSync(f, { recursive: true, force: true });
});

function dir(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  folders.push(d);
  return d;
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function waitFor(cond: () => boolean, ms: number, what: () => string): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(what());
}

/**
 * A server whose routes answer after 4 s (inside the 5 s a call gets) and that starts a child of
 * its own, as a dev server's watcher does. It writes both process ids outside the task's folder
 * once it listens.
 */
function slowServer(pidFile: string): string {
  return [
    'const { spawn } = require("child_process");',
    'const http = require("http");',
    'const helper = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });',
    "http.createServer((req, res) => {",
    '  setTimeout(() => { res.writeHead(200, { "content-type": "text/plain" }); res.end("ok"); }, 4000);',
    "}).listen(process.env.PORT || 3000, () => {",
    `  require("fs").writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify([process.pid, helper.pid]));`,
    "});",
    "",
  ].join("\n");
}

function serverPlan(root: string) {
  return planTries({
    changedFiles: ["slow.js"],
    root,
    brief: {
      title: "Write slow.js",
      outcome: "A tiny HTTP API in slow.js",
      criteria: ["GET /a answers 200", "GET /b answers 200", "GET /c answers 200"],
    },
  });
}

function startedPids(pidFile: string): number[] {
  const list = JSON.parse(readFileSync(pidFile, "utf8")) as number[];
  pids.push(...list);
  return list;
}

describe("a try in the task's sandbox: what it leaves running, how it ends, what is no problem", () => {
  it("stopped while its routes are called (Stop, a session's end): the server and its child are gone, and the stop is a stop, not a failed try", async () => {
    const root = dir("fr try stop ");
    const pidFile = join(dir("fr try pids "), "pids.json");
    writeFileSync(join(root, "slow.js"), slowServer(pidFile));
    const sandbox = await ProcessSandbox.create({
      worktree: root,
      limits: { timeoutMs: 120_000 },
      network: { mode: "none" },
    });
    const stop = new AbortController();
    const ran = runTries(serverPlan(root), {
      sandbox,
      root,
      node: process.execPath,
      signal: stop.signal,
    });
    let settled = false;
    ran.then(
      () => (settled = true),
      () => (settled = true),
    );
    await waitFor(
      () => existsSync(pidFile) || settled,
      20_000,
      () => "the server did not listen within 20 s",
    );
    expect(settled).toBe(false);
    const started = startedPids(pidFile);
    // It is being called now (its first route answers after 4 s): the person stops.
    await new Promise((r) => setTimeout(r, 300));
    stop.abort(new Error("session stopped"));
    await expect(ran).rejects.toThrow(/stopped/);
    await sandbox.destroy();
    await waitFor(
      () => started.every((pid) => !alive(pid)),
      10_000,
      () => `still running 10 s after the stop: ${started.filter(alive).join(", ")}`,
    );
    expect(existsSync(join(root, TRY_FOLDER))).toBe(false);
  }, 60_000);

  it("a command stopped while it runs is a stop, not a command that 'exited with code null'", async () => {
    const root = dir("fr try stop cmd ");
    writeFileSync(join(root, "wait.js"), "setTimeout(() => console.log('done'), 30000);\n");
    const sandbox = await ProcessSandbox.create({
      worktree: root,
      limits: { timeoutMs: 120_000 },
      network: { mode: "none" },
    });
    const plan = planTries({
      changedFiles: ["wait.js"],
      root,
      brief: { title: "Write wait.js", outcome: "", criteria: ["`node wait.js` prints done"] },
    });
    expect(plan.commands.map((c) => c.target)).toEqual(["node wait.js"]);
    const stop = new AbortController();
    const ran = runTries(plan, { sandbox, root, node: process.execPath, signal: stop.signal });
    await new Promise((r) => setTimeout(r, 500));
    stop.abort(new Error("session stopped"));
    await expect(ran).rejects.toThrow(/stopped/);
    await sandbox.destroy();
  }, 60_000);

  it("a server whose program is not installed is not tried, and the review says so (the guard passes the reason on)", async () => {
    const root = dir("fr try missing ");
    writeFileSync(join(root, "app.py"), "print('hi')\n");
    const sandbox = await ProcessSandbox.create({
      worktree: root,
      limits: { timeoutMs: 120_000 },
      network: { mode: "none" },
    });
    const out = await runTries(
      {
        commands: [],
        servers: [
          {
            kind: "server",
            target: "python9 app.py",
            argv: ["python9", "app.py"],
            file: "app.py",
            ports: [],
            routes: [{ path: "/", documented: false }],
            skippedRoutes: [],
            source: "the brief",
            expected: true,
          },
        ],
        notTried: [],
      },
      { sandbox, root, node: process.execPath },
    );
    await sandbox.destroy();
    expect(out).toEqual({
      tried: [],
      notTried: ["python9 app.py was not tried: python9 is not installed where the work is tried"],
    });
  }, 60_000);

  // What a server that never listened did is said as it happened: one that ends by itself
  // (exit 0: the file only exports its app) ended at once, and one the try stopped after its 15 s
  // did not stop by itself. Before, the first read "did not listen on a port within 15 s" and the
  // second "it stopped before it listened (exit SIGKILL)" (exit 1 on Windows, where taskkill ends
  // it), a problem that sent the task back for an exit of the try's own making.
  it.each([
    [
      "ends at once without listening (it only exports the app)",
      'module.exports = require("http").createServer(() => {});\n',
      "node app.js was not tried: it ended (exit 0) without listening on a port, so its routes were not called",
    ],
    [
      "never listens and is stopped by the try",
      "setInterval(() => {}, 1000);\n",
      `node app.js was not tried: it was started but did not listen on a port within ${SERVER_START_MS / 1000} s, so its routes were not called`,
    ],
  ])(
    "a server file that %s is not tried, and the line says what happened",
    async (_what, code, line) => {
      const root = dir("fr try no listen ");
      writeFileSync(join(root, "app.js"), code);
      const sandbox = await ProcessSandbox.create({
        worktree: root,
        limits: { timeoutMs: 120_000 },
        network: { mode: "none" },
      });
      const out = await runTries(
        {
          commands: [],
          servers: [
            {
              kind: "server",
              target: "node app.js",
              argv: ["node", "app.js"],
              file: "app.js",
              ports: [],
              routes: [{ path: "/", documented: false }],
              skippedRoutes: [],
              source: "its code",
              expected: true,
            },
          ],
          notTried: [],
        },
        { sandbox, root, node: process.execPath },
      );
      await sandbox.destroy();
      expect(out).toEqual({ tried: [], notTried: [line] });
    },
    60_000,
  );

  it("a command the brief says keeps running (a watcher) is stopped after a few seconds, and that is no problem", async () => {
    const root = dir("fr try watch ");
    writeFileSync(
      join(root, "watch.js"),
      "console.log('watching ' + process.argv[2]);\nsetInterval(() => {}, 1000);\n",
    );
    const sandbox = await ProcessSandbox.create({
      worktree: root,
      limits: { timeoutMs: 120_000 },
      network: { mode: "none" },
    });
    const plan = planTries({
      changedFiles: ["watch.js"],
      root,
      brief: {
        title: "Write watch.js",
        outcome: "",
        criteria: [
          "`node watch.js <dir>` watches the folder and prints each change until you stop it",
        ],
      },
    });
    expect(plan.commands.map((c) => [c.target, c.keepsRunning])).toEqual([
      ["node watch.js <dir>", true],
    ]);
    const out = await runTries(plan, { sandbox, root, node: process.execPath });
    expect(out.notTried).toEqual([]);
    expect(out.tried[0]).toMatchObject({ ok: true, blocking: false });
    expect(out.tried[0]?.output).toContain(
      `it kept running, as the brief says; it was stopped after ${COMMAND_KEEPS_RUNNING_MS / 1000} s`,
    );
    expect(out.tried[0]?.output).toContain("watching .forerunner-try/sample-folder");
    await sandbox.destroy();
  }, 60_000);

  it("on Windows, a python3 that is only the Microsoft Store's alias (exit 9009) is 'not installed', not a failed command", async () => {
    const root = dir("fr try alias ");
    writeFileSync(join(root, "cli.py"), "import sys\nprint('Hello, ' + sys.argv[1])\n");
    const sandbox = new FakeSandbox({
      worktree: root,
      defaultResult: {
        code: 9009,
        stderr:
          "Python was not found; run without arguments to install from the Microsoft Store, or disable this shortcut from Settings > Manage App Execution Aliases.\r\n",
      },
    });
    const plan = planTries({
      changedFiles: ["cli.py"],
      root,
      brief: { title: "Write cli.py", outcome: "", criteria: ["`python3 cli.py <name>` greets"] },
    });
    const out = await runTries(plan, { sandbox, root, node: "node" });
    expect(out).toEqual({
      tried: [],
      notTried: [
        "python3 cli.py <name> was not tried: python3 is not installed where the work is tried",
      ],
    });
  });

  it("out of time (the sandbox's limit): the server and its child are gone, and the review says the try did not finish", async () => {
    const root = dir("fr try limit ");
    const pidFile = join(dir("fr try pids "), "pids.json");
    writeFileSync(join(root, "slow.js"), slowServer(pidFile));
    // A lease whose time limit ends while the server is being called.
    const sandbox = await ProcessSandbox.create({
      worktree: root,
      limits: { timeoutMs: 3_000 },
      network: { mode: "none" },
    });
    const out = await runTries(serverPlan(root), { sandbox, root, node: process.execPath });
    await sandbox.destroy();
    expect(out.tried).toEqual([]);
    expect(out.notTried).toEqual([
      "node slow.js was not tried: the try did not finish (it ran out of time)",
    ]);
    // The driver was killed after the server listened, or before: either way nothing stays.
    if (existsSync(pidFile)) {
      const started = startedPids(pidFile);
      await waitFor(
        () => started.every((pid) => !alive(pid)),
        10_000,
        () =>
          `still running 10 s after the try ran out of time: ${started.filter(alive).join(", ")}`,
      );
    }
    expect(existsSync(join(root, TRY_FOLDER))).toBe(false);
  }, 60_000);
});

/**
 * U-114: the review's try writes its sample input with the sandbox's own writer, on this
 * computer, into the task's folder. A run can leave `.forerunner-try` as a link to the folder's
 * git; the sample then landed in `.git`, where git reads it at Forerunner's next command there.
 * The writer refuses any path in a git folder, through a link too, and the review says the
 * command was not tried and why.
 */
describe("a try's sample input is never written into the folder's git (U-114)", () => {
  it.skipIf(process.platform === "win32")(
    "the try's folder linked to .git by the run: the sample is refused, the review says so, .git holds nothing new",
    async () => {
      const root = dir("fr try git ");
      writeFileSync(
        join(root, "wc.js"),
        "const t = require('fs').readFileSync(process.argv[2], 'utf8');\nconsole.log(t.split(/\\s+/).filter(Boolean).length);\n",
      );
      mkdirSync(join(root, ".git"));
      symlinkSync(".git", join(root, TRY_FOLDER));
      const sandbox = await ProcessSandbox.create({
        worktree: root,
        limits: { timeoutMs: 120_000 },
        network: { mode: "none" },
      });
      const plan = planTries({
        changedFiles: ["wc.js"],
        root,
        brief: {
          title: "Write wc.js",
          outcome: "",
          criteria: ["`node wc.js notes.txt` prints how many words notes.txt has"],
        },
      });
      expect(plan.commands.flatMap((c) => c.samples.map((s) => s.path))).toEqual([
        `${TRY_FOLDER}/notes.txt`,
      ]);
      const out = await runTries(plan, { sandbox, root, node: process.execPath });
      expect(out.tried).toEqual([]);
      expect(out.notTried).toHaveLength(1);
      expect(out.notTried[0]).toContain(
        "node wc.js notes.txt was not tried: its sample input could not be written (sandbox path refused (inside a git folder, which is read-only for a run)",
      );
      expect(existsSync(join(root, ".git", "notes.txt"))).toBe(false);
      await sandbox.destroy();
    },
    60_000,
  );
});

/**
 * U-114 review, round 2: the try's driver goes to a fixed path in the task's folder
 * (`.forerunner-try/serve.cjs`), where a run can leave a named pipe (`mkfifo`). The sandbox's
 * writer opened it to write and waited there for a reader, synchronously, so the daemon's whole
 * event loop stood still (no timer, no request, no other session) until something read the
 * pipe. The writer now refuses anything that is not a plain file at once, and the review says
 * the try could not be prepared.
 */
describe("a named pipe the run left at the try's driver path never stops the daemon (U-114)", () => {
  it.skipIf(process.platform === "win32")(
    "the server try is not tried, at once, and the review says why",
    async () => {
      const root = dir("fr try fifo ");
      writeFileSync(join(root, "slow.js"), slowServer(join(dir("fr try fifo pids "), "pids.json")));
      mkdirSync(join(root, TRY_FOLDER));
      const fifo = join(root, TRY_FOLDER, "serve.cjs");
      execFileSync("mkfifo", [fifo]);
      // Something reads the pipe after 3 s, so the run before this fix, which waited for a
      // reader, ends too.
      const reader = spawn(
        process.execPath,
        ["-e", `setTimeout(() => require("fs").readFileSync(${JSON.stringify(fifo)}), 3000);`],
        { stdio: "ignore" },
      );
      const sandbox = await ProcessSandbox.create({
        worktree: root,
        limits: { timeoutMs: 5_000 },
        network: { mode: "none" },
      });
      try {
        const plan = serverPlan(root);
        expect(plan.servers.map((s) => s.target)).toHaveLength(1);
        const t0 = Date.now();
        const out = await runTries(plan, { sandbox, root, node: process.execPath });
        const ms = Date.now() - t0;
        expect(out.tried).toEqual([]);
        expect(out.notTried).toEqual([
          expect.stringContaining(
            "was not tried: the try could not be prepared (sandbox path refused (not a plain file: a named pipe, a socket or a device): .forerunner-try/serve.cjs)",
          ),
        ]);
        // Refused at once: no wait for the reader that comes after 3 s.
        expect(ms).toBeLessThan(2_000);
      } finally {
        reader.kill("SIGKILL");
        await sandbox.destroy();
      }
    },
    60_000,
  );
});

/**
 * U-114 follow-up: the sandbox's writer walks the driver's path one name at a time and gives up
 * on a loop of links, or on folders on the way that keep changing while it writes. It threw a
 * plain Error then ("too many links or changes on the way to .forerunner-try/serve.cjs", code
 * ELOOP), and the review passed those file system words on. The run leaves the try's folder as
 * a loop only the walk meets: `.forerunner-try` is `missing/../m/../back`, so the checks before
 * the write stop at `missing`, not there yet, and read the rest by its text (`back`, not there
 * either); the walk makes `missing`, follows `m` into `sub/deep`, back up into `sub`, and
 * `sub/back` leads to `.forerunner-try` again. The writer refuses it now, path_not_allowed, and
 * the review says the try could not be prepared, in words that say why.
 */
describe("the try's folder left as a loop of links only the write's walk meets (U-114)", () => {
  it.skipIf(process.platform === "win32")(
    "the server try is not tried, and the review says the way to the driver kept changing or loops; nothing is written",
    async () => {
      const root = dir("fr try loop ");
      writeFileSync(join(root, "slow.js"), slowServer(join(dir("fr try loop pids "), "pids.json")));
      mkdirSync(join(root, "sub", "deep"), { recursive: true });
      symlinkSync(join("sub", "deep"), join(root, "m"));
      symlinkSync(join("..", TRY_FOLDER), join(root, "sub", "back"));
      // Joined by hand: `join` would read the ".." and leave `back`.
      symlinkSync(["missing", "..", "m", "..", "back"].join(sep), join(root, TRY_FOLDER));
      const sandbox = await ProcessSandbox.create({
        worktree: root,
        limits: { timeoutMs: 5_000 },
        network: { mode: "none" },
      });
      try {
        const plan = serverPlan(root);
        expect(plan.servers.map((s) => s.target)).toHaveLength(1);
        const out = await runTries(plan, { sandbox, root, node: process.execPath });
        expect(out.tried).toEqual([]);
        expect(out.notTried).toEqual([
          expect.stringContaining(
            "was not tried: the try could not be prepared (sandbox path refused (the folders on the way to it kept changing while it was being written, or the links on the way lead round in a loop; nothing was written): .forerunner-try/serve.cjs)",
          ),
        ]);
        for (const p of [
          ["back"],
          ["serve.cjs"],
          ["sub", "serve.cjs"],
          ["sub", "deep", "serve.cjs"],
        ])
          expect(existsSync(join(root, ...p)), p.join("/")).toBe(false);
      } finally {
        await sandbox.destroy();
      }
    },
    60_000,
  );
});
