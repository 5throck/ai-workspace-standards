#!/usr/bin/env bun
/**
 * Error taxonomy for the HWP adapter.
 * @version 1.0.0
 *
 * Design D5(e): PDF/OCR ingestion is a SEPARATE failure domain from the core
 * HWPX pipeline. Failure of one must never be inferred from the other, so the
 * two domains raise distinct error classes. D5(f)/D8 gate failures raise
 * GateFailureError; D4 refusals raise RefusedCommandError.
 */

export type HwpErrorCode =
  | "PIN"
  | "PIPELINE" // core HWPX paths: generate/read/patch/compare/validate/lint/fill/render/reverse/info
  | "PDF_OCR" // separate failure domain (D5e): pdf-read/ocr/pdf-export chain
  | "GATE" // gate failure (validate, reverse --verify/--verify-pages, lint --gate)
  | "REFUSED" // D4: refused command (setup / mcp-serve)
  | "USAGE"; // bad adapter invocation

export class HwpAdapterError extends Error {
  readonly code: HwpErrorCode;
  /** Actionable remediation text (surface this to the caller, never swallow it). */
  readonly remediation: string;
  /** Trailing tool output (stdout/stderr) that accompanied the failure. */
  readonly detail?: string;

  constructor(code: HwpErrorCode, message: string, remediation: string, detail?: string) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.remediation = remediation;
    this.detail = detail;
  }
}

/** Core HWPX pipeline failure (generate/read/patch/compare/validate/lint/fill/render). */
export class PipelineError extends HwpAdapterError {
  constructor(message: string, remediation: string, detail?: string) {
    super("PIPELINE", message, remediation, detail);
  }
}

/**
 * PDF/OCR failure domain (D5e). Distinct from PipelineError so a caller can
 * degrade PDF/OCR features without treating the core HWPX pipeline as broken.
 */
export class PdfOcrDomainError extends HwpAdapterError {
  constructor(message: string, remediation: string, detail?: string) {
    super("PDF_OCR", message, remediation, detail);
  }
}

/** A machine gate failed (kordoc validate, rhwp convert --verify gates, lint --gate). */
export class GateFailureError extends HwpAdapterError {
  constructor(message: string, remediation: string, detail?: string) {
    super("GATE", message, remediation, detail);
  }
}

/** D4 refusal: the requested command is forbidden by the adoption design. */
export class RefusedCommandError extends HwpAdapterError {
  constructor(message: string, remediation: string) {
    super("REFUSED", message, remediation);
  }
}

/** Bad adapter invocation (missing/unknown flags). */
export class UsageError extends HwpAdapterError {
  constructor(message: string, remediation: string) {
    super("USAGE", message, remediation);
  }
}
