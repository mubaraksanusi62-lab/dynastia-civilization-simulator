import { onAuthStateChanged, User } from 'firebase/auth';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AICouncilView } from './components/AICouncilView';
import { AppShell, NavTab, SimSpeed } from './components/AppShell';
import { CitizensView } from './components/CitizensView';
import { DiplomacyView } from './components/DiplomacyView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GodModeView } from './components/GodModeView';
import { KingdomDetailsView } from './components/KingdomDetailsView';
import { MilitaryView } from './components/MilitaryView';
import { SettingsView } from './components/SettingsView';
import { TechnologyView } from './components/TechnologyView';
import { TitleMenuView } from './components/TitleMenuView';
import { WorldChronicleView } from './components/WorldChronicleView';
import { WorldGenView } from './components/WorldGenView';
import { WorldMapView } from './components/WorldMapView';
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
  listCloudWorlds,
  listLocalWorlds,
  loadCloudWorld,
  loadLocalWorld,
  SavedWorldSummary,
  saveWorldLocally,
  saveWorldToCloud,
} from './services/worldPersistence';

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

  const [world, setWorld] = useState<WorldState>(() => generateWorld(DEFAULT_WORLD_CONFIG));
  const [screenMode, setScreenMode] = useState<'title' | 'world-gen' | 'playing'>(
    autostart ? 'playing' : 'title'
  );
  const [activeTab, setActiveTab] = useState<NavTab>('world');
  const [speed, setSpeed] = useState<SimSpeed>(autostart ? 1 : 0);
  const [selectedKingdomId, setSelectedKingdomId] = useState<string>('');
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
  const aiBusyRef = useRef<boolean>(false);

  const resolvedKingdomId = useMemo(() => {
    if (world.kingdoms.some((k) => k.id === selectedKingdomId)) return selectedKingdomId;
    return world.kingdoms.find((k) => k.status !== 'collapsed')?.id ?? world.kingdoms[0]?.id ?? '';
  }, [world.kingdoms, selectedKingdomId]);

  // Sync body dataset state for playability telemetry
  useEffect(() => {
    if (screenMode !== 'playing') {
      document.body.dataset.state = 'title';
    } else {
      document.body.dataset.state = speed === 0 ? 'paused' : 'playing';
    }
  }, [screenMode, speed]);

  // Boot Firestore connection check & Auth listener
  useEffect(() => {
    testFirestoreConnection();
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser && nextUser.emailVerified) {
        try {
          const cloud = await listCloudWorlds();
          setSavedCloudWorlds(cloud);
        } catch {
          setSavedCloudWorlds([]);
        }
      } else {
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

  const runAICycle = useCallback(async (snapshot: WorldState) => {
    if (aiBusyRef.current) return;
    aiBusyRef.current = true;
    try {
      const active = snapshot.kingdoms.filter((k) => k.status !== 'collapsed');
      const liveCandidates = active
        .filter((k) => k.aiConfig.enabled && k.aiConfig.provider !== 'local')
        .slice(0, snapshot.aiSettings.maxAiCallsPerCycle);
      const liveSet = new Set(liveCandidates.map((k) => k.id));

      const results = await Promise.all(
        active.map(async (k) => {
          if (liveSet.has(k.id)) {
            const res = await requestKingdomAIDecision(snapshot, k.id);
            return { kingdomId: k.id, ...res };
          }
          return {
            kingdomId: k.id,
            decision: generateFallbackDecision(snapshot, k.id),
            usedFallback: true,
            error: undefined,
          };
        })
      );

      setWorld((latest) => {
        let next = latest;
        for (const r of results) {
          const exec = validateAndExecuteAIDecision(next, r.kingdomId, r.decision);
          next = exec.world;
          const km = next.kingdoms.find((item) => item.id === r.kingdomId);
          if (km) {
            km.aiConfig.lastError = r.error;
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
      if (stepped.year % stepped.aiSettings.decisionIntervalYears === 0) {
        queueMicrotask(() => {
          runAICycle(stepped);
        });
      }
      if (stepped.tickCount % 15 === 0) {
        queueMicrotask(() => {
          saveWorldLocally(stepped);
          setSavedLocalWorlds(listLocalWorlds());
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
    setWorld(fresh);
    setSelectedKingdomId(fresh.kingdoms[0]?.id ?? '');
    setScreenMode('playing');
    setActiveTab('world');
    setSpeed(1);
  }, []);

  const handleStartCustomWorld = useCallback((generated: WorldState) => {
    setWorld(generated);
    setSelectedKingdomId(generated.kingdoms[0]?.id ?? '');
    saveWorldLocally(generated);
    setSavedLocalWorlds(listLocalWorlds());
    setScreenMode('playing');
    setActiveTab('world');
    setSpeed(1);
  }, []);

  const handleQuickSave = useCallback(() => {
    saveWorldLocally(worldRef.current);
    setSavedLocalWorlds(listLocalWorlds());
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
      const loaded = source === 'cloud' ? await loadCloudWorld(id) : loadLocalWorld(id);
      if (loaded) {
        setWorld(loaded);
        setSelectedKingdomId(loaded.kingdoms[0]?.id ?? '');
        setScreenMode('playing');
        setActiveTab('world');
        setSpeed(0);
        flashSaveStatus(`Loaded ${loaded.config.name}`);
      }
    },
    [flashSaveStatus]
  );

  const handleDeleteWorld = useCallback(
    async (id: string, source: 'local' | 'cloud') => {
      if (source === 'cloud') {
        await deleteCloudWorld(id);
        setSavedCloudWorlds(await listCloudWorlds());
      } else {
        deleteLocalWorld(id);
        setSavedLocalWorlds(listLocalWorlds());
      }
    },
    []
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
    );
  }

  return (
    <AppShell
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

      {activeTab === 'kingdoms' && (
        <KingdomDetailsView
          world={world}
          selectedKingdomId={resolvedKingdomId}
          onSelectKingdom={setSelectedKingdomId}
          onUpdateWorld={setWorld}
          onOpenCitizensForKingdom={(kId) => {
            setCitizenKingdomFilter(kId);
            setActiveTab('citizens');
          }}
        />
      )}

      {activeTab === 'citizens' && (
        <CitizensView
          world={world}
          initialKingdomFilter={citizenKingdomFilter}
          selectedCitizenId={selectedCitizenId}
          onSelectCitizen={setSelectedCitizenId}
        />
      )}

      {activeTab === 'diplomacy' && (
        <DiplomacyView
          world={world}
          selectedKingdomId={resolvedKingdomId}
          onUpdateWorld={setWorld}
        />
      )}

      {activeTab === 'military' && (
        <MilitaryView world={world} onUpdateWorld={setWorld} />
      )}

      {activeTab === 'technology' && (
        <TechnologyView
          world={world}
          selectedKingdomId={resolvedKingdomId}
          onSelectKingdom={setSelectedKingdomId}
          onUpdateWorld={setWorld}
        />
      )}

      {activeTab === 'chronicle' && <WorldChronicleView world={world} />}

      {activeTab === 'god-mode' && (
        <GodModeView
          world={world}
          selectedKingdomId={resolvedKingdomId}
          speed={speed}
          onChangeSpeed={setSpeed}
          onUpdateWorld={setWorld}
        />
      )}

      {activeTab === 'ai-council' && (
        <AICouncilView world={world} onUpdateWorld={setWorld} />
      )}

      {activeTab === 'settings' && (
        <SettingsView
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
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DynastiaAppInner />
    </ErrorBoundary>
  );
}
