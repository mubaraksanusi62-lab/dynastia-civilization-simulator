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
import { WorldState } from '../engine/types';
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

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120) || 'world_default';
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
  const activeKingdoms = world.kingdoms.filter((k) => k.status !== 'collapsed');
  const totalPop = activeKingdoms.reduce((sum, k) => sum + k.population, 0);
  const summary: SavedWorldSummary = {
    id,
    name: world.config.name || 'Aethelgard',
    seed: world.config.seed,
    year: world.year,
    kingdomCount: activeKingdoms.length,
    totalPopulation: totalPop,
    saveVersion: world.saveVersion,
    updatedAt: new Date().toISOString(),
    source: 'local',
  };

  try {
    localStorage.setItem(`${LOCAL_WORLD_PREFIX}${id}`, JSON.stringify(world));
    const index = listLocalWorlds().filter((w) => w.id !== id);
    index.unshift(summary);
    localStorage.setItem(LOCAL_INDEX_KEY, JSON.stringify(index.slice(0, 12)));
  } catch (err) {
    console.warn('LocalStorage save failed:', err);
  }
  return summary;
}

export function loadLocalWorld(worldId: string): WorldState | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_WORLD_PREFIX}${sanitizeId(worldId)}`);
    if (!raw) return null;
    return JSON.parse(raw) as WorldState;
  } catch {
    return null;
  }
}

export function deleteLocalWorld(worldId: string) {
  const id = sanitizeId(worldId);
  localStorage.removeItem(`${LOCAL_WORLD_PREFIX}${id}`);
  const next = listLocalWorlds().filter((w) => w.id !== id);
  localStorage.setItem(LOCAL_INDEX_KEY, JSON.stringify(next));
}

export async function saveWorldToCloud(world: WorldState): Promise<SavedWorldSummary> {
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

    return {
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
    } as WorldState;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `worlds/${cleanId}`);
  }
}

export async function deleteCloudWorld(worldId: string) {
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
