"use client";

// S8 summary strip (ADR-0169): the two lenses side by side plus a short goals line,
// shown on top of every S8 page. Status chips carry an icon and text (never colour
// alone). Decision support only: no grade cap, no gate block; a person decides.
import { useEffect, useState } from "react";
import { api } from "../../lib/api.ts";
import { formatPct } from "../../lib/format.ts";
import { S8InvestUncertaintyBlock } from "./S8InvestUncertaintyBlock.tsx";
import type { S8LensSummary } from "../../lib/s8-lens-summary.ts";
import { useTranslations } from "next-intl";
import { WaccStatusBadge, type WaccStatusLike } from "../WaccStatusBadge.tsx";
import { StaleTargetBanner } from "./StaleTargetBanner.tsx";

export function S8LensStrip({ projectId, onOpenSelection }: { projectId: string; onOpenSelection?: () => void }) {
  const t = useTranslations("stages.s8.lensStrip");
  const ts = useTranslations("stages.s8.staleTarget");
  const tc = useTranslations("common");
  const [data, setData] = useState<(S8LensSummary & { wacc_status?: WaccStatusLike }) | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    setError(false);
    api
      .get<S8LensSummary & { wacc_status?: WaccStatusLike }>(
        `/api/projects/${encodeURIComponent(projectId)}/s8-lens-summary`,
      )
      .then((r) => {
        if (alive) setData(r.data);
      })
      .catch(() => {
        if (alive) setError(true);
      });
    return () => {
      alive = false;
    };
  }, [projectId]);

  if (error) return null; // additive surface: a failed lookup never takes the S8 page down
  if (!data)
    return (
      <section className="market-section sizing-step mb-3" aria-label={t("s8FeasibilitySummary")} aria-busy="true">
        <p className="text-[color:var(--muted-fg)] text-[length:var(--fs-caption)]">{t("loadingTheFeasibility")}</p>
      </section>
    );
  // ADR-0206: target left the Final Candidate List - show the stale state, never figures of a stale record.
  if (data.state === "stale_target")
    return (
      <section className="market-section sizing-step mb-3" aria-label={t("s8FeasibilitySummary2")}>
        <StaleTargetBanner staleness={data.staleness} onOpenSelection={onOpenSelection} className="mb-1" />
        <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] m-0">{ts("figuresHidden")}</p>
      </section>
    );
  const { strip, financial, technical } = data;
  const irr = (v: number | null) => formatPct(v);
  return (
    <section className="market-section sizing-step mb-3" aria-label={t("s8FeasibilitySummary2")}>
      <div className="grid gap-2 md:grid-cols-2">
        <article className="grid gap-1" aria-label={t("technicalFeasibilitySummary")}>
          <h3 className="sizing-step-title">
            {t("technicalFeasibility")}{" "}
            <span className={`status-chip ${strip.technical.cls}`}>
              <span aria-hidden="true">{strip.technical.icon}</span> {strip.technical.label}
            </span>
          </h3>
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
            {tc("judgement")} {strip.technical.judged}/{strip.technical.total}
            {strip.technical.cautionCount > 0 ? t("cautionP1", { count: strip.technical.cautionCount }) : ""}
            {strip.technical.worstItem ? ` · ${strip.technical.worstItem}` : ""}
            {strip.technical.mismatchCount > 0 ? t("differsFromDdP1", { count: strip.technical.mismatchCount }) : ""}
            {strip.technical.staleCount > 0 ? t("neededP1", { count: strip.technical.staleCount }) : ""}
          </p>
        </article>
        <article className="grid gap-1" aria-label={t("financialFeasibilitySummary")}>
          <h3 className="sizing-step-title">
            {t("financialFeasibility")}{" "}
            <span className={`status-chip ${strip.financial.cls}`}>
              <span aria-hidden="true">{strip.financial.icon}</span> {strip.financial.label}
            </span>
          </h3>
          <p className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
            {t("baseIrr")} {irr(financial.baseIrr)} {t("targetReturn")} {irr(financial.hurdleIrr)}
            {strip.financial.reasons.length > 0 ? ` · ${strip.financial.reasons.join(" · ")}` : ""}
          </p>
          <WaccStatusBadge status={data.wacc_status} projectId={projectId} />
        </article>
      </div>
      {data.invest_uncertainty && <S8InvestUncertaintyBlock view={data.invest_uncertainty} />}
      <p className="text-[length:var(--fs-caption)] mt-1">
        {t("businessGoals")} {strip.goalsText}
      </p>
      {/* TECHNICAL_CAUTION_WARNING is intentionally not rendered: the technical chip line
          above already carries "주의 N" — IA cleanup 2026-10-14 (one home per fact).
          The field stays in the view model for the gate-brief consumers and tests. */}
      <div className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)] mt-1">
        {strip.caption}{" "}
        <details className="inline">
          <summary className="cursor-pointer inline text-[color:var(--accent)] font-bold">
            {t("judgementCriteria")}
          </summary>
          <span className="block mt-1">
            {strip.help}
            {technical.status === "undetermined" ? t("existingProjectsShowAsNot") : ""}
          </span>
        </details>
      </div>
    </section>
  );
}
