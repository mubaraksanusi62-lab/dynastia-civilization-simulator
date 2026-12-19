import React, { useState } from 'react';
import { WorldState } from '../engine/types';
import { ImperialSealSvg } from './HeraldrySvg';
import { PWAInstallButton } from './PWAInstallButton';

export type NavTab =
  | 'world'
  | 'kingdoms'
  | 'economy'
  | 'demographics'
  | 'citizens'
  | 'diplomacy'
  | 'military'
  | 'technology'
  | 'chronicle'
  | 'memory'
  | 'god-mode'
  | 'ai-council'
  | 'settings'
  | 'world-gen';

export type SimSpeed = 0 | 1 | 2 | 5 | 10;

interface AppShellProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  world: WorldState;
  speed: SimSpeed;
  onChangeSpeed: (speed: SimSpeed) => void;
  onStepOneYear: () => void;
  onQuickSave: () => void;
  saveStatusText: string | null;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: string; gold?: boolean }> = [
  { id: 'world', label: 'World Map', icon: 'public' },
  { id: 'kingdoms', label: 'Kingdoms', icon: 'fort' },
  { id: 'economy', label: 'Economy', icon: 'account_balance' },
  { id: 'demographics', label: 'Demographics', icon: 'groups' },
  { id: 'citizens', label: 'Citizens', icon: 'person' },
  { id: 'diplomacy', label: 'Diplomacy', icon: 'handshake' },
  { id: 'military', label: 'Military', icon: 'swords' },
  { id: 'technology', label: 'Technology', icon: 'science' },
  { id: 'chronicle', label: 'World Chronicle', icon: 'history_edu' },
  { id: 'memory', label: 'Historical Memory', icon: 'menu_book' },
  { id: 'god-mode', label: 'God Mode', icon: 'auto_fix_high', gold: true },
  { id: 'ai-council', label: 'AI Council', icon: 'psychology' },
];

export const AppShell: React.FC<AppShellProps> = ({
  activeTab,
  onSelectTab,
  world,
  speed,
  onChangeSpeed,
  onStepOneYear,
  onQuickSave,
  saveStatusText,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeKingdoms = world.kingdoms.filter((k) => k.status !== 'collapsed');
  const totalPopulation = activeKingdoms.reduce((sum, k) => sum + k.population, 0);
  const activeWars = world.wars.filter((w) => w.status === 'active').length;

  const formatPop = (n: number) => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
    return String(n);
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-surface text-on-surface">
      {/* Desktop Side Navigation */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 z-40 bg-surface-container-low border-r border-outline-variant justify-between">
        <div className="p-4 flex flex-col gap-4 overflow-y-auto">
          <div className="flex items-center justify-between pb-3 border-b border-outline-variant">
            <button
              type="button"
              onClick={() => onSelectTab('world')}
              className="flex items-center gap-2.5 text-left"
            >
              <ImperialSealSvg className="w-8 h-8 shrink-0" />
              <span className="font-headline text-lg font-semibold text-primary tracking-wider uppercase">
                DYNASTIA
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('world-gen')}
              title="Generate New World"
              aria-label="New World"
              className="px-2 py-1 rounded bg-surface-container-high border border-outline-variant text-xs font-label text-secondary hover:border-primary hover:text-primary whitespace-nowrap"
            >
              New World
            </button>
          </div>

          <nav aria-label="Primary Navigation" className="flex flex-col gap-1">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`flex items-center gap-3 px-3 py-2 rounded font-label text-xs font-semibold transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-primary-container text-on-primary-container border border-primary/40'
                      : item.gold
                      ? 'text-primary hover:bg-surface-container-high'
                      : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-base" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-outline-variant flex flex-col gap-2">
          <PWAInstallButton variant="sidebar" />
          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            className={`flex items-center gap-3 px-3 py-2 rounded font-label text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'settings'
                ? 'bg-primary-container text-on-primary-container border border-primary/40'
                : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
            }`}
          >
            <span className="material-symbols-outlined text-base" aria-hidden="true">
              tune
            </span>
            <span>Settings &amp; API</span>
          </button>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen pb-20 lg:pb-0">
        {/* Compact Simulation Top Bar */}
        <header className="sticky top-0 z-30 bg-surface-container-low border-b border-outline-variant px-3 sm:px-4 py-2 pt-safe">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* World Telemetry */}
            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              <div className="flex items-center gap-1.5">
                <span className="material-symbols-outlined text-primary text-sm" aria-hidden="true">
                  calendar_month
                </span>
                <span
                  data-testid="sim-year"
                  className="font-mono text-xs sm:text-sm font-medium text-on-surface tabular-nums"
                >
                  {world.year.toLocaleString()} A.F.
                </span>
              </div>
              <div className="flex items-center gap-1">
                <span className="material-symbols-outlined text-secondary text-sm" aria-hidden="true">
                  groups
                </span>
                <span
                  data-testid="sim-pop"
                  className="font-mono text-xs text-on-surface-variant tabular-nums"
                >
                  {formatPop(totalPopulation)}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <span className="material-symbols-outlined text-primary text-sm" aria-hidden="true">
                  flag
                </span>
                <span
                  data-testid="sim-kingdoms"
                  className="font-mono text-xs text-on-surface-variant tabular-nums"
                >
                  {activeKingdoms.length}
                </span>
              </div>
              <span
                className={`px-1.5 py-0.5 rounded-sm font-mono text-xs tabular-nums ${
                  activeWars > 0
                    ? 'bg-error-container text-on-error-container'
                    : 'bg-surface-container-high text-on-surface-variant'
                }`}
              >
                {activeWars} {activeWars === 1 ? 'War' : 'Wars'}
              </span>
              {saveStatusText && (
                <span className="hidden sm:inline font-body text-xs text-on-success-container">
                  {saveStatusText}
                </span>
              )}
            </div>

            {/* Simulation Speed & Quick Save Controls */}
            <div className="flex items-center gap-2">
              <div
                className="flex items-center gap-0.5 bg-surface-container border border-outline-variant rounded p-0.5"
                role="group"
                aria-label="Simulation speed"
              >
                <button
                  type="button"
                  onClick={() => onChangeSpeed(0)}
                  aria-label="Pause simulation"
                  aria-pressed={speed === 0}
                  className={`px-2 py-1 rounded-sm transition-colors ${
                    speed === 0
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-sm">pause</span>
                </button>
                <button
                  type="button"
                  onClick={onStepOneYear}
                  aria-label="Advance 1 year"
                  title="Step 1 Year"
                  className="px-2 py-1 rounded-sm text-on-surface-variant hover:text-primary font-mono text-xs whitespace-nowrap"
                >
                  +1y
                </button>
                {([1, 2, 5, 10] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => onChangeSpeed(s)}
                    aria-pressed={speed === s}
                    className={`px-2 py-1 rounded-sm font-mono text-xs transition-colors whitespace-nowrap ${
                      speed === s
                        ? 'bg-primary text-on-primary font-semibold'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>

              <PWAInstallButton variant="compact" className="lg:hidden" />

              <button
                type="button"
                onClick={onQuickSave}
                aria-label="Save world"
                className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded bg-surface-container-high border border-outline-variant hover:border-primary text-on-surface font-label text-xs font-semibold whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-sm" aria-hidden="true">
                  save
                </span>
                <span className="hidden sm:inline">Save</span>
              </button>

              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                aria-label="Open screens menu"
                aria-expanded={mobileMenuOpen}
                className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded bg-surface-container-high border border-outline-variant text-on-surface"
              >
                <span className="material-symbols-outlined text-base">
                  {mobileMenuOpen ? 'close' : 'menu'}
                </span>
              </button>
            </div>
          </div>

          {/* Mobile Secondary Screens Drawer */}
          {mobileMenuOpen && (
            <div className="lg:hidden mt-2 pt-2 border-t border-outline-variant grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'kingdoms', label: 'Kingdoms', icon: 'fort' },
                  { id: 'economy', label: 'Economy', icon: 'account_balance' },
                  { id: 'demographics', label: 'Demographics', icon: 'groups' },
                  { id: 'citizens', label: 'Citizens', icon: 'person' },
                  { id: 'memory', label: 'Historical Memory', icon: 'menu_book' },
                  { id: 'technology', label: 'Tech', icon: 'science' },
                  { id: 'ai-council', label: 'AI Council', icon: 'psychology' },
                  { id: 'settings', label: 'Settings', icon: 'tune' },
                  { id: 'world-gen', label: 'New World', icon: 'casino' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center gap-1.5 px-2.5 py-2 rounded text-xs font-label font-semibold ${
                    activeTab === item.id
                      ? 'bg-primary-container text-on-primary-container border border-primary/40'
                      : 'bg-surface-container border border-outline-variant text-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-sm">{item.icon}</span>
                  <span className="truncate">{item.label}</span>
                </button>
              ))}
            </div>
          )}
        </header>

        <main className="flex-1 flex flex-col">{children}</main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-surface-container-low/95 backdrop-blur-sm border-t border-outline-variant grid grid-cols-5 pb-safe"
      >
        {(
          [
            { id: 'world', label: 'World', icon: 'public' },
            { id: 'diplomacy', label: 'Diplomacy', icon: 'handshake' },
            { id: 'military', label: 'Military', icon: 'swords' },
            { id: 'god-mode', label: 'God Mode', icon: 'auto_fix_high' },
            { id: 'chronicle', label: 'Chronicle', icon: 'history_edu' },
          ] as const
        ).map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex flex-col items-center justify-center py-2 transition-colors ${
                active ? 'text-primary' : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                {item.icon}
              </span>
              <span className="font-label text-[11px] font-semibold">{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
