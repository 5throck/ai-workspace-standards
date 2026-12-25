// @version 1.0.0
/**
 * O3 resolution — XBRL concept → md_account (ifrs_code) v1 mapping table
 * (DEC-20261215-01 "O3 resolution", design §13 O3).
 *
 * Only `us-gaap` and `ifrs-full` concepts are eligible for fact values. A
 * concept not in this table is never auto-created as an account: the extractor
 * records it in `staging_unmapped` (`attempted_master_table = 'md_account'`).
 * The order of concepts inside each list is the selection precedence when
 * several mapped concepts carry the same logical fact.
 */
export type AccountingStandard = "US_GAAP" | "IFRS" | "LOCAL_GAAP" | "NOT_STATED";

export const ALLOWED_FACT_TAXONOMIES = ["us-gaap", "ifrs-full"] as const;
export const METADATA_TAXONOMIES = ["dei", "srt", "invest"] as const;

export type FactTaxonomy = (typeof ALLOWED_FACT_TAXONOMIES)[number];

export interface AccountMapping {
  accountKey: string;
  /** md_account.ifrs_code — the canonical group/IFRS account code. */
  ifrsCode: string;
  nameEn: string;
  concepts: readonly string[];
}

export const XBRL_ACCOUNT_MAPPINGS: readonly AccountMapping[] = [
  {
    accountKey: "revenue",
    ifrsCode: "ifrs-full_Revenue",
    nameEn: "Revenue",
    concepts: [
      "us-gaap:Revenues",
      "us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax",
      "us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax",
      "us-gaap:SalesRevenueNet",
      "us-gaap:SalesRevenueGoodsNet",
      "ifrs-full:Revenue",
    ],
  },
  {
    accountKey: "operatingIncome",
    ifrsCode: "ifrs-full_ProfitLossFromOperatingActivities",
    nameEn: "Operating profit",
    concepts: ["us-gaap:OperatingIncomeLoss", "ifrs-full:ProfitLossFromOperatingActivities"],
  },
  {
    accountKey: "netIncome",
    ifrsCode: "ifrs-full_ProfitLoss",
    nameEn: "Profit for the period",
    concepts: ["us-gaap:NetIncomeLoss", "us-gaap:ProfitLoss", "ifrs-full:ProfitLoss"],
  },
  {
    accountKey: "totalAssets",
    ifrsCode: "ifrs-full_Assets",
    nameEn: "Total assets",
    concepts: ["us-gaap:Assets", "ifrs-full:Assets"],
  },
  {
    accountKey: "totalLiabilities",
    ifrsCode: "ifrs-full_Liabilities",
    nameEn: "Total liabilities",
    concepts: ["us-gaap:Liabilities", "ifrs-full:Liabilities"],
  },
  {
    accountKey: "equity",
    ifrsCode: "ifrs-full_Equity",
    nameEn: "Total equity",
    concepts: [
      "us-gaap:StockholdersEquity",
      "us-gaap:StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest",
      "ifrs-full:Equity",
      "ifrs-full:EquityAttributableToOwnersOfParent",
    ],
  },
  {
    accountKey: "cash",
    ifrsCode: "ifrs-full_CashAndCashEquivalents",
    nameEn: "Cash and cash equivalents",
    concepts: [
      "us-gaap:CashAndCashEquivalentsAtCarryingValue",
      "us-gaap:CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
      "ifrs-full:CashAndCashEquivalents",
    ],
  },
  {
    accountKey: "interestExpense",
    ifrsCode: "ifrs-full_InterestExpense",
    nameEn: "Interest expense",
    concepts: [
      "us-gaap:InterestExpense",
      "us-gaap:InterestExpenseNonoperating",
      "us-gaap:InterestAndDebtExpense",
      "ifrs-full:InterestExpense",
    ],
  },
  {
    accountKey: "financeCosts",
    ifrsCode: "ifrs-full_FinanceCosts",
    nameEn: "Finance costs",
    concepts: ["ifrs-full:FinanceCosts"],
  },
  {
    accountKey: "shares",
    ifrsCode: "ifrs-full_NumberOfSharesOutstanding",
    nameEn: "Shares outstanding",
    concepts: ["us-gaap:CommonStockSharesOutstanding", "ifrs-full:NumberOfSharesOutstanding"],
  },
  {
    accountKey: "pretaxIncome",
    ifrsCode: "ifrs-full_ProfitLossBeforeTax",
    nameEn: "Profit before tax",
    concepts: [
      "us-gaap:IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
      "us-gaap:IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
      "ifrs-full:ProfitLossBeforeTax",
    ],
  },
  {
    accountKey: "costOfSales",
    ifrsCode: "ifrs-full_CostOfSales",
    nameEn: "Cost of sales",
    concepts: ["us-gaap:CostOfRevenue", "us-gaap:CostOfGoodsAndServicesSold", "ifrs-full:CostOfSales"],
  },
  {
    accountKey: "administrativeExpense",
    ifrsCode: "ifrs-full_AdministrativeExpense",
    nameEn: "Administrative expense",
    concepts: ["us-gaap:SellingGeneralAndAdministrativeExpense", "ifrs-full:AdministrativeExpense"],
  },
];

/** `us-gaap:Revenues` → `{ taxonomy: 'us-gaap', tag: 'Revenues' }`; null on malformed. */
export function parseConceptTag(conceptTag: string): { taxonomy: string; tag: string } | null {
  const idx = conceptTag.indexOf(":");
  if (idx <= 0 || idx === conceptTag.length - 1) return null;
  const taxonomy = conceptTag.slice(0, idx).trim().toLowerCase();
  const tag = conceptTag.slice(idx + 1).trim();
  if (!taxonomy || !tag) return null;
  return { taxonomy, tag };
}

const CONCEPT_TO_MAPPING = new Map<string, { mapping: AccountMapping; conceptPriority: number }>();
for (const mapping of XBRL_ACCOUNT_MAPPINGS) {
  mapping.concepts.forEach((concept, conceptPriority) => {
    const parsed = parseConceptTag(concept);
    if (!parsed) return;
    const canonical = `${parsed.taxonomy}:${parsed.tag}`;
    if (!CONCEPT_TO_MAPPING.has(canonical)) {
      CONCEPT_TO_MAPPING.set(canonical, { mapping, conceptPriority });
    }
  });
}

/**
 * Accounting standard derived from the concept namespace (design §4.5).
 * Returns null for namespaces that are not allowed fact-value taxonomies.
 */
export function deriveAccountingStandard(conceptTag: string): AccountingStandard | null {
  const parsed = parseConceptTag(conceptTag);
  if (!parsed) return null;
  if (parsed.taxonomy === "us-gaap") return "US_GAAP";
  if (parsed.taxonomy === "ifrs-full") return "IFRS";
  return null;
}

export function isAllowedFactTaxonomy(conceptTag: string): boolean {
  const parsed = parseConceptTag(conceptTag);
  if (!parsed) return false;
  return (ALLOWED_FACT_TAXONOMIES as readonly string[]).includes(parsed.taxonomy);
}

export function isMetadataTaxonomy(conceptTag: string): boolean {
  const parsed = parseConceptTag(conceptTag);
  if (!parsed) return false;
  return (METADATA_TAXONOMIES as readonly string[]).includes(parsed.taxonomy);
}

export interface ConceptMappingMatch {
  accountKey: string;
  accountIfrsCode: string;
  accountingStandard: AccountingStandard;
  conceptPriority: number;
}

/**
 * Map an XBRL concept tag to a canonical md_account.ifrs_code.
 * Returns null for unmapped or disallowed-taxonomy concepts (caller records
 * UNSUPPORTED_TAXONOMY / staging_unmapped — never auto-creates an account).
 */
export function mapXbrlConceptToAccount(conceptTag: string): ConceptMappingMatch | null {
  const parsed = parseConceptTag(conceptTag);
  if (!parsed) return null;
  if (!(ALLOWED_FACT_TAXONOMIES as readonly string[]).includes(parsed.taxonomy)) return null;
  const canonical = `${parsed.taxonomy}:${parsed.tag}`;
  const entry = CONCEPT_TO_MAPPING.get(canonical);
  if (!entry) return null;
  const standard = deriveAccountingStandard(canonical);
  if (!standard) return null;
  return {
    accountKey: entry.mapping.accountKey,
    accountIfrsCode: entry.mapping.ifrsCode,
    accountingStandard: standard,
    conceptPriority: entry.conceptPriority,
  };
}

/** For a canonical account, the mapped concepts in precedence order. */
export function conceptsForAccount(accountKeyOrIfrsCode: string): string[] {
  const m = XBRL_ACCOUNT_MAPPINGS.find(
    (x) => x.accountKey === accountKeyOrIfrsCode || x.ifrsCode === accountKeyOrIfrsCode,
  );
  return m ? [...m.concepts] : [];
}

export function listMappedAccounts(): Array<{ accountKey: string; ifrsCode: string; concepts: string[] }> {
  return XBRL_ACCOUNT_MAPPINGS.map((m) => ({
    accountKey: m.accountKey,
    ifrsCode: m.ifrsCode,
    concepts: [...m.concepts],
  }));
}
