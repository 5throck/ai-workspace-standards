"use client";

// Search-assist request state (design 2026-12-15-s1-search-source-acquisition
// D-9/D-12). Pure client orchestration for POST .../search-assist: returns the
// response for preview/prefill, never saves or re-runs anything.
import { useState } from "react";
import { useTranslations } from "next-intl";
import { api, ApiError } from "../../../lib/api.ts";
import type { SearchAssistReferencePrefill, SearchAssistResponse } from "./types.ts";

export type SearchAssistRequest = { mode: "url"; url: string } | { mode: "keywords"; keywords: string[] };

export function useSearchAssist(analysisId: string, onPrefill?: (prefill: SearchAssistReferencePrefill) => void) {
  const ta = useTranslations("stages.s1.searchAssist");
  const [assistBusy, setAssistBusy] = useState(false);
  const [extractingUrl, setExtractingUrl] = useState<string | null>(null);
  const [assistError, setAssistError] = useState<string | null>(null);
  const [assistResult, setAssistResult] = useState<SearchAssistResponse | null>(null);
  const [lastKeywords, setLastKeywords] = useState<string[]>([]);

  async function runSearchAssist(body: SearchAssistRequest, extractUrl?: string) {
    if (assistBusy) return;
    setAssistBusy(true);
    setAssistError(null);
    setExtractingUrl(extractUrl ?? (body.mode === "url" ? body.url : null));
    if (body.mode === "keywords") setLastKeywords(body.keywords);
    try {
      const res = await api.post<SearchAssistResponse>(
        `/api/market-overview/analyses/${encodeURIComponent(analysisId)}/search-assist`,
        body,
      );
      setAssistResult(res.data);
      if (res.data.reference_prefill) onPrefill?.(res.data.reference_prefill);
    } catch (err) {
      if (
        err instanceof ApiError &&
        (err.status === 429 || err.code === "rate_limited" || err.code === "too_many_requests")
      ) {
        setAssistError(ta("rateLimited"));
      } else {
        setAssistError(err instanceof Error ? err.message : ta("assistFailed"));
      }
    } finally {
      setAssistBusy(false);
      setExtractingUrl(null);
    }
  }

  return {
    assistBusy,
    extractingUrl,
    assistError,
    assistResult,
    lastKeywords,
    runSearchAssist,
  };
}
