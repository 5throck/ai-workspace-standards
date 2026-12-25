// greenfield-structure-view — pure view helpers for the greenfield S10 establishment
// structure (ADR-0160). Client-safe: no server or db imports. Mirrors the server rules in
// greenfield-structure.ts and capex-tranches.ts so the form can refuse early; the server stays
// the authority.
import { catalogText } from "./localization/prose.ts";
import { formatNumber } from "./format.ts";

function gsv(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.greenfieldStructureView.${suffix}`, params);
}

export type TrancheStatus = "planned" | "released" | "withheld";

export interface TrancheView {
  id: string;
  tranche_no: number;
  amount: number;
  currency: string;
  release_condition: string;
  status: TrancheStatus;
  status_reason: string | null;
  source_stage: string;
  created_by?: string;
  /** Open release request awaiting a second, distinct person. */
  pending_release?: { requested_by: string; requested_at: string } | null;
}

/** Status transitions the server allows (released is terminal). */
const ALLOWED: Record<TrancheStatus, TrancheStatus[]> = {
  planned: ["released", "withheld"],
  withheld: ["planned", "released"],
  released: [],
};

export function allowedTrancheTransitions(status: TrancheStatus): TrancheStatus[] {
  return ALLOWED[status] ?? [];
}

export type ReleaseActionKind = "request" | "approve" | "awaiting_other" | "creator_blocked";

export interface ReleaseAction {
  kind: ReleaseActionKind;
  /** Menu / button label for the release step (never colour-only). */
  label: string;
  /** Whether this viewer may submit the release call. */
  allowed: boolean;
  /** Visible state text for the row. */
  stateText: string | null;
}

/**
 * Two-person release: the first set_status 'released' only records a request; a second person who is
 * neither the requester nor the tranche creator approves it. Hide approve for the requester and creator.
 */
export function releaseAction(
  t: Pick<TrancheView, "created_by" | "pending_release">,
  meUserId: string | null,
  locale = "ko",
): ReleaseAction {
  const pending = t.pending_release ?? null;
  if (!pending) {
    return { kind: "request", label: gsv(locale, "requestAction"), allowed: true, stateText: null };
  }
  const stateText = gsv(locale, "stateRequested", { by: pending.requested_by });
  if (meUserId && pending.requested_by === meUserId) {
    return {
      kind: "awaiting_other",
      label: gsv(locale, "approveAction"),
      allowed: false,
      stateText: gsv(locale, "stateRequesterCannot", { base: stateText }),
    };
  }
  if (meUserId && t.created_by && t.created_by === meUserId) {
    return {
      kind: "creator_blocked",
      label: gsv(locale, "approveAction"),
      allowed: false,
      stateText: gsv(locale, "stateCreatorCannot", { base: stateText }),
    };
  }
  return { kind: "approve", label: gsv(locale, "approveAction"), allowed: true, stateText };
}

/** Localized text for a tranche write error code. */
export function trancheErrorText(code: string | undefined, fallback: string, locale = "ko"): string {
  if (code === "second_person_required") return gsv(locale, "error.secondPerson");
  return fallback;
}

/** Released tranches are immutable (no edit, no retire). */
export function trancheEditable(status: TrancheStatus): boolean {
  return status !== "released";
}

export function nextTrancheNo(tranches: readonly { tranche_no: number }[]): number {
  return tranches.reduce((m, t) => Math.max(m, t.tranche_no), 0) + 1;
}

export interface FieldVisibility {
  assetOrStock: boolean;
  stakeType: boolean;
  instrumentMix: boolean;
}

/** M&A-only inputs are hidden on greenfield; the stake is shown only for a JV vehicle ("our share in JV"). */
export function hypothesisFieldVisibility(greenfield: boolean, vehicle: string): FieldVisibility {
  if (!greenfield) return { assetOrStock: true, stakeType: true, instrumentMix: true };
  return { assetOrStock: false, stakeType: vehicle === "jv", instrumentMix: false };
}

export interface HypothesisForm {
  vehicle: string;
  asset_or_stock: string;
  stake_type: string;
  instrument_mix: string;
  tax_structure_note: string;
  liability_isolation_note: string;
  financing_leverage_note: string;
  exit_structure_note: string;
  rationale: string;
}

/** Builds the POST body. Brownfield: exactly the previous shape. Greenfield: M&A-only inputs are omitted (stored null). */
export function buildHypothesisPayload(greenfield: boolean, f: HypothesisForm): Record<string, unknown> {
  const vis = hypothesisFieldVisibility(greenfield, f.vehicle);
  return {
    action: "hypothesize",
    ...f,
    vehicle: f.vehicle || null,
    asset_or_stock: vis.assetOrStock ? f.asset_or_stock || null : null,
    stake_type: vis.stakeType ? f.stake_type || null : null,
    instrument_mix: vis.instrumentMix ? f.instrument_mix || null : null,
  };
}

export interface TrancheForm {
  trancheNo: string;
  amount: string;
  currency: string;
  releaseCondition: string;
}

export function validateTrancheForm(f: TrancheForm, existingNos: readonly number[] = [], locale = "ko"): string | null {
  const no = Number(f.trancheNo);
  if (!Number.isInteger(no) || no < 1) return gsv(locale, "error.trancheNo");
  if (existingNos.includes(no)) return gsv(locale, "error.trancheExists", { no });
  const amt = f.amount.trim() === "" ? NaN : Number(f.amount);
  if (!Number.isFinite(amt) || amt <= 0) return gsv(locale, "error.amount");
  if (f.currency.trim() && !/^[A-Z]{3}$/.test(f.currency.trim())) return gsv(locale, "error.currency");
  if (!f.releaseCondition.trim()) return gsv(locale, "error.releaseCondition");
  return null;
}

export interface TrancheSummary {
  currency: string;
  total: number;
  planned: number;
  released: number;
  withheld: number;
}

/** Per-currency totals; currencies are never mixed. */
export function trancheSummary(tranches: readonly TrancheView[]): TrancheSummary[] {
  const by = new Map<string, TrancheSummary>();
  for (const t of tranches) {
    const s = by.get(t.currency) ?? { currency: t.currency, total: 0, planned: 0, released: 0, withheld: 0 };
    s.total += t.amount;
    s[t.status] += t.amount;
    by.set(t.currency, s);
  }
  return [...by.values()];
}

export interface BalanceView {
  balanced: boolean;
  diff: number;
  text: string;
}

/** Sources = uses check wording (completion predicate: balanced and uses > 0). */
export function balanceView(
  totals: { sources: number; uses: number; balanced: boolean } | undefined,
  locale = "ko",
): BalanceView | null {
  if (!totals) return null;
  const diff = Math.round((totals.sources - totals.uses) * 10) / 10;
  if (totals.sources === 0 && totals.uses === 0) return { balanced: false, diff, text: gsv(locale, "balance.empty") };
  if (totals.balanced) return { balanced: true, diff, text: gsv(locale, "balance.balanced") };
  const amount = formatNumber(Math.abs(diff), locale);
  return {
    balanced: false,
    diff,
    text: gsv(locale, diff > 0 ? "balance.surplus" : "balance.shortfall", { amount }),
  };
}

/** True when the loaded greenfield_scope payload marks a greenfield route. */
export function isGreenfieldRoute(scope: unknown): boolean {
  return !!scope && typeof scope === "object";
}
