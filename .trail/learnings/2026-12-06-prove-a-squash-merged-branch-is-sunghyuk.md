---
title: "Prove a squash-merged branch is redundant by tree identity, not by an unquoted pathspec"
author: SungHyuk
date: 2026-12-06
branch: pr/20261207-trail-zsh-pathspec
id: l-a352ca38
scope: repo
status: active
src: agent
---

## Decided
- Prove a branch is safe to delete after a squash merge by comparing trees: find a commit reachable from `origin/main` whose tree hash equals the branch tip's tree, or confirm every differing blob already exists in main's history. That is the evidence a delete decision rests on.
- Never trust `git diff --quiet origin/main <branch> -- $files` as that proof. An empty diff is only meaningful if the pathspec actually matched something.

## Tried and ruled out
- That diff command run with an unquoted `$files` in zsh. zsh does not word-split unquoted parameters, so the whole file list is passed as ONE pathspec that matches nothing, `git diff --quiet` finds no differences, and it exits 0 — a false "safe to delete" verdict.
- Observed live on 2026-12-06 while sweeping 16 merged branches: co-abap's branch differs from main in 14 files, yet the literal command returned 0.
- So the exit 0 told us nothing about the branch. It only told us the pathspec was unmatched, which is indistinguishable from "no changes" at that exit code.

## Watch out
- The same trap applies to any shell helper that forwards a file list via an unquoted variable. A short file list hides the bug; a long one splits into multiple pathspecs under bash and looks correct there, so the bug shows up only in zsh.
- Working alternatives: run the helper under bash, pipe the list through `xargs -0`, or compare trees directly with `git log --format=%T origin/main | grep -qx "$(git rev-parse <branch>^{tree})"`.

In the code:
- git CLI usage only; the affected helper was an ad-hoc proof command, not a tracked script.
- The branch sweep in question spanned Projects/co-* (e.g. Projects/co-abap).
