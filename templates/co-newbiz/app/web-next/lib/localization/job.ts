// Localization job (ADR-0230 / design 2026-12-16-llm-output-locale §9.2-§9.3,
// §12 row 8). Execution job kind `localize_artifact`, resource class `llm`.
//
// Input: entity type/id, target locale and optional field list. The job reads
// the entity's current source rows, skips fields whose current target row is
// fresh with a matching source_hash (already localized) or human_edited (never
// overwritten by machine translation — Q5), translates the rest with the
// registry prompt i18n.localize_fields, validates the reply deterministically
// (one retry with `_shared.json_retry_reminder`; no row is written when the
// retry also fails) and appends machine_translated rows in one transaction.
import type { Database } from "bun:sqlite";
import { ulid } from "../../../../db/lib/ulid.ts";
import { defaultLocaleConfig, getLocaleEntry, type Locale, type LocaleConfig } from "../../i18n/config.ts";
import { completeDetailed, type AgentCallMeta, type LlmMessage } from "../llm.ts";
import { estimateTokens, totalTokens, type LlmUsage } from "../llm-usage.ts";
import { NonRetryableJobError } from "../execution-jobs.ts";
import { renderFragment, renderPrompt } from "../prompts.ts";
import { manifestFor } from "./manifest.ts";
import { loadCurrentLocalizedRows, resolveEntitySourceLocale, type LocalizedContentRow } from "./read.ts";
import { sha256Hex } from "./source-writes.ts";
import { validateTranslation, type TranslationViolation } from "./validator.ts";
import { localizationPolicyCheck, resolveLocalizationScope } from "./scope.ts";

export const LOCALIZATION_JOB_KIND = "localize_artifact";
export const LOCALIZATION_JOB_ACTOR = "localization-job";
export const LOCALIZATION_PROMPT_KEY = "i18n.localize_fields";
export const DEFAULT_LOCALIZATION_RUN_TOKEN_CAP = 120_000;

/** Per-run token cap — env LOCALIZATION_RUN_TOKEN_CAP, default 120k (the
 * env-overridable cap pattern of REVIEW_MONTHLY_TOKEN_CAP). */
export function localizationRunTokenCap(): number {
  const raw = Number(process.env.LOCALIZATION_RUN_TOKEN_CAP);
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : DEFAULT_LOCALIZATION_RUN_TOKEN_CAP;
}

export interface LocalizeArtifactPayload {
  entityType?: string;
  entityId?: string;
  targetLocale?: string;
  locale?: string;
  fields?: unknown;
  entity_type?: string;
  entity_id?: string;
  target_locale?: string;
  outputLocale?: string;
  /** Optional per-run token cap override carried by backfill batch jobs. */
  tokenCap?: number;
  /** Optional batch id carried by backfill batch jobs (diagnostics only). */
  batchId?: string;
  /** Requester identity re-checked for project membership at execution. */
  requestedBy?: string;
  /** Owning project/opportunity ids captured at enqueue (audit/policy scope). */
  projectId?: string | null;
  opportunityId?: string | null;
}

export interface LocalizeLlmResult {
  text: string;
  usage?: LlmUsage | null;
  callId?: string | null;
}

export type LocalizeLlmCall = (
  messages: LlmMessage[],
  opts: { agent: AgentCallMeta; maxTokens: number },
) => Promise<LocalizeLlmResult>;

export interface LocalizeDeps {
  callLlm?: LocalizeLlmCall;
  now?: () => string;
  config?: LocaleConfig;
  runTokenCap?: number;
}

export interface LocalizeJobContext {
  db: Database;
  job?: { id?: string; created_by?: string } | null;
}

export type LocalizeSkipReason = "fresh" | "human_edited" | "source_locale" | "not_selected";

export interface LocalizeArtifactResult {
  entityType: string;
  entityId: string;
  targetLocale: string;
  sourceLocale: string;
  translated: string[];
  skipped: Array<{ path: string; reason: LocalizeSkipReason }>;
  deferred: string[];
  tokenCapHit: boolean;
  usageTokens: number;
  attempts: number;
}

function defaultCallLlm(): LocalizeLlmCall {
  return async (messages, opts) => {
    const result = await completeDetailed(messages, {
      temperature: 0,
      maxTokens: opts.maxTokens,
      agent: opts.agent,
    });
    return { text: result.text, usage: result.usage, callId: result.callId ?? null };
  };
}

function parseReply(raw: string): unknown {
  const cleaned = String(raw ?? "")
    .replace(/```(?:json)?/gi, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(cleaned.slice(start, end + 1)) as unknown;
  } catch {
    return undefined;
  }
}

function withRetryReminder(messages: LlmMessage[], violations: readonly TranslationViolation[] = []): LlmMessage[] {
  const reminder = renderFragment("_shared.json_retry_reminder");
  const detail =
    violations.length > 0
      ? `\n\nValidation failed for: ${logViolationSummary([...violations])}. Fix those fields and return the complete JSON map. Keep every source digit sequence as digits (never words), never add a digit for a source number word, never repeat a distributive numeral, and keep every bracketed marker including numeric markers such as [2], every date component, unit, URL and code token exactly as in the source; do not convert scales.`
      : "";
  const content = `${reminder}${detail}`;
  const last = messages[messages.length - 1];
  if (last?.role === "user") {
    return [...messages.slice(0, -1), { ...last, content: `${last.content}\n\n${content}` }];
  }
  return [...messages, { role: "user", content }];
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

interface ParsedPayload {
  entityType: string;
  entityId: string;
  targetLocale: Locale;
  fields: string[] | null;
  tokenCap: number | null;
  requestedBy: string | null;
  projectId: string | null;
  opportunityId: string | null;
}

function parsePayload(payload: unknown, config: LocaleConfig): ParsedPayload {
  const record =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as LocalizeArtifactPayload)
      : ({} as LocalizeArtifactPayload);
  const entityType = asString(record.entityType) ?? asString(record.entity_type);
  const entityId = asString(record.entityId) ?? asString(record.entity_id);
  const targetRaw = asString(record.targetLocale) ?? asString(record.target_locale) ?? asString(record.locale);
  if (!entityType) throw new NonRetryableJobError("localize_artifact: payload.entityType is required.");
  if (!entityId) throw new NonRetryableJobError("localize_artifact: payload.entityId is required.");
  if (!targetRaw) throw new NonRetryableJobError("localize_artifact: payload.targetLocale is required.");
  if (!config.isLocale(targetRaw)) {
    throw new NonRetryableJobError(
      `localize_artifact: unsupported targetLocale '${targetRaw}' (expected an active or preview locale code).`,
    );
  }
  if (!manifestFor(entityType)) {
    throw new NonRetryableJobError(`localize_artifact: unknown entityType '${entityType}' (no localization manifest).`);
  }
  let fields: string[] | null = null;
  if (record.fields !== undefined && record.fields !== null) {
    if (!Array.isArray(record.fields) || record.fields.some((f) => typeof f !== "string" || f.trim() === "")) {
      throw new NonRetryableJobError("localize_artifact: payload.fields must be a string array when provided.");
    }
    fields = [...new Set(record.fields as string[])];
  }
  let tokenCap: number | null = null;
  if (record.tokenCap !== undefined && record.tokenCap !== null) {
    if (
      typeof record.tokenCap !== "number" ||
      !Number.isFinite(record.tokenCap) ||
      !Number.isInteger(record.tokenCap) ||
      record.tokenCap <= 0
    ) {
      throw new NonRetryableJobError("localize_artifact: payload.tokenCap must be a positive integer when provided.");
    }
    tokenCap = record.tokenCap;
  }
  return {
    entityType,
    entityId,
    targetLocale: targetRaw,
    fields,
    tokenCap,
    requestedBy: asString(record.requestedBy),
    projectId: asString(record.projectId),
    opportunityId: asString(record.opportunityId),
  };
}

function ensureLocaleRow(db: Database, code: string, nowIso: string): void {
  const existing = db.query("SELECT code FROM md_locale WHERE code = ?").get(code);
  if (existing) return;
  db.run("INSERT OR IGNORE INTO md_locale (code, status, synced_at) VALUES (?, ?, ?)", [
    code,
    getLocaleEntry(code)?.status ?? "active",
    nowIso,
  ]);
}

function logViolationSummary(violations: TranslationViolation[]): string {
  return violations
    .slice(0, 5)
    .map((v) => (v.path ? `${v.code}@${v.path}` : v.code))
    .join(", ");
}

export async function runLocalizeArtifact(
  payload: unknown,
  ctx: LocalizeJobContext,
  deps: LocalizeDeps = {},
): Promise<LocalizeArtifactResult> {
  const config = deps.config ?? defaultLocaleConfig;
  const { entityType, entityId, targetLocale, fields, tokenCap, requestedBy, projectId, opportunityId } = parsePayload(
    payload,
    config,
  );
  const db = ctx.db;
  // Re-check MNPI exclusion and requester membership at execution (ADR-0237
  // decision 8): a project classified MNPI or a revoked member stops the job
  // before any source text is rendered or sent to the provider.
  const resolvedScope = resolveLocalizationScope(db, entityType, entityId);
  const policy = localizationPolicyCheck(db, {
    entityType,
    entityId,
    actor: requestedBy,
    projectId: resolvedScope.projectId ?? projectId,
    opportunityId: resolvedScope.opportunityId ?? opportunityId,
  });
  if (!policy.allowed) {
    throw new NonRetryableJobError(
      policy.reason === "mnpi_refused"
        ? "localize_artifact: localization refused — MNPI-flagged project content is not machine-translated."
        : "localize_artifact: localization refused — requester is not an active member of the project.",
    );
  }
  const rows = loadCurrentLocalizedRows(db, entityType, entityId);
  const sourceLocale = resolveEntitySourceLocale(rows, config);
  const sourceRows = rows
    .filter((row) => row.is_source === 1 && row.locale === sourceLocale)
    .sort((a, b) => a.field_path.localeCompare(b.field_path));

  const baseResult = (): LocalizeArtifactResult => ({
    entityType,
    entityId,
    targetLocale,
    sourceLocale,
    translated: [],
    skipped: [],
    deferred: [],
    tokenCapHit: false,
    usageTokens: 0,
    attempts: 0,
  });

  if (sourceRows.length === 0) {
    throw new NonRetryableJobError(
      `localize_artifact: no source rows for ${entityType}/${entityId} — source localized_content rows are required.`,
    );
  }

  if (targetLocale === sourceLocale) {
    const result = baseResult();
    result.skipped = sourceRows.map((row) => ({ path: row.field_path, reason: "source_locale" as const }));
    return result;
  }

  const targetByPath = new Map(
    rows.filter((row) => row.locale === targetLocale).map((row) => [row.field_path, row] as const),
  );
  const selectedSet = fields ? new Set(fields) : null;
  const skipped: LocalizeArtifactResult["skipped"] = [];
  const pending: Array<{ source: LocalizedContentRow; existing: LocalizedContentRow | undefined }> = [];

  for (const source of sourceRows) {
    if (selectedSet && !selectedSet.has(source.field_path)) {
      skipped.push({ path: source.field_path, reason: "not_selected" });
      continue;
    }
    const existing = targetByPath.get(source.field_path);
    if (existing && existing.provenance === "human_edited") {
      skipped.push({ path: source.field_path, reason: "human_edited" });
      continue;
    }
    if (existing && existing.status === "fresh" && existing.source_hash === source.content_hash) {
      skipped.push({ path: source.field_path, reason: "fresh" });
      continue;
    }
    pending.push({ source, existing });
  }

  const result = baseResult();
  result.skipped = skipped;
  if (pending.length === 0) return result;

  // Per-run token cap: select a deterministic prefix of pending fields that fits
  // the estimated prompt + reply budget. Remaining fields stay deferred and are
  // picked up by a later run (the fresh source_hash skip makes this resumable).
  const cap = deps.runTokenCap ?? tokenCap ?? localizationRunTokenCap();
  const selected: Array<{ source: LocalizedContentRow; existing: LocalizedContentRow | undefined }> = [];
  const selectedMap: Record<string, string> = {};
  let rendered = null as ReturnType<typeof renderPrompt> | null;
  for (const item of pending) {
    const candidateMap = { ...selectedMap, [item.source.field_path]: item.source.content };
    const candidate = renderPrompt(LOCALIZATION_PROMPT_KEY, {
      outputLocale: targetLocale,
      params: { fields: JSON.stringify(candidateMap) },
    });
    const estimateIn = estimateTokens(candidate.messages.map((m) => m.content).join("\n"));
    const estimateOut = estimateTokens(JSON.stringify(candidateMap)) * 2 + 100;
    if (estimateIn + estimateOut > cap && selected.length > 0) break;
    if (estimateIn + estimateOut > cap && selected.length === 0) {
      result.deferred = pending.map((p) => p.source.field_path);
      result.tokenCapHit = true;
      return result;
    }
    selected.push(item);
    selectedMap[item.source.field_path] = item.source.content;
    rendered = candidate;
  }
  result.deferred = pending.slice(selected.length).map((p) => p.source.field_path);
  result.tokenCapHit = result.deferred.length > 0;

  if (!rendered) {
    result.deferred = pending.map((p) => p.source.field_path);
    result.tokenCapHit = true;
    return result;
  }

  const maxTokens = Math.min(8000, Math.max(1000, estimateTokens(JSON.stringify(selectedMap)) * 2 + 300));
  const agent: AgentCallMeta = {
    ...rendered.agent,
    functionName: LOCALIZATION_PROMPT_KEY,
    ...(policy.projectId ? { projectId: policy.projectId } : {}),
    detail: {
      ...(rendered.agent.detail ?? {}),
      outputLocale: targetLocale,
      entityType,
      entityId,
      fields: selected.length,
      ...(requestedBy ? { requestedBy } : {}),
    },
  };
  const callLlm = deps.callLlm ?? defaultCallLlm();
  let usageTokens = 0;
  let targetMap: Record<string, string> | null = null;
  let callId: string | null = null;
  let attempts = 0;
  let retryViolations: readonly TranslationViolation[] = [];

  for (let attempt = 1; attempt <= 2; attempt++) {
    attempts = attempt;
    const messages = attempt === 1 ? rendered.messages : withRetryReminder(rendered.messages, retryViolations);
    const reply = await callLlm(messages, { agent, maxTokens });
    if (reply.usage) usageTokens += totalTokens(reply.usage);
    const parsed = parseReply(reply.text);
    const validation =
      parsed === undefined
        ? {
            ok: false as const,
            violations: [{ code: "invalid_json" as const, message: "reply was not parseable JSON" }],
            target: undefined,
          }
        : validateTranslation({ source: selectedMap, target: parsed, targetLocale, config });
    if (validation.ok && validation.target) {
      targetMap = validation.target;
      callId = reply.callId ?? null;
      break;
    }
    retryViolations = validation.violations;
    if (attempt === 2) {
      throw new NonRetryableJobError(
        `localize_artifact translation validation failed after retry: ${logViolationSummary(validation.violations)}`,
      );
    }
  }
  if (!targetMap) {
    throw new NonRetryableJobError("localize_artifact translation validation failed after retry.");
  }

  const nowIso = (deps.now ?? (() => new Date().toISOString()))();
  ensureLocaleRow(db, targetLocale, nowIso);
  db.transaction(() => {
    for (const item of selected) {
      const path = item.source.field_path;
      const text = targetMap[path];
      if (typeof text !== "string") continue;
      const newId = ulid();
      if (item.existing) {
        // Append-only table: superseding touches only superseded_at/superseded_by.
        // Clear the current-row index first, insert the new row, then link the
        // back-reference (superseded_by has an FK to localized_content.id).
        db.run("UPDATE localized_content SET superseded_at = ?, superseded_by = NULL WHERE id = ?", [
          nowIso,
          item.existing.id,
        ]);
      }
      db.run(
        `INSERT INTO localized_content
          (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
           source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at,
           superseded_at, superseded_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL)`,
        [
          newId,
          entityType,
          entityId,
          path,
          targetLocale,
          text,
          0,
          "machine_translated",
          "fresh",
          item.source.content_hash,
          sha256Hex(text),
          LOCALIZATION_PROMPT_KEY,
          callId,
          LOCALIZATION_JOB_ACTOR,
          nowIso,
        ],
      );
      if (item.existing) {
        db.run("UPDATE localized_content SET superseded_by = ? WHERE id = ?", [newId, item.existing.id]);
      }
    }
  })();

  result.translated = selected.map((item) => item.source.field_path);
  result.usageTokens = usageTokens;
  result.attempts = attempts;
  return result;
}
