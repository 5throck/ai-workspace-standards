# Deck Source Verification — procedure notes

Machine-checkable contract: [`schema.yaml`](schema.yaml). This README carries
the practice-level rules that do not fit schema fields.

## Purpose and scope

When a co-work deck or research deliverable cites external URLs, run this
stage **before export or client landing**. It answers two questions: (1) do
the cited links still resolve, and (2) do the cited sources actually say what
the deliverable claims they say.

## Stage steps

1. **Enumerate** — collect every cited URL from the deliverable's source
   lines. Deduplicate; drop homepage-level links in favor of the individual
   article/report URLs they stand in for.
2. **L1 check ALL URLs** — `curl --max-time 5 --location`, one attempt.
   HTTP 403 (paywall, bot-block) is recorded as ⚠️ warning, not ❌ failure.
   Record redirected final URLs (harmless normalization is noted, not
   penalized).
3. **L2 content cross-check** — on up to **10** sources backing the
   deliverable's headline claims, open the content and confirm each cited
   number or wording appears in it. Partial matches (URL live, but a number
   is absent or different) are ⚠️, not ✅.
4. **Trust Score** — weighted: L2 fully confirmed 100% / harmless redirect
   80% / warning (L1-only, partial, blocked) 70% / failed 0%.
5. **Report artifact** — write `source-verification.md` in the deliverable's
   working directory with the Verified / Partial / Accessible tables, the
   Redirected / Blocked / Failed lists, the Trust Score computation, and
   proposed footnote wording for every flagged claim.
6. **Feed flags back** — each finding is classified as
   `confirmed` / `needs-footnote-flag` (⚠️ inherited from a single source) / `needs-reword`,
   and handed to the content-writer to apply in the deliverable's footnote
   layer.

## Evidence discipline

- ⚠️ labels inherited from upstream research notes (single-source,
  approximate, Unverified) are **inherited, never re-judged** — verification
  confirms or flags, it does not upgrade.
- Flags feed the deliverable's **footnote layer**; they never disappear into
  silent claims. A number that is not confirmed at L2 either gets a footnote
  or gets reworded.
- The report is read-only with respect to the research notes — findings go to
  the report and the deck, not by editing research artifacts in place.

## Ownership

- **analyst** runs steps 1–3 (enumeration, L1/L2 checks, score, report).
- Findings hand off to **content-writer** (step 4), who applies footnotes and
  rewording. Export/landing is blocked until flagged claims are remediated.

## Attribution

Practice adopted from **co-deck** (deck-domain hub) on **2026-11-06**, proven
on co-deck's 2026-11-05 source-verification run (97-URL sweep, Trust Score
72.6%, caught the unverified "world's #2" wording later footnoted in co-work's
2026-11-05 GTMS deck). Per hub-and-spoke: co-work adopts the **practice**;
the **capability** (verification automation, HTML deck tooling) remains
co-deck's — route deeper work to co-deck, do not copy its variant-scoped
skills into co-work.
