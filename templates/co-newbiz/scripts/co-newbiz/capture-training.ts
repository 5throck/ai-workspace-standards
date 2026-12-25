// @version 1.2.0
// Parameterization helpers for manual-capture.ts: scenario + locale selection,
// configurable output/manifest paths, and locale-aware capture metadata and
// localized selector/operation overrides.
// Pure functions (no browser/DB) so they are unit-testable; the capture runner
// delegates its CLI, path and metadata decisions here.
import { existsSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import {
  dealCopyPrefix,
  dealCopySeed,
  getScenarioDef,
  trainingAccountIdForPersona,
} from "../../app/web-next/lib/training/catalog.ts";

export type CaptureLocale = "ko" | "en" | "ja";
export type CaptureActor =
  "analyst" | "admin" | "anon" | "password-change" | "lead" | "viewer" | "entity-reviewer" | "group-reviewer";

export const CAPTURE_ACTORS: readonly CaptureActor[] = [
  "analyst",
  "admin",
  "anon",
  "password-change",
  "lead",
  "viewer",
  "entity-reviewer",
  "group-reviewer",
];

/** Scenario persona accounts a training capture can log in as. */
export type TrainingCapturePersona = "lead" | "analyst" | "viewer" | "entity-reviewer" | "group-reviewer" | "admin";

export const TRAINING_CAPTURE_PERSONAS: readonly TrainingCapturePersona[] = [
  "lead",
  "analyst",
  "viewer",
  "entity-reviewer",
  "group-reviewer",
  "admin",
];

/** Default manifest actor → scenario persona mapping for training scenario captures. */
export const DEFAULT_TRAINING_ACTOR_PERSONA: Readonly<Record<string, TrainingCapturePersona>> = {
  analyst: "lead",
  "password-change": "lead",
  admin: "admin",
  lead: "lead",
  viewer: "viewer",
  "entity-reviewer": "entity-reviewer",
  "group-reviewer": "group-reviewer",
};

export const CAPTURE_LOCALES: readonly CaptureLocale[] = ["ko", "en", "ja"];

export const CAPTURE_LOCALE_INTL_TAG: Record<CaptureLocale, string> = {
  ko: "ko-KR",
  en: "en-US",
  ja: "ja-JP",
};

export interface CaptureStep {
  click?: string;
  openOnly?: boolean;
  fill?: { selector: string; text: string };
  waitFor?: string;
  scrollTo?: string;
}

export interface CaptureLocaleMetadata {
  caption?: string;
  state?: string;
  page?: string;
  /** Locale-specific navigation/selection operations for localized UI captures. */
  steps?: CaptureStep[];
  waitFor?: string;
  scrollTo?: string;
  crop?: string;
}

export interface CaptureEntry {
  id: string;
  file: string;
  url: string;
  as: CaptureActor;
  state: string;
  waitFor?: string;
  steps?: CaptureStep[];
  crop?: string;
  highlight?: string;
  fullPage?: boolean;
  blur?: string[];
  page: string;
  caption: string;
  skip?: string;
  /** Locale metadata keyed by capture locale; overrides caption/state/page for that locale. */
  locales?: Partial<Record<CaptureLocale, CaptureLocaleMetadata>>;
}

export interface CaptureManifestLocaleMetadata {
  generated_for?: string;
  /** Per-capture locale metadata keyed by capture id (in addition to entry-level locales). */
  captures?: Record<string, CaptureLocaleMetadata>;
}

export interface CaptureManifest {
  generated_for: string;
  locale?: string;
  /** Optional manifest-level locale metadata overrides keyed by locale. */
  locales?: Partial<Record<CaptureLocale, CaptureManifestLocaleMetadata>>;
  viewport: { width: number; height: number };
  captures: CaptureEntry[];
}

export interface CaptureArgs {
  list: boolean;
  only: string[];
  scenario: string;
  locale: CaptureLocale;
  outDir?: string;
  manifest?: string;
  metadataOut?: string;
  /** Repeatable `--actor <manifestActor>=<persona>` overrides for training scenario captures. */
  actorMap: Record<string, TrainingCapturePersona>;
}

export interface CapturePaths {
  scenario: string;
  locale: CaptureLocale;
  intlTag: string;
  outDir: string;
  imagesDir: string;
  manifestPath: string;
  manifestFallback: boolean;
  metadataOut: string | null;
}

export interface ResolvedCaptureMetadata {
  caption: string;
  state: string;
  page: string;
}

export interface CaptureMetadataDocument {
  scenario: string;
  locale: CaptureLocale;
  intl_tag: string;
  manifest: string;
  generated_for: string;
  captures: Array<{
    id: string;
    file: string;
    page: string;
    caption: string;
    state: string;
    locale: CaptureLocale;
  }>;
}

function isCaptureLocale(value: string): value is CaptureLocale {
  return (CAPTURE_LOCALES as readonly string[]).includes(value);
}

export function parseCaptureArgs(argv: readonly string[]): CaptureArgs {
  const only: string[] = [];
  let scenario = "legacy";
  let locale: CaptureLocale = "ko";
  let outDir: string | undefined;
  let manifest: string | undefined;
  let metadataOut: string | undefined;
  const actorMap: Record<string, TrainingCapturePersona> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--actor" && argv[i + 1]) {
      const mapping = argv[++i]!.trim();
      const [actorRaw, personaRaw] = mapping.split("=").map((v) => v.trim());
      if (!actorRaw || !personaRaw) {
        throw new Error(`--actor expects <actor>=<persona>, got '${mapping}'.`);
      }
      if (actorRaw === "anon" || !(CAPTURE_ACTORS as readonly string[]).includes(actorRaw)) {
        throw new Error(
          `Unsupported --actor target '${actorRaw}'. Supported: ${CAPTURE_ACTORS.filter((a) => a !== "anon").join(", ")}.`,
        );
      }
      if (!(TRAINING_CAPTURE_PERSONAS as readonly string[]).includes(personaRaw)) {
        throw new Error(
          `Unsupported --actor persona '${personaRaw}'. Supported personas: ${TRAINING_CAPTURE_PERSONAS.join(", ")}.`,
        );
      }
      actorMap[actorRaw] = personaRaw as TrainingCapturePersona;
    } else if (arg === "--only" && argv[i + 1]) {
      only.push(
        ...argv[++i]!.split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      );
    } else if (arg === "--scenario" && argv[i + 1]) {
      scenario = argv[++i]!.trim();
      if (!scenario) throw new Error("--scenario requires a non-empty scenario id");
    } else if (arg === "--locale" && argv[i + 1]) {
      const value = argv[++i]!.trim();
      if (!isCaptureLocale(value)) {
        throw new Error(`Unsupported --locale '${value}'. Supported locales: ${CAPTURE_LOCALES.join(", ")}.`);
      }
      locale = value;
    } else if (arg === "--out-dir" && argv[i + 1]) {
      outDir = argv[++i]!.trim();
    } else if (arg === "--manifest" && argv[i + 1]) {
      manifest = argv[++i]!.trim();
    } else if (arg === "--metadata-out" && argv[i + 1]) {
      metadataOut = argv[++i]!.trim();
    }
  }
  return { list: argv.includes("--list"), only, scenario, locale, outDir, manifest, metadataOut, actorMap };
}

function resolvePath(repoRoot: string, target: string): string {
  return isAbsolute(target) ? resolve(target) : resolve(repoRoot, target);
}

export function resolveCapturePaths(repoRoot: string, args: CaptureArgs): CapturePaths {
  const outDir = resolvePath(repoRoot, args.outDir ?? join("docs", "wiki", args.locale));
  const scenarioManifest =
    args.scenario !== "legacy" ? join("training", "captures", `${args.scenario}.manifest.json`) : null;
  let manifestPath: string;
  let manifestFallback = false;
  if (args.manifest) {
    manifestPath = resolvePath(repoRoot, args.manifest);
  } else if (scenarioManifest && existsSync(resolve(repoRoot, scenarioManifest))) {
    manifestPath = resolve(repoRoot, scenarioManifest);
  } else if (args.locale === "ko") {
    manifestPath = resolve(repoRoot, join("docs", "wiki", "ko", "capture-manifest.json"));
  } else {
    const localeManifest = resolve(repoRoot, join("docs", "wiki", args.locale, "capture-manifest.json"));
    if (existsSync(localeManifest)) {
      manifestPath = localeManifest;
    } else {
      manifestPath = resolve(repoRoot, join("docs", "wiki", "ko", "capture-manifest.json"));
      manifestFallback = true;
    }
  }
  return {
    scenario: args.scenario,
    locale: args.locale,
    intlTag: CAPTURE_LOCALE_INTL_TAG[args.locale],
    outDir,
    imagesDir: join(outDir, "images"),
    manifestPath,
    manifestFallback,
    metadataOut: args.metadataOut ? resolvePath(repoRoot, args.metadataOut) : null,
  };
}

/**
 * Locale-aware metadata resolution: entry-level per-locale overrides win,
 * then manifest-level `locales.<locale>.captures.<id>` overrides, then the
 * base fields.
 */
export function resolveCaptureMetadata(
  entry: CaptureEntry,
  locale: CaptureLocale,
  manifest?: CaptureManifest,
): ResolvedCaptureMetadata {
  const localized = entry.locales?.[locale];
  const manifestLocalized = manifest?.locales?.[locale]?.captures?.[entry.id];
  return {
    caption: localized?.caption ?? manifestLocalized?.caption ?? entry.caption,
    state: localized?.state ?? manifestLocalized?.state ?? entry.state,
    page: localized?.page ?? manifestLocalized?.page ?? entry.page,
  };
}

/** Resolve locale-specific selector/operation overrides with the same
 * entry-level-first precedence as resolveCaptureMetadata. */
export function resolveCaptureOperations(
  entry: CaptureEntry,
  locale: CaptureLocale,
  manifest?: CaptureManifest,
): CaptureEntry {
  const localized = entry.locales?.[locale];
  const manifestLocalized = manifest?.locales?.[locale]?.captures?.[entry.id];
  const steps = localized?.steps ?? manifestLocalized?.steps;
  const waitFor = localized?.waitFor ?? manifestLocalized?.waitFor;
  const scrollTo = localized?.scrollTo ?? manifestLocalized?.scrollTo;
  const crop = localized?.crop ?? manifestLocalized?.crop;
  return {
    ...entry,
    ...(steps !== undefined ? { steps } : {}),
    ...(waitFor !== undefined ? { waitFor } : {}),
    ...(scrollTo !== undefined ? { scrollTo } : {}),
    ...(crop !== undefined ? { crop } : {}),
  };
}

export function localStorageManifest(manifest: CaptureManifest, locale: CaptureLocale): CaptureManifest {
  const localeMeta = manifest.locales?.[locale];
  return {
    ...manifest,
    locale: CAPTURE_LOCALE_INTL_TAG[locale],
    generated_for: localeMeta?.generated_for ?? manifest.generated_for,
    captures: manifest.captures.map((entry) => {
      const meta = resolveCaptureMetadata(entry, locale, manifest);
      return { ...entry, caption: meta.caption, state: meta.state, page: meta.page };
    }),
  };
}

export function buildCaptureMetadataDocument(opts: {
  scenario: string;
  locale: CaptureLocale;
  manifestPath: string;
  manifest: CaptureManifest;
}): CaptureMetadataDocument {
  return {
    scenario: opts.scenario,
    locale: opts.locale,
    intl_tag: CAPTURE_LOCALE_INTL_TAG[opts.locale],
    manifest: opts.manifestPath,
    generated_for: opts.manifest.generated_for,
    captures: opts.manifest.captures.map((entry) => {
      const meta = resolveCaptureMetadata(entry, opts.locale, opts.manifest);
      return {
        id: entry.id,
        file: entry.file,
        page: meta.page,
        caption: meta.caption,
        state: meta.state,
        locale: opts.locale,
      };
    }),
  };
}

export interface ScenarioCaptureSeedPlan {
  scenarioId: string;
  track: "brownfield" | "greenfield";
  mode: "showcase" | "practice";
  checkpoint: string | null;
  idPrefix?: string;
  committeeDemo: boolean;
  ids: Record<string, string>;
  tokens: Record<string, string>;
}

/** Resolve catalog-driven seed metadata and manifest tokens for a training scenario (practice displays l01). */
export function scenarioCaptureSeedPlan(scenarioId: string): ScenarioCaptureSeedPlan | null {
  const def = getScenarioDef(scenarioId);
  if (!def) return null;
  const copyLearnerNo = def.mode === "practice" ? 1 : null;
  const seed = dealCopySeed(def, copyLearnerNo);
  const prefix = dealCopyPrefix(def, copyLearnerNo) ?? (def.track === "brownfield" ? "demo-s1-s12" : "demo-gf");
  const tokens: Record<string, string> = {
    bfOpp: seed.opportunityId,
    bfProj: seed.projectId,
    bfTarget: `${prefix}-target-1`,
    bfCompany: seed.companyId,
    gfOpp: seed.opportunityId,
    gfProj: seed.projectId,
  };
  return {
    scenarioId: def.id,
    track: def.track,
    mode: def.mode,
    checkpoint: def.checkpoint,
    idPrefix: prefix,
    committeeDemo: def.committeeDemo,
    ids: { ...seed },
    tokens,
  };
}

/** Resolve a manifest actor to the scenario persona account used for training captures. */
export function resolveTrainingCapturePersona(
  actor: CaptureActor,
  actorMap: Record<string, TrainingCapturePersona> = {},
): TrainingCapturePersona | null {
  if (actor === "anon") return null;
  return actorMap[actor] ?? DEFAULT_TRAINING_ACTOR_PERSONA[actor] ?? null;
}

/** Scenario persona account id for training capture logins (practice uses learner l01). */
export function scenarioCaptureAccountId(
  scenarioId: string,
  persona: TrainingCapturePersona,
  learnerNo = 1,
): string | null {
  const def = getScenarioDef(scenarioId);
  if (!def) return null;
  return trainingAccountIdForPersona(def, persona, learnerNo);
}

/** True when a capture ID matches the repeatable --only prefix filter. */
export function matchesOnly(id: string, only: readonly string[]): boolean {
  return only.length === 0 || only.some((p) => id.startsWith(p));
}

export function isKnownCaptureLocale(value: string): value is CaptureLocale {
  return isCaptureLocale(value);
}

export type { CaptureArgs as CaptureCliArgs };
export const captureTrainingInternals = { join, resolve };
