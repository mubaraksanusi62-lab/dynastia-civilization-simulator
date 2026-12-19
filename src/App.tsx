import { onAuthStateChanged, User } from 'firebase/auth';
import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell, NavTab, SimSpeed } from './components/AppShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { TitleMenuView } from './components/TitleMenuView';
import { WorldMapView } from './components/WorldMapView';
import { ensureKingdomAIBudget, evaluateLeadershipConsultation } from './engine/aiScheduler';
import {
  generateFallbackDecision,
  stepSimulation,
  validateAndExecuteAIDecision,
} from './engine/simulation';
import { WorldConfig, WorldState } from './engine/types';
import { generateWorld } from './engine/worldGen';
import { requestKingdomAIDecision } from './services/aiClient';
import { auth, testFirestoreConnection } from './services/firebase';
import {
  deleteCloudWorld,
  deleteLocalWorld,
  getActiveWorldSession,
  listCloudWorlds,
  listLocalWorlds,
  loadCloudWorld,
  loadLocalWorld,
  SavedWorldSummary,
  saveWorldLocally,
  saveWorldToCloud,
  setActiveWorldSession,
} from './services/worldPersistence';

const AICouncilView = lazy(() =>
  import('./components/AICouncilView').then((m) => ({ default: m.AICouncilView }))
);
const CitizensView = lazy(() =>
  import('./components/CitizensView').then((m) => ({ default: m.CitizensView }))
);
const DiplomacyView = lazy(() =>
  import('./components/DiplomacyView').then((m) => ({ default: m.DiplomacyView }))
);
const EconomyDashboardView = lazy(() =>
  import('./components/EconomyDashboardView').then((m) => ({ default: m.EconomyDashboardView }))
);
const PopulationView = lazy(() =>
  import('./components/PopulationView').then((m) => ({ default: m.PopulationView }))
);
const GodModeView = lazy(() =>
  import('./components/GodModeView').then((m) => ({ default: m.GodModeView }))
);
const HistoricalMemoryView = lazy(() =>
  import('./components/HistoricalMemoryView').then((m) => ({ default: m.HistoricalMemoryView }))
);
const KingdomDetailsView = lazy(() =>
  import('./components/KingdomDetailsView').then((m) => ({ default: m.KingdomDetailsView }))
);
const MilitaryView = lazy(() =>
  import('./components/MilitaryView').then((m) => ({ default: m.MilitaryView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const TechnologyView = lazy(() =>
  import('./components/TechnologyView').then((m) => ({ default: m.TechnologyView }))
);
const WorldChronicleView = lazy(() =>
  import('./components/WorldChronicleView').then((m) => ({ default: m.WorldChronicleView }))
);
const WorldGenView = lazy(() =>
  import('./components/WorldGenView').then((m) => ({ default: m.WorldGenView }))
);

const ViewLoadingFallback: React.FC = () => (
  <div className="flex-1 flex items-center justify-center p-8 text-xs font-mono text-on-surface-variant">
    Loading chronicle view...
  </div>
);

const DEFAULT_WORLD_CONFIG: WorldConfig = {
  name: 'Aethelgard',
  seed: 'AE-8841',
  size: 'standard',
  kingdomCount: 7,
  terrain: 'continental',
  climate: 'temperate',
  resources: 'balanced',
  populationScale: 4,
  startingTechLevel: 4,
  eventFrequency: 'dynamic',
};

function DynastiaAppInner() {
  const autostart = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  }, []);

  const initialRestored = useMemo(() => {
    if (autostart) return null;
    const activeSession = getActiveWorldSession();
    if (activeSession?.source === 'local') {
      return loadLocalWorld(activeSession.id);
    }
    return null;
  }, [autostart]);

  const [world, setWorld] = useState<WorldState>(() => initialRestored ?? generateWorld(DEFAULT_WORLD_CONFIG));
  const [screenMode, setScreenMode] = useState<'title' | 'world-gen' | 'playing'>(
    autostart || initialRestored ? 'playing' : 'title'
  );
  const [activeTab, setActiveTab] = useState<NavTab>('world');
  const [speed, setSpeed] = useState<SimSpeed>(autostart ? 1 : 0);
  const [selectedKingdomId, setSelectedKingdomId] = useState<string>(() => initialRestored?.kingdoms[0]?.id ?? '');
  const [selectedCitizenId, setSelectedCitizenId] = useState<string | null>(null);
  const [citizenKingdomFilter, setCitizenKingdomFilter] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [savedLocalWorlds, setSavedLocalWorlds] = useState<SavedWorldSummary[]>(() =>
    listLocalWorlds()
  );
  const [savedCloudWorlds, setSavedCloudWorlds] = useState<SavedWorldSummary[]>([]);
  const [saveStatusText, setSaveStatusText] = useState<string | null>(null);

  const worldRef = useRef<WorldState>(world);
  worldRef.current = world;
  const activeWorldIdRef = useRef<string>(world.id);
  activeWorldIdRef.current = world.id;
  const aiBusyRef = useRef<boolean>(false);

  const resolvedKingdomId = useMemo(() => {
    if (world.kingdoms.some((k) => k.id === selectedKingdomId)) return selectedKingdomId;
    return world.kingdoms.find((k) => k.status !== 'collapsed')?.id ?? world.kingdoms[0]?.id ?? '';
  }, [world.kingdoms, selectedKingdomId]);

  useEffect(() => {
    if (screenMode !== 'playing') {
      document.body.dataset.state = 'title';
    } else {
      document.body.dataset.state = speed === 0 ? 'paused' : 'playing';
    }
  }, [screenMode, speed]);

  // Persist current playing world safely on unload, pagehide, and Android app backgrounding
  useEffect(() => {
    const flushLocalSave = () => {
      if (screenMode === 'playing' && worldRef.current) {
        saveWorldLocally(worldRef.current);
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushLocalSave();
      }
    };
    window.addEventListener('beforeunload', flushLocalSave);
    window.addEventListener('pagehide', flushLocalSave);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', flushLocalSave);
      window.removeEventListener('pagehide', flushLocalSave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [screenMode]);

  // Auth listener & gated Firestore connection check (skip remote calls when signed out or offline)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser && nextUser.emailVerified && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        try {
          const online = await testFirestoreConnection();
          if (!online) {
            setSavedCloudWorlds([]);
            return;
          }
          const cloud = await listCloudWorlds();
          setSavedCloudWorlds(cloud);
        } catch {
          setSavedCloudWorlds([]);
        }
      } else if (!nextUser) {
        setSavedCloudWorlds([]);
      }
    });
    return () => unsub();
  }, []);

  const flashSaveStatus = useCallback((msg: string) => {
    setSaveStatusText(msg);
    window.setTimeout(() => {
      setSaveStatusText((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const activateWorld = useCallback(
    (nextWorld: WorldState, startSpeed: SimSpeed, notice?: string) => {
      const cloned = structuredClone(nextWorld);
      activeWorldIdRef.current = cloned.id;
      aiBusyRef.current = false;

      setSpeed(startSpeed);
      setWorld(cloned);
      setSelectedKingdomId(cloned.kingdoms.find((k) => k.status !== 'collapsed')?.id ?? cloned.kingdoms[0]?.id ?? '');
      setSelectedCitizenId(null);
      setCitizenKingdomFilter(null);
      setScreenMode('playing');
      setActiveTab('world');

      saveWorldLocally(cloned);
      setSavedLocalWorlds(listLocalWorlds());
      setActiveWorldSession(cloned.id, 'local');
      if (notice) flashSaveStatus(notice);
    },
    [flashSaveStatus]
  );

  const runAICycle = useCallback(async (snapshot: WorldState) => {
    if (aiBusyRef.current) return;
    if (activeWorldIdRef.current !== snapshot.id) return;
    aiBusyRef.current = true;
    try {
      const active = snapshot.kingdoms.filter((k) => k.status !== 'collapsed');
      const isScheduledInterval = snapshot.year % Math.max(1, snapshot.aiSettings.decisionIntervalYears) === 0;

      const evalMap = new Map(
        active.map((k) => [k.id, evaluateLeadershipConsultation(snapshot, k)])
      );
      const liveCandidates = active
        .filter((k) => evalMap.get(k.id)?.shouldCallAI)
        .slice(0, snapshot.aiSettings.maxAiCallsPerCycle);
      const liveSet = new Set(liveCandidates.map((k) => k.id));

      const results = await Promise.all(
        active
          .filter((k) => liveSet.has(k.id) || isScheduledInterval)
          .map(async (k) => {
            const consult = evalMap.get(k.id)!;
            if (liveSet.has(k.id)) {
              const res = await requestKingdomAIDecision(snapshot, k.id);
              return {
                kingdomId: k.id,
                ...res,
                consultedCloud: true,
                consultReason: consult.reason,
              };
            }
            return {
              kingdomId: k.id,
              decision: generateFallbackDecision(snapshot, k.id),
              usedFallback: true,
              source: 'local' as const,
              tokensUsed: 0,
              estimatedCostUsd: 0,
              rateLimited: false,
              error: undefined,
              consultedCloud: false,
              consultReason: consult.reason,
            };
          })
      );

      // Abort if user switched worlds while requests were in flight
      if (activeWorldIdRef.current !== snapshot.id) return;

      setWorld((latest) => {
        if (latest.id !== snapshot.id) return latest;
        let next = latest;
        for (const r of results) {
          const exec = validateAndExecuteAIDecision(next, r.kingdomId, r.decision, r.source);
          next = exec.world;
          const km = next.kingdoms.find((item) => item.id === r.kingdomId);
          if (km) {
            km.aiConfig.lastError = r.error;
            if (!r.usedFallback) {
              km.aiConfig.lastValidDecision = r.decision;
            }
            const budget = ensureKingdomAIBudget(km, next.year);
            budget.lastConsultReason = r.consultReason;
            if (r.consultedCloud && !r.usedFallback) {
              budget.callsThisDecade += 1;
              budget.lastConsultedYear = next.year;
              budget.tokensUsed += r.tokensUsed;
              budget.estimatedCostUsd = Number((budget.estimatedCostUsd + r.estimatedCostUsd).toFixed(5));
            } else if (r.rateLimited || r.permanentError) {
              km.aiConfig.cooldownUntilYear = next.year + 4;
            }
          }
          if (r.usedFallback) {
            next.aiSettings.totalFallbackCalls += 1;
          } else {
            next.aiSettings.totalApiCalls += 1;
          }
        }
        return next;
      });
    } finally {
      aiBusyRef.current = false;
    }
  }, []);

  const advanceOneYear = useCallback(() => {
    setWorld((prev) => {
      const stepped = stepSimulation(prev);
      const isScheduled = stepped.year % Math.max(1, stepped.aiSettings.decisionIntervalYears) === 0;
      const hasEmergencyConsult = stepped.kingdoms.some(
        (k) => k.status !== 'collapsed' && evaluateLeadershipConsultation(stepped, k).shouldCallAI
      );
      if (isScheduled || hasEmergencyConsult) {
        queueMicrotask(() => {
          runAICycle(stepped);
        });
      }
      if (stepped.tickCount % 10 === 0) {
        queueMicrotask(() => {
          if (activeWorldIdRef.current === stepped.id) {
            saveWorldLocally(stepped);
            setSavedLocalWorlds(listLocalWorlds());
          }
        });
      }
      return stepped;
    });
  }, [runAICycle]);

  // Simulation loop interval
  useEffect(() => {
    if (screenMode !== 'playing' || speed === 0) return;
    const ms =
      speed === 10 ? 180 : speed === 5 ? 420 : speed === 2 ? 900 : 1600;
    const timer = window.setInterval(() => {
      advanceOneYear();
    }, ms);
    return () => window.clearInterval(timer);
  }, [screenMode, speed, advanceOneYear]);

  const handleStartDefaultWorld = useCallback(() => {
    const fresh = generateWorld(DEFAULT_WORLD_CONFIG);
    activateWorld(fresh, 1, `Started ${fresh.config.name}`);
  }, [activateWorld]);

  const handleStartCustomWorld = useCallback(
    (generated: WorldState) => {
      activateWorld(generated, 1, `Created ${generated.config.name}`);
    },
    [activateWorld]
  );

  const handleQuickSave = useCallback(() => {
    saveWorldLocally(worldRef.current);
    setSavedLocalWorlds(listLocalWorlds());
    setActiveWorldSession(worldRef.current.id, 'local');
    flashSaveStatus('Saved locally');
  }, [flashSaveStatus]);

  const handleSaveCloud = useCallback(async () => {
    await saveWorldToCloud(worldRef.current);
    const cloud = await listCloudWorlds();
    setSavedCloudWorlds(cloud);
    flashSaveStatus('Synced to Cloud');
  }, [flashSaveStatus]);

  const handleLoadWorld = useCallback(
    async (id: string, source: 'local' | 'cloud') => {
      try {
        // Save current playing world to its own ID slot before switching away
        if (screenMode === 'playing' && worldRef.current && worldRef.current.id !== id) {
          saveWorldLocally(worldRef.current);
        }
        const loaded = source === 'cloud' ? await loadCloudWorld(id) : loadLocalWorld(id);
        if (loaded) {
          activateWorld(loaded, 0, `Loaded ${loaded.config.name}`);
        }
      } catch (err) {
        flashSaveStatus(err instanceof Error ? err.message : 'Unable to load world');
      }
    },
    [activateWorld, flashSaveStatus, screenMode]
  );

  const handleDeleteWorld = useCallback(
    async (id: string, source: 'local' | 'cloud') => {
      try {
        if (source === 'cloud') {
          await deleteCloudWorld(id);
          setSavedCloudWorlds(await listCloudWorlds());
        } else {
          deleteLocalWorld(id);
          setSavedLocalWorlds(listLocalWorlds());
        }
      } catch (err) {
        flashSaveStatus(err instanceof Error ? err.message : 'Unable to delete world');
      }
    },
    [flashSaveStatus]
  );

  if (screenMode === 'title') {
    const combinedSaves = [...savedCloudWorlds, ...savedLocalWorlds];
    return (
      <TitleMenuView
        onStartDefaultWorld={handleStartDefaultWorld}
        onOpenWorldGen={() => setScreenMode('world-gen')}
        savedWorlds={combinedSaves}
        onLoadSavedWorld={(summary) => handleLoadWorld(summary.id, summary.source)}
      />
    );
  }

  if (screenMode === 'world-gen' || activeTab === 'world-gen') {
    return (
      <Suspense fallback={<ViewLoadingFallback />}>
        <WorldGenView
          onBack={() => {
            if (screenMode === 'world-gen') {
              setScreenMode('title');
            } else {
              setActiveTab('world');
            }
          }}
          onStartWorld={handleStartCustomWorld}
        />
      </Suspense>
    );
  }

  return (
    <AppShell
      key={world.id}
      activeTab={activeTab}
      onSelectTab={(tab) => setActiveTab(tab)}
      world={world}
      speed={speed}
      onChangeSpeed={setSpeed}
      onStepOneYear={advanceOneYear}
      onQuickSave={handleQuickSave}
      saveStatusText={saveStatusText}
    >
      {activeTab === 'world' && (
        <WorldMapView
          key={`map_${world.id}`}
          world={world}
          speed={speed}
          selectedKingdomId={resolvedKingdomId}
          onSelectKingdom={setSelectedKingdomId}
          onInspectKingdom={(id) => {
            setSelectedKingdomId(id);
            setActiveTab('kingdoms');
          }}
          onInterveneKingdom={(id) => {
            setSelectedKingdomId(id);
            setActiveTab('god-mode');
          }}
          onNavigateSubView={(tab) => setActiveTab(tab)}
        />
      )}

      <Suspense fallback={<ViewLoadingFallback />}>
        {activeTab === 'kingdoms' && (
          <KingdomDetailsView
            key={`king_${world.id}`}
            world={world}
            selectedKingdomId={resolvedKingdomId}
            onSelectKingdom={setSelectedKingdomId}
            onUpdateWorld={setWorld}
            onOpenCitizensForKingdom={(kId) => {
              setCitizenKingdomFilter(kId);
              setActiveTab('citizens');
            }}
            onOpenMemoryForKingdom={(kId) => {
              setSelectedKingdomId(kId);
              setActiveTab('memory');
            }}
            onOpenEconomyForKingdom={(kId) => {
              setSelectedKingdomId(kId);
              setActiveTab('economy');
            }}
          />
        )}

        {activeTab === 'economy' && (
          <EconomyDashboardView
            key={`econ_${world.id}`}
            world={world}
            selectedKingdomId={resolvedKingdomId}
            onSelectKingdom={setSelectedKingdomId}
            onUpdateWorld={setWorld}
          />
        )}

        {activeTab === 'demographics' && (
          <PopulationView
            key={`demo_${world.id}`}
            world={world}
            selectedKingdomId={resolvedKingdomId}
            onSelectKingdom={setSelectedKingdomId}
            onUpdateWorld={setWorld}
          />
        )}

        {activeTab === 'citizens' && (
          <CitizensView
            key={`cit_${world.id}`}
            world={world}
            initialKingdomFilter={citizenKingdomFilter}
            selectedCitizenId={selectedCitizenId}
            onSelectCitizen={setSelectedCitizenId}
          />
        )}

        {activeTab === 'diplomacy' && (
          <DiplomacyView
            key={`dip_${world.id}`}
            world={world}
            selectedKingdomId={resolvedKingdomId}
            onUpdateWorld={setWorld}
          />
        )}

        {activeTab === 'military' && (
          <MilitaryView key={`mil_${world.id}`} world={world} onUpdateWorld={setWorld} />
        )}

        {activeTab === 'technology' && (
          <TechnologyView
            key={`tech_${world.id}`}
            world={world}
            selectedKingdomId={resolvedKingdomId}
            onSelectKingdom={setSelectedKingdomId}
            onUpdateWorld={setWorld}
          />
        )}

        {activeTab === 'chronicle' && <WorldChronicleView key={`chr_${world.id}`} world={world} />}

        {activeTab === 'memory' && (
          <HistoricalMemoryView
            key={`mem_${world.id}`}
            world={world}
            selectedKingdomId={resolvedKingdomId}
            onSelectKingdom={setSelectedKingdomId}
          />
        )}

        {activeTab === 'god-mode' && (
          <GodModeView
            key={`god_${world.id}`}
            world={world}
            selectedKingdomId={resolvedKingdomId}
            speed={speed}
            onChangeSpeed={setSpeed}
            onUpdateWorld={setWorld}
          />
        )}

        {activeTab === 'ai-council' && (
          <AICouncilView key={`ai_${world.id}`} world={world} onUpdateWorld={setWorld} />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            key={`set_${world.id}`}
            world={world}
            user={user}
            savedLocalWorlds={savedLocalWorlds}
            savedCloudWorlds={savedCloudWorlds}
            onUpdateWorld={setWorld}
            onSaveLocal={handleQuickSave}
            onSaveCloud={handleSaveCloud}
            onLoadWorld={handleLoadWorld}
            onDeleteWorld={handleDeleteWorld}
          />
        )}
      </Suspense>
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DynastiaAppInner />
      <OfflineIndicator />
    </ErrorBoundary>
  );
}
