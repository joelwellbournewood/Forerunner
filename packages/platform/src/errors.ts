/**
 * Error taxonomy shared by every package. Codes are stable strings so the UI,
 * logs and tests can match on them without parsing messages.
 */
export type ErrorCode =
  | "budget_exceeded"
  | "step_cap_exceeded"
  | "depth_exceeded"
  | "timeout"
  | "tool_not_allowed"
  | "path_not_allowed"
  | "domain_not_allowed"
  | "secret_not_granted"
  /**
   * skills-run (SK-2, ADR 0124): use_skill named a skill outside the run token's allowedSkills,
   * or one switched off while the run went on.
   */
  | "skill_not_allowed"
  /** A reserved secret name (`forerunner.*`, the install wrapping key) in a grant or a reference. */
  | "secret_reserved"
  | "autonomy_insufficient"
  | "approval_required"
  | "claim_conflict"
  | "version_conflict"
  | "not_found"
  | "identity_ambiguous"
  /**
   * w8-own-devices (W8-own-1, D-W8-1): this install points at a store that holds another
   * person's Forerunner data (a human it did not create and no selector names); refused in words.
   */
  | "identity_foreign"
  | "validation"
  | "brief_incomplete"
  | "findings_open"
  | "killed"
  | "provider_error"
  | "provider_auth"
  | "provider_rate_limit"
  /**
   * The credential's plan or account limit is reached (a Claude subscription's usage limit, an
   * API key's credit balance or spend limit): another credential may serve, this one rests
   * until its reset (ADR 0100). Distinct from `provider_rate_limit`, a short-lived throttle.
   */
  | "provider_usage_limit"
  /**
   * The repository has issues turned off (GitHub answers 410 "Issues are disabled for this
   * repo"; w8-issue-host): the status issue cannot be written there, so it stays in the app.
   */
  | "issues_disabled"
  | "not_supported"
  | "unavailable"
  | "injection_suspected"
  /** A private-memory row was about to enter a shared store (ADR 0002; spelled as the ADR names it). */
  | "MEMORY_SCOPE_VIOLATION"
  | "internal";

export class ForerunnerError extends Error {
  readonly code: ErrorCode;
  readonly details: Record<string, unknown>;
  readonly retryable: boolean;

  constructor(
    code: ErrorCode,
    message: string,
    options: { details?: Record<string, unknown>; retryable?: boolean; cause?: unknown } = {},
  ) {
    super(message, options.cause !== undefined ? { cause: options.cause } : undefined);
    this.name = "ForerunnerError";
    this.code = code;
    this.details = options.details ?? {};
    this.retryable = options.retryable ?? false;
  }

  toJSON(): {
    code: ErrorCode;
    message: string;
    details: Record<string, unknown>;
    retryable: boolean;
  } {
    return {
      code: this.code,
      message: this.message,
      details: this.details,
      retryable: this.retryable,
    };
  }
}

export function isForerunnerError(e: unknown, code?: ErrorCode): e is ForerunnerError {
  return e instanceof ForerunnerError && (code === undefined || e.code === code);
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
