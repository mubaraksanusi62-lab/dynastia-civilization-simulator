import React, { useState } from 'react';
import {
  applyGodIntervention,
  getCurrentMilitaryPersonnel,
  getMaxMilitaryManpower,
  getTotalMilitaryPower,
} from '../engine/simulation';
import { WorldState } from '../engine/types';
import { KingdomCrestSvg } from './HeraldrySvg';

interface MilitaryViewProps {
  world: WorldState;
  onUpdateWorld: (next: WorldState) => void;
}

export const MilitaryView: React.FC<MilitaryViewProps> = ({ world, onUpdateWorld }) => {
  const activeKingdoms = world.kingdoms.filter((k) => k.status !== 'collapsed');
  const [attackerId, setAttackerId] = useState(activeKingdoms[0]?.id ?? '');
  const [defenderId, setDefenderId] = useState(activeKingdoms[1]?.id ?? activeKingdoms[0]?.id ?? '');

  const resolvedAttackerId = activeKingdoms.some((k) => k.id === attackerId)
    ? attackerId
    : activeKingdoms[0]?.id ?? '';
  const defenderChoices = activeKingdoms.filter((k) => k.id !== resolvedAttackerId);
  const resolvedDefenderId = defenderChoices.some((k) => k.id === defenderId)
    ? defenderId
    : defenderChoices[0]?.id ?? '';

  const activeWars = world.wars.filter((w) => w.status === 'active');
  const pastWars = world.wars.filter((w) => w.status === 'ended').slice(-6).reverse();
  const kingdomMap = new Map(world.kingdoms.map((k) => [k.id, k]));

  const handleDeclareWar = () => {
    if (!resolvedAttackerId || !resolvedDefenderId || resolvedAttackerId === resolvedDefenderId) return;
    onUpdateWorld(
      applyGodIntervention(world, {
        type: 'start_war',
        targetKingdomId: resolvedAttackerId,
        secondaryKingdomId: resolvedDefenderId,
      })
    );
  };

  const handleBrokerPeace = (warTargetId: string) => {
    onUpdateWorld(
      applyGodIntervention(world, {
        type: 'end_war',
        targetKingdomId: warTargetId,
      })
    );
  };

  const handleReinforceLegions = (kingdomId: string) => {
    const next = structuredClone(world);
    const k = next.kingdoms.find((item) => item.id === kingdomId);
    if (!k || k.treasury < 320) return;
    const headroom = getMaxMilitaryManpower(k) - getCurrentMilitaryPersonnel(k);
    if (headroom < 600) return;
    const addInf = Math.min(1800, Math.round(headroom * 0.72));
    const addCav = Math.min(450, Math.max(0, headroom - addInf));
    const addSiege = k.techLevel >= 3 ? Math.min(160, Math.max(0, headroom - addInf - addCav)) : 0;
    k.treasury -= 320;
    k.military.infantry += addInf;
    k.military.cavalry += addCav;
    k.military.siege += addSiege;
    k.military.morale = Math.min(100, k.military.morale + 5);
    onUpdateWorld(next);
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            Military High Command
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            Active siege fronts, legion strength, casualties, and strategic war declarations.
          </p>
        </div>
        <span className="font-mono text-xs text-on-surface-variant tabular-nums">
          {activeWars.length} Active {activeWars.length === 1 ? 'Campaign' : 'Campaigns'}
        </span>
      </div>

      {/* Declare War Panel */}
      {activeKingdoms.length >= 2 && (
        <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
            <div>
              <label htmlFor="war-attacker" className="block font-label text-xs text-on-surface-variant mb-1">
                Aggressor Kingdom
              </label>
              <select
                id="war-attacker"
                value={resolvedAttackerId}
                onChange={(e) => setAttackerId(e.target.value)}
                className="w-full bg-surface-container-high border border-outline-variant rounded px-3 py-2 text-sm text-on-surface"
              >
                {activeKingdoms.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name} (Power {getTotalMilitaryPower(k).toLocaleString()})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="war-defender" className="block font-label text-xs text-on-surface-variant mb-1">
                Target Realm
              </label>
              <select
                id="war-defender"
                value={resolvedDefenderId}
                onChange={(e) => setDefenderId(e.target.value)}
                className="w-full bg-surface-container-high border border-outline-variant rounded px-3 py-2 text-sm text-on-surface"
              >
                {defenderChoices.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name} (Power {getTotalMilitaryPower(k).toLocaleString()})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDeclareWar}
            className="px-4 py-2 rounded bg-error-container text-on-error-container border border-error/50 font-label text-xs font-semibold uppercase tracking-wider hover:bg-error hover:text-white flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base" aria-hidden="true">
              swords
            </span>
            Declare War
          </button>
        </section>
      )}

      {/* Active Wars & Sieges */}
      <section className="flex flex-col gap-3">
        <h2 className="font-headline text-xl font-semibold text-on-surface">Active Campaigns &amp; Sieges</h2>
        {activeWars.length === 0 ? (
          <div className="bg-surface-container border border-outline-variant rounded-lg p-6 text-center text-sm text-on-surface-variant">
            No active wars across the continent. Peace currently prevails.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {activeWars.map((war) => {
              const atk = kingdomMap.get(war.attackerId);
              const def = kingdomMap.get(war.defenderId);
              return (
                <div
                  key={war.id}
                  className="bg-surface-container border border-error/40 rounded-lg p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-headline text-lg font-semibold text-on-surface">{war.name}</h3>
                      <p className="text-xs text-on-surface-variant">
                        Started {war.startYear} A.F. · Casus Belli: {war.casusBelli}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleBrokerPeace(war.attackerId)}
                      className="px-3 py-1.5 rounded bg-surface-container-high border border-primary/50 text-xs font-label font-semibold text-primary hover:bg-primary hover:text-on-primary whitespace-nowrap"
                    >
                      Broker Peace
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                      <div className="text-on-surface-variant">Attacker</div>
                      <div className="font-semibold text-on-surface truncate">{atk?.name ?? 'Unknown'}</div>
                      <div className="font-mono text-error tabular-nums mt-0.5">
                        -{war.attackerCasualties.toLocaleString()} casualties
                      </div>
                    </div>
                    <div className="bg-surface-container-low border border-outline-variant rounded p-2.5">
                      <div className="text-on-surface-variant">Defender</div>
                      <div className="font-semibold text-on-surface truncate">{def?.name ?? 'Unknown'}</div>
                      <div className="font-mono text-error tabular-nums mt-0.5">
                        -{war.defenderCasualties.toLocaleString()} casualties
                      </div>
                    </div>
                  </div>

                  {war.activeSiege && (
                    <div className="bg-surface-container-low border border-outline-variant rounded p-3">
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="font-label text-primary">
                          Siege of {war.activeSiege.territoryName} ({war.activeSiege.daysElapsed}d)
                        </span>
                        <span className="font-mono text-on-surface tabular-nums">
                          Fort Integrity {war.activeSiege.fortIntegrity}%
                        </span>
                      </div>
                      <div className="h-2 bg-surface-container-highest rounded overflow-hidden">
                        <div
                          className="h-full bg-primary transition-all"
                          style={{ width: `${war.activeSiege.fortIntegrity}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Standing Armies Grid */}
      <section className="flex flex-col gap-3">
        <h2 className="font-headline text-xl font-semibold text-on-surface">Standing Armies &amp; Generals</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {activeKingdoms.map((k) => {
            const power = getTotalMilitaryPower(k);
            return (
              <div
                key={k.id}
                className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <KingdomCrestSvg
                      emblem={k.emblem}
                      color={k.color}
                      secondaryColor={k.secondaryColor}
                      className="w-9 h-9 shrink-0"
                    />
                    <div className="min-w-0">
                      <h3 className="font-headline text-base font-semibold text-on-surface truncate">
                        {k.name}
                      </h3>
                      <p className="text-xs text-on-surface-variant truncate">{k.military.generalName}</p>
                    </div>
                  </div>
                  <span className="font-mono text-sm font-semibold text-primary tabular-nums">
                    {power.toLocaleString()} PWR
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-xs font-mono tabular-nums">
                  <div className="bg-surface-container-low rounded px-2 py-1 flex justify-between">
                    <span className="text-on-surface-variant">Infantry</span>
                    <span className="text-on-surface">{k.military.infantry.toLocaleString()}</span>
                  </div>
                  <div className="bg-surface-container-low rounded px-2 py-1 flex justify-between">
                    <span className="text-on-surface-variant">Cavalry</span>
                    <span className="text-on-surface">{k.military.cavalry.toLocaleString()}</span>
                  </div>
                  <div className="bg-surface-container-low rounded px-2 py-1 flex justify-between">
                    <span className="text-on-surface-variant">Siege</span>
                    <span className="text-on-surface">{k.military.siege.toLocaleString()}</span>
                  </div>
                  <div className="bg-surface-container-low rounded px-2 py-1 flex justify-between">
                    <span className="text-on-surface-variant">Navy</span>
                    <span className="text-on-surface">{k.military.navy} ships</span>
                  </div>
                </div>

                {k.militaryExtended && (
                  <div className="bg-surface-container-low border border-outline-variant/60 rounded px-2.5 py-2 text-[11px] flex flex-col gap-1">
                    <div className="text-on-surface font-medium truncate">
                      {k.militaryExtended.armamentTierName}
                    </div>
                    <div className="font-mono text-on-surface-variant flex flex-wrap justify-between gap-1 tabular-nums">
                      <span>Ready {k.militaryExtended.readiness}%</span>
                      <span>Ammo {k.militaryExtended.ammunitionReserves}%</span>
                      <span>Logi {k.militaryExtended.logistics}%</span>
                      <span className="uppercase text-secondary">
                        {k.militaryExtended.nuclearProgram !== 'none'
                          ? `Nuc: ${k.militaryExtended.nuclearProgram}`
                          : k.militaryExtended.doctrine.replace(/_/g, ' ')}
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-outline-variant">
                  <span className="text-xs font-mono text-on-surface-variant tabular-nums">
                    Morale {k.military.morale}% · Upkeep {k.military.upkeep} g
                  </span>
                  <button
                    type="button"
                    disabled={k.treasury < 320 || getMaxMilitaryManpower(k) - getCurrentMilitaryPersonnel(k) < 600}
                    onClick={() => handleReinforceLegions(k.id)}
                    title={
                      getMaxMilitaryManpower(k) - getCurrentMilitaryPersonnel(k) < 600
                        ? 'Manpower cap reached (8% of population)'
                        : 'Raise regional levy'
                    }
                    className="px-2.5 py-1 rounded bg-surface-container-high border border-outline-variant hover:border-primary disabled:opacity-40 text-xs font-label font-semibold text-on-surface"
                  >
                    Levy (320 g)
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Past Wars Summary */}
      {pastWars.length > 0 && (
        <section className="bg-surface-container border border-outline-variant rounded-lg p-4">
          <h2 className="font-headline text-lg font-semibold text-secondary mb-2">Recent Peace Treaties</h2>
          <div className="flex flex-col gap-1.5 text-xs">
            {pastWars.map((w) => (
              <div key={w.id} className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-outline-variant/50 last:border-b-0">
                <span className="font-semibold text-on-surface">{w.name}</span>
                <span className="text-on-surface-variant">{w.outcomeSummary}</span>
                <span className="font-mono text-primary tabular-nums">
                  {w.startYear}–{w.endYear ?? world.year} A.F.
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
