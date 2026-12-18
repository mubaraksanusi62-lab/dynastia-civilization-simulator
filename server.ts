import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import http from 'http';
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

function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      res.status(429).json({
        ok: false,
        rateLimited: true,
        error: 'Rate limit exceeded for AI gateway requests. Falling back to local strategy.',
        message: 'Rate limit exceeded. Please wait briefly before retesting.',
      });
      return;
    }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 500) {
      for (const [k, list] of hits.entries()) {
        if (list.every((ts) => now - ts >= windowMs)) hits.delete(k);
      }
    }
    next();
  };
}

function isSupportedProvider(value: unknown): value is ServerProviderId {
  return value === 'openrouter' || value === 'nvidia' || value === 'grok' || value === 'glm5';
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.set('trust proxy', true);
  app.use(express.json({ limit: '256kb' }));

  const decisionLimiter = createRateLimiter(120, 60_000);
  const testLimiter = createRateLimiter(25, 60_000);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'dynastia-server' });
  });

  app.get('/api/ai/providers/status', (_req, res) => {
    res.json({ providers: getProvidersStatus() });
  });

  app.get('/api/ai/models/:provider', async (req, res) => {
    const provider = req.params.provider;
    if (!isSupportedProvider(provider)) {
      res.status(400).json({ error: 'Unsupported provider. Supported providers: openrouter, nvidia, grok, glm5.' });
      return;
    }
    const models = await listProviderModels(provider);
    res.json({ provider, models });
  });

  app.post('/api/ai/providers/test', testLimiter, async (req, res) => {
    const { provider, model } = (req.body ?? {}) as { provider?: unknown; model?: unknown };
    if (!isSupportedProvider(provider)) {
      res.status(400).json({ ok: false, message: 'Unsupported provider. Supported providers: openrouter, nvidia, grok, glm5.' });
      return;
    }
    const cleanModel = typeof model === 'string' && model.length <= 120 ? model.trim() : undefined;
    const result = await testProviderConnectivity(provider, cleanModel);
    res.json(result);
  });

  app.post('/api/ai/ruler-decision', decisionLimiter, async (req, res) => {
    const { provider, model, context } = (req.body ?? {}) as {
      provider?: unknown;
      model?: unknown;
      context?: unknown;
    };
    if (!isSupportedProvider(provider)) {
      res.status(400).json({ ok: false, error: 'Unsupported AI provider. Supported providers: openrouter, nvidia, grok, glm5.' });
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
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(
        express.static(distPath, {
          setHeaders(res, filePath) {
            if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) {
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            }
          },
        })
      );
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`DYNASTIA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DYNASTIA server:', err);
  process.exit(1);
});
