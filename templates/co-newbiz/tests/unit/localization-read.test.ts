// Localized read path (ADR-0230 / design §7.5-§7.6, §11.4): resolveLocalized
// fallback chain/provenance/staleness, third-locale config seam, and
// overlayLocalized immutability + `_localization` metadata.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createLocaleConfig, type LocaleRegistry } from "../../app/web-next/i18n/config.ts";
import {
  localizationMemoryDb,
  seedVersionSourceRows,
  insertLocalizedRow,
  fixtureVersionPayload,
  LOCALIZATION_TEST_NOW,
} from "./helpers/localization-db.ts";
import { overlayLocalized, resolveLocalized, localeFallbackChain } from "../../app/web-next/lib/localization/read.ts";
import { localizedFields } from "../../app/web-next/lib/localization/manifest.ts";
import { createHash } from "node:crypto";
import { insertLocalizedSourceRows } from "../../app/web-next/lib/localization/source-writes.ts";

const hash = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const SUMMARY = "/stepSummaries/0/summary";
const LIMITATION = "/matrix/limitations/0";
const CHAIN = "/matrix/chainDirection/note";

function sourceRowFor(db: ReturnType<typeof localizationMemoryDb>, entityId: string, path: string) {
  return db
    .query(
      "SELECT content_hash FROM localized_content WHERE entity_id = ? AND field_path = ? AND locale = 'ko' AND is_source = 1",
    )
    .get(entityId, path) as { content_hash: string };
}

describe("resolveLocalized", () => {
  test("walks requested -> registry fallback -> defaultLocale -> source and reports provenance/fallback", () => {
    const db = localizationMemoryDb();
    const { entityId } = seedVersionSourceRows(db);
    insertLocalizedRow(db, {
      entityId,
      fieldPath: SUMMARY,
      locale: "en",
      content: "English summary",
      provenance: "machine_translated",
      status: "fresh",
      sourceHash: sourceRowFor(db, entityId, SUMMARY).content_hash,
    });
    const resolved = resolveLocalized("market_sizing_version", entityId, "en", { db });
    expect(resolved.requested).toBe("en");
    expect(resolved.sourceLocale).toBe("ko");
    const summary = resolved.get(SUMMARY)!;
    expect(summary).toEqual({
      path: SUMMARY,
      text: "English summary",
      locale: "en",
      provenance: "machine_translated",
      status: "fresh",
      isFallback: false,
    });
    const limitation = resolved.get(LIMITATION)!;
    expect(limitation.locale).toBe("ko");
    expect(limitation.provenance).toBe("generated");
    expect(limitation.isFallback).toBe(true);
    expect(limitation.text).toBe("한계 설명");
  });

  test("returns stale rows with status stale and keeps provenance", () => {
    const db = localizationMemoryDb();
    const { entityId } = seedVersionSourceRows(db);
    insertLocalizedRow(db, {
      entityId,
      fieldPath: CHAIN,
      locale: "en",
      content: "Old English note",
      provenance: "machine_translated",
      status: "stale",
      sourceHash: "old-hash",
    });
    const resolved = resolveLocalized("market_sizing_version", entityId, "en", { db });
    const chain = resolved.get(CHAIN)!;
    expect(chain.locale).toBe("en");
    expect(chain.status).toBe("stale");
    expect(chain.isFallback).toBe(false);
    expect(chain.text).toBe("Old English note");
  });

  test("third locale ja falls back ja -> en -> ko with isFallback while no ja rows exist (design §11.4)", () => {
    const db = localizationMemoryDb();
    const { entityId } = seedVersionSourceRows(db);
    insertLocalizedRow(db, {
      entityId,
      fieldPath: SUMMARY,
      locale: "en",
      content: "English summary",
      sourceHash: sourceRowFor(db, entityId, SUMMARY).content_hash,
    });
    const config = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../app/web-next/i18n/locales.json"), "utf8"),
    ) as LocaleRegistry;
    expect(config.locales.find((entry) => entry.code === "ja")?.status).toBe("active");
    expect(localeFallbackChain("ja", "ko", createLocaleConfig(config))).toEqual(["ja", "en", "ko"]);
    const resolved = resolveLocalized("market_sizing_version", entityId, "ja", {
      db,
      config: createLocaleConfig(config),
    });
    const summary = resolved.get(SUMMARY)!;
    expect(summary.locale).toBe("en");
    expect(summary.isFallback).toBe(true);
    const limitation = resolved.get(LIMITATION)!;
    expect(limitation.locale).toBe("ko");
    expect(limitation.isFallback).toBe(true);
    expect(() => resolveLocalized("market_sizing_version", entityId, "xx", { db })).toThrow(/invalid locale/);
  });
});

describe("overlayLocalized", () => {
  test("overlays narrative fields in a copy and attaches _localization without mutating the stored payload", () => {
    const db = localizationMemoryDb();
    const payload = fixtureVersionPayload();
    const { entityId } = seedVersionSourceRows(db, { entityId: "ver-overlay", payload });
    const summarySource = sourceRowFor(db, entityId, SUMMARY);
    insertLocalizedRow(db, {
      entityId,
      fieldPath: SUMMARY,
      locale: "en",
      content: "English summary 12.5% [U1] [[needs_verification]] https://example.com/a — KSIC 2611.",
      provenance: "machine_translated",
      status: "fresh",
      sourceHash: summarySource.content_hash,
      contentHash: hash("English summary 12.5% [U1] [[needs_verification]] https://example.com/a — KSIC 2611."),
    });
    insertLocalizedRow(db, {
      entityId,
      fieldPath: LIMITATION,
      locale: "en",
      content: "Old translated limitation",
      provenance: "machine_translated",
      status: "stale",
      sourceHash: "stale-hash",
    });
    const before = JSON.stringify(payload);
    const overlayed = overlayLocalized(payload, "market_sizing_version", entityId, "en", { db });
    expect(JSON.stringify(payload)).toBe(before);
    expect(overlayed).not.toBe(payload);
    expect(overlayed.stepSummaries?.[0]?.summary).toBe(
      "English summary 12.5% [U1] [[needs_verification]] https://example.com/a — KSIC 2611.",
    );
    expect(overlayed.matrix.limitations[0]).toBe("Old translated limitation");
    // missing en row -> source fallback text is retained
    expect(overlayed.matrix.chainDirection.note).toBe("가치사슬 설명");
    // ProseRef-shaped narrative param is overlaid without touching deterministic owners
    const meta = overlayed._localization!;
    expect(meta.requested).toBe("en");
    expect(meta.served[SUMMARY]).toBe("en");
    expect(meta.served[LIMITATION]).toBe("en");
    expect(meta.served[CHAIN]).toBe("ko");
    expect(meta.fallbacks).toContain(CHAIN);
    expect(meta.fallbacks).not.toContain(SUMMARY);
    expect(meta.stale).toEqual([LIMITATION]);
    expect(meta.provenance[SUMMARY]).toBe("machine_translated");
    expect(meta.provenance[CHAIN]).toBe("generated");
  });

  test("a ProseRef params narrative field is overlaid while its deterministic code stays in place", () => {
    const db = localizationMemoryDb();
    const payload = fixtureVersionPayload();
    const playerPath = "/matrix/competitive/players/0/note/params/note";
    const { entityId } = seedVersionSourceRows(db, { entityId: "ver-prose", payload });
    insertLocalizedRow(db, {
      entityId,
      fieldPath: playerPath,
      locale: "en",
      content: "Player note",
      sourceHash: sourceRowFor(db, entityId, playerPath).content_hash,
    });
    const overlayed = overlayLocalized(payload, "market_sizing_version", entityId, "en", { db });
    expect(overlayed.matrix.competitive.players[0]!.note).toEqual({
      code: "payload.s1.competitive.player_note",
      params: { note: "Player note" },
    });
    expect(overlayed._localization!.served[playerPath]).toBe("en");
  });

  test("legacy payload with no rows keeps its text and reports source-locale fallback; never writes", () => {
    const db = localizationMemoryDb();
    const payload = fixtureVersionPayload();
    const before = JSON.stringify(payload);
    const overlaid = overlayLocalized(payload, "market_sizing_version", "ver-legacy", "en", { db });
    expect(JSON.stringify(payload)).toBe(before);
    expect(overlaid.matrix.limitations[0]).toBe("한계 설명");
    const meta = overlaid._localization!;
    expect(meta.requested).toBe("en");
    expect(meta.fallbacks.length).toBe(localizedFields("market_sizing_version", payload).length);
    expect(meta.served[LIMITATION]).toBe("ko");
    // requested == source locale -> no fallback
    const same = overlayLocalized(payload, "market_sizing_version", "ver-legacy", "ko", { db });
    expect(same._localization!.fallbacks).toEqual([]);
    expect(db.query("SELECT COUNT(*) AS n FROM localized_content").get() as { n: number }).toEqual({ n: 0 });
  });

  test("uses payload.meta.outputLocale as the source-locale hint when rows are absent", () => {
    const db = localizationMemoryDb();
    const payload = { ...fixtureVersionPayload(), meta: { outputLocale: "en" } };
    insertLocalizedSourceRows(db, {
      entityType: "market_sizing_version",
      entityId: "ver-hint-en",
      payload,
      locale: "en",
      createdBy: "test",
      createdAt: LOCALIZATION_TEST_NOW,
    });
    // source rows in en; requesting en serves the source with no fallback
    const resolved = resolveLocalized("market_sizing_version", "ver-hint-en", "en", { db });
    expect(resolved.sourceLocale).toBe("en");
    expect(resolved.get(SUMMARY)!.isFallback).toBe(false);
    // no rows at all but meta hint en
    const noRows = overlayLocalized(payload, "market_sizing_version", "ver-none", "en", { db });
    expect(noRows._localization!.fallbacks).toEqual([]);
  });
});
