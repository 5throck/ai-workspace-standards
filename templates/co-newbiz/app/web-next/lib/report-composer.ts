// report-composer.ts — deterministic IC-report draft builder (ADR-0116
// Phase 6; approved mockup 2026-09-11-reports-composer-ui-mockup_ko.html).
// Assembles the same data surface as the IC package route (adopted business
// case + dual-variant comparison, DD summary, RAG proposal, deal structure,
// gate history) plus the pipeline briefing pack, into Markdown the composer
// textarea prefills. Deterministic only — the draft is PROPOSAL text; the
// human edits and owns what gets saved.
import type { Database } from "bun:sqlite";
import { formatInteger, formatPct } from "./format.ts";
import { findAdoptedCase, listBusinessCases, type BusinessCaseView, type StaleReason } from "./business-case.ts";
import { ddCompletionSummary } from "./dd-checklist-tailor.ts";
import { latestGateDecisions, type GateId } from "./process-flow.ts";
import { buildBriefingPack } from "./briefing-pack.ts";
import { getHypotheses } from "../../../db/repositories/deal-structure-hypothesis.repository.ts";
import { financingTotals } from "../../../db/repositories/financing-plan.repository.ts";
import { financingCertainty } from "../../../db/repositories/financing-plan.repository.ts";
import { buildRiskHeatmap, heatmapSnapshot } from "./risk-heatmap.ts";
import { covenantHeadroom } from "./covenant-headroom.ts";
import { milestoneSummary } from "./milestones.ts";
import { icReviewStepsView } from "./ic-review-steps.ts";
import { defaultLocale, isLocale } from "../i18n/config.ts";
import { prose } from "./localization/prose.ts";
import { translateProseRef } from "./localization/server-prose.ts";

export interface ComposedReport {
  title: string;
  markdown: string;
  sections: string[];
  /** ADR-0206: why the adopted case / selected target is stale (null = current). While stale the report carries no adopted-case figures. */
  stale: StaleReason | null;
}

export function composeProjectReport(
  db: Database,
  projectId: string,
  projectNo: string,
  projectName: string,
  locale?: string | null,
): ComposedReport {
  const loc = isLocale(locale) ? locale : defaultLocale;
  // Numbers/percentages follow the compose locale's Intl tag (design §11.4).
  const pct = (v: number | null | undefined): string => (typeof v === "number" ? formatPct(v, { locale: loc }) : "—");
  const num = (v: number | null | undefined): string =>
    typeof v === "number" ? formatInteger(Math.round(v), loc) : "—";
  const t = (suffix: string, params: Record<string, string | number | boolean> = {}): string =>
    translateProseRef(prose(`payload.report.${suffix}`, params), loc);
  const section = (key: string): string => t(`sections.${key}`);
  const variantLabel = (variant: string | null | undefined): string =>
    variant === "historical" ? t("variant_historical") : t("variant_market");
  const sections: string[] = [];
  const lines: string[] = [];

  // ── Adopted business case + dual-variant comparison (ADR-0117) ──
  const list = listBusinessCases(projectId);
  const { cases, adoption, staleness } = list;
  // ADR-0206: a stale adoption (target left the Short List / differs from the selection) is reported, never quoted.
  const adoptionStale = staleness.adoption;
  const adopted = adoptionStale ? null : findAdoptedCase(list);
  const simOf = (c: BusinessCaseView, p: string) => c.simulations.find((x) => x.percentile === p);
  lines.push(`# ${t("title", { projectName })}`);
  lines.push("");
  lines.push(t("meta", { projectNo, date: new Date().toISOString().slice(0, 10) }));
  lines.push("");

  sections.push(section("summary"));
  lines.push(`## 1. ${section("summary")}`);
  lines.push("");
  if (adopted) {
    const p50 = simOf(adopted, "p50");
    const p05 = simOf(adopted, "p05");
    lines.push(
      t("adopted_case", {
        name: adopted.name,
        archived: adopted.archived_at ? t("archived") : "",
        variant: variantLabel(adopted.variant),
        adoptedBy: adoption?.adoptedBy ?? "—",
        adoptedAt: adoption?.adoptedAt ? t("adopted_at", { date: adoption.adoptedAt.slice(0, 10) }) : "",
      }),
    );
    lines.push(
      t("npv_line", {
        p05: num(p05?.npv_krw_m),
        p50: num(p50?.npv_krw_m),
        p95: num(simOf(adopted, "p95")?.npv_krw_m),
        irr: pct(p50?.irr ?? null),
      }),
    );
    // Sibling-variant comparison — how much the growth assumption alone moves p50.
    // Same scenario of the SAME target only (ADR-0206: never crosses target_id).
    const sibling = cases.find(
      (c) => c.scenario === adopted.scenario && c.id !== adopted.id && c.target_id === adopted.target_id,
    );
    if (sibling) {
      const sP50 = simOf(sibling, "p50")?.npv_krw_m ?? null;
      const aP50 = p50?.npv_krw_m ?? null;
      if (sP50 !== null && aP50 !== null && aP50 !== 0) {
        const diff = aP50 - sP50;
        lines.push(
          t("perspective_compare", {
            variant: variantLabel(sibling.variant),
            siblingP50: num(sP50),
            diff: `${diff >= 0 ? "+" : ""}${num(diff)}`,
            pct: formatPct(diff / Math.abs(aP50), { locale: loc }),
          }),
        );
      }
    } else {
      // No target company (Green Field) means no past-based variant by design — do not ask for DART sync.
      lines.push(adopted.target_id === null ? t("perspective_single_market") : t("perspective_no_historical"));
    }
  } else {
    lines.push(adoptionStale ? t("adoption_stale") : t("no_adopted_case"));
  }
  lines.push("");

  sections.push(section("business_case"));
  lines.push(t("heading_business_case"));
  lines.push("");
  if (adopted) {
    for (const l of adopted.lines) {
      lines.push(
        t("line_amount", {
          category: l.category,
          name: l.name,
          amount: num(l.annual_amount_krw_m),
          startYear: l.start_year,
          growth: l.growth_rate ? t("growth", { pct: formatPct(l.growth_rate, { locale: loc }) }) : "",
        }),
      );
    }
    const note = parseNote(simOf(adopted, "p50")?.note);
    if (Object.keys(note).length > 0) {
      lines.push("");
      lines.push(
        t("note_line", {
          seed: note.seed ?? "—",
          iterations: note.iterations ?? "—",
          wacc: note.wacc ?? "—",
          waccSource: note.wacc_source ?? "—",
          waccScope: note.wacc_scope === "target" ? t("target_scope_suffix") : "",
          growth: note.growth ?? "—",
          growthSource: note.growth_source ?? "—",
          sigma: note.sigma ?? "—",
          sigmaSource: note.sigma_source ?? "—",
        }),
      );
    }
  } else {
    lines.push(adoptionStale ? t("detail_stale") : t("detail_none"));
  }
  lines.push("");

  sections.push(section("dd"));
  const dd = ddCompletionSummary(projectId);
  lines.push(t("heading_dd"));
  lines.push("");
  lines.push(
    t("dd_status", {
      status: dd.pending === 0 && dd.unassessed === 0 && dd.mandatoryUnmet === 0 ? t("complete") : t("incomplete"),
    }),
  );
  lines.push("");

  sections.push(section("rag"));
  lines.push(t("heading_rag"));
  lines.push("");
  const ragRows = db
    .query(
      `SELECT dimension, grade, rationale FROM (
         SELECT dimension, grade, rationale,
                ROW_NUMBER() OVER (PARTITION BY dimension ORDER BY assessed_at DESC, id DESC) AS rn
         FROM rag_assessment WHERE project_id = ?
       ) WHERE rn = 1`,
    )
    .all(projectId) as Array<{ dimension: string; grade: string; rationale: string }>;
  if (ragRows.length === 0) {
    lines.push(t("no_rag"));
  } else {
    for (const r of ragRows) lines.push(`- ${r.dimension}: ${r.grade} — ${r.rationale}`);
  }
  lines.push("");

  sections.push(section("structure"));
  lines.push(t("heading_structure"));
  lines.push("");
  try {
    const hyps = getHypotheses(projectId, db as unknown as Parameters<typeof getHypotheses>[1]);
    const latest = hyps[hyps.length - 1];
    if (latest) {
      lines.push(
        t("asset_stock", {
          asset: String(latest.asset_or_stock),
          stake: String(latest.stake_type),
          vehicle: String(latest.vehicle),
        }),
      );
    } else {
      lines.push(t("no_hypothesis"));
    }
    const totals = financingTotals(projectId, db as unknown as Parameters<typeof financingTotals>[1]);
    lines.push(
      t("financing_line", {
        sources: num(totals.sources),
        uses: num(totals.uses),
        balanced: totals.sources === totals.uses ? t("balanced_ok") : t("balanced_mismatch"),
      }),
    );
  } catch {
    lines.push(t("no_structure_data"));
  }
  lines.push("");

  sections.push(section("history"));
  // ADR-0186 D6: the history prints what was RECORDED, labelled when an IC GO still awaits its countersign.
  const gates = latestGateDecisions("project", projectId, { raw: true });
  lines.push(t("heading_history"));
  lines.push("");
  const gateEntries = [...gates.entries()] as Array<
    [GateId, { decision: string; rationale: string; awaitingCountersign: boolean }]
  >;
  if (gateEntries.length === 0) {
    lines.push(t("no_decisions"));
  } else {
    for (const [gate, v] of gateEntries)
      lines.push(`- ${gate}: ${v.decision}${v.awaitingCountersign ? " (awaiting countersign)" : ""} — ${v.rationale}`);
  }
  lines.push("");

  // Pipeline snapshot — blockers the reviewer must clear (same briefing the
  // pause notifications attach, per ADR-0104 E1).
  lines.push(t("heading_snapshot"));
  lines.push("");
  lines.push(buildBriefingPack(db, { type: "project", id: projectId }, loc));
  lines.push("");

  // 2026-10-21 (decider: 보고서가 전체 진행결과를 구체적으로 담을 것) — S9~S12의
  // 실제 판정·수치를 섹션 8~11로 추가한다. 모두 기존 원장의 계산값이며, 근거 없는
  // 숫자는 만들지 않는다.
  sections.push(section("risk"));
  lines.push(t("heading_risk"));
  lines.push("");
  try {
    const heat = heatmapSnapshot(buildRiskHeatmap(db, projectId, loc), 5);
    if (heat.total === 0) {
      lines.push(t("no_risks"));
    } else {
      lines.push(
        t("risk_count", {
          total: heat.total,
          high: heat.counts.high,
          mid: heat.counts.mid,
          low: heat.counts.low,
          hash: heat.snapshot_hash,
        }),
      );
      for (const item of heat.top)
        lines.push(
          t("risk_item", {
            severity: item.severity,
            label: item.label,
            likelihood: item.likelihood,
            impact: item.impact,
            assessed: item.assessed ? t("assessed_suffix") : "",
            mitigation: item.mitigation ? t("mitigation_suffix", { mitigation: item.mitigation }) : "",
          }),
        );
    }
  } catch {
    lines.push(t("risk_failed"));
  }
  lines.push("");

  sections.push(section("funds"));
  lines.push(t("heading_funds"));
  lines.push("");
  try {
    const certainty = financingCertainty(projectId, db as unknown as Parameters<typeof financingCertainty>[1]);
    lines.push(
      t("certainty_line", {
        sourceLines: certainty.source_lines,
        evidencedLines: certainty.evidenced_lines,
        unevidencedLines: certainty.unevidenced_lines,
        unevidencedAmount: certainty.unevidenced_amount_krw_m,
      }),
    );
    const cov = covenantHeadroom(db as unknown as Parameters<typeof covenantHeadroom>[0], projectId);
    if (cov.status === "computed") {
      for (const c of cov.covenants)
        lines.push(
          t("covenant_line", {
            key: c.covenant_key,
            status: c.status,
            headroom:
              c.min_headroom_pct != null
                ? t("covenant_headroom", { pct: formatPct(c.min_headroom_pct, { locale: loc }) })
                : "",
          }),
        );
    } else {
      lines.push(
        cov.reason === "no_debt" ? t("covenant_no_debt") : t("covenant_unavailable", { message: cov.message ?? "" }),
      );
    }
  } catch {
    lines.push(t("no_funds_data"));
  }
  lines.push("");

  sections.push(section("permits"));
  lines.push(t("heading_permits"));
  lines.push("");
  try {
    const permits = db
      .query("SELECT name, status FROM permit WHERE project_id = ? ORDER BY rowid")
      .all(projectId) as Array<{ name: string; status: string }>;
    const certs = db
      .query("SELECT name, status FROM certification WHERE project_id = ? ORDER BY rowid")
      .all(projectId) as Array<{ name: string; status: string }>;
    if (permits.length === 0 && certs.length === 0) lines.push(t("no_permits_certs"));
    for (const p of permits) lines.push(t("permit_line", { name: p.name, status: p.status }));
    for (const c of certs) lines.push(t("cert_line", { name: c.name, status: c.status }));
  } catch {
    lines.push(t("no_permit_data"));
  }
  lines.push("");

  sections.push(section("milestones"));
  lines.push(t("heading_milestones"));
  lines.push("");
  try {
    const ms = milestoneSummary(db, projectId);
    if (ms.total === 0) lines.push(t("no_milestones"));
    else
      lines.push(t("milestone_summary", { total: ms.total, overdue: ms.overdue, dueSoon: ms.due_soon, done: ms.done }));
  } catch {
    lines.push(t("no_milestone_data"));
  }
  lines.push("");

  sections.push(section("steps"));
  lines.push(t("heading_steps"));
  lines.push("");
  try {
    const steps = icReviewStepsView(db, projectId, loc).entity;
    for (const s of steps) lines.push(`- step ${s.id} ${s.title}: ${s.status}`);
  } catch {
    lines.push(t("steps_failed"));
  }
  lines.push("");

  const markdown = lines.join("\n");
  return {
    title: t("title", { projectName }),
    markdown,
    sections,
    stale: staleness.adoption ?? staleness.selection,
  };
}

function parseNote(note: string | null | undefined): Record<string, string> {
  if (!note) return {};
  const out: Record<string, string> = {};
  for (const part of note.split("; ")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i)] = part.slice(i + 1);
  }
  return out;
}
