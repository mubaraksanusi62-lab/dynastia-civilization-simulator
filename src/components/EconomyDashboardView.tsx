import React, { useMemo, useState } from 'react';
import {
  BusinessSectorId,
  CommodityCategoryId,
  CurrencyRegime,
  HouseholdClassId,
  OccupationId,
  TransactionType,
} from '../engine/economyTypes';
import {
  ensureLivingEconomy,
  INFRASTRUCTURE_MATERIALS,
  issueGovernmentBonds,
  mintOrIssueCurrency,
  queueConstructionProject,
  reformCurrencyRegime,
} from '../engine/livingEconomy';
import { getKingdomTerritories } from '../engine/simulation';
import { INFRASTRUCTURE_INFO } from '../engine/tech';
import { InfrastructureType, WorldState } from '../engine/types';

interface EconomyDashboardViewProps {
  world: WorldState;
  selectedKingdomId: string | null;
  onSelectKingdom: (id: string) => void;
  onUpdateWorld: (next: WorldState) => void;
}

type EconSubTab = 'overview' | 'budget' | 'money' | 'people' | 'markets' | 'ledger';

const SUB_TABS: Array<{ id: EconSubTab; label: string; icon: string }> = [
  { id: 'overview', label: 'Overview', icon: 'monitoring' },
  { id: 'budget', label: 'Budget & Debt', icon: 'account_balance' },
  { id: 'money', label: 'Money & Banking', icon: 'currency_exchange' },
  { id: 'people', label: 'People & Firms', icon: 'groups' },
  { id: 'markets', label: 'Markets & Trade', icon: 'storefront' },
  { id: 'ledger', label: 'Ledger & Audit', icon: 'receipt_long' },
];

const REGIME_OPTIONS: Array<{ id: CurrencyRegime; label: string }> = [
  { id: 'gold_backed', label: 'Gold-Backed' },
  { id: 'silver_backed', label: 'Silver-Backed' },
  { id: 'mixed_reserve', label: 'Mixed Metal Reserve' },
  { id: 'commodity_backed', label: 'Commodity Reserve' },
  { id: 'fiat', label: 'Fiat (Central Bank)' },
  { id: 'barter', label: 'Barter' },
];

const INFRA_KEYS: InfrastructureType[] = [
  'farms',
  'roads',
  'markets',
  'workshops',
  'mines',
  'fortifications',
  'ports',
  'universities',
  'hospitals',
  'factories',
];

function MiniLineChart({
  title,
  series,
  unit = '',
  height = 128,
}: {
  title: string;
  series: Array<{ label: string; color: string; values: number[] }>;
  unit?: string;
  height?: number;
}) {
  const allVals = series.flatMap((s) => s.values).filter((v) => Number.isFinite(v));
  const minVal = allVals.length > 0 ? Math.min(...allVals) : 0;
  const maxVal = allVals.length > 0 ? Math.max(...allVals) : 100;
  const span = maxVal - minVal || 1;
  const width = 420;
  const padX = 8;
  const padY = 14;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  return (
    <div className="bg-surface-container-low border border-outline-variant rounded-lg p-3 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-label text-xs font-semibold text-on-surface uppercase tracking-wider">
          {title}
        </span>
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums">
          {series.map((s) => {
            const latest = s.values[s.values.length - 1] ?? 0;
            return (
              <span key={s.label} className="flex items-center gap-1 text-on-surface-variant">
                <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
                <span>{s.label}:</span>
                <span className="text-on-surface">{latest.toLocaleString()}{unit}</span>
              </span>
            );
          })}
        </div>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-32 overflow-visible"
        role="img"
        aria-label={title}
      >
        <line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke="rgba(130,148,167,0.16)" strokeWidth="1" />
        <line x1={padX} y1={height / 2} x2={width - padX} y2={height / 2} stroke="rgba(130,148,167,0.16)" strokeWidth="1" />
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="rgba(130,148,167,0.22)" strokeWidth="1" />
        {series.map((s) => {
          if (s.values.length < 2) {
            const y = padY + innerH * 0.5;
            return (
              <line
                key={s.label}
                x1={padX}
                y1={y}
                x2={width - padX}
                y2={y}
                stroke={s.color}
                strokeWidth="2"
                strokeDasharray="4 4"
              />
            );
          }
          const pts = s.values
            .map((v, i) => {
              const x = padX + (i / (s.values.length - 1)) * innerW;
              const y = height - padY - ((v - minVal) / span) * innerH;
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            })
            .join(' ');
          return (
            <polyline
              key={s.label}
              fill="none"
              stroke={s.color}
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={pts}
            />
          );
        })}
      </svg>
      <div className="flex justify-between text-[10px] font-mono text-on-surface-variant tabular-nums">
        <span>Min: {minVal.toLocaleString()}{unit}</span>
        <span>Max: {maxVal.toLocaleString()}{unit}</span>
      </div>
    </div>
  );
}

function fmtStage(s: string): string {
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export const EconomyDashboardView: React.FC<EconomyDashboardViewProps> = ({
  world,
  selectedKingdomId,
  onSelectKingdom,
  onUpdateWorld,
}) => {
  const [subTab, setSubTab] = useState<EconSubTab>('overview');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [ledgerFilter, setLedgerFilter] = useState<TransactionType | 'all'>('all');
  const [reformTarget, setReformTarget] = useState<CurrencyRegime>('gold_backed');

  const activeKingdoms = world.kingdoms.filter((k) => k.status !== 'collapsed');
  const kingdom = world.kingdoms.find((k) => k.id === selectedKingdomId) ?? activeKingdoms[0] ?? world.kingdoms[0];

  const ec = useMemo(() => {
    if (!kingdom) return null;
    if (kingdom.economyV2 && kingdom.economyV2.schemaVersion === 3) return kingdom.economyV2;
    const owned = getKingdomTerritories(world, kingdom.id);
    const clone = structuredClone(kingdom);
    return ensureLivingEconomy(clone, owned, world.year);
  }, [kingdom, world]);

  if (!kingdom || !ec) {
    return (
      <div className="p-6 text-center text-on-surface-variant">
        No kingdoms available in this world yet.
      </div>
    );
  }

  const owned = getKingdomTerritories(world, kingdom.id);
  const hasCoast = owned.some((t) => t.isCoastal);
  const curCode = ec.currency.code;

  const pushNotice = (ok: boolean, text: string) => {
    setNotice({ ok, text });
  };

  const mutateKingdom = (fn: (nextWorld: WorldState, target: typeof kingdom) => void) => {
    const next = structuredClone(world);
    const target = next.kingdoms.find((k) => k.id === kingdom.id);
    if (!target) return;
    ensureLivingEconomy(target, getKingdomTerritories(next, target.id), next.year);
    fn(next, target);
    onUpdateWorld(next);
  };

  const handlePolicySlider = (
    field:
      | 'taxRate'
      | 'tariffRatePct'
      | 'businessTaxRatePct'
      | 'salesTaxRatePct'
      | 'propertyTaxRatePct'
      | 'educationBudgetPct'
      | 'welfareBudgetPct'
      | 'antiCorruptionBudgetPct'
      | 'subsidyBudgetPct',
    value: number
  ) => {
    mutateKingdom((_w, t) => {
      if (field === 'taxRate') {
        t.taxRate = value;
      } else if (t.economyV2) {
        t.economyV2.budget[field] = value;
      }
    });
  };

  const handleIssueBonds = (source: 'domestic' | 'foreign') => {
    const amt = Math.max(400, Math.round(ec.gdp * 0.12));
    mutateKingdom((w, t) => {
      const res = issueGovernmentBonds(w, t, amt, source);
      pushNotice(res.ok, res.note);
    });
  };

  const handleMint = () => {
    const amt = Math.max(150, Math.round(ec.gdp * 0.08));
    mutateKingdom((w, t) => {
      const res = mintOrIssueCurrency(w, t, amt);
      pushNotice(res.ok, res.note);
    });
  };

  const handleReform = () => {
    mutateKingdom((w, t) => {
      const res = reformCurrencyRegime(w, t, reformTarget, (ww, ev) => {
        ww.chronicle.unshift({ ...ev, id: `evt_econ_${ww.year}_${Date.now()}` });
      });
      pushNotice(res.ok, res.note);
    });
  };

  const handleQueueBuild = (type: InfrastructureType) => {
    mutateKingdom((w, t) => {
      const res = queueConstructionProject(w, t, type);
      pushNotice(res.ok, res.note);
    });
  };

  const hist = ec.history ?? [];
  const sectorTotal = Math.max(
    1,
    Object.values(ec.valueAddedBySector).reduce((s, v) => s + v, 0)
  );
  const filteredLedger =
    ledgerFilter === 'all'
      ? ec.recentLedger
      : ec.recentLedger.filter((tx) => tx.type === ledgerFilter);

  const ledgerTypes = Array.from(new Set(ec.recentLedger.map((t) => t.type)));

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            Living Economy
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            {kingdom.name} · {fmtStage(ec.stage)} · {ec.currency.name} ({curCode}) · {fmtStage(ec.currency.regime)}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="econ-kingdom-select" className="font-label text-xs text-on-surface-variant">
            Realm:
          </label>
          <select
            id="econ-kingdom-select"
            value={kingdom.id}
            onChange={(e) => {
              onSelectKingdom(e.target.value);
              setNotice(null);
            }}
            className="bg-surface-container-high border border-outline-variant rounded px-3 py-1.5 text-sm text-on-surface"
          >
            {world.kingdoms.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name} {k.status === 'collapsed' ? '(Collapsed)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Live Economic Diagnostic Summary */}
      {ec.diagnosticSummary && (
        <div className="px-3.5 py-2 rounded border border-outline-variant bg-surface-container-low text-xs text-on-surface-variant flex items-center gap-2">
          <span className="material-symbols-outlined text-sm text-primary shrink-0" aria-hidden="true">analytics</span>
          <span className="font-body"><span className="font-semibold text-on-surface">Current Driver:</span> {ec.diagnosticSummary}</span>
        </div>
      )}

      {/* Action Feedback Banner */}
      {notice && (
        <div
          role="status"
          className={`px-3.5 py-2 rounded border text-xs flex items-center justify-between gap-2 ${
            notice.ok
              ? 'bg-success-container/30 border-primary/40 text-on-surface'
              : 'bg-error-container/40 border-error/50 text-on-error-container'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-on-surface-variant hover:text-on-surface font-mono text-xs"
            aria-label="Dismiss message"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-outline-variant">
        {SUB_TABS.map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-t font-label text-xs font-semibold whitespace-nowrap transition-colors ${
                active
                  ? 'bg-primary-container text-on-primary-container border border-b-0 border-primary/40'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
              }`}
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">
                {t.icon}
              </span>
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. OVERVIEW */}
      {subTab === 'overview' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Nominal GDP', val: `${ec.gdp.toLocaleString()} ${curCode}`, sub: `Real: ${ec.realGdp.toLocaleString()}` },
              { label: 'Real Growth', val: `${ec.gdpGrowthPct >= 0 ? '+' : ''}${ec.gdpGrowthPct.toFixed(1)}%`, sub: `Per Capita: ${ec.gdpPerCapita.toLocaleString()}` },
              { label: 'Treasury', val: `${kingdom.treasury.toLocaleString()} ${curCode}`, sub: `Delta: ${kingdom.lastTreasuryDelta >= 0 ? '+' : ''}${kingdom.lastTreasuryDelta.toLocaleString()}` },
              { label: 'Inflation', val: `${ec.currency.inflationRate.toFixed(1)}%`, sub: ec.currency.deflationActive ? 'Deflationary' : `FX: ${ec.currency.exchangeRate.toFixed(2)}x` },
              { label: 'Unemployment', val: `${ec.labor.unemploymentRate.toFixed(1)}%`, sub: `Poverty: ${ec.povertyRatePct.toFixed(1)}%` },
              { label: 'Inequality (Gini)', val: ec.giniCoefficient.toFixed(1), sub: `Rating: ${kingdom.economy?.creditRating ?? 'A'}` },
            ].map((m) => (
              <div key={m.label} className="bg-surface-container border border-outline-variant rounded-lg p-3 flex flex-col gap-1">
                <span className="font-label text-[11px] uppercase tracking-wider text-on-surface-variant">{m.label}</span>
                <span className="font-mono text-base sm:text-lg font-semibold text-on-surface tabular-nums">{m.val}</span>
                <span className="text-[11px] text-secondary tabular-nums">{m.sub}</span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <MiniLineChart
              title="GDP & Real Output Trajectory"
              series={[
                { label: 'Nominal GDP', color: '#C6A45A', values: hist.map((p) => p.gdp) },
                { label: 'Treasury', color: '#8294A7', values: hist.map((p) => p.treasury) },
                { label: 'Public Debt', color: '#B8322E', values: hist.map((p) => p.publicDebt) },
              ]}
            />
            <MiniLineChart
              title="Inflation, Unemployment & Poverty (%)"
              unit="%"
              series={[
                { label: 'Inflation', color: '#D49A3A', values: hist.map((p) => p.inflationRate) },
                { label: 'Unemployment', color: '#8294A7', values: hist.map((p) => p.unemploymentRate) },
                { label: 'Poverty', color: '#B8322E', values: hist.map((p) => p.povertyPct) },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-2.5 lg:col-span-2">
              <div className="flex items-center justify-between">
                <h2 className="font-headline text-base font-semibold text-primary">Sector Value Added (True GDP)</h2>
                <span className="font-mono text-xs text-on-surface-variant tabular-nums">
                  Physical Wealth: {ec.physicalWealth.toLocaleString()} · Monetary: {ec.monetaryWealth.toLocaleString()}
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {(Object.entries(ec.valueAddedBySector) as Array<[string, number]>).map(([sec, val]) => {
                  const pct = Math.round((val / sectorTotal) * 100);
                  return (
                    <div key={sec} className="flex flex-col gap-1">
                      <div className="flex justify-between text-xs font-mono tabular-nums">
                        <span className="capitalize text-on-surface">{sec}</span>
                        <span className="text-on-surface-variant">{val.toLocaleString()} ({pct}%)</span>
                      </div>
                      <div className="h-2 rounded bg-surface-container-low overflow-hidden">
                        <div className="h-full bg-primary" style={{ width: `${Math.max(2, pct)}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-2.5">
              <h2 className="font-headline text-base font-semibold text-primary">Economic Shocks &amp; Health</h2>
              <div className="text-xs flex flex-col gap-1.5 text-on-surface-variant">
                <div>Ideology: <span className="text-on-surface capitalize">{fmtStage(ec.ideology)}</span></div>
                <div>Infra Condition: <span className="font-mono text-on-surface">{ec.infrastructureConditionPct}%</span></div>
                <div>Audit Status:{' '}
                  <span className={ec.lastAudit.allInvariantsValid ? 'text-on-success-container font-semibold' : 'text-error font-semibold'}>
                    {ec.lastAudit.allInvariantsValid ? 'Balanced & Reconciled' : `${ec.lastAudit.warnings.length} Warnings`}
                  </span>
                </div>
              </div>
              <div className="border-t border-outline-variant pt-2 flex flex-col gap-2">
                {ec.activeShocks.length === 0 ? (
                  <p className="text-xs text-on-surface-variant italic">No active macroeconomic shocks recorded.</p>
                ) : (
                  ec.activeShocks.slice(0, 4).map((sh) => (
                    <div key={sh.id} className="bg-surface-container-low border border-outline-variant rounded p-2 text-xs">
                      <div className="flex justify-between font-semibold text-on-surface">
                        <span>{sh.title}</span>
                        <span className="font-mono text-secondary">{sh.year}</span>
                      </div>
                      <p className="text-on-surface-variant mt-0.5">{sh.effectSummary}</p>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* 2. BUDGET & DEBT */}
      {subTab === 'budget' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-surface-container border border-outline-variant rounded-lg p-3">
              <div className="text-[11px] uppercase text-on-surface-variant font-label">Total Revenue</div>
              <div className="font-mono text-lg text-on-success-container tabular-nums">+{ec.budget.revenue.total.toLocaleString()} {curCode}</div>
            </div>
            <div className="bg-surface-container border border-outline-variant rounded-lg p-3">
              <div className="text-[11px] uppercase text-on-surface-variant font-label">Total Expenditure</div>
              <div className="font-mono text-lg text-error tabular-nums">-{ec.budget.expenditure.total.toLocaleString()} {curCode}</div>
            </div>
            <div className="bg-surface-container border border-outline-variant rounded-lg p-3">
              <div className="text-[11px] uppercase text-on-surface-variant font-label">Overall Balance</div>
              <div className={`font-mono text-lg tabular-nums ${ec.budget.overallBalance >= 0 ? 'text-primary' : 'text-error'}`}>
                {ec.budget.overallBalance >= 0 ? '+' : ''}{ec.budget.overallBalance.toLocaleString()} {curCode}
              </div>
            </div>
            <div className="bg-surface-container border border-outline-variant rounded-lg p-3">
              <div className="text-[11px] uppercase text-on-surface-variant font-label">Debt / GDP ({kingdom.economy?.creditRating ?? 'A'})</div>
              <div className="font-mono text-lg text-on-surface tabular-nums">
                {ec.budget.debtToGdpPct.toFixed(1)}% · {(kingdom.economy?.publicDebt ?? 0).toLocaleString()}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-2 text-xs">
              <h2 className="font-headline text-base font-semibold text-primary">Revenue Streams</h2>
              {[
                ['Income Tax', ec.budget.revenue.incomeTax],
                ['Business Tax', ec.budget.revenue.businessTax],
                ['Land Tax', ec.budget.revenue.landTax],
                ['Property Tax', ec.budget.revenue.propertyTax],
                ['Trade Tariffs', ec.budget.revenue.tradeTariffs],
                ['Customs Duties', ec.budget.revenue.customsDuties],
                ['Resource Royalties', ec.budget.revenue.resourceRoyalties],
                ['Mining Tax', ec.budget.revenue.miningTax],
                ['Sales Tax', ec.budget.revenue.salesTax],
                ['State Enterprise Profits', ec.budget.revenue.soeProfits],
                ['Fees & Licenses', ec.budget.revenue.feesLicenses],
              ].map(([label, val]) => (
                <div key={String(label)} className="flex justify-between font-mono tabular-nums border-b border-outline-variant/40 pb-1">
                  <span className="font-body text-on-surface-variant">{label}</span>
                  <span className="text-on-surface">{Number(val).toLocaleString()}</span>
                </div>
              ))}
              <div className="flex justify-between font-mono text-error pt-1 tabular-nums">
                <span className="font-body">Corruption Diverted</span>
                <span>-{ec.corruption.corruptionDivertedRevenue.toLocaleString()}</span>
              </div>
            </section>

            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-2 text-xs">
              <h2 className="font-headline text-base font-semibold text-primary">Expenditures</h2>
              {[
                ['Civil Servants', ec.budget.expenditure.civilServants],
                ['Military Payroll', ec.budget.expenditure.militaryPayroll],
                ['Military Equipment', ec.budget.expenditure.militaryEquipment],
                ['Education', ec.budget.expenditure.education],
                ['Healthcare', ec.budget.expenditure.healthcare],
                ['Infra Maintenance', ec.budget.expenditure.infrastructureMaint],
                ['Infra Construction', ec.budget.expenditure.infrastructureBuild],
                ['Security & Justice', ec.budget.expenditure.securityJustice],
                ['Diplomacy', ec.budget.expenditure.diplomacy],
                ['Welfare & Pensions', ec.budget.expenditure.welfarePensions],
                ['Research', ec.budget.expenditure.research],
                ['Subsidies', ec.budget.expenditure.subsidies],
                ['Disaster Relief', ec.budget.expenditure.disasterRelief],
                ['Administration', ec.budget.expenditure.administration],
                ['Debt Interest', ec.budget.expenditure.debtInterest],
              ].map(([label, val]) => (
                <div key={String(label)} className="flex justify-between font-mono tabular-nums border-b border-outline-variant/40 pb-1">
                  <span className="font-body text-on-surface-variant">{label}</span>
                  <span className="text-on-surface">{Number(val).toLocaleString()}</span>
                </div>
              ))}
            </section>

            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3 text-xs">
              <h2 className="font-headline text-base font-semibold text-primary">Fiscal Policy &amp; Sovereign Debt</h2>
              {[
                { label: 'Income Tax Rate', field: 'taxRate' as const, val: kingdom.taxRate, min: 5, max: 35 },
                { label: 'Customs Tariff', field: 'tariffRatePct' as const, val: ec.budget.tariffRatePct, min: 0, max: 40 },
                { label: 'Business Tax', field: 'businessTaxRatePct' as const, val: ec.budget.businessTaxRatePct, min: 5, max: 35 },
                { label: 'Sales Tax', field: 'salesTaxRatePct' as const, val: ec.budget.salesTaxRatePct, min: 0, max: 20 },
                { label: 'Property Tax', field: 'propertyTaxRatePct' as const, val: ec.budget.propertyTaxRatePct, min: 0, max: 15 },
                { label: 'Education Allocation', field: 'educationBudgetPct' as const, val: ec.budget.educationBudgetPct, min: 0, max: 30 },
                { label: 'Welfare Allocation', field: 'welfareBudgetPct' as const, val: ec.budget.welfareBudgetPct, min: 0, max: 30 },
                { label: 'Anti-Corruption Spend', field: 'antiCorruptionBudgetPct' as const, val: ec.budget.antiCorruptionBudgetPct, min: 0, max: 20 },
                { label: 'Industry Subsidies', field: 'subsidyBudgetPct' as const, val: ec.budget.subsidyBudgetPct, min: 0, max: 20 },
              ].map((sl) => (
                <label key={sl.field} className="flex flex-col gap-1">
                  <div className="flex justify-between font-mono tabular-nums">
                    <span className="font-body text-on-surface-variant">{sl.label}</span>
                    <span className="text-primary">{sl.val}%</span>
                  </div>
                  <input
                    type="range"
                    min={sl.min}
                    max={sl.max}
                    value={sl.val}
                    onChange={(e) => handlePolicySlider(sl.field, Number(e.target.value))}
                    className="accent-primary"
                  />
                </label>
              ))}
              <div className="pt-2 border-t border-outline-variant flex flex-col gap-2">
                <div className="text-on-surface-variant">
                  Unpaid Arrears: <span className="font-mono text-on-surface">{ec.budget.arrearsAccumulated.toLocaleString()}</span> · Yield:{' '}
                  <span className="font-mono text-on-surface">{ec.banking.sovereignYieldPct.toFixed(1)}%</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handleIssueBonds('domestic')}
                    className="px-2.5 py-2 rounded bg-primary-container border border-primary/40 hover:bg-primary hover:text-on-primary text-xs font-label font-semibold text-on-primary-container"
                  >
                    Issue Domestic Bonds
                  </button>
                  <button
                    type="button"
                    onClick={() => handleIssueBonds('foreign')}
                    className="px-2.5 py-2 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface"
                  >
                    Issue Foreign Bonds
                  </button>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* 3. MONEY & BANKING */}
      {subTab === 'money' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-surface-container border border-outline-variant rounded-lg p-3">
              <div className="text-[11px] uppercase text-on-surface-variant font-label">Currency</div>
              <div className="font-headline text-base text-primary">{ec.currency.name} ({curCode})</div>
              <div className="text-[11px] text-secondary">{fmtStage(ec.currency.regime)}</div>
            </div>
            <div className="bg-surface-container border border-outline-variant rounded-lg p-3">
              <div className="text-[11px] uppercase text-on-surface-variant font-label">M2 / Velocity</div>
              <div className="font-mono text-base text-on-surface tabular-nums">{ec.currency.moneySupplyM2.toLocaleString()}</div>
              <div className="text-[11px] font-mono text-on-surface-variant">M1: {ec.currency.moneySupplyM1.toLocaleString()} · v={ec.currency.velocity}</div>
            </div>
            <div className="bg-surface-container border border-outline-variant rounded-lg p-3">
              <div className="text-[11px] uppercase text-on-surface-variant font-label">Reserve Backing</div>
              <div className="font-mono text-base text-on-surface tabular-nums">{ec.currency.backingRatioPct}%</div>
              <div className="text-[11px] font-mono text-on-surface-variant">Au: {ec.currency.goldReserves} · Ag: {ec.currency.silverReserves}</div>
            </div>
            <div className="bg-surface-container border border-outline-variant rounded-lg p-3">
              <div className="text-[11px] uppercase text-on-surface-variant font-label">Confidence / FX</div>
              <div className="font-mono text-base text-on-surface tabular-nums">{ec.currency.confidenceIndex}% · {ec.currency.exchangeRate.toFixed(2)}x</div>
              <div className="text-[11px] font-mono text-on-surface-variant">
                CPI {(ec.currency.cpi ?? 100).toFixed(0)} · PPI {(ec.currency.ppi ?? 100).toFixed(0)} · FX {(ec.currency.foreignReserves ?? ec.trade.foreignAssets).toLocaleString()}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3 text-xs">
              <h2 className="font-headline text-base font-semibold text-primary">Central Bank &amp; Monetary Operations</h2>
              <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Central Bank</div>
                  <div>{ec.banking.centralBankEstablished ? 'Established' : 'Not Charter.'}</div>
                </div>
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Policy Rate</div>
                  <div>{ec.banking.policyInterestRatePct.toFixed(1)}%</div>
                </div>
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Independence</div>
                  <div>{ec.banking.centralBankIndependence}%</div>
                </div>
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Issued This Yr</div>
                  <div>{(ec.currency.mintedThisYear + ec.currency.cbIssuanceThisYear).toLocaleString()}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleMint}
                className="px-3 py-2 rounded bg-primary-container border border-primary/40 hover:bg-primary hover:text-on-primary text-xs font-label font-semibold text-on-primary-container"
              >
                Mint / Issue {Math.max(150, Math.round(ec.gdp * 0.08)).toLocaleString()} {curCode}
              </button>
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-outline-variant">
                <select
                  aria-label="Target currency regime"
                  value={reformTarget}
                  onChange={(e) => setReformTarget(e.target.value as CurrencyRegime)}
                  className="flex-1 bg-surface-container-high border border-outline-variant rounded px-2.5 py-1.5 text-xs text-on-surface"
                >
                  {REGIME_OPTIONS.map((r) => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleReform}
                  className="px-3 py-1.5 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface"
                >
                  Reform Regime
                </button>
              </div>
            </section>

            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3 text-xs">
              <h2 className="font-headline text-base font-semibold text-primary">Commercial Banking Health</h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono tabular-nums">
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Banks</div>
                  <div>{ec.banking.commercialBanksCount}</div>
                </div>
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Deposits</div>
                  <div>{ec.banking.deposits.toLocaleString()}</div>
                </div>
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Loans</div>
                  <div>{ec.banking.loansOutstanding.toLocaleString()}</div>
                </div>
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Bad Loans</div>
                  <div className={ec.banking.badLoanPct >= 12 ? 'text-error' : ''}>{ec.banking.badLoanPct.toFixed(1)}%</div>
                </div>
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Bank Run Risk</div>
                  <div className={ec.banking.bankRunRiskPct >= 50 ? 'text-error' : ''}>{ec.banking.bankRunRiskPct}%</div>
                </div>
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Credit Crunch</div>
                  <div className={ec.banking.creditCrunchActive ? 'text-error font-semibold' : ''}>{ec.banking.creditCrunchActive ? 'ACTIVE' : 'Clear'}</div>
                </div>
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Bank Capital</div>
                  <div>{(ec.banking.bankCapital ?? 0).toLocaleString()}</div>
                </div>
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">NPL Balance</div>
                  <div className={(ec.banking.nonPerformingLoans ?? 0) > ec.banking.loansOutstanding * 0.12 ? 'text-error' : ''}>
                    {(ec.banking.nonPerformingLoans ?? 0).toLocaleString()}
                  </div>
                </div>
                <div className="bg-surface-container-low rounded p-2.5">
                  <div className="text-[10px] text-on-surface-variant font-body">Credit Growth</div>
                  <div>{(ec.banking.creditGrowthPct ?? 0).toFixed(1)}%</div>
                </div>
              </div>
              <div className="border-t border-outline-variant pt-2 overflow-x-auto">
                <table className="w-full text-left font-mono text-[11px] tabular-nums">
                  <thead className="text-on-surface-variant border-b border-outline-variant">
                    <tr>
                      <th className="py-1 pr-2 font-body">Lender</th>
                      <th className="py-1 pr-2 text-right">Outstanding</th>
                      <th className="py-1 pr-2 text-right">Rate</th>
                      <th className="py-1 text-right">Due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ec.banking.activeLoans.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-2 text-on-surface-variant italic font-body">No active sovereign loans.</td>
                      </tr>
                    ) : (
                      ec.banking.activeLoans.slice(0, 6).map((l) => (
                        <tr key={l.id} className="border-b border-outline-variant/40">
                          <td className="py-1 pr-2 font-body text-on-surface">{l.lender}</td>
                          <td className="py-1 pr-2 text-right">{l.outstanding.toLocaleString()}</td>
                          <td className="py-1 pr-2 text-right">{l.interestRatePct.toFixed(1)}%</td>
                          <td className="py-1 text-right">{l.maturityYear}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* 4. PEOPLE & FIRMS */}
      {subTab === 'people' && (
        <div className="flex flex-col gap-4">
          <section className="bg-surface-container border border-outline-variant rounded-lg p-4 overflow-x-auto">
            <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
              <h2 className="font-headline text-base font-semibold text-primary">Household Classes (Exact Accounting Identity)</h2>
              <span className="text-xs font-mono text-on-surface-variant">
                Poverty: {ec.povertyRatePct}% · Destitute: {(ec.destituteRatePct ?? 0).toFixed(1)}% · Migration Risk: {(ec.migrationPressurePct ?? 0).toFixed(0)}%
              </span>
            </div>
            <table className="w-full text-left text-xs font-mono tabular-nums min-w-[740px]">
              <thead className="text-on-surface-variant border-b border-outline-variant">
                <tr>
                  <th className="py-1.5 pr-2 font-body">Class</th>
                  <th className="py-1.5 pr-2 text-right">Households</th>
                  <th className="py-1.5 pr-2 text-right">Income</th>
                  <th className="py-1.5 pr-2 text-right">Food/Hous/En</th>
                  <th className="py-1.5 pr-2 text-right">Taxes</th>
                  <th className="py-1.5 pr-2 text-right">Savings</th>
                  <th className="py-1.5 pr-2 text-right">Balance</th>
                  <th className="py-1.5 text-right">Living Std</th>
                </tr>
              </thead>
              <tbody>
                {(['poor', 'working', 'middle', 'wealthy', 'elite'] as HouseholdClassId[]).map((id) => {
                  const h = ec.households[id];
                  return (
                    <tr key={id} className="border-b border-outline-variant/40">
                      <td className="py-1.5 pr-2 font-body text-on-surface">{h.label} ({h.sharePct}%)</td>
                      <td className="py-1.5 pr-2 text-right">{h.householdCount.toLocaleString()}</td>
                      <td className="py-1.5 pr-2 text-right">{h.annualIncome.toLocaleString()}</td>
                      <td className="py-1.5 pr-2 text-right text-on-surface-variant">
                        {h.foodExpense !== undefined
                          ? `${h.foodExpense}/${h.housingExpense ?? 0}/${h.energyExpense ?? 0}`
                          : h.annualConsumption.toLocaleString()}
                      </td>
                      <td className="py-1.5 pr-2 text-right">{h.annualTaxes.toLocaleString()}</td>
                      <td className="py-1.5 pr-2 text-right">{h.annualSavings.toLocaleString()}</td>
                      <td className="py-1.5 pr-2 text-right text-on-success-container">{h.remainingBalance}</td>
                      <td className="py-1.5 text-right">{h.livingStandard}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <section className="bg-surface-container border border-outline-variant rounded-lg p-4 overflow-x-auto">
            <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
              <h2 className="font-headline text-base font-semibold text-primary">Business Sectors (12)</h2>
              <span className="text-xs font-mono text-on-surface-variant">
                Avg Wage: {ec.labor.averageWage.toFixed(3)} · Arrears: {ec.labor.unpaidWagesBacklog.toLocaleString()}
                {ec.labor.strikeActive ? ' · STRIKE ACTIVE' : ''}
              </span>
            </div>
            <table className="w-full text-left text-xs font-mono tabular-nums min-w-[740px]">
              <thead className="text-on-surface-variant border-b border-outline-variant">
                <tr>
                  <th className="py-1.5 pr-2 font-body">Sector</th>
                  <th className="py-1.5 pr-2 font-body">Health</th>
                  <th className="py-1.5 pr-2 text-right">Firms (SOE)</th>
                  <th className="py-1.5 pr-2 text-right">Util%</th>
                  <th className="py-1.5 pr-2 text-right">Revenue</th>
                  <th className="py-1.5 pr-2 text-right">Payroll</th>
                  <th className="py-1.5 pr-2 text-right">Inputs</th>
                  <th className="py-1.5 pr-2 text-right">Profit/Loss</th>
                  <th className="py-1.5 text-right">Fail</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(ec.businesses) as BusinessSectorId[]).map((id) => {
                  const b = ec.businesses[id];
                  const st = b.status ?? (b.profit >= 0 ? 'stable' : 'loss_making');
                  const bad = st === 'loss_making' || st === 'insolvent' || st === 'bankrupt';
                  return (
                    <tr key={id} className="border-b border-outline-variant/40">
                      <td className="py-1.5 pr-2 font-body text-on-surface">{b.label}</td>
                      <td className={`py-1.5 pr-2 font-body capitalize text-[11px] ${bad ? 'text-error' : st === 'profitable' ? 'text-on-success-container' : 'text-on-surface-variant'}`}>
                        {st.replace('_', ' ')}
                      </td>
                      <td className="py-1.5 pr-2 text-right">{b.firmCount} ({b.stateOwnedCount})</td>
                      <td className="py-1.5 pr-2 text-right">{b.capacityUtilizationPct}%</td>
                      <td className="py-1.5 pr-2 text-right">{b.revenue.toLocaleString()}</td>
                      <td className="py-1.5 pr-2 text-right">{b.payroll.toLocaleString()}</td>
                      <td className="py-1.5 pr-2 text-right">{b.inputCost.toLocaleString()}</td>
                      <td className={`py-1.5 pr-2 text-right ${b.profit >= 0 ? 'text-on-success-container' : 'text-error'}`}>
                        {b.profit >= 0 ? '+' : ''}{b.profit.toLocaleString()}
                      </td>
                      <td className="py-1.5 text-right">{b.bankruptciesThisYear}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 text-xs flex flex-col gap-1.5">
              <h3 className="font-headline text-base font-semibold text-primary">Housing &amp; Energy</h3>
              <div className="flex justify-between font-mono"><span>Housing Shortage</span><span>{ec.housing.shortagePct}%</span></div>
              <div className="flex justify-between font-mono"><span>Avg Annual Rent</span><span>{ec.housing.avgRentAnnual.toLocaleString()}</span></div>
              <div className="flex justify-between font-mono"><span>Homeownership</span><span>{ec.housing.homeownershipRatePct}%</span></div>
              <div className="flex justify-between font-mono"><span>Primary Energy</span><span className="capitalize">{fmtStage(ec.energy.primarySource)}</span></div>
              <div className="flex justify-between font-mono"><span>Energy Shortage</span><span>{ec.energy.shortagePct}%</span></div>
              <div className="flex justify-between font-mono"><span>Grid Coverage</span><span>{ec.energy.gridCoveragePct}%</span></div>
            </section>
            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 text-xs flex flex-col gap-1.5">
              <h3 className="font-headline text-base font-semibold text-primary">Welfare &amp; Insurance</h3>
              <div className="flex justify-between font-mono"><span>Insurance Firms</span><span>{ec.welfare.insuranceFirmsCount}</span></div>
              <div className="flex justify-between font-mono"><span>Coverage</span><span>{ec.welfare.coveragePct}%</span></div>
              <div className="flex justify-between font-mono"><span>Pension Fund</span><span>{ec.welfare.pensionFundBalance.toLocaleString()}</span></div>
              <div className="flex justify-between font-mono"><span>Unemployment Benefits</span><span>{ec.welfare.unemploymentBenefitsPaid.toLocaleString()}</span></div>
              <div className="flex justify-between font-mono"><span>Claims Paid</span><span>{ec.welfare.claimsPaid.toLocaleString()}</span></div>
            </section>
            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 text-xs overflow-y-auto max-h-56">
              <h3 className="font-headline text-base font-semibold text-primary mb-1.5">Key Occupations (17)</h3>
              <div className="flex flex-col gap-1 font-mono text-[11px] tabular-nums">
                {(Object.keys(ec.labor.occupations) as OccupationId[]).map((id) => {
                  const o = ec.labor.occupations[id];
                  return (
                    <div key={id} className="flex justify-between border-b border-outline-variant/30 pb-0.5">
                      <span className="font-body text-on-surface-variant">{o.label}</span>
                      <span>{o.employed.toLocaleString()} · {o.wageAnnual.toFixed(3)}</span>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* 5. MARKETS & TRADE */}
      {subTab === 'markets' && (
        <div className="flex flex-col gap-4">
          <section className="bg-surface-container border border-outline-variant rounded-lg p-4 overflow-x-auto">
            <h2 className="font-headline text-base font-semibold text-primary mb-2">Commodity Markets (Supply, Demand &amp; Scarcity Pricing)</h2>
            <table className="w-full text-left text-xs font-mono tabular-nums min-w-[640px]">
              <thead className="text-on-surface-variant border-b border-outline-variant">
                <tr>
                  <th className="py-1.5 pr-2 font-body">Commodity</th>
                  <th className="py-1.5 pr-2 text-right">Supply</th>
                  <th className="py-1.5 pr-2 text-right">Demand</th>
                  <th className="py-1.5 pr-2 text-right">Inventory</th>
                  <th className="py-1.5 pr-2 text-right">Price</th>
                  <th className="py-1.5 pr-2 text-right">Δ%</th>
                  <th className="py-1.5 text-right">Shortage</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(ec.commodities) as CommodityCategoryId[]).map((id) => {
                  const c = ec.commodities[id];
                  return (
                    <tr key={id} className="border-b border-outline-variant/40">
                      <td className="py-1.5 pr-2 font-body text-on-surface">{c.label}</td>
                      <td className="py-1.5 pr-2 text-right">{c.totalSupply.toLocaleString()}</td>
                      <td className="py-1.5 pr-2 text-right">{c.totalDemand.toLocaleString()}</td>
                      <td className="py-1.5 pr-2 text-right">{c.inventory.toLocaleString()}</td>
                      <td className="py-1.5 pr-2 text-right">{c.price.toFixed(1)}</td>
                      <td className={`py-1.5 pr-2 text-right ${c.priceChangePct > 3 ? 'text-error' : ''}`}>
                        {c.priceChangePct >= 0 ? '+' : ''}{c.priceChangePct.toFixed(1)}%
                      </td>
                      <td className={`py-1.5 text-right ${c.shortagePct > 0 ? 'text-error' : 'text-on-surface-variant'}`}>
                        {c.shortagePct.toFixed(0)}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
            <h2 className="font-headline text-base font-semibold text-primary">Construction Queue (Materials, Labor &amp; Time)</h2>
            {ec.constructionQueue.length === 0 ? (
              <p className="text-xs text-on-surface-variant italic">No active construction projects. Commission one below.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {ec.constructionQueue.map((p) => (
                  <div key={p.id} className="bg-surface-container-low border border-outline-variant rounded p-3 text-xs flex flex-col gap-1.5">
                    <div className="flex justify-between font-semibold text-on-surface">
                      <span>{INFRASTRUCTURE_INFO[p.type].label} Tier {p.targetTier}</span>
                      <span className="font-mono text-primary">{p.progressPct}%</span>
                    </div>
                    <div className="h-2 rounded bg-surface-container-high overflow-hidden">
                      <div className="h-full bg-primary" style={{ width: `${Math.max(4, p.progressPct)}%` }} />
                    </div>
                    <div className="font-mono text-[11px] text-on-surface-variant">
                      T {p.consumedTimber}/{p.requiredTimber} · S {p.consumedStone}/{p.requiredStone} · Fe {p.consumedIron}/{p.requiredIron} · {p.paidSoFar}/{p.totalMoneyCost} {curCode}
                    </div>
                    {p.delayedReason && <div className="text-error text-[11px]">Delayed: {p.delayedReason}</div>}
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2 border-t border-outline-variant">
              {INFRA_KEYS.map((key) => {
                const info = INFRASTRUCTURE_INFO[key];
                const mat = INFRASTRUCTURE_MATERIALS[key];
                const dep = Math.round(mat.goldCost * 0.25);
                const activeProj = ec.constructionQueue.some((p) => p.type === key);
                const disabled =
                  kingdom.techLevel < info.minAge ||
                  (key === 'ports' && !hasCoast) ||
                  activeProj ||
                  kingdom.treasury < dep ||
                  kingdom.status === 'collapsed';
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleQueueBuild(key)}
                    className={`p-2 rounded border text-left text-[11px] transition-colors ${
                      disabled
                        ? 'bg-surface-container-low border-outline-variant text-on-surface-variant/50 cursor-not-allowed'
                        : 'bg-surface-container-high border-outline-variant hover:border-primary text-on-surface'
                    }`}
                  >
                    <div className="font-label font-semibold">{info.label} (T{kingdom.infrastructure[key]})</div>
                    <div className="font-mono text-[10px] text-secondary">{dep} {curCode} dep · {mat.timber}T/{mat.stone}S/{mat.iron}Fe</div>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 text-xs overflow-x-auto">
              <div className="flex justify-between mb-2">
                <h2 className="font-headline text-base font-semibold text-primary">International Trade</h2>
                <span className={`font-mono ${ec.trade.tradeBalance >= 0 ? 'text-on-success-container' : 'text-error'}`}>
                  Bal: {ec.trade.tradeBalance >= 0 ? '+' : ''}{ec.trade.tradeBalance.toLocaleString()}
                </span>
              </div>
              <table className="w-full text-left font-mono text-[11px] tabular-nums">
                <thead className="text-on-surface-variant border-b border-outline-variant">
                  <tr>
                    <th className="py-1 font-body">Partner</th>
                    <th className="py-1 text-right">Exports</th>
                    <th className="py-1 text-right">Imports</th>
                    <th className="py-1 text-right">Tariff</th>
                  </tr>
                </thead>
                <tbody>
                  {ec.trade.partnerFlows.map((pf) => (
                    <tr key={pf.partnerId} className="border-b border-outline-variant/40">
                      <td className="py-1 font-body text-on-surface">
                        {pf.partnerName} {pf.embargoed ? '(Embargo)' : pf.disrupted ? '(Disrupted)' : ''}
                      </td>
                      <td className="py-1 text-right">{pf.exports.toLocaleString()}</td>
                      <td className="py-1 text-right">{pf.imports.toLocaleString()}</td>
                      <td className="py-1 text-right">{pf.tariffRate}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="bg-surface-container border border-outline-variant rounded-lg p-4 text-xs flex flex-col gap-1.5">
              <h2 className="font-headline text-base font-semibold text-primary">Corruption, Black Market &amp; Ecology</h2>
              <div className="flex justify-between font-mono"><span>Black Market Share</span><span>{ec.corruption.blackMarketSharePct.toFixed(1)}%</span></div>
              <div className="flex justify-between font-mono"><span>Tax Evasion</span><span>{ec.corruption.taxEvasionPct.toFixed(1)}%</span></div>
              <div className="flex justify-between font-mono"><span>Smuggling Losses</span><span>{ec.corruption.smugglingLosses.toLocaleString()}</span></div>
              <div className="flex justify-between font-mono"><span>Anti-Corruption Effort</span><span>{ec.corruption.antiCorruptionEfforts}%</span></div>
              <div className="flex justify-between font-mono"><span>Soil Health</span><span>{ec.corruption.soilHealthPct.toFixed(1)}%</span></div>
              <div className="flex justify-between font-mono"><span>Forest Cover</span><span>{ec.corruption.forestCoverPct.toFixed(1)}%</span></div>
              <div className="flex justify-between font-mono"><span>Env. Degradation</span><span>{ec.corruption.environmentalDegradationPct}%</span></div>
            </section>
          </div>
        </div>
      )}

      {/* 6. LEDGER & AUDIT */}
      {subTab === 'ledger' && (
        <div className="flex flex-col gap-4">
          <section
            className={`rounded-lg border p-4 text-xs flex flex-col gap-2 ${
              ec.lastAudit.allInvariantsValid
                ? 'bg-success-container/20 border-primary/40'
                : 'bg-error-container/30 border-error/50'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-headline text-base font-semibold text-on-surface">
                Double-Entry Accounting Audit — Year {ec.lastAudit.year} A.F.
              </h2>
              <span className="font-mono font-semibold text-primary uppercase">
                {ec.lastAudit.allInvariantsValid ? 'PASS · ALL INVARIANTS VALID' : 'CHECK WARNINGS'}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 font-mono tabular-nums">
              <div className="bg-surface-container/70 rounded p-2">
                <div className="text-[10px] text-on-surface-variant font-body">Gov Δ</div>
                <div>{ec.lastAudit.govReconciliationDelta}</div>
              </div>
              <div className="bg-surface-container/70 rounded p-2">
                <div className="text-[10px] text-on-surface-variant font-body">Business Δ</div>
                <div>{ec.lastAudit.businessProfitDelta}</div>
              </div>
              <div className="bg-surface-container/70 rounded p-2">
                <div className="text-[10px] text-on-surface-variant font-body">Household Δ</div>
                <div>{ec.lastAudit.householdBalanceDelta}</div>
              </div>
              <div className="bg-surface-container/70 rounded p-2">
                <div className="text-[10px] text-on-surface-variant font-body">Loan Δ</div>
                <div>{ec.lastAudit.loanAssetLiabilityDelta}</div>
              </div>
              <div className="bg-surface-container/70 rounded p-2">
                <div className="text-[10px] text-on-surface-variant font-body">Neg. Inv.</div>
                <div>{ec.lastAudit.negativeInventoryCount}</div>
              </div>
              <div className="bg-surface-container/70 rounded p-2">
                <div className="text-[10px] text-on-surface-variant font-body">Non-Finite</div>
                <div>{ec.lastAudit.hasNonFiniteValue ? 'YES' : 'NO'}</div>
              </div>
            </div>
            {ec.lastAudit.warnings.length > 0 && (
              <ul className="list-disc list-inside text-error">
                {ec.lastAudit.warnings.map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            )}
          </section>

          <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-headline text-base font-semibold text-primary">Transaction Ledger (Bounded Recent 60)</h2>
              <select
                aria-label="Filter transactions"
                value={ledgerFilter}
                onChange={(e) => setLedgerFilter(e.target.value as TransactionType | 'all')}
                className="bg-surface-container-high border border-outline-variant rounded px-2.5 py-1 text-xs text-on-surface"
              >
                <option value="all">All Types</option>
                {ledgerTypes.map((t) => (
                  <option key={t} value={t}>{fmtStage(t)}</option>
                ))}
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono tabular-nums min-w-[680px]">
                <thead className="text-on-surface-variant border-b border-outline-variant">
                  <tr>
                    <th className="py-1.5 pr-2">Yr</th>
                    <th className="py-1.5 pr-2 font-body">Type</th>
                    <th className="py-1.5 pr-2 font-body">Payer → Receiver</th>
                    <th className="py-1.5 pr-2 text-right">Amount</th>
                    <th className="py-1.5 font-body">Explanation</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredLedger.map((tx) => (
                    <tr key={tx.id} className="border-b border-outline-variant/30">
                      <td className="py-1.5 pr-2 text-secondary">{tx.year}</td>
                      <td className="py-1.5 pr-2 font-body text-on-surface">{fmtStage(tx.type)}</td>
                      <td className="py-1.5 pr-2 font-body text-on-surface-variant">{tx.payer} → {tx.receiver}</td>
                      <td className="py-1.5 pr-2 text-right text-primary">{tx.amount.toLocaleString()} {tx.currency}</td>
                      <td className="py-1.5 font-body text-on-surface-variant">{tx.explanation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="text-[11px] font-mono text-on-surface-variant pt-2 border-t border-outline-variant flex flex-wrap gap-4 tabular-nums">
              <span>Archived Tx: {ec.archivedTotals.transactionsCount}</span>
              <span>Taxes: {ec.archivedTotals.totalTaxCollected.toLocaleString()}</span>
              <span>Wages: {ec.archivedTotals.totalWagesPaid.toLocaleString()}</span>
              <span>Exports: {ec.archivedTotals.totalExports.toLocaleString()}</span>
              <span>Debt Issued: {ec.archivedTotals.totalDebtIssued.toLocaleString()}</span>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
