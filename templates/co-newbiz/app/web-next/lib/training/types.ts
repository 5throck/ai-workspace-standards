// Training demo scenario types (ADR-0238 / design 2026-12-19-training-demo-scenarios-design).
// Backend vertical slice: fixed-ID showcase scenarios on a dedicated training database.

import type { Locale } from "../../i18n/config.ts";

export type TrainingTrack = "brownfield" | "greenfield";
export type TrainingMode = "showcase" | "practice";
export type TrainingDisposition = "active" | "deleted" | "revoked_retained" | "immutable_retained";
export type TrainingAccountKind = "learner" | "admin" | "system_fixture";
export type TrainingUserRole = "admin" | "analyst" | "viewer";
// UI locale is the registry-validated string type (ADR-0230), not a closed union.
export type TrainingLocale = Locale;

export interface LocalizedText {
  ko: string;
  en: string;
  ja?: string;
}

export interface TrainingScenarioSeed {
  industryId: string;
  companyId: string;
  analysisId: string;
  versionId: string;
  opportunityId: string;
  projectId: string;
  killedOpportunityId?: string;
}

export interface TrainingScenarioDef {
  id: string;
  version: string;
  title: LocalizedText;
  description: LocalizedText;
  track: TrainingTrack;
  mode: TrainingMode;
  checkpoint: string | null;
  modules: string[];
  /** Ledger module_id attributed to rows captured during apply (pragmatic single-module attribution). */
  ledgerModuleId?: string;
  /** Base entity-id prefix for practice scenario namespaces (per learner copies append `-l<nn>`). */
  idPrefix?: string;
  /** Canonical entity IDs for showcase scenarios and the base template for practice copy derivation. */
  seed: TrainingScenarioSeed;
  expectedGates: {
    opportunity: Record<string, string>;
    project: Record<string, string>;
  };
  /** Whether the existing committee turn demo (BF-only) is run during apply. */
  committeeDemo: boolean;
}

export interface TrainingScenarioPublic extends TrainingScenarioDef {
  manifest_hash: string;
}

export interface PlannedAccount {
  user_id: string;
  persona_key: string;
  account_kind: TrainingAccountKind;
  role: TrainingUserRole;
  learner_no: number | null;
  display_name: string;
  project_role?: "lead" | "member";
  human_role?: "entity-ic-reviewer" | "group-ic-reviewer";
  legacy_fixture?: boolean;
}

export interface TrainingPlanAccount extends PlannedAccount {
  action: "create" | "reset_password" | "fixture_reuse" | "collision";
  existing_training_owned: boolean;
}

export interface TrainingPlanBlocker {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

export interface TrainingPlan {
  scenario: TrainingScenarioPublic;
  scenario_id: string;
  learners: number;
  locale: string;
  locale_registered: boolean;
  profile: "standard" | "training";
  allowed: boolean;
  blockers: TrainingPlanBlocker[];
  warnings: string[];
  next_run_seq: number;
  active_run: TrainingRunRow | null;
  previous_run: TrainingRunRow | null;
  accounts: {
    planned: TrainingPlanAccount[];
    count: number;
    create_count: number;
    reset_count: number;
    collision_count: number;
  };
  rows_by_table: Record<string, number>;
  row_count_source: "previous_run" | "none";
  localized_rows: number;
  backup_required: boolean;
  plan_hash: string;
}

export interface TrainingRunRow {
  id: string;
  run_seq: number;
  scenario_id: string;
  scenario_version: string;
  track: TrainingTrack;
  learners: number;
  mode: TrainingMode;
  checkpoint: string | null;
  status: "active" | "removed";
  manifest_hash: string;
  plan_hash: string;
  requested_locale: string;
  applied_by: string;
  applied_at: string;
  removed_by: string | null;
  removed_at: string | null;
  backup_ref: string | null;
  counts_json: string;
  retained_json: string | null;
  replaces_run_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface TrainingCredential {
  user_id: string;
  persona_key: string;
  account_kind: TrainingAccountKind;
  learner_no: number | null;
  role: TrainingUserRole;
  temporary_password: string;
}

export interface TrainingApplyResult {
  run: TrainingRunRow;
  run_id: string;
  scenario_id: string;
  run_seq: number;
  counts: {
    rows_by_table: Record<string, number>;
    rows_total: number;
    accounts_created: number;
    accounts_reset: number;
    localized_rows: number;
  };
  accounts: Array<Pick<PlannedAccount, "user_id" | "persona_key" | "account_kind" | "role" | "learner_no">>;
  credentials: TrainingCredential[];
  verification: TrainingVerificationSummary;
  backup_ref: string | null;
}

export interface TrainingVerificationSummary {
  opportunity_completed_stages: string[];
  project_completed_stages: string[];
  opportunity_gate_status: Record<string, string>;
  project_gate_status: Record<string, string>;
  ledger_rows: number;
  fk_violations: 0;
  accounts_active: number;
  /** Verified deal copies: one shared showcase copy or one independent copy per practice learner. */
  deal_copies: Array<{
    learner_no: number | null;
    opportunity_id: string;
    project_id: string;
  }>;
}

export interface TrainingRemoveSummary {
  run_id: string;
  scenario_id: string;
  run_seq: number;
  status: "removed";
  noop?: boolean;
  deleted: Record<string, number>;
  deleted_total: number;
  retained: {
    immutable_retained: Record<string, number>;
    revoked_retained: Record<string, number>;
    immutable_total: number;
    revoked_total: number;
  };
  accounts_disabled: string[];
  grants_revoked: number;
  memberships_revoked: number;
  fk_violations: 0;
  backup_ref: string | null;
}

export interface TrainingResetResult extends TrainingApplyResult {
  replaces_run_id: string;
  removed: TrainingRemoveSummary;
}
