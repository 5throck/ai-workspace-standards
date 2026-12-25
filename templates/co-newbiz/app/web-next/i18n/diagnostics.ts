// Non-throwing i18n diagnostics (design 2026-12-16-llm-output-locale §11.4,
// batch E guard hardening). next-intl calls `onError` for MISSING_MESSAGE,
// MISSING_FORMAT, FORMATTING_ERROR and similar config/render errors. A silent
// `onError() {}` hides missing keys from operators, while logging the raw error
// on every render floods the console; this logger emits one structured
// `console.warn` per distinct (code, detail) pair for a request.

export interface I18nDiagnosticError {
  code?: string;
  message?: string;
  originalMessage?: string;
}

export interface I18nErrorLoggerOptions {
  /** Sink override for tests (defaults to console.warn). */
  warn?: (message: string) => void;
  /** Hard cap on distinct warnings emitted by this logger instance. */
  maxWarnings?: number;
}

const SAFE_CODE = /^[A-Z][A-Z0-9_]{1,63}$/;
const DEFAULT_MAX_WARNINGS = 25;

/** Keep the diagnostic line free of secrets/PII: only code, shape, and a
 * bounded sanitized detail (next-intl's detail is a catalog key + locale). */
export function sanitizeDiagnosticDetail(detail: string): string {
  let noControl = "";
  for (const ch of detail) {
    const code = ch.codePointAt(0) ?? 0;
    noControl += code < 32 || code === 127 ? " " : ch;
  }
  const cleaned = noControl
    .replace(/[^A-Za-z0-9 ._:,()/'"=<>-]/g, "?")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
  return cleaned || "(no detail)";
}

/**
 * Create an `onError` handler bound to the active request locale. The handler
 * never throws and never repeats the same warning within one request; the
 * returned function is safe to pass directly to next-intl's request config.
 */
export function createI18nErrorLogger(
  locale: string,
  options: I18nErrorLoggerOptions = {},
): (error: I18nDiagnosticError | unknown) => void {
  const sink = options.warn ?? ((message: string) => console.warn(message));
  const maxWarnings = Math.max(1, options.maxWarnings ?? DEFAULT_MAX_WARNINGS);
  const safeLocale = sanitizeDiagnosticDetail(locale);
  const seen = new Set<string>();

  return (error: unknown): void => {
    try {
      const err = (typeof error === "object" && error !== null ? error : {}) as I18nDiagnosticError;
      const code = typeof err.code === "string" && SAFE_CODE.test(err.code) ? err.code : "I18N_ERROR";
      const rawDetail =
        typeof err.originalMessage === "string"
          ? err.originalMessage
          : typeof err.message === "string"
            ? err.message
            : "";
      const detail = sanitizeDiagnosticDetail(rawDetail);
      const dedupeKey = `${code}|${detail}`;
      if (seen.has(dedupeKey) || seen.size >= maxWarnings) return;
      seen.add(dedupeKey);
      sink(`[i18n] ${code} locale=${safeLocale} detail=${detail}`);
    } catch {
      // Diagnostics must never break rendering or request config.
    }
  };
}
