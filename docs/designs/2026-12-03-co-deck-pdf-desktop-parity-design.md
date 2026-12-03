# Co-deck framed PDF desktop parity

Status: implemented (pending PR review)
Date: 2026-12-03
Scope: co-deck variant PDF renderer and pitch-enhanced theme
Upstream request: U-20261202-002

## Problem and evidence

The framed renderer targets an earlier 1280px viewport. The HTML frame caps at 1300px width on desktop viewports of 1440px or wider, causing mismatched text wrapping. An alternate slide-data file may reuse stale, index-keyed backgrounds from the default manifest. The cover cannot use its deck-specific photo scrim, and explicit title line breaks are discarded.

The co-deck project measured the 1440px geometry and implemented local fixes in its design `2026-11-29-pdf-framed-layout-design` and merged project changes. This change ports the generic behavior; it does not copy presentation content or project-specific settings.

## Design

1. Set pitch-enhanced frame reference to 1440×810 with the measured 1300×695 frame and 570px columns. Other theme specs remain unchanged.
2. For alternate `--data` paths, do not use the default manifest's per-index background entries. The selected slide data and deck-wide backdrop retain their existing precedence. The default data path retains manifest entries.
3. Support optional `frame.cover_scrim_rgba`, an RGBA array or an inline JSON array string from the profile parser. Validate numeric bounds; apply the scrim when a cover background was actually painted, regardless of whether it came from slide data, manifest, or deck background.
4. Split framed title strings on explicit newlines before wrapping, matching HTML pre-line behavior. Desktop divider typography is adjusted to the project measurement.

## Verification and rollout

Run the co-deck PDF render tests with fonts and Poppler available. Add real-render checks for default and alternate backgrounds, title line breaks, scrim output and desktop geometry. The old renderer has an unrelated tall-card fixture failure with the available font set; track it as T-20261203-001 rather than hiding it. A 23-page representative deck was rendered and 9 representative slides inspected against HTML at 1440×810; text-bounds checks covered all 23 pages. The pre-existing video poster treatment and font warnings differ, and the comparison is not pixel equivalence. Validate delivery and inspect any project-specific rendering before removing project-local patch markers; this change does not itself mutate or upgrade projects.

## Risks

Desktop geometry intentionally changes previously generated pitch-enhanced pages. Re-run the theme visual battery and inspect representative real decks before delivery. Malformed scrim values fail explicitly. Project overlays and non-frame themes must retain their established behavior.
