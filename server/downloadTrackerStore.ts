import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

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
  salt: string;
  retentionDays: number;
}

export interface TrackerDb {
  schemaVersion: 1;
  apps: TrackerApp[];
  files: TrackerFile[];
  links: TrackerLink[];
  events: TrackerEvent[];
  settings: TrackerSettings;
}

export const PRESET_APPFORGE_APPS: Array<{ name: string; description: string }> = [
  { name: 'Restauration Capillaire', description: 'Application métier et suivi client Restauration Capillaire.' },
  { name: 'Mada Courses', description: 'Application de livraison et courses à Madagascar.' },
  { name: 'WorshipFlow', description: 'Application de gestion et planification de louange.' },
  { name: 'Liberté', description: 'Application de suivi et ressources Liberté.' },
  { name: 'AppForge Studio', description: 'Suite ERP et gestion de licences AppForge Studio Business Ultimate.' },
];

export const ALLOWED_DRIVE_HOSTS = new Set([
  'drive.google.com',
  'docs.google.com',
  'drive.usercontent.google.com',
]);

export function defaultTrackerDb(): TrackerDb {
  return {
    schemaVersion: 1,
    apps: [],
    files: [],
    links: [],
    events: [],
    settings: {
      publicBaseUrl: '',
      botProtectionEnabled: true,
      rateLimitPerMinute: 40,
      defaultRedirectMode: 'relay',
      salt: crypto.randomBytes(24).toString('hex'),
      retentionDays: 365,
    },
  };
}

export function cleanText(v: unknown, maxLen: number): string {
  return String(v ?? '').trim().slice(0, maxLen);
}

export function slugify(input: string): string {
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

export function sanitizeShortCode(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function generateShortCode(prefix = ''): string {
  const cleanPrefix = sanitizeShortCode(prefix).slice(0, 14);
  const rand = crypto.randomBytes(4).toString('base64url').replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 6);
  return cleanPrefix ? `${cleanPrefix}-${rand}` : `dl-${rand}`;
}

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function csvCell(raw: unknown): string {
  const s = String(raw ?? '').replace(/\r?\n/g, ' ');
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function extractGoogleDriveFileId(input: string): string {
  const s = String(input || '').trim();
  if (!s) return '';
  // Raw Google Drive file IDs (typically 25-60 URL-safe chars)
  if (/^[a-zA-Z0-9_-]{18,80}$/.test(s)) return s;

  let parsed: URL;
  try {
    parsed = new URL(s);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_DRIVE_HOSTS.has(host)) return '';

  const patterns = [
    /\/file\/d\/([a-zA-Z0-9_-]{12,80})/,
    /\/document\/d\/([a-zA-Z0-9_-]{12,80})/,
    /\/spreadsheets\/d\/([a-zA-Z0-9_-]{12,80})/,
    /\/presentation\/d\/([a-zA-Z0-9_-]{12,80})/,
    /\/d\/([a-zA-Z0-9_-]{12,80})/,
  ];
  for (const re of patterns) {
    const m = parsed.pathname.match(re);
    if (m && m[1]) return m[1];
  }
  const idParam = parsed.searchParams.get('id');
  if (idParam && /^[a-zA-Z0-9_-]{12,80}$/.test(idParam)) return idParam;
  return '';
}

export function buildGoogleDriveUrls(driveFileId: string): {
  shareUrl: string;
  directDownloadUrl: string;
  previewUrl: string;
} {
  const safeId = encodeURIComponent(driveFileId);
  return {
    shareUrl: `https://drive.google.com/file/d/${safeId}/view?usp=sharing`,
    directDownloadUrl: `https://drive.google.com/uc?export=download&id=${safeId}`,
    previewUrl: `https://drive.google.com/file/d/${safeId}/preview`,
  };
}

export function isPrivateHostname(hostRaw: string): boolean {
  const host = hostRaw.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === '::1' || host === '0.0.0.0') return true;
  if (/^127\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (/^(fc|fd|fe80):/i.test(host)) return true;
  return false;
}

export function isAllowedDriveUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (isPrivateHostname(host)) return false;
    return ALLOWED_DRIVE_HOSTS.has(host);
  } catch {
    return false;
  }
}

export function isValidStreamHttpsUrl(rawUrl: string): boolean {
  if (!rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    if (isPrivateHostname(parsed.hostname)) return false;
    // Block raw IPv4 hosts to minimize SSRF risk
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

const BOT_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /bot|crawler|spider|slurp|bingpreview|googlebot|duckduckbot|yandex|baiduspider/i, label: 'crawler' },
  { re: /whatsapp|facebookexternalhit|facebot|twitterbot|telegrambot|slackbot|discordbot|linkedinbot|preview/i, label: 'link-preview' },
  { re: /headlesschrome|phantomjs|puppeteer|playwright|selenium|cypress/i, label: 'headless' },
  { re: /curl\/|wget\/|python-requests|python-urllib|axios\/|go-http-client|okhttp|node-fetch|libwww|scrapy|postmanruntime/i, label: 'http-client' },
  { re: /uptime|pingdom|statuscake|monitor|probe|lighthouse|gtmetrix|pagespeed/i, label: 'monitor' },
];

export function detectBot(userAgent: string): { isBot: boolean; reason: string } {
  const ua = String(userAgent || '').trim();
  if (!ua || ua.length < 12) return { isBot: true, reason: 'missing-ua' };
  for (const item of BOT_PATTERNS) {
    if (item.re.test(ua)) return { isBot: true, reason: item.label };
  }
  return { isBot: false, reason: '' };
}

export function parseDeviceInfo(userAgent: string): {
  deviceType: 'mobile' | 'tablet' | 'desktop' | 'bot' | 'unknown';
  os: string;
  browser: string;
} {
  const ua = String(userAgent || '');
  const bot = detectBot(ua);
  if (bot.isBot) return { deviceType: 'bot', os: 'Bot', browser: bot.reason || 'Bot' };

  let deviceType: 'mobile' | 'tablet' | 'desktop' | 'unknown' = 'unknown';
  if (/ipad|tablet|playbook|silk|(android(?!.*mobile))/i.test(ua)) deviceType = 'tablet';
  else if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(ua)) deviceType = 'mobile';
  else if (/windows|macintosh|linux|x11|cros/i.test(ua)) deviceType = 'desktop';

  let os = 'Inconnu';
  if (/android/i.test(ua)) os = 'Android';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/windows nt/i.test(ua)) os = 'Windows';
  else if (/mac os x/i.test(ua)) os = 'macOS';
  else if (/cros/i.test(ua)) os = 'ChromeOS';
  else if (/linux/i.test(ua)) os = 'Linux';

  let browser = 'Inconnu';
  if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/opr\/|opera/i.test(ua)) browser = 'Opera';
  else if (/firefox\//i.test(ua)) browser = 'Firefox';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/chrome\/|crios\//i.test(ua)) browser = 'Chrome';
  else if (/safari\//i.test(ua) && !/chrome/i.test(ua)) browser = 'Safari';

  return { deviceType, os, browser };
}

export function hashVisitor(ip: string, userAgent: string, dayIso: string, salt: string): string {
  const input = `${dayIso}|${ip}|${userAgent.slice(0, 180)}`;
  return crypto.createHmac('sha256', salt || 'appforge-salt').update(input).digest('hex').slice(0, 16);
}

export function extractReferrerHost(referrer?: string): string {
  if (!referrer) return '';
  try {
    return new URL(referrer).hostname.toLowerCase().slice(0, 80);
  } catch {
    return '';
  }
}

export function loadTrackerDb(filePath: string): TrackerDb {
  try {
    if (!fs.existsSync(filePath)) return defaultTrackerDb();
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<TrackerDb>;
    const base = defaultTrackerDb();
    return {
      schemaVersion: 1,
      apps: Array.isArray(parsed.apps) ? parsed.apps : [],
      files: Array.isArray(parsed.files) ? parsed.files : [],
      links: Array.isArray(parsed.links) ? parsed.links : [],
      events: Array.isArray(parsed.events) ? parsed.events : [],
      settings: {
        ...base.settings,
        ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
      },
    };
  } catch {
    return defaultTrackerDb();
  }
}

export function saveTrackerDb(filePath: string, db: TrackerDb): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

export interface TrackerStatsFilter {
  appId?: string;
  fileId?: string;
  version?: string;
  startDate?: string;
  endDate?: string;
  includeBots?: boolean;
}

function isoWeekKey(dateIso: string): string {
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return '—';
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${target.getUTCFullYear()}-S${String(weekNo).padStart(2, '0')}`;
}

export function filterTrackerEvents(db: TrackerDb, filters: TrackerStatsFilter = {}): TrackerEvent[] {
  const startDay = filters.startDate ? filters.startDate.slice(0, 10) : '';
  const endDay = filters.endDate ? filters.endDate.slice(0, 10) : '';
  return db.events.filter((ev) => {
    if (!filters.includeBots && (ev.isBot || ev.type === 'bot_blocked')) return false;
    if (filters.appId && ev.appId !== filters.appId) return false;
    if (filters.fileId && ev.fileId !== filters.fileId) return false;
    if (filters.version && ev.version !== filters.version) return false;
    const evDay = ev.createdAt.slice(0, 10);
    if (startDay && evDay < startDay) return false;
    if (endDay && evDay > endDay) return false;
    return true;
  });
}

export function computeTrackerStats(db: TrackerDb, filters: TrackerStatsFilter = {}) {
  const humanEvents = filterTrackerEvents(db, { ...filters, includeBots: false });
  const botEvents = db.events.filter((ev) => {
    if (!(ev.isBot || ev.type === 'bot_blocked')) return false;
    if (filters.appId && ev.appId !== filters.appId) return false;
    if (filters.fileId && ev.fileId !== filters.fileId) return false;
    if (filters.version && ev.version !== filters.version) return false;
    const evDay = ev.createdAt.slice(0, 10);
    if (filters.startDate && evDay < filters.startDate.slice(0, 10)) return false;
    if (filters.endDate && evDay > filters.endDate.slice(0, 10)) return false;
    return true;
  });

  const uniqueVisitors = new Set<string>();
  let totalClicks = 0;
  let downloadRequests = 0;
  let verifiedCompleted = 0;

  const dailyMap = new Map<string, { period: string; clicks: number; requests: number; verified: number; visitors: Set<string> }>();
  const weeklyMap = new Map<string, { period: string; clicks: number; requests: number; verified: number; visitors: Set<string> }>();
  const monthlyMap = new Map<string, { period: string; clicks: number; requests: number; verified: number; visitors: Set<string> }>();
  const appMap = new Map<string, { appId: string; appName: string; clicks: number; requests: number; verified: number; visitors: Set<string> }>();
  const fileMap = new Map<
    string,
    { fileId: string; fileName: string; version: string; appId: string; appName: string; clicks: number; requests: number; verified: number; visitors: Set<string> }
  >();
  const countryMap = new Map<string, number>();
  const deviceMap = new Map<string, number>();
  const osMap = new Map<string, number>();

  const appById = new Map(db.apps.map((a) => [a.id, a]));
  const fileById = new Map(db.files.map((f) => [f.id, f]));

  const bumpBucket = (
    map: Map<string, { period: string; clicks: number; requests: number; verified: number; visitors: Set<string> }>,
    key: string,
    ev: TrackerEvent
  ) => {
    const cur = map.get(key) || { period: key, clicks: 0, requests: 0, verified: 0, visitors: new Set<string>() };
    if (ev.type === 'click') cur.clicks += 1;
    if (ev.type === 'download_request') cur.requests += 1;
    if (ev.type === 'verified_complete') cur.verified += 1;
    if (ev.visitorHash) cur.visitors.add(ev.visitorHash);
    map.set(key, cur);
  };

  for (const ev of humanEvents) {
    if (ev.type === 'click') totalClicks += 1;
    if (ev.type === 'download_request') downloadRequests += 1;
    if (ev.type === 'verified_complete') verifiedCompleted += 1;
    if (ev.visitorHash) uniqueVisitors.add(ev.visitorHash);

    const dayKey = ev.createdAt.slice(0, 10);
    const weekKey = isoWeekKey(ev.createdAt);
    const monthKey = ev.createdAt.slice(0, 7);
    bumpBucket(dailyMap, dayKey, ev);
    bumpBucket(weeklyMap, weekKey, ev);
    bumpBucket(monthlyMap, monthKey, ev);

    const appName = appById.get(ev.appId)?.name || 'Application supprimée';
    const appRow = appMap.get(ev.appId) || { appId: ev.appId, appName, clicks: 0, requests: 0, verified: 0, visitors: new Set<string>() };
    if (ev.type === 'click') appRow.clicks += 1;
    if (ev.type === 'download_request') appRow.requests += 1;
    if (ev.type === 'verified_complete') appRow.verified += 1;
    if (ev.visitorHash) appRow.visitors.add(ev.visitorHash);
    appMap.set(ev.appId, appRow);

    const fObj = fileById.get(ev.fileId);
    const fRow = fileMap.get(ev.fileId) || {
      fileId: ev.fileId,
      fileName: fObj?.name || 'Fichier supprimé',
      version: ev.version || fObj?.version || '—',
      appId: ev.appId,
      appName,
      clicks: 0,
      requests: 0,
      verified: 0,
      visitors: new Set<string>(),
    };
    if (ev.type === 'click') fRow.clicks += 1;
    if (ev.type === 'download_request') fRow.requests += 1;
    if (ev.type === 'verified_complete') fRow.verified += 1;
    if (ev.visitorHash) fRow.visitors.add(ev.visitorHash);
    fileMap.set(ev.fileId, fRow);

    const countryKey = ev.country || 'Non disponible';
    countryMap.set(countryKey, (countryMap.get(countryKey) || 0) + 1);
    deviceMap.set(ev.deviceType || 'unknown', (deviceMap.get(ev.deviceType || 'unknown') || 0) + 1);
    osMap.set(ev.os || 'Inconnu', (osMap.get(ev.os || 'Inconnu') || 0) + 1);
  }

  const finalizeSeries = (map: Map<string, { period: string; clicks: number; requests: number; verified: number; visitors: Set<string> }>) =>
    Array.from(map.values())
      .sort((a, b) => a.period.localeCompare(b.period))
      .map((r) => ({ period: r.period, clicks: r.clicks, requests: r.requests, verified: r.verified, uniqueVisitors: r.visitors.size }));

  const activeLinksCount = db.links.filter((l) => l.active).length;

  const linkStats = db.links.map((l) => {
    let clicks = 0;
    let requests = 0;
    let verified = 0;
    let bots = 0;
    const visitors = new Set<string>();
    for (const ev of db.events) {
      if (ev.linkId !== l.id) continue;
      if (ev.isBot || ev.type === 'bot_blocked') {
        bots += 1;
        continue;
      }
      if (ev.type === 'click') clicks += 1;
      if (ev.type === 'download_request') requests += 1;
      if (ev.type === 'verified_complete') verified += 1;
      if (ev.visitorHash) visitors.add(ev.visitorHash);
    }
    return {
      linkId: l.id,
      code: l.code,
      clicks,
      requests,
      verified,
      bots,
      uniqueVisitors: visitors.size,
    };
  });

  return {
    summary: {
      totalClicks,
      estimatedUniqueVisitors: uniqueVisitors.size,
      downloadRequests,
      verifiedCompleted,
      botEventsBlocked: botEvents.length,
      activeLinksCount,
      totalLinksCount: db.links.length,
      totalAppsCount: db.apps.length,
      totalFilesCount: db.files.length,
    },
    dailySeries: finalizeSeries(dailyMap),
    weeklySeries: finalizeSeries(weeklyMap),
    monthlySeries: finalizeSeries(monthlyMap),
    byApp: Array.from(appMap.values())
      .map((r) => ({ ...r, uniqueVisitors: r.visitors.size, visitors: undefined }))
      .sort((a, b) => b.requests - a.requests || b.clicks - a.clicks),
    byFile: Array.from(fileMap.values())
      .map((r) => ({ ...r, uniqueVisitors: r.visitors.size, visitors: undefined }))
      .sort((a, b) => b.requests - a.requests || b.clicks - a.clicks),
    byCountry: Array.from(countryMap.entries())
      .map(([country, count]) => ({ country, count }))
      .sort((a, b) => b.count - a.count),
    byDevice: Array.from(deviceMap.entries())
      .map(([device, count]) => ({ device, count }))
      .sort((a, b) => b.count - a.count),
    byOs: Array.from(osMap.entries())
      .map(([os, count]) => ({ os, count }))
      .sort((a, b) => b.count - a.count),
    linkStats,
  };
}

export function buildCloudflareMigrationBundle(): { schemaSql: string; workerTs: string } {
  const schemaSql = `-- AppForge Download Tracker — Schéma Cloudflare D1
CREATE TABLE IF NOT EXISTS dt_apps (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dt_files (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL REFERENCES dt_apps(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  file_type TEXT NOT NULL,
  drive_file_id TEXT NOT NULL,
  drive_share_url TEXT NOT NULL,
  direct_download_url TEXT NOT NULL,
  stream_url TEXT DEFAULT '',
  size_bytes INTEGER,
  notes TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dt_links (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  app_id TEXT NOT NULL REFERENCES dt_apps(id) ON DELETE CASCADE,
  file_id TEXT NOT NULL REFERENCES dt_files(id) ON DELETE CASCADE,
  label TEXT DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  redirect_mode TEXT NOT NULL DEFAULT 'relay',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dt_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL, -- 'click' | 'download_request' | 'verified_complete' | 'bot_blocked'
  link_id TEXT NOT NULL,
  code TEXT NOT NULL,
  app_id TEXT NOT NULL,
  file_id TEXT NOT NULL,
  version TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  is_bot INTEGER NOT NULL DEFAULT 0,
  bot_reason TEXT DEFAULT '',
  device_type TEXT DEFAULT 'unknown',
  os TEXT DEFAULT 'Inconnu',
  browser TEXT DEFAULT 'Inconnu',
  country TEXT DEFAULT '',
  referrer_host TEXT DEFAULT '',
  bytes_sent INTEGER,
  transfer_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dt_events_link_created ON dt_events(link_id, created_at);
CREATE INDEX IF NOT EXISTS idx_dt_events_app_type ON dt_events(app_id, type);
CREATE INDEX IF NOT EXISTS idx_dt_links_code ON dt_links(code);
`;

  const workerTs = `// AppForge Download Tracker — Squelette Cloudflare Worker + D1
export interface Env {
  DB: D1Database;
  ADMIN_TOKEN: string;
  VISITOR_SALT: string;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const ua = req.headers.get('user-agent') || '';
    const country = req.headers.get('cf-ipcountry') || '';
    const isBot = /bot|crawler|spider|whatsapp|telegrambot|facebookexternalhit|curl\\//i.test(ua);

    if (url.pathname.startsWith('/d/')) {
      const parts = url.pathname.split('/').filter(Boolean);
      const code = parts[1] || '';
      const action = parts[2] || 'click';
      const link = await env.DB.prepare(
        'SELECT l.id, l.code, l.app_id, l.file_id, l.active, f.version, f.direct_download_url FROM dt_links l JOIN dt_files f ON f.id = l.file_id WHERE l.code = ? AND l.active = 1 AND f.active = 1'
      ).bind(code).first<{ id: string; code: string; app_id: string; file_id: string; version: string; direct_download_url: string }>();
      if (!link) return new Response('Lien introuvable ou désactivé.', { status: 404 });

      const type = isBot ? 'bot_blocked' : action === 'download' ? 'download_request' : 'click';
      await env.DB.prepare(
        'INSERT INTO dt_events (id, type, link_id, code, app_id, file_id, version, visitor_hash, is_bot, country, transfer_verified, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)'
      ).bind(crypto.randomUUID(), type, link.id, link.code, link.app_id, link.file_id, link.version, 'cf-hash', isBot ? 1 : 0, country, new Date().toISOString()).run();

      return Response.redirect(link.direct_download_url, 302);
    }

    return new Response('AppForge Download Tracker Worker prêt.', { status: 200 });
  },
};
`;

  return { schemaSql, workerTs };
}
