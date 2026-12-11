# Merge gate battery checkout integrity

## Problem

Billing-wall compensation previously ran the local battery in the supplied project directory without verifying that the checkout represented the PR head. A passing battery therefore could describe an unrelated branch.

## Decision

Before the battery, require the supplied path to be a Git worktree root, require its full HEAD object ID to equal the PR head SHA, require a tracked regular battery script, and require tracked and untracked files to be clean, and reject index flags that can hide tracked changes. Repeat the checks after the battery and after other local compensation checks. Git determines root membership from `--show-prefix` instead of comparing path strings, which may differ for Windows short and long aliases. All Git probes clear repository-redirecting environment variables. Missing or malformed information fails closed. A live GitHub query rechecks the PR head after compensation; merge callers must use `gh pr merge --match-head-commit <headSha>` to guard the remaining race. Fixture mode does not bypass checkout verification. Green CI decisions are unchanged.

Ignored files and installed dependencies are not attested by Git status. Operators must use a fresh isolated checkout with dependencies installed from the PR lockfile, and results remain labelled unverified.

## Verification

Exercise real temporary Git repositories for matching and mismatched commits, dirty tracked and untracked files, inherited Git variables, and changes during battery execution. Exercise existing CLI fixture, billing-wall and green paths. Publish the L0 script to L1 through the standard lifecycle and verify consumers.
