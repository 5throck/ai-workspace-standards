// ADR-0176 slice 4: S8 evaluation surface for investment uncertainty. Pure read side - the values
// come from the latest CONFIRMED S5 simulation run (S5 owns editing, confirming and re-running).
// Everything here is labeled simulation output / proposal: no gate block, no grade cap, no adoption
// trigger. A missing or stale run is informational, never blocking.
import type { Database } from "bun:sqlite";
import { getLatestConfirmedInvestmentSimulationRun } from "../../../db/repositories/investment-simulation-run.repository.ts";
import { sourceOpportunityOf } from "./capability-attainability.ts";
import { s5SimStatusForProject, type S5SimStaleReason, type S5SimState } from "./investment-simulation-s8.ts";
import type { SimulationResults, TornadoKey } from "./investment-simulation.ts";
import { formatInteger, formatPct, type Locale } from "./format.ts";
import { defaultLocale, isLocale } from "../i18n/config.ts";
import { catalogText, prose } from "./localization/prose.ts";
import { translateProseRef } from "./localization/server-prose.ts";

export const INVEST_UNCERTAINTY_LABEL = catalogText("ko", "components.investmentUncertaintyS8.label");
export const INVEST_UNCERTAINTY_NONE_LINE = catalogText("ko", "components.investmentUncertaintyS8.noneLine");

export function investmentUncertaintyLabel(locale = "ko"): string {
  return catalogText(locale, "components.investmentUncertaintyS8.label");
}

export function investmentUncertaintyNoneLine(locale = "ko"): string {
  return catalogText(locale, "components.investmentUncertaintyS8.noneLine");
}

const TORNADO_LABEL_SUFFIX: Record<TornadoKey, string> = {
  salary: "salary",
  salaryIncrease: "salaryIncrease",
  onCost: "onCost",
  ramp: "ramp",
  capability: "capability",
  manualLines: "manualLines",
  fx: "fx",
};

export function investTornadoLabel(key: TornadoKey, locale = "ko"): string {
  return catalogText(locale, `components.investmentUncertaintyS8.tornadoLabel.${TORNADO_LABEL_SUFFIX[key]}`);
}

export const INVEST_TORNADO_LABEL: Record<TornadoKey, string> = {
  salary: investTornadoLabel("salary"),
  salaryIncrease: investTornadoLabel("salaryIncrease"),
  onCost: investTornadoLabel("onCost"),
  ramp: investTornadoLabel("ramp"),
  capability: investTornadoLabel("capability"),
  manualLines: investTornadoLabel("manualLines"),
  fx: investTornadoLabel("fx"),
};

export interface InvestUncertaintyRun {
  id: string;
  hash: string;
  confirmedBy: string | null;
  confirmedAt: string | null;
  drawCount: number;
}

export interface InvestUncertaintyView {
  /** True when a confirmed S5 run exists; false -> only the informational line is shown. */
  hasRun: boolean;
  /** Source opportunity (S5 owner) for the link to the S5 simulation tab; null when unknown. */
  opportunityId: string | null;
  run: InvestUncertaintyRun | null;
  /** 총 투자비 over the horizon, 백만원. */
  total: { p50: number; p95: number } | null;
  /** Present only when the person set an envelope on the run. */
  exceed: { envelopeKrwM: number; probability: number } | null;
  topSensitivities: Array<{ key: TornadoKey; label: string; share: number; swingKrwM: number }>;
  /** Whether the latest S8 case's NPV distribution includes investment uncertainty (chip). */
  npv: { state: S5SimState; stale: boolean; reason: S5SimStaleReason | null; label: string; includes: boolean };
  disclaimer: string;
  infoLine: string | null;
}

/** Block data for the S8 evaluation summary. Never throws: a failure degrades to "no run". */
function investText(
  locale: string | null | undefined,
  suffix: string,
  params: Record<string, string | number | boolean> = {},
): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  return translateProseRef(prose(`payload.s8.invest_uncertainty.${suffix}`, params), loc);
}

const TORNADO_KEYS: Record<TornadoKey, string> = {
  salary: "tornado_salary",
  salaryIncrease: "tornado_salary_increase",
  onCost: "tornado_on_cost",
  ramp: "tornado_ramp",
  capability: "tornado_capability",
  manualLines: "tornado_manual_lines",
  fx: "tornado_fx",
};

export function buildInvestUncertainty(db: Database, projectId: string, locale?: string | null): InvestUncertaintyView {
  const empty = (
    state?: ReturnType<typeof s5SimStatusForProject>,
    opportunityId: string | null = null,
  ): InvestUncertaintyView => ({
    hasRun: false,
    opportunityId,
    run: null,
    total: null,
    exceed: null,
    topSensitivities: [],
    npv: {
      state: state?.state ?? "not_applicable",
      stale: state?.stale ?? false,
      reason: state?.reason ?? null,
      label: state?.label ?? "",
      includes: false,
    },
    disclaimer: investText(locale, "disclaimer"),
    infoLine: investText(locale, "none_line"),
  });
  try {
    const status = s5SimStatusForProject(db, projectId, locale);
    const opp = sourceOpportunityOf(db, projectId);
    const run = opp ? getLatestConfirmedInvestmentSimulationRun(opp, db) : null;
    if (!run) return empty(status, opp);
    const r = run.results as SimulationResults;
    return {
      hasRun: true,
      opportunityId: opp,
      run: {
        id: run.id,
        hash: run.input_hash,
        confirmedBy: run.confirmed_by,
        confirmedAt: run.confirmed_at,
        drawCount: run.draw_count,
      },
      total: { p50: r.total.p50, p95: r.total.p95 },
      exceed: r.exceed ? { envelopeKrwM: r.exceed.envelopeKrwM, probability: r.exceed.probability } : null,
      topSensitivities: (r.tornado ?? [])
        .filter((t) => t.active)
        .slice(0, 3)
        .map((t) => ({
          key: t.key,
          label: investText(locale, TORNADO_KEYS[t.key]),
          share: t.share,
          swingKrwM: t.swingKrwM,
        })),
      npv: {
        state: status.state,
        stale: status.stale,
        reason: status.reason,
        label: status.label,
        includes: status.state === "in_effect",
      },
      disclaimer: investText(locale, "disclaimer"),
      infoLine: null,
    };
  } catch {
    return empty(); // migration 0144/0146 pending or unreadable: behave as "no run"
  }
}

const fmt = (n: number, locale: Locale | string = "ko"): string => formatInteger(Math.round(n), locale);

export function investUncertaintyBriefText(v: InvestUncertaintyView, locale: Locale | string = "ko"): string {
  if (!v.hasRun || !v.run || !v.total) return investText(locale, "none_line");
  const parts = [
    investText(locale, "total", { p50: fmt(v.total.p50, locale), p95: fmt(v.total.p95, locale) }),
    v.exceed
      ? investText(locale, "exceed", {
          envelope: fmt(v.exceed.envelopeKrwM, locale),
          probability: formatPct(v.exceed.probability),
        })
      : "",
    v.topSensitivities.length > 0
      ? investText(locale, "top_sensitivities", {
          items: v.topSensitivities.map((t) => `${t.label} ${formatPct(t.share)}`).join(", "),
        })
      : "",
    v.npv.state === "stale"
      ? investText(locale, "npv_stale")
      : v.npv.includes
        ? investText(locale, "npv_included")
        : investText(locale, "npv_excluded"),
  ].filter(Boolean);
  return `${parts.join(" · ")}${investText(locale, "run_suffix", {
    hash: v.run.hash.slice(0, 12),
    confirmedBy: v.run.confirmedBy ?? "-",
    confirmedAt: (v.run.confirmedAt ?? "").slice(0, 10),
    disclaimer: investText(locale, "disclaimer"),
  })}`;
}
