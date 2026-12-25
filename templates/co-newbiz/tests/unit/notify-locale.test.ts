// @version 1.0.0
// Notification locale resolution and email/digest rendering (batch D, ADR-0230 /
// design 2026-12-16-llm-output-locale Q7 default ko, Q8 recipient locale from
// app_user.preferred_locale). Locale values are validated against the registry
// (app/web-next/i18n/locales.json); unknown/retired/missing values fall back to
// the registry default ko. Email and digest strings come from the shared
// `notifications.*` catalogs (ko/en parity; en carries no Hangul).
import { describe, expect, test } from "bun:test";
import {
  defaultNotifyLocale,
  formatNotifyMessage,
  notifyMessage,
  notifySeverityLabel,
  resolveNotifyLocale,
  resolveRecipientLocale,
  type NotifyLocaleRegistry,
} from "../../db/lib/notify/locale.ts";
import { renderEmailBody, type NotifyView } from "../../db/lib/notify/email.ts";
import { renderDigestEmail } from "../../scripts/co-newbiz/jobs/notify-digest.ts";

const HANGUL = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/;

const VIEW: NotifyView = {
  title: "Watch rule: revenue delta breached",
  severity: "urgent",
  triggerType: "kill_criteria",
  projectCode: "PRJ-0001",
  projectName: "Second Battery Plant",
  deepLink: "https://newbiz.example.org/projects/PRJ-0001",
};

const fakeDb = (result: unknown, throws = false) => ({
  query: (_sql: string) => ({
    get: (_param?: unknown) => {
      if (throws) throw new Error("no such column: preferred_locale");
      return result;
    },
  }),
});

describe("locale resolution helper", () => {
  test("valid registry locales (including preview) resolve; missing/unknown/retired fall back to default ko", () => {
    expect(defaultNotifyLocale()).toBe("ko");
    expect(resolveNotifyLocale("en")).toBe("en");
    expect(resolveNotifyLocale("ko")).toBe("ko");
    expect(resolveNotifyLocale(undefined)).toBe("ko");
    expect(resolveNotifyLocale(null)).toBe("ko");
    expect(resolveNotifyLocale("")).toBe("ko");
    expect(resolveNotifyLocale("ja")).toBe("ja"); // preview is a resolvable registry locale
    expect(resolveNotifyLocale("EN")).toBe("ko");
    expect(resolveNotifyLocale(42)).toBe("ko");
  });

  test("injected registry drives default and status (preview accepted, retired skipped)", () => {
    const registry: NotifyLocaleRegistry = {
      defaultLocale: "ko",
      locales: [
        { code: "ko", status: "active", fallback: [] },
        { code: "en", status: "active", fallback: ["ko"] },
        { code: "ja", status: "retired", fallback: ["en", "ko"] },
        { code: "fr", status: "preview", fallback: ["en", "ko"] },
      ],
    };
    expect(resolveNotifyLocale("fr", registry)).toBe("fr");
    expect(resolveNotifyLocale("ja", registry)).toBe("ko");
    expect(resolveNotifyLocale("zz", registry)).toBe("ko");
    const customDefault: NotifyLocaleRegistry = {
      defaultLocale: "en",
      locales: [
        { code: "ko", status: "active" },
        { code: "en", status: "active" },
      ],
    };
    expect(resolveNotifyLocale("zz", customDefault)).toBe("en");
  });

  test("recipient locale comes from app_user.preferred_locale (never a cookie)", () => {
    expect(resolveRecipientLocale(fakeDb({ preferred_locale: "en" }), "u1")).toBe("en");
    expect(resolveRecipientLocale(fakeDb({ preferred_locale: "ko" }), "u1")).toBe("ko");
    expect(resolveRecipientLocale(fakeDb({ preferred_locale: null }), "u1")).toBe("ko");
    expect(resolveRecipientLocale(fakeDb({ preferred_locale: "xx" }), "u1")).toBe("ko");
    expect(resolveRecipientLocale(fakeDb(undefined), "u1")).toBe("ko");
    expect(resolveRecipientLocale(fakeDb(null, true), "u1")).toBe("ko");
    expect(resolveRecipientLocale(fakeDb({ preferred_locale: "en" }), null)).toBe("ko");
  });

  test("catalog lookup + placeholder formatting + fallback chain", () => {
    expect(formatNotifyMessage("Severity: {severity} | Trigger: {triggerType}", { severity: "Urgent" })).toBe(
      "Severity: Urgent | Trigger: ",
    );
    expect(notifyMessage("en", "notifications.email.severityPrefix")).toBe("Severity");
    expect(notifyMessage("ko", "notifications.email.severityPrefix")).toBe("심각도");
    expect(notifyMessage("en", "notifications.digest.subject", { count: 3 })).toBe(
      "[co-newbiz] Notification digest (3)",
    );
    expect(notifyMessage("xx", "notifications.email.subject", { severity: "긴급", title: "T" })).toBe(
      "[co-newbiz] 긴급: T",
    );
    // A registry locale without a static catalog follows its registry fallback chain.
    const registry: NotifyLocaleRegistry = {
      defaultLocale: "ko",
      locales: [
        { code: "ko", status: "active", fallback: [] },
        { code: "en", status: "active", fallback: ["ko"] },
        { code: "fr", status: "preview", fallback: ["en", "ko"] },
      ],
    };
    expect(notifyMessage("fr", "notifications.digest.open", {}, registry)).toBe("Open");
    expect(notifyMessage("en", "notifications.missing.key")).toBe("notifications.missing.key");
  });

  test("severity labels localized for all severities; unknown passes through", () => {
    const sevs = ["opportunity", "warning", "urgent", "info", "ops"] as const;
    expect(sevs.map((s) => notifySeverityLabel(s, "en"))).toEqual(["Opportunity", "Warning", "Urgent", "Info", "Ops"]);
    expect(sevs.map((s) => notifySeverityLabel(s, "ko"))).toEqual(["기회", "주의", "긴급", "알림", "운영"]);
    expect(notifySeverityLabel("custom", "en")).toBe("custom");
    expect(notifySeverityLabel("", "en")).toBe("");
  });
});

describe("renderEmailBody locale catalogs", () => {
  test("en: subject, severity/trigger/project lines, action label and footer are English with no Hangul", () => {
    const body = renderEmailBody({ ...VIEW, locale: "en" });
    expect(body.subject).toBe("[co-newbiz] Urgent: Watch rule: revenue delta breached");
    expect(body.text).toContain("Severity: Urgent | Trigger: kill_criteria");
    expect(body.text).toContain("Project: PRJ-0001 · Second Battery Plant");
    expect(body.text).toContain("Open: https://newbiz.example.org/projects/PRJ-0001");
    expect(body.text).toContain("The full payload is visible in the app only.");
    expect(body.html).toContain("Severity: Urgent");
    expect(body.html).toContain(">Open in co-newbiz</a>");
    expect(body.html).toContain("No figures or document content are included.");
    for (const part of [body.subject, body.text, body.html]) expect(part).not.toMatch(HANGUL);
  });

  test("ko default preserves the existing Korean email wording", () => {
    const body = renderEmailBody(VIEW);
    expect(body.subject).toBe("[co-newbiz] 긴급: Watch rule: revenue delta breached");
    expect(body.text).toContain("심각도: 긴급 | 트리거: kill_criteria");
    expect(body.text).toContain("프로젝트: PRJ-0001 · Second Battery Plant");
    expect(body.text).toContain("바로가기: https://newbiz.example.org/projects/PRJ-0001");
    expect(body.text).toContain(
      "본 알림에는 수치나 문서 내용이 포함되지 않습니다. 전체 내용은 앱에서만 확인할 수 있습니다.",
    );
    expect(body.html).toContain(">co-newbiz에서 열기</a>");
    expect(body.html).toContain("수치·문서 내용은 포함되지 않습니다.");
  });

  test("invalid locale falls back to ko through the registry", () => {
    const body = renderEmailBody({ ...VIEW, locale: "fr" });
    expect(body.text).toContain("심각도: 긴급");
    expect(body.subject).toContain("긴급");
  });
});

describe("renderDigestEmail locale catalogs", () => {
  const items = [
    { view: { ...VIEW, severity: "warning" as const, locale: "en" } },
    {
      view: {
        ...VIEW,
        title: "Staleness threshold reached",
        severity: "info" as const,
        triggerType: "staleness",
        projectCode: undefined,
        projectName: undefined,
        deepLink: undefined,
        locale: "en",
      },
    },
  ];

  test("en: digest subject/body/severity/action/footer are English with no Hangul", () => {
    const body = renderDigestEmail(items, "en");
    expect(body.subject).toBe("[co-newbiz] Notification digest (2)");
    expect(body.text).toContain("Here is today's notification digest.");
    expect(body.text).toContain(
      "- [Warning] Watch rule: revenue delta breached | Trigger: kill_criteria | Project: PRJ-0001",
    );
    expect(body.text).toContain("- [Info] Staleness threshold reached | Trigger: staleness");
    expect(body.text).toContain("https://newbiz.example.org/projects/PRJ-0001");
    expect(body.text).toContain("The full payload is visible in the app only.");
    expect(body.html).toContain("<strong>Notification digest (2)</strong>");
    expect(body.html).toContain(">Open</a>");
    expect(body.html).toContain("— Warning / kill_criteria / PRJ-0001");
    for (const part of [body.subject, body.text, body.html]) expect(part).not.toMatch(HANGUL);
  });

  test("ko default preserves the existing Korean digest wording", () => {
    const body = renderDigestEmail([
      { view: { ...VIEW, severity: "warning" } },
      {
        view: {
          ...VIEW,
          severity: "info",
          title: "Staleness threshold reached",
          projectCode: undefined,
          deepLink: undefined,
        },
      },
    ]);
    expect(body.subject).toBe("[co-newbiz] 알림 요약 2건");
    expect(body.text).toContain("오늘의 알림 요약입니다.");
    expect(body.text).toContain(
      "- [주의] Watch rule: revenue delta breached | 트리거: kill_criteria | 프로젝트: PRJ-0001",
    );
    expect(body.text).toContain("- [알림] Staleness threshold reached | 트리거: kill_criteria");
    expect(body.text).toContain(
      "본 알림에는 수치나 문서 내용이 포함되지 않습니다. 전체 내용은 앱에서만 확인할 수 있습니다.",
    );
    expect(body.html).toContain("<strong>알림 요약 2건</strong>");
    expect(body.html).toContain(">열기</a>");
  });

  test("view locale alone (no explicit locale param) selects the catalog; invalid falls back to ko", () => {
    const en = renderDigestEmail(items);
    expect(en.subject).toBe("[co-newbiz] Notification digest (2)");
    expect(en.text).not.toMatch(HANGUL);
    const invalid = renderDigestEmail(items, "zz");
    expect(invalid.subject).toContain("알림 요약 2건");
  });
});
