// Geo bridge — the two-layer, per-version vocabulary bridge between the
// country key (ISO 3166-1 alpha-2), the fixed geo-bucket vocabulary, and an
// S1 version's region axis (design 2026-12-14-s1-single-source-pinning
// §6.6 (a), D-15, R-8, F-9).
//
// Layer 1: country (ISO alpha-2) -> GEO_BUCKETS (fixed, authored vocabulary).
// Layer 2: axis code -> covered buckets + relation
//          (exact | contained_in | superset_of | overlap) in AXIS_CODE_COVERAGE.
//
// Resolution is computed against the pinned version's axis codes — it is not
// stored as one global table. Relations:
//   exact        axis == bucket            -> auto-resolves
//   contained_in bucket is inside the axis -> auto-resolves
//   superset_of  axis is narrower than bucket -> refuses (cannot put whole bucket in axis)
//   overlap      partial intersection      -> refuses (`region_overlap_unresolved`)
// Unknown buckets refuse (`unknown_geo_bucket`); missing coverage refuses
// (`axis_coverage_missing`). No guessing.
//
// Pure module: no DB, no I/O, no clock, no randomness.

import { COUNTRY_ISO_CODES, COUNTRY_TAXONOMY_VERSION } from "./country-taxonomy.ts";
import { REGION_TAXONOMY_VERSION } from "./region-taxonomy.ts";

export const GEO_BRIDGE_VERSION = "1.0.0";
export const GEO_BRIDGE_REGISTRY_VERSION = `${COUNTRY_TAXONOMY_VERSION}+${REGION_TAXONOMY_VERSION}+${GEO_BRIDGE_VERSION}`;

export const GEO_BUCKETS = [
  "north_america",
  "latin_america",
  "europe",
  "middle_east",
  "africa",
  "cis",
  "east_asia",
  "south_asia",
  "southeast_asia",
  "oceania",
] as const;

export type GeoBucket = (typeof GEO_BUCKETS)[number];

export type GeoRelation = "exact" | "contained_in" | "superset_of" | "overlap";

export interface CoveredBucket {
  bucket: GeoBucket;
  relation: GeoRelation;
}

export interface AxisCodeCoverage {
  axisCode: string;
  coveredBuckets: CoveredBucket[];
}

export const isGeoBucket = (value: string): value is GeoBucket => (GEO_BUCKETS as readonly string[]).includes(value);

export const GEO_RELATIONS: readonly GeoRelation[] = ["exact", "contained_in", "superset_of", "overlap"];

// ── Layer 1: country -> geo bucket (authored registry) ──────────────────────
// Antarctica (AQ) is deliberately absent: the fixed GEO_BUCKETS vocabulary has
// no antarctic bucket, so resolving it returns `unknown_geo_bucket` rather than
// forcing it into a region it does not belong to.
const COUNTRY_CODES_BY_BUCKET: Readonly<Record<GeoBucket, readonly string[]>> = {
  north_america: ["BM", "CA", "GL", "PM", "US"],
  latin_america: [
    "AG",
    "AI",
    "AR",
    "AW",
    "BB",
    "BL",
    "BO",
    "BQ",
    "BR",
    "BS",
    "BZ",
    "CL",
    "CO",
    "CR",
    "CU",
    "CW",
    "DM",
    "DO",
    "EC",
    "FK",
    "GD",
    "GF",
    "GP",
    "GS",
    "GT",
    "GY",
    "HN",
    "HT",
    "JM",
    "KN",
    "KY",
    "LC",
    "MF",
    "MQ",
    "MS",
    "MX",
    "NI",
    "PA",
    "PE",
    "PR",
    "PY",
    "SR",
    "SV",
    "SX",
    "TC",
    "TT",
    "UY",
    "VC",
    "VE",
    "VG",
    "VI",
  ],
  europe: [
    "AD",
    "AL",
    "AT",
    "AX",
    "BA",
    "BE",
    "BG",
    "BV",
    "CH",
    "CY",
    "CZ",
    "DE",
    "DK",
    "EE",
    "ES",
    "FI",
    "FO",
    "FR",
    "GB",
    "GG",
    "GI",
    "GR",
    "HR",
    "HU",
    "IE",
    "IM",
    "IS",
    "IT",
    "JE",
    "LI",
    "LT",
    "LU",
    "LV",
    "MC",
    "ME",
    "MK",
    "MT",
    "NL",
    "NO",
    "PL",
    "PT",
    "RO",
    "RS",
    "SE",
    "SI",
    "SJ",
    "SK",
    "SM",
    "VA",
  ],
  middle_east: ["AE", "BH", "IL", "IQ", "IR", "JO", "KW", "LB", "OM", "PS", "QA", "SA", "SY", "TR", "YE"],
  africa: [
    "AO",
    "BF",
    "BI",
    "BJ",
    "BW",
    "CD",
    "CF",
    "CG",
    "CI",
    "CM",
    "CV",
    "DJ",
    "DZ",
    "EG",
    "EH",
    "ER",
    "ET",
    "GA",
    "GH",
    "GM",
    "GN",
    "GQ",
    "GW",
    "IO",
    "KE",
    "KM",
    "LR",
    "LS",
    "LY",
    "MA",
    "MG",
    "ML",
    "MR",
    "MU",
    "MW",
    "MZ",
    "NA",
    "NE",
    "NG",
    "RE",
    "RW",
    "SC",
    "SD",
    "SH",
    "SL",
    "SN",
    "SO",
    "SS",
    "ST",
    "SZ",
    "TD",
    "TF",
    "TG",
    "TN",
    "TZ",
    "UG",
    "YT",
    "ZA",
    "ZM",
    "ZW",
  ],
  cis: ["AM", "AZ", "BY", "GE", "KG", "KZ", "MD", "RU", "TJ", "TM", "UA", "UZ"],
  east_asia: ["CN", "HK", "JP", "KP", "KR", "MN", "MO", "TW"],
  south_asia: ["AF", "BD", "BT", "IN", "LK", "MV", "NP", "PK"],
  southeast_asia: ["BN", "ID", "KH", "LA", "MM", "MY", "PH", "SG", "TH", "TL", "VN"],
  oceania: [
    "AS",
    "AU",
    "CC",
    "CK",
    "CX",
    "FJ",
    "FM",
    "GU",
    "HM",
    "KI",
    "MH",
    "MP",
    "NC",
    "NF",
    "NR",
    "NU",
    "NZ",
    "PF",
    "PG",
    "PN",
    "PW",
    "SB",
    "TK",
    "TO",
    "TV",
    "UM",
    "VU",
    "WF",
    "WS",
  ],
};

export const COUNTRY_GEO_BUCKETS: Readonly<Record<string, GeoBucket>> = (() => {
  const out: Record<string, GeoBucket> = {};
  for (const bucket of GEO_BUCKETS) {
    for (const iso2 of COUNTRY_CODES_BY_BUCKET[bucket]) {
      if (out[iso2] && out[iso2] !== bucket) {
        throw new Error(`country ${iso2} assigned to multiple geo buckets`);
      }
      out[iso2] = bucket;
    }
  }
  return out;
})();

// ── Layer 2: axis code -> covered buckets + relation ────────────────────────
// Covers the region-taxonomy codes (six legacy + KR) and the legacy target-
// scope 11 codes so the same two-layer translation works for both.
export const AXIS_CODE_COVERAGE: Readonly<Record<string, AxisCodeCoverage>> = {
  china: { axisCode: "china", coveredBuckets: [{ bucket: "east_asia", relation: "superset_of" }] },
  apac_ex_china: {
    axisCode: "apac_ex_china",
    coveredBuckets: [
      { bucket: "east_asia", relation: "contained_in" },
      { bucket: "southeast_asia", relation: "contained_in" },
      { bucket: "south_asia", relation: "contained_in" },
      { bucket: "oceania", relation: "contained_in" },
    ],
  },
  north_america: {
    axisCode: "north_america",
    coveredBuckets: [{ bucket: "north_america", relation: "exact" }],
  },
  europe: { axisCode: "europe", coveredBuckets: [{ bucket: "europe", relation: "exact" }] },
  mea: {
    axisCode: "mea",
    coveredBuckets: [
      { bucket: "middle_east", relation: "contained_in" },
      { bucket: "africa", relation: "contained_in" },
    ],
  },
  latam_row: { axisCode: "latam_row", coveredBuckets: [{ bucket: "latin_america", relation: "contained_in" }] },
  KR: { axisCode: "KR", coveredBuckets: [{ bucket: "east_asia", relation: "superset_of" }] },

  // Legacy target-scope vocabulary (bridge layer 2 for legacy -> axis).
  kr: { axisCode: "kr", coveredBuckets: [{ bucket: "east_asia", relation: "superset_of" }] },
  we: { axisCode: "we", coveredBuckets: [{ bucket: "europe", relation: "overlap" }] },
  ee: { axisCode: "ee", coveredBuckets: [{ bucket: "europe", relation: "overlap" }] },
  ru: { axisCode: "ru", coveredBuckets: [{ bucket: "cis", relation: "exact" }] },
  na: { axisCode: "na", coveredBuckets: [{ bucket: "north_america", relation: "exact" }] },
  cn: { axisCode: "cn", coveredBuckets: [{ bucket: "east_asia", relation: "superset_of" }] },
  sea: { axisCode: "sea", coveredBuckets: [{ bucket: "southeast_asia", relation: "exact" }] },
  sa: { axisCode: "sa", coveredBuckets: [{ bucket: "latin_america", relation: "overlap" }] },
  af: { axisCode: "af", coveredBuckets: [{ bucket: "africa", relation: "exact" }] },
  me: { axisCode: "me", coveredBuckets: [{ bucket: "middle_east", relation: "exact" }] },
  worldwide: {
    axisCode: "worldwide",
    coveredBuckets: GEO_BUCKETS.map((bucket) => ({ bucket, relation: "exact" as const })),
  },
};

export const LEGACY_TARGET_SCOPE_CODES = [
  "kr",
  "we",
  "ee",
  "ru",
  "na",
  "cn",
  "sea",
  "sa",
  "af",
  "me",
  "worldwide",
] as const;

export type BridgeRefusalReason =
  | "unknown_country"
  | "unknown_legacy_code"
  | "unknown_geo_bucket"
  | "axis_coverage_missing"
  | "region_overlap_unresolved"
  | "axis_superset_only"
  | "axis_not_covered";

export interface BridgeRefusal {
  axisCode?: string;
  reason: BridgeRefusalReason;
}

export interface BridgeMatch {
  axisCode: string;
  relation: "exact" | "contained_in";
}

export interface CountryRegionResolved {
  ok: true;
  isoCode: string;
  geoBucket: GeoBucket;
  axisCode: string;
  axisCodes: string[];
  matches: BridgeMatch[];
  refused: BridgeRefusal[];
  registryVersion: string;
  geoBridgeVersion: string;
}

export interface LegacyScopeResolved {
  ok: true;
  legacyCode: string;
  axisCode: string;
  axisCodes: string[];
  matches: BridgeMatch[];
  aliases: Array<{ from: string; to: string; reason: string }>;
  refused: BridgeRefusal[];
  registryVersion: string;
  geoBridgeVersion: string;
}

export interface BridgeUnresolved {
  ok: false;
  isoCode?: string;
  legacyCode?: string;
  geoBucket?: GeoBucket | null;
  reason: BridgeRefusalReason;
  refused: BridgeRefusal[];
  aliases?: Array<{ from: string; to: string; reason: string }>;
  registryVersion: string;
  geoBridgeVersion: string;
}

export type CountryRegionResolution = CountryRegionResolved | BridgeUnresolved;
export type LegacyScopeResolution = LegacyScopeResolved | BridgeUnresolved;

function pickRefusalReason(refused: readonly BridgeRefusal[]): BridgeRefusalReason {
  for (const reason of ["region_overlap_unresolved", "axis_superset_only", "axis_coverage_missing"] as const) {
    if (refused.some((r) => r.reason === reason)) return reason;
  }
  return "axis_not_covered";
}

const baseFields = () => ({
  registryVersion: GEO_BRIDGE_REGISTRY_VERSION,
  geoBridgeVersion: GEO_BRIDGE_VERSION,
});

/**
 * Resolve one ISO country code against a pinned S1 version's axis codes.
 * Only `exact` and `contained_in` relations auto-resolve. An axis code equal to
 * the country ISO itself (e.g. the domestic `KR` single-region axis) resolves
 * exactly for that country and not for other countries in the same bucket.
 */
export function resolveCountryRegion(iso2: string, axisCodes: readonly string[]): CountryRegionResolution {
  const isoCode = typeof iso2 === "string" ? iso2.trim().toUpperCase() : "";
  if (!isoCode || !COUNTRY_ISO_CODES.has(isoCode)) {
    return { ok: false, isoCode, reason: "unknown_country", refused: [], ...baseFields() };
  }
  const geoBucket = COUNTRY_GEO_BUCKETS[isoCode];
  if (!geoBucket || !isGeoBucket(geoBucket)) {
    return {
      ok: false,
      isoCode,
      geoBucket: null,
      reason: "unknown_geo_bucket",
      refused: [{ reason: "unknown_geo_bucket" }],
      ...baseFields(),
    };
  }
  const codes = Array.isArray(axisCodes) ? axisCodes.filter((c) => typeof c === "string" && c.trim() !== "") : [];
  const matches: BridgeMatch[] = [];
  const refused: BridgeRefusal[] = [];
  for (const axisCode of codes) {
    if (axisCode === isoCode) {
      matches.push({ axisCode, relation: "exact" });
      continue;
    }
    const coverage = AXIS_CODE_COVERAGE[axisCode];
    if (!coverage) {
      refused.push({ axisCode, reason: "axis_coverage_missing" });
      continue;
    }
    const entry = coverage.coveredBuckets.find((c) => c.bucket === geoBucket);
    if (!entry) {
      refused.push({ axisCode, reason: "axis_not_covered" });
      continue;
    }
    if (entry.relation === "exact" || entry.relation === "contained_in") {
      matches.push({ axisCode, relation: entry.relation });
    } else if (entry.relation === "overlap") {
      refused.push({ axisCode, reason: "region_overlap_unresolved" });
    } else {
      refused.push({ axisCode, reason: "axis_superset_only" });
    }
  }
  const uniqueAxisCodes = [...new Set(matches.map((m) => m.axisCode))];
  if (uniqueAxisCodes.length === 0) {
    return {
      ok: false,
      isoCode,
      geoBucket,
      reason: refused.length > 0 ? pickRefusalReason(refused) : "axis_not_covered",
      refused,
      ...baseFields(),
    };
  }
  return {
    ok: true,
    isoCode,
    geoBucket,
    axisCode: uniqueAxisCodes[0],
    axisCodes: uniqueAxisCodes,
    matches: matches.filter((m, i, arr) => arr.findIndex((x) => x.axisCode === m.axisCode) === i),
    refused,
    ...baseFields(),
  };
}

/**
 * Resolve one legacy target-scope region code (kr, we, ee, ru, na, cn, sea, sa,
 * af, me, worldwide) to axis codes using the same two-layer bridge. `kr` emits
 * the explicit `kr -> KR` alias record when the axis carries `KR` (D-19/F-10).
 */
export function resolveLegacyScopeCode(code: string, axisCodes: readonly string[]): LegacyScopeResolution {
  const legacyCode = typeof code === "string" ? code.trim().toLowerCase() : "";
  const legacyCoverage = AXIS_CODE_COVERAGE[legacyCode];
  if (!legacyCode || !(LEGACY_TARGET_SCOPE_CODES as readonly string[]).includes(legacyCode) || !legacyCoverage) {
    return { ok: false, legacyCode, reason: "unknown_legacy_code", refused: [], ...baseFields() };
  }
  const codes = Array.isArray(axisCodes) ? axisCodes.filter((c) => typeof c === "string" && c.trim() !== "") : [];
  const matches: BridgeMatch[] = [];
  const refused: BridgeRefusal[] = [];
  const aliases: Array<{ from: string; to: string; reason: string }> = [];

  // Explicit domestic alias: legacy `kr` is the alias of the KR axis code (D-19).
  if (legacyCode === "kr") {
    const krAxis = codes.find((c) => c === "KR" || c === "kr");
    if (krAxis) {
      matches.push({ axisCode: krAxis, relation: "exact" });
      if (krAxis !== "kr") {
        aliases.push({ from: "kr", to: krAxis, reason: "legacy_target_scope_code" });
      }
      return {
        ok: true,
        legacyCode,
        axisCode: krAxis,
        axisCodes: [krAxis],
        matches,
        aliases,
        refused,
        ...baseFields(),
      };
    }
  }

  const legacyBuckets = [...new Set(legacyCoverage.coveredBuckets.map((c) => c.bucket))];
  for (const axisCode of codes) {
    if (axisCode.toLowerCase() === legacyCode) {
      matches.push({ axisCode, relation: "exact" });
      continue;
    }
    const coverage = AXIS_CODE_COVERAGE[axisCode];
    if (!coverage) {
      refused.push({ axisCode, reason: "axis_coverage_missing" });
      continue;
    }
    const byBucket = new Map(coverage.coveredBuckets.map((c) => [c.bucket, c.relation]));
    let coveredCount = 0;
    let overlap = false;
    let superset = false;
    for (const bucket of legacyBuckets) {
      const rel = byBucket.get(bucket);
      if (rel === "exact" || rel === "contained_in") coveredCount++;
      else if (rel === "overlap") overlap = true;
      else if (rel === "superset_of") superset = true;
    }
    if (coveredCount === legacyBuckets.length) {
      const sameSet =
        coverage.coveredBuckets.length === legacyBuckets.length &&
        legacyBuckets.every((b) => byBucket.get(b) === "exact");
      matches.push({ axisCode, relation: sameSet ? "exact" : "contained_in" });
    } else if (overlap) {
      refused.push({ axisCode, reason: "region_overlap_unresolved" });
    } else if (superset) {
      refused.push({ axisCode, reason: "axis_superset_only" });
    } else {
      refused.push({ axisCode, reason: "axis_not_covered" });
    }
  }
  const uniqueAxisCodes = [...new Set(matches.map((m) => m.axisCode))];
  if (uniqueAxisCodes.length === 0) {
    return {
      ok: false,
      legacyCode,
      reason: refused.length > 0 ? pickRefusalReason(refused) : "axis_not_covered",
      refused,
      aliases,
      ...baseFields(),
    };
  }
  return {
    ok: true,
    legacyCode,
    axisCode: uniqueAxisCodes[0],
    axisCodes: uniqueAxisCodes,
    matches: matches.filter((m, i, arr) => arr.findIndex((x) => x.axisCode === m.axisCode) === i),
    aliases,
    refused,
    ...baseFields(),
  };
}
