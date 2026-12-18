import { recordDisasterOrTraumaMemory } from './memory';
import {
  BankingStage,
  ChronicleEvent,
  EconomyState,
  Kingdom,
  Territory,
  WorldState,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function deriveBankingStage(subEraIndex: number): BankingStage {
  if (subEraIndex <= 9) return 'moneylenders';
  if (subEraIndex <= 14) return 'merchant_guilds';
  if (subEraIndex <= 19) return 'commercial_banks';
  if (subEraIndex <= 26) return 'central_bank';
  return 'global_financial_markets';
}

export function createInitialEconomy(k: Kingdom): EconomyState {
  const subEra = k.techTree?.subEraIndex ?? k.techLevel * 3;
  const gdp = Math.max(800, Math.round((k.population / 220) * (1 + k.techLevel * 0.22)));
  return {
    gdp,
    domesticConsumption: Math.round(gdp * 0.68),
    exportsValue: Math.round(gdp * 0.16),
    importsValue: Math.round(gdp * 0.14),
    tradeBalance: Math.round(gdp * 0.02),
    inflationRate: 2.1,
    unemploymentRate: 5.5,
    productivity: Math.round(75 + k.techLevel * 8 + k.infrastructure.factories * 6),
    industrialIndex: Math.round(22 + k.infrastructure.workshops * 8 + k.infrastructure.factories * 16),
    bankingStage: deriveBankingStage(subEra),
    currencyName: `${k.adjective} Crown`,
    exchangeRate: 1.0,
    policyInterestRate: 4.5,
    foreignReserves: Math.round(k.treasury * 0.35),
    publicDebt: Math.round(gdp * 0.12),
    sovereignBonds: Math.round(gdp * 0.08),
    debtServiceAnnual: Math.round(gdp * 0.008),
    creditRating: 'A',
    inDefault: false,
    defaultCount: 0,
    sanctionsActiveOnUs: [],
    budget: {
      military: 28,
      infrastructure: 22,
      research: 16,
      healthcare: 14,
      administration: 20,
    },
    financialCrisisActive: false,
  };
}

export function ensureEconomy(k: Kingdom): EconomyState {
  if (!k.economy || !k.economy.budget) {
    k.economy = createInitialEconomy(k);
  }
  return k.economy;
}

function computeCreditRating(debtToGdp: number, stability: number, inDefault: boolean): EconomyState['creditRating'] {
  if (inDefault) return 'D';
  const score = 100 - debtToGdp * 42 + (stability - 50) * 0.35;
  if (score >= 90) return 'AAA';
  if (score >= 80) return 'AA';
  if (score >= 70) return 'A';
  if (score >= 58) return 'BBB';
  if (score >= 46) return 'BB';
  if (score >= 34) return 'B';
  return 'CCC';
}

/**
 * Deeper Macroeconomy, Competing Public Budgets, Banking Evolution, Monetary Policy & Sovereign Debt.
 * Wars and oversized empires drain public finances; corruption destroys resource-rich realms' fiscal health.
 */
export function stepEconomy(
  world: WorldState,
  k: Kingdom,
  owned: Territory[],
  opts: {
    exportResourceIncome: number;
    societyTaxBonus: number;
    institutionalEfficiency: number;
    civilWarTaxPenalty: number;
    activeTradePartners: number;
    armyUpkeep: number;
    grossTaxBase: number;
  },
  addChronicleFn: (w: WorldState, ev: Omit<ChronicleEvent, 'id'>) => void
): { netTreasuryDelta: number } {
  const ec = ensureEconomy(k);
  const subEra = k.techTree?.subEraIndex ?? k.techLevel * 3;
  ec.bankingStage = deriveBankingStage(subEra);

  // Financial sanctions drag from embargo treaties
  const embargoes = world.relations.filter(
    (r) => (r.kingdomAId === k.id || r.kingdomBId === k.id) && r.treaty === 'embargo'
  );
  ec.sanctionsActiveOnUs = embargoes.map((r) => (r.kingdomAId === k.id ? r.kingdomBId : r.kingdomAId));
  const sanctionPenalty = Math.max(0.65, 1 - ec.sanctionsActiveOnUs.length * 0.08);

  // Productivity & Industrial Index
  const corrDrag = Math.max(0.5, 1 - k.corruption / 135);
  const instDrag = 0.72 + (opts.institutionalEfficiency / 100) * 0.35;
  ec.industrialIndex = clamp(
    Math.round(18 + k.infrastructure.workshops * 7 + k.infrastructure.factories * 15 + k.techLevel * 4),
    10,
    200
  );
  ec.productivity = clamp(
    Math.round((70 + ec.industrialIndex * 0.45 + (k.society?.skilledLaborShare ?? 20) * 0.5) * corrDrag * instDrag),
    30,
    200
  );

  // GDP, Exports, Imports, Consumption
  const empireAdminDrag = owned.length > 5 ? 1 - Math.min(0.25, (owned.length - 5) * 0.03) : 1;
  ec.gdp = Math.max(
    450,
    Math.round(
      (k.population / 225) *
        (ec.productivity / 85) *
        (1 + opts.activeTradePartners * 0.055) *
        sanctionPenalty *
        opts.civilWarTaxPenalty *
        empireAdminDrag
    )
  );
  ec.domesticConsumption = Math.round(ec.gdp * (0.62 + k.happiness / 500));
  ec.exportsValue = Math.round((ec.gdp * 0.14 + opts.exportResourceIncome * 4) * (1 + opts.activeTradePartners * 0.08) * sanctionPenalty);
  ec.importsValue = Math.round(ec.gdp * (0.12 + (k.status === 'at_war' ? 0.06 : 0)));
  ec.tradeBalance = ec.exportsValue - ec.importsValue;

  // Inflation, Deflation & Unemployment
  const warStimulus = k.status === 'at_war' ? 2.4 : 0;
  const debtPrinting = ec.publicDebt > ec.gdp * 0.9 ? 2.2 : 0;
  const cbDampening = ec.bankingStage === 'central_bank' || ec.bankingStage === 'global_financial_markets' ? 0.65 : 1.0;
  const rawInflation = (1.6 + warStimulus + debtPrinting - (ec.policyInterestRate - 4) * 0.38) * cbDampening;
  ec.inflationRate = Math.round(clamp(ec.inflationRate * 0.65 + rawInflation * 0.35, -3.5, 28) * 10) / 10;

  const targetUnemp = clamp(
    9.5 - ec.industrialIndex * 0.035 - (k.society?.businessConfidence ?? 65) * 0.04 + (ec.financialCrisisActive ? 7.5 : 0),
    2.2,
    26.0
  );
  ec.unemploymentRate = Math.round((ec.unemploymentRate * 0.7 + targetUnemp * 0.3) * 10) / 10;
  ec.policyInterestRate = Math.round(clamp(3.0 + Math.max(0, ec.inflationRate) * 0.55 + (ec.inDefault ? 4 : 0), 1.0, 18.0) * 10) / 10;
  ec.exchangeRate = Math.round(clamp(1.0 + (ec.tradeBalance / Math.max(1, ec.gdp)) * 0.4 - Math.max(0, ec.inflationRate - 4) * 0.02, 0.35, 1.85) * 100) / 100;

  // Public Revenues vs Competing Expenditures (Infrastructure, Research, Healthcare, Military, Empire Admin)
  const totalRevenue = Math.round(
    (opts.grossTaxBase + opts.societyTaxBonus + opts.exportResourceIncome) * corrDrag * sanctionPenalty * opts.civilWarTaxPenalty
  );
  const empireMaintenance = owned.length * 14 + k.infrastructure.universities * 12 + k.infrastructure.hospitals * 11 + k.infrastructure.factories * 10;
  const healthcareCost = Math.round((ec.budget.healthcare / 100) * Math.max(120, totalRevenue * 0.38));
  const researchCost = Math.round((ec.budget.research / 100) * Math.max(100, totalRevenue * 0.32));

  // Interest & Sovereign Debt Service
  const debtToGdp = ec.publicDebt / Math.max(1, ec.gdp);
  const effectiveYield = clamp((ec.policyInterestRate + debtToGdp * 4.5) / 100, 0.03, 0.24);
  ec.debtServiceAnnual = Math.round(ec.publicDebt * effectiveYield);

  const totalExpenditure = opts.armyUpkeep + empireMaintenance + healthcareCost + researchCost + ec.debtServiceAnnual;
  const rawNet = totalRevenue - totalExpenditure;

  if (rawNet >= 0) {
    ec.foreignReserves = Math.min(25_000, ec.foreignReserves + Math.round(rawNet * 0.12));
    // Gradually pay down public debt during surpluses
    if (ec.publicDebt > 0) {
      const repay = Math.min(ec.publicDebt, Math.round(rawNet * 0.3));
      ec.publicDebt -= repay;
      ec.sovereignBonds = Math.max(0, Math.round(ec.publicDebt * 0.7));
    }
    ec.inDefault = false;
    ec.financialCrisisActive = false;
  } else {
    const deficit = Math.abs(rawNet);
    if (k.treasury < deficit) {
      // Sovereign borrowing when treasury falls short (unless already locked in default)
      if (!ec.inDefault && ec.bankingStage !== 'moneylenders' && debtToGdp < 1.35) {
        const borrowed = deficit - k.treasury + 180;
        ec.publicDebt += borrowed;
        ec.sovereignBonds = Math.round(ec.publicDebt * 0.7);
      } else if (debtToGdp >= 1.35 && !ec.inDefault) {
        ec.inDefault = true;
        ec.defaultCount += 1;
        ec.financialCrisisActive = true;
        k.stability = Math.max(10, k.stability - 14);
        ec.publicDebt = Math.round(ec.publicDebt * 0.72); // Haircut restructuring
        recordDisasterOrTraumaMemory({
          worldYear: world.year,
          eventKey: `econ_def_${k.id}_${world.year}`,
          kingdom: k,
          title: `Sovereign Default of ${world.year}`,
          summary: `Treasury insolvency forced ${k.name} into sovereign debt restructuring.`,
          location: k.capitalName,
          traumaDelta: 10,
        });
        addChronicleFn(world, {
          year: world.year,
          type: 'disaster',
          title: `Sovereign Debt Default in ${k.name}`,
          description: `Mounting war and administrative deficits overwhelmed ${k.capitalName}'s treasury, triggering a banking crisis and debt restructuring.`,
          location: k.capitalName,
          kingdomIds: [k.id],
          consequence: `Credit downgraded to D; stability fell 14%.`,
        });
      }
    }
  }

  ec.creditRating = computeCreditRating(ec.publicDebt / Math.max(1, ec.gdp), k.stability, ec.inDefault);
  return { netTreasuryDelta: rawNet };
}
