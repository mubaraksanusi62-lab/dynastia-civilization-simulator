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

const MODEL_ID_PATTERN = /^[a-zA-Z0-9._:/\-]+$/;

function isValidModelId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 140 && MODEL_ID_PATTERN.test(value.trim());
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.disable('x-powered-by');
  const trustProxyEnv = process.env.TRUST_PROXY?.trim();
  app.set('trust proxy', trustProxyEnv ? (trustProxyEnv === 'true' ? true : Number(trustProxyEnv) || 1) : 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  const decisionLimiter = createRateLimiter(120, 60_000);
  const testLimiter = createRateLimiter(25, 60_000);
  const modelsLimiter = createRateLimiter(60, 60_000);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'dynastia-server' });
  });

  app.get('/api/ai/providers/status', (_req, res) => {
    res.json({ providers: getProvidersStatus() });
  });

  app.get('/api/ai/models/:provider', modelsLimiter, async (req, res) => {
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
    if (model !== undefined && model !== '' && !isValidModelId(model)) {
      res.status(400).json({ ok: false, message: 'Invalid model identifier format.' });
      return;
    }
    const cleanModel = typeof model === 'string' && model.trim().length > 0 ? model.trim() : undefined;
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
    if (!isValidModelId(model)) {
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

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const isSyntaxErr = err instanceof SyntaxError && 'status' in err;
    if (isSyntaxErr) {
      res.status(400).json({ ok: false, error: 'Malformed JSON request body.' });
      return;
    }
    console.error('Unhandled server error:', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({ ok: false, error: 'Internal server error' });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`DYNASTIA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DYNASTIA server:', err);
  process.exit(1);
});
