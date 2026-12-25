// brownfield-dd-view — pure view helpers for the brownfield S9 scope summary and tabs (ADR-0162, design
// 2026-10-12-brownfield-dd-workspace-scope-by-subtrack, task row 4). Client-safe: no server or db imports.
// The server owns the selection (`brownfield_scope` of GET /api/projects/:id/dd); this module only turns that
// JSON into display rows. m_and_a, a null sub-track and grandfathered projects carry no `brownfield_scope`
// key, so every helper here returns null / false for them and the stage renders exactly as before.
// Generic greenfield helpers (splitItems, tabCounts, statusText, pointerText, ...) are reused, not copied.
import {
  countReplaced,
  isJudgedStatus,
  splitItems,
  type OptInPreviewLike,
  type WsCode,
  type WsDomainLike,
  type WsItemScope,
  type WsPrevious,
} from "./greenfield-dd-view.ts";
import { SUB_TRACK_KEY } from "./label-keys.ts";
import { catalogText } from "./localization/prose.ts";
import { statusText } from "./greenfield-dd-view.ts";

function bf(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.brownfieldDdView.${suffix}`, params);
}

/** Sub-tracks that get the scoped view (m_and_a is the byte-identical baseline). */
export const BF_SCOPED_SUB_TRACKS = [
  "jv",
  "strategic_investment",
  "minority_investment",
  "partnership",
  "rbd",
  "corporate_venture",
] as const;

export interface BfWorkspaceView {
  active: true;
  overlay_doc_id?: string;
  overlay_version: string;
  scope_key: string;
  opted_in: boolean;
  /** Attached extra checklists; their excluded sections carry code N. */
  extra_checklists: string[];
  items: Record<string, WsItemScope>;
  previous_scope: WsPrevious[];
  counts: {
    judged: number;
    judgeable: number;
    workspace_judgeable: number;
    excluded: number;
    extras_excluded: number;
    mandatory_unmet: number;
  };
}

export interface BfScopeBlock {
  sub_track: string;
  workspace_scope: BfWorkspaceView;
}

/** The block only when the scoped view is active for a non-baseline sub-track; null otherwise (m_and_a, null, grandfathered, greenfield). */
export function bfScopeBlock(block: BfScopeBlock | null | undefined): BfScopeBlock | null {
  if (!block?.workspace_scope?.active) return null;
  if (!(BF_SCOPED_SUB_TRACKS as readonly string[]).includes(block.sub_track)) return null;
  return block;
}

export function bfSubTrackName(subTrack: string): string {
  // i18n (T3-6): common.subTrack.* key — resolve with resolveLabelTokens at render.
  return SUB_TRACK_KEY[subTrack] ?? subTrack;
}

/** True when the checklist belongs to this scoped project (a workspace domain or an attached extra checklist). */
function inScopeChecklist(block: BfScopeBlock, checklistId: string): boolean {
  const prefix = `${checklistId}:`;
  return Object.keys(block.workspace_scope.items).some((k) => k.startsWith(prefix));
}

/** Server rejects `na` without a note on in-scope checklists (design section 10). */
export function bfNeedsNaReason(block: BfScopeBlock | null | undefined, checklistId: string): boolean {
  const b = bfScopeBlock(block);
  return !!b && inScopeChecklist(b, checklistId);
}

export function isBfExtraTab(block: BfScopeBlock | null | undefined, checklistId: string): boolean {
  return !!bfScopeBlock(block)?.workspace_scope.extra_checklists.includes(checklistId);
}

// ── Code badges (text + icon, never colour only) ────────────────────────────────────────────────────

export interface BfCodeMeta {
  code: WsCode;
  icon: string;
  label: string;
  hint: string;
}

export function bfCodeMeta(sc: WsItemScope, locale = "ko"): BfCodeMeta & { ruleText: string | null } {
  const icon = sc.code === "A" ? "●" : sc.code === "R" ? "◐" : sc.code === "X" ? "⇄" : "⊘";
  const ruleText = sc.rule === "fail_closed" ? bf(locale, "code.failClosedRule") : null;
  return {
    code: sc.code,
    icon,
    label: bf(locale, `code.${sc.code}.label`),
    hint: bf(locale, `code.${sc.code}.hint`),
    ruleText,
  };
}

// ── Single judged line (shown once, in the panel) ───────────────────────────────────────────────────

export interface BfJudgedLine {
  judged: number;
  judgeable: number;
  /** Workspace items excluded by the track rule. */
  excluded: number;
  /** Extra-checklist items excluded by the track rule, counted separately from `excluded`. */
  extrasExcluded: number;
  mandatoryUnmet: number;
  /** Judged / judgeable in the attached extra checklists, never mixed into the main line. */
  extra: { judged: number; judgeable: number } | null;
  /** Number of X (replaced) rows in the counted tabs; the helper sentence shows only when > 0. */
  replacedCount: number;
  text: string;
}

/** Y = workspace_judgeable; X is counted from the counted workspace tabs so numerator and denominator cover the same items. */
export function bfJudgedLine(
  block: BfScopeBlock | null | undefined,
  domains: WsDomainLike[],
  locale = "ko",
): BfJudgedLine | null {
  const b = bfScopeBlock(block);
  if (!b) return null;
  const c = b.workspace_scope.counts;
  const extras = new Set(b.workspace_scope.extra_checklists);
  const judged = domains
    .filter((d) => !extras.has(d.checklistId) && d.counted !== false)
    .reduce((n, d) => n + splitItems(d.items).judgeable.filter(isJudgedStatus).length, 0);
  const extraJudgeable = c.judgeable - c.workspace_judgeable;
  const extra = extraJudgeable > 0 ? { judged: Math.max(0, c.judged - judged), judgeable: extraJudgeable } : null;
  return {
    judged,
    judgeable: c.workspace_judgeable,
    excluded: c.excluded,
    extrasExcluded: c.extras_excluded,
    mandatoryUnmet: c.mandatory_unmet,
    extra,
    replacedCount: countReplaced(domains.filter((d) => !extras.has(d.checklistId) && d.counted !== false)),
    text: bf(locale, "line.judged", { judged, judgeable: c.workspace_judgeable }),
  };
}

export function bfCountAnnouncement(line: BfJudgedLine | null, locale = "ko"): string {
  if (!line) return "";
  const extras = line.extra
    ? bf(locale, "announce.extras", { judged: line.extra.judged, judgeable: line.extra.judgeable })
    : "";
  return bf(locale, "announce.template", {
    text: line.text,
    mandatory: line.mandatoryUnmet,
    excluded: line.excluded,
    extras,
  });
}

// ── Excluded lists ──────────────────────────────────────────────────────────────────────────────────

export interface BfExcludedGroup<T> {
  key: string;
  label: string | null;
  items: T[];
}

/** Excluded rows of one tab. Extra checklists group by the item-id prefix (the deal-shape section), the workspace tabs form one group. */
export function bfExcludedGroups<T extends { id: string }>(
  excluded: T[],
  isExtra: boolean,
  locale = "ko",
): BfExcludedGroup<T>[] {
  if (!isExtra) return excluded.length ? [{ key: "all", label: null, items: excluded }] : [];
  const by = new Map<string, T[]>();
  for (const i of excluded) {
    const key = i.id.split("-")[0] ?? i.id;
    by.set(key, [...(by.get(key) ?? []), i]);
  }
  return [...by.entries()].map(([key, items]) => ({
    key,
    label: bf(locale, "excluded.group", { key, count: items.length }),
    items,
  }));
}

/** Judgements recorded before the scope took effect that now sit on N / X items, for one checklist. */
export function bfPreviousForTab(block: BfScopeBlock | null | undefined, checklistId: string): WsPrevious[] {
  return (bfScopeBlock(block)?.workspace_scope.previous_scope ?? []).filter((p) => p.checklist_id === checklistId);
}

export function bfPreviousLine(p: WsPrevious, locale = "ko"): string {
  const who = p.assessed_by
    ? bf(locale, "previous.whoFormat", {
        who: `${p.assessed_by}${p.assessed_at ? ` · ${p.assessed_at.slice(0, 10)}` : ""}`,
      })
    : "";
  return bf(locale, "previous.template", {
    code: bf(locale, p.code === "X" ? "previous.codeX" : "previous.codeN"),
    status: statusText(p.status, locale),
    who,
  });
}

// ── Opt-in ──────────────────────────────────────────────────────────────────────────────────────────

/** The opt-in is a secondary action: offered only when the server preview says eligible, and never when the scope is already active. */
export function bfCanOfferOptIn(
  block: BfScopeBlock | null | undefined,
  preview: Pick<OptInPreviewLike, "eligible"> | null | undefined,
): boolean {
  return !bfScopeBlock(block) && !!preview && preview.eligible;
}

/** Brownfield preview: the greenfield preview plus the extra checklists the opt-in attaches (absent / empty when already attached). */
export type BfOptInPreview = OptInPreviewLike & {
  extras_attached_by_opt_in?: Array<{ checklist_id: string; judgeable: number; excluded: number }>;
};

/** Human label for a checklist id; falls back to the raw id so nothing is hidden. */
export function bfExtraChecklistLabel(checklistId: string, locale = "ko"): string {
  const known = [
    "chk-partnership-checklist",
    "chk-deal-shape-presigning-checklist",
    "chk-rbd-technology-checklist",
    "chk-entity-formation-checklist",
    "chk-ma-special-topics-checklist",
    "chk-brownfield-feasibility-checklist",
  ];
  return known.includes(checklistId) ? bf(locale, `checklist.${checklistId}`) : checklistId;
}

/** Dialog lines for the extras the opt-in attaches; empty when the field is absent or empty. */
export function bfOptInExtrasLines(p: BfOptInPreview, locale = "ko"): string[] {
  const extras = p.extras_attached_by_opt_in ?? [];
  if (extras.length === 0) return [];
  const list = extras
    .map((e) =>
      bf(locale, "optIn.item", {
        label: bfExtraChecklistLabel(e.checklist_id, locale),
        judgeable: e.judgeable,
        excluded: e.excluded,
      }),
    )
    .join(", ");
  return [bf(locale, "optIn.extrasPrefix", { list }), bf(locale, "optIn.extraNote")];
}

export function bfScopeErrorText(
  code: string | undefined,
  status: number | undefined,
  message: string,
  locale = "ko",
): string {
  const known = (key: string, params: Record<string, string | number> = {}) => bf(locale, `errors.${key}`, params);
  switch (code) {
    case "human_only":
      return known("human_only");
    case "role_required":
      return known("role_required");
    case "not_brownfield":
      return known("not_brownfield");
    case "no_scope_change":
      return known("no_scope_change");
    case "already_opted_in":
      return known("already_opted_in");
    case "overlay_unavailable":
      return known("overlay_unavailable");
    case "invalid_request":
      return known("invalid_request", { message });
    default:
      return status === 401 || status === 403 ? known("unauthorized") : message || known("submit_failed");
  }
}
