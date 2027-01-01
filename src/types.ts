export type Role =
  | 'Administrateur'
  | 'Direction'
  | 'Commercial'
  | 'Gestionnaire de projets'
  | 'Développeur'
  | 'Responsable livraison'
  | 'Support';

export type ResourceKey =
  | 'dashboard'
  | 'crm'
  | 'conception'
  | 'catalogue'
  | 'ventes'
  | 'paiements'
  | 'projets'
  | 'licences'
  | 'telechargements'
  | 'operations'
  | 'reporting'
  | 'finance'
  | 'admin'
  | 'journal'
  | 'guide';

export type PermLevel = '' | 'r' | 'rw';

export type RouteId =
  | 'dashboard'
  | 'crm'
  | 'conception'
  | 'catalogue'
  | 'ventes'
  | 'projets'
  | 'licences'
  | 'telechargements'
  | 'operations'
  | 'reporting'
  | 'finance'
  | 'admin'
  | 'journal'
  | 'guide';

export type LeadStage =
  | 'Nouveau'
  | 'Contacté'
  | 'Besoin identifié'
  | 'Offre présentée'
  | 'Devis envoyé'
  | 'Négociation'
  | 'Gagné'
  | 'Perdu';

export type ProjectStage =
  | 'Analyse'
  | 'Cahier des charges'
  | 'Proposition'
  | 'Devis accepté'
  | 'Acompte reçu'
  | 'Conception'
  | 'Développement'
  | 'Tests'
  | 'Validation client'
  | 'Livraison'
  | 'Solde reçu'
  | 'Maintenance';

export type QuoteStatus = 'brouillon' | 'envoyé' | 'accepté' | 'refusé';
export type OrderStatus = 'confirmée' | 'en production' | 'livrée';
export type InvoiceType = 'acompte' | 'intermédiaire' | 'solde' | 'standard';
export type PaymentStatus = 'en attente' | 'confirmé' | 'rejeté';
export type ProductType =
  | 'standard'
  | 'sur mesure'
  | 'prestation'
  | 'extension'
  | 'maintenance'
  | 'support'
  | 'renouvellement';

/** AppForge V3 Cloudflare License plans */
export type LicensePlan =
  | 'essai 7 jours'
  | 'test_day'
  | 'monthly'
  | 'annual'
  | 'lifetime'
  | 'owner';

/** AppForge V3 License access modes (strictly distinct from commercial plan) */
export type LicenseMode = 'individual' | 'collaborative' | 'owner_master';

export type LicenseStatus = 'active' | 'suspendue' | 'révoquée' | 'expirée';

export type OperationKind = 'production' | 'livraison' | 'support';
export type OperationPriority = 'basse' | 'normale' | 'haute' | 'critique';
export type OperationStatus =
  | 'ouvert'
  | 'en cours'
  | 'en attente'
  | 'résolu'
  | 'livré'
  | 'fermé';

export interface HistoryEntry {
  at: string;
  stage: string;
  comment: string;
  by?: string;
}

export interface CompanyConfig {
  name: string;
  nif: string;
  stat: string;
  address: string;
  phone: string;
  email: string;
  currency: string;
  taxRate: number;
  defaultDepositPct: number;
  quoteValidityDays: number;
  defaultPaymentTerms: string;
  licensePrefix: string;
  workerUrl: string;
  paymentModes: string[];
  disabledPaymentModes: string[];
}

export interface MemberRecord {
  id: string;
  uid: string;
  email: string;
  name: string;
  role: Role;
  active: boolean;
}

export interface InviteRecord {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface ClientRecord {
  id: string;
  number: string;
  type: 'entreprise' | 'particulier';
  name: string;
  contact: string;
  email: string;
  phone: string;
  nif: string;
  stat: string;
  address: string;
  fromLeadId?: string;
  archived?: boolean;
  createdDay: string;
}

export interface LeadRecord {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  need: string;
  source: string;
  estimatedValue?: number;
  stage: LeadStage;
  clientId?: string;
  history: HistoryEntry[];
  createdDay: string;
}

export interface ProductRecord {
  id: string;
  identifiant: string;
  name: string;
  type: ProductType;
  category: string;
  icon?: string;
  price: number;
  licenseType: string;
  duration: string;
  currentVersion: string;
  downloadUrl: string;
  // AppForge V3 product cloud & collaboration policy
  cloudEnabled: boolean;
  workspaceEnabled: boolean;
  collaborationEnabled: boolean;
  maxUsers: number;
  maxDevices: number;
  description: string;
  status: 'actif' | 'inactif';
  createdDay: string;
}

export interface DocumentLine {
  productId?: string | null;
  designation: string;
  qty: number;
  price: number;
  discount: number;
  total: number;
}

export interface QuoteRecord {
  id: string;
  number: string;
  clientId: string;
  status: QuoteStatus;
  revisions: number;
  validUntil: string;
  paymentTerms: string;
  notes: string;
  depositPct: number;
  globalDiscount: number;
  taxRate: number;
  taxAmount: number;
  subtotal: number;
  discount: number;
  total: number;
  lines: DocumentLine[];
  blueprintId?: string;
  includeBlueprintAnnex?: boolean;
  createdDay: string;
}

export interface OrderRecord {
  id: string;
  number: string;
  quoteId: string;
  quoteNumber: string;
  clientId: string;
  status: OrderStatus;
  depositPct: number;
  globalDiscount: number;
  taxRate: number;
  taxAmount: number;
  subtotal: number;
  discount: number;
  total: number;
  lines: DocumentLine[];
  createdDay: string;
}

export interface InvoiceRecord {
  id: string;
  number: string;
  orderId: string;
  clientId: string;
  type: InvoiceType;
  amount: number;
  issuedAt: string;
  dueDate: string;
  status: 'émise';
  note?: string;
  linesSnapshot?: DocumentLine[];
}

export interface CreditRecord {
  id: string;
  number: string;
  invoiceId: string;
  clientId?: string;
  amount: number;
  reason: string;
  issuedAt: string;
}

export interface PaymentRecord {
  id: string;
  number: string;
  invoiceId: string;
  clientId?: string;
  amount: number;
  method: string;
  reference: string;
  proof: string;
  status: PaymentStatus;
  createdDay: string;
  confirmedAt?: string;
  confirmedBy?: string;
  rejectReason?: string;
}

export interface ProjectRecord {
  id: string;
  number: string;
  name: string;
  personal: boolean;
  clientId?: string;
  orderId?: string;
  productId?: string;
  productCode?: string;
  stage: ProjectStage;
  deadline: string;
  assignee?: string;
  notes: string;
  history: HistoryEntry[];
  createdDay: string;
}

export interface LicenseDevice {
  id: string;
  label: string;
  activatedAt: string;
  lastSeenAt?: string;
}

export interface LicenseRecord {
  id: string;
  number: string;
  licenseKey: string;
  cfLicenseId?: string;
  productId: string;
  productCode: string;
  productName: string;
  clientId: string;
  orderId?: string;
  invoiceId?: string;
  paymentReference?: string;
  type: LicensePlan;
  licenseMode: LicenseMode;
  status: LicenseStatus;
  maxDevices: number;
  devices: LicenseDevice[];
  cloudEnabled: boolean;
  cloudQuotaBytes: number;
  cloudRequestsDay: number;
  features: string[];
  issuedAt: string;
  expiresAt: string;
  revokeReason?: string;
  workerSynced: boolean;
  notes: string;
  history: HistoryEntry[];
}

export interface OperationRecord {
  id: string;
  number: string;
  kind: OperationKind;
  title: string;
  description: string;
  priority: OperationPriority;
  status: OperationStatus;
  clientId?: string;
  productId?: string;
  licenseId?: string;
  orderId?: string;
  projectId?: string;
  version?: string;
  downloadUrl?: string;
  assignee?: string;
  dueDate?: string;
  resolution?: string;
  createdDay: string;
}

export interface AuditRecord {
  id: string;
  at: string;
  user: string;
  userId: string;
  role: string;
  action: string;
  entity: string;
  label: string;
  details?: string;
}

export type BlueprintStatus = 'brouillon' | 'validé client' | 'devis créé' | 'en projet';

export interface BlueprintSpec {
  // 1. Identité & contexte métier
  appName: string;
  productCode: string;
  sector: string;
  audience: string;
  objective: string;
  problem: string;
  offerTier: 'Standard' | 'Pro' | 'Premium / Entreprise' | 'Sur mesure';
  languages: string[];
  // 2. Plateformes, stockage & règles AppForge V3.1
  platforms: string[];
  storageMode: string;
  licenseMode: 'none' | 'trial_auto' | 'individual' | 'collaborative' | 'owner_master';
  cloudEnabled: boolean;
  r2Attachments: boolean;
  maxUsers: number;
  maxDevices: number;
  includeV31MandatoryGate: boolean;
  includeAndroidCiStack: boolean;
  // 3. Modules & règles métier
  modules: string[];
  customModules: string[];
  entities: string;
  businessRules: string;
  priorityScreens: string;
  // 4. Design, navigation & finitions Premium
  visualStyle: string;
  themeMode: 'clair' | 'sombre' | 'dual';
  primaryColor: string;
  accentColor: string;
  typography: string;
  navigationPattern: string;
  density: 'confortable' | 'compacte';
  motionLevel: 'sobres' | 'dynamiques' | 'minimales';
  premiumFeatures: string[];
  // 5. Qualité, sécurité, IA client, guide, délais & budget
  authMode: string;
  aiClientKeyMode: 'proxy_plus_client_key' | 'proxy_only' | 'none';
  includeUserGuide: boolean;
  securityRules: string[];
  acceptanceCriteria: string;
  targetDeadline: string;
  deliverables: string[];
  budgetNote: string;
  // 6. Chiffrage suggéré
  estimatedPrice: number;
  extraNotes: string;
}

export interface BlueprintRecord {
  id: string;
  number: string;
  appName: string;
  productCode: string;
  status: BlueprintStatus;
  leadId?: string;
  clientId?: string;
  productId?: string;
  projectId?: string;
  quoteId?: string;
  estimatedPrice: number;
  specJson: string;
  createdDay: string;
}

export type ExpenseStatus = 'payée' | 'à payer' | 'partielle';
export type ExpenseAllocationScope = 'none' | 'single' | 'selected' | 'all';
export type DebtKind = 'fournisseur' | 'emprunt' | 'fiscal_social' | 'autre';
export type DebtStatus = 'en cours' | 'soldée' | 'en retard';

export interface ExpenseRecord {
  id: string;
  number: string;
  title: string;
  category: string;
  supplier: string;
  amount: number;
  paidAmount: number;
  date: string;
  dueDate: string;
  paymentMethod: string;
  status: ExpenseStatus;
  allocationScope?: ExpenseAllocationScope;
  productId?: string;
  productIds?: string[];
  projectId?: string;
  notes: string;
  createdDay: string;
}

export interface DebtRecord {
  id: string;
  number: string;
  creditor: string;
  kind: DebtKind;
  principal: number;
  paidAmount: number;
  date: string;
  dueDate: string;
  status: DebtStatus;
  paymentMethod: string;
  notes: string;
  createdDay: string;
}

export interface TreasuryMovement {
  id: string;
  number: string;
  kind: 'entrée' | 'sortie';
  label: string;
  category: string;
  amount: number;
  date: string;
  account: string;
  reference: string;
  notes: string;
  createdDay: string;
}

export interface WorkspaceState {
  config: CompanyConfig;
  members: MemberRecord[];
  invites: InviteRecord[];
  counters: Record<string, number>;
  clients: ClientRecord[];
  leads: LeadRecord[];
  products: ProductRecord[];
  quotes: QuoteRecord[];
  orders: OrderRecord[];
  invoices: InvoiceRecord[];
  credits: CreditRecord[];
  payments: PaymentRecord[];
  projects: ProjectRecord[];
  licenses: LicenseRecord[];
  operations: OperationRecord[];
  blueprints: BlueprintRecord[];
  expenses: ExpenseRecord[];
  debts: DebtRecord[];
  treasury: TreasuryMovement[];
  audit: AuditRecord[];
}

export type CfAuthMode = 'none' | 'bearer' | 'owner_master';

export interface CfSession {
  mode: CfAuthMode;
  bearerToken: string;
  ownerToken: string;
  installationId: string;
  workerUrl: string;
}

export interface CfAppPolicy {
  productId: string;
  cloudEnabled: boolean;
  workspaceEnabled: boolean;
  collaborationEnabled: boolean;
  maxUsers: number;
  maxDevices: number;
  updatedAt?: string;
}

export interface CfApp {
  productId: string;
  name: string;
  status: string;
  description?: string;
  createdAt?: string;
  updatedAt?: string;
  cloudEnabled?: boolean;
  workspaceEnabled?: boolean;
  collaborationEnabled?: boolean;
  maxUsers?: number;
  maxDevices?: number;
  policy?: CfAppPolicy;
  raw?: Record<string, unknown>;
}

export interface CfDevice {
  id?: string;
  deviceId?: string;
  label?: string;
  deviceName?: string;
  platform?: string;
  appVersion?: string;
  activatedAt?: string;
  lastSeenAt?: string;
  ip?: string;
  [k: string]: unknown;
}

export interface CfLicense {
  id: string;
  productId: string;
  code?: string;
  codePrefix?: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  status: string;
  plan: string;
  licenseMode: LicenseMode;
  maxDevices: number;
  expiresAt?: string | null;
  paymentReference?: string;
  createdAt?: string;
  updatedAt?: string;
  activations?: number;
  devices?: CfDevice[];
  cloudEnabled?: boolean;
  cloudMaxBytes?: number;
  cloudRequestsDay?: number;
  revokeReason?: string;
  notes?: string;
  raw?: Record<string, unknown>;
}

export interface CfCloudEntitlements {
  enabled: boolean;
  maxBytes: number;
  requestsDay: number;
}

export interface CfTrial {
  productId: string;
  installationHash?: string;
  deviceName?: string;
  startedAt?: string;
  expiresAt?: string;
  status?: string;
  trialCount?: number;
  [k: string]: unknown;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  at?: string;
}

export interface AiConversationRecord {
  id: string;
  title: string;
  preview: string;
  messageCount: number;
  messages: AiChatMessage[];
  updatedAtIso: string;
}

export type ThemeMode = 'light' | 'dark';
export type AccentPalette = 'cobalt' | 'emerald' | 'indigo' | 'amber' | 'rose';
export type FontPreset = 'jakarta' | 'manrope' | 'dm_sans' | 'outfit' | 'editorial';
export type FontScale = 'compact' | 'normal' | 'large';

export interface UserAppearancePref {
  themeMode: ThemeMode;
  accentPalette: AccentPalette;
  fontPreset: FontPreset;
  fontScale: FontScale;
}

