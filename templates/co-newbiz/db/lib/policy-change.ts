// @version 1.0.0
/**
 * Policy-change -> impact -> retroactivity pipeline (ADR-0021, migration 0011
 * tables policy_change / policy_impact, which no code path wrote or read).
 *
 * ADR-0021: "Regulation changes flow through impact analysis -> change plan ->
 * system reflection -> an explicit retroactivity decision (policy_change) ->
 * notification. Silent application to in-flight projects is never allowed."
 *
 * This module is the recording surface for that decision, not the human
 * judgment itself: the caller (the compliance/analyst user behind
 * POST /api/admin/policy-changes) supplies the change and the enumerated
 * impact set; the write is ONE transaction, so a change never lands without
 * its impacts, and the notification row is inserted in the same transaction so
 * the event is never silent (ADR-0102's "never silent" posture).
 *
 * Retroactivity is deliberately NOT applied here: project_policy_pin rows are
 * untouched (ADR-0021 - in-flight projects stay pinned until an explicit
 * decision). policy_change.applied_at is only stamped by the caller that
 * records the decision; this module records the change at detected_at.
 */
import type { Database } from "bun:sqlite";
import { appendAudit } from "./access-control.ts";
import { ulid } from "./ulid.ts";

/** Target surfaces a policy change can touch (policy_impact.target_type). */
export const POLICY_IMPACT_TARGET_TYPES = [
  "procedure",
  "rule",
  "checklist",
  "glossary",
  "skill",
  "project",
  "doc",
  "other",
] as const;
export type PolicyImpactTargetType = (typeof POLICY_IMPACT_TARGET_TYPES)[number];

export interface PolicyImpactInput {
  target_type: PolicyImpactTargetType;
  target_id: string;
  impact?: string | null;
  action?: string | null;
  /** Defaults to 'pending'; must be one of the 0011 CHECK members. */
  status?: "pending" | "applied" | "rejected";
}

export interface RecordPolicyChangeInput {
  /** Resolve the policy by id OR by its doc_path (the CLI/registry identity). */
  policy_id?: string | null;
  doc_path?: string | null;
  from_version?: string | null;
  to_version: string;
  summary: string;
  adr_ref?: string | null;
  impacts: PolicyImpactInput[];
}

export interface RecordPolicyChangeResult {
  policy_change_id: string;
  policy_id: string;
  policy_name: string;
  impact_ids: string[];
  notification_id: string;
}

export class PolicyChangeValidationError extends Error {
  constructor(
    public readonly code: "invalid_request" | "policy_not_found",
    message: string,
  ) {
    super(message);
  }
}

/**
 * Record one policy change plus its N impact rows in a single transaction and
 * fire the notification path (a notification row the notify.deliver tick then
 * expands - ADR-0185). `audit_log` gets one `policy_change_recorded` row.
 */
export function recordPolicyChange(
  db: Database,
  input: RecordPolicyChangeInput,
  ctx: { actor: string; now: string },
): RecordPolicyChangeResult {
  const toVersion = input.to_version?.trim() ?? "";
  if (!toVersion) throw new PolicyChangeValidationError("invalid_request", "to_version is required.");
  const summary = input.summary?.trim() ?? "";
  if (!summary) throw new PolicyChangeValidationError("invalid_request", "summary is required.");

  const policyId = (input.policy_id ?? "").trim();
  const docPath = (input.doc_path ?? "").trim();
  if (!policyId && !docPath) {
    throw new PolicyChangeValidationError("invalid_request", "policy_id or doc_path is required.");
  }
  const policy = (
    policyId
      ? db.query("SELECT id, name FROM policy WHERE id = ?").get(policyId)
      : db.query("SELECT id, name FROM policy WHERE doc_path = ? AND superseded_by IS NULL").get(docPath)
  ) as { id: string; name: string } | undefined;
  if (!policy) {
    throw new PolicyChangeValidationError(
      "policy_not_found",
      `policy '${policyId || docPath}' not found - run policy:sync first.`,
    );
  }

  const impacts = input.impacts ?? [];
  for (const [i, impact] of impacts.entries()) {
    const targetType = impact.target_type?.trim() as PolicyImpactTargetType;
    if (!(POLICY_IMPACT_TARGET_TYPES as readonly string[]).includes(targetType)) {
      throw new PolicyChangeValidationError(
        "invalid_request",
        `impacts[${i}].target_type must be one of ${POLICY_IMPACT_TARGET_TYPES.join(" | ")}.`,
      );
    }
    if (!impact.target_id?.trim()) {
      throw new PolicyChangeValidationError("invalid_request", `impacts[${i}].target_id is required.`);
    }
    const status = impact.status ?? "pending";
    if (status !== "pending" && status !== "applied" && status !== "rejected") {
      throw new PolicyChangeValidationError(
        "invalid_request",
        `impacts[${i}].status must be pending | applied | rejected.`,
      );
    }
  }

  const changeId = ulid();
  const notificationId = ulid();
  const impactIds: string[] = [];

  db.transaction(() => {
    db.run(
      `INSERT INTO policy_change (id, policy_id, from_version, to_version, summary, adr_ref, detected_at, applied_at)
       VALUES (?,?,?,?,?,?,?,NULL)`,
      [
        changeId,
        policy.id,
        input.from_version?.trim() || null,
        toVersion,
        summary,
        input.adr_ref?.trim() || null,
        ctx.now,
      ],
    );
    for (const impact of impacts) {
      const impactId = ulid();
      impactIds.push(impactId);
      db.run(
        `INSERT INTO policy_impact (id, policy_change_id, target_type, target_id, impact, action, status)
         VALUES (?,?,?,?,?,?,?)`,
        [
          impactId,
          changeId,
          impact.target_type.trim(),
          impact.target_id.trim(),
          impact.impact?.trim() || null,
          impact.action?.trim() || null,
          impact.status ?? "pending",
        ],
      );
    }
    // Notification path (ADR-0021's last stage, ADR-0185 delivery): a system
    // row is expanded by the recipient policy. 'ops' is the system-event
    // severity whose D9 policy reaches admins in-app + webhook; a project-
    // scoped 'warning' row would expand to nobody because a policy change is
    // not project-scoped.
    db.run(
      `INSERT INTO notification (id, user_id, project_id, trigger_type, severity, payload, channel, bundle, sent_at, title, source_ref)
       VALUES (?, 'system', NULL, 'regulation_change', 'ops', ?, 'all', 'immediate', ?, ?, ?)`,
      [
        notificationId,
        JSON.stringify({
          policy_change_id: changeId,
          policy_id: policy.id,
          policy_name: policy.name,
          from_version: input.from_version?.trim() || null,
          to_version: toVersion,
          summary,
          adr_ref: input.adr_ref?.trim() || null,
          impact_count: impacts.length,
          impact_ids: impactIds,
        }),
        ctx.now,
        `Policy change recorded: ${policy.name} (${input.from_version?.trim() || "new"} -> ${toVersion})`,
        `policy_change:${changeId}`,
      ],
    );
    appendAudit(db, {
      actor: ctx.actor,
      action: "policy_change_recorded",
      target: `${policy.id}:${input.from_version?.trim() || "none"}->${toVersion}:impacts=${impacts.length}`,
      now: ctx.now,
    });
  }).immediate();

  return {
    policy_change_id: changeId,
    policy_id: policy.id,
    policy_name: policy.name,
    impact_ids: impactIds,
    notification_id: notificationId,
  };
}
