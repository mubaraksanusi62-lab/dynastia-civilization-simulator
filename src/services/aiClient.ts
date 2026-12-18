import {
  buildContextSignature,
  getEligibleFailoverChain,
  validateStructuredDecisionJson,
} from '../engine/aiScheduler';
import { buildScopedKingdomPromptContext, generateFallbackDecision } from '../engine/simulation';
import { AIDecision, AIProviderId, WorldState } from '../engine/types';

export interface ProviderStatusInfo {
  configured: boolean;
  defaultModel: string;
  calls: number;
  errors: number;
  rateLimitedCount?: number;
  consecutiveFailures?: number;
  circuitOpenUntilMs?: number;
  totalTokens?: number;
  estimatedCostUsd?: number;
  lastLatencyMs: number | null;
  lastError: string | null;
}

export type ProvidersStatusMap = Partial<Record<Exclude<AIProviderId, 'local'>, ProviderStatusInfo>>;

const clientCache = new Map<string, { year: number; decision: AIDecision; source: AIProviderId }>();

function isBrowserOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export async function fetchProvidersStatus(): Promise<ProvidersStatusMap | null> {
  if (isBrowserOffline()) return null;
  try {
    const res = await fetch('/api/ai/providers/status');
    if (!res.ok) return null;
    const data = (await res.json()) as { providers: ProvidersStatusMap };
    return data.providers;
  } catch {
    return null;
  }
}

export async function fetchProviderModels(provider: Exclude<AIProviderId, 'local'>): Promise<string[]> {
  if (isBrowserOffline()) return [];
  try {
    const res = await fetch(`/api/ai/models/${provider}`);
    if (!res.ok) return [];
    const data = (await res.json()) as { models?: string[] };
    return data.models ?? [];
  } catch {
    return [];
  }
}

export async function testProviderConnection(
  provider: Exclude<AIProviderId, 'local'>,
  model?: string
): Promise<{ ok: boolean; latencyMs: number; model: string; message: string }> {
  if (isBrowserOffline()) {
    return {
      ok: false,
      latencyMs: 0,
      model: model || '',
      message: 'Device is offline. Reconnect to test cloud AI providers.',
    };
  }
  try {
    const res = await fetch('/api/ai/providers/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider, model }),
    });
    return (await res.json()) as { ok: boolean; latencyMs: number; model: string; message: string };
  } catch (err) {
    return {
      ok: false,
      latencyMs: 0,
      model: model || '',
      message: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export interface KingdomAIDecisionResult {
  decision: AIDecision;
  usedFallback: boolean;
  source: AIProviderId;
  tokensUsed: number;
  estimatedCostUsd: number;
  usedSecondary?: boolean;
  rateLimited?: boolean;
  permanentError?: boolean;
  error?: string;
}

export async function requestKingdomAIDecision(
  world: WorldState,
  kingdomId: string
): Promise<KingdomAIDecisionResult> {
  const k = world.kingdoms.find((item) => item.id === kingdomId);
  if (!k || k.status === 'collapsed') {
    return {
      decision: generateFallbackDecision(world, kingdomId),
      usedFallback: true,
      source: 'local',
      tokensUsed: 0,
      estimatedCostUsd: 0,
    };
  }

  const failoverChain = getEligibleFailoverChain(k, world);
  if (failoverChain.length === 0) {
    return {
      decision: generateFallbackDecision(world, kingdomId),
      usedFallback: true,
      source: 'local',
      tokensUsed: 0,
      estimatedCostUsd: 0,
    };
  }

  if (isBrowserOffline()) {
    return {
      decision: generateFallbackDecision(world, kingdomId),
      usedFallback: true,
      source: 'local',
      tokensUsed: 0,
      estimatedCostUsd: 0,
      error: 'Offline mode: Level 2 institutions and local strategic fallback active.',
    };
  }

  // Deduplication cache check so identical strategic states aren't re-queried rapidly
  const signature = buildContextSignature(world, k);
  const cached = clientCache.get(signature);
  if (cached && world.year - cached.year < 2) {
    return {
      decision: cached.decision,
      usedFallback: cached.source === 'local',
      source: cached.source,
      tokensUsed: 0,
      estimatedCostUsd: 0,
    };
  }

  const context = buildScopedKingdomPromptContext(world, kingdomId);
  if (!context) {
    return {
      decision: generateFallbackDecision(world, kingdomId),
      usedFallback: true,
      source: 'local',
      tokensUsed: 0,
      estimatedCostUsd: 0,
    };
  }

  const errors: string[] = [];
  let sawRateLimit = false;
  let sawPermanentError = false;

  // Step 1 & 2: Primary provider -> Configurable Secondary provider
  for (let i = 0; i < failoverChain.length; i++) {
    const attempt = failoverChain[i];
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      const res = await fetch('/api/ai/ruler-decision', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          provider: attempt.provider,
          model: attempt.model,
          context,
        }),
      });
      clearTimeout(timer);

      if (res.status === 429) {
        sawRateLimit = true;
        errors.push(`${attempt.provider} rate-limited (429)`);
        continue;
      }

      const data = (await res.json()) as {
        ok: boolean;
        decision?: unknown;
        tokensUsed?: number;
        estimatedCostUsd?: number;
        rateLimited?: boolean;
        permanentError?: boolean;
        error?: string;
      };
      if (data.rateLimited) sawRateLimit = true;
      if (data.permanentError) sawPermanentError = true;

      const validated = data.ok ? validateStructuredDecisionJson(data.decision) : null;
      if (validated) {
        clientCache.set(signature, { year: world.year, decision: validated, source: attempt.provider });
        if (clientCache.size > 120) {
          const oldest = clientCache.keys().next().value;
          if (oldest) clientCache.delete(oldest);
        }
        return {
          decision: validated,
          usedFallback: false,
          source: attempt.provider,
          tokensUsed: data.tokensUsed ?? 0,
          estimatedCostUsd: data.estimatedCostUsd ?? 0,
          usedSecondary: i > 0,
          error: i > 0 ? `Primary failed; succeeded via secondary ${attempt.provider}.` : undefined,
        };
      }
      errors.push(data.error || `${attempt.provider} invalid JSON response`);
    } catch (err) {
      errors.push(err instanceof Error ? `${attempt.provider}: ${err.message}` : `${attempt.provider} network error`);
    }
  }

  // Step 3: Local strategic fallback (never freeze or starve the realm)
  const localDecision = generateFallbackDecision(world, kingdomId);
  if (localDecision && localDecision.action) {
    return {
      decision: localDecision,
      usedFallback: true,
      source: 'local',
      tokensUsed: 0,
      estimatedCostUsd: 0,
      rateLimited: sawRateLimit,
      permanentError: sawPermanentError,
      error: `${errors.join(' -> ')}; governed seamlessly via local strategy.`,
    };
  }

  // Step 4: Last-valid-policy continuity
  const lastValid = k.aiConfig.lastValidDecision ?? {
    action: 'hold_steady',
    reasoning: 'Maintaining last validated policy continuity.',
    edictTitle: 'Policy Continuity',
  };
  return {
    decision: lastValid,
    usedFallback: true,
    source: 'local',
    tokensUsed: 0,
    estimatedCostUsd: 0,
    rateLimited: sawRateLimit,
    permanentError: sawPermanentError,
    error: `${errors.join(' -> ')}; maintained last valid policy continuity.`,
  };
}
