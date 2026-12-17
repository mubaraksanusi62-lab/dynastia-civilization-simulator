import React, { useEffect } from 'react';
import { SavedWorldSummary } from '../services/worldPersistence';
import { ImperialSealSvg } from './HeraldrySvg';
import { PWAInstallButton } from './PWAInstallButton';

interface TitleMenuViewProps {
  onStartDefaultWorld: () => void;
  onOpenWorldGen: () => void;
  savedWorlds: SavedWorldSummary[];
  onLoadSavedWorld: (summary: SavedWorldSummary) => void;
}

export const TitleMenuView: React.FC<TitleMenuViewProps> = ({
  onStartDefaultWorld,
  onOpenWorldGen,
  savedWorlds,
  onLoadSavedWorld,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'BUTTON' || tag === 'A' || tag === 'INPUT') return;
        e.preventDefault();
        onStartDefaultWorld();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onStartDefaultWorld]);

  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col items-center justify-center px-4 py-8 pt-safe pb-safe relative overflow-hidden">
      {/* Subtle Cartographic Meridian Backdrop */}
      <svg
        viewBox="0 0 800 500"
        className="absolute inset-0 w-full h-full opacity-20 pointer-events-none"
        aria-hidden="true"
      >
        <circle cx="400" cy="250" r="210" fill="none" stroke="#2C323E" strokeWidth="1" />
        <circle cx="400" cy="250" r="150" fill="none" stroke="#C6A45A" strokeOpacity="0.4" strokeWidth="1" strokeDasharray="4 6" />
        <line x1="0" y1="250" x2="800" y2="250" stroke="#2C323E" strokeWidth="1" />
        <line x1="400" y1="0" x2="400" y2="500" stroke="#2C323E" strokeWidth="1" />
      </svg>

      <div className="relative z-10 w-full max-w-xl bg-surface-container border border-outline-variant rounded-lg p-5 sm:p-10 flex flex-col items-center text-center gap-5 sm:gap-6">
        <ImperialSealSvg className="w-16 h-16" />

        <div className="flex flex-col gap-2">
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-primary tracking-widest uppercase">
            DYNASTIA
          </h1>
          <p className="font-body text-sm sm:text-base text-on-surface-variant max-w-md">
            A living civilization simulator where independent AI-governed kingdoms rise, negotiate, war, and collapse under your omnipotent God Mode observation.
          </p>
        </div>

        <div className="w-full flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onStartDefaultWorld}
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded bg-primary text-on-primary font-label text-sm font-semibold border border-primary hover:bg-on-primary-container transition-colors whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base" aria-hidden="true">
              play_arrow
            </span>
            <span>Enter Simulation</span>
          </button>

          <button
            type="button"
            onClick={onOpenWorldGen}
            className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-3 rounded bg-surface-container-high text-on-surface border border-outline-variant hover:border-primary font-label text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-base text-primary" aria-hidden="true">
              public
            </span>
            <span>Create New World</span>
          </button>
        </div>

        <PWAInstallButton variant="primary" className="w-full sm:w-auto" />

        {savedWorlds.length > 0 && (
          <div className="w-full pt-4 border-t border-outline-variant flex flex-col gap-2 text-left">
            <h2 className="font-headline text-base font-semibold text-on-surface">
              Saved Chronicles
            </h2>
            <div className="flex flex-col gap-2 max-h-44 overflow-y-auto">
              {savedWorlds.slice(0, 4).map((w) => (
                <button
                  key={`${w.source}_${w.id}`}
                  type="button"
                  onClick={() => onLoadSavedWorld(w)}
                  className="flex items-center justify-between p-3 rounded bg-surface-container-low border border-outline-variant hover:border-primary text-left transition-colors"
                >
                  <div>
                    <div className="font-title text-sm font-semibold text-on-surface">{w.name}</div>
                    <div className="font-mono text-xs text-on-surface-variant tabular-nums">
                      Seed {w.seed} · {w.year.toLocaleString()} A.F. · {w.kingdomCount} Kingdoms
                    </div>
                  </div>
                  <span className="font-label text-xs text-primary font-semibold whitespace-nowrap">
                    Load ({w.source === 'cloud' ? 'Cloud' : 'Local'})
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <p className="font-mono text-xs text-on-surface-variant">
          Press Enter or Space to begin · Multi-Provider AI &amp; Offline Fallback
        </p>
      </div>
    </div>
  );
};
