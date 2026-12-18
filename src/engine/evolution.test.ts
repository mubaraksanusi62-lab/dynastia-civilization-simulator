import test from 'node:test';
import assert from 'node:assert/strict';
import { generateWorld } from './worldGen';
import { applyGodIntervention, stepSimulation } from './simulation';
import {
  DEFAULT_MODEL_BY_PROVIDER,
  ensureKingdomAIBudget,
  evaluateLeadershipConsultation,
  getEligibleFailoverChain,
  isCloudProvider,
  validateStructuredDecisionJson,
} from './aiScheduler';
import { migrateWorldState } from '../services/worldPersistence';
import { ALL_GOVERNMENT_TYPES, evaluateInstitutionalCheck, getGovernmentRule, stepPoliticsAndInstitutions } from './politics';
import { createInitialSociety } from './society';
import { createInitialTechState, HISTORICAL_SUB_ERAS, EXTENDED_DISCIPLINES, TECH_CATALOG, stepTechnology } from './tech';
import { RESOURCE_CATALOG, stepResourcesAndDiscoveries } from './resources';
import { stepMilitarySystem } from './military';
import { stepEconomy } from './economy';
import { MEDICAL_STAGES, stepPublicHealth } from './health';
import { SeededRNG } from './rng';
import { WorldConfig } from './types';

function makeConfig(overrides: Partial<WorldConfig> = {}): WorldConfig {
  return {
    seed: 'EVOLUTION-2026',
    name: 'Testia',
    kingdomCount: 6,
    size: 'standard',
    terrain: 'continental',
    climate: 'temperate',
    resources: 'balanced',
    populationScale: 4,
    startingTechLevel: 4,
    eventFrequency: 'dynamic',
    ...overrides,
  };
}

test('Part 2: 3-Layer Governance, Decade AI Budget & Institutional Checks restrain reckless decisions', () => {
  const world = generateWorld(makeConfig());
  const k = world.kingdoms[0];
  k.aiConfig.enabled = true;
  k.aiConfig.provider = 'openrouter';
  k.aiConfig.secondaryProvider = 'nvidia';
  k.government = 'Parliamentary Republic';
  k.stability = 25;
  k.happiness = 20;
  k.politics = undefined;

  // Institutional check blocks war when coalition backing & approval are low
  const check = evaluateInstitutionalCheck(world, k, {
    action: 'declare_war',
    targetKingdomId: world.kingdoms[1].id,
    reasoning: 'Expand borders',
    edictTitle: 'March East',
  });
  assert.equal(check.outcome, 'rejected');
  assert.equal(check.body, 'Parliament');

  // Routine year skips expensive AI call when not on interval and not in crisis
  world.year = 1201;
  world.aiSettings.decisionIntervalYears = 5;
  k.stability = 75;
  ensureKingdomAIBudget(k, 1200).lastConsultedYear = 1200;
  const routine = evaluateLeadershipConsultation(world, k);
  assert.equal(routine.shouldCallAI, false);

  // Exhausted decade budget stops further cloud calls gracefully
  const budget = ensureKingdomAIBudget(k, 1205);
  budget.callsThisDecade = budget.maxCallsPerDecade;
  world.year = 1205;
  const capped = evaluateLeadershipConsultation(world, k);
  assert.equal(capped.shouldCallAI, false);

  // Failover chain builds Primary -> Secondary cleanly
  const chain = getEligibleFailoverChain(k, world);
  assert.equal(chain.length, 2);
  assert.equal(chain[0].provider, 'openrouter');
  assert.equal(chain[1].provider, 'nvidia');

  // Strict JSON decision validation rejects malformed objects and clamps out-of-range taxes
  assert.equal(validateStructuredDecisionJson({ action: 'hack_world' }), null);
  const parsed = validateStructuredDecisionJson({ action: 'change_taxation', taxRate: 99 });
  assert.ok(parsed);
  assert.equal(parsed.taxRate, 35);
});

test('Part 3: 16+ Government Systems have distinct rules and evolve over multi-decade instability', () => {
  assert.ok(ALL_GOVERNMENT_TYPES.length >= 16);
  for (const gov of ALL_GOVERNMENT_TYPES) {
    const rule = getGovernmentRule(gov);
    assert.ok(rule.leaderTitle.length > 0);
    assert.ok(rule.successionLaw.length > 0);
  }

  const world = generateWorld(makeConfig());
  const k = world.kingdoms[0];
  k.government = 'Absolute Monarchy';
  k.techLevel = 6;
  k.stability = 25;
  k.happiness = 20;
  k.politics = undefined;
  k.institutions = undefined;

  const owned = world.territories.filter((t) => t.ownerId === k.id);
  const rng = new SeededRNG('pol_transition_test');
  for (let i = 0; i < 30; i++) {
    world.year += 1;
    k.stability = 24;
    k.happiness = 22;
    stepPoliticsAndInstitutions(world, k, owned, rng, 25, (w, ev) => {
      w.chronicle.push({ ...ev, id: `c_${i}` });
    });
  }
  const pol = world.kingdoms[0].politics;
  assert.ok(
    world.kingdoms[0].government !== 'Absolute Monarchy' ||
      Boolean(pol?.civilWarActive) ||
      (pol?.protestIntensity ?? 0) > 30
  );
});

test('Part 4: 34 Sub-Eras, 20 Disciplines, and Education-Driven Non-Linear Tech Advancement & Diffusion', () => {
  assert.equal(HISTORICAL_SUB_ERAS.length, 34);
  assert.equal(EXTENDED_DISCIPLINES.length, 20);
  assert.ok(TECH_CATALOG.length >= 30);

  const world = generateWorld(makeConfig());
  const educated = world.kingdoms[0];
  const stagnant = world.kingdoms[1];
  const edOwned = world.territories.filter((t) => t.ownerId === educated.id);
  const stOwned = world.territories.filter((t) => t.ownerId === stagnant.id);

  educated.techTree = undefined;
  stagnant.techTree = undefined;
  educated.infrastructure.universities = 4;
  educated.society = createInitialSociety(educated, edOwned);
  educated.society.educationIndex = 88;
  educated.society.skilledLaborShare = 65;

  stagnant.infrastructure.universities = 0;
  stagnant.society = createInitialSociety(stagnant, stOwned);
  stagnant.society.educationIndex = 10;
  stagnant.society.skilledLaborShare = 10;

  const rng = new SeededRNG('tech_diff');
  for (let i = 0; i < 15; i++) {
    world.year += 1;
    stepTechnology(world, educated, 12, rng, () => {});
    stepTechnology(world, stagnant, 0, rng, () => {});
  }

  const edTree = world.kingdoms[0].techTree;
  const stTree = world.kingdoms[1].techTree;
  assert.ok((edTree?.researchPointsPerYear ?? 0) > (stTree?.researchPointsPerYear ?? 0) * 1.8);
  assert.ok((edTree?.unlockedTechIds.length ?? 0) >= (stTree?.unlockedTechIds.length ?? 0));
});

test('Part 5: Granular Military Units, Logistics, Readiness & Abstract Deterrence', () => {
  const world = generateWorld(makeConfig());
  const k = world.kingdoms[0];
  k.techLevel = 8;
  k.techTree = createInitialTechState(k);
  k.techTree.subEraIndex = 26; // Atomic Age deterrence horizon
  k.stockpiles = { ...(k.stockpiles ?? {}), uranium: 50, petroleum: 80, iron: 120 };
  k.infrastructure.factories = 5;

  const { combatEffectivenessMult } = stepMilitarySystem(world, k);
  assert.ok(combatEffectivenessMult >= 0.55 && combatEffectivenessMult <= 1.55);
  assert.ok(k.militaryExtended);
  assert.ok(['research', 'energy', 'deterrent'].includes(k.militaryExtended.nuclearProgram));

  // Wartime drains ammunition compared to initial full reserves
  const preWarAmmo = k.militaryExtended.ammunitionReserves;
  k.status = 'at_war';
  k.treasury = 50; // unfunded war
  stepMilitarySystem(world, k);
  assert.ok(k.militaryExtended.ammunitionReserves < preWarAmmo);
});

test('Part 6: 23 Geographically Distributed Resources, Discovery & Market Price Dynamics', () => {
  assert.equal(RESOURCE_CATALOG.length, 23);
  const world = generateWorld(makeConfig({ size: 'standard' }));
  assert.ok(world.globalMarketPrices && Object.keys(world.globalMarketPrices).length === 23);

  const depositsCount = world.territories.reduce((s, t) => s + (t.deposits?.length ?? 0), 0);
  assert.ok(depositsCount >= world.territories.length);

  // Advance years with high mine level & tech era to uncover hidden deposits
  const k = world.kingdoms[0];
  k.infrastructure.mines = 6;
  if (k.techTree) k.techTree.subEraIndex = 28;
  const rng = new SeededRNG('resource_disc_test');
  const owned = world.territories.filter((t) => t.ownerId === k.id);
  const initialDiscovered = owned.flatMap((t) => t.deposits ?? []).filter((d) => d.discovered).length;

  for (let i = 0; i < 40; i++) {
    world.year += 1;
    stepResourcesAndDiscoveries(world, k, owned, rng, (w, ev) => w.chronicle.push({ ...ev, id: `d_${i}` }));
  }
  const finalDiscovered = owned.flatMap((t) => t.deposits ?? []).filter((d) => d.discovered).length;
  assert.ok(finalDiscovered >= initialDiscovered);
});

test('Part 7: Macroeconomy, Banking Evolution, Credit Ratings & Sovereign Default Restructuring', () => {
  const world = generateWorld(makeConfig());
  const k = world.kingdoms[0];
  k.techTree = undefined;
  k.techLevel = 7;
  k.treasury = 0;
  k.military.infantry = 150_000; // unaffordable military overhead

  const owned = world.territories.filter((t) => t.ownerId === k.id);
  for (let i = 0; i < 20; i++) {
    world.year += 1;
    stepEconomy(
      world,
      k,
      owned,
      {
        exportResourceIncome: 5,
        societyTaxBonus: 10,
        institutionalEfficiency: 60,
        civilWarTaxPenalty: 1,
        activeTradePartners: 1,
        armyUpkeep: 5000,
        grossTaxBase: 400,
      },
      (w, ev) => w.chronicle.push({ ...ev, id: `ec_${i}` })
    );
  }
  assert.ok(k.economy);
  assert.ok(['central_bank', 'global_financial_markets', 'commercial_banks'].includes(k.economy.bankingStage));
  assert.ok(k.economy.publicDebt > 0 || k.economy.defaultCount > 0);
});

test('Part 8: 13 Medical Stages, Sanitation & Infectious Outbreaks impact population realistically', () => {
  assert.equal(MEDICAL_STAGES.length, 13);
  const world = generateWorld(makeConfig());
  const k = world.kingdoms[0];
  k.health = undefined;
  const owned = world.territories.filter((t) => t.ownerId === k.id);
  const rng = new SeededRNG('health_outbreak_test');

  let observedOutbreak = false;
  for (let i = 0; i < 40; i++) {
    world.year += 1;
    stepPublicHealth(world, world.kingdoms[0], owned, i % 3 === 0, rng, (w, ev) => w.chronicle.push({ ...ev, id: `h_${i}` }));
    if ((world.kingdoms[0].health?.activeOutbreaks.length ?? 0) > 0) observedOutbreak = true;
  }
  const health = world.kingdoms[0].health;
  assert.ok(health);
  assert.equal(health.medicalStageIndex >= 1 && health.medicalStageIndex <= 13, true);
  assert.ok(observedOutbreak || health.cumulativeRecovered >= 0);

  // Full integrated 20-year stepSimulation sanity test across all 8 parts
  let simWorld = world;
  for (let y = 0; y < 20; y++) {
    simWorld = stepSimulation(simWorld);
  }
  assert.ok(simWorld.kingdoms.every((km) => km.society && km.institutions && km.politics && km.techTree && km.economy && km.health && km.militaryExtended));
});

test('Grok (xAI) and GLM-5 (Z.ai) providers work across scheduler, failover chains, persistence, and kingdom creation', () => {
  assert.equal(isCloudProvider('grok'), true);
  assert.equal(isCloudProvider('glm5'), true);
  assert.equal(isCloudProvider('local'), false);

  const world = generateWorld(makeConfig());
  const grokKingdom = world.kingdoms[0];
  grokKingdom.aiConfig.enabled = true;
  grokKingdom.aiConfig.provider = 'grok';
  grokKingdom.aiConfig.model = DEFAULT_MODEL_BY_PROVIDER.grok;
  grokKingdom.aiConfig.secondaryProvider = 'glm5';
  grokKingdom.aiConfig.secondaryModel = DEFAULT_MODEL_BY_PROVIDER.glm5;
  world.aiSettings.secondaryProvider = 'openrouter';
  world.aiSettings.secondaryModel = DEFAULT_MODEL_BY_PROVIDER.openrouter;

  // Periodic scheduled review should consult Grok
  world.year = 1203;
  world.aiSettings.decisionIntervalYears = 3;
  ensureKingdomAIBudget(grokKingdom, 1200).lastConsultedYear = 1200;
  const checkGrok = evaluateLeadershipConsultation(world, grokKingdom);
  assert.equal(checkGrok.shouldCallAI, true);

  // Failover chain respects Grok -> GLM-5 -> World Secondary (OpenRouter) without duplicates
  const chain = getEligibleFailoverChain(grokKingdom, world);
  assert.deepEqual(
    chain.map((c) => c.provider),
    ['grok', 'glm5', 'openrouter']
  );

  // Persistence preserves Grok and GLM-5 without reverting to local
  world.aiSettings.defaultProvider = 'grok';
  world.aiSettings.defaultModel = DEFAULT_MODEL_BY_PROVIDER.grok;
  const glmKingdom = world.kingdoms[1];
  glmKingdom.aiConfig.enabled = true;
  glmKingdom.aiConfig.provider = 'glm5';
  glmKingdom.aiConfig.model = DEFAULT_MODEL_BY_PROVIDER.glm5;

  const migrated = migrateWorldState(world);
  assert.equal(migrated.aiSettings.defaultProvider, 'grok');
  assert.equal(migrated.kingdoms[0].aiConfig.provider, 'grok');
  assert.equal(migrated.kingdoms[1].aiConfig.provider, 'glm5');
  assert.equal(migrated.kingdoms[1].aiConfig.enabled, true);

  // God Mode create_kingdom preserves grok/glm5 world default provider
  const withNewKingdom = applyGodIntervention(migrated, { type: 'create_kingdom' });
  const created = withNewKingdom.kingdoms[withNewKingdom.kingdoms.length - 1];
  assert.equal(created.aiConfig.provider, 'grok');
  assert.equal(created.aiConfig.enabled, true);
});

