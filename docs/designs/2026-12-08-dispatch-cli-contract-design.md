# Dispatch CLI contract design

- **Spec id**: `2026-12-08-dispatch-cli-contract-design`
- **Ticket**: `U-20261208-003` (supersedes duplicate `U-20261208-002`)
- **Status**: implemented
- **Date**: 2026-12-08

## 1. Problem

Two defects made `scripts/dispatch.ts` a runtime trap for a service caller:

1. **Unnamed argument rejection.** `serial --pipeline <value>` accepted only a
   `.ts` file inside the repository, but the failure printed a resolved path
   with no indication of what was rejected, what shape is accepted, or what to
   do instead. A caller passing `--pipeline /dev/null` saw a bare non-zero exit
   and the outer runner only reported `dispatch failed (exit N); operator
   intervention required`.
2. **No execution path.** `scripts/dispatch-serial.ts` cannot invoke the host
   Agent tool from a plain `bun` process. That limitation existed only as the
   per-phase failure string: a capability probe (exit code of `--dry-run`)
   passed, the runtime booted, and every phase failed with a cause that was not
   part of any documented contract.

## 2. Decision

### 2.1 `--pipeline` is validated before any work, with a named cause

`dispatch.ts` and `dispatch-serial.ts` share one validation shape (each file
keeps its own copy because their roots resolve differently — `import.meta.path`
vs `import.meta.url` — and neither imports the other):

- `--no-pipeline` or `--pipeline -` → built-in default pipeline.
- `--pipeline <file.ts>` → must be a **repository-relative** path, inside the
  repository root, `*.ts`, existing. It resolves against the repository root
  (not the caller's cwd).
- Anything else → reject with exit **2** and a message that prints:
  the rejected value, the expected shape with an example, the accepted
  alternatives, and the exit code. No task runs.

A module that does not export an array as `default`/`pipeline` is also a named
argument error (exit 2), not an import stack trace.

### 2.2 The chosen contract: no-pipeline invocation exists; serial execution does not

The ticket offered (a) a documented no-pipeline invocation that *works*, or
(b) declare that a pipeline file is required. The evidence says neither alone is
right:

- The serial pipeline does **not** require a file — `runDispatcher()` already
  runs `defaultPipeline` when no `--pipeline` is given. So "pipeline file
  required" would be false.
- The serial pipeline **cannot execute at all** from a CLI process, with or
  without a file. So "a no-pipeline invocation that actually works" is
  impossible for real (non-dry) execution.

Decision: support `--no-pipeline` / `--pipeline -` as the documented no-file
form, **and** declare the executor contract explicitly:

- `--dry-run` is the only CLI mode that completes (exit 0). It validates argv,
  loads the pipeline, orders phases and prints the plan.
- Any serial run without `--dry-run` exits **3** with `EXECUTOR_LIMITATION`
  *before* a phase is attempted. The message names the missing bridge, states
  that no executor callback is injectable, and points at the PM/orchestrator
  session as the execution host.
- `dispatchSerial()` (programmatic) returns one failure result per phase
  carrying the same constant, so a host session can render the cause without
  duplicating the text.

Rejected alternative: make `serial` silently imply `--dry-run`. That hides the
capability gap, and a caller would treat a "successful" exit as executed work.

### 2.3 Exit codes

| Code | Meaning |
|------|---------|
| 0 | Success / dry run completed |
| 1 | A dispatched task failed |
| 2 | Invalid arguments (rejected `--pipeline`, missing value, etc.) |
| 3 | No host Agent executor in this process |

Codes are exported constants in both scripts so callers/tests do not encode
literals.

## 3. Documentation

- `scripts/dispatch.ts` help text: pipeline selection, executor warning, exit
  codes, examples.
- `scripts/dispatch-serial.ts` header + `--help`: the EXECUTION CONTRACT block.
- `scripts/README.md` / `scripts/SCRIPTS.md`: per-script purpose, usage and the
  pipeline/executor contract.

## 4. Tests

`tests/unit/dispatch-contract.test.ts` plus fixture
`tests/fixtures/dispatch/sample-pipeline.ts`:

- rejected `--pipeline /dev/null` names the value, the shape, the alternatives,
  exits 2, and runs no phase;
- missing value, traversal escape, missing file are each named and exit 2;
- `--no-pipeline`, `--pipeline -` and a valid fixture file proceed (exit 0 under
  `--dry-run`, fixture phase printed), including from a caller cwd outside the
  repository;
- non-dry serial exits 3 with the documented cause and never prints the generic
  `operator intervention required` text;
- `--help` states the contract; programmatic `dispatchSerial()` carries the
  named cause per phase.

## 5. Out of scope

The caller path that filed the ticket
(`services/assessment-service/src/orchestrator/dispatch-runner.ts`) lives in a
variant project and is not template-managed; it keeps its own mapping from the
now-distinct exit codes to its phase result.
