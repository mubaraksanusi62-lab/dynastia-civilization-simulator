import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_MODEL_BY_PROVIDER, ensureKingdomAIBudget } from '../engine/aiScheduler';
import { ensureDemographics } from '../engine/demographics';
import { ensureEconomy } from '../engine/economy';
import { ensureHealth } from '../engine/health';
import { ensureLivingEconomy } from '../engine/livingEconomy';
import { markCollapsedCounterpartsInWorld, syncWorldMemoriesBaseline } from '../engine/memory';
import { ensureMilitaryExtended } from '../engine/military';
import { ensureInstitutions, ensurePolitics } from '../engine/politics';
import { ensureKingdomStockpiles, initializeWorldMarketPrices, seedProvinceDeposits } from '../engine/resources';
import { SeededRNG } from '../engine/rng';
import { syncKingdomCapitals } from '../engine/simulation';
import { ensureSociety } from '../engine/society';
import { ensureTechState, syncLegacyTechFromTree } from '../engine/tech';
import { AIDecisionRecord, AIProviderId, WorldState } from '../engine/types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

export interface SavedWorldSummary {
  id: string;
  name: string;
  seed: string;
  year: number;
  kingdomCount: number;
  totalPopulation: number;
  saveVersion: number;
  updatedAt: string;
  source: 'local' | 'cloud';
}

const LOCAL_INDEX_KEY = 'dynastia_local_worlds_index_v1';
const LOCAL_WORLD_PREFIX = 'dynastia_world_v1_';
const ACTIVE_SESSION_KEY = 'dynastia_active_session_v1';

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'world_default';
}

function isAllowedProvider(value: unknown): value is AIProviderId {
  return (
    value === 'openrouter' ||
    value === 'nvidia' ||
    value === 'grok' ||
    value === 'glm5' ||
    value === 'local'
  );
}

/**
 * Safely migrates legacy saves (e.g. removed Gemini provider or missing decision lifecycle fields)
 * without ever silently assigning paid providers or leaking state across worlds.
 */
export function migrateWorldState(raw: WorldState): WorldState {
  const world = structuredClone(raw);

  const rawDefaultProv = (world.aiSettings?.defaultProvider as unknown) ?? 'local';
  const safeDefaultProvider: AIProviderId = isAllowedProvider(rawDefaultProv) ? rawDefaultProv : 'local';
  const defaultModel = DEFAULT_MODEL_BY_PROVIDER[safeDefaultProvider];

  const rawSecondaryProv = world.aiSettings?.secondaryProvider as unknown;
  const safeSecondaryProvider: AIProviderId | undefined = isAllowedProvider(rawSecondaryProv)
    ? rawSecondaryProv
    : undefined;

  world.aiSettings = {
    decisionIntervalYears: world.aiSettings?.decisionIntervalYears ?? 3,
    maxAiCallsPerCycle: world.aiSettings?.maxAiCallsPerCycle ?? 3,
    defaultProvider: safeDefaultProvider,
    defaultModel:
      safeDefaultProvider === 'local' || !world.aiSettings?.defaultModel || world.aiSettings.defaultModel.toLowerCase().includes('gemini')
        ? defaultModel
        : world.aiSettings.defaultModel,
    secondaryProvider: safeSecondaryProvider,
    secondaryModel:
      safeSecondaryProvider && world.aiSettings?.secondaryModel && !world.aiSettings.secondaryModel.toLowerCase().includes('gemini')
        ? world.aiSettings.secondaryModel
        : safeSecondaryProvider
        ? DEFAULT_MODEL_BY_PROVIDER[safeSecondaryProvider]
        : undefined,
    narratorModel:
      !world.aiSettings?.narratorModel || world.aiSettings.narratorModel.toLowerCase().includes('gemini')
        ? defaultModel
        : world.aiSettings.narratorModel,
    totalApiCalls: Number(world.aiSettings?.totalApiCalls ?? 0),
    totalFallbackCalls: Number(world.aiSettings?.totalFallbackCalls ?? 0),
  };

  for (const k of world.kingdoms ?? []) {
    const rawProv = k.aiConfig?.provider as unknown;
    const wasRemovedProvider = !isAllowedProvider(rawProv);
    const provider: AIProviderId = isAllowedProvider(rawProv) ? rawProv : 'local';
    const model =
      provider === 'local' || !k.aiConfig?.model || k.aiConfig.model.toLowerCase().includes('gemini')
        ? DEFAULT_MODEL_BY_PROVIDER[provider]
        : k.aiConfig.model;

    const existingHistory = Array.isArray(k.aiConfig?.decisionHistory) ? k.aiConfig.decisionHistory : [];
    const fallbackHistory: AIDecisionRecord[] =
      existingHistory.length > 0
        ? existingHistory.map((d) => ({
            ...d,
            source: isAllowedProvider(d.source) ? d.source : 'local',
          }))
        : [
            {
              id: `dec_mig_${k.id}_${k.aiConfig?.lastDecisionYear ?? world.year}`,
              action: 'hold_steady',
              edictTitle: k.aiConfig?.lastActionSummary || 'Royal Administration',
              reasoning: k.aiConfig?.lastReasoning || 'Continuing sovereign governance.',
              issuedYear: k.aiConfig?.lastDecisionYear ?? world.year,
              resolvedYear: k.aiConfig?.lastDecisionYear ?? world.year,
              status: k.aiConfig?.lastDecisionStatus ?? 'executed',
              outcomeNote: k.aiConfig?.lastOutcomeNote || 'Recorded in state archives.',
              source: provider,
            },
          ];

    k.aiConfig = {
      provider,
      model,
      secondaryProvider: isAllowedProvider(k.aiConfig?.secondaryProvider) ? k.aiConfig.secondaryProvider : undefined,
      secondaryModel:
        k.aiConfig?.secondaryModel && !k.aiConfig.secondaryModel.toLowerCase().includes('gemini')
          ? k.aiConfig.secondaryModel
          : undefined,
      enabled: provider === 'local' ? false : Boolean(k.aiConfig?.enabled),
      lastDecisionYear: k.aiConfig?.lastDecisionYear ?? world.year,
      lastDecisionStatus: k.aiConfig?.lastDecisionStatus ?? 'executed',
      lastReasoning: k.aiConfig?.lastReasoning ?? 'Prioritizing realm stability.',
      lastActionSummary: k.aiConfig?.lastActionSummary ?? 'Royal Administration',
      lastOutcomeNote: k.aiConfig?.lastOutcomeNote,
      pendingDecision: k.aiConfig?.pendingDecision ?? null,
      decisionHistory: fallbackHistory,
      lastError: wasRemovedProvider
        ? 'Migrated from deprecated Gemini provider to Local Fallback; select OpenRouter, NVIDIA, Grok, or GLM-5 to enable cloud AI.'
        : k.aiConfig?.lastError,
      consecutiveFailures: k.aiConfig?.consecutiveFailures ?? 0,
      cooldownUntilYear: k.aiConfig?.cooldownUntilYear,
      lastValidDecision: k.aiConfig?.lastValidDecision,
      budget: k.aiConfig?.budget,
      lastAuthorityReview: k.aiConfig?.lastAuthorityReview,
    };

    const owned = (world.territories ?? []).filter((t) => t.ownerId === k.id);
    ensureKingdomAIBudget(k, world.year);
    ensureKingdomStockpiles(k);
    ensureTechState(k);
    syncLegacyTechFromTree(k);
    ensureSociety(k, owned);
    ensureInstitutions(k, owned);
    ensurePolitics(k, world.year);
    ensureMilitaryExtended(k);
    ensureEconomy(k);
    ensureHealth(k);
    ensureDemographics(k, owned, world.year);
    ensureLivingEconomy(k, owned, world.year, { isMigration: true });
  }

  const depRng = new SeededRNG(`${world.config?.seed ?? 'AE'}_mig_dep`);
  for (const t of world.territories ?? []) {
    if (!t.deposits || t.deposits.length === 0) {
      t.deposits = seedProvinceDeposits(t, world.config?.resources ?? 'balanced', depRng);
    }
  }
  initializeWorldMarketPrices(world);

  world.saveVersion = 3;
  syncKingdomCapitals(world);
  syncWorldMemoriesBaseline(world);
  markCollapsedCounterpartsInWorld(world);
  return world;
}

export function setActiveWorldSession(worldId: string | null, source: 'local' | 'cloud' = 'local') {
  try {
    if (!worldId) {
      sessionStorage.removeItem(ACTIVE_SESSION_KEY);
    } else {
      sessionStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify({ id: sanitizeId(worldId), source }));
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function getActiveWorldSession(): { id: string; source: 'local' | 'cloud' } | null {
  try {
    const raw = sessionStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { id?: string; source?: string };
    if (typeof parsed.id === 'string' && parsed.id.length > 0) {
      return { id: sanitizeId(parsed.id), source: parsed.source === 'cloud' ? 'cloud' : 'local' };
    }
    return null;
  } catch {
    return null;
  }
}

export function listLocalWorlds(): SavedWorldSummary[] {
  try {
    const raw = localStorage.getItem(LOCAL_INDEX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveWorldLocally(world: WorldState): SavedWorldSummary {
  const id = sanitizeId(world.id);
  const snapshot = structuredClone(world);
  snapshot.id = id;
  const activeKingdoms = snapshot.kingdoms.filter((k) => k.status !== 'collapsed');
  const totalPop = activeKingdoms.reduce((sum, k) => sum + k.population, 0);
  const summary: SavedWorldSummary = {
    id,
    name: snapshot.config.name || 'Aethelgard',
    seed: snapshot.config.seed,
    year: snapshot.year,
    kingdomCount: activeKingdoms.length,
    totalPopulation: totalPop,
    saveVersion: snapshot.saveVersion,
    updatedAt: new Date().toISOString(),
    source: 'local',
  };

  const serialized = JSON.stringify(snapshot);
  try {
    localStorage.setItem(`${LOCAL_WORLD_PREFIX}${id}`, serialized);
    const index = listLocalWorlds().filter((w) => w.id !== id);
    index.unshift(summary);
    localStorage.setItem(LOCAL_INDEX_KEY, JSON.stringify(index.slice(0, 12)));
  } catch (err) {
    // On storage quota pressure (common on low-storage Android devices), compact non-essential logs and retry safely
    try {
      snapshot.chronicle = snapshot.chronicle.slice(0, 100);
      for (const k of snapshot.kingdoms) {
        if (k.aiConfig?.decisionHistory?.length > 8) {
          k.aiConfig.decisionHistory = k.aiConfig.decisionHistory.slice(0, 8);
        }
      }
      localStorage.setItem(`${LOCAL_WORLD_PREFIX}${id}`, JSON.stringify(snapshot));
      const index = listLocalWorlds().filter((w) => w.id !== id);
      index.unshift(summary);
      localStorage.setItem(LOCAL_INDEX_KEY, JSON.stringify(index.slice(0, 8)));
    } catch (retryErr) {
      console.warn('LocalStorage save failed:', retryErr ?? err);
    }
  }
  return summary;
}

export function loadLocalWorld(worldId: string): WorldState | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_WORLD_PREFIX}${sanitizeId(worldId)}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WorldState;
    return migrateWorldState(parsed);
  } catch {
    return null;
  }
}

export function deleteLocalWorld(worldId: string) {
  const id = sanitizeId(worldId);
  localStorage.removeItem(`${LOCAL_WORLD_PREFIX}${id}`);
  const next = listLocalWorlds().filter((w) => w.id !== id);
  localStorage.setItem(LOCAL_INDEX_KEY, JSON.stringify(next));
  const active = getActiveWorldSession();
  if (active?.id === id) {
    setActiveWorldSession(null);
  }
}

export async function saveWorldToCloud(world: WorldState): Promise<SavedWorldSummary> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('You are offline. Your world is saved locally and can sync to Cloud Firestore once reconnected.');
  }
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with a verified Google account to save worlds to Cloud Firestore.');
  }
  const worldId = sanitizeId(world.id);
  const activeKingdoms = world.kingdoms.filter((k) => k.status !== 'collapsed');
  const totalPopulation = Math.round(activeKingdoms.reduce((sum, k) => sum + k.population, 0));

  const worldRef = doc(db, 'worlds', worldId);
  let isNew = true;
  try {
    const existingSnap = await getDoc(worldRef);
    isNew = !existingSnap.exists();
  } catch {
    isNew = true;
  }

  const batch = writeBatch(db);
  const worldPayload: Record<string, unknown> = {
    ownerId: user.uid,
    name: (world.config.name || 'Aethelgard').slice(0, 120),
    seed: (world.config.seed || 'AE-8841').slice(0, 64),
    year: Math.round(world.year),
    kingdomCount: activeKingdoms.length,
    totalPopulation,
    saveVersion: world.saveVersion,
    config: world.config,
    aiSettings: world.aiSettings,
    updatedAt: serverTimestamp(),
  };
  if (isNew) {
    worldPayload.createdAt = serverTimestamp();
    batch.set(worldRef, worldPayload);
  } else {
    batch.update(worldRef, worldPayload);
  }

  for (const k of world.kingdoms.slice(0, 32)) {
    const kId = sanitizeId(k.id);
    const kRef = doc(db, 'worlds', worldId, 'kingdoms', kId);
    batch.set(kRef, {
      ownerId: user.uid,
      worldId,
      name: k.name.slice(0, 120),
      status: k.status,
      payload: k,
      updatedAt: serverTimestamp(),
    });
  }

  const shardSpecs: Array<{ id: string; kind: 'geography' | 'diplomacy' | 'citizens' | 'chronicle'; items: unknown[] }> = [
    { id: 'geography_0', kind: 'geography', items: world.territories.slice(0, 250) },
    {
      id: 'diplomacy_0',
      kind: 'diplomacy',
      items: [
        {
          rivers: world.rivers,
          relations: world.relations.slice(0, 250),
          proposals: world.proposals.slice(0, 80),
          wars: world.wars.slice(0, 120),
          tickCount: world.tickCount,
          rngState: world.rngState,
        },
      ],
    },
    { id: 'citizens_0', kind: 'citizens', items: world.citizens.slice(0, 250) },
    { id: 'chronicle_0', kind: 'chronicle', items: world.chronicle.slice(0, 250) },
  ];

  for (const shard of shardSpecs) {
    const sRef = doc(db, 'worlds', worldId, 'shards', shard.id);
    batch.set(sRef, {
      ownerId: user.uid,
      worldId,
      kind: shard.kind,
      items: shard.items,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `worlds/${worldId}`);
  }

  return {
    id: worldId,
    name: world.config.name,
    seed: world.config.seed,
    year: world.year,
    kingdomCount: activeKingdoms.length,
    totalPopulation,
    saveVersion: world.saveVersion,
    updatedAt: new Date().toISOString(),
    source: 'cloud',
  };
}

export async function listCloudWorlds(): Promise<SavedWorldSummary[]> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return [];
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  const path = 'worlds';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', user.uid),
      orderBy('updatedAt', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data.name || 'Unnamed World'),
        seed: String(data.seed || ''),
        year: Number(data.year || 1200),
        kingdomCount: Number(data.kingdomCount || 0),
        totalPopulation: Number(data.totalPopulation || 0),
        saveVersion: Number(data.saveVersion || 1),
        updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() ?? new Date().toISOString(),
        source: 'cloud' as const,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadCloudWorld(worldId: string): Promise<WorldState | null> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Cannot load a Cloud Firestore world while offline. Use a local save or reconnect.');
  }
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  const cleanId = sanitizeId(worldId);
  try {
    const worldSnap = await getDoc(doc(db, 'worlds', cleanId));
    if (!worldSnap.exists()) return null;
    const wData = worldSnap.data();

    const kSnap = await getDocs(
      query(collection(db, 'worlds', cleanId, 'kingdoms'), where('ownerId', '==', user.uid), limit(64))
    );
    const kingdoms = kSnap.docs.map((d) => d.data().payload);

    const sSnap = await getDocs(
      query(collection(db, 'worlds', cleanId, 'shards'), where('ownerId', '==', user.uid), limit(20))
    );
    let territories = [];
    let rivers = [];
    let relations = [];
    let proposals = [];
    let wars = [];
    let citizens = [];
    let chronicle = [];
    let tickCount = 0;
    let rngState = 12345;

    for (const s of sSnap.docs) {
      const sd = s.data();
      if (sd.kind === 'geography') territories = sd.items ?? [];
      if (sd.kind === 'citizens') citizens = sd.items ?? [];
      if (sd.kind === 'chronicle') chronicle = sd.items ?? [];
      if (sd.kind === 'diplomacy' && Array.isArray(sd.items) && sd.items[0]) {
        const dip = sd.items[0];
        rivers = dip.rivers ?? [];
        relations = dip.relations ?? [];
        proposals = dip.proposals ?? [];
        wars = dip.wars ?? [];
        tickCount = dip.tickCount ?? 0;
        rngState = dip.rngState ?? 12345;
      }
    }

    return migrateWorldState({
      id: cleanId,
      saveVersion: Number(wData.saveVersion || 1),
      config: wData.config,
      year: Number(wData.year || 1200),
      tickCount,
      rngState,
      territories,
      rivers,
      kingdoms,
      citizens,
      relations,
      proposals,
      wars,
      chronicle,
      aiSettings: wData.aiSettings,
      createdAt: wData.createdAt?.toDate?.()?.toISOString?.() ?? new Date().toISOString(),
      updatedAt: wData.updatedAt?.toDate?.()?.toISOString?.() ?? new Date().toISOString(),
    } as WorldState);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `worlds/${cleanId}`);
  }
}

export async function deleteCloudWorld(worldId: string) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Cannot delete a Cloud Firestore world while offline.');
  }
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const cleanId = sanitizeId(worldId);
  try {
    const kSnap = await getDocs(
      query(collection(db, 'worlds', cleanId, 'kingdoms'), where('ownerId', '==', user.uid), limit(64))
    );
    const sSnap = await getDocs(
      query(collection(db, 'worlds', cleanId, 'shards'), where('ownerId', '==', user.uid), limit(20))
    );
    const batch = writeBatch(db);
    kSnap.docs.forEach((d) => batch.delete(d.ref));
    sSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'worlds', cleanId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `worlds/${cleanId}`);
  }
}
