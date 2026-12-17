import React, { useEffect, useState } from 'react';
import { validateAndExecuteAIDecision } from '../engine/simulation';
import { AIProviderId, WorldState } from '../engine/types';
import { fetchProviderModels, requestKingdomAIDecision } from '../services/aiClient';
import { KingdomCrestSvg } from './HeraldrySvg';

interface AICouncilViewProps {
  world: WorldState;
  onUpdateWorld: (next: WorldState) => void;
}

const DEFAULT_PROVIDER_MODELS: Record<AIProviderId, string[]> = {
  gemini: ['gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
  openrouter: [
    'google/gemini-2.5-flash',
    'anthropic/claude-3.5-haiku',
    'meta-llama/llama-3.3-70b-instruct',
    'deepseek/deepseek-chat',
  ],
  nvidia: ['meta/llama-3.1-70b-instruct', 'mistralai/mistral-large-2-instruct', 'nvidia/nemotron-4-340b-instruct'],
  local: ['deterministic-fallback-v1'],
};

export const AICouncilView: React.FC<AICouncilViewProps> = ({ world, onUpdateWorld }) => {
  const [modelCatalog, setModelCatalog] = useState<Record<AIProviderId, string[]>>(DEFAULT_PROVIDER_MODELS);
  const [runningCouncil, setRunningCouncil] = useState(false);
  const [councilNotice, setCouncilNotice] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetchProviderModels('gemini'),
      fetchProviderModels('openrouter'),
      fetchProviderModels('nvidia'),
    ]).then(([g, o, n]) => {
      if (!mounted) return;
      setModelCatalog((prev) => ({
        gemini: g.length > 0 ? g : prev.gemini,
        openrouter: o.length > 0 ? o : prev.openrouter,
        nvidia: n.length > 0 ? n : prev.nvidia,
        local: prev.local,
      }));
    });
    return () => {
      mounted = false;
    };
  }, []);

  const updateKingdomAI = (
    kingdomId: string,
    patch: Partial<{ provider: AIProviderId; model: string; enabled: boolean }>
  ) => {
    const next = structuredClone(world);
    const k = next.kingdoms.find((item) => item.id === kingdomId);
    if (!k) return;
    if (patch.provider !== undefined) {
      k.aiConfig.provider = patch.provider;
      k.aiConfig.model = modelCatalog[patch.provider]?.[0] ?? 'deterministic-fallback-v1';
      k.aiConfig.enabled = patch.provider !== 'local';
    }
    if (patch.model !== undefined) {
      k.aiConfig.model = patch.model;
    }
    if (patch.enabled !== undefined) {
      k.aiConfig.enabled = patch.enabled;
    }
    onUpdateWorld(next);
  };

  const handleConveneCouncil = async () => {
    if (runningCouncil) return;
    setRunningCouncil(true);
    setCouncilNotice(null);

    let updated = structuredClone(world);
    const active = updated.kingdoms.filter((k) => k.status !== 'collapsed');
    let liveCount = 0;
    let fallbackCount = 0;

    for (const k of active.slice(0, updated.aiSettings.maxAiCallsPerCycle)) {
      const res = await requestKingdomAIDecision(updated, k.id);
      const exec = validateAndExecuteAIDecision(updated, k.id, res.decision);
      updated = exec.world;
      const km = updated.kingdoms.find((item) => item.id === k.id);
      if (km) {
        km.aiConfig.lastError = res.error;
      }
      if (res.usedFallback) {
        fallbackCount += 1;
        updated.aiSettings.totalFallbackCalls += 1;
      } else {
        liveCount += 1;
        updated.aiSettings.totalApiCalls += 1;
      }
    }

    onUpdateWorld(updated);
    setRunningCouncil(false);
    setCouncilNotice(
      `AI Council cycle completed: ${liveCount} live provider decisions, ${fallbackCount} deterministic fallback decisions.`
    );
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            AI Sovereign Council
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            Assign independent AI providers and models to each kingdom&apos;s ruler and inspect their reasoning.
          </p>
        </div>

        <button
          type="button"
          disabled={runningCouncil}
          onClick={handleConveneCouncil}
          className="px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-semibold uppercase tracking-wider disabled:opacity-60 flex items-center gap-1.5 whitespace-nowrap"
        >
          <span className="material-symbols-outlined text-base" aria-hidden="true">
            psychology
          </span>
          {runningCouncil ? 'Convening Council...' : 'Convene AI Council Now'}
        </button>
      </div>

      {councilNotice && (
        <div
          role="status"
          className="bg-surface-container-high border border-primary/40 rounded px-4 py-2.5 text-xs sm:text-sm text-on-surface"
        >
          {councilNotice}
        </div>
      )}

      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {world.kingdoms.map((k) => {
          const models = modelCatalog[k.aiConfig.provider] ?? DEFAULT_PROVIDER_MODELS.local;
          return (
            <div
              key={k.id}
              className={`bg-surface-container border rounded-lg p-4 flex flex-col gap-3 ${
                k.status === 'collapsed' ? 'border-outline-variant/50 opacity-60' : 'border-outline-variant'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <KingdomCrestSvg
                    emblem={k.emblem}
                    color={k.color}
                    secondaryColor={k.secondaryColor}
                    className="w-11 h-11 shrink-0"
                  />
                  <div className="min-w-0">
                    <h2 className="font-headline text-lg font-semibold text-on-surface truncate">
                      {k.name}
                    </h2>
                    <p className="text-xs text-on-surface-variant truncate">
                      {k.ruler.title} {k.ruler.name} · {k.ruler.personality} ({k.ruler.age}y)
                    </p>
                  </div>
                </div>

                <label className="flex items-center gap-1.5 text-xs font-label text-on-surface-variant cursor-pointer">
                  <input
                    type="checkbox"
                    checked={k.aiConfig.enabled}
                    onChange={(e) => updateKingdomAI(k.id, { enabled: e.target.checked })}
                    className="accent-primary"
                  />
                  Active AI
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-label text-xs text-on-surface-variant mb-1">
                    Provider
                  </label>
                  <select
                    aria-label={`AI Provider for ${k.name}`}
                    value={k.aiConfig.provider}
                    onChange={(e) => updateKingdomAI(k.id, { provider: e.target.value as AIProviderId })}
                    className="w-full bg-surface-container-high border border-outline-variant rounded px-2.5 py-1.5 text-xs text-on-surface"
                  >
                    <option value="gemini">Google Gemini</option>
                    <option value="openrouter">OpenRouter</option>
                    <option value="nvidia">NVIDIA</option>
                    <option value="local">Local Fallback</option>
                  </select>
                </div>

                <div>
                  <label className="block font-label text-xs text-on-surface-variant mb-1">
                    Model ID
                  </label>
                  <select
                    aria-label={`Model preset for ${k.name}`}
                    value={models.includes(k.aiConfig.model) ? k.aiConfig.model : '__custom__'}
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') {
                        updateKingdomAI(k.id, { model: e.target.value });
                      }
                    }}
                    className="w-full bg-surface-container-high border border-outline-variant rounded px-2.5 py-1.5 text-xs text-on-surface"
                  >
                    {models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                    {!models.includes(k.aiConfig.model) && (
                      <option value="__custom__">{k.aiConfig.model}</option>
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-label text-xs text-on-surface-variant mb-1">
                  Custom Model Identifier
                </label>
                <input
                  type="text"
                  value={k.aiConfig.model}
                  onChange={(e) => updateKingdomAI(k.id, { model: e.target.value })}
                  aria-label={`Custom model ID for ${k.name}`}
                  className="w-full bg-surface-container-low border border-outline-variant rounded px-2.5 py-1.5 font-mono text-xs text-on-surface"
                />
              </div>

              <div className="bg-surface-container-low border border-outline-variant rounded p-3 text-xs flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="font-label font-semibold text-primary">
                    Edict: {k.aiConfig.lastActionSummary}
                  </span>
                  <span className="font-mono text-on-surface-variant tabular-nums">
                    Year {k.aiConfig.lastDecisionYear} A.F.
                  </span>
                </div>
                <p className="text-on-surface-variant italic">{k.aiConfig.lastReasoning}</p>
                {k.aiConfig.lastError && (
                  <p className="text-xs text-secondary mt-0.5">Note: {k.aiConfig.lastError}</p>
                )}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
};
