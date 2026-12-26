// @version 1.12.1
// v1.12.1 (2026-12-26): a verified download that is a program gets the executable bit; the install
//          success line names the pin when there is no commit or digest.
// v1.12.0 (2026-12-24): image update detection from the registry tag list (listImageTags, newestStable,
//          checkImageUpdates); a recorded image digest is what install pulls and is replaced only with
//          acceptDigest; verify compares it with the tag (V12) and warns for a floating tag (V13); SSPL-1.0
//          images need a license_decision (DEC-20261224-03).
// v1.11.0 (2026-12-24): the package install runs with --ignore-scripts; a failed install leaves no
//          unverified file or node_modules; a download that writes no file is a failure.
// v1.10.0 (2026-12-24): seedPinAnchors() — the seed commit and checksum a seed pin move may rely on.
// v1.9.0 (2026-12-24): install integrity is enforced. curl/wget downloads are verified against the
//          recorded sha256 and bun/npm installs against the recorded sha512 integrity, and refused
//          when either is absent or differs; a git install refuses a tag that no longer resolves
//          to the recorded commit instead of overwriting the record.
// v1.8.0 (2026-12-13, design docs/designs/2026-12-13-co-security-artex-template-seed-design.md §5.4, AC-18): formatInstalledRef() — the report-ref half of the scaffold's post-install success line; an image install resolves a RepoDigest, not a commit, so the digest prints instead of "<unknown commit>" (new-project.ts §7.9 consumes it). No parse/verify/install behavior change.
// v1.7.0 (2026-12-06, image type — spec docs/designs/2026-12-06-external-deps-image-type-design.md, DEC-20261206-02): ExternalDepEntry is a git-or-image union; image parse/validation, docker pull + digest writeback, image pin probe, verify V12, and the review-standalone AGPL/GPL carve-out for image entries.
// v1.6.0 (2026-11-29, U-20261129-006 — upstream request from co-newbiz,
//          independently reproduced on a local fixture repo): fix the
//          upstream newest-tag selector's inverted sort comparator in
//          checkUpstreamTags. The comparator returned 1 when a is NEWER
//          than b, i.e. ascending (oldest-first) order, so `[0]` selected
//          the OLDEST tag strictly newer than the pin instead of the
//          newest — the interface doc's contract ("Newest tag strictly
//          newer than the pin, if any") was violated whenever upstream is
//          more than one semver step ahead: the D3 update pass then
//          advances a pin only one step per run (co-newbiz needed two
//          compat-gated passes v1.0.0→v1.0.1→v1.0.2; single-step bumps
//          masked the bug everywhere else). Fix: flip to descending
//          (newest-first) so `[0]` is the true newest. Regression test
//          pins a two-step-ahead fixture (tests/unit/external-deps.test.ts).
//          No other behavior change; byte-identical L0/L1 maintained.
// v1.5.0 (2026-11-29, T-20261129-001 — design
//          docs/designs/2026-11-28-external-llm-config-design.md, approved
//          DEC-20261129-001): DORMANT external-LLM configuration support.
//          D1: optional per-dep `config` field on schema-v2 entries — { path,
//          requires, mode, materialize } — parse-time validated (path
//          non-empty / project-relative / no '.' or '..' segments / outside
//          every install_dir; requires = non-empty array of env-style key
//          names; mode ∈ {required, optional-degrade}; materialize ∈
//          {clone-env}; unknown subfields AND unknown enum values are parse
//          errors). Deliberately NOT in V2_CONTRACT_FIELDS — the v1→v2
//          migration never fabricates a config declaration; the field spreads
//          via channel-2c verbatim adoption like market_scope. NO seed or
//          project declares config today — the mechanism lands dormant with
//          zero behavior change (design G6). D2: ensureGitignoreCoverage is
//          generalized to declared config paths (opts.configPaths — files are
//          appended as exact paths, install_dirs keep the trailing '/'); the
//          config file is the single on-disk copy of the secret and must
//          never be committed. D6: verify check V11 (evaluateConfigRequirement)
//          — for config.mode required the config file must exist, parse as
//          KEY=VALUE lines (loadEnv semantics: comments, optional 'export '
//          prefix, quoted values — parseEnvKeys) and declare every `requires`
//          name with a non-empty value (empty values rejected, OQ3 — nothing
//          deeper); VALUES ARE NEVER READ, COMPARED, LOGGED, OR EMITTED (the
//          gate is value-blind by construction). optional-degrade → INFO/PASS
//          rows only. V3 gains a second row per config-declaring dep (the
//          config path must be .gitignore-covered, same D5 rationale).
// v1.4.0 (2026-11-21, T-20261121-001 — design
//          docs/designs/2026-11-21-external-deps-market-scope-design.md):
//          advisory `market_scope?: string[]` on schema-v2 entries — PHASE 1
//          METADATA ONLY, nothing gates on it (standard Addendum C; behavioral
//          gating via country_config is explicitly out of scope). Parse:
//          optional; when present a non-empty array of non-empty strings
//          (non-array / non-string member / empty string rejected with
//          precise errors); unknown VALUES are accepted (new-market
//          flexibility). KNOWN_MARKET_SCOPES = ["KR", "ko-language"] is the
//          documented set; verify check V10 WARNs on values outside it
//          (absent → no row; all-known → PASS row). Deliberately NOT in
//          V2_CONTRACT_FIELDS — the advisory field spreads via channel-2c
//          verbatim adoption, not v1→v2 migration.
// v1.3.0 (2026-11-19, T-20261118-005 — design
//          docs/designs/2026-11-18-pin-divergence-symmetry-design.md): two pure
//          helpers for pin-divergence symmetry between the template seed and a
//          project manifest. classifySeedDivergence classifies the divergence
//          of a project pin against the seed pin (project strictly ahead /
//          non-semver divergence / same-pin commit divergence / repo mismatch /
//          project behind / in-sync — Arm 1 rows fire only on the ahead and
//          diverged classes). resolveSeedTarget applies the max-rule target
//          selection: upstream.newer wins when present; the seed pin becomes
//          the compat-gated target only when upstream failed/unreachable (or
//          confirms it) and the seed pin is a semver tag strictly newer than
//          the project pin and (when upstream answered) present among upstream
//          tags. Commit-only / non-semver seed pins are unsupported and
//          report-only — never targets (install templates are tag-only;
//          standard §5.2 pin rules).
// v1.2.0 (2026-11-08, T-20261108-002 — port of co-work #38 / LOCAL-PATCH
//          U-20261107-002): bounded NON-GIT admission — an `install` template
//          may invoke an allowlisted deterministic non-git tool
//          (NON_GIT_INSTALL_ARGV0: bun/npm/curl/wget) as a single shell-free
//          argv command; non-git pins must be semver-looking
//          (NON_GIT_PIN_RE: npm registry version or GitHub release tag); the
//          optional `checksum` field records the integrity anchor
//          (npm dist-integrity sha512-<base64> or 64-hex sha256).
//          classifyInstallArgv0 is the single admission gate ('git' keeps the
//          v1 semantics byte-identical; multi-step download→verify→extract
//          sequences are still NOT admitted). resolveInstallArgv admits the
//          non-git placeholder rule ({pin}+{dir} required, {repo} optional);
//          installDependency gains the non-git executor arm (shell-free argv
//          spawn, install_dir mkdir'd first, no commit resolution — re-run is
//          idempotent for pinned commands). Git path byte-compatible.
/**
 * external-deps.ts — shared helper for the generic external-dependency machinery
 * (design docs/designs/2026-11-07-external-deps-machinery-design.md, D1/D2/D3/D4/D5)
 * and the external-dependency STANDARD (design
 * docs/designs/2026-11-07-external-deps-standard-design.md, §5 + Addendum;
 * decision DEC-20261107-02).
 *
 * v1.1.0 (2026-11-07, standard design, T-20261107-005): manifest schema v2 —
 *   required `license` / `usage` ("as-is") / `adapter`, optional
 *   `excluded_components` / `license_decision`; v1 still parses (dual parse;
 *   a non-empty v1 document is "license undeclared" and fails the license
 *   gate). EXTERNAL_DEP_LICENSE_POLICY is the single source of truth for the
 *   license classes (allow / review / review-standalone / deny — unknown ids
 *   deny). R3: install_dir collisions are a parse error; a NEW entry (no
 *   recorded commit) whose install_dir is not external/<id> FAILs, an
 *   installed one is grandfathered with a WARN. Verify primitives V1-V9
 *   (verifyProjectExternalDeps) back the project CLI scripts/external-deps.ts;
 *   the scaffold fetch skips a gated entry (E5 — a deny-class dependency is
 *   never cloned). All writers emit schema v2.
 *
 * One library for everything the two consumers (scripts/new-project.ts scaffold
 * fetch, scripts/upgrade-project.ts EXTERNAL DEPS pass) and the unit tests need:
 *
 *   - manifest parsing + strict validation (D1 schema; unknown fields rejected,
 *     propagation enum-checked, install_dir path-checked, placeholders resolved)
 *   - install (git clone --depth 1 --branch <pin> into install_dir; refreshes an
 *     existing clone via fetch + checkout — the D2 retry path is idempotent)
 *   - update-pass core (git ls-remote tag compare → compatibility test → pin
 *     move + re-fetch, or hold + report — D3)
 *   - gitignore coverage validation (D5)
 *   - vendoring-guard detection (D4 — install_dir paths inside template trees)
 *
 * Safety posture: EVERY subprocess uses the argv-array spawnSync form with a
 * tokenized command — no shell is ever involved, so no shell-escape surface
 * exists (the audit's bun-shell-compound-interpolation / subprocess-spawn-
 * string-build heuristics have nothing to fire on). The `install` and
 * `compatibility_test` command templates are validated to be free of shell
 * metacharacters BEFORE tokenization, so even a hostile manifest cannot inject
 * into the (absent) shell.
 *
 * Windows note (design §3): the machinery shells out to `git` — hosts need git
 * on PATH. No code-level workaround (documented in the consumers' WARN text).
 */

import {
  mkdirSync,
  chmodSync,
  mkdtempSync,
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";

// ── Types (D1 schema; v2 per the standard design §5.2) ─────────────────────────

/** The schema version every WRITER emits (standard design §5.2: "All writers
 *  … emit v2"). The loader also accepts the legacy v1 (dual parse). */
export const EXTERNAL_DEPS_SCHEMA_VERSION = 2 as const;
export const SUPPORTED_SCHEMA_VERSIONS = [1, 2] as const;
export type ExternalDepsSchemaVersion = (typeof SUPPORTED_SCHEMA_VERSIONS)[number];

/** `propagation` enum — "never" is the only value for now (D1). */
export const PROPAGATION_VALUES = ["never"] as const;
export type ExternalDepPropagation = (typeof PROPAGATION_VALUES)[number];

/** `usage` enum (standard §4.3) — single value; a new class needs a design. */
export const USAGE_VALUES = ["as-is"] as const;
export type ExternalDepUsage = (typeof USAGE_VALUES)[number];

/**
 * Documented `market_scope` values (T-20261121-001, standard Addendum C).
 * ADVISORY registry — unknown values are LEGAL at parse (new-market
 * flexibility); verify check V10 WARNs on them so the standard's value
 * registry catches up. Behavioral gating on these values is OUT OF SCOPE
 * (phase 1 metadata only).
 */
export const KNOWN_MARKET_SCOPES = ["KR", "ko-language"] as const;

// ── External-LLM config (v1.5.0, T-20261129-001 — design
//    docs/designs/2026-11-28-external-llm-config-design.md D1/D2/D6) ────────────

/** `config.mode` enum (D1): `required` = the dep cannot run its declared LLM
 *  mode without the config file (missing → typed error + gate FAIL);
 *  `optional-degrade` = missing config degrades by design (one-line notice,
 *  upstream-native). Unknown values are parse errors. */
export const DEP_CONFIG_MODES = ["required", "optional-degrade"] as const;
export type ExternalDepConfigMode = (typeof DEP_CONFIG_MODES)[number];

/** `config.materialize` enum (D1): `clone-env` = the adapter links the config
 *  file to `<install_dir>/.env` (symlink) at serve time. Unknown values are
 *  parse errors. */
export const DEP_CONFIG_MATERIALIZATIONS = ["clone-env"] as const;
export type ExternalDepConfigMaterialization = (typeof DEP_CONFIG_MATERIALIZATIONS)[number];

/** Env-style key name (POSIX env identifier shape) — what `config.requires`
 *  may declare and what parseEnvKeys accepts as a key. */
export const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * The optional per-dependency external-config declaration (D1). The file at
 * `path` (project-relative, OUTSIDE every install_dir — the single on-disk
 * copy of the secret, gitignored per D2) carries the upstream `.env.sample`
 * 4-tuple; `requires` names exactly the keys the V11 gate checks (names only
 * — values are never read, compared, logged, or emitted).
 */
export interface ExternalDepConfig {
  /** Project-relative config file path (e.g. `external-config/humanize.env`). */
  path: string;
  /** Non-empty env-style key names the gate verifies present (OQ3: non-empty
   *  values; nothing deeper). */
  requires: string[];
  /** required = missing config FAILs gate + typed startup error;
   *  optional-degrade = one-line notice, proceed. */
  mode: ExternalDepConfigMode;
  /** How the adapter surfaces the file to the clone (currently clone-env only). */
  materialize: ExternalDepConfigMaterialization;
}

/**
 * Parse a config file's text into KEY names — loadEnv semantics (upstream
 * `serve.ts` loadEnv: `#` comments, optional `export ` prefix, optional
 * single/double-quoted values). VALUE-BLIND BY CONSTRUCTION: the result
 * carries key NAMES and an emptiness flag only — never a value.
 */
export function parseEnvKeys(text: string): { keys: string[]; emptyKeys: string[]; malformedLines: number[] } {
  const lastEmpty = new Map<string, boolean>();
  const order: string[] = [];
  const malformedLines: number[] = [];
  for (const [i, rawLine] of text.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const unwrapped = /^export\s+/.test(line) ? line.replace(/^export\s+/, "") : line;
    const eq = unwrapped.indexOf("=");
    const key = eq <= 0 ? "" : unwrapped.slice(0, eq).trim();
    if (!key || !ENV_KEY_RE.test(key)) {
      malformedLines.push(i + 1);
      continue;
    }
    let value = unwrapped.slice(eq + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (!order.includes(key)) order.push(key);
    lastEmpty.set(key, value.length === 0);
  }
  const keys: string[] = [];
  const emptyKeys: string[] = [];
  for (const k of order) {
    keys.push(k);
    if (lastEmpty.get(k)) emptyKeys.push(k);
  }
  return { keys, emptyKeys, malformedLines };
}

/** D4 remediation message for a required config file being absent (names the
 *  config path and the upstream `.env.sample` to create it from). */
export function requiredConfigAbsentMessage(id: string, configPath: string, source: string): string {
  return `${id}: LLM config required by external-deps.json (config.path ${configPath}) — file absent; create it from ${source}`;
}

/** Human-readable surface for messages: the clone dir for git entries, the
 *  pin reference for image entries (no clone exists). */
export function depConfigSource(entry: ExternalDepEntry): string {
  return isImageDep(entry) ? `${entry.image}:${entry.pin} (image env contract)` : `${entry.install_dir}/.env.sample`;
}

/**
 * V11 (D6): evaluate one entry's config declaration against the project disk.
 * Returns null when the entry declares NO config (no row — existing verify
 * output stays byte-stable, criterion 1). The check reads key NAMES only:
 * values are never read into memory beyond the emptiness flag, never
 * compared, never logged, never emitted. File-based, so the verdict is
 * identical in the operator session and in the 03:00 batch (design §4.2 D6).
 */
export function evaluateConfigRequirement(
  entry: ExternalDepEntry,
  projectDir: string,
): { severity: GateSeverity; message: string } | null {
  const cfg = entry.config;
  if (!cfg) return null;
  const configSource = depConfigSource(entry);
  const abs = join(projectDir, cfg.path);
  if (!existsSync(abs) || !isConfigPathAFile(abs)) {
    if (cfg.mode === "optional-degrade") {
      return {
        severity: "pass",
        message: `${entry.id}: LLM mode unconfigured (${cfg.path} absent) — optional-degrade; the rules engine is unaffected`,
      };
    }
    return {
      severity: "fail",
      message: requiredConfigAbsentMessage(entry.id, cfg.path, configSource),
    };
  }
  let text: string;
  try {
    text = readFileSync(abs, "utf8");
  } catch {
    return {
      severity: "fail",
      message: `${entry.id}: LLM config at ${cfg.path} exists but is unreadable — fix its permissions or recreate it from ${configSource}`,
    };
  }
  const { keys, emptyKeys, malformedLines } = parseEnvKeys(text);
  if (malformedLines.length > 0) {
    return {
      severity: "fail",
      message: `${entry.id}: LLM config at ${cfg.path} is not parseable as KEY=VALUE lines (loadEnv semantics: '#' comments, optional 'export ' prefix, quoted values) — ${malformedLines.length} malformed line(s) at line ${malformedLines.slice(0, 5).join(", ")}; recreate it from ${configSource}`,
    };
  }
  const missing = cfg.requires.filter((k) => !keys.includes(k));
  if (missing.length > 0) {
    return {
      severity: cfg.mode === "optional-degrade" ? "warn" : "fail",
      message:
        `${entry.id}: LLM config at ${cfg.path} is missing required key(s): ${missing.join(", ")} — ` +
        (cfg.mode === "optional-degrade"
          ? `degrading (optional-degrade); the rules engine is unaffected`
          : `recreate it from ${configSource}`),
    };
  }
  const empty = cfg.requires.filter((k) => emptyKeys.includes(k));
  if (empty.length > 0) {
    return {
      severity: cfg.mode === "optional-degrade" ? "warn" : "fail",
      message: `${entry.id}: LLM config at ${cfg.path} has an EMPTY value for required key(s): ${empty.join(", ")} — fill every declared key (the gate never reads or emits values)`,
    };
  }
  return {
    severity: "pass",
    message: `${entry.id}: LLM config present at ${cfg.path} (${cfg.mode}; all declared keys present — values never read)`,
  };
}

/** True when the path exists and is NOT a directory (a directory at the
 *  config path is treated as absent — the gate checks a FILE). */
function isConfigPathAFile(abs: string): boolean {
  try {
    return !statSync(abs).isDirectory();
  } catch {
    return false;
  }
}

/** A deliberately excluded part of the upstream repo (standard §5.2). */
export interface ExcludedComponent {
  name: string;
  license: string;
  reason: string;
}

/** Dependency kind. Absent on legacy entries = `git` (backward compatible). */
export type ExternalDepType = "git" | "image";

/** Fields shared by every dependency kind. */
export interface ExternalDepEntryBase {
  /** Stable identifier — unique within the manifest (merge key, D1). */
  id: string;
  /** Release tag — the version we run (the contract). */
  pin: string;
  /** Free text naming the consuming pipeline (advisory). */
  consumer?: string;
  /** Command run from the project root; exit 0 = pass (advisory until a pin move). */
  compatibility_test?: string;
  propagation: ExternalDepPropagation;
  // ── v2 (standard §5.2) — absent on a parsed v1 entry ──
  /** SPDX id or expression of the pinned artifact. REQUIRED in v2. */
  license?: string;
  /** Allowed-use class. REQUIRED in v2; only "as-is". */
  usage?: ExternalDepUsage;
  /** The ONE project file that couples to the dependency. REQUIRED in v2. */
  adapter?: string;
  /** DEC-YYYYMMDD-NN or ADR-NNNN; required for review / review-standalone classes. */
  license_decision?: string;
  /** Advisory market-scope tags (T-20261121-001, standard Addendum C). */
  market_scope?: string[];
  /** Optional external-LLM config declaration (v1.5.0, T-20261129-001). */
  config?: ExternalDepConfig;
}

/** A git-repo dependency: cloned read-only under `external/<id>`. */
export interface GitExternalDepEntry extends ExternalDepEntryBase {
  type?: "git";
  /** https URL, no credentials. */
  repo: string;
  /** Resolved sha, advisory — drift tripwire only, written back at fetch/update. */
  commit?: string;
  /** Integrity anchor (T-20261108-002). */
  checksum?: string;
  /** Command template with {pin}/{repo}/{dir} placeholders. */
  install: string;
  /** Project-relative clone destination — MUST be gitignored (D5). */
  install_dir: string;
  /** Upstream parts we never install (values are dependency-specific facts). */
  excluded_components?: ExcludedComponent[];
}

/**
 * An image-shaped dependency (2026-12-06, design
 * docs/designs/2026-12-06-external-deps-image-type-design.md): a published
 * container image consumed as a sidecar/service, never cloned or rebuilt.
 */
export interface ImageExternalDepEntry extends ExternalDepEntryBase {
  type: "image";
  /** Registry reference WITHOUT tag or digest (e.g. ghcr.io/org/name). */
  image: string;
  /** Image digest: install pulls it, verify compares the tag against it. Written at first pull. */
  digest?: string;
}

export type ExternalDepEntry = GitExternalDepEntry | ImageExternalDepEntry;

/** Type guard: image-shaped dependency. */
export function isImageDep(entry: ExternalDepEntry): entry is ImageExternalDepEntry {
  return entry.type === "image";
}

/** Type guard: git-repo dependency (legacy entries default here). */
export function isGitDep(entry: ExternalDepEntry): entry is GitExternalDepEntry {
  return entry.type !== "image";
}

export interface ExternalDepsManifest {
  schema_version: ExternalDepsSchemaVersion;
  dependencies: ExternalDepEntry[];
}

/** True for a v1 document that declares dependencies — license undeclared
 *  (standard §5.2: parses with a WARN, fails the license gate in verify). */
export function isLegacyV1WithEntries(m: ExternalDepsManifest): boolean {
  return m.schema_version === 1 && m.dependencies.length > 0;
}

// ── Validation (D1: strict — unknown fields rejected, enum checked) ────────────

/** Doc-comment key tolerated at the manifest top level (the seeds document the
 *  schema inline; JSON has no comments). Any OTHER unknown key is rejected. */
const ALLOWED_TOP_LEVEL_DOC_KEY = "$comment";

/** v1 entry fields (machinery D1). */
export const ENTRY_FIELDS_V1 = [
  "id",
  "repo",
  "pin",
  "commit",
  "checksum",
  "install",
  "install_dir",
  "consumer",
  "compatibility_test",
  "propagation",
] as const;
/** v2 entry fields (standard §5.2) — the v1 set plus the contract fields.
 *  v1.5.0 (T-20261129-001): adds the optional `config` declaration (dormant —
 *  design docs/designs/2026-11-28-external-llm-config-design.md D1). */
export const ENTRY_FIELDS_V2 = [
  ...ENTRY_FIELDS_V1,
  "type",
  "license",
  "usage",
  "adapter",
  "excluded_components",
  "license_decision",
  "market_scope",
  "config",
] as const;
/** Image-shaped dependency fields (2026-12-06, design
 *  docs/designs/2026-12-06-external-deps-image-type-design.md). No clone
 *  fields: `repo`/`install`/`install_dir`/`commit`/`checksum`/
 *  `excluded_components` are git-only and rejected on an image entry. */
export const ENTRY_FIELDS_IMAGE = [
  "id",
  "type",
  "image",
  "pin",
  "digest",
  "consumer",
  "compatibility_test",
  "propagation",
  "license",
  "usage",
  "adapter",
  "license_decision",
  "market_scope",
  "config",
] as const;
/** The CURRENT (writer) schema's field set. */
export const ENTRY_FIELDS = ENTRY_FIELDS_V2;
/** v2 fields a v1 → v2 migration takes from the template seed (standard §5.6).
 *  `market_scope` (T-20261121-001) and `config` (T-20261129-001) are
 *  deliberately NOT here: market_scope is advisory metadata and config is a
 *  project declaration — both spread via channel-2c verbatim adoption, and
 *  the migration NEVER fabricates a config declaration. */
export const V2_CONTRACT_FIELDS = ["license", "usage", "adapter", "excluded_components", "license_decision"] as const;
const REQUIRED_ENTRY_FIELDS: ReadonlyArray<string> = ["id", "repo", "pin", "install", "install_dir", "propagation"];
const REQUIRED_ENTRY_FIELDS_V2_EXTRA: ReadonlyArray<string> = ["license", "usage", "adapter"];
const REQUIRED_IMAGE_FIELDS: ReadonlyArray<string> = [
  "id",
  "type",
  "image",
  "pin",
  "propagation",
  "license",
  "usage",
  "adapter",
];
const LICENSE_DECISION_RE = /^(DEC-\d{8}-\d{2}|ADR-\d{4})$/;
/** Registry reference without tag/digest: lower-case registry/namespace/name. */
const IMAGE_REFERENCE_RE = /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?::[0-9]+)?(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)+$/;
/** Container image tag (not a digest; `latest` is rejected separately). */
const IMAGE_TAG_RE = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;
const IMAGE_DIGEST_RE = /^sha256:[a-f0-9]{64}$/;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function typeErr(origin: string, msg: string): Error {
  return new Error(`external-deps manifest${origin ? ` (${origin})` : ""}: ${msg}`);
}

/** https URL, no credentials (D1: "https URL, no credentials"). `allowLocalRepos`
 *  accepts file:// and plain local paths — TEST manifests only (design §4:
 *  unit/E2E tests use tiny local fixture repos so tests never touch the
 *  network; the production scripts never enable this flag). */
function validateRepoUrl(repo: string, origin: string, allowLocalRepos = false): void {
  let url: URL;
  try {
    url = new URL(repo);
  } catch {
    if (allowLocalRepos && !repo.includes("://") && !repo.startsWith("//")) return; // plain local path
    throw typeErr(origin, `repo '${repo}' is not a valid URL`);
  }
  if (url.protocol === "file:") {
    if (allowLocalRepos) return;
    throw typeErr(
      origin,
      `repo '${repo}' uses file:// — local repos are accepted only from test manifests (design §4)`,
    );
  }
  if (url.protocol !== "https:") {
    throw typeErr(
      origin,
      `repo '${repo}' must be an https:// URL (got '${url.protocol}') — private-repo auth is out of scope (design §6)`,
    );
  }
  if (url.username || url.password) {
    throw typeErr(origin, `repo '${repo}' embeds credentials — not allowed (D1)`);
  }
}

/** Project-relative, forward slashes, no traversal, not empty (D1). */
export function validateInstallDir(installDir: string, origin: string): void {
  if (!installDir || typeof installDir !== "string") {
    throw typeErr(origin, `install_dir must be a non-empty string`);
  }
  if (installDir.includes("\\")) {
    throw typeErr(origin, `install_dir '${installDir}' must use forward slashes (project-relative POSIX form)`);
  }
  if (isAbsolute(installDir) || installDir.startsWith("/")) {
    throw typeErr(origin, `install_dir '${installDir}' must be project-relative, not absolute`);
  }
  const parts = installDir.split("/").filter((p) => p.length > 0);
  if (parts.length === 0) throw typeErr(origin, `install_dir is empty`);
  if (parts.some((p) => p === ".." || p === ".")) {
    throw typeErr(origin, `install_dir '${installDir}' must not contain '.' or '..' segments`);
  }
}

/**
 * D1 config-declaration validation (v1.5.0, T-20261129-001 — design
 * docs/designs/2026-11-28-external-llm-config-design.md). Strict: unknown
 * subfields AND unknown enum values are parse errors (the strict-parser
 * precedent). Throws with a precise message on any malformed shape.
 */
export function validateConfigDeclaration(cfg: unknown, origin: string): ExternalDepConfig {
  if (!isPlainObject(cfg)) {
    throw typeErr(origin, `config must be an object with path, requires, mode, materialize (got: ${typeof cfg})`);
  }
  const keys = Object.keys(cfg).sort();
  if (keys.join(",") !== "materialize,mode,path,requires") {
    throw typeErr(origin, `config must have exactly path, requires, mode, materialize (got: ${keys.join(", ")})`);
  }
  const path = cfg.path;
  if (typeof path !== "string" || path.length === 0) {
    throw typeErr(origin, `config.path must be a non-empty string`);
  }
  if (path.includes("\\")) {
    throw typeErr(origin, `config.path '${path}' must use forward slashes (project-relative POSIX form)`);
  }
  if (isAbsolute(path) || path.startsWith("/")) {
    throw typeErr(origin, `config.path '${path}' must be project-relative, not absolute`);
  }
  const segments = path.split("/").filter((p) => p.length > 0);
  if (segments.length === 0) throw typeErr(origin, `config.path is empty`);
  if (segments.some((p) => p === ".." || p === ".")) {
    throw typeErr(origin, `config.path '${path}' must not contain '.' or '..' segments (no traversal)`);
  }
  const requires = cfg.requires;
  if (!Array.isArray(requires) || requires.length === 0) {
    throw typeErr(origin, `config.requires must be a non-empty array of env-style key names`);
  }
  const seen = new Set<string>();
  for (let i = 0; i < requires.length; i++) {
    const k = requires[i];
    if (typeof k !== "string" || !ENV_KEY_RE.test(k)) {
      throw typeErr(
        origin,
        `config.requires[${i}] must be an env-style key name ([A-Za-z_][A-Za-z0-9_]*, non-empty; got: ${JSON.stringify(k)})`,
      );
    }
    if (seen.has(k)) throw typeErr(origin, `config.requires declares duplicate key '${k}'`);
    seen.add(k);
  }
  if (!(DEP_CONFIG_MODES as readonly string[]).includes(cfg.mode as never)) {
    throw typeErr(
      origin,
      `config.mode must be one of [${DEP_CONFIG_MODES.join(", ")}] (got: ${JSON.stringify(cfg.mode)})`,
    );
  }
  if (!(DEP_CONFIG_MATERIALIZATIONS as readonly string[]).includes(cfg.materialize as never)) {
    throw typeErr(
      origin,
      `config.materialize must be one of [${DEP_CONFIG_MATERIALIZATIONS.join(", ")}] (got: ${JSON.stringify(cfg.materialize)})`,
    );
  }
  return {
    path: path as string,
    requires: requires as string[],
    mode: cfg.mode as ExternalDepConfigMode,
    materialize: cfg.materialize as ExternalDepConfigMaterialization,
  };
}

/** Shell metacharacters — the command templates are tokenized and executed as an
 *  argv array with NO shell, so any of these would either be inert or hostile;
 *  reject them outright (design §5: tests never need them, manifests never carry
 *  them legitimately). */
// `{`/`}` are deliberately NOT metacharacters here — the {pin}/{repo}/{dir}
// placeholders need them. `(`/`)`/`[`/`]` are inert in the shell-free argv
// form (no shell ever parses them); the genuinely dangerous shapes — command
// separators, redirects, and expansion (`$`, backtick) — are all rejected.
const SHELL_META_RE = /[;&|><`$\n\r]/;

/**
 * Tokenize a validated command template into an argv array (whitespace-split,
 * single/double-quote aware). The caller validates metacharacter-freeness first.
 */
export function tokenizeCommand(cmd: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let hasToken = false;
  for (const ch of cmd) {
    if (quote) {
      if (ch === quote) {
        quote = null;
        continue;
      }
      current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken || current) {
        tokens.push(current);
        current = "";
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (current || hasToken) tokens.push(current);
  return tokens;
}

function validateCommandTemplate(cmd: string, field: string, origin: string): void {
  if (!cmd || typeof cmd !== "string") throw typeErr(origin, `${field} must be a non-empty string`);
  if (SHELL_META_RE.test(cmd)) {
    throw typeErr(
      origin,
      `${field} contains shell metacharacters — commands run as a shell-free argv array; remove ';|&><\`$()[]{}' and whitespace-free quoting hacks`,
    );
  }
}

// T-20261108-002 (port of co-work #38 / LOCAL-PATCH U-20261107-002): bounded
// non-git admission — deterministic package-manager/download tools only, so
// no interpreter (`-c`-style code) injection surface opens. Multi-step
// sequences (download → extract) are NOT admitted as templates; the executor
// itself verifies the `checksum` field for every non-git install and fails
// closed without it. Every git-based rule below is unchanged.
const NON_GIT_INSTALL_ARGV0 = ["bun", "npm", "curl", "wget"] as const;

/** Semver-looking pin for non-git entries: npm registry versions (`4.24.51`)
 *  and GitHub release tags (`v0.8.7`) share the v?MAJOR.MINOR.PATCH shape. */
const NON_GIT_PIN_RE = /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/** npm dist-integrity form (`sha512-<base64>`) or a 64-hex sha256 (release asset). */
const CHECKSUM_RE = /^(?:sha512-[A-Za-z0-9+/]+={0,2}|[0-9a-f]{64})$/;

function validateChecksum(checksum: string, origin: string): void {
  if (!CHECKSUM_RE.test(checksum)) {
    throw typeErr(
      origin,
      `checksum must be an npm dist-integrity string ('sha512-<base64>') or a 64-hex sha256 (got: ${JSON.stringify(checksum)})`,
    );
  }
}

/** Classify an install template's argv[0]: 'git' (v1 semantics, unchanged) or
 *  'non-git' (allowlisted deterministic tool). Anything else is rejected — this
 *  is the extension's single admission gate (v1 rejected all non-git outright). */
export function classifyInstallArgv0(cmd: string, origin: string): "git" | "non-git" {
  const argv0 = tokenizeCommand(cmd)[0] ?? "";
  if (argv0 === "git") return "git";
  if ((NON_GIT_INSTALL_ARGV0 as readonly string[]).includes(argv0)) return "non-git";
  throw typeErr(
    origin,
    `install must invoke git or an allowlisted deterministic non-git tool [${NON_GIT_INSTALL_ARGV0.join(", ")}] (argv[0]='${argv0 || "<empty>"}')`,
  );
}

/**
 * Resolve the {pin}/{repo}/{dir} placeholders of an `install` template into an
 * argv array (D1: "placeholders resolved"). `dir` becomes the ABSOLUTE install
 * path under projectDir. argv[0] must be `git` — validation, pin checks and the
 * update pass are git-semantics only this round (design §6).
 */
export function resolveInstallArgv(
  entry: Pick<GitExternalDepEntry, "id" | "install" | "pin" | "repo" | "install_dir">,
  projectDir: string,
): string[] {
  validateCommandTemplate(entry.install, "install", entry.id);
  const dirAbs = resolve(projectDir, entry.install_dir);
  const argv = tokenizeCommand(entry.install).map((tok) =>
    tok
      .replace(/\{pin\}/g, entry.pin)
      .replace(/\{repo\}/g, entry.repo)
      .replace(/\{dir\}/g, dirAbs),
  );
  if (argv.length === 0) {
    throw typeErr(entry.id, `install template resolves to an empty command`);
  }
  if (classifyInstallArgv0(entry.install, entry.id) === "git") {
    if (!/\{pin\}/.test(entry.install) || !/\{repo\}/.test(entry.install) || !/\{dir\}/.test(entry.install)) {
      throw typeErr(
        entry.id,
        `install template must contain {pin}, {repo} and {dir} placeholders (got: '${entry.install}')`,
      );
    }
  } else if (!/\{pin\}/.test(entry.install) || !/\{dir\}/.test(entry.install)) {
    throw typeErr(
      entry.id,
      `non-git install template must contain {pin} and {dir} placeholders ({repo} is optional for registry pins; got: '${entry.install}')`,
    );
  }
  return argv;
}

/** Tokenize + validate a `compatibility_test` template into an argv array. */
export function resolveCompatTestArgv(
  entry: Pick<ExternalDepEntry, "compatibility_test" | "id">,
  origin = "",
): string[] {
  const cmd = entry.compatibility_test ?? "";
  if (!cmd) throw typeErr(origin || entry.id || "", "compatibility_test is not set");
  validateCommandTemplate(cmd, "compatibility_test", origin || entry.id || "");
  return tokenizeCommand(cmd);
}

/**
 * Parse + strictly validate a manifest document (D1; v2 per standard §5.2).
 * Throws with a precise message on any schema drift — upgrade validates before
 * running the pass. Accepts schema v1 (legacy; the v2 contract fields are
 * rejected as unknown there) and v2 (contract fields required). R3 (standard
 * Addendum A.2): an install_dir collision between entries is a parse error.
 */
export function parseExternalDepsManifest(
  raw: string,
  origin = "",
  opts: { allowLocalRepos?: boolean } = {},
): ExternalDepsManifest {
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch (err) {
    throw typeErr(origin, `invalid JSON — ${(err as Error).message}`);
  }
  if (!isPlainObject(doc)) throw typeErr(origin, "top level must be a JSON object");

  const unknownTop = Object.keys(doc).filter(
    (k) => k !== "schema_version" && k !== "dependencies" && k !== ALLOWED_TOP_LEVEL_DOC_KEY,
  );
  if (unknownTop.length > 0) {
    throw typeErr(
      origin,
      `unknown top-level field(s): ${unknownTop.join(", ")} (allowed: schema_version, dependencies${ALLOWED_TOP_LEVEL_DOC_KEY ? `, ${ALLOWED_TOP_LEVEL_DOC_KEY}` : ""})`,
    );
  }
  if (!(SUPPORTED_SCHEMA_VERSIONS as readonly unknown[]).includes(doc.schema_version)) {
    throw typeErr(
      origin,
      `schema_version must be one of [${SUPPORTED_SCHEMA_VERSIONS.join(", ")}] (got: ${JSON.stringify(doc.schema_version)})`,
    );
  }
  const schemaVersion = doc.schema_version as ExternalDepsSchemaVersion;
  const allowedFields: readonly string[] = schemaVersion === 2 ? ENTRY_FIELDS_V2 : ENTRY_FIELDS_V1;
  if (!Array.isArray(doc.dependencies)) throw typeErr(origin, "dependencies must be an array");

  const seen = new Set<string>();
  const dependencies: ExternalDepEntry[] = doc.dependencies.map((rawEntry, i) => {
    const at = `entry[${i}]`;
    if (!isPlainObject(rawEntry)) throw typeErr(origin, `${at} must be an object`);
    const entryType = rawEntry.type === undefined ? "git" : rawEntry.type;
    if (entryType !== "git" && entryType !== "image") {
      throw typeErr(origin, `${at}: type must be 'git' or 'image' (got: ${JSON.stringify(rawEntry.type)})`);
    }
    if (entryType === "image" && schemaVersion !== 2) {
      throw typeErr(origin, `${at}: 'type: image' requires schema v2 (got: v${schemaVersion})`);
    }
    const allowedFields: readonly string[] =
      entryType === "image" ? ENTRY_FIELDS_IMAGE : schemaVersion === 2 ? ENTRY_FIELDS_V2 : ENTRY_FIELDS_V1;
    const unknown = Object.keys(rawEntry).filter((k) => !allowedFields.includes(k));
    if (unknown.length > 0) {
      throw typeErr(
        origin,
        `${at}: unknown field(s) for ${entryType === "image" ? "image " : ""}schema v${schemaVersion}: ${unknown.join(", ")} (allowed: ${allowedFields.join(", ")})`,
      );
    }
    const required =
      entryType === "image"
        ? REQUIRED_IMAGE_FIELDS
        : schemaVersion === 2
          ? [...REQUIRED_ENTRY_FIELDS, ...REQUIRED_ENTRY_FIELDS_V2_EXTRA]
          : REQUIRED_ENTRY_FIELDS;
    for (const f of required) {
      if (typeof rawEntry[f] !== "string" || (rawEntry[f] as string).length === 0) {
        throw typeErr(
          origin,
          `${at}: field '${f}' must be a non-empty string${REQUIRED_ENTRY_FIELDS_V2_EXTRA.includes(f) && entryType !== "image" ? " (required since schema v2 — standard §5.2)" : ""}`,
        );
      }
    }
    const id = rawEntry.id as string;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) {
      throw typeErr(origin, `${at}: id '${id}' must match [A-Za-z0-9][A-Za-z0-9._-]*`);
    }
    if (seen.has(id)) throw typeErr(origin, `${at}: duplicate id '${id}' (merge key must be unique)`);
    seen.add(id);
    if (rawEntry.propagation !== "never") {
      throw typeErr(
        origin,
        `${at}: propagation must be one of [${PROPAGATION_VALUES.join(", ")}] (got: ${JSON.stringify(rawEntry.propagation)})`,
      );
    }
    if (entryType === "image") {
      const image = rawEntry.image as string;
      const pin = rawEntry.pin as string;
      const lastSegment = image.split("/").pop() ?? "";
      if (lastSegment.includes(":") || lastSegment.includes("@")) {
        throw typeErr(origin, `${at}: image '${image}' must NOT carry a tag or digest — use the pin and digest fields`);
      }
      if (!IMAGE_REFERENCE_RE.test(image)) {
        throw typeErr(
          origin,
          `${at}: image '${image}' must be a lower-case registry/namespace/name reference (no scheme, no tag)`,
        );
      }
      if (pin.toLowerCase() === "latest") {
        throw typeErr(origin, `${at}: pin '${pin}' must be a release tag — 'latest' is not a contract`);
      }
      if (!IMAGE_TAG_RE.test(pin)) {
        throw typeErr(origin, `${at}: pin '${pin}' must be a container image tag ([A-Za-z0-9_][A-Za-z0-9_.-]{0,127})`);
      }
      if (rawEntry.digest !== undefined) {
        if (typeof rawEntry.digest !== "string" || !IMAGE_DIGEST_RE.test(rawEntry.digest)) {
          throw typeErr(origin, `${at}: digest must be 'sha256:<64 hex>' (got: ${JSON.stringify(rawEntry.digest)})`);
        }
      }
      if (rawEntry.usage !== "as-is") {
        throw typeErr(
          origin,
          `${at}: usage must be one of [${USAGE_VALUES.join(", ")}] (got: ${JSON.stringify(rawEntry.usage)}) — the image is consumed as-is (standard §4.3)`,
        );
      }
      validateInstallDir(rawEntry.adapter as string, `${at} (${id}) adapter`);
      const entry: ImageExternalDepEntry = {
        id,
        type: "image",
        image,
        pin,
        propagation: rawEntry.propagation as ExternalDepPropagation,
        license: (rawEntry.license as string).trim(),
        usage: "as-is",
        adapter: rawEntry.adapter as string,
      };
      if (typeof rawEntry.digest === "string") entry.digest = rawEntry.digest;
      if (typeof rawEntry.consumer === "string" && rawEntry.consumer.length > 0) entry.consumer = rawEntry.consumer;
      if (typeof rawEntry.compatibility_test === "string" && rawEntry.compatibility_test.length > 0) {
        validateCommandTemplate(rawEntry.compatibility_test, "compatibility_test", `${at} (${id})`);
        entry.compatibility_test = rawEntry.compatibility_test;
      }
      if (rawEntry.license_decision !== undefined) {
        if (typeof rawEntry.license_decision !== "string" || !LICENSE_DECISION_RE.test(rawEntry.license_decision)) {
          throw typeErr(
            origin,
            `${at}: license_decision must match DEC-YYYYMMDD-NN or ADR-NNNN (got: ${JSON.stringify(rawEntry.license_decision)})`,
          );
        }
        entry.license_decision = rawEntry.license_decision;
      }
      if (rawEntry.market_scope !== undefined) {
        const ms = rawEntry.market_scope;
        if (!Array.isArray(ms) || ms.length === 0) {
          throw typeErr(
            origin,
            `${at}: market_scope must be a non-empty array — omit the field for a market-neutral entry`,
          );
        }
        for (let m = 0; m < ms.length; m++) {
          const v = ms[m];
          if (typeof v !== "string" || v.trim().length === 0) {
            throw typeErr(origin, `${at}: market_scope[${m}] must be a non-empty string (got: ${JSON.stringify(v)})`);
          }
        }
        entry.market_scope = ms as string[];
      }
      if (rawEntry.config !== undefined) {
        entry.config = validateConfigDeclaration(rawEntry.config, `${at} (${id}) config`);
      }
      return entry;
    }
    validateRepoUrl(rawEntry.repo as string, `${at} (${id})`, opts.allowLocalRepos === true);
    validateInstallDir(rawEntry.install_dir as string, `${at} (${id})`);
    validateCommandTemplate(rawEntry.install as string, "install", `${at} (${id})`);
    // T-20261108-002 pin check: non-git pins must be semver-looking (npm
    // registry version or GitHub release tag); git entries keep the v1
    // free-form tag pin (their drift tripwire is the 40-hex commit below).
    if (
      classifyInstallArgv0(rawEntry.install as string, `${at} (${id})`) === "non-git" &&
      !NON_GIT_PIN_RE.test(rawEntry.pin as string)
    ) {
      throw typeErr(
        origin,
        `${at}: non-git pin '${rawEntry.pin}' must look like an npm registry version or a GitHub release tag (v?MAJOR.MINOR.PATCH)`,
      );
    }
    if (
      rawEntry.commit !== undefined &&
      (typeof rawEntry.commit !== "string" || !/^[0-9a-f]{40}$/.test(rawEntry.commit))
    ) {
      throw typeErr(origin, `${at}: commit must be a 40-hex sha (got: ${JSON.stringify(rawEntry.commit)})`);
    }
    if (rawEntry.checksum !== undefined && rawEntry.checksum !== null) {
      if (typeof rawEntry.checksum !== "string" || rawEntry.checksum.length === 0) {
        throw typeErr(origin, `${at}: checksum must be a non-empty string when present`);
      }
      validateChecksum(rawEntry.checksum, `${at} (${id})`);
    }
    if (rawEntry.compatibility_test !== undefined && rawEntry.compatibility_test !== null) {
      if (typeof rawEntry.compatibility_test !== "string" || rawEntry.compatibility_test.length === 0) {
        throw typeErr(origin, `${at}: compatibility_test must be a non-empty string when present`);
      }
      validateCommandTemplate(rawEntry.compatibility_test, "compatibility_test", `${at} (${id})`);
    }
    const entry: ExternalDepEntry = {
      id,
      repo: rawEntry.repo as string,
      pin: rawEntry.pin as string,
      install: rawEntry.install as string,
      install_dir: rawEntry.install_dir as string,
      propagation: rawEntry.propagation as ExternalDepPropagation,
    };
    if (typeof rawEntry.commit === "string") entry.commit = rawEntry.commit;
    if (typeof rawEntry.checksum === "string") entry.checksum = rawEntry.checksum;
    if (typeof rawEntry.consumer === "string" && rawEntry.consumer.length > 0) entry.consumer = rawEntry.consumer;
    if (typeof rawEntry.compatibility_test === "string" && rawEntry.compatibility_test.length > 0)
      entry.compatibility_test = rawEntry.compatibility_test;

    if (schemaVersion === 2) {
      // license: any non-empty string parses — the POLICY (evaluateLicensePolicy)
      // classifies it, and unknown ids deny (fail closed, standard §5.4).
      entry.license = (rawEntry.license as string).trim();
      if (rawEntry.usage !== "as-is") {
        throw typeErr(
          origin,
          `${at}: usage must be one of [${USAGE_VALUES.join(", ")}] (got: ${JSON.stringify(rawEntry.usage)}) — the clone is read-only (standard §4.3)`,
        );
      }
      entry.usage = "as-is";
      validateInstallDir(rawEntry.adapter as string, `${at} (${id}) adapter`);
      entry.adapter = rawEntry.adapter as string;
      if (rawEntry.excluded_components !== undefined) {
        if (!Array.isArray(rawEntry.excluded_components))
          throw typeErr(origin, `${at}: excluded_components must be an array`);
        entry.excluded_components = rawEntry.excluded_components.map((c, j) => {
          if (!isPlainObject(c)) throw typeErr(origin, `${at}: excluded_components[${j}] must be an object`);
          const keys = Object.keys(c).sort();
          if (keys.join(",") !== "license,name,reason") {
            throw typeErr(
              origin,
              `${at}: excluded_components[${j}] must have exactly name, license, reason (got: ${keys.join(", ")})`,
            );
          }
          for (const k of ["name", "license", "reason"]) {
            if (typeof c[k] !== "string" || (c[k] as string).trim().length === 0) {
              throw typeErr(origin, `${at}: excluded_components[${j}].${k} must be a non-empty string`);
            }
          }
          return { name: c.name as string, license: c.license as string, reason: c.reason as string };
        });
      }
      if (rawEntry.license_decision !== undefined) {
        if (typeof rawEntry.license_decision !== "string" || !LICENSE_DECISION_RE.test(rawEntry.license_decision)) {
          throw typeErr(
            origin,
            `${at}: license_decision must match DEC-YYYYMMDD-NN or ADR-NNNN (got: ${JSON.stringify(rawEntry.license_decision)})`,
          );
        }
        entry.license_decision = rawEntry.license_decision;
      }
      // market_scope (T-20261121-001, standard Addendum C): advisory metadata,
      // nothing gates on it. Shape-only validation here — unknown VALUES are
      // accepted (new-market flexibility) and WARNed by verify check V10.
      if (rawEntry.market_scope !== undefined) {
        const ms = rawEntry.market_scope;
        if (!Array.isArray(ms)) {
          throw typeErr(
            origin,
            `${at}: market_scope must be an array of market-scope strings (got: ${JSON.stringify(ms)})`,
          );
        }
        if (ms.length === 0) {
          throw typeErr(
            origin,
            `${at}: market_scope must be a non-empty array — omit the field for a market-neutral entry`,
          );
        }
        for (let m = 0; m < ms.length; m++) {
          const v = ms[m];
          if (typeof v !== "string" || v.trim().length === 0) {
            throw typeErr(origin, `${at}: market_scope[${m}] must be a non-empty string (got: ${JSON.stringify(v)})`);
          }
        }
        entry.market_scope = ms as string[];
      }
      // config (v1.5.0, T-20261129-001, design D1): optional external-LLM
      // config declaration, strict-validated. Dormant — no current entry
      // declares it (design G6).
      if (rawEntry.config !== undefined) {
        entry.config = validateConfigDeclaration(rawEntry.config, `${at} (${id}) config`);
      }
    }
    return entry;
  });

  // Cross-entry rules: adapter AND config.path outside every install_dir;
  // R3 collisions.
  const installDirs = dependencies.filter(isGitDep).map((d) => normalizeRel(d.install_dir));
  for (const dep of dependencies) {
    if (dep.adapter && isUnderAnyInstallDir(normalizeRel(dep.adapter), installDirs)) {
      throw typeErr(
        origin,
        `entry '${dep.id}': adapter '${dep.adapter}' sits under an install_dir — the adapter is OUR file and must live outside every external clone (standard §5.2)`,
      );
    }
    if (dep.config && isUnderAnyInstallDir(normalizeRel(dep.config.path), installDirs)) {
      throw typeErr(
        origin,
        `entry '${dep.id}': config.path '${dep.config.path}' sits under an install_dir — the config file is OUR file (the single on-disk copy of the secret) and must live outside every external clone (D1/D2, design 2026-11-28-external-llm-config)`,
      );
    }
  }
  const collision = findInstallDirCollision(dependencies.filter(isGitDep));
  if (collision) throw typeErr(origin, collision);

  return { schema_version: schemaVersion, dependencies };
}

function normalizeRel(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+$/, "");
}

/**
 * R3 collision rule (standard Addendum A.2) — returns a message for the FIRST
 * collision, or null. Two entries collide when their install_dirs are equal or
 * nested, or when one entry's install_dir sits on (or under / over) another
 * entry's conventional path `external/<other-id>`.
 */
export function findInstallDirCollision(
  deps: ReadonlyArray<Pick<GitExternalDepEntry, "id" | "install_dir">>,
): string | null {
  const overlaps = (a: string, b: string): boolean => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
  for (let i = 0; i < deps.length; i++) {
    const a = normalizeRel(deps[i].install_dir);
    for (let j = 0; j < deps.length; j++) {
      if (i === j) continue;
      const b = normalizeRel(deps[j].install_dir);
      if (j > i && overlaps(a, b)) {
        return `install_dir collision: '${deps[i].id}' (${a}) and '${deps[j].id}' (${b}) overlap — registration refused (R3, DEC-20261107-02)`;
      }
      const conventional = `external/${deps[j].id}`;
      if (overlaps(a, conventional) && b !== conventional) {
        return `install_dir collision: '${deps[i].id}' (${a}) occupies '${conventional}', the conventional path of entry '${deps[j].id}' — registration refused (R3, DEC-20261107-02)`;
      }
    }
  }
  return null;
}

/**
 * Variant seeds EXTEND the common seed (D1): merge on `id`, variant may add
 * entries, not redefine L1 semantics. File-level overlay (variant file wins)
 * already happened upstream of this function for delivered manifests; this
 * merge exists for the seed-composition path and tests. On an id collision the
 * variant entry wins (the variant's template file is authoritative for that id).
 * The merged schema version is the higher of the two inputs.
 */
export function mergeExternalDepsManifests(
  common: ExternalDepsManifest,
  variant: ExternalDepsManifest | null,
): ExternalDepsManifest {
  if (!variant) return { schema_version: common.schema_version, dependencies: [...common.dependencies] };
  const byId = new Map<string, ExternalDepEntry>();
  for (const dep of common.dependencies) byId.set(dep.id, dep);
  for (const dep of variant.dependencies) byId.set(dep.id, dep);
  const schema_version = Math.max(common.schema_version, variant.schema_version) as ExternalDepsSchemaVersion;
  return { schema_version, dependencies: [...byId.values()] };
}

// ── License policy (standard §5.4 + Addendum A.1 — R2, DEC-20261107-02) ───────

/**
 * THE single source of truth for the license gate. Ids are matched
 * case-insensitively. Anything not listed is DENY (fail closed). A change here
 * is a reviewed L1 release with a decision record — never a per-project edit.
 */
export const EXTERNAL_DEP_LICENSE_POLICY = {
  allow: [
    "MIT",
    "MIT-0",
    "BSD-2-Clause",
    "BSD-3-Clause",
    "Apache-2.0",
    "ISC",
    "0BSD",
    "Zlib",
    "Unlicense",
    "CC0-1.0",
    "PSF-2.0",
    "BSL-1.0",
  ],
  review: ["MPL-2.0", "LGPL-2.1-only", "LGPL-2.1-or-later", "LGPL-3.0-only", "LGPL-3.0-or-later", "EPL-2.0"],
  /** GPL used ONLY as a separate process — admitted only with a decision record
   *  attesting standalone use; without one it is linking GPL (deny). */
  reviewStandalone: ["GPL-2.0-only", "GPL-2.0-or-later", "GPL-3.0-only", "GPL-3.0-or-later"],
  /** Named for clarity in messages; every unlisted id is deny regardless. */
  denyExamples: ["AGPL-3.0-only", "AGPL-3.0-or-later", "SSPL-1.0", "BUSL-1.1", "NOASSERTION"],
} as const;

export type LicenseClass = "allow" | "review" | "review-standalone" | "deny";
const CLASS_RANK: Record<LicenseClass, number> = { allow: 0, review: 1, "review-standalone": 2, deny: 3 };

/** Classify ONE SPDX id (no operators). */
export function classifyLicenseId(id: string): LicenseClass {
  const k = id.trim().toLowerCase();
  const inList = (list: readonly string[]) => list.some((x) => x.toLowerCase() === k);
  if (inList(EXTERNAL_DEP_LICENSE_POLICY.allow)) return "allow";
  if (inList(EXTERNAL_DEP_LICENSE_POLICY.review)) return "review";
  if (inList(EXTERNAL_DEP_LICENSE_POLICY.reviewStandalone)) return "review-standalone";
  return "deny";
}

/**
 * Classify an SPDX id or expression (standard §5.4): `OR` takes the MOST
 * permissive member; `AND` / `WITH` (or a mix) take the STRICTEST member. The
 * token after `WITH` is an exception id, not a license, and is not classified.
 */
export function classifyLicenseExpression(expr: string): { class: LicenseClass; members: string[] } {
  const tokens = expr.replace(/[()]/g, " ").split(/\s+/).filter(Boolean);
  const members: string[] = [];
  const ops = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    const up = tokens[i].toUpperCase();
    if (up === "OR" || up === "AND" || up === "WITH") {
      ops.add(up);
      if (up === "WITH") i++; // skip the exception id
      continue;
    }
    members.push(tokens[i]);
  }
  if (members.length === 0) return { class: "deny", members };
  const classes = members.map(classifyLicenseId);
  const onlyOr = ops.size === 1 && ops.has("OR");
  const pick = onlyOr
    ? classes.reduce((a, b) => (CLASS_RANK[a] <= CLASS_RANK[b] ? a : b))
    : classes.reduce((a, b) => (CLASS_RANK[a] >= CLASS_RANK[b] ? a : b));
  return { class: pick, members };
}

export type GateSeverity = "pass" | "warn" | "fail";

export interface LicenseVerdict {
  id: string;
  license: string | null;
  class: LicenseClass | null;
  severity: GateSeverity;
  message: string;
}

/** Apply the license gate to one entry (standard §5.4 / Addendum A.1). */
/** Licenses admitted as `review-standalone` ONLY for image-shaped entries: the
 *  image runs as a separate service over a network boundary, so AGPL/GPL never
 *  link into this project's process (co-security DEC-20261119-02 boundary). A
 *  decision record is still required. */
const IMAGE_REVIEW_STANDALONE = new Set([
  "agpl-3.0",
  "agpl-3.0-only",
  "agpl-3.0-or-later",
  "gpl-2.0-only",
  "gpl-2.0-or-later",
  "gpl-3.0-only",
  "gpl-3.0-or-later",
  // DEC-20261224-03: an unmodified, private, internal-only image. Offering it to
  // outside customers is not covered and needs a legal review first.
  "sspl-1.0",
]);

export function evaluateLicensePolicy(
  entry: Pick<ExternalDepEntry, "id" | "license" | "license_decision"> & { type?: ExternalDepType },
): LicenseVerdict {
  if (!entry.license) {
    return {
      id: entry.id,
      license: null,
      class: null,
      severity: "fail",
      message: `${entry.id}: license undeclared — migrate the manifest to schema v2 and declare the SPDX license (standard §5.2)`,
    };
  }
  const classified = classifyLicenseExpression(entry.license);
  let cls = classified.class;
  if (
    entry.type === "image" &&
    cls === "deny" &&
    classified.members.length > 0 &&
    classified.members.every((m) => IMAGE_REVIEW_STANDALONE.has(m.toLowerCase()))
  ) {
    cls = "review-standalone";
  }
  const decided = typeof entry.license_decision === "string" && entry.license_decision.length > 0;
  switch (cls) {
    case "allow":
      return {
        id: entry.id,
        license: entry.license,
        class: cls,
        severity: "pass",
        message: `${entry.id}: ${entry.license} — allow`,
      };
    case "review":
      return decided
        ? {
            id: entry.id,
            license: entry.license,
            class: cls,
            severity: "pass",
            message: `${entry.id}: ${entry.license} — review class, admitted by ${entry.license_decision}`,
          }
        : {
            id: entry.id,
            license: entry.license,
            class: cls,
            severity: "warn",
            message: `${entry.id}: ${entry.license} — review class without license_decision (record a decision and set license_decision)`,
          };
    case "review-standalone":
      return decided
        ? {
            id: entry.id,
            license: entry.license,
            class: cls,
            severity: "pass",
            message: `${entry.id}: ${entry.license} — ${entry.type === "image" ? "separate-service AGPL/GPL/SSPL" : "standalone-process GPL"}, admitted by ${entry.license_decision}`,
          }
        : {
            id: entry.id,
            license: entry.license,
            class: cls,
            severity: "fail",
            message: `${entry.id}: ${entry.license} — ${entry.type === "image" ? "AGPL/GPL/SSPL image" : "GPL"} without a license_decision attesting ${entry.type === "image" ? "separate-service use" : "separate-process use"} is treated as linking (deny; R2, DEC-20261107-02)`,
          };
    default:
      return {
        id: entry.id,
        license: entry.license,
        class: "deny",
        severity: "fail",
        message: `${entry.id}: ${entry.license} — deny class (AGPL / linking GPL / SSPL source / BUSL / NOASSERTION / unknown id); no manifest override — only a reviewed change to EXTERNAL_DEP_LICENSE_POLICY can admit it`,
      };
  }
}

/**
 * R3 install-dir convention (standard Addendum A.2): install_dir must be
 * exactly `external/<id>`. A NEW entry (no recorded commit) that breaks it
 * FAILs (registration refused); an installed entry is grandfathered (WARN).
 */
export function evaluateInstallDirConvention(entry: Pick<GitExternalDepEntry, "id" | "install_dir" | "commit">): {
  severity: GateSeverity;
  message: string;
} {
  const expected = `external/${entry.id}`;
  if (normalizeRel(entry.install_dir) === expected)
    return { severity: "pass", message: `${entry.id}: install_dir ${expected}` };
  if (entry.commit) {
    return {
      severity: "warn",
      message: `${entry.id}: install_dir '${entry.install_dir}' is not ${expected} — grandfathered (already installed); move it on the next pin change`,
    };
  }
  return {
    severity: "fail",
    message: `${entry.id}: install_dir '${entry.install_dir}' is not ${expected} — a new entry must use the convention; registration refused (R3, DEC-20261107-02)`,
  };
}

/**
 * E5 pre-install gate (standard §5.4): the license gate and the R3 convention
 * combined. `ok=false` means the entry must NOT be cloned.
 */
export function preInstallGate(entry: ExternalDepEntry): { ok: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const lic = evaluateLicensePolicy(entry);
  if (lic.severity === "fail") reasons.push(lic.message);
  if (isGitDep(entry)) {
    const conv = evaluateInstallDirConvention(entry);
    if (conv.severity === "fail") reasons.push(conv.message);
  }
  return { ok: reasons.length === 0, reasons };
}

/** Docker CLI adapter (argv array only, no shell) — used by the image arm. */
function docker(
  args: string[],
  timeoutMs = 600_000,
): { ok: boolean; status: number | null; stdout: string; stderr: string } {
  const r = spawnSync("docker", args, { encoding: "utf8", timeout: timeoutMs });
  return {
    ok: r.status === 0 && !r.error,
    status: r.status,
    stdout: (r.stdout ?? "").trim(),
    stderr: (r.stderr ?? (r.error ? String(r.error) : "")).trim(),
  };
}

/** The manifest-list digest the tag points to now (what Docker records), or
 *  undefined when it cannot be read (no buildx, registry unreachable). */
export function readTagDigest(entry: Pick<ImageExternalDepEntry, "image" | "pin">): string | undefined {
  const r = docker(
    ["buildx", "imagetools", "inspect", `${entry.image}:${entry.pin}`, "--format", "{{.Manifest.Digest}}"],
    60_000,
  );
  return r.ok && IMAGE_DIGEST_RE.test(r.stdout) ? r.stdout : undefined;
}

function movedTagMessage(entry: ImageExternalDepEntry, current: string): string {
  return `${entry.id}: ${entry.image}:${entry.pin} now points to ${current}, but the recorded digest is ${entry.digest} — the tag moved; review it, then run 'bun scripts/external-deps.ts install --id ${entry.id} --accept-digest'`;
}

/**
 * Image arm of `install` (2026-12-06). With a recorded digest, that digest is what gets
 * pulled, and a tag that points elsewhere stops the install. Without one, the pinned tag is
 * pulled and its digest recorded. `acceptDigest` records the tag's current digest instead.
 * No clone, no install_dir, no upstream edit — the image is consumed as published (design
 * docs/designs/2026-12-06-external-deps-image-type-design.md).
 */
export function installImageDependency(
  entry: ImageExternalDepEntry,
  opts: { acceptDigest?: boolean } = {},
): InstallOutcome {
  const pinned = opts.acceptDigest ? undefined : entry.digest;
  const current = readTagDigest(entry);
  if (pinned && current && current !== pinned) return { status: "failed", error: movedTagMessage(entry, current) };
  const ref = pinned ? `${entry.image}@${pinned}` : `${entry.image}:${entry.pin}`;
  const inspectArgs = ["image", "inspect", "--format", "{{index .RepoDigests 0}}", ref];
  const pre = docker(inspectArgs, 60_000);
  const pull = docker(["pull", ref]);
  if (!pull.ok) {
    return {
      status: "failed",
      error: `docker pull ${ref} failed: ${pull.stderr || `exit ${pull.status}`} — is Docker installed and the registry reachable?`,
    };
  }
  const status = pre.ok ? "refreshed" : "installed";
  if (pinned) return { status, digest: pinned };
  let digest = current;
  if (!digest) {
    const inspect = docker(inspectArgs, 60_000);
    digest = inspect.ok ? /@(sha256:[a-f0-9]{64})/.exec(inspect.stdout)?.[1] : undefined;
  }
  if (opts.acceptDigest && !digest) {
    return { status: "failed", error: `${entry.id}: no digest could be read for ${ref} — the record is unchanged` };
  }
  return { status, digest };
}

// ── Git subprocess helpers (argv-array only — no shell, ever) ──────────────────

export interface GitResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

/** Run git with an argv array; never a shell. `timeoutMs` guards network calls. */
export function git(args: string[], opts: { cwd?: string; timeoutMs?: number } = {}): GitResult {
  const r = spawnSync("git", args, { cwd: opts.cwd, encoding: "utf8", timeout: opts.timeoutMs ?? 120_000 });
  return {
    ok: r.status === 0 && !r.error,
    stdout: (r.stdout ?? "").trim(),
    stderr: (r.stderr ?? (r.error ? String(r.error) : "")).trim(),
  };
}

// ── Install (D2) ───────────────────────────────────────────────────────────────

export interface InstallOutcome {
  status: "installed" | "refreshed" | "failed";
  commit?: string;
  /** Resolved image digest (image entries only; advisory tripwire). */
  digest?: string;
  error?: string;
}

// ── Install integrity ──────────────────────────────────────────────────────────

const SHA256_RE = /^[0-9a-f]{64}$/;
const DOWNLOAD_OUTPUT_FLAGS: Record<string, string[]> = {
  curl: ["--output", "-o"],
  wget: ["--output-document", "-O"],
};

/** The pin and commit the project manifest records for `id`, when readable. */
function recordedManifestRow(
  projectDir: string,
  id: string,
): { pin?: unknown; commit?: unknown; checksum?: unknown } | undefined {
  try {
    const doc = JSON.parse(readFileSync(join(projectDir, "external-deps.json"), "utf8")) as {
      dependencies?: Array<{ id?: unknown; pin?: unknown; commit?: unknown; checksum?: unknown }>;
    };
    return doc.dependencies?.find((d) => d.id === id);
  } catch {
    return undefined;
  }
}

/**
 * The commit a git install must resolve to. A pin-move caller overrides `pin`
 * and leaves the old pin's `commit` on the entry; that stale value says nothing
 * about the new tag. Any other recorded commit is binding.
 */
function expectedCommit(entry: GitExternalDepEntry, projectDir: string): string | undefined {
  if (!entry.commit) return undefined;
  const row = recordedManifestRow(projectDir, entry.id);
  if (row && row.pin !== entry.pin && row.commit === entry.commit) return undefined;
  return entry.commit;
}

function commitMismatch(entry: GitExternalDepEntry, expected: string, actual: string): InstallOutcome {
  return {
    status: "failed",
    error: `refused: tag ${entry.pin} resolves to ${actual}, but the recorded commit is ${expected} — the tag may have been moved upstream; verify the source before changing the recorded commit`,
  };
}

/** Integrity string recorded for `name@version` in a bun.lock or package-lock.json under `dir`. */
export function readLockedIntegrity(dir: string, name: string, version: string): string | undefined {
  const escaped = `${name}@${version}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const bunLock = join(dir, "bun.lock");
  if (existsSync(bunLock)) {
    const m = new RegExp(`\\["${escaped}",[^\\n]*"(sha512-[A-Za-z0-9+/]+={0,2})"\\]`).exec(
      readFileSync(bunLock, "utf8"),
    );
    if (m) return m[1];
  }
  const npmLock = join(dir, "package-lock.json");
  if (existsSync(npmLock)) {
    const doc = JSON.parse(readFileSync(npmLock, "utf8")) as {
      packages?: Record<string, { version?: string; integrity?: string }>;
    };
    const row = doc.packages?.[`node_modules/${name}`];
    if (row?.version === version) return row.integrity;
  }
  return undefined;
}

function runTool(argv: string[], cwd: string): string | null {
  const run = spawnSync(argv[0], argv.slice(1), { cwd, encoding: "utf8", timeout: 600_000 });
  if (!run.error && run.status === 0) return null;
  return run.stderr || (run.error ? String(run.error) : `exit ${run.status}`);
}

/** First bytes of a script, ELF, Mach-O (thin or universal) or Windows program. */
const PROGRAM_MAGIC = ["2321", "7f454c46", "cffaedfe", "cefaedfe", "cafebabe", "4d5a"];

/** curl and wget write mode 0644, so a downloaded program could not be run. */
function markProgramExecutable(path: string): void {
  const head = readFileSync(path).subarray(0, 4).toString("hex");
  if (PROGRAM_MAGIC.some((magic) => head.startsWith(magic))) chmodSync(path, 0o755);
}

/**
 * curl/wget arm: download beside the target, verify sha256, then rename into
 * place. A file that fails verification is removed and never reaches the name
 * anything would execute.
 */
function installDownload(entry: GitExternalDepEntry, argv: string[], projectDir: string): InstallOutcome {
  const fail = (error: string): InstallOutcome => ({ status: "failed", error });
  if (!entry.checksum || !SHA256_RE.test(entry.checksum)) {
    return fail(
      `refused: ${entry.id} downloads a file but records no sha256 'checksum' — add the publisher's sha256 for pin ${entry.pin} to external-deps.json`,
    );
  }
  const flags = DOWNLOAD_OUTPUT_FLAGS[argv[0]] ?? [];
  const at = argv.flatMap((a, i) => (flags.includes(a) ? [i + 1] : []));
  const urls = argv.filter((a) => a.includes("://"));
  const remoteName =
    argv[0] === "curl" &&
    argv.some((a) => a === "--remote-name" || a === "--remote-name-all" || /^-[A-Za-z]*O/.test(a));
  if (at.length !== 1 || !argv[at[0]] || urls.length !== 1 || remoteName) {
    return fail(
      `refused: ${entry.id} install must name one URL and one output file (${flags.join(" or ")}) so the download can be verified`,
    );
  }
  const dest = resolve(projectDir, entry.install_dir);
  const out = resolve(projectDir, argv[at[0]]);
  if (!out.startsWith(dest + sep))
    return fail(`refused: ${entry.id} download output must be inside ${entry.install_dir}`);
  const temp = `${out}.unverified`;
  mkdirSync(dest, { recursive: true });
  const sha256 = (path: string): string => createHash("sha256").update(readFileSync(path)).digest("hex");
  // A file left by an earlier unverified install goes; the recorded release stays usable.
  if (existsSync(out)) {
    const present = sha256(out);
    if (present !== entry.checksum && present !== recordedManifestRow(projectDir, entry.id)?.checksum)
      rmSync(out, { force: true });
  }
  const args = [...argv];
  args[at[0]] = temp;
  try {
    const error = runTool(args, projectDir);
    if (error) return fail(`install failed: ${error}`);
    if (!existsSync(temp)) return fail(`install failed: ${entry.id} ${entry.pin} wrote no output file`);
    const actual = sha256(temp);
    if (actual !== entry.checksum) {
      return fail(
        `refused: sha256 mismatch for ${entry.id} ${entry.pin} — recorded ${entry.checksum}, downloaded ${actual}; the download was discarded (a pin change needs the new pin's checksum)`,
      );
    }
    renameSync(temp, out);
    markProgramExecutable(out);
    return { status: "installed" };
  } finally {
    rmSync(temp, { force: true });
  }
}

/**
 * bun/npm arm: resolve the package once into a throwaway directory and compare
 * the locked integrity; only then install into install_dir and re-check.
 * Lifecycle scripts stay off in both runs.
 * The checksum covers the named package, not its transitive dependencies.
 */
function installPackage(entry: GitExternalDepEntry, argv: string[], projectDir: string): InstallOutcome {
  const fail = (error: string): InstallOutcome => ({ status: "failed", error });
  if (!entry.checksum?.startsWith("sha512-")) {
    return fail(
      `refused: ${entry.id} installs a package but records no sha512 integrity 'checksum' — add the registry's dist.integrity for pin ${entry.pin} to external-deps.json`,
    );
  }
  const spec = argv.find((a) => a.endsWith(`@${entry.pin}`) && a.length > entry.pin.length + 1);
  if (!spec)
    return fail(`refused: ${entry.id} install must name the package as <name>@{pin} so its integrity can be verified`);
  const name = spec.slice(0, -(entry.pin.length + 1));
  const version = entry.pin.replace(/^v/, "");
  const dest = resolve(projectDir, entry.install_dir);
  const verify = (dir: string): string | null => {
    const locked = readLockedIntegrity(dir, name, version);
    if (locked === entry.checksum) return null;
    return `refused: integrity of ${name}@${version} is ${locked ?? "not recorded by the package manager"}, recorded checksum is ${entry.checksum}`;
  };
  // Without its own package.json the package manager would walk up to the project's.
  const ensurePackageJson = (dir: string): void => {
    mkdirSync(dir, { recursive: true });
    if (!existsSync(join(dir, "package.json")))
      writeFileSync(join(dir, "package.json"), '{ "private": true }\n', "utf8");
  };
  // After a failure, node_modules stays only if it is the verified new or recorded release.
  const discardUnverified = (): void => {
    const row = recordedManifestRow(projectDir, entry.id);
    const recorded =
      typeof row?.pin === "string" &&
      typeof row.checksum === "string" &&
      readLockedIntegrity(dest, name, row.pin.replace(/^v/, "")) === row.checksum;
    if (!recorded && verify(dest) !== null) rmSync(join(dest, "node_modules"), { recursive: true, force: true });
  };
  const staging = mkdtempSync(join(tmpdir(), "extdep-verify-"));
  try {
    ensurePackageJson(staging);
    const stagingArgv = argv.map((a) => (a === dest ? staging : a));
    if (!stagingArgv.includes(staging)) return fail(`refused: ${entry.id} install must pass {dir} as its own argument`);
    const staged = runTool([...stagingArgv, "--ignore-scripts"], projectDir);
    const problem = staged ? `install failed: ${staged}` : verify(staging);
    if (problem) {
      discardUnverified();
      return fail(problem);
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  ensurePackageJson(dest);
  const error = runTool([...argv, "--ignore-scripts"], projectDir);
  const problem = error ? `install failed: ${error}` : verify(dest);
  if (problem) {
    discardUnverified();
    return fail(problem);
  }
  return { status: "installed" };
}

/**
 * Run a dependency's `install` (D2). Idempotent: an existing clone (a retry
 * after a partial scaffold, or the upgrade refresh path) is UPDATED to the pin
 * via `git fetch --depth 1 --force origin refs/tags/<pin>` + forced checkout
 * instead of a re-clone. Returns the resolved HEAD sha. Every arm fails closed
 * when what arrived does not match what the manifest records.
 */
export function installDependency(
  entry: ExternalDepEntry,
  projectDir: string,
  opts: { acceptDigest?: boolean } = {},
): InstallOutcome {
  if (isImageDep(entry)) return installImageDependency(entry, opts);
  let argv: string[];
  try {
    argv = resolveInstallArgv(entry, projectDir);
  } catch (err) {
    return { status: "failed", error: (err as Error).message };
  }
  // Non-git arms: the same shell-free argv-array spawnSync as every other
  // subprocess here; no commit is resolved.
  if (argv[0] === "curl" || argv[0] === "wget") return installDownload(entry, argv, projectDir);
  if (argv[0] !== "git") return installPackage(entry, argv, projectDir);
  const expected = expectedCommit(entry, projectDir);
  const dest = resolve(projectDir, entry.install_dir);
  const gitDir = join(dest, ".git");
  const preExisting = existsSync(gitDir);
  if (preExisting) {
    const fetch = git(["fetch", "--depth", "1", "--force", "origin", `refs/tags/${entry.pin}:refs/tags/${entry.pin}`], {
      cwd: dest,
    });
    if (!fetch.ok) return { status: "failed", error: `git fetch (refresh to ${entry.pin}) failed: ${fetch.stderr}` };
    if (expected) {
      const tag = git(["rev-parse", `refs/tags/${entry.pin}^{commit}`], { cwd: dest });
      if (!tag.ok) return { status: "failed", error: `cannot resolve tag ${entry.pin}: ${tag.stderr}` };
      if (tag.stdout !== expected) return commitMismatch(entry, expected, tag.stdout);
    }
    const checkout = git(["checkout", "--force", entry.pin], { cwd: dest });
    if (!checkout.ok) return { status: "failed", error: `git checkout ${entry.pin} failed: ${checkout.stderr}` };
  } else {
    const clone = git(argv.slice(1), { cwd: projectDir });
    if (!clone.ok) return { status: "failed", error: `install failed: ${clone.stderr || clone.stdout}` };
  }
  const head = git(["rev-parse", "HEAD"], { cwd: dest });
  if (!head.ok) return { status: "failed", error: `clone done but 'git rev-parse HEAD' failed: ${head.stderr}` };
  if (expected && head.stdout !== expected) {
    // Only a clone made by this call is removed.
    if (!preExisting) rmSync(dest, { recursive: true, force: true });
    return commitMismatch(entry, expected, head.stdout);
  }
  return { status: preExisting ? "refreshed" : "installed", commit: head.stdout };
}

/**
 * The commit and checksum a move to `target` may rely on: the template seed's, and only when it
 * pins that very release of the same repository. Spread over the entry, so the old pin's checksum
 * never stands in for the new one.
 */
export function seedPinAnchors(
  dep: Pick<GitExternalDepEntry, "repo">,
  seedDep: ExternalDepEntry | undefined,
  target: string,
): { commit?: string; checksum?: string } {
  if (!seedDep || !isGitDep(seedDep) || seedDep.pin !== target || seedDep.repo !== dep.repo) return {};
  return { commit: seedDep.commit, checksum: seedDep.checksum };
}

// ── Update-pass core (D3) ──────────────────────────────────────────────────────

/** Tag with an `v?MAJOR.MINOR.PATCH` shape (pre-release suffix tolerated). */
const SEMVER_TAG_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

function parseSemverTag(tag: string): { major: number; minor: number; patch: number; pre: string | null } | null {
  const m = SEMVER_TAG_RE.exec(tag);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ?? null };
}

/** True when `candidate` is a strictly newer semver release than `current` (D3:
 *  "a tag that is not newer than pin short-circuits to current"). */
export function isNewerTag(candidate: string, current: string): boolean {
  const c = parseSemverTag(candidate);
  const k = parseSemverTag(current);
  if (!c || !k) return false; // non-semver tags are never auto-promoted
  if (c.major !== k.major) return c.major > k.major;
  if (c.minor !== k.minor) return c.minor > k.minor;
  if (c.patch !== k.patch) return c.patch > k.patch;
  // Same numeric version: a release beats a pre-release of itself.
  if (c.pre === null && k.pre !== null) return true;
  return false;
}

export interface UpstreamTagCheck {
  ok: boolean;
  error?: string;
  tags: string[];
  /** Newest tag strictly newer than the pin, if any. */
  newer?: string;
}

/** `git ls-remote --tags --refs <repo>` + semver-aware compare against the pin.
 *  Git entries only: image tags come from the registry (checkImageUpdates). */
export function checkUpstreamTags(entry: ExternalDepEntry): UpstreamTagCheck {
  if (isImageDep(entry)) {
    return { ok: false, error: "image entry — use checkImageUpdates (registry tag list)", tags: [] };
  }
  const ls = git(["ls-remote", "--tags", "--refs", entry.repo], { timeoutMs: 60_000 });
  if (!ls.ok) return { ok: false, error: `git ls-remote failed: ${ls.stderr || ls.stdout}`, tags: [] };
  const tags = ls.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => l.split(/\t/)[1]?.replace(/^refs\/tags\//, "") ?? "")
    .filter((t) => t.length > 0 && !t.endsWith("^{}"));
  // U-20261129-006: descending (newest-first) — `[0]` must be the TRUE
  // newest tag strictly newer than the pin, not the oldest. The previous
  // ascending comparator made the D3 update pass advance one semver step
  // per run whenever upstream was more than one step ahead.
  const newer = tags
    .filter((t) => isNewerTag(t, entry.pin))
    .sort((a, b) => (isNewerTag(a, b) ? -1 : isNewerTag(b, a) ? 1 : 0))[0];
  return { ok: true, tags, newer };
}

// ── Pin-divergence symmetry (v1.3.0, T-20261118-005, design
//    docs/designs/2026-11-18-pin-divergence-symmetry-design.md §5.1/§6) ────────

/** Divergence class of a project pin against the template-seed pin for the same id. */
export type SeedDivergenceKind =
  | "in-sync"
  | "project-ahead"
  | "non-semver-divergence"
  | "same-pin-commit-divergence"
  | "repo-mismatch"
  | "project-behind";

/**
 * Classify the divergence between a project manifest entry (`dep`) and the
 * template-seed entry with the same id (`seedDep`). Pure — no I/O, no network.
 *
 * Class order (design §5.1 Arm 1 table):
 *   - `repo-mismatch` — the seed entry's repo differs from the dep's repo
 *     (id reused across repos): pin comparison is meaningless, skipped.
 *   - equal pins + both commits present and different →
 *     `same-pin-commit-divergence` (tag likely re-cut upstream).
 *   - equal pins (or either commit absent) → `in-sync`.
 *   - project pin strictly newer than the seed pin (both semver) →
 *     `project-ahead`.
 *   - seed pin strictly newer than the project pin (both semver) →
 *     `project-behind` — no report row; the seed-target arm
 *     (resolveSeedTarget) owns this direction.
 *   - pins differ and neither direction is a strictly-newer semver →
 *     `non-semver-divergence` (a non-semver pin on either side).
 */
export function classifySeedDivergence(
  dep: { pin: string; commit?: string },
  seedDep: { pin: string; commit?: string; repo: string },
  depRepo: string,
): { kind: SeedDivergenceKind } {
  if (seedDep.repo !== depRepo) return { kind: "repo-mismatch" };
  if (dep.pin === seedDep.pin) {
    if (dep.commit && seedDep.commit && dep.commit !== seedDep.commit) return { kind: "same-pin-commit-divergence" };
    return { kind: "in-sync" };
  }
  if (isNewerTag(dep.pin, seedDep.pin)) return { kind: "project-ahead" };
  if (isNewerTag(seedDep.pin, dep.pin)) return { kind: "project-behind" };
  return { kind: "non-semver-divergence" };
}

/** Result of the seed-target max-rule (design §5.1 Arm 2, ruling (e)). */
export interface SeedTargetResolution {
  /** The compat-test target pin, when one was selected. */
  target?: string;
  /** Which side supplied the target (`upstream` = today's arm; `seed` = the fallback arm). */
  source: "upstream" | "seed";
  /** Non-target reason (e.g. the seed pin is out of sync with upstream) — surfaced as its own WARN row. */
  reason?: string;
}

/**
 * Seed-target max-rule selection. Pure — consumes the already-computed
 * upstream check, no I/O.
 *
 *   1. `upstream.ok && upstream.newer` → upstream target (today's behavior,
 *      unchanged — when the seed pin is a strictly-newer upstream tag,
 *      `upstream.newer ≥ seed.pin` by construction, so the max of both
 *      reduces to upstream-first).
 *   2. else the seed pin is a strictly-newer semver tag than the project pin
 *      AND (`upstream.ok` implies the seed pin is among upstream tags) → seed
 *      target. The membership requirement prevents a doomed fetch when the
 *      seed pin is absent from upstream (renamed/deleted tag) — that state
 *      returns no target with the out-of-sync `reason` instead.
 *   3. else → no target (today's hold). Commit-only / non-semver seed pins
 *      never become targets (install templates are tag-only; report-only).
 */
export function resolveSeedTarget(
  dep: { pin: string },
  seedDep: { pin: string } | undefined,
  upstream: UpstreamTagCheck,
): SeedTargetResolution {
  if (upstream.ok && upstream.newer) return { target: upstream.newer, source: "upstream" };
  if (!seedDep) return { source: "upstream" };
  if (!isNewerTag(seedDep.pin, dep.pin)) return { source: "upstream" };
  if (!parseSemverTag(seedDep.pin)) return { source: "upstream" };
  if (upstream.ok && !upstream.tags.includes(seedDep.pin)) {
    return {
      source: "seed",
      reason: `template seed pin ${seedDep.pin} is newer than the project pin but is not among upstream tags — the seed is out of sync with upstream; not adopted`,
    };
  }
  return { target: seedDep.pin, source: "seed" };
}

/**
 * Pin-drift tripwire (design §5): compare the recorded advisory `commit` with
 * the sha the pinned tag currently resolves to. `null` when the check cannot
 * run (no clone / no tag) — the pin tag remains authoritative either way.
 */
export function checkPinDrift(
  entry: ExternalDepEntry,
  projectDir: string,
): { checked: boolean; drifted: boolean; resolved?: string; error?: string } {
  if (isImageDep(entry)) return { checked: false, drifted: false, error: "image entry — no clone to compare" };
  const dest = resolve(projectDir, entry.install_dir);
  if (!existsSync(join(dest, ".git"))) return { checked: false, drifted: false, error: "no clone present" };
  const head = git(["rev-parse", "HEAD"], { cwd: dest });
  if (!head.ok) return { checked: false, drifted: false, error: `git rev-parse failed: ${head.stderr}` };
  if (!entry.commit) return { checked: true, drifted: false, resolved: head.stdout };
  return { checked: true, drifted: head.stdout !== entry.commit, resolved: head.stdout };
}

// ── Image update detection (registry tag list API) ─────────────────────────────

/** A release tag without a suffix: the only shape an image update is offered from. */
const STABLE_TAG_RE = /^v?(\d+)\.(\d+)\.(\d+)$/;

/** The newest stable tag strictly newer than the stable `pin`, if any. */
export function newestStable(tags: string[], pin: string): string | undefined {
  const parts = (t: string): number[] | null => STABLE_TAG_RE.exec(t)?.slice(1).map(Number) ?? null;
  const newer = (a: number[], b: number[]): boolean => {
    const i = a.findIndex((n, k) => n !== b[k]);
    return i >= 0 && a[i]! > b[i]!;
  };
  let best: string | undefined;
  let bestParts = parts(pin);
  if (!bestParts) return undefined;
  for (const tag of tags) {
    const p = parts(tag);
    if (p && newer(p, bestParts)) {
      best = tag;
      bestParts = p;
    }
  }
  return best;
}

const DOCKER_HUB_HOSTS = ["docker.io", "index.docker.io", "registry-1.docker.io"];
const REGISTRY_TIMEOUT_MS = 30_000;
/** A registry that pages for longer than this is treated as broken. */
const MAX_TAG_PAGES = 100;

/** Registry host and repository path of an image reference without tag or digest. */
function splitImageReference(image: string): { host: string; repository: string } {
  const [first = "", ...rest] = image.split("/");
  const named = first.includes(".") || first.includes(":") || first === "localhost";
  const host = named && !DOCKER_HUB_HOSTS.includes(first) ? first : "registry-1.docker.io";
  let repository = named ? rest.join("/") : image;
  if (host === "registry-1.docker.io" && !repository.includes("/")) repository = `library/${repository}`;
  return { host, repository };
}

/** Answer a `Bearer realm=…` challenge without credentials. */
async function anonymousToken(challenge: string, fetchImpl: typeof fetch): Promise<string> {
  const params = new Map([...challenge.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1]!, m[2]!] as const));
  const realm = params.get("realm");
  if (!/^\s*bearer\s/i.test(challenge) || !realm) {
    throw new Error("the registry asks for authentication without an anonymous token challenge");
  }
  const url = new URL(realm);
  if (url.protocol !== "https:") throw new Error(`token realm '${url.origin}' is not HTTPS`);
  for (const key of ["service", "scope"]) {
    const value = params.get(key);
    if (value) url.searchParams.set(key, value);
  }
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`token request answered HTTP ${res.status}`);
  const body = (await res.json()) as { token?: unknown; access_token?: unknown };
  const token = body.token ?? body.access_token;
  if (typeof token !== "string" || !token) throw new Error("token answer carries no token");
  return token;
}

/** Every tag of an image, read from the registry without an account, following pages. */
export async function listImageTags(image: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  const { host, repository } = splitImageReference(image);
  const base = `https://${host}`;
  let url: URL | null = new URL(`${base}/v2/${repository}/tags/list?n=1000`);
  let token: string | undefined;
  const tags: string[] = [];
  for (let page = 0; url; page++) {
    if (page >= MAX_TAG_PAGES) throw new Error(`more than ${MAX_TAG_PAGES} tag pages`);
    const request = (): Promise<Response> =>
      fetchImpl(url!, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
        signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS),
      });
    let res = await request();
    if (res.status === 401) {
      token = await anonymousToken(res.headers.get("www-authenticate") ?? "", fetchImpl);
      res = await request();
    }
    if (!res.ok) throw new Error(`tag list answered HTTP ${res.status}`);
    const body = (await res.json()) as { tags?: unknown };
    if (!Array.isArray(body.tags)) throw new Error("tag list answer carries no tags");
    tags.push(...body.tags.filter((t): t is string => typeof t === "string"));
    const next: string | undefined = /<([^>]+)>\s*;\s*rel="?next"?/.exec(res.headers.get("link") ?? "")?.[1];
    url = next ? new URL(next, url) : null;
    if (url && url.origin !== new URL(base).origin) throw new Error("the next tag page points to another host");
  }
  return tags;
}

/** Newer stable tag of an image pin. Anything that prevents a comparison is `ok: false`. */
export async function checkImageUpdates(
  entry: Pick<ImageExternalDepEntry, "image" | "pin">,
  fetchImpl: typeof fetch = fetch,
): Promise<UpstreamTagCheck> {
  if (!STABLE_TAG_RE.test(entry.pin)) return { ok: false, error: "no version comparison for this tag", tags: [] };
  try {
    const tags = await listImageTags(entry.image, fetchImpl);
    if (!tags.includes(entry.pin)) {
      return { ok: false, error: `the registry does not list the pinned tag ${entry.pin}`, tags };
    }
    return { ok: true, tags, newer: newestStable(tags, entry.pin) };
  } catch (err) {
    return { ok: false, error: `registry tag list failed: ${(err as Error).message}`, tags: [] };
  }
}

export interface CompatTestOutcome {
  ran: boolean;
  ok: boolean;
  /** Exit code of the test, when it ran to an end. */
  status?: number;
  error?: string;
}

/** Run the dependency's compatibility_test from the project root (D3). */
export function runCompatibilityTest(
  entry: ExternalDepEntry,
  projectDir: string,
  opts: { inheritOutput?: boolean } = {},
): CompatTestOutcome {
  if (!entry.compatibility_test)
    return { ran: false, ok: false, error: "no compatibility_test declared — a pin move requires one (design §5)" };
  let argv: string[];
  try {
    argv = resolveCompatTestArgv(entry, entry.id);
  } catch (err) {
    return { ran: false, ok: false, error: (err as Error).message };
  }
  const r = spawnSync(argv[0], argv.slice(1), {
    cwd: projectDir,
    encoding: "utf8",
    timeout: 600_000,
    stdio: opts.inheritOutput ? "inherit" : "pipe",
  });
  if (r.error) return { ran: false, ok: false, error: `failed to start '${argv[0]}': ${String(r.error)}` };
  return {
    ran: true,
    ok: r.status === 0,
    status: r.status ?? undefined,
    error: r.status === 0 ? undefined : `exit ${r.status}`,
  };
}

// ── Gitignore coverage (D5) ────────────────────────────────────────────────────

/**
 * True when `installDir` is covered by the given .gitignore content. Coverage =
 * an un-commented, non-negated line whose pattern (after stripping a leading
 * and/or trailing '/') equals the install_dir or one of its ancestor
 * directories. Anchor and glob nuances are intentionally conservative: a false
 * NEGATIVE (uncovered) is safe — the caller appends an exact line; a false
 * POSITIVE would skip the append, so only exact/ancestor lines count.
 */
export function isGitignoreCovered(gitignoreContent: string, installDir: string): boolean {
  const ancestors = new Set<string>();
  const parts = installDir.split("/").filter(Boolean);
  for (let i = 1; i <= parts.length; i++) {
    ancestors.add(parts.slice(0, i).join("/"));
    ancestors.add(parts.slice(0, i).join("/") + "/");
  }
  for (const rawLine of gitignoreContent.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("!")) continue; // negation — never counted as coverage
    let pattern = line;
    while (pattern.startsWith("/")) pattern = pattern.slice(1);
    if (pattern.startsWith("**/")) pattern = pattern.slice(3);
    if (ancestors.has(pattern) || pattern === installDir) return true;
  }
  return false;
}

/** Read the project's .gitignore (empty string when absent — the caller creates it). */
export function readGitignore(projectDir: string): string {
  const p = join(projectDir, ".gitignore");
  return existsSync(p) ? readFileSync(p, "utf8") : "";
}

/**
 * Ensure every manifest install_dir — and every declared external-config path
 * (v1.5.0, T-20261129-001, design D2 generalization of D5) — is covered by the
 * project .gitignore. install_dirs are appended as `<dir>/` lines; config
 * paths are FILES and are appended as exact `<path>` lines (the config file is
 * the single on-disk copy of the secret and must never be committed). Returns
 * the paths that were (or in dry-run, would be) appended.
 */
export function ensureGitignoreCoverage(
  projectDir: string,
  installDirs: string[],
  opts: { dryRun?: boolean; configPaths?: string[] } = {},
): { appended: string[] } {
  const appended: string[] = [];
  const configPaths = opts.configPaths ?? [];
  if (installDirs.length === 0 && configPaths.length === 0) return { appended };
  let content = readGitignore(projectDir);
  const missingDirs = installDirs.filter((d) => !isGitignoreCovered(content, d));
  const missingConfigs = configPaths.filter((p) => !isGitignoreCovered(content, p));
  const missing = [...missingDirs, ...missingConfigs];
  if (missing.length === 0) return { appended };
  if (opts.dryRun) return { appended: missing };
  if (content.length > 0 && !content.endsWith("\n")) content += "\n";
  if (content.length === 0)
    content =
      "# External-dependency install dirs (design 2026-11-07-external-deps-machinery, D5) — never commit an external clone\n";
  for (const d of missingDirs) content += `${d}/\n`;
  for (const p of missingConfigs) content += `${p}\n`;
  writeFileSync(join(projectDir, ".gitignore"), content, "utf8");
  return { appended: missing };
}

// ── Scaffold-fetch core (D2/D5 — consumed by new-project §7.9 and the tests) ───

export interface FetchDepResult {
  id: string;
  ok: boolean;
  status: InstallOutcome["status"] | "skipped";
  commit?: string;
  /** Image entries: resolved digest (advisory tripwire). */
  digest?: string;
  /** Recorded release; what a downloaded file or package is reported by. */
  pin?: string;
  error?: string;
}

/**
 * The `at <ref>` half of the scaffold's post-install success line (new-project.ts §7.9).
 * A git install resolves a commit; an image install resolves a RepoDigest — an image
 * result carries ONLY `digest`, so reading `commit` alone printed `<unknown commit>` for a
 * successful pull while the digest was written correctly (design
 * docs/designs/2026-12-13-co-security-artex-template-seed-design.md §5.4, AC-18). Digest
 * wins when present, else the truncated commit, else the honest fallback.
 */
export function formatInstalledRef(dep: { commit?: string; digest?: string; pin?: string }): string {
  if (dep.digest) return dep.digest;
  if (dep.commit) return dep.commit.slice(0, 12);
  return dep.pin ?? "<unknown commit>";
}

export interface FetchProjectResult {
  /** false only when strict mode must hard-fail (a dependency failed). */
  ok: boolean;
  manifestPresent: boolean;
  results: FetchDepResult[];
  gitignoreAppended: string[];
  /** Set when the manifest itself is missing or invalid (non-strict → WARN). */
  manifestError?: string;
}

/**
 * D2 scaffold fetch for a materialized project: read the project's
 * external-deps.json (delivered by the template seeds), install every entry
 * (WARN posture — failures never abort the scaffold unless `strict`), append
 * gitignore coverage (D5), and write the resolved commit back into the
 * manifest (advisory field).
 */
export function fetchProjectExternalDeps(
  projectDir: string,
  opts: {
    strict?: boolean;
    dryRun?: boolean;
    allowLocalRepos?: boolean;
    onlyIds?: string[];
    /** Record the tag's current image digest. Honored only for the entries in `onlyIds`. */
    acceptDigest?: boolean;
  } = {},
): FetchProjectResult {
  const manifestPath = join(projectDir, "external-deps.json");
  const result: FetchProjectResult = {
    ok: true,
    manifestPresent: existsSync(manifestPath),
    results: [],
    gitignoreAppended: [],
  };
  if (!result.manifestPresent) return result;

  let manifest: ExternalDepsManifest;
  try {
    manifest = parseExternalDepsManifest(readFileSync(manifestPath, "utf8"), "external-deps.json", {
      allowLocalRepos: opts.allowLocalRepos === true,
    });
  } catch (err) {
    result.manifestError = (err as Error).message;
    if (opts.strict) result.ok = false;
    return result;
  }

  const outcomes: InstallOutcome[] = [];
  const selected =
    opts.onlyIds && opts.onlyIds.length > 0
      ? manifest.dependencies.filter((d) => opts.onlyIds!.includes(d.id))
      : manifest.dependencies;
  for (const dep of selected) {
    // E5 (standard §5.4): license gate + R3 convention BEFORE any clone — a
    // deny-class (or license-undeclared) dependency never reaches the disk.
    const gate = preInstallGate(dep);
    if (!gate.ok) {
      result.results.push({
        id: dep.id,
        ok: false,
        status: "skipped",
        error: `not cloned — pre-install gate: ${gate.reasons.join("; ")}`,
      });
      if (opts.strict) result.ok = false;
      continue;
    }
    const acceptDigest = opts.acceptDigest === true && !!opts.onlyIds?.length;
    const outcome = installDependency(dep, projectDir, { acceptDigest });
    outcomes.push(outcome);
    result.results.push({
      id: dep.id,
      ok: outcome.status !== "failed",
      status: outcome.status,
      commit: outcome.commit,
      digest: outcome.digest,
      pin: dep.pin,
      error: outcome.error,
    });
    if (outcome.status === "failed") {
      if (opts.strict) result.ok = false;
      continue;
    }
    // Write the resolved tripwire back: git commit for clones, image digest
    // for image entries (advisory either way, D1/D2).
    const field = isImageDep(dep) ? "digest" : "commit";
    const value = isImageDep(dep) ? outcome.digest : outcome.commit;
    if (!opts.dryRun && value) {
      try {
        const doc = JSON.parse(readFileSync(manifestPath, "utf8")) as { dependencies?: Array<Record<string, unknown>> };
        const row = doc.dependencies?.find((d) => d["id"] === dep.id);
        // A recorded image digest is never replaced without acceptDigest.
        const keep = isImageDep(dep) && !!row?.[field] && !acceptDigest;
        if (row && !keep && row[field] !== value) {
          row[field] = value;
          writeFileSync(manifestPath, `${JSON.stringify(doc, null, 2)}\n`, "utf8");
        }
      } catch {
        /* non-fatal — the pin tag remains the contract */
      }
    }
  }

  result.gitignoreAppended = ensureGitignoreCoverage(
    projectDir,
    selected.filter(isGitDep).map((d) => d.install_dir),
    { dryRun: opts.dryRun, configPaths: selected.filter((d) => d.config).map((d) => d.config!.path) },
  ).appended;
  return result;
}

// ── Verify (standard §5.3 — V1-V10; backs scripts/external-deps.ts verify) ────

export interface VerifyFinding {
  check: "V1" | "V2" | "V3" | "V3a" | "V4" | "V5" | "V6" | "V7" | "V8" | "V9" | "V10" | "V11" | "V12" | "V13";
  id: string | null;
  severity: GateSeverity;
  message: string;
}

/** A pin that names one release, e.g. v1.2.3 or 8.0.20-noble. */
const FULL_VERSION_RE = /\d+\.\d+\.\d+/;

/** V12: a digest is recorded, and the tag still points to it. */
function evaluateImageDigest(dep: ImageExternalDepEntry): VerifyFinding {
  const row = (severity: GateSeverity, message: string): VerifyFinding => ({
    check: "V12",
    id: dep.id,
    severity,
    message,
  });
  if (!dep.digest) {
    return row(
      "warn",
      `${dep.id}: no digest recorded — run 'bun scripts/external-deps.ts install --id ${dep.id}' to record it`,
    );
  }
  const current = readTagDigest(dep);
  if (!current) {
    return row(
      "warn",
      `${dep.id}: digest recorded (${dep.digest.slice(0, 19)}…), but the tag's digest could not be read — not compared`,
    );
  }
  return current === dep.digest
    ? row("pass", `${dep.id}: digest recorded and matches the tag (${dep.digest.slice(0, 19)}…)`)
    : row("fail", movedTagMessage(dep, current));
}

/** V8 (as-is): tracked upstream files unmodified. Untracked files are ignored —
 *  consumers may write run artifacts into the clone (standard §5.3). */
export function checkAsIs(
  entry: GitExternalDepEntry,
  projectDir: string,
): { checked: boolean; clean: boolean; modified: string[]; error?: string } {
  const dest = resolve(projectDir, entry.install_dir);
  if (!existsSync(join(dest, ".git"))) return { checked: false, clean: true, modified: [], error: "no clone present" };
  const st = git(["status", "--porcelain", "--untracked-files=no"], { cwd: dest });
  if (!st.ok) return { checked: false, clean: true, modified: [], error: `git status failed: ${st.stderr}` };
  const modified = st.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  return { checked: true, clean: modified.length === 0, modified };
}

/** V9: upstream LICENSE* / COPYING* kept at the clone root (DEC-20261106-04 cond. 3). */
export function checkUpstreamLicenseFile(
  entry: GitExternalDepEntry,
  projectDir: string,
): { checked: boolean; present: boolean; files: string[] } {
  const dest = resolve(projectDir, entry.install_dir);
  if (!existsSync(dest)) return { checked: false, present: false, files: [] };
  let names: string[] = [];
  try {
    names = readdirSync(dest);
  } catch {
    return { checked: false, present: false, files: [] };
  }
  const files = names.filter((n) => /^(LICENSE|LICENCE|COPYING)/i.test(n));
  return { checked: true, present: files.length > 0, files };
}

/** V7 tag half: `refs/tags/<pin>` resolves inside the clone. */
export function checkPinTag(entry: ExternalDepEntry, projectDir: string): { checked: boolean; resolves: boolean } {
  if (isImageDep(entry)) {
    const probe = docker(["manifest", "inspect", `${entry.image}:${entry.pin}`], 60_000);
    return { checked: true, resolves: probe.ok };
  }
  const dest = resolve(projectDir, entry.install_dir);
  if (!existsSync(join(dest, ".git"))) return { checked: false, resolves: false };
  const r = git(["rev-parse", "--verify", "--quiet", `refs/tags/${entry.pin}^{commit}`], { cwd: dest });
  return { checked: true, resolves: r.ok };
}

function stripHashComments(text: string): string {
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/(^|\s)#.*$/, ""))
    .join("\n");
}

function stripSlashComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .split(/\r?\n/)
    .map((l) => l.replace(/(^|[^:])\/\/.*$/, "$1"))
    .join("\n");
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * V5 (⚠️ heuristic, name match only): excluded components must stay absent
 * from project-owned install surfaces — root requirements*.txt, pyproject.toml,
 * package.json dependency maps, and the adapter file. Comments are stripped
 * first (the adapter documents its own exclusion in prose).
 */
export function scanExcludedComponents(
  entry: GitExternalDepEntry,
  projectDir: string,
): Array<{ component: string; file: string }> {
  const hits: Array<{ component: string; file: string }> = [];
  const comps = entry.excluded_components ?? [];
  if (comps.length === 0) return hits;
  const surfaces: Array<{ rel: string; text: string }> = [];
  let rootNames: string[] = [];
  try {
    rootNames = readdirSync(projectDir);
  } catch {
    /* unreadable root */
  }
  for (const n of rootNames) {
    if (/^requirements.*\.txt$/i.test(n) || n === "pyproject.toml") {
      try {
        surfaces.push({ rel: n, text: stripHashComments(readFileSync(join(projectDir, n), "utf8")) });
      } catch {
        /* skip */
      }
    }
  }
  const pkgPath = join(projectDir, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as Record<string, unknown>;
      const keys: string[] = [];
      for (const k of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
        const v = pkg[k];
        if (isPlainObject(v)) keys.push(...Object.keys(v));
      }
      surfaces.push({ rel: "package.json", text: keys.join("\n") });
    } catch {
      /* malformed package.json — not this check's concern */
    }
  }
  if (entry.adapter) {
    const ap = join(projectDir, entry.adapter);
    if (existsSync(ap)) {
      try {
        const raw = readFileSync(ap, "utf8");
        surfaces.push({
          rel: entry.adapter,
          text: /\.(py|sh|toml|txt)$/i.test(entry.adapter) ? stripHashComments(raw) : stripSlashComments(raw),
        });
      } catch {
        /* skip */
      }
    }
  }
  for (const c of comps) {
    const re = new RegExp(`(^|[^A-Za-z0-9_-])${escapeRe(c.name)}($|[^A-Za-z0-9_-])`, "im");
    for (const s of surfaces) if (re.test(s.text)) hits.push({ component: c.name, file: s.rel });
  }
  return hits;
}

/**
 * Run the standard §5.3 verify checks over a project. `manifestOnly` limits
 * the run to the offline manifest checks (V1-V5 + V3a + V10 + V11) — the
 * commit-time and CI legs (E3/E4). Never touches the network.
 */
export function verifyProjectExternalDeps(
  projectDir: string,
  opts: { manifestOnly?: boolean; allowLocalRepos?: boolean } = {},
): { findings: VerifyFinding[]; manifest: ExternalDepsManifest | null; manifestPresent: boolean } {
  const findings: VerifyFinding[] = [];
  const manifestPath = join(projectDir, "external-deps.json");
  if (!existsSync(manifestPath)) {
    return {
      findings: [{ check: "V1", id: null, severity: "pass", message: "no external-deps.json — nothing to verify" }],
      manifest: null,
      manifestPresent: false,
    };
  }
  let manifest: ExternalDepsManifest;
  try {
    manifest = parseExternalDepsManifest(readFileSync(manifestPath, "utf8"), "external-deps.json", {
      allowLocalRepos: opts.allowLocalRepos === true,
    });
  } catch (err) {
    findings.push({ check: "V1", id: null, severity: "fail", message: (err as Error).message });
    return { findings, manifest: null, manifestPresent: true };
  }
  findings.push(
    isLegacyV1WithEntries(manifest)
      ? {
          check: "V1",
          id: null,
          severity: "warn",
          message:
            "schema v1 with dependencies — license undeclared; migrate to v2 (the next upgrade visit migrates it)",
        }
      : {
          check: "V1",
          id: null,
          severity: "pass",
          message: `manifest parses (schema v${manifest.schema_version}, ${manifest.dependencies.length} dependenc${manifest.dependencies.length === 1 ? "y" : "ies"})`,
        },
  );

  const gitignore = readGitignore(projectDir);
  for (const dep of manifest.dependencies) {
    const lic = evaluateLicensePolicy(dep);
    findings.push({ check: "V2", id: dep.id, severity: lic.severity, message: lic.message });
    if (isGitDep(dep)) {
      findings.push(
        isGitignoreCovered(gitignore, dep.install_dir)
          ? {
              check: "V3",
              id: dep.id,
              severity: "pass",
              message: `${dep.id}: ${dep.install_dir} covered by .gitignore`,
            }
          : {
              check: "V3",
              id: dep.id,
              severity: "fail",
              message: `${dep.id}: ${dep.install_dir} is NOT covered by .gitignore — an external clone must never be committed (D5)`,
            },
      );
    }
    // D2 generalization (v1.5.0, T-20261129-001): a declared config path is the
    // single on-disk copy of the secret — same never-commit rationale as the
    // clone itself. Absent config → no row (output stays byte-stable).
    if (dep.config) {
      findings.push(
        isGitignoreCovered(gitignore, dep.config.path)
          ? {
              check: "V3",
              id: dep.id,
              severity: "pass",
              message: `${dep.id}: config path ${dep.config.path} covered by .gitignore`,
            }
          : {
              check: "V3",
              id: dep.id,
              severity: "fail",
              message: `${dep.id}: config path ${dep.config.path} is NOT covered by .gitignore — the external-config file carries secrets and must never be committed (D2)`,
            },
      );
    }
    if (isGitDep(dep)) {
      const conv = evaluateInstallDirConvention(dep);
      findings.push({ check: "V3a", id: dep.id, severity: conv.severity, message: conv.message });
    }
    if (dep.adapter) {
      findings.push(
        existsSync(join(projectDir, dep.adapter))
          ? { check: "V4", id: dep.id, severity: "pass", message: `${dep.id}: adapter ${dep.adapter} present` }
          : {
              check: "V4",
              id: dep.id,
              severity: "fail",
              message: `${dep.id}: adapter ${dep.adapter} is missing — the single coupling file must exist (standard §5.2)`,
            },
      );
    }
    if (isGitDep(dep) && (dep.excluded_components ?? []).length > 0) {
      const hits = scanExcludedComponents(dep, projectDir);
      findings.push(
        hits.length === 0
          ? {
              check: "V5",
              id: dep.id,
              severity: "pass",
              message: `${dep.id}: excluded components absent from project install surfaces`,
            }
          : {
              check: "V5",
              id: dep.id,
              severity: "fail",
              message: `${dep.id}: excluded component(s) named on a project install surface (heuristic name match): ${hits.map((h) => `${h.component} in ${h.file}`).join(", ")}`,
            },
      );
    }
    // V10 (T-20261121-001, standard Addendum C): advisory market_scope
    // registry. Absent → no row (existing verify output stays byte-stable);
    // all values in KNOWN_MARKET_SCOPES → PASS; any unknown value → WARN
    // (legal — new-market flexibility; the registry documents the set).
    // Advisory by definition: V10 never FAILs and never gates.
    if (dep.market_scope !== undefined) {
      const unknown = dep.market_scope.filter((v) => !(KNOWN_MARKET_SCOPES as readonly string[]).includes(v));
      findings.push(
        unknown.length === 0
          ? {
              check: "V10",
              id: dep.id,
              severity: "pass",
              message: `${dep.id}: market_scope [${dep.market_scope.join(", ")}] (advisory metadata — nothing gates on it)`,
            }
          : {
              check: "V10",
              id: dep.id,
              severity: "warn",
              message: `${dep.id}: market_scope value(s) ${unknown.map((v) => `'${v}'`).join(", ")} not in the documented set [${KNOWN_MARKET_SCOPES.join(", ")}] — allowed (new-market flexibility); document the value in the standard's Addendum C on its next revision`,
            },
      );
    }
    // V11 (v1.5.0, T-20261129-001, design D6): external-config presence gate.
    // Offline + file-based (operator session and 03:00 batch agree); absent
    // config declaration → no row (criterion 1); required + absent/malformed
    // → FAIL with the D4 remediation message; optional-degrade → INFO-class
    // rows only. VALUE-BLIND: key names and emptiness flags only.
    const cfgCheck = evaluateConfigRequirement(dep, projectDir);
    if (cfgCheck) findings.push({ check: "V11", id: dep.id, severity: cfgCheck.severity, message: cfgCheck.message });
    // V13: a floating image tag. WARN only — existing manifests may use one. No row otherwise.
    if (isImageDep(dep) && !FULL_VERSION_RE.test(dep.pin)) {
      findings.push({
        check: "V13",
        id: dep.id,
        severity: "warn",
        message: `${dep.id}: pin ${dep.pin} has no full MAJOR.MINOR.PATCH version — the version is not fixed`,
      });
    }
    if (opts.manifestOnly) continue;

    if (isImageDep(dep)) {
      const tag = checkPinTag(dep, projectDir);
      findings.push(
        tag.resolves
          ? {
              check: "V7",
              id: dep.id,
              severity: "pass",
              message: `${dep.id}: ${dep.image}:${dep.pin} resolves at the registry`,
            }
          : {
              check: "V7",
              id: dep.id,
              severity: "fail",
              message: `${dep.id}: ${dep.image}:${dep.pin} does not resolve (docker manifest inspect) — pin must be a published release tag`,
            },
      );
      findings.push(evaluateImageDigest(dep));
      continue;
    }

    const dest = resolve(projectDir, dep.install_dir);
    if (!existsSync(join(dest, ".git"))) {
      findings.push({
        check: "V6",
        id: dep.id,
        severity: "warn",
        message: `${dep.id}: no clone at ${dep.install_dir} — run: bun scripts/external-deps.ts install --id ${dep.id}`,
      });
      continue;
    }
    findings.push({
      check: "V6",
      id: dep.id,
      severity: "pass",
      message: `${dep.id}: clone present at ${dep.install_dir}`,
    });
    const drift = checkPinDrift(dep, projectDir);
    const tag = checkPinTag(dep, projectDir);
    if (!tag.resolves) {
      findings.push({
        check: "V7",
        id: dep.id,
        severity: "fail",
        message: `${dep.id}: refs/tags/${dep.pin} does not resolve in the clone — pin must be a release tag`,
      });
    } else if (drift.checked && drift.drifted) {
      findings.push({
        check: "V7",
        id: dep.id,
        severity: "fail",
        message: `${dep.id}: clone HEAD ${drift.resolved?.slice(0, 12)} != recorded commit ${dep.commit?.slice(0, 12)}`,
      });
    } else {
      findings.push({
        check: "V7",
        id: dep.id,
        severity: "pass",
        message: `${dep.id}: HEAD at ${dep.pin}${dep.commit ? ` (${dep.commit.slice(0, 12)})` : ""}`,
      });
    }
    const asIs = checkAsIs(dep, projectDir);
    findings.push(
      asIs.clean
        ? { check: "V8", id: dep.id, severity: "pass", message: `${dep.id}: no tracked upstream file modified (as-is)` }
        : {
            check: "V8",
            id: dep.id,
            severity: "fail",
            message: `${dep.id}: tracked upstream files modified — the clone must be consumed as-is: ${asIs.modified.slice(0, 5).join(", ")}${asIs.modified.length > 5 ? ` (+${asIs.modified.length - 5} more)` : ""}`,
          },
    );
    const lf = checkUpstreamLicenseFile(dep, projectDir);
    findings.push(
      lf.present
        ? { check: "V9", id: dep.id, severity: "pass", message: `${dep.id}: upstream ${lf.files.join(", ")} present` }
        : {
            check: "V9",
            id: dep.id,
            severity: "fail",
            message: `${dep.id}: no LICENSE*/COPYING* at the clone root — the upstream license file must be kept (DEC-20261106-04 condition 3)`,
          },
    );
  }
  return { findings, manifest, manifestPresent: true };
}

/**
 * v1 → v2 migration of a PARSED v1 manifest (standard §5.6): for an id in the
 * seed, take the v2 contract fields from the seed and keep everything else
 * (the project's pin/commit are its facts); an id not in the seed keeps its
 * entry with NO license (never invent an attestation — verify FAILs until a
 * human adds it). Returns the raw document to write (schema_version 2).
 */
export function migrateManifestV1ToV2(
  projectRaw: string,
  seed: ExternalDepsManifest,
): { document: Record<string, unknown>; migrated: string[]; unattested: string[] } {
  const doc = JSON.parse(projectRaw) as Record<string, unknown>;
  const deps = Array.isArray(doc["dependencies"]) ? (doc["dependencies"] as Array<Record<string, unknown>>) : [];
  const seedById = new Map(seed.dependencies.map((d) => [d.id, d] as const));
  const migrated: string[] = [];
  const unattested: string[] = [];
  for (const dep of deps) {
    const id = typeof dep["id"] === "string" ? dep["id"] : "";
    const s = seedById.get(id);
    if (s && s.license) {
      for (const f of V2_CONTRACT_FIELDS) {
        const v = (s as unknown as Record<string, unknown>)[f];
        if (v !== undefined) dep[f] = v;
      }
      migrated.push(id);
    } else {
      unattested.push(id || "<no id>");
    }
  }
  const out: Record<string, unknown> = {};
  if (typeof doc["$comment"] === "string") out["$comment"] = doc["$comment"];
  out["schema_version"] = EXTERNAL_DEPS_SCHEMA_VERSION;
  out["dependencies"] = deps;
  return { document: out, migrated, unattested };
}

// ── Vendoring guard (D4) ───────────────────────────────────────────────────────

/**
 * D4 vendoring guard: return the install_dirs that exist as real paths INSIDE
 * the given template tree (the fastest way to detect a `presentations/
 * ppt-master/` accidentally committed into a template). Matches the directory
 * itself AND any file below it.
 */
export function findVendoredInstallDirs(templateDir: string, installDirs: string[]): string[] {
  const hits: string[] = [];
  for (const dir of installDirs) {
    const asDir = join(templateDir, dir);
    if (existsSync(asDir)) {
      hits.push(dir);
      continue;
    }
    // Any FILE below the install_dir path inside the template tree also vendors.
    const parent = join(templateDir, dir.split("/").slice(0, -1).join("/") || ".");
    const leaf = dir.split("/").pop() ?? dir;
    if (existsSync(parent)) {
      try {
        const entries = readdirSync(parent);
        if (entries.includes(leaf)) hits.push(dir);
      } catch {
        /* unreadable parent — the directory check above is the guard */
      }
    }
  }
  return [...new Set(hits)];
}

/** True when a project-relative path lives under (or equals) any install_dir. */
export function isUnderAnyInstallDir(relPath: string, installDirs: string[]): boolean {
  const rel = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
  return installDirs.some((dir) => rel === dir || rel.startsWith(`${dir}/`));
}

/**
 * Best-effort install_dir extraction from an UNVALIDATED manifest document —
 * used by the propagation-exclusion guards (D4), which must work even when the
 * manifest is a legacy/interim shape (the co-work pre-machinery instance used
 * `install_path`) or otherwise schema-drifted. Strict validation is the pass's
 * job; the guard only needs the directory list.
 */
export function extractInstallDirsLoose(raw: string): string[] {
  try {
    const doc = JSON.parse(raw) as { dependencies?: Array<Record<string, unknown>> };
    if (!Array.isArray(doc.dependencies)) return [];
    const dirs: string[] = [];
    for (const dep of doc.dependencies) {
      for (const key of ["install_dir", "install_path"]) {
        const v = dep?.[key];
        if (typeof v === "string" && v.length > 0 && !v.includes("..") && !v.startsWith("/")) {
          dirs.push(v.replace(/\\/g, "/").replace(/\/+$/, ""));
          break;
        }
      }
    }
    return [...new Set(dirs)];
  } catch {
    return [];
  }
}
