import { InfrastructureType, TechDiscipline } from './types';

export interface CivilizationAge {
  level: number;
  name: string;
  eraLabel: string;
  unlockSummary: string;
  unlocksInfrastructure: InfrastructureType[];
  militaryMultiplier: number;
  economyMultiplier: number;
}

export const CIVILIZATION_AGES: CivilizationAge[] = [
  {
    level: 1,
    name: 'Primitive Age',
    eraLabel: 'Tier I · Stone & Hearth',
    unlockSummary: 'Foraging bands, palisades, and tribal granaries.',
    unlocksInfrastructure: ['farms'],
    militaryMultiplier: 0.8,
    economyMultiplier: 0.85,
  },
  {
    level: 2,
    name: 'Agricultural Age',
    eraLabel: 'Tier II · Irrigation & Plow',
    unlockSummary: 'Organized farming, dirt roads, and river villages.',
    unlocksInfrastructure: ['farms', 'roads'],
    militaryMultiplier: 0.9,
    economyMultiplier: 0.95,
  },
  {
    level: 3,
    name: 'Bronze Age',
    eraLabel: 'Tier III · Bronze & Masonry',
    unlockSummary: 'Copper-tin metallurgy, mines, markets, and stone walls.',
    unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications'],
    militaryMultiplier: 1.0,
    economyMultiplier: 1.05,
  },
  {
    level: 4,
    name: 'Classical Age',
    eraLabel: 'Tier IV · Republic & Aqueducts',
    unlockSummary: 'Deep-keel ports, artisan workshops, and codified law.',
    unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports'],
    militaryMultiplier: 1.12,
    economyMultiplier: 1.18,
  },
  {
    level: 5,
    name: 'Medieval Age',
    eraLabel: 'Tier V · Feudal & Guilds',
    unlockSummary: 'Heavy cavalry, bastion castles, and cathedral guilds.',
    unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports'],
    militaryMultiplier: 1.24,
    economyMultiplier: 1.3,
  },
  {
    level: 6,
    name: 'Renaissance Age',
    eraLabel: 'Tier VI · Printing & Cannon',
    unlockSummary: 'Universities, quarantine hospitals, and blackpowder siegecraft.',
    unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports', 'universities', 'hospitals'],
    militaryMultiplier: 1.38,
    economyMultiplier: 1.48,
  },
  {
    level: 7,
    name: 'Industrial Age',
    eraLabel: 'Tier VII · Steam & Steel',
    unlockSummary: 'Pressurized steam factories, Bessemer steel, and rifled artillery.',
    unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports', 'universities', 'hospitals', 'factories'],
    militaryMultiplier: 1.54,
    economyMultiplier: 1.68,
  },
  {
    level: 8,
    name: 'Modern Age',
    eraLabel: 'Tier VIII · Combustion & Radio',
    unlockSummary: 'Mechanized divisions, electrical grids, and modern public health.',
    unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports', 'universities', 'hospitals', 'factories'],
    militaryMultiplier: 1.7,
    economyMultiplier: 1.9,
  },
  {
    level: 9,
    name: 'Advanced Age',
    eraLabel: 'Tier IX · Quantum & Orbital',
    unlockSummary: 'Automated synthesis, orbital telemetry, and high-energy defenses.',
    unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports', 'universities', 'hospitals', 'factories'],
    militaryMultiplier: 1.85,
    economyMultiplier: 2.1,
  },
];

export const DISCIPLINE_TOPICS: Record<TechDiscipline, string[]> = {
  agriculture: [
    'Terrace Irrigation',
    'Heavy Iron Plows',
    'Four-Field Crop Rotation',
    'Selective Seed Breeding',
    'Nitrogen Synthesis',
    'Hydroponic Granaries',
  ],
  engineering: [
    'Stone Arch Masonry',
    'Waterwheel Foundries',
    'Stone Aqueducts',
    'Bessemer Steel Metallurgy',
    'Reinforced Concrete',
    'Automated Assembly Arrays',
  ],
  medicine: [
    'Herbal Distillation',
    'Quarantine Guilds',
    'Surgical Guild Manuals',
    'Antiseptic Sanitation',
    'Vaccine Inoculation',
    'Regenerative Clinics',
  ],
  military: [
    'Phalanx Formations',
    'Composite Recurve Bows',
    'Blackpowder Bombards',
    'Bastion Fortifications',
    'Rifled Breechloaders',
    'Precision Ballistics',
  ],
  science: [
    'Astronomical Surveying',
    'Movable Type Printing',
    'Royal Cartographic Academies',
    'Thermodynamics',
    'Electromagnetic Telegraphy',
    'Autonomous Compute Cores',
  ],
};

export const INFRASTRUCTURE_INFO: Record<
  InfrastructureType,
  { label: string; goldCost: number; minAge: number; effectSummary: string }
> = {
  farms: { label: 'Farms', goldCost: 350, minAge: 1, effectSummary: '+18% food harvest per tier' },
  roads: { label: 'Roads', goldCost: 420, minAge: 2, effectSummary: '+12% trade & army mobility' },
  markets: { label: 'Markets', goldCost: 500, minAge: 3, effectSummary: '+16% tax & caravan revenue' },
  mines: { label: 'Mines', goldCost: 520, minAge: 3, effectSummary: '+20% ore & coal extraction' },
  fortifications: { label: 'Fortifications', goldCost: 650, minAge: 3, effectSummary: '+20% siege defense integrity' },
  workshops: { label: 'Workshops', goldCost: 600, minAge: 4, effectSummary: '+15% artisan production' },
  ports: { label: 'Ports', goldCost: 700, minAge: 4, effectSummary: '+25% maritime trade & navy' },
  universities: { label: 'Universities', goldCost: 900, minAge: 6, effectSummary: '+28% research output' },
  hospitals: { label: 'Hospitals', goldCost: 850, minAge: 6, effectSummary: '-35% plague & mortality loss' },
  factories: { label: 'Factories', goldCost: 1350, minAge: 7, effectSummary: '+45% industrial output' },
};

export function getAgeInfo(level: number): CivilizationAge {
  const clamped = Math.max(1, Math.min(9, Math.round(level)));
  return CIVILIZATION_AGES[clamped - 1];
}
