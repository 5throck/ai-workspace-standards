---
governance_doc_id: gov-des-02
layer: docs-content
title: "디자인 가이드 — 토큰·타이포·간격"
scope: co-newbiz
owner_agent: design-system-agent
version: "1.0.0"
effective_from: "2026-09-05"
lang: ko
lang_reason: source-material
counterpart: design-tokens.md
---
# 화면의 색·글자·간격은 왜 코드에 직접 적지 않는가

> **언어**: [English](design-tokens.md) · **한국어**

화면을 만들 때 "이 버튼은 파란색"이라고 코드에 직접 색상 값을 적어 넣으면, 나중에 브랜드 색을
바꾸거나 어두운 화면(다크모드)을 지원하려 할 때 화면 수백 개를 일일이 찾아 고쳐야 합니다.
그래서 co-newbiz는 색·간격·글자 크기 같은 값을 **디자인 토큰**이라는 이름표가 붙은 변수로
미리 정의해두고 화면 코드는 그 이름표만 참조하게 만듭니다.

이 토큰의 유일한 원본은 실제 서비스 화면(`app/web-next`)이 쓰는 `app/styles.css`이고
그 설계 의도를 글로 정리한 것이 `docs/design-system/design-guide.md`입니다. 지금 이 문서를 읽고 있는
`/library` 화면도 앱의 다른 모든 화면과 똑같이 이 `app/styles.css`를 직접 불러 쓰기 때문에
(ADR-0108 — 별도로 빌드되는 문서 포털이 없어지고 앱 자체가 유일한 렌더링 표면이 됨), 색깔을
서로 "맞추는" 별도 작업 자체가 필요 없습니다 — 애초에 같은 CSS를 보고 있는 같은 화면입니다.

## 색 토큰

토큰의 이름은 "무슨 색인지"가 아니라 "어디에 쓰이는지"를 나타냅니다. 예를 들어 `--accent`는
"파란색"이 아니라 "강조가 필요한 곳에 쓰는 색"이라는 뜻입니다 — 나중에 브랜드 색이 바뀌어도
이름은 그대로 두고 값만 바꾸면 전체 화면에 반영됩니다.

| 토큰 | 용도 |
|---|---|
| `--bg`, `--fg`, `--surface`, `--surface-2`, `--surface-elevated` | 기본 배경·본문 글자·3단계 표면(패널/은은한 채움/돌출 표면) |
| `--muted-bg`, `--muted-fg` | 흐린 채움과 보조 설명 글자 |
| `--border`, `--border-subtle`, `--border-bright` | 경계선 색 — 기본 / 은은한 구분선 / 강조 외곽선 |
| `--primary` (+ `--primary-h/s/l` 채널, `--primary-dim/-bg/-border`) | 브랜드·강조색 — HSL 채널 위에 정의되어 투명도 변형을 동적으로 파생 |
| `--accent`, `--accent-fg` | 사용자가 상호작용하는 요소의 강조색(링크, 현재 선택된 탭 등). `--accent-fg`는 강조 배경 **위에** 쓰는 전경색 — 라이트 테마 `#ffffff` — 로, 강조 배경을 채운 버튼이 4.5:1 대비를 유지하게 합니다 |
| `--success`, `--warning`, `--danger` (+ `-bg` 변형) | 승인·주의·위험 신호의 상태색. 채움·테두리용이며, 글자색은 `--green-fg`/`--amber-fg`/`--red-fg`를 쓴다. |
| `--green-bg/-fg/-border`, `--amber-*`, `--red-*` | 등급 칩 색(라이트·다크 튜닝 쌍) |
| `--input-bg`, `--hover-bg`, `--sidebar-bg` | 테마 범위 상호작용 표면(하드코딩된 흰색·검정 없음) |

화면을 만들 때 색은 반드시 이 토큰으로만 지정하며 코드에 직접 `#0000FF` 같은 색상 값을 써넣지
않습니다. 실제 서비스 화면은 `[data-theme="dark"]` 속성으로 밝음/어두움을 전환하고 이 문서
포털은 `:root`(기본값) → `prefers-color-scheme`(기기 설정 자동 감지) → `.dark`(사용자가 수동으로
켠 경우)의 3단계로 전환합니다 — 전환을 트리거하는 방식(스위치)은 두 화면이 서로 다르지만 전환
결과로 나오는 색상 값 자체는 동일하게 맞춰져 있습니다.

## 글자 크기·간격

- 본문 글자는 14px(`--fs-body`, 0.875rem), 줄간격은 1.55배(design-guide ≥1.55 드리프트 해소로 1.5에서 상승, 2026-10-22 리뷰; 표는 `--lh-table` 1.35배)이고 긴 글은
  15~16px을 쓸 수 있습니다. 캡션·출처·단위는 13px(`--fs-caption`, 0.8125rem)로 보조 정보에만
  쓰며 값에는 쓰지 않습니다. 13px 아래의 마이크로 텍스트 단계는 없습니다(Wave U-2에서 12px 단계를
  없앴습니다). 단계 막대·탭·표 셀 글자는 14px입니다. 이 크기 차이가 화면에서 "이게 제목인지 본문인지
  부가 설명인지"를 구분하는 기준이 됩니다.
- 요소 사이의 간격은 `--space-1..8` 토큰(4/8/12/16/24/32px, `--space-5`·`--space-7`은 의도적으로
  비워 둠)으로 맞추고 새 CSS는 임의의 rem 값 대신 이 토큰을 씁니다. 임의의 숫자(예: 13px, 17px)를
  쓰지 않아 화면마다 여백이 들쭉날쭉해 보이지 않게 합니다.
- 모서리 반경은 토큰 스케일(`--radius-sm`, `--radius-md`(0.625rem), `--radius-lg`,
  `--radius-full`(필/원형))로만 지정하며 px 값을 직접 쓰지 않습니다. `--radius-md`는
  버튼·입력창·칩 같은 대화형 컨트롤의 기본값입니다.
- 상단 바 높이는 `--topbar-h` 토큰(`primitive.size.topbarH` 3.2rem, 880px 이하에서는 `topbarHPhone` 3.9rem)입니다. 상단 바 아래에 붙는 모든 sticky 오프셋은 이 토큰에서 파생하며(`top: var(--topbar-h)` 또는 `calc(var(--topbar-h) + var(--space-8))`), 2.7rem·3.2rem·5.2rem 같은 직접 값을 쓰지 않습니다.
- 터치 대상: `--touch-target`(44px, `primitive.size.touchTarget`)은 거친 포인터(터치)에서 880px 이하일 때 대화형 컨트롤의 최소 높이(아이콘 전용 컨트롤은 최소 너비 포함)입니다. 거친 포인터의 폼 컨트롤은 iOS의 포커스 확대를 막도록 `--fs-input`(1rem, `primitive.font.sizeInput`)을 쓰며 `design:lint`의 14px 하한에는 영향이 없습니다.
- 금액은 소수점 없는 정수 + 백만원 단위로, 천 단위마다 콤마를 찍어 표기합니다(예: 9,000).
  모든 화면에서 이 표기 방식을 통일합니다.

## 🌐 외부 참고 — 디자인 토큰은 업계에서 어떻게 관리되는가

2026년 기준 업계 표준은 W3C가 정한 공통 포맷(디자인 도구와 코드가 서로 다른 형식으로 토큰을
내보내던 문제를 해결한 규격)과, **원시값 → 의미명 → 컴포넌트별 값**의 3단계 구조입니다. 예를
들어 `blue-500`(원시값) → `action-color`(의미명) → `button-bg-primary`(버튼 전용 값)처럼
계층을 나누면, 값 하나만 바꿔도 그 값을 참조하는 모든 화면에 깔끔하게 전파됩니다. co-newbiz의
`--bg`/`--text`/`--border`/`--accent` 체계는 이미 "용도 기반 의미명" 계층을 따르고 있어 이
흐름에 부합합니다. 업계는 또한 토큰 목록을 30~50개 정도로 작게 시작할 것과, 토큰 변경을 공유
API를 바꾸는 것과 같은 무게로 신중히 다룰 것을 권고합니다. 출처·상세는
[docs/research/design-token-architecture.md] 문서 참조 (조사일 2026-09-05).

## 출처 매핑

| 주장 | 근거 |
|---|---|
| 토큰 목록 | app/web-next/app/styles.css, docs/design-system/design-guide.md |
| 금액 표기 | ADR-0061(dd value_impact 단위), 2026-09-05 디자인 정비 PR #219 |
| 토큰 아키텍처 관행 | docs/research/design-token-architecture.md |
| 단일 렌더링 표면(별도 테마 동기화 불필요) | ADR-0108, app/web-next/app/library/page.tsx |
