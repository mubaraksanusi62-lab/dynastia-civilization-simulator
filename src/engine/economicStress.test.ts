import assert from 'node:assert/strict';
import test from 'node:test';
import { mintOrIssueCurrency, stepLivingEconomy } from './livingEconomy';
import { SeededRNG } from './rng';
import { getKingdomTerritories, stepSimulation } from './simulation';
import { WorldConfig, WorldState } from './types';
import { generateWorld } from './worldGen';

const STRESS_CONFIG: WorldConfig = {
  name: 'StressTestRealm',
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

function sumVA(va: {
  agriculture: number;
  mining: number;
  manufacturing: number;
  construction: number;
  energy: number;
  services: number;
}): number {
  return va.agriculture + va.mining + va.manufacturing + va.construction + va.energy + va.services;
}

function assertAllAccountingClean(world: WorldState, contextLabel: string) {
  for (const k of world.kingdoms) {
    if (k.status === 'collapsed' || !k.economyV2) continue;
    const ec = k.economyV2;
    const a = ec.lastAudit;
    assert.equal(a.hasNonFiniteValue, false, `[${contextLabel}] Non-finite value in ${k.name} Y${world.year}`);
    assert.equal(a.negativeInventoryCount, 0, `[${contextLabel}] Negative inventory in ${k.name} Y${world.year}`);
    assert.ok(k.treasury >= 0, `[${contextLabel}] Negative treasury in ${k.name} Y${world.year}`);
    assert.ok(k.food >= 0, `[${contextLabel}] Negative food in ${k.name} Y${world.year}`);
    assert.equal(a.businessProfitDelta, 0, `[${contextLabel}] Business profit delta ${a.businessProfitDelta} in ${k.name} Y${world.year}`);
    assert.equal(a.householdBalanceDelta, 0, `[${contextLabel}] Household balance delta ${a.householdBalanceDelta} in ${k.name} Y${world.year}`);
    assert.ok(Math.abs(a.govReconciliationDelta) <= 2, `[${contextLabel}] Gov cash delta ${a.govReconciliationDelta} in ${k.name} Y${world.year}`);
    assert.equal(ec.realGdp, sumVA(ec.valueAddedBySector), `[${contextLabel}] VA sum != realGdp in ${k.name} Y${world.year}`);
  }
}

test('Phase 1.1: Initial GDP reconciles with sector value-added sum and Year-1 continuity avoids fake jump or deflation spike', () => {
  const world = generateWorld(STRESS_CONFIG);
  const y0Snapshots = world.kingdoms.map((k) => ({
    id: k.id,
    name: k.name,
    gdp: k.economyV2!.gdp,
    realGdp: k.economyV2!.realGdp,
    vaSum: sumVA(k.economyV2!.valueAddedBySector),
    unemp: k.economyV2!.labor.unemploymentRate,
    inf: k.economyV2!.currency.inflationRate,
  }));

  for (const s of y0Snapshots) {
    assert.equal(s.realGdp, s.vaSum, `${s.name} initial realGdp must equal sum of valueAddedBySector`);
    assert.equal(s.gdp, s.realGdp, `${s.name} initial nominal GDP must equal realGdp at CPI=100`);
  }

  const y1 = stepSimulation(world);
  assertAllAccountingClean(y1, 'Phase1-Y1');

  for (const s of y0Snapshots) {
    const k1 = y1.kingdoms.find((k) => k.id === s.id)!;
    const ec1 = k1.economyV2!;
    const jumpPct = ((ec1.realGdp - s.realGdp) / s.realGdp) * 100;
    assert.ok(Math.abs(jumpPct) < 15, `${s.name} Year-1 real GDP jump too large: ${jumpPct.toFixed(1)}%`);
    assert.ok(ec1.currency.inflationRate > -2.5, `${s.name} Year-1 spurious deflation dip: ${ec1.currency.inflationRate}%`);
    console.log(
      `  [Y0->Y1] ${s.name}: realGdp ${s.realGdp} -> ${ec1.realGdp} (${jumpPct.toFixed(1)}%), inf ${s.inf}% -> ${ec1.currency.inflationRate}%, unemp ${s.unemp}% -> ${ec1.labor.unemploymentRate}%`
    );
  }
});

test('Phase 1.2: Inflation lifts nominal GDP without creating artificial real GDP growth; declining output lowers real GDP', () => {
  const world = generateWorld(STRESS_CONFIG);
  const k = world.kingdoms[0];
  const owned = getKingdomTerritories(world, k.id);
  const rng = new SeededRNG('PHASE1-INFL-TEST');
  const noopChronicle = () => {};

  // Step 1 baseline year
  stepLivingEconomy(world, k, owned, rng, {
    famine: false, exportResourceIncome: 120, institutionalEfficiency: 65,
    civilWarTaxPenalty: 1.0, activeTradePartners: 2, armyUpkeep: 180, diseaseMortalityRate: 0,
  }, noopChronicle);

  const baseReal = k.economyV2!.realGdp;
  const baseNominal = k.economyV2!.gdp;

  // Switch to fiat and issue excessive money -> drives inflation & nominal GDP above real GDP
  k.economyV2!.currency.regime = 'fiat';
  k.economyV2!.banking.centralBankEstablished = true;
  mintOrIssueCurrency(world, k, Math.round(k.economyV2!.gdp * 0.65));

  stepLivingEconomy(world, k, owned, rng, {
    famine: false, exportResourceIncome: 120, institutionalEfficiency: 65,
    civilWarTaxPenalty: 1.0, activeTradePartners: 2, armyUpkeep: 180, diseaseMortalityRate: 0,
  }, noopChronicle);

  const afterInfl = k.economyV2!;
  assert.ok(afterInfl.gdp > afterInfl.realGdp, `Nominal GDP (${afterInfl.gdp}) should exceed real GDP (${afterInfl.realGdp}) under inflation`);
  assert.ok(afterInfl.currency.cpi! > 100, `CPI (${afterInfl.currency.cpi}) should rise above 100 after fiat surge`);
  assert.ok(afterInfl.gdp - baseNominal > afterInfl.realGdp - baseReal, 'Inflation must expand nominal GDP faster than real GDP');

  // Now simulate declining output (famine + strike + civil war tax disruption)
  const preDeclineReal = afterInfl.realGdp;
  stepLivingEconomy(world, k, owned, rng, {
    famine: true, exportResourceIncome: 20, institutionalEfficiency: 40,
    civilWarTaxPenalty: 0.72, activeTradePartners: 0, armyUpkeep: 200, diseaseMortalityRate: 0.02,
  }, noopChronicle);
  assert.ok(k.economyV2!.realGdp < preDeclineReal, `Declining production must reduce real GDP (${k.economyV2!.realGdp} < ${preDeclineReal})`);
  assert.ok(k.economyV2!.gdpGrowthPct < 0, `GDP growth rate must be negative (${k.economyV2!.gdpGrowthPct}%)`);
});

test('Phase 9 Scenario A: 100-year Responsible Government (balanced budgets, sustainable growth, clean accounting)', () => {
  let world = generateWorld(STRESS_CONFIG);
  const targetId = world.kingdoms[0].id;
  const startRealGdp = world.kingdoms[0].economyV2!.realGdp;
  let maxDebtRatio = 0;

  for (let y = 1; y <= 100; y++) {
    const k = world.kingdoms.find((km) => km.id === targetId);
    if (k && k.status !== 'collapsed' && k.economyV2) {
      k.taxRate = 16;
      k.corruption = Math.min(k.corruption, 18);
      k.economyV2.budget.businessTaxRatePct = 14;
      k.economyV2.budget.welfareBudgetPct = 6;
      k.economyV2.budget.antiCorruptionBudgetPct = 5;
      k.economyV2.budget.educationBudgetPct = 12;
      if (k.food < k.foodDemand * 1.1) k.food = Math.round(k.foodDemand * 1.25);
    }
    world = stepSimulation(world);
    const kAfter = world.kingdoms.find((km) => km.id === targetId);
    if (kAfter?.economyV2) maxDebtRatio = Math.max(maxDebtRatio, kAfter.economyV2.budget.debtToGdpPct);
  }

  assertAllAccountingClean(world, 'ScenarioA-100y');
  const endK = world.kingdoms.find((km) => km.id === targetId)!;
  const ec = endK.economyV2!;
  console.log(
    `  [Scenario A - 100y Responsible] ${endK.name}: realGdp ${startRealGdp} -> ${ec.realGdp}, nominal=${ec.gdp}, treas=${endK.treasury}, debt/GDP=${ec.budget.debtToGdpPct}% (max ${maxDebtRatio}%), inf=${ec.currency.inflationRate}%, unemp=${ec.labor.unemploymentRate}%, pov=${ec.povertyRatePct}%, stab=${endK.stability}, morale=${endK.military.morale}`
  );
  assert.ok(endK.treasury >= 0);
  assert.ok(ec.lastAudit.allInvariantsValid, `Scenario A invariants failed: ${ec.lastAudit.warnings.join('; ')}`);
  assert.ok(ec.realGdp >= startRealGdp * 0.9, 'Responsible governance should sustain or grow real GDP over 100 years');
});

test('Phase 9 Scenario B: 100-year Reckless Government (high borrowing, military overspending, arrears, decay)', () => {
  let world = generateWorld(STRESS_CONFIG);
  const k = world.kingdoms[0];
  const owned = getKingdomTerritories(world, k.id);
  const rng = new SeededRNG('SCENARIO-B-RECKLESS');
  const noop = () => {};

  k.treasury = 120;
  k.taxRate = 6; // Poor tax collection
  k.corruption = 68;
  k.economyV2!.budget.businessTaxRatePct = 5;
  k.economyV2!.budget.salesTaxRatePct = 0;
  k.economyV2!.budget.propertyTaxRatePct = 0;
  k.economyV2!.budget.tariffRatePct = 0;
  k.economyV2!.budget.antiCorruptionBudgetPct = 0;
  k.economyV2!.budget.welfareBudgetPct = 22;
  k.economyV2!.budget.subsidyBudgetPct = 14;
  k.economyV2!.currency.regime = 'fiat';
  k.economyV2!.banking.centralBankEstablished = true;
  k.economyV2!.banking.centralBankIndependence = 5;

  let peakDebtRatio = 0;
  let totalArrearsYears = 0;
  let defaultOccurred = false;
  let minInfra = 100;
  let totalFailures = 0;

  for (let y = 1; y <= 100; y++) {
    world.year += 1;
    stepLivingEconomy(world, k, owned, rng, {
      famine: false, exportResourceIncome: 10, institutionalEfficiency: 32,
      civilWarTaxPenalty: 0.9, activeTradePartners: 1, armyUpkeep: 1450, diseaseMortalityRate: 0,
    }, noop);
    const ec = k.economyV2!;
    peakDebtRatio = Math.max(peakDebtRatio, ec.budget.debtToGdpPct);
    if (ec.budget.arrearsAccumulated > 0) totalArrearsYears++;
    if (k.economy?.inDefault || (k.economy?.defaultCount ?? 0) > 0) defaultOccurred = true;
    minInfra = Math.min(minInfra, ec.infrastructureConditionPct);
    totalFailures += ec.totalBusinessFailures ?? 0;
  }

  console.log(
    `  [Scenario B - 100y Reckless] ${k.name}: peakDebt/GDP=${peakDebtRatio}%, arrearsYears=${totalArrearsYears}, default=${defaultOccurred}, minInfra=${minInfra}%, bizFailures=${totalFailures}, endMorale=${k.military.morale}, endStab=${k.stability}, credit=${k.economy?.creditRating}`
  );
  assert.ok(peakDebtRatio > 50, `Expected high debt accumulation under reckless policy, got ${peakDebtRatio}%`);
  assert.ok(totalArrearsYears > 0 || defaultOccurred, 'Reckless government should hit treasury arrears or sovereign default');
  assert.ok(minInfra < 80, `Neglected fiscal crisis should degrade infrastructure (${minInfra}%)`);
  assert.equal(k.economyV2!.lastAudit.hasNonFiniteValue, false);
});

test('Phase 9 Scenario C: 100-year Severe Economic Shock (prolonged drought, energy shortage, trade disruption)', () => {
  let world = generateWorld(STRESS_CONFIG);
  const k = world.kingdoms[0];
  const owned = getKingdomTerritories(world, k.id);
  const rng = new SeededRNG('SCENARIO-C-SHOCK');
  const noop = () => {};

  const baselineReal = k.economyV2!.realGdp;
  const baselineFoodPrice = k.economyV2!.commodities.food.price;
  let shockPeakFoodPrice = baselineFoodPrice;
  let shockPeakPoverty = k.economyV2!.povertyRatePct;
  let shockPeakUnemp = k.economyV2!.labor.unemploymentRate;
  let shockMinReal = baselineReal;

  for (let y = 1; y <= 100; y++) {
    world.year += 1;
    const inShock = y >= 10 && y <= 22;
    if (inShock) {
      k.stockpiles!.timber = 2;
      k.stockpiles!.coal = 2;
      k.resources.coal = 2;
      k.resources.timber = 2;
    }
    stepLivingEconomy(world, k, owned, rng, {
      famine: inShock,
      exportResourceIncome: inShock ? 5 : 140,
      institutionalEfficiency: inShock ? 42 : 64,
      civilWarTaxPenalty: inShock ? 0.85 : 1.0,
      activeTradePartners: inShock ? 0 : 3,
      armyUpkeep: 200,
      diseaseMortalityRate: inShock ? 0.01 : 0,
    }, noop);
    const ec = k.economyV2!;
    if (inShock) {
      shockPeakFoodPrice = Math.max(shockPeakFoodPrice, ec.commodities.food.price);
      shockPeakPoverty = Math.max(shockPeakPoverty, ec.povertyRatePct);
      shockPeakUnemp = Math.max(shockPeakUnemp, ec.labor.unemploymentRate);
      shockMinReal = Math.min(shockMinReal, ec.realGdp);
    }
  }

  console.log(
    `  [Scenario C - 100y Shock] ${k.name}: foodPrice ${baselineFoodPrice} -> ${shockPeakFoodPrice}, minRealGdp=${shockMinReal} (base ${baselineReal}), peakPov=${shockPeakPoverty}%, peakUnemp=${shockPeakUnemp}%, postShockReal=${k.economyV2!.realGdp}`
  );
  assert.ok(shockPeakFoodPrice > baselineFoodPrice, 'Drought must raise food prices');
  assert.ok(shockMinReal < baselineReal * 0.85, 'Severe shock must contract real GDP materially');
  assert.ok(shockPeakUnemp > 12, 'Shock must elevate unemployment');
  assert.equal(k.economyV2!.lastAudit.hasNonFiniteValue, false);
});

test('Phase 9 Scenario D: 100-year Banking Crisis (defaults, NPL surge, capital erosion, bank failure & depositor loss)', () => {
  let world = generateWorld(STRESS_CONFIG);
  const k = world.kingdoms[0];
  const owned = getKingdomTerritories(world, k.id);
  const rng = new SeededRNG('SCENARIO-D-BANKING');
  const noop = () => {};

  const ec = k.economyV2!;
  ec.banking.depositInsuranceActive = false;
  ec.banking.loansOutstanding = 8000;
  ec.banking.nonPerformingLoans = 1800; // Seed stressed loan book
  ec.banking.bankCapital = 320;
  ec.banking.commercialBanksCount = 4;
  ec.currency.confidenceIndex = 34;

  let peakNpl = 0;
  let bankFailures = 0;
  let sawCreditCrunch = false;
  let sawDepositLossTx = false;

  for (let y = 1; y <= 100; y++) {
    world.year += 1;
    // Apply distress during first decade
    const stressed = y <= 12;
    if (stressed) {
      k.economyV2!.budget.businessTaxRatePct = 36;
      k.economyV2!.infrastructureConditionPct = 42;
      k.economyV2!.banking.nonPerformingLoans = Math.max(k.economyV2!.banking.nonPerformingLoans ?? 0, 1400);
    } else {
      k.economyV2!.budget.businessTaxRatePct = 14;
    }
    stepLivingEconomy(world, k, owned, rng, {
      famine: stressed && y <= 5,
      exportResourceIncome: stressed ? 30 : 120,
      institutionalEfficiency: stressed ? 45 : 66,
      civilWarTaxPenalty: 1.0,
      activeTradePartners: stressed ? 1 : 3,
      armyUpkeep: 200,
      diseaseMortalityRate: 0,
    }, noop);
    const bk = k.economyV2!.banking;
    peakNpl = Math.max(peakNpl, bk.badLoanPct);
    bankFailures += bk.bankFailuresThisYear;
    if (bk.creditCrunchActive) sawCreditCrunch = true;
    if (k.economyV2!.recentLedger.some((t) => t.type === 'deposit_loss')) sawDepositLossTx = true;
  }

  console.log(
    `  [Scenario D - 100y Banking] ${k.name}: peakNPL=${peakNpl}%, bankFailures=${bankFailures}, creditCrunch=${sawCreditCrunch}, depositLossTx=${sawDepositLossTx}, endCap=${k.economyV2!.banking.bankCapital}`
  );
  assert.ok(peakNpl >= 14, `Expected NPL spike >= 14%, got ${peakNpl}%`);
  assert.equal(sawCreditCrunch, true, 'Banking distress must trigger credit crunch');
  assert.ok(bankFailures > 0, 'Severe bank stress must cause bank failure(s)');
  assert.equal(sawDepositLossTx, true, 'Uninsured bank failure must record deposit_loss ledger entry');
});

test('Phase 9 Scenario E: Recovery after severe recession is gradual and achievable via disciplined policy', () => {
  let world = generateWorld(STRESS_CONFIG);
  const k = world.kingdoms[0];
  const owned = getKingdomTerritories(world, k.id);
  const rng = new SeededRNG('SCENARIO-E-RECOVERY');
  const noop = () => {};

  // Phase 1: 10 years of severe shock
  for (let y = 1; y <= 10; y++) {
    world.year += 1;
    k.taxRate = 28;
    k.economyV2!.budget.businessTaxRatePct = 34;
    stepLivingEconomy(world, k, owned, rng, {
      famine: true, exportResourceIncome: 10, institutionalEfficiency: 38,
      civilWarTaxPenalty: 0.78, activeTradePartners: 0, armyUpkeep: 420, diseaseMortalityRate: 0.01,
    }, noop);
  }
  const troughRealGdp = k.economyV2!.realGdp;
  const troughUnemp = k.economyV2!.labor.unemploymentRate;
  const troughInfra = k.economyV2!.infrastructureConditionPct;

  // Phase 2: 35 years of disciplined recovery policy
  for (let y = 11; y <= 45; y++) {
    world.year += 1;
    k.taxRate = 15;
    k.corruption = Math.max(10, k.corruption - 1);
    k.economyV2!.budget.businessTaxRatePct = 13;
    k.economyV2!.budget.antiCorruptionBudgetPct = 6;
    k.economyV2!.budget.welfareBudgetPct = 7;
    k.economyV2!.currency.crisisActive = false;
    stepLivingEconomy(world, k, owned, rng, {
      famine: false, exportResourceIncome: 160, institutionalEfficiency: 72,
      civilWarTaxPenalty: 1.0, activeTradePartners: 4, armyUpkeep: 150, diseaseMortalityRate: 0,
    }, noop);
  }

  const recovered = k.economyV2!;
  console.log(
    `  [Scenario E - Recovery] realGdp ${troughRealGdp} -> ${recovered.realGdp}, unemp ${troughUnemp}% -> ${recovered.labor.unemploymentRate}%, infra ${troughInfra}% -> ${recovered.infrastructureConditionPct}%`
  );
  assert.ok(recovered.realGdp > troughRealGdp * 1.25, 'Disciplined policy must restore real GDP above trough');
  assert.ok(recovered.labor.unemploymentRate < troughUnemp, 'Unemployment must fall during sustained recovery');
  assert.ok(recovered.infrastructureConditionPct >= troughInfra, 'Infrastructure must stabilize/recover with surpluses');
});

test('Phase 9 Scenario F: Ironhold Covenant 100-year full-world simulation maintains clean accounting', () => {
  let world = generateWorld(STRESS_CONFIG);
  const ironhold = world.kingdoms.find((k) => k.name.includes('Ironhold')) ?? world.kingdoms[1];
  const ironId = ironhold.id;
  const startGdp = ironhold.economyV2!.realGdp;
  const startPop = ironhold.population;
  let maxGovD = 0;
  let maxBizD = 0;
  let maxHhD = 0;
  let totalFailures = 0;

  for (let y = 1; y <= 100; y++) {
    world = stepSimulation(world);
    const ik = world.kingdoms.find((k) => k.id === ironId);
    if (!ik || ik.status === 'collapsed' || !ik.economyV2) continue;
    const a = ik.economyV2.lastAudit;
    maxGovD = Math.max(maxGovD, Math.abs(a.govReconciliationDelta));
    maxBizD = Math.max(maxBizD, Math.abs(a.businessProfitDelta));
    maxHhD = Math.max(maxHhD, Math.abs(a.householdBalanceDelta));
    totalFailures += ik.economyV2.totalBusinessFailures ?? 0;
  }

  assertAllAccountingClean(world, 'Ironhold-100y');
  const endIron = world.kingdoms.find((k) => k.id === ironId)!;
  const ec = endIron.economyV2!;
  console.log(
    `  [Scenario F - Ironhold 100y] status=${endIron.status}, pop ${startPop} -> ${endIron.population}, realGdp ${startGdp} -> ${ec.realGdp}, nominal=${ec.gdp}, inf=${ec.currency.inflationRate}%, unemp=${ec.labor.unemploymentRate}%, wage=${ec.labor.averageWage}, debt/GDP=${ec.budget.debtToGdpPct}%, bizFailures=${totalFailures}, maxDeltas=[gov:${maxGovD},biz:${maxBizD},hh:${maxHhD}]`
  );
  assert.ok(maxGovD <= 2);
  assert.equal(maxBizD, 0);
  assert.equal(maxHhD, 0);
});
