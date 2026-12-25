// @version 1.0.0
/**
 * /admin/source-domains — S1 source-domain registry admin UI (design
 * 2026-12-15-s1-search-source-acquisition W3). Client components are pinned
 * against their source (connected-apps-panel pattern), while the pure form
 * helpers and the ko/en locale parity run for real.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import {
  blankSourceDomainForm,
  buildSourceDomainPayload,
  candidateToSourceDomainForm,
  isValidDomainHost,
  itemToSourceDomainForm,
  normalizeSourceDomainCategories,
  parseDomainList,
} from "../../app/web-next/lib/admin-source-domains.ts";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";

const ROOT = "app/web-next";
const PAGE = readFileSync(`${ROOT}/app/admin/source-domains/page.tsx`, "utf8");
const LAYOUT = readFileSync(`${ROOT}/app/admin/source-domains/layout.tsx`, "utf8");
const SECTION = readFileSync(`${ROOT}/components/admin/SourceDomainsSection.tsx`, "utf8");
const FORM = readFileSync(`${ROOT}/components/admin/SourceDomainForm.tsx`, "utf8");
const NAV = readFileSync(`${ROOT}/lib/navigation.ts`, "utf8");
const APP_SHELL = readFileSync(`${ROOT}/components/AppShell.tsx`, "utf8");

const squash = (s: string) => s.replace(/\s+/g, " ");

type Catalog = Record<string, unknown>;

function catOf(catalog: Catalog, key: string): unknown {
  return key
    .split(".")
    .reduce<unknown>(
      (acc, k) => (acc !== null && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
      catalog,
    );
}

function hasKey(catalog: Catalog, key: string): boolean {
  return typeof catOf(catalog, key) === "string" && (catOf(catalog, key) as string).length > 0;
}

function leafPaths(node: unknown, prefix = ""): string[] {
  if (typeof node === "string") return [prefix];
  if (node && typeof node === "object") {
    return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) =>
      leafPaths(v, prefix ? `${prefix}.${k}` : k),
    );
  }
  return [];
}

function paramsOf(value: string): string[] {
  return [...value.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]).sort();
}

describe("source-domain form helpers", () => {
  test("parseDomainList normalizes schemes/paths, splits comma/newline and dedupes", () => {
    expect(parseDomainList(" HTTPS://WWW.KDI.RE.KR/path\nkdi.re.kr, www.kdi.re.kr;  ")).toEqual([
      "www.kdi.re.kr",
      "kdi.re.kr",
    ]);
    expect(parseDomainList("")).toEqual([]);
  });

  test("isValidDomainHost mirrors the registry host rule", () => {
    expect(isValidDomainHost("kdi.re.kr")).toBe(true);
    expect(isValidDomainHost("sub.example.co.uk")).toBe(true);
    expect(isValidDomainHost("localhost")).toBe(false);
    expect(isValidDomainHost("bad host.com")).toBe(false);
    expect(isValidDomainHost("example.com/path")).toBe(false);
  });

  test("create payload carries id when supplied; edit payload never sends id", () => {
    const form = {
      ...blankSourceDomainForm(),
      id: "custom_src",
      name_ko: "한국개발연구원",
      name_en: "KDI",
      site_url: "https://www.kdi.re.kr",
      domains: "www.kdi.re.kr, kdi.re.kr",
      category: "research_institute",
      markets: ["domestic" as const, "global" as const],
      priority: "1" as const,
      active: true,
      notes: "seed note",
    };
    const created = buildSourceDomainPayload(form, null);
    expect(created.ok).toBe(true);
    if (created.ok) {
      expect(created.payload.id).toBe("custom_src");
      expect(created.payload.domains).toEqual(["www.kdi.re.kr", "kdi.re.kr"]);
      expect(created.payload.priority).toBe(1);
      expect(created.payload.site_url).toBe("https://www.kdi.re.kr");
      expect(created.payload.notes).toBe("seed note");
    }
    const edited = buildSourceDomainPayload(form, "custom_src");
    expect(edited.ok).toBe(true);
    if (edited.ok) expect("id" in edited.payload).toBe(false);
  });

  test("empty optional fields become null (editable-clear) while a blank id is omitted", () => {
    const base = { ...blankSourceDomainForm(), name_ko: "N", name_en: "N", domains: "a.com" };
    const res = buildSourceDomainPayload({ ...base, id: " ", site_url: " ", notes: " " }, null);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect("id" in res.payload).toBe(false);
      expect(res.payload.site_url).toBeNull();
      expect(res.payload.notes).toBeNull();
    }
  });

  test("normalizeSourceDomainCategories accepts the fixed contract and the live snake_case + key-array shape", () => {
    expect(
      normalizeSourceDomainCategories({
        categories: {
          financial_disclosure: { labelKo: "재무공시", labelEn: "Financial disclosure", credibilityTier: 1 },
        },
      }),
    ).toEqual({
      financial_disclosure: { labelKo: "재무공시", labelEn: "Financial disclosure", credibilityTier: 1 },
    });
    expect(
      normalizeSourceDomainCategories({
        categories: ["government_official", "generic_web"],
        category_meta: {
          government_official: { label_ko: "정부", label_en: "Government", credibility_tier: 1 },
          generic_web: { label_ko: "일반 웹", label_en: "Generic web", credibility_tier: 5 },
        },
      }),
    ).toEqual({
      government_official: { labelKo: "정부", labelEn: "Government", credibilityTier: 1 },
      generic_web: { labelKo: "일반 웹", labelEn: "Generic web", credibilityTier: 5 },
    });
    expect(normalizeSourceDomainCategories({ categories: ["generic_web"] })).toEqual({});
  });

  test("client-side validation returns catalog error keys", () => {
    const base = { ...blankSourceDomainForm(), name_ko: "N", name_en: "N", domains: "a.com" };
    expect(buildSourceDomainPayload({ ...base, name_ko: " " }, null)).toEqual({
      ok: false,
      errorKey: "errNameKoRequired",
    });
    expect(buildSourceDomainPayload({ ...base, name_en: "" }, null)).toEqual({
      ok: false,
      errorKey: "errNameEnRequired",
    });
    expect(buildSourceDomainPayload({ ...base, domains: " , " }, null)).toEqual({
      ok: false,
      errorKey: "errDomainsRequired",
    });
    expect(buildSourceDomainPayload({ ...base, domains: "bad host" }, null)).toEqual({
      ok: false,
      errorKey: "errDomainInvalid",
      errorParam: "bad host",
    });
    expect(buildSourceDomainPayload({ ...base, category: "" }, null)).toEqual({
      ok: false,
      errorKey: "errCategoryRequired",
    });
    expect(buildSourceDomainPayload({ ...base, markets: [] }, null)).toEqual({
      ok: false,
      errorKey: "errMarketsRequired",
    });
    expect(buildSourceDomainPayload({ ...base, site_url: "ftp://example.com" }, null)).toEqual({
      ok: false,
      errorKey: "errSiteUrlInvalid",
    });
  });

  test("candidate prefill: human-review defaults, global market, priority 3, no id", () => {
    const prefilled = candidateToSourceDomainForm({
      domain: "gminsights.com",
      sample_url: "https://gminsights.com/report",
      source_label: "GMI",
      count: 3,
      last_seen_at: "2026-12-15T00:00:00.000Z",
    });
    expect(prefilled.name_ko).toBe("GMI");
    expect(prefilled.name_en).toBe("GMI");
    expect(prefilled.domains).toBe("gminsights.com");
    expect(prefilled.site_url).toBe("https://gminsights.com/report");
    expect(prefilled.category).toBe("market_research");
    expect(prefilled.markets).toEqual(["global"]);
    expect(prefilled.priority).toBe("3");
    expect(prefilled.active).toBe(true);
    expect(prefilled.id).toBe("");

    const fallback = candidateToSourceDomainForm({
      domain: "example.org",
      sample_url: null,
      source_label: null,
      count: 1,
      last_seen_at: null,
    });
    expect(fallback.name_ko).toBe("example.org");
    expect(fallback.name_en).toBe("example.org");
  });

  test("itemToSourceDomainForm maps nullable fields and stringifies priority", () => {
    const values = itemToSourceDomainForm({
      id: "kdi",
      name_ko: "한국개발연구원",
      name_en: "KDI",
      site_url: null,
      domains: ["kdi.re.kr"],
      category: "research_institute",
      markets: ["domestic"],
      priority: 2,
      active: false,
      source: "seed",
      notes: null,
      created_by: "system",
      updated_by: "admin",
      created_at: "2026-12-15T00:00:00.000Z",
      updated_at: "2026-12-15T00:00:00.000Z",
    });
    expect(values.id).toBe("kdi");
    expect(values.site_url).toBe("");
    expect(values.notes).toBe("");
    expect(values.priority).toBe("2");
    expect(values.active).toBe(false);
  });
});

describe("admin route + navigation registration", () => {
  test("page and layout exist; page renders within main, layout sets the document title", () => {
    expect(existsSync(`${ROOT}/app/admin/source-domains/page.tsx`)).toBe(true);
    expect(existsSync(`${ROOT}/app/admin/source-domains/layout.tsx`)).toBe(true);
    expect(squash(PAGE)).toContain('<main> <PageHeader title={t("title")} description={t("intro")} />');
    expect(squash(PAGE)).toContain("<SourceDomainsSection />");
    expect(LAYOUT).toContain('getTranslations("pages.titles")');
    expect(LAYOUT).toContain('t("adminSourceDomains")');
  });

  test("ADMIN_NAV lists /admin/source-domains with nav.admin.sourceDomains; AppShell supplies its icon", () => {
    expect(NAV).toContain('{ href: "/admin/source-domains", label: "nav.admin.sourceDomains" }');
    expect(APP_SHELL).toMatch(/\n {2}Globe,\n/);
    expect(APP_SHELL).toContain('"/admin/source-domains": <Globe size={18} />');
  });
});

describe("registry list + filters + active toggle", () => {
  test("GET list binds q/category/market/active/limit/offset and the contract response shape", () => {
    const flat = squash(SECTION);
    expect(flat).toContain("api .get<SourceDomainListData>(");
    expect(flat).toContain("`/api/admin/source-domains?");
    expect(flat).toContain("params.toString()");
    for (const field of ['"q"', '"category"', '"market"', '"active"', '"limit"', '"offset"']) {
      expect(SECTION).toContain(`params.set(${field}`);
    }
    expect(SECTION).toContain("res.data.items");
    expect(SECTION).toContain("res.data.total");
    expect(SECTION).toContain("normalizeSourceDomainCategories(res.data)");
  });

  test("filter controls exist with visible labels for search, category, market and active", () => {
    expect(SECTION).toContain('name="q"');
    expect(SECTION).toContain('name="category"');
    expect(SECTION).toContain('name="market"');
    expect(SECTION).toContain('name="active"');
    expect(squash(SECTION)).toContain('<option value="all">{t("marketAll")}</option>');
    expect(squash(SECTION)).toContain('<option value="domestic">{t("marketDomestic")}</option>');
    expect(squash(SECTION)).toContain('<option value="global">{t("marketGlobal")}</option>');
    expect(squash(SECTION)).toContain('<option value="true">{t("activeOnly")}</option>');
    expect(squash(SECTION)).toContain('<option value="false">{t("inactiveOnly")}</option>');
  });

  test("toggle sends PATCH {active: !item.active} and reports status/errors accessibly", () => {
    const flat = squash(SECTION);
    expect(flat).toContain("api.patch<{ item: SourceDomainAdminItem }>(");
    expect(flat).toContain("/api/admin/source-domains/");
    expect(flat).toContain("encodeURIComponent(item.id)");
    expect(flat).toContain("{ active: !item.active }");
    expect(SECTION).toContain('role="status"');
    expect(SECTION).toContain('role="alert"');
    expect(squash(SECTION)).toContain('aria-label={ item.active ? t("deactivateAria", { name: item.name_ko })');
  });

  test("both tables use .table-scroll, caption, scope=col, semantic headers and 100-sum ColGroups", () => {
    const scrollCount = (SECTION.match(/className="table-scroll"/g) ?? []).length;
    const tableCount = (SECTION.match(/<table\b/g) ?? []).length;
    expect(tableCount).toBe(2);
    expect(scrollCount).toBe(tableCount);
    expect((SECTION.match(/<caption className="sr-only">/g) ?? []).length).toBe(2);
    expect((SECTION.match(/scope="col"/g) ?? []).length).toBeGreaterThanOrEqual(15);
    const mainCols = SECTION.match(/const SOURCE_DOMAIN_COL_PCT = \[([^\]]+)\]/)?.[1];
    expect(mainCols).toBeTruthy();
    const mainWidths = (mainCols ?? "").split(",").map((x) => Number(x.trim()));
    expect(mainWidths.reduce((a, b) => a + b, 0)).toBe(100);
    // column 6 (index 5) is priority — wide enough for the header "우선순위" without squeezing
    expect(mainWidths[5]).toBeGreaterThanOrEqual(8);
    // column 3 (index 2) is domains — wide enough to show long domains wrapping inside the cell
    expect(mainWidths[2]).toBeGreaterThanOrEqual(18);
    // column 9 (index 8) is updated — kept compact; its cell wraps safely instead of overflowing
    expect(mainWidths[8]).toBeLessThanOrEqual(9);
    // column 10 (index 9) is actions — side-by-side 수정 + 비활성화/활성화 need room
    expect(mainWidths[9]).toBeGreaterThanOrEqual(14);
    const candCols = SECTION.match(/const CANDIDATE_COL_PCT = \[([^\]]+)\]/)?.[1];
    expect(
      (candCols ?? "")
        .split(",")
        .map((x) => Number(x.trim()))
        .reduce((a, b) => a + b, 0),
    ).toBe(100);
  });

  test("registry ID cell is plain text with full-id tooltip (no clickable copy control / IdCell)", () => {
    expect(SECTION).not.toContain("IdCell");
    expect(SECTION).not.toContain("navigator.clipboard");
    const idCell = squash(SECTION).match(/<tr key=\{item\.id\}> <td>(.*?)<\/td>/)?.[1] ?? "";
    expect(idCell).toContain("<code");
    expect(idCell).toContain("title={item.id}");
    expect(idCell).not.toContain("<button");
    expect(idCell).not.toContain("<a ");
  });

  test("priority column header and cell are nowrap plain text (no squeeze, no interactive control)", () => {
    const flat = squash(SECTION);
    expect(flat).toMatch(
      /<th scope="col" className="whitespace-nowrap text-center">\s*\{t\("colPriority"\)\}\s*<\/th>/,
    );
    const priorityCell =
      flat.match(/<td className="tabular-nums whitespace-nowrap text-center">\{item\.priority\}<\/td>/)?.[0] ?? "";
    expect(priorityCell).toBe('<td className="tabular-nums whitespace-nowrap text-center">{item.priority}</td>');
    expect(priorityCell).not.toContain("<button");
    expect(priorityCell).not.toContain("<a ");
  });

  test("priority and status columns are center-aligned in both header and cells", () => {
    const flat = squash(SECTION);
    expect(flat).toContain('<th scope="col" className="text-center"> {t("colActive")} </th>');
    expect(flat).toMatch(/<td className="text-center"> <span className=\{`status-chip/);
  });

  test("domains cell wraps long domains inside its own column (no overflow into adjacent columns)", () => {
    const flat = squash(SECTION);
    expect(flat).toContain('<td className="min-w-0"> <div className="flex min-w-0 flex-wrap gap-1">');
    expect(flat).toContain("<code key={domain}");
    expect(flat).toContain("min-w-0 max-w-full break-all whitespace-normal");
    expect(flat).toContain("{item.domains.map((domain) => (");
  });

  test("updated cell keeps both lines and wraps safely at the compact width", () => {
    const flat = squash(SECTION);
    expect(flat).toContain("formatDateTime(item.updated_at, locale)");
    expect(flat).toContain("min-w-0 break-words [overflow-wrap:anywhere]");
    expect(flat).toMatch(/className=\{`\$\{small\} \$\{muted\} min-w-0 break-all`\}>\{item\.updated_by/);
  });

  test("row action buttons sit side by side (actions-row actions-nowrap)", () => {
    expect(squash(SECTION)).toContain('<span className="actions-row actions-nowrap">');
  });

  test("loading/empty/error states use the shared PageState", () => {
    expect(SECTION).toContain('state="error"');
    expect(SECTION).toContain('state="loading"');
    expect(SECTION).toContain('state="empty"');
    expect(SECTION).toContain('t("loadFailed")');
    expect(SECTION).toContain('t("empty")');
    expect(SECTION).toContain('t("noMatch")');
  });
});

describe("add/edit form + candidate section", () => {
  test("form exposes every contract field and validates/renders server errors", () => {
    for (const field of [
      "id",
      "name_ko",
      "name_en",
      "site_url",
      "domains",
      "category",
      "markets",
      "priority",
      "active",
      "notes",
    ]) {
      expect(FORM).toContain(`name="${field}"`);
    }
    expect(FORM).toContain('role="alert"');
    expect(FORM).toContain('type="submit"');
    expect(FORM).toContain('type="button"');
    expect(FORM).toContain("noValidate");
  });

  test("editing preserves the id (no id input; only POST/PATCH against contract paths)", () => {
    expect(FORM).toContain("editingId ? (");
    expect(FORM).toContain('{t("editNote")}');
    expect(SECTION).toContain(
      'api.post<{ item: SourceDomainAdminItem }>("/api/admin/source-domains", checked.payload)',
    );
    const flat = squash(SECTION);
    expect(flat).toContain("api.patch<{ item: SourceDomainAdminItem }>(");
    expect(flat).toContain("encodeURIComponent(editingId)");
    expect(flat).toContain("checked.payload");
  });

  test("add/edit form renders as a modal dialog (backdrop + panel, focus trap, accessible name)", () => {
    expect(FORM).toContain('import { useModalFocus } from "../../lib/use-modal-focus.ts";');
    expect(FORM).toContain("const { panelRef, onKeyDown } = useModalFocus(onCancel);");
    const flat = squash(FORM);
    expect(flat).toContain(
      '<div className="modal-backdrop" onClick={onCancel} role="presentation" onKeyDown={onKeyDown}>',
    );
    expect(flat).toContain('ref={panelRef} className="modal-panel" role="dialog" aria-modal="true"');
    expect(flat).toContain(`aria-labelledby={\`\${uid}-form-heading\`}`);
    expect(flat).toContain(`id={\`\${uid}-form-heading\`}`);
    expect(flat).toContain('data-testid="source-domain-form"');
    expect(flat).toContain("onClick={(e) => e.stopPropagation()}");
    expect(flat).not.toContain('className="card mb-4"');
    expect(flat).not.toContain("<section");
  });

  test("top add, edit and candidate prefill all open the modal; closeForm closes it", () => {
    const flat = squash(SECTION);
    expect(flat).toContain('{!form && ( <button type="button" className="btn-primary btn-sm" onClick={openCreate}>');
    expect(flat).toContain("onClick={() => openEdit(item)}");
    expect(flat).toContain("onClick={() => prefillFromCandidate(candidate)}");
    expect(flat).toContain(
      '{form && ( <SourceDomainForm form={form} editingId={editingId} fromCandidate={formSource === "candidate"}',
    );
    expect(flat).toContain("onCancel={closeForm}");
    const closeBody = SECTION.slice(
      SECTION.indexOf("function closeForm"),
      SECTION.indexOf("async function submitForm"),
    );
    expect(squash(closeBody)).toContain(
      'setForm(null); setEditingId(null); setFormSource("create"); setFormError(null);',
    );
  });

  test("candidate panel fetches /candidates and only prefills the form (no auto-submit)", () => {
    expect(SECTION).toContain("/api/admin/source-domains/candidates");
    expect(squash(SECTION)).toContain("onClick={() => prefillFromCandidate(candidate)}");
    const prefillBody = SECTION.slice(
      SECTION.indexOf("function prefillFromCandidate"),
      SECTION.indexOf("function closeForm"),
    );
    expect(prefillBody).toContain("candidateToSourceDomainForm(candidate)");
    expect(prefillBody).not.toContain("api.post");
    expect(prefillBody).not.toContain("api.patch");
    expect(SECTION).toContain('t("candidatesTitle")');
    expect(SECTION).toContain('t("candidateAddButton")');
  });
});

describe("locale catalogs (ko master + en parity)", () => {
  test("admin.sourceDomains key trees exactly mirror each other and every value is non-empty", () => {
    const koNs = catOf(ko as Catalog, "admin.sourceDomains");
    const enNs = catOf(en as Catalog, "admin.sourceDomains");
    const koKeys = leafPaths(koNs, "admin.sourceDomains").sort();
    const enKeys = leafPaths(enNs, "admin.sourceDomains").sort();
    expect(koKeys.length).toBeGreaterThan(60);
    expect(enKeys).toEqual(koKeys);
    for (const key of koKeys) {
      expect(hasKey(ko as Catalog, key), `ko missing: ${key}`).toBe(true);
      expect(hasKey(en as Catalog, key), `en missing: ${key}`).toBe(true);
    }
  });

  test("ICU placeholders match between ko and en for every admin.sourceDomains key", () => {
    const koNs = catOf(ko as Catalog, "admin.sourceDomains") as Catalog;
    const enNs = catOf(en as Catalog, "admin.sourceDomains") as Catalog;
    for (const key of leafPaths(koNs)) {
      const koVal = catOf(koNs, key) as string;
      const enVal = catOf(enNs, key) as string;
      expect(paramsOf(enVal), `param mismatch: ${key}`).toEqual(paramsOf(koVal));
    }
  });

  test("title/nav keys and category label keys exist in both catalogs", () => {
    for (const key of [
      "pages.titles.adminSourceDomains",
      "nav.admin.sourceDomains",
      "stages.s1.searchAssist.categories.governmentOfficial",
      "stages.s1.searchAssist.categories.financialDisclosure",
      "stages.s1.searchAssist.categories.researchInstitute",
      "stages.s1.searchAssist.categories.brokerResearch",
      "stages.s1.searchAssist.categories.industryAssociation",
      "stages.s1.searchAssist.categories.marketResearch",
      "stages.s1.searchAssist.categories.tradePress",
      "stages.s1.searchAssist.categories.genericWeb",
    ]) {
      expect(hasKey(ko as Catalog, key), `ko missing: ${key}`).toBe(true);
      expect(hasKey(en as Catalog, key), `en missing: ${key}`).toBe(true);
    }
  });

  test("every static t()/tc() key used by the page, section and form resolves in both catalogs", () => {
    const sources = [
      { src: PAGE, ns: "admin.sourceDomains" },
      { src: SECTION, ns: "admin.sourceDomains" },
      { src: FORM, ns: "admin.sourceDomains" },
    ];
    for (const { src, ns } of sources) {
      for (const m of src.matchAll(/(?<![\w.])(t|tc)\(\s*"([^"]+)"/g)) {
        const full = m[1] === "tc" ? `common.${m[2]}` : `${ns}.${m[2]}`;
        expect(hasKey(ko as Catalog, full), `ko missing: ${full}`).toBe(true);
        expect(hasKey(en as Catalog, full), `en missing: ${full}`).toBe(true);
      }
    }
  });

  test("the intro explains hint/ranking/fallback, not exclusion", () => {
    const introKo = catOf(ko as Catalog, "admin.sourceDomains.intro") as string;
    const introEn = catOf(en as Catalog, "admin.sourceDomains.intro") as string;
    expect(introKo).toContain("힌트");
    expect(introKo).toContain("배제");
    expect(introEn.toLowerCase()).toContain("hint");
    expect(introEn.toLowerCase()).toContain("not an exclusion filter");
  });
});
