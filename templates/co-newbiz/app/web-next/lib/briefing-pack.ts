// Briefing pack (E1, ADR-0104 §pipeline) — deterministic Markdown the auto
// pipeline attaches to every paused_for_human notification, so the human
// reviewer starts the committee deliberation from one artifact: process
// snapshot, track advisory, charter, DD/IC status, and deep links.
import type { Database } from "bun:sqlite";
import { evaluateProcess, type ProcessEntity } from "./process-flow.ts";
import { computeTrackAdvisory } from "./track-advisory.ts";
import { defaultLocale, isLocale } from "../i18n/config.ts";
import { prose } from "./localization/prose.ts";
import { translateProseRef } from "./localization/server-prose.ts";

export function buildBriefingPack(db: Database, entity: ProcessEntity, locale?: string | null): string {
  const loc = isLocale(locale) ? locale : defaultLocale;
  const t = (suffix: string, params: Record<string, string | number | boolean> = {}): string =>
    translateProseRef(prose(`payload.briefing_pack.${suffix}`, params), loc);
  const stageName = (id: string): string => translateProseRef(prose(`payload.stage_names.${id}`, {}), loc);
  const lines: string[] = [];
  const evaluation = evaluateProcess(entity, loc);
  const currentStageId = evaluation.stages.find((s) => s.status === "current")?.id;
  const label = entity.type === "project" ? (currentStageId ? stageName(currentStageId) : "—") : entity.id;

  lines.push(t("heading", { type: entity.type, id: entity.id }));
  lines.push("");
  lines.push(
    t("track", {
      track: evaluation.track ?? t("track_unset"),
      sub: evaluation.subTrack ? ` / ${evaluation.subTrack}` : "",
    }),
  );
  lines.push(
    t("current_stage", {
      current: evaluation.currentStage ?? "—",
      label,
      next: evaluation.nextStage ?? "—",
      terminated: evaluation.terminated ? t("terminated") : "",
    }),
  );
  lines.push(
    t("progress", {
      statuses: Object.entries(evaluation.gateStatus)
        .map(([g, v]) => `${g}=${v}`)
        .join(", "),
    }),
  );
  lines.push("");

  if (evaluation.blockers.length) {
    lines.push(t("blockers_heading"));
    for (const b of evaluation.blockers) lines.push(`- ${b}`);
    lines.push("");
  }

  lines.push(t("stages_heading"));
  for (const s of evaluation.stages) {
    lines.push(`- ${s.id} ${stageName(s.id)}: ${s.status}`);
  }
  lines.push("");

  // Track advisory (opportunity branch) — the S4 decision evidence.
  const oppId =
    entity.type === "opportunity"
      ? entity.id
      : ((
          db.query("SELECT source_opportunity_id AS id FROM md_project WHERE id = ?").get(entity.id) as
            | { id: string | null }
            | undefined
        )?.id ?? null);
  if (oppId) {
    try {
      const advisory = computeTrackAdvisory(db, oppId, loc);
      lines.push(t("advisory_heading"));
      lines.push(
        t("advisory_recommendation", {
          track: advisory.recommendedTrack,
          gf: advisory.greenfieldScore,
          bf: advisory.brownfieldScore,
        }),
      );
      for (const s of advisory.signals) lines.push(`- [${s.leans}] ${s.label} — ${s.note}`);
      for (const trig of advisory.reReviewTriggers) lines.push(t("rereview", { trigger: trig }));
      lines.push("");
    } catch {
      /* advisory is best-effort context */
    }
  }

  lines.push("---");
  lines.push(t("footer"));
  return lines.join("\n");
}
