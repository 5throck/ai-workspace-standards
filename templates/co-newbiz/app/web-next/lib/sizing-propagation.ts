// 가치사슬 전파 항목 (design 2026-12-12-s1-consistency-design §6.3, 결정 5 조각 1
// 항목 ①·③·④). 한 행 = "A 산업의 수치가 바뀌었으니 B 산업도 자기 숫자를 봐야 한다".
//
// 원칙(프로젝트 규칙, §6.3): **A의 보정은 B의 저장 버전을 조용히 다시 쓰지 않는다.**
// 이 모듈은 알림 행만 만든다. 숫자를 다시 쓰는 경로는 사람이 시작하는 재분석
// (`/rerun` + `propagation_item_id`)뿐이고, 재분석 자체는 오늘의 파이프라인 그대로다
// (A의 최신 완료 버전을 이미 프롬프트 문맥으로 읽는다 — 새 계산은 필요 없다).
//
// 방향 규칙(§6.3 표). 항목을 받는 산업 B의 입장에서 본 원점 A가:
//   - B의 **고객**(A가 B의 전방/전전방) → 그 수치는 B의 프롬프트 문맥·민감도에 쓰인다
//     → **반영 필요**(재분석 권고)
//   - B의 **공급자**(A가 B의 후방/후후방) → 흐르는 수치가 없다 → **참고**(회색 안내)
//   - B = A 자신 → 항목 없음(원점)
//
// 탐색은 **평평한 조회 두 번**이다(설계 명시 — 재귀 없음, `WITH RECURSIVE` 없음):
//   1) 원점의 활성 proxy_link(양방향). 홉 1 행이 깊이 1 이웃, 홉 2 행이 직행 깊이 2 이웃.
//   2) 깊이 1 이웃들의 활성 홉 1 행. 이웃의 이웃 중 사슬이 이어지는 쪽만 깊이 2.
// 깊이 상한 2 — 더 먼 산업은 알리지 않는다. 원점은 어떤 모양에서도 항목을 받지 않고,
// 한 번의 원점 변경이 만드는 항목 수는 "이웃 수 + 이웃의 이웃 수"를 넘지 않는다.
//
// 사슬 방향: 깊이 2는 **사슬이 이어지는 방향**만 본다. A가 B의 고객이면 B의 공급자가
// 깊이 2고(A는 그 산업의 전전방), A가 B의 공급자면 B의 고객이 깊이 2다(A는 후후방).
// 같은 방향의 형제(둘 다 B의 고객)는 A의 사슬에 없으므로 relation 라벨도 정의되지
// 않는다 — 컬럼 CHECK가 전방/전전방/후방/후후방만 허용하는 이유와 같다.
//
// 문구는 여기에 없다 — 화면 문구는 `locales/*.json`이 소유하고, 이 모듈은 코드·숫자·
// 버전 번호만 돌려준다(i18n 린트: 코드에 한글 산문 금지). relation 라벨은 데이터
// 값이므로 `lib/value-chain-proposals.ts`와 같은 이스케이프 형태로 적는다.
import type { Database } from "bun:sqlite";
import { ulid } from "../../../db/lib/ulid.ts";
import { relationForIndustry } from "./value-chain-proposals.ts";

/** proxy_link.relation 어휘 (migration 0093). */
export const CHAIN_RELATION = {
  forward: "\uC804\uBC29", // 전방
  forward2: "\uC804\uC804\uBC29", // 전전방
  backward: "\uD6C4\uBC29", // 후방
  backward2: "\uD6C4\uD6C4\uBC29", // 후후방
} as const;

export type ChainRelation =
  | (typeof CHAIN_RELATION)["forward"]
  | (typeof CHAIN_RELATION)["forward2"]
  | (typeof CHAIN_RELATION)["backward"]
  | (typeof CHAIN_RELATION)["backward2"];

/** 항목의 성격 — relation에서 유도한다(저장 컬럼 아님, 설계의 열 표 그대로). */
export type PropagationKind = "action_needed" | "reference";

export type PropagationState = "open" | "rerun_started" | "done" | "dismissed";

export interface PropagationBeforeAfter {
  from: number | null;
  to: number | null;
}

/** `summary_json` — 설계가 정한 세 가지 앞뒤 값. 세 값 모두 **퍼센트 단위**다
 *  (`bottomUpCagr`가 퍼센트이므로 셀 가중 평균도 같은 단위로 맞춘다 — 화면이 두 값을
 *  같은 `%`로 찍기 때문). */
export interface PropagationSummary {
  anchor: PropagationBeforeAfter;
  bottomUpCagr: PropagationBeforeAfter;
  weightedCagr: PropagationBeforeAfter;
  /** 이 앞뒤 값을 만든 산업. 깊이 1 항목에서는 원점 A와 같고, 사슬(깊이 2) 항목에서는
   *  **중간 산업 B**다 — 값은 B의 이번 변경을 말하는데 원점은 여전히 A다. 패널은 이
   *  산업 이름으로 숫자를 설명하고, `root_industry_id`는 사슬 추적용으로 남긴다. */
  changedIndustryId?: string | null;
}

export interface PropagationCandidate {
  industryId: string;
  /** 원점 A의, 이 산업(B) 입장에서의 관계. */
  relation: ChainRelation;
  /** 원점부터의 깊이(1 또는 2) — relation 라벨의 홉과 항상 같다. */
  depth: 1 | 2;
}

const RELATIONS = new Set<string>([
  CHAIN_RELATION.forward,
  CHAIN_RELATION.forward2,
  CHAIN_RELATION.backward,
  CHAIN_RELATION.backward2,
]);

/** 원점이 그 산업의 고객인가 — 반영이 필요한 방향. */
export function isCustomerDirection(relation: string): boolean {
  return relation === CHAIN_RELATION.forward || relation === CHAIN_RELATION.forward2;
}

export function propagationKind(relation: string): PropagationKind {
  return isCustomerDirection(relation) ? "action_needed" : "reference";
}

interface LinkRow {
  f: string;
  t: string;
  r: string;
}

const isHop1 = (r: string) => r === CHAIN_RELATION.forward || r === CHAIN_RELATION.backward;
const isHop2 = (r: string) => r === CHAIN_RELATION.forward2 || r === CHAIN_RELATION.backward2;

/** 행의 다른 끝 — 자기 자신으로 돌아오는 행(양끝 동일)은 null. */
function otherEnd(row: LinkRow, id: string): string | null {
  if (row.f === id && row.t === id) return null;
  if (row.f === id) return row.t;
  if (row.t === id) return row.f;
  return null;
}

const depthOf = (r: string): 1 | 2 => (isHop2(r) ? 2 : 1);
const asRelation = (r: string): ChainRelation => r as ChainRelation;

/**
 * 원점 A에서 깊이 1·2의 산업과 그 관계 — **평평한 조회 두 번**.
 * 반환 순서는 깊이 1 먼저(같은 산업이 두 깊이에 걸치면 가까운 쪽이 이긴다).
 */
export function propagationCandidates(db: Database, originIndustryId: string): PropagationCandidate[] {
  const q1 = db.query(
    `SELECT from_industry_id AS f, to_industry_id AS t, relation AS r
       FROM proxy_link
      WHERE status = 'active' AND relation IN (?, ?, ?, ?)
        AND (from_industry_id = ? OR to_industry_id = ?)`,
  );
  const originRows = q1.all(
    CHAIN_RELATION.forward,
    CHAIN_RELATION.forward2,
    CHAIN_RELATION.backward,
    CHAIN_RELATION.backward2,
    originIndustryId,
    originIndustryId,
  ) as LinkRow[];

  const out = new Map<string, PropagationCandidate>();
  const hop1Neighbours: Array<{ id: string; originRelation: ChainRelation }> = [];

  /** 같은 산업이 두 깊이에 걸치면 **가까운 쪽**이 이긴다(깊이 1 우선). 같은 깊이에서
   *  양방향 연결이 겹치면(서로 고객·공급자인 드문 경우) **반영 필요**(고객 방향)를
   *  남긴다 — 행동이 필요한 알림을 표시용 알림으로 덮지 않는다. 한 산업·한 원점의
   *  열린 항목은 하나다(부분 유니크 인덱스). */
  const remember = (candidate: PropagationCandidate): void => {
    const prev = out.get(candidate.industryId);
    if (!prev || prev.depth > candidate.depth) {
      out.set(candidate.industryId, candidate);
      return;
    }
    if (
      prev.depth === candidate.depth &&
      !isCustomerDirection(prev.relation) &&
      isCustomerDirection(candidate.relation)
    ) {
      out.set(candidate.industryId, candidate);
    }
  };

  for (const row of originRows) {
    if (!RELATIONS.has(row.r)) continue;
    const other = otherEnd(row, originIndustryId);
    if (!other) continue;
    // 이 행을 이웃 쪽에서 읽은 라벨 = 원점 A가 그 이웃에게 갖는 관계.
    const originRelation = relationForIndustry(row.r, row.f, row.t, other);
    if (!originRelation || !RELATIONS.has(originRelation)) continue;
    remember({ industryId: other, relation: asRelation(originRelation), depth: depthOf(originRelation) });
    if (isHop1(row.r)) hop1Neighbours.push({ id: other, originRelation: asRelation(originRelation) });
  }

  // 두 번째 조회 — 깊이 1 이웃들의 홉 1 행. 사슬이 이어지는 방향만 깊이 2다.
  if (hop1Neighbours.length > 0) {
    const ids = hop1Neighbours.map((n) => n.id);
    const marks = ids.map(() => "?").join(",");
    const q2 = db.query(
      `SELECT from_industry_id AS f, to_industry_id AS t, relation AS r
         FROM proxy_link
        WHERE status = 'active' AND relation IN (?, ?)
          AND (from_industry_id IN (${marks}) OR to_industry_id IN (${marks}))`,
    );
    const rows2 = q2.all(CHAIN_RELATION.forward, CHAIN_RELATION.backward, ...ids, ...ids) as LinkRow[];
    const byId = new Map(hop1Neighbours.map((n) => [n.id, n.originRelation]));
    for (const row of rows2) {
      for (const neighbour of ids) {
        const other = otherEnd(row, neighbour);
        if (!other || other === originIndustryId || byId.has(other)) continue;
        if (out.get(other)?.depth === 1) continue;
        const originRelation = byId.get(neighbour);
        if (!originRelation) continue;
        // 이웃에서 본 그 행의 상대 관계 — 사슬이 이어지려면 원점과 반대 방향이어야 한다.
        const nearRelation = relationForIndustry(row.r, row.f, row.t, other);
        const forwarded = chainDown(originRelation, nearRelation);
        if (!forwarded) continue;
        remember({ industryId: other, relation: forwarded, depth: 2 });
        break;
      }
    }
  }

  return [...out.values()].sort((a, b) => a.depth - b.depth || a.industryId.localeCompare(b.industryId));
}

/**
 * 원점 방향(originRelation = 원점이 이웃에게 갖는 관계)에서 사슬을 한 칸 더 갔을 때,
 * 그 다음 산업이 원점에 대해 갖는 관계. 형제 방향(같은 방향)은 사슬이 아니므로 null.
 */
function chainDown(originRelation: ChainRelation, nearRelation: string | null): ChainRelation | null {
  if (!nearRelation) return null;
  if (originRelation === CHAIN_RELATION.forward && nearRelation === CHAIN_RELATION.forward) {
    // 원점이 이웃의 고객, 이웃이 그 다음 산업의 고객 → 원점은 그 산업의 전전방.
    return CHAIN_RELATION.forward2;
  }
  if (originRelation === CHAIN_RELATION.backward && nearRelation === CHAIN_RELATION.backward) {
    // 원점이 이웃의 공급자, 이웃이 그 다음 산업의 공급자 → 원점은 그 산업의 후후방.
    return CHAIN_RELATION.backward2;
  }
  return null;
}

const finiteOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

interface MatrixLike {
  anchor?: { total?: unknown };
  consistency?: { bottomUpCagr?: unknown };
  baseline2026?: Record<string, Record<string, unknown>>;
  cagrBase?: Record<string, Record<string, unknown>>;
}

/** 셀 크기 가중 평균 CAGR(퍼센트) — 셀 합으로 가중한 `cagrBase` 평균. 분모 0이면 null.
 *  `cagrBase`는 소수(0.05 = 5%)로 저장되므로 여기서 `* 100`으로 퍼센트로 올린다 —
 *  화면은 이 값을 `bottomUpCagr`와 같은 단위로 읽는다(단위가 갈리면 같은 변경이
 *  100배 작게 보인다). */
function weightedMeanCagr(matrix: MatrixLike | null): number | null {
  const cells = matrix?.baseline2026;
  const cagr = matrix?.cagrBase;
  if (!cells || !cagr || typeof cells !== "object" || typeof cagr !== "object") return null;
  let weightSum = 0;
  let acc = 0;
  for (const [region, row] of Object.entries(cells)) {
    if (!row || typeof row !== "object") continue;
    for (const [segment, cell] of Object.entries(row)) {
      const size = finiteOrNull(cell);
      const rate = finiteOrNull(cagr[region]?.[segment]);
      if (size === null || rate === null || size <= 0) continue;
      weightSum += size;
      acc += size * rate;
    }
  }
  return weightSum > 0 ? (acc / weightSum) * 100 : null;
}

function matrixOfPayload(payload: unknown): MatrixLike | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as { matrix?: unknown };
  if (p.matrix && typeof p.matrix === "object") return p.matrix as MatrixLike;
  // 호출자가 이미 matrix를 넘긴 경우.
  const direct = payload as MatrixLike;
  return direct.anchor || direct.baseline2026 ? direct : null;
}

/** §6.3 `summary_json` — 세 가지 앞뒤 값. 읽을 수 없는 쪽은 null(지어내지 않는다). */
export function buildPropagationSummary(before: unknown, after: unknown): PropagationSummary {
  const b = matrixOfPayload(before);
  const a = matrixOfPayload(after);
  return {
    anchor: { from: finiteOrNull(b?.anchor?.total), to: finiteOrNull(a?.anchor?.total) },
    bottomUpCagr: {
      from: finiteOrNull(b?.consistency?.bottomUpCagr),
      to: finiteOrNull(a?.consistency?.bottomUpCagr),
    },
    weightedCagr: { from: weightedMeanCagr(b), to: weightedMeanCagr(a) },
  };
}

interface AnalysisRow {
  industry_id: string;
  id: string;
}

/**
 * 후보 산업마다 항목이 붙을 분석 행(그 산업의 최신 분석) — 한 번의 조회로 모은다.
 *
 * **완료(`completed`) 행만** 쓴다: 항목은 "이 산업의 버전 숫자가 바뀌었으니 다시 보라"는
 * 알림이고, 갱신되는 것도 저장된 완료 버전이다. 완료 버전이 없는 행에는 알릴 숫자도
 * `/rerun`이 다시 쓸 대상도 없다:
 *   - `failed` — 버전이 없어 "전 → 후"의 앞 값이 정의되지 않는다(패널이 붙을 리포트도 없다).
 *   - `in_progress`·`pending` — 이미 돌고 있거나 대기 중인 실행이 결과를 낼 것이므로,
 *     알림을 여는 대신 `/rerun`이 그 항목을 `rerun_started`로 전이한다(그 실행이 저장될 때
 *     닫힌다).
 *
 * 동시각(`created_at` 동률)에서는 **`id DESC`**로 끊는다 — id는 ULID라 같은 밀리초
 * 밖에서는 생성 순서가 단조이고, 같은 밀리초 안에서도 **고정된 선택**이 된다. 동률을
 * 그대로 두면 어느 행이 붙을지 SQLite 계획·조회 순서에 맡겨진다(운 나쁘면 옛 버전에
 * 붙는다).
 */
function latestAnalysisByIndustry(db: Database, industryIds: string[]): Map<string, string> {
  const out = new Map<string, string>();
  if (industryIds.length === 0) return out;
  const marks = industryIds.map(() => "?").join(",");
  const rows = db
    .query(
      `SELECT a.industry_id, a.id
         FROM market_sizing_analysis a
        WHERE a.industry_id IN (${marks})
          AND a.status = 'completed'
          AND a.id = (SELECT b.id
                        FROM market_sizing_analysis b
                       WHERE b.industry_id = a.industry_id AND b.status = 'completed'
                       ORDER BY b.created_at DESC, b.id DESC
                       LIMIT 1)`,
    )
    .all(...industryIds) as AnalysisRow[];
  for (const row of rows) out.set(row.industry_id, row.id);
  return out;
}

export interface CreatePropagationInput {
  /** 원점 산업 A. */
  originIndustryId: string;
  /** 원점 변경의 식별자 — 그 변경이 만든 버전 id. 사슬 내내 같은 값이다. */
  rootChangeId: string;
  summary: PropagationSummary;
  now: string;
}

/**
 * 원점 변경 하나가 만드는 항목 전부 — **같은 트랜잭션 안에서, 모델 호출 없이**.
 * 항목이 붙을 분석이 없는 산업(아직 한 번도 분석하지 않음)은 건너뛴다 — 갱신할
 * 숫자가 없고 `/rerun`의 대상도 없다.
 *
 * 중복은 DB가 막는다(부분 유니크 인덱스 `idx_msp_one_open_per_root`): 같은 원점의
 * 열린 항목이 이미 있는 산업에는 두 번째 항목이 생기지 않는다(ON CONFLICT DO NOTHING).
 */
export function createPropagationItems(db: Database, input: CreatePropagationInput): number {
  const candidates = propagationCandidates(db, input.originIndustryId);
  if (candidates.length === 0) return 0;
  const analyses = latestAnalysisByIndustry(
    db,
    candidates.map((c) => c.industryId),
  );
  const stmt = db.query(
    `INSERT INTO market_sizing_propagation
       (id, industry_id, analysis_id, root_change_id, root_industry_id, relation, depth, summary_json, state, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
     ON CONFLICT DO NOTHING`,
  );
  // 값의 주인은 원점 A 자신 — 깊이 1 항목의 앞뒤 값은 A의 이번 변경을 말한다.
  const summaryJson = JSON.stringify({ ...input.summary, changedIndustryId: input.originIndustryId });
  let created = 0;
  // 깊이 1 먼저 — 같은 산업이 두 깊이에 걸치면 가까운 쪽 항목만 남긴다.
  const seen = new Set<string>();
  for (const c of candidates) {
    if (seen.has(c.industryId)) continue;
    const analysisId = analyses.get(c.industryId);
    if (!analysisId) continue;
    seen.add(c.industryId);
    const res = stmt.run(
      newId(),
      c.industryId,
      analysisId,
      input.rootChangeId,
      input.originIndustryId,
      c.relation,
      c.depth,
      summaryJson,
      input.now,
    ) as { changes?: number };
    created += res?.changes ?? 0;
  }
  return created;
}

export interface ChainPropagationInput {
  /** 재분석으로 숫자가 바뀐 산업 B. */
  changedIndustryId: string;
  /** B의 분석 행 — 이 분석의 `rerun_started` 항목이 `done`이 된다. */
  changedAnalysisId: string;
  /** B가 이번에 저장한 새 버전 번호(이전 버전 = versionNo - 1). */
  summary: PropagationSummary;
  now: string;
}

export interface ChainPropagationResult {
  done: number;
  created: number;
}

/**
 * 사슬 전개(§6.3) — **버전 저장과 같은 트랜잭션 안에서**.
 *  1. 이 분석의 `rerun_started` 항목을 `done`으로 닫는다.
 *  2. 깊이 1이었던 항목에 한해, 그 원점 방향을 제외한 B의 이웃에 깊이 2 항목을 만든다.
 *     이미 같은 원점의 열린 항목을 가진 산업은 건너뛴다(부분 유니크 인덱스가 강제).
 * 깊이 2 항목은 자식을 만들지 않는다 — 깊이 상한 2.
 */
export function completeAndChainPropagation(db: Database, input: ChainPropagationInput): ChainPropagationResult {
  const pending = db
    .query(
      `SELECT id, industry_id, root_change_id, root_industry_id, relation, depth
         FROM market_sizing_propagation
        WHERE analysis_id = ? AND state = 'rerun_started'`,
    )
    .all(input.changedAnalysisId) as Array<{
    id: string;
    industry_id: string;
    root_change_id: string;
    root_industry_id: string;
    relation: string;
    depth: number;
  }>;
  if (pending.length === 0) return { done: 0, created: 0 };

  const doneStmt = db.query(
    "UPDATE market_sizing_propagation SET state = 'done', settled_at = ?, last_error = NULL WHERE id = ?",
  );
  let done = 0;
  for (const item of pending) {
    const res = doneStmt.run(input.now, item.id) as { changes?: number };
    done += res?.changes ?? 0;
  }

  // 같은 (산업, 원점)의 자식은 하나 — 원점이 다르면 둘 다 정당하다(§6.3). 산업만으로
  // 묶으면 두 원점의 사슬이 한 자리에서 합쳐져 하나가 조용히 사라진다.
  const children = new Map<
    string,
    { industryId: string; rootChangeId: string; rootIndustryId: string; relation: ChainRelation }
  >();
  for (const item of pending) {
    if (item.depth !== 1) continue;
    for (const c of chainCandidates(db, input.changedIndustryId, asRelation(item.relation), item.root_industry_id)) {
      const key = `${c.industryId}|${item.root_change_id}`;
      if (children.has(key)) continue;
      children.set(key, {
        industryId: c.industryId,
        rootChangeId: item.root_change_id,
        rootIndustryId: item.root_industry_id,
        relation: c.relation,
      });
    }
  }
  if (children.size === 0) return { done, created: 0 };

  const ids = [...new Set([...children.values()].map((c) => c.industryId))];
  const analyses = latestAnalysisByIndustry(db, ids);
  const stmt = db.query(
    `INSERT INTO market_sizing_propagation
       (id, industry_id, analysis_id, root_change_id, root_industry_id, relation, depth, summary_json, state, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 2, ?, 'open', ?)
     ON CONFLICT DO NOTHING`,
  );
  // 값의 주인은 원점이 아니라 **중간 산업 B** — 깊이 2 항목의 앞뒤 값은 B의 이번 변경이다.
  const summaryJson = JSON.stringify({ ...input.summary, changedIndustryId: input.changedIndustryId });
  let created = 0;
  for (const child of children.values()) {
    const analysisId = analyses.get(child.industryId);
    if (!analysisId) continue;
    const res = stmt.run(
      newId(),
      child.industryId,
      analysisId,
      child.rootChangeId,
      child.rootIndustryId,
      child.relation,
      summaryJson,
      input.now,
    ) as { changes?: number };
    created += res?.changes ?? 0;
  }
  return { done, created };
}

/**
 * B의 재분석이 만드는 깊이 2 후보 — 원점 방향(A 쪽)은 제외된다. `originRelation`은
 * 원점이 B에게 갖는 관계(depth 1 항목의 relation)이고, `originIndustryId`는 그 원점이다
 * (원점 자신은 어떤 모양에서도 항목을 받지 않는다 — 양방향 연결이 겹쳐도 마찬가지).
 */
function chainCandidates(
  db: Database,
  industryId: string,
  originRelation: ChainRelation,
  originIndustryId: string,
): PropagationCandidate[] {
  const rows = db
    .query(
      `SELECT from_industry_id AS f, to_industry_id AS t, relation AS r
         FROM proxy_link
        WHERE status = 'active' AND relation IN (?, ?)
          AND (from_industry_id = ? OR to_industry_id = ?)`,
    )
    .all(CHAIN_RELATION.forward, CHAIN_RELATION.backward, industryId, industryId) as LinkRow[];
  const out: PropagationCandidate[] = [];
  for (const row of rows) {
    const other = otherEnd(row, industryId);
    if (!other) continue;
    // 원점 가드 — A→B(전방)와 B→A(후방)가 함께 있으면 A는 B의 "다음 산업"이 되어
    // 깊이 2 항목을 받을 수 있다. 원점은 항목을 받지 않는다(§6.3 원칙).
    if (other === originIndustryId) continue;
    // 이 행을 상대 쪽에서 읽은 라벨 = B가 그 상대에게 갖는 관계.
    const nearRelation = relationForIndustry(row.r, row.f, row.t, other);
    // 사슬이 이어지려면 원점과 반대 방향이어야 한다 — 형제(같은 방향)는 null이 되어 빠진다.
    const forwarded = chainDown(originRelation, nearRelation);
    if (!forwarded) continue;
    out.push({ industryId: other, relation: forwarded, depth: 2 });
  }
  return out;
}

/** 항목의 표시용 한 행 — 라우트가 그대로 직렬화한다. */
export interface PropagationItemView {
  id: string;
  industry_id: string;
  industry_name: string | null;
  analysis_id: string;
  root_change_id: string;
  root_industry_id: string;
  root_industry_name: string | null;
  /** 앞뒤 값을 만든 산업(사슬 항목에서는 중간 산업 B) — 패널이 숫자 옆에 붙는 이름. */
  changed_industry_id: string | null;
  changed_industry_name: string | null;
  relation: string;
  kind: PropagationKind;
  depth: number;
  summary: PropagationSummary | null;
  state: PropagationState;
  dismissed_reason: string | null;
  last_error: string | null;
  created_at: string;
  settled_at: string | null;
}

interface ItemRow {
  id: string;
  industry_id: string;
  industry_name: string | null;
  analysis_id: string;
  root_change_id: string;
  root_industry_id: string;
  root_industry_name: string | null;
  changed_industry_id: string | null;
  changed_industry_name: string | null;
  relation: string;
  depth: number;
  summary_json: string;
  state: string;
  dismissed_reason: string | null;
  last_error: string | null;
  created_at: string;
  settled_at: string | null;
}

/** 분석 하나의 전파 항목 — 열린 것 먼저, 최근 것 먼저. 읽기 전용. */
export function readPropagationItems(db: Database, analysisId: string): PropagationItemView[] {
  const rows = db
    .query(
      `SELECT p.id, p.industry_id, i.name_ko AS industry_name, p.analysis_id,
              p.root_change_id, p.root_industry_id, ri.name_ko AS root_industry_name,
              json_extract(p.summary_json, '$.changedIndustryId') AS changed_industry_id,
              ci.name_ko AS changed_industry_name,
              p.relation, p.depth, p.summary_json, p.state,
              p.dismissed_reason, p.last_error, p.created_at, p.settled_at
         FROM market_sizing_propagation p
         JOIN md_industry i ON i.id = p.industry_id
         JOIN md_industry ri ON ri.id = p.root_industry_id
         LEFT JOIN md_industry ci
                ON ci.id = COALESCE(json_extract(p.summary_json, '$.changedIndustryId'), p.root_industry_id)
        WHERE p.analysis_id = ?
        ORDER BY CASE p.state WHEN 'open' THEN 0 WHEN 'rerun_started' THEN 1 ELSE 2 END,
                 p.created_at DESC`,
    )
    .all(analysisId) as ItemRow[];
  return rows.map((row) => ({
    id: row.id,
    industry_id: row.industry_id,
    industry_name: row.industry_name,
    analysis_id: row.analysis_id,
    root_change_id: row.root_change_id,
    root_industry_id: row.root_industry_id,
    root_industry_name: row.root_industry_name,
    // 예전 행(`changedIndustryId` 없음)은 원점이 값을 만들었다 — 읽기가 지어내지 않고
    // 원점으로 접는다.
    changed_industry_id: row.changed_industry_id ?? row.root_industry_id,
    changed_industry_name: row.changed_industry_name ?? row.root_industry_name,
    relation: row.relation,
    kind: propagationKind(row.relation),
    depth: row.depth,
    summary: parseSummary(row.summary_json),
    state: row.state as PropagationState,
    dismissed_reason: row.dismissed_reason,
    last_error: row.last_error,
    created_at: row.created_at,
    settled_at: row.settled_at,
  }));
}

/** 손상된 `summary_json`은 null — 읽기가 실패하지 않는다(임의 JSON 방어). */
function parseSummary(json: string): PropagationSummary | null {
  try {
    const parsed = JSON.parse(json) as PropagationSummary | null;
    if (!parsed || typeof parsed !== "object") return null;
    const pair = (v: unknown): PropagationBeforeAfter => {
      const p = (v ?? {}) as { from?: unknown; to?: unknown };
      return { from: finiteOrNull(p.from), to: finiteOrNull(p.to) };
    };
    return {
      anchor: pair(parsed.anchor),
      bottomUpCagr: pair(parsed.bottomUpCagr),
      weightedCagr: pair(parsed.weightedCagr),
      changedIndustryId: typeof parsed.changedIndustryId === "string" ? parsed.changedIndustryId : null,
    };
  } catch {
    return null;
  }
}

/** 항목이 붙은 산업이 재분석을 시작할 때의 전이 — `open`만 받는다(멱등). */
export function markPropagationRerunStarted(db: Database, itemId: string, analysisId: string): boolean {
  const res = db.run(
    "UPDATE market_sizing_propagation SET state = 'rerun_started', last_error = NULL WHERE id = ? AND analysis_id = ? AND state = 'open'",
    [itemId, analysisId],
  ) as { changes?: number };
  return (res?.changes ?? 0) > 0;
}

/** 재분석 실패(설계 결정 2의 정지 경로) — 항목은 `rerun_started`로 남고 사유만 실린다. */
export function recordPropagationFailure(db: Database, analysisId: string, message: string): number {
  const res = db.run(
    "UPDATE market_sizing_propagation SET last_error = ? WHERE analysis_id = ? AND state = 'rerun_started'",
    [message.slice(0, 2000), analysisId],
  ) as { changes?: number };
  return res?.changes ?? 0;
}

/** 사유 있는 무시 — `open`과 `rerun_started` 둘 다 닫을 수 있다(실패로 멈춘 항목의 출구). */
export function dismissPropagationItem(
  db: Database,
  input: { itemId: string; reason: string; by: string; now: string },
): boolean {
  const res = db.run(
    `UPDATE market_sizing_propagation
        SET state = 'dismissed', dismissed_by = ?, dismissed_reason = ?, settled_at = ?
      WHERE id = ? AND state IN ('open', 'rerun_started')`,
    [input.by, input.reason, input.now, input.itemId],
  ) as { changes?: number };
  return (res?.changes ?? 0) > 0;
}

/** ULID — db/lib/ulid.ts와 같은 생성기(행 id는 API에서 안정 키로 쓰인다). */
const newId = (): string => ulid();
