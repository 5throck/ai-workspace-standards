import { describe, expect, test } from "bun:test";
import { matchChainCandidates } from "../../app/web-next/lib/value-chain-proposals.ts";

describe("chain candidate matching", () => {
  const masters = [
    { id: "short", name_ko: "수처리 운영 산업" },
    { id: "exact", name_ko: "수처리 운영 정비 산업" },
  ];
  test("prefers unique exact matches over earlier partial matches", () => {
    const result = matchChainCandidates(
      [{ name: "수처리 운영 정비 산업", relation: "전방" }],
      masters,
      "self",
      new Map(),
    );
    expect(result.proposals[0]).toMatchObject({
      name: "수처리 운영 정비 산업",
      industry_id: "exact",
      relation: "전방",
    });
  });
  test("keeps duplicate and contradictory matches unresolved", () => {
    const result = matchChainCandidates(
      [
        { name: "수처리 운영 산업", relation: "전방" },
        { name: "수처리 운영", relation: "후방" },
      ],
      masters,
      "self",
      new Map(),
    );
    expect(result.proposals).toHaveLength(0);
    expect(result.unmatchedProposals).toHaveLength(2);
  });
  test("does not choose among ambiguous partial matches", () => {
    const result = matchChainCandidates(
      [{ name: "수처리 운영", relation: "전방" }],
      [
        { id: "a", name_ko: "수처리 운영 설비" },
        { id: "b", name_ko: "수처리 운영 정비" },
      ],
      "self",
      new Map(),
    );
    expect(result.proposals).toHaveLength(0);
    expect(result.unmatchedProposals).toHaveLength(1);
  });
  test("retains active link filtering", () => {
    const result = matchChainCandidates(
      [{ name: "수처리 운영 정비 산업", relation: "전방" }],
      masters,
      "self",
      new Map([["exact", "전방"]]),
    );
    expect(result.proposals).toHaveLength(0);
  });
});

test("an opposing active relation remains visible as conflict", () => {
  const rows = matchChainCandidates(
    [{ name: "Current", relation: "전방" }],
    [{ id: "x", name_ko: "Current" }],
    "self",
    new Map([["x", "후방"]]),
  );
  expect(rows.proposals).toHaveLength(0);
  expect(rows.unmatchedProposals[0].reason).toBe("conflict");
});
test("duplicate exact masters are ambiguous independent of row order", () => {
  const items = [{ name: "동일 산업", relation: "전방" }];
  const masters = [
    { id: "a", name_ko: "동일 산업" },
    { id: "b", name_ko: "동일" },
  ];
  for (const order of [masters, [...masters].reverse()]) {
    const result = matchChainCandidates(items, order, "self", new Map());
    expect(result.proposals).toHaveLength(0);
    expect(result.unmatchedProposals[0].reason).toBe("ambiguous");
  }
});
test("two distinct candidate names mapping to one master remain visible", () => {
  const result = matchChainCandidates(
    [
      { name: "배터리", relation: "전방" },
      { name: "배터리 제조", relation: "후방" },
    ],
    [{ id: "x", name_ko: "배터리 제조" }],
    "self",
    new Map(),
  );
  expect(result.proposals).toHaveLength(0);
  expect(result.unmatchedProposals.map((p) => p.reason)).toEqual(["duplicate", "duplicate"]);
});
