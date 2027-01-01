import path from 'path';
import type express from 'express';
import { Readable } from 'stream';
import {
  buildCloudflareMigrationBundle,
  buildGoogleDriveUrls,
  cleanText,
  computeTrackerStats,
  csvCell,
  detectBot,
  escapeHtml,
  extractGoogleDriveFileId,
  extractReferrerHost,
  filterTrackerEvents,
  generateShortCode,
  hashVisitor,
  isAllowedDriveUrl,
  isValidStreamHttpsUrl,
  loadTrackerDb,
  newId,
  parseDeviceInfo,
  PRESET_APPFORGE_APPS,
  sanitizeShortCode,
  saveTrackerDb,
  slugify,
  type TrackerDb,
  type TrackerDriveCheck,
  type TrackerEvent,
  type TrackerFileType,
  type TrackerRedirectMode,
} from './downloadTrackerStore';

const VALID_FILE_TYPES = new Set<TrackerFileType>(['APK', 'HTML', 'ZIP', 'PDF', 'DOC', 'AUTRE']);

function resolveClientIp(req: express.Request): string {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return fwd || req.socket.remoteAddress || 'unknown';
}

function resolveCountry(req: express.Request): string {
  const headers = ['cf-ipcountry', 'x-appengine-country', 'x-vercel-ip-country', 'x-country-code'];
  for (const h of headers) {
    const val = cleanText(req.headers[h], 8).toUpperCase();
    if (val && val !== 'XX' && val !== 'ZZ') return val;
  }
  return '';
}

function isPrivateOrLocalHost(hostRaw: string): boolean {
  const host = String(hostRaw || '').split(':')[0].toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === '::1' || host === '0.0.0.0' || /^127\./.test(host)) return true;
  return false;
}

function publicBaseUrlFromReq(req: express.Request, db: TrackerDb): string {
  if (db.settings.publicBaseUrl) {
    try {
      const parsed = new URL(db.settings.publicBaseUrl);
      if (!isPrivateOrLocalHost(parsed.hostname)) return db.settings.publicBaseUrl.replace(/\/$/, '');
    } catch {
      // ignore malformed URL
    }
  }
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  if (!host || isPrivateOrLocalHost(host)) return '';
  return `${proto}://${host}`;
}

function isAllowedCapacitorOrigin(origin: string): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'capacitor:' && parsed.hostname === 'localhost') return true;
    if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.hostname === 'localhost') return true;
    return false;
  } catch {
    return false;
  }
}

export interface TrackerAuthUser {
  uid: string;
  email: string;
}

export function registerDownloadTrackerRoutes(
  app: express.Express,
  verifyFirebaseUser: (req: express.Request) => Promise<TrackerAuthUser | null>,
  dataFilePath: string
) {
  const dbPath = path.resolve(dataFilePath);
  const trackerBuckets = new Map<string, number[]>();

  function allowTrackerRate(key: string, maxPerMin: number): boolean {
    const now = Date.now();
    const limit = Math.max(5, Math.min(300, maxPerMin || 40));
    const prev = (trackerBuckets.get(key) || []).filter((ts) => now - ts < 60_000);
    if (prev.length >= limit) {
      trackerBuckets.set(key, prev);
      return false;
    }
    prev.push(now);
    trackerBuckets.set(key, prev);
    if (trackerBuckets.size > 5000) {
      const cutoff = now - 60_000;
      for (const [k, list] of trackerBuckets.entries()) {
        if (!list.some((t) => t >= cutoff)) trackerBuckets.delete(k);
      }
    }
    return true;
  }

  function appendEvent(db: TrackerDb, ev: TrackerEvent) {
    db.events.push(ev);
    // Bound in-file event history cleanly (keep latest 20,000 real events)
    if (db.events.length > 20_000) {
      db.events = db.events.slice(-20_000);
    }
    saveTrackerDb(dbPath, db);
  }

  function buildEvent(
    req: express.Request,
    db: TrackerDb,
    type: TrackerEvent['type'],
    link: TrackerDb['links'][number],
    file: TrackerDb['files'][number],
    bytesSent: number | null = null,
    transferVerified = false
  ): TrackerEvent {
    const ua = String(req.headers['user-agent'] || '');
    const bot = db.settings.botProtectionEnabled ? detectBot(ua) : { isBot: false, reason: '' };
    const dev = parseDeviceInfo(ua);
    const nowIso = new Date().toISOString();
    const dayIso = nowIso.slice(0, 10);
    const ip = resolveClientIp(req);
    return {
      id: newId('evt'),
      type: bot.isBot && type !== 'verified_complete' ? 'bot_blocked' : type,
      linkId: link.id,
      code: link.code,
      appId: link.appId,
      fileId: link.fileId,
      version: file.version,
      visitorHash: hashVisitor(ip, ua, dayIso, db.settings.salt),
      isBot: bot.isBot,
      botReason: bot.reason,
      deviceType: dev.deviceType,
      os: dev.os,
      browser: dev.browser,
      country: resolveCountry(req),
      referrerHost: extractReferrerHost(String(req.headers.referer || '')),
      bytesSent,
      transferVerified,
      createdAt: nowIso,
    };
  }

  // -------- PUBLIC SHORT LINK & TRACKING ROUTES (No login required for end-users) --------
  app.get('/d/:code', (req, res) => {
    const code = sanitizeShortCode(String(req.params.code || ''));
    const db = loadTrackerDb(dbPath);
    const link = db.links.find((l) => l.code === code);
    if (!link || !link.active) {
      res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8').send(
        `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lien indisponible</title></head><body style="font-family:sans-serif;background:#0b1120;color:#e2e8f0;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:20px;margin:0"><div style="max-width:440px;background:#111827;border:1px solid #263244;border-radius:14px;padding:24px;text-align:center"><h1 style="font-size:18px;margin:0 0 8px">Lien de téléchargement indisponible</h1><p style="font-size:13px;color:#94a3b8;margin:0">Ce lien est inexistant ou a été désactivé par l’éditeur.</p></div></body></html>`
      );
      return;
    }

    const file = db.files.find((f) => f.id === link.fileId && f.active);
    const appRow = db.apps.find((a) => a.id === link.appId && a.active);
    if (!file) {
      res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8').send(
        `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Fichier indisponible</title></head><body style="font-family:sans-serif;background:#0b1120;color:#e2e8f0;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:20px;margin:0"><div style="max-width:440px;background:#111827;border:1px solid #263244;border-radius:14px;padding:24px;text-align:center"><h1 style="font-size:18px;margin:0 0 8px">Fichier temporairement indisponible</h1><p style="font-size:13px;color:#94a3b8;margin:0">Ce fichier n’est plus publié.</p></div></body></html>`
      );
      return;
    }

    const ip = resolveClientIp(req);
    const rateKey = `click:${hashVisitor(ip, String(req.headers['user-agent'] || ''), 'rate', db.settings.salt)}:${code}`;
    if (!allowTrackerRate(rateKey, db.settings.rateLimitPerMinute)) {
      res.status(429).send('Trop de requêtes répétées. Patientez quelques secondes avant de réessayer.');
      return;
    }

    appendEvent(db, buildEvent(req, db, 'click', link, file));

    const forceDirect = req.query.direct === '1';
    const mode = forceDirect ? 'direct302' : link.redirectMode || db.settings.defaultRedirectMode;
    if (mode === 'direct302') {
      res.redirect(302, `/d/${encodeURIComponent(code)}/download`);
      return;
    }

    const safeAppName = escapeHtml(appRow?.name || 'Application AppForge');
    const safeFileName = escapeHtml(file.name);
    const safeVersion = escapeHtml(file.version);
    const safeType = escapeHtml(file.fileType);
    const hasStream = isValidStreamHttpsUrl(file.streamUrl);
    const downloadHref = `/d/${encodeURIComponent(code)}/download`;
    const streamHref = `/d/${encodeURIComponent(code)}/stream`;
    const sizeTxt = file.sizeBytes && file.sizeBytes > 0 ? `${(file.sizeBytes / (1024 * 1024)).toFixed(2)} Mo` : 'Sécurisé';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(`<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
  <title>Télécharger ${safeFileName} — ${safeAppName}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
      padding: 16px; background: linear-gradient(180deg, #0b1120 0%, #0f172a 100%);
      color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      width: 100%; max-width: 440px; background: #111827; border: 1px solid #263244;
      border-radius: 16px; padding: 22px; box-shadow: 0 20px 40px rgba(0,0,0,0.35);
    }
    .brand { font-size: 11px; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #60a5fa; }
    h1 { font-size: 19px; margin: 8px 0 4px; word-break: break-word; }
    .sub { font-size: 13px; color: #94a3b8; margin: 0 0 16px; }
    .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 18px; }
    .meta div { background: #1e293b; border: 1px solid #2d3b50; border-radius: 10px; padding: 8px; text-align: center; }
    .meta small { display: block; font-size: 10px; color: #94a3b8; }
    .meta strong { display: block; font-size: 12px; font-family: ui-monospace, monospace; margin-top: 2px; }
    .btn {
      display: block; width: 100%; text-align: center; text-decoration: none;
      padding: 12px 14px; border-radius: 10px; font-weight: 700; font-size: 14px;
      background: #2563eb; color: #fff; margin-bottom: 8px;
    }
    .note { font-size: 11px; color: #94a3b8; line-height: 1.45; margin-top: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand">AppForge Download</div>
    <h1>${safeFileName}</h1>
    <p class="sub">${safeAppName}</p>
    <div class="meta">
      <div><small>Version</small><strong>${safeVersion}</strong></div>
      <div><small>Format</small><strong>${safeType}</strong></div>
      <div><small>Fichier</small><strong>${escapeHtml(sizeTxt)}</strong></div>
    </div>
    <a class="btn" href="${hasStream ? escapeHtml(streamHref) : escapeHtml(downloadHref)}">Télécharger maintenant</a>
    <p class="note">
      ${hasStream
        ? 'Le téléchargement est relayé de manière sécurisée afin de vérifier la fin du transfert.'
        : 'Cliquez sur « Télécharger maintenant » pour démarrer le téléchargement de cette version.'}
    </p>
  </div>
</body>
</html>`);
  });

  app.get('/d/:code/download', (req, res) => {
    const code = sanitizeShortCode(String(req.params.code || ''));
    const db = loadTrackerDb(dbPath);
    const link = db.links.find((l) => l.code === code && l.active);
    if (!link) {
      res.status(404).send('Lien introuvable ou désactivé.');
      return;
    }
    const file = db.files.find((f) => f.id === link.fileId && f.active);
    if (!file || !isAllowedDriveUrl(file.directDownloadUrl)) {
      res.status(404).send('Fichier Google Drive invalide ou désactivé.');
      return;
    }

    const ip = resolveClientIp(req);
    const rateKey = `dl:${hashVisitor(ip, String(req.headers['user-agent'] || ''), 'rate', db.settings.salt)}:${code}`;
    if (!allowTrackerRate(rateKey, db.settings.rateLimitPerMinute)) {
      res.status(429).send('Trop de demandes de téléchargement. Patientez quelques secondes.');
      return;
    }

    appendEvent(db, buildEvent(req, db, 'download_request', link, file));
    res.redirect(302, file.directDownloadUrl);
  });

  // Verified transfer stream relay (ONLY for explicit allowlisted public HTTPS direct file URLs)
  app.get('/d/:code/stream', async (req, res) => {
    const code = sanitizeShortCode(String(req.params.code || ''));
    const db = loadTrackerDb(dbPath);
    const link = db.links.find((l) => l.code === code && l.active);
    if (!link) {
      res.status(404).send('Lien introuvable ou désactivé.');
      return;
    }
    const file = db.files.find((f) => f.id === link.fileId && f.active);
    if (!file || !isValidStreamHttpsUrl(file.streamUrl)) {
      res.redirect(302, `/d/${encodeURIComponent(code)}/download`);
      return;
    }

    const ip = resolveClientIp(req);
    const rateKey = `st:${hashVisitor(ip, String(req.headers['user-agent'] || ''), 'rate', db.settings.salt)}:${code}`;
    if (!allowTrackerRate(rateKey, db.settings.rateLimitPerMinute)) {
      res.status(429).send('Trop de demandes répétées. Patientez quelques secondes.');
      return;
    }

    appendEvent(db, buildEvent(req, db, 'download_request', link, file));

    try {
      const upstream = await fetch(file.streamUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(120_000),
      });
      if (!upstream.ok || !upstream.body) {
        res.status(502).send('Le serveur distant n’a pas permis le téléchargement.');
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const contentLength = upstream.headers.get('content-length');
      const safeDownloadName = `${slugify(file.name)}-${slugify(file.version)}.${file.fileType.toLowerCase() === 'autre' ? 'bin' : file.fileType.toLowerCase()}`;

      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${safeDownloadName}"`);
      res.setHeader('Cache-Control', 'no-store');
      if (contentLength) res.setHeader('Content-Length', contentLength);

      let bytesSent = 0;
      let streamCompleted = false;
      let clientClosedEarly = false;

      req.on('aborted', () => {
        clientClosedEarly = true;
      });
      res.on('close', () => {
        if (!res.writableEnded) clientClosedEarly = true;
      });
      res.on('finish', () => {
        if (streamCompleted && !clientClosedEarly && res.writableEnded && bytesSent > 0) {
          const freshDb = loadTrackerDb(dbPath);
          appendEvent(freshDb, buildEvent(req, freshDb, 'verified_complete', link, file, bytesSent, true));
        }
      });

      const nodeStream = Readable.fromWeb(upstream.body as unknown as import('stream/web').ReadableStream<Uint8Array>);
      nodeStream.on('data', (chunk: Buffer) => {
        bytesSent += chunk.length;
      });
      nodeStream.on('end', () => {
        streamCompleted = true;
      });
      nodeStream.on('error', () => {
        clientClosedEarly = true;
        if (!res.headersSent) res.status(502).send('Erreur pendant le transfert.');
        else res.destroy();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(502).send('Impossible de relayer le fichier distant pour vérification.');
      }
    }
  });

  // CORS strictly for Capacitor Android WebView origins talking to a configured public server URL
  app.use('/api/tracker', (req, res, next) => {
    const origin = String(req.headers.origin || '');
    if (isAllowedCapacitorOrigin(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization,Content-Type');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  // Public non-sensitive health check so Android APK / Settings can verify a public tracker URL
  app.get('/api/tracker/health', (req, res) => {
    const db = loadTrackerDb(dbPath);
    res.json({
      ok: true,
      service: 'appforge-download-tracker',
      detectedBaseUrl: publicBaseUrlFromReq(req, db),
    });
  });

  // -------- AUTHENTICATED ADMIN API (/api/tracker/*) --------
  app.use('/api/tracker', async (req, res, next) => {
    const user = await verifyFirebaseUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentification Google requise pour accéder à AppForge Download Tracker.' });
      return;
    }
    if (!allowTrackerRate(`api:${user.uid}`, 120)) {
      res.status(429).json({ error: 'Trop de requêtes API. Patientez quelques instants.' });
      return;
    }
    (req as express.Request & { trackerUser?: TrackerAuthUser }).trackerUser = user;
    next();
  });

  app.get('/api/tracker/bootstrap', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const stats = computeTrackerStats(db);
    res.json({
      apps: db.apps,
      files: db.files,
      links: db.links,
      events: db.events.slice(-250).reverse(),
      stats,
      settings: {
        publicBaseUrl: db.settings.publicBaseUrl,
        botProtectionEnabled: db.settings.botProtectionEnabled,
        rateLimitPerMinute: db.settings.rateLimitPerMinute,
        defaultRedirectMode: db.settings.defaultRedirectMode,
        retentionDays: db.settings.retentionDays,
      },
      detectedBaseUrl: publicBaseUrlFromReq(req, db),
    });
  });

  app.post('/api/tracker/apps', (req, res) => {
    const name = cleanText(req.body?.name, 80);
    const description = cleanText(req.body?.description, 300);
    if (name.length < 2) {
      res.status(400).json({ error: 'Le nom de l’application doit contenir au moins 2 caractères.' });
      return;
    }
    const db = loadTrackerDb(dbPath);
    const baseSlug = slugify(cleanText(req.body?.slug, 48) || name);
    if (db.apps.some((a) => a.slug === baseSlug)) {
      res.status(409).json({ error: 'Une application avec cet identifiant existe déjà.' });
      return;
    }
    const now = new Date().toISOString();
    const row = {
      id: newId('app'),
      name,
      slug: baseSlug,
      description,
      active: req.body?.active !== false,
      createdAt: now,
      updatedAt: now,
    };
    db.apps.push(row);
    saveTrackerDb(dbPath, db);
    res.status(201).json({ app: row });
  });

  app.post('/api/tracker/apps/presets', (_req, res) => {
    const db = loadTrackerDb(dbPath);
    const now = new Date().toISOString();
    let created = 0;
    for (const p of PRESET_APPFORGE_APPS) {
      const slug = slugify(p.name);
      if (db.apps.some((a) => a.slug === slug)) continue;
      db.apps.push({
        id: newId('app'),
        name: p.name,
        slug,
        description: p.description,
        active: true,
        createdAt: now,
        updatedAt: now,
      });
      created += 1;
    }
    saveTrackerDb(dbPath, db);
    res.json({ created, apps: db.apps });
  });

  app.patch('/api/tracker/apps/:id', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const target = db.apps.find((a) => a.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Application introuvable.' });
      return;
    }
    if (req.body?.name !== undefined) {
      const name = cleanText(req.body.name, 80);
      if (name.length < 2) {
        res.status(400).json({ error: 'Nom invalide.' });
        return;
      }
      target.name = name;
    }
    if (req.body?.description !== undefined) target.description = cleanText(req.body.description, 300);
    if (req.body?.active !== undefined) target.active = Boolean(req.body.active);
    target.updatedAt = new Date().toISOString();
    saveTrackerDb(dbPath, db);
    res.json({ app: target });
  });

  app.delete('/api/tracker/apps/:id', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const before = db.apps.length;
    db.apps = db.apps.filter((a) => a.id !== req.params.id);
    if (db.apps.length === before) {
      res.status(404).json({ error: 'Application introuvable.' });
      return;
    }
    db.files = db.files.filter((f) => f.appId !== req.params.id);
    db.links = db.links.filter((l) => l.appId !== req.params.id);
    saveTrackerDb(dbPath, db);
    res.json({ ok: true });
  });

  app.post('/api/tracker/files', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const appId = cleanText(req.body?.appId, 80);
    const appRow = db.apps.find((a) => a.id === appId);
    if (!appRow) {
      res.status(400).json({ error: 'Sélectionnez une application valide.' });
      return;
    }
    const name = cleanText(req.body?.name, 120);
    const version = cleanText(req.body?.version || '1.0.0', 32) || '1.0.0';
    const rawType = cleanText(req.body?.fileType || 'APK', 16).toUpperCase() as TrackerFileType;
    const fileType: TrackerFileType = VALID_FILE_TYPES.has(rawType) ? rawType : 'AUTRE';
    const driveInput = cleanText(req.body?.driveShareUrl || req.body?.driveFileId, 600);
    const driveFileId = extractGoogleDriveFileId(driveInput);
    if (!driveFileId) {
      res.status(400).json({ error: 'Lien ou identifiant Google Drive invalide.' });
      return;
    }
    if (name.length < 2) {
      res.status(400).json({ error: 'Indiquez le nom du fichier.' });
      return;
    }
    const streamUrlRaw = cleanText(req.body?.streamUrl, 600);
    if (streamUrlRaw && !isValidStreamHttpsUrl(streamUrlRaw)) {
      res.status(400).json({ error: 'L’URL de relais direct doit être une URL HTTPS publique valide.' });
      return;
    }

    const sizeNum = req.body?.sizeBytes !== undefined && req.body?.sizeBytes !== '' && req.body?.sizeBytes !== null
      ? Number(req.body.sizeBytes)
      : null;
    const urls = buildGoogleDriveUrls(driveFileId);
    const now = new Date().toISOString();

    const file = {
      id: newId('file'),
      appId,
      name,
      version,
      fileType,
      driveFileId,
      driveShareUrl: urls.shareUrl,
      directDownloadUrl: urls.directDownloadUrl,
      streamUrl: streamUrlRaw,
      sizeBytes: sizeNum !== null && Number.isFinite(sizeNum) && sizeNum > 0 ? Math.round(sizeNum) : null,
      notes: cleanText(req.body?.notes, 500),
      active: req.body?.active !== false,
      lastCheck: null,
      createdAt: now,
      updatedAt: now,
    };
    db.files.push(file);

    // Automatically generate a short download link if requested (default true)
    let createdLink = null;
    if (req.body?.autoCreateLink !== false) {
      const requestedCode = sanitizeShortCode(cleanText(req.body?.customCode, 40));
      let code = requestedCode || generateShortCode(appRow.slug);
      while (db.links.some((l) => l.code === code)) {
        code = generateShortCode(appRow.slug);
      }
      createdLink = {
        id: newId('lnk'),
        code,
        appId,
        fileId: file.id,
        label: cleanText(req.body?.linkLabel || `${appRow.name} ${version}`, 120),
        active: true,
        redirectMode: (req.body?.redirectMode === 'direct302' ? 'direct302' : db.settings.defaultRedirectMode) as TrackerRedirectMode,
        createdAt: now,
        updatedAt: now,
      };
      db.links.push(createdLink);
    }

    saveTrackerDb(dbPath, db);
    res.status(201).json({ file, link: createdLink });
  });

  app.patch('/api/tracker/files/:id', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const target = db.files.find((f) => f.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Fichier introuvable.' });
      return;
    }
    if (req.body?.name !== undefined) {
      const name = cleanText(req.body.name, 120);
      if (name.length < 2) {
        res.status(400).json({ error: 'Nom invalide.' });
        return;
      }
      target.name = name;
    }
    if (req.body?.version !== undefined) target.version = cleanText(req.body.version, 32) || target.version;
    if (req.body?.fileType !== undefined) {
      const ft = cleanText(req.body.fileType, 16).toUpperCase() as TrackerFileType;
      if (VALID_FILE_TYPES.has(ft)) target.fileType = ft;
    }
    if (req.body?.driveShareUrl !== undefined) {
      const did = extractGoogleDriveFileId(cleanText(req.body.driveShareUrl, 600));
      if (!did) {
        res.status(400).json({ error: 'Lien Google Drive invalide.' });
        return;
      }
      const urls = buildGoogleDriveUrls(did);
      target.driveFileId = did;
      target.driveShareUrl = urls.shareUrl;
      target.directDownloadUrl = urls.directDownloadUrl;
    }
    if (req.body?.streamUrl !== undefined) {
      const sUrl = cleanText(req.body.streamUrl, 600);
      if (sUrl && !isValidStreamHttpsUrl(sUrl)) {
        res.status(400).json({ error: 'URL de relais direct HTTPS invalide.' });
        return;
      }
      target.streamUrl = sUrl;
    }
    if (req.body?.notes !== undefined) target.notes = cleanText(req.body.notes, 500);
    if (req.body?.active !== undefined) target.active = Boolean(req.body.active);
    target.updatedAt = new Date().toISOString();
    saveTrackerDb(dbPath, db);
    res.json({ file: target });
  });

  app.delete('/api/tracker/files/:id', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const before = db.files.length;
    db.files = db.files.filter((f) => f.id !== req.params.id);
    if (db.files.length === before) {
      res.status(404).json({ error: 'Fichier introuvable.' });
      return;
    }
    db.links = db.links.filter((l) => l.fileId !== req.params.id);
    saveTrackerDb(dbPath, db);
    res.json({ ok: true });
  });

  app.post('/api/tracker/links', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const fileId = cleanText(req.body?.fileId, 80);
    const file = db.files.find((f) => f.id === fileId);
    if (!file) {
      res.status(400).json({ error: 'Sélectionnez un fichier valide.' });
      return;
    }
    const appRow = db.apps.find((a) => a.id === file.appId);
    const requested = sanitizeShortCode(cleanText(req.body?.code, 40));
    if (requested && db.links.some((l) => l.code === requested)) {
      res.status(409).json({ error: 'Ce lien court personnalisé est déjà utilisé.' });
      return;
    }
    let code = requested || generateShortCode(appRow?.slug || 'app');
    while (db.links.some((l) => l.code === code)) {
      code = generateShortCode(appRow?.slug || 'app');
    }
    const now = new Date().toISOString();
    const link = {
      id: newId('lnk'),
      code,
      appId: file.appId,
      fileId: file.id,
      label: cleanText(req.body?.label || `${file.name} ${file.version}`, 120),
      active: req.body?.active !== false,
      redirectMode: (req.body?.redirectMode === 'direct302' ? 'direct302' : req.body?.redirectMode === 'relay' ? 'relay' : db.settings.defaultRedirectMode) as TrackerRedirectMode,
      createdAt: now,
      updatedAt: now,
    };
    db.links.push(link);
    saveTrackerDb(dbPath, db);
    res.status(201).json({ link });
  });

  app.patch('/api/tracker/links/:id', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const target = db.links.find((l) => l.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Lien introuvable.' });
      return;
    }
    if (req.body?.code !== undefined) {
      const nextCode = sanitizeShortCode(cleanText(req.body.code, 40));
      if (!nextCode) {
        res.status(400).json({ error: 'Code court invalide.' });
        return;
      }
      if (db.links.some((l) => l.id !== target.id && l.code === nextCode)) {
        res.status(409).json({ error: 'Ce code court est déjà utilisé.' });
        return;
      }
      target.code = nextCode;
    }
    if (req.body?.label !== undefined) target.label = cleanText(req.body.label, 120);
    if (req.body?.active !== undefined) target.active = Boolean(req.body.active);
    if (req.body?.redirectMode === 'relay' || req.body?.redirectMode === 'direct302') {
      target.redirectMode = req.body.redirectMode;
    }
    target.updatedAt = new Date().toISOString();
    saveTrackerDb(dbPath, db);
    res.json({ link: target });
  });

  app.delete('/api/tracker/links/:id', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const before = db.links.length;
    db.links = db.links.filter((l) => l.id !== req.params.id);
    if (db.links.length === before) {
      res.status(404).json({ error: 'Lien introuvable.' });
      return;
    }
    saveTrackerDb(dbPath, db);
    res.json({ ok: true });
  });

  // SSRF-safe Google Drive public accessibility check (restricted strictly to Drive hosts)
  app.post('/api/tracker/check-drive', async (req, res) => {
    const rawUrl = cleanText(req.body?.driveShareUrl || req.body?.driveFileId, 600);
    const driveFileId = extractGoogleDriveFileId(rawUrl);
    if (!driveFileId) {
      res.status(400).json({ error: 'Lien ou identifiant Google Drive invalide.' });
      return;
    }
    const urls = buildGoogleDriveUrls(driveFileId);
    const checkedAt = new Date().toISOString();

    let result: TrackerDriveCheck;
    try {
      const resp = await fetch(urls.directDownloadUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });
      const loc = String(resp.headers.get('location') || '');
      const contentType = cleanText(resp.headers.get('content-type') || '', 80);
      const redirectedToLogin = /accounts\.google\.com|servicelogin/i.test(loc);

      if (redirectedToLogin || resp.status === 401 || resp.status === 403) {
        result = {
          accessible: false,
          status: resp.status,
          needsPublicPermission: true,
          message: 'Fichier privé ou accès restreint : passez le partage Google Drive en « Tous les utilisateurs disposant du lien (Lecteur) ».',
          contentType,
          checkedAt,
        };
      } else if (resp.status === 404) {
        result = {
          accessible: false,
          status: 404,
          needsPublicPermission: false,
          message: 'Fichier introuvable sur Google Drive (supprimé ou identifiant erroné).',
          contentType,
          checkedAt,
        };
      } else {
        result = {
          accessible: true,
          status: resp.status,
          needsPublicPermission: false,
          message: 'Accessible publiquement via Google Drive (note : un avertissement antivirus Drive peut apparaître pour les gros APK).',
          contentType,
          checkedAt,
        };
      }
    } catch {
      result = {
        accessible: false,
        status: 0,
        needsPublicPermission: false,
        message: 'Vérification réseau impossible depuis le serveur. Vérifiez les permissions directement sur Google Drive.',
        contentType: '',
        checkedAt,
      };
    }

    const fileId = cleanText(req.body?.fileId, 80);
    if (fileId) {
      const db = loadTrackerDb(dbPath);
      const target = db.files.find((f) => f.id === fileId);
      if (target) {
        target.lastCheck = result;
        target.updatedAt = checkedAt;
        saveTrackerDb(dbPath, db);
      }
    }

    res.json({ driveFileId, urls, check: result });
  });

  app.get('/api/tracker/stats', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const stats = computeTrackerStats(db, {
      appId: cleanText(req.query.appId, 80) || undefined,
      fileId: cleanText(req.query.fileId, 80) || undefined,
      version: cleanText(req.query.version, 32) || undefined,
      startDate: cleanText(req.query.startDate, 20) || undefined,
      endDate: cleanText(req.query.endDate, 20) || undefined,
    });
    res.json(stats);
  });

  app.get('/api/tracker/events', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const includeBots = req.query.includeBots === '1';
    const typeFilter = cleanText(req.query.type, 24);
    const filtered = filterTrackerEvents(db, {
      appId: cleanText(req.query.appId, 80) || undefined,
      fileId: cleanText(req.query.fileId, 80) || undefined,
      version: cleanText(req.query.version, 32) || undefined,
      startDate: cleanText(req.query.startDate, 20) || undefined,
      endDate: cleanText(req.query.endDate, 20) || undefined,
      includeBots,
    }).filter((ev) => !typeFilter || ev.type === typeFilter);
    const limit = Math.min(500, Math.max(10, Number(req.query.limit) || 200));
    res.json({ events: filtered.slice(-limit).reverse(), total: filtered.length });
  });

  app.patch('/api/tracker/settings', (req, res) => {
    const db = loadTrackerDb(dbPath);
    if (req.body?.publicBaseUrl !== undefined) {
      const u = cleanText(req.body.publicBaseUrl, 240);
      if (u && !/^https?:\/\//i.test(u)) {
        res.status(400).json({ error: 'L’URL publique doit commencer par http:// ou https://.' });
        return;
      }
      db.settings.publicBaseUrl = u.replace(/\/$/, '');
    }
    if (req.body?.botProtectionEnabled !== undefined) {
      db.settings.botProtectionEnabled = Boolean(req.body.botProtectionEnabled);
    }
    if (req.body?.rateLimitPerMinute !== undefined) {
      const n = Number(req.body.rateLimitPerMinute);
      if (Number.isFinite(n)) db.settings.rateLimitPerMinute = Math.max(5, Math.min(300, Math.round(n)));
    }
    if (req.body?.defaultRedirectMode === 'relay' || req.body?.defaultRedirectMode === 'direct302') {
      db.settings.defaultRedirectMode = req.body.defaultRedirectMode;
    }
    saveTrackerDb(dbPath, db);
    res.json({
      settings: {
        publicBaseUrl: db.settings.publicBaseUrl,
        botProtectionEnabled: db.settings.botProtectionEnabled,
        rateLimitPerMinute: db.settings.rateLimitPerMinute,
        defaultRedirectMode: db.settings.defaultRedirectMode,
        retentionDays: db.settings.retentionDays,
      },
    });
  });

  app.get('/api/tracker/export/cloudflare', (_req, res) => {
    res.json(buildCloudflareMigrationBundle());
  });

  app.get('/api/tracker/export/events-csv', (req, res) => {
    const db = loadTrackerDb(dbPath);
    const appMap = new Map(db.apps.map((a) => [a.id, a.name]));
    const fileMap = new Map(db.files.map((f) => [f.id, f.name]));
    const rows = filterTrackerEvents(db, {
      appId: cleanText(req.query.appId, 80) || undefined,
      fileId: cleanText(req.query.fileId, 80) || undefined,
      version: cleanText(req.query.version, 32) || undefined,
      includeBots: req.query.includeBots === '1',
    }).slice(-2000).reverse();

    const header = ['Date', 'Type', 'Code lien', 'Application', 'Fichier', 'Version', 'Bot', 'Raison bot', 'Appareil', 'OS', 'Navigateur', 'Pays', 'Referrer', 'Octets envoyés', 'Transfert vérifié'];
    const lines = [
      header.map(csvCell).join(';'),
      ...rows.map((ev) =>
        [
          ev.createdAt,
          ev.type,
          ev.code,
          appMap.get(ev.appId) || ev.appId,
          fileMap.get(ev.fileId) || ev.fileId,
          ev.version,
          ev.isBot ? 'Oui' : 'Non',
          ev.botReason,
          ev.deviceType,
          ev.os,
          ev.browser,
          ev.country,
          ev.referrerHost,
          ev.bytesSent ?? '',
          ev.transferVerified ? 'Oui' : 'Non',
        ]
          .map(csvCell)
          .join(';')
      ),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="appforge-download-events.csv"');
    res.send('\uFEFF' + lines.join('\n'));
  });
}
