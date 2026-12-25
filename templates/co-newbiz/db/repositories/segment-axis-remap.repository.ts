// 세그먼트 축 재매핑의 저장소 (design 2026-12-12-s1-consistency §6.4, §6.8 지연 ⑥).
//
// 두 가지만 한다: (1) 한 S1 버전에 고정된 기회들의 **저장된 세그먼트 참조**를
// 읽어 순수 계획기(`lib/segment-remap.ts`)에 넘길 모양으로 만들고, (2) 사람이
// 확정한 계획을 한 번에 쓴다. 판정·계산은 전부 순수 모듈이 한다 — 이 파일에는
// 규칙이 없다.
//
// 다시 쓰지 않는 것(설계가 정한 경계):
//  - **매트릭스와 그 셀 키**: 매트릭스는 그 버전의 것이다. 축은 재분석이나
//    `seed`로만 바뀌고, 이 도구는 저장된 **참조만** 옮긴다.
//  - **동결 JSON 열**(`opportunity.target_scope_json`,
//    `opportunity.entry_market_derivation_json`): ADR-0181 조건부 동결. 여기서만
//    읽히는 참조는 `legacy`로 보고하고 적용을 막는다(사람이 화면에서 한 번 저장해
//    FK 테이블로 옮긴다 — 그 저장은 #1149 게이트를 탄다).
//  - `opportunity.sizing_version_id`: 재매핑은 고정을 바꾸지 않는다. 대상은
//    **`to` 버전에 이미 고정된** 기회뿐이다(그래야 결과가 새 축 안에 있다).
//
// 트랜잭션은 호출자(라우트)가 연다 — 감사 행과 재매핑 기록이 같은 트랜잭션에
// 있어야 "감사 없는 쓰기"도 "쓰기 없는 감사"도 생기지 않는다(ADR-0012).
import type { Database } from "bun:sqlite";
import { ulid } from "../lib/ulid.ts";
import { parseEntryMarketDerivationJson, parseTargetScopeJsonSafe } from "../../app/web-next/lib/entry-market.ts";
import {
  SEGMENT_REMAP_FIELDS,
  type SegmentRemapPlan,
  type SegmentRemapTarget,
} from "../../app/web-next/lib/segment-remap.ts";

type Db = Database;

export interface SegmentAxisVersionRow {
  id: string;
  version_no: number;
  payload: string | null;
}

/** One version of the analysis, by number. The axis lives in its payload. */
export function readAnalysisVersion(db: Db, analysisId: string, versionNo: number): SegmentAxisVersionRow | null {
  const row = db
    .query("SELECT id, version_no, payload FROM market_sizing_version WHERE analysis_id = ? AND version_no = ?")
    .get(analysisId, versionNo) as SegmentAxisVersionRow | undefined;
  return row ?? null;
}

/**
 * The stored segment references of every opportunity PINNED to `toVersionId`.
 *
 * Writable sources are the 0151 FK tables (`target_scope_segment`,
 * `entry_market_step.segment_tags_json`); a scope/chain that exists only in the
 * frozen JSON column is reported as `legacy` so the planner can block on it
 * instead of pretending it rewrote something.
 */
export function readSegmentRemapTargets(db: Db, toVersionId: string): SegmentRemapTarget[] {
  const opps = db
    .query(
      `SELECT o.id AS id, o.name AS name,
              o.target_scope_json AS scope_json,
              o.entry_market_derivation_json AS chain_json,
              s.id AS scope_id, e.id AS em_id
         FROM opportunity o
         LEFT JOIN opportunity_target_scope s ON s.opportunity_id = o.id
         LEFT JOIN entry_market e ON e.opportunity_id = o.id
        WHERE o.sizing_version_id = ?
        ORDER BY o.created_at, o.id`,
    )
    .all(toVersionId) as Array<{
    id: string;
    name: string;
    scope_json: string | null;
    chain_json: string | null;
    scope_id: string | null;
    em_id: string | null;
  }>;

  const out: SegmentRemapTarget[] = [];
  for (const opp of opps) {
    const scopeCodes: string[] = [];
    const legacy: SegmentRemapTarget["legacy"] = [];
    if (opp.scope_id) {
      const rows = db
        .query("SELECT code FROM target_scope_segment WHERE scope_id = ? ORDER BY position")
        .all(opp.scope_id) as Array<{ code: string }>;
      scopeCodes.push(...rows.map((r) => r.code));
    } else if (opp.scope_json) {
      const parsed = parseTargetScopeJsonSafe(opp.scope_json);
      if (parsed && parsed.segments.length > 0) {
        legacy.push({ field: SEGMENT_REMAP_FIELDS.targetScope, codes: parsed.segments });
      }
    }

    const steps: SegmentRemapTarget["steps"] = [];
    if (opp.em_id) {
      const rows = db
        .query("SELECT seq, segment_tags_json FROM entry_market_step WHERE entry_market_id = ? ORDER BY seq")
        .all(opp.em_id) as Array<{ seq: number; segment_tags_json: string | null }>;
      for (const row of rows) {
        if (row.segment_tags_json == null) continue;
        let tags: unknown;
        try {
          tags = JSON.parse(row.segment_tags_json);
        } catch {
          continue;
        }
        if (!Array.isArray(tags)) continue;
        const codes = tags.filter((t): t is string => typeof t === "string" && t.trim() !== "").map((t) => t.trim());
        if (codes.length > 0) steps.push({ step_index: row.seq, codes });
      }
    } else if (opp.chain_json) {
      let chain: ReturnType<typeof parseEntryMarketDerivationJson> = null;
      try {
        chain = parseEntryMarketDerivationJson(opp.chain_json);
      } catch {
        chain = null;
      }
      const codes = (chain?.steps ?? []).flatMap((s) => s.segment_tags ?? []);
      if (codes.length > 0) legacy.push({ field: SEGMENT_REMAP_FIELDS.entryMarketStep, codes });
    }

    out.push({
      opportunity_id: opp.id,
      opportunity_name: opp.name,
      scope_codes: scopeCodes,
      steps,
      legacy,
    });
  }
  return out;
}

export interface ApplySegmentRemapInput {
  analysis_id: string;
  from_version: SegmentAxisVersionRow;
  to_version: SegmentAxisVersionRow;
  plan: SegmentRemapPlan;
  mapping: ReadonlyArray<{ from: string; to: string }>;
  /** 매핑이 없던 옛 코드(정책과 무관하게 기록). */
  unmapped_codes: readonly string[];
  /** `none` = 미해결 없음, `drop` = 사람이 버리고 가기로 명시했다. */
  unmapped_policy: "none" | "drop";
  targets: readonly SegmentRemapTarget[];
  actor: string;
  now: string;
}

export interface ApplySegmentRemapResult {
  remap_id: string;
  /** 쓰기가 일어난 기회 id — 감사 행은 이 목록으로 남긴다. */
  written_opportunity_ids: string[];
}

/**
 * Writes the confirmed plan. The caller owns the transaction: this function
 * deliberately does not open one, so the remap record, the reference writes and
 * the audit rows commit together or not at all.
 */
export function applySegmentRemap(db: Db, input: ApplySegmentRemapInput): ApplySegmentRemapResult {
  const { plan, targets, actor, now } = input;
  const targetById = new Map(targets.map((t) => [t.opportunity_id, t]));
  const written: string[] = [];

  for (const state of plan.after) {
    const target = targetById.get(state.opportunity_id);
    if (!target) continue;
    let wrote = false;

    // ── Target scope (target_scope_segment) ──
    // Rewritten as one ordered list, not row-by-row: a merge (2 old codes → 1
    // new) would collide with UNIQUE(scope_id, code) if rows were updated one
    // at a time. Positions stay contiguous and the stored order is preserved.
    if (state.scope_codes.length > 0 || target.scope_codes.length > 0) {
      const scopeRow = db
        .query("SELECT id FROM opportunity_target_scope WHERE opportunity_id = ?")
        .get(state.opportunity_id) as { id: string } | undefined;
      // A scope that lives only in the frozen JSON column has no row — the
      // planner already blocked that case; never create a table row here.
      if (scopeRow && state.scope_codes.join("\u0000") !== target.scope_codes.join("\u0000")) {
        db.run("DELETE FROM target_scope_segment WHERE scope_id = ?", [scopeRow.id]);
        state.scope_codes.forEach((code, i) => {
          db.run("INSERT INTO target_scope_segment (id, scope_id, code, position) VALUES (?,?,?,?)", [
            ulid(),
            scopeRow.id,
            code,
            i,
          ]);
        });
        wrote = true;
      }
    }

    // ── Entry-market chain (entry_market_step.segment_tags_json) ──
    const em = db.query("SELECT id FROM entry_market WHERE opportunity_id = ?").get(state.opportunity_id) as
      | { id: string }
      | undefined;
    if (em) {
      for (const step of state.steps) {
        const before = target.steps.find((s) => s.step_index === step.step_index)?.codes ?? [];
        if (before.join("\u0000") === step.codes.join("\u0000")) continue;
        // An all-dropped step keeps no tags: null, exactly the shape a chain
        // with no tags has (writeChain stores null for an absent list).
        const json = step.codes.length > 0 ? JSON.stringify(step.codes) : null;
        db.run("UPDATE entry_market_step SET segment_tags_json = ? WHERE entry_market_id = ? AND seq = ?", [
          json,
          em.id,
          step.step_index,
        ]);
        wrote = true;
      }
    }

    if (wrote) written.push(state.opportunity_id);
  }

  const remapId = ulid();
  db.run(
    `INSERT INTO segment_axis_remap
       (id, analysis_id, from_version_id, from_version_no, to_version_id, to_version_no,
        mapping_json, unmapped_json, unmapped_policy, changes_json, affected_opportunities,
        applied_by, applied_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      remapId,
      input.analysis_id,
      input.from_version.id,
      input.from_version.version_no,
      input.to_version.id,
      input.to_version.version_no,
      JSON.stringify(input.mapping),
      JSON.stringify(input.unmapped_codes),
      input.unmapped_policy,
      JSON.stringify(
        plan.rows.map((r) => ({
          opportunity_id: r.opportunity_id,
          field: r.field,
          position: r.position,
          from: r.from,
          to: r.to,
          action: r.action,
        })),
      ),
      written.length,
      actor,
      now,
    ],
  );

  return { remap_id: remapId, written_opportunity_ids: written };
}

export interface SegmentAxisRemapRecord {
  remap_id: string;
  from_version_no: number;
  to_version_no: number;
  mapping: Array<{ from: string; to: string }>;
  unmapped_codes: string[];
  unmapped_policy: "none" | "drop";
  changes: Array<{
    opportunity_id: string;
    field: string;
    position: number;
    from: string;
    to: string | null;
    action: string;
  }>;
  affected_opportunities: number;
  applied_by: string;
  applied_at: string;
}

/** The last remap that landed on `toVersionId` — what explains a reference that
 *  moved without the person touching the editor (read-side, explainability). */
export function readLatestSegmentRemap(db: Db, analysisId: string, toVersionId: string): SegmentAxisRemapRecord | null {
  const row = db
    .query(
      `SELECT id, from_version_no, to_version_no, mapping_json, unmapped_json, unmapped_policy,
              changes_json, affected_opportunities, applied_by, applied_at
         FROM segment_axis_remap
        WHERE analysis_id = ? AND to_version_id = ?
        ORDER BY applied_at DESC, id DESC
        LIMIT 1`,
    )
    .get(analysisId, toVersionId) as
    | {
        id: string;
        from_version_no: number;
        to_version_no: number;
        mapping_json: string;
        unmapped_json: string;
        unmapped_policy: string;
        changes_json: string;
        affected_opportunities: number;
        applied_by: string;
        applied_at: string;
      }
    | undefined;
  if (!row) return null;
  const parse = <T>(json: string, fallback: T): T => {
    try {
      return JSON.parse(json) as T;
    } catch {
      return fallback;
    }
  };
  return {
    remap_id: row.id,
    from_version_no: row.from_version_no,
    to_version_no: row.to_version_no,
    mapping: parse<SegmentAxisRemapRecord["mapping"]>(row.mapping_json, []),
    unmapped_codes: parse<string[]>(row.unmapped_json, []),
    unmapped_policy: row.unmapped_policy === "drop" ? "drop" : "none",
    changes: parse<SegmentAxisRemapRecord["changes"]>(row.changes_json, []),
    affected_opportunities: row.affected_opportunities,
    applied_by: row.applied_by,
    applied_at: row.applied_at,
  };
}
