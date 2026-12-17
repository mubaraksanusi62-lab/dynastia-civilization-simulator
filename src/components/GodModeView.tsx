import React, { useState } from 'react';
import { applyGodIntervention } from '../engine/simulation';
import {
  CitizenRole,
  GodInterventionPayload,
  GovernmentType,
  PersonalityType,
  WorldState,
} from '../engine/types';
import { SimSpeed } from './AppShell';

interface GodModeViewProps {
  world: WorldState;
  selectedKingdomId: string | null;
  speed: SimSpeed;
  onChangeSpeed: (s: SimSpeed) => void;
  onUpdateWorld: (next: WorldState) => void;
}

const GOVERNMENTS: GovernmentType[] = [
  'Monarchy',
  'Republic',
  'Empire',
  'Tribal Confederation',
  'Theocracy',
  'Oligarchy',
  'Military Dictatorship',
];

const PERSONALITIES: PersonalityType[] = [
  'diplomatic',
  'militaristic',
  'expansionist',
  'economic',
  'defensive',
  'opportunistic',
  'isolationist',
  'ambitious',
  'cautious',
  'unpredictable',
];

const DISASTERS: Array<'earthquake' | 'plague' | 'drought' | 'flood' | 'meteor'> = [
  'earthquake',
  'plague',
  'drought',
  'flood',
  'meteor',
];

const HERO_ROLES: CitizenRole[] = ['General', 'Scientist', 'Governor', 'Revolutionary', 'Merchant'];

export const GodModeView: React.FC<GodModeViewProps> = ({
  world,
  selectedKingdomId,
  speed,
  onChangeSpeed,
  onUpdateWorld,
}) => {
  const activeKingdoms = world.kingdoms.filter((k) => k.status !== 'collapsed');
  const [targetId, setTargetId] = useState<string>(
    activeKingdoms.find((k) => k.id === selectedKingdomId)?.id ?? activeKingdoms[0]?.id ?? ''
  );
  const [secondaryId, setSecondaryId] = useState<string>(
    activeKingdoms[1]?.id ?? activeKingdoms[0]?.id ?? ''
  );
  const [territoryId, setTerritoryId] = useState<string>(
    world.territories.find((t) => !t.isCapital)?.id ?? world.territories[0]?.id ?? ''
  );
  const [government, setGovernment] = useState<GovernmentType>('Republic');
  const [personality, setPersonality] = useState<PersonalityType>('ambitious');
  const [disasterKind, setDisasterKind] = useState<'earthquake' | 'plague' | 'drought' | 'flood' | 'meteor'>('earthquake');
  const [heroRole, setHeroRole] = useState<CitizenRole>('General');
  const [lastActionNotice, setLastActionNotice] = useState<string | null>(null);

  const resolvedTargetId = activeKingdoms.some((k) => k.id === targetId)
    ? targetId
    : activeKingdoms[0]?.id ?? '';
  const otherKingdoms = activeKingdoms.filter((k) => k.id !== resolvedTargetId);
  const resolvedSecondaryId = otherKingdoms.some((k) => k.id === secondaryId)
    ? secondaryId
    : otherKingdoms[0]?.id ?? '';

  const targetKingdom = activeKingdoms.find((k) => k.id === resolvedTargetId);
  const transferableTerritories = world.territories.filter((t) => t.ownerId !== resolvedTargetId);
  const resolvedTerritoryId = transferableTerritories.some((t) => t.id === territoryId)
    ? territoryId
    : transferableTerritories[0]?.id ?? '';
  const targetHasActiveWar = world.wars.some(
    (w) => w.status === 'active' && (w.attackerId === resolvedTargetId || w.defenderId === resolvedTargetId)
  );

  const runIntervention = (payload: GodInterventionPayload, label: string) => {
    const next = applyGodIntervention(world, payload);
    const mutated =
      next.chronicle.length !== world.chronicle.length ||
      next.chronicle[0]?.id !== world.chronicle[0]?.id ||
      next.wars.length !== world.wars.length;
    if (!mutated) {
      setLastActionNotice(`${label} produced no change (e.g., already at war, max tech, or no active war).`);
      return;
    }
    onUpdateWorld(next);
    setLastActionNotice(`${label} enacted in ${next.year} A.F. Recorded in World Chronicle.`);
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            God Mode Sanctum
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            Wield absolute sovereign providence over dynasties, borders, economies, disasters, and destiny.
          </p>
        </div>

        {/* Chronos Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeSpeed(speed === 0 ? 1 : 0)}
            className={`px-3 py-1.5 rounded text-xs font-label font-semibold border ${
              speed === 0
                ? 'bg-primary text-on-primary border-primary'
                : 'bg-surface-container-high text-on-surface border-outline-variant hover:border-primary'
            }`}
          >
            {speed === 0 ? 'Resume Time' : 'Pause Chronos'}
          </button>
          <button
            type="button"
            onClick={() => onChangeSpeed(10)}
            className={`px-3 py-1.5 rounded text-xs font-label font-semibold border ${
              speed === 10
                ? 'bg-primary text-on-primary border-primary'
                : 'bg-surface-container-high text-on-surface border-outline-variant hover:border-primary'
            }`}
          >
            Chronos 10x
          </button>
        </div>
      </div>

      {lastActionNotice && (
        <div
          role="status"
          className="bg-primary-container/60 border border-primary/50 rounded px-4 py-2.5 text-xs sm:text-sm text-on-primary-container flex items-center justify-between gap-2"
        >
          <span>{lastActionNotice}</span>
          <button
            type="button"
            onClick={() => setLastActionNotice(null)}
            className="text-xs font-label underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Target Selectors */}
      <section className="bg-surface-container border border-outline-variant rounded-lg p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label htmlFor="god-target" className="block font-label text-xs text-on-surface-variant mb-1">
            Primary Target Kingdom
          </label>
          <select
            id="god-target"
            value={resolvedTargetId}
            onChange={(e) => setTargetId(e.target.value)}
            className="w-full bg-surface-container-high border border-outline-variant rounded px-3 py-2 text-sm text-on-surface"
          >
            {activeKingdoms.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name} (Stab {k.stability}% · {k.treasury.toLocaleString()} g)
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="god-secondary" className="block font-label text-xs text-on-surface-variant mb-1">
            Secondary Kingdom (Diplomacy / War)
          </label>
          <select
            id="god-secondary"
            value={resolvedSecondaryId}
            onChange={(e) => setSecondaryId(e.target.value)}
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
          <label htmlFor="god-territory" className="block font-label text-xs text-on-surface-variant mb-1">
            Province (Territory Transfer)
          </label>
          <select
            id="god-territory"
            value={resolvedTerritoryId}
            onChange={(e) => setTerritoryId(e.target.value)}
            className="w-full bg-surface-container-high border border-outline-variant rounded px-3 py-2 text-sm text-on-surface"
          >
            {transferableTerritories.map((t) => {
              const owner = world.kingdoms.find((k) => k.id === t.ownerId);
              return (
                <option key={t.id} value={t.id}>
                  {t.settlementName} ({t.terrain} · {owner ? owner.adjective : 'Unclaimed'})
                </option>
              );
            })}
          </select>
        </div>
      </section>

      {/* Intervention Pillars */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Providence & Economy */}
        <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
          <h2 className="font-headline text-lg font-semibold text-primary">
            Providence, Bounty &amp; Population
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  { type: 'bless', targetKingdomId: resolvedTargetId },
                  `Divine Blessing on ${targetKingdom?.name}`
                )
              }
              className="px-3 py-2 rounded bg-primary text-on-primary text-xs font-label font-semibold"
            >
              Bless Kingdom
            </button>
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  { type: 'curse', targetKingdomId: resolvedTargetId },
                  `Blight Curse on ${targetKingdom?.name}`
                )
              }
              className="px-3 py-2 rounded bg-error-container text-on-error-container text-xs font-label font-semibold"
            >
              Curse Kingdom
            </button>
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  { type: 'add_gold', targetKingdomId: resolvedTargetId, amount: 2000 },
                  '+2,000 Gold Treasury Grant'
                )
              }
              className="px-3 py-2 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface"
            >
              +2,000 Gold
            </button>
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  { type: 'add_food', targetKingdomId: resolvedTargetId, amount: 1500 },
                  '+1,500 Food Harvest'
                )
              }
              className="px-3 py-2 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface"
            >
              +1,500 Food
            </button>
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  { type: 'add_population', targetKingdomId: resolvedTargetId },
                  '+20% Population Boom'
                )
              }
              className="px-3 py-2 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface"
            >
              +20% Population
            </button>
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  { type: 'reduce_population', targetKingdomId: resolvedTargetId },
                  '-20% Population Contraction'
                )
              }
              className="px-3 py-2 rounded bg-surface-container-high border border-outline-variant hover:border-error text-xs font-label font-semibold text-on-surface"
            >
              -20% Population
            </button>
          </div>
        </section>

        {/* Cataclysms & Champions */}
        <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
          <h2 className="font-headline text-lg font-semibold text-primary">
            Natural Disasters &amp; Great Figures
          </h2>
          <div className="flex items-center gap-2">
            <select
              aria-label="Select disaster kind"
              value={disasterKind}
              onChange={(e) => setDisasterKind(e.target.value as typeof disasterKind)}
              className="flex-1 bg-surface-container-high border border-outline-variant rounded px-2.5 py-2 text-xs text-on-surface"
            >
              {DISASTERS.map((d) => (
                <option key={d} value={d}>
                  {d.charAt(0).toUpperCase() + d.slice(1)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  { type: 'natural_disaster', targetKingdomId: resolvedTargetId, disasterKind },
                  `Unleashed ${disasterKind}`
                )
              }
              className="px-3.5 py-2 rounded bg-error-container text-on-error-container text-xs font-label font-semibold whitespace-nowrap"
            >
              Unleash Disaster
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Select hero role"
              value={heroRole}
              onChange={(e) => setHeroRole(e.target.value as CitizenRole)}
              className="flex-1 bg-surface-container-high border border-outline-variant rounded px-2.5 py-2 text-xs text-on-surface"
            >
              {HERO_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  { type: 'spawn_hero', targetKingdomId: resolvedTargetId, heroRole },
                  `Spawned Notable ${heroRole}`
                )
              }
              className="px-3.5 py-2 rounded bg-primary-container text-on-primary-container border border-primary/50 text-xs font-label font-semibold whitespace-nowrap"
            >
              Spawn Champion
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              runIntervention(
                { type: 'advance_tech', targetKingdomId: resolvedTargetId },
                `Elevated ${targetKingdom?.name} Technology Era`
              )
            }
            className="w-full py-2 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface"
          >
            Advance Civilization Age (+1 Tech Tier)
          </button>
        </section>

        {/* Sovereign & Constitutional Shaping */}
        <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
          <h2 className="font-headline text-lg font-semibold text-primary">
            Sovereign Mind &amp; Constitutional Order
          </h2>
          <div className="flex items-center gap-2">
            <select
              aria-label="Select ruler personality"
              value={personality}
              onChange={(e) => setPersonality(e.target.value as PersonalityType)}
              className="flex-1 bg-surface-container-high border border-outline-variant rounded px-2.5 py-2 text-xs text-on-surface"
            >
              {PERSONALITIES.map((p) => (
                <option key={p} value={p}>
                  {p.charAt(0).toUpperCase() + p.slice(1)}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  { type: 'influence_ruler', targetKingdomId: resolvedTargetId, personality },
                  `Shifted Ruler to ${personality}`
                )
              }
              className="px-3.5 py-2 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface whitespace-nowrap"
            >
              Influence Ruler
            </button>
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Select government type"
              value={government}
              onChange={(e) => setGovernment(e.target.value as GovernmentType)}
              className="flex-1 bg-surface-container-high border border-outline-variant rounded px-2.5 py-2 text-xs text-on-surface"
            >
              {GOVERNMENTS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  { type: 'change_government', targetKingdomId: resolvedTargetId, government },
                  `Reformed Government to ${government}`
                )
              }
              className="px-3.5 py-2 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface whitespace-nowrap"
            >
              Change Government
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              runIntervention(
                { type: 'trigger_rebellion', targetKingdomId: resolvedTargetId },
                `Triggered Rebellion in ${targetKingdom?.name}`
              )
            }
            className="w-full py-2 rounded bg-error-container text-on-error-container text-xs font-label font-semibold"
          >
            Trigger Rebellion / Independence Split
          </button>
        </section>

        {/* Geopolitics & Genesis */}
        <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
          <h2 className="font-headline text-lg font-semibold text-primary">
            War, Borders &amp; Genesis
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  {
                    type: 'start_war',
                    targetKingdomId: resolvedTargetId,
                    secondaryKingdomId: resolvedSecondaryId,
                  },
                  'Sparked Bilateral War'
                )
              }
              className="px-3 py-2 rounded bg-error-container text-on-error-container text-xs font-label font-semibold"
            >
              Start War
            </button>
            <button
              type="button"
              disabled={!targetHasActiveWar && !world.wars.some((w) => w.status === 'active')}
              onClick={() =>
                runIntervention(
                  { type: 'end_war', targetKingdomId: resolvedTargetId },
                  'Enacted Divine Peace'
                )
              }
              className="px-3 py-2 rounded bg-success-container text-on-success-container text-xs font-label font-semibold disabled:opacity-40"
            >
              End Active War
            </button>
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  {
                    type: 'diplomatic_incident',
                    targetKingdomId: resolvedTargetId,
                    secondaryKingdomId: resolvedSecondaryId,
                  },
                  'Fabricated Diplomatic Incident'
                )
              }
              className="px-3 py-2 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface"
            >
              Diplomatic Incident
            </button>
            <button
              type="button"
              disabled={!resolvedTerritoryId}
              onClick={() =>
                runIntervention(
                  {
                    type: 'transfer_territory',
                    targetKingdomId: resolvedTargetId,
                    territoryId: resolvedTerritoryId,
                  },
                  'Transferred Province Border'
                )
              }
              className="px-3 py-2 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface disabled:opacity-40"
            >
              Transfer Territory
            </button>
            <button
              type="button"
              onClick={() => runIntervention({ type: 'create_kingdom' }, 'Created New Civilization')}
              className="px-3 py-2 rounded bg-primary-container text-on-primary-container border border-primary/50 text-xs font-label font-semibold"
            >
              Create Kingdom
            </button>
            <button
              type="button"
              onClick={() =>
                runIntervention(
                  { type: 'destroy_kingdom', targetKingdomId: resolvedTargetId },
                  `Shattered ${targetKingdom?.name}`
                )
              }
              className="px-3 py-2 rounded bg-error text-white text-xs font-label font-semibold"
            >
              Destroy Kingdom
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
