// Deal overview data model (design 2026-10-11-deal-overview-and-s3-deal-scope).
// Pure and client-safe: no DB. The page passes already-fetched process/opportunity data.
import { dealStageHref, OPPORTUNITY_STATUS_STAGE } from "./deal-links.ts";
import { ageInDays, gateHoldHref, type HoldSrc } from "./inbox.ts";
import { DECISION_LABEL_KEY, GATE_LABEL_KEY } from "./label-keys.ts";
import { displayOrNotRecorded, localizeRequirement } from "./labels.ts";
import { trackKeysText } from "./label-keys.ts";
import { STAGE_META, type StageMetaId } from "./stage-meta.ts";
import { catalogText } from "./localization/prose.ts";

export interface OverviewOpportunity {
  /** Opportunity name (GET /api/opportunities/{id} returns it via SELECT *). */
  name?: string | null;
  status: string | null;
  attractiveness_score: number | null;
  synergy_score: number | null;
  synergy_score_confirmed_at?: string | null;
}

export interface OverviewProcess {
  currentStage: string | null;
  nextStage?: string | null;
  blockers: string[];
  requiredArtifacts: string[];
  gateStatus?: Record<string, string>;
  /** ADR-0186: gates whose recorded IC GO still waits for a second reviewer (project carrier only). */
  awaitingCountersign?: string[];
  track: string | null;
  subTrack?: string | null;
  terminated?: boolean;
  /** Project carrier name (GET /api/projects/{id}/process `project.project_name`); wins over the opportunity name. */
  projectName?: string | null;
  /** Linked project id (opportunity process `projectId`), for the optional "project" fact. */
  projectId?: string | null;
  /** Engine marker (ADR-0095): the S1–S7 carrier scope is complete/skipped and the deal awaits promotion. */
  carrierScopeFinished?: boolean;
  /** Process response stages; `requiredArtifacts` feeds the previous/next flow artifact lists. */
  stages?: Array<{ id: string; status?: string; requiredArtifacts?: string[] }>;
  /** Carrier whose gate decisions the process reflects; a promoted deal is evaluated on its project (default: opportunity, id = dealId). */
  carrier?: { type: "opportunity" | "project"; id: string };
}

/** `decidedAt` (ISO) is the hold decision timestamp; the page takes it from the gate-decisions list. */
export type OverviewHold = Pick<HoldSrc, "entityType" | "entityId" | "gate"> & { decidedAt?: string | null };

export interface CompletionItem {
  label: string;
  done: boolean;
  /** True for the first not-done item only. */
  isNext: boolean;
}

export type FactState = "value" | "pending" | "missing" | "none";

export interface KeyFact {
  key: "attractiveness" | "synergy" | "track" | "gate" | "project";
  value: { text: string; empty: boolean };
  note: string | null;
  state: FactState;
  /** Where the value is recorded / decided (missing, none) or the target (project). */
  href?: string;
  /** For `pending`: the stage at which the value becomes applicable. */
  applicableFromStage?: StageMetaId;
}

export interface FlowEntry {
  id: string;
  name: string;
  /** Stage required artifacts; empty when the process response carried no metadata. */
  artifacts: string[];
}

export type NextActionType =
  "record_artifact" | "request_gate_decision" | "advance_stage" | "resolve_hold" | "await_countersign";
export type NextActionReason =
  | { type: "artifact_missing"; stageId: string; stageName: string; done: number; total: number }
  | { type: "gate_pending"; gate: string; gateLabel: string; stageId: string }
  | { type: "awaiting_countersign"; gate: string; gateLabel: string; stageId: string }
  | { type: "stage_complete"; stageId: string; stageName: string }
  | { type: "hold"; gate: string; gateLabel: string; heldSince: string | null; ageDays: number | null };

export interface NextAction {
  type: NextActionType;
  /** What the action is about: the artifact label, gate label or next stage name. */
  subject: string;
  reason: NextActionReason;
  href: string;
  /** Name of the stage or gate the button leads to. */
  buttonTarget: string;
}

export interface DealOverview {
  identity: {
    name: string;
    statusLabel: string | null;
    stage: { id: string; name: string } | null;
    terminated: boolean;
  };
  currentStage: { id: string; name: string; objective: string } | null;
  /** Input/Output strip around the current stage (null side = none). */
  flow: { previous: FlowEntry | null; current: string | null; next: FlowEntry | null };
  /** Exactly one primary action, or null with a status sentence in `statusText`. */
  nextAction: NextAction | null;
  statusText: string | null;
  completion: CompletionItem[];
  completionCounts: { done: number; total: number };
  /** Blockers that match no required artifact. */
  otherBlockers: string[];
  facts: KeyFact[];
  /** The next applicable gate without a GO yet (also shown as the "gate" fact). */
  nextGate: { gate: string; gateLabel: string; href: string } | null;
  gates: Array<{ gate: string; gateLabel: string; decision: string; decisionLabel: string }>;
  holds: Array<{ gate: string; gateLabel: string; href: string; heldSince: string | null; ageDays: number | null }>;
}

export const NEXT_ACTION_LABEL = catalogText("ko", "components.dealOverviewView.status.promotionSubject");
export const SYNERGY_UNCONFIRMED_NOTE = catalogText("ko", "components.dealOverviewView.factNote.synergyUnconfirmed");
export const FACT_PENDING_NOTE = catalogText("ko", "components.dealOverviewView.factNote.pending");
export const FACT_NONE_NOTE = catalogText("ko", "components.dealOverviewView.factNote.none");
export const PROJECT_FACT_FALLBACK = catalogText("ko", "components.dealOverviewView.factNote.projectFallback");
export const OPPORTUNITY_STATUS_LABEL: Record<string, string> = {
  identified: catalogText("ko", "components.dealOverview.statusLabel.identified"),
  assessed: catalogText("ko", "components.dealOverview.statusLabel.assessed"),
  selected: catalogText("ko", "components.dealOverview.statusLabel.selected"),
  dropped: catalogText("ko", "components.dealOverview.statusLabel.dropped"),
};

const stageName = (id: string | null | undefined, locale = "ko"): string | null => {
  if (!id) return null;
  const fallback = STAGE_META.find((s) => s.id === id)?.name ?? null;
  const key = `payload.stage_names.${id}`;
  const text = catalogText(locale, key);
  return text !== key ? text : fallback;
};

const stageObjective = (id: string | null | undefined, locale = "ko"): string | null => {
  if (!id) return null;
  const fallback = STAGE_META.find((s) => s.id === id)?.objective ?? null;
  const key = `payload.stage_objectives.${id}`;
  const text = catalogText(locale, key);
  return text !== key ? text : fallback;
};

/** Stage the deal sits at: process stage first, else the status convention (identified=S2 ...). */
function resolveStage(opp: OverviewOpportunity, proc: OverviewProcess): string | null {
  if (proc.currentStage) return proc.currentStage;
  // Engine reports every applicable stage complete: the deal sits at its last stage. The status
  // convention is only a fallback for a process that carries no stage list (it read "S4" for a
  // finished project, journey review H3).
  const finished =
    !proc.terminated &&
    !!proc.stages?.length &&
    proc.stages.every((s) => s.status === "complete" || s.status === "skipped");
  const stages = proc.stages;
  if (finished && stages) {
    const last = [...stages].reverse().find((s) => s.status === "complete");
    if (last) return last.id;
  }
  return opp.status ? (OPPORTUNITY_STATUS_STAGE[opp.status] ?? null) : null;
}

/** Engine-reported journey complete (no current stage, nothing left). */
function journeyFinished(proc: OverviewProcess): boolean {
  return (
    !proc.terminated &&
    !proc.currentStage &&
    !!proc.stages?.length &&
    proc.stages.every((s) => s.status === "complete" || s.status === "skipped")
  );
}

/** An artifact is not done while a blocker names it (either text contains the other). */
export function isArtifactDone(artifact: string, blockers: readonly string[], locale = "ko"): boolean {
  const a = localizeRequirement(artifact, locale);
  return !blockers.some((b) => {
    const lb = localizeRequirement(b, locale);
    return lb === a || lb.includes(a) || a.includes(lb);
  });
}

function flowEntry(proc: OverviewProcess, id: string | null | undefined, locale = "ko"): FlowEntry | null {
  const name = stageName(id, locale);
  if (!id || !name) return null;
  const artifacts = proc.stages?.find((s) => s.id === id)?.requiredArtifacts ?? [];
  return { id, name, artifacts: artifacts.map((a) => localizeRequirement(a, locale)) };
}

function heldAge(
  decidedAt: string | null | undefined,
  now: number,
): { heldSince: string | null; ageDays: number | null } {
  if (!decidedAt || Number.isNaN(Date.parse(decidedAt))) return { heldSince: null, ageDays: null };
  return { heldSince: decidedAt, ageDays: ageInDays(decidedAt, now) };
}

/** First gate from the current stage onward (track-filtered once the track is known) that has no GO yet. */
function findNextGate(stageId: string | null, track: string | null, gateStatus: Record<string, string>): string | null {
  const from = STAGE_META.find((s) => s.id === stageId)?.sequence ?? 1;
  for (const s of STAGE_META) {
    if (s.sequence < from) continue;
    if (track && !s.applicableTracks.includes(track as "greenfield" | "brownfield")) continue;
    for (const g of s.gateIds) if (gateStatus[g] !== "go") return g;
  }
  return null;
}

export function buildDealOverview(
  dealId: string,
  opp: OverviewOpportunity,
  proc: OverviewProcess,
  holds: readonly OverviewHold[] = [],
  now: number = Date.now(),
  locale = "ko",
): DealOverview {
  const stageId = resolveStage(opp, proc);
  const meta = STAGE_META.find((s) => s.id === stageId) ?? null;
  const metaName = meta ? stageName(meta.id, locale) : null;
  const metaObjective = meta ? stageObjective(meta.id, locale) : null;
  const prevId = meta && meta.sequence > 1 ? (STAGE_META[meta.sequence - 2]?.id ?? null) : null;
  const nextId: string | null = proc.nextStage ?? (meta && meta.onComplete !== "terminal" ? meta.onComplete : null);
  const gateStatus = proc.gateStatus ?? {};
  // Track-aware gate links (T-20261022-002): a brownfield pre_fs decision lives
  // on the S4 committee tab, greenfield on S5; unknown track keeps the S5 default.
  const carrier = proc.carrier ?? { type: "opportunity" as const, id: dealId };
  const gateHref = (gate: string) =>
    gateHoldHref({ entityType: carrier.type, entityId: carrier.id, gate, track: proc.track });

  const base = proc.requiredArtifacts.map((a) => ({
    label: localizeRequirement(a, locale),
    done: isArtifactDone(a, proc.blockers, locale),
  }));
  const firstOpen = base.findIndex((c) => !c.done);
  const completion: CompletionItem[] = base.map((c, i) => ({ ...c, isNext: i === firstOpen }));
  const completionCounts = { done: base.filter((c) => c.done).length, total: base.length };
  const otherBlockers = proc.blockers
    .filter((b) => proc.requiredArtifacts.every((a) => isArtifactDone(a, [b], locale)))
    .map((b) => localizeRequirement(b, locale));

  const holdRows = holds.map((h) => ({
    gate: h.gate,
    gateLabel: GATE_LABEL_KEY[h.gate] ?? h.gate,
    href: gateHoldHref({ ...h, track: proc.track }),
    ...heldAge(h.decidedAt, now),
  }));

  const nextGateId = findNextGate(stageId, proc.track, gateStatus);
  const nextGate = nextGateId
    ? { gate: nextGateId, gateLabel: GATE_LABEL_KEY[nextGateId] ?? nextGateId, href: gateHref(nextGateId) }
    : null;

  let nextAction: NextAction | null = null;
  let statusText: string | null = null;
  if (proc.terminated) statusText = catalogText(locale, "components.dealOverviewView.status.terminated");
  else if (journeyFinished(proc)) statusText = "pages.dealOverview.journeyFinished";
  else if (!stageId || !meta) statusText = catalogText(locale, "components.dealOverviewView.status.noStage");
  else {
    const stageHref = dealStageHref(dealId, stageId);
    const hold = holdRows[0];
    const stageGate = meta.gateIds.find((g) => gateStatus[g] !== "go");
    if (hold) {
      nextAction = {
        type: "resolve_hold",
        subject: hold.gateLabel,
        reason: {
          type: "hold",
          gate: hold.gate,
          gateLabel: hold.gateLabel,
          heldSince: hold.heldSince,
          ageDays: hold.ageDays,
        },
        href: hold.href,
        buttonTarget: hold.gateLabel,
      };
    } else if (proc.carrierScopeFinished) {
      // Review 2026-10-22 (journey F2): the S1–S7 scope is done — the next action
      // is PROMOTION, not the S8 artifact checklist or the fs gate (both belong to
      // the project carrier, unreachable before promotion). The engine's
      // opportunity-branch currentStage reads S8 here; the CTA must lead to the
      // track-final stage page that hosts PromotionPanel. Checked before
      // firstOpen because the engine reports S8's own artifacts as missing for a
      // finished but un-promoted carrier.
      const handoffStage = proc.track === "brownfield" ? "S7" : "S5";
      nextAction = {
        type: "advance_stage",
        subject: catalogText(locale, "components.dealOverviewView.status.promotionSubject"),
        reason: { type: "stage_complete", stageId, stageName: metaName ?? meta.name },
        href: dealStageHref(dealId, handoffStage),
        buttonTarget: catalogText(locale, "components.dealOverviewView.status.promotionCta"),
      };
    } else if (firstOpen >= 0) {
      nextAction = {
        type: "record_artifact",
        subject: base[firstOpen].label,
        reason: {
          type: "artifact_missing",
          stageId,
          stageName: metaName ?? meta.name,
          done: completionCounts.done,
          total: completionCounts.total,
        },
        href: stageHref,
        buttonTarget: `${meta.id} ${metaName ?? meta.name}`,
      };
    } else if (stageGate) {
      const label = GATE_LABEL_KEY[stageGate] ?? stageGate;
      if (proc.awaitingCountersign?.includes(stageGate))
        nextAction = {
          type: "await_countersign",
          subject: label,
          reason: { type: "awaiting_countersign", gate: stageGate, gateLabel: label, stageId },
          href: gateHref(stageGate),
          buttonTarget: label,
        };
      else
        nextAction = {
          type: "request_gate_decision",
          subject: label,
          reason: { type: "gate_pending", gate: stageGate, gateLabel: label, stageId },
          href: gateHref(stageGate),
          buttonTarget: label,
        };
    } else {
      const target = flowEntry(proc, nextId, locale);
      nextAction = {
        type: "advance_stage",
        subject: target?.name ?? metaName ?? meta.name,
        reason: { type: "stage_complete", stageId, stageName: metaName ?? meta.name },
        href: target ? dealStageHref(dealId, target.id) : stageHref,
        buttonTarget: target ? `${target.id} ${target.name}` : `${meta.id} ${metaName ?? meta.name}`,
      };
    }
  }

  // Facts. A value recorded in a later stage than the current one is "pending", not "missing".
  const seq = meta?.sequence ?? 0;
  const pendingBefore = (from: StageMetaId): StageMetaId | undefined =>
    seq > 0 && seq < (STAGE_META.find((s) => s.id === from)?.sequence ?? 0) ? from : undefined;
  const scoreFact = (
    key: "attractiveness" | "synergy",
    v: number | null,
    recordedAt: StageMetaId,
    note: string | null,
  ): KeyFact => {
    const shown = displayOrNotRecorded(v, locale);
    if (!shown.empty) return { key, value: shown, note, state: "value" };
    const from = pendingBefore(recordedAt);
    return from
      ? {
          key,
          value: { text: catalogText(locale, "components.dealOverviewView.factNote.pending"), empty: true },
          note: null,
          state: "pending",
          applicableFromStage: from,
        }
      : { key, value: shown, note: null, state: "missing", href: dealStageHref(dealId, recordedAt) };
  };
  const synergyConfirmed = !!opp.synergy_score_confirmed_at;
  // i18n (T3-6): track fact text is a " · "-joined key string; the page resolves it with resolveLabelTokens.
  const trackShown = displayOrNotRecorded(proc.track ? trackKeysText(proc.track, proc.subTrack ?? null) : null, locale);
  const trackFromStage = pendingBefore("S4");
  const facts: KeyFact[] = [
    scoreFact("attractiveness", opp.attractiveness_score, "S2", null),
    scoreFact(
      "synergy",
      opp.synergy_score,
      "S3",
      opp.synergy_score != null && !synergyConfirmed
        ? catalogText(locale, "components.dealOverviewView.factNote.synergyUnconfirmed")
        : null,
    ),
    !trackShown.empty
      ? { key: "track", value: trackShown, note: null, state: "value" }
      : trackFromStage
        ? {
            key: "track",
            value: { text: catalogText(locale, "components.dealOverviewView.factNote.pending"), empty: true },
            note: null,
            state: "pending",
            applicableFromStage: trackFromStage,
          }
        : { key: "track", value: trackShown, note: null, state: "missing", href: dealStageHref(dealId, "S4") },
  ];
  if (nextGate) {
    const decided = gateStatus[nextGate.gate];
    facts.push(
      decided
        ? {
            key: "gate",
            value: { text: `${nextGate.gateLabel} · ${DECISION_LABEL_KEY[decided] ?? decided}`, empty: false },
            note: null,
            state: "value",
            href: nextGate.href,
          }
        : {
            key: "gate",
            value: { text: nextGate.gateLabel, empty: false },
            note: catalogText(locale, "components.dealOverviewView.factNote.none"),
            state: "none",
            href: nextGate.href,
          },
    );
  }
  if (proc.projectId && proc.projectId !== dealId) {
    facts.push({
      key: "project",
      value: {
        text: proc.projectName ?? catalogText(locale, "components.dealOverviewView.factNote.projectFallback"),
        empty: false,
      },
      note: null,
      state: "value",
      href: `/deals/${encodeURIComponent(proc.projectId)}`,
    });
  }

  const name = proc.projectName?.trim() || opp.name?.trim() || "";
  return {
    identity: {
      name: name || displayOrNotRecorded(null, locale).text,
      statusLabel: opp.status
        ? Object.hasOwn(OPPORTUNITY_STATUS_LABEL, opp.status)
          ? catalogText(locale, `components.dealOverview.statusLabel.${opp.status}`)
          : null
        : null,
      stage: meta ? { id: meta.id, name: metaName ?? meta.name } : null,
      terminated: !!proc.terminated,
    },
    currentStage: meta
      ? { id: meta.id, name: metaName ?? meta.name, objective: metaObjective ?? meta.objective }
      : null,
    flow: {
      previous: flowEntry(proc, prevId, locale),
      current: meta ? (metaName ?? meta.name) : null,
      next: flowEntry(proc, nextId, locale),
    },
    nextAction,
    statusText,
    completion,
    completionCounts,
    otherBlockers,
    facts,
    nextGate,
    gates: Object.entries(gateStatus).map(([gate, decision]) => ({
      gate,
      gateLabel: GATE_LABEL_KEY[gate] ?? gate,
      decision,
      decisionLabel: DECISION_LABEL_KEY[decision] ?? decision,
    })),
    holds: holdRows,
  };
}

export type { StageMetaId };
