// Repo-root `.env` loader for the Next.js server.
//
// The app-side `app/web-next/.env` is RETIRED (design
// 2026-11-13-env-single-source, amendment 2026-11-19 — single root env), so
// Next/bun no longer auto-load a shadowing file and the repo-root `.env` is
// the only env file in dev (production gets `.env.prod` via the compose
// env_file instead, which lands in process.env directly). This module walks
// up from cwd and imports ONLY allowlisted keys that are not already set,
// never overriding explicit values and never logging or returning values.
//
// The allowlist is the SSOT inventory (ssotEnvKeys()/isSsotEnvKey): the source
// adapters' credentials (derived from SOURCE_ADAPTERS[*].credentialEnv so it
// cannot drift), the LLM and scheduler NOTIFY families, the executor agent-mode
// family (*_AGENTS), and the exact-name keys the root .env owns — see design
// docs/designs/2026-11-13-env-single-source-design.md §3.2 (§10 amendment adds
// the OAuth/request-meta keys). env-keys.ts and scripts/lib/env-drift.ts
// derive their admission from this same inventory.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { SOURCE_ADAPTERS } from "../../../scripts/co-newbiz/source-adapters.ts";
import { parseEnvValue } from "../../../scripts/lib/env-value.ts";

const EXTRA_KEYS = ["TAVILY_API_KEY", "BRAVE_SEARCH_API_KEY", "SERPER_API_KEY"] as const;
const LLM_KEY = /^CO_NEWBIZ_LLM_[A-Z_0-9]+$/;
// Scheduler notification transport (ADR-0189/0190, design 2026-10-29-scheduled-jobs-design section 13.1):
// SMTP credentials and webhook target URLs for notify.deliver/notify.digest. Prefix rule on purpose —
// NOTIFY_WEBHOOK_URL_<CHANNEL> grows with new channel keys. Secret values are still scrubbed centrally
// by db/lib/secret-scrubber.ts; this allowlist only decides what the root-env loader may lift into process.env.
const NOTIFY_KEY = /^NOTIFY_[A-Z_0-9]+$/;
// Executor agent modes (ADR-0098/0099 seams: CO_NEWBIZ_BUSINESS_CASE_AGENTS,
// CO_NEWBIZ_DD_TAILOR_AGENTS). Family regex on purpose, matching the LLM/NOTIFY
// prefix-wildcard style (DEC-20261104-04) so a future executor seam needs no loader edit.
const AGENTS_KEY = /^CO_NEWBIZ_[A-Z_0-9]+_AGENTS$/;
// Exact-name SSOT keys the root .env owns (design 2026-11-13-env-single-source §3.2;
// §10 amendment, 2026-11-19, adds the OAuth/request-meta keys — standing rule: every
// direct process.env reader (ADR-0203 shape) must be registered here, or the dev
// server never sees its root .env value).
// Explicitly NOT here: CO_NEWBIZ_ALLOWED_DEV_ORIGINS (its own reader at next.config eval),
// CO_NEWBIZ_DIST_DIR (read before instrumentation — spawn env only),
// CO_NEWBIZ_API_BASE_URL / CO_NEWBIZ_API_TOKEN (MCP client contract, not server process.env),
// DATABASE_URL (Prisma-CLI tooling: it lives in the root .env now, but prisma.config.ts
// loads it itself — NOT via this loader).
const SSOT_EXTRA_KEYS = [
  "CO_NEWBIZ_DB_PATH",
  "WEB_SEARCH_DDG_ENABLED",
  "WEB_SEARCH_PLAYWRIGHT_ENABLED",
  "CHROME_PATH",
  "CO_NEWBIZ_BOOTSTRAP_MIGRATIONS",
  "CO_NEWBIZ_ALLOW_REGISTER",
  // ADR-0208 slice 4: automated KOFIA grade-yield collection, OFF unless exactly "on" (db/lib/kofia-grade-yield.ts).
  "CO_NEWBIZ_KOFIA_COLLECT",
  // OAuth / request-meta keys (ADR-0203; §10 amendment 2026-11-19). Read
  // directly from process.env at request time, so loader admission is the only
  // channel a root .env value has to reach them in dev.
  "CO_NEWBIZ_PUBLIC_ORIGIN",
  "CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST",
  "CO_NEWBIZ_AUDIT_IP_HMAC_KEY",
  // ADR-0240 / design 2026-12-22-audit-followups-design §4: optional HMAC
  // protection for the tamper-evident audit_log hash chain.
  "CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY",
  "CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEY_ID",
  "CO_NEWBIZ_AUDIT_CHAIN_HMAC_KEYS",
  "CO_NEWBIZ_TRUST_PROXY_HEADERS",
  // T-20261208-007 item 1: second half of edge trust. A Transform Rule at the
  // Cloudflare edge injects X-Co-Newbiz-Edge; CF-Connecting-IP is honoured only
  // when this value matches. Unset => fail-closed shared bucket.
  "CO_NEWBIZ_EDGE_SECRET",
] as const;

/** Exact-name allowlist for non-LLM keys (adapter credentials + search providers). */
export function pipelineEnvKeys(): Set<string> {
  const keys = new Set<string>(EXTRA_KEYS);
  for (const a of Object.values(SOURCE_ADAPTERS)) if (a.credentialEnv) keys.add(a.credentialEnv);
  return keys;
}

/**
 * Exact-name SSOT inventory (design 2026-11-13-env-single-source §3.2) — the one
 * key list shared by the loader walk, the CLI twin (env-keys.ts) and the drift
 * guard (env-drift.ts). Prefix-wildcard families (LLM/NOTIFY/agent modes) cannot
 * be enumerated; match them through isSsotEnvKey().
 */
export function ssotEnvKeys(): Set<string> {
  const keys = pipelineEnvKeys();
  for (const k of SSOT_EXTRA_KEYS) keys.add(k);
  return keys;
}

/** SSOT admission: exact inventory names plus the wildcard families. */
export function isSsotEnvKey(name: string): boolean {
  return LLM_KEY.test(name) || NOTIFY_KEY.test(name) || AGENTS_KEY.test(name) || ssotEnvKeys().has(name);
}

/** Back-compat alias — the predicate predates the SSOT inventory naming. */
export const isPipelineEnvKey = isSsotEnvKey;

let loaded = false;
let startDirOverride: string | null = null;
const fromRootEnv = new Set<string>();

export function loadRootEnvPipelineKeys(): void {
  if (loaded) return;
  loaded = true;
  try {
    // cwd is the anchor (import.meta.dir is unreliable in bundled server chunks).
    let dir = startDirOverride ?? /*turbopackIgnore: true*/ process.cwd();
    for (let i = 0; i < 6; i++) {
      const envPath = join(dir, ".env");
      if (existsSync(envPath)) {
        for (const line of readFileSync(envPath, "utf-8").split(/\r?\n/)) {
          const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
          if (!m || !isPipelineEnvKey(m[1])) continue;
          const value = parseEnvValue(m[2], m[1]);
          if (process.env[m[1]] === undefined) {
            process.env[m[1]] = value;
            fromRootEnv.add(m[1]);
          } else if (value !== process.env[m[1]]) {
            // Boot-time drift warn (design 2026-11-13-env-single-source §3.4B, §10
            // amendment): a spawn-env value shadows a DIFFERENT root .env value. With
            // the app-side .env retired there is no auto-load shadow source left —
            // spawn env is the only one. Warn-only — a dev server must not refuse to
            // boot on config hygiene; the CLI env-check gate is the hard stop.
            // Equal shadows stay silent; values are never printed.
            console.warn(
              `[root-env] ${m[1]}: a value provided by the environment (spawn env) shadows a different value in the repo-root .env — root .env is the SSOT; align or remove the shadowing copy`,
            );
          }
        }
      }
      const parent = dirname(dir);
      if (parent === dir) return;
      dir = parent;
    }
  } catch {
    // env discovery is best-effort — callers fall back to deterministic paths
  }
}

/** Where a key's value came from; never the value itself. */
export function envKeySource(name: string): "process_env" | "root_env" | null {
  if (!process.env[name]?.trim()) return null;
  return fromRootEnv.has(name) ? "root_env" : "process_env";
}

/** Test seam: forget load state and optionally anchor the walk at `startDir`. */
export function resetRootEnvForTests(startDir: string | null = null): void {
  loaded = false;
  startDirOverride = startDir;
  fromRootEnv.clear();
}
