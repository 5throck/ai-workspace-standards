// @version 1.0.0
/**
 * Optional MCP tool profiles (P0-3, design 2026-12-17-mcp-contract-improvements-design).
 *
 * Set CO_NEWBIZ_MCP_PROFILE to narrow the advertised tool set without changing
 * any handler or route. `all` (default) keeps the full registry. Scope filtering
 * still applies on top of the profile (e.g. an OAuth read token never sees write
 * or propose tools).
 */
import { GUIDE_STAGES } from "./stage-guides.generated.ts";

export const MCP_PROFILES = ["all", "read", "core", "governance", "s1-s4", "s5-s7", "s8-s12"] as const;
export type McpProfile = (typeof MCP_PROFILES)[number];

const STAGE_GROUPS: Readonly<Record<string, readonly string[]>> = {
  "s1-s4": ["S1", "S2", "S3", "S4"],
  "s5-s7": ["S5", "S6", "S7"],
  "s8-s12": ["S8", "S9", "S10", "S11", "S12"],
};

const ACTIVITY_STAGE = new Map<string, string>();
for (const stage of GUIDE_STAGES) {
  for (const activity of stage.activities) ACTIVITY_STAGE.set(activity.id, stage.id);
}

export function resolveMcpProfile(raw: string | undefined = process.env.CO_NEWBIZ_MCP_PROFILE): McpProfile {
  const normalized = (raw ?? "").trim().toLowerCase();
  if (!normalized) return "all";
  if (normalized === "governance") return "core";
  return (MCP_PROFILES as readonly string[]).includes(normalized) ? (normalized as McpProfile) : "all";
}

interface ProfilableTool {
  scope: string;
  stageActivities: readonly string[];
}

export function filterToolsForProfile<T extends ProfilableTool>(tools: readonly T[], profile: McpProfile): T[] {
  if (profile === "all") return [...tools];
  if (profile === "read") return tools.filter((t) => t.scope === "read");
  if (profile === "core") {
    return tools.filter((t) => t.stageActivities.length === 0 || t.scope === "propose");
  }
  const stages = new Set(STAGE_GROUPS[profile] ?? []);
  return tools.filter((t) => {
    if (t.stageActivities.length === 0 || t.scope === "propose") return true;
    return t.stageActivities.some((a) => stages.has(ACTIVITY_STAGE.get(a) ?? ""));
  });
}
