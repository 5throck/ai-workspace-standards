// 위키 캡처 이미지 서빙(읽기 전용). 요청 로케일의 docs/wiki/<locale>/images/ PNG를
// 읽고, 없으면 레지스트리 폴백 체인(ja → en → ko, en → ko) 순으로 찾는다 —
// public/ 복사(이중 SSOT)나 generated 번들 삽입(6.5MB)은 기각된 길이고, 프로덕션
// 런타임 이미지가 docs/를 싣는 것이 실측 근거다(2026-10-23 위키 인앱 뷰어 설계 D4).
// 파일명은 생성기가 박아 넣은 허용목록으로만 해석된다 — path.basename 정규화 후
// 목록 밖 이름(traversal 시도 포함)은 무조건 404다. 인증은 authenticate() — 같은
// 오리진 <img> 요청에 세션 쿠키가 자동 실리므로 인증 필요 이미지도 <img>로 그려진다
// (설계 D7).
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { authenticate } from "../../../../../lib/auth.ts";
import { decodePathSegment, resolveWikiImageFile, wikiLocaleChain } from "../../../../../lib/wiki.ts";
import { notFound } from "../../../../../lib/envelope.ts";
import { defaultLocale, isLocale } from "../../../../../i18n/config.ts";

// import.meta.dirname does not survive Turbopack bundling (undefined in the
// production container). Walk up from cwd looking for docs/wiki/<locale>/images
// for the requested locale and its registry fallback chain.
function resolveWikiImagePath(name: string, locale: string): string | null {
  const locales = wikiLocaleChain(locale);
  let dir = process.cwd();
  for (let i = 0; i < 8; i++) {
    for (const candidateLocale of locales) {
      const candidate = path.join(dir, "docs", "wiki", candidateLocale, "images", name);
      if (existsSync(candidate)) return candidate;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export async function GET(request: Request, { params }: { params: Promise<{ file: string }> }) {
  const auth = authenticate(request);
  if (!auth.ok) return auth.response;
  const { file: rawFile } = await params;
  // 슬러그 경로와 같은 방어(실측: 세그먼트가 인코딩된 채 도달할 수 있다) —
  // 허용목록은 전부 ASCII라 오늘 원값과 동일하지만, 클라이언트가 인코딩해 보내는
  // 꼴에서도 같은 이름으로 성립하게 키 집합 조회 전에 한 번 푼다.
  const name = resolveWikiImageFile(decodePathSegment(rawFile));
  if (!name) return notFound(`No wiki image named ${name ?? rawFile}.`);
  const rawLocale = new URL(request.url).searchParams.get("locale");
  const locale = rawLocale && isLocale(rawLocale) ? rawLocale : defaultLocale;
  const filePath = resolveWikiImagePath(name, locale);
  if (!filePath) return notFound(`No wiki image named ${name}.`);
  let bytes: Buffer;
  try {
    const st = statSync(filePath);
    // ETag는 크기+mtime(설계 D4) — 캡처는 같은 이름으로 덮어쓰이므로 immutable
    // 캐시는 재촬영이 묻히는 함정이다. 짧은 max-age + ETag 재검증으로 둔다.
    const etag = `"wiki-img-${st.size}-${Math.floor(st.mtimeMs)}"`;
    if (request.headers.get("if-none-match") === etag) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: etag,
          "Cache-Control": "public, max-age=300",
        },
      });
    }
    bytes = readFileSync(filePath);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(st.size),
        "Cache-Control": "public, max-age=300",
        ETag: etag,
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    // 허용목록에 있지만 파일이 사라진 경우(투영 스테일) — 404가 정직한 답이다.
    return notFound(`No wiki image named ${name}.`);
  }
}
