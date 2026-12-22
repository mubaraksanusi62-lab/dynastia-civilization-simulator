Open Source License

DYNASTIA is an open-source project licensed under the "MIT License" (LICENSE).

You are free to use, copy, modify, distribute, and sell copies of the software, subject to the terms of the MIT License.
# DYNASTIA — Living AI Civilization Simulator

DYNASTIA is a playable grand-strategy civilization simulator where autonomous kingdoms develop living economies, evolve through demographic transitions, remember centuries of history, negotiate treaties, wage siege warfare, advance through historical ages, and respond to autonomous AI rulers — while you observe and intervene from **God Mode**.

> **Status & Licensing Notice:** This repository does not yet include a `LICENSE` file. All rights remain reserved by the repository owner until an open-source license is formally chosen and added.

## Screenshots

> *Screenshot placeholders — add PNG captures under `docs/screenshots/` before publishing.*

| World Map & Realm Inspector | Living Economy Dashboard |
| --- | --- |
| `![World Map](docs/screenshots/world-map.png)` | `![Living Economy](docs/screenshots/economy.png)` |

| Population & Demographics | Historical Memory & AI Council |
| --- | --- |
| `![Demographics](docs/screenshots/demographics.png)` | `![Historical Memory](docs/screenshots/memory.png)` |

## Major Features

- **Autonomous Living World**: Procedural deterministic world generation (`SeededRNG`) with customizable map size, climate, terrain, resources, kingdom count (2–16), starting era, and per-kingdom AI providers.
- **Living Economy Engine**: Double-entry treasury accounting, currencies (metallic & fiat), banking and sovereign debt/defaults, households, labor markets, commodity supply/demand, trade routes, taxation, inflation, construction projects, and genuine economic collapse & recovery.
- **Demographic Simulation Engine**: Six Markov-aged cohorts (`0–4` through `65+`), demographic transition fertility, emergent life expectancy, infant/maternal mortality, urbanization, province-level urban/rural splits, internal/voluntary/refugee/return migration, war casualties, missing-generation scars, and deterministic civic policies.
- **Dynastic Memory Engine**: National, diplomatic, dynastic, and cultural memory layers tracking wars, betrayals, treaties, famines, annexations, and succession across centuries. Memories survive saves, reloads, and kingdom collapse, and inform AI strategic recall.
- **Diplomacy, Warfare & Politics**: Bilateral relations, alliances, trade pacts, rivalries, rebellions, secessions, siege warfare, granular military units, logistics, readiness, 16+ government systems, and institutional checks.
- **Technology & Public Health**: 34 sub-eras, 20 research disciplines with education-driven diffusion, 13 medical stages, sanitation, and infectious outbreak modeling.
- **AI Council & Multi-Provider Failover**: Per-kingdom autonomous rulers powered by **OpenRouter**, **NVIDIA NIM**, **Grok (xAI)**, or **GLM-5 (Z.ai)**, backed by rate limiting, circuit breakers, response caching, and automatic fallback to a deterministic local heuristic strategy engine.
- **God Mode & World Chronicle**: Bless or curse realms, grant gold/food, spark wars or broker peace, unleash disasters, redraw borders, edit dynasties, create/destroy kingdoms, and inspect the live historical chronicle.
- **Offline-Ready PWA & Saves**: Automatic browser `localStorage` autosaves plus optional Google Sign-In and partitioned **Cloud Firestore** saves protected by `firestore.rules`.

## Technology Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite 8, `vite-plugin-pwa`, custom SVG cartography & heraldry
- **Simulation Engine**: Pure, deterministic TypeScript modules under `src/engine/` tested with Node's built-in `node:test` runner via `tsx`
- **Backend Server**: Express 4 (`server.ts`) hosting Vite middleware in development, static `dist/` in production, and server-side AI proxy routes (`/api/*`)
- **Cloud Persistence (Optional)**: Firebase Authentication (Google Sign-In) and Cloud Firestore with strict ownership-enforced `firestore.rules`

## Project Structure

```text
├── server.ts                  # Express server, security headers, rate limiting, /api/* routes
├── src/
│   ├── components/            # React views (Map, Economy, Demographics, Diplomacy, Military, etc.)
│   ├── engine/                # Pure TypeScript simulation engines & *.test.ts suites
│   ├── hooks/                 # Online status & PWA install hooks
│   ├── server/aiGateway.ts    # Server-only AI provider registry, caching & circuit breakers
│   └── services/              # AI client, Firebase bootstrap & local/cloud world persistence
├── public/                    # Static icons & PWA assets
├── firestore.rules            # Firestore security rules (owner-isolated, default-deny)
├── security_spec.md           # Firestore data invariants & adversarial test matrix
├── firebase-applet-config.json# Public Firebase Web client identifiers (no private secrets)
└── .env.example               # Template for server-side environment variables
```

## Installation & Local Development

### Prerequisites

- **Node.js** `>= 22` (required for native TypeScript stripping in `npm start` and `node:test`)
- **Bun** `>= 1.2` (recommended, matches `bun.lock`) or **npm** `>= 10`

### Setup

1. Clone the repository and install dependencies:
   ```bash
   bun install
   # or: npm install
   ```

2. Create your local environment file from the template:
   ```bash
   cp .env.example .env
   ```
   All AI provider keys are optional. You can run DYNASTIA immediately with zero API keys using the built-in local strategy engine.

3. Start the full-stack development server (Express + Vite on port `3000`):
   ```bash
   npm run dev
   ```

4. Open `http://localhost:3000` in your browser.

## Environment Variables

Configure these in `.env` (for local dev) or your hosting provider's secrets manager (never commit `.env`):

| Variable | Required | Description |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | Optional | Server-side key for OpenRouter models (e.g., Qwen, DeepSeek, Llama, Claude). |
| `NVIDIA_API_KEY` | Optional | Server-side key for NVIDIA NIM (`integrate.api.nvidia.com`). |
| `XAI_API_KEY` | Optional | Server-side key for xAI Grok (`api.x.ai`). |
| `ZAI_API_KEY` | Optional | Server-side key for Z.ai GLM-5 (`api.z.ai`). |
| `APP_URL` | Optional | Public base URL where the app is hosted (default `http://localhost:3000`). |
| `PORT` | Optional | HTTP server listen port (default `3000`). |
| `NODE_ENV` | Optional | Set to `production` to serve built `dist/` assets instead of Vite dev middleware. |
| `TRUST_PROXY` | Optional | Trusted reverse-proxy hop count for rate limiting (default `1`, or `true` on managed PaaS). |
| `DISABLE_HMR` | Optional | Set to `true` to disable Vite HMR and file watching. |

All AI provider keys are read **exclusively on the server** (`src/server/aiGateway.ts`) and are never bundled into or exposed to the browser.

### AI Provider Fallback Behaviour

For each AI ruler decision, DYNASTIA follows a resilient failover chain:

1. **Primary Provider & Model** configured for that kingdom (OpenRouter, NVIDIA NIM, Grok, or GLM-5).
2. **Secondary Failover Provider** configured in **Settings & API** or on the kingdom.
3. **Local Heuristic Strategy Engine** (`dynastia-heuristic-v1`) — deterministic, offline-ready strategic AI that ensures kingdoms never freeze when APIs are unconfigured, rate-limited, or offline.
4. **Last-Valid-Policy Continuity** if a transient validation error occurs.

Provider outages automatically open a temporary circuit breaker (30–60s) and errors redact `Bearer` tokens and key patterns before returning to the UI.

## Firebase Configuration & Cloud Saves

DYNASTIA works offline out of the box using browser `localStorage` autosaves. Optional Google Sign-In and Cloud Firestore saves are configured via `firebase-applet-config.json`.

- **Public vs. Private:** Firebase Web configuration fields (`apiKey`, `authDomain`, `projectId`, `appId`, `messagingSenderId`, `storageBucket`, `firestoreDatabaseId`, `oAuthClientId`) are public client identifiers designed to be shipped to browsers — **not** server secrets or service-account credentials. Actual data access is enforced by `firestore.rules` (default-deny, verified email required, strict `ownerId` isolation).
- **Self-Hosting on Your Own Firebase Project:** Replace `firebase-applet-config.json` with your own Firebase Web App config, enable Google Auth and Firestore, and deploy `firestore.rules`. Restrict your Firebase Web API key by HTTP referrer in Google Cloud Console and add your hosting domain under Firebase Authentication → Authorized Domains.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite development server on port `3000`. |
| `npm run build` | Build the production frontend and PWA bundle into `dist/`. |
| `npm start` | Run the server (`node server.ts`); pair with `NODE_ENV=production` to serve `dist/`. |
| `npm run lint` | Run TypeScript type checking (`tsc --noEmit`). |
| `npm run check:rules` | Lint `firestore.rules` using `@firebase/eslint-plugin-security-rules`. |
| `npm test` | Run all simulation, economy, evolution, stress, and demographic unit tests. |
| `npm run check` | Run lint, Firestore rules check, unit tests, and production build. |
| `npm run clean` | Remove generated `dist/`, `dev-dist/`, and `server.js` artifacts. |

## Production Deployment

1. Build the static frontend bundle:
   ```bash
   npm run build
   ```
2. Start the production server on Node.js 22+ with any optional AI provider keys set in the runtime environment:
   ```bash
   NODE_ENV=production PORT=3000 node server.ts
   ```
3. Verify server health:
   ```bash
   curl http://localhost:3000/api/health
   ```
4. If deploying behind a reverse proxy (nginx, Caddy, Cloud Run, Fly.io, etc.), set `TRUST_PROXY` appropriately (default `1` hop) and `APP_URL` to your public HTTPS URL.

## Contributing & Security

- Please read [CONTRIBUTING.md](CONTRIBUTING.md) for setup, coding guidelines, testing requirements, and pull request conventions.
- Please read [SECURITY.md](SECURITY.md) before reporting vulnerabilities. **Never include API keys, tokens, or personal credentials in issues or pull requests.**
- Firestore security invariants are documented in [security_spec.md](security_spec.md).

## License

**Pending owner decision.** No `LICENSE` file has been selected or included yet. If you plan to fork, redistribute, or contribute code, please wait for the repository owner to publish an official license.
