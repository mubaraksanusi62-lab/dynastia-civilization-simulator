import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { DEFAULT_MODEL_BY_PROVIDER } from '../engine/aiScheduler';
import { AIProviderId, WorldState } from '../engine/types';
import {
  fetchProvidersStatus,
  ProvidersStatusMap,
  testProviderConnection,
} from '../services/aiClient';
import { signInWithGoogle, signOutUser } from '../services/firebase';
import { SavedWorldSummary } from '../services/worldPersistence';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  world: WorldState;
  user: User | null;
  savedLocalWorlds: SavedWorldSummary[];
  savedCloudWorlds: SavedWorldSummary[];
  onUpdateWorld: (next: WorldState) => void;
  onSaveLocal: () => void;
  onSaveCloud: () => Promise<void>;
  onLoadWorld: (id: string, source: 'local' | 'cloud') => Promise<void>;
  onDeleteWorld: (id: string, source: 'local' | 'cloud') => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  world,
  user,
  savedLocalWorlds,
  savedCloudWorlds,
  onUpdateWorld,
  onSaveLocal,
  onSaveCloud,
  onLoadWorld,
  onDeleteWorld,
}) => {
  const [providerStatus, setProviderStatus] = useState<ProvidersStatusMap | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; latencyMs: number; message: string } | undefined>
  >({});
  const [testingProvider, setTestingProvider] = useState<string | null>(null);
  const [cloudNotice, setCloudNotice] = useState<string | null>(null);
  const isOnline = useOnlineStatus();
  const { isInstalled } = usePWAInstall();

  useEffect(() => {
    if (isOnline) {
      fetchProvidersStatus().then(setProviderStatus);
    }
  }, [isOnline]);

  const handleTest = async (provider: Exclude<AIProviderId, 'local'>) => {
    setTestingProvider(provider);
    const res = await testProviderConnection(provider);
    setTestResults((prev) => ({ ...prev, [provider]: res }));
    setTestingProvider(null);
    fetchProvidersStatus().then(setProviderStatus);
  };

  const updateAISettings = (patch: Partial<WorldState['aiSettings']>) => {
    const next = structuredClone(world);
    next.aiSettings = { ...next.aiSettings, ...patch };
    onUpdateWorld(next);
  };

  const handleGoogleLogin = async () => {
    setCloudNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setCloudNotice(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  };

  const handleCloudSaveClick = async () => {
    setCloudNotice(null);
    try {
      await onSaveCloud();
      setCloudNotice('World saved to Cloud Firestore.');
    } catch (err) {
      setCloudNotice(err instanceof Error ? err.message : 'Cloud save failed.');
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            Simulation Settings, Providers &amp; Saves
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            Configure AI decision pacing, verify server-managed AI providers, and manage local or cloud world saves.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton variant="primary" />
          {isInstalled && (
            <span className="px-2.5 py-1 rounded bg-success-container text-on-success-container font-label text-xs font-semibold">
              Installed App Mode
            </span>
          )}
        </div>
      </div>

      {/* Server AI Provider Status (No Secrets Exposed) */}
      <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
        <div>
          <h2 className="font-headline text-lg font-semibold text-primary">
            Server-Managed AI Providers
          </h2>
          <p className="text-xs text-on-surface-variant">
            Credentials are read exclusively on the backend from environment secrets. If a provider is unavailable, kingdoms seamlessly fall back to local strategy logic.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {(
            [
              { id: 'openrouter', title: 'OpenRouter' },
              { id: 'nvidia', title: 'NVIDIA NIM' },
              { id: 'grok', title: 'Grok (xAI)' },
              { id: 'glm5', title: 'GLM-5 (Z.ai)' },
            ] as const
          ).map((item) => {
            const info = providerStatus?.[item.id];
            const test = testResults[item.id];
            return (
              <div
                key={item.id}
                className="bg-surface-container-low border border-outline-variant rounded p-3.5 flex flex-col justify-between gap-2.5"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-headline text-base font-semibold text-on-surface">
                      {item.title}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-sm font-label text-xs font-semibold ${
                        info?.configured
                          ? 'bg-success-container text-on-success-container'
                          : 'bg-surface-container-high text-on-surface-variant'
                      }`}
                    >
                      {info?.configured ? 'Configured' : 'Not Configured'}
                    </span>
                  </div>
                  <div className="text-xs font-mono text-secondary mt-1 truncate">
                    Default: {info?.defaultModel ?? '—'}
                  </div>
                  {info && (
                    <div className="text-[11px] font-mono text-on-surface-variant mt-1 tabular-nums">
                      Calls: {info.calls} · 429s: {info.rateLimitedCount ?? 0} · Tokens: {(info.totalTokens ?? 0).toLocaleString()} (${(info.estimatedCostUsd ?? 0).toFixed(4)})
                    </div>
                  )}
                  {test && (
                    <div
                      className={`text-xs mt-1.5 ${
                        test.ok ? 'text-on-success-container' : 'text-error'
                      }`}
                    >
                      {test.ok ? `Connected (${test.latencyMs} ms)` : test.message}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={testingProvider === item.id}
                  onClick={() => handleTest(item.id)}
                  className="w-full py-1.5 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface disabled:opacity-50"
                >
                  {testingProvider === item.id ? 'Testing...' : 'Test Connection'}
                </button>
              </div>
            );
          })}

          <div className="bg-surface-container-low border border-outline-variant rounded p-3.5 flex flex-col justify-between gap-2.5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-headline text-base font-semibold text-on-surface">
                  Local Heuristic AI
                </span>
                <span className="px-2 py-0.5 rounded-sm font-label text-xs font-semibold bg-success-container text-on-success-container">
                  Automatic Fallback
                </span>
              </div>
              <div className="text-xs font-mono text-secondary mt-1 truncate">
                Engine: dynastia-heuristic-v1
              </div>
              <p className="text-xs text-on-surface-variant mt-1.5">
                Offline-ready strategic ruler logic used automatically when cloud providers are unconfigured or rate-limited.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* AI Pacing & Budget Controls */}
      <section className="bg-surface-container border border-outline-variant rounded-lg p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <label htmlFor="ai-interval" className="block font-label text-xs text-on-surface-variant mb-1">
            AI Decision Interval (Years)
          </label>
          <input
            id="ai-interval"
            type="number"
            min={1}
            max={25}
            value={world.aiSettings.decisionIntervalYears}
            onChange={(e) =>
              updateAISettings({ decisionIntervalYears: Math.max(1, Math.min(25, Number(e.target.value) || 3)) })
            }
            className="w-full bg-surface-container-high border border-outline-variant rounded px-3 py-1.5 font-mono text-sm text-on-surface"
          />
        </div>

        <div>
          <label htmlFor="ai-cap" className="block font-label text-xs text-on-surface-variant mb-1">
            Max Live AI Calls Per Cycle
          </label>
          <input
            id="ai-cap"
            type="number"
            min={1}
            max={16}
            value={world.aiSettings.maxAiCallsPerCycle}
            onChange={(e) =>
              updateAISettings({ maxAiCallsPerCycle: Math.max(1, Math.min(16, Number(e.target.value) || 3)) })
            }
            className="w-full bg-surface-container-high border border-outline-variant rounded px-3 py-1.5 font-mono text-sm text-on-surface"
          />
        </div>

        <div>
          <label htmlFor="ai-secondary-provider" className="block font-label text-xs text-on-surface-variant mb-1">
            Secondary Failover Provider
          </label>
          <select
            id="ai-secondary-provider"
            value={world.aiSettings.secondaryProvider ?? 'local'}
            onChange={(e) => {
              const sec = e.target.value as AIProviderId;
              updateAISettings({
                secondaryProvider: sec,
                secondaryModel: DEFAULT_MODEL_BY_PROVIDER[sec],
              });
            }}
            className="w-full bg-surface-container-high border border-outline-variant rounded px-3 py-1.5 font-mono text-sm text-on-surface"
          >
            <option value="nvidia">NVIDIA NIM</option>
            <option value="openrouter">OpenRouter</option>
            <option value="grok">Grok (xAI)</option>
            <option value="glm5">GLM-5 (Z.ai)</option>
            <option value="local">Local Heuristic Only</option>
          </select>
        </div>

        <div className="bg-surface-container-low border border-outline-variant rounded p-3 flex flex-col justify-center">
          <div className="text-xs font-label text-on-surface-variant">Session Telemetry &amp; Budget</div>
          <div className="font-mono text-sm text-primary tabular-nums mt-0.5">
            {world.aiSettings.totalApiCalls} Live API · {world.aiSettings.totalFallbackCalls} Local
          </div>
          <div className="font-mono text-[11px] text-on-surface-variant tabular-nums">
            {world.kingdoms
              .reduce((s, k) => s + (k.aiConfig.budget?.tokensUsed ?? 0), 0)
              .toLocaleString()}{' '}
            tokens · $
            {world.kingdoms
              .reduce((s, k) => s + (k.aiConfig.budget?.estimatedCostUsd ?? 0), 0)
              .toFixed(4)}
          </div>
        </div>
      </section>

      {/* Cloud Authentication & Saved Worlds Manager */}
      <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-outline-variant">
          <div>
            <h2 className="font-headline text-lg font-semibold text-primary">
              World Persistence &amp; Cloud Sync
            </h2>
            <p className="text-xs text-on-surface-variant">
              {user
                ? `Signed in as ${user.displayName || user.email} (Cloud Firestore active).`
                : 'Playing with automatic browser LocalStorage saves. Sign in with Google for cross-device Cloud Firestore saves.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSaveLocal}
              className="px-3 py-1.5 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface"
            >
              Save Locally
            </button>
            {user ? (
              <>
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={handleCloudSaveClick}
                  className="px-3 py-1.5 rounded bg-primary text-on-primary text-xs font-label font-semibold disabled:opacity-50"
                >
                  {isOnline ? 'Save to Cloud' : 'Cloud Offline'}
                </button>
                <button
                  type="button"
                  onClick={() => signOutUser()}
                  className="px-3 py-1.5 rounded bg-surface-container-high border border-outline-variant text-xs font-label text-on-surface-variant"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!isOnline}
                onClick={handleGoogleLogin}
                className="px-3 py-1.5 rounded bg-primary text-on-primary text-xs font-label font-semibold disabled:opacity-50"
              >
                {isOnline ? 'Sign In with Google' : 'Sign In (Offline)'}
              </button>
            )}
          </div>
        </div>

        {cloudNotice && <div className="text-xs text-primary">{cloudNotice}</div>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <h3 className="font-label text-xs uppercase tracking-wider text-secondary mb-2">
              Local Browser Chronicles ({savedLocalWorlds.length})
            </h3>
            <div className="flex flex-col gap-2">
              {savedLocalWorlds.map((w) => (
                <div
                  key={w.id}
                  className="bg-surface-container-low border border-outline-variant rounded p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-on-surface truncate">{w.name}</div>
                    <div className="font-mono text-xs text-on-surface-variant tabular-nums">
                      Year {w.year} · {w.kingdomCount} Kingdoms
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onLoadWorld(w.id, 'local')}
                      className="px-2.5 py-1 rounded bg-primary-container text-on-primary-container text-xs font-label font-semibold"
                    >
                      Load
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteWorld(w.id, 'local')}
                      aria-label={`Delete local world ${w.name}`}
                      className="px-2 py-1 rounded bg-surface-container-high text-xs text-error"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
              {savedLocalWorlds.length === 0 && (
                <p className="text-xs text-on-surface-variant">No locally saved worlds yet.</p>
              )}
            </div>
          </div>

          <div>
            <h3 className="font-label text-xs uppercase tracking-wider text-secondary mb-2">
              Cloud Firestore Chronicles ({savedCloudWorlds.length})
            </h3>
            <div className="flex flex-col gap-2">
              {savedCloudWorlds.map((w) => (
                <div
                  key={w.id}
                  className="bg-surface-container-low border border-outline-variant rounded p-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-on-surface truncate">{w.name}</div>
                    <div className="font-mono text-xs text-on-surface-variant tabular-nums">
                      Year {w.year} · {w.kingdomCount} Kingdoms
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onLoadWorld(w.id, 'cloud')}
                      className="px-2.5 py-1 rounded bg-primary-container text-on-primary-container text-xs font-label font-semibold"
                    >
                      Load
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteWorld(w.id, 'cloud')}
                      aria-label={`Delete cloud world ${w.name}`}
                      className="px-2 py-1 rounded bg-surface-container-high text-xs text-error"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
              {savedCloudWorlds.length === 0 && (
                <p className="text-xs text-on-surface-variant">
                  {user ? 'No cloud chronicles saved yet.' : 'Sign in to view cloud saves.'}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
