// Track advisory (ADR-0104) — deterministic greenfield-vs-brownfield
// recommendation from data that already exists at S4 decision time, with a
// per-signal rationale trail so the human decision (boundary #2) is grounded,
// not replaced. Also surfaces base rates from past route decisions (B2) and
// re-review triggers (B3).
import type { Database } from "bun:sqlite";
import { gapCautions, parseGapRegister, summarizeGap } from "./capability-gap.ts";
import { formatPct } from "./format.ts";
import { buildSubjectMarketContext } from "./entry-market-context.ts";
import { resolveS1Reference } from "./s1-reference.ts";
import { defaultLocale, isLocale } from "../i18n/config.ts";
import { prose } from "./localization/prose.ts";
import { translateProseRef } from "./localization/server-prose.ts";

export interface AdvisorySignal {
  key: string;
  label: string;
  /** Which track this signal pushes toward. */
  leans: "greenfield" | "brownfield" | "neutral";
  weight: number; // 1 (weak) .. 3 (strong)
  note: string;
}

export interface TrackAdvisory {
  recommendedTrack: "greenfield" | "brownfield" | "neutral";
  greenfieldScore: number; // 0-100
  brownfieldScore: number; // 0-100
  signals: AdvisorySignal[];
  baseRates: { track: string; decisions: number; with_entity_ic_go: number; killed_with_learning?: number }[];
  reReviewTriggers: string[];
}

export function computeTrackAdvisory(db: Database, opportunityId: string, locale?: string | null): TrackAdvisory {
  const loc = isLocale(locale) ? locale : defaultLocale;
  const t = (suffix: string, params: Record<string, string | number | boolean> = {}): string =>
    translateProseRef(prose(`payload.s4.advisory.${suffix}`, params), loc);
  const signals: AdvisorySignal[] = [];

  // 1) Market signal — S1 CAGR. High growth + high uncertainty favors asset-
  // light entry (greenfield / internal venture); mature markets favor buying
  // an established position (brownfield).
  // flow.spec v2.4.0 — the same payload also feeds the competitive-structure
  // signal (1b) so a second S1 query is never needed.
  let s1HasAnalysis = false;
  let s1HasCompetitive = false;
  // Design 2026-12-15 D-1/D-2: the S4 advisory reads the opportunity's
  // canonical S1 pin through the shared resolver (no industry-latest query).
  const ref = resolveS1Reference(db, opportunityId, { purpose: "industry_market" });
  const market =
    ref.version_id && ref.payload
      ? { name_ko: ref.industry_name ?? ref.industry_id ?? "", payload: ref.payload }
      : undefined;
  if (market) {
    s1HasAnalysis = true;
    try {
      const m =
        (
          JSON.parse(market.payload) as {
            matrix?: {
              consistency?: {
                bottomUpCagr?: number;
                bottomUpCagrBasis?: "single" | "last_leg";
                bottomUpCagrBreakPeriod?: string;
              };
              competitive?: { structure?: string; players?: Array<{ tier?: string }> };
            };
          }
        ).matrix ?? {};
      // ADR-0181 slice 5 — the S4 growth signal reads the S2-CONFIRMED ENTRY
      // MARKET growth when set (the subject market of S3~S12), falling back
      // to the S1 whole-market CAGR. UNITS: bottomUpCagr is stored ×100
      // (percent), the entry-market growth_rate is a RATIO (0..1) — the seam
      // converts at exactly one place (percent = ratio × 100).
      const entryCtx = buildSubjectMarketContext(db, opportunityId);
      const entryGrowthPercent = entryCtx?.growthRate != null ? entryCtx.growthRate * 100 : null;
      const cagr = entryGrowthPercent ?? m.consistency?.bottomUpCagr ?? null;
      // A reversed stored composite is one leg of a broken path — the label names the break
      // so the printed "시장 성장률 14.4%" can never read as the whole-period rate (§3.4.2).
      // biome-ignore format: keep the basis label on one line — i18n-lint counts Korean lines
      const cagrBasis =
        entryGrowthPercent != null
          ? t("cagr_basis_entry")
          : m.consistency?.bottomUpCagrBasis === "last_leg"
            ? t("cagr_basis_s1_last_leg", { period: m.consistency.bottomUpCagrBreakPeriod ?? "?" })
            : t("cagr_basis_s1");
      if (cagr !== null) {
        const high = cagr >= 15;
        signals.push({
          key: "market_growth",
          label: t("label_market_growth", { rate: formatPct(cagr, { unit: "percent" }), basis: cagrBasis }),
          leans: high ? "greenfield" : "brownfield",
          weight: high ? 3 : 2,
          note: high ? t("note_high_growth") : t("note_mature"),
        });
      }
      // 1b) Competitive structure (v2.4.0) — concentrated markets favor
      // combining with an existing position (brownfield); fragmented markets
      // vote NOTHING so market growth alone cannot drag the recommendation
      // toward building. No competitive record → neutral info signal.
      const comp = m.competitive;
      if (comp?.structure) {
        s1HasCompetitive = true;
        const players = comp.players ?? [];
        const leaders = players.filter((p) => p.tier === "leader").length;
        const fragmented = /분산|파편화|경쟁이 치열/.test(comp.structure);
        // The recorded structure text outranks the leader-ratio heuristic: a
        // structure that says "분산" must not be read as concentrated just
        // because one of two listed players is tiered "leader" (user-manual W1-07).
        const concentrated =
          /독점|과점|독과점|寡占/.test(comp.structure) ||
          (!fragmented && players.length >= 2 && leaders / players.length >= 0.5);
        if (concentrated) {
          signals.push({
            key: "competitive_structure",
            label: t("label_competitive_concentrated", { players: players.length }),
            leans: "brownfield",
            weight: 2,
            note: t("note_competitive_concentrated"),
          });
        } else if (fragmented) {
          signals.push({
            key: "competitive_structure",
            label: t("label_competitive_fragmented"),
            leans: "neutral",
            weight: 1,
            note: t("note_competitive_fragmented"),
          });
        } else {
          signals.push({
            key: "competitive_structure",
            label: t("label_competitive_recorded"),
            leans: "neutral",
            weight: 1,
            note: t("note_competitive_recorded"),
          });
        }
      }
    } catch {
      /* malformed matrix — skip signal */
    }
  } else {
    signals.push({
      key: "market_growth",
      label: t("label_no_s1"),
      leans: "neutral",
      weight: 1,
      note: t("note_no_s1"),
    });
  }

  // 2) Synergy signal — opportunity synergy score (S3). The pipeline records a
  // RECOMMENDATION (ADR-0090); only a human-confirmed score (migration 0099)
  // votes on the track — an unconfirmed recommendation stays a neutral info
  // signal so an LLM draft never carries gate evidence on its own (경계 #2).
  const opp = db
    .query(
      "SELECT attractiveness_score, synergy_score, synergy_score_confirmed_at, capability_gap_json FROM opportunity WHERE id = ?",
    )
    .get(opportunityId) as
    | {
        attractiveness_score: number | null;
        synergy_score: number | null;
        synergy_score_confirmed_at: string | null;
        capability_gap_json: string | null;
      }
    | undefined;
  if (opp?.synergy_score !== null && opp?.synergy_score !== undefined) {
    const confirmed = opp.synergy_score_confirmed_at !== null;
    const strong = opp.synergy_score >= 60;
    signals.push({
      key: "synergy",
      label: confirmed
        ? t("label_synergy_confirmed", { score: opp.synergy_score })
        : t("label_synergy_unconfirmed", { score: opp.synergy_score }),
      leans: confirmed && strong ? "brownfield" : "neutral",
      weight: confirmed ? 2 : 1,
      note: !confirmed ? t("note_synergy_unconfirmed") : strong ? t("note_synergy_strong") : t("note_synergy_weak"),
    });
  }

  // 3) Capability coverage signal (flow.spec v2.4.0) — S3 역량 갭 레지스터.
  // The "held" side is group/affiliate profiles only (internal standalone
  // assessment is a documented follow-up). High coverage leaves room to build
  // (greenfield); low coverage favors combining with a holder (brownfield);
  // middle coverage votes nothing. No register → neutral info signal.
  if (opp) {
    const gapReg = parseGapRegister(opp.capability_gap_json);
    if (gapReg.rows.length > 0) {
      const s = summarizeGap(gapReg.rows);
      const basis = t("capability_basis");
      if (s.coveragePct !== null) {
        if (s.coveragePct >= 70) {
          signals.push({
            key: "capability_coverage",
            label: t("label_capability_coverage", {
              rate: formatPct(s.coveragePct, { unit: "percent" }),
              evaluated: s.evaluated,
              total: s.total,
            }),
            leans: "greenfield",
            weight: 2,
            note: t("note_capability_high", { basis }),
          });
        } else if (s.coveragePct <= 40) {
          signals.push({
            key: "capability_coverage",
            label: t("label_capability_coverage", {
              rate: formatPct(s.coveragePct, { unit: "percent" }),
              evaluated: s.evaluated,
              total: s.total,
            }),
            leans: "brownfield",
            weight: 2,
            note: t("note_capability_low", { basis }),
          });
        } else {
          signals.push({
            key: "capability_coverage",
            label: t("label_capability_coverage", {
              rate: formatPct(s.coveragePct, { unit: "percent" }),
              evaluated: s.evaluated,
              total: s.total,
            }),
            leans: "neutral",
            weight: 1,
            note: t("note_capability_mid", { basis }),
          });
        }
      } else {
        signals.push({
          key: "capability_coverage",
          label: t("label_capability_unevaluated", { total: s.total }),
          leans: "neutral",
          weight: 1,
          note: t("note_capability_unevaluated"),
        });
      }
      // ADR-0172 §6: caution only — a 필수 capability that is 부분 보유/미보유 is named, the vote is unchanged.
      const largeGaps = gapReg.rows
        .filter((r) => gapCautions(r).some((c) => c.key === "large_gap"))
        .map((r) => r.capability);
      if (largeGaps.length > 0) {
        const last = signals[signals.length - 1];
        last.note += t("note_large_gaps", {
          names: largeGaps.slice(0, 3).join(", "),
          more: largeGaps.length > 3 ? t("more") : "",
        });
      }
    } else {
      signals.push({
        key: "capability_coverage",
        label: t("label_capability_missing"),
        leans: "neutral",
        weight: 1,
        note: t("note_capability_missing"),
      });
    }
  }

  // Aggregate: weighted votes → share per track.
  let gf = 0,
    bf = 0;
  for (const s of signals) {
    if (s.leans === "greenfield") gf += s.weight;
    else if (s.leans === "brownfield") bf += s.weight;
  }
  const total = gf + bf;
  const greenfieldScore = total ? Math.round((gf / total) * 100) : 0;
  const brownfieldScore = total ? 100 - greenfieldScore : 0;
  const recommendedTrack: TrackAdvisory["recommendedTrack"] =
    total === 0 ? "neutral" : greenfieldScore >= 60 ? "greenfield" : brownfieldScore >= 60 ? "brownfield" : "neutral";

  // Base rates (B2) — past decisions by track and whether entity_ic went.
  const baseRateRows = db
    .query(
      `SELECT rd.track, COUNT(*) decisions,
              SUM(CASE WHEN EXISTS (
                SELECT 1 FROM gate_decision g
                WHERE g.entity_id = rd.opportunity_id AND g.gate = 'entity_ic' AND g.decision = 'go'
              ) THEN 1 ELSE 0 END) AS with_entity_ic_go
       FROM route_decision rd GROUP BY rd.track`,
    )
    .all() as Array<{ track: string; decisions: number; with_entity_ic_go: number }>;
  // ADR-0150 criterion 6 — kills with captured learning feed the S1/S2 base rates
  // (display-only corpus signal; the base-rate judgement itself stays with risk-officer).
  const killRows = db
    .query(
      `SELECT p.track, COUNT(DISTINCT p.id) AS n FROM md_project p
       WHERE EXISTS (SELECT 1 FROM venture_transition_decision v WHERE v.project_id = p.id AND v.decision = 'kill_with_learning_captured')
       GROUP BY p.track`,
    )
    .all() as Array<{ track: string | null; n: number }>;
  const baseRates = baseRateRows.map((r) => ({
    ...r,
    killed_with_learning: killRows.find((k) => k.track === r.track)?.n ?? 0,
  }));

  // Re-review triggers (B3).
  const reReviewTriggers: string[] = [];
  if (s1HasAnalysis && !s1HasCompetitive) {
    reReviewTriggers.push(t("rereview_no_competitive"));
  }
  if (recommendedTrack === "greenfield") {
    const gfOk = db
      .query("SELECT COUNT(*) c FROM greenfield_assessment WHERE opportunity_id = ?")
      .get(opportunityId) as unknown as { c: number };
    if (gfOk.c === 0) reReviewTriggers.push(t("rereview_no_s5"));
  }

  return { recommendedTrack, greenfieldScore, brownfieldScore, signals, baseRates, reReviewTriggers };
}
