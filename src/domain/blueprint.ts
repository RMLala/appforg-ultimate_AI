import { DEFAULT_WORKER_URL, normalizeProductCode, round2 } from './domain';
import type { BlueprintSpec, ClientRecord, LeadRecord, WorkspaceState } from '../types';

export const BLUEPRINT_SECTORS = [
  'Commerce / Boutique / POS',
  'Gestion de stock & logistique',
  'Santé / Pharmacie / Clinique',
  'Éducation / École / Formation',
  'Restaurant / Hôtel / Tourisme',
  'Immobilier / Location',
  'Services / Agence / Freelance',
  'Finance / Microfinance / Caisse',
  'Industrie / Production',
  'Association / ONG / Église',
  'Autre métier',
];

export const BLUEPRINT_PLATFORMS = [
  'Web SPA (React + TypeScript + Vite)',
  'PWA installable (mobile & bureau)',
  'Android APK signé (Capacitor 7 · API 29 → 36)',
  'Bureau / Windows',
  'API Backend / Express',
  'Local-first + comparaison Cloud anti-suppression',
];

export const BLUEPRINT_STORAGE_MODES = [
  'Local-first (localStorage) + sauvegarde Download/backup + Cloudflare V3.1',
  'Local uniquement (localStorage / IndexedDB)',
  'Firebase Firestore + Auth',
  'Hybride (Local-first métier + Google/Firebase réservé Assistant IA + Cloudflare V3.1)',
];

export const BLUEPRINT_MODULES = [
  { id: 'dashboard', label: 'Tableau de bord KPI & graphiques', weight: 120000 },
  { id: 'crm', label: 'CRM (Prospects Kanban & Clients 360°)', weight: 220000 },
  { id: 'catalog', label: 'Catalogue produits / stock / tarifs', weight: 200000 },
  { id: 'sales', label: 'Ventes (Devis, Commandes, Factures, Avoirs)', weight: 320000 },
  { id: 'payments', label: 'Paiements (MVola, Virement, Espèces, validation)', weight: 180000 },
  { id: 'projects', label: 'Projets & tâches (Kanban / échéances)', weight: 200000 },
  { id: 'licenses_v3', label: 'Licences & Cloud AppForge V3', weight: 280000 },
  { id: 'support', label: 'Support, incidents & livraisons', weight: 160000 },
  { id: 'reporting', label: 'Reporting, balance âgée & exports CSV', weight: 150000 },
  { id: 'print', label: 'Impression pro (PDF, factures, reçus, certificats)', weight: 140000 },
  { id: 'rbac', label: 'Multi-rôles RBAC & invitations équipe', weight: 180000 },
  { id: 'audit', label: 'Journal d’audit immuable', weight: 110000 },
  { id: 'alerts', label: 'Rappels, échéances & renouvellements', weight: 120000 },
];

export const BLUEPRINT_VISUAL_STYLES = [
  'Épuré corporate (bordures fines, haute lisibilité)',
  'Premium lumineux & sombre (bascule élégante)',
  'Moderne compact SaaS (tableaux denses & KPIs)',
  'Chaleureux éditorial (présentation client haut de gamme)',
  'Terrain tactile (gros boutons, rapide sur smartphone)',
];

export const BLUEPRINT_TYPOGRAPHIES = [
  'Plus Jakarta Sans + JetBrains Mono (chiffres tabulaires)',
  'Inter + JetBrains Mono',
  'DM Sans + IBM Plex Mono',
  'Sora + Space Mono',
];

export const BLUEPRINT_NAVIGATION = [
  'Barre latérale desktop + barre basse mobile (≤ 4 onglets + Plus)',
  'Navigation par onglets horizontaux supérieurs',
  'Barre basse mobile-first (Android / PWA)',
  'Double rail icônes + sous-navigation contextuelle',
];

export const BLUEPRINT_PREMIUM_FEATURES = [
  'Responsive mobile-first soigné',
  'Bascule thème clair / sombre persistante',
  'Recherche instantanée & filtres multi-critères',
  'États vides guidés & chargement skeleton',
  'Exports CSV protégés contre l’injection de formules',
  'Impressions A4 propres (factures, reçus, rapports)',
  'Mode démonstration opt-in (aucune donnée fictive par défaut)',
  'Accessibilité clavier & contrastes WCAG AA',
  'Sauvegarde / restauration JSON validée',
  'Multi-langues (FR / MG / EN)',
];

export const BLUEPRINT_SECURITY_RULES = [
  'Aucun secret, clé API ou jeton admin en clair côté navigateur ni base métier',
  'Validation stricte des entrées et montants (refus de NaN / négatifs)',
  'Paiements déclarés en attente jusqu’à validation manuelle Direction/Admin',
  'Factures, avoirs et journal d’audit strictement immuables',
  'Vérification RBAC côté interface ET règles serveur / base de données',
  'Contrôle de version / SHA-256 pour fichiers binaires et sauvegardes',
  'Aucun window.alert / window.confirm : modales internes accessibles',
];

export const BLUEPRINT_DELIVERABLES = [
  'PWA installable prête à déployer',
  'APK Android signé (API 29 → 36 via GitHub Actions)',
  'Intégration Licence & Cloud AppForge V3.1',
  'Suite de tests automatisés métier',
  'Guide utilisateur intégré et actualisé',
  'Code source propre sur dépôt GitHub',
];

export const BLUEPRINT_AUTH_MODES = [
  'Local-first sans blocage Google (Google réservé uniquement à l’Assistant IA + clé API client guidée)',
  'Google Sign-In + invitations par e-mail',
  'E-mail & mot de passe (comptes métier)',
  'Workspace AppForge V3 (Owner / Editor / Viewer)',
  'Sans authentification (poste local / monoposte)',
];

export interface BlueprintSectorPreset {
  id: string;
  label: string;
  summary: string;
  overrides: Partial<BlueprintSpec>;
}

export const BLUEPRINT_SECTOR_PRESETS: BlueprintSectorPreset[] = [
  {
    id: 'pos_boutique',
    label: 'POS / Boutique & Stock',
    summary: 'Caisse rapide, stock multi-dépôts, ventes, factures & MVola.',
    overrides: {
      appName: 'BoutiqueGest Pro',
      productCode: 'BOUTIQUE-GEST-PRO',
      sector: 'Commerce / Boutique / POS',
      offerTier: 'Pro',
      audience: 'Gérants, caissiers, magasiniers',
      problem: 'Ruptures de stock fréquentes, ventes papier difficiles à contrôler et suivi caisse dispersé.',
      objective: 'Centraliser la caisse tactile, le stock temps réel, les paiements MVola/espèces et les rapports journaliers.',
      platforms: ['Web SPA (React + TypeScript + Vite)', 'PWA installable (mobile & bureau)', 'Android (APK / API 29)', 'Hors-ligne prioritaire (sync différée)'],
      licenseMode: 'collaborative',
      cloudEnabled: true,
      maxUsers: 5,
      maxDevices: 4,
      modules: ['dashboard', 'catalog', 'sales', 'payments', 'reporting', 'print', 'rbac', 'audit'],
      customModules: ['Caisse rapide tactile / code-barres', 'Alertes stock minimum & réapprovisionnement', 'Clôture de caisse journalière'],
      entities: 'Produits, Catégories, Stocks, Ventes, Clients, Paiements, Mouvements de caisse',
      businessRules: 'Blocage de vente si stock insuffisant (sauf mode dérogation gérant), clôture Z quotidienne, paiement validé avant solde.',
      priorityScreens: 'Caisse rapide tactile, État du stock en direct, Rapport journalier des encaissements',
      visualStyle: 'Terrain tactile (gros boutons, rapide sur smartphone)',
      acceptanceCriteria: 'Encaisser une vente en moins de 15 secondes, mettre à jour le stock automatiquement, imprimer le reçu A4/ticket et exporter le CSV.',
    },
  },
  {
    id: 'pharmacie',
    label: 'Pharmacie / Santé',
    summary: 'Lots, dates de péremption, ventes & alertes stock critique.',
    overrides: {
      appName: 'PharmaSuite V3',
      productCode: 'PHARMASUITE-V3',
      sector: 'Santé / Pharmacie / Clinique',
      offerTier: 'Premium / Entreprise',
      audience: 'Pharmaciens, préparateurs, comptable, direction',
      problem: 'Pertes dues aux lots périmés et manque de traçabilité des entrées/sorties de médicaments.',
      objective: 'Assurer la traçabilité FEFO (premier expiré, premier sorti), sécuriser les ventes et automatiser les alertes péremption.',
      platforms: ['Web SPA (React + TypeScript + Vite)', 'PWA installable (mobile & bureau)', 'Bureau / Windows'],
      licenseMode: 'collaborative',
      cloudEnabled: true,
      r2Attachments: true,
      maxUsers: 8,
      maxDevices: 5,
      modules: ['dashboard', 'catalog', 'sales', 'payments', 'reporting', 'print', 'rbac', 'audit', 'alerts'],
      customModules: ['Gestion des lots & péremption FEFO', 'Suivi ordonnances & pièces jointes', 'Commandes fournisseurs'],
      entities: 'Médicaments, Lots, Dates d’expiration, Fournisseurs, Ordonnances, Ventes, Paiements',
      businessRules: 'Sortie automatique par lot expirant en premier, alerte 90/30 jours avant péremption, journal immuable des ajustements.',
      priorityScreens: 'Alertes péremption & rupture, Comptoir de vente, Registre des lots',
      acceptanceCriteria: 'Bloquer la vente d’un lot expiré, tracer chaque mouvement de stock et générer le rapport mensuel de marge.',
    },
  },
  {
    id: 'ecole',
    label: 'École / Formation',
    summary: 'Élèves, inscriptions, écolages, reçus & relances parents.',
    overrides: {
      appName: 'EduManage Pro',
      productCode: 'EDUMANAGE-PRO',
      sector: 'Éducation / École / Formation',
      offerTier: 'Pro',
      audience: 'Direction, secrétariat, comptable, enseignants',
      problem: 'Suivi manuel des frais de scolarité, reçus égarés et relances d’impayés tardives.',
      objective: 'Gérer les inscriptions, écolages mensuels, reçus numérotés et le suivi des classes en un seul espace.',
      platforms: ['Web SPA (React + TypeScript + Vite)', 'PWA installable (mobile & bureau)'],
      licenseMode: 'collaborative',
      cloudEnabled: true,
      maxUsers: 6,
      maxDevices: 4,
      modules: ['dashboard', 'crm', 'sales', 'payments', 'reporting', 'print', 'rbac', 'audit', 'alerts'],
      customModules: ['Dossiers élèves & classes', 'Échéancier écolages & cantine', 'Bulletins / attestations PDF'],
      entities: 'Élèves, Parents, Classes, Années scolaires, Frais, Paiements, Reçus',
      businessRules: 'Un reçu par encaissement confirmé, détection automatique des retards d’écolage, historique immuable des annulations.',
      priorityScreens: 'Tableau des impayés par classe, Fiche élève & paiements, Reçu imprimable',
      acceptanceCriteria: 'Enregistrer une inscription, encaisser un écolage mensuel, imprimer le reçu et filtrer les élèves en retard.',
    },
  },
  {
    id: 'restaurant',
    label: 'Restaurant / Hôtel',
    summary: 'Tables, commandes cuisine, réservations & facturation.',
    overrides: {
      appName: 'RestoHotel Studio',
      productCode: 'RESTOHOTEL-STUDIO',
      sector: 'Restaurant / Hôtel / Tourisme',
      offerTier: 'Pro',
      audience: 'Serveurs, cuisine, réception, gérant',
      problem: 'Erreurs de prise de commande, délais cuisine et manque de visibilité sur l’occupation et les encaissements.',
      objective: 'Fluidifier le service en salle, suivre les réservations et centraliser les additions et paiements.',
      platforms: ['Web SPA (React + TypeScript + Vite)', 'PWA installable (mobile & bureau)', 'Android (APK / API 29)'],
      licenseMode: 'collaborative',
      cloudEnabled: true,
      maxUsers: 10,
      maxDevices: 6,
      modules: ['dashboard', 'catalog', 'sales', 'payments', 'reporting', 'print', 'rbac'],
      customModules: ['Plan de tables & statuts', 'Ticket cuisine / bar', 'Calendrier réservations'],
      entities: 'Tables, Chambres, Menu, Commandes, Réservations, Additions, Paiements',
      businessRules: 'Addition liée à la table/chambre, validation obligatoire avant clôture de note, rapport par service.',
      priorityScreens: 'Plan de tables tactile, Écran cuisine, Clôture d’addition & caisse',
      visualStyle: 'Terrain tactile (gros boutons, rapide sur smartphone)',
      acceptanceCriteria: 'Ouvrir une table, ajouter des plats, éditer la note et encaisser avec suivi du mode de paiement.',
    },
  },
  {
    id: 'immobilier',
    label: 'Immobilier / Location',
    summary: 'Biens, locataires, loyers, quittances & alertes retards.',
    overrides: {
      appName: 'ImmoBail Manager',
      productCode: 'IMMOBAIL-MGR',
      sector: 'Immobilier / Location',
      offerTier: 'Pro',
      audience: 'Gestionnaires locatifs, comptable, propriétaires',
      problem: 'Quittances rédigées à la main et oublis de relance des loyers ou fins de bail.',
      objective: 'Automatiser les appels de loyer, les quittances PDF, le suivi des cautions et les alertes d’échéance.',
      platforms: ['Web SPA (React + TypeScript + Vite)', 'PWA installable (mobile & bureau)'],
      licenseMode: 'individual',
      cloudEnabled: true,
      r2Attachments: true,
      maxUsers: 1,
      maxDevices: 3,
      modules: ['dashboard', 'crm', 'sales', 'payments', 'reporting', 'print', 'alerts', 'audit'],
      customModules: ['Portefeuille biens & unités', 'Baux, cautions & états des lieux', 'Quittances de loyer PDF'],
      entities: 'Biens, Propriétaires, Locataires, Baux, Loyers, Quittances, Incidents',
      businessRules: 'Alerte fin de bail 60 jours avant échéance, quittance générée uniquement après paiement confirmé.',
      priorityScreens: 'Tableau des loyers du mois, Fiche bien/locataire, Générateur de quittances',
      acceptanceCriteria: 'Suivre les loyers encaissés/en retard, enregistrer un paiement et imprimer une quittance conforme.',
    },
  },
  {
    id: 'agence_services',
    label: 'Agence / Services & Freelance',
    summary: 'CRM prospects, devis, projets, livraisons & support.',
    overrides: {
      appName: 'AgencyFlow Pro',
      productCode: 'AGENCYFLOW-PRO',
      sector: 'Services / Agence / Freelance',
      offerTier: 'Standard',
      audience: 'Dirigeant, commerciaux, chefs de projet',
      problem: 'Suivi dispersé entre tableurs, messages clients et facturation manuelle.',
      objective: 'Piloter tout le cycle prospect → devis → projet → facture → encaissement dans un seul outil.',
      platforms: ['Web SPA (React + TypeScript + Vite)', 'PWA installable (mobile & bureau)'],
      licenseMode: 'individual',
      cloudEnabled: true,
      maxUsers: 1,
      maxDevices: 3,
      modules: ['dashboard', 'crm', 'sales', 'payments', 'projects', 'support', 'reporting', 'print'],
      customModules: ['Suivi temps / livrables par projet', 'Relances commerciales WhatsApp'],
      entities: 'Prospects, Clients, Devis, Commandes, Projets, Factures, Paiements, Tickets',
      businessRules: 'Acompte requis avant démarrage production, factures immuables, balance âgée automatique.',
      priorityScreens: 'Pipeline commercial, Projets en cours, Facturation & relances',
      acceptanceCriteria: 'Convertir un prospect en client, émettre un devis, facturer l’acompte et suivre la livraison.',
    },
  },
];

export function defaultBlueprintSpec(overrides: Partial<BlueprintSpec> = {}): BlueprintSpec {
  return {
    appName: '',
    productCode: '',
    sector: BLUEPRINT_SECTORS[0],
    audience: '',
    objective: '',
    problem: '',
    offerTier: 'Pro',
    languages: ['Français'],
    platforms: ['Web SPA (React + TypeScript + Vite)', 'PWA installable (mobile & bureau)', 'Android APK signé (Capacitor 7 · API 29 → 36)', 'Local-first + comparaison Cloud anti-suppression'],
    storageMode: BLUEPRINT_STORAGE_MODES[0],
    licenseMode: 'individual',
    cloudEnabled: true,
    r2Attachments: false,
    maxUsers: 1,
    maxDevices: 3,
    includeV31MandatoryGate: true,
    includeAndroidCiStack: true,
    modules: ['dashboard', 'crm', 'catalog', 'sales', 'payments', 'print', 'rbac', 'audit'],
    customModules: [],
    entities: '',
    businessRules: '',
    priorityScreens: '',
    visualStyle: BLUEPRINT_VISUAL_STYLES[0],
    themeMode: 'dual',
    primaryColor: '#2563eb',
    accentColor: '#10b981',
    typography: BLUEPRINT_TYPOGRAPHIES[0],
    navigationPattern: BLUEPRINT_NAVIGATION[0],
    density: 'confortable',
    motionLevel: 'sobres',
    premiumFeatures: [
      'Responsive mobile-first soigné',
      'Bascule thème clair / sombre persistante',
      'Recherche instantanée & filtres multi-critères',
      'États vides guidés & chargement skeleton',
      'Exports CSV protégés contre l’injection de formules',
      'Sauvegarde / restauration JSON validée',
    ],
    authMode: BLUEPRINT_AUTH_MODES[0],
    aiClientKeyMode: 'proxy_plus_client_key',
    includeUserGuide: true,
    securityRules: [
      'Aucun secret, clé API ou jeton admin en clair côté navigateur ni base métier',
      'Validation stricte des entrées et montants (refus de NaN / négatifs)',
      'Paiements déclarés en attente jusqu’à validation manuelle Direction/Admin',
      'Factures, avoirs et journal d’audit strictement immuables',
      'Vérification RBAC côté interface ET règles serveur / base de données',
      'Aucun window.alert / window.confirm : modales internes accessibles',
    ],
    acceptanceCriteria: '',
    targetDeadline: '',
    deliverables: [
      'PWA installable prête à déployer',
      'APK Android signé (API 29 → 36 via GitHub Actions)',
      'Intégration Licence & Cloud AppForge V3.1',
      'Suite de tests automatisés métier',
      'Guide utilisateur intégré et actualisé',
      'Code source propre sur dépôt GitHub',
    ],
    budgetNote: '',
    estimatedPrice: 0,
    extraNotes: '',
    ...overrides,
  };
}

export function parseBlueprintSpec(specJson: string): BlueprintSpec {
  try {
    const parsed = JSON.parse(specJson);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return defaultBlueprintSpec(parsed as Partial<BlueprintSpec>);
    }
  } catch {
    // fallback to default
  }
  return defaultBlueprintSpec();
}

export function estimateBlueprintPrice(spec: BlueprintSpec): number {
  const tierBase =
    spec.offerTier === 'Standard'
      ? 350000
      : spec.offerTier === 'Pro'
        ? 600000
        : spec.offerTier === 'Premium / Entreprise'
          ? 1200000
          : 900000;

  const moduleSum = spec.modules.reduce((acc, id) => {
    const found = BLUEPRINT_MODULES.find((m) => m.id === id);
    return acc + (found ? found.weight : 100000);
  }, 0);
  const customSum = spec.customModules.filter(Boolean).length * 180000;
  const extraPlatforms = Math.max(0, spec.platforms.length - 1) * 180000;
  const collabAddon = spec.licenseMode === 'collaborative' ? 280000 : 0;
  const r2Addon = spec.r2Attachments ? 160000 : 0;
  const langAddon = Math.max(0, spec.languages.length - 1) * 90000;
  const premiumAddon = Math.max(0, spec.premiumFeatures.length - 4) * 45000;

  return round2(tierBase + moduleSum + customSum + extraPlatforms + collabAddon + r2Addon + langAddon + premiumAddon);
}

export function computeCompleteness(spec: BlueprintSpec): { score: number; missing: string[] } {
  const checks: Array<{ ok: boolean; label: string }> = [
    { ok: spec.appName.trim().length >= 2, label: 'Nom de l’application' },
    { ok: spec.objective.trim().length >= 10, label: 'Objectif principal détaillé' },
    { ok: spec.audience.trim().length >= 3, label: 'Public cible / utilisateurs' },
    { ok: spec.platforms.length > 0, label: 'Au moins une plateforme cible' },
    { ok: spec.modules.length + spec.customModules.length > 0, label: 'Au moins un module fonctionnel' },
    { ok: spec.businessRules.trim().length >= 5, label: 'Règles métier clés' },
    { ok: spec.visualStyle.length > 0 && spec.navigationPattern.length > 0, label: 'Direction design & navigation' },
    { ok: spec.securityRules.length > 0, label: 'Exigences de sécurité' },
    { ok: spec.acceptanceCriteria.trim().length >= 5, label: 'Critères d’acceptation' },
    { ok: spec.deliverables.length > 0, label: 'Livrables attendus' },
  ];
  const okCount = checks.filter((c) => c.ok).length;
  return {
    score: Math.round((okCount / checks.length) * 100),
    missing: checks.filter((c) => !c.ok).map((c) => c.label),
  };
}

export function normalizeBlueprintPolicy(spec: BlueprintSpec) {
  const maxDevices = Math.min(10, Math.max(1, Math.round(Number(spec.maxDevices) || 1)));
  const collaborative = spec.licenseMode === 'collaborative';
  const cloudEnabled = collaborative ? true : Boolean(spec.cloudEnabled);
  const workspaceEnabled = collaborative;
  const maxUsers = collaborative ? Math.min(100, Math.max(2, Math.round(Number(spec.maxUsers) || 2))) : 1;
  return {
    cloudEnabled,
    workspaceEnabled,
    collaborationEnabled: collaborative,
    maxUsers,
    maxDevices,
  };
}

function moduleLabels(spec: BlueprintSpec): string[] {
  const base = spec.modules.map((id) => BLUEPRINT_MODULES.find((m) => m.id === id)?.label || id);
  return [...base, ...spec.customModules.filter((m) => m.trim().length > 0)];
}

export type PromptFormat = 'ai_build' | 'ai_tech' | 'client_spec';

export function buildBlueprintPrompt(
  spec: BlueprintSpec,
  format: PromptFormat,
  ctx?: {
    companyName?: string;
    currency?: string;
    workerUrl?: string;
    client?: ClientRecord;
    lead?: LeadRecord;
  }
): string {
  const name = spec.appName.trim() || '[Nom de l’application]';
  const code = normalizeProductCode(spec.productCode || spec.appName) || 'APP-NOUVELLE';
  const cur = ctx?.currency || 'Ar';
  const worker = ctx?.workerUrl || DEFAULT_WORKER_URL;
  const mods = moduleLabels(spec);
  const pol = normalizeBlueprintPolicy(spec);
  const clientLine = ctx?.client ? `${ctx.client.name} (${ctx.client.number})` : ctx?.lead ? `${ctx.lead.company || ctx.lead.name} (prospect)` : 'Non renseigné';
  const priceLine = spec.estimatedPrice > 0 ? `${new Intl.NumberFormat('fr-FR').format(spec.estimatedPrice)} ${cur}` : 'À confirmer sur devis';
  const licenseDesc =
    spec.licenseMode === 'none'
      ? 'Aucune licence (application interne ou gratuite)'
      : spec.licenseMode === 'trial_auto'
        ? 'Essai automatique géré par le Worker Cloudflare V3 (durée lue depuis startedAt/expiresAt, jamais codée en dur)'
        : spec.licenseMode === 'individual'
          ? `Licence individuelle V3 (max ${pol.maxDevices} appareil(s), Cloud : ${pol.cloudEnabled ? 'autorisé' : 'désactivé'})`
          : spec.licenseMode === 'collaborative'
            ? `Licence collaborative Workspace V3 (Owner/Editor/Viewer, Cloud + Workspace obligatoires, max ${pol.maxUsers} utilisateurs, max ${pol.maxDevices} appareils)`
            : 'Licence OWNER MASTER interne (Product ID dédié)';

  const aiDesc =
    spec.aiClientKeyMode === 'none'
      ? 'Pas d’assistant IA embarqué'
      : spec.aiClientKeyMode === 'proxy_only'
        ? 'Connexion Google réservée uniquement à l’Assistant IA (sans bloquer l’application au démarrage, appels via proxy serveur /api/*)'
        : 'Connexion Google réservée uniquement à l’Assistant IA + option clé API Gemini du client (via proxy serveur sécurisé / coffre local chiffré) avec guide pas à pas et lien vers Google AI Studio (https://aistudio.google.com/apikey)';

  const v31ArchLines = spec.includeV31MandatoryGate
    ? [
        `- Intégration licence & Cloud Cloudflare AppForge V3.1 (${worker}) :`,
        `  - Écran d’activation obligatoire au lancement sans mode hors ligne libre (essai 7 jours calculé serveur /v1/trial, clé de licence / OWNER MASTER via /v1/activate, contrôle ECDSA P-256 + /v1/status au démarrage et au retour en ligne).`,
        `  - Comparaison Local vs Cloud anti-suppression (fusion additive sans jamais effacer d’enregistrements locaux lors d’une restauration).`,
        `  - Sauvegarde locale vers Download/backup via @capacitor/filesystem (avec repli dossier/téléchargement navigateur) avec nom de fichier versionné (\`<app>-backup-vX.Y.Z-<date>.json\`).`,
      ]
    : [];

  const androidCiLines = spec.includeAndroidCiStack
    ? [
        `- Configuration technique Vite & Capacitor : \`import.meta.dirname\` dans \`vite.config.ts\`, \`esbuild\` aligné avec Vite 8 (\`^0.28.0\`, jamais \`^0.25.0\`) pour éviter tout conflit \`ERESOLVE\` en CI, \`react-is\` dans \`package.json\`, \`capacitor.config.json\`, PWA manifest + Workbox (\`maximumFileSizeToCacheInBytes\` >= 10 Mio).`,
        `- Convention obligatoire de nommage versionné pour tous les fichiers générés/exportés : lire dynamiquement la version depuis \`package.json\` / \`APP_VERSION\` (\`vX.Y.Z\`) et l’inclure dans le nom de chaque fichier produit (APK signé \`<app>-vX.Y.Z-release-signed.apk\`, artefact GitHub \`<app>-vX.Y.Z-android-release-apk\`, sauvegardes JSON, exports CSV/HTML/MD/TXT).`,
        `- Workflow GitHub Actions Android Release signé API 24 → 36 complet : Node 22 (sans cache npm), lecture dynamique de \`version\` dans \`package.json\` (sync \`versionName\` / \`versionCode\` dans Gradle + nom APK), Java 21 Temurin (sans cache gradle), installation unique \`npm install @capacitor/core@^7 @capacitor/cli@^7 @capacitor/android@^7 @capacitor/filesystem@^7 --no-audit --no-fund\`, \`minSdkVersion = 24\` (compatible Android 7 → 16), \`androidxCoreVersion = '1.15.0'\`, \`android.suppressUnsupportedCompileSdk=36\`, permissions stockage API 24-32, icônes adaptatives en plein cadre via Pillow (\`--break-system-packages\`), signature APK release native via Gradle \`signingConfigs.release\` (V1+V2+V3, 4 secrets \`KEYSTORE_BASE64\`, \`KEYSTORE_PASSWORD\`, \`KEY_ALIAS\`, \`KEY_PASSWORD\`), vérification \`build-tools 36/35\` (\`zipalign -c\`, \`apksigner verify\`, \`aapt2 dump badging\`, contrôle \`resources.arsc\`), et publication directe sans ZIP dans **GitHub Releases** uniquement (\`permissions: contents: write\`, \`gh release\`, lien direct dans \`GITHUB_STEP_SUMMARY\`).`,
      ]
    : [];

  const guideLine = spec.includeUserGuide
    ? 'Guide utilisateur intégré et actualisé automatiquement (parcours métier, activation V3.1, IA & clé client, sauvegardes, matrice des rôles).'
    : 'Documentation externe uniquement.';

  if (format === 'client_spec') {
    return `# Cahier des charges fonctionnel — ${name}

**Client / Prospect :** ${clientLine}
**Éditeur :** ${ctx?.companyName || 'AppForge Studio Business Ultimate'}
**Offre / Niveau :** ${spec.offerTier}
**Identifiant technique produit :** \`${code}\`
**Secteur :** ${spec.sector}
**Langues :** ${spec.languages.join(', ')}
**Budget estimatif :** ${priceLine}${spec.budgetNote ? ` (${spec.budgetNote})` : ''}
**Échéance cible :** ${spec.targetDeadline || 'À définir ensemble'}

## 1. Contexte et objectif
- **Problème à résoudre :** ${spec.problem || 'À préciser'}
- **Objectif principal :** ${spec.objective || 'À préciser'}
- **Utilisateurs cibles :** ${spec.audience || 'À préciser'}

## 2. Plateformes, architecture AppForge V3.1 et périmètre
- **Supports visés :** ${spec.platforms.join(' · ')}
- **Hébergement / stockage :** ${spec.storageMode}
- **Licences & Cloud :** ${licenseDesc}
- **Assistant IA :** ${aiDesc}
- **Documentation intégrée :** ${guideLine}
${v31ArchLines.join('\n')}
${androidCiLines.join('\n')}
- **Modules inclus :**
${mods.map((m) => `  - ${m}`).join('\n')}

## 3. Règles métier et écrans prioritaires
- **Données principales :** ${spec.entities || 'À détailler pendant le cadrage'}
- **Règles métier :** ${spec.businessRules || 'À préciser'}
- **Écrans prioritaires :** ${spec.priorityScreens || 'Tableau de bord + flux métier principaux'}

## 4. Direction visuelle et ergonomie
- **Style :** ${spec.visualStyle}
- **Thème :** ${spec.themeMode === 'dual' ? 'Clair et sombre (avec bascule)' : spec.themeMode}
- **Couleurs :** principale \`${spec.primaryColor}\`, accent \`${spec.accentColor}\`
- **Typographie :** ${spec.typography}
- **Navigation :** ${spec.navigationPattern}
- **Finitions incluses :** ${spec.premiumFeatures.join(', ')}

## 5. Sécurité, validation et livrables
- **Authentification :** ${spec.authMode}
- **Exigences sécurité :**
${spec.securityRules.map((s) => `  - ${s}`).join('\n')}
- **Critères d’acceptation :** ${spec.acceptanceCriteria || 'Parcours complets testés sans erreur ni régression.'}
- **Livrables :**
${spec.deliverables.map((d) => `  - ${d}`).join('\n')}
${spec.extraNotes ? `\n## 6. Notes complémentaires\n${spec.extraNotes}\n` : ''}`;
  }

  if (format === 'ai_tech') {
    return `Agis en architecte logiciel senior et développeur full-stack TypeScript.
Conçois et implémente **${name}** (Product ID : \`${code}\`, offre : ${spec.offerTier}) selon la spécification suivante.

## Architecture, Assistant IA & Stack V3.1 / Android
- Plateformes : ${spec.platforms.join(', ')}
- Persistance : ${spec.storageMode}
- Authentification : ${spec.authMode}
- Assistant IA : ${aiDesc}
- Documentation : ${guideLine}
- Langue UI : ${spec.languages.join(', ')}
- Worker licences V3.1 : \`${worker}\`
- Politique produit V3 : cloudEnabled=${pol.cloudEnabled}, workspaceEnabled=${pol.workspaceEnabled}, collaborationEnabled=${pol.collaborationEnabled}, maxUsers=${pol.maxUsers}, maxDevices=${pol.maxDevices}, r2Attachments=${spec.r2Attachments}
- Mode de licence : ${licenseDesc}
${v31ArchLines.join('\n')}
${androidCiLines.join('\n')}

## Modèle de données & règles métier
- Entités : ${spec.entities || 'Définir des interfaces TypeScript strictes couvrant tous les modules ci-dessous.'}
- Modules à implémenter :
${mods.map((m) => `  - ${m}`).join('\n')}
- Règles métier impératives :
  ${spec.businessRules || 'Calculs financiers stricts, transitions d’états validées, aucune donnée fictive injectée automatiquement.'}
- Écrans prioritaires : ${spec.priorityScreens || 'Dashboard, listes filtrables, fiches détail, formulaires modaux.'}

## Design system & navigation
- Style : ${spec.visualStyle} | Densité : ${spec.density} | Animations : ${spec.motionLevel}
- Thème : ${spec.themeMode} | Couleur primaire : ${spec.primaryColor} | Accent : ${spec.accentColor}
- Typographie : ${spec.typography}
- Navigation : ${spec.navigationPattern}
- Finitions Premium : ${spec.premiumFeatures.join(' ; ')}

## Contraintes sécurité & qualité
${spec.securityRules.map((s) => `- ${s}`).join('\n')}
- Ne jamais stocker de code de licence brut, jeton admin ou mot de passe en clair dans localStorage/Firestore.
- Prévoir des tests unitaires métier (calculs, validations, garde-fous, règles V3, CSV, synchro D1, anti-suppression) + vérification TypeScript stricte (\`tsc --noEmit\`) + build production PWA.
- Critères d’acceptation : ${spec.acceptanceCriteria || 'Parcours bout-en-bout fonctionnels, responsive mobile/desktop sans chevauchement de boutons, zéro erreur console.'}
- Livrables attendus : ${spec.deliverables.join(', ')}
${spec.extraNotes ? `\n## Notes complémentaires\n${spec.extraNotes}\n` : ''}`;
  }

  // Default: ai_build (prompt complet prêt à coller dans un générateur d'app IA)
  return `Construis une application complète, soignée et prête pour la production nommée **${name}** (secteur : ${spec.sector}, niveau : ${spec.offerTier}, langue : ${spec.languages.join(', ')}).

### 1. Mission & utilisateurs
- **Problème à résoudre :** ${spec.problem || 'Digitaliser et fiabiliser le suivi métier quotidien.'}
- **Objectif principal :** ${spec.objective || 'Offrir une interface rapide, claire et exploitable sur mobile comme sur ordinateur.'}
- **Utilisateurs cibles :** ${spec.audience || 'Équipe opérationnelle et direction.'}
- **Client / contexte :** ${clientLine}

### 2. Plateformes, Assistant IA, Guide & Intégration AppForge V3.1
- **Plateformes :** ${spec.platforms.join(', ')}
- **Stockage & anti-suppression :** ${spec.storageMode}
- **Authentification :** ${spec.authMode}
- **Assistant IA :** ${aiDesc}
- **Guide utilisateur :** ${guideLine}
- **Product ID V3.1 :** \`${code}\`
- **Règles de licence :** ${licenseDesc}${spec.r2Attachments ? ' + pièces jointes chiffrées R2' : ''}.
${v31ArchLines.join('\n')}
${androidCiLines.join('\n')}

### 3. Modules & fonctionnalités à livrer
${mods.map((m) => `- ${m}`).join('\n')}
- **Données principales :** ${spec.entities || 'Modélise proprement toutes les entités et leurs relations.'}
- **Règles métier essentielles :** ${spec.businessRules || 'Valide strictement chaque saisie, gère les transitions d’états et empêche les incohérences comptables.'}
- **Écrans prioritaires :** ${spec.priorityScreens || 'Tableau de bord, gestion quotidienne, fiches détail et paramètres.'}

### 4. Design, navigation & finitions Premium
- **Direction visuelle :** ${spec.visualStyle}
- **Thème :** ${spec.themeMode === 'dual' ? 'Clair + sombre avec bouton de bascule' : spec.themeMode}
- **Palette :** primaire \`${spec.primaryColor}\`, accent \`${spec.accentColor}\`
- **Typographie :** ${spec.typography} (chiffres tabulaires alignés sur tous les montants)
- **Navigation :** ${spec.navigationPattern}
- **Densité :** ${spec.density} | **Animations :** ${spec.motionLevel}
- **Finitions Premium attendues :**
${spec.premiumFeatures.map((p) => `  - ${p}`).join('\n')}

### 5. Sécurité, tests & critères de réussite
${spec.securityRules.map((s) => `- ${s}`).join('\n')}
- **Critères d’acceptation :** ${spec.acceptanceCriteria || 'Toutes les actions CRUD fonctionnent, recherche/filtres réactifs sans chevauchement mobile, impression propre, zéro erreur TypeScript ni console.'}
- **Livrables attendus :** ${spec.deliverables.join(', ')}
- **Échéance cible :** ${spec.targetDeadline || 'Non précisée'}
${spec.extraNotes ? `\n### 6. Notes complémentaires\n${spec.extraNotes}\n` : ''}
Commence par poser une architecture modulaire propre, implémente chaque module réellement (pas de maquette vide ni de fausses métriques), puis vérifie les tests métier, \`tsc --noEmit\` et le build final PWA.`;
}

/** Suggest quote lines from a blueprint estimate so commercial workflow continues in 1 click */
export function buildQuoteLinesFromBlueprint(spec: BlueprintSpec) {
  const price = spec.estimatedPrice > 0 ? spec.estimatedPrice : estimateBlueprintPrice(spec);
  const label = `Conception & développement — ${spec.appName || 'Application sur mesure'} (${spec.offerTier})`;
  const modsSummary = `${spec.modules.length + spec.customModules.length} module(s), ${spec.platforms.length} support(s)`;
  const lines = [
    {
      productId: null,
      designation: `${label} — ${modsSummary}`.slice(0, 190),
      qty: '1',
      price: String(round2(price)),
      discount: '0',
    },
  ];
  return lines;
}

export function buildBlueprintFromLead(lead: LeadRecord, state: WorkspaceState): Partial<BlueprintSpec> {
  return {
    appName: lead.company ? `${lead.company} App` : '',
    objective: lead.need || '',
    audience: lead.company || lead.name,
    estimatedPrice: lead.estimatedValue && lead.estimatedValue > 0 ? lead.estimatedValue : 0,
    productCode: lead.company ? normalizeProductCode(lead.company).slice(0, 20) : '',
    extraNotes: state.config.defaultPaymentTerms ? `Conditions habituelles : ${state.config.defaultPaymentTerms}` : '',
  };
}
