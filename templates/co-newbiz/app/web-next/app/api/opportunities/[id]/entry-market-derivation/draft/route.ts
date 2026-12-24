// POST /api/opportunities/[id]/entry-market-derivation/draft — ADR-0179
// amendment slice B (AI-recommendation addition, decider chat 2026-10-17):
// an analyst+ AI-RECOMMENDATION surface for the factor chain. The route
// builds an LLM prompt from the LINKED S1 series (declared scope, region
// weights, anchor sources with their as-of) plus the opportunity's
// person-set target scope and asks the model to DRAFT factor steps. Strict
// output validation uses the SAME rules as PUT (factor in (0,1], non-empty
// {source, as_of}, sane base chain, max steps); invalid model output is
// rejected, never coerced. THE ENDPOINT WRITES NOTHING — it returns the
// draft only; the person edits/sources/confirms it and the actual save
// stays the existing audited person PUT (boundary #2: AI output is a
// proposal, never auto-applied). The model is invoked ONLY on this
// person-initiated call — no automatic LLM call exists on any other path.
// Failure degrades to draft: null with an honest note, never blocking the
// panel.
//
// Redesign slice 3 (2026-10-17 entry-market flow redesign, §5.4): draft
// reliability. The user prompt's JSON template is a VALID JSON literal with a
// numeric factor (the old `0.0-1.0` prose placeholder taught models to emit
// string factors the strict validator rejects whole); extraction tries
// whole-text -> fenced block -> first balanced object; and ONE repair retry
// runs on strict-validation failure, feeding the validator's Korean error
// back for corrected JSON only (design §OD-5 accepts the retry cost). The
// strict validation rules are unchanged — invalid output is still rejected,
// never coerced.
import { getDb } from "../../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { fail, notFound, ok } from "../../../../../../lib/envelope.ts";
import { completeDetailed, isLlmConfigured } from "../../../../../../lib/llm.ts";
import { renderFragment, renderPrompt } from "../../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";
import { defaultLocale, type Locale } from "../../../../../../i18n/config.ts";
import { stageText } from "../../../../../../lib/stage-prose.ts";
import { catalogText } from "../../../../../../lib/localization/prose.ts";
import { anchorPromptBlock, storedAnchorEvidenceLabel } from "../../../../../../lib/anchor-source-evidence.ts";
import {
  compareReachedScope,
  computeEntryMarketChain,
  entryMarketScopeNote,
  regionDefinitionCaveat,
  confidenceLoweringCount,
  normalizeEntryMarketDerivationInput,
  reachedScopeOf,
  type EntryMarketStep,
} from "../../../../../../lib/entry-market.ts";
import { extractSizingVersionScope } from "../../../../../../lib/anchor-scope.ts";
import { classifyStoredVersionGrounding } from "../../../../../../lib/s1-grounding.ts";
import {
  readSizingAnchorTotal,
  readSizingGrowthCell,
  readSizingMarketGeography,
  readSizingRegionTrends,
  readSizingRegions,
  readSizingSegmentAxis,
  readSizingSegments,
} from "../../../../../../lib/sizing-payload.ts";
import {
  loadLinkedScopeContext,
  readEntryMarketRecord,
  readTargetScope,
  targetScopeContextFromLinked,
} from "../../../../../../../../db/repositories/entry-market.repository.ts";
import {
  resolveTargetScopeForAxis,
  TargetScopeValidationError,
  validateTargetScopeInput,
  type TargetScope,
} from "../../../../../../lib/target-scope.ts";
import { buildCountryOptions, readCountryMarketData } from "../../../../../../lib/country-market-data.ts";
import { lazyAutoLinkOnRead } from "../../../../../../lib/sizing-auto-link.ts";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "write", {
      viewerMessage: "AI multiple recommendation requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  const opp = db.query("SELECT id FROM opportunity WHERE id = ?").get(id) as { id: string } | undefined;
  if (!opp) return notFound();
  const linked = readLinkedDraftContext(db, id);
  if (linked === null || !linked.ok) {
    if (linked !== null && linked.code === "anchor_unavailable") {
      return fail(
        409,
        "anchor_unavailable",
        "The linked S1 market-sizing version has no anchor value (year-1 total) — AI multiple recommendation works only off an S1 version with anchors. The link itself is in place.",
      );
    }
    return fail(
      409,
      "not_linked",
      "No linked S1 market-sizing analysis — AI multiple recommendation works only off a linked S1 version.",
    );
  }
  const rawBody = (await request.json().catch(() => null)) as unknown;
  const bodyObj =
    typeof rawBody === "object" && rawBody !== null && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : null;
  const targetScope = readTargetScope(db, id);
  const record = readEntryMarketRecord(db, id);
  const marketBrief = record?.market_brief ?? null;
  const linkedCtx = loadLinkedScopeContext(db, id);
  const payload = linked.promptContext.payload;
  const axisCodes = readSizingRegions(payload).map((r) => r.code);
  const marketGeography = readSizingMarketGeography(payload) ?? linkedCtx.marketGeography;
  const segmentAxis = readSizingSegmentAxis(payload);
  const hasScopeInput =
    bodyObj !== null &&
    (bodyObj.regions !== undefined || bodyObj.countries !== undefined || bodyObj.segments !== undefined);
  let scopeInput: { regions: string[]; countries: string[]; segments: string[] } | null = null;
  let requestAliases: Array<{ from: string; to: string; reason: string }> = [];
  if (hasScopeInput && bodyObj) {
    const regions = bodyObj.regions !== undefined ? bodyObj.regions : (targetScope?.regions ?? []);
    const countries = bodyObj.countries !== undefined ? bodyObj.countries : (targetScope?.countries ?? []);
    const segments = bodyObj.segments !== undefined ? bodyObj.segments : (targetScope?.segments ?? []);
    try {
      const validated = validateTargetScopeInput(
        { regions, countries, segments, unit_basis: targetScope?.unit_basis ?? "krw_m_year" },
        targetScopeContextFromLinked(linkedCtx, { marketGeography }),
      );
      scopeInput = {
        regions: validated.regions,
        countries: validated.countries,
        segments: validated.segments,
      };
      requestAliases = validated.aliases;
    } catch (err) {
      if (err instanceof TargetScopeValidationError) {
        return fail(400, err.code, err.message, err.details);
      }
      throw err;
    }
  } else if (targetScope) {
    scopeInput = {
      regions: targetScope.regions,
      countries: targetScope.countries ?? [],
      segments: targetScope.segments,
    };
  }
  // Reachability of segment selection against the pinned S1 segment axis.
  if (scopeInput && segmentAxis.codes.length > 0) {
    const axisSet = new Set(segmentAxis.codes);
    const offAxis = scopeInput.segments.filter((seg) => !axisSet.has(seg));
    if (offAxis.length > 0) {
      return fail(
        400,
        "invalid_request",
        `Segment codes ${offAxis.map((c) => `"${c}"`).join(", ")} are not on the pinned S1 version's segment axis (${segmentAxis.codes.join(", ")}).`,
        {
          segment_codes: offAxis.join(", "),
          axis: segmentAxis.codes.join(", "),
          pinned_version_no: null,
        },
      );
    }
  }
  const resolvedScope = resolveTargetScopeForAxis(scopeInput, axisCodes, undefined, { marketGeography });
  const resolvedRegions = resolvedScope.effectiveRegions;
  const selectedCountries = resolvedScope.countries;
  const trends = scopeInput
    ? readSizingRegionTrends(payload, resolvedRegions.length > 0 ? resolvedRegions : scopeInput.regions)
    : [];
  // Country data consumption (honest degradation: none when no country rows).
  let countryData: ReturnType<typeof readCountryMarketData> = {
    industry_id: linkedCtx.industryId ?? "",
    sizing_version_id: linkedCtx.versionId,
    market_geography: marketGeography ?? null,
    state: "none",
    rows: [],
    unresolved: [],
    mapping: [],
    coverage: null,
  };
  let countryOptions: ReturnType<typeof buildCountryOptions> = [];
  if (linkedCtx.industryId && linkedCtx.versionId) {
    countryData = readCountryMarketData(db, {
      industryId: linkedCtx.industryId,
      sizingVersionId: linkedCtx.versionId,
    });
    countryOptions = buildCountryOptions(countryData.rows, axisCodes);
  }
  const countryValues = countryOptions.filter((o) => selectedCountries.includes(o.iso_code));
  let coverage = null as ReturnType<typeof readCountryMarketData>["coverage"];
  if (resolvedRegions.length > 0 && countryData.state === "available" && linkedCtx.industryId && linkedCtx.versionId) {
    const allowPartialRollup = bodyObj?.allow_partial_rollup === true;
    coverage = readCountryMarketData(db, {
      industryId: linkedCtx.industryId,
      sizingVersionId: linkedCtx.versionId,
      region: resolvedRegions[0],
      allowPartialRollup,
    }).coverage;
  }
  const draftState: { comparisonScope: TargetScope | null } = {
    comparisonScope: scopeInput
      ? {
          regions: resolvedRegions.length > 0 ? resolvedRegions : scopeInput.regions,
          countries: selectedCountries,
          segments: scopeInput.segments,
          unit_basis: targetScope?.unit_basis ?? "krw_m_year",
          set_by: targetScope?.set_by ?? "request",
          set_at: targetScope?.set_at ?? "",
        }
      : targetScope,
  };
  // ── LLM call: only on this person-initiated request; never automatic ──
  let draftSteps: EntryMarketStep[] | null = null;
  let growthProposal: ReturnType<typeof deriveGrowthProposal> = null;
  let source: "llm" | "unavailable" = "unavailable";
  let note: string;
  if (!isLlmConfigured()) {
    note = stageText(outputLocale, "s2", "entry_market.note.unconfigured");
  } else {
    try {
      const draftRendered = renderPrompt("s2.entry_market_draft.draft", {
        outputLocale,
        params: draftPromptParams(linked.promptContext, targetScope, marketBrief),
      });
      const res = await completeDetailed(draftRendered.messages, {
        maxTokens: 1600,
        agent: draftRendered.agent,
      });
      // Strict validation with the SAME rules as PUT: one parse of the whole
      // chain — invalid model output is rejected whole, never coerced.
      let steps = draftStepsFromReply(res.text, outputLocale);
      if (!steps) {
        // One repair retry (design §5.4 #3): feed the failing rule and the
        // rejected text back for corrected JSON only — still strictly
        // validated, still writes nothing.
        const repairRendered = renderPrompt("s2.entry_market_draft.repair", {
          outputLocale,
          params: {
            rejectedText: res.text,
            failure: lastDraftFailure ?? stageText(outputLocale, "s2", "entry_market.failure.no_json"),
          },
        });
        const repair = await completeDetailed(repairRendered.messages, {
          maxTokens: 1600,
          agent: repairRendered.agent,
        });
        steps = draftStepsFromReply(repair.text, outputLocale);
      }
      if (!steps) {
        throw new Error(lastDraftFailure ?? stageText(outputLocale, "s2", "entry_market.failure.unrepairable"));
      }
      // ADR-0181 slice 2 — the model never invents tags: the server derives
      // them from the PERSON's selection (step 0 = scope regions, step 1 =
      // scope segments). The growth proposal is read from the S1 matrix's own
      // cagrBase for the selected region×segment (fraction) — deterministic,
      // not model-invented; the person confirms it through the audited PUT.
      draftSteps = steps.map((s, i) => {
        if (i === 0 && scopeInput) {
          const tags =
            resolvedScope.effectiveRegions.length > 0 ? resolvedScope.effectiveRegions : resolvedScope.regions;
          if (tags.length > 0) s.region_tags = [...tags];
          else if (resolvedScope.unresolvedRegions.length > 0) s.region_tags = [...resolvedScope.unresolvedRegions];
          if (selectedCountries.length > 0) s.country_tags = [...selectedCountries];
        }
        if (i === 1 && scopeInput && scopeInput.segments.length > 0) s.segment_tags = [...scopeInput.segments];
        return s;
      });
      const growthCells: Array<{ region: string; segment: string; cagr: number | null }> = [];
      if (scopeInput) {
        const segCodes =
          scopeInput.segments.length > 0 ? scopeInput.segments : readSizingSegments(payload).map((x) => x.code);
        for (const region of resolvedRegions) {
          for (const seg of segCodes) {
            const cell = readSizingGrowthCell(payload, region, seg);
            if (cell) growthCells.push({ region, segment: seg, cagr: cell.cagr });
          }
        }
      }
      const comparisonScope: TargetScope | null = scopeInput
        ? {
            regions: resolvedRegions.length > 0 ? resolvedRegions : scopeInput.regions,
            countries: selectedCountries,
            segments: scopeInput.segments,
            unit_basis: targetScope?.unit_basis ?? "krw_m_year",
            set_by: targetScope?.set_by ?? "request",
            set_at: targetScope?.set_at ?? "",
          }
        : targetScope;
      growthProposal = deriveGrowthProposal(
        {
          trends,
          growthCells,
          countryOptions: countryValues,
          resolvedRegions,
          unresolvedRegions: resolvedScope.unresolvedRegions,
        },
        comparisonScope,
        outputLocale,
      );
      (draftState as { comparisonScope: TargetScope | null }).comparisonScope = comparisonScope;
      source = "llm";
      note = stageText(outputLocale, "s2", "entry_market.note.llm");
    } catch (err) {
      note = stageText(outputLocale, "s2", "entry_market.note.failed", {
        error:
          err instanceof Error
            ? err.message.slice(0, 140)
            : stageText(outputLocale, "s2", "entry_market.error.call_failed"),
      });
    }
  }
  return ok(
    {
      draft: draftSteps
        ? {
            steps: draftSteps.map((s) => ({ ...s, origin: "ai_suggested" as const })),
            computed: computeEntryMarketChain(linked.anchorValue, draftSteps),
            confidence_lowering_count: confidenceLoweringCount(draftSteps),
            scope_flag: {
              ...compareReachedScope(reachedScopeOf(draftSteps), draftState.comparisonScope, outputLocale),
              note: entryMarketScopeNote(outputLocale),
            },
            growth_proposal: growthProposal,
          }
        : null,
      source,
      note,
      region_caveat: regionDefinitionCaveat(outputLocale),
      market_geography: marketGeography ?? null,
      scope_notice: marketGeography == null ? "legacy_default_global" : null,
      resolved_regions: resolvedScope.effectiveRegions,
      legacy_region_aliases: [
        ...resolvedScope.legacyRegionAliases,
        ...requestAliases.filter(
          (a) => !resolvedScope.legacyRegionAliases.some((x) => x.from === a.from && x.to === a.to),
        ),
      ],
      unresolved_regions: resolvedScope.unresolvedRegions,
      out_of_scope_regions: resolvedScope.outOfScopeRegions,
      country_options: countryOptions,
      country_values: countryValues,
      coverage,
    },
    200,
  );
}

/** ADR-0181 slice 2 + S2 country/pinning consumption — the entry-market
 *  growth proposal. Country path first (stored country CAGR labelled with
 *  stated/derived), then region×segment path resolved against the linked S1
 *  axis code (exact key, never a lowercase comparison). A country with size
 *  but no CAGR falls back to the region value with explicit
 *  source_level: "region", fallback: "country_cagr_missing". Null when no
 *  value exists for the selection; the person decides whether to store it. */
export function deriveGrowthProposal(
  ctx: {
    trends?: Array<{ region: string; segments: Array<{ code: string; cagr: number | null }> }>;
    growthCells?: Array<{ region: string; segment: string; cagr: number | null }>;
    countryOptions?: Array<{
      iso_code: string;
      size?: unknown | null;
      cagr?: {
        value: number;
        unit?: { code?: string } | null;
        value_status?: string;
        provenance?: { source_label?: string } | null;
      } | null;
      has_cagr?: boolean;
    }>;
    resolvedRegions?: readonly string[];
    unresolvedRegions?: readonly string[];
  },
  scope: { regions?: readonly string[]; countries?: readonly string[]; segments: readonly string[] } | null,
  locale = "ko",
): {
  growth_rate: number;
  basis: string;
  source_level: "country" | "region";
  country_iso?: string;
  value_status?: string;
  fallback?: string;
  region?: string;
  segment?: string;
} | null {
  if (!scope) return null;
  const selectedCountries = scope.countries ?? [];
  const selectedRegions = ctx.resolvedRegions ?? scope.regions ?? [];
  const options = ctx.countryOptions ?? [];
  let countryFallbackIso: string | null = null;
  for (const iso of selectedCountries) {
    if ((ctx.unresolvedRegions ?? []).includes(iso)) continue;
    const opt = options.find((o) => o.iso_code === iso);
    if (!opt) continue;
    const cagr = opt.cagr;
    if (cagr && Number.isFinite(cagr.value) && cagr.value > 0) {
      const unitCode = cagr.unit?.code;
      const fraction = unitCode === "pct" ? cagr.value / 100 : cagr.value;
      if (Number.isFinite(fraction) && fraction > 0 && fraction <= 1) {
        const status = cagr.value_status === "derived" ? "derived" : "stated";
        const sourceLabel = cagr.provenance?.source_label;
        return {
          growth_rate: fraction,
          basis: `S1 country stored value (${iso}, ${status}${sourceLabel ? `, ${sourceLabel}` : ""}) — person confirmation required`,
          source_level: "country",
          country_iso: iso,
          value_status: status,
        };
      }
    }
    if (countryFallbackIso === null) countryFallbackIso = iso;
  }
  const segmentCodes = scope.segments ?? [];
  const regionHit = (region: string, segCode: string): number | null => {
    if (ctx.growthCells) {
      const hit = ctx.growthCells.find((c) => c.region === region && c.segment === segCode);
      if (hit && hit.cagr != null && Number.isFinite(hit.cagr) && hit.cagr > 0) return hit.cagr;
    }
    if (ctx.trends) {
      for (const trend of ctx.trends) {
        if (trend.region !== region) continue;
        for (const seg of trend.segments) {
          if (seg.code !== segCode) continue;
          if (seg.cagr != null && Number.isFinite(seg.cagr) && seg.cagr > 0) return seg.cagr;
        }
      }
    }
    return null;
  };
  for (const region of selectedRegions) {
    for (const segCode of segmentCodes) {
      const cagr = regionHit(region, segCode);
      if (cagr != null) {
        const base = {
          growth_rate: cagr,
          basis: catalogText(locale, "components.routeTexts.entryMarketDerivationBasis", { segCode }),
          source_level: "region" as const,
          region,
          segment: segCode,
        };
        if (countryFallbackIso) {
          return {
            ...base,
            country_iso: countryFallbackIso,
            fallback: "country_cagr_missing",
            basis: `${base.basis}; country ${countryFallbackIso} has no stored CAGR — region fallback`,
          };
        }
        return base;
      }
    }
  }
  return null;
}

/** The LINKED S1 draft context: the pinned version's declared scope, the
 *  matrix's region weights, the anchor sources with their as-of, and the
 *  year-1 anchor value. Null when unlinked (409 not_linked) or the
 *  opportunity itself is gone.
 *
 *  2026-10-17 decider-feedback fix: this read now applies the SAME
 *  lazyAutoLinkOnRead as readSizingLink (the path the card's 자동 연결 chip
 *  sees) — a pre-existing opportunity whose link existed only as a pending
 *  lazy auto-link no longer 409s here while the chip says linked. And an
 *  anchor-less pinned version is a DISTINCT failure (code "anchor_unavailable")
 *  instead of collapsing into the misleading generic not_linked. */
interface DraftPromptContext {
  declared_scope: { regions: readonly string[]; segments: readonly string[]; unit_basis: string | null } | null;
  regions: Array<{ code: string; label: string; weight: number }>;
  anchor_sources: Array<{
    label: string;
    estimate: number;
    as_of: string | null;
    url: string | null;
    evidence_class: "verified" | "recollection" | null;
  }>;
  /** Evidence strength of the anchored number (design 2026-12-11-anchor-source-
   *  dedup amendment 2026-12-14 §3): the prompt must not present one document
   *  cited three times as triangulation. Null = legacy payload. */
  anchor_evidence: string | null;
  payload: string;
}
type DraftContext =
  | {
      ok: true;
      anchorValue: number;
      promptContext: DraftPromptContext;
      industryId: string | null;
      versionId: string;
      marketGeography: "domestic" | "global" | null;
    }
  | { ok: false; code: "not_linked" | "anchor_unavailable" };

function readLinkedDraftContext(db: ReturnType<typeof getDb>, opportunityId: string): DraftContext | null {
  const select = () =>
    db
      .query(
        "SELECT o.sizing_analysis_id AS analysisId, o.sizing_version_id AS versionId, mv.payload AS payload, mv.invalidated_at AS invalidatedAt, a.industry_id AS industryId FROM opportunity o LEFT JOIN market_sizing_version mv ON mv.id = o.sizing_version_id LEFT JOIN market_sizing_analysis a ON a.id = COALESCE(mv.analysis_id, o.sizing_analysis_id) WHERE o.id = ?",
      )
      .get(opportunityId) as
      | {
          analysisId: string | null;
          versionId: string | null;
          payload: string | null;
          invalidatedAt: string | null;
          industryId: string | null;
        }
      | undefined;
  let row = select();
  if (!row) return null;
  if (!row.analysisId || !row.versionId) {
    // Same lazy auto-link the card's chip path (readSizingLink) applies.
    lazyAutoLinkOnRead(db, opportunityId, new Date().toISOString());
    row = select();
    if (!row) return null;
  }
  if (
    !row.versionId ||
    !row.payload ||
    row.invalidatedAt != null ||
    !classifyStoredVersionGrounding(row.payload).grounded
  )
    return { ok: false, code: "not_linked" };
  // Payload reads go through the shared shape-compatible reader (ADR-0180
  // slice 1): the pipeline writes matrix.anchor.total / matrix.regions, so a
  // top-level-only read made every live draft 409 anchor_unavailable.
  type DraftAnchorSources = {
    sources?: Array<{
      label?: unknown;
      estimate?: unknown;
      asOf?: unknown;
      sourceUrl?: unknown;
      evidenceClass?: unknown;
      methodology?: unknown;
    }>;
    distinctVerified?: unknown;
  };
  let anchorSources: DraftPromptContext["anchor_sources"] = [];
  let anchorEvidence: string | null = null;
  try {
    const root = JSON.parse(row.payload) as Record<string, unknown>;
    const holders: Array<Record<string, unknown>> = [root];
    if (typeof root.matrix === "object" && root.matrix !== null && !Array.isArray(root.matrix)) {
      holders.push(root.matrix as Record<string, unknown>);
    }
    for (const holder of holders) {
      const anchor = holder.anchor as DraftAnchorSources | undefined;
      if (anchor && Array.isArray(anchor.sources)) {
        anchorSources = anchor.sources
          .filter(
            (
              s,
            ): s is {
              label: string;
              estimate: number;
              asOf?: string;
              sourceUrl?: string;
              evidenceClass?: unknown;
              methodology?: string;
            } => typeof s?.label === "string" && typeof s?.estimate === "number",
          )
          .map((s) => ({
            label: s.label,
            estimate: s.estimate,
            as_of: typeof s.asOf === "string" ? s.asOf : null,
            url: typeof s.sourceUrl === "string" && s.sourceUrl !== "" ? s.sourceUrl : null,
            // A legacy entry without the class is recovered from its methodology
            // alone: the web-grounded pool's fixed prefix ("웹 검색 발췌 추출…") is
            // the only signal, and holding a URL is not proof of verification
            // (design amendment 2026-12-14 §2).
            evidence_class:
              s.evidenceClass === "verified" || s.evidenceClass === "recollection"
                ? s.evidenceClass
                : typeof s.methodology === "string" && s.methodology.startsWith("웹 검색 발췌 추출")
                  ? "verified"
                  : "recollection",
          }));
        anchorEvidence = storedAnchorEvidenceLabel({
          distinctVerified: anchor.distinctVerified,
          sources: anchorSources.map((s) => ({
            sourceUrl: s.url,
            evidenceClass: s.evidence_class ?? undefined,
            status: "consensus",
          })),
        });
        break;
      }
    }
  } catch {
    return { ok: false, code: "anchor_unavailable" };
  }
  const anchorValue = readSizingAnchorTotal(row.payload);
  if (anchorValue == null || anchorValue <= 0) return { ok: false, code: "anchor_unavailable" };
  const scope = extractSizingVersionScope(row.payload);
  const promptContext = {
    declared_scope: scope ? { regions: scope.regions, segments: scope.segments, unit_basis: scope.unit_basis } : null,
    regions: readSizingRegions(row.payload).map((r) => ({ code: r.code, label: r.label, weight: r.weight })),
    anchor_sources: anchorSources,
    anchor_evidence: anchorEvidence,
    payload: row.payload,
  };
  return {
    ok: true as const,
    anchorValue,
    promptContext,
    industryId: row.industryId ?? null,
    versionId: row.versionId,
    marketGeography: readSizingMarketGeography(row.payload) ?? null,
  };
}

/** The valid JSON output instruction (redesign slice 3, design §5.4 #1):
 *  a concrete, parseable example with a NUMERIC factor literal plus an
 *  explicit factor-is-a-number rule — replacing the old prose placeholder
 *  (`0.0-1.0 배율`) that taught models to emit string factors. */
export function draftOutputInstruction(): string {
  return renderFragment("s2.entry_market_draft.output_rules");
}

function draftPromptParams(
  ctx: DraftPromptContext,
  targetScope: { regions: readonly string[]; segments: readonly string[] } | null,
  marketBrief: string | null,
): Record<string, string | boolean> {
  const scopeLine = ctx.declared_scope
    ? `Declared scope: regions ${ctx.declared_scope.regions.join(", ")}${ctx.declared_scope.segments.length ? ` · segments ${ctx.declared_scope.segments.join(", ")}` : ""}${ctx.declared_scope.unit_basis ? ` · unit ${ctx.declared_scope.unit_basis}` : ""}`
    : "Declared scope: not stated";
  const regions =
    ctx.regions.length > 0
      ? ctx.regions.map((r) => `- ${r.label} (${r.code}): weight ${r.weight}%`).join("\n")
      : "- none";
  const target = targetScope
    ? `Regions: ${targetScope.regions.join(", ")}${targetScope.segments.length ? ` · Segments: ${targetScope.segments.join(", ")}` : ""}`
    : "Not set";
  return {
    target,
    hasMarketBrief: Boolean(marketBrief),
    marketBrief: marketBrief ?? "",
    scopeLine,
    regions,
    anchorBlock: anchorPromptBlock(ctx.anchor_evidence, ctx.anchor_sources).join("\n"),
    targetScopeLine: target,
  };
}

export function buildDraftUserPrompt(
  ctx: DraftPromptContext,
  targetScope: { regions: readonly string[]; segments: readonly string[] } | null,
  marketBrief: string | null,
  outputLocale: Locale = defaultLocale,
): string {
  return (
    renderPrompt("s2.entry_market_draft.draft", {
      outputLocale,
      params: draftPromptParams(ctx, targetScope, marketBrief),
    }).messages[1]?.content ?? ""
  );
}

/** The failing rule from the last strict validation (the Korean
 *  EntryMarketValidationError message) or extraction — surfaced in the
 *  repair prompt and, when everything fails, in the honest failure note. */
let lastDraftFailure: string | null = null;

/** Extract + strictly normalize a model reply into draft steps; null and a
 *  recorded failure reason when the reply does not pass (never coerced). */
function draftStepsFromReply(text: string, outputLocale: Locale = defaultLocale): EntryMarketStep[] | null {
  lastDraftFailure = null;
  const parsed = extractJsonObject(text);
  if (!parsed) {
    lastDraftFailure = stageText(outputLocale, "s2", "entry_market.failure.no_json");
    return null;
  }
  try {
    return normalizeEntryMarketDerivationInput(parsed).steps;
  } catch (err) {
    lastDraftFailure = err instanceof Error ? err.message : String(err);
    return null;
  }
}

/** The one repair-retry prompt (design §5.4 #3): the validator error plus
 *  the rejected reply, corrected strict JSON only. */
export function buildRepairUserPrompt(
  rejectedText: string,
  failure: string,
  outputLocale: Locale = defaultLocale,
): string {
  return (
    renderPrompt("s2.entry_market_draft.repair", {
      outputLocale,
      params: { rejectedText: rejectedText.slice(0, 2000), failure },
    }).messages[1]?.content ?? ""
  );
}

/** Extract the first JSON object from a model reply (redesign slice 3,
 *  design §5.4 #2). Tolerant attempts, first parse wins: (1) whole-text
 *  parse, (2) a fenced ```json block, (3) the first balanced-brace object
 *  (string-aware, so prose between two brace groups no longer fails
 *  wholesale). null when none parses. */
export function extractJsonObject(text: string): Record<string, unknown> | null {
  const attempts: string[] = [text];
  for (const m of text.matchAll(/```(?:json)?\s*\n?([\s\S]*?)```/g)) attempts.push(m[1]);
  const balanced = firstBalancedObject(text);
  if (balanced !== null) attempts.push(balanced);
  for (const a of attempts) {
    try {
      const v = JSON.parse(a) as unknown;
      if (typeof v === "object" && v !== null && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch {
      // next attempt
    }
  }
  return null;
}

/** The substring of the first balanced `{...}` object in `text` (string and
 *  escape aware), or null when none closes. */
function firstBalancedObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}
