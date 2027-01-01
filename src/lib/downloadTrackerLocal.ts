import type {
  TrackerApp,
  TrackerBootstrapPayload,
  TrackerDriveCheck,
  TrackerEvent,
  TrackerFile,
  TrackerFileType,
  TrackerLink,
  TrackerRedirectMode,
  TrackerSettings,
  TrackerStatsFilter,
  TrackerStatsPayload,
} from './downloadTrackerApi';

const STORAGE_KEY = 'appforge_download_tracker_local_v1';

const PRESET_APPS = [
  { name: 'Restauration Capillaire', description: 'Application métier et suivi client Restauration Capillaire.' },
  { name: 'Mada Courses', description: 'Application de livraison et courses à Madagascar.' },
  { name: 'WorshipFlow', description: 'Application de gestion et planification de louange.' },
  { name: 'Liberté', description: 'Application de suivi et ressources Liberté.' },
  { name: 'AppForge Studio', description: 'Suite ERP et gestion de licences AppForge Studio Business Ultimate.' },
];

interface LocalTrackerDb {
  apps: TrackerApp[];
  files: TrackerFile[];
  links: TrackerLink[];
  events: TrackerEvent[];
  settings: TrackerSettings;
}

function defaultDb(): LocalTrackerDb {
  return {
    apps: [],
    files: [],
    links: [],
    events: [],
    settings: {
      publicBaseUrl: '',
      botProtectionEnabled: true,
      rateLimitPerMinute: 40,
      defaultRedirectMode: 'relay',
      retentionDays: 365,
    },
  };
}

function loadLocal(): LocalTrackerDb {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultDb();
    const p = JSON.parse(raw) as Partial<LocalTrackerDb>;
    const base = defaultDb();
    return {
      apps: Array.isArray(p.apps) ? p.apps : [],
      files: Array.isArray(p.files) ? p.files : [],
      links: Array.isArray(p.links) ? p.links : [],
      events: Array.isArray(p.events) ? p.events : [],
      settings: { ...base.settings, ...(p.settings || {}) },
    };
  } catch {
    return defaultDb();
  }
}

function saveLocal(db: LocalTrackerDb): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}

export function readLocalTrackerDb(): LocalTrackerDb {
  return loadLocal();
}

export function saveLocalPublicBaseUrl(url: string): string {
  const db = loadLocal();
  const clean = String(url || '').trim().replace(/\/$/, '');
  db.settings.publicBaseUrl = clean;
  saveLocal(db);
  return clean;
}

function isLocalhostLike(url: string): boolean {
  const s = String(url || '').trim();
  if (!s) return true;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'capacitor:' || parsed.protocol === 'file:') return true;
    const h = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '0.0.0.0' || h.endsWith('.local');
  } catch {
    return true;
  }
}

function newLocalId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  return `${prefix}_${rand}`;
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'app'
  );
}

function extractDriveId(input: string): string {
  const s = String(input || '').trim();
  if (!s) return '';
  if (/^[a-zA-Z0-9_-]{18,80}$/.test(s)) return s;
  try {
    const parsed = new URL(s);
    if (!['drive.google.com', 'docs.google.com', 'drive.usercontent.google.com'].includes(parsed.hostname.toLowerCase())) {
      return '';
    }
    const m = parsed.pathname.match(/\/(?:file|document|spreadsheets|presentation)\/d\/([a-zA-Z0-9_-]{12,80})/) ||
      parsed.pathname.match(/\/d\/([a-zA-Z0-9_-]{12,80})/);
    if (m?.[1]) return m[1];
    const id = parsed.searchParams.get('id');
    if (id && /^[a-zA-Z0-9_-]{12,80}$/.test(id)) return id;
    return '';
  } catch {
    return '';
  }
}

function driveUrls(id: string) {
  const safe = encodeURIComponent(id);
  return {
    shareUrl: `https://drive.google.com/file/d/${safe}/view?usp=sharing`,
    directDownloadUrl: `https://drive.google.com/uc?export=download&id=${safe}`,
    previewUrl: `https://drive.google.com/file/d/${safe}/preview`,
  };
}

function computeStatsLocal(db: LocalTrackerDb, filter: TrackerStatsFilter = {}): TrackerStatsPayload {
  const filtered = db.events.filter((ev) => {
    if (ev.isBot || ev.type === 'bot_blocked') return false;
    if (filter.appId && ev.appId !== filter.appId) return false;
    if (filter.fileId && ev.fileId !== filter.fileId) return false;
    if (filter.version && ev.version !== filter.version) return false;
    const d = ev.createdAt.slice(0, 10);
    if (filter.startDate && d < filter.startDate.slice(0, 10)) return false;
    if (filter.endDate && d > filter.endDate.slice(0, 10)) return false;
    return true;
  });

  const bots = db.events.filter((ev) => ev.isBot || ev.type === 'bot_blocked').length;
  const clicks = filtered.filter((e) => e.type === 'click').length;
  const requests = filtered.filter((e) => e.type === 'download_request').length;
  const verified = filtered.filter((e) => e.type === 'verified_complete').length;
  const visitors = new Set(filtered.map((e) => e.visitorHash).filter(Boolean)).size;

  const linkStats = db.links.map((l) => {
    const evs = db.events.filter((e) => e.linkId === l.id);
    return {
      linkId: l.id,
      code: l.code,
      clicks: evs.filter((e) => e.type === 'click' && !e.isBot).length,
      requests: evs.filter((e) => e.type === 'download_request' && !e.isBot).length,
      verified: evs.filter((e) => e.type === 'verified_complete').length,
      bots: evs.filter((e) => e.isBot || e.type === 'bot_blocked').length,
      uniqueVisitors: new Set(evs.filter((e) => !e.isBot).map((e) => e.visitorHash)).size,
    };
  });

  return {
    summary: {
      totalClicks: clicks,
      estimatedUniqueVisitors: visitors,
      downloadRequests: requests,
      verifiedCompleted: verified,
      botEventsBlocked: bots,
      activeLinksCount: db.links.filter((l) => l.active).length,
      totalLinksCount: db.links.length,
      totalAppsCount: db.apps.length,
      totalFilesCount: db.files.length,
    },
    dailySeries: [],
    weeklySeries: [],
    monthlySeries: [],
    byApp: [],
    byFile: [],
    byCountry: [],
    byDevice: [],
    byOs: [],
    linkStats,
  };
}

export const localDownloadTrackerApi = {
  bootstrap: (): TrackerBootstrapPayload => {
    const db = loadLocal();
    return {
      apps: db.apps,
      files: db.files,
      links: db.links,
      events: db.events.slice(-250).reverse(),
      stats: computeStatsLocal(db),
      settings: db.settings,
      detectedBaseUrl: db.settings.publicBaseUrl && !isLocalhostLike(db.settings.publicBaseUrl)
        ? db.settings.publicBaseUrl.replace(/\/$/, '')
        : '',
    };
  },

  createApp: (payload: { name: string; description?: string; slug?: string }) => {
    const db = loadLocal();
    const name = payload.name.trim();
    if (name.length < 2) throw new Error('Le nom de l’application doit contenir au moins 2 caractères.');
    const slug = slugify(payload.slug || name);
    if (db.apps.some((a) => a.slug === slug)) {
      throw new Error('Une application avec cet identifiant existe déjà.');
    }
    const now = new Date().toISOString();
    const app: TrackerApp = {
      id: newLocalId('app'),
      name,
      slug,
      description: (payload.description || '').trim(),
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    db.apps.push(app);
    saveLocal(db);
    return { app };
  },

  seedPresets: () => {
    const db = loadLocal();
    const now = new Date().toISOString();
    let created = 0;
    for (const p of PRESET_APPS) {
      const slug = slugify(p.name);
      if (db.apps.some((a) => a.slug === slug)) continue;
      db.apps.push({
        id: newLocalId('app'),
        name: p.name,
        slug,
        description: p.description,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
      created += 1;
    }
    saveLocal(db);
    return { created, apps: db.apps };
  },

  updateApp: (id: string, patch: Partial<Pick<TrackerApp, 'name' | 'description' | 'active'>>) => {
    const db = loadLocal();
    const target = db.apps.find((a) => a.id === id);
    if (!target) throw new Error('Application introuvable.');
    if (patch.name !== undefined) target.name = patch.name.trim();
    if (patch.description !== undefined) target.description = patch.description.trim();
    if (patch.active !== undefined) target.active = Boolean(patch.active);
    target.updatedAt = new Date().toISOString();
    saveLocal(db);
    return { app: target };
  },

  deleteApp: (id: string) => {
    const db = loadLocal();
    db.apps = db.apps.filter((a) => a.id !== id);
    db.files = db.files.filter((f) => f.appId !== id);
    db.links = db.links.filter((l) => l.appId !== id);
    saveLocal(db);
    return { ok: true };
  },

  createFile: (payload: {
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
  }) => {
    const db = loadLocal();
    const appRow = db.apps.find((a) => a.id === payload.appId);
    if (!appRow) throw new Error('Sélectionnez une application valide.');
    const driveFileId = extractDriveId(payload.driveShareUrl);
    if (!driveFileId) throw new Error('Lien ou identifiant Google Drive invalide.');
    const urls = driveUrls(driveFileId);
    const now = new Date().toISOString();
    const file: TrackerFile = {
      id: newLocalId('file'),
      appId: payload.appId,
      name: payload.name.trim(),
      version: payload.version.trim() || '1.0.0',
      fileType: payload.fileType,
      driveFileId,
      driveShareUrl: urls.shareUrl,
      directDownloadUrl: urls.directDownloadUrl,
      streamUrl: (payload.streamUrl || '').trim(),
      sizeBytes: payload.sizeBytes ?? null,
      notes: (payload.notes || '').trim(),
      active: true,
      lastCheck: null,
      createdAt: now,
      updatedAt: now,
    };
    db.files.push(file);

    let link: TrackerLink | null = null;
    if (payload.autoCreateLink !== false) {
      let code = slugify(payload.customCode || `${appRow.slug}-${Math.random().toString(36).slice(2, 6)}`);
      while (db.links.some((l) => l.code === code)) {
        code = `${slugify(appRow.slug)}-${Math.random().toString(36).slice(2, 6)}`;
      }
      link = {
        id: newLocalId('lnk'),
        code,
        appId: payload.appId,
        fileId: file.id,
        label: `${file.name} ${file.version}`,
        active: true,
        redirectMode: payload.redirectMode || db.settings.defaultRedirectMode,
        createdAt: now,
        updatedAt: now,
      };
      db.links.push(link);
    }
    saveLocal(db);
    return { file, link };
  },

  updateFile: (
    id: string,
    patch: Partial<Pick<TrackerFile, 'name' | 'version' | 'fileType' | 'driveShareUrl' | 'streamUrl' | 'notes' | 'active'>>
  ) => {
    const db = loadLocal();
    const target = db.files.find((f) => f.id === id);
    if (!target) throw new Error('Fichier introuvable.');
    if (patch.name !== undefined) target.name = patch.name.trim();
    if (patch.version !== undefined) target.version = patch.version.trim();
    if (patch.fileType !== undefined) target.fileType = patch.fileType;
    if (patch.driveShareUrl !== undefined) {
      const did = extractDriveId(patch.driveShareUrl);
      if (!did) throw new Error('Lien Google Drive invalide.');
      const urls = driveUrls(did);
      target.driveFileId = did;
      target.driveShareUrl = urls.shareUrl;
      target.directDownloadUrl = urls.directDownloadUrl;
    }
    if (patch.streamUrl !== undefined) target.streamUrl = patch.streamUrl.trim();
    if (patch.notes !== undefined) target.notes = patch.notes.trim();
    if (patch.active !== undefined) target.active = Boolean(patch.active);
    target.updatedAt = new Date().toISOString();
    saveLocal(db);
    return { file: target };
  },

  deleteFile: (id: string) => {
    const db = loadLocal();
    db.files = db.files.filter((f) => f.id !== id);
    db.links = db.links.filter((l) => l.fileId !== id);
    saveLocal(db);
    return { ok: true };
  },

  createLink: (payload: { fileId: string; code?: string; label?: string; redirectMode?: TrackerRedirectMode }) => {
    const db = loadLocal();
    const file = db.files.find((f) => f.id === payload.fileId);
    if (!file) throw new Error('Fichier introuvable.');
    let code = slugify(payload.code || `${file.name}-${Math.random().toString(36).slice(2, 6)}`);
    if (db.links.some((l) => l.code === code)) {
      throw new Error('Ce code court est déjà utilisé.');
    }
    const now = new Date().toISOString();
    const link: TrackerLink = {
      id: newLocalId('lnk'),
      code,
      appId: file.appId,
      fileId: file.id,
      label: (payload.label || `${file.name} ${file.version}`).trim(),
      active: true,
      redirectMode: payload.redirectMode || db.settings.defaultRedirectMode,
      createdAt: now,
      updatedAt: now,
    };
    db.links.push(link);
    saveLocal(db);
    return { link };
  },

  updateLink: (id: string, patch: Partial<Pick<TrackerLink, 'code' | 'label' | 'active' | 'redirectMode'>>) => {
    const db = loadLocal();
    const target = db.links.find((l) => l.id === id);
    if (!target) throw new Error('Lien introuvable.');
    if (patch.code !== undefined) {
      const nextCode = slugify(patch.code);
      if (db.links.some((l) => l.id !== id && l.code === nextCode)) {
        throw new Error('Ce code court est déjà utilisé.');
      }
      target.code = nextCode;
    }
    if (patch.label !== undefined) target.label = patch.label.trim();
    if (patch.active !== undefined) target.active = Boolean(patch.active);
    if (patch.redirectMode !== undefined) target.redirectMode = patch.redirectMode;
    target.updatedAt = new Date().toISOString();
    saveLocal(db);
    return { link: target };
  },

  deleteLink: (id: string) => {
    const db = loadLocal();
    db.links = db.links.filter((l) => l.id !== id);
    saveLocal(db);
    return { ok: true };
  },

  checkDriveLocal: (payload: { driveShareUrl: string; fileId?: string }): {
    driveFileId: string;
    urls: { shareUrl: string; directDownloadUrl: string; previewUrl: string };
    check: TrackerDriveCheck;
  } => {
    const driveFileId = extractDriveId(payload.driveShareUrl);
    if (!driveFileId) throw new Error('Lien Google Drive invalide.');
    const urls = driveUrls(driveFileId);
    const check: TrackerDriveCheck = {
      accessible: true,
      status: 0,
      needsPublicPermission: false,
      message: 'Format du lien Google Drive valide. Testez l’ouverture en navigation privée pour confirmer le partage public (la vérification serveur est disponible sur la version web).',
      contentType: '',
      checkedAt: new Date().toISOString(),
    };
    if (payload.fileId) {
      const db = loadLocal();
      const t = db.files.find((f) => f.id === payload.fileId);
      if (t) {
        t.lastCheck = check;
        saveLocal(db);
      }
    }
    return { driveFileId, urls, check };
  },

  stats: (filter: TrackerStatsFilter = {}) => computeStatsLocal(loadLocal(), filter),

  events: (filter: TrackerStatsFilter = {}) => {
    const db = loadLocal();
    const list = db.events.filter((e) => {
      if (!filter.includeBots && (e.isBot || e.type === 'bot_blocked')) return false;
      if (filter.appId && e.appId !== filter.appId) return false;
      if (filter.fileId && e.fileId !== filter.fileId) return false;
      if (filter.version && e.version !== filter.version) return false;
      if (filter.type && e.type !== filter.type) return false;
      return true;
    });
    return { events: list.slice(-250).reverse(), total: list.length };
  },

  updateSettings: (
    patch: Partial<Pick<TrackerSettings, 'publicBaseUrl' | 'botProtectionEnabled' | 'rateLimitPerMinute' | 'defaultRedirectMode'>>
  ) => {
    const db = loadLocal();
    db.settings = {
      ...db.settings,
      ...patch,
      publicBaseUrl: patch.publicBaseUrl !== undefined ? patch.publicBaseUrl.trim().replace(/\/$/, '') : db.settings.publicBaseUrl,
    };
    saveLocal(db);
    return { settings: db.settings };
  },

  exportCloudflare: () => ({
    schemaSql: `-- AppForge Download Tracker — Schéma Cloudflare D1
CREATE TABLE IF NOT EXISTS dt_apps (id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, description TEXT DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dt_files (id TEXT PRIMARY KEY, app_id TEXT NOT NULL, name TEXT NOT NULL, version TEXT NOT NULL, file_type TEXT NOT NULL, drive_file_id TEXT NOT NULL, drive_share_url TEXT NOT NULL, direct_download_url TEXT NOT NULL, stream_url TEXT DEFAULT '', size_bytes INTEGER, notes TEXT DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dt_links (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, app_id TEXT NOT NULL, file_id TEXT NOT NULL, label TEXT DEFAULT '', active INTEGER NOT NULL DEFAULT 1, redirect_mode TEXT NOT NULL DEFAULT 'relay', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS dt_events (id TEXT PRIMARY KEY, type TEXT NOT NULL, link_id TEXT NOT NULL, code TEXT NOT NULL, app_id TEXT NOT NULL, file_id TEXT NOT NULL, version TEXT NOT NULL, visitor_hash TEXT NOT NULL, is_bot INTEGER NOT NULL DEFAULT 0, bot_reason TEXT DEFAULT '', device_type TEXT DEFAULT 'unknown', os TEXT DEFAULT 'Inconnu', browser TEXT DEFAULT 'Inconnu', country TEXT DEFAULT '', referrer_host TEXT DEFAULT '', bytes_sent INTEGER, transfer_verified INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);`,
    workerTs: `// AppForge Download Tracker — Cloudflare Worker + D1
export interface Env { DB: D1Database; }
export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/d/')) {
      const code = url.pathname.split('/')[2] || '';
      const row = await env.DB.prepare('SELECT f.direct_download_url FROM dt_links l JOIN dt_files f ON f.id = l.file_id WHERE l.code = ? AND l.active = 1').bind(code).first<{ direct_download_url: string }>();
      if (!row) return new Response('Lien introuvable', { status: 404 });
      return Response.redirect(row.direct_download_url, 302);
    }
    return new Response('AppForge Download Tracker Worker prêt.');
  },
};`,
  }),
};
