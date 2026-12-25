// @version 1.0.0
/** Pure read-only gate precheck summary. Wraps a gate snapshot into a compact report; never writes. */

export interface GatePrecheckSnapshotView {
  gate: string;
  entity: { type: string; id: string };
  track: string | null;
  kill: {
    current_stage: string;
    triggered: Array<{ key: string; title: string; binding: boolean; override_id: string | null }>;
    unassessed: Array<{ key: string; title: string }>;
    not_reached: Array<{ key: string; title: string }>;
  };
  rag: { overall: string | null; dimensions: Array<{ dimension: string; grade: string }> } | null;
  validators: { declared: number; applicable: number; completed: number; missing: string[] } | null;
  nonwaivable_open: Array<{ key: string; checklist_id: string; item_id: string; status: string }>;
  wacc: { status: string; confirmed: boolean; missing: string[] } | null;
  ladder: { blocker: string | null; prior_awaiting_countersign: boolean };
  required_acks: Array<{ key: string; kind: string }>;
  hard_blocks: Array<{ code: string; keys: string[]; enforced: boolean }>;
}

export interface GatePrecheckReport {
  gate: string;
  entity: { type: string; id: string };
  track: string | null;
  current_stage: string;
  status: "blocked_by_enforced_hard_block" | "human_acknowledgements_required" | "no_precheck_blockers";
  blockers: Array<{ code: string; keys?: string[]; detail?: string }>;
  acknowledgements_required: string[];
  unassessed_kill_criteria: string[];
  missing_validators: string[];
  nonwaivable_open: string[];
  wacc: { status: string; confirmed: boolean; missing: string[] } | null;
  rag_overall: string | null;
  ladder_blocker: string | null;
  prior_awaiting_countersign: boolean;
  counts: {
    kill_triggered: number;
    kill_binding: number;
    unassessed: number;
    hard_blocks: number;
    enforced_hard_blocks: number;
    acknowledgements: number;
  };
}

export function summarizeGatePrecheck(snapshot: GatePrecheckSnapshotView): GatePrecheckReport {
  const enforced = snapshot.hard_blocks.filter((b) => b.enforced);
  const bindings = snapshot.kill.triggered.filter((k) => k.binding);
  const blockers: GatePrecheckReport["blockers"] = [
    ...enforced.map((b) => ({ code: b.code, keys: b.keys })),
    ...bindings
      .filter((k) => !enforced.some((b) => b.keys.includes(k.key)))
      .map((k) => ({ code: "kill_triggered_binding", keys: [k.key], detail: k.title })),
  ];
  if (snapshot.ladder.blocker) blockers.push({ code: "ladder_blocker", detail: snapshot.ladder.blocker });
  const acknowledgements = snapshot.required_acks.map((a) => a.key);
  const status =
    blockers.length > 0
      ? "blocked_by_enforced_hard_block"
      : acknowledgements.length > 0
        ? "human_acknowledgements_required"
        : "no_precheck_blockers";
  return {
    gate: snapshot.gate,
    entity: snapshot.entity,
    track: snapshot.track,
    current_stage: snapshot.kill.current_stage,
    status,
    blockers,
    acknowledgements_required: acknowledgements,
    unassessed_kill_criteria: snapshot.kill.unassessed.map((k) => k.key),
    missing_validators: snapshot.validators?.missing ?? [],
    nonwaivable_open: snapshot.nonwaivable_open.map((n) => `${n.checklist_id}:${n.item_id}:${n.status}`),
    wacc: snapshot.wacc
      ? { status: snapshot.wacc.status, confirmed: snapshot.wacc.confirmed, missing: snapshot.wacc.missing }
      : null,
    rag_overall: snapshot.rag?.overall ?? null,
    ladder_blocker: snapshot.ladder.blocker,
    prior_awaiting_countersign: snapshot.ladder.prior_awaiting_countersign,
    counts: {
      kill_triggered: snapshot.kill.triggered.length,
      kill_binding: bindings.length,
      unassessed: snapshot.kill.unassessed.length,
      hard_blocks: snapshot.hard_blocks.length,
      enforced_hard_blocks: enforced.length,
      acknowledgements: acknowledgements.length,
    },
  };
}
