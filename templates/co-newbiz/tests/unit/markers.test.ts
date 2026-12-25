// Marker tokens and catalog values (ADR-0230 / design 2026-12-16-llm-output-
// locale §6.4, §11.2). Tokens OR any catalog value of a marker in any locale
// are accepted; legacy stored Korean keeps working; UI renders marker chips.
import { describe, expect, test } from "bun:test";
import {
  hasMarker,
  isMarkerOnly,
  MARKER_CODES,
  MARKER_TOKENS,
  markerValues,
  renderMarkers,
  renderMarkersPlain,
} from "../../app/web-next/lib/markers.ts";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";

const render = async (node: unknown) => {
  const serverPath = "../../app/web-next/node_modules/react-dom/server.js";
  const { renderToStaticMarkup } = (await import(serverPath)) as {
    renderToStaticMarkup: (el: unknown) => string;
  };
  return renderToStaticMarkup(node as never);
};

describe("marker catalog entries", () => {
  test("ko carries the legacy Korean literal and en carries the English label for every marker", () => {
    const koMarkers = (ko as any).common.markers;
    const enMarkers = (en as any).common.markers;
    expect(Object.keys(koMarkers).sort()).toEqual([...MARKER_CODES].sort());
    expect(koMarkers).toEqual({
      needs_verification: "검증 필요",
      estimate_needs_verification: "추정/검증 필요",
      insufficient_evidence: "근거 부족",
    });
    expect(enMarkers).toEqual({
      needs_verification: "Needs verification",
      estimate_needs_verification: "Estimate — needs verification",
      insufficient_evidence: "Insufficient evidence",
    });
  });
});

describe("hasMarker / isMarkerOnly", () => {
  test("accepts the token and every catalog value in every locale", () => {
    for (const code of MARKER_CODES) {
      const values = markerValues(code);
      expect(values).toContain(MARKER_TOKENS[code]);
      expect(values).toContain((ko as any).common.markers[code]);
      expect(values).toContain((en as any).common.markers[code]);
      for (const value of values) {
        expect(hasMarker(`prefix ${value} suffix`, code)).toBe(true);
        expect(isMarkerOnly(`  ${value}  `, code)).toBe(true);
      }
      expect(hasMarker("nothing here", code)).toBe(false);
      expect(isMarkerOnly("prefix 검증 필요", code)).toBe(false);
    }
  });

  test("composite legacy estimate marker is not mistaken for the plain marker", () => {
    expect(hasMarker("추정/검증 필요", "estimate_needs_verification")).toBe(true);
    expect(isMarkerOnly("추정/검증 필요", "estimate_needs_verification")).toBe(true);
    expect(hasMarker("검증 필요만", "needs_verification")).toBe(true);
  });
});

describe("renderMarkers", () => {
  const labelByKey: Record<string, string> = {
    "common.markers.needs_verification": "Needs verification",
    "common.markers.estimate_needs_verification": "Estimate — needs verification",
    "common.markers.insufficient_evidence": "Insufficient evidence",
  };
  const t = (key: string) => labelByKey[key] ?? key;

  test("renders a marker chip for a token and returns plain text unchanged", async () => {
    const html = await render(renderMarkers("A claim [[needs_verification]] here", t));
    expect(html).toContain('data-marker="needs_verification"');
    expect(html).toContain("Needs verification");
    expect(html).not.toContain("[[needs_verification]]");

    expect(await render(renderMarkers("plain sentence", t))).toBe("plain sentence");
  });

  test("renders legacy Korean marker values through the same catalog chip", async () => {
    const html = await render(renderMarkers("레거시 검증 필요 문장", t));
    expect(html).toContain('data-marker="needs_verification"');
    expect(html).toContain("Needs verification");
  });

  test("renderMarkersPlain returns localized labels as plain strings for attributes and keys", () => {
    const plain = renderMarkersPlain(
      "A [[needs_verification]] / [[estimate_needs_verification]] / [[insufficient_evidence]]",
      t,
    );
    expect(plain).not.toContain("[[");
    expect(plain).toContain(t("common.markers.needs_verification"));
    expect(plain).toContain(t("common.markers.estimate_needs_verification"));
    expect(plain).toContain(t("common.markers.insufficient_evidence"));
    expect(renderMarkersPlain("plain sentence", t)).toBe("plain sentence");
  });
});
