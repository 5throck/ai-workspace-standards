---
lang: ko
lang_reason: proper-noun
---

# co-price User Guide

> **Audience**: planners, finance strategists, and consultants using the platform.
> Korean version: [`user-guide_ko.md`](user-guide_ko.md)

**Supported platforms** (instruction surfaces, per the `platform_surfaces` registry): Claude Code (`CLAUDE.md`); Gemini and Gemini CLI (the legacy Google path); Antigravity (`GEMINI.md`); Codex (`CODEX.md`, `.codex/`); Hermes (`HERMES.md`, `.hermes/`).

**Hosts and providers**: **Orca** is a supported host harness — it launches any of these tools, reads their instruction files, and owns no instruction file, skill mirror, command mirror or hook file of its own (ADR-0114); tier-pinned launches go through `bun scripts/orca-dispatch.ts` and the `orca_routes` registry. **OpenCode** is also a host, not a surface: it has no `OPENCODE.md` or `.opencode/` instruction directory, reads the `AGENTS.md` SSOT, is configured by `opencode.json`, and Orca reaches it as the `opencode-deepseek` / `opencode-zai` routes. **DeepSeek** (the `dsh` / `dsh-account` routes) and **Z.AI** (the `opencode-zai` route and the `zcode` harness) are hosted model providers, not platforms of their own; the `zcode` and `hermes` routes are unpinnable and need `--allow-unpinned`. Workspace guide: `docs/guides/orca-platform-integration.md`.

## 1. Getting Access

1. Open `http://localhost:9981` and click **Register**.
2. Fill in your name, email, and password, then submit.
3. New accounts enter a **pending** state until an administrator approves them.
4. After approval, sign in from the **Login** page.

> Administrators manage accounts under `/admin` (approve, suspend, force
> password change). First-time admins receive a temporary password and are
> guided through a mandatory change at first login.

## 2. Core Concepts

| Concept | Meaning |
|---|---|
| **Company** | Top-level tenant. Owns projects. |
| **Project** | One simulation model: products, channels, costs, financial seeds. |
| **Channel** | A sales route (e.g., D2C, department store, open market) with a supply rate and mix ratio. |
| **Supply Price** | What your company receives per unit in that channel (MSRP × supply rate). |
| **BEP** | Break-even point — when cumulative operating profit turns positive. |
| **VDT** | Value Driver Tree — decomposition of profit drivers. |

## 3. Building a Simulation

1. Create or select a **Project**.
2. On the dashboard, configure tabs left-to-right:
   - **Sales** — product lifecycle years, channel policy, allocation
     (mix ratios must total 100%), pricing strategy, portfolio matrix.
   - **Costs** — labor plan (CEO/Leader/Member scaling rules), production
     cost (BOM-based), expenses (SG&A methods).
   - **Financial Seeds** — capital stock and opening balances.
3. Results recompute automatically for up to **60 months** across three
   statement tabs: **Income Statement**, **Balance Sheet**, **Cash Flow**
   (with waterfall visualizations).

All currency math uses high-precision arithmetic; quantities are whole
numbers; percentages accept 0–100% (growth/inflation may exceed 100%).

## 4. Analysis Tools

- **BEP Analysis tab** — break-even timing per year.
- **Value Driver Tree** — drill into revenue/cost drivers year by year.
- **Intelligence Matrix** — price positioning grid across
  product × channel × year with three view modes.

## 5. Localization & Currency

- Switch language/currency in **Settings** (16 locales incl. RTL Arabic).
- FX rates sync automatically every Monday (editable offline).

## 6. Exporting

Click **Export** to generate an Excel workbook of the active scenario
(statements, assumptions, and monthly detail). Korean business-plan
templates (제조/유통 v2.5) are available for standard deliverables.

## 7. Troubleshooting

| Symptom | Fix |
|---|---|
| Stuck on "pending" after register | Ask an admin to approve the account. |
| Mix ratio validation error | Channel mix ratios must sum to 100%. |
| Charts empty | Ensure at least one enabled channel has quantity targets. |
