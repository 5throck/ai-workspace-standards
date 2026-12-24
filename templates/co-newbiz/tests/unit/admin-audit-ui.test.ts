// @version 1.0.0
/**
 * /admin/audit — workstream 5 / D19 (design 2026-12-22-audit-followups-design §5):
 * the four scannable columns stay unchanged; a fifth Details column toggles one
 * per-row panel (aria-expanded + aria-controls, controlled by a single expanded
 * id) that renders the five additive origin fields in a labelled <dl>, with the
 * localized "Not recorded" fallback for null/empty values. Rendered in ko/en/ja
 * under the real catalogs; source pins cover the state wiring, native button
 * semantics, wrapping classes, no raw color/Hangul literals and the catalog
 * key parity/adoption.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const WEB = "../../app/web-next";
const { renderToStaticMarkup } = (await import(`${WEB}/node_modules/react-dom/server.js`)) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = (await import(`${WEB}/node_modules/react/index.js`)) as {
  createElement: (type: unknown, props: unknown, ...children: unknown[]) => unknown;
};
const { NextIntlClientProvider } = (await import(`${WEB}/node_modules/next-intl`)) as {
  NextIntlClientProvider: unknown;
};
type Catalog = Record<string, unknown>;
const ko = (await import(`${WEB}/locales/ko.json`)).default as Catalog;
const en = (await import(`${WEB}/locales/en.json`)).default as Catalog;
const ja = (await import(`${WEB}/locales/ja.json`)).default as Catalog;
const CATALOGS = { ko, en, ja } as const;
type Locale = keyof typeof CATALOGS;
const LOCALES: Locale[] = ["ko", "en", "ja"];
const { AuditLogTable, AuditPanel } = (await import(`${WEB}/components/admin/console/AuditSection.tsx`)) as {
  AuditLogTable: unknown;
  AuditPanel: unknown;
};

const SOURCE = readFileSync("app/web-next/components/admin/console/AuditSection.tsx", "utf8");
const DATA = readFileSync("app/web-next/components/admin/console/useAdminData.ts", "utf8");
const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;
const RAW_COLOR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

function lookup(catalog: Catalog, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (acc, k) => (acc !== null && typeof acc === "object" ? (acc as Record<string, unknown>)[k] : undefined),
      catalog,
    );
}
function tr(locale: Locale, key: string): string {
  const v = lookup(CATALOGS[locale], key);
  if (typeof v !== "string") throw new Error(`missing ${locale} key ${key}`);
  return v;
}
/** Mirrors useAdminLabel: a catalog label if mapped, otherwise the raw action code. */
function adminActionLabel(locale: Locale, action: string): string {
  const key = action.trim().replace(/[^A-Za-z0-9_]+/g, "_");
  const v = lookup(CATALOGS[locale], `admin.labels.action.${key}`);
  return typeof v === "string" ? v : action;
}
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\s\/\/\s.*$/gm, "");
}
function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const LONG_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const ROWS = [
  {
    id: "audit-1",
    actor_user_id: "analyst-1",
    action: "login",
    target: "/api/auth/login",
    created_at: "2026-12-22T01:02:03.000Z",
    ip: "203.0.113.7",
    user_agent: LONG_UA,
    route: "POST /api/auth/login",
    detail: "invalid_session",
    attempted_user_id: "attempted-user-1",
  },
  {
    id: "audit-2",
    actor_user_id: "(anonymous)",
    action: "login_failed",
    target: "attempted-user-2",
    created_at: "2026-12-22T01:02:04.000Z",
    ip: null,
    user_agent: null,
    route: null,
    detail: null,
    attempted_user_id: null,
  },
];
const EMPTY_ROW = {
  id: "audit-3",
  actor_user_id: "(anonymous)",
  action: "login_failed",
  target: "attempted-user-3",
  created_at: "2026-12-22T01:02:05.000Z",
  ip: "",
  user_agent: "   ",
  route: undefined,
  detail: null,
  attempted_user_id: "",
};

function renderTable(
  rows: readonly unknown[],
  opts: { locale?: Locale; expandedId?: string | null; onToggleRow?: (id: string | null) => void } = {},
): string {
  const locale = opts.locale ?? "ko";
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: CATALOGS[locale], now: new Date(), timeZone: "Asia/Seoul" },
      createElement(AuditLogTable, {
        rows,
        locale,
        expandedId: opts.expandedId ?? null,
        onToggleRow: opts.onToggleRow ?? (() => {}),
      }),
    ),
  );
}

function renderPanel(rows: readonly unknown[], locale: Locale = "ko"): string {
  const ctx = {
    section: "audit",
    error: null,
    auditStats: { total: rows.length, daily: [], byAction: [], byActor: [] },
    ct: { muted: "currentColor", split: "currentColor", color: ["currentColor", "currentColor"] },
    auditLog: rows,
    auditFilters: { actor: "", action: "", days: 30 },
    setAuditFilters: () => {},
    setAuditLog: () => {},
    setShowAuditTable: () => {},
    setError: () => {},
    showAuditTable: true,
  };
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale, messages: CATALOGS[locale], now: new Date(), timeZone: "Asia/Seoul" },
      createElement(AuditPanel, { ctx }),
    ),
  );
}

describe("AuditPanel render (collapsed default)", () => {
  test("keeps the four original columns, adds the Details column, and renders native collapsed toggle buttons", () => {
    for (const locale of LOCALES) {
      const html = renderPanel(ROWS, locale);
      // Table semantics preserved.
      expect(html).toMatch(/<table class="data-table report-table" aria-label="[^"]+"/);
      expect(html).toMatch(/<caption class="sr-only">[^<]+<\/caption>/);
      expect(html).toContain('class="table-scroll" role="region"');
      expect(html).toContain('tabindex="0"');
      for (const key of ["colTime", "colActor", "colAction", "colTarget", "colDetails"]) {
        expect(html).toContain(`<th scope="col">${tr(locale, `admin.audit.${key}`)}</th>`);
      }
      // Both rows are collapsed: no panels, every button announces collapsed.
      expect(html).not.toContain("<dl");
      expect(html).not.toContain("<dt");
      expect(html).not.toMatch(/id="audit-detail-/);
      expect(html.match(/aria-expanded="false"/g) ?? []).toHaveLength(ROWS.length);
      expect(html).not.toContain('aria-expanded="true"');
      // Native button + aria-controls pointing at a panel id that does not exist until expanded.
      const buttons = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]);
      const toggleButtons = buttons.filter((b) => b.includes('class="btn-ghost btn-sm"'));
      expect(toggleButtons).toHaveLength(ROWS.length);
      for (const [i, row] of ROWS.entries()) {
        const tag = toggleButtons[i];
        expect(tag).toContain('type="button"');
        expect(tag).toContain('aria-expanded="false"');
        expect(tag).toContain(`aria-controls="audit-detail-`);
        expect(tag).toContain(`-${row.id}"`);
        const actionLabel = adminActionLabel(locale, row.action);
        const aria = tr(locale, "admin.audit.detailsAria").replace("{action}", actionLabel);
        expect(tag).toContain(`aria-label="${aria}"`);
        expect(tag).toContain(`>${tr(locale, "admin.audit.detailsToggle")}</button>`);
      }
      expect(html).not.toContain("admin.audit.");
    }
  });

  test("the query button keeps its existing behavior and the table only renders after a query", () => {
    const hidden = renderToStaticMarkup(
      createElement(
        NextIntlClientProvider,
        { locale: "ko", messages: ko, now: new Date(), timeZone: "Asia/Seoul" },
        createElement(AuditPanel, {
          ctx: {
            section: "audit",
            error: null,
            auditStats: { total: 1, daily: [], byAction: [], byActor: [] },
            ct: { muted: "currentColor", split: "currentColor", color: ["currentColor", "currentColor"] },
            auditLog: ROWS,
            auditFilters: { actor: "", action: "", days: 30 },
            setAuditFilters: () => {},
            setAuditLog: () => {},
            setShowAuditTable: () => {},
            setError: () => {},
            showAuditTable: false,
          },
        }),
      ),
    );
    expect(hidden).toContain(tr("ko", "admin.audit.queryButton"));
    expect(hidden).not.toContain("<table");
  });
});

describe("AuditLogTable expanded detail", () => {
  test("one open row: aria-expanded flips, aria-controls id exists, and the panel spans five columns in a labelled <dl>", () => {
    for (const locale of LOCALES) {
      const html = renderTable(ROWS, { locale, expandedId: "audit-1" });
      const buttons = [...html.matchAll(/<button\b[^>]*>[\s\S]*?<\/button>/g)]
        .map((m) => m[0])
        .filter((b) => b.includes('class="btn-ghost btn-sm"'));
      expect(buttons).toHaveLength(ROWS.length);
      expect(buttons[0]).toContain('aria-expanded="true"');
      expect(buttons[1]).toContain('aria-expanded="false"');
      const controls = buttons[0].match(/aria-controls="([^"]+)"/)?.[1];
      expect(controls).toBeTruthy();
      expect(buttons[0]).toContain(`>${tr(locale, "admin.audit.collapseToggle")}</button>`);
      // WCAG 2.5.3 label-in-name: the open accessible name starts with the visible
      // Collapse label and also keeps the row's action in the name.
      expect(buttons[0]).toContain(
        `aria-label="${tr(locale, "admin.audit.collapseToggle")} — ${tr(locale, "admin.audit.detailsAria").replace("{action}", adminActionLabel(locale, ROWS[0].action))}"`,
      );
      expect(buttons[1]).toContain(`>${tr(locale, "admin.audit.detailsToggle")}</button>`);
      // The expanded panel exists with the matching id and spans the five columns.
      expect(html).toContain(`<td colSpan="5" id="${controls}">`);
      expect(html).toContain(
        `<dl class="text-[length:var(--fs-caption)] space-y-2 m-0" aria-label="${tr(locale, "admin.audit.detailPanelAria")}">`,
      );
      // Only one panel open at a time, and only for the expanded row.
      expect(html.match(/<dl\b/g) ?? []).toHaveLength(1);
      expect(html).toContain(`id="${controls}"`);
      expect(html).not.toMatch(/id="audit-detail-[^"]*-audit-2"/);
    }
  });

  test("all five origin fields render with their labels and full stored values, including long User-Agent/route", () => {
    const html = renderTable(ROWS, { locale: "en", expandedId: "audit-1" });
    const labels = ["IP address", "User agent", "Route", "Detail code", "Attempted user ID"];
    for (const label of labels) expect(html).toContain(`<dt class="font-semibold">${label}</dt>`);
    for (const value of ["203.0.113.7", LONG_UA, "POST /api/auth/login", "invalid_session", "attempted-user-1"]) {
      expect(html).toContain(value);
    }
    // Full string in DOM — no truncation or title-only fallback.
    expect(html).not.toContain("cell-truncate");
    expect(html).not.toContain('title="Mozilla');
    expect(html.match(/<dt class="font-semibold">/g) ?? []).toHaveLength(5);
    expect(html.match(/<dd /g) ?? []).toHaveLength(5);
  });

  test("long User-Agent/route and code values carry wrap classes and token-only styling", () => {
    const html = renderTable(ROWS, { locale: "en", expandedId: "audit-1" });
    const ddFor = (label: string) => {
      const m = html.match(
        new RegExp(`<dt class="font-semibold">${escapeRe(label)}<\\/dt><dd([^>]*)>([\\s\\S]*?)<\\/dd>`),
      );
      if (!m) throw new Error(`missing dd for ${label}`);
      return m[0];
    };
    for (const label of ["IP address", "User agent", "Route", "Detail code", "Attempted user ID"]) {
      const dd = ddFor(label);
      expect(dd).toContain("break-words");
      expect(dd).toContain("whitespace-pre-wrap");
      expect(dd).toContain("white-space:pre-wrap;overflow-wrap:anywhere");
    }
    // Detail code and attempted user id get the mono treatment; IP/User-Agent/Route do not.
    expect(ddFor("Detail code")).toContain("font-mono");
    expect(ddFor("Attempted user ID")).toContain("font-mono");
    expect(ddFor("IP address")).not.toContain("font-mono");
    expect(ddFor("User agent")).not.toContain("font-mono");
    expect(ddFor("Route")).not.toContain("font-mono");
    expect(html).not.toMatch(RAW_COLOR);
  });

  test("null values all render the localized Not recorded text, not null/empty cells", () => {
    for (const locale of LOCALES) {
      const html = renderTable(ROWS, { locale, expandedId: "audit-2" });
      const panel = html.match(/<dl[\s\S]*?<\/dl>/)?.[0] ?? "";
      expect(panel).not.toBe("");
      const fallback = tr(locale, "admin.audit.notRecorded");
      expect(
        panel.match(new RegExp(`<span class="text-\\[color:var\\(--muted-fg\\)\\]">${escapeRe(fallback)}</span>`, "g")),
      ).toHaveLength(5);
      expect(panel).not.toContain(">null<");
      expect(panel).not.toContain("undefined");
      expect(panel).not.toMatch(/<dd[^>]*><\/dd>/);
    }
  });

  test("empty/whitespace/undefined values fall back to Not recorded as well", () => {
    const html = renderTable([EMPTY_ROW], { locale: "ja", expandedId: "audit-3" });
    const fallback = tr("ja", "admin.audit.notRecorded");
    expect(html.match(new RegExp(escapeRe(fallback), "g"))).toHaveLength(5);
    expect(html).not.toContain("undefined");
    expect(html).not.toMatch(/<dd[^>]*><\/dd>/);
  });

  test("rendering the other row open shows only its panel (single expandedId, one panel at a time)", () => {
    const html = renderTable(ROWS, { locale: "en", expandedId: "audit-2" });
    expect(html.match(/<dl\b/g) ?? []).toHaveLength(1);
    expect(html).not.toMatch(/id="audit-detail-[^"]*-audit-1"/);
    expect(html).toMatch(/id="audit-detail-[^"]*-audit-2"/);
    expect(html).toContain("Not recorded");
    expect(html).not.toContain("203.0.113.7");
  });
});

describe("source wiring and accessibility contract", () => {
  test("state is keyed by row id with one expanded panel; query resets it; data hook uses AuditLogRow[]", () => {
    expect(SOURCE).toMatch(/const \[expandedId, setExpandedId\] = useState<string \| null>\(null\);/);
    expect(SOURCE).toMatch(/onClick=\{\(\) => onToggleRow\(open \? null : row\.id\)\}/);
    expect(SOURCE).toMatch(/onToggleRow=\{setExpandedId\}/);
    expect(SOURCE).toMatch(/setShowAuditTable\(true\);\s+setExpandedId\(null\);/);
    expect(SOURCE).toMatch(/api\s*\n?\s*\.get<AuditLogRow\[\]>/);
    expect(DATA).toMatch(/const \[auditLog, setAuditLog\] = useState<AuditLogRow\[\] \| null>\(null\);/);
    expect(DATA).not.toContain("useState<Array<{");
    expect(SOURCE).toContain('import { api, type AuditLogRow } from "../../../lib/api.ts";');
  });

  test("toggle is a real type=button with aria-expanded/aria-controls and localized accessible name", () => {
    expect(SOURCE).toMatch(
      /<button\s+type="button"\s+className="btn-ghost btn-sm"\s+aria-expanded=\{open\}\s+aria-controls=\{panelId\}\s+aria-label=\{open \? `\$\{t\("collapseToggle"\)\} — \$\{detailsAria\}` : detailsAria\}/,
    );
    expect(SOURCE).toMatch(/const detailsAria = t\("detailsAria", \{ action: label\("action", row\.action\) \}\);/);
    expect(SOURCE).toContain('const baseId = useId().replace(/[^A-Za-z0-9_-]/g, "");');
    expect(SOURCE).toMatch(/const panelId = `audit-detail-\$\{baseId\}-\$\{row\.id\}`;/);
    expect(SOURCE).not.toMatch(/role="button"|onMouseDown|onKeyDown/);
    // Table structure: caption, scoped headers, focusable scroll region.
    expect(SOURCE).toContain('<caption className="sr-only">{t("logCaption")}</caption>');
    expect((SOURCE.match(/<th scope="col">/g) ?? []).length).toBe(5);
    expect(SOURCE).toContain('role="region"');
    expect(SOURCE).toContain("tabIndex={0}");
  });

  test("no raw color literals and no hard-coded Korean in the changed UI files", () => {
    expect(SOURCE).not.toMatch(RAW_COLOR);
    expect(DATA).not.toMatch(RAW_COLOR);
    expect(stripComments(SOURCE)).not.toMatch(HANGUL);
    expect(stripComments(DATA)).not.toMatch(HANGUL);
  });
});

describe("catalog keys for admin.audit (ko/en/ja parity)", () => {
  const NEW_KEYS = [
    "colDetails",
    "detailsToggle",
    "collapseToggle",
    "detailsAria",
    "detailPanelAria",
    "fieldIp",
    "fieldUserAgent",
    "fieldRoute",
    "fieldDetail",
    "fieldAttemptedUserId",
    "notRecorded",
  ];
  const EN_EXPECTED: Record<string, string> = {
    colDetails: "Details",
    detailsToggle: "Details",
    collapseToggle: "Collapse",
    detailsAria: "Details for {action}",
    detailPanelAria: "Audit detail fields",
    fieldIp: "IP address",
    fieldUserAgent: "User agent",
    fieldRoute: "Route",
    fieldDetail: "Detail code",
    fieldAttemptedUserId: "Attempted user ID",
    notRecorded: "Not recorded",
  };

  test("all active catalogs carry the same admin.audit key set with non-empty strings", () => {
    const sets = LOCALES.map((locale) => Object.keys(lookup(CATALOGS[locale], "admin.audit") as object).sort());
    expect(sets[1]).toEqual(sets[0]);
    expect(sets[2]).toEqual(sets[0]);
    for (const locale of LOCALES) {
      for (const key of NEW_KEYS) {
        const v = lookup(CATALOGS[locale], `admin.audit.${key}`);
        expect(typeof v).toBe("string");
        expect((v as string).length).toBeGreaterThan(0);
      }
      expect(lookup(CATALOGS[locale], "admin.audit.detailsAria")).toContain("{action}");
    }
  });

  test("English source strings match the design; ja/en do not contain Hangul", () => {
    for (const [key, expected] of Object.entries(EN_EXPECTED)) {
      expect(tr("en", `admin.audit.${key}`)).toBe(expected);
    }
    for (const locale of ["en", "ja"] as const) {
      for (const key of NEW_KEYS) {
        expect(tr(locale, `admin.audit.${key}`)).not.toMatch(HANGUL);
      }
    }
    // The new labels are actually localized, not copies of the master.
    for (const key of NEW_KEYS) {
      expect(tr("ko", `admin.audit.${key}`)).not.toBe(tr("en", `admin.audit.${key}`));
    }
  });

  test("every admin.audit key referenced in AuditSection resolves in ko/en/ja", () => {
    const used = [...new Set([...SOURCE.matchAll(/(?<![\w$.])t\("([^"]+)"/g)].map((m) => m[1]))];
    expect(used.length).toBeGreaterThan(0);
    expect(used).toContain("fieldAttemptedUserId");
    for (const key of used) {
      for (const locale of LOCALES) {
        expect(typeof lookup(CATALOGS[locale], `admin.audit.${key}`)).toBe("string");
      }
    }
  });
});
