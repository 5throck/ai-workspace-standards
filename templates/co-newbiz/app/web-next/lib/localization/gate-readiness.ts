// Pre-gate localization readiness (design
// 2026-12-21-localization-request-workflow-design §6).
//
// Advisory only: enumerates manifest-backed artifacts in the gate's scope
// (from current source rows, filtered by the same project/opportunity scope
// resolver used by request policy), reports missing/stale translations for
// every active non-source locale, and leaves source, IDs and field paths only
// in the response (no narrative text). It never blocks a gate decision.
import type { Database } from "bun:sqlite";
import { defaultLocaleConfig, type Locale, type LocaleConfig } from "../../i18n/config.ts";
import { manifestFor } from "./manifest.ts";
import { loadCurrentLocalizedRows, pendingLocalizationFieldsFromRows, resolveEntitySourceLocale } from "./read.ts";
import { resolveLocalizationScope } from "./scope.ts";
import { localizationRequestState, type LocalizationRequestState } from "./status.ts";

export type GateReadinessItemState = LocalizationRequestState | "source_missing";

export interface GateLocalizationReadinessItem {
  entityType: string;
  entityId: string;
  label: string;
  locale: string;
  pendingFields: number;
  fields: string[];
  state: GateReadinessItemState;
  jobId: string | null;
}

export interface GateLocalizationReadiness {
  mode: "advisory";
  checked_at: string;
  /** Set when the whole gate scope is MNPI-flagged: readiness is suppressed because
   * external translation is refused for MNPI content by policy. */
  excluded_reason?: "mnpi";
  totals: {
    entities: number;
    source_missing: number;
    missing_fields: number;
    queued: number;
    running: number;
    failed: number;
  };
  locales: Array<{
    locale: string;
    missing_entities: number;
    missing_fields: number;
    queued: number;
    running: number;
    failed: number;
  }>;
  items: GateLocalizationReadinessItem[];
}

function safeAll<T>(db: Database, sql: string, ...params: Array<string | number | null>): T[] {
  try {
    return db.query(sql).all(...params) as T[];
  } catch {
    return [];
  }
}

function emptyReadiness(now: Date): GateLocalizationReadiness {
  return {
    mode: "advisory",
    checked_at: now.toISOString(),
    totals: { entities: 0, source_missing: 0, missing_fields: 0, queued: 0, running: 0, failed: 0 },
    locales: [],
    items: [],
  };
}

/** Resolve the opportunity/project scope of a gate carrier. Unknown/missing
 * tables degrade to an empty target set rather than throwing. */
function gateScope(
  db: Database,
  entityType: "opportunity" | "project" | string,
  entityId: string,
): { projectId: string | null; opportunityIds: Set<string> } {
  const opportunityIds = new Set<string>();
  let projectId: string | null = null;
  if (entityType === "opportunity") {
    opportunityIds.add(entityId);
    const row = safeAll<{ project_id: string | null }>(
      db,
      "SELECT project_id FROM opportunity WHERE id = ? LIMIT 1",
      entityId,
    )[0];
    projectId = row?.project_id ?? null;
  } else if (entityType === "project") {
    projectId = entityId;
    const row = safeAll<{ source_opportunity_id: string | null }>(
      db,
      "SELECT source_opportunity_id FROM md_project WHERE id = ? LIMIT 1",
      entityId,
    )[0];
    if (row?.source_opportunity_id) opportunityIds.add(row.source_opportunity_id);
    for (const o of safeAll<{ id: string }>(
      db,
      "SELECT id FROM opportunity WHERE project_id = ? OR sizing_analysis_id IN (SELECT analysis_id FROM opportunity WHERE project_id = ?)",
      entityId,
      entityId,
    )) {
      opportunityIds.add(o.id);
    }
  }
  return { projectId, opportunityIds };
}

function isMnpiScope(db: Database, scope: { projectId: string | null; opportunityIds: Set<string> }): boolean {
  const projectIds = new Set<string>();
  if (scope.projectId) projectIds.add(scope.projectId);
  for (const opportunityId of scope.opportunityIds) {
    const row = safeAll<{ project_id: string | null }>(
      db,
      "SELECT project_id FROM opportunity WHERE id = ? LIMIT 1",
      opportunityId,
    )[0];
    if (row?.project_id) projectIds.add(row.project_id);
  }
  for (const projectId of projectIds) {
    const classification = safeAll<{ mnpi_flag: number }>(
      db,
      "SELECT mnpi_flag FROM project_classification WHERE project_id = ? LIMIT 1",
      projectId,
    )[0];
    if (classification?.mnpi_flag === 1) return true;
  }
  return false;
}

export function gateLocalizationReadiness(
  db: Database,
  entityType: string,
  entityId: string,
  _gate: string,
  opts: { config?: LocaleConfig; now?: Date } = {},
): GateLocalizationReadiness {
  const config = opts.config ?? defaultLocaleConfig;
  const now = opts.now ?? new Date();
  const readiness = emptyReadiness(now);
  try {
    const scope = gateScope(db, entityType, entityId);
    if (isMnpiScope(db, scope)) {
      readiness.excluded_reason = "mnpi";
      return readiness;
    }
    const activeLocales = config.activeLocaleEntries.map((entry) => entry.code as Locale);
    const candidates = new Map<string, { entityType: string; entityId: string }>();
    const keyOf = (type: string, id: string) => `${type}\u0000${id}`;
    const sourceRows = safeAll<{ entity_type: string; entity_id: string }>(
      db,
      `SELECT DISTINCT entity_type, entity_id
       FROM localized_content
       WHERE is_source = 1 AND superseded_at IS NULL
       ORDER BY entity_type, entity_id`,
    );
    let matchedSourceEntities = 0;
    for (const row of sourceRows) {
      if (!manifestFor(row.entity_type)) continue;
      const candidateScope = resolveLocalizationScope(db, row.entity_type, row.entity_id);
      const inProject = Boolean(scope.projectId && candidateScope.projectId === scope.projectId);
      const inOpportunity = Boolean(
        candidateScope.opportunityId && scope.opportunityIds.has(candidateScope.opportunityId),
      );
      const rootOpportunity = row.entity_type === "opportunity" && scope.opportunityIds.has(row.entity_id);
      if (!inProject && !inOpportunity && !rootOpportunity) continue;
      matchedSourceEntities += 1;
      candidates.set(keyOf(row.entity_type, row.entity_id), {
        entityType: row.entity_type,
        entityId: row.entity_id,
      });
    }
    // A legacy deal with no localized_content source rows in scope is not a
    // translation-readiness failure — report nothing rather than flooding the
    // gate panel/audit for every pre-localization project.
    if (matchedSourceEntities === 0) return readiness;
    // Root opportunity without source rows is surfaced as source_missing only
    // when the localization system is otherwise in use for this scope.
    for (const oppId of scope.opportunityIds) {
      const key = keyOf("opportunity", oppId);
      if (!candidates.has(key)) candidates.set(key, { entityType: "opportunity", entityId: oppId });
    }

    const entityKeys = new Set<string>();
    for (const candidate of candidates.values()) {
      if (!manifestFor(candidate.entityType)) continue;
      const rows = loadCurrentLocalizedRows(db, candidate.entityType, candidate.entityId);
      const hasSource = rows.some((row) => row.is_source === 1);
      if (!hasSource) {
        const sourceLocale = config.defaultLocale;
        for (const locale of activeLocales) {
          if (locale === sourceLocale) continue;
          readiness.items.push({
            entityType: candidate.entityType,
            entityId: candidate.entityId,
            label: `${candidate.entityType}:${candidate.entityId}`,
            locale,
            pendingFields: 0,
            fields: [],
            state: "source_missing",
            jobId: null,
          });
          entityKeys.add(keyOf(candidate.entityType, candidate.entityId));
        }
        continue;
      }
      const sourceLocale = resolveEntitySourceLocale(rows, config);
      for (const locale of activeLocales) {
        if (locale === sourceLocale) continue;
        const pending = pendingLocalizationFieldsFromRows(rows, sourceLocale, locale);
        if (pending.length === 0) continue;
        const status = localizationRequestState(db, candidate.entityType, candidate.entityId, locale);
        readiness.items.push({
          entityType: candidate.entityType,
          entityId: candidate.entityId,
          label: `${candidate.entityType}:${candidate.entityId}`,
          locale,
          pendingFields: pending.length,
          fields: pending,
          state: status.state,
          jobId: status.jobId,
        });
        entityKeys.add(keyOf(candidate.entityType, candidate.entityId));
      }
    }

    readiness.items.sort((a, b) =>
      `${a.locale}\u0000${a.entityType}\u0000${a.entityId}`.localeCompare(
        `${b.locale}\u0000${b.entityType}\u0000${b.entityId}`,
      ),
    );
    const byLocale = new Map<string, GateLocalizationReadiness["locales"][number]>();
    for (const item of readiness.items) {
      let summary = byLocale.get(item.locale);
      if (!summary) {
        summary = {
          locale: item.locale,
          missing_entities: 0,
          missing_fields: 0,
          queued: 0,
          running: 0,
          failed: 0,
        };
        byLocale.set(item.locale, summary);
      }
      summary.missing_entities += 1;
      summary.missing_fields += item.pendingFields;
      if (item.state === "queued") summary.queued += 1;
      if (item.state === "running") summary.running += 1;
      if (item.state === "failed") summary.failed += 1;
      if (item.state === "source_missing") readiness.totals.source_missing += 1;
      if (item.state === "queued") readiness.totals.queued += 1;
      if (item.state === "running") readiness.totals.running += 1;
      if (item.state === "failed") readiness.totals.failed += 1;
      readiness.totals.missing_fields += item.pendingFields;
    }
    readiness.totals.entities = entityKeys.size;
    readiness.locales = activeLocales.filter((locale) => byLocale.has(locale)).map((locale) => byLocale.get(locale)!);
    return readiness;
  } catch {
    return readiness;
  }
}
