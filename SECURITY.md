# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| Latest  | Yes     |

## Reporting a Vulnerability

If you discover a security vulnerability in this project, **do not open a public GitHub issue**.

Instead, please report it privately via one of the following channels:

- **GitHub Security Advisory**: [Report a vulnerability](https://github.com/5throck/ai-workspace-standards/security/advisories/new) *(preferred)*
- **Email**: Contact [@5throck](https://github.com/5throck) directly via GitHub

### Internal findings

Maintainers and agents must not put SEV1/SEV2 details or security-sensitive content into tracked tickets, issues, pull requests, or commits. Use the private channels and generic-envelope rules in [§9.10](docs/constitution/09-operations-workflow.md#910-security-sensitive-ticket-content).

### What to include

- A description of the vulnerability and its potential impact
- Steps to reproduce the issue
- Any suggested fixes or mitigations

### Response timeline

- **Acknowledgement**: within 48 hours
- **Initial assessment**: within 7 days
- **Patch release**: within 30 days for critical issues

We appreciate responsible disclosure and will credit reporters (unless anonymity is requested).

## Template Enforcement Strategy

Template delivery and enforcement mechanics (644/755 model, `propagate-to-templates.ts` as the only authorized path, script executable bits kept in the Git index) are documented in [docs/constitution/06.5-script-lifecycle.md](docs/constitution/06.5-script-lifecycle.md). Tracked-content and secrets handling for projects lives in [templates/common/docs/_common/security.md](templates/common/docs/_common/security.md).
