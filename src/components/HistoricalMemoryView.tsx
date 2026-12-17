import React, { useMemo, useState } from 'react';
import {
  ensureKingdomMemory,
  interpretMemoryForPersonality,
} from '../engine/memory';
import {
  DiplomaticMemoryEntry,
  HistoricalMemoryRecord,
  MemoryLayer,
  MemoryTone,
  WorldState,
} from '../engine/types';
import { KingdomCrestSvg } from './HeraldrySvg';

interface HistoricalMemoryViewProps {
  world: WorldState;
  selectedKingdomId: string | null;
  onSelectKingdom: (id: string) => void;
}

const LAYER_FILTERS: Array<{ id: 'all' | MemoryLayer; label: string }> = [
  { id: 'all', label: 'All Layers' },
  { id: 'national', label: 'National' },
  { id: 'diplomatic', label: 'Diplomatic' },
  { id: 'dynastic', label: 'Dynastic' },
  { id: 'cultural', label: 'Cultural' },
];

export const HistoricalMemoryView: React.FC<HistoricalMemoryViewProps> = ({
  world,
  selectedKingdomId,
  onSelectKingdom,
}) => {
  const [layerFilter, setLayerFilter] = useState<'all' | MemoryLayer>('all');
  const [counterpartFilter, setCounterpartFilter] = useState<string>('all');
  const [expandedSnapshots, setExpandedSnapshots] = useState<Record<string, boolean>>({});

  const kingdom =
    world.kingdoms.find((k) => k.id === selectedKingdomId) ??
    world.kingdoms.find((k) => k.status !== 'collapsed') ??
    world.kingdoms[0];

  const memoryState = useMemo(() => {
    if (!kingdom) return null;
    // Clone shallowly or safely read via ensureKingdomMemory without mutating React props directly
    if (kingdom.memory) return kingdom.memory;
    const draft = structuredClone(kingdom);
    return ensureKingdomMemory(draft, world.year);
  }, [kingdom, world.year]);

  const lens = useMemo(
    () => (kingdom ? interpretMemoryForPersonality(kingdom) : null),
    [kingdom]
  );

  const diplomaticEntries = useMemo(() => {
    if (!memoryState) return [] as DiplomaticMemoryEntry[];
    return Object.values(memoryState.diplomaticMemory).sort(
      (a, b) =>
        b.resentment + b.rivalry + b.warsFought * 12 - (a.resentment + a.rivalry + a.warsFought * 12) ||
        b.trust - a.trust
    );
  }, [memoryState]);

  const filteredMemories = useMemo(() => {
    if (!memoryState) return [] as HistoricalMemoryRecord[];
    return [...memoryState.memories]
      .filter((m) => {
        if (layerFilter !== 'all' && m.layer !== layerFilter) return false;
        if (counterpartFilter !== 'all' && m.counterpartKingdomId !== counterpartFilter) return false;
        return true;
      })
      .sort((a, b) => b.importance - a.importance || b.year - a.year);
  }, [memoryState, layerFilter, counterpartFilter]);

  if (!kingdom || !memoryState || !lens) {
    return (
      <div className="p-6 text-center text-on-surface-variant">
        No kingdoms recorded in this world yet.
      </div>
    );
  }

  const toneColor = (tone: MemoryTone): string => {
    switch (tone) {
      case 'betrayal':
      case 'grief':
        return 'text-error';
      case 'pride':
      case 'reconciliation':
        return 'text-primary';
      case 'fear':
        return 'text-secondary';
      default:
        return 'text-on-surface';
    }
  };

  const trendLabelColor = (trend: DiplomaticMemoryEntry['trend']): string => {
    switch (trend) {
      case 'improving':
        return 'text-on-success-container';
      case 'deteriorating':
      case 'volatile':
        return 'text-error';
      default:
        return 'text-on-surface-variant';
    }
  };

  const toggleSnapshots = (targetId: string) => {
    setExpandedSnapshots((prev) => ({ ...prev, [targetId]: !prev[targetId] }));
  };

  const activeCount = world.kingdoms.filter((k) => k.status !== 'collapsed').length;
  const collapsedCount = world.kingdoms.length - activeCount;

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5">
      {/* Page Header & Kingdom Picker (supports Active & Collapsed Realms) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            Historical Memory Archives
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            Inspect national milestones, bilateral grievances and debts, dynastic interpretation, and preserved cultural memory ({activeCount} active · {collapsedCount} fallen).
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label htmlFor="memory-kingdom-select" className="font-label text-xs text-on-surface-variant">
            Realm Archive:
          </label>
          <select
            id="memory-kingdom-select"
            value={kingdom.id}
            onChange={(e) => {
              onSelectKingdom(e.target.value);
              setCounterpartFilter('all');
            }}
            className="bg-surface-container-high border border-outline-variant rounded px-3 py-1.5 text-sm text-on-surface max-w-[240px]"
          >
            {world.kingdoms.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name} {k.status === 'collapsed' ? '(Fallen)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Realm Identity + Ruler Interpretive Lens + Cultural Memory Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Sovereign Lens & Dynastic Continuity */}
        <section className="lg:col-span-5 bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <KingdomCrestSvg
              emblem={kingdom.emblem}
              color={kingdom.color}
              secondaryColor={kingdom.secondaryColor}
              className="w-12 h-12 shrink-0"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-2">
                <h2 className="font-headline text-xl font-semibold text-on-surface truncate">
                  {kingdom.name}
                </h2>
                <span className="font-label text-xs uppercase tracking-wider text-secondary">
                  {kingdom.status === 'collapsed' ? 'Collapsed Realm · Identity Preserved' : kingdom.government}
                </span>
              </div>
              <p className="text-xs text-on-surface-variant mt-0.5">
                {kingdom.ruler.title} {kingdom.ruler.name} · {kingdom.ruler.personality} temperament ·{' '}
                <span className="font-mono tabular-nums text-on-surface">
                  {memoryState.dynasticSuccessionCount}
                </span>{' '}
                {memoryState.dynasticSuccessionCount === 1 ? 'succession' : 'successions'}
              </p>
            </div>
          </div>

          <div className="bg-surface-container-low border border-outline-variant rounded p-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-label uppercase tracking-wider text-primary">
                Ruler Interpretive Lens
              </span>
              <span className="font-label font-semibold text-secondary">{lens.stanceLabel}</span>
            </div>
            <p className="text-xs text-on-surface leading-relaxed">{lens.summary}</p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs font-mono tabular-nums text-on-surface-variant">
              <span>Vengeance {Math.round(lens.vengefulness * 100)}%</span>
              <span>Forgiveness {Math.round(lens.forgiveness * 100)}%</span>
              <span>Caution {Math.round(lens.caution * 100)}%</span>
            </div>
          </div>

          {memoryState.cultural.collapsedIdentityPreserved && (
            <div className="bg-error-container/30 border border-error/40 rounded p-3 text-xs text-on-surface">
              <span className="font-label uppercase tracking-wider text-error block mb-0.5">
                Preserved Post-Collapse Identity ({memoryState.cultural.collapsedYear} A.F.)
              </span>
              <p className="text-on-surface-variant">
                {memoryState.cultural.finalDispositionNote ??
                  'Although its crown fell, the realm’s cultural memories and grievances endure.'}
              </p>
            </div>
          )}
        </section>

        {/* Cultural Memory & Inheritance */}
        <section className="lg:col-span-7 bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-lg font-semibold text-primary">
              Cultural Memory &amp; Collective Ethos
            </h2>
            <span className="font-mono text-xs text-on-surface-variant tabular-nums">
              {memoryState.memories.length} Stored Memories
            </span>
          </div>

          {/* Pride / Trauma / Resentment Gauges */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              {
                label: 'Cultural Pride',
                val: Math.round(memoryState.cultural.pride),
                bar: 'bg-primary',
              },
              {
                label: 'Collective Trauma',
                val: Math.round(memoryState.cultural.trauma),
                bar: 'bg-error',
              },
              {
                label: 'National Resentment',
                val: Math.round(memoryState.cultural.nationalResentment),
                bar: 'bg-secondary',
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="bg-surface-container-low border border-outline-variant rounded p-2.5 flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-label text-on-surface-variant">{stat.label}</span>
                  <span className="font-mono font-semibold text-on-surface tabular-nums">
                    {stat.val}/100
                  </span>
                </div>
                <div className="h-1.5 bg-surface-container-highest rounded overflow-hidden">
                  <div className={`h-full ${stat.bar}`} style={{ width: `${stat.val}%` }} />
                </div>
              </div>
            ))}
          </div>

          {/* Traditions, Sacred Grievances & Cultural Inheritance */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="bg-surface-container-low border border-outline-variant rounded p-3 flex flex-col gap-1.5">
              <span className="font-label uppercase tracking-wider text-secondary">
                National Traditions
              </span>
              {memoryState.cultural.traditions.length === 0 ? (
                <p className="text-on-surface-variant">No civic traditions codified yet.</p>
              ) : (
                <ul className="flex flex-col gap-1 text-on-surface">
                  {memoryState.cultural.traditions.map((tr) => (
                    <li key={tr} className="leading-snug">
                      · {tr}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-surface-container-low border border-outline-variant rounded p-3 flex flex-col gap-1.5">
              <span className="font-label uppercase tracking-wider text-error">
                Sacred Grievances &amp; Heritage
              </span>
              {memoryState.cultural.sacredGrievances.length === 0 &&
              memoryState.cultural.inheritedFromKingdoms.length === 0 ? (
                <p className="text-on-surface-variant">No deep historical scars recorded.</p>
              ) : (
                <ul className="flex flex-col gap-1 text-on-surface">
                  {memoryState.cultural.sacredGrievances.map((gr) => (
                    <li key={gr} className="text-error/90 leading-snug">
                      · {gr}
                    </li>
                  ))}
                  {memoryState.cultural.inheritedFromKingdoms.map((inh) => (
                    <li key={`${inh.id}_${inh.year}`} className="text-primary leading-snug">
                      · Heritage of {inh.name} ({inh.year} A.F.): {inh.note}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Main Content Split: Diplomatic Memory Ledger (Left) & Major Historical Memories (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Diplomatic Memory Matrix & Change Over Time */}
        <section className="lg:col-span-6 bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-lg font-semibold text-primary">
                Bilateral Diplomatic Memory
              </h2>
              <p className="text-xs text-on-surface-variant">
                Asymmetric trust, resentment, fear, respect, debts, and historical evolution toward each realm.
              </p>
            </div>
          </div>

          {diplomaticEntries.length === 0 ? (
            <p className="text-xs text-on-surface-variant py-4">
              No bilateral diplomatic records yet.
            </p>
          ) : (
            <div className="flex flex-col gap-3 max-h-[640px] overflow-y-auto pr-0.5">
              {diplomaticEntries.map((entry) => {
                const isExpanded = Boolean(expandedSnapshots[entry.targetKingdomId]);
                return (
                  <article
                    key={entry.targetKingdomId}
                    className="bg-surface-container-low border border-outline-variant rounded p-3.5 flex flex-col gap-2.5"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div>
                        <h3 className="font-headline text-base font-semibold text-on-surface">
                          {entry.targetName}{' '}
                          {entry.targetCollapsed && (
                            <span className="font-label text-xs text-on-surface-variant">(Fallen)</span>
                          )}
                        </h3>
                        <p className="text-xs text-on-surface-variant">
                          <span className={`font-semibold capitalize ${trendLabelColor(entry.trend)}`}>
                            {entry.trend}
                          </span>{' '}
                          · {entry.warsFought} {entry.warsFought === 1 ? 'war' : 'wars'} ·{' '}
                          {entry.treatiesBroken} {entry.treatiesBroken === 1 ? 'betrayal' : 'betrayals'} ·{' '}
                          Updated {entry.lastUpdatedYear} A.F.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() =>
                          setCounterpartFilter((curr) =>
                            curr === entry.targetKingdomId ? 'all' : entry.targetKingdomId
                          )
                        }
                        className={`text-xs font-label font-semibold px-2 py-1 rounded border transition-colors ${
                          counterpartFilter === entry.targetKingdomId
                            ? 'bg-primary-container text-on-primary-container border-primary/50'
                            : 'bg-surface-container-high border-outline-variant text-on-surface-variant hover:text-primary'
                        }`}
                      >
                        {counterpartFilter === entry.targetKingdomId ? 'Filtered' : 'Filter Memories'}
                      </button>
                    </div>

                    {/* 5 Core Diplomatic Axes + Debt Balance */}
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-xs font-mono tabular-nums">
                      {[
                        { label: 'Trust', val: Math.round(entry.trust), tone: 'text-on-success-container' },
                        { label: 'Resent', val: Math.round(entry.resentment), tone: entry.resentment >= 45 ? 'text-error' : 'text-on-surface' },
                        { label: 'Fear', val: Math.round(entry.fear), tone: 'text-secondary' },
                        { label: 'Respect', val: Math.round(entry.respect), tone: 'text-primary' },
                        { label: 'Rivalry', val: Math.round(entry.rivalry), tone: entry.rivalry >= 45 ? 'text-error' : 'text-on-surface' },
                        {
                          label: 'Debt',
                          val: entry.debtBalance > 0 ? `+${Math.round(entry.debtBalance)}` : String(Math.round(entry.debtBalance)),
                          tone: entry.debtBalance > 0 ? 'text-error' : 'text-on-surface',
                        },
                      ].map((m) => (
                        <div
                          key={m.label}
                          className="bg-surface-container border border-outline-variant rounded px-2 py-1.5 flex flex-col"
                        >
                          <span className="font-label text-[10px] uppercase text-on-surface-variant">
                            {m.label}
                          </span>
                          <span className={`font-semibold ${m.tone}`}>{m.val}</span>
                        </div>
                      ))}
                    </div>

                    <p className="text-xs text-on-surface-variant italic">
                      Latest shift: {entry.lastShiftNote}
                    </p>

                    {(entry.grievances.length > 0 || entry.debts.length > 0) && (
                      <div className="text-xs flex flex-col gap-1 pt-1 border-t border-outline-variant">
                        {entry.grievances.map((g) => (
                          <span key={g} className="text-error">
                            Grievance: {g}
                          </span>
                        ))}
                        {entry.debts.map((d) => (
                          <span key={d} className="text-primary">
                            Historical Debt: {d}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Chronological Memory Snapshots (Change Over Time) */}
                    {entry.historySnapshots.length > 0 && (
                      <div className="pt-1 border-t border-outline-variant">
                        <button
                          type="button"
                          onClick={() => toggleSnapshots(entry.targetKingdomId)}
                          className="text-xs font-label text-secondary hover:text-primary flex items-center gap-1"
                        >
                          <span className="material-symbols-outlined text-sm" aria-hidden="true">
                            {isExpanded ? 'expand_less' : 'timeline'}
                          </span>
                          {isExpanded
                            ? 'Hide Relationship Timeline'
                            : `View Relationship Evolution (${entry.historySnapshots.length} checkpoints)`}
                        </button>

                        {isExpanded && (
                          <ul className="mt-2 flex flex-col gap-1.5 text-xs font-mono tabular-nums">
                            {entry.historySnapshots.map((snap, idx) => (
                              <li
                                key={`${snap.year}_${idx}`}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 bg-surface-container px-2.5 py-1.5 rounded border border-outline-variant"
                              >
                                <span className="text-on-surface font-sans">
                                  <strong className="font-mono text-primary">{snap.year} A.F.</strong> — {snap.note}
                                </span>
                                <span className="text-on-surface-variant shrink-0">
                                  T:{snap.trust} · R:{snap.resentment} · F:{snap.fear}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* Major Historical Memories Archive */}
        <section className="lg:col-span-6 bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-lg font-semibold text-primary">
                Major Kingdom Memories
              </h2>
              <p className="text-xs text-on-surface-variant">
                Enduring events weighted by historical importance across centuries.
              </p>
            </div>
            {counterpartFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setCounterpartFilter('all')}
                className="text-xs font-label text-primary hover:underline"
              >
                Clear Counterpart Filter
              </button>
            )}
          </div>

          {/* Layer Filter Tabs */}
          <div
            className="flex flex-wrap items-center gap-1 p-1 rounded bg-surface-container-low border border-outline-variant"
            role="tablist"
            aria-label="Filter memories by layer"
          >
            {LAYER_FILTERS.map((lf) => (
              <button
                key={lf.id}
                type="button"
                role="tab"
                aria-selected={layerFilter === lf.id}
                onClick={() => setLayerFilter(lf.id)}
                className={`px-2.5 py-1 rounded-sm font-label text-xs font-semibold transition-colors ${
                  layerFilter === lf.id
                    ? 'bg-primary-container text-on-primary-container border border-primary/40'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {lf.label}
              </button>
            ))}
          </div>

          {filteredMemories.length === 0 ? (
            <p className="text-xs text-on-surface-variant py-6 text-center">
              No historical memories match the current filter.
            </p>
          ) : (
            <div className="flex flex-col gap-2.5 max-h-[580px] overflow-y-auto pr-0.5">
              {filteredMemories.map((rec) => (
                <article
                  key={rec.id}
                  className="bg-surface-container-low border border-outline-variant rounded p-3 flex flex-col gap-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-headline text-base font-semibold text-on-surface">
                      {rec.title}
                    </h3>
                    <span className="font-mono text-xs text-primary tabular-nums shrink-0">
                      {Math.round(rec.importance)} imp
                    </span>
                  </div>

                  <p className="text-xs font-mono tabular-nums text-on-surface-variant">
                    {rec.year} A.F. · <span className="capitalize">{rec.layer}</span> ·{' '}
                    <span className={`capitalize font-semibold ${toneColor(rec.emotionalTone)}`}>
                      {rec.emotionalTone}
                    </span>
                    {rec.location ? ` · ${rec.location}` : ''}
                    {rec.counterpartName ? ` · vs ${rec.counterpartName}` : ''}
                  </p>

                  <p className="text-xs text-on-surface leading-relaxed">{rec.summary}</p>

                  <p className="text-[11px] text-on-surface-variant">
                    Recorded under {rec.rulerName} · Base milestone weight {rec.baseImportance}
                  </p>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
