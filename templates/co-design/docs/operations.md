# co-design Operator Runbook

**Language**: **English**

This runbook covers the `playground/` Vite app that ships with co-design. The playground is a design-time preview tool. It has no application server, no database, and no production endpoint. It builds to static files and is served by a static host or a local file server.

For the design workflow and team roles, see [user-guide.md](user-guide.md). For bundled dependencies, see [third-party-notices.md](third-party-notices.md). For the accessibility baseline, see [accessibility.md](accessibility.md).

---

## 1. Build

Run these commands from the project root:

```bash
cd playground
bun install
bun run build
```

`bun run build` runs the `prebuild` hook first. That hook compiles `tokens.json` through `scripts/compile-tokens.ts` into `playground/src/generated/tokens.css` and `tokens.ts`. Vite then bundles `playground/src/` into `playground/dist/`.

The generated token files are gitignored. Never commit them. Regenerate them with `bun run tokens` from `playground/`.

## 2. Test

Run the project test baseline from the project root:

```bash
bun run test
```

The suite includes `tests/unit/playground-smoke.test.ts`. It checks that all nine screen patterns render, that each pattern carries its declared accessibility roles and attributes, and that the pattern inventory matches `docs/screen-patterns.md` and the registries.

The bundle leg of that test reads `playground/dist/`. Run the build before the test to exercise it. When `dist/` is absent the bundle leg skips loudly instead of passing silently.

## 3. Deploy

Deployment is static hosting. There is no server process, no container image, and no runtime API.

Build the app, then publish `playground/dist/` to any static host:

```bash
cd playground
bun install
bun run build
# upload the contents of playground/dist/ to the static host
```

To serve the built files locally instead:

```bash
cd playground
bunx vite preview --port 4173
# or, without Vite:
python3 -m http.server 4173 --directory dist
```

Open `http://localhost:4173`.

Because the app is meant for design review rather than end-user delivery, a local preview or an internal static host is the normal deployment target. Production builds are review snapshots only.

## 4. Rollback

The built assets are disposable. Roll back by rebuilding the previous source revision and republishing it.

```bash
# 1. Identify the last good commit
git log --oneline -- playground tokens.json

# 2. Revert the bad change (or check out the good commit)
git revert <bad-commit>
# alternative: git checkout <good-commit> -- playground tokens.json

# 3. Rebuild and republish
cd playground
bun install
bun run build
# upload the new playground/dist/ to the static host
```

If the previous `dist/` artifact is still available, republishing that artifact also restores the previous state. The artifact has no runtime state to migrate.

## 5. Credentials and rotation

The playground has no credentials. It reads no API keys, no secrets, and no `.env` values. There is nothing to rotate.

If a future change introduces an environment variable, prefix client-visible values with `VITE_` only when the value is safe to publish in the browser bundle. Keep server-side secrets out of this app entirely.

## 6. Backup

The playground has no data store, so there is no runtime backup. The durable inputs are source files: `tokens.json`, `playground/src/`, and the design registries under `docs/design/`. Git history is the backup for those files.

## 7. Restore

Restore source inputs from Git:

```bash
git checkout <good-commit> -- tokens.json
git checkout <good-commit> -- playground/src
cd playground && bun run build
```

Restore the built app by rebuilding. Do not restore `dist/` from a backup, because the build reproduces it from source.

## 8. Upgrade

Upgrade playground dependencies from `playground/`:

```bash
bun update
bun install
bun run build
bun run test
```

Upgrade the surrounding template with the workspace upgrade command from the project root:

```bash
bun scripts/upgrade-project.ts --help
```

Read the dry-run output before you apply an upgrade. A template upgrade can change `scripts/compile-tokens.ts`, which changes the generated token files.

## 9. Incident and escalation

Health has a narrow meaning for this app. The app is healthy when the page loads, the pattern sections render, and the browser console shows no errors.

Use this triage order:

1. Open the browser developer console. A blank page is usually a module load error or a stale `dist/` build.
2. Check the Vite terminal output for a failed build or a missing module.
3. Rerun `bun run tokens && bun run build` in `playground/`. A missing `src/generated/tokens.css` means the token compile step did not run.
4. Rerun `bun run test` and read the failing assertion.

A failed build or a failing pattern test blocks a merge. Record the failing command and its output in the change request. Escalate a cross-cutting design-token defect to the design-lead through the PM.

## 10. Known limitations

- The playground is a design-time preview tool. It is not a production application and has no server-side behavior.
- The shared CI workflow runs the documentation audit, the dependency audit, the secret scan, and the unit tests. It does not build `playground/` or upload a build artifact. The gap is tracked in `T-20261208-001`; run the build locally before you publish.
- The playground UI is English-only by design. See the i18n posture in [accessibility.md](accessibility.md).
- Generated token files are not committed. A checkout without a build has no `src/generated/` directory until `bun run tokens` runs.
- The app has no runtime telemetry. Failures surface in the browser console and the build output only.
