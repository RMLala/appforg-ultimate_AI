import { CANONICAL_PRODUCT_ID, DEFAULT_WORKER_URL, trialDurationLabel } from '../domain/domain';
import type { LicenseMode } from '../types';

const INSTALLATION_ID_KEY = 'appforge_v31_installation_id';
const ACTIVATION_STATE_KEY = 'appforge_v31_activation_v1';
const PUBLIC_KEY_CACHE_KEY = 'appforge_v31_pubkey_v1';
const OFFLINE_GRACE_MS = 72 * 3600 * 1000; // Max 72h grace only for already-activated offline devices

export interface V31ActivationState {
  active: boolean;
  kind: 'trial' | 'license';
  productId: string;
  installationId: string;
  workerUrl: string;
  licenseId?: string;
  plan: string;
  licenseMode: LicenseMode;
  ownerMaster: boolean;
  customerName?: string;
  customerEmail?: string;
  startedAt?: string | null;
  expiresAt?: string | null;
  proofToken: string;
  cloudToken?: string;
  cloudEnabled: boolean;
  cloudMaxBytes: number;
  cloudRequestsDay: number;
  features: string[];
  lastVerifiedAt: string;
  offlineGrace?: boolean;
  serverMessage?: string;
}

export function getOrCreateInstallationId(): string {
  if (typeof localStorage === 'undefined') return '00000000-0000-4000-8000-000000000001';
  const existing = localStorage.getItem(INSTALLATION_ID_KEY);
  if (existing && existing.trim().length >= 16) return existing.trim();
  const generated =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `afg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    localStorage.setItem(INSTALLATION_ID_KEY, generated);
  } catch {
    // ignore storage errors
  }
  return generated;
}

function getDeviceName(): string {
  if (typeof navigator === 'undefined') return 'AppForge Client';
  const ua = navigator.userAgent || '';
  if (/android/i.test(ua)) return 'Android (Capacitor / PWA)';
  if (/iphone|ipad|ipod/i.test(ua)) return 'iOS / iPadOS';
  if (/windows/i.test(ua)) return 'Windows Desktop / Web';
  if (/macintosh|mac os/i.test(ua)) return 'macOS / Web';
  if (/linux/i.test(ua)) return 'Linux Desktop / Web';
  return 'Navigateur Web';
}

export function loadStoredActivation(): V31ActivationState | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(ACTIVATION_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<V31ActivationState>;
    if (!parsed || typeof parsed !== 'object' || !parsed.active || !parsed.installationId) {
      return null;
    }
    return parsed as V31ActivationState;
  } catch {
    return null;
  }
}

export function saveStoredActivation(next: V31ActivationState | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!next) {
      localStorage.removeItem(ACTIVATION_STATE_KEY);
    } else {
      localStorage.setItem(ACTIVATION_STATE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
}

export function isActivationLocallyExpired(act: Pick<V31ActivationState, 'expiresAt'>): boolean {
  if (!act.expiresAt) return false;
  const ts = Date.parse(act.expiresAt);
  if (!Number.isFinite(ts)) return false;
  return ts <= Date.now();
}

export function formatRemainingTime(expiresAt?: string | null): string {
  if (!expiresAt) return 'À vie (sans expiration)';
  const end = Date.parse(expiresAt);
  if (!Number.isFinite(end)) return '—';
  const diff = end - Date.now();
  if (diff <= 0) return 'Expirée';
  const totalHours = Math.floor(diff / 3600000);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  if (days >= 1) return `${days} j ${hours} h restants`;
  return `${Math.max(1, totalHours)} h restantes`;
}

function normalizeWorkerUrl(url?: string): string {
  const cleaned = String(url || DEFAULT_WORKER_URL).trim().replace(/\/$/, '');
  return cleaned || DEFAULT_WORKER_URL;
}

async function fetchWorkerConfigPublicKey(workerUrl: string): Promise<JsonWebKey | null> {
  try {
    const res = await fetch(`${normalizeWorkerUrl(workerUrl)}/v1/config`, { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { publicKey?: JsonWebKey };
      if (json?.publicKey && typeof localStorage !== 'undefined') {
        localStorage.setItem(PUBLIC_KEY_CACHE_KEY, JSON.stringify(json.publicKey));
        return json.publicKey;
      }
    }
  } catch {
    // fallback to cache
  }
  if (typeof localStorage !== 'undefined') {
    try {
      const cached = localStorage.getItem(PUBLIC_KEY_CACHE_KEY);
      if (cached) return JSON.parse(cached) as JsonWebKey;
    } catch {
      // ignore
    }
  }
  return null;
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const b64 = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export async function verifySignedJwtIfPresent(token: string, workerUrl: string): Promise<boolean> {
  const parts = token.split('.');
  if (parts.length !== 3) return true; // Non-JWT proof token managed server-side via /v1/status
  if (typeof crypto === 'undefined' || !crypto.subtle) return true;
  const jwk = await fetchWorkerConfigPublicKey(workerUrl);
  if (!jwk) return false;
  try {
    const key = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );
    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const sig = base64UrlToUint8Array(parts[2]);
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      sig.buffer as ArrayBuffer,
      data.buffer as ArrayBuffer
    );
  } catch {
    return false;
  }
}

function extractProofToken(raw: Record<string, unknown>): string {
  const candidates = [raw.token, raw.proof, raw.licenseToken, raw.signedLicense, raw.certificate, raw.jwt];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim().length > 0) return c.trim();
  }
  return '';
}

function normalizeServerActivationResponse(
  raw: Record<string, unknown>,
  fallbackKind: 'trial' | 'license',
  workerUrl: string,
  installationId: string,
  productId: string
): V31ActivationState {
  const licObj = (raw.license && typeof raw.license === 'object' ? raw.license : {}) as Record<string, unknown>;
  const trialObj = (raw.trial && typeof raw.trial === 'object' ? raw.trial : {}) as Record<string, unknown>;
  const cloudObj = (raw.cloud && typeof raw.cloud === 'object'
    ? raw.cloud
    : licObj.cloud && typeof licObj.cloud === 'object'
      ? licObj.cloud
      : {}) as Record<string, unknown>;

  const modeRaw = String(raw.licenseMode || licObj.licenseMode || raw.mode || 'individual');
  const licenseMode: LicenseMode =
    modeRaw === 'owner_master' || raw.ownerMaster === true
      ? 'owner_master'
      : modeRaw === 'collaborative'
        ? 'collaborative'
        : 'individual';

  const startedAt = String(raw.startedAt || trialObj.startedAt || licObj.startedAt || licObj.createdAt || '') || null;
  const expiresAt = String(raw.expiresAt || trialObj.expiresAt || licObj.expiresAt || '') || null;
  const kind: 'trial' | 'license' =
    raw.kind === 'trial' || raw.trial ? 'trial' : raw.kind === 'license' || raw.license ? 'license' : fallbackKind;

  const planRaw = String(raw.plan || licObj.plan || (kind === 'trial' ? 'essai 7 jours' : 'annual'));
  const plan =
    kind === 'trial'
      ? trialDurationLabel({ startedAt, expiresAt })
      : planRaw;

  const proofToken = extractProofToken(raw) || extractProofToken(licObj) || extractProofToken(trialObj) || `srv-${installationId}`;

  const featuresRaw = raw.features || licObj.features;
  const features = Array.isArray(featuresRaw) ? featuresRaw.map((x) => String(x)) : [];

  return {
    active: true,
    kind,
    productId: String(raw.productId || licObj.productId || trialObj.productId || productId).toUpperCase(),
    installationId,
    workerUrl: normalizeWorkerUrl(workerUrl),
    licenseId: String(raw.licenseId || licObj.id || raw.id || '') || undefined,
    plan,
    licenseMode,
    ownerMaster: Boolean(raw.ownerMaster || licenseMode === 'owner_master' || planRaw === 'owner'),
    customerName: String(raw.customerName || licObj.customerName || '') || undefined,
    customerEmail: String(raw.customerEmail || licObj.customerEmail || '') || undefined,
    startedAt,
    expiresAt,
    proofToken,
    cloudToken: String(raw.cloudToken || cloudObj.token || licObj.cloudToken || '') || undefined,
    cloudEnabled: Boolean(cloudObj.enabled ?? raw.cloudEnabled ?? (kind === 'license' || Boolean(startedAt))),
    cloudMaxBytes: Number(cloudObj.maxBytes || raw.cloudMaxBytes || (kind === 'trial' ? 5 * 1024 * 1024 : 100 * 1024 * 1024)),
    cloudRequestsDay: Number(cloudObj.requestsDay || raw.cloudRequestsDay || (kind === 'trial' ? 1000 : 10000)),
    features,
    lastVerifiedAt: new Date().toISOString(),
    offlineGrace: false,
  };
}

export async function startTrialV31(
  workerUrl = DEFAULT_WORKER_URL,
  productId = CANONICAL_PRODUCT_ID
): Promise<V31ActivationState> {
  const installationId = getOrCreateInstallationId();
  const base = normalizeWorkerUrl(workerUrl);
  const res = await fetch(`${base}/v1/trial`, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      productId: productId.trim().toUpperCase(),
      installationId,
      deviceName: getDeviceName(),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || data.active === false) {
    throw new Error(String(data.error || `Impossible de démarrer l’essai (${res.status}).`));
  }
  const state = normalizeServerActivationResponse(data, 'trial', base, installationId, productId);
  const sigOk = await verifySignedJwtIfPresent(state.proofToken, base);
  if (!sigOk) {
    throw new Error('Signature cryptographique du certificat d’essai invalide.');
  }
  if (isActivationLocallyExpired(state)) {
    throw new Error('Votre période d’essai est arrivée à expiration sur cet appareil. Saisissez une clé de licence.');
  }
  saveStoredActivation(state);
  return state;
}

export async function activateLicenseV31(
  code: string,
  workerUrl = DEFAULT_WORKER_URL,
  productId = CANONICAL_PRODUCT_ID
): Promise<V31ActivationState> {
  const trimmedCode = code.trim();
  if (!trimmedCode) {
    throw new Error('Saisissez votre clé de licence ou clé OWNER MASTER.');
  }
  const installationId = getOrCreateInstallationId();
  const base = normalizeWorkerUrl(workerUrl);
  const res = await fetch(`${base}/v1/activate`, {
    method: 'POST',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      productId: productId.trim().toUpperCase(),
      code: trimmedCode,
      licenseKey: trimmedCode,
      installationId,
      deviceName: getDeviceName(),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || data.active === false) {
    throw new Error(String(data.error || `Clé de licence refusée par le serveur (${res.status}).`));
  }
  const state = normalizeServerActivationResponse(data, 'license', base, installationId, productId);
  const sigOk = await verifySignedJwtIfPresent(state.proofToken, base);
  if (!sigOk) {
    throw new Error('Signature cryptographique de la licence invalide.');
  }
  if (isActivationLocallyExpired(state)) {
    throw new Error('Cette licence est expirée.');
  }
  saveStoredActivation(state);
  return state;
}

export async function verifyActivationAtLaunch(
  workerUrl = DEFAULT_WORKER_URL
): Promise<{ valid: boolean; state: V31ActivationState | null; reason?: string }> {
  const stored = loadStoredActivation();
  if (!stored || !stored.active) {
    return { valid: false, state: null, reason: 'Activation requise au lancement (essai 7 jours ou clé de licence).' };
  }

  if (isActivationLocallyExpired(stored)) {
    saveStoredActivation(null);
    return {
      valid: false,
      state: null,
      reason:
        stored.kind === 'trial'
          ? 'Votre essai de 7 jours est expiré. Activez une clé de licence pour continuer.'
          : 'Votre licence a expiré. Veuillez la renouveler.',
    };
  }

  const sigOk = await verifySignedJwtIfPresent(stored.proofToken, stored.workerUrl || workerUrl);
  if (!sigOk) {
    saveStoredActivation(null);
    return { valid: false, state: null, reason: 'Preuve locale corrompue : réactivation en ligne requise.' };
  }

  const base = normalizeWorkerUrl(stored.workerUrl || workerUrl);
  try {
    const res = await fetch(`${base}/v1/status`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        ...(stored.proofToken ? { Authorization: `Bearer ${stored.proofToken}` } : {}),
      },
      body: JSON.stringify({
        productId: stored.productId || CANONICAL_PRODUCT_ID,
        installationId: stored.installationId,
        token: stored.proofToken,
        certificate: stored.proofToken,
        licenseId: stored.licenseId,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (res.ok && data.active !== false && !data.invalid && !data.revoked) {
      const refreshed = normalizeServerActivationResponse(
        { ...stored, ...data, kind: stored.kind, proofToken: extractProofToken(data) || stored.proofToken },
        stored.kind,
        base,
        stored.installationId,
        stored.productId || CANONICAL_PRODUCT_ID
      );
      refreshed.proofToken = extractProofToken(data) || stored.proofToken;
      saveStoredActivation(refreshed);
      return { valid: true, state: refreshed };
    }
    if (data.invalid || data.revoked || data.active === false) {
      const msg = String(data.error || 'Licence révoquée, expirée ou invalide sur Cloudflare D1.');
      saveStoredActivation(null);
      return { valid: false, state: null, reason: msg };
    }
  } catch {
    // Offline fallback ONLY for already-activated, unexpired licenses within grace window (no free offline mode!)
    const lastMs = Date.parse(stored.lastVerifiedAt || '');
    if (Number.isFinite(lastMs) && Date.now() - lastMs <= OFFLINE_GRACE_MS && !isActivationLocallyExpired(stored)) {
      return {
        valid: true,
        state: { ...stored, offlineGrace: true, serverMessage: 'Mode hors ligne temporaire — revalidation Worker en attente' },
      };
    }
    return {
      valid: false,
      state: null,
      reason: 'Connexion au Worker Cloudflare V3.1 requise pour revalider votre licence.',
    };
  }

  return {
    valid: true,
    state: stored,
  };
}
