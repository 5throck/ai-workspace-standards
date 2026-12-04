/**
 * orca-dispatch-lib.ts — pure helpers for scripts/orca-dispatch.ts (design
 * docs/designs/2026-12-04-orca-tier-model-dispatch-design.md).
 * @version 1.0.0
 *
 * Tier → model resolution for agents launched through Orca. Everything here is
 * pure (no fs, no spawn) so the resolution rules are unit-testable; the CLI
 * supplies the agent frontmatter, the registry JSON and the platform catalog.
 *
 * Resolution is done AT DISPATCH TIME against the platform's own model catalog
 * (agy models, codex debug models) because model availability is per account
 * (the Antigravity catalog on a personal account lists only the Hydrogen family).
 * The tier is a capability FLOOR (2026-09-29 design): an unavailable tier model
 * may be replaced by a model of a HIGHER tier, never silently by a lower one.
 */
import { load as loadYaml } from "js-yaml";

export type Tier = "high" | "medium" | "low";
export const TIERS: readonly Tier[] = ["high", "medium", "low"];

/** Registry platforms the wrapper can launch through Orca, and their Orca agent ids. */
export const ORCA_AGENT_ID = {
  claude: "claude",
  codex: "codex",
  antigravity: "antigravity",
} as const;
export type Platform = keyof typeof ORCA_AGENT_ID;
export const PLATFORMS = Object.keys(ORCA_AGENT_ID) as Platform[];

/** Tier → reasoning effort (design §9 Q2: tier-equal; the CLI/model may adjust within what it supports). */
export const EFFORT_BY_TIER: Record<Tier, string> = { high: "high", medium: "medium", low: "low" };
const EFFORT_ORDER = ["low", "medium", "high", "xhigh", "max", "ultra"];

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

// ── catalogs ────────────────────────────────────────────────────────────────

/** model id → supported efforts (undefined = the catalog does not say). */
export type Catalog = Map<string, string[] | undefined>;

const AGY_EFFORT_SUFFIX = /-(low|medium|high|xhigh|max)$/;

/**
 * `agy models` prints `<id>\t<display name>` per model, with the effort baked into the id
 * (`gemini-4-hydrogen-xhigh`). Register the full ids AND the base id (suffix stripped) with
 * the efforts seen, because `--model <base> --effort <level>` is accepted.
 */
export function parseAgyModels(text: string): Catalog {
  const catalog: Catalog = new Map();
  for (const line of text.split(/\r?\n/)) {
    const id = line.split("\t")[0]?.trim() ?? "";
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(id) || !line.includes("\t")) continue; // skips "Fetching available models..."
    catalog.set(id, undefined);
    const m = id.match(AGY_EFFORT_SUFFIX);
    if (m) {
      const base = id.slice(0, id.length - m[0].length);
      const efforts = catalog.get(base) ?? [];
      efforts.push(m[1] as string);
      catalog.set(base, efforts);
    }
  }
  return catalog;
}

/** `codex debug models` JSON: a list (or {models: [...]}) of {slug, supported_reasoning_levels: [{effort}|string]}. */
export function parseCodexCatalog(json: unknown): Catalog {
  const list = Array.isArray(json) ? json : ((json as { models?: unknown[] } | null)?.models ?? []);
  const catalog: Catalog = new Map();
  for (const entry of list as Array<Record<string, unknown>>) {
    const slug = entry?.slug;
    if (typeof slug !== "string") continue;
    const levels = entry.supported_reasoning_levels;
    const efforts = Array.isArray(levels)
      ? levels
          .map((l) => (typeof l === "string" ? l : String((l as { effort?: unknown })?.effort ?? "")))
          .filter(Boolean)
      : undefined;
    catalog.set(slug, efforts);
  }
  return catalog;
}

// ── resolution ──────────────────────────────────────────────────────────────

export type Source = "registry" | "unchecked" | "fallback-higher" | "degraded" | "refused";
export interface Resolution {
  ok: boolean;
  source: Source;
  tier: Tier;
  requestedModel: string;
  model?: string;
  effort?: string;
  reason?: string;
}

/** Smallest supported effort >= wanted; else the largest supported one. */
function pickEffort(wanted: string, supported: string[] | undefined): { effort: string; note?: string } {
  if (!supported || supported.length === 0 || supported.includes(wanted)) return { effort: wanted };
  const rank = (e: string): number => {
    const i = EFFORT_ORDER.indexOf(e);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const sorted = [...supported].sort((a, b) => rank(a) - rank(b));
  const atLeast = sorted.find((e) => rank(e) >= rank(wanted));
  const effort = atLeast ?? (sorted[sorted.length - 1] as string);
  return { effort, note: `effort ${wanted} not supported by the model; using ${effort}` };
}

export interface ResolveOptions {
  tier: Tier;
  registry: Record<Tier, string>;
  /** null = the platform has no catalog command (Claude): the registry id is used unchecked. */
  catalog: Catalog | null;
  /** Explicitly accept a lower-capability model when no model at or above the tier exists. */
  allowLower?: boolean;
  /** Override the tier-derived effort. */
  effort?: string;
}

export function resolveModel(opts: ResolveOptions): Resolution {
  const { tier, registry, catalog } = opts;
  const requestedModel = registry[tier];
  const wantedEffort = opts.effort ?? EFFORT_BY_TIER[tier];

  if (catalog === null) {
    return { ok: true, source: "unchecked", tier, requestedModel, model: requestedModel, effort: wantedEffort };
  }

  const useModel = (model: string, source: Source, reason?: string): Resolution => {
    const { effort, note } = pickEffort(wantedEffort, catalog.get(model));
    const why = [reason, note].filter(Boolean).join("; ") || undefined;
    return { ok: true, source, tier, requestedModel, model, effort, ...(why ? { reason: why } : {}) };
  };

  if (catalog.has(requestedModel)) return useModel(requestedModel, "registry");

  // Floor semantics: only models of a HIGHER tier may stand in, nearest first.
  const higher = TIERS.slice(0, TIERS.indexOf(tier)).reverse();
  for (const t of higher) {
    const candidate = registry[t];
    if (catalog.has(candidate)) {
      return useModel(
        candidate,
        "fallback-higher",
        `tier model ${requestedModel} is not available; using ${t}-tier model ${candidate}`,
      );
    }
  }

  const available = [...catalog.keys()].slice(0, 8).join(", ");
  if (opts.allowLower) {
    // Explicit opt-in: prefer a lower-tier registry model, else the first available model.
    const lower = TIERS.slice(TIERS.indexOf(tier) + 1).map((t) => registry[t]);
    const pick = lower.find((m) => catalog.has(m)) ?? [...catalog.keys()][0];
    if (pick) {
      return useModel(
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
    requestedModel,
    reason: `model ${requestedModel} (tier ${tier}) is not available and no model at or above the tier is; available: ${available || "(none)"}. Re-run with --allow-lower to accept a lower-capability model.`,
  };
}

// ── Orca command line ───────────────────────────────────────────────────────

export type Mode = "launch" | "worker" | "worktree";

export interface OrcaArgsInput {
  mode: Mode;
  agentId: string;
  model: string;
  effort: string;
  prompt: string;
  surface?: string;
  worktree?: string;
  repo?: string;
  name?: string;
}

/** argv for the Orca CLI (never joined into a shell string; the prompt stays one argv element). */
export function buildOrcaArgs(i: OrcaArgsInput): string[] {
  const common = ["--agent", i.agentId, "--model", i.model, "--effort", i.effort];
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
