# Base-rate reference path transition

The tracked input moved from `data/base-rates/` to `db/data/base-rates/`. On a host, run `bun scripts/co-newbiz/import-base-rates.ts --actor <app_user_id> --dry-run` to use the tracked default. An explicit `--file` selects that file and never silently redirects an old path.

The container image copies the tracked input to `/opt/co-newbiz/reference/base-rates/`, outside the persistent volume mounted at `/repo/db/data`. The default importer uses that image copy. Rebuild the image after changing reference inputs. This change does not migrate, merge, or remove any SQLite database or volume.

The DART and KRX cache consumers still use `db/data` at runtime. A fresh empty volume does not contain the tracked checkout cache files; an existing volume retains its own cache files. The reference-data copy does not seed, replace, or delete these mutable caches. Operators must treat their contents and refresh requirements separately from the immutable base-rate input.

The committee deliberation CLI defaults to `db/data` for its scratch database. Set `CO_NEWBIZ_COMMITTEE_SCRATCH_DIR` to an existing writable directory to isolate those scratch databases, for example in automated tests. This does not change the application database path.

For rollback, restore the previous source revision and image. Treat database changes independently: stop writers and follow the approved database recovery procedure before changing any active data.

The Docker build context uses an explicit allowlist for tracked reference inputs. When adding a new reference file, add its exact path to `.dockerignore` and the Docker context inclusion test. Never widen the allowlist to all JSON files: the runtime data directory can contain private data.
