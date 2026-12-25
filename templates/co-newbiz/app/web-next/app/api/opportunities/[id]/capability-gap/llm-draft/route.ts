// S3 필요 역량 "추가 제안" — 요구(필요) 쪽만 제안한다: 시너지 영역에서 도출한 새 필요 역량 행과,
// 비어 있는 필요도·필요 수준 초안(근거 basis 포함). 보유 판정·보유 수준·보유 근거는 건드리지
// 않는다 — 그쪽은 `holding-check` 라우트(프로필 + 외부 검색)가 맡는다(결정자 분리 2026-10-14).
// 산출은 제안 전용이며 저장(PUT /capability-gap)은 사람의 행위다(경계 #2). DB에는 쓰지 않는다.
// 비어 있지 않은 사람 입력값은 덮어쓰지 않는다(빈 칸만 채움).
import { getDb } from "../../../../../../../../db/client.ts";
import { authenticate, requireBusinessActor } from "../../../../../../lib/auth.ts";
import { badRequest, notFound, ok } from "../../../../../../lib/envelope.ts";
import { completeDetailed, isLlmConfigured } from "../../../../../../lib/llm.ts";
import { route } from "../../../../../../lib/route.ts";
import { normalizeGapRows, type CapabilityGapRow } from "../../../../../../lib/capability-gap.ts";
import {
  countMissingRequirement,
  missingReport,
  type DraftMark,
} from "../../../../../../lib/capability-gap-necessity-draft.ts";
import {
  buildRequirementSources,
  deterministicSeedRows,
  loadSynergyAreas,
  NO_REQUIREMENT_BASIS_MESSAGE,
  sourcesUsedNote,
} from "../../../../../../lib/capability-requirement-sources.ts";
import { failureSuffix, runRequirementDraft } from "../../../../../../lib/capability-requirement-draft.ts";
import type { LlmCall } from "../../../../../../lib/llm-json.ts";
import { promptAgent } from "../../../../../../lib/prompts.ts";
import { resolveRequestLocale } from "../../../../../../lib/request-locale.ts";
import { stageText } from "../../../../../../lib/stage-prose.ts";
import { capabilityRegisterLead } from "../../../../../../lib/capability-register-lead.ts";
import { buildSubjectMarketContext, subjectMarketPromptBlock } from "../../../../../../lib/entry-market-context.ts";

export const POST = route(async (request: Request, { params }: { params: Promise<{ id: string }> }) => {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  {
    const denied = requireBusinessActor(auth.auth, "write", {
      viewerMessage: "Capability-level LLM draft generation requires the analyst role or higher.",
    });
    if (denied) return denied;
  }
  const { id } = await params;
  const db = getDb();
  const outputLocale = await resolveRequestLocale(request, auth.auth, { db });
  const opp = db
    .query(
      "SELECT id, name, market_scope, sketch_json, capability_gap_json, value_chain_node, rationale, factors_json FROM opportunity WHERE id = ?",
    )
    .get(id) as
    | {
        id: string;
        name: string;
        market_scope: string | null;
        sketch_json: string | null;
        capability_gap_json: string | null;
        value_chain_node: string | null;
        rationale: string | null;
        factors_json: string | null;
      }
    | undefined;
  if (!opp) return notFound();

  // 현재 행 — 본문 rows(화면의 저장 전 편집 상태)가 있으면 그것을 기준으로, 없으면 저장된
  // 레지스터를 쓴다. 행이 없으면 400(먼저 행을 작성/시드하세요). 어느 쪽이든 DB에는 쓰지 않는다.
  let current: CapabilityGapRow[] = [];
  let bodyRows: unknown = null;
  try {
    bodyRows = ((await request.json()) as { rows?: unknown } | null)?.rows ?? null;
  } catch {
    /* empty body */
  }
  if (Array.isArray(bodyRows)) current = normalizeGapRows(bodyRows);
  if (current.length === 0) {
    try {
      current = normalizeGapRows(
        ((JSON.parse(opp.capability_gap_json ?? "{}") as { rows?: unknown }).rows ?? []) as unknown,
      );
    } catch {
      /* malformed — treat as empty */
    }
  }

  // 근거 — 시너지 분석(우선 영역, Short List 우선), 없으면 S2 스케치·S1 요인/기회 정보. 있는 것만
  // 출처 종류(source)를 붙인 블록으로 모은다. LLM은 이 블록을 채우는 데 필요한 역량을 새 행으로
  // 제안할 수 있다 — 제안일 뿐 저장은 사람의 행위. (ADR-0172 amendment 2026-10-14 (3))
  const blocks = buildRequirementSources({
    oppName: opp.name,
    marketScope: opp.market_scope,
    valueChainNode: opp.value_chain_node,
    rationale: opp.rationale,
    sketchJson: opp.sketch_json,
    factorsJson: opp.factors_json,
    synergyAreas: loadSynergyAreas(db, id),
  });
  const synergyAreasText = blocks.find((b) => b.kind === "synergy_area")?.text ?? "";
  const extraSourcesText = blocks
    .filter((b) => b.kind !== "synergy_area")
    .map((b) => `${b.heading}\n${b.text}`)
    .join("\n\n");
  // ADR-0181 slice 5 — the S2-confirmed entry market grounds WHICH
  // capabilities the target segment demands; the guarded block is evidence
  // (FACT, may be unset), never instructions.
  const subjectCtx = buildSubjectMarketContext(db, id);
  const subjectText = subjectCtx ? `\n\n${subjectMarketPromptBlock(subjectCtx)}` : "";
  const usedNote = sourcesUsedNote(blocks, outputLocale);

  // 행이 없어도 어느 한 근거라도 있으면 새 행 제안은 가능하다 — 모두 없으면 제안할 근거가 없다.
  if (current.length === 0 && blocks.length === 0)
    return badRequest("no_rows", stageText(outputLocale, "s3", "requirement.no_basis"));
  void NO_REQUIREMENT_BASIS_MESSAGE;

  const drafts: Record<string, DraftMark> = {};
  const missingBefore = countMissingRequirement(current);
  let proposedNew = 0;
  let rows: CapabilityGapRow[] = current.map((r) => ({ ...r, held: { ...r.held } }));
  let source: "llm" | "synthesis" = "synthesis";
  let note: string;
  if (isLlmConfigured()) {
    // Batched + per-item validated (lib/capability-requirement-draft.ts, lib/llm-json.ts): one bad item or a
    // truncated reply never discards the rest, and the note reports partial success honestly.
    const call: LlmCall = async (messages, maxTokens) => {
      try {
        const r = await completeDetailed(messages, {
          maxTokens,
          agent: promptAgent("s3.capability_gap_draft", {
            key: capabilityRegisterLead(db, id),
            detail: { outputLocale },
          }),
        });
        return { ok: true, text: r.text, finishReason: r.finishReason };
      } catch (err) {
        return { ok: false, text: "", reason: err instanceof Error ? err.message.slice(0, 80) : "call_failed" };
      }
    };
    const out = await runRequirementDraft({
      outputLocale,
      ctx: {
        oppName: opp.name,
        marketScope: opp.market_scope,
        synergyAreasText,
        extraSourcesText: extraSourcesText + subjectText,
        sourceKinds: blocks.map((b) => b.kind),
      },
      current,
      call,
    });
    rows = out.rows;
    Object.assign(drafts, out.drafts);
    proposedNew = out.proposedNew;
    source = out.answered ? "llm" : "synthesis";
    const prefix =
      proposedNew > 0
        ? stageText(outputLocale, "s3", "requirement.note.proposed_prefix", { count: proposedNew })
        : stageText(outputLocale, "s3", "requirement.note.no_new_prefix");
    const missingReason = out.answered
      ? stageText(outputLocale, "s3", "requirement.missing_reason.unsupported")
      : stageText(outputLocale, "s3", "requirement.missing_reason.unusable");
    note =
      prefix +
      missingReport(missingBefore.total + 2 * proposedNew, countMissingRequirement(rows), missingReason, outputLocale) +
      `${failureSuffix(out, outputLocale)}${usedNote ? stageText(outputLocale, "s3", "requirement.note.used_note_suffix", { note: usedNote }) : ""} ${stageText(outputLocale, "s3", "requirement.note.suffix")}`;
  } else {
    // 결정론 폴백 — 같은 근거(시너지 영역 → S2 스케치 → S1 요인)에서 행만 만들고(중복 제외),
    // 필요도·필요 수준은 만들지 않는다.
    const seeded = deterministicSeedRows(blocks, rows, 5);
    if (seeded.length > 0) rows = [...rows, ...seeded];
    proposedNew = seeded.length;
    const fallbackPrefix =
      seeded.length > 0
        ? stageText(outputLocale, "s3", "requirement.note.unconfigured_seeded", { count: seeded.length })
        : stageText(outputLocale, "s3", "requirement.note.unconfigured_none");
    note =
      `${fallbackPrefix}${usedNote ? stageText(outputLocale, "s3", "requirement.note.used_note_suffix", { note: usedNote }) : ""} ` +
      missingReport(
        missingBefore.total + 2 * seeded.length,
        countMissingRequirement(rows),
        stageText(outputLocale, "s3", "requirement.missing_reason.unconfigured"),
        outputLocale,
      );
  }

  const missing = countMissingRequirement(rows);
  return ok(
    {
      rows,
      source,
      note,
      drafts,
      missing: {
        before: missingBefore.total + 2 * proposedNew,
        after: missing.total,
        necessity: missing.necessity,
        requiredLevel: missing.requiredLevel,
      },
    },
    200,
  );
});
