import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  BarChart3,
  BookOpen,
  Boxes,
  FolderKanban,
  HardDrive,
  KeyRound,
  LayoutDashboard,
  Lock,
  Menu,
  Moon,
  Palette,
  ReceiptText,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  APP_VERSION,
  can,
  DEFAULT_WORKER_URL,
  defaultCompanyConfig,
  DomainError,
  uid,
  type ValidatedBackup,
} from './domain/domain';
import {
  applyAppearanceToDocument,
  loadLocalAppearance,
  saveLocalAppearance,
} from './lib/appearance';
import {
  formatRemainingTime,
  verifyActivationAtLaunch,
  type V31ActivationState,
} from './lib/activation';
import {
  getAppLockMeta,
  isAppUnlockedThisSession,
  markAppUnlockedThisSession,
  type AppLockMeta,
} from './lib/appLock';
import {
  exportBackupToLocalAndDownloads,
  getAutoBackupEnabled,
  saveLocalBrowserBackup,
} from './lib/backup';
import { auth, googleProvider } from './lib/firebase';
import type { SharePayload } from './lib/share';
import {
  addInvite,
  advanceProject,
  confirmPayment,
  convertLead,
  createBlueprint,
  createClient,
  createCredit,
  createInvoice,
  createLead,
  createLicenseRecord,
  createOperation,
  createOrderFromQuote,
  createPayment,
  createProduct,
  createProject,
  createQuote,
  deleteBlueprint,
  deleteLicenseRecord,
  duplicateQuote,
  importBackupToWorkspace,
  loadUserAppearance,
  loadWorkspace,
  moveLead,
  rejectPayment,
  removeInvite,
  resetLocalWorkspaceData,
  resolveActiveLocalMember,
  saveCompanyConfig,
  saveUserAppearance,
  seedDemoWorkspace,
  setActiveLocalMemberUid,
  setOrderStatus,
  setQuoteStatus,
  syncCfLicensesToLocal,
  syncCfProductsToCatalogue,
  updateBlueprint,
  updateClient,
  updateDraftQuote,
  updateLicenseRecord,
  updateMemberRole,
  updateOperation,
  updateProduct,
  updateProject,
} from './lib/store';
import type {
  CfSession,
  CompanyConfig,
  MemberRecord,
  QuoteRecord,
  ResourceKey,
  Role,
  RouteId,
  UserAppearancePref,
  WorkspaceState,
} from './types';
import { ActivationScreen } from './components/ActivationScreen';
import { AdminView } from './components/AdminView';
import { AiAssistantDrawer } from './components/AiAssistantDrawer';
import { AppearanceModal } from './components/AppearancePanel';
import { AppLockScreen } from './components/AppLockScreen';
import { AuditView } from './components/AuditView';
import { BlueprintView } from './components/BlueprintView';
import { CatalogueView } from './components/CatalogueView';
import { CommandPalette } from './components/CommandPalette';
import { CrmView } from './components/CrmView';
import { DashboardView } from './components/DashboardView';
import { GuideView } from './components/GuideView';
import { LicensesView } from './components/LicensesView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OperationsView } from './components/OperationsView';
import { PrintModal, type PrintPayload } from './components/PrintModal';
import { ProjectsView } from './components/ProjectsView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QuoteModal } from './components/QuoteModal';
import { ReportingView } from './components/ReportingView';
import { SalesView } from './components/SalesView';
import { ShareModal } from './components/ShareModal';
import { AppErrorBoundary, Button, SkeletonRows, ToastContainer, type ToastMessage } from './components/ui';

interface NavItem {
  id: RouteId;
  label: string;
  category: string;
  res: ResourceKey;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_GROUPS: Array<{ category: string; items: NavItem[] }> = [
  {
    category: 'Pilotage',
    items: [
      { id: 'dashboard', label: 'Vue d’ensemble', category: 'Pilotage', res: 'dashboard', icon: LayoutDashboard },
      { id: 'reporting', label: 'Statistiques & BI', category: 'Pilotage', res: 'reporting', icon: BarChart3 },
    ],
  },
  {
    category: 'Commerce & Offres',
    items: [
      { id: 'crm', label: 'Clients & Prospects', category: 'Commerce & Offres', res: 'crm', icon: Users },
      { id: 'conception', label: 'Studio de conception', category: 'Commerce & Offres', res: 'conception', icon: Sparkles },
      { id: 'catalogue', label: 'Catalogue Produits', category: 'Commerce & Offres', res: 'catalogue', icon: Boxes },
      { id: 'ventes', label: 'Devis & Facturation', category: 'Commerce & Offres', res: 'ventes', icon: ReceiptText },
    ],
  },
  {
    category: 'Livraison & Licences',
    items: [
      { id: 'projets', label: 'Projets sur mesure', category: 'Livraison & Licences', res: 'projets', icon: FolderKanban },
      { id: 'licences', label: 'Licences & Cloud V3', category: 'Livraison & Licences', res: 'licences', icon: KeyRound },
      { id: 'operations', label: 'Livraisons & Support', category: 'Livraison & Licences', res: 'operations', icon: Wrench },
    ],
  },
  {
    category: 'Gouvernance',
    items: [
      { id: 'admin', label: 'Paramètres & Sauvegardes', category: 'Gouvernance', res: 'admin', icon: Settings },
      { id: 'journal', label: 'Journal d’audit', category: 'Gouvernance', res: 'journal', icon: ScrollText },
      { id: 'guide', label: 'Guide utilisateur', category: 'Gouvernance', res: 'guide', icon: BookOpen },
    ],
  },
];

const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

const EMPTY_STATE: WorkspaceState = {
  config: defaultCompanyConfig(),
  members: [],
  invites: [],
  counters: {},
  clients: [],
  leads: [],
  products: [],
  quotes: [],
  orders: [],
  invoices: [],
  credits: [],
  payments: [],
  projects: [],
  licenses: [],
  operations: [],
  blueprints: [],
  audit: [],
};

function friendlyErrorMessage(err: unknown): string {
  if (err instanceof DomainError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Une erreur inattendue est survenue.';
}

export default function App() {
  const [appearance, setAppearance] = useState<UserAppearancePref>(() => {
    const initial = loadLocalAppearance();
    applyAppearanceToDocument(initial);
    return initial;
  });
  const dark = appearance.themeMode === 'dark';
  const [appearanceOpen, setAppearanceOpen] = useState(false);

  // AppForge V3.1 Mandatory Launch Activation Gate (no free unactivated offline mode)
  const [activationChecked, setActivationChecked] = useState(false);
  const [activation, setActivation] = useState<V31ActivationState | null>(null);
  const [activationReason, setActivationReason] = useState('');
  const [forceActivationModal, setForceActivationModal] = useState(false);

  // Firebase Auth strictly dedicated to Assistant IA & optional AI history
  const [aiUser, setAiUser] = useState<User | null>(null);
  const [aiAuthBusy, setAiAuthBusy] = useState(false);

  // Local-first Workspace operator & state
  const [member, setMember] = useState<MemberRecord>(() => resolveActiveLocalMember());
  const [state, setState] = useState<WorkspaceState>(EMPTY_STATE);
  const [loadingData, setLoadingData] = useState(false);
  const [route, setRoute] = useState<RouteId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // AppForge V3 Cloudflare Admin credentials live STRICTLY in React memory (never persisted in plaintext!)
  const [cfSession, setCfSession] = useState<CfSession>({
    mode: 'bearer',
    bearerToken: '',
    ownerToken: '',
    installationId: '',
    workerUrl: DEFAULT_WORKER_URL,
  });

  // Global modals
  const [quoteModal, setQuoteModal] = useState<{
    open: boolean;
    editing: QuoteRecord | null;
    defaultClientId?: string;
    presetLines?: Array<{ productId: string; designation: string; qty: string; price: string; discount: string }>;
    presetNotes?: string;
    fromBlueprintId?: string;
  }>({
    open: false,
    editing: null,
  });
  const [blueprintPreset, setBlueprintPreset] = useState<{ leadId?: string; clientId?: string }>({});
  const [licensePrefill, setLicensePrefill] = useState<{ productId?: string; clientId?: string; nonce: number } | null>(null);
  const [appLockMeta, setAppLockMeta] = useState<AppLockMeta>(() => getAppLockMeta());
  const [appLocked, setAppLocked] = useState<boolean>(() => {
    const m = getAppLockMeta();
    return m.enabled && !isAppUnlockedThisSession();
  });

  // Lock on app resume / background return when lockOnResume is enabled
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && appLockMeta.enabled && appLockMeta.lockOnResume) {
        markAppUnlockedThisSession(false);
        setAppLocked(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [appLockMeta.enabled, appLockMeta.lockOnResume]);

  const handleLockAppNow = useCallback(() => {
    if (!appLockMeta.enabled) return;
    markAppUnlockedThisSession(false);
    setAppLocked(true);
  }, [appLockMeta.enabled]);

  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiInitialPrompt, setAiInitialPrompt] = useState('');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [printPayload, setPrintPayload] = useState<PrintPayload>(null);
  const [sharePayload, setSharePayload] = useState<SharePayload | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((text: string, kind: 'ok' | 'err' | 'info' = 'ok') => {
    const id = uid();
    setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Theme & font application + localStorage sync
  useEffect(() => {
    applyAppearanceToDocument(appearance);
    saveLocalAppearance(appearance);
  }, [appearance]);

  const handleAppearanceChange = useCallback(
    (next: UserAppearancePref) => {
      setAppearance(next);
      void saveUserAppearance(aiUser?.uid || member.uid, next).catch(() => {
        // Non-blocking background sync
      });
    },
    [aiUser?.uid, member.uid]
  );

  // Ctrl+K / Cmd+K global search shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Firebase Auth listener strictly for Assistant IA
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setAiUser(fbUser);
      if (fbUser) {
        void loadUserAppearance(fbUser.uid)
          .then((remotePref) => {
            if (remotePref) setAppearance(remotePref);
          })
          .catch(() => {
            // Keep local appearance
          });
      }
    });
    return () => unsub();
  }, []);

  const handleSignInAi = useCallback(async () => {
    setAiAuthBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      notify('Compte Google connecté pour l’Assistant IA.', 'ok');
    } catch (err) {
      notify(friendlyErrorMessage(err), 'err');
    } finally {
      setAiAuthBusy(false);
    }
  }, [notify]);

  const handleSignOutAi = useCallback(async () => {
    setAiAuthBusy(true);
    try {
      await signOut(auth);
      notify('Session Assistant IA déconnectée.', 'info');
    } catch (err) {
      notify(friendlyErrorMessage(err), 'err');
    } finally {
      setAiAuthBusy(false);
    }
  }, [notify]);

  const refresh = useCallback(
    async (activeMember?: MemberRecord | null) => {
      const m = activeMember ?? member;
      if (!m || !m.active) return;
      setLoadingData(true);
      try {
        const next = await loadWorkspace(m);
        setState(next);
        if (
          getAutoBackupEnabled() &&
          next.clients.length + next.products.length + next.quotes.length + next.licenses.length + next.blueprints.length > 0
        ) {
          saveLocalBrowserBackup(next);
        }
        setCfSession((prev) => ({
          ...prev,
          workerUrl:
            prev.workerUrl && prev.workerUrl !== DEFAULT_WORKER_URL
              ? prev.workerUrl
              : next.config.workerUrl || DEFAULT_WORKER_URL,
        }));
      } catch (err) {
        notify(friendlyErrorMessage(err), 'err');
      } finally {
        setLoadingData(false);
      }
    },
    [member, notify]
  );

  // Mandatory V3.1 Activation Verification on launch and when coming back online
  const revalidateActivation = useCallback(async () => {
    const workerUrl = state.config.workerUrl || cfSession.workerUrl || DEFAULT_WORKER_URL;
    const res = await verifyActivationAtLaunch(workerUrl);
    if (res.valid && res.state) {
      setActivation(res.state);
      setActivationReason('');
    } else {
      setActivation(null);
      setActivationReason(res.reason || 'Activation AppForge V3.1 requise.');
    }
    setActivationChecked(true);
  }, [cfSession.workerUrl, state.config.workerUrl]);

  useEffect(() => {
    void revalidateActivation();
    const onOnline = () => {
      void revalidateActivation();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [revalidateActivation]);

  // Load local workspace whenever activated or active operator changes
  useEffect(() => {
    if (!activation?.active) return;
    const resolved = resolveActiveLocalMember();
    setMember(resolved);
    const firstPermitted = NAV_ITEMS.find((n) => can(resolved.role, n.res, 'r'))?.id || 'dashboard';
    setRoute((curr) => {
      const currItem = NAV_ITEMS.find((n) => n.id === curr);
      return currItem && can(resolved.role, currItem.res, 'r') ? curr : firstPermitted;
    });
    void refresh(resolved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activation?.active, activation?.installationId]);

  const handleSwitchMember = useCallback(
    async (memberUid: string) => {
      try {
        const nextMember = setActiveLocalMemberUid(memberUid);
        setMember(nextMember);
        const firstPermitted = NAV_ITEMS.find((n) => can(nextMember.role, n.res, 'r'))?.id || 'dashboard';
        setRoute((curr) => {
          const currItem = NAV_ITEMS.find((n) => n.id === curr);
          return currItem && can(nextMember.role, currItem.res, 'r') ? curr : firstPermitted;
        });
        await refresh(nextMember);
        notify(`Profil opérateur actif : ${nextMember.name} (${nextMember.role}).`, 'info');
      } catch (err) {
        notify(friendlyErrorMessage(err), 'err');
      }
    },
    [notify, refresh]
  );

  const runAction = useCallback(
    async (fn: () => Promise<void>, successMsg?: string): Promise<boolean> => {
      try {
        await fn();
        if (successMsg) notify(successMsg, 'ok');
        await refresh();
        return true;
      } catch (err) {
        notify(friendlyErrorMessage(err), 'err');
        return false;
      }
    },
    [notify, refresh]
  );

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((g) => ({
        category: g.category,
        items: g.items.filter((n) => can(member.role, n.res, 'r')),
      })).filter((g) => g.items.length > 0),
    [member.role]
  );
  const visibleNav = useMemo(() => visibleGroups.flatMap((g) => g.items), [visibleGroups]);
  const currentNav = visibleNav.find((n) => n.id === route) || visibleNav[0];
  const mobileQuickNav = visibleNav.slice(0, 4);

  // V3.1 Launch Verification Splash
  if (!activationChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-slate-100">
        <div className="w-full max-w-sm rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-xl">
          <div className="mb-4 flex items-center justify-between">
            <div className="text-sm font-semibold">Vérification licence AppForge V3.1…</div>
            <span className="rounded bg-blue-950 px-1.5 py-0.5 font-mono text-[10px] text-blue-300">{APP_VERSION}</span>
          </div>
          <SkeletonRows rows={3} />
        </div>
      </div>
    );
  }

  // Mandatory V3.1 Activation Screen (no free unactivated offline mode)
  if (!activation || !activation.active || forceActivationModal) {
    return (
      <AppErrorBoundary>
        <ActivationScreen
          workerUrl={state.config.workerUrl || cfSession.workerUrl || DEFAULT_WORKER_URL}
          reason={activationReason}
          onActivated={(nextAct) => {
            setActivation(nextAct);
            setActivationReason('');
            setForceActivationModal(false);
            notify(
              nextAct.kind === 'trial'
                ? 'Essai officiel 7 jours activé via Cloudflare V3.1.'
                : `Licence ${nextAct.plan} activée (${nextAct.licenseMode}).`,
              'ok'
            );
          }}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </AppErrorBoundary>
    );
  }

  // Optional 4-digit PIN & biometric launch lock screen
  if (appLockMeta.enabled && appLocked) {
    return (
      <AppErrorBoundary>
        <AppLockScreen
          appName={state.config.name || 'AppForge Studio Business Ultimate'}
          onUnlocked={() => setAppLocked(false)}
          notify={notify}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </AppErrorBoundary>
    );
  }

  const navigate = (next: RouteId) => {
    setRoute(next);
    setMobileMenuOpen(false);
  };

  return (
    <AppErrorBoundary>
      <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        {/* Desktop Sidebar */}
        <aside className="hidden w-[260px] shrink-0 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">
          <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 px-5 dark:border-slate-800">
            <img
              src="/pwa-192x192.png"
              alt="AppForge Studio"
              className="h-8 w-8 shrink-0 rounded-lg object-cover ring-1 ring-slate-200 dark:ring-slate-700"
            />
            <div className="min-w-0">
              <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                {state.config.name || 'AppForge Studio Business Ultimate'}
              </div>
              <div className="flex items-center gap-1.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                <span>Business Ultimate · V3.1</span>
                <span className="rounded bg-blue-100 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                  {APP_VERSION}
                </span>
              </div>
            </div>
          </div>

          <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-4" aria-label="Navigation principale">
            {visibleGroups.map((group) => (
              <div key={group.category} className="space-y-0.5">
                <div className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                  {group.category}
                </div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = currentNav?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate(item.id)}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors ${
                        active
                          ? 'nav-accent-active font-semibold'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          <div className="border-t border-slate-200 p-4 dark:border-slate-800 space-y-2.5">
            <div className="rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] dark:bg-slate-800/70">
              <div className="flex items-center justify-between gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                <span className="inline-flex items-center gap-1 truncate">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  {activation.kind === 'trial' ? 'Essai 7j actif' : `Licence ${activation.plan}`}
                </span>
                {activation.ownerMaster && (
                  <span className="rounded bg-amber-100 px-1 py-0.2 font-mono text-[9px] text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                    OWNER
                  </span>
                )}
              </div>
              <div className="mt-0.5 truncate text-[10px] text-slate-500 dark:text-slate-400">
                {formatRemainingTime(activation.expiresAt)}
              </div>
            </div>

            <div>
              <div className="truncate text-xs font-medium text-slate-900 dark:text-slate-100">{member.name}</div>
              <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">{member.role} · Stockage local</div>
            </div>

            <div className="flex items-center gap-1.5">
              <Button size="sm" variant="secondary" className="flex-1" onClick={() => setForceActivationModal(true)}>
                <KeyRound className="h-3.5 w-3.5" /> Licence V3.1
              </Button>
              {appLockMeta.enabled && (
                <button
                  type="button"
                  title="Verrouiller l’application (PIN)"
                  onClick={handleLockAppNow}
                  aria-label="Verrouiller l’application"
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Lock className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                title="Personnaliser thème & police"
                onClick={() => setAppearanceOpen(true)}
                aria-label="Personnaliser thème et police"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Palette className="h-4 w-4" />
              </button>
              <button
                type="button"
                title={dark ? 'Passer au thème clair' : 'Passer au thème sombre'}
                onClick={() => handleAppearanceChange({ ...appearance, themeMode: dark ? 'light' : 'dark' })}
                aria-label="Basculer le thème"
                className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
            <div className="relative z-10 flex w-72 max-w-[82vw] flex-col bg-white dark:bg-slate-900">
              <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="truncate text-sm font-semibold">
                    {state.config.name || 'AppForge Studio Business Ultimate'}
                  </span>
                  <span className="shrink-0 rounded bg-blue-100 px-1.5 py-0.2 font-mono text-[10px] font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                    {APP_VERSION}
                  </span>
                </div>
                <button type="button" onClick={() => setMobileMenuOpen(false)} aria-label="Fermer le menu">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 space-y-4 overflow-y-auto px-3 py-3">
                {visibleGroups.map((group) => (
                  <div key={group.category} className="space-y-0.5">
                    <div className="px-3 pb-1 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                      {group.category}
                    </div>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = currentNav?.id === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => navigate(item.id)}
                          className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium ${
                            active
                              ? 'nav-accent-active font-semibold'
                              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ))}
              </nav>
              <div className="border-t border-slate-200 p-4 dark:border-slate-800 space-y-2.5">
                <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] dark:bg-slate-800/70">
                  <div className="font-medium text-emerald-700 dark:text-emerald-400">
                    {activation.kind === 'trial' ? 'Essai 7j actif' : `Licence ${activation.plan}`} · {formatRemainingTime(activation.expiresAt)}
                  </div>
                </div>
                <div>
                  <div className="text-xs font-medium">{member.name}</div>
                  <div className="text-[11px] text-slate-500">{member.role} · Stockage local</div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" className="flex-1" onClick={() => setForceActivationModal(true)}>
                    <KeyRound className="h-3.5 w-3.5" /> Licence
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setAppearanceOpen(true)}>
                    <Palette className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleAppearanceChange({ ...appearance, themeMode: dark ? 'light' : 'dark' })}
                  >
                    {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Main Column */}
        <div className="flex min-w-0 flex-1 flex-col">
          <OfflineIndicator />

          <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-3 backdrop-blur lg:h-16 lg:px-6 dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex min-w-0 items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Ouvrir le menu"
                className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="min-w-0">
                {currentNav && (
                  <div className="hidden text-[11px] text-slate-400 sm:block dark:text-slate-500">
                    {currentNav.category}
                  </div>
                )}
                <h1 className="truncate text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
                  {currentNav?.label || 'AppForge Studio Business Ultimate'}
                </h1>
              </div>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <Button
                size="sm"
                variant="secondary"
                title="Recherche globale (Ctrl+K)"
                onClick={() => setCommandPaletteOpen(true)}
              >
                <Search className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">Rechercher</span>
              </Button>
              <PWAInstallButton compact />
              {can(member.role, 'admin', 'r') && (
                <Button
                  size="sm"
                  variant="secondary"
                  title="Sauvegarder localement et exporter vers Download/backup"
                  onClick={async () => {
                    try {
                      const res = await exportBackupToLocalAndDownloads(state);
                      notify(
                        res.delivery === 'capacitor'
                          ? `Sauvegarde locale + enregistrée dans ${res.folderName}/${res.snapshot.filename}.`
                          : res.delivery === 'directory'
                            ? `Sauvegarde locale + enregistrée dans le dossier « ${res.folderName} ».`
                            : `Sauvegarde locale + téléchargée (Backup-${res.snapshot.filename}) dans Téléchargements.`,
                        'ok'
                      );
                    } catch (err) {
                      notify(friendlyErrorMessage(err), 'err');
                    }
                  }}
                >
                  <HardDrive className="h-3.5 w-3.5" />
                  <span className="hidden md:inline">Sauvegarder</span>
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                title="Personnaliser le thème, la couleur et la police"
                onClick={() => setAppearanceOpen(true)}
                className="hidden sm:inline-flex"
              >
                <Palette className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">Apparence</span>
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => setAiDrawerOpen(true)}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Assistant IA</span>
              </Button>
              <Button size="sm" variant="secondary" disabled={loadingData} onClick={() => void refresh()}>
                <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                <span className="hidden md:inline">Actualiser</span>
              </Button>
            </div>
          </header>

          <main className="flex-1 overflow-x-hidden p-4 pb-24 lg:p-6 lg:pb-8">
            <div className="mx-auto max-w-[1440px]">
              {loadingData && !state.clients.length && !state.products.length ? (
                <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                  <SkeletonRows rows={6} />
                </div>
              ) : currentNav?.id === 'dashboard' ? (
                <DashboardView
                  state={state}
                  member={member}
                  onNavigate={navigate}
                />
              ) : currentNav?.id === 'crm' ? (
                <CrmView
                  state={state}
                  member={member}
                  onCreateLead={(d) => runAction(() => createLead(member, d), 'Prospect créé.')}
                  onMoveLead={async (id, stage) => {
                    await runAction(() => moveLead(member, state, id, stage), `Prospect déplacé vers « ${stage} ».`);
                  }}
                  onConvertLead={async (id) => {
                    await runAction(() => convertLead(member, state, id), 'Prospect converti en client.');
                  }}
                  onCreateClient={(d) =>
                    runAction(async () => {
                      await createClient(member, d);
                    }, 'Client créé.')
                  }
                  onUpdateClient={(id, d) => runAction(() => updateClient(member, id, d), 'Client mis à jour.')}
                  onNewQuoteForClient={(clientId) => setQuoteModal({ open: true, editing: null, defaultClientId: clientId })}
                  onEmitLicenseForClient={(clientId) => {
                    setLicensePrefill({ clientId, nonce: Date.now() });
                    setRoute('licences');
                  }}
                  onStartBlueprint={(preset) => {
                    setBlueprintPreset(preset);
                    setRoute('conception');
                  }}
                  onShareClient={(client) => setSharePayload({ kind: 'client', item: client })}
                />
              ) : currentNav?.id === 'conception' ? (
                <BlueprintView
                  state={state}
                  member={member}
                  aiUser={aiUser}
                  aiAuthBusy={aiAuthBusy}
                  onSignInAi={handleSignInAi}
                  initialLeadId={blueprintPreset.leadId}
                  initialClientId={blueprintPreset.clientId}
                  onClearPreset={() => setBlueprintPreset({})}
                  onSaveBlueprint={async (existingId, payload) => {
                    try {
                      if (existingId) {
                        await updateBlueprint(member, existingId, payload);
                        notify('Dossier de conception mis à jour.', 'ok');
                        await refresh();
                        const existing = state.blueprints.find((b) => b.id === existingId);
                        return { id: existingId, number: existing?.number || 'CDC' };
                      }
                      const created = await createBlueprint(member, payload);
                      notify(`Dossier ${created.number} enregistré.`, 'ok');
                      await refresh();
                      return created;
                    } catch (err) {
                      notify(friendlyErrorMessage(err), 'err');
                      return null;
                    }
                  }}
                  onDeleteBlueprint={async (id, label) => {
                    await runAction(() => deleteBlueprint(member, id, label), 'Dossier supprimé.');
                  }}
                  onCreateQuoteFromBlueprint={({ blueprintId, clientId, notes, lines }) => {
                    setQuoteModal({
                      open: true,
                      editing: null,
                      defaultClientId: clientId || undefined,
                      presetLines: lines,
                      presetNotes: notes,
                      fromBlueprintId: blueprintId,
                    });
                  }}
                  onCreateProjectFromBlueprint={async ({ id, name, clientId, notes }) => {
                    try {
                      const newProjectId = await createProject(member, state, { name, personal: false, clientId, notes });
                      await updateBlueprint(member, id, { status: 'en projet', projectId: newProjectId });
                      notify('Projet Circuit B créé depuis la conception.', 'ok');
                      await refresh();
                      return newProjectId;
                    } catch (err) {
                      notify(friendlyErrorMessage(err), 'err');
                      return null;
                    }
                  }}
                  onCreateProductFromBlueprint={async (bp) => {
                    try {
                      const newProductId = await createProduct(member, state, {
                        identifiant: bp.identifiant,
                        name: bp.name,
                        type: 'sur mesure',
                        category: 'Conception guidée',
                        price: bp.price,
                        cloudEnabled: bp.cloudEnabled,
                        workspaceEnabled: bp.workspaceEnabled,
                        collaborationEnabled: bp.collaborationEnabled,
                        maxUsers: bp.maxUsers,
                        maxDevices: bp.maxDevices,
                        description: bp.description,
                        status: 'actif',
                      });
                      await updateBlueprint(member, bp.id, { productId: newProductId });
                      notify('Application ajoutée au catalogue V3.', 'ok');
                      await refresh();
                      return newProductId;
                    } catch (err) {
                      notify(friendlyErrorMessage(err), 'err');
                      return null;
                    }
                  }}
                  onPrintBlueprint={(item) => setPrintPayload({ kind: 'blueprint', item })}
                  onShareBlueprint={(item) => setSharePayload({ kind: 'blueprint', item })}
                  onOpenAssistant={(prompt) => {
                    setAiInitialPrompt(prompt);
                    setAiDrawerOpen(true);
                  }}
                  notify={notify}
                />
              ) : currentNav?.id === 'catalogue' ? (
                <CatalogueView
                  state={state}
                  member={member}
                  onCreate={(d) =>
                    runAction(async () => {
                      await createProduct(member, state, d);
                    }, 'Produit ajouté au catalogue.')
                  }
                  onUpdate={(id, d) => runAction(() => updateProduct(member, id, d), 'Produit mis à jour.')}
                  onOpenCloudflareSync={() => navigate('licences')}
                  onCreateQuoteForProduct={(prod) =>
                    setQuoteModal({
                      open: true,
                      editing: null,
                      presetLines: [
                        {
                          productId: prod.id,
                          designation: prod.name,
                          qty: '1',
                          price: String(prod.price ?? 0),
                          discount: '0',
                        },
                      ],
                    })
                  }
                  onEmitLicenseForProduct={(prod) => {
                    setLicensePrefill({ productId: prod.id, nonce: Date.now() });
                    setRoute('licences');
                  }}
                />
              ) : currentNav?.id === 'ventes' ? (
                <SalesView
                  state={state}
                  member={member}
                  onNewQuote={() => setQuoteModal({ open: true, editing: null })}
                  onEditQuote={(q) => setQuoteModal({ open: true, editing: q })}
                  onDuplicateQuote={async (id) => {
                    await runAction(() => duplicateQuote(member, state, id), 'Devis dupliqué en brouillon.');
                  }}
                  onSetQuoteStatus={async (id, status) => {
                    await runAction(() => setQuoteStatus(member, state, id, status), `Devis passé à « ${status} ».`);
                  }}
                  onCreateOrderFromQuote={async (quoteId) => {
                    await runAction(() => createOrderFromQuote(member, state, quoteId), 'Commande créée.');
                  }}
                  onSetOrderStatus={async (id, status) => {
                    await runAction(() => setOrderStatus(member, state, id, status), `Commande passée à « ${status} ».`);
                  }}
                  onCreateInvoice={(d) => runAction(() => createInvoice(member, state, d), 'Facture émise.')}
                  onCreateCredit={(d) => runAction(() => createCredit(member, state, d), 'Avoir émis.')}
                  onCreatePayment={(d) => runAction(() => createPayment(member, state, d), 'Paiement enregistré en attente.')}
                  onConfirmPayment={async (id) => {
                    await runAction(() => confirmPayment(member, state, id), 'Paiement confirmé.');
                  }}
                  onRejectPayment={(id, reason) => runAction(() => rejectPayment(member, state, id, reason), 'Paiement rejeté.')}
                  onPrint={(payload) => setPrintPayload(payload)}
                  onShare={(payload) => setSharePayload(payload)}
                />
              ) : currentNav?.id === 'projets' ? (
                <ProjectsView
                  state={state}
                  member={member}
                  onCreateProject={(d) =>
                    runAction(async () => {
                      await createProject(member, state, d);
                    }, 'Projet créé.')
                  }
                  onUpdateProject={(id, patch) => runAction(() => updateProject(member, state, id, patch), 'Projet mis à jour.')}
                  onAdvanceProject={(id, comment) => runAction(() => advanceProject(member, state, id, comment), 'Étape avancée.')}
                />
              ) : currentNav?.id === 'licences' ? (
                <LicensesView
                  state={state}
                  member={member}
                  cfSession={cfSession}
                  onCfSessionChange={setCfSession}
                  onSaveWorkerUrl={
                    can(member.role, 'admin', 'w')
                      ? (nextUrl) =>
                          runAction(
                            () => saveCompanyConfig(member, { ...state.config, workerUrl: nextUrl.trim() }),
                            'URL du Worker enregistrée.'
                          )
                      : undefined
                  }
                  onCreateLocalLicense={(d) =>
                    runAction(async () => {
                      await createLicenseRecord(member, state, d);
                    }, 'Dossier licence enregistré.')
                  }
                  onUpdateLocalLicense={(id, patch, comment) =>
                    runAction(() => updateLicenseRecord(member, state, id, patch, comment), 'Licence mise à jour.')
                  }
                  onDeleteLocalLicense={(id) =>
                    runAction(() => deleteLicenseRecord(member, id), 'Licence supprimée définitivement.')
                  }
                  onSyncCfLicensesToLocal={async (cfLics, cfApps) => {
                    const summary = await syncCfLicensesToLocal(member, cfLics, cfApps);
                    await refresh();
                    return summary;
                  }}
                  onSyncCfAppsToCatalogue={async (cfApps) => {
                    const summary = await syncCfProductsToCatalogue(member, cfApps);
                    await refresh();
                    return summary;
                  }}
                  onPrintLicense={(item) => setPrintPayload({ kind: 'license', item })}
                  onShareLicense={(item) => setSharePayload({ kind: 'license', item })}
                  onOpenAssistant={(prompt) => {
                    setAiInitialPrompt(prompt);
                    setAiDrawerOpen(true);
                  }}
                  prefillRequest={licensePrefill}
                  onClearPrefill={() => setLicensePrefill(null)}
                  notify={notify}
                />
              ) : currentNav?.id === 'operations' ? (
                <OperationsView
                  state={state}
                  member={member}
                  onCreate={(d) => runAction(() => createOperation(member, d), 'Élément créé.')}
                  onUpdate={(id, patch) => runAction(() => updateOperation(member, id, patch), 'Mise à jour enregistrée.')}
                />
              ) : currentNav?.id === 'reporting' ? (
                <ReportingView state={state} />
              ) : currentNav?.id === 'admin' ? (
                <AdminView
                  state={state}
                  member={member}
                  aiUser={aiUser}
                  aiAuthBusy={aiAuthBusy}
                  onSignInAi={handleSignInAi}
                  onSignOutAi={handleSignOutAi}
                  activation={activation}
                  onRevalidateActivation={revalidateActivation}
                  onChangeLicenseKey={() => setForceActivationModal(true)}
                  appearance={appearance}
                  onChangeAppearance={handleAppearanceChange}
                  onSaveConfig={(next: CompanyConfig) => runAction(() => saveCompanyConfig(member, next), 'Paramètres enregistrés.')}
                  onAddInvite={(d: { email: string; name: string; role: Role }) => runAction(() => addInvite(member, d), 'Profil opérateur ajouté.')}
                  onRemoveInvite={async (email) => {
                    await runAction(() => removeInvite(member, email), 'Invitation retirée.');
                  }}
                  onUpdateMember={(target, patch) => runAction(() => updateMemberRole(member, target, patch), 'Profil membre mis à jour.')}
                  onSwitchMember={handleSwitchMember}
                  onImportBackup={(backup: ValidatedBackup) =>
                    runAction(async () => {
                      await importBackupToWorkspace(member, backup);
                    }, 'Sauvegarde importée.')
                  }
                  onSeedDemo={async () => {
                    await runAction(() => seedDemoWorkspace(member, state), 'Données [Démo] chargées.');
                  }}
                  onResetWorkspace={async () => {
                    await runAction(async () => {
                      await resetLocalWorkspaceData(member);
                      const freshAdmin = resolveActiveLocalMember();
                      setMember(freshAdmin);
                    }, 'Espace local réinitialisé.');
                  }}
                  onAppLockChanged={(meta) => setAppLockMeta(meta)}
                  onLockNow={handleLockAppNow}
                  notify={notify}
                />
              ) : currentNav?.id === 'journal' ? (
                <AuditView state={state} />
              ) : currentNav?.id === 'guide' ? (
                <GuideView member={member} onNavigate={navigate} />
              ) : null}
            </div>
          </main>
        </div>

        {/* Mobile Bottom Navigation */}
        <nav
          aria-label="Navigation rapide"
          className="fixed inset-x-0 bottom-0 z-30 flex h-14 items-center justify-around border-t border-slate-200 bg-white lg:hidden dark:border-slate-800 dark:bg-slate-900"
        >
          {mobileQuickNav.map((item) => {
            const Icon = item.icon;
            const active = currentNav?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-medium ${
                  active ? 'accent-text font-semibold' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="truncate max-w-[72px]">{item.label.split(' ')[0]}</span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-1 flex-col items-center justify-center gap-0.5 py-1 text-[10px] font-medium text-slate-500 dark:text-slate-400"
          >
            <Menu className="h-4 w-4" />
            <span>Plus</span>
          </button>
        </nav>

        {/* Global Modals & Toasts */}
        {quoteModal.open && (
          <QuoteModal
            open={quoteModal.open}
            state={state}
            editing={quoteModal.editing}
            defaultClientId={quoteModal.defaultClientId}
            defaultBlueprintId={quoteModal.fromBlueprintId}
            defaultIncludeAnnex={Boolean(quoteModal.fromBlueprintId)}
            presetLines={quoteModal.presetLines}
            presetNotes={quoteModal.presetNotes}
            onClose={() => setQuoteModal({ open: false, editing: null })}
            onOpenCatalogue={() => setRoute('catalogue')}
            onSave={async (data) => {
              if (quoteModal.editing) {
                return runAction(() => updateDraftQuote(member, state, quoteModal.editing!.id, data), 'Devis brouillon mis à jour.');
              }
              try {
                const newQuoteId = await createQuote(member, state, data);
                if (data.blueprintId || quoteModal.fromBlueprintId) {
                  await updateBlueprint(member, (data.blueprintId || quoteModal.fromBlueprintId)!, {
                    status: 'devis créé',
                    quoteId: newQuoteId,
                  });
                }
                notify('Devis créé.', 'ok');
                await refresh();
                return true;
              } catch (err) {
                notify(friendlyErrorMessage(err), 'err');
                return false;
              }
            }}
          />
        )}

        <AiAssistantDrawer
          open={aiDrawerOpen}
          memberUid={aiUser?.uid || member.uid}
          aiUser={aiUser}
          aiAuthBusy={aiAuthBusy}
          onSignInAi={handleSignInAi}
          onSignOutAi={handleSignOutAi}
          state={state}
          initialPrompt={aiInitialPrompt}
          onClearInitialPrompt={() => setAiInitialPrompt('')}
          onClose={() => setAiDrawerOpen(false)}
          notify={notify}
        />

        <AppearanceModal
          open={appearanceOpen}
          pref={appearance}
          onChange={handleAppearanceChange}
          onClose={() => setAppearanceOpen(false)}
        />

        <CommandPalette
          open={commandPaletteOpen}
          state={state}
          onClose={() => setCommandPaletteOpen(false)}
          onNavigate={navigate}
        />

        <PrintModal
          payload={printPayload}
          state={state}
          onClose={() => setPrintPayload(null)}
          onShare={(payload) => setSharePayload(payload)}
        />

        <ShareModal payload={sharePayload} state={state} onClose={() => setSharePayload(null)} />

        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    </AppErrorBoundary>
  );
}
