// S1 competitive-structure input (Wave C-3, pilot-009 D-6).
// Records the concentration summary and major players for a completed
// analysis as a NEW version whose matrix.competitive is the human-entered
// value — the exact place the S1 predicate reads (process-flow.ts S1). Without
// this a disclosed market structure could only come from an LLM re-analysis,
// so S1 could never complete offline. The previous matrix is carried over
// untouched; the data-confidence grade is re-derived from the same inputs.
import { getDb } from "../../../../../../../../db/client.ts";
import { ulid } from "../../../../../../../../db/lib/ulid.ts";
import { appendAudit } from "../../../../../../../../db/lib/access-control.ts";
import { deriveDataConfidence } from "../../../../../../../../db/lib/data-confidence.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../../lib/envelope.ts";
import type { CompetitiveStructure, SizingMatrix } from "../../../../../../lib/market-sizing.ts";
import { classifyStoredVersionGrounding } from "../../../../../../lib/s1-grounding.ts";
import { catalogText, encodeProseRef, prose } from "../../../../../../lib/localization/prose.ts";
import { insertLocalizedSourceRows } from "../../../../../../lib/localization/source-writes.ts";
import { enqueueEagerLocalizationJobs } from "../../../../../../lib/localization/enqueue.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";

const TIERS = new Set(["leader", "challenger", "niche"]);

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const ctx = auth.auth;
  {
    const denied = requireBusinessActor(ctx, "write", {
      viewerMessage: "Competitive-structure inputs require the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const body = (await request.json().catch(() => null)) as {
    structure?: string;
    players?: Array<{ name?: string; tier?: string; note?: string; share_pct?: number; evidence_ref?: string }>;
  } | null;
  const structure = body?.structure?.trim();
  if (!structure) return badRequest("invalid_request", "structure (concentration summary) is required.");
  if (!Array.isArray(body?.players) || body.players.length === 0) {
    return badRequest("invalid_request", "At least one entry in players is required.");
  }
  const inputLocale = await resolveRequestLocale(request, ctx, { db: getDb() });
  const players: CompetitiveStructure["players"] = [];
  for (const p of body.players) {
    const name = p.name?.trim();
    if (!name) return badRequest("invalid_request", "Each player requires a name.");
    if (p.tier !== undefined && !TIERS.has(p.tier))
      return badRequest("invalid_request", `tier must be one of ${[...TIERS].join("|")}.`);
    if (p.share_pct !== undefined && (typeof p.share_pct !== "number" || p.share_pct < 0 || p.share_pct > 100)) {
      return badRequest("invalid_request", "share_pct must be a number between 0 and 100.");
    }
    const share =
      p.share_pct !== undefined
        ? catalogText(inputLocale, "components.marketSizing.competitive.share", { pct: p.share_pct })
        : "";
    const note =
      [p.note?.trim(), share].filter(Boolean).join(" · ") ||
      catalogText(inputLocale, "components.marketSizing.competitive.analystInput");
    players.push({
      name,
      tier: (p.tier as "leader" | "challenger" | "niche" | undefined) ?? "challenger",
      note,
      evidenceRef: p.evidence_ref?.trim() || undefined,
      attributes:
        p.share_pct !== undefined
          ? [
              {
                label: catalogText(inputLocale, "components.marketSizing.competitive.shareLabel"),
                value: String(p.share_pct),
              },
            ]
          : undefined,
    });
  }

  const db = getDb();
  const analysis = db
    .query("SELECT id, industry_id, status, output_locale FROM market_sizing_analysis WHERE id = ?")
    .get(id) as {
    id: string;
    industry_id: string;
    status: string;
    output_locale?: string | null;
  } | null;
  if (!analysis) return notFound();
  const latestRows = db
    .query(
      `SELECT version_no, payload FROM market_sizing_version
       WHERE analysis_id = ? AND invalidated_at IS NULL
         AND COALESCE(json_extract(payload, '$.matrix.primarySource.raw.sourceType'), '') <> 'llm_prior'
       ORDER BY version_no DESC LIMIT 25`,
    )
    .all(id) as Array<{ version_no: number; payload: string }>;
  const latest = latestRows.find((r) => classifyStoredVersionGrounding(r.payload).grounded) ?? null;
  if (!latest)
    return badRequest("no_version", "No completed analysis version — run the industry market analysis first.");
  let parsed: { methodology?: string; matrix?: SizingMatrix; stepSummaries?: unknown[] };
  try {
    parsed = JSON.parse(latest.payload);
  } catch {
    return badRequest("invalid_payload", "Cannot read the latest version payload.");
  }
  if (!parsed.matrix) return badRequest("invalid_payload", "The latest version has no matrix.");

  const matrix: SizingMatrix = { ...parsed.matrix, competitive: { structure, players } };
  const now = new Date().toISOString();
  const nextVersionNo =
    ((
      db.query("SELECT MAX(version_no) AS m FROM market_sizing_version WHERE analysis_id = ?").get(id) as {
        m: number | null;
      }
    ).m ?? latest.version_no) + 1;
  const versionId = ulid();
  const confidence = deriveDataConfidence(db, analysis.industry_id, matrix.provenance, {
    synthesized: matrix.synthesized === true,
  });
  const locale = await resolveRequestLocale(request, ctx, { db });
  const payloadObject = {
    ...parsed,
    matrix,
    meta: {
      ...((parsed as { meta?: Record<string, unknown> }).meta && typeof (parsed as { meta?: unknown }).meta === "object"
        ? ((parsed as { meta?: Record<string, unknown> }).meta as Record<string, unknown>)
        : {}),
      outputLocale: locale,
    },
  };
  const changelogRef = prose("payload.s1.changelog.competitive", { versionNo: nextVersionNo });
  const confidenceBasisRef = prose(confidence.basisCode, confidence.basisParams);
  db.transaction(() => {
    db.run(
      `INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, changelog, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [
        versionId,
        id,
        nextVersionNo,
        JSON.stringify(payloadObject),
        encodeProseRef(changelogRef),
        ctx.userId,
        now,
        confidence.grade,
        confidence.chainHops,
        encodeProseRef(confidenceBasisRef),
      ],
    );
    insertLocalizedSourceRows(db, {
      entityType: "market_sizing_version",
      entityId: versionId,
      payload: payloadObject,
      locale,
      createdBy: ctx.userId,
      createdAt: now,
    });
    db.run("UPDATE market_sizing_analysis SET output_locale = ? WHERE id = ?", [locale, id]);
  })();
  try {
    enqueueEagerLocalizationJobs(db, {
      entityType: "market_sizing_version",
      entityId: versionId,
      sourceLocale: locale,
      createdBy: ctx.userId,
    });
  } catch {
    /* Honest degradation: on-demand localization remains available. */
  }
  appendAudit(db, {
    actor: ctx.userId,
    action: "market_sizing_analysis.competitive_input",
    target: `${id}:v${nextVersionNo}`,
    now,
  });
  return ok({ analysis_id: id, version_no: nextVersionNo, version_id: versionId }, 201);
}
