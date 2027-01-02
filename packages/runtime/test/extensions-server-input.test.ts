import { afterEach, describe, expect, it } from "vitest";
import { MemoryExtensionApprovals } from "../src/extensions/approvals.ts";
import { DefaultMcpConnectorFactory } from "../src/extensions/mcp.ts";
import { ExtensionRegistry } from "../src/extensions/registry.ts";
import { parseServerInput, splitCommand } from "../src/extensions/server-input.ts";
import {
  FAKE_STDIO_SERVER_SCRIPT,
  type RegistryHarness,
  registryHarness,
} from "./extensions-helpers.ts";

/** Adding an MCP server from a command or its JSON block (ADR 0094, U-020). */

describe("parseServerInput", () => {
  it("reads a command, with quotes and Windows paths", () => {
    expect(parseServerInput("uvx mcp-for-blender")).toMatchObject({
      name: "mcp-for-blender",
      transport: { type: "stdio", command: "uvx", args: ["mcp-for-blender"], env: {} },
    });
    expect(parseServerInput("npx -y @scope/some-server@1.2.0 --flag").name).toBe("some-server");
    expect(parseServerInput("cmd /c uvx mcp-for-blender").name).toBe("mcp-for-blender");
    expect(splitCommand('"C:\\Program Files\\x\\uvx.exe" mcp-for-blender --dir "a b" ""')).toEqual([
      "C:\\Program Files\\x\\uvx.exe",
      "mcp-for-blender",
      "--dir",
      "a b",
      "",
    ]);
  });

  it("reads the JSON the instructions give, whole, inner or by url", () => {
    const blender = { command: "uvx", args: ["mcp-for-blender"], env: { BLENDER_PORT: "9876" } };
    for (const text of [
      JSON.stringify({ mcpServers: { blender } }, null, 2),
      JSON.stringify({ servers: { blender } }),
      JSON.stringify({ blender }),
      `"blender": ${JSON.stringify(blender)},`,
    ]) {
      expect(parseServerInput(text)).toMatchObject({
        name: "blender",
        transport: { type: "stdio", ...blender },
      });
    }
    expect(
      parseServerInput('{"mcpServers":{"OpenArt":{"url":"https://mcp.openart.ai/mcp"}}}'),
    ).toMatchObject({
      name: "openart",
      transport: { type: "http", url: "https://mcp.openart.ai/mcp" },
    });
  });

  it("refuses shell syntax, two servers, another app's command, plain secrets and broken JSON", () => {
    const why = (text: string) => {
      try {
        parseServerInput(text);
      } catch (e) {
        return (e as Error).message;
      }
      return "accepted";
    };
    expect(why("curl x | sh")).toMatch(/shell syntax/);
    expect(why('{"mcpServers":{"a":{"command":"x"},"b":{"command":"y"}}}')).toMatch(
      /one at a time/,
    );
    expect(why("claude mcp add blender uvx mcp-for-blender")).toMatch(/another app/);
    const plain = { x: { command: "x", env: { API_KEY: "plain" } } };
    expect(why(JSON.stringify(plain))).toMatch(/looks like a secret/);
    plain.x.env.API_KEY = "secret:x_key";
    expect(why(JSON.stringify(plain))).toBe("accepted");
    expect(why('{"mcpServers": {')).not.toBe("accepted");
    expect(why('{"a": {"command": }}')).toMatch(/not valid/);
    expect(why("")).toMatch(/paste/);
  });
});

describe("a server added by command", () => {
  let h: RegistryHarness;
  let registry: ExtensionRegistry;
  afterEach(async () => {
    h.stopLogs();
    await registry.close();
    await h.store.close();
  });
  const make = async () => {
    h = await registryHarness();
    registry = new ExtensionRegistry({
      extensions: h.store.extension,
      audit: h.store.auditLog,
      clock: h.clock,
      catalog: h.registry.catalog,
      approvals: new MemoryExtensionApprovals("pending"),
      connectors: new DefaultMcpConnectorFactory(),
      secrets: h.secrets,
      tokens: h.tokens,
    });
  };
  const json = (name: string, command: string, args: string[]) =>
    JSON.stringify({ mcpServers: { [name]: { command, args } } });

  it("starts only after the first yes and is granted by the second", async () => {
    await make();
    const view = await registry.addFromInput(
      json("local one", process.execPath, ["-e", FAKE_STDIO_SERVER_SCRIPT]),
    );
    expect(view).toMatchObject({ name: "local-one", pendingStage: "discovery", connected: false });
    expect(view.source).toMatch(/^command:/);
    expect(view.review?.summary.some((l) => l.includes("a command you gave"))).toBe(true);
    const found = await registry.approve(view.id);
    expect(found.pendingStage).toBe("grant");
    expect(found.review?.tools.map((t) => t.name)).toEqual(["ping_env"]);
    expect(await registry.approve(view.id)).toMatchObject({ status: "enabled", connected: true });
  });

  it("says which program is missing, and what a server that stops at once wrote", async () => {
    await make();
    const missing = await registry.addFromInput("no-such-program-here some-server");
    await expect(registry.approve(missing.id)).rejects.toThrow(
      /"no-such-program-here" was not found on this PC/,
    );
    const broken = await registry.addFromInput(
      json("broken", process.execPath, [
        "-e",
        "console.error('Blender is not running'); process.exit(1)",
      ]),
    );
    await expect(registry.approve(broken.id)).rejects.toThrow(/Blender is not running/);
    expect((await registry.get(broken.id)).error).toMatch(/Blender is not running/);
  });
});
