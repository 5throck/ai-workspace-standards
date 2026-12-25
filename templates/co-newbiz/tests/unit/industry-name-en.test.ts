/**
 * Automatic English industry name (design 2026-12-15-industry-name-en-auto, ADR-0229):
 *  - pure helpers: display-tag stripping, explicit/suggested name validation, auto-managed rule
 *  - suggester: injected translator, validation of its output, deterministic fallback
 *  - POST /api/market-overview/analyses: suggested name on creation, explicit wins, fallback = name_ko
 *  - PATCH /api/market-overview/industry/:id: name_en accepted (explicit / null), auto-follow of a
 *    Korean rename only while the stored value is not human-set, audit provenance
 * No network: every route test injects a stub translator.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-industry-name-en.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;
for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { hasHangul, isAutoManagedNameEn, sanitizeSuggestedNameEn, stripDisplayTags, validateExplicitNameEn } =
  await import("../../app/web-next/lib/industry-name-en.ts");
const {
  NAME_EN_LLM_FILL_ACTION,
  NAME_EN_SET_ACTION,
  lastAutoNameEn,
  nameEnAuditTarget,
  setIndustryNameEnTranslator,
  suggestIndustryNameEn,
} = await import("../../app/web-next/lib/industry-name-en-suggest.ts");

const NOW = new Date().toISOString();

// Deterministic stub: a small Korean→English dictionary, null for everything else.
const DICTIONARY: Record<string, string> = {
  "산업용 센서": "Operational technology (OT) security",
  "산업용 센서 솔루션": "Operational technology (OT) security solutions",
  "철도 신호 시스템": "Railway signaling system",
};
let translatorCalls: string[] = [];
function useDictionaryTranslator() {
  translatorCalls = [];
  setIndustryNameEnTranslator(async (nameKo) => {
    translatorCalls.push(nameKo);
    return DICTIONARY[nameKo] ?? null;
  });
}
afterEach(() => setIndustryNameEnTranslator(null));

async function loginCookie(userId: string, password: string): Promise<string> {
  const res = await nextRequest("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }) });
  return (res.headers.getSetCookie()[0] ?? "").split(";")[0];
}

let analystCookie: string;
let viewerCookie: string;

beforeAll(async () => {
  await createUser(db, {
    userId: "analyst1",
    role: "analyst",
    password: testPassword("analyst-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "analyst1", approvedBy: "test", now: NOW });
  await createUser(db, {
    userId: "viewer1",
    role: "viewer",
    password: testPassword("viewer-123456"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "viewer1", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  analystCookie = await loginCookie("analyst1", testPassword("analyst-12345"));
  viewerCookie = await loginCookie("viewer1", testPassword("viewer-123456"));
});

afterAll(async () => {
  resetDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
});

function insertIndustry(id: string, nameKo: string, nameEn: string): void {
  db.query(
    "INSERT INTO md_industry (id, ksic_code, naics_code, isic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?,?,?)",
  ).run(id, null, null, null, nameKo, nameEn, NOW);
}
const nameEnOf = (id: string): string =>
  (db.query("SELECT name_en FROM md_industry WHERE id = ?").get(id) as { name_en: string }).name_en;
const nameKoOf = (id: string): string =>
  (db.query("SELECT name_ko FROM md_industry WHERE id = ?").get(id) as { name_ko: string }).name_ko;
function patch(id: string, body: unknown, cookie = analystCookie) {
  return nextRequest(`/api/market-overview/industry/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { cookie },
    body: JSON.stringify(body),
  });
}
const auditRows = (action: string, id: string) =>
  db.query("SELECT target FROM audit_log WHERE action = ? AND target LIKE ?").all(action, `industry:${id} %`) as Array<{
    target: string;
  }>;

describe("stripDisplayTags", () => {
  test("drops bracketed and parenthesized display tags", () => {
    expect(stripDisplayTags("산업용 센서 [시연]")).toBe("산업용 센서");
    expect(stripDisplayTags("[demo] industrial sensor")).toBe("industrial sensor");
    expect(stripDisplayTags("산업용 센서 (시연)")).toBe("산업용 센서");
    expect(stripDisplayTags("industrial sensor (demo)")).toBe("industrial sensor");
    expect(stripDisplayTags("산업용 센서 【시연】")).toBe("산업용 센서");
    expect(stripDisplayTags("산업용 [시연] 센서 [demo]")).toBe("산업용 센서");
  });
  test("keeps a real qualifier and tolerates empty input", () => {
    expect(stripDisplayTags("에너지저장장치(ESS)")).toBe("에너지저장장치(ESS)");
    expect(stripDisplayTags("Operational technology (OT) security")).toBe("Operational technology (OT) security");
    expect(stripDisplayTags("[시연]")).toBe("");
    expect(stripDisplayTags(null)).toBe("");
    expect(stripDisplayTags(undefined)).toBe("");
  });
});

describe("validateExplicitNameEn", () => {
  test("accepts a trimmed Latin name with digits and punctuation", () => {
    expect(validateExplicitNameEn("  Operational technology (OT) security  ")).toEqual({
      ok: true,
      value: "Operational technology (OT) security",
    });
    expect(validateExplicitNameEn("3D printing & additive manufacturing, B2B")).toEqual({
      ok: true,
      value: "3D printing & additive manufacturing, B2B",
    });
  });
  test("rejects empty, over-long, Hangul/CJK, control characters and non-strings", () => {
    for (const bad of [
      "",
      "   ",
      "x".repeat(121),
      "산업용 센서",
      "OT 安全",
      "line1\nline2",
      "tab\there",
      42,
      {},
      undefined,
    ]) {
      expect(validateExplicitNameEn(bad).ok).toBe(false);
    }
    expect(validateExplicitNameEn("x".repeat(120)).ok).toBe(true);
  });
});

describe("sanitizeSuggestedNameEn", () => {
  test("accepts a clean standard term and strips tags, edge quotes and a trailing period", () => {
    expect(sanitizeSuggestedNameEn("Railway signaling system")).toBe("Railway signaling system");
    expect(sanitizeSuggestedNameEn('"Railway signaling system."')).toBe("Railway signaling system");
    expect(sanitizeSuggestedNameEn("Railway signaling system [demo]")).toBe("Railway signaling system");
    expect(sanitizeSuggestedNameEn("Women's apparel")).toBe("Women's apparel");
  });
  test("rejects Hangul, newlines, inner quotes, over-length, no letters and non-strings", () => {
    for (const bad of [
      "산업용 센서",
      "Railway\nsignaling",
      'Rail "signaling" system',
      "x".repeat(121),
      "12345",
      "",
      "   ",
      "<script>",
      "Rail `signaling`",
      null,
      undefined,
      7,
    ]) {
      expect(sanitizeSuggestedNameEn(bad)).toBeNull();
    }
  });
});

describe("isAutoManagedNameEn", () => {
  test("empty, equal-to-old-Korean, Hangul-bearing and last-auto values are auto-managed", () => {
    expect(isAutoManagedNameEn(null, "산업용 센서")).toBe(true);
    expect(isAutoManagedNameEn("  ", "산업용 센서")).toBe(true);
    expect(isAutoManagedNameEn("산업용 센서", "산업용 센서")).toBe(true);
    expect(isAutoManagedNameEn("산업용 센서 [시연]", "산업용 센서 [시연]")).toBe(true);
    expect(isAutoManagedNameEn("산업용 센서", "다른 이름")).toBe(true);
    expect(
      isAutoManagedNameEn(
        "Operational technology (OT) security",
        "산업용 센서",
        "Operational technology (OT) security",
      ),
    ).toBe(true);
  });
  test("a human-set English value is not auto-managed", () => {
    expect(isAutoManagedNameEn("industrial sensor", "산업용 센서")).toBe(false);
    expect(isAutoManagedNameEn("industrial sensor", "산업용 센서", "Operational technology (OT) security")).toBe(false);
  });
  test("hasHangul", () => {
    expect(hasHangul("산업용 센서")).toBe(true);
    expect(hasHangul("industrial sensor")).toBe(false);
    expect(hasHangul(null)).toBe(false);
  });
});

describe("suggestIndustryNameEn", () => {
  test("uses the injected translator on a tag-stripped Korean name and validates its output", async () => {
    useDictionaryTranslator();
    const result = await suggestIndustryNameEn("산업용 센서 [시연]");
    expect(result).toEqual({ nameEn: "Operational technology (OT) security", source: "llm" });
    expect(translatorCalls).toEqual(["산업용 센서"]);
  });
  test("a Latin-only name passes through without calling the translator", async () => {
    useDictionaryTranslator();
    expect(await suggestIndustryNameEn("industrial sensor")).toEqual({
      nameEn: "industrial sensor",
      source: "latin_passthrough",
    });
    expect(translatorCalls).toEqual([]);
  });
  test("an unusable translator output, a throw, a null result, or a tag-only name falls back to unavailable", async () => {
    setIndustryNameEnTranslator(async () => "산업용 센서");
    expect(await suggestIndustryNameEn("산업용 센서")).toEqual({ nameEn: null, source: "unavailable" });
    setIndustryNameEnTranslator(async () => 'bad "quote"');
    expect(await suggestIndustryNameEn("산업용 센서")).toEqual({ nameEn: null, source: "unavailable" });
    setIndustryNameEnTranslator(async () => {
      throw new Error("provider down");
    });
    expect(await suggestIndustryNameEn("산업용 센서")).toEqual({ nameEn: null, source: "unavailable" });
    setIndustryNameEnTranslator(async () => null);
    expect(await suggestIndustryNameEn("산업용 센서")).toEqual({ nameEn: null, source: "unavailable" });
    expect(await suggestIndustryNameEn("[시연]")).toEqual({ nameEn: null, source: "unavailable" });
  });
});

describe("POST /api/market-overview/analyses — English name on creation", () => {
  const create = (body: Record<string, unknown>) =>
    nextRequest("/api/market-overview/analyses", {
      method: "POST",
      headers: { cookie: analystCookie },
      body: JSON.stringify({ market_geography: "global", ...body }),
    });
  const rowOf = (nameKo: string) =>
    db.query("SELECT id, name_en FROM md_industry WHERE name_ko = ?").get(nameKo) as { id: string; name_en: string };

  test("a new industry gets the suggested English name and an llm-fill audit row", async () => {
    useDictionaryTranslator();
    const res = await create({ name_ko: "철도 신호 시스템" });
    expect([200, 201, 202]).toContain(res.status);
    const row = rowOf("철도 신호 시스템");
    expect(row.name_en).toBe("Railway signaling system");
    expect(auditRows(NAME_EN_LLM_FILL_ACTION, row.id)).toEqual([
      { target: nameEnAuditTarget(row.id, "Railway signaling system") },
    ]);
  });

  test("an explicit name_en wins and the translator is not called", async () => {
    useDictionaryTranslator();
    const res = await create({ name_ko: "초음파 센서", name_en: "Ultrasonic sensors" });
    expect([200, 201, 202]).toContain(res.status);
    const row = rowOf("초음파 센서");
    expect(row.name_en).toBe("Ultrasonic sensors");
    expect(translatorCalls).toEqual([]);
    expect(auditRows(NAME_EN_SET_ACTION, row.id)).toHaveLength(1);
  });

  test("an invalid explicit name_en is rejected with 400 invalid_name_en and nothing is created", async () => {
    useDictionaryTranslator();
    const res = await create({ name_ko: "거부될 산업", name_en: "한글 영문명" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_name_en");
    expect(db.query("SELECT id FROM md_industry WHERE name_ko = ?").get("거부될 산업")).toBeNull();
  });

  test("when the suggestion is unavailable the Korean name stays as the deterministic fallback", async () => {
    setIndustryNameEnTranslator(async () => {
      throw new Error("no llm");
    });
    const res = await create({ name_ko: "번역 불가 산업" });
    expect([200, 201, 202]).toContain(res.status);
    const row = rowOf("번역 불가 산업");
    expect(row.name_en).toBe("번역 불가 산업");
    expect(auditRows(NAME_EN_LLM_FILL_ACTION, row.id)).toHaveLength(0);
  });
});

describe("PATCH /api/market-overview/industry/:id — name_en", () => {
  test("explicit name_en is stored as given, wins over an accompanying rename, and is audited", async () => {
    useDictionaryTranslator();
    insertIndustry("ne-explicit", "산업용 센서", "산업용 센서");
    const res = await patch("ne-explicit", {
      name_ko: "산업용 센서 솔루션",
      name_en: "  industrial sensor solutions ",
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { name_en: string }; meta: { name_en_source: string } };
    expect(body.data.name_en).toBe("industrial sensor solutions");
    expect(body.meta.name_en_source).toBe("explicit");
    expect(translatorCalls).toEqual([]);
    expect(auditRows(NAME_EN_SET_ACTION, "ne-explicit")).toHaveLength(1);
  });

  test("name_en alone is a valid request; Hangul / empty / non-string → 400 invalid_name_en", async () => {
    useDictionaryTranslator();
    insertIndustry("ne-alone", "철도 신호 시스템", "keep me");
    expect((await patch("ne-alone", { name_en: "Rail signalling" })).status).toBe(200);
    expect(nameEnOf("ne-alone")).toBe("Rail signalling");
    for (const bad of ["철도 신호", "", "   ", 5, "x".repeat(121)]) {
      const res = await patch("ne-alone", { name_en: bad });
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_name_en");
    }
    expect(nameEnOf("ne-alone")).toBe("Rail signalling");
  });

  test("name_en null requests a suggestion from the stored Korean name", async () => {
    useDictionaryTranslator();
    insertIndustry("ne-null", "철도 신호 시스템", "Some human value");
    const res = await patch("ne-null", { name_en: null });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { meta: { name_en_source: string } }).meta.name_en_source).toBe("llm");
    expect(nameEnOf("ne-null")).toBe("Railway signaling system");
    expect(auditRows(NAME_EN_LLM_FILL_ACTION, "ne-null")).toHaveLength(1);
  });

  test("name_en null with an unavailable suggestion leaves the row unchanged (200, source unchanged)", async () => {
    setIndustryNameEnTranslator(async () => null);
    insertIndustry("ne-null-fail", "미지의 산업", "Existing name");
    const res = await patch("ne-null-fail", { name_en: null });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { name_en: string }; meta: { name_en_source: string } };
    expect(body.data.name_en).toBe("Existing name");
    expect(body.meta.name_en_source).toBe("unchanged");
  });

  test("renaming name_ko re-suggests name_en when it equals the old Korean name (the legacy creation copy)", async () => {
    useDictionaryTranslator();
    insertIndustry("ne-copy", "산업용 센서 [시연]", "산업용 센서 [시연]");
    const res = await patch("ne-copy", { name_ko: "산업용 센서" });
    expect(res.status).toBe(200);
    expect(nameKoOf("ne-copy")).toBe("산업용 센서");
    expect(nameEnOf("ne-copy")).toBe("Operational technology (OT) security");
    expect(translatorCalls).toEqual(["산업용 센서"]);
  });

  test("renaming re-suggests when the stored name_en is empty or contains Hangul", async () => {
    useDictionaryTranslator();
    insertIndustry("ne-hangul", "예전 이름", "예전 영문 이름");
    expect((await patch("ne-hangul", { name_ko: "철도 신호 시스템" })).status).toBe(200);
    expect(nameEnOf("ne-hangul")).toBe("Railway signaling system");
  });

  test("a human-set name_en is preserved across a Korean rename", async () => {
    useDictionaryTranslator();
    insertIndustry("ne-human", "산업용 센서", "industrial sensor (house term)");
    const res = await patch("ne-human", { name_ko: "산업용 센서 솔루션" });
    expect(res.status).toBe(200);
    expect(nameKoOf("ne-human")).toBe("산업용 센서 솔루션");
    expect(nameEnOf("ne-human")).toBe("industrial sensor (house term)");
    expect(((await res.json()) as { meta: { name_en_source: string } }).meta.name_en_source).toBe("unchanged");
    expect(translatorCalls).toEqual([]);
  });

  test("a previous automatic suggestion keeps following later renames; a human edit stops it", async () => {
    useDictionaryTranslator();
    insertIndustry("ne-chain", "산업용 센서 [시연]", "산업용 센서 [시연]");
    expect((await patch("ne-chain", { name_ko: "산업용 센서" })).status).toBe(200);
    expect(nameEnOf("ne-chain")).toBe("Operational technology (OT) security");
    expect(lastAutoNameEn(db, "ne-chain")).toBe("Operational technology (OT) security");

    // The stored value is the previous auto suggestion → it follows the next rename.
    expect((await patch("ne-chain", { name_ko: "산업용 센서 솔루션" })).status).toBe(200);
    expect(nameEnOf("ne-chain")).toBe("Operational technology (OT) security solutions");

    // A person overrides it → later renames leave it alone.
    expect((await patch("ne-chain", { name_en: "industrial sensor suite" })).status).toBe(200);
    expect(lastAutoNameEn(db, "ne-chain")).toBeNull();
    expect((await patch("ne-chain", { name_ko: "산업용 센서" })).status).toBe(200);
    expect(nameEnOf("ne-chain")).toBe("industrial sensor suite");
  });

  test("a rename whose suggestion is unavailable keeps the stored name_en and still renames", async () => {
    setIndustryNameEnTranslator(async () => {
      throw new Error("provider down");
    });
    insertIndustry("ne-fallback", "옛 이름", "옛 이름");
    const res = await patch("ne-fallback", { name_ko: "새 이름" });
    expect(res.status).toBe(200);
    expect(nameKoOf("ne-fallback")).toBe("새 이름");
    expect(nameEnOf("ne-fallback")).toBe("옛 이름");
  });

  test("an unchanged name_ko, pin-only and ksic-only patches never touch name_en or call the translator", async () => {
    useDictionaryTranslator();
    insertIndustry("ne-quiet", "철도 신호 시스템", "철도 신호 시스템");
    expect((await patch("ne-quiet", { name_ko: "철도 신호 시스템" })).status).toBe(200);
    expect((await patch("ne-quiet", { pinned: true })).status).toBe(200);
    expect((await patch("ne-quiet", { ksic_code: "26299" })).status).toBe(200);
    expect(nameEnOf("ne-quiet")).toBe("철도 신호 시스템");
    expect(translatorCalls).toEqual([]);
  });

  test("viewer is refused, an empty body is still 400 invalid_request, an unknown industry is 404", async () => {
    useDictionaryTranslator();
    insertIndustry("ne-authz", "철도 신호 시스템", "x");
    expect((await patch("ne-authz", { name_en: "Rail" }, viewerCookie)).status).toBe(403);
    const empty = await patch("ne-authz", {});
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { error: { code: string } }).error.code).toBe("invalid_request");
    expect((await patch("no-such-industry", { name_en: "Rail" })).status).toBe(404);
    expect(nameEnOf("ne-authz")).toBe("x");
  });
});
