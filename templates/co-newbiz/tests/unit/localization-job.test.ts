// localize_artifact execution job (ADR-0230 / design §9.2-§9.3, §12 row 8):
// happy path row fields + ledger metadata, validation retry with the retry
// reminder, no-write on final failure, idempotency/resume, human_edited
// protection, stale supersede, token cap, and job handler registration.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  localizationMemoryDb,
  seedVersionSourceRows,
  insertLocalizedRow,
  LOCALIZATION_TEST_NOW,
} from "./helpers/localization-db.ts";
import { renderPrompt } from "../../app/web-next/lib/prompts.ts";
import { estimateTokens } from "../../app/web-next/lib/llm-usage.ts";
import {
  LOCALIZATION_JOB_ACTOR,
  LOCALIZATION_JOB_KIND,
  LOCALIZATION_PROMPT_KEY,
  runLocalizeArtifact,
  type LocalizeDeps,
} from "../../app/web-next/lib/localization/job.ts";
import { NonRetryableJobError } from "../../app/web-next/lib/execution-jobs.ts";
import { localizedFields } from "../../app/web-next/lib/localization/manifest.ts";
import { getExecutionJobHandler } from "../../app/web-next/lib/execution-job-handlers.ts";

const translationalMap: Record<string, string> = {
  "/matrix/competitive/players/0/note/params/note": "Player note",
  "/matrix/competitive/structure": "Competitive structure",
  "/matrix/chainDirection/note": "Value-chain explanation",
  "/matrix/limitations/0": "Limitation explanation",
  "/stepSummaries/0/summary": "Market size grew 12.5% [U1] [[needs_verification]] https://example.com/a — KSIC 2611.",
};

function sourceFields(payload: unknown): Record<string, string> {
  return Object.fromEntries(localizedFields("market_sizing_version", payload).map((field) => [field.path, field.text]));
}

function targetFor(source: Record<string, string>, overrides: Record<string, string> = {}): Record<string, string> {
  const out: Record<string, string> = {};
  for (const path of Object.keys(source)) out[path] = overrides[path] ?? translationalMap[path] ?? `Translated ${path}`;
  return out;
}

function captureCall(responder: (attempt: number, sourceKeys: string[]) => string) {
  const calls: Array<{ messages: Array<{ role: string; content: string }>; agent: unknown; maxTokens: number }> = [];
  const callLlm: LocalizeDeps["callLlm"] = async (messages, opts) => {
    const user = messages.find((m) => m.role === "user")?.content ?? "";
    const jsonStart = user.indexOf("{");
    const jsonEnd = user.lastIndexOf("}");
    const map = JSON.parse(user.slice(jsonStart, jsonEnd + 1)) as Record<string, string>;
    calls.push({
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
      agent: opts.agent,
      maxTokens: opts.maxTokens,
    });
    const attempt = calls.length;
    return {
      text: responder(attempt, Object.keys(map)),
      usage: {
        inputTokens: 10,
        outputTokens: 5,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        model: "test",
        provider: "test",
      },
      callId: `call-${attempt}`,
    };
  };
  return { calls, callLlm };
}

function rowsFor(db: ReturnType<typeof localizationMemoryDb>, entityId: string, locale?: string) {
  const rows = db
    .query(
      `SELECT id, field_path, locale, content, is_source, provenance, status, source_hash, content_hash,
              prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by
       FROM localized_content WHERE entity_type = 'market_sizing_version' AND entity_id = ?
       ${locale ? "AND locale = ?" : ""} ORDER BY field_path, locale, created_at, id`,
    )
    .all(...(locale ? [entityId, locale] : [entityId])) as Array<Record<string, unknown>>;
  return rows;
}

describe("localize_artifact job", () => {
  test("handler is registered with resource class llm", () => {
    const handler = getExecutionJobHandler(LOCALIZATION_JOB_KIND);
    expect(handler).toBeDefined();
    expect(handler?.resourceClass).toBe("llm");
  });

  test("translates source rows into machine_translated rows with hashes, ledger call id and detail metadata", async () => {
    const db = localizationMemoryDb();
    const { entityId, payload } = seedVersionSourceRows(db);
    const source = sourceFields(payload);
    const expected = targetFor(source);
    const { calls, callLlm } = captureCall((_attempt, keys) => {
      expect(keys.sort()).toEqual(Object.keys(source).sort());
      return JSON.stringify(expected);
    });
    const result = await runLocalizeArtifact(
      { entityType: "market_sizing_version", entityId, targetLocale: "en" },
      { db, job: { id: "job-1" } },
      { callLlm, now: () => LOCALIZATION_TEST_NOW },
    );
    expect(result.translated.sort()).toEqual(Object.keys(source).sort());
    expect(result.skipped).toEqual([]);
    expect(result.deferred).toEqual([]);
    expect(result.attempts).toBe(1);
    expect(calls).toHaveLength(1);
    const agent = calls[0]!.agent as { key: string; detail?: Record<string, unknown>; purpose: string };
    expect(agent.key).toBe("i18n-specialist");
    expect(agent.detail?.outputLocale).toBe("en");
    expect(agent.detail?.entityType).toBe("market_sizing_version");
    expect(agent.purpose).toBe("저장된 서술 필드의 기계 번역 제안");
    expect(calls[0]!.messages[0]!.content).toContain("Write every narrative value in English.");
    expect(calls[0]!.messages[1]!.content).toContain("한계 설명");

    const enRows = rowsFor(db, entityId, "en");
    expect(enRows).toHaveLength(Object.keys(source).length);
    const sourceRows = rowsFor(db, entityId, "ko");
    const sourceByPath = new Map(sourceRows.map((row) => [row.field_path as string, row]));
    for (const row of enRows) {
      const path = row.field_path as string;
      expect(row.is_source).toBe(0);
      expect(row.provenance).toBe("machine_translated");
      expect(row.status).toBe("fresh");
      expect(row.prompt_key).toBe(LOCALIZATION_PROMPT_KEY);
      expect(row.llm_call_id).toBe("call-1");
      expect(row.created_by).toBe(LOCALIZATION_JOB_ACTOR);
      expect(row.created_at).toBe(LOCALIZATION_TEST_NOW);
      expect(row.superseded_at).toBeNull();
      expect(row.content_hash).toBe(createHash("sha256").update(expected[path]!, "utf8").digest("hex"));
      expect(row.source_hash).toBe(sourceByPath.get(path)!.content_hash);
    }
    expect(sourceRows.every((row) => row.is_source === 1 && row.provenance === "generated")).toBe(true);
  });

  test("retries once with _shared.json_retry_reminder, then writes the validated retry reply", async () => {
    const db = localizationMemoryDb();
    const { entityId, payload } = seedVersionSourceRows(db);
    const source = sourceFields(payload);
    const expected = targetFor(source);
    const { calls, callLlm } = captureCall((attempt) => {
      if (attempt === 1) {
        return JSON.stringify({ ...expected, "/matrix/limitations/0": "Dropped number 999" });
      }
      return JSON.stringify(expected);
    });
    const result = await runLocalizeArtifact(
      { entityType: "market_sizing_version", entityId, targetLocale: "en" },
      { db },
      { callLlm, now: () => LOCALIZATION_TEST_NOW },
    );
    expect(result.attempts).toBe(2);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.messages.at(-1)?.content).toContain("[RETRY-REQUEST]");
    expect(calls[1]!.messages.at(-1)?.content).toContain("Validation failed for:");
    expect(calls[1]!.messages.at(-1)?.content).toContain("numbers@/matrix/limitations/0");
    expect(rowsFor(db, entityId, "en").every((row) => row.llm_call_id === "call-2")).toBe(true);
  });

  test("fails visibly after the retry and writes NO row", async () => {
    const db = localizationMemoryDb();
    const { entityId, payload } = seedVersionSourceRows(db);
    const source = sourceFields(payload);
    const expected = targetFor(source);
    const invalid = JSON.stringify({
      ...expected,
      "/stepSummaries/0/summary": "No markers, numbers or citation here",
    });
    const { calls, callLlm } = captureCall(() => invalid);
    const before = rowsFor(db, entityId).length;
    await expect(
      runLocalizeArtifact(
        { entityType: "market_sizing_version", entityId, targetLocale: "en" },
        { db },
        { callLlm, now: () => LOCALIZATION_TEST_NOW },
      ),
    ).rejects.toBeInstanceOf(NonRetryableJobError);
    expect(calls).toHaveLength(2);
    expect(rowsFor(db, entityId)).toHaveLength(before);
    expect(rowsFor(db, entityId, "en")).toHaveLength(0);
  });

  test("is idempotent for fresh rows with matching source_hash and resumable", async () => {
    const db = localizationMemoryDb();
    const { entityId, payload } = seedVersionSourceRows(db);
    const source = sourceFields(payload);
    let calls = 0;
    const { callLlm } = captureCall((_attempt, keys) => {
      calls += 1;
      return JSON.stringify(targetFor(Object.fromEntries(keys.map((k) => [k, "x"]))));
    });
    await runLocalizeArtifact(
      { entityType: "market_sizing_version", entityId, targetLocale: "en" },
      { db },
      { callLlm, now: () => LOCALIZATION_TEST_NOW },
    );
    expect(calls).toBe(1);
    const beforeRows = rowsFor(db, entityId, "en").length;
    expect(beforeRows).toBe(Object.keys(source).length);
    const secondCalls: number[] = [];
    const second = await runLocalizeArtifact(
      { entityType: "market_sizing_version", entityId, targetLocale: "en" },
      { db },
      {
        callLlm: async () => {
          secondCalls.push(1);
          throw new Error("must not be called for fresh rows");
        },
      },
    );
    expect(secondCalls).toEqual([]);
    expect(second.translated).toEqual([]);
    expect(second.skipped.every((s) => s.reason === "fresh")).toBe(true);
    expect(rowsFor(db, entityId, "en")).toHaveLength(beforeRows);
  });

  test("never overwrites human_edited target rows (Q5) and supersedes stale machine rows", async () => {
    const db = localizationMemoryDb();
    const { entityId, payload } = seedVersionSourceRows(db);
    const source = sourceFields(payload);
    const sourceRows = rowsFor(db, entityId, "ko");
    const sourceByPath = new Map(sourceRows.map((row) => [row.field_path as string, row]));
    const humanPath = "/matrix/limitations/0";
    const stalePath = "/matrix/chainDirection/note";
    insertLocalizedRow(db, {
      id: "human-row",
      entityId,
      fieldPath: humanPath,
      locale: "en",
      content: "Human edited limitation",
      provenance: "human_edited",
      status: "fresh",
      sourceHash: sourceByPath.get(humanPath)!.content_hash as string,
      contentHash: createHash("sha256").update("Human edited limitation", "utf8").digest("hex"),
    });
    insertLocalizedRow(db, {
      id: "stale-row",
      entityId,
      fieldPath: stalePath,
      locale: "en",
      content: "Old machine text",
      provenance: "machine_translated",
      status: "stale",
      sourceHash: "old-source-hash",
      contentHash: createHash("sha256").update("Old machine text", "utf8").digest("hex"),
    });
    const pendingPaths = Object.keys(source)
      .filter((path) => path !== humanPath)
      .sort();
    const expected = Object.fromEntries(pendingPaths.map((path) => [path, translationalMap[path] ?? "Translated"]));
    const { callLlm } = captureCall((_attempt, keys) => {
      expect(keys.sort()).toEqual(pendingPaths);
      return JSON.stringify(expected);
    });
    const result = await runLocalizeArtifact(
      { entityType: "market_sizing_version", entityId, targetLocale: "en" },
      { db },
      { callLlm, now: () => LOCALIZATION_TEST_NOW },
    );
    expect(result.skipped).toContainEqual({ path: humanPath, reason: "human_edited" });
    const humanRow = db.query("SELECT * FROM localized_content WHERE id = 'human-row'").get() as Record<
      string,
      unknown
    >;
    expect(humanRow.content).toBe("Human edited limitation");
    expect(humanRow.provenance).toBe("human_edited");
    expect(humanRow.superseded_at).toBeNull();
    const staleRow = db.query("SELECT * FROM localized_content WHERE id = 'stale-row'").get() as Record<
      string,
      unknown
    >;
    expect(staleRow.superseded_at).toBe(LOCALIZATION_TEST_NOW);
    expect(typeof staleRow.superseded_by).toBe("string");
    const current = db
      .query(
        "SELECT id FROM localized_content WHERE entity_id = ? AND field_path = ? AND locale = 'en' AND superseded_at IS NULL",
      )
      .get(entityId, stalePath) as { id: string };
    expect(current.id).toBe(staleRow.superseded_by as string);
    expect(result.translated).toContain(stalePath);
    expect(result.translated).not.toContain(humanPath);
  });

  test("per-run token cap defers work without calling the model or writing rows", async () => {
    const db = localizationMemoryDb();
    const { entityId, payload } = seedVersionSourceRows(db);
    const source = sourceFields(payload);
    const { calls, callLlm } = captureCall(() => JSON.stringify(targetFor(source)));
    const result = await runLocalizeArtifact(
      { entityType: "market_sizing_version", entityId, targetLocale: "en" },
      { db },
      { callLlm, runTokenCap: 1, now: () => LOCALIZATION_TEST_NOW },
    );
    expect(calls).toHaveLength(0);
    expect(result.tokenCapHit).toBe(true);
    expect(result.translated).toEqual([]);
    expect(result.deferred.sort()).toEqual(Object.keys(source).sort());
    expect(rowsFor(db, entityId, "en")).toHaveLength(0);
  });

  test("per-run token cap translates a fitting prefix and defers the rest (resumable)", async () => {
    const db = localizationMemoryDb();
    const longText = `시장 한계 설명 ${"추가 문장 ".repeat(400)}`;
    const payload = {
      matrix: {
        chainDirection: { note: "짧은 설명", relatedIndustries: [] },
        limitations: [longText],
      },
      stepSummaries: [],
      meta: { outputLocale: "ko" },
    };
    const { entityId } = seedVersionSourceRows(db, { entityId: "ver-prefix", payload });
    const firstKey = "/matrix/chainDirection/note";
    const secondKey = "/matrix/limitations/0";
    const firstMap = { [firstKey]: "짧은 설명" };
    const rendered = renderPrompt("i18n.localize_fields", {
      outputLocale: "en",
      params: { fields: JSON.stringify(firstMap) },
    });
    const estOne =
      estimateTokens(rendered.messages.map((m) => m.content).join("\n")) +
      estimateTokens(JSON.stringify(firstMap)) * 2 +
      100;
    const calls: string[][] = [];
    const callLlm: LocalizeDeps["callLlm"] = async (messages) => {
      const user = messages.find((m) => m.role === "user")?.content ?? "";
      const map = JSON.parse(user.slice(user.indexOf("{"), user.lastIndexOf("}") + 1)) as Record<string, string>;
      calls.push(Object.keys(map));
      return { text: JSON.stringify({ [firstKey]: "Short explanation" }), callId: "call-prefix" };
    };
    const result = await runLocalizeArtifact(
      { entityType: "market_sizing_version", entityId, targetLocale: "en" },
      { db },
      { callLlm, runTokenCap: estOne + 5, now: () => LOCALIZATION_TEST_NOW },
    );
    expect(calls).toEqual([[firstKey]]);
    expect(result.translated).toEqual([firstKey]);
    expect(result.deferred).toEqual([secondKey]);
    expect(result.tokenCapHit).toBe(true);
    const enRows = rowsFor(db, entityId, "en");
    expect(enRows.map((row) => row.field_path)).toEqual([firstKey]);
    const retryResult = await runLocalizeArtifact(
      { entityType: "market_sizing_version", entityId, targetLocale: "en" },
      { db },
      {
        callLlm: async () => ({
          text: JSON.stringify({ [secondKey]: `Limit explanation ${"extra ".repeat(400)}` }),
          callId: "call-rest",
        }),
        runTokenCap: 1_000_000,
        now: () => LOCALIZATION_TEST_NOW,
      },
    );
    expect(retryResult.skipped).toContainEqual({ path: firstKey, reason: "fresh" });
    expect(retryResult.translated).toEqual([secondKey]);
  });

  test("rejects malformed payloads and an entity with no source rows as non-retryable", async () => {
    const db = localizationMemoryDb();
    await expect(runLocalizeArtifact({}, { db }, { callLlm: async () => ({ text: "{}" }) })).rejects.toBeInstanceOf(
      NonRetryableJobError,
    );
    await expect(
      runLocalizeArtifact(
        { entityType: "market_sizing_version", entityId: "missing", targetLocale: "en" },
        { db },
        { callLlm: async () => ({ text: "{}" }) },
      ),
    ).rejects.toBeInstanceOf(NonRetryableJobError);
    await expect(
      runLocalizeArtifact(
        { entityType: "market_sizing_version", entityId: "x", targetLocale: "zz" },
        { db },
        { callLlm: async () => ({ text: "{}" }) },
      ),
    ).rejects.toBeInstanceOf(NonRetryableJobError);
  });
});
