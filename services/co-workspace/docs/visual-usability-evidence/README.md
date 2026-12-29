# co-workspace visual usability — sanitized measurement evidence

Design: `docs/designs/2026-12-27-co-workspace-visual-usability-design.md`.

Fixture: an in-process synthetic gateway (temporary directory) with one synthetic account, the synthetic team **Design Team**, three synthetic files (including Korean file names), 25 seeded turns with a realistic Korean saved question, one Ready upload, one failed upload row (Retry visible), a History search result and an active composer. No live data, no real accounts, no credentials, session identifiers or tokens appear in this evidence.

Combinations measured: 375 and 1280 CSS px × dark and light themes × 100% and 140% text × English and Korean (16 combos). Screenshots: `baseline/shots/` and `after/shots/` (JPEG, viewport, synthetic data only; 1280 px captures are stored at 1024 px width for size); raw per-combo measurements: `baseline/measurements.json`, `after/measurements.json`; machine summary: `summary.json`. The `after` set reflects the final implementation including the Workspace action icons slice (paperclip/waveform/sun-moon/sign-out pictograms, visible Theme/Sign out labels; see `tests/unit/co-workspace-action-icons-browser.test.ts` for that slice's own checks).

## 1. Touch targets (rendered full target box, CSS px)

| Control | Before (range across combos) | After (range) | Goal | Before below goal | After below goal |
| --- | --- | --- | --- | --- | --- |
| send | 58.03–81.64 × 32–40 | 62.03–85.64 × 44–46 | 44 px | 16/16 | 0/16 |
| stop | 64.36–84.36 × 29–36 | 72.36–92.36 × 44–44 | 44 px | 16/16 | 0/16 |
| attach | 30–34 × 28–33 | 44 × 44 | 44 px | 16/16 | 0/16 |
| removeReady | 10.94–13.34 × 13–18 | 44 × 44 | 44 px | 16/16 | 0/16 |
| removeFailed | 10.94–13.34 × 13–18 | 44 × 44 | 44 px | 16/16 | 0/16 |
| retry | 22.98–26.22 × 15–20 | 44 × 44 | 44 px | 16/16 | 0/16 |
| fileOpen | 156.14–261.81 × 29–36 | 156.14–261.81 × 29–36 | 24 px | 0/16 | 0/16 |
| fileDownload | 69.19–103.86 × 29–36 | 69.19–103.86 × 29–36 | 24 px | 0/16 | 0/16 |
| historySearchInput | 280–351 × 31–37 | 280–351 × 31–37 | 24 px | 0/16 | 0/16 |
| historySearchSubmit | 280–351 × 29–36 | 280–351 × 29–36 | 24 px | 0/16 | 0/16 |
| historyHit | 280–351 × 132.17–332.38 | 280–351 × 159.38–355.16 | 24 px | 0/16 | 0/16 |
| historyOlder | 280–351 × 29–36 | 280–351 × 29–36 | 24 px | 0/16 | 0/16 |
| tabFiles | 101.33–125 × 35–42 | 101.33–125 × 35–42 | 24 px | 0/16 | 0/16 |
| tabHistory | 101.33–125 × 35–42 | 101.33–125 × 35–42 | 24 px | 0/16 | 0/16 |
| searchConversations | 72.66–193.61 × 40–40 | 72.66–193.61 × 40–40 | 24 px | 0/16 | 0/16 |
| accountSettings | 177.78–313.84 × 29–36 | 93.23–250.72 × 29–36 | 24 px | 0/16 | 0/16 |
| topbarIconBtn | 24.67–29.73 × 23–29 | 25.23–30.52 × 24–30 | 24 px | 8/16 | 0/16 |
| appearanceSummary | 72.66–120.39 × 40–40 | 72.66–120.39 × 40–40 | 24 px | 0/16 | 0/16 |
| teamRow | 161.06–318.17 × 32–38 | 161.06–318.17 × 32–38 | 24 px | 0/16 | 0/16 |
| teamDelete | 26.83–52.94 × 32–38 | 26.83–52.94 × 32–38 | 24 px | 0/16 | 0/16 |

Primary touch actions below the 44 px goal before the fix: Send, Stop, Attach, Remove (Ready + Failed rows), Retry. After: none.

## 2. Contrast (WCAG 2.x)

| Surface/control boundary | Before min vs own / outside | After min vs own / outside | Threshold |
| --- | --- | --- | --- |
| historySearchInput | 1.55 / 1.55 | 4.43 / 4.33 | ≥ 3:1 |
| composerBox | 1.55 / 1.46 | 4.43 / 4.16 | ≥ 3:1 |
| searchConversationsBtn | 1.55 / 1.55 | 4.33 / 4.33 | ≥ 3:1 |
| accountSettingsBtn | 1.55 / 1.36 | 4.33 / 3.87 | ≥ 3:1 |
| historyHit | 1.55 / 1.55 | 4.33 / 4.33 | ≥ 3:1 |
| attachRetry | 1.46 / 1.46 | 4.16 / 4.16 | ≥ 3:1 |
| attachChip | 1.46 / 1.55 | 4.16 / 4.43 | ≥ 3:1 |
| tab | 8.83 / 8.83 | 8.83 / 8.83 | ≥ 3:1 |

Text contrast (min across combos): assistantMessage 13.94→13.94, mutedStatus 5.85→5.85, metaText 5.11→5.11, composerDraft 15.15→15.15 (threshold ≥ 4.5:1 — body text colours kept unchanged).

## 3. Focus visibility and order

Keyboard Tab traversal covered: search entry, topbar controls, team row/delete, tabs, Files (file row + Download), History (search field → search button → hits → Load older), composer textarea, attachment Remove/Retry, Send (captured after recovery re-arms it) and Stop.

| Focus group | Before: stops / missing ring / min ring contrast | After: stops / missing ring / min ring contrast |
| --- | --- | --- |
| accountSettings | 16 / 0 / 3.31 | 16 / 0 / 7.73 |
| attach | 16 / 0 / 3.53 | 32 / 0 / 8.83 |
| composer | 16 / 0 / 8.83 | 32 / 0 / 8.83 |
| fileDownload | 16 / 0 / 3.53 | 16 / 0 / 8.83 |
| fileOpen | 16 / 0 / 3.53 | 16 / 0 / 8.83 |
| historyHit | 320 / 0 / 3.53 | 320 / 0 / 8.83 |
| historyOlder | 16 / 0 / 3.53 | 16 / 0 / 8.83 |
| historySearchInput | 16 / 0 / 3.53 | 16 / 0 / 8.83 |
| other | 216 / 0 / 2.79 | 216 / 0 / 7.73 |
| remove | 32 / 0 / 3.42 | 32 / 0 / 8.31 |
| retry | 16 / 0 / 3.42 | 16 / 0 / 8.31 |
| searchConversations | 16 / 0 / 3.53 | 16 / 0 / 8.83 |
| send | 0 / 0 / 99.9 | 16 / 0 / 8.83 |
| tab | 80 / 0 / 2.63 | 80 / 0 / 8.83 |
| teamDelete | 16 / 0 / 3.31 | 16 / 0 / 7.73 |
| teamRow | 16 / 0 / 3.31 | 16 / 0 / 7.73 |

Before: tabs, the group-delete control, the team filter input and the scrollable conversation log used the browser-default outline (2.63–2.94:1 on dark surfaces). After: one shared solid focus ring (accent, 2 px) on every native control plus an inset outline for the scrollable log — minimum ring contrast 7.73:1 across both themes (was 2.63:1).

## 4. Korean typography (ko combos)

- Font stack before: `Inter, system-ui, -apple-system, "Segoe UI", sans-serif`
- Font stack after: `Inter, system-ui, -apple-system, "Segoe UI", sans-serif, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif` (workspace font first, then Apple SD Gothic Neo, Malgun Gothic, Noto Sans KR, sans-serif)
- Used platform font for the Korean saved question — before: Apple SD Gothic Neo, .SF NS, Apple Color Emoji; after: Apple SD Gothic Neo, .SF NS, Apple Color Emoji
- Used platform font for the Korean file name — before: (not captured in the baseline run); after: Apple SD Gothic Neo, .SF NS, Apple Color Emoji
- Reading size at 100%: body/composer 15.04 px; composer equals body: True; message ≥ reading size: True (before: False)
- Wrapped Korean line-height: saved question 1.2 → 1.55; answer excerpt 1.5 → 1.55; composer textarea 1.2 → 1.5
- Korean word wrapping: word-break ['normal'] → ['keep-all'] (with overflow-wrap: anywhere)

## 5. Overflow, cropping, panel access at 140%

- Horizontal overflow combos: before 0, after 0
- Cropped-text items: before 0, after 0; out-of-viewport items: 0 → 0
- Panel access failures (history search / composer / files panel reachable): 0 → 0

## 6. Failed-upload recovery

Recovery ran with keyboard at 1280 px and touch (tap) at 375 px in every combo: the failed row was removed, focus landed on a meaningful control inside the composer, the remaining Ready chip stayed, and Send re-armed. Failures: before 0 / after 0.
