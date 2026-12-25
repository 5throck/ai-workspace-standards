// @version 1.2.0
// 1.2.0: in-app collection (수집 실행) — betaCollectUrl + BetaCollectRun/parseBetaCollectRun for the status poll
// (the run shape is shared with the ECOS collection; see use-collect-run.ts).
// Pure view helpers for the WACC beta panel's collection-status block.
// Mirrors the `collection` object returned by GET /api/projects/[id]/wacc/beta-series.

import { catalogText } from "./localization/prose.ts";

export type BetaCollectionStatus = "ready" | "insufficient" | "no_index" | "no_stock" | "none";

export interface BetaSeriesStat {
  count: number;
  first_date: string | null;
  last_date: string | null;
}

export type BetaIndexMarket = "KOSPI" | "KOSDAQ";
export type BetaListingMarket = "KOSPI" | "KOSDAQ" | "KONEX" | "unknown";

export interface BetaIndexOption {
  series_id: string;
  label: BetaIndexMarket;
  count: number;
  selected: boolean;
}

export interface BetaCollection {
  subject_company_id: string;
  subject_company_name: string | null;
  stock_series_id: string;
  index_series_id: string;
  /** Selected index (optional for responses predating the index choice). */
  index_market?: BetaIndexMarket;
  listing_market?: BetaListingMarket;
  index_fallback?: boolean;
  price: BetaSeriesStat;
  index: BetaSeriesStat;
  aligned: BetaSeriesStat;
  source_registered: boolean;
  status: BetaCollectionStatus;
  min_rows: number;
  hint_code: "run_collection" | "ticker_unresolved" | "insufficient_overlap" | "ok" | "index_fallback";
  runbook_command: string;
}

/** True when the textarea may be filled from the collected rows. */
export function shouldFillRows(status: BetaCollectionStatus): boolean {
  return status === "ready" || status === "insufficient";
}

/** True when the runbook command should be offered (nothing usable collected). */
export function showsRunbook(status: BetaCollectionStatus): boolean {
  return status === "none" || status === "no_stock" || status === "no_index";
}

/** Tone maps to existing Onyx tokens in the panel: ok / warn / danger. */
export function statusTone(status: BetaCollectionStatus): "ok" | "warn" | "danger" {
  if (status === "ready") return "ok";
  if (status === "insufficient") return "warn";
  return "danger";
}

function indexName(market: BetaIndexMarket, locale: string): string {
  return catalogText(locale, `components.betaCollectionView.index.${market}`);
}

const bcv = (locale: string, suffix: string, params: Record<string, string | number> = {}): string =>
  catalogText(locale, `components.betaCollectionView.${suffix}`, params);

/** Select-option label; the listing market's index carries "(상장시장 기준)". */
export function indexOptionLabel(
  market: BetaIndexMarket,
  listing: BetaListingMarket | undefined,
  locale = "ko",
): string {
  return bcv(locale, "optionLabel", {
    name: indexName(market, locale),
    note: listing === market ? bcv(locale, "listingMarketNote") : "",
  });
}

/** Explains which index is paired with the stock and why. */
export function indexPairingNote(
  c: Pick<BetaCollection, "index_market" | "listing_market" | "index_fallback">,
  explicit: boolean,
  locale = "ko",
): string {
  const m = c.index_market ?? "KOSPI";
  const name = bcv(locale, "indexFullName", { name: indexName(m, locale) });
  const listing = c.listing_market ?? "unknown";
  if (c.index_fallback) return bcv(locale, "pairing.fallback", { name });
  if (explicit) return bcv(locale, "pairing.explicit", { name });
  if (listing === "unknown") return bcv(locale, "pairing.unknownListing", { name });
  if (listing === m) return bcv(locale, "pairing.sameListing", { name, listing });
  return bcv(locale, "pairing.otherListing", { name, listing });
}

/** GET URL for the beta-series route; index=null leaves the default to the API. */
export function betaSeriesUrl(projectId: string, index: BetaIndexMarket | null): string {
  const base = `/api/projects/${encodeURIComponent(projectId)}/wacc/beta-series`;
  return index ? `${base}?index=${index}` : base;
}

export function statusMessage(
  c: Pick<BetaCollection, "status" | "aligned" | "min_rows"> & Partial<Pick<BetaCollection, "index_market">>,
  locale = "ko",
): string {
  switch (c.status) {
    case "none":
      return bcv(locale, "status.none");
    case "no_stock":
      return bcv(locale, "status.noStock");
    case "no_index":
      return bcv(locale, "status.noIndex", { index: c.index_market ?? "KOSPI" });
    case "insufficient":
      return bcv(locale, "status.insufficient", { count: c.aligned.count, min: c.min_rows });
    case "ready":
      return bcv(locale, "status.ready", { count: c.aligned.count });
  }
}

export function formatSeriesStat(label: string, s: BetaSeriesStat, locale = "ko"): string {
  if (s.count === 0) return bcv(locale, "seriesStatZero", { label });
  return bcv(locale, "seriesStat", {
    label,
    count: s.count,
    first: s.first_date ?? "",
    last: s.last_date ?? "",
  });
}

/** Data source shown in step 1 of the regression tab. */
export type BetaSourceMode = "collected" | "paste";

/** Collected data is the default only when the collection has usable rows. */
export function defaultSourceMode(status: BetaCollectionStatus | undefined): BetaSourceMode {
  return status !== undefined && shouldFillRows(status) ? "collected" : "paste";
}

/** "N일 (first ~ last)" without the label, for the status definition list. */
export function seriesRange(s: BetaSeriesStat, locale = "ko"): string {
  if (s.count === 0) return bcv(locale, "rangeZero");
  return bcv(locale, "range", { count: s.count, first: s.first_date ?? "", last: s.last_date ?? "" });
}

/** Inline reason shown next to the disabled run button. */
export function runDisabledReason(rowCount: number, status: BetaCollectionStatus | undefined, locale = "ko"): string {
  if (rowCount < 2 && status !== undefined && shouldFillRows(status)) {
    return bcv(locale, "run.disabledLoadFirst");
  }
  return bcv(locale, "run.disabledNoInput");
}

export interface BetaSeriesRow {
  date: string;
  price: number;
  index: number;
}

export type BetaSeriesParse =
  | {
      ok: true;
      collection: BetaCollection | null;
      rows: BetaSeriesRow[];
      indexOptions: BetaIndexOption[];
      defaultIndex: BetaIndexMarket | null;
    }
  | { ok: false; message: string };

export const BETA_SERIES_LOAD_ERROR = catalogText("ko", "components.betaCollectionView.loadError");

/**
 * Interprets a GET beta-series response. The API uses the standard envelope
 * {data, meta, error} (lib/envelope.ts) — there is NO `ok` field, so success is
 * HTTP ok + non-null data + null error.
 */
export function parseBetaSeriesResponse(httpOk: boolean, body: unknown, locale = "ko"): BetaSeriesParse {
  const b = (body && typeof body === "object" ? body : null) as {
    data?: {
      collection?: BetaCollection | null;
      rows?: BetaSeriesRow[];
      index_options?: BetaIndexOption[];
      default_index?: BetaIndexMarket;
    } | null;
    error?: { message?: string } | null;
  } | null;
  if (!httpOk || !b?.data || b.error != null) {
    return { ok: false, message: b?.error?.message || catalogText(locale, "components.betaCollectionView.loadError") };
  }
  return {
    ok: true,
    collection: b.data.collection ?? null,
    rows: Array.isArray(b.data.rows) ? b.data.rows : [],
    indexOptions: Array.isArray(b.data.index_options) ? b.data.index_options : [],
    defaultIndex: b.data.default_index === "KOSPI" || b.data.default_index === "KOSDAQ" ? b.data.default_index : null,
  };
}

/** POST (start) / GET (latest run status) — the in-app "수집 실행" endpoint. */
export function betaCollectUrl(projectId: string): string {
  return `/api/projects/${encodeURIComponent(projectId)}/wacc/beta-series/collect`;
}

export interface BetaCollectRun {
  run_id: string;
  status: "running" | "success" | "failed";
  started_at: string;
  finished_at: string | null;
  error: string | null;
  result: Record<string, unknown> | null;
}

/** Narrow the GET .../collect payload ({project_id, run}) to a run, or null when none/unrecognised. */
export function parseBetaCollectRun(data: unknown): BetaCollectRun | null {
  const run = (data as { run?: unknown } | null | undefined)?.run as Partial<BetaCollectRun> | null | undefined;
  if (!run || typeof run.run_id !== "string") return null;
  if (run.status !== "running" && run.status !== "success" && run.status !== "failed") return null;
  return {
    run_id: run.run_id,
    status: run.status,
    started_at: String(run.started_at ?? ""),
    finished_at: run.finished_at ?? null,
    error: run.error ?? null,
    result: run.result ?? null,
  };
}
