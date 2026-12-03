# Config delta diagnostic without inferred attribution

- **Status**: implemented (partial T-20261202-024)
- **Scope**: root and common `dev-sync.ts` step 4.88 diagnostic only.

## Problem and decision

The gate compares snapshots of a Git config shared across worktrees. A concurrent worktree can change it while the pipeline runs, so the snapshot establishes a change but not the writer. The former error blamed a spawned child without evidence. Report the observed change and the attribution limitation, and direct the operator to investigate before retrying.

## Acceptance

1. Every detected local or worktree config change remains fatal, including every branch key; no environment bypass is added.
2. The diagnostic does not assert which process made the change.
3. Root and common pipeline copies use the same diagnostic; the focused integrity test pins the refusal and wording.
4. Step 3.87 remains read-only and lock-free; the existing explicit mirror procedure remains unchanged.

## Limit

This change does not solve false-positive blocking, attribute writers, or automatically mirror ticket stores. T-20261202-024 stays open. A complete solution needs a separately designed isolation or serialization mechanism that includes all writers; ignoring other worktrees' branch keys would also hide writes from a spawned child.
