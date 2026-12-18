import React, { useMemo, useState } from 'react';
import { generateWorld } from '../engine/worldGen';
import { DEFAULT_MODEL_BY_PROVIDER } from '../engine/aiScheduler';
import {
  AIProviderId,
  ClimateType,
  EventFrequency,
  ResourceAbundance,
  TerrainDistribution,
  WorldConfig,
  WorldSize,
  WorldState,
} from '../engine/types';

interface WorldGenViewProps {
  onBack: () => void;
  onStartWorld: (world: WorldState) => void;
}

const PROVIDER_DEFAULT_MODELS: Record<AIProviderId, string> = DEFAULT_MODEL_BY_PROVIDER;

export const WorldGenView: React.FC<WorldGenViewProps> = ({ onBack, onStartWorld }) => {
  const [config, setConfig] = useState<WorldConfig>({
    name: 'Aethelgard',
    seed: `AE-${Math.floor(1000 + Math.random() * 8999)}`,
    size: 'standard',
    kingdomCount: 7,
    terrain: 'continental',
    climate: 'temperate',
    resources: 'balanced',
    populationScale: 4,
    startingTechLevel: 4,
    eventFrequency: 'dynamic',
  });

  const [assignments, setAssignments] = useState<Record<number, { provider: AIProviderId; model: string }>>({
    0: { provider: 'openrouter', model: DEFAULT_MODEL_BY_PROVIDER.openrouter },
    1: { provider: 'nvidia', model: DEFAULT_MODEL_BY_PROVIDER.nvidia },
    2: { provider: 'grok', model: DEFAULT_MODEL_BY_PROVIDER.grok },
    3: { provider: 'glm5', model: DEFAULT_MODEL_BY_PROVIDER.glm5 },
    4: { provider: 'local', model: DEFAULT_MODEL_BY_PROVIDER.local },
    5: { provider: 'openrouter', model: 'deepseek/deepseek-chat' },
    6: { provider: 'nvidia', model: 'qwen/qwen4-35b-a3b' },
  });

  const [generatingStep, setGeneratingStep] = useState<string | null>(null);

  const previewWorld = useMemo(() => generateWorld(config, assignments), [config, assignments]);
  const totalPop = previewWorld.kingdoms.reduce((s, k) => s + k.population, 0);
  const landmassPct = Math.round(
    (previewWorld.territories.length / (config.size === 'small' ? 35 : config.size === 'colossal' ? 77 : 54)) * 100
  );

  const randomizeSeed = () => {
    setConfig((prev) => ({
      ...prev,
      seed: `AE-${Math.floor(1000 + Math.random() * 8999)}`,
    }));
  };

  const handleLaunch = () => {
    const steps = [
      'Sculpting continents, rivers & biomes...',
      'Founding kingdoms, rulers & initial diplomacy...',
      'Synchronizing AI council & starting chronicle...',
    ];
    setGeneratingStep(steps[0]);
    setTimeout(() => {
      setGeneratingStep(steps[1]);
      setTimeout(() => {
        setGeneratingStep(steps[2]);
        setTimeout(() => {
          setGeneratingStep(null);
          onStartWorld(generateWorld(config, assignments));
        }, 180);
      }, 160);
    }, 160);
  };

  return (
    <div className="min-h-screen flex flex-col bg-surface text-on-surface">
      <header className="sticky top-0 z-30 bg-surface-container-low border-b border-outline-variant px-4 py-3">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to Simulation"
              className="inline-flex items-center justify-center w-9 h-9 rounded bg-surface-container-high text-on-surface border border-outline-variant hover:border-primary transition-colors"
            >
              <span className="material-symbols-outlined text-base">arrow_back</span>
            </button>
            <div>
              <h1 className="font-headline text-xl sm:text-2xl font-bold text-on-surface">
                World Generation
              </h1>
              <p className="font-mono text-xs text-on-surface-variant">
                Seed #{config.seed} · Procedural Cartography
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={randomizeSeed}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-surface-container-high text-secondary border border-outline-variant hover:border-primary hover:text-primary font-label text-xs font-semibold whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-sm" aria-hidden="true">
              casino
            </span>
            <span>New Seed</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-4 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: World Generation Preview */}
        <section className="lg:col-span-5 flex flex-col gap-3">
          <div className="bg-surface-container border border-outline-variant rounded-md p-4 flex flex-col gap-4 lg:sticky lg:top-20">
            <div className="flex items-center justify-between">
              <h2 className="font-headline text-lg font-semibold text-primary">World Preview</h2>
              <span className="font-mono text-xs text-on-surface-variant capitalize">
                {config.terrain.replace('_', ' ')} · {config.kingdomCount} Kingdoms
              </span>
            </div>

            <div className="relative w-full aspect-[4/3] rounded bg-surface-container-lowest border border-outline-variant overflow-hidden">
              <svg viewBox="0 0 600 440" className="w-full h-full" aria-label="Procedural World Map Preview">
                <rect width="600" height="440" fill="#0B0D12" />
                <g stroke="#191E27" strokeWidth="0.75">
                  <line x1="0" y1="88" x2="600" y2="88" />
                  <line x1="0" y1="176" x2="600" y2="176" />
                  <line x1="0" y1="264" x2="600" y2="264" />
                  <line x1="0" y1="352" x2="600" y2="352" />
                  <line x1="120" y1="0" x2="120" y2="440" />
                  <line x1="240" y1="0" x2="240" y2="440" />
                  <line x1="360" y1="0" x2="360" y2="440" />
                  <line x1="480" y1="0" x2="480" y2="440" />
                </g>

                {previewWorld.territories.map((t) => {
                  const owner = previewWorld.kingdoms.find((k) => k.id === t.ownerId);
                  return (
                    <polygon
                      key={t.id}
                      points={t.polygon.map((p) => p.join(',')).join(' ')}
                      fill={owner ? owner.color : '#191E27'}
                      fillOpacity={owner ? 0.35 : 0.9}
                      stroke={owner ? owner.color : '#2C323E'}
                      strokeWidth={owner ? 1.5 : 0.9}
                    />
                  );
                })}

                {previewWorld.rivers.map((r) => (
                  <polyline
                    key={r.id}
                    points={r.points.map((p) => p.join(',')).join(' ')}
                    fill="none"
                    stroke="#4D5D8C"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}

                {previewWorld.kingdoms.map((k) => {
                  const cap = previewWorld.territories.find((t) => t.id === k.capitalTerritoryId);
                  if (!cap) return null;
                  return (
                    <g key={k.id}>
                      <circle cx={cap.cx} cy={cap.cy} r="5" fill={k.color} stroke="#101319" strokeWidth="1.5" />
                      <text
                        x={cap.cx + 8}
                        y={cap.cy + 4}
                        fill="#E9E4D8"
                        fontSize="11"
                        fontFamily="Cormorant Garamond"
                        fontWeight="700"
                      >
                        {k.capitalName}
                      </text>
                    </g>
                  );
                })}
              </svg>

              <div className="absolute bottom-2 left-2 px-2 py-1 rounded-sm bg-surface/90 border border-outline-variant font-mono text-xs text-on-surface capitalize">
                {config.climate} · {config.resources}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="bg-surface-container-low border border-outline-variant rounded p-2">
                <span className="font-label text-xs text-on-surface-variant block">Landmass</span>
                <span className="font-mono text-sm text-on-surface tabular-nums">{landmassPct}%</span>
              </div>
              <div className="bg-surface-container-low border border-outline-variant rounded p-2">
                <span className="font-label text-xs text-on-surface-variant block">Starting Pop</span>
                <span className="font-mono text-sm text-on-surface tabular-nums">
                  {(totalPop / 1_000_000).toFixed(2)}M
                </span>
              </div>
              <div className="bg-surface-container-low border border-outline-variant rounded p-2">
                <span className="font-label text-xs text-on-surface-variant block">Provinces</span>
                <span className="font-mono text-sm text-primary tabular-nums">
                  {previewWorld.territories.length}
                </span>
              </div>
            </div>

            {generatingStep ? (
              <div className="w-full px-4 py-3 rounded bg-primary-container border border-primary text-on-primary-container font-label text-sm text-center">
                {generatingStep}
              </div>
            ) : (
              <button
                type="button"
                data-start="true"
                onClick={handleLaunch}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded bg-primary text-on-primary font-label text-sm font-semibold border border-primary hover:bg-on-primary-container transition-colors"
              >
                <span className="material-symbols-outlined text-base" aria-hidden="true">
                  play_arrow
                </span>
                <span>Start Simulation</span>
              </button>
            )}
          </div>
        </section>

        {/* Right: Configuration Parameters */}
        <section className="lg:col-span-7 flex flex-col gap-5 pb-10">
          <div className="bg-surface-container border border-outline-variant rounded-md p-5 flex flex-col gap-4">
            <h2 className="font-headline text-lg font-semibold text-on-surface border-b border-outline-variant pb-2">
              Geography &amp; Scale
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="world-name-input" className="font-label text-xs font-semibold text-on-surface">
                  World Name
                </label>
                <input
                  id="world-name-input"
                  type="text"
                  maxLength={80}
                  value={config.name}
                  onChange={(e) => setConfig((p) => ({ ...p, name: e.target.value }))}
                  className="bg-surface-container-high border border-outline-variant rounded px-3 py-2 font-body text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="world-seed-input" className="font-label text-xs font-semibold text-on-surface">
                  World Seed
                </label>
                <input
                  id="world-seed-input"
                  type="text"
                  maxLength={40}
                  value={config.seed}
                  onChange={(e) => setConfig((p) => ({ ...p, seed: e.target.value || 'AE-1000' }))}
                  className="bg-surface-container-high border border-outline-variant rounded px-3 py-2 font-mono text-sm text-on-surface focus:border-primary focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="font-label text-xs font-semibold text-on-surface">World Size</span>
              <div className="grid grid-cols-3 gap-2">
                {(['small', 'standard', 'colossal'] as WorldSize[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setConfig((p) => ({ ...p, size: sz }))}
                    className={`py-2 px-3 rounded border font-label text-xs font-semibold capitalize transition-colors ${
                      config.size === sz
                        ? 'bg-primary-container text-on-primary-container border-primary'
                        : 'bg-surface-container-high text-on-surface-variant border-outline-variant hover:border-secondary'
                    }`}
                  >
                    {sz}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label htmlFor="kingdom-count" className="font-label text-xs font-semibold text-on-surface">
                  Starting Kingdoms
                </label>
                <span className="font-mono text-sm text-primary tabular-nums">
                  {config.kingdomCount} Kingdoms
                </span>
              </div>
              <input
                id="kingdom-count"
                type="range"
                min={2}
                max={16}
                value={config.kingdomCount}
                onChange={(e) => setConfig((p) => ({ ...p, kingdomCount: Number(e.target.value) }))}
                className="w-full accent-primary bg-surface-container-high rounded cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="terrain-select" className="font-label text-xs font-semibold text-on-surface">
                  Terrain
                </label>
                <select
                  id="terrain-select"
                  value={config.terrain}
                  onChange={(e) => setConfig((p) => ({ ...p, terrain: e.target.value as TerrainDistribution }))}
                  className="bg-surface-container-high border border-outline-variant rounded px-3 py-2 font-body text-sm text-on-surface"
                >
                  <option value="continental">Continental</option>
                  <option value="archipelago">Archipelago</option>
                  <option value="pangaea">Pangaea</option>
                  <option value="shattered_fjords">Shattered Fjords</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="climate-select" className="font-label text-xs font-semibold text-on-surface">
                  Climate
                </label>
                <select
                  id="climate-select"
                  value={config.climate}
                  onChange={(e) => setConfig((p) => ({ ...p, climate: e.target.value as ClimateType }))}
                  className="bg-surface-container-high border border-outline-variant rounded px-3 py-2 font-body text-sm text-on-surface"
                >
                  <option value="temperate">Temperate</option>
                  <option value="arid">Arid &amp; Sun-Scorched</option>
                  <option value="glacial">Glacial Frost</option>
                  <option value="monsoon">Verdant Monsoon</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="resource-select" className="font-label text-xs font-semibold text-on-surface">
                  Resources
                </label>
                <select
                  id="resource-select"
                  value={config.resources}
                  onChange={(e) => setConfig((p) => ({ ...p, resources: e.target.value as ResourceAbundance }))}
                  className="bg-surface-container-high border border-outline-variant rounded px-3 py-2 font-body text-sm text-on-surface"
                >
                  <option value="scarce">Scarce</option>
                  <option value="balanced">Balanced</option>
                  <option value="abundant">Abundant</option>
                </select>
              </div>
            </div>
          </div>

          <div className="bg-surface-container border border-outline-variant rounded-md p-5 flex flex-col gap-4">
            <h2 className="font-headline text-lg font-semibold text-on-surface border-b border-outline-variant pb-2">
              Civilization &amp; Chaos
            </h2>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label htmlFor="pop-range" className="font-label text-xs font-semibold text-on-surface">
                  Initial Population Density
                </label>
                <span className="font-mono text-sm text-primary tabular-nums">
                  {(totalPop / 1_000_000).toFixed(2)} Million
                </span>
              </div>
              <input
                id="pop-range"
                type="range"
                min={1}
                max={10}
                value={config.populationScale}
                onChange={(e) => setConfig((p) => ({ ...p, populationScale: Number(e.target.value) }))}
                className="w-full accent-primary bg-surface-container-high rounded cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="tech-select" className="font-label text-xs font-semibold text-on-surface">
                  Starting Technology Age
                </label>
                <select
                  id="tech-select"
                  value={config.startingTechLevel}
                  onChange={(e) => setConfig((p) => ({ ...p, startingTechLevel: Number(e.target.value) }))}
                  className="bg-surface-container-high border border-outline-variant rounded px-3 py-2 font-body text-sm text-on-surface"
                >
                  <option value={1}>Age 1: Primitive</option>
                  <option value={2}>Age 2: Agricultural</option>
                  <option value={3}>Age 3: Bronze Age</option>
                  <option value={4}>Age 4: Classical Antiquity</option>
                  <option value={5}>Age 5: Medieval Guilds</option>
                  <option value={6}>Age 6: Renaissance</option>
                  <option value={7}>Age 7: Industrial Steam</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="events-select" className="font-label text-xs font-semibold text-on-surface">
                  Random Events Intensity
                </label>
                <select
                  id="events-select"
                  value={config.eventFrequency}
                  onChange={(e) => setConfig((p) => ({ ...p, eventFrequency: e.target.value as EventFrequency }))}
                  className="bg-surface-container-high border border-outline-variant rounded px-3 py-2 font-body text-sm text-on-surface"
                >
                  <option value="calm">Calm (Historical)</option>
                  <option value="dynamic">Dynamic (Balanced)</option>
                  <option value="cataclysmic">Cataclysmic (Unpredictable)</option>
                </select>
              </div>
            </div>
          </div>

          <div className="bg-surface-container border border-outline-variant rounded-md p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between border-b border-outline-variant pb-2">
              <h2 className="font-headline text-lg font-semibold text-on-surface">AI Ruler Assignment</h2>
              <span className="font-label text-xs text-primary font-semibold">Per-Kingdom Models</span>
            </div>

            <div className="flex flex-col gap-2">
              {previewWorld.kingdoms.map((k, idx) => {
                const current = assignments[idx] ?? {
                  provider: k.aiConfig.provider,
                  model: k.aiConfig.model,
                };
                return (
                  <div
                    key={k.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded bg-surface-container-low border border-outline-variant"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: k.color }} />
                      <span className="font-title text-sm font-semibold text-on-surface">{k.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        aria-label={`AI provider for ${k.name}`}
                        value={current.provider}
                        onChange={(e) => {
                          const prov = e.target.value as AIProviderId;
                          setAssignments((prev) => ({
                            ...prev,
                            [idx]: { provider: prov, model: PROVIDER_DEFAULT_MODELS[prov] },
                          }));
                        }}
                        className="bg-surface-container-high border border-outline-variant rounded px-2 py-1 font-label text-xs text-on-surface"
                      >
                        <option value="openrouter">OpenRouter</option>
                        <option value="nvidia">NVIDIA</option>
                        <option value="grok">Grok (xAI)</option>
                        <option value="glm5">GLM-5 (Z.ai)</option>
                        <option value="local">Local Fallback</option>
                      </select>
                      <input
                        aria-label={`AI model ID for ${k.name}`}
                        type="text"
                        value={current.model}
                        onChange={(e) =>
                          setAssignments((prev) => ({
                            ...prev,
                            [idx]: { ...current, model: e.target.value },
                          }))
                        }
                        className="w-44 bg-surface-container-high border border-outline-variant rounded px-2 py-1 font-mono text-xs text-primary"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
