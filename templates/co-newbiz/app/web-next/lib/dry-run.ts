// 2026-09-15-runtime-pm-agent-orchestration §6.6 (D5 드라이런 실험 레인) —
// 세션 스코프 오버라이드 저장소 + 실코드 경로 실행 라이브러리.
//
// 불변식(§6.6, 테스트가 증명한다):
//  1. SSOT 불변 — 이 모듈은 prompts.json / flow.spec.yaml / agents/*.md 을
//     절대 쓰지 않는다. 오버라이드는 dry_run_session 행으로만 존재하고,
//     영구 반영의 유일한 경로는 제안 패키지 → 저장소 PR(Design Gate)이다.
//  2. 비즈니스 테이블 무기록 — execute는 dry_run_session + llm_call_log
//     (is_dry_run=1)만 쓴다. opportunity/project/factor/score 등 어떤
//     비즈니스 테이블에도 기록하지 않는다(ADR-0016 계열 데이터 신뢰도 경계).
//  3. 운영 경로 재사용 — 실행은 completeOrFallback(운영 진입점) + dryRun
//     컨텍스트로만 이루어진다. 실험 전용 복제 경로를 만들지 않는다.
//     agentOverride도 PM 관문(requireAgentMeta 로스터 검증)을 통과한다.
//
// 비용 산출 근거(화면 설계 2026-10-24 §13-2 해소): 첫 실행은 직전 측정값이
// 없으므로 "unknown, confirm to proceed" — max_tokens 상한(DRY_RUN_MAX_TOKENS)
// 만 안내하고 확인을 요구한다. 측정값이 있으면 동일 agent_key+purpose의 최근
// 성공 llm 호출 실측 비용을 근거로 제시한다.
//
// TTL(§6.8): expires_at 이 지난 세션의 정리는 v1에서 읽기/실행 경로의
// 소거(purgeExpiredDryRunSessions)로 수행한다 — 운영 컨테이너에는 의도적으로
// 스케줄러가 없고(operations-manual §3, OS 레벨 watch 파이프라인만 존재)
// 이번 로우에서 호스트 작업을 추가하지 않는다(후속 infra 과제).
import { getDb } from "../../../db/client.ts";
import { ulid } from "../../../db/lib/ulid.ts";
import { AGENT_KEYS } from "./agent-registry.generated.ts";
import { CATALOG_VERSION, SPEC_VERSION, PM_CATALOG, type PmCatalogEntry } from "./pm-catalog.generated.ts";
import type { PromptKey, TemplateKey } from "./prompts.generated.ts";
import {
  promptParams,
  promptPurpose,
  promptTemplateSource,
  renderFragment,
  renderPrompt,
  renderSystemPrompt,
} from "./prompts.ts";
import { defaultLocale, isLocale, localeEntries, type Locale } from "../i18n/config.ts";
import { catalogText, prose } from "./localization/prose.ts";
import { translateProseRef } from "./localization/server-prose.ts";
import { containsHangul, promptMachineBarViolations } from "./prompt-machine-bar.ts";
import { createHash } from "node:crypto";
import { z } from "zod";
import { completeOrFallback, completeStructured, type DryRunContext, type LlmSource } from "./llm.ts";

export interface DryRunOverrideWarning {
  code: "hangul_override";
  field: "system" | "template";
  message: string;
}

/** Console overrides containing Hangul: warned in dry-run sessions and blocked
 * from apply-to-repository (export), never blocked from dry-run execution. */
export function dryRunOverrideWarnings(
  s: Pick<DryRunSessionRow, "override_system" | "override_template">,
): DryRunOverrideWarning[] {
  const out: DryRunOverrideWarning[] = [];
  if (s.override_system && containsHangul(s.override_system)) {
    out.push({
      code: "hangul_override",
      field: "system",
      message: "Override system prompt contains Hangul; allowed for dry runs but blocked from repository export.",
    });
  }
  if (s.override_template && containsHangul(s.override_template)) {
    out.push({
      code: "hangul_override",
      field: "template",
      message: "Override template contains Hangul; allowed for dry runs but blocked from repository export.",
    });
  }
  return out;
}

/** Registry locales resolvable for dry-run output (active + preview, not retired). */
export function dryRunLocaleOptions(): Locale[] {
  return localeEntries.filter((e) => e.status !== "retired").map((e) => e.code);
}

/** Default locale compare pair: the first two resolvable locales in registry
 * order (ko vs en today), else the default locale repeated. */
export function defaultCompareLocales(): [Locale, Locale] {
  const supported = dryRunLocaleOptions();
  const first = supported[0] ?? defaultLocale;
  const second = supported[1] ?? first;
  return [first, second];
}

export type ValidateLocalePairResult =
  | { ok: true; pair: [Locale, Locale] }
  | { ok: false; code: "invalid_locale_pair"; reason: string };

/** Validate a two-locale compare pair against the locale registry (active/preview allowed). */
export function validateDryRunLocalePair(value: unknown): ValidateLocalePairResult {
  if (!Array.isArray(value) || value.length !== 2) {
    return {
      ok: false,
      code: "invalid_locale_pair",
      reason: "compareLocales must be an array of exactly two locale codes.",
    };
  }
  const [a, b] = value;
  if (!isLocale(a) || !isLocale(b)) {
    return {
      ok: false,
      code: "invalid_locale_pair",
      reason: `compareLocales contains an unsupported locale (${String(a)}, ${String(b)}); active or preview locales only.`,
    };
  }
  if (a === b) {
    return { ok: false, code: "invalid_locale_pair", reason: "compareLocales must name two distinct locales." };
  }
  return { ok: true, pair: [a, b] };
}

export const DRY_RUN_MAX_TOKENS = 1500;
/** 세션 TTL(일) — 만료 세션은 읽기/실행 경로에서 소거된다(§6.8). */
export const DRY_RUN_SESSION_TTL_DAYS = 14;

export interface DryRunSessionRow {
  id: string;
  status: "active" | "closed" | "expired";
  prompt_key: string;
  activity_id: string | null;
  base_agent_key: string;
  override_agent_key: string | null;
  override_system: string | null;
  override_template: string | null;
  output_locale: string;
  compare_locale: string | null;
  preference: "base" | "override" | "tie" | null;
  preference_note: string | null;
  base_output: string | null;
  override_output: string | null;
  base_output_source: LlmSource | null;
  override_output_source: LlmSource | null;
  base_run_call_id: string | null;
  override_run_call_id: string | null;
  cost_usd: number | null;
  created_by: string;
  created_at: string;
  expires_at: string;
  finished_at: string | null;
}

const dr = (locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string =>
  catalogText(locale ?? defaultLocale, `components.dryRun.${suffix}`, params);

// ── 프롬프트 검증 ────────────────────────────────────────────────────────────

export type DryRunnableCheck =
  | { ok: true; entry: PmCatalogEntry; agentKey: string }
  | { ok: false; code: "unknown_prompt" | "dynamic_prompt"; reason: string };

/** 드라이런 대상 프롬프트 검증 — 카탈로그 존재 + 정적 에이전트 소유.
 * 동적 프롬프트(agent=null: s8.business_case_prose, committee.position)는
 * 호출 시점 에이전트 키가 호출부 소유라 v1 드라이런 대상에서 제외한다(§6.10). */
export function dryRunnablePromptCheck(promptKey: string): DryRunnableCheck {
  const entry = (PM_CATALOG as Record<string, PmCatalogEntry | undefined>)[promptKey];
  if (!entry) return { ok: false, code: "unknown_prompt", reason: dr("en", "check.unknownPrompt", { promptKey }) };
  if (entry.agentKey === null) {
    return {
      ok: false,
      code: "dynamic_prompt",
      reason: dr("en", "check.dynamicPrompt", { promptKey }),
    };
  }
  return { ok: true, entry, agentKey: entry.agentKey };
}

// ── 비용 산출 ────────────────────────────────────────────────────────────────

export interface DryRunCostEstimate {
  basis: "measured" | "unknown";
  costUsd: number | null;
  measuredAt: string | null;
  agentKey: string;
  purpose: string;
  maxTokens: number;
  note: string;
}

/** 실행 전 비용 추정(§6.2 확인 대화상자용) — 최근 동일 agent_key+purpose 성공
 * llm 호출의 실측 비용, 없으면 "unknown, confirm to proceed"(토큰 상한 안내). */
export function estimateDryRunCost(agentKey: string, purpose: string, locale?: string | null): DryRunCostEstimate {
  const row = getDb()
    .query(
      `SELECT cost_usd, created_at FROM llm_call_log
       WHERE agent_key = ? AND purpose = ? AND source = 'llm' AND ok = 1 AND cost_usd IS NOT NULL
       ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .get(agentKey, purpose) as { cost_usd: number; created_at: string } | null;
  if (row) {
    return {
      basis: "measured",
      costUsd: row.cost_usd,
      measuredAt: row.created_at,
      agentKey,
      purpose,
      maxTokens: DRY_RUN_MAX_TOKENS,
      note: translateProseRef(prose("payload.flows.dry_run.cost_note.measured"), locale ?? defaultLocale),
    };
  }
  return {
    basis: "unknown",
    costUsd: null,
    measuredAt: null,
    agentKey,
    purpose,
    maxTokens: DRY_RUN_MAX_TOKENS,
    note: translateProseRef(
      prose("payload.flows.dry_run.cost_note.unknown", { maxTokens: DRY_RUN_MAX_TOKENS }),
      locale ?? defaultLocale,
    ),
  };
}

// ── 세션 CRUD ────────────────────────────────────────────────────────────────

function nowIso(): string {
  return new Date().toISOString();
}

function sessionRow(id: string): DryRunSessionRow | null {
  return (getDb().query("SELECT * FROM dry_run_session WHERE id = ?").get(id) ?? null) as DryRunSessionRow | null;
}

/** Read back a session row written earlier in the request; a missing row is an invariant failure. */
function requireSessionRow(id: string): DryRunSessionRow {
  const row = sessionRow(id);
  if (!row) throw new Error(`dry-run session ${id} missing`);
  return row;
}

export interface CreateDryRunSessionInput {
  promptKey: string;
  overrideSystem?: string | null;
  overrideTemplate?: string | null;
  overrideAgentKey?: string | null;
  /** Chosen output locale (validated against the locale registry; default registry default). */
  outputLocale?: string | null;
  /** Secondary locale for compare mode (validated); null/absent = single-locale session. */
  compareLocale?: string | null;
  /** Locale compare pair [A, B] (validated); sets outputLocale=A and compareLocale=B. */
  compareLocales?: unknown;
  createdBy: string;
}

export type CreateDryRunSessionResult =
  | { ok: true; session: DryRunSessionDetail; estimate: DryRunCostEstimate }
  | {
      ok: false;
      code:
        | "unknown_prompt"
        | "dynamic_prompt"
        | "unknown_agent"
        | "empty_override_system"
        | "empty_override_template"
        | "invalid_locale"
        | "invalid_locale_pair";
      reason: string;
    };

/** 세션 생성 — 검증만 하고 실행하지 않는다(§6.2: 실행은 별도 확인 단계).
 * 오버라이드 없는(편집 전) 세션 생성도 허용한다 — 편집기 시작점. */
export function createDryRunSession(input: CreateDryRunSessionInput): CreateDryRunSessionResult {
  const check = dryRunnablePromptCheck(input.promptKey);
  if (!check.ok) return check;
  if (input.overrideAgentKey) {
    if (!AGENT_KEYS.has(input.overrideAgentKey)) {
      return {
        ok: false,
        code: "unknown_agent",
        reason: dr("en", "create.unknownAgent", { agentKey: input.overrideAgentKey }),
      };
    }
  }
  const overrideSystem = input.overrideSystem?.trim() || null;
  if (input.overrideSystem !== undefined && input.overrideSystem !== null && input.overrideSystem.trim() === "") {
    return {
      ok: false,
      code: "empty_override_system",
      reason: "override_system cannot be empty — omit the field to clear the prompt axis.",
    };
  }
  const overrideTemplate = input.overrideTemplate?.trim() || null;
  if (input.overrideTemplate !== undefined && input.overrideTemplate !== null && input.overrideTemplate.trim() === "") {
    return {
      ok: false,
      code: "empty_override_template",
      reason: "override_template cannot be empty — omit the field to clear the template override.",
    };
  }

  let outputLocale: Locale = defaultLocale;
  let compareLocale: Locale | null = null;
  if (input.compareLocales !== undefined && input.compareLocales !== null) {
    const pair = validateDryRunLocalePair(input.compareLocales);
    if (!pair.ok) return pair;
    outputLocale = pair.pair[0];
    compareLocale = pair.pair[1];
  } else {
    if (input.outputLocale !== undefined && input.outputLocale !== null && input.outputLocale !== "") {
      if (!isLocale(input.outputLocale)) {
        return {
          ok: false,
          code: "invalid_locale",
          reason: `outputLocale '${String(input.outputLocale)}' is not a supported active or preview locale.`,
        };
      }
      outputLocale = input.outputLocale;
    }
    if (input.compareLocale !== undefined && input.compareLocale !== null && input.compareLocale !== "") {
      if (!isLocale(input.compareLocale)) {
        return {
          ok: false,
          code: "invalid_locale",
          reason: `compareLocale '${String(input.compareLocale)}' is not a supported active or preview locale.`,
        };
      }
      if (input.compareLocale === outputLocale) {
        return {
          ok: false,
          code: "invalid_locale_pair",
          reason: "compareLocale must differ from outputLocale.",
        };
      }
      compareLocale = input.compareLocale;
    }
  }

  const db = getDb();
  const id = `dr_${ulid()}`;
  const now = nowIso();
  const expires = new Date(Date.now() + DRY_RUN_SESSION_TTL_DAYS * 86400_000).toISOString();
  db.run(
    `INSERT INTO dry_run_session (id, status, prompt_key, activity_id, base_agent_key, override_agent_key, override_system,
                                  override_template, output_locale, compare_locale, created_by, created_at, expires_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      "active",
      input.promptKey,
      check.entry.activityId,
      check.agentKey,
      input.overrideAgentKey ?? null,
      overrideSystem,
      overrideTemplate,
      outputLocale,
      compareLocale,
      input.createdBy,
      now,
      expires,
    ],
  );
  return {
    ok: true,
    session: requireSessionRowDetail(id),
    estimate: estimateDryRunCost(check.agentKey, check.entry.purpose, outputLocale),
  };
}

/** TTL 소거(§6.8) — expires_at 이 지난 세션 행 삭제. 런 장부(llm_call_log)의
 * is_dry_run 행은 append-only로 남는다. v1은 읽기/실행 경로에서 호출한다. */
export function purgeExpiredDryRunSessions(): number {
  const r = getDb().run("DELETE FROM dry_run_session WHERE expires_at < ?", [nowIso()]);
  return r.changes;
}

/** 프롬프트 스냅샷 해시(0130 llm_call_log.prompt_hash) — sha256 앞 16 hex. */
export function dryRunPromptHash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/** 실행 1회(base+override 다리 쌍)의 스냅샷 — llm_call_log 의 기존 열에서 도출. */
export interface DryRunRunSnapshot {
  index: number;
  at: string;
  baseAgentKey: string | null;
  basePromptHash: string | null;
  baseSource: string | null;
  baseCostUsd: number | null;
  baseOutputLocale: string | null;
  overrideAgentKey: string | null;
  overridePromptHash: string | null;
  overrideSource: string | null;
  overrideCostUsd: number | null;
  overrideOutputLocale: string | null;
  costUsd: number | null;
  /** 이 실행의 override 스냅샷이 세션의 현재 저장된 오버라이드와 같은가. */
  matchesCurrent: boolean;
}

function detailOutputLocale(detailJson: string | null): string | null {
  if (!detailJson) return null;
  try {
    const parsed = JSON.parse(detailJson) as Record<string, unknown>;
    return typeof parsed.outputLocale === "string" ? parsed.outputLocale : null;
  } catch {
    return null;
  }
}

function sessionLocaleOf(s: Pick<DryRunSessionRow, "output_locale">): Locale {
  return isLocale(s.output_locale) ? s.output_locale : defaultLocale;
}

function safeRenderSystemPrompt(key: PromptKey | TemplateKey, locale: Locale): string {
  try {
    return renderSystemPrompt(key, locale);
  } catch {
    return "";
  }
}

function buildRunSnapshots(s: DryRunSessionRow): DryRunRunSnapshot[] {
  const rows = getDb()
    .query(
      `SELECT created_at, source, cost_usd, agent_key, prompt_hash, detail_json FROM llm_call_log
       WHERE dry_run_group_id = ? ORDER BY created_at ASC, id ASC`,
    )
    .all(s.id) as {
    created_at: string;
    source: string;
    cost_usd: number | null;
    agent_key: string;
    prompt_hash: string | null;
    detail_json: string | null;
  }[];
  const baseLocale = sessionLocaleOf(s);
  const compareLocale = s.compare_locale && isLocale(s.compare_locale) ? s.compare_locale : null;
  const overrideLocale = compareLocale ?? baseLocale;
  const baseSystemText = safeRenderSystemPrompt(s.prompt_key as PromptKey | TemplateKey, baseLocale);
  const overrideSystemText =
    overrideLocale === baseLocale
      ? baseSystemText
      : safeRenderSystemPrompt(s.prompt_key as PromptKey | TemplateKey, overrideLocale);
  const baseHash = dryRunPromptHash(baseSystemText);
  const curHash = dryRunPromptHash(s.override_system ?? overrideSystemText);
  const curAgent = s.override_agent_key ?? s.base_agent_key;
  const isBase = (r: { agent_key: string; prompt_hash: string | null; detail_json: string | null }) => {
    if (compareLocale !== null) {
      const loc = detailOutputLocale(r.detail_json);
      if (loc !== null) return loc === baseLocale;
    }
    return r.agent_key === s.base_agent_key && r.prompt_hash === baseHash;
  };
  type Row = (typeof rows)[number];
  const runs: { base: Row | null; override: Row | null; at: string }[] = [];
  let prevBase = false;
  for (const r of rows) {
    const b = isBase(r);
    if (b && !prevBase) runs.push({ base: null, override: null, at: r.created_at });
    let run = runs[runs.length - 1];
    if (!run) {
      run = { base: null, override: null, at: r.created_at };
      runs.push(run);
    }
    if (b) run.base = r;
    else run.override = r;
    prevBase = b;
  }
  return runs.map((r, i) => {
    const costs = [r.base?.cost_usd, r.override?.cost_usd].filter((c): c is number => c != null);
    return {
      index: i + 1,
      at: r.at,
      baseAgentKey: r.base?.agent_key ?? null,
      basePromptHash: r.base?.prompt_hash ?? null,
      baseSource: r.base?.source ?? null,
      baseCostUsd: r.base?.cost_usd ?? null,
      baseOutputLocale: detailOutputLocale(r.base?.detail_json ?? null),
      overrideAgentKey: r.override?.agent_key ?? null,
      overridePromptHash: r.override?.prompt_hash ?? null,
      overrideSource: r.override?.source ?? null,
      overrideCostUsd: r.override?.cost_usd ?? null,
      overrideOutputLocale: detailOutputLocale(r.override?.detail_json ?? null),
      costUsd: costs.length ? costs.reduce((a, b) => a + b, 0) : null,
      matchesCurrent: r.override?.agent_key === curAgent && r.override?.prompt_hash === curHash,
    };
  });
}

export interface DryRunSessionDetail extends DryRunSessionRow {
  /** 실행 횟수("Ran N times") — base+override 쌍 단위. */
  runCount: number;
  /** 실행별 스냅샷(시간순). */
  runs: DryRunRunSnapshot[];
  purpose: string;
  base_system: string;
  /** Raw user-template source for the selected prompt/user_template variant (null if none). */
  base_template: string | null;
  /** Hangul overrides warn in dry-run sessions and block repository export. */
  overrideWarnings: DryRunOverrideWarning[];
  applyBlocked: boolean;
  /** 세션 누계(dry_run_group_id = 세션 id 인 런 장부 행 집계). */
  ledger: { runs: number; llmCalls: number; costUsd: number | null; lastRunAt: string | null };
}

function requireSessionRowDetail(id: string): DryRunSessionDetail {
  const detail = getDryRunSessionDetail(id);
  if (!detail) throw new Error(`dry-run session ${id} has no detail`);
  return detail;
}

export function getDryRunSessionDetail(id: string): DryRunSessionDetail | null {
  const s = sessionRow(id);
  if (!s) return null;
  const ledger = getDb()
    .query(
      `SELECT COUNT(*) AS runs, SUM(CASE WHEN source = 'llm' THEN 1 ELSE 0 END) AS llm_calls,
              SUM(cost_usd) AS cost_usd, MAX(created_at) AS last_run_at
       FROM llm_call_log WHERE dry_run_group_id = ?`,
    )
    .get(id) as { runs: number; llm_calls: number; cost_usd: number | null; last_run_at: string | null };
  const runs = buildRunSnapshots(s);
  const warnings = dryRunOverrideWarnings(s);
  const locale = sessionLocaleOf(s);
  return {
    ...s,
    runCount: runs.length,
    runs,
    purpose: (() => {
      try {
        return promptPurpose(s.prompt_key as PromptKey | TemplateKey);
      } catch {
        return s.prompt_key;
      }
    })(),
    base_system: safeRenderSystemPrompt(s.prompt_key as PromptKey | TemplateKey, locale),
    base_template: (() => {
      try {
        return promptTemplateSource(s.prompt_key as PromptKey | TemplateKey);
      } catch {
        return null;
      }
    })(),
    overrideWarnings: warnings,
    applyBlocked: warnings.length > 0,
    ledger: { runs: ledger.runs, llmCalls: ledger.llm_calls, costUsd: ledger.cost_usd, lastRunAt: ledger.last_run_at },
  };
}

export function listDryRunSessions(opts: { createdBy?: string | null; limit?: number } = {}): DryRunSessionDetail[] {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
  const where = opts.createdBy ? "WHERE s.created_by = ?" : "";
  const params: (string | number)[] = opts.createdBy ? [opts.createdBy, limit] : [limit];
  const rows = getDb()
    .query(`SELECT s.* FROM dry_run_session s ${where} ORDER BY s.created_at DESC, s.id DESC LIMIT ?`)
    .all(...params) as DryRunSessionRow[];
  return rows.flatMap((s) => {
    const detail = getDryRunSessionDetail(s.id);
    return detail ? [detail] : [];
  });
}

// ── 실행(§6.6 (2)) ───────────────────────────────────────────────────────────

export interface DryRunLegResult {
  text: string;
  source: LlmSource;
  provider: string;
  callId: string | null;
  costUsd: number | null;
  locale: Locale;
}

export interface DryRunCompareResult {
  locales: [Locale, Locale];
  callIds: [string | null, string | null];
  results: [DryRunLegResult, DryRunLegResult];
}

export interface DryRunExecutionResult {
  session: DryRunSessionDetail;
  base: DryRunLegResult;
  override: DryRunLegResult;
  compare: DryRunCompareResult | null;
}

export type ExecuteDryRunResult =
  | { ok: true; result: DryRunExecutionResult }
  | {
      ok: false;
      code: "not_found" | "no_override" | "expired" | "unknown_prompt" | "invalid_locale" | "invalid_locale_pair";
      reason: string;
    };

export interface ExecuteDryRunOptions {
  user?: string | null;
  params?: Record<string, string | number | boolean> | null;
  /** Update the session's primary output locale (validated). */
  outputLocale?: string | null;
  /** undefined = keep the stored compare mode; null = clear it; [A, B] = compare pair. */
  compareLocales?: unknown;
}

/** 실행 후 그룹의 최근 런 장부 행(방금 기록된 호출) — call id·비용 회수용. */
function latestGroupCall(groupId: string): { id: string; cost_usd: number | null; source: string } | null {
  return (getDb()
    .query(
      `SELECT id, cost_usd, source FROM llm_call_log WHERE dry_run_group_id = ?
       ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .get(groupId) ?? null) as { id: string; cost_usd: number | null; source: string } | null;
}

function sessionCost(groupId: string): number | null {
  const r = getDb().query("SELECT SUM(cost_usd) AS c FROM llm_call_log WHERE dry_run_group_id = ?").get(groupId) as {
    c: number | null;
  };
  return r.c;
}

/** Fill required caller template params with sample data so any registry template
 * is dry-runnable without per-prompt console work (design §10). */
function buildDryRunParams(
  promptKey: PromptKey | TemplateKey,
  provided: Record<string, string | number | boolean> | null | undefined,
  sampleText: string,
): Record<string, string | number | boolean> | undefined {
  let decls: ReturnType<typeof promptParams>;
  try {
    decls = promptParams(promptKey);
  } catch {
    decls = [];
  }
  const out: Record<string, string | number | boolean> = {};
  if (provided) {
    for (const [k, v] of Object.entries(provided)) {
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = v;
    }
  }
  let sampleUsed = false;
  for (const decl of decls) {
    if ((decl.source ?? "caller") !== "caller") continue;
    if (Object.hasOwn(out, decl.name)) continue;
    if (decl.type === "number") out[decl.name] = 1;
    else if (decl.type === "boolean") out[decl.name] = false;
    else if (sampleText && !sampleUsed) {
      out[decl.name] = sampleText;
      sampleUsed = true;
    } else out[decl.name] = `sample ${decl.name}`;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

interface DryRunLegInput {
  groupId: string;
  promptKey: PromptKey | TemplateKey;
  purpose: string;
  baseAgentKey: string;
  locale: Locale;
  params?: Record<string, string | number | boolean> | null;
  sampleUser?: string | null;
  override?: { system?: string | null; template?: string | null; agentKey?: string | null };
  fallback: (locale: Locale) => string;
}

async function runDryRunLeg(args: DryRunLegInput): Promise<DryRunLegResult> {
  const sampleText =
    args.sampleUser?.trim() ||
    renderFragment("pm.dry_run_sample_input", { params: { purpose: args.purpose }, outputLocale: args.locale });
  const autoParams = buildDryRunParams(args.promptKey, args.params, sampleText);
  const rendered = renderPrompt(args.promptKey, { outputLocale: args.locale, params: autoParams });
  const baseSystem = rendered.messages.find((m) => m.role === "system")?.content ?? "";
  const templateMessage = rendered.messages.find((m) => m.role === "user")?.content ?? null;
  const baseUser = templateMessage ?? sampleText;
  const effectiveSystem = args.override?.system ?? baseSystem;
  const effectiveAgentKey = args.override?.agentKey ?? args.baseAgentKey;
  const dry: DryRunContext = { groupId: args.groupId, outputLocale: args.locale };
  if (args.override?.system) dry.promptOverride = args.override.system;
  if (args.override?.template) dry.templateOverride = args.override.template;
  if (args.override?.agentKey) dry.agentOverride = args.override.agentKey;
  const messages = [
    { role: "system" as const, content: baseSystem },
    { role: "user" as const, content: baseUser },
  ];
  const res = await completeOrFallback(messages, () => args.fallback(args.locale), {
    agent: {
      key: effectiveAgentKey,
      purpose: args.purpose,
      promptHash: dryRunPromptHash(effectiveSystem),
      detail: {
        ...(rendered.agent.detail ?? {}),
        outputLocale: args.locale,
        templateHash: rendered.templateHash,
      },
    },
    maxTokens: DRY_RUN_MAX_TOKENS,
    dryRun: dry,
  });
  const call = latestGroupCall(args.groupId);
  const costUsd = call?.id
    ? ((
        getDb().query("SELECT cost_usd FROM llm_call_log WHERE id = ?").get(call.id) as {
          cost_usd: number | null;
        } | null
      )?.cost_usd ?? null)
    : null;
  return {
    text: res.text,
    source: res.source,
    provider: res.provider,
    callId: call?.id ?? null,
    costUsd,
    locale: args.locale,
  };
}

/**
 * 드라이런 실행 — base(카탈로그 원본)와 override(세션 오버라이드) 두 호출을
 * 모두 운영 진입점 completeOrFallback으로 수행한다. base 호출에도 dryRun
 * 컨텍스트(groupId)를 붙여 is_dry_run=1로 장부화한다. LLM 미구성이면 두 다리
 * 모두 결정론 폴백 텍스트(source=synthesis)로 반환하고 오류내지 않는다.
 * Locale compare mode runs the same effective prompt in two locales (default
 * ko vs en) and returns the paired results/call ids; both ledger rows carry
 * detail.outputLocale. 재실행은 기존 결과를 덮지 않고 런 장부에 새 행으로 적재된다(벤치 A3-3u) —
 * 세션의 *_output 열은 "최근 실행" 뷰이고 전체 이력은 dry_run_group_id로
 * llm_call_log에서 조회한다.
 */
export async function executeDryRun(sessionId: string, opts: ExecuteDryRunOptions = {}): Promise<ExecuteDryRunResult> {
  const s = sessionRow(sessionId);
  if (!s) return { ok: false, code: "not_found", reason: dr("en", "errors.notFound") };
  if (s.expires_at < nowIso()) {
    purgeExpiredDryRunSessions();
    return {
      ok: false,
      code: "expired",
      reason: "The session TTL expired and the session was removed — start a new session.",
    };
  }
  const check = dryRunnablePromptCheck(s.prompt_key);
  if (!check.ok) return { ok: false, code: "unknown_prompt", reason: check.reason };

  let primaryLocale = sessionLocaleOf(s);
  let compareLocale: Locale | null = s.compare_locale && isLocale(s.compare_locale) ? s.compare_locale : null;
  if (opts.outputLocale !== undefined && opts.outputLocale !== null && opts.outputLocale !== "") {
    if (!isLocale(opts.outputLocale)) {
      return {
        ok: false,
        code: "invalid_locale",
        reason: `outputLocale '${String(opts.outputLocale)}' is not a supported active or preview locale.`,
      };
    }
    primaryLocale = opts.outputLocale;
    if (compareLocale !== null && compareLocale === primaryLocale) {
      return { ok: false, code: "invalid_locale_pair", reason: "compareLocale must differ from outputLocale." };
    }
  }
  if (opts.compareLocales !== undefined) {
    if (opts.compareLocales === null) {
      compareLocale = null;
    } else {
      const pair = validateDryRunLocalePair(opts.compareLocales);
      if (!pair.ok) return pair;
      primaryLocale = pair.pair[0];
      compareLocale = pair.pair[1];
    }
  }
  if (!s.override_system && !s.override_agent_key && !s.override_template && compareLocale === null) {
    return {
      ok: false,
      code: "no_override",
      reason: "A run without an override equals base — override the prompt or agent axis first.",
    };
  }

  const entry = check.entry;
  const fallbackText = (locale: Locale) => translateProseRef(prose("payload.flows.dry_run.fallback"), locale);
  const groupId = sessionId; // dry_run_group_id = 세션 id — 세션 비용·이력 조인 키(0171)
  const common = {
    groupId,
    promptKey: s.prompt_key as PromptKey | TemplateKey,
    purpose: entry.purpose,
    baseAgentKey: check.agentKey,
    params: opts.params ?? null,
    sampleUser: opts.user ?? null,
    fallback: fallbackText,
  };
  const override = {
    system: s.override_system,
    template: s.override_template,
    agentKey: s.override_agent_key,
  };

  let baseLeg: DryRunLegResult;
  let overrideLeg: DryRunLegResult;
  let compare: DryRunCompareResult | null = null;
  if (compareLocale !== null) {
    // Locale compare mode: same effective prompt + same input, one call per locale.
    const legA = await runDryRunLeg({ ...common, locale: primaryLocale, override });
    const legB = await runDryRunLeg({ ...common, locale: compareLocale, override });
    baseLeg = legA;
    overrideLeg = legB;
    compare = { locales: [primaryLocale, compareLocale], callIds: [legA.callId, legB.callId], results: [legA, legB] };
  } else {
    // base 다리 — 오버라이드 없음, 장부 플래그만.
    baseLeg = await runDryRunLeg({ ...common, locale: primaryLocale });
    // override 다리 — 세션 오버라이드(시스템/템플릿/에이전트) 적용.
    overrideLeg = await runDryRunLeg({ ...common, locale: primaryLocale, override });
  }

  const now = nowIso();
  getDb().run(
    `UPDATE dry_run_session SET base_output = ?, override_output = ?, base_output_source = ?, override_output_source = ?,
            base_run_call_id = ?, override_run_call_id = ?, cost_usd = ?, output_locale = ?, compare_locale = ?,
            status = 'closed', finished_at = ?
     WHERE id = ?`,
    [
      baseLeg.text,
      overrideLeg.text,
      baseLeg.source,
      overrideLeg.source,
      baseLeg.callId,
      overrideLeg.callId,
      sessionCost(groupId),
      primaryLocale,
      compareLocale,
      now,
      sessionId,
    ],
  );
  return {
    ok: true,
    result: {
      session: requireSessionRowDetail(sessionId),
      base: baseLeg,
      override: overrideLeg,
      compare,
    },
  };
}

// ── 선호 기록(§6.6 (3) 골든셋 시드) ─────────────────────────────────────────

export type RecordPreferenceResult =
  | { ok: true; session: DryRunSessionRow }
  | { ok: false; code: "not_found" | "invalid_preference" | "not_executed" | "invalid_note"; reason: string };

/** 3상(base|override|tie) + 비고 1줄 — 화면 설계 §13-5 스키마. 실행 전 기록 불가. */
export function recordPreference(sessionId: string, preference: string, note?: string | null): RecordPreferenceResult {
  const s = sessionRow(sessionId);
  if (!s) return { ok: false, code: "not_found", reason: dr("en", "errors.notFound") };
  if (preference !== "base" && preference !== "override" && preference !== "tie") {
    return { ok: false, code: "invalid_preference", reason: dr("en", "errors.invalidPreference") };
  }
  if (note !== undefined && note !== null && note.length > 500) {
    return { ok: false, code: "invalid_note", reason: "Keep the note to one line of at most 500 characters." };
  }
  if (s.base_output === null) {
    return { ok: false, code: "not_executed", reason: dr("en", "errors.notExecutedPreference") };
  }
  getDb().run("UPDATE dry_run_session SET preference = ?, preference_note = ? WHERE id = ?", [
    preference,
    note?.trim() || null,
    sessionId,
  ]);
  return { ok: true, session: requireSessionRow(sessionId) };
}

// ── 제안 패키지(§6.6 (4)) ────────────────────────────────────────────────────

export interface DryRunExportPackage {
  sessionId: string;
  promptKey: string;
  activityId: string | null;
  stageId: string | null;
  purpose: string;
  catalogVersion: string;
  specVersion: string;
  baseAgentKey: string;
  overrideAgentKey: string | null;
  baseSystem: string;
  /** 세션이 명시한 오버라이드 원문(미설정 null — 실행 시 base 원본 사용). */
  overrideSystemProvided: string | null;
  /** 실행 시 적용된 오버라이드 시스템 프롬프트(override ?? base). */
  effectiveOverrideSystem: string;
  /** Output locale the dry-run session used (validated registry code). */
  outputLocale: string;
  compareLocale: string | null;
  /** Raw user-template source and override state for template-variant proposals. */
  baseTemplate: string | null;
  overrideTemplateProvided: string | null;
  effectiveOverrideTemplate: string | null;
  diff: { addedLines: number; removedLines: number; changed: boolean };
  preference: "base" | "override" | "tie" | null;
  preferenceNote: string | null;
  evidence: {
    baseOutput: string | null;
    overrideOutput: string | null;
    baseSource: LlmSource | null;
    overrideSource: LlmSource | null;
    baseRunCallId: string | null;
    overrideRunCallId: string | null;
    costUsd: number | null;
    ledgerRuns: number;
    ledgerLlmCalls: number;
    lastRunAt: string | null;
  };
  createdBy: string;
  generatedAt: string;
  /** 제안 전용 선언 — 이 패키지의 유일한 착지 경로는 저장소 PR(Design Gate)이다. */
  proposalOnly: true;
}

/** 줄 단위 규모 요약(multiset 라인 비교 — v1 휴리스틱) — 패키지 독자는 diff 본문을
 * baseSystem/overrideSystem 원문 비교로 확인한다. */
function diffSummary(base: string, override: string): DryRunExportPackage["diff"] {
  const baseLines = base.split("\n");
  const overrideLines = override.split("\n");
  const baseSet = new Map<string, number>();
  for (const l of baseLines) baseSet.set(l, (baseSet.get(l) ?? 0) + 1);
  let added = 0;
  for (const l of overrideLines) {
    const remaining = baseSet.get(l) ?? 0;
    if (remaining > 0) baseSet.set(l, remaining - 1);
    else added += 1;
  }
  let removed = 0;
  for (const c of baseSet.values()) if (c > 0) removed += c;
  return { addedLines: added, removedLines: removed, changed: added + removed > 0 };
}

export function buildExportPackage(
  sessionId: string,
):
  | { ok: true; pkg: DryRunExportPackage }
  | { ok: false; code: "not_found" | "not_executed" | "hangul_override_blocked"; reason: string } {
  const d = getDryRunSessionDetail(sessionId);
  if (!d) return { ok: false, code: "not_found", reason: dr("en", "errors.notFound") };
  if (d.base_output === null) return { ok: false, code: "not_executed", reason: dr("en", "errors.notExecutedExport") };
  if (d.overrideWarnings.length > 0) {
    return {
      ok: false,
      code: "hangul_override_blocked",
      reason:
        "This session has a Hangul console override; apply-to-repository is blocked (the prompt registry is English-only).",
    };
  }
  const entry = (PM_CATALOG as Record<string, PmCatalogEntry | undefined>)[d.prompt_key];
  const effective = d.override_system ?? d.base_system;
  return {
    ok: true,
    pkg: {
      sessionId: d.id,
      promptKey: d.prompt_key,
      activityId: d.activity_id,
      stageId: entry?.stageId ?? null,
      purpose: d.purpose,
      catalogVersion: CATALOG_VERSION,
      specVersion: SPEC_VERSION,
      baseAgentKey: d.base_agent_key,
      overrideAgentKey: d.override_agent_key,
      baseSystem: d.base_system,
      overrideSystemProvided: d.override_system,
      effectiveOverrideSystem: effective,
      outputLocale: d.output_locale,
      compareLocale: d.compare_locale,
      baseTemplate: d.base_template,
      overrideTemplateProvided: d.override_template,
      effectiveOverrideTemplate: d.override_template ?? d.base_template,
      diff: diffSummary(d.base_system, effective),
      preference: d.preference,
      preferenceNote: d.preference_note,
      evidence: {
        baseOutput: d.base_output,
        overrideOutput: d.override_output,
        baseSource: d.base_output_source,
        overrideSource: d.override_output_source,
        baseRunCallId: d.base_run_call_id,
        overrideRunCallId: d.override_run_call_id,
        costUsd: d.ledger.costUsd,
        ledgerRuns: d.ledger.runs,
        ledgerLlmCalls: d.ledger.llmCalls,
        lastRunAt: d.ledger.lastRunAt,
      },
      createdBy: d.created_by,
      generatedAt: nowIso(),
      proposalOnly: true,
    },
  };
}

/** 제안 패키지를 markdown 문서로 렌더 — Design Gate PR 본문의 재료다. */
export function renderExportMarkdown(pkg: DryRunExportPackage, locale: string = defaultLocale): string {
  const md = (suffix: string, params: Record<string, string | number> = {}): string =>
    dr(locale, `markdown.${suffix}`, params);
  const pref = pkg.preference ?? md("preferenceUnjudged");
  const lines: string[] = [
    md("title"),
    "",
    md("proposalOnly"),
    "",
    md("tableHeader"),
    md("tableSep"),
    md("rowSession", { value: pkg.sessionId }),
    md("rowPromptKey", { value: pkg.promptKey }),
    md("rowActivity", { value: pkg.activityId ? `\`${pkg.stageId}.${pkg.activityId}\`` : md("activityUnmapped") }),
    md("rowPurpose", { value: pkg.purpose }),
    md("rowBaseAgent", { value: pkg.baseAgentKey }),
    md("rowOverrideAgent", {
      value: pkg.overrideAgentKey ? `\`${pkg.overrideAgentKey}\`` : md("overrideUnchanged"),
    }),
    md("rowCatalogVersion", { value: pkg.catalogVersion, spec: pkg.specVersion }),
    md("rowOutputLocale", {
      value: `${pkg.outputLocale}${pkg.compareLocale ? ` vs ${pkg.compareLocale} (compare)` : ""}`,
    }),
    md("rowDiff", { added: pkg.diff.addedLines, removed: pkg.diff.removedLines }),
    md("rowPreference", {
      value: `${pref}${pkg.preferenceNote ? md("preferenceNote", { note: pkg.preferenceNote }) : ""}`,
    }),
    md("rowSessionCost", {
      cost: pkg.evidence.costUsd === null ? md("costUnmeasured") : `$${pkg.evidence.costUsd.toFixed(6)}`,
      llmCalls: pkg.evidence.ledgerLlmCalls,
      runs: pkg.evidence.ledgerRuns,
    }),
    md("rowGenerated", { generatedAt: pkg.generatedAt, createdBy: pkg.createdBy }),
    "",
    md("sectionBase"),
    "",
    "```",
    pkg.baseSystem,
    "```",
    "",
    md("sectionOverride"),
    "",
    "```",
    pkg.effectiveOverrideSystem,
    "```",
    "",
    ...(pkg.effectiveOverrideTemplate !== null
      ? [md("sectionTemplate"), "", "```", pkg.effectiveOverrideTemplate, "```", ""]
      : []),
    md("sectionEvidence"),
    "",
    md("baseOutput", { source: pkg.evidence.baseSource ?? "?" }),
    "",
    "```",
    pkg.evidence.baseOutput ?? md("noOutput"),
    "```",
    "",
    md("overrideOutput", { source: pkg.evidence.overrideSource ?? "?" }),
    "",
    "```",
    pkg.evidence.overrideOutput ?? md("noOutput"),
    "```",
    "",
    md("ledgerRefs", {
      base: pkg.evidence.baseRunCallId ?? "-",
      override: pkg.evidence.overrideRunCallId ?? "-",
    }),
    "",
  ];
  return lines.join("\n");
}

// ── AI 개선 제안(§6.7 D6) ───────────────────────────────────────────────────

const SUGGEST_MAX_FAILURES = 5;

export interface DryRunSuggestion {
  proposalOnly: true;
  available: boolean;
  reason: string | null;
  promptKey: string;
  /** Viewer locale the rationale was requested in (also on the run ledger detail). */
  outputLocale: string;
  proposal: {
    type: "prompt_improvement" | "agent_reassignment";
    improvedSystem: string | null;
    candidateAgents: Array<{ key: string; rationale: string }>;
    rationale: string;
    /** True when the server's machine bar accepts the proposal (apply control enabled). */
    applicable: boolean;
    /** Machine-bar violations for a non-applicable proposal (shown to the reviewer). */
    violations: string[];
  } | null;
  evidence: {
    recentFailures: number;
    failures: Array<{ createdAt: string; error: string }>;
    note: string | null;
  };
}

export type SuggestDryRunResult =
  | { ok: true; suggestion: DryRunSuggestion }
  | { ok: false; code: "unknown_prompt" | "dynamic_prompt"; reason: string };

/** Generator machine bar applied to a proposed improvedSystem (Hangul ban,
 * 5-section skeleton, closed headings). Empty violations = appliable. */
export function validateImprovementProposal(improvedSystem: string | null): {
  applicable: boolean;
  violations: string[];
} {
  if (!improvedSystem || improvedSystem.trim() === "") {
    return { applicable: false, violations: ["improvedSystem is required for a prompt_improvement proposal."] };
  }
  const violations = promptMachineBarViolations(improvedSystem).map((v) => `improvedSystem ${v.message}`);
  return { applicable: violations.length === 0, violations };
}

/**
 * §6.7 제안 전용 — pm.flow_suggest 카탈로그 활동으로 제안을 생성한다.
 * 제안 호출 자체도 PM 관문 + 런 장부를 통과한다(dry-run 플래그 없음 —
 * 드라이런 세션이 아니라 실제 콘솔 호출이다). LLM 미구성·검증 실패 시
 * 가짜 제안을 만들지 않고 available=false + 사유를 반환한다.
 */
export async function suggestDryRunImprovement(
  promptKey: string,
  evidence?: { recentFailures?: number; note?: string | null },
  opts: { outputLocale?: string | null } = {},
): Promise<SuggestDryRunResult> {
  const check = dryRunnablePromptCheck(promptKey);
  if (!check.ok) return check;
  const entry = check.entry;
  const outputLocale: Locale = isLocale(opts.outputLocale) ? opts.outputLocale : defaultLocale;
  const db = getDb();
  const failureRows = db
    .query(
      `SELECT created_at, error FROM llm_call_log
       WHERE agent_key = ? AND purpose = ? AND ok = 0 AND source = 'llm'
       ORDER BY created_at DESC, id DESC LIMIT ${SUGGEST_MAX_FAILURES}`,
    )
    .all(entry.agentKey, entry.purpose) as Array<{ created_at: string; error: string | null }>;
  const failures = failureRows.map((r) => ({ createdAt: r.created_at, error: (r.error ?? "").slice(0, 300) }));

  const unavailable = (reason: string): SuggestDryRunResult => ({
    ok: true,
    suggestion: {
      proposalOnly: true,
      available: false,
      reason,
      promptKey,
      outputLocale,
      proposal: null,
      evidence: { recentFailures: failures.length, failures, note: evidence?.note ?? null },
    },
  });

  // 제안 생성 자체는 zod로 검증 — 형태가 틀린 제안은 제안이 아니다.
  const Schema = z.object({
    type: z.enum(["prompt_improvement", "agent_reassignment"]),
    improvedSystem: z.string().optional(),
    rationale: z.string().min(1),
    candidateAgents: z
      .array(z.object({ key: z.string(), rationale: z.string() }))
      .max(3)
      .optional(),
  });
  const suggestRendered = renderPrompt("pm.flow_suggest", { outputLocale });
  const suggestSystem = suggestRendered.messages.find((m) => m.role === "system")?.content ?? "";
  const payload = {
    promptKey,
    purpose: entry.purpose,
    currentSystem: renderSystemPrompt(promptKey as PromptKey | TemplateKey),
    recentFailures: failures,
    note: evidence?.note ?? null,
  };
  const r = await completeStructured({
    messages: [
      { role: "system", content: suggestSystem },
      { role: "user", content: JSON.stringify(payload, null, 2) },
    ],
    schema: Schema,
    schemaName: "flow_suggest",
    agent: {
      ...suggestRendered.agent,
      key: PM_CATALOG["pm.flow_suggest"].agentKey as string,
      purpose: PM_CATALOG["pm.flow_suggest"].purpose,
      detail: { ...(suggestRendered.agent.detail ?? {}), outputLocale },
    },
    maxTokens: DRY_RUN_MAX_TOKENS,
    temperature: 0,
  });
  if (r.source !== "llm") {
    return unavailable(
      dr(outputLocale, "suggest.unavailable", { reason: (r as { reason?: string }).reason ?? "unknown" }),
    );
  }
  // 재배정 후보는 로스터에 존재하는 키만 남긴다(관문과 동일 어휘).
  const candidates = (r.value.candidateAgents ?? []).filter((c) => AGENT_KEYS.has(c.key));
  const improvedSystem = r.value.type === "prompt_improvement" ? (r.value.improvedSystem ?? null) : null;
  const checkResult =
    r.value.type === "prompt_improvement"
      ? validateImprovementProposal(improvedSystem)
      : { applicable: true, violations: [] };
  const proposal = {
    type: r.value.type,
    improvedSystem,
    candidateAgents: r.value.type === "agent_reassignment" ? candidates : [],
    rationale: r.value.rationale,
    applicable: checkResult.applicable,
    violations: checkResult.violations,
  };
  return {
    ok: true,
    suggestion: {
      proposalOnly: true,
      available: true,
      reason: null,
      promptKey,
      outputLocale,
      proposal,
      evidence: { recentFailures: failures.length, failures, note: evidence?.note ?? null },
    },
  };
}
