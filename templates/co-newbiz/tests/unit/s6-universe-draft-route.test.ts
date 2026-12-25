// @version 1.0.0
/**
 * S6 universe-criteria draft route — DEC-20261111-05 / design
 * 2026-11-11-s6-universe-viability-criteria §4 + test plan §9.2/§9.3/§9.5.
 *
 * What is locked in, per layer:
 *   §4.1 resolution chain — pinned-first (opportunity.sizing_version_id,
 *     completed-only) → industry FK → name fallback with FK self-exclusion →
 *     honest unset. The verified dev-DB defect shape is replicated: a same-name
 *     industry B (latest completed v2, anchor $38.66B) must never shadow
 *     industry A (v7, anchor $39.88B) while the pin or the FK resolves.
 *   §4.2 payload — segments/regions, chainGrade/chainDirection, qualitative
 *     factors with the sectionConfidence grade, full S3 rows (requiredNote
 *     carried, no 60-char name truncation), fact_industry stage financials or
 *     the honest gap line naming the producing S1 activity.
 *   §4.4 envelope — prompt_version + provenance on non-error envelopes;
 *     viability optional in the parse (honest unset); parse_failed and the
 *     no-grounding/deterministic-fallback envelopes keep their shape.
 *
 * The LLM boundary is mocked at completeOrFallback (committee-suite pattern:
 * spread the pristine module BEFORE mock.module and restore in afterEach), so
 * no network call happens even on a machine with a real provider in .env.
 * Temp DB only.
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { describe, test, expect, beforeAll, afterAll, afterEach, mock } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-s6-universe-draft.sqlite");
const NOW = "2026-11-11T10:00:00Z";

// Never call a real LLM from a unit test — the provider config is forced off
// here even though completeOrFallback itself is mocked below (defense in
// depth; the deterministic-fallback assertions also rely on the honest shape).
const PREV_ENV: Record<string, string | undefined> = {};
function setEnv(key: string, value: string): void {
  PREV_ENV[key] = process.env[key];
  process.env[key] = value;
}
setEnv("CO_NEWBIZ_DB_PATH", TEST_DB_PATH);
setEnv("CO_NEWBIZ_LLM_PROVIDER", "none");

if (existsSync(TEST_DB_PATH)) rmSync(TEST_DB_PATH);
for (const s of ["-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
const dbMod = await import("../../db/client.ts");
const { resetDb, getDb } = dbMod;
type Db = ReturnType<typeof dbMod.getDb>;
const { runMigrations } = await import("../../db/migrate.ts");
const { ulid } = await import("../../db/lib/ulid.ts");

// Snapshot of the pristine llm module BEFORE any mock.module mutates it in
// place (dd-tailor-korean.test.ts pattern) — afterEach restores from it.
const PRISTINE_LLM = { ...(await import("../../app/web-next/lib/llm.ts")) };
const llmResets: Array<() => void> = [];
afterEach(() => {
  for (const r of llmResets.splice(0)) r();
});

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
const { STALE_PIN_FALLBACK_LINE } = await import("../../app/web-next/lib/brownfield-universe.ts");

let db: Db;
let analystCookie = "";
const SHARED_NAME = "수처리 플랜트 핵심 부품·장비 공급 산업";
const idA = ulid(); // the opportunity's industry (FK target)
const idB = ulid(); // the drifted same-name industry (the shadow)
const analysisA = ulid();
const analysisB = ulid();
const vA7 = ulid(); // pin target — anchor $39.88B, grade B
const vB2 = ulid(); // the stale shadow — anchor $38.66B, grade C

/** Rich matrix payload for the §4.2 manifest expansion fixtures. */
function matrixPayload(anchor: number, rich: boolean): string {
  return JSON.stringify({
    matrix: {
      industryLabel: "수처리 부품·장비",
      anchor: { total: anchor },
      primarySource: {
        label: "Verified web source",
        url: "https://example.com/verified",
        origin: "pool",
        raw: { sizeB: anchor, year: 2026, sourceType: "generic_web" },
      },
      competitive: { structure: "과점 — 3사 점유" },
      ...(rich
        ? {
            segments: [
              { code: "SEG1", label: "핵심부품" },
              { code: "SEG2", label: "검사장비" },
              { code: "SEG3", label: "유지보수 서비스" },
            ],
            regions: [
              { code: "KR", label: "한국", weight: 60, mix: {}, adjustment: "" },
              { code: "US", label: "미국", weight: 40, mix: {}, adjustment: "" },
            ],
            chainGrade: { grade: "B", statisticalHops: 2, note: "" },
            chainDirection: {
              position: "midstream",
              note: "",
              relatedIndustries: [{ relation: "상류", name: "특수강 소재" }],
            },
            qualitative: {
              opportunityFactors: ["노후 설비 교체 수요", "수출 인증 수혜"],
              riskFactors: ["규제 지연"],
            },
            sectionConfidence: [{ section: "정성 분석", grade: "B-" }],
          }
        : {}),
    },
  });
}

const REQ = (path: string, init?: RequestInit) => nextRequest(path, init);

/** Install a completeOrFallback mock that captures the messages and returns
 * `reply` as an LLM result (null → deterministic synthesis, the provider-off
 * fallback contract). */
function mockLlm(reply: string | null): { messages: () => unknown[] | null } {
  const state = { messages: null as unknown[] | null };
  const base = { ...PRISTINE_LLM };
  llmResets.push(() => mock.module("../../app/web-next/lib/llm.ts", () => ({ ...base })));
  mock.module("../../app/web-next/lib/llm.ts", () => ({
    ...base,
    completeOrFallback: async (messages: unknown[]) => {
      state.messages = messages;
      if (reply === null) return { source: "synthesis", provider: "deterministic", text: "" } as const;
      return { source: "llm", provider: "mock", text: reply } as const;
    },
  }));
  return { messages: () => state.messages };
}

/** A direction reply citing the pinned-v7 fixture catalog: E1 identity, E2 anchor,
 * E3 competitive structure (rich payloads add more items after them). */
const directionReply = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({
    direction: {
      headline: { text: "수처리 플랜트 부품 공급 기업을 롱리스트로 본다", refs: ["E1"] },
      scope: {
        industry: { text: "수처리 플랜트 부품·장비 업종 기업", refs: ["E1"] },
        region: { text: "국내 기업 중심", refs: [] },
        size: { text: "기준 시장규모 $39.88B 안에서 활동하는 기업", refs: ["E2"] },
      },
      value_chain: { text: "", refs: [] },
      prioritise: [{ type: "과점 시장 내 중견 공급사", why: "과점 구조라 진입 여지를 본다", refs: ["E3"] }],
      exclude: [],
      basis: { text: "기준 규모와 경쟁 구조를 묶은 한 줄 요약", refs: ["E1", "E2", "E3"] },
      ...over,
    },
  });

interface DraftEnvelope {
  source: string;
  provider: string;
  note: string | null;
  criteria: { industry: string; region: string; size: string; viability: string; rationale: string } | null;
  draft?: import("../../app/web-next/lib/universe-direction.ts").UniverseDirectionView | null;
  counts?: { emptied_fields: number; dropped_refs: number; clamped: number };
  manifest: string[];
  prompt_version?: string;
  provenance?: {
    s1: {
      resolution: string;
      version_id: string | null;
      version_no: number | null;
      data_confidence_grade: string | null;
      anchor_total_b: number | null;
    };
    chain_financials: "present" | "absent";
  } | null;
}

async function draft(opp: string): Promise<DraftEnvelope> {
  const res = await REQ(`/api/brownfield/${opp}/universe-criteria-draft`, {
    method: "POST",
    headers: { cookie: analystCookie },
  });
  expect(res.status).toBe(200);
  return (await res.json()).data as DraftEnvelope;
}

beforeAll(async () => {
  resetDb();
  runMigrations(TEST_DB_PATH);
  db = getDb(TEST_DB_PATH);

  const ANALYST = "s6uni-analyst";
  await createUser(db, {
    userId: ANALYST,
    role: "analyst",
    password: testPassword("s6uni-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: ANALYST, approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  const login = await REQ("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: ANALYST, password: testPassword("s6uni-12345") }),
  });
  analystCookie = (login.headers.getSetCookie()[0] ?? "").split(";")[0];

  // Industries: A is the opportunity's industry (its own name text). Industry
  // B — the drifted same-name-text row whose name_ko EQUALS the opportunity's
  // market_scope — is inserted INSIDE the name_fallback test, AFTER its
  // opportunity: migration 0126's trg_opportunity_industry_ins re-derives
  // industry_id on insert when the name uniquely matches, so a production
  // opportunity only stays FK-less with a unique name match when the industry
  // row arrived after it (or the name is ambiguous). Inserting B late is that
  // drift shape, and it makes the name join resolve B v2 ($38.66B) exactly as
  // design §9.2 specifies.
  db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
    idA,
    "35111",
    "수처리 플랜트 부품·장비 산업",
    "NPP parts industry",
    NOW,
  ]);
  db.run(
    "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
    [analysisA, idA, "completed", "test", NOW, NOW],
  );
  db.run(
    "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis) VALUES (?,?,?,?,?,?,?,?,?)",
    [vA7, analysisA, 7, matrixPayload(39.88, false), "test", NOW, "B", 1, "산업 보고서 1건 · 통계 홉 1"],
  );
  // analysisB/vB2 (the shadow's completed v2, anchor $38.66B) are inserted by
  // the name_fallback test together with industry idB — see above.
});

afterAll(async () => {
  resetDb();
  for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
  for (const [k, v] of Object.entries(PREV_ENV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

function insertOpp(over: Record<string, unknown> = {}): string {
  const id = ulid();
  // Explicit null in `over` must STORE null (the resolution-chain fixtures
  // clear the pin/FK), so the defaults below key on `undefined`, not `??`.
  const pick = <T>(key: string, fallback: T): T => (over[key] === undefined ? fallback : (over[key] as T));
  db.run(
    `INSERT INTO opportunity (id, name, market_scope, value_chain_node, market_size_krw_m, growth_rate,
       attractiveness_score, synergy_score, rationale, status, created_by, created_at, industry_id, sizing_version_id, capability_gap_json)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      "S6 유니버스 초안 테스트",
      pick<string | null>("market_scope", SHARED_NAME),
      "시스템 통합",
      5000,
      8.0,
      80,
      70,
      "근거",
      "selected",
      "test",
      NOW,
      pick<string | null>("industry_id", idA),
      pick<string | null>("sizing_version_id", vA7),
      pick<string | null>("capability_gap_json", null),
    ],
  );
  return id;
}

const GAP_ROWS = JSON.stringify({
  rows: [
    {
      id: "r1",
      capability: "정밀 가공",
      source: "manual",
      requiredNote:
        "핵심부품은 공차 ±0.01mm 이상의 정밀 가공과 위생 안전 품질보증 체계를 동시에 갖춘 공급이 필요하다 — 표면처리·검사 설비와 절차 문서가 함께 요구된다.",
      necessity: "essential",
      necessityScopeNote: "",
      held: { status: "none", holders: [], evidence: "" },
      resolution: "build",
      note: "",
      requiredLevel: "양산 수준",
      currentLevel: "",
    },
  ],
});

describe("§4.1 — pinned-first S1 resolution chain", () => {
  test("pinned: the draft quotes $39.88B from industry A v7, provenance.resolution=pinned, manifest carries 고정 버전 v7 · 신뢰도 B", async () => {
    const opp = insertOpp({ capability_gap_json: GAP_ROWS });
    const m = mockLlm(directionReply());
    const data = await draft(opp);
    const userText = String(
      (m.messages() as Array<{ role: string; content: string }>).find((x) => x.role === "user")?.content ?? "",
    );
    expect(userText).toContain("$39.88B");
    expect(data.prompt_version).toBe("s6.universe_criteria_draft@3");
    expect(data.provenance?.s1.resolution).toBe("pinned");
    expect(data.provenance?.s1.version_id).toBe(vA7);
    expect(data.provenance?.s1.version_no).toBe(7);
    expect(data.provenance?.s1.data_confidence_grade).toBe("B");
    expect(data.provenance?.s1.anchor_total_b).toBeCloseTo(39.88);
    const s1Line = data.manifest.find((l) => l.startsWith("S1 시장분석 ("));
    expect(s1Line).toBeDefined();
    expect(s1Line).toContain("고정 버전 v7");
    expect(s1Line).toContain("신뢰도 B");
    // QA condition 2: the discard note is keyed on the STALE pin only — a
    // completed pin resolves and carries no fall-through line.
    expect(data.manifest).not.toContain(STALE_PIN_FALLBACK_LINE);
  });

  test("pin cleared → industry_fk resolves industry A latest (the shadow B may not win while the FK is set)", async () => {
    const opp = insertOpp({ sizing_version_id: null, capability_gap_json: GAP_ROWS });
    const m = mockLlm(directionReply());
    const data = await draft(opp);
    const userText = String(
      (m.messages() as Array<{ role: string; content: string }>).find((x) => x.role === "user")?.content ?? "",
    );
    expect(userText).toContain("$39.88B");
    expect(data.provenance?.s1.resolution).toBe("industry_fk");
    expect(data.provenance?.s1.version_no).toBe(7);
    expect(data.manifest.some((l) => l.includes("산업 연동 v7"))).toBeTrue();
  });

  test("industry FK cleared → name_fallback resolves the same-name industry B v2 ($38.66B) with the 명칭 대체 label", async () => {
    // The opportunity is inserted BEFORE industry B exists (trg_opportunity_
    // industry_ins stays silent — nothing matches the name yet), so its
    // industry_id remains NULL and only the name join can resolve.
    const opp = insertOpp({ sizing_version_id: null, industry_id: null, capability_gap_json: GAP_ROWS });
    db.run("INSERT INTO md_industry (id, ksic_code, name_ko, name_en, created_at) VALUES (?,?,?,?,?)", [
      idB,
      "35112",
      SHARED_NAME,
      "NPP core parts (shadow)",
      NOW,
    ]);
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
      [analysisB, idB, "completed", "test", NOW, NOW],
    );
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at, data_confidence_grade, chain_hops, confidence_basis) VALUES (?,?,?,?,?,?,?,?,?)",
      [vB2, analysisB, 2, matrixPayload(38.66, false), "test", NOW, "C", 2, "근거 없음"],
    );
    mockLlm(directionReply());
    const data = await draft(opp);
    expect(data.provenance?.s1.resolution).toBe("name_fallback");
    expect(data.provenance?.s1.version_no).toBe(2);
    expect(data.provenance?.s1.anchor_total_b).toBeCloseTo(38.66);
    expect(data.manifest.some((l) => l.includes("명칭 대체 v2"))).toBeTrue();
    expect(JSON.stringify(data.manifest)).toContain("$38.66B");
    // QA condition 2: the pin is ABSENT here (not stale) — no discard note.
    expect(data.manifest).not.toContain(STALE_PIN_FALLBACK_LINE);
  });

  test("nothing resolves → honest unset labels, no anchor, and the draft still proceeds on S3 evidence alone", async () => {
    const opp = insertOpp({
      sizing_version_id: null,
      industry_id: null,
      market_scope: null,
      capability_gap_json: GAP_ROWS,
    });
    mockLlm(directionReply());
    const data = await draft(opp);
    expect(data.provenance?.s1.resolution).toBe("unset");
    expect(data.provenance?.s1.version_id).toBeNull();
    expect(data.provenance?.s1.anchor_total_b).toBeNull();
    expect(data.manifest).toContain("S1 시장분석: 없음 (market_scope 미지정)");
    // The draft ran (S3 evidence alone) — NOT the no-grounding hold.
    expect(data.draft).not.toBeNull();
    expect(data.criteria?.viability).toBe("");
    expect(data.note).toBeNull();
  });

  test("unset labels: named-but-unresolved market keeps the plain label (s1UnsetLabel)", async () => {
    const { s1UnsetLabel } = await import("../../app/web-next/lib/brownfield-universe.ts");
    const named = insertOpp({ sizing_version_id: null, industry_id: null, market_scope: "존재하지 않는 산업명" });
    expect(s1UnsetLabel(db, named)).toBe("S1 시장분석: 없음");
    const unnamed = insertOpp({ sizing_version_id: null, industry_id: null, market_scope: null });
    expect(s1UnsetLabel(db, unnamed)).toBe("S1 시장분석: 없음 (market_scope 미지정)");
  });

  test("a pin pointing at a non-completed analysis falls through (completed-only pin)", async () => {
    const analysisDraft = ulid();
    const vDraft = ulid();
    db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
      analysisDraft,
      idA,
      "in_progress",
      "test",
      NOW,
    ]);
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [vDraft, analysisDraft, 8, matrixPayload(1.23, false), "test", NOW],
    );
    const opp = insertOpp({ sizing_version_id: vDraft, capability_gap_json: GAP_ROWS });
    mockLlm(directionReply());
    const data = await draft(opp);
    // Falls through to industry_fk — the stale in-progress pin is not quoted.
    expect(data.provenance?.s1.resolution).toBe("industry_fk");
    expect(data.provenance?.s1.version_no).toBe(7);
    // QA condition 2 (DEC-20261111-05): the stale pin is discarded OPENLY —
    // the manifest states the fall-through so the reviewer re-checks after
    // completing the pinned analysis (design §4.1 step 1, "not silently
    // ignored").
    expect(data.manifest).toContain(STALE_PIN_FALLBACK_LINE);
    // The stale pin's own figure ($1.23B, v8) never leaks into the context.
    expect(JSON.stringify(data.manifest)).not.toContain("$1.23B");
  });
});

describe("§4.2 — input manifest expansion (S1-declared structure + full S3 rows)", () => {
  test("segments, region mix, chain position, qualitative factors with the section grade, and full requiredNote reach the user message", async () => {
    const rich = ulid();
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
      [rich, idA, "completed", "test", NOW, NOW],
    );
    const vRich = ulid();
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at, data_confidence_grade, chain_hops) VALUES (?,?,?,?,?,?,?,?)",
      [vRich, rich, 9, matrixPayload(42.0, true), "test", NOW, "A", 0],
    );
    const longCap = "초정밀 5축 가공과 위생 안전 품질보증(KC) 절차를 함께 갖춘 공급 능력";
    const opp = insertOpp({
      sizing_version_id: vRich,
      capability_gap_json: JSON.stringify({
        rows: [
          {
            id: "r1",
            capability: longCap,
            source: "manual",
            requiredNote:
              "핵심부품은 공차 ±0.01mm 이상의 정밀 가공과 위생 안전 품질보증 체계를 동시에 갖춘 공급이 필요하다 — 표면처리·검사 설비와 절차 문서가 함께 요구된다.",
            necessity: "partial_essential",
            necessityScopeNote: "검사·문서 범위는 필수, 양산 규모는 선택",
            held: { status: "partial", holders: [], evidence: "" },
            resolution: "partner",
            note: "",
            requiredLevel: "양산 수준",
            currentLevel: "",
          },
        ],
      }),
    });
    const m = mockLlm(directionReply());
    const data = await draft(opp);
    const userText = String(
      (m.messages() as Array<{ role: string; content: string }>).find((x) => x.role === "user")?.content ?? "",
    );

    // The user message carries the numbered catalog, not free-form context lines.
    expect(userText).toContain("Segments: 핵심부품 · 검사장비 · 유지보수 서비스");
    expect(userText).toContain("Region mix: KR 60.00% · US 40.00%");
    expect(userText).toContain("Value-chain position: midstream (chain grade B, hops 2)");
    expect(userText).toContain("Opportunity factor: 노후 설비 교체 수요");
    expect(userText).toContain("Opportunity factor: 수출 인증 수혜");
    expect(userText).toContain("Risk factor: 규제 지연");
    expect(userText).toMatch(/\[E\d+\] S1 v9 · Segments: .* · confidence A/);
    // S3 capability: catalog line with the name untruncated and the required level.
    expect(userText).toContain(`S3 required capability: ${longCap} (required)`);
    expect(userText).not.toContain('"viability"');

    // Manifest carries each added block's name (the UI's proposal-artifact line).
    expect(data.manifest.some((l) => l.startsWith("세그먼트:"))).toBeTrue();
    expect(data.manifest.some((l) => l.startsWith("지역 믹스:"))).toBeTrue();
    expect(data.manifest.some((l) => l.startsWith("가치사슬 위치:"))).toBeTrue();
    expect(data.manifest.some((l) => l.startsWith("기회 요인:"))).toBeTrue();
    expect(data.manifest.some((l) => l.startsWith("위험 요인:"))).toBeTrue();
    expect(data.manifest).toContain("S3 필요 역량 (역량 갭 레지스터)");
  });

  test("segment overflow is counted (≤6 shown + 외 N건), capability overflow likewise", async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ code: `S${i}`, label: `세그먼트${i}` }));
    const payload = JSON.stringify({
      matrix: {
        anchor: { total: 10 },
        primarySource: {
          label: "Verified web source",
          url: "https://example.com/verified",
          origin: "pool",
          raw: { sizeB: 10, year: 2026, sourceType: "generic_web" },
        },
        segments: many,
        regions: [],
      },
    });
    const analysis = ulid();
    db.run(
      "INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at, completed_at) VALUES (?,?,?,?,?,?)",
      [analysis, idA, "completed", "test", NOW, NOW],
    );
    const v = ulid();
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [v, analysis, 1, payload, "test", NOW],
    );
    const rows = Array.from({ length: 14 }, (_, i) => ({
      id: `x${i}`,
      capability: `역량${i}`,
      source: "manual",
      requiredNote: "",
      necessity: "essential",
      necessityScopeNote: "",
      held: { status: "none", holders: [], evidence: "" },
      resolution: null,
      note: "",
      requiredLevel: "",
      currentLevel: "",
    }));
    const opp = insertOpp({ sizing_version_id: v, capability_gap_json: JSON.stringify({ rows }) });
    const m = mockLlm(directionReply());
    const data = await draft(opp);
    const userText = String(
      (m.messages() as Array<{ role: string; content: string }>).find((x) => x.role === "user")?.content ?? "",
    );
    expect(userText).toContain("+2 more"); // 8 segments, 6 shown
    // 14 capability rows → the catalog keeps 5; the manifest still counts the overflow.
    expect(userText.match(/S3 required capability:/g)?.length).toBe(5);
    expect(data.manifest.filter((l) => l === "외 2건").length).toBe(1);
    expect(data.manifest.some((l) => l.startsWith("세그먼트:"))).toBeTrue();
  });
});

describe("§4.3 — fact_industry stage financials (honest absence vs present)", () => {
  test("0 rows → the gap line names the producing S1 activity and chain_financials=absent", async () => {
    const opp = insertOpp({ capability_gap_json: GAP_ROWS });
    mockLlm(directionReply());
    const data = await draft(opp);
    const GAP =
      "가치사슬 단계별 재무: 데이터 없음 — S1의 가치사슬 단계 재무 분석(value-chain-stage-financials, ADR-0066)이 산출하면 자동 반영";
    expect(data.manifest).toContain(GAP);
    expect(data.provenance?.chain_financials).toBe("absent");
  });

  test("rows present → per-stage financial lines and chain_financials=present", async () => {
    // Insert periods in chronological order — md_period.id is a ulid, so
    // ORDER BY period_id sorts by insertion order; the 2026 period must be
    // the LAST row for operating_margin for the latest-period rule to pick it.
    const period2025 = ulid();
    db.run(
      "INSERT INTO md_period (id, period_type, start_date, end_date, fiscal_year, created_at) VALUES (?,?,?,?,?,?)",
      [period2025, "year", "2025-01-01", "2025-12-31", 2025, NOW],
    );
    const period2026 = ulid();
    db.run(
      "INSERT INTO md_period (id, period_type, start_date, end_date, fiscal_year, created_at) VALUES (?,?,?,?,?,?)",
      [period2026, "year", "2026-01-01", "2026-12-31", 2026, NOW],
    );
    db.run(
      "INSERT INTO fact_industry (id, industry_id, period_id, metric_key, value, revision_no, created_at) VALUES (?,?,?,?,?,?,?)",
      [ulid(), idA, period2025, "operating_margin", 15.0, 1, NOW],
    );
    db.run(
      "INSERT INTO fact_industry (id, industry_id, period_id, metric_key, value, revision_no, created_at) VALUES (?,?,?,?,?,?,?)",
      [ulid(), idA, period2026, "operating_margin", 18.5, 2, NOW],
    );
    db.run(
      "INSERT INTO fact_industry (id, industry_id, period_id, metric_key, value, revision_no, created_at) VALUES (?,?,?,?,?,?,?)",
      [ulid(), idA, period2026, "gross_margin", 30.0, 1, NOW],
    );
    const opp = insertOpp({ capability_gap_json: GAP_ROWS });
    const m = mockLlm(directionReply());
    const data = await draft(opp);
    const userText = String(
      (m.messages() as Array<{ role: string; content: string }>).find((x) => x.role === "user")?.content ?? "",
    );
    // Latest period per metric survives within the ≤12-row bound.
    expect(userText).toContain("Stage financial: operating_margin=18.5 (2026, rev2)");
    expect(userText).toContain("Stage financial: gross_margin=30 (2026, rev1)");
    expect(userText).not.toContain("15 (2025, rev1)");
    expect(data.provenance?.chain_financials).toBe("present");
  });
});

describe("direction envelope (design 2026-11-17 §5.3)", () => {
  test("LLM draft → envelope carries draft, counts and the criteria projection with empty viability/rationale", async () => {
    const opp = insertOpp({ capability_gap_json: GAP_ROWS });
    mockLlm(directionReply());
    const data = await draft(opp);
    expect(data.source).toBe("llm");
    expect(data.prompt_version).toBe("s6.universe_criteria_draft@3");
    expect(data.provenance?.s1.resolution).toBe("pinned");
    expect(data.draft?.origin).toBe("ai");
    expect(data.draft?.headline.refs).toEqual(["E1"]);
    expect(data.draft?.scope.region.unverified).toBeTrue(); // text with zero refs
    expect(data.draft?.scope.size.refs).toEqual(["E2"]);
    expect(data.draft?.evidence.map((e) => e.id)).toEqual(["E1", "E2", "E3", "E4"]);
    expect(data.draft?.support.segments.map((x) => x.key)).toEqual(["size", "growth", "profitability"]);
    expect(data.counts).toEqual({ emptied_fields: 0, dropped_refs: 0, clamped: 0 });
    expect(data.criteria).toEqual({
      industry: "수처리 플랜트 부품·장비 업종 기업",
      region: "국내 기업 중심",
      size: "기준 시장규모 $39.88B 안에서 활동하는 기업",
      viability: "",
      rationale: "",
    });
  });

  test("a number outside the field's own refs empties that field and is counted", async () => {
    const opp = insertOpp({ capability_gap_json: GAP_ROWS });
    mockLlm(
      directionReply({
        scope: {
          industry: { text: "연 8% 성장 업종", refs: ["E1"] },
          region: { text: "", refs: [] },
          size: { text: "$39.88B 규모", refs: ["E2"] },
        },
      }),
    );
    const data = await draft(opp);
    expect(data.draft?.scope.industry.text).toBe("");
    expect(data.draft?.scope.size.text).toBe("$39.88B 규모");
    expect(data.counts?.emptied_fields).toBe(1);
    expect(data.draft?.checks.untraced_numbers).toEqual([{ field: "scope.industry", token: "8" }]);
  });

  test("response without a usable headline or scope → parse_failed envelope (draft null, provenance carried)", async () => {
    const opp = insertOpp({ capability_gap_json: GAP_ROWS });
    mockLlm(JSON.stringify({ direction: { basis: { text: "요약", refs: ["E1"] } } }));
    const data = await draft(opp);
    expect(data.source).toBe("llm");
    expect(data.criteria).toBeNull();
    expect(data.draft).toBeNull();
    expect(data.note).toContain("해석하지 못했습니다");
    expect(data.prompt_version).toBe("s6.universe_criteria_draft@3");
    expect(data.provenance?.s1.resolution).toBe("pinned");
  });

  test("a legacy criteria-shaped reply no longer parses", async () => {
    const opp = insertOpp({ capability_gap_json: GAP_ROWS });
    mockLlm(
      JSON.stringify({ criteria: { industry: "산업", region: "지역", size: "규모", viability: "v", rationale: "r" } }),
    );
    const data = await draft(opp);
    expect(data.draft).toBeNull();
    expect(data.criteria).toBeNull();
  });

  test("deterministic fallback: draft.origin deterministic, support line + evidence only, direction fields empty", async () => {
    const opp = insertOpp({ capability_gap_json: GAP_ROWS });
    mockLlm(null);
    const data = await draft(opp);
    expect(data.source).toBe("synthesis");
    expect(data.provider).toBe("deterministic");
    expect(data.criteria).toBeNull();
    expect(data.note).toContain("LLM 호출 실패");
    expect(data.prompt_version).toBe("s6.universe_criteria_draft@3");
    expect(data.provenance?.s1.resolution).toBe("pinned");
    expect(data.draft?.origin).toBe("deterministic");
    expect(data.draft?.headline.text).toBe("");
    expect(data.draft?.prioritise).toEqual([]);
    expect(data.draft?.support.segments.find((x) => x.key === "size")?.value).toBe("$39.88B (2026)");
    expect(data.draft?.support.segments.find((x) => x.key === "growth")?.kind).toBe("unrecorded");
    // Earlier tests recorded fact_industry rows for industry A, so profitability is the stage item here.
    expect(data.draft?.support.segments.find((x) => x.key === "profitability")?.kind).toBe("stage_financial");
  });

  test("no-grounding envelope keeps provenance null and the S1·S3 note", async () => {
    const opp = insertOpp({
      sizing_version_id: null,
      industry_id: null,
      market_scope: null,
      capability_gap_json: null,
    });
    mockLlm(directionReply());
    const data = await draft(opp);
    expect(data.source).toBe("synthesis");
    expect(data.criteria).toBeNull();
    expect(data.draft).toBeNull();
    expect(data.note).toContain("S1 시장분석·S3 필요 역량");
    expect(data.provenance).toBeNull();
    expect(data.prompt_version).toBe("s6.universe_criteria_draft@3");
  });
});
