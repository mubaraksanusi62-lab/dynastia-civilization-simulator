# DYNASTIA — Living AI Civilization Simulator

An open-source, AI-driven grand-strategy civilization simulator.

DYNASTIA is a playable civilization simulator where autonomous kingdoms develop living economies, evolve through demographic transitions, remember centuries of history, negotiate treaties, wage siege warfare, advance through historical ages, and respond to autonomous AI rulers — while you observe and intervene through God Mode.

## Open Source License

DYNASTIA is licensed under the [MIT License](LICENSE).

You are free to use, copy, modify, merge, publish, distribute, sublicense, and sell copies of the software, subject to the conditions of the MIT License.

## Project Status

DYNASTIA is an actively developed open-source project. Contributions, improvements, bug reports, and ideas are welcome.

## Screenshots

Screenshots will be added under `docs/screenshots/`.

| World Map & Realm Inspector | Living Economy Dashboard |
| --- | --- |
| `docs/screenshots/world-map.png` | `docs/screenshots/economy.png` |

| Population & Demographics | Historical Memory & AI Council |
| --- | --- |
| `docs/screenshots/demographics.png` | `docs/screenshots/memory.png` |

## Major Features

- **Autonomous Living World:** Procedural deterministic world generation using `SeededRNG`, with customizable map size, climate, terrain, resources, kingdom count (2–16), starting era, and per-kingdom AI providers.
- **Living Economy Engine:** Double-entry treasury accounting, metallic and fiat currencies, banking, sovereign debt and defaults, households, labor markets, commodity supply and demand, trade routes, taxation, inflation, construction projects, and economic collapse and recovery.
- **Demographic Simulation Engine:** Six Markov-aged cohorts (`0–4` through `65+`), demographic transition fertility, emergent life expectancy, infant and maternal mortality, urbanization, province-level urban/rural splits, internal and refugee migration, war casualties, missing-generation scars, and civic policies.
- **Dynastic Memory Engine:** National, diplomatic, dynastic, and cultural memory layers tracking wars, betrayals, treaties, famines, annexations, and succession across centuries. Memories survive saves, reloads, and kingdom collapse, informing AI strategic decisions.
- **Diplomacy, Warfare & Politics:** Bilateral relations, alliances, trade pacts, rivalries, rebellions, secessions, siege warfare, granular military units, logistics, readiness, 16+ government systems, and institutional checks.
- **Technology & Public Health:** 34 sub-eras, 20 research disciplines with education-driven diffusion, 13 medical stages, sanitation, and infectious outbreak modeling.
- **AI Council & Multi-Provider Failover:** Per-kingdom autonomous rulers powered by OpenRouter, NVIDIA NIM, Grok (xAI), or GLM-5 (Z.ai), with rate limiting, circuit breakers, response caching, and automatic fallback to a deterministic local heuristic strategy engine.
- **God Mode & World Chronicle:** Bless or curse realms, grant gold and food, spark wars or broker peace, unleash disasters, redraw borders, edit dynasties, create or destroy kingdoms, and inspect the historical chronicle.
- **Offline-Ready PWA & Saves:** Browser `localStorage` autosaves plus optional Google Sign-In and partitioned Cloud Firestore saves protected by `firestore.rules`.

## Technology Stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Vite 8, `vite-plugin-pwa`, custom SVG cartography and heraldry.
- **Simulation Engine:** Pure, deterministic TypeScript modules under `src/engine/`, tested with Node's built-in `node:test` runner via `tsx`.
- **Backend Server:** Express 4 (`server.ts`) hosting Vite middleware in development and static `dist/` assets in production, with server-side AI proxy routes.
- **Cloud Persistence (Optional):** Firebase Authentication (Google Sign-In) and Cloud Firestore with ownership-enforced security rules.

## Project Structure

```text
├── server.ts
├── src/
│   ├── components/       # React views and interfaces
│   ├── engine/           # Simulation engines and tests
│   ├── hooks/            # Online status and PWA hooks
│   ├── server/           # Server-side AI gateway
│   └── services/         # AI, Firebase and persistence services
├── public/               # Static icons and PWA assets
├── firestore.rules       # Firestore security rules
├── security_spec.md      # Firestore security documentation
├── firebase-applet-config.json
└── .env.example          # Environment variable template
```

## Installation & Local Development

### Prerequisites

- Node.js 22 or later.
- Bun 1.2 or later (recommended), or npm 10 or later.

### Setup

Clone the repository and install dependencies:

```bash
git clone https://github.com/mubaraksanusi62-lab/dynastia-civilization-simulator.git
cd dynastia-civilization-simulator
bun install
```

Alternatively, use npm:

```bash
npm install
```

Create your local environment file:

```bash
cp .env.example .env
```

All AI provider keys are optional. DYNASTIA can run without API keys using its built-in local strategy engine.

Start the development server:

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Environment Variables

Configure these in `.env` for local development or in your hosting provider's secrets manager. Never commit `.env`.

| Variable | Required | Description |
| --- | --- | --- |
| `OPENROUTER_API_KEY` | Optional | Server-side OpenRouter API key. |
| `NVIDIA_API_KEY` | Optional | Server-side NVIDIA NIM API key. |
| `XAI_API_KEY` | Optional | Server-side xAI Grok API key. |
| `ZAI_API_KEY` | Optional | Server-side Z.ai GLM API key. |
| `APP_URL` | Optional | Public application URL. |
| `PORT` | Optional | Server port. Defaults to `3000`. |
| `NODE_ENV` | Optional | Set to `production` for production mode. |
| `TRUST_PROXY` | Optional | Number of trusted reverse-proxy hops. |
| `DISABLE_HMR` | Optional | Set to `true` to disable Vite hot-module replacement. |

AI provider keys are read exclusively on the server through `src/server/aiGateway.ts`. They are not intended to be bundled into or exposed to the browser.

## AI Provider Fallback Behaviour

For each AI ruler decision, DYNASTIA follows this fallback sequence:

1. Primary provider and model configured for the kingdom.
2. Secondary failover provider configured in Settings & API or on the kingdom.
3. Local Heuristic Strategy Engine (`dynastia-heuristic-v1`), providing deterministic offline-ready decisions.
4. Last-valid-policy continuity when transient validation errors occur.

Provider outages can trigger temporary circuit breakers, while error handling redacts common credential patterns.

## Firebase Configuration & Cloud Saves

DYNASTIA works offline using browser `localStorage` autosaves. Optional Google Sign-In and Cloud Firestore saves use `firebase-applet-config.json`.

Firebase Web configuration contains public client identifiers, not service-account credentials or private server secrets. Firestore access is governed by `firestore.rules`, including ownership isolation and authentication requirements.

For self-hosting, configure your own Firebase project, enable Google Authentication and Cloud Firestore, deploy the security rules, restrict your Firebase API key by HTTP referrer, and configure authorized authentication domains.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the development server. |
| `npm run build` | Build the production frontend and PWA bundle. |
| `npm start` | Start the application server. |
| `npm run lint` | Run TypeScript checks. |
| `npm run check:rules` | Check Firestore security rules. |
| `npm test` | Run automated tests. |
| `npm run check` | Run the complete project verification suite. |
| `npm run clean` | Remove generated build artifacts. |

## Production Deployment

Build the application:

```bash
npm run build
```

Start the production server:

```bash
NODE_ENV=production PORT=3000 node server.ts
```

Check the server health endpoint:

```bash
curl http://localhost:3000/api/health
```

When deploying behind a reverse proxy, configure `TRUST_PROXY` appropriately and set `APP_URL` to the public HTTPS address.

## Contributing

Contributions are welcome.

Please read [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, coding guidelines, testing requirements, and pull request conventions.

## Security

Please read [SECURITY.md](SECURITY.md) before reporting vulnerabilities.

Never include API keys, tokens, passwords, or personal credentials in public issues or pull requests.

Firestore security invariants are documented in [security_spec.md](security_spec.md).
