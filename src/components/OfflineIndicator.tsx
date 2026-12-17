import React from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="offline-indicator"
      className="fixed bottom-16 lg:bottom-4 left-3 sm:left-4 z-50 flex items-center gap-2 rounded bg-warning-container border border-warning/60 px-3 py-1.5 text-xs font-label font-semibold text-on-warning-container shadow-lg pb-safe"
    >
      <span className="h-2 w-2 rounded-full bg-warning animate-pulse shrink-0" aria-hidden="true" />
      <span>Offline Mode — Local saves active; cloud &amp; live AI paused</span>
    </div>
  );
};
