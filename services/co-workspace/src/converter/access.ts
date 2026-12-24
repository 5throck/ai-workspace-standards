/** Group access (touch point B4). LibreChat v0.8.9 has no machine route for permissions, so the
 * converter prints the steps for an administrator and never does this itself. */
import { remoteName, type SyncState } from "./sync";
import type { Team } from "./template";

export function shareSteps(team: Team, state: SyncState, group: string, webUrl: string): string[] {
  const id = (source: string) => state.objects[source]?.id ?? "?";
  const lead = team.agents.find((a) => a.lead)!;
  const specialists = team.agents.filter((a) => !a.lead);
  return [
    `[MANUAL] Share ${team.variant} with the group "${group}". An administrator does this in the web application ${webUrl}`,
    `  The management API has no permission route. Give the role "Viewer" only, so that members cannot change an object.`,
    `  1. Skills (${team.skills.length}): open the Skills panel, then for each skill: Share -> add the group "${group}" -> Viewer -> save.`,
    ...team.skills.map((s) => `       ${remoteName(team, s.name)}  (${id(s.source)})`),
    `  2. Specialist agents (${specialists.length}): open the Agent Builder, then for each agent: Share -> add the group -> Viewer -> save.`,
    ...specialists.map((a) => `       ${remoteName(team, a.name)}  (${id(a.source)})`),
    `  3. Lead agent, last: ${remoteName(team, lead.name)}  (${id(lead.source)})`,
    `  4. Check as a member of "${group}": the lead is selectable and reaches every specialist, and a person outside the group sees none.`,
    `[NOT VERIFIED] The converter cannot read or set group access. A specialist that a member cannot see is skipped silently.`,
  ];
}
