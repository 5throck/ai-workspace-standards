# Operator runbook

- Deploy: compose up.
- Credentials/rotation: edit docker/.env and restart.
- Backup: nightly snapshot, 90-day retention.
- Restore: load the snapshot into data/.
- Upgrade: migrate at boot.
- Incident/escalation: page the platform owner.
- Known limitations: single node.
