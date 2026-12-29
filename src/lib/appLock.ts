import { isValidPin4 } from '../domain/domain';

const APP_LOCK_KEY = 'appforge_app_lock_v1';
const APP_LOCK_SESSION_KEY = 'appforge_app_lock_unlocked_session_v1';

export interface AppLockConfig {
  enabled: boolean;
  pinSaltB64: string;
  pinHashB64: string;
  biometricEnabled: boolean;
  biometricCredIdB64?: string;
  lockOnResume: boolean;
  updatedAt: string;
  failedAttempts: number;
}

export interface AppLockMeta {
  enabled: boolean;
  biometricEnabled: boolean;
  lockOnResume: boolean;
  failedAttempts: number;
  updatedAt?: string;
}

function toB64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function fromB64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function readConfig(): AppLockConfig | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(APP_LOCK_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AppLockConfig>;
    if (!parsed || typeof parsed.enabled !== 'boolean' || !parsed.pinSaltB64 || !parsed.pinHashB64) {
      return null;
    }
    return {
      enabled: parsed.enabled,
      pinSaltB64: parsed.pinSaltB64,
      pinHashB64: parsed.pinHashB64,
      biometricEnabled: Boolean(parsed.biometricEnabled && parsed.biometricCredIdB64),
      biometricCredIdB64: parsed.biometricCredIdB64,
      lockOnResume: parsed.lockOnResume !== false,
      updatedAt: String(parsed.updatedAt || ''),
      failedAttempts: Number(parsed.failedAttempts) || 0,
    };
  } catch {
    return null;
  }
}

function writeConfig(cfg: AppLockConfig | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!cfg) {
      localStorage.removeItem(APP_LOCK_KEY);
    } else {
      localStorage.setItem(APP_LOCK_KEY, JSON.stringify(cfg));
    }
  } catch {
    // ignore storage quota failures
  }
}

async function hashPin(pin: string, salt: Uint8Array): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    throw new Error('WebCrypto est requis pour configurer le code PIN.');
  }
  const keyMat = await window.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(`appforge-lock:${pin}`),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as BufferSource,
      iterations: 150000,
      hash: 'SHA-256',
    },
    keyMat,
    256
  );
  return toB64(new Uint8Array(bits));
}

function getSafeRpId(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  const host = window.location.hostname;
  if (!host || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) return undefined;
  return host;
}

export function getAppLockMeta(): AppLockMeta {
  const cfg = readConfig();
  if (!cfg || !cfg.enabled) {
    return { enabled: false, biometricEnabled: false, lockOnResume: true, failedAttempts: 0 };
  }
  return {
    enabled: true,
    biometricEnabled: Boolean(cfg.biometricEnabled && cfg.biometricCredIdB64),
    lockOnResume: cfg.lockOnResume,
    failedAttempts: cfg.failedAttempts,
    updatedAt: cfg.updatedAt,
  };
}

export function isAppUnlockedThisSession(): boolean {
  if (typeof sessionStorage === 'undefined') return false;
  return sessionStorage.getItem(APP_LOCK_SESSION_KEY) === '1';
}

export function markAppUnlockedThisSession(unlocked: boolean): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    if (unlocked) {
      sessionStorage.setItem(APP_LOCK_SESSION_KEY, '1');
    } else {
      sessionStorage.removeItem(APP_LOCK_SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

export async function setupAppLockPin(pin: string, opts?: { lockOnResume?: boolean }): Promise<AppLockMeta> {
  if (!isValidPin4(pin)) {
    throw new Error('Le code PIN doit comporter exactement 4 chiffres.');
  }
  const existing = readConfig();
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const pinHashB64 = await hashPin(pin, salt);
  const next: AppLockConfig = {
    enabled: true,
    pinSaltB64: toB64(salt),
    pinHashB64,
    biometricEnabled: existing?.biometricEnabled ?? false,
    biometricCredIdB64: existing?.biometricCredIdB64,
    lockOnResume: opts?.lockOnResume ?? existing?.lockOnResume ?? true,
    updatedAt: new Date().toISOString(),
    failedAttempts: 0,
  };
  writeConfig(next);
  markAppUnlockedThisSession(true);
  return getAppLockMeta();
}

export async function verifyAppLockPin(pin: string): Promise<boolean> {
  if (!isValidPin4(pin)) return false;
  const cfg = readConfig();
  if (!cfg || !cfg.enabled) return true;
  const computed = await hashPin(pin, fromB64(cfg.pinSaltB64));
  if (computed === cfg.pinHashB64) {
    if (cfg.failedAttempts !== 0) {
      writeConfig({ ...cfg, failedAttempts: 0 });
    }
    markAppUnlockedThisSession(true);
    return true;
  }
  writeConfig({ ...cfg, failedAttempts: cfg.failedAttempts + 1 });
  return false;
}

export async function enableAppLockBiometric(displayName = 'Propriétaire AppForge'): Promise<AppLockMeta> {
  const cfg = readConfig();
  if (!cfg || !cfg.enabled) {
    throw new Error('Configurez d’abord un code PIN à 4 chiffres.');
  }
  if (typeof window === 'undefined' || typeof window.PublicKeyCredential === 'undefined' || !navigator.credentials?.create) {
    throw new Error('Biométrie non disponible dans ce navigateur / WebView.');
  }
  const available = await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false);
  if (!available) {
    throw new Error('Aucun capteur biométrique plateforme détecté dans cet environnement. Le code PIN 4 chiffres reste actif.');
  }
  const rpId = getSafeRpId();
  const challenge = window.crypto.getRandomValues(new Uint8Array(32));
  const userId = new Uint8Array(await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode('appforge-applock-user')));
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: challenge as BufferSource,
      rp: { name: 'AppForge Studio Business Ultimate', ...(rpId ? { id: rpId } : {}) },
      user: {
        id: userId as BufferSource,
        name: 'owner@appforge.local',
        displayName,
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'preferred',
        residentKey: 'preferred',
      },
      timeout: 60000,
      attestation: 'none',
    },
  })) as PublicKeyCredential | null;

  if (!cred?.rawId) {
    throw new Error('Enregistrement biométrique annulé.');
  }

  writeConfig({
    ...cfg,
    biometricEnabled: true,
    biometricCredIdB64: toB64(new Uint8Array(cred.rawId)),
    updatedAt: new Date().toISOString(),
  });
  return getAppLockMeta();
}

export async function disableAppLockBiometric(): Promise<AppLockMeta> {
  const cfg = readConfig();
  if (!cfg) return getAppLockMeta();
  writeConfig({
    ...cfg,
    biometricEnabled: false,
    biometricCredIdB64: undefined,
    updatedAt: new Date().toISOString(),
  });
  return getAppLockMeta();
}

export async function unlockAppWithBiometric(): Promise<boolean> {
  const cfg = readConfig();
  if (!cfg || !cfg.enabled || !cfg.biometricEnabled || !cfg.biometricCredIdB64) {
    throw new Error('Biométrie non activée. Saisissez votre code PIN à 4 chiffres.');
  }
  const rpId = getSafeRpId();
  const challenge = window.crypto.getRandomValues(new Uint8Array(32));
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: challenge as BufferSource,
      ...(rpId ? { rpId } : {}),
      allowCredentials: [
        {
          type: 'public-key',
          id: fromB64(cfg.biometricCredIdB64) as BufferSource,
        },
      ],
      userVerification: 'preferred',
      timeout: 60000,
    },
  });
  if (!assertion) return false;
  if (cfg.failedAttempts !== 0) {
    writeConfig({ ...cfg, failedAttempts: 0 });
  }
  markAppUnlockedThisSession(true);
  return true;
}

export function setAppLockOnResume(enabled: boolean): AppLockMeta {
  const cfg = readConfig();
  if (!cfg) return getAppLockMeta();
  writeConfig({ ...cfg, lockOnResume: enabled, updatedAt: new Date().toISOString() });
  return getAppLockMeta();
}

export function disableAppLock(): AppLockMeta {
  writeConfig(null);
  markAppUnlockedThisSession(false);
  return getAppLockMeta();
}
