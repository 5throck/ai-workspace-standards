---
title: "An upgrade run inside a linked worktree takes the project name from the main checkout folder, not the repository name"
author: SungHyuk
date: 2026-12-25
branch: fix/upgrade-project-name-and-registry
id: l-abd99b8c
scope: repo
status: active
src: agent
touches:
  - scripts/upgrade-project.ts
---

## Decided
The upgrade names a project after its main checkout folder when the target is a linked worktree, and after the target folder otherwise. A worktree folder name is arbitrary, and using it rewrote project titles. The user chose the folder name as the source.

## Tried and ruled out
- The origin repository name: it would also cover a separate clone in a renamed folder, but it retitles any project whose repository name differs from its folder.

## Watch out
A separate clone in a renamed folder still takes that folder's name.

In the code: `resolveProjectName` in `scripts/upgrade-project.ts`.
