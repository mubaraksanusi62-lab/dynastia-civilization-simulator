import React, { useMemo, useState } from 'react';
import { ChronicleEventType, WorldState } from '../engine/types';

interface WorldChronicleViewProps {
  world: WorldState;
}

const EVENT_TYPES: Array<{ value: 'all' | ChronicleEventType; label: string }> = [
  { value: 'all', label: 'All Events' },
  { value: 'war', label: 'Warfare' },
  { value: 'treaty', label: 'Treaties' },
  { value: 'discovery', label: 'Discoveries' },
  { value: 'disaster', label: 'Disasters' },
  { value: 'independence', label: 'Independence' },
  { value: 'rebellion', label: 'Rebellions' },
  { value: 'collapse', label: 'Collapses' },
  { value: 'succession', label: 'Succession' },
  { value: 'god_mode', label: 'God Mode' },
  { value: 'founding', label: 'Foundings' },
];

const PAGE_SIZE = 12;

export const WorldChronicleView: React.FC<WorldChronicleViewProps> = ({ world }) => {
  const [typeFilter, setTypeFilter] = useState<'all' | ChronicleEventType>('all');
  const [kingdomFilter, setKingdomFilter] = useState<string>('all');
  const [eraFilter, setEraFilter] = useState<'all' | 'recent' | 'early'>('all');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    return world.chronicle.filter((evt) => {
      if (typeFilter !== 'all' && evt.type !== typeFilter) return false;
      if (kingdomFilter !== 'all' && !evt.kingdomIds.includes(kingdomFilter)) return false;
      if (eraFilter === 'recent' && evt.year < world.year - 25) return false;
      if (eraFilter === 'early' && evt.year > 1250) return false;
      return true;
    });
  }, [world.chronicle, world.year, typeFilter, kingdomFilter, eraFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const items = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const typeStyle = (type: ChronicleEventType) => {
    switch (type) {
      case 'war':
      case 'rebellion':
      case 'collapse':
        return 'bg-error-container text-on-error-container';
      case 'treaty':
      case 'discovery':
        return 'bg-success-container text-on-success-container';
      case 'god_mode':
        return 'bg-primary-container text-on-primary-container';
      default:
        return 'bg-surface-container-high text-on-surface-variant';
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto w-full flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            Grand Chronicle of {world.config.name}
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            Permanent historical annals of wars, dynasties, discoveries, disasters, and divine interventions.
          </p>
        </div>
        <span className="font-mono text-xs text-primary tabular-nums">
          {filtered.length} Recorded {filtered.length === 1 ? 'Entry' : 'Entries'}
        </span>
      </div>

      {/* Filters */}
      <section className="bg-surface-container border border-outline-variant rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by event type"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as 'all' | ChronicleEventType);
              setPage(1);
            }}
            className="bg-surface-container-high border border-outline-variant rounded px-2.5 py-1.5 text-xs text-on-surface"
          >
            {EVENT_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter chronicle by kingdom"
            value={kingdomFilter}
            onChange={(e) => {
              setKingdomFilter(e.target.value);
              setPage(1);
            }}
            className="bg-surface-container-high border border-outline-variant rounded px-2.5 py-1.5 text-xs text-on-surface"
          >
            <option value="all">All Kingdoms</option>
            {world.kingdoms.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by time period"
            value={eraFilter}
            onChange={(e) => {
              setEraFilter(e.target.value as 'all' | 'recent' | 'early');
              setPage(1);
            }}
            className="bg-surface-container-high border border-outline-variant rounded px-2.5 py-1.5 text-xs text-on-surface"
          >
            <option value="all">All Eras</option>
            <option value="recent">Last 25 Years</option>
            <option value="early">Founding Era (≤ 1250 A.F.)</option>
          </select>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-2.5 py-1 rounded bg-surface-container-high border border-outline-variant disabled:opacity-40"
          >
            Previous
          </button>
          <span className="font-mono text-on-surface-variant tabular-nums">
            Page {safePage} / {totalPages}
          </span>
          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-2.5 py-1 rounded bg-surface-container-high border border-outline-variant disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </section>

      {/* Timeline Entries */}
      <section className="flex flex-col gap-3">
        {items.map((evt) => (
          <article
            key={evt.id}
            className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-1.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="font-mono text-xs font-semibold text-primary tabular-nums">
                  {evt.year} A.F.
                </span>
                <span className={`px-2 py-0.5 rounded-sm font-label text-xs font-semibold uppercase ${typeStyle(evt.type)}`}>
                  {evt.type.replace('_', ' ')}
                </span>
                <span className="text-xs text-on-surface-variant">{evt.location}</span>
              </div>
            </div>

            <h2 className="font-headline text-lg font-semibold text-on-surface">{evt.title}</h2>
            <p className="text-sm text-on-surface-variant">{evt.description}</p>
            <p className="text-xs font-mono text-secondary mt-0.5">Outcome: {evt.consequence}</p>
          </article>
        ))}

        {items.length === 0 && (
          <div className="bg-surface-container border border-outline-variant rounded-lg p-8 text-center text-sm text-on-surface-variant">
            No chronicle records match the selected filters.
          </div>
        )}
      </section>
    </div>
  );
};
