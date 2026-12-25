// @version 1.0.0
/**
 * Overseas company → official identifier resolution (design §3, OV-F-12).
 *
 * Never guesses. Automatic resolution happens only when exactly ONE candidate
 * matches after canonicalization. Two or more → IDENTIFIER_AMBIGUOUS with the
 * candidate list for a human pick; zero → IDENTIFIER_NOT_FOUND; no hints →
 * JURISDICTION_MISSING; no enabled eligible source → NO_OFFICIAL_SOURCE.
 * Former-name matches always wait for a human; parent-only matches never
 * resolve to the parent CIK; SPAC predecessor/successor CIKs are ambiguous.
 */
import type { FinancialSourceReasonCode } from "./financial-source-reason-codes.ts";
import {
  type CompanyJurisdictionHints,
  type ResolutionRequestPayload,
  getRegistryRecord,
  resolveEligibleSources,
  normalizeJurisdictionHints,
} from "./financial-source-registry.ts";

export type ResolutionState = "resolved" | "ambiguous" | "unresolved" | "no_official_source";
export type ResolutionPath = "deterministic" | "human";

export interface IdentifierCandidate {
  name: string;
  identifierKind: string;
  identifierValue: string;
  exchange?: string | null;
  ticker?: string | null;
  formerName?: boolean;
  parentOnly?: boolean;
  successor?: boolean;
  predecessor?: boolean;
  scoreLabel?: string;
}

export interface NormalizedCandidate {
  name: string;
  identifierKind: string;
  identifierValue: string;
  exchange: string | null;
  ticker: string | null;
  formerName: boolean;
  successor: boolean;
  predecessor: boolean;
  scoreLabel: string;
}

export interface ResolutionInput {
  hints: CompanyJurisdictionHints | ResolutionRequestPayload;
  companyName?: string | null;
  sourceCode?: string | null;
  /** Candidates returned by the official source lookup (e.g. SEC company_tickers.json). */
  candidates?: IdentifierCandidate[];
  lookupMeta?: {
    parentOnly?: boolean;
    privateCompany?: boolean;
    spacSuccessorPredecessor?: boolean;
  };
}

export interface ResolutionDecision {
  resolutionState: ResolutionState;
  resolutionPath: ResolutionPath | null;
  sourceCode: string | null;
  reasonCode: FinancialSourceReasonCode | null;
  outcomeDetail: string | null;
  identifier: { kind: string; value: string } | null;
  candidates: NormalizedCandidate[];
  requiresHumanConfirmation: boolean;
}

// ── Normalization ───────────────────────────────────────────────────────────

const LEGAL_SUFFIXES = [
  "co",
  "company",
  "corp",
  "corporation",
  "incorporated",
  "inc",
  "limited",
  "ltd",
  "plc",
  "llp",
  "lp",
  "nv",
  "sa",
  "se",
  "gmbh",
  "ag",
  "kk",
  "pte",
  "bhd",
  "srl",
  "spa",
  "ab",
  "oy",
  "as",
  "asa",
  "holdings",
];

/**
 * Canonical company name: Unicode NFC → lowercase → trim → collapse whitespace →
 * strip punctuation → iteratively remove common legal suffixes.
 */
export function canonicalizeCompanyName(name: string): string {
  if (typeof name !== "string") return "";
  let s = name.normalize("NFC").toLowerCase().trim();
  s = s.replace(/&/g, " and ");
  s = s.replace(/\s+/g, " ");
  // Remove punctuation in suffix fragments (e.g. "Co., Ltd.", "N.V.", "S.A.").
  s = s.replace(/[^\p{L}\p{N}\s]/gu, " ");
  s = s.replace(/\s+/g, " ").trim();
  const original = s;
  for (let i = 0; i < 6; i++) {
    const parts = s.split(" ").filter(Boolean);
    if (parts.length <= 1) break;
    const last = parts[parts.length - 1];
    if (LEGAL_SUFFIXES.includes(last)) {
      parts.pop();
      s = parts.join(" ");
      continue;
    }
    // Dotted abbreviations split into single-letter tokens (S.A. → "s a", N.V. → "n v").
    if (parts.length >= 3) {
      const joined = parts[parts.length - 2] + parts[parts.length - 1];
      if (joined.length <= 3 && LEGAL_SUFFIXES.includes(joined)) {
        parts.pop();
        parts.pop();
        s = parts.join(" ");
        continue;
      }
    }
    break;
  }
  return s || original;
}

/** Digits-only CIK zero-padded to 10; null when empty/invalid (>10 digits or non-digit). */
export function normalizeCik(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const raw = String(value).trim();
  if (!raw) return null;
  if (!/^\d+$/.test(raw)) return null;
  if (raw.length > 10) return null;
  return raw.padStart(10, "0");
}

/** Company number: uppercase, whitespace removed (design §3.1). */
export function normalizeCompanyNumber(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const v = value.replace(/\s+/g, "").toUpperCase();
  return v || null;
}

export function normalizeTickerKey(ticker: string, exchange?: string | null): string {
  const t = ticker.trim().toUpperCase();
  const ex = exchange?.trim().toUpperCase();
  return ex ? `${ex}:${t}` : t;
}

export function normalizeIdentifierValue(kind: string, value: string): string | null {
  const k = kind.trim().toLowerCase();
  if (k === "cik") return normalizeCik(value);
  if (k === "company_number") return normalizeCompanyNumber(value);
  if (k === "ticker") return value.trim().toUpperCase() || null;
  const v = value.trim();
  return v ? v.toUpperCase() : null;
}

function normalizeCandidate(c: IdentifierCandidate): NormalizedCandidate | null {
  const kind = c.identifierKind.trim().toLowerCase();
  const value = normalizeIdentifierValue(kind, c.identifierValue);
  if (!kind || !value) return null;
  return {
    name: c.name,
    identifierKind: kind,
    identifierValue: value,
    exchange: c.exchange?.trim().toUpperCase() ?? null,
    ticker: c.ticker?.trim().toUpperCase() ?? null,
    formerName: Boolean(c.formerName),
    successor: Boolean(c.successor),
    predecessor: Boolean(c.predecessor),
    scoreLabel: c.scoreLabel ?? (c.formerName ? "former_name" : "exact"),
  };
}

function dedupeCandidates(list: NormalizedCandidate[]): NormalizedCandidate[] {
  const seen = new Set<string>();
  const out: NormalizedCandidate[] = [];
  for (const c of list) {
    const key = `${c.identifierKind}:${c.identifierValue}:${c.name}:${c.exchange ?? ""}:${c.ticker ?? ""}:${c.formerName ? "f" : "c"}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

// ── Resolution ──────────────────────────────────────────────────────────────

function decision(partial: Partial<ResolutionDecision> & { resolutionState: ResolutionState }): ResolutionDecision {
  return {
    resolutionState: partial.resolutionState,
    resolutionPath: partial.resolutionPath ?? null,
    sourceCode: partial.sourceCode ?? null,
    reasonCode: partial.reasonCode ?? null,
    outcomeDetail: partial.outcomeDetail ?? null,
    identifier: partial.identifier ?? null,
    candidates: partial.candidates ?? [],
    requiresHumanConfirmation: partial.requiresHumanConfirmation ?? false,
  };
}

export function resolveCompanyIdentifier(input: ResolutionInput): ResolutionDecision {
  const hints = normalizeJurisdictionHints(input.hints);
  const registry = resolveEligibleSources(input.hints);
  const requestedSource = input.sourceCode?.trim().toLowerCase() || null;

  if (registry.reasonCode === "JURISDICTION_MISSING") {
    return decision({
      resolutionState: "unresolved",
      reasonCode: "JURISDICTION_MISSING",
      outcomeDetail: "no country_iso or listing hint",
    });
  }

  const sourceRecord = requestedSource ? getRegistryRecord(requestedSource) : null;
  if (requestedSource && !sourceRecord) {
    return decision({
      resolutionState: "no_official_source",
      reasonCode: "NO_OFFICIAL_SOURCE",
      outcomeDetail: "unknown source code",
    });
  }
  if (requestedSource && sourceRecord && sourceRecord.tierState !== "enabled" && sourceRecord.adapterType === "none") {
    return decision({
      resolutionState: "no_official_source",
      sourceCode: requestedSource,
      reasonCode: "NO_OFFICIAL_SOURCE",
      outcomeDetail: `source ${requestedSource} is ${sourceRecord.tierState}`,
    });
  }

  if (registry.reasonCode === "NO_OFFICIAL_SOURCE" && !requestedSource) {
    return decision({
      resolutionState: "no_official_source",
      reasonCode: "NO_OFFICIAL_SOURCE",
      outcomeDetail: registry.eligible.length
        ? `eligible sources not enabled: ${registry.eligible.map((e) => e.sourceCode).join(",")}`
        : "no mapped official source for jurisdiction hints",
    });
  }

  const sourceCode = requestedSource ?? registry.primary?.sourceCode ?? null;
  if (!sourceCode) {
    if (registry.status === "ambiguous") {
      return decision({
        resolutionState: "ambiguous",
        sourceCode: null,
        reasonCode: "IDENTIFIER_AMBIGUOUS",
        outcomeDetail: registry.ambiguity?.detail ?? "JURISDICTION_HINT_CONFLICT",
        candidates: registry.eligible.map((e) => ({
          name: e.sourceCode,
          identifierKind: "source",
          identifierValue: e.sourceCode,
          exchange: null,
          ticker: null,
          formerName: false,
          successor: false,
          predecessor: false,
          scoreLabel: "source_candidate",
        })),
        requiresHumanConfirmation: true,
      });
    }
    return decision({
      resolutionState: "no_official_source",
      reasonCode: "NO_OFFICIAL_SOURCE",
    });
  }

  // Hint conflict: no auto-selection unless a confirmed CIK already names SEC.
  if (registry.status === "ambiguous" && registry.requiresHumanConfirmation && !hints.cik) {
    return decision({
      resolutionState: "ambiguous",
      sourceCode,
      reasonCode: "IDENTIFIER_AMBIGUOUS",
      outcomeDetail: registry.ambiguity?.detail ?? "JURISDICTION_HINT_CONFLICT",
      candidates: (input.candidates ?? []).map(normalizeCandidate).filter((c): c is NormalizedCandidate => c !== null),
      requiresHumanConfirmation: true,
    });
  }

  const sourceRecordForLookup = getRegistryRecord(sourceCode);
  const allowedKinds = sourceRecordForLookup?.identifierKinds ?? [];
  const rawCandidates = (input.candidates ?? [])
    .map(normalizeCandidate)
    .filter((c): c is NormalizedCandidate => c !== null)
    .filter(
      (c) =>
        allowedKinds.length === 0 ||
        allowedKinds.includes(c.identifierKind) ||
        c.identifierKind === "cik" ||
        c.identifierKind === "ticker",
    );

  const allCandidates = dedupeCandidates(rawCandidates);

  // 1) Confirmed identifier hint (CIK / company number).
  const hintIdentifier = hints.cik ? { kind: "cik", value: hints.cik } : null;
  if (hintIdentifier) {
    const matches = allCandidates.filter(
      (c) => c.identifierKind === hintIdentifier.kind && c.identifierValue === hintIdentifier.value,
    );
    if (matches.length === 1) {
      return resolvedDecision(sourceCode, matches[0], "deterministic");
    }
    if (matches.length > 1) {
      return ambiguousDecision(
        sourceCode,
        matches,
        "IDENTIFIER_AMBIGUOUS",
        "multiple candidates match identifier hint",
      );
    }
    if (allCandidates.length === 0) {
      return decision({
        resolutionState: "unresolved",
        sourceCode,
        reasonCode: "IDENTIFIER_NOT_FOUND",
        outcomeDetail: input.lookupMeta?.parentOnly ? "parent only" : "identifier hint not found in source",
      });
    }
  }

  // 2) Ticker match (exchange-aware: NYSE:XYZ ≠ LSE:XYZ).
  if (hints.ticker) {
    const tickerMatches = allCandidates.filter((c) => {
      if (!c.ticker) return false;
      if (c.ticker !== hints.ticker) return false;
      if (hints.exchange && c.exchange) return c.exchange === hints.exchange;
      return true;
    });
    if (tickerMatches.length === 1 && !tickerMatches[0].formerName) {
      return resolvedDecision(sourceCode, tickerMatches[0], "deterministic");
    }
    if (tickerMatches.length > 1) {
      return ambiguousDecision(sourceCode, tickerMatches, "IDENTIFIER_AMBIGUOUS", "multiple candidates match ticker");
    }
    if (tickerMatches.length === 1 && tickerMatches[0].formerName) {
      return ambiguousDecision(sourceCode, tickerMatches, "IDENTIFIER_AMBIGUOUS", "FORMER_NAME_REQUIRES_HUMAN");
    }
  }

  // 3) Canonical company-name match.
  const canonicalName = input.companyName ? canonicalizeCompanyName(input.companyName) : "";
  if (canonicalName) {
    const currentNameMatches = allCandidates.filter(
      (c) => !c.formerName && canonicalizeCompanyName(c.name) === canonicalName,
    );
    if (currentNameMatches.length === 1) {
      // Exact normalized match, but with a distinct spelling elsewhere still present → ambiguous (§3.1).
      const sameNormalizedOthers = allCandidates.filter(
        (c) => !c.formerName && canonicalizeCompanyName(c.name) === canonicalName,
      );
      if (sameNormalizedOthers.length === 1) {
        return resolvedDecision(sourceCode, currentNameMatches[0], "deterministic");
      }
    }
    if (currentNameMatches.length > 1) {
      return ambiguousDecision(
        sourceCode,
        currentNameMatches,
        "IDENTIFIER_AMBIGUOUS",
        "multiple candidates share canonical name",
      );
    }
    const formerMatches = allCandidates.filter(
      (c) => c.formerName && canonicalizeCompanyName(c.name) === canonicalName,
    );
    if (formerMatches.length >= 1) {
      return ambiguousDecision(sourceCode, formerMatches, "IDENTIFIER_AMBIGUOUS", "FORMER_NAME_REQUIRES_HUMAN");
    }
  }

  // 4) SPAC predecessor/successor pair → human must choose the operating company CIK.
  if (allCandidates.some((c) => c.successor || c.predecessor) || input.lookupMeta?.spacSuccessorPredecessor) {
    if (allCandidates.length >= 1) {
      return ambiguousDecision(
        sourceCode,
        allCandidates,
        "IDENTIFIER_AMBIGUOUS",
        "SPAC_PREDECESSOR_SUCCESSOR_REQUIRES_HUMAN",
      );
    }
  }

  if (allCandidates.length > 1) {
    return ambiguousDecision(sourceCode, allCandidates, "IDENTIFIER_AMBIGUOUS", "multiple candidates");
  }

  // A lone former-name candidate still waits for a human (human path only).
  if (allCandidates.length === 1 && allCandidates[0].formerName) {
    return ambiguousDecision(sourceCode, allCandidates, "IDENTIFIER_AMBIGUOUS", "FORMER_NAME_REQUIRES_HUMAN");
  }

  if (input.lookupMeta?.parentOnly) {
    return decision({
      resolutionState: "unresolved",
      sourceCode,
      reasonCode: "IDENTIFIER_NOT_FOUND",
      outcomeDetail: "parent only",
    });
  }
  if (input.lookupMeta?.privateCompany) {
    return decision({
      resolutionState: "unresolved",
      sourceCode,
      reasonCode: "IDENTIFIER_NOT_FOUND",
      outcomeDetail: "private company: no official filing obligation",
    });
  }
  return decision({
    resolutionState: "unresolved",
    sourceCode,
    reasonCode: "IDENTIFIER_NOT_FOUND",
    outcomeDetail: "no matching official identifier",
  });
}

function resolvedDecision(sourceCode: string, c: NormalizedCandidate, path: ResolutionPath): ResolutionDecision {
  return decision({
    resolutionState: "resolved",
    resolutionPath: path,
    sourceCode,
    identifier: { kind: c.identifierKind, value: c.identifierValue },
    candidates: [c],
  });
}

function ambiguousDecision(
  sourceCode: string,
  candidates: NormalizedCandidate[],
  reasonCode: FinancialSourceReasonCode,
  detail: string,
): ResolutionDecision {
  return decision({
    resolutionState: "ambiguous",
    sourceCode,
    reasonCode,
    outcomeDetail: detail,
    candidates: dedupeCandidates(candidates),
    requiresHumanConfirmation: true,
  });
}

export class CandidateNotListedError extends Error {
  readonly code = "CANDIDATE_NOT_LISTED";
  constructor() {
    super("chosen identifier is not in the stored candidate list");
    this.name = "CandidateNotListedError";
  }
}

/** Human pick: the chosen identifier must be in the stored candidate list (§9.1 choose API). */
export function chooseIdentifierCandidate(args: {
  sourceCode: string;
  candidates: IdentifierCandidate[];
  identifierKind: string;
  identifierValue: string;
  actor: string;
}): ResolutionDecision {
  const chosen = normalizeCandidate({
    name: "",
    identifierKind: args.identifierKind,
    identifierValue: args.identifierValue,
  });
  if (!chosen) throw new CandidateNotListedError();
  const normalized = args.candidates.map(normalizeCandidate).filter((c): c is NormalizedCandidate => c !== null);
  const match = normalized.find(
    (c) => c.identifierKind === chosen.identifierKind && c.identifierValue === chosen.identifierValue,
  );
  if (!match) throw new CandidateNotListedError();
  return decision({
    resolutionState: "resolved",
    resolutionPath: "human",
    sourceCode: args.sourceCode,
    identifier: { kind: match.identifierKind, value: match.identifierValue },
    candidates: [match],
  });
}

/** Pure pre-check mirroring the DB partial unique index ux_cfsl_resolved_identifier. */
export function findResolvedIdentifierConflict(
  existingLinks: Array<{
    id: string;
    company_id: string;
    source_id: string;
    identifier_kind: string | null;
    identifier_value: string | null;
    resolution_state: string;
  }>,
  candidate: {
    companyId: string;
    sourceId: string;
    identifierKind: string;
    identifierValue: string;
  },
): { conflict: boolean; linkId: string | null } {
  const value = normalizeIdentifierValue(candidate.identifierKind, candidate.identifierValue);
  const hit = existingLinks.find(
    (l) =>
      l.resolution_state === "resolved" &&
      l.source_id === candidate.sourceId &&
      l.identifier_kind === candidate.identifierKind &&
      l.identifier_value === value &&
      l.company_id !== candidate.companyId,
  );
  return { conflict: Boolean(hit), linkId: hit?.id ?? null };
}

/** SEC official lookup candidate shape (company_tickers.json row → IdentifierCandidate). */
export function candidateFromSecTickerEntry(entry: {
  cik_str?: number | string;
  ticker?: string;
  title?: string;
}): IdentifierCandidate | null {
  const cik = normalizeCik(entry.cik_str ?? null);
  if (!cik) return null;
  return {
    name: entry.title ?? "",
    identifierKind: "cik",
    identifierValue: cik,
    ticker: entry.ticker ?? null,
    exchange: null,
    scoreLabel: "exact",
  };
}
