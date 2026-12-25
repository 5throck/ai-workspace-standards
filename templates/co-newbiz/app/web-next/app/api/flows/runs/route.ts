// 2026-09-15-runtime-pm-agent-orchestration-design §6.5 (D4 플로우 콘솔) —
// GET /api/flows/runs: 전역 런 장부. 한 응답에 3개 섹션 —
//   processRuns : process_run → activity_run → agent_run 3단 확장(화면 설계 §5.3),
//   llmCalls    : llm_call_log 평면 행(0092 + 0130 사용량 열),
//   summary     : 필터 집합 + 기간 창에 대한 집계 카드(lib/llm-rollup.ts 재사용).
// 커서 페이지네이션은 admin audit-log의 limit+before 패턴
// (app/api/admin/audit-log/route.ts:12-24)을 따른다. 읽기 전용 — appendAudit
// 은 쓰기 경로 전용이다(기존 GET 라우트 선례).
//
// 가시성(ADR-0091/0146 계열): 프로젝트 엔터티는 agent-runs 라우트와 동일한
// 접근 모델(멤버십 + wall_group, visibleProject→getProjectIfVisible)을
// SQL 서브쿼리로 인라인한다 — op-portunity는 proposals.ts 선례대로 비관리자
// 비즈니스 액터에게 전체 공개. 관리자는 라우트 게이트에서 이미 차단.
// dry-run 필터(§6.6): includeDryRun=1 이 없으면 llm_call_log.is_dry_run=1 행을
// 목록(llmCalls)과 요약(summary) 양쪽에서 제외한다 — 0171 마이그레이션으로 활성.
import { getDb } from "../../../../../../db/client.ts";
import type { SQLQueryBindings } from "bun:sqlite";
import { authenticate, requireBusinessActor } from "../../../../lib/auth.ts";
import { badRequest, ok } from "../../../../lib/envelope.ts";
import { isLlmConfigured } from "../../../../lib/llm.ts";
import { llmUsageAggregate } from "../../../../lib/llm-rollup.ts";
import { llmDailyBuckets } from "../../../../lib/llm-daily.ts";
import { route } from "../../../../lib/route.ts";
import { resolveRequestLocale } from "../../../../lib/request-locale.ts";
import { prose } from "../../../../lib/localization/prose.ts";
import { translateProseRef } from "../../../../lib/localization/server-prose.ts";
import { PM_CATALOG } from "../../../../lib/pm-catalog.generated.ts";
import {
  groupByPurpose,
  promptGroupOf,
  promptGroupOfPurpose,
  promptGroupUsageKey,
} from "../../../../lib/flow-prompt-groups.ts";

// D-18 additive catalog lookups (purpose -> stage/activity). Built once per request.
const CATALOG_ENTRIES = Object.values(PM_CATALOG);
const catalogPurposesForActivity = (activity: string): string[] => {
  const dot = activity.indexOf(".");
  const stagePart = dot > 0 ? activity.slice(0, dot) : null;
  const actPart = dot > 0 ? activity.slice(dot + 1) : activity;
  return [
    ...new Set(
      CATALOG_ENTRIES.filter((e) => e.activityId === actPart && (stagePart === null || e.stageId === stagePart)).map(
        (e) => e.purpose,
      ),
    ),
  ];
};
const catalogPurposesForStage = (stage: string): string[] => [
  ...new Set(CATALOG_ENTRIES.filter((e) => e.stageId === stage).map((e) => e.purpose)),
];
const catalogPurposesForGroup = (group: string): string[] => [
  ...new Set(CATALOG_ENTRIES.filter((e) => promptGroupOf(e) === group).map((e) => e.purpose)),
];
const isSearchAcquisitionActivity = (activity: string): boolean =>
  activity === "S1.data-source-acquisition" || activity === "data-source-acquisition";

// visibleProject의 접근 모델(agent-runs 라우트와 동일: 멤버십 + wall_group,
// includeClosed/includeDeleted 허용, MNPI 제외 없음)을 집합 서브쿼리로.
const VISIBLE_PROJECT_SUBQUERY = `SELECT p.id FROM md_project p
   JOIN project_member m ON m.project_id = p.id
   LEFT JOIN project_classification c ON c.project_id = p.id
   LEFT JOIN app_user u ON u.user_id = m.user_id
   WHERE m.user_id = ? AND m.revoked_at IS NULL
     AND (c.wall_group IS NULL OR u.wall_group IS NULL OR c.wall_group != u.wall_group)`;

function parseFilters(url: URL, callerId: string) {
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 100), 1), 500);
  const before = url.searchParams.get("before")?.trim() || null;
  const agentKey = url.searchParams.get("agentKey")?.trim() || null;
  const entityType = url.searchParams.get("entityType")?.trim() || null;
  const entityId = url.searchParams.get("entityId")?.trim() || null;
  const okParam = url.searchParams.get("ok")?.trim() || null;
  const source = url.searchParams.get("source")?.trim() || null;
  const activityId = url.searchParams.get("activityId")?.trim() || null;
  const purpose = url.searchParams.get("purpose")?.trim() || null;
  const stageId = url.searchParams.get("stageId")?.trim() || null;
  const includeDryRun = url.searchParams.get("includeDryRun")?.trim() === "1";
  // 요약 카드 기간 창(화면 설계 §5.1) — 목록 커서와 독립.
  const windowParam = url.searchParams.get("window")?.trim() || "7d";

  if (okParam !== null && okParam !== "0" && okParam !== "1") return { error: "ok must be 0 or 1." } as const;
  if (source !== null && source !== "llm" && source !== "synthesis")
    return { error: "source must be llm or synthesis." } as const;
  if ((entityType === null) !== (entityId === null))
    return { error: "entityType and entityId must be provided together." } as const;
  if (entityType !== null && entityType !== "opportunity" && entityType !== "project") {
    return { error: "entityType must be opportunity or project." } as const;
  }
  const windowMs =
    windowParam === "24h"
      ? 24 * 3600_000
      : windowParam === "30d"
        ? 30 * 86400_000
        : windowParam === "7d"
          ? 7 * 86400_000
          : null;
  if (windowMs === null) return { error: "window must be one of 24h, 7d, 30d." } as const;
  const windowStart = new Date(Date.now() - windowMs).toISOString();

  // 프로세스 런 가시성: opportunity는 전체 공개, project는 멤버십 서브쿼리.
  const runVisibility = `(r.entity_type = 'opportunity' OR r.entity_id IN (${VISIBLE_PROJECT_SUBQUERY}))`;
  // llm_call_log 가시성: 프로젝트 컨텍스트(project_id 또는 context_type='project')만
  // 멤버십 검사, opportunity·무컨텍스트(시스템 단발) 행은 공개.
  const llmVisibility = `(l.project_id IS NULL OR l.project_id IN (${VISIBLE_PROJECT_SUBQUERY}))
     AND (l.context_type IS NULL OR l.context_type != 'project' OR l.context_id IN (${VISIBLE_PROJECT_SUBQUERY}))`;

  const runConds = [runVisibility];
  const runParams: SQLQueryBindings[] = [callerId]; // 서브쿼리 내 m.user_id 1곳
  const llmConds = [llmVisibility];
  const llmParams: SQLQueryBindings[] = [callerId, callerId]; // project_id·context_id 서브쿼리 각 1곳
  // searchRuns visibility (D-17): analysis -> md_industry -> opportunity/project.
  // Analyses tied to a project the caller cannot see stay hidden; unlinked/project-free
  // analyses follow the same public-opportunity rule as process runs.
  const searchVisibility = `NOT EXISTS (
    SELECT 1 FROM opportunity so
    WHERE so.industry_id = a.industry_id
      AND so.project_id IS NOT NULL
      AND so.project_id NOT IN (${VISIBLE_PROJECT_SUBQUERY})
  )`;
  const searchConds = ["f.code = 'data_source_required'", searchVisibility, "f.created_at >= ?"];
  const searchParams: SQLQueryBindings[] = [callerId, windowStart];
  let searchRunsAllowed = true;

  // daily buckets must ignore the list cursor: they use the llm filters minus `before`.
  const dailyConds = [...llmConds];
  const dailyParams: SQLQueryBindings[] = [...llmParams];
  const pushLlm = (cond: string, ...p: SQLQueryBindings[]) => {
    llmConds.push(cond);
    llmParams.push(...p);
    dailyConds.push(cond);
    dailyParams.push(...p);
  };
  const pushLlmPurposeIn = (purposes: string[]) => {
    if (purposes.length === 0) pushLlm("1 = 0");
    else pushLlm(`l.purpose IN (${purposes.map(() => "?").join(",")})`, ...purposes);
  };
  if (before) {
    runConds.push("r.started_at < ?");
    runParams.push(before);
    llmConds.push("l.created_at < ?");
    llmParams.push(before);
    searchConds.push("f.created_at < ?");
    searchParams.push(before);
  }
  if (agentKey) {
    runConds.push("EXISTS (SELECT 1 FROM agent_run ar WHERE ar.process_run_id = r.id AND ar.agent_key = ?)");
    runParams.push(agentKey);
    pushLlm("l.agent_key = ?", agentKey);
  }
  if (entityType && entityId) {
    runConds.push("r.entity_type = ? AND r.entity_id = ?");
    runParams.push(entityType, entityId);
    // llm_call_log는 0130 project_id 호환 열이 있어 프로젝트 컨텍스트는 어느 쪽이든 매칭.
    if (entityType === "project") {
      pushLlm(
        `((l.context_type = ? AND l.context_id = ?) OR (l.context_type IS NULL AND l.project_id = ?))`,
        entityType,
        entityId,
        entityId,
      );
      searchConds.push(
        "EXISTS (SELECT 1 FROM opportunity so_f WHERE so_f.industry_id = a.industry_id AND so_f.project_id = ?)",
      );
      searchParams.push(entityId);
    } else {
      pushLlm("(l.context_type = ? AND l.context_id = ?)", entityType, entityId);
      searchConds.push(
        "EXISTS (SELECT 1 FROM opportunity so_f WHERE so_f.id = ? AND so_f.industry_id = a.industry_id)",
      );
      searchParams.push(entityId);
    }
  }
  if (okParam !== null) {
    // 런 상태로의 사상: ok=1 → failed가 아닌 런, ok=0 → failed 런.
    runConds.push(okParam === "1" ? "r.status != 'failed'" : "r.status = 'failed'");
    pushLlm("l.ok = ?", Number(okParam));
  }
  // source 필터는 llm_call_log 전용이다 — agent_run.source(web|agent|human…,
  // 0045)는 llm|synthesis와 다른 판별자라 런 섹션에는 적용하지 않는다.
  if (source) {
    pushLlm("l.source = ?", source);
  }
  // D-18 additive filters: activityId (stage.activity), purpose (exact), stageId.
  // llm rows match through the purpose -> PM_CATALOG mapping; process runs match
  // activity_run/r.stage directly. Bindings stay parameterized.
  if (activityId?.startsWith("group:")) {
    // Prompt-group bucket (design 2026-12-16): no process run owns these prompts; llm rows
    // match through the group's catalog purposes only.
    runConds.push("1 = 0");
    pushLlmPurposeIn(catalogPurposesForGroup(activityId.slice("group:".length)));
    searchRunsAllowed = false;
  } else if (activityId) {
    const dot = activityId.indexOf(".");
    const stagePart = dot > 0 ? activityId.slice(0, dot) : null;
    const actPart = dot > 0 ? activityId.slice(dot + 1) : activityId;
    runConds.push("EXISTS (SELECT 1 FROM activity_run ar_f WHERE ar_f.process_run_id = r.id AND ar_f.activity_id = ?)");
    runParams.push(actPart);
    if (stagePart) {
      runConds.push("r.stage = ?");
      runParams.push(stagePart);
    }
    pushLlmPurposeIn(catalogPurposesForActivity(activityId));
    if (!isSearchAcquisitionActivity(activityId)) searchRunsAllowed = false;
  }
  if (stageId) {
    runConds.push("r.stage = ?");
    runParams.push(stageId);
    pushLlmPurposeIn(catalogPurposesForStage(stageId));
    if (stageId !== "S1") searchRunsAllowed = false;
  }
  if (purpose) {
    pushLlm("l.purpose = ?", purpose);
  }
  // §6.6 "운영 대시보드는 기본적으로 제외" — includeDryRun=1 일 때만
  // is_dry_run=1 행(0171, dry_run_group_id = 드라이런 세션 id)이 목록·요약에
  // 들어간다. summary는 llmWhere를 재사용하므로 같은 필터가 적용된다.
  if (!includeDryRun) {
    pushLlm("l.is_dry_run = 0");
  }

  return {
    limit,
    before,
    includeDryRun,
    windowParam,
    windowStart,
    runWhere: runConds.join(" AND "),
    runParams,
    llmWhere: llmConds.join(" AND ").replace(/\s+/g, " "),
    llmParams,
    dailyWhere: dailyConds.join(" AND ").replace(/\s+/g, " "),
    dailyParams,
    searchWhere: searchConds.join(" AND ").replace(/\s+/g, " "),
    searchParams,
    searchRunsAllowed,
  } as const;
}

// ── D-18 scrubbed search-run summary helpers ────────────────────────────────
type JsonRecord = Record<string, unknown>;
const isRecord = (v: unknown): v is JsonRecord => typeof v === "object" && v !== null && !Array.isArray(v);
function stripControlChars(s: string): string {
  let out = "";
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    out += code < 32 || code === 127 ? " " : ch;
  }
  return out;
}
function cleanText(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const s = stripControlChars(v)
    .replace(/\s+/g, " ")
    .trim()
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/-]+=*/gi, "$1[redacted]")
    .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}\b/g, "[redacted]")
    .replace(/((?:api[_-]?key|access[_-]?token|token|secret|password)\s*[:=]\s*)[^\s,;]+/gi, "$1[redacted]");
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
function cleanUrl(v: unknown): string | null {
  const s = cleanText(v, 2000);
  if (!s) return null;
  try {
    const u = new URL(s);
    u.username = "";
    u.password = "";
    for (const key of [...u.searchParams.keys()]) {
      const k = key.toLowerCase();
      if (
        k.startsWith("utm_") ||
        ["gclid", "fbclid", "ref", "api_key", "apikey", "key", "token", "access_token", "auth", "signature"].includes(k)
      ) {
        u.searchParams.delete(key);
      }
    }
    return u.toString().slice(0, 2000);
  } catch {
    return s;
  }
}
function cleanLineage(v: unknown): JsonRecord | null {
  if (!isRecord(v)) return null;
  const out: JsonRecord = {};
  for (const key of ["kind", "resolution", "verification"]) {
    const s = cleanText(v[key], 60);
    if (s) out[key] = s;
  }
  if (typeof v.depth === "number" && Number.isFinite(v.depth)) out.depth = v.depth;
  const citedFromUrl = cleanUrl(v.citedFromUrl);
  if (citedFromUrl) out.citedFromUrl = citedFromUrl;
  const citedFromLabel = cleanText(v.citedFromLabel, 200);
  if (citedFromLabel) out.citedFromLabel = citedFromLabel;
  const citedFromQuote = cleanText(v.citedFromQuote, 500);
  if (citedFromQuote) out.citedFromQuote = citedFromQuote;
  const referenceRaw = cleanText(v.referenceRaw, 500);
  if (referenceRaw) out.referenceRaw = referenceRaw;
  return Object.keys(out).length > 0 ? out : null;
}
function parseDetailJson(raw: unknown): JsonRecord | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
function purposeDetailOf(detail: JsonRecord | null): string | null {
  if (!detail) return null;
  for (const key of ["purposeDetail", "purpose_detail", "prompt_detail", "promptDetail", "label"]) {
    const v = detail[key];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return null;
}
const numOrZero = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

function buildSearchRunSummary(row: {
  failure_id: string;
  analysis_id: string;
  detail_json: string;
  created_at: string;
  industry_id: string | null;
  industry_name: string | null;
  market_geography: string | null;
}): JsonRecord | null {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(row.detail_json) as unknown;
  } catch {
    parsed = null;
  }
  if (!isRecord(parsed) || !isRecord(parsed.search)) return null;
  const search = parsed.search;
  const rounds = (Array.isArray(search.rounds) ? search.rounds : []).slice(0, 10).map((r) => {
    const rv = isRecord(r) ? r : {};
    const queries = (Array.isArray(rv.queries) ? rv.queries : []).slice(0, 20).map((q) => {
      const qv = isRecord(q) ? q : {};
      const providers = (Array.isArray(qv.providers) ? qv.providers : []).slice(0, 12).map((p) => {
        const pv = isRecord(p) ? p : {};
        const out: JsonRecord = {
          name: cleanText(pv.name, 60) ?? "",
          status: cleanText(pv.status, 60) ?? "",
        };
        if (typeof pv.http === "number" && Number.isFinite(pv.http)) out.http = pv.http;
        if (typeof pv.circuitOpen === "boolean") out.circuitOpen = pv.circuitOpen;
        if (typeof pv.resultCount === "number" && Number.isFinite(pv.resultCount)) out.resultCount = pv.resultCount;
        return out;
      });
      const out: JsonRecord = {
        query: cleanText(qv.query, 200) ?? "",
        origin: cleanText(qv.origin, 40) ?? "",
        providers,
        resultCount: numOrZero(qv.resultCount),
      };
      const family = cleanText(qv.family, 60);
      if (family) out.family = family;
      return out;
    });
    const skipped = (Array.isArray(rv.skipped) ? rv.skipped : []).slice(0, 100).map((s) => {
      const sv = isRecord(s) ? s : {};
      const out: JsonRecord = { reason: cleanText(sv.reason, 80) ?? "" };
      const url = cleanUrl(sv.url);
      if (url) out.url = url;
      const detail = cleanText(sv.detail, 300);
      if (detail) out.detail = detail;
      return out;
    });
    return { round: numOrZero(rv.round), queries, groundedCount: numOrZero(rv.groundedCount), skipped };
  });
  const candidates = (Array.isArray(search.candidates) ? search.candidates : []).slice(0, 100).map((c) => {
    const cv = isRecord(c) ? c : {};
    const out: JsonRecord = {
      title: cleanText(cv.title, 300) ?? "",
      url: cleanUrl(cv.url) ?? "",
      status: cleanText(cv.status, 80) ?? "",
    };
    const publisher = cleanText(cv.publisher, 200);
    if (publisher) out.publisher = publisher;
    if (typeof cv.credibilityTier === "number" && Number.isFinite(cv.credibilityTier))
      out.credibilityTier = cv.credibilityTier;
    const category = cleanText(cv.category, 80);
    if (category) out.category = category;
    const reason = cleanText(cv.reason, 120);
    if (reason) out.reason = reason;
    const lineage = cleanLineage(cv.lineage);
    if (lineage) out.lineage = lineage;
    return out;
  });
  const totalsRaw = isRecord(search.totals) ? search.totals : {};
  const failureCauses = (Array.isArray(search.failure_causes) ? search.failure_causes : [])
    .slice(0, 20)
    .map((s) => cleanText(s, 300))
    .filter((s): s is string => s !== null);
  const origins = [
    ...new Set(
      rounds.flatMap((r) =>
        (r.queries as Array<{ origin?: string }>).map((q) => q.origin).filter((o): o is string => !!o),
      ),
    ),
  ];
  const skippedCount = rounds.reduce((n, r) => n + (Array.isArray(r.skipped) ? r.skipped.length : 0), 0);
  const hasLineage = candidates.some((c) => isRecord(c.lineage));
  return {
    search_run_id: cleanText(search.search_run_id, 64) ?? row.failure_id,
    analysis_id: cleanText(search.analysis_id, 64) ?? row.analysis_id,
    industry_id: row.industry_id,
    industry_name: row.industry_name,
    geography: cleanText(search.geography, 20) ?? row.market_geography ?? "",
    failed_at: cleanText(search.failed_at, 40) ?? cleanText(row.created_at, 40) ?? row.created_at,
    totals: {
      queries: numOrZero(totalsRaw.queries),
      candidates: numOrZero(totalsRaw.candidates),
      fetches: numOrZero(totalsRaw.fetches),
      groundedItems: numOrZero(totalsRaw.groundedItems),
      llmExpansionCalls: numOrZero(totalsRaw.llmExpansionCalls),
      durationMs: numOrZero(totalsRaw.durationMs),
    },
    failure_causes: failureCauses,
    origins,
    candidate_count: candidates.length,
    skipped_count: skippedCount,
    has_lineage: hasLineage,
    rounds,
    candidates,
  };
}

export const GET = route(async (request: Request) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const guard = requireBusinessActor(auth.auth, "read");
  if (guard) return guard;

  const outputLocale = await resolveRequestLocale(request, auth.auth);
  const parsed = parseFilters(new URL(request.url), auth.auth.userId);
  if ("error" in parsed && parsed.error) return badRequest("invalid_filter", parsed.error);
  const {
    limit,
    before,
    includeDryRun,
    windowStart,
    runWhere,
    runParams,
    llmWhere,
    llmParams,
    dailyWhere,
    dailyParams,
    searchWhere,
    searchParams,
    searchRunsAllowed,
  } = parsed;
  const db = getDb();

  // ── processRuns: 런 → 활동 → 에이전트 3단 확장 ──────────────────────────
  const runs = db
    .query(
      `SELECT r.id, r.entity_type, r.entity_id, r.spec_version, r.stage, r.status, r.source, r.started_by, r.started_at, r.finished_at
       FROM process_run r WHERE ${runWhere} ORDER BY r.started_at DESC LIMIT ?`,
    )
    .all(...runParams, limit) as Array<Record<string, unknown>>;
  const runIds = runs.map((r) => r.id as string);
  const inRunIds = () => runIds.map(() => "?").join(",");
  const activities = runIds.length
    ? (db
        .query(
          `SELECT id, process_run_id, activity_id, status, source, started_at, finished_at
           FROM activity_run WHERE process_run_id IN (${inRunIds()}) ORDER BY started_at, id`,
        )
        .all(...runIds) as Array<Record<string, unknown>>)
    : [];
  const agentRuns = runIds.length
    ? (db
        .query(
          `SELECT id, process_run_id, activity_id, agent_key, status, source, started_at, finished_at
           FROM agent_run WHERE process_run_id IN (${inRunIds()}) ORDER BY started_at, id`,
        )
        .all(...runIds) as Array<Record<string, unknown>>)
    : [];
  // output_md/summary_md 본문은 실어 보내지 않는다 — 관찰 가능성 화면에는
  // 메타(상태·시각·에이전트)로 충분하고, 본문 열람은 per-deal 표면에 남는다.
  const activitiesByRun = new Map<string, Array<Record<string, unknown>>>();
  const agentsByRunActivity = new Map<string, Array<Record<string, unknown>>>();
  for (const a of activities) {
    const runId = a.process_run_id as string;
    const list = activitiesByRun.get(runId) ?? [];
    list.push(a);
    activitiesByRun.set(runId, list);
  }
  for (const ar of agentRuns) {
    const key = `${ar.process_run_id}:${ar.activity_id}`;
    const list = agentsByRunActivity.get(key) ?? [];
    list.push(ar);
    agentsByRunActivity.set(key, list);
  }
  const processRuns = runs.map((r) => {
    const runActivities = (activitiesByRun.get(r.id as string) ?? []).map((a) => ({
      ...a,
      agentRuns: agentsByRunActivity.get(`${r.id}:${a.activity_id}`) ?? [],
    }));
    return { ...r, activities: runActivities };
  });

  // ── llmCalls: llm_call_log 평면 행 ──────────────────────────────────────
  // 근거 칩(classifiedBy)은 런타임 분류 결과가 장부에 저장되지 않으므로
  //(pm-router는 분류 시점에만 보유) purpose가 카탈로그 목적 문자열과 일치하는지로
  // 유도한다 — 정확히 카탈로그 귀속임이 검증된 행만 catalogMatched=true.
  const catalogPurposes = new Set(CATALOG_ENTRIES.map((e) => e.purpose));
  const purposeToStage = new Map<string, string | null>();
  const purposeToActivity = new Map<string, string | null>();
  for (const entry of CATALOG_ENTRIES) {
    purposeToStage.set(entry.purpose, entry.stageId);
    purposeToActivity.set(
      entry.purpose,
      entry.stageId && entry.activityId ? `${entry.stageId}.${entry.activityId}` : null,
    );
  }
  // Design 2026-12-16: catalog prompts with no activity (platform / committee) are attributed
  // to their prompt group instead of falling into the "unmapped" bucket.
  const purposeToGroup = groupByPurpose();
  const llmRows = db
    .query(
      `SELECT l.id, l.agent_key, l.purpose, l.context_type, l.context_id, l.source, l.provider, l.model,
              l.ok, l.error, l.latency_ms, l.input_tokens, l.output_tokens, l.cache_read_tokens, l.cache_write_tokens,
              l.cost_usd, l.usage_estimated, l.function_name, l.prompt_hash, l.created_at,
              l.is_dry_run, l.dry_run_group_id, l.detail_json
       FROM llm_call_log l WHERE ${llmWhere} ORDER BY l.created_at DESC LIMIT ?`,
    )
    .all(...llmParams, limit) as Array<Record<string, unknown>>;
  const llmCalls = llmRows.map((row) => {
    const { detail_json, ...rest } = row;
    const detail = parseDetailJson(detail_json);
    const purposeKey = row.purpose as string;
    return {
      ...rest,
      ok: Number(row.ok),
      is_dry_run: Number(row.is_dry_run),
      catalogMatched: catalogPurposes.has(purposeKey),
      stageId: purposeToStage.get(purposeKey) ?? null,
      activityId: purposeToActivity.get(purposeKey) ?? null,
      promptGroup: promptGroupOfPurpose(purposeToGroup, purposeKey),
      detail,
      purposeDetail: purposeDetailOf(detail),
    };
  });

  // ── summary: 필터 집합 + 기간 창 집계(카드 4장 + 단계별 오류 카운트) ────────
  // 목록 커서와 독립: 기간 창(window)만 적용한다 — 카드는 "선택 기간 기준"
  // (화면 설계 §5.2)이고 커서는 목록 스크롤 수단이기 때문.
  const summaryWhere = `${dailyWhere} AND l.created_at >= ?`;
  const summaryParams = [...dailyParams, windowStart];
  const agg = llmUsageAggregate(db, summaryWhere, summaryParams);
  const daily = llmDailyBuckets(db, summaryWhere, summaryParams, new Date(windowStart));
  const errorRate = agg.llm_calls > 0 ? agg.errors / agg.llm_calls : null;
  // 단계별 오류 카운트(블루프린트 단계 요약의 "최근 7일 오류") — 목적 문자열을
  // 카탈로그로 단계 귀속. 미매핑 목적은 stageId null로 집계에 남긴다.
  const errorRows = db
    .query(
      `SELECT l.purpose, COUNT(*) AS errors FROM llm_call_log l
       WHERE ${summaryWhere} AND l.source = 'llm' AND l.ok = 0 GROUP BY l.purpose`,
    )
    .all(...summaryParams) as Array<{ purpose: string; errors: number }>;
  const errorsByStage = new Map<string, number>();
  const errorsByGroup = new Map<string, number>();
  let unmappedErrors = 0;
  for (const row of errorRows) {
    const stageId = purposeToStage.get(row.purpose) ?? null;
    const groupId = promptGroupOfPurpose(purposeToGroup, row.purpose);
    if (stageId) errorsByStage.set(stageId, (errorsByStage.get(stageId) ?? 0) + row.errors);
    else if (groupId) errorsByGroup.set(groupId, (errorsByGroup.get(groupId) ?? 0) + row.errors);
    else unmappedErrors += row.errors;
  }
  // D-18 additive usageByActivity / byPurpose over the same filtered period window.
  const purposeUsageRows = db
    .query(
      `SELECT l.purpose AS purpose, COUNT(*) AS calls,
              COALESCE(SUM(CASE WHEN l.source = 'llm' AND l.ok = 0 THEN 1 ELSE 0 END), 0) AS errors,
              COALESCE(SUM(l.input_tokens), 0) AS inputTokens,
              COALESCE(SUM(l.output_tokens), 0) AS outputTokens,
              COALESCE(SUM(l.cost_usd), 0) AS costUsd,
              MAX(l.created_at) AS lastAt
       FROM llm_call_log l WHERE ${summaryWhere} GROUP BY l.purpose`,
    )
    .all(...summaryParams) as Array<{
    purpose: string | null;
    calls: number;
    errors: number;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    lastAt: string | null;
  }>;
  const usageByActivity: Record<
    string,
    { calls: number; errors: number; inputTokens: number; outputTokens: number; costUsd: number | null }
  > = {};
  const byPurpose: Record<
    string,
    { calls: number; errors: number; catalogMatched: boolean; group: string | null; lastAt: string | null }
  > = {};
  for (const row of purposeUsageRows) {
    const purposeKey = row.purpose ?? "";
    const calls = Number(row.calls);
    const errors = Number(row.errors);
    const inputTokens = Number(row.inputTokens);
    const outputTokens = Number(row.outputTokens);
    const costUsd = Number(row.costUsd);
    byPurpose[purposeKey || "unmapped"] = {
      calls,
      errors,
      catalogMatched: catalogPurposes.has(purposeKey),
      group: promptGroupOfPurpose(purposeToGroup, purposeKey),
      lastAt: row.lastAt ?? null,
    };
    const groupId = promptGroupOfPurpose(purposeToGroup, purposeKey);
    const activityKey = purposeToActivity.get(purposeKey) ?? (groupId ? promptGroupUsageKey(groupId) : "unmapped");
    const current = usageByActivity[activityKey];
    if (current) {
      current.calls += calls;
      current.errors += errors;
      current.inputTokens += inputTokens;
      current.outputTokens += outputTokens;
      current.costUsd = (current.costUsd ?? 0) + costUsd;
    } else {
      usageByActivity[activityKey] = { calls, errors, inputTokens, outputTokens, costUsd };
    }
  }

  // D-18 additive searchRuns: recent scrubbed data_source_required diagnostics,
  // scope-filtered by the same visibility rules as the other sections.
  let searchRuns: Array<Record<string, unknown>> = [];
  if (searchRunsAllowed) {
    const searchRows = db
      .query(
        `SELECT f.id AS failure_id, f.analysis_id, f.detail_json, f.created_at,
                a.industry_id, i.name_ko AS industry_name, a.market_geography
         FROM market_sizing_run_failure f
         JOIN market_sizing_analysis a ON a.id = f.analysis_id
         LEFT JOIN md_industry i ON i.id = a.industry_id
         WHERE ${searchWhere}
         ORDER BY f.created_at DESC, f.id DESC LIMIT ?`,
      )
      .all(...searchParams, Math.min(limit, 50)) as Array<{
      failure_id: string;
      analysis_id: string;
      detail_json: string;
      created_at: string;
      industry_id: string | null;
      industry_name: string | null;
      market_geography: string | null;
    }>;
    searchRuns = searchRows.map((row) => buildSearchRunSummary(row)).filter((r): r is JsonRecord => r !== null);
  }

  return ok(
    {
      llmConfigured: isLlmConfigured(),
      processRuns,
      llmCalls,
      searchRuns,
      summary: {
        window: parsed.windowParam,
        calls: agg.calls,
        llmCalls: agg.llm_calls,
        errors: agg.errors,
        errorRate,
        inputTokens: agg.input_tokens,
        outputTokens: agg.output_tokens,
        cacheReadTokens: agg.cache_read_tokens,
        cacheWriteTokens: agg.cache_write_tokens,
        costUsd: agg.cost_usd,
        unpricedCalls: agg.unpriced_calls,
        estimatedCalls: agg.estimated_calls,
        errorsByStage: Object.fromEntries([...errorsByStage.entries()].sort()),
        unmappedErrors,
        errorsByGroup: Object.fromEntries([...errorsByGroup.entries()].sort()),
        usageByActivity,
        byPurpose,
        // Per-day buckets over the whole window (zero-filled, ascending, server-local days);
        // independent of limit/before.
        daily,
      },
    },
    200,
    {
      limit,
      before,
      includeDryRun,
      // §6.6 — 드라이런 행은 기본 제외다. 파라미터가 꺼져 있을 때만 note를
      // 남긴다(켜져 있으면 필터가 실제로 작동하므로 안내가 필요 없다).
      ...(includeDryRun
        ? {}
        : {
            includeDryRunNote: translateProseRef(prose("payload.flows.runs.include_dry_run_note"), outputLocale),
          }),
      counts: { processRuns: processRuns.length, llmCalls: llmCalls.length, searchRuns: searchRuns.length },
      nextBefore: {
        processRuns:
          ((processRuns.at(-1) as Record<string, unknown> | undefined)?.started_at as string | undefined) ?? null,
        llmCalls: ((llmCalls.at(-1) as Record<string, unknown> | undefined)?.created_at as string | undefined) ?? null,
      },
    },
  );
});
