// 단계 메타데이터 (클라이언트 안전 — getDb 비의존). flow.spec.yaml (v2.4.1 기준)
// 의 발췌본이며 tests/unit/process-flow.test.ts의 stage-meta 정합 테스트가
// 스펙과의 일치를 강제한다.
// 표준 화면 패턴 P0 StageFrame/StageRail의 유일한 데이터원 (ADR-0086).

// Gate labels are catalog keys (lib/label-keys.ts GATE_LABEL_KEY) so the rail,
// the decision panels, the process chips and the committee select share one
// vocabulary (T-20261022-009); render sites resolve them with the ROOT translator.
// `transition` stays out of the flow.spec gate record — it is an S12 review
// pseudo-gate, not a flow.spec gate.
import { catalogText } from "./localization/prose.ts";

export { GATE_LABEL_KEY } from "./label-keys.ts";

export type StageMetaId = "S1" | "S2" | "S3" | "S4" | "S5" | "S6" | "S7" | "S8" | "S9" | "S10" | "S11" | "S12";
export type GateMetaId = "screening" | "pre_fs" | "target_screening" | "fs" | "dd" | "entity_ic" | "group_ic";
export type TrackId = "greenfield" | "brownfield";

export interface StageMeta {
  id: StageMetaId;
  sequence: number;
  name: string;
  objective: string;
  applicableTracks: Array<TrackId>;
  gateIds: GateMetaId[];
  onComplete: StageMetaId | "terminal";
}

export const STAGE_META: StageMeta[] = [
  {
    id: "S1",
    sequence: 1,
    name: catalogText("ko", "payload.stage_names.S1"),
    objective: catalogText("ko", "payload.stage_objectives.S1"),
    applicableTracks: ["greenfield", "brownfield"],
    gateIds: ["screening"],
    onComplete: "S2",
  },
  {
    id: "S2",
    sequence: 2,
    name: catalogText("ko", "payload.stage_names.S2"),
    objective: catalogText("ko", "payload.stage_objectives.S2"),
    applicableTracks: ["greenfield", "brownfield"],
    gateIds: ["screening"],
    onComplete: "S3",
  },
  {
    id: "S3",
    sequence: 3,
    name: catalogText("ko", "payload.stage_names.S3"),
    objective: catalogText("ko", "payload.stage_objectives.S3"),
    applicableTracks: ["greenfield", "brownfield"],
    gateIds: ["screening"],
    onComplete: "S4",
  },
  {
    id: "S4",
    sequence: 4,
    name: catalogText("ko", "payload.stage_names.S4"),
    objective: catalogText("ko", "payload.stage_objectives.S4"),
    applicableTracks: ["greenfield", "brownfield"],
    gateIds: ["screening", "pre_fs"],
    onComplete: "S5",
  },
  {
    id: "S5",
    sequence: 5,
    name: catalogText("ko", "payload.stage_names.S5"),
    objective: catalogText("ko", "payload.stage_objectives.S5"),
    applicableTracks: ["greenfield"],
    gateIds: ["pre_fs"],
    onComplete: "S6",
  },
  {
    id: "S6",
    sequence: 6,
    name: catalogText("ko", "payload.stage_names.S6"),
    objective: catalogText("ko", "payload.stage_objectives.S6"),
    applicableTracks: ["brownfield"],
    gateIds: ["pre_fs"],
    onComplete: "S7",
  },
  {
    id: "S7",
    sequence: 7,
    name: catalogText("ko", "payload.stage_names.S7"),
    objective: catalogText("ko", "payload.stage_objectives.S7"),
    applicableTracks: ["brownfield"],
    gateIds: ["target_screening"],
    onComplete: "S8",
  },
  {
    id: "S8",
    sequence: 8,
    name: catalogText("ko", "payload.stage_names.S8"),
    objective: catalogText("ko", "payload.stage_objectives.S8"),
    applicableTracks: ["greenfield", "brownfield"],
    gateIds: ["fs"],
    onComplete: "S9",
  },
  {
    id: "S9",
    sequence: 9,
    name: catalogText("ko", "payload.stage_names.S9"),
    objective: catalogText("ko", "payload.stage_objectives.S9"),
    applicableTracks: ["greenfield", "brownfield"],
    gateIds: ["dd"],
    onComplete: "S10",
  },
  {
    id: "S10",
    sequence: 10,
    name: catalogText("ko", "payload.stage_names.S10"),
    objective: catalogText("ko", "payload.stage_objectives.S10"),
    applicableTracks: ["greenfield", "brownfield"],
    gateIds: [],
    onComplete: "S11",
  },
  {
    id: "S11",
    sequence: 11,
    name: catalogText("ko", "payload.stage_names.S11"),
    objective: catalogText("ko", "payload.stage_objectives.S11"),
    applicableTracks: ["greenfield", "brownfield"],
    gateIds: ["entity_ic", "group_ic"],
    onComplete: "S12",
  },
  {
    id: "S12",
    sequence: 12,
    name: catalogText("ko", "payload.stage_names.S12"),
    objective: catalogText("ko", "payload.stage_objectives.S12"),
    applicableTracks: ["greenfield", "brownfield"],
    gateIds: [],
    onComplete: "terminal",
  },
];

export function getStageMeta(id: StageMetaId): StageMeta {
  const meta = STAGE_META.find((s) => s.id === id);
  if (!meta) throw new Error(`unknown stage id: ${id}`);
  return meta;
}

/** Canonical stage heading shared by the StageFrame h1 and the stepper vocabulary: `S10 투자구조 설계`.
    A composite frame (S6·S7 share one screen) shows the stage the current path addresses, or both
    stages when the path does not single one out. */
export function stageLabelOf(ids: StageMetaId[], current?: StageMetaId | null): string {
  const one = (id: StageMetaId) => `${id} ${getStageMeta(id).name}`;
  if (ids.length === 1) return one(ids[0]);
  if (current && ids.includes(current)) return one(current);
  return ids.map(one).join(" · ");
}
