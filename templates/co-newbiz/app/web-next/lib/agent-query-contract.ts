// Request contract for POST /api/agents/query (design 2026-12-21-agents-full-
// domain-workspace-design §3). Legacy opportunityId/projectId fields remain
// accepted and are mapped into the scope shape so older clients keep working.
import type { AgentScopeInput } from "./agent-context/scope.ts";

export const AGENT_QUERY_DOMAINS = ["stage", "library", "wiki", "glossary", "strategy", "flows"] as const;
export type AgentQueryDomain = (typeof AGENT_QUERY_DOMAINS)[number];

export class AgentQueryContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentQueryContractError";
  }
}

export interface ParsedAgentQuery {
  query: string;
  scopeInput: AgentScopeInput;
  stageId?: string;
  domains?: AgentQueryDomain[];
  industryName?: string;
}

function optionalString(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new AgentQueryContractError("Expected a string value.");
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

export function parseAgentQueryBody(body: unknown): ParsedAgentQuery {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AgentQueryContractError("Request body must be a JSON object.");
  }
  const raw = body as Record<string, unknown>;
  const query = optionalString(raw.query);
  if (!query) throw new AgentQueryContractError("query is required.");
  if (query.length > 2000) throw new AgentQueryContractError("query must be at most 2000 characters.");

  const stageId = optionalString(raw.stageId);
  const industryName = optionalString(raw.industryName);

  let domains: AgentQueryDomain[] | undefined;
  if (raw.domains !== undefined) {
    if (!Array.isArray(raw.domains)) throw new AgentQueryContractError("domains must be an array.");
    const out: AgentQueryDomain[] = [];
    for (const d of raw.domains) {
      if (typeof d !== "string" || !(AGENT_QUERY_DOMAINS as readonly string[]).includes(d)) {
        throw new AgentQueryContractError(`Unknown domain '${String(d)}'.`);
      }
      if (!out.includes(d as AgentQueryDomain)) out.push(d as AgentQueryDomain);
    }
    domains = out;
  }

  let scopeInput: AgentScopeInput;
  if (raw.scope !== undefined) {
    if (!raw.scope || typeof raw.scope !== "object" || Array.isArray(raw.scope)) {
      throw new AgentQueryContractError("scope must be an object.");
    }
    const s = raw.scope as Record<string, unknown>;
    const kind = s.kind;
    if (kind === "global") {
      scopeInput = { kind: "global" };
    } else if (kind === "opportunity") {
      const opportunityId = optionalString(s.opportunityId);
      if (!opportunityId) throw new AgentQueryContractError("scope.opportunityId is required.");
      scopeInput = { kind: "opportunity", opportunityId };
    } else if (kind === "project") {
      const projectId = optionalString(s.projectId);
      if (!projectId) throw new AgentQueryContractError("scope.projectId is required.");
      const scopeStage = optionalString(s.stageId);
      scopeInput = { kind: "project", projectId, ...(scopeStage ? { stageId: scopeStage } : {}) };
    } else {
      throw new AgentQueryContractError("scope.kind must be global, opportunity, or project.");
    }
  } else {
    const projectId = optionalString(raw.projectId);
    const opportunityId = optionalString(raw.opportunityId);
    // Prefer opportunity when both legacy ids are sent (the evaluation chain
    // requires the opportunity scope; old clients only sent opportunityId).
    if (opportunityId) scopeInput = { kind: "opportunity", opportunityId };
    else if (projectId) scopeInput = { kind: "project", projectId };
    else scopeInput = { kind: "global" };
  }

  return {
    query,
    scopeInput,
    ...(stageId ? { stageId } : {}),
    ...(domains ? { domains } : {}),
    ...(industryName ? { industryName } : {}),
  };
}
