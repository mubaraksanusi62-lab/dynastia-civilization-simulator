import { SeededRNG } from './rng';
import {
  ChronicleEvent,
  InfrastructureType,
  Kingdom,
  ResourceIdExtended,
  TechDiscipline,
  TechDisciplineExtended,
  TechState,
  WorldState,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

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
  { level: 1, name: 'Primitive Age', eraLabel: 'Tier I · Stone & Hearth', unlockSummary: 'Foraging bands, palisades, and tribal granaries.', unlocksInfrastructure: ['farms'], militaryMultiplier: 0.8, economyMultiplier: 0.85 },
  { level: 2, name: 'Agricultural Age', eraLabel: 'Tier II · Irrigation & Plow', unlockSummary: 'Organized farming, dirt roads, and river villages.', unlocksInfrastructure: ['farms', 'roads'], militaryMultiplier: 0.9, economyMultiplier: 0.95 },
  { level: 3, name: 'Bronze Age', eraLabel: 'Tier III · Bronze & Masonry', unlockSummary: 'Copper-tin metallurgy, mines, markets, and stone walls.', unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications'], militaryMultiplier: 1.0, economyMultiplier: 1.05 },
  { level: 4, name: 'Classical Age', eraLabel: 'Tier IV · Republic & Aqueducts', unlockSummary: 'Deep-keel ports, artisan workshops, and codified law.', unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports'], militaryMultiplier: 1.12, economyMultiplier: 1.18 },
  { level: 5, name: 'Medieval Age', eraLabel: 'Tier V · Feudal & Guilds', unlockSummary: 'Heavy cavalry, bastion castles, and cathedral guilds.', unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports'], militaryMultiplier: 1.24, economyMultiplier: 1.3 },
  { level: 6, name: 'Renaissance Age', eraLabel: 'Tier VI · Printing & Cannon', unlockSummary: 'Universities, quarantine hospitals, and blackpowder siegecraft.', unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports', 'universities', 'hospitals'], militaryMultiplier: 1.38, economyMultiplier: 1.48 },
  { level: 7, name: 'Industrial Age', eraLabel: 'Tier VII · Steam & Steel', unlockSummary: 'Pressurized steam factories, Bessemer steel, and rifled artillery.', unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports', 'universities', 'hospitals', 'factories'], militaryMultiplier: 1.54, economyMultiplier: 1.68 },
  { level: 8, name: 'Modern Age', eraLabel: 'Tier VIII · Combustion & Radio', unlockSummary: 'Mechanized divisions, electrical grids, and modern public health.', unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports', 'universities', 'hospitals', 'factories'], militaryMultiplier: 1.7, economyMultiplier: 1.9 },
  { level: 9, name: 'Advanced Age', eraLabel: 'Tier IX · Quantum & Orbital', unlockSummary: 'Automated synthesis, orbital telemetry, and high-energy defenses.', unlocksInfrastructure: ['farms', 'roads', 'markets', 'mines', 'fortifications', 'workshops', 'ports', 'universities', 'hospitals', 'factories'], militaryMultiplier: 1.85, economyMultiplier: 2.1 },
];

export const DISCIPLINE_TOPICS: Record<TechDiscipline, string[]> = {
  agriculture: ['Terrace Irrigation', 'Heavy Iron Plows', 'Four-Field Crop Rotation', 'Selective Seed Breeding', 'Nitrogen Synthesis', 'Hydroponic Granaries'],
  engineering: ['Stone Arch Masonry', 'Waterwheel Foundries', 'Stone Aqueducts', 'Bessemer Steel Metallurgy', 'Reinforced Concrete', 'Automated Assembly Arrays'],
  medicine: ['Herbal Distillation', 'Quarantine Guilds', 'Surgical Guild Manuals', 'Antiseptic Sanitation', 'Vaccine Inoculation', 'Regenerative Clinics'],
  military: ['Phalanx Formations', 'Composite Recurve Bows', 'Blackpowder Bombards', 'Bastion Fortifications', 'Rifled Breechloaders', 'Precision Ballistics'],
  science: ['Astronomical Surveying', 'Movable Type Printing', 'Royal Cartographic Academies', 'Thermodynamics', 'Electromagnetic Telegraphy', 'Autonomous Compute Cores'],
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

// --- Part 4: 34+ Granular Historical Sub-Eras ---
export interface HistoricalSubEra {
  index: number;
  name: string;
  legacyTier: number; // 1..9
  summary: string;
}

export const HISTORICAL_SUB_ERAS: HistoricalSubEra[] = [
  { index: 1, name: 'Paleolithic', legacyTier: 1, summary: 'Flaked stone tools, fire stewardship, and nomadic bands.' },
  { index: 2, name: 'Mesolithic', legacyTier: 1, summary: 'Microliths, early river fishing, and seasonal camps.' },
  { index: 3, name: 'Neolithic', legacyTier: 2, summary: 'Domesticated crops, clay pottery, and permanent villages.' },
  { index: 4, name: 'Chalcolithic', legacyTier: 2, summary: 'Native copper smelting, wheelcraft, and irrigation canals.' },
  { index: 5, name: 'Early Bronze Age', legacyTier: 3, summary: 'Tin-copper alloying, city walls, and early writing.' },
  { index: 6, name: 'Middle Bronze Age', legacyTier: 3, summary: 'Spoked chariots, bronze armor, and palace granaries.' },
  { index: 7, name: 'Late Bronze Age', legacyTier: 3, summary: 'Long-distance diplomatic trade networks and composite bows.' },
  { index: 8, name: 'Early Iron Age', legacyTier: 3, summary: 'Wrought iron weapons, alphabets, and civic militias.' },
  { index: 9, name: 'Classical Age', legacyTier: 4, summary: 'Phalanx infantry, aqueducts, and codified constitutional law.' },
  { index: 10, name: 'Hellenistic Age', legacyTier: 4, summary: 'Torsion siege engines, geometry, and grand libraries.' },
  { index: 11, name: 'Late Antiquity', legacyTier: 4, summary: 'Heavy cavalry frontiers, legal codices, and watermills.' },
  { index: 12, name: 'Early Medieval Age', legacyTier: 5, summary: 'Heavy iron plows, horse stirrups, and monastic scriptoria.' },
  { index: 13, name: 'High Medieval Age', legacyTier: 5, summary: 'Concentric stone castles, craft guilds, and cathedral schools.' },
  { index: 14, name: 'Late Medieval Age', legacyTier: 5, summary: 'Crossbows, mechanical clocks, and commercial banking houses.' },
  { index: 15, name: 'Renaissance', legacyTier: 6, summary: 'Movable-type printing, star forts, and anatomical study.' },
  { index: 16, name: 'Scientific Revolution', legacyTier: 6, summary: 'Optics, empiricism, calculus, and astronomical navigation.' },
  { index: 17, name: 'Early Modern Age', legacyTier: 6, summary: 'Standing regiments, chartered joint-stock trade, and central treasuries.' },
  { index: 18, name: 'Age of Sail', legacyTier: 6, summary: 'Oceanic galleons, marine chronometers, and global trade routes.' },
  { index: 19, name: 'Gunpowder Age', legacyTier: 6, summary: 'Field artillery trains, flintlock muskets, and trace italienne bastions.' },
  { index: 20, name: 'Enlightenment', legacyTier: 6, summary: 'Constitutional philosophy, public health boards, and encyclopedias.' },
  { index: 21, name: 'Early Industrial Age', legacyTier: 7, summary: 'Coal steam engines, mechanized textiles, and iron railways.' },
  { index: 22, name: 'Mature Industrial Age', legacyTier: 7, summary: 'Bessemer steel, telegraph lines, and breech-loading rifles.' },
  { index: 23, name: 'Second Industrial Revolution', legacyTier: 7, summary: 'Electrification, organic chemistry, combustion engines, and modern steel.' },
  { index: 24, name: 'Early Modern Warfare', legacyTier: 8, summary: 'Machine guns, dreadnoughts, wireless radio, and industrial logistics.' },
  { index: 25, name: 'Interwar and Mechanization', legacyTier: 8, summary: 'Armored divisions, military aviation, radar early-warning, and antibiotics.' },
  { index: 26, name: 'Atomic Age', legacyTier: 8, summary: 'Nuclear fission energy, strategic deterrence, jet propulsion, and transistors.' },
  { index: 27, name: 'Information Age', legacyTier: 8, summary: 'Mainframe computing, orbital satellites, guided munitions, and fiber comms.' },
  { index: 28, name: 'Digital Age', legacyTier: 8, summary: 'Global packet networks, personal computing, and precision manufacturing.' },
  { index: 29, name: 'Biotechnology Age', legacyTier: 9, summary: 'Genomic diagnostics, targeted therapeutics, and bio-preparedness.' },
  { index: 30, name: 'Advanced Automation Age', legacyTier: 9, summary: 'Autonomous logistics, robotic assembly, and smart grid management.' },
  { index: 31, name: 'Artificial Intelligence Age', legacyTier: 9, summary: 'Machine intelligence, autonomous defense systems, and predictive governance.' },
  { index: 32, name: 'Advanced Energy Age', legacyTier: 9, summary: 'High-density clean power, lithium-rare-earth grids, and fusion research.' },
  { index: 33, name: 'Spacefaring Age', legacyTier: 9, summary: 'Heavy orbital lift, lunar logistics, and planetary telemetry networks.' },
  { index: 34, name: 'Future Speculative Era', legacyTier: 9, summary: 'Quantum computing, fusion synthesis, and orbital civilizational infrastructure.' },
];

export const EXTENDED_DISCIPLINES: Array<{ id: TechDisciplineExtended; label: string; legacy: TechDiscipline }> = [
  { id: 'agriculture', label: 'Agriculture', legacy: 'agriculture' },
  { id: 'metallurgy', label: 'Metallurgy', legacy: 'engineering' },
  { id: 'engineering', label: 'Engineering', legacy: 'engineering' },
  { id: 'construction', label: 'Construction', legacy: 'engineering' },
  { id: 'mathematics', label: 'Mathematics', legacy: 'science' },
  { id: 'astronomy', label: 'Astronomy', legacy: 'science' },
  { id: 'medicine', label: 'Medicine', legacy: 'medicine' },
  { id: 'chemistry', label: 'Chemistry', legacy: 'science' },
  { id: 'physics', label: 'Physics', legacy: 'science' },
  { id: 'energy', label: 'Energy', legacy: 'engineering' },
  { id: 'communications', label: 'Communications', legacy: 'science' },
  { id: 'transportation', label: 'Transportation', legacy: 'engineering' },
  { id: 'manufacturing', label: 'Manufacturing', legacy: 'engineering' },
  { id: 'computing', label: 'Computing', legacy: 'science' },
  { id: 'military', label: 'Military Technology', legacy: 'military' },
  { id: 'naval', label: 'Naval Technology', legacy: 'military' },
  { id: 'aviation', label: 'Aviation', legacy: 'military' },
  { id: 'space', label: 'Space Technology', legacy: 'science' },
  { id: 'biotechnology', label: 'Biotechnology', legacy: 'medicine' },
  { id: 'artificial_intelligence', label: 'Artificial Intelligence', legacy: 'science' },
];

export interface TechNode {
  id: string;
  name: string;
  discipline: TechDisciplineExtended;
  subEra: number; // 1..34
  prerequisites: string[];
  cost: number;
  requiredResources: ResourceIdExtended[];
  requiredInfra?: InfrastructureType;
  effectSummary: string;
}

export const TECH_CATALOG: TechNode[] = [
  { id: 'stone_tools', name: 'Knapped Flint & Fire', discipline: 'engineering', subEra: 1, prerequisites: [], cost: 40, requiredResources: ['stone'], effectSummary: 'Enables organized foraging & camp hearths' },
  { id: 'seed_domestication', name: 'Grain Domestication', discipline: 'agriculture', subEra: 3, prerequisites: ['stone_tools'], cost: 65, requiredResources: ['food', 'fresh_water'], requiredInfra: 'farms', effectSummary: '+15% base food output' },
  { id: 'copper_smelting', name: 'Copper Smelting', discipline: 'metallurgy', subEra: 4, prerequisites: ['stone_tools'], cost: 80, requiredResources: ['copper'], effectSummary: 'Unlocks chalcolithic tools' },
  { id: 'bronze_alloying', name: 'Bronze Alloying', discipline: 'metallurgy', subEra: 5, prerequisites: ['copper_smelting'], cost: 100, requiredResources: ['copper', 'tin'], requiredInfra: 'mines', effectSummary: 'Unlocks bronze spears & shields' },
  { id: 'written_arithmetic', name: 'Accounting & Geometry', discipline: 'mathematics', subEra: 6, prerequisites: ['seed_domestication'], cost: 110, requiredResources: ['clay'], effectSummary: '+10% tax collection accuracy' },
  { id: 'iron_forging', name: 'Iron Forging', discipline: 'metallurgy', subEra: 8, prerequisites: ['bronze_alloying'], cost: 130, requiredResources: ['iron'], requiredInfra: 'mines', effectSummary: 'Unlocks iron infantry & plows' },
  { id: 'masonry_aqueducts', name: 'Stone Arches & Aqueducts', discipline: 'construction', subEra: 9, prerequisites: ['written_arithmetic'], cost: 145, requiredResources: ['stone'], requiredInfra: 'roads', effectSummary: '+14% urban carrying capacity & sanitation' },
  { id: 'herbal_pharmacy', name: 'Herbal Pharmacopoeia', discipline: 'medicine', subEra: 9, prerequisites: ['seed_domestication'], cost: 120, requiredResources: ['food'], effectSummary: 'Reduces endemic illness risk' },
  { id: 'phalanx_siegecraft', name: 'Phalanx & Torsion Siege', discipline: 'military', subEra: 10, prerequisites: ['iron_forging'], cost: 155, requiredResources: ['iron', 'timber'], requiredInfra: 'fortifications', effectSummary: '+15% siege assault power' },
  { id: 'star_navigation', name: 'Astrolabe Navigation', discipline: 'astronomy', subEra: 10, prerequisites: ['written_arithmetic'], cost: 150, requiredResources: ['timber'], requiredInfra: 'ports', effectSummary: '+15% naval trade & range' },
  { id: 'heavy_plow_guilds', name: 'Heavy Plow & Guilds', discipline: 'agriculture', subEra: 12, prerequisites: ['iron_forging', 'seed_domestication'], cost: 175, requiredResources: ['iron', 'timber'], requiredInfra: 'workshops', effectSummary: '+18% agricultural surplus' },
  { id: 'deep_keel_ships', name: 'Oceanic Caravels', discipline: 'naval', subEra: 14, prerequisites: ['star_navigation'], cost: 190, requiredResources: ['timber'], requiredInfra: 'ports', effectSummary: 'Enables ocean-spanning navies' },
  { id: 'movable_printing', name: 'Movable-Type Printing', discipline: 'communications', subEra: 15, prerequisites: ['written_arithmetic'], cost: 210, requiredResources: ['timber'], requiredInfra: 'universities', effectSummary: '+22% research & literacy speed' },
  { id: 'anatomy_quarantine', name: 'Anatomy & Civic Hospitals', discipline: 'medicine', subEra: 16, prerequisites: ['herbal_pharmacy', 'movable_printing'], cost: 225, requiredResources: ['salt'], requiredInfra: 'hospitals', effectSummary: 'Cuts epidemic mortality sharply' },
  { id: 'calculus_optics', name: 'Calculus & Empirical Physics', discipline: 'physics', subEra: 16, prerequisites: ['movable_printing'], cost: 240, requiredResources: [], requiredInfra: 'universities', effectSummary: 'Unlocks scientific revolution' },
  { id: 'blackpowder_artillery', name: 'Gunpowder & Field Artillery', discipline: 'military', subEra: 19, prerequisites: ['iron_forging', 'calculus_optics'], cost: 260, requiredResources: ['sulphur', 'coal', 'iron'], effectSummary: 'Unlocks muskets & siege cannon' },
  { id: 'applied_chemistry', name: 'Industrial Chemistry', discipline: 'chemistry', subEra: 20, prerequisites: ['calculus_optics'], cost: 275, requiredResources: ['sulphur', 'salt'], effectSummary: 'Unlocks fertilizers & pharmaceuticals' },
  { id: 'steam_power', name: 'Pressurized Steam Engines', discipline: 'energy', subEra: 21, prerequisites: ['calculus_optics', 'iron_forging'], cost: 310, requiredResources: ['coal', 'iron'], requiredInfra: 'factories', effectSummary: 'Unlocks early industrial factories' },
  { id: 'rail_locomotives', name: 'Railways & Steamships', discipline: 'transportation', subEra: 21, prerequisites: ['steam_power'], cost: 320, requiredResources: ['coal', 'iron'], requiredInfra: 'roads', effectSummary: '+25% trade & logistics speed' },
  { id: 'bessemer_steel', name: 'Bessemer Steel & Assembly', discipline: 'manufacturing', subEra: 22, prerequisites: ['steam_power'], cost: 340, requiredResources: ['iron', 'coal', 'nickel'], requiredInfra: 'factories', effectSummary: '+30% industrial output' },
  { id: 'germ_theory_vaccines', name: 'Germ Theory & Vaccination', discipline: 'medicine', subEra: 22, prerequisites: ['anatomy_quarantine', 'applied_chemistry'], cost: 330, requiredResources: [], requiredInfra: 'hospitals', effectSummary: 'Enables mass vaccination' },
  { id: 'telegraphy_radio', name: 'Electrical Grid & Radio', discipline: 'communications', subEra: 23, prerequisites: ['bessemer_steel', 'calculus_optics'], cost: 360, requiredResources: ['copper', 'aluminium'], effectSummary: '+20% institutional & military coordination' },
  { id: 'internal_combustion', name: 'Armored & Motorized Logistics', discipline: 'transportation', subEra: 24, prerequisites: ['bessemer_steel', 'applied_chemistry'], cost: 380, requiredResources: ['petroleum', 'iron'], effectSummary: 'Unlocks armored vehicles & motorized armies' },
  { id: 'military_aviation', name: 'Powered Flight & Air Power', discipline: 'aviation', subEra: 25, prerequisites: ['internal_combustion'], cost: 400, requiredResources: ['aluminium', 'petroleum'], effectSummary: 'Unlocks reconnaissance & air wings' },
  { id: 'antibiotics_modern_med', name: 'Antibiotics & Modern Surgery', discipline: 'medicine', subEra: 25, prerequisites: ['germ_theory_vaccines'], cost: 390, requiredResources: [], requiredInfra: 'hospitals', effectSummary: 'Slashes infectious mortality' },
  { id: 'nuclear_fission', name: 'Nuclear Physics & Energy', discipline: 'energy', subEra: 26, prerequisites: ['telegraphy_radio', 'calculus_optics'], cost: 460, requiredResources: ['uranium'], requiredInfra: 'universities', effectSummary: 'Unlocks nuclear energy & deterrence doctrine' },
  { id: 'semiconductor_computing', name: 'Transistors & Computing', discipline: 'computing', subEra: 27, prerequisites: ['telegraphy_radio'], cost: 480, requiredResources: ['copper', 'rare_earths'], effectSummary: '+25% science & economic productivity' },
  { id: 'orbital_rocketry', name: 'Orbital Launch & Satellites', discipline: 'space', subEra: 27, prerequisites: ['military_aviation', 'semiconductor_computing'], cost: 520, requiredResources: ['aluminium', 'rare_earths'], effectSummary: 'Unlocks global orbital telemetry' },
  { id: 'packet_networks', name: 'Digital Networks & Cyber', discipline: 'computing', subEra: 28, prerequisites: ['semiconductor_computing'], cost: 540, requiredResources: ['lithium', 'rare_earths'], effectSummary: 'Unlocks Digital Age economy' },
  { id: 'genomic_biotech', name: 'Genomics & Biotechnology', discipline: 'biotechnology', subEra: 29, prerequisites: ['antibiotics_modern_med', 'packet_networks'], cost: 580, requiredResources: ['phosphate'], requiredInfra: 'hospitals', effectSummary: 'Unlocks advanced medical resilience' },
  { id: 'industrial_robotics', name: 'Autonomous Robotics', discipline: 'manufacturing', subEra: 30, prerequisites: ['packet_networks', 'bessemer_steel'], cost: 610, requiredResources: ['lithium', 'cobalt', 'rare_earths'], effectSummary: '+40% industrial automation' },
  { id: 'applied_ai', name: 'Machine Intelligence Systems', discipline: 'artificial_intelligence', subEra: 31, prerequisites: ['packet_networks', 'industrial_robotics'], cost: 660, requiredResources: ['rare_earths', 'lithium'], effectSummary: 'Unlocks AI-assisted research & defense' },
  { id: 'fusion_clean_grid', name: 'High-Density Clean Fusion', discipline: 'energy', subEra: 32, prerequisites: ['nuclear_fission', 'applied_ai'], cost: 720, requiredResources: ['lithium', 'cobalt'], effectSummary: 'Near-zero energy bottleneck' },
  { id: 'interplanetary_logistics', name: 'Deep Space Logistics', discipline: 'space', subEra: 33, prerequisites: ['orbital_rocketry', 'fusion_clean_grid'], cost: 780, requiredResources: ['aluminium', 'rare_earths'], effectSummary: 'Spacefaring civilization infrastructure' },
  { id: 'quantum_synthesis', name: 'Quantum Computing Horizon', discipline: 'artificial_intelligence', subEra: 34, prerequisites: ['applied_ai', 'fusion_clean_grid', 'interplanetary_logistics'], cost: 880, requiredResources: ['rare_earths'], effectSummary: 'Speculative post-scarcity breakthroughs' },
];

export function mapLegacyTierToSubEra(legacyTier: number): number {
  const clamped = clamp(Math.round(legacyTier), 1, 9);
  const firstMatch = HISTORICAL_SUB_ERAS.find((e) => e.legacyTier === clamped);
  return firstMatch ? firstMatch.index : clamped * 3;
}

export function getSubEraInfo(subEraIndex: number): HistoricalSubEra {
  const idx = clamp(Math.round(subEraIndex), 1, HISTORICAL_SUB_ERAS.length);
  return HISTORICAL_SUB_ERAS[idx - 1];
}

export function createInitialTechState(k: Kingdom): TechState {
  const subEraIndex = mapLegacyTierToSubEra(k.techLevel);
  const subEraInfo = getSubEraInfo(subEraIndex);
  const unlockedTechIds = TECH_CATALOG.filter((n) => n.subEra <= subEraIndex).map((n) => n.id);
  const nextNode = TECH_CATALOG.find((n) => !unlockedTechIds.includes(n.id)) ?? TECH_CATALOG[TECH_CATALOG.length - 1];

  const techScores = {} as Record<TechDisciplineExtended, number>;
  for (const d of EXTENDED_DISCIPLINES) {
    techScores[d.id] = clamp(subEraIndex + (d.legacy === 'medicine' ? -1 : 0), 1, 34);
  }

  return {
    subEraIndex,
    subEraName: subEraInfo.name,
    unlockedTechIds,
    currentResearchId: nextNode.id,
    researchProgress: clamp(k.techProgress, 0, 99),
    researchPointsPerYear: 14 + k.infrastructure.universities * 8,
    educationAccess: clamp(20 + k.infrastructure.universities * 12 + k.techLevel * 6, 10, 96),
    institutionSupport: clamp(40 + k.techLevel * 5, 20, 95),
    skilledLaborFactor: clamp(18 + k.urbanization * 0.6 + k.infrastructure.workshops * 5, 10, 95),
    culturalSupport: clamp(k.stability * 0.6 + (k.ruler.personality === 'economic' ? 18 : 8), 15, 95),
    diffusedTechCount: 0,
    techScores,
  };
}

export function ensureTechState(k: Kingdom): TechState {
  if (!k.techTree || !k.techTree.techScores || !Array.isArray(k.techTree.unlockedTechIds)) {
    k.techTree = createInitialTechState(k);
  }
  return k.techTree;
}

function getStockpileCount(k: Kingdom, res: ResourceIdExtended): number {
  if (k.stockpiles && typeof k.stockpiles[res] === 'number') {
    return k.stockpiles[res]!;
  }
  if (res === 'food') return k.food;
  if (res === 'iron' || res === 'gold' || res === 'timber' || res === 'stone' || res === 'coal') {
    return k.resources[res];
  }
  return 0;
}

export function syncLegacyTechFromTree(k: Kingdom): void {
  const tree = ensureTechState(k);
  const subEra = getSubEraInfo(tree.subEraIndex);
  k.techLevel = subEra.legacyTier;
  k.techProgress = tree.subEraIndex >= 34 ? 100 : clamp(Math.round(tree.researchProgress), 0, 99);
  const node = TECH_CATALOG.find((n) => n.id === tree.currentResearchId);
  if (node) k.activeResearch = node.name;

  // Map 20 trees -> 5 summary disciplines (1..9)
  const mapScore = (score: number) => clamp(Math.ceil(score / 3.8), 1, 9);
  k.disciplines.agriculture = mapScore(tree.techScores.agriculture);
  k.disciplines.engineering = mapScore(Math.max(tree.techScores.engineering, tree.techScores.metallurgy, tree.techScores.manufacturing));
  k.disciplines.medicine = mapScore(Math.max(tree.techScores.medicine, tree.techScores.biotechnology));
  k.disciplines.military = mapScore(Math.max(tree.techScores.military, tree.techScores.naval, tree.techScores.aviation));
  k.disciplines.science = mapScore(Math.max(tree.techScores.physics, tree.techScores.computing, tree.techScores.mathematics));
}

/**
 * Advances research according to education, research institutions, skilled labor,
 * economic capacity, resource readiness, cultural support, and cross-border diffusion
 * (NOT merely passing years!).
 */
export function stepTechnology(
  world: WorldState,
  k: Kingdom,
  researchLaborBonus: number,
  rng: SeededRNG,
  addChronicleFn: (w: WorldState, ev: Omit<ChronicleEvent, 'id'>) => void
): void {
  const tree = ensureTechState(k);
  const unlockedSet = new Set(tree.unlockedTechIds);

  tree.educationAccess = clamp(
    Math.round(k.society?.educationIndex ?? 18 + k.infrastructure.universities * 12 + k.techLevel * 5),
    8,
    99
  );
  tree.institutionSupport = clamp(
    Math.round((k.institutions?.institutions.find((i) => i.kind === 'research_institutions')?.efficiency ?? 50) + k.infrastructure.universities * 6),
    15,
    99
  );
  tree.skilledLaborFactor = clamp(Math.round(k.society?.skilledLaborShare ?? 20), 8, 96);
  const budgetResearchPct = k.economy?.budget.research ?? 14;
  tree.culturalSupport = clamp(
    Math.round(k.stability * 0.45 + budgetResearchPct * 1.8 - (k.government === 'Theocracy' ? 8 : 0)),
    12,
    98
  );

  // Pick next valid tech node whose prerequisites are met (non-linear specialization allowed!)
  let currentNode = TECH_CATALOG.find((n) => n.id === tree.currentResearchId);
  if (!currentNode || unlockedSet.has(currentNode.id)) {
    const eligible = TECH_CATALOG.filter(
      (n) => !unlockedSet.has(n.id) && n.prerequisites.every((pre) => unlockedSet.has(pre))
    );
    if (eligible.length > 0) {
      // Personality skews branch preference
      const p = k.ruler.personality;
      eligible.sort((a, b) => {
        const bias = (node: TechNode) =>
          (p === 'militaristic' && (node.discipline === 'military' || node.discipline === 'metallurgy' || node.discipline === 'aviation') ? -3 : 0) +
          (p === 'economic' && (node.discipline === 'manufacturing' || node.discipline === 'transportation' || node.discipline === 'agriculture') ? -3 : 0) +
          (p === 'diplomatic' && (node.discipline === 'medicine' || node.discipline === 'communications' || node.discipline === 'biotechnology') ? -2 : 0);
        return a.subEra + bias(a) - (b.subEra + bias(b));
      });
      currentNode = eligible[0];
      tree.currentResearchId = currentNode.id;
    }
  }

  // Economic capacity & crisis penalty
  const econHealth = k.economy?.inDefault ? 0.45 : k.treasury > 300 ? 1.05 : 0.72;
  const literacyDrag = tree.educationAccess < 20 ? 0.55 : 1.0;

  let resourceBonus = 1.0;
  if (currentNode && currentNode.requiredResources.length > 0) {
    const met = currentNode.requiredResources.filter((r) => getStockpileCount(k, r) > 5).length;
    resourceBonus = 0.55 + 0.45 * (met / currentNode.requiredResources.length);
  }

  const ptsPerYear = Math.max(
    4,
    Math.round(
      (6 +
        tree.educationAccess * 0.28 +
        tree.institutionSupport * 0.24 +
        tree.skilledLaborFactor * 0.2 +
        researchLaborBonus * 1.8 +
        budgetResearchPct * 0.75 +
        (tree.culturalSupport > 60 ? 5 : 0)) *
        econHealth *
        literacyDrag *
        resourceBonus
    )
  );
  tree.researchPointsPerYear = ptsPerYear;

  if (currentNode && !unlockedSet.has(currentNode.id)) {
    const progressPctDelta = (ptsPerYear / Math.max(30, currentNode.cost)) * 100;
    tree.researchProgress = Math.min(100, tree.researchProgress + progressPctDelta);

    if (tree.researchProgress >= 100) {
      unlockedSet.add(currentNode.id);
      tree.unlockedTechIds = Array.from(unlockedSet);
      tree.researchProgress = 0;
      tree.techScores[currentNode.discipline] = clamp(
        Math.max(tree.techScores[currentNode.discipline] + 2, currentNode.subEra),
        1,
        34
      );

      // Compute effective sub-era dynamically from breadth & peak tech mastery
      const highestTechEra = Math.max(
        tree.subEraIndex,
        ...TECH_CATALOG.filter((n) => unlockedSet.has(n.id)).map((n) => n.subEra)
      );
      if (highestTechEra > tree.subEraIndex) {
        tree.subEraIndex = clamp(highestTechEra, 1, 34);
        const eraObj = getSubEraInfo(tree.subEraIndex);
        tree.subEraName = eraObj.name;
        addChronicleFn(world, {
          year: world.year,
          type: 'discovery',
          title: `${k.name} Advances to ${eraObj.name} (${currentNode.name})`,
          description: `Researchers in ${k.capitalName} mastered ${currentNode.name}, propelling ${k.name} into the ${eraObj.name}.`,
          location: k.capitalName,
          kingdomIds: [k.id],
          consequence: `${currentNode.effectSummary}`,
        });
      }
    }
  }

  // Cross-border Tech Diffusion (Trade, Alliances, Espionage, Scientific Exchange)
  const partners = world.relations.filter(
    (r) =>
      (r.kingdomAId === k.id || r.kingdomBId === k.id) &&
      (r.treaty === 'trade' || r.treaty === 'alliance')
  );
  if (partners.length > 0 && rng.chance(0.22)) {
    for (const rel of partners) {
      const otherId = rel.kingdomAId === k.id ? rel.kingdomBId : rel.kingdomAId;
      const other = world.kingdoms.find((o) => o.id === otherId && o.status !== 'collapsed');
      if (!other || !other.techTree) continue;
      const transfer = other.techTree.unlockedTechIds.find((tid) => {
        if (unlockedSet.has(tid)) return false;
        const node = TECH_CATALOG.find((n) => n.id === tid);
        return node ? node.prerequisites.every((p) => unlockedSet.has(p)) : false;
      });
      if (transfer) {
        const node = TECH_CATALOG.find((n) => n.id === transfer)!;
        unlockedSet.add(transfer);
        tree.unlockedTechIds = Array.from(unlockedSet);
        tree.diffusedTechCount += 1;
        tree.techScores[node.discipline] = clamp(Math.max(tree.techScores[node.discipline] + 1, node.subEra), 1, 34);
        break;
      }
    }
  }

  syncLegacyTechFromTree(k);
}
