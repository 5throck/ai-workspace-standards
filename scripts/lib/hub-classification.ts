// @version 1.0.0
// v1.0.0 (2026-12-23, design docs/designs/2026-12-23-co-newbiz-variant-template-design.md §10.1):
// moved out of l3-to-variant-pipeline.ts (hub design §6.1) because both converters need it.
// @l2-propagate: false
/** Pure classification of promoted skills and agents against the hub_topology registry. */

// ============================================================================
// HUB-TOPOLOGY ASSET CLASSIFICATION (v1.22.0 — design §6.1, Phase 1.5)
// ============================================================================

export type HubAssetKind = "skill" | "agent";

/**
 * One classification verdict for one L3-carried asset the pipeline would copy
 * into the promoted template (design §6.1):
 * - copy: sanctioned (own-hub promotion, common-contract stock, registered
 *   escalation-category content) — copied as today;
 * - copy-unregistered: no hub_topology row — copied as today PLUS a
 *   classification-report line to the PM agenda (never silent);
 * - skip: hub-doctrine canonical to ANOTHER variant — NOT copied; the report
 *   flags the consume declaration the operator/PM must apply via variant.json
 *   (declare-first: the pipeline never edits registry rows);
 * - refuse: variant-identity owned by another variant — identity assets are
 *   never absorbed; the run fails.
 */
export type HubClassification =
  | { action: "copy"; asset: string; kind: HubAssetKind }
  | { action: "copy-unregistered"; asset: string; kind: HubAssetKind }
  | {
      action: "skip";
      asset: string;
      kind: HubAssetKind;
      domain: string;
      hubVariant: string;
      /** Registry entry version = the minimum_version the consume declaration must declare. */
      minimumVersion: string;
      /** True when the target variant is ALREADY a declared consumer (entry.consumers[]). */
      declaredConsumer: boolean;
    }
  | { action: "refuse"; asset: string; kind: HubAssetKind; hubVariant: string };

export interface ClassifyAssetsArgs {
  /** Assets the pipeline would copy: L3-carried skills + agent-roster names. */
  assets: Array<{ name: string; kind: HubAssetKind }>;
  /** hub_topology.entries rows (unknown[] straight from the registry). */
  entries: unknown[];
  /** Target variant name of this promotion run (e.g. 'co-e2etest'). */
  targetVariant: string;
  /** Common-contract asset names — L1-delivered stock is inheritance, not
   * duplication (same exclusion as the duplicate legs; classification skips them). */
  commonNames?: Set<string>;
}

/**
 * Pure per-asset classification against the hub_topology registry. Exported so
 * the unit suite pins the §6.1 semantics without running the pipeline. Reuses
 * helpers/hub-topology.ts vocabulary — one derivation, no restatement.
 */
export function classifyAssetsForPromotion(args: ClassifyAssetsArgs): HubClassification[] {
  const entries = (Array.isArray(args.entries) ? args.entries : []).filter(
    (row): row is Record<string, unknown> => !!row && typeof row === "object" && !Array.isArray(row),
  );
  const byAsset = new Map<string, Array<Record<string, unknown>>>();
  for (const e of entries) {
    const asset = typeof e["asset"] === "string" ? e["asset"] : "";
    if (!asset) continue;
    const list = byAsset.get(asset);
    if (list) list.push(e);
    else byAsset.set(asset, [e]);
  }

  return args.assets.map(({ name, kind }): HubClassification => {
    // Common-contract delivery is inheritance — never classified against the registry.
    if (args.commonNames?.has(name)) return { action: "copy", asset: name, kind };
    const rows = byAsset.get(name) ?? [];
    if (rows.length === 0) return { action: "copy-unregistered", asset: name, kind };

    // (b) variant-identity owned by another variant → refuse (identity is never absorbed).
    // The owning variant itself matches one identity row and is sanctioned.
    const identityRows = rows.filter((e) => e["category"] === "variant-identity");
    if (identityRows.length > 0) {
      const own = identityRows.find((e) => e["hub_variant"] === args.targetVariant);
      if (!own) {
        return {
          action: "refuse",
          asset: name,
          kind,
          hubVariant: String(identityRows[0]["hub_variant"] ?? "<unknown>"),
        };
      }
      return { action: "copy", asset: name, kind };
    }

    // (a) hub-doctrine canonical to another variant → skip + flag the consume declaration.
    const doctrineRow = rows.find((e) => e["category"] === "hub-doctrine" && e["hub_variant"] !== args.targetVariant);
    if (doctrineRow) {
      const consumers = Array.isArray(doctrineRow["consumers"]) ? doctrineRow["consumers"] : [];
      const declaredConsumer = (consumers as unknown[]).some(
        (c) =>
          c && typeof c === "object" && String((c as Record<string, unknown>)["variant"] ?? "") === args.targetVariant,
      );
      return {
        action: "skip",
        asset: name,
        kind,
        domain: String(doctrineRow["domain"] ?? "<unknown>"),
        hubVariant: String(doctrineRow["hub_variant"] ?? "<unknown>"),
        minimumVersion: String(doctrineRow["version"] ?? "<unknown>"),
        declaredConsumer,
      };
    }

    // Registered non-doctrine/non-identity content (hub-escalation, incident-escalation)
    // or doctrine owned by the target itself → copy.
    return { action: "copy", asset: name, kind };
  });
}

export interface HubClassificationReport {
  mode: "enforce" | "report-only";
  /** Human-readable report lines (console + _pipeline_report.md). */
  lines: string[];
  /** Consume declarations the operator/PM must apply via variant.json before landing. */
  requiredDeclarations: Array<{
    asset: string;
    domain: string;
    minimum_version: string;
    hub_variant: string;
    declared_consumer: boolean;
  }>;
  unregistered: Array<{ asset: string; kind: HubAssetKind }>;
  refused: Array<{ asset: string; kind: HubAssetKind; hub_variant: string }>;
  skipped: Array<{ asset: string; kind: HubAssetKind; hub_variant: string }>;
  verdicts: HubClassification[];
}

/**
 * Format the classification verdicts into report lines + machine-usable
 * groupings. Design §6.1: "unregistered assets → classification report to PM
 * agenda (never silent)"; declare-first means the pipeline FLAGS "consumes
 * declaration required: {domain, minimum_version}" rather than editing
 * registry rows.
 */
export function formatHubClassificationReport(
  verdicts: HubClassification[],
  mode: "enforce" | "report-only",
): HubClassificationReport {
  const report: HubClassificationReport = {
    mode,
    lines: [],
    requiredDeclarations: [],
    unregistered: [],
    refused: [],
    skipped: [],
    verdicts,
  };
  for (const v of verdicts) {
    switch (v.action) {
      case "skip":
        report.skipped.push({ asset: v.asset, kind: v.kind, hub_variant: v.hubVariant });
        report.requiredDeclarations.push({
          asset: v.asset,
          domain: v.domain,
          minimum_version: v.minimumVersion,
          hub_variant: v.hubVariant,
          declared_consumer: v.declaredConsumer,
        });
        report.lines.push(
          `hub-doctrine skip: ${v.kind} '${v.asset}' is canonical to hub ${v.hubVariant} (domain ${v.domain}) — NOT copied. ` +
            `consumes declaration required: {domain: ${v.domain}, minimum_version: ${v.minimumVersion}} ` +
            `(apply via variant.json hub.consumes before landing; declaredConsumer: ${v.declaredConsumer ? "yes" : "no"})`,
        );
        break;
      case "copy-unregistered":
        report.unregistered.push({ asset: v.asset, kind: v.kind });
        report.lines.push(
          `unregistered asset: ${v.kind} '${v.asset}' has no hub_topology entry — copied as today; ` +
            `classification report to PM agenda for disposition (design §6.1: never silent)`,
        );
        break;
      case "refuse":
        report.refused.push({ asset: v.asset, kind: v.kind, hub_variant: v.hubVariant });
        report.lines.push(
          `variant-identity refusal: ${v.kind} '${v.asset}' is variant-identity owned by ${v.hubVariant} — ` +
            `identity assets are never absorbed (design §6.1)`,
        );
        break;
      case "copy":
        break; // sanctioned copies are unremarkable
    }
  }
  return report;
}
