---
lang: ko
lang_reason: source-material
translated_from_hash: 45ad0d17b87540b5aa75f6c5071da047f6233db45a92d92104296c187d06a904
---

# co-newbiz 사용 안내

> **언어**: [English](user-guide.md) · **한국어**

## 1. 프로젝트 만들기

워크스페이스 루트에서 실행합니다.

```bash
bun scripts/new-project.ts "my-newbiz" --variant co-newbiz --country KR
```

지원 국가는 `KR`입니다. `--country` 없이 만들면 한국 공공데이터 스킬(`k-dart`, `k-kosis`, `k-law` 등)이 들어가지 않습니다. 데이터 원천을 직접 추가하기 전까지 앱에는 한국 데이터 원천이 없습니다.

## 2. 설정

컨테이너용은 `.env.sample`을 `.env.prod`로, 개발 서버용은 `.env`로 복사합니다. 사용하는 키만 채웁니다. 두 파일 모두 커밋하지 않습니다.

## 3. Docker로 시작

```bash
docker compose build
docker compose up -d
curl http://127.0.0.1:7749/api/health
```

템플릿에는 데이터베이스가 들어 있지 않습니다. 첫 실행 때 이 프로젝트의 새 데이터베이스를 만들고 `db/migrations/`의 마이그레이션을 적용합니다. Docker에서는 프로젝트의 `co-newbiz-data` 볼륨에 둡니다. 소스에서 바로 띄운 개발 서버는 `db/data/co-newbiz.sqlite`에 둡니다.

상태 점검은 서버가 떠 있다는 것만 보여 줍니다. 데이터베이스 마이그레이션이 적용됐다는 증거는 아닙니다. 로그에 `database bootstrap failed`가 있는지 확인하세요.

### 첫 로그인

첫 실행 때 `admin` 계정 하나를 임의 비밀번호로 만듭니다. 비밀번호는 데이터베이스 옆 파일에 한 번만 쓰며, 로그에는 경로만 남습니다.

```bash
docker compose exec web cat /repo/db/data/bootstrap-admin-password.txt
```

`http://127.0.0.1:7749`에서 로그인해 새 비밀번호를 정한 뒤 파일을 지웁니다.

`admin` 계정은 사용자와 기준 정보를 관리합니다. 딜 데이터에는 접근할 수 없습니다. 딜 업무용 사용자를 따로 만드세요.

## 4. 개발 서버

```bash
bun install
cd app/web-next
bun install
bun run dev
```

개발 서버는 7748 포트를 씁니다.

## 5. 한 호스트에서 두 번째 프로젝트 실행

Compose는 프로젝트 폴더 이름으로 컨테이너·이미지·볼륨 이름을 만듭니다. 두 번째 프로젝트의 `.env`에 아래 변수를 지정합니다.

| 변수 | 기본값 | 용도 |
|---|---|---|
| `CO_NEWBIZ_HOST_PORT` | 7749 | 운영 공개 포트 |
| `CO_NEWBIZ_DEV_PORT` | 7748 | 개발 서버 포트 |
| `CO_NEWBIZ_INSTANCE_SLUG` | `co-newbiz` | 예약 작업 항목과 로그 폴더 이름 |

## 6. 프로젝트 업그레이드

업그레이드는 에이전트, 스킬, 공통 파일을 갱신합니다. 애플리케이션, 회사 콘텐츠, 절차는 바꾸지 않습니다. 애플리케이션 수정은 릴리스 노트에 적힌 변경을 직접 옮겨 옵니다.

앱은 에이전트 정보를 생성 파일에 담습니다. 업그레이드로 에이전트가 바뀌면 다시 생성합니다.

```bash
bun scripts/co-newbiz/generate-agent-registry.ts
bun scripts/co-newbiz/generate-pm-catalog.ts
bun scripts/audit.ts
```

다른 생성 파일이 낡았으면 감사 결과에 갱신 명령이 나옵니다. 업그레이드로 `toolchain.json`의 bun 버전이 바뀌면 `bun scripts/toolchain-check.ts --sync`로 Dockerfile을 맞춥니다.

## 7. 백업

데이터베이스는 프로젝트 이름이 앞에 붙은 Docker 볼륨 `co-newbiz-data`에 있습니다. 컨테이너는 데이터베이스가 있으면 시작할 때마다 `backups/`에 먼저 복사합니다. [백업 안내](runbooks/backup-restore_ko.md)를 보세요. `docker compose down -v`는 볼륨과 데이터베이스를 지웁니다.

## 8. 새 프로젝트의 알려진 한계

- 기준 평가 세트가 없습니다. 직접 추가하기 전까지 `bun run eval`은 실패합니다.
- 결정 기록이 없습니다. 코드 주석의 ADR 번호는 원본 저장소의 것입니다. [docs/adr/README.md](adr/README.md)를 보세요.
- 초기 기준값과 평가 규칙은 원본 프로젝트의 값입니다. 실제 사용 전에 검토하세요.
- `docker.yml` 워크플로는 저장소 변수 `CO_NEWBIZ_PUBLISH_IMAGE`를 켜기 전까지 이미지를 배포하지 않습니다.

## 9. 더 보기

- [매뉴얼](manuals/): 업무 사용자, 관리자, 운영자용
- [배포 안내](runbooks/deployment_ko.md)
- [프로젝트 문맥](co-newbiz.context.md)
