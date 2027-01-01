import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Download,
  Eye,
  Fingerprint,
  KeyRound,
  Laptop,
  Lock,
  Mail,
  MessageSquare,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
} from 'lucide-react';
import {
  auditV3Compliance,
  buildCsv,
  can,
  CANONICAL_PRODUCT_ID,
  dateFr,
  DEFAULT_LICENSE_CLOUD_BYTES,
  DEFAULT_LICENSE_REQUESTS_DAY,
  DEFAULT_TRIAL_CLOUD_BYTES,
  DEFAULT_TRIAL_REQUESTS_DAY,
  DISPLAY_APP_NAME,
  downloadTextFile,
  formatBytes,
  inactiveClients,
  isLicenseExpiredDate,
  isLicenseExpiring,
  isValidPin4,
  LICENSE_MODE_LABELS,
  LICENSE_MODES,
  LICENSE_PLAN_LABELS,
  LICENSE_PLANS,
  parseFlexibleTimestamp,
  trialDurationLabel,
  validateLicenseEmission,
  validateProductPolicy,
} from '../domain/domain';
import {
  checkWorkerPublic,
  createCfApp,
  createCfLicense,
  deleteCfLicense,
  fetchCfAppPolicy,
  fetchCfApps,
  fetchCfLicenseCloud,
  fetchCfLicenseDetail,
  fetchCfLicenses,
  fetchCfTrials,
  fetchCfUsageAndQuotas,
  isMaskedLicenseCode,
  reactivateCfLicense,
  registerAppInCloudflareAdmin,
  resolveVisibleCfCode,
  revokeCfLicense,
  updateCfAppPolicy,
  updateCfLicense,
  updateCfLicenseCloud,
} from '../lib/cloudflare';
import {
  disableBiometricForVault,
  enableBiometricForVault,
  forgetVault,
  getBiometricCapabilities,
  getVaultMeta,
  saveVaultWithPin,
  unlockVaultWithBiometric,
  unlockVaultWithPin,
  type BiometricCapabilities,
  type VaultMeta,
  type VaultSecretPayload,
} from '../lib/vault';
import type {
  CfApp,
  CfAppPolicy,
  CfCloudEntitlements,
  CfLicense,
  CfSession,
  CfTrial,
  LicenseMode,
  LicensePlan,
  LicenseRecord,
  MemberRecord,
  WorkspaceState,
} from '../types';
import { ProductIcon } from './ProductIcon';
import {
  Button,
  ConfirmModal,
  EmptyState,
  Field,
  FormulaTooltip,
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

const ISSUED_CF_CODES_KEY = 'appforge_issued_cf_codes_v1';

function readIssuedCfCodes(): Record<string, string> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(ISSUED_CF_CODES_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveIssuedCfCodes(entries: Record<string, string>): Record<string, string> {
  const current = readIssuedCfCodes();
  let changed = false;
  const next = { ...current };
  for (const [cfId, code] of Object.entries(entries)) {
    const clean = String(code || '').trim();
    if (!cfId || isMaskedLicenseCode(clean)) continue;
    if (next[cfId] !== clean) {
      next[cfId] = clean;
      changed = true;
    }
  }
  if (!changed) return current;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ISSUED_CF_CODES_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
  return next;
}

function saveIssuedCfCode(cfId: string, code: string): Record<string, string> {
  return saveIssuedCfCodes({ [cfId]: code });
}

function removeIssuedCfCode(cfId: string): Record<string, string> {
  const current = readIssuedCfCodes();
  const next = { ...current };
  delete next[cfId];
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(ISSUED_CF_CODES_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export function LicensesView({
  state,
  member,
  cfSession,
  onCfSessionChange,
  onSaveWorkerUrl,
  onCreateLocalLicense,
  onUpdateLocalLicense,
  onDeleteLocalLicense,
  onAuditLicenseEvent,
  onSyncCfLicensesToLocal,
  onSyncCfAppsToCatalogue,
  onCfAppsChange,
  onPrintLicense,
  onShareLicense,
  onOpenAssistant,
  prefillRequest,
  onClearPrefill,
  notify,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  cfSession: CfSession;
  onCfSessionChange: (next: CfSession) => void;
  onSaveWorkerUrl?: (url: string) => Promise<boolean>;
  onCreateLocalLicense: (d: {
    productId?: string;
    productCodeOverride?: string;
    productNameOverride?: string;
    clientId?: string;
    orderId?: string;
    invoiceId?: string;
    paymentReference?: string;
    cfLicenseId?: string;
    type: LicensePlan;
    licenseMode: LicenseMode;
    maxDevices?: string;
    cloudEnabled: boolean;
    cloudQuotaBytes: string;
    cloudRequestsDay: string;
    workerSynced?: boolean;
    freeDirect?: boolean;
    maskedKey?: string;
    notes?: string;
  }) => Promise<boolean>;
  onUpdateLocalLicense: (
    id: string,
    patch: Partial<Pick<LicenseRecord, 'status' | 'licenseKey' | 'expiresAt' | 'maxDevices' | 'cloudEnabled' | 'cloudQuotaBytes' | 'cloudRequestsDay' | 'revokeReason' | 'notes'>>,
    comment: string
  ) => Promise<boolean>;
  onDeleteLocalLicense?: (id: string) => Promise<boolean>;
  onAuditLicenseEvent?: (action: string, targetLabel: string) => Promise<void>;
  onSyncCfLicensesToLocal?: (cfLicenses: CfLicense[], cfApps: CfApp[]) => Promise<{ imported: number; updated: number; createdProducts: number; createdClients: number }>;
  onSyncCfAppsToCatalogue?: (cfApps: CfApp[]) => Promise<{ created: number; updated: number }>;
  onCfAppsChange?: (apps: CfApp[]) => void;
  onPrintLicense: (lic: LicenseRecord) => void;
  onShareLicense?: (lic: LicenseRecord) => void;
  onOpenAssistant?: (initialPrompt: string) => void;
  prefillRequest?: { productId?: string; clientId?: string; nonce: number } | null;
  onClearPrefill?: () => void;
  notify: (text: string, kind?: 'ok' | 'err' | 'info') => void;
}) {
  const canWrite = can(member.role, 'licences', 'w');
  const [tab, setTab] = useState<'dossiers' | 'cf_licenses' | 'cf_policies' | 'cf_trials' | 'renewals' | 'auth' | 'rules'>('dossiers');
  const [q, setQ] = useState('');
  const [licStatusFilter, setLicStatusFilter] = useState('tous');
  const [licModeFilter, setLicModeFilter] = useState('tous');
  const [licPlanFilter, setLicPlanFilter] = useState('tous');
  const [licCloudFilter, setLicCloudFilter] = useState<'tous' | 'cloud' | 'local' | 'expiring'>('tous');
  const [licSort, setLicSort] = useState<'recent' | 'expiry_asc' | 'devices_desc' | 'client'>('recent');
  const [showLocalFilters, setShowLocalFilters] = useState(false);

  // Public worker probe
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeResult, setProbeResult] = useState<{
    healthOk: boolean;
    healthStatus: number;
    service?: string;
    serverTime?: string;
    configOk: boolean;
    configStatus: number;
    protocol?: string;
    publicKeyPreview?: string;
  } | null>(null);

  // Live Cloudflare D1 data (never fabricated!)
  const [cfApps, setCfApps] = useState<CfApp[]>([]);
  const [cfLicenses, setCfLicenses] = useState<CfLicense[]>([]);
  const [cfTrials, setCfTrials] = useState<CfTrial[]>([]);
  const [cfUsage, setCfUsage] = useState<{ usage: unknown; quotas: unknown } | null>(null);
  const [cfBusy, setCfBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [cfAutoLoaded, setCfAutoLoaded] = useState(false);
  const [cfFilterProduct, setCfFilterProduct] = useState('');
  const [qCf, setQCf] = useState('');
  const [cfStatusFilter, setCfStatusFilter] = useState('tous');
  const [cfModeFilter, setCfModeFilter] = useState('tous');
  const [cfPlanFilter, setCfPlanFilter] = useState('tous');
  const [cfSort, setCfSort] = useState<'recent' | 'product' | 'expiry_asc' | 'activations_desc'>('recent');
  const [showCfFilters, setShowCfFilters] = useState(false);
  const [trialActiveOnly, setTrialActiveOnly] = useState(true);
  const [trialAppFilter, setTrialAppFilter] = useState('');
  const [qTrial, setQTrial] = useState('');
  const tabsAnchorRef = useRef<HTMLDivElement | null>(null);
  const trialSummaryRef = useRef<HTMLDivElement | null>(null);
  const trialDetailRef = useRef<HTMLDivElement | null>(null);

  const scrollToRef = (ref: React.RefObject<HTMLDivElement | null>) => {
    setTimeout(() => {
      ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  // Saved issued CF license codes on this device (for instant viewing & copying)
  const [issuedCfCodes, setIssuedCfCodes] = useState<Record<string, string>>(() => readIssuedCfCodes());
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyCode = async (id: string, value: string, label = 'Code copié') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      notify(`${label} dans le presse-papiers.`, 'ok');
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      notify('Copie automatique refusée : sélectionnez le texte manuellement.', 'info');
    }
  };

  // Modals & Encrypted Vault state
  const [newLocalOpen, setNewLocalOpen] = useState(false);
  const [newCfLicenseOpen, setNewCfLicenseOpen] = useState(false);
  const [issuedCodeModal, setIssuedCodeModal] = useState<{ code: string; customer: string; productId: string; mode: string; plan: string } | null>(null);
  const [cloudQuotaModal, setCloudQuotaModal] = useState<{ cfId: string; label: string; data: CfCloudEntitlements } | null>(null);
  const [revokeModal, setRevokeModal] = useState<{ kind: 'local' | 'cf'; id: string; label: string } | null>(null);
  const [deleteModal, setDeleteModal] = useState<
    | { kind: 'local'; id: string; label: string; status?: string }
    | { kind: 'cf'; id: string; label: string; status?: string; lic?: CfLicense }
    | { kind: 'bulk_local_revoked'; count: number }
    | { kind: 'bulk_cf_revoked'; count: number }
    | null
  >(null);
  const [policyEdit, setPolicyEdit] = useState<CfAppPolicy | null>(null);
  const [newCfAppOpen, setNewCfAppOpen] = useState(false);
  const [localDetail, setLocalDetail] = useState<LicenseRecord | null>(null);
  const [cfDetail, setCfDetail] = useState<CfLicense | null>(null);

  const [vaultMeta, setVaultMeta] = useState<VaultMeta>(() => getVaultMeta(member.uid));
  const [bioCaps, setBioCaps] = useState<BiometricCapabilities>({
    webAuthnSupported: false,
    platformAvailable: false,
    cryptoSupported: false,
    indexedDbSupported: false,
    ready: false,
  });
  const [unlockPin, setUnlockPin] = useState('');
  const [vaultBusy, setVaultBusy] = useState(false);
  const [saveVaultOpen, setSaveVaultOpen] = useState(false);
  const [confirmForgetOpen, setConfirmForgetOpen] = useState(false);

  useEffect(() => {
    setVaultMeta(getVaultMeta(member.uid));
    void getBiometricCapabilities().then(setBioCaps);
  }, [member.uid]);

  const workerConnected =
    (cfSession.mode === 'bearer' && cfSession.bearerToken.trim().length > 0) ||
    (cfSession.mode === 'owner_master' && cfSession.ownerToken.trim().length > 0 && cfSession.installationId.trim().length > 0);

  useEffect(() => {
    if (!prefillRequest || !canWrite) return;
    if (workerConnected) {
      setNewCfLicenseOpen(true);
    } else {
      setNewLocalOpen(true);
    }
  }, [prefillRequest, canWrite, workerConnected]);

  const v3Checks = useMemo(() => auditV3Compliance(state), [state]);

  const runProbe = async () => {
    setProbeBusy(true);
    try {
      const res = await checkWorkerPublic(cfSession.workerUrl);
      setProbeResult(res);
      notify(res.healthOk ? 'Worker Cloudflare joignable.' : `Worker répond HTTP ${res.healthStatus}.`, res.healthOk ? 'ok' : 'err');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur de connexion Worker.', 'err');
    } finally {
      setProbeBusy(false);
    }
  };

  const loadCfApps = async (sessionOverride?: CfSession, quiet = false): Promise<CfApp[]> => {
    const sess = sessionOverride || cfSession;
    setCfBusy(true);
    try {
      const apps = await fetchCfApps(sess);
      setCfApps(apps);
      onCfAppsChange?.(apps);
      if (!quiet) notify(`${apps.length} application(s) lue(s) depuis Cloudflare D1.`, 'ok');
      return apps;
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur Worker.', 'err');
      return [];
    } finally {
      setCfBusy(false);
    }
  };

  const cacheReturnedCfCodes = (lics: CfLicense[]) => {
    const entries: Record<string, string> = {};
    for (const l of lics) {
      if (l.code && !isMaskedLicenseCode(l.code)) {
        entries[l.id] = l.code.trim();
      }
    }
    if (Object.keys(entries).length > 0) {
      setIssuedCfCodes(saveIssuedCfCodes(entries));
    }
  };

  const attachPlainCfCode = async (lic: CfLicense, rawCode: string) => {
    const clean = rawCode.trim();
    if (!clean || isMaskedLicenseCode(clean)) {
      notify('Saisissez le code de licence complet et valide.', 'err');
      return;
    }
    setIssuedCfCodes(saveIssuedCfCode(lic.id, clean));
    const mirrored = state.licenses.find((l) => l.cfLicenseId === lic.id);
    if (mirrored) {
      await onUpdateLocalLicense(mirrored.id, { licenseKey: clean }, 'Code licence complet associé manuellement');
    } else if (canWrite) {
      const matchedProd = state.products.find((p) => p.identifiant.toUpperCase() === (lic.productId || '').toUpperCase());
      const matchedCfApp = cfApps.find((a) => a.productId.toUpperCase() === (lic.productId || '').toUpperCase());
      const normalizedPlan = (['test_day', 'monthly', 'annual', 'lifetime', 'owner'].includes(lic.plan) ? lic.plan : 'annual') as LicensePlan;
      await onCreateLocalLicense({
        productId: matchedProd?.id,
        productCodeOverride: lic.productId || CANONICAL_PRODUCT_ID,
        productNameOverride: matchedCfApp?.name || matchedProd?.name || lic.productId || DISPLAY_APP_NAME,
        paymentReference: lic.paymentReference || (normalizedPlan === 'owner' ? 'OWNER-LIBRE' : ''),
        cfLicenseId: lic.id,
        type: normalizedPlan,
        licenseMode: lic.licenseMode,
        maxDevices: String(Math.min(10, Math.max(1, lic.maxDevices || 1))),
        cloudEnabled: Boolean(lic.cloudEnabled ?? true),
        cloudQuotaBytes: String(lic.cloudMaxBytes || DEFAULT_LICENSE_CLOUD_BYTES),
        cloudRequestsDay: String(lic.cloudRequestsDay || DEFAULT_LICENSE_REQUESTS_DAY),
        workerSynced: true,
        freeDirect: normalizedPlan === 'owner' || normalizedPlan === 'test_day' || !lic.paymentReference,
        maskedKey: clean,
        notes: lic.notes || `Associée depuis Cloudflare D1 (ID ${lic.id})`,
      });
    }
    notify('Code complet enregistré et désormais copiable sur cet appareil et dans les sauvegardes.', 'ok');
  };

  const loadCfLicenses = async (prodFilter?: string, sessionOverride?: CfSession, quiet = false): Promise<CfLicense[]> => {
    const sess = sessionOverride || cfSession;
    setCfBusy(true);
    try {
      const lics = await fetchCfLicenses(sess, prodFilter || undefined);
      setCfLicenses(lics);
      cacheReturnedCfCodes(lics);
      if (!quiet) notify(`${lics.length} licence(s) lue(s) depuis Cloudflare D1.`, 'ok');
      return lics;
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur Worker.', 'err');
      return [];
    } finally {
      setCfBusy(false);
    }
  };

  const syncAllD1 = async (sessionOverride?: CfSession, quiet = false) => {
    const sess = sessionOverride || cfSession;
    setCfBusy(true);
    try {
      const [apps, lics, trials] = await Promise.all([
        fetchCfApps(sess),
        fetchCfLicenses(sess, undefined),
        fetchCfTrials(sess).catch(() => [] as CfTrial[]),
      ]);
      setCfApps(apps);
      onCfAppsChange?.(apps);
      setCfLicenses(lics);
      cacheReturnedCfCodes(lics);
      setCfTrials(trials);
      if (!quiet) {
        notify(
          `Cloudflare D1 synchronisé : ${apps.length} application(s), ${lics.length} licence(s), ${trials.length} essai(s).`,
          'ok'
        );
      }
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur Worker.', 'err');
    } finally {
      setCfBusy(false);
    }
  };

  useEffect(() => {
    if (!workerConnected) {
      setCfAutoLoaded(false);
      return;
    }
    if (!cfAutoLoaded) {
      setCfAutoLoaded(true);
      void syncAllD1(cfSession, true);
    }
  }, [workerConnected, cfAutoLoaded]);

  const loadCfTrialsAndUsage = async () => {
    setCfBusy(true);
    try {
      const [trials, usage] = await Promise.all([
        fetchCfTrials(cfSession),
        fetchCfUsageAndQuotas(cfSession),
      ]);
      setCfTrials(trials);
      setCfUsage(usage);
      notify('Essais 7 jours et quotas chargés depuis Cloudflare D1.', 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur Worker.', 'err');
    } finally {
      setCfBusy(false);
    }
  };

  const applyUnlockedSecret = async (payload: VaultSecretPayload) => {
    const nextSession: CfSession = {
      mode: payload.mode,
      bearerToken: payload.bearerToken,
      ownerToken: payload.ownerToken,
      installationId: payload.installationId,
      workerUrl: payload.workerUrl || cfSession.workerUrl,
    };
    onCfSessionChange(nextSession);
    setUnlockPin('');
    setVaultMeta(getVaultMeta(member.uid));
    setCfAutoLoaded(true);
    await syncAllD1(nextSession, false);
  };

  const handlePinUnlock = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!isValidPin4(unlockPin)) {
      notify('Saisissez votre code PIN à 4 chiffres.', 'err');
      return;
    }
    setVaultBusy(true);
    try {
      const payload = await unlockVaultWithPin(member.uid, unlockPin);
      notify('Coffre déverrouillé par code PIN.', 'ok');
      await applyUnlockedSecret(payload);
    } catch (err) {
      setUnlockPin('');
      setVaultMeta(getVaultMeta(member.uid));
      notify(err instanceof Error ? err.message : 'Impossible de déverrouiller le coffre.', 'err');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleBiometricUnlock = async () => {
    setVaultBusy(true);
    try {
      const payload = await unlockVaultWithBiometric(member.uid);
      notify('Coffre déverrouillé par biométrie.', 'ok');
      await applyUnlockedSecret(payload);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Échec du déverrouillage biométrique.', 'err');
    } finally {
      setVaultBusy(false);
    }
  };

  const handleLockOnly = () => {
    onCfSessionChange({ ...cfSession, mode: vaultMeta.mode || 'bearer', bearerToken: '', ownerToken: '', installationId: '' });
    setCfApps([]);
    setCfLicenses([]);
    setCfTrials([]);
    setCfUsage(null);
    setUnlockPin('');
    notify('Session Cloudflare verrouillée en mémoire. Le jeton reste chiffré sur cet appareil.', 'info');
  };

  const handleForgetToken = async () => {
    setConfirmForgetOpen(false);
    await forgetVault(member.uid);
    setVaultMeta(getVaultMeta(member.uid));
    onCfSessionChange({ ...cfSession, mode: 'bearer', bearerToken: '', ownerToken: '', installationId: '' });
    setCfApps([]);
    setCfLicenses([]);
    setCfTrials([]);
    setCfUsage(null);
    setUnlockPin('');
    notify('Jeton oublié et effacé définitivement de cet appareil.', 'info');
  };

  const handleToggleBiometric = async () => {
    if (!workerConnected || (cfSession.mode !== 'bearer' && cfSession.mode !== 'owner_master')) {
      notify('Déverrouillez d’abord le jeton pour modifier la biométrie.', 'err');
      return;
    }
    setVaultBusy(true);
    try {
      if (vaultMeta.hasBiometric) {
        const nextMeta = await disableBiometricForVault(member.uid);
        setVaultMeta(nextMeta);
        notify('Déverrouillage biométrique retiré.', 'info');
      } else {
        const payload: VaultSecretPayload = {
          mode: cfSession.mode,
          bearerToken: cfSession.bearerToken.trim(),
          ownerToken: cfSession.ownerToken.trim(),
          installationId: cfSession.installationId.trim(),
          workerUrl: cfSession.workerUrl.trim(),
        };
        const nextMeta = await enableBiometricForVault(member.uid, payload, {
          email: member.email,
          name: member.name,
        });
        setVaultMeta(nextMeta);
        notify('Sécurité biométrique activée pour ce jeton.', 'ok');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action biométrique impossible.', 'err');
    } finally {
      setVaultBusy(false);
    }
  };

  const openPolicyEditor = async (productId: string) => {
    setCfBusy(true);
    try {
      const policy = await fetchCfAppPolicy(cfSession, productId);
      setPolicyEdit(policy);
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Impossible de lire la politique produit.', 'err');
    } finally {
      setCfBusy(false);
    }
  };

  const openCloudQuotaModal = async (lic: CfLicense) => {
    setCfBusy(true);
    try {
      const data = await fetchCfLicenseCloud(cfSession, lic.id);
      setCloudQuotaModal({ cfId: lic.id, label: `${lic.productId} · ${lic.customerName}`, data });
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Impossible de lire les quotas Cloud.', 'err');
    } finally {
      setCfBusy(false);
    }
  };

  const clientName = (id: string) => {
    if (!id) return 'Interne / Direct';
    return state.clients.find((c) => c.id === id)?.name || '—';
  };

  const filteredLocal = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = state.licenses.filter((l) => {
      if (licStatusFilter !== 'tous' && l.status !== licStatusFilter) return false;
      if (licModeFilter !== 'tous' && l.licenseMode !== licModeFilter) return false;
      if (licPlanFilter === 'internal') {
        if (!['owner', 'test_day', 'essai 7 jours'].includes(l.type) && !['OWNER-LIBRE', 'TEST-INTERNE', 'GRATUIT-DIRECT'].includes(l.paymentReference || '')) {
          return false;
        }
      } else if (licPlanFilter !== 'tous' && l.type !== licPlanFilter) {
        return false;
      }
      if (licCloudFilter === 'cloud' && !l.cloudEnabled) return false;
      if (licCloudFilter === 'local' && l.cloudEnabled) return false;
      if (licCloudFilter === 'expiring' && !isLicenseExpiring(l.expiresAt, l.status)) return false;
      if (!term) return true;
      return [l.number, l.licenseKey, l.productCode, l.productName, clientName(l.clientId), l.type, l.licenseMode, l.status, l.paymentReference || '']
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
    return [...list].sort((a, b) => {
      if (licSort === 'expiry_asc') return (a.expiresAt || '9999-12-31').localeCompare(b.expiresAt || '9999-12-31');
      if (licSort === 'devices_desc') return (b.maxDevices || 0) - (a.maxDevices || 0);
      if (licSort === 'client') return clientName(a.clientId).localeCompare(clientName(b.clientId), 'fr');
      return b.number.localeCompare(a.number);
    });
  }, [state.licenses, state.clients, q, licStatusFilter, licModeFilter, licPlanFilter, licCloudFilter, licSort]);

  const activeLocalCount = state.licenses.filter((l) => l.status === 'active' && !isLicenseExpiredDate(l.expiresAt, l.status)).length;
  const expiringLicensesList = useMemo(
    () => state.licenses.filter((l) => isLicenseExpiring(l.expiresAt, l.status) || isLicenseExpiredDate(l.expiresAt, l.status)),
    [state.licenses]
  );
  const expiringCount = state.licenses.filter((l) => isLicenseExpiring(l.expiresAt, l.status)).length;
  const inactiveClientsList = useMemo(() => inactiveClients(state, new Date(), 180), [state]);
  const collabCount = state.licenses.filter((l) => l.licenseMode === 'collaborative' && l.status === 'active').length;
  const revokedCount = state.licenses.filter((l) => l.status === 'révoquée').length;
  const internalFreeCount = state.licenses.filter(
    (l) =>
      ['owner', 'test_day', 'essai 7 jours'].includes(l.type) ||
      ['OWNER-LIBRE', 'TEST-INTERNE', 'GRATUIT-DIRECT'].includes(l.paymentReference || '')
  ).length;

  const cfProductOptions = useMemo(() => {
    const set = new Set<string>();
    for (const a of cfApps) if (a.productId) set.add(a.productId.toUpperCase());
    for (const l of cfLicenses) if (l.productId) set.add(l.productId.toUpperCase());
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [cfApps, cfLicenses]);

  const cfPlanOptions = useMemo(() => {
    const base = ['monthly', 'annual', 'lifetime', 'test_day', 'owner', 'trial'];
    for (const l of cfLicenses) {
      const p = String(l.plan || '').trim().toLowerCase();
      if (p && !base.includes(p)) base.push(p);
    }
    return base;
  }, [cfLicenses]);

  const cfRevokedLicenses = useMemo(
    () => cfLicenses.filter((l) => l.status.toLowerCase().includes('revok') || l.status.toLowerCase().includes('révoq')),
    [cfLicenses]
  );

  // Unified 7-day trials view (Cloudflare D1 server trials + local "essai 7 jours" dossiers)
  const mergedTrials = useMemo(() => {
    const now = Date.now();
    const resolveProduct = (pid: string) => {
      const code = pid.trim().toUpperCase();
      return state.products.find((p) => p.identifiant.toUpperCase() === code);
    };
    const resolveAppName = (pid: string) => {
      const code = pid.trim().toUpperCase();
      return (
        cfApps.find((a) => a.productId.toUpperCase() === code)?.name ||
        resolveProduct(code)?.name ||
        code ||
        'Application'
      );
    };
    const isTrialActive = (status: string, expiresAt?: string) => {
      const st = String(status || '').toLowerCase();
      if (st.includes('expir') || st.includes('revok') || st.includes('révoq') || st.includes('end') || st.includes('cancel') || st.includes('suspend')) {
        return false;
      }
      if (expiresAt) {
        const expMs = expiresAt.length === 10 ? new Date(`${expiresAt}T23:59:59Z`).getTime() : parseFlexibleTimestamp(expiresAt);
        if (Number.isFinite(expMs) && expMs < now) return false;
      }
      return true;
    };
    const formatRemaining = (expiresAt?: string, active = true) => {
      if (!active) return 'Terminé / expiré';
      if (!expiresAt) return 'Actif (7 j)';
      const expMs = expiresAt.length === 10 ? new Date(`${expiresAt}T23:59:59Z`).getTime() : parseFlexibleTimestamp(expiresAt);
      if (!Number.isFinite(expMs)) return 'Actif (7 j)';
      const diffHours = Math.max(0, Math.round((expMs - now) / (1000 * 60 * 60)));
      const days = Math.floor(diffHours / 24);
      const hours = diffHours % 24;
      if (days > 0) return `${days} j ${hours} h`;
      return `${hours} h`;
    };

    const items: Array<{
      key: string;
      source: 'Cloudflare D1' | 'Local';
      productId: string;
      appName: string;
      productIcon?: string;
      productCategory?: string;
      holderOrDevice: string;
      durationLabel: string;
      startedAt: string;
      expiresAt: string;
      active: boolean;
      status: string;
      remainingLabel: string;
      count: number;
    }> = [];

    cfTrials.forEach((tr, idx) => {
      const pid = String(tr.productId || '').toUpperCase();
      const prod = resolveProduct(pid);
      const startedAt = String(tr.startedAt || '');
      const expiresAt = String(tr.expiresAt || '');
      const status = String(tr.status || 'active');
      const active = isTrialActive(status, expiresAt);
      const count = typeof tr.trialCount === 'number' && tr.trialCount > 1 ? Math.round(tr.trialCount) : 1;
      items.push({
        key: `cf-tr-${pid}-${tr.installationHash || idx}`,
        source: 'Cloudflare D1',
        productId: pid || '—',
        appName: resolveAppName(pid),
        productIcon: prod?.icon,
        productCategory: prod?.category,
        holderOrDevice: tr.deviceName || (tr.installationHash ? `Appareil ${tr.installationHash.slice(0, 12)}` : 'Installation D1'),
        durationLabel: trialDurationLabel(tr),
        startedAt,
        expiresAt,
        active,
        status: active ? 'actif' : status || 'expiré',
        remainingLabel: formatRemaining(expiresAt, active),
        count,
      });
    });

    state.licenses
      .filter((l) => l.type === 'essai 7 jours')
      .forEach((l) => {
        const pid = (l.productCode || l.productId || '').toUpperCase();
        const prod = resolveProduct(pid);
        const active = l.status === 'active' && isTrialActive(l.status, l.expiresAt);
        items.push({
          key: `local-tr-${l.id}`,
          source: 'Local',
          productId: pid || '—',
          appName: l.productName || resolveAppName(pid),
          productIcon: prod?.icon,
          productCategory: prod?.category,
          holderOrDevice: `${l.number} · ${clientName(l.clientId)}`,
          durationLabel: 'Essai 7 jours',
          startedAt: l.issuedAt || '',
          expiresAt: l.expiresAt || '',
          active,
          status: active ? 'actif' : l.status,
          remainingLabel: formatRemaining(l.expiresAt, active),
          count: 1,
        });
      });

    return items.sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return (b.startedAt || '').localeCompare(a.startedAt || '');
    });
  }, [cfTrials, cfApps, state.licenses, state.products, state.clients]);

  const totalTrialsCount = useMemo(() => mergedTrials.reduce((s, t) => s + t.count, 0), [mergedTrials]);
  const activeTrialsCount = useMemo(
    () => mergedTrials.filter((t) => t.active).reduce((s, t) => s + t.count, 0),
    [mergedTrials]
  );

  const trialAppSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        productId: string;
        appName: string;
        productIcon?: string;
        productCategory?: string;
        sources: Set<string>;
        activeCount: number;
        expiredCount: number;
        totalCount: number;
        latestStart: string;
        nearestExpiry: string;
        latestExpiry: string;
      }
    >();
    for (const tr of mergedTrials) {
      const cur = map.get(tr.productId) || {
        productId: tr.productId,
        appName: tr.appName,
        productIcon: tr.productIcon,
        productCategory: tr.productCategory,
        sources: new Set<string>(),
        activeCount: 0,
        expiredCount: 0,
        totalCount: 0,
        latestStart: '',
        nearestExpiry: '',
        latestExpiry: '',
      };
      cur.sources.add(tr.source);
      cur.totalCount += tr.count;
      if (tr.active) {
        cur.activeCount += tr.count;
        if (tr.expiresAt && (!cur.nearestExpiry || tr.expiresAt < cur.nearestExpiry)) {
          cur.nearestExpiry = tr.expiresAt;
        }
      } else {
        cur.expiredCount += tr.count;
      }
      if (tr.startedAt && (!cur.latestStart || tr.startedAt > cur.latestStart)) cur.latestStart = tr.startedAt;
      if (tr.expiresAt && (!cur.latestExpiry || tr.expiresAt > cur.latestExpiry)) cur.latestExpiry = tr.expiresAt;
      map.set(tr.productId, cur);
    }
    const all = Array.from(map.values()).map((r) => ({
      ...r,
      displayExpiry: r.nearestExpiry || r.latestExpiry,
    }));
    const filtered = trialActiveOnly ? all.filter((r) => r.activeCount > 0) : all;
    return filtered.sort((a, b) => b.activeCount - a.activeCount || b.totalCount - a.totalCount || a.appName.localeCompare(b.appName, 'fr'));
  }, [mergedTrials, trialActiveOnly]);

  const filteredTrials = useMemo(() => {
    const term = qTrial.trim().toLowerCase();
    return mergedTrials.filter((tr) => {
      if (trialActiveOnly && !tr.active) return false;
      if (trialAppFilter && tr.productId !== trialAppFilter) return false;
      if (!term) return true;
      return [tr.productId, tr.appName, tr.holderOrDevice, tr.source, tr.status].join(' ').toLowerCase().includes(term);
    });
  }, [mergedTrials, trialActiveOnly, trialAppFilter, qTrial]);

  const filteredCfLicenses = useMemo(() => {
    const term = qCf.trim().toLowerCase();
    const list = cfLicenses.filter((l) => {
      if (cfFilterProduct && l.productId.toUpperCase() !== cfFilterProduct.toUpperCase()) return false;
      if (cfStatusFilter !== 'tous' && l.status.toLowerCase() !== cfStatusFilter.toLowerCase()) return false;
      if (cfModeFilter !== 'tous' && l.licenseMode !== cfModeFilter) return false;
      if (cfPlanFilter !== 'tous' && String(l.plan || '').toLowerCase() !== cfPlanFilter.toLowerCase()) return false;
      if (!term) return true;
      const savedCode = resolveVisibleCfCode(l, issuedCfCodes, state.licenses) || '';
      return [
        l.id,
        l.productId,
        l.codePrefix || '',
        savedCode,
        l.customerName,
        l.customerEmail || '',
        l.customerPhone || '',
        l.paymentReference || '',
        l.plan,
        l.licenseMode,
        l.status,
        l.notes || '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
    return [...list].sort((a, b) => {
      if (cfSort === 'product') return a.productId.localeCompare(b.productId);
      if (cfSort === 'expiry_asc') return (a.expiresAt || '9999-12-31').localeCompare(b.expiresAt || '9999-12-31');
      if (cfSort === 'activations_desc') return (b.activations ?? 0) - (a.activations ?? 0);
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    });
  }, [cfLicenses, qCf, cfFilterProduct, cfStatusFilter, cfModeFilter, cfPlanFilter, cfSort, issuedCfCodes, state.licenses]);

  const localFilterCount =
    (licStatusFilter !== 'tous' ? 1 : 0) +
    (licModeFilter !== 'tous' ? 1 : 0) +
    (licPlanFilter !== 'tous' ? 1 : 0) +
    (licCloudFilter !== 'tous' ? 1 : 0) +
    (licSort !== 'recent' ? 1 : 0);

  const cfFilterCount =
    (cfFilterProduct ? 1 : 0) +
    (cfStatusFilter !== 'tous' ? 1 : 0) +
    (cfModeFilter !== 'tous' ? 1 : 0) +
    (cfPlanFilter !== 'tous' ? 1 : 0) +
    (cfSort !== 'recent' ? 1 : 0);

  const handleBulkSyncCfToLocal = async () => {
    if (!onSyncCfLicensesToLocal || cfLicenses.length === 0) return;
    setSyncBusy(true);
    try {
      const target = filteredCfLicenses.length > 0 ? filteredCfLicenses : cfLicenses;
      const res = await onSyncCfLicensesToLocal(target, cfApps);
      notify(
        `Sync D1 → Local : ${res.imported} importée(s), ${res.updated} mise(s) à jour (${res.createdProducts} app(s), ${res.createdClients} client(s) créés).`,
        'ok'
      );
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur synchronisation D1 → Local.', 'err');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSyncAppsCatalogue = async () => {
    if (!onSyncCfAppsToCatalogue || cfApps.length === 0) return;
    setSyncBusy(true);
    try {
      const res = await onSyncCfAppsToCatalogue(cfApps);
      notify(`Catalogue synchronisé depuis D1 : ${res.created} créé(s), ${res.updated} mis à jour.`, 'ok');
    } catch (e) {
      notify(e instanceof Error ? e.message : 'Erreur sync catalogue.', 'err');
    } finally {
      setSyncBusy(false);
    }
  };

  const exportCsv = () => {
    const csv = buildCsv(
      ['Numéro', 'Référence', 'Product ID', 'Client', 'Formule', 'Mode V3', 'Statut', 'Appareils max', 'Cloud', 'Quota octets', 'Req/jour', 'Expiration', 'Réf. paiement', 'Sync CF'],
      filteredLocal.map((l) => [
        l.number, l.licenseKey, l.productCode, clientName(l.clientId),
        LICENSE_PLAN_LABELS[l.type] || l.type, LICENSE_MODE_LABELS[l.licenseMode],
        l.status, l.maxDevices, l.cloudEnabled ? 'Oui' : 'Non',
        l.cloudQuotaBytes, l.cloudRequestsDay, l.expiresAt || 'À vie',
        l.paymentReference || '', l.workerSynced ? 'Oui' : 'Non',
      ])
    );
    downloadTextFile('appforge-licences.csv', csv, 'text/csv;charset=utf-8');
  };

  const jumpLocalFiltered = (opts: { status?: string; mode?: string; plan?: string; cloud?: 'tous' | 'cloud' | 'local' | 'expiring' }) => {
    setLicStatusFilter(opts.status ?? 'tous');
    setLicModeFilter(opts.mode ?? 'tous');
    setLicPlanFilter(opts.plan ?? 'tous');
    setLicCloudFilter(opts.cloud ?? 'tous');
    setTab('dossiers');
    scrollToRef(tabsAnchorRef);
  };

  return (
    <div className="space-y-4">
      {/* Compact License Dashboard Header (Worker auth isolated in its own tab!) */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Tableau de bord Licences
            </h2>
            <StatusLabel label={workerConnected ? 'Worker connecté' : 'Non connecté'} />
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            Cliquez sur une carte KPI pour filtrer instantanément les dossiers ou ouvrir Cloudflare D1.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={tab === 'auth' ? 'primary' : 'secondary'}
            className="shrink-0 whitespace-nowrap"
            onClick={() => setTab('auth')}
          >
            <Lock className="h-3.5 w-3.5" />
            {workerConnected ? 'Worker & Coffre PIN' : 'Connecter Worker'}
          </Button>
          {canWrite && (
            <Button
              size="sm"
              variant="secondary"
              className="shrink-0 whitespace-nowrap"
              onClick={() => setNewLocalOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" /> Licence directe
            </Button>
          )}
          {canWrite && workerConnected && (
            <Button
              size="sm"
              variant="primary"
              className="shrink-0 whitespace-nowrap"
              onClick={() => setNewCfLicenseOpen(true)}
            >
              <KeyRound className="h-3.5 w-3.5" /> Émettre sur D1
            </Button>
          )}
        </div>
      </div>

      {/* Compact Enriched Clickable KPI Grid with Formula Tooltips */}
      <div className="grid grid-cols-2 gap-2 sm:gap-2.5 md:grid-cols-4">
        <KpiCard
          label="Actives (local)"
          value={activeLocalCount}
          sub={`Sur ${state.licenses.length} dossier(s)`}
          tone="ok"
          formula="Nombre de licences locales au statut « active »."
          clickHint="Filtrer →"
          onClick={() => jumpLocalFiltered({ status: 'active' })}
        />
        <KpiCard
          label="Cloudflare D1"
          value={workerConnected ? cfLicenses.length : '—'}
          sub={workerConnected ? `${cfLicenses.filter((l) => l.status.toLowerCase() === 'active').length} active(s)` : 'Connecter Worker'}
          formula="Licences enregistrées en base serveur Cloudflare D1."
          clickHint={workerConnected ? 'Voir D1 →' : 'Connexion →'}
          onClick={() => {
            if (!workerConnected) {
              setTab('auth');
            } else {
              setCfFilterProduct('');
              setCfStatusFilter('tous');
              setCfModeFilter('tous');
              setCfPlanFilter('tous');
              setTab('cf_licenses');
            }
            scrollToRef(tabsAnchorRef);
          }}
        />
        <KpiCard
          label="Collaboratives"
          value={collabCount}
          sub="Workspace partagé"
          formula="Licences actives en mode collaborative (multi-utilisateurs + Cloud)."
          clickHint="Filtrer →"
          onClick={() => jumpLocalFiltered({ mode: 'collaborative', status: 'active' })}
        />
        <KpiCard
          label="Expirant ≤ 30 j"
          value={expiringCount}
          sub={`${expiringLicensesList.length} à suivre`}
          tone={expiringCount > 0 ? 'warn' : 'neutral'}
          formula="Licences actives dont dateExpiration − aujourd’hui ≤ 30 jours."
          clickHint="Suivi →"
          onClick={() => {
            setTab('renewals');
            scrollToRef(tabsAnchorRef);
          }}
        />
        <KpiCard
          label="Owner / Tests / Gratuit"
          value={internalFreeCount}
          sub="Sans paiement requis"
          formula="OWNER MASTER + Test interne 1j + attributions gratuites (famille/interne)."
          clickHint="Filtrer →"
          onClick={() => jumpLocalFiltered({ plan: 'internal' })}
        />
        <KpiCard
          label="Révoquées"
          value={revokedCount}
          sub="Nettoyage possible"
          tone={revokedCount > 0 ? 'bad' : 'neutral'}
          formula="Licences révoquées (supprimables définitivement avec trace d’audit)."
          clickHint="Filtrer →"
          onClick={() => jumpLocalFiltered({ status: 'révoquée' })}
        />
        <KpiCard
          label="Apps D1"
          value={workerConnected ? cfApps.length : '—'}
          sub="Politiques Cloud"
          formula="Applications déclarées sur Cloudflare Admin D1 et leurs plafonds utilisateurs/appareils."
          clickHint={workerConnected ? 'Politiques →' : 'Connexion →'}
          onClick={() => {
            setTab(workerConnected ? 'cf_policies' : 'auth');
            scrollToRef(tabsAnchorRef);
          }}
        />
        <KpiCard
          label="Essais 7 j actifs"
          value={activeTrialsCount}
          sub={`${trialAppSummaries.length} app(s) suivie(s)`}
          tone={activeTrialsCount > 0 ? 'ok' : 'neutral'}
          formula="Essai 7 j = 168 h depuis startedAt serveur Worker (ou expirant > maintenant)."
          clickHint="Tableau →"
          onClick={() => {
            setTab('cf_trials');
            scrollToRef(tabsAnchorRef);
          }}
        />
      </div>

      <div ref={tabsAnchorRef} className="scroll-mt-16 flex flex-wrap items-center justify-between gap-3">
        <TabBar
          active={tab}
          onChange={setTab}
          tabs={[
            { id: 'dossiers', label: 'Licences locales', count: state.licenses.length },
            { id: 'cf_licenses', label: 'Cloudflare D1', count: cfLicenses.length },
            { id: 'cf_policies', label: 'Politiques Apps', count: cfApps.length },
            { id: 'cf_trials', label: 'Essais 7 j', count: activeTrialsCount },
            { id: 'renewals', label: 'Renouvellements', count: expiringLicensesList.length + inactiveClientsList.length },
            { id: 'auth', label: 'Connexion Worker' },
            { id: 'rules', label: 'Politique V3' },
          ]}
        />
        <div className="flex flex-wrap gap-2">
          {tab === 'dossiers' && (
            <>
              <Button size="sm" variant="secondary" onClick={exportCsv}><Download className="h-3.5 w-3.5" /> CSV</Button>
              {canWrite && revokedCount > 0 && onDeleteLocalLicense && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => setDeleteModal({ kind: 'bulk_local_revoked', count: revokedCount })}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Purger révoquées ({revokedCount})
                </Button>
              )}
              {canWrite && (
                <Button size="sm" variant="primary" onClick={() => setNewLocalOpen(true)}>
                  <Plus className="h-3.5 w-3.5" /> Nouvelle licence
                </Button>
              )}
            </>
          )}
          {tab === 'cf_licenses' && canWrite && workerConnected && (
            <>
              {onSyncCfLicensesToLocal && cfLicenses.length > 0 && (
                <Button size="sm" variant="secondary" disabled={syncBusy} onClick={() => void handleBulkSyncCfToLocal()}>
                  <Download className="h-3.5 w-3.5" /> {syncBusy ? 'Import…' : 'Tout importer D1 → Local'}
                </Button>
              )}
              {cfRevokedLicenses.length > 0 && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => setDeleteModal({ kind: 'bulk_cf_revoked', count: cfRevokedLicenses.length })}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Purger révoquées D1 ({cfRevokedLicenses.length})
                </Button>
              )}
              <Button size="sm" variant="primary" onClick={() => setNewCfLicenseOpen(true)}>
                <KeyRound className="h-3.5 w-3.5" /> Émettre sur D1
              </Button>
            </>
          )}
          {tab === 'cf_policies' && canWrite && workerConnected && (
            <Button size="sm" variant="primary" onClick={() => setNewCfAppOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> App Cloudflare
            </Button>
          )}
        </div>
      </div>

      {/* SEPARATE TAB: Worker Cloudflare V3 Connection & PIN/Biometric Vault */}
      {tab === 'auth' && (
        <SectionCard
          title="Authentification Worker Cloudflare V3 & Coffre PIN"
          subtitle={cfSession.workerUrl}
          action={
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={runProbe} disabled={probeBusy}>
                <RefreshCw className={`h-3.5 w-3.5 ${probeBusy ? 'animate-spin' : ''}`} /> Tester connexion publique
              </Button>
              {workerConnected && vaultMeta.hasVault && (
                <Button size="sm" variant="secondary" onClick={handleLockOnly}>
                  <Lock className="h-3.5 w-3.5" /> Verrouiller
                </Button>
              )}
              {vaultMeta.hasVault && (
                <Button size="sm" variant="ghost" onClick={() => setConfirmForgetOpen(true)}>
                  <Trash2 className="h-3.5 w-3.5 text-rose-600" /> Oublier le jeton
                </Button>
              )}
              {workerConnected && !vaultMeta.hasVault && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    onCfSessionChange({ ...cfSession, mode: 'bearer', bearerToken: '', ownerToken: '', installationId: '' });
                    setCfApps([]); setCfLicenses([]); setCfTrials([]); setCfUsage(null);
                    notify('Jeton Cloudflare effacé de la mémoire.', 'info');
                  }}
                >
                  Déconnecter Worker
                </Button>
              )}
            </div>
          }
        >
          {probeResult && (
            <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
              <StatusLabel label={probeResult.healthOk ? 'Worker joignable' : 'Erreur Worker'} />
              <span> · Health HTTP {probeResult.healthStatus}</span>
              {probeResult.protocol && <span> · Protocole {probeResult.protocol}</span>}
              {probeResult.serverTime && <span> · Heure serveur : {probeResult.serverTime}</span>}
            </div>
          )}

          {canWrite && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-12">
                <Field label="URL du Worker Cloudflare V3" className="md:col-span-9">
                  <Input
                    type="url"
                    value={cfSession.workerUrl}
                    placeholder="https://appforge-license-api...workers.dev"
                    onChange={(e) => onCfSessionChange({ ...cfSession, workerUrl: e.target.value })}
                  />
                </Field>
                {onSaveWorkerUrl && (
                  <div className="md:col-span-3">
                    <Button
                      size="md"
                      variant="secondary"
                      className="w-full"
                      disabled={!cfSession.workerUrl.trim()}
                      onClick={() => void onSaveWorkerUrl(cfSession.workerUrl)}
                    >
                      Enregistrer l’URL
                    </Button>
                  </div>
                )}
              </div>

              {vaultMeta.hasVault && !workerConnected ? (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/60 dark:bg-blue-950/30">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      <div>
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          Jeton enregistré chiffré ({vaultMeta.mode === 'owner_master' ? 'OWNER MASTER' : 'ADMIN_API_TOKEN'})
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400">
                          Déverrouillez avec votre code PIN à 4 chiffres{vaultMeta.hasBiometric ? ' ou par biométrie' : ''}.
                          {vaultMeta.failedAttempts > 0 && (
                            <span className="ml-1 font-medium text-amber-700 dark:text-amber-400">
                              ({vaultMeta.maxAttempts - vaultMeta.failedAttempts} essai(s) restant(s))
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <form onSubmit={(e) => void handlePinUnlock(e)} className="mt-3 flex flex-wrap items-center gap-2">
                    <Input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      pattern="\d{4}"
                      autoComplete="one-time-code"
                      placeholder="PIN (4 chiffres)"
                      value={unlockPin}
                      onChange={(e) => setUnlockPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="w-36 text-center font-mono tracking-[0.35em]"
                    />
                    <Button type="submit" size="md" variant="primary" disabled={vaultBusy || unlockPin.length !== 4}>
                      <Unlock className="h-3.5 w-3.5" /> Déverrouiller (PIN)
                    </Button>
                    {vaultMeta.hasBiometric && (
                      <Button type="button" size="md" variant="secondary" disabled={vaultBusy} onClick={() => void handleBiometricUnlock()}>
                        <Fingerprint className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> Biométrie
                      </Button>
                    )}
                  </form>
                  {vaultMeta.hasBiometric && !bioCaps.ready && bioCaps.reason && (
                    <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">
                      {bioCaps.reason}
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 items-end gap-3 md:grid-cols-12">
                    <Field label="Mode d’authentification" className="md:col-span-3">
                      <Select
                        value={cfSession.mode}
                        onChange={(e) => onCfSessionChange({ ...cfSession, mode: e.target.value as CfSession['mode'] })}
                      >
                        <option value="bearer">Bearer (ADMIN_API_TOKEN)</option>
                        <option value="owner_master">OWNER MASTER</option>
                        <option value="none">Public uniquement</option>
                      </Select>
                    </Field>
                    {cfSession.mode === 'bearer' && (
                      <Field label="Jeton ADMIN_API_TOKEN" className="md:col-span-6">
                        <Input
                          type="password"
                          autoComplete="off"
                          placeholder="Coller le jeton admin Cloudflare"
                          value={cfSession.bearerToken}
                          onChange={(e) => onCfSessionChange({ ...cfSession, bearerToken: e.target.value })}
                        />
                      </Field>
                    )}
                    {cfSession.mode === 'owner_master' && (
                      <>
                        <Field label="Clé OWNER MASTER" className="md:col-span-3">
                          <Input
                            type="password"
                            autoComplete="off"
                            placeholder="X-AppForge-Owner-Token"
                            value={cfSession.ownerToken}
                            onChange={(e) => onCfSessionChange({ ...cfSession, ownerToken: e.target.value })}
                          />
                        </Field>
                        <Field label="ID d’installation (poste)" className="md:col-span-3">
                          <Input
                            autoComplete="off"
                            placeholder="ID du poste activé"
                            value={cfSession.installationId}
                            onChange={(e) => onCfSessionChange({ ...cfSession, installationId: e.target.value })}
                          />
                        </Field>
                      </>
                    )}
                    <div className={cfSession.mode === 'none' ? 'md:col-span-3 md:col-start-10' : 'md:col-span-3'}>
                      <Button
                        size="md"
                        variant="primary"
                        className="w-full"
                        disabled={!workerConnected || cfBusy}
                        onClick={() => void syncAllD1()}
                      >
                        <Cloud className="h-4 w-4" /> Synchroniser D1
                      </Button>
                    </div>
                  </div>

                  {cfSession.mode === 'owner_master' && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                      <strong>Précision V3 :</strong> l’ID d’installation est l’identifiant unique de la machine sur laquelle la licence{' '}
                      <code className="font-mono">OWNER MASTER</code> a été activée (différent de <code className="font-mono">{CANONICAL_PRODUCT_ID}</code>).
                    </p>
                  )}

                  {workerConnected && cfSession.mode !== 'none' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/40">
                      <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                        <ShieldCheck className={`h-4 w-4 ${vaultMeta.hasVault ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
                        {vaultMeta.hasVault ? (
                          <span>
                            Jeton enregistré chiffré (PIN 4 chiffres actif{vaultMeta.hasBiometric ? ' + biométrie activée' : ''}).
                          </span>
                        ) : (
                          <span>Enregistrez ce jeton localement (chiffré AES-GCM par PIN 4 chiffres + biométrie).</span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setSaveVaultOpen(true)}>
                          <Lock className="h-3.5 w-3.5" /> {vaultMeta.hasVault ? 'Changer le PIN' : 'Enregistrer (PIN 4 chiffres)'}
                        </Button>
                        {vaultMeta.hasVault && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={vaultBusy || (!vaultMeta.hasBiometric && !bioCaps.ready)}
                            title={!bioCaps.ready && !vaultMeta.hasBiometric ? bioCaps.reason : undefined}
                            onClick={() => void handleToggleBiometric()}
                          >
                            <Fingerprint className="h-3.5 w-3.5" />
                            {vaultMeta.hasBiometric ? 'Retirer biométrie' : 'Activer biométrie'}
                          </Button>
                        )}
                      </div>
                    </div>
                  )}
                  {!bioCaps.ready && bioCaps.reason && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Note biométrie : {bioCaps.reason}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
          <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
            Le jeton n’est jamais stocké en clair : chiffrement WebCrypto (PBKDF2 + AES-GCM 256) protégé par PIN 4 chiffres (effacement après 5 échecs) et optionnellement biométrie plateforme.
          </p>
        </SectionCard>
      )}

      {/* TAB 1: Commercial tracking dossiers (Local Storage) */}
      {tab === 'dossiers' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex w-full items-center gap-2 sm:w-auto sm:flex-1 sm:max-w-md">
                <SearchBar value={q} onChange={setQ} placeholder="Produit, client, mode, réf. paiement…" className="min-w-0 flex-1" />
                <Button
                  size="sm"
                  variant={showLocalFilters || localFilterCount > 0 ? 'primary' : 'secondary'}
                  className="shrink-0 whitespace-nowrap sm:hidden"
                  onClick={() => setShowLocalFilters((v) => !v)}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Filtres{localFilterCount > 0 ? ` (${localFilterCount})` : ''}
                </Button>
              </div>
              <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300 sm:text-right">{filteredLocal.length} licence(s)</div>
            </div>
            <div className={`${showLocalFilters ? 'mt-2 grid' : 'hidden'} grid-cols-2 gap-2 sm:mt-2 sm:flex sm:flex-wrap sm:items-center`}>
              <Select aria-label="Statut licence" className="h-8 text-xs sm:w-auto" value={licStatusFilter} onChange={(e) => setLicStatusFilter(e.target.value)}>
                <option value="tous">Tous statuts</option>
                <option value="active">Active</option>
                <option value="suspendue">Suspendue</option>
                <option value="révoquée">Révoquée</option>
                <option value="expirée">Expirée</option>
              </Select>
              <Select aria-label="Mode V3" className="h-8 text-xs sm:w-auto" value={licModeFilter} onChange={(e) => setLicModeFilter(e.target.value)}>
                <option value="tous">Tous modes V3</option>
                {LICENSE_MODES.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </Select>
              <Select aria-label="Formule licence" className="h-8 text-xs sm:w-auto" value={licPlanFilter} onChange={(e) => setLicPlanFilter(e.target.value)}>
                <option value="tous">Toutes formules</option>
                <option value="internal">Interne / Gratuit / Owner</option>
                {LICENSE_PLANS.map((p) => (
                  <option key={p.value} value={p.value}>{p.label}</option>
                ))}
              </Select>
              <Select aria-label="Filtre Cloud / échéance" className="h-8 text-xs sm:w-auto" value={licCloudFilter} onChange={(e) => setLicCloudFilter(e.target.value as typeof licCloudFilter)}>
                <option value="tous">Cloud / expiration : tous</option>
                <option value="cloud">Cloud activé</option>
                <option value="local">Local uniquement</option>
                <option value="expiring">Expire sous 30 jours</option>
              </Select>
              <Select aria-label="Tri licences" className="h-8 text-xs sm:w-auto" value={licSort} onChange={(e) => setLicSort(e.target.value as typeof licSort)}>
                <option value="recent">Tri : Plus récents</option>
                <option value="expiry_asc">Tri : Expiration proche</option>
                <option value="devices_desc">Tri : Appareils max</option>
                <option value="client">Tri : Client A→Z</option>
              </Select>
            </div>
          </div>
          {filteredLocal.length ? (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Dossier / Code licence</th>
                    <th className="px-4 py-2.5 font-medium">Application</th>
                    <th className="px-4 py-2.5 font-medium">Client</th>
                    <th className="px-4 py-2.5 font-medium">
                      <span className="inline-flex items-center gap-1">
                        Formule et Mode V3
                        <FormulaTooltip
                          title="Formules de licences"
                          formula="Essai 7j = 168 h · Test interne = 1 j · Mensuelle = 30 j · Annuelle = 365 j · À vie / OWNER MASTER = sans expiration"
                          note="OWNER MASTER débloque le mode admin multi-appareils sans preuve de paiement."
                          align="left"
                        />
                      </span>
                    </th>
                    <th className="px-4 py-2.5 font-medium">Cloud</th>
                    <th className="px-4 py-2.5 font-medium">Expiration</th>
                    <th className="px-4 py-2.5 font-medium">Statut</th>
                    <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredLocal.map((l) => {
                    const savedFull = l.cfLicenseId
                      ? resolveVisibleCfCode({ id: l.cfLicenseId, productId: l.productCode }, issuedCfCodes, state.licenses)
                      : undefined;
                    const displayCode =
                      (!isMaskedLicenseCode(l.licenseKey) ? l.licenseKey : undefined) ||
                      savedFull ||
                      l.licenseKey ||
                      l.number;
                    return (
                      <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5">
                          <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{l.number}</div>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <span className="max-w-[180px] truncate select-all font-mono text-[11px] text-slate-600 dark:text-slate-300" title={displayCode}>
                              {displayCode}
                            </span>
                            <button
                              type="button"
                              onClick={() => void copyCode(`local-${l.id}`, displayCode, 'Code licence copié')}
                              className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-200 text-slate-500 transition hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-400"
                              title="Copier le code de licence"
                              aria-label="Copier le code de licence"
                            >
                              {copiedId === `local-${l.id}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium">{l.productName}</div>
                          <div className="font-mono text-xs text-slate-500">{l.productCode}</div>
                        </td>
                        <td className="px-4 py-2.5 text-xs">{clientName(l.clientId)}</td>
                        <td className="px-4 py-2.5 text-xs">
                          <div>{LICENSE_PLAN_LABELS[l.type] || l.type}</div>
                          <div className="text-slate-500">{LICENSE_MODE_LABELS[l.licenseMode]} · {l.maxDevices} app.</div>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                          {l.cloudEnabled ? `${formatBytes(l.cloudQuotaBytes)} · ${l.cloudRequestsDay}/j` : 'Désactivé'}
                        </td>
                        <td className="px-4 py-2.5 text-xs font-mono tabular-nums">{l.expiresAt ? dateFr(l.expiresAt) : 'À vie'}</td>
                        <td className="px-4 py-2.5">
                          <StatusLabel label={l.status} />
                          <div className="text-[11px] text-slate-400">{l.workerSynced ? 'Cloudflare D1' : 'Suivi local'}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex justify-end gap-1">
                            <Button size="sm" variant="ghost" onClick={() => setLocalDetail(l)}>Détail</Button>
                            {onShareLicense && (
                              <Button size="sm" variant="ghost" onClick={() => onShareLicense(l)} title="Partager WhatsApp / Messenger / Texte">
                                <Share2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                            <Button size="sm" variant="ghost" onClick={() => onPrintLicense(l)} title="Certificat">
                              <Printer className="h-3.5 w-3.5" />
                            </Button>
                            {canWrite && onDeleteLocalLicense && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setDeleteModal({
                                    kind: 'local',
                                    id: l.id,
                                    label: `${l.number} (${l.productName})`,
                                    status: l.status,
                                  })
                                }
                                title="Supprimer définitivement (avec mention dans l’historique)"
                                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                {l.status === 'révoquée' && <span className="ml-1 hidden xl:inline">Supprimer</span>}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              title="Aucun dossier licence"
              description="Créez un dossier commercial ou une licence directe (owner, test interne, famille ou client) sans passer par un devis."
            />
          )}
        </div>
      )}

      {/* TAB 2: Live Cloudflare D1 Licenses */}
      {tab === 'cf_licenses' && (
        !workerConnected ? (
          <EmptyState
            title="Connexion Cloudflare requise"
            description="Saisissez votre jeton administrateur ou votre preuve OWNER MASTER ci-dessus (en mémoire uniquement) pour lire, éditer et importer les vraies licences D1 de toutes vos applications."
          />
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex w-full items-center gap-2 sm:w-auto sm:flex-1 sm:max-w-md">
                  <SearchBar
                    value={qCf}
                    onChange={setQCf}
                    placeholder="Rechercher ID, client, e-mail, réf., Product ID…"
                    className="min-w-0 flex-1"
                  />
                  <Button
                    size="sm"
                    variant={showCfFilters || cfFilterCount > 0 ? 'primary' : 'secondary'}
                    className="shrink-0 whitespace-nowrap sm:hidden"
                    onClick={() => setShowCfFilters((v) => !v)}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Filtres{cfFilterCount > 0 ? ` (${cfFilterCount})` : ''}
                  </Button>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {filteredCfLicenses.length} / {cfLicenses.length} licence(s)
                  </span>
                  <Button size="sm" variant="secondary" className="shrink-0 whitespace-nowrap" onClick={() => void syncAllD1()} disabled={cfBusy}>
                    <RefreshCw className={`h-3.5 w-3.5 ${cfBusy ? 'animate-spin' : ''}`} /> Actualiser D1
                  </Button>
                </div>
              </div>

              <div className={`${showCfFilters ? 'mt-2 grid' : 'hidden'} grid-cols-2 gap-2 sm:mt-2 sm:flex sm:flex-wrap sm:items-center`}>
                <Select
                  aria-label="Application D1"
                  className="h-8 text-xs sm:w-auto"
                  value={cfFilterProduct}
                  onChange={(e) => setCfFilterProduct(e.target.value)}
                >
                  <option value="">Toutes applications ({cfProductOptions.length})</option>
                  {cfProductOptions.map((pid) => {
                    const matchedApp = cfApps.find((a) => a.productId.toUpperCase() === pid);
                    return (
                      <option key={pid} value={pid}>
                        {pid}{matchedApp?.name && matchedApp.name !== pid ? ` — ${matchedApp.name}` : ''}
                      </option>
                    );
                  })}
                </Select>
                <Select aria-label="Statut D1" className="h-8 text-xs sm:w-auto" value={cfStatusFilter} onChange={(e) => setCfStatusFilter(e.target.value)}>
                  <option value="tous">Tous statuts</option>
                  <option value="active">Active</option>
                  <option value="revoked">Révoquée (revoked)</option>
                  <option value="suspended">Suspendue</option>
                  <option value="expired">Expirée</option>
                </Select>
                <Select aria-label="Formule D1" className="h-8 text-xs sm:w-auto" value={cfPlanFilter} onChange={(e) => setCfPlanFilter(e.target.value)}>
                  <option value="tous">Toutes formules</option>
                  {cfPlanOptions.map((pl) => (
                    <option key={pl} value={pl}>{LICENSE_PLAN_LABELS[pl] || pl}</option>
                  ))}
                </Select>
                <Select aria-label="Mode V3 D1" className="h-8 text-xs sm:w-auto" value={cfModeFilter} onChange={(e) => setCfModeFilter(e.target.value)}>
                  <option value="tous">Tous modes V3</option>
                  {LICENSE_MODES.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </Select>
                <Select aria-label="Tri D1" className="h-8 text-xs sm:w-auto" value={cfSort} onChange={(e) => setCfSort(e.target.value as typeof cfSort)}>
                  <option value="recent">Tri : Plus récentes</option>
                  <option value="product">Tri : Product ID</option>
                  <option value="expiry_asc">Tri : Expiration proche</option>
                  <option value="activations_desc">Tri : Activations</option>
                </Select>
              </div>
            </div>

            {filteredCfLicenses.some((lic) => !resolveVisibleCfCode(lic, issuedCfCodes, state.licenses)) && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Par sécurité, Cloudflare D1 ne stocke que l’empreinte SHA-256 et le préfixe des licences déjà émises. Les codes créés sur cet appareil ou importés via sauvegarde JSON s’affichent en vert ; pour une ancienne licence, ouvrez <strong>Détail</strong> pour y associer le code clair si vous l’avez conservé.
                </span>
              </div>
            )}

            {filteredCfLicenses.length ? (
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full min-w-[980px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Product ID / Code licence</th>
                      <th className="px-4 py-2.5 font-medium">Client</th>
                      <th className="px-4 py-2.5 font-medium">Formule & Mode</th>
                      <th className="px-4 py-2.5 font-medium">Activations</th>
                      <th className="px-4 py-2.5 font-medium">Réf. paiement</th>
                      <th className="px-4 py-2.5 font-medium">Expiration</th>
                      <th className="px-4 py-2.5 font-medium">Statut</th>
                      <th className="px-4 py-2.5 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredCfLicenses.map((lic) => {
                      const alreadyLocal = state.licenses.some((l) => l.cfLicenseId === lic.id);
                      const savedCode = resolveVisibleCfCode(lic, issuedCfCodes, state.licenses);
                      const copyTarget = savedCode || lic.codePrefix || lic.id;
                      const displayLabel = savedCode || (lic.codePrefix ? `${lic.codePrefix}…` : lic.id.slice(0, 12));
                      return (
                        <tr key={lic.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5">
                            <div className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">{lic.productId || '—'}</div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <span
                                className={`max-w-[180px] truncate select-all font-mono text-[11px] ${savedCode ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}`}
                                title={savedCode ? savedCode : `Préfixe / ID D1 (code brut haché sur Cloudflare) : ${copyTarget}`}
                              >
                                {displayLabel}
                              </span>
                              <button
                                type="button"
                                onClick={() => void copyCode(`cf-${lic.id}`, copyTarget, savedCode ? 'Code complet copié' : 'Préfixe / ID D1 copié')}
                                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-slate-200 text-slate-500 transition hover:border-blue-400 hover:text-blue-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-blue-500 dark:hover:text-blue-400"
                                title={savedCode ? 'Copier le code complet' : 'Copier le préfixe / ID D1'}
                                aria-label={savedCode ? 'Copier le code complet' : 'Copier le préfixe D1'}
                              >
                                {copiedId === `cf-${lic.id}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                              </button>
                              {!savedCode && (
                                <button
                                  type="button"
                                  onClick={() => setCfDetail(lic)}
                                  className="inline-flex items-center rounded border border-amber-300/80 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 transition hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-300"
                                  title="Code complet non stocké par D1 : cliquez pour consulter ou associer le code clair"
                                >
                                  Haché · Associer
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-xs">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{lic.customerName}</div>
                            <div className="text-slate-500">{lic.customerEmail || lic.customerPhone || '—'}</div>
                          </td>
                          <td className="px-4 py-2.5 text-xs">
                            <div>{LICENSE_PLAN_LABELS[lic.plan] || lic.plan}</div>
                            <div className="text-slate-500">{LICENSE_MODE_LABELS[lic.licenseMode] || lic.licenseMode}</div>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs tabular-nums">{lic.activations ?? 0} / {lic.maxDevices}</td>
                          <td className="px-4 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-300">{lic.paymentReference || '—'}</td>
                          <td className="px-4 py-2.5 font-mono text-xs">{lic.expiresAt ? dateFr(lic.expiresAt) : 'À vie'}</td>
                          <td className="px-4 py-2.5">
                            <StatusLabel label={lic.status} />
                            {alreadyLocal && <div className="mt-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">Synchronisée local</div>}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex justify-end gap-1">
                              <Button size="sm" variant="secondary" onClick={() => setCfDetail(lic)}>
                                <Eye className="h-3.5 w-3.5" /> Détail
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => openCloudQuotaModal(lic)}>Quotas</Button>
                              {lic.status === 'active' && canWrite && (
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => setRevokeModal({ kind: 'cf', id: lic.id, label: `${lic.productId} · ${lic.customerName}` })}
                                >
                                  Révoquer
                                </Button>
                              )}
                              {canWrite && (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() =>
                                    setDeleteModal({
                                      kind: 'cf',
                                      id: lic.id,
                                      label: `${lic.productId} · ${lic.customerName}`,
                                      status: lic.status,
                                      lic,
                                    })
                                  }
                                  title="Supprimer définitivement sur Cloudflare D1 (avec mention dans l’historique)"
                                  className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  {(lic.status.toLowerCase().includes('revok') || lic.status.toLowerCase().includes('révoq')) && (
                                    <span className="ml-1 hidden xl:inline">Supprimer</span>
                                  )}
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title={cfLicenses.length === 0 ? 'Aucune licence retournée' : 'Aucune licence pour ce filtre'}
                description={cfLicenses.length === 0 ? 'Cliquez sur Actualiser D1 pour interroger Cloudflare D1 (toutes applications).' : 'Élargissez vos critères de recherche ou de produit.'}
              />
            )}
          </div>
        )
      )}

      {/* TAB 3: Product Cloud & Collaboration Policies */}
      {tab === 'cf_policies' && (
        !workerConnected ? (
          <EmptyState title="Connexion Cloudflare requise" description="Connectez-vous au Worker pour lire et modifier les politiques Cloud & collaboration par Product ID." />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" onClick={() => void loadCfApps()} disabled={cfBusy}>
                <RefreshCw className={`h-3.5 w-3.5 ${cfBusy ? 'animate-spin' : ''}`} /> Charger les applications D1
              </Button>
              {canWrite && onSyncCfAppsToCatalogue && cfApps.length > 0 && (
                <Button size="sm" variant="secondary" onClick={() => void handleSyncAppsCatalogue()} disabled={syncBusy}>
                  <Download className="h-3.5 w-3.5" /> {syncBusy ? 'Sync…' : 'Synchroniser Apps D1 → Catalogue'}
                </Button>
              )}
            </div>
            {cfApps.length ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {cfApps.map((app) => (
                  <SectionCard
                    key={app.productId}
                    title={app.name || app.productId}
                    subtitle={`Product ID : ${app.productId} · Statut : ${app.status || 'active'}`}
                    action={
                      <Button size="sm" variant="secondary" onClick={() => openPolicyEditor(app.productId)}>
                        Politique Cloud & util.
                      </Button>
                    }
                  >
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {app.description || 'Cliquez sur « Politique Cloud & util. » pour lire et modifier la politique D1 exacte.'}
                    </p>
                  </SectionCard>
                ))}
              </div>
            ) : (
              <EmptyState title="Aucune application chargée" description="Actualisez la liste pour charger les Product IDs actifs dans Cloudflare D1." />
            )}
          </div>
        )
      )}

      {/* TAB 4: Trials (168h / 7 days) per Application & Usage */}
      {tab === 'cf_trials' && (
        <div className="space-y-3 sm:space-y-4">
          {/* KPI strip essais 7j et téléchargements (cliquables + formules) */}
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            <KpiCard
              label="Essais 7j actifs"
              value={activeTrialsCount}
              sub="En cours"
              tone="ok"
              formula="Essais dont expiresAt > maintenant (durée serveur Worker : 168 h)."
              clickHint="Actifs →"
              onClick={() => {
                setTrialActiveOnly(true);
                setTrialAppFilter('');
                scrollToRef(trialSummaryRef);
              }}
            />
            <KpiCard
              label="Total essais / télécharg."
              value={totalTrialsCount}
              sub={`${Math.max(0, totalTrialsCount - activeTrialsCount)} expiré(s)`}
              formula="Total = Σ Essais 7j (actifs + expirés) remontés par D1 et licences essai locales."
              clickHint="Voir tout →"
              onClick={() => {
                setTrialActiveOnly(false);
                setTrialAppFilter('');
                scrollToRef(trialSummaryRef);
              }}
            />
            <KpiCard
              label="Apps suivies"
              value={trialAppSummaries.length}
              sub="Avec essai 7j"
              formula="Nombre d’applications distinctes ayant au moins un téléchargement / essai."
              clickHint="Réinitialiser →"
              onClick={() => {
                setTrialAppFilter('');
                setQTrial('');
                scrollToRef(trialSummaryRef);
              }}
            />
            <KpiCard
              label="Source"
              value={workerConnected ? 'D1 + Local' : 'Local'}
              sub={workerConnected ? `${cfTrials.length} ligne(s) D1` : 'Connecter D1'}
              formula="Fusion temps réel Cloudflare Worker D1 (/admin/trials) + dossiers locaux."
              clickHint={workerConnected ? 'Actualiser →' : 'Connecter →'}
              onClick={() => {
                if (workerConnected) void loadCfTrialsAndUsage();
                else setTab('auth');
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-xs sm:p-3 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <SearchBar value={qTrial} onChange={setQTrial} placeholder="Rechercher app, Product ID, poste…" className="w-full sm:w-56" />
              <Select aria-label="Application essai" className="h-9 flex-1 text-xs sm:h-8 sm:w-auto sm:flex-none" value={trialAppFilter} onChange={(e) => setTrialAppFilter(e.target.value)}>
                <option value="">Toutes applications</option>
                {Array.from(new Set(mergedTrials.map((t) => t.productId))).sort().map((pid) => (
                  <option key={pid} value={pid}>{pid}</option>
                ))}
              </Select>
              <label className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs text-slate-700 sm:h-8 dark:border-slate-700 dark:text-slate-300">
                <input type="checkbox" checked={trialActiveOnly} onChange={(e) => setTrialActiveOnly(e.target.checked)} />
                <span>Actifs uniquement</span>
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {workerConnected ? (
                <Button size="sm" variant="secondary" onClick={loadCfTrialsAndUsage} disabled={cfBusy}>
                  <RefreshCw className={`h-3.5 w-3.5 ${cfBusy ? 'animate-spin' : ''}`} /> Actualiser essais D1 et quotas
                </Button>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => setTab('auth')}>
                  <Lock className="h-3.5 w-3.5" /> Connecter Worker D1
                </Button>
              )}
            </div>
          </div>

          {/* Tableau récapitulatif : Essais 7j par application */}
          <div ref={trialSummaryRef} className="scroll-mt-16">
            <SectionCard
              title={`Essais 7 jours par application (${trialAppSummaries.length})`}
              subtitle={trialActiveOnly ? 'Nombre d’essais actifs, total et dates début / expiration' : 'Tous les essais (actifs et expirés) regroupés par application'}
            >
              {trialAppSummaries.length > 0 ? (
                <>
                  {/* Ultra-compact mobile rows: ~6-7 apps visible per screen */}
                  <div className="divide-y divide-slate-200/80 md:hidden dark:divide-slate-800">
                    {trialAppSummaries.map((row) => {
                      const selected = trialAppFilter === row.productId;
                      const hasDates = Boolean(row.latestStart || row.displayExpiry);
                      return (
                        <button
                          key={row.productId}
                          type="button"
                          onClick={() => {
                            const next = selected ? '' : row.productId;
                            setTrialAppFilter(next);
                            if (next) scrollToRef(trialDetailRef);
                          }}
                          className={`flex w-full items-center gap-2.5 px-1.5 py-2 text-left transition-colors ${
                            selected
                              ? 'rounded-lg bg-blue-50/80 dark:bg-blue-950/40'
                              : 'hover:bg-slate-50 active:bg-slate-100 dark:hover:bg-slate-800/40 dark:active:bg-slate-800/70'
                          }`}
                        >
                          <ProductIcon icon={row.productIcon} category={row.productCategory} name={row.appName} productId={row.productId} size="sm" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[13px] font-semibold text-slate-900 dark:text-slate-100">
                                {row.appName}
                              </span>
                              <span className="shrink-0 whitespace-nowrap font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {row.activeCount} actif{row.activeCount > 1 ? 's' : ''}
                                <span className="font-normal text-slate-400"> / {row.totalCount}</span>
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px]">
                              <span className="min-w-0 truncate font-mono text-slate-500">
                                {hasDates ? (
                                  <>
                                    {dateFr(row.latestStart)} → <span className="text-amber-700 dark:text-amber-400">{dateFr(row.displayExpiry)}</span>
                                  </>
                                ) : (
                                  <span className="text-slate-400">Date non fournie par D1</span>
                                )}
                              </span>
                              <span className="shrink-0 font-medium text-blue-600 dark:text-blue-400">
                                {selected ? 'Filtre actif' : 'Détail →'}
                              </span>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[700px] text-left text-sm">
                      <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-3 py-2 font-medium">Application / Product ID</th>
                          <th className="px-3 py-2 font-medium">Source</th>
                          <th className="px-3 py-2 text-right font-medium">Essais actifs</th>
                          <th className="px-3 py-2 text-right font-medium">Total téléchargements</th>
                          <th className="px-3 py-2 font-medium">Début le plus récent</th>
                          <th className="px-3 py-2 font-medium">Prochaine expiration</th>
                          <th className="px-3 py-2 text-right font-medium">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {trialAppSummaries.map((row) => {
                          const selected = trialAppFilter === row.productId;
                          return (
                            <tr
                              key={row.productId}
                              onClick={() => {
                                const next = selected ? '' : row.productId;
                                setTrialAppFilter(next);
                                if (next) scrollToRef(trialDetailRef);
                              }}
                              className={`cursor-pointer transition-colors ${
                                selected ? 'bg-blue-50/60 dark:bg-blue-950/30' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                              }`}
                            >
                              <td className="px-3 py-2.5">
                                <div className="flex items-center gap-2.5">
                                  <ProductIcon icon={row.productIcon} category={row.productCategory} name={row.appName} productId={row.productId} size="sm" />
                                  <div>
                                    <div className="font-semibold text-slate-900 dark:text-slate-100">{row.appName}</div>
                                    <div className="font-mono text-xs text-slate-500">{row.productId}</div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                                {Array.from(row.sources).join(' + ')}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                                {row.activeCount}
                              </td>
                              <td className="px-3 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                                {row.totalCount}
                              </td>
                              <td className="px-3 py-2.5 font-mono text-xs tabular-nums">
                                {row.latestStart ? dateFr(row.latestStart) : <span className="text-slate-400">Non fourni</span>}
                              </td>
                              <td className="px-3 py-2.5 font-mono text-xs tabular-nums font-medium text-amber-700 dark:text-amber-400">
                                {row.displayExpiry ? dateFr(row.displayExpiry) : <span className="font-normal text-slate-400">Non fourni</span>}
                              </td>
                              <td className="px-3 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                                <Button
                                  size="sm"
                                  variant={selected ? 'primary' : 'ghost'}
                                  onClick={() => {
                                    const next = selected ? '' : row.productId;
                                    setTrialAppFilter(next);
                                    if (next) scrollToRef(trialDetailRef);
                                  }}
                                >
                                  {selected ? 'Tout afficher' : 'Voir détail'}
                                </Button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {workerConnected
                    ? 'Aucun essai 7 jours actif trouvé pour ce filtre.'
                    : 'Connectez le Worker Cloudflare pour charger les essais 7 j serveur (168 h) ou créez un dossier local essai 7 j.'}
                </p>
              )}
            </SectionCard>
          </div>

          {/* Tableau détaillé des essais 7j */}
          <div ref={trialDetailRef} className="scroll-mt-16">
            <SectionCard
              key={`trial-detail-${Boolean(trialAppFilter)}`}
              title="Détail des téléchargements et essais 7 jours"
              subtitle="Dates de début, expiration exacte et temps restant par installation"
              summary={`${filteredTrials.length} ligne(s)`}
              collapsible
              defaultOpen={Boolean(trialAppFilter)}
              action={
                trialAppFilter ? (
                  <Button size="sm" variant="secondary" onClick={() => setTrialAppFilter('')}>
                    Filtre : {trialAppFilter} × Tout voir
                  </Button>
                ) : undefined
              }
            >
              {filteredTrials.length > 0 ? (
                <>
                  {/* Compact mobile rows */}
                  <div className="divide-y divide-slate-200/80 md:hidden dark:divide-slate-800">
                    {filteredTrials.map((tr) => {
                      const hasDates = Boolean(tr.startedAt || tr.expiresAt);
                      return (
                        <div key={tr.key} className="py-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <ProductIcon icon={tr.productIcon} category={tr.productCategory} name={tr.appName} productId={tr.productId} size="sm" />
                              <div className="min-w-0">
                                <div className="truncate text-[13px] font-semibold text-slate-900 dark:text-slate-100">{tr.appName}</div>
                                <div className="truncate text-[11px] text-slate-500">{tr.holderOrDevice}</div>
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <StatusLabel label={tr.status} />
                              <div className="font-mono text-[10px] tabular-nums text-emerald-700 dark:text-emerald-400">{tr.remainingLabel}</div>
                            </div>
                          </div>
                          <div className="mt-1 flex items-center justify-between gap-2 pl-9 text-[11px]">
                            <span className="min-w-0 truncate font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              {hasDates ? (
                                <>
                                  {dateFr(tr.startedAt)} → <span className="text-amber-700 dark:text-amber-400">{dateFr(tr.expiresAt)}</span>
                                </>
                              ) : (
                                <span className="text-slate-400">Dates non transmises par D1</span>
                              )}
                            </span>
                            <span className="shrink-0 text-[10px] text-slate-400">{tr.source}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full min-w-[760px] text-left text-sm">
                      <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <tr>
                          <th className="px-3 py-2 font-medium">Application / Product ID</th>
                          <th className="px-3 py-2 font-medium">Poste / Installation</th>
                          <th className="px-3 py-2 font-medium">Durée</th>
                          <th className="px-3 py-2 font-medium">Date début</th>
                          <th className="px-3 py-2 font-medium">Date expiration</th>
                          <th className="px-3 py-2 font-medium">Temps restant</th>
                          <th className="px-3 py-2 font-medium">Statut et Source</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredTrials.map((tr) => (
                          <tr key={tr.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="px-3 py-2.5">
                              <div className="flex items-center gap-2.5">
                                <ProductIcon icon={tr.productIcon} category={tr.productCategory} name={tr.appName} productId={tr.productId} size="sm" />
                                <div>
                                  <div className="font-semibold text-slate-900 dark:text-slate-100">{tr.appName}</div>
                                  <div className="font-mono text-xs text-slate-500">{tr.productId}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-xs text-slate-700 dark:text-slate-300">
                              {tr.holderOrDevice}
                              {tr.count > 1 && <span className="ml-1.5 font-mono text-slate-500">({tr.count})</span>}
                            </td>
                            <td className="px-3 py-2.5 text-xs font-medium">{tr.durationLabel}</td>
                            <td className="px-3 py-2.5 font-mono text-xs tabular-nums">
                              {tr.startedAt ? dateFr(tr.startedAt) : <span className="text-slate-400">Non fourni</span>}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs tabular-nums font-medium">
                              {tr.expiresAt ? dateFr(tr.expiresAt) : <span className="font-normal text-slate-400">Non fourni</span>}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-400">
                              {tr.remainingLabel}
                            </td>
                            <td className="px-3 py-2.5">
                              <StatusLabel label={tr.status} />
                              <div className="mt-0.5 text-[10px] text-slate-500">{tr.source}</div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <EmptyState
                  title="Aucun essai 7 jours affiché"
                  description={trialActiveOnly ? 'Décochez « Actifs uniquement » pour consulter les essais expirés ou cliquez sur Actualiser essais D1.' : 'Aucun essai enregistré sur le Worker ou en local.'}
                />
              )}
            </SectionCard>
          </div>

          {cfTrials.length > 0 && cfTrials.some((t) => !t.startedAt || !t.expiresAt) && (
            <details className="rounded-xl border border-amber-200/80 bg-amber-50/50 p-3 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
              <summary className="cursor-pointer font-semibold text-amber-800 dark:text-amber-300">
                Diagnostic Worker D1 : certaines dates ne sont pas renvoyées par /admin/trials
              </summary>
              <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                Champs détectés sur le premier enregistrement reçu du Worker Cloudflare :
              </p>
              <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-white p-2.5 font-mono text-[11px] text-slate-800 dark:bg-slate-900 dark:text-slate-200">
                {JSON.stringify(cfTrials[0], null, 2)}
              </pre>
            </details>
          )}

          {cfUsage && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <SectionCard title="Usage journalier (brut D1)" summary="JSON D1" collapsible>
                <pre className="max-h-56 overflow-auto rounded-lg bg-slate-50 p-2.5 font-mono text-[11px] dark:bg-slate-800/60">
                  {JSON.stringify(cfUsage.usage, null, 2)}
                </pre>
              </SectionCard>
              <SectionCard title="Quotas configurés (brut D1)" summary="JSON D1" collapsible>
                <pre className="max-h-56 overflow-auto rounded-lg bg-slate-50 p-2.5 font-mono text-[11px] dark:bg-slate-800/60">
                  {JSON.stringify(cfUsage.quotas, null, 2)}
                </pre>
              </SectionCard>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: Renewals & Inactive Clients */}
      {tab === 'renewals' && (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <SectionCard
            title={`Licences à renouveler ou expirées (${expiringLicensesList.length})`}
            subtitle="Échéances dépassées ou dans les 30 prochains jours"
          >
            {expiringLicensesList.length === 0 ? (
              <p className="text-xs text-slate-500">Aucune licence à renouveler dans les 30 prochains jours.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {expiringLicensesList.map((l) => {
                  const cl = state.clients.find((c) => c.id === l.clientId);
                  const cleanPhone = (cl?.phone || '').replace(/[^\d]/g, '');
                  const expired = isLicenseExpiredDate(l.expiresAt, l.status);
                  return (
                    <li key={l.id} className="flex flex-col gap-2 py-2.5 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                      <div className="w-full min-w-0 sm:w-auto sm:flex-1 sm:basis-[200px]">
                        <div className="break-words font-semibold text-slate-900 dark:text-slate-100">
                          {l.productName} · <span className="font-mono">{l.number}</span>
                        </div>
                        <div className={expired ? 'text-rose-700 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'}>
                          {cl?.name || 'Client'} · {expired ? `Expirée le ${dateFr(l.expiresAt)}` : `Expire le ${dateFr(l.expiresAt)}`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {cleanPhone && (
                          <a
                            href={`https://wa.me/${cleanPhone}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            <MessageSquare className="h-3 w-3" /> WhatsApp
                          </a>
                        )}
                        {cl?.email && (
                          <a
                            href={`mailto:${cl.email}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            <Mail className="h-3 w-3" /> E-mail
                          </a>
                        )}
                        {onOpenAssistant && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              onOpenAssistant(
                                `Rédige un message court et courtois (WhatsApp et e-mail) pour proposer le renouvellement de la licence ${l.productName} (${l.number}, formule ${LICENSE_PLAN_LABELS[l.type] || l.type}) du client ${cl?.name || ''}, ${expired ? `expirée le ${dateFr(l.expiresAt)}` : `qui expire le ${dateFr(l.expiresAt)}`}.`
                              )
                            }
                          >
                            <Sparkles className="h-3 w-3 text-blue-600 dark:text-blue-400" /> Relance IA
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>

          <SectionCard
            title="Clients inactifs depuis 180+ jours"
            subtitle="Clients actifs sans commande, facture ni ticket récent"
            summary={`${inactiveClientsList.length} client(s)`}
            collapsible
          >
            {inactiveClientsList.length === 0 ? (
              <p className="text-xs text-slate-500">Aucun client inactif détecté.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {inactiveClientsList.map((row) => {
                  const cleanPhone = (row.client.phone || '').replace(/[^\d]/g, '');
                  return (
                    <li key={row.client.id} className="flex flex-col gap-2 py-2.5 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                      <div className="w-full min-w-0 sm:w-auto sm:flex-1 sm:basis-[200px]">
                        <div className="break-words font-semibold text-slate-900 dark:text-slate-100">{row.client.name}</div>
                        <div className="text-slate-500">
                          Dernière activité : <span className="font-mono">{dateFr(row.last)}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {cleanPhone && (
                          <a
                            href={`https://wa.me/${cleanPhone}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                          >
                            <MessageSquare className="h-3 w-3" /> WhatsApp
                          </a>
                        )}
                        {onOpenAssistant && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              onOpenAssistant(
                                `Rédige un court message de reprise de contact chaleureux pour le client ${row.client.name} (dernière activité le ${dateFr(row.last)}), afin de prendre de ses nouvelles et proposer une mise à jour ou une nouvelle application.`
                              )
                            }
                          >
                            <Sparkles className="h-3 w-3 text-blue-600 dark:text-blue-400" /> Relance IA
                          </Button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </SectionCard>
        </div>
      )}

      {/* TAB 6: Live V3 Rules Verification & Complete A-to-Z Policy */}
      {tab === 'rules' && (
        <div className="space-y-4">
          <SectionCard
            title="Vérification en direct des règles AppForge V3"
            subtitle="Contrôle automatique sur vos produits, licences, paiements confirmés et quotas Cloud"
            summary={`${v3Checks.filter((c) => c.ok).length}/${v3Checks.length} OK`}
            collapsible
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {v3Checks.map((chk) => (
                <div
                  key={chk.id}
                  className={`flex items-start gap-2.5 rounded-lg border p-3 text-xs ${
                    chk.ok
                      ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : 'border-rose-200 bg-rose-50/70 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
                  }`}
                >
                  {chk.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  )}
                  <div>
                    <div className="font-semibold">{chk.label}</div>
                    <div className="mt-0.5 opacity-90">{chk.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title="Politique et Règles de licence AppForge V3 (de A à Z)"
            subtitle="Référentiel complet : architecture Cloudflare D1, formules, modes V3, garde-fou paiement, sécurité des codes et contrat Worker"
            summary="A → Z · Contrat JSON"
            collapsible
          >
            <div className="space-y-5 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    A — D : Architecture, RBAC, Catégories et Durées
                  </div>
                  <ul className="space-y-2">
                    <li>
                      <strong>A · Architecture Worker D1 :</strong> le Worker Cloudflare (<code className="font-mono">/v1/config</code>, signature ECDSA P-256) est l’unique autorité d’activation. Après activation en ligne, la grâce hors ligne locale est plafonnée à <strong>72 heures</strong> avant resynchronisation obligatoire.
                    </li>
                    <li>
                      <strong>B · Bilan et Droits RBAC :</strong> seuls les rôles <strong>Administrateur</strong> et <strong>Direction</strong> peuvent émettre, suspendre, révoquer, supprimer une licence ou confirmer un paiement.
                    </li>
                    <li>
                      <strong>C · Catégories (Dossier local contre Licence D1) :</strong> un <em>Dossier local</em> sert uniquement au suivi administratif interne (non activable sur poste client via <code className="font-mono">/v1/activate</code>) ; une <em>Licence Cloudflare D1</em> crée l’enregistrement cryptographique actif dans D1.
                    </li>
                    <li>
                      <strong>D · Durées officielles :</strong> <code className="font-mono">essai 7 jours</code> (168 h auto), <code className="font-mono">test_day</code> (24 h), <code className="font-mono">monthly</code> (30 j), <code className="font-mono">annual</code> (365 j), <code className="font-mono">lifetime</code> (permanente) et <code className="font-mono">owner</code> (permanente maître).
                    </li>
                  </ul>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    E — G : Essais 7j, Modes V3 et Garde-fou Paiement
                  </div>
                  <ul className="space-y-2">
                    <li>
                      <strong>E · Essai automatique 7 jours (168 h) :</strong> déclenché par l’application cliente via <code className="font-mono">POST /v1/trial</code> lorsque l’app est déclarée dans <code className="font-mono">/admin/apps</code>. Le décompte utilise <code className="font-mono">startedAt</code> et <code className="font-mono">expiresAt</code> serveur et ne doit pas être saisi comme licence commerciale manuelle.
                    </li>
                    <li>
                      <strong>F · Formules contre Modes d’accès V3 :</strong> le plan (<code className="font-mono">monthly</code>, <code className="font-mono">annual</code>, <code className="font-mono">lifetime</code>, <code className="font-mono">test_day</code>, <code className="font-mono">owner</code>) est séparé du mode (<code className="font-mono">individual</code>, <code className="font-mono">collaborative</code>, <code className="font-mono">owner_master</code>). Règle stricte : <code className="font-mono">owner</code> impose toujours <code className="font-mono">owner_master</code> (et réciproquement), tandis que <code className="font-mono">collaborative</code> exige Cloud, Workspace, Collaboration et <code className="font-mono">maxUsers ≥ 2</code> sur l’app cible.
                    </li>
                    <li>
                      <strong>G · Garde-fou Paiement confirmé (Règle D1 critique) :</strong> toute licence commerciale client (<code className="font-mono">monthly</code>, <code className="font-mono">annual</code>, <code className="font-mono">lifetime</code>) exige obligatoirement <strong>Application + Client / Titulaire + Référence valide + Paiement confirmé</strong> (<code className="font-mono">paymentConfirmed: true</code>). Un paiement <em>en attente</em> ou <em>rejeté</em> bloque l’émission.
                    </li>
                    <li>
                      <strong>G bis · Exemptions autorisées :</strong> seuls <code className="font-mono">owner</code> (<code className="font-mono">OWNER-LIBRE</code>), <code className="font-mono">test_day</code> (<code className="font-mono">TEST-INTERNE</code>) ou la case explicite <em>Attribution directe / gratuite</em> (<code className="font-mono">GRATUIT-DIRECT</code>, famille ou démo) sont dispensés de paiement client.
                    </li>
                  </ul>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    H — M : Hash SHA-256, Coffre des codes et Quotas
                  </div>
                  <ul className="space-y-2">
                    <li>
                      <strong>H · Hash SHA-256 dans D1 et conservation locale :</strong> le Worker D1 ne stocke jamais les anciennes clés en clair (uniquement le hash SHA-256 et <code className="font-mono">codePrefix</code>). Le code complet n’est retourné qu’une seule fois à la création puis sauvegardé dans le coffre local, synchronisé vers vos sauvegardes JSON et <code className="font-mono">Download/backup</code>. En cas de réinstallation sans sauvegarde, un code D1 déjà émis ne peut pas être recalculé depuis son hash : utilisez <em>Associer ce code</em> si vous possédez encore la clé remise au client.
                    </li>
                    <li>
                      <strong>I — L · Limites Appareils et Utilisateurs :</strong> chaque licence autorise entre <strong>1 et 10 appareils</strong> maximum (les appareils ne sont jamais plafonnés au-delà de 10, y compris en <code className="font-mono">owner_master</code>). Les politiques applicatives acceptent entre <strong>1 et 100 utilisateurs</strong>.
                    </li>
                    <li>
                      <strong>M · Mesure des Quotas Cloud :</strong> valeurs par défaut V3 : <strong>100 Mio</strong> de stockage et <strong>10 000 req/jour</strong> pour une licence standard (ou <strong>5 Mio</strong> / <strong>1 000 req/jour</strong> pour un essai). Bornes serveur autorisées : <strong>1 024 o à 1 Gio</strong> et <strong>1 à 100 000 req/jour</strong>.
                    </li>
                  </ul>
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
                  <div className="mb-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    N — Z : Cycle de vie, Sécurité PIN et Erreurs Worker
                  </div>
                  <ul className="space-y-2">
                    <li>
                      <strong>N — R · Notifications, Révocation et Audit :</strong> l’alerte de renouvellement s’affiche à moins de <strong>30 jours</strong> de l’échéance. La suspension ou la révocation (motif obligatoire) coupe immédiatement les activations et rafraîchissements <code className="font-mono">/v1/status</code>. Toute suppression de licence révoquée ou modification laisse une trace immuable dans le <strong>Journal d’audit</strong>.
                    </li>
                    <li>
                      <strong>S — U · Sécurité coffre AES-GCM 256 et PIN :</strong> le jeton <code className="font-mono">ADMIN_API_TOKEN</code> est chiffré localement en AES-GCM 256 (PBKDF2 210 000 itérations, code PIN 4 chiffres et biométrie si disponible).
                    </li>
                    <li>
                      <strong>V — Z · Diagnostic des codes HTTP Worker :</strong> <strong>400</strong> = champ manquant, mode collaboratif non autorisé par l’app ou <code className="font-mono">paymentConfirmed</code> absent ; <strong>401/403</strong> = jeton Admin invalide ou expiré ; <strong>409</strong> = clé ou référence déjà existante dans D1.
                    </li>
                  </ul>
                </div>
              </div>

              <div className="rounded-lg border border-blue-200 bg-blue-50/60 p-3.5 dark:border-blue-900/60 dark:bg-blue-950/30">
                <div className="mb-2 font-bold text-blue-950 dark:text-blue-200">
                  Contrat JSON attendu par POST /admin/licenses (exemples réels)
                </div>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  <div>
                    <div className="mb-1 text-[11px] font-semibold text-blue-900 dark:text-blue-300">
                      1. Licence client commerciale confirmée (ex. CAPILLAIRE / Annuelle / MVola)
                    </div>
                    <pre className="overflow-x-auto rounded bg-slate-950 p-2.5 font-mono text-[11px] text-slate-100">{`{
  "productId": "CAPILLAIRE",
  "customerName": "Test",
  "plan": "annual",
  "licenseMode": "individual",
  "maxDevices": 3,
  "paymentReference": "mvola-667",
  "paymentConfirmed": true,
  "paymentStatus": "confirmed"
}`}</pre>
                  </div>
                  <div>
                    <div className="mb-1 text-[11px] font-semibold text-blue-900 dark:text-blue-300">
                      2. Licence Propriétaire Maître (OWNER MASTER exemptée de paiement client)
                    </div>
                    <pre className="overflow-x-auto rounded bg-slate-950 p-2.5 font-mono text-[11px] text-slate-100">{`{
  "productId": "CAPILLAIRE",
  "customerName": "Propriétaire AppForge",
  "plan": "owner",
  "licenseMode": "owner_master",
  "ownerMaster": true,
  "maxDevices": 10,
  "paymentReference": "OWNER-LIBRE",
  "paymentConfirmed": true,
  "freeDirect": true
}`}</pre>
                  </div>
                </div>
              </div>
            </div>
          </SectionCard>
        </div>
      )}

      {/* Modals */}
      {newLocalOpen && (
        <NewLocalLicenseModal
          state={state}
          initialProductId={prefillRequest?.productId}
          initialClientId={prefillRequest?.clientId}
          onClose={() => { setNewLocalOpen(false); onClearPrefill?.(); }}
          onSubmit={async (d) => {
            const ok = await onCreateLocalLicense(d);
            if (ok) { setNewLocalOpen(false); onClearPrefill?.(); }
          }}
        />
      )}

      {newCfLicenseOpen && (
        <NewCfLicenseModal
          state={state}
          cfApps={cfApps}
          initialProductId={prefillRequest?.productId}
          initialClientId={prefillRequest?.clientId}
          onClose={() => { setNewCfLicenseOpen(false); onClearPrefill?.(); }}
          onNotify={notify}
          onFallbackLocalLicense={async (d) => {
            const isOwnerFallback = d.plan === 'owner' || d.licenseMode === 'owner_master';
            const ok = await onCreateLocalLicense({
              productId: d.productId || undefined,
              productCodeOverride: d.productCodeOverride || CANONICAL_PRODUCT_ID,
              clientId: d.clientId || undefined,
              paymentReference: d.paymentReference || (isOwnerFallback ? 'OWNER-LIBRE' : 'GRATUIT-DIRECT'),
              type: (d.plan || 'annual') as LicensePlan,
              licenseMode: isOwnerFallback ? 'owner_master' : (d.licenseMode || 'individual'),
              maxDevices: String(d.maxDevices || (isOwnerFallback ? 10 : 3)),
              cloudEnabled: true,
              cloudQuotaBytes: String(d.plan === 'test_day' ? DEFAULT_TRIAL_CLOUD_BYTES : DEFAULT_LICENSE_CLOUD_BYTES),
              cloudRequestsDay: String(d.plan === 'test_day' ? DEFAULT_TRIAL_REQUESTS_DAY : DEFAULT_LICENSE_REQUESTS_DAY),
              freeDirect: d.freeDirect,
              notes: 'Dossier local (suivi administratif sans activation Cloudflare D1)',
            });
            if (ok) {
              setNewCfLicenseOpen(false);
              onClearPrefill?.();
              setTab('dossiers');
            }
          }}
          onSubmit={async (payload, localLink) => {
            const targetPid = payload.productId.trim().toUpperCase();
            let appRegError = '';
            if (targetPid && !cfApps.some((a) => a.productId.toUpperCase() === targetPid)) {
              const localApp = state.products.find((p) => p.identifiant.toUpperCase() === targetPid);
              try {
                await registerAppInCloudflareAdmin(cfSession, {
                  productId: targetPid,
                  name: localApp?.name || (targetPid === CANONICAL_PRODUCT_ID ? DISPLAY_APP_NAME : targetPid),
                  description: localApp?.description,
                  cloudEnabled: Boolean(localApp?.cloudEnabled ?? true),
                  workspaceEnabled: Boolean(localApp?.workspaceEnabled ?? (payload.plan === 'owner')),
                  collaborationEnabled: Boolean(localApp?.collaborationEnabled ?? (payload.plan === 'owner')),
                  maxUsers: Math.max(1, localApp?.maxUsers ?? (payload.plan === 'owner' ? 10 : 1)),
                  maxDevices: Math.max(1, localApp?.maxDevices ?? payload.maxDevices ?? 3),
                });
                await loadCfApps(cfSession, true);
              } catch (regErr) {
                appRegError = regErr instanceof Error ? regErr.message : '';
              }
            }

            let created;
            try {
              created = await createCfLicense(cfSession, payload);
            } catch (err) {
              if (appRegError && err instanceof Error) {
                throw new Error(`${err.message} (Pré-enregistrement app ${targetPid} : ${appRegError})`);
              }
              throw err;
            }

            if (created.code && !isMaskedLicenseCode(created.code)) {
              setIssuedCfCodes(saveIssuedCfCode(created.id, created.code));
            }
            setIssuedCodeModal({
              code: created.code,
              customer: created.customerName,
              productId: created.productId,
              mode: created.licenseMode,
              plan: created.plan,
            });
            // Always mirror newly issued D1 license locally so the plaintext code travels in backups & sync
            try {
              const matchedProd = localLink.productId
                ? state.products.find((p) => p.id === localLink.productId)
                : state.products.find((p) => p.identifiant.toUpperCase() === created.productId.toUpperCase());
              const matchedCfApp = cfApps.find((a) => a.productId.toUpperCase() === created.productId.toUpperCase());
              const isTestDay = payload.plan === 'test_day';
              const localPlan: LicensePlan =
                payload.plan === 'owner' || created.licenseMode === 'owner_master'
                  ? 'owner'
                  : (payload.plan as LicensePlan);
              await onCreateLocalLicense({
                productId: matchedProd?.id,
                productCodeOverride: created.productId,
                productNameOverride: matchedCfApp?.name || matchedProd?.name || created.productId,
                clientId: localLink.clientId || undefined,
                invoiceId: localLink.invoiceId,
                paymentReference: payload.paymentReference,
                cfLicenseId: created.id,
                type: localPlan,
                licenseMode: created.licenseMode || payload.licenseMode,
                maxDevices: String(payload.maxDevices),
                cloudEnabled: matchedProd ? Boolean(matchedProd.cloudEnabled) : true,
                cloudQuotaBytes: String(isTestDay ? DEFAULT_TRIAL_CLOUD_BYTES : DEFAULT_LICENSE_CLOUD_BYTES),
                cloudRequestsDay: String(isTestDay ? DEFAULT_TRIAL_REQUESTS_DAY : DEFAULT_LICENSE_REQUESTS_DAY),
                workerSynced: true,
                freeDirect: Boolean(payload.freeDirect),
                maskedKey: created.code,
                notes: `Émise via Cloudflare D1 (ID ${created.id})`,
              });
            } catch {
              // Non-blocking: D1 emission succeeded and issuedCodeModal is already displayed
            }
            setNewCfLicenseOpen(false);
            onClearPrefill?.();
            await loadCfLicenses(undefined, cfSession, true);
          }}
        />
      )}

      {issuedCodeModal && (
        <Modal open title="Code de licence émis (affichage unique)" onClose={() => setIssuedCodeModal(null)} size="md">
          <div className="space-y-4">
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Copiez et transmettez ce code maintenant : Cloudflare ne stocke que son empreinte chiffrée et ne pourra plus l’afficher en clair.</span>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center dark:border-slate-700 dark:bg-slate-800">
              <div className="text-xs text-slate-500">{issuedCodeModal.productId} · {issuedCodeModal.customer} · {LICENSE_MODE_LABELS[issuedCodeModal.mode as LicenseMode] || issuedCodeModal.mode}</div>
              <div className="mt-2 select-all font-mono text-xl font-bold tracking-wider text-slate-900 dark:text-slate-100">{issuedCodeModal.code}</div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="primary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(issuedCodeModal.code);
                    notify('Code copié dans le presse-papiers.', 'ok');
                  } catch {
                    notify('Sélectionnez et copiez le code manuellement.', 'info');
                  }
                }}
              >
                <Copy className="h-4 w-4" /> Copier le code
              </Button>
              <Button variant="secondary" onClick={() => setIssuedCodeModal(null)}>J’ai sauvegardé le code</Button>
            </div>
          </div>
        </Modal>
      )}

      {policyEdit && (
        <PolicyModal
          policy={policyEdit}
          onClose={() => setPolicyEdit(null)}
          onSave={async (next) => {
            const err = validateProductPolicy(next);
            if (err) { notify(err, 'err'); return; }
            try {
              const saved = await updateCfAppPolicy(cfSession, next);
              notify(`Politique ${saved.productId} enregistrée sur Cloudflare D1.`, 'ok');
              setPolicyEdit(null);
            } catch (e) {
              notify(e instanceof Error ? e.message : 'Erreur sauvegarde politique.', 'err');
            }
          }}
        />
      )}

      {newCfAppOpen && (
        <NewCfAppModal
          onClose={() => setNewCfAppOpen(false)}
          onCreate={async (d) => {
            try {
              await createCfApp(cfSession, d);
              notify(`Application ${d.productId} créée sur Cloudflare D1.`, 'ok');
              setNewCfAppOpen(false);
              await loadCfApps();
            } catch (e) {
              notify(e instanceof Error ? e.message : 'Erreur création application.', 'err');
            }
          }}
        />
      )}

      {cloudQuotaModal && (
        <CloudQuotaModal
          label={cloudQuotaModal.label}
          initial={cloudQuotaModal.data}
          onClose={() => setCloudQuotaModal(null)}
          onSave={async (next) => {
            try {
              await updateCfLicenseCloud(cfSession, cloudQuotaModal.cfId, next);
              const mirrored = state.licenses.find((l) => l.cfLicenseId === cloudQuotaModal.cfId);
              if (mirrored) {
                await onUpdateLocalLicense(
                  mirrored.id,
                  { cloudEnabled: next.enabled, cloudQuotaBytes: next.maxBytes, cloudRequestsDay: next.requestsDay },
                  'Quotas Cloud synchronisés depuis Cloudflare D1'
                );
              }
              notify('Droits & quotas Cloud mis à jour sur Cloudflare D1.', 'ok');
              setCloudQuotaModal(null);
            } catch (e) {
              notify(e instanceof Error ? e.message : 'Erreur mise à jour quotas.', 'err');
            }
          }}
        />
      )}

      {revokeModal && (
        <RevokeModal
          label={revokeModal.label}
          onClose={() => setRevokeModal(null)}
          onConfirm={async (reason) => {
            if (revokeModal.kind === 'cf') {
              try {
                await revokeCfLicense(cfSession, revokeModal.id);
                const mirrored = state.licenses.find((l) => l.cfLicenseId === revokeModal.id);
                if (mirrored && mirrored.status !== 'révoquée') {
                  await onUpdateLocalLicense(mirrored.id, { status: 'révoquée', revokeReason: reason }, `Révoquée sur Cloudflare D1 : ${reason}`);
                }
                notify('Licence révoquée sur Cloudflare D1.', 'ok');
                setRevokeModal(null);
                await loadCfLicenses();
              } catch (e) {
                notify(e instanceof Error ? e.message : 'Erreur révocation.', 'err');
              }
            } else {
              const ok = await onUpdateLocalLicense(revokeModal.id, { status: 'révoquée', revokeReason: reason }, `Révoquée : ${reason}`);
              if (ok) { setRevokeModal(null); setLocalDetail(null); }
            }
          }}
        />
      )}

      {localDetail && (
        <LocalLicenseDetailModal
          lic={localDetail}
          savedFullCode={
            localDetail.cfLicenseId
              ? resolveVisibleCfCode({ id: localDetail.cfLicenseId, productId: localDetail.productCode }, issuedCfCodes, state.licenses)
              : undefined
          }
          clientName={clientName(localDetail.clientId)}
          canWrite={canWrite}
          onClose={() => setLocalDetail(null)}
          onCopy={(val) => void copyCode(`detail-local-${localDetail.id}`, val, 'Code copié')}
          onPrint={() => onPrintLicense(localDetail)}
          onShare={onShareLicense ? () => onShareLicense(localDetail) : undefined}
          onUpdate={async (patch, msg) => {
            const ok = await onUpdateLocalLicense(localDetail.id, patch, msg);
            if (ok) setLocalDetail(null);
          }}
          onRevoke={() => setRevokeModal({ kind: 'local', id: localDetail.id, label: localDetail.number })}
          onDelete={
            onDeleteLocalLicense
              ? () => {
                  const target = localDetail;
                  setLocalDetail(null);
                  setDeleteModal({ kind: 'local', id: target.id, label: `${target.number} (${target.productName})` });
                }
              : undefined
          }
        />
      )}

      {cfDetail && (
        <CfLicenseDetailModal
          initialLic={cfDetail}
          savedCode={resolveVisibleCfCode(cfDetail, issuedCfCodes, state.licenses)}
          session={cfSession}
          cfApps={cfApps}
          canWrite={canWrite}
          onClose={() => setCfDetail(null)}
          onNotify={notify}
          onCachePlainCode={(licId, plainCode) => {
            setIssuedCfCodes(saveIssuedCfCode(licId, plainCode));
          }}
          onAttachPlainCode={(licObj, plainCode) => attachPlainCfCode(licObj, plainCode)}
          onUpdated={async () => {
            await loadCfLicenses(undefined, cfSession, true);
          }}
          onOpenQuotas={(lic) => {
            setCfDetail(null);
            void openCloudQuotaModal(lic);
          }}
          onRevoke={(lic) => {
            setCfDetail(null);
            setRevokeModal({ kind: 'cf', id: lic.id, label: `${lic.productId} · ${lic.customerName}` });
          }}
          onDelete={(lic) => {
            setCfDetail(null);
            setDeleteModal({ kind: 'cf', id: lic.id, label: `${lic.productId} · ${lic.customerName}`, status: lic.status, lic });
          }}
          onImportOne={
            onSyncCfLicensesToLocal
              ? async (lic) => {
                  const res = await onSyncCfLicensesToLocal([lic], cfApps);
                  notify(
                    res.imported > 0
                      ? 'Licence D1 importée dans les dossiers locaux.'
                      : 'Dossier local existant mis à jour depuis Cloudflare D1.',
                    'ok'
                  );
                }
              : undefined
          }
          onSyncMirroredLocal={async (cfLic, patch) => {
            const mirrored = state.licenses.find((l) => l.cfLicenseId === cfLic.id);
            if (mirrored) {
              await onUpdateLocalLicense(
                mirrored.id,
                {
                  maxDevices: patch.maxDevices,
                  expiresAt: patch.expiresAt ?? '',
                  notes: patch.notes,
                },
                'Mise à jour depuis fiche Cloudflare D1'
              );
            }
          }}
        />
      )}

      {saveVaultOpen && (cfSession.mode === 'bearer' || cfSession.mode === 'owner_master') && (
        <SaveVaultModal
          hasExistingVault={vaultMeta.hasVault}
          bioCaps={bioCaps}
          onClose={() => setSaveVaultOpen(false)}
          onSave={async (pin, enableBio) => {
            const payload: VaultSecretPayload = {
              mode: cfSession.mode as 'bearer' | 'owner_master',
              bearerToken: cfSession.bearerToken.trim(),
              ownerToken: cfSession.ownerToken.trim(),
              installationId: cfSession.installationId.trim(),
              workerUrl: cfSession.workerUrl.trim(),
            };
            let meta = await saveVaultWithPin(member.uid, payload, pin);
            if (enableBio && bioCaps.ready) {
              try {
                meta = await enableBiometricForVault(member.uid, payload, {
                  email: member.email,
                  name: member.name,
                });
                notify('Jeton chiffré enregistré avec code PIN 4 chiffres + biométrie.', 'ok');
              } catch (bioErr) {
                notify(
                  bioErr instanceof Error
                    ? `Jeton enregistré avec PIN 4 chiffres (${bioErr.message})`
                    : 'Jeton enregistré avec PIN 4 chiffres.',
                  'info'
                );
              }
            } else {
              notify('Jeton chiffré enregistré avec code PIN 4 chiffres.', 'ok');
            }
            setVaultMeta(meta);
            setSaveVaultOpen(false);
          }}
        />
      )}

      <ConfirmModal
        open={confirmForgetOpen}
        title="Oublier le jeton enregistré ?"
        message="Le jeton chiffré et la clé biométrique seront effacés définitivement de cet appareil, et la session Worker active sera déconnectée."
        confirmLabel="Oublier le jeton"
        danger
        onCancel={() => setConfirmForgetOpen(false)}
        onConfirm={() => void handleForgetToken()}
      />

      <ConfirmModal
        open={Boolean(deleteModal)}
        title={
          deleteModal?.kind === 'bulk_local_revoked'
            ? `Purger ${deleteModal.count} licence(s) locale(s) révoquée(s) ?`
            : deleteModal?.kind === 'bulk_cf_revoked'
              ? `Supprimer définitivement ${deleteModal.count} licence(s) révoquée(s) sur D1 ?`
              : 'Supprimer définitivement la licence ?'
        }
        message={
          deleteModal?.kind === 'bulk_local_revoked'
            ? `Toutes les licences locales révoquées (${deleteModal.count}) seront supprimées définitivement avec une mention explicite pour chacune dans le Journal d’audit / Historique.`
            : deleteModal?.kind === 'bulk_cf_revoked'
              ? `Les ${deleteModal.count} licences révoquées sur Cloudflare D1 (et leurs miroirs locaux éventuels) seront supprimées définitivement avec mention dans l’historique.`
              : deleteModal?.kind === 'cf'
                ? `La licence « ${deleteModal.label} » (${deleteModal.status || 'D1'}) sera supprimée définitivement de Cloudflare D1 avec mention dans le Journal d’audit / Historique. Action irréversible.`
                : `Le dossier licence « ${deleteModal?.label || ''} » sera supprimé définitivement avec mention dans le Journal d’audit / Historique. Action irréversible.`
        }
        confirmLabel="Supprimer définitivement"
        danger
        onCancel={() => setDeleteModal(null)}
        onConfirm={() => {
          if (!deleteModal) return;
          const target = deleteModal;
          setDeleteModal(null);
          void (async () => {
            if (target.kind === 'cf') {
              try {
                await deleteCfLicense(cfSession, target.id);
                setIssuedCfCodes(removeIssuedCfCode(target.id));
                const mirrored = state.licenses.find((l) => l.cfLicenseId === target.id);
                if (mirrored && onDeleteLocalLicense) {
                  await onDeleteLocalLicense(mirrored.id);
                } else if (onAuditLicenseEvent) {
                  await onAuditLicenseEvent(
                    'suppression définitive D1',
                    `${target.label} · statut : ${target.status || 'D1'} · ID ${target.id}${target.lic?.codePrefix ? ` · préfixe ${target.lic.codePrefix}` : ''}`
                  );
                }
                notify('Licence supprimée définitivement de Cloudflare D1 (mention ajoutée dans l’historique).', 'ok');
                await loadCfLicenses(undefined, cfSession, true);
              } catch (err) {
                notify(err instanceof Error ? err.message : 'Erreur suppression sur Cloudflare D1.', 'err');
              }
            } else if (target.kind === 'bulk_local_revoked' && onDeleteLocalLicense) {
              const revokedList = state.licenses.filter((l) => l.status === 'révoquée');
              for (const r of revokedList) {
                await onDeleteLocalLicense(r.id);
              }
              notify(`${revokedList.length} licence(s) révoquée(s) supprimée(s) avec mention dans l’historique.`, 'ok');
            } else if (target.kind === 'bulk_cf_revoked') {
              let deletedCount = 0;
              for (const lic of cfRevokedLicenses) {
                try {
                  await deleteCfLicense(cfSession, lic.id);
                  setIssuedCfCodes(removeIssuedCfCode(lic.id));
                  const mirrored = state.licenses.find((l) => l.cfLicenseId === lic.id);
                  if (mirrored && onDeleteLocalLicense) {
                    await onDeleteLocalLicense(mirrored.id);
                  } else if (onAuditLicenseEvent) {
                    await onAuditLicenseEvent(
                      'suppression définitive D1',
                      `${lic.productId} · ${lic.customerName} · statut : ${lic.status} · ID ${lic.id}${lic.codePrefix ? ` · préfixe ${lic.codePrefix}` : ''}`
                    );
                  }
                  deletedCount += 1;
                } catch (err) {
                  notify(err instanceof Error ? err.message : `Échec suppression ${lic.id} sur D1.`, 'err');
                  break;
                }
              }
              if (deletedCount > 0) {
                notify(`${deletedCount} licence(s) D1 révoquée(s) supprimée(s) avec mention dans l’historique.`, 'ok');
                await loadCfLicenses(undefined, cfSession, true);
              }
            } else if (target.kind === 'local' && onDeleteLocalLicense) {
              await onDeleteLocalLicense(target.id);
            }
          })();
        }}
      />
    </div>
  );
}

function NewLocalLicenseModal({
  state,
  initialProductId,
  initialClientId,
  onClose,
  onSubmit,
}: {
  state: WorkspaceState;
  initialProductId?: string;
  initialClientId?: string;
  onClose: () => void;
  onSubmit: (d: {
    productId?: string;
    productCodeOverride?: string;
    clientId?: string;
    invoiceId?: string;
    paymentReference?: string;
    type: LicensePlan;
    licenseMode: LicenseMode;
    maxDevices?: string;
    cloudEnabled: boolean;
    cloudQuotaBytes: string;
    cloudRequestsDay: string;
    freeDirect?: boolean;
    notes?: string;
  }) => Promise<void>;
}) {
  const confirmedPayments = state.payments.filter((p) => p.status === 'confirmé');
  const firstProd =
    (initialProductId ? state.products.find((p) => p.id === initialProductId) : undefined) ||
    state.products.find((p) => p.status === 'actif') ||
    state.products[0];
  const initialClientObj = initialClientId ? state.clients.find((c) => c.id === initialClientId) : undefined;
  const [f, setF] = useState({
    productId: firstProd?.id || '',
    clientId: initialClientId || '',
    invoiceId: '',
    type: 'annual' as LicensePlan,
    licenseMode: 'individual' as LicenseMode,
    maxDevices: String(Math.min(firstProd?.maxDevices || 10, 3)),
    paymentReference: '',
    freeDirect: false,
    paymentConfirmedManually: false,
    cloudEnabled: firstProd ? Boolean(firstProd.cloudEnabled) : true,
    cloudQuotaMb: '100',
    cloudRequestsDay: '10000',
    notes: '',
  });
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const selectedProd = state.products.find((p) => p.id === f.productId);
  const selectedClient = state.clients.find((c) => c.id === f.clientId);
  const manualPlans = LICENSE_PLANS.filter((p) => p.value !== 'essai 7 jours');
  const isOwnerPlan = f.type === 'owner' || f.licenseMode === 'owner_master';
  const isInternalPlan = isOwnerPlan || f.type === 'test_day';
  const noPaymentRequired = isInternalPlan || f.freeDirect;
  const maxAllowedDevices = isOwnerPlan ? 10 : selectedProd?.maxDevices || 10;

  const refClean = f.paymentReference.trim().toLowerCase();
  const matchingPays = refClean
    ? state.payments.filter((p) => p.reference.trim().toLowerCase() === refClean || p.number.trim().toLowerCase() === refClean)
    : [];
  const matchedLedgerConfirmed = matchingPays.some((p) => p.status === 'confirmé');
  const matchedLedgerUnconfirmed = matchingPays.length > 0 && !matchedLedgerConfirmed;
  const effectivePaymentConfirmed = noPaymentRequired || matchedLedgerConfirmed || f.paymentConfirmedManually;

  return (
    <Modal
      open
      title="Nouveau dossier licence local"
      subtitle="Enregistre un dossier administratif local (inclus dans vos sauvegardes JSON). Pour une clé activable en ligne par un client, utilisez « Émettre sur D1 »."
      onClose={onClose}
      size="md"
    >
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setFormError('');
          const effectiveMode: LicenseMode = isOwnerPlan ? 'owner_master' : f.licenseMode;
          const reqDevices = Math.round(Number(f.maxDevices) || (isOwnerPlan ? 10 : 1));
          if (!noPaymentRequired && matchedLedgerUnconfirmed) {
            setFormError('Règle V3 : cette référence correspond à un paiement encore en attente ou rejeté. Confirmez-le d’abord dans Paiements.');
            return;
          }
          const validationErr = validateLicenseEmission({
            product: selectedProd,
            plan: isOwnerPlan ? 'owner' : f.type,
            licenseMode: effectiveMode,
            maxDevices: reqDevices,
            paymentReference: f.paymentReference,
            paymentConfirmed: effectivePaymentConfirmed,
            clientName: selectedClient?.name || '',
            requireClientForCommercial: true,
            freeDirect: noPaymentRequired,
          });
          if (validationErr) {
            setFormError(validationErr);
            return;
          }

          setBusy(true);
          try {
            await onSubmit({
              productId: f.productId || undefined,
              productCodeOverride: !f.productId ? (selectedProd?.identifiant || CANONICAL_PRODUCT_ID) : undefined,
              clientId: f.clientId || undefined,
              invoiceId: f.invoiceId || undefined,
              type: isOwnerPlan ? 'owner' : f.type,
              licenseMode: effectiveMode,
              maxDevices: String(reqDevices),
              paymentReference:
                f.paymentReference.trim() ||
                (isOwnerPlan ? 'OWNER-LIBRE' : f.type === 'test_day' ? 'TEST-INTERNE' : 'GRATUIT-DIRECT'),
              freeDirect: noPaymentRequired,
              cloudEnabled: f.cloudEnabled,
              cloudQuotaBytes: String(Math.round((Number(f.cloudQuotaMb) || 100) * 1024 * 1024)),
              cloudRequestsDay: f.cloudRequestsDay,
              notes: f.notes,
            });
          } catch (err) {
            setFormError(err instanceof Error ? err.message : 'Création impossible selon les règles V3.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">
          {isOwnerPlan ? (
            <><strong>Règle V3 · OWNER MASTER :</strong> licence interne éditeur (1–10 appareils), sans devis ni paiement commercial requis. Défaut : <span className="font-mono">{CANONICAL_PRODUCT_ID}</span>.</>
          ) : f.type === 'test_day' ? (
            <><strong>Règle V3 · Test interne (24 h) :</strong> réservé aux essais éditeur sans paiement client.</>
          ) : f.freeDirect ? (
            <><strong>Règle V3 · Attribution directe / gratuite :</strong> réservée aux licences famille, partenaire ou démo sans paiement client.</>
          ) : (
            <><strong>Règle V3 · Licence commerciale client :</strong> application active, client ({initialClientObj?.name || 'requis'}), mode compatible et paiement confirmé obligatoires.</>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={isOwnerPlan ? `Application (optionnelle — défaut ${CANONICAL_PRODUCT_ID})` : 'Application active *'}>
            <Select
              value={f.productId}
              onChange={(e) => {
                const prod = state.products.find((p) => p.id === e.target.value);
                setF({
                  ...f,
                  productId: e.target.value,
                  cloudEnabled: prod ? Boolean(prod.cloudEnabled) : f.cloudEnabled,
                  maxDevices: String(isOwnerPlan ? Number(f.maxDevices) || 10 : Math.min(Number(f.maxDevices) || 1, prod?.maxDevices || 10)),
                });
              }}
            >
              {isOwnerPlan && <option value="">{`— Optionnelle (${CANONICAL_PRODUCT_ID} par défaut) —`}</option>}
              {!isOwnerPlan && state.products.length === 0 && <option value="">— Aucun produit actif au catalogue —</option>}
              {state.products.map((p) => (
                <option key={p.id} value={p.id}>{p.identifiant} — {p.name}{p.status !== 'actif' ? ' (inactif)' : ''}</option>
              ))}
            </Select>
          </Field>
          <Field label={noPaymentRequired ? 'Client (optionnel — interne / famille)' : 'Client titulaire *'}>
            <Select value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}>
              <option value="">{noPaymentRequired ? '— Interne / Direct / Famille —' : '— Sélectionner un client —'}</option>
              {state.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <div>
            <div className="mb-1 flex items-center justify-between gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <span>Formule</span>
              <FormulaTooltip
                title="Règles des formules V3"
                formula="Test interne = 24 h · Mensuelle = 30 j · Annuelle = 365 j · À vie = permanent · OWNER MASTER = admin libre sans paiement"
              />
            </div>
            <Select
              aria-label="Formule"
              value={f.type}
              onChange={(e) => {
                const nextType = e.target.value as LicensePlan;
                setF({
                  ...f,
                  type: nextType,
                  licenseMode: nextType === 'owner' ? 'owner_master' : f.licenseMode === 'owner_master' ? 'individual' : f.licenseMode,
                  freeDirect: nextType === 'owner' || nextType === 'test_day' ? true : false,
                  maxDevices: nextType === 'owner' ? '10' : String(Math.min(Number(f.maxDevices) || 1, selectedProd?.maxDevices || 10)),
                });
              }}
            >
              {manualPlans.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </Select>
          </div>
          <Field label="Mode d’accès V3">
            <Select
              value={isOwnerPlan ? 'owner_master' : f.licenseMode}
              disabled={isOwnerPlan}
              onChange={(e) => {
                const nextMode = e.target.value as LicenseMode;
                if (nextMode === 'owner_master') {
                  setF({ ...f, type: 'owner', licenseMode: 'owner_master', freeDirect: true, maxDevices: '10' });
                } else {
                  setF({ ...f, licenseMode: nextMode });
                }
              }}
            >
              {LICENSE_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </Select>
          </Field>
          <Field label={`Appareils max (1–${maxAllowedDevices})`}>
            <Input type="number" min={1} max={maxAllowedDevices} value={f.maxDevices} onChange={(e) => setF({ ...f, maxDevices: e.target.value })} />
          </Field>
          <Field label="Pré-remplir depuis paiement confirmé">
            <Select
              value=""
              onChange={(e) => {
                const p = confirmedPayments.find((x) => x.id === e.target.value);
                if (p) {
                  setF({
                    ...f,
                    paymentReference: p.reference || p.number,
                    clientId: p.clientId || f.clientId,
                    invoiceId: p.invoiceId,
                    freeDirect: false,
                    paymentConfirmedManually: true,
                  });
                }
              }}
            >
              <option value="">— Choisir un paiement confirmé —</option>
              {confirmedPayments.map((p) => (
                <option key={p.id} value={p.id}>{p.number} · {p.reference || p.method}</option>
              ))}
            </Select>
          </Field>
          <Field label={noPaymentRequired ? 'Réf. / motif (optionnelle)' : 'Référence paiement confirmé *'}>
            <Input
              placeholder={isOwnerPlan ? 'OWNER-LIBRE' : f.type === 'test_day' ? 'TEST-INTERNE' : f.freeDirect ? 'GRATUIT-DIRECT' : 'Ex : MVOLA-2026-001'}
              value={f.paymentReference}
              onChange={(e) => setF({ ...f, paymentReference: e.target.value })}
            />
          </Field>
          <Field label="Quota Cloud (Mio)"><Input type="number" min={1} max={1024} value={f.cloudQuotaMb} onChange={(e) => setF({ ...f, cloudQuotaMb: e.target.value })} /></Field>
          <Field label="Requêtes Cloud / jour"><Input type="number" min={1} max={100000} value={f.cloudRequestsDay} onChange={(e) => setF({ ...f, cloudRequestsDay: e.target.value })} /></Field>
        </div>

        {selectedProd && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
            Politique <strong>{selectedProd.identifiant}</strong> : {selectedProd.cloudEnabled ? 'Cloud activé' : 'Cloud désactivé'} · {selectedProd.workspaceEnabled ? 'Workspace activé' : 'Sans Workspace'} · {selectedProd.collaborationEnabled ? `Collaboration (${selectedProd.maxUsers} util.)` : 'Mono-utilisateur'} · max {selectedProd.maxDevices} app.
          </div>
        )}

        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/40">
          {!noPaymentRequired && (
            <label className="flex items-start gap-2 text-slate-800 dark:text-slate-200">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={matchedLedgerConfirmed || f.paymentConfirmedManually}
                disabled={matchedLedgerConfirmed || matchedLedgerUnconfirmed}
                onChange={(e) => setF({ ...f, paymentConfirmedManually: e.target.checked })}
              />
              <span>
                {matchedLedgerConfirmed ? (
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">Paiement confirmé vérifié dans le grand livre.</span>
                ) : matchedLedgerUnconfirmed ? (
                  <span className="font-medium text-rose-700 dark:text-rose-400">Paiement trouvé en attente ou rejeté (validation impossible).</span>
                ) : (
                  <><strong>Paiement confirmé et encaissé</strong> (référence externe vérifiée — requis V3)</>
                )}
              </span>
            </label>
          )}
          <label className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={noPaymentRequired}
              disabled={isInternalPlan}
              onChange={(e) => setF({ ...f, freeDirect: e.target.checked })}
            />
            <span>
              <strong>Attribution directe / gratuite</strong> (owner, test interne, famille, démo — sans devis ni paiement requis)
            </span>
          </label>
          <label className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
            <input type="checkbox" checked={f.cloudEnabled} onChange={(e) => setF({ ...f, cloudEnabled: e.target.checked })} />
            Droit Cloud autorisé
          </label>
        </div>

        <Field label="Notes"><Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>

        {formError && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>{formError}</span>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Création…' : 'Créer le dossier'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function NewCfLicenseModal({
  state,
  cfApps,
  initialProductId,
  initialClientId,
  onClose,
  onNotify,
  onFallbackLocalLicense,
  onSubmit,
}: {
  state: WorkspaceState;
  cfApps: CfApp[];
  initialProductId?: string;
  initialClientId?: string;
  onClose: () => void;
  onNotify: (text: string, kind?: 'ok' | 'err' | 'info') => void;
  onFallbackLocalLicense?: (d: {
    plan: 'test_day' | 'monthly' | 'annual' | 'lifetime' | 'owner';
    licenseMode: LicenseMode;
    productId?: string;
    productCodeOverride?: string;
    clientId?: string;
    paymentReference?: string;
    freeDirect: boolean;
    maxDevices: number;
  }) => Promise<void>;
  onSubmit: (
    payload: {
      productId: string;
      customerName: string;
      customerEmail?: string;
      plan: 'test_day' | 'monthly' | 'annual' | 'lifetime' | 'owner';
      licenseMode: LicenseMode;
      maxDevices: number;
      paymentReference: string;
      paymentConfirmed: boolean;
      freeDirect: boolean;
    },
    localLink: { productId: string; clientId: string; invoiceId?: string }
  ) => Promise<void>;
}) {
  const confirmedPayments = state.payments.filter((p) => p.status === 'confirmé');
  const initialProdObj = initialProductId ? state.products.find((p) => p.id === initialProductId) : undefined;
  const initialClientObj = initialClientId ? state.clients.find((c) => c.id === initialClientId) : undefined;
  const defaultProductCode = initialProdObj?.identifiant || cfApps[0]?.productId || state.products[0]?.identifiant || CANONICAL_PRODUCT_ID;

  const [selectedClientId, setSelectedClientId] = useState(initialClientObj?.id || '');
  const [productId, setProductId] = useState(initialProdObj?.identifiant || cfApps[0]?.productId || state.products[0]?.identifiant || CANONICAL_PRODUCT_ID);
  const [customerName, setCustomerName] = useState(initialClientObj?.name || '');
  const [customerEmail, setCustomerEmail] = useState(initialClientObj?.email || '');
  const [plan, setPlan] = useState<'test_day' | 'monthly' | 'annual' | 'lifetime' | 'owner'>('annual');
  const [licenseMode, setLicenseMode] = useState<LicenseMode>('individual');
  const [maxDevices, setMaxDevices] = useState(String(Math.min(initialProdObj?.maxDevices ?? cfApps[0]?.maxDevices ?? 3, 3)));
  const [paymentReference, setPaymentReference] = useState('');
  const [freeDirect, setFreeDirect] = useState(false);
  const [paymentConfirmedManually, setPaymentConfirmedManually] = useState(false);
  const [invoiceId, setInvoiceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  const isOwnerPlan = plan === 'owner' || licenseMode === 'owner_master';
  const isInternalPlan = isOwnerPlan || plan === 'test_day';
  const noPaymentRequired = isInternalPlan || freeDirect;
  const effectiveMode: LicenseMode = isOwnerPlan ? 'owner_master' : licenseMode;
  const effectivePlan = isOwnerPlan ? 'owner' : plan;
  const resolvedProductId = productId.trim().toUpperCase() || (isOwnerPlan ? CANONICAL_PRODUCT_ID : defaultProductCode);
  const matchedProd = state.products.find((p) => p.identifiant.toUpperCase() === resolvedProductId);
  const matchedCfApp = cfApps.find((a) => a.productId.toUpperCase() === resolvedProductId);
  const productCap = isOwnerPlan ? 10 : Math.min(10, Math.max(1, matchedProd?.maxDevices ?? matchedCfApp?.maxDevices ?? 10));

  const refClean = paymentReference.trim().toLowerCase();
  const matchingPays = refClean
    ? state.payments.filter((p) => p.reference.trim().toLowerCase() === refClean || p.number.trim().toLowerCase() === refClean)
    : [];
  const matchedLedgerConfirmed = matchingPays.some((p) => p.status === 'confirmé');
  const matchedLedgerUnconfirmed = matchingPays.length > 0 && !matchedLedgerConfirmed;
  const isPaymentConfirmed = noPaymentRequired || matchedLedgerConfirmed || paymentConfirmedManually;

  const fallbackRef =
    isOwnerPlan
      ? 'OWNER-LIBRE'
      : effectivePlan === 'test_day'
        ? 'TEST-INTERNE'
        : 'GRATUIT-DIRECT';

  const policyTarget = matchedProd
    ? matchedProd
    : matchedCfApp
      ? {
          identifiant: matchedCfApp.productId,
          cloudEnabled: Boolean(matchedCfApp.cloudEnabled ?? matchedCfApp.policy?.cloudEnabled),
          workspaceEnabled: Boolean(matchedCfApp.workspaceEnabled ?? matchedCfApp.policy?.workspaceEnabled),
          collaborationEnabled: Boolean(matchedCfApp.collaborationEnabled ?? matchedCfApp.policy?.collaborationEnabled),
          maxUsers: matchedCfApp.maxUsers ?? matchedCfApp.policy?.maxUsers ?? 1,
          maxDevices: matchedCfApp.maxDevices ?? matchedCfApp.policy?.maxDevices ?? 10,
          status: (matchedCfApp.status === 'inactive' ? 'inactif' : 'actif') as 'actif' | 'inactif',
        }
      : undefined;

  return (
    <Modal
      open
      title="Émettre une licence sur Cloudflare D1"
      subtitle="Règles V3 appliquées : application active, client, formule et paiement confirmé obligatoires pour les clients (exemptés pour OWNER MASTER, Test 24 h ou attribution directe)."
      onClose={onClose}
      size="md"
    >
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setFormError('');

          if (!resolvedProductId) {
            const msg = 'Règle V3 : indiquez le Product ID de l’application.';
            setFormError(msg);
            onNotify(msg, 'err');
            return;
          }

          if (!noPaymentRequired && !customerName.trim()) {
            const msg = 'Règle V3 : le client ou nom du titulaire est obligatoire pour une licence commerciale.';
            setFormError(msg);
            onNotify(msg, 'err');
            return;
          }

          const reqDevices = Math.round(Number(maxDevices) || (isOwnerPlan ? 10 : 1));
          if (reqDevices < 1 || reqDevices > productCap) {
            const msg = `Plafond V3 dépassé : appareils autorisés entre 1 et ${productCap}.`;
            setFormError(msg);
            onNotify(msg, 'err');
            return;
          }

          if (!noPaymentRequired && matchedLedgerUnconfirmed) {
            const msg = 'Règle V3 : cette référence correspond à un paiement en attente ou rejeté. Confirmez-le d’abord dans Paiements.';
            setFormError(msg);
            onNotify(msg, 'err');
            return;
          }

          if (policyTarget || !noPaymentRequired) {
            const err = validateLicenseEmission({
              product: policyTarget,
              plan: effectivePlan,
              licenseMode: effectiveMode,
              maxDevices: reqDevices,
              paymentReference,
              paymentConfirmed: isPaymentConfirmed,
              clientName: customerName,
              requireClientForCommercial: true,
              freeDirect: noPaymentRequired,
            });
            if (err) {
              setFormError(err);
              onNotify(err, 'err');
              return;
            }
          }

          setBusy(true);
          try {
            await onSubmit(
              {
                productId: resolvedProductId,
                customerName:
                  customerName.trim() ||
                  (isOwnerPlan ? 'Propriétaire OWNER MASTER' : effectivePlan === 'test_day' ? 'Test interne éditeur' : 'Attribution directe'),
                customerEmail: customerEmail.trim() || undefined,
                plan: effectivePlan,
                licenseMode: effectiveMode,
                maxDevices: reqDevices,
                paymentReference: paymentReference.trim() || (noPaymentRequired ? fallbackRef : ''),
                paymentConfirmed: isPaymentConfirmed,
                freeDirect: noPaymentRequired,
              },
              { productId: matchedProd?.id || '', clientId: selectedClientId, invoiceId }
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Erreur lors de l’émission Cloudflare.';
            setFormError(msg);
            onNotify(msg, 'err');
          } finally { setBusy(false); }
        }}
      >
        <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">
          {isOwnerPlan ? (
            <><strong>OWNER MASTER (interne éditeur) :</strong> rattaché à <span className="font-mono">{resolvedProductId}</span>, 1–10 appareils, sans paiement client requis.</>
          ) : effectivePlan === 'test_day' ? (
            <><strong>Test interne (24 h) :</strong> clé temporaire éditeur sur <span className="font-mono">{resolvedProductId}</span> sans paiement commercial.</>
          ) : freeDirect ? (
            <><strong>Attribution directe / gratuite :</strong> licence exceptionnelle (famille, démo) sur <span className="font-mono">{resolvedProductId}</span> sans paiement commercial.</>
          ) : (
            <><strong>Licence commerciale client (V3) :</strong> l’application <span className="font-mono">{resolvedProductId}</span>, le client, le mode V3 compatible et un <strong>paiement confirmé</strong> sont obligatoires.</>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label={isOwnerPlan ? `Product ID Cloudflare (défaut ${CANONICAL_PRODUCT_ID})` : 'Product ID Cloudflare *'}>
            <Input
              value={productId}
              onChange={(e) => setProductId(e.target.value.toUpperCase())}
              placeholder={defaultProductCode}
              list="cf-apps-list"
            />
            <datalist id="cf-apps-list">
              {Array.from(new Set([...cfApps.map((a) => a.productId), ...state.products.map((p) => p.identifiant)])).map((pid) => {
                const label = cfApps.find((a) => a.productId === pid)?.name || state.products.find((p) => p.identifiant === pid)?.name || pid;
                return <option key={pid} value={pid}>{label}</option>;
              })}
            </datalist>
          </Field>
          <Field label={noPaymentRequired ? 'Client (suivi local — optionnel)' : 'Client enregistré (ou saisir titulaire)'}>
            <Select
              value={selectedClientId}
              onChange={(e) => {
                setSelectedClientId(e.target.value);
                const c = state.clients.find((x) => x.id === e.target.value);
                if (c) { setCustomerName(c.name); setCustomerEmail(c.email); }
              }}
            >
              <option value="">{noPaymentRequired ? '— Libre / Famille / Interne —' : '— Choisir un client ou saisir —'}</option>
              {state.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label={noPaymentRequired ? 'Nom du titulaire (optionnel)' : 'Nom du titulaire *'}>
            <Input
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder={isOwnerPlan ? 'Propriétaire OWNER MASTER' : noPaymentRequired ? 'Titulaire interne / famille' : 'Nom complet ou société'}
            />
          </Field>
          <Field label="E-mail (optionnel)"><Input type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} /></Field>
          <Field label="Formule commerciale">
            <Select
              value={effectivePlan}
              onChange={(e) => {
                const next = e.target.value as typeof plan;
                setPlan(next);
                if (next === 'owner') {
                  setLicenseMode('owner_master');
                  setFreeDirect(true);
                  setMaxDevices('10');
                } else {
                  if (licenseMode === 'owner_master') setLicenseMode('individual');
                  if (next === 'test_day') {
                    setFreeDirect(true);
                  } else {
                    setFreeDirect(false);
                  }
                }
              }}
            >
              <option value="monthly">Mensuelle (30 j)</option>
              <option value="annual">Annuelle (365 j)</option>
              <option value="lifetime">À vie</option>
              <option value="test_day">Test interne (24 h — gratuit)</option>
              <option value="owner">OWNER MASTER (interne éditeur)</option>
            </Select>
          </Field>
          <Field label="Mode d’accès V3">
            <Select
              value={effectiveMode}
              onChange={(e) => {
                const nextMode = e.target.value as LicenseMode;
                setLicenseMode(nextMode);
                if (nextMode === 'owner_master') {
                  setPlan('owner');
                  setFreeDirect(true);
                  setMaxDevices('10');
                } else if (plan === 'owner') {
                  setPlan('annual');
                  setFreeDirect(false);
                }
              }}
            >
              <option value="individual">Individuelle</option>
              <option value="collaborative">Collaborative (Workspace)</option>
              <option value="owner_master">OWNER MASTER</option>
            </Select>
          </Field>
          <Field label={`Appareils max (1–${productCap})`}>
            <Input type="number" min={1} max={productCap} value={maxDevices} onChange={(e) => setMaxDevices(e.target.value)} />
          </Field>
          <Field label="Pré-remplir depuis paiement confirmé">
            <Select
              value=""
              onChange={(e) => {
                const p = confirmedPayments.find((x) => x.id === e.target.value);
                if (p) {
                  setPaymentReference(p.reference || p.number);
                  setFreeDirect(false);
                  setPaymentConfirmedManually(true);
                  setInvoiceId(p.invoiceId);
                  if (p.clientId) {
                    setSelectedClientId(p.clientId);
                    const c = state.clients.find((x) => x.id === p.clientId);
                    if (c) { setCustomerName(c.name); setCustomerEmail(c.email); }
                  }
                }
              }}
            >
              <option value="">— Choisir un paiement confirmé —</option>
              {confirmedPayments.map((p) => (
                <option key={p.id} value={p.id}>{p.number} · {p.reference || p.method}</option>
              ))}
            </Select>
          </Field>
        </div>

        {policyTarget && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
            Politique <strong>{policyTarget.identifiant}</strong> : {policyTarget.cloudEnabled ? 'Cloud oui' : 'Cloud non'} · {policyTarget.workspaceEnabled ? 'Workspace oui' : 'Workspace non'} · {policyTarget.collaborationEnabled ? `Collaboration (${policyTarget.maxUsers} util.)` : 'Mono-utilisateur'} · max {policyTarget.maxDevices} app.
          </div>
        )}

        <Field
          label={noPaymentRequired ? 'Référence interne / motif (optionnelle)' : 'Référence de paiement *'}
          hint={
            noPaymentRequired
              ? `Si vide, une référence automatique (${fallbackRef}) est transmise.`
              : 'Ex : référence MVola, virement ou reçu (obligatoire pour une licence client).'
          }
        >
          <Input
            value={paymentReference}
            onChange={(e) => setPaymentReference(e.target.value)}
            placeholder={noPaymentRequired ? `${fallbackRef} (optionnel)` : 'Ex : MVOLA-667 ou VIR-2026-01'}
          />
        </Field>

        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-800/40 dark:text-slate-300">
          {!noPaymentRequired && (
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={matchedLedgerConfirmed || paymentConfirmedManually}
                disabled={matchedLedgerConfirmed || matchedLedgerUnconfirmed}
                onChange={(e) => setPaymentConfirmedManually(e.target.checked)}
              />
              <span>
                {matchedLedgerConfirmed ? (
                  <span className="font-medium text-emerald-700 dark:text-emerald-400">
                    Paiement confirmé détecté dans votre grand livre (validé pour D1).
                  </span>
                ) : matchedLedgerUnconfirmed ? (
                  <span className="font-medium text-rose-700 dark:text-rose-400">
                    Attention : cette référence correspond à un paiement en attente ou rejeté.
                  </span>
                ) : (
                  <>
                    <strong>Paiement confirmé et encaissé</strong> (exigé par le Worker D1 et la règle V3 pour toute licence client)
                  </>
                )}
              </span>
            </label>
          )}
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={noPaymentRequired}
              disabled={isInternalPlan}
              onChange={(e) => setFreeDirect(e.target.checked)}
            />
            <span>
              <strong>Attribution directe / gratuite</strong> (famille, démonstration, test interne, owner — exemptée de paiement commercial)
            </span>
          </label>
        </div>

        {formError && (
          <div className="space-y-2.5 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span className="min-w-0 break-words">{formError}</span>
            </div>
            {onFallbackLocalLicense && (
              <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  wrap
                  className="w-full sm:w-auto"
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await onFallbackLocalLicense({
                        plan: effectivePlan,
                        licenseMode: effectiveMode,
                        productId: matchedProd?.id,
                        productCodeOverride: resolvedProductId || CANONICAL_PRODUCT_ID,
                        clientId: selectedClientId || undefined,
                        paymentReference: paymentReference.trim() || (noPaymentRequired ? fallbackRef : 'SUIVI-LOCAL'),
                        freeDirect: noPaymentRequired || !paymentReference.trim(),
                        maxDevices: Math.min(10, Math.max(1, Math.round(Number(maxDevices) || (isOwnerPlan ? 10 : 3)))),
                      });
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Enregistrer en dossier local (suivi sans activation D1)
                </Button>
              </div>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Émission…' : 'Émettre la licence'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function PolicyModal({
  policy,
  onClose,
  onSave,
}: {
  policy: CfAppPolicy;
  onClose: () => void;
  onSave: (p: Omit<CfAppPolicy, 'updatedAt'>) => Promise<void>;
}) {
  const [f, setF] = useState({
    productId: policy.productId,
    cloudEnabled: policy.cloudEnabled,
    workspaceEnabled: policy.workspaceEnabled,
    collaborationEnabled: policy.collaborationEnabled,
    maxUsers: policy.maxUsers,
    maxDevices: policy.maxDevices,
  });
  const [busy, setBusy] = useState(false);

  return (
    <Modal open title={`Politique Cloud V3 — ${policy.productId}`} onClose={onClose} size="md">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onSave(f); } finally { setBusy(false); }
        }}
      >
        <div className="space-y-2.5">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.cloudEnabled}
              onChange={(e) => {
                const checked = e.target.checked;
                setF({ ...f, cloudEnabled: checked, ...(checked ? {} : { collaborationEnabled: false }) });
              }}
            />
            Cloud autorisé pour cette application
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.workspaceEnabled}
              onChange={(e) => {
                const checked = e.target.checked;
                setF({ ...f, workspaceEnabled: checked, ...(checked ? {} : { collaborationEnabled: false }) });
              }}
            />
            Espace de travail partagé (Workspace)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={f.collaborationEnabled}
              onChange={(e) => {
                const checked = e.target.checked;
                setF({
                  ...f,
                  collaborationEnabled: checked,
                  ...(checked ? { cloudEnabled: true, workspaceEnabled: true, maxUsers: Math.max(2, f.maxUsers) } : {}),
                });
              }}
            />
            Mode collaboratif multi-utilisateur (Owner / Editor / Viewer)
          </label>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Utilisateurs max (1–100)">
            <Input type="number" min={1} max={100} value={f.maxUsers} onChange={(e) => setF({ ...f, maxUsers: Number(e.target.value) })} />
          </Field>
          <Field label="Appareils max (1–10)">
            <Input type="number" min={1} max={10} value={f.maxDevices} onChange={(e) => setF({ ...f, maxDevices: Number(e.target.value) })} />
          </Field>
        </div>
        <p className="text-xs text-slate-500">La collaboration exige Cloud + Workspace activés et au moins 2 utilisateurs max.</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer sur D1'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function NewCfAppModal({
  onClose,
  onCreate,
}: {
  onClose: () => void;
  onCreate: (d: { productId: string; name: string; description: string }) => Promise<void>;
}) {
  const [f, setF] = useState({ productId: '', name: '', description: '' });
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title="Créer une application dans Cloudflare D1" onClose={onClose} size="sm">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onCreate(f); } finally { setBusy(false); }
        }}
      >
        <Field label="Product ID *"><Input required placeholder="Ex : MON_APP" value={f.productId} onChange={(e) => setF({ ...f, productId: e.target.value.toUpperCase() })} /></Field>
        <Field label="Nom *"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Description"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Création…' : 'Créer'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function CloudQuotaModal({
  label,
  initial,
  onClose,
  onSave,
}: {
  label: string;
  initial: CfCloudEntitlements;
  onClose: () => void;
  onSave: (d: CfCloudEntitlements) => Promise<void>;
}) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [mb, setMb] = useState(String(Math.max(1, Math.round(initial.maxBytes / (1024 * 1024)))));
  const [reqDay, setReqDay] = useState(String(initial.requestsDay));
  const [busy, setBusy] = useState(false);

  return (
    <Modal open title="Droits & quotas Cloud (Cloudflare D1)" subtitle={label} onClose={onClose} size="sm">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onSave({
              enabled,
              maxBytes: Math.min(1073741824, Math.max(1024, Math.round((Number(mb) || 1) * 1024 * 1024))),
              requestsDay: Math.min(100000, Math.max(1, Math.round(Number(reqDay) || 1))),
            });
          } finally { setBusy(false); }
        }}
      >
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          Cloud activé pour cette licence
        </label>
        <Field label="Quota stockage (Mio, max 1024)">
          <Input type="number" min={1} max={1024} value={mb} onChange={(e) => setMb(e.target.value)} />
        </Field>
        <Field label="Requêtes par jour (1–100 000)">
          <Input type="number" min={1} max={100000} value={reqDay} onChange={(e) => setReqDay(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Mettre à jour'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function RevokeModal({
  label,
  onClose,
  onConfirm,
}: {
  label: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal open title={`Révoquer — ${label}`} onClose={onClose} size="sm">
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onConfirm(reason); } finally { setBusy(false); }
        }}
      >
        <Field label="Motif de révocation *">
          <Textarea required rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="danger" disabled={busy}>{busy ? 'Révocation…' : 'Révoquer'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function LocalLicenseDetailModal({
  lic,
  savedFullCode,
  clientName,
  canWrite,
  onClose,
  onCopy,
  onPrint,
  onShare,
  onUpdate,
  onRevoke,
  onDelete,
}: {
  lic: LicenseRecord;
  savedFullCode?: string;
  clientName: string;
  canWrite: boolean;
  onClose: () => void;
  onCopy: (value: string) => void;
  onPrint: () => void;
  onShare?: () => void;
  onUpdate: (patch: Partial<Pick<LicenseRecord, 'status' | 'expiresAt' | 'maxDevices' | 'cloudEnabled' | 'notes'>>, comment: string) => Promise<void>;
  onRevoke: () => void;
  onDelete?: () => void;
}) {
  const [notes, setNotes] = useState(lic.notes || '');
  const [expiresAt, setExpiresAt] = useState(lic.expiresAt || '');
  const displayCode =
    (!isMaskedLicenseCode(lic.licenseKey) ? lic.licenseKey : undefined) ||
    savedFullCode ||
    lic.licenseKey ||
    lic.number;
  return (
    <Modal open title={`${lic.number} — ${lic.productName}`} subtitle={`${clientName} · ${LICENSE_MODE_LABELS[lic.licenseMode]} · ${LICENSE_PLAN_LABELS[lic.type] || lic.type}`} onClose={onClose} size="md">
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2.5 dark:border-blue-900/60 dark:bg-blue-950/30">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-blue-700 dark:text-blue-300">Code de licence</div>
            <div className="select-all break-all font-mono text-sm font-bold tracking-wide text-slate-900 dark:text-slate-100">{displayCode}</div>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <Button size="sm" variant="primary" onClick={() => onCopy(displayCode)}>
              <Copy className="h-3.5 w-3.5" /> Copier
            </Button>
            {onShare && (
              <Button size="sm" variant="secondary" onClick={onShare}>
                <Share2 className="h-3.5 w-3.5" /> Partager
              </Button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div><span className="text-slate-500">Dossier :</span> <span className="font-mono font-semibold">{lic.number}</span></div>
          <div><span className="text-slate-500">Statut :</span> <StatusLabel label={lic.status} /></div>
          <div><span className="text-slate-500">Émise :</span> {dateFr(lic.issuedAt)}</div>
          <div><span className="text-slate-500">Paiement :</span> {lic.paymentReference || 'Interne'}</div>
          <div><span className="text-slate-500">Cloud :</span> {lic.cloudEnabled ? `${formatBytes(lic.cloudQuotaBytes)} · ${lic.cloudRequestsDay} req/j` : 'Désactivé'}</div>
          <div><span className="text-slate-500">Appareils max :</span> {lic.maxDevices}</div>
        </div>
        {canWrite && (
          <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
            <Field label="Expiration (vide = à vie)"><Input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} /></Field>
            <Field label="Notes"><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="primary" onClick={() => onUpdate({ expiresAt, notes }, 'Mise à jour dossier')}>Enregistrer</Button>
                {lic.status === 'active' && (
                  <Button size="sm" variant="secondary" onClick={() => onUpdate({ status: 'suspendue' }, 'Suspendue manuellement')}>Suspendre</Button>
                )}
                {lic.status === 'suspendue' && (
                  <Button size="sm" variant="secondary" onClick={() => onUpdate({ status: 'active' }, 'Réactivée')}>Réactiver</Button>
                )}
                {lic.status !== 'révoquée' && (
                  <Button size="sm" variant="danger" onClick={onRevoke}>Révoquer</Button>
                )}
                <Button size="sm" variant="ghost" onClick={onPrint}><Printer className="h-3.5 w-3.5" /> Certificat</Button>
              </div>
              {onDelete && (
                <Button size="sm" variant="ghost" onClick={onDelete} className="text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40">
                  <Trash2 className="h-3.5 w-3.5" /> Supprimer
                </Button>
              )}
            </div>
          </div>
        )}
        <div className="border-t border-slate-200 pt-3 dark:border-slate-800">
          <div className="mb-1 text-xs font-semibold text-slate-500">Historique</div>
          <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
            {(lic.history || []).map((h, i) => (
              <li key={i}>{dateFr(h.at)} — {h.stage} {h.comment ? `· ${h.comment}` : ''} {h.by ? `(${h.by})` : ''}</li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  );
}

function SaveVaultModal({
  hasExistingVault,
  bioCaps,
  onClose,
  onSave,
}: {
  hasExistingVault: boolean;
  bioCaps: BiometricCapabilities;
  onClose: () => void;
  onSave: (pin: string, enableBiometric: boolean) => Promise<void>;
}) {
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [enableBio, setEnableBio] = useState(bioCaps.ready);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <Modal
      open
      title={hasExistingVault ? 'Changer le code PIN (4 chiffres)' : 'Enregistrer le jeton avec PIN & biométrie'}
      subtitle="Chiffrement local AES-GCM 256 (PBKDF2 210 000 itérations). Le jeton n’est jamais sauvegardé en clair."
      onClose={onClose}
      size="sm"
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setErr('');
          if (!isValidPin4(pin)) {
            setErr('Le code PIN doit contenir exactement 4 chiffres.');
            return;
          }
          if (pin !== confirmPin) {
            setErr('Les deux codes PIN ne correspondent pas.');
            return;
          }
          setBusy(true);
          try {
            await onSave(pin, enableBio);
          } catch (submitErr) {
            setErr(submitErr instanceof Error ? submitErr.message : 'Erreur d’enregistrement.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Code PIN (4 chiffres) *">
            <Input
              type="password"
              inputMode="numeric"
              maxLength={4}
              pattern="\d{4}"
              required
              autoComplete="new-password"
              placeholder="••••"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="text-center font-mono text-base tracking-[0.4em]"
            />
          </Field>
          <Field label="Confirmer le PIN *">
            <Input
              type="password"
              inputMode="numeric"
              maxLength={4}
              pattern="\d{4}"
              required
              autoComplete="new-password"
              placeholder="••••"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="text-center font-mono text-base tracking-[0.4em]"
            />
          </Field>
        </div>

        <label className={`flex items-start gap-2 rounded-lg border p-3 text-xs ${bioCaps.ready ? 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/40' : 'border-slate-200 bg-slate-50/50 opacity-70 dark:border-slate-800'}`}>
          <input
            type="checkbox"
            checked={bioCaps.ready && enableBio}
            disabled={!bioCaps.ready}
            onChange={(e) => setEnableBio(e.target.checked)}
            className="mt-0.5"
          />
          <div>
            <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
              <Fingerprint className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              Activer aussi le déverrouillage biométrique
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {bioCaps.ready
                ? 'Utilise Touch ID, Face ID, Windows Hello ou empreinte digitale avec clé matérielle non exportable.'
                : bioCaps.reason || 'Non détecté sur cet appareil.'}
            </div>
          </div>
        </label>

        {err && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
            {err}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy || pin.length !== 4 || confirmPin.length !== 4}>
            <Lock className="h-3.5 w-3.5" /> {busy ? 'Chiffrement…' : 'Enregistrer'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function CfLicenseDetailModal({
  initialLic,
  savedCode,
  session,
  cfApps,
  canWrite,
  onClose,
  onNotify,
  onCachePlainCode,
  onAttachPlainCode,
  onUpdated,
  onOpenQuotas,
  onRevoke,
  onDelete,
  onImportOne,
  onSyncMirroredLocal,
}: {
  initialLic: CfLicense;
  savedCode?: string;
  session: CfSession;
  cfApps: CfApp[];
  canWrite: boolean;
  onClose: () => void;
  onNotify: (text: string, kind?: 'ok' | 'err' | 'info') => void;
  onCachePlainCode?: (licId: string, plainCode: string) => void;
  onAttachPlainCode?: (lic: CfLicense, plainCode: string) => Promise<void>;
  onUpdated: () => Promise<void>;
  onOpenQuotas: (lic: CfLicense) => void;
  onRevoke: (lic: CfLicense) => void;
  onDelete: (lic: CfLicense) => void;
  onImportOne?: (lic: CfLicense) => Promise<void>;
  onSyncMirroredLocal: (lic: CfLicense, patch: { maxDevices: number; expiresAt: string | null; notes: string }) => Promise<void>;
}) {
  const [lic, setLic] = useState<CfLicense>(initialLic);
  const [cloudInfo, setCloudInfo] = useState<CfCloudEntitlements | null>(
    initialLic.cloudEnabled !== undefined
      ? {
          enabled: Boolean(initialLic.cloudEnabled),
          maxBytes: initialLic.cloudMaxBytes ?? DEFAULT_LICENSE_CLOUD_BYTES,
          requestsDay: initialLic.cloudRequestsDay ?? DEFAULT_LICENSE_REQUESTS_DAY,
        }
      : null
  );
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [attachingCode, setAttachingCode] = useState(false);

  const [customerName, setCustomerName] = useState(initialLic.customerName || '');
  const [customerEmail, setCustomerEmail] = useState(initialLic.customerEmail || '');
  const [customerPhone, setCustomerPhone] = useState(initialLic.customerPhone || '');
  const [plan, setPlan] = useState(initialLic.plan || 'annual');
  const [licenseMode, setLicenseMode] = useState<LicenseMode>(initialLic.licenseMode || 'individual');
  const [maxDevices, setMaxDevices] = useState(String(initialLic.maxDevices || 1));
  const [paymentReference, setPaymentReference] = useState(initialLic.paymentReference || '');
  const [expiresAt, setExpiresAt] = useState(initialLic.expiresAt ? String(initialLic.expiresAt).slice(0, 10) : '');
  const [notes, setNotes] = useState(initialLic.notes || '');

  useEffect(() => {
    let cancelled = false;
    setLoadingDetail(true);
    void (async () => {
      try {
        const [detailRes, cloudRes] = await Promise.allSettled([
          fetchCfLicenseDetail(session, initialLic.id),
          fetchCfLicenseCloud(session, initialLic.id),
        ]);
        if (cancelled) return;
        if (detailRes.status === 'fulfilled') {
          const d = detailRes.value;
          setLic(d);
          if (d.code && !isMaskedLicenseCode(d.code)) {
            onCachePlainCode?.(d.id, d.code);
          }
          setCustomerName(d.customerName || '');
          setCustomerEmail(d.customerEmail || '');
          setCustomerPhone(d.customerPhone || '');
          setPlan(d.plan || 'annual');
          setLicenseMode(d.licenseMode || 'individual');
          setMaxDevices(String(d.maxDevices || 1));
          setPaymentReference(d.paymentReference || '');
          setExpiresAt(d.expiresAt ? String(d.expiresAt).slice(0, 10) : '');
          setNotes(d.notes || '');
        }
        if (cloudRes.status === 'fulfilled') {
          setCloudInfo(cloudRes.value);
        }
      } finally {
        if (!cancelled) setLoadingDetail(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialLic.id, session]);

  const effectiveFullCode =
    (lic.code && !isMaskedLicenseCode(lic.code) ? lic.code.trim() : undefined) || savedCode;

  const matchedApp = cfApps.find((a) => a.productId.toUpperCase() === (lic.productId || '').toUpperCase());
  const devices = lic.devices || [];

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const devNum = Math.min(10, Math.max(1, Math.round(Number(maxDevices) || 1)));
    const nextExpiry = expiresAt.trim() ? expiresAt.trim() : null;
    setSaving(true);
    try {
      const updated = await updateCfLicense(session, lic.id, {
        customerName: customerName.trim() || lic.customerName,
        customerEmail: customerEmail.trim(),
        customerPhone: customerPhone.trim() || undefined,
        paymentReference: paymentReference.trim(),
        maxDevices: devNum,
        plan,
        licenseMode: plan === 'owner' ? 'owner_master' : licenseMode,
        expiresAt: nextExpiry,
        notes: notes.trim(),
      });
      const merged: CfLicense = updated
        ? { ...lic, ...updated }
        : {
            ...lic,
            customerName: customerName.trim() || lic.customerName,
            customerEmail: customerEmail.trim(),
            customerPhone: customerPhone.trim() || undefined,
            paymentReference: paymentReference.trim(),
            maxDevices: devNum,
            plan,
            licenseMode: plan === 'owner' ? 'owner_master' : licenseMode,
            expiresAt: nextExpiry,
            notes: notes.trim(),
          };
      setLic(merged);
      await onSyncMirroredLocal(merged, {
        maxDevices: devNum,
        expiresAt: nextExpiry,
        notes: notes.trim(),
      });
      onNotify('Licence Cloudflare D1 mise à jour.', 'ok');
      await onUpdated();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Erreur lors de la modification D1.', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleReactivate = async () => {
    setSaving(true);
    try {
      await reactivateCfLicense(session, lic.id);
      setLic((prev) => ({ ...prev, status: 'active' }));
      onNotify('Licence réactivée sur Cloudflare D1.', 'ok');
      await onUpdated();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Impossible de réactiver sur Cloudflare D1.', 'err');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      title={`Licence Cloudflare D1 — ${lic.productId}${matchedApp?.name ? ` (${matchedApp.name})` : ''}`}
      subtitle={`ID D1 : ${lic.id}${lic.codePrefix ? ` · Préfixe : ${lic.codePrefix}…` : ''}`}
      onClose={onClose}
      size="lg"
    >
      <div className="space-y-4">
        {/* Prominent copyable license code block */}
        <div className={`space-y-2.5 rounded-lg border px-3 py-2.5 ${effectiveFullCode ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/30' : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/40'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className={`text-[11px] font-medium ${effectiveFullCode ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500'}`}>
                {effectiveFullCode ? 'Code de licence complet (visible et copiable)' : 'Identifiant / préfixe D1 (seul le hash SHA-256 existe sur Cloudflare)'}
              </div>
              <div className="select-all break-all font-mono text-sm font-bold tracking-wide text-slate-900 dark:text-slate-100">
                {effectiveFullCode || (lic.codePrefix ? `${lic.codePrefix}…` : lic.id)}
              </div>
            </div>
            <Button
              size="sm"
              variant={effectiveFullCode ? 'primary' : 'secondary'}
              onClick={async () => {
                const val = effectiveFullCode || lic.codePrefix || lic.id;
                try {
                  await navigator.clipboard.writeText(val);
                  onNotify(effectiveFullCode ? 'Code de licence copié.' : 'Préfixe / ID D1 copié.', 'ok');
                } catch {
                  onNotify('Sélectionnez le code manuellement.', 'info');
                }
              }}
            >
              <Copy className="h-3.5 w-3.5" /> {effectiveFullCode ? 'Copier le code' : 'Copier ID / préfixe'}
            </Button>
          </div>
          {!effectiveFullCode && onAttachPlainCode && (
            <div className="flex flex-col gap-2 border-t border-slate-200/80 pt-2 sm:flex-row sm:items-center dark:border-slate-700/70">
              <Input
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={lic.codePrefix ? `Coller le code clair (${lic.codePrefix}…)` : 'Coller le code complet pour le mémoriser'}
                className="h-8 flex-1 font-mono text-xs"
              />
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={attachingCode || !manualCode.trim()}
                onClick={async () => {
                  const candidate = manualCode.trim();
                  if (!candidate) return;
                  if (
                    lic.codePrefix &&
                    lic.codePrefix.trim().length >= 4 &&
                    !candidate.toUpperCase().startsWith(lic.codePrefix.trim().toUpperCase())
                  ) {
                    onNotify(`Ce code ne correspond pas au préfixe D1 (${lic.codePrefix}…).`, 'err');
                    return;
                  }
                  setAttachingCode(true);
                  try {
                    await onAttachPlainCode(lic, candidate);
                    setManualCode('');
                  } finally {
                    setAttachingCode(false);
                  }
                }}
              >
                {attachingCode ? 'Enregistrement…' : 'Associer ce code'}
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex flex-wrap items-center gap-3">
            <StatusLabel label={lic.status} />
            <span>Créée : <strong className="font-mono">{lic.createdAt ? dateFr(lic.createdAt.slice(0, 10)) : '—'}</strong></span>
            <span>MàJ : <strong className="font-mono">{lic.updatedAt ? dateFr(lic.updatedAt.slice(0, 10)) : '—'}</strong></span>
            <span>Activations : <strong className="font-mono">{lic.activations ?? devices.length} / {lic.maxDevices}</strong></span>
          </div>
          {loadingDetail && <span className="text-[11px] text-slate-500">Chargement complet D1…</span>}
        </div>

        {/* Cloud & quick actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-800">
          <div>
            <span className="font-semibold text-slate-700 dark:text-slate-200">Droits Cloud V3 : </span>
            {cloudInfo ? (
              <span className="text-slate-600 dark:text-slate-300">
                {cloudInfo.enabled
                  ? `Activé (${formatBytes(cloudInfo.maxBytes)} · ${cloudInfo.requestsDay} req/jour)`
                  : 'Désactivé'}
              </span>
            ) : (
              <span className="text-slate-500">Non renseigné</span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => onOpenQuotas(lic)}>
              Modifier quotas Cloud
            </Button>
            {onImportOne && (
              <Button size="sm" variant="secondary" onClick={() => void onImportOne(lic)}>
                <Download className="h-3.5 w-3.5" /> Importer / MàJ en local
              </Button>
            )}
          </div>
        </div>

        {/* Registered devices */}
        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
            <Laptop className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            Appareils enregistrés ({devices.length || lic.activations || 0})
          </div>
          {devices.length > 0 ? (
            <ul className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
              {devices.map((d, i) => (
                <li key={d.deviceId || d.id || i} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                  <div>
                    <span className="font-medium text-slate-800 dark:text-slate-200">{d.label || d.deviceName || 'Appareil'}</span>
                    {d.platform && <span className="ml-2 text-slate-500">({d.platform}{d.appVersion ? ` v${d.appVersion}` : ''})</span>}
                    <div className="font-mono text-[11px] text-slate-500">{d.deviceId || d.id || '—'}</div>
                  </div>
                  <div className="text-right font-mono text-[11px] text-slate-500">
                    {d.activatedAt && <div>Activé : {dateFr(d.activatedAt.slice(0, 10))}</div>}
                    {d.lastSeenAt && <div>Vu : {dateFr(d.lastSeenAt.slice(0, 10))}</div>}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500">
              {(lic.activations ?? 0) > 0
                ? `${lic.activations} appareil(s) comptabilisé(s) côté D1 (liste détaillée non exposée par ce Worker).`
                : 'Aucun appareil encore activé pour cette licence.'}
            </p>
          )}
        </div>

        {/* Editable fields form */}
        <form onSubmit={(e) => void handleSave(e)} className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">Informations modifiables (PATCH D1)</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Nom du titulaire (optionnel)">
              <Input disabled={!canWrite} value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Titulaire libre" />
            </Field>
            <Field label="E-mail (optionnel)">
              <Input type="email" disabled={!canWrite} value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} />
            </Field>
            <Field label="Téléphone (optionnel)">
              <Input disabled={!canWrite} value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="Optionnel" />
            </Field>
            <Field label="Référence paiement (optionnelle)">
              <Input disabled={!canWrite} value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} placeholder="Optionnel" />
            </Field>
            <Field label="Formule commerciale">
              <Select
                disabled={!canWrite}
                value={plan}
                onChange={(e) => {
                  const next = e.target.value;
                  setPlan(next);
                  if (next === 'owner') setLicenseMode('owner_master');
                  else if (licenseMode === 'owner_master') setLicenseMode('individual');
                }}
              >
                <option value="monthly">Mensuelle (30 j)</option>
                <option value="annual">Annuelle (365 j)</option>
                <option value="lifetime">À vie</option>
                <option value="test_day">Test interne (1 j)</option>
                <option value="owner">OWNER MASTER</option>
              </Select>
            </Field>
            <Field label="Mode d’accès V3">
              <Select
                disabled={!canWrite}
                value={plan === 'owner' ? 'owner_master' : licenseMode}
                onChange={(e) => {
                  const nextMode = e.target.value as LicenseMode;
                  setLicenseMode(nextMode);
                  if (nextMode === 'owner_master') setPlan('owner');
                  else if (plan === 'owner') setPlan('annual');
                }}
              >
                <option value="individual">Individuelle</option>
                <option value="collaborative">Collaborative (Workspace)</option>
                <option value="owner_master">OWNER MASTER</option>
              </Select>
            </Field>
            <Field label="Appareils max (1–10)">
              <Input type="number" min={1} max={10} disabled={!canWrite} value={maxDevices} onChange={(e) => setMaxDevices(e.target.value)} />
            </Field>
            <Field label="Expiration (vide = à vie)">
              <Input type="date" disabled={!canWrite} value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
            </Field>
          </div>
          <Field label="Notes / commentaire D1">
            <Textarea rows={2} disabled={!canWrite} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex flex-wrap gap-2">
              {canWrite && lic.status === 'active' && (
                <Button type="button" size="sm" variant="danger" onClick={() => onRevoke(lic)}>
                  Révoquer
                </Button>
              )}
              {canWrite && lic.status !== 'active' && (
                <Button type="button" size="sm" variant="secondary" disabled={saving} onClick={() => void handleReactivate()}>
                  <RotateCcw className="h-3.5 w-3.5" /> Réactiver
                </Button>
              )}
              {canWrite && (
                <Button type="button" size="sm" variant="ghost" onClick={() => onDelete(lic)} className="text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40">
                  <Trash2 className="h-3.5 w-3.5" /> Supprimer
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => setShowRaw((v) => !v)}>
                {showRaw ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                JSON brut D1
              </Button>
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={onClose}>Fermer</Button>
              {canWrite && (
                <Button type="submit" variant="primary" disabled={saving}>
                  {saving ? 'Enregistrement…' : 'Enregistrer sur D1'}
                </Button>
              )}
            </div>
          </div>
        </form>

        {showRaw && (
          <pre className="max-h-60 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
            {JSON.stringify(lic.raw || lic, null, 2)}
          </pre>
        )}
      </div>
    </Modal>
  );
}


