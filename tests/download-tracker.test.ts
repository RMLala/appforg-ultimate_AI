import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import {
  buildCloudflareMigrationBundle,
  buildGoogleDriveUrls,
  computeTrackerStats,
  defaultTrackerDb,
  detectBot,
  extractGoogleDriveFileId,
  hashVisitor,
  isAllowedDriveUrl,
  isPrivateHostname,
  isValidStreamHttpsUrl,
  loadTrackerDb,
  parseDeviceInfo,
  saveTrackerDb,
  sanitizeShortCode,
} from '../server/downloadTrackerStore';
import { registerDownloadTrackerRoutes } from '../server/downloadTrackerRoutes';
import { parseFileMetadataFromName } from '../src/lib/driveTracker';
import { isLocalhostUrl, resolvePublicTrackerBaseUrl } from '../src/lib/downloadTrackerApi';

async function run() {
  // 1. Google Drive ID extraction
  assert.equal(
    extractGoogleDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123/view?usp=sharing'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz123'
  );
  assert.equal(
    extractGoogleDriveFileId('https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz456'),
    '1AbCdEfGhIjKlMnOpQrStUvWxYz456'
  );
  assert.equal(extractGoogleDriveFileId('https://evil.example.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz123/view'), '');
  assert.equal(extractGoogleDriveFileId('javascript:alert(1)'), '');

  const urls = buildGoogleDriveUrls('1AbCdEfGhIjKlMnOpQrStUvWxYz123');
  assert.equal(isAllowedDriveUrl(urls.shareUrl), true);
  assert.equal(isAllowedDriveUrl(urls.directDownloadUrl), true);

  // 2. SSRF protection
  assert.equal(isPrivateHostname('127.0.0.1'), true);
  assert.equal(isPrivateHostname('169.254.169.254'), true);
  assert.equal(isPrivateHostname('localhost'), true);
  assert.equal(isPrivateHostname('10.0.0.5'), true);
  assert.equal(isValidStreamHttpsUrl('https://127.0.0.1/file.apk'), false);
  assert.equal(isValidStreamHttpsUrl('http://cdn.example.com/app.apk'), false);
  assert.equal(isValidStreamHttpsUrl('https://cdn.example.com/app.apk'), true);

  // 3. Bot detection & device parsing
  assert.equal(detectBot('WhatsApp/2.23.20 A').isBot, true);
  assert.equal(detectBot('curl/8.4.0').isBot, true);
  const humanUa = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36';
  assert.equal(detectBot(humanUa).isBot, false);
  const dev = parseDeviceInfo(humanUa);
  assert.equal(dev.deviceType, 'mobile');
  assert.equal(dev.os, 'Android');

  // 4. Privacy-preserving daily salted visitor hash
  const h1 = hashVisitor('203.0.113.10', humanUa, '2026-12-31', 'secret-salt');
  const h2 = hashVisitor('203.0.113.10', humanUa, '2026-12-31', 'secret-salt');
  const h3 = hashVisitor('203.0.113.10', humanUa, '2027-01-01', 'secret-salt');
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.equal(h1.includes('203.0.113.10'), false);

  // 5. Short code sanitization
  assert.equal(sanitizeShortCode('Mada Courses v2.1!'), 'mada-courses-v2-1');

  // 6. Persistence across reload & strict metric separation
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'af-tracker-test-'));
  const dbPath = path.join(tmpDir, 'tracker.json');
  try {
    const db = defaultTrackerDb();
    db.apps.push({
      id: 'app_1',
      name: 'Mada Courses',
      slug: 'mada-courses',
      description: 'App test',
      active: true,
      createdAt: '2026-12-31T00:00:00.000Z',
      updatedAt: '2026-12-31T00:00:00.000Z',
    });
    saveTrackerDb(dbPath, db);
    const reloaded = loadTrackerDb(dbPath);
    assert.equal(reloaded.apps.length, 1);
    assert.equal(reloaded.apps[0].name, 'Mada Courses');

    // 7. Express end-to-end HTTP integration test (ephemeral localhost port)
    const app = express();
    app.use(express.json());
    registerDownloadTrackerRoutes(
      app,
      async (req) => {
        if (req.headers.authorization === 'Bearer valid-test-token') {
          return { uid: 'uid_test', email: 'admin@test.local' };
        }
        return null;
      },
      dbPath
    );

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    try {
      // Unauthenticated API must be rejected with 401
      const unauth = await fetch(`${base}/api/tracker/bootstrap`);
      assert.equal(unauth.status, 401);

      // Authenticated creation of file + auto short link
      const fileResp = await fetch(`${base}/api/tracker/files`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer valid-test-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          appId: 'app_1',
          name: 'Mada Courses Android',
          version: '2.1.0',
          fileType: 'APK',
          driveShareUrl: 'https://drive.google.com/file/d/1TestDriveFileIdForAppForge123/view?usp=sharing',
          customCode: 'mada-v21',
        }),
      });
      assert.equal(fileResp.status, 201);
      const fileJson = (await fileResp.json()) as { link: { code: string } };
      assert.equal(fileJson.link.code, 'mada-v21');

      // Public health check endpoint & localhost non-leakage
      const healthResp = await fetch(`${base}/api/tracker/health`);
      assert.equal(healthResp.status, 200);
      const healthJson = (await healthResp.json()) as { ok: boolean; service: string; detectedBaseUrl: string };
      assert.equal(healthJson.ok, true);
      assert.equal(healthJson.service, 'appforge-download-tracker');
      assert.equal(healthJson.detectedBaseUrl, '');

      // CORS preflight for Capacitor Android WebView origin (https://localhost)
      const corsResp = await fetch(`${base}/api/tracker/bootstrap`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://localhost' },
      });
      assert.equal(corsResp.status, 204);
      assert.equal(corsResp.headers.get('access-control-allow-origin'), 'https://localhost');

      // Human click on /d/mada-v21 (must hide Google Drive branding/links)
      const clickResp = await fetch(`${base}/d/mada-v21`, {
        headers: { 'User-Agent': humanUa },
      });
      assert.equal(clickResp.status, 200);
      const clickHtml = await clickResp.text();
      assert.equal(clickHtml.includes('Mada Courses Android'), true);
      assert.equal(clickHtml.includes('drive.google.com'), false);
      assert.equal(clickHtml.includes('Google Drive'), false);

      // Human download request on /d/mada-v21/download -> 302 to Google Drive
      const dlResp = await fetch(`${base}/d/mada-v21/download`, {
        redirect: 'manual',
        headers: { 'User-Agent': humanUa },
      });
      assert.equal(dlResp.status, 302);
      assert.equal(
        dlResp.headers.get('location'),
        'https://drive.google.com/uc?export=download&id=1TestDriveFileIdForAppForge123'
      );

      // Bot request must be blocked/classified as bot_blocked
      const botResp = await fetch(`${base}/d/mada-v21`, {
        headers: { 'User-Agent': 'WhatsApp/2.24.1 A' },
      });
      assert.equal(botResp.status, 200);

      // Reload from disk and verify strict metric separation
      const persisted = loadTrackerDb(dbPath);
      const stats = computeTrackerStats(persisted);
      assert.equal(stats.summary.totalClicks, 1);
      assert.equal(stats.summary.downloadRequests, 1);
      assert.equal(stats.summary.verifiedCompleted, 0);
      assert.equal(stats.summary.estimatedUniqueVisitors, 1);
      assert.equal(stats.summary.botEventsBlocked, 1);

      // Verify Cloudflare export bundle
      const cfBundle = buildCloudflareMigrationBundle();
      assert.equal(cfBundle.schemaSql.includes('CREATE TABLE IF NOT EXISTS dt_events'), true);
      assert.equal(cfBundle.workerTs.includes('D1Database'), true);

      // Verify standalone HTML endpoint is removed
      const standaloneResp = await fetch(`${base}/tracker/standalone`);
      assert.equal(standaloneResp.status, 404);
    } finally {
      server.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 8. Metadata extraction & smart app matching (no blind fallback to apps[0])
  const parsedNoApps = parseFileMetadataFromName(
    'BIZNAKA-Premium-v2.5.2-release-signed.apk',
    'application/vnd.android.package-archive',
    []
  );
  assert.equal(parsedNoApps.version, '2.5.2');
  assert.equal(parsedNoApps.fileType, 'APK');
  assert.equal(parsedNoApps.suggestedAppName, 'BIZNAKA Premium');
  assert.equal(parsedNoApps.matchedAppId, '');
  assert.equal(parsedNoApps.suggestedCode, 'biznaka-premium-v2-5-2');

  const parsedUnmatched = parseFileMetadataFromName(
    'BIZNAKA-Premium-v2.5.2-release-signed.apk',
    'application/vnd.android.package-archive',
    [{ id: 'app_other', name: 'Capillaire Pro', slug: 'capillaire-pro' }]
  );
  assert.equal(parsedUnmatched.matchedAppId, '');

  const parsedMatched = parseFileMetadataFromName(
    'BIZNAKA-Premium-v2.5.2-release-signed.apk',
    'application/vnd.android.package-archive',
    [
      { id: 'app_other', name: 'Capillaire Pro', slug: 'capillaire-pro' },
      { id: 'app_biz', name: 'BIZNAKA Premium', slug: 'biznaka-premium' },
    ]
  );
  assert.equal(parsedMatched.matchedAppId, 'app_biz');

  // 9. Never allow localhost/capacitor origin as public short-link base URL
  assert.equal(isLocalhostUrl('https://localhost'), true);
  assert.equal(isLocalhostUrl('http://localhost:3000'), true);
  assert.equal(isLocalhostUrl('capacitor://localhost'), true);
  assert.equal(isLocalhostUrl('https://127.0.0.1:8080'), true);
  assert.equal(isLocalhostUrl('https://dl.appforge.mg'), false);
  assert.equal(resolvePublicTrackerBaseUrl('', '', 'https://localhost'), '');
  assert.equal(resolvePublicTrackerBaseUrl('', 'https://localhost', 'https://localhost'), '');
  assert.equal(resolvePublicTrackerBaseUrl('', 'https://dl.appforge.mg/', 'https://localhost'), 'https://dl.appforge.mg');
  assert.equal(resolvePublicTrackerBaseUrl('https://cdn.appforge.mg/', '', 'https://localhost'), 'https://cdn.appforge.mg');

  console.log('ALL DOWNLOAD TRACKER TESTS PASSED');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
