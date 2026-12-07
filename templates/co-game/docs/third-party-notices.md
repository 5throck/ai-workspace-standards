# Third-Party Notices - co-game

**Language**: **English**

This file lists the third-party software that the co-game apps under `projects/` use. It is derived from each app's `package.json` and from the files that ship in the built output. The list covers the template's own sample games, not the dependencies of a scaffolded project.

## Bundled or loaded at runtime

The production bundle contains project code only. Vite injects a small module-preload helper into the built `index.html`; that helper is part of Vite and carries the Vite license below.

| Component | Version | License | Role |
|-----------|---------|---------|------|
| Vite | ^8.4.1 | MIT | Dev server and production bundler. Its module-preload helper is injected into the built HTML. |

No runtime library is imported by a game or by the portal. All game code, the ECS core, the canvas renderers, and the Web Audio synthesis are first-party TypeScript.

## Development and test dependencies

These packages are installed for development and testing. They are not part of the built app that ships to a host.

| Component | Version | License | Role |
|-----------|---------|---------|------|
| Vite | ^8.4.1 | MIT | Dev server and build in all four apps. |
| TypeScript | ^7.0.2 | Apache-2.0 | Type checking and compilation in all four apps. |
| Vitest | ^5.1.2 | MIT | Unit test runner in all four apps. |
| @vitest/coverage-v8 | 5.1.2 | MIT | Coverage provider in `pacman` and `bubble-bobble`. |

## Build-time tooling not in the bundle

Vite pulls in transitive build tools such as esbuild (MIT), Rollup (MIT), and PostCSS (MIT). They run during the build and are not included in `dist/` as authored assets.

## Fonts and media

No font files are bundled. The game shells and the portal use operating-system monospace stacks such as `'Courier New'`, `'Consolas'`, and `monospace`.

No image, audio, or video files are bundled. Sprites are drawn on the canvas from code, and sound effects are synthesized with the Web Audio API. The `scripts/co-game/bundle-html.ts` single-file builder can inline media when a project adds it; the template itself has none.

## Game assets

The sprite palettes, level tile data, and sound parameters are first-party project assets. They are not ROM data and they are not third-party art or audio.

## License text

MIT and Apache-2.0 license texts are available from each package's repository and from the installed package directory under `<app>/node_modules/<package>/LICENSE`.
