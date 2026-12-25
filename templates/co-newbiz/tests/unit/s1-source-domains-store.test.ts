// @version 1.0.0
/**
 * DB-backed source-domain registry store + runtime loader tests:
 * listing/filtering/paging, create/update/deactivate validation and duplicate
 * guards, candidate suggestions from market_external_reference, active-only
 * runtime loader, JSON fallback and cache invalidation.
 */
import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import rawRegistry from "../../app/web-next/lib/s1-source-domains.json";
import { SOURCE_DOMAIN_REGISTRY } from "../../app/web-next/lib/s1-source-domains.ts";
import { splitSqlStatements } from "../../db/migrate.ts";
import {
  type SourceDomainErrorStatus,
  SourceDomainStoreError,
  createSourceDomain,
  getActiveSourceDomainRegistry,
  getSourceDomain,
  invalidateSourceDomainRegistryCache,
  listSourceDomains,
  sourceDomainCandidates,
  updateSourceDomain,
} from "../../app/web-next/lib/s1-source-domains-store.ts";

const MIGRATION_SQL = readFileSync(
  join(import.meta.dirname, "..", "..", "db", "migrations", "0223_s1_source_domains.sql"),
  "utf-8",
);

function seededDb(): Database {
  const db = new Database(":memory:");
  for (const statement of splitSqlStatements(MIGRATION_SQL)) db.run(statement);
  return db;
}

function addExternalReferenceTable(db: Database): void {
  db.run(
    `CREATE TABLE market_external_reference (
       id TEXT PRIMARY KEY,
       source_label TEXT,
       source_url TEXT,
       created_at TEXT,
       superseded_at TEXT
     )`,
  );
}

function insertRef(
  db: Database,
  id: string,
  sourceUrl: string | null,
  sourceLabel: string | null,
  createdAt: string,
  supersededAt: string | null = null,
): void {
  db.run(
    "INSERT INTO market_external_reference (id, source_url, source_label, created_at, superseded_at) VALUES (?,?,?,?,?)",
    [id, sourceUrl, sourceLabel, createdAt, supersededAt],
  );
}

function expectStoreError(fn: () => unknown, status: SourceDomainErrorStatus, code: string): SourceDomainStoreError {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(SourceDomainStoreError);
  const err = caught as SourceDomainStoreError;
  expect(err.status).toBe(status);
  expect(err.code).toBe(code);
  return err;
}

describe("store list/get", () => {
  test("lists all 101 seed entries with parsed shapes, total and filters", () => {
    const db = seededDb();
    const all = listSourceDomains(db);
    expect(all.total).toBe(101);
    expect(all.items).toHaveLength(101);
    const kdi = all.items.find((item) => item.id === "kdi");
    expect(kdi).toMatchObject({
      id: "kdi",
      name_ko: "한국개발연구원",
      name_en: "KDI",
      site_url: null,
      domains: ["kdi.re.kr"],
      category: "research_institute",
      markets: ["domestic", "global"],
      priority: 1,
      active: true,
      source: "seed",
      notes: null,
      created_by: null,
      updated_by: null,
    });

    expect(listSourceDomains(db, { category: "financial_disclosure" }).total).toBe(27);
    const domestic = listSourceDomains(db, { market: "domestic" });
    const expectedDomestic = rawRegistry.entries.filter((e) => e.markets.includes("domestic")).length;
    expect(domestic.total).toBe(expectedDomestic);
    expect(domestic.items.every((item) => item.markets.includes("domestic"))).toBe(true);

    const dart = listSourceDomains(db, { q: "dart" });
    expect(dart.items.map((i) => i.id)).toContain("korea-dart");
    const paged = listSourceDomains(db, { limit: 2, offset: 1 });
    expect(paged.items).toHaveLength(2);
    expect(paged.total).toBe(101);
    expect(listSourceDomains(db, { active: false }).total).toBe(0);
    expect(listSourceDomains(db, { active: true }).total).toBe(101);
  });

  test("invalid list filter throws 400 invalid_filter", () => {
    const db = seededDb();
    expectStoreError(() => listSourceDomains(db, { category: "bogus" }), 400, "invalid_filter");
    expectStoreError(() => listSourceDomains(db, { market: "bogus" }), 400, "invalid_filter");
  });

  test("getSourceDomain returns entry or null", () => {
    const db = seededDb();
    expect(getSourceDomain(db, "korea-dart")?.domains).toEqual(["dart.fss.or.kr", "opendart.fss.or.kr"]);
    expect(getSourceDomain(db, "missing")).toBeNull();
  });
});

describe("store create/update", () => {
  test("creates an admin entry with actor/timestamps and normalized domains", () => {
    const db = seededDb();
    const now = "2026-12-16T01:02:03.000Z";
    const item = createSourceDomain(
      db,
      {
        id: "custom-research",
        name_ko: "커스텀 리서치",
        name_en: "Custom Research",
        site_url: "https://www.custom-research.com/about",
        domains: ["https://Custom-Research.com/reports", "cdn.custom-research.com"],
        category: "market_research",
        markets: ["global"],
        priority: 2,
        active: true,
        notes: "  added by admin  ",
      },
      "admin-1",
      { now },
    );
    expect(item).toMatchObject({
      id: "custom-research",
      name_ko: "커스텀 리서치",
      name_en: "Custom Research",
      site_url: "https://www.custom-research.com/about",
      domains: ["custom-research.com", "cdn.custom-research.com"],
      category: "market_research",
      markets: ["global"],
      priority: 2,
      active: true,
      source: "admin",
      notes: "added by admin",
      created_by: "admin-1",
      updated_by: "admin-1",
      created_at: now,
      updated_at: now,
    });
    expect(listSourceDomains(db).total).toBe(102);
  });

  test("derives a unique id when omitted and defaults markets/priority/active/source", () => {
    const db = seededDb();
    const first = createSourceDomain(
      db,
      {
        name_ko: "새 리서치",
        name_en: "New Research Hub",
        domains: ["new-research-hub.com"],
        category: "research_institute",
      },
      "admin-1",
      { now: "2026-12-16T00:00:00.000Z" },
    );
    expect(first.id).toBe("new-research-hub");
    expect(first.markets).toEqual(["global"]);
    expect(first.priority).toBe(3);
    expect(first.active).toBe(true);
    expect(first.source).toBe("admin");

    const second = createSourceDomain(
      db,
      {
        name_ko: "새 리서치2",
        name_en: "New Research Hub",
        domains: ["new-research-hub2.com"],
        category: "research_institute",
      },
      "admin-1",
    );
    expect(second.id).toBe("new-research-hub-2");
  });

  test("rejects invalid fields with 422 and details.errors", () => {
    const db = seededDb();
    const cases: Array<Record<string, unknown>> = [
      { id: "bad-domain", name_ko: "x", name_en: "x", domains: ["not a host"], category: "generic_web" },
      { id: "dup-domain", name_ko: "x", name_en: "x", domains: ["a.test.com", "a.test.com"], category: "generic_web" },
      { id: "bad-cat", name_ko: "x", name_en: "x", domains: ["a.test.com"], category: "bogus" },
      { id: "bad-priority", name_ko: "x", name_en: "x", domains: ["a.test.com"], category: "generic_web", priority: 4 },
      {
        id: "bad-markets",
        name_ko: "x",
        name_en: "x",
        domains: ["a.test.com"],
        category: "generic_web",
        markets: ["eu"],
      },
      {
        id: "bad-url",
        name_ko: "x",
        name_en: "x",
        domains: ["a.test.com"],
        category: "generic_web",
        site_url: "ftp://x.com",
      },
      { id: "bad-name", name_ko: " ", name_en: "x", domains: ["a.test.com"], category: "generic_web" },
      { id: "bad id!", name_ko: "x", name_en: "x", domains: ["a.test.com"], category: "generic_web" },
    ];
    for (const input of cases) {
      const err = expectStoreError(() => createSourceDomain(db, input, "admin-1"), 422, "invalid_source_domain");
      expect(Array.isArray(err.details?.errors)).toBe(true);
    }
    expect(listSourceDomains(db).total).toBe(101);
  });

  test("rejects duplicate id and duplicate domain across active and inactive entries with 409", () => {
    const db = seededDb();
    expectStoreError(
      () =>
        createSourceDomain(
          db,
          { id: "kdi", name_ko: "x", name_en: "x", domains: ["unique-x.com"], category: "generic_web" },
          "admin-1",
        ),
      409,
      "source_domain_id_exists",
    );
    const dup = expectStoreError(
      () =>
        createSourceDomain(
          db,
          { id: "copy-kdi", name_ko: "x", name_en: "x", domains: ["kdi.re.kr"], category: "generic_web" },
          "admin-1",
        ),
      409,
      "source_domain_duplicate_domain",
    );
    expect(dup.details).toEqual({ domain: "kdi.re.kr", existing_id: "kdi" });

    // Inactive entries still reserve their domain (single source of truth).
    updateSourceDomain(db, "kiet", { active: false }, "admin-1");
    expectStoreError(
      () =>
        createSourceDomain(
          db,
          { id: "copy-kiet", name_ko: "x", name_en: "x", domains: ["kiet.re.kr"], category: "generic_web" },
          "admin-1",
        ),
      409,
      "source_domain_duplicate_domain",
    );
  });

  test("updates fields, soft-deactivates and keeps audit actor fields", () => {
    const db = seededDb();
    const updated = updateSourceDomain(
      db,
      "kdi",
      { name_en: "KDI Korea", priority: 2, notes: "updated", site_url: "https://www.kdi.re.kr/" },
      "admin-2",
      { now: "2026-12-16T02:00:00.000Z" },
    );
    expect(updated).toMatchObject({
      id: "kdi",
      name_en: "KDI Korea",
      priority: 2,
      notes: "updated",
      site_url: "https://www.kdi.re.kr/",
      active: true,
      source: "seed",
      created_by: null,
      updated_by: "admin-2",
      created_at: "2026-12-15T00:00:00.000Z",
      updated_at: "2026-12-16T02:00:00.000Z",
    });

    const deactivated = updateSourceDomain(db, "kdi", { active: false }, "admin-2", {
      now: "2026-12-16T03:00:00.000Z",
    });
    expect(deactivated.active).toBe(false);
    expect(listSourceDomains(db, { active: true }).total).toBe(100);
    expect(listSourceDomains(db, { active: false }).items.map((i) => i.id)).toEqual(["kdi"]);

    // Updating with its own current domain is allowed.
    expect(updateSourceDomain(db, "kdi", { domains: ["kdi.re.kr"] }, "admin-2").domains).toEqual(["kdi.re.kr"]);
  });

  test("update validation: 404 unknown, 409 duplicate domain, 422 invalid values", () => {
    const db = seededDb();
    expectStoreError(() => updateSourceDomain(db, "missing", { name_en: "x" }, "a"), 404, "not_found");
    expectStoreError(
      () => updateSourceDomain(db, "kdi", { domains: ["kiet.re.kr"] }, "a"),
      409,
      "source_domain_duplicate_domain",
    );
    expectStoreError(() => updateSourceDomain(db, "kdi", { category: "bogus" }, "a"), 422, "invalid_source_domain");
    expectStoreError(() => updateSourceDomain(db, "kdi", { priority: undefined }, "a"), 422, "invalid_source_domain");
    expectStoreError(() => updateSourceDomain(db, "kdi", { active: "yes" }, "a"), 422, "invalid_source_domain");
  });
});

describe("candidate suggestions", () => {
  test("groups unregistered external-reference domains, excludes registered/generic/private and suggests fields", () => {
    const db = seededDb();
    addExternalReferenceTable(db);
    insertRef(db, "r1", "https://www.newresearch.com/report-a", "New Research", "2026-12-01T00:00:00.000Z");
    insertRef(
      db,
      "r2",
      "https://newresearch.com/report-b",
      "New Research Ltd",
      "2026-12-02T00:00:00.000Z",
      "2026-12-03T00:00:00.000Z",
    );
    insertRef(db, "r3", "https://alphametrics.io/market", "Alpha Metrics", "2026-12-04T00:00:00.000Z");
    insertRef(db, "r4", "https://www.gminsights.com/report", "Global Market Insights", "2026-12-05T00:00:00.000Z");
    insertRef(db, "r5", "https://google.com/search?q=market", "Google", "2026-12-05T00:00:00.000Z");
    insertRef(db, "r6", "https://192.168.0.10/report", "Private", "2026-12-05T00:00:00.000Z");
    insertRef(db, "r7", "not a url", "Bad", "2026-12-05T00:00:00.000Z");
    insertRef(db, "r8", null, null, "2026-12-05T00:00:00.000Z");

    const candidates = sourceDomainCandidates(db);
    expect(candidates.map((c) => c.domain)).toEqual(["newresearch.com", "alphametrics.io"]);
    const first = candidates[0];
    expect(first).toMatchObject({
      domain: "newresearch.com",
      count: 2,
      sample_url: "https://www.newresearch.com/report-a",
      source_label: "New Research",
      last_seen_at: "2026-12-02T00:00:00.000Z",
      suggested_id: "newresearch",
      suggested_name_ko: "New Research",
      suggested_name_en: "New Research",
      suggested_category: "market_research",
      suggested_markets: ["global"],
      suggested_priority: 3,
    });
    expect(candidates[1]).toMatchObject({
      domain: "alphametrics.io",
      count: 1,
      source_label: "Alpha Metrics",
      suggested_id: "alphametrics",
    });

    // Inactive registry rows still exclude their domains.
    updateSourceDomain(db, "kdi", { active: false }, "a");
    insertRef(db, "r9", "https://www.kdi.re.kr/report", "KDI", "2026-12-06T00:00:00.000Z");
    expect(sourceDomainCandidates(db).map((c) => c.domain)).not.toContain("kdi.re.kr");
  });

  test("returns [] when market_external_reference table is absent and uses static registry when domain table is empty", () => {
    const bare = new Database(":memory:");
    expect(sourceDomainCandidates(bare)).toEqual([]);

    const db = new Database(":memory:");
    addExternalReferenceTable(db);
    insertRef(db, "r1", "https://www.statista.com/x", "Statista", "2026-12-01T00:00:00.000Z");
    insertRef(db, "r2", "https://fresh-source.com/x", "Fresh Source", "2026-12-01T00:00:00.000Z");
    const candidates = sourceDomainCandidates(db);
    expect(candidates.map((c) => c.domain)).toEqual(["fresh-source.com"]);
  });
});

describe("runtime registry loader", () => {
  test("falls back to the shipped JSON registry when the table is missing or empty", () => {
    invalidateSourceDomainRegistryCache();
    const bare = new Database(":memory:");
    const fromMissing = getActiveSourceDomainRegistry(bare);
    expect(fromMissing.version).toBe(SOURCE_DOMAIN_REGISTRY.version);
    expect(fromMissing.entries).toHaveLength(101);

    const empty = new Database(":memory:");
    empty.run(
      `CREATE TABLE s1_source_domain (
         id TEXT PRIMARY KEY, name_ko TEXT, name_en TEXT, site_url TEXT, domains_json TEXT, category TEXT,
         markets_json TEXT, priority INTEGER, active INTEGER, source TEXT, notes TEXT, created_by TEXT,
         updated_by TEXT, created_at TEXT, updated_at TEXT)`,
    );
    const fromEmpty = getActiveSourceDomainRegistry(empty);
    expect(fromEmpty.version).toBe(SOURCE_DOMAIN_REGISTRY.version);
    expect(fromEmpty.entries).toHaveLength(101);
  });

  test("reads active rows only (deactivated seed dropped, added admin entry included)", () => {
    const db = seededDb();
    invalidateSourceDomainRegistryCache();
    const initial = getActiveSourceDomainRegistry(db);
    expect(initial.version.startsWith("db:")).toBe(true);
    expect(initial.entries).toHaveLength(101);
    expect(initial.entries.some((e) => e.id === "kdi")).toBe(true);

    updateSourceDomain(db, "kdi", { active: false }, "admin-1");
    createSourceDomain(
      db,
      {
        id: "admin-entry",
        name_ko: "관리자 등록",
        name_en: "Admin Entry",
        domains: ["admin-entry.com"],
        category: "market_research",
        markets: ["domestic"],
        priority: 1,
      },
      "admin-1",
    );
    const after = getActiveSourceDomainRegistry(db);
    expect(after.entries.some((e) => e.id === "kdi")).toBe(false);
    expect(after.entries.find((e) => e.id === "admin-entry")).toEqual({
      id: "admin-entry",
      name: { ko: "관리자 등록", en: "Admin Entry" },
      domains: ["admin-entry.com"],
      markets: ["domestic"],
      category: "market_research",
      priority: 1,
    });
    expect(after.entries).toHaveLength(101);
  });

  test("all rows deactivated yields an empty registry (no silent JSON resurrection)", () => {
    const db = seededDb();
    db.run("UPDATE s1_source_domain SET active = 0, updated_at = '2026-12-16T00:00:00.000Z'");
    invalidateSourceDomainRegistryCache();
    const registry = getActiveSourceDomainRegistry(db);
    expect(registry.entries).toEqual([]);
    expect(registry.version.startsWith("db:0:")).toBe(true);
  });

  test("cache is invalidated by writes and by explicit invalidation", () => {
    const db = seededDb();
    invalidateSourceDomainRegistryCache();
    expect(getActiveSourceDomainRegistry(db).entries.find((e) => e.id === "kdi")?.name.en).toBe("KDI");
    // Direct SQL mutation without touching updated_at is invisible to the signature cache...
    db.run("UPDATE s1_source_domain SET name_en = 'KDI Changed' WHERE id = 'kdi'");
    expect(getActiveSourceDomainRegistry(db).entries.find((e) => e.id === "kdi")?.name.en).toBe("KDI");
    // ...until explicitly invalidated.
    invalidateSourceDomainRegistryCache();
    expect(getActiveSourceDomainRegistry(db).entries.find((e) => e.id === "kdi")?.name.en).toBe("KDI Changed");
  });
});
