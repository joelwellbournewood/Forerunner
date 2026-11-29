/**
 * A login's permission on a repository (w8-issue-host, W8-host-8): GitHub's
 * `GET /repos/{owner}/{repo}/collaborators/{username}/permission`. It answers the legacy
 * `permission` (admin, write, read or none: maintain reads as write, triage as read) and the
 * `role_name` (admin, maintain, write, triage, read, or none), worked out as GitHub does from the
 * owner, the collaborator role and the owning organisation's base permission (`HostStore.roleOf`).
 * GitHub's documentation lists 404 as its only refusal: the caller needs push access to read
 * anyone's permission, and a login that is not a user is not found. Forerunner reads it as the
 * one source of write access (D-W8-37); association is only a first filter.
 */

import { checkRepoAccess } from "./auth.ts";
import { type HostApp, type HostContext, HttpError, requireRepo } from "./http.ts";
import type { RouteContext } from "./routes-repos.ts";
import type { CollaboratorRole } from "./types.ts";

/** The legacy base role of a role (GitHub's `permission` field). */
function legacyPermission(role: CollaboratorRole): "admin" | "write" | "read" | "none" {
  if (role === "admin") return "admin";
  if (role === "maintain" || role === "write") return "write";
  if (role === "triage" || role === "read") return "read";
  return "none";
}

/** GitHub's `permission` of an invitation (pull, triage, push, maintain, admin) as a role. */
function roleOfPermission(permission: unknown): CollaboratorRole | null {
  switch (permission ?? "push") {
    case "pull":
    case "read":
      return "read";
    case "triage":
      return "triage";
    case "push":
    case "write":
      return "write";
    case "maintain":
      return "maintain";
    case "admin":
      return "admin";
    default:
      return null;
  }
}

export function registerCollaboratorRoutes(app: HostApp, ctx: RouteContext): void {
  const { store } = ctx;

  // w8-shared-repo (W8-repo-4): GitHub's repository invitation. An admin of the repository
  // invites a user (`PUT .../collaborators/:login`, 201 with the invitation; 204 when the user
  // already has that access); the role applies only once the invitee accepts
  // (`PATCH /user/repository_invitations/:id`, 204) and never on a decline (`DELETE`, 204).
  const invitationJson = (i: NonNullable<ReturnType<typeof store.invitations.get>>) => ({
    id: i.id,
    node_id: store.nodeId("RepositoryInvitation", i.id),
    repository: store.repoJson(i.repo, null),
    invitee: store.userJsonByLogin(i.invitee),
    inviter: store.userJsonByLogin(i.inviter),
    permissions: i.role === "read" ? "read" : i.role === "triage" ? "triage" : i.role,
    created_at: i.createdAt,
    expired: false,
  });
  app.put("/repos/:owner/:repo/collaborators/:login", async (c) => {
    const repo = requireRepo(c, store, "administration", "write");
    const auth = c.get("auth");
    if (store.roleOf(repo, auth.login ?? "") !== "admin")
      throw new HttpError(403, "Must have admin rights to Repository.");
    const login = c.req.param("login") ?? "";
    const user = store.user(login);
    if (!user || user.type !== "User") throw new HttpError(404, "Not Found");
    const body = (await c.req.json().catch(() => ({}))) as { permission?: unknown };
    const role = roleOfPermission(body.permission);
    if (!role) throw new HttpError(422, "Validation Failed");
    if (store.roleOf(repo, login) === role) return c.body(null, 204);
    const id = store.nextId();
    const invitation = {
      id,
      repo,
      invitee: user.login,
      inviter: auth.login ?? repo.owner,
      role,
      createdAt: store.clock.nowIso(),
    };
    store.invitations.set(id, invitation);
    return c.json(invitationJson(invitation), 201);
  });
  app.get("/user/repository_invitations", (c) => {
    const login = c.get("auth").login;
    if (!login) throw new HttpError(401, "Requires authentication");
    return c.json(
      [...store.invitations.values()]
        .filter((i) => i.invitee.toLowerCase() === login.toLowerCase())
        .map(invitationJson),
    );
  });
  const answer = (accept: boolean) => (c: HostContext) => {
    const login = c.get("auth").login;
    if (!login) throw new HttpError(401, "Requires authentication");
    const id = Number(c.req.param("id"));
    const invitation = store.invitations.get(id);
    if (!invitation || invitation.invitee.toLowerCase() !== login.toLowerCase())
      throw new HttpError(404, "Not Found");
    store.invitations.delete(id);
    if (accept) store.setRole(invitation.repo, invitation.invitee, invitation.role);
    return c.body(null, 204);
  };
  app.patch("/user/repository_invitations/:id", answer(true));
  app.delete("/user/repository_invitations/:id", answer(false));

  app.get("/repos/:owner/:repo/collaborators/:login/permission", (c) => {
    const repo = requireRepo(c, store, "metadata", "read");
    // Only someone who may push reads another's permission; GitHub answers a reader 404.
    if (checkRepoAccess(c.get("auth").subject, repo, "contents", "write") !== "ok")
      throw new HttpError(404, "Not Found");
    const login = c.req.param("login") ?? "";
    const role = store.roleOf(repo, login);
    const user = store.user(login);
    if (role === null || !user) throw new HttpError(404, `${login} is not a user`);
    const permission = legacyPermission(role);
    return c.json({
      permission,
      role_name: role,
      user: {
        ...store.userJson(user),
        permissions: {
          admin: role === "admin",
          maintain: role === "admin" || role === "maintain",
          push: permission === "admin" || permission === "write",
          triage: role !== "read" && role !== "none",
          pull: role !== "none",
        },
        role_name: role,
      },
    });
  });
}
