// GET/PUT /api/opportunities/[id]/target-scope — the structured target scope
// of the promoting opportunity (ADR-0179 slice 1; ADR-0181 slice 1/2). PUT is
// HUMAN-ONLY (boundary #2): a person (analyst+) records the regions /
// countries / segments the deal addresses; bearer / MCP-principal / agent
// callers get 403 human_only (registered in HUMAN_ONLY_ROUTES). GET is open
// to anyone who can see the opportunity. Validation is strict: an invalid
// shape is a 400, never silently dropped. Audit: opportunity_target_scope.write,
// target "<id>#target-scope@<via>".
//
// Design 2026-12-14-s1-single-source-pinning §6.6 (a)/(c), D-P13, D-P17:
// the linked S1 version's adopted region axis is the canonical vocabulary
// (allowed = axis ∪ legacy 11 codes; domestic = KR single axis only). All
// validation goes through lib/target-scope.ts's single validator; the PUT
// route passes the linked region axis, the write-gate segment axis, backed
// country data, and market geography. GET uses display segments. Storage is
// the 0151 FK tables + target_scope_country (frozen target_scope_json is the
// read fallback).
import { getDb } from "../../../../../../../db/client.ts";
import { authenticate, callPathOf, humanOnlyDenied, requireBusinessActor } from "../../../../../lib/auth.ts";
import { fail, notFound, ok } from "../../../../../lib/envelope.ts";
import { appendAudit } from "../../../../../../../db/lib/access-control.ts";
import {
  TargetScopeValidationError,
  validateTargetScopeInput,
  type ValidatedTargetScopeInput,
} from "../../../../../lib/target-scope.ts";
import { readSizingRegions, readSizingSegmentAxis, readSizingSegments } from "../../../../../lib/sizing-payload.ts";
import {
  loadLinkedScopeContext,
  readTargetScope,
  targetScopeContextFromLinked,
  writeTargetScope,
} from "../../../../../../../db/repositories/entry-market.repository.ts";
import { readCountryOptionsForVersion } from "../../../../../lib/country-market-data.ts";
import { readSizingLink } from "../sizing-link/route.ts";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const db = getDb();
  const row = db.query("SELECT id FROM opportunity WHERE id = ?").get(id) as { id: string } | undefined;
  if (!row) return notFound();
  const linked = readSizingLink(db, id);
  const linkedCtx = loadLinkedScopeContext(db, id);
  let matrixRegions: ReturnType<typeof readSizingRegions> = [];
  let matrixSegments: ReturnType<typeof readSizingSegments> = [];
  let countryOptions: unknown[] = [];
  if (linkedCtx.payload) {
    matrixRegions = readSizingRegions(linkedCtx.payload);
    matrixSegments = readSizingSegments(linkedCtx.payload);
    if (linkedCtx.versionId && linkedCtx.industryId) {
      countryOptions = readCountryOptionsForVersion(db, {
        industryId: linkedCtx.industryId,
        sizingVersionId: linkedCtx.versionId,
        marketGeography: linkedCtx.marketGeography,
      }).options;
    }
  }
  return ok(
    {
      scope: readTargetScope(db, id),
      linked_sizing: linked?.reference ?? null,
      matrix_regions: matrixRegions,
      matrix_segments: matrixSegments,
      market_geography: linkedCtx.marketGeography,
      scope_notice: linkedCtx.payload && linkedCtx.marketGeography == null ? "legacy_default_global" : null,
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
    "구조화된 대상 범위는 사람만 입력할 수 있습니다 (boundary #2) — 에이전트는 읽기만 가능합니다.",
  );
  if (denied) return denied;
  {
    const d = requireBusinessActor(ctx, "write", {
      viewerMessage: "Target-scope inputs require the analyst role or higher.",
    });
    if (d) return d;
  }
  const { id } = await params;
  const db = getDb();
  const row = db.query("SELECT id FROM opportunity WHERE id = ?").get(id);
  if (!row) return notFound();
  const body = (await request.json().catch(() => null)) as unknown;
  if (typeof body !== "object" || body === null || Array.isArray(body))
    return fail(400, "invalid_request", "Not a target-scope change request.");

  const linked = loadLinkedScopeContext(db, id);
  const linkState = readSizingLink(db, id);
  const validationCtx = targetScopeContextFromLinked(linked, {
    segmentAxis: readSizingSegmentAxis(linked.payload),
    pinnedVersionNo: linkState?.reference?.version_no ?? null,
  });
  let normalized: ValidatedTargetScopeInput;
  try {
    normalized = validateTargetScopeInput(body, validationCtx);
  } catch (err) {
    if (err instanceof TargetScopeValidationError) {
      return fail(400, err.code, err.message, err.details);
    }
    throw err;
  }
  const scope = {
    regions: normalized.regions,
    countries: normalized.countries,
    segments: normalized.segments,
    unit_basis: normalized.unit_basis,
  };
  const at = new Date().toISOString();
  writeTargetScope(db, id, scope, ctx.userId, at);
  appendAudit(db, {
    actor: ctx.userId,
    action: "opportunity_target_scope.write",
    target: `${id}#target-scope@${callPathOf(ctx)}`,
    now: at,
  });
  return ok(
    {
      scope: { ...scope, set_by: ctx.userId, set_at: at },
      normalizedRegions: normalized.normalizedRegions,
      legacyRegionAliases: normalized.aliases,
      derivedRegions: normalized.derivedRegions,
    },
    200,
  );
}
