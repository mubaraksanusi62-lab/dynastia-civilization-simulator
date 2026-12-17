import React, { useState } from 'react';
import { getKingdomTerritories, getRelation, getTotalMilitaryPower } from '../engine/simulation';
import { TerrainType, WorldState } from '../engine/types';
import { SimSpeed } from './AppShell';
import { KingdomCrestSvg } from './HeraldrySvg';

type MapLayer = 'political' | 'terrain' | 'trade';

interface WorldMapViewProps {
  world: WorldState;
  speed: SimSpeed;
  selectedKingdomId: string;
  onSelectKingdom: (id: string) => void;
  onInspectKingdom: (id: string) => void;
  onInterveneKingdom: (id: string) => void;
  onNavigateSubView: (tab: 'technology' | 'ai-council' | 'citizens' | 'settings') => void;
}

const TERRAIN_COLORS: Record<TerrainType, string> = {
  fertile: '#244D36',
  plains: '#27362A',
  forest: '#163526',
  hills: '#3C362B',
  mountains: '#4B505B',
  desert: '#544329',
  tundra: '#2C3A47',
};

export const WorldMapView: React.FC<WorldMapViewProps> = ({
  world,
  speed,
  selectedKingdomId,
  onSelectKingdom,
  onInspectKingdom,
  onInterveneKingdom,
  onNavigateSubView,
}) => {
  const [layer, setLayer] = useState<MapLayer>('political');
  const [selectedTerritoryId, setSelectedTerritoryId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1);

  const selectedKingdom =
    world.kingdoms.find((k) => k.id === selectedKingdomId) ??
    world.kingdoms.find((k) => k.status !== 'collapsed') ??
    world.kingdoms[0];

  const selectedTerritory =
    world.territories.find((t) => t.id === selectedTerritoryId) ??
    world.territories.find((t) => t.id === selectedKingdom?.capitalTerritoryId);

  const activeWars = world.wars.filter((w) => w.status === 'active');
  const tradeLinks = world.relations.filter((r) => r.treaty === 'trade' || r.treaty === 'alliance');
  const selectedKingdomTerrs = selectedKingdom ? getKingdomTerritories(world, selectedKingdom.id) : [];

  const viewWidth = 600 / zoom;
  const viewHeight = 440 / zoom;
  const focusX = selectedTerritory ? selectedTerritory.cx : 300;
  const focusY = selectedTerritory ? selectedTerritory.cy : 220;
  const vx = zoom === 1 ? 0 : Math.max(0, Math.min(600 - viewWidth, focusX - viewWidth / 2));
  const vy = zoom === 1 ? 0 : Math.max(0, Math.min(440 - viewHeight, focusY - viewHeight / 2));

  return (
    <div className="flex-1 flex flex-col lg:grid lg:grid-cols-12 gap-4 p-3 sm:p-4">
      {/* Left: Interactive Cartographic World Map */}
      <div className="lg:col-span-8 flex flex-col gap-3">
        <div className="relative w-full min-h-[280px] sm:min-h-[380px] lg:min-h-[560px] rounded-md bg-surface-container-lowest border border-outline-variant overflow-hidden flex flex-col justify-between">
          {/* Map Layer & Zoom Toolbar */}
          <div className="z-10 flex flex-wrap items-center justify-between gap-2 p-2.5">
            <div
              className="inline-flex items-center gap-1 p-1 rounded bg-surface-container/95 border border-outline-variant"
              role="group"
              aria-label="Map layers"
            >
              {(['political', 'terrain', 'trade'] as MapLayer[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setLayer(m)}
                  aria-pressed={layer === m}
                  className={`px-2.5 py-1 rounded-sm font-label text-xs font-semibold capitalize transition-colors ${
                    layer === m
                      ? 'bg-primary-container text-on-primary-container border border-primary/40'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <div className="inline-flex items-center bg-surface-container/95 border border-outline-variant rounded p-0.5">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.35) * 100) / 100))}
                  aria-label="Zoom out map"
                  className="px-2 py-0.5 font-mono text-xs text-on-surface-variant hover:text-primary"
                >
                  −
                </button>
                <span className="px-1.5 font-mono text-xs text-on-surface tabular-nums">
                  {zoom.toFixed(1)}x
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.1, Math.round((z + 0.35) * 100) / 100))}
                  aria-label="Zoom in map"
                  className="px-2 py-0.5 font-mono text-xs text-on-surface-variant hover:text-primary"
                >
                  +
                </button>
              </div>
              <span className="px-2 py-1 rounded-sm bg-surface-container/95 border border-outline-variant font-mono text-xs text-primary">
                {speed === 0 ? 'Paused' : `Speed: ${speed}x`}
              </span>
            </div>
          </div>

          {/* Interactive SVG Map */}
          <svg
            viewBox={`${vx} ${vy} ${viewWidth} ${viewHeight}`}
            className="w-full h-full flex-1 select-none"
            data-testid="world-map-svg"
            aria-label={`Interactive World Map of ${world.config.name}`}
          >
            <rect width="600" height="440" fill="#0B0D12" />
            <g stroke="#141820" strokeWidth="1">
              <line x1="0" y1="88" x2="600" y2="88" />
              <line x1="0" y1="176" x2="600" y2="176" />
              <line x1="0" y1="264" x2="600" y2="264" />
              <line x1="0" y1="352" x2="600" y2="352" />
              <line x1="120" y1="0" x2="120" y2="440" />
              <line x1="240" y1="0" x2="240" y2="440" />
              <line x1="360" y1="0" x2="360" y2="440" />
              <line x1="480" y1="0" x2="480" y2="440" />
            </g>

            {/* Territories */}
            {world.territories.map((t) => {
              const owner = world.kingdoms.find((k) => k.id === t.ownerId);
              const isSelectedKingdom = owner?.id === selectedKingdom?.id;
              const isSelectedTerr = t.id === selectedTerritory?.id;
              const isSieged = activeWars.some((w) => w.activeSiege?.territoryId === t.id);

              let fill = '#191E27';
              let fillOpacity = 0.85;
              let stroke = '#2C323E';
              if (layer === 'political') {
                fill = owner ? owner.color : '#191E27';
                fillOpacity = owner ? (isSelectedKingdom ? 0.52 : 0.34) : 0.7;
                stroke = isSieged ? '#B8322E' : owner ? owner.color : '#2C323E';
              } else if (layer === 'terrain') {
                fill = TERRAIN_COLORS[t.terrain];
                fillOpacity = 0.9;
                stroke = owner ? owner.color : '#2C323E';
              } else if (layer === 'trade') {
                fill = owner ? owner.secondaryColor : '#141820';
                fillOpacity = 0.85;
                stroke = t.isCoastal ? '#C6A45A' : '#2C323E';
              }

              return (
                <g
                  key={t.id}
                  onClick={() => {
                    setSelectedTerritoryId(t.id);
                    if (owner) onSelectKingdom(owner.id);
                  }}
                  className="cursor-pointer"
                >
                  <polygon
                    points={t.polygon.map((p) => p.join(',')).join(' ')}
                    fill={fill}
                    fillOpacity={fillOpacity}
                    stroke={isSelectedTerr ? '#FFDF9D' : stroke}
                    strokeWidth={isSelectedTerr ? 2.4 : isSieged ? 2 : 1.1}
                  />
                  {t.terrain === 'mountains' && (
                    <polyline
                      points={`${t.cx - 8},${t.cy + 4} ${t.cx - 3},${t.cy - 4} ${t.cx + 2},${t.cy + 4} ${t.cx + 6},${t.cy - 2} ${t.cx + 10},${t.cy + 4}`}
                      fill="none"
                      stroke="#969BA5"
                      strokeWidth="1.2"
                      pointerEvents="none"
                    />
                  )}
                </g>
              );
            })}

            {/* Rivers */}
            {world.rivers.map((r) => (
              <polyline
                key={r.id}
                points={r.points.map((p) => p.join(',')).join(' ')}
                fill="none"
                stroke="#4D5D8C"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                pointerEvents="none"
              />
            ))}

            {/* Trade & Alliance Routes */}
            {(layer === 'political' || layer === 'trade') &&
              tradeLinks.map((rel) => {
                const ka = world.kingdoms.find((k) => k.id === rel.kingdomAId && k.status !== 'collapsed');
                const kb = world.kingdoms.find((k) => k.id === rel.kingdomBId && k.status !== 'collapsed');
                if (!ka || !kb) return null;
                const ca = world.territories.find((t) => t.id === ka.capitalTerritoryId);
                const cb = world.territories.find((t) => t.id === kb.capitalTerritoryId);
                if (!ca || !cb) return null;
                return (
                  <path
                    key={rel.id}
                    d={`M${ca.cx},${ca.cy} Q${(ca.cx + cb.cx) / 2},${(ca.cy + cb.cy) / 2 - 18} ${cb.cx},${cb.cy}`}
                    fill="none"
                    stroke={rel.treaty === 'alliance' ? '#2E6B4E' : '#C6A45A'}
                    strokeOpacity={layer === 'trade' ? 0.9 : 0.45}
                    strokeWidth={layer === 'trade' ? 2 : 1.2}
                    strokeDasharray="5 4"
                    pointerEvents="none"
                  />
                );
              })}

            {/* Active War Fronts & Sieges */}
            {activeWars.map((w) => {
              const siegeTerr = w.activeSiege
                ? world.territories.find((t) => t.id === w.activeSiege?.territoryId)
                : null;
              if (!siegeTerr) return null;
              return (
                <g key={w.id} pointerEvents="none">
                  <circle cx={siegeTerr.cx} cy={siegeTerr.cy - 10} r="7" fill="#B8322E" stroke="#E9E4D8" strokeWidth="1" />
                  <text
                    x={siegeTerr.cx}
                    y={siegeTerr.cy - 7}
                    textAnchor="middle"
                    fill="#FFFFFF"
                    fontSize="9"
                    fontWeight="700"
                  >
                    ⚔
                  </text>
                </g>
              );
            })}

            {/* Capitals */}
            {world.kingdoms
              .filter((k) => k.status !== 'collapsed')
              .sort((a, b) => b.population - a.population)
              .map((k, idx) => {
                const cap = world.territories.find((t) => t.id === k.capitalTerritoryId);
                if (!cap) return null;
                const isSel = k.id === selectedKingdom?.id;
                const showLabel = isSel || zoom > 1.2 || idx < 10;
                return (
                  <g
                    key={k.id}
                    onClick={() => {
                      setSelectedTerritoryId(cap.id);
                      onSelectKingdom(k.id);
                    }}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={cap.cx}
                      cy={cap.cy}
                      r={isSel ? 6 : 4.5}
                      fill={k.color}
                      stroke="#101319"
                      strokeWidth="1.5"
                    />
                    {showLabel && (
                      <text
                        x={cap.cx + 7}
                        y={cap.cy + 4}
                        fill={isSel ? '#FFDF9D' : '#E9E4D8'}
                        fontSize={isSel ? '11.5' : '9.5'}
                        fontFamily="Cormorant Garamond"
                        fontWeight="700"
                      >
                        {k.capitalName}
                      </text>
                    )}
                  </g>
                );
              })}
          </svg>

          {/* Map Legend Strip */}
          <div className="z-10 flex flex-wrap items-center gap-3 px-3 py-2 bg-surface-container-low/95 border-t border-outline-variant font-label text-xs text-on-surface-variant">
            {world.kingdoms
              .filter((k) => k.status !== 'collapsed')
              .slice(0, 5)
              .map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => onSelectKingdom(k.id)}
                  className={`inline-flex items-center gap-1.5 hover:text-on-surface ${
                    k.id === selectedKingdom?.id ? 'text-primary font-semibold' : ''
                  }`}
                >
                  <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: k.color }} />
                  <span>{k.adjective}</span>
                </button>
              ))}
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-error" />
              <span>Warfront</span>
            </span>
          </div>
        </div>
      </div>

      {/* Right: Selected Kingdom Quick Sheet & Mobile Sub-System Links */}
      <div className="lg:col-span-4 flex flex-col gap-3">
        {selectedKingdom && (
          <article className="bg-surface-container border border-outline-variant rounded-md p-4 flex flex-col gap-4">
            <header className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <KingdomCrestSvg
                  emblem={selectedKingdom.emblem}
                  color={selectedKingdom.color}
                  secondaryColor={selectedKingdom.secondaryColor}
                  className="w-11 h-11 shrink-0"
                />
                <div>
                  <h2 className="font-headline text-lg font-semibold text-on-surface">
                    {selectedKingdom.name}
                  </h2>
                  <p className="font-body text-xs text-on-surface-variant">
                    {selectedKingdom.ruler.title} {selectedKingdom.ruler.name} · {selectedKingdom.aiConfig.model}
                  </p>
                </div>
              </div>
              <span
                className={`px-2 py-0.5 rounded-sm font-label text-xs font-semibold ${
                  selectedKingdom.status === 'at_war'
                    ? 'bg-error-container text-on-error-container'
                    : selectedKingdom.status === 'collapsed'
                    ? 'bg-surface-container-high text-on-surface-variant'
                    : 'bg-success-container text-on-success-container'
                }`}
              >
                {selectedKingdom.status === 'at_war'
                  ? 'At War'
                  : selectedKingdom.status === 'collapsed'
                  ? 'Collapsed'
                  : 'Active'}
              </span>
            </header>

            <div className="grid grid-cols-3 gap-2">
              <div className="bg-surface-container-low rounded p-2.5 border border-outline-variant">
                <span className="font-label text-xs text-on-surface-variant block">Pop</span>
                <span className="font-mono text-sm text-on-surface tabular-nums">
                  {selectedKingdom.population >= 1_000_000
                    ? `${(selectedKingdom.population / 1_000_000).toFixed(2)}M`
                    : `${Math.round(selectedKingdom.population / 1000)}K`}
                </span>
              </div>
              <div className="bg-surface-container-low rounded p-2.5 border border-outline-variant">
                <span className="font-label text-xs text-on-surface-variant block">Treasury</span>
                <span className="font-mono text-sm text-primary tabular-nums">
                  {selectedKingdom.treasury.toLocaleString()}
                </span>
              </div>
              <div className="bg-surface-container-low rounded p-2.5 border border-outline-variant">
                <span className="font-label text-xs text-on-surface-variant block">Power</span>
                <span className="font-mono text-sm text-on-surface tabular-nums">
                  {getTotalMilitaryPower(selectedKingdom).toLocaleString()}
                </span>
              </div>
            </div>

            {selectedTerritory && (
              <div className="bg-surface-container-low rounded p-3 border border-outline-variant flex flex-col gap-1">
                <div className="flex items-center justify-between">
                  <span className="font-title text-xs font-semibold text-on-surface">
                    Province: {selectedTerritory.settlementName}
                  </span>
                  <span className="font-mono text-xs text-secondary capitalize">
                    {selectedTerritory.terrain} · {selectedTerritory.resource}
                  </span>
                </div>
                <p className="font-body text-xs text-on-surface-variant tabular-nums">
                  Pop {selectedTerritory.population.toLocaleString()} · Dev {selectedTerritory.development} ·{' '}
                  {selectedTerritory.isCoastal ? 'Coastal Port' : 'Inland'} · Holdings {selectedKingdomTerrs.length}
                </p>
              </div>
            )}

            <div className="bg-surface-container-low rounded p-3 border border-outline-variant">
              <span className="font-label text-xs text-on-surface-variant block">Latest Decree</span>
              <p className="font-body text-xs text-on-surface mt-0.5">
                {selectedKingdom.aiConfig.lastActionSummary} — {selectedKingdom.aiConfig.lastReasoning}
              </p>
            </div>

            <footer className="flex items-center justify-between gap-2 pt-2 border-t border-outline-variant">
              <button
                type="button"
                onClick={() => onInterveneKingdom(selectedKingdom.id)}
                className="px-3 py-1.5 rounded bg-surface-container-high text-primary border border-primary/40 font-label text-xs font-semibold hover:bg-primary-container whitespace-nowrap"
              >
                Intervene
              </button>
              <button
                type="button"
                onClick={() => onInspectKingdom(selectedKingdom.id)}
                className="px-3 py-1.5 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:bg-on-primary-container whitespace-nowrap"
              >
                Inspect Kingdom
              </button>
            </footer>
          </article>
        )}

        {/* Active Kingdoms List */}
        <div className="bg-surface-container border border-outline-variant rounded-md p-3 flex flex-col gap-2">
          <h3 className="font-headline text-sm font-semibold text-primary">
            Sovereign States ({world.kingdoms.filter((k) => k.status !== 'collapsed').length})
          </h3>
          <div className="flex flex-col gap-1.5 max-h-52 overflow-y-auto">
            {world.kingdoms.map((k) => {
              const rel = selectedKingdom && selectedKingdom.id !== k.id ? getRelation(world, selectedKingdom.id, k.id) : null;
              return (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => onSelectKingdom(k.id)}
                  className={`flex items-center justify-between px-2.5 py-2 rounded border text-left transition-colors ${
                    k.id === selectedKingdom?.id
                      ? 'bg-primary-container/50 border-primary/50 text-on-surface'
                      : 'bg-surface-container-low border-outline-variant text-on-surface-variant hover:border-secondary'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: k.color }} />
                    <span className="font-title text-xs font-semibold text-on-surface truncate">
                      {k.name}
                    </span>
                  </div>
                  <span className="font-mono text-xs tabular-nums shrink-0 ml-2">
                    {k.status === 'collapsed'
                      ? 'Fallen'
                      : rel
                      ? `${rel.treaty} (${rel.score >= 0 ? '+' : ''}${rel.score})`
                      : `Age ${k.techLevel}`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Quick Navigation to Sub-Systems on Mobile */}
        <div className="grid grid-cols-2 gap-2 lg:hidden">
          <button
            type="button"
            onClick={() => onNavigateSubView('technology')}
            className="flex items-center gap-2 p-3 rounded bg-surface-container border border-outline-variant text-on-surface font-label text-xs font-semibold"
          >
            <span className="material-symbols-outlined text-secondary text-base">science</span>
            <span>Technology</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateSubView('ai-council')}
            className="flex items-center gap-2 p-3 rounded bg-surface-container border border-outline-variant text-on-surface font-label text-xs font-semibold"
          >
            <span className="material-symbols-outlined text-primary text-base">psychology</span>
            <span>AI Council</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateSubView('citizens')}
            className="flex items-center gap-2 p-3 rounded bg-surface-container border border-outline-variant text-on-surface font-label text-xs font-semibold"
          >
            <span className="material-symbols-outlined text-secondary text-base">person</span>
            <span>Citizens</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateSubView('settings')}
            className="flex items-center gap-2 p-3 rounded bg-surface-container border border-outline-variant text-on-surface font-label text-xs font-semibold"
          >
            <span className="material-symbols-outlined text-secondary text-base">tune</span>
            <span>Settings</span>
          </button>
        </div>
      </div>
    </div>
  );
};
