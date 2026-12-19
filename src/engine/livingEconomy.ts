import {
  clamp,
  createEmptyArchivedTotals,
  recordTransaction,
  safeNum,
  safeRound,
  verifyAccountingInvariants,
} from './accounting';
import {
  BankingSystemState,
  BusinessHealthStatus,
  BusinessSectorId,
  BusinessSectorState,
  CommodityCategoryId,
  CommodityMarketEntry,
  ConstructionProject,
  CorruptionBlackMarketState,
  CurrencyRegime,
  CurrencySystemState,
  EconomicHistoryPoint,
  EconomicShockRecord,
  EconomicStage,
  EnergySourceId,
  EnergySystemState,
  GovernmentBudgetState,
  HouseholdClassId,
  HouseholdClassState,
  HousingPropertyState,
  InternationalTradeState,
  LaborMarketState,
  LivingEconomyState,
  LoanRecord,
  OccupationId,
  OccupationState,
  WelfareInsuranceState,
} from './economyTypes';
import { recordEconomicMemory } from './memory';
import { ensureKingdomStockpiles, initializeWorldMarketPrices } from './resources';
import { SeededRNG } from './rng';
import { INFRASTRUCTURE_INFO } from './tech';
import {
  BankingStage,
  ChronicleEvent,
  InfrastructureType,
  Kingdom,
  ResourceIdExtended,
  Territory,
  WorldState,
} from './types';

const MAX_HISTORY_POINTS = 60;
const MAX_ACTIVE_SHOCKS = 10;
const MAX_ACTIVE_LOANS = 12;

export const INFRASTRUCTURE_MATERIALS: Record<
  InfrastructureType,
  { timber: number; stone: number; iron: number; labor: number; goldCost: number }
> = {
  farms: { timber: 35, stone: 15, iron: 5, labor: 1200, goldCost: 350 },
  roads: { timber: 25, stone: 55, iron: 8, labor: 1800, goldCost: 420 },
  markets: { timber: 45, stone: 35, iron: 10, labor: 1500, goldCost: 500 },
  workshops: { timber: 40, stone: 25, iron: 20, labor: 1400, goldCost: 520 },
  mines: { timber: 50, stone: 30, iron: 25, labor: 2000, goldCost: 560 },
  fortifications: { timber: 30, stone: 90, iron: 25, labor: 2400, goldCost: 650 },
  ports: { timber: 75, stone: 60, iron: 20, labor: 2200, goldCost: 700 },
  universities: { timber: 50, stone: 80, iron: 15, labor: 1900, goldCost: 900 },
  hospitals: { timber: 45, stone: 70, iron: 18, labor: 1700, goldCost: 850 },
  factories: { timber: 45, stone: 65, iron: 60, labor: 3000, goldCost: 1100 },
};

const CURRENCY_UNIT_BY_GOV: Record<string, string> = {
  'Absolute Monarchy': 'Crown',
  'Constitutional Monarchy': 'Sovereign',
  'Parliamentary Monarchy': 'Pound',
  'Presidential Republic': 'Dollar',
  'Parliamentary Republic': 'Franc',
  'Federal Republic': 'Mark',
  Empire: 'Solidus',
  Oligarchy: 'Ducat',
  'Aristocratic Government': 'Florin',
  Theocracy: 'Shekel',
  'Military Junta': 'Ruble',
  Dictatorship: 'Peso',
  'One-Party State': 'Yuan',
  'Revolutionary Government': 'Livre',
  'Tribal Confederation': 'Talent',
  'City-State': 'Drachma',
  Monarchy: 'Crown',
  Republic: 'Ducat',
  'Military Dictatorship': 'Mark',
};

const SPECIAL_CURRENCY_UNITS: Array<{ match: string; unit: string; code: string }> = [
  { match: 'Qadir', unit: 'Dinar', code: 'QDR' },
  { match: 'Zahara', unit: 'Dirham', code: 'ZHR' },
  { match: 'Myr', unit: 'Ducat', code: 'MYR' },
  { match: 'Valengrad', unit: 'Mark', code: 'VLG' },
  { match: 'Ironhold', unit: 'Crown', code: 'IRN' },
  { match: 'Aurelia', unit: 'Aureus', code: 'AUR' },
  { match: 'Sylvan', unit: 'Leaf', code: 'SYL' },
  { match: 'Valkor', unit: 'Thaler', code: 'VLK' },
  { match: 'Thalass', unit: 'Drachma', code: 'THL' },
  { match: 'Solari', unit: 'Sol', code: 'SOL' },
];

export function generateCurrencyIdentity(k: Kingdom): { name: string; code: string } {
  for (const s of SPECIAL_CURRENCY_UNITS) {
    if (k.name.includes(s.match)) {
      return { name: `${k.adjective} ${s.unit}`, code: s.code };
    }
  }
  const unit = CURRENCY_UNIT_BY_GOV[k.government] ?? 'Crown';
  const cleanAdj = k.adjective.replace(/[^a-zA-Z]/g, '').toUpperCase();
  const code = (cleanAdj.slice(0, 3) || k.id.toUpperCase().slice(0, 3)).padEnd(3, 'X');
  return { name: `${k.adjective} ${unit}`, code };
}

export function deriveEconomicStage(k: Kingdom, owned: Territory[]): EconomicStage {
  const subEra = k.techTree?.subEraIndex ?? k.techLevel * 3;
  const markets = k.infrastructure.markets;
  const factories = k.infrastructure.factories;
  const workshops = k.infrastructure.workshops;
  const urban = k.urbanization;
  const hasPort = owned.some((t) => t.isCoastal) && k.infrastructure.ports >= 1;

  if (subEra >= 26 && factories >= 2 && urban >= 45) return 'advanced_financial';
  if (subEra >= 18 && (factories >= 1 || workshops >= 3)) return 'industrial_economy';
  if (subEra >= 14 && markets >= 2 && (urban >= 24 || hasPort)) return 'banking_economy';
  if (subEra >= 10 && markets >= 1) return 'commercial_monetary';
  if (subEra >= 6 || markets >= 1) return 'metallic_currency';
  if (subEra >= 3) return 'commodity_money';
  if (subEra >= 2) return 'barter';
  return 'subsistence';
}

function mapEconomicStageToBankingStage(stage: EconomicStage): BankingStage {
  switch (stage) {
    case 'subsistence':
    case 'barter':
    case 'commodity_money':
      return 'moneylenders';
    case 'metallic_currency':
    case 'commercial_monetary':
      return 'merchant_guilds';
    case 'banking_economy':
      return 'commercial_banks';
    case 'industrial_economy':
      return 'central_bank';
    case 'advanced_financial':
      return 'global_financial_markets';
  }
}

function defaultRegimeForStage(stage: EconomicStage, k: Kingdom): CurrencyRegime {
  if (stage === 'subsistence' || stage === 'barter') return 'barter';
  if (stage === 'commodity_money') return 'commodity_backed';
  if (stage === 'metallic_currency' || stage === 'commercial_monetary') {
    return (k.stockpiles?.gold ?? k.resources.gold) >= (k.stockpiles?.silver ?? 40)
      ? 'gold_backed'
      : 'silver_backed';
  }
  if (stage === 'banking_economy') return 'mixed_reserve';
  if (stage === 'industrial_economy') return 'gold_backed';
  return 'fiat';
}

function pickIdeology(k: Kingdom): LivingEconomyState['ideology'] {
  if (k.ruler.personality === 'militaristic' || k.government === 'Military Junta' || k.government === 'Military Dictatorship') {
    return 'militarist';
  }
  if (k.ruler.personality === 'economic') return 'mercantilist';
  if (k.infrastructure.factories >= 1) return 'industrialist';
  if (k.government === 'One-Party State' || k.government === 'Dictatorship') return 'statist';
  if (k.government.includes('Republic')) return 'laissez_faire';
  return 'agrarian';
}

function createInitialOccupations(pop: number, k: Kingdom, avgWage: number): Record<OccupationId, OccupationState> {
  const wf = Math.max(6000, Math.round(pop * 0.56));
  const factories = k.infrastructure.factories;
  const mines = k.infrastructure.mines;
  const universities = k.infrastructure.universities;
  const hospitals = k.infrastructure.hospitals;
  const troops = Math.min(Math.round(wf * 0.14), k.military.infantry + k.military.cavalry + k.military.siege);

  const shares: Record<OccupationId, { label: string; pct: number; skill: 1 | 2 | 3; mult: number }> = {
    farmers: { label: 'Farmers', pct: 0.28, skill: 1, mult: 0.85 },
    ag_laborers: { label: 'Agricultural Laborers', pct: 0.14, skill: 1, mult: 0.65 },
    miners: { label: 'Miners', pct: clamp(0.03 + mines * 0.012, 0.02, 0.12), skill: 1, mult: 0.95 },
    factory_workers: { label: 'Factory Workers', pct: clamp(factories * 0.035, 0.005, 0.2), skill: 2, mult: 1.05 },
    craftsmen: { label: 'Craftsmen & Artisans', pct: clamp(0.08 + k.infrastructure.workshops * 0.015, 0.05, 0.16), skill: 2, mult: 1.15 },
    merchants: { label: 'Merchants & Traders', pct: clamp(0.04 + k.infrastructure.markets * 0.012, 0.03, 0.11), skill: 2, mult: 1.45 },
    transport_workers: { label: 'Transport & Sailors', pct: clamp(0.03 + k.infrastructure.ports * 0.01, 0.02, 0.09), skill: 1, mult: 0.95 },
    construction_workers: { label: 'Construction Workers', pct: 0.04, skill: 1, mult: 0.92 },
    teachers: { label: 'Teachers', pct: clamp(0.01 + universities * 0.008, 0.008, 0.04), skill: 2, mult: 1.2 },
    researchers: { label: 'Researchers', pct: clamp(0.003 + universities * 0.006, 0.002, 0.03), skill: 3, mult: 1.65 },
    doctors: { label: 'Doctors & Healers', pct: clamp(0.005 + hospitals * 0.007, 0.004, 0.03), skill: 3, mult: 1.7 },
    engineers: { label: 'Engineers & Architects', pct: clamp(0.006 + factories * 0.008 + k.techLevel * 0.002, 0.005, 0.04), skill: 3, mult: 1.8 },
    soldiers: { label: 'Soldiers', pct: clamp(troops / Math.max(1, wf), 0.02, 0.14), skill: 2, mult: 1.0 },
    civil_servants: { label: 'Civil Servants', pct: 0.025, skill: 2, mult: 1.18 },
    administrators: { label: 'Administrators & Judges', pct: 0.01, skill: 3, mult: 1.6 },
    domestic_workers: { label: 'Domestic Workers', pct: 0.045, skill: 1, mult: 0.6 },
    unemployed: { label: 'Unemployed', pct: 0.055, skill: 1, mult: 0 },
  };

  const out = {} as Record<OccupationId, OccupationState>;
  const keys = Object.keys(shares) as OccupationId[];
  for (const id of keys) {
    const meta = shares[id];
    const count = id === 'soldiers' ? troops : Math.max(100, Math.round(wf * meta.pct));
    out[id] = {
      id,
      label: meta.label,
      workforce: count,
      employed: id === 'unemployed' ? 0 : Math.round(count * 0.95),
      demand: id === 'unemployed' ? 0 : count,
      wageAnnual: id === 'unemployed' ? 0 : safeRound(avgWage * meta.mult, 4),
      skillTier: meta.skill,
    };
  }
  return out;
}

function createInitialHouseholds(pop: number, gdp: number): Record<HouseholdClassId, HouseholdClassState> {
  const totalHH = Math.max(2000, Math.round(pop / 4.5));
  const defs: Array<{ id: HouseholdClassId; label: string; share: number; incShare: number; taxRate: number; saveRate: number; prop: number }> = [
    { id: 'poor', label: 'Poor Households', share: 24, incShare: 8, taxRate: 0.05, saveRate: 0.01, prop: 12 },
    { id: 'working', label: 'Working Class', share: 42, incShare: 28, taxRate: 0.11, saveRate: 0.06, prop: 34 },
    { id: 'middle', label: 'Middle Class', share: 24, incShare: 30, taxRate: 0.15, saveRate: 0.14, prop: 65 },
    { id: 'wealthy', label: 'Wealthy Class', share: 8, incShare: 20, taxRate: 0.18, saveRate: 0.24, prop: 90 },
    { id: 'elite', label: 'Aristocracy & Elites', share: 2, incShare: 14, taxRate: 0.12, saveRate: 0.28, prop: 98 },
  ];
  const out = {} as Record<HouseholdClassId, HouseholdClassState>;
  for (const d of defs) {
    const income = safeRound(gdp * (d.incShare / 100), 0);
    const taxes = safeRound(income * d.taxRate, 0);
    const savings = safeRound(income * d.saveRate, 0);
    const consumption = Math.max(0, income - taxes - savings);
    out[d.id] = {
      id: d.id,
      label: d.label,
      sharePct: d.share,
      householdCount: Math.max(20, Math.round(totalHH * (d.share / 100))),
      annualIncome: income,
      annualConsumption: consumption,
      annualTaxes: taxes,
      annualSavings: savings,
      remainingBalance: income - consumption - taxes - savings,
      wealthStock: safeRound(income * (d.id === 'elite' ? 6 : d.id === 'wealthy' ? 4 : d.id === 'middle' ? 2 : 0.6), 0),
      debtStock: safeRound(income * (d.id === 'poor' ? 0.25 : d.id === 'working' ? 0.18 : 0.1), 0),
      livingStandard: d.id === 'elite' ? 92 : d.id === 'wealthy' ? 82 : d.id === 'middle' ? 64 : d.id === 'working' ? 46 : 24,
      housingAccess: d.prop,
      povertySharePct: d.id === 'poor' ? 78 : d.id === 'working' ? 18 : 0,
      wageArrears: 0,
      propertyOwnershipPct: d.prop,
    };
  }
  return out;
}

function createInitialBusinesses(k: Kingdom, owned: Territory[], gdp: number): Record<BusinessSectorId, BusinessSectorState> {
  const defs: Array<{ id: BusinessSectorId; label: string; firms: number; soe: number; revShare: number; emp: number }> = [
    { id: 'farms', label: 'Farms & Estates', firms: Math.max(12, owned.length * 10 + k.infrastructure.farms * 6), soe: 0, revShare: 0.26, emp: Math.round(k.population * 0.2) },
    { id: 'mines', label: 'Mining Operations', firms: Math.max(2, k.infrastructure.mines * 3), soe: k.infrastructure.mines >= 2 ? 1 : 0, revShare: 0.1, emp: Math.round(k.population * 0.03) },
    { id: 'workshops', label: 'Craft Workshops', firms: Math.max(6, k.infrastructure.workshops * 6 + owned.length * 3), soe: 0, revShare: 0.11, emp: Math.round(k.population * 0.05) },
    { id: 'factories', label: 'Industrial Factories', firms: k.infrastructure.factories * 3, soe: 0, revShare: k.infrastructure.factories > 0 ? 0.12 : 0.01, emp: Math.round(k.population * 0.02 * Math.max(0.2, k.infrastructure.factories)) },
    { id: 'merchants', label: 'Merchant Companies', firms: Math.max(4, k.infrastructure.markets * 5), soe: 0, revShare: 0.1, emp: Math.round(k.population * 0.03) },
    { id: 'shipping', label: 'Shipping & Caravans', firms: Math.max(2, k.infrastructure.ports * 3 + k.infrastructure.roads), soe: 0, revShare: 0.05, emp: Math.round(k.population * 0.02) },
    { id: 'construction', label: 'Construction Guilds', firms: Math.max(2, owned.length * 2), soe: 0, revShare: 0.06, emp: Math.round(k.population * 0.025) },
    { id: 'banks', label: 'Banks & Lenders', firms: Math.max(1, k.techLevel >= 4 ? 2 : 1), soe: k.techLevel >= 6 ? 1 : 0, revShare: 0.04, emp: Math.round(k.population * 0.005) },
    { id: 'insurance', label: 'Insurance Houses', firms: k.techLevel >= 5 ? 2 : 0, soe: 0, revShare: k.techLevel >= 5 ? 0.02 : 0, emp: Math.round(k.population * 0.002) },
    { id: 'retail', label: 'Retail & Bazaars', firms: Math.max(8, k.infrastructure.markets * 7), soe: 0, revShare: 0.07, emp: Math.round(k.population * 0.035) },
    { id: 'energy', label: 'Energy & Timber Guilds', firms: Math.max(2, owned.length), soe: k.techLevel >= 7 ? 1 : 0, revShare: 0.03, emp: Math.round(k.population * 0.01) },
    { id: 'services', label: 'Civic & Professional Services', firms: Math.max(3, k.infrastructure.universities * 2 + k.infrastructure.hospitals * 2), soe: 1, revShare: 0.04, emp: Math.round(k.population * 0.02) },
  ];
  const out = {} as Record<BusinessSectorId, BusinessSectorState>;
  for (const d of defs) {
    const rev = safeRound(gdp * d.revShare, 0);
    const payroll = safeRound(rev * 0.44, 0);
    const inputCost = safeRound(rev * 0.28, 0);
    const maint = safeRound(rev * 0.08, 0);
    const taxes = safeRound(rev * 0.08, 0);
    const expenses = payroll + inputCost + maint + taxes;
    out[d.id] = {
      id: d.id,
      label: d.label,
      firmCount: d.firms,
      stateOwnedCount: Math.min(d.firms, d.soe),
      employees: Math.max(0, d.emp),
      capacity: Math.max(100, safeRound(rev * 1.2, 0)),
      capacityUtilizationPct: 78,
      payroll,
      inputCost,
      maintenanceCost: maint,
      revenue: rev,
      expenses,
      taxes,
      profit: rev - expenses,
      debt: safeRound(rev * 0.12, 0),
      assets: safeRound(rev * 2.2, 0),
      inventoryValue: safeRound(rev * 0.25, 0),
      bankruptciesThisYear: 0,
      newFirmsThisYear: 0,
    };
  }
  return out;
}

function createInitialCommodities(k: Kingdom, gdp: number): Record<CommodityCategoryId, CommodityMarketEntry> {
  const defs: Array<{ id: CommodityCategoryId; label: string; basePrice: number; share: number; inv: number }> = [
    { id: 'food', label: 'Food & Grain', basePrice: 4, share: 0.24, inv: Math.max(200, Math.round(k.food)) },
    { id: 'raw_materials', label: 'Raw Materials', basePrice: 12, share: 0.12, inv: Math.max(80, Math.round(k.resources.iron + k.resources.timber)) },
    { id: 'construction_materials', label: 'Construction Materials', basePrice: 9, share: 0.09, inv: Math.max(80, Math.round(k.resources.stone + k.resources.timber)) },
    { id: 'energy', label: 'Fuel & Energy', basePrice: 14, share: 0.08, inv: Math.max(60, Math.round(k.resources.coal + 80)) },
    { id: 'industrial_goods', label: 'Industrial Goods', basePrice: 22, share: 0.12, inv: Math.max(40, k.infrastructure.workshops * 25 + k.infrastructure.factories * 60) },
    { id: 'weapons', label: 'Arms & Equipment', basePrice: 28, share: 0.07, inv: Math.max(30, k.infrastructure.workshops * 15 + 25) },
    { id: 'medicine', label: 'Medicine & Remedies', basePrice: 25, share: 0.05, inv: Math.max(25, k.infrastructure.hospitals * 20 + 20) },
    { id: 'clothing', label: 'Clothing & Textiles', basePrice: 10, share: 0.09, inv: Math.max(60, Math.round(k.population / 2000)) },
    { id: 'luxury_goods', label: 'Spices & Luxuries', basePrice: 32, share: 0.05, inv: Math.max(20, Math.round(k.resources.spices + 20)) },
    { id: 'services', label: 'Trade & Services', basePrice: 16, share: 0.09, inv: 0 },
  ];
  const out = {} as Record<CommodityCategoryId, CommodityMarketEntry>;
  for (const d of defs) {
    const qty = Math.max(20, safeRound((gdp * d.share) / d.basePrice, 0));
    out[d.id] = {
      id: d.id,
      label: d.label,
      basePrice: d.basePrice,
      price: d.basePrice,
      domesticProduction: qty,
      imports: safeRound(qty * 0.12, 0),
      exports: safeRound(qty * 0.14, 0),
      inventory: d.inv,
      householdDemand: safeRound(qty * 0.62, 0),
      industrialDemand: safeRound(qty * 0.24, 0),
      governmentDemand: safeRound(qty * 0.12, 0),
      totalSupply: safeRound(qty * 1.12, 0),
      totalDemand: safeRound(qty * 0.98, 0),
      shortagePct: 0,
      priceChangePct: 0,
      transportCostPct: Math.max(2, 14 - k.infrastructure.roads * 2),
    };
  }
  return out;
}

/**
 * Shared energy calculation used by both initialization and annual stepping
 * so baseline GDP and Year-1 GDP use identical accounting definitions.
 */
function computeEnergySnapshot(
  k: Kingdom,
  owned: Territory[],
  stock: Partial<Record<ResourceIdExtended, number>>,
  consumeFuel: boolean,
  prevPollution = 6
): EnergySystemState {
  const subEra = k.techTree?.subEraIndex ?? k.techLevel * 3;
  const coalAvail = stock.coal ?? k.resources.coal;
  const oilAvail = stock.petroleum ?? 0;
  const gasAvail = stock.natural_gas ?? 0;
  const timberAvail = stock.timber ?? k.resources.timber;
  const hasRiver = owned.some((t) => t.hasRiver);

  let primarySource: EnergySourceId = 'firewood';
  if (subEra >= 26 && (k.militaryExtended?.nuclearProgram === 'energy' || k.militaryExtended?.nuclearProgram === 'deterrent') && (stock.uranium ?? 0) > 2) {
    primarySource = 'nuclear';
  } else if (subEra >= 23 && oilAvail > 10) {
    primarySource = 'oil';
  } else if (subEra >= 24 && gasAvail > 10) {
    primarySource = 'natural_gas';
  } else if (subEra >= 18 && coalAvail > 10) {
    primarySource = 'coal';
  } else if (subEra >= 12 && hasRiver) {
    primarySource = 'hydropower';
  } else if (subEra >= 8) {
    primarySource = 'charcoal';
  }

  const demandUnits = Math.max(
    40,
    safeRound(k.population / 3400 + k.infrastructure.factories * 48 + k.infrastructure.workshops * 14 + k.infrastructure.hospitals * 12, 0)
  );
  let fuelBonus = 1.0;
  if (primarySource === 'coal') {
    if (consumeFuel) {
      const used = Math.min(coalAvail, Math.max(1, Math.round(demandUnits * 0.14)));
      stock.coal = Math.max(0, coalAvail - used);
      k.resources.coal = stock.coal;
    }
    fuelBonus = coalAvail > 12 ? 1.12 : 0.72;
  } else if (primarySource === 'oil') {
    if (consumeFuel) {
      const used = Math.min(oilAvail, Math.max(1, Math.round(demandUnits * 0.1)));
      stock.petroleum = Math.max(0, oilAvail - used);
    }
    fuelBonus = oilAvail > 10 ? 1.24 : 0.75;
  } else if (primarySource === 'firewood' || primarySource === 'charcoal') {
    if (consumeFuel) {
      const used = Math.min(timberAvail, Math.max(1, Math.round(demandUnits * 0.08)));
      stock.timber = Math.max(0, timberAvail - used);
      k.resources.timber = stock.timber;
    }
    fuelBonus = timberAvail > 15 ? 0.98 : 0.76;
  } else if (primarySource === 'nuclear') {
    fuelBonus = 1.35;
  }
  const capacityUnits = Math.max(60, safeRound(demandUnits * 1.08 * fuelBonus, 0));
  const productionUnits = Math.min(capacityUnits, safeRound(demandUnits * fuelBonus, 0));
  const shortagePct =
    productionUnits >= demandUnits
      ? 0
      : clamp(safeRound(((demandUnits - productionUnits) / Math.max(1, demandUnits)) * 100, 1), 0, 80);
  const pricePerUnit = clamp(
    safeRound((primarySource === 'oil' ? 18 : primarySource === 'coal' ? 12 : 8) * (1 + shortagePct / 80), 1),
    3,
    60
  );
  const pollutionIndex = clamp(
    safeRound(
      prevPollution * 0.85 +
        (primarySource === 'coal' ? 35 : primarySource === 'oil' ? 28 : 4) * 0.15 +
        k.infrastructure.factories * 1.2,
      0
    ),
    2,
    98
  );
  const gridCoveragePct =
    subEra >= 22
      ? clamp(safeRound(35 + k.infrastructure.factories * 11 + k.urbanization * 0.4, 0), 10, 99)
      : subEra >= 18
      ? clamp(safeRound(10 + k.infrastructure.factories * 8, 0), 0, 45)
      : 0;
  return {
    primarySource,
    capacityUnits,
    productionUnits,
    demandUnits,
    shortagePct,
    pricePerUnit,
    pollutionIndex,
    gridCoveragePct,
    sourceMixPct: {
      [primarySource]: primarySource === 'nuclear' ? 55 : 70,
      ...(hasRiver ? { hydropower: 15 } : {}),
      ...(subEra >= 29 ? { solar: 10, wind: 10 } : { firewood: 15 }),
    },
  };
}

/**
 * Shared real sector value-added computation used identically in both
 * initializeLivingEconomy and stepLivingEconomy to eliminate Year-1 GDP jumps.
 */
function computeSectorValueAdded(params: {
  k: Kingdom;
  owned: Territory[];
  stock: Partial<Record<ResourceIdExtended, number>>;
  energy: EnergySystemState;
  soilHealthPct: number;
  infraConditionPct: number;
  institutionalEfficiency: number;
  strikeActive: boolean;
  famine: boolean;
  civilWarTaxPenalty: number;
  sanctionMult: number;
  activeTradePartners: number;
  constructionSpend: number;
  activeConstructionCount: number;
  creditCrunchFactor: number;
}) {
  const {
    k,
    owned,
    stock,
    energy,
    soilHealthPct,
    infraConditionPct,
    institutionalEfficiency,
    strikeActive,
    famine,
    civilWarTaxPenalty,
    sanctionMult,
    activeTradePartners,
    constructionSpend,
    activeConstructionCount,
    creditCrunchFactor,
  } = params;

  const strikePenalty = strikeActive ? 0.85 : 1.0;
  const energyPenalty = 1 - energy.shortagePct / 190;
  const infraMult = 0.65 + (clamp(infraConditionPct, 20, 100) / 100) * 0.4;
  const eduFactor = 0.85 + (k.society?.educationIndex ?? 30) / 140;
  const techFactor = 0.8 + k.techLevel * 0.14;
  const corrDrag = Math.max(0.52, 1 - k.corruption / 140);
  const instDrag = 0.78 + (institutionalEfficiency / 100) * 0.3;
  const envMult = 0.78 + (soilHealthPct / 100) * 0.25;
  const prodMult = strikePenalty * energyPenalty * infraMult * eduFactor * corrDrag * instDrag * civilWarTaxPenalty * creditCrunchFactor;

  const agriProd = Math.max(
    180,
    safeRound(
      (k.population / 760) *
        (1 + k.infrastructure.farms * 0.22) *
        envMult *
        (famine ? 0.56 : 1.0) *
        (0.85 + k.techLevel * 0.08) *
        strikePenalty *
        (0.75 + infraMult * 0.25),
      0
    )
  );
  const miningProd = Math.max(
    60,
    safeRound(
      (owned.filter((t) => (t.deposits?.some((d) => d.discovered) ?? false)).length * 48 + k.infrastructure.mines * 75) *
        prodMult *
        (0.8 + k.techLevel * 0.1),
      0
    )
  );
  const inputIronAvail = stock.iron ?? k.resources.iron;
  const inputCoalAvail = stock.coal ?? k.resources.coal;
  const mfgInputFactor = inputIronAvail > 5 ? (inputCoalAvail > 5 || k.techLevel < 6 ? 1.0 : 0.78) : 0.62;
  const mfgProd = Math.max(
    80,
    safeRound(
      (k.infrastructure.workshops * 130 + k.infrastructure.factories * 340 + k.population / 1200) *
        mfgInputFactor *
        prodMult *
        techFactor,
      0
    )
  );
  const constructionProd = Math.max(40, safeRound(constructionSpend * 0.8 + k.population / 2200 + activeConstructionCount * 45, 0));
  const energyValueAdded = Math.max(40, safeRound(energy.productionUnits * energy.pricePerUnit * 0.25, 0));
  const servicesProd = Math.max(
    120,
    safeRound(
      (k.infrastructure.markets * 110 + k.infrastructure.ports * 95 + k.infrastructure.universities * 85 + k.infrastructure.hospitals * 70 + k.population / 1100) *
        (0.8 + activeTradePartners * 0.06) *
        sanctionMult *
        prodMult,
      0
    )
  );

  const realGdp = Math.max(
    450,
    safeRound(agriProd + miningProd + mfgProd + constructionProd + energyValueAdded + servicesProd, 0)
  );

  return {
    agriProd,
    miningProd,
    mfgProd,
    constructionProd,
    energyValueAdded,
    servicesProd,
    realGdp,
    strikePenalty,
    energyPenalty,
    infraMult,
    prodMult,
  };
}

function computeBaselineEmploymentPct(k: Kingdom, crisisActive: boolean, famine: boolean, recessionActive: boolean): number {
  return clamp(
    0.88 +
      (k.infrastructure.factories * 0.015 + k.infrastructure.markets * 0.01 + k.infrastructure.workshops * 0.008) -
      (crisisActive ? 0.09 : 0) -
      (famine ? 0.06 : 0) -
      (recessionActive ? 0.07 : 0),
    0.62,
    0.975
  );
}

function createInitialEnergy(k: Kingdom, owned: Territory[]): EnergySystemState {
  const baseStock: Partial<Record<ResourceIdExtended, number>> = {
    coal: k.stockpiles?.coal ?? k.resources.coal,
    petroleum: k.stockpiles?.petroleum ?? 0,
    natural_gas: k.stockpiles?.natural_gas ?? 0,
    timber: k.stockpiles?.timber ?? k.resources.timber,
    uranium: k.stockpiles?.uranium ?? 0,
  };
  return computeEnergySnapshot(k, owned, baseStock, false, 6);
}

/**
 * Grounded economic foundation derived strictly from physical assets, terrain, population,
 * resources, and buildings (Part 3 & Part 28 migration). Never invents unexplained wealth.
 */
export function initializeLivingEconomy(
  k: Kingdom,
  owned: Territory[],
  worldYear: number,
  options?: { isMigration?: boolean }
): LivingEconomyState {
  const stage = deriveEconomicStage(k, owned);
  const { name: currencyName, code: currencyCode } = generateCurrencyIdentity(k);
  const regime = defaultRegimeForStage(stage, k);
  const bankingStage = mapEconomicStageToBankingStage(stage);

  // Physical wealth derived from actual land, fertile acreage, buildings, livestock/grain, and metals
  const landValue = owned.reduce(
    (s, t) =>
      s +
      (t.terrain === 'fertile' ? 1800 : t.terrain === 'plains' ? 1200 : t.terrain === 'forest' ? 1000 : t.terrain === 'hills' ? 950 : 700) *
        (1 + t.development * 0.2),
    0
  );
  const infraValue =
    k.infrastructure.farms * 420 +
    k.infrastructure.roads * 380 +
    k.infrastructure.markets * 550 +
    k.infrastructure.workshops * 580 +
    k.infrastructure.mines * 620 +
    k.infrastructure.fortifications * 700 +
    k.infrastructure.ports * 760 +
    k.infrastructure.universities * 980 +
    k.infrastructure.hospitals * 920 +
    k.infrastructure.factories * 1350;
  const inventoryValue =
    k.food * 2 +
    k.resources.iron * 12 +
    k.resources.timber * 6 +
    k.resources.stone * 5 +
    k.resources.gold * 40 +
    k.resources.coal * 10;
  const physicalWealth = safeRound(landValue + infraValue + inventoryValue, 0);

  // Initial GDP calculated with the exact same real sector value-added model as stepLivingEconomy
  const initStock: Partial<Record<ResourceIdExtended, number>> = {
    coal: k.stockpiles?.coal ?? k.resources.coal,
    iron: k.stockpiles?.iron ?? k.resources.iron,
    petroleum: k.stockpiles?.petroleum ?? 0,
    natural_gas: k.stockpiles?.natural_gas ?? 0,
    timber: k.stockpiles?.timber ?? k.resources.timber,
    uranium: k.stockpiles?.uranium ?? 0,
  };
  const initEnergy = computeEnergySnapshot(k, owned, initStock, false, 6);
  const initSoilHealth = clamp(92 - owned.length * 1.5, 50, 100);
  const initInfraCondition = 86;
  const initInstEff = k.institutions?.institutions?.length
    ? Math.round(k.institutions.institutions.reduce((s, r) => s + r.efficiency, 0) / k.institutions.institutions.length)
    : 58;
  const initVA = computeSectorValueAdded({
    k,
    owned,
    stock: initStock,
    energy: initEnergy,
    soilHealthPct: initSoilHealth,
    infraConditionPct: initInfraCondition,
    institutionalEfficiency: initInstEff,
    strikeActive: Boolean(k.society?.activeStrike),
    famine: false,
    civilWarTaxPenalty: 1.0,
    sanctionMult: 1.0,
    activeTradePartners: 0,
    constructionSpend: 0,
    activeConstructionCount: 0,
    creditCrunchFactor: 1.0,
  });
  const gdp = initVA.realGdp;

  // If creating a fresh non-migrated world, derive modest grounded base money from actual reserves & economy stage
  const existingTreasury = Math.max(0, safeRound(k.treasury, 0));
  const goldRes = Math.max(0, safeRound(k.stockpiles?.gold ?? k.resources.gold, 0));
  const silverRes = Math.max(0, safeRound(k.stockpiles?.silver ?? Math.round(goldRes * 0.9 + 20), 0));
  const baseMoney = Math.max(
    existingTreasury,
    safeRound(
      stage === 'subsistence' || stage === 'barter'
        ? existingTreasury
        : existingTreasury + gdp * 0.22 + (goldRes * 12 + silverRes * 6) * 0.4,
      0
    )
  );
  const bankMultiplier =
    bankingStage === 'global_financial_markets'
      ? 2.8
      : bankingStage === 'central_bank'
      ? 2.1
      : bankingStage === 'commercial_banks'
      ? 1.55
      : 1.15;
  const moneySupplyM1 = safeRound(baseMoney * (bankingStage === 'moneylenders' ? 1.05 : 1.35), 0);
  const moneySupplyM2 = safeRound(moneySupplyM1 * bankMultiplier, 0);
  const initialDeposits = Math.max(0, moneySupplyM2 - baseMoney);
  const initialLoans = bankingStage === 'moneylenders' ? safeRound(initialDeposits * 0.3, 0) : safeRound(initialDeposits * 0.58, 0);
  const initialAvgWage = Math.max(0.08, safeRound((gdp * 0.42) / Math.max(1000, k.population * 0.5), 4));

  const backingMetalValue = regime === 'gold_backed' ? goldRes * 40 : regime === 'silver_backed' ? silverRes * 24 : regime === 'mixed_reserve' ? goldRes * 32 + silverRes * 18 : k.food * 2;
  const backingRatio =
    regime === 'fiat' || regime === 'barter'
      ? 0
      : clamp(safeRound((backingMetalValue / Math.max(1, baseMoney)) * 100, 1), 15, 200);

  const currency: CurrencySystemState = {
    name: currencyName,
    code: currencyCode,
    regime,
    stage,
    goldReserves: goldRes,
    silverReserves: silverRes,
    commodityBackingResource: 'food',
    commodityReservesBacking: safeRound(k.food * 0.5, 0),
    backingRatioPct: backingRatio,
    baseMoney,
    moneySupplyM1,
    moneySupplyM2,
    mintedThisYear: 0,
    mintingCostAnnual: 0,
    cbIssuanceThisYear: 0,
    velocity: safeRound(gdp / Math.max(1, moneySupplyM2), 2),
    confidenceIndex: clamp(safeRound(58 + k.stability * 0.25 + (stage === 'subsistence' ? -10 : 8), 0), 20, 95),
    credibilityIndex: clamp(safeRound(55 + k.techLevel * 3 - k.corruption * 0.3, 0), 15, 95),
    purchasingPowerIndex: 100,
    exchangeRate: 1.0,
    pegTarget: null,
    pegFailed: false,
    inflationRate: safeNum(k.economy?.inflationRate, 1.8),
    deflationActive: false,
    crisisActive: false,
    redenominationCount: 0,
    lastReformYear: worldYear,
    cpi: 100,
    ppi: 100,
    importCostMultiplier: 1.0,
    foreignReserves: safeRound(existingTreasury * 0.25, 0),
    hyperinflationActive: false,
  };

  const wf = Math.max(6000, Math.round(k.population * 0.56));
  const initEmpPct = computeBaselineEmploymentPct(k, false, false, false);
  const initialEmployed = Math.round(wf * initEmpPct);
  const unemployedCount = Math.max(0, wf - initialEmployed);
  const initialUnempPct = clamp(safeRound((unemployedCount / Math.max(1, wf)) * 100, 1), 1.8, 30.0);

  const labor: LaborMarketState = {
    totalWorkforce: wf,
    employedCount: initialEmployed,
    unemployedCount,
    unemploymentRate: initialUnempPct,
    averageWage: initialAvgWage,
    minimumWage: safeRound(initialAvgWage * 0.55, 4),
    wageGrowthPct: 1.2,
    unpaidWagesBacklog: 0,
    strikeActive: Boolean(k.society?.activeStrike),
    unionStrength: k.techLevel >= 6 ? 38 : 12,
    workplaceConditions: clamp(45 + k.infrastructure.hospitals * 6 + k.techLevel * 3, 20, 95),
    retirementPensionRate: k.techLevel >= 6 ? 10 : 0,
    costOfLivingIndex: 100,
    occupations: createInitialOccupations(k.population, k, initialAvgWage),
  };

  const initialDebt = safeNum(k.economy?.publicDebt, Math.round(gdp * (bankingStage === 'moneylenders' ? 0.04 : 0.1)));
  const activeLoans: LoanRecord[] = [];
  if (initialDebt > 0) {
    activeLoans.push({
      id: `loan_init_${k.id}_${worldYear}`,
      lender: bankingStage === 'moneylenders' ? 'Merchant Syndicate' : `${k.name} Commercial Banks`,
      borrower: `${k.name} Treasury`,
      principal: initialDebt,
      outstanding: initialDebt,
      interestRatePct: safeNum(k.economy?.policyInterestRate, 5.0),
      maturityYear: worldYear + 12,
      collateralType: 'Future Tax Revenue',
      defaultRiskPct: 8,
    });
  }

  const banking: BankingSystemState = {
    commercialBanksCount:
      bankingStage === 'moneylenders' ? 0 : bankingStage === 'merchant_guilds' ? 1 : bankingStage === 'commercial_banks' ? 3 : 6,
    deposits: initialDeposits,
    loansOutstanding: Math.max(initialLoans, initialDebt),
    reserves: safeRound(initialDeposits * 0.18, 0),
    reserveRatioPct: 18,
    badLoanPct: 2.5,
    depositInsuranceActive: bankingStage === 'global_financial_markets',
    bankRunRiskPct: 4,
    bankFailuresThisYear: 0,
    creditCrunchActive: false,
    centralBankEstablished: bankingStage === 'central_bank' || bankingStage === 'global_financial_markets',
    centralBankIndependence: k.government.includes('Republic') ? 68 : 34,
    policyInterestRatePct: safeNum(k.economy?.policyInterestRate, 4.5),
    domesticBonds: safeRound(initialDebt * 0.72, 0),
    foreignBonds: safeRound(initialDebt * 0.28, 0),
    sovereignYieldPct: 5.0,
    avgMaturityYears: 10,
    lastLoanIssueYear: worldYear,
    activeLoans,
    bankCapital: Math.max(120, safeRound(initialDeposits * 0.14, 0)),
    nonPerformingLoans: safeRound(Math.max(initialLoans, initialDebt) * 0.025, 0),
    interestIncome: 0,
    interestExpense: 0,
    creditGrowthPct: 2.0,
    bailoutCostThisYear: 0,
    emergencyLiquidityThisYear: 0,
  };

  const budget: GovernmentBudgetState = {
    tariffRatePct: 8,
    businessTaxRatePct: clamp(safeRound(k.taxRate * 0.9, 0), 5, 35),
    salesTaxRatePct: stage === 'subsistence' ? 0 : 4,
    propertyTaxRatePct: stage === 'subsistence' ? 0 : 2,
    educationBudgetPct: 10,
    welfareBudgetPct: k.techLevel >= 6 ? 12 : 3,
    antiCorruptionBudgetPct: 3,
    subsidyBudgetPct: 3,
    revenue: {
      incomeTax: 0,
      businessTax: 0,
      landTax: 0,
      propertyTax: 0,
      tradeTariffs: 0,
      customsDuties: 0,
      resourceRoyalties: 0,
      miningTax: 0,
      salesTax: 0,
      soeProfits: 0,
      feesLicenses: 0,
      total: 0,
    },
    expenditure: {
      civilServants: 0,
      militaryPayroll: 0,
      militaryEquipment: 0,
      education: 0,
      healthcare: 0,
      infrastructureMaint: 0,
      infrastructureBuild: 0,
      securityJustice: 0,
      diplomacy: 0,
      welfarePensions: 0,
      research: 0,
      subsidies: 0,
      disasterRelief: 0,
      administration: 0,
      debtInterest: 0,
      total: 0,
    },
    primaryBalance: 0,
    overallBalance: 0,
    financingIssued: 0,
    arrearsAccumulated: 0,
    debtToGdpPct: safeRound((initialDebt / Math.max(1, gdp)) * 100, 1),
    debtServicingRatioPct: 0,
  };

  const housingStock = Math.max(2000, Math.round((k.population / 4.5) * 1.03));
  const housingDemand = Math.max(2000, Math.round(k.population / 4.5));
  const housing: HousingPropertyState = {
    housingStock,
    housingDemand,
    shortagePct: 0,
    avgRentAnnual: safeRound(initialAvgWage * 0.22 * 4.5, 2),
    propertyPriceIndex: 100,
    overcrowdingPct: clamp(Math.round(k.urbanization * 0.35), 4, 55),
    homeownershipRatePct: clamp(68 - Math.round(k.urbanization * 0.4), 22, 85),
    constructionRatePct: 2.0,
  };

  const welfare: WelfareInsuranceState = {
    insuranceFirmsCount: k.techLevel >= 5 ? Math.max(1, k.infrastructure.markets) : 0,
    premiumsCollected: 0,
    claimsPaid: 0,
    pensionObligations: 0,
    pensionFundBalance: safeRound(initialDeposits * 0.08, 0),
    unemploymentBenefitsPaid: 0,
    socialAssistancePaid: 0,
    coveragePct: k.techLevel >= 6 ? 38 : k.techLevel >= 4 ? 12 : 0,
  };

  const corruption: CorruptionBlackMarketState = {
    corruptionDivertedRevenue: 0,
    taxEvasionPct: clamp(safeRound(k.corruption * 0.45, 1), 2, 45),
    embezzlementAmount: 0,
    briberyIndex: clamp(k.corruption, 5, 95),
    blackMarketSharePct: clamp(safeRound(k.corruption * 0.22, 1), 1, 30),
    smugglingLosses: 0,
    environmentalDegradationPct: clamp(k.infrastructure.factories * 6 + k.infrastructure.mines * 3, 2, 85),
    soilHealthPct: clamp(92 - owned.length * 1.5, 50, 100),
    forestCoverPct: clamp(owned.filter((t) => t.terrain === 'forest').length * 14 + 42, 20, 95),
    antiCorruptionEfforts: clamp(45 - k.corruption * 0.3, 10, 90),
  };

  const trade: InternationalTradeState = {
    exportsTotal: safeRound(gdp * 0.14, 0),
    importsTotal: safeRound(gdp * 0.12, 0),
    tradeBalance: safeRound(gdp * 0.02, 0),
    shippingCapacity: Math.max(100, k.infrastructure.ports * 180 + k.infrastructure.roads * 90),
    transportCostIndex: clamp(135 - k.infrastructure.roads * 12 - k.infrastructure.ports * 10, 55, 160),
    piracyLosses: 0,
    foreignDirectInvestmentIn: 0,
    foreignDirectInvestmentOut: 0,
    externalDebt: safeRound(initialDebt * 0.28, 0),
    foreignAssets: safeRound(existingTreasury * 0.25, 0),
    partnerFlows: [],
  };

  const ec: LivingEconomyState = {
    schemaVersion: 3,
    stage,
    ideology: pickIdeology(k),
    gdp,
    realGdp: gdp,
    gdpGrowthPct: 0,
    gdpPerCapita: safeRound(gdp / Math.max(1, k.population / 1000), 1),
    valueAddedBySector: {
      agriculture: initVA.agriProd,
      mining: initVA.miningProd,
      manufacturing: initVA.mfgProd,
      construction: initVA.constructionProd,
      energy: initVA.energyValueAdded,
      services: initVA.servicesProd,
    },
    physicalWealth,
    monetaryWealth: existingTreasury + initialDeposits,
    povertyRatePct: 24,
    middleClassSharePct: 24,
    giniCoefficient: safeNum(k.society?.inequalityGini, 38),
    infrastructureConditionPct: initInfraCondition,
    currency,
    households: createInitialHouseholds(k.population, gdp),
    labor,
    businesses: createInitialBusinesses(k, owned, gdp),
    commodities: createInitialCommodities(k, gdp),
    constructionQueue: [],
    budget,
    banking,
    energy: initEnergy,
    housing,
    welfare,
    corruption,
    trade,
    recentLedger: [],
    archivedTotals: createEmptyArchivedTotals(),
    lastAudit: {
      year: worldYear,
      govOpeningBalance: existingTreasury,
      govRevenue: 0,
      govExpenditure: 0,
      govFinancingNet: 0,
      govClosingBalance: existingTreasury,
      govReconciliationDelta: 0,
      businessProfitDelta: 0,
      householdBalanceDelta: 0,
      loanAssetLiabilityDelta: 0,
      negativeInventoryCount: 0,
      hasNonFiniteValue: false,
      allInvariantsValid: true,
      warnings: [],
    },
    activeShocks: [],
    history: [
      {
        year: worldYear,
        gdp,
        gdpPerCapita: safeRound(gdp / Math.max(1, k.population / 1000), 1),
        realGrowthPct: 0,
        inflationRate: currency.inflationRate,
        unemploymentRate: labor.unemploymentRate,
        treasury: existingTreasury,
        publicDebt: initialDebt,
        revenue: 0,
        expenditure: 0,
        moneySupplyM2,
        exchangeRate: 1.0,
        gini: safeNum(k.society?.inequalityGini, 38),
        povertyPct: 24,
      },
    ],
    lastProcessedYear: worldYear,
    recordedEconomicEvents: [],
  };

  recordTransaction(ec, {
    year: worldYear,
    kingdomId: k.id,
    type: 'migration_opening',
    payer: options?.isMigration ? 'Legacy Save Migration' : 'Founding Charter Inventory',
    receiver: `${k.name} Treasury`,
    amount: existingTreasury,
    currency: currencyCode,
    explanation: options?.isMigration
      ? `Migrated existing treasury (${existingTreasury.toLocaleString()}) without inventing money; physical assets valued at ${physicalWealth.toLocaleString()}.`
      : `Opening charter balance derived from land, buildings, and reserves (physical wealth ${physicalWealth.toLocaleString()}).`,
    countsAsGdp: false,
  });

  k.economyV2 = ec;
  return ec;
}

export function ensureLivingEconomy(
  k: Kingdom,
  owned: Territory[],
  worldYear: number,
  options?: { isMigration?: boolean }
): LivingEconomyState {
  if (!k.economyV2 || k.economyV2.schemaVersion !== 3 || !k.economyV2.currency || !k.economyV2.budget) {
    return initializeLivingEconomy(k, owned, worldYear, options);
  }
  return k.economyV2;
}

/**
 * Queues a real infrastructure construction project consuming timber, stone, iron, labor, and money over time.
 * Never grants an instant free tier increase!
 */
export function queueConstructionProject(
  world: WorldState,
  k: Kingdom,
  type: InfrastructureType
): { ok: boolean; note: string; project?: ConstructionProject } {
  const owned = world.territories.filter((t) => t.ownerId === k.id);
  const ec = ensureLivingEconomy(k, owned, world.year);
  const info = INFRASTRUCTURE_INFO[type];
  const mat = INFRASTRUCTURE_MATERIALS[type];
  if (!info || !mat) return { ok: false, note: 'Unknown infrastructure type.' };
  if (k.techLevel < info.minAge) return { ok: false, note: `Requires Age ${info.minAge} (${info.label}).` };
  if (type === 'ports' && !owned.some((t) => t.isCoastal)) {
    return { ok: false, note: 'Ports require coastal territory.' };
  }
  if (ec.constructionQueue.some((p) => p.type === type)) {
    return { ok: false, note: `${info.label} project already under construction.` };
  }
  const upfrontDeposit = Math.round(mat.goldCost * 0.25);
  if (k.treasury < upfrontDeposit) {
    return { ok: false, note: `Insufficient treasury (needs ${upfrontDeposit}g deposit for ${info.label}).` };
  }

  const project: ConstructionProject = {
    id: `proj_${k.id}_${type}_${world.year}`,
    type,
    targetTier: k.infrastructure[type] + 1,
    startedYear: world.year,
    totalMoneyCost: mat.goldCost,
    paidSoFar: upfrontDeposit,
    progressPct: 0,
    requiredTimber: mat.timber,
    requiredStone: mat.stone,
    requiredIron: mat.iron,
    consumedTimber: 0,
    consumedStone: 0,
    consumedIron: 0,
    laborRequired: mat.labor,
    laborAssigned: Math.min(mat.labor, Math.round(ec.labor.totalWorkforce * 0.08)),
  };

  k.treasury = Math.max(0, safeRound(k.treasury - upfrontDeposit, 0));
  recordTransaction(ec, {
    year: world.year,
    kingdomId: k.id,
    type: 'infrastructure_build',
    payer: `${k.name} Treasury`,
    receiver: 'Construction Guilds',
    amount: upfrontDeposit,
    resource: 'construction_materials',
    explanation: `Initial 25% contract deposit for ${info.label} (Tier ${project.targetTier}).`,
    countsAsGdp: true,
  });
  ec.constructionQueue.push(project);
  return {
    ok: true,
    note: `Commissioned ${info.label} Tier ${project.targetTier} (${upfrontDeposit} ${ec.currency.code} deposit; requires ${mat.timber} timber, ${mat.stone} stone, ${mat.iron} iron).`,
    project,
  };
}

/**
 * Sovereign Bond Issuance (Domestic/Foreign) — always creates both cash proceeds and debt liability.
 */
export function issueGovernmentBonds(
  world: WorldState,
  k: Kingdom,
  amount: number,
  source: 'domestic' | 'foreign' = 'domestic'
): { ok: boolean; note: string; issued: number } {
  const owned = world.territories.filter((t) => t.ownerId === k.id);
  const ec = ensureLivingEconomy(k, owned, world.year);
  if (k.economy?.inDefault) {
    return { ok: false, note: 'Bond markets locked while in sovereign default.', issued: 0 };
  }
  const cleanAmt = safeRound(clamp(amount, 100, Math.max(200, ec.gdp * 0.45)), 0);
  const debtToGdp = (k.economy?.publicDebt ?? 0) / Math.max(1, ec.gdp);
  if (debtToGdp > 1.65) {
    return { ok: false, note: 'Debt-to-GDP exceeds sustainable ceiling; lenders refuse further bonds.', issued: 0 };
  }

  k.treasury = safeRound(k.treasury + cleanAmt, 0);
  const currDebt = safeNum(k.economy?.publicDebt, 0) + cleanAmt;
  if (k.economy) {
    k.economy.publicDebt = currDebt;
    k.economy.sovereignBonds = safeRound(currDebt * 0.72, 0);
  }
  if (source === 'domestic') {
    ec.banking.domesticBonds += cleanAmt;
  } else {
    ec.banking.foreignBonds += cleanAmt;
    ec.trade.externalDebt += cleanAmt;
  }
  ec.banking.loansOutstanding += cleanAmt;
  ec.banking.activeLoans.unshift({
    id: `bond_${k.id}_${world.year}_${ec.banking.activeLoans.length + 1}`,
    lender: source === 'domestic' ? `${k.name} Bondholders` : 'Foreign Credit Syndicate',
    borrower: `${k.name} Treasury`,
    principal: cleanAmt,
    outstanding: cleanAmt,
    interestRatePct: ec.banking.sovereignYieldPct,
    maturityYear: world.year + 10,
    collateralType: 'Sovereign Credit',
    defaultRiskPct: clamp(safeRound(debtToGdp * 28, 1), 2, 85),
  });
  if (ec.banking.activeLoans.length > MAX_ACTIVE_LOANS) {
    ec.banking.activeLoans.length = MAX_ACTIVE_LOANS;
  }
  ec.budget.financingIssued += cleanAmt;

  recordTransaction(ec, {
    year: world.year,
    kingdomId: k.id,
    type: 'debt_issuance',
    payer: source === 'domestic' ? 'Domestic Bond Market' : 'Foreign Bond Syndicate',
    receiver: `${k.name} Treasury`,
    amount: cleanAmt,
    explanation: `Issued ${source} sovereign bonds at ${ec.banking.sovereignYieldPct.toFixed(1)}% yield (maturity ${world.year + 10} A.F.).`,
    countsAsGdp: false,
  });
  return { ok: true, note: `Issued ${cleanAmt.toLocaleString()} ${ec.currency.code} in ${source} bonds.`, issued: cleanAmt };
}

/**
 * Currency minting / monetary reform respecting physical reserve constraints!
 * Minting metal coins consumes real gold/silver & incurs minting cost.
 */
export function mintOrIssueCurrency(
  world: WorldState,
  k: Kingdom,
  targetAmount: number
): { ok: boolean; note: string; minted: number } {
  const owned = world.territories.filter((t) => t.ownerId === k.id);
  const ec = ensureLivingEconomy(k, owned, world.year);
  const cur = ec.currency;
  const stock = ensureKingdomStockpiles(k);
  const req = safeRound(clamp(targetAmount, 50, Math.max(200, ec.gdp * 0.25)), 0);

  if (cur.regime === 'barter') {
    return { ok: false, note: 'Barter economies must introduce metallic currency before minting.', minted: 0 };
  }

  if (cur.regime === 'gold_backed' || cur.regime === 'silver_backed' || cur.regime === 'mixed_reserve') {
    const metalKey: ResourceIdExtended = cur.regime === 'silver_backed' ? 'silver' : 'gold';
    const unitVal = metalKey === 'gold' ? 40 : 24;
    const neededMetal = Math.max(1, Math.ceil(req / unitVal));
    const available = stock[metalKey] ?? (metalKey === 'gold' ? k.resources.gold : cur.silverReserves);
    if (available < neededMetal) {
      return {
        ok: false,
        note: `Insufficient ${metalKey} reserves to mint (${available}/${neededMetal} needed).`,
        minted: 0,
      };
    }
    const mintFee = Math.max(10, Math.round(req * 0.04));
    if (k.treasury < mintFee) {
      return { ok: false, note: `Cannot cover minting operational cost (${mintFee}g).`, minted: 0 };
    }
    stock[metalKey] = Math.max(0, available - neededMetal);
    if (metalKey === 'gold') {
      k.resources.gold = Math.max(0, k.resources.gold - neededMetal);
      cur.goldReserves = Math.max(0, stock.gold ?? 0);
    } else {
      cur.silverReserves = Math.max(0, stock.silver ?? 0);
    }
    k.treasury = Math.max(0, k.treasury - mintFee + req);
    cur.baseMoney += req;
    cur.moneySupplyM1 += req;
    cur.moneySupplyM2 += req;
    cur.mintedThisYear += req;
    cur.mintingCostAnnual += mintFee;
    recordTransaction(ec, {
      year: world.year,
      kingdomId: k.id,
      type: 'currency_minting',
      payer: 'Royal Mint',
      receiver: `${k.name} Treasury`,
      amount: req,
      resource: metalKey,
      quantity: neededMetal,
      explanation: `Minted ${req.toLocaleString()} ${cur.code} consuming ${neededMetal} ${metalKey} (mint cost ${mintFee}).`,
      countsAsGdp: false,
    });
    return { ok: true, note: `Minted ${req.toLocaleString()} ${cur.code} using ${neededMetal} ${metalKey} reserves.`, minted: req };
  }

  // Fiat / Central Bank issuance (strictly recorded — causes inflation & credibility drag if excessive)
  if (!ec.banking.centralBankEstablished && cur.regime !== 'fiat') {
    return { ok: false, note: 'Unbacked issuance requires a Central Bank or fiat regime.', minted: 0 };
  }
  k.treasury += req;
  cur.baseMoney += req;
  cur.moneySupplyM1 += req;
  cur.moneySupplyM2 += safeRound(req * 1.15, 0);
  cur.cbIssuanceThisYear += req;
  const excessRatio = req / Math.max(1, ec.gdp);
  cur.confidenceIndex = clamp(safeRound(cur.confidenceIndex - excessRatio * 55, 0), 10, 100);
  cur.credibilityIndex = clamp(safeRound(cur.credibilityIndex - excessRatio * 65, 0), 10, 100);
  recordTransaction(ec, {
    year: world.year,
    kingdomId: k.id,
    type: 'central_bank_issuance',
    payer: 'Central Bank',
    receiver: `${k.name} Treasury`,
    amount: req,
    explanation: `Central bank fiat issuance of ${req.toLocaleString()} ${cur.code} (confidence now ${cur.confidenceIndex}%).`,
    countsAsGdp: false,
  });
  return { ok: true, note: `Issued ${req.toLocaleString()} fiat ${cur.code}; monitor inflation & credibility.`, minted: req };
}

/**
 * Currency Reform / Redenomination (e.g. recover from hyperinflation or adopt gold/fiat regime).
 */
export function reformCurrencyRegime(
  world: WorldState,
  k: Kingdom,
  newRegime: CurrencyRegime,
  addChronicleFn?: (w: WorldState, ev: Omit<ChronicleEvent, 'id'>) => void
): { ok: boolean; note: string } {
  const owned = world.territories.filter((t) => t.ownerId === k.id);
  const ec = ensureLivingEconomy(k, owned, world.year);
  if (newRegime === 'fiat' && ec.stage !== 'industrial_economy' && ec.stage !== 'advanced_financial') {
    return { ok: false, note: 'Fiat currency requires Industrial or Advanced Financial institutions.' };
  }
  const prev = ec.currency.regime;
  ec.currency.regime = newRegime;
  ec.currency.lastReformYear = world.year;
  ec.currency.redenominationCount += 1;
  ec.currency.crisisActive = false;
  ec.currency.pegFailed = false;
  ec.currency.confidenceIndex = clamp(ec.currency.confidenceIndex + 12, 20, 95);
  ec.currency.inflationRate = Math.max(0.5, safeRound(ec.currency.inflationRate * 0.65, 1));

  const title = `Monetary Reform: ${ec.currency.name} (${newRegime.replace('_', ' ')})`;
  const evKey = `econ_reform_${k.id}_${world.year}_${newRegime}`;
  recordEconomicMemory({
    worldYear: world.year,
    eventKey: evKey,
    kingdom: k,
    title,
    summary: `Transitioned ${ec.currency.name} from ${prev.replace('_', ' ')} to ${newRegime.replace('_', ' ')} to stabilize confidence.`,
    tone: 'resolve',
    importance: 78,
    prideDelta: 4,
    tradition: `${ec.currency.code} Monetary Standard`,
  });
  addChronicleFn?.(world, {
    year: world.year,
    type: 'economy',
    title,
    description: `${k.name} reformed its monetary system from ${prev.replace('_', ' ')} to ${newRegime.replace('_', ' ')}.`,
    location: k.capitalName,
    kingdomIds: [k.id],
    consequence: `Public confidence lifted to ${ec.currency.confidenceIndex}%.`,
  });
  return { ok: true, note: `Reformed ${ec.currency.name} to ${newRegime.replace('_', ' ')}.` };
}

function pushShock(
  ec: LivingEconomyState,
  shock: Omit<EconomicShockRecord, 'id'>
) {
  if (ec.activeShocks.some((s) => s.kind === shock.kind && Math.abs(s.year - shock.year) <= 2)) return;
  ec.activeShocks.unshift({
    ...shock,
    id: `shock_${shock.kind}_${shock.year}`,
  });
  if (ec.activeShocks.length > MAX_ACTIVE_SHOCKS) {
    ec.activeShocks.length = MAX_ACTIVE_SHOCKS;
  }
}

/**
 * Core annual simulation step for DYNASTIA's interconnected Living Economy Engine.
 * Executes causal flow: Resources -> Energy -> Construction -> Labor -> Businesses -> Markets ->
 * International Trade -> Households -> Corruption -> Government Budget -> Banking & Currency ->
 * Shocks -> Memory -> Audit & History.
 */
export function stepLivingEconomy(
  world: WorldState,
  k: Kingdom,
  owned: Territory[],
  rng: SeededRNG,
  opts: {
    famine: boolean;
    exportResourceIncome: number;
    institutionalEfficiency: number;
    civilWarTaxPenalty: number;
    activeTradePartners: number;
    armyUpkeep: number;
    diseaseMortalityRate: number;
  },
  addChronicleFn: (w: WorldState, ev: Omit<ChronicleEvent, 'id'>) => void
): { netTreasuryDelta: number } {
  const ec = ensureLivingEconomy(k, owned, world.year);
  const stock = ensureKingdomStockpiles(k);
  const prices = initializeWorldMarketPrices(world);
  const openingTreasury = safeRound(k.treasury, 0);

  // Reset annual flow counters (minting/cbIssuance tracked into m2Anchor before reset)
  const midYearCbIssuance = ec.currency.cbIssuanceThisYear;
  const midYearMinted = ec.currency.mintedThisYear;
  ec.currency.mintedThisYear = 0;
  ec.currency.mintingCostAnnual = 0;
  ec.currency.cbIssuanceThisYear = 0;
  ec.budget.financingIssued = 0;
  ec.budget.arrearsAccumulated = 0;
  ec.banking.bankFailuresThisYear = 0;

  // --- 1. Economic Stage & Banking Evolution ---
  const prevStage = ec.stage;
  ec.stage = deriveEconomicStage(k, owned);
  const bankingStage = mapEconomicStageToBankingStage(ec.stage);
  if (ec.stage !== prevStage) {
    const stageTitle = `Economic Transformation: ${ec.stage.replace(/_/g, ' ')}`;
    recordEconomicMemory({
      worldYear: world.year,
      eventKey: `econ_stage_${k.id}_${ec.stage}`,
      kingdom: k,
      title: stageTitle,
      summary: `${k.name} advanced from ${prevStage.replace(/_/g, ' ')} to ${ec.stage.replace(/_/g, ' ')}.`,
      tone: 'pride',
      importance: 82,
      prideDelta: 6,
      tradition: `${ec.currency.code} Era of ${ec.stage.replace(/_/g, ' ')}`,
    });
    if (ec.stage === 'industrial_economy' || ec.stage === 'advanced_financial') {
      addChronicleFn(world, {
        year: world.year,
        type: 'economy',
        title: `${k.name} Enters ${ec.stage === 'industrial_economy' ? 'Industrialization' : 'Advanced Finance'}`,
        description: `Growing factories, skilled workers, and capital institutions transformed ${k.name}'s economy into a ${ec.stage.replace(/_/g, ' ')}.`,
        location: k.capitalName,
        kingdomIds: [k.id],
        consequence: `Banking stage elevated to ${bankingStage.replace(/_/g, ' ')}.`,
      });
    }
    if (ec.stage === 'industrial_economy' && !ec.banking.centralBankEstablished) {
      ec.banking.centralBankEstablished = true;
      recordEconomicMemory({
        worldYear: world.year,
        eventKey: `econ_cb_${k.id}`,
        kingdom: k,
        title: `Central Bank Founded in ${k.capitalName}`,
        summary: `${k.name} chartered its central bank to oversee currency stability, reserves, and banking regulation.`,
        tone: 'pride',
        importance: 85,
        prideDelta: 7,
      });
    }
  }

  // --- 2. Energy & Utilities (shared helper with initializeLivingEconomy) ---
  const energy = computeEnergySnapshot(k, owned, stock, true, ec.energy.pollutionIndex);
  ec.energy = energy;

  // --- 3. Construction Queue Progression (real materials, labor & money) ---
  let constructionSpend = 0;
  const remainingProjects: ConstructionProject[] = [];
  for (const proj of ec.constructionQueue) {
    const info = INFRASTRUCTURE_INFO[proj.type];
    const stepFrac = k.status === 'at_war' ? 0.28 : 0.45;
    const remTimber = proj.requiredTimber - proj.consumedTimber;
    const remStone = proj.requiredStone - proj.consumedStone;
    const remIron = proj.requiredIron - proj.consumedIron;
    const remMoney = proj.totalMoneyCost - proj.paidSoFar;

    const needT = Math.min(remTimber, Math.ceil(proj.requiredTimber * stepFrac));
    const needS = Math.min(remStone, Math.ceil(proj.requiredStone * stepFrac));
    const needI = Math.min(remIron, Math.ceil(proj.requiredIron * stepFrac));
    const needM = Math.min(remMoney, Math.ceil(proj.totalMoneyCost * stepFrac));

    const availT = stock.timber ?? k.resources.timber;
    const availS = stock.stone ?? k.resources.stone;
    const availI = stock.iron ?? k.resources.iron;

    if (k.treasury < Math.max(10, needM * 0.5)) {
      proj.delayedReason = 'Insufficient treasury funding';
      remainingProjects.push(proj);
      continue;
    }
    if (availT < needT * 0.3 || availS < needS * 0.3 || availI < needI * 0.3) {
      proj.delayedReason = 'Material shortage (timber/stone/iron)';
      remainingProjects.push(proj);
      continue;
    }

    const takeT = Math.min(availT, needT);
    const takeS = Math.min(availS, needS);
    const takeI = Math.min(availI, needI);
    const payM = Math.min(Math.max(0, safeRound(k.treasury - constructionSpend, 0)), needM);

    stock.timber = Math.max(0, availT - takeT);
    stock.stone = Math.max(0, availS - takeS);
    stock.iron = Math.max(0, availI - takeI);
    k.resources.timber = stock.timber;
    k.resources.stone = stock.stone;
    k.resources.iron = stock.iron;

    proj.consumedTimber += takeT;
    proj.consumedStone += takeS;
    proj.consumedIron += takeI;
    proj.paidSoFar += payM;
    constructionSpend += payM;

    const matRatio =
      (proj.consumedTimber + proj.consumedStone + proj.consumedIron) /
      Math.max(1, proj.requiredTimber + proj.requiredStone + proj.requiredIron);
    const payRatio = proj.paidSoFar / Math.max(1, proj.totalMoneyCost);
    proj.progressPct = clamp(safeRound(Math.min(matRatio, payRatio) * 100, 0), 0, 100);
    proj.delayedReason = undefined;

    if (proj.progressPct >= 99) {
      k.infrastructure[proj.type] = Math.max(k.infrastructure[proj.type], proj.targetTier);
      if (proj.type === 'farms') {
        k.food += 180;
        stock.food = (stock.food ?? 0) + 180;
      }
      addChronicleFn(world, {
        year: world.year,
        type: 'economy',
        title: `${info.label} Tier ${proj.targetTier} Completed in ${k.name}`,
        description: `Guild engineers completed ${info.label} using ${proj.consumedTimber} timber, ${proj.consumedStone} stone, ${proj.consumedIron} iron, and ${proj.paidSoFar.toLocaleString()} ${ec.currency.code}.`,
        location: k.capitalName,
        kingdomIds: [k.id],
        consequence: `${info.label} raised to Tier ${k.infrastructure[proj.type]}.`,
      });
    } else {
      remainingProjects.push(proj);
    }
  }
  ec.constructionQueue = remainingProjects;

  // --- 4. Corruption, Tax Evasion & Black Market ---
  const corr = ec.corruption;
  const antiCorrEffect = ec.budget.antiCorruptionBudgetPct * 3.5;
  k.corruption = clamp(safeRound(k.corruption + (k.stability < 45 ? 1 : 0) - antiCorrEffect * 0.08, 0), 4, 90);
  corr.briberyIndex = clamp(safeRound(k.corruption * 0.92 + (opts.institutionalEfficiency < 45 ? 12 : 0), 0), 4, 95);
  corr.taxEvasionPct = clamp(safeRound(k.corruption * 0.42 + Math.max(0, k.taxRate - 20) * 1.1, 1), 2, 48);
  corr.antiCorruptionEfforts = clamp(safeRound(antiCorrEffect * 2.5 + opts.institutionalEfficiency * 0.4, 0), 5, 95);

  // Environmental health from farming/mining/forestry
  corr.soilHealthPct = clamp(safeRound(corr.soilHealthPct + (k.infrastructure.farms > 2 ? -0.3 : 0.1) - (opts.famine ? 1.5 : 0), 1), 25, 100);
  corr.forestCoverPct = clamp(safeRound(corr.forestCoverPct - (energy.primarySource === 'firewood' ? 0.5 : 0.05), 1), 12, 96);
  corr.environmentalDegradationPct = clamp(
    safeRound(energy.pollutionIndex * 0.55 + (100 - corr.soilHealthPct) * 0.25 + (100 - corr.forestCoverPct) * 0.2, 0),
    2,
    95
  );

  // --- 5. Labor Market & Occupations (coupled to business health, credit & shocks) ---
  const labor = ec.labor;
  const strikePenalty = k.society?.activeStrike || labor.strikeActive ? 0.85 : 1.0;
  const energyPenalty = 1 - energy.shortagePct / 190;
  const prevTotalWf = Math.max(1, labor.totalWorkforce);
  const prevFailures = safeNum(ec.totalBusinessFailures, 0);
  const prevCreditCrunch = ec.banking.creditCrunchActive;

  labor.totalWorkforce = Math.max(
    6000,
    Math.round(k.demographics?.laborForceCount ?? k.population * 0.56)
  );
  const failureUnemploymentDrag = Math.min(0.11, prevFailures * 0.015);
  const creditUnemploymentDrag = prevCreditCrunch ? 0.045 : 0;
  const infraUnemploymentDrag = ec.infrastructureConditionPct < 60 ? ((60 - ec.infrastructureConditionPct) / 100) * 0.12 : 0;
  const recessionActive = ec.activeShocks.some((s) => s.kind === 'recession' || s.kind === 'depression');
  const empBasePct = clamp(
    computeBaselineEmploymentPct(k, ec.currency.crisisActive, opts.famine, recessionActive) -
      failureUnemploymentDrag -
      creditUnemploymentDrag -
      infraUnemploymentDrag,
    0.55,
    0.975
  );
  labor.employedCount = Math.round(labor.totalWorkforce * empBasePct);
  labor.unemployedCount = Math.max(0, labor.totalWorkforce - labor.employedCount);
  labor.unemploymentRate = clamp(safeRound((labor.unemployedCount / Math.max(1, labor.totalWorkforce)) * 100, 1), 1.8, 45.0);

  const wageTarget = Math.max(
    0.05,
    safeRound(
      labor.averageWage * (1 + clamp(ec.currency.inflationRate * 0.006, -0.02, 0.08)) *
        (labor.unemploymentRate < 5 ? 1.02 : labor.unemploymentRate > 14 ? 0.98 : 1.0),
      4
    )
  );
  labor.wageGrowthPct = safeRound(((wageTarget - labor.averageWage) / Math.max(0.001, labor.averageWage)) * 100, 1);
  labor.averageWage = wageTarget;
  labor.minimumWage = safeRound(labor.averageWage * 0.55, 4);
  labor.unionStrength = clamp(
    safeRound(labor.unionStrength + (k.infrastructure.factories > 0 ? 1 : 0) - (k.government === 'Dictatorship' ? 2 : 0), 0),
    5,
    85
  );
  labor.workplaceConditions = clamp(
    safeRound(42 + k.infrastructure.hospitals * 6 + labor.unionStrength * 0.2 - energy.pollutionIndex * 0.2, 0),
    15,
    96
  );
  labor.strikeActive = Boolean(k.society?.activeStrike) || labor.unpaidWagesBacklog > ec.gdp * 0.08 || (labor.unionStrength > 30 && k.happiness < 35);
  labor.costOfLivingIndex = clamp(safeRound(labor.costOfLivingIndex * (1 + ec.currency.inflationRate / 100), 1), 40, 1200);

  // Sync occupation counts proportionally
  const occKeys = Object.keys(labor.occupations) as OccupationId[];
  const actualTroops = Math.min(Math.round(labor.totalWorkforce * 0.14), k.military.infantry + k.military.cavalry + k.military.siege);
  for (const id of occKeys) {
    const occ = labor.occupations[id];
    if (id === 'unemployed') {
      occ.workforce = labor.unemployedCount;
      occ.employed = 0;
      occ.demand = 0;
      continue;
    }
    if (id === 'soldiers') {
      occ.workforce = actualTroops;
      occ.employed = actualTroops;
      occ.demand = actualTroops;
      occ.wageAnnual = safeRound(labor.averageWage * 1.0, 4);
      continue;
    }
    const baseRatio = Math.max(0.002, occ.workforce / prevTotalWf);
    occ.workforce = Math.max(50, Math.round(labor.totalWorkforce * clamp(baseRatio, 0.003, 0.36)));
    occ.demand = Math.max(50, Math.round(occ.workforce * (0.95 + (k.infrastructure.factories > 0 && id === 'factory_workers' ? 0.12 : 0))));
    occ.employed = Math.min(occ.workforce, Math.round(occ.demand * empBasePct));
    const skillMult = occ.skillTier === 3 ? 1.65 : occ.skillTier === 2 ? 1.15 : 0.8;
    occ.wageAnnual = safeRound(labor.averageWage * skillMult, 4);
  }

  // --- 6. Interconnected Production Chains & Business Sectors (shared with initialization) ---
  const sanctionMult = Math.max(
    0.72,
    1 -
      world.relations.filter((r) => (r.kingdomAId === k.id || r.kingdomBId === k.id) && r.treaty === 'embargo').length * 0.08
  );
  const importCostMult = clamp(safeNum(ec.currency.importCostMultiplier, 1 / Math.max(0.25, ec.currency.exchangeRate)), 0.75, 3.2);
  ec.currency.importCostMultiplier = safeRound(importCostMult, 2);
  const creditCrunchFactor = prevCreditCrunch ? 0.91 : 1.0;

  const va = computeSectorValueAdded({
    k,
    owned,
    stock,
    energy,
    soilHealthPct: corr.soilHealthPct,
    infraConditionPct: ec.infrastructureConditionPct,
    institutionalEfficiency: opts.institutionalEfficiency,
    strikeActive: Boolean(k.society?.activeStrike || labor.strikeActive),
    famine: opts.famine,
    civilWarTaxPenalty: opts.civilWarTaxPenalty,
    sanctionMult,
    activeTradePartners: opts.activeTradePartners,
    constructionSpend,
    activeConstructionCount: ec.constructionQueue.length,
    creditCrunchFactor,
  });

  const { agriProd, miningProd, mfgProd, constructionProd, energyValueAdded, servicesProd, realGdp, infraMult } = va;

  // Consume industrial iron input genuinely
  if (mfgProd > 100) {
    const inputIronAvail = stock.iron ?? k.resources.iron;
    const ironUsed = Math.min(inputIronAvail, Math.max(1, Math.round(k.infrastructure.factories * 5 + k.infrastructure.workshops * 2)));
    stock.iron = Math.max(0, inputIronAvail - ironUsed);
    k.resources.iron = stock.iron;
  }

  ec.valueAddedBySector = {
    agriculture: agriProd,
    mining: miningProd,
    manufacturing: mfgProd,
    construction: constructionProd,
    energy: energyValueAdded,
    services: servicesProd,
  };

  // True GDP = sum of real sector value added (transfers like payroll/pensions NOT double-counted!)
  const prevRealGdp = Math.max(1, ec.realGdp);
  const cpi = clamp(safeNum(ec.currency.cpi, ec.currency.purchasingPowerIndex > 0 ? (100 / ec.currency.purchasingPowerIndex) * 100 : 100), 40, 2000);
  const nominalGdp = Math.max(450, safeRound(realGdp * (cpi / 100), 0));
  ec.gdpGrowthPct = safeRound(((realGdp - prevRealGdp) / prevRealGdp) * 100, 1);
  ec.realGdp = realGdp;
  ec.gdp = nominalGdp;
  ec.gdpPerCapita = safeRound(realGdp / Math.max(1, k.population / 1000), 1);

  // Update 12 business sectors with full operating costs, health status, debt defaults & bankruptcies
  const sectorRevShares: Record<BusinessSectorId, number> = {
    farms: agriProd,
    mines: miningProd,
    workshops: safeRound(mfgProd * (k.infrastructure.factories > 0 ? 0.45 : 0.9), 0),
    factories: safeRound(mfgProd * (k.infrastructure.factories > 0 ? 0.55 : 0.1), 0),
    merchants: safeRound(servicesProd * 0.34, 0),
    shipping: safeRound(servicesProd * 0.16, 0),
    construction: constructionProd,
    banks: safeRound(servicesProd * 0.12, 0),
    insurance: ec.welfare.insuranceFirmsCount > 0 ? safeRound(servicesProd * 0.06, 0) : 0,
    retail: safeRound(servicesProd * 0.2, 0),
    energy: energyValueAdded,
    services: safeRound(servicesProd * 0.12, 0),
  };

  let totalBusinessTax = 0;
  let totalSoeProfit = 0;
  let totalBusinessPayroll = 0;
  let totalBankruptcies = 0;
  let totalNewFirms = 0;
  let totalBusinessDefaults = 0;
  let totalBusinessLoanDefaultAmount = 0;
  const bizTaxRate = ec.budget.businessTaxRatePct / 100;
  const transportInfraPenalty = 1 + Math.max(0, 80 - ec.infrastructureConditionPct) * 0.012;
  const interestRateFrac = clamp(ec.banking.policyInterestRatePct / 100, 0.02, 0.28);

  for (const id of Object.keys(ec.businesses) as BusinessSectorId[]) {
    const b = ec.businesses[id];
    const rev = Math.max(0, sectorRevShares[id]);
    const capTarget = Math.max(60, safeRound(rev * (1.15 + (k.society?.businessConfidence ?? 65) * 0.002), 0));
    const wageCostMult = 1 + Math.max(0, labor.wageGrowthPct) * 0.004;
    const payroll = safeRound(
      rev * (id === 'farms' ? 0.4 : id === 'factories' ? 0.37 : id === 'services' ? 0.49 : 0.42) * (strikePenalty < 1 ? 0.92 : 1) * wageCostMult,
      0
    );
    const importExposure = id === 'factories' || id === 'workshops' || id === 'energy' ? 0.32 : id === 'retail' ? 0.2 : 0.1;
    const inputCost = safeRound(
      rev *
        (id === 'factories' || id === 'workshops' ? 0.32 : id === 'construction' ? 0.34 : 0.22) *
        (1 + energy.shortagePct / 140) *
        (1 + (importCostMult - 1) * importExposure),
      0
    );
    const maint = safeRound(rev * 0.08 * (1 + Math.max(0, 85 - ec.infrastructureConditionPct) * 0.012), 0);
    const rentCost = safeRound(rev * (id === 'retail' || id === 'services' ? 0.06 : 0.035) * (1 + ec.housing.shortagePct * 0.008), 0);
    const transportCost = safeRound(rev * (id === 'shipping' || id === 'merchants' || id === 'farms' ? 0.06 : 0.035) * transportInfraPenalty, 0);
    const storageCost = safeRound(b.inventoryValue * 0.025, 0);
    const interestCost = safeRound(b.debt * interestRateFrac, 0);
    const operatingCosts = payroll + inputCost + maint + rentCost + transportCost + storageCost + interestCost;
    const preTax = rev - operatingCosts;
    const tax = preTax > 0 ? safeRound(preTax * bizTaxRate, 0) : 0;
    const expenses = operatingCosts + tax;
    const profit = rev - expenses;

    b.revenue = rev;
    b.capacity = capTarget;
    b.capacityUtilizationPct = clamp(safeRound((rev / Math.max(1, capTarget)) * 100, 0), 20, 100);
    b.payroll = payroll;
    b.inputCost = inputCost;
    b.maintenanceCost = maint;
    b.rentCost = rentCost;
    b.transportCost = transportCost;
    b.storageCost = storageCost;
    b.interestCost = interestCost;
    b.taxes = tax;
    b.expenses = expenses;
    b.profit = profit;
    b.bankruptciesThisYear = 0;
    b.newFirmsThisYear = 0;
    b.loanDefaultedThisYear = 0;
    b.acquiredThisYear = 0;
    b.mergedThisYear = 0;
    b.assets = Math.max(40, safeRound(b.assets + profit * 0.28, 0));
    b.inventoryValue = Math.max(0, safeRound(b.inventoryValue + (rev < capTarget * 0.72 ? rev * 0.04 : -b.inventoryValue * 0.03), 0));

    // Firms borrow when profitable & credit available; accumulate debt when struggling
    if (profit < 0) {
      b.consecutiveLossYears = (b.consecutiveLossYears ?? 0) + 1;
      if (!prevCreditCrunch) {
        b.debt = Math.min(b.assets * 1.4, safeRound(b.debt + Math.abs(profit) * 0.45, 0));
      }
    } else {
      b.consecutiveLossYears = 0;
      if (b.debt > 0) {
        b.debt = Math.max(0, safeRound(b.debt - profit * 0.22, 0));
      }
    }

    const marginPct = rev > 0 ? (profit / rev) * 100 : 0;
    let status: BusinessHealthStatus = 'stable';
    if (b.stateOwnedCount > 0 && b.stateOwnedCount >= b.firmCount) {
      status = 'nationalized';
    } else if (b.debt > b.assets * 0.95 && (b.consecutiveLossYears ?? 0) >= 2) {
      status = 'insolvent';
    } else if (marginPct >= 10) {
      status = 'profitable';
    } else if (marginPct >= 3) {
      status = 'stable';
    } else if (marginPct >= 0) {
      status = 'struggling';
    } else {
      status = 'loss_making';
    }

    // Real bankruptcy, default, layoff & consolidation dynamics
    if ((status === 'insolvent' || (profit < -rev * 0.05 && (b.consecutiveLossYears ?? 0) >= 1)) && b.firmCount > 1) {
      const failCount = status === 'insolvent' ? Math.min(b.firmCount - 1, Math.max(1, Math.ceil(b.firmCount * 0.12))) : 1;
      b.bankruptciesThisYear = failCount;
      b.firmCount = Math.max(1, b.firmCount - failCount);
      b.employees = Math.max(0, safeRound(b.employees * (1 - 0.08 * failCount), 0));
      totalBankruptcies += failCount;
      if (b.debt > 0) {
        const defaultAmt = safeRound(Math.min(b.debt, b.debt * (status === 'insolvent' ? 0.35 : 0.18)), 0);
        b.debt = Math.max(0, b.debt - defaultAmt);
        b.loanDefaultedThisYear = defaultAmt;
        totalBusinessDefaults += 1;
        totalBusinessLoanDefaultAmount += defaultAmt;
      }
      status = failCount >= 2 ? 'bankrupt' : status;
    } else if (marginPct > 11 && !prevCreditCrunch && rng.chance(0.35)) {
      b.newFirmsThisYear = 1;
      b.firmCount += 1;
      b.employees = safeRound(b.employees * 1.03, 0);
      totalNewFirms += 1;
    } else if (status === 'struggling' && b.firmCount > 3 && rng.chance(0.1)) {
      b.mergedThisYear = 1;
      b.firmCount -= 1;
      status = 'merged';
    }
    b.status = status;

    totalBusinessTax += tax;
    totalBusinessPayroll += payroll;
    if (b.stateOwnedCount > 0 && b.firmCount > 0 && profit > 0) {
      totalSoeProfit += safeRound(profit * (b.stateOwnedCount / b.firmCount), 0);
    }
  }
  ec.totalBusinessFailures = totalBankruptcies;
  ec.totalBusinessCreations = totalNewFirms;
  if (totalBusinessLoanDefaultAmount > 0) {
    recordTransaction(ec, {
      year: world.year,
      kingdomId: k.id,
      type: 'business_default',
      payer: 'Distressed Business Sectors',
      receiver: 'Commercial Banks',
      amount: totalBusinessLoanDefaultAmount,
      explanation: `${totalBusinessDefaults} sector(s) defaulted on ${totalBusinessLoanDefaultAmount.toLocaleString()} ${ec.currency.code} of commercial debt following sustained losses.`,
      countsAsGdp: false,
    });
  }
  // Adjust unemployment slightly when bankruptcies hit this year (immediate shock!)
  if (totalBankruptcies > 0) {
    const layoffBoost = Math.min(8.5, totalBankruptcies * 0.9);
    labor.unemploymentRate = clamp(safeRound(labor.unemploymentRate + layoffBoost, 1), 1.8, 48.0);
    labor.unemployedCount = Math.round(labor.totalWorkforce * (labor.unemploymentRate / 100));
    labor.employedCount = Math.max(0, labor.totalWorkforce - labor.unemployedCount);
  }
  // Keep infrastructure drag visible when maintenance/fiscal stress occurs
  if (infraMult < 0.9 && totalBankruptcies > 0) {
    ec.infrastructureConditionPct = clamp(safeRound(ec.infrastructureConditionPct - 1, 0), 20, 100);
  }

  // --- 7. Real Commodity Market Prices (Supply/Demand) ---
  const blackMarketFactor = clamp(safeRound(k.corruption * 0.2 + (opts.famine ? 12 : 0), 1), 1, 55);
  let foodShortagePct = 0;
  for (const id of Object.keys(ec.commodities) as CommodityCategoryId[]) {
    const c = ec.commodities[id];
    const supplyBase =
      id === 'food'
        ? agriProd / c.basePrice
        : id === 'raw_materials'
        ? miningProd / c.basePrice
        : id === 'industrial_goods' || id === 'clothing'
        ? (mfgProd * 0.5) / c.basePrice
        : id === 'energy'
        ? energy.productionUnits
        : id === 'weapons'
        ? (mfgProd * 0.25) / c.basePrice
        : id === 'construction_materials'
        ? (stock.timber ?? 80) * 0.25 + (stock.stone ?? 80) * 0.25
        : (servicesProd * 0.3) / Math.max(1, c.basePrice);
    c.domesticProduction = Math.max(10, safeRound(supplyBase, 0));
    const warDemandMult = id === 'weapons' && k.status === 'at_war' ? 1.85 : 1.0;
    const baseDemand = c.domesticProduction * (id === 'food' && opts.famine ? 1.55 : 0.98) * warDemandMult;
    c.householdDemand = safeRound(baseDemand * (id === 'weapons' ? 0.1 : 0.65), 0);
    c.industrialDemand = safeRound(baseDemand * (id === 'food' ? 0.08 : 0.25), 0);
    c.governmentDemand = safeRound(baseDemand * (id === 'weapons' ? 0.85 : 0.1), 0);
    c.totalDemand = Math.max(1, c.householdDemand + c.industrialDemand + c.governmentDemand);
    const tradeAccessMult = opts.activeTradePartners > 0 ? Math.min(1, 0.45 + opts.activeTradePartners * 0.2) : 0.18;
    const fxAvailMult = safeNum(ec.currency.foreignReserves, ec.trade.foreignAssets) > 50 ? 1.0 : 0.35;
    c.imports = safeRound(Math.max(0, c.totalDemand - c.domesticProduction) * 0.55 * sanctionMult * tradeAccessMult * fxAvailMult, 0);
    c.exports = safeRound(Math.max(0, c.domesticProduction - c.totalDemand) * 0.55 * sanctionMult, 0);
    c.totalSupply = Math.max(1, c.domesticProduction + c.imports);
    c.inventory = Math.max(0, safeRound(c.inventory + c.totalSupply - c.totalDemand - c.exports, 0));
    c.shortagePct =
      c.totalSupply >= c.totalDemand
        ? 0
        : clamp(safeRound(((c.totalDemand - c.totalSupply) / Math.max(1, c.totalDemand)) * 100, 1), 0, 90);
    if (id === 'food') foodShortagePct = c.shortagePct;
    const scarcityMult = clamp(c.totalDemand / Math.max(1, c.totalSupply), 0.72, id === 'food' ? 2.4 : 1.7);
    const prevPrice = c.price;
    const priceAdapt = id === 'food' && c.shortagePct > 5 ? 0.45 : 0.28;
    const nextPrice = clamp(
      safeRound(prevPrice * (1 - priceAdapt) + c.basePrice * scarcityMult * (1 + ec.currency.inflationRate / 180) * priceAdapt, 1),
      c.basePrice * 0.5,
      c.basePrice * 4.5
    );
    c.priceChangePct = safeRound(((nextPrice - prevPrice) / Math.max(0.1, prevPrice)) * 100, 1);
    c.price = nextPrice;
    c.transportCostPct = clamp(safeRound(14 - k.infrastructure.roads * 1.8 - k.infrastructure.ports * 1.0, 1), 2, 22);
  }
  corr.blackMarketSharePct = clamp(safeRound(blackMarketFactor * 0.5 + foodShortagePct * 0.4 + ec.budget.tariffRatePct * 0.25, 1), 1, 52);

  // --- 8. International Trade & Foreign Exchange ---
  const trade = ec.trade;
  const partners = world.relations.filter((r) => r.kingdomAId === k.id || r.kingdomBId === k.id);
  trade.shippingCapacity = Math.max(80, k.infrastructure.ports * 200 + k.infrastructure.roads * 95);
  trade.transportCostIndex = clamp(safeRound(135 - k.infrastructure.roads * 11 - k.infrastructure.ports * 10, 0), 50, 175);
  trade.piracyLosses = owned.some((t) => t.isCoastal) && k.military.navy < 12 ? safeRound(realGdp * 0.012, 0) : 0;
  trade.partnerFlows = [];
  let sumExp = 0;
  let sumImp = 0;
  for (const rel of partners.slice(0, 8)) {
    const otherId = rel.kingdomAId === k.id ? rel.kingdomBId : rel.kingdomAId;
    const other = world.kingdoms.find((o) => o.id === otherId);
    if (!other || other.status === 'collapsed') continue;
    const embargoed = rel.treaty === 'embargo';
    const atWar = world.wars.some(
      (w) => w.status === 'active' && ((w.attackerId === k.id && w.defenderId === other.id) || (w.attackerId === other.id && w.defenderId === k.id))
    );
    const openMult = embargoed || atWar ? 0.12 : rel.treaty === 'trade' || rel.treaty === 'alliance' ? 1.4 : 0.72;
    const exp = safeRound((realGdp * 0.035 + opts.exportResourceIncome * 0.35) * openMult, 0);
    const imp = safeRound(realGdp * 0.03 * openMult * (k.status === 'at_war' ? 1.25 : 1), 0);
    sumExp += exp;
    sumImp += imp;
    trade.partnerFlows.push({
      partnerId: other.id,
      partnerName: other.name,
      exports: exp,
      imports: imp,
      tariffRate: ec.budget.tariffRatePct,
      embargoed,
      disrupted: atWar || embargoed,
    });
  }
  trade.exportsTotal = Math.max(0, sumExp - trade.piracyLosses);
  trade.importsTotal = Math.max(0, sumImp);
  trade.tradeBalance = trade.exportsTotal - trade.importsTotal;
  trade.foreignDirectInvestmentIn =
    k.stability >= 60 && !k.economy?.inDefault ? safeRound(realGdp * 0.018 * opts.activeTradePartners * 0.35, 0) : 0;

  // --- 9. Housing, Property & Inequality (coupled to demographic household formation) ---
  const hhDemand = Math.max(2000, Math.round(k.demographics?.estimatedHouseholds ?? k.population / 4.5));
  ec.housing.housingDemand = hhDemand;
  ec.housing.housingStock = Math.max(
    1800,
    safeRound(ec.housing.housingStock + Math.round(constructionProd * 0.9 - ec.housing.housingStock * 0.008), 0)
  );
  ec.housing.shortagePct =
    ec.housing.housingStock >= hhDemand
      ? 0
      : clamp(safeRound(((hhDemand - ec.housing.housingStock) / Math.max(1, hhDemand)) * 100, 1), 0, 65);
  ec.housing.overcrowdingPct = clamp(safeRound(ec.housing.shortagePct * 1.1 + k.urbanization * 0.28, 0), 5, 85);
  ec.housing.avgRentAnnual = safeRound(labor.averageWage * (0.2 + ec.housing.shortagePct * 0.006) * 4.5, 2);
  ec.housing.propertyPriceIndex = clamp(
    safeRound(ec.housing.propertyPriceIndex * (1 + (ec.currency.inflationRate + ec.housing.shortagePct * 0.15) / 140), 1),
    55,
    800
  );

  // Update 5 household classes with government payroll inflows, essential spending breakdown & exact identity:
  // income - consumption - taxes - savings = remainingBalance (0)
  const milPayrollActual = safeRound(opts.armyUpkeep * 0.68, 0);
  const civilServantsActual = safeRound(owned.length * 18 + k.population / 12_000, 0);
  const welfareTransferActual = safeRound((ec.budget.welfareBudgetPct / 100) * Math.max(120, (ec.budget.revenue.total || realGdp * 0.2) * 0.35), 0);
  const govWagesToHouseholds = milPayrollActual + civilServantsActual;
  const totalHHIncome = Math.max(300, safeRound(totalBusinessPayroll + govWagesToHouseholds + welfareTransferActual * 0.8 + realGdp * 0.14, 0));
  const incomeShares: Record<HouseholdClassId, number> = {
    poor: 0.075,
    working: 0.275,
    middle: 0.3,
    wealthy: 0.2,
    elite: 0.15,
  };
  let weightedPoverty = 0;
  let totalHouseholdTax = 0;
  let totalSalesTaxBase = 0;
  let totalHouseholdSavings = 0;
  let totalHouseholdDefaults = 0;
  const foodPriceRatio = clamp(ec.commodities.food.price / Math.max(0.5, ec.commodities.food.basePrice), 0.6, 3.5);
  const rentPressure = 1 + ec.housing.shortagePct / 140;
  const energyPricePressure = clamp(energy.pricePerUnit / 10, 0.7, 2.8);

  for (const id of Object.keys(ec.households) as HouseholdClassId[]) {
    const hh = ec.households[id];
    const inc = safeRound(totalHHIncome * incomeShares[id], 0);
    const rateMult = id === 'poor' ? 0.4 : id === 'working' ? 0.85 : id === 'middle' ? 1.05 : id === 'wealthy' ? 1.25 : 0.9;
    const effTaxRate = clamp((k.taxRate / 100) * rateMult * (1 - corr.taxEvasionPct / 140), 0.02, 0.42);
    const taxes = safeRound(inc * effTaxRate, 0);
    const disposable = Math.max(0, inc - taxes);
    const baseSaveRate = id === 'poor' ? 0.01 : id === 'working' ? 0.06 : id === 'middle' ? 0.13 : id === 'wealthy' ? 0.22 : 0.26;
    const inflationSqueeze = Math.max(0, (foodPriceRatio - 1) * 0.04 + Math.max(0, ec.currency.inflationRate - 4) * 0.004);
    const saveRate = Math.max(0, baseSaveRate - (id === 'poor' || id === 'working' ? inflationSqueeze : inflationSqueeze * 0.4));
    const savings = safeRound(disposable * saveRate, 0);
    const consumption = Math.max(0, disposable - savings);

    // Essential spending breakdown inside consumption
    const foodShare = clamp((id === 'poor' ? 0.48 : id === 'working' ? 0.34 : id === 'middle' ? 0.22 : 0.12) * foodPriceRatio, 0.05, 0.68);
    const housingShare = clamp((id === 'poor' ? 0.24 : id === 'working' ? 0.26 : id === 'middle' ? 0.22 : 0.15) * rentPressure, 0.05, 0.42);
    const energyShare = clamp((id === 'poor' ? 0.09 : 0.07) * energyPricePressure, 0.03, 0.18);
    const foodExpense = safeRound(consumption * Math.min(0.65, foodShare), 0);
    const housingExpense = safeRound(consumption * Math.min(0.4, housingShare), 0);
    const energyExpense = safeRound(consumption * Math.min(0.16, energyShare), 0);
    const remCons = Math.max(0, consumption - foodExpense - housingExpense - energyExpense);
    const healthcareExpense = safeRound(remCons * 0.35, 0);
    const educationExpense = safeRound(remCons * 0.25, 0);
    const debtPayment = hh.debtStock > 0 ? Math.min(safeRound(hh.debtStock * 0.1, 0), safeRound(remCons * 0.2, 0)) : 0;

    hh.householdCount = Math.max(20, Math.round(hhDemand * (hh.sharePct / 100)));
    hh.annualIncome = inc;
    hh.annualTaxes = taxes;
    hh.annualSavings = savings;
    hh.annualConsumption = consumption;
    hh.remainingBalance = inc - consumption - taxes - savings; // exact 0 identity
    hh.foodExpense = foodExpense;
    hh.housingExpense = housingExpense;
    hh.energyExpense = energyExpense;
    hh.healthcareExpense = healthcareExpense;
    hh.educationExpense = educationExpense;
    hh.debtPayment = debtPayment;
    hh.disposableIncome = disposable;
    hh.purchasingPowerIndex = clamp(safeRound(100 / Math.max(0.5, foodPriceRatio * 0.55 + rentPressure * 0.25 + (cpi / 100) * 0.2), 1), 15, 160);
    hh.depositLossThisYear = 0;
    hh.debtDefaultedThisYear = 0;

    // Household debt stress & default during unemployment/food spikes
    if (labor.unemploymentRate >= 18 && foodPriceRatio >= 1.25 && hh.debtStock > 0 && (id === 'poor' || id === 'working')) {
      const defAmt = safeRound(hh.debtStock * 0.15, 0);
      hh.debtStock = Math.max(0, hh.debtStock - defAmt);
      hh.debtDefaultedThisYear = defAmt;
      totalHouseholdDefaults += defAmt;
    }

    hh.wealthStock = Math.max(0, safeRound(hh.wealthStock + savings - (hh.wageArrears > 0 ? Math.min(hh.wealthStock * 0.02, 5) : 0), 0));
    hh.housingAccess = clamp(100 - ec.housing.overcrowdingPct + (id === 'elite' || id === 'wealthy' ? 28 : 0), 15, 100);
    hh.povertySharePct =
      id === 'poor'
        ? clamp(
            safeRound(
              62 + labor.unemploymentRate * 1.15 + foodShortagePct * 0.5 + (foodPriceRatio - 1) * 18 - ec.budget.welfareBudgetPct * 1.6,
              1
            ),
            10,
            99
          )
        : id === 'working'
        ? clamp(safeRound(8 + labor.unemploymentRate * 0.85 + Math.max(0, foodPriceRatio - 1.1) * 14 - ec.budget.welfareBudgetPct * 0.8, 1), 1, 65)
        : id === 'middle' && labor.unemploymentRate > 20 && ec.currency.inflationRate > 12
        ? clamp(safeRound((labor.unemploymentRate - 18) * 0.5, 1), 0, 22)
        : 0;
    hh.livingStandard = clamp(
      safeRound(
        96 -
          hh.povertySharePct * 0.55 -
          Math.max(0, ec.currency.inflationRate) * 0.85 -
          Math.max(0, foodPriceRatio - 1) * 16 +
          (id === 'elite' ? 22 : id === 'wealthy' ? 14 : 0),
        0
      ),
      8,
      99
    );
    weightedPoverty += hh.povertySharePct * (hh.sharePct / 100);
    totalHouseholdTax += taxes;
    totalSalesTaxBase += consumption;
    totalHouseholdSavings += savings;
  }
  ec.povertyRatePct = clamp(safeRound(weightedPoverty, 1), 2, 88);
  ec.destituteRatePct = clamp(safeRound(ec.povertyRatePct * (0.18 + foodShortagePct * 0.008 + (labor.unemploymentRate > 18 ? 0.1 : 0)), 1), 0.5, 60);
  ec.upperMiddleSharePct = safeRound(ec.households.middle.sharePct * 0.35 + ec.households.wealthy.sharePct * 0.4, 1);
  ec.middleClassSharePct = ec.households.middle.sharePct;
  ec.migrationPressurePct = clamp(
    safeRound(Math.max(0, ec.povertyRatePct - 20) * 0.9 + Math.max(0, labor.unemploymentRate - 12) * 1.3 + Math.max(0, ec.currency.inflationRate - 8) * 1.1, 0),
    0,
    95
  );
  if (totalHouseholdDefaults > 0) {
    recordTransaction(ec, {
      year: world.year,
      kingdomId: k.id,
      type: 'household_default',
      payer: 'Distressed Households',
      receiver: 'Lenders',
      amount: totalHouseholdDefaults,
      explanation: `Households defaulted on ${totalHouseholdDefaults.toLocaleString()} ${ec.currency.code} of consumer/housing debt under high unemployment & food costs.`,
      countsAsGdp: false,
    });
  }
  // Emergent Gini from top vs bottom shares, property access & corruption
  ec.giniCoefficient = clamp(
    safeRound(
      30 +
        (ec.households.elite.wealthStock + ec.households.wealthy.wealthStock) /
          Math.max(1, totalHHIncome * 0.8) +
        k.corruption * 0.35 -
        ec.budget.welfareBudgetPct * 0.45,
      1
    ),
    20,
    85
  );

  // --- 10. Government Budget & Revenue/Expenditure Reconciliation ---
  const rev = ec.budget.revenue;
  const evasionMult = 1 - corr.taxEvasionPct / 100;
  rev.incomeTax = safeRound(totalHouseholdTax * evasionMult, 0);
  rev.businessTax = safeRound(totalBusinessTax * evasionMult, 0);
  rev.landTax = safeRound(owned.length * 22 * (1 + k.infrastructure.farms * 0.1) * evasionMult, 0);
  rev.propertyTax = safeRound(ec.housing.housingStock * (ec.budget.propertyTaxRatePct / 100) * 0.14 * evasionMult, 0);
  rev.tradeTariffs = safeRound(trade.importsTotal * (ec.budget.tariffRatePct / 100) * sanctionMult, 0);
  rev.customsDuties = safeRound(trade.exportsTotal * 0.025 * sanctionMult, 0);
  rev.resourceRoyalties = safeRound(opts.exportResourceIncome * 0.65, 0);
  rev.miningTax = safeRound(miningProd * 0.06, 0);
  rev.salesTax = safeRound(totalSalesTaxBase * (ec.budget.salesTaxRatePct / 100) * evasionMult, 0);
  rev.soeProfits = safeRound(totalSoeProfit, 0);
  rev.feesLicenses = safeRound(k.population / 9500, 0);
  const grossRev =
    rev.incomeTax +
    rev.businessTax +
    rev.landTax +
    rev.propertyTax +
    rev.tradeTariffs +
    rev.customsDuties +
    rev.resourceRoyalties +
    rev.miningTax +
    rev.salesTax +
    rev.soeProfits +
    rev.feesLicenses;
  const corrLeak = safeRound(grossRev * (k.corruption / 260), 0);
  corr.corruptionDivertedRevenue = corrLeak;
  corr.embezzlementAmount = safeRound(corrLeak * 0.55, 0);
  corr.smugglingLosses = safeRound(trade.importsTotal * (corr.blackMarketSharePct / 500), 0);
  rev.total = Math.max(0, grossRev - corrLeak);

  const exp = ec.budget.expenditure;
  const milPayroll = safeRound(opts.armyUpkeep * 0.68, 0);
  const milEquip = safeRound(opts.armyUpkeep * 0.32, 0);
  exp.civilServants = safeRound(owned.length * 18 + k.population / 12_000, 0);
  exp.militaryPayroll = milPayroll;
  exp.militaryEquipment = milEquip;
  const eduDemoMult = k.demographics ? clamp(0.85 + k.demographics.educationDemandIndex / 220, 0.85, 1.35) : 1.0;
  const healthDemoMult = k.demographics ? clamp(0.88 + k.demographics.healthcareDemandIndex / 200, 0.88, 1.4) : 1.0;
  const pensionDemoMult = k.demographics ? clamp(0.85 + k.demographics.pensionPressureIndex / 140, 0.85, 1.65) : 1.0;
  exp.education = safeRound(Math.max(20, (ec.budget.educationBudgetPct / 100) * Math.max(200, rev.total * 0.45) * eduDemoMult), 0);
  exp.healthcare = safeRound(Math.max(15, ((k.economy?.budget.healthcare ?? 14) / 100) * Math.max(180, rev.total * 0.42) * healthDemoMult), 0);
  exp.infrastructureMaint = safeRound(
    owned.length * 14 +
      k.infrastructure.roads * 10 +
      k.infrastructure.ports * 12 +
      k.infrastructure.universities * 12 +
      k.infrastructure.hospitals * 12 +
      k.infrastructure.factories * 14,
    0
  );
  exp.infrastructureBuild = constructionSpend;
  exp.securityJustice = safeRound(owned.length * 10 + (k.stability < 45 ? 25 : 8), 0);
  exp.diplomacy = safeRound(opts.activeTradePartners * 8 + 8, 0);
  exp.welfarePensions = safeRound((ec.budget.welfareBudgetPct / 100) * Math.max(120, rev.total * 0.35) * pensionDemoMult, 0);
  exp.research = safeRound(Math.max(12, ((k.economy?.budget.research ?? 14) / 100) * Math.max(140, rev.total * 0.32)), 0);
  exp.subsidies = safeRound((ec.budget.subsidyBudgetPct / 100) * Math.max(100, rev.total * 0.25), 0);
  exp.disasterRelief = opts.famine || opts.diseaseMortalityRate > 0.008 ? safeRound(realGdp * 0.03, 0) : 0;
  exp.administration = safeRound(owned.length * 9 + (ec.budget.antiCorruptionBudgetPct * 6), 0);

  // Welfare & Insurance ledger
  ec.welfare.insuranceFirmsCount = k.techLevel >= 5 ? Math.max(1, k.infrastructure.markets) : 0;
  ec.welfare.premiumsCollected = ec.welfare.insuranceFirmsCount > 0 ? safeRound(realGdp * 0.015, 0) : 0;
  ec.welfare.claimsPaid = opts.famine || opts.diseaseMortalityRate > 0.005 ? safeRound(ec.welfare.premiumsCollected * 0.9, 0) : safeRound(ec.welfare.premiumsCollected * 0.35, 0);
  ec.welfare.unemploymentBenefitsPaid = safeRound(exp.welfarePensions * 0.45, 0);
  ec.welfare.socialAssistancePaid = safeRound(exp.welfarePensions * 0.35, 0);
  ec.welfare.pensionObligations = safeRound(exp.welfarePensions * 0.2, 0);
  ec.welfare.pensionFundBalance = Math.max(0, safeRound(ec.welfare.pensionFundBalance + ec.welfare.pensionObligations * 0.15, 0));
  ec.welfare.coveragePct = clamp(safeRound(ec.budget.welfareBudgetPct * 3.5 + (k.techLevel >= 6 ? 18 : 0), 0), 0, 95);

  // Debt Service
  const currentDebt = safeNum(k.economy?.publicDebt, 0);
  const debtToGdp = currentDebt / Math.max(1, ec.gdp);
  const effYieldPct = clamp(safeRound(ec.banking.policyInterestRatePct + debtToGdp * 4.5, 1), 2.5, 24.0);
  ec.banking.sovereignYieldPct = effYieldPct;
  exp.debtInterest = safeRound(currentDebt * (effYieldPct / 100), 0);

  const primaryExp =
    exp.civilServants +
    exp.militaryPayroll +
    exp.militaryEquipment +
    exp.education +
    exp.healthcare +
    exp.infrastructureMaint +
    exp.infrastructureBuild +
    exp.securityJustice +
    exp.diplomacy +
    exp.welfarePensions +
    exp.research +
    exp.subsidies +
    exp.disasterRelief +
    exp.administration;
  exp.total = primaryExp + exp.debtInterest;

  ec.budget.primaryBalance = rev.total - primaryExp;
  ec.budget.overallBalance = rev.total - exp.total;
  ec.budget.debtToGdpPct = safeRound(debtToGdp * 100, 1);
  ec.budget.debtServicingRatioPct = safeRound((exp.debtInterest / Math.max(1, rev.total)) * 100, 1);

  // --- 11. Banking Balance Sheets, Defaults, Credit Crises & Financing Deficits ---
  const bk = ec.banking;
  bk.commercialBanksCount = Math.max(
    bankingStage === 'moneylenders' ? 0 : 1,
    bk.commercialBanksCount || (bankingStage === 'moneylenders' ? 0 : bankingStage === 'merchant_guilds' ? 1 : bankingStage === 'commercial_banks' ? Math.max(2, k.infrastructure.markets) : Math.max(4, k.infrastructure.markets + 2))
  );
  bk.bailoutCostThisYear = 0;
  bk.emergencyLiquidityThisYear = 0;

  // Deposits flow from real household savings (no arbitrary money creation!)
  const prevDeposits = bk.deposits;
  bk.deposits = Math.max(0, safeRound(bk.deposits + totalHouseholdSavings * 0.55, 0));
  bk.reserves = safeRound(bk.deposits * clamp(bk.reserveRatioPct / 100, 0.08, 0.4), 0);

  // Real Non-Performing Loans accumulate from business + household defaults + sovereign stress
  const prevNpl = safeNum(bk.nonPerformingLoans, safeRound(bk.loansOutstanding * (bk.badLoanPct / 100), 0));
  const sovereignArrearsNpl = ec.budget.overallBalance < 0 && debtToGdp >= 1.1 ? Math.abs(ec.budget.overallBalance) * 0.25 : 0;
  const resolvedNpl = safeRound(prevNpl * 0.22, 0);
  const newNpl = Math.max(0, safeRound(prevNpl - resolvedNpl + totalBusinessLoanDefaultAmount + totalHouseholdDefaults + sovereignArrearsNpl, 0));
  bk.nonPerformingLoans = Math.min(bk.loansOutstanding, newNpl);
  bk.badLoanPct = clamp(safeRound((bk.nonPerformingLoans / Math.max(1, bk.loansOutstanding)) * 100, 1), 0.5, 65);

  // Bank profitability & capital balance sheet
  const performingLoans = Math.max(0, bk.loansOutstanding - bk.nonPerformingLoans);
  bk.interestIncome = safeRound(performingLoans * (bk.policyInterestRatePct / 100 + 0.015), 0);
  bk.interestExpense = safeRound(bk.deposits * (Math.max(0.5, bk.policyInterestRatePct - 1.2) / 100), 0);
  const loanWriteOffs = safeRound((totalBusinessLoanDefaultAmount + totalHouseholdDefaults) * 0.65 + (bk.badLoanPct >= 14 ? bk.nonPerformingLoans * 0.06 : 0), 0);
  const prevBankCap = safeNum(bk.bankCapital, Math.max(120, safeRound(prevDeposits * 0.14, 0)));
  bk.bankCapital = Math.max(0, safeRound(prevBankCap + (bk.interestIncome - bk.interestExpense) * 0.35 - loanWriteOffs, 0));

  bk.bankRunRiskPct = clamp(
    safeRound(
      bk.badLoanPct * 1.85 +
        (100 - ec.currency.confidenceIndex) * 0.5 +
        (bk.bankCapital < bk.deposits * 0.05 ? 25 : 0) -
        (bk.depositInsuranceActive ? 18 : 0),
      0
    ),
    1,
    98
  );
  bk.creditCrunchActive = bk.badLoanPct >= 14 || bk.bankRunRiskPct >= 55 || bk.bankCapital < bk.deposits * 0.04;
  bk.creditGrowthPct = bk.creditCrunchActive
    ? -3.5
    : clamp(safeRound(3.4 + Math.max(0, ec.gdpGrowthPct) * 0.55 - Math.max(0, bk.badLoanPct - 9) * 0.45, 1), -6, 12);

  let closingTreasury = openingTreasury + ec.budget.overallBalance;
  let newDebt = currentDebt;

  if (ec.budget.overallBalance >= 0) {
    // Pay down debt gracefully during surpluses
    if (newDebt > 0) {
      const repay = Math.min(newDebt, Math.round(ec.budget.overallBalance * 0.25));
      newDebt -= repay;
      closingTreasury -= repay;
      ec.budget.financingIssued -= repay;
      bk.loansOutstanding = Math.max(newDebt, bk.loansOutstanding - repay);
      bk.domesticBonds = Math.max(0, bk.domesticBonds - Math.round(repay * 0.72));
      bk.foreignBonds = Math.max(0, bk.foreignBonds - Math.round(repay * 0.28));
      if (bk.activeLoans.length > 0) {
        bk.activeLoans[0].outstanding = Math.max(0, bk.activeLoans[0].outstanding - repay);
        if (bk.activeLoans[0].outstanding === 0) bk.activeLoans.shift();
      }
      recordTransaction(ec, {
        year: world.year,
        kingdomId: k.id,
        type: 'debt_repayment',
        payer: `${k.name} Treasury`,
        receiver: 'Bondholders',
        amount: repay,
        explanation: `Surplus debt principal retirement (${repay.toLocaleString()} ${ec.currency.code}).`,
        countsAsGdp: false,
      });
    }
    ec.infrastructureConditionPct = clamp(safeRound(ec.infrastructureConditionPct + 2, 0), 20, 100);
  } else if (closingTreasury < 0) {
    const shortfall = Math.abs(closingTreasury);
    if (bankingStage !== 'moneylenders' && debtToGdp < 1.35 && !k.economy?.inDefault) {
      const borrowed = shortfall;
      newDebt += borrowed;
      closingTreasury = 0;
      ec.budget.financingIssued += borrowed;
      bk.loansOutstanding = Math.max(bk.loansOutstanding, newDebt);
      bk.domesticBonds += safeRound(borrowed * 0.72, 0);
      bk.foreignBonds += safeRound(borrowed * 0.28, 0);
      bk.activeLoans.unshift({
        id: `auto_bond_${k.id}_${world.year}`,
        lender: `${k.name} Credit Market`,
        borrower: `${k.name} Treasury`,
        principal: borrowed,
        outstanding: borrowed,
        interestRatePct: effYieldPct,
        maturityYear: world.year + 8,
        collateralType: 'Future Tax Revenue',
        defaultRiskPct: clamp(safeRound(debtToGdp * 35, 1), 3, 90),
      });
      if (bk.activeLoans.length > MAX_ACTIVE_LOANS) bk.activeLoans.length = MAX_ACTIVE_LOANS;
      recordTransaction(ec, {
        year: world.year,
        kingdomId: k.id,
        type: 'debt_issuance',
        payer: 'Domestic Credit Market',
        receiver: `${k.name} Treasury`,
        amount: borrowed,
        explanation: `Deficit bond financing covering ${borrowed.toLocaleString()} ${ec.currency.code} fiscal gap.`,
        countsAsGdp: false,
      });
    } else {
      // Unpaid arrears instead of inventing money!
      closingTreasury = 0;
      ec.budget.arrearsAccumulated = shortfall;
      labor.unpaidWagesBacklog += safeRound(shortfall * 0.45, 0);
      ec.households.working.wageArrears += safeRound(shortfall * 0.3, 0);
      ec.infrastructureConditionPct = clamp(safeRound(ec.infrastructureConditionPct - 4, 0), 20, 100);
      k.military.morale = Math.max(20, k.military.morale - 5);
      k.stability = Math.max(8, k.stability - 4);
      if (debtToGdp >= 1.35 && k.economy && !k.economy.inDefault) {
        k.economy.inDefault = true;
        k.economy.defaultCount += 1;
        k.economy.financialCrisisActive = true;
        newDebt = safeRound(newDebt * 0.72, 0); // Sovereign haircut
        pushShock(ec, {
          year: world.year,
          kind: 'debt_crisis',
          title: `Sovereign Default of ${world.year}`,
          severity: 'severe',
          effectSummary: 'Debt restructuring imposed a 28% haircut; credit rating dropped to D.',
        });
        recordEconomicMemory({
          worldYear: world.year,
          eventKey: `econ_def_${k.id}_${world.year}`,
          kingdom: k,
          title: `Sovereign Default of ${world.year}`,
          summary: `Treasury insolvency forced ${k.name} into debt restructuring.`,
          tone: 'grief',
          importance: 86,
          traumaDelta: 10,
          grievance: `Insolvency crisis of ${world.year}`,
        });
      }
    }
  }

  // Record core double-entry ledger summaries for the year
  if (rev.total > 0) {
    recordTransaction(ec, {
      year: world.year,
      kingdomId: k.id,
      type: 'tax_revenue',
      payer: 'Households & Businesses',
      receiver: `${k.name} Treasury`,
      amount: rev.total,
      explanation: `Collected taxes, tariffs, royalties & SOE profits (after ${corrLeak.toLocaleString()} corruption leakage).`,
      countsAsGdp: false,
    });
  }
  if (exp.civilServants > 0) {
    recordTransaction(ec, {
      year: world.year,
      kingdomId: k.id,
      type: 'gov_payroll',
      payer: `${k.name} Treasury`,
      receiver: 'Civil Servants & Administrators',
      amount: exp.civilServants,
      explanation: `Public administration salaries credited to household income.`,
      countsAsGdp: false,
    });
  }
  if (exp.debtInterest > 0) {
    recordTransaction(ec, {
      year: world.year,
      kingdomId: k.id,
      type: 'debt_interest',
      payer: `${k.name} Treasury`,
      receiver: 'Domestic & Foreign Bondholders',
      amount: exp.debtInterest,
      explanation: `Sovereign debt interest at ${effYieldPct}% effective yield (${ec.budget.debtServicingRatioPct}% of revenue).`,
      countsAsGdp: false,
    });
  }
  if (exp.militaryPayroll + exp.militaryEquipment > 0) {
    recordTransaction(ec, {
      year: world.year,
      kingdomId: k.id,
      type: 'military_payroll',
      payer: `${k.name} Treasury`,
      receiver: 'Armed Forces',
      amount: exp.militaryPayroll + exp.militaryEquipment,
      explanation: `Annual payroll (${exp.militaryPayroll}) & equipment upkeep (${exp.militaryEquipment}).`,
      countsAsGdp: false,
    });
  }
  if (totalBusinessPayroll > 0) {
    recordTransaction(ec, {
      year: world.year,
      kingdomId: k.id,
      type: 'wage_payment',
      payer: 'Private & State Employers',
      receiver: 'Worker Households',
      amount: totalBusinessPayroll,
      explanation: `Annual wages paid across ${labor.employedCount.toLocaleString()} employed workers.`,
      countsAsGdp: false,
    });
  }
  if (trade.exportsTotal > 0) {
    recordTransaction(ec, {
      year: world.year,
      kingdomId: k.id,
      type: 'export_receipt',
      payer: 'Foreign Trade Partners',
      receiver: `${k.name} Merchants`,
      amount: trade.exportsTotal,
      explanation: `Annual goods & resource exports across ${trade.partnerFlows.length} active routes.`,
      countsAsGdp: true,
    });
  }

  // Currency Supply, CPI/PPI, Foreign Reserves, Inflation/Deflation & Exchange Rate
  const cur = ec.currency;
  const prevM2 = Math.max(100, cur.moneySupplyM2 - midYearCbIssuance - midYearMinted);
  const creditExpansionFrac = (bk.creditGrowthPct ?? 2.2) / 100;
  cur.moneySupplyM2 = Math.max(100, safeRound(cur.moneySupplyM2 * (1 + creditExpansionFrac) + Math.max(0, ec.budget.financingIssued) * 0.35, 0));
  cur.moneySupplyM1 = Math.max(80, safeRound(cur.moneySupplyM2 * 0.56, 0));
  cur.baseMoney = Math.max(50, safeRound(closingTreasury + bk.reserves, 0));
  cur.velocity = safeRound(ec.gdp / Math.max(1, cur.moneySupplyM2), 2);
  cur.mintedThisYear = midYearMinted;
  cur.cbIssuanceThisYear = midYearCbIssuance;

  // Foreign reserves respond to trade balance, FDI & emergency food imports
  const prevFxReserves = safeNum(cur.foreignReserves, ec.trade.foreignAssets);
  const famineImportDrain = opts.famine ? safeRound(realGdp * 0.04, 0) : 0;
  cur.foreignReserves = Math.max(0, safeRound(prevFxReserves + trade.tradeBalance + trade.foreignDirectInvestmentIn * 0.4 - famineImportDrain, 0));
  ec.trade.foreignAssets = cur.foreignReserves;

  // Quantity-theory anchored inflation + supply shortages + war stimulus - policy interest dampening
  const m2GrowthPct = ((cur.moneySupplyM2 - prevM2) / prevM2) * 100;
  const excessMoney = m2GrowthPct - Math.max(-6, ec.gdpGrowthPct);
  const warStim = k.status === 'at_war' ? 2.1 : 0;
  const shortagePush = foodShortagePct * 0.16 + energy.shortagePct * 0.09;
  const importPassThrough = Math.max(0, (importCostMult - 1) * 4.5);
  const rateDamp = (bk.policyInterestRatePct - 3.0) * 0.32;
  const cbShield = bk.centralBankEstablished ? 0.72 + (100 - bk.centralBankIndependence) * 0.003 : 1.0;
  const fiatBoost = (midYearCbIssuance / Math.max(1, ec.gdp)) * 34;
  const rawInflation = (1.6 + excessMoney * 0.65 + warStim + shortagePush + importPassThrough + fiatBoost - rateDamp) * cbShield;
  cur.inflationRate = clamp(safeRound(cur.inflationRate * 0.62 + rawInflation * 0.38, 1), -6.5, 65.0);
  cur.deflationActive = cur.inflationRate < -0.5;
  cur.hyperinflationActive = cur.inflationRate >= 28;
  cur.purchasingPowerIndex = clamp(safeRound(cur.purchasingPowerIndex / (1 + cur.inflationRate / 100), 1), 4, 250);
  cur.cpi = clamp(safeRound((100 / Math.max(4, cur.purchasingPowerIndex)) * 100, 1), 40, 2500);
  cur.ppi = clamp(
    safeRound(cur.cpi * (1 + energy.shortagePct * 0.004 + Math.max(0, 80 - ec.infrastructureConditionPct) * 0.003 + Math.max(0, importCostMult - 1) * 0.18), 1),
    40,
    2800
  );
  // Keep nominal GDP strictly aligned with CPI * realGDP
  ec.gdp = Math.max(450, safeRound(ec.realGdp * (cur.cpi / 100), 0));

  // Backing ratio for metallic/commodity regimes
  const goldStock = stock.gold ?? k.resources.gold;
  const silverStock = stock.silver ?? cur.silverReserves;
  cur.goldReserves = safeRound(goldStock, 0);
  cur.silverReserves = safeRound(silverStock, 0);
  if (cur.regime === 'gold_backed') {
    cur.backingRatioPct = clamp(safeRound(((cur.goldReserves * 40) / Math.max(1, cur.baseMoney)) * 100, 1), 0, 200);
  } else if (cur.regime === 'silver_backed') {
    cur.backingRatioPct = clamp(safeRound(((cur.silverReserves * 24) / Math.max(1, cur.baseMoney)) * 100, 1), 0, 200);
  } else if (cur.regime === 'mixed_reserve') {
    cur.backingRatioPct = clamp(safeRound(((cur.goldReserves * 32 + cur.silverReserves * 18) / Math.max(1, cur.baseMoney)) * 100, 1), 0, 200);
  } else if (cur.regime === 'commodity_backed') {
    cur.commodityReservesBacking = safeRound(k.food * 0.5, 0);
    cur.backingRatioPct = clamp(safeRound(((cur.commodityReservesBacking * 2) / Math.max(1, cur.baseMoney)) * 100, 1), 0, 200);
  } else {
    cur.backingRatioPct = 0;
  }

  bk.policyInterestRatePct = clamp(
    safeRound(2.5 + Math.max(0, cur.inflationRate) * 0.52 + (k.economy?.inDefault ? 4.0 : 0), 1),
    1.0,
    24.0
  );
  cur.confidenceIndex = clamp(
    safeRound(
      cur.confidenceIndex * 0.8 +
        (65 +
          k.stability * 0.2 -
          Math.max(0, cur.inflationRate - 4) * 2.1 -
          (k.economy?.inDefault ? 22 : 0) -
          (cur.foreignReserves <= 50 && trade.tradeBalance < 0 ? 12 : 0)) *
          0.2,
      0
    ),
    6,
    99
  );
  cur.exchangeRate = clamp(
    safeRound(
      1.0 +
        (trade.tradeBalance / Math.max(1, ec.realGdp)) * 0.35 +
        (cur.confidenceIndex - 60) * 0.005 -
        Math.max(0, cur.inflationRate - 3.5) * 0.022 -
        (cur.foreignReserves <= 50 && trade.tradeBalance < 0 ? 0.14 : 0),
      2
    ),
    0.12,
    2.2
  );
  cur.importCostMultiplier = safeRound(clamp(1 / Math.max(0.25, cur.exchangeRate), 0.75, 3.2), 2);

  // Condition-triggered Shocks, Bank Runs & Uninsured Depositor Losses
  if (cur.inflationRate >= 18) {
    cur.crisisActive = true;
    pushShock(ec, {
      year: world.year,
      kind: 'hyperinflation',
      title: `Inflation Surge (${cur.inflationRate}%)`,
      severity: 'severe',
      effectSummary: `Rapid price growth eroded ${cur.name} purchasing power to ${cur.purchasingPowerIndex}.`,
    });
    recordEconomicMemory({
      worldYear: world.year,
      eventKey: `econ_infl_${k.id}_${world.year}`,
      kingdom: k,
      title: `Currency Crisis of ${world.year}`,
      summary: `Inflation hit ${cur.inflationRate}% in ${k.name}, severely weakening the ${cur.name}.`,
      tone: 'grief',
      importance: 78,
      traumaDelta: 7,
    });
  } else if (cur.inflationRate < 10 && !k.economy?.inDefault && !bk.creditCrunchActive) {
    cur.crisisActive = false;
  }

  if ((bk.bankRunRiskPct >= 62 || bk.badLoanPct >= 22 || bk.bankCapital <= bk.deposits * 0.03) && bk.commercialBanksCount > 0) {
    bk.bankFailuresThisYear = 1;
    bk.commercialBanksCount = Math.max(1, bk.commercialBanksCount - 1);
    const depositLoss = safeRound(bk.deposits * (bk.depositInsuranceActive ? 0.03 : 0.14), 0);
    bk.deposits = Math.max(0, bk.deposits - depositLoss);
    bk.reserves = safeRound(bk.deposits * clamp(bk.reserveRatioPct / 100, 0.08, 0.4), 0);
    if (!bk.depositInsuranceActive && depositLoss > 0) {
      // Uninsured depositors lose wealth across middle/wealthy/elite cohorts
      for (const hhId of ['working', 'middle', 'wealthy', 'elite'] as HouseholdClassId[]) {
        const share = hhId === 'working' ? 0.2 : hhId === 'middle' ? 0.35 : hhId === 'wealthy' ? 0.25 : 0.2;
        const loss = safeRound(depositLoss * share, 0);
        ec.households[hhId].depositLossThisYear = loss;
        ec.households[hhId].wealthStock = Math.max(0, ec.households[hhId].wealthStock - loss);
      }
      recordTransaction(ec, {
        year: world.year,
        kingdomId: k.id,
        type: 'deposit_loss',
        payer: 'Insolvent Commercial Bank',
        receiver: 'Uninsured Depositors (Write-down)',
        amount: depositLoss,
        explanation: `Bank run wiped out ${depositLoss.toLocaleString()} ${ec.currency.code} in uninsured household savings.`,
        countsAsGdp: false,
      });
    } else if (bk.depositInsuranceActive && closingTreasury > depositLoss * 0.5) {
      const bailout = Math.min(closingTreasury, safeRound(depositLoss * 0.5, 0));
      // Bailout already bounded inside closingTreasury so cash reconciliation stays exact if logged cleanly
      bk.bailoutCostThisYear = bailout;
      bk.bankCapital = (bk.bankCapital ?? 0) + bailout;
      ec.budget.financingIssued -= bailout;
      closingTreasury -= bailout;
      recordTransaction(ec, {
        year: world.year,
        kingdomId: k.id,
        type: 'bank_bailout',
        payer: `${k.name} Treasury`,
        receiver: 'Banking System Stabilization Fund',
        amount: bailout,
        explanation: `Treasury recapitalized insured banks with ${bailout.toLocaleString()} ${ec.currency.code}.`,
        countsAsGdp: false,
      });
    }
    pushShock(ec, {
      year: world.year,
      kind: 'banking_crisis',
      title: `Banking Panic of ${world.year}`,
      severity: 'major',
      effectSummary: `NPLs hit ${bk.badLoanPct}%, triggering bank liquidation and ${depositLoss.toLocaleString()} in deposit losses.`,
    });
  } else if (ec.history.length >= 3 && ec.gdpGrowthPct >= 6.5 && !opts.famine) {
    pushShock(ec, {
      year: world.year,
      kind: ec.stage === 'industrial_economy' ? 'industrial_boom' : 'export_boom',
      title: `${ec.stage === 'industrial_economy' ? 'Industrial' : 'Commercial'} Expansion (+${ec.gdpGrowthPct}%)`,
      severity: 'minor',
      effectSummary: 'Strong output lifted wages, tax receipts, and business investment.',
    });
  } else if (ec.history.length >= 3 && ec.gdpGrowthPct <= -5.5) {
    pushShock(ec, {
      year: world.year,
      kind: 'recession',
      title: `Economic Contraction (${ec.gdpGrowthPct}%)`,
      severity: 'major',
      effectSummary: `Falling production raised unemployment to ${labor.unemploymentRate}% and depressed tax revenue.`,
    });
  }

  // Build plain-English diagnostic summary explaining the primary driver(s) right now
  const diagParts: string[] = [];
  if (cur.hyperinflationActive) diagParts.push(`Hyperinflation (${cur.inflationRate}%) eroding purchasing power`);
  else if (cur.inflationRate >= 10) diagParts.push(`Elevated inflation (${cur.inflationRate}%) squeezing households`);
  if (ec.budget.debtServicingRatioPct >= 22) diagParts.push(`Debt service absorbing ${ec.budget.debtServicingRatioPct}% of revenue`);
  if (ec.budget.arrearsAccumulated > 0) diagParts.push(`Unpaid treasury arrears (${ec.budget.arrearsAccumulated.toLocaleString()} ${cur.code}) degrading morale & infrastructure`);
  if (totalBankruptcies > 0) diagParts.push(`${totalBankruptcies} business failure(s) pushing unemployment to ${labor.unemploymentRate}%`);
  if (bk.bankFailuresThisYear > 0) diagParts.push(`Banking panic (NPL ${bk.badLoanPct}%) tightening credit`);
  else if (bk.creditCrunchActive) diagParts.push(`Credit crunch (NPL ${bk.badLoanPct}%) constraining investment`);
  if (foodShortagePct >= 10) diagParts.push(`Food shortage (${foodShortagePct}%) lifting CPI & poverty`);
  if (energy.shortagePct >= 12) diagParts.push(`Energy deficit (${energy.shortagePct}%) raising producer costs`);
  if (diagParts.length === 0) {
    diagParts.push(
      ec.gdpGrowthPct >= 2
        ? `Healthy expansion (+${ec.gdpGrowthPct}% real GDP) with balanced finances`
        : ec.gdpGrowthPct <= -2
        ? `Output contraction (${ec.gdpGrowthPct}% real GDP) weighing on taxes & jobs`
        : `Steady economic conditions (CPI ${cur.cpi}, unemployment ${labor.unemploymentRate}%)`
    );
  }
  ec.diagnosticSummary = diagParts.slice(0, 3).join(' · ');

  // Keep activeShocks recent
  ec.activeShocks = ec.activeShocks.filter((s) => world.year - s.year <= 12);

  // Sync Physical & Monetary Wealth
  const infraVal =
    k.infrastructure.farms * 420 +
    k.infrastructure.roads * 380 +
    k.infrastructure.markets * 550 +
    k.infrastructure.workshops * 580 +
    k.infrastructure.mines * 620 +
    k.infrastructure.fortifications * 700 +
    k.infrastructure.ports * 760 +
    k.infrastructure.universities * 980 +
    k.infrastructure.hospitals * 920 +
    k.infrastructure.factories * 1350;
  ec.physicalWealth = safeRound(
    owned.reduce((s, t) => s + 950 * (1 + t.development * 0.2), 0) + infraVal + k.food * 2 + (stock.iron ?? 0) * 12,
    0
  );
  ec.monetaryWealth = safeRound(closingTreasury + bk.deposits, 0);

  // Sync backward-compatible legacy k.economy projection (single source of truth!)
  k.treasury = Math.max(0, safeRound(closingTreasury, 0));
  if (k.economy) {
    k.economy.gdp = ec.gdp;
    k.economy.domesticConsumption = Object.values(ec.households).reduce((s, h) => s + h.annualConsumption, 0);
    k.economy.exportsValue = trade.exportsTotal;
    k.economy.importsValue = trade.importsTotal;
    k.economy.tradeBalance = trade.tradeBalance;
    k.economy.inflationRate = cur.inflationRate;
    k.economy.unemploymentRate = labor.unemploymentRate;
    k.economy.productivity = clamp(safeRound(70 + (ec.realGdp / Math.max(1, k.population / 250)) * 40, 0), 30, 200);
    k.economy.industrialIndex = clamp(safeRound(18 + k.infrastructure.workshops * 8 + k.infrastructure.factories * 18, 0), 10, 200);
    k.economy.bankingStage = bankingStage;
    k.economy.currencyName = cur.name;
    k.economy.exchangeRate = cur.exchangeRate;
    k.economy.policyInterestRate = bk.policyInterestRatePct;
    k.economy.foreignReserves = Math.min(35_000, Math.max(0, safeRound(ec.trade.foreignAssets + Math.max(0, ec.budget.overallBalance) * 0.1, 0)));
    k.economy.publicDebt = safeRound(newDebt, 0);
    k.economy.sovereignBonds = safeRound(newDebt * 0.72, 0);
    k.economy.debtServiceAnnual = exp.debtInterest;
    k.economy.financialCrisisActive = cur.crisisActive || bk.creditCrunchActive || k.economy.inDefault;
    const score = 100 - (newDebt / Math.max(1, ec.gdp)) * 42 + (k.stability - 50) * 0.35;
    k.economy.creditRating = k.economy.inDefault
      ? 'D'
      : score >= 90
      ? 'AAA'
      : score >= 80
      ? 'AA'
      : score >= 70
      ? 'A'
      : score >= 58
      ? 'BBB'
      : score >= 46
      ? 'BB'
      : score >= 34
      ? 'B'
      : 'CCC';
  }
  // Feed inequality back into legacy society
  if (k.society) {
    k.society.inequalityGini = safeRound(ec.giniCoefficient, 0);
    k.society.activeStrike = labor.strikeActive;
  }

  // Run automated accounting audit
  verifyAccountingInvariants(k, world.year, openingTreasury, k.treasury);

  // Append bounded history snapshot for charts & 100-year stress audits
  const pt: EconomicHistoryPoint = {
    year: world.year,
    gdp: ec.gdp,
    realGdp: ec.realGdp,
    gdpPerCapita: ec.gdpPerCapita,
    realGrowthPct: ec.gdpGrowthPct,
    inflationRate: cur.inflationRate,
    unemploymentRate: labor.unemploymentRate,
    treasury: k.treasury,
    publicDebt: safeRound(newDebt, 0),
    revenue: rev.total,
    expenditure: exp.total,
    moneySupplyM2: cur.moneySupplyM2,
    exchangeRate: cur.exchangeRate,
    gini: ec.giniCoefficient,
    povertyPct: ec.povertyRatePct,
    avgWage: labor.averageWage,
    purchasingPower: cur.purchasingPowerIndex,
    businessFailures: totalBankruptcies,
    bankCapital: bk.bankCapital,
    nplPct: bk.badLoanPct,
    foodPrice: ec.commodities.food.price,
    militaryMorale: k.military.morale,
    stability: k.stability,
  };
  const lastHist = ec.history[ec.history.length - 1];
  if (lastHist && lastHist.year === world.year) {
    ec.history[ec.history.length - 1] = pt;
  } else {
    ec.history.push(pt);
    if (ec.history.length > MAX_HISTORY_POINTS) {
      ec.history.shift();
    }
  }
  ec.lastProcessedYear = world.year;

  // Keep global resource market prices aligned with scarcity
  for (const rId of Object.keys(prices) as ResourceIdExtended[]) {
    if (!Number.isFinite(prices[rId])) prices[rId] = 10;
  }

  return { netTreasuryDelta: safeRound(k.treasury - openingTreasury, 0) };
}

/**
 * Compact economic briefing fed to AI rulers so decisions reflect real economy constraints.
 */
export function buildEconomicPromptBrief(k: Kingdom) {
  const ec = k.economyV2;
  if (!ec) return undefined;
  return {
    stage: ec.stage,
    currency: `${ec.currency.name} (${ec.currency.code}, ${ec.currency.regime})`,
    gdp: ec.gdp,
    realGrowthPct: ec.gdpGrowthPct,
    inflationPct: ec.currency.inflationRate,
    unemploymentPct: ec.labor.unemploymentRate,
    povertyPct: ec.povertyRatePct,
    gini: ec.giniCoefficient,
    revenue: ec.budget.revenue.total,
    expenditure: ec.budget.expenditure.total,
    overallBalance: ec.budget.overallBalance,
    debtToGdpPct: ec.budget.debtToGdpPct,
    creditRating: k.economy?.creditRating ?? 'A',
    exchangeRate: ec.currency.exchangeRate,
    bankingHealth: {
      banks: ec.banking.commercialBanksCount,
      badLoanPct: ec.banking.badLoanPct,
      bankRunRiskPct: ec.banking.bankRunRiskPct,
      centralBank: ec.banking.centralBankEstablished,
    },
    energyShortagePct: ec.energy.shortagePct,
    housingShortagePct: ec.housing.shortagePct,
    blackMarketSharePct: ec.corruption.blackMarketSharePct,
    constructionActive: ec.constructionQueue.length,
    shocks: ec.activeShocks.slice(0, 2).map((s) => s.title),
  };
}
