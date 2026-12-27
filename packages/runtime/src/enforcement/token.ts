import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ForerunnerError, isInside, newId } from "@forerunner/platform";
import { isReservedSecretName } from "@forerunner/vault";
import { HELPER_TOOLS, heldThrough, neverForHelper } from "../helpers/tools.ts";
import { parseSkillClaim, skillNameOfClaim } from "../skills/name.ts";

/**
 * helpers-core (HL-1, ADR 0125): what a run is. A task's run (and every token issued before
 * helpers) is "task"; a helper started by `ask_helper` is "helper", whose tools `derive` cuts to
 * the closed list (`HELPER_TOOLS`) and whose calls the hooks check against it again, and which
 * never files an approval request.
 */
export type TokenRole = "task" | "helper";

/**
 * Capability token: the authority a run has. Issued by the runtime, verified by the hooks
 * on every tool call. The model only ever sees the token id, never the token or the key, so
 * no text in a prompt, web page or email can widen a token.
 */
export interface CapabilityClaims {
  /** Token id; this is what appears in logs and in the model context. */
  id: string;
  runId: string;
  sessionId: string;
  agentId: string;
  ownerHumanId: string;
  projectId?: string;
  taskId?: string;
  /** Tool names this run may call. "*" is never allowed in a token. */
  allowedTools: string[];
  /** Absolute roots the run may read/write under. Empty = no filesystem access. */
  allowedPaths: string[];
  /** Hostnames the run may reach; "*.example.com" allows subdomains. Empty = no network. */
  allowedDomains: string[];
  /** Secret names (without the "secret:" prefix) that may be injected into tool calls. */
  grantedSecrets: string[];
  /**
   * skills-run (SK-2, ADR 0124): the skills this run may read with `use_skill`, as
   * `name@version`. Optional in `issue()` and empty when absent, so every caller that names none
   * carries none; `derive` gives none when the child names none (unlike tools) and never more
   * than the parent holds (by skill name) when it names some.
   */
  allowedSkills: string[];
  /** Hard cap for this run in USD micro-units. */
  budgetUsdMicro: number;
  /** Spawn depth of this run (principal = 0). */
  depth: number;
  /** helpers-core (HL-1): "task" unless the run is a helper; signed like every claim. */
  role: TokenRole;
  maxDepth: number;
  /** Autonomy level in force for the project (0-4). */
  autonomy: 0 | 1 | 2 | 3 | 4;
  /** True once the human approved the session plan (autonomy level 1). */
  planApproved: boolean;
  /**
   * A person's own line in Chat: the project's budget, which holds the agents' work, does not
   * stop its answer (else nobody could ask why the work stopped, or raise the budget there).
   * The month's cap does, and the cost still counts for the project.
   */
  pastProjectBudget?: boolean;
  issuedAt: string;
  expiresAt: string;
}

export interface SignedToken {
  claims: CapabilityClaims;
  signature: string;
}

export class TokenIssuer {
  private readonly key: Buffer;
  private readonly revoked = new Set<string>();
  private readonly issued = new Map<string, SignedToken>();
  private readonly now: () => number;

  constructor(opts: { key?: Buffer; now?: () => number } = {}) {
    this.key = opts.key ?? randomBytes(32);
    this.now = opts.now ?? (() => Date.now());
  }

  issue(
    claims: Omit<CapabilityClaims, "id" | "issuedAt" | "allowedSkills" | "role"> & {
      id?: string;
      issuedAt?: string;
      allowedSkills?: string[];
      role?: TokenRole;
    },
  ): SignedToken {
    if (claims.allowedTools.includes("*")) {
      throw new ForerunnerError("validation", "a capability token cannot allow every tool");
    }
    // A skill entry is `name@version` under the skill name rule (SK-2): anything else (a path, a
    // tampered row) is refused here, the last line before a run could read it.
    const badSkill = (claims.allowedSkills ?? []).find((s) => parseSkillClaim(s) === null);
    if (badSkill !== undefined) {
      throw new ForerunnerError(
        "validation",
        `a capability token cannot name "${badSkill}" as a skill (name@version)`,
        { details: { skill: badSkill } },
      );
    }
    // The install wrapping key and every other `forerunner.*` entry are the runtime's own,
    // never a run's: refused here so no grant path can mint a token that names one.
    const reserved = claims.grantedSecrets.find((n) => isReservedSecretName(n));
    if (reserved !== undefined) {
      throw new ForerunnerError(
        "secret_reserved",
        `a capability token cannot grant the reserved secret "${reserved}"`,
        { details: { name: reserved } },
      );
    }
    if (claims.depth > claims.maxDepth) {
      throw new ForerunnerError(
        "depth_exceeded",
        `spawn depth ${claims.depth} exceeds max ${claims.maxDepth}`,
        {
          details: { depth: claims.depth, maxDepth: claims.maxDepth },
        },
      );
    }
    if (!Number.isFinite(claims.budgetUsdMicro) || claims.budgetUsdMicro < 0) {
      throw new ForerunnerError("validation", "token budget must be a non-negative number");
    }
    // An unparseable expiry would compare as NaN and never expire; the issuer is the last line.
    if (typeof claims.expiresAt !== "string" || !Number.isFinite(Date.parse(claims.expiresAt))) {
      throw new ForerunnerError("validation", "token expiresAt must be an ISO-8601 time", {
        details: { expiresAt: String(claims.expiresAt) },
      });
    }
    const role: TokenRole = claims.role ?? "task";
    if (role !== "task" && role !== "helper")
      throw new ForerunnerError(
        "validation",
        `a capability token cannot have the role "${String(role)}"`,
      );
    const full: CapabilityClaims = {
      ...claims,
      role,
      id: claims.id ?? newId(this.now()),
      issuedAt: claims.issuedAt ?? new Date(this.now()).toISOString(),
      allowedTools: [...new Set(claims.allowedTools)].sort(),
      allowedPaths: [...claims.allowedPaths],
      allowedDomains: [...claims.allowedDomains].map((d) => d.toLowerCase()),
      grantedSecrets: [...new Set(claims.grantedSecrets)],
      allowedSkills: [...new Set(claims.allowedSkills ?? [])].sort(),
    };
    const token = { claims: full, signature: this.sign(full) };
    this.issued.set(full.id, token);
    return token;
  }

  /**
   * Derive a narrower token for a sub-agent. Never widens anything: tools and secrets are the
   * intersection, paths must lie inside a parent root, domains must match a parent pattern,
   * the budget is the minimum, depth grows by one and is capped. Skills (SK-2): none unless the
   * child names them, then only those whose name the parent holds.
   */
  derive(
    parent: SignedToken,
    overrides: Partial<
      Pick<
        CapabilityClaims,
        | "allowedTools"
        | "allowedPaths"
        | "allowedDomains"
        | "grantedSecrets"
        | "allowedSkills"
        | "budgetUsdMicro"
        | "taskId"
        | "expiresAt"
      >
    > & {
      runId: string;
      /**
       * helpers-core (HL-1): "helper" for a run `ask_helper` starts. Its tools must be named (a
       * helper never inherits its parent's set) and are cut to the closed list by identity
       * (`HELPER_TOOLS`), plus a name of `readTools` (a bridged or capability tool whose decided
       * class is read; the hooks check its class again at each call); each kept name must be held
       * by the parent, directly or through the Claude Code equivalents. A helper's child is a
       * helper too.
       */
      role?: TokenRole;
      readTools?: readonly string[];
    },
  ): SignedToken {
    const p = this.verify(parent);
    const role: TokenRole = overrides.role === "helper" || p.role === "helper" ? "helper" : "task";
    if (role === "helper" && overrides.allowedTools === undefined)
      throw new ForerunnerError(
        "validation",
        "a helper's token names its tools: it never inherits its parent's",
      );
    const subset = (requested: string[] | undefined, parentSet: string[]): string[] =>
      requested === undefined ? [...parentSet] : requested.filter((x) => parentSet.includes(x));
    const reads = new Set(overrides.readTools ?? []);
    const helperTools = (requested: string[]): string[] =>
      requested.filter(
        (t) =>
          !neverForHelper(t) &&
          (HELPER_TOOLS.has(t)
            ? heldThrough(t, p.allowedTools).includes(t)
            : reads.has(t) && p.allowedTools.includes(t)),
      );
    // A helper inherits no folder and no secret: it gets the copy and the secrets its parent's
    // runtime names for it, each one held by the parent (HL-1).
    const paths =
      overrides.allowedPaths === undefined
        ? role === "helper"
          ? []
          : [...p.allowedPaths]
        : overrides.allowedPaths.filter((child) =>
            p.allowedPaths.some((root) => isInside(root, child)),
          );
    const domains =
      overrides.allowedDomains === undefined
        ? [...p.allowedDomains]
        : overrides.allowedDomains.filter((d) => domainCovered(d.toLowerCase(), p.allowedDomains));
    const budget = Math.min(overrides.budgetUsdMicro ?? p.budgetUsdMicro, p.budgetUsdMicro);
    // A token named for one tool (the merge's merge_pr) never inherits the session's skills; a
    // child that names skills keeps those whose name its parent holds (the version is the
    // child's: the text read at its start, ADR 0124).
    const parentSkills = new Set(
      (p.allowedSkills ?? []).map(skillNameOfClaim).filter((n): n is string => n !== null),
    );
    const skills = (overrides.allowedSkills ?? []).filter((s) => {
      const name = skillNameOfClaim(s);
      return name !== null && parentSkills.has(name);
    });
    return this.issue({
      runId: overrides.runId,
      sessionId: p.sessionId,
      agentId: p.agentId,
      ownerHumanId: p.ownerHumanId,
      projectId: p.projectId,
      taskId: overrides.taskId ?? p.taskId,
      allowedTools:
        role === "helper"
          ? helperTools(overrides.allowedTools ?? [])
          : subset(overrides.allowedTools, p.allowedTools),
      allowedPaths: paths,
      allowedDomains: domains,
      grantedSecrets: subset(
        role === "helper" ? (overrides.grantedSecrets ?? []) : overrides.grantedSecrets,
        p.grantedSecrets,
      ),
      allowedSkills: skills,
      budgetUsdMicro: budget,
      depth: p.depth + 1,
      role,
      maxDepth: p.maxDepth,
      autonomy: p.autonomy,
      planApproved: p.planApproved,
      expiresAt:
        overrides.expiresAt && overrides.expiresAt < p.expiresAt
          ? overrides.expiresAt
          : p.expiresAt,
    });
  }

  verify(token: SignedToken, now: number = this.now()): CapabilityClaims {
    this.authentic(token);
    if (this.revoked.has(token.claims.id)) {
      throw new ForerunnerError("killed", "capability token revoked", {
        details: { tokenId: token.claims.id },
      });
    }
    // Negated so an expiry that does not parse (NaN) counts as expired, never as open-ended.
    if (!(new Date(token.claims.expiresAt).getTime() > now)) {
      throw new ForerunnerError("timeout", "capability token expired", {
        details: { tokenId: token.claims.id },
      });
    }
    return token.claims;
  }

  /**
   * The claims of a token this issuer signed, whether or not it is still live (revoked or
   * expired). Only for booking what a run already spent after its stop (R-lateusage): it never
   * allows anything, so it skips the checks that end a run.
   */
  authentic(token: SignedToken): CapabilityClaims {
    const expected = this.sign(token.claims);
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(token.signature, "hex");
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new ForerunnerError("tool_not_allowed", "capability token signature invalid", {
        details: { tokenId: token.claims.id },
      });
    }
    return token.claims;
  }

  revoke(tokenId: string): void {
    this.revoked.add(tokenId);
  }

  revokeWhere(pred: (c: CapabilityClaims) => boolean): string[] {
    const ids: string[] = [];
    for (const t of this.issued.values()) {
      if (pred(t.claims)) {
        this.revoked.add(t.claims.id);
        ids.push(t.claims.id);
      }
    }
    return ids;
  }

  isRevoked(tokenId: string): boolean {
    return this.revoked.has(tokenId);
  }

  /**
   * The live claims of a run (issued by this issuer, not revoked, not expired), for a tool
   * that binds a per-run resource to the token after the hooks admitted the call (the
   * sandboxed browser's site policy, ADR 0047). The newest token of the run wins when a
   * retry re-issued one; nothing is returned for a run this issuer never saw, so a caller
   * fails closed (no domains, no secrets) instead of guessing. `issuedAt` has millisecond
   * resolution, so two tokens of one run issued in the same instant (a simulated clock, a
   * real-clock tie) are ordered by issue order: the later one wins.
   */
  claimsForRun(runId: string, now: number = this.now()): CapabilityClaims | undefined {
    let found: CapabilityClaims | undefined;
    // `issued` is a Map in insertion order, so `>=` prefers the later entry on a tie.
    for (const t of this.issued.values()) {
      const c = t.claims;
      if (c.runId !== runId || this.revoked.has(c.id)) continue;
      if (!(new Date(c.expiresAt).getTime() > now)) continue;
      if (!found || c.issuedAt >= found.issuedAt) found = c;
    }
    return found;
  }

  private sign(claims: CapabilityClaims): string {
    const canonical = JSON.stringify(claims, Object.keys(claims).sort());
    return createHmac("sha256", this.key).update(canonical).digest("hex");
  }
}

/** A requested domain is covered when a parent entry equals it or a parent wildcard contains it. */
export function domainCovered(domain: string, parentPatterns: readonly string[]): boolean {
  for (const p of parentPatterns) {
    if (p === domain) return true;
    if (p.startsWith("*.")) {
      const base = p.slice(2);
      if (domain === base || domain.endsWith(`.${base}`)) return true;
      // a narrower wildcard under the parent wildcard is fine too
      if (
        domain.startsWith("*.") &&
        (domain.slice(2) === base || domain.slice(2).endsWith(`.${base}`))
      )
        return true;
    }
  }
  return false;
}
