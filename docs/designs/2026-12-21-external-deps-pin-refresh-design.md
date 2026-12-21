# External dependency seed pin refresh — issue #2692

- **Status**: implemented (2026-12-21)
- **Date**: 2026-12-21

## Context and decision

Issue #2692 reports drift in the co-work external dependency seed. Update
`templates/co-work/external-deps.json` to the current upstream releases:

| id | old pin | new pin | identity |
|---|---|---|---|
| ppt-master | v7.1.0 | v7.4.0 | commit `54e7cf09fe9ce31d82360ab84c9e54a20865c460` (peeled tag) |
| kordoc | v4.24.53 | v4.26.2 | npm dist integrity `sha512-x1bbIOB6Dm8mZsykpbSAHn1zKx54GpVTnJhSAUPhgUQRcJ3QxYoS7zDjNX2emjJJoleEhr85gbm+j7vYtW4XlA==` |
| rhwp | v0.9.1 | v0.9.3 | commit `d29161a12171a8dab4982089752b25414fd2bd4f`, macos-aarch64 tarball sha256 `74604840d56a14f817e10f1728c8cf6f61ca4b418e07e3fedd967e9b0bfb046f` |
| officecli | v1.0.161 | v1.0.165 | mac-arm64 binary sha256 `060994f5833462a78753145f2b882b30edb5a96c7536ef68a5a3b5deada7d393` |

The existing external-dependency policy remains in force: pins are reviewed,
upgrades remain compatibility-gated, and project-owned installations and project
manifests are not automatically changed (a project pin moves only through the
compat-gated upgrade pass).

## Evidence and limits

- `bun scripts/external-deps.ts check-updates --project templates/co-work` reports `[OK]` for all five entries after the edit.
- Declared compatibility tests run from the co-work project root: `python3 scripts/deck/tests/test_svg_check.py` → 10/10 checks green; `bun scripts/hwp/hwp-adapter.ts paths` → exit 0; `bun scripts/office/office-adapter.ts paths` → exit 0. Template co-work hermetic/deck/humanize tests: 28 pass, 7 skip, 0 fail.
- Candidate probes: kordoc 4.26.2 installed in a temp dir via `bun add --cwd <tmp> kordoc@v4.26.2` and reports version `4.26.2`; rhwp v0.9.3 release tarball verified against the published `SHA256SUMS.txt`, extracted and reports `rhwp v0.9.3`; the installed officecli binary matches the v1.0.165 release sha256 and reports `1.0.165`; the ppt-master v7.4.0 checkout resolves to the recorded peeled commit and keeps every script file the adapter expects.
- Limits: no full end-to-end HWP/Office document conversion or deck export was executed in this pass. The declared ppt-master compatibility test validates the local SVG checker rather than the candidate upstream checkout; the candidate layout inspection is independent evidence for this refresh, not proof the declared test covers upstream changes.
