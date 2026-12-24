// @version 1.4.0
// v1.4.0 (2026-12-24): skillProcedureKeys on the new-project steps.
// v1.3.0 (2026-12-24, design 2026-12-23-co-newbiz-variant-template-design §8.3, §8.4): Korean source
// material the language check accepts, and the steps a new project runs after creation.
// v1.2.0 (2026-12-23): translations of common documents that the co-newbiz app embeds.
// v1.1.1 (2026-12-23): formatter layout only.
// v1.1.0 (2026-12-23, design docs/designs/2026-12-23-co-newbiz-variant-template-design.md §4.2, §4.5):
// first delivery entries (co-newbiz) and the per-variant refresh command an upgrade prints.
// v1.0.0 (2026-12-23, design docs/designs/2026-12-23-co-newbiz-variant-template-design.md §4):
// variant-scoped delivery classes. Data and types only, no file access.
// scripts/lib/upgrade-policy.ts reads this table before every general claim rule.
//
// Adding a variant is a data change here. No engine or validator file names a variant.
//
// Keys are project-relative paths with forward slashes. A key that ends in "/" is a
// directory; any other key is one file. The most specific entry wins (a file over a
// directory, a deeper directory over a shallower one). A path with no entry resolves
// exactly as it did before this table existed.

/**
 * - scaffold-only: copied at project creation, never delivered by an upgrade.
 * - add-if-missing: an upgrade seeds an absent file and never overwrites one.
 * - upgrade-managed: the general rules apply; the entry records the decision.
 */
export type DeliveryClass = "scaffold-only" | "add-if-missing" | "upgrade-managed";

export type VariantDeliveryTable = Readonly<Record<string, Readonly<Record<string, DeliveryClass>>>>;

const scaffoldOnly = (...paths: string[]): Record<string, DeliveryClass> =>
  Object.fromEntries(paths.map((path) => [path, "scaffold-only"]));

/** Delivery classes per variant. */
export const VARIANT_DELIVERY: VariantDeliveryTable = {
  "co-newbiz": {
    // The application and everything it reads or embeds.
    ...scaffoldOnly("app/", "db/", "docker/", "mcp/", "packages/", "python/", "config/", "i18n/", "ops/"),
    ...scaffoldOnly("tests/", "quality/", "process/", "glossary/", "checklists/", "policies/"),
    ...scaffoldOnly("legal-signoff/", "templates/"),
    // Delivered from templates/common to every project.
    "process/_template/": "upgrade-managed",
    "industry-profiles/": "add-if-missing",
    // Variant scripts (design §5): no script is upgrade-managed.
    ...scaffoldOnly("scripts/co-newbiz/", "scripts/eval/", "scripts/humanize/"),
    ...scaffoldOnly("scripts/deploy-web.ts", "scripts/coverage-baseline.ts", "scripts/typecheck-baseline.ts"),
    ...scaffoldOnly("scripts/helpers/typecheck-baseline.json", "scripts/lib/env-drift.ts"),
    ...scaffoldOnly("scripts/lib/env-keys.ts", "scripts/lib/env-value.ts"),
    ...scaffoldOnly("scripts/lib/prerelease-evidence-gate.ts"),
    // Root settings and workflows of the application.
    ...scaffoldOnly("docker-compose.yml", ".dockerignore", "tsconfig.json", "tsconfig.core.json"),
    ...scaffoldOnly("biome.json", "bunfig.toml", "test-suites.json"),
    ...scaffoldOnly(".github/workflows/docker.yml", ".github/workflows/quality.yml"),
    ...scaffoldOnly(".github/workflows/visual-smoke.yml", ".github/workflows/mcp-package.yml"),
    // Documents that describe this application.
    ...scaffoldOnly("docs/wiki/", "docs/manuals/", "docs/guidelines/", "docs/design-system/", "docs/training/"),
    ...scaffoldOnly("docs/governance/", "docs/security/", "docs/runbooks/", "docs/dd/", "docs/architecture/"),
    ...scaffoldOnly("docs/design/", "docs/methodology/", "docs/adr/", "docs/decisions/"),
    ...scaffoldOnly("docs/process-flow.md", "docs/process-flow_ja.md"),
    ...scaffoldOnly("docs/guides/base-rate-path-transition.md", "docs/guides/ja-style-guide.md"),
    // Translations the app embeds; templates/common does not deliver them.
    ...scaffoldOnly("docs/phase-definitions_ja.md", "docs/phase-definitions_ko.md"),
    ...scaffoldOnly("docs/standards/llm-interaction-standard_ja.md"),
    // Delivered from templates/common to every project.
    "docs/governance/agents/": "upgrade-managed",
  },
};

export interface VariantRefresh {
  /** An upgrade that changes a file under this directory leaves generated files stale. */
  trigger: string;
  /** Commands the project runs afterwards. */
  commands: readonly string[];
}

/** Printed after an upgrade; the project runs it, the upgrade does not (design §4.5). */
export const VARIANT_REFRESH: Readonly<Record<string, VariantRefresh>> = {
  "co-newbiz": {
    trigger: "agents/",
    commands: ["bun scripts/co-newbiz/generate-agent-registry.ts", "bun scripts/co-newbiz/generate-pm-catalog.ts"],
  },
};

/** Korean source material a variant template ships. Paths are relative to templates/<variant>/. */
export interface VariantSourceMaterial {
  /** Data directories. Only their .yaml and .yml files are accepted. */
  yamlDirs: readonly string[];
  /** Single files, each listed by exact path. */
  files: readonly string[];
}

/** Exceptions to the English-only check, for the template tree only (design §8.3). */
export const VARIANT_SOURCE_MATERIAL: Readonly<Record<string, VariantSourceMaterial>> = {
  "co-newbiz": {
    // Business data of a Korean-market review system.
    yamlDirs: ["checklists/", "glossary/", "industry-profiles/", "procedures/", "process/", "region-profiles/"],
    // Documents that quote the Korean interface labels, and Korean test data.
    files: [
      "docs/design-system/design-components.md",
      "docs/design-system/design-guide.md",
      "docs/design-system/design-screens.md",
      "docs/design/icon-vocabulary.yaml",
      "docs/guidelines/evidence-file-policy.md",
      "docs/guidelines/number-format.md",
      "procedures/_shared/route-decision-currency.md",
      "tests/eval/call-sites.yaml",
      "tests/fixtures/report-sample.ko.md",
    ],
  },
};

export interface VariantScaffoldSteps {
  /** Directories with their own package.json and lockfile. */
  installDirs: readonly string[];
  /** Generator scripts whose inputs the scaffold changes. Run with no arguments. */
  generators: readonly string[];
  /**
   * Procedures of this variant that use a skill templates/common delivers. The scaffold adds them to
   * the skill's metadata.procedure_keys. An upgrade restores the common copy.
   */
  skillProcedureKeys: Readonly<Record<string, readonly string[]>>;
}

/** Run once by new-project.ts, before the first audit of a new project (design §8.4). */
export const VARIANT_SCAFFOLD_STEPS: Readonly<Record<string, VariantScaffoldSteps>> = {
  "co-newbiz": {
    installDirs: ["app/web-next"],
    generators: [
      "scripts/co-newbiz/generate-agent-registry.ts",
      "scripts/co-newbiz/generate-pm-catalog.ts",
      "scripts/co-newbiz/sync-library-projection.ts",
    ],
    skillProcedureKeys: {
      "k-law": ["business-unit-establishment-execution", "entity-establishment-execution"],
      "meeting-facilitation": ["entity-ic-review", "group-investment-review"],
    },
  },
};
