// @version 1.0.0
/**
 * ADR-0171 amendment 2026-10-15 (2): "진출전략 제안 (AI)" at S5. The AI PROPOSES the entry-strategy modes (one main), the
 * rationale and the considered-but-rejected alternatives from STORED evidence only (S3 register, S4 decision record,
 * opportunity context, company profile/disclosure). Proposal only: nothing is written, human-entered values are never
 * overwritten (client fill-empty-only merge), nothing is decided (boundary #2). Pure helpers + an orchestrator with an
 * injected LLM call so unit tests run against a fake.
 */
import type { LlmMessage } from "./llm.ts";
import type { CapabilityGapRow } from "./capability-gap.ts";
import { scrubPii } from "./capability-judgement-draft.ts";
import {
  ENTRY_ALTERNATIVES_CAP,
  ENTRY_MODES,
  ENTRY_MODE_LABEL,
  ENTRY_RATIONALE_CAP,
  normalizeModes,
  type EntryMode,
  type EntryStrategyProposal,
} from "./greenfield-entry-strategy.ts";
import { FAILURE_LABEL, runJsonBatches, type FailureCategory, type LlmCall } from "./llm-json.ts";
import { renderPrompt } from "./prompts.ts";
import { defaultLocale, isLocale, type Locale } from "../i18n/config.ts";
import { stageText } from "./stage-prose.ts";
import ENTRY_ALIASES from "./entry-strategy-aliases.json";

export const ENTRY_BASIS_CAP = 300;
export const ENTRY_REASON_CAP = 200;

const pick = (r: Record<string, unknown>, ...names: string[]): unknown => {
  for (const n of names) if (r[n] !== undefined && r[n] !== null && r[n] !== "") return r[n];
  return undefined;
};
const text = (v: unknown, max: number): string =>
  typeof v === "string" ? scrubPii(v.replace(/\s+/g, " ").trim()).slice(0, max) : "";
const multiline = (v: unknown, max: number): string => (typeof v === "string" ? scrubPii(v.trim()).slice(0, max) : "");
const clip = (v: unknown, cap: number): string =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, cap);

function promptNecessityLabel(v: NonNullable<CapabilityGapRow["necessity"]>): string {
  return v === "partial_essential" ? "partial essential" : v;
}
function promptHeldLabel(v: CapabilityGapRow["held"]["status"]): string {
  switch (v) {
    case "leading":
      return "industry leading";
    case "average":
      return "industry average";
    case "partial":
      return "partially held";
    case "none":
      return "not held";
    default:
      return "unevaluated";
  }
}

function parseMode(v: unknown): EntryMode | null {
  const t = String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_\-*]+/g, "");
  if ((ENTRY_MODES as string[]).includes(t)) return t as EntryMode;
  for (const k of ENTRY_MODES) if (ENTRY_MODE_LABEL[k].replace(/\s/g, "") === t) return k;
  return t === ENTRY_ALIASES.hire ? "hire" : null;
}

/** Normalizes one raw item: valid unique modes only, exactly one main, caps, PII scrub, a mode without a reason is dropped. */
export function normalizeEntryProposal(raw: unknown): EntryStrategyProposal | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const rawModes = pick(r, "modes", ENTRY_ALIASES.modes);
  const seen = new Set<EntryMode>();
  const modes: EntryStrategyProposal["modes"] = [];
  let mainAsked: EntryMode | null = null;
  for (const it of Array.isArray(rawModes) ? rawModes : []) {
    const o = (typeof it === "string" ? { mode: it } : it) as Record<string, unknown> | null;
    if (!o || typeof o !== "object") continue;
    const mode = parseMode(o.mode ?? o.key ?? o.name);
    const reason = text(o.reason ?? o[ENTRY_ALIASES.reason] ?? o.basis, ENTRY_REASON_CAP);
    if (!mode || seen.has(mode) || !reason) continue; // a mode without a reason is never fabricated into a proposal
    seen.add(mode);
    modes.push({ mode, main: false, reason });
    if (o.main === true || String(o.main).toLowerCase() === "true") mainAsked ??= mode;
  }
  const norm = normalizeModes(
    modes.map((m) => m.mode),
    mainAsked,
  );
  const finalModes = norm.modes.map((mode) => {
    const found = modes.find((m) => m.mode === mode);
    if (!found) throw new Error(`normalized mode '${mode}' is missing from the proposal`);
    return { ...found, main: mode === norm.main };
  });
  const b = pick(r, "basis", ENTRY_ALIASES.basis);
  const bo = (b && typeof b === "object" && !Array.isArray(b) ? b : {}) as Record<string, unknown>;
  const bs = typeof b === "string" ? text(b, ENTRY_BASIS_CAP) : "";
  const cautionsRaw = pick(r, "cautions", ENTRY_ALIASES.cautions);
  const cautions = (Array.isArray(cautionsRaw) ? cautionsRaw : [])
    .map((c) => text(c, 200))
    .filter(Boolean)
    .slice(0, 5);
  const conf = String(r.confidence ?? "").toLowerCase();
  const proposal: EntryStrategyProposal = {
    modes: finalModes,
    rationale: multiline(pick(r, "rationale", ...ENTRY_ALIASES.rationale), ENTRY_RATIONALE_CAP),
    alternatives: multiline(pick(r, "alternatives", ...ENTRY_ALIASES.alternatives), ENTRY_ALTERNATIVES_CAP),
    basis: {
      modes: text(bo.modes, ENTRY_BASIS_CAP) || (finalModes.length > 0 ? bs : "") || undefined,
      rationale: text(bo.rationale, ENTRY_BASIS_CAP) || undefined,
      alternatives: text(bo.alternatives, ENTRY_BASIS_CAP) || undefined,
      assumption: text(bo.assumption ?? bo.estimate ?? bo[ENTRY_ALIASES.assumption], ENTRY_BASIS_CAP) || undefined,
    },
    cautions,
    ...(conf === "low" || conf === "medium" || conf === "high"
      ? { confidence: conf as "low" | "medium" | "high" }
      : {}),
  };
  // Strip undefined basis keys for stable JSON.
  proposal.basis = Object.fromEntries(
    Object.entries(proposal.basis).filter(([, v]) => v),
  ) as EntryStrategyProposal["basis"];
  if (proposal.modes.length === 0 && !proposal.rationale && !proposal.alternatives) return null;
  return proposal;
}

// ── evidence (stored data only) ──────────────────────────────────────────────

/** S3 register lines: 필수 capabilities with a held gap come first and are marked. */
export function capabilityEvidenceLines(rows: readonly CapabilityGapRow[], cap = 20): string[] {
  const gap = (r: CapabilityGapRow) =>
    r.necessity === "essential" && r.held.status !== "leading" && r.held.status !== "average";
  const sorted = [...rows].sort((a, b) => Number(gap(b)) - Number(gap(a)));
  return sorted.slice(0, cap).map((r) => {
    const a = r.attainability;
    return `- ${gap(r) ? "[core gap] " : ""}${clip(r.capability, 100)} · necessity ${r.necessity ? promptNecessityLabel(r.necessity) : "unset"} · required level ${clip(r.requiredLevel, 160) || "(not entered)"} · holding judgement ${promptHeldLabel(r.held.status)} · held level ${clip(r.currentLevel, 160) || "(not entered)"}${a?.expectedLevel ? ` · expected level ${clip(a.expectedLevel, 120)}` : ""}`;
  });
}

/** S4 route decision record (latest final), if stored. Never throws. */
export function routeDecisionLines(
  db: { query: (sql: string) => { get: (...a: unknown[]) => unknown } },
  opportunityId: string,
): string[] {
  try {
    const d = db
      .query(
        "SELECT track, sub_track, rationale, alternatives_considered FROM route_decision WHERE opportunity_id = ? AND status = 'final' ORDER BY decided_at DESC, id DESC LIMIT 1",
      )
      .get(opportunityId) as
      | { track: string; sub_track: string | null; rationale: string | null; alternatives_considered: string | null }
      | undefined;
    if (!d) return [];
    return [
      `S4 route decision: ${d.track}${d.sub_track ? ` / ${d.sub_track}` : ""}`,
      d.rationale ? `S4 decision rationale: ${clip(d.rationale, 400)}` : "",
      d.alternatives_considered ? `S4 alternatives considered: ${clip(d.alternatives_considered, 300)}` : "",
    ].filter(Boolean);
  } catch {
    return [];
  }
}

// ── prompt and orchestration ─────────────────────────────────────────────────

export interface EntryPromptInput {
  oppName: string;
  marketScope: string | null;
  valueChainNode?: string | null;
  capabilityLines: string[];
  routeLines?: string[];
  contextLines?: string[];
  profileLines?: string[];
  disclosureLines?: string[];
}

export function buildEntryPrompt(i: EntryPromptInput, outputLocale: string | null = defaultLocale): string {
  const loc: Locale = isLocale(outputLocale) ? outputLocale : defaultLocale;
  const ctx = [
    `Opportunity: ${clip(i.oppName, 120)}`,
    i.marketScope?.trim() ? `Market scope: ${clip(i.marketScope, 200)}` : "",
    i.valueChainNode?.trim() ? `Value-chain position: ${clip(i.valueChainNode, 120)}` : "",
    ...(i.contextLines ?? []),
  ]
    .filter(Boolean)
    .join("\n");
  const hasRoute = (i.routeLines ?? []).length > 0;
  const hasDisclosure = (i.disclosureLines ?? []).length > 0;
  const rendered = renderPrompt("s5.entry_strategy_draft.template", {
    outputLocale: loc,
    params: {
      context: ctx,
      capabilityLines: i.capabilityLines.length ? i.capabilityLines.join("\n") : "(none)",
      hasRoute,
      noRoute: !hasRoute,
      routeLines: hasRoute ? (i.routeLines ?? []).join("\n") : "",
      profileBlock: i.profileLines?.length ? i.profileLines.join("\n") : "(none)",
      hasDisclosure,
      disclosureBlock: hasDisclosure ? (i.disclosureLines ?? []).join("\n") : "",
    },
  });
  return rendered.messages[1]?.content ?? "";
}

export interface EntryRunResult {
  proposal: EntryStrategyProposal | null;
  source: "llm" | "synthesis";
  note: string;
}

export async function runEntryStrategyDraft(
  opts: EntryPromptInput & {
    system?: LlmMessage;
    outputLocale?: string | null;
    call: LlmCall;
    deadlineMs?: number;
    now?: () => number;
    log?: (line: string) => void;
  },
): Promise<EntryRunResult> {
  const outputLocale: Locale = isLocale(opts.outputLocale) ? opts.outputLocale : defaultLocale;
  const results = await runJsonBatches({
    call: opts.call,
    batches: [[{ id: "entry" }]],
    arrayKeys: ["proposals"],
    label: "greenfield/entry-strategy-draft",
    buildMessages: (_rows, retry) => {
      const ctx = [
        `Opportunity: ${clip(opts.oppName, 120)}`,
        opts.marketScope?.trim() ? `Market scope: ${clip(opts.marketScope, 200)}` : "",
        opts.valueChainNode?.trim() ? `Value-chain position: ${clip(opts.valueChainNode, 120)}` : "",
        ...(opts.contextLines ?? []),
      ]
        .filter(Boolean)
        .join("\n");
      const hasRoute = (opts.routeLines ?? []).length > 0;
      const hasDisclosure = (opts.disclosureLines ?? []).length > 0;
      const rendered = renderPrompt("s5.entry_strategy_draft.template", {
        outputLocale,
        params: {
          context: ctx,
          capabilityLines: opts.capabilityLines.length ? opts.capabilityLines.join("\n") : "(none)",
          hasRoute,
          noRoute: !hasRoute,
          routeLines: hasRoute ? (opts.routeLines ?? []).join("\n") : "",
          profileBlock: opts.profileLines?.length ? opts.profileLines.join("\n") : "(none)",
          hasDisclosure,
          disclosureBlock: hasDisclosure ? (opts.disclosureLines ?? []).join("\n") : "",
          retry,
        },
      });
      return opts.system ? [opts.system, rendered.messages[1] as LlmMessage] : rendered.messages;
    },
    itemRowId: () => "entry",
    rowId: (r) => r.id,
    maxTokens: 2400,
    concurrency: 1,
    deadlineMs: opts.deadlineMs,
    now: opts.now,
    log: opts.log,
  });
  const b = results[0];
  const item = b?.arrays.proposals[0];
  if (!item) {
    const label = b?.failure
      ? FAILURE_LABEL[b.failure as FailureCategory]
      : stageText(outputLocale, "s5", "entry_strategy.note.no_response");
    return {
      proposal: null,
      source: "synthesis",
      note: stageText(outputLocale, "s5", "entry_strategy.note.no_answer", { label }),
    };
  }
  const proposal = normalizeEntryProposal(item);
  if (!proposal)
    return {
      proposal: null,
      source: "llm",
      note: stageText(outputLocale, "s5", "entry_strategy.note.insufficient"),
    };
  return {
    proposal,
    source: "llm",
    note: stageText(outputLocale, "s5", "entry_strategy.note.proposed"),
  };
}
