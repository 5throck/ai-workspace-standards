/**
 * Anchor evidence classes and the three-source rule (design
 * 2026-12-11-anchor-source-dedup amendment 2026-12-14, DEC-20261214-08).
 *
 * These are the pure-rule assertions: URL identity normalisation, the four
 * labels, the "no manufacture" counter, and the legacy-payload fallback the
 * reader uses when a stored matrix predates `distinctVerified`. The
 * pipeline-level behaviour (recollection excluded from the median and the
 * mean, the stored field matching the UI) is pinned in
 * `market-sizing-web-grounding.test.ts`, where the stubbed LLM/web seams and
 * the scratch SQLite stand.
 */
import { describe, expect, test } from "bun:test";
import {
  MIN_TRIANGULATED_VERIFIED_SOURCES,
  RECOLLECTION_RENDER,
  anchorEvidenceLabel,
  countDistinctVerified,
  recollectionNote,
  sourceIdentity,
  storedAnchorEvidenceLabel,
  type AnchorEvidenceCandidate,
} from "../../app/web-next/lib/anchor-source-evidence.ts";

describe("sourceIdentity — URL identity alone (개정 2026-12-14 §2)", () => {
  test("scheme·case·www·query(tracking)·trailing slash는 같은 정체성이다", () => {
    const variants = [
      "https://www.acme.com/reports/battery-2026",
      "HTTPS://WWW.ACME.COM/reports/battery-2026/",
      "http://acme.com/reports/battery-2026",
      "https://acme.com/reports/battery-2026/?utm_source=newsletter&utm_campaign=q4",
      "https://acme.com/reports/battery-2026#section-2",
    ];
    const identities = new Set(variants.map((u) => sourceIdentity(u)));
    expect(identities.size).toBe(1);
    expect([...identities][0]).toBe("acme.com/reports/battery-2026");
  });

  test("맨 도메인은 한 번만 센다(acme.com === acme.com/)", () => {
    expect(sourceIdentity("https://acme.com")).toBe("acme.com");
    expect(sourceIdentity("https://acme.com/")).toBe("acme.com");
    expect(sourceIdentity("http://www.acme.com")).toBe("acme.com");
  });

  test("서로 다른 문서는 다른 정체성이다 — 숫자 ID는 지우지 않는다", () => {
    expect(sourceIdentity("https://acme.com/r/1")).not.toBe(sourceIdentity("https://acme.com/r/2"));
  });

  test("URL이 없으면 정체성이 없다(null) — 모델 기억은 URL 정체성으로 셀 수 없다", () => {
    expect(sourceIdentity(undefined)).toBeNull();
    expect(sourceIdentity(null)).toBeNull();
    expect(sourceIdentity("")).toBeNull();
    expect(sourceIdentity("   ")).toBeNull();
  });
});

describe("anchorEvidenceLabel — 3소스 규칙의 네 라벨 (개정 2026-12-14 §3)", () => {
  test("0 = 외부 소스 없음, 1 = 실질 단일, 2 = 교차 부족, 3+ = 삼각검증", () => {
    expect(anchorEvidenceLabel(0)).toBe("외부 소스 없음 — 모델 추정");
    expect(anchorEvidenceLabel(1)).toBe("실질 단일 소스 — 교차 아님");
    expect(anchorEvidenceLabel(2)).toBe("실질 2개 소스 — 교차 확인 부족");
    expect(anchorEvidenceLabel(3)).toBe("검증 소스 3개 — 교차 확인");
    expect(anchorEvidenceLabel(7)).toBe("검증 소스 7개 — 교차 확인");
  });

  test("삼각검증 임계는 3이다 — 2는 교차 확인 부족으로 남는다", () => {
    expect(MIN_TRIANGULATED_VERIFIED_SOURCES).toBe(3);
    expect(anchorEvidenceLabel(MIN_TRIANGULATED_VERIFIED_SOURCES - 1)).toContain("교차 확인 부족");
  });
});

describe("countDistinctVerified — 같은 문서를 여러 번 인용해도 1개 (개정 2026-12-14 §4)", () => {
  const verified = (url: string, status = "consensus"): AnchorEvidenceCandidate => ({
    sourceUrl: url,
    evidenceClass: "verified",
    status,
  });
  const recollection = (url?: string, status = "consensus"): AnchorEvidenceCandidate => ({
    sourceUrl: url,
    evidenceClass: "recollection",
    status,
  });

  test("같은 URL이 세 라벨로 세 번 와도 1개다", () => {
    expect(
      countDistinctVerified([
        verified("https://www.acme.com/reports/battery-2026"),
        verified("http://acme.com/reports/battery-2026/"),
        verified("https://acme.com/reports/battery-2026?utm_source=x"),
      ]),
    ).toBe(1);
  });

  test("서로 다른 URL 3개는 3개다", () => {
    expect(
      countDistinctVerified([
        verified("https://acme.com/alpha-report"),
        verified("https://example.org/beta-report"),
        verified("https://example.net/gamma-report"),
      ]),
    ).toBe(3);
  });

  test("모델 기억은 URL이 있어도 세지 않는다(파이프라인이 가져온 적 없는 URL은 주장이다)", () => {
    expect(countDistinctVerified([recollection("https://acme.com/reports/battery-2026")])).toBe(0);
    expect(countDistinctVerified([recollection(), recollection()])).toBe(0);
  });

  test("제외된 항목은 수치를 받치지 않으므로 세지 않는다", () => {
    expect(countDistinctVerified([verified("https://acme.com/alpha-report", "excluded")])).toBe(0);
  });

  test("증거 등급 필드가 없는 옛 항목은 URL이 있으면 검증으로 읽는다(하위 호환)", () => {
    expect(countDistinctVerified([{ sourceUrl: "https://acme.com/alpha-report", status: "consensus" }])).toBe(1);
    expect(countDistinctVerified([{ status: "consensus" }])).toBe(0);
  });
});

describe("storedAnchorEvidenceLabel — 저장된 앵커의 라벨과 옛 페이로드 폴백 (개정 2026-12-14 §5)", () => {
  test("distinctVerified가 있으면 그 수의 라벨을 그대로 쓴다(UI가 인쇄하는 문구)", () => {
    expect(storedAnchorEvidenceLabel({ distinctVerified: 0 })).toBe("외부 소스 없음 — 모델 추정");
    expect(storedAnchorEvidenceLabel({ distinctVerified: 1 })).toBe("실질 단일 소스 — 교차 아님");
    expect(storedAnchorEvidenceLabel({ distinctVerified: 2 })).toBe("실질 2개 소스 — 교차 확인 부족");
    expect(storedAnchorEvidenceLabel({ distinctVerified: 3 })).toBe("검증 소스 3개 — 교차 확인");
  });

  test("필드가 없는 옛 페이로드는 옛 문구로 폴백하고 크래시하지 않는다", () => {
    const legacyNonTriangulated = storedAnchorEvidenceLabel({
      sources: [{ label: "유일 출처", status: "consensus" }],
    });
    expect(legacyNonTriangulated).toBe("실질 단일 소스 — 교차 아님");
    // 옛 페이로드에서 2행 이상이면 삼각검증을 주장하지 않고 아무 라벨도 달지 않는다.
    const legacyMultiRow = storedAnchorEvidenceLabel({
      sources: [
        { label: "갑", status: "consensus" },
        { label: "을", status: "consensus" },
      ],
    });
    expect(legacyMultiRow).toBeNull();
    // 완전히 빈/깨진 페이로드도 null — 읽기 경로는 예외를 던지지 않는다.
    expect(storedAnchorEvidenceLabel(null)).toBeNull();
    expect(storedAnchorEvidenceLabel(undefined)).toBeNull();
    expect(storedAnchorEvidenceLabel({})).toBeNull();
  });
});

describe("recollectionNote — 모델 기억의 렌더 문구", () => {
  test("URL이 없으면 근거 미확인, 있으면 '가져온 적 없음'을 명시한다", () => {
    expect(RECOLLECTION_RENDER).toBe("모델 기억 — 근거 미확인");
    expect(recollectionNote(false)).toContain(RECOLLECTION_RENDER);
    expect(recollectionNote(true)).toContain(RECOLLECTION_RENDER);
    expect(recollectionNote(true)).toContain("파이프라인이 가져온 적 없음");
    expect(recollectionNote(true)).not.toBe(recollectionNote(false));
  });
});
