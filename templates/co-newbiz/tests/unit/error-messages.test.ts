// T4 (design 2026-10-23-i18n-ui-adoption §3.5): the client helper resolves
// envelope errors from `errors.codes.<code>` catalog keys and falls back to
// the server message for unknown codes. Catalog key parity across locales is
// asserted globally by i18n-parity.test.ts; here we pin the helper contract,
// that every produced code has a catalog entry in BOTH catalogs, and — the
// regression this test exists for — that **the codes the route handlers
// actually emit** stay a subset of each catalog. Parity alone let a route ship
// `propagation_item_closed` with no catalog entry (the QA review caught it),
// because a key that exists nowhere cannot drift.
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import ko from "../../app/web-next/locales/ko.json";
import en from "../../app/web-next/locales/en.json";
import { apiErrorKey, resolveApiErrorText, setApiErrorTranslator } from "../../app/web-next/lib/error-messages.ts";

type Catalog = Record<string, unknown>;

function codesOf(catalog: Catalog): Record<string, string> {
  const errors = catalog.errors as Catalog;
  const codes = errors.codes as Catalog;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(codes)) out[k] = String(v);
  return out;
}

/**
 * API 라우트가 실제로 내보내는 코드 — `fail(<status>, "code"`, `badRequest("code"`,
 * `unprocessable("code"`, `unauthorized("code"`, `forbidden("code"` 형태를 정적으로
 * 읽는다(실행 없이 전체 표면). `notFound()`가 쓰는 `not_found`도 카탈로그에 있다.
 */
const CODE_CALL = /(?:fail\(\s*\d{3}\s*,|badRequest\(|unprocessable\(|unauthorized\(|forbidden\()\s*"([a-z0-9_]+)"/g;

function routeFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) routeFiles(full, out);
    else if (name.endsWith(".ts")) out.push(full);
  }
  return out;
}

function emittedCodes(): { codes: Set<string>; files: number } {
  const codes = new Set<string>();
  const files = routeFiles("app/web-next/app/api");
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const match of source.matchAll(CODE_CALL)) codes.add(match[1]);
  }
  return { codes, files: files.length };
}

/**
 * 동결 목록의 **종료 상태**. 선행 부채(라우트가 내보내지만 `errors.codes`에 없던 코드
 * 42건)를 전부 등록하면서 목록을 비웠다 — 화면이 서버의 영어 원문으로 폴백하는 코드는
 * 이제 없다. 빈 배열은 "면제 없음"이라는 뜻이고, 아래 테스트가 그것을 못박는다.
 *
 * **여기에 코드를 다시 넣지 않는다.** 예외가 정말 필요한 경우(사용자에게 절대 닿지 않는
 * 순수 개발자 불변식 등)에도 카탈로그에 일반 문구를 넣는 쪽을 먼저 검토한다 — 실제로
 * 내부 전용에 가까운 `handler_default_invalid`·`scheduler_env_missing`도 "관리자에게
 * 문의하세요" 문구로 등록했고, 면제는 한 건도 남기지 않았다. 그래도 면제가 필요하면
 * 코드와 **이유**를 함께 적고, 그 사실이 이 diff에서 드러나게 한다(조용한 미등록 금지).
 */
const UNREGISTERED_BASELINE: readonly string[] = [];

describe("error-messages (envelope code → catalog text)", () => {
  test("every errors.codes key exists and is non-empty in ko and en", () => {
    const koCodes = codesOf(ko);
    const enCodes = codesOf(en);
    expect(Object.keys(koCodes).length).toBeGreaterThan(200);
    expect(Object.keys(koCodes).sort()).toEqual(Object.keys(enCodes).sort());
    for (const [code, text] of Object.entries(koCodes)) expect(text.trim(), `ko.${code}`).not.toBe("");
    for (const [code, text] of Object.entries(enCodes)) expect(text.trim(), `en.${code}`).not.toBe("");
  });

  test("every emitted route code is registered in both catalogs", () => {
    const { codes, files } = emittedCodes();
    // 표면이 비어 있으면 이 테스트는 아무것도 지키지 않는다 — 최소 규모를 함께 못박는다.
    expect(files).toBeGreaterThan(100);
    expect(codes.size).toBeGreaterThan(200);
    const koCodes = codesOf(ko);
    const enCodes = codesOf(en);
    const baseline = new Set(UNREGISTERED_BASELINE);
    const missingKo = [...codes].filter((c) => !(c in koCodes) && !baseline.has(c)).sort();
    const missingEn = [...codes].filter((c) => !(c in enCodes) && !baseline.has(c)).sort();
    expect(missingKo, `ko 카탈로그에 없는 코드: ${missingKo.join(", ")}`).toEqual([]);
    expect(missingEn, `en 카탈로그에 없는 코드: ${missingEn.join(", ")}`).toEqual([]);
  });

  test("no code is exempt — the frozen baseline is empty", () => {
    // 면제 목록이 다시 생기면 이 테스트가 먼저 깨진다. 미등록 코드를 숨기려면 면제를
    // 추가하는 것이 아니라 카탈로그에 문구를 쓰거나, 면제와 이유를 이 diff에 드러내고
    // 이 단언 자체를 리뷰에서 통과시켜야 한다.
    expect(UNREGISTERED_BASELINE).toEqual([]);
  });

  test("the frozen baseline only shrinks — a code it lists must not become registered silently", () => {
    // baseline은 "이 PR 이전부터 있던 미등록 코드"의 동결 목록이다. 하나를 번역했으면
    // 목록에서 지워야 한다 — 지우지 않으면 다음 새 코드가 그 자리에 숨을 수 있다.
    const koCodes = codesOf(ko);
    const nowRegistered = UNREGISTERED_BASELINE.filter((c) => c in koCodes);
    expect(nowRegistered, `등록됐으니 baseline에서 지우세요: ${nowRegistered.join(", ")}`).toEqual([]);
    expect([...UNREGISTERED_BASELINE].sort()).toEqual([...UNREGISTERED_BASELINE]);
  });

  test("the propagation 409 code (rerun + dismiss) is registered with its state placeholder", () => {
    // 이 코드는 회귀의 진원지였다 — 라우트가 내보내는데 카탈로그에 없었다.
    expect(codesOf(ko).propagation_item_closed).toContain("{state}");
    expect(codesOf(en).propagation_item_closed).toContain("{state}");
  });

  test("apiErrorKey builds the errors.codes.<code> key", () => {
    expect(apiErrorKey("role_required")).toBe("errors.codes.role_required");
  });

  test("known codes resolve through the installed translator (active-locale catalog)", () => {
    setApiErrorTranslator((code) => codesOf(ko)[code] ?? null);
    try {
      expect(resolveApiErrorText("role_required", "Requires the analyst role or higher.")).toBe(
        codesOf(ko).role_required,
      );
      // unknown code falls back to the server message
      expect(resolveApiErrorText("no_such_code_anywhere", "Server developer prose.")).toBe("Server developer prose.");
    } finally {
      setApiErrorTranslator(null);
    }
  });

  test("envelope details feed ICU interpolation for a parameterized code", () => {
    // `{state}`는 인자로 온다 — 번역기가 값을 못 받으면 next-intl이 렌더에서 던진다.
    setApiErrorTranslator((code, values) =>
      code === "propagation_item_closed"
        ? String(codesOf(ko)[code]).replace("{state}", String(values?.state ?? "—"))
        : null,
    );
    try {
      expect(resolveApiErrorText("propagation_item_closed", "Already open.", { state: "dismissed" })).toBe(
        "이 전파 항목은 이미 dismissed 상태입니다.",
      );
    } finally {
      setApiErrorTranslator(null);
    }
  });

  test("without a translator (SSR/tests) the server message passes through", () => {
    setApiErrorTranslator(null);
    expect(resolveApiErrorText("role_required", "Requires the analyst role or higher.")).toBe(
      "Requires the analyst role or higher.",
    );
  });
});
