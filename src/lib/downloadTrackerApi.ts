import type { User } from 'firebase/auth';
import { isCapacitorNative } from './backup';
import { localDownloadTrackerApi, readLocalTrackerDb } from './downloadTrackerLocal';

export function isLocalhostUrl(raw: string): boolean {
  const s = String(raw || '').trim();
  if (!s) return true;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'capacitor:' || parsed.protocol === 'file:') return true;
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return true;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return (
      !host ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    );
  } catch {
    return true;
  }
}

export function resolvePublicTrackerBaseUrl(
  settingsBaseUrl?: string,
  detectedBaseUrl?: string,
  browserOrigin?: string
): string {
  for (const candidate of [settingsBaseUrl, detectedBaseUrl, browserOrigin]) {
    const clean = String(candidate || '').trim().replace(/\/$/, '');
    if (clean && !isLocalhostUrl(clean)) return clean;
  }
  return '';
}

export function getConfiguredRemoteTrackerBaseUrl(): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    const db = readLocalTrackerDb();
    const candidate = String(db.settings.publicBaseUrl || '').trim().replace(/\/$/, '');
    if (!candidate || isLocalhostUrl(candidate)) return '';
    return candidate.startsWith('https://') ? candidate : '';
  } catch {
    return '';
  }
}

function getRemoteApiOrigin(): string {
  if (!isCapacitorNative()) return '';
  return getConfiguredRemoteTrackerBaseUrl();
}

function useRemoteServer(user: User | null): user is User {
  if (!user) return false;
  if (!isCapacitorNative()) return true;
  return Boolean(getConfiguredRemoteTrackerBaseUrl());
}

export type TrackerEventType = 'click' | 'download_request' | 'verified_complete' | 'bot_blocked';
export type TrackerFileType = 'APK' | 'HTML' | 'ZIP' | 'PDF' | 'DOC' | 'AUTRE';
export type TrackerRedirectMode = 'relay' | 'direct302';

export interface TrackerApp {
  id: string;
  name: string;
  slug: string;
  description: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TrackerDriveCheck {
  accessible: boolean;
  status: number;
  needsPublicPermission: boolean;
  message: string;
  contentType: string;
  checkedAt: string;
}

export interface TrackerFile {
  id: string;
  appId: string;
  name: string;
  version: string;
  fileType: TrackerFileType;
  driveFileId: string;
  driveShareUrl: string;
  directDownloadUrl: string;
  streamUrl: string;
  sizeBytes: number | null;
  notes: string;
  active: boolean;
  lastCheck: TrackerDriveCheck | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrackerLink {
  id: string;
  code: string;
  appId: string;
  fileId: string;
  label: string;
  active: boolean;
  redirectMode: TrackerRedirectMode;
  createdAt: string;
  updatedAt: string;
}

export interface TrackerEvent {
  id: string;
  type: TrackerEventType;
  linkId: string;
  code: string;
  appId: string;
  fileId: string;
  version: string;
  visitorHash: string;
  isBot: boolean;
  botReason: string;
  deviceType: 'mobile' | 'tablet' | 'desktop' | 'bot' | 'unknown';
  os: string;
  browser: string;
  country: string;
  referrerHost: string;
  bytesSent: number | null;
  transferVerified: boolean;
  createdAt: string;
}

export interface TrackerSettings {
  publicBaseUrl: string;
  botProtectionEnabled: boolean;
  rateLimitPerMinute: number;
  defaultRedirectMode: TrackerRedirectMode;
  retentionDays: number;
}

export interface TrackerSeriesRow {
  period: string;
  clicks: number;
  requests: number;
  verified: number;
  uniqueVisitors: number;
}

export interface TrackerStatsPayload {
  summary: {
    totalClicks: number;
    estimatedUniqueVisitors: number;
    downloadRequests: number;
    verifiedCompleted: number;
    botEventsBlocked: number;
    activeLinksCount: number;
    totalLinksCount: number;
    totalAppsCount: number;
    totalFilesCount: number;
  };
  dailySeries: TrackerSeriesRow[];
  weeklySeries: TrackerSeriesRow[];
  monthlySeries: TrackerSeriesRow[];
  byApp: Array<{
    appId: string;
    appName: string;
    clicks: number;
    requests: number;
    verified: number;
    uniqueVisitors: number;
  }>;
  byFile: Array<{
    fileId: string;
    fileName: string;
    version: string;
    appId: string;
    appName: string;
    clicks: number;
    requests: number;
    verified: number;
    uniqueVisitors: number;
  }>;
  byCountry: Array<{ country: string; count: number }>;
  byDevice: Array<{ device: string; count: number }>;
  byOs: Array<{ os: string; count: number }>;
  linkStats: Array<{
    linkId: string;
    code: string;
    clicks: number;
    requests: number;
    verified: number;
    bots: number;
    uniqueVisitors: number;
  }>;
}

export interface TrackerBootstrapPayload {
  apps: TrackerApp[];
  files: TrackerFile[];
  links: TrackerLink[];
  events: TrackerEvent[];
  stats: TrackerStatsPayload;
  settings: TrackerSettings;
  detectedBaseUrl: string;
}

export interface TrackerStatsFilter {
  appId?: string;
  fileId?: string;
  version?: string;
  startDate?: string;
  endDate?: string;
  includeBots?: boolean;
  type?: string;
  limit?: number;
}

async function authHeaders(user: User): Promise<Record<string, string>> {
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function trackerRequest<T>(user: User, path: string, init: RequestInit = {}): Promise<T> {
  const headers = await authHeaders(user);
  const origin = getRemoteApiOrigin();
  const url = origin ? `${origin}${path}` : path;
  const resp = await fetch(url, {
    ...init,
    headers: {
      ...headers,
      ...(init.headers || {}),
    },
  });
  if (!resp.ok) {
    let msg = `Erreur serveur (${resp.status}).`;
    try {
      const data = (await resp.json()) as { error?: string };
      if (data?.error) msg = data.error;
    } catch {
      // keep default
    }
    throw new Error(msg);
  }
  return (await resp.json()) as T;
}

function toQuery(params: TrackerStatsFilter): string {
  const sp = new URLSearchParams();
  if (params.appId) sp.set('appId', params.appId);
  if (params.fileId) sp.set('fileId', params.fileId);
  if (params.version) sp.set('version', params.version);
  if (params.startDate) sp.set('startDate', params.startDate);
  if (params.endDate) sp.set('endDate', params.endDate);
  if (params.includeBots) sp.set('includeBots', '1');
  if (params.type) sp.set('type', params.type);
  if (params.limit) sp.set('limit', String(params.limit));
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export const downloadTrackerApi = {
  bootstrap: async (user: User | null): Promise<TrackerBootstrapPayload> =>
    useRemoteServer(user)
      ? trackerRequest<TrackerBootstrapPayload>(user, '/api/tracker/bootstrap')
      : localDownloadTrackerApi.bootstrap(),

  createApp: async (user: User | null, payload: { name: string; description?: string; slug?: string; active?: boolean }) =>
    useRemoteServer(user)
      ? trackerRequest<{ app: TrackerApp }>(user, '/api/tracker/apps', { method: 'POST', body: JSON.stringify(payload) })
      : localDownloadTrackerApi.createApp(payload),

  seedPresets: async (user: User | null) =>
    useRemoteServer(user)
      ? trackerRequest<{ created: number; apps: TrackerApp[] }>(user, '/api/tracker/apps/presets', { method: 'POST' })
      : localDownloadTrackerApi.seedPresets(),

  updateApp: async (user: User | null, id: string, patch: Partial<Pick<TrackerApp, 'name' | 'description' | 'active'>>) =>
    useRemoteServer(user)
      ? trackerRequest<{ app: TrackerApp }>(user, `/api/tracker/apps/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        })
      : localDownloadTrackerApi.updateApp(id, patch),

  deleteApp: async (user: User | null, id: string) =>
    useRemoteServer(user)
      ? trackerRequest<{ ok: boolean }>(user, `/api/tracker/apps/${encodeURIComponent(id)}`, { method: 'DELETE' })
      : localDownloadTrackerApi.deleteApp(id),

  createFile: async (
    user: User | null,
    payload: {
      appId: string;
      name: string;
      version: string;
      fileType: TrackerFileType;
      driveShareUrl: string;
      streamUrl?: string;
      sizeBytes?: number | null;
      notes?: string;
      autoCreateLink?: boolean;
      customCode?: string;
      redirectMode?: TrackerRedirectMode;
    }
  ) =>
    useRemoteServer(user)
      ? trackerRequest<{ file: TrackerFile; link: TrackerLink | null }>(user, '/api/tracker/files', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      : localDownloadTrackerApi.createFile(payload),

  updateFile: async (
    user: User | null,
    id: string,
    patch: Partial<Pick<TrackerFile, 'name' | 'version' | 'fileType' | 'driveShareUrl' | 'streamUrl' | 'notes' | 'active'>>
  ) =>
    useRemoteServer(user)
      ? trackerRequest<{ file: TrackerFile }>(user, `/api/tracker/files/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        })
      : localDownloadTrackerApi.updateFile(id, patch),

  deleteFile: async (user: User | null, id: string) =>
    useRemoteServer(user)
      ? trackerRequest<{ ok: boolean }>(user, `/api/tracker/files/${encodeURIComponent(id)}`, { method: 'DELETE' })
      : localDownloadTrackerApi.deleteFile(id),

  createLink: async (
    user: User | null,
    payload: { fileId: string; code?: string; label?: string; redirectMode?: TrackerRedirectMode; active?: boolean }
  ) =>
    useRemoteServer(user)
      ? trackerRequest<{ link: TrackerLink }>(user, '/api/tracker/links', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      : localDownloadTrackerApi.createLink(payload),

  updateLink: async (
    user: User | null,
    id: string,
    patch: Partial<Pick<TrackerLink, 'code' | 'label' | 'active' | 'redirectMode'>>
  ) =>
    useRemoteServer(user)
      ? trackerRequest<{ link: TrackerLink }>(user, `/api/tracker/links/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(patch),
        })
      : localDownloadTrackerApi.updateLink(id, patch),

  deleteLink: async (user: User | null, id: string) =>
    useRemoteServer(user)
      ? trackerRequest<{ ok: boolean }>(user, `/api/tracker/links/${encodeURIComponent(id)}`, { method: 'DELETE' })
      : localDownloadTrackerApi.deleteLink(id),

  checkDrive: async (user: User | null, payload: { driveShareUrl: string; fileId?: string }) =>
    useRemoteServer(user)
      ? trackerRequest<{
          driveFileId: string;
          urls: { shareUrl: string; directDownloadUrl: string; previewUrl: string };
          check: TrackerDriveCheck;
        }>(user, '/api/tracker/check-drive', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      : localDownloadTrackerApi.checkDriveLocal(payload),

  stats: async (user: User | null, filter: TrackerStatsFilter = {}) =>
    useRemoteServer(user)
      ? trackerRequest<TrackerStatsPayload>(user, `/api/tracker/stats${toQuery(filter)}`)
      : localDownloadTrackerApi.stats(filter),

  events: async (user: User | null, filter: TrackerStatsFilter = {}) =>
    useRemoteServer(user)
      ? trackerRequest<{ events: TrackerEvent[]; total: number }>(user, `/api/tracker/events${toQuery(filter)}`)
      : localDownloadTrackerApi.events(filter),

  updateSettings: async (
    user: User | null,
    patch: Partial<Pick<TrackerSettings, 'publicBaseUrl' | 'botProtectionEnabled' | 'rateLimitPerMinute' | 'defaultRedirectMode'>>
  ) =>
    useRemoteServer(user)
      ? trackerRequest<{ settings: TrackerSettings }>(user, '/api/tracker/settings', {
          method: 'PATCH',
          body: JSON.stringify(patch),
        })
      : localDownloadTrackerApi.updateSettings(patch),

  exportCloudflare: async (user: User | null) =>
    useRemoteServer(user)
      ? trackerRequest<{ schemaSql: string; workerTs: string }>(user, '/api/tracker/export/cloudflare')
      : localDownloadTrackerApi.exportCloudflare(),

  downloadEventsCsv: async (user: User | null, filter: TrackerStatsFilter = {}): Promise<void> => {
    if (!useRemoteServer(user)) {
      const { events } = localDownloadTrackerApi.events(filter);
      const header = ['Date', 'Type', 'Code lien', 'Application', 'Fichier', 'Version', 'Bot', 'Appareil', 'OS', 'Pays'];
      const lines = [
        header.join(';'),
        ...events.map((ev) => [ev.createdAt, ev.type, ev.code, ev.appId, ev.fileId, ev.version, ev.isBot ? 'Oui' : 'Non', ev.deviceType, ev.os, ev.country].join(';')),
      ];
      const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'appforge-download-events.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      return;
    }
    const token = await user.getIdToken();
    const origin = getRemoteApiOrigin();
    const resp = await fetch(`${origin}/api/tracker/export/events-csv${toQuery(filter)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) throw new Error('Export CSV impossible.');
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'appforge-download-events.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  checkHealth: async (baseUrl: string): Promise<{ ok: boolean; detectedBaseUrl: string; message: string }> => {
    const clean = String(baseUrl || '').trim().replace(/\/$/, '');
    if (!clean) {
      return { ok: false, detectedBaseUrl: '', message: 'Renseignez une URL HTTPS publique (ex : https://votre-serveur.run.app).' };
    }
    if (isLocalhostUrl(clean)) {
      return {
        ok: false,
        detectedBaseUrl: '',
        message: 'Une adresse localhost ne fonctionne pas hors de cet appareil. Utilisez un domaine ou une URL HTTPS publique.',
      };
    }
    try {
      const resp = await fetch(`${clean}/api/tracker/health`, { method: 'GET' });
      if (!resp.ok) {
        return {
          ok: false,
          detectedBaseUrl: '',
          message: `Le serveur a répondu HTTP ${resp.status} sur /api/tracker/health.`,
        };
      }
      const json = (await resp.json()) as { ok?: boolean; service?: string; detectedBaseUrl?: string };
      if (!json?.ok || json.service !== 'appforge-download-tracker') {
        return {
          ok: false,
          detectedBaseUrl: '',
          message: 'Cette URL ne répond pas comme un serveur AppForge Download Tracker.',
        };
      }
      return {
        ok: true,
        detectedBaseUrl: json.detectedBaseUrl || clean,
        message: 'Serveur public joignable et prêt à servir vos liens courts /d/code.',
      };
    } catch {
      return {
        ok: false,
        detectedBaseUrl: '',
        message: 'Serveur injoignable (vérifiez l’URL HTTPS, le réseau et que le backend est démarré).',
      };
    }
  },

  syncLocalToRemote: async (
    user: User,
    baseUrl: string
  ): Promise<{ appsCreated: number; filesCreated: number; linksCreated: number }> => {
    const clean = String(baseUrl || '').trim().replace(/\/$/, '');
    if (!clean || isLocalhostUrl(clean)) {
      throw new Error('Configurez d’abord une URL publique HTTPS valide.');
    }
    const localDb = readLocalTrackerDb();
    const headers = await authHeaders(user);
    const call = async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const r = await fetch(`${clean}${path}`, {
        ...init,
        headers: { ...headers, ...(init.headers || {}) },
      });
      if (!r.ok) {
        let msg = `Erreur serveur (${r.status})`;
        try {
          const j = (await r.json()) as { error?: string };
          if (j?.error) msg = j.error;
        } catch {
          // keep default
        }
        throw new Error(msg);
      }
      return (await r.json()) as T;
    };

    const remote = await call<TrackerBootstrapPayload>('/api/tracker/bootstrap');
    const appIdMap = new Map<string, string>();
    const remoteAppBySlug = new Map(remote.apps.map((a) => [a.slug.toLowerCase(), a]));
    let appsCreated = 0;

    for (const app of localDb.apps) {
      const existing = remoteAppBySlug.get(app.slug.toLowerCase());
      if (existing) {
        appIdMap.set(app.id, existing.id);
        continue;
      }
      const created = await call<{ app: TrackerApp }>('/api/tracker/apps', {
        method: 'POST',
        body: JSON.stringify({ name: app.name, slug: app.slug, description: app.description, active: app.active }),
      });
      appIdMap.set(app.id, created.app.id);
      remoteAppBySlug.set(created.app.slug.toLowerCase(), created.app);
      appsCreated += 1;
    }

    const fileIdMap = new Map<string, string>();
    const remoteFileByKey = new Map(
      remote.files.map((f) => [`${f.appId}|${f.driveFileId}|${f.version}`.toLowerCase(), f])
    );
    let filesCreated = 0;

    for (const f of localDb.files) {
      const remoteAppId = appIdMap.get(f.appId);
      if (!remoteAppId) continue;
      const key = `${remoteAppId}|${f.driveFileId}|${f.version}`.toLowerCase();
      const existing = remoteFileByKey.get(key);
      if (existing) {
        fileIdMap.set(f.id, existing.id);
        continue;
      }
      const created = await call<{ file: TrackerFile; link: TrackerLink | null }>('/api/tracker/files', {
        method: 'POST',
        body: JSON.stringify({
          appId: remoteAppId,
          name: f.name,
          version: f.version,
          fileType: f.fileType,
          driveShareUrl: f.driveShareUrl,
          streamUrl: f.streamUrl || undefined,
          sizeBytes: f.sizeBytes,
          notes: f.notes,
          autoCreateLink: false,
        }),
      });
      fileIdMap.set(f.id, created.file.id);
      remoteFileByKey.set(key, created.file);
      filesCreated += 1;
    }

    const existingCodes = new Set(remote.links.map((l) => l.code.toLowerCase()));
    let linksCreated = 0;
    for (const lnk of localDb.links) {
      if (existingCodes.has(lnk.code.toLowerCase())) continue;
      const remoteFileId = fileIdMap.get(lnk.fileId);
      if (!remoteFileId) continue;
      await call<{ link: TrackerLink }>('/api/tracker/links', {
        method: 'POST',
        body: JSON.stringify({
          fileId: remoteFileId,
          code: lnk.code,
          label: lnk.label,
          redirectMode: lnk.redirectMode,
          active: lnk.active,
        }),
      });
      existingCodes.add(lnk.code.toLowerCase());
      linksCreated += 1;
    }

    return { appsCreated, filesCreated, linksCreated };
  },
};
