#!/usr/bin/env bun
// @version 1.0.0
// Scan each changed blob on both sides of every commit edge using the base's
// full-scan policy. Never print scanner output, even when the scanner fails.
// Usage: bun scripts/scan-merge-history.ts --repo <path> --base <commit> --head <commit>
// Exit 0: clean; 1: finding, forbidden path, or any operational failure.
// Dependencies: Git with rev-parse --end-of-options, Gitleaks 8.30.0 or newer,
// and the repository's tracked .github/gitleaks-full.toml at the base commit.
// Denied basenames include .env and .env.*, .npmrc, .git-credentials, credential and client
// secret names, service-account names, SSH id_* keys, and key/certificate bundles.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const argv = process.argv.slice(2);
function flag(name: string): string {
  const at = argv.indexOf(`--${name}`);
  if (at < 0 || !argv[at + 1] || argv[at + 1].startsWith("--")) throw new Error(`missing --${name}`);
  return argv[at + 1];
}
function run(program: string, args: string[], cwd: string): Buffer {
  const out = spawnSync(program, args, { cwd, maxBuffer: 128 * 1024 * 1024 });
  if (out.error || out.status !== 0) throw new Error(`${program} failed (status ${String(out.status)})`);
  return out.stdout;
}
function git(repo: string, ...args: string[]): Buffer {
  return run("git", ["--literal-pathspecs", ...args], repo);
}
function lines(buf: Buffer): string[] {
  return buf.toString("utf8").trim().split("\n").filter(Boolean);
}
function safePath(raw: Buffer): string {
  const path = raw.toString("utf8");
  if (
    !Buffer.from(path).equals(raw) ||
    /[\x00-\x1f\x7f]/.test(path) ||
    path.startsWith("/") ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  )
    throw new Error("unsupported path in history");
  const name = path.split("/").pop()!.toLowerCase();
  if (
    /^\.env(?:\..*)?$/.test(name) ||
    name === ".npmrc" ||
    name === ".git-credentials" ||
    /^(?:credentials?|client[_-]?secret)(?:\..*)?$/.test(name) ||
    /^service[_-]?account(?:[._-].*)?$/.test(name) ||
    /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\..*)?$/.test(name) ||
    /\.(?:pem|p12|pfx|key)$/.test(name)
  )
    throw new Error(`forbidden credential path: ${path}`);
  return path;
}

export function scanMergeHistory(repoPath: string, baseRef: string, headRef: string, scanner = run): void {
  const repo = resolve(repoPath);
  const base = git(repo, "rev-parse", "--verify", "--end-of-options", `${baseRef}^{commit}`).toString().trim();
  const head = git(repo, "rev-parse", "--verify", "--end-of-options", `${headRef}^{commit}`).toString().trim();
  git(repo, "merge-base", "--is-ancestor", base, head);
  const version = scanner("gitleaks", ["version"], repo)
    .toString()
    .trim()
    .match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  if (!version || Number(version[1]) < 8 || (Number(version[1]) === 8 && Number(version[2]) < 30)) {
    throw new Error("gitleaks 8.30.0 or newer is required for full-config allowlists");
  }
  const commits = lines(git(repo, "rev-list", "--reverse", `${base}..${head}`));
  const tmp = mkdtempSync(join(tmpdir(), "merge-history-scan-"));
  try {
    const config = join(tmp, "gitleaks-full.toml");
    // A candidate cannot weaken the rules that judge itself.
    writeFileSync(config, git(repo, "show", `${base}:.github/gitleaks-full.toml`));
    const tree = join(tmp, "export");
    mkdirSync(tree);
    const seen = new Set<string>();
    for (const commit of commits) {
      const parents = lines(git(repo, "rev-list", "--parents", "-n", "1", commit))[0]
        .split(" ")
        .slice(1);
      if (!parents.length) throw new Error("unexpected root commit in range");
      for (const parent of parents) {
        const raw = git(repo, "diff", "--name-only", "-z", "--no-renames", parent, commit, "--");
        const parts = raw.toString("binary").split("\0").filter(Boolean);
        for (const part of parts) {
          const path = safePath(Buffer.from(part, "binary"));
          for (const rev of [parent, commit]) {
            const entry = git(repo, "ls-tree", "-z", rev, "--", path);
            if (!entry.length) continue;
            const tab = entry.indexOf(9);
            const metadata = entry.subarray(0, tab).toString("ascii").split(" ");
            if (tab < 0 || metadata.length !== 3 || metadata[1] !== "blob" || !/^100(644|755)$/.test(metadata[0])) {
              throw new Error(`unsupported Git object: ${path}`);
            }
            if (!entry.subarray(tab + 1).equals(Buffer.from(`${path}\0`)))
              throw new Error(`ambiguous Git object: ${path}`);
            const key = `${metadata[2]}:${path}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const file = join(tree, path);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, git(repo, "cat-file", "blob", metadata[2]));
            // Always redact; scanner output is discarded, not copied into logs.
            scanner("gitleaks", ["detect", "--no-git", "--config", config, "--redact", "--source", tree], repo);
            rmSync(file);
          }
        }
      }
    }
    console.log(`merge history scan clean: ${commits.length} commits, ${seen.size} path/blob pairs`);
  } finally {
    if (existsSync(tmp)) rmSync(tmp, { recursive: true, force: true });
  }
}
if (import.meta.main) {
  try {
    scanMergeHistory(flag("repo"), flag("base"), flag("head"));
  } catch (error) {
    console.error(`merge history scan FAILED: ${error instanceof Error ? error.message : "unknown error"}`);
    process.exitCode = 1;
  }
}
