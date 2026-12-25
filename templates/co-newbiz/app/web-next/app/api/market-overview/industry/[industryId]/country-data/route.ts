// GET /api/market-overview/industry/[industryId]/country-data
// Country-level market data read API (design 2026-12-14-s1-single-source-pinning
// §6.6 (b), §7.5, §10.4; D-P11, D-16, R-17/R-18).
// Auth: same as existing market-overview read routes — authenticate +
// requireBusinessActor(ctx, "read") (401 unauthenticated, 403 forbidden;
// unknown industry/version -> 404-not-403). Response is read-only, redacted
// (no internal row ids / analysis_id / matrix_version_id / capture_batch /
// created_by), source_url only http(s), unresolved payload_json never exposed.
import { getDb } from "../../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../../lib/envelope.ts";
import { readCountryMarketData } from "../../../../../../lib/country-market-data.ts";
import { isKnownCountryIso2 } from "../../../../../../lib/country-taxonomy.ts";
import { classifyStoredVersionGrounding } from "../../../../../../lib/s1-grounding.ts";

const METRICS = new Set(["size", "share", "cagr"]);

export async function GET(request: Request, { params }: { params: Promise<{ industryId: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const denied = requireBusinessActor(auth.auth, "read");
  if (denied) return denied;
  const { industryId } = await params;
  const db = getDb();
  if (!db.query("SELECT id FROM md_industry WHERE id = ?").get(industryId)) return notFound();
  const url = new URL(request.url);
  const versionId = url.searchParams.get("version_id")?.trim() || null;
  const isoRaw = url.searchParams.get("iso_code")?.trim() || null;
  const metric = url.searchParams.get("metric")?.trim() || null;
  const yearRaw = url.searchParams.get("year")?.trim() || null;
  const region = url.searchParams.get("region")?.trim() || null;
  const allowPartialRaw = url.searchParams.get("allow_partial_rollup");
  const allowPartialRollup = allowPartialRaw === "true" || allowPartialRaw === "1";

  if (isoRaw !== null) {
    if (!/^[A-Z]{2}$/.test(isoRaw) || !isKnownCountryIso2(isoRaw)) {
      return badRequest("invalid_iso_code", "iso_code must be an uppercase ISO 3166-1 alpha-2 code (e.g. KR).");
    }
  }
  if (metric !== null && !METRICS.has(metric)) {
    return badRequest("invalid_metric", "metric must be one of: size, share, cagr.");
  }
  let year: number | null = null;
  if (yearRaw !== null) {
    if (!/^\d{4}$/.test(yearRaw)) return badRequest("invalid_year", "year must be a four-digit integer year.");
    year = Number(yearRaw);
  }
  if (versionId) {
    const version = db
      .query(
        "SELECT mv.id, mv.payload FROM market_sizing_version mv JOIN market_sizing_analysis a ON a.id = mv.analysis_id WHERE mv.id = ? AND a.industry_id = ? AND mv.invalidated_at IS NULL",
      )
      .get(versionId, industryId) as { id: string; payload: string } | undefined;
    if (!version || !classifyStoredVersionGrounding(version.payload).grounded) return notFound();
  }
  const result = readCountryMarketData(db, {
    industryId,
    sizingVersionId: versionId,
    isoCode: isoRaw,
    metric,
    year,
    region,
    allowPartialRollup,
  });
  return ok(result, 200);
}
