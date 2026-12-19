import type { LivingEconomyState } from './economyTypes';

export type AIProviderId = 'openrouter' | 'nvidia' | 'grok' | 'glm5' | 'local';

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
  | 'Military Dictatorship'
  | 'Absolute Monarchy'
  | 'Constitutional Monarchy'
  | 'Parliamentary Monarchy'
  | 'Presidential Republic'
  | 'Parliamentary Republic'
  | 'Federal Republic'
  | 'Aristocratic Government'
  | 'Military Junta'
  | 'Dictatorship'
  | 'One-Party State'
  | 'Revolutionary Government'
  | 'City-State';

export type TerrainType =
  | 'fertile'
  | 'plains'
  | 'forest'
  | 'hills'
  | 'mountains'
  | 'desert'
  | 'tundra';

export type ResourceType = 'grain' | 'iron' | 'gold' | 'timber' | 'stone' | 'spices' | 'coal';

export type ResourceIdExtended =
  | 'food'
  | 'fresh_water'
  | 'timber'
  | 'stone'
  | 'clay'
  | 'salt'
  | 'copper'
  | 'tin'
  | 'iron'
  | 'gold'
  | 'silver'
  | 'aluminium'
  | 'coal'
  | 'nickel'
  | 'zinc'
  | 'uranium'
  | 'lithium'
  | 'cobalt'
  | 'rare_earths'
  | 'petroleum'
  | 'natural_gas'
  | 'sulphur'
  | 'phosphate';

export interface TerritoryDeposit {
  resource: ResourceIdExtended;
  discovered: boolean;
  discoveredYear?: number;
  reserves: number;
  maxReserves: number;
  depletionRate: number;
  extractionCost: number;
  requiredSubEra: number;
  strategicImportance: number; // 1..100
}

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

export type TechDisciplineExtended =
  | 'agriculture'
  | 'metallurgy'
  | 'engineering'
  | 'construction'
  | 'mathematics'
  | 'astronomy'
  | 'medicine'
  | 'chemistry'
  | 'physics'
  | 'energy'
  | 'communications'
  | 'transportation'
  | 'manufacturing'
  | 'computing'
  | 'military'
  | 'naval'
  | 'aviation'
  | 'space'
  | 'biotechnology'
  | 'artificial_intelligence';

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
  deposits?: TerritoryDeposit[];
  diseasePrevalencePct?: number;
  urbanPopulation?: number;
  ruralPopulation?: number;
  displacedPopulation?: number;
  housingPressurePct?: number;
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

export interface KingdomAIBudget {
  maxCallsPerDecade: number;
  callsThisDecade: number;
  decadeStartYear: number;
  lastConsultedYear: number;
  lastConsultReason: string;
  tokensUsed: number;
  estimatedCostUsd: number;
}

export interface KingdomAIConfig {
  provider: AIProviderId;
  model: string;
  secondaryProvider?: AIProviderId;
  secondaryModel?: string;
  enabled: boolean;
  lastDecisionYear: number;
  lastDecisionStatus: AIDecisionStatus;
  lastReasoning: string;
  lastActionSummary: string;
  lastOutcomeNote?: string;
  pendingDecision: AIDecisionRecord | null;
  decisionHistory: AIDecisionRecord[];
  lastError?: string;
  consecutiveFailures?: number;
  cooldownUntilYear?: number;
  lastValidDecision?: AIDecision;
  budget?: KingdomAIBudget;
  lastAuthorityReview?: {
    year: number;
    outcome: 'approved' | 'modified' | 'rejected' | 'delayed' | 'constitutional_crisis';
    body: string;
    note: string;
  };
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
  | 'discovery'
  | 'economy'
  | 'demographics';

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
  importance: number; // 0..100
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
  debtBalance: number;
  warsFought: number;
  treatiesBroken: number;
  lastUpdatedYear: number;
  trend: 'improving' | 'deteriorating' | 'volatile' | 'dormant';
  lastShiftNote?: string;
  historySnapshots: DiplomaticMemorySnapshot[];
}

export interface CulturalMemoryProfile {
  pride: number;
  trauma: number;
  nationalResentment: number;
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

export type InstitutionKind =
  | 'parliament'
  | 'cabinet'
  | 'ministries'
  | 'regional_governors'
  | 'courts'
  | 'central_bank'
  | 'treasury'
  | 'military_command'
  | 'civil_service'
  | 'intelligence'
  | 'public_health'
  | 'research_institutions';

export interface InstitutionRecord {
  kind: InstitutionKind;
  label: string;
  authority: number; // 0..100
  efficiency: number; // 0..100
  loyalty: number; // 0..100
  fundingShare: number; // 0..100
  activePolicy: string;
  recommendation: string;
}

export interface InstitutionalState {
  authorityProfile: 'autocratic' | 'semi_constitutional' | 'parliamentary' | 'federated' | 'council_consensus' | 'theocratic';
  vetoPower: number; // 0..100
  judicialIndependence: number; // 0..100
  decentralization: number; // 0..100
  eliteOpposition: number; // 0..100
  constitutionalCrisisRisk: number; // 0..100
  institutions: InstitutionRecord[];
  lastInstitutionalAction?: string;
}

export type SocialGroupId =
  | 'farmers'
  | 'workers'
  | 'merchants'
  | 'aristocrats'
  | 'military_personnel'
  | 'religious'
  | 'intellectuals'
  | 'scientists'
  | 'businesses'
  | 'households';

export interface SocialGroupMetrics {
  sharePct: number;
  wealthIndex: number; // 0..200
  contentment: number; // 0..100
  productivity: number; // 0..150
  taxContribution: number; // gold/yr
}

export interface SocietyState {
  groups: Record<SocialGroupId, SocialGroupMetrics>;
  inequalityGini: number; // 0..100
  skilledLaborShare: number; // 0..100
  educationIndex: number; // 0..100
  businessConfidence: number; // 0..100
  unrestLevel: number; // 0..100
  activeStrike: boolean;
  regionalHarmony: number; // 0..100
}

export type PartyIdeology =
  | 'conservative'
  | 'liberal'
  | 'nationalist'
  | 'socialist'
  | 'technocratic'
  | 'clerical'
  | 'militarist'
  | 'separatist';

export interface PoliticalParty {
  id: string;
  name: string;
  ideology: PartyIdeology;
  seatsPct: number; // 0..100
  supportPct: number; // 0..100
  inCoalition: boolean;
}

export interface PoliticalState {
  parties: PoliticalParty[];
  governingCoalition: string[];
  cabinetMinisters: Array<{
    portfolio: string;
    ministerName: string;
    partyName: string;
    competence: number;
    loyalty: number;
  }>;
  nextElectionYear: number | null;
  lastElectionYear: number | null;
  publicApproval: number; // 0..100
  patronage: number; // 0..100
  aristocraticPrivilege: number; // 0..100
  oppositionStrength: number; // 0..100
  protestIntensity: number; // 0..100
  strikeIntensity: number; // 0..100
  separatistPressure: number; // 0..100
  coupRisk: number; // 0..100
  revolutionRisk: number; // 0..100
  civilWarActive: boolean;
  regencyActive: boolean;
  regencyEndsYear: number | null;
  royalMarriages: Array<{ partnerKingdomId: string; partnerKingdomName: string; year: number }>;
  dynasticRivals: string[];
  institutionalStability: number; // 0..100
}

export interface TechState {
  subEraIndex: number; // 1..34
  subEraName: string;
  unlockedTechIds: string[];
  currentResearchId: string;
  researchProgress: number; // 0..100
  researchPointsPerYear: number;
  educationAccess: number; // 0..100
  institutionSupport: number; // 0..100
  skilledLaborFactor: number; // 0..100
  culturalSupport: number; // 0..100
  diffusedTechCount: number;
  techScores: Record<TechDisciplineExtended, number>;
}

export type MilitaryDoctrine =
  | 'levy_horde'
  | 'phalanx_wall'
  | 'shock_cavalry'
  | 'pike_and_shot'
  | 'line_artillery'
  | 'combined_arms'
  | 'asymmetric_defense'
  | 'strategic_deterrence'
  | 'autonomous_precision';

export interface MilitaryExtendedState {
  armamentTierName: string;
  navalClass: string;
  aviationLevel: number; // 0..5
  cyberEwLevel: number; // 0..5
  doctrine: MilitaryDoctrine;
  officerTraining: number; // 0..100
  logistics: number; // 0..100
  ammunitionReserves: number; // 0..100
  equipmentMaintenance: number; // 0..100
  industrialCapacity: number; // 0..100
  conscriptionRate: number; // 1..15%
  readiness: number; // 0..100
  intelligenceCapability: number; // 0..100
  deterrenceIndex: number; // 0..100
  nuclearProgram: 'none' | 'research' | 'energy' | 'deterrent';
  bioPreparedness: number; // 0..100
  armsTreatySigned: boolean;
}

export type BankingStage =
  | 'moneylenders'
  | 'merchant_guilds'
  | 'commercial_banks'
  | 'central_bank'
  | 'global_financial_markets';

export interface BudgetAllocation {
  military: number; // %
  infrastructure: number; // %
  research: number; // %
  healthcare: number; // %
  administration: number; // %
}

export interface EconomyState {
  gdp: number;
  domesticConsumption: number;
  exportsValue: number;
  importsValue: number;
  tradeBalance: number;
  inflationRate: number; // %
  unemploymentRate: number; // %
  productivity: number; // 0..200
  industrialIndex: number; // 0..200
  bankingStage: BankingStage;
  currencyName: string;
  exchangeRate: number; // relative to reference 1.0
  policyInterestRate: number; // %
  foreignReserves: number;
  publicDebt: number;
  sovereignBonds: number;
  debtServiceAnnual: number;
  creditRating: 'AAA' | 'AA' | 'A' | 'BBB' | 'BB' | 'B' | 'CCC' | 'D';
  inDefault: boolean;
  defaultCount: number;
  sanctionsActiveOnUs: string[];
  budget: BudgetAllocation;
  financialCrisisActive: boolean;
}

export type MedicalStage =
  | 'traditional_medicine'
  | 'herbal_knowledge'
  | 'early_surgery'
  | 'public_sanitation'
  | 'hospitals'
  | 'anatomy'
  | 'germ_theory'
  | 'vaccination'
  | 'modern_medicine'
  | 'antibiotics'
  | 'advanced_diagnostics'
  | 'biotechnology'
  | 'advanced_medical';

export type DiseaseCategory = 'waterborne' | 'respiratory' | 'vector_borne' | 'foodborne' | 'endemic';

export interface ActiveOutbreak {
  id: string;
  name: string;
  category: DiseaseCategory;
  scale: 'endemic' | 'epidemic' | 'pandemic';
  startedYear: number;
  prevalencePct: number;
  mortalityRiskPct: number;
  durationYears: number;
}

export interface HealthState {
  medicalStage: MedicalStage;
  medicalStageIndex: number; // 1..13
  sanitation: number; // 0..100
  publicHealthCapacity: number; // 0..100
  vaccinationCoverage: number; // 0..100
  treatmentAvailability: number; // 0..100
  quarantinePolicy: 'none' | 'advisory' | 'regional' | 'strict';
  healthcareSpendingPct: number; // 1..25
  populationVulnerability: number; // 0..100
  activeOutbreaks: ActiveOutbreak[];
  cumulativeRecovered: number;
}

export type AgeCohortId =
  | 'infants'       // 0-4
  | 'children'      // 5-14
  | 'young_adults'  // 15-24
  | 'adults'        // 25-44
  | 'mature_adults' // 45-64
  | 'elderly';      // 65+

export interface DemographicCohortState {
  id: AgeCohortId;
  label: string;
  ageRange: string;
  count: number;
  sharePct: number;
}

export interface MigrationFlowBreakdown {
  internalMoved: number;
  voluntaryIn: number;
  voluntaryOut: number;
  refugeesIn: number;
  refugeesOut: number;
  displacedCount: number;
  returnedCount: number;
  netMigration: number;
}

export type DemographicPolicyFocus =
  | 'healthcare'
  | 'sanitation'
  | 'housing'
  | 'immigration_open'
  | 'immigration_restrict'
  | 'family_support'
  | 'education'
  | 'employment'
  | 'refugee_aid';

export interface DemographicPolicyState {
  immigrationPolicy: 'open' | 'balanced' | 'restricted';
  familySupportLevel: number; // 0..100
  sanitationInitiative: number; // 0..100
  housingProgramLevel: number; // 0..100
  refugeeAidLevel: number; // 0..100
  culturalFertilityNorm: number; // 0.75..1.25
  lastPolicyYear: number;
}

export interface DemographicHistoryPoint {
  year: number;
  totalPop: number;
  growthPct: number;
  birthRate: number; // per 1,000
  deathRate: number; // per 1,000
  fertilityRate: number; // TFR (births per woman)
  lifeExpectancy: number; // years
  infantMortality: number; // per 1,000 live births
  urbanizationPct: number;
  dependencyRatioPct: number;
  netMigration: number;
  elderlySharePct: number;
}

export interface MigrationHistoryEntry {
  year: number;
  kind: 'internal' | 'voluntary' | 'refugee' | 'displacement' | 'return';
  direction: 'in' | 'out' | 'internal';
  count: number;
  counterpartName: string;
  reason: string;
}

export interface DemographicState {
  schemaVersion: number;
  cohorts: Record<AgeCohortId, DemographicCohortState>;
  // Vital statistics (annual)
  birthsThisYear: number;
  deathsThisYear: number;
  birthRatePer1000: number;
  deathRatePer1000: number;
  totalFertilityRate: number; // births per woman
  lifeExpectancyYears: number;
  infantMortalityPer1000: number;
  maternalMortalityPer100k: number;
  naturalIncreaseThisYear: number;
  householdFormationRatePct: number;
  estimatedHouseholds: number;
  // Structure & labor
  reproductiveAgePop: number;
  workingAgePop: number; // 15-64
  laborForceCount: number;
  laborForceParticipationPct: number;
  dependencyRatioPct: number; // (0-14 + 65+) / (15-64) * 100
  youthSharePct: number; // 0-24 %
  elderlySharePct: number; // 65+ %
  // Living conditions & health drivers (0..100)
  nutritionIndex: number;
  waterSanitationAccess: number;
  healthcareAccess: number;
  housingPressureIndex: number;
  educationDemandIndex: number;
  healthcareDemandIndex: number;
  pensionPressureIndex: number;
  youthUnemploymentRisk: number;
  serviceOverloadPct: number;
  ruralPopulation: number;
  urbanPopulation: number;
  // Migration, displacement & war scars
  migration: MigrationFlowBreakdown;
  refugeePopulation: number;
  displacedPopulation: number;
  recentInflowPressure: number; // 0..100 temporary destination strain
  migrationTensionPct: number; // 0..100 political friction
  warCasualtiesThisYear: number;
  civilianWarDeathsThisYear: number;
  disasterDeathsThisYear: number;
  missingGenerationDrag: number; // 0..35 persisting war cohort scar
  postWarBabyBoomYears: number; // remaining baby-boom boost years
  // Cumulative counters for audit & memory
  cumulativeBirths: number;
  cumulativeDeaths: number;
  cumulativeWarDeaths: number;
  cumulativeDisasterDeaths: number;
  cumulativeNetMigration: number;
  // Persistent state, policies & bounded history
  famineStreakYears: number;
  boomStreakYears: number;
  lastMajorEventYearByKind: Record<string, number>;
  policies: DemographicPolicyState;
  diagnosticSummary: string;
  history: DemographicHistoryPoint[]; // bounded <= 60
  migrationHistory: MigrationHistoryEntry[]; // bounded <= 24
  lastAudit: {
    cohortSum: number;
    provinceSum: number;
    kingdomTotal: number;
    cohortDelta: number;
    provinceDelta: number;
    valid: boolean;
  };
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
  stockpiles?: Partial<Record<ResourceIdExtended, number>>;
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
  techLevel: number; // 1..9 Legacy/Summary Civilization Age
  techProgress: number; // 0..100 towards next age
  activeResearch: string;
  disciplines: Record<TechDiscipline, number>; // 1..9
  stability: number; // 0..100
  happiness: number; // 0..100
  corruption: number; // 0..100
  influence: number; // 0..100
  aiConfig: KingdomAIConfig;
  memory?: KingdomMemoryState;
  institutions?: InstitutionalState;
  society?: SocietyState;
  politics?: PoliticalState;
  techTree?: TechState;
  militaryExtended?: MilitaryExtendedState;
  economy?: EconomyState;
  economyV2?: LivingEconomyState;
  health?: HealthState;
  demographics?: DemographicState;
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
  | 'succession'
  | 'economy'
  | 'demographics';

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
  | 'adjust_budget'
  | 'issue_bonds'
  | 'reform_currency'
  | 'anti_corruption_drive'
  | 'subsidize_industry'
  | 'impose_tariff'
  | 'demographic_policy'
  | 'hold_steady';

export interface AIDecision {
  action: AIActionType;
  targetKingdomId?: string;
  buildingType?: InfrastructureType;
  taxRate?: number;
  discipline?: TechDiscipline;
  budgetFocus?: 'military' | 'infrastructure' | 'education' | 'healthcare' | 'welfare' | 'research' | 'austerity' | 'anti_corruption';
  demographicFocus?: DemographicPolicyFocus;
  bondAmount?: number;
  tariffRate?: number;
  reasoning: string;
  edictTitle: string;
}

export interface ProviderHealthState {
  failures: number;
  circuitOpenUntilMs: number;
  totalCalls: number;
  totalTokens: number;
  estimatedCostUsd: number;
  rateLimitedCount: number;
  lastError?: string | null;
}

export interface AISettings {
  decisionIntervalYears: number;
  maxAiCallsPerCycle: number;
  defaultProvider: AIProviderId;
  defaultModel: string;
  narratorModel: string;
  totalApiCalls: number;
  totalFallbackCalls: number;
  secondaryProvider?: AIProviderId;
  secondaryModel?: string;
  providerHealth?: Partial<Record<Exclude<AIProviderId, 'local'>, ProviderHealthState>>;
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
  globalMarketPrices?: Partial<Record<ResourceIdExtended, number>>;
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
