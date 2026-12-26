# co-newbiz User Guide

> **Language**: **English** · [한국어](user-guide_ko.md)

## 1. Create a project

Run this in the workspace root.

```bash
bun scripts/new-project.ts "my-newbiz" --variant co-newbiz --country KR
```

`KR` is the supported country. Without `--country`, the project has no Korean public-data skills (`k-dart`, `k-kosis`, `k-law` and the others). The app then has no Korean data source until you add one.

## 2. Configure

Copy `.env.sample` to `.env.prod` for the container, or to `.env` for a development server. Fill in only the keys that you use. Do not commit either file.

## 3. Start with Docker

```bash
docker compose build
docker compose up -d
curl http://127.0.0.1:7749/api/health
```

The template ships no database. The first start creates a new database for this project and applies the migrations in `db/migrations/`. Docker keeps it in the project's own `co-newbiz-data` volume. A development server run from the source keeps it at `db/data/co-newbiz.sqlite`.

The health check proves that the server runs. It does not prove that the database migrations applied. Check the log for `database bootstrap failed`.

### First login

The first start creates one `admin` account with a random password. The password is written once to a file next to the database. The log shows only the path.

```bash
docker compose exec web cat /repo/db/data/bootstrap-admin-password.txt
```

Sign in at `http://127.0.0.1:7749`, set a new password, then delete the file.

The `admin` account manages users and master data. It has no access to deal data. Create a separate user for deal work.

## 4. Start a development server

```bash
bun install
cd app/web-next
bun install
bun run dev
```

The development server uses port 7748.

## 5. Run a second project on the same host

Compose derives the container, image and volume names from the project folder. Set these variables in `.env` of the second project.

| Variable | Default | Purpose |
|---|---|---|
| `CO_NEWBIZ_HOST_PORT` | 7749 | Published production port |
| `CO_NEWBIZ_DEV_PORT` | 7748 | Development server port |
| `CO_NEWBIZ_INSTANCE_SLUG` | `co-newbiz` | Name of scheduler entries and their log folder |

## 6. Upgrade the project

An upgrade updates agents, skills and common files. It does not change the application, the company content or your procedures. To get an application fix, port the change that the release note describes.

The app embeds agent data in generated files. When an upgrade changes an agent, regenerate them:

```bash
bun scripts/co-newbiz/generate-agent-registry.ts
bun scripts/co-newbiz/generate-pm-catalog.ts
bun scripts/audit.ts
```

The audit names the refresh command for any other generated file that is out of date. If the upgrade changes the bun version in `toolchain.json`, run `bun scripts/toolchain-check.ts --sync` to update the Dockerfile.

## 7. Back up

The database is in the Docker volume `co-newbiz-data`, with the project name as a prefix. The container copies the database to `backups/` before each start that finds one. See [the backup runbook](runbooks/backup-restore.md). `docker compose down -v` deletes the volume and the database.

## 8. Known limits of a new project

- There is no golden evaluation set. `bun run eval` fails until you add one.
- There is no decision history. Code comments cite ADR numbers of the source repository. See [docs/adr/README.md](adr/README.md).
- The seed thresholds and rating rules are the source project's values. Review them before real use.
- The `docker.yml` workflow publishes no image until you enable it with the repository variable `CO_NEWBIZ_PUBLISH_IMAGE`.

## 9. More

- [Manuals](manuals/) for business users, administrators and operators
- [Deployment runbook](runbooks/deployment.md)
- [Project context](co-newbiz.context.md)
