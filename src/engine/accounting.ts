import {
  AccountingAuditResult,
  ArchivedLedgerTotals,
  LedgerTransaction,
  LivingEconomyState,
  TransactionType,
} from './economyTypes';
import { Kingdom, ResourceIdExtended } from './types';

export const MAX_RECENT_LEDGER_ENTRIES = 60;

export function safeNum(val: number | undefined, fallback = 0): number {
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export function safeRound(val: number, decimals = 0): number {
  const n = safeNum(val, 0);
  if (decimals <= 0) return Math.round(n);
  const f = Math.pow(10, decimals);
  return Math.round(n * f) / f;
}

export function clamp(val: number, min: number, max: number): number {
  const n = safeNum(val, min);
  return Math.max(min, Math.min(max, n));
}

export function createEmptyArchivedTotals(): ArchivedLedgerTotals {
  return {
    transactionsCount: 0,
    totalTaxCollected: 0,
    totalWagesPaid: 0,
    totalExports: 0,
    totalImports: 0,
    totalDebtIssued: 0,
    totalDebtRepaid: 0,
    totalCurrencyMinted: 0,
    totalCorruptionLeaked: 0,
  };
}

function accumulateArchived(totals: ArchivedLedgerTotals, tx: LedgerTransaction) {
  totals.transactionsCount += 1;
  switch (tx.type) {
    case 'tax_revenue':
    case 'tariff_revenue':
    case 'resource_royalty':
      totals.totalTaxCollected = safeRound(totals.totalTaxCollected + tx.amount, 0);
      break;
    case 'wage_payment':
    case 'gov_payroll':
    case 'military_payroll':
      totals.totalWagesPaid = safeRound(totals.totalWagesPaid + tx.amount, 0);
      break;
    case 'export_receipt':
      totals.totalExports = safeRound(totals.totalExports + tx.amount, 0);
      break;
    case 'import_payment':
      totals.totalImports = safeRound(totals.totalImports + tx.amount, 0);
      break;
    case 'debt_issuance':
      totals.totalDebtIssued = safeRound(totals.totalDebtIssued + tx.amount, 0);
      break;
    case 'debt_repayment':
      totals.totalDebtRepaid = safeRound(totals.totalDebtRepaid + tx.amount, 0);
      break;
    case 'currency_minting':
    case 'central_bank_issuance':
      totals.totalCurrencyMinted = safeRound(totals.totalCurrencyMinted + tx.amount, 0);
      break;
    case 'corruption_leak':
      totals.totalCorruptionLeaked = safeRound(totals.totalCorruptionLeaked + tx.amount, 0);
      break;
  }
}

/**
 * Records a traceable transaction in the kingdom's bounded double-entry ledger.
 * Older entries roll into archivedTotals so mobile memory and save size stay bounded across centuries.
 */
export function recordTransaction(
  ec: LivingEconomyState,
  params: {
    year: number;
    kingdomId: string;
    type: TransactionType;
    payer: string;
    receiver: string;
    amount: number;
    currency?: string;
    resource?: ResourceIdExtended | LedgerTransaction['resource'];
    quantity?: number;
    explanation: string;
    countsAsGdp?: boolean;
  }
): LedgerTransaction {
  const cleanAmount = safeRound(Math.max(0, params.amount), 0);
  const seq = ec.archivedTotals.transactionsCount + ec.recentLedger.length + 1;
  const tx: LedgerTransaction = {
    id: `tx_${params.kingdomId}_${params.year}_${seq}`,
    year: params.year,
    kingdomId: params.kingdomId,
    type: params.type,
    payer: params.payer,
    receiver: params.receiver,
    amount: cleanAmount,
    currency: params.currency ?? ec.currency.code,
    resource: params.resource,
    quantity: params.quantity !== undefined ? safeRound(params.quantity, 0) : undefined,
    explanation: params.explanation.slice(0, 180),
    countsAsGdp: Boolean(params.countsAsGdp),
  };

  if (cleanAmount === 0 && params.type !== 'migration_opening') {
    return tx;
  }

  ec.recentLedger.unshift(tx);
  if (ec.recentLedger.length > MAX_RECENT_LEDGER_ENTRIES) {
    const evicted = ec.recentLedger.pop();
    if (evicted) {
      accumulateArchived(ec.archivedTotals, evicted);
    }
  }
  return tx;
}

/**
 * Single sanctioned gateway for direct government treasury credits/debits outside the main annual tick
 * (e.g. war reparations, pacification, colonization, God Mode interventions, secession transfers).
 * Never invents money silently — every change emits an auditable ledger record.
 */
export function applyTreasuryTransfer(
  k: Kingdom,
  params: {
    year: number;
    delta: number; // positive = credit treasury, negative = debit treasury
    type: TransactionType;
    counterparty: string;
    explanation: string;
    countsAsGdp?: boolean;
  }
): number {
  const requested = safeRound(params.delta, 0);
  if (requested === 0) return 0;

  let actualDelta = requested;
  if (requested < 0) {
    const maxPayable = Math.max(0, safeRound(k.treasury, 0));
    actualDelta = -Math.min(Math.abs(requested), maxPayable);
  }
  k.treasury = Math.max(0, safeRound(k.treasury + actualDelta, 0));

  if (k.economyV2 && actualDelta !== 0) {
    recordTransaction(k.economyV2, {
      year: params.year,
      kingdomId: k.id,
      type: params.type,
      payer: actualDelta > 0 ? params.counterparty : `${k.name} Treasury`,
      receiver: actualDelta > 0 ? `${k.name} Treasury` : params.counterparty,
      amount: Math.abs(actualDelta),
      explanation: params.explanation,
      countsAsGdp: params.countsAsGdp ?? false,
    });
    k.economyV2.monetaryWealth = Math.max(
      0,
      safeRound(k.treasury + k.economyV2.banking.deposits, 0)
    );
  }
  return actualDelta;
}

/**
 * Automated accounting invariant verifier run every simulation year per kingdom.
 * Never repairs balances by inventing money; surfaces exact discrepancies for tests & audits.
 */
export function verifyAccountingInvariants(
  k: Kingdom,
  year: number,
  govOpeningBalance: number,
  govClosingBalance: number
): AccountingAuditResult {
  const ec = k.economyV2!;
  const warnings: string[] = [];

  const govRev = safeNum(ec.budget.revenue.total, 0);
  const govExp = safeNum(ec.budget.expenditure.total, 0);
  const govFin = safeNum(ec.budget.financingIssued, 0);
  const expectedClosing = Math.max(0, safeRound(govOpeningBalance + govRev - govExp + govFin, 0));
  const govDelta = safeRound(govClosingBalance - expectedClosing, 0);

  if (Math.abs(govDelta) > 2 && ec.budget.arrearsAccumulated === 0) {
    warnings.push(`Government cash reconciliation delta: ${govDelta}`);
  }

  let businessProfitDelta = 0;
  for (const sector of Object.values(ec.businesses)) {
    const expectedProfit = safeRound(sector.revenue - sector.expenses, 0);
    const diff = Math.abs(sector.profit - expectedProfit);
    businessProfitDelta += diff;
  }
  if (businessProfitDelta > 15) {
    warnings.push(`Business profit identity discrepancy: ${businessProfitDelta}`);
  }

  let householdBalanceDelta = 0;
  for (const hh of Object.values(ec.households)) {
    const expectedRem = safeRound(hh.annualIncome - hh.annualConsumption - hh.annualTaxes - hh.annualSavings, 0);
    householdBalanceDelta += Math.abs(hh.remainingBalance - expectedRem);
  }
  if (householdBalanceDelta > 15) {
    warnings.push(`Household disposable identity discrepancy: ${householdBalanceDelta}`);
  }

  const loanSum = ec.banking.activeLoans.reduce((s, l) => s + safeNum(l.outstanding, 0), 0);
  const loanAssetLiabilityDelta = ec.banking.activeLoans.some((l) => l.outstanding < 0)
    ? 1
    : safeRound(Math.max(0, loanSum - ec.banking.loansOutstanding * 1.05), 0);
  if (loanAssetLiabilityDelta > 0) {
    warnings.push(`Loan ledger discrepancy: ${loanAssetLiabilityDelta}`);
  }

  let negativeInventoryCount = 0;
  if (k.stockpiles) {
    for (const v of Object.values(k.stockpiles)) {
      if (typeof v === 'number' && v < 0) negativeInventoryCount += 1;
    }
  }
  if (k.food < 0 || k.treasury < 0) negativeInventoryCount += 1;
  if (negativeInventoryCount > 0) {
    warnings.push(`Negative physical/cash inventory count: ${negativeInventoryCount}`);
  }

  const keyValues = [
    k.treasury,
    k.food,
    ec.gdp,
    ec.realGdp,
    ec.currency.moneySupplyM1,
    ec.currency.moneySupplyM2,
    ec.currency.inflationRate,
    ec.currency.exchangeRate,
    ec.labor.unemploymentRate,
    ec.labor.averageWage,
    ec.banking.deposits,
    ec.banking.loansOutstanding,
    ec.budget.revenue.total,
    ec.budget.expenditure.total,
  ];
  const hasNonFiniteValue = keyValues.some((v) => !Number.isFinite(v));
  if (hasNonFiniteValue) {
    warnings.push('Detected non-finite (NaN/Infinity) economic value');
  }

  const audit: AccountingAuditResult = {
    year,
    govOpeningBalance: safeRound(govOpeningBalance, 0),
    govRevenue: safeRound(govRev, 0),
    govExpenditure: safeRound(govExp, 0),
    govFinancingNet: safeRound(govFin, 0),
    govClosingBalance: safeRound(govClosingBalance, 0),
    govReconciliationDelta: govDelta,
    businessProfitDelta,
    householdBalanceDelta,
    loanAssetLiabilityDelta,
    negativeInventoryCount,
    hasNonFiniteValue,
    allInvariantsValid:
      !hasNonFiniteValue &&
      negativeInventoryCount === 0 &&
      Math.abs(govDelta) <= 2 &&
      businessProfitDelta <= 15 &&
      householdBalanceDelta <= 15,
    warnings,
  };
  ec.lastAudit = audit;
  return audit;
}
