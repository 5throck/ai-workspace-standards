"use client";

import { useTranslations } from "next-intl";
import type { ProvenanceMeta, ResolvedProcedure } from "../lib/api.ts";
import { SourceTooltip } from "./SourceTooltip.tsx";

// Procedure viewer — ui-spec.md §4. Renders proc:resolve's merged result
// with a per-step source badge (공통/지역/각사) so an override is always
// visually traceable back to which layer introduced it. Threshold values
// carry the resolve envelope's provenance (FR-SYS-03) — which today is
// as_of only; no per-threshold assumption/source meta exists yet, so the
// tooltip shows exactly what the envelope carries and nothing invented.

export function ProcedureViewer({
  procedure,
  provenance,
}: {
  procedure: ResolvedProcedure;
  provenance?: ProvenanceMeta | Record<string, unknown>;
}) {
  const t = useTranslations("components.procedureViewer");
  const sourceLabel = (source: string): string =>
    source === "shared" || source === "region" || source === "entity" ? t(`source.${source}`) : source;
  return (
    <div>
      <p>{t("layers", { layers: procedure.layersApplied.join(" → ") })}</p>
      <ol className="procedure-steps">
        {procedure.steps.map((step) => (
          <li key={step.id} className="procedure-step">
            <span className={`source-badge source-${step._source}`}>{sourceLabel(step._source)}</span>
            <span>
              <strong>{step.id}.</strong> ({step.gate}) {step.agent_key} / {step.skill_key} → {step.output_type}
            </span>
          </li>
        ))}
      </ol>
      {Object.keys(procedure.thresholds).length > 0 && (
        <div>
          <h3>{t("thresholds")}</h3>
          <dl>
            {Object.entries(procedure.thresholds).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>
                  <SourceTooltip provenance={provenance}>{String(v)}</SourceTooltip>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
}
