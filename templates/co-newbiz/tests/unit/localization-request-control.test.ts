// Shared localization request controls render acceptance (design
// 2026-12-21-localization-request-workflow §3/§5): analyst sees the explicit
// request button for requestable metadata, queued state disables it, and
// viewer/no-metadata renders no action; batch button renders count and just
// emits no request during static render.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_BATCH_ITEMS, chunkBatchItems } from "../../app/web-next/lib/localization/batch-limits.ts";

const WEB = join(import.meta.dirname, "../../app/web-next");
const { renderToStaticMarkup } = require(`${WEB}/node_modules/react-dom/server.js`) as {
  renderToStaticMarkup: (el: unknown) => string;
};
const { createElement } = require(`${WEB}/node_modules/react/index.js`) as {
  createElement: (type: unknown, props: unknown, ...c: unknown[]) => unknown;
};
const { NextIntlClientProvider } = require(`${WEB}/node_modules/next-intl`) as {
  NextIntlClientProvider: unknown;
};
const en = JSON.parse(readFileSync(join(WEB, "locales/en.json"), "utf8")) as Record<string, unknown>;
const { LocalizedContentStatus } = require(`${WEB}/components/LocalizedContentStatus.tsx`) as {
  LocalizedContentStatus: unknown;
};
const { RequestAllTranslationsButton } = require(`${WEB}/components/RequestAllTranslationsButton.tsx`) as {
  RequestAllTranslationsButton: unknown;
};

function render(props: Record<string, unknown>, type: unknown = LocalizedContentStatus): string {
  return renderToStaticMarkup(
    createElement(
      NextIntlClientProvider,
      { locale: "en", messages: en, timeZone: "Asia/Seoul" },
      createElement(type, props),
    ),
  );
}

const localization = {
  requested: "en",
  served: { "/rationale": "ko" },
  fallbacks: ["/rationale"],
  stale: [],
  provenance: { "/rationale": "generated" },
  request: {
    entityType: "opportunity",
    entityId: "opp-1",
    locale: "en",
    fields: ["/rationale"],
    state: "idle",
    jobId: null,
    updatedAt: null,
    errorCode: null,
  },
};

describe("LocalizationRequestControl render", () => {
  test("shows the explicit request button for an authorized analyst and no render-time request attribute", () => {
    const html = render({ localization, canRequestOverride: true });
    expect(html).toContain("Request translation");
    expect(html).toContain('data-testid="localization-request-button"');
    expect(html).toContain('data-request-state="idle"');
    expect(html).not.toContain("Requesting");
  });

  test("hides the request action when the viewer lacks write role or no request metadata exists", () => {
    expect(render({ localization, canRequestOverride: false })).not.toContain("localization-request-button");
    expect(render({ localization: { ...localization, request: null } }, LocalizedContentStatus)).not.toContain(
      "localization-request-button",
    );
  });

  test("queued state disables the button and announces status", () => {
    const html = render({
      localization: {
        ...localization,
        request: { ...localization.request, state: "queued", jobId: "job-1" },
      },
      canRequestOverride: true,
    });
    expect(html).toContain("Translation requested — queued");
    expect(html).toMatch(/<button[^>]*disabled/);
    expect(html).toContain('data-request-job-id="job-1"');
  });

  test("batch control renders the target count for an analyst and hides for viewers", () => {
    const items = [
      { entityType: "opportunity", entityId: "opp-1", locale: "en", fields: ["/rationale"] },
      { entityType: "opportunity", entityId: "opp-1", locale: "ja", fields: ["/rationale"] },
    ];
    const html = render({ items, canRequestOverride: true }, RequestAllTranslationsButton);
    expect(html).toContain("Request missing translations (2)");
    expect(html).toContain('data-testid="localization-request-all-button"');
    expect(render({ items, canRequestOverride: false }, RequestAllTranslationsButton)).toBe("");
  });
});

describe("batch chunking", () => {
  test("splits targets into MAX_BATCH_ITEMS chunks and keeps order", () => {
    expect(MAX_BATCH_ITEMS).toBe(50);
    expect(chunkBatchItems([])).toEqual([]);
    const items = Array.from({ length: 120 }, (_, i) => i);
    const chunks = chunkBatchItems(items);
    expect(chunks.map((c) => c.length)).toEqual([50, 50, 20]);
    expect(chunks.flat()).toEqual(items);
  });
});
