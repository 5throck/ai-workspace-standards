// PR 16b (part 2) — S6/S7 eval-draft manifest/source-row wiring, prompt
// purpose display localization and remaining deterministic residual renders
// (ADR-0230 / design 2026-12-16-llm-output-locale §8, §12 row 16 follow-up).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";
import { localizationMemoryDb } from "./helpers/localization-db.ts";
import * as manifest from "../../app/web-next/lib/localization/manifest.ts";
import { insertLocalizedSourceRows, sha256Hex } from "../../app/web-next/lib/localization/source-writes.ts";
import { overlayLocalized } from "../../app/web-next/lib/localization/read.ts";
import {
  enqueueEagerLocalizationJobs,
  pendingLocalizationFields,
} from "../../app/web-next/lib/localization/enqueue.ts";
import { promptPurposeKey, promptPurposeText } from "../../app/web-next/lib/prompt-purpose-i18n.ts";
import { resolveTopDownConsensus } from "../../app/web-next/lib/market-sizing-pipeline.ts";

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
const NOW = "2026-12-17T00:00:00.000Z";
type Catalog = Record<string, unknown>;
const dot = (cat: Catalog, key: string): unknown =>
  key.split(".").reduce<unknown>((acc, k) => (acc && typeof acc === "object" ? (acc as Catalog)[k] : undefined), cat);

describe("eval-draft manifest, source rows, overlay and eager enqueue", () => {
  const payload = {
    schema: 1,
    category: "technical",
    items: [
      {
        criterion_id: "t-01",
        proposed_status: null,
        reason: "Unverified — no evidence",
        metrics: [{ label: "Evidence", value: "Disclosures 3 (3y)" }],
        note: "Unverified (automatic diagnosis) — no evidence. A person records the verdict.",
        citations: [],
      },
    ],
    criteria_snapshot: [{ criterion_id: "t-01", label: "Capability", weight: 1, source: "builtin" }],
    human_items: [],
    provisional_score: { score: null, scored_weight: 0, total_weight: 1 },
    dart: null,
    evidence: {
      disclosures: [],
      business_report: null,
      profile: { present: false, version_no: null },
      web: [],
    },
    llm: null,
    runner: { user_id: "u1", via: "ui" },
    generated_at: NOW,
  };

  test("manifest lists only item reason/note as narrative; no prompt key mapping", () => {
    expect(manifest.manifestFor("brownfield_eval_draft_version")).toBeDefined();
    const fields = manifest.localizedFields("brownfield_eval_draft_version", payload);
    expect(fields.map((f) => f.path)).toEqual(["/items/0/reason", "/items/0/note"]);
    expect(manifest.promptKeyForField("brownfield_eval_draft_version", "/items/0/reason")).toBeNull();
    expect(manifest.legacyProseFields("brownfield_eval_draft_version", payload).map((f) => f.path)).toEqual([
      "/items/0/reason",
      "/items/0/note",
    ]);
  });

  test("source rows write in one call; overlay resolves requested -> source with fallback metadata", () => {
    const db = localizationMemoryDb();
    const entityId = "bedv-1";
    const rows = insertLocalizedSourceRows(db, {
      entityType: "brownfield_eval_draft_version",
      entityId,
      payload,
      locale: "en",
      createdBy: "bulk-eval",
      createdAt: NOW,
    });
    expect(rows.map((r) => r.field_path).sort()).toEqual(["/items/0/note", "/items/0/reason"]);
    expect(rows.every((r) => r.locale === "en" && r.is_source === 1 && r.provenance === "generated")).toBe(true);
    const reasonSource = rows.find((r) => r.field_path === "/items/0/reason")!;
    const koText = "확인 안됨 — 근거 없음";
    db.run(
      `INSERT INTO localized_content
        (id, entity_type, entity_id, field_path, locale, content, is_source, provenance, status,
         source_hash, content_hash, prompt_key, llm_call_id, created_by, created_at, superseded_at, superseded_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,NULL)`,
      [
        "loc-ko-reason",
        "brownfield_eval_draft_version",
        entityId,
        "/items/0/reason",
        "ko",
        koText,
        0,
        "machine_translated",
        "fresh",
        reasonSource.content_hash,
        sha256Hex(koText),
        null,
        null,
        "localize_artifact",
        NOW,
      ],
    );
    const overlaid = overlayLocalized(payload, "brownfield_eval_draft_version", entityId, "ko", { db });
    expect(overlaid.items[0]!.reason).toBe(koText);
    expect(overlaid.items[0]!.note).toBe(payload.items[0]!.note);
    expect(overlaid._localization?.fallbacks).toContain("/items/0/note");
    expect(overlaid._localization?.served["/items/0/reason"]).toBe("ko");
    expect(overlaid._localization?.provenance["/items/0/reason"]).toBe("machine_translated");
    expect(pendingLocalizationFields(db, "brownfield_eval_draft_version", entityId, "ko")).toEqual(["/items/0/note"]);
  });

  test("default request-only policy enqueues no automatic job for the new manifest entity", () => {
    const db = localizationMemoryDb();
    insertLocalizedSourceRows(db, {
      entityType: "brownfield_eval_draft_version",
      entityId: "bedv-eager",
      payload,
      locale: "ko",
      createdBy: "bulk-eval",
      createdAt: NOW,
    });
    const jobs = enqueueEagerLocalizationJobs(db, {
      entityType: "brownfield_eval_draft_version",
      entityId: "bedv-eager",
      sourceLocale: "ko",
      createdBy: "bulk-eval",
    });
    expect(jobs).toEqual([]);
    expect((db.query("SELECT COUNT(*) AS n FROM execution_job").get() as { n: number }).n).toBe(0);
  });

  test("eval-draft catalog strings render in English with no Hangul and exact ko wording", () => {
    const summary = dot(ko as Catalog, "payload.s7.eval_draft.evidence.summary") as string;
    expect(summary).toBe("공시 {count}건(3년) · {report} · {profile} · 웹 {web}건");
    for (const key of [
      "evidence.summary",
      "evidence.report_available",
      "evidence.report_unavailable",
      "evidence.profile_present",
      "evidence.profile_absent",
      "metric.evidence",
      "metric.source",
      "unverified.reason",
      "unverified.note",
      "why.llm_omitted",
      "why.no_grounds",
      "why.no_citation",
      "note.auto_draft",
      "verdict.pass",
      "verdict.partial",
      "verdict.fail",
    ]) {
      const k = `payload.s7.eval_draft.${key}`;
      expect(typeof dot(ko as Catalog, k)).toBe("string");
      expect(typeof dot(en as Catalog, k)).toBe("string");
      expect(HANGUL.test(String(dot(en as Catalog, k)))).toBe(false);
    }
  });
});

describe("prompt purposes localize in the viewer locale without changing identity", () => {
  const prompts = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../app/web-next/prompts/prompts.json"), "utf8"),
  ) as {
    prompts: Array<{ key: string; kind?: string; purpose?: string }>;
  };

  test("every prompt purpose maps to a ko/en catalog key with an English value", () => {
    const purposes = [
      ...new Set(prompts.prompts.filter((p) => p.kind !== "fragment" && p.purpose).map((p) => p.purpose!)),
    ];
    expect(purposes.length).toBeGreaterThan(40);
    for (const purpose of purposes) {
      const key = promptPurposeKey(purpose);
      expect(key, purpose).toBeTruthy();
      const koText = dot(ko as Catalog, key!);
      const enText = dot(en as Catalog, key!);
      expect(typeof koText, purpose).toBe("string");
      expect(typeof enText, purpose).toBe("string");
      expect(HANGUL.test(String(enText)), `${purpose} → ${key}`).toBe(false);
      expect(promptPurposeText(purpose, "en")).toBe(String(enText));
      expect(promptPurposeText(purpose, "ko")).toBe(String(koText));
    }
    expect(promptPurposeText("unknown purpose", "en")).toBe("unknown purpose");
    expect(promptPurposeText(null, "en")).toBe("");
  });
});

describe("remaining deterministic residual prose", () => {
  test("S1 consensus summary labels localize while ko legacy wording is unchanged", () => {
    const tdKo = resolveTopDownConsensus({
      externalReference: {
        source_label: "Gartner",
        external_cagr_pct: 8.74,
        source_url: null,
        captured_from: "user",
        market_geography: "global",
        base_year: 2025,
        target_year: 2030,
      } as never,
      llmCagrFrac: null,
    });
    expect(tdKo.summaryLabel).toBe("8.74% (기록된 외부 참조)");
    const tdEn = resolveTopDownConsensus({
      locale: "en",
      externalReference: {
        source_label: "Gartner",
        external_cagr_pct: 8.74,
        source_url: null,
        captured_from: "user",
        market_geography: "global",
        base_year: 2025,
        target_year: 2030,
      } as never,
      llmCagrFrac: null,
    });
    expect(tdEn.summaryLabel).toBe("8.74% (recorded external reference)");
    expect(HANGUL.test(tdEn.summaryLabel)).toBe(false);
    expect(HANGUL.test(tdEn.toleranceNote)).toBe(false);
    const notEntered = resolveTopDownConsensus({ locale: "en", externalReference: null, llmCagrFrac: null });
    expect(notEntered.summaryLabel).toBe("not available");
    expect(HANGUL.test(notEntered.pendingInputs[0] ?? "")).toBe(false);
  });
});
