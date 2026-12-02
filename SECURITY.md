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

We have shifted to a 644/755 model, meaning templates are fully writable on the filesystem. The Single Source of Truth (SSOT) architecture is now enforced primarily via Git `pre-commit` hooks that block direct changes to `templates/` instead of filesystem-level read-only locks. The only authorized mechanism to modify these files is through the `bun scripts/propagate-to-templates.ts` lifecycle script (`publish-to-template.ts` was deprecated in v1.8.0 and has been removed). 

Note that for scripts, Windows executable bits are maintained entirely via the Git Index (`+x`) rather than through Windows attributes.
