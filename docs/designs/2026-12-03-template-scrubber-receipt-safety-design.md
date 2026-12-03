# Template Scrubber and Receipt Safety

Status: Implemented

## Problem

The L0-to-L1 scrubber interprets the literal `//` in its own source code as a comment boundary and rewrites its own functional test string. Project promotion also copies a project-specific upgrade receipt into a variant template, which can leak another project's delivery baseline to newly scaffolded projects.

## Decision

Treat the shared scrubber's own source file as functional code that must be delivered byte-for-byte to common templates. Leave other files' established scrubbing rules intact. Exclude only the exact per-project upgrade receipt path during promotion and remove the stale receipt from the co-architect template. Project receipts remain available in their originating projects.

## Verification

The regression suite compares the root and common implementations, checks POSIX and Windows source paths and behavior, and dry-runs promotion with both a receipt and a legitimate sibling file. Normal propagation and template validation must also remain green.

## Scope

Addresses T-20261202-020 and T-20261202-022. Security-document ownership in T-20261202-021 was handled separately by the existing consolidation change.
