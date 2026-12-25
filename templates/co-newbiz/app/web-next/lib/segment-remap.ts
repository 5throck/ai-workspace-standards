// 세그먼트 축 변경 도구 — **사람이** 옛 코드 → 새 코드 사상을 입력한다
// (design 2026-12-12-s1-consistency §6.4 "세그먼트 변경의 종류별 대응", §6.8 지연 ⑥).
//
// 이 모듈은 **순수**하다: DB도, 인증도, 시간도 모른다. 라우트가 저장된 참조를
// 읽어 `SegmentRemapTarget[]`으로 넘기고, 여기서 (1) 사상 입력을 두 축에 비추어
// 검증하고 (2) 어떤 행이 어떻게 움직이는지 계산하며 (3) 적용 후 결과가 새 축
// 안에 있는지 확인한다. 계산이 하나이므로 미리보기와 적용이 다른 수를 낼 수 없다
// (§5.5 규칙 2와 같은 이유).
//
// 지키는 경계(설계가 정한 것):
//  - **자동 사상은 없다.** 사상은 요청 본문으로만 들어오고, 여기서 지어내는 값은
//    하나도 없다. 매트릭스·셀 키·CAGR은 절대 건드리지 않는다 — 매트릭스는 그
//    버전의 것이고, 설계 §6.4는 "보정으로 축을 바꾸지 않는다"를 못박았다.
//  - **옛 코드는 `from` 축에, 새 코드는 `to` 축에 있어야 한다.** 두 축에 비추어
//    유도되지 않는 입력은 거부한다. 한 옛 코드를 두 번 사상하는 것(분할)도
//    거부한다 — 코드 하나가 둘이 되는 일은 기계가 정할 수 없고, 정하면 조용히
//    틀린 수치가 된다. 분할은 사람이 편집기에서 그 행을 다시 고르는 일이다.
//  - **매핑되지 않은 옛 코드를 조용히 버리지 않는다.** 정책(`unmapped_policy:
//    "drop"`)을 명시하지 않으면 미해결 목록으로 돌려주고 적용을 막는다.
//  - **동결 JSON 열은 다시 쓰지 않는다**(ADR-0181 조건부 동결). 그 열에서만
//    읽히는 참조는 `legacy`로 보고하고, 낡은 코드가 있으면 적용을 막는다.
import { checkSegmentReferences } from "./market-sizing.ts";

/** 저장된 세그먼트 참조의 자리 — 이름은 design §6.4 표의 열 이름 그대로다. */
export const SEGMENT_REMAP_FIELDS = {
  targetScope: "target_scope_segment.code",
  entryMarketStep: "entry_market_step.segment_tags_json",
} as const;

export type SegmentRemapField = (typeof SEGMENT_REMAP_FIELDS)[keyof typeof SEGMENT_REMAP_FIELDS];

export interface SegmentAxisCode {
  code: string;
  label: string;
}

export interface SegmentRemapPair {
  from: string;
  to: string;
}

export interface SegmentRemapRejection {
  /** 안정된 기계용 **사유** — 봉투 코드는 `invalid_request` 하나이고, 어느 검사가
   *  걸렸는지는 `details.reason`이 말한다(사용자 문구는 카탈로그가 만든다). */
  reason: string;
  message: string;
  details: Record<string, unknown>;
}

export type SegmentRemapValidation =
  | { ok: true; mapping: SegmentRemapPair[] }
  | { ok: false; rejection: SegmentRemapRejection };

/**
 * 사상 입력을 두 축에 비추어 검증한다 (design §6.4 분할·병합 행의 "사람이 입력").
 *
 * 입력은 `[{from, to}, …]` **배열**이다 — 객체가 아닌 이유: JSON 객체의 중복 키는
 * 파서가 조용히 접어 버리므로 "한 옛 코드를 두 번 사상"을 잡을 수 없다. 배열은
 * 같은 `from`이 두 번 오면 그대로 보이고, 여기서 거부한다.
 */
export function validateSegmentRemapMapping(
  input: unknown,
  fromAxis: readonly SegmentAxisCode[],
  toAxis: readonly SegmentAxisCode[],
): SegmentRemapValidation {
  if (!Array.isArray(input)) {
    return {
      ok: false,
      rejection: {
        reason: "invalid_mapping",
        message: "mapping must be an array of {from, to} pairs.",
        details: {},
      },
    };
  }
  const fromSet = new Set(fromAxis.map((s) => s.code));
  const toSet = new Set(toAxis.map((s) => s.code));
  const mapping: SegmentRemapPair[] = [];
  const seenFrom = new Set<string>();
  for (const [i, raw] of input.entries()) {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      return {
        ok: false,
        rejection: {
          reason: "invalid_mapping",
          message: `mapping[${i}] must be an object with string from and to.`,
          details: { index: i },
        },
      };
    }
    const row = raw as Record<string, unknown>;
    const from = typeof row.from === "string" ? row.from.trim() : "";
    const to = typeof row.to === "string" ? row.to.trim() : "";
    if (!from || !to) {
      return {
        ok: false,
        rejection: {
          reason: "invalid_mapping",
          message: `mapping[${i}] must carry a non-empty from and to segment code.`,
          details: { index: i },
        },
      };
    }
    if (seenFrom.has(from)) {
      // 분할(1 → 2)이 이 모양으로 들어온다. 한 옛 코드가 어느 새 코드가 되는지는
      // 기계가 정할 수 없다 — 사람이 그 행을 편집기에서 다시 고른다.
      return {
        ok: false,
        rejection: {
          reason: "duplicate_from_code",
          message:
            `Old segment code "${from}" is mapped more than once. A code that becomes two codes is a split, ` +
            "and a split cannot be expressed as a code→code map — re-select the affected rows in the editor.",
          details: { segment_code: from, from_axis: [...fromSet], to_axis: [...toSet] },
        },
      };
    }
    if (!fromSet.has(from)) {
      return {
        ok: false,
        rejection: {
          reason: "unknown_from_code",
          message: `Old segment code "${from}" is not on the from version's axis (${[...fromSet].join(", ")}).`,
          details: { segment_code: from, from_axis: [...fromSet] },
        },
      };
    }
    if (!toSet.has(to)) {
      return {
        ok: false,
        rejection: {
          reason: "unknown_to_code",
          message: `New segment code "${to}" is not on the to version's axis (${[...toSet].join(", ")}).`,
          details: { segment_code: to, to_axis: [...toSet] },
        },
      };
    }
    seenFrom.add(from);
    mapping.push({ from, to });
  }
  if (mapping.length === 0) {
    return {
      ok: false,
      rejection: {
        reason: "invalid_mapping",
        message: "mapping must carry at least one {from, to} pair.",
        details: {},
      },
    };
  }
  return { ok: true, mapping };
}

/** 한 기회의 저장된 참조. `scope_codes`/`steps`는 다시 쓸 수 있는 곳(0151 FK
 *  테이블), `legacy`는 동결 JSON 열에서만 읽히는 곳이다. */
export interface SegmentRemapTarget {
  opportunity_id: string;
  opportunity_name: string;
  scope_codes: string[];
  steps: Array<{ step_index: number; codes: string[] }>;
  legacy: Array<{ field: SegmentRemapField; codes: string[] }>;
}

export interface SegmentRemapMoveRow {
  opportunity_id: string;
  opportunity_name: string;
  field: SegmentRemapField;
  /** `target_scope_segment.position` 또는 `entry_market_step.seq` */
  position: number;
  from: string;
  to: string | null;
  action: "map" | "drop";
}

export interface SegmentRemapUnmappedRow {
  opportunity_id: string;
  opportunity_name: string;
  field: SegmentRemapField;
  position: number;
  code: string;
}

export interface SegmentRemapLegacyRow {
  opportunity_id: string;
  opportunity_name: string;
  field: SegmentRemapField;
  code: string;
}

export interface SegmentRemapAfterState {
  opportunity_id: string;
  scope_codes: string[];
  steps: Array<{ step_index: number; codes: string[] }>;
}

export interface SegmentRemapPlan {
  /** 옮겨지거나(버려지는) 행 — 적용이 실제로 쓰는 목록. */
  rows: SegmentRemapMoveRow[];
  /** 매핑이 없어 해소되지 않은 행(정책 `drop`이면 여기 남지 않고 `rows`의 drop이 된다). */
  unmapped: SegmentRemapUnmappedRow[];
  /** 매핑이 없는 옛 코드 전부(정책과 무관하게 보고 — 기록과 400 본문이 쓴다). */
  unmapped_codes: string[];
  /** 정책 `drop`으로 실제로 버려지는 코드. */
  dropped_codes: string[];
  /** 동결 JSON 열에서만 읽히는 낡은 참조 — 다시 쓸 수 없으므로 적용을 막는다. */
  legacy: SegmentRemapLegacyRow[];
  /** 이미 새 축 위에 있어 손대지 않은 코드 수(행 단위가 아니라 코드 단위). */
  unchanged: number;
  /** 저장된 낡은 참조와 한 번도 만나지 않은 사상 키(해롭지 않지만 화면이 알린다). */
  unused_from: string[];
  affected: Array<{ opportunity_id: string; opportunity_name: string; rows: number }>;
  after: SegmentRemapAfterState[];
  /** 적용 후에도 새 축 밖인 코드 — 0이어야 한다(§6.4 (나) 술어 그대로). */
  violations: Array<{ opportunity_id: string; code: string; detail: string }>;
  can_apply: boolean;
}

function dedupe(codes: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of codes) {
    if (seen.has(c)) continue;
    seen.add(c);
    out.push(c);
  }
  return out;
}

/**
 * 미리보기와 적용이 **같은** 계산을 쓴다. 부작용은 없다 — 이 함수는 DB를 모른다.
 *
 * `dropUnmapped`가 false면 매핑 없는 옛 코드는 `unmapped`로 남고 결과에 그대로
 * 남는다(적용 후 위반으로 잡혀 `can_apply`가 false가 된다). true면 그 코드가
 * 저장된 참조에서 제거되고 `rows`에 `action: "drop"`으로 실린다 — 조용히 버리는
 * 경로는 없다.
 */
export function planSegmentRemap(
  targets: readonly SegmentRemapTarget[],
  mapping: readonly SegmentRemapPair[],
  toAxis: readonly SegmentAxisCode[],
  options: { dropUnmapped: boolean },
): SegmentRemapPlan {
  const toSet = new Set(toAxis.map((s) => s.code));
  const byFrom = new Map(mapping.map((p) => [p.from, p.to]));
  const rows: SegmentRemapMoveRow[] = [];
  const unmapped: SegmentRemapUnmappedRow[] = [];
  const legacy: SegmentRemapLegacyRow[] = [];
  const unmappedCodes = new Set<string>();
  const usedFrom = new Set<string>();
  const affectedCounts = new Map<string, number>();
  const names = new Map<string, string>();
  const after: SegmentRemapAfterState[] = [];
  let unchanged = 0;

  const bump = (oppId: string) => affectedCounts.set(oppId, (affectedCounts.get(oppId) ?? 0) + 1);

  for (const target of targets) {
    names.set(target.opportunity_id, target.opportunity_name);

    const applyList = (
      codes: readonly string[],
      field: SegmentRemapField,
      positionOf: (index: number) => number,
    ): string[] => {
      const out: string[] = [];
      for (const [index, code] of codes.entries()) {
        const position = positionOf(index);
        // The person's explicit statement wins over the default. A code that is
        // ALREADY on the new axis is normally left alone (nothing to fix), but an
        // explicit mapping still applies — that is how a merge of two surviving
        // axis codes (a and b → a) is expressed. An identity mapping (a → a) is
        // not a move and writes nothing.
        const to = byFrom.get(code);
        if (to !== undefined && to === code) {
          unchanged += 1;
          out.push(code);
          continue;
        }
        if (to !== undefined) {
          usedFrom.add(code);
          out.push(to);
          rows.push({
            opportunity_id: target.opportunity_id,
            opportunity_name: target.opportunity_name,
            field,
            position,
            from: code,
            to,
            action: "map",
          });
          bump(target.opportunity_id);
          continue;
        }
        if (toSet.has(code)) {
          unchanged += 1;
          out.push(code);
          continue;
        }
        unmappedCodes.add(code);
        if (options.dropUnmapped) {
          rows.push({
            opportunity_id: target.opportunity_id,
            opportunity_name: target.opportunity_name,
            field,
            position,
            from: code,
            to: null,
            action: "drop",
          });
          bump(target.opportunity_id);
          continue; // 버린다 — 결과 목록에 넣지 않는다
        }
        unmapped.push({
          opportunity_id: target.opportunity_id,
          opportunity_name: target.opportunity_name,
          field,
          position,
          code,
        });
        out.push(code); // 해소되지 않았으므로 그대로 남는다(위반으로 잡힌다)
      }
      // 병합(2 → 1)은 같은 코드를 두 번 만들 수 있다 — 저장 참조는 집합이므로
      // 첫 자리만 남긴다(순서 보존).
      return dedupe(out);
    };

    const scopeAfter = applyList(target.scope_codes, SEGMENT_REMAP_FIELDS.targetScope, (i) => i);
    const stepAfter = target.steps.map((step) => ({
      step_index: step.step_index,
      codes: applyList(step.codes, SEGMENT_REMAP_FIELDS.entryMarketStep, () => step.step_index),
    }));
    after.push({ opportunity_id: target.opportunity_id, scope_codes: scopeAfter, steps: stepAfter });

    // 동결 JSON 열 — 읽되 다시 쓰지 않는다. 낡은 코드가 있으면 사람이 그 화면에서
    // 한 번 저장해 참조를 FK 테이블로 옮겨야 한다(그 저장은 #1149 게이트를 탄다).
    for (const frozen of target.legacy) {
      for (const code of frozen.codes) {
        if (toSet.has(code)) continue;
        legacy.push({
          opportunity_id: target.opportunity_id,
          opportunity_name: target.opportunity_name,
          field: frozen.field,
          code,
        });
      }
    }
  }

  const violations: SegmentRemapPlan["violations"] = [];
  for (const state of after) {
    const flat = [...state.scope_codes, ...state.steps.flatMap((s) => s.codes)];
    for (const v of checkSegmentReferences(flat, toAxis)) {
      violations.push({ opportunity_id: state.opportunity_id, code: v.code, detail: v.detail });
    }
  }

  const affected = [...affectedCounts.entries()]
    .map(([opportunity_id, count]) => ({
      opportunity_id,
      opportunity_name: names.get(opportunity_id) ?? opportunity_id,
      rows: count,
    }))
    .sort((a, b) => (a.opportunity_name < b.opportunity_name ? -1 : 1));

  const unusedFrom = mapping.map((p) => p.from).filter((from) => !usedFrom.has(from));

  return {
    rows,
    unmapped,
    unmapped_codes: [...unmappedCodes],
    dropped_codes: options.dropUnmapped ? [...unmappedCodes] : [],
    legacy,
    unchanged,
    unused_from: unusedFrom,
    affected,
    after,
    violations,
    can_apply: rows.length > 0 && unmapped.length === 0 && legacy.length === 0 && violations.length === 0,
  };
}
