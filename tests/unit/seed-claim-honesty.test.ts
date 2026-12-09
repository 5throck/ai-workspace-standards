/**
 * ADR-0115 invariant 1 (F5) regression pin — seed-claim honesty.
 *
 * "A delivery claim is true on disk, or the run fails." upgrade-project.ts's
 * BASE_SECTION_SEEDED honesty check records CONFLICT (ERROR) and exits non-zero
 * when a section the DOCS_MERGE seeder claimed is absent from the final file.
 * The comparison lives in helpers/seed-claim-honesty.ts verifySeedClaims();
 * this suite exercises the FAIL path directly (the upgrade fixture harness
 * cannot deterministically reproduce a claimed-but-absent seed, because the
 * ADR-0115 §4 guard now preserves template-authored sections through
 * commonization).
 *
 * @version 1.0.0
 */
import { describe, test, expect } from "bun:test";
import {
  finalHeadingKeys,
  verifySeedClaims,
  type SeedClaimExpectation,
} from "../../scripts/helpers/seed-claim-honesty.ts";

const claim = (rel: string, heading: string): SeedClaimExpectation => ({ rel, heading });

describe("ADR-0115 F5 — verifySeedClaims", () => {
  test("every claimed section present → no mismatches (the pass path)", () => {
    const expected = [claim("docs/context.md", "## Delivery"), claim("docs/context.md", "### Verifying")];
    const finalContents = new Map([
      [
        "docs/context.md",
        ["# Context", "", "## Delivery", "text", "", "### Verifying", "text"].join("\n"),
      ],
    ]);
    expect(verifySeedClaims(expected, finalContents)).toEqual([]);
  });

  test("a claimed section absent from the final file → one mismatch naming rel + heading", () => {
    const expected = [claim("docs/context.md", "## Delivery"), claim("docs/context.md", "## Removed Later")];
    const finalContents = new Map([["docs/context.md", "# Context\n\n## Delivery\nbody\n"]]);
    expect(verifySeedClaims(expected, finalContents)).toEqual([
      { rel: "docs/context.md", heading: "## Removed Later" },
    ]);
  });

  test("an absent file (empty final content) fails every claim for it", () => {
    const expected = [claim("docs/context.md", "## Delivery")];
    expect(verifySeedClaims(expected, new Map())).toEqual([{ rel: "docs/context.md", heading: "## Delivery" }]);
    expect(verifySeedClaims(expected, new Map([["docs/context.md", ""]]))).toEqual([
      { rel: "docs/context.md", heading: "## Delivery" },
    ]);
  });

  test("multiple files: only the file whose claim was dropped mismatches", () => {
    const expected = [
      claim("docs/context.md", "## Delivery"),
      claim("docs/context.md", "## Architecture"),
      claim("docs/domain.md", "## Domain"),
    ];
    const finalContents = new Map([
      ["docs/context.md", "## Delivery\n\n## Architecture\n"],
      ["docs/domain.md", "# Domain doc\n\nprose only\n"],
    ]);
    expect(verifySeedClaims(expected, finalContents)).toEqual([{ rel: "docs/domain.md", heading: "## Domain" }]);
  });

  test("heading identity: level, case and inner whitespace differences still match", () => {
    const expected = [claim("docs/context.md", "## Delivery   Pipeline")];
    const finalContents = new Map([["docs/context.md", "### delivery pipeline\n"]]);
    expect(verifySeedClaims(expected, finalContents)).toEqual([]);
  });

  test("prose repetition never satisfies a claim — only heading lines count", () => {
    const expected = [claim("docs/context.md", "## Delivery")];
    const finalContents = new Map([["docs/context.md", "# Context\n\nThe Delivery section was removed here.\n"]]);
    expect(verifySeedClaims(expected, finalContents)).toEqual([{ rel: "docs/context.md", heading: "## Delivery" }]);
  });

  test("mismatches follow claim order (deterministic decision-log rows)", () => {
    const expected = [
      claim("docs/context.md", "## B"),
      claim("docs/context.md", "## A"),
      claim("docs/context.md", "## C"),
    ];
    const finalContents = new Map([["docs/context.md", "# Context\n"]]);
    expect(verifySeedClaims(expected, finalContents).map((m) => m.heading)).toEqual(["## B", "## A", "## C"]);
  });

  test("finalHeadingKeys exposes the heading identity keys used by the comparison", () => {
    const keys = finalHeadingKeys("# Title\n## Section One\nprose\n### Sub\n");
    expect([...keys]).toEqual(["title", "section one", "sub"]);
  });
});
