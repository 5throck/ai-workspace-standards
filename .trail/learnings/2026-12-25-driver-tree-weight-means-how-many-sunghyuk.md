---
title: "Driver-tree weight means how many times as fast a driver moved as the one above it, using relative change on both sides"
author: SungHyuk
date: 2026-12-25
branch: fix/co-consult-driver-weight-units
id: l-634f0ea1
scope: repo
status: active
src: agent
touches:
  - templates/co-consult/python/driver_tree.py
---

## Decided
The weight divides the child's relative % change by the parent's relative % change, for every node type. The displayed change of a ratio node stays in percentage points. The user chose this as the smallest fix that makes both sides of the division use the same unit.

## Tried and ruled out
- A true contribution split (share of the parent's change): the most accurate meaning, but it needs a formula per node and a design first.
- Removing the weight from the output: the user preferred to keep it with a consistent meaning.

## Watch out
It is not a share, so sibling weights need not add up to 1.

In the code: `attach_changes_and_weights` and `compute_weight` in `templates/co-consult/python/driver_tree.py`.
