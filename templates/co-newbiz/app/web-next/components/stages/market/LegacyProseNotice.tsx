"use client";

// Legacy prose notice (ADR-0230 / design 2026-12-16-llm-output-locale §8).
//
// A pre-change version whose prose is stored as Korean strings keeps showing
// that stored text, labelled with a Korean language badge, and offers the
// "Re-run in English" action. The action only opens the shared rerun flow
// (handler prop); the rerun creates a new version under ADR-0005 and never
// rewrites the existing one.
import { useTranslations } from "next-intl";

export interface LegacyProseNoticeProps {
  analysisId?: string | null;
  legacyProse?: { legacy?: boolean; fields?: string[] } | null;
  onRequestRerun?: (analysisId: string, opts?: { propagationItemId?: string; extraQueries?: string[] }) => void;
  canRerun?: boolean;
}

export function LegacyProseNotice({ analysisId, legacyProse, onRequestRerun, canRerun }: LegacyProseNoticeProps) {
  const t = useTranslations("stages.s1.marketReport");
  if (!legacyProse?.legacy && (legacyProse?.fields?.length ?? 0) === 0) return null;
  const rerunnable = Boolean(analysisId && onRequestRerun);
  return (
    <div
      className="market-section sizing-grade-card flex flex-wrap items-center gap-2"
      role="note"
      data-testid="legacy-prose-notice"
      data-legacy-prose-fields={legacyProse?.fields?.length ?? 0}
    >
      <span className="status-chip status-amber" data-testid="legacy-prose-language-badge">
        {t("legacyProseLanguageBadge")}
      </span>
      <span className="text-[length:var(--fs-caption)]">{t("legacyProseNotice")}</span>
      {rerunnable && (
        <button
          type="button"
          className="btn-ghost btn-sm"
          data-testid="legacy-prose-rerun"
          disabled={canRerun === false}
          onClick={() => {
            if (analysisId) onRequestRerun?.(analysisId);
          }}
        >
          {t("legacyProseRerunInEnglish")}
        </button>
      )}
    </div>
  );
}
