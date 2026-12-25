// ADR-0178 follow-up (decider feedback 2026-10-16): the wording of the S8 `S5 연결` status and of the
// per-parameter `S5 연동` column. Pure and client-safe (no DB import); display only - these labels
// never link, change or recompute a value. Amendment 2026-10-16: `S5와 연결됨` is the DEFAULT for a
// Green Field project with an importable plan; `복사본` now reads as a person's revert (or the
// window before the first `자동 생성`). Only rules in force today are described: the `s5_pnl`
// basis and the S5-run volatility arrive with ADR-0178 slices 2 and 3. Slice 2 (2026-10-16): the
// `s5_pnl` basis now exists (Green Field + pinned path, person-set) - only the S5-run volatility
// (slice 3) is still pending.
import { formatNumber, formatPct } from "./format.ts";
import { catalogText } from "./localization/prose.ts";

export type InvestmentBasisKey = "ratio" | "s5_plan" | "s5_plan_full" | "s5_pnl";
/** pinned = 고정 참조로 연결, copy = 복사본(S5 계획 기준), ratio = 비율 추정(S5 금액 미사용). */
export type S5Linkage = "pinned" | "copy" | "ratio";

/** The one unified S5 basis (2026-10-16 decider): stored legacy code 2 (`s5_plan_full`), capex + labor/opex. */
export const S5_UNIFIED_BASIS: InvestmentBasisKey = "s5_plan_full";

/** Basis label catalog keys (components.s5Linkage.*) — resolve through t() at render. */
export const BASIS_LABEL: Record<InvestmentBasisKey, string> = {
  ratio: "components.s5Linkage.basisRatio",
  s5_plan: "components.s5Linkage.basisS5Plan",
  s5_plan_full: "components.s5Linkage.basisS5PlanFull",
  s5_pnl: "components.s5Linkage.basisS5Pnl",
};

/** Hint key shown next to a stored legacy capex-only `s5_plan` basis; null when none applies. */
export function s5BasisHintKey(basis: InvestmentBasisKey): string | null {
  return basis === "s5_plan" ? "components.s5Linkage.basisHintLegacy" : null;
}

export function s5LinkageOf(basis: InvestmentBasisKey, path: "copy" | "pinned" | undefined): S5Linkage {
  if (basis === "ratio") return "ratio";
  return path === "pinned" ? "pinned" : "copy";
}

const pct0 = (v: number, locale = "ko"): string => formatPct(v, { locale });

export interface RatioAssumptions {
  opexRatio: number;
  capexRatio: number;
  initialInvestmentRatio: number;
}

export interface PinLabelInput {
  id: string;
  pinnedAt: string;
}

export interface S5LinePart {
  key: string;
  params: Record<string, string>;
}

/** (a) investment source line of the status block — emit a catalog key + params; resolve through t() at render. */
export function s5SourceLineParts(
  link: S5Linkage,
  pin: PinLabelInput | null,
  ratios: RatioAssumptions,
  locale = "ko",
): S5LinePart {
  if (link === "pinned" && pin) {
    return {
      key: "components.s5Linkage.sourcePinned",
      params: { pin: pin.id.slice(-8), date: pin.pinnedAt.slice(0, 10) },
    };
  }
  if (link === "ratio") {
    return {
      key: "components.s5Linkage.sourceRatio",
      params: {
        opex: pct0(ratios.opexRatio, locale),
        capex: pct0(ratios.capexRatio, locale),
        initial: pct0(ratios.initialInvestmentRatio, locale),
      },
    };
  }
  return { key: "components.s5Linkage.sourceCopy", params: {} };
}

/** (e) what the simulation reaches in S8 today — emit catalog keys; the render joins t() over them in order. */
export function s5ScopeNoteKeys(basis: InvestmentBasisKey): string[] {
  const reach =
    basis === "s5_plan_full"
      ? "components.s5Linkage.scopeReachFull"
      : basis === "s5_plan"
        ? "components.s5Linkage.scopeReachPlan"
        : "components.s5Linkage.scopeReachRatio";
  const pnlTail =
    basis === "s5_pnl" ? "components.s5Linkage.scopePnlTailPnl" : "components.s5Linkage.scopePnlTailOther";
  return [reach, "components.s5Linkage.scopeTail", pnlTail];
}

export type S5ParamKey = "capture" | "opex" | "capex" | "initial" | "sigma" | "iterations" | "ramp";

export interface S5LinkageContext {
  basis: InvestmentBasisKey;
  /** Confirmed S5 simulation run S8 draws from (null = none). */
  run: { drawCount: number } | null;
  /** S8 bc.iterations. */
  s8Iterations: number;
  /** 2026-10-16: the active S5 plan carries no capex line at all (display-only warning). */
  planCapexZero?: boolean;
}

/**
 * `detail` is the one-line reason shown next to a single status chip (chip text = `S5 값` / `가정값`);
 * `text` is the same content as one sentence for places without a chip.
 */
export interface S5LinkageCell {
  kind: "s5" | "assumed";
  detail: string;
  text: string;
}

const sl = (locale: string, suffix: string, params: Record<string, string | number> = {}): string =>
  catalogText(locale, `components.s5LinkageLabels.${suffix}`, params);

const s5Cell = (detail: string, locale: string): S5LinkageCell => ({
  kind: "s5",
  detail,
  text: sl(locale, "cell.s5Value", { detail }),
});
const assumedCell = (reason: string, locale: string, prefix = sl(locale, "cell.unlinkedPrefix")): S5LinkageCell => ({
  kind: "assumed",
  detail: `${prefix}${reason}`,
  text: sl(locale, "cell.assumedValue", { reason: `${prefix}${reason}` }),
});

/** `S5 연동` cell of one parameter row. */
export function s5ParamLinkage(key: S5ParamKey, ctx: S5LinkageContext, locale = "ko"): S5LinkageCell {
  const linked = ctx.basis !== "ratio";
  const PNL_REASON = sl(locale, "reason.pnl");
  const PNL_OPEX = sl(locale, "reason.pnlOpex");
  const PNL_CAPEX = sl(locale, "reason.pnlCapex");
  const PNL_INITIAL = sl(locale, "reason.pnlInitial");
  switch (key) {
    case "capture":
      return assumedCell(sl(locale, "reason.captureUnrelated"), locale);
    case "opex":
      return ctx.basis === "s5_pnl"
        ? s5Cell(PNL_OPEX, locale)
        : ctx.basis === "s5_plan_full"
          ? s5Cell(sl(locale, "reason.opexPlanFull"), locale)
          : ctx.basis === "s5_plan"
            ? assumedCell(sl(locale, "reason.legacyCapexOnly"), locale)
            : assumedCell(PNL_REASON, locale);
    case "capex":
      return ctx.basis === "s5_pnl"
        ? s5Cell(ctx.planCapexZero ? sl(locale, "reason.pnlCapexZero") : PNL_CAPEX, locale)
        : linked
          ? ctx.planCapexZero
            ? s5Cell(sl(locale, "reason.capexZero"), locale)
            : s5Cell(sl(locale, "reason.capex"), locale)
          : assumedCell(PNL_REASON, locale);
    case "initial":
      return ctx.basis === "s5_pnl"
        ? s5Cell(ctx.planCapexZero ? sl(locale, "reason.pnlInitialZero") : PNL_INITIAL, locale)
        : linked
          ? ctx.planCapexZero
            ? s5Cell(sl(locale, "reason.initialZero"), locale)
            : s5Cell(sl(locale, "reason.initial"), locale)
          : assumedCell(PNL_REASON, locale);
    case "sigma":
      return assumedCell(sl(locale, "reason.sigma"), locale);
    case "iterations": {
      const n = ctx.run?.drawCount ?? null;
      if (n == null || n <= 0) return assumedCell(sl(locale, "reason.iterationsNoRun"), locale);
      const m = ctx.s8Iterations;
      const q = m / n;
      const reuse = Number.isInteger(q)
        ? String(q)
        : sl(locale, "approx", { value: formatNumber(Math.round(q * 10) / 10, locale) });
      return assumedCell(
        sl(locale, "reason.iterations", {
          n: formatNumber(n, locale),
          m: formatNumber(m, locale),
          reuse,
        }),
        locale,
        "",
      );
    }
    case "ramp":
      return assumedCell(sl(locale, "reason.ramp"), locale);
  }
}
