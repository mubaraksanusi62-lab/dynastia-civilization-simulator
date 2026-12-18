import { Kingdom, SocialGroupId, SocietyState, Territory } from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const SOCIAL_GROUP_LABELS: Record<SocialGroupId, string> = {
  farmers: 'Farmers & Agrarians',
  workers: 'Artisans & Laborers',
  merchants: 'Merchants & Guilds',
  aristocrats: 'Aristocracy & Elites',
  military_personnel: 'Armed Forces',
  religious: 'Clerical Orders',
  intellectuals: 'Civic Intellectuals',
  scientists: 'Scholars & Scientists',
  businesses: 'Commercial Enterprises',
  households: 'Urban & Rural Households',
};

export function createInitialSociety(k: Kingdom, owned: Territory[]): SocietyState {
  const urban = clamp(k.urbanization, 5, 85);
  const factories = k.infrastructure.factories;
  const universities = k.infrastructure.universities;
  const tech = k.techLevel;

  const farmersShare = clamp(Math.round(54 - urban * 0.45 - factories * 3), 12, 68);
  const workersShare = clamp(Math.round(14 + urban * 0.25 + factories * 4), 8, 38);
  const merchantsShare = clamp(Math.round(7 + k.infrastructure.markets * 1.5), 4, 18);
  const aristocratsShare = k.government.includes('Republic') ? 3 : 6;
  const milShare = clamp(Math.round(((k.military.infantry + k.military.cavalry) / Math.max(1, k.population)) * 100), 2, 10);
  const religiousShare = k.government === 'Theocracy' ? 8 : 4;
  const scientistsShare = clamp(1 + universities * 1.2 + Math.floor(tech / 3), 1, 8);
  const intellectualsShare = clamp(2 + universities + Math.floor(tech / 4), 2, 9);

  const baseProd = Math.round(78 + tech * 6 + k.infrastructure.workshops * 4 + factories * 8);

  return {
    groups: {
      farmers: { sharePct: farmersShare, wealthIndex: 74, contentment: k.happiness, productivity: baseProd, taxContribution: Math.round(k.population * 0.002) },
      workers: { sharePct: workersShare, wealthIndex: 82, contentment: k.happiness - 2, productivity: baseProd + 6, taxContribution: Math.round(k.population * 0.0025) },
      merchants: { sharePct: merchantsShare, wealthIndex: 128, contentment: Math.min(95, k.happiness + 5), productivity: baseProd + 14, taxContribution: Math.round(k.population * 0.003) },
      aristocrats: { sharePct: aristocratsShare, wealthIndex: 165, contentment: k.stability, productivity: 68, taxContribution: Math.round(k.population * 0.0015) },
      military_personnel: { sharePct: milShare, wealthIndex: 92, contentment: k.military.morale, productivity: 85, taxContribution: 0 },
      religious: { sharePct: religiousShare, wealthIndex: 102, contentment: 72, productivity: 74, taxContribution: Math.round(k.population * 0.0005) },
      intellectuals: { sharePct: intellectualsShare, wealthIndex: 98, contentment: k.stability, productivity: baseProd + 10, taxContribution: Math.round(k.population * 0.0008) },
      scientists: { sharePct: scientistsShare, wealthIndex: 108, contentment: 74 + universities * 2, productivity: baseProd + 18, taxContribution: Math.round(k.population * 0.0009) },
      businesses: { sharePct: Math.max(4, Math.round(k.infrastructure.markets * 1.5 + factories * 2)), wealthIndex: 120, contentment: 70, productivity: baseProd + 15, taxContribution: Math.round(k.population * 0.0032) },
      households: { sharePct: Math.max(60, 100 - aristocratsShare), wealthIndex: 88, contentment: k.happiness, productivity: baseProd, taxContribution: Math.round(k.population * 0.0022) },
    },
    inequalityGini: clamp(32 + (k.government.includes('Monarchy') || k.government === 'Oligarchy' ? 14 : 5) + k.corruption * 0.4, 20, 82),
    skilledLaborShare: clamp(12 + universities * 5 + tech * 3 + Math.round(urban * 0.25), 8, 88),
    educationIndex: clamp(18 + universities * 10 + tech * 6 + Math.round(owned.length * 0.5), 10, 98),
    businessConfidence: clamp(68 + k.infrastructure.markets * 3 - k.taxRate * 0.8, 15, 96),
    unrestLevel: clamp(100 - k.happiness, 0, 95),
    activeStrike: false,
    regionalHarmony: clamp(k.stability, 10, 98),
  };
}

export function ensureSociety(k: Kingdom, owned: Territory[]): SocietyState {
  if (!k.society || !k.society.groups || !k.society.groups.farmers) {
    k.society = createInitialSociety(k, owned);
  }
  return k.society;
}

/**
 * Level 3 Local Society Simulation: runs every year with zero external AI calls.
 * Aggregates household demand, tax revenue productivity, labor skills, unrest, and strikes.
 */
export function stepSociety(k: Kingdom, owned: Territory[], famine: boolean): {
  societyTaxBonus: number;
  researchLaborBonus: number;
  unrestPressure: number;
} {
  const s = ensureSociety(k, owned);
  const factories = k.infrastructure.factories;
  const universities = k.infrastructure.universities;
  const taxStrain = Math.max(0, k.taxRate - 17) * 1.4;
  const warExhaustion = k.status === 'at_war' ? 7 : 0;

  // Update education & skilled labor gradually from institutions and urbanization
  const eduTarget = clamp(
    14 + universities * 11 + k.techLevel * 6.5 + k.urbanization * 0.35 - k.corruption * 0.25,
    8,
    99
  );
  s.educationIndex = Math.round(s.educationIndex * 0.85 + eduTarget * 0.15);

  const skillTarget = clamp(
    10 + s.educationIndex * 0.55 + factories * 4 + k.infrastructure.workshops * 3,
    6,
    94
  );
  s.skilledLaborShare = Math.round(s.skilledLaborShare * 0.85 + skillTarget * 0.15);

  // Inequality drifts up with corruption or oligarchic tax structures, down with high education/reforms
  const giniTarget = clamp(
    28 + k.corruption * 0.55 + (k.government === 'Oligarchy' || k.government === 'Aristocratic Government' ? 14 : 0) - factories * 0.6 - s.educationIndex * 0.12,
    18,
    85
  );
  s.inequalityGini = Math.round(s.inequalityGini * 0.85 + giniTarget * 0.15);

  const baseProd = clamp(72 + k.techLevel * 6 + factories * 7 + s.skilledLaborShare * 0.35 - (famine ? 14 : 0), 35, 165);
  const confTarget = clamp(
    74 + k.infrastructure.markets * 3 + k.stability * 0.25 - taxStrain * 1.2 - warExhaustion * 1.1 - k.corruption * 0.35,
    12,
    98
  );
  s.businessConfidence = Math.round(s.businessConfidence * 0.78 + confTarget * 0.22);

  // Group contentment & productivity updates
  const happyAnchor = clamp(k.happiness - taxStrain * 0.5 - (famine ? 18 : 0), 8, 98);
  s.groups.farmers.contentment = Math.round(s.groups.farmers.contentment * 0.7 + happyAnchor * 0.3);
  s.groups.farmers.productivity = clamp(baseProd + k.infrastructure.farms * 5 - (famine ? 20 : 0), 30, 160);

  s.groups.workers.contentment = Math.round(
    s.groups.workers.contentment * 0.7 + clamp(happyAnchor - s.inequalityGini * 0.22, 8, 96) * 0.3
  );
  s.groups.workers.productivity = clamp(baseProd + factories * 6, 35, 165);

  s.groups.merchants.contentment = Math.round(s.groups.merchants.contentment * 0.7 + s.businessConfidence * 0.3);
  s.groups.merchants.productivity = clamp(baseProd + k.infrastructure.markets * 5, 40, 170);

  s.groups.aristocrats.contentment = Math.round(
    s.groups.aristocrats.contentment * 0.75 + clamp(k.stability + 10 - (k.government.includes('Republic') ? 12 : 0), 15, 98) * 0.25
  );
  s.groups.military_personnel.contentment = Math.round(s.groups.military_personnel.contentment * 0.6 + k.military.morale * 0.4);
  s.groups.scientists.contentment = Math.round(s.groups.scientists.contentment * 0.75 + clamp(55 + universities * 6 - warExhaustion, 20, 98) * 0.25);
  s.groups.intellectuals.contentment = Math.round(s.groups.intellectuals.contentment * 0.75 + clamp(45 + s.educationIndex * 0.45 - k.corruption * 0.4, 15, 96) * 0.25);
  s.groups.businesses.contentment = s.businessConfidence;
  s.groups.businesses.productivity = clamp(Math.round(baseProd * (s.businessConfidence / 80)), 35, 175);
  s.groups.households.contentment = happyAnchor;
  s.groups.households.productivity = baseProd;

  // Unrest & Strikes
  const workerDiscontent = 100 - s.groups.workers.contentment;
  const farmerDiscontent = 100 - s.groups.farmers.contentment;
  const unrestTarget = clamp(
    Math.round(workerDiscontent * 0.42 + farmerDiscontent * 0.32 + s.inequalityGini * 0.26 - k.stability * 0.2),
    2,
    96
  );
  s.unrestLevel = Math.round(s.unrestLevel * 0.65 + unrestTarget * 0.35);
  s.activeStrike = s.unrestLevel >= 66 || s.groups.workers.contentment < 32;
  s.regionalHarmony = clamp(Math.round(100 - s.unrestLevel * 0.7 - (owned.length > 7 ? 6 : 0)), 10, 98);

  const strikePenalty = s.activeStrike ? 0.84 : 1.0;
  const societyTaxBonus = Math.round((s.businessConfidence / 100) * (s.groups.merchants.productivity / 90) * 18 * strikePenalty);
  const researchLaborBonus = Math.round(((s.educationIndex * 0.5 + s.skilledLaborShare * 0.5) / 22) * (s.groups.scientists.contentment / 70));
  const unrestPressure = s.unrestLevel > 58 ? Math.round((s.unrestLevel - 55) * 0.16) : 0;

  return { societyTaxBonus, researchLaborBonus, unrestPressure };
}
