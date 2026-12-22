# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in DYNASTIA, **do not open a public GitHub issue, discussion, or pull request** describing it.

Use GitHub's **Private vulnerability reporting** feature from the repository's Security tab if it is enabled. If that option is unavailable, contact the repository owner privately through their GitHub profile and ask for a secure reporting channel before sharing technical details. Do not publish exploit details or credentials.

When reporting, please include:
- A clear description of the issue and potential impact.
- Steps to reproduce using synthetic or local test data only.
- Affected files, routes, or Firestore rules paths, if known.

## Do Not Publish Credentials or Sensitive Data

Contributors and reporters must **never** include any of the following in GitHub issues, discussions, pull requests, screenshots, or commit messages:

- API keys (`OPENROUTER_API_KEY`, `NVIDIA_API_KEY`, `XAI_API_KEY`, `ZAI_API_KEY`, or any other provider key)
- `.env` files or server secret exports
- Firebase service-account JSON files, Admin SDK keys, or OAuth client secrets
- User tokens or private saved-world exports containing personal data

If a secret is accidentally committed to Git history, **rotate or revoke it immediately** at the provider before cleaning history.

## Security Architecture & Scope

Key security boundaries in DYNASTIA:

- **Server-Side AI Gateway (`server.ts`, `src/server/aiGateway.ts`):** Third-party AI API keys are read from server environment variables (`process.env`) and are not intended to be sent to the browser. Routes enforce provider allowlists, model identifier validation, JSON payload size limits (`256kb`), per-IP rate limiting, and upstream error redaction.
- **Public Firebase Web Config (`firebase-applet-config.json`):** Contains browser-side Firebase configuration identifiers, not service-account credentials. Access control is enforced by `firestore.rules` (default-deny and owner isolation). See `security_spec.md` for invariants. Firebase API-key restrictions and authorized domains must be configured by each project owner.
- **Local Browser Storage:** Used for offline gameplay saves (`localStorage` / `sessionStorage`). Do not store API keys or authentication secrets there.
- **Out of Scope:** Third-party AI provider outages, client-side modification of a player's own local browser saves, or abuse requiring an attacker to already possess server environment variables.
