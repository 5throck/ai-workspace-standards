// @version 1.0.0
/**
 * `scripts/co-newbiz/ui-spec-drift.ts` — the WARN-only drift report between
 * `docs/architecture/ui-spec.md` and `app/web-next`.
 *
 * The real tree is the integration case (it must stay at 0 findings); every
 * false-positive control the script claims is pinned here on synthetic input,
 * because a check that reports a screen the document names by a different
 * notation is worse than no check at all — the team stops reading it.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  adminRows,
  analyze,
  documentedClaims,
  enumerateAppRoutes,
  informationArchitectureText,
  isRedirectStubSource,
  normalizeRoute,
  parseNavSsot,
  resolveCatalogKey,
  routeMatches,
  routeOfPageDir,
  routeTokens,
  tableCells,
  withProjectSubscreens,
} from "../../scripts/co-newbiz/ui-spec-drift.ts";

const ROOT = join(import.meta.dirname, "../..");
const SPEC = readFileSync(join(ROOT, "docs/architecture/ui-spec.md"), "utf8");
const NAV = parseNavSsot(readFileSync(join(ROOT, "app/web-next/lib/navigation.ts"), "utf8"));
const CATALOG: unknown = JSON.parse(readFileSync(join(ROOT, "app/web-next/locales/ko.json"), "utf8"));

/** A synthetic spec: one inventory route, one project sub-screen, nothing else. */
const SYNTHETIC_SPEC = ["## As-built — 화면 인벤토리", "", "`/deals`", "", "- **주요 하위 화면**: `dd`"].join("\n");

function run(input: { appRoutes: string[]; stubs?: string[]; markdown?: string }) {
  const markdown = input.markdown ?? SYNTHETIC_SPEC;
  return analyze({
    appRoutes: input.appRoutes,
    redirectStubs: input.stubs ?? [],
    markdown,
    nav: NAV,
    catalog: CATALOG,
    adminTable: adminRows(markdown),
  });
}

describe("normalizeRoute", () => {
  test("collapses every dynamic notation to one comparison form", () => {
    expect(normalizeRoute("/projects/[id]/dd")).toBe("/projects/[]/dd");
    expect(normalizeRoute("/projects/:id/dd")).toBe("/projects/[]/dd");
    expect(normalizeRoute("/deals/{id}/s1")).toBe("/deals/[]/s1");
    expect(normalizeRoute("/brownfield/targets/[targetId]")).toBe("/brownfield/targets/[]");
  });

  test("drops a query, a hash and a trailing slash, and keeps the root", () => {
    expect(normalizeRoute("/deals?moved=pipeline")).toBe("/deals");
    expect(normalizeRoute("/projects/")).toBe("/projects");
    expect(normalizeRoute("/")).toBe("/");
  });

  test("leaves a literal segment alone", () => {
    expect(normalizeRoute("/flows/dry-run")).toBe("/flows/dry-run");
  });
});

describe("routeMatches", () => {
  test("a dynamic segment covers a concrete one, both directions", () => {
    expect(routeMatches("/deals/[]/[]", "/deals/[]/s1")).toBe(true);
    expect(routeMatches("/deals/[id]/[stage]", "/deals/[]/s1")).toBe(true);
    expect(routeMatches("/process/[stage]", "/process/[]")).toBe(true);
  });

  test("a different segment count or a different literal does not match", () => {
    expect(routeMatches("/deals/[]", "/deals/[]/s1")).toBe(false);
    // A dynamic segment is a catch-all: only the shape disqualifies a match.
    expect(routeMatches("/flows/[]", "/flows/dry-run")).toBe(true);
    expect(routeMatches("/admin/[]", "/settings/connected-apps")).toBe(false);
    expect(routeMatches("/deals/[]", "/projects/[]")).toBe(false);
  });
});

describe("routeOfPageDir", () => {
  test("strips the route group, which is not a URL segment", () => {
    expect(routeOfPageDir("/deals/(overview)/s1")).toBe("/deals/s1");
    expect(routeOfPageDir("/projects/[id]/business-case")).toBe("/projects/[id]/business-case");
    expect(routeOfPageDir("")).toBe("/");
  });
});

describe("isRedirectStubSource", () => {
  test("a page that only redirects is a stub; a page with JSX is not", () => {
    expect(
      isRedirectStubSource(
        'import { redirect } from "next/navigation";\nexport default function Page() { redirect("/deals"); }',
      ),
    ).toBe(true);
    expect(isRedirectStubSource("export default function Page() { return <main>notice</main>; }")).toBe(false);
  });
});

describe("routeTokens", () => {
  test("reads backticked path literals and skips notations", () => {
    const tokens = routeTokens(
      "see `/deals` and `/deals/[id]/s1` but not `/deals/{id}/s{n}` nor `<seg>`; `/` is the root",
    );
    expect(tokens).toContain("/deals");
    expect(tokens).toContain("/deals/[]/s1");
    expect(tokens).toContain("/");
    expect(tokens.some((token) => token.includes("{"))).toBe(false);
    expect(tokens.some((token) => token.includes("<"))).toBe(false);
  });

  test("a route written in bare prose is not a token", () => {
    expect(routeTokens("the /deals board renders")).toEqual([]);
  });
});

describe("documentedClaims", () => {
  const markdown = [
    "## 5. Admin Console",
    "",
    "| Route | Contents (as built) | Notes |",
    "|---|---|---|",
    "| `/admin` | 시스템 대시보드 | dashboard |",
    "| `/admin/gate-integrity` | 게이트 무결성 | Separate page (not an `AdminConsole` section) |",
    "",
    "## As-built — 화면 인벤토리",
    "",
    "`/deals`, `/projects/[id]`",
    "",
    "- **주요 하위 화면**: `dd`(실사), `pmi`(PMI), `ic-review`(심의)",
    "",
    "### 13. 이번 검토에서 고치지 않은 것",
    "",
    "4. `/projects/[id]/pipeline` — a dead allowlist entry, no page.tsx.",
  ].join("\n");

  test("reads the inventory and §5, expands sub-screens, drops the deferred register", () => {
    const claims = documentedClaims(markdown);
    expect(claims).toContain("/deals");
    expect(claims).toContain("/projects/[]/dd");
    expect(claims).toContain("/projects/[]/ic-review");
    expect(claims).toContain("/admin/gate-integrity");
    // The register names a defect, not a screen: it must not become a claim.
    expect(claims).not.toContain("/projects/[]/pipeline");
  });

  test("an abbreviated project path resolves to its sub-screen", () => {
    const claims = documentedClaims(`${markdown}\n\n\`/ic-review\``);
    expect(claims).not.toContain("/ic-review");
    expect(claims).toContain("/projects/[]/ic-review");
  });
});

describe("withProjectSubscreens", () => {
  test("expands only the bare segments of the sub-screen line", () => {
    const expanded = withProjectSubscreens([], "- **주요 하위 화면**: `dd`, `wacc`, `대상 비교`");
    expect(expanded).toEqual(["/projects/[]/dd", "/projects/[]/wacc"]);
  });

  test("no sub-screen line means no expansion", () => {
    expect(withProjectSubscreens(["/deals"], "`/deals`")).toEqual(["/deals"]);
  });
});

describe("tableCells", () => {
  test("a pipe inside an inline code span does not split the row", () => {
    const cells = tableCells("| `/admin/system-mode` | the `production|development` switch | Separate page |");
    expect(cells[1]).toBe("`/admin/system-mode`");
    expect(cells[3]).toBe("Separate page");
  });
});

describe("parseNavSsot", () => {
  test("buckets items under their section and reads ADMIN_NAV plus NON_MENU_ROUTES", () => {
    const source = [
      "export const NAV_SECTIONS: NavSection[] = [",
      "  {",
      '    label: "nav.section.work",',
      "    items: [",
      '      { href: "/inbox", label: "nav.inbox" },',
      '      { href: "/deals", label: "nav.dealBoard" },',
      "    ],",
      "  },",
      "  {",
      '    label: "nav.section.reference",',
      '    items: [{ href: "/library", label: "nav.library" }],',
      "  },",
      "];",
      "",
      "export const NON_MENU_ROUTES: string[] = [",
      '  "/login",',
      "  // a comment that names /not-a-route",
      '  "/projects/[id]",',
      "];",
      "",
      "export const ADMIN_NAV: Array<{ href: string; label: string }> = [",
      '  { href: "/admin", label: "nav.admin.dashboard" },',
      "];",
    ].join("\n");
    const nav = parseNavSsot(source);
    expect(nav.sections.map((section) => section.label)).toEqual(["nav.section.work", "nav.section.reference"]);
    expect(nav.sections[0].items.map((item) => item.href)).toEqual(["/inbox", "/deals"]);
    expect(nav.sections[1].items.map((item) => item.href)).toEqual(["/library"]);
    expect(nav.admin).toEqual([{ href: "/admin", label: "nav.admin.dashboard" }]);
    expect(nav.nonMenu).toEqual(["/login", "/projects/[id]"]);
  });

  test("the real navigation SSOT parses to the three sections the shell renders", () => {
    expect(NAV.sections).toHaveLength(3);
    expect(NAV.sections.reduce((total, section) => total + section.items.length, 0)).toBe(10);
    expect(NAV.admin.filter((entry) => entry.href.startsWith("/admin")).length).toBe(16);
  });
});

describe("resolveCatalogKey", () => {
  test("resolves a nested key, and reports an unknown one as null", () => {
    expect(resolveCatalogKey({ nav: { inbox: "결정 대기함" } }, "nav.inbox")).toBe("결정 대기함");
    expect(resolveCatalogKey({ nav: {} }, "nav.inbox")).toBeNull();
    expect(resolveCatalogKey({ nav: { inbox: 3 } }, "nav.inbox")).toBeNull();
  });
});

describe("analyze", () => {
  test("an app route the document never names is one finding, named", () => {
    const report = run({ appRoutes: ["/deals", "/projects/[id]/dd", "/inbox"] });
    expect(report.documented).toContain("/deals");
    expect(report.documented).toContain("/projects/[id]/dd");
    const finding = report.findings.find((f) => f.kind === "route-undocumented");
    expect(finding?.name).toBe("/inbox");
    expect(finding?.detail).toContain("/inbox");
  });

  test("a claimed route with no page.tsx is one finding, named", () => {
    const report = run({ appRoutes: ["/deals"] });
    expect(report.missingRoutes).toContain("/projects/[]/dd");
    expect(report.findings.map((finding) => finding.kind)).toContain("route-missing");
  });

  test("a redirect stub is reported as a stub, and a backed claim is not a finding", () => {
    const report = run({ appRoutes: ["/deals", "/projects/[id]/dd"], stubs: ["/deals"] });
    expect(report.redirectStubs).toEqual(["/deals"]);
    const undocumented = report.findings.filter((finding) => finding.kind === "route-undocumented");
    expect(undocumented.every((finding) => finding.detail.includes("redirect stub"))).toBe(true);
  });

  test("a nav label the spec IA does not name is reported by name, not by count", () => {
    const report = run({ appRoutes: ["/deals", "/projects/[id]/dd"] });
    // The real nav resolves to Korean labels the synthetic IA text never mentions.
    const named = report.findings.filter((finding) => finding.kind === "nav").map((finding) => finding.name);
    expect(named).toContain("결정 대기함");
    expect(report.navSections).toBe(3);
    expect(report.navSectionsNamed).toBe(0);
  });

  test("an unresolvable catalog key is a finding naming the key", () => {
    const report = analyze({
      appRoutes: ["/deals"],
      redirectStubs: [],
      markdown: SYNTHETIC_SPEC,
      nav: { sections: [{ label: "nav.section.gone", items: [] }], admin: [], nonMenu: [] },
      catalog: {},
      adminTable: [],
    });
    expect(
      report.findings.some((finding) => finding.kind === "nav" && finding.detail.includes("nav.section.gone")),
    ).toBe(true);
  });
});

describe("the real tree", () => {
  test("the as-built spec matches the app it describes (0 findings)", () => {
    const { routes, stubs } = enumerateAppRoutes(join(ROOT, "app/web-next/app"));
    expect(routes.length).toBe(85);
    expect(stubs).toEqual([
      "/",
      "/admin/business-targets",
      "/pipeline",
      "/process/[stage]",
      "/settings",
      "/wiki/training",
    ]);

    const report = analyze({
      appRoutes: routes,
      redirectStubs: stubs,
      markdown: SPEC,
      nav: NAV,
      catalog: CATALOG,
      adminTable: adminRows(SPEC),
    });
    expect(report.findings).toEqual([]);
    expect(report.documented.length).toBe(85);
    expect(report.adminRoutes).toBe(17);
    expect(report.adminSectionCount).toBe(11);
    expect(informationArchitectureText(SPEC)).toContain("플로우 콘솔");
  });
});
