/**
 * orca-dispatch-lib.ts — pure helpers for scripts/orca-dispatch.ts (designs
 * docs/designs/2026-12-04-orca-tier-model-dispatch-design.md and
 * docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md).
 * @version 2.1.1
 * v2.1.1 (2026-12-07, ADR-0114 renumber): citation-only update — the Orca ADR moved from 0113 to 0114 when a different ADR-0113 landed on main first; no behavior change.
 *
 * 2.1.0 (2026-12-07, QA findings M2 on the same design): `pickEffort` distinguishes
 * "catalog lists no effort level" from "supports the wanted level" — an absent efforts
 * array (or one that filters down to nothing) now yields no `--effort` at all, with
 * `effort: null`, `effortSubstituted: false` and a `catalog reports no efforts for
 * <model>` reason, instead of passing the tier's level unchecked (QA M2).
 *
 * 2.0.0 (2026-12-07, design docs/designs/2026-12-07-orca-multi-tool-tier-routing-design.md
 * §3, §8, §11 — ADR-0114): multi-route model pinning. `models.<platform>.<tier>`
 * stays the tier SSOT; the new `orca_routes` schema block maps a logical platform
 * to one or more Orca launch routes (agent id + provider + model form + effort
 * policy), and `translateModelId` turns a registry id into the id that route's Orca
 * agent accepts. Catalog reading is `orca agent models --agent <id> --json` only
 * (parseOrcaModels: six verified payload shapes, typed failures, no `unchecked`
 * fallback); `parseAgyModels` / `parseCodexCatalog` and the `unchecked` Source are
 * deleted with the single-catalog design. `EFFORT_ORDER` gains `off` (it must rank
 * below `low` or a high-tier wish could select it) and the catalog's literal
 * `default` effort is filtered out before ranking. Resolution now records
 * effortRequested / effort / effortPolicy / effortSubstituted so the "nearest at or
 * above" rounding (§8) is auditable instead of a footnote.
 *
 * 1.1.0 (2026-12-04, T-20261204-004 — design
 * docs/designs/2026-12-04-orca-codex-unattended-launch-design.md §3.2/§3.3): Codex
 * unattended-launch trust detection helpers — probeSchedule, classifyObservation /
 * classifyWorkerShowOutput, computeHooksHash, lastTrustedHooksHash, EXIT_BLOCKED.
 *
 * Tier → model resolution for agents launched through Orca. Everything here is
 * pure (no fs, no spawn) so the resolution rules are unit-testable; the CLI
 * supplies the agent frontmatter, the registry JSON, the route table and the
 * per-agent catalog.
 *
 * Resolution is done AT DISPATCH TIME against the route's own Orca catalog because
 * model availability is per account (the Antigravity catalog on a personal account
 * lists only the Hydrogen family). The tier is a capability FLOOR (2026-09-29
 * design): an unavailable tier model may be replaced by a model of a HIGHER tier,
 * never silently by a lower one.
 */
import { load as loadYaml } from "js-yaml";

export type Tier = "high" | "medium" | "low";
export const TIERS: readonly Tier[] = ["high", "medium", "low"];

/**
 * Registry platform vocabulary (design 2026-12-07 §11; mirrors
 * scripts/validate-model-registry.ts PLATFORMS). `--platform` accepts every entry;
 * a platform with no route refuses with a typed message, not a usage error.
 */
export const PLATFORMS = [
  "claude",
  "gemini",
  "antigravity",
  "gemini-cli",
  "codex",
  "deepseek",
  "hermes",
  "zai",
  "zcode",
] as const;
export type Platform = (typeof PLATFORMS)[number];

/**
 * Pre-routes platform→Orca-agent mapping, kept only for the §17.2 compatibility
 * path (a workspace whose schema has no `orca_routes` block yet keeps today's
 * behaviour for exactly these three platforms).
 */
export const ORCA_AGENT_ID = {
  claude: "claude",
  codex: "codex",
  antigravity: "antigravity",
} as const;

/** Tier → reasoning effort (design §9 Q2: tier-equal; the route/effort policy and the catalog adjust it). */
export const EFFORT_BY_TIER: Record<Tier, string> = { high: "high", medium: "medium", low: "low" };

/** Effort levels from weakest to strongest. `off` must rank below `low` (design §8). */
export const EFFORT_ORDER = ["off", "low", "medium", "high", "xhigh", "max", "ultra"] as const;

/** A provider label, not a level: never selected as an effort (design §8). */
const CATALOG_PSEUDO_EFFORTS = new Set(["default"]);

// ── frontmatter / registry ──────────────────────────────────────────────────

/**
 * Tier of an agent from its frontmatter: the ADR-0102 scalar `tier:` or a uniform
 * legacy per-platform block. Mixed, absent or invalid → null (the wrapper refuses).
 */
export function parseAgentTier(content: string): Tier | null {
  const fm = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fm) return null;
  let doc: Record<string, unknown> | null;
  try {
    doc = loadYaml(fm[1] ?? "") as Record<string, unknown> | null;
  } catch {
    return null;
  }
  const raw = doc?.tier;
  const norm = (v: unknown): string => String(v).trim().toLowerCase();
  let value: string | null = null;
  if (typeof raw === "string") value = norm(raw);
  else if (raw && typeof raw === "object") {
    const distinct = new Set(Object.values(raw as Record<string, unknown>).map(norm));
    if (distinct.size === 1) value = [...distinct][0] ?? null;
  }
  return value !== null && (TIERS as readonly string[]).includes(value) ? (value as Tier) : null;
}

/** `models.<platform>` of docs/workspace-schema.json as tier → model id, or null when absent/incomplete. */
export function registryModels(schema: unknown, platform: string): Record<Tier, string> | null {
  const block = (schema as { models?: Record<string, Record<string, unknown>> } | null)?.models?.[platform];
  if (!block) return null;
  const out: Partial<Record<Tier, string>> = {};
  for (const t of TIERS) {
    const id = block[t];
    if (typeof id !== "string" || id.trim() === "") return null;
    out[t] = id.trim();
  }
  return out as Record<Tier, string>;
}

// ── route table (design §3) ─────────────────────────────────────────────────

export type ModelForm = "registry-id" | "provider-prefixed";
export type EffortSurface = "any" | "chat";

/** One Orca launch route: the harness (`agent`) plus how a registry id becomes that harness's id. */
export interface OrcaRoute {
  route: string;
  agent: string;
  pinnable: boolean;
  /** Required when `pinnable:false`: the command and the literal error (design §3.1). */
  evidence?: string;
  model_form?: ModelForm;
  provider?: string;
  model_aliases?: Record<string, string>;
  /** `tier` (default) or `fixed:<level>`. */
  effort_policy?: string;
  /** `chat` = Orca applies `--effort` only on the chat surface (dsh). */
  effort_surface?: EffortSurface;
}

export type OrcaRouteTable = Record<string, OrcaRoute[]>;

/**
 * Read `orca_routes.platforms` from the schema. Pure and tolerant: a shape the
 * Step 6 validator rejects is skipped here (never trusted at dispatch time).
 * Returns null when the block is absent (§17.2 legacy compatibility).
 */
export function orcaRoutes(schema: unknown): OrcaRouteTable | null {
  const block = (schema as { orca_routes?: { platforms?: unknown } } | null)?.orca_routes?.platforms;
  if (!block || typeof block !== "object") return null;
  const out: OrcaRouteTable = {};
  for (const [platform, raw] of Object.entries(block as Record<string, unknown>)) {
    if (!Array.isArray(raw)) continue;
    const routes: OrcaRoute[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue;
      const r = entry as Record<string, unknown>;
      const route = typeof r.route === "string" ? r.route.trim() : "";
      const agent = typeof r.agent === "string" ? r.agent.trim() : "";
      if (!route || !agent) continue;
      const modelForm =
        r.model_form === "provider-prefixed" || r.model_form === "registry-id" ? r.model_form : undefined;
      const aliases =
        r.model_aliases && typeof r.model_aliases === "object" && !Array.isArray(r.model_aliases)
          ? Object.fromEntries(
              Object.entries(r.model_aliases as Record<string, unknown>).filter(
                (e): e is [string, string] => typeof e[1] === "string",
              ),
            )
          : undefined;
      routes.push({
        route,
        agent,
        pinnable: r.pinnable === true,
        ...(typeof r.evidence === "string" && r.evidence.trim() ? { evidence: r.evidence.trim() } : {}),
        ...(modelForm ? { model_form: modelForm } : {}),
        ...(typeof r.provider === "string" && r.provider.trim() ? { provider: r.provider.trim() } : {}),
        ...(aliases ? { model_aliases: aliases } : {}),
        ...(typeof r.effort_policy === "string" ? { effort_policy: r.effort_policy.trim() } : {}),
        ...(r.effort_surface === "chat" ? { effort_surface: "chat" as const } : {}),
      });
    }
    out[platform] = routes;
  }
  return out;
}

/** The routes declared for one logical platform; [] = declared with none, null = block absent. */
export function routesForPlatform(schema: unknown, platform: string): OrcaRoute[] | null {
  const table = orcaRoutes(schema);
  return table === null ? null : (table[platform] ?? []);
}

/**
 * §17.2 compatibility: a workspace schema without `orca_routes` keeps the
 * 2026-12-04 behaviour for the three platforms that had one agent each. Any other
 * platform gets null — without routes there is no provider mapping and guessing one
 * in code is exactly what the route table exists to prevent.
 */
export function legacyRoutes(platform: string): OrcaRoute[] | null {
  const agent = (ORCA_AGENT_ID as Record<string, string>)[platform];
  return agent ? [{ route: platform, agent, pinnable: true, model_form: "registry-id" }] : null;
}

export type RouteSelection =
  | { ok: true; route: OrcaRoute; explicit: boolean }
  | { ok: false; kind: "no-route" }
  | { ok: false; kind: "unpinnable"; routes: OrcaRoute[] }
  | { ok: false; kind: "unknown-route"; available: string[] };

/**
 * Route resolution (design §3.2). `--route` names one route and disables
 * cross-route fallback; otherwise the first `pinnable:true` route is the default.
 * An all-unpinnable platform is a typed refusal, not "no route" — the operator needs
 * the route ids to pass `--allow-unpinned` deliberately.
 */
export function resolveRoute(routes: OrcaRoute[], routeId?: string): RouteSelection {
  if (routeId) {
    const found = routes.find((r) => r.route === routeId);
    if (!found) return { ok: false, kind: "unknown-route", available: routes.map((r) => r.route) };
    return { ok: true, route: found, explicit: true };
  }
  if (routes.length === 0) return { ok: false, kind: "no-route" };
  const pinnable = routes.find((r) => r.pinnable);
  if (!pinnable) return { ok: false, kind: "unpinnable", routes };
  return { ok: true, route: pinnable, explicit: false };
}

/** Translate a registry id into the id the route's harness accepts (design §3.1). */
export function translateModelId(route: OrcaRoute, registryId: string): string {
  const aliased = route.model_aliases?.[registryId] ?? registryId;
  if ((route.model_form ?? "registry-id") === "provider-prefixed") {
    if (aliased.includes("/")) return aliased;
    return `${route.provider ?? ""}/${aliased}`;
  }
  return aliased;
}

/** `effort_policy` → the policy label recorded in evidence plus its fixed level (null for `tier`). */
export function effortPolicyOf(route: OrcaRoute): { policy: string; fixed: string | null } {
  const raw = route.effort_policy ?? "tier";
  return raw.startsWith("fixed:")
    ? { policy: raw, fixed: raw.slice("fixed:".length) }
    : { policy: "tier", fixed: null };
}

// ── catalogs (design §2) ────────────────────────────────────────────────────

/** model id → supported efforts (undefined = the catalog does not say). */
export type Catalog = Map<string, string[] | undefined>;

/** `orca agent models` failures, typed by `error.code` (design §2 shapes 4-6). */
export type CatalogErrorKind = "unpinnable" | "catalog-unavailable" | "unknown-agent" | "malformed";

export interface OrcaCatalog {
  /** native model id → supported efforts, the literal `default` label filtered out. */
  models: Catalog;
  /** `result.fetchedAt` — proves a live vs cached catalog (design §12). */
  fetchedAt: number | null;
  /** `result.origin` (verified value: "probe"). */
  origin: string | null;
  /** The single model's `defaultEffort` as reported (antigravity: "high"). */
  defaultEffort: string | null;
}

export interface OrcaCatalogResult {
  ok: boolean;
  catalog?: OrcaCatalog;
  error?: { kind: CatalogErrorKind; code: string | null; message: string };
}

/**
 * Normalize one catalog model id. DeepSeek Harness reports an array form
 * (`["deepseek-official","deepseek-v4-pro"]`), which `--model` documents as
 * `provider/model`; every other agent reports the id verbatim.
 */
export function normalizeModelId(raw: string): string {
  const text = raw.trim();
  if (!text.startsWith("[")) return text;
  try {
    const parts = JSON.parse(text) as unknown;
    if (Array.isArray(parts) && parts.length >= 2) {
      return parts.map((p) => String(p)).join("/");
    }
  } catch {
    // not JSON after all — fall through to the raw id
  }
  return text;
}

function effortValues(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const values = raw
    .map((e) => (typeof e === "string" ? e : String((e as { value?: unknown })?.value ?? "")))
    .map((v) => v.trim())
    .filter((v) => v !== "" && !CATALOG_PSEUDO_EFFORTS.has(v));
  return [...new Set(values)];
}

/**
 * Parse one `orca agent models --agent <id> --json` payload. Six verified shapes:
 * plain ids (claude/codex/antigravity), `provider/model` ids (opencode), array-form
 * ids (dsh), `capability_unsupported`, `model_catalog_unavailable` and
 * `invalid_argument`. Never exits and never returns a usable catalog for an
 * unrecognized shape: an unknown failure is `malformed`, i.e. fail closed.
 */
export function parseOrcaModels(json: unknown): OrcaCatalogResult {
  const body = json as
    | { ok?: unknown; result?: unknown; error?: { code?: unknown; message?: unknown } | null }
    | null
    | undefined;
  if (!body || typeof body !== "object") {
    return { ok: false, error: { kind: "malformed", code: null, message: "empty or non-object payload" } };
  }
  if (body.ok === false) {
    const code = typeof body.error?.code === "string" ? body.error.code : null;
    const message = typeof body.error?.message === "string" ? body.error.message : "(no message)";
    const kind: CatalogErrorKind =
      code === "capability_unsupported"
        ? "unpinnable"
        : code === "model_catalog_unavailable"
          ? "catalog-unavailable"
          : code === "invalid_argument"
            ? "unknown-agent"
            : "malformed";
    return { ok: false, error: { kind, code, message } };
  }
  const result = body.result as { models?: unknown; fetchedAt?: unknown; origin?: unknown } | null | undefined;
  if (!result || typeof result !== "object" || !Array.isArray(result.models)) {
    return { ok: false, error: { kind: "malformed", code: null, message: "payload has no result.models array" } };
  }
  const models: Catalog = new Map();
  let defaultEffort: string | null = null;
  for (const entry of result.models as Array<Record<string, unknown>>) {
    if (!entry || typeof entry !== "object") continue;
    const rawId = entry.id ?? entry.slug;
    if (typeof rawId !== "string" || rawId.trim() === "") continue;
    const id = normalizeModelId(rawId);
    models.set(id, effortValues(entry.efforts));
    if (defaultEffort === null && typeof entry.defaultEffort === "string" && entry.defaultEffort.trim() !== "") {
      defaultEffort = entry.defaultEffort.trim();
    }
  }
  if (models.size === 0) {
    return { ok: false, error: { kind: "malformed", code: null, message: "catalog lists no models" } };
  }
  return {
    ok: true,
    catalog: {
      models,
      fetchedAt: typeof result.fetchedAt === "number" ? result.fetchedAt : null,
      origin: typeof result.origin === "string" ? result.origin : null,
      defaultEffort,
    },
  };
}

// ── resolution ──────────────────────────────────────────────────────────────

export type Source = "registry" | "route-fallback" | "fallback-higher" | "degraded" | "unpinned" | "refused";

export interface RouteResolution {
  ok: boolean;
  source: Source;
  tier: Tier;
  route: OrcaRoute;
  /** The registry id the tier asked for (before route translation). */
  requestedModel: string;
  /** The route-native id actually passed to Orca (undefined when unpinned/refused). */
  model?: string;
  effortRequested: string;
  effort?: string;
  effortPolicy: string;
  effortSubstituted: boolean;
  reason?: string;
  /** Models the catalog did list, for the refusal message (first 8). */
  available?: Array<{ model: string; efforts: string[] | undefined }>;
  defaultEffort?: string | null;
}

function rankEffort(e: string): number {
  const i = (EFFORT_ORDER as readonly string[]).indexOf(e);
  return i === -1 ? Number.MAX_SAFE_INTEGER : i;
}

/** Smallest supported effort >= wanted; else the largest supported one. `default`/unknown values never win. */
export type EffortPick =
  | { kind: "level"; effort: string; substituted: boolean }
  /** The catalog lists no effort level for this model (absent, or every value filtered as a
   * pseudo-value): `--effort` must not be passed at all (QA M2). */
  | { kind: "none" };

export function pickEffort(wanted: string, supported: string[] | undefined): EffortPick {
  const levels = (supported ?? []).filter((e) => !CATALOG_PSEUDO_EFFORTS.has(e));
  if (levels.length === 0) return { kind: "none" };
  if (levels.includes(wanted)) return { kind: "level", effort: wanted, substituted: false };
  const sorted = [...levels].sort((a, b) => rankEffort(a) - rankEffort(b));
  const atLeast = sorted.find((e) => rankEffort(e) >= rankEffort(wanted));
  const effort = atLeast ?? (sorted[sorted.length - 1] as string);
  return { kind: "level", effort, substituted: effort !== wanted };
}

export interface ResolveOptions {
  tier: Tier;
  registry: Record<Tier, string>;
  route: OrcaRoute;
  catalog: Catalog;
  /** Explicitly accept a lower-capability model when no model at or above the tier exists. */
  allowLower?: boolean;
  /** Override the tier-derived (or fixed) effort. */
  effort?: string;
  /** The catalog's reported default effort (evidence/refusal text only). */
  defaultEffort?: string | null;
}

/**
 * Resolve a tier against one route's catalog (design §3.2 floor rule + §8 effort
 * rule). `model_aliases` are applied AFTER the floor rule settles which registry id
 * wins, so aliases never participate in tier selection.
 */
export function resolveModelInRoute(opts: ResolveOptions): RouteResolution {
  const { tier, registry, route, catalog } = opts;
  const requestedModel = registry[tier];
  const { policy, fixed } = effortPolicyOf(route);
  const effortRequested = opts.effort ?? EFFORT_BY_TIER[tier];
  // An explicit --effort beats the route's fixed policy (design §11: the fixed
  // level is the default posture, the flag is the per-dispatch override).
  const wantedEffort = opts.effort ?? fixed ?? EFFORT_BY_TIER[tier];
  const effortPolicy = policy;

  const useModel = (registryId: string, source: Source, reason?: string): RouteResolution => {
    const model = translateModelId(route, registryId);
    const pick = pickEffort(wantedEffort, catalog.get(model));
    // M2: a catalog that lists no effort level for this model is "unknown", not
    // "supports everything" — never pass --effort, and say why in the evidence.
    if (pick.kind === "none") {
      const why = [reason, `catalog reports no efforts for ${model}`].filter(Boolean).join("; ");
      return {
        ok: true,
        source,
        tier,
        route,
        requestedModel,
        model,
        effortRequested,
        effortPolicy,
        effortSubstituted: false,
        ...(why ? { reason: why } : {}),
      };
    }
    const effort = pick.effort;
    const effortSubstituted = effort !== effortRequested;
    const effortNote = !effortSubstituted
      ? undefined
      : effort !== wantedEffort
        ? `effort ${effortRequested} not supported by the model; using ${effort}`
        : `effort policy fixed:${fixed} (the ${tier} tier asks for ${effortRequested})`;
    const why = [reason, effortNote].filter(Boolean).join("; ");
    return {
      ok: true,
      source,
      tier,
      route,
      requestedModel,
      model,
      effortRequested,
      effort,
      effortPolicy,
      effortSubstituted,
      ...(why ? { reason: why } : {}),
    };
  };

  const nativeFor = (registryId: string): string => translateModelId(route, registryId);
  if (catalog.has(nativeFor(requestedModel))) return useModel(requestedModel, "registry");

  // Floor semantics: only models of a HIGHER tier may stand in, nearest first.
  const higher = TIERS.slice(0, TIERS.indexOf(tier)).reverse();
  for (const t of higher) {
    const candidate = registry[t];
    if (catalog.has(nativeFor(candidate))) {
      return useModel(
        candidate,
        "fallback-higher",
        `tier model ${requestedModel} is not available; using ${t}-tier model ${candidate}`,
      );
    }
  }

  const available = [...catalog.keys()].slice(0, 8).map((model) => ({ model, efforts: catalog.get(model) }));
  if (opts.allowLower) {
    // Explicit opt-in: prefer a lower-tier registry model, else the first available model.
    const lower = TIERS.slice(TIERS.indexOf(tier) + 1).map((t) => registry[t]);
    const pick = lower.find((m) => catalog.has(nativeFor(m))) ?? [...catalog.keys()][0];
    if (pick) {
      return useModel(
        // When the pick came from the catalog it is already native; translate is a no-op for listed ids.
        pick,
        "degraded",
        `no model at or above the ${tier} tier is available (wanted ${requestedModel}); --allow-lower selected ${pick}`,
      );
    }
  }
  return {
    ok: false,
    source: "refused",
    tier,
    route,
    requestedModel,
    effortRequested,
    effortPolicy,
    effortSubstituted: false,
    available,
    defaultEffort: opts.defaultEffort ?? null,
    reason: `model ${nativeFor(requestedModel)} (tier ${tier}) is not available and no model at or above the tier is; available: ${available.map((a) => a.model).join(", ") || "(none)"}. Re-run with --allow-lower to accept a lower-capability model.`,
  };
}

/** An unpinned launch (design §7 step 3): no model, no effort, the tier recorded as advisory. */
export function unpinnedResolution(opts: {
  tier: Tier;
  registry: Record<Tier, string>;
  route: OrcaRoute;
  effort?: string;
}): RouteResolution {
  const { policy, fixed } = effortPolicyOf(opts.route);
  return {
    ok: true,
    source: "unpinned",
    tier: opts.tier,
    route: opts.route,
    requestedModel: opts.registry[opts.tier],
    effortRequested: opts.effort ?? fixed ?? EFFORT_BY_TIER[opts.tier],
    effortPolicy: policy,
    effortSubstituted: false,
    reason: `route ${opts.route.route} is unpinnable: Orca cannot enforce the tier on ${opts.route.agent}`,
  };
}

// ── Orca command line ───────────────────────────────────────────────────────

export type Mode = "launch" | "worker" | "worktree";

export interface OrcaArgsInput {
  mode: Mode;
  agentId: string;
  /** Omitted for an unpinned launch (Orca then runs the harness's own model). */
  model?: string;
  /** Only meaningful with a model: Orca rejects `--effort` without `--model`. */
  effort?: string;
  prompt: string;
  surface?: string;
  worktree?: string;
  repo?: string;
  name?: string;
}

/** argv for the Orca CLI (never joined into a shell string; the prompt stays one argv element). */
export function buildOrcaArgs(i: OrcaArgsInput): string[] {
  const common = [
    "--agent",
    i.agentId,
    ...(i.model ? ["--model", i.model] : []),
    ...(i.model && i.effort ? ["--effort", i.effort] : []),
  ];
  if (i.mode === "launch") {
    return [
      "agent",
      "launch",
      ...common,
      ...(i.worktree ? ["--worktree", i.worktree] : []),
      "--surface",
      i.surface ?? "terminal",
      "--prompt",
      i.prompt,
      "--json",
    ];
  }
  if (i.mode === "worktree") {
    if (!i.name) throw new Error("--name is required for --mode worktree");
    return [
      "worktree",
      "create",
      "--name",
      i.name,
      ...(i.repo ? ["--repo", i.repo] : []),
      ...common,
      "--surface",
      i.surface ?? "terminal",
      "--prompt",
      i.prompt,
      "--json",
    ];
  }
  return [
    "orchestration",
    "worker-start",
    ...common,
    ...(i.worktree ? ["--worktree", i.worktree] : []),
    "--spec",
    i.prompt,
    "--json",
  ];
}

// ── Codex unattended-launch trust detection (design 2026-12-04-orca-codex-unattended-launch-design.md) ──

/** New exit code alongside 0/1/2: launched but parked on the Codex "Hooks need review" dialog. */
export const EXIT_BLOCKED = 3;

/** Post-launch probe schedule: PROBE_COUNT probes evenly spread across PROBE_SPREAD_MS. */
export const PROBE_COUNT = 3;
export const PROBE_SPREAD_MS = 30_000;

/** Offsets (ms from now) at which `worker-show` is polled: 3 probes over ~30 s → [0, 15000, 30000]. */
export function probeSchedule(spreadMs: number = PROBE_SPREAD_MS, count: number = PROBE_COUNT): number[] {
  const n = Math.max(1, Math.floor(count));
  const spread = Math.max(0, Math.floor(spreadMs));
  return Array.from({ length: n }, (_, i) => (n === 1 ? 0 : Math.round((spread * i) / (n - 1))));
}

export interface ProbeOutcome {
  /** blocked = parked on the hooks-review dialog; clear = no wait; unknown = absent field, unrecognized shape or unusable output (never guessed). */
  verdict: "blocked" | "clear" | "unknown";
  /** Evidence kind as reported ("hook", "prompt-text", …), or the raw string seen on an unrecognized shape. */
  kind: string | null;
  /** The parked prompt text when the response carries one. */
  prompt: string | null;
  /** Quoted evidence for the loud unrecognized-shape warning. */
  raw: string | null;
  /** True when a non-null agentWait was seen (drives the loud warning even when the kind is unreadable). */
  waitSeen: boolean;
  /** True only when a parsed observation had NO agentWait field at all (older host that never looked). */
  absentField: boolean;
}

const KIND_KEYS = ["kind", "evidence", "evidenceKind", "reason"];
const PROMPT_KEYS = ["prompt", "text", "message", "title"];

function firstString(o: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim() !== "") return v;
  }
  return null;
}

/** The object that should carry `agentWait`: observation, result.observation, result, or the body itself. */
export function extractObservation(parsed: unknown): Record<string, unknown> | null {
  const has = (o: unknown): o is Record<string, unknown> => !!o && typeof o === "object" && "agentWait" in o;
  const p = parsed as Record<string, unknown> | null;
  if (has(p?.observation)) return p.observation as Record<string, unknown>;
  const r = p?.result as Record<string, unknown> | undefined;
  if (has(r?.observation)) return (r as { observation: Record<string, unknown> }).observation;
  if (has(r)) return r;
  if (has(p)) return p;
  return null;
}

function clip(text: string): string {
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

/**
 * Classify one `worker-show` observation (design §3.2 item 2). agentWait null → clear;
 * field ABSENT → unknown (absentField, never guessed); non-null with kind "hook", or kind
 * "prompt-text" whose prompt names the hooks-review dialog → blocked; ANY other non-null
 * shape → unknown with waitSeen (loud warning path — never a false BLOCKED).
 */
export function classifyObservation(observation: unknown): ProbeOutcome {
  if (!observation || typeof observation !== "object" || !("agentWait" in observation)) {
    return { verdict: "unknown", kind: null, prompt: null, raw: null, waitSeen: false, absentField: true };
  }
  const wait = (observation as Record<string, unknown>).agentWait;
  if (wait === null || wait === undefined) {
    return { verdict: "clear", kind: null, prompt: null, raw: null, waitSeen: false, absentField: false };
  }
  const raw = clip(JSON.stringify(wait) ?? "");
  if (!wait || typeof wait !== "object" || Array.isArray(wait)) {
    return { verdict: "unknown", kind: null, prompt: null, raw, waitSeen: true, absentField: false };
  }
  const w = wait as Record<string, unknown>;
  const kind = firstString(w, KIND_KEYS);
  const prompt = firstString(w, PROMPT_KEYS);
  if (kind === "hook") return { verdict: "blocked", kind, prompt, raw, waitSeen: true, absentField: false };
  if (kind === "prompt-text" && prompt && /hook/i.test(prompt)) {
    return { verdict: "blocked", kind, prompt, raw, waitSeen: true, absentField: false };
  }
  return { verdict: "unknown", kind, prompt, raw, waitSeen: true, absentField: false };
}

/** Parse one `worker-show` stdout payload. Unusable output → unknown (probe-failure case, quiet). */
export function classifyWorkerShowOutput(text: string): ProbeOutcome {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      verdict: "unknown",
      kind: null,
      prompt: null,
      raw: clip(text.trim()),
      waitSeen: false,
      absentField: false,
    };
  }
  const observation = extractObservation(parsed);
  if (!observation)
    return { verdict: "unknown", kind: null, prompt: null, raw: null, waitSeen: false, absentField: true };
  return classifyObservation(observation);
}

/**
 * SHA-256 over the sorted `~/.codex/hooks.json` entry set plus the `~/.codex/hooks/graft/`
 * listing (names and sizes only). Missing/unreadable inputs contribute nothing and the hash is
 * still computed. Design §3.3: hashes only — hook command contents and secrets never leave
 * this function's digest.
 */
export function computeHooksHash(
  hooksJsonText: string | null,
  graft: Array<{ name: string; size: number }> | null,
): string {
  const hasher = new Bun.CryptoHasher("sha256");
  for (const entry of [...hooksEntries(hooksJsonText)].sort()) hasher.update(`entry\t${entry}\n`);
  for (const line of (graft ?? []).map((f) => `graft\t${f.name}\t${f.size}`).sort()) hasher.update(`${line}\n`);
  return hasher.digest("hex");
}

/** Stable entry strings for hashing: top-level array, {hooks: {event: [...]}} or a flat object of arrays. */
export function hooksEntries(hooksJsonText: string | null): string[] {
  if (hooksJsonText === null || hooksJsonText.trim() === "") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(hooksJsonText);
  } catch {
    return [];
  }
  const out: string[] = [];
  const collect = (v: unknown): void => {
    if (Array.isArray(v)) for (const e of v) out.push(JSON.stringify(e) ?? "");
    else if (v && typeof v === "object") for (const x of Object.values(v as Record<string, unknown>)) collect(x);
  };
  if (Array.isArray(parsed)) collect(parsed);
  else if (parsed && typeof parsed === "object") {
    const hooks = (parsed as Record<string, unknown>).hooks;
    if (hooks && typeof hooks === "object") collect(hooks);
    else collect(parsed);
  }
  return out;
}

/**
 * The hooksHash of the last evidence line that was NOT blocked (blocked lines are skipped —
 * a change right after a person approved hooks is expected per design §8 Q2). Old-format
 * lines without a hash are skipped too. null = no trusted baseline yet → no comparison.
 */
export function lastTrustedHooksHash(jsonlLines: string[]): string | null {
  for (let i = jsonlLines.length - 1; i >= 0; i--) {
    const line = (jsonlLines[i] ?? "").trim();
    if (!line) continue;
    let parsed: { blocked?: unknown; hooksHash?: unknown };
    try {
      parsed = JSON.parse(line) as { blocked?: unknown; hooksHash?: unknown };
    } catch {
      continue;
    }
    if (parsed.blocked === true) continue;
    if (typeof parsed.hooksHash === "string" && parsed.hooksHash.length > 0) return parsed.hooksHash;
  }
  return null;
}
