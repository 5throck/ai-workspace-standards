// ADR-0179 slice 1 — structured target scope (target_scope_json) on the
// promoting opportunity. A person (analyst+) records WHICH scope the deal
// addresses: regions, optional ISO alpha-2 countries, free segment tags, and
// the anchor unit basis. Slice 1 only stores and displays it — comparison
// against the market anchor is slice 2. Invalid input is a 400, never silently
// dropped.
//
// Design 2026-12-14-s1-single-source-pinning §6.6 (a)/(c), D-P13, R-4/R-16:
// the S1 adopted region axis is the canonical vocabulary for S2; the allowed
// region set is ALWAYS (S1 axis ∪ legacy 11 codes). The legacy 11 codes are
// accepted forever for backward compatibility, so an empty/unreadable axis
// naturally leaves only the 11 codes. Every validation path (PUT route,
// parseTargetScopeJson, normalizeTargetScopeInput, validateTargetScopeInput,
// write/readTargetScope, resolveTargetScopeForAxis, FK reader) shares the one
// validator below.
import { LEGACY_TARGET_SCOPE_CODES, resolveCountryRegion, resolveLegacyScopeCode } from "./geo-bridge.ts";
import { isKnownCountryIso2 } from "./country-taxonomy.ts";
import { catalogText } from "./localization/prose.ts";

export const TARGET_SCOPE_REGIONS = ["kr", "we", "ee", "ru", "na", "cn", "sea", "sa", "af", "me", "worldwide"] as const;
export type TargetScopeRegion = (typeof TARGET_SCOPE_REGIONS)[number];

/** Home market constant (D-18) — domestic means Korea (KR) only. */
export const HOME_MARKET_ISO = "KR";

export const TARGET_SCOPE_UNIT_BASES = ["krw_m_year", "units_year", "usd_m_year"] as const;
export type TargetScopeUnitBasis = (typeof TARGET_SCOPE_UNIT_BASES)[number];

export const TARGET_SCOPE_UNIT_BASIS_LABEL: Record<TargetScopeUnitBasis, string> = {
  krw_m_year: catalogText("ko", "components.targetScope.unitBasis.krw_m_year"),
  units_year: catalogText("ko", "components.targetScope.unitBasis.units_year"),
  usd_m_year: catalogText("ko", "components.targetScope.unitBasis.usd_m_year"),
};

/** ADR-0181 amendment (2026-10-18, decider feedback): the anchor unit may
 *  carry a SCALE — third-party market reports quote sizes in USD billions,
 *  so `usd_b_year` (십억 달러/년) and friends are valid declarations. The
 *  known-enum list stays for the common picker options; any
 *  `<ccy>_[mb]_year` pattern is accepted. */
export const UNIT_BASIS_PATTERN = /^(krw_m_year|units_year|[a-z]{3}_[mb]_year)$/;

export function isKnownUnitBasis(v: string): boolean {
  return (TARGET_SCOPE_UNIT_BASES as readonly string[]).includes(v) || /^[a-z]{3}_[mb]_year$/.test(v);
}

/** Label for any declared unit basis, including the multi-currency/scale
 *  patterns (fallback = the raw declaration). */
export function unitBasisLabel(v: string | null | undefined, locale = "ko"): string {
  if (!v) return catalogText(locale, "components.targetScope.unitUndeclared");
  if ((TARGET_SCOPE_UNIT_BASES as readonly string[]).includes(v)) {
    return catalogText(locale, `components.targetScope.unitBasis.${v}`);
  }
  const m = v.match(/^([a-z]{3})_([mb])_year$/);
  if (m) {
    const ccy = m[1].toUpperCase();
    const scale = catalogText(locale, `components.targetScope.${m[2] === "b" ? "unitBasisScaleB" : "unitBasisScaleM"}`);
    return catalogText(locale, "components.targetScope.unitBasisGeneric", { scale, ccy });
  }
  return v;
}

/** Slice 4 (design §5.2, OD-3): caption shown next to unit_basis once it
 *  renders as DATA inside the linked-S1 reference strip. The strip shows the
 *  value the PUT body carries — it must never read as an absolute input. */
export const SCOPE_UNIT_BASIS_CAPTION = catalogText("ko", "components.targetScope.scopeCaption");

/** ADR-0181 amendment (2026-10-18): resolve the anchor's DECLARED unit — the
 *  person-saved scope wins, then the LINKED version's declared unit_basis.
 *  UNDECLARED yields NULL (not a krw default): an unknown unit can never be
 *  labelled as 백만원/년 or converted — the surfaces show an honest
 *  `앵커 단위 미선언` warning and the 원화 개산 stays disabled until a person
 *  declares the unit. */
export function resolveUnitBasis(saved: string | null | undefined, linked: string | null | undefined): string | null {
  for (const v of [saved, linked]) {
    if (typeof v === "string" && UNIT_BASIS_PATTERN.test(v)) return v;
  }
  return null;
}

export interface TargetScope {
  /** Canonical region vocabulary: linked S1 axis codes ∪ legacy 11 codes.
   *  `worldwide` stays mutually exclusive with everything else. */
  regions: string[];
  /** Optional ISO 3166-1 alpha-2 countries (uppercase). A separate namespace
   *  from region codes; always returned on normalized reads (may be []). */
  countries?: string[];
  segments: string[];
  unit_basis: TargetScopeUnitBasis;
  set_by: string;
  set_at: string;
}

export interface TargetScopeCountryInfo {
  /** ISO alpha-2 codes that have stored country rows for the linked version. */
  backed: ReadonlySet<string> | readonly string[];
  /** Optional explicit stored country -> S1 axis mapping (when published). */
  s1RegionByIso?: Readonly<Record<string, string>>;
}

export interface TargetScopeValidationContext {
  /** Linked S1 version's region axis codes (null/empty = no readable axis). */
  axisCodes?: readonly string[] | null;
  /** Write-gate segment axis (PUT route). Null/empty = no segment gate. */
  segmentAxis?: { codes: readonly string[] } | null;
  pinnedVersionNo?: number | null;
  countryInfo?: TargetScopeCountryInfo | null;
  /** "domestic" restricts the scope to the linked KR single axis only. */
  marketGeography?: "domestic" | "global" | null;
  /** Read-mode: preserve unknown stored codes instead of rejecting them. */
  readMode?: boolean;
  /** Preserve stored region codes verbatim (no alias remap) on read. */
  preserveRegions?: boolean;
}

export type TargetScopeErrorCode =
  | "invalid_request"
  | "scope_required"
  | "invalid_country_code"
  | "region_country_namespace_collision"
  | "country_not_backed_by_sizing_data"
  | "country_unmapped"
  | "country_not_in_region";

export class TargetScopeValidationError extends Error {
  code: TargetScopeErrorCode;
  details?: Record<string, unknown>;
  constructor(message: string, code: TargetScopeErrorCode = "invalid_request", details?: Record<string, unknown>) {
    super(message);
    this.name = "TargetScopeValidationError";
    this.code = code;
    this.details = details;
  }
}

export interface LegacyRegionAlias {
  from: string;
  to: string;
  reason: string;
}

export interface CrossCheckedScope {
  regions: string[];
  countries: string[];
  aliases: LegacyRegionAlias[];
  normalizedRegions: Array<{ from: string; to: string }>;
  derivedRegions: string[];
  effectiveRegions: string[];
}

export interface ValidatedTargetScopeInput extends CrossCheckedScope {
  segments: string[];
  unit_basis: TargetScopeUnitBasis;
}

export interface ResolvedTargetScope {
  regions: string[];
  unresolvedRegions: string[];
  legacyRegionAliases: LegacyRegionAlias[];
  outOfScopeRegions: string[];
  countries: string[];
  derivedRegions: string[];
  effectiveRegions: string[];
}

const asSet = (v: ReadonlySet<string> | readonly string[] | undefined | null): Set<string> => {
  if (!v) return new Set();
  return v instanceof Set ? new Set(v) : new Set(v);
};

/** Allowed legacy codes as a Set (backward-compatible vocabulary always
 *  accepted beside the S1 axis). */
const LEGACY_REGION_SET = new Set<string>([...TARGET_SCOPE_REGIONS, ...LEGACY_TARGET_SCOPE_CODES]);

/** Structural validation of a countries field: uppercase ISO alpha-2 only,
 *  deduplicated preserving order. Lowercase or malformed codes are rejected
 *  (`invalid_country_code`) — never silently upper-cased. */
export function normalizeCountriesInput(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) {
    throw new TargetScopeValidationError(
      "countries must be an array of uppercase ISO 3166-1 alpha-2 codes.",
      "invalid_country_code",
    );
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    if (typeof v !== "string") {
      throw new TargetScopeValidationError(
        "Each country must be a two-letter ISO 3166-1 alpha-2 code.",
        "invalid_country_code",
      );
    }
    const trimmed = v.trim();
    if (!/^[A-Z]{2}$/.test(trimmed) || !isKnownCountryIso2(trimmed)) {
      throw new TargetScopeValidationError(
        `Country code "${v}" is not an uppercase ISO 3166-1 alpha-2 code.`,
        "invalid_country_code",
        { country_code: v },
      );
    }
    if (seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function validateSegmentsNormalized(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw new TargetScopeValidationError("segments must be an array of strings.");
  const segments = [...new Set((raw as unknown[]).map((s) => String(s).trim()).filter((s) => s.length > 0))];
  for (const s of segments) {
    if (s.length > 100) throw new TargetScopeValidationError("Each segment must be at most 100 characters.");
  }
  return segments;
}

function validateUnitBasis(raw: unknown, requireUnitBasis: boolean): TargetScopeUnitBasis {
  if (raw === undefined || raw === null) {
    if (requireUnitBasis) {
      throw new TargetScopeValidationError(`unit_basis must be one of: ${TARGET_SCOPE_UNIT_BASES.join(", ")}.`);
    }
    return "krw_m_year" as TargetScopeUnitBasis;
  }
  if (typeof raw !== "string" || !isKnownUnitBasis(raw)) {
    throw new TargetScopeValidationError(`unit_basis must be one of: ${TARGET_SCOPE_UNIT_BASES.join(", ")}.`);
  }
  return raw as TargetScopeUnitBasis;
}

export function validateTargetScopeInput(
  body: unknown,
  ctx: TargetScopeValidationContext = {},
): ValidatedTargetScopeInput {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new TargetScopeValidationError("The body must be an object.");
  }
  const o = body as Record<string, unknown>;
  const axisCodes = (ctx.axisCodes ?? []).filter((c) => typeof c === "string" && c.trim() !== "");
  const domestic = ctx.marketGeography === "domestic";
  const allowed = domestic
    ? new Set<string>([...(axisCodes.length > 0 ? axisCodes : [HOME_MARKET_ISO]), "kr"])
    : new Set<string>([...axisCodes, ...TARGET_SCOPE_REGIONS]);

  if (o.regions !== undefined && !Array.isArray(o.regions)) {
    throw new TargetScopeValidationError("regions must be an array of region codes.");
  }
  const rawRegions = (o.regions as unknown[] | undefined) ?? [];
  if (rawRegions.some((r) => typeof r !== "string" || r.trim() === "")) {
    throw new TargetScopeValidationError("regions must be an array of non-empty strings.");
  }
  const regions = rawRegions as string[];
  const countries = normalizeCountriesInput(o.countries);

  if (regions.length === 0 && countries.length === 0) {
    throw new TargetScopeValidationError(`scope_required: select at least one region or country.`, "scope_required");
  }
  if (regions.length > 0 && !ctx.readMode) {
    const invalid = regions.filter((r) => !allowed.has(r));
    if (invalid.length > 0) {
      if (domestic) {
        throw new TargetScopeValidationError(
          `Domestic market scope allows only the KR region axis (${[...allowed].join(", ")}).`,
          "invalid_request",
          { outOfScopeRegions: invalid },
        );
      }
      throw new TargetScopeValidationError(
        `regions must include at least one of the linked S1 regions or: ${TARGET_SCOPE_REGIONS.join(", ")}.`,
        "invalid_request",
        invalid.length > 0 ? { invalid_regions: invalid, axis: axisCodes } : undefined,
      );
    }
  }
  if (regions.includes("worldwide") && (regions.length > 1 || countries.length > 0)) {
    throw new TargetScopeValidationError("worldwide cannot be combined with other regions or countries.");
  }
  const segments = ctx.readMode && o.segments === undefined ? [] : validateSegmentsNormalized(o.segments);
  const unit_basis = validateUnitBasis(o.unit_basis, false);

  const checked = crossCheckScope(
    { regions, countries, segments, unit_basis },
    {
      axisCodes,
      countryInfo: ctx.countryInfo,
      marketGeography: ctx.marketGeography,
      readMode: ctx.readMode,
      preserveRegions: ctx.preserveRegions,
      pinnedVersionNo: ctx.pinnedVersionNo,
    },
  );

  // Segment axis write gate (PUT) — same predicate/error details as before,
  // now inside the shared validator so every write path gets the same verdict.
  if (ctx.segmentAxis && ctx.segmentAxis.codes.length > 0) {
    const axisSet = new Set(ctx.segmentAxis.codes);
    const offAxis = checked.segments.filter((s) => !axisSet.has(s));
    if (offAxis.length > 0) {
      const pinned = ctx.pinnedVersionNo != null ? `v${ctx.pinnedVersionNo}: ` : "";
      const subject =
        offAxis.length === 1
          ? `Segment code "${offAxis[0]}" is`
          : `Segment codes ${offAxis.map((c) => `"${c}"`).join(", ")} are`;
      throw new TargetScopeValidationError(
        `${subject} not on the pinned S1 version's segment axis (${pinned}${ctx.segmentAxis.codes.join(", ")}). Pick a segment from the linked S1 matrix, or ask for a re-analysis to change the axis.`,
        "invalid_request",
        {
          segment_codes: offAxis.join(", "),
          axis: ctx.segmentAxis.codes.join(", "),
          pinned_version_no: ctx.pinnedVersionNo ?? null,
        },
      );
    }
  }

  return {
    ...checked,
    segments: checked.segments,
    unit_basis,
  };
}

/** Single pure cross-check for region/country coherence (R-4/R-16):
 *  namespace collision, country backing, explicit mapping, containment. */
export function crossCheckScope(
  input: { regions: readonly string[]; countries: readonly string[]; segments?: string[]; unit_basis?: unknown },
  ctx: {
    axisCodes?: readonly string[] | null;
    bridge?: unknown;
    countryInfo?: TargetScopeCountryInfo | null;
    marketGeography?: "domestic" | "global" | null;
    readMode?: boolean;
    preserveRegions?: boolean;
    pinnedVersionNo?: number | null;
  },
): CrossCheckedScope & { segments: string[] } {
  const axisCodes = (ctx.axisCodes ?? []).filter((c) => typeof c === "string" && c.trim() !== "") as string[];
  const domestic = ctx.marketGeography === "domestic";
  const regions = [...input.regions];
  const countries = [...input.countries];
  const aliases: LegacyRegionAlias[] = [];
  const pushAlias = (a: LegacyRegionAlias) => {
    if (!aliases.some((x) => x.from === a.from && x.to === a.to && x.reason === a.reason)) aliases.push(a);
  };
  const normalizedRegions: Array<{ from: string; to: string }> = [];

  // 1) Region namespace collision (case-insensitive token overlap). Only KR
  //    (legacy kr / domestic KR axis / country KR) is the same market and is
  //    allowed with an explicit alias record; every other overlap refuses.
  for (const r of regions) {
    for (const iso of countries) {
      if (r.toLowerCase() !== iso.toLowerCase()) continue;
      const isDomesticKr = iso === HOME_MARKET_ISO && (r === "kr" || r === HOME_MARKET_ISO);
      if (!isDomesticKr) {
        throw new TargetScopeValidationError(
          `Region code "${r}" collides with country code "${iso}" (region and country are separate namespaces).`,
          "region_country_namespace_collision",
          { region: r, country: iso },
        );
      }
      pushAlias({ from: r, to: HOME_MARKET_ISO, reason: "legacy_target_scope_code" });
    }
  }

  // 2) Resolve regions against the pinned axis (read/write normalization).
  const resolveRegion = (code: string): { code: string; changed: boolean } => {
    if (axisCodes.length === 0) return { code, changed: false };
    if (axisCodes.includes(code)) return { code, changed: false };
    if ((LEGACY_TARGET_SCOPE_CODES as readonly string[]).includes(code.toLowerCase())) {
      const res = resolveLegacyScopeCode(code, axisCodes);
      if (res.ok) {
        for (const a of res.aliases) pushAlias(a);
        return { code: res.axisCode, changed: res.axisCode !== code };
      }
    }
    return { code, changed: false };
  };
  const resolvedRegions: string[] = [];
  for (const r of regions) {
    const rr = ctx.preserveRegions ? { code: r, changed: false } : resolveRegion(r);
    if (!resolvedRegions.includes(rr.code)) resolvedRegions.push(rr.code);
    if (rr.changed && !normalizedRegions.some((n) => n.from === r && n.to === rr.code)) {
      normalizedRegions.push({ from: r, to: rr.code });
    }
  }

  // 3) Country validation + mapping.
  const backed = asSet(ctx.countryInfo?.backed);
  const explicitMap = ctx.countryInfo?.s1RegionByIso ?? {};
  const mappedByIso = new Map<string, string[]>();
  if (countries.length > 0 && !ctx.readMode) {
    if (domestic) {
      const bad = countries.filter((c) => c !== HOME_MARKET_ISO);
      if (bad.length > 0) {
        throw new TargetScopeValidationError(
          `Domestic market scope allows only the KR country (got: ${bad.join(", ")}).`,
          "invalid_request",
          { outOfScopeCountries: bad },
        );
      }
    }
    for (const iso of countries) {
      if (!backed.has(iso)) {
        throw new TargetScopeValidationError(
          `Country ${iso} has no stored market data for the linked S1 version.`,
          "country_not_backed_by_sizing_data",
          { country: iso },
        );
      }
      let mapped: string[] = [];
      const explicit = explicitMap[iso];
      if (explicit && (axisCodes.length === 0 || axisCodes.includes(explicit))) {
        mapped = [explicit];
      } else if (axisCodes.length > 0) {
        const res = resolveCountryRegion(iso, axisCodes);
        if (res.ok) mapped = res.axisCodes;
      }
      if (mapped.length === 0) {
        throw new TargetScopeValidationError(
          `Country ${iso} has no explicit S1 region mapping in the linked version's axis.`,
          "country_unmapped",
          { country: iso, axis: axisCodes },
        );
      }
      mappedByIso.set(iso, mapped);
    }
    // Containment: when regions were selected, each selected country's mapped
    // region must be one of the selected regions. When regions are empty the
    // mapped regions are derived from the selected countries.
    if (resolvedRegions.length > 0) {
      const selectedSet = new Set(resolvedRegions);
      for (const [iso, mapped] of mappedByIso) {
        if (!mapped.some((m) => selectedSet.has(m))) {
          throw new TargetScopeValidationError(
            `Country ${iso} maps to ${mapped.join(", ")}, which is outside the selected regions (${resolvedRegions.join(", ")}).`,
            "country_not_in_region",
            { country: iso, mapped_regions: mapped, selected_regions: resolvedRegions },
          );
        }
      }
    }
  }
  for (const iso of countries) {
    if (mappedByIso.has(iso)) continue;
    if (axisCodes.length > 0) {
      const explicit = explicitMap[iso];
      if (explicit && axisCodes.includes(explicit)) mappedByIso.set(iso, [explicit]);
      else {
        const res = resolveCountryRegion(iso, axisCodes);
        if (res.ok) mappedByIso.set(iso, res.axisCodes);
      }
    }
  }
  const derivedRegions: string[] = [];
  if (resolvedRegions.length === 0) {
    for (const mapped of mappedByIso.values()) {
      for (const m of mapped) if (!derivedRegions.includes(m)) derivedRegions.push(m);
    }
  }
  const effectiveRegions = resolvedRegions.length > 0 ? resolvedRegions : derivedRegions;

  return {
    regions: resolvedRegions,
    countries,
    aliases,
    normalizedRegions,
    derivedRegions,
    effectiveRegions,
    segments: input.segments ?? [],
  };
}

/** Parse + validate the raw JSON text of target_scope_json. Throws
 *  TargetScopeValidationError on any deviation — callers surface it as a 400
 *  (or tolerate it to null on a legacy frozen read), never a silent drop. */
export function parseTargetScopeJson(
  raw: string | null | undefined,
  ctx: TargetScopeValidationContext = {},
): TargetScope | null {
  if (raw == null || raw === "") return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new TargetScopeValidationError("target_scope_json is not valid JSON.");
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new TargetScopeValidationError("The target scope must be an object.");
  }
  const o = data as Record<string, unknown>;
  if (
    !Array.isArray(o.segments) ||
    !o.segments.every((s) => typeof s === "string" && s.trim().length > 0 && s.length <= 100)
  ) {
    throw new TargetScopeValidationError("segments must be an array of non-empty strings of at most 100 characters.");
  }
  if (
    typeof o.set_by !== "string" ||
    o.set_by.trim() === "" ||
    typeof o.set_at !== "string" ||
    o.set_at.trim() === ""
  ) {
    throw new TargetScopeValidationError("Both set_by and set_at are required strings.");
  }
  const unit_basis = validateUnitBasis(o.unit_basis, true);
  const normalized = validateTargetScopeInput(
    { regions: o.regions, countries: o.countries, segments: o.segments, unit_basis },
    { ...ctx, readMode: true, preserveRegions: true },
  );
  return {
    regions: normalized.regions,
    countries: normalized.countries,
    segments: normalized.segments,
    unit_basis,
    set_by: o.set_by,
    set_at: o.set_at,
  };
}

/** Validate + normalize a PUT body (before set_by/set_at are stamped). */
export function normalizeTargetScopeInput(
  body: unknown,
  ctx: TargetScopeValidationContext = {},
): { regions: string[]; countries: string[]; segments: string[]; unit_basis: TargetScopeUnitBasis } {
  const normalized = validateTargetScopeInput(body, ctx);
  return {
    regions: normalized.regions,
    countries: normalized.countries,
    segments: normalized.segments,
    unit_basis: normalized.unit_basis,
  };
}

/** Read-time migration against the pinned S1 axis (design §6.6 (a), R-16):
 *  1) code already on the axis -> use as-is;
 *  2) legacy 11 code mapped by the bridge -> resolve to the axis code and
 *     emit an explicit `{from,to}` alias record;
 *  3) unknown/legacy-unmappable -> preserve in `unresolvedRegions` and exclude
 *     from derivation (never drop, never 500, never guess);
 *  4) no readable axis -> today's 11-code behavior (no remap).
 *  Domestic connected versions treat non-KR regions as outOfScopeRegions. */
export function resolveTargetScopeForAxis(
  raw: {
    regions?: readonly string[];
    countries?: readonly string[];
    segments?: readonly string[];
    set_by?: string;
    set_at?: string;
    unit_basis?: string;
  } | null,
  axisCodes: readonly string[] | null | undefined,
  _bridge?: unknown,
  options: { marketGeography?: "domestic" | "global" | null } = {},
): ResolvedTargetScope {
  if (!raw) {
    return {
      regions: [],
      unresolvedRegions: [],
      legacyRegionAliases: [],
      outOfScopeRegions: [],
      countries: [],
      derivedRegions: [],
      effectiveRegions: [],
    };
  }
  const codes = (axisCodes ?? []).filter((c) => typeof c === "string" && c.trim() !== "");
  const rawRegions = (raw.regions ?? []).filter((r): r is string => typeof r === "string" && r.trim() !== "");
  const countries = (raw.countries ?? []).filter((c): c is string => typeof c === "string" && c.trim() !== "");
  const domestic = options.marketGeography === "domestic" || (codes.length === 1 && codes[0] === HOME_MARKET_ISO);
  const resolved: string[] = [];
  const unresolvedRegions: string[] = [];
  const outOfScopeRegions: string[] = [];
  const legacyRegionAliases: LegacyRegionAlias[] = [];

  if (codes.length === 0) {
    return {
      regions: rawRegions,
      unresolvedRegions: [],
      legacyRegionAliases: [],
      outOfScopeRegions: [],
      countries,
      derivedRegions: [],
      effectiveRegions: rawRegions,
    };
  }

  for (const code of rawRegions) {
    if (domestic && code !== HOME_MARKET_ISO && code !== "kr") {
      outOfScopeRegions.push(code);
      continue;
    }
    if (codes.includes(code)) {
      if (!resolved.includes(code)) resolved.push(code);
      continue;
    }
    if ((LEGACY_TARGET_SCOPE_CODES as readonly string[]).includes(code.toLowerCase())) {
      const res = resolveLegacyScopeCode(code, codes);
      if (res.ok) {
        for (const a of res.aliases) {
          if (!legacyRegionAliases.some((x) => x.from === a.from && x.to === a.to)) legacyRegionAliases.push(a);
        }
        const isDomesticAlias = domestic && res.axisCode === HOME_MARKET_ISO && code === "kr";
        if (domestic && res.axisCode !== HOME_MARKET_ISO && !isDomesticAlias) {
          outOfScopeRegions.push(code);
          continue;
        }
        if (res.axisCode !== code && !legacyRegionAliases.some((x) => x.from === code && x.to === res.axisCode)) {
          legacyRegionAliases.push({ from: code, to: res.axisCode, reason: "legacy_bridge_mapping" });
        }
        if (!resolved.includes(res.axisCode)) resolved.push(res.axisCode);
        continue;
      }
    }
    if (!unresolvedRegions.includes(code)) unresolvedRegions.push(code);
  }

  // If only countries were selected, derive effective regions from the bridge.
  const derivedRegions: string[] = [];
  if (
    resolved.length === 0 &&
    unresolvedRegions.length === 0 &&
    outOfScopeRegions.length === 0 &&
    countries.length > 0
  ) {
    for (const iso of countries) {
      const res = resolveCountryRegion(iso, codes);
      if (res.ok) {
        for (const c of res.axisCodes) if (!derivedRegions.includes(c)) derivedRegions.push(c);
      }
    }
  }
  const effectiveRegions = resolved.length > 0 ? resolved : derivedRegions;
  return {
    regions: resolved,
    unresolvedRegions,
    legacyRegionAliases,
    outOfScopeRegions,
    countries,
    derivedRegions,
    effectiveRegions,
  };
}

/** Allowed regions for a given axis: always axis ∪ legacy 11. Exported for
 *  tests/consumers that need the membership predicate. */
export function allowedTargetScopeRegions(axisCodes?: readonly string[] | null): string[] {
  const seen = new Set<string>();
  for (const c of axisCodes ?? []) seen.add(c);
  for (const c of TARGET_SCOPE_REGIONS) seen.add(c);
  return [...seen];
}

export function isAllowedTargetScopeRegion(code: string, axisCodes?: readonly string[] | null): boolean {
  const allowed = new Set(allowedTargetScopeRegions(axisCodes));
  return allowed.has(code);
}

export function isLegacyTargetScopeRegion(code: string): boolean {
  return LEGACY_REGION_SET.has(code);
}
