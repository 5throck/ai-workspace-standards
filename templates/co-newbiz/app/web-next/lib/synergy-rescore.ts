// synergy-rescore — ADR-0182 (2026-10-18 decider request): convert a legacy
// 4-factor stored payload to the CURRENT scoring scheme WITHOUT a full
// pipeline rerun. Deterministic rule recompute (computeSynergyScore with the
// current SYNERGY_FACTOR_WEIGHTS — 시장 30%·교집합 25%·재무 15%·일치도 10%·
// 충족도 20%) over the CURRENT stored state (S1 completed markets, group/
// affiliate profile, capability register), plus the same bounded (±10) LLM
// adjustment the pipeline applies. Appends a NEW synergy_version (append-only
// — nothing is overwritten) and follows the rerun rule for the opportunity
// recommendation: a different score invalidates the person's confirmation,
// the same score keeps it (recordSynergyRecommendation). Analyst+ initiated;
// the LLM adjustment is draft-grade exactly as at analysis time (boundary #2
// — the confirm editor stays the human act).
import type { Database } from "bun:sqlite";
import { ulid } from "../../../db/lib/ulid.ts";
import { completeOrFallback, isLlmConfigured } from "./llm.ts";
import { renderPrompt, type PromptKey, type TemplateKey } from "./prompts.ts";
import { readLiveCapabilityCoverage } from "./capability-gap.ts";
import { defaultLocale, isLocale, type Locale } from "../i18n/config.ts";
import { stageProse, stageText } from "./stage-prose.ts";
import { encodeProseRef } from "./localization/prose.ts";
import { translateProseValue } from "./localization/server-prose.ts";
import { insertLocalizedSourceRows } from "./localization/source-writes.ts";
import { enqueueEagerLocalizationJobs } from "./localization/enqueue.ts";
import { computeSynergyScore, toCagrFraction } from "./synergy-score.ts";
import { recordSynergyRecommendation, type SynergyPayload } from "./synergy-pipeline.ts";
import { resolveS1Reference } from "./s1-reference.ts";

async function askJson(
  promptKey: PromptKey | TemplateKey,
  params: Record<string, string | number | boolean>,
  outputLocale: Locale,
  maxTokens = 800,
): Promise<Record<string, unknown> | null> {
  const rendered = renderPrompt(promptKey, { outputLocale, params });
  const res = await completeOrFallback(rendered.messages, () => "NOT_JSON", {
    temperature: 0.2,
    maxTokens,
    agent: rendered.agent,
  });
  if (res.source !== "llm") return null;
  const text = res.text.replace(/```json|```/g, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export type RescoreError = "ANALYSIS_NOT_FOUND" | "NO_LATEST_VERSION" | "NO_OPPORTUNITY";

export interface RescoreResult {
  versionNo: number;
  score: number | null;
  method: "rule-based" | "hybrid";
  capabilityCoverage: number | null;
  factorKeys: string[];
}

export async function rescoreLatestVersion(
  db: Database,
  analysisId: string,
  userId: string,
  opts: { outputLocale?: string | null } = {},
): Promise<RescoreResult> {
  const outputLocale: Locale = isLocale(opts.outputLocale) ? opts.outputLocale : defaultLocale;
  const row = db
    .query(
      `SELECT sa.id, sa.opportunity_id, sa.member_id, sa.group_id, sa.target_type,
              m.company_name AS member_name, c.name_ko AS legacy_name
       FROM synergy_analysis sa
       LEFT JOIN company_group_member m ON m.id = sa.member_id
       LEFT JOIN md_company c ON c.id = sa.company_id
       WHERE sa.id = ?`,
    )
    .get(analysisId) as
    | {
        id: string;
        opportunity_id: string | null;
        member_id: string | null;
        group_id: string | null;
        target_type: "affiliate" | "group" | null;
        member_name: string | null;
        legacy_name: string | null;
      }
    | undefined;
  if (!row) throw new Error("ANALYSIS_NOT_FOUND");
  if (!row.opportunity_id) throw new Error("NO_OPPORTUNITY");
  const latest = db
    .query("SELECT version_no, payload FROM synergy_version WHERE analysis_id = ? ORDER BY version_no DESC LIMIT 1")
    .get(analysisId) as { version_no: number; payload: string } | undefined;
  if (!latest) throw new Error("NO_LATEST_VERSION");
  let p: SynergyPayload;
  try {
    p = JSON.parse(latest.payload) as SynergyPayload;
  } catch {
    throw new Error("NO_LATEST_VERSION");
  }

  const oppRow = db.query("SELECT id, name, market_scope FROM opportunity WHERE id = ?").get(row.opportunity_id) as {
    id: string;
    name: string;
    market_scope: string | null;
  };

  // ── S1 completed markets — the opportunity's canonical pin via the shared
  // resolver (design 2026-12-15 D-1/D-2; no per-analysis MAX query) ──
  const s1Ref = resolveS1Reference(db, row.opportunity_id, { purpose: "industry_market" });
  const completedMarkets: Array<{ name_ko: string; payload: string }> =
    s1Ref.version_id && s1Ref.payload
      ? [{ name_ko: s1Ref.industry_name ?? s1Ref.industry_id ?? "", payload: s1Ref.payload }]
      : [];
  const markets = completedMarkets.map((m) => {
    let cagrPct: number | null = null;
    let relatedIndustries: string[] = [];
    try {
      const matrix = (
        JSON.parse(m.payload) as {
          matrix?: {
            consistency?: { bottomUpCagr?: number };
            chainDirection?: { relatedIndustries?: Array<{ name?: string }> };
          };
        }
      ).matrix;
      cagrPct = matrix?.consistency?.bottomUpCagr ?? null;
      relatedIndustries = (matrix?.chainDirection?.relatedIndustries ?? [])
        .map((r) => String(r?.name ?? ""))
        .filter(Boolean);
    } catch {
      /* skip malformed */
    }
    return { industry: m.name_ko, cagr: toCagrFraction(cagrPct), relatedIndustries };
  });

  // ── Profile scoring inputs — fresh from the registry (affiliate: the member
  // profile; group: exposure union + the member with the richest financials —
  // the same roll-up the pipeline uses). Legacy rows score without a profile,
  // exactly as the pipeline's legacy path does. Strengths stay from the STORED
  // payload so the recomputed score keeps the stored analysis's narrative.
  type ScoreProfile = {
    industryExposure: string[];
    strengths: string[];
    ratios: Array<{ year: string; debtRatio?: number | null; roe?: number | null; operatingMargin?: number | null }>;
  } | null;
  let profile: ScoreProfile = null;
  let company = row.legacy_name ?? "";
  if (row.target_type === "affiliate" && row.member_id) {
    const { loadLatestProfile } = await import("./company-profile-pipeline.ts");
    const prof = loadLatestProfile(db, { kind: "member", id: row.member_id });
    company = row.member_name ?? row.legacy_name ?? "";
    if (prof) {
      profile = {
        industryExposure: prof.industryExposure ?? [],
        strengths: (p.financialStrengths ?? []).map((x) => translateProseValue(x, outputLocale)),
        ratios: prof.financialAnalysis?.ratios ?? [],
      };
    }
  } else if (row.target_type === "group" && row.group_id) {
    const { loadLatestProfile } = await import("./company-profile-pipeline.ts");
    const members = db.query("SELECT id FROM company_group_member WHERE group_id = ?").all(row.group_id) as Array<{
      id: string;
    }>;
    const exposures = new Set<string>();
    let best: ReturnType<typeof loadLatestProfile> = null;
    for (const m of members) {
      const prof = loadLatestProfile(db, { kind: "member", id: m.id });
      if (!prof) continue;
      (prof.industryExposure ?? []).forEach((x) => {
        exposures.add(x);
      });
      if (!best || (prof.dartFinancials?.items?.length ?? 0) > (best.dartFinancials?.items?.length ?? 0)) best = prof;
    }
    if (best) {
      profile = {
        industryExposure: [...exposures],
        strengths: (p.financialStrengths ?? []).map((x) => translateProseValue(x, outputLocale)),
        ratios: best.financialAnalysis?.ratios ?? [],
      };
    }
  }

  // ── Capability coverage — the same register read/blend the pipeline scores from ──
  // Design 2026-10-18-synergy-4element-design, Amendment 2026-11-12: the fresh
  // read-and-blend lives in the shared readLiveCapabilityCoverage helper (the
  // calibration route consumes the same one). Behavior-neutral here — the
  // rescore path already read live; extraction pinned by the blend-parity test.
  const liveCoverage = readLiveCapabilityCoverage(db, oppRow.id);
  const capabilityCoverage = liveCoverage.value;
  const capabilityCoverageNote = liveCoverage.note;

  const rule = computeSynergyScore(
    {
      opportunity: { market_scope: oppRow.market_scope, value_chain_node: null, name: oppRow.name },
      profile,
      markets,
      capabilityCoverage,
      capabilityCoverageNote,
    },
    outputLocale,
  );
  let score = rule.score;
  let method: "rule-based" | "hybrid" = "rule-based";
  const considered = rule.factors.filter((f) => f.value !== null).map((f) => f.key);
  let rationale: import("./localization/prose.ts").ProseValue | null =
    rule.score !== null
      ? stageProse("s3", "synergy.rescore.rationale", {
          factors: considered.join(", ") || "—",
          missingPart:
            rule.missing.length > 0
              ? stageText(outputLocale, "s3", "synergy.rationale.missing_part", { missing: rule.missing.join("; ") })
              : "",
        })
      : null;
  let adjustmentDelta = 0;
  let adjustmentReason = "";
  if (oppRow && isLlmConfigured() && rule.score !== null) {
    const areas = (p.marketLinkage?.synergyAreas ?? []).map((a) => a.area).join(", ");
    const storedStrengths = (p.financialStrengths ?? []).map((x) => (typeof x === "string" ? x : x.code));
    const context = [
      `- Rule-based synergy score: ${rule.score} (factors: ${JSON.stringify(rule.factors)})`,
      `- Target: ${company}, linked opportunity: ${oppRow.name}`,
      `- Strengths: ${storedStrengths.join(" / ")}`,
      `- Synergy areas: ${areas || "none"}`,
    ].join("\n");
    const adj = await askJson("s3.synergy_ic.score_adjustment", { context }, outputLocale);
    if (adj) {
      const delta = typeof adj.adjustment === "number" ? Math.max(-10, Math.min(10, Math.round(adj.adjustment))) : 0;
      if (delta !== 0) {
        score = Math.max(0, Math.min(100, (rule.score as number) + delta));
        method = "hybrid";
        if (typeof adj.reason === "string" && adj.reason.trim()) rationale = adj.reason;
      } else if (typeof adj.reason === "string" && adj.reason.trim()) {
        rationale = adj.reason;
      }
      adjustmentDelta = delta;
      adjustmentReason = String(adj.reason ?? "");
    }
  }

  const newPayload: SynergyPayload = {
    ...p,
    synergyScore: oppRow ? score : (p.synergyScore ?? null),
    synergyRationale: rationale ?? p.synergyRationale ?? null,
    synergyScoreFactors: rule.factors,
    scoreAdjustment:
      adjustmentDelta !== 0 || adjustmentReason ? { delta: adjustmentDelta, reason: adjustmentReason } : null,
    capabilityCoverage,
    capabilityCoverageNote,
    meta: { outputLocale },
  };
  const versionNo =
    ((
      db.query("SELECT MAX(version_no) m FROM synergy_version WHERE analysis_id = ?").get(analysisId) as {
        m: number | null;
      }
    ).m ?? 0) + 1;
  const versionId = ulid();
  const createdAt = new Date().toISOString();
  const changelogRef = stageProse("s3", "synergy.rescore.changelog", {
    score: rule.score ?? stageText(outputLocale, "s3", "synergy.score.unavailable"),
    adjustmentPart:
      adjustmentDelta !== 0
        ? stageText(outputLocale, "s3", "synergy.rescore.adjustment_part", {
            delta: `${adjustmentDelta > 0 ? "+" : ""}${adjustmentDelta}`,
          })
        : "",
  });
  db.transaction(() => {
    db.run(
      `INSERT INTO synergy_version (id, analysis_id, version_no, payload, changelog, created_by, created_at)
       VALUES (?,?,?,?,?,?,?)`,
      [versionId, analysisId, versionNo, JSON.stringify(newPayload), encodeProseRef(changelogRef), userId, createdAt],
    );
    insertLocalizedSourceRows(db, {
      entityType: "synergy_version",
      entityId: versionId,
      payload: newPayload,
      locale: outputLocale,
      createdBy: userId,
      createdAt,
    });
    if (score !== null && score !== undefined) {
      recordSynergyRecommendation(
        db,
        oppRow.id,
        Math.max(0, Math.min(100, Math.round(score))),
        rationale ? translateProseValue(rationale, outputLocale) : null,
      );
    }
  })();
  try {
    enqueueEagerLocalizationJobs(db, {
      entityType: "synergy_version",
      entityId: versionId,
      sourceLocale: outputLocale,
      createdBy: userId,
    });
  } catch (err) {
    console.warn(
      `[synergy-rescore] eager localization enqueue failed for ${versionId}:`,
      err instanceof Error ? err.message : String(err),
    );
  }
  return {
    versionNo,
    score,
    method,
    capabilityCoverage,
    factorKeys: rule.factors.filter((f) => f.value !== null).map((f) => f.key),
  };
}
