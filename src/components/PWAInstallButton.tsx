import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Button } from './ui';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { canPrompt, isInstalled, isIosGuideAvailable, install } = usePWAInstall();
  const [iosTipOpen, setIosTipOpen] = useState(false);

  if (isInstalled) return null;
  if (!canPrompt && !isIosGuideAvailable) return null;

  return (
    <div className="relative">
      <Button
        size="sm"
        variant="secondary"
        title="Installer l’application sur votre appareil (PWA)"
        onClick={() => {
          if (canPrompt) {
            void install();
          } else if (isIosGuideAvailable) {
            setIosTipOpen((o) => !o);
          }
        }}
      >
        <Download className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
        <span className={compact ? 'hidden sm:inline' : ''}>Installer PWA</span>
      </Button>

      {iosTipOpen && (
        <div className="absolute right-0 top-full z-50 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-3 text-xs shadow-xl dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-slate-100">
            <span className="inline-flex items-center gap-1.5">
              <Smartphone className="h-3.5 w-3.5 text-blue-600" /> Installer sur iOS
            </span>
            <button type="button" onClick={() => setIosTipOpen(false)} className="text-slate-400 hover:text-slate-700">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1.5 text-slate-600 dark:text-slate-300">
            Touchez <strong>Partager</strong> dans Safari puis sélectionnez <strong>Sur l’écran d’accueil</strong> pour installer AppForge Studio hors ligne.
          </p>
        </div>
      )}
    </div>
  );
}
