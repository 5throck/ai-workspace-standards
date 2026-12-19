/**
 * Per-turn variable resolution, policy checks, budgets and audit helpers
 * (design 2026-12-19 co-workspace environment variables §3, §4, §5, §10 stage 4).
 *
 * Resolution runs once inside the team chat lock, before the child starts; the returned
 * plan is the turn's snapshot. Values enter only the child/CLI env (bare `-e NAME` in any
 * Docker argv) and never config files, turn rows, audits or logs.
 */

import { HttpError } from "./http";
import type { AuditLog } from "./hardening";
import { allowlistedEnv } from "./hermes";
import { GatewayConfig, resolveLlmProviderKey, runtimeProviderKeyEnv } from "./config";
import { auditSafeEnvName, validateEnvName } from "./env-names";
import { buildRedactionSet, type RedactionSet } from "./redaction";
import type { CallerKind, EffectiveVariable, StoredVariableRow, VariableStore } from "./variable-store";
import {
  MAX_ENV_TOTAL_CHARS,
  RUNTIME_TURN_PROFILES,
} from "./docker-broker-policy";

/** Store injection budget (design §3 item 11): worst-case JSON-escaped store entries. */
export const MAX_STORE_BUDGET_BYTES = 32 * 1024;

export interface TurnVariablePlan {
  mode: "store" | "inject";
  /** Names to audit (`variable.inject`); deterministic sorted order. */
  auditNames: string[];
  /** Values to inject into the child/CLI env (inject mode only). */
  storeEnv: Record<string, string>;
  /** Selected effective row ids (for last_injected_at in inject mode). */
  selectedRowIds: string[];
  /** Secret rows selected for injection: `<id>@<version>` marker entries. */
  secretMarkers: Array<{ id: string; version: number }>;
  /** Secret literal redaction set merged into the turn's runtime redaction. */
  redaction?: RedactionSet;
  storeBudgetBytes: number;
  envTotalChars: number;
}

export interface PlanTurnVariablesInput {
  store: VariableStore;
  tenantId: string;
  callerKind: CallerKind;
  actingPrincipal?: string | null;
  cfg: GatewayConfig;
  /** Turn config variant carrying the per-session attach provider key when present. */
  turnCfg: GatewayConfig;
  attach: boolean;
  baseEnv?: Record<string, string | undefined>;
}

/**
 * Worst-case JSON-escaped UTF-8 byte length of a string: every quote, backslash, control
 * or non-ASCII code unit counts as 6 bytes (`\uXXXX` worst case), printable ASCII as 1.
 */
export function worstCaseJsonEscapedBytes(value: string): number {
  let bytes = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code > 0x7e || code === 0x22 || code === 0x5c) bytes += 6;
    else bytes += 1;
  }
  return bytes;
}

/** Per-row store budget: worst-case JSON-escaped `NAME=value` plus 1 separator byte. */
export function computeStoreBudget(entries: Array<{ name: string; value: string }>): number {
  let total = 0;
  for (const entry of entries) {
    total += worstCaseJsonEscapedBytes(`${entry.name}=${entry.value}`) + 1;
  }
  return total;
}

export function assertStoreBudget(entries: Array<{ name: string; value: string }>): number {
  const total = computeStoreBudget(entries);
  if (total > MAX_STORE_BUDGET_BYTES) {
    throw new HttpError(409, "injected variables exceed the 32 KiB store injection budget", "variables_too_large");
  }
  return total;
}

/** Broker Env total budget: UTF-16 code units of the full `NAME=value` entries. */
export function assertEnvTotalBudget(pairs: string[]): number {
  let total = 0;
  for (const pair of pairs) total += pair.length;
  if (total > MAX_ENV_TOTAL_CHARS) {
    throw new HttpError(409, "injected variables exceed the 64 KiB environment budget", "variables_too_large");
  }
  return total;
}

/** Reject a collision with a managed ambient/Docker/provider name (never silently drop). */
export function assertNoVariableNameCollisions(names: Iterable<string>, managedNames: Iterable<string>): void {
  const managed = new Set(managedNames);
  for (const name of names) {
    if (managed.has(name)) {
      throw new HttpError(
        409,
        `variable ${name} collides with a managed environment variable`,
        "variable_name_collision",
      );
    }
  }
}

function sortEntries(entries: EffectiveVariable[]): EffectiveVariable[] {
  return [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

function managedEnvNames(input: PlanTurnVariablesInput, baseEnv: Record<string, string | undefined>): Set<string> {
  const names = new Set<string>();
  for (const k of Object.keys(allowlistedEnv(baseEnv))) names.add(k);
  for (const k of Object.keys(baseEnv)) {
    if (/^DOCKER_/.test(k)) names.add(k);
  }
  const provider = resolveLlmProviderKey(input.turnCfg);
  if (provider) names.add(provider.name);
  const runtimeEnv = runtimeProviderKeyEnv(input.cfg.runtime, input.turnCfg);
  for (const k of Object.keys(runtimeEnv ?? {})) names.add(k);
  return names;
}

function dockerEnvPairsForTurn(
  input: PlanTurnVariablesInput,
  storeRows: Array<{ name: string; value: string }>,
): string[] {
  const runtime = input.cfg.runtime;
  const profile = RUNTIME_TURN_PROFILES[runtime];
  if (!profile) return storeRows.map((r) => `${r.name}=${r.value}`);
  const required = Object.entries(profile.requiredEnv).map(([k, v]) => `${k}=${v}`);
  let extra: string[] = [];
  let provider: { name: string; value: string } | null = null;
  if (runtime === "hermes") {
    provider = resolveLlmProviderKey(input.turnCfg);
  } else {
    const runtimeEnv = runtimeProviderKeyEnv(runtime, input.turnCfg) ?? {};
    extra = Object.entries(runtimeEnv)
      .filter(([k]) => !k.endsWith("_API_KEY"))
      .map(([k, v]) => `${k}=${v}`);
    const secret = Object.entries(runtimeEnv).find(([k]) => k.endsWith("_API_KEY"));
    provider = secret ? { name: secret[0], value: secret[1] } : null;
  }
  return [
    ...required,
    ...extra,
    ...(provider ? [`${provider.name}=${provider.value}`] : []),
    ...storeRows.map((r) => `${r.name}=${r.value}`),
  ];
}

/**
 * Resolve the effective set for one turn and enforce the injection policy:
 *  - `store` mode: no decrypt/refusal/env; names that would inject are audited;
 *  - `inject` mode: caller-kind filtering (already applied by the store), shared name
 *    rules, attach/volume secret refusals, process-mode plain-only rule, decrypt (sealed
 *    rows that would inject return 503 variables_sealed), collision checks, budgets.
 * Returns the per-turn snapshot (values held in memory only).
 */
export function planTurnVariables(input: PlanTurnVariablesInput): TurnVariablePlan {
  const cfg = input.cfg;
  const baseEnv = input.baseEnv ?? process.env;
  // Personal layer applies only to the turn's acting principal (design §1). A missing,
  // empty or anonymous principal resolves no personal rows. Precedence is platform → team
  // → personal inside the store, then caller-kind filtering.
  const personalPrincipal =
    typeof input.actingPrincipal === "string" && input.actingPrincipal !== "" && input.actingPrincipal !== "anonymous"
      ? input.actingPrincipal
      : undefined;
  const entries = sortEntries(
    input.store.listEffectiveForTenant(input.tenantId, {
      callerKind: input.callerKind,
      ...(personalPrincipal ? { principal: personalPrincipal } : {}),
    }),
  );

  if (cfg.variablesMode === "store") {
    return {
      mode: "store",
      auditNames: entries.map((e) => e.name),
      storeEnv: {},
      selectedRowIds: [],
      secretMarkers: [],
      storeBudgetBytes: 0,
      envTotalChars: 0,
    };
  }

  // Attach tenants receive plain variables only: a filtered set selecting any secret row is
  // refused before the child starts (default secret inject_for already excludes attach).
  if (input.attach && entries.some((e) => e.kind === "secret")) {
    throw new HttpError(
      409,
      "secret variables cannot be injected into attach turns",
      "secrets_unsupported_for_attach",
    );
  }
  // Volume mode cannot scrub runtime transcripts from the gateway: refuse injecting turns
  // whose filtered set selects any secret row; plain-only turns still run.
  if (cfg.dataVolume && entries.some((e) => e.kind === "secret")) {
    throw new HttpError(
      409,
      "secret variables require scrub access in volume mode",
      "secrets_require_scrub_access",
    );
  }

  let selected: EffectiveVariable[];
  if (cfg.isolation === "process") {
    // Process isolation: plain variables only, and only with the explicit ACK; secret rows
    // are excluded without refusing (they are never injected).
    if (!cfg.variablesProcessAck) selected = [];
    else selected = entries.filter((e) => e.kind !== "secret");
  } else {
    selected = entries;
  }

  // Shared name rules rechecked at injection: a reserved/invalid name inserted directly
  // into the DB is never injected.
  for (const entry of selected) {
    const check = validateEnvName(entry.name);
    if (!check.ok) {
      if (check.reason === "reserved") {
        throw new HttpError(409, "a stored variable name is reserved — refusing turn", "variables_reserved_name");
      }
      throw new HttpError(409, "a stored variable name has an invalid format — refusing turn", "variables_invalid_name");
    }
  }
  assertNoVariableNameCollisions(
    selected.map((e) => e.name),
    managedEnvNames(input, baseEnv),
  );

  // Decrypt selected rows (snapshot). Sealed rows that would be injected refuse 503;
  // decrypt failures are audited by the store (`variable.decrypt.failed`).
  const rows: Array<{ row: StoredVariableRow; value: string; kind: "plain" | "secret" }> = [];
  for (const entry of selected) {
    const row = input.store.getRowById(entry.id);
    if (!row) {
      throw new HttpError(503, "variable is sealed", "variables_sealed");
    }
    const value = input.store.decryptRowForRead(row, input.actingPrincipal ?? "system");
    rows.push({ row, value, kind: row.kind });
  }

  const budgetRows = rows.map((r) => ({ name: r.row.name, value: r.value }));
  const storeBudgetBytes = assertStoreBudget(budgetRows);

  let envTotalChars = budgetRows.reduce((n, r) => n + `${r.name}=${r.value}`.length, 0);
  if (cfg.isolation === "docker" && rows.length > 0) {
    envTotalChars = assertEnvTotalBudget(dockerEnvPairsForTurn(input, budgetRows));
  }

  const storeEnv: Record<string, string> = {};
  for (const r of rows) storeEnv[r.row.name] = r.value;

  const secretRows = rows.filter((r) => r.kind === "secret");
  const secretSet =
    secretRows.length > 0
      ? buildRedactionSet(secretRows.map((r) => ({ name: r.row.name, value: r.value })))
      : undefined;
  const redaction = secretSet && secretSet.forms.length > 0 ? secretSet : undefined;

  return {
    mode: "inject",
    auditNames: rows.map((r) => r.row.name),
    storeEnv,
    selectedRowIds: rows.map((r) => r.row.id),
    secretMarkers: secretRows.map((r) => ({ id: r.row.id, version: r.row.version })),
    ...(redaction ? { redaction } : {}),
    storeBudgetBytes,
    envTotalChars,
  };
}

/**
 * Emit the `variable.inject` audit row(s) at turn start (design §5): actor = acting
 * principal or anonymous, target `team:<tenantId>`, detail
 * `turn_id=<id> caller=<kind> names=<sorted names>`. A long name list continues across
 * further rows so every detail stays within the 500-character audit limit.
 */
export function recordVariableInjectAudit(
  audit: AuditLog,
  opts: {
    tenantId: string;
    turnId: string;
    callerKind: CallerKind;
    names: string[];
    actor?: string | null;
  },
): void {
  const actor = opts.actor ?? "anonymous";
  const target = `team:${opts.tenantId}`;
  const prefix = `turn_id=${opts.turnId} caller=${opts.callerKind} names=`;
  const maxLen = 500;
  const safeNames = opts.names.map((n) => auditSafeEnvName(n)).sort();
  if (safeNames.length === 0) {
    audit.record(actor, "variable.inject", target, prefix);
    return;
  }
  const available = maxLen - prefix.length;
  const chunks: string[] = [];
  let current = "";
  for (const raw of safeNames) {
    const name = raw.length > available ? raw.slice(0, available) : raw;
    if (current === "") {
      current = name;
      continue;
    }
    const candidate = `${current},${name}`;
    if (prefix.length + candidate.length <= maxLen) current = candidate;
    else {
      chunks.push(current);
      current = name;
    }
  }
  if (current !== "") chunks.push(current);
  for (const chunk of chunks) {
    audit.record(actor, "variable.inject", target, `${prefix}${chunk}`);
  }
}
