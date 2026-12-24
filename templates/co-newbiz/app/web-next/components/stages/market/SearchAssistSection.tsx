"use client";

// Write-only assisted search panel (design 2026-12-15-s1-search-source-acquisition
// D-9/D-12): URL extraction, keyword re-search, candidate/quote previews. No
// automatic save or re-analysis — recording and rerun stay explicit human actions.
import { useState } from "react";
import { useTranslations } from "next-intl";
import { categoryLabelKey, reasonLabelKey } from "./SearchDiagnosticsPanel.tsx";
import type { SearchAssistCandidate, SearchAssistResponse } from "./types.ts";

export const MAX_KEYWORDS = 3;
export const MAX_KEYWORD_LENGTH = 120;

export function parseKeywords(raw: string): { keywords: string[]; tooLong: boolean } {
  const parts = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
    .slice(0, MAX_KEYWORDS);
  return { keywords: parts, tooLong: parts.some((k) => k.length > MAX_KEYWORD_LENGTH) };
}

function safeHttpUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function AssistCandidates({
  candidates,
  busy,
  extractingUrl,
  onExtractUrl,
}: {
  candidates: SearchAssistCandidate[];
  busy: boolean;
  extractingUrl: string | null;
  onExtractUrl: (url: string) => void;
}) {
  const ta = useTranslations("stages.s1.searchAssist");
  const tr = useTranslations();
  const labelReason = (code: string) => {
    const key = reasonLabelKey(code);
    return key ? tr(`stages.s1.searchAssist.${key}`) : code;
  };
  const labelCategory = (code: string) => {
    const key = categoryLabelKey(code);
    return key ? tr(`stages.s1.searchAssist.${key}`) : code;
  };
  return (
    <ul className="sizing-note-list mt-1 mb-0" aria-label={ta("candidateResults")}>
      {candidates.map((c, i) => {
        const url = safeHttpUrl(c.url);
        const label = c.title || c.url || "—";
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: candidate entries are positional and URLs may repeat
          <li key={`${c.url}-${i}`} className="mb-1" style={{ overflowWrap: "anywhere" }}>
            <div className="flex flex-wrap items-baseline gap-1">
              {url ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[color:var(--accent)] underline"
                  aria-label={`${label} (${ta("opensNewWindow")})`}
                >
                  {label}
                </a>
              ) : (
                <span>{label}</span>
              )}
              {typeof c.quoteVerified === "boolean" && (
                <span className={`status-chip ${c.quoteVerified ? "status-approved" : "status-amber"}`}>
                  {c.quoteVerified ? ta("quoteVerified") : ta("quoteUnverified")}
                </span>
              )}
              {(c.skipReason || c.reason) && (
                <span className="status-chip status-amber">{labelReason((c.skipReason || c.reason) as string)}</span>
              )}
            </div>
            {c.url && <div className="text-[color:var(--muted-fg)]">{c.url}</div>}
            {c.category && <div className="text-[color:var(--muted-fg)]">{labelCategory(c.category)}</div>}
            {c.quote && (
              <p className="m-0 mt-0.5">
                <span className="text-[color:var(--muted-fg)]">{ta("quoteLabel")}: </span>
                <q>{c.quote}</q>
              </p>
            )}
            {url && (
              <button
                type="button"
                className="btn-ghost btn-sm mt-1"
                disabled={busy}
                aria-label={`${ta("extractUrl")}: ${label}`}
                onClick={() => onExtractUrl(url)}
              >
                {extractingUrl === url ? ta("extracting") : ta("extractUrl")}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function SearchAssistSection({
  assistBusy,
  extractingUrl,
  assistError,
  assistResult,
  lastKeywords,
  prefillApplied,
  onUrlSubmit,
  onKeywordSearch,
  onExtractUrl,
  onRerun,
}: {
  assistBusy: boolean;
  extractingUrl: string | null;
  assistError: string | null;
  assistResult: SearchAssistResponse | null;
  lastKeywords: string[];
  prefillApplied: boolean;
  onUrlSubmit: (url: string) => void;
  onKeywordSearch: (keywords: string[]) => void;
  onExtractUrl: (url: string) => void;
  onRerun?: (opts?: { extraQueries?: string[] }) => void;
}) {
  const ta = useTranslations("stages.s1.searchAssist");
  const tr = useTranslations();
  const [urlInput, setUrlInput] = useState("");
  const [keywordsInput, setKeywordsInput] = useState("");
  const keywordParse = parseKeywords(keywordsInput);
  const labelReason = (code: string) => {
    const key = reasonLabelKey(code);
    return key ? tr(`stages.s1.searchAssist.${key}`) : code;
  };

  return (
    <section
      aria-label={ta("title")}
      aria-busy={assistBusy}
      className="sizing-grade-card mb-2"
      data-testid="search-assist-section"
    >
      <h3 className="text-[length:var(--fs-body)] mt-0 mb-1">{ta("title")}</h3>
      <p className="mt-0 mb-2 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{ta("publicOnlyNotice")}</p>

      <form
        className="mb-2 flex flex-wrap items-end gap-2"
        aria-label={ta("urlFormLabel")}
        data-testid="search-assist-url-form"
        onSubmit={(e) => {
          e.preventDefault();
          const url = urlInput.trim();
          if (!url || assistBusy) return;
          onUrlSubmit(url);
        }}
      >
        <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          <span>{ta("urlLabel")}</span>
          <input
            type="url"
            name="assist_url"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder={ta("urlPlaceholder")}
            className="sizing-new-input"
            style={{ width: "min(100%, 20rem)" }}
          />
        </label>
        <button type="submit" className="btn-ghost btn-sm" disabled={assistBusy || urlInput.trim() === ""}>
          {extractingUrl && extractingUrl === urlInput.trim() ? ta("extracting") : ta("extractUrl")}
        </button>
      </form>

      <div className="mb-1 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-0.5 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          <span>{ta("keywordsLabel")}</span>
          <input
            name="assist_keywords"
            value={keywordsInput}
            onChange={(e) => setKeywordsInput(e.target.value)}
            className="sizing-new-input"
            style={{ width: "min(100%, 20rem)" }}
            aria-invalid={keywordParse.tooLong ? "true" : undefined}
            aria-describedby={keywordParse.tooLong ? "assist-keywords-hint" : undefined}
          />
        </label>
        <button
          type="button"
          className="btn-ghost btn-sm"
          disabled={assistBusy || keywordParse.keywords.length === 0 || keywordParse.tooLong}
          onClick={() => onKeywordSearch(keywordParse.keywords)}
        >
          {ta("keywordSearch")}
        </button>
        {onRerun && lastKeywords.length > 0 && (
          <button
            type="button"
            className="btn-ghost btn-sm"
            disabled={assistBusy}
            data-testid="rerun-with-keywords"
            onClick={() => onRerun({ extraQueries: lastKeywords })}
          >
            {ta("rerunWithKeywords")}
          </button>
        )}
      </div>
      {keywordParse.tooLong && (
        <p
          id="assist-keywords-hint"
          role="alert"
          className="mt-0 mb-1 text-[length:var(--fs-caption)] text-[color:var(--red-fg)]"
        >
          {ta("keywordTooLong", { limit: MAX_KEYWORD_LENGTH })}
        </p>
      )}

      {assistBusy && (
        <p role="status" className="mt-0 mb-1 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">
          {ta("extracting")}
        </p>
      )}
      {assistError && (
        <p role="alert" className="mt-0 mb-1 text-[length:var(--fs-caption)] text-[color:var(--red-fg)]">
          {assistError}
        </p>
      )}
      {prefillApplied && (
        <p role="status" className="mt-0 mb-1 text-[length:var(--fs-caption)] text-[color:var(--green-fg)]">
          {ta("prefillApplied")}
        </p>
      )}

      {assistResult && (
        <div className="mt-2" data-testid="search-assist-results">
          {assistResult.warnings && assistResult.warnings.length > 0 && (
            <ul className="sizing-note-list mt-0 mb-1" aria-label={ta("warningsLabel")}>
              {assistResult.warnings.map((w, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: warning code strings may repeat; static per response
                <li key={`${w}-${i}`}>
                  <span className="status-chip status-amber">{labelReason(w)}</span>
                </li>
              ))}
            </ul>
          )}
          {assistResult.candidates && assistResult.candidates.length > 0 ? (
            <AssistCandidates
              candidates={assistResult.candidates}
              busy={assistBusy}
              extractingUrl={extractingUrl}
              onExtractUrl={onExtractUrl}
            />
          ) : (
            <p className="m-0 text-[length:var(--fs-caption)] text-[color:var(--muted-fg)]">{ta("noResult")}</p>
          )}
          {assistResult.quotes && assistResult.quotes.length > 0 && (
            <div className="mt-2">
              <h4 className="m-0 mb-1 text-[length:var(--fs-caption)] font-semibold">{ta("quotesLabel")}</h4>
              <ul className="sizing-note-list m-0" aria-label={ta("quotesLabel")}>
                {assistResult.quotes.map((q, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: quote entries are positional
                  <li key={`${q.url}-${i}`} style={{ overflowWrap: "anywhere" }}>
                    <span className={`status-chip ${q.verified ? "status-approved" : "status-amber"}`}>
                      {q.verified ? ta("quoteVerified") : ta("quoteUnverified")}
                    </span>{" "}
                    <q>{q.quote}</q>
                    <span className="block text-[color:var(--muted-fg)]">{q.url}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
