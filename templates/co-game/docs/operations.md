# co-game Operator Runbook

**Language**: **English**

This runbook covers the four Vite apps in the co-game template: `projects/pacman/`, `projects/bubble-bobble/`, `projects/donkey-kong/`, and the `projects/portal/` arcade hub that bundles the three games. All four apps build to static files. There is no application server, no database, and no server-side endpoint.

For the team workflow, see [user-guide.md](user-guide.md). For the accessibility posture, see [accessibility.md](accessibility.md). For bundled dependencies, see [third-party-notices.md](third-party-notices.md).

---

## 1. Build and test

Run the commands for one game from its project directory. Pacman, bubble-bobble, and donkey-kong share the same scripts.

```bash
cd projects/pacman
bun install
bun run build     # tsc && vite build -> projects/pacman/dist/
bun run test      # vitest run
```

Replace `pacman` with `bubble-bobble` or `donkey-kong` for the other games.

The portal has one extra step. `build:games` builds the three games and copies their `dist/` into `projects/portal/public/games/<id>/`. Run it before the portal build so Vite copies those files into the portal output.

```bash
cd projects/portal
bun install
bun run build:games   # builds pacman, bubble-bobble, donkey-kong into public/games/
bun run build         # tsc && vite build -> projects/portal/dist/
bun run test          # vitest run
```

Run the template-level test baseline from the project root:

```bash
bun run test
```

## 2. Deploy

Deployment is static hosting. There is no server process and no container image.

For one game:

```bash
cd projects/pacman
bun install
bun run build
bun run preview --port 4173
# publish projects/pacman/dist/ to a static host
```

For the portal:

```bash
cd projects/portal
bun install
bun run build:games
bun run build
bun run preview --port 4173
# publish projects/portal/dist/ to a static host
```

To serve a built directory without Vite:

```bash
python3 -m http.server 4173 --directory projects/pacman/dist
```

Each game's Vite config uses a relative base, so a game also runs from a subdirectory of a static host. Keep that relative base when you change a Vite config, or portal iframe paths break.

### Single-file build

`scripts/co-game/bundle-html.ts` inlines local scripts, styles, and media into one HTML file:

```bash
bun scripts/co-game/bundle-html.ts --input projects/pacman/dist --output pacman.html
```

The single file is a portable build for sharing and review. It is not the default deploy path.

### Accessibility check

The shell baseline is dependency-free. Run it after changing a game shell, the portal, or `src/a11y.ts`:

```bash
bun scripts/co-game/a11y-baseline.ts          # exit 0 clean, 1 findings
bun test ./tests/unit/canvas-a11y-baseline.test.ts   # audit + helper unit tests
```

The audit checks the DOM an automated tool can reach and fails when the four `projects/*/src/a11y.ts` copies drift. Canvas pixels, HUD contrast, flashing, and screen-reader speech remain manual checks in [accessibility.md](accessibility.md).

## 3. Rollback

Built assets are disposable. Roll back by rebuilding the previous source revision and republishing it.

```bash
# 1. Find the last good commit
git log --oneline -- projects/

# 2. Revert the bad change
git revert <bad-commit>
# alternative: git checkout <good-commit> -- projects/

# 3. Rebuild and republish
cd projects/pacman && bun install && bun run build
# for the portal:
cd projects/portal && bun install && bun run build:games && bun run build
```

Republishing the previous `dist/` artifact also rolls back the app. High scores live in the player's browser under `<game-id>-highscore`; a rollback does not change them.

## 4. Credentials and rotation

The games have no credentials. They call no API, read no secret, and use no `.env` value. There is nothing to rotate.

The only persisted values are high scores in the browser's `localStorage`, keyed by `<game-id>-highscore`. Treat them as untrusted client data. Validate a score before you display or compare it.

## 5. Backup

There is no server data store, so there is no runtime backup. The durable assets are source code, scene and level data, and generated sprite definitions under the project source trees. Git history is their backup.

Player high scores are client-side and are not backed up by the template. A player who clears browser storage loses their scores by design.

## 6. Restore

Restore source from Git, then rebuild:

```bash
git checkout <good-commit> -- projects/pacman
cd projects/pacman && bun install && bun run build
```

Do not restore `dist/` from a backup. Rebuild it from source. A player's high scores cannot be restored from the server, because no server copy exists.

## 7. Upgrade

Upgrade one app's dependencies from its project directory:

```bash
cd projects/pacman
bun update
bun install
bun run build
bun run test
```

Upgrade the surrounding template with the workspace upgrade command from the project root:

```bash
bun scripts/upgrade-project.ts --help
```

Read the dry-run output before you apply an upgrade. The portal's `build:games` step reads each game's build output, so keep the game build scripts compatible with it.

## 8. Incident and escalation

Health has a narrow meaning for these apps. An app is healthy when the page loads, the canvas renders the game, keyboard input works, and the browser console shows no errors.

Use this triage order:

1. Open the browser developer console. A blank canvas with no error usually means the game loop started but the scene failed to load.
2. For the portal, check the network panel. A missing `games/<id>/index.html` means `build:games` did not run or did not copy that game.
3. Check the Vite terminal output for a TypeScript or bundling error.
4. Rerun the app's `bun run test` and read the failing assertion.

A failed build or a failing test blocks a merge. Record the failing command and output in the change request. Escalate a gameplay or physics defect to the game-debugger through the PM.

## 9. Known limitations

- The shared CI workflow runs the documentation audit, dependency audit, secret scan, unit tests, and a template-owned **App Build** job that installs and builds every `projects/*` app with a frozen lockfile. Build failures block a merge. See [accessibility.md](accessibility.md) for the test commands.
- The accessibility baseline automates the DOM shell (`scripts/co-game/a11y-baseline.ts`, `tests/unit/canvas-a11y-baseline.test.ts`). It does not inspect canvas pixels, HUD contrast, flashing, or screen-reader speech; those are manual checks listed in [accessibility.md](accessibility.md) §3–§4.
- The reference game UI is English-only. See the i18n posture in [accessibility.md](accessibility.md).
- The portal build depends on `build:games` running first. A portal build without that step ships without games.
- There is no runtime telemetry. Failures surface in the browser console and the build output only.
- High scores are client-side and are not portable across browsers or devices.
