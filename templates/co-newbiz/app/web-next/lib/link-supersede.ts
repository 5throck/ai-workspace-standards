// Pure state logic for revising / retiring a judged value-chain link and for the
// history view (ADR-0210, design 2026-12-09-value-chain-link-supersede-design 6).

export interface SupersedableLink {
  id: string;
  direction: string;
  from_industry_id: string;
  to_industry_id: string;
  elasticity: number | null;
  lag_months: number | null;
  correlation: number | null;
  r2: number | null;
  pass_through_rate: number | null;
  pass_through_lag_months: number | null;
  concentration_hhi: number | null;
  switching_cost_grade: string | null;
  substitution_threat: string | null;
  evidence_ref: string | null;
}

export interface HistoryLink extends SupersedableLink {
  from_industry_ko?: string | null;
  to_industry_ko?: string | null;
  assessed_at: string;
  assessed_by: string | null;
  superseded_by: string | null;
  superseded_at: string | null;
  superseded_actor: string | null;
  supersede_reason: string | null;
}

/** The fields a person edits in the revise form (strings, as typed). */
export interface ReviseFormValues {
  direction: string;
  elasticity: string;
  lag_months: string;
  switching_cost_grade: string;
  substitution_threat: string;
  evidence_ref: string;
}

/** Fields compared in the history view, in display order. */
export const VERSION_FIELDS = [
  "direction",
  "elasticity",
  "lag_months",
  "correlation",
  "r2",
  "pass_through_rate",
  "pass_through_lag_months",
  "concentration_hhi",
  "switching_cost_grade",
  "substitution_threat",
  "evidence_ref",
] as const;
export type VersionField = (typeof VERSION_FIELDS)[number];

const text = (v: string | number | null): string => (v === null || v === undefined ? "" : String(v));

export function formFromLink(link: SupersedableLink): ReviseFormValues {
  return {
    direction: link.direction,
    elasticity: text(link.elasticity),
    lag_months: text(link.lag_months),
    switching_cost_grade: text(link.switching_cost_grade),
    substitution_threat: text(link.substitution_threat),
    evidence_ref: text(link.evidence_ref),
  };
}

/** Blank or non-numeric text becomes null (the server stores omitted values as NULL). */
function numOrNull(v: string): number | null {
  const s = v.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/**
 * Full-replacement revision body (design 4.2). Fields the form does not edit keep the
 * live row's value, so a revision never silently nulls them. Endpoints are not sent.
 */
export function buildRevisionPayload(base: SupersedableLink, form: ReviseFormValues, reason: string) {
  return {
    direction: form.direction,
    elasticity: numOrNull(form.elasticity),
    lag_months: numOrNull(form.lag_months),
    correlation: base.correlation,
    r2: base.r2,
    pass_through_rate: base.pass_through_rate,
    pass_through_lag_months: base.pass_through_lag_months,
    concentration_hhi: base.concentration_hhi,
    switching_cost_grade: form.switching_cost_grade.trim() || null,
    substitution_threat: form.substitution_threat.trim() || null,
    evidence_ref: form.evidence_ref.trim() || null,
    reason: reason.trim(),
  };
}

/** Whether the revise form differs from the live row (the server rejects an unchanged revision). */
export function isRevisionChanged(base: SupersedableLink, form: ReviseFormValues): boolean {
  const p = buildRevisionPayload(base, form, "");
  return VERSION_FIELDS.some((f) => p[f] !== base[f]);
}

export function buildRetirePayload(reason: string) {
  return { reason: reason.trim() };
}

/** Typed values from the create form, mapped onto the revise form (duplicate_link path, design 6). */
export function formFromTyped(typed: {
  direction: string;
  elasticity: string;
  lag_months: string;
  switching_cost_grade: string;
  substitution_threat: string;
  evidence_ref: string;
}): ReviseFormValues {
  return { ...typed };
}

export interface FieldChange {
  field: VersionField;
  before: string;
  after: string;
}

/** Field-level difference between two versions; empty values render as an em dash. */
export function diffVersions(before: SupersedableLink, after: SupersedableLink): FieldChange[] {
  const show = (v: string | number | null) => (v === null || v === undefined || v === "" ? "—" : String(v));
  return VERSION_FIELDS.filter((f) => before[f] !== after[f]).map((field) => ({
    field,
    before: show(before[field]),
    after: show(after[field]),
  }));
}

export type VersionState = "live" | "superseded" | "retired";

export function versionState(row: Pick<HistoryLink, "id" | "superseded_by">): VersionState {
  if (row.superseded_by === null) return "live";
  return row.superseded_by === row.id ? "retired" : "superseded";
}

export interface EdgeHistory {
  key: string;
  from_industry_id: string;
  to_industry_id: string;
  /** Newest first. */
  versions: Array<{ row: HistoryLink; state: VersionState; changes: FieldChange[] }>;
}

/**
 * Groups `?history=1` rows per edge, newest first. `changes` compares a version with the
 * version before it (empty for the first one).
 */
export function groupHistory(rows: readonly HistoryLink[]): EdgeHistory[] {
  const byEdge = new Map<string, HistoryLink[]>();
  for (const r of rows) {
    const key = `${r.from_industry_id}\u0000${r.to_industry_id}`;
    byEdge.set(key, [...(byEdge.get(key) ?? []), r]);
  }
  return [...byEdge.entries()].map(([key, list]) => {
    const asc = [...list].sort((a, b) =>
      a.assessed_at < b.assessed_at ? -1 : a.assessed_at > b.assessed_at ? 1 : a.id < b.id ? -1 : 1,
    );
    const versions = asc
      .map((row, i) => ({ row, state: versionState(row), changes: i === 0 ? [] : diffVersions(asc[i - 1], row) }))
      .reverse();
    return { key, from_industry_id: asc[0].from_industry_id, to_industry_id: asc[0].to_industry_id, versions };
  });
}

/**
 * Display name of an industry: live links first, then history rows (every version of an edge
 * may be retired or revised away), then the bound name; the id is the last resort.
 */
export function resolveIndustryName(
  industryId: string,
  live: ReadonlyArray<{
    from_industry_id: string;
    to_industry_id: string;
    from_industry_ko: string;
    to_industry_ko: string;
  }>,
  history: ReadonlyArray<
    Pick<HistoryLink, "from_industry_id" | "to_industry_id" | "from_industry_ko" | "to_industry_ko">
  > | null,
  boundName?: string | null,
): string {
  for (const l of live) {
    const name =
      l.from_industry_id === industryId
        ? l.from_industry_ko
        : l.to_industry_id === industryId
          ? l.to_industry_ko
          : null;
    if (name) return name;
  }
  for (const h of history ?? []) {
    const name =
      h.from_industry_id === industryId
        ? h.from_industry_ko
        : h.to_industry_id === industryId
          ? h.to_industry_ko
          : null;
    if (name) return name;
  }
  return boundName || industryId;
}
