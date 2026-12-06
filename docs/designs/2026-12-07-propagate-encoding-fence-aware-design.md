# Fence-aware encoding pre-check for L0→L1 propagation — design

- **Spec id**: 2026-12-07-propagate-encoding-fence-aware-design
- **Status**: implemented
- **Date**: 2026-12-07
- **Version**: propagate-to-templates.ts v2.24.0
- **Ticket**: T-20261206-006

## 1. Problem

`scripts/propagate-to-templates.ts` gates every L0→L1 publish on a text encoding
pre-check (`checkFileEncoding`). One of its patterns treats two adjacent question
marks as CP949 debris — the shape a multibyte character takes when a file passes
through a non-UTF-8 Windows terminal pipeline. That pattern is marked `docOnly`
because the same two characters are the TypeScript nullish-coalescing operator, so
scanning `.ts` sources with it would be nonsense.

The doc-only scope is correct but incomplete. Documentation legitimately *quotes*
source code, and v2.22.0 addressed only the inline form: `stripInlineCodeForEncodingCheck`
blanks backtick-delimited spans on a single line. A **fenced** code block is a
separate construct — three or more backticks (or tildes) open a region that spans
lines — so the operator inside

````
```ts
const label = row.label ?? 'standard';
```
````

still reached the detector and FATAL-blocked propagation. Observed 2026-12-06 on the
merge-gate v1.0.3 PR, which had to express the operator as inline spans to land.

A line-at-a-time stripper cannot fix this: fence state is a property of the line
sequence, not of any single line.

## 2. Decision

### 2.1 Strip fenced regions as a document-level pre-pass

`checkFileEncoding` now computes one code-stripped copy of the document per file
(`stripCodeForEncodingCheck`) and feeds it to the `docOnly` pattern. The pre-pass:

1. Scans from the first line for an opening fence — up to three leading spaces, then
   three or more backticks or three or more tildes, then an optional info string
   (`ts`, `json`, `bash`, …).
2. Finds the matching closing fence: same fence character, at least as long as the
   opener, and nothing but whitespace after it. Different fence characters do not
   close a region (CommonMark), so a `~~~` inside a backtick fence stays code.
3. Blanks every line from the opener through the closer, preserving each line's
   length, so reported line numbers and column intuition survive.
4. Falls through to `stripInlineCodeForEncodingCheck` for everything that remains,
   keeping the v2.22.0 inline behaviour intact.

### 2.2 An unterminated fence is not a fence

When no closing fence exists, the opener is treated as prose and the region keeps its
content. The detector therefore still sees what follows it. This is deliberate
fail-closed asymmetry: a malformed document can produce a false positive (a human
fixes a missing fence), but it can never produce a false negative (real mojibake
slips into the templates). Swallowing the rest of the file on a stray triple backtick
would have been the other, much worse trade.

### 2.3 Scope is unchanged in three directions

- The two-question-mark pattern stays `docOnly`; `.ts`, `.sh` and `.ps1` still skip it.
- The U+FFFD pattern still scans the **raw** line — mojibake can hide inside code, so
  the fence pre-pass never applies to it.
- `encoding-check-ignore` still suppresses its own line before any stripping.

## 3. Tests

`tests/unit/propagate-to-templates.test.ts`, describe block
`checkFileEncoding doc-only ?? x fence stripping (v2.24.0)`:

| Case | Assertion |
|------|-----------|
| fenced ```ts block containing the operator | no violation |
| inline `` `a ?? b` `` (v2.22.0 behaviour) | no violation |
| `~~~` fence with an info string | no violation |
| real corruption (em-dash → that pair) in prose | 1 violation |
| unterminated fence, corruption after it | 1 violation at the prose line |

## 4. Alternatives considered

- **Strip only the fence delimiter lines.** Rejected: the operator lives on the content
  lines.
- **Skip every file that contains a fence.** Rejected: it disables the gate for most
  documentation, including the templates this gate exists to protect.
- **A Markdown parser dependency.** Rejected: this script runs in the root-dependency-free
  audit chain (v2.23.1) and the construct is two regexes deep.
