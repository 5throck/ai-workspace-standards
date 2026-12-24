// @version 1.0.0
/**
 * ADR-0172 amendment 2026-10-14 (2): orchestration of the S3 "필요 역량 제안 (AI)" LLM work, kept apart from
 * the route so it can run against a fake LLM in unit tests.
 *
 * Output stays small and robust (see lib/llm-json.ts for the root cause of the 15-row "파싱 실패"):
 * rows with a missing 필요도 / 필요 수준 go to the LLM in batches of BATCH_ROWS (bounded parallelism, one overall
 * deadline, one stricter retry per failed batch); new rows from the synergy areas are a separate small call.
 * Every item is validated on its own, so one bad item never discards the others. Fill-empty-only: human values
 * are never overwritten. Proposal only — nothing is written here.
 */
import type { LlmMessage } from "./llm.ts";
import type { CapabilityGapRow } from "./capability-gap.ts";
import {
  applyNecessityDraft,
  draftItemId,
  missingRequirementCells,
  normalizeNecessityDraft,
  type DraftMark,
} from "./capability-gap-necessity-draft.ts";
import {
  isRequirementSourceKind,
  newGapRowFromSource,
  type RequirementSourceKind,
} from "./capability-requirement-sources.ts";
import { chunk, FAILURE_LABEL, runJsonBatches, type FailureCategory, type LlmCall } from "./llm-json.ts";
import { renderPrompt } from "./prompts.ts";
import { defaultLocale, isLocale, type Locale } from "../i18n/config.ts";
import { stageText } from "./stage-prose.ts";

export const BATCH_ROWS = 6;
export const BATCH_CONCURRENCY = 2;
export const BATCH_MAX_TOKENS = 2400;
export const NEW_ROWS_MAX_TOKENS = 2400;
export const MAX_NEW_ROWS = 5;

export interface RequirementDraftContext {
  oppName: string;
  marketScope: string | null;
  synergyAreasText: string;
  /** Labelled S2-sketch / S1-factor blocks (heading + text) used when synergy areas are missing or in addition to them. */
  extraSourcesText?: string;
  /** Source kinds that have content (priority order); a proposed new row's `source` must be one of them. */
  sourceKinds?: RequirementSourceKind[];
}

/** All evidence blocks as one labelled text (synergy areas first). */
function sourcesBlock(ctx: RequirementDraftContext): string {
  return [
    ctx.synergyAreasText ? `[S3 linked synergy areas — shortlist priority]\n${ctx.synergyAreasText}` : "",
    ctx.extraSourcesText ?? "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function _systemOf(system: LlmMessage): LlmMessage[] {
  return [system];
}

export function buildMissingBatchMessages(
  system: LlmMessage | undefined,
  ctx: RequirementDraftContext,
  rows: CapabilityGapRow[],
  retry: boolean,
  outputLocale: Locale = defaultLocale,
): LlmMessage[] {
  const rowsText = rows
    .map((r, i) => {
      const m = missingRequirementCells(r);
      const need = [m.necessity ? "necessity" : "", m.requiredLevel ? "requiredLevel" : ""].filter(Boolean).join(",");
      return `${i + 1}. [${r.id}] ${r.capability}${r.requiredNote ? ` (${r.requiredNote.slice(0, 160)})` : ""} | cells to propose: ${need}`;
    })
    .join("\n");
  const sources = sourcesBlock(ctx);
  const rendered = renderPrompt("s3.capability_gap_draft.missing_batch", {
    outputLocale,
    params: {
      oppName: ctx.oppName,
      marketScope: ctx.marketScope ?? "unset",
      hasSources: Boolean(sources),
      sources,
      rowsText,
      retry,
    },
  });
  return system ? [system, rendered.messages[1] as LlmMessage] : rendered.messages;
}

export function buildNewRowsMessages(
  system: LlmMessage | undefined,
  ctx: RequirementDraftContext,
  existing: CapabilityGapRow[],
  retry: boolean,
  outputLocale: Locale = defaultLocale,
): LlmMessage[] {
  const names =
    existing
      .map((r) => r.capability)
      .slice(0, 40)
      .join(", ") || "(none)";
  const kinds = ctx.sourceKinds ?? ["synergy_area"];
  const rendered = renderPrompt("s3.capability_gap_draft.new_rows", {
    outputLocale,
    params: {
      maxNewRows: MAX_NEW_ROWS,
      sourceKinds: kinds.join("|"),
      sourceDefault: kinds[0],
      oppName: ctx.oppName,
      marketScope: ctx.marketScope ?? "unset",
      sources: sourcesBlock(ctx),
      existingNames: names,
      retry,
    },
  });
  return system ? [system, rendered.messages[1] as LlmMessage] : rendered.messages;
}

export interface RequirementDraftResult {
  rows: CapabilityGapRow[];
  drafts: Record<string, DraftMark>;
  proposedNew: number;
  /** Missing cells in batches whose reply was unusable (after the retry), by failure category. */
  failedCells: number;
  failures: FailureCategory[];
  /** At least one call produced a usable answer. */
  answered: boolean;
}

const normName = (v: string) => v.replace(/\s+/g, "").toLowerCase();

export async function runRequirementDraft(opts: {
  system?: LlmMessage;
  ctx: RequirementDraftContext;
  current: CapabilityGapRow[];
  call: LlmCall;
  outputLocale?: string | null;
  log?: (line: string) => void;
  now?: () => number;
  deadlineMs?: number;
}): Promise<RequirementDraftResult> {
  const { system, ctx, current, call } = opts;
  const outputLocale: Locale = isLocale(opts.outputLocale) ? opts.outputLocale : defaultLocale;
  const drafts: Record<string, DraftMark> = {};
  let rows: CapabilityGapRow[] = current.map((r) => ({ ...r, held: { ...r.held } }));
  const targets = current.filter((r) => {
    const m = missingRequirementCells(r);
    return m.necessity || m.requiredLevel;
  });
  const failures: FailureCategory[] = [];
  let failedCells = 0;
  let answered = false;

  if (targets.length > 0) {
    const results = await runJsonBatches({
      call,
      batches: chunk(targets, BATCH_ROWS),
      arrayKeys: ["rows"],
      label: "capability-gap/llm-draft",
      buildMessages: (batch, retry) => buildMissingBatchMessages(system, ctx, batch, retry, outputLocale),
      itemRowId: draftItemId,
      rowId: (r) => r.id,
      maxTokens: BATCH_MAX_TOKENS,
      concurrency: BATCH_CONCURRENCY,
      deadlineMs: opts.deadlineMs,
      now: opts.now,
      log: opts.log,
    });
    const byId = new Map<string, Record<string, unknown>>();
    for (const b of results) {
      if (b.arrays.rows.length > 0 || b.failure === null) answered = true;
      for (const it of b.arrays.rows) {
        const id = draftItemId(it);
        if (id && !byId.has(id)) byId.set(id, it);
      }
    }
    rows = rows.map((r) => {
      const item = byId.get(r.id);
      if (!item) return r;
      const nd = applyNecessityDraft(r, normalizeNecessityDraft(item));
      if (nd.mark) drafts[r.id] = nd.mark;
      return nd.row;
    });
    for (const b of results) {
      if (!b.failure) continue;
      failures.push(b.failure);
      // cells still missing in rows of this failed batch that got no usable item
      for (const r of b.rows) {
        if (byId.has(r.id)) continue;
        const m = missingRequirementCells(r);
        failedCells += (m.necessity ? 1 : 0) + (m.requiredLevel ? 1 : 0);
      }
    }
  }

  let proposedNew = 0;
  if (ctx.synergyAreasText || ctx.extraSourcesText) {
    const kinds =
      ctx.sourceKinds && ctx.sourceKinds.length > 0 ? ctx.sourceKinds : (["synergy_area"] as RequirementSourceKind[]);
    const [res] = await runJsonBatches({
      call,
      batches: [[{ id: "__new" }]],
      arrayKeys: ["newRows"],
      label: "capability-gap/llm-draft:new-rows",
      buildMessages: (_b, retry) => buildNewRowsMessages(system, ctx, rows, retry, outputLocale),
      itemRowId: () => "__new",
      rowId: (r) => r.id,
      maxTokens: NEW_ROWS_MAX_TOKENS,
      deadlineMs: opts.deadlineMs,
      now: opts.now,
      log: opts.log,
    });
    if (res) {
      if (res.arrays.newRows.length > 0 || res.failure === null) answered = true;
      if (res.failure) {
        failures.push(res.failure);
      }
      const existing = new Set(rows.map((r) => normName(r.capability)));
      const added: CapabilityGapRow[] = [];
      for (const n of res.arrays.newRows) {
        if (added.length >= MAX_NEW_ROWS) break;
        const capability = String(n?.capability ?? "")
          .trim()
          .slice(0, 200);
        if (!capability || existing.has(normName(capability))) continue;
        existing.add(normName(capability));
        const source: RequirementSourceKind =
          isRequirementSourceKind(n?.source) && kinds.includes(n.source) ? n.source : kinds[0];
        const base = newGapRowFromSource(
          source,
          capability,
          String(n?.requiredNote ?? ""),
          stageText(outputLocale, "s3", `requirement.new_row_note.${source}`),
        );
        const nd = applyNecessityDraft(base, normalizeNecessityDraft(n));
        if (nd.mark) drafts[base.id] = nd.mark;
        added.push(nd.row);
      }
      proposedNew = added.length;
      if (added.length > 0) rows = [...rows, ...added];
    }
  }
  return { rows, drafts, proposedNew, failedCells, failures, answered };
}

/** Suffix for the note when some calls failed: honest partial-success wording, no raw response. */
export function failureSuffix(
  r: Pick<RequirementDraftResult, "failedCells" | "failures">,
  outputLocale: string | null = defaultLocale,
): string {
  if (r.failures.length === 0) return "";
  const labels = [...new Set(r.failures.map((f) => FAILURE_LABEL[f]))].join("·");
  return r.failedCells > 0
    ? stageText(outputLocale, "s3", "requirement.failure_suffix.cells", { count: r.failedCells, labels })
    : stageText(outputLocale, "s3", "requirement.failure_suffix.some", { labels });
}
