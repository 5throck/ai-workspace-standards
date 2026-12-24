---
lang: ko
lang_reason: source-material
counterpart: deployment.md
---

# Runbook — 배포 및 릴리스

**Owner**: release-engineer, platform-lead
**Design of record**: ADR-0014, `docs/security/security-baseline.md` §2 (배포 전 게이트)
**Status**: 전환(cutover) 이후(ADR-0069/0070, Phase 5/6, 2026-08-26). 오늘날 실제 존재하는 것을 다룹니다 — `app/web-next/`(Next.js, `/api/**`의 REST API와 웹 UI를 모두 서빙) 및 `mcp/co-newbiz/`(stdio MCP 서버). `app/server/`(Hono)와 기존 `app/web/`(Vite SPA)는 Phase 6에서 폐기되었습니다 — 마이그레이션 기록은 `docs/designs/2026-08-25-web-stack-migration-nextjs-prisma_ko.md` 참조. 2026-09-21부터 운영은 운영 PC의 Docker 컨테이너로 실행됩니다(§8). 개발은 호스트에서 직접 프로세스로 실행합니다(§2–§4).

## 1. 배포 전 게이트 (`docs/security/security-baseline.md` §2)

모든 릴리스 전에 실행, 예외 없음:

1. **시크릿/의존성 스캔**: `gitleaks detect -v --source .` — 유출 0건 필요. 주간 주기도 이를 다루지만 주간 스캔이 최근에 실행되었다는 이유로 릴리스에서 생략하지 않습니다.
2. **테스트 스위트**: `bun test` — 실패 0건 필요.
3. **감사 게이트**: `bun scripts/audit.ts` — 오류 0건 필요(경고는 검토하되 반드시 차단하지는 않음).
4. **위협 모델 최신성 확인**: 이 릴리스가 신뢰 경계를 건드리는 경우(새 API 엔드포인트, 새 MCP 도구, 새 인증 경로), `docs/security/security-model.md` §2의 STRIDE 매트릭스와 §8의 검증 상태 테이블이 여전히 정확한지 확인 — 후속 작업이 아니라 같은 PR에서 갱신.
5. **배포 전 DB 점검(조건부)**: 이 릴리스에 보호 장치(guard)나 사전 훅(pre-hook)이 있는 마이그레이션이 들어 있으면 `bun run db:prerelease-check --db <경로> --source backup-copy|live`를 실행합니다(설계 `docs/designs/2026-12-09-prerelease-db-checks-design.md` D3/D6). 이 점검은 읽기 전용입니다. 지정한 데이터베이스 파일과 그 사이드카를 비공개 임시 디렉터리로 복사해 복사본만 엽니다. `--db`와 `--source`는 모두 필수이며, 대기 중 마이그레이션을 판정하려면 `--expect-target <NNNN>`(이 릴리스가 더하는 가장 높은 마이그레이션)을 덧붙입니다. 먼저 가장 최근 백업 복사본(`--source backup-copy`)으로 돌리고, 전환 직전에 운영 데이터베이스(`--source live`)로 다시 돌립니다. 운영 실행은 사용자의 명시적 승인이 필요하며 PR에 기록합니다. 집계 JSON을 PR에 붙입니다. 집계 값만 붙이고 행 id는 절대 붙이지 않습니다. 종료 코드: `0` 진행, `1` 보류, `2` 실행 불가(증거가 없는 것은 통과가 아닙니다), `64` 잘못된 인자. `ship_0204: go`이거나, 표시된 항목에 대해 사람이 승인해 기록한 결정이 있을 때만 배포합니다. 배포 스크립트에서 이 단계를 강제하려면 JSON을 파일로 저장해 `bun scripts/deploy-web.ts --require-prerelease-evidence <파일>`에 넘깁니다(§8 "선택 증거 관문" 참조).

   **한가한(quiescent) WAL 데이터베이스에는 `-shm`이 없습니다.** 컨테이너가 정상 종료하면 write-ahead log를 체크포인트하고 `-shm` 조정 파일을 지웁니다. 그래서 운영자가 복사하는 데이터베이스는 사이드카가 없는 WAL 모드 파일이고, 이런 복사본을 읽기 전용으로 열면 SQLite가 `SQLITE_CANTOPEN`으로 실패합니다. `prerelease-db-check.ts` 1.2.0부터는 점검기 자신이 이를 처리합니다. 모든 소스 모드에서 **일회용 복사본**에만 조정 파일을 초기화하고(짧은 쓰기 가능 오픈 후 닫고, 그다음 읽기 전용 점검), `--verified-standalone-backup`에만 한정하지 않습니다. 지정한 원본 파일과 사이드카, 그 바이트는 절대 수정되지 않습니다. 점검기는 복사 전후로 원본의 device, inode, 크기, 타임스탬프, SHA-256을 비교하고 하나라도 달라지면 실패로 닫습니다(fail closed). 1.2.0 이전에는 `--source live`와 `--source backup-copy` 모두 이 문제를 겪었고, 운영자가 복사본에 사이드카를 손으로 만들어 주어야 했습니다(2026-12-12 운영 배포). `--verified-standalone-backup`의 더 엄격한 의미는 그대로입니다. 이 모드는 원본 WAL이 비어 있지 않으면 거부합니다.

## 2. 빌드 (개발 / 직접 프로세스)

```bash
cd app/web-next && bun install && bun run build
```

Next.js 자체 빌드가 하나의 프로세스에서 `/api/**`(Route Handlers)와 App Router 페이지를 모두 서빙 — 별도의 정적 서빙 단계나 dist 디렉터리 존재 확인이 필요 없습니다(이는 `app/server/index.ts`의 Hono 시절 메커니즘으로, Phase 6에서 폐기됨).

## 3. 데이터베이스

0. **배포 전 DB 점검** — §1의 5단계에 해당하면 아래 백업보다 먼저 실행합니다. 그러면 보류된 릴리스가 마이그레이션이 돌기 전에 멈춥니다. 정상 종료한 컨테이너는 WAL 모드 데이터베이스를 `-shm` 사이드카 없이 남깁니다. 스크립트 1.2.0부터는 점검기가 일회용 복사본에만 SQLite 조정 파일을 초기화하므로 `--source live`와 `--source backup-copy` 모두 사이드카를 손으로 만들지 않아도 그 형태에서 실행되며, 지정한 원본은 수정되지 않습니다(복사 전후로 원본 지문을 비교합니다).
1. **마이그레이션 직전에 백업** (`docs/runbooks/backup-restore.md` §2-3) — 이것이 릴리스의 롤백 계획이며 시간 압박 속에서 생략될 수 있는 별도 단계가 아닙니다.
2. `bun scripts/co-newbiz/newbiz.ts db:migrate` — 대기 중인 `db/migrations/*.sql`을 파일명 순서로 적용.
3. 이 릴리스의 모든 신규 마이그레이션에 `@reversible: true|false` 태그가 있는지 확인(`db-migration-governance`) — 되돌릴 수 없는 마이그레이션은 release-engineer + dba 공동 서명이 필요하며 이 단계 이전에, 이후가 아니라 이전에 획득해야 합니다.

**릴리스 참고 — 마이그레이션 0221~0223.** 마이그레이션 `0221`(`market_sizing_analysis.extra_search_queries` 추가), `0222`(`llm_call_log.detail_json`과 purpose 인덱스 추가), `0223`(`s1_source_domain` 표 생성과 출처 도메인 시드 101건)은 모두 가산적이며 되돌릴 수 있다. 마이그레이션 실행 외에 별도의 배포 단계는 필요 없다. 마이그레이션 후 `s1_source_domain` 표가 있는지 확인하고, `0223`이 적용되었다면 시드 101건이 들어 있는지 확인한다(`SELECT COUNT(*) FROM s1_source_domain;`). 관리 콘솔(`/admin/source-domains`)에서 바꾼 출처 도메인은 재배포 없이 다음 검색부터 런타임에 반영된다.

### 마이그레이션 먼저, 코드 나중 (컨테이너 릴리스)

`bun scripts/deploy-web.ts`는 순서를 보장할 수 없습니다. 이미지를 빌드(또는 pull)한 뒤 `docker compose up -d`를 실행하고, 컨테이너 부팅이 대기 중 마이그레이션을 적용하기 때문입니다. 릴리스가 새 코드가 트래픽을 받기 **전에** 마이그레이션해야 한다면 운영 호스트에서 다음 순서로 실행합니다.

```bash
# 1. 쓰기 주체 중지: 이후 볼륨 데이터베이스에 쓰는 프로세스가 없습니다
docker compose stop web

# 2. 롤백 산출물: 한가한 데이터베이스와 그 사이드카.
#    --entrypoint sh로 서비스 진입점(과 그 자체 백업)을 이 일회용 컨테이너에서
#    제외하므로 산출물은 정확히 하나만 생깁니다.
ts=$(date +%Y%m%d-%H%M%S)
docker compose run --rm --no-deps --entrypoint sh -w /repo web -c "
  cp /repo/db/data/co-newbiz.sqlite /backups/pre-deploy-$ts.db
  cp /repo/db/data/co-newbiz.sqlite-wal /backups/pre-deploy-$ts.db-wal 2>/dev/null
  cp /repo/db/data/co-newbiz.sqlite-shm /backups/pre-deploy-$ts.db-shm 2>/dev/null
  exit 0"

# 3. 백업에 대한 배포 전 점검, 이어서 운영 데이터베이스 복사본에 대한 점검
bun run db:prerelease-check --db backups/pre-deploy-$ts.db --source backup-copy --expect-target <NNNN> > <backup-report.json>
bun run db:prerelease-check --db db/data/co-newbiz.sqlite --source live --expect-target <NNNN> > <live-report.json>

# 4. 새 이미지로 일회용 컨테이너에서 마이그레이션 적용
CO_NEWBIZ_REVISION=$(git rev-parse HEAD) docker compose build web
docker compose run --rm --no-deps -w /repo web bun scripts/co-newbiz/newbiz.ts db:migrate

# 5. 새 코드가 서비스하기 전에 읽기 전용 질의로 확인
#    (새 테이블·인덱스 존재, PRAGMA integrity_check, 기대 행 수)

# 6. 코드 배포, 판정은 헬스 체크에 맡깁니다
bun scripts/deploy-web.ts --build --require-prerelease-evidence <live-report.json>
curl -s http://127.0.0.1:7749/api/health
```

4단계의 `-w /repo`는 필수입니다. 서비스 자체의 작업 디렉터리는 `/repo/app/web-next`인데 마이그레이션 CLI와 `db/migrations`는 저장소 루트에 있습니다. 4단계는 새 이미지가 이미 있어야 하므로 빌드가 마이그레이션보다 앞섭니다. 6단계의 `--build`는 같은 태그를 캐시에서 다시 빌드합니다. 4단계 컨테이너는 서비스 진입점을 실행하므로 마이그레이션 전에 자체 `backups/pre-deploy-<stamp>.db`도 하나 남깁니다. 그 복사본도 마이그레이션 전이지만, 릴리스 기록에 남기는 산출물은 2단계 파일입니다.

2026-12-12 배포에서 확인한 경고 두 가지입니다.

- **새 컨테이너의 진입점(entrypoint) 백업은 롤백 산출물이 아닙니다.** `docker/entrypoint.sh`는 컨테이너가 시작할 때 데이터베이스를 복사하는데, 이 순서에서는 그 시점이 4단계 이후입니다. 즉 그 복사본은 이미 마이그레이션된 상태이고, 복원하면 이전 코드가 새 스키마를 받게 됩니다. 롤백 산출물은 2단계 복사본입니다. 마이그레이션 이후에 만들어진 `backups/pre-deploy-<stamp>.db`를 마이그레이션 전 백업이라고 부르면 안 됩니다.
- **코드 롤백에 재빌드가 필요할 수 있습니다.** 배포가 성공하면 `deploy-web.ts`는 밀려난 이미지 세대를 정리합니다(실행 중인 이미지와 그 이전 한 세대만 남깁니다). 같은 태그를 로컬 `--build`로 빌드하면 세대가 하나 늘어나므로, 이전에 배포했던 이미지가 없어질 수 있습니다. 먼저 레이블을 확인하고(`docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' ghcr.io/5throck/co-newbiz-web:latest`, §8), 이전 세대가 없으면 이전 커밋을 다시 빌드합니다(`git switch --detach <이전-sha>`, `CO_NEWBIZ_REVISION=<이전-sha> docker compose build web`).

## 4. 서버 시작

```bash
cd app/web-next && bun --bun run start
```

기본 포트 7748에서 실행(`package.json`의 `dev`/`start` 스크립트; 2026-09-20까지 8787, 이후 7749, 2026-10-11에 7748로 교체 — 7749를 Cloudflare 터널이 가리키는 Docker 운영 컨테이너에 배정하기 위함). `bun run`이 아닌 `bun --bun`이 필요 — 그렇지 않으면 Next의 dev/start 스크립트가 Node 하에서 실행되며 Node는 `bun:sqlite`(`db/client.ts`의 import)를 해석할 수 없습니다. Phase 2에서 경험적으로 발견된 사항입니다.

헬스 체크: `GET /api/health`가 `{"status":"ok"}`를 반환해야 합니다. 이것이 ADR-0014가 요구하는 "직후 헬스 체크" 단계 — 프로세스가 크래시 없이 시작된 것만이 아니라, 릴리스를 완료로 간주하기 전에 확인해야 합니다.

## 5. MCP 서버 (클라이언트별)

MCP 서버는 각 AI 클라이언트 자체의 설정(Claude Code는 `.mcp.json`; 나머지 세 클라이언트의 설정 위치는 `docs/architecture/mcp-integration.md` §4 참조)을 통해 클라이언트별로 실행 — 별도로 배포된 서비스가 아니며 각 클라이언트가 stdio 상에서 자체 `bun run mcp/co-newbiz/index.ts` 프로세스를 스폰합니다. REST API 표면을 변경하는 릴리스는 `dispatch()` 수준 테스트뿐 아니라 `tests/unit/mcp.test.ts`의 실제 stdio 전송 테스트도 통과하는지 확인해야 합니다 — 실제 클라이언트가 사용하는 JSON-RPC 와이어 프로토콜을 실제로 exercise하는 것은 그 테스트이기 때문입니다.

**npm 패키지 채널 (체크아웃 불필요)** — 리포 클론 밖의 소비자를 위해 동일한 서버를 `@co-newbiz/co-newbiz-mcp`로 **하나의 태그에서 두 레지스트리에** 발행합니다(설계: `docs/designs/2026-11-18-mcp-package-distribution-design.md`). 릴리스 절차: `mcp/co-newbiz/package.json` 버전과 일치하는 태그 `mcp-vX.Y.Z`를 푸시하면 `.github/workflows/mcp-package.yml`이 tarball 경계를 한 번 검증하고(ADR-0011), 이어서 동일한 태그 커밋에서 두 발행 잡을 병렬로 실행합니다 — `publish-npmjs` → `registry.npmjs.org`(주 채널, `NPM_TOKEN` 시크릿), `publish` → `npm.pkg.github.com`(보조 채널, `MCP_PACKAGES_PAT` 시크릿 — 선행 조건: `co-newbiz` GitHub 조직 존재) — 마지막으로 설치된 tarball을 실제 stdio로 스모크 테스트합니다. 두 잡이 같은 태그의 같은 매니페스트 버전을 발행하므로 레지스트리 간 버전 드리프트가 구조적으로 불가능하며, 잡 사이에 순서 의존성은 없습니다(스모크는 레지스트리 왕복을 기다리지 않고 팩된 tarball을 설치합니다). 주 경로의 소비자 선행 조건은 `bun` 하나뿐입니다: 진입은 `bunx @co-newbiz/co-newbiz-mcp`이며 **`.npmrc`도 PAT도 필요 없습니다**(npmjs는 공개 패키지를 익명으로 제공하며, `1.0.1`부터가 npmjs 라인이고 `1.0.0`은 GitHub Packages에만 존재합니다). GitHub Packages 경로는 여전히 PAT가 필요합니다 — `~/.npmrc`에 `@co-newbiz:registry=https://npm.pkg.github.com` 스코프 매핑과 `read:packages` PAT를 담은 `//npm.pkg.github.com/:_authToken=` 행을 두어야 하며, 공개 설치에도 인증이 요구되지만 조직 멤버십이나 패키지 단위 접근 부여 없이 아무 GitHub 계정의 자체 PAT로 동작합니다. 어느 레지스트리를 쓰든 env 계약(`CO_NEWBIZ_API_BASE_URL` / `CO_NEWBIZ_API_TOKEN`)은 동일합니다. 인증 모델 변경 없음 — 이는 배포 채널 변경일 뿐 신뢰 경계 변화가 아닙니다. **`NPM_TOKEN` 순환(90일마다):** npmjs 시크릿은 `@co-newbiz/*`에 읽기·쓰기 권한을 가진 세분화 접근 토큰이어야 하고, 2FA 우회가 켜져 있어야 하며, 유효기간이 최대 90일이어야 합니다. 90일마다 만료 전에 바꿉니다. 2026-11-18에 설정한 토큰은 2027-02-16쯤 만료됩니다(정확한 날짜는 npmjs.com에서 확인). 토큰이 만료되었거나 권한이 모자라면 GitHub Packages `publish` 잡은 통과해도 `publish-npmjs`가 E403으로 실패합니다. 절차와 순환 기록 표는 `docs/manuals/mcp-admin-guide_ko.md` §4에 있으며, `mcp-v*` 태그를 만들기 전에 그 기록을 확인합니다.

## 6. 롤백

헬스 체크 실패 또는 배포 후 문제 발생 시: `docs/runbooks/backup-restore.md` §3의 롤백 절차 — 위 3.1 단계에서 취한 마이그레이션 전 백업을 복원한 뒤 이전 릴리스의 코드를 재배포. DB 롤백과 코드 롤백은 분리되고 순서화된 두 개의 작업입니다; 최신 코드에 대해 DB만 복원하는 것(또는 그 반대)은 유효한 롤백 상태가 아닙니다.

보호 장치가 있는 마이그레이션 때문에 릴리스가 보류되거나 실패한 경우(예: `0204`가 부팅 때 중단되었는데 `/api/health`는 계속 정상으로 나오는 경우)는 설계 `docs/designs/2026-12-09-prerelease-db-checks-design.md` D8의 복구 순서와 `docs/runbooks/backup-restore.md` §3을 따릅니다. 복원은 마지막 수단이며 사용자 승인이 필요합니다. 복원과 이전 이미지 재배포는 순서를 지키는 별개의 두 작업으로 유지합니다.

## 7. 배포 후

1. 배포 후 예약 작업이 OS 스케줄러에 여전히 등록되어 있는지 확인(`batch-scheduling-operations`) — OS 수준 스케줄러 등록을 보존하지 않는 배포 프로세스가 이 확인이 존재하는 이유인 실제 리스크입니다.
2. `observability-and-alerting`의 작업 실행 모니터링이 배포 후 예정대로 예상 작업이 실행되는 것을 보여주는지 확인 — 배포 자체의 성공만이 아니라.

## 8. 컨테이너 운영 배포 (Docker)

2026-09-21부터 운영 서버는 `docker/Dockerfile`로 빌드된 컨테이너로서 운영 PC에서 실행되며 개발은 호스트의 직접 프로세스로 유지됩니다(§2–§4). CI/CD 분담: **CI** — GitHub Actions 결제가 정상인 동안 `main`에 push할 때마다 이미지를 빌드해 `ghcr.io/5throck/co-newbiz-web`에 push합니다(`latest` + `sha-<커밋>` 태그; `.github/workflows/docker.yml`). 앱 관련 변경이 있는 PR은 push 없이 빌드만 수행해 머지 전에 Dockerfile 파손을 조기 검출합니다. **CD** — 이미지를 운영 컨테이너에 반영하는 것은 `bun scripts/deploy-web.ts`를 통한 의도된 수동 행위입니다: 발행된 이미지가 있으면 pull이 선호 경로이고, CI 발행이 결제 차단 상태이면 `--build`(작업 트리에서 로컬 빌드)가 지원 경로입니다 — 어느 쪽이 적용되는지는 아래 "pull 경로와 로컬 빌드 경로"를 참조하십시오.

배포는 ADR-0014 규율과 일대일로 대응합니다:

1. **마이그레이션 전 백업** — §1의 5단계에 해당하면 먼저 배포 전 DB 점검을 실행합니다(복사본을 읽으므로 진입점 백업에 영향이 없습니다). 그다음 `docker/entrypoint.sh`는 기존 데이터베이스가 있는 상태의 모든 컨테이너 시작에서 SQLite 파일(WAL/SHM 사이드카 포함; 서버가 아직 실행 중이 아니므로 단순 복사가 일관된 스냅샷)을 `backups/pre-deploy-<timestamp>.db`로 복사합니다. 릴리스가 새 코드가 서비스하기 전에 마이그레이션해야 한다면 §3의 "마이그레이션 먼저, 코드 나중" 순서를 사용하십시오. 그 경우 진입점 복사본은 마이그레이션 **이후**에 만들어지므로 롤백 산출물이 아닙니다.
2. **마이그레이션** — 서버 부팅이 대기 중인 마이그레이션을 자동 적용합니다(`CO_NEWBIZ_BOOTSTRAP_MIGRATIONS=auto`, `app/web-next/instrumentation.ts`). 새 볼륨의 첫 부팅은 첫 관리자 계정도 부트스트랩합니다(무작위 비밀번호는 `<data-dir>/bootstrap-admin-password.txt` 파일에 권한 0600으로 한 번 기록됩니다 — 컨테이너 안에서 확인: `docker exec co-newbiz-web cat /repo/db/data/bootstrap-admin-password.txt`, 첫 로그인 후 파일을 삭제하십시오. 컨테이너 로그에는 절대 기록되지 않습니다).
3. **직후 헬스 체크** — `bun scripts/deploy-web.ts`는 `http://127.0.0.1:7749/api/health`를 폴링하며 통과하지 못하면 롤백 힌트와 함께 실패합니다. 실패 시: 이전 이미지를 되돌리고(스크립트가 정확한 `docker tag` 명령을 출력) DB 쪽은 §6을 따릅니다 — 코드 롤백과 DB 롤백은 여전히 분리되고 순서화된 작업입니다.

   **헬스 체크가 정상이라고 해서 마이그레이션이 적용되었다는 증거는 아닙니다.** 보호 장치가 있는 마이그레이션이 부팅 때 중단되어도 컨테이너는 계속 떠 있고 `/api/health`는 200을 돌려줍니다. §1의 5단계에 해당했다면 `/api/health` 통과 뒤에 다음을 확인합니다.

   - `--post-deploy`와 같은 `--expect-target`으로 점검을 다시 돌리고(운영 실행과 마찬가지로 승인 필요) 대기 중 마이그레이션이 없음을 확인합니다.
   - 최소한 `docker logs co-newbiz-web | grep "database bootstrap failed"`가 아무것도 돌려주지 않아야 합니다.

   배포 뒤에도 보호 장치가 있는 마이그레이션이 대기 중이면 실패한 릴리스 단계로 보고합니다.

#### 선택 증거 관문 (`--require-prerelease-evidence`)

`bun scripts/deploy-web.ts --require-prerelease-evidence <파일>`은 `<파일>`이 `ship_0204: go`인 읽기 전용 실행의 JSON이고 `checked_at`이 24시간 안일 때만 배포합니다. 이 옵션은 기본으로 꺼져 있으며, 켜지 않으면 스크립트는 알림 한 줄만 출력합니다. 배포 스크립트는 운영 데이터베이스를 열지 않고 점검을 직접 실행하지도 않습니다. 사람이 앞서 만든 파일만 검증합니다. CI는 이 점검을 실행하지 않으며 운영 데이터를 보지 않습니다. 승인된 실행 뒤에 `bun run db:prerelease-check ... > <파일>`로 파일을 만듭니다.

구성: 호스트 포트 **7749** → 컨테이너 7749(compose `127.0.0.1:7749:7749` — 루프백 바인딩: TRUST_PROXY_HEADERS 활성화의 전제 조건으로, 인터페이스 전체 바인딩은 LAN의 다른 기기가 7749에 직접 접속해 CF-Connecting-IP를 위조할 수 있습니다; 개발 서버는 7748, 8787은 무관한 로컬 Docker 서비스가 점유). 데이터베이스는 앱 자체의 `<repo>/db/data` 디렉터리에 마운트된 `co-newbiz-data` named volume에 존재합니다 — `CO_NEWBIZ_DB_PATH`를 다른 곳으로 지정하지 마십시오(`db/client.ts`가 DB 경로의 조부모 디렉터리에서 마이그레이션 위치를 도출합니다) — 컨테이너 교체는 데이터에 손대지 않습니다. 시크릿은 호스트 로컬의 `.env.prod`에만 존재합니다(`.env.sample`의 Production 섹션에서 생성; gitignore 처리, 이미지에 베이크되지 않음). 이미지는 공개되어 있습니다(2026-11-20 소유자 결정; 배포 호스트에서 익명 pull 검증 완료) — `docker login`이 필요 없으며, 이미지 공개 설정이 다시 비공개로 전환되는 경우에만 PAT 로그인이 필요합니다. Actions 결제 차단이 유효한 동안에는 익명 pull이 실패할 수 있습니다 — 아래의 “pull 경로와 로컬 빌드 경로” 참조.

§7의 배포 후 확인은 동일하게 적용됩니다: 예약 작업은 ADR-0019에 따라 **호스트 OS 스케줄러**(launchd)에 등록된 채로 유지됩니다 — 컨테이너는 in-process 타이머를 실행하지 않으며 컨테이너 교체가 호스트 스케줄러 등록을 흔들어서는 안 됩니다.

**배포 이름 (2026-12-23).** 이 배포의 이미지와 컨테이너 이름은 `docker-compose.override.yml`에 있고 Compose가 자동으로 합친다. 이 파일이 없으면 Compose가 프로젝트 폴더 이름으로 둘 다 만든다. 한 호스트의 두 번째 설치는 `CO_NEWBIZ_HOST_PORT`, `CO_NEWBIZ_DEV_PORT`, `CO_NEWBIZ_INSTANCE_SLUG`(스케줄러 항목과 로그 폴더 이름)를 지정한다. CI는 override 파일이 이 저장소의 ghcr 이미지를 배포하거나 저장소 변수 `CO_NEWBIZ_PUBLISH_IMAGE`가 `true`일 때만 이미지를 게시한다.

### pull 경로와 로컬 빌드 경로 (CI 발행이 막혔을 때)

pull이 선호 경로입니다: `bun scripts/deploy-web.ts`가 CI가 빌드한 `ghcr.io/5throck/co-newbiz-web:latest`를 배포합니다. 이 경로는 GitHub Actions이 발행 중이라는 전제 위에 있습니다. 이 계정의 Actions 결제가 막혀 있는 동안에는 그 전제가 성립하지 않습니다:

- `.github/workflows/docker.yml`은 잡 시작 몇 초 만에 실패합니다(`The job was not started because recent account payments have failed or your spending limit needs to be increased`). 그동안 `latest`는 전진하지 않습니다 — 2026-12-08 측정 시 로컬 `:latest`는 3주 전 이미지였습니다.
- `docker compose pull web`은 `error from registry: unauthorized`로 실패합니다. 패키지는 소유자 결정(2026-11-20)으로 공개지만, 결제 차단이 익명 pull 경로까지 막았습니다.

이 상태에서 **`bun scripts/deploy-web.ts --build`가 지원되는 배포 경로입니다.** 동일한 ADR-0014 순서(엔트리포인트 백업 → 부팅 마이그레이션 → `/api/health` 게이트)를 실행하며, 차이는 이미지를 pull하지 않고 작업 트리에서 빌드한다는 점뿐입니다. 배포 시간은 대략 두 배가 됩니다. 결제가 정상화되어 `docker.yml`이 다시 발행하면 pull 경로로 돌아가면 됩니다 — 스크립트 기본값(인자 없음)이 여전히 pull이므로 runbook을 바꿀 필요는 없습니다.

#### 어느 커밋이 배포되었는지 확인

로컬 빌드는 `org.opencontainers.image.revision` 레이블에 `git rev-parse HEAD`를 기록합니다(`deploy-web.ts --build`가 내보내고 `docker-compose.yml`이 빌드 인자로 전달하며, CI는 PR 빌드와 발행 잡 모두에 `GITHUB_SHA`를 넘깁니다). 다음과 같이 다시 읽습니다:

```bash
docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.revision" }}' ghcr.io/5throck/co-newbiz-web:latest
```

스크립트 밖에서 수동 빌드하면 인자를 직접 넘겨야 합니다:

```bash
CO_NEWBIZ_REVISION=$(git rev-parse HEAD) docker compose build web
# 또는: docker build -f docker/Dockerfile --build-arg CO_NEWBIZ_REVISION=$(git rev-parse HEAD) -t ghcr.io/5throck/co-newbiz-web:latest .
```

레이블이 `unknown`이거나 비어 있으면 2026-12-08 이전 이미지입니다. 배포 커밋을 구분하는 데 사용해 온 세 파일의 sha256을 트리와 이미지 사이에서 비교해 식별합니다:

```bash
for f in client-identity.ts request-path.ts security-headers.ts; do
  printf '%-22s tree  %s\n' "$f" "$(shasum -a 256 "app/web-next/lib/$f" | cut -d' ' -f1)"
  printf '%-22s image %s\n' "$f" "$(docker run --rm --entrypoint sha256sum ghcr.io/5throck/co-newbiz-web:latest "/repo/app/web-next/lib/$f" | cut -d' ' -f1)"
done
```

세 파일의 해시가 모두 같으면 이미지가 체크아웃된 트리를 담고 있다는 뜻이고, 하나라도 다르면 이미지가 트리보다 오래되었거나(또는 더 새롭다는) 뜻입니다.

### 선택 사항: 몬테카를로 엔진 층 (`SIM_GPU` 빌드 인자)

운영 이미지에는 기본으로 파이썬이 없습니다. 이때 S8 시뮬레이션은 앱에 내장된 TypeScript 시뮬레이터로 돌고 배포 절차는 그대로입니다. 파이썬 엔진(`python/sim_engine`)을 이미지에 넣으려면 `SIM_GPU` 빌드 인자를 줍니다(`docker/Dockerfile`).

| `SIM_GPU` | 이미지에 들어가는 것 |
|---|---|
| `none`(기본) | 파이썬 없음. CI가 `ghcr.io/5throck/co-newbiz-web`에 올리는 이미지이며 `bun scripts/deploy-web.ts`와 `docker compose`도 이것을 씁니다. 둘 다 이 인자를 넘기지 않습니다 |
| `cpu` | 파이썬과 numpy 엔진, torch 없음 |
| `cuda`, `rocm`, `xpu` | `cpu`에 알맞은 가속기 패키지(`python/requirements-gpu-<x>.txt`)를 더함 |

```bash
docker build -f docker/Dockerfile --build-arg SIM_GPU=cuda -t co-newbiz-web:cuda .
```

- 이 층은 빌드 안에서 `scripts/co-newbiz/setup-python-env.ts --gpu=<x>`를 돌립니다(먼저 apt로 인터프리터를 깔며 `sudo`는 없습니다). 가상환경은 `app/web-next/lib/sim-engine.ts`가 찾는 `/repo/.venv`에 놓입니다. 모르는 값이면 빌드가 `invalid SIM_GPU`로 멈춥니다.
- 가속기 이미지는 운영자가 직접 빌드하고 띄우는 별도 이미지입니다. `mps`는 macOS 전용이라 리눅스 이미지에 넣을 수 없고, 실행할 때 GPU를 넘겨 주어야 합니다(예: `cuda`는 `docker run --gpus all`, compose는 장치 항목을 따로 둡니다). 보이는 장치가 없으면 엔진은 CPU로 물러납니다.
- 엔진은 `반복 횟수 x 케이스 수`가 200,000 이상일 때만 GPU를 쓰므로 GPU 이미지는 큰 실행에서만 이득입니다. 되돌리기는 그대로입니다: 이전 이미지를 다시 태그합니다(§8의 3단계).
- 호스트 쪽 준비와 `CO_NEWBIZ_SIM_GPU` 변수: `docs/manuals/operations-manual_ko.md` §3.3.

### 운영자 전환 절차 (2026-10-11 포트 교체)

Cloudflare 터널(`cloudflared`, 운영 PC의 docker 컨테이너이며 설정은 이 저장소 밖에 있음)은 `https://newbiz.example.org`를 호스트 포트 7749로 연결합니다. 교체 전 7749는 개발 서버였고, 교체 후에는 운영 컨테이너입니다. 순서대로 실행:

```bash
# 1. 현재 7749를 점유한 개발 서버 중지 (해당 터미널에서 Ctrl-C 또는)
lsof -ti tcp:7749 | xargs kill
# 2. 새 개발 포트로 개발 서버 시작
cd app/web-next && bun run dev            # http://localhost:7748
# 3. 운영 시작 (발행된 이미지가 있으면 pull, CI 발행이 막혀 있으면 --build로 로컬 빌드)
docker compose pull web && docker compose up -d
bun scripts/deploy-web.ts                 # 대안: pull + up + 헬스 체크를 한 번에
curl -s http://127.0.0.1:7749/api/health  # {"status":"ok"} 기대
curl -sI https://newbiz.example.org/ | head -1
```

기본으로 등록된 개발 서버 호스트는 없습니다. localhost 외에 개발 서버를 가리키는 모든 호스트(LAN IP, Tailscale 주소, `dev-newbiz.example.org` 같은 Cloudflare 호스트명)는 루트 `.env`의 `CO_NEWBIZ_ALLOWED_DEV_ORIGINS`에 쉼표 또는 공백으로 구분해 넣습니다(스킴·포트 없는 호스트명 또는 IP, 코드 변경 불필요). 이후 개발 서버를 재시작해야 합니다. `next.config`는 시작 시점에 평가되고 루트 `.env`는 감시되지 않기 때문입니다. 그렇지 않으면 개발 서버가 `/_next/webpack-hmr`와 개발 청크에 403을 반환하여 페이지가 hydrate되지 않습니다. 운영 빌드는 이 변수를 무시합니다.

또한 `.env.prod`에 `CO_NEWBIZ_PUBLIC_ORIGIN=https://newbiz.example.org`를 설정하고(`.env.sample`의 Production 섹션 참조), 로컬 MCP 클라이언트 설정은 `CO_NEWBIZ_API_BASE_URL=http://localhost:7748`(또는 공개 URL)로 갱신합니다. `co-newbiz-data` 볼륨이 이미 없으면 운영 컨테이너는 빈 볼륨으로 시작하며, 첫 부팅 시 관리자 비밀번호는 `docker exec co-newbiz-web cat /repo/db/data/bootstrap-admin-password.txt`로 한 번만 읽습니다(권한 0600으로 기록되며 로그에는 기록되지 않음 — 첫 로그인 후 파일 삭제).

롤백: `docker compose down` 후 개발 서버를 다시 7749에서 시작(`cd app/web-next && bun --bun next dev -p 7749`)하여 터널이 이전처럼 서빙하게 하고 스크립트 복원은 포트 교체 커밋을 되돌립니다.

### 운영 환경 설정

컨테이너는 루트 `.env`가 아니라 `.env.prod`(compose `env_file`)를 읽습니다. git에 추적되는 `.env.sample`의 Production 섹션(placeholder만 포함) 주석 줄을 복사해 만들며 실제 파일은 gitignore 상태로 유지합니다. 변경은 `docker compose up -d --force-recreate` 후에만 적용됩니다.

| 변수 | 용도 | 형식 | 기본값 | 설정 시점 |
|---|---|---|---|---|
| `CO_NEWBIZ_PUBLIC_ORIGIN` | OAuth issuer와 MCP resource 식별자를 고정합니다. 없으면 요청 Host 헤더에서 origin을 얻으며, 위조된 Host로 바뀔 수 있습니다. | `https://host[:port]`, 경로 없음 | 미설정 | 운영에서는 항상(미설정 또는 형식 오류 시 부팅 로그에 경고) |
| `CO_NEWBIZ_MCP_ALLOWED_ORIGINS` | `/api/mcp` 호출과 공개 OAuth 엔드포인트(`/api/oauth/register`, `/api/oauth/token`, `/api/oauth/revoke`) 및 `/.well-known` 메타데이터의 CORS 헤더에 허용할 추가 브라우저 Origin(고정된 공개 origin은 항상 허용). 브라우저 기반 MCP 클라이언트 origin이 공개 origin과 다르면 모두 포함해야 합니다. `Origin` 헤더가 없는 비브라우저 클라이언트는 영향받지 않으며, 사전 요청 `OPTIONS`는 `Access-Control-Allow-Origin: *`나 자격 증명 헤더를 절대 내보내지 않습니다. | origin 쉼표 목록 | 비어 있음 | 다른 origin의 브라우저 앱이 `/api/mcp` 또는 공개 OAuth 엔드포인트를 호출할 때만 |
| `CO_NEWBIZ_OAUTH_REDIRECT_HOST_ALLOWLIST` | OAuth 클라이언트 리디렉션 대상으로 허용할 호스트. | 호스트 쉼표 목록 | 비어 있음(https 또는 루프백만 허용) | 다른 호스트로 리디렉션하는 OAuth 클라이언트가 있을 때만 |
| `CO_NEWBIZ_TRUST_PROXY_HEADERS` | `CF-Connecting-IP`를 속도 제한·계정 잠금의 신뢰 클라이언트 식별자로 사용합니다(auth, OAuth 등록, 공유 링크 조회). **전제**: origin 포트가 루프백(`127.0.0.1:7749`)에만 바인딩되고 Cloudflare 터널로만 도달해야 합니다. 그렇지 않으면 직접 접속한 호출자가 헤더를 위조할 수 있습니다. `CO_NEWBIZ_EDGE_SECRET`이 필요합니다 — 시크릿이 없거나 엣지 헤더가 없으면 모든 호출자가 하나의 fail-closed 버킷을 공유합니다(제한은 유지되지만 정상 호출자도 함께 제한). | `cloudflare` \| 미설정 | 미설정 | 터널 뒤 운영에서는 항상(`.env.prod`에 설정) |
| `CO_NEWBIZ_EDGE_SECRET` | Cloudflare 엣지를 인증합니다. 존의 Transform Rule이 모든 프록시 요청에 `X-Co-Newbiz-Edge: <이 값>`을 추가하고, 앱은 이 헤더가 시크릿과 일치(타이밍 안전 비교)할 때만 `CF-Connecting-IP`를 신뢰합니다. **배포 전제**: Transform Rule이 살아 있고 그 값이 이 시크릿과 같아야 합니다. **충족되지 않으면**: 앱이 단일 `untrusted-direct` 버킷으로 fail-closed — 우회는 없지만 모든 클라이언트가 제한을 공유합니다. 규칙과 이 값을 함께 회전하십시오. | 64 hex 문자(`openssl rand -hex 32`) | 미설정 | `CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare`인 터널 뒤 운영 |
| `CO_NEWBIZ_ALLOWED_DEV_ORIGINS` | 개발 서버 HMR 호스트명. | 스킴 없는 호스트명/IP | 비어 있음(localhost만) | 개발 전용(루트 `.env`), 운영에서는 무시 |
| `CO_NEWBIZ_REQUEST_TIMEOUT_MS` | `node:http` 프리로드(`app/web-next/lib/http-timeout-preload.cjs`, `BUN_OPTIONS`로 활성화)가 멈춘 업로드에 적용하는 요청 수신 시간 제한. 이 시간 안에 요청 본문이 도착하지 않으면 `408` JSON 응답, `Connection: close`, 소켓 종료를 반환합니다. | 양의 정수(ms) | `15000` | 선택 — 느린 업로드 경로에 다른 상한이 필요할 때만 조정; 잘못된 값은 기본값으로 폴백 |
| `CO_NEWBIZ_HEADERS_TIMEOUT_MS` | 지원되는 경우 네이티브 `server.headersTimeout`에 전달되는 HTTP 헤더 수신 시간 제한(프리로드의 요청 수신 타이머는 `CO_NEWBIZ_REQUEST_TIMEOUT_MS` 사용). | 양의 정수(ms) | `10000` | 선택 — 필요할 때만 조정; 잘못된 값은 기본값으로 폴백 |

쿠키 세션 CSRF 검사는 요청 Origin의 호스트와 Host 헤더만 비교하므로 새 공개 호스트명은 브라우저에서 `/api/mcp`를 호출하지 않는 한 앱 설정이 필요 없습니다.

### 신뢰 클라이언트 식별자 (T-20261208-006)

비인증 표면(`/api/auth/*`, `/api/oauth/register`, `/api/share/[token]`)의 속도 제한과 계정 잠금은 호출자 식별자를 `CF-Connecting-IP`에서만 도출하며 `X-Forwarded-For`·`X-Real-IP`는 절대 신뢰하지 않습니다. 헤더의 존재만으로는 신뢰하지 않습니다(T-20261208-007 항목 1). 다음 두 조건이 모두 성립할 때만 헤더를 신뢰합니다: (1) `CO_NEWBIZ_TRUST_PROXY_HEADERS=cloudflare`가 설정되어 있고, (2) 요청이 `CO_NEWBIZ_EDGE_SECRET`과 같은 `X-Co-Newbiz-Edge` 헤더를 싣고 있다(타이밍 안전 비교). Cloudflare 존에는 이 호스트명으로 오는 모든 요청에 같은 시크릿으로 `X-Co-Newbiz-Edge`를 추가하는 Transform Rule이 있어야 합니다. 그러면 요청이 엣지를 통과했음이 인증되며, 시크릿 없이 origin에 직접 닿은 호출자는 위조할 수 없습니다.

**메커니즘과 루프백/피어 검사를 택하지 않은 이유.** 피어 주소 검사는 기각했습니다: 운영 앱은 Docker 컨테이너(`127.0.0.1:7749:7749`)라 컨테이너 안에서 보이는 소켓 피어는 루프백이 아니라 Docker 브리지 게이트웨이이고, Next.js Route Handler는 소켓 피어를 노출하지 않습니다. 루프백 검사는 항상 실패하거나 또 다른 위조 가능 헤더를 신뢰해야 하며, 루프백 바인딩은 운영 워크스테이션의 로컬 프로세스가 `127.0.0.1:7749`를 직접 호출하는 것도 막지 못합니다. 엣지 주입 시크릿은 루프백을 포함한 모든 피어를 포괄합니다.

**fail-closed 대상.** 시크릿이 없거나, Transform Rule이 없거나, 헤더 값이 다르면 `CF-Connecting-IP`를 무시하고 모든 호출자가 단일 `untrusted-direct` 버킷을 공유합니다. 속도 제한과 잠금은 그대로 유효하며(위조 헤더로 새 버킷을 만들 수 없음), 대가는 정상 호출자가 함께 제한되고 OAuth 동적 등록이 공유 한도로 동작한다는 점입니다. 운영에서는 `edge_secret_missing` 경고가 이 설정 오류를 기록합니다. 시크릿 회전은 Cloudflare 규칙과 `.env.prod`를 함께 갱신하고 컨테이너를 재생성하십시오. 부분 회전은 open이 아니라 close로 실패합니다.

### 공개 CORS 허용 목록, 페이지 속도 제한 및 이미지 엔드포인트 (2026-12-18)

- **CORS 허용 목록.** 공개 OAuth 엔드포인트(`/api/oauth/register`, `/api/oauth/token`, `/api/oauth/revoke`)와 `/.well-known` 메타데이터 경로는 요청별 명시적 허용 목록(`CO_NEWBIZ_PUBLIC_ORIGIN` + `CO_NEWBIZ_MCP_ALLOWED_ORIGINS`)을 사용합니다. 허용된 브라우저 `Origin`은 정규화된 값(후행 슬래시 제거)으로 `Access-Control-Allow-Origin`에 반환되고 `Vary: Origin`이 함께 전송됩니다. 사전 요청 `OPTIONS`는 허용된 origin에만 204와 허용 메서드/헤더/max-age를 반환하며 `Access-Control-Allow-Origin: *`나 `Access-Control-Allow-Credentials`는 절대 내보내지 않습니다. `CO_NEWBIZ_MCP_ALLOWED_ORIGINS`에는 고정된 공개 origin 외의 브라우저 기반 MCP 클라이언트 origin을 모두 포함해야 합니다. `Origin` 헤더가 없는 비브라우저 클라이언트는 영향받지 않습니다. `.env.prod`와 루트 `.env` 모두 이미 `CO_NEWBIZ_PUBLIC_ORIGIN`을 고정하고 있습니다(값은 여기에 싣지 않습니다).
- **공개 페이지 속도 제한.** 프록시는 모든 비 API 페이지/RSC `GET`/`HEAD` 요청을 신뢰된 클라이언트 식별자(`resolveClientIdentity`; 엣지 신뢰가 없으면 fail-closed 공유 `untrusted-direct` 버킷)당 두 개의 슬라이딩 윈도우로 제한합니다: 버스트 10초에 120건, 지속 60초에 1200건. 요청 헤더는 검사하지 않습니다(`RSC`/`Next-Router-Prefetch`는 프록시 전에 제거되므로 위조 헤더로 우회할 수 없음). 둘 중 하나를 초과하면 `Retry-After`와 `Cache-Control: no-store`가 포함된 429를 반환하며 `/_next/static/*`, `/favicon.ico`, `/_next/image*`, `/api/health`는 집계하지 않습니다.
- **이미지 최적화 엔드포인트.** `/_next/image*`(접두사 일치, 인코딩 변형 포함)는 프록시에서 404를 반환하고 `next.config.ts`의 `images.unoptimized: true`로 Next 최적화 핸들러가 최적화 전에 404를 반환합니다. 애플리케이션에는 `next/image` 사용처가 없습니다.

**검증 (dev `127.0.0.1:7748`, prod `127.0.0.1:7749`):**

```bash
# 신뢰된 식별자당 10초에 120건 버스트 또는 60초에 1200건 지속 요청 -> 429 + Retry-After; 헤더는 검사하지 않음(RSC/prefetch 면제 없음).
for base in http://127.0.0.1:7748 http://127.0.0.1:7749; do
  # 이미지 최적화기 차단: 404 기대
  curl -s -o /dev/null -w "$base /_next/image -> %{http_code}\n" \
    "$base/_next/image?url=%2F%5Chost.docker.internal%3A7749%2Fapi%2Fhealth&w=640&q=75"
  # 거부된 브라우저 origin: access-control-allow-origin 없음 기대(절대 * 아님)
  curl -s -i -X OPTIONS -H "Origin: https://evil.example" "$base/api/oauth/register" \
    | grep -i "^access-control-allow-origin:" || echo "$base denied origin: no ACAO"
  # 허용된 origin: access-control-allow-origin 반환 + vary: Origin 기대
  curl -s -i -X OPTIONS -H "Origin: https://newbiz.example.org" \
    "$base/api/oauth/register" | grep -iE "^(access-control-allow-origin|vary):"
  # 프레임워크 배너 없음: 출력 없음 기대
  curl -s -I "$base/" | grep -i "^x-powered-by:" || echo "$base x-powered-by absent"
done
```

두 대상 모두에서 확인할 체크리스트:

1. `/_next/image?url=%2F%5Chost.docker.internal%3A7749%2Fapi%2Fhealth...`가 `404`를 반환합니다.
2. `Origin: https://evil.example`을 실은 OAuth `OPTIONS`/`POST` 응답에 `Access-Control-Allow-Origin: *`가 없습니다(allow-origin 헤더 자체가 없음). 허용된 origin은 정규화된 값으로 반환되고 `Vary: Origin`이 함께 오며 `Access-Control-Allow-Credentials`는 없습니다.
3. 응답에 `X-Powered-By`가 없습니다.
4. 한 식별자에서 10초 안에 120건을 넘는 일반 문서 `GET` 버스트를 보내면 `Retry-After`가 있는 `429`가 오고 `GET /api/health`는 `200`을 유지합니다(60초 안에 1200건을 넘는 지속 트래픽도 `429`). 위조한 `RSC`/`Next-Router-Prefetch` 헤더로 우회할 수 없으며, 일반 단일 사용자 탐색(RSC/prefetch 팬아웃 포함)은 두 윈도우 안에 머무릅니다.

### AI 앱 동적 등록(DCR)이 Cloudflare에서 403으로 거절될 때 (2026-11-19 실측)

증상: ChatGPT에서 `Add custom MCP server`로 커스텀 커넥터를 만들면 동적 클라이언트 등록(DCR) 단계에서 `registration endpoint returned 403`으로 거절되고(`Some app settings were rejected` 안내), Claude.ai의 DCR은 같은 엔드포인트에서 정상 등록된다.

원인 판별(실측): 서버 앱 코드는 `/api/oauth/register`에서 201·400·429만 반환한다(allowlist 위반도 400). Next 개발 서버의 cross-origin 검사(`blockCrossSiteDEV`)는 `/_next`·`/__nextjs` 경로에만 적용되어 `/api`와 무관하다. 동일한 헤더(ChatGPT UA·Origin)와 동일한 본문을 다른 IP에서 보내면 201이 돌아온다. 즉 403은 **Cloudflare 엣지의 IP·TLS 지문 기반 봇 차단**이 OpenAI 발신 요청을 걸은 것이고, Anthropic 발신은 스코어링을 통과한 것이다. 앱 코드 변경은 불필요하다.

조치(Cloudflare 대시보드, `example.org` 존 — 저장소 밖 설정):

1. Security → Bots에서 **Bot Fight Mode**와 **Block AI Scrapers and Crawlers** 상태를 확인한다. 둘 중 하나가 켜져 있으면 AI 벤더 ASN(OpenAI·Anthropic)의 자동화 POST가 여기서 403을 맞는다.
2. 유료 플랜(Super Bot Fight Mode)이면 해당 항목을 Allow로 바꾸거나, WAF 사용자 지정 규칙(Skip)으로 OAuth·MCP 경로만 예외를 둔다:

   ```text
   (http.request.uri.path contains "/api/oauth/") or (http.request.uri.path eq "/api/mcp")
   or (startswith(http.request.uri.path, "/.well-known/")) or (http.request.uri.path eq "/oauth/authorize")
   ```

   Skip 항목은 봇 방어와 관리 규칙을 고른다. 참고로 무료 플랜의 Bot Fight Mode는 Skip 규칙으로 우회할 수 없으므로 존 전체에서 끄거나 아래 3번 대안을 쓴다.
3. 대시보드를 건드릴 수 없을 때의 대안: Cloudflare 프록시를 거치지 않는 공개 주소로 커넥터를 제공한다. Tailscale Funnel 주소로 `CO_NEWBIZ_PUBLIC_ORIGIN`을 고정하고 그 주소를 커넥터 URL로 안내하면 엣지 봇 차단을 우회한다(DNS-only 그레이 클라우드는 터널 호스트명에는 쓸 수 없다). 이 경우 issuer가 바뀌므로 기존에 연결된 앱은 다시 연결해야 한다.

검증: 변경 후 ChatGPT에서 커스텀 커넥터를 기본값(DCR)으로 다시 추가한다. `Some app settings were rejected` 없이 생성되고 Cloudflare Security → Events에서 해당 경로의 403이 사라지면 해소다. 앱 쪽에서는 IP당 시간 20건의 등록 레이트리밋이 이미 있어 남용 차단은 유지된다.

### 호스트 측 포트 공개 불변성 감시(`prod-port-probe`, 2026-11-28 부칙)

compose 헬스체크는 컨테이너 **안에서** `fetch`를 실행하므로, 2026-11-28에 실제로 관찰된 장애 부류를 볼 수 없다: Docker Desktop(macOS)이 호스트 포트 포워딩을 잃었는데도 컨테이너는 계속 떠서 컨테이너 안에서는 `/api/health`가 정상이었다 — `NetworkSettings.Ports["7749/tcp"]`는 비어 있고, 호스트 127.0.0.1:7749에는 아무도 붙지 않았으며, Cloudflare 터널은 암흑 상태였다. `docker restart`로는 **고쳐지지 않았고**(같은 컨테이너 객체가 죽은 상태를 그대로 재현), `docker compose up -d --force-recreate web`만이 복구했다. 감시기(설계 부칙 REQ-P8–P11, `docs/designs/2026-09-21-docker-prod-cicd-design.md`)는 읽기 전용 **호스트** 프로세스다 — `docker inspect co-newbiz-web` 한 번, `GET http://127.0.0.1:7749/api/health` 한 번(`CO_NEWBIZ_HEALTH_URL`으로 재정의 가능), DB 기록 없음, 비밀값 없음 — 5분마다 실행되며 불변성을 먼저 판정한다:

| 결과 | 의미 | 종료 코드 |
|---|---|---|
| `OK` | 실행 중인 컨테이너에 포트가 공개되어 있고 `/api/health`가 200 | 0 |
| `DEGRADED` | `sub_reason`이 `app_down`(공개는 되었으나 헬스 실패) 또는 `docker_down`(inspect 실패·형태 손상·컨테이너 미실행) | 1 |
| `PUBLISH_DEAD` | 컨테이너는 실행 중인데 `NetworkSettings.Ports["7749/tcp"]`가 비었거나 없음 — 장애의 징후 사항; HTTP보다 먼저 검사하며 우선한다 | 2 |

OK가 아닌 결과에서는 macOS 알림을 띄우고, stdout에 출력한 것과 같은 JSON 줄을 `~/Library/Logs/co-newbiz/prod-port-probe.log`에 덧붙인다(launchd 자체 stdout 기록인 `prod-portprobe.out.log`에는 매 실행이 남는다).

**설치**(설치기가 유일하게 지원되는 등록 경로다):

```bash
bun scripts/co-newbiz/scheduler-install.ts --job port-probe --dry-run   # 미리보기, 기록 없음
bun scripts/co-newbiz/scheduler-install.ts --job port-probe             # 설치
```

이 절의 레이블 접두사는 `local`입니다. 접두사는 `CO_NEWBIZ_LABEL_PREFIX`에서 가져옵니다. 값이 없으면 설치 스크립트는 호스트에 이미 설치된 에이전트의 접두사를 그대로 쓰고, 새 호스트에서만 `local`을 씁니다. 아래 명령의 `local`은 자신의 접두사로 바꿔 쓰십시오.

`~/Library/LaunchAgents/local.co-newbiz.prod.portprobe.plist`를 기록한다(`StartInterval 300`, `RunAtLoad true` — 이전 세션에서 남은 죽은 공개는 적재 시점에 바로 알림, `ProcessType Background`)와 `~/Library/Logs/co-newbiz/` 아래 기록 파일들을 만든다. 제거: `bun scripts/co-newbiz/scheduler-install.ts --job port-probe --uninstall`.

**검증**:

```bash
launchctl list | grep portprobe                                            # 레이블 + PID(실행 사이에는 "-") + 마지막 종료 코드
launchctl print gui/$UID/local.co-newbiz.prod.portprobe           # state = waiting, run interval = 300000 milliseconds
bun scripts/co-newbiz/prod-port-probe.ts                                   # 수동 실행; {"outcome":"OK",...}와 종료 코드 0을 기대
```

**기록 읽기**:

```bash
tail -5 ~/Library/Logs/co-newbiz/prod-port-probe.log      # 알림만 남는다 — 비어 있으면 정상(OK가 아닌 실행만 기록)
tail -5 ~/Library/Logs/co-newbiz/prod-portprobe.out.log   # 매 실행, 줄마다 JSON 한 개
```

줄마다 JSON 객체 하나다(`ts`, `outcome`, `sub_reason`, `publish_binding`, `http`, `detail`). `"outcome":"PUBLISH_DEAD"`가 장애의 징후 사항이고, `publish_binding`이 어느 조치가 맞는지 알려준다 — `present`면 의도한 바인딩이 아직 설정에 남아 있는 것(Docker 백엔드 동기 상실 → 아래 force-recreate), `absent`면 바인딩 자체가 사라진 것(compose/설정 드리프트).

**복구**(문서화된 절차일 뿐 자동화가 아니다 — 감시기는 스스로 고치지 않는다):

```bash
docker compose up -d --force-recreate web   # 단순 docker restart는 죽은 상태를 재현한다(2026-11-28 장애)
```

### 멈춘 요청 본문의 실제 경계 (`body-timeout-probe`, T-20261208-011 추가 기록)

**2026-12-19 갱신:** 요청 수신 시간 제한 프리로드가 이제 dev와 운영 모두에서 멈춘 업로드에 상한을 둡니다(다음 하위 절 참조). 아래 2026-12-09 측정값은 수정 전 기준선으로 보존합니다.

공개 경로 가드(`app/web-next/lib/public-route-guards.ts`)는 본문 읽기를 `DEFAULT_READ_TIMEOUT_MS = 5_000`과 경쟁시키고 `408 request_timeout`을 반환하도록 문서화되어 있습니다. 그러나 배포된 컨테이너에서 이 가드는 멈춘 업로드를 제한하지 못합니다. Next의 미들웨어가 Route Handler가 실행되기 **전에** 요청 본문을 물질화하기 때문에, 전송을 멈춘 클라이언트에 대해서는 `readJsonBodyWithinLimits` / `readForm`의 타이머가 아예 시작되지 않습니다. 2026-12-09에 배포 빌드를 상대로 측정한 결과:

| 대상 | 요청 형태 | 실제로 일어나는 일 | 경계를 짓는 것 |
|---|---|---|---|
| `http://127.0.0.1:7749/api/auth/login` | `Content-Length: 500` 선언, 11바이트 전송 후 정지 | 7초 동안 아무 응답 없음, 20초에도 여전히 없음. 클라이언트가 half-close(FIN)하는 순간 맨 **400**이 도착 | 클라이언트 자신의 half-close. 소켓을 붙잡고 있는 동안에는 경계가 없음 |
| `https://newbiz.example.org/api/auth/login` | 같은 요청, 완전 정지 | **~15.2초**에 연결 리셋(`read ECONNRESET`), HTTP 상태 없음. 4회 모두 재현 | 엣지 자체(메커니즘은 추정: 엣지 유휴 한도. 앱 코드는 실행되지 않음) |
| 위와 같되 `--drip-ms 1000` | 1바이트/초로 업로드를 살아 있게 유지 | **150초**에도 응답 없이 연결 유지 | 150초 안에는 관측된 경계 없음 |

이전 재시험의 엣지 수치(~100초 → `524`)는 멈춘 업로드 형태에서는 재현되지 않습니다. `524`는 **완료된** 요청의 origin 응답이 느릴 때의 경계이지, 진행 중인 업로드의 경계가 아닙니다. 미들웨어가 본문을 미리 물질화하는 배포에서 5초 가드를 느린 업로드 방어로 인용하지 마십시오 — Next 앞단의 소켓 수준 경계는 별도 결정입니다(T-20261208-011). 그 소켓 수준 경계는 이제 2026-12-19 요청 수신 프리로드가 프로세스 안에서 구현합니다(다음 하위 절 참조).

**재현**(읽기 전용: 본문을 끝까지 보내지 않으므로 핸들러가 실행되지 않고 어떤 행도 기록되지 않습니다):

```bash
bun scripts/co-newbiz/body-timeout-probe.ts                      # origin, 7초 정지
bun scripts/co-newbiz/body-timeout-probe.ts --stall-ms 20000     # 2026-12-19 이전 기준: 그래도 408 없음
bun scripts/co-newbiz/body-timeout-probe.ts --url https://newbiz.example.org/api/auth/login
bun scripts/co-newbiz/body-timeout-probe.ts --url https://newbiz.example.org/api/auth/login --drip-ms 1000 --stall-ms 150000
```

실행마다 JSON 한 줄(`ts`, `target`, `declared_body_bytes`, `sent_body_bytes`, `stall_ms`, `grace_ms`, `drip_ms`, `outcome`, `http_status`, `elapsed_ms`, `detail`). 결과 값: `guard_408`(문서화된 가드가 실제로 발동), `early_response`, `bare_400_after_half_close`, `response_after_half_close`, `peer_reset`, `peer_closed_no_response`, `no_response`, `connect_failed`. 측정이 끝나면 종료 코드 0, 사용법 오류면 2(JSON 줄 없음).

### 요청 수신 시간 제한과 클라이언트 버전 스크럽 (2026-12-19)

최종 잔여 강화(설계 `2026-12-19-web-assessment-final-residuals-design`)는 다음을 추가합니다:

- **멈춘 업로드 상한.** `app/web-next/lib/http-timeout-preload.cjs`가 프로세스 전역에서 `node:http` 서버 생성을 패치합니다. `CO_NEWBIZ_REQUEST_TIMEOUT_MS`(기본 `15000`)와 `CO_NEWBIZ_HEADERS_TIMEOUT_MS`(기본 `10000`)는 지원되는 경우 네이티브 서버 속성으로도 설정됩니다. Bun은 멈춘 본문에 대해 이를 무시하므로, 요청 본문 수신 단계가 끝날 때(`end`/`aborted`/`error`/`close`, 응답 완료 시가 아님)만 해제되는 `request` 이벤트 타이머가 동작해 `408` JSON + `Connection: close`와 소켓 종료를 반환합니다. 요청 본문이 수신된 뒤의 장시간 스트리밍 응답은 잘리지 않습니다. 프리로드는 `app/web-next` `dev`/`start` 스크립트의 `BUN_OPTIONS="--preload ./lib/http-timeout-preload.cjs"`, `docker/Dockerfile`의 `ENV BUN_OPTIONS="--preload /repo/app/web-next/lib/http-timeout-preload.cjs"`, 시나리오 하네스가 띄우는 서버 환경의 `BUN_OPTIONS`로 활성화됩니다.
- **클라이언트 프레임워크 버전 스크럽.** `app/web-next/lib/next-version-scrub-loader.cjs`가 `next.config.ts` `turbopack.rules`에 `node_modules/{next,react,react-dom}` 아래 브라우저 모듈용으로 등록되어, 개발·운영 클라이언트 청크의 정확한 Next/React/React-canary 버전 리터럴을 `0.0.0`으로 교체합니다(심볼 키 일관성 유지; `16.5.10`/`116.5.1`/`v16.5.1` 같은 더 큰 숫자는 보존). 개발 소스맵(`.js.map`)의 `sourcesContent`에는 원래 버전이 남을 수 있음(개발 전용 잔여; 운영 빌드에는 일치하는 맵이 없었음). `/.well-known` issuer 호스트명은 OAuth 스펙상 필수로 남습니다.

**검증**:

```bash
# 멈춘 업로드는 이제 상한 안에서 종료되는 결과를 반환해야 함(상한을 넘긴 no_response 없음)
bun scripts/co-newbiz/body-timeout-probe.ts --url http://127.0.0.1:7748/api/auth/login --stall-ms 20000
bun scripts/co-newbiz/body-timeout-probe.ts --url http://127.0.0.1:7749/api/auth/login --stall-ms 20000
# 빌드된 클라이언트 청크의 정확한 Next/React 버전: 일치 없음 기대
grep -rE '16\.5\.1|19\.3\.1|19\.3\.0-canary' app/web-next/.next/static app/web-next/.next/dev/static 2>/dev/null || echo "no exact version literals"
```

`--stall-ms 20000`은 기본 15000ms 상한보다 길므로, dev/prod 모두에서 프로브가 상한을 넘긴 `no_response`가 아닌 상한 안에서 종료되는 결과(`408`/피어 종료/리셋)를 반환해야 합니다. 개발 서버의 소스맵(`.js.map`)에는 원래 버전이 `sourcesContent`에 남을 수 있습니다.

## 9. 스케줄러 (분 틱)

주기 잡은 호스트 OS 스케줄러에서 실행됩니다. 환경마다 하나의 launchd 항목(`local.co-newbiz.<env>.tick`, ADR-0189)입니다. dev 틱은 호스트 프로세스로 `schedule-tick.ts`를 dev DB에 대해 실행하고, prod 틱은 `docker exec -e CO_NEWBIZ_SCHEDULER_ENV=prod ...`로 **`co-newbiz-web` 컨테이너 안에서** 실행합니다 — 따라서 prod 틱에는 컨테이너가 떠 있어야 하고, 환경 플래그는 설치기가 자체 주입합니다(컨테이너 환경 설정 불필요). 설치·검증(심박)·시드·제거·문제 해결은 `docs/runbooks/scheduler_ko.md`를 참고하세요. §7은 그대로 적용됩니다: 컨테이너 교체가 호스트 스케줄러 등록을 건드리지 않아야 합니다.

## 10. 관련 문서

- `docs/runbooks/backup-restore.md` — 이 runbook이 의존하는 롤백 메커니즘
- `docs/security/security-baseline.md` — 이 runbook이 실행하는 배포 전 게이트
- `skills/SKILLS.md`의 `deployment-and-release` 행, `skills/SKILLS.md`의 `db-migration-governance` 행 — 이 runbook이 구현하는 운영 규율
