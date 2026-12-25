/**
 * Anchor evidence classes and the three-source rule (S1 step 2).
 *
 * Design of record: `docs/designs/2026-12-11-anchor-source-dedup-design.md`
 * (amendment 2026-12-14, §"Amendment — evidence classes and the three-source
 * rule"), ruling `docs/decisions/DEC-20261214-08.md`.
 *
 * The rule in one paragraph: an anchor candidate is either **verified** (the
 * pipeline fetched its citation — the web-grounded extraction pool) or a
 * **recollection** (the model's memory, with or without a URL the pipeline
 * never retrieved). Recollections stay in the payload for transparency but
 * they are not sources: they never enter the consensus median, the consensus
 * mean, the outlier pass, or the count. They render as
 * `모델 기억 — 근거 미확인`. The anchor's strength is stated as the number of
 * **distinct verified identities**, so the same document cited three times is
 * one source, not three.
 *
 * This module is pure (no DB, no network, no LLM) so both the pipeline and the
 * reader surface speak from the same strings and the same normalisation.
 */

import { legacyKoText, prose, type ProseRef, type ProseValue } from "./localization/prose.ts";

/** Evidence class of one anchor candidate (additive on `AnchorSource`). */
export type AnchorEvidenceClass = "verified" | "recollection";

/** A verified anchor needs at least this many distinct identities to be called
 * triangulated. Two is a cross-check that fell short; one is not a cross-check. */
export const MIN_TRIANGULATED_VERIFIED_SOURCES = 3;

/** The mandatory render string for a recollection entry (design amendment
 * 2026-12-14 §2). The model's memory is displayed, never counted. */
export const RECOLLECTION_RENDER = legacyKoText("payload.s1.source_note.recollection.render");

/** The old (<3) two-source-only wording, kept for payloads stored before the
 * `distinctVerified` field existed (legacy fallback only — never written anew). */
export const LEGACY_SINGLE_SOURCE_LABEL = legacyKoText("payload.s1.anchor_evidence.one");

/**
 * Normalised URL identity — the ONLY identity the anchor counts by.
 *
 * Scheme, case, `www.`, query (tracking parameters included), fragment and
 * trailing slash are stripped, so `HTTPS://WWW.Acme.com/r/1/?utm_source=x`,
 * `http://acme.com/r/1` and `https://www.acme.com/r/1/` are one document. A
 * bare domain keeps its single identity (`acme.com` === `acme.com/`) — the
 * same identity the retirement matcher (`normUrl`) uses, so the count never
 * disagrees with the merge.
 *
 * `null` (no identity) for an empty/absent URL: a recollection has no URL
 * identity, and a URL-less entry can never be a verified source.
 */
export function sourceIdentity(url?: string | null): string | null {
  if (typeof url !== "string") return null;
  const identity = url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "");
  return identity === "" ? null : identity;
}

/**
 * Note text for a recollection entry. A URL carried by a recollection is
 * called out explicitly: the pipeline never retrieved it, so it is a claim,
 * not evidence (design amendment §2).
 */
export function recollectionNote(hasUrl: boolean): string {
  return legacyKoText(
    hasUrl ? "payload.s1.source_note.recollection.with_url" : "payload.s1.source_note.recollection.no_quote",
  );
}

/**
 * The four labels of the three-source rule (design amendment §3). Consumers
 * read the count, never the number of rows: 3+ = triangulated, 2 = short of a
 * cross-check, 1 = not a cross-check, 0 = no external source at all.
 */
export function anchorEvidenceRef(distinctVerified: number): ProseRef {
  if (!Number.isFinite(distinctVerified) || distinctVerified <= 0) return prose("payload.s1.anchor_evidence.zero");
  if (distinctVerified === 1) return prose("payload.s1.anchor_evidence.one");
  if (distinctVerified === 2) return prose("payload.s1.anchor_evidence.two");
  return prose("payload.s1.anchor_evidence.many", { count: Math.floor(distinctVerified) });
}

export function anchorEvidenceLabel(distinctVerified: number): string {
  const ref = anchorEvidenceRef(distinctVerified);
  return legacyKoText(ref.code, ref.params);
}

/** Minimal shape the counter reads — a subset of `AnchorSource`. */
export interface AnchorEvidenceCandidate {
  label?: string;
  sourceUrl?: string | null;
  evidenceClass?: AnchorEvidenceClass;
  status?: string;
}

/**
 * Distinct verified identities in a set of sources: recollections are skipped,
 * excluded entries are skipped (they do not support the stored number), and
 * entries without a URL have no identity to count. A repeated identity counts
 * once — this is the "no manufacture" rule: re-citing cannot raise the count.
 */
export function countDistinctVerified(sources: ReadonlyArray<AnchorEvidenceCandidate>): number {
  const identities = new Set<string>();
  for (const source of sources) {
    if (source.status === "excluded") continue;
    if (source.evidenceClass === "recollection") continue;
    const identity = sourceIdentity(source.sourceUrl);
    if (identity !== null) identities.add(identity);
  }
  return identities.size;
}

/**
 * Prompt block for a consumer that quotes the anchor — the S2 entry-market
 * draft. The prompt is a surface of the anchor too (design amendment 2026-12-14
 * §3): it carries the evidence label and marks a recollection row as not a
 * source, so a downstream model cannot read model memory as cited evidence.
 * The Korean text lives here with the other anchor strings so the block has one
 * owner.
 */
export function anchorPromptBlock(
  evidence: string | null,
  sources: ReadonlyArray<{
    label: string;
    estimate: number;
    as_of: string | null;
    url: string | null;
    evidence_class: AnchorEvidenceClass | null;
  }>,
): string[] {
  const rows = sources.map((s) => {
    const stamp = s.as_of ? ` (기준 ${s.as_of})` : "";
    if (s.evidence_class === "recollection") {
      return `- ${s.label}: ${s.estimate}${stamp} — ${RECOLLECTION_RENDER} (출처 아님, 수치의 근거로 쓰지 말 것)`;
    }
    return `- ${s.label}: ${s.estimate}${stamp}${s.url ? ` (${s.url})` : ""}`;
  });
  return ["[S1 앵커 근거]", evidence ?? "근거 강도 미기재", "[앵커 출처]", ...(rows.length > 0 ? rows : ["- 없음"])];
}

/** Minimal shape of an anchor source as stored in a matrix payload. */
export interface AnchorSourceDisplayLike {
  label?: string;
  sourceUrl?: string | null;
  methodology?: ProseValue | null;
}

/**
 * True when an anchor source row is the synthetic `external_reference` entry
 * the pipeline adds for a matching recorded reference (methodology prefix).
 */
export function isSyntheticExternalReferenceSource(source: { methodology?: ProseValue | null }): boolean {
  if (typeof source.methodology === "string") return source.methodology.startsWith("external_reference");
  return (
    typeof source.methodology === "object" &&
    source.methodology !== null &&
    (source.methodology.code === "payload.s1.source_note.external_reference_methodology" ||
      source.methodology.code.startsWith("payload.s1.source_note.external_reference"))
  );
}

/**
 * Read-time display filter for stored anchor source rows (pure — the stored
 * payload is never mutated). A synthetic `external_reference` row that repeats
 * the same document URL (canonical source identity) as another anchor source
 * row is hidden: the same link with a future-year figure is not a second
 * source. Distinct-reference synthetic rows, URL-less rows, and all normal rows
 * (including excluded dedup losers) stay visible.
 */
export function visibleAnchorSources<T extends AnchorSourceDisplayLike>(sources: ReadonlyArray<T>): T[] {
  const identities = sources.map((s) => sourceIdentity(s.sourceUrl));
  return sources.filter((source, i) => {
    if (!isSyntheticExternalReferenceSource(source)) return true;
    const identity = identities[i];
    if (!identity) return true;
    const collidesWithNormal = sources.some(
      (other, j) => j !== i && !isSyntheticExternalReferenceSource(other) && identities[j] === identity,
    );
    if (collidesWithNormal) return false;
    // No normal row shares the URL: keep only the first synthetic row for an
    // identity so two legacy synthetic rows never both disappear or duplicate.
    return !sources.some(
      (other, j) => j < i && isSyntheticExternalReferenceSource(other) && identities[j] === identity,
    );
  });
}

/**
 * Read-time badge filter for `anchor.externalReferenceMatch`: hide the
 * "external reference matches" badge when its URL is the same document as an
 * existing non-synthetic anchor source. A distinct recorded reference keeps
 * its badge (and URL-less matches are left untouched).
 */
export function visibleExternalReferenceMatch<T extends { sourceUrl?: string | null }>(
  match: T | null | undefined,
  sources: ReadonlyArray<AnchorSourceDisplayLike>,
): T | undefined {
  if (!match) return undefined;
  const identity = sourceIdentity(match.sourceUrl);
  if (!identity) return match;
  const duplicatesNormalSource = sources.some(
    (source) => !isSyntheticExternalReferenceSource(source) && sourceIdentity(source.sourceUrl) === identity,
  );
  return duplicatesNormalSource ? undefined : match;
}

/**
 * Label for a STORED anchor. Payloads written after the rule carry
 * `distinctVerified` — those speak from the count alone. Legacy payloads
 * (field absent) never get a fabricated triangulation claim: they show the old
 * two-source-only wording when they were already non-triangulated, and nothing
 * otherwise (design amendment §5).
 */
export function storedAnchorEvidenceRef(
  anchor:
    | {
        distinctVerified?: unknown;
        sources?: ReadonlyArray<AnchorEvidenceCandidate> | null;
      }
    | null
    | undefined,
): ProseRef | null {
  const stored = anchor?.distinctVerified;
  if (typeof stored === "number" && Number.isFinite(stored) && stored >= 0) {
    return anchorEvidenceRef(stored);
  }
  if (!anchor || !Array.isArray(anchor.sources)) return null;
  const consensus = anchor.sources.filter((s) => s.status !== "excluded").length;
  return consensus < 2 ? prose("payload.s1.anchor_evidence.one") : null;
}

export function storedAnchorEvidenceLabel(
  anchor:
    | {
        distinctVerified?: unknown;
        sources?: ReadonlyArray<AnchorEvidenceCandidate> | null;
      }
    | null
    | undefined,
): string | null {
  const ref = storedAnchorEvidenceRef(anchor);
  return ref ? legacyKoText(ref.code, ref.params) : null;
}
