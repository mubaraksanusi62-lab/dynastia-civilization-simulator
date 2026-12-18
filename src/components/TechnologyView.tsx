import React from 'react';
import {
  CIVILIZATION_AGES,
  DISCIPLINE_TOPICS,
  EXTENDED_DISCIPLINES,
  getAgeInfo,
  getSubEraInfo,
  TECH_CATALOG,
} from '../engine/tech';
import { TechDiscipline, WorldState } from '../engine/types';

interface TechnologyViewProps {
  world: WorldState;
  selectedKingdomId: string | null;
  onSelectKingdom: (id: string) => void;
  onUpdateWorld: (next: WorldState) => void;
}

const DISCIPLINES: Array<{ id: TechDiscipline; label: string; icon: string }> = [
  { id: 'agriculture', label: 'Agriculture', icon: 'agriculture' },
  { id: 'engineering', label: 'Engineering', icon: 'architecture' },
  { id: 'medicine', label: 'Medicine', icon: 'medical_services' },
  { id: 'military', label: 'Military Doctrine', icon: 'shield' },
  { id: 'science', label: 'Science & Education', icon: 'school' },
];

export const TechnologyView: React.FC<TechnologyViewProps> = ({
  world,
  selectedKingdomId,
  onSelectKingdom,
  onUpdateWorld,
}) => {
  const activeKingdoms = world.kingdoms.filter((k) => k.status !== 'collapsed');
  const kingdom =
    activeKingdoms.find((k) => k.id === selectedKingdomId) ?? activeKingdoms[0] ?? world.kingdoms[0];

  if (!kingdom) return null;

  const currentAge = getAgeInfo(kingdom.techLevel);
  const subEraIdx = kingdom.techTree?.subEraIndex ?? kingdom.techLevel * 3;
  const subEraInfo = getSubEraInfo(subEraIdx);
  const activeNode = TECH_CATALOG.find((n) => n.id === kingdom.techTree?.currentResearchId);

  const handleFundResearch = (discipline: TechDiscipline) => {
    if (kingdom.treasury < 300) return;
    const next = structuredClone(world);
    const target = next.kingdoms.find((k) => k.id === kingdom.id);
    if (!target) return;
    target.treasury -= 300;
    target.techProgress += 28;
    const topics = DISCIPLINE_TOPICS[discipline];
    target.activeResearch = topics[Math.min(topics.length - 1, Math.floor(target.techLevel / 2))];
    if (target.techProgress >= 100 && target.techLevel < 9) {
      target.techLevel += 1;
      target.techProgress = 0;
      target.disciplines[discipline] = Math.min(9, target.disciplines[discipline] + 1);
      const age = getAgeInfo(target.techLevel);
      next.chronicle.unshift({
        id: `evt_tech_${next.year}_${Date.now()}`,
        year: next.year,
        type: 'discovery',
        title: `${target.name} Enters the ${age.name}`,
        description: `Royal scholars in ${target.capitalName} mastered ${target.activeResearch}.`,
        location: target.capitalName,
        kingdomIds: [target.id],
        consequence: age.unlockSummary,
      });
    } else {
      target.disciplines[discipline] = Math.min(9, target.disciplines[discipline] + 1);
    }
    onUpdateWorld(next);
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto w-full flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline text-2xl sm:text-3xl font-semibold text-primary tracking-wide">
            Civilization Technology &amp; Ages
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">
            Track progression across nine technological eras and five scholarly disciplines.
          </p>
        </div>

        <select
          aria-label="Select kingdom for technology"
          value={kingdom.id}
          onChange={(e) => onSelectKingdom(e.target.value)}
          className="bg-surface-container-high border border-outline-variant rounded px-3 py-1.5 text-sm text-on-surface"
        >
          {activeKingdoms.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name} (Age {k.techLevel})
            </option>
          ))}
        </select>
      </div>

      {/* Active Research Summary */}
      <section className="bg-surface-container border border-outline-variant rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="font-label text-xs uppercase tracking-wider text-secondary">
            Current Era · {currentAge.eraLabel} · Sub-Era {subEraInfo.index}/34: {subEraInfo.name}
          </div>
          <h2 className="font-headline text-2xl font-semibold text-on-surface mt-0.5">
            {kingdom.name}: {subEraInfo.name}
          </h2>
          <p className="text-xs sm:text-sm text-on-surface-variant mt-1">{subEraInfo.summary}</p>
          <p className="text-xs font-mono text-primary mt-2">
            Active Focus: {activeNode ? activeNode.name : kingdom.activeResearch} · Rate{' '}
            {kingdom.techTree?.researchPointsPerYear ?? 14} pts/yr · Diffused Techs:{' '}
            {kingdom.techTree?.diffusedTechCount ?? 0}
          </p>
          <p className="text-[11px] font-mono text-on-surface-variant mt-1 tabular-nums">
            Drivers: Education {kingdom.techTree?.educationAccess ?? 25}% · Institutions{' '}
            {kingdom.techTree?.institutionSupport ?? 40}% · Skilled Labor {kingdom.techTree?.skilledLaborFactor ?? 20}% ·
            Culture {kingdom.techTree?.culturalSupport ?? 50}%
          </p>
        </div>

        <div className="w-full md:w-72 shrink-0 bg-surface-container-low border border-outline-variant rounded p-3.5">
          <div className="flex justify-between text-xs mb-1.5">
            <span className="font-label text-on-surface-variant">
              {kingdom.techLevel >= 9 ? 'Era Mastery' : 'Next Age Breakthrough'}
            </span>
            <span className="font-mono text-primary tabular-nums">
              {kingdom.techLevel >= 9 ? 'MAX (Tier 9)' : `${Math.min(100, kingdom.techProgress)}%`}
            </span>
          </div>
          <div className="h-2 bg-surface-container-highest rounded overflow-hidden">
            <div
              className="h-full bg-primary transition-all"
              style={{ width: `${kingdom.techLevel >= 9 ? 100 : Math.min(100, kingdom.techProgress)}%` }}
            />
          </div>
          <div className="text-xs text-on-surface-variant mt-2 tabular-nums">
            Universities: Tier {kingdom.infrastructure.universities} · Treasury: {kingdom.treasury.toLocaleString()} g
          </div>
        </div>
      </section>

      {/* 5 Discipline Branches */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {DISCIPLINES.map((disc) => {
          const level = kingdom.disciplines[disc.id];
          const topics = DISCIPLINE_TOPICS[disc.id];
          const activeTopic = topics[Math.min(topics.length - 1, Math.floor(level / 2))];
          return (
            <div
              key={disc.id}
              className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between text-primary">
                  <span className="material-symbols-outlined text-lg" aria-hidden="true">
                    {disc.icon}
                  </span>
                  <span className="font-mono text-xs tabular-nums">Tier {level}/9</span>
                </div>
                <h3 className="font-headline text-lg font-semibold text-on-surface mt-1.5">{disc.label}</h3>
                <p className="text-xs text-on-surface-variant mt-1">Current Study: {activeTopic}</p>
              </div>

              <button
                type="button"
                disabled={kingdom.treasury < 300 || kingdom.techLevel >= 9}
                onClick={() => handleFundResearch(disc.id)}
                className="w-full py-1.5 rounded bg-surface-container-high border border-outline-variant hover:border-primary disabled:opacity-40 text-xs font-label font-semibold text-on-surface"
              >
                Patronize (300 g)
              </button>
            </div>
          );
        })}
      </section>

      {/* 9-Age Civilization Timeline */}
      <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
        <h2 className="font-headline text-lg font-semibold text-primary">Nine Ages of Civilization</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {CIVILIZATION_AGES.map((age) => {
            const reached = kingdom.techLevel >= age.level;
            const current = kingdom.techLevel === age.level;
            return (
              <div
                key={age.level}
                className={`rounded border p-3 ${
                  current
                    ? 'bg-primary-container/50 border-primary'
                    : reached
                    ? 'bg-surface-container-low border-outline-variant'
                    : 'bg-surface-container-low/50 border-outline-variant/60 opacity-65'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-secondary">{age.eraLabel}</span>
                  <span className={`font-label font-semibold ${current ? 'text-primary' : reached ? 'text-on-success-container' : 'text-on-surface-variant'}`}>
                    {current ? 'Current' : reached ? 'Mastered' : 'Locked'}
                  </span>
                </div>
                <div className="font-headline text-base font-semibold text-on-surface mt-1">{age.name}</div>
                <p className="text-xs text-on-surface-variant mt-1">{age.unlockSummary}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 20 Interconnected Scholarly & Industrial Disciplines */}
      {kingdom.techTree && (
        <section className="bg-surface-container border border-outline-variant rounded-lg p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-headline text-lg font-semibold text-primary">
              Twenty Interconnected Research Disciplines
            </h2>
            <span className="font-mono text-xs text-on-surface-variant tabular-nums">
              {kingdom.techTree.unlockedTechIds.length}/{TECH_CATALOG.length} Milestones Unlocked
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2 text-xs">
            {EXTENDED_DISCIPLINES.map((d) => {
              const score = kingdom.techTree!.techScores[d.id] ?? 1;
              return (
                <div
                  key={d.id}
                  className="bg-surface-container-low border border-outline-variant rounded px-2.5 py-2 flex items-center justify-between gap-2"
                >
                  <span className="text-on-surface truncate">{d.label}</span>
                  <span className="font-mono text-primary shrink-0 tabular-nums">{score}/34</span>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
