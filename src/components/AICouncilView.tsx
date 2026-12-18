import React, { useEffect, useState } from 'react';
import { DEFAULT_MODEL_BY_PROVIDER, ensureKingdomAIBudget } from '../engine/aiScheduler';
import { generateFallbackDecision, validateAndExecuteAIDecision } from '../engine/simulation';
import { AIDecisionStatus, AIProviderId, WorldState } from '../engine/types';
import { fetchProviderModels, requestKingdomAIDecision } from '../services/aiClient';
import { KingdomCrestSvg } from './HeraldrySvg';

interface AICouncilViewProps {
  world: WorldState;
  onUpdateWorld: (next: WorldState) => void;
}

const DEFAULT_PROVIDER_MODELS: Record<AIProviderId, string[]> = {
  openrouter: [
    'qwen/qwen-2.5-72b-instruct',
    'deepseek/deepseek-chat',
    'meta-llama/llama-3.3-70b-instruct',
    'anthropic/claude-3.7-sonnet',
  ],
  nvidia: [
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    'qwen/qwen4-35b-a3b',
    'nvidia/nemotron-3.5-bolt-e4b',
    'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
  ],
  grok: [
    'grok-3',
    'grok-3-mini',
    'grok-4',
    'grok-4-fast-non-reasoning',
    'grok-4-fast-reasoning',
  ],
  glm5: [
    'glm-5',
    'glm-5-turbo',
    'glm-5.1',
  ],
  local: ['dynastia-heuristic-v1'],
};

function statusBadgeClasses(status: AIDecisionStatus | 'historical'): string {
  switch (status) {
    case 'pending':
      return 'bg-primary-container text-on-primary-container border border-primary/40';
    case 'executed':
      return 'bg-success-container text-on-success-container border border-outline-variant';
    case 'rejected':
    case 'expired':
      return 'bg-error-container text-on-error-container border border-error/40';
    case 'historical':
      return 'bg-surface-container-high text-on-surface-variant border border-outline-variant';
  }
}

export const AICouncilView: React.FC<AICouncilViewProps> = ({ world, onUpdateWorld }) => {
  const [modelCatalog, setModelCatalog] = useState<Record<AIProviderId, string[]>>(DEFAULT_PROVIDER_MODELS);
  const [runningCouncil, setRunningCouncil] = useState(false);
  const [councilNotice, setCouncilNotice] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      fetchProviderModels('openrouter'),
      fetchProviderModels('nvidia'),
      fetchProviderModels('grok'),
      fetchProviderModels('glm5'),
    ]).then(([o, n, g, z]) => {
      if (!mounted) return;
      setModelCatalog((prev) => ({
        openrouter: o.length > 0 ? o : prev.openrouter,
        nvidia: n.length > 0 ? n : prev.nvidia,
        grok: g.length > 0 ? g : prev.grok,
        glm5: z.length > 0 ? z : prev.glm5,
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
      k.aiConfig.model = modelCatalog[patch.provider]?.[0] ?? DEFAULT_MODEL_BY_PROVIDER[patch.provider];
      k.aiConfig.enabled = patch.provider !== 'local';
      k.aiConfig.cooldownUntilYear = undefined;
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
    const liveCandidates = new Set(
      active
        .filter((k) => k.aiConfig.enabled && k.aiConfig.provider !== 'local')
        .slice(0, updated.aiSettings.maxAiCallsPerCycle)
        .map((k) => k.id)
    );

    let liveCount = 0;
    let fallbackCount = 0;

    for (const k of active) {
      if (liveCandidates.has(k.id)) {
        const res = await requestKingdomAIDecision(updated, k.id);
        const exec = validateAndExecuteAIDecision(updated, k.id, res.decision, res.source);
        updated = exec.world;
        const km = updated.kingdoms.find((item) => item.id === k.id);
        if (km) {
          km.aiConfig.lastError = res.error;
          const budget = ensureKingdomAIBudget(km, updated.year);
          budget.lastConsultReason = 'Manual Council Convocation';
          if (!res.usedFallback) {
            km.aiConfig.lastValidDecision = res.decision;
            budget.callsThisDecade += 1;
            budget.lastConsultedYear = updated.year;
            budget.tokensUsed += res.tokensUsed;
            budget.estimatedCostUsd = Number((budget.estimatedCostUsd + res.estimatedCostUsd).toFixed(5));
          } else if (res.rateLimited || res.permanentError) {
            km.aiConfig.cooldownUntilYear = updated.year + 4;
          }
        }
        if (res.usedFallback) {
          fallbackCount += 1;
          updated.aiSettings.totalFallbackCalls += 1;
        } else {
          liveCount += 1;
          updated.aiSettings.totalApiCalls += 1;
        }
      } else {
        const fallback = generateFallbackDecision(updated, k.id);
        const exec = validateAndExecuteAIDecision(updated, k.id, fallback, 'local');
        updated = exec.world;
        const km = updated.kingdoms.find((item) => item.id === k.id);
        if (km) {
          km.aiConfig.lastError = undefined;
        }
        fallbackCount += 1;
        updated.aiSettings.totalFallbackCalls += 1;
      }
    }

    onUpdateWorld(updated);
    setRunningCouncil(false);
    setCouncilNotice(
      `AI Council cycle completed in ${updated.year} A.F.: ${liveCount} live provider decisions, ${fallbackCount} local heuristic decisions.`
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
            Assign OpenRouter, NVIDIA, Grok (xAI), GLM-5 (Z.ai), or local heuristic AI models to each ruler and audit active vs. historical edicts.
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
          const pending = k.aiConfig.pendingDecision;
          const isHistorical =
            !pending &&
            world.year - k.aiConfig.lastDecisionYear > world.aiSettings.decisionIntervalYears;
          const displayStatus = pending
            ? 'pending'
            : k.aiConfig.lastDecisionStatus ?? 'executed';
          const history = k.aiConfig.decisionHistory ?? [];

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
                    disabled={k.aiConfig.provider === 'local'}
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
                    <option value="openrouter">OpenRouter</option>
                    <option value="nvidia">NVIDIA</option>
                    <option value="grok">Grok (xAI)</option>
                    <option value="glm5">GLM-5 (Z.ai)</option>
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

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-on-surface-variant bg-surface-container-low border border-outline-variant/60 rounded px-2.5 py-1.5">
                <span>
                  Budget: {k.aiConfig.budget?.callsThisDecade ?? 0}/{k.aiConfig.budget?.maxCallsPerDecade ?? 4} calls/10y · {(k.aiConfig.budget?.tokensUsed ?? 0).toLocaleString()} tok
                </span>
                <span>
                  Failover: {(k.aiConfig.secondaryProvider ?? world.aiSettings.secondaryProvider ?? 'local').toUpperCase()} · {k.institutions?.authorityProfile?.replace('_', ' ') ?? 'standard'}
                </span>
              </div>

              <div className="bg-surface-container-low border border-outline-variant rounded p-3 text-xs flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-label font-semibold text-primary">
                    Edict: {pending ? pending.edictTitle : k.aiConfig.lastActionSummary}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 rounded-sm font-label text-[11px] font-semibold uppercase ${statusBadgeClasses(
                        displayStatus
                      )}`}
                    >
                      {displayStatus}
                    </span>
                    {isHistorical && (
                      <span
                        className={`px-1.5 py-0.5 rounded-sm font-label text-[11px] font-semibold uppercase ${statusBadgeClasses(
                          'historical'
                        )}`}
                      >
                        Historical
                      </span>
                    )}
                    <span className="font-mono text-on-surface-variant tabular-nums">
                      Year {pending ? pending.issuedYear : k.aiConfig.lastDecisionYear} A.F.
                    </span>
                  </div>
                </div>
                <p className="text-on-surface-variant italic">
                  {pending ? pending.reasoning : k.aiConfig.lastReasoning}
                </p>
                {(pending?.outcomeNote || k.aiConfig.lastOutcomeNote) && (
                  <p className="font-mono text-[11px] text-secondary">
                    Outcome: {pending ? pending.outcomeNote : k.aiConfig.lastOutcomeNote}
                    {pending?.expiresYear ? ` (Expires ${pending.expiresYear} A.F.)` : ''}
                  </p>
                )}
                {k.aiConfig.lastError && (
                  <p className="text-xs text-secondary mt-0.5">Note: {k.aiConfig.lastError}</p>
                )}
              </div>

              {history.length > 1 && (
                <div className="border-t border-outline-variant/60 pt-2 flex flex-col gap-1">
                  <span className="font-label text-[11px] uppercase tracking-wider text-on-surface-variant">
                    Recent Decision Log
                  </span>
                  {history.slice(1, 4).map((rec) => (
                    <div
                      key={rec.id}
                      className="flex items-center justify-between gap-2 text-[11px] text-on-surface-variant"
                    >
                      <span className="truncate">
                        <span className="font-mono text-secondary">{rec.issuedYear} A.F.</span> · {rec.edictTitle}
                      </span>
                      <span
                        className={`px-1.5 py-0.2 rounded-sm font-label text-[10px] uppercase shrink-0 ${statusBadgeClasses(
                          rec.status === 'executed' && world.year - rec.issuedYear > world.aiSettings.decisionIntervalYears
                            ? 'historical'
                            : rec.status
                        )}`}
                      >
                        {rec.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </section>
    </div>
  );
};
