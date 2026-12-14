// Context-document current-state rule (2026-12-14).
// Pins helpers/context-current-state.ts: the history detector shared by
// validate-templates.ts Check CN-01, audit.ts's fleet project arm, and
// promote-context-section.ts's footer bump. A context document is current-state
// prose — dated implementation logs and numbered wave markers belong in
// memory/YYYY-MM-DD.md or CHANGELOG.md.
import { describe, expect, test } from "bun:test";
import {
  findContextHistoryFindings,
  parseContextVersionFooter,
  bumpContextFooterVersion,
} from "../../scripts/helpers/context-current-state.ts";

const FILE = "templates/common/docs/context.md";

function findings(content: string, file = FILE): string[] {
  return findContextHistoryFindings(content, file);
}

describe("findContextHistoryFindings — current-state violations", () => {
  test("flags a dated implementation log", () => {
    const out = findings("## Delivery\n\n**Implementation status (2026-08-04)**: shipped the parser.\n");
    expect(out.length).toBe(1);
    expect(out[0]).toContain("Implementation status");
    expect(out[0]).toContain("2026-08-04");
  });

  test("flags a numbered wave marker (Wave 5.10)", () => {
    const out = findings("Wave 5.10 delivered the fleet sweep.\n");
    expect(out.length).toBe(1);
    expect(out[0]).toContain("Wave 5.10");
  });

  test("flags a post-Wave marker", () => {
    const out = findings("Post-Wave cleanup: the domain phrase is retired.\n");
    expect(out.length).toBe(1);
    expect(out[0]).toContain("post-Wave");
  });

  test("flags a dated wave marker (YYYY-MM-DD wave)", () => {
    const out = findings("The 2026-12-12 wave closed the remediation series.\n");
    expect(out.length).toBe(1);
    expect(out[0]).toContain("2026-12-12 wave");
  });

  test("flags a legacy footer carrying a previous: chain", () => {
    const footer = '*context.md version: 2.30 — current wording; previous: 2.29 — earlier wording; previous: 2.28 — first wording*';
    const out = findings(`## Body\n\n---\n\n${footer}\n`);
    expect(out.length).toBe(1);
    expect(out[0]).toContain("previous:");
  });

  test("flags a legacy footer carrying a — description", () => {
    const footer = "*co-deck.context.md version: 5.6 — a one-line description of the change*";
    const out = findings(`## Body\n\n---\n\n${footer}\n`, "templates/co-deck/docs/co-deck.context.md");
    expect(out.length).toBe(1);
    expect(out[0]).toContain("— description");
  });

  test("messages name the file and the memory/CHANGELOG fix hint", () => {
    const out = findings("Wave 5 did things.\n");
    expect(out[0]).toContain(FILE);
    expect(out[0]).toContain("memory/YYYY-MM-DD.md");
    expect(out[0]).toContain("CHANGELOG.md");
    expect(out[0].startsWith("[WARN] ")).toBe(true);
  });

  test("line numbers point at the offending line", () => {
    const out = findings("## Clean\n\nsecond line\n\nWave 5 spans line 5\n");
    expect(out[0]).toContain(":5 ");
  });
});

describe("findContextHistoryFindings — current-state prose is not flagged", () => {
  test("does not flag the domain phrase 'wave systems'", () => {
    expect(findings("The platform supports wave systems planning and execution.")).toEqual([]);
  });

  test("does not flag number-free prose containing 'wave'", () => {
    expect(findings("A wave of adoption followed the release, and the team rode it.")).toEqual([]);
  });

  test("does not flag a clean current-state paragraph", () => {
    const clean = [
      "## Delivery",
      "",
      "The delivery pipeline validates templates and scaffolds projects.",
      "Run `bun scripts/audit.ts` before opening a PR.",
    ].join("\n");
    expect(findings(clean)).toEqual([]);
  });

  test("does not flag the new single-line footer", () => {
    expect(findings("## Body\n\n---\n\n*context.md version: 2.31*\n")).toEqual([]);
  });
});

describe("parseContextVersionFooter / bumpContextFooterVersion", () => {
  test("parses the new single-line form", () => {
    const info = parseContextVersionFooter("## Body\n\n---\n\n*context.md version: 2.30*\n");
    expect(info).not.toBeNull();
    expect(info?.fileName).toBe("context.md");
    expect(info?.version).toBe("2.30");
    expect(info?.hasDescription).toBe(false);
    expect(info?.hasPreviousChain).toBe(false);
  });

  test("parses the legacy form and records history markers", () => {
    const info = parseContextVersionFooter("*context.md version: 2.30 — desc; previous: 2.29 — prior*\n");
    expect(info?.version).toBe("2.30");
    expect(info?.hasDescription).toBe(true);
    expect(info?.hasPreviousChain).toBe(true);
  });

  test("bumps the legacy form into the new single-line form", () => {
    const input = `## Body\n\n---\n\n*context.md version: 2.30 — promoted section; previous: 2.29 — older*\n`;
    const bumped = bumpContextFooterVersion(input);
    expect(bumped).not.toBeNull();
    expect(bumped?.from).toBe("2.30");
    expect(bumped?.to).toBe("2.31");
    expect(bumped?.content).toContain("*context.md version: 2.31*");
    expect(bumped?.content).not.toContain("previous:");
    expect(bumped?.content).not.toContain("—");
  });

  test("bumps the new form to the next minor", () => {
    const bumped = bumpContextFooterVersion("## Body\n\n---\n\n*context.md version: 2.30*\n");
    expect(bumped?.from).toBe("2.30");
    expect(bumped?.to).toBe("2.31");
    expect(bumped?.content).toContain("*context.md version: 2.31*");
  });

  test("bumps a variant file footer while preserving the file name", () => {
    const bumped = bumpContextFooterVersion("*co-deck.context.md version: 5.6 — x*\n");
    expect(bumped?.content).toContain("*co-deck.context.md version: 5.7*");
  });

  test("returns null when no footer exists", () => {
    expect(bumpContextFooterVersion("## Body\n\nNo footer here.\n")).toBeNull();
  });
});
