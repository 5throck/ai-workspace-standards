// greenfield-dd-view — pure view helpers for the greenfield S9 sub-track panel (ADR-0160).
// Client-safe: no server or db imports. The server-side selection lives in
// greenfield-subtrack.ts; this module only turns its JSON (the `greenfield_scope`
// object of GET /api/projects/:id/dd and /greenfield-scope) into display rows.
import { DD_DOMAIN_KEY, GF_DD_STEP_KEY, GF_HEADING_KEY, GF_SUB_TRACK_CLASS_KEY } from "./label-keys.ts";
import { catalogText } from "./localization/prose.ts";

function gf(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.greenfieldDdView.${suffix}`, params);
}

export interface GfScope {
  sub_track: string | null;
  sub_track_class: "none" | "existing_business_rbd" | "intra_venture" | "unknown";
  selection_active: boolean;
  opted_in: boolean;
  extra_checklists: string[];
  site: {
    site_required: boolean | null;
    basis: "confirmed" | "default" | "unconfirmed";
    site_steps_apply: boolean;
    /** Legacy two-person field: absent/null now (the confirmation is effective immediately); tolerated and ignored if present. */
    pending_assertion?: {
      id: string;
      value: boolean;
      asserted_by: string;
      rationale: string;
      evidence_ref?: string;
    } | null;
    /** Who/when of the effective confirmation, when the server provides them (field names tolerated in either form). */
    confirmed_by?: string | null;
    confirmed_at?: string | null;
    asserted_by?: string | null;
    asserted_at?: string | null;
  };
  na_reason_checklists: string[];
  excluded_steps: number[];
  warnings: string[];
  /** ADR-0160 addendum (b): present only when the workspace scope is active (brownfield and grandfathered payloads omit it). */
  workspace_scope?: WsView;
}

/** The panel is shown for named sub-tracks and for unknown values (warning only); the null sub-track renders nothing new. */
export function showSubTrackPanel(scope: GfScope | null | undefined): boolean {
  return !!scope && scope.sub_track_class !== "none";
}

/** Whether to show the step list (an unknown value falls back to the default step set, so only a warning is shown). */
export function showStepList(scope: GfScope | null | undefined): boolean {
  return (
    !!scope &&
    (scope.sub_track_class === "existing_business_rbd" || scope.sub_track_class === "intra_venture") &&
    scope.selection_active
  );
}

export function subTrackName(scope: GfScope): string {
  // i18n (T3-6): `common.gfSubTrackClass.*` key — resolve with resolveLabelTokens at render.
  return GF_SUB_TRACK_CLASS_KEY[scope.sub_track_class] ?? scope.sub_track_class;
}

/** S9 heading: only the named sub-tracks use the plan-verification wording; null and unknown keep the legacy heading. */
export function s9Heading(scope: GfScope | null | undefined): string {
  // i18n (T3-6): whole-heading catalog key — resolve with resolveLabelTokens/tr at render.
  return showStepList(scope) ? GF_HEADING_KEY.s9Plan : GF_HEADING_KEY.s9Legacy; // gitleaks:allow — catalog-key constant, not a credential
}

export type SiteControlKind = "unconfirmed" | "confirmed" | "default";

export interface SiteControlState {
  kind: SiteControlKind;
  /** Short status text (never colour-only). */
  text: string;
  /** Whether site steps currently apply. */
  siteStepsApply: boolean;
  /** Text-bearing status icon: neutral info while unconfirmed (an open question, not a failure), check once confirmed. */
  icon: string;
}

/** Procedure steps that only apply when a site is needed (visit and community acceptance). */
export const GF_SITE_STEPS: readonly number[] = [1, 3];

export function siteControlState(scope: GfScope, _meUserId?: string | null, locale = "ko"): SiteControlState {
  const site = scope.site;
  // A legacy pending_assertion, if a payload still carries one, is ignored: only the effective basis counts.
  if (site.basis === "confirmed") {
    const who = site.confirmed_by ?? site.asserted_by ?? null;
    const when = site.confirmed_at ?? site.asserted_at ?? null;
    const by = who || when ? gf(locale, "site.byFormat", { who: [who, when].filter(Boolean).join(", ") }) : "";
    return {
      kind: "confirmed",
      text: gf(locale, "site.confirmed", {
        required: gf(locale, site.site_required ? "site.required" : "site.notRequired"),
        by,
      }),
      siteStepsApply: site.site_steps_apply,
      icon: "✓",
    };
  }
  if (site.basis === "default") {
    return {
      kind: "default",
      text: gf(locale, "site.default", {
        required: gf(locale, site.site_required ? "site.required" : "site.notRequired"),
      }),
      siteStepsApply: site.site_steps_apply,
      icon: "ⓘ",
    };
  }
  // Neutral wording: an unanswered question, not an error. Steps 1 and 3 are included until a person decides.
  return {
    kind: "unconfirmed",
    text: gf(locale, "site.unconfirmed", { steps: GF_SITE_STEPS.join(", ") }),
    siteStepsApply: true,
    icon: "ⓘ",
  };
}

/** Label of the site disclosure: asking while unconfirmed, re-confirming afterwards. */
export function siteDisclosureLabel(kind: SiteControlKind, locale = "ko"): string {
  return kind === "confirmed" ? gf(locale, "site.disclosureReconfirm") : gf(locale, "site.disclosureDecide");
}

/** The server's "no site default" warning is an open question, not a fault: shown as an info note instead of a warning. */
export function isSiteDefaultNote(w: string, locale = "ko"): boolean {
  return (
    w.includes(gf(locale, "site.defaultNoteNeedle")) ||
    w.includes(gf("ko", "site.defaultNoteNeedle")) ||
    w.includes(gf("en", "site.defaultNoteNeedle"))
  );
}

export function splitScopeWarnings(warnings: string[], locale = "ko"): { notes: string[]; warnings: string[] } {
  return {
    notes: warnings.filter((w) => isSiteDefaultNote(w, locale)),
    warnings: warnings.filter((w) => !isSiteDefaultNote(w, locale)),
  };
}

/** Site-related items inside a site checklist (mirrors the server's GF_SITE_ITEM_SCOPE); other items stay reason-free. */
const GF_SITE_ITEM_SCOPE: Record<string, readonly string[]> = {
  "chk-technical-dd-checklist": ["tdd-01", "tdd-02"],
};

/**
 * True when an `na` on this item needs a written reason (server rejects `na` without a note).
 * Item-level: a site checklist requires it only on its site items (tdd-01, tdd-02); sub-track
 * extra checklists keep whole-checklist scope. Without an item id the checklist-level answer is returned.
 */
export function needsNaReason(scope: GfScope | null | undefined, checklistId: string, itemId?: string): boolean {
  if (!scope?.na_reason_checklists.includes(checklistId)) return false;
  const siteItems = GF_SITE_ITEM_SCOPE[checklistId];
  if (siteItems && !scope.extra_checklists.includes(checklistId))
    return itemId === undefined || siteItems.includes(itemId);
  return true;
}

export function validateNaReason(note: string, locale = "ko"): string | null {
  return note.trim() ? null : gf(locale, "validate.naReason");
}

export interface SiteFormInput {
  value: boolean | null;
  rationale: string;
}

export function validateSiteForm(f: SiteFormInput, locale = "ko"): string | null {
  if (f.value === null) return gf(locale, "validate.siteValue");
  if (!f.rationale.trim()) return gf(locale, "validate.siteRationale");
  return null;
}

export function validateOptIn(note: string, locale = "ko"): string | null {
  return note.trim() ? null : gf(locale, "validate.migrationNote");
}

/** What the site-confirmation form still lacks, in field order (empty when submittable). */
export function siteFormMissing(f: SiteFormInput, locale = "ko"): string[] {
  const missing: string[] = [];
  if (f.value === null) missing.push(gf(locale, "missing.siteValue"));
  if (!f.rationale.trim()) missing.push(gf(locale, "missing.rationale"));
  return missing;
}

/** Readable Korean text for any non-2xx greenfield-scope POST outcome. */
export function scopeErrorText(
  code: string | undefined,
  status: number | undefined,
  message: string,
  locale = "ko",
): string {
  const known = (key: string, params: Record<string, string | number> = {}) => gf(locale, `errors.${key}`, params);
  switch (code) {
    case "no_run":
      return known("no_run");
    case "human_only":
      return known("human_only");
    case "role_required":
      return known("role_required");
    case "not_greenfield":
      return known("not_greenfield");
    case "already_opted_in":
      return known("already_opted_in");
    case "not_found":
      return known("not_found");
    case "write_rejected":
      return known("write_rejected", { message });
    case "invalid_request":
      return known("invalid_request", { message });
    default:
      return status === 401 || status === 403 ? known("unauthorized") : message || known("submit_failed");
  }
}

// ── Workspace scope (ADR-0160 addendum b; design 2026-10-12 sections 6A / 6B) ──────────────────────
// Types mirror the server payload (`greenfield_scope.workspace_scope` and `domains[].items[].scope`).

export type WsCode = "A" | "R" | "X" | "N";

export interface WsPointer {
  checklist_id: string;
  item_id: string;
  stage: string;
  in_s9: boolean;
  status: string | null;
  judged: boolean;
  assessed_by: string | null;
  assessed_at: string | null;
}

export interface WsItemScope {
  checklist_id: string;
  item_id: string;
  overlay_code: WsCode | "C" | null;
  /** Effective code after the site rule (C) and the replacement fallback. */
  code: WsCode;
  judgeable: boolean;
  reading: string | null;
  reason: string | null;
  note: string | null;
  replaced_by: WsPointer[];
  fallback: "missing_from_overlay" | "unapproved" | "replacement_not_judged" | null;
  rule: "overlay" | "site_rule" | "fail_closed";
  steps: number[];
}

export interface WsStepTag {
  step: number;
  purpose: string;
  in_scope: boolean;
  reason: string | null;
  pointers: Array<{ checklist_id: string; item_id: string; stage: string; status: string | null; judged: boolean }>;
}

export interface WsPlanRow {
  step: number;
  purpose: string;
  in_scope: boolean;
  reason: string | null;
  artefact: string | null;
  status: "recorded" | "not_recorded" | "not_tracked";
  detail: string | null;
}

export interface WsPrevious {
  checklist_id: string;
  item_id: string;
  code: "X" | "N";
  status: string;
  assessed_by: string | null;
  assessed_at: string | null;
  stays_unmet: boolean;
}

export interface WsView {
  active: true;
  overlay_version: string;
  scope_key: string;
  tab_labels: Record<string, { en: string; ko: string }>;
  step_tabs: Record<string, WsStepTag[]>;
  plan_readiness: WsPlanRow[];
  previous_scope: WsPrevious[];
  counts: { judged: number; judgeable: number; workspace_judgeable: number; excluded: number; mandatory_unmet: number };
}

/** Minimal shape of a domain tab as the S9 view consumes it. */
export interface WsDomainLike {
  domain: string;
  checklistId: string;
  title: string;
  counted?: boolean;
  counted_reason?: string;
  items: Array<{ id: string; state: { status: string } | null; scope?: WsItemScope }>;
}

/** Key of the virtual last tab (steps 4/5/6 status rows). */
export const PLAN_READINESS_KEY = "plan_readiness";

const EXTRA_TAB_KEY: Record<string, string> = {
  "chk-rbd-technology-checklist": "rbd_technology",
  "chk-entity-formation-checklist": "entity_formation",
  // ADR-0167: a business_unit project reads the business-unit set in the same overlay tab slot.
  "chk-business-unit-formation-checklist": "entity_formation",
};

export function workspaceView(scope: GfScope | null | undefined): WsView | null {
  return scope?.workspace_scope?.active ? scope.workspace_scope : null;
}

/** Overlay tab key of a domain tab: the seven domains use their own key, sub-track extras map by checklist id. */
export function tabKeyOf(domain: Pick<WsDomainLike, "domain" | "checklistId">): string {
  return EXTRA_TAB_KEY[domain.checklistId] ?? domain.domain;
}

/** Tab title: the overlay's interim greenfield label while the workspace scope is active, otherwise the shared Korean label. */
export function tabLabel(
  scope: GfScope | null | undefined,
  d: Pick<WsDomainLike, "domain" | "checklistId" | "title">,
  locale = "ko",
): string {
  // The overlay's entity_formation label says "법인"; a business-unit project keeps its own title.
  if (d.checklistId === "chk-business-unit-formation-checklist") return d.title;
  const ws = workspaceView(scope);
  const overlay = ws?.tab_labels[tabKeyOf(d)];
  const fromOverlay = overlay ? ((overlay as Record<string, string>)[locale] ?? overlay.ko) : undefined;
  // i18n (T3-6): domain fallback is a `common.ddDomain.*` key; overlay titles stay payload Korean.
  return fromOverlay || DD_DOMAIN_KEY[d.domain] || d.title;
}

export function planReadinessLabel(scope: GfScope | null | undefined, locale = "ko"): string {
  // i18n (T3-6): overlay label stays payload Korean; the fallback is a common.gf.* key.
  const overlay = workspaceView(scope)?.tab_labels[PLAN_READINESS_KEY];
  return (
    (overlay ? ((overlay as Record<string, string>)[locale] ?? overlay.ko) : undefined) || GF_HEADING_KEY.planReadiness
  );
}

export interface StepTagView {
  step: number;
  label: string;
  inScope: boolean;
  /** Text label for the scope state (never colour only). */
  stateText: string;
  icon: string;
  reason: string | null;
}

/** Procedure steps a tab serves, each with its in-scope / out-of-scope text. Empty when the tab serves no step. */
export function tabStepTags(
  scope: GfScope | null | undefined,
  d: Pick<WsDomainLike, "domain" | "checklistId">,
  locale = "ko",
): StepTagView[] {
  const ws = workspaceView(scope);
  const tags = ws?.step_tabs[tabKeyOf(d)] ?? [];
  return tags.map((t) => ({
    step: t.step,
    label: GF_DD_STEP_KEY[t.step] ?? t.purpose, // i18n: common.gfDdStep.* key — resolve at render
    inScope: t.in_scope,
    stateText: gf(locale, t.in_scope ? "scope.inside" : "scope.outside"),
    icon: t.in_scope ? "✓" : "—",
    reason: t.in_scope ? null : t.reason,
  }));
}

export interface CodeMeta {
  code: WsCode;
  icon: string;
  label: string;
  hint: string;
}

/** Code badge of an item. A `C` cell (site rule) shows the resolved code plus the rule that decided it. */
export function codeMeta(sc: WsItemScope, locale = "ko"): CodeMeta & { ruleText: string | null } {
  const base = {
    icon: sc.code === "A" ? "●" : sc.code === "R" ? "◐" : sc.code === "X" ? "⇄" : "⊘",
    label: gf(locale, `code.${sc.code}.label`),
    hint: gf(locale, `code.${sc.code}.hint`),
  };
  const ruleText =
    sc.rule === "site_rule"
      ? gf(locale, "code.siteRule")
      : sc.rule === "fail_closed"
        ? gf(locale, "code.failClosed")
        : null;
  return { code: sc.code, ...base, ruleText };
}

export interface ItemSplit<T> {
  judgeable: T[];
  excluded: T[];
}

/** Judgeable rows go to the judgement table; N / X rows that are not judgeable go to the collapsed "excluded by track rule" list. */
export function splitItems<T extends { scope?: WsItemScope }>(items: T[]): ItemSplit<T> {
  const out: ItemSplit<T> = { judgeable: [], excluded: [] };
  for (const i of items) (i.scope && !i.scope.judgeable ? out.excluded : out.judgeable).push(i);
  return out;
}

export function isJudgedStatus(item: { state: { status: string } | null }): boolean {
  return !!item.state && item.state.status !== "pending";
}

/** "x of y in this tab" — judged / judgeable inside one tab; the grand total is NOT restated here. */
export function tabCounts(d: WsDomainLike): { judged: number; judgeable: number; excluded: number } {
  const { judgeable, excluded } = splitItems(d.items);
  return { judged: judgeable.filter(isJudgedStatus).length, judgeable: judgeable.length, excluded: excluded.length };
}

/** Non-blocking notice for a tab that is judgeable but outside the completion count (projects created before 2026-10-01). */
export function notCountedNotice(
  d: Pick<WsDomainLike, "counted" | "counted_reason">,
  locale = "ko",
): { text: string } | null {
  // The backend counted_reason is English; the sentence is derived from counted:false and the raw string is never rendered.
  if (d.counted !== false) return null;
  return { text: gf(locale, "notCounted") };
}

/** Where the single "Judged X / Y" line lives: the scope panel for RBD / IV with an active workspace scope, otherwise the stage header. */
export function countLocation(scope: GfScope | null | undefined): "panel" | "header" {
  const named = scope?.sub_track_class === "existing_business_rbd" || scope?.sub_track_class === "intra_venture";
  return named && workspaceView(scope) ? "panel" : "header";
}

export interface JudgedLine {
  judged: number;
  /** Y per design section 5: the seven-domain judgeable set. */
  judgeable: number;
  excluded: number;
  mandatoryUnmet: number;
  /** Judged / judgeable in the sub-track extra checklists, shown beside the line (not mixed into X / Y). */
  extra: { judged: number; judgeable: number } | null;
  /** Number of X (replaced by another checklist item) rows in the counted tabs; the helper sentence shows only when > 0. */
  replacedCount: number;
  text: string;
}

export const REPLACED_JUDGED_HELP = catalogText("ko", "components.greenfieldDdView.replaced.judgedHelp");
export const REPLACED_PENDING_NOTE = catalogText("ko", "components.greenfieldDdView.replaced.pendingNote");
export const replacedJudgedHelp = (locale = "ko"): string => gf(locale, "replaced.judgedHelp");
export const replacedPendingNote = (locale = "ko"): string => gf(locale, "replaced.pendingNote");

/** X rows across the given tabs. */
export function countReplaced(domains: WsDomainLike[]): number {
  return domains.reduce((n, d) => n + d.items.filter((i) => i.scope?.code === "X").length, 0);
}

/** True when no replacement pointer is decisive (pass/fail) yet, so the original item is still judgeable. */
export function replacementUndecided(sc: WsItemScope): boolean {
  return sc.code === "X" && !sc.replaced_by.some((p) => p.status === "pass" || p.status === "fail");
}

/**
 * The single completion line. Y = `workspace_judgeable` (design section 5); X is counted from the
 * counted workspace tabs so numerator and denominator cover the same items. Sub-track extra
 * checklists are reported beside it, never silently mixed in.
 */
export function judgedLine(
  scope: GfScope | null | undefined,
  domains: WsDomainLike[],
  locale = "ko",
): JudgedLine | null {
  const ws = workspaceView(scope);
  if (!ws) return null;
  const workspaceTabs = domains.filter((d) => !EXTRA_TAB_KEY[d.checklistId] && d.counted !== false);
  const judged = workspaceTabs.reduce((n, d) => n + splitItems(d.items).judgeable.filter(isJudgedStatus).length, 0);
  const judgeable = ws.counts.workspace_judgeable;
  const extraJudgeable = ws.counts.judgeable - ws.counts.workspace_judgeable;
  const extraJudged = Math.max(0, ws.counts.judged - judged);
  const extra = extraJudgeable > 0 ? { judged: extraJudged, judgeable: extraJudgeable } : null;
  const text = gf(locale, "line.judged", { judged, judgeable });
  return {
    judged,
    judgeable,
    excluded: ws.counts.excluded,
    mandatoryUnmet: ws.counts.mandatory_unmet,
    extra,
    replacedCount: countReplaced(workspaceTabs),
    text,
  };
}

export function statusText(status: string | null | undefined, locale = "ko"): string {
  const key = status ?? "pending";
  const known = ["pending", "pass", "fail", "na", "waived"].includes(key);
  return known ? gf(locale, `status.${key}`) : String(status);
}

/** Read-only line for a "Replaced by" pointer: where it is judged and what is recorded there. */
export function pointerText(p: WsPointer, locale = "ko"): string {
  const where = p.in_s9 ? gf(locale, "pointer.inS9") : p.stage;
  const who = p.assessed_by
    ? gf(locale, "pointer.byFormat", {
        who: `${p.assessed_by}${p.assessed_at ? ` · ${p.assessed_at.slice(0, 10)}` : ""}`,
      })
    : "";
  const state = p.judged
    ? gf(locale, "pointer.judged", { status: statusText(p.status, locale), by: who })
    : gf(locale, "pointer.notJudged");
  return gf(locale, "pointer.template", {
    checklist: p.checklist_id.replace(/^chk-/, "").replace(/-checklist$/, ""),
    item: p.item_id,
    where,
    state,
  });
}

export const PLAN_STATUS_TEXT: Record<WsPlanRow["status"], { icon: string; text: string }> = {
  recorded: { icon: "✓", text: catalogText("ko", "components.greenfieldDdView.planStatus.recorded") },
  not_recorded: { icon: "○", text: catalogText("ko", "components.greenfieldDdView.planStatus.not_recorded") },
  not_tracked: { icon: "—", text: catalogText("ko", "components.greenfieldDdView.planStatus.not_tracked") },
};
export function planStatusText(status: WsPlanRow["status"], locale = "ko"): { icon: string; text: string } {
  return { ...PLAN_STATUS_TEXT[status], text: gf(locale, `planStatus.${status}`) };
}

/** In-page link of a plan-readiness artefact (steps 4 and 5 have one; step 6 is not tracked in the system). */
export function planArtefactHref(step: number): string | null {
  if (step === 4) return "#dd-findings";
  if (step === 5) return "#gate-decision-dd";
  return null;
}

export interface OptInPreviewLike {
  eligible: boolean;
  reason: string | null;
  before: { judged: number; judgeable: number };
  after: { judged: number; judgeable: number; workspace_judgeable: number; excluded: number };
  moves_to_previous_scope: WsPrevious[];
  fails_stay_unmet: WsPrevious[];
}

/** Before / after numbers for the opt-in dialog (all derived from the server preview; nothing is computed client-side). */
export function optInPreviewLines(p: OptInPreviewLike, locale = "ko"): string[] {
  return [
    gf(locale, "optIn.before", { judged: p.before.judged, judgeable: p.before.judgeable }),
    gf(locale, "optIn.after", { judged: p.after.judged, judgeable: p.after.judgeable, excluded: p.after.excluded }),
    gf(locale, "optIn.moved", { count: p.moves_to_previous_scope.length }),
    gf(locale, "optIn.fails", { count: p.fails_stay_unmet.length }),
  ];
}

/** The opt-in is only offered when the server says it is eligible; an empty note blocks the dialog submit. */
export function canOfferWorkspaceOptIn(p: Pick<OptInPreviewLike, "eligible"> | null | undefined): boolean {
  return !!p && p.eligible;
}

export function validateMigrationNote(note: string, locale = "ko"): string | null {
  return note.trim() ? null : gf(locale, "validate.migrationNote");
}

/** aria-live text announcing a changed count; empty when nothing changed. */
export function countAnnouncement(line: JudgedLine | null, locale = "ko"): string {
  return line
    ? gf(locale, "announce", { text: line.text, mandatory: line.mandatoryUnmet, excluded: line.excluded })
    : "";
}

/** Out-of-scope procedure steps for the panel's one-line summary (step number, label, reason when the overlay gave one). */
export function outOfScopeSteps(
  scope: GfScope,
  locale = "ko",
): Array<{ step: number; label: string; reason: string | null }> {
  const reasons = new Map<number, string | null>();
  const ws = workspaceView(scope);
  if (ws) {
    for (const tags of Object.values(ws.step_tabs))
      for (const t of tags) if (!t.in_scope) reasons.set(t.step, t.reason);
    for (const r of ws.plan_readiness) if (!r.in_scope) reasons.set(r.step, r.reason);
  }
  return [...scope.excluded_steps]
    .sort((a, b) => a - b)
    .map((step) => ({
      step,
      label: GF_DD_STEP_KEY[step] ?? gf(locale, "scope.stepFallback", { step }),
      reason: reasons.get(step) ?? null,
    })); // i18n: key — resolve at render
}

// ── People/organization plan readiness (what the greenfield panel leads with) ─────────────────────────

export interface PeopleStepView {
  step: number;
  label: string;
  /** Text status, never colour only. */
  text: string;
  icon: string;
  detail: string | null;
}

export interface PeoplePlanView {
  heading: string;
  /** Index of the hr domain tab in `domains` (the link target); null when the payload has no hr tab. */
  tabIndex: number | null;
  tabLabel: string;
  /** Judged x / y of the hr tab's own items, shown even when the tab is outside the completion count. */
  judged: number;
  judgeable: number;
  /** True when the tab is not part of the completion count (pre-cutoff project): the x / y is a reference value. */
  reference: boolean;
  steps: PeopleStepView[];
}

/** Step 2 (talent pipeline) and step 6 (core-team readiness) status; step 6 keeps the 'not tracked in system' wording. */
export function peoplePlanView(
  scope: GfScope | null | undefined,
  domains: WsDomainLike[],
  locale = "ko",
): PeoplePlanView | null {
  if (!scope || !showSubTrackPanel(scope)) return null;
  const idx = domains.findIndex((d) => d.domain === "hr");
  const hr = idx >= 0 ? (domains[idx] ?? null) : null;
  const ws = workspaceView(scope);
  const c = hr ? tabCounts(hr) : { judged: 0, judgeable: 0 };
  const steps: PeopleStepView[] = [];
  if (ws) {
    const tagged = new Map<number, WsStepTag>();
    for (const tags of Object.values(ws.step_tabs)) for (const t of tags) tagged.set(t.step, t);
    const t2 = tagged.get(2);
    if (t2) {
      const pts = t2.pointers;
      const judged = pts.filter((p) => p.judged).length;
      steps.push({
        step: 2,
        label: GF_DD_STEP_KEY["2"] ?? t2.purpose, // i18n: key — resolve at render
        text: t2.in_scope
          ? pts.length
            ? gf(locale, "scope.insideJudged", { judged, total: pts.length })
            : gf(locale, "scope.inside")
          : gf(locale, "scope.outside"),
        icon: t2.in_scope ? "✓" : "—",
        detail: t2.in_scope ? null : t2.reason,
      });
    }
    const row6 = ws.plan_readiness.find((r) => r.step === 6);
    if (row6) {
      const st = planStatusText(row6.status, locale);
      steps.push({
        step: 6,
        label: GF_DD_STEP_KEY["6"] ?? row6.purpose, // i18n: key — resolve at render
        text: row6.in_scope ? st.text : gf(locale, "scope.outside"),
        icon: row6.in_scope ? st.icon : "—",
        detail: row6.in_scope ? row6.detail : row6.reason,
      });
    }
  }
  return {
    heading: gf(locale, "people.heading"),
    tabIndex: hr ? idx : null,
    tabLabel: hr ? tabLabel(scope, hr, locale) : gf(locale, "people.tabLabel"),
    judged: c.judged,
    judgeable: c.judgeable,
    reference: !!hr && notCountedNotice(hr, locale) !== null,
    steps,
  };
}
