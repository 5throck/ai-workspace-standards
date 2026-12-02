# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| Latest  | ✅        |

## Reporting a Vulnerability

If you discover a security vulnerability in this project, **do not open a public GitHub issue**.

Instead, please report it privately via one of the following channels:

- **GitHub Security Advisory**: [Report a vulnerability](../../security/advisories/new) *(update this link to match your repo URL)*
- **Email**: Contact [project owner] directly via GitHub

Internal findings (not external reports) follow `docs/security.md` (ADR-0110): keep SEV1/SEV2 detail out of tracked tickets, issues, pull requests and commits.

### What to include

- A description of the vulnerability and its potential impact
- Steps to reproduce the issue
- Any suggested fixes or mitigations

### Response timeline

- **Acknowledgement**: within 48 hours
- **Initial assessment**: within 7 days
- **Patch release**: within 30 days for critical issues

We appreciate responsible disclosure and will credit reporters (unless anonymity is requested).

## Project Security Practices

For rules on tracked content, sanitization, credential handling, and pre-commit
scanning, see [docs/security.md](docs/security.md). For template-delivery and
project-specific change rules, see `AGENTS.md`.
