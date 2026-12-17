import React from 'react';
import { getAgeInfo, INFRASTRUCTURE_INFO } from '../engine/tech';
import { getKingdomTerritories, getTotalMilitaryPower } from '../engine/simulation';
import { GovernmentType, InfrastructureType, Kingdom, WorldState } from '../engine/types';
import { KingdomCrestSvg } from './HeraldrySvg';

interface KingdomDetailsViewProps {
  world: WorldState;
  selectedKingdomId: string | null;
  onSelectKingdom: (id: string) => void;
  onUpdateWorld: (next: WorldState) => void;
  onOpenCitizensForKingdom: (kingdomId: string) => void;
  onOpenMemoryForKingdom?: (kingdomId: string) => void;
}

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

const GOV_TYPES: GovernmentType[] = [
  'Monarchy',
  'Republic',
  'Empire',
  'Tribal Confederation',
  'Theocracy',
  'Oligarchy',
  'Military Dictatorship',
];

export const KingdomDetailsView: React.FC<KingdomDetailsViewProps> = ({
  world,
  selectedKingdomId,
  onSelectKingdom,
  onUpdateWorld,
  onOpenCitizensForKingdom,
  onOpenMemoryForKingdom,
}) => {
  const activeKingdoms = world.kingdoms.filter((k) => k.status !== 'collapsed');
  const kingdom: Kingdom | undefined =
    world.kingdoms.find((k) => k.id === selectedKingdomId) ?? activeKingdoms[0] ?? world.kingdoms[0];

  if (!kingdom) {
    return (
      <div className="p-6 text-center text-on-surface-variant">
        No kingdoms exist in this world yet.
      </div>
    );
  }

  const ownedTerrs = getKingdomTerritories(world, kingdom.id);
  const age = getAgeInfo(kingdom.techLevel);
  const power = getTotalMilitaryPower(kingdom);
  const hasCoast = ownedTerrs.some((t) => t.isCoastal);

  const handleConstruct = (type: InfrastructureType) => {
    const info = INFRASTRUCTURE_INFO[type];
    if (kingdom.techLevel < info.minAge || kingdom.treasury < info.goldCost) return;
    if (type === 'ports' && !hasCoast) return;

    const next = structuredClone(world);
    const target = next.kingdoms.find((k) => k.id === kingdom.id);
    if (!target) return;
    target.treasury -= info.goldCost;
    target.infrastructure[type] += 1;
    if (type === 'farms') target.food += 250;
    next.chronicle.unshift({
      id: `evt_build_${next.year}_${Date.now()}`,
      year: next.year,
      type: 'god_mode',
      title: `Royal ${info.label} Commissioned in ${target.name}`,
      description: `State engineers expanded ${info.label.toLowerCase()} across ${target.capitalName}.`,
      location: target.capitalName,
      kingdomIds: [target.id],
      consequence: `${info.label} raised to tier ${target.infrastructure[type]}.`,
    });
    onUpdateWorld(next);
  };

  const handleTaxChange = (taxRate: number) => {
    const next = structuredClone(world);
    const target = next.kingdoms.find((k) => k.id === kingdom.id);
    if (!target) return;
    target.taxRate = Math.max(5, Math.min(35, taxRate));
    onUpdateWorld(next);
  };

  const handleGovernmentChange = (government: GovernmentType) => {
    const next = structuredClone(world);
    const target = next.kingdoms.find((k) => k.id === kingdom.id);
    if (!target) return;
    target.government = government;
    target.stability = Math.max(15, target.stability - 4);
    onUpdateWorld(next);
  };

  const statusBadge =
    kingdom.status === 'at_war'
      ? 'bg-error-container text-on-error-container'
      : kingdom.status === 'collapsed'
      ? 'bg-surface-container-highest text-on-surface-variant'
      : 'bg-success-container text-on-success-container';

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5">
      {/* Header & Kingdom Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            Kingdom Dossier
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            Economic output, crown infrastructure, governance, and territorial holdings.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="kingdom-switcher" className="font-label text-xs text-on-surface-variant">
            Realm:
          </label>
          <select
            id="kingdom-switcher"
            value={kingdom.id}
            onChange={(e) => onSelectKingdom(e.target.value)}
            className="bg-surface-container-high border border-outline-variant rounded px-3 py-1.5 text-sm text-on-surface font-body"
          >
            {world.kingdoms.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name} {k.status === 'collapsed' ? '(Collapsed)' : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Hero Identity Card */}
      <section className="bg-surface-container border border-outline-variant rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          <KingdomCrestSvg
            emblem={kingdom.emblem}
            color={kingdom.color}
            secondaryColor={kingdom.secondaryColor}
            className="w-16 h-16 shrink-0"
          />
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-headline text-2xl font-semibold text-on-surface">{kingdom.name}</h2>
              <span className={`px-2 py-0.5 rounded-sm font-label text-xs font-semibold uppercase ${statusBadge}`}>
                {kingdom.status.replace('_', ' ')}
              </span>
              {kingdom.blessedUntilYear >= world.year && (
                <span className="px-2 py-0.5 rounded-sm bg-primary-container text-on-primary-container font-label text-xs">
                  Blessed
                </span>
              )}
              {kingdom.cursedUntilYear >= world.year && (
                <span className="px-2 py-0.5 rounded-sm bg-error-container text-on-error-container font-label text-xs">
                  Cursed
                </span>
              )}
            </div>
            <p className="text-sm text-on-surface-variant mt-1">
              {kingdom.ruler.title} {kingdom.ruler.name} ({kingdom.ruler.age}y · {kingdom.ruler.personality}) · Capital:{' '}
              <span className="text-on-surface">{kingdom.capitalName}</span>
            </p>
            <p className="text-xs font-mono text-secondary mt-1">
              AI Ruler: {kingdom.aiConfig.provider.toUpperCase()} ({kingdom.aiConfig.model}) · Last Edict:{' '}
              {kingdom.aiConfig.lastActionSummary}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenMemoryForKingdom && (
            <button
              type="button"
              onClick={() => onOpenMemoryForKingdom(kingdom.id)}
              className="px-3.5 py-2 rounded bg-primary-container border border-primary/40 hover:bg-primary hover:text-on-primary text-xs font-label font-semibold text-on-primary-container flex items-center gap-1.5 transition-colors"
            >
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                menu_book
              </span>
              Historical Memory
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenCitizensForKingdom(kingdom.id)}
            className="px-3.5 py-2 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-xs font-label font-semibold text-on-surface flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-base" aria-hidden="true">
              group
            </span>
            View Notable Citizens
          </button>
        </div>
      </section>

      {/* Core 8 Metrics Grid */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {
            label: 'Population',
            value: kingdom.population.toLocaleString(),
            sub: `${kingdom.lastPopGrowthPct >= 0 ? '+' : ''}${kingdom.lastPopGrowthPct.toFixed(1)}% / yr · ${kingdom.urbanization}% urban`,
            icon: 'groups',
          },
          {
            label: 'Treasury',
            value: `${kingdom.treasury.toLocaleString()} g`,
            sub: `${kingdom.lastTreasuryDelta >= 0 ? '+' : ''}${kingdom.lastTreasuryDelta.toLocaleString()} g / yr · ${kingdom.taxRate}% tax`,
            icon: 'payments',
          },
          {
            label: 'Food Reserves',
            value: kingdom.food.toLocaleString(),
            sub: `Annual demand: ${kingdom.foodDemand.toLocaleString()}`,
            icon: 'agriculture',
          },
          {
            label: 'Military Power',
            value: power.toLocaleString(),
            sub: `${kingdom.military.morale}% morale · ${kingdom.military.upkeep} g upkeep`,
            icon: 'shield',
          },
          {
            label: 'Stability',
            value: `${kingdom.stability}%`,
            sub: `Legitimacy: ${kingdom.ruler.legitimacy}%`,
            icon: 'balance',
          },
          {
            label: 'Public Happiness',
            value: `${kingdom.happiness}%`,
            sub: `Corruption: ${kingdom.corruption}%`,
            icon: 'sentiment_satisfied',
          },
          {
            label: 'Technology',
            value: age.name,
            sub: kingdom.techLevel >= 9 ? 'Tier 9/9 · Pinnacle Era' : `Tier ${kingdom.techLevel}/9 · ${Math.min(100, kingdom.techProgress)}% to next`,
            icon: 'science',
          },
          {
            label: 'Territory',
            value: `${ownedTerrs.length} Provinces`,
            sub: hasCoast ? 'Coastal maritime access' : 'Landlocked realm',
            icon: 'map',
          },
        ].map((metric) => (
          <div
            key={metric.label}
            className="bg-surface-container border border-outline-variant rounded-lg p-3.5 flex flex-col justify-between gap-1"
          >
            <div className="flex items-center justify-between text-on-surface-variant">
              <span className="font-label text-xs uppercase tracking-wider">{metric.label}</span>
              <span className="material-symbols-outlined text-base text-primary" aria-hidden="true">
                {metric.icon}
              </span>
            </div>
            <div className="font-mono text-lg sm:text-xl font-semibold text-on-surface tabular-nums">
              {metric.value}
            </div>
            <div className="text-xs text-on-surface-variant tabular-nums">{metric.sub}</div>
          </div>
        ))}
      </section>

      {/* Governance, Resources & Sovereign Objectives */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
          <h3 className="font-headline text-lg font-semibold text-primary">Governance &amp; Taxation</h3>
          <div className="flex flex-col gap-2">
            <label htmlFor="gov-select" className="text-xs font-label text-on-surface-variant">
              Government Structure
            </label>
            <select
              id="gov-select"
              value={kingdom.government}
              onChange={(e) => handleGovernmentChange(e.target.value as GovernmentType)}
              className="bg-surface-container-high border border-outline-variant rounded px-3 py-1.5 text-sm text-on-surface"
            >
              {GOV_TYPES.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="tax-slider" className="font-label text-on-surface-variant">
                Crown Tax Rate
              </label>
              <span className="font-mono text-primary tabular-nums">{kingdom.taxRate}%</span>
            </div>
            <input
              id="tax-slider"
              type="range"
              min={5}
              max={35}
              value={kingdom.taxRate}
              onChange={(e) => handleTaxChange(Number(e.target.value))}
              className="accent-primary"
            />
          </div>
          <div className="text-xs text-on-surface-variant pt-1 border-t border-outline-variant">
            Succession Law: <span className="text-on-surface">{kingdom.successionLaw}</span> · Influence:{' '}
            <span className="font-mono text-on-surface tabular-nums">{kingdom.influence}</span>
          </div>
        </section>

        <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
          <h3 className="font-headline text-lg font-semibold text-primary">Strategic Stockpiles</h3>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {(Object.entries(kingdom.resources) as Array<[string, number]>).map(([res, amt]) => (
              <div
                key={res}
                className="flex items-center justify-between bg-surface-container-low border border-outline-variant rounded px-2.5 py-1.5"
              >
                <span className="capitalize text-on-surface-variant">{res}</span>
                <span className="font-mono text-on-surface tabular-nums">{amt.toLocaleString()}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
          <h3 className="font-headline text-lg font-semibold text-primary">Sovereign Objectives</h3>
          <ul className="flex flex-col gap-1.5 text-xs text-on-surface">
            {kingdom.ruler.objectives.map((obj, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="material-symbols-outlined text-primary text-sm shrink-0" aria-hidden="true">
                  chevron_right
                </span>
                <span>{obj}</span>
              </li>
            ))}
          </ul>
          <div className="pt-2 border-t border-outline-variant text-xs text-on-surface-variant">
            <span className="font-label text-secondary uppercase tracking-wider block mb-1">
              Recent Royal Reasoning
            </span>
            <p className="italic text-on-surface">{kingdom.aiConfig.lastReasoning}</p>
          </div>
        </section>
      </div>

      {/* Infrastructure Construction Grid */}
      <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-headline text-lg font-semibold text-primary">Realm Infrastructure</h3>
            <p className="text-xs text-on-surface-variant">
              Upgrades consume kingdom treasury and apply direct economic, military, or demographic modifiers.
            </p>
          </div>
          <span className="font-mono text-xs text-primary tabular-nums">
            Available Treasury: {kingdom.treasury.toLocaleString()} g
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {INFRA_KEYS.map((key) => {
            const info = INFRASTRUCTURE_INFO[key];
            const tier = kingdom.infrastructure[key];
            const lockedByAge = kingdom.techLevel < info.minAge;
            const lockedByCoast = key === 'ports' && !hasCoast;
            const canAfford = kingdom.treasury >= info.goldCost;
            const disabled = lockedByAge || lockedByCoast || !canAfford || kingdom.status === 'collapsed';

            return (
              <div
                key={key}
                className="bg-surface-container-low border border-outline-variant rounded p-3 flex flex-col justify-between gap-2.5"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="font-label text-sm font-semibold text-on-surface">{info.label}</span>
                    <span className="font-mono text-xs text-primary tabular-nums">Tier {tier}</span>
                  </div>
                  <p className="text-xs text-on-surface-variant mt-1">{info.effectSummary}</p>
                </div>

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => handleConstruct(key)}
                  className={`w-full py-1.5 px-2.5 rounded text-xs font-label font-semibold transition-colors ${
                    disabled
                      ? 'bg-surface-container-high text-on-surface-variant/50 border border-outline-variant cursor-not-allowed'
                      : 'bg-primary-container text-on-primary-container border border-primary/50 hover:bg-primary hover:text-on-primary'
                  }`}
                >
                  {lockedByAge
                    ? `Requires Age ${info.minAge}`
                    : lockedByCoast
                    ? 'Needs Coastline'
                    : `Upgrade (${info.goldCost} g)`}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
