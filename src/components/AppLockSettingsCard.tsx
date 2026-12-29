import React, { useEffect, useState } from 'react';
import { Fingerprint, Lock, ShieldCheck, Unlock } from 'lucide-react';
import { isValidPin4 } from '../domain/domain';
import {
  disableAppLock,
  disableAppLockBiometric,
  enableAppLockBiometric,
  getAppLockMeta,
  setAppLockOnResume,
  setupAppLockPin,
  type AppLockMeta,
} from '../lib/appLock';
import { getBiometricCapabilities, type BiometricCapabilities } from '../lib/vault';
import { Button, ConfirmModal, Field, Input, SectionCard, StatusLabel } from './ui';

export function AppLockSettingsCard({
  displayName,
  onChanged,
  onLockNow,
  notify,
}: {
  displayName?: string;
  onChanged?: (meta: AppLockMeta) => void;
  onLockNow?: () => void;
  notify: (text: string, kind?: 'ok' | 'err' | 'info') => void;
}) {
  const [meta, setMeta] = useState<AppLockMeta>(() => getAppLockMeta());
  const [bioCaps, setBioCaps] = useState<BiometricCapabilities | null>(null);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);

  useEffect(() => {
    void getBiometricCapabilities().then(setBioCaps);
  }, []);

  const syncMeta = (next: AppLockMeta) => {
    setMeta(next);
    onChanged?.(next);
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidPin4(pin)) {
      notify('Saisissez un code PIN exact à 4 chiffres.', 'err');
      return;
    }
    if (pin !== confirmPin) {
      notify('Les deux codes PIN ne correspondent pas.', 'err');
      return;
    }
    setBusy(true);
    try {
      const next = await setupAppLockPin(pin, { lockOnResume: meta.lockOnResume });
      setPin('');
      setConfirmPin('');
      syncMeta(next);
      notify(meta.enabled ? 'Code PIN de l’application mis à jour.' : 'Verrou PIN à 4 chiffres activé à l’ouverture.', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur de configuration PIN.', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBio = async () => {
    setBusy(true);
    try {
      if (meta.biometricEnabled) {
        const next = await disableAppLockBiometric();
        syncMeta(next);
        notify('Déverrouillage biométrique retiré.', 'info');
      } else {
        const next = await enableAppLockBiometric(displayName);
        syncMeta(next);
        notify('Biométrie activée pour l’ouverture de l’application.', 'ok');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Biométrie indisponible dans ce contexte.', 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard
      title="Sécurité d’ouverture — Code PIN 4 chiffres & Biométrie"
      subtitle="Protège l’accès à l’application au démarrage et au retour en premier plan (Web, PWA & Android)."
      action={<StatusLabel label={meta.enabled ? 'Actif' : 'Inactif'} />}
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
            <ShieldCheck className={`h-4 w-4 ${meta.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
            <span>
              {meta.enabled
                ? `Verrou PIN 4 chiffres actif${meta.biometricEnabled ? ' + biométrie' : ''}.`
                : 'Aucun verrou configuré à l’ouverture de l’application.'}
            </span>
          </div>
          {meta.enabled && onLockNow && (
            <Button size="sm" variant="secondary" onClick={onLockNow}>
              <Lock className="h-3.5 w-3.5" /> Verrouiller maintenant
            </Button>
          )}
        </div>

        <form onSubmit={(e) => void handleSavePin(e)} className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
          <Field label={meta.enabled ? 'Nouveau PIN (4 chiffres)' : 'Code PIN (4 chiffres) *'}>
            <Input
              type="password"
              inputMode="numeric"
              maxLength={4}
              pattern="\d{4}"
              autoComplete="new-password"
              placeholder="••••"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="text-center font-mono tracking-[0.35em]"
              required
            />
          </Field>
          <Field label="Confirmer le PIN *">
            <Input
              type="password"
              inputMode="numeric"
              maxLength={4}
              pattern="\d{4}"
              autoComplete="new-password"
              placeholder="••••"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="text-center font-mono tracking-[0.35em]"
              required
            />
          </Field>
          <Button type="submit" variant="primary" disabled={busy || pin.length !== 4 || confirmPin.length !== 4}>
            <Lock className="h-3.5 w-3.5" /> {meta.enabled ? 'Modifier le PIN' : 'Activer le PIN'}
          </Button>
        </form>

        {meta.enabled && (
          <div className="space-y-2.5 border-t border-slate-200 pt-3 dark:border-slate-800">
            <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={meta.lockOnResume}
                onChange={(e) => {
                  const next = setAppLockOnResume(e.target.checked);
                  syncMeta(next);
                  notify(
                    e.target.checked
                      ? 'Re-verrouillage activé au retour dans l’application.'
                      : 'Re-verrouillage en arrière-plan désactivé.',
                    'info'
                  );
                }}
              />
              Re-demander le code PIN au retour dans l’application (Android / mobile)
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="max-w-lg text-[11px] text-slate-500 dark:text-slate-400">
                {bioCaps?.ready
                  ? 'Capteur biométrique disponible (empreinte / Face ID / Windows Hello).'
                  : bioCaps?.reason || 'Le code PIN à 4 chiffres fonctionne dans tous les environnements.'}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy || (!meta.biometricEnabled && !bioCaps?.ready)}
                  title={!bioCaps?.ready && !meta.biometricEnabled ? bioCaps?.reason : undefined}
                  onClick={() => void handleToggleBio()}
                >
                  <Fingerprint className="h-3.5 w-3.5" />
                  {meta.biometricEnabled ? 'Retirer biométrie' : 'Activer biométrie'}
                </Button>
                <Button size="sm" variant="danger" disabled={busy} onClick={() => setConfirmDisable(true)}>
                  <Unlock className="h-3.5 w-3.5" /> Désactiver le verrou
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmDisable}
        title="Désactiver le verrou PIN ?"
        message="L’application s’ouvrira directement sans demander de code PIN ni d’empreinte."
        confirmLabel="Désactiver"
        danger
        onCancel={() => setConfirmDisable(false)}
        onConfirm={() => {
          const next = disableAppLock();
          syncMeta(next);
          setConfirmDisable(false);
          notify('Verrou d’ouverture désactivé.', 'info');
        }}
      />
    </SectionCard>
  );
}
