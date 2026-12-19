import { applyTreasuryTransfer } from './accounting';
import { recordDemographicMemory } from './memory';
import { SeededRNG } from './rng';
import {
  AgeCohortId,
  ChronicleEvent,
  DemographicCohortState,
  DemographicHistoryPoint,
  DemographicPolicyFocus,
  DemographicState,
  Kingdom,
  MigrationFlowBreakdown,
  MigrationHistoryEntry,
  Territory,
  WorldState,
} from './types';

export const COHORT_ORDER: AgeCohortId[] = [
  'infants',
  'children',
  'young_adults',
  'adults',
  'mature_adults',
  'elderly',
];

export const COHORT_META: Record<AgeCohortId, { label: string; ageRange: string; spanYears: number; participation: number }> = {
  infants: { label: 'Infants', ageRange: '0–4', spanYears: 5, participation: 0 },
  children: { label: 'Children', ageRange: '5–14', spanYears: 10, participation: 0.02 },
  young_adults: { label: 'Young Adults', ageRange: '15–24', spanYears: 10, participation: 0.68 },
  adults: { label: 'Adults', ageRange: '25–44', spanYears: 20, participation: 0.86 },
  mature_adults: { label: 'Mature Adults', ageRange: '45–64', spanYears: 20, participation: 0.72 },
  elderly: { label: 'Elderly', ageRange: '65+', spanYears: 14, participation: 0.12 },
};

const MAX_DEMO_HISTORY = 60;
const MAX_MIGRATION_HISTORY = 24;
const EVENT_COOLDOWN_YEARS = 18;
const MIN_KINGDOM_POP = 12_000;
const MIN_PROVINCE_POP = 2_000;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function round(v: number, decimals = 0): number {
  if (!Number.isFinite(v)) return 0;
  const f = Math.pow(10, decimals);
  return Math.round(v * f) / f;
}

function emptyMigration(): MigrationFlowBreakdown {
  return {
    internalMoved: 0,
    voluntaryIn: 0,
    voluntaryOut: 0,
    refugeesIn: 0,
    refugeesOut: 0,
    displacedCount: 0,
    returnedCount: 0,
    netMigration: 0,
  };
}

/**
 * Computes age-pyramid target shares based on development/medical stage and government/culture.
 * Pre-industrial societies skew young; advanced low-fertility societies skew older.
 */
function initialCohortShares(k: Kingdom): Record<AgeCohortId, number> {
  const med = k.health?.medicalStageIndex ?? Math.max(1, k.techLevel);
  const dev = clamp((k.techLevel * 8 + med * 4 + k.urbanization * 0.45) / 100, 0.12, 1.0);
  const raw: Record<AgeCohortId, number> = {
    infants: 0.135 - dev * 0.068,
    children: 0.225 - dev * 0.095,
    young_adults: 0.19 - dev * 0.045,
    adults: 0.255 + dev * 0.02,
    mature_adults: 0.145 + dev * 0.09,
    elderly: 0.05 + dev * 0.098,
  };
  const sum = COHORT_ORDER.reduce((s, id) => s + Math.max(0.03, raw[id]), 0);
  return {
    infants: Math.max(0.03, raw.infants) / sum,
    children: Math.max(0.03, raw.children) / sum,
    young_adults: Math.max(0.03, raw.young_adults) / sum,
    adults: Math.max(0.03, raw.adults) / sum,
    mature_adults: Math.max(0.03, raw.mature_adults) / sum,
    elderly: Math.max(0.03, raw.elderly) / sum,
  };
}

function getCulturalFertilityBaseline(k: Kingdom): number {
  let norm = 1.0;
  if (k.government === 'Theocracy' || k.government === 'Tribal Confederation') norm += 0.1;
  if (k.government === 'City-State' || k.government === 'Oligarchy') norm -= 0.06;
  if (k.urbanization >= 55) norm -= 0.08;
  return round(clamp(norm, 0.78, 1.22), 2);
}

export function reconcileCohortsToTotal(d: DemographicState, targetTotal: number): void {
  const safeTarget = Math.max(0, Math.round(Number.isFinite(targetTotal) ? targetTotal : 0));
  let currentSum = 0;
  for (const id of COHORT_ORDER) {
    const c = d.cohorts[id];
    c.count = Math.max(0, Math.round(Number.isFinite(c.count) ? c.count : 0));
    currentSum += c.count;
  }

  let diff = safeTarget - currentSum;
  if (diff !== 0) {
    if (currentSum === 0 && safeTarget > 0) {
      d.cohorts.adults.count = safeTarget;
    } else if (diff > 0) {
      d.cohorts.adults.count += diff;
    } else {
      // Remove excess proportionally starting with largest working cohorts to avoid negative values
      let remaining = Math.abs(diff);
      const removalOrder: AgeCohortId[] = ['adults', 'mature_adults', 'young_adults', 'children', 'infants', 'elderly'];
      for (const id of removalOrder) {
        if (remaining <= 0) break;
        const take = Math.min(d.cohorts[id].count, remaining);
        d.cohorts[id].count -= take;
        remaining -= take;
      }
    }
  }

  const finalSum = COHORT_ORDER.reduce((s, id) => s + d.cohorts[id].count, 0);
  for (const id of COHORT_ORDER) {
    d.cohorts[id].sharePct = finalSum > 0 ? round((d.cohorts[id].count / finalSum) * 100, 1) : 0;
  }
}

export function syncProvinceDemographics(k: Kingdom, owned: Territory[], rescaleToKingdom = true): void {
  if (owned.length === 0) return;

  // Ensure valid non-negative integer province totals
  let provSum = 0;
  for (const t of owned) {
    t.population = Math.max(0, Math.round(Number.isFinite(t.population) ? t.population : 0));
    provSum += t.population;
  }

  if (rescaleToKingdom && k.population >= 0) {
    const target = Math.max(0, Math.round(k.population));
    if (provSum === 0 && target > 0) {
      const share = Math.floor(target / owned.length);
      for (let i = 0; i < owned.length; i++) {
        owned[i].population = share + (i === 0 ? target - share * owned.length : 0);
      }
      provSum = target;
    } else if (provSum !== target) {
      const scale = target / Math.max(1, provSum);
      let assigned = 0;
      for (let i = 0; i < owned.length; i++) {
        const next = Math.max(0, Math.round(owned[i].population * scale));
        owned[i].population = next;
        assigned += next;
      }
      const rem = target - assigned;
      const cap = owned.find((t) => t.id === k.capitalTerritoryId) ?? owned[0];
      cap.population = Math.max(0, cap.population + rem);
    }
  }

  // Reconcile urban/rural split per province to sum cleanly to k.urbanization
  const targetUrbanPct = clamp(k.urbanization, 5, 85) / 100;
  const totalPop = owned.reduce((s, t) => s + t.population, 0);
  const devWeightSum = owned.reduce(
    (s, t) => s + t.population * (0.6 + t.development * 0.14 + (t.isCapital ? 0.55 : 0) + (t.isCoastal ? 0.18 : 0)),
    0
  );

  let urbanSum = 0;
  for (const t of owned) {
    const w = 0.6 + t.development * 0.14 + (t.isCapital ? 0.55 : 0) + (t.isCoastal ? 0.18 : 0);
    const localShare = devWeightSum > 0 ? clamp((targetUrbanPct * totalPop * w) / devWeightSum, 0.04, 0.88) : targetUrbanPct;
    const urban = Math.max(0, Math.min(t.population, Math.round(t.population * localShare)));
    t.urbanPopulation = urban;
    t.ruralPopulation = t.population - urban;
    if (typeof t.displacedPopulation !== 'number' || !Number.isFinite(t.displacedPopulation)) {
      t.displacedPopulation = 0;
    }
    t.displacedPopulation = Math.max(0, Math.min(t.population, Math.round(t.displacedPopulation)));
    urbanSum += urban;
  }

  if (k.demographics) {
    k.demographics.urbanPopulation = urbanSum;
    k.demographics.ruralPopulation = Math.max(0, totalPop - urbanSum);
  }
}

export function refreshDerivedDemographicMetrics(k: Kingdom, owned: Territory[]): void {
  const d = k.demographics;
  if (!d) return;

  reconcileCohortsToTotal(d, k.population);

  const inf = d.cohorts.infants.count;
  const chl = d.cohorts.children.count;
  const ya = d.cohorts.young_adults.count;
  const ad = d.cohorts.adults.count;
  const mat = d.cohorts.mature_adults.count;
  const eld = d.cohorts.elderly.count;

  const total = Math.max(1, inf + chl + ya + ad + mat + eld);
  d.workingAgePop = ya + ad + mat;
  d.reproductiveAgePop = Math.round((ya * 0.82 + ad * 0.78) * 0.5); // women of childbearing age (~15-44)

  const eduFactor = clamp((k.society?.educationIndex ?? 30) / 100, 0, 1);
  const rawLabor =
    ya * (COHORT_META.young_adults.participation - eduFactor * 0.14) +
    ad * (COHORT_META.adults.participation + 0.02) +
    mat * (COHORT_META.mature_adults.participation - eduFactor * 0.04) +
    eld * (COHORT_META.elderly.participation - eduFactor * 0.03) +
    chl * COHORT_META.children.participation * (1 - eduFactor * 0.8);

  d.laborForceCount = Math.max(2000, Math.round(rawLabor));
  d.laborForceParticipationPct = round(clamp((d.laborForceCount / Math.max(1, d.workingAgePop)) * 100, 35, 92), 1);
  d.dependencyRatioPct = round(clamp(((inf + chl + eld) / Math.max(1, d.workingAgePop)) * 100, 20, 160), 1);
  d.youthSharePct = round(((inf + chl + ya) / total) * 100, 1);
  d.elderlySharePct = round((eld / total) * 100, 1);

  const hhSize = clamp(5.2 - (k.urbanization / 100) * 1.4 - (k.techLevel >= 6 ? 0.5 : 0) - d.elderlySharePct * 0.03, 2.3, 5.6);
  d.estimatedHouseholds = Math.max(1500, Math.round((ya * 0.35 + ad + mat + eld * 0.75) / Math.max(1.5, hhSize * 0.55)));

  const provSum = owned.reduce((s, t) => s + t.population, 0);
  const cohortSum = COHORT_ORDER.reduce((s, id) => s + d.cohorts[id].count, 0);
  d.lastAudit = {
    cohortSum,
    provinceSum: provSum,
    kingdomTotal: k.population,
    cohortDelta: cohortSum - k.population,
    provinceDelta: provSum - k.population,
    valid: cohortSum === k.population && (owned.length === 0 || provSum === k.population) && k.population >= 0,
  };
}

function computeLifeExpectancyFromRates(
  medIdx: number,
  sanitation: number,
  nutrition: number,
  infantMortPer1000: number,
  diseaseMortRate: number,
  overcrowding: number,
  famine: boolean,
  warActive: boolean
): number {
  const base =
    29 +
    medIdx * 3.1 +
    sanitation * 0.14 +
    nutrition * 0.12 -
    infantMortPer1000 * 0.055 -
    overcrowding * 0.06 -
    diseaseMortRate * 320 -
    (famine ? 7.5 : 0) -
    (warActive ? 2.8 : 0);
  return round(clamp(base, 22, 86), 1);
}

function computeInitialVitalRates(k: Kingdom) {
  const medIdx = k.health?.medicalStageIndex ?? Math.max(1, k.techLevel);
  const sanitation = k.health?.sanitation ?? clamp(22 + medIdx * 5 + k.infrastructure.hospitals * 10, 15, 95);
  const edu = k.society?.educationIndex ?? clamp(18 + k.techLevel * 6, 10, 95);
  const urban = clamp(k.urbanization, 5, 85);
  const tfr = round(
    clamp(5.3 - edu * 0.025 - urban * 0.022 - medIdx * 0.14, 1.35, 6.2),
    2
  );
  const infantMort = round(clamp(205 - medIdx * 13 - sanitation * 0.65, 6, 260), 1);
  const maternalMort = round(clamp(780 - medIdx * 52 - sanitation * 2.5, 18, 950), 0);
  const lifeExp = computeLifeExpectancyFromRates(medIdx, sanitation, 75, infantMort, 0, Math.round(urban * 0.35), false, false);
  return { tfr, infantMort, maternalMort, lifeExp, sanitation };
}

export function createInitialDemographics(k: Kingdom, owned: Territory[], startYear: number): DemographicState {
  const totalPop = Math.max(MIN_KINGDOM_POP, Math.round(k.population));
  k.population = totalPop;
  const shares = initialCohortShares(k);
  const cohorts = {} as Record<AgeCohortId, DemographicCohortState>;
  let sum = 0;
  for (const id of COHORT_ORDER) {
    const count = Math.round(totalPop * shares[id]);
    sum += count;
    cohorts[id] = {
      id,
      label: COHORT_META[id].label,
      ageRange: COHORT_META[id].ageRange,
      count,
      sharePct: round((count / totalPop) * 100, 1),
    };
  }
  cohorts.adults.count += totalPop - sum;

  const { tfr, infantMort, maternalMort, lifeExp, sanitation } = computeInitialVitalRates(k);
  const estBirthRate = round(clamp(tfr * 7.8, 8, 48), 1);
  const estDeathRate = round(clamp(1000 / Math.max(25, lifeExp) + (infantMort > 120 ? 3.5 : 0), 5, 42), 1);
  const births = Math.round((totalPop * estBirthRate) / 1000);
  const deaths = Math.round((totalPop * estDeathRate) / 1000);

  const state: DemographicState = {
    schemaVersion: 1,
    cohorts,
    birthsThisYear: births,
    deathsThisYear: deaths,
    birthRatePer1000: estBirthRate,
    deathRatePer1000: estDeathRate,
    totalFertilityRate: tfr,
    lifeExpectancyYears: lifeExp,
    infantMortalityPer1000: infantMort,
    maternalMortalityPer100k: maternalMort,
    naturalIncreaseThisYear: births - deaths,
    householdFormationRatePct: round(clamp(1.2 + shares.young_adults * 8 - 0.8, 0.2, 3.8), 2),
    estimatedHouseholds: Math.round(totalPop / 4.5),
    reproductiveAgePop: 0,
    workingAgePop: 0,
    laborForceCount: 0,
    laborForceParticipationPct: 72,
    dependencyRatioPct: 58,
    youthSharePct: 50,
    elderlySharePct: round(shares.elderly * 100, 1),
    nutritionIndex: 78,
    waterSanitationAccess: sanitation,
    healthcareAccess: k.health?.publicHealthCapacity ?? clamp(22 + k.infrastructure.hospitals * 14 + (k.techLevel * 5), 12, 95),
    housingPressureIndex: clamp(Math.round(k.urbanization * 0.45), 5, 90),
    educationDemandIndex: 52,
    healthcareDemandIndex: 44,
    pensionPressureIndex: round(shares.elderly * 180, 0),
    youthUnemploymentRisk: 18,
    serviceOverloadPct: 0,
    ruralPopulation: totalPop,
    urbanPopulation: 0,
    migration: emptyMigration(),
    refugeePopulation: 0,
    displacedPopulation: 0,
    recentInflowPressure: 0,
    migrationTensionPct: 0,
    warCasualtiesThisYear: 0,
    civilianWarDeathsThisYear: 0,
    disasterDeathsThisYear: 0,
    missingGenerationDrag: 0,
    postWarBabyBoomYears: 0,
    cumulativeBirths: births,
    cumulativeDeaths: deaths,
    cumulativeWarDeaths: 0,
    cumulativeDisasterDeaths: 0,
    cumulativeNetMigration: 0,
    famineStreakYears: 0,
    boomStreakYears: 0,
    lastMajorEventYearByKind: {},
    policies: {
      immigrationPolicy: k.government === 'Republic' || k.government === 'City-State' ? 'open' : 'balanced',
      familySupportLevel: 25,
      sanitationInitiative: clamp(20 + k.infrastructure.hospitals * 12, 10, 85),
      housingProgramLevel: 25,
      refugeeAidLevel: 30,
      culturalFertilityNorm: getCulturalFertilityBaseline(k),
      lastPolicyYear: startYear,
    },
    diagnosticSummary: `Balanced opening age pyramid (TFR ${tfr}, life expectancy ${lifeExp} yrs).`,
    history: [],
    migrationHistory: [],
    lastAudit: {
      cohortSum: totalPop,
      provinceSum: totalPop,
      kingdomTotal: totalPop,
      cohortDelta: 0,
      provinceDelta: 0,
      valid: true,
    },
  };

  k.demographics = state;
  syncProvinceDemographics(k, owned, true);
  refreshDerivedDemographicMetrics(k, owned);

  state.history.push({
    year: startYear,
    totalPop: k.population,
    growthPct: k.lastPopGrowthPct ?? 0,
    birthRate: state.birthRatePer1000,
    deathRate: state.deathRatePer1000,
    fertilityRate: state.totalFertilityRate,
    lifeExpectancy: state.lifeExpectancyYears,
    infantMortality: state.infantMortalityPer1000,
    urbanizationPct: k.urbanization,
    dependencyRatioPct: state.dependencyRatioPct,
    netMigration: 0,
    elderlySharePct: state.elderlySharePct,
  });

  return state;
}

export function ensureDemographics(k: Kingdom, owned: Territory[], year: number): DemographicState {
  if (!k.demographics || !k.demographics.cohorts || !k.demographics.cohorts.adults) {
    return createInitialDemographics(k, owned, year);
  }
  const d = k.demographics;
  if (!d.policies) {
    d.policies = {
      immigrationPolicy: 'balanced',
      familySupportLevel: 25,
      sanitationInitiative: 25,
      housingProgramLevel: 25,
      refugeeAidLevel: 30,
      culturalFertilityNorm: getCulturalFertilityBaseline(k),
      lastPolicyYear: year,
    };
  }
  if (!d.migration) d.migration = emptyMigration();
  if (!Array.isArray(d.history)) d.history = [];
  if (!Array.isArray(d.migrationHistory)) d.migrationHistory = [];
  if (!d.lastMajorEventYearByKind) d.lastMajorEventYearByKind = {};
  if (typeof d.missingGenerationDrag !== 'number') d.missingGenerationDrag = 0;
  if (typeof d.postWarBabyBoomYears !== 'number') d.postWarBabyBoomYears = 0;
  if (typeof d.refugeePopulation !== 'number') d.refugeePopulation = 0;
  if (typeof d.displacedPopulation !== 'number') d.displacedPopulation = 0;
  if (typeof d.recentInflowPressure !== 'number') d.recentInflowPressure = 0;
  if (typeof d.migrationTensionPct !== 'number') d.migrationTensionPct = 0;

  syncProvinceDemographics(k, owned, false);
  refreshDerivedDemographicMetrics(k, owned);
  return d;
}

function canRecordMajorEvent(d: DemographicState, kind: string, year: number, cooldown = EVENT_COOLDOWN_YEARS): boolean {
  const prev = d.lastMajorEventYearByKind[kind];
  if (typeof prev === 'number' && year - prev < cooldown) return false;
  d.lastMajorEventYearByKind[kind] = year;
  return true;
}

function pushMigrationLog(d: DemographicState, entry: MigrationHistoryEntry): void {
  d.migrationHistory.unshift(entry);
  if (d.migrationHistory.length > MAX_MIGRATION_HISTORY) {
    d.migrationHistory.length = MAX_MIGRATION_HISTORY;
  }
}

/**
 * Transfers an exact cohort-weighted population from src kingdom/province to dst kingdom/province.
 * Strictly conserves total world population (zero creation or destruction).
 */
export function transferPopulationBetweenKingdoms(params: {
  src: Kingdom;
  dst: Kingdom;
  amount: number;
  srcOwned: Territory[];
  dstOwned: Territory[];
  srcProv?: Territory;
  dstProv?: Territory;
  kind: 'voluntary' | 'refugee' | 'annexation' | 'secession' | 'return';
  year: number;
  reason?: string;
  preferWorkingAge?: boolean;
}): number {
  const { src, dst, srcOwned, dstOwned, srcProv, dstProv, kind, year, reason, preferWorkingAge } = params;
  const minKeep = kind === 'annexation' || kind === 'secession' ? 0 : MIN_KINGDOM_POP;
  const available = Math.max(0, src.population - minKeep);
  const actual = Math.max(0, Math.min(available, Math.round(params.amount)));
  if (actual <= 0) return 0;

  const sDemo = ensureDemographics(src, srcOwned, year);
  const dDemo = ensureDemographics(dst, dstOwned, year);

  // Cohort weighting: voluntary migrants skew working-age; refugees mirror family structure
  const weights: Record<AgeCohortId, number> = {
    infants: sDemo.cohorts.infants.count * (preferWorkingAge ? 0.55 : 1.0),
    children: sDemo.cohorts.children.count * (preferWorkingAge ? 0.65 : 1.0),
    young_adults: sDemo.cohorts.young_adults.count * (preferWorkingAge ? 1.55 : 1.0),
    adults: sDemo.cohorts.adults.count * (preferWorkingAge ? 1.45 : 1.0),
    mature_adults: sDemo.cohorts.mature_adults.count * (preferWorkingAge ? 0.85 : 1.0),
    elderly: sDemo.cohorts.elderly.count * (preferWorkingAge ? 0.35 : 0.9),
  };
  const weightSum = COHORT_ORDER.reduce((s, id) => s + weights[id], 0);
  let movedSum = 0;

  if (weightSum > 0) {
    for (const id of COHORT_ORDER) {
      const share = Math.round((actual * weights[id]) / weightSum);
      const take = Math.min(sDemo.cohorts[id].count, share);
      sDemo.cohorts[id].count -= take;
      dDemo.cohorts[id].count += take;
      movedSum += take;
    }
  }

  // Reconcile any rounding remainder strictly from available cohorts
  let rem = actual - movedSum;
  if (rem > 0) {
    for (const id of ['adults', 'young_adults', 'mature_adults', 'children', 'infants', 'elderly'] as AgeCohortId[]) {
      if (rem <= 0) break;
      const take = Math.min(sDemo.cohorts[id].count, rem);
      sDemo.cohorts[id].count -= take;
      dDemo.cohorts[id].count += take;
      movedSum += take;
      rem -= take;
    }
  }

  src.population = Math.max(0, src.population - movedSum);
  dst.population = Math.max(0, dst.population + movedSum);

  // Move province headcount directly when specified (skip if province ownership already changed externally)
  if (srcProv && dstProv && srcProv.id !== dstProv.id) {
    const provTake = Math.min(srcProv.population, movedSum);
    srcProv.population = Math.max(0, srcProv.population - provTake);
    dstProv.population = Math.max(0, dstProv.population + provTake);
  }

  if (kind === 'voluntary') {
    sDemo.migration.voluntaryOut += movedSum;
    dDemo.migration.voluntaryIn += movedSum;
    sDemo.migration.netMigration -= movedSum;
    dDemo.migration.netMigration += movedSum;
    sDemo.cumulativeNetMigration -= movedSum;
    dDemo.cumulativeNetMigration += movedSum;
    dDemo.recentInflowPressure = clamp(dDemo.recentInflowPressure + (movedSum / Math.max(1, dst.population)) * 420, 0, 100);
  } else if (kind === 'refugee') {
    sDemo.migration.refugeesOut += movedSum;
    dDemo.migration.refugeesIn += movedSum;
    sDemo.migration.netMigration -= movedSum;
    dDemo.migration.netMigration += movedSum;
    sDemo.cumulativeNetMigration -= movedSum;
    dDemo.cumulativeNetMigration += movedSum;
    dDemo.refugeePopulation += movedSum;
    dDemo.recentInflowPressure = clamp(dDemo.recentInflowPressure + (movedSum / Math.max(1, dst.population)) * 620, 0, 100);
    if (dDemo.policies.immigrationPolicy === 'restricted') {
      dDemo.migrationTensionPct = clamp(dDemo.migrationTensionPct + (movedSum / Math.max(1, dst.population)) * 700, 0, 100);
    }
  } else if (kind === 'return') {
    sDemo.migration.returnedCount += movedSum;
    dDemo.migration.returnedCount += movedSum;
    sDemo.migration.netMigration -= movedSum;
    dDemo.migration.netMigration += movedSum;
    sDemo.refugeePopulation = Math.max(0, sDemo.refugeePopulation - movedSum);
    sDemo.cumulativeNetMigration -= movedSum;
    dDemo.cumulativeNetMigration += movedSum;
  }

  if ((kind === 'voluntary' || kind === 'refugee' || kind === 'return') && movedSum >= 400) {
    const label = reason ?? (kind === 'refugee' ? 'Fleeing conflict or famine' : kind === 'return' ? 'Returning home after crisis' : 'Seeking better wages & security');
    pushMigrationLog(sDemo, { year, kind, direction: 'out', count: movedSum, counterpartName: dst.name, reason: label });
    pushMigrationLog(dDemo, { year, kind, direction: 'in', count: movedSum, counterpartName: src.name, reason: label });
  }

  syncProvinceDemographics(src, srcOwned, false);
  syncProvinceDemographics(dst, dstOwned, false);
  refreshDerivedDemographicMetrics(src, srcOwned);
  refreshDerivedDemographicMetrics(dst, dstOwned);
  return movedSum;
}

/**
 * Transfers an annexed province's exact population & proportional cohorts from loser to victor.
 * Fixes the historical desync where territory ownership changed without updating kingdom populations.
 */
export function transferAnnexedProvincePopulation(params: {
  loser: Kingdom;
  victor: Kingdom;
  province: Territory;
  loserRemainingOwned: Territory[];
  victorOwned: Territory[];
  year: number;
}): number {
  const { loser, victor, province, loserRemainingOwned, victorOwned, year } = params;
  const provPop = Math.max(0, Math.round(province.population));
  const actual = transferPopulationBetweenKingdoms({
    src: loser,
    dst: victor,
    amount: Math.min(loser.population, provPop),
    srcOwned: loserRemainingOwned,
    dstOwned: victorOwned,
    kind: 'annexation',
    year,
    reason: `Annexation of ${province.settlementName}`,
  });
  syncProvinceDemographics(loser, loserRemainingOwned, true);
  syncProvinceDemographics(victor, victorOwned, true);
  return actual;
}

/**
 * Records military-age combat deaths and modest siege civilian casualties inside demographic cohorts.
 * IMPORTANT: Never double-subtracts military infantry counts (already updated by war resolution).
 */
export function applyWarDemographicCasualties(params: {
  attacker: Kingdom;
  defender: Kingdom;
  attackerOwned: Territory[];
  defenderOwned: Territory[];
  atkMilCasualties: number;
  defMilCasualties: number;
  siegeProvince?: Territory;
  year: number;
}): void {
  const { attacker, defender, attackerOwned, defenderOwned, atkMilCasualties, defMilCasualties, siegeProvince, year } = params;

  const applySide = (k: Kingdom, owned: Territory[], milCas: number, isBesieged: boolean) => {
    const d = ensureDemographics(k, owned, year);
    const maxTotalLoss = Math.max(0, k.population - MIN_KINGDOM_POP);
    // Combat deaths affect young adult & adult cohorts primarily
    const combatDeaths = Math.min(maxTotalLoss, Math.max(0, Math.round(milCas)));
    const civDeaths = isBesieged
      ? Math.min(Math.max(0, maxTotalLoss - combatDeaths), Math.round((siegeProvince?.population ?? 30_000) * 0.008))
      : 0;
    const totalLoss = combatDeaths + civDeaths;
    if (totalLoss <= 0) return;

    // Subtract combat deaths from 15-24 (55%) & 25-44 (45%)
    const yaTake = Math.min(d.cohorts.young_adults.count, Math.round(combatDeaths * 0.55));
    const adTake = Math.min(d.cohorts.adults.count, combatDeaths - yaTake);
    d.cohorts.young_adults.count -= yaTake;
    d.cohorts.adults.count -= adTake;

    // Subtract civilian siege deaths across cohorts weighted toward vulnerable
    if (civDeaths > 0) {
      const civWeights: Record<AgeCohortId, number> = { infants: 0.22, children: 0.16, young_adults: 0.14, adults: 0.18, mature_adults: 0.14, elderly: 0.16 };
      let rem = civDeaths;
      for (const id of COHORT_ORDER) {
        const take = Math.min(d.cohorts[id].count, Math.round(civDeaths * civWeights[id]), rem);
        d.cohorts[id].count -= take;
        rem -= take;
      }
      if (rem > 0) {
        const take = Math.min(d.cohorts.adults.count, rem);
        d.cohorts.adults.count -= take;
      }
    }

    // Internal displacement around active siege province
    if (isBesieged && siegeProvince && owned.length > 1) {
      const disp = Math.min(Math.round(siegeProvince.population * 0.025), 3_500);
      if (disp > 0) {
        const dest = owned.find((t) => t.id !== siegeProvince.id) ?? siegeProvince;
        siegeProvince.population = Math.max(MIN_PROVINCE_POP, siegeProvince.population - disp);
        dest.population += disp;
        dest.displacedPopulation = (dest.displacedPopulation ?? 0) + disp;
        d.displacedPopulation += disp;
        d.migration.displacedCount += disp;
        d.migration.internalMoved += disp;
      }
    }

    const applied = yaTake + adTake + civDeaths;
    k.population = Math.max(MIN_KINGDOM_POP, k.population - applied);
    d.warCasualtiesThisYear += combatDeaths;
    d.civilianWarDeathsThisYear += civDeaths;
    d.deathsThisYear += applied;
    d.cumulativeDeaths += applied;
    d.cumulativeWarDeaths += applied;
    // Lasting missing-generation scar decays very slowly across decades
    const scarAdd = (applied / Math.max(10_000, k.population)) * 420;
    d.missingGenerationDrag = round(clamp(d.missingGenerationDrag + scarAdd, 0, 35), 1);

    syncProvinceDemographics(k, owned, true);
    refreshDerivedDemographicMetrics(k, owned);
  };

  applySide(attacker, attackerOwned, atkMilCasualties, false);
  applySide(defender, defenderOwned, defMilCasualties, Boolean(siegeProvince));
}

/**
 * Applies disaster or sudden epidemic mortality cleanly across demographic cohorts.
 * Skews toward elderly and infants for disease; broader across ages for earthquakes/floods.
 */
export function applyDemographicDisasterDeaths(params: {
  world: WorldState;
  k: Kingdom;
  owned: Territory[];
  lossFraction: number;
  kind: 'plague' | 'disaster';
  label: string;
}): number {
  const { world, k, owned, lossFraction, kind, label } = params;
  const d = ensureDemographics(k, owned, world.year);
  const targetDeaths = Math.min(Math.max(0, k.population - MIN_KINGDOM_POP), Math.round(k.population * clamp(lossFraction, 0, 0.25)));
  if (targetDeaths <= 0) return 0;

  const weights: Record<AgeCohortId, number> =
    kind === 'plague'
      ? { infants: 0.28, children: 0.14, young_adults: 0.08, adults: 0.12, mature_adults: 0.15, elderly: 0.23 }
      : { infants: 0.18, children: 0.16, young_adults: 0.16, adults: 0.18, mature_adults: 0.16, elderly: 0.16 };

  let rem = targetDeaths;
  let actual = 0;
  for (const id of COHORT_ORDER) {
    const share = Math.round(targetDeaths * weights[id]);
    const take = Math.min(d.cohorts[id].count, share, rem);
    d.cohorts[id].count -= take;
    rem -= take;
    actual += take;
  }
  if (rem > 0) {
    for (const id of ['adults', 'elderly', 'mature_adults', 'children', 'infants', 'young_adults'] as AgeCohortId[]) {
      if (rem <= 0) break;
      const take = Math.min(d.cohorts[id].count, rem);
      d.cohorts[id].count -= take;
      rem -= take;
      actual += take;
    }
  }

  k.population = Math.max(MIN_KINGDOM_POP, k.population - actual);
  d.disasterDeathsThisYear += actual;
  d.deathsThisYear += actual;
  d.cumulativeDeaths += actual;
  d.cumulativeDisasterDeaths += actual;

  if (kind === 'plague' && actual >= Math.max(4000, k.population * 0.025) && canRecordMajorEvent(d, 'plague', world.year, 15)) {
    recordDemographicMemory({
      worldYear: world.year,
      eventKey: `demo_plague_${k.id}_${world.year}`,
      kingdom: k,
      title: `Demographic Scar of ${label}`,
      summary: `${actual.toLocaleString()} citizens perished during ${label}, weakening cohorts across ${k.name}.`,
      tone: 'grief',
      importance: 84,
      traumaDelta: 10,
    });
  }

  syncProvinceDemographics(k, owned, true);
  refreshDerivedDemographicMetrics(k, owned);
  return actual;
}

export interface DemographicStepInputs {
  famine: boolean;
  foodProduced: number;
  foodDemand: number;
  carryingCapacity: number;
  diseaseMortalityRate: number;
  blessed: boolean;
  cursed: boolean;
  wasAtWarLastYear: boolean;
}

export interface DemographicStepOutput {
  births: number;
  deaths: number;
  naturalIncrease: number;
  youthUnrestPressure: number;
  housingUnrestPressure: number;
  ageingFiscalPressurePct: number;
  migrationTensionUnrest: number;
}

/**
 * Full annual demographic step: fertility/births, age-specific mortality/life expectancy,
 * Markov cohort ageing, province urbanization, living-condition feedback & historical memory.
 */
export function stepDemographics(
  world: WorldState,
  k: Kingdom,
  owned: Territory[],
  inputs: DemographicStepInputs,
  rng: SeededRNG,
  addChronicleFn: (w: WorldState, ev: Omit<ChronicleEvent, 'id'>) => void
): DemographicStepOutput {
  const d = ensureDemographics(k, owned, world.year);
  const prevPop = Math.max(1, k.population);

  // Reset per-year flow counters (migration counters reset in stepWorldMigration AFTER step)
  d.warCasualtiesThisYear = 0;
  d.civilianWarDeathsThisYear = 0;
  d.disasterDeathsThisYear = 0;

  const ec = k.economyV2;
  const h = k.health;
  const medIdx = h?.medicalStageIndex ?? Math.max(1, k.techLevel);
  const sanitationBase = h?.sanitation ?? clamp(20 + medIdx * 5 + k.infrastructure.hospitals * 10, 12, 96);
  const healthcareCap = h?.publicHealthCapacity ?? clamp(20 + k.infrastructure.hospitals * 12 + medIdx * 5, 10, 96);
  const overcrowding = ec?.housing.overcrowdingPct ?? clamp(k.urbanization * 0.4, 5, 80);
  const housingShortage = ec?.housing.shortagePct ?? 0;
  const unemployment = ec?.labor.unemploymentRate ?? 8;
  const poverty = ec?.povertyRatePct ?? 20;
  const edu = k.society?.educationIndex ?? 28;
  const avgIncomeIndex = clamp((ec?.gdpPerCapita ?? 8) * 9, 25, 180);
  const energyShortage = ec?.energy.shortagePct ?? 0;
  const envDegrad = ec?.corruption.environmentalDegradationPct ?? 12;

  // Gradually update living conditions (persistent smoothing prevents instant whipsaws)
  const foodRatio = inputs.foodDemand > 0 ? inputs.foodProduced / inputs.foodDemand : 1.1;
  const stockBuffer = k.food > inputs.foodDemand * 1.2 ? 12 : k.food > inputs.foodDemand * 0.4 ? 4 : -8;
  const nutritionTarget = clamp(
    inputs.famine ? 26 : 58 + (foodRatio - 1) * 38 + stockBuffer - poverty * 0.25 + (inputs.blessed ? 12 : 0) - (inputs.cursed ? 14 : 0),
    15,
    99
  );
  d.nutritionIndex = round(d.nutritionIndex * 0.72 + nutritionTarget * 0.28, 1);

  const waterTarget = clamp(
    sanitationBase * 0.72 + d.policies.sanitationInitiative * 0.28 - overcrowding * 0.14 - envDegrad * 0.12,
    12,
    99
  );
  d.waterSanitationAccess = round(d.waterSanitationAccess * 0.78 + waterTarget * 0.22, 1);

  const healthTarget = clamp(
    healthcareCap * 0.78 + (k.infrastructure.hospitals * 4) + (k.economy?.budget.healthcare ?? 14) * 0.45 - d.serviceOverloadPct * 0.25,
    10,
    99
  );
  d.healthcareAccess = round(d.healthcareAccess * 0.8 + healthTarget * 0.2, 1);

  const housingTarget = clamp(
    housingShortage * 1.3 + overcrowding * 0.35 + d.recentInflowPressure * 0.45 - d.policies.housingProgramLevel * 0.25,
    0,
    100
  );
  d.housingPressureIndex = round(d.housingPressureIndex * 0.72 + housingTarget * 0.28, 1);

  // Decay temporary inflow pressure & migration tension smoothly
  d.recentInflowPressure = round(Math.max(0, d.recentInflowPressure * 0.82 - (d.policies.housingProgramLevel > 40 ? 1.5 : 0)), 1);
  d.migrationTensionPct = round(
    clamp(
      d.migrationTensionPct * 0.88 +
        (d.recentInflowPressure > 30 ? (d.policies.immigrationPolicy === 'restricted' ? 5 : 2) : -1) -
        (d.policies.refugeeAidLevel > 45 ? 1.2 : 0),
      0,
      95
    ),
    1
  );

  // Post-war baby boom trigger when prolonged war ends
  const atWar = k.status === 'at_war';
  if (inputs.wasAtWarLastYear && !atWar && d.missingGenerationDrag >= 2.5) {
    d.postWarBabyBoomYears = Math.max(d.postWarBabyBoomYears, 6);
    if (canRecordMajorEvent(d, 'baby_boom', world.year, 24)) {
      recordDemographicMemory({
        worldYear: world.year,
        eventKey: `demo_baby_boom_${k.id}_${world.year}`,
        kingdom: k,
        title: `Post-War Recovery Generation`,
        summary: `Following the end of hostilities, household formation and birth rates surged across ${k.name}.`,
        tone: 'pride',
        importance: 70,
        prideDelta: 6,
      });
    }
  }
  const babyBoomBoost = d.postWarBabyBoomYears > 0 ? 1.12 : 1.0;
  if (d.postWarBabyBoomYears > 0) d.postWarBabyBoomYears -= 1;

  // --- FERTILITY & BIRTHS (Demographic Transition: prosperity + education + urbanization moderate fertility) ---
  const tfrBase = 5.3;
  const eduReduction = edu * 0.019;
  const urbanReduction = k.urbanization * 0.017;
  const healthTransition = Math.max(0, medIdx - 3) * 0.085;
  const incomeTransition = avgIncomeIndex > 70 ? Math.min(0.42, (avgIncomeIndex - 70) * 0.004) : -0.15;
  const housingEffect = d.housingPressureIndex > 40 ? (d.housingPressureIndex - 40) * 0.007 : 0;
  const foodEffect = inputs.famine ? 0.85 : d.nutritionIndex < 55 ? (55 - d.nutritionIndex) * 0.015 : 0;
  const warEffect = atWar ? 0.42 : 0;
  const instabilityEffect = k.stability < 40 ? (40 - k.stability) * 0.008 : 0;
  const familyPolicyBoost = d.policies.familySupportLevel * 0.007;

  const tfrFloor = inputs.famine || atWar ? 1.15 : 1.35;
  const targetTfr = clamp(
    (tfrBase - eduReduction - urbanReduction - healthTransition - incomeTransition - housingEffect - foodEffect - warEffect - instabilityEffect + familyPolicyBoost) *
      d.policies.culturalFertilityNorm *
      babyBoomBoost *
      (inputs.blessed ? 1.06 : inputs.cursed ? 0.88 : 1.0),
    tfrFloor,
    6.4
  );
  d.totalFertilityRate = round(d.totalFertilityRate * 0.82 + targetTfr * 0.18, 2);

  // Household formation follows young adults, housing & income
  d.householdFormationRatePct = round(
    clamp(
      (d.cohorts.young_adults.sharePct * 0.09) *
        (1 - d.housingPressureIndex / 170) *
        (1 - Math.max(0, unemployment - 10) / 80) *
        (atWar ? 0.78 : 1.0),
      0.2,
      4.5
    ),
    2
  );

  // Births strictly emerge from reproductive-age cohort (women 15–44) * (TFR / 30 reproductive years)
  const capRatio = k.population / Math.max(1, inputs.carryingCapacity);
  const carryingFertilityDamp = capRatio > 1.0 ? clamp(1 - (capRatio - 1) * 0.45, 0.55, 1.0) : 1.0;
  const missingGenFertilityDamp = 1 - d.missingGenerationDrag * 0.006;
  const rawBirths =
    d.reproductiveAgePop *
    (d.totalFertilityRate / 30) *
    carryingFertilityDamp *
    missingGenFertilityDamp *
    (0.97 + rng.next() * 0.06);
  const births = Math.max(0, Math.round(rawBirths));

  // --- INFANT, MATERNAL & AGE-SPECIFIC MORTALITY ---
  const infantMortTarget = clamp(
    210 -
      medIdx * 12.5 -
      d.healthcareAccess * 0.55 -
      d.waterSanitationAccess * 0.55 -
      (d.nutritionIndex - 50) * 1.1 +
      (inputs.famine ? 68 : 0) +
      inputs.diseaseMortalityRate * 950 +
      d.housingPressureIndex * 0.4 +
      energyShortage * 0.35,
    5,
    310
  );
  d.infantMortalityPer1000 = round(d.infantMortalityPer1000 * 0.75 + infantMortTarget * 0.25, 1);

  const maternalTarget = clamp(
    820 - medIdx * 48 - d.healthcareAccess * 2.8 - d.waterSanitationAccess * 1.6 + (inputs.famine ? 190 : 0) + (atWar ? 75 : 0),
    12,
    1200
  );
  d.maternalMortalityPer100k = round(d.maternalMortalityPer100k * 0.75 + maternalTarget * 0.25, 0);

  // Health multiplier scales mortality down dramatically with medicine, sanitation & nutrition
  const medMortalityMult = clamp(1.32 - medIdx * 0.055 - d.healthcareAccess * 0.0032 - d.waterSanitationAccess * 0.0028, 0.34, 1.55);
  const nutritionMult = d.nutritionIndex < 55 ? 1 + (55 - d.nutritionIndex) * 0.018 : clamp(1 - (d.nutritionIndex - 70) * 0.004, 0.88, 1.0);
  const envMortAdd = envDegrad * 0.00008 + overcrowding * 0.00005 + energyShortage * 0.00009;
  const famineAdd = inputs.famine ? 0.016 : 0;
  const capAdd = capRatio > 1.08 ? Math.min(0.022, (capRatio - 1.08) * 0.018) : 0;
  const curseAdd = inputs.cursed ? 0.006 : inputs.blessed ? -0.0015 : 0;
  const diseaseAdd = Math.max(0, inputs.diseaseMortalityRate); // direct from stepPublicHealth, zero double-count

  const baseRates: Record<AgeCohortId, number> = {
    infants: d.infantMortalityPer1000 / 1000 / 3.2 + 0.004,
    children: 0.0065,
    young_adults: 0.0048,
    adults: 0.0068,
    mature_adults: 0.0165,
    elderly: 0.072,
  };

  const maternalDeaths = Math.round((births * d.maternalMortalityPer100k) / 100_000);
  const deathsByCohort: Record<AgeCohortId, number> = {
    infants: 0,
    children: 0,
    young_adults: 0,
    adults: 0,
    mature_adults: 0,
    elderly: 0,
  };
  let totalDeaths = 0;

  for (const id of COHORT_ORDER) {
    const c = d.cohorts[id];
    const ageVulnerability = id === 'infants' || id === 'elderly' ? 1.45 : id === 'children' ? 1.1 : 1.0;
    // Biological senescence limits how low elderly mortality can drop (~5%/yr at modern medicine -> ~15–20 yrs past 65)
    const cohortMedMult = id === 'elderly' ? Math.max(0.76, medMortalityMult) : id === 'mature_adults' ? Math.max(0.55, medMortalityMult) : medMortalityMult;
    const rate =
      id === 'infants'
        ? clamp(baseRates[id] + diseaseAdd * 1.4 + famineAdd * 1.6 + capAdd + curseAdd, 0.002, 0.14)
        : clamp(
            baseRates[id] * cohortMedMult * nutritionMult +
              envMortAdd +
              (diseaseAdd + famineAdd + capAdd) * ageVulnerability +
              curseAdd,
            0.0008,
            id === 'elderly' ? 0.22 : 0.09
          );
    const deathCount = Math.min(c.count, Math.round(c.count * rate));
    deathsByCohort[id] = deathCount;
    totalDeaths += deathCount;
  }

  // Add maternal deaths to reproductive-age cohort
  const matAdd = Math.min(Math.max(0, d.cohorts.adults.count - deathsByCohort.adults), maternalDeaths);
  deathsByCohort.adults += matAdd;
  totalDeaths += matAdd;

  // --- MARKOV COHORT AGEING & UPDATE ---
  const survivors = {} as Record<AgeCohortId, number>;
  for (const id of COHORT_ORDER) {
    survivors[id] = Math.max(0, d.cohorts[id].count - deathsByCohort[id]);
  }

  const gradInf = Math.round(survivors.infants / COHORT_META.infants.spanYears);
  const gradChl = Math.round(survivors.children / COHORT_META.children.spanYears);
  const gradYa = Math.round(survivors.young_adults / COHORT_META.young_adults.spanYears);
  const gradAd = Math.round(survivors.adults / COHORT_META.adults.spanYears);
  const gradMat = Math.round(survivors.mature_adults / COHORT_META.mature_adults.spanYears);

  // Infant births minus immediate neonatal mortality enter infants cohort
  const survivingBirths = Math.max(0, births - Math.min(births, Math.round((births * d.infantMortalityPer1000) / 1000 * 0.45)));
  const neonatalDeaths = births - survivingBirths;
  totalDeaths += neonatalDeaths;

  d.cohorts.infants.count = Math.max(0, survivors.infants - gradInf + survivingBirths);
  d.cohorts.children.count = Math.max(0, survivors.children - gradChl + gradInf);
  d.cohorts.young_adults.count = Math.max(0, survivors.young_adults - gradYa + gradChl);
  d.cohorts.adults.count = Math.max(0, survivors.adults - gradAd + gradYa);
  d.cohorts.mature_adults.count = Math.max(0, survivors.mature_adults - gradMat + gradAd);
  d.cohorts.elderly.count = Math.max(0, survivors.elderly + gradMat);

  // Enforce bounded safety floor & annual sanity clamp (prevents NaN/negative/runaway explosions)
  const rawNextTotal = COHORT_ORDER.reduce((s, id) => s + d.cohorts[id].count, 0);
  const nextTotal = Math.max(MIN_KINGDOM_POP, Math.min(Math.round(prevPop * 1.045), rawNextTotal));
  k.population = nextTotal;

  // Life expectancy emerges directly from health, sanitation, nutrition, infant mortality & stress
  const prevLifeExp = d.lifeExpectancyYears;
  const targetLifeExp = computeLifeExpectancyFromRates(
    medIdx,
    d.waterSanitationAccess,
    d.nutritionIndex,
    d.infantMortalityPer1000,
    diseaseAdd,
    overcrowding,
    inputs.famine,
    atWar
  );
  d.lifeExpectancyYears = round(d.lifeExpectancyYears * 0.8 + targetLifeExp * 0.2, 1);

  d.birthsThisYear = births;
  d.deathsThisYear = totalDeaths;
  d.naturalIncreaseThisYear = births - totalDeaths;
  d.birthRatePer1000 = round((births / prevPop) * 1000, 1);
  d.deathRatePer1000 = round((totalDeaths / prevPop) * 1000, 1);
  d.cumulativeBirths += births;
  d.cumulativeDeaths += totalDeaths;
  k.lastPopGrowthPct = round(((k.population - prevPop) / prevPop) * 100, 2);

  // Slowly heal missing-generation scar over decades
  d.missingGenerationDrag = round(Math.max(0, d.missingGenerationDrag - 0.35), 1);

  // --- URBANISATION & PROVINCE DISTRIBUTION ---
  const prevUrban = k.urbanization;
  const jobPull = (k.infrastructure.factories * 6 + k.infrastructure.markets * 3.5 + k.infrastructure.workshops * 2 + k.infrastructure.universities * 2.5);
  const servicePull = (d.healthcareAccess * 0.2 + edu * 0.25);
  const urbanTarget = clamp(
    14 + jobPull + servicePull - (inputs.famine ? 9 : 0) - Math.max(0, d.housingPressureIndex - 45) * 0.32,
    8,
    84
  );
  const urbanDelta = clamp((urbanTarget - k.urbanization) * 0.06, -0.8, 0.9);
  k.urbanization = round(clamp(k.urbanization + urbanDelta, 6, 85), 1);

  // Sync province populations and compute housing/public-service pressure
  syncProvinceDemographics(k, owned, true);
  refreshDerivedDemographicMetrics(k, owned);

  const serviceCapacity = 40 + k.infrastructure.hospitals * 12 + k.infrastructure.universities * 10 + (k.economy?.budget.healthcare ?? 14) * 1.1;
  d.educationDemandIndex = round(clamp(((d.cohorts.children.sharePct + d.cohorts.young_adults.sharePct * 0.6) / 38) * 68 + edu * 0.18, 12, 100), 0);
  d.healthcareDemandIndex = round(clamp(d.elderlySharePct * 2.6 + d.cohorts.infants.sharePct * 2.1 + (inputs.diseaseMortalityRate > 0.005 ? 24 : 0) + (inputs.famine ? 14 : 0), 15, 100), 0);
  d.pensionPressureIndex = round(clamp(d.elderlySharePct * 3.8 + Math.max(0, d.dependencyRatioPct - 55) * 0.45, 5, 100), 0);
  d.serviceOverloadPct = round(clamp(Math.max(0, d.healthcareDemandIndex + d.recentInflowPressure * 0.45 - serviceCapacity), 0, 75), 0);
  d.youthUnemploymentRisk = round(
    clamp(unemployment * 1.2 + Math.max(0, d.cohorts.young_adults.sharePct - 18) * 2.6 + Math.max(0, poverty - 25) * 0.4, 2, 95),
    0
  );

  for (const t of owned) {
    t.housingPressurePct = round(clamp(d.housingPressureIndex + (t.isCapital ? 8 : 0) + ((t.displacedPopulation ?? 0) / Math.max(1, t.population)) * 120, 0, 100), 0);
  }

  // --- DIAGNOSTIC SUMMARY ---
  const drivers: string[] = [];
  if (inputs.famine) drivers.push('active famine');
  if (inputs.diseaseMortalityRate >= 0.006) drivers.push('epidemic mortality');
  if (d.elderlySharePct >= 14) drivers.push(`ageing society (${d.elderlySharePct}% elderly)`);
  if (d.housingPressureIndex >= 50) drivers.push('acute housing shortage');
  if (d.youthUnemploymentRisk >= 45) drivers.push('high youth joblessness');
  if (d.missingGenerationDrag >= 8) drivers.push('war missing-generation scar');
  if (d.recentInflowPressure >= 30) drivers.push('rapid migrant inflow');
  if (d.postWarBabyBoomYears > 0) drivers.push('post-war baby boom');

  d.diagnosticSummary =
    drivers.length > 0
      ? `Driven by ${drivers.slice(0, 3).join(', ')} (TFR ${d.totalFertilityRate}, LE ${d.lifeExpectancyYears}y)`
      : k.lastPopGrowthPct >= 0.8
      ? `Healthy growth (${d.birthRatePer1000}‰ births vs ${d.deathRatePer1000}‰ deaths, LE ${d.lifeExpectancyYears}y)`
      : k.lastPopGrowthPct <= -0.5
      ? `Declining population (${d.deathRatePer1000}‰ deaths exceed ${d.birthRatePer1000}‰ births, LE ${d.lifeExpectancyYears}y)`
      : `Stable demographic transition (TFR ${d.totalFertilityRate}, LE ${d.lifeExpectancyYears}y)`;

  // --- DEMOGRAPHIC HISTORICAL MEMORY & CHRONICLE ---
  if (inputs.famine) {
    d.famineStreakYears += 1;
    if (d.famineStreakYears >= 3 && canRecordMajorEvent(d, 'great_famine', world.year, 20)) {
      recordDemographicMemory({
        worldYear: world.year,
        eventKey: `demo_famine_${k.id}_${world.year}`,
        kingdom: k,
        title: `Great Famine of ${world.year}`,
        summary: `Prolonged food scarcity (${d.famineStreakYears} years) raised mortality to ${d.deathRatePer1000}‰ and depressed fertility in ${k.name}.`,
        tone: 'grief',
        importance: 88,
        traumaDelta: 12,
        tradition: 'Famine Relief Granaries',
      });
      addChronicleFn(world, {
        year: world.year,
        type: 'demographics',
        title: `Great Famine Grips ${k.name}`,
        description: `Years of harvest deficits drove mortality to ${d.deathRatePer1000}‰ across ${k.name}, cutting infant survival and forcing displacement.`,
        location: k.capitalName,
        kingdomIds: [k.id],
        consequence: `Life expectancy fell to ${d.lifeExpectancyYears} years.`,
      });
    }
  } else {
    d.famineStreakYears = Math.max(0, d.famineStreakYears - 1);
  }

  if (k.lastPopGrowthPct >= 1.6) {
    d.boomStreakYears += 1;
    if (d.boomStreakYears >= 5 && canRecordMajorEvent(d, 'pop_boom', world.year, 25)) {
      recordDemographicMemory({
        worldYear: world.year,
        eventKey: `demo_boom_${k.id}_${world.year}`,
        kingdom: k,
        title: `Population Boom (${world.year} A.F.)`,
        summary: `Abundant food and improved survival pushed ${k.name} past ${k.population.toLocaleString()} citizens.`,
        tone: 'pride',
        importance: 74,
        prideDelta: 8,
      });
    }
  } else {
    d.boomStreakYears = 0;
  }

  if (k.lastPopGrowthPct <= -2.8 && d.famineStreakYears < 3 && canRecordMajorEvent(d, 'demo_collapse', world.year, 22)) {
    recordDemographicMemory({
      worldYear: world.year,
      eventKey: `demo_collapse_${k.id}_${world.year}`,
      kingdom: k,
      title: `Demographic Crisis of ${world.year}`,
      summary: `Severe mortality and outflows contracted ${k.name}'s population by ${Math.abs(k.lastPopGrowthPct)}%.`,
      tone: 'grief',
      importance: 85,
      traumaDelta: 10,
    });
  }

  if (prevUrban < 50 && k.urbanization >= 50 && canRecordMajorEvent(d, 'urban_rev', world.year, 50)) {
    recordDemographicMemory({
      worldYear: world.year,
      eventKey: `demo_urban_${k.id}_${world.year}`,
      kingdom: k,
      title: `Urbanisation Revolution`,
      summary: `More than half of ${k.name}'s citizens now reside in growing cities and commercial hubs.`,
      tone: 'pride',
      importance: 80,
      prideDelta: 7,
      tradition: 'Municipal Guild Charters',
    });
    addChronicleFn(world, {
      year: world.year,
      type: 'demographics',
      title: `Urban Majority Reached in ${k.name}`,
      description: `Expanding workshops, markets, and services lifted urbanization past 50% across ${k.name}.`,
      location: k.capitalName,
      kingdomIds: [k.id],
      consequence: `Rising urban housing & sanitation demand.`,
    });
  }

  if (prevLifeExp < 55 && d.lifeExpectancyYears >= 55 && canRecordMajorEvent(d, 'health_breakthrough', world.year, 50)) {
    recordDemographicMemory({
      worldYear: world.year,
      eventKey: `demo_health55_${k.id}_${world.year}`,
      kingdom: k,
      title: `Public Health Breakthrough`,
      summary: `Improved sanitation, hospitals, and medicine raised life expectancy in ${k.name} beyond 55 years.`,
      tone: 'pride',
      importance: 82,
      prideDelta: 9,
      tradition: 'Civic Medical Boards',
    });
  }

  // Push bounded annual history snapshot
  const snap: DemographicHistoryPoint = {
    year: world.year,
    totalPop: k.population,
    growthPct: k.lastPopGrowthPct,
    birthRate: d.birthRatePer1000,
    deathRate: d.deathRatePer1000,
    fertilityRate: d.totalFertilityRate,
    lifeExpectancy: d.lifeExpectancyYears,
    infantMortality: d.infantMortalityPer1000,
    urbanizationPct: k.urbanization,
    dependencyRatioPct: d.dependencyRatioPct,
    netMigration: d.migration.netMigration,
    elderlySharePct: d.elderlySharePct,
  };
  d.history.push(snap);
  if (d.history.length > MAX_DEMO_HISTORY) {
    d.history.splice(0, d.history.length - MAX_DEMO_HISTORY);
  }

  return {
    births,
    deaths: totalDeaths,
    naturalIncrease: births - totalDeaths,
    youthUnrestPressure: d.youthUnemploymentRisk >= 45 ? Math.round((d.youthUnemploymentRisk - 42) * 0.25) : 0,
    housingUnrestPressure: d.housingPressureIndex >= 50 ? Math.round((d.housingPressureIndex - 48) * 0.18) : 0,
    ageingFiscalPressurePct: d.elderlySharePct >= 12 ? round((d.elderlySharePct - 11) * 0.65, 1) : 0,
    migrationTensionUnrest: d.migrationTensionPct >= 45 ? Math.round((d.migrationTensionPct - 42) * 0.2) : 0,
  };
}

/**
 * World-level annual migration engine handling:
 * 1. Internal migration (rural/depressed -> higher development/job hubs)
 * 2. Voluntary international migration (wages, employment, food, healthcare, safety, freedom)
 * 3. Refugees (war, famine, severe instability/persecution)
 * 4. Forced displacement recovery & Return migration once crises end
 * Strictly conserves total world population.
 */
export function stepWorldMigration(
  world: WorldState,
  rng: SeededRNG,
  addChronicleFn: (w: WorldState, ev: Omit<ChronicleEvent, 'id'>) => void
): void {
  const active = world.kingdoms.filter((k) => k.status !== 'collapsed');
  const terrByOwner = new Map<string, Territory[]>();
  for (const k of active) {
    const owned = world.territories.filter((t) => t.ownerId === k.id);
    terrByOwner.set(k.id, owned);
    const d = ensureDemographics(k, owned, world.year);
    // Reset migration counters at the start of the annual migration pass
    d.migration = emptyMigration();
  }

  const terrMap = new Map(world.territories.map((t) => [t.id, t]));
  const getNeighbors = (k: Kingdom): Kingdom[] => {
    const owned = terrByOwner.get(k.id) ?? [];
    const ids = new Set<string>();
    for (const t of owned) {
      for (const nid of t.neighbors) {
        const nt = terrMap.get(nid);
        if (nt && nt.ownerId && nt.ownerId !== k.id) ids.add(nt.ownerId);
      }
    }
    return active.filter((km) => ids.has(km.id));
  };

  // Compute attractiveness score per realm
  const attractiveness = new Map<string, number>();
  for (const k of active) {
    const ec = k.economyV2;
    const d = k.demographics!;
    const wageScore = clamp((ec?.labor.averageWage ?? 0.08) * 180, 5, 45);
    const jobScore = clamp((100 - (ec?.labor.unemploymentRate ?? 10)) * 0.3, 0, 30);
    const foodScore = k.food > k.foodDemand ? 18 : k.food > 0 ? 6 : -30;
    const healthScore = clamp(d.healthcareAccess * 0.16, 0, 16);
    const safetyScore = (k.status === 'at_war' ? -28 : 14) + (k.stability - 50) * 0.25;
    const housingDrag = d.housingPressureIndex * 0.22;
    const policyMod = d.policies.immigrationPolicy === 'open' ? 14 : d.policies.immigrationPolicy === 'restricted' ? -22 : 0;
    attractiveness.set(k.id, wageScore + jobScore + foodScore + healthScore + safetyScore - housingDrag + policyMod);
  }

  // 1. Internal province-to-province migration toward jobs & services
  for (const k of active) {
    const owned = terrByOwner.get(k.id) ?? [];
    if (owned.length < 2) continue;
    const d = k.demographics!;
    const sorted = [...owned].sort((a, b) => b.development - a.development || b.population - a.population);
    const hub = sorted[0];
    const lagging = sorted[sorted.length - 1];
    if (hub.id !== lagging.id && lagging.population > MIN_PROVINCE_POP + 2000 && (hub.development > lagging.development || k.urbanization > 25)) {
      const move = Math.min(Math.round(lagging.population * 0.0045), 2500);
      if (move > 0) {
        lagging.population -= move;
        hub.population += move;
        d.migration.internalMoved += move;
      }
    }
    // Gradual internal return of displaced citizens once kingdom is at peace
    if (k.status === 'active' && d.displacedPopulation > 0) {
      const returned = Math.min(d.displacedPopulation, Math.max(100, Math.round(d.displacedPopulation * 0.28)));
      d.displacedPopulation -= returned;
      d.migration.returnedCount += returned;
      for (const t of owned) {
        if ((t.displacedPopulation ?? 0) > 0) {
          t.displacedPopulation = Math.max(0, (t.displacedPopulation ?? 0) - Math.ceil(returned / owned.length));
        }
      }
    }
  }

  // 2. Refugees & Forced Displacement (war, famine, severe instability/persecution)
  for (const src of active) {
    if (src.population <= MIN_KINGDOM_POP + 6000) continue;
    const sDemo = src.demographics!;
    const inFamine = src.food === 0;
    const inWar = src.status === 'at_war';
    const severeUnrest = src.stability < 32 || src.happiness < 36;
    if (!inFamine && !inWar && !severeUnrest) continue;

    const pushSeverity = (inFamine ? 0.0085 : 0) + (inWar ? 0.0055 : 0) + (severeUnrest ? 0.004 : 0);
    const candidates = getNeighbors(src)
      .filter((dst) => dst.status === 'active' && dst.food > dst.foodDemand * 0.6 && (attractiveness.get(dst.id) ?? 0) > (attractiveness.get(src.id) ?? 0))
      .sort((a, b) => (attractiveness.get(b.id) ?? 0) - (attractiveness.get(a.id) ?? 0));
    if (candidates.length === 0) continue;

    const dst = candidates[0];
    const policyCap = dst.demographics!.policies.immigrationPolicy === 'restricted' ? 0.35 : dst.demographics!.policies.immigrationPolicy === 'open' ? 1.25 : 0.85;
    const rawRefugees = Math.round(src.population * pushSeverity * policyCap);
    const capped = Math.min(12_000, Math.round(dst.population * 0.018), rawRefugees);
    if (capped < 250) continue;

    const srcOwned = terrByOwner.get(src.id) ?? [];
    const dstOwned = terrByOwner.get(dst.id) ?? [];
    const reason = inFamine ? 'Fleeing famine & food shortage' : inWar ? 'Displaced by active warfare' : 'Fleeing unrest & instability';
    const moved = transferPopulationBetweenKingdoms({
      src,
      dst,
      amount: capped,
      srcOwned,
      dstOwned,
      srcProv: srcOwned[0],
      dstProv: dstOwned[0],
      kind: 'refugee',
      year: world.year,
      reason,
      preferWorkingAge: false,
    });

    if (moved >= 3500 && canRecordMajorEvent(dst.demographics!, 'refugee_crisis', world.year, 16)) {
      recordDemographicMemory({
        worldYear: world.year,
        eventKey: `demo_refugee_${src.id}_${dst.id}_${world.year}`,
        kingdom: dst,
        title: `Refugee Wave from ${src.name}`,
        summary: `${moved.toLocaleString()} refugees entered ${dst.name} fleeing ${reason.toLowerCase()}.`,
        tone: 'resolve',
        importance: 74,
      });
      addChronicleFn(world, {
        year: world.year,
        type: 'demographics',
        title: `Refugee Crisis: ${src.adjective} Migrants Enter ${dst.name}`,
        description: `${moved.toLocaleString()} displaced citizens crossed from ${src.name} into ${dst.name}, ${reason.toLowerCase()}.`,
        location: dst.capitalName,
        kingdomIds: [dst.id, src.id],
        consequence: `Destination housing & public services under added demand.`,
      });
    }
  }

  // 3. Voluntary International Migration (prosperity, wages, jobs, healthcare, freedom)
  for (const dst of active) {
    if (dst.status !== 'active') continue;
    const dDemo = dst.demographics!;
    if (dDemo.policies.immigrationPolicy === 'restricted') continue;
    const dstAttr = attractiveness.get(dst.id) ?? 0;
    const neighbors = getNeighbors(dst);
    // Allow prosperous open realms to also draw from a broader non-border pool
    const pool = dDemo.policies.immigrationPolicy === 'open' ? active.filter((k) => k.id !== dst.id && k.status !== 'collapsed') : neighbors;
    const viableSources = pool
      .filter((src) => src.id !== dst.id && src.population > MIN_KINGDOM_POP + 12_000 && dstAttr - (attractiveness.get(src.id) ?? 0) >= 18)
      .sort((a, b) => (attractiveness.get(a.id) ?? 0) - (attractiveness.get(b.id) ?? 0));
    if (viableSources.length === 0) continue;

    const src = rng.chance(0.75) ? viableSources[0] : rng.pick(viableSources);
    const gap = dstAttr - (attractiveness.get(src.id) ?? 0);
    const rate = clamp(gap * 0.00018, 0.001, 0.0085) * (dDemo.policies.immigrationPolicy === 'open' ? 1.35 : 0.85);
    const amount = Math.min(9_500, Math.round(dst.population * 0.012), Math.round(src.population * rate));
    if (amount < 200) continue;

    const srcOwned = terrByOwner.get(src.id) ?? [];
    const dstOwned = terrByOwner.get(dst.id) ?? [];
    const moved = transferPopulationBetweenKingdoms({
      src,
      dst,
      amount,
      srcOwned,
      dstOwned,
      srcProv: srcOwned[0],
      dstProv: dstOwned[0],
      kind: 'voluntary',
      year: world.year,
      reason: 'Higher wages, jobs & living standards',
      preferWorkingAge: true,
    });

    if (moved >= 4000 && canRecordMajorEvent(dDemo, 'mass_migration', world.year, 20)) {
      recordDemographicMemory({
        worldYear: world.year,
        eventKey: `demo_mig_${src.id}_${dst.id}_${world.year}`,
        kingdom: dst,
        title: `Wave of Settlers from ${src.name}`,
        summary: `${moved.toLocaleString()} skilled workers and families settled in ${dst.name}, drawn by opportunity.`,
        tone: 'pride',
        importance: 70,
      });
    }
  }

  // 4. Return Migration once origin stabilizes
  for (const host of active) {
    const hDemo = host.demographics!;
    if (hDemo.refugeePopulation < 800) continue;
    const stableOrigin = active.find(
      (k) => k.id !== host.id && k.status === 'active' && k.food > k.foodDemand && k.stability >= 60 && (k.demographics?.recentInflowPressure ?? 0) < 25
    );
    if (!stableOrigin) continue;
    const ret = Math.min(hDemo.refugeePopulation, Math.round(hDemo.refugeePopulation * 0.12), 2_200);
    if (ret >= 250) {
      const hOwned = terrByOwner.get(host.id) ?? [];
      const oOwned = terrByOwner.get(stableOrigin.id) ?? [];
      transferPopulationBetweenKingdoms({
        src: host,
        dst: stableOrigin,
        amount: ret,
        srcOwned: hOwned,
        dstOwned: oOwned,
        srcProv: hOwned[0],
        dstProv: oOwned[0],
        kind: 'return',
        year: world.year,
        reason: 'Post-crisis return migration',
      });
    }
  }

  // Final pass: update latest history point's netMigration and sync provinces
  for (const k of active) {
    const owned = terrByOwner.get(k.id) ?? [];
    const d = k.demographics!;
    if (d.history.length > 0 && d.history[d.history.length - 1].year === world.year) {
      d.history[d.history.length - 1].netMigration = d.migration.netMigration;
      d.history[d.history.length - 1].totalPop = k.population;
    }
    syncProvinceDemographics(k, owned, true);
    refreshDerivedDemographicMetrics(k, owned);
  }
}

/**
 * Deterministic policy execution engine for both player and AI demographic actions.
 * Validates funds & constraints — never invents population changes directly.
 */
export function applyDemographicPolicy(
  world: WorldState,
  k: Kingdom,
  focus: DemographicPolicyFocus,
  addChronicleFn?: (w: WorldState, ev: Omit<ChronicleEvent, 'id'>) => void
): { ok: boolean; note: string } {
  const owned = world.territories.filter((t) => t.ownerId === k.id);
  const d = ensureDemographics(k, owned, world.year);
  d.policies.lastPolicyYear = world.year;

  const spend = (cost: number, explanation: string): boolean => {
    if (k.treasury < cost) return false;
    applyTreasuryTransfer(k, {
      year: world.year,
      delta: -cost,
      type: 'gov_payroll',
      counterparty: 'Civic Demographic Board',
      explanation,
      countsAsGdp: true,
    });
    return true;
  };

  switch (focus) {
    case 'healthcare': {
      if (!spend(240, 'Expanded public clinics and maternal care programs.')) {
        return { ok: false, note: 'Insufficient treasury (< 240g) for healthcare expansion.' };
      }
      if (k.economy) k.economy.budget.healthcare = Math.min(30, k.economy.budget.healthcare + 4);
      d.healthcareAccess = round(clamp(d.healthcareAccess + 5, 10, 99), 1);
      return { ok: true, note: 'Expanded maternal & clinical healthcare funding (-240g).' };
    }
    case 'sanitation': {
      if (!spend(220, 'Clean water aqueducts and civic sanitation works.')) {
        return { ok: false, note: 'Insufficient treasury (< 220g) for sanitation program.' };
      }
      d.policies.sanitationInitiative = clamp(d.policies.sanitationInitiative + 14, 0, 100);
      d.waterSanitationAccess = round(clamp(d.waterSanitationAccess + 6, 12, 99), 1);
      return { ok: true, note: 'Launched clean water & sanitation upgrade (-220g).' };
    }
    case 'housing': {
      if (!spend(260, 'Municipal housing charter and urban tenement relief.')) {
        return { ok: false, note: 'Insufficient treasury (< 260g) for housing construction.' };
      }
      d.policies.housingProgramLevel = clamp(d.policies.housingProgramLevel + 15, 0, 100);
      if (k.economyV2) {
        k.economyV2.housing.housingStock += Math.max(800, Math.round(k.economyV2.housing.housingDemand * 0.045));
      }
      d.housingPressureIndex = round(Math.max(0, d.housingPressureIndex - 7), 1);
      return { ok: true, note: 'Constructed new civic housing stock (-260g).' };
    }
    case 'family_support': {
      if (!spend(180, 'Family stipends and child nutrition support charter.')) {
        return { ok: false, note: 'Insufficient treasury (< 180g) for family support.' };
      }
      d.policies.familySupportLevel = clamp(d.policies.familySupportLevel + 14, 0, 100);
      return { ok: true, note: 'Enacted family stipends & child support (-180g).' };
    }
    case 'education': {
      if (!spend(200, 'Expanded public schooling and literacy academies.')) {
        return { ok: false, note: 'Insufficient treasury (< 200g) for education expansion.' };
      }
      if (k.economyV2) k.economyV2.budget.educationBudgetPct = Math.min(30, k.economyV2.budget.educationBudgetPct + 3);
      if (k.society) k.society.educationIndex = clamp(k.society.educationIndex + 4, 10, 99);
      return { ok: true, note: 'Expanded youth schooling & technical literacy (-200g).' };
    }
    case 'employment': {
      if (!spend(210, 'Public works charter targeting youth employment.')) {
        return { ok: false, note: 'Insufficient treasury (< 210g) for employment program.' };
      }
      d.youthUnemploymentRisk = round(Math.max(2, d.youthUnemploymentRisk - 10), 0);
      if (k.economyV2) k.economyV2.budget.welfareBudgetPct = Math.min(30, k.economyV2.budget.welfareBudgetPct + 2);
      return { ok: true, note: 'Launched civic works & youth employment drive (-210g).' };
    }
    case 'immigration_open': {
      d.policies.immigrationPolicy = 'open';
      addChronicleFn?.(world, {
        year: world.year,
        type: 'demographics',
        title: `Open Settlement Charter in ${k.name}`,
        description: `${k.name} welcomed skilled workers, merchants, and settlers to offset labour demand.`,
        location: k.capitalName,
        kingdomIds: [k.id],
        consequence: `Immigration stance set to Open.`,
      });
      return { ok: true, note: 'Immigration policy set to Open (boosts labour inflows; increases housing demand).' };
    }
    case 'immigration_restrict': {
      d.policies.immigrationPolicy = 'restricted';
      return { ok: true, note: 'Immigration policy set to Restricted (slows inflows & eases service strain).' };
    }
    case 'refugee_aid': {
      if (!spend(160, 'Emergency refugee shelters, rations, and resettlement aid.')) {
        return { ok: false, note: 'Insufficient treasury (< 160g) for refugee aid.' };
      }
      d.policies.refugeeAidLevel = clamp(d.policies.refugeeAidLevel + 18, 0, 100);
      d.migrationTensionPct = round(Math.max(0, d.migrationTensionPct - 12), 1);
      d.recentInflowPressure = round(Math.max(0, d.recentInflowPressure - 10), 1);
      return { ok: true, note: 'Funded refugee aid & integration shelters (-160g).' };
    }
  }
}

export function buildDemographicPromptBrief(k: Kingdom) {
  const d = k.demographics;
  if (!d) return undefined;
  return {
    population: k.population,
    growthPct: k.lastPopGrowthPct,
    birthRatePer1000: d.birthRatePer1000,
    deathRatePer1000: d.deathRatePer1000,
    fertilityRate: d.totalFertilityRate,
    lifeExpectancy: d.lifeExpectancyYears,
    infantMortality: d.infantMortalityPer1000,
    dependencyRatioPct: d.dependencyRatioPct,
    elderlySharePct: d.elderlySharePct,
    urbanizationPct: k.urbanization,
    netMigration: d.migration.netMigration,
    refugees: d.refugeePopulation,
    housingPressure: d.housingPressureIndex,
    youthUnempRisk: d.youthUnemploymentRisk,
    summary: d.diagnosticSummary,
  };
}
