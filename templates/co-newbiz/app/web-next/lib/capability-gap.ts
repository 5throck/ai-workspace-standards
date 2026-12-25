// S3 역량 갭 분석 공용 로직 — 시장 요구사항(필요 역량)을 그룹/계열사 보유
// 역량과 대조한 갭 레지스터의 타입·정규화·요약. 레지스터 본체는
// opportunity.capability_gap_json(마이그레이션 0098)에 저장된다.
import type { Database } from "bun:sqlite";
import { formatPct } from "./format.ts";
import { catalogText } from "./localization/prose.ts";

function cg(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.capabilityGap.${suffix}`, params);
}
//
// 보유 판정의 근거는 그룹/계열사 프로필(company_profile_version strengths·
// industryExposure)뿐이다 — 내부(자사 단독) 역량 평가는 후속 보강 사항이며,
// 모든 표면에 그 한계를 안내 문구로 명시한다(2026-09-14 사용자 요구).
// 해소 어휘(build/partner/hire/invest)는 S5 capability_gaps_json(0056)과 동일
// 어휘를 써서 S5로의 승계를 가능하게 한다.

// 보유 판정 (ADR-0172): industry-relative category. Legacy stored keys met/unmet are
// read-mapped (see mapLegacyHeldStatus) and rewritten only when a person saves the row.
export type GapHeldStatus = "leading" | "average" | "partial" | "none" | "unevaluated";
export type GapNecessity = "essential" | "partial_essential" | "optional" | "";
export type LegacyHeldStatus = "met" | "unmet";
export type GapResolution = "build" | "partner" | "hire" | "invest";
export type GapSource = "s2_sketch" | "s1_factors" | "synergy_area" | "manual";

/**
 * ADR-0173 amendment 2026-10-15 (decider): 분류 (labor|opex|capex) is a FIRST-CLASS judgement
 * field owned by S5 — selected in the judgement dialog (default preselect from the 해소 방식)
 * and NOT part of the S3 row hash, like every other judgement-owned field.
 */
export type JudgementCategory = "labor" | "opex" | "capex";
export const JUDGEMENT_CATEGORIES: readonly JudgementCategory[] = ["labor", "opex", "capex"];

export interface CapabilityGapRow {
  id: string;
  capability: string;
  source: GapSource;
  requiredNote: string;
  /** 필요도 (ADR-0172). "" = 미정. */
  necessity: GapNecessity;
  /** 필수 범위 — only meaningful for partial_essential (<=120 chars). */
  necessityScopeNote: string;
  held: {
    status: GapHeldStatus;
    holders: string[];
    evidence: string;
    /** Set while the stored key was legacy met/unmet and no person has re-saved the 보유 판정. */
    legacyStatus?: LegacyHeldStatus;
    /** True while a legacy `met` (read as average) awaits re-assessment (재판정 권장). */
    reassessHint?: boolean;
  };
  resolution: GapResolution | null;
  note: string;
  // 필요 수준 / 보유 수준: S3-owned narrative text (ADR-0172), cap NARRATIVE_CAP.
  requiredLevel: string;
  currentLevel: string;
  // S8 달성 가능성 판정(ADR-0168) — 사람이 판정·확정한다. 없으면 `미판정`.
  attainability?: CapabilityAttainability;
}

export type AttainabilityGrade = "high" | "medium" | "low";
export type AttainabilityDrafter = "human" | "ai";

export interface CapabilityAttainability {
  /** 해소 비용(백만원). null = 미입력. */
  closingCostKrwM: number | null;
  /** 달성 기간(개월). null = 미입력. */
  monthsToAttain: number | null;
  /** null = 미판정. */
  grade: AttainabilityGrade | null;
  rationale: string;
  evidence: string[];
  /**
   * 기대 수준 (ADR-0172 D6, ADR-0171): narrative of the state expected once the 해소 방식 is
   * done (cap NARRATIVE_CAP). Judgement-owned (S5), NOT part of the S3 row hash. Absent = 미입력.
   */
  expectedLevel?: string;
  /** 분류 (ADR-0173 amendment 2026-10-15): judgement-owned; absent = 미입력 (투자비 항목은 해소 방식으로 추정). */
  category?: JudgementCategory;
  /** 2026-10-18 decider ask — 집행 주기 (금액 = 주기당 금액). absent = 일시불 취급(기존 행 호환). */
  spendPeriod?: "monthly" | "quarterly" | "yearly" | "lumpsum";
  draftedBy: AttainabilityDrafter | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
  // ADR-0170: S3-S8 linkage. All optional; legacy judgements carry none of them.
  /** Versioned hash of the S3-owned fields the judgement was based on (server-stamped). */
  basisHash?: string;
  /** The S3-owned values at judgement time (what changed = diff against the current row). */
  s3Snapshot?: S3Snapshot;
  /** Set when an S3 change invalidated the judgement (confirmation cleared, prior values kept). */
  staleSince?: string;
  /** Superseded judgements (newest last, capped). */
  history?: AttainabilityHistoryEntry[];
  /** ADR-0173 slice 1: server-derived post-management milestone candidate (present only while monthsToAttain > 0). */
  milestoneCandidate?: MilestoneCandidate;
}

/** ADR-0173 slice 1: a candidate only; no milestone is created or tracked in this slice. */
export interface MilestoneCandidate {
  name: string;
  months: number;
  resolution: GapResolution | null;
  rowId: string;
  /** Hash of the judgement inputs the candidate was derived from (lib/capability-cost-lines.ts). */
  derivedFromHash: string;
}

export interface S3Snapshot {
  capability: string;
  requiredNote: string;
  heldStatus: GapHeldStatus;
  requiredLevel: string;
  currentLevel: string;
  /** Added with hash v2; absent on older snapshots. */
  necessity?: GapNecessity;
}

export interface AttainabilityHistoryEntry {
  grade: AttainabilityGrade | null;
  closingCostKrwM: number | null;
  monthsToAttain: number | null;
  rationale: string;
  evidence: string[];
  resolution: GapResolution | null;
  /** 기대 수준 of the superseded judgement (absent on older entries). */
  expectedLevel?: string;
  /** 분류 of the superseded judgement (absent on older entries). */
  category?: JudgementCategory;
  confirmedBy: string | null;
  confirmedAt: string | null;
  basisHash: string;
  invalidatedAt: string;
  /** `eval_changed` (ADR-0171, Brown Field S7): the target's evaluation state for the seeded criterion changed. */
  reason: "s3_changed" | "eval_changed";
  s3Snapshot: S3Snapshot | null;
}

/** A judgement whose S3 row was deleted (register-level `removedCapabilities`, read-only history). */
export interface RemovedCapability {
  rowId: string;
  capability: string;
  requiredLevel: string;
  currentLevel: string;
  attainability: CapabilityAttainability | null;
  removedAt: string;
  removedBy: string;
}

export const HISTORY_CAP = 5;
export const REMOVED_CAP = 30;

export const ATTAINABILITY_GRADE_LABEL: Record<AttainabilityGrade, string> = {
  high: cg("ko", "grade.high"),
  medium: cg("ko", "grade.medium"),
  low: cg("ko", "grade.low"),
};
export const ATTAINABILITY_UNJUDGED_LABEL = cg("ko", "grade.unjudged");

/** Localized attainability grade label (null/unknown → unjudged). */
export function attainabilityGradeLabel(grade: AttainabilityGrade | null | undefined, locale = "ko"): string {
  return grade ? cg(locale, `grade.${grade}`) : cg(locale, "grade.unjudged");
}
const GRADES: AttainabilityGrade[] = ["high", "medium", "low"];

export interface CapabilityGapRegister {
  rows: CapabilityGapRow[];
  updatedAt: string | null;
}

export const HELD_STATUS_LABEL: Record<GapHeldStatus, string> = {
  leading: cg("ko", "held.leading"),
  average: cg("ko", "held.average"),
  partial: cg("ko", "held.partial"),
  none: cg("ko", "held.none"),
  unevaluated: cg("ko", "held.unevaluated"),
};

/** Localized held-status label (unknown → unevaluated). */
export function heldStatusLabel(status: GapHeldStatus | null | undefined, locale = "ko"): string {
  return status && status in HELD_STATUS_LABEL ? cg(locale, `held.${status}`) : cg(locale, "held.unevaluated");
}

export const NECESSITY_LABEL: Record<Exclude<GapNecessity, "">, string> = {
  essential: cg("ko", "necessity.essential"),
  partial_essential: cg("ko", "necessity.partial_essential"),
  optional: cg("ko", "necessity.optional"),
};
export const NECESSITY_UNSET_LABEL = cg("ko", "necessity.unset");

/** Localized necessity label (empty → not set). */
export function necessityLabel(necessity: GapNecessity | null | undefined, locale = "ko"): string {
  return necessity ? cg(locale, `necessity.${necessity}`) : cg(locale, "necessity.unset");
}
export const NARRATIVE_CAP = 400;
export const NECESSITY_NOTE_CAP = 120;
const NECESSITIES: Array<Exclude<GapNecessity, "">> = ["essential", "partial_essential", "optional"];

/** Canonical display order for the S3-owned columns (ADR-0172). */
export const CAPABILITY_COLUMN_ORDER = [
  "capability",
  "necessity",
  "requiredLevel",
  "heldStatus",
  "currentLevel",
  "evidence",
] as const;

/**
 * ADR-0172 amendment 2026-10-14 (2): S3 no longer edits `resolution` (S5-owned) or `held.holders`
 * (legacy, read-only). When a client row omits them, carry the stored values over by row id so an S3 save
 * can never wipe S5's 해소 방식 or the legacy 보유 주체. Operates on RAW rows, before normalization.
 */
export function preserveStoredOwnedFields(rawRows: unknown[], storedRows: CapabilityGapRow[]): unknown[] {
  const byId = new Map(storedRows.map((r) => [r.id, r]));
  return rawRows.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
    const row = { ...(raw as Record<string, unknown>) };
    const prev = typeof row.id === "string" ? byId.get(row.id) : undefined;
    if (!prev) return row;
    if (!("resolution" in row)) row.resolution = prev.resolution;
    const held =
      row.held && typeof row.held === "object" && !Array.isArray(row.held)
        ? { ...(row.held as Record<string, unknown>) }
        : {};
    if (!("holders" in held)) held.holders = prev.held.holders;
    row.held = held;
    return row;
  });
}

/** Legacy stored key -> current key. Anything unknown reads as unevaluated. */
export function mapLegacyHeldStatus(raw: unknown): { status: GapHeldStatus; legacy: LegacyHeldStatus | null } {
  switch (raw) {
    case "leading":
    case "average":
    case "partial":
    case "none":
    case "unevaluated":
      return { status: raw, legacy: null };
    case "met":
      return { status: "average", legacy: "met" };
    case "unmet":
      return { status: "none", legacy: "unmet" };
    default:
      return { status: "unevaluated", legacy: null };
  }
}

// S4 브라운필드 sub_track 라벨(labels.ts BF_SUB.partnership: "전략 제휴")과
// 표현을 통일한다(ADR-0136) — build/hire/invest는 S4에 대응 개념이 없어 그대로 둔다.
export const RESOLUTION_LABEL: Record<GapResolution, string> = {
  build: cg("ko", "resolution.build"),
  partner: cg("ko", "resolution.partner"),
  hire: cg("ko", "resolution.hire"),
  invest: cg("ko", "resolution.invest"),
};

/** Localized resolution label; empty when unset. */
export function resolutionLabel(resolution: GapResolution | null | undefined, locale = "ko"): string {
  return resolution ? cg(locale, `resolution.${resolution}`) : "";
}

export const HELD_STATUS_CHIP: Record<GapHeldStatus, string> = {
  leading: "status-green",
  average: "status-green",
  partial: "status-amber",
  none: "status-red",
  unevaluated: "status-not-started",
};

/** Muted suggestion text for 기대 수준 per 해소 방식 (ADR-0172 OD-10). A hint only: never compared, never enforced. */
export const RESOLUTION_EXPECTED_LEVEL_HINT: Record<GapResolution, string> = {
  build: cg("ko", "expectedHint.build"),
  hire: cg("ko", "expectedHint.hire"),
  partner: cg("ko", "expectedHint.partner"),
  invest: cg("ko", "expectedHint.invest"),
};

/** Localized expected-level hint for a resolution. */
export function resolutionExpectedLevelHint(resolution: GapResolution, locale = "ko"): string {
  return cg(locale, `expectedHint.${resolution}`);
}

const RESOLUTIONS: GapResolution[] = ["build", "partner", "hire", "invest"];
/** Origin line for a register row. Inside the S3 screen the label never names S3 itself. */
export function gapSourceLabel(source: string, inS3: boolean, locale = "ko"): string {
  switch (source) {
    case "s2_sketch":
      return cg(locale, "source.s2_sketch");
    case "s1_factors":
      return cg(locale, "source.s1_factors");
    case "synergy_area":
      return cg(locale, inS3 ? "source.synergy_area_in_s3" : "source.synergy_area_out");
    default:
      return cg(locale, "source.manual");
  }
}

const SOURCES: GapSource[] = ["s2_sketch", "s1_factors", "synergy_area", "manual"];

const str = (v: unknown, cap: number): string => (typeof v === "string" ? v.trim().slice(0, cap) : "");
const strArr = (v: unknown, max: number, cap: number): string[] =>
  Array.isArray(v)
    ? v
        .map((x) => str(x, cap))
        .filter(Boolean)
        .slice(0, max)
    : [];

/** LLM·클라이언트 양쪽에서 오는 raw 배열을 정규화한다 — 상한(cap 30행) 강제. */
export function normalizeGapRows(raw: unknown): CapabilityGapRow[] {
  if (!Array.isArray(raw)) return [];
  const rows: CapabilityGapRow[] = [];
  for (const item of raw as Array<Record<string, unknown>>) {
    if (!item || typeof item !== "object" || rows.length >= 30) continue;
    const capability = str(item.capability, 200);
    if (!capability) continue;
    const source = SOURCES.includes(item.source as GapSource) ? (item.source as GapSource) : "manual";
    const heldRaw = (item.held ?? {}) as Record<string, unknown>;
    const mapped = mapLegacyHeldStatus(heldRaw.status);
    const status = mapped.status;
    // A client may round-trip the legacy marker untouched; keep it only while the key still matches it.
    const carriedLegacy =
      heldRaw.legacyStatus === "met" && status === "average"
        ? "met"
        : heldRaw.legacyStatus === "unmet" && status === "none"
          ? "unmet"
          : null;
    const legacy = mapped.legacy ?? carriedLegacy;
    const necessity = NECESSITIES.includes(item.necessity as Exclude<GapNecessity, "">)
      ? (item.necessity as GapNecessity)
      : "";
    const scopeNote =
      necessity === "partial_essential" ? str(item.necessityScopeNote ?? item.necessityNote, NECESSITY_NOTE_CAP) : "";
    const resolution = RESOLUTIONS.includes(item.resolution as GapResolution)
      ? (item.resolution as GapResolution)
      : null;
    const attainability = normalizeAttainability(item.attainability);
    rows.push({
      id: str(item.id, 40) || `gap-${rows.length + 1}-${Date.now().toString(36)}`,
      capability,
      source,
      requiredNote: str(item.requiredNote, 300),
      necessity,
      necessityScopeNote: scopeNote,
      held: {
        status,
        holders: status === "unevaluated" ? [] : strArr(heldRaw.holders, 6, 120),
        evidence: str(heldRaw.evidence, 400),
        ...(legacy ? { legacyStatus: legacy } : {}),
        ...(legacy === "met" ? { reassessHint: true } : {}),
      },
      resolution,
      note: str(item.note, 300),
      requiredLevel: str(item.requiredLevel, NARRATIVE_CAP),
      currentLevel: str(item.currentLevel, NARRATIVE_CAP),
      ...(attainability ? { attainability } : {}),
    });
  }
  return rows;
}

const finiteNonNeg = (v: unknown, max: number): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(v, max) : null;

export interface HeldDraft {
  status: GapHeldStatus;
  evidence: string;
  currentLevel: string;
}

/**
 * AI draft normalizer (ADR-0172): proposes 보유 판정 on the new scale + 보유 수준 narrative +
 * evidence. Never touches 필요도 or 필요 수준. Legacy keys are mapped; `leading` is only kept
 * when the evidence text exists (comparative evidence), otherwise it is downgraded to `average`.
 * Returns null for an unusable status.
 */
export function normalizeHeldDraft(raw: unknown): HeldDraft | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const h = raw as Record<string, unknown>;
  const known = ["leading", "average", "partial", "none", "unevaluated", "met", "unmet"];
  if (!known.includes(String(h.status ?? "").trim())) return null;
  let status = mapLegacyHeldStatus(String(h.status).trim()).status;
  const evidence = status === "unevaluated" ? "" : str(h.evidence, 400);
  if (status === "leading" && evidence === "") status = "average";
  return {
    status,
    evidence,
    currentLevel: status === "unevaluated" ? "" : str(h.currentLevel, NARRATIVE_CAP),
  };
}

/** raw → 정규화된 달성 가능성 객체. 없거나 객체가 아니면 undefined(필드 자체를 생략). */
export function normalizeAttainability(raw: unknown): CapabilityAttainability | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const a = raw as Record<string, unknown>;
  const grade = GRADES.includes(a.grade as AttainabilityGrade) ? (a.grade as AttainabilityGrade) : null;
  const drafter = a.draftedBy === "human" || a.draftedBy === "ai" ? a.draftedBy : null;
  const confirmedBy = str(a.confirmedBy, 80) || null;
  const confirmedAt = str(a.confirmedAt, 40) || null;
  const basisHash = str(a.basisHash, 40);
  const staleSince = str(a.staleSince, 40);
  const expectedLevel = str(a.expectedLevel, NARRATIVE_CAP);
  const category = JUDGEMENT_CATEGORIES.includes(a.category as JudgementCategory)
    ? (a.category as JudgementCategory)
    : undefined;
  const SPEND_PERIODS = ["monthly", "quarterly", "yearly", "lumpsum"];
  const spendPeriod = SPEND_PERIODS.includes(a.spendPeriod as string)
    ? (a.spendPeriod as "monthly" | "quarterly" | "yearly" | "lumpsum")
    : undefined;
  const s3Snapshot = normalizeS3Snapshot(a.s3Snapshot);
  const milestoneCandidate = normalizeMilestoneCandidate(a.milestoneCandidate);
  const history = Array.isArray(a.history)
    ? (a.history as unknown[])
        .map(normalizeHistoryEntry)
        .filter((x): x is AttainabilityHistoryEntry => x !== null)
        .slice(-HISTORY_CAP)
    : [];
  return {
    closingCostKrwM: finiteNonNeg(a.closingCostKrwM, 1e9),
    monthsToAttain: finiteNonNeg(a.monthsToAttain, 1200),
    grade,
    rationale: str(a.rationale, 600),
    evidence: strArr(a.evidence, 8, 300),
    ...(expectedLevel ? { expectedLevel } : {}),
    ...(category ? { category } : {}),
    ...(spendPeriod ? { spendPeriod } : {}),
    draftedBy: drafter,
    // 확정자와 확정일은 함께 있을 때만 유효하다.
    confirmedBy: confirmedBy && confirmedAt ? confirmedBy : null,
    confirmedAt: confirmedBy && confirmedAt ? confirmedAt : null,
    ...(basisHash ? { basisHash } : {}),
    ...(s3Snapshot ? { s3Snapshot } : {}),
    ...(staleSince ? { staleSince } : {}),
    ...(history.length > 0 ? { history } : {}),
    ...(milestoneCandidate ? { milestoneCandidate } : {}),
  };
}

/** Default (empty) attainability object. `{}` is always a valid input, so normalizeAttainability never rejects it. */
export function emptyAttainability(): CapabilityAttainability {
  const a = normalizeAttainability({});
  if (!a) throw new Error("empty attainability must normalize");
  return a;
}

function normalizeMilestoneCandidate(raw: unknown): MilestoneCandidate | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const m = raw as Record<string, unknown>;
  const months = finiteNonNeg(m.months, 1200);
  const name = str(m.name, 200);
  const rowId = str(m.rowId, 40);
  if (!months || !name || !rowId) return undefined;
  const resolution =
    m.resolution === "build" || m.resolution === "partner" || m.resolution === "hire" || m.resolution === "invest"
      ? m.resolution
      : null;
  return { name, months, resolution, rowId, derivedFromHash: str(m.derivedFromHash, 40) };
}

function normalizeS3Snapshot(raw: unknown): S3Snapshot | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const s = raw as Record<string, unknown>;
  return {
    capability: str(s.capability, 200),
    requiredNote: str(s.requiredNote, 300),
    heldStatus: mapLegacyHeldStatus(s.heldStatus).status,
    requiredLevel: str(s.requiredLevel, NARRATIVE_CAP),
    currentLevel: str(s.currentLevel, NARRATIVE_CAP),
    ...(NECESSITIES.includes(s.necessity as Exclude<GapNecessity, "">)
      ? { necessity: s.necessity as GapNecessity }
      : {}),
  };
}

function normalizeHistoryEntry(raw: unknown): AttainabilityHistoryEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const h = raw as Record<string, unknown>;
  const invalidatedAt = str(h.invalidatedAt, 40);
  if (!invalidatedAt) return null;
  const confirmedBy = str(h.confirmedBy, 80) || null;
  const confirmedAt = str(h.confirmedAt, 40) || null;
  return {
    grade: GRADES.includes(h.grade as AttainabilityGrade) ? (h.grade as AttainabilityGrade) : null,
    closingCostKrwM: finiteNonNeg(h.closingCostKrwM, 1e9),
    monthsToAttain: finiteNonNeg(h.monthsToAttain, 1200),
    rationale: str(h.rationale, 600),
    evidence: strArr(h.evidence, 8, 300),
    resolution: RESOLUTIONS.includes(h.resolution as GapResolution) ? (h.resolution as GapResolution) : null,
    ...(str(h.expectedLevel, NARRATIVE_CAP) ? { expectedLevel: str(h.expectedLevel, NARRATIVE_CAP) } : {}),
    ...(JUDGEMENT_CATEGORIES.includes(h.category as JudgementCategory)
      ? { category: h.category as JudgementCategory }
      : {}),
    confirmedBy: confirmedBy && confirmedAt ? confirmedBy : null,
    confirmedAt: confirmedBy && confirmedAt ? confirmedAt : null,
    basisHash: str(h.basisHash, 40),
    invalidatedAt,
    reason: h.reason === "eval_changed" ? "eval_changed" : "s3_changed",
    s3Snapshot: normalizeS3Snapshot(h.s3Snapshot) ?? null,
  };
}

/** Register-level `removedCapabilities` of a stored register JSON (normalized, capped), or []. */
export function parseRemovedCapabilities(json: string | null | undefined): RemovedCapability[] {
  if (!json) return [];
  try {
    const raw = (JSON.parse(json) as { removedCapabilities?: unknown }).removedCapabilities;
    return normalizeRemovedCapabilities(raw);
  } catch {
    return [];
  }
}

export function normalizeRemovedCapabilities(raw: unknown): RemovedCapability[] {
  if (!Array.isArray(raw)) return [];
  const out: RemovedCapability[] = [];
  for (const item of raw as Array<Record<string, unknown>>) {
    if (!item || typeof item !== "object") continue;
    const rowId = str(item.rowId, 40);
    const removedAt = str(item.removedAt, 40);
    if (!rowId || !removedAt) continue;
    out.push({
      rowId,
      capability: str(item.capability, 200),
      requiredLevel: str(item.requiredLevel, NARRATIVE_CAP),
      currentLevel: str(item.currentLevel, NARRATIVE_CAP),
      attainability: normalizeAttainability(item.attainability) ?? null,
      removedAt,
      removedBy: str(item.removedBy, 80),
    });
  }
  return out.slice(-REMOVED_CAP);
}

/**
 * 레지스터를 저장할 때 S8 판정(attainability)은 저장돼 있던 값을 id로 이어 붙인다 —
 * S3·S5 저장 경로가 클라이언트가 보낸 확정자/확정일을 신뢰하지 않게 하는 장치이며
 * (확정은 사람 전용 경로로만), 클라이언트가 필드를 빠뜨려도 판정이 지워지지 않는다.
 */
export function carryOverAttainability(
  rows: CapabilityGapRow[],
  storedJson: string | null | undefined,
): CapabilityGapRow[] {
  const stored = new Map(parseGapRegister(storedJson).rows.map((r) => [r.id, r.attainability]));
  return rows.map((r) => {
    const { attainability: _drop, ...rest } = r;
    const kept = stored.get(r.id);
    return kept ? { ...rest, attainability: kept } : rest;
  });
}

export function parseGapRegister(json: string | null | undefined): CapabilityGapRegister {
  if (!json) return { rows: [], updatedAt: null };
  try {
    const raw = JSON.parse(json) as { rows?: unknown; updatedAt?: unknown };
    return { rows: normalizeGapRows(raw.rows), updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null };
  } catch {
    return { rows: [], updatedAt: null };
  }
}

export interface GapSummary {
  total: number;
  evaluated: number;
  leading: number;
  average: number;
  partial: number;
  none: number;
  unevaluated: number;
  /** 보유율(%) over judged rows — leading 1, average 1, partial 0.5, none 0. null when nothing judged. */
  coveragePct: number | null;
  /** Same weights over 필수 rows only. null when no judged 필수 row. */
  essentialCoveragePct: number | null;
}

const COVERAGE_WEIGHT: Record<GapHeldStatus, number> = {
  leading: 1,
  average: 1,
  partial: 0.5,
  none: 0,
  unevaluated: 0,
};

function coverageOf(rows: CapabilityGapRow[]): number | null {
  const judged = rows.filter((r) => r.held.status !== "unevaluated");
  if (judged.length === 0) return null;
  return Math.round((judged.reduce((a, r) => a + COVERAGE_WEIGHT[r.held.status], 0) / judged.length) * 100);
}

export function summarizeGap(rows: CapabilityGapRow[]): GapSummary {
  const n = (s: GapHeldStatus) => rows.filter((r) => r.held.status === s).length;
  const unevaluated = n("unevaluated");
  return {
    total: rows.length,
    evaluated: rows.length - unevaluated,
    leading: n("leading"),
    average: n("average"),
    partial: n("partial"),
    none: n("none"),
    unevaluated,
    coveragePct: coverageOf(rows),
    essentialCoveragePct: coverageOf(rows.filter((r) => r.necessity === "essential")),
  };
}

// ── Live capability coverage read (design 2026-10-18-synergy-4element-design,
//    Amendment 2026-11-12) ────────────────────────────────────────────────────
// The FRESH read-and-blend of opportunity.capability_gap_json at request time —
// the register as the human has judged it NOW, not the pipeline's stored
// pre-judgement snapshot (synergy_version.payload.capabilityCoverage). Both
// consumers — the rescore path (synergy-rescore.ts) and the AI calibration
// route (/api/synergy/ai-score-adjustment) — read through this helper so the
// blend math exists exactly once. The blend is the unchanged 50/50:
// round(coveragePct * 0.5 + essentialCoveragePct * 0.5); the null rule matches
// the pipeline's producer (synergy-pipeline.ts:426-428): rows empty → null,
// all-unjudged (evaluated === 0) → null.
export function readLiveCapabilityCoverage(
  db: Database,
  opportunityId: string,
  locale = "ko",
): { value: number | null; note: string | null } {
  const storedGapJson =
    (
      db.query("SELECT capability_gap_json FROM opportunity WHERE id = ?").get(opportunityId) as
        | { capability_gap_json: string | null }
        | undefined
    )?.capability_gap_json ?? null;
  const reg = parseGapRegister(storedGapJson);
  if (reg.rows.length === 0) return { value: null, note: null };
  const s = summarizeGap(reg.rows);
  if (s.evaluated > 0) {
    const essential = s.essentialCoveragePct;
    return {
      value:
        essential !== null && s.coveragePct !== null
          ? Math.round(s.coveragePct * 0.5 + essential * 0.5)
          : s.coveragePct,
      note: cg(locale, "coverage.note", {
        total: s.total,
        evaluated: s.evaluated,
        coverage: s.coveragePct !== null ? formatPct(s.coveragePct, { unit: "percent" }) : "—",
        essential: essential !== null ? formatPct(essential, { unit: "percent" }) : "—",
      }),
    };
  }
  return { value: null, note: cg(locale, "coverage.none", { total: s.total }) };
}

// ── Decision-support cautions (ADR-0172 §6) — never block, never cap a grade ──

export type CautionTone = "red" | "amber" | "neutral";
export interface GapCaution {
  key: string;
  label: string;
  tone: CautionTone;
}

/** 필요도 x 보유 판정 matrix. Null = no caution. */
export function necessityFlag(necessity: GapNecessity, status: GapHeldStatus, locale = "ko"): GapCaution | null {
  if (status === "unevaluated")
    return { key: "unevaluated", label: cg(locale, "caution.unevaluated"), tone: "neutral" };
  switch (necessity) {
    case "essential":
      return status === "partial" || status === "none"
        ? { key: "large_gap", label: cg(locale, "caution.large_gap"), tone: "red" }
        : null;
    case "partial_essential":
      if (status === "none") return { key: "gap", label: cg(locale, "caution.gap"), tone: "amber" };
      if (status === "partial") return { key: "check", label: cg(locale, "caution.check"), tone: "amber" };
      return null;
    case "optional":
      return { key: "low_impact", label: cg(locale, "caution.low_impact"), tone: "neutral" };
    default:
      return null;
  }
}

/** All cautions for a row: the matrix flag plus empty-narrative notes on 필수 rows. */
export function gapCautions(
  row: Pick<CapabilityGapRow, "necessity" | "requiredLevel" | "currentLevel" | "held">,
  locale = "ko",
): GapCaution[] {
  const out: GapCaution[] = [];
  const flag = necessityFlag(row.necessity, row.held.status, locale);
  if (flag) out.push(flag);
  if (row.necessity === "essential") {
    if (!row.requiredLevel.trim())
      out.push({ key: "required_level_missing", label: cg(locale, "caution.required_level_missing"), tone: "amber" });
    if (row.held.status !== "unevaluated" && !row.currentLevel.trim())
      out.push({ key: "current_level_missing", label: cg(locale, "caution.current_level_missing"), tone: "amber" });
  }
  return out;
}

/**
 * S3 completion (Wave F-6): the capability list must be non-empty and every
 * counted row must carry an EXPLICIT provenance source. normalizeGapRows
 * defaults a missing source to "manual", so this reads the RAW rows — a
 * hand-edited register with no `source` does not count.
 */
export function countSourcedCapabilityRows(json: string | null | undefined): number {
  if (!json) return 0;
  try {
    const raw = JSON.parse(json) as { rows?: unknown };
    if (!Array.isArray(raw.rows)) return 0;
    return (raw.rows as Array<Record<string, unknown>>).filter(
      (r) =>
        r &&
        typeof r === "object" &&
        typeof r.capability === "string" &&
        r.capability.trim() !== "" &&
        SOURCES.includes(r.source as GapSource),
    ).length;
  } catch {
    return 0;
  }
}
