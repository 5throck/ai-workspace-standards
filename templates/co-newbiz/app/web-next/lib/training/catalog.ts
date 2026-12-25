// Training scenario catalog: two showcase scenarios (bf-s1-s12, gf-s1-s12) and
// seven practice checkpoint scenarios (bf-practice-s4/s8/s11, gf-practice-s4/s5/s8/s11).
// Showcase runs seed one shared showcase deal (read-only by convention). Practice
// runs seed one independent deal copy per learner with IDs `{idPrefix}-l<nn>-...`
// and scope that learner's numbered persona memberships to their own copy.
import { canonicalJson, sha256Hex } from "../gate-canonical.ts";
// Scenario definitions (including ko/en/ja catalog prose) live in a data file so
// the source-code Korean-literal baseline does not grow (i18n-lint, ADR-0230).
import scenarioData from "./scenarios.json";
import { TRAINING_MAX_LEARNERS, TRAINING_MIN_LEARNERS } from "./limits.ts";
import type { PlannedAccount, TrainingScenarioDef, TrainingScenarioPublic, TrainingScenarioSeed } from "./types.ts";

const SCENARIOS: readonly TrainingScenarioDef[] = scenarioData as readonly TrainingScenarioDef[];

export interface TrainingScenarioCatalogEntry extends TrainingScenarioDef {
  manifest_hash: string;
}

function manifestHash(def: TrainingScenarioDef): string {
  return sha256Hex(
    canonicalJson({
      id: def.id,
      version: def.version,
      track: def.track,
      mode: def.mode,
      checkpoint: def.checkpoint,
      modules: def.modules,
      idPrefix: def.idPrefix ?? null,
      seed: def.seed,
      expectedGates: def.expectedGates,
      committeeDemo: def.committeeDemo,
    }),
  );
}

export function listScenarioDefs(): TrainingScenarioCatalogEntry[] {
  return SCENARIOS.map((def) => ({ ...def, manifest_hash: manifestHash(def) }));
}

export function getScenarioDef(scenarioId: string): TrainingScenarioCatalogEntry | null {
  const def = SCENARIOS.find((s) => s.id === scenarioId);
  return def ? { ...def, manifest_hash: manifestHash(def) } : null;
}

export interface TrainingDealCopy {
  /** 1-based learner number for practice copies; null for the shared showcase deal. */
  learnerNo: number | null;
  /** Seed idPrefix passed to the existing seed functions (undefined = legacy showcase default). */
  idPrefix?: string;
  seed: TrainingScenarioSeed;
}

function copyId(id: string | undefined, basePrefix: string, copyPrefix: string): string | undefined {
  if (id === undefined) return undefined;
  return id.startsWith(basePrefix) ? `${copyPrefix}${id.slice(basePrefix.length)}` : id;
}

/** Run-scoped entity id prefix: `trn-<track>-r<run_seq>` (ADR-0238). */
export function runIdPrefix(track: TrainingScenarioDef["track"], runSeq: number): string {
  const short = track === "brownfield" ? "bf" : "gf";
  return `trn-${short}-r${runSeq}`;
}

/** Base template prefix used to derive local suffixes from the catalog seed ids. */
function seedTemplateBase(def: TrainingScenarioDef): string {
  return def.idPrefix ?? (def.track === "brownfield" ? "demo-s1-s12" : "demo-gf");
}

/** Deal-copy id prefix: `{runPrefix}-l<nn>` for practice, `{runPrefix}` for showcase. */
export function dealCopyPrefix(def: TrainingScenarioDef, learnerNo: number | null, runSeq = 1): string {
  const runPrefix = runIdPrefix(def.track, runSeq);
  if (def.mode !== "practice" || learnerNo === null) return runPrefix;
  return `${runPrefix}-l${String(learnerNo).padStart(2, "0")}`;
}

/** Derive the per-copy seed IDs from the scenario's canonical seed template. */
export function dealCopySeed(def: TrainingScenarioDef, learnerNo: number | null, runSeq = 1): TrainingScenarioSeed {
  const base = seedTemplateBase(def);
  const copy = dealCopyPrefix(def, learnerNo, runSeq) as string;
  return {
    industryId: copyId(def.seed.industryId, base, copy) as string,
    companyId: copyId(def.seed.companyId, base, copy) as string,
    analysisId: copyId(def.seed.analysisId, base, copy) as string,
    versionId: copyId(def.seed.versionId, base, copy) as string,
    opportunityId: copyId(def.seed.opportunityId, base, copy) as string,
    projectId: copyId(def.seed.projectId, base, copy) as string,
    ...(def.seed.killedOpportunityId
      ? { killedOpportunityId: copyId(def.seed.killedOpportunityId, base, copy) as string }
      : {}),
  };
}

/** Ordered deal copies for a run: one shared copy for showcase, N copies for practice. */
export function scenarioDealCopies(def: TrainingScenarioDef, learners = 1, runSeq = 1): TrainingDealCopy[] {
  if (def.mode !== "practice") {
    return [
      {
        learnerNo: null,
        idPrefix: dealCopyPrefix(def, null, runSeq),
        seed: dealCopySeed(def, null, runSeq),
      },
    ];
  }
  const count = Math.max(TRAINING_MIN_LEARNERS, Math.min(TRAINING_MAX_LEARNERS, Math.trunc(learners)));
  return Array.from({ length: count }, (_, index) => {
    const learnerNo = index + 1;
    return {
      learnerNo,
      idPrefix: dealCopyPrefix(def, learnerNo, runSeq),
      seed: dealCopySeed(def, learnerNo, runSeq),
    };
  });
}

export function scenarioPublic(def: TrainingScenarioCatalogEntry): TrainingScenarioPublic {
  return {
    id: def.id,
    version: def.version,
    title: def.title,
    description: def.description,
    track: def.track,
    mode: def.mode,
    checkpoint: def.checkpoint,
    modules: def.modules,
    ledgerModuleId: def.ledgerModuleId,
    seed: def.seed,
    expectedGates: def.expectedGates,
    committeeDemo: def.committeeDemo,
    manifest_hash: def.manifest_hash,
  };
}

export interface LearnerPersona {
  key: string;
  role: "analyst" | "viewer";
  projectRole: "lead" | "member";
  humanRole?: "entity-ic-reviewer" | "group-ic-reviewer";
  label: string;
}

export const LEARNER_PERSONAS: readonly LearnerPersona[] = [
  { key: "lead", role: "analyst", projectRole: "lead", label: "Lead" },
  { key: "analyst", role: "analyst", projectRole: "member", label: "Analyst" },
  { key: "viewer", role: "viewer", projectRole: "member", label: "Viewer" },
  {
    key: "entity-reviewer",
    role: "analyst",
    projectRole: "member",
    humanRole: "entity-ic-reviewer",
    label: "Entity Reviewer",
  },
  {
    key: "group-reviewer",
    role: "analyst",
    projectRole: "member",
    humanRole: "group-ic-reviewer",
    label: "Group Reviewer",
  },
];

/** Legacy system-fixture accounts created/used by the existing proven seeds (pragmatic fixed-ID approach). */
export const LEGACY_FIXTURE_USER_IDS = [
  "demo-seed",
  "demo-entity-reviewer",
  "demo-group-reviewer",
  "demo-admin",
] as const;

export function legacyFixtureSet(): ReadonlySet<string> {
  return new Set(LEGACY_FIXTURE_USER_IDS);
}

/** Deterministic account id for a scenario persona (practice has one set per learner number). */
export function trainingAccountIdForPersona(
  def: Pick<TrainingScenarioDef, "id" | "mode">,
  personaKey: string,
  learnerNo = 1,
): string {
  if (personaKey === "admin") return `trn-${def.id}-admin`;
  const suffix = def.mode === "practice" ? `-${String(learnerNo).padStart(2, "0")}` : "";
  return `trn-${def.id}-${personaKey}${suffix}`;
}

/**
 * Planned accounts: 5 learner personas per learner + training admin + 4 seed
 * fixture accounts. Showcase uses one unsuffixed persona set; practice runs
 * create numbered sets (01..learners) with distinct credentials.
 */
export function plannedAccounts(def: TrainingScenarioCatalogEntry, learners = 1): PlannedAccount[] {
  const out: PlannedAccount[] = [];
  if (def.mode === "practice") {
    for (let nn = 1; nn <= learners; nn++) {
      const suffix = String(nn).padStart(2, "0");
      for (const p of LEARNER_PERSONAS) {
        out.push({
          user_id: trainingAccountIdForPersona(def, p.key, nn),
          persona_key: p.key,
          account_kind: "learner",
          role: p.role,
          learner_no: nn,
          display_name: `Training ${def.id} ${p.label} (${suffix})`,
          project_role: p.projectRole,
          ...(p.humanRole ? { human_role: p.humanRole } : {}),
        });
      }
    }
  } else {
    for (const p of LEARNER_PERSONAS) {
      out.push({
        user_id: trainingAccountIdForPersona(def, p.key),
        persona_key: p.key,
        account_kind: "learner",
        role: p.role,
        learner_no: null,
        display_name: `Training ${def.id} ${p.label}`,
        project_role: p.projectRole,
        ...(p.humanRole ? { human_role: p.humanRole } : {}),
      });
    }
  }
  out.push({
    user_id: trainingAccountIdForPersona(def, "admin"),
    persona_key: "admin",
    account_kind: "admin",
    role: "admin",
    learner_no: null,
    display_name: `Training ${def.id} Admin`,
  });
  // Existing seed fixtures (disabled, no-login) — recorded as training-owned
  // system fixtures so collisions and removal are decided without prefix scans.
  for (const [userId, personaKey, role, projectRole, humanRole] of [
    ["demo-seed", "seed-maker", "analyst", "lead", undefined],
    ["demo-entity-reviewer", "seed-entity-reviewer", "analyst", "member", "entity-ic-reviewer"],
    ["demo-group-reviewer", "seed-group-reviewer", "analyst", "member", "group-ic-reviewer"],
    ["demo-admin", "seed-admin", "admin", undefined, undefined],
  ] as const) {
    out.push({
      user_id: userId,
      persona_key: personaKey,
      account_kind: "system_fixture",
      role,
      learner_no: null,
      display_name: `${userId} (training fixture, no login)`,
      ...(projectRole ? { project_role: projectRole } : {}),
      ...(humanRole ? { human_role: humanRole } : {}),
      legacy_fixture: true,
    });
  }
  return out;
}

const TRAINING_SUPPORTED_LOCALES: ReadonlySet<string> = new Set(["ko", "en", "ja"]);

export function isTrainingLocaleSupported(value: string): boolean {
  return TRAINING_SUPPORTED_LOCALES.has(value);
}

export function defaultLocaleFor(def: TrainingScenarioDef): string {
  void def;
  return "ko";
}
