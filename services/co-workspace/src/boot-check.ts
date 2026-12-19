/**
 * D3.2 boot validation (spec docs/designs/2026-11-08-gw-tenant-loop-and-hardening-design.md §5.2):
 * refuse a silent-empty variant catalog or a missing scaffold engine BEFORE listening.
 *
 * Both misconfigurations start "successfully" today and fail later in confusing ways:
 *   - `CO_WORKSPACE_VARIANTS=all|*` with a missing/unreadable `<workspaceDir>/templates/`
 *     resolves to a zero-length catalog (config.ts resolveVariants), and
 *   - a workspaceDir without `scripts/new-project.ts` breaks the scaffold subprocess
 *     (scaffold.ts spawns `bun scripts/new-project.ts` with cwd=workspaceDir) on the
 *     first tenant create, long after boot.
 *
 * The decision is a PURE function (inputs: resolved config + env + an injectable
 * exists predicate) so the unit suite exercises it without spawning the server;
 * server.ts calls it right after createState() and exits on ok:false. The escape
 * env `CO_WORKSPACE_ALLOW_EMPTY_CATALOG` is for deliberately headless deployments
 * (e.g. contract tests) — truthy per the codebase convention ("true" | "1", the
 * CO_WORKSPACE_VARIANTS_INCLUDE_BETA pattern).
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { computeKcv, deriveSubkeys, kcvMatches } from "./variable-crypto";
import { DEFAULT_KEYRING_FILE, parseKeyring, resolveKeyringText, type ParsedKeyring } from "./variable-ring";

export const ALLOW_EMPTY_CATALOG_ENV = "CO_WORKSPACE_ALLOW_EMPTY_CATALOG";

export interface BootCheckInput {
  /** Resolved variant catalog (state.cfg.variants). */
  variants: string[];
  /** workspaceDir searched for templates/ and the scaffold engine (state.cfg.workspaceDir). */
  workspaceDir: string;
  /** Process env (injectable — never read process.env inside the pure function). */
  env: Record<string, string | undefined>;
  /** Injectable existence predicate (defaults to node:fs existsSync) — keeps tests fs-free. */
  exists?: (path: string) => boolean;
  /** Resolved data dir (state.cfg.dataDir): turn-config.json permission/location checks. */
  dataDir?: string;
  /** Injectable stat predicate for file permissions (returns null when missing/unreadable). */
  stat?: (path: string) => { mode: number; uid: number } | null;
  /** Gateway uid for file-ownership checks (defaults to process.getuid?.()). */
  uid?: number;
  /** Injectable text-file reader for pure keyring checks (null = missing/unreadable). */
  readFile?: (path: string) => string | null;
  /** Store-derived checks injected by the server boot path (never values). */
  variableChecks?: {
    /** Stored KCV blob for a KEK version from variable_keys (null when absent). */
    getStoredKcv?: (kekVersion: number) => Buffer | Uint8Array | null;
    /** Count of rows with kind = 'secret' (sealed rows included). */
    secretRowCount?: number;
    /** True when the ring install id differs from the registry install id: every row is sealed. */
    installMismatch?: boolean;
  };
}

const ENCODER = new TextEncoder();

function utf8Length(value: string): number {
  return ENCODER.encode(value).length;
}

function defaultStat(path: string): { mode: number; uid: number } | null {
  try {
    const st = statSync(path);
    return { mode: st.mode, uid: st.uid };
  } catch {
    return null;
  }
}

function defaultReadFile(path: string): string | null {
  try {
    if (!existsSync(path)) return null;
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

function hasRaw(v: string | undefined): v is string {
  return typeof v === "string" && v.length > 0;
}

function hasTrimmed(v: string | undefined): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

/** Numeric operator caps: [env name, minimum]. 0 is allowed only where config allows 0. */
const NUMERIC_CAPS: ReadonlyArray<readonly [string, number]> = [
  ["CO_WORKSPACE_RUN_BUDGET_SECONDS", 1],
  ["CO_WORKSPACE_MAX_TURNS", 1],
  ["CO_WORKSPACE_SCAFFOLD_TIMEOUT_MS", 1],
  ["CO_WORKSPACE_TENANT_MAX_TURNS", 0],
  ["CO_WORKSPACE_TENANT_MAX_TOKENS", 0],
  ["CO_WORKSPACE_TENANT_MAX_PER_PRINCIPAL", 0],
  ["CO_WORKSPACE_PRINCIPAL_MAX_TOKENS", 0],
  ["CO_WORKSPACE_SESSION_TTL_HOURS", 1],
  ["CO_WORKSPACE_SESSION_IDLE_HOURS", 1],
  ["CO_WORKSPACE_CONTAINER_PIDS_LIMIT", 0],
  ["CO_WORKSPACE_ATTACH_HUB_MAX_SESSIONS", 0],
];

/** Safe provider token format (config.ts accepts any OpenAI-compatible provider name — it is
 * stamped into Hermes config.yaml; `none` remains accepted). */
const LLM_PROVIDER_TOKEN_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

export type BootCheckResult = { ok: true; warnings: string[] } | { ok: false; reasons: string[] };

/** Codebase truthiness convention ("true" | "1" — parseCookieSecure/INCLUDE_BETA style). */
function envTruthy(v: string | undefined): boolean {
  return v === "true" || v === "1";
}

/**
 * Directory rendered in operator-facing prose. The refusal text is a stable, greppable
 * string that must read identically on every OS, so a POSIX-style directory is displayed
 * with forward slashes even where the host path uses `\` (windows-latest — CI 2026-11-09).
 * Real paths handed to the filesystem (`scaffoldEngine`, asserted verbatim by the suite)
 * keep their native separators.
 */
function displayPath(path: string): string {
  return path.replace(/\\/g, "/");
}

export function validateBootRequirements(input: BootCheckInput): BootCheckResult {
  const exists = input.exists ?? existsSync;
  const escaped = envTruthy(input.env[ALLOW_EMPTY_CATALOG_ENV]);
  const reasons: string[] = [];

  if (input.variants.length === 0 && !escaped) {
    // `templates/co-*` is a literal, never join(): the operator-facing pattern must read the
    // same on every OS (join() rendered `templates\co-*` on windows-latest).
    reasons.push(
      `[co-workspace] resolved variant catalog is EMPTY — refusing to boot. ` +
        `Searched workspaceDir: ${displayPath(input.workspaceDir)}; expected at least one ` +
        `templates/co-* directory with a variant.json under it (got none). ` +
        `Fix CO_WORKSPACE_WORKSPACE_DIR / CO_WORKSPACE_VARIANTS, or set ` +
        `${ALLOW_EMPTY_CATALOG_ENV}=true to boot a deliberately empty catalog.`,
    );
  }

  const scaffoldEngine = join(input.workspaceDir, "scripts", "new-project.ts");
  if (!escaped && !exists(scaffoldEngine)) {
    reasons.push(
      `[co-workspace] scaffold engine not found: ${scaffoldEngine} — refusing to boot. ` +
        `The gateway shells out to scripts/new-project.ts under workspaceDir ` +
        `(${displayPath(input.workspaceDir)}); point CO_WORKSPACE_WORKSPACE_DIR at a checkout of this ` +
        `repository, or set ${ALLOW_EMPTY_CATALOG_ENV}=true to boot without scaffolding.`,
    );
  }

  // ── Operator configuration hardening (design 2026-12-19 §6, stage 1) ──────────────
  // Every refusal message below names variables/files ONLY — never an env value or file
  // content. Ring content/key-check validation and flag+ring/process-ack rules are stage 3.
  const env = input.env;
  const stat = input.stat ?? defaultStat;
  const uid = input.uid ?? process.getuid?.();

  // Mode formats.
  const isolation = env.CO_WORKSPACE_ISOLATION;
  if (hasRaw(isolation) && isolation !== "process" && isolation !== "docker") {
    reasons.push(`[co-workspace] CO_WORKSPACE_ISOLATION must be "process" or "docker" — refusing to boot.`);
  }
  const variablesFlag = env.CO_WORKSPACE_VARIABLES;
  const variablesMode: "off" | "store" | "inject" =
    variablesFlag === undefined || variablesFlag === "" ? "off"
    : variablesFlag === "store" || variablesFlag === "inject" ? variablesFlag
    : "off";
  if (hasRaw(variablesFlag) && variablesFlag !== "off" && variablesFlag !== "store" && variablesFlag !== "inject") {
    // Stage 4 enables inject; any other value stays refused.
    reasons.push(
      `[co-workspace] CO_WORKSPACE_VARIABLES accepts "off", "store" or "inject" — refusing to boot.`,
    );
  }

  // Required by mode.
  const volumeMode = hasTrimmed(env.CO_WORKSPACE_DATA_VOLUME);
  if (isolation === "docker" && !hasTrimmed(env.CO_WORKSPACE_DATA_DIR_HOST)) {
    reasons.push(`[co-workspace] CO_WORKSPACE_ISOLATION=docker requires CO_WORKSPACE_DATA_DIR_HOST — refusing to boot.`);
  }
  if (volumeMode) {
    if (isolation !== "docker") {
      reasons.push(
        `[co-workspace] volume mode (CO_WORKSPACE_DATA_VOLUME) requires CO_WORKSPACE_ISOLATION=docker — refusing to boot.`,
      );
    }
    if (!hasTrimmed(env.CO_WORKSPACE_BROKER_TOKEN)) {
      reasons.push(
        `[co-workspace] volume mode (CO_WORKSPACE_DATA_VOLUME) requires CO_WORKSPACE_BROKER_TOKEN — refusing to boot.`,
      );
    }
  }

  // Value formats.
  const baseUrl = env.CO_WORKSPACE_LLM_BASE_URL;
  if (hasRaw(baseUrl)) {
    let validUrl = false;
    if (!/\s/.test(baseUrl)) {
      try {
        const parsed = new URL(baseUrl);
        validUrl = parsed.protocol === "https:" && parsed.hostname.length > 0;
      } catch {
        validUrl = false;
      }
    }
    if (!validUrl) {
      reasons.push(`[co-workspace] CO_WORKSPACE_LLM_BASE_URL must be a valid https:// URL — refusing to boot.`);
    }
  }
  const provider = env.CO_WORKSPACE_LLM_PROVIDER;
  if (hasRaw(provider)) {
    const trimmed = provider.trim();
    if (trimmed.length === 0 || !LLM_PROVIDER_TOKEN_RE.test(trimmed)) {
      reasons.push(
        `[co-workspace] CO_WORKSPACE_LLM_PROVIDER must be a safe provider token (1-64 letters, digits, dots, underscores or hyphens, starting alphanumeric) — refusing to boot.`,
      );
    }
  }
  const apiKey = env.CO_WORKSPACE_LLM_API_KEY;
  if (hasRaw(apiKey) && utf8Length(apiKey) > 4096) {
    reasons.push(`[co-workspace] CO_WORKSPACE_LLM_API_KEY must be at most 4096 UTF-8 bytes — refusing to boot.`);
  }
  const attachKeys = env.CO_WORKSPACE_ATTACH_LLM_API_KEYS;
  if (hasRaw(attachKeys)) {
    const entries = attachKeys.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
    if (entries.some((entry) => utf8Length(entry) > 4096)) {
      reasons.push(
        `[co-workspace] each CO_WORKSPACE_ATTACH_LLM_API_KEYS entry must be at most 4096 UTF-8 bytes — refusing to boot.`,
      );
    }
  }
  for (const [name, min] of NUMERIC_CAPS) {
    const raw = env[name];
    if (!hasRaw(raw)) continue;
    const trimmed = raw.trim();
    const parsed = Number(trimmed);
    const valid = trimmed.length > 0 && Number.isFinite(parsed) && Number.isInteger(parsed) && parsed >= min;
    if (!valid) {
      reasons.push(
        `[co-workspace] ${name} must be ${min === 0 ? "a non-negative integer" : "a positive integer"} — refusing to boot.`,
      );
    }
  }

  // File permissions: group/world accessible or wrong owner refuses boot. Missing files
  // are skipped; contents are never read here.
  const checkFile = (path: string, label: string) => {
    const st = stat(path);
    if (!st) return;
    if ((st.mode & 0o077) !== 0) {
      reasons.push(
        `[co-workspace] ${path} (${label}) must not be group- or world-accessible (mode 0600) — refusing to boot.`,
      );
    }
    if (uid !== undefined && st.uid !== uid) {
      reasons.push(`[co-workspace] ${path} (${label}) must be owned by the gateway uid — refusing to boot.`);
    }
  };
  const keysFile = env.CO_WORKSPACE_API_KEYS_FILE;
  if (hasRaw(keysFile)) checkFile(keysFile, "CO_WORKSPACE_API_KEYS_FILE");
  const ringFileEnv = env.CO_WORKSPACE_VARS_KEYRING_FILE;
  const effectiveRingFile = hasRaw(ringFileEnv) ? ringFileEnv : DEFAULT_KEYRING_FILE;
  checkFile(effectiveRingFile, "CO_WORKSPACE_VARS_KEYRING_FILE");
  // Placement: the ring must live outside the data dir so backups never contain it.
  if (hasTrimmed(input.dataDir)) {
    const dataRoot = resolve(input.dataDir);
    const ringPath = resolve(effectiveRingFile);
    const isUnder = (rel: string) => rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
    const rel = relative(dataRoot, ringPath);
    const relLower = relative(dataRoot.toLowerCase(), ringPath.toLowerCase());
    if (isUnder(rel) || isUnder(relLower)) {
      reasons.push(
        `[co-workspace] CO_WORKSPACE_VARS_KEYRING_FILE must resolve outside CO_WORKSPACE_DATA_DIR (got ${displayPath(ringPath)}) — refusing to boot.`,
      );
    }
  }
  if (hasTrimmed(input.dataDir)) {
    checkFile(join(input.dataDir, "turn-config.json"), "turn-config.json");
  }

  // ── Keyring resolution/content and mode checks (design 2026-12-19 §2, §4, §6) ──
  const ringSource = resolveKeyringText({
    filePath: effectiveRingFile,
    envValue: env.CO_WORKSPACE_VARS_KEYRING,
    readFile: input.readFile ?? defaultReadFile,
  });
  let parsedRing: ParsedKeyring | null = null;
  const preWarnings: string[] = [];
  if (ringSource.ok) {
    if (ringSource.usedEnvFallback && ringSource.warning) preWarnings.push(ringSource.warning);
    try {
      parsedRing = parseKeyring(ringSource.text);
    } catch (err) {
      const message = err instanceof Error ? err.message : "invalid keyring";
      reasons.push(
        `[co-workspace] variable keyring (${ringSource.source === "env" ? "CO_WORKSPACE_VARS_KEYRING" : displayPath(ringSource.path)}) is invalid: ${message} — refusing to boot.`,
      );
    }
  }

  if ((variablesMode === "store" || variablesMode === "inject") && !ringSource.ok) {
    reasons.push(
      `[co-workspace] CO_WORKSPACE_VARIABLES=${variablesMode} requires a usable variable keyring: ` +
        `provide a readable CO_WORKSPACE_VARS_KEYRING_FILE (default ${DEFAULT_KEYRING_FILE}) or CO_WORKSPACE_VARS_KEYRING — refusing to boot.`,
    );
  }

  // Design default isolation is process; docker only when explicitly set.
  const isProcess = isolation !== "docker";
  if (parsedRing) {
    if (input.variableChecks?.installMismatch) {
      // A different ring install id cannot match stored KCVs; the store seals every row and
      // refuses writes. Boot continues with a warning instead of failing the active KCV check.
      preWarnings.push(
        `[co-workspace] variable keyring install id differs from the registry install id; ` +
          `every variable row is sealed and writes refuse — booting with all variables sealed.`,
      );
    } else {
      // Active KCV mismatch refuses boot; non-active mismatches only degrade coverage.
      const getStoredKcv = input.variableChecks?.getStoredKcv;
      if (getStoredKcv) {
        const versions = [...parsedRing.keys.keys()].sort((a, b) => a - b);
        for (const version of versions) {
          const stored = getStoredKcv(version);
          if (!stored) continue;
          const kek = parsedRing.keys.get(version)!;
          const computed = computeKcv(deriveSubkeys(kek, parsedRing.installId).kcvKey, parsedRing.installId);
          if (!kcvMatches(stored, computed)) {
            if (version === parsedRing.activeVersion) {
              reasons.push(
                `[co-workspace] variable keyring active version ${version} failed its key-check — refusing to boot.`,
              );
            } else {
              preWarnings.push(
                `[co-workspace] variable keyring version ${version} failed its key-check; rows under it are sealed and only that version's coverage degrades.`,
              );
            }
          }
        }
      }
    }
  }

  if (ringSource.ok && isProcess) {
    const ack = env.CO_WORKSPACE_VARS_PROCESS_ACK === "1";
    if (!ack) {
      reasons.push(
        `[co-workspace] process isolation with a configured variable keyring requires CO_WORKSPACE_VARS_PROCESS_ACK=1 — refusing to boot.`,
      );
    } else if ((input.variableChecks?.secretRowCount ?? 0) > 0) {
      reasons.push(
        `[co-workspace] process isolation refuses to boot while secret variable rows exist (sealed rows included); ` +
          `boot once under CO_WORKSPACE_ISOLATION=docker and delete or purge the secret rows first — refusing to boot.`,
      );
    } else {
      preWarnings.push(
        `[co-workspace] process isolation with CO_WORKSPACE_VARS_PROCESS_ACK=1: plain variables may be injected; no secret rows exist.`,
      );
    }
  }

  if (reasons.length > 0) return { ok: false, reasons };

  const warnings: string[] = [...preWarnings];
  if (input.variants.length === 0 && escaped) {
    warnings.push(
      `[co-workspace] variant catalog is empty and ${ALLOW_EMPTY_CATALOG_ENV} is set — ` +
        `booting headless: tenant creation will fail until a catalog exists.`,
    );
  }
  return { ok: true, warnings };
}
