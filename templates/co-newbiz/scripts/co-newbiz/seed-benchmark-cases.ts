// @version 1.0.1
// Seed idempotent example benchmarking cases (benchmark_case, migration
// 0041). Every case is invented: it shows the record shape and is neither a
// valuation input nor evidence. Usage: bun scripts/co-newbiz/seed-benchmark-cases.ts
import { Database } from "bun:sqlite";
import { join } from "node:path";
import { ulid } from "../../db/lib/ulid.ts";

interface CaseSeed {
  title: string;
  industry: string;
  region: string;
  deal_type: "greenfield" | "brownfield" | "license-in" | "jv" | "partnership";
  deal_year: number;
  deal_size_krw_m: number | null;
  summary_ko: string;
  key_metrics_json: string | null;
  source_ref: string;
}

const CASES: CaseSeed[] = [
  {
    title: "가상 A사 바이오 위탁생산 공장 신설",
    industry: "바이오 CDMO",
    region: "한국",
    deal_type: "greenfield",
    deal_year: 2020,
    deal_size_krw_m: 500000,
    summary_ko: "수주 잔고로 수요를 먼저 확보한 뒤 착수하는 그린필드 증설의 가상 사례.",
    key_metrics_json: JSON.stringify({ construction_years: 3, anchor_customer: "가상 고객사" }),
    source_ref: "예시용 가상 사례 (실제 기업·공시 아님)",
  },
  {
    title: "가상 B사·C사 배터리 셀 합작법인",
    industry: "2차전지",
    region: "북미",
    deal_type: "jv",
    deal_year: 2019,
    deal_size_krw_m: 900000,
    summary_ko: "대규모 고정투자의 수요 위험을 장기 공급계약으로 줄이는 JV 구조의 가상 사례.",
    key_metrics_json: JSON.stringify({ ownership: "50:50", plants: 2 }),
    source_ref: "예시용 가상 사례 (실제 기업·공시 아님)",
  },
  {
    title: "가상 D사 부품 사업부 카브아웃 인수",
    industry: "자동차부품",
    region: "한국",
    deal_type: "brownfield",
    deal_year: 2016,
    deal_size_krw_m: 1200,
    summary_ko: "사업부를 떼어 별도 법인으로 세우는 인수의 가상 사례. 재무·조직 분리 실무를 점검한다.",
    key_metrics_json: JSON.stringify({ structure: "carve-out" }),
    source_ref: "예시용 가상 사례 (실제 기업·공시 아님)",
  },
  {
    title: "가상 E사 중공업 사업 인수",
    industry: "에너지·중공업",
    region: "아시아",
    deal_type: "brownfield",
    deal_year: 2014,
    deal_size_krw_m: 300000,
    summary_ko: "인수 뒤 편입 사업의 부실이 구조조정으로 이어진 위험 관리의 가상 사례.",
    key_metrics_json: JSON.stringify({ post_deal: "구조조정" }),
    source_ref: "예시용 가상 사례 (실제 기업·공시 아님)",
  },
  {
    title: "가상 F사 신약 후보 기술이전",
    industry: "바이오",
    region: "글로벌",
    deal_type: "license-in",
    deal_year: 2011,
    deal_size_krw_m: null,
    summary_ko: "계약금·마일스톤·로열티 구조로 지역별 권리를 넘기는 라이선싱의 가상 사례.",
    key_metrics_json: JSON.stringify({ structure: "upfront + milestone + royalty" }),
    source_ref: "예시용 가상 사례 (실제 기업·공시 아님)",
  },
  {
    title: "가상 G사 해외 통합 생산공장 신설",
    industry: "전기차",
    region: "유럽",
    deal_type: "greenfield",
    deal_year: 2019,
    deal_size_krw_m: 1500000,
    summary_ko: "인허가 지연과 환경 규제가 일정에 주는 영향을 점검하는 해외 그린필드의 가상 사례.",
    key_metrics_json: JSON.stringify({ permit_delay: "약 2년" }),
    source_ref: "예시용 가상 사례 (실제 기업·공시 아님)",
  },
  {
    title: "가상 H사 해외 바이오 플랜트 인수",
    industry: "바이오 CDMO",
    region: "북미",
    deal_type: "brownfield",
    deal_year: 2021,
    deal_size_krw_m: 150000,
    summary_ko: "기존 설비를 인수해 가동까지의 시간을 줄이는 브라운필드 확장의 가상 사례.",
    key_metrics_json: JSON.stringify({ rationale: "time-to-market" }),
    source_ref: "예시용 가상 사례 (실제 기업·공시 아님)",
  },
  {
    title: "가상 I사·J사 배터리 공급 협력",
    industry: "2차전지·완성차",
    region: "한국",
    deal_type: "partnership",
    deal_year: 2022,
    deal_size_krw_m: null,
    summary_ko: "합작법인까지 가지 않는 전략적 공급 파트너십의 가상 사례.",
    key_metrics_json: JSON.stringify({ structure: "장기공급계약 + 협의체" }),
    source_ref: "예시용 가상 사례 (실제 기업·공시 아님)",
  },
];

const db = new Database(join(import.meta.dirname, "..", "..", "db", "data", "co-newbiz.sqlite"));
const existing = db.query("SELECT COUNT(*) AS c FROM benchmark_case").get() as { c: number };
if (existing.c > 0) {
  console.log(`benchmark_case already has ${existing.c} rows — skipping (idempotent seed).`);
  process.exit(0);
}
const now = new Date().toISOString();
const insert = db.query(
  `INSERT INTO benchmark_case (id, title, industry, region, deal_type, deal_year, deal_size_krw_m,
                               summary_ko, key_metrics_json, source_ref, created_by, created_at)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
);
for (const c of CASES) {
  insert.run(
    ulid(),
    c.title,
    c.industry,
    c.region,
    c.deal_type,
    c.deal_year,
    c.deal_size_krw_m,
    c.summary_ko,
    c.key_metrics_json,
    c.source_ref,
    "seed:benchmark",
    now,
  );
}
console.log(`Seeded ${CASES.length} benchmark cases.`);
