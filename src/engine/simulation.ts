import { SeededRNG } from './rng';
import { DISCIPLINE_TOPICS, getAgeInfo, INFRASTRUCTURE_INFO } from './tech';
import {
  AIDecision,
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

export function getTotalMilitaryPower(k: Kingdom): number {
  const age = getAgeInfo(k.techLevel);
  const raw = k.military.infantry + k.military.cavalry * 1.6 + k.military.siege * 2.1 + k.military.navy * 35;
  const supplyFactor = k.resources.iron > 20 ? 1 : 0.78;
  return Math.round(raw * age.militaryMultiplier * (0.5 + k.military.morale / 200) * supplyFactor);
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

function addChronicle(world: WorldState, event: Omit<ChronicleEvent, 'id'>) {
  world.chronicle.unshift({
    ...event,
    id: `evt_${world.year}_${world.tickCount}_${world.chronicle.length + 1}`,
  });
  if (world.chronicle.length > 300) {
    world.chronicle.length = 300;
  }
}

function updateKingdomStatusFromWars(world: WorldState) {
  for (const k of world.kingdoms) {
    if (k.status === 'collapsed') continue;
    const owned = getKingdomTerritories(world, k.id);
    if (owned.length === 0) {
      k.status = 'collapsed';
      continue;
    }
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
    id: `war_${attacker.id}_${defender.id}_${world.year}`,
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
  if (rel) {
    rel.score = Math.max(-100, rel.score - 45);
    rel.treaty = 'rivalry';
    rel.expiresYear = null;
    rel.summary = `Open war over ${casusBelli}.`;
  }

  attacker.status = 'at_war';
  defender.status = 'at_war';

  addChronicle(world, {
    year: world.year,
    type: 'war',
    title: `${war.name} Declared`,
    description: `${attacker.name} marched on ${defender.name} citing ${casusBelli}, opening a siege at ${borderTarget.settlementName}.`,
    location: borderTarget.settlementName,
    kingdomIds: [attacker.id, defender.id],
    consequence: `Border siege begun; treaties annulled.`,
  });

  return war;
}

function concludeWar(world: WorldState, war: War, winnerId: string | null, reason: string) {
  war.status = 'ended';
  war.endYear = world.year;
  war.activeSiege = null;
  const attacker = world.kingdoms.find((k) => k.id === war.attackerId);
  const defender = world.kingdoms.find((k) => k.id === war.defenderId);
  if (!attacker || !defender) return;

  if (winnerId === attacker.id) {
    const defTerrs = getKingdomTerritories(world, defender.id);
    const seized = defTerrs.find((t) => !t.isCapital) ?? defTerrs[0];
    if (seized) {
      seized.ownerId = attacker.id;
      seized.occupierId = null;
      if (seized.isCapital) {
        seized.isCapital = false;
      }
      war.outcomeSummary = `${attacker.name} annexed ${seized.settlementName} and claimed war reparations.`;
    } else {
      war.outcomeSummary = `${attacker.name} prevailed in ${war.name}.`;
    }
    const rep = Math.min(defender.treasury, 450);
    defender.treasury -= rep;
    attacker.treasury += rep;
    attacker.influence = Math.min(100, attacker.influence + 6);
  } else if (winnerId === defender.id) {
    const rep = Math.min(attacker.treasury, 400);
    attacker.treasury -= rep;
    defender.treasury += rep;
    defender.influence = Math.min(100, defender.influence + 5);
    war.outcomeSummary = `${defender.name} repelled the invasion and secured ${rep} gold in indemnities.`;
  } else {
    war.outcomeSummary = `White peace signed (${reason}).`;
  }

  const rel = getRelation(world, attacker.id, defender.id);
  if (rel) {
    rel.treaty = 'truce';
    rel.expiresYear = world.year + 6;
    rel.score = Math.min(0, rel.score + 20);
    rel.summary = `Peace truce until ${world.year + 6} A.F.`;
  }

  addChronicle(world, {
    year: world.year,
    type: 'treaty',
    title: `Peace Ends the ${war.name}`,
    description: war.outcomeSummary ?? reason,
    location: defender.capitalName,
    kingdomIds: [attacker.id, defender.id],
    consequence: `6-year truce enacted; surviving legions stood down.`,
  });

  updateKingdomStatusFromWars(world);
}

function splitKingdomIndependence(world: WorldState, parent: Kingdom, rng: SeededRNG) {
  const owned = getKingdomTerritories(world, parent.id).filter((t) => t.id !== parent.capitalTerritoryId);
  if (owned.length === 0) return;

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

  const transferredPop = Math.max(25000, Math.round(parent.population * 0.22));
  parent.population = Math.max(40000, parent.population - transferredPop);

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
      infantry: Math.max(1800, Math.round(parent.military.infantry * 0.22)),
      cavalry: Math.max(350, Math.round(parent.military.cavalry * 0.18)),
      siege: 150,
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
      provider: world.aiSettings.defaultProvider,
      model: world.aiSettings.defaultModel,
      enabled: world.aiSettings.defaultProvider !== 'local',
      lastDecisionYear: world.year,
      lastReasoning: 'Securing nascent sovereignty after breaking from former overlord.',
      lastActionSummary: 'Proclaimed independence',
    },
    blessedUntilYear: 0,
    cursedUntilYear: 0,
    lastPopGrowthPct: 1.0,
    lastTreasuryDelta: 60,
  };

  parent.treasury = Math.max(0, parent.treasury - rebelKingdom.treasury);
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

  addChronicle(world, {
    year: world.year,
    type: 'independence',
    title: `${newName} Declares Sovereignty`,
    description: `Amid political unrest in ${parent.name}, ${leaderName} proclaimed an independent ${gov} centered at ${breakaway.settlementName}.`,
    location: breakaway.settlementName,
    kingdomIds: [newId, parent.id],
    consequence: `New state formed with ${transferredPop.toLocaleString()} citizens.`,
  });
}

export function stepSimulation(inputWorld: WorldState): WorldState {
  const world = cloneWorld(inputWorld);
  const rng = new SeededRNG(world.rngState);
  world.year += 1;
  world.tickCount += 1;

  // 1. Update each active kingdom's economy, population, research, and stability
  for (const k of world.kingdoms) {
    if (k.status === 'collapsed') continue;

    const owned = getKingdomTerritories(world, k.id);
    if (owned.length === 0) {
      k.status = 'collapsed';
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

    // Reassign capital if lost
    if (!owned.some((t) => t.id === k.capitalTerritoryId)) {
      const newCap = owned[0];
      newCap.isCapital = true;
      k.capitalTerritoryId = newCap.id;
      k.capitalName = newCap.settlementName;
    }

    const ageInfo = getAgeInfo(k.techLevel);
    const blessed = k.blessedUntilYear >= world.year;
    const cursed = k.cursedUntilYear >= world.year;
    const blessMult = blessed ? 1.25 : cursed ? 0.78 : 1.0;

    // Carrying capacity & Food balance (sustainable across thousands of years)
    const carryingCap = Math.max(
      140000,
      owned.length * 140000 * (1 + k.infrastructure.farms * 0.35 + k.disciplines.agriculture * 0.18 + k.techLevel * 0.15)
    );
    const foodProduced = Math.round(
      (owned.reduce((acc, t) => acc + (t.terrain === 'fertile' ? 340 : t.terrain === 'plains' ? 250 : 170), 0) +
        k.infrastructure.farms * 240) *
        (1 + k.disciplines.agriculture * 0.14 + k.techLevel * 0.08) *
        (world.config.climate === 'arid' ? 0.85 : world.config.climate === 'monsoon' ? 1.1 : 1.0) *
        blessMult
    );
    const foodDemand = Math.max(120, Math.round(k.population / 340));
    k.foodDemand = foodDemand;
    k.food = Math.max(0, Math.min(25000, k.food + foodProduced - foodDemand));
    const famine = k.food === 0 && foodProduced < foodDemand * 0.92;

    // Resources extraction
    for (const t of owned) {
      const amt = Math.round((8 + k.infrastructure.mines * 4 + t.development * 2) * blessMult);
      k.resources[t.resource] += amt;
    }
    if (k.infrastructure.factories > 0) {
      k.resources.iron += k.infrastructure.factories * 12;
    }

    // Trade bonuses
    const activeTradeCount = world.relations.filter(
      (r) => (r.kingdomAId === k.id || r.kingdomBId === k.id) && (r.treaty === 'trade' || r.treaty === 'alliance')
    ).length;

    // Tax & treasury
    const taxBase =
      (k.population / 2200) *
      (k.taxRate / 12) *
      ageInfo.economyMultiplier *
      (1 + k.infrastructure.markets * 0.15 + k.infrastructure.ports * 0.12 + k.infrastructure.factories * 0.28 + activeTradeCount * 0.08);
    const grossIncome = Math.round(taxBase * (1 - k.corruption / 180) * blessMult);
    const armyUpkeep = Math.round(
      (k.military.infantry * 0.018 + k.military.cavalry * 0.04 + k.military.siege * 0.07 + k.military.navy * 1.4) *
        (k.status === 'at_war' ? 1.35 : 1.0)
    );
    k.military.upkeep = armyUpkeep;
    const netDelta = grossIncome - armyUpkeep;
    k.lastTreasuryDelta = netDelta;
    k.treasury = Math.max(0, k.treasury + netDelta);

    // If bankrupt while at war, morale drops
    if (k.treasury === 0 && netDelta < 0) {
      k.military.morale = Math.max(25, k.military.morale - 6);
      k.stability = Math.max(10, k.stability - 4);
    } else {
      k.military.morale = Math.min(100, k.military.morale + 1);
    }

    // Population births / deaths / carrying-capacity logistics
    const capRatio = k.population / carryingCap;
    const logisticFactor = Math.max(-0.015, Math.min(1, 1 - capRatio * 0.85));
    let growthRate = (0.012 + k.infrastructure.hospitals * 0.002 + k.disciplines.medicine * 0.001) * logisticFactor;
    if (famine) growthRate -= 0.032;
    if (k.status === 'at_war') growthRate -= 0.006;
    if (blessed) growthRate += 0.008;
    if (cursed) growthRate -= 0.012;
    growthRate = Math.max(-0.05, Math.min(0.03, growthRate));

    const prevPop = k.population;
    k.population = Math.max(12000, Math.round(k.population * (1 + growthRate)));
    k.lastPopGrowthPct = Math.round(((k.population - prevPop) / Math.max(1, prevPop)) * 1000) / 10;

    // Sync province populations proportionally
    const popFactor = k.population / Math.max(1, prevPop);
    for (const t of owned) {
      t.population = Math.max(4000, Math.round(t.population * popFactor));
    }

    // Happiness & Stability
    const taxPenalty = Math.max(0, k.taxRate - 18) * 1.2;
    const happinessTarget = Math.max(
      10,
      Math.min(
        98,
        74 - taxPenalty - (famine ? 24 : 0) - (k.status === 'at_war' ? 7 : 0) + (blessed ? 14 : 0) - (cursed ? 18 : 0)
      )
    );
    k.happiness = Math.round(k.happiness * 0.75 + happinessTarget * 0.25);

    const stabilityDelta =
      (k.happiness >= 65 ? 1 : k.happiness < 40 ? -3 : 0) +
      (famine ? -4 : 0) +
      (k.treasury > 500 ? 1 : -1) -
      (cursed ? 3 : 0);
    k.stability = Math.max(5, Math.min(100, k.stability + stabilityDelta));

    // Technology Research
    if (k.techLevel < 9) {
      const sciOutput = Math.round(
        14 +
          k.infrastructure.universities * 14 +
          k.infrastructure.workshops * 5 +
          k.urbanization * 0.35 +
          (k.stability > 60 ? 5 : 0)
      );
      k.techProgress += Math.max(4, Math.round(sciOutput * 0.42));
      if (k.techProgress >= 100) {
        k.techLevel += 1;
        k.techProgress = k.techLevel >= 9 ? 100 : 0;
        const newAge = getAgeInfo(k.techLevel);
        const disc = rng.pick<TechDiscipline>(['agriculture', 'engineering', 'medicine', 'military', 'science']);
        k.disciplines[disc] = Math.min(9, k.disciplines[disc] + 1);
        k.activeResearch = rng.pick(DISCIPLINE_TOPICS[disc]);
        addChronicle(world, {
          year: world.year,
          type: 'discovery',
          title: `${k.name} Enters the ${newAge.name}`,
          description: `Scholars in ${k.capitalName} achieved a breakthrough, ushering in ${newAge.eraLabel}.`,
          location: k.capitalName,
          kingdomIds: [k.id],
          consequence: `${newAge.unlockSummary}`,
        });
      }
    } else {
      k.techProgress = 100;
    }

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

  // 2. Age notable citizens
  for (const c of world.citizens) {
    if (!c.alive) continue;
    c.age += 1;
    if (c.age > 75 && rng.chance(0.24)) {
      c.alive = false;
      c.history.unshift({ year: world.year, text: `Passed away peacefully at age ${c.age}.` });
      // Spawn heir if available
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

    if (war.activeSiege && defTerr) {
      war.activeSiege.daysElapsed += 30;
      if (ratio > 1.05) {
        war.activeSiege.fortIntegrity = Math.max(0, war.activeSiege.fortIntegrity - rng.int(18, 34));
        war.attackerScore = Math.min(100, war.attackerScore + rng.int(10, 22));
      } else {
        war.activeSiege.fortIntegrity = Math.min(100, war.activeSiege.fortIntegrity + rng.int(4, 10));
        war.attackerScore = Math.max(-100, war.attackerScore - rng.int(10, 20));
      }

      if (war.activeSiege.fortIntegrity <= 0) {
        // Province falls!
        defTerr.ownerId = atk.id;
        defTerr.occupierId = null;
        if (defTerr.isCapital) defTerr.isCapital = false;
        war.attackerScore = Math.min(100, war.attackerScore + 25);

        addChronicle(world, {
          year: world.year,
          type: 'war',
          title: `${defTerr.settlementName} Falls to ${atk.adjective} Forces`,
          description: `After a grueling siege, ${atk.name} breached the walls of ${defTerr.settlementName}.`,
          location: defTerr.settlementName,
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

    // Peace resolution check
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

  // 4. Diplomatic Treaty Expiration & Drift
  for (const rel of world.relations) {
    if (rel.expiresYear && world.year >= rel.expiresYear) {
      rel.treaty = 'neutral';
      rel.expiresYear = null;
      rel.summary = 'Previous treaty expired; relations reset to neutral.';
    }
  }

  // 5. Natural Events & Unpredictability
  const eventProb =
    world.config.eventFrequency === 'cataclysmic'
      ? 0.42
      : world.config.eventFrequency === 'dynamic'
      ? 0.24
      : 0.1;
  const activeKingdoms = world.kingdoms.filter((k) => k.status !== 'collapsed');
  if (activeKingdoms.length > 0 && rng.chance(eventProb)) {
    const target = rng.pick(activeKingdoms);
    const evKind = rng.pick(['drought', 'flood', 'plague', 'mineral_discovery', 'political_crisis'] as const);
    if (evKind === 'drought') {
      target.food = Math.max(0, Math.round(target.food * 0.55));
      target.happiness = Math.max(15, target.happiness - 10);
      addChronicle(world, {
        year: world.year,
        type: 'disaster',
        title: `Severe Drought Across ${target.name}`,
        description: `Scorched harvests in ${target.name} depleted royal granaries by nearly half.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Food reserves fell to ${target.food.toLocaleString()}.`,
      });
    } else if (evKind === 'plague') {
      const mitigated = target.infrastructure.hospitals > 0 || target.disciplines.medicine >= 5;
      const loss = mitigated ? 0.03 : 0.08;
      target.population = Math.max(15000, Math.round(target.population * (1 - loss)));
      target.stability = Math.max(10, target.stability - (mitigated ? 4 : 11));
      addChronicle(world, {
        year: world.year,
        type: 'disaster',
        title: `Fever Outbreak in ${target.capitalName}`,
        description: mitigated
          ? `Quarantine guilds and hospitals contained an outbreak in ${target.capitalName}.`
          : `A virulent fever swept through ${target.name}, claiming thousands of citizens.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Population reduced by ${Math.round(loss * 100)}%.`,
      });
    } else if (evKind === 'mineral_discovery') {
      target.resources.gold += 140;
      target.treasury += 550;
      addChronicle(world, {
        year: world.year,
        type: 'discovery',
        title: `Rich Gold Vein Struck in ${target.name}`,
        description: `Prospector guilds uncovered high-grade ore seams within ${target.name}.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `+550 Treasury Gold & +140 Gold Ore.`,
      });
    } else if (evKind === 'flood') {
      target.food = Math.max(0, target.food - 250);
      target.treasury = Math.max(0, target.treasury - 180);
      addChronicle(world, {
        year: world.year,
        type: 'disaster',
        title: `River Flooding in ${target.name}`,
        description: `Spring deluges washed out bridges and lowlands near ${target.capitalName}.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Emergency relief cost 180 Gold.`,
      });
    } else {
      target.stability = Math.max(10, target.stability - 12);
      addChronicle(world, {
        year: world.year,
        type: 'rebellion',
        title: `Factional Intrigue in ${target.capitalName}`,
        description: `Rival nobles challenged ${target.ruler.title} ${target.ruler.name}'s taxation edicts.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Stability dropped to ${target.stability}%.`,
      });
    }
  }

  updateKingdomStatusFromWars(world);
  world.rngState = rng.getState();
  world.updatedAt = new Date().toISOString();
  return world;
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
  const activeWar = world.wars.find(
    (w) => w.status === 'active' && (w.attackerId === k.id || w.defenderId === k.id)
  );
  const neighbors = getNeighborKingdomIds(world, k.id)
    .map((id) => world.kingdoms.find((km) => km.id === id))
    .filter((km): km is Kingdom => Boolean(km && km.status !== 'collapsed'));

  // 1. Survival: Famine or severe instability
  if (k.food < k.foodDemand * 1.1 && k.treasury >= INFRASTRUCTURE_INFO.farms.goldCost) {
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

  // 2. Wartime logic
  if (activeWar) {
    const isAtk = activeWar.attackerId === k.id;
    const losingBadly = (isAtk && activeWar.attackerScore < -35) || (!isAtk && activeWar.attackerScore > 40);
    if (losingBadly && (k.ruler.personality === 'cautious' || k.ruler.personality === 'diplomatic' || k.treasury < 300)) {
      return {
        action: 'offer_peace',
        targetKingdomId: isAtk ? activeWar.defenderId : activeWar.attackerId,
        reasoning: 'War attrition outweighs territorial gains; seeking honorable terms.',
        edictTitle: 'Dispatch Peace Envoys',
      };
    }
    if (k.treasury >= 350) {
      return {
        action: 'recruit_troops',
        reasoning: 'Reinforcing frontline legions to secure victory in the ongoing campaign.',
        edictTitle: 'Wartime Conscription Levy',
      };
    }
  }

  // 3. Personality-driven strategy
  const p = k.ruler.personality;
  if ((p === 'militaristic' || p === 'expansionist' || p === 'ambitious') && !activeWar && neighbors.length > 0) {
    const myPower = getTotalMilitaryPower(k);
    const rival = neighbors.find((n) => {
      const rel = getRelation(world, k.id, n.id);
      return rel && rel.treaty !== 'alliance' && rel.treaty !== 'truce' && myPower > getTotalMilitaryPower(n) * 0.95;
    });
    if (rival && k.treasury >= 400 && k.stability >= 55 && rng.chance(0.55)) {
      return {
        action: 'declare_war',
        targetKingdomId: rival.id,
        reasoning: `${rival.name} exposes a vulnerable border; striking now advances our territorial ambitions.`,
        edictTitle: `Campaign Against ${rival.adjective} Marches`,
      };
    }
  }

  if ((p === 'diplomatic' || p === 'economic') && neighbors.length > 0) {
    const partner = neighbors.find((n) => {
      const rel = getRelation(world, k.id, n.id);
      return rel && rel.treaty === 'neutral' && rel.score > -20;
    });
    if (partner && rng.chance(0.6)) {
      return {
        action: p === 'diplomatic' ? 'negotiate_alliance' : 'establish_trade',
        targetKingdomId: partner.id,
        reasoning: `Securing mutual prosperity with ${partner.name} strengthens our treasury and borders.`,
        edictTitle: p === 'diplomatic' ? `Envoy to ${partner.capitalName}` : `Trade Charter with ${partner.name}`,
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
  rawDecision: AIDecision
): { world: WorldState; executed: AIDecision; valid: boolean } {
  const world = cloneWorld(inputWorld);
  const k = world.kingdoms.find((item) => item.id === kingdomId);
  if (!k || k.status === 'collapsed') {
    return { world, executed: rawDecision, valid: false };
  }

  const execAction = (decision: AIDecision): boolean => {
    switch (decision.action) {
      case 'construct_building':
      case 'improve_infrastructure':
      case 'boost_agriculture': {
        const b: InfrastructureType = decision.buildingType ?? (decision.action === 'boost_agriculture' ? 'farms' : 'roads');
        const info = INFRASTRUCTURE_INFO[b];
        if (!info || k.techLevel < info.minAge || k.treasury < info.goldCost) return false;
        k.treasury -= info.goldCost;
        k.infrastructure[b] += 1;
        if (b === 'farms') k.food += 220;
        return true;
      }
      case 'change_taxation': {
        const rate = Math.max(5, Math.min(30, Math.round(decision.taxRate ?? k.taxRate)));
        k.taxRate = rate;
        return true;
      }
      case 'recruit_troops': {
        const cost = 320;
        if (k.treasury < cost || k.population < 25000) return false;
        k.treasury -= cost;
        k.military.infantry += 1600;
        k.military.cavalry += 400;
        if (k.techLevel >= 3) k.military.siege += 150;
        return true;
      }
      case 'research_tech': {
        const disc = decision.discipline ?? 'science';
        k.techProgress = Math.min(99, k.techProgress + 18);
        k.activeResearch = DISCIPLINE_TOPICS[disc][Math.min(5, Math.floor(k.techLevel / 2))];
        return true;
      }
      case 'establish_trade':
      case 'negotiate_alliance': {
        const target = world.kingdoms.find((km) => km.id === decision.targetKingdomId && km.id !== k.id && km.status !== 'collapsed');
        if (!target) return false;
        const rel = getRelation(world, k.id, target.id);
        if (!rel || rel.score < -40) return false;
        const treaty: TreatyType = decision.action === 'negotiate_alliance' ? 'alliance' : 'trade';
        // Create proposal for Diplomacy screen or ratify if cordial
        if (rel.score >= 15) {
          rel.treaty = treaty;
          rel.expiresYear = world.year + 15;
          rel.score = Math.min(100, rel.score + 18);
          rel.summary = `${treaty === 'alliance' ? 'Mutual defense pact' : 'Trade charter'} active until ${rel.expiresYear} A.F.`;
          addChronicle(world, {
            year: world.year,
            type: 'treaty',
            title: `${k.adjective}–${target.adjective} ${treaty === 'alliance' ? 'Alliance' : 'Trade Pact'}`,
            description: `${k.name} and ${target.name} signed a ${treaty === 'alliance' ? 'mutual defense alliance' : 'maritime and caravan trade charter'}.`,
            location: k.capitalName,
            kingdomIds: [k.id, target.id],
            consequence: `Relations improved (+18); commerce boosted.`,
          });
        } else {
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
        }
        return true;
      }
      case 'declare_war': {
        const target = world.kingdoms.find((km) => km.id === decision.targetKingdomId && km.id !== k.id && km.status !== 'collapsed');
        if (!target) return false;
        const rel = getRelation(world, k.id, target.id);
        if (rel && (rel.treaty === 'truce' || rel.treaty === 'alliance')) return false;
        return Boolean(createWarBetween(world, k, target, 'contested border claims'));
      }
      case 'demand_territory': {
        const target = world.kingdoms.find((km) => km.id === decision.targetKingdomId && km.id !== k.id && km.status !== 'collapsed');
        if (!target) return false;
        const rel = getRelation(world, k.id, target.id);
        if (rel) {
          rel.score = Math.max(-100, rel.score - 22);
          rel.treaty = 'rivalry';
        }
        return true;
      }
      case 'offer_peace': {
        const war = world.wars.find(
          (w) => w.status === 'active' && (w.attackerId === k.id || w.defenderId === k.id)
        );
        if (!war) return false;
        concludeWar(world, war, null, 'Negotiated diplomatic settlement');
        return true;
      }
      case 'suppress_rebellion': {
        if (k.treasury < 200) return false;
        k.treasury -= 200;
        k.stability = Math.min(100, k.stability + 15);
        k.happiness = Math.min(100, k.happiness + 8);
        return true;
      }
      case 'expand_settlements': {
        const owned = getKingdomTerritories(world, k.id);
        const terrMap = new Map(world.territories.map((t) => [t.id, t]));
        const unclaimed = owned
          .flatMap((t) => t.neighbors.map((nid) => terrMap.get(nid)))
          .find((nt): nt is Territory => Boolean(nt && nt.ownerId === null));
        if (unclaimed && k.treasury >= 400) {
          k.treasury -= 400;
          unclaimed.ownerId = k.id;
          k.population += unclaimed.population;
          return true;
        }
        if (owned[0] && k.treasury >= 350) {
          k.treasury -= 350;
          owned[0].development = Math.min(10, owned[0].development + 1);
          k.urbanization = Math.min(85, k.urbanization + 2);
          return true;
        }
        return false;
      }
      case 'hold_steady':
        return true;
      default:
        return false;
    }
  };

  let usedDecision = rawDecision;
  let valid = execAction(rawDecision);
  if (!valid) {
    usedDecision = generateFallbackDecision(world, kingdomId);
    valid = execAction(usedDecision);
  }

  k.aiConfig.lastDecisionYear = world.year;
  k.aiConfig.lastReasoning = usedDecision.reasoning;
  k.aiConfig.lastActionSummary = usedDecision.edictTitle;
  k.ruler.memories = [
    `Year ${world.year}: ${usedDecision.edictTitle}`,
    ...k.ruler.memories.slice(0, 4),
  ];

  world.updatedAt = new Date().toISOString();
  return { world, executed: usedDecision, valid };
}

export function applyGodIntervention(inputWorld: WorldState, payload: GodInterventionPayload): WorldState {
  const world = cloneWorld(inputWorld);
  const rng = new SeededRNG(`${world.rngState}_${world.year}_${payload.type}`);
  const target = payload.targetKingdomId
    ? world.kingdoms.find((k) => k.id === payload.targetKingdomId)
    : world.kingdoms.find((k) => k.status !== 'collapsed');

  switch (payload.type) {
    case 'bless': {
      if (!target) break;
      target.blessedUntilYear = world.year + 5;
      target.cursedUntilYear = 0;
      target.stability = Math.min(100, target.stability + 20);
      target.happiness = Math.min(100, target.happiness + 20);
      target.food += 800;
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
      if (!target) break;
      target.cursedUntilYear = world.year + 5;
      target.blessedUntilYear = 0;
      target.stability = Math.max(5, target.stability - 24);
      target.happiness = Math.max(5, target.happiness - 22);
      target.ruler.legitimacy = Math.max(10, target.ruler.legitimacy - 25);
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
      if (!target) break;
      const delta = payload.amount ?? 1500;
      target.treasury = Math.max(0, target.treasury + delta);
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Treasury Adjusted in ${target.name}`,
        description: `Royal vaults in ${target.capitalName} recorded a ${delta >= 0 ? 'windfall' : 'contraction'} of ${Math.abs(delta).toLocaleString()} Gold.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Treasury now ${target.treasury.toLocaleString()} Gold.`,
      });
      break;
    }
    case 'add_food': {
      if (!target) break;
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
      if (!target) break;
      const mult = payload.type === 'add_population' ? 1.2 : 0.8;
      target.population = Math.max(15000, Math.round(target.population * mult));
      for (const t of getKingdomTerritories(world, target.id)) {
        t.population = Math.max(4000, Math.round(t.population * mult));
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
      if (!target) break;
      const kind = payload.disasterKind ?? 'earthquake';
      target.food = Math.max(0, Math.round(target.food * 0.65));
      target.treasury = Math.max(0, Math.round(target.treasury * 0.8));
      target.stability = Math.max(8, target.stability - 16);
      target.population = Math.max(15000, Math.round(target.population * 0.94));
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
      if (!target) break;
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
      if (!target) break;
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
      if (!target) break;
      const other = payload.secondaryKingdomId
        ? world.kingdoms.find((k) => k.id === payload.secondaryKingdomId && k.id !== target.id)
        : world.kingdoms.find((k) => k.id !== target.id && k.status !== 'collapsed');
      if (!other) break;
      const rel = getRelation(world, target.id, other.id);
      if (rel) {
        rel.score = Math.max(-100, rel.score - 45);
        rel.treaty = 'rivalry';
        rel.summary = `Deep diplomatic rupture following the ${world.year} envoy incident.`;
      }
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
      if (!target) break;
      target.stability = Math.max(8, target.stability - 35);
      target.happiness = Math.max(10, target.happiness - 25);
      const owned = getKingdomTerritories(world, target.id);
      if (owned.length >= 2) {
        splitKingdomIndependence(world, target, rng);
      } else {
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
      if (!target) break;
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
      if (!target || target.techLevel >= 9) break;
      target.techLevel += 1;
      target.techProgress = 0;
      const age = getAgeInfo(target.techLevel);
      addChronicle(world, {
        year: world.year,
        type: 'discovery',
        title: `${target.name} Elevated to ${age.name}`,
        description: `Inspirational breakthroughs propelled ${target.capitalName} into ${age.eraLabel}.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `${age.unlockSummary}`,
      });
      break;
    }
    case 'change_government': {
      if (!target) break;
      const nextGov = payload.government ?? 'Republic';
      target.government = nextGov;
      target.stability = Math.max(20, target.stability - 8);
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Constitutional Reform in ${target.name}`,
        description: `${target.name} reorganized its state apparatus into a ${nextGov}.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Government changed to ${nextGov}.`,
      });
      break;
    }
    case 'transfer_territory': {
      const terr = payload.territoryId
        ? world.territories.find((t) => t.id === payload.territoryId)
        : world.territories.find((t) => t.ownerId !== target?.id && !t.isCapital);
      if (!target || !terr) break;
      const prevOwner = world.kingdoms.find((k) => k.id === terr.ownerId);
      terr.ownerId = target.id;
      terr.isCapital = false;
      target.population += terr.population;
      if (prevOwner) {
        prevOwner.population = Math.max(15000, prevOwner.population - terr.population);
      }
      addChronicle(world, {
        year: world.year,
        type: 'god_mode',
        title: `Borders Redrawn Around ${terr.settlementName}`,
        description: `${terr.settlementName} was ceded to ${target.name}.`,
        location: terr.settlementName,
        kingdomIds: prevOwner ? [target.id, prevOwner.id] : [target.id],
        consequence: `Province sovereignty transferred.`,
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
      candidate.isCapital = true;
      const newName = `Sovereignty of ${candidate.settlementName}`;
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
        population: Math.max(85000, candidate.population),
        urbanization: 24,
        treasury: 1800,
        taxRate: 13,
        food: 1200,
        foodDemand: 350,
        resources: { grain: 200, iron: 120, gold: 80, timber: 160, stone: 140, spices: 60, coal: 40 },
        military: { infantry: 5500, cavalry: 1400, siege: 300, navy: candidate.isCoastal ? 15 : 0, morale: 86, upkeep: 120, generalName: 'General Vance' },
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
          provider: world.aiSettings.defaultProvider,
          model: world.aiSettings.defaultModel,
          enabled: world.aiSettings.defaultProvider !== 'local',
          lastDecisionYear: world.year,
          lastReasoning: 'Consolidating newly founded realm.',
          lastActionSummary: 'Realm Founded',
        },
        blessedUntilYear: 0,
        cursedUntilYear: 0,
        lastPopGrowthPct: 1.5,
        lastTreasuryDelta: 110,
      };
      if (prevOwner) {
        prevOwner.population = Math.max(20000, prevOwner.population - candidate.population);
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
      if (!target) break;
      target.status = 'collapsed';
      for (const t of getKingdomTerritories(world, target.id)) {
        t.ownerId = null;
        t.isCapital = false;
      }
      for (const w of world.wars) {
        if (w.status === 'active' && (w.attackerId === target.id || w.defenderId === target.id)) {
          concludeWar(world, w, null, `${target.name} collapsed`);
        }
      }
      addChronicle(world, {
        year: world.year,
        type: 'collapse',
        title: `Shattering of ${target.name}`,
        description: `Cataclysmic ruin consumed ${target.name}; its provinces became unclaimed frontier.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: `Kingdom collapsed; territories vacated.`,
      });
      break;
    }
  }

  updateKingdomStatusFromWars(world);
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
    .slice(0, 5)
    .map((e) => `Year ${e.year}: ${e.title} — ${e.consequence}`);

  return {
    year: world.year,
    kingdom: {
      id: k.id,
      name: k.name,
      government: k.government,
      population: k.population,
      treasury: k.treasury,
      taxRate: k.taxRate,
      food: k.food,
      foodDemand: k.foodDemand,
      stability: k.stability,
      happiness: k.happiness,
      techLevel: k.techLevel,
      militaryPower: getTotalMilitaryPower(k),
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
    recentEvents,
  };
}
