# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in DYNASTIA, **please do not open a public GitHub issue or pull request** describing the exploit.

Instead, report it privately using one of the following channels once enabled by the repository owner:

1. **GitHub Private Vulnerability Reporting** (Repository **Security** tab → *Report a vulnerability*), or
2. **Owner Security Contact:** *`<ADD_SECURITY_CONTACT_EMAIL>` (placeholder — to be configured by the repository owner before public launch).*

When reporting, please include:
- A clear description of the issue and potential impact.
- Steps to reproduce (using synthetic or local test data only).
- Affected files, routes, or Firestore rules paths, if known.

## Do Not Publish Credentials or Sensitive Data

Contributors and reporters must **never** include any of the following in GitHub issues, discussions, pull requests, screenshots, or commit messages:

- API keys (`OPENROUTER_API_KEY`, `NVIDIA_API_KEY`, `XAI_API_KEY`, `ZAI_API_KEY`, or any other provider key)
- `.env` files or server secret exports
- Firebase service-account JSON files, Admin SDK keys, or OAuth client secrets
- Personal email addresses, user tokens, or private saved-world exports containing personal data

If a secret is accidentally committed to Git history, **rotate/revoke the key immediately** at the provider before cleaning history.

## Security Architecture & Scope

Key security boundaries in DYNASTIA:

- **Server-Side AI Gateway (`server.ts`, `src/server/aiGateway.ts`)**: All third-party AI API keys are read strictly from server environment variables (`process.env`) and are never sent to the browser. Routes enforce provider allowlists, model identifier validation, JSON payload size limits (`256kb`), per-IP rate limiting, and upstream error redaction.
- **Public Firebase Web Config (`firebase-applet-config.json`)**: Contains only public browser-side Firebase identifiers — not service-account keys or client secrets. Access control is enforced server-side by `firestore.rules` (default-deny, verified email required, strict `ownerId` isolation). See `security_spec.md` for invariants.
- **Local Browser Storage**: Used only for offline gameplay saves (`localStorage` / `sessionStorage`). Never stores API keys or authentication secrets.
- **Out of Scope**: Third-party AI provider outages, client-side modification of a player's own local browser saves, or theoretical abuse requiring an attacker to already possess server environment variables.
