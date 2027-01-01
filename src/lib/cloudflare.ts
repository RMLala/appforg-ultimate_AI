import type {
  CfApp,
  CfAppPolicy,
  CfCloudEntitlements,
  CfDevice,
  CfLicense,
  CfSession,
  CfTrial,
  LicenseMode,
  LicenseRecord,
} from '../types';
import { CANONICAL_PRODUCT_ID, DEFAULT_WORKER_URL, isValidSafeUrl } from '../domain/domain';

const TIMEOUT_MS = 12000;

export class CloudflareError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'CloudflareError';
    this.status = status;
  }
}

function baseUrl(workerUrl: string): string {
  const cleaned = String(workerUrl || DEFAULT_WORKER_URL).trim().replace(/\/$/, '');
  if (!isValidSafeUrl(cleaned)) {
    throw new CloudflareError('URL du Worker Cloudflare invalide (http/https requis).');
  }
  return cleaned;
}

function buildAuthHeaders(session: CfSession): Record<string, string> {
  const headers: Record<string, string> = {};
  if (session.mode === 'bearer' && session.bearerToken.trim()) {
    headers['Authorization'] = `Bearer ${session.bearerToken.trim()}`;
  } else if (session.mode === 'owner_master' && session.ownerToken.trim() && session.installationId.trim()) {
    headers['X-AppForge-Owner-Token'] = session.ownerToken.trim();
    headers['X-AppForge-Installation-ID'] = session.installationId.trim();
  }
  return headers;
}

async function cfFetch<T>(
  workerUrl: string,
  path: string,
  init: RequestInit = {},
  session?: CfSession
): Promise<{ ok: boolean; status: number; data: T | null; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const authHeaders = session ? buildAuthHeaders(session) : {};
    const res = await fetch(`${baseUrl(workerUrl)}${path}`, {
      ...init,
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...authHeaders,
        ...(init.headers || {}),
      },
    });
    const rawText = await res.text();
    let parsed: T | null = null;
    try {
      parsed = rawText ? (JSON.parse(rawText) as T) : null;
    } catch {
      parsed = null;
    }
    return { ok: res.ok, status: res.status, data: parsed, rawText };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new CloudflareError(`Délai dépassé (${TIMEOUT_MS / 1000} s) lors de la connexion au Worker Cloudflare.`);
    }
    throw new CloudflareError(`Worker Cloudflare injoignable : ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

function assertAuthSession(session: CfSession) {
  if (session.mode === 'bearer' && !session.bearerToken.trim()) {
    throw new CloudflareError('Renseignez le jeton administrateur (conservé en mémoire uniquement).');
  }
  if (session.mode === 'owner_master' && (!session.ownerToken.trim() || !session.installationId.trim())) {
    throw new CloudflareError('Renseignez le jeton OWNER MASTER et l’identifiant d’installation.');
  }
  if (session.mode === 'none') {
    throw new CloudflareError('Connectez-vous au Worker avec un jeton administrateur ou OWNER MASTER (en mémoire d’onglet uniquement).');
  }
}

function extractError(data: unknown, rawText: string, status: number): string {
  if (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string') {
    return (data as { error: string }).error;
  }
  if (status === 401 || status === 403) return `Accès refusé par le Worker (HTTP ${status}). Vérifiez le jeton ou la licence OWNER MASTER.`;
  return `Erreur Worker (HTTP ${status}) : ${rawText.slice(0, 180)}`;
}

// ---------- Normalizers (supports camelCase & D1 snake_case payloads across all Worker versions) ----------
function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function strVal(obj: Record<string, unknown>, ...keys: string[]): string {
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  }
  return '';
}

function optBoolVal(obj: Record<string, unknown>, ...keys: string[]): boolean | undefined {
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === 'boolean') return val;
    if (val === 1 || val === '1' || val === 'true') return true;
    if (val === 0 || val === '0' || val === 'false') return false;
  }
  return undefined;
}

function optNumVal(obj: Record<string, unknown>, ...keys: string[]): number | undefined {
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) return Number(val);
  }
  return undefined;
}

function parseIsoDateVal(obj: Record<string, unknown>, ...keys: string[]): string {
  for (const k of keys) {
    const val = obj[k];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      const ms = val < 1e12 ? val * 1000 : val;
      const dt = new Date(ms);
      if (!Number.isNaN(dt.getTime())) return dt.toISOString();
    }
    if (typeof val === 'string') {
      const s = val.trim();
      if (!s) continue;
      if (/^\d{10,13}$/.test(s)) {
        const num = Number(s);
        const ms = num < 1e12 ? num * 1000 : num;
        const dt = new Date(ms);
        if (!Number.isNaN(dt.getTime())) return dt.toISOString();
      }
      // Normalize SQLite datetime("YYYY-MM-DD HH:MM:SS") -> ISO UTC
      if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?/.test(s)) {
        const isoCandidate = `${s.replace(' ', 'T')}${s.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(s) ? '' : 'Z'}`;
        const dt = new Date(isoCandidate);
        if (!Number.isNaN(dt.getTime())) return dt.toISOString();
      }
      return s;
    }
  }
  return '';
}

function unwrapArray(data: unknown, keys: string[]): unknown[] {
  if (Array.isArray(data)) return data;
  const obj = asRecord(data);
  for (const k of keys) {
    if (Array.isArray(obj[k])) return obj[k] as unknown[];
  }
  if (obj.data && typeof obj.data === 'object') {
    const inner = asRecord(obj.data);
    if (Array.isArray(obj.data)) return obj.data;
    for (const k of keys) {
      if (Array.isArray(inner[k])) return inner[k] as unknown[];
    }
  }
  return [];
}

function normalizeLicenseMode(raw: unknown, plan: string, ownerMaster?: boolean): LicenseMode {
  const s = String(raw || '').toLowerCase();
  const p = String(plan || '').toLowerCase();
  if (ownerMaster || s === 'owner_master' || p === 'owner' || p === 'owner_master') return 'owner_master';
  if (s === 'collaborative' || s === 'collab' || s === 'workspace') return 'collaborative';
  return 'individual';
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isMaskedLicenseCode(value?: string | null): boolean {
  const s = String(value || '').trim();
  if (!s) return true;
  if (s.includes('…') || s.includes('...') || s.includes('*') || s.includes('•')) return true;
  if (/^CF-(D1|SYNC)-/i.test(s)) return true;
  return false;
}

export function extractPlainCfCode(
  obj: Record<string, unknown>,
  id: string,
  codePrefix?: string
): string | undefined {
  const candidates = [
    'code',
    'licenseCode',
    'license_code',
    'licenseKey',
    'license_key',
    'activationCode',
    'activation_code',
    'rawCode',
    'raw_code',
    'plainCode',
    'plain_code',
    'key',
  ];
  const prefixClean = (codePrefix || '').trim().toUpperCase();
  const idClean = (id || '').trim().toUpperCase();
  for (const field of candidates) {
    const rawVal = obj[field];
    if (typeof rawVal !== 'string') continue;
    const trimmed = rawVal.trim();
    if (!trimmed || isMaskedLicenseCode(trimmed)) continue;
    const upper = trimmed.toUpperCase();
    if (prefixClean && upper === prefixClean) continue;
    if (idClean && upper === idClean && UUID_RE.test(trimmed)) continue;
    return trimmed;
  }
  return undefined;
}

export function resolveVisibleCfCode(
  lic: Pick<CfLicense, 'id' | 'productId' | 'code' | 'codePrefix'>,
  issuedCfCodes: Record<string, string> = {},
  localLicenses: Array<Pick<LicenseRecord, 'cfLicenseId' | 'licenseKey' | 'productCode'>> = []
): string | undefined {
  if (lic.code && !isMaskedLicenseCode(lic.code)) {
    return lic.code.trim();
  }
  const stored = issuedCfCodes[lic.id];
  if (stored && !isMaskedLicenseCode(stored)) {
    return stored.trim();
  }
  const exactLocal = localLicenses.find(
    (l) => l.cfLicenseId === lic.id && !isMaskedLicenseCode(l.licenseKey)
  );
  if (exactLocal) {
    return exactLocal.licenseKey.trim();
  }
  const prefix = (lic.codePrefix || '').trim().toUpperCase();
  if (prefix.length >= 4) {
    const prefixMatches = localLicenses.filter(
      (l) => !isMaskedLicenseCode(l.licenseKey) && l.licenseKey.trim().toUpperCase().startsWith(prefix)
    );
    const pid = (lic.productId || '').trim().toUpperCase();
    const scopedMatches = pid
      ? prefixMatches.filter((l) => (l.productCode || '').trim().toUpperCase() === pid)
      : prefixMatches;
    const finalMatches = scopedMatches.length > 0 ? scopedMatches : prefixMatches;
    if (finalMatches.length === 1) {
      return finalMatches[0].licenseKey.trim();
    }
  }
  return undefined;
}

export function normalizeCfDevice(raw: unknown): CfDevice {
  const obj = asRecord(raw);
  return {
    ...obj,
    id: strVal(obj, 'id', 'device_id', 'deviceId') || undefined,
    deviceId: strVal(obj, 'deviceId', 'device_id', 'installationId', 'installation_id', 'id') || undefined,
    label: strVal(obj, 'label', 'deviceName', 'device_name', 'name', 'hostname') || undefined,
    deviceName: strVal(obj, 'deviceName', 'device_name', 'label', 'name') || undefined,
    platform: strVal(obj, 'platform', 'os') || undefined,
    appVersion: strVal(obj, 'appVersion', 'app_version', 'version') || undefined,
    activatedAt: strVal(obj, 'activatedAt', 'activated_at', 'createdAt', 'created_at') || undefined,
    lastSeenAt: strVal(obj, 'lastSeenAt', 'last_seen_at', 'updatedAt', 'updated_at') || undefined,
    ip: strVal(obj, 'ip', 'ipAddress', 'ip_address') || undefined,
  };
}

export function normalizeCfAppPolicy(raw: unknown, fallbackProductId = ''): CfAppPolicy {
  const obj = asRecord(raw);
  const nested = asRecord(obj.features || obj.policy);
  const src = Object.keys(nested).length > 0 ? { ...obj, ...nested } : obj;
  return {
    productId: (strVal(src, 'productId', 'product_id', 'id') || fallbackProductId).toUpperCase(),
    cloudEnabled: optBoolVal(src, 'cloudEnabled', 'cloud_enabled') ?? false,
    workspaceEnabled: optBoolVal(src, 'workspaceEnabled', 'workspace_enabled') ?? false,
    collaborationEnabled: optBoolVal(src, 'collaborationEnabled', 'collaboration_enabled') ?? false,
    maxUsers: Math.max(1, optNumVal(src, 'maxUsers', 'max_users') ?? 1),
    maxDevices: Math.max(1, optNumVal(src, 'maxDevices', 'max_devices') ?? 10),
    updatedAt: strVal(src, 'updatedAt', 'updated_at') || undefined,
  };
}

export function normalizeCfApp(raw: unknown): CfApp {
  const obj = asRecord(raw);
  const productId = strVal(obj, 'productId', 'product_id', 'appId', 'app_id', 'id').toUpperCase();
  const hasPolicyFields =
    obj.policy !== undefined ||
    obj.features !== undefined ||
    obj.cloudEnabled !== undefined ||
    obj.cloud_enabled !== undefined ||
    obj.collaborationEnabled !== undefined ||
    obj.collaboration_enabled !== undefined;
  const policy = hasPolicyFields ? normalizeCfAppPolicy(obj, productId) : undefined;
  return {
    productId,
    name: strVal(obj, 'name', 'appName', 'app_name', 'title') || productId,
    status: strVal(obj, 'status') || 'active',
    description: strVal(obj, 'description', 'notes') || undefined,
    createdAt: strVal(obj, 'createdAt', 'created_at') || undefined,
    updatedAt: strVal(obj, 'updatedAt', 'updated_at') || undefined,
    cloudEnabled: policy?.cloudEnabled ?? optBoolVal(obj, 'cloudEnabled', 'cloud_enabled'),
    workspaceEnabled: policy?.workspaceEnabled ?? optBoolVal(obj, 'workspaceEnabled', 'workspace_enabled'),
    collaborationEnabled: policy?.collaborationEnabled ?? optBoolVal(obj, 'collaborationEnabled', 'collaboration_enabled'),
    maxUsers: policy?.maxUsers ?? optNumVal(obj, 'maxUsers', 'max_users'),
    maxDevices: policy?.maxDevices ?? optNumVal(obj, 'maxDevices', 'max_devices'),
    policy,
    raw: obj,
  };
}

export function normalizeCfLicense(raw: unknown): CfLicense {
  const obj = asRecord(raw);
  const cloudObj = asRecord(obj.cloud);
  const plan = strVal(obj, 'plan', 'licenseType', 'license_type') || 'annual';
  const ownerMaster = optBoolVal(obj, 'ownerMaster', 'owner_master', 'isOwner', 'is_owner');
  const mode = normalizeLicenseMode(strVal(obj, 'licenseMode', 'license_mode', 'mode'), plan, ownerMaster);
  const rawDevices = Array.isArray(obj.devices) ? obj.devices : [];
  const devices = rawDevices.map(normalizeCfDevice);
  const activations =
    optNumVal(obj, 'activations', 'activationsCount', 'activations_count', 'deviceCount', 'device_count') ??
    (devices.length > 0 ? devices.length : 0);
  const id = strVal(obj, 'id', 'licenseId', 'license_id');
  const codePrefix = strVal(obj, 'codePrefix', 'code_prefix', 'keyPrefix', 'key_prefix', 'maskedCode') || undefined;
  const code = extractPlainCfCode(obj, id, codePrefix);

  return {
    id,
    productId: strVal(obj, 'productId', 'product_id', 'appId', 'app_id').toUpperCase(),
    ...(code ? { code } : {}),
    codePrefix,
    customerName: strVal(obj, 'customerName', 'customer_name', 'clientName', 'client_name', 'holderName') || 'Titulaire D1',
    customerEmail: strVal(obj, 'customerEmail', 'customer_email', 'email') || undefined,
    customerPhone: strVal(obj, 'customerPhone', 'customer_phone', 'phone', 'telephone') || undefined,
    status: strVal(obj, 'status') || 'active',
    plan,
    licenseMode: mode,
    maxDevices: Math.max(1, optNumVal(obj, 'maxDevices', 'max_devices') ?? 1),
    expiresAt:
      obj.expiresAt === null || obj.expires_at === null
        ? null
        : strVal(obj, 'expiresAt', 'expires_at') || null,
    paymentReference: strVal(obj, 'paymentReference', 'payment_reference', 'paymentRef', 'payment_ref') || undefined,
    createdAt: strVal(obj, 'createdAt', 'created_at', 'issuedAt', 'issued_at') || undefined,
    updatedAt: strVal(obj, 'updatedAt', 'updated_at') || undefined,
    activations,
    devices: devices.length > 0 ? devices : undefined,
    cloudEnabled: optBoolVal(obj, 'cloudEnabled', 'cloud_enabled') ?? optBoolVal(cloudObj, 'enabled'),
    cloudMaxBytes: optNumVal(obj, 'cloudMaxBytes', 'cloud_max_bytes', 'maxBytes') ?? optNumVal(cloudObj, 'maxBytes', 'max_bytes'),
    cloudRequestsDay:
      optNumVal(obj, 'cloudRequestsDay', 'cloud_requests_day', 'requestsDay') ?? optNumVal(cloudObj, 'requestsDay', 'requests_day'),
    revokeReason: strVal(obj, 'revokeReason', 'revoke_reason') || undefined,
    notes: strVal(obj, 'notes', 'note', 'comment') || undefined,
    raw: obj,
  };
}

export function normalizeCfTrial(raw: unknown): CfTrial {
  const base = asRecord(raw);
  const nestedTrial = asRecord(base.trial);
  const nestedMeta = asRecord(base.meta);
  const nestedData = asRecord(base.data);
  const nestedRecord = asRecord(base.record);
  const nestedRow = asRecord(base.row);
  const nestedInstall = asRecord(base.installation);
  const nestedDevice = asRecord(base.device);
  const nestedPayload = asRecord(base.payload);
  const nestedInfo = asRecord(base.info);
  const obj: Record<string, unknown> = {
    ...nestedInfo,
    ...nestedPayload,
    ...nestedDevice,
    ...nestedInstall,
    ...nestedRow,
    ...nestedRecord,
    ...nestedMeta,
    ...nestedData,
    ...nestedTrial,
    ...base,
  };

  const tryParseAnyDate = (val: unknown): string => {
    if (typeof val === 'number' && Number.isFinite(val) && val > 1e9 && val < 4e12) {
      const ms = val < 1e12 ? val * 1000 : val;
      const dt = new Date(ms);
      if (!Number.isNaN(dt.getTime()) && dt.getUTCFullYear() >= 2020 && dt.getUTCFullYear() <= 2100) {
        return dt.toISOString();
      }
    }
    if (typeof val === 'string') {
      const s = val.trim();
      if (!s) return '';
      if (/^\d{10,13}$/.test(s)) {
        const num = Number(s);
        const ms = num < 1e12 ? num * 1000 : num;
        const dt = new Date(ms);
        if (!Number.isNaN(dt.getTime()) && dt.getUTCFullYear() >= 2020 && dt.getUTCFullYear() <= 2100) {
          return dt.toISOString();
        }
      }
      if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?/.test(s)) {
        const isoCandidate = `${s.replace(' ', 'T')}${s.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(s) ? '' : 'Z'}`;
        const dt = new Date(isoCandidate);
        if (!Number.isNaN(dt.getTime())) return dt.toISOString();
      }
      if (/^\d{4}-\d{2}-\d{2}/.test(s) && !Number.isNaN(Date.parse(s))) {
        return s;
      }
      const dmy = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
      if (dmy) {
        return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
      }
    }
    return '';
  };

  let startedAt = parseIsoDateVal(
    obj,
    'startedAt',
    'started_at',
    'startsAt',
    'starts_at',
    'trialStartedAt',
    'trial_started_at',
    'trialStartsAt',
    'trial_starts_at',
    'trialStart',
    'trial_start',
    'trialFrom',
    'trial_from',
    'startAt',
    'start_at',
    'startDate',
    'start_date',
    'startedMs',
    'started_ms',
    'startMs',
    'start_ms',
    'beginsAt',
    'begins_at',
    'dateDebut',
    'date_debut',
    'debut',
    'activatedAt',
    'activated_at',
    'downloadedAt',
    'downloaded_at',
    'installedAt',
    'installed_at',
    'registeredAt',
    'registered_at',
    'firstLaunchAt',
    'first_launch_at',
    'firstSeenAt',
    'first_seen_at',
    'createdAt',
    'created_at',
    'issuedAt',
    'issued_at',
    'timestamp',
    'ts',
    'date'
  );
  let expiresAt = parseIsoDateVal(
    obj,
    'expiresAt',
    'expires_at',
    'expiryAt',
    'expiry_at',
    'expiryDate',
    'expiry_date',
    'expiresMs',
    'expires_ms',
    'trialExpiresAt',
    'trial_expires_at',
    'trialEndsAt',
    'trial_ends_at',
    'trialEnd',
    'trial_end',
    'trialUntil',
    'trial_until',
    'expireAt',
    'expire_at',
    'endAt',
    'end_at',
    'endsAt',
    'ends_at',
    'endDate',
    'end_date',
    'endMs',
    'end_ms',
    'dateFin',
    'date_fin',
    'fin',
    'validUntil',
    'valid_until',
    'validTo',
    'valid_to',
    'expires'
  );

  // Heuristic fallback scan for unexpected Worker key names (never fabricates dates)
  if (!startedAt || !expiresAt) {
    for (const [k, v] of Object.entries(obj)) {
      if (v === null || v === undefined || typeof v === 'object') continue;
      const lower = k.toLowerCase();
      if (!startedAt && /(start|begin|first|install|download|launch|creat|regist|activ|debut|from)/.test(lower) && !/expir|end|until/.test(lower)) {
        const candidate = tryParseAnyDate(v);
        if (candidate) startedAt = candidate;
      }
      if (!expiresAt && /(expir|end|until|valid|fin|stop|term)/.test(lower)) {
        const candidate = tryParseAnyDate(v);
        if (candidate) expiresAt = candidate;
      }
    }
  }

  // Last-resort start fallback: lastSeenAt / updatedAt only if key explicitly looks like a valid date
  if (!startedAt && !expiresAt) {
    const seen = parseIsoDateVal(obj, 'lastSeenAt', 'last_seen_at', 'updatedAt', 'updated_at');
    if (seen) startedAt = seen;
  }

  const durationHours = optNumVal(obj, 'durationHours', 'duration_hours', 'trialHours', 'trial_hours');
  const durationDays = optNumVal(obj, 'durationDays', 'duration_days', 'trialDays', 'trial_days');
  const hoursSpan = durationHours && durationHours > 0 ? durationHours : durationDays && durationDays > 0 ? durationDays * 24 : 168;

  // Support explicit remaining time returned by Worker
  if (!expiresAt) {
    const remHours = optNumVal(obj, 'remainingHours', 'remaining_hours', 'hoursRemaining', 'hours_remaining', 'hoursLeft', 'hours_left');
    const remDays = optNumVal(obj, 'remainingDays', 'remaining_days', 'daysRemaining', 'days_remaining', 'daysLeft', 'days_left');
    const remMs = remHours !== undefined ? remHours * 3600000 : remDays !== undefined ? remDays * 86400000 : NaN;
    if (Number.isFinite(remMs) && remMs >= 0) {
      expiresAt = new Date(Date.now() + remMs).toISOString();
    }
  }

  if (startedAt && !expiresAt) {
    const startMs = Date.parse(startedAt);
    if (Number.isFinite(startMs)) {
      expiresAt = new Date(startMs + hoursSpan * 3600000).toISOString();
    }
  } else if (!startedAt && expiresAt) {
    const endMs = Date.parse(expiresAt);
    if (Number.isFinite(endMs)) {
      startedAt = new Date(endMs - hoursSpan * 3600000).toISOString();
    }
  }

  const trialCount = optNumVal(
    obj,
    'trialCount',
    'trial_count',
    'activeCount',
    'active_count',
    'activeTrials',
    'active_trials',
    'count',
    'totalTrials',
    'total_trials',
    'downloads',
    'downloadCount',
    'download_count',
    'installations',
    'installationCount',
    'installation_count'
  );

  return {
    ...obj,
    productId: strVal(obj, 'productId', 'product_id', 'appId', 'app_id', 'code', 'product').toUpperCase(),
    installationHash:
      strVal(
        obj,
        'installationHash',
        'installation_hash',
        'installationId',
        'installation_id',
        'deviceId',
        'device_id',
        'machineId',
        'machine_id',
        'hash',
        'id'
      ) || undefined,
    deviceName:
      strVal(
        obj,
        'deviceName',
        'device_name',
        'hostname',
        'label',
        'deviceLabel',
        'device_label',
        'platform',
        'appVersion',
        'app_version'
      ) || undefined,
    startedAt: startedAt || undefined,
    expiresAt: expiresAt || undefined,
    status: strVal(obj, 'status', 'state', 'trialStatus', 'trial_status') || 'active',
    ...(trialCount !== undefined ? { trialCount } : {}),
  };
}

// ---------- Public endpoints ----------
export async function checkWorkerPublic(workerUrl: string): Promise<{
  healthOk: boolean;
  healthStatus: number;
  service?: string;
  serverTime?: string;
  configOk: boolean;
  configStatus: number;
  protocol?: string;
  publicKeyPreview?: string;
  rawConfig: string;
}> {
  const [health, cfg] = await Promise.all([
    cfFetch<{ ok?: boolean; service?: string; time?: string }>(workerUrl, '/health'),
    cfFetch<{ protocol?: string; publicKey?: unknown }>(workerUrl, '/v1/config'),
  ]);
  const pk = cfg.data?.publicKey;
  const pkStr = typeof pk === 'string' ? pk : pk ? JSON.stringify(pk) : '';
  return {
    healthOk: health.ok,
    healthStatus: health.status,
    service: health.data?.service,
    serverTime: health.data?.time,
    configOk: cfg.ok,
    configStatus: cfg.status,
    protocol: cfg.data?.protocol,
    publicKeyPreview: pkStr ? `${pkStr.slice(0, 48)}${pkStr.length > 48 ? '…' : ''}` : undefined,
    rawConfig: cfg.rawText.slice(0, 2000),
  };
}

// ---------- Authenticated Admin V3 / V3.1 endpoints ----------
export async function fetchCfApps(session: CfSession): Promise<CfApp[]> {
  assertAuthSession(session);
  const res = await cfFetch<unknown>(session.workerUrl, '/admin/apps', { method: 'GET' }, session);
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  return unwrapArray(res.data, ['apps', 'products', 'items', 'records', 'results']).map(normalizeCfApp);
}

export async function createCfApp(
  session: CfSession,
  payload: { productId: string; name: string; description?: string }
): Promise<unknown> {
  assertAuthSession(session);
  const res = await cfFetch(
    session.workerUrl,
    '/admin/apps',
    { method: 'POST', body: JSON.stringify(payload) },
    session
  );
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  return res.data;
}

export async function fetchCfAppPolicy(session: CfSession, productId: string): Promise<CfAppPolicy> {
  assertAuthSession(session);
  const res = await cfFetch<unknown>(
    session.workerUrl,
    `/admin/apps/${encodeURIComponent(productId.toUpperCase())}/features`,
    { method: 'GET' },
    session
  );
  if (!res.ok || !res.data) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  return normalizeCfAppPolicy(res.data, productId.toUpperCase());
}

export async function updateCfAppPolicy(session: CfSession, policy: Omit<CfAppPolicy, 'updatedAt'>): Promise<CfAppPolicy> {
  assertAuthSession(session);
  const res = await cfFetch<unknown>(
    session.workerUrl,
    `/admin/apps/${encodeURIComponent(policy.productId.toUpperCase())}/features`,
    {
      method: 'PUT',
      body: JSON.stringify({
        cloudEnabled: policy.cloudEnabled,
        workspaceEnabled: policy.workspaceEnabled,
        collaborationEnabled: policy.collaborationEnabled,
        maxUsers: policy.maxUsers,
        maxDevices: policy.maxDevices,
      }),
    },
    session
  );
  if (!res.ok || !res.data) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  return normalizeCfAppPolicy(res.data, policy.productId.toUpperCase());
}

export async function registerAppInCloudflareAdmin(
  session: CfSession,
  payload: {
    productId: string;
    name: string;
    description?: string;
    cloudEnabled: boolean;
    workspaceEnabled: boolean;
    collaborationEnabled: boolean;
    maxUsers: number;
    maxDevices: number;
  }
): Promise<{ productId: string; alreadyExisted: boolean; policy: CfAppPolicy }> {
  assertAuthSession(session);
  const normalizedId = payload.productId.trim().toUpperCase();
  let alreadyExisted = false;
  try {
    await createCfApp(session, {
      productId: normalizedId,
      name: payload.name.trim() || normalizedId,
      description: payload.description?.trim() || undefined,
    });
  } catch (err) {
    const cfErr = err instanceof CloudflareError ? err : null;
    const msg = (cfErr?.message || (err instanceof Error ? err.message : '')).toLowerCase();
    if (cfErr?.status === 409 || msg.includes('exist') || msg.includes('déjà') || msg.includes('duplicate')) {
      alreadyExisted = true;
    } else {
      throw err;
    }
  }
  const policy = await updateCfAppPolicy(session, {
    productId: normalizedId,
    cloudEnabled: payload.cloudEnabled,
    workspaceEnabled: payload.workspaceEnabled,
    collaborationEnabled: payload.collaborationEnabled,
    maxUsers: Math.min(100, Math.max(1, Math.round(payload.maxUsers) || 1)),
    maxDevices: Math.min(10, Math.max(1, Math.round(payload.maxDevices) || 3)),
  });
  return { productId: normalizedId, alreadyExisted, policy };
}

export async function fetchCfLicenses(session: CfSession, productId?: string): Promise<CfLicense[]> {
  assertAuthSession(session);
  const params = new URLSearchParams();
  if (productId && productId.trim()) params.set('productId', productId.trim().toUpperCase());
  params.set('limit', '500');
  const qs = `?${params.toString()}`;
  const res = await cfFetch<unknown>(session.workerUrl, `/admin/licenses${qs}`, { method: 'GET' }, session);
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  return unwrapArray(res.data, ['licenses', 'items', 'records', 'results']).map(normalizeCfLicense);
}

export async function fetchCfLicenseDetail(session: CfSession, licenseId: string): Promise<CfLicense> {
  assertAuthSession(session);
  const id = encodeURIComponent(licenseId);
  const res = await cfFetch<unknown>(session.workerUrl, `/admin/licenses/${id}`, { method: 'GET' }, session);
  if (!res.ok || !res.data) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  const wrapper = asRecord(res.data);
  const core = wrapper.license || wrapper.item || wrapper.data || res.data;
  const normalized = normalizeCfLicense(core);

  if (Array.isArray(wrapper.devices) && (!normalized.devices || normalized.devices.length === 0)) {
    normalized.devices = wrapper.devices.map(normalizeCfDevice);
  }
  if (wrapper.cloud && typeof wrapper.cloud === 'object') {
    const c = asRecord(wrapper.cloud);
    normalized.cloudEnabled = optBoolVal(c, 'enabled') ?? normalized.cloudEnabled;
    normalized.cloudMaxBytes = optNumVal(c, 'maxBytes', 'max_bytes') ?? normalized.cloudMaxBytes;
    normalized.cloudRequestsDay = optNumVal(c, 'requestsDay', 'requests_day') ?? normalized.cloudRequestsDay;
  }
  normalized.raw = wrapper;
  return normalized;
}

export interface CreateCfLicenseResult {
  ok: boolean;
  id: string;
  productId: string;
  customerName: string;
  code: string;
  plan: string;
  licenseMode: LicenseMode;
  ownerMaster?: boolean;
  maxDevices: number;
  expiresAt: string | null;
  createdAt: string;
}

export interface CreateCfLicenseInput {
  productId: string;
  customerName: string;
  customerEmail?: string;
  plan: 'test_day' | 'monthly' | 'annual' | 'lifetime' | 'owner';
  licenseMode: LicenseMode;
  maxDevices: number;
  paymentReference: string;
  paymentConfirmed?: boolean;
  freeDirect?: boolean;
}

export function buildCreateCfLicensePayloads(input: CreateCfLicenseInput): {
  primary: Record<string, unknown>;
  fallback?: Record<string, unknown>;
} {
  const isOwner = input.plan === 'owner' || input.licenseMode === 'owner_master';
  const isTestDay = input.plan === 'test_day';
  const isFreeDirect = Boolean(input.freeDirect);
  const isExempt = isOwner || isTestDay || isFreeDirect;

  const cleanProductId = input.productId.trim().toUpperCase() || CANONICAL_PRODUCT_ID;
  const rawCustomer = input.customerName.trim();
  const rawRef = input.paymentReference.trim();

  if (!isExempt) {
    if (!rawCustomer) {
      throw new CloudflareError('Règle V3 : le client ou nom du titulaire est obligatoire pour une licence commerciale.', 400);
    }
    if (!rawRef) {
      throw new CloudflareError('Règle V3 : une référence de paiement valide est obligatoire pour une licence commerciale.', 400);
    }
    if (input.paymentConfirmed === false) {
      throw new CloudflareError('Règle V3 : le paiement doit être confirmé avant d’émettre une licence client.', 400);
    }
  }

  const cleanCustomerName =
    rawCustomer || (isOwner ? 'Propriétaire OWNER MASTER' : isTestDay ? 'Test interne éditeur' : 'Attribution directe');
  const cleanEmail = input.customerEmail?.trim() || undefined;
  const cleanMaxDevices = Math.min(10, Math.max(1, Math.round(Number(input.maxDevices) || (isOwner ? 10 : 1))));
  const cleanRef =
    rawRef || (isOwner ? 'OWNER-LIBRE' : isTestDay ? 'TEST-INTERNE' : 'GRATUIT-DIRECT');

  const effectiveMode: LicenseMode = isOwner ? 'owner_master' : input.licenseMode;
  const effectiveConfirmed = isExempt ? true : Boolean(input.paymentConfirmed ?? true);

  const primary: Record<string, unknown> = {
    productId: cleanProductId,
    customerName: cleanCustomerName,
    ...(cleanEmail ? { customerEmail: cleanEmail } : {}),
    plan: input.plan,
    licenseType: input.plan,
    licenseMode: effectiveMode,
    maxDevices: cleanMaxDevices,
    paymentReference: cleanRef,
    paymentConfirmed: effectiveConfirmed,
    ...(effectiveConfirmed ? { paymentStatus: 'confirmed' } : {}),
    ...(isOwner
      ? {
          ownerMaster: true,
          isOwner: true,
          freeDirect: true,
        }
      : isExempt
        ? {
            freeDirect: true,
          }
        : {}),
  };

  if (!isOwner) {
    return { primary };
  }

  const fallback: Record<string, unknown> = {
    productId: cleanProductId,
    customerName: cleanCustomerName,
    ...(cleanEmail ? { customerEmail: cleanEmail } : {}),
    plan: 'lifetime',
    licenseType: 'lifetime',
    licenseMode: 'owner_master',
    maxDevices: cleanMaxDevices,
    paymentReference: cleanRef,
    ownerMaster: true,
    isOwner: true,
    freeDirect: true,
    paymentConfirmed: true,
    paymentStatus: 'confirmed',
  };

  return { primary, fallback };
}

function normalizeCreateCfResult(
  raw: unknown,
  fallbackMeta: CreateCfLicenseInput
): CreateCfLicenseResult {
  const wrapper = asRecord(raw);
  const core = asRecord(wrapper.license || wrapper.item || wrapper.data || wrapper);
  const id = strVal(core, 'id', 'licenseId', 'license_id') || strVal(wrapper, 'id', 'licenseId', 'license_id');
  const code =
    extractPlainCfCode(core, id) ||
    extractPlainCfCode(wrapper, id) ||
    strVal(core, 'code') ||
    strVal(wrapper, 'code');
  const plan = strVal(core, 'plan', 'licenseType', 'license_type') || fallbackMeta.plan;
  const ownerMaster =
    optBoolVal(core, 'ownerMaster', 'owner_master', 'isOwner', 'is_owner') ??
    optBoolVal(wrapper, 'ownerMaster', 'owner_master') ??
    (fallbackMeta.plan === 'owner' || fallbackMeta.licenseMode === 'owner_master');
  const mode = normalizeLicenseMode(
    strVal(core, 'licenseMode', 'license_mode', 'mode'),
    plan,
    ownerMaster
  );

  return {
    ok: optBoolVal(wrapper, 'ok') ?? true,
    id,
    productId: (strVal(core, 'productId', 'product_id', 'appId', 'app_id') || fallbackMeta.productId || CANONICAL_PRODUCT_ID).toUpperCase(),
    customerName: strVal(core, 'customerName', 'customer_name', 'clientName') || fallbackMeta.customerName || 'Titulaire',
    code,
    plan,
    licenseMode: mode,
    ownerMaster,
    maxDevices: Math.max(1, optNumVal(core, 'maxDevices', 'max_devices') ?? fallbackMeta.maxDevices),
    expiresAt:
      core.expiresAt === null || core.expires_at === null
        ? null
        : strVal(core, 'expiresAt', 'expires_at') || null,
    createdAt: strVal(core, 'createdAt', 'created_at', 'issuedAt') || new Date().toISOString(),
  };
}

export async function createCfLicense(
  session: CfSession,
  payload: CreateCfLicenseInput
): Promise<CreateCfLicenseResult> {
  assertAuthSession(session);
  const { primary, fallback } = buildCreateCfLicensePayloads(payload);
  const res = await cfFetch<unknown>(
    session.workerUrl,
    '/admin/licenses',
    { method: 'POST', body: JSON.stringify(primary) },
    session
  );
  if (res.ok && res.data) {
    return normalizeCreateCfResult(res.data, payload);
  }

  const firstErrMsg = extractError(res.data, res.rawText, res.status);
  if (
    fallback &&
    res.status === 400 &&
    /obligatoire|type de licence|paiement|plan|licensetype|invalide/i.test(firstErrMsg)
  ) {
    const retryRes = await cfFetch<unknown>(
      session.workerUrl,
      '/admin/licenses',
      { method: 'POST', body: JSON.stringify(fallback) },
      session
    );
    if (retryRes.ok && retryRes.data) {
      return normalizeCreateCfResult(retryRes.data, payload);
    }
    const retryErrMsg = extractError(retryRes.data, retryRes.rawText, retryRes.status);
    throw new CloudflareError(
      `${retryErrMsg} — Vérifiez que l’application (${payload.productId || CANONICAL_PRODUCT_ID}) est bien déclarée dans Politiques Apps D1.`,
      retryRes.status
    );
  }

  if (res.status === 400 && /obligatoire|paiement/i.test(firstErrMsg)) {
    throw new CloudflareError(
      `${firstErrMsg} — Vérifiez que l’application (${payload.productId}) est déclarée dans Politiques Apps D1, que le client et la référence sont valides, et que le paiement est confirmé.`,
      res.status
    );
  }

  throw new CloudflareError(firstErrMsg, res.status);
}

export interface UpdateCfLicensePayload {
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  paymentReference?: string;
  maxDevices?: number;
  plan?: string;
  licenseMode?: LicenseMode;
  expiresAt?: string | null;
  notes?: string;
  status?: string;
}

export async function updateCfLicense(
  session: CfSession,
  licenseId: string,
  payload: UpdateCfLicensePayload
): Promise<CfLicense | null> {
  assertAuthSession(session);
  const body: Record<string, unknown> = {};
  if (payload.customerName !== undefined) body.customerName = payload.customerName;
  if (payload.customerEmail !== undefined) body.customerEmail = payload.customerEmail;
  if (payload.customerPhone !== undefined) body.customerPhone = payload.customerPhone;
  if (payload.paymentReference !== undefined) body.paymentReference = payload.paymentReference;
  if (payload.maxDevices !== undefined) body.maxDevices = payload.maxDevices;
  if (payload.plan !== undefined) body.plan = payload.plan;
  if (payload.licenseMode !== undefined) body.licenseMode = payload.licenseMode;
  if (payload.expiresAt !== undefined) body.expiresAt = payload.expiresAt;
  if (payload.notes !== undefined) body.notes = payload.notes;
  if (payload.status !== undefined) body.status = payload.status;

  const res = await cfFetch<unknown>(
    session.workerUrl,
    `/admin/licenses/${encodeURIComponent(licenseId)}`,
    { method: 'PATCH', body: JSON.stringify(body) },
    session
  );
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  const wrapper = asRecord(res.data);
  const core = wrapper.license || wrapper.item || wrapper.data || (wrapper.id ? wrapper : null);
  return core ? normalizeCfLicense(core) : null;
}

export async function revokeCfLicense(session: CfSession, licenseId: string): Promise<void> {
  assertAuthSession(session);
  const res = await cfFetch(
    session.workerUrl,
    `/admin/licenses/${encodeURIComponent(licenseId)}/revoke`,
    { method: 'POST' },
    session
  );
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
}

export async function reactivateCfLicense(session: CfSession, licenseId: string): Promise<void> {
  assertAuthSession(session);
  const res = await cfFetch(
    session.workerUrl,
    `/admin/licenses/${encodeURIComponent(licenseId)}/reactivate`,
    { method: 'POST' },
    session
  );
  if (res.ok) return;
  if (res.status === 404 || res.status === 405) {
    await updateCfLicense(session, licenseId, { status: 'active' });
    return;
  }
  throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
}

export async function deleteCfLicense(session: CfSession, licenseId: string): Promise<void> {
  assertAuthSession(session);
  const res = await cfFetch(
    session.workerUrl,
    `/admin/licenses/${encodeURIComponent(licenseId)}`,
    { method: 'DELETE' },
    session
  );
  if (res.ok) return;
  if (res.status === 404 || res.status === 405) {
    throw new CloudflareError(
      'Ce Worker Cloudflare ne expose pas encore la route DELETE /admin/licenses/:id. Révoquez la licence sur D1 ou mettez à jour le Worker ; vous pouvez supprimer son dossier local librement.',
      res.status
    );
  }
  throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
}

export async function fetchCfLicenseCloud(session: CfSession, licenseId: string): Promise<CfCloudEntitlements> {
  assertAuthSession(session);
  const res = await cfFetch<Record<string, unknown>>(
    session.workerUrl,
    `/admin/licenses/${encodeURIComponent(licenseId)}/cloud`,
    { method: 'GET' },
    session
  );
  if (!res.ok || !res.data) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  const obj = asRecord(res.data.cloud || res.data);
  return {
    enabled: optBoolVal(obj, 'enabled') ?? false,
    maxBytes: optNumVal(obj, 'maxBytes', 'max_bytes') ?? 0,
    requestsDay: optNumVal(obj, 'requestsDay', 'requests_day') ?? 0,
  };
}

export async function updateCfLicenseCloud(
  session: CfSession,
  licenseId: string,
  payload: CfCloudEntitlements
): Promise<void> {
  assertAuthSession(session);
  const res = await cfFetch(
    session.workerUrl,
    `/admin/licenses/${encodeURIComponent(licenseId)}/cloud`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    session
  );
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
}

export async function fetchCfTrials(session: CfSession): Promise<CfTrial[]> {
  assertAuthSession(session);
  const res = await cfFetch<unknown>(session.workerUrl, '/admin/trials', { method: 'GET' }, session);
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  return unwrapArray(res.data, ['trials', 'items', 'records', 'results']).map(normalizeCfTrial);
}

export async function fetchCfUsageAndQuotas(session: CfSession): Promise<{ usage: unknown; quotas: unknown }> {
  assertAuthSession(session);
  const [usage, quotas] = await Promise.all([
    cfFetch(session.workerUrl, '/admin/usage', { method: 'GET' }, session),
    cfFetch(session.workerUrl, '/admin/quotas', { method: 'GET' }, session),
  ]);
  if (!usage.ok) throw new CloudflareError(extractError(usage.data, usage.rawText, usage.status), usage.status);
  if (!quotas.ok) throw new CloudflareError(extractError(quotas.data, quotas.rawText, quotas.status), quotas.status);
  return { usage: usage.data, quotas: quotas.data };
}
