import type { User } from 'firebase/auth';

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

async function authHeaders(user: User | null): Promise<Record<string, string>> {
  if (!user) throw new Error('Connectez votre compte Google pour accéder au suivi des téléchargements.');
  const token = await user.getIdToken();
  return {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

async function trackerRequest<T>(user: User | null, path: string, init: RequestInit = {}): Promise<T> {
  const headers = await authHeaders(user);
  const resp = await fetch(path, {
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
  bootstrap: (user: User | null) => trackerRequest<TrackerBootstrapPayload>(user, '/api/tracker/bootstrap'),

  createApp: (user: User | null, payload: { name: string; description?: string; slug?: string; active?: boolean }) =>
    trackerRequest<{ app: TrackerApp }>(user, '/api/tracker/apps', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  seedPresets: (user: User | null) =>
    trackerRequest<{ created: number; apps: TrackerApp[] }>(user, '/api/tracker/apps/presets', {
      method: 'POST',
    }),

  updateApp: (user: User | null, id: string, patch: Partial<Pick<TrackerApp, 'name' | 'description' | 'active'>>) =>
    trackerRequest<{ app: TrackerApp }>(user, `/api/tracker/apps/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteApp: (user: User | null, id: string) =>
    trackerRequest<{ ok: boolean }>(user, `/api/tracker/apps/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  createFile: (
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
    trackerRequest<{ file: TrackerFile; link: TrackerLink | null }>(user, '/api/tracker/files', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateFile: (
    user: User | null,
    id: string,
    patch: Partial<Pick<TrackerFile, 'name' | 'version' | 'fileType' | 'driveShareUrl' | 'streamUrl' | 'notes' | 'active'>>
  ) =>
    trackerRequest<{ file: TrackerFile }>(user, `/api/tracker/files/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteFile: (user: User | null, id: string) =>
    trackerRequest<{ ok: boolean }>(user, `/api/tracker/files/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  createLink: (
    user: User | null,
    payload: { fileId: string; code?: string; label?: string; redirectMode?: TrackerRedirectMode; active?: boolean }
  ) =>
    trackerRequest<{ link: TrackerLink }>(user, '/api/tracker/links', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateLink: (
    user: User | null,
    id: string,
    patch: Partial<Pick<TrackerLink, 'code' | 'label' | 'active' | 'redirectMode'>>
  ) =>
    trackerRequest<{ link: TrackerLink }>(user, `/api/tracker/links/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteLink: (user: User | null, id: string) =>
    trackerRequest<{ ok: boolean }>(user, `/api/tracker/links/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  checkDrive: (user: User | null, payload: { driveShareUrl: string; fileId?: string }) =>
    trackerRequest<{
      driveFileId: string;
      urls: { shareUrl: string; directDownloadUrl: string; previewUrl: string };
      check: TrackerDriveCheck;
    }>(user, '/api/tracker/check-drive', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  stats: (user: User | null, filter: TrackerStatsFilter = {}) =>
    trackerRequest<TrackerStatsPayload>(user, `/api/tracker/stats${toQuery(filter)}`),

  events: (user: User | null, filter: TrackerStatsFilter = {}) =>
    trackerRequest<{ events: TrackerEvent[]; total: number }>(user, `/api/tracker/events${toQuery(filter)}`),

  updateSettings: (
    user: User | null,
    patch: Partial<Pick<TrackerSettings, 'publicBaseUrl' | 'botProtectionEnabled' | 'rateLimitPerMinute' | 'defaultRedirectMode'>>
  ) =>
    trackerRequest<{ settings: TrackerSettings }>(user, '/api/tracker/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  exportCloudflare: (user: User | null) =>
    trackerRequest<{ schemaSql: string; workerTs: string }>(user, '/api/tracker/export/cloudflare'),

  downloadEventsCsv: async (user: User | null, filter: TrackerStatsFilter = {}): Promise<void> => {
    const token = user ? await user.getIdToken() : '';
    if (!token) throw new Error('Authentification Google requise.');
    const resp = await fetch(`/api/tracker/export/events-csv${toQuery(filter)}`, {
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
};
