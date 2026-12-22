# Contributing to DYNASTIA

Thank you for your interest in contributing to DYNASTIA! This guide covers local setup, architecture guidelines, testing expectations, and pull request practices.

> **Note:** Please check whether the repository owner has published a `LICENSE` file before submitting large contributions.

## Local Setup

1. Ensure you have **Node.js >= 22** installed (`bun >= 1.2` recommended, or `npm >= 10`).
2. Fork and clone the repository.
3. Install dependencies:
   ```bash
   bun install
   # or: npm install
   ```
4. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
   No paid API keys are required to develop or run tests — the simulation falls back seamlessly to the local heuristic strategy engine.
5. Start the dev server:
   ```bash
   npm run dev
   ```

## Architecture Boundaries

- **`src/engine/`**: Keep simulation logic pure, deterministic (use `SeededRNG`), and decoupled from React and network calls. Changes to state shapes must preserve backward compatibility in `migrateWorldState` (`src/services/worldPersistence.ts`).
- **`src/server/aiGateway.ts` & `server.ts`**: All external AI API calls and secret environment variables belong strictly on the server. Validate inputs and keep error messages redacted.
- **`src/components/`**: Use React functional components, TypeScript, and Tailwind CSS v4 utilities. Avoid inline styles, `dangerouslySetInnerHTML`, `window.alert`, or `window.open`. Preserve responsive behavior down to `390px` mobile viewports.
- **`firestore.rules`**: Never weaken default-deny or `ownerId` ownership checks. Update `security_spec.md` when adding or changing Firestore collections/fields.

## Coding Expectations

- Write clear TypeScript with strict typing; avoid `any` unless narrowing untrusted external payloads.
- Do not hardcode API keys, tokens, credentials, or personal email addresses anywhere in code, tests, docs, or commit messages.
- Keep pull requests focused on a single cohesive improvement or bug fix.
- Do not introduce new dependencies or paid services without clear justification.
- Preserve existing game systems and saved-world compatibility.

## Required Checks Before Opening a Pull Request

Run the full verification suite locally:

```bash
npm run check
```

This executes:
1. `npm run lint` — TypeScript type checking (`tsc --noEmit`)
2. `npm run check:rules` — Firestore security rules lint (`eslint firestore.rules`)
3. `npm test` — All engine unit and multi-year stress tests (`src/engine/*.test.ts`)
4. `npm run build` — Production Vite + PWA build

For UI changes, also manually verify the updated screen on both desktop (`1440×900`) and mobile (`390×844`) viewports with zero browser console errors.

## Pull Request Guidelines

- Describe **what** changed, **why**, and any simulation balance or save-migration impact.
- Include screenshots for visual changes (avoid showing real emails, private URLs, or credentials).
- Confirm that `npm run check` passes and report any new or updated tests.
- Ensure `.env`, `dist/`, `dev-dist/`, logs, and temporary files are not staged.
