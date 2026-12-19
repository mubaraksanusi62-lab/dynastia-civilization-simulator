import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDemographicPolicy,
  applyWarDemographicCasualties,
  COHORT_ORDER,
  stepDemographics,
  stepWorldMigration,
  transferPopulationBetweenKingdoms,
} from './demographics';
import { SeededRNG } from './rng';
import { computeKingdomCarryingCapacity, getKingdomTerritories, stepSimulation } from './simulation';
import { WorldConfig, WorldState } from './types';
import { generateWorld } from './worldGen';
import { migrateWorldState } from '../services/worldPersistence';

const DEMO_CONFIG: WorldConfig = {
  name: 'Demographia',
  seed: 'STRESS-100Y-SEED',
  size: 'standard',
  kingdomCount: 6,
  terrain: 'continental',
  climate: 'temperate',
  resources: 'balanced',
  populationScale: 4,
  startingTechLevel: 4,
  eventFrequency: 'dynamic',
};

const noop = () => {};

function assertDemographicInvariants(world: WorldState, label: string): void {
  for (const k of world.kingdoms) {
    if (k.status === 'collapsed') continue;
    assert.ok(Number.isFinite(k.population) && k.population >= 0, `[${label}] Invalid population in ${k.name}`);
    const d = k.demographics;
    assert.ok(d, `[${label}] Missing demographics for ${k.name}`);
    const cohortSum = COHORT_ORDER.reduce((s, id) => {
      assert.ok(d.cohorts[id].count >= 0, `[${label}] Negative cohort ${id} in ${k.name}`);
      return s + d.cohorts[id].count;
    }, 0);
    assert.equal(cohortSum, k.population, `[${label}] Cohort sum ${cohortSum} != kingdom pop ${k.population} in ${k.name}`);

    const owned = getKingdomTerritories(world, k.id);
    const provSum = owned.reduce((s, t) => {
      assert.ok(t.population >= 0, `[${label}] Negative province pop in ${t.name}`);
      const u = t.urbanPopulation ?? 0;
      const r = t.ruralPopulation ?? 0;
      assert.equal(u + r, t.population, `[${label}] urban+rural != total in ${t.name}`);
      return s + t.population;
    }, 0);
    assert.equal(provSum, k.population, `[${label}] Province sum ${provSum} != kingdom pop ${k.population} in ${k.name}`);
    assert.ok(Number.isFinite(d.lifeExpectancyYears) && d.lifeExpectancyYears >= 20 && d.lifeExpectancyYears <= 90);
    assert.ok(Number.isFinite(d.totalFertilityRate) && d.totalFertilityRate >= 1 && d.totalFertilityRate <= 7);
    assert.ok(d.history.length <= 60, `[${label}] History exceeded bound 60 in ${k.name}`);
    assert.ok(d.migrationHistory.length <= 24, `[${label}] Migration history exceeded bound 24 in ${k.name}`);
  }
}

test('Invariant: World creation initializes balanced cohorts, province urban/rural splits, and migration conservation', () => {
  const world = generateWorld(DEMO_CONFIG);
  assertDemographicInvariants(world, 'Init');

  const k0 = world.kingdoms[0];
  const k1 = world.kingdoms[1];
  const beforeTotal = k0.population + k1.population;
  const k0Owned = getKingdomTerritories(world, k0.id);
  const k1Owned = getKingdomTerritories(world, k1.id);

  const moved = transferPopulationBetweenKingdoms({
    src: k0,
    dst: k1,
    amount: 12_000,
    srcOwned: k0Owned,
    dstOwned: k1Owned,
    srcProv: k0Owned[0],
    dstProv: k1Owned[0],
    kind: 'voluntary',
    year: world.year,
    preferWorkingAge: true,
  });
  assert.ok(moved === 12_000);
  assert.equal(k0.population + k1.population, beforeTotal, 'Migration must strictly conserve total world population');
  assertDemographicInvariants(world, 'AfterTransfer');
});

test('Scenario A — Peaceful Prosperity: sustainable growth, rising life expectancy, and exact invariants', () => {
  const world = generateWorld({ ...DEMO_CONFIG, seed: 'DEMO-SCEN-A' });
  const k = world.kingdoms[0];
  const owned = getKingdomTerritories(world, k.id);
  const rng = new SeededRNG('scen_a');
  const startPop = k.population;
  const startLE = k.demographics!.lifeExpectancyYears;

  for (let y = 1; y <= 35; y++) {
    world.year += 1;
    k.status = 'active';
    k.food = Math.max(k.foodDemand * 2, 4000);
    k.stability = 88;
    k.happiness = 82;
    if (y % 8 === 0) {
      k.infrastructure.hospitals += 1;
      k.disciplines.medicine = Math.min(9, k.disciplines.medicine + 1);
      if (k.health) k.health.medicalStageIndex = Math.min(13, k.health.medicalStageIndex + 1);
    }
    stepDemographics(
      world,
      k,
      owned,
      {
        famine: false,
        foodProduced: Math.round(k.population / 220),
        foodDemand: Math.round(k.population / 320),
        carryingCapacity: computeKingdomCarryingCapacity(world, k, owned) * 2.2,
        diseaseMortalityRate: 0,
        blessed: false,
        cursed: false,
        wasAtWarLastYear: false,
      },
      rng,
      noop
    );
  }
  const endD = k.demographics!;
  console.log(`  [Scenario A - Prosperity] pop ${startPop} -> ${k.population}, LE ${startLE} -> ${endD.lifeExpectancyYears}y, TFR ${endD.totalFertilityRate}, infantMort ${endD.infantMortalityPer1000}‰`);
  assert.ok(k.population > startPop, 'Prosperous realm should grow sustainably');
  assert.ok(endD.lifeExpectancyYears > startLE, 'Improving healthcare & nutrition must raise life expectancy');
  assert.ok(k.population < startPop * 2.5, 'Growth must remain realistic (no runaway exponential explosion)');
  assertDemographicInvariants(world, 'ScenarioA');
});

test('Scenario B — Famine: higher mortality, lower nutrition, falling population, and famine memory', () => {
  const world = generateWorld({ ...DEMO_CONFIG, seed: 'DEMO-SCEN-B' });
  const k = world.kingdoms[0];
  const owned = getKingdomTerritories(world, k.id);
  const rng = new SeededRNG('scen_b');
  const startPop = k.population;
  const startDR = k.demographics!.deathRatePer1000;
  const startNut = k.demographics!.nutritionIndex;

  for (let y = 1; y <= 10; y++) {
    world.year += 1;
    k.food = 0;
    stepDemographics(
      world,
      k,
      owned,
      {
        famine: true,
        foodProduced: 400,
        foodDemand: Math.round(k.population / 320),
        carryingCapacity: computeKingdomCarryingCapacity(world, k, owned),
        diseaseMortalityRate: 0.004,
        blessed: false,
        cursed: false,
        wasAtWarLastYear: false,
      },
      rng,
      noop
    );
  }
  const endD = k.demographics!;
  console.log(`  [Scenario B - Famine] pop ${startPop} -> ${k.population}, deathRate ${startDR} -> ${endD.deathRatePer1000}‰, nutrition ${startNut} -> ${endD.nutritionIndex}, LE=${endD.lifeExpectancyYears}y`);
  assert.ok(k.population < startPop, 'Prolonged famine must reduce population');
  assert.ok(endD.deathRatePer1000 > startDR, 'Famine must elevate death rate');
  assert.ok(endD.nutritionIndex < startNut, 'Famine must lower nutrition index');
  assert.ok(k.memory?.memories.some((m) => m.category === 'demographics' && m.title.includes('Famine')), 'Great Famine must enter historical memory');
  assertDemographicInvariants(world, 'ScenarioB');
});

test('Scenario C — Major War: cohort casualties, missing-generation drag, displacement, and post-war recovery', () => {
  const world = generateWorld({ ...DEMO_CONFIG, seed: 'DEMO-SCEN-C' });
  const atk = world.kingdoms[0];
  const def = world.kingdoms[1];
  const atkOwned = getKingdomTerritories(world, atk.id);
  const defOwned = getKingdomTerritories(world, def.id);
  const startYA = def.demographics!.cohorts.young_adults.count;

  for (let y = 1; y <= 6; y++) {
    world.year += 1;
    atk.status = 'at_war';
    def.status = 'at_war';
    applyWarDemographicCasualties({
      attacker: atk,
      defender: def,
      attackerOwned: atkOwned,
      defenderOwned: defOwned,
      atkMilCasualties: 1800,
      defMilCasualties: 2600,
      siegeProvince: defOwned[0],
      year: world.year,
    });
  }
  const dDef = def.demographics!;
  console.log(`  [Scenario C - War] defYA ${startYA} -> ${dDef.cohorts.young_adults.count}, cumWarDeaths=${dDef.cumulativeWarDeaths}, displaced=${dDef.displacedPopulation}, scar=${dDef.missingGenerationDrag}`);
  assert.ok(dDef.cohorts.young_adults.count < startYA, 'War must deplete military-age young adults');
  assert.ok(dDef.missingGenerationDrag > 0, 'Major war must leave persistent missing-generation drag');
  assert.ok(dDef.displacedPopulation > 0, 'Sieged province must generate displaced citizens');

  // End war and confirm post-war baby boom triggers
  def.status = 'active';
  stepDemographics(
    world,
    def,
    defOwned,
    {
      famine: false,
      foodProduced: 3000,
      foodDemand: 1800,
      carryingCapacity: computeKingdomCarryingCapacity(world, def, defOwned) * 1.5,
      diseaseMortalityRate: 0,
      blessed: false,
      cursed: false,
      wasAtWarLastYear: true,
    },
    new SeededRNG('scen_c_post'),
    noop
  );
  assert.ok(def.demographics!.postWarBabyBoomYears > 0, 'Ending a major war should trigger post-war baby boom recovery');
  assertDemographicInvariants(world, 'ScenarioC');
});

test('Scenario D — Ageing Society: low fertility drives rising elderly share, dependency ratio & pension pressure', () => {
  const world = generateWorld({ ...DEMO_CONFIG, seed: 'DEMO-SCEN-D', startingTechLevel: 7 });
  const k = world.kingdoms[0];
  const owned = getKingdomTerritories(world, k.id);
  const rng = new SeededRNG('scen_d');
  k.urbanization = 72;
  k.demographics!.policies.culturalFertilityNorm = 0.72;
  if (k.society) k.society.educationIndex = 92;
  if (k.health) {
    k.health.medicalStageIndex = 11;
    k.health.sanitation = 92;
    k.health.publicHealthCapacity = 90;
  }
  const startElderly = k.demographics!.elderlySharePct;
  const startPension = k.demographics!.pensionPressureIndex;

  for (let y = 1; y <= 40; y++) {
    world.year += 1;
    k.food = 6000;
    stepDemographics(
      world,
      k,
      owned,
      {
        famine: false,
        foodProduced: 3500,
        foodDemand: 1800,
        carryingCapacity: computeKingdomCarryingCapacity(world, k, owned) * 2.5,
        diseaseMortalityRate: 0,
        blessed: false,
        cursed: false,
        wasAtWarLastYear: false,
      },
      rng,
      noop
    );
  }
  const endD = k.demographics!;
  console.log(`  [Scenario D - Ageing] elderly ${startElderly}% -> ${endD.elderlySharePct}%, depRatio=${endD.dependencyRatioPct}%, pension=${startPension} -> ${endD.pensionPressureIndex}, TFR=${endD.totalFertilityRate}`);
  assert.ok(endD.elderlySharePct > startElderly + 4, 'Low fertility + advanced medicine must increase elderly share');
  assert.ok(endD.pensionPressureIndex > startPension, 'Ageing society must elevate pension fiscal pressure');
  assert.ok(endD.totalFertilityRate < 2.2, 'Highly educated, urbanized society must show low fertility');
  assertDemographicInvariants(world, 'ScenarioD');
});

test('Scenario E — Immigration Boom: prosperous open realm attracts migrants & sees higher housing demand', () => {
  const world = generateWorld({ ...DEMO_CONFIG, seed: 'DEMO-SCEN-E' });
  const dst = world.kingdoms[0];
  const src = world.kingdoms[1];
  dst.status = 'active';
  dst.stability = 92;
  dst.food = 8000;
  dst.foodDemand = 1500;
  dst.demographics!.policies.immigrationPolicy = 'open';
  if (dst.economyV2) {
    dst.economyV2.labor.averageWage = 0.24;
    dst.economyV2.labor.unemploymentRate = 3;
  }

  src.status = 'active';
  src.stability = 30;
  src.happiness = 32;
  src.food = 0;
  src.foodDemand = 2000;
  if (src.economyV2) {
    src.economyV2.labor.averageWage = 0.05;
    src.economyV2.labor.unemploymentRate = 28;
  }

  const worldPopBefore = world.kingdoms.reduce((s, k) => s + k.population, 0);
  stepWorldMigration(world, new SeededRNG('scen_e'), noop);
  const worldPopAfter = world.kingdoms.reduce((s, k) => s + k.population, 0);

  console.log(`  [Scenario E - Migration] dstNet=+${dst.demographics!.migration.netMigration}, dstVolIn=${dst.demographics!.migration.voluntaryIn}, dstRefIn=${dst.demographics!.migration.refugeesIn}, inflowPressure=${dst.demographics!.recentInflowPressure}`);
  assert.equal(worldPopAfter, worldPopBefore, 'World migration step must strictly conserve total world population');
  assert.ok(dst.demographics!.migration.netMigration > 0, 'Prosperous open destination must attract net immigration');
  assert.ok(dst.demographics!.recentInflowPressure > 0, 'Large migrant inflows must register temporary housing/service pressure');
  assertDemographicInvariants(world, 'ScenarioE');
});

test('Scenario F — Healthcare Revolution: medicine & sanitation dramatically cut infant mortality and lift life expectancy', () => {
  const worldLow = generateWorld({ ...DEMO_CONFIG, seed: 'DEMO-SCEN-F', startingTechLevel: 2 });
  const worldHigh = generateWorld({ ...DEMO_CONFIG, seed: 'DEMO-SCEN-F', startingTechLevel: 2 });
  const lowK = worldLow.kingdoms[0];
  const highK = worldHigh.kingdoms[0];

  highK.infrastructure.hospitals = 5;
  highK.disciplines.medicine = 9;
  if (highK.health) {
    highK.health.medicalStageIndex = 12;
    highK.health.sanitation = 94;
    highK.health.publicHealthCapacity = 94;
  }
  highK.demographics!.policies.sanitationInitiative = 95;

  const rng1 = new SeededRNG('scen_f');
  const rng2 = new SeededRNG('scen_f');
  for (let y = 1; y <= 25; y++) {
    worldLow.year += 1;
    worldHigh.year += 1;
    stepDemographics(worldLow, lowK, getKingdomTerritories(worldLow, lowK.id), {
      famine: false, foodProduced: 3200, foodDemand: 1800,
      carryingCapacity: computeKingdomCarryingCapacity(worldLow, lowK) * 2,
      diseaseMortalityRate: 0.004, blessed: false, cursed: false, wasAtWarLastYear: false,
    }, rng1, noop);
    stepDemographics(worldHigh, highK, getKingdomTerritories(worldHigh, highK.id), {
      famine: false, foodProduced: 3200, foodDemand: 1800,
      carryingCapacity: computeKingdomCarryingCapacity(worldHigh, highK) * 2,
      diseaseMortalityRate: 0.0005, blessed: false, cursed: false, wasAtWarLastYear: false,
    }, rng2, noop);
  }
  console.log(`  [Scenario F - Healthcare] lowLE=${lowK.demographics!.lifeExpectancyYears}y (IM ${lowK.demographics!.infantMortalityPer1000}‰) vs highLE=${highK.demographics!.lifeExpectancyYears}y (IM ${highK.demographics!.infantMortalityPer1000}‰)`);
  assert.ok(highK.demographics!.lifeExpectancyYears > lowK.demographics!.lifeExpectancyYears + 15, 'Advanced healthcare must lift life expectancy substantially');
  assert.ok(highK.demographics!.infantMortalityPer1000 < lowK.demographics!.infantMortalityPer1000 * 0.45, 'Advanced medicine must slash infant mortality');
});

test('Scenario G — Ironhold Covenant 100-year full-world simulation & legacy migration check', () => {
  const startMs = Date.now();
  let world = generateWorld(DEMO_CONFIG);
  const iron0 = world.kingdoms.find((k) => k.name.includes('Ironhold')) ?? world.kingdoms[1];
  const ironId = iron0.id;
  const startPop = iron0.population;
  const startCap = computeKingdomCarryingCapacity(world, iron0);

  for (let y = 1; y <= 100; y++) {
    world = stepSimulation(world);
    if (y % 20 === 0) {
      assertDemographicInvariants(world, `Ironhold-Y${y}`);
    }
  }
  const elapsedMs = Date.now() - startMs;
  const endIron = world.kingdoms.find((k) => k.id === ironId)!;
  const d = endIron.demographics!;
  const endProvs = getKingdomTerritories(world, ironId).length;
  console.log(
    `  [Scenario G - Ironhold 100y] pop ${startPop} (cap ${startCap}) -> ${endIron.population} (${endProvs} provs), LE=${d.lifeExpectancyYears}y, TFR=${d.totalFertilityRate}, elderly=${d.elderlySharePct}%, urban=${endIron.urbanization}%, births=${d.cumulativeBirths}, deaths=${d.cumulativeDeaths}, netMig=${d.cumulativeNetMigration}, runtime=${elapsedMs}ms`
  );
  assertDemographicInvariants(world, 'Ironhold-Y100');
  assert.ok(startPop <= startCap, 'Ironhold must no longer spawn above carrying capacity');
  assert.ok(elapsedMs < 15_000, '100-year world simulation must remain lightweight');

  // Legacy migration test (strip demographics & province urban/rural fields)
  const legacy: any = JSON.parse(JSON.stringify(world));
  for (const k of legacy.kingdoms) delete k.demographics;
  for (const t of legacy.territories) {
    delete t.urbanPopulation;
    delete t.ruralPopulation;
    delete t.displacedPopulation;
  }
  const migrated = migrateWorldState(legacy);
  assertDemographicInvariants(migrated, 'MigratedLegacy');

  // Deterministic policy execution check
  const polRes = applyDemographicPolicy(migrated, migrated.kingdoms[0], 'healthcare');
  assert.equal(typeof polRes.ok, 'boolean');
});
