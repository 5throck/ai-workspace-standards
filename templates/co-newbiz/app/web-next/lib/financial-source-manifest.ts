// @version 1.0.0
/**
 * Overseas financial-source manifest (design 2026-12-15-overseas-financial-sourcing §2.3,
 * OV-F-10). This is the code-side single source of registry records; the migration
 * 0218 seeds `md_source` + `md_source_registry` from the same values (tested for parity).
 *
 * Adding a source/jurisdiction is a code PR (manifest + md_source_registry seed) with
 * PM + owner approval recorded in `approval_evidence_ref` (O5 resolved).
 */
export type SourceTier = "A" | "B" | "C";
export type SourceTierState = "enabled" | "reserved" | "disabled" | "schema_only";
export type SourceAdapterType = "structured_api" | "index_api" | "html" | "pdf" | "none";
export type SourceRobotsPolicy = "respect" | "api_terms" | "disallowed";

export interface SourceRegistryRecord {
  id: string;
  sourceId: string;
  code: string;
  displayName: string;
  tier: SourceTier;
  jurisdictions: string[];
  regulatorJurisdiction: string;
  acceptsAnyDomicile: boolean;
  identifierKinds: string[];
  tierState: SourceTierState;
  adapterType: SourceAdapterType;
  baseUrl: string;
  allowedHosts: string[];
  tosUrl: string | null;
  licenseSpdx: string | null;
  licenseTextRef: string | null;
  attributionText: string;
  robotsPolicy: SourceRobotsPolicy;
  cacheTtlIndexSeconds: number;
  cacheTtlFilingSeconds: number;
  rateLimitPerSecond: number;
  rateLimitBurst: number;
  uaConfigKey: string;
  contactRequired: boolean;
  companyIrCodeRule: string | null;
  approvalOwner: string | null;
  approvedAt: string | null;
  approvalEvidenceRef: string | null;
}

const DAY = 24 * 60 * 60;
const INDEX_TTL = DAY; // 24h (O4 resolved)
const FILING_TTL = 30 * DAY; // 30d (O4 resolved)

/** EU member states (ISO 3166-1 alpha-2) for the ESEF/BRIS reserved record. */
const EU_JURISDICTIONS = [
  "AT",
  "BE",
  "BG",
  "HR",
  "CY",
  "CZ",
  "DK",
  "EE",
  "FI",
  "FR",
  "DE",
  "GR",
  "HU",
  "IE",
  "IT",
  "LV",
  "LT",
  "LU",
  "MT",
  "NL",
  "PL",
  "PT",
  "RO",
  "SK",
  "SI",
  "ES",
  "SE",
];

export const SEC_EDGAR_ALLOWED_HOSTS = ["data.sec.gov", "www.sec.gov", "sec.gov"] as const;

export const SOURCE_MANIFEST: readonly SourceRegistryRecord[] = [
  {
    id: "seed_srcreg_sec_edgar",
    sourceId: "seed_src_sec_edgar",
    code: "sec_edgar",
    displayName: "U.S. SEC EDGAR",
    tier: "A",
    jurisdictions: ["US"],
    regulatorJurisdiction: "US",
    acceptsAnyDomicile: true, // FPI: eligible on US listing hint or confirmed CIK (design §2.2)
    identifierKinds: ["cik"],
    tierState: "enabled",
    adapterType: "structured_api",
    baseUrl: "https://data.sec.gov",
    allowedHosts: [...SEC_EDGAR_ALLOWED_HOSTS],
    tosUrl: "https://www.sec.gov/os/accessing-edgar-data",
    licenseSpdx: null,
    licenseTextRef: "SEC EDGAR public disclosure data (17 CFR 232; U.S. government work)",
    attributionText: "Source: U.S. SEC EDGAR — official filing data",
    robotsPolicy: "api_terms",
    cacheTtlIndexSeconds: INDEX_TTL,
    cacheTtlFilingSeconds: FILING_TTL,
    rateLimitPerSecond: 10,
    rateLimitBurst: 10,
    uaConfigKey: "CO_NEWBIZ_SEC_USER_AGENT",
    contactRequired: true,
    companyIrCodeRule: null,
    approvalOwner: "PM + owner",
    approvedAt: "2026-12-15T00:00:00.000Z",
    approvalEvidenceRef: "DEC-20261215-01",
  },
  {
    id: "seed_srcreg_companies_house",
    sourceId: "seed_src_companies_house",
    code: "companies_house",
    displayName: "UK Companies House",
    tier: "A",
    jurisdictions: ["GB"],
    regulatorJurisdiction: "GB",
    acceptsAnyDomicile: false,
    identifierKinds: ["company_number"],
    tierState: "reserved",
    adapterType: "index_api",
    baseUrl: "https://find-and-update.company-information.service.gov.uk",
    allowedHosts: ["find-and-update.company-information.service.gov.uk", "api.company-information.service.gov.uk"],
    tosUrl: "https://www.gov.uk/government/publications/companies-house-data-protection-policy",
    licenseSpdx: null,
    licenseTextRef: "Companies House public register (Open Government Licence v3.0)",
    attributionText: "Source: UK Companies House — official register",
    robotsPolicy: "respect",
    cacheTtlIndexSeconds: INDEX_TTL,
    cacheTtlFilingSeconds: FILING_TTL,
    rateLimitPerSecond: 1,
    rateLimitBurst: 1,
    uaConfigKey: "CO_NEWBIZ_COMPANIES_HOUSE_USER_AGENT",
    contactRequired: false,
    companyIrCodeRule: null,
    approvalOwner: "PM + owner",
    approvedAt: "2026-12-15T00:00:00.000Z",
    approvalEvidenceRef: "DEC-20261215-01",
  },
  {
    id: "seed_srcreg_edinet",
    sourceId: "seed_src_edinet",
    code: "edinet",
    displayName: "Japan EDINET",
    tier: "A",
    jurisdictions: ["JP"],
    regulatorJurisdiction: "JP",
    acceptsAnyDomicile: false,
    identifierKinds: ["edinet_code", "corporate_number"],
    tierState: "reserved",
    adapterType: "index_api",
    baseUrl: "https://disclosure2.edinet-fsa.go.jp",
    allowedHosts: ["disclosure2.edinet-fsa.go.jp", "api.edinet-fsa.go.jp"],
    tosUrl: "https://disclosure2.edinet-fsa.go.jp/",
    licenseSpdx: null,
    licenseTextRef: "EDINET public disclosure (Financial Services Agency, Japan)",
    attributionText: "Source: Japan EDINET — official disclosure",
    robotsPolicy: "respect",
    cacheTtlIndexSeconds: INDEX_TTL,
    cacheTtlFilingSeconds: FILING_TTL,
    rateLimitPerSecond: 1,
    rateLimitBurst: 1,
    uaConfigKey: "CO_NEWBIZ_EDINET_USER_AGENT",
    contactRequired: false,
    companyIrCodeRule: null,
    approvalOwner: "PM + owner",
    approvedAt: "2026-12-15T00:00:00.000Z",
    approvalEvidenceRef: "DEC-20261215-01",
  },
  {
    id: "seed_srcreg_esef_bris",
    sourceId: "seed_src_esef_bris",
    code: "esef_bris",
    displayName: "EU ESEF / BRIS",
    tier: "A",
    jurisdictions: EU_JURISDICTIONS,
    regulatorJurisdiction: "EU",
    acceptsAnyDomicile: false,
    identifierKinds: ["lei"],
    tierState: "reserved",
    adapterType: "index_api",
    baseUrl: "https://www.esma.europa.eu",
    allowedHosts: ["www.esma.europa.eu", "filings.xbrl.org"],
    tosUrl: "https://www.esma.europa.eu/",
    licenseSpdx: null,
    licenseTextRef: "ESEF / BRIS public filings (ESMA)",
    attributionText: "Source: EU ESEF / BRIS — official filing",
    robotsPolicy: "respect",
    cacheTtlIndexSeconds: INDEX_TTL,
    cacheTtlFilingSeconds: FILING_TTL,
    rateLimitPerSecond: 1,
    rateLimitBurst: 1,
    uaConfigKey: "CO_NEWBIZ_ESEF_USER_AGENT",
    contactRequired: false,
    companyIrCodeRule: null,
    approvalOwner: "PM + owner",
    approvedAt: "2026-12-15T00:00:00.000Z",
    approvalEvidenceRef: "DEC-20261215-01",
  },
  {
    id: "seed_srcreg_sedar_plus",
    sourceId: "seed_src_sedar_plus",
    code: "sedar_plus",
    displayName: "Canada SEDAR+",
    tier: "A",
    jurisdictions: ["CA"],
    regulatorJurisdiction: "CA",
    acceptsAnyDomicile: false,
    identifierKinds: ["company_number"],
    tierState: "reserved",
    adapterType: "index_api",
    baseUrl: "https://www.sedarplus.ca",
    allowedHosts: ["www.sedarplus.ca"],
    tosUrl: "https://www.sedarplus.ca/",
    licenseSpdx: null,
    licenseTextRef: "SEDAR+ public filings (CSA)",
    attributionText: "Source: Canada SEDAR+ — official filing",
    robotsPolicy: "respect",
    cacheTtlIndexSeconds: INDEX_TTL,
    cacheTtlFilingSeconds: FILING_TTL,
    rateLimitPerSecond: 1,
    rateLimitBurst: 1,
    uaConfigKey: "CO_NEWBIZ_SEDAR_USER_AGENT",
    contactRequired: false,
    companyIrCodeRule: null,
    approvalOwner: "PM + owner",
    approvedAt: "2026-12-15T00:00:00.000Z",
    approvalEvidenceRef: "DEC-20261215-01",
  },
  {
    id: "seed_srcreg_asic",
    sourceId: "seed_src_asic",
    code: "asic",
    displayName: "Australia ASIC",
    tier: "A",
    jurisdictions: ["AU"],
    regulatorJurisdiction: "AU",
    acceptsAnyDomicile: false,
    identifierKinds: ["acn", "abn"],
    tierState: "reserved",
    adapterType: "index_api",
    baseUrl: "https://asic.gov.au",
    allowedHosts: ["asic.gov.au", "connectonline.asic.gov.au"],
    tosUrl: "https://asic.gov.au/",
    licenseSpdx: null,
    licenseTextRef: "ASIC public registers",
    attributionText: "Source: Australia ASIC — official register",
    robotsPolicy: "respect",
    cacheTtlIndexSeconds: INDEX_TTL,
    cacheTtlFilingSeconds: FILING_TTL,
    rateLimitPerSecond: 1,
    rateLimitBurst: 1,
    uaConfigKey: "CO_NEWBIZ_ASIC_USER_AGENT",
    contactRequired: false,
    companyIrCodeRule: null,
    approvalOwner: "PM + owner",
    approvedAt: "2026-12-15T00:00:00.000Z",
    approvalEvidenceRef: "DEC-20261215-01",
  },
  {
    id: "seed_srcreg_company_ir",
    sourceId: "seed_src_company_ir",
    code: "company_ir",
    displayName: "Company Investor Relations (audited annual report)",
    tier: "B",
    jurisdictions: ["*"],
    regulatorJurisdiction: "*",
    acceptsAnyDomicile: true,
    identifierKinds: ["company_ir_code"],
    tierState: "schema_only",
    adapterType: "none",
    baseUrl: "https://",
    allowedHosts: [],
    tosUrl: null,
    licenseSpdx: null,
    licenseTextRef: null,
    attributionText: "Source: company investor relations — audited annual report",
    robotsPolicy: "respect",
    cacheTtlIndexSeconds: INDEX_TTL,
    cacheTtlFilingSeconds: FILING_TTL,
    rateLimitPerSecond: 0,
    rateLimitBurst: 0,
    uaConfigKey: "CO_NEWBIZ_IR_USER_AGENT",
    contactRequired: false,
    companyIrCodeRule: "company_ir_<company_id_compact>",
    approvalOwner: null,
    approvedAt: null,
    approvalEvidenceRef: null,
  },
  {
    id: "seed_srcreg_aggregator",
    sourceId: "seed_src_aggregator",
    code: "aggregator",
    displayName: "Aggregator / data reseller (schema only)",
    tier: "C",
    jurisdictions: ["*"],
    regulatorJurisdiction: "*",
    acceptsAnyDomicile: false,
    identifierKinds: [],
    tierState: "schema_only",
    adapterType: "none",
    baseUrl: "none://aggregator",
    allowedHosts: [],
    tosUrl: null,
    licenseSpdx: null,
    licenseTextRef: null,
    attributionText: "Aggregator data — not an official filing; excluded from ratios",
    robotsPolicy: "disallowed",
    cacheTtlIndexSeconds: INDEX_TTL,
    cacheTtlFilingSeconds: FILING_TTL,
    rateLimitPerSecond: 0,
    rateLimitBurst: 0,
    uaConfigKey: "CO_NEWBIZ_AGGREGATOR_USER_AGENT",
    contactRequired: false,
    companyIrCodeRule: null,
    approvalOwner: null,
    approvedAt: null,
    approvalEvidenceRef: null,
  },
];

export const REQUIRED_SOURCE_RECORD_FIELDS = [
  "id",
  "sourceId",
  "code",
  "displayName",
  "tier",
  "jurisdictions",
  "regulatorJurisdiction",
  "identifierKinds",
  "tierState",
  "adapterType",
  "baseUrl",
  "allowedHosts",
  "robotsPolicy",
  "cacheTtlIndexSeconds",
  "cacheTtlFilingSeconds",
  "rateLimitPerSecond",
  "rateLimitBurst",
  "uaConfigKey",
  "approvalOwner",
] as const;

/** Validation of a registry record's required fields (§2.3). Returns problems; empty = valid. */
export function validateSourceRegistryRecord(record: SourceRegistryRecord): string[] {
  const problems: string[] = [];
  if (!/^[a-z][a-z0-9_]*$/.test(record.code)) problems.push("code must be lower snake_case");
  if (!record.displayName) problems.push("displayName required");
  if (!Array.isArray(record.jurisdictions) || record.jurisdictions.length === 0)
    problems.push("jurisdictions required");
  if (!Array.isArray(record.identifierKinds)) problems.push("identifierKinds required");
  if (!record.baseUrl) problems.push("baseUrl required");
  if (!Array.isArray(record.allowedHosts)) problems.push("allowedHosts required");
  if (record.tier === "C" && record.tierState !== "schema_only")
    problems.push("tier C must be schema_only (no v1 writer)");
  if (record.tier === "C" && record.adapterType !== "none") problems.push("tier C adapter must be none");
  if (record.tier === "B" && record.tierState === "enabled" && !record.approvalEvidenceRef)
    problems.push("tier B activation requires approval_evidence_ref");
  if (record.contactRequired && !record.uaConfigKey) problems.push("contactRequired requires uaConfigKey");
  if (record.cacheTtlIndexSeconds < 0 || record.cacheTtlFilingSeconds < 0)
    problems.push("cache TTL must be non-negative");
  return problems;
}
