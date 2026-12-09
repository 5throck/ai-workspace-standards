#!/usr/bin/env bun
/**
 * Seed-claim honesty — the pure comparison behind upgrade-project.ts's
 * BASE_SECTION_SEEDED honesty check (ADR-0115 invariant 1, design
 * docs/designs/2026-12-09-delivery-truthfulness-local-patch-and-manifest-coverage-design.md F5).
 *
 * A delivery claim is true on disk, or the run fails. Every section the
 * DOCS_MERGE seeder claimed this run must still exist in the final on-disk file
 * after every content-mutating pass; a claimed-but-absent heading is a
 * false claim and the engine records CONFLICT (ERROR) and exits non-zero.
 *
 * Extracted from the engine (v1.140.0) so the FAIL path is unit-testable
 * without spawning an upgrade fixture — the engine keeps the logging and
 * decision recording, this module owns the comparison only.
 *
 * Heading identity follows the engine's section Identity: the leading `#` run
 * is stripped, inner whitespace collapsed, case-insensitive
 * (lib/managed-block-merge.ts sectionIdentityKey). Only heading lines
 * (`^#{1,6}[ \t]+\S`) of the final content participate, so prose that happens
 * to repeat a section name never satisfies a claim.
 *
 * Layer: L0-only (sole consumer is the L0-only scripts/upgrade-project.ts).
 *
 * @version 1.0.0
 */
import { sectionIdentityKey } from "../lib/managed-block-merge.ts";

export interface SeedClaimExpectation {
  /** Project-relative path the seeder wrote (e.g. `docs/context.md`). */
  rel: string;
  /** The heading line the seeder claimed (e.g. `## Delivery`). */
  heading: string;
}

export interface SeedClaimMismatch {
  rel: string;
  heading: string;
}

/** Heading identity keys present in a file's final content. */
export function finalHeadingKeys(finalText: string): Set<string> {
  return new Set(
    finalText
      .split("\n")
      .filter((line) => /^#{1,6}[ \t]+\S/.test(line))
      .map((line) => sectionIdentityKey(line)),
  );
}

/**
 * Compare claimed seeds against the final on-disk contents.
 *
 * @param expected   every BASE_SECTION_SEEDED (file, heading) expectation
 * @param finalContents  rel → final file text; an absent entry reads as empty
 * @returns one mismatch per claimed heading absent from its file, in claim order
 */
export function verifySeedClaims(
  expected: readonly SeedClaimExpectation[],
  finalContents: ReadonlyMap<string, string>,
): SeedClaimMismatch[] {
  const byRel = new Map<string, string[]>();
  for (const claim of expected) {
    const headings = byRel.get(claim.rel) ?? [];
    headings.push(claim.heading);
    byRel.set(claim.rel, headings);
  }

  const mismatches: SeedClaimMismatch[] = [];
  for (const [rel, headings] of byRel) {
    const present = finalHeadingKeys(finalContents.get(rel) ?? "");
    for (const heading of headings) {
      if (!present.has(sectionIdentityKey(heading))) mismatches.push({ rel, heading });
    }
  }
  return mismatches;
}
