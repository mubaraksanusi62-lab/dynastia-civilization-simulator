import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  getProvidersStatus,
  listProviderModels,
  requestRulerDecision,
  type ServerProviderId,
  testProviderConnectivity,
} from './src/server/aiGateway.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'dynastia-server' });
  });

  app.get('/api/ai/providers/status', (_req, res) => {
    res.json({ providers: getProvidersStatus() });
  });

  app.get('/api/ai/models/:provider', async (req, res) => {
    const provider = req.params.provider as ServerProviderId;
    if (provider !== 'gemini' && provider !== 'openrouter' && provider !== 'nvidia') {
      res.status(400).json({ error: 'Unsupported provider' });
      return;
    }
    const models = await listProviderModels(provider);
    res.json({ provider, models });
  });

  app.post('/api/ai/providers/test', async (req, res) => {
    const { provider, model } = (req.body ?? {}) as { provider?: unknown; model?: unknown };
    if (provider !== 'gemini' && provider !== 'openrouter' && provider !== 'nvidia') {
      res.status(400).json({ ok: false, message: 'Invalid provider' });
      return;
    }
    const cleanModel = typeof model === 'string' && model.length <= 120 ? model.trim() : undefined;
    const result = await testProviderConnectivity(provider, cleanModel);
    res.json(result);
  });

  app.post('/api/ai/ruler-decision', async (req, res) => {
    const { provider, model, context } = (req.body ?? {}) as {
      provider?: unknown;
      model?: unknown;
      context?: unknown;
    };
    if (provider !== 'gemini' && provider !== 'openrouter' && provider !== 'nvidia') {
      res.status(400).json({ ok: false, error: 'Invalid AI provider' });
      return;
    }
    if (typeof model !== 'string' || model.length === 0 || model.length > 140) {
      res.status(400).json({ ok: false, error: 'Invalid model identifier' });
      return;
    }
    if (!context || typeof context !== 'object' || Array.isArray(context)) {
      res.status(400).json({ ok: false, error: 'Invalid scoped kingdom context' });
      return;
    }
    const result = await requestRulerDecision({
      provider,
      model: model.trim(),
      context: context as Record<string, unknown>,
    });
    res.json(result);
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DYNASTIA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DYNASTIA server:', err);
  process.exit(1);
});
