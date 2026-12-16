#!/usr/bin/env bun
/**
 * Error taxonomy for the Office adapter.
 * @version 1.0.0
 *
 * Design: docs/designs/2026-11-11-officecli-adoption-design.md
 *
 * Separate failure domains raise distinct error classes so one domain's failure
 * is never inferred as another's (D3 obligation 2):
 *  - RenderDomainError — the screenshot/render axis (browser-dependent). A
 *    render failure NEVER implies a document-op failure, and vice versa.
 *  - GateFailureError — machine gates: validate, the xlsx issues:0 gate and the
 *    formula evaluated:true gate (D5g).
 *  - RefusedCommandError — D4 refusals (verb whitelist + PPTX-MASTER-FIRST
 *    fallback-gate refusal), exit 4.
 *  - CopyGuardError — the copy-first guard over deliverables/presentations/
 *    (mirror of the hwp adapter's original-overwrite guard).
 *  - CliOperationError — officecli's own structured error envelope
 *    ({success:false,error:{error,code,suggestion?}}) surfaced VERBATIM (D5b):
 *    the adapter must not assume the suggestion field exists.
 */

export type OfficeErrorCode =
  | "PIN" // pinned binary missing/unusable
  | "PIPELINE" // core document paths: create/read/edit/merge/import/validate/view/dump
  | "CLI" // officecli's own structured error envelope, relayed verbatim (D5b)
  | "RENDER" // separate failure domain (D3): screenshot/render (browser axis)
  | "GATE" // gate failure (validate, xlsx issues:0 / formula evaluated:true, D5g)
  | "REFUSED" // D4: refused command (verb whitelist, PPTX-MASTER-FIRST gate)
  | "COPY_GUARD" // copy-first guard over deliverables/presentations/
  | "USAGE"; // bad adapter invocation

export class OfficeAdapterError extends Error {
  readonly code: OfficeErrorCode;
  /** Actionable remediation text (surface this to the caller, never swallow it). */
  readonly remediation: string;
  /** Trailing tool output (stdout/stderr) that accompanied the failure. */
  readonly detail?: string;

  constructor(code: OfficeErrorCode, message: string, remediation: string, detail?: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.remediation = remediation;
    this.detail = detail;
  }
}

/** Core document pipeline failure (create/read/edit/merge/import/validate/view/dump). */
export class PipelineError extends OfficeAdapterError {
  constructor(message: string, remediation: string, detail?: string) {
    super("PIPELINE", message, remediation, detail);
  }
}

/**
 * officecli's own structured error envelope, relayed verbatim (D5b). The
 * envelope carries {success:false, error:{error, code, suggestion?}} and exit 1;
 * `suggestion` is present in some cases and absent in others — never assumed.
 */
export class CliOperationError extends OfficeAdapterError {
  /** The envelope's error.code field (e.g. "not_found"), verbatim. */
  readonly opCode: string;
  /** The envelope's error.suggestion field when present, null otherwise (D5b). */
  readonly suggestion: string | null;

  constructor(envelopeError: string, opCode: string, suggestion: string | null, detail?: string) {
    super(envelopeError, "Consume officecli errors only through the --json envelope; see the suggestion/range context in this error.", detail);
    this.opCode = opCode;
    this.suggestion = suggestion;
  }
}

/**
 * Screenshot/render failure domain (D3). Distinct from PipelineError so a
 * caller can degrade rendering without treating the document pipeline as
 * broken; remediation always names the view text/issues fallback.
 */
export class RenderDomainError extends OfficeAdapterError {
  constructor(message: string, remediation: string, detail?: string) {
    super("RENDER", message, remediation, detail);
  }
}

/** A machine gate failed (validate; xlsx issues:0; formula evaluated:true — D5g). */
export class GateFailureError extends OfficeAdapterError {
  constructor(message: string, remediation: string, detail?: string) {
    super("GATE", message, remediation, detail);
  }
}

/** D4 refusal: the requested command is forbidden by the adoption design. */
export class RefusedCommandError extends OfficeAdapterError {
  constructor(message: string, remediation: string) {
    super("REFUSED", message, remediation);
  }
}

/**
 * Copy-first guard (mirror of the hwp adapter's original-overwrite guard):
 * in-place edits of files under deliverables/presentations/ are refused until
 * an explicit copy has been made and the COPY is edited instead.
 */
export class CopyGuardError extends OfficeAdapterError {
  constructor(message: string, remediation: string) {
    super("COPY_GUARD", message, remediation);
  }
}

/** Bad adapter invocation (missing/unknown flags). */
export class UsageError extends OfficeAdapterError {
  constructor(message: string, remediation: string) {
    super("USAGE", message, remediation);
  }
}
