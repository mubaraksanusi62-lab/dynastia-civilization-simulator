import React, { useState } from 'react';
import { ensureDiplomaticMemoryEntry, recordTreatySignedMemory } from '../engine/memory';
import { getRelation } from '../engine/simulation';
import { TreatyType, WorldState } from '../engine/types';
import { KingdomCrestSvg } from './HeraldrySvg';

interface DiplomacyViewProps {
  world: WorldState;
  selectedKingdomId: string | null;
  onUpdateWorld: (next: WorldState) => void;
}

const TREATY_OPTIONS: Array<{ value: TreatyType; label: string }> = [
  { value: 'alliance', label: 'Mutual Defense Alliance' },
  { value: 'trade', label: 'Maritime & Caravan Trade Pact' },
  { value: 'non_aggression', label: 'Non-Aggression Pact' },
  { value: 'embargo', label: 'Trade Embargo' },
  { value: 'truce', label: 'Formal Peace Truce' },
];

export const DiplomacyView: React.FC<DiplomacyViewProps> = ({
  world,
  selectedKingdomId,
  onUpdateWorld,
}) => {
  const activeKingdoms = world.kingdoms.filter((k) => k.status !== 'collapsed');
  const defaultFocus =
    activeKingdoms.find((k) => k.id === selectedKingdomId)?.id ?? activeKingdoms[0]?.id ?? '';

  const [focusId, setFocusId] = useState<string>(defaultFocus);
  const [summitPartnerId, setSummitPartnerId] = useState<string>(
    activeKingdoms.find((k) => k.id !== defaultFocus)?.id ?? ''
  );
  const [summitTreaty, setSummitTreaty] = useState<TreatyType>('trade');

  const focusKingdom = activeKingdoms.find((k) => k.id === focusId) ?? activeKingdoms[0];
  const otherKingdoms = activeKingdoms.filter((k) => k.id !== focusKingdom?.id);
  const resolvedPartnerId = otherKingdoms.some((k) => k.id === summitPartnerId)
    ? summitPartnerId
    : otherKingdoms[0]?.id ?? '';

  const pendingProposals = world.proposals.filter((p) => p.status === 'pending');
  const kingdomMap = new Map(world.kingdoms.map((k) => [k.id, k]));

  const handleConveneSummit = () => {
    if (!focusKingdom || !resolvedPartnerId) return;
    const partner = world.kingdoms.find((k) => k.id === resolvedPartnerId);
    if (!partner) return;

    const next = structuredClone(world);
    let rel = next.relations.find(
      (r) =>
        (r.kingdomAId === focusKingdom.id && r.kingdomBId === partner.id) ||
        (r.kingdomAId === partner.id && r.kingdomBId === focusKingdom.id)
    );
    if (!rel) {
      rel = {
        id: `rel_${focusKingdom.id}_${partner.id}`,
        kingdomAId: focusKingdom.id,
        kingdomBId: partner.id,
        score: 0,
        treaty: 'neutral',
        expiresYear: null,
        summary: 'Diplomatic contact established.',
      };
      next.relations.push(rel);
    }

    rel.treaty = summitTreaty;
    rel.expiresYear = next.year + 15;
    if (summitTreaty === 'embargo') {
      rel.score = Math.max(-100, rel.score - 25);
      rel.summary = `Commercial embargo enforced until ${rel.expiresYear} A.F.`;
    } else {
      rel.score = Math.min(100, rel.score + 20);
      rel.summary = `Diplomatic summit ratified ${summitTreaty.replace('_', ' ')} until ${rel.expiresYear} A.F.`;
    }

    const nextPartner = next.kingdoms.find((k) => k.id === partner.id);
    const nextFocus = next.kingdoms.find((k) => k.id === focusKingdom.id);
    if (nextFocus && nextPartner) {
      recordTreatySignedMemory({
        worldYear: next.year,
        eventKey: `summit_${nextFocus.id}_${nextPartner.id}_${next.year}_${summitTreaty}`,
        actor: nextFocus,
        partner: nextPartner,
        treatyType: summitTreaty,
      });
    }

    next.chronicle.unshift({
      id: `evt_dip_${next.year}_${Date.now()}`,
      year: next.year,
      type: 'treaty',
      title: `Summit of ${focusKingdom.capitalName}: ${focusKingdom.adjective}–${partner.adjective} ${summitTreaty.replace('_', ' ')}`,
      description: `Envoys from ${focusKingdom.name} and ${partner.name} concluded a 15-year ${summitTreaty.replace('_', ' ')} accord.`,
      location: focusKingdom.capitalName,
      kingdomIds: [focusKingdom.id, partner.id],
      consequence: `Relations shifted to ${rel.score >= 0 ? `+${rel.score}` : rel.score}.`,
    });

    onUpdateWorld(next);
  };

  const handleProposalDecision = (proposalId: string, accept: boolean) => {
    const next = structuredClone(world);
    const prop = next.proposals.find((p) => p.id === proposalId);
    if (!prop || prop.status !== 'pending') return;

    prop.status = accept ? 'accepted' : 'rejected';
    const fromK = next.kingdoms.find((k) => k.id === prop.fromKingdomId);
    const toK = next.kingdoms.find((k) => k.id === prop.toKingdomId);
    const rel = next.relations.find(
      (r) =>
        (r.kingdomAId === prop.fromKingdomId && r.kingdomBId === prop.toKingdomId) ||
        (r.kingdomAId === prop.toKingdomId && r.kingdomBId === prop.fromKingdomId)
    );

    if (accept && rel) {
      rel.treaty = prop.proposedTreaty;
      rel.expiresYear = next.year + 15;
      rel.score = Math.min(100, rel.score + 22);
      rel.summary = `${prop.proposedTreaty.replace('_', ' ')} ratified until ${rel.expiresYear} A.F.`;
      if (fromK && toK) {
        recordTreatySignedMemory({
          worldYear: next.year,
          eventKey: `prop_${prop.id}_${next.year}`,
          actor: fromK,
          partner: toK,
          treatyType: prop.proposedTreaty,
        });
        next.chronicle.unshift({
          id: `evt_ratify_${next.year}_${Date.now()}`,
          year: next.year,
          type: 'treaty',
          title: `${prop.title} Ratified`,
          description: `${fromK.name} and ${toK.name} ratified their ${prop.proposedTreaty.replace('_', ' ')} treaty.`,
          location: toK.capitalName,
          kingdomIds: [fromK.id, toK.id],
          consequence: `Treaty enacted for 15 years.`,
        });
      }
    } else if (!accept && rel) {
      rel.score = Math.max(-100, rel.score - 10);
      if (fromK && toK) {
        const entry = ensureDiplomaticMemoryEntry(fromK, toK, next.year, rel.score);
        entry.trust = Math.max(0, entry.trust - 6);
        entry.resentment = Math.min(100, entry.resentment + 8);
        entry.lastUpdatedYear = next.year;
        entry.lastShiftNote = `${toK.name} spurned treaty dispatch (${prop.proposedTreaty}).`;
      }
    }

    onUpdateWorld(next);
  };

  const treatyStyle = (treaty: TreatyType) => {
    switch (treaty) {
      case 'alliance':
        return 'bg-success-container text-on-success-container';
      case 'trade':
      case 'non_aggression':
        return 'bg-primary-container text-on-primary-container';
      case 'embargo':
      case 'rivalry':
        return 'bg-error-container text-on-error-container';
      default:
        return 'bg-surface-container-high text-on-surface-variant';
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            Grand Diplomacy &amp; Envoys
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            Manage alliances, trade charters, truces, embargoes, and bilateral summits between realms.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="dip-focus" className="font-label text-xs text-on-surface-variant">
            Perspective:
          </label>
          <select
            id="dip-focus"
            value={focusKingdom?.id ?? ''}
            onChange={(e) => setFocusId(e.target.value)}
            className="bg-surface-container-high border border-outline-variant rounded px-3 py-1.5 text-sm text-on-surface"
          >
            {activeKingdoms.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Convene Summit Action Bar */}
      {focusKingdom && otherKingdoms.length > 0 && (
        <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
            <div>
              <label htmlFor="summit-partner" className="block font-label text-xs text-on-surface-variant mb-1">
                Counterpart Realm
              </label>
              <select
                id="summit-partner"
                value={resolvedPartnerId}
                onChange={(e) => setSummitPartnerId(e.target.value)}
                className="w-full bg-surface-container-high border border-outline-variant rounded px-3 py-2 text-sm text-on-surface"
              >
                {otherKingdoms.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="summit-treaty" className="block font-label text-xs text-on-surface-variant mb-1">
                Diplomatic Accord
              </label>
              <select
                id="summit-treaty"
                value={summitTreaty}
                onChange={(e) => setSummitTreaty(e.target.value as TreatyType)}
                className="w-full bg-surface-container-high border border-outline-variant rounded px-3 py-2 text-sm text-on-surface"
              >
                {TREATY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={handleConveneSummit}
            className="px-4 py-2 rounded bg-primary text-on-primary font-label text-xs font-semibold uppercase tracking-wider hover:opacity-90 flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base" aria-hidden="true">
              handshake
            </span>
            Convene Summit &amp; Sign Accord
          </button>
        </section>
      )}

      {/* Pending Diplomatic Proposals */}
      {pendingProposals.length > 0 && (
        <section className="bg-surface-container border border-primary/40 rounded-lg p-4 flex flex-col gap-3">
          <h2 className="font-headline text-lg font-semibold text-primary">Pending Envoy Dispatches</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {pendingProposals.map((prop) => {
              const fromK = kingdomMap.get(prop.fromKingdomId);
              const toK = kingdomMap.get(prop.toKingdomId);
              return (
                <div
                  key={prop.id}
                  className="bg-surface-container-low border border-outline-variant rounded p-3.5 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-headline text-base font-semibold text-on-surface">
                        {prop.title}
                      </span>
                      <span className="font-mono text-xs text-primary">{prop.year} A.F.</span>
                    </div>
                    <p className="text-xs text-secondary mt-0.5">
                      {fromK?.name ?? 'Unknown'} → {toK?.name ?? 'Unknown'}
                    </p>
                    <p className="text-xs text-on-surface-variant mt-1.5">{prop.terms}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleProposalDecision(prop.id, true)}
                      className="flex-1 py-1.5 rounded bg-primary text-on-primary text-xs font-label font-semibold"
                    >
                      Ratify Treaty
                    </button>
                    <button
                      type="button"
                      onClick={() => handleProposalDecision(prop.id, false)}
                      className="flex-1 py-1.5 rounded bg-surface-container-high border border-outline-variant text-on-surface-variant text-xs font-label font-semibold hover:text-error"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Bilateral Relations Matrix Cards */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {focusKingdom &&
          otherKingdoms.map((other) => {
            const rel = getRelation(world, focusKingdom.id, other.id);
            const score = rel?.score ?? 0;
            const treaty: TreatyType = rel?.treaty ?? 'neutral';
            return (
              <div
                key={other.id}
                className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <KingdomCrestSvg
                      emblem={other.emblem}
                      color={other.color}
                      secondaryColor={other.secondaryColor}
                      className="w-10 h-10 shrink-0"
                    />
                    <div className="min-w-0">
                      <h3 className="font-headline text-lg font-semibold text-on-surface truncate">
                        {other.name}
                      </h3>
                      <p className="text-xs text-on-surface-variant truncate">
                        {other.ruler.title} {other.ruler.name} ({other.government})
                      </p>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-sm font-label text-xs font-semibold uppercase ${treatyStyle(treaty)}`}>
                    {treaty.replace('_', ' ')}
                  </span>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-on-surface-variant">Standing</span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        score >= 20 ? 'text-on-success-container' : score < -15 ? 'text-error' : 'text-on-surface'
                      }`}
                    >
                      {score >= 0 ? `+${score}` : score}
                    </span>
                  </div>
                  <div className="h-1.5 bg-surface-container-highest rounded overflow-hidden">
                    <div
                      className={`h-full ${score >= 0 ? 'bg-primary' : 'bg-error'}`}
                      style={{ width: `${Math.round((score + 100) / 2)}%` }}
                    />
                  </div>
                </div>

                <p className="text-xs text-on-surface-variant">
                  {rel?.summary ?? 'No formal agreements signed yet.'}
                </p>
              </div>
            );
          })}
      </section>
    </div>
  );
};
