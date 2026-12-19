import { ensureDemographics, syncProvinceDemographics } from './demographics';
import { ensureEconomy } from './economy';
import { ensureHealth } from './health';
import { initializeLivingEconomy } from './livingEconomy';
import { syncWorldMemoriesBaseline } from './memory';
import { ensureMilitaryExtended } from './military';
import { ensureInstitutions, ensurePolitics, getGovernmentRule } from './politics';
import { ensureKingdomStockpiles, initializeWorldMarketPrices, seedProvinceDeposits } from './resources';
import { SeededRNG } from './rng';
import { ensureSociety } from './society';
import { DISCIPLINE_TOPICS, ensureTechState, syncLegacyTechFromTree } from './tech';
import { DEFAULT_MODEL_BY_PROVIDER, ensureKingdomAIBudget } from './aiScheduler';
import {
  AIProviderId,
  AISettings,
  ChronicleEvent,
  Citizen,
  CitizenRole,
  DiplomaticRelation,
  GovernmentType,
  Kingdom,
  PersonalityType,
  ResourceType,
  RiverPath,
  TechDiscipline,
  TerrainType,
  Territory,
  WorldConfig,
  WorldState,
} from './types';

const MAP_W = 600;
const MAP_H = 440;
const MARGIN_X = 24;
const MARGIN_Y = 22;

const KINGDOM_PRESETS: Array<{
  name: string;
  adj: string;
  capital: string;
  color: string;
  secondary: string;
  emblem: Kingdom['emblem'];
}> = [
  { name: 'Kingdom of Aurelia', adj: 'Aurelian', capital: 'Aurelion', color: '#C6A45A', secondary: '#3F2E00', emblem: 'crown' },
  { name: 'Ironhold Covenant', adj: 'Ironhold', capital: 'Kraghammer', color: '#B8322E', secondary: '#591311', emblem: 'tower' },
  { name: 'Grand Duchy of Valengrad', adj: 'Valengrad', capital: 'Valengrad', color: '#8294A7', secondary: '#203242', emblem: 'eagle' },
  { name: 'Sylvan Reach', adj: 'Sylvan', capital: 'Oakhaven', color: '#2E6B4E', secondary: '#143525', emblem: 'tree' },
  { name: 'Free Cities of Myr', adj: 'Myrish', capital: 'Myr', color: '#7F8FC2', secondary: '#1D2E5B', emblem: 'star' },
  { name: 'Emirate of Qadir', adj: 'Qadiri', capital: 'Port Qadir', color: '#D49A3A', secondary: '#473107', emblem: 'crescent' },
  { name: 'Valkor Dominion', adj: 'Valkorian', capital: 'Valkorheim', color: '#9D6B53', secondary: '#362118', emblem: 'lion' },
  { name: 'Thalassian League', adj: 'Thalassian', capital: 'Corallia', color: '#4E8D9C', secondary: '#16333B', emblem: 'anchor' },
  { name: 'Ashen Marches', adj: 'Ashen', capital: 'Cinderkeep', color: '#A3586D', secondary: '#3B1923', emblem: 'tower' },
  { name: 'Solari Principality', adj: 'Solari', capital: 'Helios', color: '#D1A94E', secondary: '#423310', emblem: 'star' },
  { name: 'Varkhan Khanate', adj: 'Varkhani', capital: 'Orda-Balyk', color: '#C26D4A', secondary: '#422013', emblem: 'lion' },
  { name: 'Elarion Republic', adj: 'Elarion', capital: 'Elaris', color: '#648F84', secondary: '#1C302B', emblem: 'eagle' },
  { name: 'Thaloria Crownlands', adj: 'Thalorian', capital: 'Thalor', color: '#8E7AB5', secondary: '#2B223D', emblem: 'crown' },
  { name: 'Borean Hold', adj: 'Borean', capital: 'Frostgard', color: '#6D92B8', secondary: '#1B2A3B', emblem: 'anchor' },
  { name: 'Zahara Sultanate', adj: 'Zaharan', capital: 'Al-Zahar', color: '#C48A3B', secondary: '#3E2A0E', emblem: 'crescent' },
  { name: 'Verdant Pact', adj: 'Verdant', capital: 'Mosskeep', color: '#4E875E', secondary: '#172E1E', emblem: 'tree' },
];

const FIRST_NAMES = [
  'Valerius', 'Katarina', 'Thorin', 'Lyra', 'Cassian', 'Isolde', 'Tariq', 'Seraphina',
  'Marcus', 'Aeliana', 'Kaelen', 'Soren', 'Helena', 'Roderick', 'Nadia', 'Balthazar',
  'Freya', 'Alaric', 'Miriam', 'Darius', 'Octavia', 'Cyrus', 'Elena', 'Garrick',
];

const DYNASTIES = [
  'Vance', 'Thorne', 'Aurelius', 'Kragsson', 'Valen', 'Qadiri', 'Stormwind', 'Blackwood',
  'Solari', 'Varkhan', 'Elaris', 'Castell', 'Drakomir', 'Haldane', 'Moreau', 'Zahar',
];

const PROVINCE_PREFIXES = [
  'Silver', 'Ashen', 'Gold', 'Oak', 'Iron', 'Frost', 'Sun', 'Storm', 'High', 'Amber',
  'Deep', 'Red', 'Stone', 'Dawn', 'Dusk', 'Green', 'Salt', 'Wind', 'River', 'Crown',
];

const PROVINCE_SUFFIXES = [
  'watch', 'vale', 'reach', 'hold', 'march', 'ford', 'haven', 'hollow', 'peak', 'stead',
  'crest', 'gate', 'plain', 'coast', 'wood', 'fen', 'ridge', 'field', 'port', 'spire',
];

const GOVERNMENTS: GovernmentType[] = [
  'Absolute Monarchy',
  'Constitutional Monarchy',
  'Parliamentary Monarchy',
  'Presidential Republic',
  'Parliamentary Republic',
  'Federal Republic',
  'Empire',
  'Oligarchy',
  'Aristocratic Government',
  'Theocracy',
  'Military Junta',
  'Dictatorship',
  'One-Party State',
  'Tribal Confederation',
  'City-State',
];

const PERSONALITIES: PersonalityType[] = [
  'diplomatic',
  'militaristic',
  'expansionist',
  'economic',
  'defensive',
  'opportunistic',
  'isolationist',
  'ambitious',
  'cautious',
  'unpredictable',
];

const CITIZEN_ROLES: CitizenRole[] = [
  'General',
  'Governor',
  'Noble',
  'Merchant',
  'Scientist',
  'Religious Leader',
  'Envoy',
  'Revolutionary',
];

const TRAIT_POOL = [
  'Calculating', 'Shrewd', 'Idealistic', 'Ruthless', 'Charismatic', 'Pious',
  'Stoic', 'Inventive', 'Loyal', 'Ambitious', 'Brave', 'Frugal',
];

const DEFAULT_AI_ASSIGNMENTS: Array<{ provider: AIProviderId; model: string }> = [
  { provider: 'openrouter', model: DEFAULT_MODEL_BY_PROVIDER.openrouter },
  { provider: 'nvidia', model: DEFAULT_MODEL_BY_PROVIDER.nvidia },
  { provider: 'grok', model: DEFAULT_MODEL_BY_PROVIDER.grok },
  { provider: 'glm5', model: DEFAULT_MODEL_BY_PROVIDER.glm5 },
  { provider: 'local', model: DEFAULT_MODEL_BY_PROVIDER.local },
];

type Point = [number, number];

function clipPolygonHalfPlane(poly: Point[], ax: number, ay: number, bx: number, by: number): Point[] {
  // Keep points p closer to (ax, ay) than (bx, by): (p - mid) . (b - a) <= 0
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  const nx = bx - ax;
  const ny = by - ay;
  const inside = (p: Point) => (p[0] - mx) * nx + (p[1] - my) * ny <= 1e-6;
  const intersect = (p1: Point, p2: Point): Point => {
    const d1 = (p1[0] - mx) * nx + (p1[1] - my) * ny;
    const d2 = (p2[0] - mx) * nx + (p2[1] - my) * ny;
    const t = d1 / (d1 - d2 || 1e-9);
    return [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1])];
  };

  const out: Point[] = [];
  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const currIn = inside(curr);
    const prevIn = inside(prev);
    if (currIn) {
      if (!prevIn) out.push(intersect(prev, curr));
      out.push(curr);
    } else if (prevIn) {
      out.push(intersect(prev, curr));
    }
  }
  return out;
}

function polygonCentroid(poly: Point[]): Point {
  if (poly.length === 0) return [MAP_W / 2, MAP_H / 2];
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p[0];
    y += p[1];
  }
  return [Math.round(x / poly.length), Math.round(y / poly.length)];
}

function roundPoly(poly: Point[]): Point[] {
  return poly.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
}

function shareEdge(a: Point[], b: Point[]): boolean {
  let shared = 0;
  for (const pa of a) {
    for (const pb of b) {
      const dx = pa[0] - pb[0];
      const dy = pa[1] - pb[1];
      if (dx * dx + dy * dy < 4.5) {
        shared++;
        break;
      }
    }
    if (shared >= 2) return true;
  }
  return false;
}

function computeElevation(
  x: number,
  y: number,
  distribution: WorldConfig['terrain'],
  rng: SeededRNG,
  phaseA: number,
  phaseB: number
): number {
  const nx = (x - MAP_W * 0.5) / (MAP_W * 0.5);
  const ny = (y - MAP_H * 0.5) / (MAP_H * 0.5);
  const wave1 = Math.sin(nx * 3.1 + phaseA) * Math.cos(ny * 2.7 + phaseB);
  const wave2 = 0.5 * Math.sin(nx * 6.3 - phaseB) * Math.sin(ny * 5.2 + phaseA);
  const jitter = (rng.next() - 0.5) * 0.25;
  const distEdge = Math.max(Math.abs(nx), Math.abs(ny));

  if (distribution === 'pangaea') {
    const radial = Math.hypot(nx * 0.9, ny * 1.05);
    return 0.72 - radial * 0.88 + wave1 * 0.22 + wave2 * 0.14 + jitter;
  }
  if (distribution === 'archipelago') {
    return 0.08 + Math.sin(nx * 5.4 + phaseA) * Math.cos(ny * 4.9 + phaseB) * 0.62 + wave2 * 0.35 + jitter - distEdge * 0.25;
  }
  if (distribution === 'shattered_fjords') {
    return 0.22 + Math.sin(nx * 4.4 + ny * 3.1 + phaseA) * 0.45 + wave2 * 0.4 + jitter - distEdge * 0.22;
  }
  // Continental: two major continental lobes separated by a central sea
  const westLobe = Math.exp(-((nx + 0.46) ** 2 / 0.22 + (ny * 0.95) ** 2 / 0.46));
  const eastLobe = Math.exp(-((nx - 0.48) ** 2 / 0.24 + (ny * 0.95) ** 2 / 0.48));
  const southIsle = Math.exp(-((nx - 0.02) ** 2 / 0.12 + (ny - 0.58) ** 2 / 0.14)) * 0.75;
  return Math.max(westLobe, eastLobe, southIsle) * 0.95 + wave1 * 0.2 + wave2 * 0.12 + jitter - 0.34;
}

function chooseTerrain(elev: number, nyNorm: number, climate: WorldConfig['climate'], rng: SeededRNG): TerrainType {
  if (elev > 0.55) return 'mountains';
  if (elev > 0.36) return 'hills';
  const lat = Math.abs(nyNorm);
  if (climate === 'glacial' && (lat > 0.25 || rng.chance(0.45))) return 'tundra';
  if (climate === 'arid' && (lat < 0.65 && rng.chance(0.6))) return 'desert';
  if (climate === 'monsoon') return rng.chance(0.5) ? 'forest' : 'fertile';
  if (lat > 0.76) return 'tundra';
  const r = rng.next();
  if (r < 0.28) return 'fertile';
  if (r < 0.56) return 'plains';
  if (r < 0.84) return 'forest';
  return 'desert';
}

function chooseResource(terrain: TerrainType, abundance: WorldConfig['resources'], rng: SeededRNG): ResourceType {
  const pool: Record<TerrainType, ResourceType[]> = {
    fertile: ['grain', 'grain', 'spices'],
    plains: ['grain', 'iron', 'timber'],
    forest: ['timber', 'timber', 'spices'],
    hills: ['iron', 'stone', 'coal'],
    mountains: ['iron', 'gold', 'stone', 'coal'],
    desert: ['gold', 'spices', 'stone'],
    tundra: ['timber', 'iron', 'coal'],
  };
  const chosen = rng.pick(pool[terrain]);
  if (abundance === 'abundant' && rng.chance(0.22)) return 'gold';
  return chosen;
}

function createCitizen(
  rng: SeededRNG,
  kingdom: Kingdom,
  role: CitizenRole,
  year: number,
  index: number
): Citizen {
  const first = rng.pick(FIRST_NAMES);
  const house = rng.pick(DYNASTIES);
  const age = rng.int(24, 62);
  const traits = [rng.pick(TRAIT_POOL), rng.pick(TRAIT_POOL)].filter((v, i, a) => a.indexOf(v) === i);
  const spouse = rng.chance(0.7) ? `${rng.pick(FIRST_NAMES)} ${rng.pick(DYNASTIES)}` : null;
  const heir = spouse && age > 30 ? `${rng.pick(FIRST_NAMES)} ${house}` : null;

  return {
    id: `cit_${kingdom.id}_${index}_${rng.int(100, 999)}`,
    kingdomId: kingdom.id,
    name: `${role === 'Noble' ? 'Lady/Lord ' : ''}${first} ${house}`.replace('Lady/Lord ', rng.chance(0.5) ? 'Lord ' : 'Lady '),
    age,
    role,
    house: `House ${house}`,
    traits,
    wealth: rng.int(1800, 18500),
    estates: rng.int(1, 4),
    loyalty: role === 'Revolutionary' ? rng.int(12, 42) : rng.int(58, 96),
    influence: rng.int(35, 92),
    ambition:
      role === 'General'
        ? 'Command victorious campaigns along the frontier'
        : role === 'Scientist'
        ? 'Pioneer next-generation metallurgy and cartography'
        : role === 'Revolutionary'
        ? 'Dismantle aristocratic monopolies and rewrite the charter'
        : 'Expand house influence in the royal council',
    fatherName: `Lord ${rng.pick(FIRST_NAMES)} ${house}`,
    spouseName: spouse,
    heirName: heir,
    relationships: [
      {
        targetName: `${kingdom.ruler.title} ${kingdom.ruler.name}`,
        role: 'Sovereign',
        affinity: role === 'Revolutionary' ? -45 : rng.int(32, 88),
      },
    ],
    history: [
      {
        year: Math.max(1, year - rng.int(2, 10)),
        text: `Appointed ${role} in ${kingdom.capitalName}.`,
      },
    ],
    alive: true,
  };
}

export function generateWorld(config: WorldConfig, customAssignments?: Record<number, { provider: AIProviderId; model: string }>): WorldState {
  const rng = new SeededRNG(config.seed);
  const startYear = 1200;

  const dims =
    config.size === 'small'
      ? { cols: 7, rows: 5 }
      : config.size === 'colossal'
      ? { cols: 11, rows: 7 }
      : { cols: 9, rows: 6 };

  const sites: Point[] = [];
  const stepX = (MAP_W - MARGIN_X * 2) / dims.cols;
  const stepY = (MAP_H - MARGIN_Y * 2) / dims.rows;

  for (let r = 0; r < dims.rows; r++) {
    for (let c = 0; c < dims.cols; c++) {
      const jx = (rng.next() - 0.5) * stepX * 0.65;
      const jy = (rng.next() - 0.5) * stepY * 0.65;
      sites.push([
        MARGIN_X + (c + 0.5) * stepX + jx,
        MARGIN_Y + (r + 0.5) * stepY + jy,
      ]);
    }
  }

  const baseBox: Point[] = [
    [MARGIN_X, MARGIN_Y],
    [MAP_W - MARGIN_X, MARGIN_Y],
    [MAP_W - MARGIN_X, MAP_H - MARGIN_Y],
    [MARGIN_X, MAP_H - MARGIN_Y],
  ];

  const polys: Point[][] = sites.map((site, idx) => {
    let poly = baseBox;
    for (let j = 0; j < sites.length; j++) {
      if (idx === j) continue;
      poly = clipPolygonHalfPlane(poly, site[0], site[1], sites[j][0], sites[j][1]);
      if (poly.length < 3) break;
    }
    return roundPoly(poly);
  });

  const phaseA = rng.next() * Math.PI * 2;
  const phaseB = rng.next() * Math.PI * 2;

  const elevations = sites.map(([x, y]) => computeElevation(x, y, config.terrain, rng, phaseA, phaseB));

  // Ensure enough land cells for requested kingdoms
  const sortedByElev = elevations
    .map((e, i) => ({ e, i }))
    .sort((a, b) => b.e - a.e);

  const minLandCount = Math.max(config.kingdomCount * 2 + 4, Math.floor(sites.length * 0.48));
  const isLand = elevations.map((e) => e > 0.02);
  let landCount = isLand.filter(Boolean).length;
  for (let k = 0; k < sortedByElev.length && landCount < minLandCount; k++) {
    const idx = sortedByElev[k].i;
    if (!isLand[idx]) {
      isLand[idx] = true;
      elevations[idx] = Math.max(0.08, elevations[idx] + 0.25);
      landCount++;
    }
  }

  // Adjacency graph over all cells
  const rawNeighbors: number[][] = sites.map(() => []);
  for (let i = 0; i < polys.length; i++) {
    for (let j = i + 1; j < polys.length; j++) {
      if (shareEdge(polys[i], polys[j])) {
        rawNeighbors[i].push(j);
        rawNeighbors[j].push(i);
      }
    }
  }

  const usedNames = new Set<string>();
  const genTerritoryName = () => {
    for (let tries = 0; tries < 25; tries++) {
      const candidate = `${rng.pick(PROVINCE_PREFIXES)}${rng.pick(PROVINCE_SUFFIXES)}`;
      if (!usedNames.has(candidate)) {
        usedNames.add(candidate);
        return candidate;
      }
    }
    return `Province ${usedNames.size + 1}`;
  };

  const landIndices = isLand.map((v, i) => (v ? i : -1)).filter((i) => i >= 0);
  const indexToTerritoryId = new Map<number, string>();
  landIndices.forEach((idx, n) => indexToTerritoryId.set(idx, `terr_${n + 1}`));

  const territories: Territory[] = landIndices.map((idx) => {
    const poly = polys[idx];
    const [cx, cy] = polygonCentroid(poly);
    const nyNorm = (cy - MAP_H * 0.5) / (MAP_H * 0.5);
    const terrain = chooseTerrain(elevations[idx], nyNorm, config.climate, rng);
    const resource = chooseResource(terrain, config.resources, rng);
    const isCoastal = rawNeighbors[idx].some((nIdx) => !isLand[nIdx]) || rawNeighbors[idx].length < 4;
    const tNeighbors = rawNeighbors[idx]
      .filter((nIdx) => isLand[nIdx])
      .map((nIdx) => indexToTerritoryId.get(nIdx)!)
      .filter(Boolean);

    const name = genTerritoryName();
    const baseTerr: Territory = {
      id: indexToTerritoryId.get(idx)!,
      name,
      ownerId: null,
      occupierId: null,
      terrain,
      resource,
      isCoastal,
      hasRiver: false,
      population: Math.round(rng.int(45, 160) * 1000 * (config.populationScale / 4)),
      development: rng.int(1, 4),
      fortLevel: terrain === 'mountains' ? 2 : 1,
      cx,
      cy,
      polygon: poly,
      neighbors: tNeighbors,
      settlementName: name,
      isCapital: false,
    };
    baseTerr.deposits = seedProvinceDeposits(baseTerr, config.resources, rng);
    return baseTerr;
  });

  const terrById = new Map(territories.map((t) => [t.id, t]));

  // Generate 2-4 rivers from high terrain toward coast
  const rivers: RiverPath[] = [];
  const highTerritories = territories.filter((t) => t.terrain === 'mountains' || t.terrain === 'hills');
  const riverSources = highTerritories.slice(0, Math.min(4, Math.max(2, Math.floor(territories.length / 12))));
  for (let rIdx = 0; rIdx < riverSources.length; rIdx++) {
    const path: Point[] = [];
    let current: Territory | undefined = riverSources[rIdx];
    const visited = new Set<string>();
    for (let step = 0; step < 6 && current; step++) {
      const currTerr: Territory = current;
      visited.add(currTerr.id);
      currTerr.hasRiver = true;
      path.push([currTerr.cx, currTerr.cy]);
      if (currTerr.isCoastal && step > 0) break;
      const nextIds: string[] = currTerr.neighbors.filter((nid) => !visited.has(nid));
      if (nextIds.length === 0) break;
      const nextTerr: Territory | undefined = nextIds
        .map((nid) => terrById.get(nid))
        .filter((t): t is Territory => Boolean(t))
        .sort((a, b) => (a.isCoastal ? -1 : 1) - (b.isCoastal ? -1 : 1))[0];
      current = nextTerr;
    }
    if (path.length >= 2) {
      rivers.push({ id: `river_${rIdx + 1}`, points: path });
    }
  }

  // Pick well-spaced starting capitals
  const kCount = Math.max(2, Math.min(config.kingdomCount, Math.min(16, territories.length)));
  const capitals: Territory[] = [];
  const available = [...territories];

  // Start with a coastal or fertile hub
  const firstCap =
    available.find((t) => t.terrain === 'fertile' || t.isCoastal) ?? available[0];
  capitals.push(firstCap);

  while (capitals.length < kCount && capitals.length < available.length) {
    let bestTerr = available[0];
    let bestMinDist = -1;
    for (const cand of available) {
      if (capitals.some((c) => c.id === cand.id)) continue;
      const minDist = Math.min(...capitals.map((c) => Math.hypot(c.cx - cand.cx, c.cy - cand.cy)));
      if (minDist > bestMinDist) {
        bestMinDist = minDist;
        bestTerr = cand;
      }
    }
    capitals.push(bestTerr);
  }

  const kingdoms: Kingdom[] = capitals.map((cap, i) => {
    const preset = KINGDOM_PRESETS[i % KINGDOM_PRESETS.length];
    const id = `k_${i + 1}`;
    const assignment = customAssignments?.[i] ?? DEFAULT_AI_ASSIGNMENTS[i % DEFAULT_AI_ASSIGNMENTS.length];
    const gov = rng.pick(GOVERNMENTS);
    const personality = rng.pick(PERSONALITIES);
    const rulerFirst = rng.pick(FIRST_NAMES);
    const rulerDynasty = rng.pick(DYNASTIES);

    cap.ownerId = id;
    cap.isCapital = true;
    cap.settlementName = preset.capital;
    cap.name = preset.capital;
    cap.development = Math.max(cap.development, 4);
    cap.population = Math.round(cap.population * 1.45);

    const govRule = getGovernmentRule(gov);

    const techTier = Math.max(1, Math.min(9, config.startingTechLevel));
    const abundMult = config.resources === 'abundant' ? 1.4 : config.resources === 'scarce' ? 0.7 : 1.0;

    return {
      id,
      name: preset.name,
      adjective: preset.adj,
      color: preset.color,
      secondaryColor: preset.secondary,
      emblem: preset.emblem,
      status: 'active',
      vassalOfId: null,
      capitalTerritoryId: cap.id,
      capitalName: preset.capital,
      government: gov,
      successionLaw: govRule.successionLaw,
      ruler: {
        id: `ruler_${id}`,
        name: `${rulerFirst} ${rulerDynasty}`,
        title: govRule.leaderTitle,
        age: rng.int(26, 56),
        dynasty: `House ${rulerDynasty}`,
        personality,
        riskTolerance: rng.int(25, 85),
        objectives: [
          personality === 'economic'
            ? `Expand guilds and trade routes from ${preset.capital}`
            : personality === 'militaristic' || personality === 'expansionist'
            ? `Fortify border marches and project military strength`
            : `Maintain domestic stability and forge enduring treaties`,
          `Advance ${rng.pick(Object.values(DISCIPLINE_TOPICS).flat())} research`,
        ],
        memories: [`Ascended to lead ${preset.name} in ${startYear} A.F.`],
        legitimacy: rng.int(65, 95),
      },
      population: cap.population,
      urbanization: rng.int(16, 38),
      treasury: Math.round(rng.int(1400, 3200) * abundMult),
      taxRate: rng.int(10, 18),
      food: Math.round(rng.int(900, 1800) * abundMult),
      foodDemand: 0,
      resources: {
        grain: Math.round(240 * abundMult),
        iron: Math.round((cap.terrain === 'mountains' || cap.terrain === 'hills' ? 190 : 80) * abundMult),
        gold: Math.round((cap.terrain === 'mountains' ? 95 : 40) * abundMult),
        timber: Math.round((cap.terrain === 'forest' ? 220 : 100) * abundMult),
        stone: Math.round(140 * abundMult),
        spices: Math.round((cap.isCoastal ? 90 : 30) * abundMult),
        coal: Math.round(60 * abundMult),
      },
      military: {
        infantry: rng.int(4500, 11000),
        cavalry: rng.int(1200, 3500),
        siege: techTier >= 3 ? rng.int(400, 1400) : 0,
        navy: cap.isCoastal ? rng.int(15, 45) : 0,
        morale: rng.int(72, 92),
        upkeep: 0,
        generalName: `General ${rng.pick(FIRST_NAMES)} ${rng.pick(DYNASTIES)}`,
      },
      infrastructure: {
        farms: cap.terrain === 'fertile' ? 3 : 2,
        roads: techTier >= 2 ? 2 : 0,
        markets: techTier >= 3 ? 2 : 0,
        mines: cap.terrain === 'mountains' || cap.terrain === 'hills' ? 2 : 1,
        fortifications: cap.terrain === 'mountains' ? 2 : 1,
        workshops: techTier >= 4 ? 1 : 0,
        ports: cap.isCoastal && techTier >= 4 ? 2 : cap.isCoastal ? 1 : 0,
        universities: techTier >= 6 ? 1 : 0,
        hospitals: techTier >= 6 ? 1 : 0,
        factories: techTier >= 7 ? 1 : 0,
      },
      techLevel: techTier,
      techProgress: rng.int(10, 55),
      activeResearch: rng.pick(DISCIPLINE_TOPICS[rng.pick<TechDiscipline>(['agriculture', 'engineering', 'medicine', 'military', 'science'])]),
      disciplines: {
        agriculture: techTier,
        engineering: techTier,
        medicine: Math.max(1, techTier - (rng.chance(0.4) ? 1 : 0)),
        military: techTier,
        science: techTier,
      },
      stability: rng.int(68, 90),
      happiness: rng.int(64, 88),
      corruption: rng.int(6, 22),
      influence: rng.int(40, 82),
      aiConfig: {
        provider: assignment.provider,
        model: assignment.model,
        secondaryProvider:
          assignment.provider === 'openrouter'
            ? 'nvidia'
            : assignment.provider === 'nvidia'
            ? 'openrouter'
            : assignment.provider === 'grok'
            ? 'openrouter'
            : assignment.provider === 'glm5'
            ? 'nvidia'
            : 'local',
        secondaryModel:
          assignment.provider === 'openrouter'
            ? DEFAULT_MODEL_BY_PROVIDER.nvidia
            : assignment.provider === 'nvidia'
            ? DEFAULT_MODEL_BY_PROVIDER.openrouter
            : assignment.provider === 'grok'
            ? DEFAULT_MODEL_BY_PROVIDER.openrouter
            : assignment.provider === 'glm5'
            ? DEFAULT_MODEL_BY_PROVIDER.nvidia
            : DEFAULT_MODEL_BY_PROVIDER.local,
        enabled: assignment.provider !== 'local',
        lastDecisionYear: startYear,
        lastDecisionStatus: 'executed',
        lastReasoning: `Prioritizing domestic consolidation in ${preset.capital} following the founding charter.`,
        lastActionSummary: 'Consolidated royal administration',
        lastOutcomeNote: `Founding charter enacted in ${startYear} A.F.`,
        pendingDecision: null,
        decisionHistory: [
          {
            id: `dec_init_${id}_${startYear}`,
            action: 'hold_steady',
            edictTitle: 'Consolidated royal administration',
            reasoning: `Prioritizing domestic consolidation in ${preset.capital} following the founding charter.`,
            issuedYear: startYear,
            resolvedYear: startYear,
            status: 'executed',
            outcomeNote: `Initial administration established in ${preset.capital}.`,
            source: 'local',
          },
        ],
      },
      blessedUntilYear: 0,
      cursedUntilYear: 0,
      lastPopGrowthPct: 1.2,
      lastTreasuryDelta: 120,
    };
  });

  // Expand kingdoms organically into unclaimed neighboring territories
  let expanded = true;
  let round = 0;
  while (expanded && round < 5) {
    expanded = false;
    round++;
    for (const k of kingdoms) {
      const owned = territories.filter((t) => t.ownerId === k.id);
      const frontier = owned
        .flatMap((t) => t.neighbors.map((nid) => terrById.get(nid)!))
        .filter((t) => t && t.ownerId === null);
      if (frontier.length > 0) {
        const claimed = rng.pick(frontier);
        claimed.ownerId = k.id;
        k.population += claimed.population;
        if (claimed.isCoastal && k.infrastructure.ports === 0) {
          k.infrastructure.ports = 1;
          k.military.navy = Math.max(k.military.navy, 12);
        }
        expanded = true;
      }
    }
  }

  // Generate notable citizens (4 per kingdom)
  const citizens: Citizen[] = [];
  for (const k of kingdoms) {
    const roles: CitizenRole[] = ['General', 'Governor', 'Scientist', rng.pick(['Merchant', 'Envoy', 'Religious Leader', 'Noble'])];
    roles.forEach((role, idx) => {
      citizens.push(createCitizen(rng, k, role, startYear, idx));
    });
  }

  // Establish initial diplomatic relations between all kingdom pairs
  const relations: DiplomaticRelation[] = [];
  for (let i = 0; i < kingdoms.length; i++) {
    for (let j = i + 1; j < kingdoms.length; j++) {
      const ka = kingdoms[i];
      const kb = kingdoms[j];
      const aTerrs = territories.filter((t) => t.ownerId === ka.id);
      const bTerrSet = new Set(territories.filter((t) => t.ownerId === kb.id).map((t) => t.id));
      const bordersTouch = aTerrs.some((t) => t.neighbors.some((nid) => bTerrSet.has(nid)));

      const baseScore = bordersTouch ? rng.int(-55, 45) : rng.int(-20, 65);
      let treaty: DiplomaticRelation['treaty'] = 'neutral';
      let summary = 'Normal diplomatic envoys exchanged.';

      if (baseScore >= 42) {
        treaty = rng.chance(0.45) ? 'alliance' : 'trade';
        summary =
          treaty === 'alliance'
            ? `Mutual defense pact signed between ${ka.capitalName} and ${kb.capitalName}.`
            : `Caravan & maritime grain exchange charter.`;
      } else if (baseScore <= -35) {
        treaty = 'rivalry';
        summary = `Border friction over ${bordersTouch ? 'contested marchlands' : 'trade tariffs'}.`;
      }

      relations.push({
        id: `rel_${ka.id}_${kb.id}`,
        kingdomAId: ka.id,
        kingdomBId: kb.id,
        score: baseScore,
        treaty,
        expiresYear: treaty === 'neutral' || treaty === 'rivalry' ? null : startYear + 15,
        summary,
      });
    }
  }

  // Initial Chronicle entries
  const chronicle: ChronicleEvent[] = kingdoms.map((k, idx) => ({
    id: `evt_init_${idx + 1}`,
    year: startYear,
    type: 'founding',
    title: `${k.name} Enters the Chronicles`,
    description: `Under ${k.ruler.title} ${k.ruler.name} (${k.government}), ${k.name} established its seat at ${k.capitalName}.`,
    location: k.capitalName,
    kingdomIds: [k.id],
    consequence: `Initial population ${k.population.toLocaleString()} · Tech Tier ${k.techLevel}.`,
  }));

  const aiSettings: AISettings = {
    decisionIntervalYears: 3,
    maxAiCallsPerCycle: 3,
    defaultProvider: 'local',
    defaultModel: 'dynastia-heuristic-v1',
    secondaryProvider: 'nvidia',
    secondaryModel: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    narratorModel: 'dynastia-heuristic-v1',
    totalApiCalls: 0,
    totalFallbackCalls: 0,
  };

  const now = new Date().toISOString();
  const uniqueSuffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const world: WorldState = {
    id: `world_${config.seed.replace(/[^a-zA-Z0-9_-]/g, '')}_${uniqueSuffix}`,
    saveVersion: 3,
    config,
    year: startYear,
    tickCount: 0,
    rngState: rng.getState(),
    territories,
    rivers,
    kingdoms,
    citizens,
    relations,
    proposals: [],
    wars: [],
    chronicle,
    aiSettings,
    createdAt: now,
    updatedAt: now,
  };
  initializeWorldMarketPrices(world);
  for (const k of world.kingdoms) {
    const owned = world.territories.filter((t) => t.ownerId === k.id);
    // Rebalance opening population against terrain/agricultural carrying capacity so realms do not spawn in immediate starvation
    const terrainCaps: Record<string, number> = {
      fertile: 130_000, plains: 100_000, forest: 78_000, hills: 72_000, mountains: 55_000, desert: 52_000, tundra: 48_000,
    };
    const baseCap = owned.reduce((s, t) => s + (terrainCaps[t.terrain] ?? 80_000), 0);
    const climateMult = world.config.climate === 'monsoon' ? 1.06 : world.config.climate === 'arid' ? 0.85 : world.config.climate === 'glacial' ? 0.82 : 1.0;
    const infraFactor = 1 + Math.min(0.45, k.infrastructure.farms * 0.06) + Math.min(0.27, k.disciplines.agriculture * 0.03) + Math.min(0.25, k.techLevel * 0.025);
    const maxStartPop = Math.max(60_000, Math.round(baseCap * climateMult * infraFactor * 0.92));
    if (k.population > maxStartPop) {
      k.population = maxStartPop;
      syncProvinceDemographics(k, owned, true);
    }
    ensureKingdomAIBudget(k, world.year);
    ensureKingdomStockpiles(k);
    ensureTechState(k);
    syncLegacyTechFromTree(k);
    ensureSociety(k, owned);
    ensureInstitutions(k, owned);
    ensurePolitics(k, world.year);
    ensureMilitaryExtended(k);
    ensureEconomy(k);
    ensureHealth(k);
    ensureDemographics(k, owned, world.year);
    initializeLivingEconomy(k, owned, world.year);
  }
  syncWorldMemoriesBaseline(world);
  return world;
}
