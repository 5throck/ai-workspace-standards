// GET/PUT /api/opportunities/[id]/entry-market-derivation — the S2 entry-market
// surface (ADR-0179 amendment slice B storage; ADR-0181 normalized). GET
// returns the stored chain plus the always-COMPUTED value (S1 anchor × product
// of factors at the pinned version's year-1 baseline) and, additively since
// ADR-0181: market_brief / currency / growth_rate / fx (per-currency reference
// rates) / region_trends (read-only S1 matrix trends for the selected regions).
// The scope verdict is RECORD-LEVEL since ADR-0181 (supersedes §B.5): the
// person's selection vs the anchor's declared scope via compareAnchorScope.
// Tolerant on read failures; an opportunity with no pinned S1 link is a 409
// not_linked (additive fields still ride the body so the card renders).
//
// PUT is HUMAN-ONLY (boundary #2; in HUMAN_ONLY_ROUTES + the MCP-coverage
// exclusions): a person (analyst+) replaces the WHOLE chain atomically
// ({steps:[…]}), clears it ({steps:null}), and — ADR-0181 — sets the
// aggregate inputs on the SAME audited PUT: market_brief, currency,
// growth_rate (RATIO 0..1; percent-scale input is a 400 — the review board's
// unit-trap fix) and fx (per-currency {currency, rate, volatility} rows).
// Storage is the 0151 FK tables via the entry-market repository (JSON columns
// are frozen read-only fallbacks). Strict validation everywhere; a factor or
// a rate is never fabricated. Audit: opportunity_entry_market.write,
// target "<id>#entry-market@<via>".
import { NextResponse } from "next/server";
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, callPathOf, humanOnlyDenied, requireBusinessActor } from "../../../../../lib/auth.ts";
import { badRequest, fail, notFound, ok } from "../../../../../lib/envelope.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import {
  computeEntryMarketChain,
  confidenceLoweringCount,
  entryMarketConfidenceNote,
  entryMarketScopeNote,
  ENTRY_MARKET_MAX_STEPS,
  normalizeEntryMarketDerivationInput,
  regionDefinitionCaveat,
  type EntryMarketDerivation,
} from "../../../../../lib/entry-market.ts";
import { compareAnchorScope, anchorScopeConfidenceNote } from "../../../../../lib/anchor-scope.ts";
import { resolveRequestLocale } from "../../../../../lib/request-locale.ts";
import { loadCurrentLocalizedRows, overlayLocalized } from "../../../../../lib/localization/read.ts";
import {
  replaceLocalizedSourceRows,
  insertLocalizedSourceRows,
} from "../../../../../lib/localization/source-writes.ts";
import { enqueueEagerLocalizationJobs } from "../../../../../lib/localization/enqueue.ts";
import { checkSegmentReferences } from "../../../../../lib/market-sizing.ts";
import {
  readSizingEffectiveScope,
  readSizingMarketGeography,
  readSizingRegionTrends,
  readSizingRegions,
  readSizingSegmentAxis,
  readSizingSegments,
} from "../../../../../lib/sizing-payload.ts";
import { resolveTargetScopeForAxis } from "../../../../../lib/target-scope.ts";
import { readCountryOptionsForVersion } from "../../../../../lib/country-market-data.ts";
import { extractSizingVersionScope } from "../../../../../lib/anchor-scope.ts";
import { classifyStoredVersionGrounding } from "../../../../../lib/s1-grounding.ts";
import {
  loadLinkedScopeContext,
  readChain,
  readEntryMarketRecord,
  readFx,
  readTargetScope,
  writeChain,
  clearChain,
  writeEntryMarketMeta,
  writeFx,
} from "../../../../../../../db/repositories/entry-market.repository.ts";
import { readSizingLink } from "../sizing-link/route.ts";
import { readLatestSegmentRemap } from "../../../../../../../db/repositories/segment-axis-remap.repository.ts";

/** The linked version's EFFECTIVE declared unit (explicit declaration, then
 *  the pipeline $B convention) — ADR-0181 amendment. */
function linkedDeclaredUnit(db: ReturnType<typeof getDb>, opportunityId: string): string | null {
  const link = readSizingLink(db, opportunityId);
  if (!link?.link) return null;
  const eff = readSizingEffectiveScope(pinnedPayload(db, link.link.version_id));
  return eff?.unit_basis ?? null;
}

/** The pinned version's stored payload (S1 is FROZEN — read only; D-9 guard). */
function pinnedPayload(db: ReturnType<typeof getDb>, versionId: string): string | null {
  const v = db.query("SELECT payload, invalidated_at FROM market_sizing_version WHERE id = ?").get(versionId) as
    | { payload: string | null; invalidated_at: string | null }
    | undefined;
  if (!v?.payload || v.invalidated_at != null || !classifyStoredVersionGrounding(v.payload).grounded) return null;
  return v.payload;
}

const FX_RATE_MAX = 1_000_000;

/** The newest version BELOW the pinned one whose axis still contains every stored
 *  code (design §6.4 (나)) — "이전 버전(vN) 기준" for a reference that auto-linking
 *  moved out from under. Reads the same payload the pinned version was read from;
 *  tolerant (an unparsable payload simply has no axis). */
function lastValidSegmentVersion(
  db: ReturnType<typeof getDb>,
  analysisId: string,
  pinnedVersionNo: number,
  staleCodes: string[],
): number | null {
  const rows = db
    .query(
      `SELECT version_no, payload FROM market_sizing_version
       WHERE analysis_id = ? AND version_no < ? AND invalidated_at IS NULL
         AND COALESCE(json_extract(payload, '$.matrix.primarySource.raw.sourceType'), '') <> 'llm_prior'
       ORDER BY version_no DESC`,
    )
    .all(analysisId, pinnedVersionNo) as Array<{ version_no: number; payload: string }>;
  for (const row of rows) {
    if (!classifyStoredVersionGrounding(row.payload).grounded) continue;
    const known = new Set(readSizingSegments(row.payload).map((s) => s.code));
    if (known.size > 0 && staleCodes.every((code) => known.has(code))) return row.version_no;
  }
  return null;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  const row = db.query("SELECT market_size_krw_m, growth_rate FROM opportunity WHERE id = ?").get(id) as
    | { market_size_krw_m: number | null; growth_rate: number | null }
    | undefined;
  if (!row) return notFound();
  // Additive card fields (2026-10-17 redesign §5.1 + ADR-0181): scope_set /
  // scope_unit_basis / legacy_anchor / record inputs ride even the not-linked
  // 409 body so an unlinked opportunity still renders its strip. Tolerant.
  const scope = readTargetScope(db, id);
  const scopeSet = scope != null;
  // ADR-0181 follow-up: the unit resolves from the LINKED S1 declaration
  // (analysis unit_basis / $B convention) — the saved scope no longer
  // carries it.
  const scopeUnitBasis = linkedDeclaredUnit(db, id);
  const legacyAnchor = { market_size_krw_m: row.market_size_krw_m ?? null, growth_rate: row.growth_rate ?? null };
  const record = readEntryMarketRecord(db, id);
  const fx = readFx(db, id);
  // ADR-0230 / design 2026-12-19-multilingual-coverage §8 S2: overlay the
  // entry-market aggregate brief from localized_content in the request locale.
  const entryMarketRow = db.query("SELECT id, market_brief FROM entry_market WHERE opportunity_id = ?").get(id) as
    | { id: string; market_brief: string | null }
    | undefined;
  // Manifest table_row entity id is entry_market.id; tolerate callers that keyed
  // the localized rows by the owning opportunity id when the table row has none.
  const entryMarketEntityId = entryMarketRow
    ? loadCurrentLocalizedRows(db, "entry_market", entryMarketRow.id).length > 0 ||
      loadCurrentLocalizedRows(db, "entry_market", id).length === 0
      ? entryMarketRow.id
      : id
    : null;
  const marketOverlay =
    entryMarketRow && entryMarketEntityId
      ? overlayLocalized(
          { market_brief: entryMarketRow.market_brief },
          "entry_market",
          entryMarketEntityId,
          outputLocale,
          { db },
        )
      : null;
  const localizedMarketBrief = marketOverlay?.market_brief ?? record?.market_brief ?? null;
  const marketLocalization = marketOverlay?._localization ?? null;
  const additive = { scope_set: scopeSet, scope_unit_basis: scopeUnitBasis, legacy_anchor: legacyAnchor };
  const linked = readSizingLink(db, id);
  if (!linked?.link) {
    const res = fail(
      409,
      "not_linked",
      "No linked S1 market-sizing analysis — the derivation chain is computed only from the linked S1 version anchors (link sizing-link first).",
    );
    try {
      const body = (await res.json()) as { data: unknown; error: unknown };
      body.data = {
        ...additive,
        market_brief: localizedMarketBrief,
        currency: record?.currency ?? null,
        growth_rate: record?.growth_rate ?? null,
        fx,
        ...(marketLocalization ? { _localization: marketLocalization } : {}),
      };
      return NextResponse.json(body, { status: 409 });
    } catch {
      return res;
    }
  }
  let derivation: EntryMarketDerivation | null = null;
  try {
    derivation = readChain(db, id);
  } catch (_err) {
    derivation = null;
  }
  // Entry-market step rows carry their own ids (manifest table_row entity
  // `entry_market_step`); overlay each step note and keep its metadata.
  if (derivation) {
    const stepIds = entryMarketRow
      ? (db
          .query("SELECT id FROM entry_market_step WHERE entry_market_id = ? ORDER BY seq")
          .all(entryMarketRow.id) as Array<{ id: string }>)
      : [];
    derivation = {
      ...derivation,
      steps: derivation.steps.map((step, i) => {
        const stepRow = stepIds[i];
        if (!stepRow) return step;
        const overlaidStep = overlayLocalized(
          { note: (step as { note?: string | null }).note ?? null },
          "entry_market_step",
          stepRow.id,
          outputLocale,
          { db },
        );
        const note = typeof overlaidStep.note === "string" ? overlaidStep.note : (step as { note?: string }).note;
        const meta = overlaidStep._localization;
        const hasMeta = meta && (Object.keys(meta.served).length > 0 || meta.fallbacks.length > 0);
        return {
          ...step,
          ...(note !== undefined ? { note } : {}),
          ...(hasMeta ? { _localization: meta } : {}),
        };
      }),
    };
  }
  let computed = null;
  if (derivation && linked.reference?.anchor_value_krw_m != null) {
    computed = computeEntryMarketChain(linked.reference.anchor_value_krw_m, derivation.steps);
  }
  // ADR-0181 (supersedes §B.5): RECORD-LEVEL scope verdict — the person's
  // selection vs the anchor's DECLARED scope. Regions decide; advisory only.
  let scopeFlag: { status: string; reason: string; note: string } | null = null;
  if (derivation && scope) {
    // ADR-0181 amendment: the anchor side uses the EFFECTIVE coverage
    // (explicit declaration, then the pipeline $B-payload convention) so a
    // legacy undeclared version still produces a meaningful verdict.
    const anchorPayload = pinnedPayload(db, linked.link.version_id);
    const anchorScope = extractSizingVersionScope(anchorPayload) ?? readSizingEffectiveScope(anchorPayload);
    const verdict = compareAnchorScope(anchorScope, scope, outputLocale);
    scopeFlag = {
      status: verdict.status,
      reason: verdict.reason,
      note: `${entryMarketScopeNote(outputLocale)} ${anchorScopeConfidenceNote(outputLocale)}`,
    };
  }
  // Read-only S1 trends for the selected regions (S1 frozen — payload read).
  const payloadRow = { payload: pinnedPayload(db, linked.link.version_id) };
  const linkedScopeCtx = loadLinkedScopeContext(db, id);
  const marketGeography = readSizingMarketGeography(payloadRow.payload) ?? linkedScopeCtx.marketGeography;
  const axisCodes = readSizingRegions(payloadRow.payload).map((r) => r.code);
  const resolvedScope = resolveTargetScopeForAxis(scope, axisCodes, undefined, { marketGeography });
  const regionTrends = scope
    ? readSizingRegionTrends(
        payloadRow.payload,
        resolvedScope.effectiveRegions.length > 0 ? resolvedScope.effectiveRegions : scope.regions,
      )
    : [];
  const countryOptions =
    linkedScopeCtx.industryId && linkedScopeCtx.versionId
      ? readCountryOptionsForVersion(db, {
          industryId: linkedScopeCtx.industryId,
          sizingVersionId: linkedScopeCtx.versionId,
          marketGeography,
        }).options
      : [];
  // 세그먼트 참조 정합 (design §6.4 (나)·§6.5) — 저장된 코드(대상 범위 + 진입시장
  // segment_tags)가 **고정된 버전의 축**에 있는지 읽을 때 판정한다. 저장을 막지
  // 않는다: 화면이 비차단 경고로 알리고, 자동 재기입도 하지 않는다(기계가 옛→새
  // 사상을 판단하면 틀린 수치가 조용히 남는다 — §6.4 표). 자동 연결이 기회를 새
  // 버전으로 옮겨 참조가 낡았다면 그 참조가 마지막으로 유효했던 이전 버전 번호를
  // 함께 실어 화면이 "이전 버전(vN) 기준"이라고 말할 수 있게 한다.
  const axisSegments = readSizingSegments(payloadRow.payload);
  const storedSegmentCodes = new Set<string>(scope?.segments ?? []);
  for (const step of derivation?.steps ?? []) for (const tag of step.segment_tags ?? []) storedSegmentCodes.add(tag);
  const staleSegments = axisSegments.length > 0 ? checkSegmentReferences([...storedSegmentCodes], axisSegments) : [];
  // 축 사상 기록(design §6.4, §6.8 지연 ⑥) — 사람이 옛→새 사상을 적용했다면 그
  // 사실이 참조 옆에 남는다. 화면이 "왜 코드가 바뀌었나"를 설명할 수 있어야 하고,
  // 기계가 지어낸 이동과 사람의 진술을 구분할 수 있어야 한다.
  const lastRemap =
    linked.link && linked.reference
      ? readLatestSegmentRemap(db, linked.link.analysis_id, linked.link.version_id)
      : null;
  const segmentReferences =
    axisSegments.length > 0
      ? {
          pinned_version_no: linked.reference?.version_no ?? null,
          stale: staleSegments.map((v) => v.code),
          last_remap: lastRemap
            ? {
                remap_id: lastRemap.remap_id,
                from_version_no: lastRemap.from_version_no,
                to_version_no: lastRemap.to_version_no,
                mapping: lastRemap.mapping,
                unmapped_policy: lastRemap.unmapped_policy,
                unmapped_codes: lastRemap.unmapped_codes,
                affected_opportunities: lastRemap.affected_opportunities,
                applied_by: lastRemap.applied_by,
                applied_at: lastRemap.applied_at,
              }
            : null,
          last_valid_version_no:
            staleSegments.length > 0 && linked.reference
              ? lastValidSegmentVersion(
                  db,
                  linked.link.analysis_id,
                  linked.reference.version_no,
                  staleSegments.map((v) => v.code),
                )
              : null,
        }
      : null;
  return ok(
    {
      link: linked.link,
      reference: linked.reference,
      link_provenance: linked.link_provenance,
      newer_version_available: linked.newer_version_available,
      derivation,
      computed,
      scope_flag: scopeFlag,
      confidence: {
        lowering_count: derivation ? confidenceLoweringCount(derivation.steps) : 0,
        note: entryMarketConfidenceNote(outputLocale),
      },
      region_caveat: regionDefinitionCaveat(outputLocale),
      max_steps: ENTRY_MARKET_MAX_STEPS,
      scope_set: additive.scope_set,
      scope_unit_basis: additive.scope_unit_basis,
      legacy_anchor: additive.legacy_anchor,
      // ADR-0181 additive record inputs (narrative overlaid in request locale):
      market_brief: localizedMarketBrief,
      currency: record?.currency ?? null,
      growth_rate: record?.growth_rate ?? null,
      fx,
      ...(marketLocalization ? { _localization: marketLocalization } : {}),
      matrix_regions: readSizingRegions(payloadRow?.payload ?? null),
      matrix_segments: readSizingSegments(payloadRow?.payload ?? null),
      region_trends: regionTrends,
      segment_references: segmentReferences,
      market_geography: marketGeography ?? null,
      scope_notice: marketGeography == null ? "legacy_default_global" : null,
      resolved_regions: resolvedScope.effectiveRegions,
      legacy_region_aliases: resolvedScope.legacyRegionAliases,
      unresolved_regions: resolvedScope.unresolvedRegions,
      out_of_scope_regions: resolvedScope.outOfScopeRegions,
      country_options: countryOptions,
    },
    200,
  );
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  const denied = humanOnlyDenied(
    ctx,
    "진입시장 산정 입력은 사람만 할 수 있습니다 (boundary #2) — 에이전트는 읽기만 가능합니다.",
  );
  if (denied) return denied;
  {
    const d = requireBusinessActor(ctx, "write", {
      viewerMessage: "Entry-market sizing inputs require the analyst role or higher.",
    });
    if (d) return d;
  }
  const { id } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, ctx, { db });
  const row = db.query("SELECT id FROM opportunity WHERE id = ?").get(id);
  if (!row) return notFound();
  const linked = readSizingLink(db, id);
  if (!linked?.link) {
    return fail(409, "not_linked", "Link an S1 market-sizing analysis before entering entry-market inputs.");
  }
  const body = (await request.json().catch(() => null)) as unknown;
  if (typeof body !== "object" || body === null)
    return badRequest("invalid_request", "Not an entry-market change request.");
  const b = body as Record<string, unknown>;
  const now = new Date().toISOString();
  const touchesChain = b.steps !== undefined;
  const touchesMeta = b.market_brief !== undefined || b.currency !== undefined || b.growth_rate !== undefined;
  const touchesFx = b.fx !== undefined;
  if (!touchesChain && !touchesMeta && !touchesFx) {
    return badRequest(
      "invalid_request",
      "Nothing to change (send at least one of: steps / market_brief / currency / growth_rate / fx).",
    );
  }

  // ── Chain replace/clear (unchanged strict rules, ADR-0179 §B) ──
  let steps: ReturnType<typeof normalizeEntryMarketDerivationInput>["steps"] | null = null;
  if (touchesChain) {
    if (b.steps === null) {
      steps = null;
    } else {
      try {
        ({ steps } = normalizeEntryMarketDerivationInput(b));
      } catch (err) {
        return badRequest("invalid_request", err instanceof Error ? err.message : "invalid derivation");
      }
      if (linked.reference?.anchor_value_krw_m == null) {
        return badRequest(
          "invalid_request",
          "The linked S1 version has no anchor values, so derivation cannot run — link a version with anchors.",
        );
      }
      // Segment tags are COPIES of the target-scope segment codes (the draft
      // derives them from the person's selection), so they inherit the same
      // rule as the target-scope PUT (design 2026-12-12-s1-consistency §6.4;
      // §9.2 item 1): a code the pinned S1 version does not define is a 400 —
      // the same predicate the READ path reports on (`checkSegmentReferences`),
      // applied to the write. Legacy rows are untouched: this only guards new
      // writes, and a row already stored keeps reading with its stale-reference
      // notice (§6.4 (나)).
      const axis = readSizingSegmentAxis(pinnedPayload(db, linked.link.version_id));
      if (axis.codes.length > 0) {
        const axisSet = new Set(axis.codes);
        for (const [i, step] of steps.entries()) {
          const offAxis = (step.segment_tags ?? []).filter((tag) => !axisSet.has(tag));
          if (offAxis.length === 0) continue;
          const pinned = linked.reference?.version_no != null ? `v${linked.reference.version_no}: ` : "";
          const subject =
            offAxis.length === 1
              ? `Segment code "${offAxis[0]}"`
              : `Segment codes ${offAxis.map((c) => `"${c}"`).join(", ")}`;
          return fail(
            400,
            "invalid_request",
            `steps[${i}].segment_tags: ${subject} ${offAxis.length === 1 ? "is" : "are"} not on the pinned S1 version's segment axis (${pinned}${axis.codes.join(", ")}). Pick a segment from the linked S1 matrix, or ask for a re-analysis to change the axis.`,
            {
              segment_codes: offAxis.join(", "),
              axis: axis.codes.join(", "),
              pinned_version_no: linked.reference?.version_no ?? null,
              step_index: i,
            },
          );
        }
      }
    }
  }

  // ── Meta (brief / currency / growth) validation ──
  const meta: { market_brief?: string | null; currency?: string | null; growth_rate?: number | null } = {};
  if (b.market_brief !== undefined) {
    if (b.market_brief === null) meta.market_brief = null;
    else if (typeof b.market_brief === "string" && b.market_brief.trim().length > 0 && b.market_brief.length <= 2000) {
      meta.market_brief = b.market_brief.trim();
    } else return badRequest("invalid_request", "market_brief must be a string of at most 2000 characters.");
  }
  if (b.currency !== undefined) {
    if (b.currency === null) meta.currency = null;
    else if (typeof b.currency === "string" && /^[A-Z]{3}$/.test(b.currency)) meta.currency = b.currency;
    else
      return badRequest(
        "invalid_request",
        "currency must be a 3-letter uppercase ISO currency code (e.g. USD, EUR; null for KRW/units).",
      );
  }
  if (b.growth_rate !== undefined) {
    if (b.growth_rate === null) meta.growth_rate = null;
    else if (
      typeof b.growth_rate === "number" &&
      Number.isFinite(b.growth_rate) &&
      b.growth_rate > 0 &&
      b.growth_rate <= 1
    ) {
      meta.growth_rate = b.growth_rate; // RATIO storage — a percent-scale input (>1) is a 400 (unit-trap guard)
    } else
      return badRequest(
        "invalid_request",
        "growth_rate must be a ratio in [0, 1] (e.g. 0.13 = 13%). Divide percent values by 100.",
      );
  }

  // ── FX rows validation (per-currency, ADR-0181 slice 3) ──
  let fxRows: Array<{ currency: string; rate: number; volatility: number | null }> | null = null;
  if (touchesFx) {
    if (!Array.isArray(b.fx))
      return badRequest("invalid_request", "fx must be an array of {currency, rate, volatility?}.");
    const seen = new Set<string>();
    fxRows = [];
    for (const raw of b.fx) {
      if (typeof raw !== "object" || raw === null)
        return badRequest("invalid_request", "Each fx item must be an object.");
      const r = raw as Record<string, unknown>;
      if (typeof r.currency !== "string" || !/^[A-Z]{3}$/.test(r.currency)) {
        return badRequest("invalid_request", "fx.currency must be a 3-letter uppercase ISO currency code.");
      }
      if (r.currency === "KRW") return badRequest("invalid_request", "KRW is the base currency and has no FX row.");
      if (typeof r.rate !== "number" || !Number.isFinite(r.rate) || r.rate <= 0 || r.rate > FX_RATE_MAX) {
        return badRequest(
          "invalid_request",
          `fx.rate must be a number greater than 0 and at most ${FX_RATE_MAX} (KRW per currency).`,
        );
      }
      if (
        r.volatility !== undefined &&
        r.volatility !== null &&
        (typeof r.volatility !== "number" || !Number.isFinite(r.volatility) || r.volatility < 0 || r.volatility > 0.5)
      ) {
        return badRequest("invalid_request", "fx.volatility must be a ratio in [0, 0.5] (e.g. 0.10 = ±10%).");
      }
      if (seen.has(r.currency)) return badRequest("invalid_request", `fx has a duplicate ${r.currency} row.`);
      seen.add(r.currency);
      fxRows.push({
        currency: r.currency,
        rate: r.rate,
        volatility: typeof r.volatility === "number" ? r.volatility : null,
      });
    }
  }

  // ── Apply (single audited transaction per concern; all human-only) ──
  const at = now;
  const writtenStepIds: string[] = [];
  db.transaction(() => {
    // Only a request that actually carries `steps` may replace or clear the chain.
    // A meta/FX-only PUT omits `steps` and must leave the stored multipliers intact.
    if (touchesChain) {
      if (steps === null) clearChain(db, id);
      else if (steps) writeChain(db, id, steps, ctx.userId, at);
    }
    if (Object.keys(meta).length > 0) writeEntryMarketMeta(db, id, meta, ctx.userId, at);
    if (fxRows) writeFx(db, id, fxRows, ctx.userId, at);
    const emRef = db.query("SELECT id, market_brief FROM entry_market WHERE opportunity_id = ?").get(id) as
      | { id: string; market_brief: string | null }
      | undefined;
    if (emRef && meta.market_brief !== undefined && meta.market_brief !== null) {
      replaceLocalizedSourceRows(db, {
        entityType: "entry_market",
        entityId: emRef.id,
        payload: { market_brief: meta.market_brief },
        locale: outputLocale,
        createdBy: ctx.userId,
        createdAt: at,
      });
    }
    if (touchesChain && steps !== null && emRef) {
      const rows = db
        .query("SELECT id, note FROM entry_market_step WHERE entry_market_id = ? ORDER BY seq")
        .all(emRef.id) as Array<{ id: string; note: string | null }>;
      for (const sr of rows) {
        if (typeof sr.note !== "string" || sr.note.trim() === "") continue;
        insertLocalizedSourceRows(db, {
          entityType: "entry_market_step",
          entityId: sr.id,
          payload: { note: sr.note },
          locale: outputLocale,
          createdBy: ctx.userId,
          createdAt: at,
        });
        writtenStepIds.push(sr.id);
      }
    }
    appendAudit(db, {
      actor: ctx.userId,
      action: "opportunity_entry_market.write",
      target: `${id}#entry-market@${callPathOf(ctx)}`,
      now: at,
    });
  })();
  try {
    const emRef = db.query("SELECT id, market_brief FROM entry_market WHERE opportunity_id = ?").get(id) as
      | { id: string; market_brief: string | null }
      | undefined;
    if (emRef && meta.market_brief) {
      enqueueEagerLocalizationJobs(db, {
        entityType: "entry_market",
        entityId: emRef.id,
        sourceLocale: outputLocale,
        createdBy: ctx.userId,
      });
    }
    for (const stepId of writtenStepIds) {
      enqueueEagerLocalizationJobs(db, {
        entityType: "entry_market_step",
        entityId: stepId,
        sourceLocale: outputLocale,
        createdBy: ctx.userId,
      });
    }
  } catch (err) {
    console.warn(
      `[entry-market] eager localization enqueue failed for ${id}:`,
      err instanceof Error ? err.message : String(err),
    );
  }

  const derivation = touchesChain ? readChain(db, id) : undefined;
  const computed =
    derivation && linked.reference?.anchor_value_krw_m != null
      ? computeEntryMarketChain(linked.reference.anchor_value_krw_m, derivation.steps)
      : null;
  return ok({ derivation: derivation ?? null, computed }, 200);
}
