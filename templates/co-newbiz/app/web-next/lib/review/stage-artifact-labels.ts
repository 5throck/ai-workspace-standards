// Client-safe labels for the stage-artifact registry (F-3/F-4). NO imports —
// this file is consumed by client components (server modules like
// lib/process-flow pull bun:sqlite and cannot enter the client bundle).
// Parity with the server registry (app/web-next/lib/review/stage-artifacts.ts)
// is enforced by tests/unit/review-coverage.test.ts — regenerate that side,
// then regenerate this list to match; never let the two lists drift.
//
// Labels live in the locale catalog under components.stageArtifactLabels.<id>
// (ADR-0230 §8): the legacy `label` stays the Korean master text for existing
// callers and `labelKey` is the catalog key rendered in the viewer locale.
import { catalogText } from "../localization/prose.ts";

export interface StageArtifactLabel {
  key: string;
  stageId: string;
  label: string;
  /** Catalog key of the localized label (components.stageArtifactLabels.*). */
  labelKey: string;
}

function artifactLabel(
  stageId: string,
  index: number,
): { key: string; stageId: string; labelKey: string; label: string } {
  const id = `${stageId}_${index}`;
  const labelKey = `components.stageArtifactLabels.${id}`;
  return { key: `stage:${stageId}:${index}`, stageId, labelKey, label: catalogText("ko", labelKey) };
}

export const STAGE_ARTIFACT_LABELS: readonly StageArtifactLabel[] = [
  { ...artifactLabel("S1", 1) },
  { ...artifactLabel("S1", 2) },
  { ...artifactLabel("S1", 3) },
  { ...artifactLabel("S2", 1) },
  { ...artifactLabel("S2", 2) },
  { ...artifactLabel("S3", 1) },
  { ...artifactLabel("S3", 2) },
  { ...artifactLabel("S4", 1) },
  { ...artifactLabel("S4", 2) },
  { ...artifactLabel("S4", 3) },
  { ...artifactLabel("S4", 4) },
  { ...artifactLabel("S4", 5) },
  { ...artifactLabel("S5", 1) },
  { ...artifactLabel("S5", 2) },
  { ...artifactLabel("S5", 3) },
  { ...artifactLabel("S5", 4) },
  { ...artifactLabel("S6", 1) },
  { ...artifactLabel("S6", 2) },
  { ...artifactLabel("S7", 1) },
  { ...artifactLabel("S7", 2) },
  { ...artifactLabel("S7", 3) },
  { ...artifactLabel("S7", 4) },
  { ...artifactLabel("S8", 1) },
  { ...artifactLabel("S8", 2) },
  { ...artifactLabel("S8", 3) },
  { ...artifactLabel("S8", 4) },
  { ...artifactLabel("S8", 5) },
  { ...artifactLabel("S9", 1) },
  { ...artifactLabel("S10", 1) },
  { ...artifactLabel("S10", 2) },
  { ...artifactLabel("S11", 1) },
  { ...artifactLabel("S11", 2) },
  { ...artifactLabel("S11", 3) },
  { ...artifactLabel("S11", 4) },
  { ...artifactLabel("S12", 1) },
  { ...artifactLabel("S12", 2) },
  { ...artifactLabel("S12", 3) },
  { ...artifactLabel("S12", 4) },
];

/** Localized label for a stage artifact key; unknown keys return the key unchanged. */
export const stageArtifactLabel = (key: string, locale = "ko"): string => {
  const hit = STAGE_ARTIFACT_LABELS.find((l) => l.key === key);
  return hit ? catalogText(locale, hit.labelKey) : key;
};

/** Tabs for the given stage(s), in registry order — for <ReviewBuckets artifacts>.
 *  `label` stays the Korean master; UI resolves `labelKey` in the active locale. */
export const stageArtifactTabs = (...stageIds: readonly string[]): StageArtifactLabel[] =>
  STAGE_ARTIFACT_LABELS.filter((l) => stageIds.includes(l.stageId));
