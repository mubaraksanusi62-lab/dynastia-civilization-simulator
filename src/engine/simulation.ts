import { applyTreasuryTransfer } from './accounting';
import { ensureKingdomAIBudget } from './aiScheduler';
import {
  applyDemographicDisasterDeaths,
  applyDemographicPolicy,
  applyWarDemographicCasualties,
  buildDemographicPromptBrief,
  ensureDemographics,
  reconcileCohortsToTotal,
  refreshDerivedDemographicMetrics,
  stepDemographics,
  stepWorldMigration,
  syncProvinceDemographics,
  transferAnnexedProvincePopulation,
  transferPopulationBetweenKingdoms,
} from './demographics';
import { ensureEconomy } from './economy';
import { ensureHealth, stepPublicHealth } from './health';
import {
  buildEconomicPromptBrief,
  ensureLivingEconomy,
  initializeLivingEconomy,
  issueGovernmentBonds,
  queueConstructionProject,
  reformCurrencyRegime,
  stepLivingEconomy,
} from './livingEconomy';
import {
  applyYearlyMemoryDecay,
  ensureDiplomaticMemoryEntry,
  ensureKingdomMemory,
  interpretMemoryForPersonality,
  markCollapsedCounterpartsInWorld,
  recordAnnexationMemory,
  recordDiplomaticIncidentMemory,
  recordDiscoveryOrBlessingMemory,
  recordDisasterOrTraumaMemory,
  recordKingdomCollapseMemory,
  recordRebellionOrSecessionMemory,
  recordSuccessionMemory,
  recordTreatySignedMemory,
  recordWarConclusionMemory,
  recordWarDeclaredMemory,
  retrieveStrategicMemories,
  syncWorldMemoriesBaseline,
} from './memory';
import { ensureMilitaryExtended, stepMilitarySystem } from './military';
import {
  createInitialInstitutions,
  createInitialPolitics,
  ensureInstitutions,
  ensurePolitics,
  evaluateInstitutionalCheck,
  getGovernmentRule,
  stepPoliticsAndInstitutions,
} from './politics';
import { ensureKingdomStockpiles, stepResourcesAndDiscoveries } from './resources';
import { SeededRNG } from './rng';
import { isCloudProvider } from './aiScheduler';
import { ensureSociety, stepSociety } from './society';
import {
  DISCIPLINE_TOPICS,
  ensureTechState,
  getAgeInfo,
  getSubEraInfo,
  INFRASTRUCTURE_INFO,
  stepTechnology,
  syncLegacyTechFromTree,
} from './tech';
import {
  AIDecision,
  AIDecisionRecord,
  AIProviderId,
  ChronicleEvent,
  Citizen,
  CitizenRole,
  DiplomaticProposal,
  DiplomaticRelation,
  GodInterventionPayload,
  GovernmentType,
  InfrastructureType,
  Kingdom,
  PersonalityType,
  TechDiscipline,
  Territory,
  TerrainType,
  TreatyType,
  War,
  WorldState,
} from './types';

function cloneWorld(world: WorldState): WorldState {
  return structuredClone(world);
}

export function getRelation(world: WorldState, aId: string, bId: string): DiplomaticRelation | undefined {
  return world.relations.find(
    (r) => (r.kingdomAId === aId && r.kingdomBId === bId) || (r.kingdomAId === bId && r.kingdomBId === aId)
  );
}

export function getMaxMilitaryManpower(k: Kingdom): number {
  if (k.demographics?.cohorts) {
    const milPool = k.demographics.cohorts.young_adults.count + k.demographics.cohorts.adults.count;
    const scarcityMult = 1 - (k.demographics.missingGenerationDrag ?? 0) * 0.008;
    return Math.max(3000, Math.round(milPool * 0.18 * scarcityMult));
  }
  return Math.max(3000, Math.round(k.population * 0.08));
}

export function getCurrentMilitaryPersonnel(k: Kingdom): number {
  return k.military.infantry + k.military.cavalry + k.military.siege;
}

export function getTotalMilitaryPower(k: Kingdom): number {
  const age = getAgeInfo(k.techLevel);
  const raw = k.military.infantry + k.military.cavalry * 1.55 + k.military.siege * 2.0 + k.military.navy * 32;
  const supplyFactor = k.resources.iron > 20 ? 1 : 0.78;
  const mx = k.militaryExtended;
  const readinessMult = mx ? Math.max(0.7, Math.min(1.3, 0.72 + mx.readiness / 260 + mx.officerTraining / 450)) : 1.0;
  return Math.round(raw * age.militaryMultiplier * (0.5 + k.military.morale / 200) * supplyFactor * readinessMult);
}

export function getKingdomTerritories(world: WorldState, kingdomId: string): Territory[] {
  return world.territories.filter((t) => t.ownerId === kingdomId);
}

export function getNeighborKingdomIds(world: WorldState, kingdomId: string): string[] {
  const owned = getKingdomTerritories(world, kingdomId);
  const terrMap = new Map(world.territories.map((t) => [t.id, t]));
  const ids = new Set<string>();
  for (const t of owned) {
    for (const nid of t.neighbors) {
      const nt = terrMap.get(nid);
      if (nt && nt.ownerId && nt.ownerId !== kingdomId) {
        ids.add(nt.ownerId);
      }
    }
  }
  return Array.from(ids);
}

const TERRAIN_CARRYING_CAP: Record<TerrainType, number> = {
  fertile: 130_000,
  plains: 100_000,
  forest: 78_000,
  hills: 72_000,
  mountains: 55_000,
  desert: 52_000,
  tundra: 48_000,
};

export function computeKingdomCarryingCapacity(world: WorldState, k: Kingdom, owned?: Territory[]): number {
  const provinces = owned ?? getKingdomTerritories(world, k.id);
  if (provinces.length === 0) return 0;
  const baseCap = provinces.reduce((sum, t) => sum + (TERRAIN_CARRYING_CAP[t.terrain] ?? 80_000), 0);
  const climateMult =
    world.config.climate === 'monsoon'
      ? 1.06
      : world.config.climate === 'arid'
      ? 0.85
      : world.config.climate === 'glacial'
      ? 0.82
      : 1.0;
  const infraFactor =
    1 +
    Math.min(0.45, k.infrastructure.farms * 0.06) +
    Math.min(0.27, k.disciplines.agriculture * 0.03) +
    Math.min(0.25, k.techLevel * 0.025);
  return Math.max(60_000, Math.round(baseCap * climateMult * infraFactor));
}

/**
 * Ensures every non-collapsed kingdom has a valid owned capital territory and matching capitalName,
 * and marks kingdoms with zero provinces as collapsed.
 */
export function syncKingdomCapitals(world: WorldState): void {
  const validCapitalIds = new Set<string>();

  for (const k of world.kingdoms) {
    if (k.status === 'collapsed') continue;
    const owned = getKingdomTerritories(world, k.id);
    if (owned.length === 0) {
      k.status = 'collapsed';
      continue;
    }

    let cap = owned.find((t) => t.id === k.capitalTerritoryId);
    if (!cap) {
      cap = [...owned].sort((a, b) => b.population - a.population || b.development - a.development)[0];
      k.capitalTerritoryId = cap.id;
    }
    k.capitalName = cap.settlementName;
    validCapitalIds.add(cap.id);
  }

  for (const t of world.territories) {
    t.isCapital = t.ownerId !== null && validCapitalIds.has(t.id);
  }
}

function resolveEventLocation(world: WorldState, event: Omit<ChronicleEvent, 'id'>): string {
  const primaryId = event.kingdomIds[0];
  if (!primaryId) return event.location;
  const primary = world.kingdoms.find((k) => k.id === primaryId);
  if (!primary) return event.location;

  const ownedNames = new Set(getKingdomTerritories(world, primary.id).map((t) => t.settlementName));
  if (ownedNames.has(event.location)) return event.location;

  // For bilateral events (war/treaty/independence/transfer), allow any participating kingdom's owned province
  if (event.kingdomIds.length > 1) {
    for (const kid of event.kingdomIds) {
      const kOwned = getKingdomTerritories(world, kid);
      if (kOwned.some((t) => t.settlementName === event.location)) {
        return event.location;
      }
    }
  }

  const primaryOwned = getKingdomTerritories(world, primary.id);
  if (primaryOwned.length > 0) {
    const cap = primaryOwned.find((t) => t.id === primary.capitalTerritoryId) ?? primaryOwned[0];
    return cap.settlementName;
  }
  return event.location || primary.capitalName;
}

function addChronicle(world: WorldState, event: Omit<ChronicleEvent, 'id'>) {
  const location = resolveEventLocation(world, event);
  world.chronicle.unshift({
    ...event,
    location,
    id: `evt_${world.year}_${world.tickCount}_${world.chronicle.length + 1}`,
  });
  if (world.chronicle.length > 300) {
    world.chronicle.length = 300;
  }
}

function updateKingdomStatusFromWars(world: WorldState) {
  syncKingdomCapitals(world);
  for (const k of world.kingdoms) {
    if (k.status === 'collapsed') continue;
    const inWar = world.wars.some(
      (w) => w.status === 'active' && (w.attackerId === k.id || w.defenderId === k.id)
    );
    k.status = inWar ? 'at_war' : k.vassalOfId ? 'vassal' : 'active';
  }
}

function createWarBetween(
  world: WorldState,
  attacker: Kingdom,
  defender: Kingdom,
  casusBelli: string
): War | null {
  if (attacker.id === defender.id || attacker.status === 'collapsed' || defender.status === 'collapsed') {
    return null;
  }
  const existing = world.wars.find(
    (w) =>
      w.status === 'active' &&
      ((w.attackerId === attacker.id && w.defenderId === defender.id) ||
        (w.attackerId === defender.id && w.defenderId === attacker.id))
  );
  if (existing) return null;

  const defTerrs = getKingdomTerritories(world, defender.id);
  const atkTerrIds = new Set(getKingdomTerritories(world, attacker.id).map((t) => t.id));
  const borderTarget =
    defTerrs.find((t) => t.neighbors.some((nid) => atkTerrIds.has(nid))) ?? defTerrs[0];
  if (!borderTarget) return null;

  const war: War = {
    id: `war_${attacker.id}_${defender.id}_${world.year}_${world.wars.length + 1}`,
    name: `${attacker.adjective}–${defender.adjective} War`,
    attackerId: attacker.id,
    defenderId: defender.id,
    startYear: world.year,
    casusBelli,
    attackerScore: 0,
    attackerCasualties: 0,
    defenderCasualties: 0,
    activeSiege: {
      territoryId: borderTarget.id,
      territoryName: borderTarget.settlementName,
      besiegerId: attacker.id,
      fortIntegrity: Math.min(100, 65 + borderTarget.fortLevel * 12 + defender.infrastructure.fortifications * 5),
      daysElapsed: 1,
    },
    status: 'active',
  };
  world.wars.push(war);

  const rel = getRelation(world, attacker.id, defender.id);
  const previousTreaty = rel?.treaty ?? 'neutral';
  if (rel) {
    rel.score = Math.max(-100, rel.score - 45);
    rel.treaty = 'rivalry';
    rel.expiresYear = null;
    rel.summary = `Open war over ${casusBelli}.`;
  }

  attacker.status = 'at_war';
  defender.status = 'at_war';

  recordWarDeclaredMemory({
    worldYear: world.year,
    warId: war.id,
    warName: war.name,
    attacker,
    defender,
    previousTreaty,
    casusBelli,
    siegeLocation: borderTarget.settlementName,
    attackerPower: getTotalMilitaryPower(attacker),
    defenderPower: getTotalMilitaryPower(defender),
  });

  addChronicle(world, {
    year: world.year,
    type: 'war',
    title: `${war.name} Declared`,
    description: `${attacker.name} marched on ${defender.name} citing ${casusBelli}, opening a siege at ${borderTarget.settlementName}.`,
    location: borderTarget.settlementName,
    kingdomIds: [defender.id, attacker.id],
    consequence: `Border siege begun; prior treaties annulled.`,
  });

  return war;
}

function concludeWar(world: WorldState, war: War, winnerId: string | null, reason: string) {
  const lastSiegeLoc = war.activeSiege?.territoryName;
  war.status = 'ended';
  war.endYear = world.year;
  war.activeSiege = null;
  const attacker = world.kingdoms.find((k) => k.id === war.attackerId);
  const defender = world.kingdoms.find((k) => k.id === war.defenderId);
  if (!attacker || !defender) return;

  let treatySite = lastSiegeLoc;
  let reparationsPaid = 0;

  if (winnerId === attacker.id) {
    const defTerrs = getKingdomTerritories(world, defender.id);
    const seized = defTerrs.find((t) => !t.isCapital) ?? defTerrs[0];
    if (seized) {
      seized.ownerId = attacker.id;
      seized.occupierId = null;
      seized.isCapital = false;
      treatySite = seized.settlementName;
      transferAnnexedProvincePopulation({
        loser: defender,
        victor: attacker,
        province: seized,
        loserRemainingOwned: getKingdomTerritories(world, defender.id),
        victorOwned: getKingdomTerritories(world, attacker.id),
        year: world.year,
      });
      war.outcomeSummary = `${attacker.name} annexed ${seized.settlementName} and claimed war reparations.`;
      recordAnnexationMemory({
        worldYear: world.year,
        eventKey: `war_concl_${war.id}_${seized.id}`,
        victor: attacker,
        loser: defender,
        provinceName: seized.settlementName,
      });
    } else {
      war.outcomeSummary = `${attacker.name} prevailed in ${war.name}.`;
    }
    const rep = Math.min(defender.treasury, 450);
    reparationsPaid = Math.abs(
      applyTreasuryTransfer(defender, {
        year: world.year,
        delta: -rep,
        type: 'war_reparation',
        counterparty: attacker.name,
        explanation: `War indemnities paid under peace treaty for ${war.name}.`,
      })
    );
    applyTreasuryTransfer(attacker, {
      year: world.year,
      delta: reparationsPaid,
      type: 'war_reparation',
      counterparty: defender.name,
      explanation: `War indemnities received from ${defender.name} ending ${war.name}.`,
    });
    attacker.influence = Math.min(100, attacker.influence + 6);
  } else if (winnerId === defender.id) {
    const rep = Math.min(attacker.treasury, 400);
    reparationsPaid = Math.abs(
      applyTreasuryTransfer(attacker, {
        year: world.year,
        delta: -rep,
        type: 'war_reparation',
        counterparty: defender.name,
        explanation: `War indemnities paid to ${defender.name} ending ${war.name}.`,
      })
    );
    applyTreasuryTransfer(defender, {
      year: world.year,
      delta: reparationsPaid,
      type: 'war_reparation',
      counterparty: attacker.name,
      explanation: `War indemnities secured from ${attacker.name} ending ${war.name}.`,
    });
    defender.influence = Math.min(100, defender.influence + 5);
    war.outcomeSummary = `${defender.name} repelled the invasion and secured ${reparationsPaid} gold in indemnities.`;
  } else {
    war.outcomeSummary = `White peace signed (${reason}).`;
  }

  recordWarConclusionMemory({
    worldYear: world.year,
    warId: war.id,
    warName: war.name,
    attacker,
    defender,
    winnerId,
    reparationsPaid,
    reason,
  });

  if (getKingdomTerritories(world, defender.id).length === 0) {
    defender.status = 'collapsed';
    recordKingdomCollapseMemory({
      worldYear: world.year,
      collapsed: defender,
      conqueror: winnerId === attacker.id ? attacker : undefined,
      reason,
    });
  }

  syncKingdomCapitals(world);

  const rel = getRelation(world, attacker.id, defender.id);
  if (rel) {
    rel.treaty = 'truce';
    rel.expiresYear = world.year + 6;
    rel.score = Math.min(0, rel.score + 20);
    rel.summary = `Peace truce until ${world.year + 6} A.F.`;
  }

  const fallbackSite =
    getKingdomTerritories(world, defender.id)[0]?.settlementName ??
    getKingdomTerritories(world, attacker.id)[0]?.settlementName ??
    attacker.capitalName;

  addChronicle(world, {
    year: world.year,
    type: 'treaty',
    title: `Peace Ends the ${war.name}`,
    description: war.outcomeSummary ?? reason,
    location: treatySite ?? fallbackSite,
    kingdomIds: [winnerId === attacker.id ? attacker.id : defender.id, attacker.id === winnerId ? defender.id : attacker.id],
    consequence: `6-year truce enacted; surviving legions stood down.`,
  });

  updateKingdomStatusFromWars(world);
  markCollapsedCounterpartsInWorld(world);
}

function splitKingdomIndependence(world: WorldState, parent: Kingdom, rng: SeededRNG): Kingdom | null {
  const owned = getKingdomTerritories(world, parent.id).filter((t) => t.id !== parent.capitalTerritoryId);
  if (owned.length === 0) return null;

  const breakaway = owned[owned.length - 1];
  const newId = `k_${world.kingdoms.length + 1}_${world.year}`;
  const rebelColors = ['#7F8FC2', '#D49A3A', '#4E8D9C', '#A3586D', '#648F84'];
  const color = rng.pick(rebelColors);
  const newName = `Free Realm of ${breakaway.settlementName}`;
  const gov: GovernmentType = rng.pick(['Republic', 'Oligarchy', 'Monarchy']);
  const leaderName = `${rng.pick(['Cassian', 'Freya', 'Alaric', 'Nadia', 'Soren'])} ${rng.pick(['Vane', 'Kastel', 'Thorne', 'Dorn'])}`;

  breakaway.ownerId = newId;
  breakaway.isCapital = true;
  breakaway.occupierId = null;

  const transferredPop = Math.max(25000, Math.min(breakaway.population, Math.round(parent.population * 0.25)));
  const parentOrigPop = parent.population;
  const breakawayOrigPop = breakaway.population;
  breakaway.population = transferredPop;

  const safeProvider: AIProviderId = isCloudProvider(world.aiSettings.defaultProvider)
    ? world.aiSettings.defaultProvider
    : 'local';

  const rebelKingdom: Kingdom = {
    id: newId,
    name: newName,
    adjective: breakaway.settlementName,
    color,
    secondaryColor: '#1D2E5B',
    emblem: 'star',
    status: 'active',
    vassalOfId: null,
    capitalTerritoryId: breakaway.id,
    capitalName: breakaway.settlementName,
    government: gov,
    successionLaw: gov === 'Monarchy' ? 'Primogeniture' : 'Senate Vote',
    ruler: {
      id: `ruler_${newId}`,
      name: leaderName,
      title: gov === 'Monarchy' ? 'King' : 'Archon',
      age: rng.int(28, 48),
      dynasty: `House ${leaderName.split(' ')[1]}`,
      personality: rng.pick(['defensive', 'diplomatic', 'opportunistic']),
      riskTolerance: rng.int(40, 75),
      objectives: [`Defend ${breakaway.settlementName} independence`, `Seek trade alliances`],
      memories: [`Led the ${breakaway.settlementName} secession in ${world.year} A.F.`],
      legitimacy: 78,
    },
    population: transferredPop,
    urbanization: parent.urbanization,
    treasury: Math.max(500, Math.round(parent.treasury * 0.2)),
    taxRate: 12,
    food: Math.max(400, Math.round(parent.food * 0.22)),
    foodDemand: 0,
    resources: {
      grain: 120,
      iron: 70,
      gold: 30,
      timber: 90,
      stone: 80,
      spices: 30,
      coal: 20,
    },
    military: {
      infantry: Math.max(1500, Math.min(Math.round(transferredPop * 0.05), Math.round(parent.military.infantry * 0.22))),
      cavalry: Math.max(300, Math.min(Math.round(transferredPop * 0.015), Math.round(parent.military.cavalry * 0.18))),
      siege: 120,
      navy: breakaway.isCoastal ? 10 : 0,
      morale: 85,
      upkeep: 0,
      generalName: `General ${leaderName}`,
    },
    infrastructure: {
      farms: 1,
      roads: 1,
      markets: 1,
      mines: 1,
      fortifications: 1,
      workshops: 0,
      ports: breakaway.isCoastal ? 1 : 0,
      universities: 0,
      hospitals: 0,
      factories: 0,
    },
    techLevel: parent.techLevel,
    techProgress: 15,
    activeResearch: parent.activeResearch,
    disciplines: { ...parent.disciplines },
    stability: 72,
    happiness: 75,
    corruption: 10,
    influence: 45,
    aiConfig: {
      provider: safeProvider,
      model: world.aiSettings.defaultModel,
      enabled: safeProvider !== 'local',
      lastDecisionYear: world.year,
      lastDecisionStatus: 'executed',
      lastReasoning: 'Securing nascent sovereignty after breaking from former overlord.',
      lastActionSummary: 'Proclaimed independence',
      lastOutcomeNote: `Independence declared in ${world.year} A.F.`,
      pendingDecision: null,
      decisionHistory: [
        {
          id: `dec_indep_${newId}_${world.year}`,
          action: 'hold_steady',
          edictTitle: 'Proclaimed independence',
          reasoning: 'Securing nascent sovereignty after breaking from former overlord.',
          issuedYear: world.year,
          resolvedYear: world.year,
          status: 'executed',
          outcomeNote: `Seceded from ${parent.name} at ${breakaway.settlementName}.`,
          source: 'local',
        },
      ],
    },
    blessedUntilYear: 0,
    cursedUntilYear: 0,
    lastPopGrowthPct: 0.8,
    lastTreasuryDelta: 60,
  };

  const transferredCash = Math.abs(
    applyTreasuryTransfer(parent, {
      year: world.year,
      delta: -Math.min(parent.treasury, rebelKingdom.treasury),
      type: 'migration_opening',
      counterparty: rebelKingdom.name,
      explanation: `Provincial treasury seized during ${breakaway.settlementName} secession.`,
    })
  );
  rebelKingdom.treasury = transferredCash;
  parent.stability = Math.min(100, parent.stability + 18);

  for (const other of world.kingdoms) {
    world.relations.push({
      id: `rel_${newId}_${other.id}`,
      kingdomAId: newId,
      kingdomBId: other.id,
      score: other.id === parent.id ? -65 : 10,
      treaty: other.id === parent.id ? 'rivalry' : 'neutral',
      expiresYear: null,
      summary: other.id === parent.id ? 'Bitter secessionist rivalry.' : 'Initial diplomatic recognition.',
    });
  }

  world.kingdoms.push(rebelKingdom);
  ensureKingdomAIBudget(rebelKingdom, world.year);
  ensureKingdomStockpiles(rebelKingdom);
  ensureTechState(rebelKingdom);
  syncLegacyTechFromTree(rebelKingdom);
  ensureSociety(rebelKingdom, [breakaway]);
  ensureInstitutions(rebelKingdom, [breakaway]);
  ensurePolitics(rebelKingdom, world.year);
  ensureMilitaryExtended(rebelKingdom);
  ensureEconomy(rebelKingdom);
  ensureHealth(rebelKingdom);
  // Transfer exact cohort share from parent to newly seceded rebel kingdom (conserves world population)
  rebelKingdom.population = 0;
  const parentOwnedAfter = getKingdomTerritories(world, parent.id);
  transferPopulationBetweenKingdoms({
    src: parent,
    dst: rebelKingdom,
    amount: Math.min(parentOrigPop - 15_000, transferredPop),
    srcOwned: parentOwnedAfter,
    dstOwned: [breakaway],
    kind: 'secession',
    year: world.year,
    reason: `Secession of ${breakaway.settlementName}`,
  });
  if (rebelKingdom.population === 0) {
    rebelKingdom.population = Math.max(20_000, Math.min(breakawayOrigPop, transferredPop));
    ensureDemographics(rebelKingdom, [breakaway], world.year);
  }
  syncProvinceDemographics(parent, parentOwnedAfter, true);
  syncProvinceDemographics(rebelKingdom, [breakaway], true);
  initializeLivingEconomy(rebelKingdom, [breakaway], world.year);
  syncKingdomCapitals(world);
  syncWorldMemoriesBaseline(world);
  recordRebellionOrSecessionMemory({
    worldYear: world.year,
    eventKey: `indep_${newId}`,
    parent,
    rebel: rebelKingdom,
    location: breakaway.settlementName,
  });

  addChronicle(world, {
    year: world.year,
    type: 'independence',
    title: `${newName} Declares Sovereignty`,
    description: `Amid political unrest in ${parent.name}, ${leaderName} proclaimed an independent ${gov} centered at ${breakaway.settlementName}.`,
    location: breakaway.settlementName,
    kingdomIds: [newId, parent.id],
    consequence: `New state formed with ${transferredPop.toLocaleString()} citizens.`,
  });

  return rebelKingdom;
}

function expirePendingDecisionsForKingdom(k: Kingdom, currentYear: number): void {
  if (!k.aiConfig.pendingDecision) return;
  const pending = k.aiConfig.pendingDecision;
  if (pending.expiresYear !== undefined && currentYear >= pending.expiresYear) {
    const expired: AIDecisionRecord = {
      ...pending,
      status: 'expired',
      resolvedYear: currentYear,
      outcomeNote: `${pending.edictTitle} lapsed in ${currentYear} A.F. without ratification.`,
    };
    k.aiConfig.pendingDecision = null;
    k.aiConfig.decisionHistory = [expired, ...(k.aiConfig.decisionHistory ?? [])].slice(0, 10);
  }
}

export function stepSimulation(inputWorld: WorldState): WorldState {
  const world = cloneWorld(inputWorld);
  const rng = new SeededRNG(world.rngState);
  world.year += 1;
  world.tickCount += 1;

  syncKingdomCapitals(world);
  syncWorldMemoriesBaseline(world);

  // 1. Update each active kingdom's economy, population, research, and stability
  for (const k of world.kingdoms) {
    if (k.status === 'collapsed') continue;

    expirePendingDecisionsForKingdom(k, world.year);

    const owned = getKingdomTerritories(world, k.id);
    if (owned.length === 0) {
      k.status = 'collapsed';
      recordKingdomCollapseMemory({
        worldYear: world.year,
        collapsed: k,
        reason: 'Territorial dissolution',
      });
      addChronicle(world, {
        year: world.year,
        type: 'collapse',
        title: `Fall of ${k.name}`,
        description: `Stripped of its final provinces, ${k.name} passed into history.`,
        location: k.capitalName,
        kingdomIds: [k.id],
        consequence: `Kingdom dissolved.`,
      });
      continue;
    }

    applyYearlyMemoryDecay(k, world.year);

    const ageInfo = getAgeInfo(k.techLevel);
    const blessed = k.blessedUntilYear >= world.year;
    const cursed = k.cursedUntilYear >= world.year;
    const blessMult = blessed ? 1.2 : cursed ? 0.8 : 1.0;

    // Carrying capacity & Food balance (sustainable across thousands of years without explosive runaway)
    const carryingCap = computeKingdomCarryingCapacity(world, k, owned);
    const foodProduced = Math.round(
      (owned.reduce((acc, t) => acc + (t.terrain === 'fertile' ? 320 : t.terrain === 'plains' ? 235 : 155), 0) +
        k.infrastructure.farms * 180) *
        (1 + k.disciplines.agriculture * 0.08 + k.techLevel * 0.04) *
        (world.config.climate === 'arid' ? 0.85 : world.config.climate === 'monsoon' ? 1.08 : world.config.climate === 'glacial' ? 0.86 : 1.0) *
        blessMult
    );
    const foodDemand = Math.max(120, Math.round(k.population / 320));
    k.foodDemand = foodDemand;
    k.food = Math.max(0, Math.min(20_000, k.food + foodProduced - foodDemand));
    const famine = k.food === 0 && foodProduced < foodDemand * 0.95;

    // Single authoritative extraction runs inside stepResourcesAndDiscoveries (no duplicate extraction!)
    const { exportResourceIncome } = stepResourcesAndDiscoveries(world, k, owned, rng, addChronicle);
    const { researchLaborBonus, unrestPressure } = stepSociety(k, owned, famine);
    const { institutionalEfficiency, civilWarTaxPenalty } = stepPoliticsAndInstitutions(
      world,
      k,
      owned,
      rng,
      unrestPressure,
      addChronicle
    );
    const { diseaseMortalityRate } = stepPublicHealth(world, k, owned, famine, rng, addChronicle);
    stepMilitarySystem(world, k);

    // Trade bonuses
    const activeTradeCount = world.relations.filter(
      (r) => (r.kingdomAId === k.id || r.kingdomBId === k.id) && (r.treaty === 'trade' || r.treaty === 'alliance')
    ).length;

    const armyUpkeep = Math.round(
      (k.military.infantry * 0.022 + k.military.cavalry * 0.048 + k.military.siege * 0.08 + k.military.navy * 1.5) *
        (k.status === 'at_war' ? 1.4 : 1.0)
    );
    k.military.upkeep = armyUpkeep;

    // Unified Living Economy Engine (handles budget, debt, arrears, banking, FX, inflation, construction, trade, households, ledger & audit)
    const { netTreasuryDelta } = stepLivingEconomy(
      world,
      k,
      owned,
      rng,
      {
        famine,
        exportResourceIncome: Math.round(exportResourceIncome * blessMult),
        institutionalEfficiency,
        civilWarTaxPenalty,
        activeTradePartners: activeTradeCount,
        armyUpkeep,
        diseaseMortalityRate,
      },
      addChronicle
    );
    const netDelta = netTreasuryDelta;
    k.lastTreasuryDelta = netDelta;

    // Economic cascade into military morale, desertion & coup risk
    const ecNow = k.economyV2;
    const unpaidArrears = ecNow?.budget.arrearsAccumulated ?? 0;
    const debtCrisisNow = Boolean(k.economy?.inDefault) || (ecNow?.budget.debtToGdpPct ?? 0) >= 120;
    const bankPanicNow = (ecNow?.banking.bankFailuresThisYear ?? 0) > 0;
    const hyperinflNow = Boolean(ecNow?.currency.hyperinflationActive);

    if (k.treasury === 0 && (netDelta < 0 || unpaidArrears > 0)) {
      k.military.morale = Math.max(15, k.military.morale - (unpaidArrears > 0 ? 6 : 4));
      k.stability = Math.max(6, k.stability - (unpaidArrears > 0 ? 3 : 2));
      // Unpaid soldiers desert when payroll arrears persist
      if (unpaidArrears > 0 && k.military.infantry > 800) {
        const desertFrac = Math.min(0.14, 0.04 + Math.max(0, 45 - k.military.morale) * 0.002);
        k.military.infantry = Math.max(600, Math.round(k.military.infantry * (1 - desertFrac)));
        k.military.cavalry = Math.max(100, Math.round(k.military.cavalry * (1 - desertFrac)));
      }
    } else if (k.military.morale < 100) {
      k.military.morale = Math.min(100, k.military.morale + 1);
    }

    // Military coup pressure if both stability and morale collapse under sustained fiscal crisis
    if (k.stability < 20 && k.military.morale < 35 && unpaidArrears > 0 && rng.chance(0.12)) {
      k.ruler.legitimacy = Math.max(15, k.ruler.legitimacy - 15);
      k.stability = Math.max(5, k.stability - 4);
      addChronicle(world, {
        year: world.year,
        type: 'rebellion',
        title: `Mutiny & Coup Plot in ${k.name}`,
        description: `Unpaid garrisons and economic ruin eroded loyalty to ${k.ruler.title} ${k.ruler.name}, sparking open barracks unrest.`,
        location: k.capitalName,
        kingdomIds: [k.id],
        consequence: `Legitimacy dropped to ${k.ruler.legitimacy}%; military morale at ${k.military.morale}%.`,
      });
    }

    // Peacetime demobilization & manpower ceiling enforcement
    const maxManpower = getMaxMilitaryManpower(k);
    const totalTroops = getCurrentMilitaryPersonnel(k);
    if (totalTroops > maxManpower || (k.status !== 'at_war' && totalTroops > k.population * 0.055) || (k.treasury === 0 && netDelta < 0)) {
      const trimRate = totalTroops > maxManpower ? 0.12 : 0.04;
      k.military.infantry = Math.max(800, Math.round(k.military.infantry * (1 - trimRate)));
      k.military.cavalry = Math.max(150, Math.round(k.military.cavalry * (1 - trimRate)));
      k.military.siege = Math.max(0, Math.round(k.military.siege * (1 - trimRate * 0.5)));
    }

    // Full Cohort Demographic Engine (births, age-specific deaths, life expectancy, ageing, urban/rural & living conditions)
    const wasAtWarLastYear = k.status === 'at_war';
    const demoOut = stepDemographics(
      world,
      k,
      owned,
      {
        famine,
        foodProduced,
        foodDemand,
        carryingCapacity: carryingCap,
        diseaseMortalityRate,
        blessed,
        cursed,
        wasAtWarLastYear,
      },
      rng,
      addChronicle
    );

    // Happiness & Stability driven by affordability, employment, poverty, inflation, banking, demographics & security
    const taxPenalty = Math.max(0, k.taxRate - 18) * 1.25;
    const econUnempPenalty = Math.max(0, (ecNow?.labor.unemploymentRate ?? 8) - 10) * 0.7;
    const econPovertyPenalty = Math.max(0, (ecNow?.povertyRatePct ?? 20) - 22) * 0.38;
    const econInflPenalty = Math.max(0, (ecNow?.currency.inflationRate ?? 2) - 5) * 0.85;
    const econBankPenalty = bankPanicNow ? 9 : 0;
    const demoUnrestPenalty =
      Math.round(demoOut.youthUnrestPressure * 0.5 + demoOut.housingUnrestPressure * 0.5 + demoOut.migrationTensionUnrest * 0.45);
    const happinessTarget = Math.max(
      8,
      Math.min(
        98,
        74 -
          taxPenalty -
          econUnempPenalty -
          econPovertyPenalty -
          econInflPenalty -
          econBankPenalty -
          demoUnrestPenalty -
          (famine ? 24 : 0) -
          (k.status === 'at_war' ? 7 : 0) -
          Math.round(unrestPressure * 0.5) +
          (blessed ? 14 : 0) -
          (cursed ? 18 : 0)
      )
    );
    k.happiness = Math.round(k.happiness * 0.75 + happinessTarget * 0.25);

    const stabilityDelta =
      (k.happiness >= 65 ? 1 : k.happiness < 40 ? -3 : k.happiness < 28 ? -5 : 0) +
      (famine ? -4 : 0) +
      (debtCrisisNow ? -2 : 0) +
      (bankPanicNow ? -3 : 0) +
      (hyperinflNow ? -4 : 0) +
      (demoOut.youthUnrestPressure >= 8 ? -1 : 0) +
      (demoOut.migrationTensionUnrest >= 8 ? -1 : 0) +
      (k.treasury > 500 ? 1 : -1) -
      (cursed ? 3 : 0);
    k.stability = Math.max(5, Math.min(100, k.stability + stabilityDelta));

    // 34-Era, 20-Discipline Technology Research & Cross-Border Diffusion
    stepTechnology(world, k, researchLaborBonus, rng, addChronicle);

    // Ruler aging & succession
    k.ruler.age += 1;
    if (k.ruler.age > 72 && rng.chance(0.28)) {
      const oldName = `${k.ruler.title} ${k.ruler.name}`;
      const newFirst = rng.pick(['Valerius', 'Katarina', 'Aeliana', 'Marcus', 'Helena', 'Alaric', 'Tariq', 'Soren']);
      const sameDynasty = k.government === 'Monarchy' || k.government === 'Empire';
      const newLast = sameDynasty ? k.ruler.name.split(' ').slice(-1)[0] : rng.pick(['Vance', 'Thorne', 'Castell', 'Solari']);
      k.ruler.name = `${newFirst} ${newLast}`;
      k.ruler.age = rng.int(22, 42);
      k.ruler.legitimacy = rng.int(62, 90);
      k.ruler.personality = rng.pick<PersonalityType>([
        'diplomatic', 'militaristic', 'expansionist', 'economic', 'defensive', 'cautious', 'ambitious',
      ]);
      recordSuccessionMemory({
        worldYear: world.year,
        kingdom: k,
        previousRulerName: oldName,
      });
      addChronicle(world, {
        year: world.year,
        type: 'succession',
        title: `Succession in ${k.name}`,
        description: `Following the passing of ${oldName}, ${k.ruler.title} ${k.ruler.name} assumed leadership of ${k.name}.`,
        location: k.capitalName,
        kingdomIds: [k.id],
        consequence: `New ruler temperament: ${k.ruler.personality}.`,
      });
    }

    // Political Instability: Secession / Independence Check (capped so realms don't hyper-fragment)
    const activeCountNow = world.kingdoms.filter((km) => km.status !== 'collapsed').length;
    if (k.stability < 18 && owned.length >= 3 && activeCountNow < 14 && rng.chance(0.18)) {
      splitKingdomIndependence(world, k, rng);
    }
  }

  // 1b. World Migration & Displacement (internal, voluntary, refugees, displacement & return — strictly population-conserving)
  stepWorldMigration(world, rng, addChronicle);

  // 2. Age notable citizens
  for (const c of world.citizens) {
    if (!c.alive) continue;
    c.age += 1;
    if (c.age > 75 && rng.chance(0.24)) {
      c.alive = false;
      c.history.unshift({ year: world.year, text: `Passed away peacefully at age ${c.age}.` });
      if (c.heirName) {
        const k = world.kingdoms.find((km) => km.id === c.kingdomId && km.status !== 'collapsed');
        if (k) {
          const heirCitizen: Citizen = {
            ...c,
            id: `cit_heir_${world.year}_${rng.int(100, 999)}`,
            name: c.heirName,
            age: rng.int(20, 32),
            alive: true,
            fatherName: c.name,
            spouseName: null,
            heirName: null,
            wealth: Math.round(c.wealth * 0.8),
            influence: Math.max(25, Math.round(c.influence * 0.7)),
            history: [{ year: world.year, text: `Inherited ${c.house} estates upon the passing of ${c.name}.` }],
          };
          world.citizens.push(heirCitizen);
        }
      }
    }
  }

  // 3. Resolve Active Wars & Sieges
  for (const war of world.wars) {
    if (war.status !== 'active') continue;
    const atk = world.kingdoms.find((k) => k.id === war.attackerId);
    const def = world.kingdoms.find((k) => k.id === war.defenderId);
    if (!atk || !def || atk.status === 'collapsed' || def.status === 'collapsed') {
      concludeWar(world, war, atk?.status === 'collapsed' ? def?.id ?? null : atk?.id ?? null, 'Collapse of belligerent');
      continue;
    }

    const atkPower = getTotalMilitaryPower(atk) * (0.85 + rng.next() * 0.3);
    const defTerr = war.activeSiege
      ? world.territories.find((t) => t.id === war.activeSiege?.territoryId)
      : undefined;
    const terrainDefense =
      defTerr?.terrain === 'mountains' ? 1.35 : defTerr?.terrain === 'hills' ? 1.18 : 1.0;
    const defPower = getTotalMilitaryPower(def) * terrainDefense * (0.85 + rng.next() * 0.3);

    const ratio = atkPower / Math.max(1, defPower);
    const atkCas = rng.int(180, 620);
    const defCas = rng.int(180, 620);
    war.attackerCasualties += atkCas;
    war.defenderCasualties += defCas;
    atk.military.infantry = Math.max(200, atk.military.infantry - atkCas);
    def.military.infantry = Math.max(200, def.military.infantry - defCas);
    applyWarDemographicCasualties({
      attacker: atk,
      defender: def,
      attackerOwned: getKingdomTerritories(world, atk.id),
      defenderOwned: getKingdomTerritories(world, def.id),
      atkMilCasualties: atkCas,
      defMilCasualties: defCas,
      siegeProvince: war.activeSiege && defTerr && defTerr.ownerId === def.id ? defTerr : undefined,
      year: world.year,
    });

    if (war.activeSiege && defTerr && defTerr.ownerId === def.id) {
      war.activeSiege.daysElapsed += 30;
      if (ratio > 1.05) {
        war.activeSiege.fortIntegrity = Math.max(0, war.activeSiege.fortIntegrity - rng.int(18, 34));
        war.attackerScore = Math.min(100, war.attackerScore + rng.int(10, 22));
      } else {
        war.activeSiege.fortIntegrity = Math.min(100, war.activeSiege.fortIntegrity + rng.int(4, 10));
        war.attackerScore = Math.max(-100, war.attackerScore - rng.int(10, 20));
      }

      if (war.activeSiege.fortIntegrity <= 0) {
        const conqueredName = defTerr.settlementName;
        defTerr.ownerId = atk.id;
        defTerr.occupierId = null;
        defTerr.isCapital = false;
        war.attackerScore = Math.min(100, war.attackerScore + 25);
        transferAnnexedProvincePopulation({
          loser: def,
          victor: atk,
          province: defTerr,
          loserRemainingOwned: getKingdomTerritories(world, def.id),
          victorOwned: getKingdomTerritories(world, atk.id),
          year: world.year,
        });

        recordAnnexationMemory({
          worldYear: world.year,
          eventKey: `siege_${war.id}_${defTerr.id}_${world.year}`,
          victor: atk,
          loser: def,
          provinceName: conqueredName,
        });

        syncKingdomCapitals(world);

        addChronicle(world, {
          year: world.year,
          type: 'war',
          title: `${conqueredName} Falls to ${atk.adjective} Forces`,
          description: `After a grueling siege, ${atk.name} breached the walls of ${conqueredName}, wresting it from ${def.name}.`,
          location: conqueredName,
          kingdomIds: [atk.id, def.id],
          consequence: `Province annexed by ${atk.name}.`,
        });

        const remainingDef = getKingdomTerritories(world, def.id);
        if (remainingDef.length === 0) {
          concludeWar(world, war, atk.id, 'Total conquest');
        } else {
          const nextTarget = remainingDef[0];
          war.activeSiege = {
            territoryId: nextTarget.id,
            territoryName: nextTarget.settlementName,
            besiegerId: atk.id,
            fortIntegrity: 75,
            daysElapsed: 1,
          };
        }
      }
    }

    const duration = world.year - war.startYear;
    if (war.status === 'active') {
      if (war.attackerScore >= 65) {
        concludeWar(world, war, atk.id, 'Decisive offensive victory');
      } else if (war.attackerScore <= -60) {
        concludeWar(world, war, def.id, 'Successful homeland defense');
      } else if (duration >= 6 && rng.chance(0.45)) {
        concludeWar(world, war, null, 'Mutual war exhaustion');
      }
    }
  }

  // 4. Diplomatic Treaty & Proposal Expiration
  for (const rel of world.relations) {
    if (rel.expiresYear && world.year >= rel.expiresYear) {
      rel.treaty = 'neutral';
      rel.expiresYear = null;
      rel.summary = 'Previous treaty expired; relations reset to neutral.';
    }
  }

  for (const prop of world.proposals) {
    if (prop.status === 'pending' && world.year - prop.year >= 4) {
      prop.status = 'rejected';
    }
  }

  // 5. Natural Events & Unpredictability (using verified owned territory locations)
  syncKingdomCapitals(world);
  const eventProb =
    world.config.eventFrequency === 'cataclysmic'
      ? 0.42
      : world.config.eventFrequency === 'dynamic'
      ? 0.24
      : 0.1;
  const activeKingdoms = world.kingdoms.filter((k) => k.status !== 'collapsed');
  if (activeKingdoms.length > 0 && rng.chance(eventProb)) {
    const target = rng.pick(activeKingdoms);
    const owned = getKingdomTerritories(world, target.id);
    if (owned.length > 0) {
      const capSite = owned.find((t) => t.id === target.capitalTerritoryId)?.settlementName ?? owned[0].settlementName;
      const regionalSite = rng.pick(owned).settlementName;
      const evKind = rng.pick(['drought', 'flood', 'plague', 'mineral_discovery', 'political_crisis'] as const);
      if (evKind === 'drought') {
        target.food = Math.max(0, Math.round(target.food * 0.55));
        target.happiness = Math.max(15, target.happiness - 10);
        recordDisasterOrTraumaMemory({
          worldYear: world.year,
          eventKey: `nat_drought_${target.id}_${world.year}`,
          kingdom: target,
          title: `Great Drought of ${world.year}`,
          summary: `Scorched harvests around ${regionalSite} depleted granaries across ${target.name}.`,
          location: regionalSite,
          traumaDelta: 9,
          traditionUnlocked: 'Granary Rationing Guilds',
        });
        addChronicle(world, {
          year: world.year,
          type: 'disaster',
          title: `Severe Drought Across ${target.name}`,
          description: `Scorched harvests around ${regionalSite} in ${target.name} depleted royal granaries by nearly half.`,
          location: regionalSite,
          kingdomIds: [target.id],
          consequence: `Food reserves fell to ${target.food.toLocaleString()}.`,
        });
      } else if (evKind === 'plague') {
        const mitigated = target.infrastructure.hospitals > 0 || target.disciplines.medicine >= 5;
        const loss = mitigated ? 0.025 : 0.055;
        // Apply cohort-weighted epidemic mortality once without double-subtracting active outbreak mortality
        const actualDeaths = applyDemographicDisasterDeaths({
          world,
          k: target,
          owned,
          lossFraction: loss,
          kind: 'plague',
          label: `Fever Plague of ${world.year}`,
        });
        target.stability = Math.max(10, target.stability - (mitigated ? 4 : 11));
        recordDisasterOrTraumaMemory({
          worldYear: world.year,
          eventKey: `nat_plague_${target.id}_${world.year}`,
          kingdom: target,
          title: `Fever Plague of ${world.year}`,
          summary: mitigated
            ? `Hospitals and civic quarantine contained pestilence in ${capSite}.`
            : `Virulent fever swept through ${capSite}, scarring the realm.`,
          location: capSite,
          traumaDelta: mitigated ? 6 : 14,
          traditionUnlocked: mitigated ? 'Civic Quarantine Orders' : undefined,
        });
        addChronicle(world, {
          year: world.year,
          type: 'disaster',
          title: `Fever Outbreak in ${capSite}`,
          description: mitigated
            ? `Quarantine guilds and hospitals contained an outbreak in ${capSite}.`
            : `A virulent fever swept through ${capSite} and nearby settlements in ${target.name}.`,
          location: capSite,
          kingdomIds: [target.id],
          consequence: `Claimed ${actualDeaths.toLocaleString()} lives (${Math.round(loss * 100)}% mortality shock).`,
        });
      } else if (evKind === 'mineral_discovery') {
        // Real discovery adds mineable reserves to a province deposit rather than inventing treasury cash
        const tOwned = getKingdomTerritories(world, target.id);
        const luckyProv = tOwned[0];
        if (luckyProv) {
          luckyProv.deposits = luckyProv.deposits ?? [];
          const goldDep = luckyProv.deposits.find((d) => d.resource === 'gold');
          if (goldDep) {
            goldDep.discovered = true;
            goldDep.reserves += 180;
            goldDep.maxReserves += 180;
          } else {
            luckyProv.deposits.push({
              resource: 'gold',
              reserves: 180,
              maxReserves: 180,
              depletionRate: 4,
              extractionCost: 12,
              requiredSubEra: 3,
              strategicImportance: 80,
              discovered: true,
              discoveredYear: world.year,
            });
          }
        }
        recordDiscoveryOrBlessingMemory({
          worldYear: world.year,
          eventKey: `nat_gold_${target.id}_${world.year}`,
          kingdom: target,
          title: `Gold Rush of ${regionalSite}`,
          summary: `Prospector guilds uncovered rich ore seams near ${regionalSite}.`,
          location: regionalSite,
          tradition: `Miners Guild of ${regionalSite}`,
        });
        addChronicle(world, {
          year: world.year,
          type: 'discovery',
          title: `Rich Gold Vein Struck Near ${regionalSite}`,
          description: `Prospector guilds in ${target.name} uncovered high-grade ore deposits outside ${regionalSite} (+180 recoverable reserves).`,
          location: regionalSite,
          kingdomIds: [target.id],
          consequence: `New gold reserves opened for extraction (royalties rise as ore is mined).`,
        });
      } else if (evKind === 'flood') {
        target.food = Math.max(0, target.food - 250);
        const reliefPaid = Math.abs(
          applyTreasuryTransfer(target, {
            year: world.year,
            delta: -180,
            type: 'disaster_relief',
            counterparty: `${regionalSite} Flood Relief`,
            explanation: `Emergency flood recovery spending in ${regionalSite}.`,
          })
        );
        recordDisasterOrTraumaMemory({
          worldYear: world.year,
          eventKey: `nat_flood_${target.id}_${world.year}`,
          kingdom: target,
          title: `Flooding of ${regionalSite}`,
          summary: `Spring deluges washed out bridges and lowlands near ${regionalSite}.`,
          location: regionalSite,
          traumaDelta: 7,
        });
        addChronicle(world, {
          year: world.year,
          type: 'disaster',
          title: `River Flooding in ${regionalSite}`,
          description: `Spring deluges washed out bridges and lowlands near ${regionalSite} within ${target.name}.`,
          location: regionalSite,
          kingdomIds: [target.id],
          consequence: `Emergency relief cost ${reliefPaid} ${target.economyV2?.currency.code ?? 'Gold'}.`,
        });
      } else {
        target.stability = Math.max(10, target.stability - 12);
        recordRebellionOrSecessionMemory({
          worldYear: world.year,
          eventKey: `nat_crisis_${target.id}_${world.year}`,
          parent: target,
          location: capSite,
        });
        addChronicle(world, {
          year: world.year,
          type: 'rebellion',
          title: `Factional Intrigue in ${capSite}`,
          description: `Rival nobles in ${target.name} challenged ${target.ruler.title} ${target.ruler.name}'s taxation edicts.`,
          location: capSite,
          kingdomIds: [target.id],
          consequence: `Stability dropped to ${target.stability}%.`,
        });
      }
    }
  }

  updateKingdomStatusFromWars(world);
  markCollapsedCounterpartsInWorld(world);
  world.rngState = rng.getState();
  world.updatedAt = new Date().toISOString();
  return world;
}

export function resolveTargetKingdom(world: WorldState, actor: Kingdom, rawTarget?: string): Kingdom | undefined {
  if (!rawTarget) return undefined;
  const clean = rawTarget.trim().toLowerCase();
  if (!clean) return undefined;

  return world.kingdoms.find((km) => {
    if (km.id === actor.id || km.status === 'collapsed') return false;
    return (
      km.id.toLowerCase() === clean ||
      km.name.toLowerCase() === clean ||
      km.adjective.toLowerCase() === clean ||
      km.capitalName.toLowerCase() === clean
    );
  });
}

export function canDeclareWar(
  world: WorldState,
  attacker: Kingdom,
  defender: Kingdom
): { allowed: boolean; reason?: string } {
  if (attacker.id === defender.id) {
    return { allowed: false, reason: 'Cannot declare war on self.' };
  }
  if (attacker.status === 'collapsed' || defender.status === 'collapsed') {
    return { allowed: false, reason: 'Collapsed kingdom cannot engage in war.' };
  }
  const activeWithTarget = world.wars.some(
    (w) =>
      w.status === 'active' &&
      ((w.attackerId === attacker.id && w.defenderId === defender.id) ||
        (w.attackerId === defender.id && w.defenderId === attacker.id))
  );
  if (activeWithTarget) {
    return { allowed: false, reason: `Already at war with ${defender.name}.` };
  }
  const activeWarCount = world.wars.filter(
    (w) => w.status === 'active' && (w.attackerId === attacker.id || w.defenderId === attacker.id)
  ).length;
  if (activeWarCount >= 2) {
    return { allowed: false, reason: 'Already engaged in two active campaigns.' };
  }
  const rel = getRelation(world, attacker.id, defender.id);
  if (rel && (rel.treaty === 'truce' || rel.treaty === 'alliance' || rel.treaty === 'non_aggression' || rel.treaty === 'vassal')) {
    return { allowed: false, reason: `Blocked by active ${rel.treaty} treaty with ${defender.name}.` };
  }
  if (attacker.treasury < 250) {
    return { allowed: false, reason: 'Insufficient treasury (< 250g) to mobilize a campaign.' };
  }
  if (attacker.stability < 35) {
    return { allowed: false, reason: 'Domestic stability too low (< 35%) for offensive war.' };
  }
  const myPower = getTotalMilitaryPower(attacker);
  const theirPower = getTotalMilitaryPower(defender);
  if (myPower < theirPower * 0.65) {
    return { allowed: false, reason: `Insufficient military parity against ${defender.name}.` };
  }
  return { allowed: true };
}

export function generateFallbackDecision(world: WorldState, kingdomId: string): AIDecision {
  const k = world.kingdoms.find((item) => item.id === kingdomId);
  if (!k || k.status === 'collapsed') {
    return {
      action: 'hold_steady',
      reasoning: 'Kingdom inactive.',
      edictTitle: 'Hold Steady',
    };
  }

  const rng = new SeededRNG(`${world.config.seed}_${world.year}_${k.id}`);
  const mem = ensureKingdomMemory(k, world.year);
  const lens = interpretMemoryForPersonality(k);
  const activeWar = world.wars.find(
    (w) => w.status === 'active' && (w.attackerId === k.id || w.defenderId === k.id)
  );
  const neighbors = getNeighborKingdomIds(world, k.id)
    .map((id) => world.kingdoms.find((km) => km.id === id))
    .filter((km): km is Kingdom => Boolean(km && km.status !== 'collapsed'));

  // 1. Survival: Famine or severe instability
  if (k.food < k.foodDemand * 1.15 && k.treasury >= INFRASTRUCTURE_INFO.farms.goldCost) {
    return {
      action: 'boost_agriculture',
      buildingType: 'farms',
      reasoning: 'Granaries are dangerously low; expanding agricultural estates takes priority.',
      edictTitle: 'Emergency Harvest Expansion',
    };
  }

  if (k.stability < 45 && k.treasury >= 250) {
    return {
      action: 'suppress_rebellion',
      reasoning: 'Domestic unrest threatens the realm; deploying crown marshals and tax relief.',
      edictTitle: 'Pacification & Grain Relief Edict',
    };
  }

  // 2. Wartime logic (influenced by trauma, personality caution, and war history)
  if (activeWar) {
    const isAtk = activeWar.attackerId === k.id;
    const losingBadly = (isAtk && activeWar.attackerScore < -35) || (!isAtk && activeWar.attackerScore > 40);
    const warDuration = world.year - activeWar.startYear;
    const traumaWeariness = mem.cultural.trauma >= 55 && warDuration >= 3 && lens.caution >= 0.5 && rng.chance(0.45);
    if ((losingBadly && (lens.caution >= 0.5 || k.treasury < 300)) || traumaWeariness) {
      return {
        action: 'offer_peace',
        targetKingdomId: isAtk ? activeWar.defenderId : activeWar.attackerId,
        reasoning: traumaWeariness
          ? 'National war-weariness and past losses counsel an honorable settlement.'
          : 'War attrition outweighs territorial gains; seeking honorable terms.',
        edictTitle: 'Dispatch Peace Envoys',
      };
    }
    const maxManpower = getMaxMilitaryManpower(k);
    if (k.treasury >= 350 && getCurrentMilitaryPersonnel(k) + 1800 <= maxManpower) {
      return {
        action: 'recruit_troops',
        reasoning: 'Reinforcing frontline legions to secure victory in the ongoing campaign.',
        edictTitle: 'Wartime Conscription Levy',
      };
    }
  }

  // 3. Memory-aware Diplomacy, Revenge, Deterrence, and Reconciliation
  const p = k.ruler.personality;
  const myPower = getTotalMilitaryPower(k);

  if (neighbors.length > 0 && !activeWar) {
    const scoredNeighbors = neighbors.map((n) => {
      const rel = getRelation(world, k.id, n.id);
      const entry = ensureDiplomaticMemoryEntry(k, n, world.year, rel?.score ?? 0);
      const theirPower = getTotalMilitaryPower(n);
      const revengeDrive =
        entry.resentment * lens.vengefulness * 1.1 +
        entry.rivalry * 0.55 +
        Math.max(0, entry.debtBalance) * 0.35 -
        entry.trust * 0.65 -
        entry.fear * (0.65 * lens.caution);
      const friendshipDrive =
        entry.trust * 0.9 +
        entry.respect * 0.35 -
        entry.resentment * (0.95 - lens.forgiveness * 0.55);
      return { n, rel, entry, theirPower, revengeDrive, friendshipDrive };
    });

    // Deterrence if a feared neighbor looms
    const fearedThreat = scoredNeighbors.find(
      (item) => item.entry.fear >= 62 && item.theirPower > myPower * 1.05
    );
    if (fearedThreat && lens.caution >= 0.45 && rng.chance(0.5)) {
      if (k.techLevel >= INFRASTRUCTURE_INFO.fortifications.minAge && k.treasury >= INFRASTRUCTURE_INFO.fortifications.goldCost) {
        return {
          action: 'construct_building',
          buildingType: 'fortifications',
          reasoning: `Past defeats against ${fearedThreat.n.name} compel stronger frontier bastions.`,
          edictTitle: `Fortify ${fearedThreat.n.adjective} Frontier`,
        };
      }
      if (k.treasury >= 320 && getCurrentMilitaryPersonnel(k) + 1200 <= getMaxMilitaryManpower(k)) {
        return {
          action: 'recruit_troops',
          reasoning: `Remembering the threat posed by ${fearedThreat.n.name}, raising garrison levies.`,
          edictTitle: 'Defensive Frontier Levy',
        };
      }
    }

    // Revenge / opportunistic expansion (modulated by personality & non-deterministic roll)
    const warCandidates = scoredNeighbors
      .filter((item) => {
        const check = canDeclareWar(world, k, item.n);
        if (!check.allowed) return false;
        const boldEnough = myPower >= item.theirPower * (item.entry.resentment >= 65 ? 0.78 : 0.9);
        const notTooFeared = item.entry.fear < 72 || k.ruler.riskTolerance > 72;
        return boldEnough && notTooFeared;
      })
      .sort((a, b) => b.revengeDrive - a.revengeDrive);

    const topRival = warCandidates[0];
    if (topRival && k.treasury >= 380 && k.stability >= 50) {
      const aggressiveTemperament = p === 'militaristic' || p === 'expansionist' || p === 'ambitious' || p === 'opportunistic';
      const deepGrudgeWar = topRival.entry.resentment >= 68 && lens.vengefulness >= 0.55;
      const warChance = deepGrudgeWar ? 0.62 : aggressiveTemperament ? 0.54 : 0;
      if (warChance > 0 && rng.chance(warChance)) {
        const grievanceReason = topRival.entry.grievances[0];
        return {
          action: 'declare_war',
          targetKingdomId: topRival.n.id,
          reasoning: grievanceReason
            ? `Settling old grievances (${grievanceReason}) against ${topRival.n.name}.`
            : `${topRival.n.name} exposes a vulnerable border; striking now advances our ambitions.`,
          edictTitle: `Campaign Against ${topRival.n.adjective} Marches`,
        };
      }
    }

    // Forgiveness / Alliance Preservation / Reconciliation
    const dipCandidates = scoredNeighbors
      .filter((item) => item.rel && item.rel.treaty === 'neutral' && item.rel.score > -40)
      .sort((a, b) => b.friendshipDrive - a.friendshipDrive);
    const dipPartner = dipCandidates[0];
    if (dipPartner && (lens.forgiveness >= 0.5 || p === 'diplomatic' || p === 'economic')) {
      const wasOldEnemy = dipPartner.entry.resentment >= 30 || dipPartner.entry.warsFought > 0;
      const reconcileChance = wasOldEnemy ? (lens.forgiveness >= 0.68 && dipPartner.entry.resentment < 75 ? 0.48 : 0.15) : 0.58;
      if (rng.chance(reconcileChance)) {
        const wantAlliance = p === 'diplomatic' || dipPartner.entry.trust >= 58;
        return {
          action: wantAlliance ? 'negotiate_alliance' : 'establish_trade',
          targetKingdomId: dipPartner.n.id,
          reasoning: wasOldEnemy
            ? `Setting aside past feuds with ${dipPartner.n.name} to forge pragmatic peace and trade.`
            : `Deepening historic trust with ${dipPartner.n.name} strengthens our shared borders.`,
          edictTitle: wasOldEnemy
            ? `Reconciliation Envoy to ${dipPartner.n.capitalName}`
            : wantAlliance
            ? `Envoy to ${dipPartner.n.capitalName}`
            : `Trade Charter with ${dipPartner.n.name}`,
        };
      }
    }
  }

  // 3b. Recognize pressing demographic issues and propose deterministic policies (with cooldown)
  const demo = k.demographics;
  if (demo && k.treasury >= 240 && !activeWar && world.year - demo.policies.lastPolicyYear >= 5) {
    if (demo.housingPressureIndex >= 58 && k.treasury >= 260) {
      return {
        action: 'demographic_policy',
        demographicFocus: 'housing',
        reasoning: `Housing shortage index reached ${demo.housingPressureIndex}; building civic housing relieves overcrowding.`,
        edictTitle: 'Civic Housing Relief Charter',
      };
    }
    if (demo.infantMortalityPer1000 >= 145 && (k.health?.publicHealthCapacity ?? 50) < 52) {
      return {
        action: 'demographic_policy',
        demographicFocus: 'healthcare',
        reasoning: `High infant mortality (${demo.infantMortalityPer1000}‰) demands investment in clinics and maternal care.`,
        edictTitle: 'Maternal & Public Health Expansion',
      };
    }
    if (demo.elderlySharePct >= 16 && demo.totalFertilityRate < 1.8 && demo.policies.familySupportLevel < 60) {
      return {
        action: 'demographic_policy',
        demographicFocus: 'family_support',
        reasoning: `Ageing society (${demo.elderlySharePct}% elderly) and low fertility (${demo.totalFertilityRate}) strain future labour supply.`,
        edictTitle: 'Family Support & Demographic Renewal',
      };
    }
    if (demo.youthUnemploymentRisk >= 55 && k.treasury >= 210) {
      return {
        action: 'demographic_policy',
        demographicFocus: 'employment',
        reasoning: `Elevated youth joblessness (${demo.youthUnemploymentRisk}%) risks domestic unrest.`,
        edictTitle: 'Youth Public Works Charter',
      };
    }
  }

  // 4. Construct affordable unlocked infrastructure
  const buildOrder: InfrastructureType[] =
    p === 'economic'
      ? ['markets', 'ports', 'factories', 'workshops', 'roads']
      : p === 'militaristic' || p === 'defensive'
      ? ['fortifications', 'mines', 'roads', 'farms']
      : ['universities', 'hospitals', 'markets', 'farms', 'roads'];

  for (const b of buildOrder) {
    const info = INFRASTRUCTURE_INFO[b];
    if (k.techLevel >= info.minAge && k.treasury >= info.goldCost) {
      if (b === 'ports' && !getKingdomTerritories(world, k.id).some((t) => t.isCoastal)) continue;
      return {
        action: 'construct_building',
        buildingType: b,
        reasoning: `Investing surplus treasury into ${info.label} (${info.effectSummary}).`,
        edictTitle: `Construct Royal ${info.label}`,
      };
    }
  }

  // 5. Research or Tax adjustment
  if (k.treasury < 250 && k.taxRate < 20) {
    return {
      action: 'change_taxation',
      taxRate: k.taxRate + 2,
      reasoning: 'Treasury reserves are thin; modestly raising guild tariffs.',
      edictTitle: 'Adjust Guild Taxation',
    };
  }

  return {
    action: 'research_tech',
    discipline: rng.pick<TechDiscipline>(['agriculture', 'engineering', 'medicine', 'military', 'science']),
    reasoning: `Funding academy scholars in ${k.capitalName} to accelerate technological progress.`,
    edictTitle: 'Patronize Royal Scholars',
  };
}

export function validateAndExecuteAIDecision(
  inputWorld: WorldState,
  kingdomId: string,
  rawDecision: AIDecision,
  source: AIProviderId = 'local'
): { world: WorldState; executed: AIDecision; valid: boolean } {
  const world = cloneWorld(inputWorld);
  const k = world.kingdoms.find((item) => item.id === kingdomId);
  if (!k || k.status === 'collapsed') {
    return { world, executed: rawDecision, valid: false };
  }

  expirePendingDecisionsForKingdom(k, world.year);

  const execAction = (decision: AIDecision): { ok: boolean; note: string; pending?: boolean; targetName?: string; resolvedTargetId?: string } => {
    switch (decision.action) {
      case 'construct_building':
      case 'improve_infrastructure':
      case 'boost_agriculture': {
        const b: InfrastructureType = decision.buildingType ?? (decision.action === 'boost_agriculture' ? 'farms' : 'roads');
        const res = queueConstructionProject(world, k, b);
        return { ok: res.ok, note: res.note };
      }
      case 'change_taxation': {
        const rate = Math.max(5, Math.min(30, Math.round(decision.taxRate ?? k.taxRate)));
        k.taxRate = rate;
        return { ok: true, note: `Kingdom tax rate set to ${rate}%.` };
      }
      case 'adjust_budget': {
        const owned = getKingdomTerritories(world, k.id);
        const ec = ensureLivingEconomy(k, owned, world.year);
        const focus = decision.budgetFocus ?? 'education';
        if (focus === 'education') ec.budget.educationBudgetPct = Math.min(30, ec.budget.educationBudgetPct + 3);
        if (focus === 'welfare') ec.budget.welfareBudgetPct = Math.min(30, ec.budget.welfareBudgetPct + 3);
        if (focus === 'anti_corruption') ec.budget.antiCorruptionBudgetPct = Math.min(20, ec.budget.antiCorruptionBudgetPct + 3);
        if (focus === 'healthcare' && k.economy) k.economy.budget.healthcare = Math.min(30, k.economy.budget.healthcare + 4);
        if (focus === 'military' && k.economy) k.economy.budget.military = Math.min(45, k.economy.budget.military + 4);
        if (focus === 'research' && k.economy) k.economy.budget.research = Math.min(30, k.economy.budget.research + 4);
        return { ok: true, note: `Reallocated fiscal budget prioritizing ${focus}.` };
      }
      case 'issue_bonds': {
        const res = issueGovernmentBonds(world, k, decision.bondAmount ?? Math.max(400, Math.round((k.economyV2?.gdp ?? 2000) * 0.12)), 'domestic');
        return { ok: res.ok, note: res.note };
      }
      case 'reform_currency': {
        const owned = getKingdomTerritories(world, k.id);
        const ec = ensureLivingEconomy(k, owned, world.year);
        const nextRegime =
          ec.stage === 'industrial_economy' || ec.stage === 'advanced_financial' ? 'fiat' : 'gold_backed';
        const res = reformCurrencyRegime(world, k, nextRegime, addChronicle);
        return { ok: res.ok, note: res.note };
      }
      case 'anti_corruption_drive': {
        const owned = getKingdomTerritories(world, k.id);
        const ec = ensureLivingEconomy(k, owned, world.year);
        const cost = 150;
        if (k.treasury < cost) return { ok: false, note: 'Insufficient treasury (< 150g) for anti-corruption campaign.' };
        applyTreasuryTransfer(k, {
          year: world.year,
          delta: -cost,
          type: 'gov_payroll',
          counterparty: 'Royal Audit Commission',
          explanation: 'Special anti-corruption tribunal and tax audit drive.',
        });
        ec.budget.antiCorruptionBudgetPct = Math.min(20, ec.budget.antiCorruptionBudgetPct + 3);
        k.corruption = Math.max(4, k.corruption - 6);
        return { ok: true, note: `Launched anti-corruption audit (-${cost}g; corruption now ${k.corruption}%).` };
      }
      case 'subsidize_industry': {
        const owned = getKingdomTerritories(world, k.id);
        const ec = ensureLivingEconomy(k, owned, world.year);
        ec.budget.subsidyBudgetPct = Math.min(20, ec.budget.subsidyBudgetPct + 3);
        return { ok: true, note: `Raised industrial & agricultural subsidy allocation to ${ec.budget.subsidyBudgetPct}%.` };
      }
      case 'impose_tariff': {
        const owned = getKingdomTerritories(world, k.id);
        const ec = ensureLivingEconomy(k, owned, world.year);
        const rate = Math.max(0, Math.min(40, Math.round(decision.tariffRate ?? ec.budget.tariffRatePct + 4)));
        ec.budget.tariffRatePct = rate;
        return { ok: true, note: `Set customs tariff rate to ${rate}%.` };
      }
      case 'recruit_troops': {
        const cost = 320;
        const maxManpower = getMaxMilitaryManpower(k);
        const currentTroops = getCurrentMilitaryPersonnel(k);
        if (k.treasury < cost || k.population < 25_000) {
          return { ok: false, note: 'Insufficient treasury or population for troop levy.' };
        }
        if (currentTroops + 600 > maxManpower) {
          return { ok: false, note: `Manpower ceiling reached (${maxManpower.toLocaleString()} max personnel).` };
        }
        const headroom = maxManpower - currentTroops;
        const addInf = Math.min(1600, Math.max(400, Math.round(headroom * 0.7)));
        const addCav = Math.min(400, Math.max(0, headroom - addInf));
        const addSiege = k.techLevel >= 3 ? Math.min(150, Math.max(0, headroom - addInf - addCav)) : 0;
        applyTreasuryTransfer(k, {
          year: world.year,
          delta: -cost,
          type: 'military_payroll',
          counterparty: 'Recruitment Marshals',
          explanation: `Conscription levy of ${addInf + addCav + addSiege} troops.`,
        });
        k.military.infantry += addInf;
        k.military.cavalry += addCav;
        k.military.siege += addSiege;
        return { ok: true, note: `Raised ${(addInf + addCav + addSiege).toLocaleString()} troops (-${cost}g).` };
      }
      case 'research_tech': {
        const disc = decision.discipline ?? 'science';
        k.techProgress = Math.min(99, k.techProgress + 18);
        k.activeResearch = DISCIPLINE_TOPICS[disc][Math.min(5, Math.floor(k.techLevel / 2))];
        return { ok: true, note: `Advanced ${disc} research (+18% era progress).` };
      }
      case 'establish_trade':
      case 'negotiate_alliance': {
        const target = resolveTargetKingdom(world, k, decision.targetKingdomId);
        if (!target) return { ok: false, note: 'Target kingdom unavailable.' };
        const rel = getRelation(world, k.id, target.id);
        if (!rel || rel.score < -40) return { ok: false, note: `Relations with ${target.name} too hostile.` };
        if (world.wars.some((w) => w.status === 'active' && ((w.attackerId === k.id && w.defenderId === target.id) || (w.attackerId === target.id && w.defenderId === k.id)))) {
          return { ok: false, note: `Cannot sign treaty while at war with ${target.name}.` };
        }
        const treaty: TreatyType = decision.action === 'negotiate_alliance' ? 'alliance' : 'trade';
        if (rel.score >= 15) {
          rel.treaty = treaty;
          rel.expiresYear = world.year + 15;
          rel.score = Math.min(100, rel.score + 18);
          rel.summary = `${treaty === 'alliance' ? 'Mutual defense pact' : 'Trade charter'} active until ${rel.expiresYear} A.F.`;
          recordTreatySignedMemory({
            worldYear: world.year,
            eventKey: `ai_${k.id}_${target.id}_${world.year}_${treaty}`,
            actor: k,
            partner: target,
            treatyType: treaty,
          });
          addChronicle(world, {
            year: world.year,
            type: 'treaty',
            title: `${k.adjective}–${target.adjective} ${treaty === 'alliance' ? 'Alliance' : 'Trade Pact'}`,
            description: `${k.name} and ${target.name} signed a ${treaty === 'alliance' ? 'mutual defense alliance' : 'maritime and caravan trade charter'}.`,
            location: k.capitalName,
            kingdomIds: [k.id, target.id],
            consequence: `Relations improved (+18); commerce boosted.`,
          });
          return {
            ok: true,
            note: `Ratified ${treaty} treaty with ${target.name} until ${rel.expiresYear} A.F.`,
            targetName: target.name,
            resolvedTargetId: target.id,
          };
        }
        const dupPending = world.proposals.some(
          (p) => p.status === 'pending' && p.fromKingdomId === k.id && p.toKingdomId === target.id
        );
        if (dupPending) {
          return { ok: false, note: `Envoy to ${target.name} already awaiting reply.` };
        }
        const proposal: DiplomaticProposal = {
          id: `prop_${world.year}_${k.id}_${target.id}`,
          fromKingdomId: k.id,
          toKingdomId: target.id,
          proposedTreaty: treaty,
          title: `Charter of ${k.capitalName}`,
          terms: `Proposes a 15-year ${treaty} treaty between ${k.name} and ${target.name}.`,
          year: world.year,
          status: 'pending',
        };
        world.proposals.unshift(proposal);
        return {
          ok: true,
          pending: true,
          note: `Envoy dispatched to ${target.name}; awaiting treaty response.`,
          targetName: target.name,
          resolvedTargetId: target.id,
        };
      }
      case 'declare_war': {
        const target = resolveTargetKingdom(world, k, decision.targetKingdomId);
        if (!target) {
          return { ok: false, note: 'Campaign rejected: target kingdom could not be resolved.' };
        }
        const check = canDeclareWar(world, k, target);
        if (!check.allowed) {
          return { ok: false, note: check.reason ?? 'Campaign rejected by strategic constraints.' };
        }
        const war = createWarBetween(world, k, target, 'contested border claims');
        if (!war) {
          return { ok: false, note: 'Campaign rejected: no valid siege front.' };
        }
        return {
          ok: true,
          note: `War declared against ${target.name}; siege opened at ${war.activeSiege?.territoryName ?? target.capitalName}.`,
          targetName: target.name,
          resolvedTargetId: target.id,
        };
      }
      case 'demand_territory': {
        const target = resolveTargetKingdom(world, k, decision.targetKingdomId);
        if (!target) return { ok: false, note: 'Target kingdom unavailable.' };
        const rel = getRelation(world, k.id, target.id);
        if (rel) {
          rel.score = Math.max(-100, rel.score - 22);
          rel.treaty = 'rivalry';
        }
        recordDiplomaticIncidentMemory({
          worldYear: world.year,
          eventKey: `ult_${k.id}_${target.id}_${world.year}`,
          actor: k,
          other: target,
          title: `Territorial Ultimatum to ${target.name}`,
          summary: `${k.name} pressed frontier demands against ${target.name}, provoking rivalry.`,
        });
        return {
          ok: true,
          note: `Issued territorial ultimatum to ${target.name}; rivalry declared.`,
          targetName: target.name,
          resolvedTargetId: target.id,
        };
      }
      case 'offer_peace': {
        const war = world.wars.find(
          (w) => w.status === 'active' && (w.attackerId === k.id || w.defenderId === k.id)
        );
        if (!war) return { ok: false, note: 'No active war to conclude.' };
        concludeWar(world, war, null, 'Negotiated diplomatic settlement');
        return { ok: true, note: `Negotiated peace ending ${war.name}.` };
      }
      case 'suppress_rebellion': {
        if (k.treasury < 200) return { ok: false, note: 'Insufficient treasury (< 200g) for pacification.' };
        applyTreasuryTransfer(k, {
          year: world.year,
          delta: -200,
          type: 'gov_payroll',
          counterparty: 'Crown Marshals',
          explanation: 'Domestic pacification and grain relief edict.',
        });
        k.stability = Math.min(100, k.stability + 15);
        k.happiness = Math.min(100, k.happiness + 8);
        return { ok: true, note: 'Crown marshals restored order (+15% Stability, -200g).' };
      }
      case 'expand_settlements': {
        const owned = getKingdomTerritories(world, k.id);
        const terrMap = new Map(world.territories.map((t) => [t.id, t]));
        const unclaimed = owned
          .flatMap((t) => t.neighbors.map((nid) => terrMap.get(nid)))
          .find((nt): nt is Territory => Boolean(nt && nt.ownerId === null));
        if (unclaimed && k.treasury >= 400) {
          applyTreasuryTransfer(k, {
            year: world.year,
            delta: -400,
            type: 'infrastructure_build',
            counterparty: 'Frontier Settlers Charter',
            explanation: `Colonization grant establishing ${unclaimed.settlementName}.`,
            countsAsGdp: true,
          });
          unclaimed.ownerId = k.id;
          k.population += unclaimed.population;
          const afterOwned = getKingdomTerritories(world, k.id);
          if (k.demographics) {
            reconcileCohortsToTotal(k.demographics, k.population);
            syncProvinceDemographics(k, afterOwned, true);
            refreshDerivedDemographicMetrics(k, afterOwned);
          }
          return { ok: true, note: `Colonized ${unclaimed.settlementName} (-400g).` };
        }
        if (owned[0] && k.treasury >= 350) {
          applyTreasuryTransfer(k, {
            year: world.year,
            delta: -350,
            type: 'infrastructure_build',
            counterparty: `${owned[0].settlementName} Civic Guild`,
            explanation: `Urban charter expansion in ${owned[0].settlementName}.`,
            countsAsGdp: true,
          });
          owned[0].development = Math.min(10, owned[0].development + 1);
          k.urbanization = Math.min(85, k.urbanization + 2);
          return { ok: true, note: `Expanded urban charter in ${owned[0].settlementName} (-350g).` };
        }
        return { ok: false, note: 'Insufficient treasury for settlement expansion.' };
      }
      case 'demographic_policy': {
        const res = applyDemographicPolicy(world, k, decision.demographicFocus ?? 'healthcare', addChronicle);
        return { ok: res.ok, note: res.note };
      }
      case 'hold_steady':
        return { ok: true, note: 'Maintained steady royal administration.' };
      default:
        return { ok: false, note: 'Unrecognized decree action.' };
    }
  };

  // Evaluate Level 1 proposal against Level 2 Institutional Authority Rules
  const instCheck = evaluateInstitutionalCheck(world, k, rawDecision);
  k.aiConfig.lastAuthorityReview = {
    year: world.year,
    outcome: instCheck.outcome,
    body: instCheck.body,
    note: instCheck.note,
  };

  let usedDecision = instCheck.decision;
  let result: { ok: boolean; note: string; pending?: boolean; targetName?: string; resolvedTargetId?: string };
  const historyAdditions: AIDecisionRecord[] = [];
  let effectiveSource: AIProviderId = source;

  if (instCheck.outcome === 'rejected' || instCheck.outcome === 'constitutional_crisis') {
    historyAdditions.push({
      id: `dec_inst_${k.id}_${world.year}_${(k.aiConfig.decisionHistory?.length ?? 0) + 1}`,
      action: rawDecision.action,
      edictTitle: rawDecision.edictTitle,
      reasoning: rawDecision.reasoning,
      targetKingdomId: rawDecision.targetKingdomId,
      buildingType: rawDecision.buildingType,
      taxRate: rawDecision.taxRate,
      discipline: rawDecision.discipline,
      issuedYear: world.year,
      resolvedYear: world.year,
      status: 'rejected',
      outcomeNote: `${instCheck.body}: ${instCheck.note}`,
      source,
    });
    usedDecision = generateFallbackDecision(world, kingdomId);
    effectiveSource = 'local';
    result = execAction(usedDecision);
  } else {
    result = execAction(usedDecision);
    if (!result.ok) {
      // Log the rejected proposal explicitly so stale/invalid campaigns are never misrepresented as executed
      historyAdditions.push({
        id: `dec_rej_${k.id}_${world.year}_${(k.aiConfig.decisionHistory?.length ?? 0) + 1}`,
        action: rawDecision.action,
        edictTitle: rawDecision.edictTitle,
        reasoning: rawDecision.reasoning,
        targetKingdomId: rawDecision.targetKingdomId,
        buildingType: rawDecision.buildingType,
        taxRate: rawDecision.taxRate,
        discipline: rawDecision.discipline,
        issuedYear: world.year,
        resolvedYear: world.year,
        status: 'rejected',
        outcomeNote: result.note,
        source,
      });

      usedDecision = generateFallbackDecision(world, kingdomId);
      effectiveSource = 'local';
      result = execAction(usedDecision);
    } else if (instCheck.outcome === 'modified' || instCheck.outcome === 'delayed') {
      result.note = `${result.note} (${instCheck.body}: ${instCheck.note})`;
    }
  }

  const finalStatus = result.pending ? 'pending' : result.ok ? 'executed' : 'rejected';
  if (result.ok) {
    k.aiConfig.lastValidDecision = usedDecision;
  }
  const finalRecord: AIDecisionRecord = {
    id: `dec_${k.id}_${world.year}_${(k.aiConfig.decisionHistory?.length ?? 0) + historyAdditions.length + 1}`,
    action: usedDecision.action,
    edictTitle: usedDecision.edictTitle,
    reasoning: usedDecision.reasoning,
    targetKingdomId: result.resolvedTargetId ?? usedDecision.targetKingdomId,
    targetKingdomName: result.targetName,
    buildingType: usedDecision.buildingType,
    taxRate: usedDecision.taxRate,
    discipline: usedDecision.discipline,
    issuedYear: world.year,
    resolvedYear: finalStatus === 'pending' ? undefined : world.year,
    expiresYear: finalStatus === 'pending' ? world.year + 4 : undefined,
    status: finalStatus,
    outcomeNote: result.note,
    source: effectiveSource,
  };

  if (finalStatus === 'pending') {
    k.aiConfig.pendingDecision = finalRecord;
  } else {
    k.aiConfig.pendingDecision = null;
  }

  k.aiConfig.lastDecisionYear = world.year;
  k.aiConfig.lastDecisionStatus = finalStatus;
  k.aiConfig.lastReasoning = usedDecision.reasoning;
  k.aiConfig.lastActionSummary = usedDecision.edictTitle;
  k.aiConfig.lastOutcomeNote = result.note;
  k.aiConfig.decisionHistory = [
    finalRecord,
    ...historyAdditions,
    ...(k.aiConfig.decisionHistory ?? []),
  ].slice(0, 10);

  k.ruler.memories = [
    `Year ${world.year}: ${usedDecision.edictTitle} (${finalStatus})`,
    ...k.ruler.memories.slice(0, 4),
  ];

  updateKingdomStatusFromWars(world);
  world.updatedAt = new Date().toISOString();
  return { world, executed: usedDecision, valid: result.ok };
}

export function applyGodIntervention(inputWorld: WorldState, payload: GodInterventionPayload): WorldState {
  const world = cloneWorld(inputWorld);
  const rng = new SeededRNG(`${world.rngState}_${world.year}_${payload.type}`);
  const target = payload.targetKingdomId
    ? world.kingdoms.find((k) => k.id === payload.targetKingdomId)
    : world.kingdoms.find((k) => k.status !== 'collapsed');

  switch (payload.type) {
    case 'bless': {
      if (!target || target.status === 'collapsed') break;
      target.blessedUntilYear = world.year + 5;
      target.cursedUntilYear = 0;
      target.stability = Math.min(100, target.stability + 20);
      target.happiness = Math.min(100, target.happiness + 20);
      target.food += 800;
      recordDiscoveryOrBlessingMemory({
        worldYear: world.year,
        eventKey: `god_bless_${target.id}_${world.year}`,
        kingdom: target,
        title: `Golden Harvest of ${world.year}`,
        summary: `Bountiful harvests and civic harmony united ${target.capitalName}.`,
        location: target.capitalName,
        tradition: `Festival of ${target.capitalName}`,
      });
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Divine Blessing Upon ${target.name}`,
        description: `Golden harvests and civic harmony swept across ${target.name} as providence smiled upon ${target.capitalName}.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `+20% Stability & Happiness, +800 Food, 5-year Blessing.`,
      });
      break;
    }
    case 'curse': {
      if (!target || target.status === 'collapsed') break;
      target.cursedUntilYear = world.year + 5;
      target.blessedUntilYear = 0;
      target.stability = Math.max(5, target.stability - 24);
      target.happiness = Math.max(5, target.happiness - 22);
      target.ruler.legitimacy = Math.max(10, target.ruler.legitimacy - 25);
      recordDisasterOrTraumaMemory({
        worldYear: world.year,
        eventKey: `god_curse_${target.id}_${world.year}`,
        kingdom: target,
        title: `Year of Ash & Blight (${world.year})`,
        summary: `Blight and ominous portents shook faith across ${target.name}.`,
        location: target.capitalName,
        traumaDelta: 12,
      });
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Blight & Shadow Strikes ${target.name}`,
        description: `Ominous portents and crop blight afflicted ${target.name}, shaking faith in ${target.ruler.title} ${target.ruler.name}.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `-24% Stability, -25% Legitimacy, 5-year Curse.`,
      });
      break;
    }
    case 'add_gold': {
      if (!target || target.status === 'collapsed') break;
      const delta = payload.amount ?? 1500;
      const applied = applyTreasuryTransfer(target, {
        year: world.year,
        delta,
        type: 'god_intervention',
        counterparty: 'Divine Providence',
        explanation: `God Mode treasury ${delta >= 0 ? 'windfall' : 'contraction'} (${delta}).`,
      });
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Treasury Adjusted in ${target.name}`,
        description: `Royal vaults in ${target.capitalName} recorded a ${applied >= 0 ? 'windfall' : 'contraction'} of ${Math.abs(applied).toLocaleString()} Gold.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Treasury now ${target.treasury.toLocaleString()} Gold.`,
      });
      break;
    }
    case 'add_food': {
      if (!target || target.status === 'collapsed') break;
      const delta = payload.amount ?? 1200;
      target.food = Math.max(0, target.food + delta);
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Granaries Altered in ${target.name}`,
        description: `Food stores across ${target.name} shifted by ${delta >= 0 ? '+' : ''}${delta.toLocaleString()} units.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Food reserves now ${target.food.toLocaleString()}.`,
      });
      break;
    }
    case 'add_population':
    case 'reduce_population': {
      if (!target || target.status === 'collapsed') break;
      const mult = payload.type === 'add_population' ? 1.2 : 0.8;
      const tOwned = getKingdomTerritories(world, target.id);
      target.population = Math.max(15_000, Math.round(target.population * mult));
      if (target.demographics) {
        reconcileCohortsToTotal(target.demographics, target.population);
        syncProvinceDemographics(target, tOwned, true);
        refreshDerivedDemographicMetrics(target, tOwned);
      } else {
        for (const t of tOwned) {
          t.population = Math.max(4_000, Math.round(t.population * mult));
        }
      }
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Demographic Shift in ${target.name}`,
        description: `Sudden migration reshaped the population of ${target.name}.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Population now ${target.population.toLocaleString()}.`,
      });
      break;
    }
    case 'natural_disaster': {
      if (!target || target.status === 'collapsed') break;
      const kind = payload.disasterKind ?? 'earthquake';
      target.food = Math.max(0, Math.round(target.food * 0.65));
      target.treasury = Math.max(0, Math.round(target.treasury * 0.8));
      target.stability = Math.max(8, target.stability - 16);
      const dOwned = getKingdomTerritories(world, target.id);
      applyDemographicDisasterDeaths({
        world,
        k: target,
        owned: dOwned,
        lossFraction: 0.06,
        kind: kind === 'plague' ? 'plague' : 'disaster',
        label: `Cataclysmic ${kind.charAt(0).toUpperCase() + kind.slice(1)}`,
      });
      recordDisasterOrTraumaMemory({
        worldYear: world.year,
        eventKey: `god_dis_${kind}_${target.id}_${world.year}`,
        kingdom: target,
        title: `Cataclysmic ${kind.charAt(0).toUpperCase() + kind.slice(1)}`,
        summary: `A devastating ${kind} struck ${target.capitalName}, scarring national memory.`,
        location: target.capitalName,
        traumaDelta: 15,
      });
      addChronicle(world, {
        year: world.year,
        type: 'disaster',
        title: `Cataclysmic ${kind.charAt(0).toUpperCase() + kind.slice(1)} in ${target.name}`,
        description: `A devastating ${kind} struck ${target.capitalName} and surrounding provinces.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `-6% Population, -16% Stability, infrastructure strained.`,
      });
      break;
    }
    case 'spawn_hero': {
      if (!target || target.status === 'collapsed') break;
      const role: CitizenRole = payload.heroRole ?? 'General';
      const names = ['Aurelia Thorne', 'Cassian Vance', 'Soren Valen', 'Nadia Al-Zahar', 'Kaelen Ironfoot'];
      const heroName = rng.pick(names);
      const hero: Citizen = {
        id: `cit_god_${world.year}_${rng.int(100, 999)}`,
        kingdomId: target.id,
        name: heroName,
        age: 29,
        role,
        house: 'House Ascendant',
        traits: ['Charismatic', 'Brave', 'Calculating'],
        wealth: 9500,
        estates: 2,
        loyalty: role === 'Revolutionary' ? 20 : 95,
        influence: 88,
        ambition: role === 'General' ? 'Lead invincible campaigns' : 'Transform the realm',
        fatherName: 'Unknown Provenance',
        spouseName: null,
        heirName: null,
        relationships: [{ targetName: `${target.ruler.title} ${target.ruler.name}`, role: 'Patron', affinity: 80 }],
        history: [{ year: world.year, text: `Emerged in ${target.capitalName} as a famed ${role}.` }],
        alive: true,
      };
      world.citizens.unshift(hero);
      if (role === 'General') {
        target.military.generalName = `General ${heroName}`;
        target.military.morale = Math.min(100, target.military.morale + 12);
      }
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Renowned ${role} ${heroName} Appears`,
        description: `${heroName} rose to prominence in ${target.capitalName}, swiftly gaining court influence.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Notable figure added to ${target.name}.`,
      });
      break;
    }
    case 'influence_ruler': {
      if (!target || target.status === 'collapsed') break;
      target.ruler.personality = payload.personality ?? 'ambitious';
      target.ruler.objectives = [
        `Pursue a ${target.ruler.personality} grand strategy`,
        ...target.ruler.objectives.slice(0, 1),
      ];
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Sovereign Temperament Shifted in ${target.name}`,
        description: `${target.ruler.title} ${target.ruler.name} adopted a decidedly ${target.ruler.personality} doctrine.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Ruler personality is now ${target.ruler.personality}.`,
      });
      break;
    }
    case 'diplomatic_incident': {
      if (!target || target.status === 'collapsed') break;
      const other = payload.secondaryKingdomId
        ? world.kingdoms.find((k) => k.id === payload.secondaryKingdomId && k.id !== target.id && k.status !== 'collapsed')
        : world.kingdoms.find((k) => k.id !== target.id && k.status !== 'collapsed');
      if (!other) break;
      const rel = getRelation(world, target.id, other.id);
      if (rel) {
        rel.score = Math.max(-100, rel.score - 45);
        rel.treaty = 'rivalry';
        rel.expiresYear = null;
        rel.summary = `Deep diplomatic rupture following the ${world.year} envoy incident.`;
      }
      recordDiplomaticIncidentMemory({
        worldYear: world.year,
        eventKey: `god_inc_${target.id}_${other.id}_${world.year}`,
        actor: target,
        other,
        title: `Intercepted Envoy Crisis`,
        summary: `Compromised dispatches poisoned trust between ${target.name} and ${other.name}.`,
      });
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Diplomatic Crisis: ${target.name} & ${other.name}`,
        description: `Intercepted dispatches sparked outrage between ${target.capitalName} and ${other.capitalName}.`,
        location: target.capitalName,
        kingdomIds: [target.id, other.id],
        consequence: `Treaties voided; relations dropped by 45.`,
      });
      break;
    }
    case 'trigger_rebellion': {
      if (!target || target.status === 'collapsed') break;
      target.stability = Math.max(8, target.stability - 35);
      target.happiness = Math.max(10, target.happiness - 25);
      const owned = getKingdomTerritories(world, target.id);
      if (owned.length >= 2) {
        splitKingdomIndependence(world, target, rng);
      } else {
        recordRebellionOrSecessionMemory({
          worldYear: world.year,
          eventKey: `god_reb_${target.id}_${world.year}`,
          parent: target,
          location: target.capitalName,
        });
        addChronicle(world, {
          year: world.year,
          type: 'rebellion',
          title: `Uprising Erupts in ${target.capitalName}`,
          description: `Armed insurgents seized districts of ${target.capitalName}, forcing royal guards onto the defensive.`,
          location: target.capitalName,
          kingdomIds: [target.id],
          consequence: `Stability plunged to ${target.stability}%.`,
        });
      }
      break;
    }
    case 'start_war': {
      if (!target || target.status === 'collapsed') break;
      const defender = payload.secondaryKingdomId
        ? world.kingdoms.find((k) => k.id === payload.secondaryKingdomId && k.id !== target.id && k.status !== 'collapsed')
        : world.kingdoms.find((k) => k.id !== target.id && k.status !== 'collapsed');
      if (defender) {
        createWarBetween(world, target, defender, 'divine decree and border ambition');
      }
      break;
    }
    case 'end_war': {
      const war = payload.targetKingdomId
        ? world.wars.find((w) => w.status === 'active' && (w.attackerId === payload.targetKingdomId || w.defenderId === payload.targetKingdomId))
        : world.wars.find((w) => w.status === 'active');
      if (war) {
        concludeWar(world, war, null, 'Divine pacification');
      }
      break;
    }
    case 'advance_tech': {
      if (!target || target.status === 'collapsed') break;
      const tree = ensureTechState(target);
      if (tree.subEraIndex < 34) {
        tree.subEraIndex += 1;
        const subEra = getSubEraInfo(tree.subEraIndex);
        tree.subEraName = subEra.name;
        syncLegacyTechFromTree(target);
        addChronicle(world, {
          year: world.year,
          type: 'discovery',
          title: `${target.name} Elevated to ${subEra.name}`,
          description: `Inspirational breakthroughs propelled ${target.capitalName} into the ${subEra.name} (Stage ${subEra.index}/34).`,
          location: target.capitalName,
          kingdomIds: [target.id],
          consequence: `${subEra.summary}`,
        });
      }
      break;
    }
    case 'change_government': {
      if (!target || target.status === 'collapsed') break;
      const nextGov = payload.government ?? 'Presidential Republic';
      const govRule = getGovernmentRule(nextGov);
      target.government = nextGov;
      target.successionLaw = govRule.successionLaw;
      target.ruler.title = govRule.leaderTitle;
      const ownedForGov = getKingdomTerritories(world, target.id);
      target.institutions = createInitialInstitutions(target, ownedForGov);
      target.politics = createInitialPolitics(target, world.year);
      target.stability = Math.max(20, target.stability - 8);
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Constitutional Reform in ${target.name}`,
        description: `${target.name} reorganized its state apparatus into a ${nextGov}.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Government changed to ${nextGov} (${govRule.profile}).`,
      });
      break;
    }
    case 'transfer_territory': {
      const terr = payload.territoryId
        ? world.territories.find((t) => t.id === payload.territoryId)
        : world.territories.find((t) => t.ownerId !== target?.id && !t.isCapital);
      if (!target || target.status === 'collapsed' || !terr || terr.ownerId === target.id) break;
      const prevOwner = world.kingdoms.find((k) => k.id === terr.ownerId);
      terr.ownerId = target.id;
      terr.occupierId = null;
      terr.isCapital = false;
      if (prevOwner) {
        transferAnnexedProvincePopulation({
          loser: prevOwner,
          victor: target,
          province: terr,
          loserRemainingOwned: getKingdomTerritories(world, prevOwner.id),
          victorOwned: getKingdomTerritories(world, target.id),
          year: world.year,
        });
        recordAnnexationMemory({
          worldYear: world.year,
          eventKey: `god_tr_${terr.id}_${world.year}`,
          victor: target,
          loser: prevOwner,
          provinceName: terr.settlementName,
        });
        if (getKingdomTerritories(world, prevOwner.id).length === 0) {
          prevOwner.status = 'collapsed';
          recordKingdomCollapseMemory({
            worldYear: world.year,
            collapsed: prevOwner,
            conqueror: target,
            reason: 'Territorial annexation',
          });
        }
      } else {
        target.population += terr.population;
        const tOwned = getKingdomTerritories(world, target.id);
        if (target.demographics) {
          reconcileCohortsToTotal(target.demographics, target.population);
          syncProvinceDemographics(target, tOwned, true);
          refreshDerivedDemographicMetrics(target, tOwned);
        }
      }
      syncKingdomCapitals(world);
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Borders Redrawn Around ${terr.settlementName}`,
        description: `${terr.settlementName} was ceded${prevOwner ? ` from ${prevOwner.name}` : ''} to ${target.name}.`,
        location: terr.settlementName,
        kingdomIds: prevOwner ? [target.id, prevOwner.id] : [target.id],
        consequence: `Province sovereignty transferred to ${target.name}.`,
      });
      break;
    }
    case 'create_kingdom': {
      const candidate =
        world.territories.find((t) => t.ownerId === null) ??
        world.territories.find((t) => !t.isCapital);
      if (!candidate) break;
      const prevId = candidate.ownerId;
      const prevOwner = prevId ? world.kingdoms.find((k) => k.id === prevId) : null;
      const newId = `k_${world.kingdoms.length + 1}_${world.year}`;
      candidate.ownerId = newId;
      candidate.occupierId = null;
      candidate.isCapital = true;
      const newName = `Sovereignty of ${candidate.settlementName}`;
      const safeProvider: AIProviderId = isCloudProvider(world.aiSettings.defaultProvider)
        ? world.aiSettings.defaultProvider
        : 'local';
      const newKingdom: Kingdom = {
        id: newId,
        name: newName,
        adjective: candidate.settlementName,
        color: rng.pick(['#C6A45A', '#4E8D9C', '#7F8FC2', '#2E6B4E']),
        secondaryColor: '#191E27',
        emblem: 'crown',
        status: 'active',
        vassalOfId: null,
        capitalTerritoryId: candidate.id,
        capitalName: candidate.settlementName,
        government: 'Monarchy',
        successionLaw: 'Primogeniture',
        ruler: {
          id: `ruler_${newId}`,
          name: `${rng.pick(['Alaric', 'Elena', 'Cyrus', 'Miriam'])} ${rng.pick(['Solari', 'Vance', 'Moreau'])}`,
          title: 'Sovereign',
          age: 31,
          dynasty: 'House Genesis',
          personality: 'ambitious',
          riskTolerance: 60,
          objectives: [`Establish ${candidate.settlementName} as a regional power`],
          memories: [`Founded in ${world.year} A.F.`],
          legitimacy: 90,
        },
        population: Math.max(65_000, candidate.population),
        urbanization: 24,
        treasury: 1800,
        taxRate: 13,
        food: 1200,
        foodDemand: 350,
        resources: { grain: 200, iron: 120, gold: 80, timber: 160, stone: 140, spices: 60, coal: 40 },
        military: { infantry: 4200, cavalry: 1100, siege: 250, navy: candidate.isCoastal ? 15 : 0, morale: 86, upkeep: 120, generalName: 'General Vance' },
        infrastructure: { farms: 2, roads: 1, markets: 1, mines: 1, fortifications: 1, workshops: 0, ports: candidate.isCoastal ? 1 : 0, universities: 0, hospitals: 0, factories: 0 },
        techLevel: world.config.startingTechLevel,
        techProgress: 20,
        activeResearch: 'Terrace Irrigation',
        disciplines: { agriculture: 2, engineering: 2, medicine: 2, military: 2, science: 2 },
        stability: 82,
        happiness: 80,
        corruption: 8,
        influence: 55,
        aiConfig: {
          provider: safeProvider,
          model: world.aiSettings.defaultModel,
          enabled: safeProvider !== 'local',
          lastDecisionYear: world.year,
          lastDecisionStatus: 'executed',
          lastReasoning: 'Consolidating newly founded realm.',
          lastActionSummary: 'Realm Founded',
          lastOutcomeNote: `Founded in ${world.year} A.F.`,
          pendingDecision: null,
          decisionHistory: [
            {
              id: `dec_found_${newId}_${world.year}`,
              action: 'hold_steady',
              edictTitle: 'Realm Founded',
              reasoning: 'Consolidating newly founded realm.',
              issuedYear: world.year,
              resolvedYear: world.year,
              status: 'executed',
              outcomeNote: `Sovereignty proclaimed at ${candidate.settlementName}.`,
              source: 'local',
            },
          ],
        },
        blessedUntilYear: 0,
        cursedUntilYear: 0,
        lastPopGrowthPct: 0.8,
        lastTreasuryDelta: 110,
      };
      if (prevOwner) {
        prevOwner.population = Math.max(20_000, prevOwner.population - candidate.population);
      }
      for (const other of world.kingdoms) {
        world.relations.push({
          id: `rel_${newId}_${other.id}`,
          kingdomAId: newId,
          kingdomBId: other.id,
          score: 0,
          treaty: 'neutral',
          expiresYear: null,
          summary: 'Newly established diplomatic contact.',
        });
      }
      world.kingdoms.push(newKingdom);
      ensureKingdomAIBudget(newKingdom, world.year);
      ensureKingdomStockpiles(newKingdom);
      ensureTechState(newKingdom);
      syncLegacyTechFromTree(newKingdom);
      ensureSociety(newKingdom, [candidate]);
      ensureInstitutions(newKingdom, [candidate]);
      ensurePolitics(newKingdom, world.year);
      ensureMilitaryExtended(newKingdom);
      ensureEconomy(newKingdom);
      ensureHealth(newKingdom);
      ensureDemographics(newKingdom, [candidate], world.year);
      initializeLivingEconomy(newKingdom, [candidate], world.year);
      syncKingdomCapitals(world);
      syncWorldMemoriesBaseline(world);
      addChronicle(world, {
        year: world.year,
        type: 'founding',
        title: `${newName} Founded by Divine Fiat`,
        description: `A new civilization crystallized around ${candidate.settlementName}.`,
        location: candidate.settlementName,
        kingdomIds: [newId],
        consequence: `New kingdom added to world map.`,
      });
      break;
    }
    case 'destroy_kingdom': {
      if (!target || target.status === 'collapsed') break;
      const capSite = target.capitalName;
      for (const w of world.wars) {
        if (w.status === 'active' && (w.attackerId === target.id || w.defenderId === target.id)) {
          concludeWar(world, w, null, `${target.name} collapsed`);
        }
      }
      target.status = 'collapsed';
      for (const t of getKingdomTerritories(world, target.id)) {
        t.ownerId = null;
        t.occupierId = null;
        t.isCapital = false;
      }
      recordKingdomCollapseMemory({
        worldYear: world.year,
        collapsed: target,
        reason: 'Cataclysmic shattering',
      });
      addChronicle(world, {
        year: world.year,
        type: 'collapse',
        title: `Shattering of ${target.name}`,
        description: `Cataclysmic ruin consumed ${target.name}; its provinces became unclaimed frontier.`,
        location: capSite,
        kingdomIds: [target.id],
        consequence: `Kingdom collapsed; territories vacated.`,
      });
      break;
    }
  }

  updateKingdomStatusFromWars(world);
  markCollapsedCounterpartsInWorld(world);
  world.updatedAt = new Date().toISOString();
  return world;
}

export function buildScopedKingdomPromptContext(world: WorldState, kingdomId: string) {
  const k = world.kingdoms.find((item) => item.id === kingdomId);
  if (!k) return null;

  const neighborIds = getNeighborKingdomIds(world, k.id);
  const knownNeighbors = world.kingdoms
    .filter((other) => other.id !== k.id && other.status !== 'collapsed')
    .map((other) => {
      const rel = getRelation(world, k.id, other.id);
      return {
        id: other.id,
        name: other.name,
        isNeighbor: neighborIds.includes(other.id),
        status: other.status,
        estimatedPower: getTotalMilitaryPower(other),
        techTier: other.techLevel,
        relationScore: rel?.score ?? 0,
        treaty: rel?.treaty ?? 'neutral',
      };
    });

  const activeWars = world.wars
    .filter((w) => w.status === 'active' && (w.attackerId === k.id || w.defenderId === k.id))
    .map((w) => ({
      name: w.name,
      role: w.attackerId === k.id ? 'attacker' : 'defender',
      attackerScore: w.attackerScore,
      siegeTarget: w.activeSiege?.territoryName ?? null,
    }));

  const recentEvents = world.chronicle
    .filter((e) => e.kingdomIds.includes(k.id))
    .slice(0, 3)
    .map((e) => `Year ${e.year}: ${e.title} — ${e.consequence}`);

  const strategicRecall = retrieveStrategicMemories(world, k.id, neighborIds, 6);

  return {
    year: world.year,
    kingdom: {
      id: k.id,
      name: k.name,
      government: k.government,
      authorityProfile: k.institutions?.authorityProfile ?? 'autocratic',
      population: k.population,
      treasury: k.treasury,
      taxRate: k.taxRate,
      food: k.food,
      foodDemand: k.foodDemand,
      stability: k.stability,
      happiness: k.happiness,
      techLevel: k.techLevel,
      subEra: k.techTree?.subEraName ?? getAgeInfo(k.techLevel).name,
      militaryPower: getTotalMilitaryPower(k),
      militaryDoctrine: k.militaryExtended?.doctrine,
      nuclearProgram: k.militaryExtended?.nuclearProgram,
      economy: k.economy
        ? {
            gdp: k.economy.gdp,
            publicDebt: k.economy.publicDebt,
            creditRating: k.economy.creditRating,
            inflationRate: k.economy.inflationRate,
            inDefault: k.economy.inDefault,
          }
        : undefined,
      livingEconomy: buildEconomicPromptBrief(k),
      demographics: buildDemographicPromptBrief(k),
      health: k.health
        ? {
            medicalStage: k.health.medicalStage,
            activeOutbreaks: k.health.activeOutbreaks.map((o) => `${o.name} (${o.scale})`),
          }
        : undefined,
      politicalClimate: k.politics
        ? {
            publicApproval: k.politics.publicApproval,
            coupRisk: k.politics.coupRisk,
            revolutionRisk: k.politics.revolutionRisk,
          }
        : undefined,
      institutionalRecommendations: (k.institutions?.institutions ?? [])
        .slice(0, 4)
        .map((i) => `${i.label}: ${i.recommendation}`),
      infrastructure: k.infrastructure,
    },
    ruler: {
      title: k.ruler.title,
      name: k.ruler.name,
      personality: k.ruler.personality,
      riskTolerance: k.ruler.riskTolerance,
      objectives: k.ruler.objectives,
      memories: k.ruler.memories,
    },
    knownNeighbors,
    activeWars,
    strategicRecall,
    recentEvents,
  };
}
