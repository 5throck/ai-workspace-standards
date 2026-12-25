---
lang: ko
lang_reason: source-material
counterpart: mcp-user-guide.md
---

# MCP 사용자 안내서 — AI 클라이언트 연결하기

> **언어**: [English](mcp-user-guide.md) · **한국어**

**독자**: AI 클라이언트(Claude Code, Claude Desktop, Gemini CLI, Codex, Claude.ai, ChatGPT)로 co-newbiz를 쓰려는 analyst와 viewer
**대상 아님**: 관리자와 릴리스 담당자(`mcp-admin-guide.md` 참조)

## 이 안내서가 다루는 것

MCP로 AI 클라이언트를 co-newbiz에 연결하는 방법 — 어느 길을 고를지, 개인 API 토큰을 발급하는 법, 설정 예시를 등록하는 법, 도구가 할 수 있는 일, 연결이 안 될 때 살필 것. 구조 설명은 `docs/architecture/mcp-integration.md`에 있고 이 안내서는 쓰는 법만 다룬다.

## 1. 길 고르기

| 길 | 쓰임 | 인증 값 |
|---|---|---|
| 호스팅 앱 커넥터(OAuth) | Claude.ai, ChatGPT 같은 호스팅 AI 앱 | `연결된 앱` 화면에 적힌 커넥터 주소. 개인 토큰은 쓰지 않는다 |
| 개인 API 토큰 | 내 컴퓨터에서 도는 stdio MCP 서버(Claude Code, Claude Desktop, Gemini CLI, Codex)나 내 스크립트 | `연결된 앱` 화면에서 내가 발급한 토큰 |

**개인 API 토큰을 호스팅 AI 앱에 붙여 넣지 않는다.** 개인 토큰은 내 컴퓨터에서 도는 소프트웨어용이다.

## 2. 토큰 발급하기

1. 왼쪽 메뉴 `연결된 앱`을 연다(`/settings`는 이 화면으로 바로 옮겨 간다).
2. 개인 API 토큰 양식에서 `라벨 (필수)`을 쓴다.
3. `권한`을 고른다: `읽기 전용`(기본) 또는 `읽기·쓰기`.
4. `유효기간`을 고른다: 7일, 30일, 90일, 180일(기본 30일).
5. **토큰 발급**을 누른다.

화면이 지키는 한도:

- 활성 토큰은 **최대 5개**까지 둘 수 있다. 자리를 내려면 하나를 해지한다.
- **관리자(admin)는 토큰을 발급할 수 없다.** analyst와 viewer는 발급할 수 있다.
- **viewer는 읽기 전용 토큰만 받는다.** `읽기·쓰기` 토큰은 analyst 역할이 있어야 한다.
- 발급과 해지는 **로그인한 웹 화면에서만** 된다. 토큰이나 에이전트는 토큰을 만들거나 해지할 수 없다.

토큰 목록에는 상태 표지(활성, 만료됨, 해지됨)와 만료까지 남은 날수를 보여 주는 `D-n` 표지가 나온다.

## 3. 한 번만 보이는 비밀값

1. 토큰을 발급하면 나오는 창이 비밀값을 **딱 한 번** 보여 준다. 창을 닫으면 사라지고 다시 볼 수 없다.
2. 그 자리에서 복사한다. 복사는 두 가지다: 토큰 자체 복사, 설정 예시 복사(`설정 예시 복사`).
3. 설정 예시는 `command: bunx`, `args: ["-y", "@co-newbiz/co-newbiz-mcp"]`가 든 `mcpServers` 블록이다. `CO_NEWBIZ_API_BASE_URL`과 `CO_NEWBIZ_API_TOKEN`이 미리 채워져 있다.

내 컴퓨터에 필요한 것은 **bun** 하나뿐이다. `.npmrc`도 설치용 토큰도 필요 없다. 발급한 토큰은 API 호출을 인증할 뿐 패키지를 내려받는 값이 아니다. 패키지는 npmjs에서 익명으로 설치된다: `npm view @co-newbiz/co-newbiz-mcp`가 `1.0.1`을 돌려주었고 tarball이 인증 없이 내려받아졌다(HTTP 200, 2026-11-18 확인).

## 4. AI 클라이언트에 설정 예시 등록하기

`mcpServers` 항목을 클라이언트의 설정 파일에 붙여 넣는다.

| 클라이언트 | 설정 파일 위치 |
|---|---|
| Claude Code | 프로젝트의 `.mcp.json` |
| Claude Desktop | `claude_desktop_config.json`의 `mcpServers` |
| Antigravity / Gemini CLI | `.gemini/settings.json` |
| Codex 앱 / CLI | `~/.codex/config.toml`의 `[mcp_servers.*]` |

Codex는 TOML을 쓰므로 같은 command, args, env 값을 `[mcp_servers.co-newbiz]` 표로 옮긴다. 파일을 저장한 뒤 클라이언트를 다시 시작한다. 이 파일에는 내 토큰이 들어 있으므로 비밀 파일로 다룬다.

## 5. 도구가 할 수 있는 일과 없는 일

- **도구는 내 역할을 그대로 따른다**(ADR-0146). 서버는 내 토큰을 REST API에 전달할 뿐이므로 도구는 내가 할 수 있는 일만 할 수 있다. 쓰기 도구와 `propose_*` 도구는 analyst 토큰이 필요하다.
- **`propose_*` 도구는 제안 초안만 만든다.** 제안은 확인 링크(`/proposals/{id}/confirm`)를 돌려준다. 사람이 자기 웹 화면에서 이 링크를 열어 살펴보고 확정한다. 결정을 남기는 쪽은 언제나 사람이다. 제안은 72시간 뒤 만료된다.
- **`update_market_industry`(쓰기 도구)**는 산업의 `name_ko`, `name_en`, `ksic_code`, `pinned`를 부분 `PATCH /api/market-overview/industry/{industryId}`로 바꾼다. `읽기·쓰기` 권한이 있는 analyst 토큰이 필요하다. 바꿀 필드만 보낸다 — KSIC 코드만 바꿀 때는 `{"industryId":"<id>","body":{"ksic_code":"28121"}}`처럼 `name_ko`를 뺀다. `ksic_code`를 빼면 기존 코드를 유지하고, `null`이나 빈 문자열을 보내면 지운다. `pinned`는 불리언이다. `name_en`은 S1이 영어로 검색할 때 쓰는 영문 산업명이다. 문자열(1~120자, 한글 불가)은 그대로 저장되며 항상 우선하고, `null`을 보내면 서버가 한글명에서 영문명을 제안해 채운다. `name_en` 없이 `name_ko`만 바꾸면 저장된 영문명을 사람이 정하지 않은 경우(비어 있음, 이전 한글명과 같음, 한글 포함, 직전 자동 제안값 그대로)에만 서버가 영문명을 다시 제안하며, 제안을 얻지 못하면 기존 영문명을 그대로 둔다. 영문명이 잘못되면 400 `invalid_name_en`으로 답한다. KSIC 형식이 잘못되면 400 `invalid_ksic_code`(요청 본문이 잘못되면 400 `invalid_request`), 이미 쓰인 코드이면 409 `code_in_use`로 답한다. 호출은 MCP 도구 호출로 감사 로그에 남는다.
- **`record_market_external_reference`(쓰기 도구)**는 직접 제공하는 시장 자료 출처(보고서나 통계와 그 수치)를 `PUT /api/market-overview/industry/{industryId}/external-reference`로 산업의 외부 참조로 등록한다. `읽기·쓰기` 권한이 있는 analyst 토큰이 필요하다. 본문 예시는 `{"industryId":"<id>","body":{"source_label":"발행처 - 보고서명","source_url":"https://...","market_geography":"global","target_year":2030,"external_cagr_pct":6.5,"base_year":2024,"base_size_b":90}}`이다. `source_label`(300자 이하), `market_geography`(`domestic` 또는 `global`), `target_year`(2026년 이후)는 꼭 넣어야 하고, `source_url`은 `http://` 또는 `https://`로 시작해야 하며(2048자 이하), 양수 `external_cagr_pct`, `external_size_b`, `base_size_b` 가운데 하나 이상이 필요하다. 이 기록은 에이전트가 찾은 결과가 아니라 로그인한 사용자 본인의 참조로 남으므로, 직접 확인한 수치를 에이전트에게 주어야 한다. 산업의 현재 유효한 참조를 대신하고(이전 기록은 남는다) 감사 로그에 남는다. 필드가 빠졌거나 잘못되면 400, 밝힌 CAGR과 규모 수치가 연 1.5%p보다 크게 어긋나면 422 `reference_incoherent`로 답한다. 다음 단계는 `rerun_market_analysis`를 불러 새 분석 버전이 이 참조를 쓰게 하는 것이다. 참조 폐기는 MCP가 아니라 웹 화면에서 한다.
- **`seed_market_analysis`(쓰기 도구)**에 `sourced_regional_model`을 넣어 새 S1 버전을 저장할 수 있다. 채택한 세계 기준 출처 하나, 전체 검토 출처의 처리 결과, 권역별 기준·전망 산식과 잔여 권역을 기록한다. `get_market_analysis`에서 출처 기록과 모형 배분을 확인한다. [ADR-0232](../adr/0232-s1-evidence-based-regional-sizing.md)
- **발행사 근거 도구(ADR-0233).** `inspect_market_publisher_series`(analyst+ 쓰기)는 제한된 supported publisher report 세계 또는 권역·국가 URL을 조사해 버전에 연결된 근거 실행을 저장한다. `get_market_publisher_evidence`(읽기)는 저장된 실행 목록 또는 실행 하나와 초안을 조회한다. `draft_market_publisher_model`(analyst+ 쓰기)은 사람 검토용 다이제스트 고정 권역 모형 미리보기를 만든다. 초안의 사람 승인·반려는 의도적으로 브라우저 전용이며 MCP에는 노출하지 않는다. 탐색은 기존 S1 버전과 활성 참조를 바꾸지 않는다.
- **보조 출처 도구(ADR-0231/0232).** `record_market_supporting_source`(analyst+ 쓰기)는 URL, 연도, 지리, 시장 범위, 지표 근거와 한계를 포함한 보조 출처를 활성 외부 참조와 별도로 기록하며, 같은 내용은 중복 저장하지 않는다. `list_market_supporting_sources`(읽기)는 보조 출처와 출처 정보를 조회한다.
- **MNPI 표시가 붙은 프로젝트는 기본으로 도구 응답에서 빠진다.**
- **관리 기능은 열려 있지 않다**: 사용자 관리, 데이터베이스 관리, 배치·일정 관리, 규정·절차 작성, 마스터 데이터 정정, 그리고 S1 출처 도메인 레지스트리(`/admin/source-domains`).
- 도구 호출마다 REST 호출과 `audit_log` 항목이 생긴다. 읽기 전용 호출도 마찬가지다.

이 도구가 내놓는 AI 산출물은 의사결정 지원 자료다. 투자 조언이나 법률 의견이 아니다.

## 6. 문제 풀기

| 증상 | 살필 것 |
|---|---|
| 클라이언트가 인증 오류를 보인다 | 토큰 목록을 연다. 상태 표지가 만료됨이나 해지됨이거나 `D-n` 표지가 만료를 가리키면 새 토큰을 발급해 클라이언트 설정을 바꾼다 |
| 토큰을 발급할 수 없다 | 활성 토큰이 이미 5개이거나, 역할이 admin이거나(관리자는 발급 불가), 웹 로그인이 끝난 경우다 |
| 쓰기 도구가 403 `role_forbidden`으로 실패한다 | 토큰이나 역할에 쓰기 권한이 없다. viewer는 읽기 전용이고, 쓰기에는 `읽기·쓰기` 권한의 analyst 토큰이 필요하다 |
| `bunx`를 찾을 수 없다 | bun을 설치하고 클라이언트를 다시 시작한다 |
| 도구가 데이터를 주지 않거나 연결 오류가 난다 | `CO_NEWBIZ_API_BASE_URL`이 웹 앱을 여는 주소와 같은지 확인한다 |
| 갓 발행한 패키지 버전이 보이지 않는다 | 처음 발행한 직후에는 레지스트리 조회가 잠시 늦을 수 있다. 2026-11-18에 조회가 몇 분간 404를 돌려준 적이 있다. 한 번 본 일일 뿐 보장은 아니다. 몇 분 뒤 다시 시도한다 |
| 보조 경로인 GitHub Packages가 필요하다 | `~/.npmrc`에 `@co-newbiz:registry=https://npm.pkg.github.com` 스코프 매핑과 `read:packages` PAT를 담은 `//npm.pkg.github.com/:_authToken=` 행을 둔다. 어느 GitHub 계정의 자체 PAT든 된다 |

### ChatGPT / Claude.ai 연결하기(호스팅 커넥터)

- **기본 동적 클라이언트 등록으로 커넥터를 만들 때 HTTP 403으로 실패한다.** 요청이 앱에 닿기 전에 막힌 것이다. 관리자에게 `mcp-admin-guide_ko.md`의 "호스팅 커넥터: DCR이 403을 돌려줄 때(Cloudflare)" 절을 적용해 달라고 요청한다. 바꿀 수 있는 사람은 관리자뿐이고 앱은 이를 바꾸지 못한다.
- **실패를 피하려고 개인 API 토큰을 호스팅 앱에 붙여 넣지 않는다.**
- **클라이언트 비밀값(client secret)은 비워 둔다.** 서버는 클라이언트가 어떤 인증 방식을 요청하든 호스팅 클라이언트를 공개 클라이언트(PKCE, 클라이언트 비밀값 없음)로 등록한다.

문제가 이어지면 토큰 행 메뉴의 `식별자 복사`로 가린 식별자를 복사해 관리자에게 보낸다. 식별자는 비밀이 아니다. 토큰 자체가 비밀이다.

## 관련 화면

- `연결된 앱`(`/settings`) — 토큰 발급·목록·해지, 호스팅 앱용 커넥터 주소.
- `/wiki` — 사용자 안내서 위키의 인앱 뷰어. 연결된 앱 따라하기는 `docs/wiki/ko/12-공통-화면-둘러보기.md` §6에 있다.
- `docs/architecture/mcp-integration.md` — 구조, 도구 목록, 클라이언트 등록.
