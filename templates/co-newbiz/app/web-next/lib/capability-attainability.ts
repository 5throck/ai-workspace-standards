// 필요 역량 달성 가능성 판정 (ADR-0168; edit surface moved to S5 by ADR-0171, 2026-10-14) — S3 레지스터
// (opportunity.capability_gap_json)에 행별 판정을 얹는 순수 로직과 저장 헬퍼. S8은 읽기 전용 요약.
// 판정자는 사람이다(AI는 초안만, 슬라이스 3). 수치는 사업성 모델에 자동 반영하지 않는다.
import type { Database } from "bun:sqlite";
import { appendAudit } from "../../../db/lib/access-control.ts";
import { catalogText } from "./localization/prose.ts";
import {
  carryOverAttainability,
  emptyAttainability,
  parseGapRegister,
  NARRATIVE_CAP,
  parseRemovedCapabilities,
  summarizeGap,
  JUDGEMENT_CATEGORIES,
  type AttainabilityGrade,
  type AttainabilityHistoryEntry,
  type CapabilityAttainability,
  type CapabilityGapRow,
  type GapResolution,
  type JudgementCategory,
  type RemovedCapability,
} from "./capability-gap.ts";
import { capabilityRowHash, isStale, s3Changes, s3SnapshotOf, type S3Change } from "./capability-linkage.ts";
import { persistGapRegister } from "./capability-register-write.ts";
import { milestoneCandidateOf, milestoneCandidateView, type MilestoneCandidateView } from "./capability-cost-lines.ts";

const ca = (locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string =>
  catalogText(locale ?? "ko", `components.capabilityAttainability.${suffix}`, params);

export const ATTAINABILITY_BANNER_TEXT = ca("ko", "banner.unconfirmed");
export const ATTAINABILITY_EMPTY_BANNER_TEXT = ca("ko", "banner.empty");

export function gradeOfRow(row: CapabilityGapRow): AttainabilityGrade | null {
  return row.attainability?.grade ?? null;
}

export interface AttainabilitySummary {
  total: number;
  /** 보유 판정(S3) 건수: 충족/부분/미보유/미판정. */
  held: { leading: number; average: number; partial: number; none: number; unevaluated: number };
  /** 달성 가능성 판정 건수. */
  grades: { high: number; medium: number; low: number; unjudged: number };
  /** 사람이 확정한 판정 수 / 판정은 있으나 확정 전인 수. */
  confirmed: number;
  awaitingConfirmation: number;
  /** Rows whose S3 content changed after the judgement (ADR-0170); counted as unjudged. */
  stale: number;
  banner: boolean;
  bannerReasons: Array<"empty" | "unevaluated" | "unjudged" | "low" | "stale">;
  bannerText: string | null;
}

export function attainabilitySummary(rows: CapabilityGapRow[], locale = "ko"): AttainabilitySummary {
  const gap = summarizeGap(rows);
  const grades = { high: 0, medium: 0, low: 0, unjudged: 0 };
  let confirmed = 0;
  let awaiting = 0;
  let stale = 0;
  for (const r of rows) {
    if (isStale(r)) {
      // ADR-0170: an S3 change after the judgement makes it unjudged until a person re-judges.
      stale += 1;
      grades.unjudged += 1;
      continue;
    }
    const g = gradeOfRow(r);
    if (g) grades[g] += 1;
    else grades.unjudged += 1;
    if (g) {
      if (r.attainability?.confirmedAt) confirmed += 1;
      else awaiting += 1;
    }
  }
  const reasons: AttainabilitySummary["bannerReasons"] = [];
  if (rows.length === 0) reasons.push("empty");
  else {
    if (gap.evaluated === 0) reasons.push("unevaluated");
    if (grades.unjudged - stale > 0) reasons.push("unjudged");
    if (stale > 0) reasons.push("stale");
    if (grades.low > 0) reasons.push("low");
  }
  return {
    total: rows.length,
    held: {
      leading: gap.leading,
      average: gap.average,
      partial: gap.partial,
      none: gap.none,
      unevaluated: gap.unevaluated,
    },
    grades,
    confirmed,
    awaitingConfirmation: awaiting,
    stale,
    banner: reasons.length > 0,
    bannerReasons: reasons,
    bannerText:
      reasons.length === 0
        ? null
        : rows.length === 0 || reasons.includes("empty") || reasons.includes("unevaluated")
          ? ca(locale, "banner.empty")
          : ca(locale, "banner.unconfirmed"),
  };
}

export interface AttainabilityRowView {
  id: string;
  capability: string;
  held_status: CapabilityGapRow["held"]["status"];
  required_level: string;
  current_level: string;
  necessity: CapabilityGapRow["necessity"];
  necessity_scope_note: string;
  resolution: GapResolution | null;
  /** 기대 수준 (ADR-0172 D6): narrative, judgement-owned (S5). */
  expected_level: string;
  /** 분류 (ADR-0173 amendment 2026-10-15): judgement-owned; null = 미입력. */
  category: JudgementCategory | null;
  /** 2026-10-18 decider ask — 집행 주기 (연동 투자비 항목이 수동 항목과 같은 어휘 사용); null = 일시불 취급. */
  period: "monthly" | "quarterly" | "yearly" | "lumpsum" | null;
  /** S5 free-text 비고 (not S3-hashed, not a judgement field). */
  note: string;
  closing_cost_krw_m: number | null;
  months_to_attain: number | null;
  grade: AttainabilityGrade | null;
  grade_label: string;
  rationale: string;
  evidence: string[];
  drafted_by: "human" | "ai" | null;
  confirmed_by: string | null;
  confirmed_at: string | null;
  // S3-owned held judgement, read-only here (ADR-0170 / decider 2026-10-14)
  required_note: string;
  held_holders: string[];
  held_evidence: string;
  // ADR-0170 linkage (read-only)
  stale: boolean;
  stale_since: string | null;
  basis_hash: string | null;
  /** Current S3 row hash (send back as `s3Hash` when saving, so a concurrent S3 edit is detected). */
  s3_hash: string;
  /** What changed in S3 since the judgement (old to new). */
  s3_changes: S3Change[];
  /** Latest superseded judgement, or null. */
  prior: AttainabilityHistoryEntry | null;
  history_count: number;
  /** ADR-0173 slice 1: post-management milestone candidate (server-derived; null without a period). */
  milestone_candidate: MilestoneCandidateView | null;
  /** Brown Field S7 only (ADR-0171): which half of the basis moved. Absent on Green Field rows. */
  stale_reasons?: Array<"s3" | "eval">;
}

export function rowView(r: CapabilityGapRow, locale = "ko"): AttainabilityRowView {
  const a = r.attainability;
  const stale = isStale(r);
  // A stale judgement keeps its prior values visible (pre-filled) but is neither confirmed nor counted as a grade.
  const g = a?.grade ?? null;
  return {
    id: r.id,
    capability: r.capability,
    held_status: r.held.status,
    required_level: r.requiredLevel,
    current_level: r.currentLevel,
    necessity: r.necessity,
    necessity_scope_note: r.necessityScopeNote,
    resolution: r.resolution,
    expected_level: a?.expectedLevel ?? "",
    category: a?.category ?? null,
    period: a?.spendPeriod ?? null,
    note: r.note,
    closing_cost_krw_m: a?.closingCostKrwM ?? null,
    months_to_attain: a?.monthsToAttain ?? null,
    grade: g,
    grade_label: g ? catalogText(locale, `components.capabilityGap.grade.${g}`) : ca(locale, "gradeUnjudged"),
    rationale: a?.rationale ?? "",
    evidence: a?.evidence ?? [],
    drafted_by: a?.draftedBy ?? null,
    confirmed_by: stale ? null : (a?.confirmedBy ?? null),
    confirmed_at: stale ? null : (a?.confirmedAt ?? null),
    required_note: r.requiredNote ?? "",
    held_holders: r.held.holders,
    held_evidence: r.held.evidence,
    stale,
    stale_since: stale ? (a?.staleSince ?? null) : null,
    basis_hash: a?.basisHash ?? null,
    s3_hash: capabilityRowHash(r),
    s3_changes: stale ? s3Changes(r, locale) : [],
    prior: a?.history?.[a.history.length - 1] ?? null,
    history_count: a?.history?.length ?? 0,
    milestone_candidate: milestoneCandidateView(r),
  };
}

export function buildAttainabilityView(
  opportunityId: string | null,
  rows: CapabilityGapRow[],
  updatedAt: string | null,
  removed: RemovedCapability[] = [],
  locale = "ko",
) {
  return {
    opportunity_id: opportunityId,
    stored: updatedAt !== null,
    updated_at: updatedAt,
    rows: rows.map((r) => rowView(r, locale)),
    summary: attainabilitySummary(rows, locale),
    removed_capabilities: removed,
  };
}

// ── Save / confirm ─────────────────────────────────────────────────────────

export interface AttainabilityPatch {
  id: string;
  /**
   * Concurrency token, NOT an S3 value: the S3 row hash the client's page was showing
   * (AttainabilityRowView.s3_hash). If S3 changed since, the judgement is stamped on the
   * hash the person actually saw, so the row stays stale and must be re-judged.
   */
  s3Hash?: unknown;
  resolution?: unknown;
  /** 기대 수준 narrative (<= NARRATIVE_CAP). */
  expectedLevel?: unknown;
  /** 분류 (ADR-0173 amendment 2026-10-15): labor|opex|capex; null/"" = unset. */
  category?: unknown;
  /** 2026-10-18 decider ask — 집행 주기: monthly|quarterly|yearly|lumpsum. */
  spendPeriod?: unknown;
  closingCostKrwM?: unknown;
  monthsToAttain?: unknown;
  grade?: unknown;
  rationale?: unknown;
  evidence?: unknown;
}

export type AttainabilityError =
  | { code: "invalid_request"; message: string }
  | { code: "unknown_row"; message: string }
  | { code: "invalid_level"; message: string }
  | { code: "invalid_cost"; message: string }
  | { code: "text_too_long"; message: string }
  | { code: "expected_level_required"; message: string }
  | { code: "category_required"; message: string }
  | { code: "rationale_required"; message: string }
  | { code: "nothing_to_confirm"; message: string }
  | { code: "s3_owned_field"; message: string }
  | { code: "stale_requires_rejudge"; message: string };

/** S3-owned fields (ADR-0170 D2, ADR-0172 D4): the judgement writers (S5) may not write them; edit in S3. */
export const S3_OWNED_PATCH_FIELDS = [
  "capability",
  "requiredNote",
  "necessity",
  "necessityScopeNote",
  "held",
  "requiredLevel",
  "currentLevel",
  "source",
  "note",
] as const;

const RESOLUTIONS = ["build", "partner", "hire", "invest"];
const GRADE_KEYS = ["high", "medium", "low"];

const numOrNull = (v: unknown): number | null | "bad" => {
  if (v === null || v === "") return null;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : "bad";
};

/** 행 패치를 검증해 적용한다. 판정 내용이 바뀐 행은 확정이 풀린다. */
export function applyAttainabilityPatches(
  rows: CapabilityGapRow[],
  patches: unknown,
  actor: { userId: string; human: boolean },
): { ok: true; rows: CapabilityGapRow[]; changedIds: string[] } | { ok: false; error: AttainabilityError } {
  if (!Array.isArray(patches) || patches.length === 0)
    return {
      ok: false,
      error: { code: "invalid_request", message: "rows (array of per-row judgements) is required." },
    };
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<string, CapabilityGapRow>();
  for (const raw of patches as Array<Record<string, unknown>>) {
    const id = typeof raw?.id === "string" ? raw.id : "";
    const base = out.get(id) ?? byId.get(id);
    if (!id || !base)
      return {
        ok: false,
        error: { code: "unknown_row", message: `Row not found in the register: ${id || "(no id)"}` },
      };
    const owned = S3_OWNED_PATCH_FIELDS.find((f) => f in raw);
    if (owned) {
      return {
        ok: false,
        error: {
          code: "s3_owned_field",
          message: `${owned} is owned by S3 and cannot be changed in the S5 judgement screen — edit it in S3.`,
        },
      };
    }
    if ("s3Hash" in raw && raw.s3Hash !== null && typeof raw.s3Hash !== "string") {
      return { ok: false, error: { code: "invalid_request", message: "s3Hash must be a string." } };
    }
    let next: CapabilityGapRow = { ...base };
    if ("resolution" in raw) {
      if (raw.resolution !== null && raw.resolution !== "" && !RESOLUTIONS.includes(raw.resolution as string)) {
        return {
          ok: false,
          error: { code: "invalid_request", message: "resolution must be build | partner | hire | invest or null." },
        };
      }
      next.resolution = raw.resolution ? (raw.resolution as GapResolution) : null;
    }
    const prevA: CapabilityAttainability = base.attainability ?? emptyAttainability();
    const a: CapabilityAttainability = { ...prevA };
    if ("expectedLevel" in raw) {
      if (raw.expectedLevel !== null && typeof raw.expectedLevel !== "string")
        return { ok: false, error: { code: "invalid_request", message: "expectedLevel must be a string." } };
      const v = typeof raw.expectedLevel === "string" ? raw.expectedLevel.trim() : "";
      if (v.length > NARRATIVE_CAP)
        return {
          ok: false,
          error: {
            code: "text_too_long",
            message: `${base.capability}: expected level must be at most ${NARRATIVE_CAP} characters.`,
          },
        };
      if (v) a.expectedLevel = v;
      else delete a.expectedLevel;
    }
    if ("category" in raw) {
      if (
        raw.category !== null &&
        raw.category !== "" &&
        !JUDGEMENT_CATEGORIES.includes(raw.category as JudgementCategory)
      ) {
        return {
          ok: false,
          error: { code: "invalid_request", message: "category must be labor | opex | capex or null (not set)." },
        };
      }
      const cat = raw.category ? (raw.category as JudgementCategory) : undefined;
      if (cat) a.category = cat;
      else delete a.category;
    }
    if ("spendPeriod" in raw) {
      const SP = ["monthly", "quarterly", "yearly", "lumpsum"];
      if (raw.spendPeriod !== null && raw.spendPeriod !== "" && !SP.includes(raw.spendPeriod as string)) {
        return {
          ok: false,
          error: {
            code: "invalid_request",
            message: "spendPeriod must be monthly | quarterly | yearly | lumpsum or null (not set).",
          },
        };
      }
      const sp = raw.spendPeriod ? (raw.spendPeriod as "monthly" | "quarterly" | "yearly" | "lumpsum") : undefined;
      if (sp) a.spendPeriod = sp;
      else delete a.spendPeriod;
    }
    if ("closingCostKrwM" in raw) {
      const n = numOrNull(raw.closingCostKrwM);
      if (n === "bad")
        return {
          ok: false,
          error: { code: "invalid_cost", message: "Closing cost (million KRW) must be a number >= 0." },
        };
      a.closingCostKrwM = n;
    }
    if ("monthsToAttain" in raw) {
      const n = numOrNull(raw.monthsToAttain);
      if (n === "bad")
        return { ok: false, error: { code: "invalid_cost", message: "Duration (months) must be a number >= 0." } };
      a.monthsToAttain = n;
    }
    if ("grade" in raw) {
      if (raw.grade !== null && raw.grade !== "" && !GRADE_KEYS.includes(raw.grade as string)) {
        return {
          ok: false,
          error: { code: "invalid_request", message: "grade must be high | medium | low or null (unjudged)." },
        };
      }
      a.grade = raw.grade ? (raw.grade as AttainabilityGrade) : null;
    }
    if ("rationale" in raw) {
      if (typeof raw.rationale !== "string")
        return { ok: false, error: { code: "invalid_request", message: "rationale must be a string." } };
      a.rationale = raw.rationale.trim().slice(0, 600);
    }
    if ("evidence" in raw) {
      if (!Array.isArray(raw.evidence))
        return { ok: false, error: { code: "invalid_request", message: "evidence must be an array of strings." } };
      a.evidence = raw.evidence
        .map((x) =>
          String(x ?? "")
            .trim()
            .slice(0, 300),
        )
        .filter(Boolean)
        .slice(0, 8);
    }
    if ((a.grade === "high" || a.grade === "low") && !a.rationale) {
      return {
        ok: false,
        error: {
          code: "rationale_required",
          message: `${base.capability}: high or low attainability requires a rationale.`,
        },
      };
    }
    // A fresh save on a stale row IS the re-judgement, even if the values stay the same.
    const changed =
      JSON.stringify({ ...prevA, confirmedBy: null, confirmedAt: null, draftedBy: null }) !==
        JSON.stringify({ ...a, confirmedBy: null, confirmedAt: null, draftedBy: null }) ||
      next.resolution !== base.resolution ||
      isStale(base);
    if (changed) {
      a.draftedBy = actor.human ? "human" : "ai";
      a.confirmedBy = null;
      a.confirmedAt = null;
      // Server-side stamp of the S3 basis this judgement is made on (a client-sent basisHash is never read).
      const current = capabilityRowHash(next);
      const seen =
        typeof raw.s3Hash === "string" && raw.s3Hash.trim() !== "" ? raw.s3Hash.trim().slice(0, 40) : current;
      a.basisHash = seen;
      // The snapshot describes the basis; when the page was outdated we do not know those
      // values, so the previously stored snapshot (if any) is kept rather than the new S3 values.
      if (seen === current) a.s3Snapshot = s3SnapshotOf(next);
      delete a.staleSince;
    }
    // ADR-0173: the milestone candidate follows the judgement and is derived here, never taken from the client.
    const candidate = milestoneCandidateOf({ ...next, attainability: a });
    if (candidate) a.milestoneCandidate = candidate;
    else delete a.milestoneCandidate;
    const hasContent =
      !!a.expectedLevel ||
      a.grade !== null ||
      a.closingCostKrwM !== null ||
      a.monthsToAttain !== null ||
      a.rationale !== "" ||
      a.evidence.length > 0 ||
      !!a.category ||
      (a.history?.length ?? 0) > 0;
    if (hasContent) next = { ...next, attainability: a };
    else {
      const { attainability: _x, ...rest } = next;
      next = rest;
    }
    if (changed) out.set(id, next);
  }
  const merged = rows.map((r) => out.get(r.id) ?? r);
  return { ok: true, rows: merged, changedIds: [...out.keys()] };
}

/** 사람 확정: 판정이 있고 아직 확정 전인(또는 지정한) 행을 확정한다. */
export function confirmAttainability(
  rows: CapabilityGapRow[],
  rowIds: string[] | null,
  userId: string,
  at: string,
): { ok: true; rows: CapabilityGapRow[]; confirmedIds: string[] } | { ok: false; error: AttainabilityError } {
  const known = new Set(rows.map((r) => r.id));
  if (rowIds) {
    const bad = rowIds.find((x) => !known.has(x));
    if (bad !== undefined)
      return { ok: false, error: { code: "unknown_row", message: `Row not found in the register: ${bad}` } };
  }
  // ADR-0170: a judgement made on an outdated S3 basis cannot be confirmed; it needs a fresh save first.
  const staleTargets = rows.filter((r) => isStale(r) && (!rowIds || rowIds.includes(r.id)));
  const explicitStale = rowIds ? staleTargets : [];
  if (explicitStale.length > 0) {
    return {
      ok: false,
      error: {
        code: "stale_requires_rejudge",
        message: `Rows whose S3 content changed can be confirmed only after re-judging (saving): ${explicitStale.map((r) => r.capability).join(", ")}`,
      },
    };
  }
  // ADR-0172 OD-7: a judgement with a 해소 방식 needs a 기대 수준 to be confirmed (record completeness, not a gate block).
  const missingExpected = rows.filter((r) => {
    if (rowIds && !rowIds.includes(r.id)) return false;
    const a = r.attainability;
    if (!a || a.grade === null || a.confirmedAt || isStale(r)) return false;
    return !!r.resolution && !(a.expectedLevel ?? "").trim();
  });
  if (missingExpected.length > 0) {
    return {
      ok: false,
      error: {
        code: "expected_level_required",
        message: `Rows with a resolution require an expected level before confirmation: ${missingExpected.map((r) => r.capability).join(", ")}`,
      },
    };
  }
  // ADR-0173 amendment 2026-10-15 (decider): a judgement with a 해소 비용 needs a 분류 to be
  // confirmed (record completeness, same style as 기대 수준) — the derived investment line's
  // category is an input, not a guess.
  const missingCategory = rows.filter((r) => {
    if (rowIds && !rowIds.includes(r.id)) return false;
    const a = r.attainability;
    if (!a || a.grade === null || a.confirmedAt || isStale(r)) return false;
    return (a.closingCostKrwM ?? 0) > 0 && !a.category;
  });
  if (missingCategory.length > 0) {
    return {
      ok: false,
      error: {
        code: "category_required",
        message: `Rows with a closing cost require a category (labor, opex, capex) before confirmation: ${missingCategory.map((r) => r.capability).join(", ")}`,
      },
    };
  }
  const confirmed: string[] = [];
  const next = rows.map((r) => {
    const a = r.attainability;
    if (!a || a.grade === null || a.confirmedAt) return r;
    if (rowIds && !rowIds.includes(r.id)) return r;
    if (isStale(r)) return r;
    confirmed.push(r.id);
    // Legacy judgements get their basis stamped on confirmation.
    return {
      ...r,
      attainability: {
        ...a,
        confirmedBy: userId,
        confirmedAt: at,
        basisHash: a.basisHash && !a.basisHash.startsWith("v1:") ? a.basisHash : capabilityRowHash(r),
        s3Snapshot: a.basisHash && !a.basisHash.startsWith("v1:") ? (a.s3Snapshot ?? s3SnapshotOf(r)) : s3SnapshotOf(r),
      },
    };
  });
  if (confirmed.length === 0 && staleTargets.length > 0) {
    return {
      ok: false,
      error: {
        code: "stale_requires_rejudge",
        message: "Rows whose S3 content changed can be confirmed only after re-judging (saving).",
      },
    };
  }
  if (confirmed.length === 0)
    return {
      ok: false,
      error: {
        code: "nothing_to_confirm",
        message: "No judgements to confirm — only rows with an attainability judgement can be confirmed.",
      },
    };
  return { ok: true, rows: next, confirmedIds: confirmed };
}

export function sourceOpportunityOf(db: Database, projectId: string): string | null {
  return (
    (
      db.query("SELECT source_opportunity_id AS id FROM md_project WHERE id = ?").get(projectId) as {
        id: string | null;
      } | null
    )?.id ?? null
  );
}

/**
 * Stage that owns the judgement edit surface (ADR-0171): S5 for Green Field, S7 per target for
 * Brown Field (lib/brownfield-capability-judgement.ts). The S8 project routes are read-only for
 * both tracks: PUT/confirm return 410 moved with this `editAt`.
 */
export function editStageOf(db: Database, projectId: string): { track: string | null; editAt: "S5" | "S7" } {
  const track =
    (db.query("SELECT track FROM md_project WHERE id = ?").get(projectId) as { track: string | null } | null)?.track ??
    null;
  return { track, editAt: track === "brownfield" ? "S7" : "S5" };
}

export function readRegister(db: Database, opportunityId: string) {
  const row = db.query("SELECT capability_gap_json AS j FROM opportunity WHERE id = ?").get(opportunityId) as {
    j: string | null;
  } | null;
  if (!row) return null;
  return { json: row.j, ...parseGapRegister(row.j), removed: parseRemovedCapabilities(row.j) };
}

export function writeRegister(
  db: Database,
  opportunityId: string,
  rows: CapabilityGapRow[],
  audit: { actor: string; action: string; target: string; at: string },
): { rows: CapabilityGapRow[]; removed: RemovedCapability[] } {
  return db.transaction(() => {
    // ADR-0170: the shared wrapper also materialises any pending S3-change invalidation.
    const w = persistGapRegister(db, opportunityId, rows, audit.at, audit.actor);
    appendAudit(db, { actor: audit.actor, action: audit.action, target: audit.target, now: audit.at });
    return { rows: w.rows, removed: w.removed };
  })();
}

/**
 * Save drafts: read the CURRENT register, merge ONLY judgement-owned fields (resolution, expectedLevel and
 * attainability.*) onto it and write, all in one transaction. S3-owned values always come
 * from the stored register, never from the client, so an S3 edit made after the S8 page
 * loaded survives (no lost update).
 */
export function saveAttainability(
  db: Database,
  opportunityId: string,
  patches: unknown,
  actor: { userId: string; human: boolean },
  audit: { action: string; target: string; at: string },
):
  | { ok: true; rows: CapabilityGapRow[]; removed: RemovedCapability[]; changedIds: string[]; updatedAt: string | null }
  | { ok: false; error: AttainabilityError } {
  return db.transaction(() => {
    const reg = readRegister(db, opportunityId);
    if (!reg)
      return {
        ok: false as const,
        error: { code: "invalid_request" as const, message: "Source opportunity not found." },
      };
    const res = applyAttainabilityPatches(reg.rows, patches, actor);
    if (!res.ok) return res;
    if (res.changedIds.length === 0)
      return { ok: true as const, rows: reg.rows, removed: reg.removed, changedIds: [], updatedAt: reg.updatedAt };
    const w = writeRegister(db, opportunityId, res.rows, { actor: actor.userId, ...audit });
    return { ok: true as const, rows: w.rows, removed: w.removed, changedIds: res.changedIds, updatedAt: audit.at };
  })();
}

/** Confirm (human-only route): same read-merge-write discipline as saveAttainability. */
export function confirmAndWrite(
  db: Database,
  opportunityId: string,
  rowIds: string[] | null,
  userId: string,
  audit: { action: string; target: string; at: string },
):
  | { ok: true; rows: CapabilityGapRow[]; removed: RemovedCapability[]; confirmedIds: string[] }
  | { ok: false; error: AttainabilityError } {
  return db.transaction(() => {
    const reg = readRegister(db, opportunityId);
    if (!reg)
      return {
        ok: false as const,
        error: { code: "invalid_request" as const, message: "Source opportunity not found." },
      };
    const res = confirmAttainability(reg.rows, rowIds, userId, audit.at);
    if (!res.ok) return res;
    const w = writeRegister(db, opportunityId, res.rows, { actor: userId, ...audit });
    return { ok: true as const, rows: w.rows, removed: w.removed, confirmedIds: res.confirmedIds };
  })();
}

export { carryOverAttainability };
