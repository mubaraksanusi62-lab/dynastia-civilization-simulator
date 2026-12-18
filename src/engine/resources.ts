import { recordDiscoveryOrBlessingMemory } from './memory';
import { SeededRNG } from './rng';
import {
  ChronicleEvent,
  Kingdom,
  ResourceAbundance,
  ResourceIdExtended,
  Territory,
  TerritoryDeposit,
  WorldState,
} from './types';

export interface ResourceCatalogEntry {
  id: ResourceIdExtended;
  label: string;
  category: 'basic' | 'industrial' | 'strategic';
  basePrice: number;
  requiredSubEra: number;
  strategicImportance: number;
}

export const RESOURCE_CATALOG: ResourceCatalogEntry[] = [
  { id: 'food', label: 'Food & Grain', category: 'basic', basePrice: 4, requiredSubEra: 1, strategicImportance: 70 },
  { id: 'fresh_water', label: 'Fresh Water', category: 'basic', basePrice: 3, requiredSubEra: 1, strategicImportance: 75 },
  { id: 'timber', label: 'Timber', category: 'basic', basePrice: 6, requiredSubEra: 1, strategicImportance: 45 },
  { id: 'stone', label: 'Stone', category: 'basic', basePrice: 5, requiredSubEra: 1, strategicImportance: 35 },
  { id: 'clay', label: 'Clay', category: 'basic', basePrice: 4, requiredSubEra: 1, strategicImportance: 25 },
  { id: 'salt', label: 'Salt', category: 'basic', basePrice: 9, requiredSubEra: 2, strategicImportance: 50 },
  { id: 'copper', label: 'Copper', category: 'industrial', basePrice: 12, requiredSubEra: 4, strategicImportance: 58 },
  { id: 'tin', label: 'Tin', category: 'industrial', basePrice: 14, requiredSubEra: 5, strategicImportance: 55 },
  { id: 'iron', label: 'Iron Ore', category: 'industrial', basePrice: 16, requiredSubEra: 8, strategicImportance: 78 },
  { id: 'gold', label: 'Gold', category: 'industrial', basePrice: 45, requiredSubEra: 4, strategicImportance: 82 },
  { id: 'silver', label: 'Silver', category: 'industrial', basePrice: 30, requiredSubEra: 4, strategicImportance: 68 },
  { id: 'aluminium', label: 'Aluminium (Bauxite)', category: 'industrial', basePrice: 24, requiredSubEra: 22, strategicImportance: 76 },
  { id: 'coal', label: 'Coal', category: 'industrial', basePrice: 18, requiredSubEra: 18, strategicImportance: 84 },
  { id: 'nickel', label: 'Nickel', category: 'industrial', basePrice: 22, requiredSubEra: 21, strategicImportance: 65 },
  { id: 'zinc', label: 'Zinc', category: 'industrial', basePrice: 17, requiredSubEra: 19, strategicImportance: 55 },
  { id: 'sulphur', label: 'Sulphur', category: 'strategic', basePrice: 19, requiredSubEra: 16, strategicImportance: 68 },
  { id: 'phosphate', label: 'Phosphate', category: 'strategic', basePrice: 20, requiredSubEra: 20, strategicImportance: 66 },
  { id: 'petroleum', label: 'Petroleum', category: 'strategic', basePrice: 42, requiredSubEra: 23, strategicImportance: 95 },
  { id: 'natural_gas', label: 'Natural Gas', category: 'strategic', basePrice: 34, requiredSubEra: 24, strategicImportance: 86 },
  { id: 'uranium', label: 'Uranium', category: 'strategic', basePrice: 62, requiredSubEra: 26, strategicImportance: 98 },
  { id: 'lithium', label: 'Lithium', category: 'strategic', basePrice: 54, requiredSubEra: 28, strategicImportance: 92 },
  { id: 'cobalt', label: 'Cobalt', category: 'strategic', basePrice: 48, requiredSubEra: 27, strategicImportance: 85 },
  { id: 'rare_earths', label: 'Rare Earth Elements', category: 'strategic', basePrice: 68, requiredSubEra: 27, strategicImportance: 96 },
];

const RESOURCE_META = new Map(RESOURCE_CATALOG.map((r) => [r.id, r]));

export function seedProvinceDeposits(
  t: Territory,
  abundance: ResourceAbundance,
  rng: SeededRNG
): TerritoryDeposit[] {
  const mult = abundance === 'abundant' ? 1.45 : abundance === 'scarce' ? 0.65 : 1.0;
  const deposits: TerritoryDeposit[] = [];

  // Primary surface deposit (usually known at early eras)
  const primaryId: ResourceIdExtended =
    t.resource === 'grain'
      ? 'food'
      : t.resource === 'spices'
      ? 'salt'
      : (t.resource as ResourceIdExtended);
  const pMeta = RESOURCE_META.get(primaryId) ?? RESOURCE_CATALOG[0];
  const primaryReserves = Math.round(rng.int(1200, 3200) * mult);
  deposits.push({
    resource: primaryId,
    discovered: true,
    discoveredYear: 1200,
    reserves: primaryReserves,
    maxReserves: primaryReserves,
    depletionRate: 8,
    extractionCost: pMeta.category === 'basic' ? 2 : 5,
    requiredSubEra: 1,
    strategicImportance: pMeta.strategicImportance,
  });

  if (t.hasRiver) {
    deposits.push({
      resource: 'fresh_water',
      discovered: true,
      discoveredYear: 1200,
      reserves: 99999,
      maxReserves: 99999,
      depletionRate: 0,
      extractionCost: 1,
      requiredSubEra: 1,
      strategicImportance: 75,
    });
  }

  // Hidden deeper / strategic sub-surface deposits revealed by exploration & tech
  const hiddenPools: Record<Territory['terrain'], ResourceIdExtended[]> = {
    fertile: ['clay', 'phosphate', 'natural_gas', 'petroleum'],
    plains: ['clay', 'coal', 'petroleum', 'lithium'],
    forest: ['timber', 'copper', 'nickel', 'rare_earths'],
    hills: ['copper', 'tin', 'iron', 'coal', 'zinc', 'sulphur'],
    mountains: ['iron', 'gold', 'silver', 'aluminium', 'uranium', 'cobalt', 'rare_earths'],
    desert: ['salt', 'petroleum', 'natural_gas', 'lithium', 'uranium'],
    tundra: ['timber', 'nickel', 'petroleum', 'natural_gas', 'rare_earths'],
  };
  const hiddenPick = rng.pick(hiddenPools[t.terrain]);
  if (hiddenPick !== primaryId) {
    const hMeta = RESOURCE_META.get(hiddenPick)!;
    const resAmt = Math.round(rng.int(650, 2200) * mult);
    deposits.push({
      resource: hiddenPick,
      discovered: hMeta.requiredSubEra <= 4 && rng.chance(0.45),
      discoveredYear: hMeta.requiredSubEra <= 4 ? 1200 : undefined,
      reserves: resAmt,
      maxReserves: resAmt,
      depletionRate: hMeta.category === 'strategic' ? 6 : 7,
      extractionCost: hMeta.category === 'strategic' ? 12 : 6,
      requiredSubEra: hMeta.requiredSubEra,
      strategicImportance: hMeta.strategicImportance,
    });
  }

  return deposits;
}

export function ensureKingdomStockpiles(k: Kingdom): Record<ResourceIdExtended, number> {
  if (!k.stockpiles) {
    k.stockpiles = {
      food: k.food,
      fresh_water: 250,
      timber: k.resources.timber,
      stone: k.resources.stone,
      clay: 80,
      salt: k.resources.spices,
      copper: 60,
      tin: 40,
      iron: k.resources.iron,
      gold: k.resources.gold,
      silver: 40,
      aluminium: 0,
      coal: k.resources.coal,
      nickel: 0,
      zinc: 0,
      uranium: 0,
      lithium: 0,
      cobalt: 0,
      rare_earths: 0,
      petroleum: 0,
      natural_gas: 0,
      sulphur: 25,
      phosphate: 25,
    };
  }
  return k.stockpiles as Record<ResourceIdExtended, number>;
}

export function initializeWorldMarketPrices(world: WorldState): Record<ResourceIdExtended, number> {
  if (!world.globalMarketPrices) {
    const prices = {} as Record<ResourceIdExtended, number>;
    for (const r of RESOURCE_CATALOG) {
      prices[r.id] = r.basePrice;
    }
    world.globalMarketPrices = prices;
  }
  return world.globalMarketPrices as Record<ResourceIdExtended, number>;
}

/**
 * Extracts discovered deposits, runs geological prospecting/discovery checks, updates reserves/depletion,
 * computes exportable resource revenue, and dynamically adjusts global resource market prices.
 */
export function stepResourcesAndDiscoveries(
  world: WorldState,
  k: Kingdom,
  owned: Territory[],
  rng: SeededRNG,
  addChronicleFn: (w: WorldState, ev: Omit<ChronicleEvent, 'id'>) => void
): { exportResourceIncome: number } {
  const stockpiles = ensureKingdomStockpiles(k);
  const prices = initializeWorldMarketPrices(world);
  const subEra = k.techTree?.subEraIndex ?? k.techLevel * 3;
  const mineFactor = 1 + k.infrastructure.mines * 0.16;

  let exportIncome = 0;

  for (const t of owned) {
    if (!t.deposits || t.deposits.length === 0) {
      t.deposits = seedProvinceDeposits(t, world.config.resources, rng);
    }

    for (const dep of t.deposits) {
      // Exploration & surveying can uncover undiscovered deposits matching current era
      if (!dep.discovered) {
        const eraMet = subEra >= Math.max(1, dep.requiredSubEra - 2);
        const surveyChance = eraMet ? 0.045 + k.infrastructure.mines * 0.015 + k.techLevel * 0.006 : 0.004;
        if (rng.chance(surveyChance)) {
          dep.discovered = true;
          dep.discoveredYear = world.year;
          const meta = RESOURCE_META.get(dep.resource);
          const label = meta?.label ?? dep.resource;
          if ((meta?.strategicImportance ?? 50) >= 65) {
            recordDiscoveryOrBlessingMemory({
              worldYear: world.year,
              eventKey: `res_disc_${t.id}_${dep.resource}_${world.year}`,
              kingdom: k,
              title: `${label} Discovered in ${t.settlementName}`,
              summary: `Geological surveys uncovered ${dep.reserves.toLocaleString()} units of ${label} in ${t.settlementName}.`,
              location: t.settlementName,
              tradition: `${label} Guild of ${t.settlementName}`,
            });
            addChronicleFn(world, {
              year: world.year,
              type: 'discovery',
              title: `${label} Deposit Uncovered Near ${t.settlementName}`,
              description: `Surveyors in ${k.name} revealed major reserves of ${label} (${dep.reserves.toLocaleString()} units) in ${t.settlementName}.`,
              location: t.settlementName,
              kingdomIds: [k.id],
              consequence: `Strategic resource capacity expanded; market value ${prices[dep.resource] ?? meta?.basePrice ?? 20}g/unit.`,
            });
          }
        }
        continue;
      }

      if (dep.reserves <= 0 || subEra < Math.max(1, dep.requiredSubEra - 3)) continue;

      const extracted = Math.min(
        dep.reserves,
        Math.round((5 + t.development * 1.4) * mineFactor * (dep.extractionCost <= 5 ? 1.2 : 0.9))
      );
      if (dep.depletionRate > 0) {
        dep.reserves = Math.max(0, dep.reserves - Math.round(extracted * (dep.depletionRate / 10)));
      }
      stockpiles[dep.resource] = Math.min(25_000, (stockpiles[dep.resource] ?? 0) + extracted);

      const price = prices[dep.resource] ?? 10;
      if ((RESOURCE_META.get(dep.resource)?.strategicImportance ?? 0) >= 60) {
        exportIncome += Math.round(extracted * price * 0.08);
      }
    }
  }

  // Sync backward-compatible legacy stockpiles
  k.resources.iron = Math.max(k.resources.iron, Math.round(stockpiles.iron ?? 0));
  k.resources.gold = Math.max(k.resources.gold, Math.round(stockpiles.gold ?? 0));
  k.resources.timber = Math.max(k.resources.timber, Math.round(stockpiles.timber ?? 0));
  k.resources.stone = Math.max(k.resources.stone, Math.round(stockpiles.stone ?? 0));
  k.resources.coal = Math.max(k.resources.coal, Math.round(stockpiles.coal ?? 0));

  // Gently fluctuate global resource market prices by scarcity/demand
  for (const r of RESOURCE_CATALOG) {
    const base = r.basePrice;
    const stock = stockpiles[r.id] ?? 0;
    const drift = stock < 40 ? 1.02 : stock > 800 ? 0.985 : 1.0;
    const curr = prices[r.id] ?? base;
    prices[r.id] = Math.max(Math.round(base * 0.6), Math.min(Math.round(base * 2.4), Math.round(curr * drift)));
  }

  return { exportResourceIncome: exportIncome };
}
