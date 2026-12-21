# Skill Graph Dashboard — User Guide

This guide is for operators and reviewers who read the workspace skill graph
through the dashboard.

## Opening the dashboard

- Local Docker access: `http://127.0.0.1:9041/`.
- Public access: `https://graph.bizknights.org/` (Cloudflare Access sign-in for
  the configured operator email).

## What you can do

- Browse the graph canvas (WebGL or fallback view) and the legend; drag to pan,
  scroll to zoom, and select a node to open its detail drawer.
- Search skills, agents and capabilities with the search box (bounded result
  pages up to 200 items).
- Inspect a node's neighborhood (depth up to 2, up to 500 edges) and evidence
  links to source files that pass the read-only source allowlist.
- Compare project projections and capability coverage across fleet projects;
  review topology relations (provides, declared consumers, consumes_domain,
  delegation routes) with explicit evidence or a labeled missing-checkout state.
- Review dated snapshots and changes between two dates, and switch theme/language
  from the UI settings.

## What is read-only

The dashboard never writes to the workspace or project checkouts. `POST /api/refresh`
only triggers an in-memory snapshot rebuild (rate-limited), and failed rebuilds keep
the last good snapshot. Source evidence reads are restricted to markdown/json/text
types inside the configured roots; symlinks that resolve to other types are refused.

## Limits and known behaviors

- The public endpoint is single-operator access through Cloudflare Access.
- A missing or corrupt project projection is shown as `missing-checkout`; no data
  is invented for that project.
- Very large graphs may fall back to the non-WebGL renderer.
- See `docs/operator-runbook.md` for service operations and incidents.
