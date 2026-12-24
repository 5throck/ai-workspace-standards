// @version 1.0.0
/**
 * ADR-0171 amendment 2026-10-15: "판정 제안 (AI)" at S5. The AI PROPOSES the judgement inputs of a required capability:
 * 해소 방식, 기대 수준, 비용(백만원), 기간(개월), 달성 가능성 and a short 근거·증빙. Proposal only: nothing is written to
 * the DB, a non-empty value is never overwritten, nothing is confirmed (boundary #1/#2). Pure helpers + an
 * orchestrator that takes an injected LLM call, so unit tests run against a fake.
 */
import type { LlmMessage } from "./llm.ts";
import {
  NARRATIVE_CAP,
  RESOLUTION_LABEL,
  type AttainabilityGrade,
  type CapabilityGapRow,
  type GapResolution,
  type JudgementCategory,
} from "./capability-gap.ts";
import { isStale } from "./capability-linkage.ts";
import {
  JUDGEMENT_FIELD_LABEL,
  JUDGEMENT_ROW_CAP,
  type JudgementField,
  type JudgementProposal,
} from "./capability-judgement-ai-merge.ts";
export {
  JUDGEMENT_FIELD_LABEL,
  JUDGEMENT_ROW_CAP,
  mergeJudgementProposals,
  type AiMarks,
  type JudgementField,
  type JudgementProposal,
  type PageJudgementDraft,
} from "./capability-judgement-ai-merge.ts";
import { entryStrategyText } from "./greenfield-entry-strategy.ts";
import { chunk, FAILURE_LABEL, runJsonBatches, type FailureCategory, type LlmCall } from "./llm-json.ts";
import { renderPrompt } from "./prompts.ts";
import { defaultLocale, isLocale, type Locale } from "../i18n/config.ts";
import { stageText } from "./stage-prose.ts";
import { catalogText } from "./localization/prose.ts";
import aliases from "./capability-judgement-aliases.json";

function cj(locale: string | null | undefined, suffix: string, params: Record<string, string | number> = {}): string {
  return catalogText(locale ?? "ko", `components.capabilityJudgementDraft.${suffix}`, params);
}

export const JUDGEMENT_BATCH_ROWS = 4;
export const RATIONALE_CAP = 600;
export const BASIS_CAP = 300;
export const COST_MAX_KRW_M = 1_000_000; // 1 trillion KRW in millions: above this is not a defensible estimate
export const MONTHS_MAX = 240;

export interface NormalizedProposal {
  proposal: JudgementProposal | null;
  /** field -> why it stayed empty (only fields the model addressed or that were dropped by validation). */
  unfilled: Partial<Record<JudgementField, string>>;
}

const RESOLUTIONS: GapResolution[] = ["build", "partner", "hire", "invest"];
const GRADES: AttainabilityGrade[] = ["high", "medium", "low"];

const pick = (r: Record<string, unknown>, ...names: string[]): unknown => {
  for (const n of names) if (r[n] !== undefined && r[n] !== null && r[n] !== "") return r[n];
  return undefined;
};

/** PII scrub for free text: e-mail addresses, phone numbers and resident-registration-like numbers are removed. */
export function scrubPii(s: string): string {
  return s
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "")
    .replace(/\b\d{6}[-\s]?[1-4]\d{6}\b/g, "")
    .replace(/(?:\+?82[-\s]?)?0\d{1,2}[-\s]?\d{3,4}[-\s]?\d{4}\b/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const text = (v: unknown, max: number): string =>
  typeof v === "string" ? scrubPii(v.replace(/\s+/g, " ").trim()).slice(0, max) : "";
const multiline = (v: unknown, max: number): string => (typeof v === "string" ? scrubPii(v.trim()).slice(0, max) : "");

function parseResolution(v: unknown): GapResolution | null {
  const t = String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  if ((RESOLUTIONS as string[]).includes(t)) return t as GapResolution;
  for (const k of RESOLUTIONS) if (RESOLUTION_LABEL[k].replace(/\s/g, "") === t) return k;
  return null;
}

function parseGrade(v: unknown): AttainabilityGrade | null {
  const t = String(v ?? "")
    .trim()
    .toLowerCase();
  if ((GRADES as string[]).includes(t)) return t as AttainabilityGrade;
  return (aliases.gradeMap as Record<string, AttainabilityGrade>)[t] ?? null;
}

const CATEGORY_BY_LABEL: Record<string, JudgementCategory> = {
  labor: "labor",
  opex: "opex",
  capex: "capex",
  ...(aliases.categoryMap as Record<string, JudgementCategory>),
};

function parseCategory(v: unknown): JudgementCategory | null {
  const t = String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
  return CATEGORY_BY_LABEL[t] ?? null;
}

function parseNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && /^\s*\d+(\.\d+)?\s*$/.test(v)) return Number(v);
  return null;
}

/**
 * Normalizes one raw LLM item. Valid keys only; a value without a basis is dropped (never fabricated); cost/months
 * are non-negative numbers within sane bounds; high/low grades need a rationale (else the grade is dropped and the
 * row stays unjudged for that field, with a reason). One bad item never affects another.
 */
export function normalizeJudgementProposal(raw: unknown, locale = "ko"): NormalizedProposal {
  const unfilled: NormalizedProposal["unfilled"] = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { proposal: null, unfilled };
  const r = raw as Record<string, unknown>;
  const b = pick(r, "basis", aliases.basis);
  const basisObj = (b && typeof b === "object" && !Array.isArray(b) ? b : {}) as Record<string, unknown>;
  const basisStr = typeof b === "string" ? text(b, BASIS_CAP) : "";
  const basisOf = (key: string, ...alts: string[]) =>
    text(pick(basisObj, key, ...alts) ?? pick(r, `${key}Basis`, `${key}_basis`), BASIS_CAP) || basisStr;
  const rawUnfilled = (
    pick(r, "unfilled", aliases.unfilled) && typeof r.unfilled === "object" && !Array.isArray(r.unfilled)
      ? r.unfilled
      : {}
  ) as Record<string, unknown>;
  const why = (f: JudgementField, fallback: string): string =>
    text(rawUnfilled[f] ?? rawUnfilled[JUDGEMENT_FIELD_LABEL[f]], 120) || fallback;

  let resolution = parseResolution(pick(r, "resolution", ...aliases.resolution));
  const resBasis = basisOf("resolution", ...aliases.resolution);
  if (pick(r, "resolution", ...aliases.resolution) !== undefined && !resolution)
    unfilled.resolution = cj(locale, "unfilled.resolutionInvalid");
  if (resolution && !resBasis) {
    resolution = null;
    unfilled.resolution = cj(locale, "unfilled.resolutionNoBasis");
  }

  let expectedLevel = multiline(pick(r, "expectedLevel", "expected_level", ...aliases.expectedLevel), NARRATIVE_CAP);
  const expBasis = basisOf("expectedLevel", "expected_level", ...aliases.expectedLevel);
  if (expectedLevel && !expBasis) {
    expectedLevel = "";
    unfilled.expectedLevel = cj(locale, "unfilled.expectedLevelNoBasis");
  }

  let cost: number | null = null;
  const costRaw = pick(r, "costKrwM", "cost_krw_m", "closingCostKrwM", "cost", ...aliases.cost);
  const costBasis = basisOf("cost", ...aliases.cost);
  const estimate = text(
    pick(basisObj, "estimate", ...aliases.estimate, "assumption") ?? pick(r, "estimate"),
    BASIS_CAP,
  );
  if (costRaw !== undefined) {
    const n = parseNumber(costRaw);
    if (n === null || n < 0 || n > COST_MAX_KRW_M) unfilled.cost = cj(locale, "unfilled.costOutOfRange");
    else if (!costBasis || !estimate) unfilled.cost = cj(locale, "unfilled.costNoBasis");
    else cost = Math.round(n);
  }
  let months: number | null = null;
  const monthsRaw = pick(r, "monthsToAttain", "months_to_attain", "months", ...aliases.months);
  const monthsBasis = basisOf("months", ...aliases.months);
  if (monthsRaw !== undefined) {
    const n = parseNumber(monthsRaw);
    if (n === null || n < 0 || n > MONTHS_MAX) unfilled.months = cj(locale, "unfilled.monthsOutOfRange");
    else if (!monthsBasis || !estimate) unfilled.months = cj(locale, "unfilled.monthsNoBasis");
    else months = Math.round(n * 10) / 10;
  }

  let category: JudgementCategory | null = null;
  const categoryRaw = pick(r, "category", ...aliases.category);
  const categoryBasis = basisOf("category", ...aliases.category);
  if (categoryRaw !== undefined) {
    const c = parseCategory(categoryRaw);
    if (!c) unfilled.category = cj(locale, "unfilled.categoryInvalid");
    else if (!categoryBasis) unfilled.category = cj(locale, "unfilled.categoryNoBasis");
    else category = c;
  }

  const rationale = multiline(pick(r, "rationale", ...aliases.rationale), RATIONALE_CAP);
  let grade = parseGrade(pick(r, "grade", ...aliases.grade));
  const gradeBasis = basisOf("grade", ...aliases.grade);
  if (pick(r, "grade", ...aliases.grade) !== undefined && !grade) unfilled.grade = cj(locale, "unfilled.gradeInvalid");
  if (grade && !gradeBasis && !rationale) {
    grade = null;
    unfilled.grade = cj(locale, "unfilled.gradeNoBasis");
  }
  if ((grade === "high" || grade === "low") && !rationale) {
    grade = null;
    unfilled.grade = cj(locale, "unfilled.gradeNeedsRationale");
  }

  for (const f of ["resolution", "expectedLevel", "cost", "months", "grade", "category"] as const) {
    const v =
      f === "resolution"
        ? resolution
        : f === "expectedLevel"
          ? expectedLevel
          : f === "cost"
            ? cost
            : f === "months"
              ? months
              : f === "grade"
                ? grade
                : category;
    if (v === null || v === "") unfilled[f] = unfilled[f] ?? why(f, cj(locale, "unfilled.fallback"));
  }

  const conf = String(r.confidence ?? "").toLowerCase();
  const proposal: JudgementProposal = {
    resolution,
    expectedLevel,
    costKrwM: cost,
    monthsToAttain: months,
    grade,
    rationale,
    category,
    basis: {
      resolution: resolution ? resBasis : "",
      expectedLevel: expectedLevel ? expBasis : "",
      cost: cost !== null ? costBasis : "",
      months: months !== null ? monthsBasis : "",
      grade: grade ? gradeBasis || rationale.slice(0, BASIS_CAP) : "",
      category: category ? categoryBasis : "",
      ...(cost !== null || months !== null ? { estimate } : {}),
    },
    ...(conf === "low" || conf === "medium" || conf === "high"
      ? { confidence: conf as "low" | "medium" | "high" }
      : {}),
  };
  const any = resolution || expectedLevel || cost !== null || months !== null || grade || rationale || category;
  return { proposal: any ? proposal : null, unfilled };
}

// ── targets and fill-empty-only ─────────────────────────────────────────────

/** A row needs judgement when it is stale, unjudged, or lacks a 해소 방식 or 기대 수준. */
export function needsJudgementDraft(r: CapabilityGapRow): boolean {
  return (
    isStale(r) ||
    !r.attainability ||
    r.attainability.grade === null ||
    !r.resolution ||
    !(r.attainability.expectedLevel ?? "").trim()
  );
}

/** Server targets: the requested ids that exist (default: rows that need judgement), at most JUDGEMENT_ROW_CAP. */
export function selectJudgementTargets(
  rows: CapabilityGapRow[],
  rowIds?: string[],
): { targets: CapabilityGapRow[]; unknown: string[]; capped: number } {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const unknown = rowIds ? rowIds.filter((x) => !byId.has(x)) : [];
  const picked = rowIds
    ? rowIds.map((x) => byId.get(x)).filter((x): x is CapabilityGapRow => !!x)
    : rows.filter(needsJudgementDraft);
  const dedup = [...new Map(picked.map((r) => [r.id, r])).values()];
  return { targets: dedup.slice(0, JUDGEMENT_ROW_CAP), unknown, capped: Math.max(0, dedup.length - JUDGEMENT_ROW_CAP) };
}

/** Keep only the fields that are still empty on the stored row (a non-empty human value is never replaced). */
export function emptyOnly(
  row: CapabilityGapRow,
  p: JudgementProposal,
): { proposal: JudgementProposal | null; kept: JudgementField[] } {
  const a = row.attainability;
  const kept: JudgementField[] = [];
  const next: JudgementProposal = { ...p, basis: { ...p.basis } };
  if (row.resolution && next.resolution) {
    next.resolution = null;
    next.basis.resolution = "";
    kept.push("resolution");
  }
  if ((a?.expectedLevel ?? "").trim() && next.expectedLevel) {
    next.expectedLevel = "";
    next.basis.expectedLevel = "";
    kept.push("expectedLevel");
  }
  if (a?.closingCostKrwM != null && next.costKrwM !== null) {
    next.costKrwM = null;
    next.basis.cost = "";
    kept.push("cost");
  }
  if (a?.monthsToAttain != null && next.monthsToAttain !== null) {
    next.monthsToAttain = null;
    next.basis.months = "";
    kept.push("months");
  }
  if (a?.grade && next.grade) {
    next.grade = null;
    next.basis.grade = "";
    kept.push("grade");
  }
  if (a?.category && next.category) {
    next.category = null;
    next.basis.category = "";
    kept.push("category");
  }
  if ((a?.rationale ?? "").trim() && next.rationale) {
    next.rationale = "";
    kept.push("rationale");
  }
  // A high/low grade proposed together with a rationale the stored row already has stays valid; only drop when no rationale remains anywhere.
  if ((next.grade === "high" || next.grade === "low") && !next.rationale && !(a?.rationale ?? "").trim()) {
    next.grade = null;
    next.basis.grade = "";
  }
  if (next.basis.cost === "" && next.basis.months === "") delete next.basis.estimate;
  const any =
    next.resolution ||
    next.expectedLevel ||
    next.costKrwM !== null ||
    next.monthsToAttain !== null ||
    next.grade ||
    next.rationale ||
    next.category;
  return { proposal: any ? next : null, kept };
}

// ── prompt ──────────────────────────────────────────────────────────────────

const clip = (v: unknown, cap: number): string =>
  String(v ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, cap);

const RESOLUTION_LABEL_EN: Record<GapResolution, string> = {
  build: "in-house build",
  partner: "partnership",
  hire: "talent hire",
  invest: "equity investment",
};
const NECESSITY_LABEL_EN: Record<Exclude<CapabilityGapRow["necessity"], "">, string> = {
  essential: "essential",
  partial_essential: "partial essential",
  optional: "optional",
};
const HELD_STATUS_LABEL_EN: Record<CapabilityGapRow["held"]["status"], string> = {
  leading: "industry leading",
  average: "industry average",
  partial: "partially held",
  none: "not held",
  unevaluated: "unevaluated",
};

function rowBlock(r: CapabilityGapRow): string {
  const a = r.attainability;
  const existing = [
    r.resolution ? `resolution=${RESOLUTION_LABEL_EN[r.resolution]}` : "",
    a?.expectedLevel ? `expected level="${clip(a.expectedLevel, 200)}"` : "",
    a?.closingCostKrwM != null ? `cost=${a.closingCostKrwM}M KRW` : "",
    a?.monthsToAttain != null ? `duration=${a.monthsToAttain} months` : "",
    a?.grade ? `attainability=${a.grade}` : "",
    a?.category ? `category=${a.category}` : "",
    a?.rationale ? `rationale="${clip(a.rationale, 200)}"` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const stale = isStale(r)
    ? " [stale after S3 changed — re-judgement needed; previous value is for reference only]"
    : "";
  return [
    `- id: ${r.id}${stale}`,
    `  capability: ${clip(r.capability, 120)}${r.requiredNote ? ` (requirement note: ${clip(r.requiredNote, 200)})` : ""}`,
    `  necessity: ${r.necessity ? NECESSITY_LABEL_EN[r.necessity] : "unset"}${r.necessityScopeNote ? ` (scope: ${clip(r.necessityScopeNote, 120)})` : ""}`,
    `  required level: ${clip(r.requiredLevel, 400) || "(not entered)"}`,
    `  holding judgement: ${HELD_STATUS_LABEL_EN[r.held.status]} / held level: ${clip(r.currentLevel, 400) || "(not entered)"} / holding evidence: ${clip(r.held.evidence, 300) || "(not entered)"}`,
    `  values already entered (do not touch): ${existing || "none"}`,
  ].join("\n");
}

export interface JudgementPromptInput {
  oppName: string;
  marketScope: string | null;
  entryStrategy?: string | null;
  contextLines?: string[];
  profileLines?: string[];
  disclosureLines?: string[];
  rows: CapabilityGapRow[];
}

export function buildJudgementPrompt(i: JudgementPromptInput, outputLocale: string | null = defaultLocale): string {
  const loc: Locale = isLocale(outputLocale) ? outputLocale : defaultLocale;
  const ctx = [
    `Opportunity: ${clip(i.oppName, 120)}`,
    i.marketScope?.trim() ? `Market scope: ${clip(i.marketScope, 200)}` : "",
    i.entryStrategy?.trim()
      ? `S5 entry strategy (including Build/Partner/Hire/Invest preference when stored): ${clip(i.entryStrategy, 400)}`
      : "S5 entry strategy: nothing stored",
    ...(i.contextLines ?? []),
  ]
    .filter(Boolean)
    .join("\n");
  const hasDisclosure = (i.disclosureLines ?? []).length > 0;
  const rendered = renderPrompt("s5.capability_judgement_draft.template", {
    outputLocale: loc,
    params: {
      context: ctx,
      profileBlock: i.profileLines?.length ? i.profileLines.join("\n") : "(none)",
      hasDisclosure,
      disclosureBlock: hasDisclosure ? (i.disclosureLines ?? []).join("\n") : "",
      rowsBlock: i.rows.map(rowBlock).join("\n"),
    },
  });
  return rendered.messages[1]?.content ?? "";
}

// ── orchestration ───────────────────────────────────────────────────────────

export interface JudgementRunCounts {
  rows: number;
  proposed: number;
  fieldsFilled: number;
  fieldsUnfilled: number;
  kept: number;
  failedRows: number;
}
export interface JudgementRunResult {
  drafts: Record<string, JudgementProposal>;
  unfilled: Record<string, string>;
  counts: JudgementRunCounts;
  source: "llm" | "synthesis";
  note: string;
}

const NO_WEB_NOTE_KEY = "judgement.note.no_web";
const FIELD_KEYS: JudgementField[] = [
  "resolution",
  "expectedLevel",
  "cost",
  "months",
  "grade",
  "rationale",
  "category",
];

function filledFields(p: JudgementProposal): JudgementField[] {
  return FIELD_KEYS.filter((f) =>
    f === "resolution"
      ? p.resolution
      : f === "expectedLevel"
        ? p.expectedLevel
        : f === "cost"
          ? p.costKrwM !== null
          : f === "months"
            ? p.monthsToAttain !== null
            : f === "grade"
              ? p.grade
              : f === "category"
                ? p.category
                : p.rationale,
  );
}

/** True when the stored row already has a value for this field. */
export function rowHolds(row: CapabilityGapRow, f: JudgementField): boolean {
  const a = row.attainability;
  switch (f) {
    case "resolution":
      return !!row.resolution;
    case "expectedLevel":
      return !!(a?.expectedLevel ?? "").trim();
    case "cost":
      return a?.closingCostKrwM != null;
    case "months":
      return a?.monthsToAttain != null;
    case "grade":
      return !!a?.grade;
    case "category":
      return !!a?.category;
    case "rationale":
      return !!(a?.rationale ?? "").trim();
  }
}

export function judgementNote(
  c: JudgementRunCounts,
  topReasons: string[],
  failureLabels: string[],
  extra: string[],
  outputLocale: string | null = defaultLocale,
): string {
  const loc: Locale = isLocale(outputLocale) ? outputLocale : defaultLocale;
  const keptPart = c.kept > 0 ? stageText(loc, "s5", "judgement.note.kept", { count: c.kept }) : "";
  const reasonsPart =
    topReasons.length > 0 ? stageText(loc, "s5", "judgement.note.reasons", { reasons: topReasons.join(" / ") }) : "";
  const parts = [
    stageText(loc, "s5", "judgement.note.summary", {
      proposed: c.proposed,
      kept: keptPart,
      unfilled: c.fieldsUnfilled,
      reasons: reasonsPart,
    }),
  ];
  if (c.failedRows > 0)
    parts.push(stageText(loc, "s5", "judgement.note.failed", { count: c.failedRows, labels: failureLabels.join("·") }));
  parts.push(stageText(loc, "s5", NO_WEB_NOTE_KEY), ...extra, stageText(loc, "s5", "judgement.note.footer"));
  return parts.join(" ");
}

export async function runJudgementDraft(opts: {
  system?: LlmMessage;
  outputLocale?: string | null;
  oppName: string;
  marketScope: string | null;
  entryStrategy?: string | null;
  contextLines?: string[];
  profileLines?: string[];
  disclosureLines?: string[];
  targets: CapabilityGapRow[];
  call: LlmCall;
  deadlineMs?: number;
  now?: () => number;
  log?: (line: string) => void;
}): Promise<JudgementRunResult> {
  const { targets } = opts;
  const outputLocale: Locale = isLocale(opts.outputLocale) ? opts.outputLocale : defaultLocale;
  const counts: JudgementRunCounts = {
    rows: targets.length,
    proposed: 0,
    fieldsFilled: 0,
    fieldsUnfilled: 0,
    kept: 0,
    failedRows: 0,
  };
  const drafts: Record<string, JudgementProposal> = {};
  const unfilled: Record<string, string> = {};
  const results = await runJsonBatches({
    call: opts.call,
    batches: chunk(targets, JUDGEMENT_BATCH_ROWS),
    arrayKeys: ["rows"],
    label: "capability-attainability/ai-draft",
    buildMessages: (batch, retry) => {
      const input = {
        oppName: opts.oppName,
        marketScope: opts.marketScope,
        entryStrategy: opts.entryStrategy,
        contextLines: opts.contextLines,
        profileLines: opts.profileLines,
        disclosureLines: opts.disclosureLines,
        rows: batch,
      };
      const hasDisclosure = (opts.disclosureLines ?? []).length > 0;
      const rendered = renderPrompt("s5.capability_judgement_draft.template", {
        outputLocale,
        params: {
          context: [
            `Opportunity: ${clip(input.oppName, 120)}`,
            input.marketScope?.trim() ? `Market scope: ${clip(input.marketScope, 200)}` : "",
            input.entryStrategy?.trim()
              ? `S5 entry strategy (including Build/Partner/Hire/Invest preference when stored): ${clip(input.entryStrategy, 400)}`
              : "S5 entry strategy: nothing stored",
            ...(input.contextLines ?? []),
          ]
            .filter(Boolean)
            .join("\n"),
          profileBlock: input.profileLines?.length ? input.profileLines.join("\n") : "(none)",
          hasDisclosure,
          disclosureBlock: hasDisclosure ? (input.disclosureLines ?? []).join("\n") : "",
          rowsBlock: input.rows.map(rowBlock).join("\n"),
          retry,
        },
      });
      return opts.system ? [opts.system, rendered.messages[1] as LlmMessage] : rendered.messages;
    },
    itemRowId: (it) => String(it.id ?? it.rowId ?? it.row_id ?? "").trim(),
    rowId: (r) => r.id,
    maxTokens: 3200,
    concurrency: 2,
    deadlineMs: opts.deadlineMs,
    now: opts.now,
    log: opts.log,
  });
  const byId = new Map<string, Record<string, unknown>>();
  for (const b of results)
    for (const it of b.arrays.rows) {
      const id = String(it.id ?? it.rowId ?? it.row_id ?? "").trim();
      if (id && !byId.has(id)) byId.set(id, it);
    }
  const failures = results.filter((b) => b.failure);
  const labels = [...new Set(failures.map((b) => FAILURE_LABEL[b.failure as FailureCategory]))];
  const answered = results.some((b) => b.arrays.rows.length > 0 || !b.failure);
  if (!answered) {
    counts.failedRows = targets.length;
    return {
      drafts,
      unfilled,
      counts,
      source: "synthesis",
      note: stageText(outputLocale, "s5", "judgement.note.no_answer", { labels: labels.join("·") }),
    };
  }
  const reasonCount = new Map<string, number>();
  for (const t of targets) {
    const raw = byId.get(t.id);
    if (!raw) {
      counts.failedRows++;
      unfilled[t.id] = stageText(outputLocale, "s5", "judgement.note.missing_row");
      continue;
    }
    const norm = normalizeJudgementProposal(raw, outputLocale);
    const stripped = norm.proposal ? emptyOnly(t, norm.proposal) : { proposal: null, kept: [] as JudgementField[] };
    counts.kept += stripped.kept.length;
    const reasons: string[] = [];
    for (const [f, why] of Object.entries(norm.unfilled)) {
      // A field the row already holds is not "missing".
      if (stripped.kept.includes(f as JudgementField) || rowHolds(t, f as JudgementField)) continue;
      reasons.push(`${JUDGEMENT_FIELD_LABEL[f as JudgementField]}: ${why}`);
      counts.fieldsUnfilled++;
      reasonCount.set(why, (reasonCount.get(why) ?? 0) + 1);
    }
    if (reasons.length > 0) unfilled[t.id] = reasons.join("; ").slice(0, 300);
    if (stripped.proposal) {
      drafts[t.id] = stripped.proposal;
      counts.proposed++;
      counts.fieldsFilled += filledFields(stripped.proposal).length;
    }
  }
  const top = [...reasonCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([w, n]) => cj(outputLocale, "note.countFormat", { word: w, count: n }));
  return { drafts, unfilled, counts, source: "llm", note: judgementNote(counts, top, labels, [], outputLocale) };
}

/** Compact S5 strategy text for the prompt: entry strategy + rationale as stored (may be empty). */
export function strategyText(
  row: { entry_strategy?: string | null; alternatives_considered?: string | null } | null | undefined,
): string {
  if (!row) return "";
  return [
    row.entry_strategy ? `Entry strategy: ${clip(entryStrategyText(row.entry_strategy), 300)}` : "",
    row.alternatives_considered ? `Alternatives considered: ${clip(row.alternatives_considered, 200)}` : "",
  ]
    .filter(Boolean)
    .join(" / ");
}

// ── stored evidence (no network) ────────────────────────────────────────────

interface MemberLite {
  id: string;
  company_name: string;
  group_id: string;
  dart_corp_code?: string | null;
}
const MEMBER_CAP = 6;

/**
 * Group/affiliate profile + disclosure lines for the judgement prompt, from STORED data only (same scoping as the
 * S3 holding check: the latest synergy analysis target, else every registered company). Unverified profile
 * text is labelled and is context only. Never throws.
 */
export async function loadJudgementEvidence(
  db: { query: (sql: string) => { all: (...a: unknown[]) => unknown[]; get: (...a: unknown[]) => unknown } },
  opportunityId: string,
): Promise<{ profileLines: string[]; disclosureLines: string[]; companyNames: string[] }> {
  const out = { profileLines: [] as string[], disclosureLines: [] as string[], companyNames: [] as string[] };
  try {
    const { loadLatestProfile } = await import("./company-profile-pipeline.ts");
    const { profileEvidence, disclosureEvidenceLines, loadDisclosureItems } = await import(
      "./capability-holding-context.ts"
    );
    const all = db
      .query("SELECT id, company_name, group_id, dart_corp_code FROM company_group_member")
      .all() as MemberLite[];
    const syn = db
      .query(
        "SELECT target_type, member_id, group_id FROM synergy_analysis WHERE opportunity_id = ? ORDER BY created_at DESC LIMIT 1",
      )
      .get(opportunityId) as { target_type: string; member_id: string | null; group_id: string | null } | undefined;
    let scoped = all;
    if (syn?.target_type === "affiliate" && syn.member_id) scoped = all.filter((m) => m.id === syn.member_id);
    else if (syn?.target_type === "group" && syn.group_id) scoped = all.filter((m) => m.group_id === syn.group_id);
    for (const m of scoped.slice(0, MEMBER_CAP)) {
      const prof = loadLatestProfile(db as never, { kind: "member", id: m.id });
      if (!prof) continue;
      out.companyNames.push(m.company_name);
      const ev = profileEvidence(m.company_name, prof);
      out.profileLines.push(...ev.lines);
      out.disclosureLines.push(
        ...disclosureEvidenceLines(
          m.company_name,
          loadDisclosureItems(db, m.dart_corp_code ?? prof.dartCorpCode ?? null, prof),
        ),
      );
    }
  } catch {
    /* evidence is optional context */
  }
  return out;
}
