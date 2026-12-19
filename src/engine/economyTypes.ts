import { InfrastructureType, ResourceIdExtended } from './types';

export type EconomicStage =
  | 'subsistence'
  | 'barter'
  | 'commodity_money'
  | 'metallic_currency'
  | 'commercial_monetary'
  | 'banking_economy'
  | 'industrial_economy'
  | 'advanced_financial';

export const ECONOMIC_STAGE_ORDER: EconomicStage[] = [
  'subsistence',
  'barter',
  'commodity_money',
  'metallic_currency',
  'commercial_monetary',
  'banking_economy',
  'industrial_economy',
  'advanced_financial',
];

export const ECONOMIC_STAGE_LABELS: Record<EconomicStage, string> = {
  subsistence: 'Subsistence Economy',
  barter: 'Barter Economy',
  commodity_money: 'Commodity Money',
  metallic_currency: 'Metallic Currency',
  commercial_monetary: 'Commercial Monetary',
  banking_economy: 'Banking Economy',
  industrial_economy: 'Industrial Economy',
  advanced_financial: 'Advanced Financial',
};

export type CurrencyRegime =
  | 'barter'
  | 'commodity_backed'
  | 'gold_backed'
  | 'silver_backed'
  | 'mixed_reserve'
  | 'fiat';

export const CURRENCY_REGIME_LABELS: Record<CurrencyRegime, string> = {
  barter: 'Barter Exchange',
  commodity_backed: 'Commodity-Backed',
  gold_backed: 'Gold-Backed',
  silver_backed: 'Silver-Backed',
  mixed_reserve: 'Mixed Reserve-Backed',
  fiat: 'Fiat Currency',
};

export type TransactionType =
  | 'tax_revenue'
  | 'tariff_revenue'
  | 'resource_royalty'
  | 'soe_profit'
  | 'gov_payroll'
  | 'military_payroll'
  | 'military_upkeep'
  | 'education_spend'
  | 'healthcare_spend'
  | 'infrastructure_maint'
  | 'infrastructure_build'
  | 'welfare_pension'
  | 'administration_spend'
  | 'research_spend'
  | 'diplomacy_spend'
  | 'security_justice'
  | 'subsidy'
  | 'debt_interest'
  | 'debt_issuance'
  | 'debt_repayment'
  | 'currency_minting'
  | 'central_bank_issuance'
  | 'bank_loan_issue'
  | 'bank_loan_repay'
  | 'wage_payment'
  | 'household_consumption'
  | 'business_input_purchase'
  | 'business_investment'
  | 'export_receipt'
  | 'import_payment'
  | 'war_reparation'
  | 'corruption_leak'
  | 'disaster_relief'
  | 'insurance_claim'
  | 'foreign_investment'
  | 'god_intervention'
  | 'migration_opening'
  | 'bank_bailout'
  | 'deposit_loss'
  | 'business_default'
  | 'household_default'
  | 'military_desertion';

export interface LedgerTransaction {
  id: string;
  year: number;
  kingdomId: string;
  type: TransactionType;
  payer: string;
  receiver: string;
  amount: number;
  currency: string;
  resource?: ResourceIdExtended | CommodityCategoryId;
  quantity?: number;
  explanation: string;
  countsAsGdp: boolean;
}

export interface ArchivedLedgerTotals {
  transactionsCount: number;
  totalTaxCollected: number;
  totalWagesPaid: number;
  totalExports: number;
  totalImports: number;
  totalDebtIssued: number;
  totalDebtRepaid: number;
  totalCurrencyMinted: number;
  totalCorruptionLeaked: number;
}

export interface AccountingAuditResult {
  year: number;
  govOpeningBalance: number;
  govRevenue: number;
  govExpenditure: number;
  govFinancingNet: number;
  govClosingBalance: number;
  govReconciliationDelta: number;
  businessProfitDelta: number;
  householdBalanceDelta: number;
  loanAssetLiabilityDelta: number;
  negativeInventoryCount: number;
  hasNonFiniteValue: boolean;
  allInvariantsValid: boolean;
  warnings: string[];
}

export interface CurrencySystemState {
  name: string;
  code: string;
  regime: CurrencyRegime;
  stage: EconomicStage;
  goldReserves: number; // physical oz-equivalent units
  silverReserves: number;
  commodityBackingResource: ResourceIdExtended;
  commodityReservesBacking: number;
  backingRatioPct: number; // 0..200% for reserve-backed regimes
  baseMoney: number;
  moneySupplyM1: number;
  moneySupplyM2: number;
  mintedThisYear: number;
  mintingCostAnnual: number;
  cbIssuanceThisYear: number;
  velocity: number;
  confidenceIndex: number; // 0..100
  credibilityIndex: number; // 0..100
  purchasingPowerIndex: number; // base 100
  exchangeRate: number; // relative to reference 1.0
  pegTarget: number | null;
  pegFailed: boolean;
  inflationRate: number; // %
  deflationActive: boolean;
  crisisActive: boolean;
  redenominationCount: number;
  lastReformYear: number;
  cpi?: number; // base 100 consumer price index
  ppi?: number; // base 100 producer price index
  importCostMultiplier?: number; // >1 when currency depreciates
  foreignReserves?: number; // liquid external reserve pool
  hyperinflationActive?: boolean;
}

export type HouseholdClassId = 'poor' | 'working' | 'middle' | 'wealthy' | 'elite';

export interface HouseholdClassState {
  id: HouseholdClassId;
  label: string;
  sharePct: number;
  householdCount: number;
  annualIncome: number;
  annualConsumption: number;
  annualTaxes: number;
  annualSavings: number;
  remainingBalance: number;
  wealthStock: number;
  debtStock: number;
  livingStandard: number; // 0..100
  housingAccess: number; // 0..100
  povertySharePct: number;
  wageArrears: number;
  propertyOwnershipPct: number;
  foodExpense?: number;
  housingExpense?: number;
  energyExpense?: number;
  healthcareExpense?: number;
  educationExpense?: number;
  debtPayment?: number;
  disposableIncome?: number;
  purchasingPowerIndex?: number;
  depositLossThisYear?: number;
  debtDefaultedThisYear?: number;
}

export type OccupationId =
  | 'farmers'
  | 'ag_laborers'
  | 'miners'
  | 'factory_workers'
  | 'craftsmen'
  | 'merchants'
  | 'transport_workers'
  | 'construction_workers'
  | 'teachers'
  | 'researchers'
  | 'doctors'
  | 'engineers'
  | 'soldiers'
  | 'civil_servants'
  | 'administrators'
  | 'domestic_workers'
  | 'unemployed';

export interface OccupationState {
  id: OccupationId;
  label: string;
  workforce: number;
  employed: number;
  demand: number;
  wageAnnual: number;
  skillTier: 1 | 2 | 3;
}

export interface LaborMarketState {
  totalWorkforce: number;
  employedCount: number;
  unemployedCount: number;
  unemploymentRate: number; // %
  averageWage: number;
  minimumWage: number;
  wageGrowthPct: number;
  unpaidWagesBacklog: number;
  strikeActive: boolean;
  unionStrength: number; // 0..100
  workplaceConditions: number; // 0..100
  retirementPensionRate: number; // %
  costOfLivingIndex: number; // base 100
  occupations: Record<OccupationId, OccupationState>;
}

export type BusinessSectorId =
  | 'farms'
  | 'mines'
  | 'workshops'
  | 'factories'
  | 'merchants'
  | 'shipping'
  | 'construction'
  | 'banks'
  | 'insurance'
  | 'retail'
  | 'energy'
  | 'services';

export type BusinessHealthStatus =
  | 'profitable'
  | 'stable'
  | 'struggling'
  | 'loss_making'
  | 'insolvent'
  | 'bankrupt'
  | 'acquired'
  | 'merged'
  | 'nationalized';

export interface BusinessSectorState {
  id: BusinessSectorId;
  label: string;
  firmCount: number;
  stateOwnedCount: number;
  employees: number;
  capacity: number;
  capacityUtilizationPct: number;
  payroll: number;
  inputCost: number;
  maintenanceCost: number;
  revenue: number;
  expenses: number;
  taxes: number;
  profit: number;
  debt: number;
  assets: number;
  inventoryValue: number;
  bankruptciesThisYear: number;
  newFirmsThisYear: number;
  status?: BusinessHealthStatus;
  rentCost?: number;
  transportCost?: number;
  interestCost?: number;
  storageCost?: number;
  consecutiveLossYears?: number;
  loanDefaultedThisYear?: number;
  acquiredThisYear?: number;
  mergedThisYear?: number;
}

export type CommodityCategoryId =
  | 'food'
  | 'raw_materials'
  | 'construction_materials'
  | 'energy'
  | 'industrial_goods'
  | 'weapons'
  | 'medicine'
  | 'clothing'
  | 'luxury_goods'
  | 'services';

export interface CommodityMarketEntry {
  id: CommodityCategoryId;
  label: string;
  basePrice: number;
  price: number;
  domesticProduction: number;
  imports: number;
  exports: number;
  inventory: number;
  householdDemand: number;
  industrialDemand: number;
  governmentDemand: number;
  totalSupply: number;
  totalDemand: number;
  shortagePct: number; // 0..100
  priceChangePct: number;
  transportCostPct: number;
}

export interface ConstructionProject {
  id: string;
  type: InfrastructureType;
  targetTier: number;
  startedYear: number;
  totalMoneyCost: number;
  paidSoFar: number;
  progressPct: number; // 0..100
  requiredTimber: number;
  requiredStone: number;
  requiredIron: number;
  consumedTimber: number;
  consumedStone: number;
  consumedIron: number;
  laborRequired: number;
  laborAssigned: number;
  delayedReason?: string;
}

export interface GovernmentRevenueBreakdown {
  incomeTax: number;
  businessTax: number;
  landTax: number;
  propertyTax: number;
  tradeTariffs: number;
  customsDuties: number;
  resourceRoyalties: number;
  miningTax: number;
  salesTax: number;
  soeProfits: number;
  feesLicenses: number;
  total: number;
}

export interface GovernmentExpenditureBreakdown {
  civilServants: number;
  militaryPayroll: number;
  militaryEquipment: number;
  education: number;
  healthcare: number;
  infrastructureMaint: number;
  infrastructureBuild: number;
  securityJustice: number;
  diplomacy: number;
  welfarePensions: number;
  research: number;
  subsidies: number;
  disasterRelief: number;
  administration: number;
  debtInterest: number;
  total: number;
}

export interface GovernmentBudgetState {
  tariffRatePct: number; // 0..30%
  businessTaxRatePct: number; // 5..40%
  salesTaxRatePct: number; // 0..20%
  propertyTaxRatePct: number; // 0..10%
  educationBudgetPct: number; // 2..30%
  welfareBudgetPct: number; // 0..25%
  antiCorruptionBudgetPct: number; // 0..10%
  subsidyBudgetPct: number; // 0..15%
  revenue: GovernmentRevenueBreakdown;
  expenditure: GovernmentExpenditureBreakdown;
  primaryBalance: number;
  overallBalance: number;
  financingIssued: number;
  arrearsAccumulated: number;
  debtToGdpPct: number;
  debtServicingRatioPct: number;
}

export interface LoanRecord {
  id: string;
  lender: string;
  borrower: string;
  principal: number;
  outstanding: number;
  interestRatePct: number;
  maturityYear: number;
  collateralType: string;
  defaultRiskPct: number;
}

export interface BankingSystemState {
  commercialBanksCount: number;
  deposits: number;
  loansOutstanding: number;
  reserves: number;
  reserveRatioPct: number;
  badLoanPct: number;
  depositInsuranceActive: boolean;
  bankRunRiskPct: number;
  bankFailuresThisYear: number;
  creditCrunchActive: boolean;
  centralBankEstablished: boolean;
  centralBankIndependence: number; // 0..100
  policyInterestRatePct: number;
  domesticBonds: number;
  foreignBonds: number;
  sovereignYieldPct: number;
  avgMaturityYears: number;
  lastLoanIssueYear: number;
  activeLoans: LoanRecord[];
  bankCapital?: number;
  nonPerformingLoans?: number;
  interestIncome?: number;
  interestExpense?: number;
  creditGrowthPct?: number;
  bailoutCostThisYear?: number;
  emergencyLiquidityThisYear?: number;
}

export type EnergySourceId =
  | 'firewood'
  | 'charcoal'
  | 'coal'
  | 'oil'
  | 'natural_gas'
  | 'hydropower'
  | 'wind'
  | 'solar'
  | 'nuclear';

export interface EnergySystemState {
  primarySource: EnergySourceId;
  capacityUnits: number;
  productionUnits: number;
  demandUnits: number;
  shortagePct: number;
  pricePerUnit: number;
  pollutionIndex: number; // 0..100
  gridCoveragePct: number; // 0..100
  sourceMixPct: Partial<Record<EnergySourceId, number>>;
}

export interface HousingPropertyState {
  housingStock: number;
  housingDemand: number;
  shortagePct: number;
  avgRentAnnual: number;
  propertyPriceIndex: number; // base 100
  overcrowdingPct: number;
  homeownershipRatePct: number;
  constructionRatePct: number;
}

export interface WelfareInsuranceState {
  insuranceFirmsCount: number;
  premiumsCollected: number;
  claimsPaid: number;
  pensionObligations: number;
  pensionFundBalance: number;
  unemploymentBenefitsPaid: number;
  socialAssistancePaid: number;
  coveragePct: number; // 0..100
}

export interface CorruptionBlackMarketState {
  corruptionDivertedRevenue: number;
  taxEvasionPct: number;
  embezzlementAmount: number;
  briberyIndex: number; // 0..100
  blackMarketSharePct: number; // 0..60%
  smugglingLosses: number;
  environmentalDegradationPct: number; // 0..100
  soilHealthPct: number; // 20..100
  forestCoverPct: number; // 10..100
  antiCorruptionEfforts: number; // 0..100
}

export interface InternationalTradeState {
  exportsTotal: number;
  importsTotal: number;
  tradeBalance: number;
  shippingCapacity: number;
  transportCostIndex: number; // base 100
  piracyLosses: number;
  foreignDirectInvestmentIn: number;
  foreignDirectInvestmentOut: number;
  externalDebt: number;
  foreignAssets: number;
  partnerFlows: Array<{
    partnerId: string;
    partnerName: string;
    exports: number;
    imports: number;
    tariffRate: number;
    embargoed: boolean;
    disrupted: boolean;
  }>;
}

export interface EconomicHistoryPoint {
  year: number;
  gdp: number;
  gdpPerCapita: number;
  realGrowthPct: number;
  inflationRate: number;
  unemploymentRate: number;
  treasury: number;
  publicDebt: number;
  revenue: number;
  expenditure: number;
  moneySupplyM2: number;
  exchangeRate: number;
  gini: number;
  povertyPct: number;
  realGdp?: number;
  avgWage?: number;
  purchasingPower?: number;
  businessFailures?: number;
  bankCapital?: number;
  nplPct?: number;
  foodPrice?: number;
  militaryMorale?: number;
  stability?: number;
}

export interface EconomicShockRecord {
  id: string;
  year: number;
  kind:
    | 'recession'
    | 'depression'
    | 'hyperinflation'
    | 'bank_run'
    | 'banking_crisis'
    | 'debt_crisis'
    | 'currency_collapse'
    | 'gold_rush'
    | 'industrial_boom'
    | 'export_boom'
    | 'famine_shock'
    | 'strike_wave'
    | 'corruption_scandal';
  title: string;
  severity: 'minor' | 'major' | 'severe';
  effectSummary: string;
}

export interface LivingEconomyState {
  schemaVersion: 3;
  stage: EconomicStage;
  ideology: 'agrarian' | 'mercantilist' | 'industrialist' | 'militarist' | 'laissez_faire' | 'statist';
  gdp: number;
  realGdp: number;
  gdpGrowthPct: number;
  gdpPerCapita: number;
  valueAddedBySector: {
    agriculture: number;
    mining: number;
    manufacturing: number;
    construction: number;
    energy: number;
    services: number;
  };
  physicalWealth: number;
  monetaryWealth: number;
  povertyRatePct: number;
  middleClassSharePct: number;
  giniCoefficient: number; // 0..100
  infrastructureConditionPct: number; // 20..100
  currency: CurrencySystemState;
  households: Record<HouseholdClassId, HouseholdClassState>;
  labor: LaborMarketState;
  businesses: Record<BusinessSectorId, BusinessSectorState>;
  commodities: Record<CommodityCategoryId, CommodityMarketEntry>;
  constructionQueue: ConstructionProject[];
  budget: GovernmentBudgetState;
  banking: BankingSystemState;
  energy: EnergySystemState;
  housing: HousingPropertyState;
  welfare: WelfareInsuranceState;
  corruption: CorruptionBlackMarketState;
  trade: InternationalTradeState;
  recentLedger: LedgerTransaction[];
  archivedTotals: ArchivedLedgerTotals;
  lastAudit: AccountingAuditResult;
  activeShocks: EconomicShockRecord[];
  history: EconomicHistoryPoint[];
  lastProcessedYear: number;
  recordedEconomicEvents: string[];
  destituteRatePct?: number;
  upperMiddleSharePct?: number;
  migrationPressurePct?: number;
  totalBusinessFailures?: number;
  totalBusinessCreations?: number;
  diagnosticSummary?: string;
}
