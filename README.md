# DYNASTIA — Living AI Civilization Simulator

DYNASTIA is a playable web-based civilization simulation where independent kingdoms develop, negotiate treaties, wage siege wars, research technology across nine historical ages, suffer political instability, and follow autonomous AI rulers—while you observe and intervene from **God Mode**.

## Architecture
- **Frontend (`src/components/`, `src/App.tsx`)**: React 19, TypeScript, Tailwind CSS v4, custom SVG procedural cartography, heraldry, and 11 integrated game screens.
- **Simulation Engine (`src/engine/`)**: Pure, deterministic TypeScript simulation (`worldGen.ts`, `simulation.ts`, `tech.ts`, `rng.ts`) decoupled from AI providers. If any external AI provider is offline or unconfigured, kingdoms continue running seamlessly with local fallback strategic logic.
- **Backend Server (`server.ts`, `src/server/aiGateway.ts`)**: Express server on port `3000` hosting the Vite middleware in development (or `dist/` in production) and secure server-side AI endpoints (`/api/ai/providers/status`, `/api/ai/models/:provider`, `/api/ai/providers/test`, `/api/ai/ruler-decision`).
- **Persistence (`src/services/firebase.ts`, `src/services/worldPersistence.ts`)**: Automatic browser `localStorage` autosaving plus optional Google Sign-In + Cloud Firestore partitioned saves (`/worlds/{worldId}`, `/kingdoms`, `/shards`) protected by `firestore.rules`.

## Environment Configuration
Configure server-side secrets via environment variables (see `.env.example`):

- `OPENROUTER_API_KEY`: Enables OpenRouter models (e.g., Qwen, DeepSeek, Claude, Llama).
- `NVIDIA_API_KEY`: Enables NVIDIA NIM models (`integrate.api.nvidia.com`).
- `APP_URL`: Public service URL.

When neither external provider key is configured, kingdoms seamlessly use the built-in local heuristic strategy engine.

All API keys remain strictly server-side and are never sent to the browser.

## Running Locally
1. Install dependencies:
   ```bash
   npm install
   ```
2. Start the full-stack server (`Express` + `Vite` on port `3000`):
   ```bash
   npm run dev
   ```
3. Run simulation unit tests:
   ```bash
   npx tsx --test src/engine/simulation.test.ts
   ```
4. Build for production:
   ```bash
   npm run build
   ```

## Playing DYNASTIA
- **Create Worlds**: Click **Create New World** from the title screen (or **New World** in the sidebar) to configure seed, map distribution, climate, kingdom count (2–16), tech age, and per-kingdom AI models.
- **Time Controls**: Pause, step `+1y`, or run at `1x`, `2x`, `5x`, `10x` speed.
- **God Mode**: Bless or curse realms, grant gold/food, unleash disasters, spawn notable generals/scholars, spark wars or broker peace, trigger rebellions, redraw borders, or create/destroy kingdoms.
- **Save & Load**: Worlds autosave locally every 15 simulated years and can be manually saved/loaded locally or synced to Cloud Firestore in **Settings & API**.
