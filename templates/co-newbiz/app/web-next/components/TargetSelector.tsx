"use client";

// ADR-0156 (amended 2026-10-09): per-target analysis selector shared by the WACC,
// financial-analysis and DD pages. Chips are the shared FilterChip (Onyx tokens,
// aria-pressed). Rendered only when more than one shortlisted target exists.
// There is no project-level chip: the default is the S8-selected target (or the
// first shortlisted one), and that target carries the "게이트 기준" marker.

import { useTranslations } from "next-intl";
import { FilterChip } from "./ui.tsx";

export interface AnalysisTarget {
  targetId: string;
  name: string;
  companyId: string | null;
  isBound: boolean;
  /** Optional short status badge (ADR-0157: e.g. "DD 미개설"); text, never color alone. */
  note?: string;
}

interface TargetSelectorProps {
  targets: AnalysisTarget[];
  /** Active target id. */
  selected: string | null;
  onSelect: (targetId: string) => void;
  /** Badge on the bound target chip. Default "게이트 기준". */
  boundLabel?: string;
  /** Accessible name of the chip group. Default "분석 대상 선택". */
  ariaLabel?: string;
}

const badge = "ml-1.5 rounded-full border border-current px-1.5 text-[length:var(--fs-caption)] font-normal";

export default function TargetSelector({ targets, selected, onSelect, boundLabel, ariaLabel }: TargetSelectorProps) {
  const t = useTranslations("components.targetSelector");
  if (targets.length <= 1) return null;
  const bound = boundLabel ?? t("boundLabel");
  const aria = ariaLabel ?? t("ariaLabel");
  return (
    // biome-ignore lint/a11y/useSemanticElements: target selector group — a fieldset would change the inline toolbar DOM/styling
    <div role="group" aria-label={aria} className="flex flex-wrap items-center gap-2" data-testid="target-selector">
      {targets.map((target) => (
        <FilterChip
          key={target.targetId}
          selected={selected === target.targetId}
          aria-current={selected === target.targetId ? "true" : undefined}
          title={target.companyId ? undefined : t("noCompany")}
          onClick={() => onSelect(target.targetId)}
        >
          {target.name}
          {target.isBound ? <span className={badge}>{bound}</span> : null}
          {target.note ? <span className={badge}>{target.note}</span> : null}
          {!target.companyId ? <span aria-hidden="true"> ·</span> : null}
        </FilterChip>
      ))}
    </div>
  );
}
