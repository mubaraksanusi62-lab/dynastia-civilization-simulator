export type AIProviderId = 'openrouter' | 'nvidia' | 'local';

export type PersonalityType =
  | 'diplomatic'
  | 'militaristic'
  | 'expansionist'
  | 'economic'
  | 'defensive'
  | 'opportunistic'
  | 'isolationist'
  | 'ambitious'
  | 'cautious'
  | 'unpredictable';

export type GovernmentType =
  | 'Monarchy'
  | 'Republic'
  | 'Empire'
  | 'Tribal Confederation'
  | 'Theocracy'
  | 'Oligarchy'
  | 'Military Dictatorship';

export type TerrainType =
  | 'fertile'
  | 'plains'
  | 'forest'
  | 'hills'
  | 'mountains'
  | 'desert'
  | 'tundra';

export type ResourceType = 'grain' | 'iron' | 'gold' | 'timber' | 'stone' | 'spices' | 'coal';

export type InfrastructureType =
  | 'farms'
  | 'roads'
  | 'markets'
  | 'workshops'
  | 'mines'
  | 'fortifications'
  | 'ports'
  | 'universities'
  | 'hospitals'
  | 'factories';

export type TechDiscipline = 'agriculture' | 'engineering' | 'medicine' | 'military' | 'science';

export type WorldSize = 'small' | 'standard' | 'colossal';
export type TerrainDistribution = 'continental' | 'archipelago' | 'pangaea' | 'shattered_fjords';
export type ClimateType = 'temperate' | 'arid' | 'glacial' | 'monsoon';
export type ResourceAbundance = 'scarce' | 'balanced' | 'abundant';
export type EventFrequency = 'calm' | 'dynamic' | 'cataclysmic';

export interface WorldConfig {
  name: string;
  seed: string;
  size: WorldSize;
  kingdomCount: number;
  terrain: TerrainDistribution;
  climate: ClimateType;
  resources: ResourceAbundance;
  populationScale: number; // 1..10
  startingTechLevel: number; // 1..9
  eventFrequency: EventFrequency;
}

export interface Territory {
  id: string;
  name: string;
  ownerId: string | null; // Kingdom ID
  occupierId: string | null; // During war
  terrain: TerrainType;
  resource: ResourceType;
  isCoastal: boolean;
  hasRiver: boolean;
  population: number;
  development: number; // 1..10
  fortLevel: number; // 0..5
  cx: number;
  cy: number;
  polygon: Array<[number, number]>;
  neighbors: string[];
  settlementName: string;
  isCapital: boolean;
}

export interface RiverPath {
  id: string;
  points: Array<[number, number]>;
}

export interface Ruler {
  id: string;
  name: string;
  title: string;
  age: number;
  dynasty: string;
  personality: PersonalityType;
  riskTolerance: number; // 0..100
  objectives: string[];
  memories: string[];
  legitimacy: number; // 0..100
}

export type AIDecisionStatus = 'pending' | 'executed' | 'expired' | 'rejected';

export interface AIDecisionRecord {
  id: string;
  action: AIActionType;
  edictTitle: string;
  reasoning: string;
  targetKingdomId?: string;
  targetKingdomName?: string;
  buildingType?: InfrastructureType;
  taxRate?: number;
  discipline?: TechDiscipline;
  issuedYear: number;
  resolvedYear?: number;
  expiresYear?: number;
  status: AIDecisionStatus;
  outcomeNote: string;
  source: AIProviderId;
}

export interface KingdomAIConfig {
  provider: AIProviderId;
  model: string;
  enabled: boolean;
  lastDecisionYear: number;
  lastDecisionStatus: AIDecisionStatus;
  lastReasoning: string;
  lastActionSummary: string;
  lastOutcomeNote?: string;
  pendingDecision: AIDecisionRecord | null;
  decisionHistory: AIDecisionRecord[];
  lastError?: string;
}

export type MemoryLayer = 'national' | 'diplomatic' | 'dynastic' | 'cultural';

export type MemoryCategory =
  | 'founding'
  | 'war_victory'
  | 'war_defeat'
  | 'betrayal'
  | 'treaty'
  | 'annexation'
  | 'disaster'
  | 'rebellion'
  | 'succession'
  | 'collapse'
  | 'discovery';

export type MemoryTone =
  | 'pride'
  | 'grief'
  | 'betrayal'
  | 'respect'
  | 'fear'
  | 'reconciliation'
  | 'resolve';

export interface HistoricalMemoryRecord {
  id: string;
  eventKey: string;
  year: number;
  layer: MemoryLayer;
  category: MemoryCategory;
  title: string;
  summary: string;
  counterpartKingdomId?: string;
  counterpartName?: string;
  location?: string;
  rulerName?: string;
  importance: number; // 0..100 (decays gently with milestone floor)
  baseImportance: number; // 10..100
  emotionalTone: MemoryTone;
}

export interface DiplomaticMemorySnapshot {
  year: number;
  trust: number;
  resentment: number;
  fear: number;
  respect: number;
  note: string;
}

export interface DiplomaticMemoryEntry {
  targetKingdomId: string;
  targetName: string;
  targetCollapsed?: boolean;
  trust: number; // 0..100
  resentment: number; // 0..100
  fear: number; // 0..100
  respect: number; // 0..100
  rivalry: number; // 0..100
  grievances: string[];
  debts: string[];
  debtBalance: number; // -100..100 (+ counterpart owes us, - we owe counterpart)
  warsFought: number;
  treatiesBroken: number;
  lastUpdatedYear: number;
  trend: 'improving' | 'deteriorating' | 'volatile' | 'dormant';
  lastShiftNote?: string;
  historySnapshots: DiplomaticMemorySnapshot[];
}

export interface CulturalMemoryProfile {
  pride: number; // 0..100
  trauma: number; // 0..100
  nationalResentment: number; // 0..100
  traditions: string[];
  sacredGrievances: string[];
  inheritedFromKingdoms: Array<{ id: string; name: string; year: number; note: string }>;
  collapsedIdentityPreserved?: boolean;
  collapsedYear?: number;
  finalDispositionNote?: string;
}

export interface KingdomMemoryState {
  memories: HistoricalMemoryRecord[];
  diplomaticMemory: Record<string, DiplomaticMemoryEntry>;
  cultural: CulturalMemoryProfile;
  dynasticSuccessionCount: number;
  processedEventKeys: string[];
  lastDecayYear: number;
}

export interface Kingdom {
  id: string;
  name: string;
  adjective: string;
  color: string;
  secondaryColor: string;
  emblem: 'crown' | 'eagle' | 'lion' | 'star' | 'anchor' | 'tower' | 'crescent' | 'tree';
  status: 'active' | 'at_war' | 'collapsed' | 'vassal';
  vassalOfId: string | null;
  capitalTerritoryId: string;
  capitalName: string;
  government: GovernmentType;
  successionLaw: string;
  ruler: Ruler;
  population: number;
  urbanization: number; // percentage 5..85
  treasury: number;
  taxRate: number; // 5..35%
  food: number;
  foodDemand: number;
  resources: Record<ResourceType, number>;
  military: {
    infantry: number;
    cavalry: number;
    siege: number;
    navy: number;
    morale: number; // 10..100
    upkeep: number;
    generalName: string;
  };
  infrastructure: Record<InfrastructureType, number>;
  techLevel: number; // 1..9 Civilization Age
  techProgress: number; // 0..100 towards next age
  activeResearch: string;
  disciplines: Record<TechDiscipline, number>; // 1..9
  stability: number; // 0..100
  happiness: number; // 0..100
  corruption: number; // 0..100
  influence: number; // 0..100
  aiConfig: KingdomAIConfig;
  memory?: KingdomMemoryState;
  blessedUntilYear: number;
  cursedUntilYear: number;
  lastPopGrowthPct: number;
  lastTreasuryDelta: number;
}

export type CitizenRole =
  | 'General'
  | 'Governor'
  | 'Noble'
  | 'Merchant'
  | 'Scientist'
  | 'Religious Leader'
  | 'Revolutionary'
  | 'Envoy';

export interface CitizenRelationship {
  targetName: string;
  role: string;
  affinity: number; // -100..100
}

export interface CitizenHistoryEntry {
  year: number;
  text: string;
}

export interface Citizen {
  id: string;
  kingdomId: string;
  name: string;
  age: number;
  role: CitizenRole;
  house: string;
  traits: string[];
  wealth: number;
  estates: number;
  loyalty: number; // 0..100
  influence: number; // 0..100
  ambition: string;
  fatherName: string;
  spouseName: string | null;
  heirName: string | null;
  relationships: CitizenRelationship[];
  history: CitizenHistoryEntry[];
  alive: boolean;
}

export type TreatyType = 'alliance' | 'non_aggression' | 'trade' | 'truce' | 'vassal' | 'embargo' | 'rivalry' | 'neutral';

export interface DiplomaticRelation {
  id: string;
  kingdomAId: string;
  kingdomBId: string;
  score: number; // -100..100
  treaty: TreatyType;
  expiresYear: number | null;
  summary: string;
}

export interface DiplomaticProposal {
  id: string;
  fromKingdomId: string;
  toKingdomId: string;
  proposedTreaty: TreatyType;
  title: string;
  terms: string;
  year: number;
  status: 'pending' | 'accepted' | 'rejected';
}

export interface War {
  id: string;
  name: string;
  attackerId: string;
  defenderId: string;
  startYear: number;
  casusBelli: string;
  attackerScore: number; // -100..100
  attackerCasualties: number;
  defenderCasualties: number;
  activeSiege: {
    territoryId: string;
    territoryName: string;
    besiegerId: string;
    fortIntegrity: number; // 0..100
    daysElapsed: number;
  } | null;
  status: 'active' | 'ended';
  endYear?: number;
  outcomeSummary?: string;
}

export type ChronicleEventType =
  | 'founding'
  | 'war'
  | 'treaty'
  | 'discovery'
  | 'assassination'
  | 'independence'
  | 'collapse'
  | 'disaster'
  | 'rebellion'
  | 'god_mode'
  | 'succession';

export interface ChronicleEvent {
  id: string;
  year: number;
  type: ChronicleEventType;
  title: string;
  description: string;
  location: string;
  kingdomIds: string[];
  consequence: string;
}

export type AIActionType =
  | 'construct_building'
  | 'improve_infrastructure'
  | 'boost_agriculture'
  | 'change_taxation'
  | 'recruit_troops'
  | 'research_tech'
  | 'establish_trade'
  | 'negotiate_alliance'
  | 'demand_territory'
  | 'declare_war'
  | 'offer_peace'
  | 'suppress_rebellion'
  | 'expand_settlements'
  | 'hold_steady';

export interface AIDecision {
  action: AIActionType;
  targetKingdomId?: string;
  buildingType?: InfrastructureType;
  taxRate?: number;
  discipline?: TechDiscipline;
  reasoning: string;
  edictTitle: string;
}

export interface AISettings {
  decisionIntervalYears: number;
  maxAiCallsPerCycle: number;
  defaultProvider: AIProviderId;
  defaultModel: string;
  narratorModel: string;
  totalApiCalls: number;
  totalFallbackCalls: number;
}

export interface WorldState {
  id: string;
  saveVersion: number;
  config: WorldConfig;
  year: number;
  tickCount: number;
  rngState: number;
  territories: Territory[];
  rivers: RiverPath[];
  kingdoms: Kingdom[];
  citizens: Citizen[];
  relations: DiplomaticRelation[];
  proposals: DiplomaticProposal[];
  wars: War[];
  chronicle: ChronicleEvent[];
  aiSettings: AISettings;
  createdAt: string;
  updatedAt: string;
}

export type GodInterventionType =
  | 'bless'
  | 'curse'
  | 'add_gold'
  | 'add_food'
  | 'add_population'
  | 'reduce_population'
  | 'natural_disaster'
  | 'spawn_hero'
  | 'influence_ruler'
  | 'diplomatic_incident'
  | 'trigger_rebellion'
  | 'start_war'
  | 'end_war'
  | 'advance_tech'
  | 'change_government'
  | 'transfer_territory'
  | 'create_kingdom'
  | 'destroy_kingdom';

export interface GodInterventionPayload {
  type: GodInterventionType;
  targetKingdomId?: string;
  secondaryKingdomId?: string;
  territoryId?: string;
  government?: GovernmentType;
  personality?: PersonalityType;
  disasterKind?: 'earthquake' | 'plague' | 'drought' | 'flood' | 'meteor';
  heroRole?: CitizenRole;
  amount?: number;
}
