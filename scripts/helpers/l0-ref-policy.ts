/**
 * l0-ref-policy.ts — Shared L0-reference detection and sanitization policy.
 *
 * Single source of truth for the context.md / docs/constitution/ reference
 * pattern consumed by:
 *   - scripts/new-project.ts  §2.5b scaffold sanitizer (text-blanking, not line-drop)
 *   - scripts/audit.ts        L0 Leakage check (occurrence-scoped marker exemption)
 *
 * T-20260912-006: the two checks previously carried private copies of the pattern,
 * and both got the "intentional-duplicate" story wrong in complementary ways:
 * the audit check exempted the WHOLE file when it contained an intentional-duplicate
 * marker anywhere (masking real leaks — e.g. the version footer of
 * templates/common/docs/context.md), while the scaffold sanitizer dropped the
 * WHOLE LINE for any match (deleting the version footer itself, which permanently
 * silenced upgrade-project's docs/context.md version-sync). Both now share this
 * module: audit skips only the marker-annotated line; the sanitizer blanks only
 * the matched text and preserves the line.
 *
 * Side-effect-free module (no top-level execution) so unit tests can import it
 * directly — same convention as helpers/rollback-partial-project.ts.
 *
 * @version 1.3.2
 *
 * v1.3.2 (2026-12-27): blankL0Refs returns unchanged text when it blanked nothing — the
 *         blank-line collapse alone made generated agent mirrors read as project-evolved.
 * v1.2.0 (2026-11-12, U-20261112-005 PR-1): L0_INTERNAL_REF_PATTERN — one shared definition of
 *         L0-internal citations (ADR/DEC/ticket ids, docs/designs|decisions|adr|reports, tickets/,
 *         memory/<date>, plus the CONSTITUTION forms) for the lifecycle-record generator, the
 *         SLR validator check and tests.
 *
 * T-20260912-005: policy self-description comments are exempt from the leak
 * scan. An HTML comment that documents the Non-Propagation rule itself (e.g.
 * CLAUDE.md line 4: "L1/L2 projects must NOT reference context.md — see
 * §7.5 context.md Non-Propagation") is documentation OF the rule, not a
 * violation of it — and the shared scrub (lib/constitution-scrub.ts) now
 * preserves those comments verbatim when propagating, so the leak scan must
 * accept them too or the two checks disagree. The marker list lives here (the
 * L0-reference policy SSOT) and is imported by the scrub.
 */

/** L0 reference pattern: CONSTITUTION.md (literal) or a docs/constitution/ path segment. */
/**
 * v1.3.0 (2026-11-14, spec docs/designs/2026-11-14-consult-output-destination-and-constitution-refs-ruling.md
 *          §5-item4, U-20261113-010): L0_FUNCTIONAL_MARKER + findL0LeakLines skip — a line carrying
 *          "l0-functional:" is a functional L0 reference (root detection, existsSync guards) exempt
 *          from the leak scan; same occurrence-scoped mechanics as intentional-duplicate.
 */
export const L0_REF_PATTERN = /CONSTITUTION\.md|docs[/\\]constitution[/\\]/i;

/** v1.? (2026-11-14, consult-output-destination-and-constitution-refs-ruling §6.1 item 4):
 *  line-scoped exemption marker — a line carrying this marker is a FUNCTIONAL
 *  L0 reference (root detection, existsSync guards) and is exempt from the
 *  leak scan. Same occurrence-scoped mechanics as intentional-duplicate. */
export const L0_FUNCTIONAL_MARKER = "l0-functional:";

/**
 * L0-internal reference pattern (design 2026-11-12-skill-lifecycle-record-delivery-design 4.2):
 * citations that resolve only inside the workspace root — ADR ids, DEC ids, ticket ids,
 * design/decision/adr/report paths, tickets/ and memory/<date> — plus the L0_REF_PATTERN forms.
 */
export const L0_INTERNAL_REF_PATTERN =
  /\bADR-\d+|\bDEC-\d{8}|\b[TU]-\d{8}-\d+|docs[/\\](?:designs|decisions|adr|reports)[/\\]|\btickets[/\\]|\bmemory[/\\]\d|CONSTITUTION\.md|docs[/\\]constitution[/\\]/i;

/** Global-flag twin of {@link L0_REF_PATTERN} for `.replace()` use (never `.test()` — lastIndex trap). */
export const L0_REF_PATTERN_GLOBAL = /CONSTITUTION\.md|docs[/\\]constitution[/\\]/gi;

/** Marker annotation that marks an intentional, locally-maintained duplicate of L0 content. */
export const INTENTIONAL_DUPLICATE_MARKER = "intentional-duplicate";

/**
 * Phrases that identify a policy self-description comment: documentation of the
 * context.md Non-Propagation rule itself. Shared with
 * lib/constitution-scrub.ts, which protects whole HTML-comment blocks carrying
 * these phrases from the scrub transform.
 */
export const POLICY_SELF_DESCRIPTION_MARKERS: readonly string[] = [
  "Non-Propagation",
  "must NOT reference CONSTITUTION.md",
];

/** True when the text is (part of) a policy self-description comment. */
export function isPolicySelfDescription(text: string): boolean {
  return POLICY_SELF_DESCRIPTION_MARKERS.some((m) => text.includes(m));
}

export interface L0LeakLine {
  /** 1-based line number in the original content. */
  lineNo: number;
  /** The offending line, verbatim. */
  line: string;
}

/**
 * Occurrence-scoped L0-leak scan: return every line matching
 * {@link L0_REF_PATTERN}, EXCEPT lines carrying the intentional-duplicate
 * marker annotation (such a line's `source: docs/constitution/...` attribution
 * is the documented, intentional form of the reference) and lines inside a
 * policy self-description comment (documentation of the rule itself —
 * T-20260912-005). A marker elsewhere in the file exempts nothing but its own
 * line.
 */
export function findL0LeakLines(content: string): L0LeakLine[] {
  return content
    .split("\n")
    .map((line, idx) => ({ lineNo: idx + 1, line }))
    .filter(
      ({ line }) =>
        L0_REF_PATTERN.test(line) &&
        !line.includes(INTENTIONAL_DUPLICATE_MARKER) &&
        !isPolicySelfDescription(line) &&
        !line.includes(L0_FUNCTIONAL_MARKER),
    );
}

/**
 * Scaffold sanitizer transform: BLANK the matched L0-reference text instead of
 * dropping the whole line (previous behavior, T-20260912-006). A version footer
 * that merely cites an L0 rule survives as a footer line (still matching the
 * `*context.md version: X.Y — …*` shape that upgrade-project's VERSION_FOOTER_RE
 * needs); only the reference text itself is removed. Line count and line order
 * are always preserved; pre-existing blank-run compaction (3+ newlines → 2) is
 * kept from the previous implementation so normalization behavior is unchanged.
 */
export function blankL0Refs(content: string): string {
  const blanked = content
    .split("\n")
    .map((line) => line.replace(L0_REF_PATTERN_GLOBAL, ""))
    .join("\n");
  // Untouched text stays byte-identical: the upgrader compares rendered bytes.
  return blanked === content ? content : blanked.replace(/\n{3,}/g, "\n\n");
}
