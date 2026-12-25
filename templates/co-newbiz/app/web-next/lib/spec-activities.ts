// Spec-driven activity loading (completes flow.spec.yaml's header claim that
// "the agent orchestrator renders/executes from this spec at runtime").
// process/flow.spec.yaml is the SSOT (ADR-0074) — stage activities (agent +
// skills + procedures) are read from the spec file, never hardcoded at call
// sites. js-yaml parses the full spec; only stages[].activities[] is exposed.
import { SPEC_STAGES, SPEC_VERSION } from "./spec-activities.generated.ts";

export interface SpecActivity {
  id: string;
  agent: string;
  skills: string[];
  procedures: string[];
}

export interface SpecStage {
  /** flow.spec.yaml stages[].name — 스펙 한국어명(데이터 진실이지 표시 문자열이 아니다). */
  name: string;
  id: string;
  activities?: Array<{ id: string; agent: string; skills?: string[]; procedure?: string[] }>;
  /** flow.spec.yaml stages[].applicableTracks (greenfield/brownfield). */
  applicableTracks: string[];
  /** flow.spec.yaml stages[].outputs — 단계 산출물 서술(스펙 한국어 원문, 읽기 전용 데이터). */
  outputs?: string[];
  /** flow.spec.yaml stages[].requiredArtifacts — 완료 판정에 쓰는 산출물 키(읽기 전용 데이터). */
  requiredArtifacts?: string[];
}

interface CachedSpec {
  version: string;
  stagesById: Map<string, SpecStage>;
}
let cached: CachedSpec | null = null;

function loadSpec(): CachedSpec {
  if (cached) return cached;
  const stagesById = new Map<string, SpecStage>();
  for (const stage of SPEC_STAGES) stagesById.set(stage.id, stage);
  cached = { version: SPEC_VERSION, stagesById };
  return cached;
}

/** All activities of a stage, in spec order. Throws on an unknown stage id. */
export function loadStageActivities(stageId: string): SpecActivity[] {
  const stage = loadSpec().stagesById.get(stageId);
  if (!stage) throw new Error(`Unknown stage '${stageId}' in process/flow.spec.yaml`);
  return (stage.activities ?? []).map((a) => ({
    id: a.id,
    agent: a.agent,
    skills: a.skills ?? [],
    procedures: a.procedure ?? [],
  }));
}

/** The agent assigned to one activity of a stage. Throws when absent. */
export function specAgentFor(stageId: string, activityId: string): string {
  const activity = loadStageActivities(stageId).find((a) => a.id === activityId);
  if (!activity) {
    throw new Error(`Stage ${stageId} has no activity '${activityId}' in process/flow.spec.yaml`);
  }
  return activity.agent;
}

/** Spec meta version (same provenance loadSpecVersion() records on runs). */
export function specVersion(): string {
  return loadSpec().version;
}
