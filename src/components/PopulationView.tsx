import React, { useMemo, useState } from 'react';
import { applyDemographicPolicy, COHORT_ORDER, ensureDemographics } from '../engine/demographics';
import { DemographicPolicyFocus, WorldState } from '../engine/types';

interface PopulationViewProps {
  world: WorldState;
  selectedKingdomId: string;
  onSelectKingdom: (id: string) => void;
  onUpdateWorld: (next: WorldState) => void;
}

type DemoSubTab = 'overview' | 'health' | 'migration' | 'policy';

const SUB_TABS: Array<{ id: DemoSubTab; label: string; icon: string }> = [
  { id: 'overview', label: 'Overview', icon: 'groups' },
  { id: 'health', label: 'Health & Living', icon: 'health_and_safety' },
  { id: 'migration', label: 'Migration & War', icon: 'connecting_airports' },
  { id: 'policy', label: 'Policies', icon: 'policy' },
];

const POLICY_OPTIONS: Array<{
  focus: DemographicPolicyFocus;
  title: string;
  cost: string;
  desc: string;
  icon: string;
}> = [
  { focus: 'healthcare', title: 'Expand Healthcare', cost: '240g', desc: 'Public clinics, maternal care & lower infant mortality', icon: 'medical_services' },
  { focus: 'sanitation', title: 'Water & Sanitation', cost: '220g', desc: 'Aqueducts, clean water access & epidemic containment', icon: 'water_drop' },
  { focus: 'housing', title: 'Civic Housing Build', cost: '260g', desc: 'Expands housing stock to ease overcrowding & rents', icon: 'home' },
  { focus: 'family_support', title: 'Family Support', cost: '180g', desc: 'Child stipends & nutrition support countering low fertility', icon: 'family_restroom' },
  { focus: 'education', title: 'Public Schooling', cost: '200g', desc: 'Youth literacy & skilled labour growth', icon: 'school' },
  { focus: 'employment', title: 'Youth Employment', cost: '210g', desc: 'Civic works targeting youth joblessness & unrest', icon: 'work' },
  { focus: 'immigration_open', title: 'Open Borders', cost: 'Free', desc: 'Attracts skilled settlers; raises housing demand', icon: 'login' },
  { focus: 'immigration_restrict', title: 'Restrict Borders', cost: 'Free', desc: 'Slows migrant inflows & eases service pressure', icon: 'shield' },
  { focus: 'refugee_aid', title: 'Refugee Aid', cost: '160g', desc: 'Emergency shelters easing inflow strain & tension', icon: 'volunteer_activism' },
];

const SparkChart: React.FC<{
  title: string;
  series: Array<{ label: string; color: string; values: number[]; suffix?: string }>;
  independentScale?: boolean;
}> = ({ title, series, independentScale = false }) => {
  const allVals = series.flatMap((s) => s.values).filter((v) => Number.isFinite(v));
  const sharedMin = allVals.length > 0 ? Math.min(...allVals) : 0;
  const sharedMax = allVals.length > 0 ? Math.max(...allVals) : 100;
  const sharedSpan = Math.max(0.01, sharedMax - sharedMin);
  const w = 360;
  const h = 110;
  const pad = 12;

  return (
    <div className="bg-surface-container-low border border-outline-variant rounded-lg p-3.5 flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-label text-[11px] uppercase tracking-wider text-on-surface-variant">{title}</span>
        <div className="flex flex-wrap gap-3 text-[11px] font-mono tabular-nums">
          {series.map((s) => {
            const latest = s.values[s.values.length - 1] ?? 0;
            return (
              <span key={s.label} className="inline-flex items-center gap-1 text-on-surface">
                <span className="w-2 h-2 rounded-full inline-block" style={{ backgroundColor: s.color }} />
                <span className="text-on-surface-variant">{s.label}:</span>
                <span>
                  {latest.toLocaleString()}
                  {s.suffix ?? ''}
                </span>
              </span>
            );
          })}
        </div>
      </div>

      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-28 overflow-visible" aria-label={title}>
        <line x1={pad} y1={pad} x2={w - pad} y2={pad} stroke="currentColor" className="text-outline-variant/40" strokeDasharray="3 3" />
        <line x1={pad} y1={h / 2} x2={w - pad} y2={h / 2} stroke="currentColor" className="text-outline-variant/30" strokeDasharray="3 3" />
        <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} stroke="currentColor" className="text-outline-variant/40" />
        {series.map((s, sIdx) => {
          if (s.values.length === 0) return null;
          const finite = s.values.filter((v) => Number.isFinite(v));
          const localMin = finite.length > 0 ? Math.min(...finite) : 0;
          const localMax = finite.length > 0 ? Math.max(...finite) : 100;
          const localSpan = localMax - localMin;
          const useFlatOffset = independentScale && localSpan < 0.001;
          const minVal = independentScale ? localMin : sharedMin;
          const span = independentScale ? Math.max(0.01, localSpan) : sharedSpan;
          const pts = s.values.map((v, idx) => {
            const x = s.values.length === 1 ? w / 2 : pad + (idx / (s.values.length - 1)) * (w - pad * 2);
            const norm = useFlatOffset ? 0.35 + (sIdx % 2) * 0.3 : (v - minVal) / span;
            const y = h - pad - norm * (h - pad * 2);
            return `${x.toFixed(1)},${y.toFixed(1)}`;
          });
          return pts.length === 1 ? (
            <circle key={s.label} cx={pts[0].split(',')[0]} cy={pts[0].split(',')[1]} r={3.5} fill={s.color} />
          ) : (
            <polyline key={s.label} fill="none" stroke={s.color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" points={pts.join(' ')} />
          );
        })}
      </svg>

      {independentScale ? (
        <div className="flex flex-wrap justify-between gap-2 text-[10px] font-mono text-on-surface-variant tabular-nums">
          {series.map((s) => {
            const finite = s.values.filter((v) => Number.isFinite(v));
            const lo = finite.length > 0 ? Math.min(...finite) : 0;
            const hi = finite.length > 0 ? Math.max(...finite) : 0;
            return (
              <span key={s.label} className="inline-flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full inline-block" style={{ backgroundColor: s.color }} />
                {s.label}: {lo.toLocaleString()}–{hi.toLocaleString()}
                {s.suffix ?? ''}
              </span>
            );
          })}
        </div>
      ) : (
        <div className="flex justify-between text-[10px] font-mono text-on-surface-variant tabular-nums">
          <span>Min: {sharedMin.toLocaleString()}</span>
          <span>Max: {sharedMax.toLocaleString()}</span>
        </div>
      )}
    </div>
  );
};

const MeterBar: React.FC<{ label: string; value: number; unit?: string; tone?: 'gold' | 'green' | 'amber' | 'red' }> = ({
  label,
  value,
  unit = '%',
  tone = 'gold',
}) => {
  const pct = Math.max(0, Math.min(100, value));
  const barColor =
    tone === 'green' ? 'bg-on-success-container' : tone === 'amber' ? 'bg-amber-500' : tone === 'red' ? 'bg-error' : 'bg-primary';
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between text-xs">
        <span className="text-on-surface-variant">{label}</span>
        <span className="font-mono text-on-surface tabular-nums">
          {value}
          {unit}
        </span>
      </div>
      <div className="h-2 bg-surface-container-highest rounded overflow-hidden">
        <div className={`h-full ${barColor} transition-all`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
};

export const PopulationView: React.FC<PopulationViewProps> = ({
  world,
  selectedKingdomId,
  onSelectKingdom,
  onUpdateWorld,
}) => {
  const [subTab, setSubTab] = useState<DemoSubTab>('overview');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const kingdom = useMemo(
    () =>
      world.kingdoms.find((k) => k.id === selectedKingdomId) ??
      world.kingdoms.find((k) => k.status !== 'collapsed') ??
      world.kingdoms[0],
    [world.kingdoms, selectedKingdomId]
  );

  const owned = useMemo(
    () => (kingdom ? world.territories.filter((t) => t.ownerId === kingdom.id) : []),
    [world.territories, kingdom]
  );

  const demo = useMemo(() => {
    if (!kingdom) return null;
    if (kingdom.demographics) return kingdom.demographics;
    const copy = structuredClone(kingdom);
    return ensureDemographics(copy, owned, world.year);
  }, [kingdom, owned, world.year]);

  if (!kingdom || !demo) {
    return <div className="p-6 text-sm text-on-surface-variant">No realm data available.</div>;
  }

  const hist = demo.history ?? [];
  const handlePolicy = (focus: DemographicPolicyFocus) => {
    const next = structuredClone(world);
    const k = next.kingdoms.find((item) => item.id === kingdom.id);
    if (!k) return;
    const res = applyDemographicPolicy(next, k, focus, (w, ev) => {
      w.chronicle.unshift({ ...ev, id: `evt_${w.year}_${w.tickCount}_${w.chronicle.length + 1}` });
      if (w.chronicle.length > 300) w.chronicle.length = 300;
    });
    setFeedback({ ok: res.ok, text: res.note });
    if (res.ok) onUpdateWorld(next);
  };

  const maxCohortCount = Math.max(1, ...COHORT_ORDER.map((id) => demo.cohorts[id].count));
  const worldPop = world.kingdoms.filter((k) => k.status !== 'collapsed').reduce((s, k) => s + k.population, 0);
  const demoChronicle = world.chronicle
    .filter((c) => c.type === 'demographics' && c.kingdomIds.includes(kingdom.id))
    .slice(0, 6);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-4">
      {/* Header & Realm Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            Population &amp; Demographics
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant leading-snug">
            {kingdom.name} · {kingdom.urbanization.toFixed(1)}% Urban · {demo.policies.immigrationPolicy.toUpperCase()} Borders ·{' '}
            {((kingdom.population / Math.max(1, worldPop)) * 100).toFixed(1)}% of World
          </p>
        </div>

        <label className="flex items-center gap-2 text-xs text-on-surface-variant shrink-0">
          <span>Realm:</span>
          <select
            aria-label="Select realm for demographics"
            value={kingdom.id}
            onChange={(e) => {
              onSelectKingdom(e.target.value);
              setFeedback(null);
            }}
            className="bg-surface-container-high border border-outline-variant rounded px-2.5 py-1.5 text-xs text-on-surface"
          >
            {world.kingdoms.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
                {k.status === 'collapsed' ? ' (Collapsed)' : ''}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* Diagnostic Banner */}
      <div className="bg-surface-container border border-outline-variant rounded-lg px-3.5 py-2.5 flex items-center gap-2.5 text-xs">
        <span className="material-symbols-outlined text-primary text-base shrink-0" aria-hidden="true">
          analytics
        </span>
        <span className="font-body text-on-surface-variant">
          <span className="font-semibold text-on-surface">Current Driver:</span> {demo.diagnosticSummary}
        </span>
      </div>

      {/* Sub-Tabs */}
      <div className="grid grid-cols-2 sm:flex sm:items-center gap-1.5 border-b border-outline-variant pb-1">
        {SUB_TABS.map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center justify-center sm:justify-start gap-1.5 px-3 py-2 rounded sm:rounded-b-none sm:rounded-t font-label text-xs font-semibold whitespace-nowrap transition-colors ${
                active
                  ? 'bg-primary-container text-on-primary-container border border-primary/50 sm:border-b-0'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container border border-outline-variant/60 sm:border-transparent'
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

      {subTab === 'overview' && (
        <div className="flex flex-col gap-4">
          {/* Primary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              { label: 'Total Pop', val: kingdom.population.toLocaleString(), sub: `Net ${demo.migration.netMigration >= 0 ? '+' : ''}${demo.migration.netMigration.toLocaleString()} mig` },
              { label: 'Annual Growth', val: `${kingdom.lastPopGrowthPct >= 0 ? '+' : ''}${kingdom.lastPopGrowthPct.toFixed(2)}%`, sub: `Natural: ${demo.naturalIncreaseThisYear >= 0 ? '+' : ''}${demo.naturalIncreaseThisYear.toLocaleString()}` },
              { label: 'Birth / Death', val: `${demo.birthRatePer1000} / ${demo.deathRatePer1000}`, sub: `per 1,000 (${demo.birthsThisYear.toLocaleString()} b)` },
              { label: 'Fertility (TFR)', val: `${demo.totalFertilityRate.toFixed(2)}`, sub: `Households: ${demo.estimatedHouseholds.toLocaleString()}` },
              { label: 'Life Expectancy', val: `${demo.lifeExpectancyYears.toFixed(1)}y`, sub: `Infant Mort: ${demo.infantMortalityPer1000}‰` },
              { label: 'Dependency Ratio', val: `${demo.dependencyRatioPct.toFixed(1)}%`, sub: `Elderly: ${demo.elderlySharePct.toFixed(1)}%` },
            ].map((card) => (
              <div key={card.label} className="bg-surface-container border border-outline-variant rounded-lg p-3">
                <div className="text-[11px] uppercase tracking-wider text-on-surface-variant font-label">{card.label}</div>
                <div className="font-mono text-lg font-semibold text-on-surface tabular-nums mt-0.5">{card.val}</div>
                <div className="text-[11px] text-on-surface-variant font-mono tabular-nums mt-0.5 truncate">{card.sub}</div>
              </div>
            ))}
          </div>

          {/* Trend Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SparkChart
              title="Population & Life Expectancy Trajectory"
              independentScale
              series={[
                { label: 'Pop (K)', color: '#C6A45A', values: hist.map((p) => Math.round(p.totalPop / 1000)), suffix: 'K' },
                { label: 'Life Exp', color: '#5FA886', values: hist.map((p) => p.lifeExpectancy), suffix: 'y' },
              ]}
            />
            <SparkChart
              title="Birth Rate, Death Rate & Urbanisation"
              series={[
                { label: 'Births‰', color: '#C6A45A', values: hist.map((p) => p.birthRate) },
                { label: 'Deaths‰', color: '#B8322E', values: hist.map((p) => p.deathRate) },
                { label: 'Urban%', color: '#8294A7', values: hist.map((p) => p.urbanizationPct) },
              ]}
            />
          </div>

          {/* Age Pyramid & Structure */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-headline text-lg text-primary">Age Cohort Distribution</h2>
                <span className="text-xs font-mono text-on-surface-variant tabular-nums">
                  {demo.lastAudit.valid ? 'Reconciled' : `Δ ${demo.lastAudit.cohortDelta}`}
                </span>
              </div>
              <div className="flex flex-col gap-2.5">
                {COHORT_ORDER.map((id) => {
                  const c = demo.cohorts[id];
                  const widthPct = (c.count / maxCohortCount) * 100;
                  return (
                    <div key={id} className="flex items-center gap-2.5 text-xs">
                      <div className="w-28 shrink-0">
                        <div className="text-on-surface font-medium">{c.label}</div>
                        <div className="text-[11px] text-on-surface-variant font-mono">{c.ageRange} yrs</div>
                      </div>
                      <div className="flex-1 h-4 bg-surface-container-highest rounded overflow-hidden">
                        <div className="h-full bg-primary/85 rounded-r transition-all" style={{ width: `${widthPct}%` }} />
                      </div>
                      <div className="w-28 shrink-0 text-right font-mono tabular-nums">
                        <span className="text-on-surface">{c.count.toLocaleString()}</span>{' '}
                        <span className="text-on-surface-variant">({c.sharePct}%)</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
              <h2 className="font-headline text-lg text-primary">Society &amp; Workforce</h2>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                  <div className="text-on-surface-variant">Working Age (15–64)</div>
                  <div className="font-mono text-sm font-semibold text-on-surface tabular-nums mt-0.5">
                    {demo.workingAgePop.toLocaleString()}
                  </div>
                </div>
                <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                  <div className="text-on-surface-variant">Labour Force</div>
                  <div className="font-mono text-sm font-semibold text-on-surface tabular-nums mt-0.5">
                    {demo.laborForceCount.toLocaleString()} ({demo.laborForceParticipationPct}%)
                  </div>
                </div>
                <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                  <div className="text-on-surface-variant">Urban Population</div>
                  <div className="font-mono text-sm font-semibold text-on-surface tabular-nums mt-0.5">
                    {demo.urbanPopulation.toLocaleString()}
                  </div>
                </div>
                <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                  <div className="text-on-surface-variant">Rural Population</div>
                  <div className="font-mono text-sm font-semibold text-on-surface tabular-nums mt-0.5">
                    {demo.ruralPopulation.toLocaleString()}
                  </div>
                </div>
              </div>
              <MeterBar label="Youth Share (0–24)" value={demo.youthSharePct} tone="gold" />
              <MeterBar label="Elderly Pension Pressure" value={demo.pensionPressureIndex} tone={demo.pensionPressureIndex >= 55 ? 'red' : 'amber'} />
              <MeterBar label="Youth Unemployment Risk" value={demo.youthUnemploymentRisk} tone={demo.youthUnemploymentRisk >= 45 ? 'red' : 'gold'} />
            </div>
          </div>
        </div>
      )}

      {subTab === 'health' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
            <h2 className="font-headline text-lg text-primary">Public Health &amp; Survival</h2>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                <div className="text-on-surface-variant">Life Expectancy</div>
                <div className="font-mono text-base font-semibold text-on-surface tabular-nums">{demo.lifeExpectancyYears} yrs</div>
              </div>
              <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                <div className="text-on-surface-variant">Infant Mortality</div>
                <div className="font-mono text-base font-semibold text-on-surface tabular-nums">{demo.infantMortalityPer1000} / 1,000</div>
              </div>
              <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                <div className="text-on-surface-variant">Maternal Mortality</div>
                <div className="font-mono text-base font-semibold text-on-surface tabular-nums">{demo.maternalMortalityPer100k} / 100k</div>
              </div>
              <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                <div className="text-on-surface-variant">Medical Stage</div>
                <div className="font-mono text-sm font-semibold text-primary capitalize">
                  {(kingdom.health?.medicalStage ?? 'traditional_medicine').replace(/_/g, ' ')}
                </div>
              </div>
            </div>
            <MeterBar label="Nutrition & Food Security" value={demo.nutritionIndex} tone={demo.nutritionIndex >= 60 ? 'green' : 'red'} />
            <MeterBar label="Clean Water & Sanitation" value={demo.waterSanitationAccess} tone={demo.waterSanitationAccess >= 55 ? 'green' : 'amber'} />
            <MeterBar label="Healthcare Access" value={demo.healthcareAccess} tone={demo.healthcareAccess >= 55 ? 'green' : 'amber'} />
          </div>

          <div className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
            <h2 className="font-headline text-lg text-primary">Infrastructure &amp; Service Demand</h2>
            <MeterBar label="Housing Pressure" value={demo.housingPressureIndex} tone={demo.housingPressureIndex >= 50 ? 'red' : 'gold'} />
            <MeterBar label="Education Demand" value={demo.educationDemandIndex} tone="gold" />
            <MeterBar label="Healthcare Demand" value={demo.healthcareDemandIndex} tone={demo.healthcareDemandIndex >= 65 ? 'amber' : 'gold'} />
            <MeterBar label="Service Overload" value={demo.serviceOverloadPct} tone={demo.serviceOverloadPct >= 30 ? 'red' : 'green'} />

            <div className="mt-1 pt-3 border-t border-outline-variant">
              <div className="text-xs font-label uppercase tracking-wider text-on-surface-variant mb-2">Active Outbreaks</div>
              {(kingdom.health?.activeOutbreaks?.length ?? 0) === 0 ? (
                <p className="text-xs text-on-surface-variant">No active epidemics recorded.</p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {kingdom.health!.activeOutbreaks.map((ob) => (
                    <div key={ob.id} className="bg-surface-container-low border border-error/40 rounded px-3 py-2 flex items-center justify-between text-xs">
                      <span className="text-on-surface font-medium">{ob.name} ({ob.scale})</span>
                      <span className="font-mono text-error tabular-nums">{ob.prevalencePct}% prev · {ob.mortalityRiskPct}% risk</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'migration' && (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { label: 'Net Migration (Yr)', val: `${demo.migration.netMigration >= 0 ? '+' : ''}${demo.migration.netMigration.toLocaleString()}` },
              { label: 'Voluntary In / Out', val: `${demo.migration.voluntaryIn.toLocaleString()} / ${demo.migration.voluntaryOut.toLocaleString()}` },
              { label: 'Refugees In / Out', val: `${demo.migration.refugeesIn.toLocaleString()} / ${demo.migration.refugeesOut.toLocaleString()}` },
              { label: 'Internal / Displaced', val: `${demo.migration.internalMoved.toLocaleString()} / ${demo.displacedPopulation.toLocaleString()}` },
            ].map((item) => (
              <div key={item.label} className="bg-surface-container border border-outline-variant rounded-lg p-3">
                <div className="text-[11px] uppercase tracking-wider text-on-surface-variant font-label">{item.label}</div>
                <div className="font-mono text-base font-semibold text-on-surface tabular-nums mt-0.5">{item.val}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
              <h2 className="font-headline text-lg text-primary">War Scars &amp; Displacement</h2>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                  <div className="text-on-surface-variant">War Casualties (Yr)</div>
                  <div className="font-mono text-sm font-semibold text-on-surface tabular-nums">{demo.warCasualtiesThisYear.toLocaleString()}</div>
                </div>
                <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                  <div className="text-on-surface-variant">Civilian Siege Deaths</div>
                  <div className="font-mono text-sm font-semibold text-on-surface tabular-nums">{demo.civilianWarDeathsThisYear.toLocaleString()}</div>
                </div>
                <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                  <div className="text-on-surface-variant">Cumulative War Deaths</div>
                  <div className="font-mono text-sm font-semibold text-on-surface tabular-nums">{demo.cumulativeWarDeaths.toLocaleString()}</div>
                </div>
                <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                  <div className="text-on-surface-variant">Hosted Refugees</div>
                  <div className="font-mono text-sm font-semibold text-on-surface tabular-nums">{demo.refugeePopulation.toLocaleString()}</div>
                </div>
              </div>
              <MeterBar label="Missing-Generation Scar" value={Math.min(100, demo.missingGenerationDrag * 3)} unit="" tone={demo.missingGenerationDrag >= 8 ? 'red' : 'amber'} />
              <MeterBar label="Migration Inflow Pressure" value={demo.recentInflowPressure} tone={demo.recentInflowPressure >= 35 ? 'amber' : 'green'} />
              <MeterBar label="Migration Political Tension" value={demo.migrationTensionPct} tone={demo.migrationTensionPct >= 45 ? 'red' : 'gold'} />
            </div>

            <div className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-2.5">
              <h2 className="font-headline text-lg text-primary">Recent Migration &amp; Chronicles</h2>
              {demo.migrationHistory.length === 0 && demoChronicle.length === 0 ? (
                <p className="text-xs text-on-surface-variant">No major migration waves or demographic crises recorded yet.</p>
              ) : (
                <div className="flex flex-col gap-2 max-h-64 overflow-y-auto pr-1">
                  {demo.migrationHistory.slice(0, 8).map((m, idx) => (
                    <div key={`${m.year}_${idx}`} className="bg-surface-container-low border border-outline-variant rounded px-3 py-2 text-xs flex justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-on-surface font-medium truncate">
                          {m.direction === 'in' ? 'Inflow' : 'Outflow'} · {m.kind} ({m.counterpartName})
                        </div>
                        <div className="text-on-surface-variant truncate">{m.reason}</div>
                      </div>
                      <div className="font-mono text-primary tabular-nums shrink-0 text-right">
                        <div>{m.direction === 'in' ? '+' : '-'}{m.count.toLocaleString()}</div>
                        <div className="text-[10px] text-on-surface-variant">{m.year} A.F.</div>
                      </div>
                    </div>
                  ))}
                  {demoChronicle.map((ev) => (
                    <div key={ev.id} className="bg-surface-container-low border border-primary/30 rounded px-3 py-2 text-xs">
                      <div className="flex justify-between gap-2">
                        <span className="font-medium text-primary truncate">{ev.title}</span>
                        <span className="font-mono text-on-surface-variant shrink-0">{ev.year}</span>
                      </div>
                      <p className="text-on-surface-variant mt-0.5">{ev.consequence}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'policy' && (
        <div className="flex flex-col gap-3">
          <div className="bg-surface-container border border-outline-variant rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-on-surface-variant">
              Treasury: <strong className="font-mono text-primary">{kingdom.treasury.toLocaleString()} g</strong> · Immigration:{' '}
              <strong className="text-on-surface uppercase">{demo.policies.immigrationPolicy}</strong> · Family Support:{' '}
              <strong className="font-mono text-on-surface">{demo.policies.familySupportLevel}</strong>
            </span>
            {feedback && (
              <span className={`font-medium ${feedback.ok ? 'text-on-success-container' : 'text-error'}`}>{feedback.text}</span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {POLICY_OPTIONS.map((p) => (
              <button
                key={p.focus}
                type="button"
                disabled={kingdom.status === 'collapsed'}
                onClick={() => handlePolicy(p.focus)}
                className="text-left bg-surface-container hover:bg-surface-container-high border border-outline-variant hover:border-primary/60 rounded-lg p-3.5 transition-colors flex flex-col gap-1.5 disabled:opacity-40"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-on-surface">
                    <span className="material-symbols-outlined text-primary text-base" aria-hidden="true">
                      {p.icon}
                    </span>
                    {p.title}
                  </span>
                  <span className="font-mono text-xs text-primary">{p.cost}</span>
                </div>
                <p className="text-xs text-on-surface-variant">{p.desc}</p>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
