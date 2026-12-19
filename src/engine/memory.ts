import {
  DiplomaticMemoryEntry,
  HistoricalMemoryRecord,
  Kingdom,
  KingdomMemoryState,
  MemoryCategory,
  MemoryLayer,
  MemoryTone,
  PersonalityType,
  WorldState,
} from './types';

const MAX_KINGDOM_MEMORIES = 32;
const MAX_PROCESSED_KEYS = 140;
const MAX_SNAPSHOTS = 8;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

function getDefaultTradition(k: Kingdom): string {
  switch (k.government) {
    case 'Republic':
    case 'Oligarchy':
      return `Civic Charter of ${k.capitalName}`;
    case 'Theocracy':
      return `Sacred Litanies of ${k.capitalName}`;
    case 'Military Dictatorship':
      return `Iron Garrison Discipline`;
    case 'Tribal Confederation':
      return `Ancestral Hearth Oaths`;
    case 'Empire':
      return `Imperial Eagle Sovereignty`;
    default:
      return `Crown Heritage of ${k.ruler.dynasty}`;
  }
}

export function createInitialMemoryState(k: Kingdom, startYear: number): KingdomMemoryState {
  const foundingKey = `founding:${k.id}:${startYear}`;
  const foundingRecord: HistoricalMemoryRecord = {
    id: `mem_${k.id}_${startYear}_founding`,
    eventKey: foundingKey,
    year: startYear,
    layer: 'national',
    category: 'founding',
    title: `Founding of ${k.name}`,
    summary: `Established its seat at ${k.capitalName} under ${k.ruler.title} ${k.ruler.name} (${k.government}).`,
    location: k.capitalName,
    rulerName: `${k.ruler.title} ${k.ruler.name}`,
    importance: 86,
    baseImportance: 86,
    emotionalTone: 'pride',
  };

  return {
    memories: [foundingRecord],
    diplomaticMemory: {},
    cultural: {
      pride: k.government === 'Empire' ? 58 : 48,
      trauma: 8,
      nationalResentment: 10,
      traditions: [getDefaultTradition(k)],
      sacredGrievances: [],
      inheritedFromKingdoms: [],
    },
    dynasticSuccessionCount: 0,
    processedEventKeys: [foundingKey],
    lastDecayYear: startYear,
  };
}

export function ensureKingdomMemory(k: Kingdom, worldYear: number): KingdomMemoryState {
  if (!k.memory) {
    k.memory = createInitialMemoryState(k, worldYear);
  }
  if (!Array.isArray(k.memory.memories)) k.memory.memories = [];
  if (!k.memory.diplomaticMemory || typeof k.memory.diplomaticMemory !== 'object') {
    k.memory.diplomaticMemory = {};
  }
  if (!k.memory.cultural) {
    k.memory.cultural = {
      pride: 45,
      trauma: 10,
      nationalResentment: 10,
      traditions: [getDefaultTradition(k)],
      sacredGrievances: [],
      inheritedFromKingdoms: [],
    };
  }
  if (!Array.isArray(k.memory.cultural.traditions)) k.memory.cultural.traditions = [];
  if (!Array.isArray(k.memory.cultural.sacredGrievances)) k.memory.cultural.sacredGrievances = [];
  if (!Array.isArray(k.memory.cultural.inheritedFromKingdoms)) k.memory.cultural.inheritedFromKingdoms = [];
  if (!Array.isArray(k.memory.processedEventKeys)) k.memory.processedEventKeys = [];
  if (typeof k.memory.dynasticSuccessionCount !== 'number') k.memory.dynasticSuccessionCount = 0;
  if (typeof k.memory.lastDecayYear !== 'number') k.memory.lastDecayYear = worldYear;
  return k.memory;
}

export function ensureDiplomaticMemoryEntry(
  actor: Kingdom,
  target: Kingdom,
  year: number,
  initialScore = 0
): DiplomaticMemoryEntry {
  const mem = ensureKingdomMemory(actor, year);
  const existing = mem.diplomaticMemory[target.id];
  if (existing) {
    existing.targetName = target.name;
    existing.targetCollapsed = target.status === 'collapsed';
    return existing;
  }

  const trust = clamp(45 + initialScore * 0.45, 5, 95);
  const resentment = clamp(initialScore < 0 ? Math.abs(initialScore) * 0.55 : 8, 0, 95);
  const rivalry = clamp(initialScore <= -25 ? Math.abs(initialScore) * 0.7 : 10, 0, 95);
  const entry: DiplomaticMemoryEntry = {
    targetKingdomId: target.id,
    targetName: target.name,
    targetCollapsed: target.status === 'collapsed',
    trust,
    resentment,
    fear: 18,
    respect: clamp(45 + initialScore * 0.25, 10, 90),
    rivalry,
    grievances: initialScore <= -30 ? [`Longstanding frontier friction (${year} A.F.)`] : [],
    debts: [],
    debtBalance: 0,
    warsFought: 0,
    treatiesBroken: 0,
    lastUpdatedYear: year,
    trend: 'dormant',
    lastShiftNote: 'Initial diplomatic contact recorded.',
    historySnapshots: [
      {
        year,
        trust,
        resentment,
        fear: 18,
        respect: clamp(45 + initialScore * 0.25, 10, 90),
        note: 'Initial diplomatic ledger.',
      },
    ],
  };
  mem.diplomaticMemory[target.id] = entry;
  return entry;
}

export function syncWorldMemoriesBaseline(world: WorldState): void {
  for (const k of world.kingdoms) {
    ensureKingdomMemory(k, world.year);
  }
  for (const rel of world.relations) {
    const ka = world.kingdoms.find((k) => k.id === rel.kingdomAId);
    const kb = world.kingdoms.find((k) => k.id === rel.kingdomBId);
    if (!ka || !kb) continue;
    ensureDiplomaticMemoryEntry(ka, kb, world.year, rel.score);
    ensureDiplomaticMemoryEntry(kb, ka, world.year, rel.score);
  }
  for (const k of world.kingdoms) {
    syncRulerSurfaceMemories(k);
  }
}

export function syncRulerSurfaceMemories(k: Kingdom): void {
  if (!k.memory) return;
  const top = [...k.memory.memories]
    .sort((a, b) => b.importance - a.importance || b.year - a.year)
    .slice(0, 5)
    .map((m) => `Year ${m.year}: ${m.title}`);
  if (top.length > 0) {
    k.ruler.memories = top;
  }
}

function addProcessedKey(mem: KingdomMemoryState, eventKey: string): boolean {
  if (mem.processedEventKeys.includes(eventKey)) {
    return false;
  }
  mem.processedEventKeys.push(eventKey);
  if (mem.processedEventKeys.length > MAX_PROCESSED_KEYS) {
    mem.processedEventKeys = mem.processedEventKeys.slice(-MAX_PROCESSED_KEYS);
  }
  return true;
}

function pushMemoryRecord(
  k: Kingdom,
  params: {
    eventKey: string;
    year: number;
    layer: MemoryLayer;
    category: MemoryCategory;
    title: string;
    summary: string;
    importance: number;
    emotionalTone: MemoryTone;
    counterpartKingdomId?: string;
    counterpartName?: string;
    location?: string;
  }
): boolean {
  const mem = ensureKingdomMemory(k, params.year);
  if (!addProcessedKey(mem, params.eventKey)) {
    return false;
  }

  const imp = clamp(params.importance, 10, 100);
  const record: HistoricalMemoryRecord = {
    id: `mem_${k.id}_${params.year}_${mem.memories.length + 1}_${mem.processedEventKeys.length}`,
    eventKey: params.eventKey,
    year: params.year,
    layer: params.layer,
    category: params.category,
    title: params.title,
    summary: params.summary,
    counterpartKingdomId: params.counterpartKingdomId,
    counterpartName: params.counterpartName,
    location: params.location ?? k.capitalName,
    rulerName: `${k.ruler.title} ${k.ruler.name}`,
    importance: imp,
    baseImportance: imp,
    emotionalTone: params.emotionalTone,
  };

  mem.memories.unshift(record);
  if (mem.memories.length > MAX_KINGDOM_MEMORIES) {
    // Keep milestone memories (baseImportance >= 80) and highest current importance
    mem.memories.sort((a, b) => {
      const aScore = a.importance + (a.baseImportance >= 85 ? 25 : 0);
      const bScore = b.importance + (b.baseImportance >= 85 ? 25 : 0);
      return bScore - aScore || b.year - a.year;
    });
    mem.memories.length = MAX_KINGDOM_MEMORIES;
  }

  syncRulerSurfaceMemories(k);
  return true;
}

function updateDiplomaticLedger(
  actor: Kingdom,
  target: Kingdom,
  year: number,
  eventKey: string,
  deltas: {
    trust?: number;
    resentment?: number;
    fear?: number;
    respect?: number;
    rivalry?: number;
    debtDelta?: number;
    grievance?: string;
    debtNote?: string;
    warIncrement?: boolean;
    betrayalIncrement?: boolean;
    shiftNote: string;
  }
): void {
  const mem = ensureKingdomMemory(actor, year);
  const ledgerKey = `dip_${eventKey}`;
  if (!addProcessedKey(mem, ledgerKey)) return;

  const entry = ensureDiplomaticMemoryEntry(actor, target, year);
  const prevTrust = entry.trust;
  const prevResentment = entry.resentment;

  entry.trust = clamp(entry.trust + (deltas.trust ?? 0), 0, 100);
  entry.resentment = clamp(entry.resentment + (deltas.resentment ?? 0), 0, 100);
  entry.fear = clamp(entry.fear + (deltas.fear ?? 0), 0, 100);
  entry.respect = clamp(entry.respect + (deltas.respect ?? 0), 0, 100);
  entry.rivalry = clamp(entry.rivalry + (deltas.rivalry ?? 0), 0, 100);
  entry.debtBalance = clamp(entry.debtBalance + (deltas.debtDelta ?? 0), -100, 100);
  if (deltas.warIncrement) entry.warsFought += 1;
  if (deltas.betrayalIncrement) entry.treatiesBroken += 1;

  if (deltas.grievance && !entry.grievances.includes(deltas.grievance)) {
    entry.grievances.unshift(deltas.grievance);
    if (entry.grievances.length > 5) entry.grievances.length = 5;
  }
  if (deltas.debtNote && !entry.debts.includes(deltas.debtNote)) {
    entry.debts.unshift(deltas.debtNote);
    if (entry.debts.length > 4) entry.debts.length = 4;
  }

  const netPositive = (entry.trust - prevTrust) - (entry.resentment - prevResentment);
  entry.trend =
    Math.abs(netPositive) >= 18 && deltas.betrayalIncrement
      ? 'volatile'
      : netPositive > 4
      ? 'improving'
      : netPositive < -4
      ? 'deteriorating'
      : entry.trend;
  entry.lastUpdatedYear = year;
  entry.lastShiftNote = deltas.shiftNote;

  const lastSnap = entry.historySnapshots[entry.historySnapshots.length - 1];
  if (!lastSnap || lastSnap.year !== year || Math.abs(lastSnap.trust - entry.trust) >= 8 || Math.abs(lastSnap.resentment - entry.resentment) >= 8) {
    entry.historySnapshots.push({
      year,
      trust: entry.trust,
      resentment: entry.resentment,
      fear: entry.fear,
      respect: entry.respect,
      note: deltas.shiftNote,
    });
    if (entry.historySnapshots.length > MAX_SNAPSHOTS) {
      // Preserve earliest snapshot and latest N-1 snapshots so long-term change remains visible
      entry.historySnapshots = [
        entry.historySnapshots[0],
        ...entry.historySnapshots.slice(-(MAX_SNAPSHOTS - 1)),
      ];
    }
  }
}

function addCulturalTradition(k: Kingdom, tradition: string): void {
  const mem = ensureKingdomMemory(k, 1200);
  if (!mem.cultural.traditions.includes(tradition)) {
    mem.cultural.traditions.unshift(tradition);
    if (mem.cultural.traditions.length > 6) mem.cultural.traditions.length = 6;
  }
}

function addSacredGrievance(k: Kingdom, grievance: string): void {
  const mem = ensureKingdomMemory(k, 1200);
  if (!mem.cultural.sacredGrievances.includes(grievance)) {
    mem.cultural.sacredGrievances.unshift(grievance);
    if (mem.cultural.sacredGrievances.length > 5) mem.cultural.sacredGrievances.length = 5;
  }
}

// ============================================================================
// DOMAIN EVENT RECORDERS
// ============================================================================

export function recordWarDeclaredMemory(params: {
  worldYear: number;
  warId: string;
  warName: string;
  attacker: Kingdom;
  defender: Kingdom;
  previousTreaty: string;
  casusBelli: string;
  siegeLocation: string;
  attackerPower: number;
  defenderPower: number;
}): void {
  const { worldYear, warId, warName, attacker, defender, previousTreaty, casusBelli, siegeLocation, attackerPower, defenderPower } = params;
  const wasBetrayal =
    previousTreaty === 'alliance' ||
    previousTreaty === 'non_aggression' ||
    previousTreaty === 'trade' ||
    previousTreaty === 'truce';

  const defFearDelta = attackerPower > defenderPower * 1.25 ? 24 : 12;
  const atkFearDelta = defenderPower > attackerPower * 1.15 ? 16 : 4;

  if (wasBetrayal) {
    pushMemoryRecord(defender, {
      eventKey: `war_betray:${warId}:${defender.id}`,
      year: worldYear,
      layer: 'diplomatic',
      category: 'betrayal',
      title: `Betrayal by ${attacker.name}`,
      summary: `${attacker.name} shattered our ${previousTreaty.replace('_', ' ')} pact and attacked ${siegeLocation}.`,
      importance: 95,
      emotionalTone: 'betrayal',
      counterpartKingdomId: attacker.id,
      counterpartName: attacker.name,
      location: siegeLocation,
    });
    addSacredGrievance(defender, `Treachery of ${attacker.adjective} crown (${worldYear} A.F.)`);
    ensureKingdomMemory(defender, worldYear).cultural.nationalResentment = clamp(
      ensureKingdomMemory(defender, worldYear).cultural.nationalResentment + 18,
      0,
      100
    );
  } else {
    pushMemoryRecord(defender, {
      eventKey: `war_start:${warId}:${defender.id}`,
      year: worldYear,
      layer: 'national',
      category: 'war_defeat',
      title: `Invasion of ${siegeLocation}`,
      summary: `${attacker.name} opened ${warName} over ${casusBelli}.`,
      importance: 76,
      emotionalTone: 'resolve',
      counterpartKingdomId: attacker.id,
      counterpartName: attacker.name,
      location: siegeLocation,
    });
  }

  pushMemoryRecord(attacker, {
    eventKey: `war_start:${warId}:${attacker.id}`,
    year: worldYear,
    layer: 'national',
    category: 'war_victory',
    title: `Campaign Launched: ${warName}`,
    summary: `${attacker.ruler.title} ${attacker.ruler.name} mobilized against ${defender.name} at ${siegeLocation}.`,
    importance: wasBetrayal ? 82 : 70,
    emotionalTone: wasBetrayal ? 'resolve' : 'pride',
    counterpartKingdomId: defender.id,
    counterpartName: defender.name,
    location: siegeLocation,
  });

  updateDiplomaticLedger(defender, attacker, worldYear, `war_decl_${warId}`, {
    trust: wasBetrayal ? -45 : -22,
    resentment: wasBetrayal ? 44 : 24,
    fear: defFearDelta,
    respect: wasBetrayal ? -20 : 2,
    rivalry: 28,
    debtDelta: wasBetrayal ? 35 : 15,
    grievance: wasBetrayal
      ? `Broke active ${previousTreaty.replace('_', ' ')} treaty (${worldYear} A.F.)`
      : `Invaded ${siegeLocation} in ${warName} (${worldYear} A.F.)`,
    debtNote: wasBetrayal ? `Blood-debt for broken ${previousTreaty.replace('_', ' ')} (${worldYear} A.F.)` : undefined,
    warIncrement: true,
    betrayalIncrement: wasBetrayal,
    shiftNote: wasBetrayal ? `Betrayed ${previousTreaty} treaty via surprise war.` : `War erupted at ${siegeLocation}.`,
  });

  updateDiplomaticLedger(attacker, defender, worldYear, `war_decl_${warId}`, {
    trust: wasBetrayal ? -30 : -18,
    resentment: 14,
    fear: atkFearDelta,
    respect: 4,
    rivalry: 22,
    warIncrement: true,
    shiftNote: `Initiated ${warName} over ${casusBelli}.`,
  });
}

export function recordAnnexationMemory(params: {
  worldYear: number;
  eventKey: string;
  victor: Kingdom;
  loser: Kingdom;
  provinceName: string;
}): void {
  const { worldYear, eventKey, victor, loser, provinceName } = params;

  pushMemoryRecord(victor, {
    eventKey: `annex_win:${eventKey}:${victor.id}`,
    year: worldYear,
    layer: 'national',
    category: 'annexation',
    title: `Conquest of ${provinceName}`,
    summary: `Annexed ${provinceName} from ${loser.name}, expanding royal frontiers.`,
    importance: 82,
    emotionalTone: 'pride',
    counterpartKingdomId: loser.id,
    counterpartName: loser.name,
    location: provinceName,
  });
  const vMem = ensureKingdomMemory(victor, worldYear);
  vMem.cultural.pride = clamp(vMem.cultural.pride + 7, 0, 100);
  addCulturalTradition(victor, `Triumph of ${provinceName}`);

  pushMemoryRecord(loser, {
    eventKey: `annex_loss:${eventKey}:${loser.id}`,
    year: worldYear,
    layer: 'cultural',
    category: 'annexation',
    title: `Loss of ${provinceName}`,
    summary: `${provinceName} was wrested away by ${victor.name}, scarring national honor.`,
    importance: 90,
    emotionalTone: 'grief',
    counterpartKingdomId: victor.id,
    counterpartName: victor.name,
    location: provinceName,
  });
  const lMem = ensureKingdomMemory(loser, worldYear);
  lMem.cultural.trauma = clamp(lMem.cultural.trauma + 10, 0, 100);
  lMem.cultural.nationalResentment = clamp(lMem.cultural.nationalResentment + 14, 0, 100);
  addSacredGrievance(loser, `Irredentist claim to ${provinceName} seized by ${victor.name} (${worldYear} A.F.)`);

  updateDiplomaticLedger(loser, victor, worldYear, `annex_${eventKey}`, {
    trust: -20,
    resentment: 28,
    fear: 14,
    respect: 4,
    rivalry: 24,
    debtDelta: 20,
    grievance: `Annexed ${provinceName} (${worldYear} A.F.)`,
    shiftNote: `Lost ${provinceName} to ${victor.name}.`,
  });

  updateDiplomaticLedger(victor, loser, worldYear, `annex_${eventKey}`, {
    trust: -8,
    resentment: -4,
    fear: -6,
    respect: -4,
    rivalry: 8,
    shiftNote: `Annexed ${provinceName} from ${loser.name}.`,
  });
}

export function recordWarConclusionMemory(params: {
  worldYear: number;
  warId: string;
  warName: string;
  attacker: Kingdom;
  defender: Kingdom;
  winnerId: string | null;
  reparationsPaid: number;
  reason: string;
}): void {
  const { worldYear, warId, warName, attacker, defender, winnerId, reparationsPaid, reason } = params;
  const winner = winnerId === attacker.id ? attacker : winnerId === defender.id ? defender : null;
  const loser = winner ? (winner.id === attacker.id ? defender : attacker) : null;

  if (winner && loser) {
    pushMemoryRecord(winner, {
      eventKey: `war_end_win:${warId}:${winner.id}`,
      year: worldYear,
      layer: 'national',
      category: 'war_victory',
      title: `Victory in ${warName}`,
      summary: `${winner.name} prevailed over ${loser.name}${reparationsPaid > 0 ? ` and collected ${reparationsPaid}g reparations` : ''}.`,
      importance: 86,
      emotionalTone: 'pride',
      counterpartKingdomId: loser.id,
      counterpartName: loser.name,
    });
    const wMem = ensureKingdomMemory(winner, worldYear);
    wMem.cultural.pride = clamp(wMem.cultural.pride + 10, 0, 100);

    pushMemoryRecord(loser, {
      eventKey: `war_end_loss:${warId}:${loser.id}`,
      year: worldYear,
      layer: 'cultural',
      category: 'war_defeat',
      title: `Defeat in ${warName}`,
      summary: `${loser.name} yielded to ${winner.name} (${reason})${reparationsPaid > 0 ? `, paying ${reparationsPaid}g indemnity` : ''}.`,
      importance: 88,
      emotionalTone: 'grief',
      counterpartKingdomId: winner.id,
      counterpartName: winner.name,
    });
    const lMem = ensureKingdomMemory(loser, worldYear);
    lMem.cultural.trauma = clamp(lMem.cultural.trauma + 12, 0, 100);
    lMem.cultural.nationalResentment = clamp(lMem.cultural.nationalResentment + 12, 0, 100);

    updateDiplomaticLedger(loser, winner, worldYear, `war_end_${warId}`, {
      trust: -10,
      resentment: 18,
      fear: 18,
      respect: 12,
      rivalry: 14,
      debtDelta: reparationsPaid > 0 ? 15 : 5,
      grievance: reparationsPaid > 0 ? `Humiliating ${reparationsPaid}g indemnity after ${warName} (${worldYear} A.F.)` : undefined,
      shiftNote: `Defeated in ${warName} (${reason}).`,
    });

    updateDiplomaticLedger(winner, loser, worldYear, `war_end_${warId}`, {
      trust: 4,
      resentment: -8,
      fear: -10,
      respect: 8,
      debtNote: reparationsPaid > 0 ? `Collected ${reparationsPaid}g indemnity in ${warName}` : undefined,
      shiftNote: `Won ${warName}; truce enacted.`,
    });
  } else {
    // Stalemate / white peace builds mutual war-weariness and grudging respect
    for (const [k, other] of [[attacker, defender], [defender, attacker]] as const) {
      pushMemoryRecord(k, {
        eventKey: `war_end_draw:${warId}:${k.id}`,
        year: worldYear,
        layer: 'diplomatic',
        category: 'treaty',
        title: `Truce Ending ${warName}`,
        summary: `White peace signed with ${other.name} (${reason}).`,
        importance: 68,
        emotionalTone: 'respect',
        counterpartKingdomId: other.id,
        counterpartName: other.name,
      });
      updateDiplomaticLedger(k, other, worldYear, `war_end_${warId}`, {
        trust: 8,
        resentment: -6,
        respect: 14,
        rivalry: -6,
        shiftNote: `White peace concluded ${warName}.`,
      });
    }
  }
}

export function recordTreatySignedMemory(params: {
  worldYear: number;
  eventKey: string;
  actor: Kingdom;
  partner: Kingdom;
  treatyType: string;
  actorDeltaTrust?: number;
}): void {
  const { worldYear, eventKey, actor, partner, treatyType } = params;
  const isHostile = treatyType === 'embargo';

  const treatyLabel = treatyType
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());

  for (const [k, other] of [[actor, partner], [partner, actor]] as const) {
    const entry = ensureDiplomaticMemoryEntry(k, other, worldYear);
    const wasOldEnemy = entry.resentment >= 35 || entry.warsFought > 0;

    pushMemoryRecord(k, {
      eventKey: `treaty:${eventKey}:${k.id}`,
      year: worldYear,
      layer: 'diplomatic',
      category: 'treaty',
      title: isHostile
        ? `Commercial Embargo with ${other.name}`
        : wasOldEnemy
        ? `Historic Reconciliation with ${other.name}`
        : `${treatyLabel} Pact with ${other.name}`,
      summary: isHostile
        ? `Trade barriers raised against ${other.name} amid political friction.`
        : wasOldEnemy
        ? `Former adversaries ${k.name} and ${other.name} buried bitter feuds under a ${treatyLabel.toLowerCase()} charter.`
        : `Sealed a ${treatyLabel.toLowerCase()} accord with ${other.name}.`,
      importance: isHostile ? 66 : wasOldEnemy ? 84 : 70,
      emotionalTone: isHostile ? 'betrayal' : wasOldEnemy ? 'reconciliation' : 'respect',
      counterpartKingdomId: other.id,
      counterpartName: other.name,
    });

    if (isHostile) {
      updateDiplomaticLedger(k, other, worldYear, `treaty_${eventKey}`, {
        trust: -14,
        resentment: 16,
        rivalry: 14,
        grievance: `Enacted commercial embargo (${worldYear} A.F.)`,
        shiftNote: `Commercial embargo imposed.`,
      });
    } else {
      updateDiplomaticLedger(k, other, worldYear, `treaty_${eventKey}`, {
        trust: treatyType === 'alliance' ? 22 : 15,
        resentment: wasOldEnemy ? -16 : -8,
        rivalry: -14,
        respect: 10,
        debtDelta: k.id === actor.id ? 8 : -8,
        debtNote: treatyType === 'alliance' ? `Mutual defense pact pledged (${worldYear} A.F.)` : undefined,
        shiftNote: `Ratified ${treatyType.replace('_', ' ')} treaty.`,
      });
    }
  }
}

export function recordDiplomaticIncidentMemory(params: {
  worldYear: number;
  eventKey: string;
  actor: Kingdom;
  other: Kingdom;
  title: string;
  summary: string;
}): void {
  const { worldYear, eventKey, actor, other, title, summary } = params;
  for (const [k, counterpart] of [[actor, other], [other, actor]] as const) {
    pushMemoryRecord(k, {
      eventKey: `inc:${eventKey}:${k.id}`,
      year: worldYear,
      layer: 'diplomatic',
      category: 'betrayal',
      title,
      summary,
      importance: 78,
      emotionalTone: 'betrayal',
      counterpartKingdomId: counterpart.id,
      counterpartName: counterpart.name,
    });
    updateDiplomaticLedger(k, counterpart, worldYear, `inc_${eventKey}`, {
      trust: -28,
      resentment: 26,
      rivalry: 20,
      grievance: `${title} (${worldYear} A.F.)`,
      shiftNote: title,
    });
  }
}

export function recordSuccessionMemory(params: {
  worldYear: number;
  kingdom: Kingdom;
  previousRulerName: string;
}): void {
  const { worldYear, kingdom, previousRulerName } = params;
  const mem = ensureKingdomMemory(kingdom, worldYear);
  mem.dynasticSuccessionCount += 1;

  const interpretation = interpretMemoryForPersonality(kingdom);

  pushMemoryRecord(kingdom, {
    eventKey: `succ:${kingdom.id}:${worldYear}:${mem.dynasticSuccessionCount}`,
    year: worldYear,
    layer: 'dynastic',
    category: 'succession',
    title: `Accession of ${kingdom.ruler.title} ${kingdom.ruler.name}`,
    summary: `Inherited ${kingdom.name}'s dynastic archives upon ${previousRulerName}'s passing. ${interpretation.summary}`,
    importance: 74,
    emotionalTone: 'resolve',
    location: kingdom.capitalName,
  });
}

export function recordDisasterOrTraumaMemory(params: {
  worldYear: number;
  eventKey: string;
  kingdom: Kingdom;
  title: string;
  summary: string;
  location: string;
  traumaDelta: number;
  traditionUnlocked?: string;
}): void {
  const { worldYear, eventKey, kingdom, title, summary, location, traumaDelta, traditionUnlocked } = params;
  pushMemoryRecord(kingdom, {
    eventKey: `dis:${eventKey}:${kingdom.id}`,
    year: worldYear,
    layer: 'cultural',
    category: 'disaster',
    title,
    summary,
    importance: clamp(62 + traumaDelta * 1.5, 60, 92),
    emotionalTone: 'grief',
    location,
  });
  const mem = ensureKingdomMemory(kingdom, worldYear);
  mem.cultural.trauma = clamp(mem.cultural.trauma + traumaDelta, 0, 100);
  if (traditionUnlocked) {
    addCulturalTradition(kingdom, traditionUnlocked);
  }
}

export function recordRebellionOrSecessionMemory(params: {
  worldYear: number;
  eventKey: string;
  parent: Kingdom;
  rebel?: Kingdom;
  location: string;
}): void {
  const { worldYear, eventKey, parent, rebel, location } = params;

  pushMemoryRecord(parent, {
    eventKey: `reb_parent:${eventKey}:${parent.id}`,
    year: worldYear,
    layer: 'national',
    category: 'rebellion',
    title: rebel ? `Secession of ${rebel.name}` : `Uprising in ${location}`,
    summary: rebel
      ? `Insurgents at ${location} broke away from crown authority to proclaim ${rebel.name}.`
      : `Civil insurrection shook ${location}, straining crown legitimacy.`,
    importance: rebel ? 86 : 74,
    emotionalTone: 'betrayal',
    counterpartKingdomId: rebel?.id,
    counterpartName: rebel?.name,
    location,
  });

  const pMem = ensureKingdomMemory(parent, worldYear);
  pMem.cultural.trauma = clamp(pMem.cultural.trauma + 8, 0, 100);
  pMem.cultural.nationalResentment = clamp(pMem.cultural.nationalResentment + 10, 0, 100);

  if (rebel) {
    const rMem = ensureKingdomMemory(rebel, worldYear);
    rMem.cultural.pride = clamp(pMem.cultural.pride * 0.4 + 42, 30, 90);
    rMem.cultural.trauma = clamp(pMem.cultural.trauma * 0.65 + 12, 10, 90);
    // Cultural inheritance from parent realm + liberation tradition
    rMem.cultural.inheritedFromKingdoms.push({
      id: parent.id,
      name: parent.name,
      year: worldYear,
      note: `Born from ${parent.name} at ${location}; inherited regional institutions and grievances.`,
    });
    const inheritedTraditions = pMem.cultural.traditions.slice(0, 2);
    rMem.cultural.traditions = Array.from(
      new Set([`Liberation Charter of ${location}`, ...inheritedTraditions])
    ).slice(0, 6);

    pushMemoryRecord(rebel, {
      eventKey: `reb_child:${eventKey}:${rebel.id}`,
      year: worldYear,
      layer: 'cultural',
      category: 'founding',
      title: `Independence Won at ${location}`,
      summary: `Broke free from ${parent.name} in ${worldYear} A.F., carrying forward shared cultural roots alongside bitter scars of rebellion.`,
      importance: 92,
      emotionalTone: 'pride',
      counterpartKingdomId: parent.id,
      counterpartName: parent.name,
      location,
    });

    updateDiplomaticLedger(parent, rebel, worldYear, `sec_${eventKey}`, {
      trust: -45,
      resentment: 48,
      rivalry: 40,
      grievance: `Rebellious secession at ${location} (${worldYear} A.F.)`,
      shiftNote: `${rebel.name} seceded from ${parent.name}.`,
    });
    updateDiplomaticLedger(rebel, parent, worldYear, `sec_${eventKey}`, {
      trust: -40,
      resentment: 42,
      fear: 25,
      rivalry: 35,
      grievance: `Years of imperial rule by ${parent.name} prior to ${worldYear} A.F.`,
      shiftNote: `Won sovereignty from ${parent.name}.`,
    });
  }
}

export function recordDiscoveryOrBlessingMemory(params: {
  worldYear: number;
  eventKey: string;
  kingdom: Kingdom;
  title: string;
  summary: string;
  location: string;
  tradition?: string;
}): void {
  const { worldYear, eventKey, kingdom, title, summary, location, tradition } = params;
  pushMemoryRecord(kingdom, {
    eventKey: `disc:${eventKey}:${kingdom.id}`,
    year: worldYear,
    layer: 'cultural',
    category: 'discovery',
    title,
    summary,
    importance: 72,
    emotionalTone: 'pride',
    location,
  });
  const mem = ensureKingdomMemory(kingdom, worldYear);
  mem.cultural.pride = clamp(mem.cultural.pride + 6, 0, 100);
  if (tradition) addCulturalTradition(kingdom, tradition);
}

export function recordKingdomCollapseMemory(params: {
  worldYear: number;
  collapsed: Kingdom;
  conqueror?: Kingdom;
  reason: string;
}): void {
  const { worldYear, collapsed, conqueror, reason } = params;
  const cMem = ensureKingdomMemory(collapsed, worldYear);

  pushMemoryRecord(collapsed, {
    eventKey: `collapse:${collapsed.id}:${worldYear}`,
    year: worldYear,
    layer: 'cultural',
    category: 'collapse',
    title: `Fall of ${collapsed.name}`,
    summary: conqueror
      ? `Conquered and absorbed by ${conqueror.name} (${reason}), yet its traditions endure among the populace.`
      : `Collapsed into history (${reason}); cultural identity preserved in chronicle and heritage.`,
    importance: 98,
    emotionalTone: 'grief',
    counterpartKingdomId: conqueror?.id,
    counterpartName: conqueror?.name,
    location: collapsed.capitalName,
  });

  cMem.cultural.collapsedIdentityPreserved = true;
  cMem.cultural.collapsedYear = worldYear;
  cMem.cultural.trauma = clamp(cMem.cultural.trauma + 25, 0, 100);
  cMem.cultural.finalDispositionNote = conqueror
    ? `Subjugated by ${conqueror.name} in ${worldYear} A.F.; cultural memory persists under foreign rule.`
    : `Dissolved in ${worldYear} A.F. (${reason}); cultural memory preserved.`;

  // Preserve conquered realm's cultural memory inside the conqueror's population & heritage
  if (conqueror && conqueror.id !== collapsed.id && conqueror.status !== 'collapsed') {
    const vMem = ensureKingdomMemory(conqueror, worldYear);
    if (!vMem.cultural.inheritedFromKingdoms.some((inh) => inh.id === collapsed.id)) {
      vMem.cultural.inheritedFromKingdoms.push({
        id: collapsed.id,
        name: collapsed.name,
        year: worldYear,
        note: `Absorbed ${collapsed.adjective} population and ${cMem.cultural.traditions[0] ?? 'ancestral customs'}.`,
      });
    }
    if (cMem.cultural.traditions[0]) {
      addCulturalTradition(conqueror, `Assimilated ${collapsed.adjective} Craft`);
    }
    pushMemoryRecord(conqueror, {
      eventKey: `subjugate:${collapsed.id}:${conqueror.id}`,
      year: worldYear,
      layer: 'cultural',
      category: 'annexation',
      title: `Absorption of ${collapsed.name}`,
      summary: `Conquered ${collapsed.name}'s final lands; ${collapsed.adjective} communities retain memories of their fallen crown.`,
      importance: 88,
      emotionalTone: 'pride',
      counterpartKingdomId: collapsed.id,
      counterpartName: collapsed.name,
      location: collapsed.capitalName,
    });
  }
}

export function markCollapsedCounterpartsInWorld(world: WorldState): void {
  const statusMap = new Map(world.kingdoms.map((k) => [k.id, k.status === 'collapsed']));
  for (const k of world.kingdoms) {
    if (!k.memory) continue;
    for (const entry of Object.values(k.memory.diplomaticMemory)) {
      if (statusMap.has(entry.targetKingdomId)) {
        entry.targetCollapsed = statusMap.get(entry.targetKingdomId);
      }
    }
  }
}

export function recordEconomicMemory(params: {
  worldYear: number;
  eventKey: string;
  kingdom: Kingdom;
  title: string;
  summary: string;
  location?: string;
  tone: MemoryTone;
  importance?: number;
  traumaDelta?: number;
  prideDelta?: number;
  tradition?: string;
  grievance?: string;
}): boolean {
  const mem = ensureKingdomMemory(params.kingdom, params.worldYear);
  const ok = pushMemoryRecord(params.kingdom, {
    eventKey: params.eventKey,
    year: params.worldYear,
    layer: params.tone === 'pride' ? 'cultural' : 'national',
    category: 'economy',
    title: params.title,
    summary: params.summary,
    location: params.location ?? params.kingdom.capitalName,
    importance: params.importance ?? 74,
    emotionalTone: params.tone,
  });
  if (ok) {
    if (params.traumaDelta) {
      mem.cultural.trauma = clamp(mem.cultural.trauma + params.traumaDelta, 0, 100);
    }
    if (params.prideDelta) {
      mem.cultural.pride = clamp(mem.cultural.pride + params.prideDelta, 0, 100);
    }
    if (params.tradition && !mem.cultural.traditions.includes(params.tradition)) {
      mem.cultural.traditions.unshift(params.tradition);
      if (mem.cultural.traditions.length > 6) mem.cultural.traditions.length = 6;
    }
    if (params.grievance && !mem.cultural.sacredGrievances.includes(params.grievance)) {
      mem.cultural.sacredGrievances.unshift(params.grievance);
      if (mem.cultural.sacredGrievances.length > 6) mem.cultural.sacredGrievances.length = 6;
    }
  }
  return ok;
}

// ============================================================================
// YEARLY DECAY & CONSOLIDATION
// ============================================================================

export function applyYearlyMemoryDecay(k: Kingdom, currentYear: number): void {
  const mem = ensureKingdomMemory(k, currentYear);
  if (mem.lastDecayYear >= currentYear) return;
  mem.lastDecayYear = currentYear;

  for (const rec of mem.memories) {
    const floor = rec.baseImportance >= 85 ? Math.round(rec.baseImportance * 0.45) : 12;
    const rate = rec.layer === 'cultural' ? 0.35 : rec.layer === 'dynastic' ? 0.65 : 0.55;
    rec.importance = Math.max(floor, Math.round((rec.importance - rate) * 10) / 10);
  }

  // Gently heal or fade extreme passions over decades of peace (while grievances remain recorded)
  for (const entry of Object.values(mem.diplomaticMemory)) {
    if (entry.resentment > 15) {
      entry.resentment = Math.max(12, Math.round((entry.resentment - 0.35) * 10) / 10);
    }
    if (entry.rivalry > 15) {
      entry.rivalry = Math.max(10, Math.round((entry.rivalry - 0.3) * 10) / 10);
    }
    if (entry.fear > 20) {
      entry.fear = Math.max(12, Math.round((entry.fear - 0.35) * 10) / 10);
    }
  }

  if (mem.cultural.trauma > 12) {
    mem.cultural.trauma = Math.max(10, Math.round((mem.cultural.trauma - 0.25) * 10) / 10);
  }
  if (mem.cultural.nationalResentment > 12) {
    mem.cultural.nationalResentment = Math.max(10, Math.round((mem.cultural.nationalResentment - 0.25) * 10) / 10);
  }

  syncRulerSurfaceMemories(k);
}

// ============================================================================
// RULER INTERPRETATION & AI STRATEGIC RECALL
// ============================================================================

export function interpretMemoryForPersonality(k: Kingdom): {
  stanceLabel: string;
  summary: string;
  vengefulness: number; // 0..1
  forgiveness: number;  // 0..1
  caution: number;      // 0..1
} {
  const p: PersonalityType = k.ruler.personality;
  if (p === 'militaristic' || p === 'expansionist' || p === 'ambitious') {
    return {
      stanceLabel: 'Vindicative Expansionist',
      summary: 'Treats historical humiliations as martial debts and honors bold conquests.',
      vengefulness: 0.85,
      forgiveness: 0.22,
      caution: 0.25,
    };
  }
  if (p === 'diplomatic' || p === 'economic') {
    return {
      stanceLabel: 'Pragmatic Conciliator',
      summary: 'Willing to forgive old border feuds when commerce, trust, or alliances beckon.',
      vengefulness: 0.25,
      forgiveness: 0.84,
      caution: 0.55,
    };
  }
  if (p === 'cautious' || p === 'defensive' || p === 'isolationist') {
    return {
      stanceLabel: 'Vigilant Traditionalist',
      summary: 'Draws sober lessons from past traumas and prioritizes deterrence over reckless vengeance.',
      vengefulness: 0.35,
      forgiveness: 0.45,
      caution: 0.88,
    };
  }
  return {
    stanceLabel: 'Opportunistic Realist',
    summary: 'Balances dynastic memory against immediate shifts in royal leverage.',
    vengefulness: 0.58,
    forgiveness: 0.52,
    caution: 0.45,
  };
}

export interface StrategicRecallSummary {
  rulerLens: string;
  culturalEthos: {
    pride: number;
    trauma: number;
    nationalResentment: number;
    traditions: string[];
    sacredGrievances: string[];
  };
  topMemories: Array<{
    year: number;
    layer: MemoryLayer;
    category: MemoryCategory;
    importance: number;
    tone: MemoryTone;
    summary: string;
    counterpart?: string;
  }>;
  neighborRecalls: Array<{
    kingdomId: string;
    kingdomName: string;
    trust: number;
    resentment: number;
    fear: number;
    respect: number;
    rivalry: number;
    debtBalance: number;
    trend: string;
    topGrievance?: string;
    topDebt?: string;
  }>;
}

export function retrieveStrategicMemories(
  world: WorldState,
  kingdomId: string,
  neighborIds: string[],
  maxMemories = 6
): StrategicRecallSummary | null {
  const k = world.kingdoms.find((item) => item.id === kingdomId);
  if (!k) return null;

  const mem = ensureKingdomMemory(k, world.year);
  const lens = interpretMemoryForPersonality(k);
  const neighborSet = new Set(neighborIds);

  const scored = mem.memories.map((m) => {
    const age = Math.max(0, world.year - m.year);
    const recencyBoost = age <= 10 ? 18 : age <= 30 ? 8 : 0;
    const neighborBoost = m.counterpartKingdomId && neighborSet.has(m.counterpartKingdomId) ? 14 : 0;
    const betrayalBoost = m.category === 'betrayal' ? Math.round(14 * lens.vengefulness) : 0;
    const treatyBoost = m.category === 'treaty' ? Math.round(12 * lens.forgiveness) : 0;
    const score = m.importance + recencyBoost + neighborBoost + betrayalBoost + treatyBoost;
    return { m, score };
  });

  scored.sort((a, b) => b.score - a.score || b.m.year - a.m.year);

  const neighborRecalls = neighborIds
    .map((nid) => {
      const n = world.kingdoms.find((km) => km.id === nid);
      if (!n || n.status === 'collapsed') return null;
      const entry = ensureDiplomaticMemoryEntry(k, n, world.year);
      return {
        kingdomId: n.id,
        kingdomName: n.name,
        trust: Math.round(entry.trust),
        resentment: Math.round(entry.resentment),
        fear: Math.round(entry.fear),
        respect: Math.round(entry.respect),
        rivalry: Math.round(entry.rivalry),
        debtBalance: Math.round(entry.debtBalance),
        trend: entry.trend,
        topGrievance: entry.grievances[0],
        topDebt: entry.debts[0],
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  return {
    rulerLens: `${lens.stanceLabel} — ${lens.summary}`,
    culturalEthos: {
      pride: Math.round(mem.cultural.pride),
      trauma: Math.round(mem.cultural.trauma),
      nationalResentment: Math.round(mem.cultural.nationalResentment),
      traditions: mem.cultural.traditions.slice(0, 3),
      sacredGrievances: mem.cultural.sacredGrievances.slice(0, 3),
    },
    topMemories: scored.slice(0, maxMemories).map(({ m }) => ({
      year: m.year,
      layer: m.layer,
      category: m.category,
      importance: Math.round(m.importance),
      tone: m.emotionalTone,
      summary: `${m.title}: ${m.summary}`,
      counterpart: m.counterpartName,
    })),
    neighborRecalls,
  };
}

export function recordDemographicMemory(params: {
  worldYear: number;
  eventKey: string;
  kingdom: Kingdom;
  title: string;
  summary: string;
  tone: MemoryTone;
  importance?: number;
  traumaDelta?: number;
  prideDelta?: number;
  tradition?: string;
}): void {
  const { worldYear, eventKey, kingdom, title, summary, tone, importance = 78, traumaDelta = 0, prideDelta = 0, tradition } = params;
  const recorded = pushMemoryRecord(kingdom, {
    eventKey,
    year: worldYear,
    layer: 'cultural',
    category: 'demographics',
    title,
    summary,
    importance,
    emotionalTone: tone,
    location: kingdom.capitalName,
  });
  if (!recorded) return;
  const mem = ensureKingdomMemory(kingdom, worldYear);
  if (traumaDelta !== 0) mem.cultural.trauma = clamp(mem.cultural.trauma + traumaDelta, 0, 100);
  if (prideDelta !== 0) mem.cultural.pride = clamp(mem.cultural.pride + prideDelta, 0, 100);
  if (tradition && !mem.cultural.traditions.includes(tradition) && mem.cultural.traditions.length < 8) {
    mem.cultural.traditions.push(tradition);
  }
}

