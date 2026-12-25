// @version 1.0.0
/**
 * SEC EDGAR adapter (design §4.5, OV-F-11): host allowlist, UA validation,
 * 10 req/s token bucket + 429/503 Retry-After backoff, submissions pagination,
 * cache TTL 24h/30d (+304 touch), request budget, accession URL builder,
 * taxonomy whitelist/accounting standard, fact selection precedence,
 * offline fixture structure.
 */
import { describe, expect, test } from "bun:test";
import {
  MemoryCacheStore,
  SecEdgarClient,
  SecEdgarError,
  TokenBucketRateLimiter,
  accessionNoDashes,
  assertAllowedSecUrl,
  buildFilingIndexUrl,
  companyConceptUrl,
  companyFactsUrl,
  deriveAccountingStandard,
  isAllowedFactTaxonomy,
  isValidSecUserAgent,
  normalizeAccession,
  resolveCacheTtlSeconds,
  resolveSecUserAgent,
  selectPreferredFact,
  submissionsUrl,
  type SecFetcher,
} from "../../app/web-next/lib/sec-edgar-client.ts";
import { readSecFixtureJson } from "./helpers/overseas-fixture-db.ts";

const UA = "Example App 1.0 (data-ops@example.com)";

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json", ...(init.headers as Record<string, string> | undefined) },
    ...init,
  });
}

describe("sec-edgar-client — hosts, URLs, UA", () => {
  test("allowed hosts only (data.sec.gov/www.sec.gov/sec.gov) over https", () => {
    for (const ok of [
      "https://data.sec.gov/submissions/CIK0000320193.json",
      "https://www.sec.gov/Archives/edgar/data/320193/x.htm",
      "https://sec.gov/",
    ]) {
      expect(assertAllowedSecUrl(ok).hostname).toMatch(/(^|\.)sec\.gov$/);
    }
    for (const bad of [
      "http://data.sec.gov/submissions/CIK0000320193.json",
      "https://evil.example/submissions",
      "https://data.sec.gov.evil.example/x",
      "https://www.sec.gov@evil.example/x",
    ]) {
      expect(() => assertAllowedSecUrl(bad)).toThrow(SecEdgarError);
    }
  });

  test("endpoint URL builders and accession/filing URL builder", () => {
    expect(submissionsUrl("320193")).toBe("https://data.sec.gov/submissions/CIK0000320193.json");
    expect(companyFactsUrl("0000320193")).toBe("https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json");
    expect(companyConceptUrl("320193", "us-gaap", "Revenues")).toBe(
      "https://data.sec.gov/api/xbrl/companyconcept/CIK0000320193/us-gaap/Revenues.json",
    );
    expect(normalizeAccession("000032019324000123")).toBe("0000320193-24-000123");
    expect(normalizeAccession("0000320193-24-000123")).toBe("0000320193-24-000123");
    expect(accessionNoDashes("0000320193-24-000123")).toBe("000032019324000123");
    expect(buildFilingIndexUrl("320193", "0000320193-24-000123")).toBe(
      "https://www.sec.gov/Archives/edgar/data/320193/000032019324000123/0000320193-24-000123-index.htm",
    );
    expect(() => normalizeAccession("not-an-accession")).toThrow(SecEdgarError);
    expect(() => submissionsUrl("abc")).toThrow(SecEdgarError);
  });

  test("UA template/contact validation blocks fetch without leaking the value", () => {
    expect(isValidSecUserAgent(UA)).toBe(true);
    expect(isValidSecUserAgent("Example App 1.0 https://example.com/contact")).toBe(true);
    expect(isValidSecUserAgent("Example App 1.0")).toBe(false);
    expect(isValidSecUserAgent("")).toBe(false);

    expect(resolveSecUserAgent({}).ok).toBe(false);
    expect(resolveSecUserAgent({ CO_NEWBIZ_SEC_USER_AGENT: "bad ua" })).toMatchObject({
      ok: false,
      reason: "UA config missing/invalid",
    });
    expect(resolveSecUserAgent({ CO_NEWBIZ_SEC_USER_AGENT: UA })).toEqual({
      ok: true,
      userAgent: UA,
      configKey: "CO_NEWBIZ_SEC_USER_AGENT",
    });

    const malformedUa = "bad-secret-value-without-contact";
    let thrown: unknown = null;
    try {
      new SecEdgarClient({ env: { CO_NEWBIZ_SEC_USER_AGENT: malformedUa } });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(SecEdgarError);
    expect((thrown as SecEdgarError).reasonCode).toBe("FETCH_FAILED");
    expect((thrown as SecEdgarError).detail).toContain("CO_NEWBIZ_SEC_USER_AGENT");
    expect((thrown as SecEdgarError).detail).not.toContain(malformedUa);
  });

  test("fetcher receives the validated UA header; host-rejected URLs never call the fetcher", async () => {
    let calls = 0;
    let sentUa = "";
    const fetcher: SecFetcher = async (_url, init) => {
      calls += 1;
      sentUa = init.headers?.["User-Agent"] ?? "";
      return jsonResponse({ ok: true });
    };
    const client = new SecEdgarClient({ userAgent: UA, fetcher });
    const res = await client.request("https://data.sec.gov/test.json");
    expect(res.status).toBe(200);
    expect(sentUa).toBe(UA);
    expect(calls).toBe(1);
    await expect(client.request("https://evil.example/test.json")).rejects.toThrow(SecEdgarError);
    expect(calls).toBe(1);
  });

  test("redirect to a non-allowlisted host is refused", async () => {
    const fetcher: SecFetcher = async () =>
      new Response(null, { status: 302, headers: { location: "https://evil.example/steal" } });
    const client = new SecEdgarClient({ userAgent: UA, fetcher });
    await expect(client.request("https://data.sec.gov/redirect")).rejects.toThrow(SecEdgarError);
  });
});

describe("sec-edgar-client — rate limiting, retry/backoff, budget", () => {
  test("token bucket is 10/s burst 10 and caps a higher configured rate at 10", async () => {
    let now = 0;
    const waits: number[] = [];
    const clock = {
      now: () => now,
      sleep: async (ms: number) => {
        waits.push(ms);
        now += ms;
      },
    };
    const limiter = new TokenBucketRateLimiter({ ratePerSecond: 50, burst: 50, clock });
    expect(limiter.ratePerSecond).toBe(10);
    expect(limiter.burst).toBe(10);
    for (let i = 0; i < 10; i++) await limiter.acquire();
    expect(waits).toEqual([]);
    await limiter.acquire();
    expect(waits.length).toBe(1);
    expect(waits[0]).toBe(100);
  });

  test("429 honours Retry-After seconds and succeeds on retry", async () => {
    let now = 0;
    const waits: number[] = [];
    const clock = {
      now: () => now,
      sleep: async (ms: number) => {
        waits.push(ms);
        now += ms;
      },
    };
    let calls = 0;
    const fetcher: SecFetcher = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("slow down", { status: 429, headers: { "retry-after": "2" } });
      }
      return jsonResponse({ cik: 320193, facts: {} });
    };
    const client = new SecEdgarClient({ userAgent: UA, fetcher, clock });
    const result = await client.request("https://data.sec.gov/api/xbrl/companyfacts/CIK0000320193.json");
    expect(result.status).toBe(200);
    expect(calls).toBe(2);
    expect(waits).toEqual([2000]);
  });

  test("503 Retry-After HTTP-date is respected and capped at 60s; exhaust → FETCH_RATE_LIMITED", async () => {
    let now = Date.parse("2026-12-15T00:00:00Z");
    const waits: number[] = [];
    const clock = {
      now: () => now,
      sleep: async (ms: number) => {
        waits.push(ms);
        now += ms;
      },
    };
    let calls = 0;
    const fetcher: SecFetcher = async () => {
      calls += 1;
      const date = new Date(Date.parse("2026-12-15T00:05:00Z")).toUTCString();
      return new Response("busy", { status: 503, headers: { "retry-after": date } });
    };
    const client = new SecEdgarClient({ userAgent: UA, fetcher, clock, maxRetries: 2 });
    let err: unknown = null;
    try {
      await client.request("https://data.sec.gov/x");
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(SecEdgarError);
    expect((err as SecEdgarError).reasonCode).toBe("FETCH_RATE_LIMITED");
    expect(calls).toBe(3);
    expect(waits.every((w) => w <= 60_000)).toBe(true);
  });

  test("per-run request budget exhaustion → REQUEST_BUDGET_EXHAUSTED", async () => {
    const fetcher: SecFetcher = async () => jsonResponse({ facts: {} });
    const client = new SecEdgarClient({ userAgent: UA, fetcher, maxRequestsPerRun: 1 });
    await client.fetchCompanyFacts("320193");
    expect(client.requestCost).toBe(1);
    await expect(client.fetchCompanyFacts("320194")).rejects.toMatchObject({
      reasonCode: "REQUEST_BUDGET_EXHAUSTED",
    });
  });
});

describe("sec-edgar-client — submissions pagination, cache TTL, concept", () => {
  test("submissions files[] pages are fetched and merged into additionalFiles", async () => {
    const primary = readSecFixtureJson("submissions.json");
    const page = readSecFixtureJson("submissions-page-001.json");
    const seen: string[] = [];
    const fetcher: SecFetcher = async (url) => {
      seen.push(url);
      if (url === submissionsUrl("320193")) return jsonResponse(primary);
      if (url.endsWith("/CIK0000320193-submissions-001.json")) return jsonResponse(page);
      return new Response("not found", { status: 404 });
    };
    const client = new SecEdgarClient({ userAgent: UA, fetcher });
    const result = await client.fetchSubmissions("320193");
    expect(seen).toEqual([
      "https://data.sec.gov/submissions/CIK0000320193.json",
      "https://data.sec.gov/submissions/CIK0000320193-submissions-001.json",
    ]);
    expect(result.additionalFiles.length).toBe(1);
    expect(result.additionalFiles[0].name).toBe("CIK0000320193-submissions-001.json");
    expect((result.additionalFiles[0].data as { form: string[] }).form).toEqual(["10-K", "10-K"]);
  });

  test("unsafe pagination filename is refused before fetching", async () => {
    const fetcher: SecFetcher = async () =>
      jsonResponse({ filings: { recent: {}, files: [{ name: "../evil.json" }] } });
    const client = new SecEdgarClient({ userAgent: UA, fetcher });
    await expect(client.fetchSubmissions("320193")).rejects.toMatchObject({ reasonCode: "UNPARSEABLE_FILING" });
  });

  test("cache TTLs: index 24h, companyfacts/companyconcept 30d; 304 refreshes fetched_at only", async () => {
    expect(resolveCacheTtlSeconds("index")).toBe(86_400);
    expect(resolveCacheTtlSeconds("companyfacts")).toBe(30 * 86_400);
    expect(resolveCacheTtlSeconds("companyconcept")).toBe(30 * 86_400);

    let now = Date.parse("2026-12-15T00:00:00Z");
    const clock = { now: () => now, sleep: async () => {} };
    const store = new MemoryCacheStore();
    const facts = readSecFixtureJson("companyfacts-us-gaap.json");
    let calls = 0;
    let sawConditional = false;
    const fetcher: SecFetcher = async (_url, init) => {
      calls += 1;
      const headers = init.headers ?? {};
      if (headers["If-None-Match"]) {
        sawConditional = true;
        return new Response(null, { status: 304, headers: { etag: '"v1"' } });
      }
      return jsonResponse(facts, { headers: { etag: '"v1"' } });
    };
    const client = new SecEdgarClient({ userAgent: UA, fetcher, clock, cache: store });
    const first = await client.fetchCompanyFacts("320193");
    expect(first.fromCache).toBe(false);
    expect(calls).toBe(1);
    const cachedRow = store.get("seed_src_sec_edgar", "companyfacts:0000320193")!;
    expect(Date.parse(cachedRow.expires_at) - Date.parse(cachedRow.fetched_at)).toBe(30 * 86_400 * 1000);

    // Within 30 days → cache hit, no network.
    now += 10 * 86_400 * 1000;
    const second = await client.fetchCompanyFacts("320193");
    expect(second.fromCache).toBe(true);
    expect(calls).toBe(1);

    // After expiry → conditional request; 304 keeps payload, refreshes fetched_at.
    now += 25 * 86_400 * 1000;
    const third = await client.fetchCompanyFacts("320193");
    expect(third.fromCache).toBe(true);
    expect(sawConditional).toBe(true);
    expect(calls).toBe(2);
    expect((third.data as { entityName: string }).entityName).toBe("EXAMPLE CORP");
    const touched = store.get("seed_src_sec_edgar", "companyfacts:0000320193")!;
    expect(touched.fetched_at).toBe(new Date(now).toISOString());
    expect(touched.payload_json).toBe(cachedRow.payload_json);
  });

  test("companyconcept endpoint returns the concept payload", async () => {
    const concept = readSecFixtureJson("companyconcept.json");
    let requested = "";
    const fetcher: SecFetcher = async (url) => {
      requested = url;
      return jsonResponse(concept);
    };
    const client = new SecEdgarClient({ userAgent: UA, fetcher });
    const res = await client.fetchCompanyConcept("320193", "us-gaap", "Revenues");
    expect(requested).toBe("https://data.sec.gov/api/xbrl/companyconcept/CIK0000320193/us-gaap/Revenues.json");
    expect((res.data as { tag: string }).tag).toBe("Revenues");
  });
});

describe("sec-edgar-client — taxonomy whitelist and fact selection precedence", () => {
  test("accounting standard derived from whitelisted namespaces only", () => {
    expect(deriveAccountingStandard("us-gaap:Revenues")).toBe("US_GAAP");
    expect(deriveAccountingStandard("ifrs-full:Revenue")).toBe("IFRS");
    expect(deriveAccountingStandard("srt:ProductOrServiceAxis")).toBeNull();
    expect(deriveAccountingStandard("custom:Foo")).toBeNull();
    expect(isAllowedFactTaxonomy("us-gaap:Revenues")).toBe(true);
    expect(isAllowedFactTaxonomy("ifrs-full:Revenue")).toBe(true);
    expect(isAllowedFactTaxonomy("dei:EntityCentralIndexKey")).toBe(false);
  });

  test("fact selection: latest filed, then form priority, then frame, then dimensionless", () => {
    const old10k = { val: 1, form: "10-K", filed: "2024-02-01", frame: "CY2023" };
    const new10q = { val: 2, form: "10-Q", filed: "2024-11-01", frame: "CY2024Q3" };
    expect(selectPreferredFact([old10k, new10q])).toBe(new10q);

    const sameDay10q = { val: 3, form: "10-Q", filed: "2025-02-01" };
    const sameDay10k = { val: 4, form: "10-K", filed: "2025-02-01" };
    expect(selectPreferredFact([sameDay10q, sameDay10k])).toBe(sameDay10k);

    const frameMatch = { val: 5, form: "10-K", filed: "2025-02-01", frame: "CY2024" };
    const frameOther = { val: 6, form: "10-K", filed: "2025-02-01", frame: "CY2023" };
    expect(selectPreferredFact([frameOther, frameMatch], { expectedFrame: "CY2024" })).toBe(frameMatch);

    const dim = { val: 7, form: "10-K", filed: "2025-02-01", dimensions: [{ axis: "a", member: "b" }] };
    const noDim = { val: 8, form: "10-K", filed: "2025-02-01", dimensions: [] };
    expect(selectPreferredFact([dim, noDim])).toBe(noDim);
    expect(selectPreferredFact([])).toBeNull();
  });

  test("offline fixtures carry the required realistic shapes", () => {
    const us = readSecFixtureJson("companyfacts-us-gaap.json") as {
      facts: Record<string, Record<string, { units: Record<string, unknown[]> }>>;
    };
    expect(us.facts["us-gaap"].Revenues.units.USD.length).toBeGreaterThan(3);
    expect(us.facts["dei"].CurrentFiscalYearEndDate).toBeTruthy();
    expect(us.facts["custom"]).toBeTruthy();
    const ifrs = readSecFixtureJson("companyfacts-ifrs.json") as {
      facts: Record<string, Record<string, { units: Record<string, unknown[]> }>>;
    };
    expect(ifrs.facts["ifrs-full"].Revenue.units.EUR.length).toBe(2);
    expect(ifrs.facts["ifrs-full"].Revenue.units.GBP.length).toBe(1);
    expect(ifrs.facts["ifrs-full"].ProfitLoss.units.EUR.length).toBe(2);
    const concept = readSecFixtureJson("companyconcept.json") as { units: { USD: unknown[] } };
    expect(concept.units.USD.length).toBe(2);
  });
});
