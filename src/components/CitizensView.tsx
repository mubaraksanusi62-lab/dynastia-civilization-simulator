import React, { useMemo, useState } from 'react';
import { Citizen, CitizenRole, WorldState } from '../engine/types';
import { CitizenPortraitSvg } from './HeraldrySvg';

interface CitizensViewProps {
  world: WorldState;
  initialKingdomFilter?: string | null;
  selectedCitizenId: string | null;
  onSelectCitizen: (id: string) => void;
}

const ROLES: Array<'All' | CitizenRole> = [
  'All',
  'General',
  'Governor',
  'Noble',
  'Merchant',
  'Scientist',
  'Religious Leader',
  'Revolutionary',
  'Envoy',
];

const PAGE_SIZE = 10;

export const CitizensView: React.FC<CitizensViewProps> = ({
  world,
  initialKingdomFilter,
  selectedCitizenId,
  onSelectCitizen,
}) => {
  const [kingdomFilter, setKingdomFilter] = useState<string>(initialKingdomFilter || 'all');
  const [roleFilter, setRoleFilter] = useState<'All' | CitizenRole>('All');
  const [page, setPage] = useState(1);

  const filteredCitizens = useMemo(() => {
    return world.citizens.filter((c) => {
      if (kingdomFilter !== 'all' && c.kingdomId !== kingdomFilter) return false;
      if (roleFilter !== 'All' && c.role !== roleFilter) return false;
      return true;
    });
  }, [world.citizens, kingdomFilter, roleFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredCitizens.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filteredCitizens.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const activeCitizen: Citizen | undefined =
    filteredCitizens.find((c) => c.id === selectedCitizenId) ?? pageItems[0] ?? world.citizens[0];

  const kingdomMap = useMemo(() => new Map(world.kingdoms.map((k) => [k.id, k])), [world.kingdoms]);
  const activeKingdom = activeCitizen ? kingdomMap.get(activeCitizen.kingdomId) : undefined;

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            Notable Citizens &amp; Figures
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            Generals, governors, scholars, merchants, and political houses shaping dynastic history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by kingdom"
            value={kingdomFilter}
            onChange={(e) => {
              setKingdomFilter(e.target.value);
              setPage(1);
            }}
            className="bg-surface-container-high border border-outline-variant rounded px-2.5 py-1.5 text-xs text-on-surface"
          >
            <option value="all">All Kingdoms ({world.citizens.length})</option>
            {world.kingdoms.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by role"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value as 'All' | CitizenRole);
              setPage(1);
            }}
            className="bg-surface-container-high border border-outline-variant rounded px-2.5 py-1.5 text-xs text-on-surface"
          >
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {r === 'All' ? 'All Roles' : r}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left List */}
        <section className="lg:col-span-5 bg-surface-container border border-outline-variant rounded-lg p-3.5 flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-on-surface-variant pb-1 border-b border-outline-variant">
            <span>
              Showing {pageItems.length} of {filteredCitizens.length}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2 py-0.5 rounded bg-surface-container-high border border-outline-variant disabled:opacity-40"
              >
                Prev
              </button>
              <span className="font-mono tabular-nums">
                {safePage}/{totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2 py-0.5 rounded bg-surface-container-high border border-outline-variant disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            {pageItems.map((cit) => {
              const km = kingdomMap.get(cit.kingdomId);
              const isSelected = activeCitizen?.id === cit.id;
              return (
                <button
                  key={cit.id}
                  type="button"
                  onClick={() => onSelectCitizen(cit.id)}
                  className={`w-full text-left p-2.5 rounded border transition-colors flex items-center justify-between gap-2 ${
                    isSelected
                      ? 'bg-primary-container/60 border-primary'
                      : 'bg-surface-container-low border-outline-variant hover:border-secondary'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CitizenPortraitSvg
                      role={cit.role}
                      accentColor={km?.color ?? '#C6A45A'}
                      className="w-10 h-10 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-on-surface truncate">
                        {cit.name} {!cit.alive && '(Deceased)'}
                      </div>
                      <div className="text-xs text-on-surface-variant truncate">
                        {cit.role} · {km?.name ?? 'Unknown Realm'}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-xs text-primary tabular-nums">{cit.influence} Inf</div>
                    <div className="font-mono text-xs text-on-surface-variant tabular-nums">{cit.age}y</div>
                  </div>
                </button>
              );
            })}
            {pageItems.length === 0 && (
              <p className="text-sm text-on-surface-variant py-6 text-center">
                No notable figures match these filters.
              </p>
            )}
          </div>
        </section>

        {/* Right Dossier */}
        <section className="lg:col-span-7 bg-surface-container border border-outline-variant rounded-lg p-5 flex flex-col gap-4">
          {activeCitizen ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-outline-variant">
                <div className="flex items-center gap-4">
                  <CitizenPortraitSvg
                    role={activeCitizen.role}
                    accentColor={activeKingdom?.color ?? '#C6A45A'}
                    className="w-20 h-20 shrink-0"
                  />
                  <div>
                    <h2 className="font-headline text-2xl font-semibold text-on-surface">
                      {activeCitizen.name}
                    </h2>
                    <p className="text-sm text-primary">
                      {activeCitizen.role} · {activeCitizen.house}
                    </p>
                    <p className="text-xs text-on-surface-variant mt-0.5">
                      {activeKingdom?.name ?? 'Independent'} · Age {activeCitizen.age} ·{' '}
                      {activeCitizen.alive ? 'Living' : 'Deceased'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {activeCitizen.traits.map((trait) => (
                    <span
                      key={trait}
                      className="px-2 py-0.5 rounded-sm bg-surface-container-high border border-outline-variant text-xs font-label text-secondary"
                    >
                      {trait}
                    </span>
                  ))}
                </div>
              </div>

              {/* Stats & Meters */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-surface-container-low border border-outline-variant rounded p-3">
                  <div className="text-xs text-on-surface-variant font-label">Wealth</div>
                  <div className="font-mono text-base font-semibold text-primary tabular-nums">
                    {activeCitizen.wealth.toLocaleString()} g
                  </div>
                </div>
                <div className="bg-surface-container-low border border-outline-variant rounded p-3">
                  <div className="text-xs text-on-surface-variant font-label">Estates</div>
                  <div className="font-mono text-base font-semibold text-on-surface tabular-nums">
                    {activeCitizen.estates} Holdings
                  </div>
                </div>
                <div className="bg-surface-container-low border border-outline-variant rounded p-3">
                  <div className="flex justify-between text-xs text-on-surface-variant font-label mb-1">
                    <span>Loyalty</span>
                    <span className="font-mono text-on-surface tabular-nums">{activeCitizen.loyalty}%</span>
                  </div>
                  <div className="h-1.5 bg-surface-container-highest rounded overflow-hidden">
                    <div
                      className="h-full bg-on-success-container"
                      style={{ width: `${activeCitizen.loyalty}%` }}
                    />
                  </div>
                </div>
                <div className="bg-surface-container-low border border-outline-variant rounded p-3">
                  <div className="flex justify-between text-xs text-on-surface-variant font-label mb-1">
                    <span>Influence</span>
                    <span className="font-mono text-primary tabular-nums">{activeCitizen.influence}%</span>
                  </div>
                  <div className="h-1.5 bg-surface-container-highest rounded overflow-hidden">
                    <div className="h-full bg-primary" style={{ width: `${activeCitizen.influence}%` }} />
                  </div>
                </div>
              </div>

              {/* Ambition & Lineage */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-surface-container-low border border-outline-variant rounded p-3.5">
                  <h3 className="font-label text-xs uppercase tracking-wider text-secondary mb-2">
                    Ambition &amp; Family Lineage
                  </h3>
                  <p className="text-sm text-on-surface mb-2">{activeCitizen.ambition}</p>
                  <div className="text-xs text-on-surface-variant flex flex-col gap-1">
                    <div>
                      Parent: <span className="text-on-surface">{activeCitizen.fatherName}</span>
                    </div>
                    <div>
                      Spouse:{' '}
                      <span className="text-on-surface">{activeCitizen.spouseName ?? 'Unmarried'}</span>
                    </div>
                    <div>
                      Designated Heir:{' '}
                      <span className="text-on-surface">{activeCitizen.heirName ?? 'None named'}</span>
                    </div>
                  </div>
                </div>

                <div className="bg-surface-container-low border border-outline-variant rounded p-3.5">
                  <h3 className="font-label text-xs uppercase tracking-wider text-secondary mb-2">
                    Court Relationships
                  </h3>
                  <div className="flex flex-col gap-1.5">
                    {activeCitizen.relationships.map((rel, idx) => (
                      <div key={idx} className="flex items-center justify-between text-xs">
                        <div>
                          <span className="text-on-surface font-medium">{rel.targetName}</span>{' '}
                          <span className="text-on-surface-variant">({rel.role})</span>
                        </div>
                        <span
                          className={`font-mono tabular-nums ${
                            rel.affinity >= 20
                              ? 'text-on-success-container'
                              : rel.affinity < 0
                              ? 'text-error'
                              : 'text-on-surface-variant'
                          }`}
                        >
                          {rel.affinity >= 0 ? `+${rel.affinity}` : rel.affinity}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Life Timeline */}
              <div className="bg-surface-container-low border border-outline-variant rounded p-3.5">
                <h3 className="font-label text-xs uppercase tracking-wider text-secondary mb-2">
                  Biographical Record
                </h3>
                <ul className="flex flex-col gap-1.5 text-xs">
                  {activeCitizen.history.map((entry, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="font-mono text-primary shrink-0 tabular-nums">{entry.year} A.F.</span>
                      <span className="text-on-surface">{entry.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          ) : (
            <div className="py-10 text-center text-sm text-on-surface-variant">
              Select a citizen to inspect their dossier.
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
