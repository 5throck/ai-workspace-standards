// Pending-decisions inbox read model (Wave U-1, design §4). It merges existing
// permission-scoped APIs into one list and NEVER decides anything: every item
// carries an href to the existing human-only control (confirm page, gate panel,
// closure modal host). Boundary #2 holds by construction — there is no write
// call in this module. Boundary #1: the sources are the caller's own
// permission-scoped endpoints, so nothing outside need-to-know is returned.
//
// Coverage note (U-1): sources with a per-user "open for me" filter today are
// decision proposals, gate HOLDs, S12 closure/transition blockers and unread
// notifications. Checklist approvals and transition requests have no list
// endpoint yet; they are the documented reason a read-only GET /api/inbox
// aggregation route may be added later (design §13).

import { gateDisplayName } from "./review/review-display.ts";
import { catalogText } from "./localization/prose.ts";

export type InboxKind = "gate_proposal" | "decision_proposal" | "gate_hold" | "closure_precondition" | "notification";

export type InboxSeverity = "high" | "medium" | "low";

export interface InboxItem {
  id: string;
  kind: InboxKind;
  dealId: string | null;
  entityType: "opportunity" | "project" | null;
  /** Gate id for gate proposals/HOLDs, so the detail pane can show ReviewBuckets. */
  gate?: string;
  dealName: string;
  stage: string | null;
  title: string;
  ageDays: number;
  severity: InboxSeverity;
  /** Existing human-only control or the source screen. */
  href: string;
  /** Clearly-labelled AI draft line; display only, never acts. */
  aiDraft?: string;
  /** ISO timestamp used for ordering/age. */
  createdAt: string;
}

// i18n: kind labels resolve through common.inbox.kind.* catalog keys at
// render time (app/inbox/page.tsx, components/InboxList.tsx) — this map only
// pins the key per kind (design 2026-10-23-i18n-ui-adoption).
export const KIND_LABEL_KEY: Record<InboxKind, string> = {
  gate_proposal: "common.inbox.kind.gateProposal",
  decision_proposal: "common.inbox.kind.decisionProposal",
  gate_hold: "common.inbox.kind.gateHold",
  closure_precondition: "common.inbox.kind.closurePrecondition",
  notification: "common.inbox.kind.notification",
};

/** Open decision items only (the sidebar badge). Unread notifications are counted by the top-bar bell instead. */
export const countOpenDecisions = (items: readonly InboxItem[]): number =>
  items.filter((i) => i.kind !== "notification").length;

export const SEVERITY_LABEL: Record<InboxSeverity, string> = {
  high: catalogText("ko", "components.inbox.severity.high"),
  medium: catalogText("ko", "components.inbox.severity.medium"),
  low: catalogText("ko", "components.inbox.severity.low"),
};

const SEVERITY_RANK: Record<InboxSeverity, number> = { high: 0, medium: 1, low: 2 };

// ---- raw source shapes (subset of the existing API payloads) --------------
export interface ProposalSrc {
  id: string;
  kind: string;
  entity_type: "opportunity" | "project";
  entity_id: string;
  stage_id: string | null;
  payload: Record<string, unknown>;
  rationale: string;
  via_client_id: string | null;
  status: string;
  expires_at: string;
  created_at: string;
}
export interface PipelineProjectSrc {
  projectId: string;
  projectNo: string;
  projectName: string | null;
  currentStage: string | null;
  blockers: string[];
}
export interface HoldSrc {
  entityType: "opportunity" | "project";
  entityId: string;
  label: string;
  gate: string;
  decision: string;
  decidedAt: string;
  ageDays: number;
  /** Carrier track (pipeline currentHolds) — only pre_fs splits its decision surface by track. */
  track?: string | null;
}
export interface PipelineSrc {
  projects: PipelineProjectSrc[];
  currentHolds: HoldSrc[];
}
export interface NotificationSrc {
  id: string;
  project_id: string | null;
  trigger_type: string;
  severity: "opportunity" | "warning" | "urgent" | "info" | "ops";
  payload: string;
  sent_at: string;
  read_at: string | null;
}

export interface InboxSources {
  proposals?: ProposalSrc[];
  pipeline?: PipelineSrc;
  notifications?: NotificationSrc[];
}

/**
 * Stage tab that hosts each gate's decision form (GateDecisionPanel or the S4
 * committee panel). The deal id is the carrier id (opportunity or project),
 * which the stage tabs resolve. Verified against the components: screening ->
 * SynergyResult (S3), pre_fs -> GreenfieldStage (S5), target_screening ->
 * brownfield ShortlistSection (S7), fs -> S8, dd -> S9, entity_ic/group_ic -> S11.
 */
export const GATE_STAGE_TAB: Record<string, string> = {
  screening: "s3",
  pre_fs: "s5",
  target_screening: "s7",
  fs: "s8",
  dd: "s9",
  entity_ic: "s11",
  group_ic: "s11",
};

/**
 * Track-aware tab resolution. Only pre_fs splits by track: a brownfield deal
 * records its pre_fs decision on the S4 committee panel (RouteDecisionStage) —
 * S5 is a TrackGate dead end for it and S6 hosts no decision panel, while the
 * greenfield pre_fs panel lives on S5 (T-20261022-002). Unknown/absent track
 * keeps the historical S5 destination.
 */
export function gateStageTab(gate: string, track?: string | null): string | undefined {
  if (gate === "pre_fs" && track === "brownfield") return "s4";
  return GATE_STAGE_TAB[gate];
}

/**
 * The query contract the target stage pages honour (2026-10-22 review F9 —
 * shared by every gateHoldHref consumer: the inbox, the deals board and the
 * deal overview): the decision surface is never the stage page's default
 * tab. S3 opens 의사결정 on ?tab=decision, S5 opens 검토·확정 on ?tab=review,
 * the brownfield S4 committee panel is ?tab=committee. Emit exactly these
 * values — the stage components are wired to them.
 */
function gateHoldAnchor(gate: string, track?: string | null): string {
  if (gate === "screening") return "?tab=decision";
  if (gate === "pre_fs") return track === "brownfield" ? "?tab=committee" : "?tab=review";
  return "";
}

export function gateHoldHref(h: Pick<HoldSrc, "entityType" | "entityId" | "gate" | "track">): string {
  const id = encodeURIComponent(h.entityId);
  const tab = gateStageTab(h.gate, h.track);
  if (tab) {
    // 리뷰어를 단계 페이지의 기본 탭이 아니라 결정면에 바로 착륙시킨다
    // (T-20261022-002, T-20261022-041, F9 — gateHoldAnchor의 쿼리 계약).
    return `/deals/${id}/${tab}${gateHoldAnchor(h.gate, h.track)}`;
  }
  return h.entityType === "project" ? `/projects/${id}/process` : `/opportunities/${id}`;
}

export function ageInDays(iso: string, now: number): number {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return 0;
  return Math.max(0, Math.floor((now - t) / 86_400_000));
}

function dealNameOf(pipeline: PipelineSrc | undefined, id: string): string {
  const p = pipeline?.projects.find((x) => x.projectId === id);
  return p ? (p.projectName ?? p.projectNo) : id;
}

function proposalTitle(p: ProposalSrc, locale = "ko"): string {
  if (p.kind === "gate_decision") {
    const gate = String(p.payload.gate ?? "");
    const dec = String(p.payload.decision ?? "").toUpperCase();
    return catalogText(locale, "components.inbox.proposalTitle.gateDecision", {
      gate: gateDisplayName(gate, locale),
      decision: dec,
    });
  }
  return catalogText(locale, "components.inbox.proposalTitle.generic", { kind: p.kind.replaceAll("_", " ") });
}

/** Deep link carried in the notification payload (same-origin path only); else the generic project fallback. */
function notificationHref(n: NotificationSrc): string {
  try {
    const parsed = JSON.parse(n.payload) as { href?: unknown };
    if (typeof parsed.href === "string" && parsed.href.startsWith("/") && !parsed.href.startsWith("//"))
      return parsed.href;
  } catch {
    /* payload is free text */
  }
  return n.project_id ? `/projects/${encodeURIComponent(n.project_id)}/process` : "/deals";
}

function notificationSummary(n: NotificationSrc): string {
  try {
    const parsed = JSON.parse(n.payload) as { message?: unknown; title?: unknown };
    const text = parsed.message ?? parsed.title;
    if (typeof text === "string" && text.trim()) return text.trim();
  } catch {
    /* payload is free text */
  }
  return n.trigger_type.replaceAll("_", " ");
}

/** Pure merge — unit-tested. Sorted by severity, then oldest first. */
export function buildInbox(src: InboxSources, nowMs: number = Date.now(), locale = "ko"): InboxItem[] {
  const items: InboxItem[] = [];
  for (const p of src.proposals ?? []) {
    if (p.status !== "pending") continue;
    const age = ageInDays(p.created_at, nowMs);
    const hoursLeft = (Date.parse(p.expires_at) - nowMs) / 3_600_000;
    items.push({
      id: `proposal:${p.id}`,
      kind: p.kind === "gate_decision" ? "gate_proposal" : "decision_proposal",
      dealId: p.entity_id,
      entityType: p.entity_type,
      gate: p.kind === "gate_decision" ? String(p.payload.gate ?? "") || undefined : undefined,
      dealName: dealNameOf(src.pipeline, p.entity_id),
      stage: p.stage_id,
      title: proposalTitle(p, locale),
      ageDays: age,
      severity: hoursLeft <= 24 ? "high" : "medium",
      href: `/proposals/${encodeURIComponent(p.id)}/confirm`,
      aiDraft: p.via_client_id && p.rationale ? p.rationale : undefined,
      createdAt: p.created_at,
    });
  }
  for (const h of src.pipeline?.currentHolds ?? []) {
    if (h.decision !== "hold") continue;
    items.push({
      id: `hold:${h.entityType}:${h.entityId}:${h.gate}`,
      kind: "gate_hold",
      dealId: h.entityId,
      entityType: h.entityType,
      gate: h.gate,
      dealName: h.label,
      stage: null,
      title: catalogText(locale, "components.inbox.holdTitle", { gate: gateDisplayName(h.gate, locale) }),
      ageDays: h.ageDays,
      severity: h.ageDays >= 14 ? "high" : h.ageDays >= 7 ? "medium" : "low",
      href: gateHoldHref(h),
      createdAt: h.decidedAt,
    });
  }
  for (const p of src.pipeline?.projects ?? []) {
    if (p.currentStage !== "S12" || p.blockers.length === 0) continue;
    items.push({
      id: `closure:${p.projectId}`,
      kind: "closure_precondition",
      dealId: p.projectId,
      entityType: "project",
      dealName: p.projectName ?? p.projectNo,
      stage: "S12",
      title: catalogText(locale, "components.inbox.closureTitle", { blocker: p.blockers[0] }),
      ageDays: 0,
      severity: "medium",
      href: `/projects/${encodeURIComponent(p.projectId)}/portfolio`,
      createdAt: new Date(nowMs).toISOString(),
    });
  }
  for (const n of src.notifications ?? []) {
    if (n.read_at !== null) continue;
    items.push({
      id: `notification:${n.id}`,
      kind: "notification",
      dealId: n.project_id,
      entityType: n.project_id ? "project" : null,
      dealName: n.project_id ? dealNameOf(src.pipeline, n.project_id) : "—",
      stage: null,
      title: notificationSummary(n),
      ageDays: ageInDays(n.sent_at, nowMs),
      severity: n.severity === "urgent" ? "high" : n.severity === "warning" ? "medium" : "low",
      href: notificationHref(n),
      createdAt: n.sent_at,
    });
  }
  return items.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || Date.parse(a.createdAt) - Date.parse(b.createdAt),
  );
}

export interface InboxLoadResult {
  items: InboxItem[];
  /** Kinds whose source failed — surfaced as an inline "could not load" row, never silent. */
  failed: Array<{ source: "proposals" | "pipeline" | "notifications"; message: string }>;
}

type Getter = <T>(path: string) => Promise<{ data: T }>;

/** Fetches every source in parallel; a failing source degrades to a failed[] entry. */
export async function loadInbox(get: Getter, nowMs: number = Date.now()): Promise<InboxLoadResult> {
  const [proposals, pipeline, notifications] = await Promise.allSettled([
    get<ProposalSrc[]>("/api/proposals?status=pending"),
    get<PipelineSrc>("/api/portfolio/pipeline"),
    get<NotificationSrc[]>("/api/notifications"),
  ]);
  const failed: InboxLoadResult["failed"] = [];
  const val = <T>(
    name: InboxLoadResult["failed"][number]["source"],
    r: PromiseSettledResult<{ data: T }>,
  ): T | undefined => {
    if (r.status === "fulfilled") return r.value.data;
    failed.push({ source: name, message: r.reason instanceof Error ? r.reason.message : String(r.reason) });
    return undefined;
  };
  const sources: InboxSources = {
    proposals: val("proposals", proposals),
    pipeline: val("pipeline", pipeline),
    notifications: val("notifications", notifications),
  };
  return { items: buildInbox(sources, nowMs), failed };
}
