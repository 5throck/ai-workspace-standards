# Third-Party Notices - co-design

**Language**: **English**

This file lists the third-party software that the co-design `playground/` app uses. It is derived from `playground/package.json` and from the files that ship in the built output. The list covers the template's own app, not the dependencies of a scaffolded project.

## Bundled or loaded at runtime

The production bundle contains project code only. Vite injects a small module-preload helper into the built `index.html`; that helper is part of Vite and carries the Vite license below.

| Component | Version | License | Role |
|-----------|---------|---------|------|
| Vite | ^6.0.0 | MIT | Dev server and production bundler. Its module-preload helper is injected into the built HTML. |

The playground imports no runtime library. All UI code is first-party TypeScript and CSS.

## Development and test dependencies

These packages are installed for development and testing. They are not part of the built app that ships to a host.

| Component | Version | License | Role |
|-----------|---------|---------|------|
| Vite | ^6.0.0 | MIT | Dev server and build. |
| axe-core | ^4.13.0 | MPL-2.0 | Accessibility audit engine used with the `accessibility-audit` skill. |

## Build-time tooling not in the bundle

Vite pulls in transitive build tools such as esbuild (MIT), Rollup (MIT), and PostCSS (MIT). They run during the build and are not included in `playground/dist/` as authored assets.

## Fonts and media

No font files are bundled. The token layer names `Inter` first and then falls back to the operating-system UI font stack. When `Inter` is not installed, the browser uses its system font.

No image, audio, or video assets are bundled. The playground renders token swatches and pattern demos with HTML and CSS.

## Tokens and design assets

`tokens.json`, the compiled token output, and the pattern source are first-party project assets. They are not third-party material.

## License text

MIT and MPL-2.0 license texts are available from each package's repository and from the installed package directory under `playground/node_modules/<package>/LICENSE`.
