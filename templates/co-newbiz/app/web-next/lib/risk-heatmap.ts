// @version 1.1.0
/**
 * risk-heatmap — server-side aggregation of the S9 deal risk heatmap
 * (ADR-0122 #2). Until 2026-10-21 the grid was composed in the browser from
 * three list routes, so nothing server-side could attach a snapshot to the
 * IC package or the quarterly briefing, and covenant headroom (a listed input)
 * was missing. This module builds the same items from the same ledgers —
 * dd_finding, contract_coc, incentive — adds covenant headroom (cov:<key>),
 * applies the person's latest assessment per key (risk_assessment_ledger) and
 * returns a hash-stamped snapshot. Only real records are plotted; nothing is
 * invented when a ledger is empty.
 */
import { formatPct } from "./format.ts";
import { defaultLocale, isLocale, type Locale } from "../i18n/config.ts";
import { prose } from "./localization/prose.ts";
import { translateProseRef } from "./localization/server-prose.ts";
import { overlayDdFindingRow, overlayRiskAssessmentRow } from "./localization/s9-s12.ts";
import type { LocalizationMetadata } from "./localization/read.ts";
import { createHash } from "node:crypto";
import type { getDb } from "../../../db/client.ts";
import { covenantHeadroom, type CovenantHeadroomRow } from "./covenant-headroom.ts";
import { latestRiskAssessments, type RiskAssessmentRecord } from "./risk-assessment.ts";

type Db = ReturnType<typeof getDb>;
type Level = 1 | 2 | 3;
export type HeatmapSource = "dd" | "coc" | "inc" | "cov";
export type HeatmapSeverity = "high" | "mid" | "low";
/** dd_finding.category used for person-registered risk items (they plot as dd: items). */
export const RISK_REGISTER_CATEGORY = "리스크";

export interface HeatmapItem {
  key: string;
  source: HeatmapSource;
  label: string;
  /** dd_finding.category for dd items (e.g. "리스크" for person-registered risks); null otherwise. */
  category: string | null;
  likelihood: Level;
  impact: Level;
  severity: HeatmapSeverity;
  /** The record-derived defaults the person's assessment may have replaced. */
  auto: { likelihood: Level; impact: Level };
  assessed: boolean;
  assessed_by: string | null;
  assessed_at: string | null;
  mitigation: string | null;
  _localization?: LocalizationMetadata;
}

/** What each heatmap source has on record — the "what is there to assess" strip (2026-10-21 decider). */
export interface HeatmapSourceStatus {
  source: HeatmapSource;
  label: string;
  /** Rows on record in the source ledger. */
  recorded: number;
  /** Rows that reach the grid (e.g. only flagged contracts, only incentives with a clawback rule). */
  plotted: number;
  /** Where the person records this source (project sub-path). */
  href: string;
  /** Why nothing is plotted, when nothing is — null when the source is covered. */
  hint: string | null;
}

export interface RiskHeatmap {
  items: HeatmapItem[];
  /** grid[likelihood-1][impact-1] = item count. */
  grid: number[][];
  counts: Record<HeatmapSeverity, number>;
  sources: Record<HeatmapSource, number>;
  sources_status: HeatmapSourceStatus[];
  /** Latest person assessment time across items, null when none recorded. */
  assessed_at: string | null;
  covenant_status: "computed" | "insufficient_evidence";
  snapshot_hash: string;
}

/** Severity follows the effective likelihood × impact: ≥6 high, ≥3 mid, else low. */
export function severityOf(likelihood: Level, impact: Level): HeatmapSeverity {
  const score = likelihood * impact;
  return score >= 6 ? "high" : score >= 3 ? "mid" : "low";
}

/** Covenant headroom → default likelihood/impact (breached and tight covenants plot high). */
export function covenantDefaults(row: CovenantHeadroomRow): { likelihood: Level; impact: Level } {
  if (row.status === "breached") return { likelihood: 3, impact: 3 };
  if (row.status === "tight") return { likelihood: 3, impact: 2 };
  if (row.status === "ok") return { likelihood: 1, impact: 2 };
  return { likelihood: 2, impact: 2 };
}

function applyAssessment(
  base: Omit<
    HeatmapItem,
    "likelihood" | "impact" | "severity" | "assessed" | "assessed_by" | "assessed_at" | "mitigation" | "category"
  > & { category?: string | null },
  assessment: RiskAssessmentRecord | undefined,
): HeatmapItem {
  const likelihood = assessment?.likelihood ?? base.auto.likelihood;
  const impact = assessment?.impact ?? base.auto.impact;
  return {
    ...base,
    category: base.category ?? null,
    likelihood,
    impact,
    severity: severityOf(likelihood, impact),
    assessed: Boolean(assessment),
    assessed_by: assessment?.by ?? null,
    assessed_at: assessment?.at ?? null,
    mitigation: assessment?.mitigation ?? null,
  };
}

export function snapshotHash(items: HeatmapItem[]): string {
  const canonical = [...items]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map((i) => [i.key, i.likelihood, i.impact, i.mitigation ?? ""]);
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex").slice(0, 16);
}

export function buildRiskHeatmap(db: Db, projectId: string, locale?: string | null): RiskHeatmap {
  const loc = isLocale(locale) ? locale : defaultLocale;
  const t = (suffix: string, params: Record<string, string | number | boolean> = {}): string =>
    translateProseRef(prose(`payload.risk_heatmap.${suffix}`, params), loc);
  const assessments = latestRiskAssessments(db, projectId);
  const items: HeatmapItem[] = [];

  const findings = db
    .query(
      `SELECT id, category, description, value_impact, content_locale FROM dd_finding
       WHERE project_id = ? AND target_id IS NULL ORDER BY created_at DESC, id`,
    )
    .all(projectId) as Array<{
    id: string;
    category: string;
    description: string;
    value_impact: number | null;
    content_locale?: string | null;
  }>;
  for (const f of findings) {
    const overlaid = overlayDdFindingRow(db, f, loc);
    const description = typeof overlaid.description === "string" ? overlaid.description : f.description;
    const negative = f.value_impact != null && f.value_impact < 0;
    const key = `dd:${f.id}`;
    const prefix = f.category === RISK_REGISTER_CATEGORY ? t("prefix_risk") : t("prefix_dd");
    items.push(
      applyAssessment(
        {
          key,
          source: "dd",
          category: f.category,
          label: t("label_dd", { prefix, desc: description.slice(0, 24) }),
          auto: { likelihood: 2, impact: negative ? 3 : 2 },
        },
        assessments[key],
      ),
    );
  }

  const contracts = db
    .query(
      `SELECT id, counterparty, concentration_pct, est_exit_loss FROM contract_coc
       WHERE project_id = ? ORDER BY concentration_pct DESC, id`,
    )
    .all(projectId) as Array<{
    id: string;
    counterparty: string;
    concentration_pct: number | null;
    est_exit_loss: number | null;
  }>;
  let cocPlotted = 0;
  for (const c of contracts) {
    const flagged = c.concentration_pct != null && c.concentration_pct >= 30;
    if (!flagged && !c.est_exit_loss) continue;
    cocPlotted += 1;
    const key = `coc:${c.id}`;
    const label = t("label_customer_concentration", {
      counterparty: c.counterparty,
      pct:
        c.concentration_pct != null
          ? t("label_customer_concentration_pct", { pct: formatPct(c.concentration_pct, { unit: "percent" }) })
          : "",
    });
    items.push(
      applyAssessment(
        { key, source: "coc", label, auto: { likelihood: 2, impact: flagged ? 3 : 2 } },
        assessments[key],
      ),
    );
  }

  const incentives = db
    .query("SELECT id, program_name, clawback_rule FROM incentive WHERE project_id = ? ORDER BY rowid")
    .all(projectId) as Array<{ id: string; program_name: string | null; clawback_rule: string | null }>;
  let incPlotted = 0;
  for (const i of incentives) {
    if (!i.clawback_rule) continue;
    incPlotted += 1;
    const key = `inc:${i.id}`;
    items.push(
      applyAssessment(
        {
          key,
          source: "inc",
          label: t("label_clawback", { program: i.program_name ?? t("program_placeholder") }),
          auto: { likelihood: 2, impact: 2 },
        },
        assessments[key],
      ),
    );
  }

  const headroom = covenantHeadroom(db, projectId);
  for (const cov of headroom.covenants) {
    const key = `cov:${cov.covenant_key}`;
    const pct = cov.min_headroom_pct != null ? t("covenant_headroom", { pct: formatPct(cov.min_headroom_pct) }) : "";
    const label = t("label_covenant", {
      key: cov.covenant_key,
      breached: cov.status === "breached" ? t("covenant_breached") : "",
      pct: cov.status === "breached" ? "" : pct,
    });
    items.push(applyAssessment({ key, source: "cov", label, auto: covenantDefaults(cov) }, assessments[key]));
  }
  const debtCount = (
    db.query("SELECT COUNT(*) AS c FROM debt_instrument WHERE project_id = ?").get(projectId) as { c: number }
  ).c;

  // Overlay person-recorded mitigation text from localized_content (the
  // ledger row id is the manifest entity id; the latest row per item key wins).
  const latestLedgerId = new Map<string, string>();
  for (const row of db
    .query("SELECT id, item_key FROM risk_assessment_ledger WHERE project_id = ? ORDER BY recorded_at ASC, id ASC")
    .all(projectId) as Array<{ id: string; item_key: string }>) {
    latestLedgerId.set(row.item_key, row.id);
  }
  for (const it of items) {
    const ledgerId = latestLedgerId.get(it.key);
    if (!ledgerId || !it.mitigation) continue;
    const overlaid = overlayRiskAssessmentRow(
      db,
      {
        id: ledgerId,
        item_key: it.key,
        mitigation: it.mitigation,
        likelihood: it.likelihood,
        impact: it.impact,
        recorded_by: it.assessed_by,
        recorded_at: it.assessed_at,
      },
      loc as Locale,
    );
    if (typeof overlaid.mitigation === "string") it.mitigation = overlaid.mitigation;
    if (overlaid._localization) it._localization = overlaid._localization;
  }

  const sources_status: HeatmapSourceStatus[] = [
    {
      source: "dd",
      label: t("source_dd_label"),
      recorded: findings.length,
      plotted: findings.length,
      href: "/dd",
      hint: findings.length === 0 ? t("source_dd_hint") : null,
    },
    {
      source: "coc",
      label: t("source_coc_label"),
      recorded: contracts.length,
      plotted: cocPlotted,
      href: "/customer-coc",
      hint:
        contracts.length === 0 ? t("source_coc_hint_none") : cocPlotted === 0 ? t("source_coc_hint_unplotted") : null,
    },
    {
      source: "inc",
      label: t("source_inc_label"),
      recorded: incentives.length,
      plotted: incPlotted,
      href: "/incentives",
      hint:
        incentives.length === 0 ? t("source_inc_hint_none") : incPlotted === 0 ? t("source_inc_hint_unplotted") : null,
    },
    {
      source: "cov",
      label: t("source_cov_label"),
      recorded: debtCount,
      plotted: headroom.covenants.length,
      href: "/debt",
      hint:
        debtCount === 0
          ? t("source_cov_hint_none")
          : headroom.status === "insufficient_evidence"
            ? (headroom.message ?? t("source_cov_hint_insufficient"))
            : null,
    },
  ];

  const grid = [0, 1, 2].map(() => [0, 0, 0]);
  const counts: Record<HeatmapSeverity, number> = { high: 0, mid: 0, low: 0 };
  const sources: Record<HeatmapSource, number> = { dd: 0, coc: 0, inc: 0, cov: 0 };
  let assessedAt: string | null = null;
  for (const it of items) {
    grid[it.likelihood - 1][it.impact - 1] += 1;
    counts[it.severity] += 1;
    sources[it.source] += 1;
    if (it.assessed_at && (!assessedAt || it.assessed_at > assessedAt)) assessedAt = it.assessed_at;
  }
  return {
    items,
    grid,
    counts,
    sources,
    sources_status,
    assessed_at: assessedAt,
    covenant_status: headroom.status,
    snapshot_hash: snapshotHash(items),
  };
}

/** The compact form attached to the IC package and the monitoring brief. */
export function heatmapSnapshot(heatmap: RiskHeatmap, topN = 10) {
  const order: Record<HeatmapSeverity, number> = { high: 0, mid: 1, low: 2 };
  const top = [...heatmap.items]
    .sort(
      (a, b) =>
        order[a.severity] - order[b.severity] ||
        b.likelihood * b.impact - a.likelihood * a.impact ||
        a.key.localeCompare(b.key),
    )
    .slice(0, topN)
    .map((i) => ({
      key: i.key,
      label: i.label,
      likelihood: i.likelihood,
      impact: i.impact,
      severity: i.severity,
      assessed: i.assessed,
      mitigation: i.mitigation,
      ...(i._localization ? { _localization: i._localization } : {}),
    }));
  return {
    total: heatmap.items.length,
    counts: heatmap.counts,
    sources: heatmap.sources,
    grid: heatmap.grid,
    top,
    assessed_at: heatmap.assessed_at,
    covenant_status: heatmap.covenant_status,
    snapshot_hash: heatmap.snapshot_hash,
  };
}
