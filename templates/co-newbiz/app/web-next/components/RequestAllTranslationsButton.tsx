"use client";

// Batch missing-translation request control (design
// 2026-12-21-localization-request-workflow §5). The caller passes the
// requestable targets derived from loaded `_localization.request` metadata or
// gate readiness items; one POST goes to /api/localization/requests/batch.
import { useState } from "react";
import { useTranslations } from "next-intl";
import { api } from "../lib/api.ts";
import { useOptionalAuth } from "../lib/auth-client.tsx";
import { canWriteBusiness } from "../lib/project-write-access.ts";
import type { LocalizationRequestBatchResult } from "../lib/localization/request-batch.ts";
import { chunkBatchItems } from "../lib/localization/batch-limits.ts";

export interface BatchRequestTarget {
  entityType: string;
  entityId: string;
  locale: string;
  fields?: string[] | null;
}

export function RequestAllTranslationsButton({
  items,
  canRequestOverride,
  onDone,
  className,
}: {
  items: readonly BatchRequestTarget[];
  canRequestOverride?: boolean;
  onDone?: (result: LocalizationRequestBatchResult) => void;
  className?: string;
}) {
  const t = useTranslations("common.localeFallback");
  const auth = useOptionalAuth();
  const canRequest = canRequestOverride ?? canWriteBusiness(auth?.me?.role);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const targets = items.filter((item) => !item.fields || item.fields.length > 0);
  if (!canRequest || targets.length === 0) return null;

  const requestAll = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const chunks = chunkBatchItems(targets);
      const results: LocalizationRequestBatchResult["results"] = [];
      const totals = { queued: 0, reused: 0, up_to_date: 0, skipped: 0 };
      let failure: string | null = null;
      for (const chunk of chunks) {
        try {
          const res = await api.post<LocalizationRequestBatchResult>("/api/localization/requests/batch", {
            items: chunk.map((item) => ({
              entity_type: item.entityType,
              entity_id: item.entityId,
              locale: item.locale,
              ...(item.fields ? { fields: item.fields } : {}),
            })),
          });
          results.push(...res.data.results);
          totals.queued += res.data.totals.queued;
          totals.reused += res.data.totals.reused;
          totals.up_to_date += res.data.totals.up_to_date;
          totals.skipped += res.data.totals.skipped;
        } catch (err) {
          failure = err instanceof Error && err.message ? err.message : t("translationRequestFailed");
          break;
        }
      }
      const combined: LocalizationRequestBatchResult = { results, totals };
      if (results.length > 0) {
        setSummary(
          t("batchResult", {
            queued: totals.queued,
            reused: totals.reused,
            upToDate: totals.up_to_date,
          }),
        );
        if (onDone) onDone(combined);
      }
      if (failure) {
        const partial =
          results.length > 0
            ? ` (${t("batchResult", { queued: totals.queued, reused: totals.reused, upToDate: totals.up_to_date })})`
            : "";
        setError(`${failure}${partial}`);
      } else if (!onDone && results.length > 0 && typeof window !== "undefined") {
        window.location.reload();
      }
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t("translationRequestFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className ?? ""}`.trim()}>
      <button
        type="button"
        className="btn-ghost btn-sm"
        data-testid="localization-request-all-button"
        disabled={busy}
        onClick={() => void requestAll()}
      >
        {busy ? t("requestingTranslation") : t("requestMissingTranslations", { count: targets.length })}
      </button>
      {(summary || error) && (
        <span
          role="status"
          aria-live="polite"
          className="text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]"
          data-testid="localization-request-all-status"
        >
          {error ?? summary}
        </span>
      )}
    </span>
  );
}
