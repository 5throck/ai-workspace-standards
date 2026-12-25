/**
 * 산업 상세 라우트의 파생 민감도가 파이프라인과 **같은 성장률 정의**를 쓰는가
 * (design 2026-12-13-forward-demand-growth-weighted-mean §10 — 후속 통일).
 *
 * 두 표면이 같은 질문("이 산업의 성장률은?")에 다른 답을 내던 상태를 닫는 변경이다.
 * 라우트의 사설 가중 평균은 `weightedMeanCagrOfCells`로 대체됐고, 이 파일은 그 계약을
 * 라우트 수준에서 고정한다:
 *  - 같은 픽스처가 두 경로(라우트 응답 vs 헬퍼)에서 같은 수를 낸다
 *  - 가중치가 0뿐이면 0이 아니라 null(미측정)이다 — 0%라는 거짓 주장을 만들지 않는다
 *  - 축소 세그먼트(음수 CAGR)가 빠지지 않는다(부호 필터 없음)
 *  - 레거시 payload(baseline2026 없음)도 같은 방식으로 미측정으로 떨어진다
 *  - 응답 형상은 그대로다 — `sensitivity` 키는 항상 있고, 미측정이면 null
 */
import { testDataPath } from "../helpers/test-data-path.ts";
import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import { testPassword } from "../helpers/test-password.ts";
import { existsSync, rmSync } from "node:fs";

const TEST_DB_PATH = testDataPath("test-industry-growth-route.sqlite");
process.env.CO_NEWBIZ_DB_PATH = TEST_DB_PATH;

for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);

const { resetDb, getDb } = await import("../../db/client.ts");
const { runMigrations } = await import("../../db/migrate.ts");
resetDb();
runMigrations(TEST_DB_PATH);
const db = getDb(TEST_DB_PATH);

const { nextRequest } = await import("./helpers/next-route-dispatch.ts");
const { createUser, approveUser } = await import("../../db/lib/accounts.ts");
// 두 경로가 같은 정의를 쓰는지 비교하기 위해 헬퍼를 직접 부른다(라우트가 임포트하는
// 바로 그 함수다 — 우연히 같은 값이 나오는 구현도 이 비교를 통과하려면 같은 함수여야 한다).
const { weightedMeanCagrOfCells } = await import("../../app/web-next/lib/market-sizing.ts");

const NOW = new Date().toISOString();

type Row = {
  driver_id: string;
  driver_label: string;
  sensitivity: number | null;
  lag_months: number | null;
  region_code: string | null;
  segment_code: string | null;
  evidence_ref: string | null;
};

let cookie: string;
let seq = 0;

async function login(): Promise<string> {
  const res = await nextRequest("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ userId: "analyst1", password: testPassword("analyst-12345") }),
  });
  const setCookie = res.headers.getSetCookie()[0] ?? "";
  return setCookie.split(";")[0];
}

/** D-9 read guard: fixture payloads carry a verified web primarySource. */
function groundedPayload(payload: unknown): string {
  const obj = payload as { matrix?: Record<string, unknown> };
  if (obj && typeof obj === "object" && obj.matrix && typeof obj.matrix === "object") {
    if (!("primarySource" in obj.matrix)) {
      const anchor = (obj.matrix.anchor as { total?: number } | undefined) ?? {};
      const size = typeof anchor.total === "number" ? anchor.total : 10;
      obj.matrix.primarySource = {
        label: "Verified web source",
        url: "https://example.com/verified",
        origin: "pool",
        raw: { sizeB: size, year: 2026, sourceType: "generic_web" },
        toAnchor2026: { anchorTotal: size, method: "same_year", factor: 1 },
        rankKeys: {
          recordedReference: 1,
          consensusTier: 0,
          periodDistance: 0,
          definitionFit: "unassessable_small_pool",
          publicationTier: 4,
          identityOrder: 0,
        },
      };
    }
  }
  return JSON.stringify(obj);
}

/** 대상 산업(민감도 행 없음) + 완료 분석 버전 payload 하나. */
function insertIndustryWithVersion(nameKo: string, payload?: unknown): string {
  seq += 1;
  const industryId = `ind-target-${seq}`;
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    industryId,
    nameKo,
    nameKo,
    NOW,
  ]);
  if (payload !== undefined) {
    const analysisId = `an-${seq}`;
    db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
      analysisId,
      industryId,
      "completed",
      "test",
      NOW,
    ]);
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [`ver-${seq}`, analysisId, 1, groundedPayload(payload), "test", NOW],
    );
  }
  return industryId;
}

/** 전방 수요 산업 + `전방` 링크 — 라우트의 1) 큐레이션 경로를 태운다. */
function linkDemandIndustry(targetIndustryId: string, nameKo: string, payload?: unknown): string {
  seq += 1;
  const demandId = `ind-demand-${seq}`;
  db.run("INSERT INTO md_industry (id, name_ko, name_en, created_at) VALUES (?,?,?,?)", [
    demandId,
    nameKo,
    nameKo,
    NOW,
  ]);
  if (payload !== undefined) {
    db.run("INSERT INTO market_sizing_analysis (id, industry_id, status, created_by, created_at) VALUES (?,?,?,?,?)", [
      `an-${seq}`,
      demandId,
      "completed",
      "test",
      NOW,
    ]);
    db.run(
      "INSERT INTO market_sizing_version (id, analysis_id, version_no, payload, created_by, created_at) VALUES (?,?,?,?,?,?)",
      [`ver-${seq}`, `an-${seq}`, 1, groundedPayload(payload), "test", NOW],
    );
  }
  db.run(
    "INSERT INTO proxy_link (id, from_industry_id, to_industry_id, hop_type, coefficient, evidence_ref, relation, hop_distance, status) VALUES (?,?,?,?,?,?,?,?,?)",
    [`pl-${seq}`, targetIndustryId, demandId, "engineering", 1.0, "test", "전방", 1, "active"],
  );
  return demandId;
}

async function sensitivitiesOf(industryId: string): Promise<Row[]> {
  const res = await nextRequest(`/api/market-overview/industry/${industryId}`, { headers: { cookie } });
  expect(res.status).toBe(200);
  const body = (await res.json()) as { data: { driver_sensitivities: Row[] } };
  return body.data.driver_sensitivities;
}

/** 라우트가 표시 척도로 옮기는 방식 — CAGR(비율) × 10, 소수 둘째 자리. */
const displayScale = (fraction: number | null): number | null =>
  fraction === null ? null : Math.round(fraction * 10 * 100) / 100;

/** 설계 §3.4 예시 1 — 비대칭 4셀, 마지막 하나가 축소(−4%). */
const ASYMMETRIC_MATRIX = {
  baseline2026: {
    china: { construction: 9.0, mining: 0.5 },
    europe: { other: 0.5, mining: 1.0 },
  },
  cagrBase: {
    china: { construction: 0.04, mining: 0.2 },
    europe: { other: 0.02, mining: -0.04 },
  },
};

beforeAll(async () => {
  await createUser(db, {
    userId: "analyst1",
    role: "analyst",
    password: testPassword("analyst-12345"),
    createdBy: "test",
    now: NOW,
  });
  approveUser(db, { userId: "analyst1", approvedBy: "test", now: NOW });
  db.run("UPDATE app_user SET must_change_password = 0");
  cookie = await login();
});

afterAll(async () => {
  resetDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      for (const s of ["", "-wal", "-shm"]) if (existsSync(TEST_DB_PATH + s)) rmSync(TEST_DB_PATH + s);
      break;
    } catch {
      await Bun.sleep(50);
    }
  }
});

describe("산업 상세 라우트 — 파생 민감도의 성장률 정의", () => {
  test("T1 같은 픽스처가 두 경로에서 같은 수를 낸다 (라우트 = 헬퍼)", async () => {
    const target = insertIndustryWithVersion("대상 산업 A");
    linkDemandIndustry(target, "가중 평균 수요처 산업", { matrix: ASYMMETRIC_MATRIX });
    const rows = await sensitivitiesOf(target);
    expect(rows).toHaveLength(1);
    const row = rows[0];
    // 헬퍼 값(비율)을 라우트의 표시 척도로 옮긴 값과 정확히 같아야 한다.
    const helper = weightedMeanCagrOfCells(ASYMMETRIC_MATRIX);
    expect(row.sensitivity).toBe(displayScale(helper.value));
    // 0.43/11.0 = 0.039090… → 민감도 척도(CAGR × 10) 0.39
    expect(row.sensitivity).toBe(0.39);
    expect(row.driver_id.startsWith("demand-")).toBe(true);
    expect(row.driver_label).toBe("수요산업: 가중 평균 수요처 산업");
  });

  test("T2 축소 세그먼트(음수 CAGR)가 빠지지 않는다 — 부호 필터가 있으면 값이 달라진다", async () => {
    const target = insertIndustryWithVersion("대상 산업 B");
    linkDemandIndustry(target, "축소 세그먼트 수요처", { matrix: ASYMMETRIC_MATRIX });
    const [row] = await sensitivitiesOf(target);
    // 축소 셀을 뺀 양수 전용 가중 평균 = 0.047 (민감도 0.47) — 라우트는 그 값이 아니다.
    expect(row.sensitivity).not.toBe(0.47);
    // 무가중 평균(0.055 → 0.55)도 아니다 — 무게가 값을 움직인다.
    expect(row.sensitivity).not.toBe(0.55);
    expect(row.sensitivity).toBe(0.39);
  });

  test("T3 가중치가 0뿐이면 0%가 아니라 null(미측정)이다", async () => {
    const target = insertIndustryWithVersion("대상 산업 C");
    linkDemandIndustry(target, "기준선 없는 수요처", {
      matrix: {
        baseline2026: { china: { construction: 0 }, europe: { mining: 0 } },
        cagrBase: { china: { construction: 0.04 }, europe: { mining: 0.2 } },
      },
    });
    const [row] = await sensitivitiesOf(target);
    expect(row.sensitivity).toBeNull();
    // 키는 그대로 있다 — 형상이 바뀌지 않았고, null이 "없는 값"이 아니라 "미측정"이다.
    expect(Object.hasOwn(row, "sensitivity")).toBe(true);
  });

  test("T4 레거시 payload(baseline2026 없음)도 같은 방식으로 미측정으로 떨어진다", async () => {
    const target = insertIndustryWithVersion("대상 산업 D");
    linkDemandIndustry(target, "레거시 수요처", { matrix: { cagrBase: { china: { construction: 0.04 } } } });
    const [row] = await sensitivitiesOf(target);
    expect(row.sensitivity).toBeNull();
  });

  test("T5 세그먼트별 파생(자기 매트릭스 폴백)도 같은 헬퍼를 쓴다 — 측정/미측정이 갈린다", async () => {
    // 전방 링크가 없는 산업 → 2) 자기 매트릭스 세그먼트×CAGR 폴백 경로.
    const target = insertIndustryWithVersion("대상 산업 E", {
      matrix: {
        segments: [{ code: "construction", label: "건설" }],
        regions: [{ code: "china", label: "중국", weight: 100, mix: {}, adjustment: "" }],
        baseline2026: { china: { construction: 9.0 } },
        cagrBase: { china: { construction: 0.04 } },
      },
    });
    const rows = await sensitivitiesOf(target);
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row.driver_id).toBe("derived-construction");
    expect(row.segment_code).toBe("construction");
    // 헬퍼로 같은 셀을 계산한 값과 같다.
    const helper = weightedMeanCagrOfCells({
      baseline2026: { china: { construction: 9.0 } },
      cagrBase: { china: { construction: 0.04 } },
    });
    expect(row.sensitivity).toBe(displayScale(helper.value));
    expect(row.sensitivity).toBe(0.4);
  });

  test("T6 레거시 매트릭스(segments 없음)는 종전 축 기본값으로 세그먼트를 내고, 없는 세그먼트는 미측정이다", async () => {
    const target = insertIndustryWithVersion("대상 산업 F", {
      matrix: {
        baseline2026: { china: { construction: 9.0 } },
        cagrBase: { china: { construction: 0.02 } },
      },
    });
    const rows = await sensitivitiesOf(target);
    expect(rows.map((r) => r.segment_code)).toEqual(["construction", "mining", "other"]);
    expect(rows.map((r) => r.driver_label)).toEqual(["수요 규모 (건설)", "수요 규모 (광산)", "수요 규모 (기타)"]);
    expect(rows[0].sensitivity).toBe(0.2);
    // 광산·기타는 그 매트릭스에 셀이 없다 — 0%가 아니라 미측정.
    expect(rows[1].sensitivity).toBeNull();
    expect(rows[2].sensitivity).toBeNull();
  });

  test("T7 완료 버전이 없는 산업은 행을 만들지 않는다 (0%를 만들지 않는다)", async () => {
    const target = insertIndustryWithVersion("대상 산업 G"); // payload 없는 산업 = 완료 분석 없음
    const rows = await sensitivitiesOf(target);
    expect(rows).toEqual([]);
  });

  test("T8 응답 형상이 그대로다 — 일곱 키, 미측정은 null로 명시", async () => {
    const target = insertIndustryWithVersion("대상 산업 H");
    linkDemandIndustry(target, "형상 확인 수요처", { matrix: {} });
    const [row] = await sensitivitiesOf(target);
    expect(Object.keys(row).sort()).toEqual(
      ["driver_id", "driver_label", "evidence_ref", "lag_months", "region_code", "segment_code", "sensitivity"].sort(),
    );
    expect(row.sensitivity).toBeNull();
    expect(row.lag_months).toBe(0);
    expect(row.region_code).toBeNull();
    expect(row.segment_code).toBeNull();
  });
});
