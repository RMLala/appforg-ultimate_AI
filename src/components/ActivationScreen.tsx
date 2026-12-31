import React, { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { APP_VERSION, CANONICAL_PRODUCT_ID, DISPLAY_APP_NAME } from '../domain/domain';
import {
  activateLicenseV31,
  getOrCreateInstallationId,
  startTrialV31,
  type V31ActivationState,
} from '../lib/activation';
import { checkWorkerPublic } from '../lib/cloudflare';
import { Button, Field, Input } from './ui';

export function ActivationScreen({
  workerUrl,
  reason,
  initialMode = 'license',
  onActivated,
}: {
  workerUrl: string;
  reason?: string;
  initialMode?: 'license' | 'trial';
  onActivated: (next: V31ActivationState) => void;
}) {
  const [tab, setTab] = useState<'license' | 'trial'>(initialMode);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(reason || '');
  const [workerHealth, setWorkerHealth] = useState<string>('');
  const [copiedId, setCopiedId] = useState(false);
  const installationId = getOrCreateInstallationId();

  const handleActivateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const next = await activateLicenseV31(code, workerUrl, CANONICAL_PRODUCT_ID);
      onActivated(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de l’activation.');
    } finally {
      setBusy(false);
    }
  };

  const handleStartTrial = async () => {
    setError('');
    setBusy(true);
    try {
      const next = await startTrialV31(workerUrl, CANONICAL_PRODUCT_ID);
      onActivated(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de démarrer l’essai 7 jours.');
    } finally {
      setBusy(false);
    }
  };

  const handleProbeWorker = async () => {
    setWorkerHealth('Vérification…');
    try {
      const res = await checkWorkerPublic(workerUrl);
      setWorkerHealth(
        res.healthOk
          ? `Worker Cloudflare en ligne (${res.protocol || 'V3.1'})`
          : `Worker HTTP ${res.healthStatus}`
      );
    } catch {
      setWorkerHealth('Worker injoignable (vérifiez votre connexion Internet)');
    }
  };

  return (
    <div className="pt-safe pb-safe flex min-h-dvh items-center justify-center bg-slate-950 p-3 sm:p-4 text-slate-100">
      <div className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl sm:p-8">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt={DISPLAY_APP_NAME}
              className="h-12 w-12 shrink-0 rounded-xl border border-slate-700 object-cover shadow-md"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold text-white sm:text-lg">{DISPLAY_APP_NAME}</h1>
                <span className="rounded bg-blue-950 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-300">
                  {APP_VERSION}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Activation AppForge V3.1 requise · Product ID : <code className="font-mono text-blue-300">{CANONICAL_PRODUCT_ID}</code>
              </p>
            </div>
          </div>
          <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" />
        </div>

        <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-800 p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setTab('license');
              setError('');
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
              tab === 'license' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-300 hover:text-white'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" /> Clé de licence
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('trial');
              setError('');
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 transition ${
              tab === 'trial' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-300 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" /> Essai gratuit 7 jours
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-800/80 bg-rose-950/60 p-3 text-xs text-rose-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {tab === 'license' ? (
          <form onSubmit={(e) => void handleActivateKey(e)} className="mt-5 space-y-4">
            <p className="text-xs leading-relaxed text-slate-300">
              Saisissez votre clé commerciale ou votre clé <code className="font-mono text-amber-300">OWNER MASTER</code> émise sur le Worker Cloudflare V3.1. Aucun accès libre hors ligne n’est autorisé sans activation validée.
            </p>
            <Field label="Clé d’activation (Licence ou OWNER MASTER)">
              <Input
                required
                autoFocus
                autoComplete="off"
                placeholder="Ex : AFG-XXXX-XXXX-XXXX ou OWNER-..."
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="border-slate-700 bg-slate-950 font-mono text-sm tracking-wider text-white"
              />
            </Field>
            <Button type="submit" variant="primary" className="w-full py-2.5" disabled={busy || !code.trim()}>
              <KeyRound className="h-4 w-4" />
              {busy ? 'Validation Cloudflare V3.1…' : 'Activer la licence'}
            </Button>
          </form>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-300 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-white">
                <Cloud className="h-4 w-4 text-blue-400" />
                Essai officiel géré par le Worker Cloudflare V3.1
              </div>
              <ul className="space-y-1 text-slate-400">
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Durée calculée côté serveur (7 jours / 168 h)
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Signatures ECDSA P-256 vérifiées au lancement
                </li>
                <li className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Aucun mode hors ligne libre sans activation préalable
                </li>
              </ul>
            </div>
            <Button type="button" variant="primary" className="w-full py-2.5" disabled={busy} onClick={() => void handleStartTrial()}>
              <Sparkles className="h-4 w-4" />
              {busy ? 'Activation de l’essai…' : 'Démarrer / Reprendre l’essai 7 jours'}
            </Button>
          </div>
        )}

        <div className="mt-6 border-t border-slate-800 pt-4 text-[11px] text-slate-400 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              ID d’installation : <code className="font-mono text-slate-300">{installationId.slice(0, 18)}…</code>
            </span>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(installationId);
                  setCopiedId(true);
                  setTimeout(() => setCopiedId(false), 2000);
                } catch {
                  // ignore
                }
              }}
              className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-slate-300 hover:bg-slate-800"
            >
              <Copy className="h-3 w-3" /> {copiedId ? 'Copié' : 'Copier ID'}
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="truncate font-mono text-slate-500">{workerUrl}</span>
            <button
              type="button"
              onClick={() => void handleProbeWorker()}
              className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300"
            >
              <RefreshCw className="h-3 w-3" /> Tester le serveur
            </button>
          </div>
          {workerHealth && <div className="text-emerald-400">{workerHealth}</div>}
        </div>
      </div>
    </div>
  );
}
