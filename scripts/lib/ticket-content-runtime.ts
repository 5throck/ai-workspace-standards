/** Shared runtime adapter for ADR-0110 store and intake call sites. @version 1.0.0 */
// @l2-propagate: false
import { resolve } from "node:path";
import { readContentConfig, readSensitiveTerms } from "./ticket-content-config.ts";
import { evaluateTicketContent, recordShadowFindings } from "./ticket-content-evaluate.ts";
import { classifyTicketContent } from "./ticket-content-guard.ts";
import { kstIso } from "../helpers/kst-time.ts";

const root = resolve(import.meta.dir, "../..");
let warnedMissing = false;

export function checkTicketContent(ticket: Record<string, unknown>) {
  const config = readContentConfig(root);
  const loaded = readSensitiveTerms();
  if (loaded.warning && !warnedMissing) {
    console.warn(`[ticket-content] WARN: ${loaded.warning}`);
    warnedMissing = true;
  }
  const result = evaluateTicketContent(root, ticket, config, loaded.terms);
  recordShadowFindings(root, ticket.id, result.shadow);
  for (const f of result.shadow)
    console.warn(`[ticket-content] would_block:${f.ruleKey} ${f.fieldPath}#${f.occurrence}`);
  return result;
}

export function guardTicketWrite(ticket: Record<string, unknown>): void {
  const result = checkTicketContent(ticket);
  if (result.blocked.length) {
    const keys = result.blocked.map((f) => `${f.ruleKey}@${f.fieldPath}#${f.occurrence}`);
    throw new Error(`[ticket-content] write blocked: ${keys.join(", ")}`);
  }
}

export interface ContentReceipts {
  acknowledgements?: string[];
  overrides?: string[];
}

/** Add validated receipts to the same in-memory object that will be written. */
export function appendContentReceipts(ticket: Record<string, unknown>, receipts: ContentReceipts = {}): void {
  const entries = [
    ...(receipts.acknowledgements ?? []).map((value) => ({ action: "content-ack", value })),
    ...(receipts.overrides ?? []).map((value) => ({ action: "content-override", value })),
  ];
  if (!entries.length) return;
  if (!Array.isArray(ticket.history)) throw new Error("[ticket-content] ticket history is required");
  const terms = readSensitiveTerms().terms;
  const findings = classifyTicketContent(ticket, terms);
  const history = ticket.history as Array<Record<string, unknown>>;
  const used = new Set<string>();
  for (const entry of entries) {
    const match = /^([PDK]:[a-z-]+)@([A-Za-z0-9_.\[\]-]+)#([1-9]\d*)=(.+)$/.exec(entry.value);
    if (!match) throw new Error("[ticket-content] invalid content receipt format");
    const [, rule, field, n, detail] = match;
    const key = `${rule}@${field}#${n}`;
    if (used.has(key)) throw new Error(`[ticket-content] duplicate receipt: ${key}`);
    used.add(key);
    const finding = findings.find((f) => f.ruleKey === rule && f.fieldPath === field && f.occurrence === Number(n));
    if (
      !finding ||
      (entry.action === "content-ack" && finding.verdict !== "ACK") ||
      (entry.action === "content-override" && !finding.overridable)
    )
      throw new Error(`[ticket-content] unknown or ineligible receipt: ${key}`);
    history.push({
      at: kstIso(),
      action: entry.action,
      actor: process.env.USER || "operator",
      from: "open",
      to: entry.action === "content-ack" ? "acked" : "overridden",
      rule,
      field,
      occurrence: Number(n),
      span_len: finding.spanLength,
      ...(entry.action === "content-ack" ? { reason: detail } : { decision: detail }),
    });
  }
  // Evaluate receipts with all families enforced. An invalid reason or decision
  // leaves its own finding unsatisfied and is never silently accepted.
  const result = evaluateTicketContent(
    root,
    ticket,
    { patterns: "enforce", denylist: "enforce", keywords: "enforce" },
    terms,
  );
  for (const key of used) {
    if (result.blocked.some((f) => `${f.ruleKey}@${f.fieldPath}#${f.occurrence}` === key))
      throw new Error(`[ticket-content] invalid receipt: ${key}`);
  }
}
