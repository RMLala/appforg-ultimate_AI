import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileText,
  FolderPlus,
  Link2,
  Lock,
  LogOut,
  Plus,
  Power,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlink,
  Upload,
  BarChart3,
  Edit3,
  AlertTriangle,
} from 'lucide-react';
import { can, dateTimeFr, formatBytes } from '../domain/domain';
import { isCapacitorNative } from '../lib/backup';
import type { CfApp, MemberRecord, ProductRecord } from '../types';
import {
  downloadTrackerApi,
  getConfiguredRemoteTrackerBaseUrl,
  isLocalhostUrl,
  resolvePublicTrackerBaseUrl,
  type TrackerApp,
  type TrackerBootstrapPayload,
  type TrackerEvent,
  type TrackerFile,
  type TrackerFileType,
  type TrackerLink,
  type TrackerRedirectMode,
  type TrackerStatsPayload,
} from '../lib/downloadTrackerApi';
import { saveLocalPublicBaseUrl } from '../lib/downloadTrackerLocal';
import {
  connectDrive,
  disconnectDrive,
  ensureTrackerFolderInDrive,
  getDriveConnectedEmail,
  getDriveFilePermissions,
  inferTrackerFileType,
  isDriveConnected,
  listDriveFiles,
  parseFileMetadataFromName,
  setDrivePublicReaderPermission,
  uploadFileToDrive,
  type DrivePermissionItem,
  type DriveRemoteFile,
} from '../lib/driveTracker';
import {
  Button,
  ConfirmModal,
  EmptyState,
  Field,
  Input,
  KpiCard,
  Modal,
  SearchBar,
  SectionCard,
  Select,
  StatusLabel,
  TabBar,
  Textarea,
} from './ui';

type TrackerTab =
  | 'dashboard'
  | 'apps'
  | 'files'
  | 'links'
  | 'stats'
  | 'history'
  | 'settings';

const FILE_TYPES: TrackerFileType[] = ['APK', 'HTML', 'ZIP', 'PDF', 'DOC', 'AUTRE'];

const EVENT_TYPE_LABELS: Record<string, string> = {
  click: 'Clic humain',
  download_request: 'Demande téléchargement',
  verified_complete: 'Transfert vérifié',
  bot_blocked: 'Bot bloqué',
};

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function DownloadTrackerView({
  member,
  products,
  cfApps = [],
  aiUser,
  aiAuthBusy,
  onSignInAi,
  notify,
}: {
  member: MemberRecord;
  products: ProductRecord[];
  cfApps?: CfApp[];
  aiUser: User | null;
  aiAuthBusy: boolean;
  onSignInAi: () => Promise<void>;
  notify: (text: string, kind?: 'ok' | 'err' | 'info') => void;
}) {
  const canWrite = can(member.role, 'telechargements', 'w');

  const [tab, setTab] = useState<TrackerTab>('dashboard');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<TrackerBootstrapPayload | null>(null);
  const [filteredStats, setFilteredStats] = useState<TrackerStatsPayload | null>(null);
  const [eventsList, setEventsList] = useState<TrackerEvent[]>([]);
  const [eventsTotal, setEventsTotal] = useState(0);
  const [loadError, setLoadError] = useState('');

  // Shared filters
  const [filterAppId, setFilterAppId] = useState('');
  const [filterFileId, setFilterFileId] = useState('');
  const [filterVersion, setFilterVersion] = useState('');
  const [filterStart, setFilterStart] = useState('');
  const [filterEnd, setFilterEnd] = useState('');
  const [chartGranularity, setChartGranularity] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [historyType, setHistoryType] = useState('');
  const [includeBots, setIncludeBots] = useState(false);

  // Searches
  const [linkSearch, setLinkSearch] = useState('');
  const [fileSearch, setFileSearch] = useState('');

  // Drive OAuth (in-memory only)
  const [driveConnected, setDriveConnected] = useState(() => isDriveConnected());
  const [driveEmail, setDriveEmail] = useState(() => getDriveConnectedEmail());
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveBrowserOpen, setDriveBrowserOpen] = useState(false);
  const [driveQuery, setDriveQuery] = useState('');
  const [driveFiles, setDriveFiles] = useState<DriveRemoteFile[]>([]);
  const [permModal, setPermModal] = useState<{
    file: TrackerFile;
    permissions: DrivePermissionItem[];
    loading: boolean;
  } | null>(null);
  const [confirmMakePublic, setConfirmMakePublic] = useState<TrackerFile | null>(null);

  // App modal
  const [appModalOpen, setAppModalOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<TrackerApp | null>(null);
  const [appName, setAppName] = useState('');
  const [appDesc, setAppDesc] = useState('');
  const [appSlug, setAppSlug] = useState('');

  // File modal
  const [fileModalOpen, setFileModalOpen] = useState(false);
  const [editingFile, setEditingFile] = useState<TrackerFile | null>(null);
  const [fAppId, setFAppId] = useState('');
  const [fNewAppName, setFNewAppName] = useState('');
  const [fName, setFName] = useState('');
  const [fVersion, setFVersion] = useState('1.0.0');
  const [fType, setFType] = useState<TrackerFileType>('APK');
  const [fDriveUrl, setFDriveUrl] = useState('');
  const [fStreamUrl, setFStreamUrl] = useState('');
  const [fSizeBytes, setFSizeBytes] = useState('');
  const [fNotes, setFNotes] = useState('');
  const [fAutoLink, setFAutoLink] = useState(true);
  const [fCustomCode, setFCustomCode] = useState('');
  const [fRedirectMode, setFRedirectMode] = useState<TrackerRedirectMode>('relay');
  const [checkingFileId, setCheckingFileId] = useState('');

  // Local file upload -> Google Drive modal
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uAppId, setUAppId] = useState('');
  const [uNewAppName, setUNewAppName] = useState('');
  const [uName, setUName] = useState('');
  const [uVersion, setUVersion] = useState('1.0.0');
  const [uType, setUType] = useState<TrackerFileType>('APK');
  const [uCode, setUCode] = useState('');
  const [uNotes, setUNotes] = useState('');
  const [uMode, setUMode] = useState<TrackerRedirectMode>('relay');
  const [uUseFolder, setUUseFolder] = useState(true);
  const [uMakePublic, setUMakePublic] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadLoaded, setUploadLoaded] = useState(0);
  const [uploadTotal, setUploadTotal] = useState(0);
  const [uploadError, setUploadError] = useState('');

  // Link modal
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [editingLink, setEditingLink] = useState<TrackerLink | null>(null);
  const [lFileId, setLFileId] = useState('');
  const [lCode, setLCode] = useState('');
  const [lLabel, setLLabel] = useState('');
  const [lMode, setLMode] = useState<TrackerRedirectMode>('relay');

  // Settings draft
  const [sBaseUrl, setSBaseUrl] = useState('');
  const [sBotProt, setSBotProt] = useState(true);
  const [sRateLimit, setSRateLimit] = useState('40');
  const [sDefaultMode, setSDefaultMode] = useState<TrackerRedirectMode>('relay');
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingServer, setTestingServer] = useState(false);
  const [serverTestMsg, setServerTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [syncingToServer, setSyncingToServer] = useState(false);

  // Confirm delete modal
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'app' | 'file' | 'link';
    id: string;
    label: string;
  } | null>(null);

  const isNativeAndroid = isCapacitorNative();
  const remoteBaseConfigured = Boolean(getConfiguredRemoteTrackerBaseUrl());
  const isLocalMode = !aiUser || (isNativeAndroid && !remoteBaseConfigured);

  const autoSyncedCatalogueRef = useRef(false);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const payload = await downloadTrackerApi.bootstrap(aiUser);
      setData(payload);
      setFilteredStats(payload.stats);
      setEventsList(payload.events);
      setEventsTotal(payload.events.length);
      setSBaseUrl(payload.settings.publicBaseUrl || '');
      setSBotProt(payload.settings.botProtectionEnabled);
      setSRateLimit(String(payload.settings.rateLimitPerMinute || 40));
      setSDefaultMode(payload.settings.defaultRedirectMode || 'relay');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Impossible de charger les données.';
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, [aiUser]);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  // Interconnect automatically with Catalogue Studio & Cloudflare D1 when Tracker has 0 apps yet
  useEffect(() => {
    if (!canWrite || !data || autoSyncedCatalogueRef.current) return;
    if (data.apps.length > 0) {
      autoSyncedCatalogueRef.current = true;
      return;
    }
    const candidates: Array<{ name: string; description: string; slug: string }> = [];
    const seen = new Set<string>();
    for (const p of products) {
      const key = p.name.trim().toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        candidates.push({ name: p.name.trim(), description: p.description || p.category || '', slug: p.identifiant });
      }
    }
    for (const a of cfApps) {
      const label = (a.name || a.productId).trim();
      const key = label.toLowerCase();
      if (key && !seen.has(key)) {
        seen.add(key);
        candidates.push({ name: label, description: a.description || '', slug: a.productId });
      }
    }
    if (!candidates.length) return;
    autoSyncedCatalogueRef.current = true;
    void (async () => {
      let createdAny = false;
      for (const c of candidates) {
        try {
          await downloadTrackerApi.createApp(aiUser, c);
          createdAny = true;
        } catch {
          // ignore duplicate slug/name
        }
      }
      if (createdAny) {
        await loadBootstrap();
      }
    })();
  }, [aiUser, canWrite, cfApps, data, loadBootstrap, products]);

  const refreshFiltered = useCallback(async () => {
    try {
      const filter = {
        appId: filterAppId || undefined,
        fileId: filterFileId || undefined,
        version: filterVersion || undefined,
        startDate: filterStart || undefined,
        endDate: filterEnd || undefined,
      };
      const [statsRes, eventsRes] = await Promise.all([
        downloadTrackerApi.stats(aiUser, filter),
        downloadTrackerApi.events(aiUser, {
          ...filter,
          type: historyType || undefined,
          includeBots,
          limit: 250,
        }),
      ]);
      setFilteredStats(statsRes);
      setEventsList(eventsRes.events);
      setEventsTotal(eventsRes.total);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur lors du filtrage.', 'err');
    }
  }, [aiUser, filterAppId, filterFileId, filterVersion, filterStart, filterEnd, historyType, includeBots, notify]);

  useEffect(() => {
    if (!data) return;
    void refreshFiltered();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filterAppId, filterFileId, filterVersion, filterStart, filterEnd, historyType, includeBots]);

  const baseUrl = useMemo(() => {
    return resolvePublicTrackerBaseUrl(
      data?.settings.publicBaseUrl,
      data?.detectedBaseUrl,
      typeof window !== 'undefined' ? window.location.origin : ''
    );
  }, [data]);

  const hasValidShortServer = Boolean(baseUrl && !isLocalhostUrl(baseUrl));

  const shortUrlFor = useCallback(
    (code: string) => (baseUrl ? `${baseUrl}/d/${encodeURIComponent(code)}` : ''),
    [baseUrl]
  );

  const handleCopyShortLink = useCallback(
    async (code: string) => {
      if (!hasValidShortServer) {
        notify(
          'Lien court non partageable : aucun serveur public configuré (localhost ne fonctionne pas sur les autres appareils). Renseignez l’URL publique HTTPS dans Paramètres.',
          'err'
        );
        return;
      }
      const target = `${baseUrl}/d/${encodeURIComponent(code)}`;
      try {
        await navigator.clipboard.writeText(target);
        notify('Lien court copié dans le presse-papiers.', 'ok');
      } catch {
        notify('Impossible de copier automatiquement. Sélectionnez le lien manuellement.', 'info');
      }
    },
    [baseUrl, hasValidShortServer, notify]
  );

  const appById = useMemo(
    () => new Map((data?.apps || []).map((a) => [a.id, a])),
    [data?.apps]
  );
  const fileById = useMemo(
    () => new Map((data?.files || []).map((f) => [f.id, f])),
    [data?.files]
  );
  const linkStatById = useMemo(
    () => new Map((data?.stats.linkStats || []).map((s) => [s.linkId, s])),
    [data?.stats.linkStats]
  );

  // Unified App options (Tracker apps + unsynced Catalogue Studio products + unsynced D1 apps)
  const appSelectorItems = useMemo(() => {
    const trackerApps = data?.apps || [];
    const seenNames = new Set(trackerApps.map((a) => a.name.trim().toLowerCase()));
    const seenSlugs = new Set(trackerApps.map((a) => a.slug.trim().toLowerCase()));

    const unsyncedProducts = products.filter((p) => {
      const n = p.name.trim().toLowerCase();
      const s = p.identifiant.trim().toLowerCase();
      return Boolean(n) && !seenNames.has(n) && (!s || !seenSlugs.has(s));
    });
    unsyncedProducts.forEach((p) => {
      seenNames.add(p.name.trim().toLowerCase());
      if (p.identifiant) seenSlugs.add(p.identifiant.trim().toLowerCase());
    });

    const unsyncedCfApps = cfApps.filter((a) => {
      const label = (a.name || a.productId).trim();
      const n = label.toLowerCase();
      const s = a.productId.trim().toLowerCase();
      return Boolean(n) && !seenNames.has(n) && (!s || !seenSlugs.has(s));
    });

    const matchCandidates: Array<{ id: string; name: string; slug: string }> = [
      ...trackerApps.map((a) => ({ id: a.id, name: a.name, slug: a.slug })),
      ...unsyncedProducts.map((p) => ({ id: `__catalog__:${p.id}`, name: p.name, slug: p.identifiant })),
      ...unsyncedCfApps.map((a) => ({ id: `__cf__:${a.productId}`, name: a.name || a.productId, slug: a.productId })),
    ];

    const firstDefaultId = matchCandidates[0]?.id || '__new__';

    return { trackerApps, unsyncedProducts, unsyncedCfApps, matchCandidates, firstDefaultId };
  }, [cfApps, data?.apps, products]);

  const versionsAvailable = useMemo(() => {
    const set = new Set<string>();
    for (const f of data?.files || []) {
      if (!filterAppId || f.appId === filterAppId) set.add(f.version);
    }
    return Array.from(set).sort();
  }, [data?.files, filterAppId]);

  const filesForFilter = useMemo(
    () => (data?.files || []).filter((f) => !filterAppId || f.appId === filterAppId),
    [data?.files, filterAppId]
  );

  const copyText = async (txt: string, label = 'Lien copié dans le presse-papiers.') => {
    try {
      await navigator.clipboard.writeText(txt);
      notify(label, 'ok');
    } catch {
      notify('Impossible de copier automatiquement. Sélectionnez le lien manuellement.', 'info');
    }
  };

  // ---------- Google Drive handlers ----------
  const handleConnectDrive = async () => {
    setDriveBusy(true);
    try {
      const res = await connectDrive();
      setDriveConnected(true);
      setDriveEmail(res.email);
      notify(`Google Drive connecté (${res.email || 'session mémoire'}).`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Connexion Google Drive annulée ou refusée.', 'err');
    } finally {
      setDriveBusy(false);
    }
  };

  const handleDisconnectDrive = () => {
    disconnectDrive();
    setDriveConnected(false);
    setDriveEmail('');
    setDriveFiles([]);
    notify('Session Google Drive effacée de la mémoire.', 'info');
  };

  const handleOpenDriveBrowser = async () => {
    if (!driveConnected) {
      notify('Connectez Google Drive dans cette fenêtre pour parcourir vos fichiers.', 'info');
      return;
    }
    setDriveBrowserOpen(true);
    setDriveBusy(true);
    try {
      const files = await listDriveFiles(driveQuery);
      setDriveFiles(files);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lecture Drive impossible.', 'err');
      if (!isDriveConnected()) setDriveConnected(false);
    } finally {
      setDriveBusy(false);
    }
  };

  const handleSearchDrive = async () => {
    setDriveBusy(true);
    try {
      const files = await listDriveFiles(driveQuery);
      setDriveFiles(files);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Recherche Drive impossible.', 'err');
      if (!isDriveConnected()) setDriveConnected(false);
    } finally {
      setDriveBusy(false);
    }
  };

  const resolveOrCreateAppId = async (selectedAppVal: string, customNewName: string): Promise<string> => {
    if (selectedAppVal === '__new__') {
      const cleanName = customNewName.trim();
      if (!cleanName) {
        throw new Error('Saisissez le nom de la nouvelle application.');
      }
      const created = await downloadTrackerApi.createApp(aiUser, {
        name: cleanName,
        description: 'Créée depuis Google Drive',
      });
      return created.app.id;
    }
    if (selectedAppVal.startsWith('__catalog__:')) {
      const prodId = selectedAppVal.slice('__catalog__:'.length);
      const prod = products.find((p) => p.id === prodId);
      if (!prod) throw new Error('Application du Catalogue introuvable.');
      const created = await downloadTrackerApi.createApp(aiUser, {
        name: prod.name,
        description: prod.description || prod.category || '',
        slug: prod.identifiant,
      });
      return created.app.id;
    }
    if (selectedAppVal.startsWith('__cf__:')) {
      const cfPid = selectedAppVal.slice('__cf__:'.length);
      const cfApp = cfApps.find((a) => a.productId === cfPid);
      if (!cfApp) throw new Error('Application Cloudflare D1 introuvable.');
      const created = await downloadTrackerApi.createApp(aiUser, {
        name: cfApp.name || cfApp.productId,
        description: cfApp.description || '',
        slug: cfApp.productId,
      });
      return created.app.id;
    }
    if (!selectedAppVal) {
      throw new Error('Sélectionnez ou créez une application concernée.');
    }
    return selectedAppVal;
  };

  const handlePickDriveFile = (df: DriveRemoteFile) => {
    const parsed = parseFileMetadataFromName(df.name, df.mimeType, appSelectorItems.matchCandidates);
    setEditingFile(null);
    if (parsed.matchedAppId) {
      setFAppId(parsed.matchedAppId);
      setFNewAppName('');
    } else {
      setFAppId('__new__');
      setFNewAppName(parsed.suggestedAppName);
    }
    setFName(parsed.cleanName);
    setFType(parsed.fileType);
    setFDriveUrl(df.webViewLink || df.id);
    setFSizeBytes(df.sizeBytes ? String(df.sizeBytes) : '');
    setFVersion(parsed.version);
    setFStreamUrl('');
    setFNotes(`Importé depuis Google Drive (${df.name})`);
    setFAutoLink(true);
    setFCustomCode(parsed.suggestedCode);
    setDriveBrowserOpen(false);
    setFileModalOpen(true);
  };

  const openUploadModal = () => {
    setUploadFile(null);
    setUAppId(appSelectorItems.firstDefaultId);
    setUNewAppName('');
    setUName('');
    setUVersion('1.0.0');
    setUType('APK');
    setUCode('');
    setUNotes('');
    setUMode(data?.settings.defaultRedirectMode || 'relay');
    setUUseFolder(true);
    setUMakePublic(false);
    setUploadProgress(0);
    setUploadLoaded(0);
    setUploadTotal(0);
    setUploadError('');
    setUploadModalOpen(true);
  };

  const handleSelectLocalFile = (file: File | null) => {
    setUploadError('');
    setUploadFile(file);
    if (!file) return;
    const parsed = parseFileMetadataFromName(file.name, file.type, appSelectorItems.matchCandidates);
    setUName(parsed.cleanName);
    setUVersion(parsed.version);
    setUType(parsed.fileType);
    if (parsed.matchedAppId) {
      setUAppId(parsed.matchedAppId);
      setUNewAppName('');
    } else {
      setUAppId('__new__');
      setUNewAppName(parsed.suggestedAppName);
    }
    setUCode(parsed.suggestedCode);
    setUNotes(`Téléversé depuis appareil (${file.name})`);
    setUploadTotal(file.size);
    setUploadLoaded(0);
    setUploadProgress(0);
  };

  const handleUploadAndRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) return;
    if (!uAppId || (uAppId === '__new__' && !uNewAppName.trim())) {
      setUploadError('Sélectionnez une application ou saisissez le nom de la nouvelle application.');
      return;
    }
    if (!isDriveConnected()) {
      setUploadError('Connectez d’abord Google Drive avant d’envoyer le fichier.');
      return;
    }
    setUploadBusy(true);
    setUploadError('');
    setUploadProgress(0);
    try {
      const targetAppId = await resolveOrCreateAppId(uAppId, uNewAppName);
      let folderId: string | undefined;
      if (uUseFolder) {
        folderId = await ensureTrackerFolderInDrive('AppForge Download Tracker');
      }
      const uploaded = await uploadFileToDrive(uploadFile, {
        targetName: uploadFile.name,
        folderId,
        onProgress: (pct, loaded, total) => {
          setUploadProgress(pct);
          setUploadLoaded(loaded);
          setUploadTotal(total);
        },
      });
      if (uMakePublic) {
        await setDrivePublicReaderPermission(uploaded.id);
      }
      const res = await downloadTrackerApi.createFile(aiUser, {
        appId: targetAppId,
        name: uName.trim() || uploaded.name,
        version: uVersion.trim() || '1.0.0',
        fileType: uType,
        driveShareUrl: uploaded.webViewLink || uploaded.id,
        sizeBytes: uploaded.sizeBytes ?? uploadFile.size,
        notes: uNotes.trim(),
        autoCreateLink: true,
        customCode: uCode.trim() || undefined,
        redirectMode: uMode,
      });
      notify(
        res.link
          ? `Fichier envoyé vers Google Drive et lien court /d/${res.link.code} créé.`
          : 'Fichier envoyé vers Google Drive et enregistré.',
        'ok'
      );
      setUploadModalOpen(false);
      setUploadFile(null);
      await loadBootstrap();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors de l’envoi vers Google Drive.';
      setUploadError(msg);
      if (!isDriveConnected()) setDriveConnected(false);
    } finally {
      setUploadBusy(false);
    }
  };

  const handleCheckDriveAccess = async (file: TrackerFile) => {
    setCheckingFileId(file.id);
    try {
      const res = await downloadTrackerApi.checkDrive(aiUser, {
        driveShareUrl: file.driveShareUrl,
        fileId: file.id,
      });
      notify(res.check.message, res.check.accessible ? 'ok' : 'info');
      await loadBootstrap();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Vérification impossible.', 'err');
    } finally {
      setCheckingFileId('');
    }
  };

  const handleInspectPermissions = async (file: TrackerFile) => {
    if (!driveConnected) {
      notify('Connectez Google Drive pour inspecter ou modifier les permissions de partage.', 'info');
      return;
    }
    setPermModal({ file, permissions: [], loading: true });
    try {
      const permissions = await getDriveFilePermissions(file.driveFileId);
      setPermModal({ file, permissions, loading: false });
    } catch (err) {
      setPermModal(null);
      notify(err instanceof Error ? err.message : 'Impossible de lire les permissions Drive.', 'err');
      if (!isDriveConnected()) setDriveConnected(false);
    }
  };

  const handleExecuteMakePublic = async () => {
    if (!confirmMakePublic) return;
    const file = confirmMakePublic;
    setConfirmMakePublic(null);
    setDriveBusy(true);
    try {
      await setDrivePublicReaderPermission(file.driveFileId);
      notify('Permission « Tous les utilisateurs disposant du lien (Lecteur) » appliquée.', 'ok');
      await handleCheckDriveAccess(file);
      if (permModal?.file.id === file.id) {
        const permissions = await getDriveFilePermissions(file.driveFileId);
        setPermModal({ file, permissions, loading: false });
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Impossible de modifier la permission Drive.', 'err');
    } finally {
      setDriveBusy(false);
    }
  };

  // ---------- CRUD handlers ----------
  const handleSaveApp = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingApp) {
        await downloadTrackerApi.updateApp(aiUser, editingApp.id, {
          name: appName,
          description: appDesc,
        });
        notify('Application mise à jour.', 'ok');
      } else {
        await downloadTrackerApi.createApp(aiUser, {
          name: appName,
          description: appDesc,
          slug: appSlug || undefined,
        });
        notify('Application créée.', 'ok');
      }
      setAppModalOpen(false);
      await loadBootstrap();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.', 'err');
    }
  };

  const handleSeedPresets = async () => {
    try {
      const res = await downloadTrackerApi.seedPresets(aiUser);
      notify(
        res.created > 0
          ? `${res.created} application(s) AppForge ajoutée(s).`
          : 'Toutes les applications AppForge par défaut sont déjà présentes.',
        'ok'
      );
      await loadBootstrap();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Import impossible.', 'err');
    }
  };

  const handleImportFromCatalogue = async () => {
    const existingNames = new Set((data?.apps || []).map((a) => a.name.trim().toLowerCase()));
    const toAdd = products.filter((p) => p.name.trim() && !existingNames.has(p.name.trim().toLowerCase()));
    if (!toAdd.length) {
      notify('Toutes les applications du Catalogue AppForge sont déjà synchronisées.', 'info');
      return;
    }
    let added = 0;
    for (const p of toAdd) {
      try {
        await downloadTrackerApi.createApp(aiUser, {
          name: p.name,
          description: p.description || p.category || '',
          slug: p.identifiant,
        });
        added += 1;
      } catch {
        // skip duplicates
      }
    }
    notify(`${added} application(s) importée(s) depuis le Catalogue Studio.`, 'ok');
    await loadBootstrap();
  };

  const handleSaveFile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingFile) {
        await downloadTrackerApi.updateFile(aiUser, editingFile.id, {
          name: fName,
          version: fVersion,
          fileType: fType,
          driveShareUrl: fDriveUrl,
          streamUrl: fStreamUrl,
          notes: fNotes,
        });
        notify('Fichier mis à jour.', 'ok');
      } else {
        const targetAppId = await resolveOrCreateAppId(fAppId, fNewAppName);
        const res = await downloadTrackerApi.createFile(aiUser, {
          appId: targetAppId,
          name: fName,
          version: fVersion,
          fileType: fType,
          driveShareUrl: fDriveUrl,
          streamUrl: fStreamUrl || undefined,
          sizeBytes: fSizeBytes ? Number(fSizeBytes) : null,
          notes: fNotes,
          autoCreateLink: fAutoLink,
          customCode: fCustomCode || undefined,
          redirectMode: fRedirectMode,
        });
        notify(
          res.link
            ? `Fichier enregistré et lien court /d/${res.link.code} généré.`
            : 'Fichier enregistré.',
          'ok'
        );
      }
      setFileModalOpen(false);
      await loadBootstrap();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Enregistrement du fichier impossible.', 'err');
    }
  };

  const handleSaveLink = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingLink) {
        await downloadTrackerApi.updateLink(aiUser, editingLink.id, {
          code: lCode,
          label: lLabel,
          redirectMode: lMode,
        });
        notify('Lien mis à jour.', 'ok');
      } else {
        const res = await downloadTrackerApi.createLink(aiUser, {
          fileId: lFileId,
          code: lCode || undefined,
          label: lLabel || undefined,
          redirectMode: lMode,
        });
        notify(`Lien court /d/${res.link.code} créé.`, 'ok');
      }
      setLinkModalOpen(false);
      await loadBootstrap();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Enregistrement du lien impossible.', 'err');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const t = deleteTarget;
    setDeleteTarget(null);
    try {
      if (t.kind === 'app') await downloadTrackerApi.deleteApp(aiUser, t.id);
      if (t.kind === 'file') await downloadTrackerApi.deleteFile(aiUser, t.id);
      if (t.kind === 'link') await downloadTrackerApi.deleteLink(aiUser, t.id);
      notify('Suppression effectuée.', 'ok');
      await loadBootstrap();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Suppression impossible.', 'err');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedUrl = sBaseUrl.trim().replace(/\/$/, '');
    if (cleanedUrl && isLocalhostUrl(cleanedUrl)) {
      notify('N’utilisez pas localhost ici : indiquez une URL HTTPS publique (ou laissez vide pour le mode local).', 'err');
      return;
    }
    setSavingSettings(true);
    try {
      // Persist publicBaseUrl locally too so Android APK knows which remote server to contact across reloads
      saveLocalPublicBaseUrl(cleanedUrl);
      await downloadTrackerApi.updateSettings(aiUser, {
        publicBaseUrl: cleanedUrl,
        botProtectionEnabled: sBotProt,
        rateLimitPerMinute: Number(sRateLimit) || 40,
        defaultRedirectMode: sDefaultMode,
      });
      notify('Paramètres du tracker enregistrés.', 'ok');
      await loadBootstrap();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sauvegarde impossible.', 'err');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestServerUrl = async () => {
    const candidate = sBaseUrl.trim() || baseUrl;
    setTestingServer(true);
    setServerTestMsg(null);
    try {
      const res = await downloadTrackerApi.checkHealth(candidate);
      setServerTestMsg({ ok: res.ok, text: res.message });
      notify(res.message, res.ok ? 'ok' : 'err');
    } finally {
      setTestingServer(false);
    }
  };

  const handleSyncLocalToServer = async () => {
    const candidate = (sBaseUrl.trim() || getConfiguredRemoteTrackerBaseUrl()).replace(/\/$/, '');
    if (!aiUser) {
      notify('Connectez d’abord Google pour synchroniser vos liens vers le serveur.', 'err');
      return;
    }
    if (!candidate || isLocalhostUrl(candidate)) {
      notify('Renseignez et enregistrez d’abord une URL publique HTTPS valide.', 'err');
      return;
    }
    setSyncingToServer(true);
    try {
      const health = await downloadTrackerApi.checkHealth(candidate);
      if (!health.ok) {
        notify(health.message, 'err');
        return;
      }
      saveLocalPublicBaseUrl(candidate);
      const result = await downloadTrackerApi.syncLocalToRemote(aiUser, candidate);
      notify(
        `Synchronisation terminée : ${result.appsCreated} app(s), ${result.filesCreated} fichier(s), ${result.linksCreated} lien(s) envoyé(s) sur le serveur.`,
        'ok'
      );
      await loadBootstrap();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Synchronisation vers le serveur impossible.', 'err');
    } finally {
      setSyncingToServer(false);
    }
  };

  const handleExportCloudflare = async () => {
    try {
      const bundle = await downloadTrackerApi.exportCloudflare(aiUser);
      downloadTextFile('download-tracker-schema.sql', bundle.schemaSql, 'application/sql;charset=utf-8');
      downloadTextFile('download-tracker-worker.ts', bundle.workerTs, 'text/typescript;charset=utf-8');
      notify('Schéma D1 (SQL) et squelette Worker exportés.', 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Export Cloudflare impossible.', 'err');
    }
  };

  const openStatsForLink = (link: TrackerLink) => {
    setFilterAppId(link.appId);
    setFilterFileId(link.fileId);
    setTab('stats');
  };

  const activeStats = filteredStats || data?.stats;
  const summary = activeStats?.summary;
  const chartData =
    chartGranularity === 'weekly'
      ? activeStats?.weeklySeries || []
      : chartGranularity === 'monthly'
        ? activeStats?.monthlySeries || []
        : activeStats?.dailySeries || [];

  const filteredLinks = (data?.links || []).filter((l) => {
    const f = fileById.get(l.fileId);
    const a = appById.get(l.appId);
    const q = linkSearch.trim().toLowerCase();
    if (filterAppId && l.appId !== filterAppId) return false;
    if (!q) return true;
    return [l.code, l.label, f?.name, f?.version, a?.name].some((v) =>
      String(v || '').toLowerCase().includes(q)
    );
  });

  const filteredFiles = (data?.files || []).filter((f) => {
    const a = appById.get(f.appId);
    const q = fileSearch.trim().toLowerCase();
    if (filterAppId && f.appId !== filterAppId) return false;
    if (!q) return true;
    return [f.name, f.version, f.fileType, a?.name, f.driveFileId].some((v) =>
      String(v || '').toLowerCase().includes(q)
    );
  });

  const resetFilters = () => {
    setFilterAppId('');
    setFilterFileId('');
    setFilterVersion('');
    setFilterStart('');
    setFilterEnd('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Gestion centralisée des fichiers Google Drive, liens courts et mesures séparées (clics, visiteurs, demandes, transferts vérifiés).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={loading} onClick={() => void loadBootstrap()}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </Button>
          {canWrite && (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={openUploadModal}
              >
                <Upload className="h-3.5 w-3.5" />
                Envoyer vers Drive
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setEditingFile(null);
                  setFAppId(appSelectorItems.firstDefaultId);
                  setFNewAppName('');
                  setFName('');
                  setFVersion('1.0.0');
                  setFType('APK');
                  setFDriveUrl('');
                  setFStreamUrl('');
                  setFSizeBytes('');
                  setFNotes('');
                  setFAutoLink(true);
                  setFCustomCode('');
                  setFRedirectMode(data?.settings.defaultRedirectMode || 'relay');
                  setFileModalOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Ajouter par lien
              </Button>
            </>
          )}
        </div>
      </div>

      {isLocalMode && (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-900 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="w-full min-w-0 sm:w-auto sm:flex-1 sm:basis-[260px]">
            <strong>{isNativeAndroid ? 'Mode APK Android (serveur public non configuré) :' : 'Mode local actif :'}</strong>{' '}
            {isNativeAndroid
              ? 'aucun serveur public n’est encore renseigné. Les liens courts /d/code ne peuvent pas fonctionner sur https://localhost : configurez l’URL HTTPS de votre serveur web ou Worker Cloudflare dans Paramètres.'
              : 'vous pouvez gérer vos applications et fichiers Google Drive immédiatement. Connectez Google pour activer le serveur de liens courts /d/code et le filtrage anti-bot.'}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isNativeAndroid && (
              <Button size="sm" variant="secondary" onClick={() => setTab('settings')}>
                Configurer le serveur
              </Button>
            )}
            {!aiUser && (
              <Button size="sm" variant="primary" disabled={aiAuthBusy} onClick={() => void onSignInAi()}>
                <Cloud className="h-3.5 w-3.5" />
                {aiAuthBusy ? 'Connexion…' : 'Se connecter avec Google'}
              </Button>
            )}
          </div>
        </div>
      )}

      {loadError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="flex-1">{loadError}</span>
        </div>
      )}

      <TabBar<TrackerTab>
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'dashboard', label: 'Tableau de bord' },
          { id: 'apps', label: 'Applications', count: data?.apps.length },
          { id: 'files', label: 'Fichiers', count: data?.files.length },
          { id: 'links', label: 'Liens de téléchargement', count: data?.links.length },
          { id: 'stats', label: 'Statistiques' },
          { id: 'history', label: 'Historique', count: eventsTotal },
          { id: 'settings', label: 'Paramètres' },
        ]}
      />

      {/* Shared filter bar on dashboard / stats / history */}
      {(tab === 'dashboard' || tab === 'stats' || tab === 'history') && (
        <SectionCard>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <Field label="Application">
              <Select
                value={filterAppId}
                onChange={(e) => {
                  setFilterAppId(e.target.value);
                  setFilterFileId('');
                  setFilterVersion('');
                }}
              >
                <option value="">Toutes</option>
                {(data?.apps || []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Fichier">
              <Select value={filterFileId} onChange={(e) => setFilterFileId(e.target.value)}>
                <option value="">Tous</option>
                {filesForFilter.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.version})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Version">
              <Select value={filterVersion} onChange={(e) => setFilterVersion(e.target.value)}>
                <option value="">Toutes</option>
                {versionsAvailable.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Du">
              <Input type="date" value={filterStart} onChange={(e) => setFilterStart(e.target.value)} />
            </Field>
            <Field label="Au">
              <Input type="date" value={filterEnd} onChange={(e) => setFilterEnd(e.target.value)} />
            </Field>
            <div className="flex items-end">
              <Button size="sm" variant="secondary" className="w-full" onClick={resetFilters}>
                Réinitialiser
              </Button>
            </div>
          </div>
        </SectionCard>
      )}

      {/* ---------------- TAB 1: TABLEAU DE BORD ---------------- */}
      {tab === 'dashboard' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 xl:grid-cols-6">
            <KpiCard
              label="Clics totaux"
              value={summary?.totalClicks ?? 0}
              sub="Ouvertures de lien (hors bots)"
              formula="Compte chaque requête humaine sur /d/:code."
              onClick={() => setTab('history')}
            />
            <KpiCard
              label="Visiteurs uniques"
              value={summary?.estimatedUniqueVisitors ?? 0}
              sub="Estimation journalière"
              formula="Empreinte HMAC salée par jour (aucune IP brute stockée)."
              onClick={() => setTab('stats')}
            />
            <KpiCard
              label="Demandes téléch."
              value={summary?.downloadRequests ?? 0}
              sub="Redirections / flux lancés"
              tone="ok"
              formula="Requête vers /d/:code/download ou /d/:code/stream."
              onClick={() => setTab('history')}
            />
            <KpiCard
              label="Transferts vérifiés"
              value={summary?.verifiedCompleted ?? 0}
              sub="Flux relais terminé"
              tone="ok"
              formula="Confirmé uniquement quand le serveur envoie le fichier jusqu’à EOF sans interruption."
              onClick={() => setTab('stats')}
            />
            <KpiCard
              label="Liens actifs"
              value={summary?.activeLinksCount ?? 0}
              sub={`${summary?.totalLinksCount ?? 0} au total`}
              onClick={() => setTab('links')}
            />
            <KpiCard
              label="Bots bloqués"
              value={summary?.botEventsBlocked ?? 0}
              sub="Exclus des compteurs"
              tone={summary?.botEventsBlocked ? 'warn' : 'neutral'}
              onClick={() => {
                setIncludeBots(true);
                setHistoryType('bot_blocked');
                setTab('history');
              }}
            />
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900 dark:border-blue-900/70 dark:bg-blue-950/40 dark:text-blue-200">
            <strong>Transparence statistique :</strong> un clic, une demande de téléchargement et un transfert terminé vérifié ne sont jamais confondus.
            Google Drive ne renvoie pas de confirmation individuelle indiquant que l’utilisateur a enregistré le fichier sur son téléphone ; le compteur
            « Transferts vérifiés » augmente uniquement lorsqu’une URL HTTPS directe est relayée intégralement par le serveur.
          </div>

          {!data?.apps.length && (
            <SectionCard
              title="Démarrage rapide"
              subtitle="Aucune application configurée pour le suivi des téléchargements."
            >
              <div className="flex flex-wrap gap-2">
                {canWrite && (
                  <>
                    <Button variant="primary" size="sm" onClick={() => void handleSeedPresets()}>
                      <FolderPlus className="h-3.5 w-3.5" />
                      Charger les 5 applications AppForge
                    </Button>
                    {products.length > 0 && (
                      <Button variant="secondary" size="sm" onClick={() => void handleImportFromCatalogue()}>
                        <Plus className="h-3.5 w-3.5" />
                        Importer depuis le Catalogue Studio ({products.length})
                      </Button>
                    )}
                  </>
                )}
              </div>
            </SectionCard>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <SectionCard
              title="Évolution des téléchargements"
              subtitle="Données réelles enregistrées par le serveur"
              className="lg:col-span-2"
              action={
                <div className="flex gap-1">
                  {(['daily', 'weekly', 'monthly'] as const).map((g) => (
                    <Button
                      key={g}
                      size="sm"
                      variant={chartGranularity === g ? 'primary' : 'secondary'}
                      onClick={() => setChartGranularity(g)}
                    >
                      {g === 'daily' ? 'Jour' : g === 'weekly' ? 'Semaine' : 'Mois'}
                    </Button>
                  ))}
                </div>
              }
            >
              {chartData.length === 0 ? (
                <EmptyState
                  title="Aucune statistique enregistrée"
                  description="Créez un lien court et testez une ouverture pour voir les courbes réelles apparaître ici."
                />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                      <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="clicks" name="Clics" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="requests" name="Demandes" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="verified" name="Vérifiés" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Classement des applications"
              subtitle="Par demandes de téléchargement"
              summary={`${activeStats?.byApp.length || 0} app(s)`}
              collapsible
            >
              {!activeStats?.byApp.length ? (
                <EmptyState
                  title="Aucun événement"
                  description="Le classement s’affichera automatiquement dès le premier téléchargement."
                />
              ) : (
                <div className="space-y-2.5">
                  {activeStats.byApp.map((row, idx) => (
                    <div
                      key={row.appId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5 dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {idx + 1}. {row.appName}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {row.clicks} clics · {row.uniqueVisitors} uniq. · {row.verified} vérifiés
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                        {row.requests}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>
          </div>
        </div>
      )}

      {/* ---------------- TAB 2: APPLICATIONS ---------------- */}
      {tab === 'apps' && (
        <SectionCard
          title="Applications gérées"
          subtitle="Centralisez toutes les applications AppForge pour regrouper vos fichiers et versions"
          action={
            canWrite && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => void handleSeedPresets()}>
                  Préréglages AppForge
                </Button>
                {products.length > 0 && (
                  <Button size="sm" variant="secondary" onClick={() => void handleImportFromCatalogue()}>
                    Importer Catalogue
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setEditingApp(null);
                    setAppName('');
                    setAppDesc('');
                    setAppSlug('');
                    setAppModalOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Nouvelle application
                </Button>
              </div>
            )
          }
        >
          {!data?.apps.length ? (
            <EmptyState
              title="Aucune application"
              description="Ajoutez vos applications ou chargez les 5 applications AppForge prêtes à l’emploi."
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {data.apps.map((appRow) => {
                const fileCount = data.files.filter((f) => f.appId === appRow.id).length;
                const linkCount = data.links.filter((l) => l.appId === appRow.id).length;
                const statRow = data.stats.byApp.find((s) => s.appId === appRow.id);
                return (
                  <div
                    key={appRow.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200 p-3.5 dark:border-slate-800"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {appRow.name}
                          </h3>
                          <p className="font-mono text-[11px] text-slate-500">{appRow.slug}</p>
                        </div>
                        <StatusLabel label={appRow.active ? 'Actif' : 'Inactif'} />
                      </div>
                      {appRow.description && (
                        <p className="mt-2 line-clamp-2 text-xs text-slate-600 dark:text-slate-400">
                          {appRow.description}
                        </p>
                      )}
                      <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-lg bg-slate-50 p-2 text-center text-[11px] dark:bg-slate-800/70">
                        <div>
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{fileCount}</div>
                          <div className="text-slate-500">Fichiers</div>
                        </div>
                        <div>
                          <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{linkCount}</div>
                          <div className="text-slate-500">Liens</div>
                        </div>
                        <div>
                          <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                            {statRow?.requests ?? 0}
                          </div>
                          <div className="text-slate-500">Demandes</div>
                        </div>
                      </div>
                    </div>
                    {canWrite && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setEditingApp(appRow);
                            setAppName(appRow.name);
                            setAppDesc(appRow.description);
                            setAppSlug(appRow.slug);
                            setAppModalOpen(true);
                          }}
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Modifier
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={async () => {
                            try {
                              await downloadTrackerApi.updateApp(aiUser, appRow.id, { active: !appRow.active });
                              notify(appRow.active ? 'Application désactivée.' : 'Application réactivée.', 'info');
                              await loadBootstrap();
                            } catch (err) {
                              notify(err instanceof Error ? err.message : 'Erreur.', 'err');
                            }
                          }}
                        >
                          <Power className="h-3.5 w-3.5" /> {appRow.active ? 'Désactiver' : 'Activer'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-rose-600 hover:text-rose-700"
                          onClick={() => setDeleteTarget({ kind: 'app', id: appRow.id, label: appRow.name })}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* ---------------- TAB 3: FICHIERS ---------------- */}
      {tab === 'files' && (
        <SectionCard
          title="Fichiers Google Drive et versions"
          subtitle="Ajoutez vos APK, HTML, ZIP, PDF ou documents depuis un lien de partage ou en parcourant Google Drive"
          action={
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
              <SearchBar value={fileSearch} onChange={setFileSearch} placeholder="Rechercher un fichier…" className="w-full sm:w-56" />
              {canWrite && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => (driveConnected ? void handleOpenDriveBrowser() : void handleConnectDrive())}
                    disabled={driveBusy}
                  >
                    <Cloud className="h-3.5 w-3.5" />
                    {driveConnected ? 'Parcourir Drive' : 'Connecter Drive'}
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={openUploadModal}
                  >
                    <Upload className="h-3.5 w-3.5" /> Envoyer vers Drive
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setEditingFile(null);
                      setFAppId(appSelectorItems.firstDefaultId);
                      setFNewAppName('');
                      setFName('');
                      setFVersion('1.0.0');
                      setFType('APK');
                      setFDriveUrl('');
                      setFStreamUrl('');
                      setFSizeBytes('');
                      setFNotes('');
                      setFAutoLink(true);
                      setFCustomCode('');
                      setFRedirectMode(data?.settings.defaultRedirectMode || 'relay');
                      setFileModalOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" /> Ajouter par lien
                  </Button>
                </>
              )}
            </div>
          }
        >
          {!filteredFiles.length ? (
            <EmptyState
              title="Aucun fichier enregistré"
              description="Collez un lien de partage Google Drive ou connectez Drive pour importer vos fichiers et générer un lien court automatiquement."
            />
          ) : (
            <div className="space-y-2.5">
              {filteredFiles.map((file) => {
                const appRow = appById.get(file.appId);
                const fileLinks = (data?.links || []).filter((l) => l.fileId === file.id);
                return (
                  <div
                    key={file.id}
                    className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                  >
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                      <div className="w-full min-w-0 sm:w-auto sm:flex-1 sm:basis-[240px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <FileText className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {file.name}
                          </span>
                          <span className="font-mono text-xs text-slate-500">v{file.version}</span>
                          <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                            {file.fileType}
                          </span>
                          <StatusLabel label={file.active ? 'Actif' : 'Inactif'} />
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>App : {appRow?.name || '—'}</span>
                          <span>ID Drive : <span className="font-mono">{file.driveFileId.slice(0, 14)}…</span></span>
                          {file.sizeBytes ? <span>{formatBytes(file.sizeBytes)}</span> : null}
                          <span>{fileLinks.length} lien(s)</span>
                          {file.streamUrl ? <span className="text-emerald-700 dark:text-emerald-400">Relais vérifié actif</span> : null}
                        </div>
                        {file.lastCheck && (
                          <div
                            className={`mt-1.5 flex items-start gap-1.5 text-[11px] ${
                              file.lastCheck.accessible
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span className="min-w-0 break-words">
                              {file.lastCheck.message} ({dateTimeFr(file.lastCheck.checkedAt)})
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto sm:justify-end">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={checkingFileId === file.id}
                          onClick={() => void handleCheckDriveAccess(file)}
                        >
                          <ShieldCheck className={`h-3.5 w-3.5 ${checkingFileId === file.id ? 'animate-pulse' : ''}`} />
                          Vérifier accès
                        </Button>
                        {driveConnected && canWrite && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => void handleInspectPermissions(file)}
                          >
                            Permissions
                          </Button>
                        )}
                        <a
                          href={file.driveShareUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> Drive
                        </a>
                        {canWrite && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setEditingLink(null);
                                setLFileId(file.id);
                                setLCode('');
                                setLLabel(`${file.name} ${file.version}`);
                                setLMode(data?.settings.defaultRedirectMode || 'relay');
                                setLinkModalOpen(true);
                              }}
                            >
                              <Link2 className="h-3.5 w-3.5" /> Nouveau lien
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setEditingFile(file);
                                setFAppId(file.appId);
                                setFName(file.name);
                                setFVersion(file.version);
                                setFType(file.fileType);
                                setFDriveUrl(file.driveShareUrl);
                                setFStreamUrl(file.streamUrl || '');
                                setFSizeBytes(file.sizeBytes ? String(file.sizeBytes) : '');
                                setFNotes(file.notes || '');
                                setFileModalOpen(true);
                              }}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-rose-600"
                              onClick={() => setDeleteTarget({ kind: 'file', id: file.id, label: `${file.name} v${file.version}` })}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                    {fileLinks.length > 0 && (
                      <div className="mt-2.5 divide-y divide-slate-100 border-t border-slate-100 pt-2 dark:divide-slate-800 dark:border-slate-800">
                        {fileLinks.map((lnk) => {
                          const shortUrl = shortUrlFor(lnk.code);
                          return (
                            <div
                              key={lnk.id}
                              className="flex flex-col gap-1.5 py-1.5 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between"
                            >
                              <div className="w-full min-w-0 sm:w-auto sm:flex-1 sm:basis-[200px]">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span className="font-mono font-semibold text-blue-700 break-all dark:text-blue-300">
                                    {hasValidShortServer ? shortUrl : `/d/${lnk.code}`}
                                  </span>
                                  <StatusLabel label={hasValidShortServer ? (lnk.active ? 'Actif' : 'Inactif') : 'Serveur requis'} />
                                </div>
                                {!hasValidShortServer && (
                                  <div className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400">
                                    Local uniquement (localhost ne fonctionne pas hors de cet appareil). Renseignez l’URL publique HTTPS dans Paramètres pour activer ce lien court.
                                  </div>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {hasValidShortServer ? (
                                  <Button size="sm" variant="primary" onClick={() => void handleCopyShortLink(lnk.code)}>
                                    <Copy className="h-3.5 w-3.5" /> Copier
                                  </Button>
                                ) : (
                                  <Button size="sm" variant="primary" onClick={() => setTab('settings')}>
                                    Configurer serveur
                                  </Button>
                                )}
                                <Button size="sm" variant="secondary" onClick={() => openStatsForLink(lnk)}>
                                  <BarChart3 className="h-3.5 w-3.5" /> Stats
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* ---------------- TAB 4: LIENS DE TELECHARGEMENT ---------------- */}
      {tab === 'links' && (
        <SectionCard
          title="Liens de téléchargement"
          subtitle="Partagez vos liens courts /d/code et suivez clics, demandes et transferts vérifiés séparément"
          action={
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end">
              <SearchBar value={linkSearch} onChange={setLinkSearch} placeholder="Rechercher un lien…" className="w-full sm:w-56" />
              {canWrite && (
                <Button
                  size="sm"
                  variant="primary"
                  disabled={!data?.files.length}
                  onClick={() => {
                    const firstFile = data?.files?.[0];
                    setEditingLink(null);
                    setLFileId(firstFile?.id || '');
                    setLCode('');
                    setLLabel(firstFile ? `${firstFile.name} ${firstFile.version}` : '');
                    setLMode(data?.settings.defaultRedirectMode || 'relay');
                    setLinkModalOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Créer un lien
                </Button>
              )}
            </div>
          }
        >
          {!filteredLinks.length ? (
            <EmptyState
              title="Aucun lien de téléchargement"
              description="Ajoutez un fichier Google Drive pour générer automatiquement son lien court suivi."
            />
          ) : (
            <div className="space-y-2.5">
              {filteredLinks.map((link) => {
                const file = fileById.get(link.fileId);
                const appRow = appById.get(link.appId);
                const st = linkStatById.get(link.id);
                const shortUrl = shortUrlFor(link.code);
                return (
                  <div
                    key={link.id}
                    className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                  >
                    <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between">
                      <div className="w-full min-w-0 sm:w-auto sm:flex-1 sm:basis-[240px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {file?.name || link.label || 'Fichier'}
                          </span>
                          <span className="text-xs text-slate-500">{appRow?.name || '—'}</span>
                          <span className="font-mono text-xs text-slate-500">v{file?.version || '—'}</span>
                          <StatusLabel label={hasValidShortServer ? (link.active ? 'Actif' : 'Inactif') : 'Serveur requis'} />
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-mono font-semibold text-blue-700 dark:text-blue-300">
                            /d/{link.code}
                          </span>
                          {hasValidShortServer ? (
                            <span className="break-all font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {shortUrl}
                            </span>
                          ) : (
                            <span className="text-[11px] text-amber-700 dark:text-amber-400">
                              Aucun serveur public configuré (localhost est inutilisable hors de l’appareil).
                            </span>
                          )}
                        </div>
                        <div className="mt-2 grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-2 text-center text-[11px] sm:max-w-md dark:bg-slate-800/70">
                          <div>
                            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {st?.clicks ?? 0}
                            </div>
                            <div className="text-slate-500">Clics</div>
                          </div>
                          <div>
                            <div className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                              {st?.requests ?? 0}
                            </div>
                            <div className="text-slate-500">Demandes</div>
                          </div>
                          <div>
                            <div className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                              {st?.verified ?? 0}
                            </div>
                            <div className="text-slate-500">Vérifiés</div>
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button size="sm" variant="primary" onClick={() => void handleCopyShortLink(link.code)}>
                          <Copy className="h-3.5 w-3.5" /> Copier
                        </Button>
                        {hasValidShortServer ? (
                          <a
                            href={shortUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <ExternalLink className="h-3.5 w-3.5" /> Tester
                          </a>
                        ) : (
                          <Button size="sm" variant="secondary" onClick={() => setTab('settings')}>
                            Configurer serveur
                          </Button>
                        )}
                        <Button size="sm" variant="secondary" onClick={() => openStatsForLink(link)}>
                          <BarChart3 className="h-3.5 w-3.5" /> Statistiques
                        </Button>
                        {canWrite && (
                          <>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                try {
                                  await downloadTrackerApi.updateLink(aiUser, link.id, { active: !link.active });
                                  notify(link.active ? 'Lien désactivé.' : 'Lien réactivé.', 'info');
                                  await loadBootstrap();
                                } catch (err) {
                                  notify(err instanceof Error ? err.message : 'Erreur.', 'err');
                                }
                              }}
                            >
                              <Power className="h-3.5 w-3.5" /> {link.active ? 'Désactiver' : 'Réactiver'}
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setEditingLink(link);
                                setLFileId(link.fileId);
                                setLCode(link.code);
                                setLLabel(link.label);
                                setLMode(link.redirectMode);
                                setLinkModalOpen(true);
                              }}
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-rose-600"
                              onClick={() => setDeleteTarget({ kind: 'link', id: link.id, label: `/d/${link.code}` })}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </SectionCard>
      )}

      {/* ---------------- TAB 5: STATISTIQUES ---------------- */}
      {tab === 'stats' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <KpiCard label="Clics humains" value={summary?.totalClicks ?? 0} />
            <KpiCard label="Visiteurs uniques estimés" value={summary?.estimatedUniqueVisitors ?? 0} />
            <KpiCard label="Demandes téléchargement" value={summary?.downloadRequests ?? 0} tone="warn" />
            <KpiCard label="Transferts terminés vérifiés" value={summary?.verifiedCompleted ?? 0} tone="ok" />
          </div>

          <SectionCard
            title="Courbe détaillée"
            action={
              <div className="flex gap-1">
                {(['daily', 'weekly', 'monthly'] as const).map((g) => (
                  <Button
                    key={g}
                    size="sm"
                    variant={chartGranularity === g ? 'primary' : 'secondary'}
                    onClick={() => setChartGranularity(g)}
                  >
                    {g === 'daily' ? 'Jour' : g === 'weekly' ? 'Semaine' : 'Mois'}
                  </Button>
                ))}
              </div>
            }
          >
            {!chartData.length ? (
              <EmptyState title="Aucune donnée sur cette période" />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                    <XAxis dataKey="period" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="clicks" name="Clics" fill="#3b82f6" />
                    <Bar dataKey="uniqueVisitors" name="Visiteurs uniques" fill="#8b5cf6" />
                    <Bar dataKey="requests" name="Demandes" fill="#f59e0b" />
                    <Bar dataKey="verified" name="Vérifiés" fill="#10b981" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </SectionCard>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <SectionCard
              title="Répartition par fichier et version"
              summary={`${activeStats?.byFile.length || 0} fichier(s)`}
              collapsible
            >
              {!activeStats?.byFile.length ? (
                <EmptyState title="Aucune donnée" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <th className="py-2 pr-2">Fichier</th>
                        <th className="py-2 pr-2">Ver.</th>
                        <th className="py-2 pr-2 text-right">Clics</th>
                        <th className="py-2 pr-2 text-right">Dem.</th>
                        <th className="py-2 text-right">Vérif.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeStats.byFile.map((row) => (
                        <tr key={row.fileId} className="border-b border-slate-100 dark:border-slate-800/60">
                          <td className="py-2 pr-2">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{row.fileName}</div>
                            <div className="text-[10px] text-slate-500">{row.appName}</div>
                          </td>
                          <td className="py-2 pr-2 font-mono">{row.version}</td>
                          <td className="py-2 pr-2 text-right font-mono">{row.clicks}</td>
                          <td className="py-2 pr-2 text-right font-mono text-amber-700 dark:text-amber-400">{row.requests}</td>
                          <td className="py-2 text-right font-mono text-emerald-700 dark:text-emerald-400">{row.verified}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Pays, appareils et systèmes"
              summary={`${activeStats?.byCountry.length || 0} pays`}
              collapsible
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">Pays</h4>
                  {!activeStats?.byCountry.length ? (
                    <p className="text-xs text-slate-400">—</p>
                  ) : (
                    <ul className="space-y-1 text-xs">
                      {activeStats.byCountry.map((c) => (
                        <li key={c.country} className="flex justify-between">
                          <span>{c.country}</span>
                          <span className="font-mono font-semibold">{c.count}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">Appareils</h4>
                  {!activeStats?.byDevice.length ? (
                    <p className="text-xs text-slate-400">—</p>
                  ) : (
                    <ul className="space-y-1 text-xs">
                      {activeStats.byDevice.map((d) => (
                        <li key={d.device} className="flex justify-between">
                          <span className="capitalize">{d.device}</span>
                          <span className="font-mono font-semibold">{d.count}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h4 className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">Systèmes</h4>
                  {!activeStats?.byOs.length ? (
                    <p className="text-xs text-slate-400">—</p>
                  ) : (
                    <ul className="space-y-1 text-xs">
                      {activeStats.byOs.map((o) => (
                        <li key={o.os} className="flex justify-between">
                          <span>{o.os}</span>
                          <span className="font-mono font-semibold">{o.count}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </SectionCard>
          </div>
        </div>
      )}

      {/* ---------------- TAB 6: HISTORIQUE ---------------- */}
      {tab === 'history' && (
        <SectionCard
          title="Historique détaillé des événements"
          subtitle="Journal chronologique sans stockage d’adresse IP brute"
          summary={`${eventsTotal} événement(s)`}
          collapsible
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Select
                className="w-44"
                value={historyType}
                onChange={(e) => setHistoryType(e.target.value)}
              >
                <option value="">Tous les types</option>
                <option value="click">Clics humains</option>
                <option value="download_request">Demandes téléchargement</option>
                <option value="verified_complete">Transferts vérifiés</option>
                <option value="bot_blocked">Bots bloqués</option>
              </Select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={includeBots}
                  onChange={(e) => setIncludeBots(e.target.checked)}
                />
                Inclure bots
              </label>
              <Button
                size="sm"
                variant="secondary"
                onClick={() =>
                  void downloadTrackerApi
                    .downloadEventsCsv(aiUser, {
                      appId: filterAppId || undefined,
                      fileId: filterFileId || undefined,
                      version: filterVersion || undefined,
                      includeBots,
                    })
                    .catch((err) => notify(err instanceof Error ? err.message : 'Export impossible.', 'err'))
                }
              >
                <Download className="h-3.5 w-3.5" /> Export CSV
              </Button>
            </div>
          }
        >
          {!eventsList.length ? (
            <EmptyState
              title="Aucun événement"
              description="Ouvrez l’un de vos liens courts pour vérifier la journalisation en temps réel."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2 pr-2">Date</th>
                    <th className="py-2 pr-2">Type</th>
                    <th className="py-2 pr-2">Lien</th>
                    <th className="py-2 pr-2">Application / Fichier</th>
                    <th className="py-2 pr-2">Appareil / OS</th>
                    <th className="py-2 pr-2">Pays</th>
                    <th className="py-2">Détail</th>
                  </tr>
                </thead>
                <tbody>
                  {eventsList.map((ev) => (
                    <tr key={ev.id} className="border-b border-slate-100 dark:border-slate-800/60">
                      <td className="whitespace-nowrap py-2 pr-2 font-mono text-[11px]">{dateTimeFr(ev.createdAt)}</td>
                      <td className="whitespace-nowrap py-2 pr-2 font-medium">
                        {EVENT_TYPE_LABELS[ev.type] || ev.type}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-2 font-mono text-blue-700 dark:text-blue-300">
                        /d/{ev.code}
                      </td>
                      <td className="py-2 pr-2">
                        <div>{appById.get(ev.appId)?.name || '—'}</div>
                        <div className="text-[10px] text-slate-500">
                          {fileById.get(ev.fileId)?.name || '—'} (v{ev.version})
                        </div>
                      </td>
                      <td className="whitespace-nowrap py-2 pr-2">
                        {ev.isBot ? `Bot (${ev.botReason || 'filtré'})` : `${ev.deviceType} · ${ev.os}`}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-2">{ev.country || '—'}</td>
                      <td className="whitespace-nowrap py-2 text-[11px] text-slate-500">
                        {ev.transferVerified && ev.bytesSent
                          ? `${formatBytes(ev.bytesSent)} vérifiés`
                          : ev.referrerHost || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {/* ---------------- TAB 7: PARAMETRES ---------------- */}
      {tab === 'settings' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SectionCard
            title="Connexion Google Drive"
            subtitle="Le jeton d’accès Google Drive reste strictement en mémoire vive et n’est jamais stocké sur le disque"
          >
            {driveConnected ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
                  Connecté à Google Drive : <strong>{driveEmail || 'Session active'}</strong>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" onClick={() => void handleOpenDriveBrowser()}>
                    <Cloud className="h-3.5 w-3.5" /> Parcourir mes fichiers Drive
                  </Button>
                  <Button size="sm" variant="secondary" onClick={handleDisconnectDrive}>
                    <LogOut className="h-3.5 w-3.5" /> Déconnecter Drive
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Vous pouvez déjà coller n’importe quel lien de partage Google Drive dans l’onglet <strong>Fichiers</strong> sans connecter OAuth.
                  Connectez Google Drive uniquement si vous souhaitez parcourir vos fichiers, téléverser directement ou ajuster leurs permissions de partage depuis AppForge Studio.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" disabled={driveBusy} onClick={() => void handleConnectDrive()}>
                    <Cloud className="h-3.5 w-3.5" />
                    {driveBusy ? 'Connexion…' : 'Connecter Google Drive (OAuth 2.0)'}
                  </Button>
                  <a
                    href="https://drive.google.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Ouvrir Google Drive
                  </a>
                </div>
              </div>
            )}
          </SectionCard>

          <SectionCard
            title="Sécurité, liens et anti-abus"
            subtitle="Protection contre les robots, limitation de fréquence et mode de redirection par défaut"
          >
            <form className="space-y-3" onSubmit={(e) => void handleSaveSettings(e)}>
              <Field
                label="URL publique du serveur de liens courts (HTTPS)"
                hint="Obligatoire depuis l’APK Android pour que /d/code fonctionne sur tous les téléphones (ne jamais mettre localhost)."
              >
                <Input
                  value={sBaseUrl}
                  onChange={(e) => setSBaseUrl(e.target.value)}
                  placeholder="https://dl.votredomaine.com"
                />
              </Field>
              {serverTestMsg && (
                <div
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    serverTestMsg.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
                      : 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200'
                  }`}
                >
                  {serverTestMsg.text}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Limite par minute (par visiteur)">
                  <Input
                    type="number"
                    min={5}
                    max={300}
                    value={sRateLimit}
                    onChange={(e) => setSRateLimit(e.target.value)}
                  />
                </Field>
                <Field label="Mode de redirection par défaut">
                  <Select
                    value={sDefaultMode}
                    onChange={(e) => setSDefaultMode(e.target.value as TrackerRedirectMode)}
                  >
                    <option value="relay">Page relais (clic + demande séparés)</option>
                    <option value="direct302">Redirection directe 302</option>
                  </Select>
                </Field>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={sBotProt}
                  onChange={(e) => setSBotProt(e.target.checked)}
                />
                Activer le filtrage automatique des robots et aperçus de liens (WhatsApp, Telegram, crawlers)
              </label>
              <div className="flex flex-wrap gap-2">
                {canWrite && (
                  <Button type="submit" variant="primary" size="sm" disabled={savingSettings}>
                    {savingSettings ? 'Enregistrement…' : 'Enregistrer les paramètres'}
                  </Button>
                )}
                <Button type="button" variant="secondary" size="sm" disabled={testingServer} onClick={() => void handleTestServerUrl()}>
                  <RefreshCw className={`h-3.5 w-3.5 ${testingServer ? 'animate-spin' : ''}`} />
                  Tester le serveur
                </Button>
                {canWrite && aiUser && (
                  <Button type="button" variant="secondary" size="sm" disabled={syncingToServer} onClick={() => void handleSyncLocalToServer()}>
                    <Upload className="h-3.5 w-3.5" />
                    {syncingToServer ? 'Synchronisation…' : 'Synchroniser liens locaux'}
                  </Button>
                )}
              </div>
            </form>
          </SectionCard>

          <SectionCard
            title="Migration future Cloudflare Workers et D1"
            subtitle="Exportez le schéma SQL D1 et le squelette Worker prêt à déployer"
            collapsible
            summary="SQL + TS"
          >
            <p className="mb-3 text-xs text-slate-600 dark:text-slate-300">
              Le module fonctionne immédiatement avec le backend Express intégré et la persistance atomique sur disque.
              Si le trafic augmente, exportez les deux fichiers ci-dessous pour migrer vers Cloudflare Workers et D1.
            </p>
            <Button size="sm" variant="secondary" onClick={() => void handleExportCloudflare()}>
              <Download className="h-3.5 w-3.5" /> Exporter schema.sql et worker.ts
            </Button>
          </SectionCard>

          <SectionCard
            title="Procédure de test réel et déploiement"
            subtitle="Vérification de bout en bout sans chiffres simulés"
            collapsible
            summary="6 étapes"
          >
            <ol className="list-decimal space-y-1.5 pl-4 text-xs text-slate-600 dark:text-slate-300">
              <li>Créez ou importez une application dans l’onglet <strong>Applications</strong>.</li>
              <li>Ajoutez un fichier Google Drive (en mode « Tous les utilisateurs disposant du lien ») dans <strong>Fichiers</strong> et cliquez sur <strong>Vérifier accès</strong>.</li>
              <li>Copiez le lien court <span className="font-mono">/d/code</span> dans <strong>Liens de téléchargement</strong> et ouvrez-le sur téléphone et PC.</li>
              <li>Vérifiez dans <strong>Historique</strong> que l’ouverture enregistre un <em>Clic humain</em> et que le bouton <em>Télécharger</em> enregistre une <em>Demande téléchargement</em> distincte.</li>
              <li>Pour obtenir des <em>Transferts vérifiés</em>, renseignez une URL HTTPS directe sur le fichier (en plus de Google Drive) : le serveur confirmera la fin d’envoi EOF.</li>
              <li>Pour la géolocalisation par pays en production, placez le serveur derrière Cloudflare ou un proxy fournissant <span className="font-mono">cf-ipcountry</span>.</li>
            </ol>
          </SectionCard>
        </div>
      )}

      {/* ---------------- MODALS ---------------- */}
      <Modal
        open={appModalOpen}
        title={editingApp ? 'Modifier l’application' : 'Nouvelle application'}
        onClose={() => setAppModalOpen(false)}
        size="sm"
      >
        <form className="space-y-3" onSubmit={(e) => void handleSaveApp(e)}>
          <Field label="Nom de l’application">
            <Input value={appName} onChange={(e) => setAppName(e.target.value)} required placeholder="Ex : Mada Courses" />
          </Field>
          {!editingApp && (
            <Field label="Identifiant court (optionnel)">
              <Input value={appSlug} onChange={(e) => setAppSlug(e.target.value)} placeholder="Ex : mada-courses" />
            </Field>
          )}
          <Field label="Description">
            <Textarea rows={2} value={appDesc} onChange={(e) => setAppDesc(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAppModalOpen(false)}>Annuler</Button>
            <Button variant="primary" type="submit">Enregistrer</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={fileModalOpen}
        title={editingFile ? 'Modifier le fichier' : 'Ajouter un fichier Google Drive'}
        onClose={() => setFileModalOpen(false)}
        size="md"
      >
        <form className="space-y-3" onSubmit={(e) => void handleSaveFile(e)}>
          {!editingFile && (
            <div className="space-y-2">
              <Field label="Application concernée">
                <Select value={fAppId} onChange={(e) => setFAppId(e.target.value)} required>
                  {appSelectorItems.trackerApps.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                  {appSelectorItems.unsyncedProducts.map((p) => (
                    <option key={p.id} value={`__catalog__:${p.id}`}>
                      {p.name} (Catalogue Studio)
                    </option>
                  ))}
                  {appSelectorItems.unsyncedCfApps.map((a) => (
                    <option key={a.productId} value={`__cf__:${a.productId}`}>
                      {a.name || a.productId} (Cloudflare D1)
                    </option>
                  ))}
                  <option value="__new__">+ Nouvelle application (créer automatiquement)…</option>
                </Select>
              </Field>
              {fAppId === '__new__' && (
                <Field label="Nom de la nouvelle application">
                  <Input
                    value={fNewAppName}
                    onChange={(e) => setFNewAppName(e.target.value)}
                    required
                    placeholder="Ex : BIZNAKA Premium"
                  />
                </Field>
              )}
            </div>
          )}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <Field label="Nom du fichier" className="sm:col-span-2">
              <Input value={fName} onChange={(e) => setFName(e.target.value)} required placeholder="Ex : AppForge Studio Android" />
            </Field>
            <Field label="Version">
              <Input value={fVersion} onChange={(e) => setFVersion(e.target.value)} required placeholder="1.0.0" />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Field label="Type de fichier">
              <Select value={fType} onChange={(e) => setFType(e.target.value as TrackerFileType)}>
                {FILE_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </Select>
            </Field>
            <Field label="Taille (octets, optionnel)">
              <Input type="number" value={fSizeBytes} onChange={(e) => setFSizeBytes(e.target.value)} placeholder="Ex : 6320000" />
            </Field>
          </div>
          <Field label="Lien de partage ou ID Google Drive">
            <Input
              value={fDriveUrl}
              onChange={(e) => setFDriveUrl(e.target.value)}
              required
              placeholder="https://drive.google.com/file/d/.../view?usp=sharing"
            />
          </Field>
          <Field
            label="URL HTTPS directe pour transfert vérifié (optionnel)"
            hint="Laissez vide pour rediriger uniquement vers Google Drive. Si renseignée, le serveur pourra vérifier la fin d’envoi."
          >
            <Input
              value={fStreamUrl}
              onChange={(e) => setFStreamUrl(e.target.value)}
              placeholder="https://cdn.votredomaine.com/app.apk"
            />
          </Field>
          <Field label="Notes de version">
            <Textarea rows={2} value={fNotes} onChange={(e) => setFNotes(e.target.value)} />
          </Field>
          {!editingFile && (
            <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={fAutoLink}
                  onChange={(e) => setFAutoLink(e.target.checked)}
                />
                Générer automatiquement un lien court /d/code
              </label>
              {fAutoLink && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Field label="Code personnalisé (optionnel)">
                    <Input value={fCustomCode} onChange={(e) => setFCustomCode(e.target.value)} placeholder="Ex : mada-v2" />
                  </Field>
                  <Field label="Mode de redirection">
                    <Select value={fRedirectMode} onChange={(e) => setFRedirectMode(e.target.value as TrackerRedirectMode)}>
                      <option value="relay">Page relais (recommandé)</option>
                      <option value="direct302">Redirection directe 302</option>
                    </Select>
                  </Field>
                </div>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setFileModalOpen(false)}>Annuler</Button>
            <Button variant="primary" type="submit">Enregistrer</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={linkModalOpen}
        title={editingLink ? 'Modifier le lien court' : 'Créer un lien court'}
        onClose={() => setLinkModalOpen(false)}
        size="sm"
      >
        <form className="space-y-3" onSubmit={(e) => void handleSaveLink(e)}>
          {!editingLink && (
            <Field label="Fichier associé">
              <Select value={lFileId} onChange={(e) => setLFileId(e.target.value)} required>
                {(data?.files || []).map((f) => (
                  <option key={f.id} value={f.id}>
                    {appById.get(f.appId)?.name || '—'} — {f.name} (v{f.version})
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Code court (/d/code)">
            <Input value={lCode} onChange={(e) => setLCode(e.target.value)} placeholder="Laisser vide pour générer automatiquement" />
          </Field>
          <Field label="Libellé interne">
            <Input value={lLabel} onChange={(e) => setLLabel(e.target.value)} />
          </Field>
          <Field label="Mode de redirection">
            <Select value={lMode} onChange={(e) => setLMode(e.target.value as TrackerRedirectMode)}>
              <option value="relay">Page relais (clic et demande séparés)</option>
              <option value="direct302">Redirection directe 302</option>
            </Select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setLinkModalOpen(false)}>Annuler</Button>
            <Button variant="primary" type="submit">Enregistrer</Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={driveBrowserOpen}
        title="Parcourir Google Drive"
        subtitle="Sélectionnez un fichier pour préremplir le formulaire de téléchargement"
        onClose={() => setDriveBrowserOpen(false)}
        size="lg"
      >
        <div className="mb-3 flex gap-2">
          <Input
            value={driveQuery}
            onChange={(e) => setDriveQuery(e.target.value)}
            placeholder="Filtrer par nom (ex : apk, pdf, zip)…"
          />
          <Button variant="primary" size="sm" disabled={driveBusy} onClick={() => void handleSearchDrive()}>
            Rechercher
          </Button>
        </div>
        {driveBusy ? (
          <p className="py-8 text-center text-xs text-slate-500">Chargement des fichiers Google Drive…</p>
        ) : !driveFiles.length ? (
          <EmptyState title="Aucun fichier trouvé sur Google Drive" />
        ) : (
          <div className="max-h-96 space-y-2 overflow-y-auto">
            {driveFiles.map((df) => (
              <div
                key={df.id}
                className="flex flex-col gap-2 rounded-lg border border-slate-200 p-2.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800"
              >
                <div className="w-full min-w-0 sm:w-auto sm:flex-1 sm:basis-[200px]">
                  <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">{df.name}</div>
                  <div className="text-[11px] text-slate-500">
                    {inferTrackerFileType(df.name, df.mimeType)}
                    {df.sizeBytes ? ` · ${formatBytes(df.sizeBytes)}` : ''}
                    {df.shared ? ' · Partagé' : ' · Privé'}
                  </div>
                </div>
                <Button size="sm" variant="primary" onClick={() => handlePickDriveFile(df)}>
                  Sélectionner
                </Button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(permModal)}
        title={`Permissions Drive — ${permModal?.file.name || ''}`}
        onClose={() => setPermModal(null)}
        size="md"
      >
        {permModal?.loading ? (
          <p className="py-6 text-center text-xs text-slate-500">Lecture des permissions…</p>
        ) : (
          <div className="space-y-3">
            {permModal?.permissions.length ? (
              <ul className="space-y-1.5 text-xs">
                {permModal.permissions.map((p) => (
                  <li
                    key={p.id}
                    className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-800"
                  >
                    <span>
                      {p.type === 'anyone'
                        ? 'Tous les utilisateurs disposant du lien'
                        : p.emailAddress || p.domain || p.type}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">{p.role}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500">Aucune permission listée.</p>
            )}
            {permModal?.file && !permModal.permissions.some((p) => p.type === 'anyone') && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setConfirmMakePublic(permModal.file)}
              >
                <Unlink className="h-3.5 w-3.5" /> Autoriser l’accès par lien (Lecteur)
              </Button>
            )}
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(confirmMakePublic)}
        title="Rendre ce fichier accessible par lien ?"
        message={`Cette action modifiera les permissions Google Drive de « ${confirmMakePublic?.name || ''} » pour que toute personne disposant du lien puisse le télécharger en lecture seule.`}
        confirmLabel="Oui, rendre accessible"
        onCancel={() => setConfirmMakePublic(null)}
        onConfirm={() => void handleExecuteMakePublic()}
      />

      <Modal
        open={uploadModalOpen}
        title="Envoyer un fichier local vers Google Drive"
        subtitle="Le fichier est envoyé directement vers votre Drive (sans stockage sur AppForge) avec préremplissage automatique."
        onClose={() => {
          if (!uploadBusy) setUploadModalOpen(false);
        }}
        size="md"
      >
        {!driveConnected ? (
          <div className="space-y-3 rounded-xl border border-dashed border-slate-300 p-5 text-center dark:border-slate-700">
            <Cloud className="mx-auto h-7 w-7 text-blue-600 dark:text-blue-400" />
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Connectez votre compte Google Drive pour envoyer un fichier directement depuis votre appareil.
            </p>
            <Button variant="primary" size="sm" disabled={driveBusy} onClick={() => void handleConnectDrive()}>
              <Cloud className="h-3.5 w-3.5" />
              {driveBusy ? 'Connexion…' : 'Connecter Google Drive'}
            </Button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => void handleUploadAndRegister(e)}>
            <label className="block cursor-pointer rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 p-4 text-center transition hover:border-blue-400 dark:border-slate-700 dark:bg-slate-800/40 dark:hover:border-blue-500">
              <input
                type="file"
                disabled={uploadBusy}
                accept=".apk,.html,.htm,.zip,.pdf,.doc,.docx,*/*"
                className="sr-only"
                onChange={(e) => handleSelectLocalFile(e.target.files?.[0] || null)}
              />
              <Upload className="mx-auto h-6 w-6 text-blue-600 dark:text-blue-400" />
              {uploadFile ? (
                <div className="mt-1.5">
                  <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {uploadFile.name}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {formatBytes(uploadFile.size)} · Champs préremplis automatiquement
                  </div>
                </div>
              ) : (
                <div className="mt-1.5">
                  <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    Appuyez pour choisir un fichier (APK, ZIP, PDF, HTML, DOC…)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Le nom, la version, le type, l’application et le lien court seront détectés automatiquement
                  </div>
                </div>
              )}
            </label>

            {uploadFile && (
              <>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Field label="Application détectée">
                    <Select value={uAppId} onChange={(e) => setUAppId(e.target.value)} required disabled={uploadBusy}>
                      {appSelectorItems.trackerApps.map((a) => (
                        <option key={a.id} value={a.id}>{a.name}</option>
                      ))}
                      {appSelectorItems.unsyncedProducts.map((p) => (
                        <option key={p.id} value={`__catalog__:${p.id}`}>
                          {p.name} (Catalogue Studio)
                        </option>
                      ))}
                      {appSelectorItems.unsyncedCfApps.map((a) => (
                        <option key={a.productId} value={`__cf__:${a.productId}`}>
                          {a.name || a.productId} (Cloudflare D1)
                        </option>
                      ))}
                      <option value="__new__">+ Nouvelle application (créer automatiquement)…</option>
                    </Select>
                  </Field>
                  <Field label="Type de fichier">
                    <Select value={uType} onChange={(e) => setUType(e.target.value as TrackerFileType)} disabled={uploadBusy}>
                      {FILE_TYPES.map((t) => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                    </Select>
                  </Field>
                </div>
                {uAppId === '__new__' && (
                  <Field label="Nom de la nouvelle application">
                    <Input
                      value={uNewAppName}
                      onChange={(e) => setUNewAppName(e.target.value)}
                      required
                      disabled={uploadBusy}
                      placeholder="Ex : BIZNAKA Premium"
                    />
                  </Field>
                )}

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <Field label="Nom du fichier" className="sm:col-span-2">
                    <Input value={uName} onChange={(e) => setUName(e.target.value)} required disabled={uploadBusy} />
                  </Field>
                  <Field label="Version">
                    <Input value={uVersion} onChange={(e) => setUVersion(e.target.value)} required disabled={uploadBusy} />
                  </Field>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Field label="Code court (/d/code)">
                    <Input value={uCode} onChange={(e) => setUCode(e.target.value)} disabled={uploadBusy} />
                  </Field>
                  <Field label="Mode de redirection">
                    <Select
                      value={uMode}
                      onChange={(e) => setUMode(e.target.value as TrackerRedirectMode)}
                      disabled={uploadBusy}
                    >
                      <option value="relay">Page relais (clic et demande séparés)</option>
                      <option value="direct302">Redirection directe 302</option>
                    </Select>
                  </Field>
                </div>

                <Field label="Notes de version">
                  <Textarea rows={2} value={uNotes} onChange={(e) => setUNotes(e.target.value)} disabled={uploadBusy} />
                </Field>

                <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-800">
                  <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={uUseFolder}
                      disabled={uploadBusy}
                      onChange={(e) => setUUseFolder(e.target.checked)}
                    />
                    Ranger dans le dossier Google Drive « AppForge Download Tracker »
                  </label>
                  <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200">
                    <input
                      type="checkbox"
                      checked={uMakePublic}
                      disabled={uploadBusy}
                      onChange={(e) => setUMakePublic(e.target.checked)}
                    />
                    Rendre immédiatement accessible par lien (Lecteur public sur Google Drive)
                  </label>
                </div>
              </>
            )}

            {uploadBusy && (
              <div className="space-y-1.5 rounded-lg border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-900 dark:bg-blue-950/40">
                <div className="flex justify-between text-xs font-medium text-blue-900 dark:text-blue-200">
                  <span>Envoi vers Google Drive…</span>
                  <span className="font-mono">{uploadProgress} %</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200/70 dark:bg-blue-900">
                  <div
                    className="h-full rounded-full bg-blue-600 transition-all duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
                <div className="text-[11px] text-blue-800/80 dark:text-blue-300">
                  {formatBytes(uploadLoaded)} / {formatBytes(uploadTotal || uploadFile?.size || 0)}
                </div>
              </div>
            )}

            {uploadError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
                {uploadError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" disabled={uploadBusy} onClick={() => setUploadModalOpen(false)}>
                Annuler
              </Button>
              <Button variant="primary" type="submit" disabled={!uploadFile || uploadBusy}>
                <Upload className="h-3.5 w-3.5" />
                {uploadBusy ? 'Envoi en cours…' : 'Envoyer et créer le lien'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Confirmer la suppression"
        message={`Voulez-vous vraiment supprimer « ${deleteTarget?.label || ''} » ?`}
        confirmLabel="Supprimer"
        danger
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
