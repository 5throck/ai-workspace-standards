// Gate brief — the LLM decision support behind GateDecisionPanel (ADR-0118).
// Each gate's context is an EXPLICIT manifest: the artifacts flow.spec declares
// for the gate's stage plus the stage's own state — never a bulk dump. The LLM
// proposes go/hold/kill + a rationale draft; the human records the gate
// (boundary #2). Nothing is persisted; every generation is audit-logged by the
// routes that call into this module.
import type { Database } from "bun:sqlite";
import { stageText } from "./stage-prose.ts";
import { defaultLocale, isLocale, type Locale } from "../i18n/config.ts";
import { prose } from "./localization/prose.ts";
import { translateProseRef, translateStoredColumn } from "./localization/server-prose.ts";
import { getDb } from "../../../db/client.ts";
import { formatPct } from "./format.ts";
import { readRagView } from "../../../db/lib/rag-service.ts";
import { effectiveState } from "../../../db/lib/gate-effective.ts";
import { getCurrentRouteDecision } from "../../../db/repositories/route-decision.repository.ts";
import { listBusinessCases, latestAdoption } from "./business-case.ts";
import { irrGuardBand } from "./irr-guard.ts";
import irrGuardLabels from "./irr-guard-labels.json" with { type: "json" };
import { resolveAnchorScopeFlag, type AnchorScopeFlag } from "./anchor-scope.ts";
import { resolveBusinessCaseParams } from "./business-case-generator.ts";
import { isShareUnsourced, resolveRatioGuardFlag, shareUnsourcedBaseLabel } from "./share-guard.ts";
import { gapCautions, parseGapRegister, summarizeGap, type CapabilityGapRow } from "./capability-gap.ts";
import { attainabilitySummary } from "./capability-attainability.ts";
import { entryStrategyText } from "./greenfield-entry-strategy.ts";
import { isStale } from "./capability-linkage.ts";
import { buildS8LensSummary } from "./s8-lens-summary.ts";
import { investUncertaintyApplies } from "./investment-uncertainty-applies.ts";
import { buildInvestUncertainty, investUncertaintyBriefText } from "./investment-uncertainty-s8.ts";
import { technicalLensBriefLine } from "./s8-lens-status.ts";
import { ddCompletionSummary } from "./dd-checklist-tailor.ts";
import { gateRecommendation } from "./opportunity-screening.ts";
import { computeTrackAdvisory, type TrackAdvisory } from "./track-advisory.ts";
import { buildSubjectMarketContext } from "./entry-market-context.ts";
import { resolveS1Reference, type S1Reference } from "./s1-reference.ts";
import { overlayBusinessCaseView } from "./localization/s8-overlays.ts";
import { overlayDdFindingRow, overlayDealStructureHypothesis } from "./localization/s9-s12.ts";

export const OPPORTUNITY_GATE_BRIEFS = ["screening", "pre_fs", "target_screening"] as const;
export const PROJECT_GATE_BRIEFS = ["fs", "dd", "entity_ic", "group_ic"] as const;
export type OpportunityGateBriefId = (typeof OPPORTUNITY_GATE_BRIEFS)[number];
export type ProjectGateBriefId = (typeof PROJECT_GATE_BRIEFS)[number];
export type GateBriefEntity = "opportunity" | "project";

export interface GateBrief {
  recommendation: "go" | "hold" | "kill" | null;
  confidence: "high" | "medium" | "low" | null;
  rationale_draft: string;
  key_evidence: string[];
  cautions: string[];
}

// ADR-0118 manifests — the ONLY artifacts each gate's brief reads. The UI
// renders this list verbatim ("이 제안이 본 산출물") so the LLM's field of
// view is auditable.
const MANIFEST_KEYS: Record<string, string[]> = {
  screening: [
    "manifest.screening_0",
    "manifest.screening_1",
    "manifest.screening_2",
    "manifest.screening_3",
    "manifest.screening_4",
    "manifest.screening_5",
  ],
  pre_fs: [
    "manifest.pre_fs_0",
    "manifest.pre_fs_1",
    "manifest.pre_fs_2",
    "manifest.pre_fs_3",
    "manifest.pre_fs_4",
    "manifest.pre_fs_5",
  ],
  target_screening: ["manifest.target_screening_0", "manifest.target_screening_1", "manifest.target_screening_2"],
  fs: ["manifest.fs_0", "manifest.fs_1", "manifest.fs_2", "manifest.invest_entry"],
  dd: ["manifest.dd_0", "manifest.dd_1", "manifest.dd_2", "manifest.dd_3"],
  entity_ic: [
    "manifest.entity_ic_0",
    "manifest.entity_ic_1",
    "manifest.entity_ic_2",
    "manifest.entity_ic_3",
    "manifest.entity_ic_4",
  ],
  group_ic: [
    "manifest.group_ic_0",
    "manifest.group_ic_1",
    "manifest.group_ic_2",
    "manifest.group_ic_3",
    "manifest.group_ic_4",
  ],
};

function gateText(
  locale: string | null | undefined,
  suffix: string,
  params: Record<string, string | number | boolean> = {},
): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  return translateProseRef(prose(`payload.gate_brief.${suffix}`, params), loc);
}

export function gateManifest(entityType: GateBriefEntity, gate: string, locale?: string | null): string[] | null {
  if (entityType === "opportunity" && (OPPORTUNITY_GATE_BRIEFS as readonly string[]).includes(gate))
    return (MANIFEST_KEYS[gate] ?? []).map((k) => gateText(locale, k));
  if (entityType === "project" && (PROJECT_GATE_BRIEFS as readonly string[]).includes(gate))
    return (MANIFEST_KEYS[gate] ?? []).map((k) => gateText(locale, k));
  return null;
}

/** Project gate manifest without the S5-simulation entry when it does not apply (brownfield). */
export function projectGateManifest(
  db: Database,
  projectId: string,
  gate: string,
  locale?: string | null,
): string[] | null {
  const base = gateManifest("project", gate, locale);
  if (!base || investUncertaintyApplies(db, projectId)) return base;
  return base.filter((m) => m !== gateText(locale, "manifest.invest_entry"));
}

interface OppRow {
  id: string;
  name: string;
  market_scope: string | null;
  value_chain_node: string | null;
  rationale: string | null;
  attractiveness_score: number | null;
  synergy_score: number | null;
  synergy_score_confirmed_at: string | null;
  market_size_krw_m: number | null;
  growth_rate: number | null;
  target_universe_json: string | null;
  factors_json: string | null;
}

function oppRow(db: Database, id: string): OppRow | null {
  return db
    .query(
      `SELECT id, name, market_scope, value_chain_node, rationale, attractiveness_score, synergy_score,
              synergy_score_confirmed_at,
              market_size_krw_m, growth_rate, target_universe_json, factors_json
       FROM opportunity WHERE id = ?`,
    )
    .get(id) as OppRow | null;
}

// v2.4.0 — 경쟁 구조 라인 (flow.spec S1 requiredArtifacts "경쟁 구조"). 요약
// 문장 + 리더 플레이어 수만 노출한다 — 플레이어 명단은 S1 리포트의 경쟁 구조
// 탭이 1차 근거다.
function s1CompetitiveLine(
  comp: { structure?: string; players?: Array<{ tier?: string }> } | undefined,
  locale: string | null | undefined,
): string {
  if (!comp?.structure) return gateText(locale, "s1.competitive_none");
  const players = comp.players ?? [];
  const leaders = players.filter((p) => p.tier === "leader").length;
  return gateText(locale, "s1.competitive_line", {
    structure: comp.structure,
    leaders: leaders > 0 ? gateText(locale, "s1.competitive_leaders", { leaders, players: players.length }) : "",
  });
}

// S3 역량 갭 요약 (flow.spec v2.4.0) — 그룹/계열사 프로필 기준 보유 판정
// 요약. 내부(자사 단독) 역량 평가는 후속 보강 사항임을 브리프에 명시한다.
function s3GapSummary(db: Database, oppId: string, locale?: string | null): string {
  const row = db.query("SELECT capability_gap_json FROM opportunity WHERE id = ?").get(oppId) as
    | { capability_gap_json: string | null }
    | undefined;
  const reg = parseGapRegister(row?.capability_gap_json ?? null);
  if (reg.rows.length === 0) return gateText(locale, "s1.gap_none");
  const s = summarizeGap(reg.rows);
  const unmet = reg.rows
    .filter((r) => r.held.status === "none")
    .map((r) => r.capability)
    .slice(0, 5);
  return [
    gateText(locale, "s1.gap_line", {
      total: s.total,
      leading: s.leading,
      average: s.average,
      partial: s.partial,
      none: s.none,
      unevaluated: s.unevaluated,
      coverage:
        s.coveragePct !== null
          ? gateText(locale, "s1.gap_coverage", { pct: formatPct(s.coveragePct, { unit: "percent" }) })
          : "",
    }),
    unmet.length > 0 ? gateText(locale, "s1.gap_unmet", { names: unmet.join(" / ") }) : "",
    gateText(locale, "s1.gap_basis"),
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * The market_sizing_version row the opportunity's S1 figures are read from:
 * the version identity plus the grade columns the table exposes
 * (data_confidence_grade A|B|C|U per ADR-0187, chain_hops, confidence_basis;
 * there is NO grade inside the payload) plus the payload itself, so one row
 * serves both the manifest summary and the provenance line.
 */
interface SizingVersionRow {
  id: string;
  version_no: number;
  payload: string;
  data_confidence_grade: string | null;
  chain_hops: number | null;
  confidence_basis: string | null;
  resolution?: S1Reference["resolution"];
  derived?: boolean;
}

/** Resolve the opportunity's S1 baseline through the single shared resolver
 *  (design D-1): the canonical opportunity pin is the only baseline for gate
 *  briefs; latest-completed is never read implicitly here. */
function resolveS1MarketRow(db: Database, opportunityId: string): SizingVersionRow | null {
  const ref = resolveS1Reference(db, opportunityId, { purpose: "industry_market" });
  if (!ref.version_id) return null;
  return {
    id: ref.version_id,
    version_no: ref.version_no ?? 0,
    payload: ref.payload ?? "",
    data_confidence_grade: ref.data_confidence_grade ?? null,
    chain_hops: ref.chain_hops ?? null,
    confidence_basis: ref.confidence_basis ?? null,
    resolution: ref.resolution,
    derived: ref.derived,
  };
}

// S1 artifact — the opportunity's canonical baseline resolution.
function s1Summary(db: Database, opportunityId: string, locale?: string | null): string {
  const version = resolveS1MarketRow(db, opportunityId);
  if (!version) {
    // Honest unset (§9.4): the parenthesized label covers an opportunity that
    // names no market at all (no market_scope AND no industry FK — the
    // FK-null-and-name-miss case at its barest); a named market whose
    // analysis does not resolve keeps the plain label.
    const opp = db.query("SELECT market_scope, industry_id FROM opportunity WHERE id = ?").get(opportunityId) as
      | { market_scope: string | null; industry_id: string | null }
      | undefined;
    if (!opp || (opp.market_scope === null && opp.industry_id === null)) return gateText(locale, "s1.unset_scope");
    return gateText(locale, "s1.unset");
  }
  try {
    const m =
      (
        JSON.parse(version.payload) as {
          matrix?: {
            anchor?: { total?: number };
            consistency?: { bottomUpCagr?: number };
            competitive?: { structure?: string; players?: Array<{ tier?: string }> };
            qualitative?: { opportunityFactors?: string[]; riskFactors?: string[] };
          };
        }
      ).matrix ?? {};
    const resolution = version.resolution ?? "opportunity_pin";
    const versionLabel = gateText(locale, "s1.version", {
      versionNo: version.version_no,
      resolution: gateText(locale, `s1.resolution.${resolution}`),
    });
    return (
      [
        versionLabel,
        gateText(locale, "s1.size", {
          size: m.anchor?.total ? `$${m.anchor.total.toFixed(2)}B` : gateText(locale, "s1.unset_value"),
        }),
        gateText(locale, "s1.cagr", {
          cagr:
            m.consistency?.bottomUpCagr != null
              ? formatPct(m.consistency.bottomUpCagr, { unit: "percent" })
              : gateText(locale, "s1.unset_value"),
        }),
        s1CompetitiveLine(m.competitive, locale),
        m.qualitative?.opportunityFactors?.length
          ? gateText(locale, "s1.opportunity_factors", { factors: m.qualitative.opportunityFactors.join(" / ") })
          : "",
        m.qualitative?.riskFactors?.length
          ? gateText(locale, "s1.risk_factors", { factors: m.qualitative.riskFactors.join(" / ") })
          : "",
      ]
        .filter(Boolean)
        .join("\n") || gateText(locale, "s1.no_summary")
    );
  } catch {
    return gateText(locale, "s1.parse_failed");
  }
}

function s2Factors(opp: OppRow, locale?: string | null): string {
  if (!opp.factors_json) return gateText(locale, "s1.s2_none");
  try {
    const f = JSON.parse(opp.factors_json) as { opportunity?: string[]; risk?: string[] };
    return (
      [
        f.opportunity?.length ? gateText(locale, "s1.opportunity_factors", { factors: f.opportunity.join(" / ") }) : "",
        f.risk?.length ? gateText(locale, "s1.risk_factors", { factors: f.risk.join(" / ") }) : "",
      ]
        .filter(Boolean)
        .join("\n") || gateText(locale, "s1.s2_none")
    );
  } catch {
    return gateText(locale, "s1.s2_parse_failed");
  }
}

function s3Summary(opp: OppRow, locale?: string | null): string {
  const unset = gateText(locale, "s3.unset");
  return [
    gateText(locale, "s3.attractiveness", { score: opp.attractiveness_score ?? unset }),
    // 경계 #2 — 파이프라인 기록값은 권고이며, 사람 확정 여부를 브리프가 그대로 노출한다.
    gateText(locale, "s3.synergy", {
      score: opp.synergy_score ?? unset,
      status:
        opp.synergy_score !== null
          ? gateText(locale, opp.synergy_score_confirmed_at ? "s3.synergy_confirmed" : "s3.synergy_unconfirmed")
          : "",
    }),
  ].join("\n");
}

/**
 * Cut at n characters, appending the ellipsis marker ONLY when the text was
 * actually truncated (design §9.5, F5) — a text of exactly n characters stays
 * marker-free. The 300-character budget itself is unchanged.
 */
function truncate(text: string, n: number): string {
  return text.length > n ? `${text.slice(0, n)}…` : text;
}

function s4Summary(db: Database, oppId: string, locale?: string | null): string {
  // ADR-0135: 권위 행은 is_current=1로 읽는다 — getCurrentRouteDecision 재사용.
  const row = getCurrentRouteDecision(oppId, db);
  if (!row) return gateText(locale, "s4.none");
  return [
    gateText(locale, "s4.track", {
      track: row.track,
      subTrack: row.sub_track ? gateText(locale, "s4.sub_track", { subTrack: row.sub_track }) : "",
      intent: row.intent ? gateText(locale, "s4.intent", { intent: row.intent }) : "",
    }),
    row.total_score != null ? gateText(locale, "s4.total", { score: row.total_score }) : "",
    row.rationale ? gateText(locale, "s4.rationale", { rationale: truncate(row.rationale, 300) }) : "",
    row.staging_recommended ? gateText(locale, "s4.staging", { staging: row.staging_recommended }) : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * One capability row in the ADR-0172 order: 필요도, 보유 판정; 해소 방식, 기대 수준 (only when
 * short), 개월, 달성 가능성. Narrative text is never compared; this is a plain readout.
 */
export function capabilityBriefLine(r: CapabilityGapRow, locale?: string | null): string {
  const a = r.attainability;
  const stale = isStale(r);
  const necessity = r.necessity
    ? gateText(locale, `capability.necessity.${r.necessity}`)
    : gateText(locale, "capability.necessity.unset");
  const expected =
    a?.expectedLevel && a.expectedLevel.length <= 40
      ? gateText(locale, "capability.expected", { level: a.expectedLevel })
      : "";
  const grade = stale
    ? gateText(locale, "capability.stale")
    : a?.grade
      ? gateText(locale, "capability.attainability", {
          grade: gateText(locale, `capability.grade.${a.grade}`),
          confirmed: gateText(locale, a.confirmedAt ? "capability.confirmed" : "capability.unconfirmed"),
        })
      : gateText(locale, "capability.unjudged");
  const judgement = [
    r.resolution
      ? gateText(locale, `capability.resolution.${r.resolution}`)
      : gateText(locale, "capability.resolution.unset"),
    expected,
    a?.monthsToAttain != null ? gateText(locale, "capability.months", { months: a.monthsToAttain }) : "",
    grade,
  ]
    .filter(Boolean)
    .join(", ");
  return gateText(locale, "capability.line", {
    capability: r.capability,
    necessity,
    held: gateText(locale, `capability.held.${r.held.status}`),
    judgement,
  });
}

function s5Summary(db: Database, oppId: string, locale?: string | null): string {
  const row = db
    .query(
      "SELECT entry_strategy, alternatives_considered, rationale FROM greenfield_assessment WHERE opportunity_id = ? ORDER BY updated_at DESC, id DESC LIMIT 1",
    )
    .get(oppId) as
    | { entry_strategy: string | null; alternatives_considered: string | null; rationale: string | null }
    | undefined;
  // ADR-0136: 역량 격차는 S3 레지스터(opportunity.capability_gap_json)가 유일한
  // 출처다 — greenfield_assessment.capability_gaps_json은 더 이상 채워지지 않는다.
  const oppRow = db.query("SELECT capability_gap_json FROM opportunity WHERE id = ?").get(oppId) as
    | { capability_gap_json: string | null }
    | undefined;
  const register = parseGapRegister(oppRow?.capability_gap_json ?? null);
  const gaps =
    register.rows.length > 0
      ? gateText(locale, "s5.gaps", {
          total: register.rows.length,
          items: register.rows
            .slice(0, 6)
            .map((r) => capabilityBriefLine(r, locale))
            .join(", "),
        })
      : "";
  // ADR-0171: the pre_fs brief carries the S5 capability-check line (warning-only, never a gate condition).
  const largeGaps = register.rows
    .filter((r) => gapCautions(r).some((c) => c.key === "large_gap"))
    .map((r) => r.capability)
    .slice(0, 5);
  const check =
    register.rows.length > 0
      ? (() => {
          const s = attainabilitySummary(register.rows);
          return gateText(locale, "s5.check", {
            confirmed: s.confirmed,
            awaiting: s.awaitingConfirmation,
            stale: s.stale,
            unjudged: s.grades.unjudged - s.stale,
          });
        })()
      : "";
  if (!row && !gaps) return gateText(locale, "s5.none");
  return (
    [
      gaps,
      largeGaps.length > 0 ? gateText(locale, "s5.large_gaps", { names: largeGaps.join(" / ") }) : "",
      check,
      row?.entry_strategy
        ? gateText(locale, "s5.entry_strategy", {
            text: entryStrategyText(row.entry_strategy, locale).slice(0, 300),
          })
        : "",
      row?.rationale ? gateText(locale, "s5.rationale", { text: row.rationale.slice(0, 200) }) : "",
    ]
      .filter(Boolean)
      .join("\n") || gateText(locale, "s5.no_summary")
  );
}

function bfSummary(db: Database, oppId: string, locale?: string | null): string {
  const targets = db
    .query(
      "SELECT company_name, status, exclusion_reason, screening_json FROM brownfield_target WHERE opportunity_id = ? ORDER BY created_at DESC LIMIT 12",
    )
    .all(oppId) as Array<{
    company_name: string;
    status: string;
    exclusion_reason: string | null;
    screening_json: string | null;
  }>;
  const lines = targets.map((t) =>
    gateText(locale, "s6.target_line", {
      name: t.company_name,
      status: t.status,
      excluded: t.exclusion_reason ? gateText(locale, "s6.excluded", { reason: t.exclusion_reason }) : "",
    }),
  );
  return (
    [
      gateText(locale, "s6.count", { count: targets.length }),
      ...lines,
      // 2026-10-20 decider: the S7 per-target capability-check line is gone — capability
      // verification lives in S9 (capability-dd) and S7/S9 are not linked.
    ]
      .filter(Boolean)
      .join("\n") || gateText(locale, "s6.none")
  );
}

// Project-side summaries (import-based — the same data the IC package composes).
function s8Summary(projectId: string, locale?: string | null): string {
  const db = getDb();
  try {
    // listBusinessCases already drops cases of targets removed from the Short List (ADR-0206).
    const { cases } = listBusinessCases(projectId);
    const adoption = latestAdoption(projectId);
    if (cases.length === 0) return gateText(locale, "s8.none");
    // ADR-0179 slice 1 - IRR ceiling guard markers per case (display metadata
    // for the gate-brief so risk-officer's optimism-bias review sees it; never
    // a gate condition).
    let bc = null;
    try {
      bc = resolveBusinessCaseParams(getDb(), projectId, locale);
    } catch {
      bc = null;
    }
    // ADR-0179 slice 2 - anchor scope-compatibility flag as one labeled
    // decision-support line (design §5.2: gate-brief text surface). Non-ok
    // flags are recorded as confidence-lowering evidence per non-negotiable
    // #4; the wording says so and never blocks.
    let scopeFlag: AnchorScopeFlag | null = null;
    try {
      scopeFlag = resolveAnchorScopeFlag(getDb(), projectId, locale);
    } catch {
      scopeFlag = null;
    }
    const scopeLine =
      scopeFlag && scopeFlag.status !== "ok"
        ? [gateText(locale, "s8.scope_line", { label: scopeFlag.label ?? "", reason: scopeFlag.reason })]
        : [];
    // ADR-0179 slice 3 - sourced-share and ratio-guard decision-support lines
    // (design §6.1/§7.1 gate-brief surface). Reference evidence the human
    // reviewer weighs; never a gate condition.
    const trackRow = db.query("SELECT track FROM md_project WHERE id = ?").get(projectId) as
      | { track: string | null }
      | undefined;
    const gf = trackRow?.track === "greenfield";
    const shareLine =
      gf && bc && isShareUnsourced(bc.captureSource)
        ? [
            gateText(locale, "s8.share_line", {
              label: shareUnsourcedBaseLabel(locale),
              rate: formatPct(bc.captureRate ?? 0),
            }),
          ]
        : [];
    let ratioLine: string[] = [];
    try {
      const pg = resolveRatioGuardFlag(getDb(), projectId, undefined, locale);
      if (pg?.tripped)
        ratioLine = [
          gateText(locale, "s8.ratio_line", {
            label: pg.label,
            ratio: pg.ratio?.toFixed(1) ?? "?",
            threshold: pg.threshold,
            diagnostic: pg.diagnostic,
          }),
        ];
    } catch {
      /* omit on read failure */
    }
    const lines = cases.slice(0, 8).map((c) => {
      const p50 = c.simulations?.find((s) => s.percentile === "p50") ?? null;
      const band = irrGuardBand(p50?.irr, bc?.irrFlagThreshold, bc?.irrCautionThreshold);
      const guard = band ? ` [IRR ${(irrGuardLabels as Record<string, string>)[band]}]` : "";
      const loc = isLocale(locale) ? locale : defaultLocale;
      return gateText(locale, "s8.case_line", {
        name: overlayBusinessCaseView(db, c, loc).name,
        kind: c.kind,
        scenario: c.scenario ? `, ${c.scenario}` : "",
        variant: c.variant ? `, ${c.variant}` : "",
        adopted: c.adopted ? gateText(locale, "s8.adopted_tag") : "",
        recommended: c.recommended ? gateText(locale, "s8.recommended_tag") : "",
        guard,
      });
    });
    return [
      gateText(locale, "s8.adopted", {
        value: adoption
          ? gateText(locale, "s8.adopted_value", {
              by: adoption.adoptedBy,
              date: adoption.adoptedAt.slice(0, 10),
            })
          : gateText(locale, "s8.none_value"),
      }),
      ...scopeLine,
      ...shareLine,
      ...ratioLine,
      ...lines,
    ].join("\n");
  } catch (err) {
    return gateText(locale, "s8.summary_failed", { reason: err instanceof Error ? err.message : "unknown" });
  }
}

/** ADR-0176 slice 4: investment-uncertainty simulation output as labeled decision support. Never a gate condition. */
export function investUncertaintyLine(db: Database, projectId: string, locale?: string | null): string {
  try {
    return investUncertaintyBriefText(
      buildInvestUncertainty(db, projectId, locale),
      isLocale(locale) ? locale : defaultLocale,
    );
  } catch {
    return gateText(locale, "s8.invest_failed");
  }
}

/** One informational line: the S8 technical lens status (ADR-0169). Never a gate condition. */
function technicalLensLine(db: Database, projectId: string, locale?: string | null): string {
  try {
    const t = buildS8LensSummary(db, projectId).technical;
    return technicalLensBriefLine(
      {
        status: t.status,
        judged: t.judged,
        total: t.total,
        cautionItems: t.items.filter((i) => i.status === "caution").map((i) => i.label),
        staleCount: t.staleCount,
      },
      locale,
    );
  } catch {
    return gateText(locale, "s8.technical_failed");
  }
}

function ddSummary(db: Database, projectId: string, locale?: string | null): string {
  try {
    const loc = isLocale(locale) ? locale : defaultLocale;
    const s = ddCompletionSummary(projectId);
    const rawFindings = db
      .query(
        "SELECT id, category, description, value_impact, content_locale FROM dd_finding WHERE project_id = ? AND target_id IS NULL ORDER BY created_at DESC LIMIT 8",
      )
      .all(projectId) as Array<{
      id: string;
      category: string;
      description: string;
      value_impact: string | null;
      content_locale?: string | null;
    }>;
    const findings = rawFindings.map((f) => {
      const overlaid = overlayDdFindingRow(db, f, loc);
      return { ...f, description: typeof overlaid.description === "string" ? overlaid.description : f.description };
    });
    const waiverCount = db
      .query("SELECT COUNT(*) c FROM waiver WHERE project_id = ? AND target_id IS NULL")
      .get(projectId) as unknown as { c: number };
    return (
      [
        gateText(locale, "s9.checklist", {
          total: s.total,
          pending: s.pending + s.unassessed,
          mandatoryUnmet: s.mandatoryUnmet,
        }),
        gateText(locale, "s9.waiver", { count: waiverCount.c }),
        ...findings.map((f) =>
          gateText(locale, "s9.finding", {
            category: f.category,
            description: f.description.slice(0, 160),
            valueImpact: f.value_impact ? gateText(locale, "s9.value_impact", { value: f.value_impact }) : "",
          }),
        ),
      ]
        .filter(Boolean)
        .join("\n") || gateText(locale, "s9.no_data")
    );
  } catch (err) {
    return gateText(locale, "s9.failed", { reason: err instanceof Error ? err.message : "unknown" });
  }
}

function dealSummary(db: Database, projectId: string, locale?: string | null): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  const rawRows = db
    .query(
      "SELECT id, vehicle, stake_type, instrument_mix, tax_structure_note, liability_isolation_note, financing_leverage_note, exit_structure_note, four_axis_review_completed, rationale, content_locale FROM deal_structure_hypothesis WHERE project_id = ? ORDER BY hypothesized_at DESC, id DESC LIMIT 3",
    )
    .all(projectId) as Array<Record<string, string | number | null>>;
  const rows = rawRows.map((r) => overlayDealStructureHypothesis(db, r, loc));
  if (rows.length === 0) return gateText(locale, "s10.none");
  return rows
    .map((r) =>
      gateText(locale, "s10.row", {
        vehicle: r.vehicle ?? "?",
        stake: r.stake_type ?? "?",
        instrument: r.instrument_mix ?? "?",
        fourAxis: r.four_axis_review_completed ? gateText(locale, "s10.four_axis") : "",
        rationale: r.rationale
          ? gateText(locale, "s10.rationale_suffix", { rationale: String(r.rationale).slice(0, 160) })
          : "",
      }),
    )
    .join("\n");
}

function ragSummary(db: Database, projectId: string, locale?: string | null): string {
  const view = readRagView(db, projectId);
  const rows = Object.entries(view.dimensions);
  if (rows.length === 0) return gateText(locale, "rag.none");
  const lines = rows.flatMap(([dim, r]) =>
    r ? [`- ${dim}: ${r.grade}${r.rationale ? ` — ${r.rationale.slice(0, 120)}` : ""}`] : [],
  );
  const overall = view.overall;
  lines.push(
    view.status === "graded" && overall
      ? gateText(locale, "rag.overall", { grade: overall.grade })
      : gateText(locale, "rag.overall_missing", { dimensions: view.missing_dimensions.join(", ") }),
  );
  return `${lines.join("\n")}${gateText(locale, "rag.suffix")}`;
}

function priorGates(db: Database, projectId: string, gates: string[], locale?: string | null): string {
  const rows = db
    .query(
      `SELECT id, gate, decision, decided_by, rationale FROM (
         SELECT id, gate, decision, decided_by, rationale,
                ROW_NUMBER() OVER (PARTITION BY gate ORDER BY decided_at DESC, id DESC) AS rn
         FROM gate_decision WHERE entity_type = 'project' AND entity_id = ? AND gate IN (${gates.map(() => "?").join(",")})
       ) WHERE rn = 1`,
    )
    .all(projectId, ...gates) as Array<{
    id: string;
    gate: string;
    decision: string;
    decided_by: string;
    rationale: string;
  }>;
  if (rows.length === 0) return gateText(locale, "prior.none", { gates: gates.join(", ") });
  // ADR-0186 D6: label an IC GO that still awaits its second-reviewer countersign (the brief must not present it as in force).
  return rows
    .map((r) =>
      gateText(locale, "prior.row", {
        gate: r.gate,
        decision: r.decision.toUpperCase(),
        awaiting: effectiveState(db, projectId, r).awaiting ? gateText(locale, "prior.awaiting") : "",
        rationale: r.rationale
          ? gateText(locale, "prior.rationale_suffix", { rationale: r.rationale.slice(0, 160) })
          : "",
      }),
    )
    .join("\n");
}

/** Build the prompt context for one gate — ONLY its manifest artifacts. */
export function buildGateContext(
  db: Database,
  entityType: GateBriefEntity,
  entityId: string,
  gate: string,
  locale?: string | null,
): string {
  if (entityType === "opportunity") {
    const opp = oppRow(db, entityId);
    if (!opp) return gateText(locale, "context.opp_not_found");
    const base = gateText(locale, "context.opp_base", {
      name: opp.name,
      market: opp.market_scope ?? gateText(locale, "context.unset"),
      valueChain: opp.value_chain_node ?? gateText(locale, "context.unset"),
      rationale: opp.rationale ?? gateText(locale, "context.none"),
    });
    if (gate === "screening") {
      return [
        base,
        `${gateText(locale, "context.section_s1")}${s1Summary(db, opp.id, locale)}`,
        `${gateText(locale, "context.section_s3_gap")}${s3GapSummary(db, entityId, locale)}`,
        `${gateText(locale, "context.section_s2")}${s2Factors(opp, locale)}`,
        `${gateText(locale, "context.section_s3")}${s3Summary(opp, locale)}`,
      ].join("\n");
    }
    if (gate === "pre_fs") {
      const bf = opp.target_universe_json
        ? `${gateText(locale, "context.section_bf_status")}${bfSummary(db, entityId, locale)}`
        : `${gateText(locale, "context.section_s5")}${s5Summary(db, entityId, locale)}`;
      return [
        base,
        `${gateText(locale, "context.section_s1")}${s1Summary(db, opp.id, locale)}`,
        `${gateText(locale, "context.section_s3_gap")}${s3GapSummary(db, entityId, locale)}`,
        `${gateText(locale, "context.section_s3")}${s3Summary(opp, locale)}`,
        `${gateText(locale, "context.section_s4")}${s4Summary(db, entityId, locale)}`,
        bf,
      ].join("\n");
    }
    if (gate === "target_screening") {
      return [
        base,
        `${gateText(locale, "context.section_s4")}${s4Summary(db, entityId, locale)}`,
        `${gateText(locale, "context.section_s6")}${bfSummary(db, entityId, locale)}`,
      ].join("\n");
    }
    return base;
  }
  // project gates
  const project = db
    .query("SELECT id, project_name, source_opportunity_id FROM md_project WHERE id = ?")
    .get(entityId) as {
    id: string;
    project_name: string;
    source_opportunity_id?: string | null;
  } | null;
  if (!project) return gateText(locale, "context.project_not_found");
  const projectS1 = project.source_opportunity_id
    ? `${gateText(locale, "context.project_s1_section")}${s1Summary(db, project.source_opportunity_id, locale)}`
    : "";
  const base = gateText(locale, "context.project_base", { name: project.project_name, s1: projectS1 });
  if (gate === "fs") {
    return [
      base,
      `${gateText(locale, "context.section_s8")}${s8Summary(entityId, locale)}`,
      `${gateText(locale, "context.section_technical")}${technicalLensLine(db, entityId, locale)}`,
      ...(investUncertaintyApplies(db, entityId)
        ? [`${gateText(locale, "context.section_invest")}${investUncertaintyLine(db, entityId, locale)}`]
        : []),
    ].join("\n");
  }
  if (gate === "dd") {
    return [
      base,
      `${gateText(locale, "context.section_s8_adopted")}${s8Summary(entityId, locale)}`,
      `${gateText(locale, "context.section_s9_dd")}${ddSummary(db, entityId, locale)}`,
    ].join("\n");
  }
  if (gate === "entity_ic" || gate === "group_ic") {
    const prior = priorGates(db, entityId, gate === "entity_ic" ? ["fs", "dd"] : ["entity_ic", "dd"], locale);
    return [
      base,
      `${gateText(locale, "context.section_s8_adopted")}${s8Summary(entityId, locale)}`,
      `${gateText(locale, "context.section_s9_done")}${ddSummary(db, entityId, locale)}`,
      `${gateText(locale, "context.section_rag")}${ragSummary(db, entityId, locale)}`,
      `${gateText(locale, "context.section_s10")}${dealSummary(db, entityId, locale)}`,
      `${gateText(locale, "context.section_prior")}${prior}`,
    ].join("\n");
  }
  return base;
}

/** Whitelist-clamp the LLM's JSON — never trusted raw. */
export function normalizeGateBrief(raw: unknown): GateBrief {
  const r = (raw ?? {}) as Record<string, unknown>;
  const rec = String(r.recommendation ?? "")
    .trim()
    .toLowerCase();
  const conf = String(r.confidence ?? "")
    .trim()
    .toLowerCase();
  const strList = (arr: unknown, max: number) =>
    Array.isArray(arr)
      ? arr
          .map((s) =>
            String(s ?? "")
              .trim()
              .slice(0, 300),
          )
          .filter(Boolean)
          .slice(0, max)
      : [];
  return {
    recommendation: ["go", "hold", "kill"].includes(rec) ? (rec as GateBrief["recommendation"]) : null,
    confidence: ["high", "medium", "low"].includes(conf) ? (conf as GateBrief["confidence"]) : null,
    rationale_draft: String(r.rationale_draft ?? "")
      .trim()
      .slice(0, 1500),
    key_evidence: strList(r.key_evidence, 8),
    cautions: strList(r.cautions, 8),
  };
}

/** Deterministic fallback — evidence summary only. A go/hold/kill is derived
 *  solely for the screening gate (the spec's published criteria); every other
 *  gate returns recommendation null rather than a fabricated verdict. */
export function synthesisGateBrief(
  db: Database,
  entityType: GateBriefEntity,
  entityId: string,
  gate: string,
  manifest: string[],
  outputLocale: Locale = defaultLocale,
): GateBrief {
  const evidence: string[] = [];
  let recommendation: GateBrief["recommendation"] = null;
  let confidence: GateBrief["confidence"] = null;
  if (entityType === "opportunity") {
    const opp = oppRow(db, entityId);
    if (opp) {
      evidence.push(s3Summary(opp, outputLocale));
      if (gate === "screening" || gate === "pre_fs")
        evidence.push(
          s4Summary(db, entityId, outputLocale) === gateText(outputLocale, "s4.none")
            ? gateText(outputLocale, "s4.none")
            : gateText(outputLocale, "s4.recorded"),
        );
      if (gate === "screening") {
        const rec = gateRecommendation(opp, outputLocale);
        if (rec) {
          recommendation = rec.recommendation.toLowerCase() as GateBrief["recommendation"];
          confidence = "medium";
          evidence.push(rec.rationale);
        }
      }
      if (gate === "target_screening" || gate === "pre_fs") evidence.push(bfSummary(db, entityId, outputLocale));
    }
  } else if (entityType === "project") {
    evidence.push(s8Summary(entityId, outputLocale));
    if (gate === "fs") {
      evidence.push(technicalLensLine(db, entityId, outputLocale));
      if (investUncertaintyApplies(db, entityId)) evidence.push(investUncertaintyLine(db, entityId, outputLocale));
    }
    if (gate === "dd" || gate === "entity_ic" || gate === "group_ic")
      evidence.push(ddSummary(db, entityId, outputLocale));
    if (gate === "entity_ic" || gate === "group_ic") {
      evidence.push(ragSummary(db, entityId, outputLocale));
      evidence.push(dealSummary(db, entityId, outputLocale));
    }
  }
  const found = evidence.filter(
    (e) =>
      e &&
      !/없음|미평가|없다|\bnone\b|not assessed|not recorded|not found|no summary|parse failed|: none\b/i.test(
        e.split("\n")[0],
      ),
  ).length;
  return {
    recommendation,
    confidence,
    rationale_draft: stageText(outputLocale, "s11", "gate_brief.fallback.rationale", {
      manifest: manifest.length,
      found,
      verdictNote: recommendation
        ? stageText(outputLocale, "s11", "gate_brief.fallback.verdict_derived")
        : stageText(outputLocale, "s11", "gate_brief.fallback.verdict_null"),
    }),
    key_evidence: evidence.slice(0, 8),
    cautions: [stageText(outputLocale, "s11", "gate_brief.fallback.caution")],
  };
}

// ── S4 route-steering committee brief (design §8.2, amendment 2026-11-10) ──
//
// The pre_fs committee session convenes with this brief by default (§8.3,
// injected at createCommitteeSession): buildGateContext's ADR-0118 pre_fs
// manifest plus the track advisory rendered as JUDGMENT EVIDENCE (both
// directions visible — anchoring-bias guard), never as a judgment direction.
// Supplement A/C content discipline: every figure row carries its source
// version id and data-confidence grade where the data exposes one; unset
// states render honestly; NO silent defaults; undefined when no artifacts
// exist (the session then convenes with the plain one-liner topic — no
// fabrication).

// Supplement C — the leading scope line (Korean, product content): stops
// pre_fs resolution_notes from imitating viability conclusions without basis
// (quantitative financial evidence is produced at S5/S8, after the route
// decision; this brief grounds route/scope judgment only).

/** The market_sizing_version row a pre_fs S1 figure was read from —
 * resolved through the SHARED ADR-0180-order resolver (design §9.4), so the
 * provenance line references exactly the version whose figures the manifest
 * section shows, and the same one the track-advisory section reads. */
function latestSizingVersion(db: Database, opportunityId: string): SizingVersionRow | null {
  return resolveS1MarketRow(db, opportunityId);
}

/** Which pre_fs manifest areas hold REAL artifacts (vs the honest-unset
 * markers their summaries render). The §8.2 undefined rule: when every area
 * is unset the advisory has no computable signals either (all its signal
 * sources are these same artifacts), so the brief would be all markers —
 * return undefined and let the session convene without one. */
function preFsArtifactPresence(db: Database, opp: OppRow): boolean {
  const s1 = latestSizingVersion(db, opp.id) !== null;
  const entry = buildSubjectMarketContext(db, opp.id) !== null; // S2-confirmed entry market (ADR-0181)
  const s3Scores = opp.attractiveness_score !== null || opp.synergy_score !== null;
  const gapRow = db.query("SELECT capability_gap_json FROM opportunity WHERE id = ?").get(opp.id) as
    | { capability_gap_json: string | null }
    | undefined;
  const s3Gaps = parseGapRegister(gapRow?.capability_gap_json ?? null).rows.length > 0;
  const s4 = getCurrentRouteDecision(opp.id, db) !== null;
  const s5 =
    (
      db.query("SELECT COUNT(*) c FROM greenfield_assessment WHERE opportunity_id = ?").get(opp.id) as unknown as {
        c: number;
      }
    ).c > 0;
  const bf =
    (
      db.query("SELECT COUNT(*) c FROM brownfield_target WHERE opportunity_id = ?").get(opp.id) as unknown as {
        c: number;
      }
    ).c > 0;
  return s1 || entry || s3Scores || s3Gaps || s4 || s5 || bf;
}

/** Figure provenance lines: version identity + data-confidence grade per
 * figure (supplement A). A grade is shown ONLY when the source table exposes
 * one — market_sizing_version.data_confidence_grade exists; the opportunity
 * S3 score columns carry no grade, so S3 rows are tagged proposal-only and
 * the absence of a grade is stated, never invented. */
function preFsProvenanceLines(db: Database, opp: OppRow, locale?: string | null): string[] {
  const lines: string[] = [];
  const v = latestSizingVersion(db, opp.id);
  if (v) {
    const grade = v.data_confidence_grade ?? gateText(locale, "pre_fs.grade_unrecorded");
    const hops = v.chain_hops != null ? gateText(locale, "pre_fs.hops", { hops: v.chain_hops }) : "";
    const basisText = translateStoredColumn(v.confidence_basis, isLocale(locale) ? locale : defaultLocale);
    const basis = basisText ? gateText(locale, "pre_fs.basis", { basis: basisText.slice(0, 80) }) : "";
    const derivedLabel = v.derived ? gateText(locale, "pre_fs.derived") : "";
    lines.push(
      gateText(locale, "pre_fs.s1_line", {
        versionNo: v.version_no,
        derived: derivedLabel,
        id: v.id,
        grade,
        hops,
        basis,
      }),
    );
  } else {
    lines.push(gateText(locale, "pre_fs.s1_unset_line", { label: gateText(locale, "pre_fs.s1_market_unset") }));
  }
  const entry = buildSubjectMarketContext(db, opp.id);
  lines.push(
    entry?.growthRate != null
      ? gateText(locale, "pre_fs.entry_line", { pct: formatPct(entry.growthRate) })
      : gateText(locale, "pre_fs.entry_unset_line", { label: gateText(locale, "pre_fs.entry_market_unset") }),
  );
  if (opp.attractiveness_score !== null || opp.synergy_score !== null) {
    lines.push(gateText(locale, "pre_fs.s3_line"));
  }
  return lines;
}

/** The track advisory as judgment evidence (supplement A, risk-officer):
 * one row per signal (label · leans · weight · note) with BOTH directions
 * visible, base rates and re-review triggers included; the advisory's own
 * recommendedTrack appears only as one labeled proposal line, matching the
 * flow.spec route-advisory comment ("산출물은 권고일 뿐이며 결정은 사람의
 * route_decision"). */
function preFsAdvisorySection(advisory: TrackAdvisory, locale?: string | null): string {
  const lines = advisory.signals.map((s) =>
    gateText(locale, "pre_fs.advisory_signal", { label: s.label, leans: s.leans, weight: s.weight, note: s.note }),
  );
  lines.push(
    advisory.baseRates.length > 0
      ? gateText(locale, "pre_fs.base_rates", {
          items: advisory.baseRates
            .map((b) =>
              gateText(locale, "pre_fs.base_rate_item", {
                track: b.track,
                decisions: b.decisions,
                go: b.with_entity_ic_go,
                killed:
                  b.killed_with_learning != null
                    ? gateText(locale, "pre_fs.killed", { count: b.killed_with_learning })
                    : "",
              }),
            )
            .join(" / "),
        })
      : gateText(locale, "pre_fs.base_rates_none"),
  );
  lines.push(
    advisory.reReviewTriggers.length > 0
      ? gateText(locale, "pre_fs.rereview", { triggers: advisory.reReviewTriggers.join(" / ") })
      : gateText(locale, "pre_fs.rereview_none"),
  );
  lines.push(gateText(locale, "pre_fs.track_recommendation", { track: advisory.recommendedTrack }));
  return lines.join("\n");
}

/**
 * The default brief for a pre_fs route-steering committee session (§8.2):
 * the ADR-0118 pre_fs manifest context plus the track advisory as evidence.
 * Returns undefined when the opportunity has NO artifacts at all — the
 * caller convenes without a brief (declared-input grounding, never a gate
 * condition; §8.11: flow.spec S4 entry criteria gate only on S3 완료).
 */
export function buildPreFsCommitteeBrief(
  db: Database,
  opportunityId: string,
  locale?: string | null,
): string | undefined {
  const opp = oppRow(db, opportunityId);
  if (!opp) return undefined;
  if (!preFsArtifactPresence(db, opp)) return undefined;
  const advisory = computeTrackAdvisory(db, opportunityId, locale);
  return [
    gateText(locale, "pre_fs.brief_scope", { scope: gateText(locale, "pre_fs.scope_line") }),
    "",
    gateText(locale, "pre_fs.brief_manifest"),
    buildGateContext(db, "opportunity", opportunityId, "pre_fs", locale),
    "",
    gateText(locale, "pre_fs.brief_provenance"),
    ...preFsProvenanceLines(db, opp, locale),
    "",
    gateText(locale, "pre_fs.brief_advisory"),
    preFsAdvisorySection(advisory, locale),
  ].join("\n");
}
