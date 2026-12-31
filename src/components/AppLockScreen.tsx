import React, { useEffect, useState } from 'react';
import { Delete, Fingerprint, Lock, ShieldCheck } from 'lucide-react';
import { APP_VERSION } from '../domain/domain';
import {
  disableAppLock,
  getAppLockMeta,
  unlockAppWithBiometric,
  verifyAppLockPin,
  type AppLockMeta,
} from '../lib/appLock';
import { Button, ConfirmModal } from './ui';

export function AppLockScreen({
  appName,
  onUnlocked,
  notify,
}: {
  appName?: string;
  onUnlocked: () => void;
  notify?: (text: string, kind?: 'ok' | 'err' | 'info') => void;
}) {
  const [meta, setMeta] = useState<AppLockMeta>(() => getAppLockMeta());
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const attemptVerify = async (candidate: string) => {
    setBusy(true);
    setError('');
    try {
      const ok = await verifyAppLockPin(candidate);
      if (ok) {
        onUnlocked();
        return;
      }
      setPin('');
      const updated = getAppLockMeta();
      setMeta(updated);
      setError(`Code PIN incorrect (tentative ${updated.failedAttempts}).`);
    } catch (err) {
      setPin('');
      setError(err instanceof Error ? err.message : 'Erreur de vérification PIN.');
    } finally {
      setBusy(false);
    }
  };

  const pushDigit = (digit: string) => {
    if (busy || pin.length >= 4) return;
    const next = `${pin}${digit}`;
    setPin(next);
    setError('');
    if (next.length === 4) {
      void attemptVerify(next);
    }
  };

  const popDigit = () => {
    if (busy) return;
    setPin((p) => p.slice(0, -1));
    setError('');
  };

  const handleBiometric = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const ok = await unlockAppWithBiometric();
      if (ok) {
        onUnlocked();
      } else {
        setError('Vérification biométrique refusée. Utilisez votre code PIN à 4 chiffres.');
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Biométrie indisponible dans ce contexte. Saisissez votre code PIN à 4 chiffres.'
      );
    } finally {
      setBusy(false);
    }
  };

  // Keyboard support (desktop / external keypad)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (confirmReset) return;
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        pushDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        popDigit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div className="pt-safe pb-safe flex min-h-dvh flex-col items-center justify-center bg-slate-950 p-3 sm:p-4 text-slate-100">
      <div className="w-full max-w-xs rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-6 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <img
            src="/pwa-192x192.png"
            alt="AppForge Studio"
            className="h-14 w-14 rounded-2xl border border-slate-700 object-cover shadow-md"
          />
          <div className="mt-3 flex items-center gap-1.5">
            <h1 className="text-sm font-semibold text-white">
              {appName || 'AppForge Studio'}
            </h1>
            <span className="font-mono text-[10px] text-blue-400">{APP_VERSION}</span>
          </div>
          <p className="mt-1 inline-flex items-center gap-1 text-xs text-slate-400">
            <Lock className="h-3.5 w-3.5" /> Saisissez votre code PIN à 4 chiffres
          </p>
        </div>

        {/* 4 PIN Dots */}
        <div className="mt-5 flex items-center justify-center gap-4" aria-label="Code PIN saisi">
          {[0, 1, 2, 3].map((idx) => {
            const filled = idx < pin.length;
            return (
              <div
                key={idx}
                className={`h-3.5 w-3.5 rounded-full border-2 transition-all ${
                  filled
                    ? 'scale-110 border-blue-500 bg-blue-500'
                    : 'border-slate-600 bg-transparent'
                }`}
              />
            );
          })}
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-800/70 bg-rose-950/60 px-3 py-2 text-center text-[11px] text-rose-200">
            {error}
          </div>
        )}

        {/* Keypad */}
        <div className="mt-6 grid grid-cols-3 gap-2.5">
          {keys.map((d) => (
            <button
              key={d}
              type="button"
              disabled={busy}
              onClick={() => pushDigit(d)}
              className="flex h-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-800/80 font-mono text-lg font-semibold text-white transition active:scale-95 hover:border-blue-500 hover:bg-slate-800 disabled:opacity-50"
            >
              {d}
            </button>
          ))}

          {meta.biometricEnabled ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleBiometric()}
              aria-label="Déverrouiller par biométrie"
              title="Empreinte / Face ID / Biométrie"
              className="flex h-12 items-center justify-center rounded-xl border border-emerald-700/60 bg-emerald-950/50 text-emerald-300 transition active:scale-95 hover:bg-emerald-900/60 disabled:opacity-50"
            >
              <Fingerprint className="h-5 w-5" />
            </button>
          ) : (
            <div className="flex h-12 items-center justify-center text-slate-700">
              <ShieldCheck className="h-4 w-4" />
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => pushDigit('0')}
            className="flex h-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-800/80 font-mono text-lg font-semibold text-white transition active:scale-95 hover:border-blue-500 hover:bg-slate-800 disabled:opacity-50"
          >
            0
          </button>

          <button
            type="button"
            disabled={busy || pin.length === 0}
            onClick={popDigit}
            aria-label="Effacer le dernier chiffre"
            className="flex h-12 items-center justify-center rounded-xl border border-slate-800 bg-slate-800/60 text-slate-300 transition active:scale-95 hover:bg-slate-800 disabled:opacity-30"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>

        {meta.biometricEnabled && (
          <div className="mt-4">
            <Button
              size="sm"
              variant="secondary"
              className="w-full"
              disabled={busy}
              onClick={() => void handleBiometric()}
            >
              <Fingerprint className="h-4 w-4 text-emerald-500" /> Utiliser la biométrie
            </Button>
          </div>
        )}

        <div className="mt-5 flex justify-center">
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="text-[11px] text-slate-500 underline-offset-2 hover:text-slate-300 hover:underline"
          >
            Code PIN oublié ? Désactiver le verrou
          </button>
        </div>
      </div>

      <ConfirmModal
        open={confirmReset}
        title="Désactiver le verrou PIN ?"
        message="Cette action retire la protection par code PIN à 4 chiffres sur cet appareil. Vos données métier et licences locales sont conservées."
        confirmLabel="Retirer le verrou PIN"
        danger
        onCancel={() => setConfirmReset(false)}
        onConfirm={() => {
          disableAppLock();
          setConfirmReset(false);
          notify?.('Verrou PIN à 4 chiffres désactivé sur cet appareil.', 'info');
          onUnlocked();
        }}
      />
    </div>
  );
}
