// S2 attractiveness AI draft — marker tokens from the prompt registry render
// as readable chips, not as raw [[needs_verification]] text.
import { describe, expect, test } from "bun:test";

const WEB = "../../app/web-next";
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { AttractivenessProposalPreview } = (await import(`${WEB}/components/AttractivenessReEvaluate.tsx`)) as {
  AttractivenessProposalPreview: unknown;
};

const markerT = (key: string) => (key === "common.markers.needs_verification" ? "검증 필요" : key);
const labels = {
  proposal: "제안",
  noDraft: "초안 없음",
  keyEvidence: "핵심 근거",
  cautions: "주의",
  notice: "제안 안내",
};

describe("AttractivenessProposalPreview marker rendering", () => {
  test("renders [[needs_verification]] as a readable marker chip in draft text, evidence and cautions", () => {
    const html = renderToStaticMarkup(
      createElement(AttractivenessProposalPreview, {
        recommendation: {
          suggested_score: 72,
          rationale_draft: "시장 성장률은 확인됐지만 점유율 가정은 [[needs_verification]]입니다.",
          key_evidence: ["근거 A [[needs_verification]]", "근거 B"],
          cautions: ["추가 확인 필요 [[needs_verification]]"],
        },
        markerT,
        labels,
      }),
    );
    expect(html).toContain("검증 필요");
    expect(html).toContain('data-marker="needs_verification"');
    expect(html).not.toContain("[[needs_verification]]");
    expect(html).toContain("핵심 근거");
    expect(html).toContain("주의");
    expect(html.match(/검증 필요/g)?.length).toBe(3);
  });

  test("keeps ordinary draft text unchanged", () => {
    const html = renderToStaticMarkup(
      createElement(AttractivenessProposalPreview, {
        recommendation: {
          suggested_score: 80,
          rationale_draft: "근거가 확인된 문장입니다.",
          key_evidence: ["근거 A"],
          cautions: [],
        },
        markerT,
        labels,
      }),
    );
    expect(html).toContain("근거가 확인된 문장입니다.");
    expect(html).not.toContain('data-marker="needs_verification"');
    expect(html).not.toContain("검증 필요");
  });
});
