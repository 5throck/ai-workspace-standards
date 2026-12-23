# Template security hardening

## Goal

Make the shipped templates enforce the protections they already declare. Each rule fails closed.

## Changes

| Area | Rule |
|------|------|
| External dependency install | A downloaded file needs a matching sha256; an installed package needs a matching sha512 integrity; a tag that no longer resolves to the recorded commit is refused and the record is not overwritten |
| Source conversion deny list | Local settings files and key stores are never copied out of a source project |
| Deck tools | Local servers bind to the loopback address and serve only regular files inside their root; the browser sandbox is on unless a flag turns it off; font archives are verified or explicitly accepted |
| Agent client settings | Every delivered Gemini settings file keeps the approval-mode lock; only named local MCP servers are pre-approved; remote third-party servers are opt-in with a data notice |
| Shipped declarations | No MCP entry points at a file or host the template does not ship |
| Ignore rules | External-dependency config files are ignored |

## Decisions

- A seed pin move uses the seed's commit and checksum, only for the same repository and release.
- A pin move is told apart from a reinstall by the pin recorded in the project manifest, so the old pin's commit does not block a new tag.
- The package checksum covers the named package only, not its transitive dependencies.
- The vendor-generated `.trail/hook.cjs` is not patched here.

## Not covered

- Moving a download dependency to a newer upstream release that no seed pins: it is held until its checksum is recorded.
- Removing previously delivered settings or MCP entries from existing projects: the settings merge keeps project-only keys.
- Pinning font archive hashes.

## Verification

Unit tests for each refusal path, the settings parity test, the platform parity gate and the template validator.
