export type ServerProviderId = 'openrouter' | 'nvidia';

interface ProviderStats {
  calls: number;
  errors: number;
  rateLimitedCount: number;
  consecutiveFailures: number;
  circuitOpenUntilMs: number;
  totalTokens: number;
  estimatedCostUsd: number;
  lastLatencyMs: number | null;
  lastError: string | null;
}

const stats: Record<ServerProviderId, ProviderStats> = {
  openrouter: {
    calls: 0,
    errors: 0,
    rateLimitedCount: 0,
    consecutiveFailures: 0,
    circuitOpenUntilMs: 0,
    totalTokens: 0,
    estimatedCostUsd: 0,
    lastLatencyMs: null,
    lastError: null,
  },
  nvidia: {
    calls: 0,
    errors: 0,
    rateLimitedCount: 0,
    consecutiveFailures: 0,
    circuitOpenUntilMs: 0,
    totalTokens: 0,
    estimatedCostUsd: 0,
    lastLatencyMs: null,
    lastError: null,
  },
};

let openRouterModelsCache: { ts: number; models: string[] } | null = null;
let nvidiaModelsCache: { ts: number; models: string[] } | null = null;

// Short-TTL response cache and in-flight deduplication to avoid duplicate API spend
const decisionResponseCache = new Map<string, { ts: number; decision: Record<string, unknown>; tokensUsed: number }>();
const inflightRequests = new Map<
  string,
  Promise<{ ok: boolean; decision?: Record<string, unknown>; latencyMs: number; tokensUsed?: number; estimatedCostUsd?: number; rateLimited?: boolean; cached?: boolean; error?: string }>
>();

const CURATED_OPENROUTER_MODELS = [
  'qwen/qwen-2.5-72b-instruct',
  'deepseek/deepseek-chat',
  'meta-llama/llama-3.3-70b-instruct',
  'anthropic/claude-3.7-sonnet',
];

const CURATED_NVIDIA_MODELS = [
  'nvidia/nemotron-3.5-lightning-30b-a3b',
  'qwen/qwen4-35b-a3b',
  'nvidia/nemotron-3.5-bolt-e4b',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
];

function isKeyConfigured(val: string | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('YOUR_') || trimmed.startsWith('MY_')) return false;
  return true;
}

export function getProvidersStatus() {
  return {
    openrouter: {
      configured: isKeyConfigured(process.env.OPENROUTER_API_KEY),
      defaultModel: 'qwen/qwen-2.5-72b-instruct',
      ...stats.openrouter,
    },
    nvidia: {
      configured: isKeyConfigured(process.env.NVIDIA_API_KEY),
      defaultModel: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      ...stats.nvidia,
    },
  };
}

export async function listProviderModels(provider: ServerProviderId): Promise<string[]> {
  const now = Date.now();

  if (provider === 'openrouter') {
    if (openRouterModelsCache && now - openRouterModelsCache.ts < 600_000) {
      return openRouterModelsCache.models;
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch('https://openrouter.ai/api/v1/models', {
        signal: controller.signal,
        headers: isKeyConfigured(process.env.OPENROUTER_API_KEY)
          ? { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` }
          : undefined,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as { data?: Array<{ id?: string }> };
        const ids = (json.data ?? [])
          .map((m) => m.id)
          .filter((id): id is string => typeof id === 'string' && id.length > 0 && !id.toLowerCase().includes('gemini'))
          .slice(0, 40);
        if (ids.length > 0) {
          const merged = Array.from(new Set([...CURATED_OPENROUTER_MODELS, ...ids]));
          openRouterModelsCache = { ts: now, models: merged };
          return merged;
        }
      }
    } catch {
      // Return curated fallback list
    }
    return CURATED_OPENROUTER_MODELS;
  }

  if (provider === 'nvidia') {
    if (nvidiaModelsCache && now - nvidiaModelsCache.ts < 600_000) {
      return nvidiaModelsCache.models;
    }
    if (isKeyConfigured(process.env.NVIDIA_API_KEY)) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 6000);
        const res = await fetch('https://integrate.api.nvidia.com/v1/models', {
          signal: controller.signal,
          headers: { Authorization: `Bearer ${process.env.NVIDIA_API_KEY}` },
        });
        clearTimeout(timer);
        if (res.ok) {
          const json = (await res.json()) as { data?: Array<{ id?: string }> };
          const ids = (json.data ?? [])
            .map((m) => m.id)
            .filter((id): id is string => typeof id === 'string' && id.length > 0)
            .slice(0, 40);
          if (ids.length > 0) {
            const merged = Array.from(new Set([...CURATED_NVIDIA_MODELS, ...ids]));
            nvidiaModelsCache = { ts: now, models: merged };
            return merged;
          }
        }
      } catch {
        // Return curated list
      }
    }
    return CURATED_NVIDIA_MODELS;
  }

  return [];
}

async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  timeoutMs = 10000,
  retries = 2
): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 429)) {
        return res;
      }
      if (res.status === 429 && attempt === retries) {
        return res;
      }
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
    }
    if (attempt < retries) {
      const jitter = Math.floor(Math.random() * 180);
      const backoff = Math.min(2500, 400 * Math.pow(2, attempt) + jitter);
      await new Promise((r) => setTimeout(r, backoff));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upstream request failed');
}

function recordProviderFailure(provider: ServerProviderId, message: string, rateLimited = false) {
  const st = stats[provider];
  st.errors += 1;
  st.consecutiveFailures += 1;
  st.lastError = message;
  if (rateLimited) {
    st.rateLimitedCount += 1;
    st.circuitOpenUntilMs = Date.now() + 45_000;
  } else if (st.consecutiveFailures >= 3) {
    st.circuitOpenUntilMs = Date.now() + 30_000;
  }
}

function recordProviderSuccess(provider: ServerProviderId, latencyMs: number, tokensUsed: number) {
  const st = stats[provider];
  st.consecutiveFailures = 0;
  st.circuitOpenUntilMs = 0;
  st.lastLatencyMs = latencyMs;
  st.lastError = null;
  st.totalTokens += tokensUsed;
  st.estimatedCostUsd = Number((st.estimatedCostUsd + tokensUsed * 0.0000012).toFixed(6));
}

export async function testProviderConnectivity(
  provider: ServerProviderId,
  model?: string
): Promise<{ ok: boolean; latencyMs: number; model: string; message: string }> {
  const start = Date.now();

  if (provider === 'openrouter') {
    const chosenModel = model || 'qwen/qwen-2.5-72b-instruct';
    if (!isKeyConfigured(process.env.OPENROUTER_API_KEY)) {
      stats.openrouter.lastError = 'OPENROUTER_API_KEY not configured.';
      return {
        ok: false,
        latencyMs: Date.now() - start,
        model: chosenModel,
        message: 'OPENROUTER_API_KEY is not configured in server secrets.',
      };
    }
    try {
      stats.openrouter.calls += 1;
      const res = await fetchWithTimeoutAndRetry('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
          'X-Title': 'DYNASTIA',
        },
        body: JSON.stringify({
          model: chosenModel,
          messages: [{ role: 'user', content: 'Reply with OK' }],
          max_tokens: 16,
        }),
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        const txt = await res.text();
        recordProviderFailure('openrouter', `OpenRouter ${res.status}: ${txt.slice(0, 120)}`, res.status === 429);
        return { ok: false, latencyMs, model: chosenModel, message: stats.openrouter.lastError! };
      }
      recordProviderSuccess('openrouter', latencyMs, 16);
      return { ok: true, latencyMs, model: chosenModel, message: 'OpenRouter gateway verified' };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const msg = err instanceof Error ? err.message : 'OpenRouter error';
      recordProviderFailure('openrouter', msg, false);
      return { ok: false, latencyMs, model: chosenModel, message: msg };
    }
  }

  // NVIDIA
  const chosenModel = model || 'nvidia/nemotron-3.5-lightning-30b-a3b';
  if (!isKeyConfigured(process.env.NVIDIA_API_KEY)) {
    stats.nvidia.lastError = 'NVIDIA_API_KEY not configured.';
    return {
      ok: false,
      latencyMs: Date.now() - start,
      model: chosenModel,
      message: 'NVIDIA_API_KEY is not configured in server secrets.',
    };
  }
  try {
    stats.nvidia.calls += 1;
    const res = await fetchWithTimeoutAndRetry('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`,
      },
      body: JSON.stringify({
        model: chosenModel,
        messages: [{ role: 'user', content: 'Reply with OK' }],
        max_tokens: 16,
      }),
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      const txt = await res.text();
      recordProviderFailure('nvidia', `NVIDIA ${res.status}: ${txt.slice(0, 120)}`, res.status === 429);
      return { ok: false, latencyMs, model: chosenModel, message: stats.nvidia.lastError! };
    }
    recordProviderSuccess('nvidia', latencyMs, 16);
    return { ok: true, latencyMs, model: chosenModel, message: 'NVIDIA NIM endpoint verified' };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : 'NVIDIA endpoint error';
    recordProviderFailure('nvidia', msg, false);
    return { ok: false, latencyMs, model: chosenModel, message: msg };
  }
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

export async function requestRulerDecision(params: {
  provider: ServerProviderId;
  model: string;
  context: Record<string, unknown>;
}): Promise<{
  ok: boolean;
  decision?: Record<string, unknown>;
  latencyMs: number;
  tokensUsed?: number;
  estimatedCostUsd?: number;
  rateLimited?: boolean;
  cached?: boolean;
  error?: string;
}> {
  const now = Date.now();
  const st = stats[params.provider];
  if (st.circuitOpenUntilMs > now) {
    const waitSec = Math.ceil((st.circuitOpenUntilMs - now) / 1000);
    return {
      ok: false,
      latencyMs: 0,
      rateLimited: true,
      error: `${params.provider} circuit breaker open (${waitSec}s remaining); failing over cleanly.`,
    };
  }

  const dedupeKey = `${params.provider}:${params.model}:${JSON.stringify(params.context).slice(0, 600)}`;
  const cached = decisionResponseCache.get(dedupeKey);
  if (cached && now - cached.ts < 45_000) {
    return {
      ok: true,
      decision: cached.decision,
      latencyMs: 1,
      tokensUsed: 0,
      estimatedCostUsd: 0,
      cached: true,
    };
  }

  const pending = inflightRequests.get(dedupeKey);
  if (pending) return pending;

  const execPromise = (async () => {
    const start = Date.now();
    const systemPrompt =
      'You are the supreme AI leadership (Level 1) of a civilization in DYNASTIA. Routine local administration is already handled by your Level 2 Government Institutions and Level 3 Society. Decide ONE high-impact strategic action based on your kingdom state, government authority profile, institutional recommendations, economy, health, technology era, personality, resources, knownNeighbors, and strategicRecall (historical memories & bilateral trust/resentment). For diplomacy/war actions, set targetKingdomId to the exact neighbor id from knownNeighbors. Valid actions: construct_building, boost_agriculture, change_taxation, recruit_troops, research_tech, establish_trade, negotiate_alliance, demand_territory, declare_war, offer_peace, suppress_rebellion, expand_settlements, hold_steady. Return ONLY valid JSON matching {action, targetKingdomId?, buildingType?, taxRate?, discipline?, reasoning, edictTitle}. Keep reasoning under 25 words and edictTitle under 7 words.';
    const userPrompt = `Strategic national report:\n${JSON.stringify(params.context)}`;

    if (params.provider === 'openrouter') {
      if (!isKeyConfigured(process.env.OPENROUTER_API_KEY)) {
        return { ok: false, latencyMs: Date.now() - start, error: 'OPENROUTER_API_KEY not configured on server' };
      }
      try {
        stats.openrouter.calls += 1;
        const res = await fetchWithTimeoutAndRetry('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
            'X-Title': 'DYNASTIA',
          },
          body: JSON.stringify({
            model: params.model || 'qwen/qwen-2.5-72b-instruct',
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            response_format: { type: 'json_object' },
            max_tokens: 280,
          }),
        });
        const latencyMs = Date.now() - start;
        if (!res.ok) {
          const isRate = res.status === 429;
          const msg = `OpenRouter HTTP ${res.status}`;
          recordProviderFailure('openrouter', msg, isRate);
          return { ok: false, latencyMs, rateLimited: isRate, error: msg };
        }
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
          usage?: { total_tokens?: number };
        };
        const content = data.choices?.[0]?.message?.content ?? '';
        const parsed = extractJsonObject(content);
        if (!parsed) {
          recordProviderFailure('openrouter', 'Invalid JSON returned from OpenRouter', false);
          return { ok: false, latencyMs, error: 'Invalid JSON returned from OpenRouter' };
        }
        const tokensUsed = data.usage?.total_tokens ?? 320;
        recordProviderSuccess('openrouter', latencyMs, tokensUsed);
        decisionResponseCache.set(dedupeKey, { ts: Date.now(), decision: parsed, tokensUsed });
        if (decisionResponseCache.size > 150) {
          const oldest = decisionResponseCache.keys().next().value;
          if (oldest) decisionResponseCache.delete(oldest);
        }
        return {
          ok: true,
          decision: parsed,
          latencyMs,
          tokensUsed,
          estimatedCostUsd: Number((tokensUsed * 0.0000012).toFixed(6)),
        };
      } catch (err) {
        const latencyMs = Date.now() - start;
        const msg = err instanceof Error ? err.message : 'OpenRouter error';
        recordProviderFailure('openrouter', msg, false);
        return { ok: false, latencyMs, error: msg };
      }
    }

    // NVIDIA adapter
    if (!isKeyConfigured(process.env.NVIDIA_API_KEY)) {
      return { ok: false, latencyMs: Date.now() - start, error: 'NVIDIA_API_KEY not configured on server' };
    }
    try {
      stats.nvidia.calls += 1;
      const res = await fetchWithTimeoutAndRetry('https://integrate.api.nvidia.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.NVIDIA_API_KEY}`,
        },
        body: JSON.stringify({
          model: params.model || 'nvidia/nemotron-3.5-lightning-30b-a3b',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          max_tokens: 280,
        }),
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        const isRate = res.status === 429;
        const msg = `NVIDIA HTTP ${res.status}`;
        recordProviderFailure('nvidia', msg, isRate);
        return { ok: false, latencyMs, rateLimited: isRate, error: msg };
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string }; text?: string }>;
        output_text?: string;
        usage?: { total_tokens?: number };
      };
      const content = data.choices?.[0]?.message?.content ?? data.choices?.[0]?.text ?? data.output_text ?? '';
      const parsed = extractJsonObject(content);
      if (!parsed) {
        recordProviderFailure('nvidia', 'Invalid JSON returned from NVIDIA endpoint', false);
        return { ok: false, latencyMs, error: 'Invalid JSON returned from NVIDIA endpoint' };
      }
      const tokensUsed = data.usage?.total_tokens ?? 300;
      recordProviderSuccess('nvidia', latencyMs, tokensUsed);
      decisionResponseCache.set(dedupeKey, { ts: Date.now(), decision: parsed, tokensUsed });
      if (decisionResponseCache.size > 150) {
        const oldest = decisionResponseCache.keys().next().value;
        if (oldest) decisionResponseCache.delete(oldest);
      }
      return {
        ok: true,
        decision: parsed,
        latencyMs,
        tokensUsed,
        estimatedCostUsd: Number((tokensUsed * 0.0000009).toFixed(6)),
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const msg = err instanceof Error ? err.message : 'NVIDIA error';
      recordProviderFailure('nvidia', msg, false);
      return { ok: false, latencyMs, error: msg };
    }
  })();

  inflightRequests.set(dedupeKey, execPromise);
  try {
    return await execPromise;
  } finally {
    inflightRequests.delete(dedupeKey);
  }
}
