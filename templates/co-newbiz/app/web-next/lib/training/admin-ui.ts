// Client-safe helpers and response types for the /admin/training console.
// No DB or server-only imports here so the page bundle can use this module.
import { ApiError } from "../api.ts";
import type { TrainingCredential, TrainingRunRow, TrainingScenarioPublic, TrainingUserRole } from "./types.ts";

export interface TrainingLocaleEntry {
  code: string;
  status: string;
  synced_at?: string | null;
  registered: boolean;
}

export interface TrainingScenarioAccount {
  user_id: string;
  persona_key: string;
  account_kind: string;
  role: TrainingUserRole | string;
  learner_no: number | null;
  status: string | null;
  display_name: string | null;
}

export interface TrainingScenarioAdmin extends TrainingScenarioPublic {
  active_run: TrainingRunRow | null;
  latest_run: TrainingRunRow | null;
  catalog_outdated: boolean;
  accounts: TrainingScenarioAccount[];
  locales: Record<string, string | null>;
}

export interface TrainingAccountsSummaryRow {
  run_id: string;
  scenario_id: string;
  account_kind: string;
  role: TrainingUserRole | string;
  status: string | null;
  count: number;
}

export interface TrainingScenariosOverview {
  profile: "standard" | "training";
  is_training_profile: boolean;
  locales: TrainingLocaleEntry[];
  scenarios: TrainingScenarioAdmin[];
  recent_runs: TrainingRunRow[];
  accounts_summary: TrainingAccountsSummaryRow[];
}

export interface RunCountsSummary {
  rows_by_table: Record<string, number>;
  rows_total: number;
  accounts_created: number;
  accounts_reset: number;
  localized_rows: number;
}

export interface RunRetainedSummary {
  immutable_retained: Record<string, number>;
  revoked_retained: Record<string, number>;
  immutable_total: number;
  revoked_total: number;
}

function numberRecord(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === "number" && Number.isFinite(raw)) out[key] = raw;
  }
  return out;
}

export function sumCounts(counts: Record<string, number>): number {
  return Object.values(counts).reduce((acc, n) => acc + n, 0);
}

export function sortedCountEntries(counts: Record<string, number>): Array<[string, number]> {
  return Object.entries(counts).sort(([a, av], [b, bv]) => bv - av || a.localeCompare(b));
}

export function parseRunCounts(json: string | null | undefined): RunCountsSummary | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const rowsByTable = numberRecord(obj.rows_by_table);
    return {
      rows_by_table: rowsByTable,
      rows_total: typeof obj.rows_total === "number" ? obj.rows_total : sumCounts(rowsByTable),
      accounts_created: typeof obj.accounts_created === "number" ? obj.accounts_created : 0,
      accounts_reset: typeof obj.accounts_reset === "number" ? obj.accounts_reset : 0,
      localized_rows: typeof obj.localized_rows === "number" ? obj.localized_rows : 0,
    };
  } catch {
    return null;
  }
}

export function parseRunRetained(json: string | null | undefined): RunRetainedSummary | null {
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    const immutable = numberRecord(obj.immutable_retained);
    const revoked = numberRecord(obj.revoked_retained);
    return {
      immutable_retained: immutable,
      revoked_retained: revoked,
      immutable_total: sumCounts(immutable),
      revoked_total: sumCounts(revoked),
    };
  } catch {
    return null;
  }
}

export function scenarioStatus(
  scenario: Pick<TrainingScenarioAdmin, "active_run" | "latest_run">,
): "active" | "removed" | "never" {
  if (scenario.active_run) return "active";
  if (scenario.latest_run?.status === "removed") return "removed";
  return "never";
}

export interface CredentialCsvHeaders {
  persona: string;
  userId: string;
  role: string;
  learnerNo: string;
  password: string;
}

function csvField(value: string | number): string {
  const text = String(value);
  if (/[",\r\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}

/** Builds a CSV with one row per credential. Header labels are caller-localized. */
export function buildCredentialsCsv(credentials: readonly TrainingCredential[], headers: CredentialCsvHeaders): string {
  const lines: string[] = [
    [headers.persona, headers.userId, headers.role, headers.learnerNo, headers.password].map(csvField).join(","),
  ];
  for (const cred of credentials) {
    lines.push(
      [
        cred.persona_key,
        cred.user_id,
        cred.role,
        cred.learner_no === null ? "" : cred.learner_no,
        cred.temporary_password,
      ]
        .map(csvField)
        .join(","),
    );
  }
  return lines.join("\r\n");
}

export function credentialsCsvFilename(scenarioId: string, runSeq: number): string {
  const safeScenario = scenarioId
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `training-${safeScenario || "scenario"}-run-${runSeq}-credentials.csv`;
}

/**
 * Resolve user-facing text for an API error. Catalog lookup wins (passed in as
 * `translate`, which returns null when the code is unmapped); otherwise the
 * ApiError message (already server-provided English) is the fallback.
 */
export function apiErrorText(
  err: unknown,
  fallback: string,
  translate: (code: string, values: Record<string, string | number>) => string | null,
): string {
  if (err instanceof ApiError) {
    const values: Record<string, string | number> = {};
    for (const [key, raw] of Object.entries(err.details ?? {})) {
      if (typeof raw === "string" || typeof raw === "number") values[key] = raw;
    }
    const localized = translate(err.code, values);
    if (localized) return localized;
    return err.message || err.rawMessage || fallback;
  }
  if (err instanceof Error && err.message) return err.message;
  return fallback;
}
