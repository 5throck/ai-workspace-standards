// Flow Console prompt coverage (design 2026-12-16-flow-console-prompt-coverage).
// Every prompt in prompts.json must be visible in the console. Prompts that map to a
// flow.spec activity render under that activity; the rest (no stage/activity) render in
// one of two named groups so the blueprint and the ledger can attribute them:
//   - "committee": the committee.* meeting prompts (dynamic seat agent),
//   - "platform":  cross-stage / platform prompts (gate briefs, PM router, site drafts).
// Pure projection of PM_CATALOG x AGENT_REGISTRY — no DB read, no runtime SSOT read.
import { AGENT_REGISTRY } from "./agent-registry.generated.ts";
import { PM_CATALOG, type PmCatalogEntry } from "./pm-catalog.generated.ts";

export type PromptGroupId = "platform" | "committee";
export type PromptGroup = "activity" | PromptGroupId;

/** Why a prompt cannot start a dry run (null = eligible). Mirrors dryRunnablePromptCheck. */
export type DryRunExclusion = "dynamic_agent";

export interface PromptGroupEntry {
  key: string;
  /** null = dynamic — the agent is declared by the call site at run time. */
  agentKey: string | null;
  /** Cost tier of the owning agent (high | medium | low); null for dynamic or undeclared. */
  agentTier: string | null;
  purpose: string | null;
  /** True when another prompt shares this exact purpose string — ledger counts are per purpose. */
  purposeShared: boolean;
  dryRun: { eligible: boolean; reason: DryRunExclusion | null };
}

export interface PromptGroupPayload {
  id: PromptGroupId;
  prompts: PromptGroupEntry[];
}

export const PROMPT_GROUP_ORDER: readonly PromptGroupId[] = ["platform", "committee"];
/** Ledger usage bucket for a group (summary.usageByActivity key). */
export const promptGroupUsageKey = (id: PromptGroupId): string => `group:${id}`;

export function promptGroupOf(entry: Pick<PmCatalogEntry, "promptKey" | "activityId" | "stageId">): PromptGroup {
  if (entry.activityId && entry.stageId) return "activity";
  return entry.promptKey.startsWith("committee.") ? "committee" : "platform";
}

const TIER_BY_AGENT = new Map(AGENT_REGISTRY.map((a) => [a.key, a.tier] as const));

export function buildPromptGroups(catalog: Record<string, PmCatalogEntry> = PM_CATALOG): PromptGroupPayload[] {
  const purposeCount = new Map<string, number>();
  for (const e of Object.values(catalog)) purposeCount.set(e.purpose, (purposeCount.get(e.purpose) ?? 0) + 1);
  const buckets = new Map<PromptGroupId, PromptGroupEntry[]>(PROMPT_GROUP_ORDER.map((id) => [id, []]));
  for (const entry of Object.values(catalog)) {
    const group = promptGroupOf(entry);
    if (group === "activity") continue;
    const dynamic = entry.agentKey === null;
    buckets.get(group)?.push({
      key: entry.promptKey,
      agentKey: entry.agentKey,
      agentTier: dynamic ? null : (TIER_BY_AGENT.get(entry.agentKey as string) ?? null),
      purpose: entry.purpose,
      purposeShared: (purposeCount.get(entry.purpose) ?? 0) > 1,
      dryRun: { eligible: !dynamic, reason: dynamic ? "dynamic_agent" : null },
    });
  }
  return PROMPT_GROUP_ORDER.map((id) => ({
    id,
    prompts: (buckets.get(id) ?? []).sort((a, b) => a.key.localeCompare(b.key)),
  })).filter((g) => g.prompts.length > 0);
}

/** purpose string -> owning group (purpose is the exact catalog purpose the call site logs).
 *  Shared purposes (gate briefs) resolve to a group only when every owner agrees. */
export function groupByPurpose(catalog: Record<string, PmCatalogEntry> = PM_CATALOG): Map<string, PromptGroup> {
  const m = new Map<string, PromptGroup>();
  const conflicted = new Set<string>();
  for (const entry of Object.values(catalog)) {
    const g = promptGroupOf(entry);
    const prev = m.get(entry.purpose);
    if (prev !== undefined && prev !== g) conflicted.add(entry.purpose);
    m.set(entry.purpose, g);
  }
  for (const p of conflicted) m.delete(p);
  return m;
}

/** Group id for a logged purpose when it belongs to a prompt group; null for activity-mapped or unknown. */
export function promptGroupOfPurpose(
  byPurpose: Map<string, PromptGroup>,
  purpose: string | null,
): PromptGroupId | null {
  const g = purpose ? byPurpose.get(purpose) : undefined;
  return g === "platform" || g === "committee" ? g : null;
}
