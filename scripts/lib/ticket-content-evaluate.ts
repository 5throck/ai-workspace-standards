/** Enforce or observe ADR-0110 findings without ever logging matched text. @version 1.0.0 */
// @l2-propagate: false
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { classifyTicketContent, type ContentFinding, type SensitiveTerm } from "./ticket-content-guard.ts";
import type { ContentConfig } from "./ticket-content-config.ts";

export interface ContentEvaluation {
  findings: ContentFinding[];
  blocked: ContentFinding[];
  shadow: ContentFinding[];
}

function validDecision(
  root: string,
  ticketId: unknown,
  ruleKey: string,
  decision: unknown,
  decisionReader?: (id: string) => string | null,
): boolean {
  if (typeof ticketId !== "string" || typeof decision !== "string" || !/^DEC-\d{8}-\d{2,4}$/.test(decision))
    return false;
  const path = join(root, "docs/decisions", `${decision}.md`);
  const text = decisionReader ? decisionReader(decision) : existsSync(path) ? readFileSync(path, "utf8") : null;
  if (text === null) return false;
  return text.includes(ticketId) && text.includes(ruleKey) && /owner-confirmed false positive/i.test(text);
}

function satisfied(
  root: string,
  ticket: Record<string, unknown>,
  finding: ContentFinding,
  terms: SensitiveTerm[],
  decisionReader?: (id: string) => string | null,
): boolean {
  if (!Array.isArray(ticket.history)) return false;
  return ticket.history.some((entry) => {
    if (!entry || typeof entry !== "object") return false;
    const e = entry as Record<string, unknown>;
    if (
      e.rule !== finding.ruleKey ||
      e.field !== finding.fieldPath ||
      e.occurrence !== finding.occurrence ||
      e.span_len !== finding.spanLength
    )
      return false;
    if (e.action === "content-override")
      return finding.overridable && validDecision(root, ticket.id, finding.ruleKey, e.decision, decisionReader);
    if (e.action !== "content-ack" || finding.verdict !== "ACK" || typeof e.reason !== "string") return false;
    const reason = e.reason.trim();
    if (reason.length < 12 || reason.split(/\s+/).length < 3) return false;
    return !classifyTicketContent({ description: reason }, terms).some((f) => f.verdict !== "DISPLAY");
  });
}

export function evaluateTicketContent(
  root: string,
  ticket: Record<string, unknown>,
  config: ContentConfig,
  terms: SensitiveTerm[] = [],
  decisionReader?: (id: string) => string | null,
): ContentEvaluation {
  const findings = classifyTicketContent(ticket, terms);
  const active = findings.filter((f) => f.verdict !== "DISPLAY" && !satisfied(root, ticket, f, terms, decisionReader));
  return {
    findings,
    blocked: active.filter((f) => config[f.family] === "enforce"),
    shadow: active.filter((f) => config[f.family] === "shadow"),
  };
}

/** Log safe identifiers only. A malformed caller-supplied id is replaced. */
export function recordShadowFindings(root: string, id: unknown, findings: ContentFinding[]): void {
  if (!findings.length) return;
  const safeId = typeof id === "string" && /^[TU]-\d{8}-\d{3,4}$/.test(id) ? id : "unknown";
  const dir = join(root, ".pipeline-state");
  mkdirSync(dir, { recursive: true });
  const date = new Date().toISOString().slice(0, 10);
  const records = findings.map((f) =>
    JSON.stringify({ id: safeId, rule: f.ruleKey, field: f.fieldPath, occurrence: f.occurrence, date }),
  );
  appendFileSync(join(dir, "ticket-content-shadow.jsonl"), `${records.join("\n")}\n`, "utf8");
}
