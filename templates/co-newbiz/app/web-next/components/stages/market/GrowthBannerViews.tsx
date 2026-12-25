"use client";

// A3 (design 2026-09-18-s1-growth-gap-calibration, addendum 2026-11-12b) — the
// S1 growth banner's rendering seam as exported pure views, so the component
// test (tests/unit/market-growth-banner-render.test.ts) pins the CTA tri-state
// and the banner text without mounting the api client. Split out of
// SizingGrowthTabs.tsx to keep both files under the 400-line decomposition cap.
import { useTranslations } from "next-intl";
// The catalog carries the "%" in these sentences; the numbers stay bare and on the
// project percentage standard (lib/format.ts PCT_DECIMALS, 2026-12-14).
import { formatPct } from "../../../lib/format.ts";
import { proseT, type ProseValue } from "../../../lib/localization/prose.ts";
import { renderProseMarkers } from "../../../lib/localization/prose-ui.ts";

// How a reference's CAGR is shown (ADR-0228 D-2): a stated value as-is, an
// implied value (derived from base/target sizes at read time) tagged as
// computed, and no value at all as "not stated" -- never "0.00%".
export type ReferenceCagrBasis = "stated" | "implied" | "none";

export interface ReferenceCagrFields {
  external_cagr_pct?: number | null;
  effective_cagr_pct?: number | null;
  cagr_basis?: ReferenceCagrBasis | null;
}

export function resolveReferenceCagr(ref: ReferenceCagrFields): { pct: number | null; basis: ReferenceCagrBasis } {
  if (ref.cagr_basis === "stated" || ref.cagr_basis === "implied" || ref.cagr_basis === "none") {
    return { pct: ref.cagr_basis === "none" ? null : (ref.effective_cagr_pct ?? null), basis: ref.cagr_basis };
  }
  // Older server without the additive fields: a positive stored CAGR is stated, anything else is not stated.
  const stated = typeof ref.external_cagr_pct === "number" && ref.external_cagr_pct > 0 ? ref.external_cagr_pct : null;
  return stated !== null ? { pct: stated, basis: "stated" } : { pct: null, basis: "none" };
}

export function useReferenceCagrLabel(): (ref: ReferenceCagrFields) => string {
  const t = useTranslations("stages.s1.sizingGrowthTabs");
  return (ref) => {
    const { pct, basis } = resolveReferenceCagr(ref);
    if (pct === null || basis === "none") return t("cagrNotStated");
    const text = formatPct(pct, { unit: "percent" });
    return basis === "implied" ? t("cagrImplied", { cagr: text }) : text;
  };
}

// The top-down consensus reference chip (design 2026-11-13 §3.3a): the
// displayed topDownCagr's source details (label linked to the source URL,
// capture origin, target year, CAGR with its basis, record date) surfaced next
// to the consistency display instead of living only inside CalibrationPanel.
// Rendered from the tab's existing live GET -- no new fetch. Line 1 of the
// compact consensus block; ConsensusCaveat is line 2 (ADR-0228 D-5).
export function ReferenceChip({
  sourceLabel,
  sourceUrl,
  targetYear,
  cagr,
  capturedFrom,
  createdAt,
}: {
  sourceLabel: string;
  sourceUrl: string | null;
  targetYear: number;
  cagr: ReferenceCagrFields;
  capturedFrom: string;
  createdAt: string;
}) {
  const t = useTranslations("stages.s1.sizingGrowthTabs");
  const cagrLabel = useReferenceCagrLabel();
  const origin =
    capturedFrom === "user"
      ? t("refCapturedUser")
      : capturedFrom === "web_research"
        ? t("refCapturedWebResearch")
        : t("refCapturedLlmPrior");
  return (
    <p
      data-testid="consensus-reference-chip"
      className="mb-0 mt-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
    >
      {t("topDownReferenceChipLead")}{" "}
      {sourceUrl ? (
        <a
          href={sourceUrl}
          target="_blank"
          rel="noreferrer"
          className="text-[color:var(--accent)] underline"
          data-i18n-exempt="user-data"
        >
          {sourceLabel}
        </a>
      ) : (
        <span data-i18n-exempt="user-data">{sourceLabel}</span>
      )}{" "}
      ·{" "}
      {t("topDownReferenceChipMeta", { origin, year: targetYear, cagr: cagrLabel(cagr), date: createdAt.slice(0, 10) })}
    </p>
  );
}

// Line 2 of the compact consensus block: a short caveat that keeps only what the
// chip lacks (single-source / unverified / internal-check-only). Versions stored
// before ADR-0228 carry no toleranceKind and keep rendering their stored note.
export type ConsensusToleranceKind = "same_source" | "unverified_extract" | "llm_prior" | "not_entered";

export function ConsensusCaveat({
  kind,
  legacyNote,
}: {
  kind: ConsensusToleranceKind | undefined;
  legacyNote: ProseValue;
}) {
  const t = useTranslations("stages.s1.sizingGrowthTabs");
  const tp = useTranslations();
  const text =
    kind === "same_source"
      ? t("consensusCaveatSameSource")
      : kind === "unverified_extract"
        ? t("consensusCaveatUnverifiedExtract")
        : kind === "llm_prior"
          ? t("consensusCaveatLlmPrior")
          : kind === "not_entered"
            ? t("consensusCaveatNotEntered")
            : renderProseMarkers(legacyNote, proseT(tp), tp);
  return (
    <p
      data-testid="consensus-caveat"
      className="sizing-note-list mb-2 mt-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
    >
      {text}
    </p>
  );
}

// The rerun action: started-status / button / null tri-state, shared by the
// gap block and the staleness card. Every rerun opens the shared modal through
// onRequestRerun (geography step included); there is no direct POST path.
export function RerunAction({
  rerunStarted = false,
  canCurate,
  onRequestRerun,
}: {
  rerunStarted?: boolean;
  canCurate: boolean;
  onRequestRerun?: () => void;
}) {
  const t = useTranslations("stages.s1.sizingGrowthTabs");
  if (rerunStarted) {
    return (
      <p role="status" className="text-[length:var(--fs-caption)] text-[color:var(--green-fg)] mt-1 mb-0">
        {t("startedTheListAnalysisDate")}
      </p>
    );
  }
  if (!canCurate) return null;
  return (
    <button type="button" className="btn-ghost btn-sm mt-1" onClick={() => onRequestRerun?.()}>
      {t("nowReflectingTheLatestExternal")}
    </button>
  );
}

// The staleness card: banner text plus the rerun action only when the gap gate
// does not already own the CTA (ctaMode "gap"). variant picks the message:
//  - "newer" (default) — an active reference is newer than the displayed
//    version (C1, amendment 2026-11-12);
//  - "superseded" — the displayed version's consensus cites a since-superseded
//    reference; re-analysis recomputes the consensus (design 2026-11-13 §3.3b,
//    the drone v4 case).
// SizingGrowthTab mounts it only when one of the two staleness conditions
// holds, so "neither renders nothing" is a mount-level fact (pinned by a
// source assertion in the test).
export function GrowthStalenessCard({
  showCta,
  rerunStarted = false,
  canCurate,
  onRequestRerun,
  rerunError = null,
  variant = "newer",
}: {
  showCta: boolean;
  rerunStarted?: boolean;
  canCurate: boolean;
  onRequestRerun?: () => void;
  rerunError?: string | null;
  variant?: "newer" | "superseded";
}) {
  const t = useTranslations("stages.s1.sizingGrowthTabs");
  const message =
    variant === "superseded"
      ? t("consensusCitesSupersededReference")
      : t("recordedExternalReferenceNewerThanTheLatestAnalysis");
  return (
    <div className="sizing-grade-card mt-4" role="status" data-testid="growth-staleness-card">
      <p className="m-0 text-[length:var(--fs-caption)]">{message}</p>
      {showCta && <RerunAction rerunStarted={rerunStarted} canCurate={canCurate} onRequestRerun={onRequestRerun} />}
      {showCta && rerunError && (
        <p role="alert" className="text-[length:var(--fs-caption)] text-[color:var(--red-fg)] mt-1 mb-0">
          {rerunError}
        </p>
      )}
    </div>
  );
}
