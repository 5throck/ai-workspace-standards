// Track advisory (ADR-0104) — deterministic greenfield/brownfield
// recommendation + base rates + re-review triggers for the S4 decision
// surface. Read-only: the human decision is still recorded via the
// route-decision POST (boundary #2).
// flow.spec v2.4.0 — the response also carries `s1Evidence` (market size,
// CAGR, competitive structure, capability-gap summary) so the S4 screen can
// render the market/competitive/capability grounding inline from the same
// source the advisory signals read.
import { authenticate, requireBusinessActor } from "../../../../../lib/auth.ts";
import { computeTrackAdvisory } from "../../../../../lib/track-advisory.ts";
import {
  gapCautions,
  parseGapRegister,
  summarizeGap,
  type CapabilityGapRow,
} from "../../../../../lib/capability-gap.ts";
import { notFound, ok } from "../../../../../lib/envelope.ts";
import { getDb } from "../../../../../../../db/client.ts";
import { route } from "../../../../../lib/route.ts";
import { resolveS1Reference } from "../../../../../lib/s1-reference.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { resolveOutputLocale } from "../../../../../lib/stage-prose.ts";
import { overlayLocalized } from "../../../../../lib/localization/read.ts";
import { localizeProseDeep } from "../../../../../lib/localization/server-prose.ts";
import type { Locale } from "../../../../../i18n/config.ts";

export const GET = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "read");
    if (denied) return denied;
  }
  const { id } = await params;
  const db = getDb();
  const opp = db.query("SELECT id, market_scope, capability_gap_json FROM opportunity WHERE id = ?").get(id) as
    | { id: string; market_scope: string | null; capability_gap_json: string | null }
    | undefined;
  if (!opp) return notFound();
  const outputLocale = resolveOutputLocale(await resolveRequestLocale(request, auth.auth, { db }));
  const advisory = computeTrackAdvisory(db, id, outputLocale);

  // S1 근거 — 기회 정본 pin(S1 참조 해석기, design 2026-12-15 D-1/D-2).
  // 최신 직접 조회는 하지 않는다.
  const ref = resolveS1Reference(db, id, { purpose: "industry_market" });
  const version = ref.version_id && ref.payload ? { version_no: ref.version_no ?? 0, payload: ref.payload } : undefined;
  const industryName = ref.industry_name ?? opp.market_scope ?? "";
  let s1Evidence: {
    industryName: string;
    versionNo: number | null;
    marketSizeUsdB: number | null;
    cagr: number | null;
    /** Which rate `cagr` is — `last_leg` means a reversed composite (§3.4.2). */
    cagrBasis?: "single" | "last_leg";
    cagrBreakPeriod?: string;
    cagrLegs?: Array<{ fromPeriod: string; toPeriod: string; cagrPct: number | null }>;
    competitive: { structure: string; players: Array<{ name: string; tier: string; note: string }> } | null;
  } | null = null;
  if (version) {
    try {
      const parsedVersion = JSON.parse(version.payload) as {
        matrix?: {
          anchor?: { total?: number };
          consistency?: {
            bottomUpCagr?: number;
            bottomUpCagrBasis?: "single" | "last_leg";
            bottomUpCagrBreakPeriod?: string;
            bottomUpCagrLegs?: Array<{ fromPeriod: string; toPeriod: string; cagrPct: number | null }>;
          };
          competitive?: { structure?: string; players?: Array<{ name?: string; tier?: string; note?: string }> };
        };
      };
      const localizedVersion =
        ref.version_id != null
          ? (localizeProseDeep(
              overlayLocalized(parsedVersion, "market_sizing_version", ref.version_id, outputLocale as Locale, { db }),
              outputLocale,
            ) as typeof parsedVersion)
          : parsedVersion;
      const m = localizedVersion.matrix ?? {};
      const players = (m.competitive?.players ?? [])
        .map((p) => ({
          name: String(p?.name ?? "").trim(),
          tier: String(p?.tier ?? "niche"),
          note: String(p?.note ?? "").trim(),
        }))
        .filter((p) => p.name)
        .slice(0, 12);
      s1Evidence = {
        industryName,
        versionNo: version.version_no,
        marketSizeUsdB: m.anchor?.total ?? null,
        cagr: m.consistency?.bottomUpCagr ?? null,
        ...(m.consistency?.bottomUpCagrBasis ? { cagrBasis: m.consistency.bottomUpCagrBasis } : {}),
        ...(m.consistency?.bottomUpCagrBreakPeriod ? { cagrBreakPeriod: m.consistency.bottomUpCagrBreakPeriod } : {}),
        ...(m.consistency?.bottomUpCagrLegs ? { cagrLegs: m.consistency.bottomUpCagrLegs } : {}),
        competitive: m.competitive?.structure ? { structure: m.competitive.structure, players } : null,
      };
    } catch {
      /* malformed payload — no evidence */
    }
  }

  let localizedGapJson = opp.capability_gap_json;
  let gapLocalization: unknown = null;
  if (opp.capability_gap_json) {
    try {
      const rawGap = JSON.parse(opp.capability_gap_json) as unknown;
      if (rawGap && typeof rawGap === "object" && !Array.isArray(rawGap)) {
        const overlaidGap = overlayLocalized(rawGap, "opportunity_capability_gap", opp.id, outputLocale as Locale, {
          db,
        });
        gapLocalization = overlaidGap._localization ?? null;
        localizedGapJson = JSON.stringify(overlaidGap);
      }
    } catch {
      /* malformed stored JSON — keep the tolerant parse below */
    }
  }
  const gapReg = parseGapRegister(localizedGapJson);
  const gapSummary = { rows: gapReg.rows, ...summarizeGap(gapReg.rows) };
  const capabilityGap =
    gapReg.rows.length > 0
      ? {
          total: gapSummary.total,
          evaluated: gapSummary.evaluated,
          leading: gapSummary.leading,
          average: gapSummary.average,
          partial: gapSummary.partial,
          none: gapSummary.none,
          // Deprecated aliases kept for one release (ADR-0172): met = leading + average, unmet = none.
          met: gapSummary.leading + gapSummary.average,
          unmet: gapSummary.none,
          coveragePct: gapSummary.coveragePct,
          essentialCoveragePct: gapSummary.essentialCoveragePct,
          ...(gapLocalization ? { _localization: gapLocalization } : {}),
          unmetRows: gapReg.rows
            .filter((r: CapabilityGapRow) => r.held.status === "none")
            .map((r) => ({ capability: r.capability, resolution: r.resolution })),
          // ADR-0172 §6: 필수 rows that are 부분 보유/미보유 ("큰 격차 주의"). Caution only, never a gate.
          largeGapRows: gapReg.rows
            .filter((r: CapabilityGapRow) => gapCautions(r).some((c) => c.key === "large_gap"))
            .map((r) => ({ capability: r.capability, resolution: r.resolution })),
          // S4 평가 근거 탭 (2026-09-15 사용자 요구) — S3에서 확정한 필요 역량
          // 수준 전체 행을 그대로 노출해 역량 관련 5기준(역량 결정성·통합
          // 역량·역량확보 속도) 채점의 근거로 쓰게 한다.
          rows: gapReg.rows.map((r: CapabilityGapRow) => ({
            capability: r.capability,
            necessity: r.necessity,
            source: r.source,
            cautions: gapCautions(r)
              .filter((c) => c.key !== "unevaluated")
              .map((c) => ({ key: c.key, label: c.label, tone: c.tone })),
            held: { status: r.held.status, holders: r.held.holders, evidence: r.held.evidence },
            resolution: r.resolution,
          })),
        }
      : null;

  return ok({ ...advisory, s1Evidence, capabilityGap }, 200);
});
