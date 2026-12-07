# Operations runbook

- Deploy: build the playground and publish the static assets.
- Credentials/rotation: no runtime credentials (static app).
- Backup: none required (stateless).
- Restore: rebuild from the repository.
- Upgrade: bump the vite dependency and rebuild.
- Incident/escalation: open a ticket with the platform team.
- Known limitations: single-bundle app.
