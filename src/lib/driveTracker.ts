import { GoogleAuthProvider, signInWithPopup } from 'firebase/auth';
import { isCapacitorNative } from './backup';
import { auth, formatFirebaseAuthError } from './firebase';
import { nativeGoogleSignInForDrive } from './nativeGoogleAuth';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';

// Google Drive OAuth access token lives strictly in JS memory — never stored in localStorage/sessionStorage.
let driveAccessToken: string | null = null;
let driveConnectedEmail = '';

export interface DriveRemoteFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number | null;
  modifiedTime: string;
  webViewLink: string;
  shared: boolean;
}

export interface DrivePermissionItem {
  id: string;
  type: string;
  role: string;
  emailAddress?: string;
  domain?: string;
  allowFileDiscovery?: boolean;
}

export function getDriveToken(): string | null {
  return driveAccessToken;
}

export function isDriveConnected(): boolean {
  return Boolean(driveAccessToken);
}

export function getDriveConnectedEmail(): string {
  return driveConnectedEmail;
}

export function disconnectDrive(): void {
  driveAccessToken = null;
  driveConnectedEmail = '';
}

export async function connectDrive(): Promise<{ email: string }> {
  if (isCapacitorNative()) {
    try {
      const native = await nativeGoogleSignInForDrive(DRIVE_SCOPE);
      driveAccessToken = native.accessToken;
      driveConnectedEmail = native.email;
      return { email: driveConnectedEmail };
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err));
    }
  }
  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_SCOPE);
  provider.setCustomParameters({ prompt: 'select_account' });

  let result;
  try {
    result = await signInWithPopup(auth, provider);
  } catch (err) {
    throw new Error(formatFirebaseAuthError(err));
  }
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken;
  if (!token) {
    throw new Error(
      'Google Drive n’a pas retourné de jeton d’accès. Vérifiez que l’autorisation Google Drive est bien activée puis réessayez.'
    );
  }
  driveAccessToken = token;
  driveConnectedEmail = result.user.email || '';
  return { email: driveConnectedEmail };
}

async function driveFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  if (!driveAccessToken) {
    throw new Error('Connectez d’abord votre compte Google Drive.');
  }
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${driveAccessToken}`,
      ...(init.headers || {}),
    },
  });
  if (resp.status === 401) {
    driveAccessToken = null;
    driveConnectedEmail = '';
    throw new Error('Session Google Drive expirée. Veuillez vous reconnecter.');
  }
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    let msg = `Erreur Google Drive (${resp.status}).`;
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string } };
      if (parsed?.error?.message) msg = parsed.error.message;
    } catch {
      // keep default message
    }
    throw new Error(msg);
  }
  return (await resp.json()) as T;
}

export async function listDriveFiles(queryText = ''): Promise<DriveRemoteFile[]> {
  const safeQuery = queryText.trim().replace(/'/g, "\\'");
  const qParts = ['trashed = false', "mimeType != 'application/vnd.google-apps.folder'"];
  if (safeQuery) {
    qParts.push(`name contains '${safeQuery}'`);
  }
  const params = new URLSearchParams({
    q: qParts.join(' and '),
    pageSize: '40',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink,shared)',
  });

  const data = await driveFetch<{
    files?: Array<{
      id: string;
      name: string;
      mimeType?: string;
      size?: string;
      modifiedTime?: string;
      webViewLink?: string;
      shared?: boolean;
    }>;
  }>(`https://www.googleapis.com/drive/v3/files?${params.toString()}`);

  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType || 'application/octet-stream',
    sizeBytes: f.size ? Number(f.size) || null : null,
    modifiedTime: f.modifiedTime || '',
    webViewLink: f.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view`,
    shared: Boolean(f.shared),
  }));
}

export async function getDriveFilePermissions(fileId: string): Promise<DrivePermissionItem[]> {
  const data = await driveFetch<{ permissions?: DrivePermissionItem[] }>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions?fields=permissions(id,type,role,emailAddress,domain,allowFileDiscovery)`
  );
  return data.permissions || [];
}

export async function setDrivePublicReaderPermission(fileId: string): Promise<DrivePermissionItem> {
  return driveFetch<DrivePermissionItem>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/permissions`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        role: 'reader',
        type: 'anyone',
      }),
    }
  );
}

export function inferTrackerFileType(name: string, mimeType = ''): 'APK' | 'HTML' | 'ZIP' | 'PDF' | 'DOC' | 'AUTRE' {
  const lower = `${name} ${mimeType}`.toLowerCase();
  if (lower.includes('.apk') || lower.includes('android.package-archive')) return 'APK';
  if (lower.includes('.html') || lower.includes('.htm') || lower.includes('text/html')) return 'HTML';
  if (lower.includes('.zip') || lower.includes('application/zip') || lower.includes('x-zip')) return 'ZIP';
  if (lower.includes('.pdf') || lower.includes('application/pdf')) return 'PDF';
  if (
    lower.includes('.doc') ||
    lower.includes('.docx') ||
    lower.includes('wordprocessingml') ||
    lower.includes('google-apps.document')
  ) {
    return 'DOC';
  }
  return 'AUTRE';
}

export interface ParsedFileMetadata {
  cleanName: string;
  suggestedAppName: string;
  version: string;
  fileType: 'APK' | 'HTML' | 'ZIP' | 'PDF' | 'DOC' | 'AUTRE';
  matchedAppId: string;
  suggestedCode: string;
}

function slugPart(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Extracts readable file name, suggested app name, version, file type, best matching app, and suggested short code
 * from a local or Drive file name (e.g. "appforge-studio-v1.2.0-release-signed.apk").
 */
export function parseFileMetadataFromName(
  fileName: string,
  mimeType: string,
  apps: Array<{ id: string; name: string; slug: string }>
): ParsedFileMetadata {
  const fileType = inferTrackerFileType(fileName, mimeType);
  const withoutExt = fileName.replace(/\.[^.]+$/, '').trim();

  // Extract version patterns: v1.2.3, 1.2.3, v2.1, 1.2.3-beta1 (excluding build suffixes like -release/-signed)
  const versionRegex = /(?:^|[\s._-])v?(\d+\.\d+(?:\.\d+)?(?:-(?:alpha|beta|rc|dev|pre)[a-z0-9]*)?)(?=$|[\s._-])/i;
  const vMatch = withoutExt.match(versionRegex);
  const version = vMatch ? vMatch[1] : '1.0.0';

  // Build clean human-readable display name
  let cleaned = withoutExt;
  if (vMatch) {
    cleaned = cleaned.replace(vMatch[0], ' ');
  }
  cleaned = cleaned
    .replace(/\b(release|signed|unsigned|debug|final|universal|arm64|armv7|armeabi|v7a|v8a|x86_64|apk|zip|pdf|build)\b/gi, ' ')
    .replace(/[_.-]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) cleaned = withoutExt || 'Fichier';
  // Capitalize first letter if all lowercase
  if (cleaned === cleaned.toLowerCase()) {
    cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  // Match best AppForge application using normalized name/slug tokens
  const normFile = slugPart(withoutExt);
  let matchedAppId = '';
  let bestScore = 0;
  for (const app of apps) {
    const appSlug = slugPart(app.slug || app.name);
    const appNameSlug = slugPart(app.name);
    let score = 0;
    if (appSlug && normFile.includes(appSlug)) score = Math.max(score, appSlug.length + 10);
    if (appNameSlug && normFile.includes(appNameSlug)) score = Math.max(score, appNameSlug.length + 10);
    if (score === 0) {
      const tokens = appNameSlug.split('-').filter((t) => t.length >= 3);
      for (const t of tokens) {
        if (normFile.includes(t)) score += t.length;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      matchedAppId = app.id;
    }
  }

  const baseCode = slugPart(cleaned).slice(0, 18) || 'app';
  const verCode = slugPart(version).slice(0, 10);
  const suggestedCode = verCode ? `${baseCode}-v${verCode}`.slice(0, 36) : baseCode;

  return {
    cleanName: cleaned.slice(0, 120),
    suggestedAppName: cleaned.slice(0, 80),
    version: version.slice(0, 32),
    fileType,
    matchedAppId,
    suggestedCode,
  };
}

/** Finds or creates a dedicated folder in the user's Google Drive to keep uploads organized. */
export async function ensureTrackerFolderInDrive(folderName = 'AppForge Download Tracker'): Promise<string> {
  const safeName = folderName.replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: `name = '${safeName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    pageSize: '5',
    fields: 'files(id,name)',
  });
  const existing = await driveFetch<{ files?: Array<{ id: string; name: string }> }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`
  );
  if (existing.files && existing.files[0]?.id) {
    return existing.files[0].id;
  }
  const created = await driveFetch<{ id: string }>('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  return created.id;
}

export async function ensureSubfolderInDrive(parentFolderId: string, folderName: string): Promise<string> {
  const safeName = folderName.replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: `name = '${safeName}' and '${parentFolderId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    pageSize: '5',
    fields: 'files(id,name)',
  });
  const existing = await driveFetch<{ files?: Array<{ id: string; name: string }> }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`
  );
  if (existing.files && existing.files[0]?.id) {
    return existing.files[0].id;
  }
  const created = await driveFetch<{ id: string }>('https://www.googleapis.com/drive/v3/files?fields=id', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentFolderId],
    }),
  });
  return created.id;
}

/**
 * Uploads a local File directly from the browser to Google Drive using resumable upload
 * so large APKs/ZIPs show real-time progress and never transit through the AppForge server.
 */
export async function uploadFileToDrive(
  file: File,
  opts?: {
    targetName?: string;
    folderId?: string;
    onProgress?: (pct: number, loadedBytes: number, totalBytes: number) => void;
  }
): Promise<DriveRemoteFile> {
  if (!driveAccessToken) {
    throw new Error('Connectez d’abord votre compte Google Drive.');
  }
  const mimeType = file.type || (file.name.toLowerCase().endsWith('.apk') ? 'application/vnd.android.package-archive' : 'application/octet-stream');
  const metadata: Record<string, unknown> = {
    name: opts?.targetName?.trim() || file.name,
    mimeType,
  };
  if (opts?.folderId) {
    metadata.parents = [opts.folderId];
  }

  // Step 1: initiate resumable upload session
  const initResp = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,size,modifiedTime,webViewLink,shared',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${driveAccessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(file.size),
      },
      body: JSON.stringify(metadata),
    }
  );
  if (initResp.status === 401) {
    driveAccessToken = null;
    driveConnectedEmail = '';
    throw new Error('Session Google Drive expirée. Veuillez vous reconnecter.');
  }
  if (!initResp.ok) {
    const errText = await initResp.text().catch(() => '');
    let msg = `Impossible de démarrer l’envoi vers Google Drive (${initResp.status}).`;
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string } };
      if (parsed?.error?.message) msg = parsed.error.message;
    } catch {
      // keep default
    }
    throw new Error(msg);
  }
  const uploadUrl = initResp.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive n’a pas retourné d’URL de téléversement.');
  }

  // Step 2: PUT file blob with real progress tracking
  const uploaded = await new Promise<{
    id: string;
    name: string;
    mimeType?: string;
    size?: string;
    modifiedTime?: string;
    webViewLink?: string;
    shared?: boolean;
  }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl, true);
    xhr.setRequestHeader('Content-Type', mimeType);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        const pct = Math.min(100, Math.round((ev.loaded / ev.total) * 100));
        opts?.onProgress?.(pct, ev.loaded, ev.total);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error('Réponse Google Drive invalide après l’envoi.'));
        }
      } else {
        reject(new Error(`Échec de l’envoi vers Google Drive (${xhr.status}).`));
      }
    };
    xhr.onerror = () => reject(new Error('Erreur réseau pendant l’envoi vers Google Drive.'));
    xhr.onabort = () => reject(new Error('Envoi annulé.'));
    xhr.send(file);
  });

  return {
    id: uploaded.id,
    name: uploaded.name || file.name,
    mimeType: uploaded.mimeType || mimeType,
    sizeBytes: uploaded.size ? Number(uploaded.size) || file.size : file.size,
    modifiedTime: uploaded.modifiedTime || new Date().toISOString(),
    webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(uploaded.id)}/view`,
    shared: Boolean(uploaded.shared),
  };
}

/** Uploads a workspace JSON backup directly into Google Drive folder « AppForge Studio Backups ». */
export async function pushBackupJsonToDrive(filename: string, jsonContent: string): Promise<DriveRemoteFile> {
  if (!driveAccessToken) {
    throw new Error('Connectez d’abord votre compte Google Drive.');
  }
  const folderId = await ensureTrackerFolderInDrive('AppForge Studio Backups');
  const boundary = `appforge_bak_${Date.now().toString(36)}`;
  const metadata = {
    name: filename,
    mimeType: 'application/json',
    parents: [folderId],
  };
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${jsonContent}\r\n` +
    `--${boundary}--`;

  const uploaded = await driveFetch<{
    id: string;
    name: string;
    mimeType?: string;
    size?: string;
    modifiedTime?: string;
    webViewLink?: string;
    shared?: boolean;
  }>(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink,shared',
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  return {
    id: uploaded.id,
    name: uploaded.name || filename,
    mimeType: uploaded.mimeType || 'application/json',
    sizeBytes: uploaded.size ? Number(uploaded.size) || null : new Blob([jsonContent]).size,
    modifiedTime: uploaded.modifiedTime || new Date().toISOString(),
    webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(uploaded.id)}/view`,
    shared: Boolean(uploaded.shared),
  };
}

export async function listDriveBackups(limit = 5): Promise<DriveRemoteFile[]> {
  const params = new URLSearchParams({
    q: "trashed = false and mimeType != 'application/vnd.google-apps.folder' and (name contains 'appforge-backup-' or name contains 'Backup-appforge-')",
    pageSize: String(Math.max(1, Math.min(20, limit))),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,size,modifiedTime,webViewLink,shared)',
  });
  const data = await driveFetch<{
    files?: Array<{
      id: string;
      name: string;
      mimeType?: string;
      size?: string;
      modifiedTime?: string;
      webViewLink?: string;
      shared?: boolean;
    }>;
  }>(`https://www.googleapis.com/drive/v3/files?${params.toString()}`);

  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType || 'application/json',
    sizeBytes: f.size ? Number(f.size) || null : null,
    modifiedTime: f.modifiedTime || '',
    webViewLink: f.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(f.id)}/view`,
    shared: Boolean(f.shared),
  }));
}

export async function downloadDriveFileText(fileId: string): Promise<string> {
  if (!driveAccessToken) {
    throw new Error('Connectez d’abord votre compte Google Drive.');
  }
  const resp = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, {
    headers: { Authorization: `Bearer ${driveAccessToken}` },
  });
  if (resp.status === 401) {
    driveAccessToken = null;
    driveConnectedEmail = '';
    throw new Error('Session Google Drive expirée. Veuillez vous reconnecter.');
  }
  if (!resp.ok) {
    throw new Error(`Lecture du fichier Google Drive impossible (HTTP ${resp.status}).`);
  }
  return await resp.text();
}

export async function pullLatestBackupFromDrive(): Promise<{ file: DriveRemoteFile; json: string } | null> {
  const backups = await listDriveBackups(1);
  if (!backups.length) return null;
  const json = await downloadDriveFileText(backups[0].id);
  return { file: backups[0], json };
}

export async function pushZipToDrive(filename: string, zipBlob: Blob, appName?: string): Promise<DriveRemoteFile> {
  if (!driveAccessToken) {
    throw new Error('Connectez d’abord votre compte Google Drive.');
  }
  const baseFolderId = await ensureTrackerFolderInDrive('AppForge Livraisons & Projets ZIP');
  const targetFolderId = appName ? await ensureSubfolderInDrive(baseFolderId, appName) : baseFolderId;
  const boundary = `appforge_zip_${Date.now().toString(36)}`;
  const metadata = {
    name: filename,
    mimeType: 'application/zip',
    parents: [targetFolderId],
  };

  const arrayBuffer = await zipBlob.arrayBuffer();
  // Construct multipart body with binary data
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelimiter = `\r\n--${boundary}--`;

  const metadataPart = `${delimiter}Content-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}`;
  const contentPartHeader = `${delimiter}Content-Type: application/zip\r\nContent-Transfer-Encoding: base64\r\n\r\n`;

  // Convert ArrayBuffer to base64 for multipart body safely
  const bytes = new Uint8Array(arrayBuffer);
  let binary = '';
  const chunkSize = 8192;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(chunk));
  }
  const base64Data = btoa(binary);

  const body = metadataPart + contentPartHeader + base64Data + closeDelimiter;

  const uploaded = await driveFetch<{
    id: string;
    name: string;
    mimeType?: string;
    size?: string;
    modifiedTime?: string;
    webViewLink?: string;
    shared?: boolean;
  }>(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,modifiedTime,webViewLink,shared',
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  return {
    id: uploaded.id,
    name: uploaded.name || filename,
    mimeType: uploaded.mimeType || 'application/zip',
    sizeBytes: uploaded.size ? Number(uploaded.size) || null : zipBlob.size,
    modifiedTime: uploaded.modifiedTime || new Date().toISOString(),
    webViewLink: uploaded.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(uploaded.id)}/view`,
    shared: Boolean(uploaded.shared),
  };
}



