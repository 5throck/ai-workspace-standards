// Pure view helpers for the deal overview page (design 2026-10-11-deal-overview-ui-refinement).
// Client-safe, no React. Every new Korean string below is INTERIM-WORDING (design O-1).
import type { FactState, KeyFact, NextAction } from "./deal-overview.ts";
import { catalogText } from "./localization/prose.ts";

export type RailStatus = "complete" | "current" | "skipped" | "pending";

/** Process stage statuses -> the four rail states (blocked/locked/terminated read as not yet reached). */
export function railStatusFromStages(
  stages: ReadonlyArray<{ id: string; status: string }>,
): Record<string, RailStatus> {
  const out: Record<string, RailStatus> = {};
  for (const s of stages) {
    out[s.id] =
      s.status === "complete"
        ? "complete"
        : s.status === "current"
          ? "current"
          : s.status === "skipped"
            ? "skipped"
            : "pending";
  }
  return out;
}

export interface NextActionCopy {
  /** The sentence naming what to do. */
  what: string;
  /** Why this is the next step. */
  why: string;
  /** Specific primary-button label. */
  cta: string;
}

export function nextActionCopy(a: NextAction, locale = "ko"): NextActionCopy {
  const r = a.reason;
  const t = (key: string, params: Record<string, string | number> = {}): string =>
    catalogText(locale, `components.dealOverviewView.${key}`, params);
  switch (a.type) {
    case "record_artifact": {
      const verb = t("nextAction.recordArtifact.verb");
      return {
        what: a.subject.endsWith(verb) ? a.subject : t("nextAction.recordArtifact.what", { subject: a.subject }),
        why:
          r.type === "artifact_missing"
            ? t("nextAction.recordArtifact.why", {
                stageId: r.stageId,
                stageName: r.stageName,
                done: r.done,
                total: r.total,
              })
            : "",
        cta: t("nextAction.recordArtifact.cta", { buttonTarget: a.buttonTarget }),
      };
    }
    case "request_gate_decision":
      return {
        what: t("nextAction.requestGateDecision.what", { subject: a.subject }),
        why: t("nextAction.requestGateDecision.why", { subject: a.subject }),
        cta: t("nextAction.requestGateDecision.cta", { subject: a.subject }),
      };
    case "await_countersign":
      // Resolved through the catalog (pages.dealOverview.awaitCountersign*) by the page.
      return { what: "", why: "", cta: "" };
    case "advance_stage":
      return {
        what: t("nextAction.advanceStage.what", { subject: a.subject }),
        why:
          r.type === "stage_complete"
            ? t("nextAction.advanceStage.why", { stageId: r.stageId, stageName: r.stageName })
            : "",
        cta: t("nextAction.advanceStage.cta", { buttonTarget: a.buttonTarget }),
      };
    case "resolve_hold":
      return {
        what: t("nextAction.resolveHold.what", { subject: a.subject }),
        why: t("nextAction.resolveHold.why"),
        cta: t("nextAction.resolveHold.cta", { subject: a.subject }),
      };
  }
}

export function holdAgeText(ageDays: number | null, locale = "ko"): string | null {
  if (ageDays == null) return null;
  return ageDays === 0
    ? catalogText(locale, "components.dealOverviewView.hold.today")
    : catalogText(locale, "components.dealOverviewView.hold.days", { days: ageDays });
}

// INTERIM-WORDING
export const FACT_LABEL: Record<KeyFact["key"], string> = {
  attractiveness: catalogText("ko", "components.dealOverviewView.factLabel.attractiveness"),
  synergy: catalogText("ko", "components.dealOverviewView.factLabel.synergy"),
  track: catalogText("ko", "components.dealOverviewView.factLabel.track"),
  gate: catalogText("ko", "components.dealOverviewView.factLabel.gate"),
  project: catalogText("ko", "components.dealOverviewView.factLabel.project"),
};

export interface FactView {
  key: KeyFact["key"];
  label: string;
  state: FactState;
  text: string;
  note: string | null;
  href: string | null;
  linkText: string | null;
}

// INTERIM-WORDING: pending/missing/none wording.
export function factView(f: KeyFact, stageName: (id: string) => string | null, locale = "ko"): FactView {
  const dv = (suffix: string, params: Record<string, string | number> = {}) =>
    catalogText(locale, `components.dealOverviewView.${suffix}`, params);
  const base = { key: f.key, label: dv(`factLabel.${f.key}`), state: f.state, href: f.href ?? null };
  switch (f.state) {
    case "pending": {
      const at = f.applicableFromStage;
      return {
        ...base,
        text: at
          ? dv("factValue.decideAtStage", { stage: `${at}${stageName(at) ? ` ${stageName(at)}` : ""}` })
          : f.value.text,
        note: null,
        href: null,
        linkText: null,
      };
    }
    case "missing":
      return { ...base, text: f.value.text, note: null, linkText: f.href ? dv("factValue.goToRecord") : null };
    case "none":
      return {
        ...base,
        text: dv("factValue.noneText", { value: f.value.text, note: f.note ?? dv("factValue.noDecision") }),
        note: null,
        linkText: f.href ? dv("factValue.openDecision") : null,
      };
    case "value":
      return {
        ...base,
        text: f.value.text,
        note: f.note,
        linkText: f.key === "gate" && f.href ? dv("factValue.openDecision") : null,
      };
  }
}

/** Decision -> visual kind for gate chips (icon + text, never colour alone). */
export function gateChipKind(decision: string): "go" | "kill" | "hold" {
  return decision === "go" ? "go" : decision === "kill" ? "kill" : "hold";
}

/** Latest hold decision timestamp per gate from a gate-decisions `history` (DESC by decided_at). */
export function holdDatesFromHistory(
  history: ReadonlyArray<{ gate: string; decision: string; decided_at: string }> | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of history ?? []) if (h.decision === "hold" && !(h.gate in out)) out[h.gate] = h.decided_at;
  return out;
}

export function documentTitle(name: string | null, eyebrow: string): string {
  return name ? `${name} - ${eyebrow}` : eyebrow;
}
