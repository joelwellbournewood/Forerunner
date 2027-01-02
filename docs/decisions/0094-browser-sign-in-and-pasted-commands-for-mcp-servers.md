# 0094 — Browser sign-in and pasted commands for MCP servers

Date: 2027-01-02
Status: accepted

## Context

The owner could not add two ordinary MCP servers (U-019, U-020). OpenArt's is remote and answers
401 until a person signs in on its own page; Forerunner had no sign-in and said only "did not
connect". Blender's runs on the PC and is given as a command (`uvx mcp-for-blender`) or a JSON
block; the Add dialog took a web address only.

## Decision

1. **Sign-in is the MCP authorization flow**, through the SDK's `auth()`: the server's 401 names
   its metadata (RFC 9728), the app registers itself (dynamic client registration), and the
   browser returns an authorization code with PKCE (S256) to the daemon. `extensions/oauth.ts`.
2. **It starts only on the human's click, after their first yes.** A 401 at discovery is not a
   failure: the row stays pending at `discovery` with `signIn: "needed"`. After the sign-in,
   discovery goes on by itself and the grant is asked as before. Both approvals stay.
3. **The browser returns to the daemon**: `GET /extensions/oauth/callback` on 127.0.0.1. It is
   the second route without the daemon token (after `/health`); its proof is a random, single-use
   `state` that lives ten minutes in memory. Only that exact path and method are exempt.
4. **The sign-in is stored in the vault** under `forerunner.mcp_oauth.<id>`. The reserved prefix
   means no extension, run token or `secret:` reference can name it. Rows, audit, events and logs
   never carry it; tool output is redacted with its values; removing the extension deletes it.
5. **Renewal is Forerunner's own**, in the fetch given to the SDK's transport, one at a time per
   extension. The SDK renews per request, and servers that rotate refresh tokens end the sign-in
   when two calls renew at once. A token goes to the server's own origin only. When the server
   ended the sign-in, the connector is switched off with `signIn: "needed"`.
6. **One box takes an address, a command or JSON** (`{ server }` on `POST /extensions`,
   `server-input.ts`). The command becomes an argv, never a shell line. A credential-looking
   value that is not a `secret:` reference is refused: rows are not a place for secrets.
7. **The reason is in the message**: needs a sign-in, which program is missing and where it comes
   from, or the last lines a server wrote before it stopped. A local server's start may take
   120 s, because the first start downloads it.

## Consequences

- A server that offers no registration for new apps still cannot be signed in to; the message
  says so and points to a key.
- The sign-in works on the PC Forerunner runs on, not from a phone: the browser must reach the
  daemon.
- The flow is tested against a local server that behaves as OpenArt's does. OpenArt and Blender
  themselves were not connected from the test machine.

## Alternatives considered

- The SDK's `authProvider` on the transport: renews per request (item 5) and would start a
  sign-in from any tool call.
- A fixed port or an `fr://` link for the return: not every server accepts a custom scheme, and
  the daemon's port can change. The address is registered again when it does.
- A Blender entry in the built-in catalog: built-in entries start before the first yes.
