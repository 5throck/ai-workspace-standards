#!/usr/bin/env bun
// @version 1.0.0
// flock.ts — kernel-managed exclusive file lock via bun:ffi (spec
// docs/designs/2026-11-29-ticket-lock-semaphore-v2-design.md §3-A, ticket
// T-20261129-021, DEC-20261129-005). The ticket-store's mkdir semaphore has a
// documented residual: its 30s mtime stale-takeover breaks mutual exclusion
// mid-flight for any holder inside a >30s synchronous operation. flock(2)
// removes the class entirely — the kernel holds the lock until the fd closes,
// so a crashed holder's lock is released BY THE KERNEL (verified two-process
// probe on Bun 1.4.5 darwin arm64, re-run for this landing: hold → contender
// LOCK_EX|LOCK_NB → rc=-1; kill -9 holder → contender rc=0) and no takeover
// heuristic exists anywhere on the flock path.
//
// Bun 1.4.5 has NO first-class lock surface (Bun.fileLock/Bun.flock undefined;
// FileSink exposes no lock method — design §2 probe 1), so libc flock(2) is
// dlopen'd through bun:ffi: libc.dylib on darwin, libc.so.6 on Linux. Windows
// has no flock — callers treat a load failure as the documented fallback
// trigger (the mkdir semaphore stays the fallback path, design §3-A).
//
// Death safety is a KERNEL property, not a convention: no owner-token check,
// no mtime check, no rename dance. The `.ticket-lock.owner` JSON the store
// writes alongside is observability-only (inspectTicketLocks) — it never gates
// exclusion (design §3-A flock mode).
//
// NOT re-entrant (unchanged contract): flock is granted per open-file-
// description — a nested acquisition opens a NEW fd and blocks on itself.
//
// @l2-propagate: false

import { dlopen, FFIType, toArrayBuffer } from "bun:ffi";
import { closeSync, constants, openSync } from "node:fs";

/** flock(2) operation constants — Linux and macOS share these values. */
const LOCK_EX = 2;
const LOCK_NB = 4;

/** errno values a non-blocking flock returns when the lock is held elsewhere:
 * EWOULDBLOCK(EAGAIN)=11 (Linux), 35 (Darwin), and EACCES=13 (some BSD
 * kernels per flock(2)'s LOCK_NB wording). Any other errno is an unexpected
 * failure — thrown, never silently treated as "held". */
const WOULD_BLOCK_ERRNOS = new Set([11, 13, 35]);

const DARWIN = process.platform === "darwin";

interface FlockLib {
  /** -1 on failure (errno set), 0 on success. */
  flock(fd: number, op: number): number;
  /** Thread-local errno pointer: int* (__error on darwin) / int*
   * (__errno_location on glibc Linux). */
  errnoPtr(): number;
}

/** The lazily-dlopen'd libc; undefined = not yet attempted, null = load
 * failed (process-sticky — retried never). */
let lib: FlockLib | null | undefined;

/** Resolves libc flock + errno accessor once per process. Returns null on ANY
 * load failure (no libc under the expected name, dlopen rejection) — the
 * caller (ticket-store) flips its mode resolution to the mkdir fallback for
 * the whole process (design §3-A: "any load failure flips a process-sticky
 * mode"). */
function loadFlock(): FlockLib | null {
  if (lib !== undefined) return lib;
  try {
    const libName = DARWIN ? "libc.dylib" : "libc.so.6";
    const symbols = DARWIN
      ? {
          flock: { args: [FFIType.int, FFIType.int], returns: FFIType.int },
          __error: { args: [], returns: FFIType.ptr },
        }
      : {
          flock: { args: [FFIType.int, FFIType.int], returns: FFIType.int },
          __errno_location: { args: [], returns: FFIType.ptr },
        };
    // The darwin/Linux symbol-shape union erases to `never` under the generic
    // dlopen signature — view the module through the minimal surface used here.
    const loaded = dlopen(libName, symbols as never) as unknown as {
      symbols: { flock: unknown; __error?: unknown; __errno_location?: unknown };
    };
    const errnoSym = DARWIN ? loaded.symbols.__error : loaded.symbols.__errno_location;
    lib = {
      flock: (fd: number, op: number) =>
        (loaded.symbols.flock as unknown as (fd: number, op: number) => number)(fd, op),
      errnoPtr: () => (errnoSym as unknown as () => number)(),
    };
  } catch {
    lib = null;
  }
  return lib;
}

/** Reads the C errno through the thread-local pointer (little-endian int32 —
 * the only layouts darwin-arm64/x86_64 and glibc Linux use). Returns 0 when
 * the pointer is unavailable so the caller's errno==0 arm behaves like an
 * unexpected-failure report rather than a false "held". */
function readErrno(): number {
  if (lib === null || lib === undefined) return 0;
  const p = lib.errnoPtr();
  if (!p) return 0;
  const view = new DataView(toArrayBuffer(p as never, 0, 4));
  return view.getInt32(0, true);
}

/** True when this process can use kernel flock (FFI load succeeded and the
 * platform is not Windows — Windows has no flock and its libc name would not
 * load anyway, but the explicit check keeps the fallback reasoning readable). */
export function flockAvailable(): boolean {
  if (process.platform === "win32") return false;
  return loadFlock() !== null;
}

/** Attempts a non-blocking exclusive flock on `path` (created O_RDWR|O_CREAT
 * when absent). Returns the held fd on success; null when the lock is
 * currently held elsewhere (EWOULDBLOCK/EAGAIN/EACCES). Throws on any other
 * failure — callers fail closed; they never silently fall back mid-operation
 * (the mkdir fallback applies only at MODE RESOLUTION time, not per-attempt). */
export function tryLockExclusive(path: string): number | null {
  const loaded = loadFlock();
  if (loaded === null) {
    throw new Error("[flock] kernel flock unavailable in this process (FFI load failed)");
  }
  const fd = openSync(path, constants.O_RDWR | constants.O_CREAT, 0o644);
  const rc = loaded.flock(fd, LOCK_EX | LOCK_NB);
  if (rc === 0) return fd;
  closeSync(fd);
  const errno = readErrno();
  if (errno === 0 || WOULD_BLOCK_ERRNOS.has(errno)) return null;
  throw new Error(`[flock] flock(${path}) failed with errno ${errno}`);
}

/** Releases a lock acquired by tryLockExclusive: closes the fd — the kernel
 * drops the flock when the last fd referencing the open file description
 * closes. NOT re-entrant semantics follow from the same property (a nested
 * acquisition opens a new fd and blocks on itself). */
export function unlockExclusive(fd: number): void {
  closeSync(fd);
}
