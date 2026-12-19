import assert from 'node:assert/strict';
import test from 'node:test';
import { applyTreasuryTransfer } from './accounting';
import { validateStructuredDecisionJson } from './aiScheduler';
import {
  buildEconomicPromptBrief,
  ensureLivingEconomy,
  INFRASTRUCTURE_MATERIALS,
  issueGovernmentBonds,
  mintOrIssueCurrency,
  queueConstructionProject,
  reformCurrencyRegime,
  stepLivingEconomy,
} from './livingEconomy';
import { recordEconomicMemory } from './memory';
import { SeededRNG } from './rng';
import { stepSimulation, validateAndExecuteAIDecision } from './simulation';
import { WorldConfig, WorldState } from './types';
import { generateWorld } from './worldGen';
import { migrateWorldState } from '../services/worldPersistence';

const BASE_CONFIG: WorldConfig = {
  name: 'Economia',
  seed: 'ECON-OVERHAUL-1',
  size: 'standard',
  kingdomCount: 6,
  terrain: 'continental',
  climate: 'temperate',
  resources: 'balanced',
  populationScale: 4,
  startingTechLevel: 4,
  eventFrequency: 'dynamic',
};

test('1. New world initializes saveVersion 3 with distinct currencies, physical/monetary wealth, and opening ledger', () => {
  const world = generateWorld(BASE_CONFIG);
  assert.equal(world.saveVersion, 3);
  for (const k of world.kingdoms) {
    assert.ok(k.economyV2, `Missing economyV2 for ${k.name}`);
    const ec = k.economyV2!;
    assert.equal(ec.schemaVersion, 3);
    assert.ok(ec.currency.name.length > 0 && ec.currency.code.length === 3);
    assert.ok(ec.physicalWealth > 0);
    assert.ok(ec.monetaryWealth >= k.treasury);
    assert.ok(ec.recentLedger.some((tx) => tx.type === 'migration_opening'));
    assert.equal(ec.lastAudit.allInvariantsValid, true);
    assert.equal(Object.keys(ec.households).length, 5);
    assert.equal(Object.keys(ec.labor.occupations).length, 17);
    assert.equal(Object.keys(ec.businesses).length, 12);
    assert.equal(Object.keys(ec.commodities).length, 10);
  }
});

test('2. Metallic currency minting enforces gold/silver reserves and mint cost; fiat issuance lowers confidence and lifts inflation', () => {
  const world = generateWorld(BASE_CONFIG);
  const k = world.kingdoms[0];
  const ec = k.economyV2!;

  // Gold-backed constraint check
  ec.currency.regime = 'gold_backed';
  if (k.stockpiles) k.stockpiles.gold = 0;
  k.resources.gold = 0;
  const blocked = mintOrIssueCurrency(world, k, 400);
  assert.equal(blocked.ok, false, 'Should reject minting without gold reserves');

  if (k.stockpiles) k.stockpiles.gold = 80;
  k.resources.gold = 80;
  const treasuryBefore = k.treasury;
  const minted = mintOrIssueCurrency(world, k, 400);
  assert.equal(minted.ok, true);
  assert.equal(k.stockpiles!.gold, 70);
  assert.equal(k.treasury, treasuryBefore - Math.round(400 * 0.04) + 400);

  // Excess fiat issuance check
  ec.stage = 'industrial_economy';
  ec.banking.centralBankEstablished = true;
  ec.currency.regime = 'fiat';
  const confBefore = ec.currency.confidenceIndex;
  const inflBefore = ec.currency.inflationRate;
  const fiatRes = mintOrIssueCurrency(world, k, Math.round(ec.gdp * 0.25));
  assert.equal(fiatRes.ok, true);
  assert.ok(ec.currency.confidenceIndex < confBefore, 'Confidence should decline after heavy fiat issuance');
  const next = stepSimulation(world);
  const kNext = next.kingdoms.find((x) => x.id === k.id)!;
  assert.ok(kNext.economyV2!.currency.inflationRate >= inflBefore, 'Fiat issuance should apply upward inflation pressure');
});

test('3. Construction requires deposit, materials, labor, and time instead of instant free tier bump', () => {
  const world = generateWorld({ ...BASE_CONFIG, startingTechLevel: 5 });
  const k = world.kingdoms[0];
  const startMarkets = k.infrastructure.markets;
  const startTreasury = k.treasury;
  const mat = INFRASTRUCTURE_MATERIALS.markets;
  const expectedDeposit = Math.round(mat.goldCost * 0.25);

  const q = queueConstructionProject(world, k, 'markets');
  assert.equal(q.ok, true);
  assert.equal(k.infrastructure.markets, startMarkets, 'Tier must NOT increment instantly');
  assert.equal(k.treasury, startTreasury - expectedDeposit);
  assert.equal(k.economyV2!.constructionQueue.length, 1);

  // Duplicate queue rejected
  const dup = queueConstructionProject(world, k, 'markets');
  assert.equal(dup.ok, false);

  // Ensure sufficient materials for completion
  if (k.stockpiles) {
    k.stockpiles.timber = 400;
    k.stockpiles.stone = 400;
    k.stockpiles.iron = 400;
  }
  k.treasury += 2000;

  let curWorld: WorldState = world;
  for (let i = 0; i < 6; i++) {
    curWorld = stepSimulation(curWorld);
  }
  const finished = curWorld.kingdoms.find((x) => x.id === k.id)!;
  assert.ok(finished.infrastructure.markets >= startMarkets + 1, 'Project should complete after materials & ticks');
  assert.equal(finished.economyV2!.constructionQueue.length, 0);
});

test('4. Sovereign bond issuance creates matching cash, debt liability, loan record, and ledger entry', () => {
  const world = generateWorld(BASE_CONFIG);
  const k = world.kingdoms[0];
  const ec = k.economyV2!;
  const beforeCash = k.treasury;
  const beforeDebt = k.economy!.publicDebt;
  const beforeLoans = ec.banking.activeLoans.length;

  const res = issueGovernmentBonds(world, k, 600, 'foreign');
  assert.equal(res.ok, true);
  assert.equal(k.treasury, beforeCash + 600);
  assert.equal(k.economy!.publicDebt, beforeDebt + 600);
  assert.equal(ec.banking.activeLoans.length, beforeLoans + 1);
  assert.equal(ec.recentLedger[0].type, 'debt_issuance');
  assert.equal(ec.recentLedger[0].amount, 600);
});

test('5. Currency reform records chronicle event and idempotent economic memory', () => {
  const world = generateWorld({ ...BASE_CONFIG, startingTechLevel: 6 });
  const k = world.kingdoms[0];
  k.economyV2!.stage = 'industrial_economy';
  const res = reformCurrencyRegime(world, k, 'fiat', (w, ev) => {
    w.chronicle.unshift({ ...ev, id: `evt_${w.year}` });
  });
  assert.equal(res.ok, true);
  assert.equal(k.economyV2!.currency.regime, 'fiat');
  assert.equal(k.economyV2!.currency.redenominationCount, 1);
  assert.ok(world.chronicle.some((c) => c.type === 'economy'));

  const memCountBefore = k.memory!.memories.length;
  recordEconomicMemory({
    worldYear: world.year,
    eventKey: `econ_reform_${k.id}_${world.year}_fiat`,
    kingdom: k,
    title: 'Duplicate Reform',
    summary: 'Should be ignored',
    tone: 'resolve',
    importance: 75,
  });
  assert.equal(k.memory!.memories.length, memCountBefore, 'Duplicate economic memory eventKey must be ignored');
});

test('6. AI economic decisions validate, execute, and stay bounded in structured JSON parser', () => {
  const parsed = validateStructuredDecisionJson({
    action: 'impose_tariff',
    tariffRate: 99,
    bondAmount: 500,
    budgetFocus: 'education',
    reasoning: 'Protect domestic workshops.',
    edictTitle: 'Tariff Act',
  });
  assert.ok(parsed);
  assert.equal(parsed!.tariffRate, 45, 'Tariff rate should clamp to max 45');

  const world = generateWorld(BASE_CONFIG);
  const kId = world.kingdoms[0].id;
  const exec = validateAndExecuteAIDecision(world, kId, {
    action: 'anti_corruption_drive',
    reasoning: 'Audit customs houses.',
    edictTitle: 'Crown Audit',
  });
  assert.equal(exec.valid, true);
  assert.ok(exec.world.kingdoms[0].corruption < world.kingdoms[0].corruption);
  assert.ok(buildEconomicPromptBrief(exec.world.kingdoms[0]));
});

test('7. Legacy save v2 migrates cleanly to saveVersion 3 preserving treasury and existing state without inventing wealth', () => {
  const world = generateWorld(BASE_CONFIG);
  world.saveVersion = 2;
  const k0 = world.kingdoms[0];
  const savedTreasury = k0.treasury;
  const savedPop = k0.population;
  delete k0.economyV2;

  const migrated = migrateWorldState(world);
  assert.equal(migrated.saveVersion, 3);
  const mk0 = migrated.kingdoms[0];
  assert.ok(mk0.economyV2);
  assert.equal(mk0.treasury, savedTreasury, 'Migration must not alter existing treasury');
  assert.equal(mk0.population, savedPop, 'Migration must not alter population');
  assert.equal(mk0.economyV2!.lastAudit.allInvariantsValid, true);
});

test('8. Direct treasury transfers emit ledger records and never push treasury negative', () => {
  const world = generateWorld(BASE_CONFIG);
  const k = world.kingdoms[0];
  k.treasury = 120;
  const applied = applyTreasuryTransfer(k, {
    year: world.year,
    delta: -500,
    type: 'war_reparation',
    counterparty: 'Enemy Realm',
    explanation: 'Capped reparations test',
  });
  assert.equal(applied, -120);
  assert.equal(k.treasury, 0);
  assert.equal(k.economyV2!.recentLedger[0].type, 'war_reparation');
  assert.equal(k.economyV2!.recentLedger[0].amount, 120);
});

test('9. Multi-archetype 60-year stress test maintains double-entry accounting invariants, bounded arrays, and finite values', () => {
  let world = generateWorld({ ...BASE_CONFIG, seed: 'STRESS-60Y' });

  // Configure distinct stress scenarios across the 6 kingdoms
  const debtKingdom = world.kingdoms[1];
  debtKingdom.treasury = 0;
  debtKingdom.taxRate = 6;
  debtKingdom.economy!.publicDebt = Math.round(debtKingdom.economyV2!.gdp * 1.55); // pushes sovereign default
  debtKingdom.economyV2!.budget.welfareBudgetPct = 20;
  const corruptKingdom = world.kingdoms[2];
  corruptKingdom.corruption = 68;
  const industKingdom = world.kingdoms[3];
  industKingdom.techLevel = 7;
  industKingdom.infrastructure.factories = 3;
  industKingdom.urbanization = 55;
  const famineKingdom = world.kingdoms[4];
  famineKingdom.food = 0;

  for (let yr = 0; yr < 60; yr++) {
    world = stepSimulation(world);
    for (const k of world.kingdoms) {
      if (k.status === 'collapsed') continue;
      const ec = k.economyV2!;
      assert.equal(ec.lastAudit.hasNonFiniteValue, false, `Non-finite value in ${k.name} at year ${world.year}`);
      assert.equal(ec.lastAudit.negativeInventoryCount, 0, `Negative inventory in ${k.name} at year ${world.year}`);
      assert.ok(
        ec.lastAudit.businessProfitDelta <= 15,
        `Business profit delta too high (${ec.lastAudit.businessProfitDelta}) in ${k.name} year ${world.year}`
      );
      assert.ok(
        ec.lastAudit.householdBalanceDelta <= 15,
        `Household delta too high (${ec.lastAudit.householdBalanceDelta}) in ${k.name} year ${world.year}`
      );
      assert.ok(
        Math.abs(ec.lastAudit.govReconciliationDelta) <= 2,
        `Gov delta too high (${ec.lastAudit.govReconciliationDelta}) in ${k.name} year ${world.year}`
      );
      assert.ok(ec.recentLedger.length <= 60, 'Recent ledger must stay bounded at 60');
      assert.ok(ec.history.length <= 60, 'History must stay bounded at 60');
    }
  }

  // Verify default triggered on over-leveraged realm
  const dkAfter = world.kingdoms.find((k) => k.id === debtKingdom.id)!;
  assert.ok(dkAfter.economy!.defaultCount >= 1 || dkAfter.economyV2!.activeShocks.some((s) => s.kind === 'debt_crisis'));
  // Verify industrial realm advanced its economic stage
  const ikAfter = world.kingdoms.find((k) => k.id === industKingdom.id)!;
  assert.ok(ikAfter.economyV2!.stage === 'industrial_economy' || ikAfter.economyV2!.stage === 'advanced_financial');
  // Verify archived ledger totals rolled up cleanly
  assert.ok(world.kingdoms[0].economyV2!.archivedTotals.transactionsCount > 0);
});

test('10. Drought/famine shock reduces agricultural output and triggers shortage pricing in commodity markets', () => {
  const world = generateWorld(BASE_CONFIG);
  const k = world.kingdoms[0];
  const owned = world.territories.filter((t) => t.ownerId === k.id);
  const ec = ensureLivingEconomy(k, owned, world.year);
  const normalWorld = structuredClone(world);
  const famineWorld = structuredClone(world);

  stepLivingEconomy(
    normalWorld,
    normalWorld.kingdoms[0],
    normalWorld.territories.filter((t) => t.ownerId === k.id),
    new SeededRNG('A'),
    { famine: false, exportResourceIncome: 100, institutionalEfficiency: 70, civilWarTaxPenalty: 1, activeTradePartners: 2, armyUpkeep: 100, diseaseMortalityRate: 0 },
    () => {}
  );
  stepLivingEconomy(
    famineWorld,
    famineWorld.kingdoms[0],
    famineWorld.territories.filter((t) => t.ownerId === k.id),
    new SeededRNG('A'),
    { famine: true, exportResourceIncome: 100, institutionalEfficiency: 70, civilWarTaxPenalty: 1, activeTradePartners: 2, armyUpkeep: 100, diseaseMortalityRate: 0 },
    () => {}
  );

  assert.ok(
    famineWorld.kingdoms[0].economyV2!.valueAddedBySector.agriculture <
      normalWorld.kingdoms[0].economyV2!.valueAddedBySector.agriculture
  );
  assert.ok(
    famineWorld.kingdoms[0].economyV2!.commodities.food.price >
      normalWorld.kingdoms[0].economyV2!.commodities.food.price
  );
  assert.ok(ec.stage.length > 0);
});
