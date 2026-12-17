import React, { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'primary' | 'sidebar' | 'compact';
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'primary',
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    const styles =
      variant === 'sidebar'
        ? 'w-full flex items-center gap-3 px-3 py-2 rounded font-label text-xs font-semibold bg-primary-container text-on-primary-container border border-primary/40 hover:border-primary transition-colors whitespace-nowrap'
        : variant === 'compact'
        ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-primary text-on-primary font-label text-xs font-semibold hover:bg-on-primary-container transition-colors whitespace-nowrap'
        : 'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-surface-container-high border border-primary/60 text-primary hover:bg-primary-container hover:text-on-primary-container font-label text-sm font-semibold transition-colors whitespace-nowrap';

    return (
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={() => {
          void install();
        }}
        className={`${styles} ${className}`.trim()}
      >
        <span className="material-symbols-outlined text-base" aria-hidden="true">
          install_mobile
        </span>
        <span>{variant === 'compact' ? 'Install' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    const iosStyles =
      variant === 'sidebar'
        ? 'w-full flex items-center gap-3 px-3 py-2 rounded font-label text-xs font-semibold bg-surface-container-high border border-outline-variant text-primary hover:border-primary transition-colors whitespace-nowrap'
        : variant === 'compact'
        ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-surface-container-high border border-outline-variant text-primary font-label text-xs font-semibold whitespace-nowrap'
        : 'inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-surface-container-high border border-outline-variant text-primary hover:border-primary font-label text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap';

    return (
      <>
        <button
          type="button"
          data-testid="pwa-install-ios-btn"
          onClick={() => setShowIOSGuide(true)}
          className={`${iosStyles} ${className}`.trim()}
        >
          <span className="material-symbols-outlined text-base" aria-hidden="true">
            ios_share
          </span>
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
          >
            <div className="w-full max-w-sm rounded-lg bg-surface-container border border-outline-variant p-5 shadow-2xl text-left">
              <h3 id="ios-install-title" className="font-headline text-lg font-semibold text-primary">
                Install DYNASTIA on iPhone / iPad
              </h3>
              <ol className="mt-3 space-y-2 text-xs sm:text-sm text-on-surface-variant list-decimal list-inside">
                <li>
                  Tap the <strong className="text-on-surface">Share</strong> icon in Safari&apos;s toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-on-surface">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-on-surface">Add</strong> to launch DYNASTIA fullscreen.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded bg-primary text-on-primary py-2 text-xs font-label font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
