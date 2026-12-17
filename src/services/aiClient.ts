import { buildScopedKingdomPromptContext, generateFallbackDecision } from '../engine/simulation';
import { AIDecision, AIProviderId, WorldState } from '../engine/types';

export interface ProviderStatusInfo {
  configured: boolean;
  defaultModel: string;
  calls: number;
  errors: number;
  lastLatencyMs: number | null;
  lastError: string | null;
}

export type ProvidersStatusMap = Record<'openrouter' | 'nvidia', ProviderStatusInfo>;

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

export async function requestKingdomAIDecision(
  world: WorldState,
  kingdomId: string
): Promise<{ decision: AIDecision; usedFallback: boolean; source: AIProviderId; error?: string }> {
  const k = world.kingdoms.find((item) => item.id === kingdomId);
  if (!k || k.status === 'collapsed') {
    return { decision: generateFallbackDecision(world, kingdomId), usedFallback: true, source: 'local' };
  }

  const provider = k.aiConfig.provider;
  if (!k.aiConfig.enabled || (provider !== 'openrouter' && provider !== 'nvidia')) {
    return { decision: generateFallbackDecision(world, kingdomId), usedFallback: true, source: 'local' };
  }

  if (isBrowserOffline()) {
    return {
      decision: generateFallbackDecision(world, kingdomId),
      usedFallback: true,
      source: 'local',
      error: 'Offline mode: used local heuristic strategy.',
    };
  }

  const context = buildScopedKingdomPromptContext(world, kingdomId);
  if (!context) {
    return { decision: generateFallbackDecision(world, kingdomId), usedFallback: true, source: 'local' };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 11000);
    const res = await fetch('/api/ai/ruler-decision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        provider,
        model: k.aiConfig.model,
        context,
      }),
    });
    clearTimeout(timer);
    if (res.status === 429) {
      return {
        decision: generateFallbackDecision(world, kingdomId),
        usedFallback: true,
        source: 'local',
        error: 'Rate limit reached; used local heuristic strategy.',
      };
    }
    const data = (await res.json()) as {
      ok: boolean;
      decision?: Partial<AIDecision>;
      error?: string;
    };
    if (data.ok && data.decision && typeof data.decision.action === 'string') {
      return {
        decision: {
          action: data.decision.action,
          targetKingdomId: data.decision.targetKingdomId,
          buildingType: data.decision.buildingType,
          taxRate: data.decision.taxRate,
          discipline: data.decision.discipline,
          reasoning: String(data.decision.reasoning || 'Strategic royal decree.'),
          edictTitle: String(data.decision.edictTitle || 'Royal Decree'),
        },
        usedFallback: false,
        source: provider,
      };
    }
    return {
      decision: generateFallbackDecision(world, kingdomId),
      usedFallback: true,
      source: 'local',
      error: data.error || 'AI provider returned invalid response; using local fallback.',
    };
  } catch (err) {
    return {
      decision: generateFallbackDecision(world, kingdomId),
      usedFallback: true,
      source: 'local',
      error: err instanceof Error ? err.message : 'AI endpoint unreachable; using local fallback.',
    };
  }
}
