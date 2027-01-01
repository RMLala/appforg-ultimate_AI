import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { APP_VERSION, DEFAULT_WORKER_URL, downloadTextFile, round2 } from '../domain/domain';
import type { WorkspaceState } from '../types';

const LOCAL_BACKUPS_KEY = 'appforge_local_backups_v1';
const AUTO_BACKUP_KEY = 'appforge_auto_backup_enabled';
const CLOUD_REF_BACKUP_KEY = 'appforge_cloud_reference_snapshot_v1';
const MAX_LOCAL_SNAPSHOTS = 5;

const IDB_NAME = 'appforge_backup_handles';
const IDB_VERSION = 1;
const IDB_STORE = 'dirs';
const DIR_KEY = 'download_backup_dir';

export interface LocalBackupSnapshot {
  id: string;
  createdAt: string;
  filename: string;
  sizeBytes: number;
  summary: {
    clients: number;
    products: number;
    quotes: number;
    invoices: number;
    licenses: number;
    blueprints: number;
  };
  json: string;
}

export const TRACKED_BACKUP_ENTITIES = [
  { key: 'clients', label: 'Clients' },
  { key: 'leads', label: 'Prospects' },
  { key: 'products', label: 'Catalogue Produits' },
  { key: 'blueprints', label: 'Cahiers des charges' },
  { key: 'quotes', label: 'Devis' },
  { key: 'orders', label: 'Commandes' },
  { key: 'invoices', label: 'Factures' },
  { key: 'credits', label: 'Avoirs' },
  { key: 'payments', label: 'Paiements' },
  { key: 'projects', label: 'Projets' },
  { key: 'licenses', label: 'Licences' },
  { key: 'operations', label: 'Opérations & SAV' },
  { key: 'expenses', label: 'Charges & Dépenses' },
  { key: 'debts', label: 'Dettes & Engagements' },
  { key: 'treasury', label: 'Mouvements Trésorerie' },
] as const;

export type TrackedEntityKey = (typeof TRACKED_BACKUP_ENTITIES)[number]['key'];

export interface EntityDiffSummary {
  key: TrackedEntityKey;
  label: string;
  localCount: number;
  remoteCount: number;
  onlyInLocalCount: number;
  onlyInRemoteCount: number;
  onlyInLocalIds: string[];
  onlyInRemoteIds: string[];
}

export interface LocalVsCloudComparison {
  remoteExportedAt?: string;
  remoteSource: string;
  totalLocal: number;
  totalRemote: number;
  missingLocallyCount: number;
  onlyLocalCount: number;
  deletionRisk: boolean;
  entities: EntityDiffSummary[];
}

export function buildWorkspaceBackupJson(state: WorkspaceState): {
  filename: string;
  json: string;
  summary: LocalBackupSnapshot['summary'];
} {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}`;
  const filename = `appforge-backup-${APP_VERSION}-${stamp}.json`;
  const payload = {
    schema: 2,
    appVersion: APP_VERSION,
    exportedAt: now.toISOString(),
    company: state.config,
    counters: state.counters,
    clients: state.clients,
    leads: state.leads,
    products: state.products,
    quotes: state.quotes,
    orders: state.orders,
    invoices: state.invoices,
    credits: state.credits,
    payments: state.payments,
    projects: state.projects,
    licenses: state.licenses,
    operations: state.operations,
    blueprints: state.blueprints,
    expenses: state.expenses || [],
    debts: state.debts || [],
    treasury: state.treasury || [],
  };
  const json = JSON.stringify(payload, null, 2);
  return {
    filename,
    json,
    summary: {
      clients: state.clients.length,
      products: state.products.length,
      quotes: state.quotes.length,
      invoices: state.invoices.length,
      licenses: state.licenses.length,
      blueprints: state.blueprints.length,
    },
  };
}

export function listLocalBrowserBackups(): LocalBackupSnapshot[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_BACKUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalBackupSnapshot[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalBrowserBackup(state: WorkspaceState): LocalBackupSnapshot {
  const { filename, json, summary } = buildWorkspaceBackupJson(state);
  const snap: LocalBackupSnapshot = {
    id: `bak-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    filename,
    sizeBytes: new Blob([json]).size,
    summary,
    json,
  };
  const existing = listLocalBrowserBackups();
  let next = [snap, ...existing].slice(0, MAX_LOCAL_SNAPSHOTS);
  while (next.length > 0) {
    try {
      localStorage.setItem(LOCAL_BACKUPS_KEY, JSON.stringify(next));
      return snap;
    } catch {
      if (next.length === 1) break;
      next = next.slice(0, next.length - 1);
    }
  }
  return snap;
}

export function deleteLocalBrowserBackup(id: string): LocalBackupSnapshot[] {
  const next = listLocalBrowserBackups().filter((b) => b.id !== id);
  try {
    localStorage.setItem(LOCAL_BACKUPS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function getAutoBackupEnabled(): boolean {
  if (typeof localStorage === 'undefined') return true;
  const v = localStorage.getItem(AUTO_BACKUP_KEY);
  return v === null ? true : v === '1';
}

export function setAutoBackupEnabled(enabled: boolean) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(AUTO_BACKUP_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

// ---------- File System Access API & Capacitor Filesystem (Download/backup) ----------
interface DirectoryHandleLike {
  name: string;
  queryPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  getFileHandle: (name: string, opts?: { create?: boolean }) => Promise<{
    createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
  }>;
}

export function isCapacitorNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

function openHandlesDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB indisponible.'));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new Error('Erreur IndexedDB'));
  });
}

async function saveDirHandle(handle: DirectoryHandleLike): Promise<void> {
  const db = await openHandlesDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(handle, DIR_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(new Error('Impossible de mémoriser le dossier.'));
    });
  } finally {
    db.close();
  }
}

export async function getSavedBackupDirHandle(): Promise<DirectoryHandleLike | null> {
  if (typeof window === 'undefined' || !window.indexedDB) return null;
  try {
    const db = await openHandlesDb();
    try {
      return await new Promise<DirectoryHandleLike | null>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(DIR_KEY);
        req.onsuccess = () => resolve((req.result as DirectoryHandleLike | undefined) || null);
        req.onerror = () => resolve(null);
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearSavedBackupDirHandle(): Promise<void> {
  if (typeof window === 'undefined' || !window.indexedDB) return;
  try {
    const db = await openHandlesDb();
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).delete(DIR_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
}

export async function pickDownloadBackupDirectory(): Promise<{ name: string } | null> {
  if (!supportsDirectoryPicker()) {
    throw new Error('Sélection directe de dossier non supportée dans cet aperçu/navigateur.');
  }
  const picker = (window as unknown as {
    showDirectoryPicker: (opts?: { id?: string; mode?: 'read' | 'readwrite'; startIn?: string }) => Promise<DirectoryHandleLike>;
  }).showDirectoryPicker;
  const handle = await picker({ id: 'appforge-backup-dir', mode: 'readwrite', startIn: 'downloads' });
  await saveDirHandle(handle);
  return { name: handle.name };
}

async function writeCapacitorDownloadBackup(filename: string, json: string): Promise<{ uri: string; folder: string }> {
  try {
    await Filesystem.requestPermissions().catch(() => undefined);
    const res = await Filesystem.writeFile({
      path: `Download/backup/${filename}`,
      data: json,
      directory: Directory.ExternalStorage,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    return { uri: res.uri, folder: 'Download/backup' };
  } catch {
    const res = await Filesystem.writeFile({
      path: `Download/backup/${filename}`,
      data: json,
      directory: Directory.Documents,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    return { uri: res.uri, folder: 'Documents/Download/backup' };
  }
}

export async function exportBackupToLocalAndDownloads(state: WorkspaceState): Promise<{
  snapshot: LocalBackupSnapshot;
  delivery: 'capacitor' | 'directory' | 'download';
  folderName?: string;
}> {
  const snapshot = saveLocalBrowserBackup(state);

  if (isCapacitorNative()) {
    const saved = await writeCapacitorDownloadBackup(snapshot.filename, snapshot.json);
    return { snapshot, delivery: 'capacitor', folderName: saved.folder };
  }

  const handle = await getSavedBackupDirHandle();
  if (handle) {
    try {
      let perm = handle.queryPermission ? await handle.queryPermission({ mode: 'readwrite' }) : 'granted';
      if (perm !== 'granted' && handle.requestPermission) {
        perm = await handle.requestPermission({ mode: 'readwrite' });
      }
      if (perm === 'granted') {
        const fileHandle = await handle.getFileHandle(snapshot.filename, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(snapshot.json);
        await writable.close();
        return { snapshot, delivery: 'directory', folderName: handle.name };
      }
    } catch {
      // Fallback to browser download below
    }
  }
  downloadTextFile(`Backup-${snapshot.filename}`, snapshot.json, 'application/json');
  return { snapshot, delivery: 'download' };
}

// ---------- Local vs Cloud Anti-Suppression Comparison & Cloud Backup ----------
export function getSavedCloudReferenceSnapshot(): { savedAt: string; rawJson: string } | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CLOUD_REF_BACKUP_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: string; rawJson?: string };
    if (parsed?.rawJson) return { savedAt: parsed.savedAt || '', rawJson: parsed.rawJson };
  } catch {
    // ignore
  }
  return null;
}

export function saveCloudReferenceSnapshot(rawJson: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      CLOUD_REF_BACKUP_KEY,
      JSON.stringify({ savedAt: new Date().toISOString(), rawJson })
    );
  } catch {
    // ignore
  }
}

export function compareLocalVsRemoteSnapshot(
  localState: WorkspaceState,
  remoteRaw: Record<string, unknown>,
  remoteSource = 'Instantané Cloud / Référence'
): LocalVsCloudComparison {
  const entities: EntityDiffSummary[] = [];
  let totalLocal = 0;
  let totalRemote = 0;
  let missingLocallyCount = 0;
  let onlyLocalCount = 0;

  for (const meta of TRACKED_BACKUP_ENTITIES) {
    const localArr = (localState[meta.key] || []) as Array<{ id?: string }>;
    const remoteArr = Array.isArray(remoteRaw[meta.key])
      ? (remoteRaw[meta.key] as Array<{ id?: string }>)
      : [];

    const localIds = new Set(localArr.map((x) => String(x?.id || '')).filter(Boolean));
    const remoteIds = new Set(remoteArr.map((x) => String(x?.id || '')).filter(Boolean));

    const onlyInLocalIds = [...localIds].filter((id) => !remoteIds.has(id));
    const onlyInRemoteIds = [...remoteIds].filter((id) => !localIds.has(id));

    totalLocal += localArr.length;
    totalRemote += remoteArr.length;
    onlyLocalCount += onlyInLocalIds.length;
    missingLocallyCount += onlyInRemoteIds.length;

    entities.push({
      key: meta.key,
      label: meta.label,
      localCount: localArr.length,
      remoteCount: remoteArr.length,
      onlyInLocalCount: onlyInLocalIds.length,
      onlyInRemoteCount: onlyInRemoteIds.length,
      onlyInLocalIds,
      onlyInRemoteIds,
    });
  }

  return {
    remoteExportedAt: typeof remoteRaw.exportedAt === 'string' ? remoteRaw.exportedAt : undefined,
    remoteSource,
    totalLocal,
    totalRemote,
    missingLocallyCount,
    onlyLocalCount,
    deletionRisk: missingLocallyCount > 0 || onlyLocalCount > 0,
    entities,
  };
}

/** Anti-suppression additive union merge: never drops local items while restoring missing remote items */
export function buildAntiSuppressionMergedBackup(
  localState: WorkspaceState,
  remoteRaw: Record<string, unknown>
): string {
  const merged: Record<string, unknown> = {
    schema: 2,
    exportedAt: new Date().toISOString(),
    company: localState.config,
    counters: { ...(remoteRaw.counters as Record<string, number> | undefined), ...localState.counters },
  };

  // Preserve highest counter numbers
  const remoteCounters = (remoteRaw.counters && typeof remoteRaw.counters === 'object' ? remoteRaw.counters : {}) as Record<string, number>;
  const nextCounters: Record<string, number> = { ...localState.counters };
  for (const [k, v] of Object.entries(remoteCounters)) {
    const n = Number(v);
    if (Number.isFinite(n)) nextCounters[k] = Math.max(Number(nextCounters[k] || 0), n);
  }
  merged.counters = nextCounters;

  for (const meta of TRACKED_BACKUP_ENTITIES) {
    const localArr = (localState[meta.key] || []) as unknown as Array<Record<string, unknown>>;
    const remoteArr = Array.isArray(remoteRaw[meta.key])
      ? (remoteRaw[meta.key] as Array<Record<string, unknown>>)
      : [];

    const byId = new Map<string, Record<string, unknown>>();
    for (const item of remoteArr) {
      const id = String(item?.id || '');
      if (id) byId.set(id, item);
    }
    for (const item of localArr) {
      const id = String(item?.id || '');
      if (id) byId.set(id, item);
    }
    merged[meta.key] = [...byId.values()];
  }

  return JSON.stringify(merged, null, 2);
}

export async function pushCloudBackupToWorker(
  workerUrl: string,
  cloudSessionToken: string,
  state: WorkspaceState
): Promise<{ ok: boolean; snapshotId?: string; bytes: number }> {
  const token = cloudSessionToken.trim();
  if (!token) {
    throw new Error('Session Workspace Cloud Worker non ouverte sur ce poste.');
  }
  const base = (workerUrl || DEFAULT_WORKER_URL).trim().replace(/\/$/, '');
  const { filename, json } = buildWorkspaceBackupJson(state);
  const res = await fetch(`${base}/v1/workspace/backup`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      filename,
      payload: json,
      sizeBytes: round2(new Blob([json]).size),
      appVersion: 'v1.0.0',
    }),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error('Session Workspace Cloud Worker absente ou expirée sur ce poste.');
    }
    throw new Error(String(data.error || `Sauvegarde Cloud Worker refusée (HTTP ${res.status}).`));
  }
  saveCloudReferenceSnapshot(json);
  return {
    ok: true,
    snapshotId: String(data.id || data.backupId || ''),
    bytes: new Blob([json]).size,
  };
}

export async function pullLatestCloudBackupFromWorker(
  workerUrl: string,
  cloudSessionToken: string
): Promise<{ json: string; exportedAt?: string; filename?: string }> {
  const token = cloudSessionToken.trim();
  if (!token) {
    throw new Error('Session Workspace Cloud Worker non ouverte sur ce poste.');
  }
  const base = (workerUrl || DEFAULT_WORKER_URL).trim().replace(/\/$/, '');
  const res = await fetch(`${base}/v1/workspace/backup`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error('Session Workspace Cloud Worker absente ou expirée sur ce poste.');
    }
    throw new Error(String(data.error || `Lecture Cloud Worker refusée (HTTP ${res.status}).`));
  }
  const rawJson =
    typeof data.payload === 'string'
      ? data.payload
      : typeof data.json === 'string'
        ? data.json
        : JSON.stringify(data.payload || data.backup || data, null, 2);
  saveCloudReferenceSnapshot(rawJson);
  return {
    json: rawJson,
    exportedAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
    filename: typeof data.filename === 'string' ? data.filename : undefined,
  };
}
