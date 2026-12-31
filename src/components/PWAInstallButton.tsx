import React, { useState } from 'react';
import { Download, Monitor, Share2, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Button, Modal } from './ui';

export function PWAInstallButton({
  compact = false,
  className = '',
  fullWidth = false,
}: {
  compact?: boolean;
  className?: string;
  fullWidth?: boolean;
}) {
  const { canPrompt, showInstallOption, isAndroid, isIosSafari, install } = usePWAInstall();
  const [guideOpen, setGuideOpen] = useState(false);

  if (!showInstallOption) return null;

  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        className={`${fullWidth ? 'w-full' : ''} ${className}`}
        title="Installer l’application sur votre appareil (PWA)"
        onClick={async () => {
          if (canPrompt) {
            const outcome = await install();
            if (outcome === 'unavailable') setGuideOpen(true);
          } else {
            setGuideOpen(true);
          }
        }}
      >
        <Download className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
        <span className={compact ? 'hidden md:inline' : ''}>Installer l’app</span>
      </Button>

      <Modal
        open={guideOpen}
        title="Installer AppForge Studio (PWA)"
        subtitle="Accès rapide sur l’écran d’accueil et mode hors ligne complet."
        onClose={() => setGuideOpen(false)}
        size="sm"
      >
        <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300">
          {isAndroid && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-900/60 dark:bg-blue-950/40">
              <div className="flex items-center gap-2 font-semibold text-blue-900 dark:text-blue-200">
                <Smartphone className="h-4 w-4 shrink-0" /> Android (Chrome / Samsung Internet / Edge)
              </div>
              <ol className="mt-2 list-decimal space-y-1 pl-4">
                <li>Ouvrez le menu du navigateur (<strong>⋮</strong> en haut ou en bas à droite).</li>
                <li>Touchez <strong>Installer l’application</strong> ou <strong>Ajouter à l’écran d’accueil</strong>.</li>
                <li>Validez : l’icône AppForge Studio apparaît comme une application native.</li>
              </ol>
            </div>
          )}

          {isIosSafari && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-900/60 dark:bg-blue-950/40">
              <div className="flex items-center gap-2 font-semibold text-blue-900 dark:text-blue-200">
                <Share2 className="h-4 w-4 shrink-0" /> iPhone / iPad (Safari)
              </div>
              <ol className="mt-2 list-decimal space-y-1 pl-4">
                <li>Touchez l’icône <strong>Partager</strong> dans la barre Safari.</li>
                <li>Sélectionnez <strong>Sur l’écran d’accueil</strong>.</li>
                <li>Touchez <strong>Ajouter</strong> pour ouvrir AppForge Studio en plein écran.</li>
              </ol>
            </div>
          )}

          {!isAndroid && !isIosSafari && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-800/60">
              <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                <Monitor className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" /> Ordinateur (Chrome / Edge / Brave)
              </div>
              <ol className="mt-2 list-decimal space-y-1 pl-4">
                <li>Cliquez sur l’icône d’installation dans la barre d’adresse (à droite).</li>
                <li>Ou ouvrez le menu du navigateur puis <strong>Installer AppForge Studio</strong>.</li>
                <li>L’application s’ouvre dans une fenêtre dédiée, même hors ligne.</li>
              </ol>
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Astuce : si l’installation automatique n’apparaît pas encore, vérifiez que vous ouvrez l’application en HTTPS en dehors d’un onglet privé.
          </p>

          <div className="flex justify-end pt-1">
            <Button variant="primary" size="sm" onClick={() => setGuideOpen(false)}>
              Compris
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
