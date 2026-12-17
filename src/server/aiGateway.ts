export type ServerProviderId = 'openrouter' | 'nvidia';

interface ProviderStats {
  calls: number;
  errors: number;
  lastLatencyMs: number | null;
  lastError: string | null;
}

const stats: Record<ServerProviderId, ProviderStats> = {
  openrouter: { calls: 0, errors: 0, lastLatencyMs: null, lastError: null },
  nvidia: { calls: 0, errors: 0, lastLatencyMs: null, lastError: null },
};

let openRouterModelsCache: { ts: number; models: string[] } | null = null;
let nvidiaModelsCache: { ts: number; models: string[] } | null = null;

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
  retries = 1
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
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
    }
    if (attempt < retries) {
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Upstream request failed');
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
        stats.openrouter.errors += 1;
        stats.openrouter.lastError = `OpenRouter ${res.status}: ${txt.slice(0, 120)}`;
        return { ok: false, latencyMs, model: chosenModel, message: stats.openrouter.lastError };
      }
      stats.openrouter.lastLatencyMs = latencyMs;
      stats.openrouter.lastError = null;
      return { ok: true, latencyMs, model: chosenModel, message: 'OpenRouter gateway verified' };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const msg = err instanceof Error ? err.message : 'OpenRouter error';
      stats.openrouter.errors += 1;
      stats.openrouter.lastError = msg;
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
      stats.nvidia.errors += 1;
      stats.nvidia.lastError = `NVIDIA ${res.status}: ${txt.slice(0, 120)}`;
      return { ok: false, latencyMs, model: chosenModel, message: stats.nvidia.lastError };
    }
    stats.nvidia.lastLatencyMs = latencyMs;
    stats.nvidia.lastError = null;
    return { ok: true, latencyMs, model: chosenModel, message: 'NVIDIA NIM endpoint verified' };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : 'NVIDIA endpoint error';
    stats.nvidia.errors += 1;
    stats.nvidia.lastError = msg;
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
}): Promise<{ ok: boolean; decision?: Record<string, unknown>; latencyMs: number; error?: string }> {
  const start = Date.now();
  const systemPrompt =
    'You are the sovereign AI ruler of a kingdom in DYNASTIA. Decide ONE strategic action based ONLY on your kingdom state, personality, resources, knownNeighbors, and strategicRecall (your historical memories, cultural ethos, rulerLens, and bilateral trust/resentment/fear/grievances/debts). Weigh past betrayals, alliances, and trauma through your personality—you may pursue revenge, honor old allies, deter feared rivals, or forgive former enemies when interests align. For diplomacy/war actions, set targetKingdomId to the exact neighbor id (e.g., "k_2") from knownNeighbors. Valid actions: construct_building, boost_agriculture, change_taxation, recruit_troops, research_tech, establish_trade, negotiate_alliance, demand_territory, declare_war, offer_peace, suppress_rebellion, expand_settlements, hold_steady. Return ONLY valid JSON matching {action, targetKingdomId?, buildingType?, taxRate?, discipline?, reasoning, edictTitle}. Keep reasoning under 25 words and edictTitle under 7 words.';
  const userPrompt = `Current kingdom situation:\n${JSON.stringify(params.context)}`;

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
        const msg = `OpenRouter HTTP ${res.status}`;
        stats.openrouter.errors += 1;
        stats.openrouter.lastError = msg;
        return { ok: false, latencyMs, error: msg };
      }
      const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
      const content = data.choices?.[0]?.message?.content ?? '';
      const parsed = extractJsonObject(content);
      if (!parsed) {
        stats.openrouter.errors += 1;
        return { ok: false, latencyMs, error: 'Invalid JSON returned from OpenRouter' };
      }
      stats.openrouter.lastLatencyMs = latencyMs;
      stats.openrouter.lastError = null;
      return { ok: true, decision: parsed, latencyMs };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const msg = err instanceof Error ? err.message : 'OpenRouter error';
      stats.openrouter.errors += 1;
      stats.openrouter.lastError = msg;
      return { ok: false, latencyMs, error: msg };
    }
  }

  // NVIDIA adapter (supports standard chat completions & OpenAI-compatible NIM endpoints)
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
      const msg = `NVIDIA HTTP ${res.status}`;
      stats.nvidia.errors += 1;
      stats.nvidia.lastError = msg;
      return { ok: false, latencyMs, error: msg };
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string }; text?: string }>;
      output_text?: string;
    };
    const content = data.choices?.[0]?.message?.content ?? data.choices?.[0]?.text ?? data.output_text ?? '';
    const parsed = extractJsonObject(content);
    if (!parsed) {
      stats.nvidia.errors += 1;
      return { ok: false, latencyMs, error: 'Invalid JSON returned from NVIDIA endpoint' };
    }
    stats.nvidia.lastLatencyMs = latencyMs;
    stats.nvidia.lastError = null;
    return { ok: true, decision: parsed, latencyMs };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : 'NVIDIA error';
    stats.nvidia.errors += 1;
    stats.nvidia.lastError = msg;
    return { ok: false, latencyMs, error: msg };
  }
}
