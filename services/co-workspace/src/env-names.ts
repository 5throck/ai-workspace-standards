/**
 * Shared environment-variable name rules (design 2026-12-19 co-workspace environment
 * variables §3 items 8-9). One module owns BOTH the format and reserved-name rules so the
 * write path, the injection path and the Docker broker import and agree on the same answer.
 *
 * Never include a value here — this module only sees names.
 */

export const ENV_NAME_FORMAT_RE = /^[A-Z_][A-Z0-9_]{0,63}$/;

/** Managed namespaces owned by the gateway, runtimes, Docker or provider SDKs. */
export const RESERVED_ENV_PREFIXES = [
  "CO_WORKSPACE_",
  "GOOGLE_",
  "DOCKER_",
  "HERMES_",
  "ANTHROPIC_",
  "OPENAI_",
  "GEMINI_",
  "ZAI_",
  "CLAUDE_",
  "CODEX_",
  "XDG_",
  // Loader / interpreter / build-tool namespaces.
  "LC_",
  "LD_",
  "DYLD_",
  "MALLOC_",
  "BUN_",
  "NPM_CONFIG_",
  "YARN_",
  "PNPM_",
  "PIP_",
  "UV_",
  "CARGO_",
  "GIT_",
] as const;

/** Exact reserved names from design §3 item 9 (ambient, loader/interpreter, shell/tools, TLS). */
export const RESERVED_ENV_EXACT: ReadonlySet<string> = new Set([
  // Ambient (ENV_ALLOW_EXACT) + proxy/shell basics.
  "PATH",
  "HOME",
  "USER",
  "SHELL",
  "TERM",
  "LANG",
  "LC_ALL",
  "TZ",
  "TMPDIR",
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
  "ALL_PROXY",
  "TMP",
  "TEMP",
  // Loader / interpreter.
  "GCONV_PATH",
  "LOCPATH",
  "NLSPATH",
  "NODE_OPTIONS",
  "NODE_PATH",
  "NODE_EXTRA_CA_CERTS",
  "NODE_TLS_REJECT_UNAUTHORIZED",
  "PYTHONPATH",
  "PYTHONHOME",
  "PYTHONSTARTUP",
  "PYTHONUSERBASE",
  "PYTHONINSPECT",
  "PYTHONWARNINGS",
  "PERL5LIB",
  "PERL5OPT",
  "RUBYOPT",
  "RUBYLIB",
  "JAVA_TOOL_OPTIONS",
  "_JAVA_OPTIONS",
  "JDK_JAVA_OPTIONS",
  "CLASSPATH",
  "GOPROXY",
  "GOFLAGS",
  // Shell and tools.
  "BASH_ENV",
  "ENV",
  "SHELLOPTS",
  "BASHOPTS",
  "PS4",
  "PROMPT_COMMAND",
  "IFS",
  "ZDOTDIR",
  "INPUTRC",
  "TERMINFO",
  "EDITOR",
  "VISUAL",
  "PAGER",
  "LESSOPEN",
  "CURL_HOME",
  "WGETRC",
  "SSH_AUTH_SOCK",
  "GNUPGHOME",
  // Network and TLS.
  "HOSTALIASES",
  "RES_OPTIONS",
  "LOCALDOMAIN",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "REQUESTS_CA_BUNDLE",
  "CURL_CA_BUNDLE",
]);

export function isValidEnvNameFormat(name: string): boolean {
  return typeof name === "string" && ENV_NAME_FORMAT_RE.test(name);
}

export function isReservedEnvName(name: string): boolean {
  if (typeof name !== "string") return false;
  if (RESERVED_ENV_EXACT.has(name)) return true;
  return RESERVED_ENV_PREFIXES.some((prefix) => name.startsWith(prefix));
}

export type EnvNameRejection = "format" | "reserved";
export type EnvNameValidation = { ok: true } | { ok: false; reason: EnvNameRejection };

/** Validate a store variable name: format first, then the reserved list. */
export function validateEnvName(name: string): EnvNameValidation {
  if (!isValidEnvNameFormat(name)) return { ok: false, reason: "format" };
  if (isReservedEnvName(name)) return { ok: false, reason: "reserved" };
  return { ok: true };
}

/** Convenience predicate shared by the injection and broker paths. */
export function isAllowedEnvName(name: string): boolean {
  return validateEnvName(name).ok;
}

/**
 * Audit-safe variable name: echo a name only when it passes full variable-name validation;
 * anything else (invalid format, reserved, empty, wrong type) becomes "-". Never leaks an
 * invalid/untrusted name fragment into audit details or messages.
 */
export function auditSafeEnvName(name: unknown): string {
  return typeof name === "string" && validateEnvName(name).ok ? name : "-";
}
