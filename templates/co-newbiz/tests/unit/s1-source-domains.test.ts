// @version 1.0.0
/**
 * Source-domain registry schema validation and pure lookup helpers
 * (design 2026-12-15-s1-search-source-acquisition-design D-4, §5.2).
 */
import { describe, expect, test } from "bun:test";
import rawRegistry from "../../app/web-next/lib/s1-source-domains.json";
import {
  SOURCE_DOMAIN_CATEGORIES,
  SOURCE_DOMAIN_REGISTRY,
  categoryForHost,
  categoryMeta,
  credibilityTierForCategory,
  credibilityTierForHost,
  domainsForMarket,
  domainsFromUrls,
  entriesForMarket,
  findDomainEntry,
  hostMatchesDomain,
  loadSourceDomainRegistry,
  normalizeHost,
  registryDomainForHost,
  validateSourceDomainRegistry,
  type SourceDomainRegistry,
} from "../../app/web-next/lib/s1-source-domains.ts";

function cloneRaw(): Record<string, unknown> {
  return structuredClone(rawRegistry) as Record<string, unknown>;
}

describe("s1-source-domains schema", () => {
  test("the shipped registry is valid and covers all categories with expected seeds", () => {
    const check = validateSourceDomainRegistry(rawRegistry);
    expect(check.errors).toEqual([]);
    expect(check.valid).toBe(true);
    expect(SOURCE_DOMAIN_REGISTRY.version).toBe("2026-12-15");
    for (const cat of SOURCE_DOMAIN_CATEGORIES) {
      expect(SOURCE_DOMAIN_REGISTRY.categories[cat].labelKo).toBeTruthy();
      expect(SOURCE_DOMAIN_REGISTRY.categories[cat].labelEn).toBeTruthy();
      expect(SOURCE_DOMAIN_REGISTRY.categories[cat].credibilityTier).toBeGreaterThanOrEqual(1);
    }
    const ids = new Set(SOURCE_DOMAIN_REGISTRY.entries.map((e) => e.id));
    for (const expected of [
      "kdi",
      "kiet",
      "keei",
      "bok",
      "kosis",
      "kotra",
      "broker-miraeasset",
      "iea",
      "statista",
      // Observed public market-research sites (S1 production sources).
      "gminsights",
      "researchandmarkets",
      "thebusinessresearchcompany",
      "coherentmarketinsights",
      "dataintelo",
      "fortunebusinessinsights",
      "straitsresearch",
      "verifiedmarketreports",
      "marketresearchintellect",
      "marketresearchfuture",
      "futuremarketinsights",
      "technavio",
      "imarcgroup",
      // Official financial-disclosure / company-registry systems.
      "korea-dart",
      "krx-kind",
      "fss",
      "us-sec-edgar",
      "japan-edinet",
      "japan-tdnet",
      "japan-jpx",
      "uk-companieshouse",
      "uk-fca-nsm",
      "eu-esma",
      "germany-unternehmensregister",
      "france-inpi",
      "france-amf",
      "canada-sedarplus",
      "china-cninfo",
      "china-csrc",
      "india-mca",
      "india-sebi",
      "india-bse",
      "india-nse",
      "australia-asic",
      "australia-asx",
      "singapore-acra",
      "singapore-sgx",
      "hongkong-hkexnews",
      "switzerland-six",
      "netherlands-kvk",
    ]) {
      expect(ids.has(expected)).toBe(true);
    }
    expect(SOURCE_DOMAIN_REGISTRY.categories.financial_disclosure).toMatchObject({
      labelKo: "재무공시·공식 기업정보",
      labelEn: "Financial disclosure & official company records",
      credibilityTier: 1,
    });
  });

  test("rejects duplicate ids and duplicate domains", () => {
    const dupId = cloneRaw();
    const entries = dupId.entries as Array<Record<string, unknown>>;
    entries.push({ ...entries[0], domains: ["unique-id-test.example"] });
    const idCheck = validateSourceDomainRegistry(dupId);
    expect(idCheck.valid).toBe(false);
    expect(idCheck.errors.some((e) => e.includes("duplicate id"))).toBe(true);

    const dupDomain = cloneRaw();
    const dEntries = dupDomain.entries as Array<Record<string, unknown>>;
    dEntries.push({ ...dEntries[0], id: "dup-domain-entry", domains: ["kdi.re.kr"] });
    const domainCheck = validateSourceDomainRegistry(dupDomain);
    expect(domainCheck.valid).toBe(false);
    expect(domainCheck.errors.some((e) => e.includes("duplicate domain"))).toBe(true);
  });

  test("rejects domains with scheme, path, uppercase, port, or whitespace", () => {
    for (const bad of [
      "https://kdi.re.kr",
      "kdi.re.kr/path",
      "KDI.re.kr",
      "kdi.re.kr:443",
      "kdi re.kr",
      ".kdi.re.kr",
      "localhost",
    ]) {
      const raw = cloneRaw();
      const entries = raw.entries as Array<Record<string, unknown>>;
      entries[0] = { ...entries[0], domains: [bad] };
      const res = validateSourceDomainRegistry(raw);
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes("domains[0]"))).toBe(true);
    }
  });

  test("rejects unknown category, invalid markets, bad priority, missing labels and empty version", () => {
    const badCat = cloneRaw();
    (badCat.entries as Array<Record<string, unknown>>)[0].category = "blog";
    expect(validateSourceDomainRegistry(badCat).errors.some((e) => e.includes("category"))).toBe(true);

    const badMarket = cloneRaw();
    (badMarket.entries as Array<Record<string, unknown>>)[0].markets = ["domestic", "mars"];
    expect(validateSourceDomainRegistry(badMarket).errors.some((e) => e.includes("markets[1]"))).toBe(true);

    const emptyMarket = cloneRaw();
    (emptyMarket.entries as Array<Record<string, unknown>>)[0].markets = [];
    expect(validateSourceDomainRegistry(emptyMarket).valid).toBe(false);

    for (const priority of [0, 4, 1.5, "1"]) {
      const badPriority = cloneRaw();
      (badPriority.entries as Array<Record<string, unknown>>)[0].priority = priority;
      const res = validateSourceDomainRegistry(badPriority);
      expect(res.valid).toBe(false);
      expect(res.errors.some((e) => e.includes("priority"))).toBe(true);
    }

    const badName = cloneRaw();
    (badName.entries as Array<Record<string, unknown>>)[0].name = { ko: "KDI", en: "" };
    expect(validateSourceDomainRegistry(badName).errors.some((e) => e.includes(".name"))).toBe(true);

    const badVersion = cloneRaw();
    badVersion.version = "  ";
    expect(validateSourceDomainRegistry(badVersion).errors.some((e) => e.includes("version"))).toBe(true);

    const missingCategory = cloneRaw();
    delete (missingCategory.categories as Record<string, unknown>).trade_press;
    expect(validateSourceDomainRegistry(missingCategory).errors.some((e) => e.includes("trade_press"))).toBe(true);

    const missingEntryField = cloneRaw();
    (missingEntryField.entries as Array<Record<string, unknown>>)[0].id = "";
    expect(validateSourceDomainRegistry(missingEntryField).valid).toBe(false);
  });

  test("loadSourceDomainRegistry throws with the error list on invalid input", () => {
    const raw = cloneRaw();
    (raw.entries as Array<Record<string, unknown>>)[0].priority = 9;
    expect(() => loadSourceDomainRegistry(raw)).toThrow(/Invalid source domain registry/);
    expect(loadSourceDomainRegistry(rawRegistry)).toBe(rawRegistry as unknown as SourceDomainRegistry);
  });
});

describe("s1-source-domains lookups", () => {
  test("normalizeHost handles URLs, www, ports, trailing dots and casing", () => {
    expect(normalizeHost("KDI.RE.KR")).toBe("kdi.re.kr");
    expect(normalizeHost("https://www.kdi.re.kr/report/1")).toBe("www.kdi.re.kr");
    expect(normalizeHost("securities.miraeasset.com:443")).toBe("securities.miraeasset.com");
    expect(normalizeHost("kdi.re.kr.")).toBe("kdi.re.kr");
    expect(normalizeHost("")).toBe("");
  });

  test("findDomainEntry matches exact and subdomain hosts, returns null for unknown", () => {
    expect(findDomainEntry("kdi.re.kr")?.id).toBe("kdi");
    expect(findDomainEntry("www.kdi.re.kr")?.id).toBe("kdi");
    expect(findDomainEntry("securities.miraeasset.com")?.id).toBe("broker-miraeasset");
    expect(findDomainEntry("research.securities.miraeasset.com")?.id).toBe("broker-miraeasset");
    expect(findDomainEntry("notkdi.re.kr")).toBeNull();
    expect(findDomainEntry("example.com")).toBeNull();
    expect(hostMatchesDomain("www.kdi.re.kr", "kdi.re.kr")).toBe(true);
    expect(hostMatchesDomain("notkdi.re.kr", "kdi.re.kr")).toBe(false);
  });

  test("most specific domain match wins when entries overlap", () => {
    const registry: SourceDomainRegistry = {
      version: "test",
      categories: SOURCE_DOMAIN_REGISTRY.categories,
      entries: [
        {
          id: "parent",
          name: { ko: "Parent", en: "Parent" },
          domains: ["example.com"],
          markets: ["global"],
          category: "generic_web",
          priority: 1,
        },
        {
          id: "child",
          name: { ko: "Child", en: "Child" },
          domains: ["research.example.com"],
          markets: ["global"],
          category: "research_institute",
          priority: 3,
        },
      ],
    };
    expect(findDomainEntry("research.example.com", registry)?.id).toBe("child");
    expect(findDomainEntry("www.example.com", registry)?.id).toBe("parent");
  });

  test("categoryForHost / credibilityTierForHost map registered and unknown hosts", () => {
    expect(categoryForHost("kdi.re.kr")).toBe("research_institute");
    expect(categoryForHost("www.bok.or.kr")).toBe("government_official");
    expect(categoryForHost("securities.miraeasset.com")).toBe("broker_research");
    expect(categoryForHost("www.gminsights.com")).toBe("market_research");
    expect(categoryForHost("www.sec.gov")).toBe("financial_disclosure");
    expect(categoryForHost("dart.fss.or.kr")).toBe("financial_disclosure");
    expect(categoryForHost("kind.krx.co.kr")).toBe("financial_disclosure");
    expect(categoryForHost("company-information.service.gov.uk")).toBe("financial_disclosure");
    expect(categoryForHost("unknown.example.com")).toBe("generic_web");
    expect(credibilityTierForHost("bok.or.kr")).toBe(1);
    expect(credibilityTierForHost("sec.gov")).toBe(1);
    expect(credibilityTierForHost("kdi.re.kr")).toBe(2);
    expect(credibilityTierForHost("securities.miraeasset.com")).toBe(3);
    expect(credibilityTierForHost("reuters.com")).toBe(4);
    expect(credibilityTierForHost("unknown.example.com")).toBe(5);
    expect(credibilityTierForCategory("market_research")).toBe(3);
    expect(categoryMeta("research_institute").labelEn).toContain("Research");
  });

  test("domainsForMarket filters by market/category/priority and respects limit", () => {
    const domestic = domainsForMarket("domestic");
    expect(domestic).toContain("kdi.re.kr");
    expect(domestic).not.toContain("iea.org");
    expect(domestic).not.toContain("statista.com");

    const global = domainsForMarket("global");
    expect(global).toContain("iea.org");
    expect(global).toContain("kdi.re.kr");
    expect(global).not.toContain("bok.or.kr");

    const brokers = domainsForMarket("domestic", ["broker_research"]);
    expect(brokers).toContain("securities.miraeasset.com");
    expect(brokers).not.toContain("kdi.re.kr");

    const limited = domainsForMarket("domestic", ["government_official"], 2);
    expect(limited).toHaveLength(2);
    for (const d of limited) {
      expect(["bok.or.kr", "kosis.kr", "kostat.go.kr", "motie.go.kr", "kotra.or.kr", "customs.go.kr"]).toContain(d);
    }

    const priorityOrder = entriesForMarket("domestic", ["government_official"]).map((e) => e.priority);
    expect([...priorityOrder].sort((a, b) => a - b)).toEqual(priorityOrder);
    expect(domainsForMarket("domestic", [])).toEqual([]);
  });

  test("domainsFromUrls normalizes hosts, matches registry base domains first, dedupes and caps", () => {
    expect(registryDomainForHost("https://www.kdi.re.kr/report/1")).toBe("kdi.re.kr");
    expect(registryDomainForHost("research.kdi.re.kr")).toBe("kdi.re.kr");
    expect(registryDomainForHost("https://www.gminsights.com/ko/industry-analysis/x")).toBe("gminsights.com");
    expect(registryDomainForHost("unknown.example.com")).toBeNull();

    const derived = domainsFromUrls(
      [
        "https://www.example.com/report?utm_source=x",
        "https://www.gminsights.com/ko/industry-analysis/railway-signaling-system-market",
        "https://sub.example.com/other",
        "https://www.sec.gov/cgi-bin/browse-edgar",
        "https://www.example.com/second",
        null,
        "",
      ],
      8,
    );
    expect(derived).toEqual(["gminsights.com", "sec.gov", "example.com", "sub.example.com"]);
    // registered domains stay first under a tight cap
    expect(domainsFromUrls(["https://example.com/a", "https://www.sec.gov/x"], 1)).toEqual(["sec.gov"]);
    expect(domainsFromUrls(["https://example.com/a"], 0)).toEqual([]);
    expect(domainsFromUrls(null)).toEqual([]);
  });

  test("registry is a hint only — unknown hosts still get a category/tier, never a rejection", () => {
    const unknown = "some-unregistered-blog.example";
    expect(findDomainEntry(unknown)).toBeNull();
    expect(categoryForHost(unknown)).toBe("generic_web");
    expect(credibilityTierForHost(unknown)).toBe(5);
  });
});
