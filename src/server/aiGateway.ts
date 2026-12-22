export type ServerProviderId = 'openrouter' | 'nvidia' | 'grok' | 'glm5';

export type ProviderErrorKind =
  | 'unconfigured'
  | 'auth'
  | 'quota'
  | 'rate_limit'
  | 'invalid_model'
  | 'timeout'
  | 'network'
  | 'server'
  | 'malformed';

interface ProviderStats {
  calls: number;
  errors: number;
  rateLimitedCount: number;
  consecutiveFailures: number;
  circuitOpenUntilMs: number;
  circuitOpenReason?: ProviderErrorKind | null;
  totalTokens: number;
  estimatedCostUsd: number;
  lastLatencyMs: number | null;
  lastError: string | null;
}

interface ProviderRegistryEntry {
  id: ServerProviderId;
  displayName: string;
  envVar: 'OPENROUTER_API_KEY' | 'NVIDIA_API_KEY' | 'XAI_API_KEY' | 'ZAI_API_KEY';
  chatCompletionsUrl: string;
  modelsUrl?: string;
  defaultModel: string;
  curatedModels: string[];
  costPerTokenUsd: number;
  supportsResponseFormatJson: boolean;
  extraHeaders?: Record<string, string>;
}

const PROVIDER_REGISTRY: Record<ServerProviderId, ProviderRegistryEntry> = {
  openrouter: {
    id: 'openrouter',
    displayName: 'OpenRouter',
    envVar: 'OPENROUTER_API_KEY',
    chatCompletionsUrl: 'https://openrouter.ai/api/v1/chat/completions',
    modelsUrl: 'https://openrouter.ai/api/v1/models',
    defaultModel: 'qwen/qwen-2.5-72b-instruct',
    curatedModels: [
      'qwen/qwen-2.5-72b-instruct',
      'deepseek/deepseek-chat',
      'meta-llama/llama-3.3-70b-instruct',
      'anthropic/claude-3.7-sonnet',
    ],
    costPerTokenUsd: 0.0000012,
    supportsResponseFormatJson: true,
    extraHeaders: { 'X-Title': 'DYNASTIA' },
  },
  nvidia: {
    id: 'nvidia',
    displayName: 'NVIDIA NIM',
    envVar: 'NVIDIA_API_KEY',
    chatCompletionsUrl: 'https://integrate.api.nvidia.com/v1/chat/completions',
    modelsUrl: 'https://integrate.api.nvidia.com/v1/models',
    defaultModel: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    curatedModels: [
      'nvidia/nemotron-3.5-lightning-30b-a3b',
      'qwen/qwen4-35b-a3b',
      'nvidia/nemotron-3.5-bolt-e4b',
      'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    ],
    costPerTokenUsd: 0.0000009,
    supportsResponseFormatJson: false,
  },
  grok: {
    id: 'grok',
    displayName: 'Grok (xAI)',
    envVar: 'XAI_API_KEY',
    chatCompletionsUrl: 'https://api.x.ai/v1/chat/completions',
    modelsUrl: 'https://api.x.ai/v1/models',
    defaultModel: 'grok-3',
    curatedModels: [
      'grok-3',
      'grok-3-mini',
      'grok-4',
      'grok-4-fast-non-reasoning',
      'grok-4-fast-reasoning',
    ],
    costPerTokenUsd: 0.000002,
    supportsResponseFormatJson: true,
  },
  glm5: {
    id: 'glm5',
    displayName: 'GLM-5 (Z.ai)',
    envVar: 'ZAI_API_KEY',
    chatCompletionsUrl: 'https://api.z.ai/api/paas/v4/chat/completions',
    modelsUrl: 'https://api.z.ai/api/paas/v4/models',
    defaultModel: 'glm-5',
    curatedModels: [
      'glm-5',
      'glm-5-turbo',
      'glm-5.1',
    ],
    costPerTokenUsd: 0.0000015,
    supportsResponseFormatJson: true,
  },
};

const createInitialStats = (): ProviderStats => ({
  calls: 0,
  errors: 0,
  rateLimitedCount: 0,
  consecutiveFailures: 0,
  circuitOpenUntilMs: 0,
  circuitOpenReason: null,
  totalTokens: 0,
  estimatedCostUsd: 0,
  lastLatencyMs: null,
  lastError: null,
});

const stats: Record<ServerProviderId, ProviderStats> = {
  openrouter: createInitialStats(),
  nvidia: createInitialStats(),
  grok: createInitialStats(),
  glm5: createInitialStats(),
};

const modelsCache = new Map<ServerProviderId, { ts: number; models: string[] }>();

// Short-TTL response cache and in-flight deduplication to avoid duplicate API spend
const decisionResponseCache = new Map<string, { ts: number; decision: Record<string, unknown>; tokensUsed: number }>();
const inflightRequests = new Map<
  string,
  Promise<{
    ok: boolean;
    decision?: Record<string, unknown>;
    latencyMs: number;
    tokensUsed?: number;
    estimatedCostUsd?: number;
    rateLimited?: boolean;
    permanentError?: boolean;
    errorKind?: ProviderErrorKind;
    cached?: boolean;
    error?: string;
  }>
>();

function isKeyConfigured(val: string | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('YOUR_') || trimmed.startsWith('MY_')) return false;
  return true;
}

function getProviderApiKey(provider: ServerProviderId): string | undefined {
  return process.env[PROVIDER_REGISTRY[provider].envVar]?.trim();
}

export function getProvidersStatus() {
  return {
    openrouter: {
      configured: isKeyConfigured(getProviderApiKey('openrouter')),
      defaultModel: PROVIDER_REGISTRY.openrouter.defaultModel,
      ...stats.openrouter,
    },
    nvidia: {
      configured: isKeyConfigured(getProviderApiKey('nvidia')),
      defaultModel: PROVIDER_REGISTRY.nvidia.defaultModel,
      ...stats.nvidia,
    },
    grok: {
      configured: isKeyConfigured(getProviderApiKey('grok')),
      defaultModel: PROVIDER_REGISTRY.grok.defaultModel,
      ...stats.grok,
    },
    glm5: {
      configured: isKeyConfigured(getProviderApiKey('glm5')),
      defaultModel: PROVIDER_REGISTRY.glm5.defaultModel,
      ...stats.glm5,
    },
  };
}

export async function listProviderModels(provider: ServerProviderId): Promise<string[]> {
  const now = Date.now();
  const entry = PROVIDER_REGISTRY[provider];
  const cached = modelsCache.get(provider);
  if (cached && now - cached.ts < 600_000) {
    return cached.models;
  }

  const apiKey = getProviderApiKey(provider);
  if (entry.modelsUrl && (provider === 'openrouter' || isKeyConfigured(apiKey))) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(entry.modelsUrl, {
        signal: controller.signal,
        headers: isKeyConfigured(apiKey) ? { Authorization: `Bearer ${apiKey}` } : undefined,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json()) as { data?: Array<{ id?: string }> };
        let ids = (json.data ?? [])
          .map((m) => m.id)
          .filter((id): id is string => typeof id === 'string' && id.length > 0 && !id.toLowerCase().includes('gemini'));

        if (provider === 'glm5') {
          // Never silently substitute non-GLM-5 models for the GLM-5 provider
          ids = ids.filter((id) => /^glm-?5/i.test(id));
        } else if (provider === 'grok') {
          ids = ids.filter((id) => id.toLowerCase().includes('grok'));
        }

        const sliced = ids.slice(0, 40);
        if (sliced.length > 0) {
          const merged = Array.from(new Set([...sliced, ...entry.curatedModels]));
          modelsCache.set(provider, { ts: now, models: merged });
          return merged;
        }
      }
    } catch {
      // Return curated fallback list
    }
  }

  return entry.curatedModels;
}

async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  timeoutMs = 12000,
  retries = 2
): Promise<Response> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      // Never retry permanent client/auth/unsupported-model errors (4xx except 429)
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

function classifyHttpFailure(status: number, bodyText: string): {
  kind: ProviderErrorKind;
  permanent: boolean;
  rateLimited: boolean;
  summary: string;
} {
  const lower = bodyText.toLowerCase();
  const safeSnippet = bodyText
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\b(sk-or-v1-|sk-|nvapi-|xai-|AIza)[a-zA-Z0-9_\-]{12,}\b/g, '[REDACTED_KEY]')
    .replace(/(api[_-]?key["']?\s*[:=]\s*["']?)[^\s"',&}]+/gi, '$1[REDACTED]')
    .slice(0, 140);
  if (
    status === 401 ||
    status === 403 ||
    lower.includes('unauthorized') ||
    lower.includes('invalid api key') ||
    lower.includes('incorrect api key') ||
    lower.includes('api key not valid') ||
    lower.includes('authentication failed')
  ) {
    return {
      kind: 'auth',
      permanent: true,
      rateLimited: false,
      summary: `Authentication failed (HTTP ${status}): ${safeSnippet}`,
    };
  }
  if (
    status === 402 ||
    lower.includes('insufficient credits') ||
    lower.includes('insufficient balance') ||
    lower.includes('quota exceeded')
  ) {
    return {
      kind: 'quota',
      permanent: true,
      rateLimited: false,
      summary: `Insufficient balance or credits (HTTP ${status}): ${safeSnippet}`,
    };
  }
  if (status === 429 || lower.includes('rate limit') || lower.includes('too many requests')) {
    return { kind: 'rate_limit', permanent: false, rateLimited: true, summary: `Rate limited (HTTP ${status})` };
  }
  if (
    status === 404 ||
    (status === 400 &&
      (lower.includes('model') || lower.includes('not found') || lower.includes('does not exist') || lower.includes('unsupported')))
  ) {
    return {
      kind: 'invalid_model',
      permanent: true,
      rateLimited: false,
      summary: `Model unavailable or unsupported (HTTP ${status}): ${safeSnippet}`,
    };
  }
  if (status >= 500) {
    return { kind: 'server', permanent: false, rateLimited: false, summary: `Provider server error (HTTP ${status})` };
  }
  return { kind: 'server', permanent: false, rateLimited: false, summary: `HTTP ${status}: ${safeSnippet}` };
}

function recordProviderFailure(
  provider: ServerProviderId,
  message: string,
  kind: ProviderErrorKind
) {
  const st = stats[provider];
  st.errors += 1;
  st.consecutiveFailures += 1;
  st.lastError = message;
  if (kind === 'rate_limit') {
    st.rateLimitedCount += 1;
    st.circuitOpenUntilMs = Date.now() + 45_000;
    st.circuitOpenReason = 'rate_limit';
  } else if (kind === 'auth' || kind === 'quota') {
    // Pause repeated failing auth/billing retries cleanly without permanently blocking key updates
    st.circuitOpenUntilMs = Date.now() + 60_000;
    st.circuitOpenReason = kind;
  } else if (kind !== 'invalid_model' && st.consecutiveFailures >= 3) {
    // Invalid model may be kingdom-specific; do not trip circuit breaker for valid models on same provider
    st.circuitOpenUntilMs = Date.now() + 30_000;
    st.circuitOpenReason = kind;
  }
}

function recordProviderSuccess(provider: ServerProviderId, latencyMs: number, tokensUsed: number) {
  const st = stats[provider];
  const entry = PROVIDER_REGISTRY[provider];
  st.consecutiveFailures = 0;
  st.circuitOpenUntilMs = 0;
  st.circuitOpenReason = null;
  st.lastLatencyMs = latencyMs;
  st.lastError = null;
  st.totalTokens += tokensUsed;
  st.estimatedCostUsd = Number((st.estimatedCostUsd + tokensUsed * entry.costPerTokenUsd).toFixed(6));
}

function extractMessageContent(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const obj = data as {
    choices?: Array<{
      message?: { content?: string | null; reasoning_content?: string | null };
      text?: string | null;
    }>;
    output_text?: string | null;
  };
  const choice = obj.choices?.[0];
  const raw = choice?.message?.content ?? choice?.text ?? obj.output_text ?? '';
  if (typeof raw === 'string' && raw.trim().length > 0) return raw;
  const reasoning = choice?.message?.reasoning_content;
  return typeof reasoning === 'string' ? reasoning : '';
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const first = candidate.indexOf('{');
    const last = candidate.lastIndexOf('}');
    if (first >= 0 && last > first) {
      try {
        const sliced = JSON.parse(candidate.slice(first, last + 1));
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

export async function testProviderConnectivity(
  provider: ServerProviderId,
  model?: string
): Promise<{
  ok: boolean;
  latencyMs: number;
  model: string;
  message: string;
  errorKind?: ProviderErrorKind;
}> {
  const start = Date.now();
  const entry = PROVIDER_REGISTRY[provider];
  const chosenModel = (model && model.trim()) || entry.defaultModel;
  const apiKey = getProviderApiKey(provider);

  if (!isKeyConfigured(apiKey)) {
    const msg = `${entry.envVar} is not configured in server secrets.`;
    stats[provider].lastError = msg;
    return {
      ok: false,
      latencyMs: Date.now() - start,
      model: chosenModel,
      message: msg,
      errorKind: 'unconfigured',
    };
  }

  // Enforce strict GLM-5 identity: do not silently run non-GLM-5 identifiers on glm5 provider
  if (provider === 'glm5' && !/^glm-?5/i.test(chosenModel)) {
    const msg = `Model "${chosenModel}" is not a GLM-5 identifier; refusing silent substitution.`;
    return {
      ok: false,
      latencyMs: Date.now() - start,
      model: chosenModel,
      message: msg,
      errorKind: 'invalid_model',
    };
  }

  try {
    stats[provider].calls += 1;
    const payload: Record<string, unknown> = {
      model: chosenModel,
      messages: [
        { role: 'system', content: 'Respond strictly with a brief confirmation.' },
        { role: 'user', content: 'Reply with OK' },
      ],
      max_tokens: 64,
    };

    const res = await fetchWithTimeoutAndRetry(
      entry.chatCompletionsUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(entry.extraHeaders ?? {}),
        },
        body: JSON.stringify(payload),
      },
      12000,
      1
    );
    const latencyMs = Date.now() - start;

    if (!res.ok) {
      const txt = await res.text();
      const classified = classifyHttpFailure(res.status, txt);
      const msg = `${entry.displayName}: ${classified.summary}`;
      recordProviderFailure(provider, msg, classified.kind);
      return { ok: false, latencyMs, model: chosenModel, message: msg, errorKind: classified.kind };
    }

    const data = (await res.json()) as { usage?: { total_tokens?: number } };
    const text = extractMessageContent(data);
    if (!text) {
      const msg = `${entry.displayName} returned an empty response payload.`;
      recordProviderFailure(provider, msg, 'malformed');
      return { ok: false, latencyMs, model: chosenModel, message: msg, errorKind: 'malformed' };
    }

    const tokens = data.usage?.total_tokens ?? 24;
    recordProviderSuccess(provider, latencyMs, tokens);
    return {
      ok: true,
      latencyMs,
      model: chosenModel,
      message: `${entry.displayName} verified (${chosenModel})`,
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const isAbort = err instanceof Error && (err.name === 'AbortError' || err.message.toLowerCase().includes('abort'));
    const kind: ProviderErrorKind = isAbort ? 'timeout' : 'network';
    const msg = isAbort
      ? `${entry.displayName} connection timed out`
      : err instanceof Error
      ? `${entry.displayName}: ${err.message}`
      : `${entry.displayName} network error`;
    recordProviderFailure(provider, msg, kind);
    return { ok: false, latencyMs, model: chosenModel, message: msg, errorKind: kind };
  }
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
  permanentError?: boolean;
  errorKind?: ProviderErrorKind;
  cached?: boolean;
  error?: string;
}> {
  const now = Date.now();
  const entry = PROVIDER_REGISTRY[params.provider];
  const st = stats[params.provider];
  const chosenModel = (params.model && params.model.trim()) || entry.defaultModel;

  if (params.provider === 'glm5' && !/^glm-?5/i.test(chosenModel)) {
    return {
      ok: false,
      latencyMs: 0,
      permanentError: true,
      errorKind: 'invalid_model',
      error: `Model "${chosenModel}" is not a valid GLM-5 model identifier.`,
    };
  }

  if (st.circuitOpenUntilMs > now) {
    const waitSec = Math.ceil((st.circuitOpenUntilMs - now) / 1000);
    const reason = st.circuitOpenReason ?? 'rate_limit';
    return {
      ok: false,
      latencyMs: 0,
      rateLimited: reason === 'rate_limit',
      permanentError: reason === 'auth' || reason === 'quota',
      errorKind: reason,
      error: `${entry.displayName} circuit breaker open (${waitSec}s remaining${st.lastError ? ` — ${st.lastError}` : ''}); failing over cleanly.`,
    };
  }

  const dedupeKey = `${params.provider}:${chosenModel}:${JSON.stringify(params.context).slice(0, 600)}`;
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
      'You are the supreme AI leadership (Level 1) of a civilization in DYNASTIA. Routine local administration is already handled by your Level 2 Government Institutions and Level 3 Society. Decide ONE high-impact strategic action based on your kingdom state, government authority profile, institutional recommendations, economy, health, technology era, personality, resources, knownNeighbors, and strategicRecall (historical memories & bilateral trust/resentment). For diplomacy/war actions, set targetKingdomId to the exact neighbor id from knownNeighbors. Valid actions: construct_building, boost_agriculture, change_taxation, recruit_troops, research_tech, establish_trade, negotiate_alliance, demand_territory, declare_war, offer_peace, suppress_rebellion, expand_settlements, hold_steady. Output ONLY a raw valid JSON object (no markdown, no explanation outside JSON) matching {action, targetKingdomId?, buildingType?, taxRate?, discipline?, reasoning, edictTitle}. Keep reasoning under 25 words and edictTitle under 7 words.';
    const userPrompt = `Strategic national report:\n${JSON.stringify(params.context)}`;

    const apiKey = getProviderApiKey(params.provider);
    if (!isKeyConfigured(apiKey)) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        permanentError: true,
        errorKind: 'unconfigured' as ProviderErrorKind,
        error: `${entry.envVar} not configured on server`,
      };
    }

    const buildBody = (useResponseFormat: boolean) => {
      const needsThinkingRoom =
        params.provider === 'glm5' ||
        params.provider === 'nvidia' ||
        chosenModel.toLowerCase().includes('reasoning');
      const body: Record<string, unknown> = {
        model: chosenModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        max_tokens: needsThinkingRoom ? 900 : 350,
      };
      // Note: xAI grok-4-fast-reasoning & reasoning models can reject unsupported parameters; only send response_format json_object when safe
      if (useResponseFormat && !chosenModel.toLowerCase().includes('reasoning')) {
        body.response_format = { type: 'json_object' };
      }
      return body;
    };

    try {
      st.calls += 1;
      let res = await fetchWithTimeoutAndRetry(
        entry.chatCompletionsUrl,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
            ...(entry.extraHeaders ?? {}),
          },
          body: JSON.stringify(buildBody(entry.supportsResponseFormatJson)),
        },
        14000,
        2
      );

      // Compatibility retry if response_format is unsupported by a specific model endpoint
      if (res.status === 400 && entry.supportsResponseFormatJson) {
        const errBody = await res.text();
        if (errBody.toLowerCase().includes('response_format')) {
          res = await fetchWithTimeoutAndRetry(
            entry.chatCompletionsUrl,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
                ...(entry.extraHeaders ?? {}),
              },
              body: JSON.stringify(buildBody(false)),
            },
            14000,
            1
          );
        } else {
          const latencyMs = Date.now() - start;
          const classified = classifyHttpFailure(res.status, errBody);
          const msg = `${entry.displayName}: ${classified.summary}`;
          recordProviderFailure(params.provider, msg, classified.kind);
          return {
            ok: false,
            latencyMs,
            rateLimited: classified.rateLimited,
            permanentError: classified.permanent,
            errorKind: classified.kind,
            error: msg,
          };
        }
      }

      const latencyMs = Date.now() - start;
      if (!res.ok) {
        const errBody = await res.text();
        const classified = classifyHttpFailure(res.status, errBody);
        const msg = `${entry.displayName}: ${classified.summary}`;
        recordProviderFailure(params.provider, msg, classified.kind);
        return {
          ok: false,
          latencyMs,
          rateLimited: classified.rateLimited,
          permanentError: classified.permanent,
          errorKind: classified.kind,
          error: msg,
        };
      }

      const data = (await res.json()) as { usage?: { total_tokens?: number } };
      const content = extractMessageContent(data);
      const parsed = extractJsonObject(content);
      if (!parsed) {
        const msg = `Invalid JSON returned from ${entry.displayName}`;
        recordProviderFailure(params.provider, msg, 'malformed');
        return { ok: false, latencyMs, errorKind: 'malformed' as ProviderErrorKind, error: msg };
      }

      const tokensUsed = data.usage?.total_tokens ?? 320;
      recordProviderSuccess(params.provider, latencyMs, tokensUsed);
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
        estimatedCostUsd: Number((tokensUsed * entry.costPerTokenUsd).toFixed(6)),
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      const isAbort = err instanceof Error && (err.name === 'AbortError' || err.message.toLowerCase().includes('abort'));
      const kind: ProviderErrorKind = isAbort ? 'timeout' : 'network';
      const msg = isAbort
        ? `${entry.displayName} request timed out`
        : err instanceof Error
        ? `${entry.displayName}: ${err.message}`
        : `${entry.displayName} error`;
      recordProviderFailure(params.provider, msg, kind);
      return { ok: false, latencyMs, errorKind: kind, error: msg };
    }
  })();

  inflightRequests.set(dedupeKey, execPromise);
  try {
    return await execPromise;
  } finally {
    inflightRequests.delete(dedupeKey);
  }
}
