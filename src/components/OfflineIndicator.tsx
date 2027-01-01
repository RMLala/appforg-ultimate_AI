import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="pt-safe flex w-full max-w-full items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-center text-[11px] font-medium text-amber-900 sm:text-xs dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-200"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 break-words sm:hidden">Hors ligne — données locales disponibles.</span>
      <span className="hidden min-w-0 break-words sm:inline">
        Mode hors ligne actif — toutes vos données locales restent consultables et modifiables (Cloudflare D1 et l’Assistant IA requièrent Internet).
      </span>
    </div>
  );
}
