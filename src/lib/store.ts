import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { isMaskedLicenseCode } from './cloudflare';
import {
  addDaysIso,
  can,
  CANONICAL_PRODUCT_ID,
  checkProjectStageGuard,
  computeLicenseExpiry,
  computeLines,
  DEFAULT_LICENSE_CLOUD_BYTES,
  DEFAULT_LICENSE_REQUESTS_DAY,
  DEFAULT_TRIAL_CLOUD_BYTES,
  DEFAULT_TRIAL_REQUESTS_DAY,
  defaultCompanyConfig,
  DISPLAY_APP_NAME,
  EPS,
  fail,
  generateLicenseKey,
  invoiceCredits,
  invoiceDue,
  invoicePaid,
  invoicePending,
  isDemoEntry,
  isoDay,
  isValidSafeUrl,
  LEAD_CLOSED,
  LEAD_STAGES,
  normalizeProductCode,
  ORDER_FLOW,
  orderSummary,
  parseOptionalPct,
  parseStrictNumber,
  PRODUCT_TYPES,
  PROJECT_STAGES,
  QUOTE_FLOW,
  requireText,
  ROLES,
  round2,
  sanitizeId,
  uid,
  validateLicenseEmission,
  validateProductPolicy,
  type ValidatedBackup,
} from '../domain/domain';
import type {
  AiChatMessage,
  AiConversationRecord,
  BlueprintRecord,
  BlueprintStatus,
  CfApp,
  CfLicense,
  ClientRecord,
  CompanyConfig,
  DebtKind,
  DebtRecord,
  DebtStatus,
  DocumentLine,
  ExpenseAllocationScope,
  ExpenseRecord,
  ExpenseStatus,
  InvoiceType,
  LeadStage,
  LicenseMode,
  LicensePlan,
  LicenseRecord,
  LicenseStatus,
  MemberRecord,
  OperationKind,
  OperationPriority,
  OperationStatus,
  OrderStatus,
  ProductRecord,
  ProductType,
  ProjectStage,
  QuoteStatus,
  ResourceKey,
  Role,
  TreasuryMovement,
  UserAppearancePref,
  WorkspaceState,
} from '../types';
import { loadLocalAppearance, sanitizeAppearancePref, saveLocalAppearance } from './appearance';

const WORKSPACE_STORAGE_KEY = 'appforge_workspace_v2';
const ACTIVE_OPERATOR_KEY = 'appforge_active_operator_uid_v1';
const LOCAL_AI_CONV_KEY = 'appforge_ai_conversations_local_v1';
const CUSTOM_PRODUCT_CATEGORIES_KEY = 'appforge_custom_product_categories_v1';
const MAX_AUDIT_ENTRIES = 600;

export function getCustomProductCategories(): string[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_PRODUCT_CATEGORIES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((v) => cleanStr(v, 80)).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

export function addCustomProductCategory(category: string): string[] {
  const clean = cleanStr(category, 80);
  if (!clean) return getCustomProductCategories();
  const current = getCustomProductCategories();
  if (current.some((c) => c.toLowerCase() === clean.toLowerCase())) return current;
  const next = [...current, clean].sort((a, b) => a.localeCompare(b, 'fr'));
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(CUSTOM_PRODUCT_CATEGORIES_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export const DEFAULT_LOCAL_ADMIN: MemberRecord = {
  id: 'local-admin',
  uid: 'local-admin',
  email: 'admin@appforge.local',
  name: 'Administrateur',
  role: 'Administrateur',
  active: true,
};

function assertRole(member: MemberRecord, res: ResourceKey, level: 'r' | 'w') {
  if (!member.active) fail('Ce profil opérateur est désactivé.');
  if (!can(member.role, res, level)) {
    fail(
      `Action refusée : le profil « ${member.role} » n’a pas le droit ${level === 'w' ? 'de modification' : 'de lecture'} sur « ${res} ».`
    );
  }
}

function cleanStr(v: unknown, maxLen: number): string {
  return String(v ?? '').trim().slice(0, maxLen);
}

function actorUid(member: MemberRecord): string {
  return member.uid || DEFAULT_LOCAL_ADMIN.uid;
}

function defaultWorkspaceState(): WorkspaceState {
  return {
    config: defaultCompanyConfig(),
    members: [{ ...DEFAULT_LOCAL_ADMIN }],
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
    expenses: [],
    debts: [],
    treasury: [],
    audit: [],
  };
}

function readRawWorkspace(): WorkspaceState {
  const fallback = defaultWorkspaceState();
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) {
      persistRawWorkspace(fallback);
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    const members = Array.isArray(parsed.members) && parsed.members.length > 0
      ? parsed.members
      : [{ ...DEFAULT_LOCAL_ADMIN }];
    const cfg = { ...defaultCompanyConfig(), ...(parsed.config || {}) };
    return {
      config: cfg,
      members,
      invites: Array.isArray(parsed.invites) ? parsed.invites : [],
      counters: parsed.counters && typeof parsed.counters === 'object' ? parsed.counters : {},
      clients: Array.isArray(parsed.clients) ? parsed.clients : [],
      leads: Array.isArray(parsed.leads) ? parsed.leads : [],
      products: Array.isArray(parsed.products) ? parsed.products : [],
      quotes: Array.isArray(parsed.quotes) ? parsed.quotes : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      credits: Array.isArray(parsed.credits) ? parsed.credits : [],
      payments: Array.isArray(parsed.payments) ? parsed.payments : [],
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      licenses: Array.isArray(parsed.licenses) ? parsed.licenses : [],
      operations: Array.isArray(parsed.operations) ? parsed.operations : [],
      blueprints: Array.isArray(parsed.blueprints) ? parsed.blueprints : [],
      expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
      debts: Array.isArray(parsed.debts) ? parsed.debts : [],
      treasury: Array.isArray(parsed.treasury) ? parsed.treasury : [],
      audit: Array.isArray(parsed.audit) ? parsed.audit : [],
    };
  } catch {
    return fallback;
  }
}

function persistRawWorkspace(state: WorkspaceState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Retry trimming old audit logs if localStorage quota is approached
    try {
      const trimmed: WorkspaceState = {
        ...state,
        audit: state.audit.slice(0, 150),
      };
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // storage unavailable
    }
  }
}

function appendAuditEntry(
  store: WorkspaceState,
  member: MemberRecord,
  action: string,
  entity: string,
  label: string,
  details = ''
) {
  const entry = {
    id: sanitizeId(`aud-${Date.now().toString(36)}-${uid().slice(0, 8)}`),
    at: new Date().toISOString(),
    user: member.name.slice(0, 120),
    userId: actorUid(member),
    role: member.role.slice(0, 60),
    action: action.slice(0, 80),
    entity: entity.slice(0, 60),
    label: label.slice(0, 300),
    ...(details ? { details: details.slice(0, 600) } : {}),
  };
  store.audit = [entry, ...(store.audit || [])].slice(0, MAX_AUDIT_ENTRIES);
}

function nextLocalSequence(store: WorkspaceState, prefix: string, now = new Date()): string {
  const key = `${prefix}-${now.getFullYear()}`;
  const next = (Number(store.counters[key]) || 0) + 1;
  store.counters[key] = next;
  return `${key}-${String(next).padStart(4, '0')}`;
}

// ---------- Local Operator Profile Resolution (No Firebase Login Required) ----------
export function resolveActiveLocalMember(): MemberRecord {
  const ws = readRawWorkspace();
  const savedUid = typeof localStorage !== 'undefined' ? localStorage.getItem(ACTIVE_OPERATOR_KEY) : null;
  const activeMembers = ws.members.filter((m) => m.active);
  const match =
    (savedUid ? activeMembers.find((m) => m.uid === savedUid) : undefined) ||
    activeMembers.find((m) => m.role === 'Administrateur') ||
    activeMembers[0] ||
    ws.members[0] ||
    DEFAULT_LOCAL_ADMIN;
  return match;
}

export function setActiveLocalMemberUid(memberUid: string): MemberRecord {
  const ws = readRawWorkspace();
  const found = ws.members.find((m) => m.uid === memberUid && m.active);
  if (!found) fail('Profil opérateur introuvable ou désactivé.');
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(ACTIVE_OPERATOR_KEY, found.uid);
  }
  return found;
}

/** Legacy compatibility wrapper (unused for gating; resolves local operator) */
export async function resolveCurrentMember(_user?: User | null): Promise<MemberRecord> {
  return resolveActiveLocalMember();
}

export async function loadWorkspace(member: MemberRecord): Promise<WorkspaceState> {
  const raw = readRawWorkspace();
  const r = member.role;
  const canDir = r === 'Administrateur' || r === 'Direction';
  const sortedAudit = [...raw.audit].sort((a, b) => (a.at < b.at ? 1 : -1));

  return {
    config: raw.config,
    members: canDir ? raw.members : [member],
    invites: r === 'Administrateur' ? raw.invites : [],
    counters: raw.counters,
    clients: can(r, 'crm') ? [...raw.clients].sort((a, b) => a.name.localeCompare(b.name, 'fr')) : [],
    leads: can(r, 'crm') ? [...raw.leads].sort((a, b) => (a.createdDay < b.createdDay ? 1 : -1)) : [],
    products: can(r, 'catalogue') ? [...raw.products].sort((a, b) => a.name.localeCompare(b.name, 'fr')) : [],
    quotes: can(r, 'ventes') ? [...raw.quotes].sort((a, b) => (a.number < b.number ? 1 : -1)) : [],
    orders: can(r, 'ventes') ? [...raw.orders].sort((a, b) => (a.number < b.number ? 1 : -1)) : [],
    invoices: can(r, 'ventes') ? [...raw.invoices].sort((a, b) => (a.number < b.number ? 1 : -1)) : [],
    credits: can(r, 'ventes') ? [...raw.credits].sort((a, b) => (a.number < b.number ? 1 : -1)) : [],
    payments: can(r, 'paiements') ? [...raw.payments].sort((a, b) => (a.number < b.number ? 1 : -1)) : [],
    projects: can(r, 'projets') ? [...raw.projects].sort((a, b) => (a.number < b.number ? 1 : -1)) : [],
    licenses: can(r, 'licences') ? [...raw.licenses].sort((a, b) => (a.number < b.number ? 1 : -1)) : [],
    operations: can(r, 'operations') ? [...raw.operations].sort((a, b) => (a.number < b.number ? 1 : -1)) : [],
    blueprints: can(r, 'conception') ? [...raw.blueprints].sort((a, b) => (a.number < b.number ? 1 : -1)) : [],
    expenses: can(r, 'finance') ? [...(raw.expenses || [])].sort((a, b) => (a.date < b.date ? 1 : -1)) : [],
    debts: can(r, 'finance') ? [...(raw.debts || [])].sort((a, b) => (a.date < b.date ? 1 : -1)) : [],
    treasury: can(r, 'finance') ? [...(raw.treasury || [])].sort((a, b) => (a.date < b.date ? 1 : -1)) : [],
    audit: canDir ? sortedAudit : [],
  };
}

// ---------- Admin & Config ----------
export async function saveCompanyConfig(member: MemberRecord, next: CompanyConfig) {
  assertRole(member, 'admin', 'w');
  const name = requireText(next.name, 'Nom de l’entreprise obligatoire.', 160);
  if (next.workerUrl && !isValidSafeUrl(next.workerUrl)) {
    fail('URL Worker Cloudflare invalide (http/https requis).');
  }
  const licensePrefix = next.licensePrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  if (licensePrefix.length < 2) fail('Préfixe de licence : 2 à 12 caractères alphanumériques majuscules.');
  const taxRate = parseOptionalPct(next.taxRate, 'TVA (%)');
  const defaultDepositPct = parseOptionalPct(next.defaultDepositPct, 'Acompte par défaut (%)');
  const quoteValidityDays = Math.round(
    parseStrictNumber(next.quoteValidityDays, 'Validité devis (j)', { min: 1, max: 365 })
  );

  const ws = readRawWorkspace();
  ws.config = {
    name,
    nif: cleanStr(next.nif, 60),
    stat: cleanStr(next.stat, 60),
    address: cleanStr(next.address, 400),
    phone: cleanStr(next.phone, 60),
    email: cleanStr(next.email, 160),
    currency: cleanStr(next.currency || 'Ar', 12) || 'Ar',
    taxRate,
    defaultDepositPct,
    quoteValidityDays,
    defaultPaymentTerms: cleanStr(next.defaultPaymentTerms, 500),
    licensePrefix,
    workerUrl: cleanStr(next.workerUrl, 300),
    paymentModes: next.paymentModes.slice(0, 30),
    disabledPaymentModes: next.disabledPaymentModes.slice(0, 30),
  };
  appendAuditEntry(ws, member, 'modification', 'entreprise', name);
  persistRawWorkspace(ws);
}

export async function addLocalMemberProfile(
  member: MemberRecord,
  data: { email?: string; name: string; role: Role }
): Promise<MemberRecord> {
  assertRole(member, 'admin', 'w');
  const name = requireText(data.name, 'Nom du profil obligatoire.', 120);
  if (!ROLES.includes(data.role)) fail('Profil inconnu.');
  const email = cleanStr(data.email || `${name.toLowerCase().replace(/[^a-z0-9]+/g, '.')}@appforge.local`, 160).toLowerCase();
  const ws = readRawWorkspace();
  const newUid = sanitizeId(`op-${uid()}`);
  const created: MemberRecord = {
    id: newUid,
    uid: newUid,
    email,
    name,
    role: data.role,
    active: true,
  };
  ws.members = [...ws.members, created];
  appendAuditEntry(ws, member, 'création profil', 'utilisateurs', `${name} (${data.role})`);
  persistRawWorkspace(ws);
  return created;
}

export async function addInvite(member: MemberRecord, data: { email: string; name: string; role: Role }) {
  assertRole(member, 'admin', 'w');
  const email = requireText(data.email, 'E-mail obligatoire.', 160).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Format d’e-mail invalide.');
  const name = requireText(data.name, 'Nom obligatoire.', 120);
  if (!ROLES.includes(data.role)) fail('Profil inconnu.');

  const ws = readRawWorkspace();
  // Create a direct local operator profile too so roles can be tested/switched immediately
  const existingIdx = ws.members.findIndex((m) => m.email.toLowerCase() === email);
  if (existingIdx < 0) {
    const opUid = sanitizeId(`op-${uid()}`);
    ws.members.push({ id: opUid, uid: opUid, email, name, role: data.role, active: true });
  }
  ws.invites = [...ws.invites.filter((i) => i.email !== email), { id: email, email, name, role: data.role }];
  appendAuditEntry(ws, member, 'ajout opérateur', 'utilisateurs', `${name} (${email}) → ${data.role}`);
  persistRawWorkspace(ws);
}

export async function removeInvite(member: MemberRecord, email: string) {
  assertRole(member, 'admin', 'w');
  const ws = readRawWorkspace();
  ws.invites = ws.invites.filter((i) => i.email !== email);
  appendAuditEntry(ws, member, 'suppression invitation', 'utilisateurs', email);
  persistRawWorkspace(ws);
}

export async function updateMemberRole(
  member: MemberRecord,
  target: MemberRecord,
  patch: { role: Role; active: boolean; name: string }
) {
  assertRole(member, 'admin', 'w');
  if (!ROLES.includes(patch.role)) fail('Profil inconnu.');
  if (target.uid === member.uid && (!patch.active || patch.role !== 'Administrateur')) {
    fail('Vous ne pouvez pas retirer le rôle Administrateur au profil actif ni le désactiver.');
  }
  const cleanName = requireText(patch.name, 'Nom obligatoire.', 120);
  const ws = readRawWorkspace();
  ws.members = ws.members.map((m) =>
    m.uid === target.uid ? { ...m, name: cleanName, role: patch.role, active: Boolean(patch.active) } : m
  );
  appendAuditEntry(ws, member, 'modification rôle', 'utilisateurs', `${cleanName} → ${patch.role} (${patch.active ? 'actif' : 'inactif'})`);
  persistRawWorkspace(ws);
}

export async function resetLocalWorkspaceData(member: MemberRecord): Promise<void> {
  assertRole(member, 'admin', 'w');
  const fresh = defaultWorkspaceState();
  appendAuditEntry(fresh, member, 'réinitialisation', 'système', 'Espace local remis à zéro');
  persistRawWorkspace(fresh);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(ACTIVE_OPERATOR_KEY, DEFAULT_LOCAL_ADMIN.uid);
  }
}

// ---------- CRM ----------
export async function createClient(
  member: MemberRecord,
  data: {
    type: 'entreprise' | 'particulier';
    name: string;
    contact?: string;
    email?: string;
    phone?: string;
    nif?: string;
    stat?: string;
    address?: string;
    fromLeadId?: string;
  }
): Promise<string> {
  assertRole(member, 'crm', 'w');
  const name = requireText(data.name, 'Nom du client obligatoire.', 160);
  const ws = readRawWorkspace();
  const number = nextLocalSequence(ws, 'CLI');
  const id = sanitizeId(uid());
  const client: ClientRecord = {
    id,
    number,
    type: data.type === 'particulier' ? 'particulier' : 'entreprise',
    name,
    contact: cleanStr(data.contact, 120),
    email: cleanStr(data.email, 160),
    phone: cleanStr(data.phone, 60),
    nif: cleanStr(data.nif, 60),
    stat: cleanStr(data.stat, 60),
    address: cleanStr(data.address, 400),
    fromLeadId: cleanStr(data.fromLeadId, 128),
    archived: false,
    createdDay: isoDay(),
  };
  ws.clients.push(client);
  appendAuditEntry(ws, member, 'création', 'clients', `${number} · ${name}`);
  persistRawWorkspace(ws);
  return id;
}

export async function updateClient(
  member: MemberRecord,
  id: string,
  patch: Partial<{
    type: 'entreprise' | 'particulier';
    name: string;
    contact: string;
    email: string;
    phone: string;
    nif: string;
    stat: string;
    address: string;
    archived: boolean;
  }>
) {
  assertRole(member, 'crm', 'w');
  if (patch.name !== undefined) requireText(patch.name, 'Le nom du client ne peut pas être vide.', 160);
  const ws = readRawWorkspace();
  const idx = ws.clients.findIndex((c) => c.id === id);
  if (idx < 0) fail('Client introuvable.');
  const cur = ws.clients[idx];
  ws.clients[idx] = {
    ...cur,
    ...(patch.type !== undefined ? { type: patch.type === 'particulier' ? 'particulier' : 'entreprise' } : {}),
    ...(patch.name !== undefined ? { name: cleanStr(patch.name, 160) } : {}),
    ...(patch.contact !== undefined ? { contact: cleanStr(patch.contact, 120) } : {}),
    ...(patch.email !== undefined ? { email: cleanStr(patch.email, 160) } : {}),
    ...(patch.phone !== undefined ? { phone: cleanStr(patch.phone, 60) } : {}),
    ...(patch.nif !== undefined ? { nif: cleanStr(patch.nif, 60) } : {}),
    ...(patch.stat !== undefined ? { stat: cleanStr(patch.stat, 60) } : {}),
    ...(patch.address !== undefined ? { address: cleanStr(patch.address, 400) } : {}),
    ...(patch.archived !== undefined ? { archived: Boolean(patch.archived) } : {}),
  };
  appendAuditEntry(ws, member, 'modification', 'clients', patch.name || cur.name);
  persistRawWorkspace(ws);
}

export async function createLead(
  member: MemberRecord,
  data: { name: string; company?: string; email?: string; phone?: string; need?: string; source?: string; estimatedValue?: unknown }
) {
  assertRole(member, 'crm', 'w');
  const name = requireText(data.name, 'Nom du prospect obligatoire.', 120);
  const est =
    data.estimatedValue === '' || data.estimatedValue === undefined
      ? 0
      : parseStrictNumber(data.estimatedValue, 'Valeur estimée', { min: 0 });
  const ws = readRawWorkspace();
  const id = sanitizeId(uid());
  ws.leads.push({
    id,
    name,
    company: cleanStr(data.company, 160),
    email: cleanStr(data.email, 160),
    phone: cleanStr(data.phone, 60),
    need: cleanStr(data.need, 1000),
    source: cleanStr(data.source, 80),
    estimatedValue: round2(est),
    stage: 'Nouveau',
    clientId: '',
    history: [{ at: isoDay(), stage: 'Nouveau', comment: 'Création', by: member.name }],
    createdDay: isoDay(),
  });
  appendAuditEntry(ws, member, 'création', 'prospects', name);
  persistRawWorkspace(ws);
}

export async function moveLead(member: MemberRecord, _state: WorkspaceState, id: string, stage: LeadStage, comment = '') {
  assertRole(member, 'crm', 'w');
  const ws = readRawWorkspace();
  const idx = ws.leads.findIndex((l) => l.id === id);
  if (idx < 0) fail('Prospect introuvable.');
  const lead = ws.leads[idx];
  if (!LEAD_STAGES.includes(stage)) fail('Étape inconnue.');
  if (LEAD_CLOSED.includes(lead.stage)) fail('Un prospect clôturé ne peut plus changer d’étape.');
  if (lead.stage === stage) return;
  const history = [...(lead.history || []), { at: isoDay(), stage, comment: cleanStr(comment, 200), by: member.name }].slice(-50);
  ws.leads[idx] = { ...lead, stage, history };
  appendAuditEntry(ws, member, 'changement d’étape', 'prospects', `${lead.name} → ${stage}`);
  persistRawWorkspace(ws);
}

export async function convertLead(member: MemberRecord, _state: WorkspaceState, leadId: string) {
  assertRole(member, 'crm', 'w');
  const ws = readRawWorkspace();
  const idx = ws.leads.findIndex((l) => l.id === leadId);
  if (idx < 0) fail('Prospect introuvable.');
  const lead = ws.leads[idx];
  if (lead.clientId) fail('Ce prospect est déjà converti en client.');

  const number = nextLocalSequence(ws, 'CLI');
  const clientId = sanitizeId(uid());
  const clientName = lead.company || lead.name;
  ws.clients.push({
    id: clientId,
    number,
    type: lead.company ? 'entreprise' : 'particulier',
    name: clientName,
    contact: lead.company ? lead.name : '',
    email: lead.email || '',
    phone: lead.phone || '',
    nif: '',
    stat: '',
    address: '',
    fromLeadId: lead.id,
    archived: false,
    createdDay: isoDay(),
  });
  ws.leads[idx] = { ...lead, clientId };
  appendAuditEntry(ws, member, 'conversion', 'prospects', `${lead.name} → ${number} · ${clientName}`);
  persistRawWorkspace(ws);
}

// ---------- Catalogue ----------
export async function createProduct(
  member: MemberRecord,
  _state: WorkspaceState,
  data: {
    identifiant: string;
    name: string;
    type: ProductType;
    category?: string;
    icon?: string;
    price: unknown;
    licenseType?: string;
    duration?: string;
    currentVersion?: string;
    downloadUrl?: string;
    cloudEnabled?: boolean;
    workspaceEnabled?: boolean;
    collaborationEnabled?: boolean;
    maxUsers?: unknown;
    maxDevices?: unknown;
    description?: string;
    status?: 'actif' | 'inactif';
  }
) {
  assertRole(member, 'catalogue', 'w');
  const ws = readRawWorkspace();
  const identifiant = normalizeProductCode(data.identifiant);
  if (identifiant.length < 2) fail('Identifiant produit invalide (min 2 caractères alphanumériques).');
  if (ws.products.some((p) => p.identifiant.toUpperCase() === identifiant)) fail('Cet identifiant produit existe déjà.');
  const name = requireText(data.name, 'Nom du produit obligatoire.', 160);
  if (!PRODUCT_TYPES.includes(data.type)) fail('Type de produit inconnu.');
  const price = round2(parseStrictNumber(data.price, 'Prix', { min: 0 }));
  const downloadUrl = cleanStr(data.downloadUrl, 400);
  if (downloadUrl && !isValidSafeUrl(downloadUrl)) fail('URL de téléchargement invalide (http/https requis).');
  const maxDevices = Math.round(parseStrictNumber(data.maxDevices ?? 10, 'Plafond d’appareils', { min: 1, max: 10 }));
  const maxUsers = Math.round(parseStrictNumber(data.maxUsers ?? 1, 'Utilisateurs max', { min: 1, max: 100 }));
  const policyErr = validateProductPolicy({
    cloudEnabled: Boolean(data.cloudEnabled),
    workspaceEnabled: Boolean(data.workspaceEnabled),
    collaborationEnabled: Boolean(data.collaborationEnabled),
    maxUsers,
    maxDevices,
  });
  if (policyErr) fail(policyErr);

  const id = sanitizeId(uid());
  ws.products.push({
    id,
    identifiant,
    name,
    type: data.type,
    category: cleanStr(data.category, 80),
    icon: cleanStr(data.icon, 40) || undefined,
    price,
    licenseType: cleanStr(data.licenseType, 40),
    duration: cleanStr(data.duration, 60),
    currentVersion: cleanStr(data.currentVersion, 40),
    downloadUrl,
    cloudEnabled: Boolean(data.cloudEnabled),
    workspaceEnabled: Boolean(data.workspaceEnabled),
    collaborationEnabled: Boolean(data.collaborationEnabled),
    maxUsers,
    maxDevices,
    description: cleanStr(data.description, 1500),
    status: data.status === 'inactif' ? 'inactif' : 'actif',
    createdDay: isoDay(),
  });
  appendAuditEntry(ws, member, 'création', 'produits', `${identifiant} · ${name}`);
  persistRawWorkspace(ws);
  return id;
}

export async function updateProduct(
  member: MemberRecord,
  id: string,
  patch: Partial<{
    name: string;
    category: string;
    icon: string;
    price: unknown;
    licenseType: string;
    duration: string;
    currentVersion: string;
    downloadUrl: string;
    cloudEnabled: boolean;
    workspaceEnabled: boolean;
    collaborationEnabled: boolean;
    maxUsers: unknown;
    maxDevices: unknown;
    description: string;
    status: 'actif' | 'inactif';
  }>
) {
  assertRole(member, 'catalogue', 'w');
  const ws = readRawWorkspace();
  const idx = ws.products.findIndex((p) => p.id === id);
  if (idx < 0) fail('Produit introuvable.');
  const cur = ws.products[idx];

  const nextProd: ProductRecord = { ...cur };
  if (patch.name !== undefined) nextProd.name = requireText(patch.name, 'Nom obligatoire.', 160);
  if (patch.category !== undefined) nextProd.category = cleanStr(patch.category, 80);
  if (patch.icon !== undefined) nextProd.icon = cleanStr(patch.icon, 40) || undefined;
  if (patch.price !== undefined) nextProd.price = round2(parseStrictNumber(patch.price, 'Prix', { min: 0 }));
  if (patch.licenseType !== undefined) nextProd.licenseType = cleanStr(patch.licenseType, 40);
  if (patch.duration !== undefined) nextProd.duration = cleanStr(patch.duration, 60);
  if (patch.currentVersion !== undefined) nextProd.currentVersion = cleanStr(patch.currentVersion, 40);
  if (patch.downloadUrl !== undefined) {
    const u = cleanStr(patch.downloadUrl, 400);
    if (u && !isValidSafeUrl(u)) fail('URL de téléchargement invalide (http/https requis).');
    nextProd.downloadUrl = u;
  }
  if (patch.description !== undefined) nextProd.description = cleanStr(patch.description, 1500);
  if (patch.status !== undefined) nextProd.status = patch.status === 'inactif' ? 'inactif' : 'actif';

  const cloudEnabled = patch.cloudEnabled !== undefined ? Boolean(patch.cloudEnabled) : cur.cloudEnabled;
  const workspaceEnabled = patch.workspaceEnabled !== undefined ? Boolean(patch.workspaceEnabled) : cur.workspaceEnabled;
  const collaborationEnabled = patch.collaborationEnabled !== undefined ? Boolean(patch.collaborationEnabled) : cur.collaborationEnabled;
  const maxUsers = Math.round(parseStrictNumber(patch.maxUsers ?? cur.maxUsers ?? 1, 'Utilisateurs max', { min: 1, max: 100 }));
  const maxDevices = Math.round(parseStrictNumber(patch.maxDevices ?? cur.maxDevices ?? 10, 'Plafond d’appareils', { min: 1, max: 10 }));
  const err = validateProductPolicy({ cloudEnabled, workspaceEnabled, collaborationEnabled, maxUsers, maxDevices });
  if (err) fail(err);

  nextProd.cloudEnabled = cloudEnabled;
  nextProd.workspaceEnabled = workspaceEnabled;
  nextProd.collaborationEnabled = collaborationEnabled;
  nextProd.maxUsers = maxUsers;
  nextProd.maxDevices = maxDevices;

  ws.products[idx] = nextProd;
  appendAuditEntry(ws, member, 'modification', 'produits', `${cur.identifiant} · ${nextProd.name}`);
  persistRawWorkspace(ws);
}

// ---------- Devis, Commandes, Factures, Avoirs, Paiements ----------
export async function createQuote(
  member: MemberRecord,
  _state: WorkspaceState,
  data: {
    clientId: string;
    validUntil?: string;
    paymentTerms?: string;
    notes?: string;
    depositPct?: unknown;
    globalDiscount?: unknown;
    taxRate?: unknown;
    blueprintId?: string;
    includeBlueprintAnnex?: boolean;
    lines: Array<{ productId?: string | null; designation: string; qty: unknown; price: unknown; discount?: unknown }>;
  }
) {
  assertRole(member, 'ventes', 'w');
  const ws = readRawWorkspace();
  if (!ws.clients.some((c) => c.id === data.clientId)) fail('Client introuvable.');
  const calc = computeLines(data.lines, data.globalDiscount, data.taxRate);
  const depositPct = parseOptionalPct(data.depositPct, 'Acompte (%)');
  const number = nextLocalSequence(ws, 'DEV');
  const id = sanitizeId(uid());
  const blueprintId = cleanStr(data.blueprintId, 128);
  const includeBlueprintAnnex = Boolean(blueprintId && (data.includeBlueprintAnnex ?? true));

  ws.quotes.push({
    id,
    number,
    clientId: data.clientId,
    status: 'brouillon',
    revisions: 0,
    validUntil: cleanStr(data.validUntil, 10),
    paymentTerms: cleanStr(data.paymentTerms, 600),
    notes: cleanStr(data.notes, 1000),
    depositPct,
    ...calc,
    blueprintId,
    includeBlueprintAnnex,
    createdDay: isoDay(),
  });
  appendAuditEntry(ws, member, 'création', 'devis', number);
  persistRawWorkspace(ws);
  return id;
}

export async function updateDraftQuote(
  member: MemberRecord,
  _state: WorkspaceState,
  quoteId: string,
  data: {
    clientId: string;
    validUntil?: string;
    paymentTerms?: string;
    notes?: string;
    depositPct?: unknown;
    globalDiscount?: unknown;
    taxRate?: unknown;
    blueprintId?: string;
    includeBlueprintAnnex?: boolean;
    lines: Array<{ productId?: string | null; designation: string; qty: unknown; price: unknown; discount?: unknown }>;
  }
) {
  assertRole(member, 'ventes', 'w');
  const ws = readRawWorkspace();
  const idx = ws.quotes.findIndex((q) => q.id === quoteId);
  if (idx < 0) fail('Devis introuvable.');
  const existing = ws.quotes[idx];
  if (existing.status !== 'brouillon') {
    fail('Seul un devis en brouillon peut être modifié. Utilisez « Réviser » après refus.');
  }
  if (!ws.clients.some((c) => c.id === data.clientId)) fail('Client introuvable.');
  const calc = computeLines(data.lines, data.globalDiscount, data.taxRate);
  const depositPct = parseOptionalPct(data.depositPct, 'Acompte (%)');
  const blueprintId = data.blueprintId !== undefined ? cleanStr(data.blueprintId, 128) : cleanStr(existing.blueprintId, 128);
  const includeBlueprintAnnex =
    blueprintId.length > 0
      ? data.includeBlueprintAnnex !== undefined
        ? Boolean(data.includeBlueprintAnnex)
        : Boolean(existing.includeBlueprintAnnex)
      : false;

  ws.quotes[idx] = {
    ...existing,
    clientId: data.clientId,
    validUntil: cleanStr(data.validUntil, 10),
    paymentTerms: cleanStr(data.paymentTerms, 600),
    notes: cleanStr(data.notes, 1000),
    depositPct,
    ...calc,
    blueprintId,
    includeBlueprintAnnex,
  };
  appendAuditEntry(ws, member, 'modification', 'devis', existing.number);
  persistRawWorkspace(ws);
}

export async function duplicateQuote(member: MemberRecord, state: WorkspaceState, quoteId: string) {
  assertRole(member, 'ventes', 'w');
  const q = readRawWorkspace().quotes.find((x) => x.id === quoteId);
  if (!q) fail('Devis introuvable.');
  await createQuote(member, state, {
    clientId: q.clientId,
    validUntil: addDaysIso(isoDay(), state.config.quoteValidityDays || 30),
    paymentTerms: q.paymentTerms,
    notes: q.notes,
    depositPct: q.depositPct,
    globalDiscount: q.globalDiscount,
    taxRate: q.taxRate,
    blueprintId: q.blueprintId,
    includeBlueprintAnnex: q.includeBlueprintAnnex,
    lines: q.lines.map((l) => ({ ...l })),
  });
}

export async function setQuoteStatus(member: MemberRecord, _state: WorkspaceState, quoteId: string, status: QuoteStatus) {
  assertRole(member, 'ventes', 'w');
  const ws = readRawWorkspace();
  const idx = ws.quotes.findIndex((x) => x.id === quoteId);
  if (idx < 0) fail('Devis introuvable.');
  const q = ws.quotes[idx];
  if (!(QUOTE_FLOW[q.status] || []).includes(status)) fail(`Passage de « ${q.status} » à « ${status} » impossible.`);
  ws.quotes[idx] = {
    ...q,
    status,
    revisions: q.status === 'refusé' && status === 'brouillon' ? (q.revisions || 0) + 1 : q.revisions,
  };
  appendAuditEntry(ws, member, 'statut', 'devis', `${q.number} → ${status}`);
  persistRawWorkspace(ws);
}

export async function deleteQuote(member: MemberRecord, quoteId: string): Promise<void> {
  assertRole(member, 'ventes', 'w');
  const ws = readRawWorkspace();
  const q = ws.quotes.find((x) => x.id === quoteId);
  if (!q) fail('Devis introuvable.');
  const clientName = ws.clients.find((c) => c.id === q.clientId)?.name || '';
  ws.quotes = ws.quotes.filter((x) => x.id !== quoteId);
  ws.blueprints = ws.blueprints.map((bp) => (bp.quoteId === quoteId ? { ...bp, quoteId: '' } : bp));
  ws.orders = ws.orders.map((o) => (o.quoteId === quoteId ? { ...o, quoteId: '' } : o));
  appendAuditEntry(
    ws,
    member,
    'suppression définitive',
    'devis',
    `${q.number}${clientName ? ` · ${clientName}` : ''} · ${q.total}`
  );
  persistRawWorkspace(ws);
}

export async function createOrderFromQuote(member: MemberRecord, _state: WorkspaceState, quoteId: string) {
  assertRole(member, 'ventes', 'w');
  const ws = readRawWorkspace();
  const q = ws.quotes.find((x) => x.id === quoteId);
  if (!q) fail('Devis introuvable.');
  if (q.status !== 'accepté') fail('Seul un devis accepté peut devenir une commande.');
  if (ws.orders.some((o) => o.quoteId === q.id)) fail('Ce devis a déjà une commande.');
  const number = nextLocalSequence(ws, 'CMD');
  const id = sanitizeId(uid());
  ws.orders.push({
    id,
    number,
    quoteId: q.id,
    quoteNumber: q.number,
    clientId: q.clientId,
    status: 'confirmée',
    depositPct: q.depositPct || 0,
    globalDiscount: q.globalDiscount || 0,
    taxRate: q.taxRate || 0,
    taxAmount: q.taxAmount || 0,
    subtotal: q.subtotal,
    discount: q.discount || 0,
    total: q.total,
    lines: q.lines,
    createdDay: isoDay(),
  });
  appendAuditEntry(ws, member, 'création', 'commandes', `${number} depuis ${q.number}`);
  persistRawWorkspace(ws);
}

export async function setOrderStatus(member: MemberRecord, _state: WorkspaceState, orderId: string, status: OrderStatus) {
  assertRole(member, 'ventes', 'w');
  const ws = readRawWorkspace();
  const idx = ws.orders.findIndex((x) => x.id === orderId);
  if (idx < 0) fail('Commande introuvable.');
  const o = ws.orders[idx];
  if (!(ORDER_FLOW[o.status] || []).includes(status)) fail(`Passage de « ${o.status} » à « ${status} » impossible.`);
  ws.orders[idx] = { ...o, status };
  appendAuditEntry(ws, member, 'statut', 'commandes', `${o.number} → ${status}`);
  persistRawWorkspace(ws);
}

export async function deleteOrder(member: MemberRecord, orderId: string): Promise<void> {
  assertRole(member, 'ventes', 'w');
  const ws = readRawWorkspace();
  const o = ws.orders.find((x) => x.id === orderId);
  if (!o) fail('Commande introuvable.');
  const clientName = ws.clients.find((c) => c.id === o.clientId)?.name || '';
  ws.orders = ws.orders.filter((x) => x.id !== orderId);
  ws.projects = ws.projects.map((pr) => (pr.orderId === orderId ? { ...pr, orderId: '' } : pr));
  ws.invoices = ws.invoices.map((inv) => (inv.orderId === orderId ? { ...inv, orderId: '' } : inv));
  ws.licenses = ws.licenses.map((lic) => (lic.orderId === orderId ? { ...lic, orderId: '' } : lic));
  appendAuditEntry(
    ws,
    member,
    'suppression définitive',
    'commandes',
    `${o.number}${clientName ? ` · ${clientName}` : ''} · ${o.total}`
  );
  persistRawWorkspace(ws);
}

export async function createInvoice(
  member: MemberRecord,
  _state: WorkspaceState,
  data: { orderId: string; type: InvoiceType; amount: unknown; dueDate?: string; note?: string }
) {
  assertRole(member, 'ventes', 'w');
  const ws = readRawWorkspace();
  const o = ws.orders.find((x) => x.id === data.orderId);
  if (!o) fail('Commande introuvable.');
  const amount = round2(parseStrictNumber(data.amount, 'Montant de la facture', { gtZero: true }));
  const summary = orderSummary(ws, o.id);
  if (amount > summary.toInvoice + EPS) fail(`Montant supérieur au reste à facturer (${round2(summary.toInvoice)}).`);
  const number = nextLocalSequence(ws, 'FAC');
  const id = sanitizeId(uid());
  ws.invoices.push({
    id,
    number,
    orderId: o.id,
    clientId: o.clientId,
    type: data.type,
    amount,
    issuedAt: isoDay(),
    dueDate: cleanStr(data.dueDate, 10),
    status: 'émise',
    note: cleanStr(data.note, 500),
    linesSnapshot: o.lines.slice(0, 50),
  });
  appendAuditEntry(ws, member, 'émission', 'factures', `${number} (${data.type})`);
  persistRawWorkspace(ws);
}

export async function deleteInvoice(member: MemberRecord, invoiceId: string): Promise<void> {
  assertRole(member, 'ventes', 'w');
  const ws = readRawWorkspace();
  const inv = ws.invoices.find((x) => x.id === invoiceId);
  if (!inv) fail('Facture introuvable.');
  const clientName = ws.clients.find((c) => c.id === inv.clientId)?.name || '';
  const removedPayments = ws.payments.filter((p) => p.invoiceId === invoiceId).length;
  const removedCredits = ws.credits.filter((c) => c.invoiceId === invoiceId).length;
  ws.invoices = ws.invoices.filter((x) => x.id !== invoiceId);
  ws.payments = ws.payments.filter((p) => p.invoiceId !== invoiceId);
  ws.credits = ws.credits.filter((c) => c.invoiceId !== invoiceId);
  ws.licenses = ws.licenses.map((lic) => (lic.invoiceId === invoiceId ? { ...lic, invoiceId: '' } : lic));
  const extra: string[] = [];
  if (removedPayments > 0) extra.push(`${removedPayments} paiement(s) retiré(s)`);
  if (removedCredits > 0) extra.push(`${removedCredits} avoir(s) retiré(s)`);
  appendAuditEntry(
    ws,
    member,
    'suppression définitive',
    'factures',
    `${inv.number}${clientName ? ` · ${clientName}` : ''} · ${inv.amount}${extra.length ? ` (${extra.join(', ')})` : ''}`
  );
  persistRawWorkspace(ws);
}

export async function createCredit(
  member: MemberRecord,
  _state: WorkspaceState,
  data: { invoiceId: string; amount: unknown; reason: string }
) {
  assertRole(member, 'ventes', 'w');
  const ws = readRawWorkspace();
  const inv = ws.invoices.find((x) => x.id === data.invoiceId);
  if (!inv) fail('Facture introuvable.');
  const amount = round2(parseStrictNumber(data.amount, 'Montant de l’avoir', { gtZero: true }));
  const credited = invoiceCredits(ws, inv.id);
  if (amount > round2(inv.amount - credited) + EPS) fail('Montant supérieur à ce qui reste avoir sur cette facture.');
  if (invoicePaid(ws, inv.id) > round2(inv.amount - credited - amount) + EPS) {
    fail('Cet avoir ferait passer la facture sous le montant déjà encaissé.');
  }
  const reason = requireText(data.reason, 'Motif de l’avoir obligatoire.', 600);
  const number = nextLocalSequence(ws, 'AV');
  const id = sanitizeId(uid());
  ws.credits.push({
    id,
    number,
    invoiceId: inv.id,
    clientId: inv.clientId,
    amount,
    reason,
    issuedAt: isoDay(),
  });
  appendAuditEntry(ws, member, 'avoir', 'avoirs', `${number} sur ${inv.number}`);
  persistRawWorkspace(ws);
}

export async function createPayment(
  member: MemberRecord,
  _state: WorkspaceState,
  data: { invoiceId: string; amount: unknown; method: string; reference?: string; proof?: string }
) {
  assertRole(member, 'ventes', 'w');
  const ws = readRawWorkspace();
  const inv = ws.invoices.find((x) => x.id === data.invoiceId);
  if (!inv) fail('Facture introuvable.');
  const amount = round2(parseStrictNumber(data.amount, 'Montant du paiement', { gtZero: true }));
  const available = round2(invoiceDue(ws, inv) - invoicePending(ws, inv.id));
  if (amount > available + EPS) fail(`Montant supérieur au solde disponible (${available}).`);
  const activeModes = ws.config.paymentModes.filter((m) => !ws.config.disabledPaymentModes.includes(m));
  if (!activeModes.includes(data.method)) fail('Mode de paiement invalide ou désactivé.');
  const reference = cleanStr(data.reference, 120);
  if (data.method === 'MVola' && !reference) {
    fail('Référence MVola obligatoire pour valider ultérieurement la transaction.');
  }
  const number = nextLocalSequence(ws, 'PAY');
  const id = sanitizeId(uid());
  ws.payments.push({
    id,
    number,
    invoiceId: inv.id,
    clientId: inv.clientId,
    amount,
    method: data.method,
    reference,
    proof: cleanStr(data.proof, 500),
    status: 'en attente',
    createdDay: isoDay(),
    confirmedAt: '',
    confirmedBy: '',
    rejectReason: '',
  });
  appendAuditEntry(ws, member, 'paiement déclaré', 'paiements', `${number} · ${amount}`);
  persistRawWorkspace(ws);
}

export async function confirmPayment(member: MemberRecord, _state: WorkspaceState, paymentId: string) {
  assertRole(member, 'paiements', 'w');
  const ws = readRawWorkspace();
  const idx = ws.payments.findIndex((x) => x.id === paymentId);
  if (idx < 0) fail('Paiement introuvable.');
  const p = ws.payments[idx];
  if (p.status !== 'en attente') fail('Seul un paiement en attente peut être confirmé.');
  ws.payments[idx] = {
    ...p,
    status: 'confirmé',
    confirmedAt: isoDay(),
    confirmedBy: actorUid(member),
  };
  appendAuditEntry(ws, member, 'encaissement confirmé', 'paiements', p.number);
  persistRawWorkspace(ws);
}

export async function rejectPayment(member: MemberRecord, _state: WorkspaceState, paymentId: string, reason: string) {
  assertRole(member, 'paiements', 'w');
  const ws = readRawWorkspace();
  const idx = ws.payments.findIndex((x) => x.id === paymentId);
  if (idx < 0) fail('Paiement introuvable.');
  const p = ws.payments[idx];
  if (p.status !== 'en attente') fail('Seul un paiement en attente peut être rejeté.');
  const cleanReason = requireText(reason, 'Motif du rejet obligatoire.', 500);
  ws.payments[idx] = {
    ...p,
    status: 'rejeté',
    rejectReason: cleanReason,
  };
  appendAuditEntry(ws, member, 'paiement rejeté', 'paiements', `${p.number} · ${cleanReason}`);
  persistRawWorkspace(ws);
}

// ---------- Projets ----------
export async function createProject(
  member: MemberRecord,
  _state: WorkspaceState,
  data: {
    name: string;
    personal: boolean;
    clientId?: string;
    orderId?: string;
    productId?: string;
    productCode?: string;
    deadline?: string;
    assignee?: string;
    notes?: string;
  }
) {
  assertRole(member, 'projets', 'w');
  const ws = readRawWorkspace();
  const name = requireText(data.name, 'Nom du projet obligatoire.', 160);
  let clientId = '';
  let orderId = '';
  if (!data.personal) {
    if (!data.clientId || !ws.clients.some((c) => c.id === data.clientId)) fail('Client requis pour un projet client.');
    clientId = data.clientId;
    if (data.orderId) {
      const o = ws.orders.find((x) => x.id === data.orderId);
      if (!o) fail('Commande introuvable.');
      if (o.clientId !== clientId) fail('La commande ne correspond pas à ce client.');
      orderId = o.id;
    }
  }
  const number = nextLocalSequence(ws, 'PRJ');
  const id = sanitizeId(uid());
  ws.projects.push({
    id,
    number,
    name,
    personal: Boolean(data.personal),
    clientId,
    orderId,
    productId: cleanStr(data.productId, 128),
    productCode: cleanStr(data.productCode, 60),
    stage: PROJECT_STAGES[0],
    deadline: cleanStr(data.deadline, 10),
    assignee: cleanStr(data.assignee, 120),
    notes: cleanStr(data.notes, 2000),
    history: [{ at: isoDay(), stage: PROJECT_STAGES[0], comment: 'Création', by: member.name }],
    createdDay: isoDay(),
  });
  appendAuditEntry(ws, member, 'création', 'projets', name);
  persistRawWorkspace(ws);
  return id;
}

export async function updateProject(
  member: MemberRecord,
  _state: WorkspaceState,
  projectId: string,
  patch: {
    name?: string;
    clientId?: string;
    orderId?: string;
    productId?: string;
    productCode?: string;
    deadline?: string;
    assignee?: string;
    notes?: string;
  }
) {
  assertRole(member, 'projets', 'w');
  const ws = readRawWorkspace();
  const idx = ws.projects.findIndex((p) => p.id === projectId);
  if (idx < 0) fail('Projet introuvable.');
  const pr = ws.projects[idx];
  const updated = { ...pr };
  if (patch.name !== undefined) updated.name = requireText(patch.name, 'Nom obligatoire.', 160);
  if (patch.deadline !== undefined) updated.deadline = cleanStr(patch.deadline, 10);
  if (patch.assignee !== undefined) updated.assignee = cleanStr(patch.assignee, 120);
  if (patch.notes !== undefined) updated.notes = cleanStr(patch.notes, 2000);
  if (patch.productId !== undefined) updated.productId = cleanStr(patch.productId, 128);
  if (patch.productCode !== undefined) updated.productCode = cleanStr(patch.productCode, 60);
  if (!pr.personal && patch.clientId !== undefined) {
    if (patch.clientId && !ws.clients.some((c) => c.id === patch.clientId)) fail('Client introuvable.');
    updated.clientId = patch.clientId;
  }
  if (!pr.personal && patch.orderId !== undefined) {
    const effectiveClient = updated.clientId;
    if (patch.orderId) {
      const o = ws.orders.find((x) => x.id === patch.orderId);
      if (!o) fail('Commande introuvable.');
      if (effectiveClient && o.clientId !== effectiveClient) fail('La commande ne correspond pas au client du projet.');
      updated.orderId = o.id;
      if (!effectiveClient) updated.clientId = o.clientId;
    } else {
      updated.orderId = '';
    }
  }
  ws.projects[idx] = updated;
  appendAuditEntry(ws, member, 'modification', 'projets', updated.name);
  persistRawWorkspace(ws);
}

export async function registerProjectAsProduct(
  member: MemberRecord,
  projectId: string,
  data: {
    identifiant: string;
    name: string;
    type?: ProductType;
    category?: string;
    price?: unknown;
    licenseType?: string;
    currentVersion?: string;
    cloudEnabled?: boolean;
    workspaceEnabled?: boolean;
    collaborationEnabled?: boolean;
    maxUsers?: unknown;
    maxDevices?: unknown;
    description?: string;
    status?: 'actif' | 'inactif';
  }
): Promise<{ productId: string; productCode: string; created: boolean }> {
  assertRole(member, 'catalogue', 'w');
  const ws = readRawWorkspace();
  const prIdx = ws.projects.findIndex((p) => p.id === projectId);
  if (prIdx < 0) fail('Projet introuvable.');
  const pr = ws.projects[prIdx];

  const identifiant = normalizeProductCode(data.identifiant || pr.name);
  if (identifiant.length < 2) fail('Identifiant produit invalide (min 2 caractères alphanumériques).');
  const name = requireText(data.name || pr.name, 'Nom de l’application obligatoire.', 160);
  const price = round2(parseStrictNumber(data.price ?? 0, 'Prix', { min: 0 }));
  const maxDevices = Math.round(parseStrictNumber(data.maxDevices ?? 3, 'Plafond d’appareils', { min: 1, max: 10 }));
  const maxUsers = Math.round(parseStrictNumber(data.maxUsers ?? 1, 'Utilisateurs max', { min: 1, max: 100 }));
  const cloudEnabled = data.cloudEnabled ?? true;
  const workspaceEnabled = data.workspaceEnabled ?? false;
  const collaborationEnabled = data.collaborationEnabled ?? false;
  const policyErr = validateProductPolicy({ cloudEnabled, workspaceEnabled, collaborationEnabled, maxUsers, maxDevices });
  if (policyErr) fail(policyErr);

  const existingIdx = ws.products.findIndex(
    (p) => (pr.productId && p.id === pr.productId) || p.identifiant.toUpperCase() === identifiant
  );
  let productId = '';
  let created = false;
  if (existingIdx >= 0) {
    const cur = ws.products[existingIdx];
    productId = cur.id;
    ws.products[existingIdx] = {
      ...cur,
      identifiant,
      name,
      category: cleanStr(data.category, 80) || cur.category,
      price,
      licenseType: cleanStr(data.licenseType, 40) || cur.licenseType,
      currentVersion: cleanStr(data.currentVersion, 40) || cur.currentVersion,
      cloudEnabled,
      workspaceEnabled,
      collaborationEnabled,
      maxUsers,
      maxDevices,
      description: cleanStr(data.description, 1500) || cur.description,
      status: data.status === 'inactif' ? 'inactif' : 'actif',
    };
    appendAuditEntry(ws, member, 'màj app projet', 'produits', `${identifiant} · ${name}`);
  } else {
    created = true;
    productId = sanitizeId(uid());
    ws.products.push({
      id: productId,
      identifiant,
      name,
      type: data.type && PRODUCT_TYPES.includes(data.type) ? data.type : pr.personal ? 'standard' : 'sur mesure',
      category: cleanStr(data.category, 80) || (pr.personal ? 'Produit Studio' : 'Sur mesure'),
      price,
      licenseType: cleanStr(data.licenseType, 40) || 'annual',
      duration: '12 mois',
      currentVersion: cleanStr(data.currentVersion, 40) || '1.0.0',
      downloadUrl: '',
      cloudEnabled,
      workspaceEnabled,
      collaborationEnabled,
      maxUsers,
      maxDevices,
      description: cleanStr(data.description, 1500) || cleanStr(pr.notes, 1500),
      status: data.status === 'inactif' ? 'inactif' : 'actif',
      createdDay: isoDay(),
    });
    appendAuditEntry(ws, member, 'création app directe', 'produits', `${identifiant} · ${name} (depuis ${pr.number})`);
  }

  ws.projects[prIdx] = {
    ...pr,
    productId,
    productCode: identifiant,
    history: [
      ...(pr.history || []),
      {
        at: isoDay(),
        stage: pr.stage,
        comment: `Application ${identifiant} enregistrée dans AppForge Admin`,
        by: member.name,
      },
    ].slice(-80),
  };
  persistRawWorkspace(ws);
  return { productId, productCode: identifiant, created };
}

export async function advanceProject(member: MemberRecord, _state: WorkspaceState, projectId: string, comment = '') {
  assertRole(member, 'projets', 'w');
  const ws = readRawWorkspace();
  const idx = ws.projects.findIndex((p) => p.id === projectId);
  if (idx < 0) fail('Projet introuvable.');
  const pr = ws.projects[idx];
  const currentIdx = PROJECT_STAGES.indexOf(pr.stage);
  if (currentIdx < 0 || currentIdx >= PROJECT_STAGES.length - 1) fail('Ce projet est déjà à la dernière étape.');
  const next = PROJECT_STAGES[currentIdx + 1] as ProjectStage;
  const guardErr = checkProjectStageGuard(ws, pr, next);
  if (guardErr) fail(guardErr);
  const history = [...(pr.history || []), { at: isoDay(), stage: next, comment: cleanStr(comment, 200), by: member.name }].slice(-80);
  ws.projects[idx] = { ...pr, stage: next, history };
  appendAuditEntry(ws, member, 'étape', 'projets', `${pr.name} → ${next}`);
  persistRawWorkspace(ws);
}

// ---------- Licences (local + synchronisation bidirectionnelle Cloudflare D1 V3) ----------
export async function createLicenseRecord(
  member: MemberRecord,
  _state: WorkspaceState,
  data: {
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
    maxDevices?: unknown;
    cloudEnabled?: boolean;
    cloudQuotaBytes?: unknown;
    cloudRequestsDay?: unknown;
    features?: string[];
    expiresAt?: string;
    workerSynced?: boolean;
    freeDirect?: boolean;
    notes?: string;
    maskedKey?: string;
  }
) {
  assertRole(member, 'licences', 'w');
  const ws = readRawWorkspace();
  const isOwner = data.type === 'owner' || data.licenseMode === 'owner_master';
  const rawProdId = cleanStr(data.productId, 128);
  const rawCode = normalizeProductCode(data.productCodeOverride || rawProdId || '');
  const matchedProduct =
    ws.products.find((p) => (rawProdId && p.id === rawProdId) || (rawCode && p.identifiant.toUpperCase() === rawCode)) ||
    (!rawProdId && !rawCode ? ws.products.find((p) => p.status === 'actif') || ws.products[0] : undefined);
  const isFreeOrDirect = Boolean(data.freeDirect) || data.type === 'test_day' || data.type === 'essai 7 jours';
  if (!matchedProduct && !isOwner && !isFreeOrDirect && !(data.workerSynced && rawCode)) {
    fail('Application / produit introuvable.');
  }

  const resolvedCode = matchedProduct?.identifiant || rawCode || CANONICAL_PRODUCT_ID;
  const resolvedProductId = matchedProduct?.id || resolvedCode;
  const resolvedProductName =
    matchedProduct?.name ||
    cleanStr(data.productNameOverride, 160) ||
    (resolvedCode === CANONICAL_PRODUCT_ID ? DISPLAY_APP_NAME : resolvedCode);
  const productDescriptor = matchedProduct || {
    identifiant: resolvedCode,
    cloudEnabled: true,
    workspaceEnabled: true,
    collaborationEnabled: true,
    maxUsers: 10,
    maxDevices: 10,
    status: 'actif' as const,
  };

  const cleanClientId = cleanStr(data.clientId, 128);
  if (cleanClientId && !ws.clients.some((c) => c.id === cleanClientId)) fail('Client introuvable.');
  const rawMaxDevices = data.maxDevices === undefined || data.maxDevices === '' ? (isOwner ? 10 : 1) : data.maxDevices;
  const maxDevices = Math.round(parseStrictNumber(rawMaxDevices, 'Appareils max', { min: 1, max: 10 }));
  const isFreeOrInternal =
    isOwner ||
    data.type === 'test_day' ||
    data.type === 'essai 7 jours' ||
    Boolean(data.freeDirect);

  const err = validateLicenseEmission({
    product: productDescriptor,
    plan: data.type,
    licenseMode: data.licenseMode,
    maxDevices,
    paymentReference: data.paymentReference,
    freeDirect: isFreeOrInternal,
  });
  if (err) fail(err);

  if (!isFreeOrInternal) {
    const refClean = cleanStr(data.paymentReference, 100).toLowerCase();
    const matchingPays = ws.payments.filter(
      (p) => p.reference.trim().toLowerCase() === refClean || p.number.trim().toLowerCase() === refClean
    );
    if (matchingPays.length > 0 && !matchingPays.some((p) => p.status === 'confirmé')) {
      fail('Ce paiement est encore en attente ou rejeté. Confirmez-le ou cochez « Attribution directe / gratuite ».');
    }
    if (data.invoiceId) {
      const invConfirmed = ws.payments.some((p) => p.invoiceId === data.invoiceId && p.status === 'confirmé');
      if (!invConfirmed) {
        fail('La facture liée ne comporte aucun paiement confirmé.');
      }
    }
  }

  const isTrial = data.type === 'essai 7 jours' || data.type === 'test_day';
  const cloudQuotaBytes = Math.round(
    parseStrictNumber(data.cloudQuotaBytes ?? (isTrial ? DEFAULT_TRIAL_CLOUD_BYTES : DEFAULT_LICENSE_CLOUD_BYTES), 'Quota Cloud (octets)', {
      min: 1024,
      max: 1073741824,
    })
  );
  const cloudRequestsDay = Math.round(
    parseStrictNumber(data.cloudRequestsDay ?? (isTrial ? DEFAULT_TRIAL_REQUESTS_DAY : DEFAULT_LICENSE_REQUESTS_DAY), 'Requêtes Cloud / jour', {
      min: 1,
      max: 100000,
    })
  );

  const issuedAt = isoDay();
  const expiresAt = data.expiresAt !== undefined && data.expiresAt !== '' ? data.expiresAt : computeLicenseExpiry(data.type, issuedAt);
  const number = nextLocalSequence(ws, 'LIC');
  const id = sanitizeId(uid());
  const licenseKey = data.maskedKey || (data.workerSynced ? `CF-SYNC-${number}` : generateLicenseKey(ws.config.licensePrefix));
  const defaultRef = isOwner ? 'OWNER-LIBRE' : data.type === 'test_day' ? 'TEST-INTERNE' : isFreeOrInternal ? 'GRATUIT-DIRECT' : '';

  ws.licenses.push({
    id,
    number,
    licenseKey,
    cfLicenseId: cleanStr(data.cfLicenseId, 128),
    productId: resolvedProductId,
    productCode: resolvedCode,
    productName: resolvedProductName,
    clientId: cleanClientId,
    orderId: cleanStr(data.orderId, 128),
    invoiceId: cleanStr(data.invoiceId, 128),
    paymentReference: cleanStr(data.paymentReference, 100) || defaultRef,
    type: data.type,
    licenseMode: data.licenseMode,
    status: 'active',
    maxDevices,
    devices: [],
    cloudEnabled: Boolean(data.cloudEnabled ?? true),
    cloudQuotaBytes,
    cloudRequestsDay,
    features: (data.features || []).slice(0, 20),
    issuedAt,
    expiresAt,
    revokeReason: '',
    workerSynced: Boolean(data.workerSynced),
    notes: cleanStr(data.notes, 1000),
    history: [
      {
        at: issuedAt,
        stage: 'Créée',
        comment: data.workerSynced
          ? 'Émise via Worker Cloudflare V3'
          : isOwner
            ? 'Créée librement (OWNER MASTER sans exigence)'
            : isFreeOrInternal
              ? 'Créée directement (interne / gratuit / famille)'
              : 'Dossier commercial local',
        by: member.name,
      },
    ],
  });
  appendAuditEntry(ws, member, 'création licence', 'licences', `${number} · ${resolvedCode} (${data.licenseMode})`);
  persistRawWorkspace(ws);
  return { id, number, licenseKey };
}

export async function deleteLicenseRecord(member: MemberRecord, licenseId: string): Promise<void> {
  assertRole(member, 'licences', 'w');
  const ws = readRawWorkspace();
  const target = ws.licenses.find((l) => l.id === licenseId);
  if (!target) fail('Licence introuvable.');
  const clientName = ws.clients.find((c) => c.id === target.clientId)?.name || '';
  ws.licenses = ws.licenses.filter((l) => l.id !== licenseId);
  const details = [
    `${target.number} · ${target.productCode} (${target.licenseKey})`,
    `statut : ${target.status}`,
    clientName ? `titulaire : ${clientName}` : '',
    target.revokeReason ? `motif révocation : ${target.revokeReason}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  appendAuditEntry(ws, member, 'suppression définitive', 'licences', details);
  persistRawWorkspace(ws);
}

export async function recordLicenseAuditEvent(
  member: MemberRecord,
  action: string,
  targetLabel: string
): Promise<void> {
  assertRole(member, 'licences', 'w');
  const ws = readRawWorkspace();
  appendAuditEntry(ws, member, action, 'licences', cleanStr(targetLabel, 500));
  persistRawWorkspace(ws);
}

export async function updateLicenseRecord(
  member: MemberRecord,
  _state: WorkspaceState,
  licenseId: string,
  patch: Partial<{
    status: LicenseStatus;
    licenseKey: string;
    expiresAt: string;
    maxDevices: number;
    cloudEnabled: boolean;
    cloudQuotaBytes: number;
    cloudRequestsDay: number;
    revokeReason: string;
    notes: string;
    cfLicenseId: string;
    workerSynced: boolean;
    devices: Array<{ id: string; label: string; activatedAt: string }>;
  }>,
  historyComment = ''
) {
  assertRole(member, 'licences', 'w');
  const ws = readRawWorkspace();
  const idx = ws.licenses.findIndex((l) => l.id === licenseId);
  if (idx < 0) fail('Licence introuvable.');
  const lic = ws.licenses[idx];
  const updated: LicenseRecord = { ...lic };

  if (patch.status !== undefined) updated.status = patch.status;
  if (patch.licenseKey !== undefined) {
    const cleanedKey = cleanStr(patch.licenseKey, 160);
    if (cleanedKey) updated.licenseKey = cleanedKey;
  }
  if (patch.expiresAt !== undefined) updated.expiresAt = cleanStr(patch.expiresAt, 10);
  if (patch.maxDevices !== undefined) {
    updated.maxDevices = Math.round(parseStrictNumber(patch.maxDevices, 'Appareils max', { min: 1, max: 10 }));
  }
  if (patch.cloudEnabled !== undefined) updated.cloudEnabled = Boolean(patch.cloudEnabled);
  if (patch.cloudQuotaBytes !== undefined) {
    updated.cloudQuotaBytes = Math.round(parseStrictNumber(patch.cloudQuotaBytes, 'Quota Cloud (octets)', { min: 1024, max: 1073741824 }));
  }
  if (patch.cloudRequestsDay !== undefined) {
    updated.cloudRequestsDay = Math.round(parseStrictNumber(patch.cloudRequestsDay, 'Requêtes/jour', { min: 1, max: 100000 }));
  }
  if (patch.revokeReason !== undefined) updated.revokeReason = cleanStr(patch.revokeReason, 500);
  if (patch.notes !== undefined) updated.notes = cleanStr(patch.notes, 1000);
  if (patch.cfLicenseId !== undefined) updated.cfLicenseId = cleanStr(patch.cfLicenseId, 128);
  if (patch.workerSynced !== undefined) updated.workerSynced = Boolean(patch.workerSynced);
  if (patch.devices !== undefined) updated.devices = patch.devices.slice(0, 10);
  if (historyComment) {
    updated.history = [
      ...(lic.history || []),
      { at: isoDay(), stage: updated.status, comment: cleanStr(historyComment, 200), by: member.name },
    ].slice(-50);
  }
  ws.licenses[idx] = updated;
  appendAuditEntry(ws, member, 'mise à jour licence', 'licences', `${lic.number} · ${historyComment || updated.status}`);
  persistRawWorkspace(ws);
}

// ---------- Cloudflare D1 <-> Local Workspace Mirror Sync ----------
function mapCfPlanToLocal(plan: string): LicensePlan {
  const s = String(plan || '').toLowerCase();
  if (s === 'owner' || s === 'owner_master') return 'owner';
  if (s === 'lifetime') return 'lifetime';
  if (s === 'annual' || s === 'yearly') return 'annual';
  if (s === 'monthly') return 'monthly';
  if (s === 'test_day') return 'test_day';
  if (s.includes('7')) return 'essai 7 jours';
  return 'annual';
}

function mapCfModeToLocal(mode: string | undefined, plan: LicensePlan): LicenseMode {
  if (plan === 'owner') return 'owner_master';
  if (mode === 'collaborative') return 'collaborative';
  if (mode === 'owner_master') return 'owner_master';
  return 'individual';
}

function mapCfStatusToLocal(status: string): LicenseStatus {
  const s = String(status || '').toLowerCase();
  if (s.includes('revok') || s.includes('révoq')) return 'révoquée';
  if (s.includes('suspend')) return 'suspendue';
  if (s.includes('expir')) return 'expirée';
  return 'active';
}

export async function syncCfProductsToCatalogue(
  member: MemberRecord,
  cfApps: CfApp[]
): Promise<{ created: number; updated: number }> {
  assertRole(member, 'catalogue', 'w');
  const ws = readRawWorkspace();
  let created = 0;
  let updated = 0;

  for (const app of cfApps) {
    const code = normalizeProductCode(app.productId);
    if (!code) continue;
    const pol = app.policy;
    const maxUsers = Math.min(100, Math.max(1, Number(pol?.maxUsers ?? (pol?.collaborationEnabled ? 5 : 1)) || 1));
    const maxDevices = Math.min(10, Math.max(1, Number(pol?.maxDevices ?? 3) || 3));
    const existingIdx = ws.products.findIndex((p) => p.identifiant.toUpperCase() === code);
    if (existingIdx >= 0) {
      const cur = ws.products[existingIdx];
      ws.products[existingIdx] = {
        ...cur,
        name: app.name || cur.name,
        cloudEnabled: pol ? Boolean(pol.cloudEnabled) : cur.cloudEnabled,
        workspaceEnabled: pol ? Boolean(pol.workspaceEnabled) : cur.workspaceEnabled,
        collaborationEnabled: pol ? Boolean(pol.collaborationEnabled) : cur.collaborationEnabled,
        maxUsers: pol?.maxUsers ?? cur.maxUsers,
        maxDevices: pol?.maxDevices ?? cur.maxDevices,
        status: app.status === 'inactive' ? 'inactif' : 'actif',
      };
      updated++;
    } else {
      ws.products.push({
        id: sanitizeId(uid()),
        identifiant: code,
        name: app.name || code,
        type: 'standard',
        category: 'Import Cloudflare D1',
        price: 0,
        licenseType: 'annual',
        duration: '12 mois',
        currentVersion: '',
        downloadUrl: '',
        cloudEnabled: Boolean(pol?.cloudEnabled ?? true),
        workspaceEnabled: Boolean(pol?.workspaceEnabled ?? false),
        collaborationEnabled: Boolean(pol?.collaborationEnabled ?? false),
        maxUsers,
        maxDevices,
        description: app.description || `Application synchronisée depuis Cloudflare D1 (${code}).`,
        status: app.status === 'inactive' ? 'inactif' : 'actif',
        createdDay: (app.createdAt || '').slice(0, 10) || isoDay(),
      });
      created++;
    }
  }

  if (created > 0 || updated > 0) {
    appendAuditEntry(ws, member, 'sync D1 → catalogue', 'produits', `${created} créé(s), ${updated} mis à jour`);
    persistRawWorkspace(ws);
  }
  return { created, updated };
}

export async function syncCfLicensesToLocal(
  member: MemberRecord,
  cfLicenses: CfLicense[],
  cfApps: CfApp[] = []
): Promise<{ imported: number; updated: number; createdProducts: number; createdClients: number }> {
  assertRole(member, 'licences', 'w');
  const ws = readRawWorkspace();
  let imported = 0;
  let updated = 0;
  let createdProducts = 0;
  let createdClients = 0;

  for (const cf of cfLicenses) {
    const prodCode = normalizeProductCode(cf.productId || 'APP-EXT');
    let prod = ws.products.find((p) => p.identifiant.toUpperCase() === prodCode);
    if (!prod) {
      const matchedApp = cfApps.find((a) => normalizeProductCode(a.productId) === prodCode);
      const pol = matchedApp?.policy;
      prod = {
        id: sanitizeId(uid()),
        identifiant: prodCode,
        name: matchedApp?.name || prodCode,
        type: 'standard',
        category: 'Cloudflare D1',
        price: 0,
        licenseType: cf.plan || 'annual',
        duration: '',
        currentVersion: '',
        downloadUrl: '',
        cloudEnabled: Boolean(cf.cloudEnabled ?? pol?.cloudEnabled ?? true),
        workspaceEnabled: Boolean(pol?.workspaceEnabled ?? cf.licenseMode === 'collaborative'),
        collaborationEnabled: Boolean(pol?.collaborationEnabled ?? cf.licenseMode === 'collaborative'),
        maxUsers: Math.min(100, Math.max(1, Number(pol?.maxUsers ?? (cf.licenseMode === 'collaborative' ? 5 : 1)) || 1)),
        maxDevices: Math.min(10, Math.max(1, Number(cf.maxDevices ?? pol?.maxDevices ?? 3) || 3)),
        description: matchedApp?.description || `Application détectée dans Cloudflare D1 (${prodCode}).`,
        status: 'actif',
        createdDay: isoDay(),
      };
      ws.products.push(prod);
      createdProducts++;
    }

    const custName = cleanStr(cf.customerName, 160);
    const custEmail = cleanStr(cf.customerEmail, 160).toLowerCase();
    let client = ws.clients.find(
      (c) =>
        (custEmail && c.email.toLowerCase() === custEmail) ||
        (custName && c.name.toLowerCase() === custName.toLowerCase())
    );
    if (!client) {
      const fallbackName = custName || custEmail || `Client Cloudflare (${cf.id.slice(0, 8)})`;
      client = {
        id: sanitizeId(uid()),
        number: nextLocalSequence(ws, 'CLI'),
        type: 'entreprise',
        name: fallbackName,
        contact: custName || '',
        email: cleanStr(cf.customerEmail, 160),
        phone: '',
        nif: '',
        stat: '',
        address: '',
        fromLeadId: '',
        archived: false,
        createdDay: isoDay(),
      };
      ws.clients.push(client);
      createdClients++;
    }

    const plan = mapCfPlanToLocal(cf.plan);
    const mode = mapCfModeToLocal(cf.licenseMode, plan);
    const status = mapCfStatusToLocal(cf.status);
    const expiresAt = cf.expiresAt ? String(cf.expiresAt).slice(0, 10) : '';
    const issuedAt = cf.createdAt ? String(cf.createdAt).slice(0, 10) : isoDay();
    const plainCfCode = cf.code && !isMaskedLicenseCode(cf.code) ? cf.code.trim() : '';
    const resolvedKey =
      plainCfCode || (cf.codePrefix ? `${cf.codePrefix}…` : `CF-D1-${cf.id.slice(0, 8).toUpperCase()}`);
    const devices = Array.isArray(cf.devices)
      ? cf.devices.slice(0, 10).map((d) => ({
          id: String(d.deviceId || d.id || uid()),
          label: String(d.label || d.deviceName || d.deviceId || 'Appareil'),
          activatedAt: String(d.activatedAt || d.lastSeenAt || issuedAt).slice(0, 10),
        }))
      : [];

    const existingIdx = ws.licenses.findIndex(
      (l) =>
        l.cfLicenseId === cf.id ||
        (plainCfCode && l.licenseKey.trim().toUpperCase() === plainCfCode.toUpperCase()) ||
        (cf.codePrefix && l.licenseKey.toUpperCase().startsWith(cf.codePrefix.toUpperCase()))
    );

    if (existingIdx >= 0) {
      const cur = ws.licenses[existingIdx];
      const nextLicenseKey =
        plainCfCode && (isMaskedLicenseCode(cur.licenseKey) || cur.licenseKey.trim() === '')
          ? plainCfCode
          : plainCfCode || cur.licenseKey;
      ws.licenses[existingIdx] = {
        ...cur,
        licenseKey: nextLicenseKey,
        cfLicenseId: cf.id,
        productId: prod.id,
        productCode: prod.identifiant,
        productName: prod.name,
        clientId: cur.clientId || client.id,
        type: plan,
        licenseMode: mode,
        status,
        maxDevices: Math.min(10, Math.max(1, Number(cf.maxDevices || cur.maxDevices || 1))),
        devices: devices.length > 0 ? devices : cur.devices,
        cloudEnabled: cf.cloudEnabled ?? cur.cloudEnabled,
        cloudQuotaBytes: cf.cloudMaxBytes ?? cur.cloudQuotaBytes,
        cloudRequestsDay: cf.cloudRequestsDay ?? cur.cloudRequestsDay,
        paymentReference: cf.paymentReference || cur.paymentReference,
        expiresAt,
        revokeReason: cf.revokeReason || cur.revokeReason,
        notes: cf.notes ?? cur.notes,
        workerSynced: true,
      };
      updated++;
    } else {
      const number = nextLocalSequence(ws, 'LIC');
      ws.licenses.push({
        id: sanitizeId(uid()),
        number,
        licenseKey: resolvedKey,
        cfLicenseId: cf.id,
        productId: prod.id,
        productCode: prod.identifiant,
        productName: prod.name,
        clientId: client.id,
        orderId: '',
        invoiceId: '',
        paymentReference: cleanStr(cf.paymentReference, 100),
        type: plan,
        licenseMode: mode,
        status,
        maxDevices: Math.min(10, Math.max(1, Number(cf.maxDevices) || 1)),
        devices,
        cloudEnabled: Boolean(cf.cloudEnabled ?? prod.cloudEnabled),
        cloudQuotaBytes: cf.cloudMaxBytes || DEFAULT_LICENSE_CLOUD_BYTES,
        cloudRequestsDay: cf.cloudRequestsDay || DEFAULT_LICENSE_REQUESTS_DAY,
        features: [],
        issuedAt,
        expiresAt,
        revokeReason: cleanStr(cf.revokeReason, 500),
        workerSynced: true,
        notes: cleanStr(cf.notes || `Importée depuis Cloudflare D1 (${cf.id})`, 1000),
        history: [{ at: isoDay(), stage: status, comment: `Synchronisée depuis Cloudflare D1 (${cf.id})`, by: member.name }],
      });
      imported++;
    }
  }

  if (imported > 0 || updated > 0 || createdProducts > 0 || createdClients > 0) {
    appendAuditEntry(
      ws,
      member,
      'sync D1 → local',
      'licences',
      `${imported} importée(s), ${updated} mise(s) à jour (${createdProducts} app(s), ${createdClients} client(s))`
    );
    persistRawWorkspace(ws);
  }
  return { imported, updated, createdProducts, createdClients };
}

// ---------- Opérations (Production, Livraisons, Support) ----------
export async function createOperation(
  member: MemberRecord,
  data: {
    kind: OperationKind;
    title: string;
    description?: string;
    priority: OperationPriority;
    clientId?: string;
    productId?: string;
    licenseId?: string;
    orderId?: string;
    projectId?: string;
    version?: string;
    downloadUrl?: string;
    assignee?: string;
    dueDate?: string;
  }
) {
  assertRole(member, 'operations', 'w');
  const title = requireText(data.title, 'Titre obligatoire.', 180);
  const downloadUrl = cleanStr(data.downloadUrl, 400);
  if (downloadUrl && !isValidSafeUrl(downloadUrl)) fail('URL invalide (http/https requis).');
  const ws = readRawWorkspace();
  const number = nextLocalSequence(ws, data.kind === 'production' ? 'REL' : data.kind === 'livraison' ? 'LIV' : 'TKT');
  const id = sanitizeId(uid());
  ws.operations.push({
    id,
    number,
    kind: data.kind,
    title,
    description: cleanStr(data.description, 2000),
    priority: data.priority,
    status: 'ouvert',
    clientId: cleanStr(data.clientId, 128),
    productId: cleanStr(data.productId, 128),
    licenseId: cleanStr(data.licenseId, 128),
    orderId: cleanStr(data.orderId, 128),
    projectId: cleanStr(data.projectId, 128),
    version: cleanStr(data.version, 40),
    downloadUrl,
    assignee: cleanStr(data.assignee, 120),
    dueDate: cleanStr(data.dueDate, 10),
    resolution: '',
    createdDay: isoDay(),
  });
  appendAuditEntry(ws, member, 'création', data.kind, `${number} · ${title}`);
  persistRawWorkspace(ws);
}

export async function updateOperation(
  member: MemberRecord,
  id: string,
  patch: Partial<{
    status: OperationStatus;
    priority: OperationPriority;
    assignee: string;
    resolution: string;
    version: string;
    downloadUrl: string;
    dueDate: string;
  }>
) {
  assertRole(member, 'operations', 'w');
  const ws = readRawWorkspace();
  const idx = ws.operations.findIndex((o) => o.id === id);
  if (idx < 0) fail('Opération introuvable.');
  const cur = ws.operations[idx];
  const updated = { ...cur };
  if (patch.status !== undefined) updated.status = patch.status;
  if (patch.priority !== undefined) updated.priority = patch.priority;
  if (patch.assignee !== undefined) updated.assignee = cleanStr(patch.assignee, 120);
  if (patch.resolution !== undefined) updated.resolution = cleanStr(patch.resolution, 1000);
  if (patch.version !== undefined) updated.version = cleanStr(patch.version, 40);
  if (patch.downloadUrl !== undefined) {
    const u = cleanStr(patch.downloadUrl, 400);
    if (u && !isValidSafeUrl(u)) fail('URL invalide (http/https requis).');
    updated.downloadUrl = u;
  }
  if (patch.dueDate !== undefined) updated.dueDate = cleanStr(patch.dueDate, 10);
  ws.operations[idx] = updated;
  appendAuditEntry(ws, member, 'mise à jour', 'opérations', `${cur.number} → ${updated.status}`);
  persistRawWorkspace(ws);
}

// ---------- Conception guidée ----------
export async function createBlueprint(
  member: MemberRecord,
  data: {
    appName: string;
    productCode?: string;
    status?: BlueprintStatus;
    leadId?: string;
    clientId?: string;
    productId?: string;
    projectId?: string;
    quoteId?: string;
    estimatedPrice?: number;
    specJson: string;
  }
): Promise<{ id: string; number: string }> {
  assertRole(member, 'conception', 'w');
  const appName = requireText(data.appName, 'Nom de l’application obligatoire.', 160);
  if (data.specJson.length > 24000) fail('La fiche de conception dépasse la taille maximale (24 Ko).');
  const ws = readRawWorkspace();
  const number = nextLocalSequence(ws, 'CDC');
  const id = sanitizeId(uid());
  ws.blueprints.push({
    id,
    number,
    appName,
    productCode: cleanStr(data.productCode, 60),
    status: data.status || 'brouillon',
    leadId: cleanStr(data.leadId, 128),
    clientId: cleanStr(data.clientId, 128),
    productId: cleanStr(data.productId, 128),
    projectId: cleanStr(data.projectId, 128),
    quoteId: cleanStr(data.quoteId, 128),
    estimatedPrice: Math.max(0, round2(Number(data.estimatedPrice) || 0)),
    specJson: data.specJson,
    createdDay: isoDay(),
  });
  appendAuditEntry(ws, member, 'création', 'conception', `${number} · ${appName}`);
  persistRawWorkspace(ws);
  return { id, number };
}

export async function updateBlueprint(
  member: MemberRecord,
  id: string,
  patch: Partial<{
    appName: string;
    productCode: string;
    status: BlueprintStatus;
    leadId: string;
    clientId: string;
    productId: string;
    projectId: string;
    quoteId: string;
    estimatedPrice: number;
    specJson: string;
  }>
) {
  assertRole(member, 'conception', 'w');
  const ws = readRawWorkspace();
  const idx = ws.blueprints.findIndex((b) => b.id === id);
  if (idx < 0) fail('Dossier de conception introuvable.');
  const cur = ws.blueprints[idx];
  const updated = { ...cur };
  if (patch.appName !== undefined) updated.appName = requireText(patch.appName, 'Nom obligatoire.', 160);
  if (patch.productCode !== undefined) updated.productCode = cleanStr(patch.productCode, 60);
  if (patch.status !== undefined) updated.status = patch.status;
  if (patch.leadId !== undefined) updated.leadId = cleanStr(patch.leadId, 128);
  if (patch.clientId !== undefined) updated.clientId = cleanStr(patch.clientId, 128);
  if (patch.productId !== undefined) updated.productId = cleanStr(patch.productId, 128);
  if (patch.projectId !== undefined) updated.projectId = cleanStr(patch.projectId, 128);
  if (patch.quoteId !== undefined) updated.quoteId = cleanStr(patch.quoteId, 128);
  if (patch.estimatedPrice !== undefined) updated.estimatedPrice = Math.max(0, round2(Number(patch.estimatedPrice) || 0));
  if (patch.specJson !== undefined) {
    if (patch.specJson.length > 24000) fail('La fiche de conception dépasse 24 Ko.');
    updated.specJson = patch.specJson;
  }
  ws.blueprints[idx] = updated;
  appendAuditEntry(ws, member, 'mise à jour', 'conception', updated.appName);
  persistRawWorkspace(ws);
}

export async function deleteBlueprint(member: MemberRecord, id: string, label: string) {
  assertRole(member, 'admin', 'w');
  const ws = readRawWorkspace();
  ws.blueprints = ws.blueprints.filter((b) => b.id !== id);
  appendAuditEntry(ws, member, 'suppression', 'conception', label);
  persistRawWorkspace(ws);
}

// ---------- Finance: Charges, Dettes & Trésorerie ----------
function computeExpenseStatus(amount: number, paidAmount: number): ExpenseStatus {
  if (paidAmount + EPS >= amount) return 'payée';
  if (paidAmount > EPS) return 'partielle';
  return 'à payer';
}

function computeDebtStatus(principal: number, paidAmount: number, dueDate: string): DebtStatus {
  if (paidAmount + EPS >= principal) return 'soldée';
  if (dueDate && dueDate < isoDay()) return 'en retard';
  return 'en cours';
}

function normalizeExpenseAllocation(input: {
  allocationScope?: unknown;
  productId?: unknown;
  productIds?: unknown;
}): {
  allocationScope: ExpenseAllocationScope;
  productId?: string;
  productIds?: string[];
} {
  const rawScope = String(input.allocationScope || '').trim() as ExpenseAllocationScope;
  const cleanSingle = cleanStr(input.productId, 128) || undefined;
  const cleanList = Array.isArray(input.productIds)
    ? Array.from(new Set(input.productIds.map((x) => cleanStr(x, 128)).filter(Boolean)))
    : [];

  if (rawScope === 'all') {
    return { allocationScope: 'all', productId: undefined, productIds: undefined };
  }
  if (rawScope === 'selected') {
    const list = cleanList.length ? cleanList : cleanSingle ? [cleanSingle] : [];
    if (!list.length) fail('Sélectionnez au moins une application pour cette charge multi-apps.');
    return {
      allocationScope: 'selected',
      productId: list.length === 1 ? list[0] : undefined,
      productIds: list,
    };
  }
  if (rawScope === 'none') {
    return { allocationScope: 'none', productId: undefined, productIds: undefined };
  }
  if (rawScope === 'single' || cleanSingle) {
    if (!cleanSingle) {
      return { allocationScope: 'none', productId: undefined, productIds: undefined };
    }
    return { allocationScope: 'single', productId: cleanSingle, productIds: [cleanSingle] };
  }
  return { allocationScope: 'none', productId: undefined, productIds: undefined };
}

export async function createExpense(
  member: MemberRecord,
  data: {
    title: string;
    category: string;
    supplier?: string;
    amount: unknown;
    paidAmount?: unknown;
    date?: string;
    dueDate?: string;
    paymentMethod?: string;
    allocationScope?: ExpenseAllocationScope;
    productId?: string;
    productIds?: string[];
    projectId?: string;
    notes?: string;
  }
) {
  assertRole(member, 'finance', 'w');
  const ws = readRawWorkspace();
  const title = requireText(data.title, 'Libellé de la charge obligatoire.', 180);
  const amount = round2(parseStrictNumber(data.amount, 'Montant de la charge', { gtZero: true }));
  const rawPaid =
    data.paidAmount === '' || data.paidAmount === undefined || data.paidAmount === null
      ? amount
      : round2(parseStrictNumber(data.paidAmount, 'Montant réglé', { min: 0 }));
  if (rawPaid > amount + EPS) fail('Le montant réglé ne peut pas dépasser le montant total de la charge.');
  const paidAmount = Math.min(amount, rawPaid);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(data.date || '')) ? String(data.date) : isoDay();
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(data.dueDate || '')) ? String(data.dueDate) : '';
  const alloc = normalizeExpenseAllocation({
    allocationScope: data.allocationScope,
    productId: data.productId,
    productIds: data.productIds,
  });
  const number = nextLocalSequence(ws, 'CHG');
  const id = sanitizeId(uid());

  ws.expenses.push({
    id,
    number,
    title,
    category: cleanStr(data.category, 80) || 'Autre',
    supplier: cleanStr(data.supplier, 140),
    amount,
    paidAmount,
    date,
    dueDate,
    paymentMethod: cleanStr(data.paymentMethod, 60) || 'Espèces',
    status: computeExpenseStatus(amount, paidAmount),
    allocationScope: alloc.allocationScope,
    productId: alloc.productId,
    productIds: alloc.productIds,
    projectId: cleanStr(data.projectId, 128) || undefined,
    notes: cleanStr(data.notes, 800),
    createdDay: isoDay(),
  });
  appendAuditEntry(ws, member, 'création', 'charges', `${number} · ${title}`, `${amount}`);
  persistRawWorkspace(ws);
  return id;
}

export async function updateExpense(
  member: MemberRecord,
  id: string,
  patch: Partial<{
    title: string;
    category: string;
    supplier: string;
    amount: unknown;
    paidAmount: unknown;
    date: string;
    dueDate: string;
    paymentMethod: string;
    allocationScope: ExpenseAllocationScope;
    productId: string;
    productIds: string[];
    projectId: string;
    notes: string;
  }>
) {
  assertRole(member, 'finance', 'w');
  const ws = readRawWorkspace();
  const idx = ws.expenses.findIndex((e) => e.id === id);
  if (idx < 0) fail('Charge introuvable.');
  const cur = ws.expenses[idx];

  const amount = patch.amount !== undefined ? round2(parseStrictNumber(patch.amount, 'Montant', { gtZero: true })) : cur.amount;
  const rawPaid =
    patch.paidAmount !== undefined
      ? round2(parseStrictNumber(patch.paidAmount, 'Montant réglé', { min: 0 }))
      : cur.paidAmount;
  if (rawPaid > amount + EPS) fail('Le montant réglé dépasse le montant total.');
  const paidAmount = Math.min(amount, rawPaid);

  const allocUpdated =
    patch.allocationScope !== undefined || patch.productId !== undefined || patch.productIds !== undefined
      ? normalizeExpenseAllocation({
          allocationScope: patch.allocationScope,
          productId: patch.productId,
          productIds: patch.productIds,
        })
      : {
          allocationScope: cur.allocationScope,
          productId: cur.productId,
          productIds: cur.productIds,
        };

  const next: ExpenseRecord = {
    ...cur,
    title: patch.title !== undefined ? requireText(patch.title, 'Libellé obligatoire.', 180) : cur.title,
    category: patch.category !== undefined ? cleanStr(patch.category, 80) || 'Autre' : cur.category,
    supplier: patch.supplier !== undefined ? cleanStr(patch.supplier, 140) : cur.supplier,
    amount,
    paidAmount,
    date: patch.date !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(patch.date) ? patch.date : cur.date,
    dueDate: patch.dueDate !== undefined ? cleanStr(patch.dueDate, 10) : cur.dueDate,
    paymentMethod: patch.paymentMethod !== undefined ? cleanStr(patch.paymentMethod, 60) || 'Espèces' : cur.paymentMethod,
    allocationScope: allocUpdated.allocationScope,
    productId: allocUpdated.productId,
    productIds: allocUpdated.productIds,
    projectId: patch.projectId !== undefined ? cleanStr(patch.projectId, 128) || undefined : cur.projectId,
    notes: patch.notes !== undefined ? cleanStr(patch.notes, 800) : cur.notes,
    status: computeExpenseStatus(amount, paidAmount),
  };
  ws.expenses[idx] = next;
  appendAuditEntry(ws, member, 'modification', 'charges', `${next.number} · ${next.title}`);
  persistRawWorkspace(ws);
}

export async function payExpense(member: MemberRecord, id: string, addAmountRaw: unknown, paymentMethod?: string) {
  assertRole(member, 'finance', 'w');
  const ws = readRawWorkspace();
  const idx = ws.expenses.findIndex((e) => e.id === id);
  if (idx < 0) fail('Charge introuvable.');
  const cur = ws.expenses[idx];
  const remaining = round2(Math.max(0, cur.amount - cur.paidAmount));
  if (remaining <= EPS) fail('Cette charge est déjà entièrement réglée.');
  const addAmount = round2(parseStrictNumber(addAmountRaw, 'Montant du règlement', { gtZero: true }));
  if (addAmount > remaining + EPS) fail(`Le règlement dépasse le reste à payer (${remaining}).`);
  const nextPaid = Math.min(cur.amount, round2(cur.paidAmount + addAmount));
  ws.expenses[idx] = {
    ...cur,
    paidAmount: nextPaid,
    paymentMethod: cleanStr(paymentMethod, 60) || cur.paymentMethod || 'Espèces',
    status: computeExpenseStatus(cur.amount, nextPaid),
  };
  appendAuditEntry(ws, member, 'règlement', 'charges', `${cur.number} · ${cur.title}`, `+${addAmount}`);
  persistRawWorkspace(ws);
}

export async function deleteExpense(member: MemberRecord, id: string) {
  assertRole(member, 'finance', 'w');
  const ws = readRawWorkspace();
  const target = ws.expenses.find((e) => e.id === id);
  if (!target) fail('Charge introuvable.');
  ws.expenses = ws.expenses.filter((e) => e.id !== id);
  appendAuditEntry(ws, member, 'suppression', 'charges', `${target.number} · ${target.title}`);
  persistRawWorkspace(ws);
}

export async function createDebt(
  member: MemberRecord,
  data: {
    creditor: string;
    kind: DebtKind;
    principal: unknown;
    paidAmount?: unknown;
    date?: string;
    dueDate?: string;
    paymentMethod?: string;
    notes?: string;
  }
) {
  assertRole(member, 'finance', 'w');
  const ws = readRawWorkspace();
  const creditor = requireText(data.creditor, 'Créancier / organisme obligatoire.', 160);
  const principal = round2(parseStrictNumber(data.principal, 'Montant principal', { gtZero: true }));
  const rawPaid =
    data.paidAmount === '' || data.paidAmount === undefined || data.paidAmount === null
      ? 0
      : round2(parseStrictNumber(data.paidAmount, 'Montant déjà remboursé', { min: 0 }));
  if (rawPaid > principal + EPS) fail('Le montant remboursé ne peut pas dépasser le principal.');
  const paidAmount = Math.min(principal, rawPaid);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(data.date || '')) ? String(data.date) : isoDay();
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(data.dueDate || '')) ? String(data.dueDate) : '';
  const number = nextLocalSequence(ws, 'DET');
  const id = sanitizeId(uid());

  ws.debts.push({
    id,
    number,
    creditor,
    kind: (['fournisseur', 'emprunt', 'fiscal_social', 'autre'].includes(data.kind) ? data.kind : 'fournisseur') as DebtKind,
    principal,
    paidAmount,
    date,
    dueDate,
    status: computeDebtStatus(principal, paidAmount, dueDate),
    paymentMethod: cleanStr(data.paymentMethod, 60) || 'Virement',
    notes: cleanStr(data.notes, 800),
    createdDay: isoDay(),
  });
  appendAuditEntry(ws, member, 'création', 'dettes', `${number} · ${creditor}`, `${principal}`);
  persistRawWorkspace(ws);
  return id;
}

export async function payDebt(member: MemberRecord, id: string, addAmountRaw: unknown, paymentMethod?: string) {
  assertRole(member, 'finance', 'w');
  const ws = readRawWorkspace();
  const idx = ws.debts.findIndex((d) => d.id === id);
  if (idx < 0) fail('Dette introuvable.');
  const cur = ws.debts[idx];
  const remaining = round2(Math.max(0, cur.principal - cur.paidAmount));
  if (remaining <= EPS) fail('Cette dette est déjà soldée.');
  const addAmount = round2(parseStrictNumber(addAmountRaw, 'Montant remboursé', { gtZero: true }));
  if (addAmount > remaining + EPS) fail(`Le remboursement dépasse le solde restant (${remaining}).`);
  const nextPaid = Math.min(cur.principal, round2(cur.paidAmount + addAmount));
  ws.debts[idx] = {
    ...cur,
    paidAmount: nextPaid,
    paymentMethod: cleanStr(paymentMethod, 60) || cur.paymentMethod || 'Virement',
    status: computeDebtStatus(cur.principal, nextPaid, cur.dueDate),
  };
  appendAuditEntry(ws, member, 'remboursement', 'dettes', `${cur.number} · ${cur.creditor}`, `+${addAmount}`);
  persistRawWorkspace(ws);
}

export async function deleteDebt(member: MemberRecord, id: string) {
  assertRole(member, 'finance', 'w');
  const ws = readRawWorkspace();
  const target = ws.debts.find((d) => d.id === id);
  if (!target) fail('Dette introuvable.');
  ws.debts = ws.debts.filter((d) => d.id !== id);
  appendAuditEntry(ws, member, 'suppression', 'dettes', `${target.number} · ${target.creditor}`);
  persistRawWorkspace(ws);
}

export async function createTreasuryMovement(
  member: MemberRecord,
  data: {
    kind: 'entrée' | 'sortie';
    label: string;
    category?: string;
    amount: unknown;
    date?: string;
    account?: string;
    reference?: string;
    notes?: string;
  }
) {
  assertRole(member, 'finance', 'w');
  const ws = readRawWorkspace();
  const label = requireText(data.label, 'Libellé du mouvement obligatoire.', 180);
  const amount = round2(parseStrictNumber(data.amount, 'Montant', { gtZero: true }));
  const kind = data.kind === 'sortie' ? 'sortie' : 'entrée';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(data.date || '')) ? String(data.date) : isoDay();
  const number = nextLocalSequence(ws, 'TRS');
  const id = sanitizeId(uid());

  ws.treasury.push({
    id,
    number,
    kind,
    label,
    category: cleanStr(data.category, 80) || (kind === 'entrée' ? 'Apport / Solde initial' : 'Retrait / Décaissement'),
    amount,
    date,
    account: cleanStr(data.account, 60) || 'Espèces',
    reference: cleanStr(data.reference, 100),
    notes: cleanStr(data.notes, 800),
    createdDay: isoDay(),
  });
  appendAuditEntry(ws, member, `trésorerie (${kind})`, 'trésorerie', `${number} · ${label}`, `${amount}`);
  persistRawWorkspace(ws);
  return id;
}

export async function deleteTreasuryMovement(member: MemberRecord, id: string) {
  assertRole(member, 'finance', 'w');
  const ws = readRawWorkspace();
  const target = ws.treasury.find((m) => m.id === id);
  if (!target) fail('Mouvement introuvable.');
  ws.treasury = ws.treasury.filter((m) => m.id !== id);
  appendAuditEntry(ws, member, 'suppression', 'trésorerie', `${target.number} · ${target.label}`);
  persistRawWorkspace(ws);
}

// ---------- Idempotent Demo Seed & Clean Demo Removal ----------
export async function seedDemoWorkspace(member: MemberRecord, _state: WorkspaceState) {
  assertRole(member, 'admin', 'w');
  const ws = readRawWorkspace();
  const alreadySeeded =
    ws.products.some((p) => p.identifiant === 'APP-STOCK' || p.id === 'demo-prod-stock') ||
    ws.clients.some((c) => c.id === 'demo-cli-ravo');
  if (alreadySeeded) fail('Les données de démonstration (« [Démo] ») sont déjà présentes.');

  const now = new Date();
  const ago = (n: number) => isoDay(new Date(now.getTime() - n * 86400000));
  const ahead = (n: number) => isoDay(new Date(now.getTime() + n * 86400000));

  const c1Id = sanitizeId('demo-cli-ravo');
  const c2Id = sanitizeId('demo-cli-part');
  const p1Id = sanitizeId('demo-prod-stock');
  const p2Id = sanitizeId('demo-prod-custom');
  const p3Id = sanitizeId('demo-prod-pos');
  const q1Id = sanitizeId('demo-quote-1');
  const o1Id = sanitizeId('demo-order-1');
  const i1Id = sanitizeId('demo-inv-1');
  const i2Id = sanitizeId('demo-inv-2');
  const pay1Id = sanitizeId('demo-pay-1');
  const pay2Id = sanitizeId('demo-pay-2');
  const pr1Id = sanitizeId('demo-prj-1');
  const lead1Id = sanitizeId('demo-lead-1');

  const lines1: DocumentLine[] = [
    { productId: p1Id, designation: '[Démo] Gestion de stock', qty: 1, price: 350000, discount: 0, total: 350000 },
    { productId: p3Id, designation: '[Démo] Caisse Mobile Pro', qty: 1, price: 250000, discount: 0, total: 250000 },
  ];

  if (!ws.config.name) {
    ws.config = {
      ...defaultCompanyConfig(),
      name: 'AppForge Studio Business Ultimate (démo)',
      address: 'Antananarivo, Madagascar',
    };
  }
  ws.clients.push(
    {
      id: c1Id, number: 'CLI-DEMO-01', type: 'entreprise', name: '[Démo] Société Ravo', contact: 'Contact démo',
      email: 'contact@example.com', phone: '034 00 000 01', nif: '', stat: '', address: 'Antananarivo',
      fromLeadId: '', archived: false, createdDay: ago(45),
    },
    {
      id: c2Id, number: 'CLI-DEMO-02', type: 'particulier', name: '[Démo] Client particulier', contact: 'Contact démo',
      email: '', phone: '', nif: '', stat: '', address: '', fromLeadId: '', archived: false, createdDay: ago(40),
    }
  );
  ws.products.push(
    {
      id: p1Id, identifiant: 'APP-STOCK', name: '[Démo] Gestion de stock', type: 'standard', category: 'Gestion', icon: 'boxes',
      price: 350000, licenseType: 'annual', duration: '12 mois', currentVersion: '1.2.0', downloadUrl: '',
      cloudEnabled: true, workspaceEnabled: false, collaborationEnabled: false, maxUsers: 1, maxDevices: 3,
      description: 'Application standard de démonstration (règles V3 individuelles).',
      status: 'actif', createdDay: ago(60),
    },
    {
      id: p3Id, identifiant: 'APP-CAISSE', name: '[Démo] Caisse Mobile Pro', type: 'standard', category: 'Caisse', icon: 'shopping-bag',
      price: 250000, licenseType: 'annual', duration: '12 mois', currentVersion: '2.0.0', downloadUrl: '',
      cloudEnabled: true, workspaceEnabled: true, collaborationEnabled: true, maxUsers: 5, maxDevices: 5,
      description: 'Application caisse et facturation multi-postes de démonstration.',
      status: 'actif', createdDay: ago(55),
    },
    {
      id: p2Id, identifiant: 'SUR-MESURE', name: '[Démo] Application sur mesure', type: 'sur mesure', category: 'Développement', icon: 'code',
      price: 0, licenseType: '', duration: '', currentVersion: '', downloadUrl: '',
      cloudEnabled: false, workspaceEnabled: false, collaborationEnabled: false, maxUsers: 1, maxDevices: 3,
      description: 'Prestation sur mesure.', status: 'actif', createdDay: ago(60),
    }
  );
  ws.leads.push({
    id: lead1Id, name: 'Contact démo', company: '[Démo] Boutique', email: '', phone: '', need: 'Gestion des ventes',
    source: 'Facebook', estimatedValue: 350000, stage: 'Besoin identifié', clientId: '',
    history: [{ at: ago(10), stage: 'Nouveau', comment: 'Démo' }, { at: ago(8), stage: 'Besoin identifié', comment: 'Démo' }],
    createdDay: ago(10),
  });
  ws.quotes.push({
    id: q1Id, number: 'DEV-DEMO-01', clientId: c1Id, status: 'accepté', revisions: 0, validUntil: ahead(15),
    paymentTerms: 'Acompte 30 % à la commande, solde à la livraison.', notes: 'Démo',
    depositPct: 30, globalDiscount: 0, taxRate: 0, taxAmount: 0, subtotal: 600000, discount: 0, total: 600000,
    lines: lines1, createdDay: ago(44),
  });
  ws.orders.push({
    id: o1Id, number: 'CMD-DEMO-01', quoteId: q1Id, quoteNumber: 'DEV-DEMO-01', clientId: c1Id, status: 'en production',
    depositPct: 30, globalDiscount: 0, taxRate: 0, taxAmount: 0, subtotal: 600000, discount: 0, total: 600000,
    lines: lines1, createdDay: ago(43),
  });
  ws.invoices.push(
    {
      id: i1Id, number: 'FAC-DEMO-01', orderId: o1Id, clientId: c1Id, type: 'acompte', amount: 180000,
      issuedAt: ago(43), dueDate: ago(30), status: 'émise', note: 'Acompte 30 %', linesSnapshot: lines1,
    },
    {
      id: i2Id, number: 'FAC-DEMO-02', orderId: o1Id, clientId: c1Id, type: 'solde', amount: 420000,
      issuedAt: ago(5), dueDate: ago(1), status: 'émise', note: 'Solde (échu pour démo alerte)', linesSnapshot: lines1,
    }
  );
  ws.payments.push(
    {
      id: pay1Id, number: 'PAY-DEMO-01', invoiceId: i1Id, clientId: c1Id, amount: 180000, method: 'MVola',
      reference: 'DEMO-MVOLA-001', proof: 'Capture démo', status: 'confirmé', createdDay: ago(42),
      confirmedAt: ago(42), confirmedBy: actorUid(member), rejectReason: '',
    },
    {
      id: pay2Id, number: 'PAY-DEMO-02', invoiceId: i2Id, clientId: c1Id, amount: 200000, method: 'MVola',
      reference: 'DEMO-MVOLA-002', proof: 'En attente de vérification', status: 'en attente', createdDay: isoDay(),
      confirmedAt: '', confirmedBy: '', rejectReason: '',
    }
  );
  ws.projects.push({
    id: pr1Id, number: 'PRJ-DEMO-01', name: '[Démo] Gestion de stock — Ravo', personal: false, clientId: c1Id, orderId: o1Id,
    productId: p1Id, productCode: 'APP-STOCK',
    stage: 'Conception', deadline: ahead(45), assignee: member.name, notes: 'Démo Circuit B avec acompte confirmé.',
    history: [{ at: ago(38), stage: 'Analyse', comment: 'Démo' }, { at: ago(3), stage: 'Conception', comment: 'Acompte confirmé' }],
    createdDay: ago(38),
  });

  ws.expenses = ws.expenses || [];
  ws.expenses.push(
    {
      id: sanitizeId('demo-exp-ads-stock'),
      number: 'CHG-DEMO-01',
      title: '[Démo] Campagne Meta Ads — APP-STOCK',
      category: 'Marketing & Acquisition',
      supplier: 'Meta Platforms',
      amount: 85000,
      paidAmount: 85000,
      date: ago(12),
      dueDate: '',
      paymentMethod: 'MVola',
      status: 'payée',
      allocationScope: 'single',
      productId: p1Id,
      productIds: [p1Id],
      notes: 'Publicité sponsorisée ciblant une seule application.',
      createdDay: ago(12),
    },
    {
      id: sanitizeId('demo-exp-cf-all'),
      number: 'CHG-DEMO-02',
      title: '[Démo] Hébergement Cloudflare Workers et D1',
      category: 'Infrastructure & Cloud',
      supplier: 'Cloudflare',
      amount: 60000,
      paidAmount: 60000,
      date: ago(6),
      dueDate: '',
      paymentMethod: 'Virement',
      status: 'payée',
      allocationScope: 'all',
      notes: 'Charge partagée automatiquement sur toutes les applications actives.',
      createdDay: ago(6),
    },
    {
      id: sanitizeId('demo-exp-ads-pos'),
      number: 'CHG-DEMO-03',
      title: '[Démo] Publicité Google Ads — APP-CAISSE',
      category: 'Marketing & Acquisition',
      supplier: 'Google Ads',
      amount: 45000,
      paidAmount: 15000,
      date: ago(3),
      dueDate: ahead(14),
      paymentMethod: 'MVola',
      status: 'partielle',
      allocationScope: 'single',
      productId: p3Id,
      productIds: [p3Id],
      notes: 'Campagne acquisition partiellement réglée (reste dû suivi dans Dettes).',
      createdDay: ago(3),
    }
  );

  ws.debts = ws.debts || [];
  ws.debts.push({
    id: sanitizeId('demo-debt-1'),
    number: 'DET-DEMO-01',
    creditor: '[Démo] Fournisseur matériel studio',
    kind: 'fournisseur',
    principal: 120000,
    paidAmount: 30000,
    date: ago(20),
    dueDate: ahead(25),
    status: 'en cours',
    paymentMethod: 'Virement',
    notes: 'Engagement de démonstration (effaçable en 1 clic).',
    createdDay: ago(20),
  });

  ws.treasury = ws.treasury || [];
  ws.treasury.push({
    id: sanitizeId('demo-trs-1'),
    number: 'TRS-DEMO-01',
    kind: 'entrée',
    label: '[Démo] Solde initial caisse MVola',
    category: 'Apport / Solde initial',
    amount: 450000,
    date: ago(45),
    account: 'MVola',
    reference: 'INIT-DEMO',
    notes: 'Fond de caisse de démonstration.',
    createdDay: ago(45),
  });

  appendAuditEntry(ws, member, 'démonstration', 'système', 'Données [Démo] chargées (Apps, Finance, Ventes)');
  persistRawWorkspace(ws);
}

export async function clearDemoWorkspace(member: MemberRecord): Promise<number> {
  assertRole(member, 'admin', 'w');
  const ws = readRawWorkspace();
  let removed = 0;

  const filterOut = <T>(arr: T[] | undefined): T[] => {
    if (!arr?.length) return [];
    const kept: T[] = [];
    for (const item of arr) {
      if (isDemoEntry(item as Parameters<typeof isDemoEntry>[0])) {
        removed += 1;
      } else {
        kept.push(item);
      }
    }
    return kept;
  };

  ws.clients = filterOut(ws.clients);
  ws.leads = filterOut(ws.leads);
  ws.products = filterOut(ws.products);
  ws.quotes = filterOut(ws.quotes);
  ws.orders = filterOut(ws.orders);
  ws.invoices = filterOut(ws.invoices);
  ws.credits = filterOut(ws.credits);
  ws.payments = filterOut(ws.payments);
  ws.projects = filterOut(ws.projects);
  ws.licenses = filterOut(ws.licenses);
  ws.operations = filterOut(ws.operations);
  ws.blueprints = filterOut(ws.blueprints);
  ws.expenses = filterOut(ws.expenses);
  ws.debts = filterOut(ws.debts);
  ws.treasury = filterOut(ws.treasury);

  if (ws.config?.name && ws.config.name.includes('(démo)')) {
    ws.config = { ...ws.config, name: DISPLAY_APP_NAME };
  }

  appendAuditEntry(ws, member, 'suppression démo', 'système', `${removed} élément(s) [Démo] effacé(s)`);
  persistRawWorkspace(ws);
  return removed;
}

// ---------- Migration / JSON Backup Import (Local-First Merge) ----------
function upsertById<T extends { id: string }>(arr: T[], incoming: T[]): T[] {
  const map = new Map<string, T>(arr.map((item) => [item.id, item]));
  for (const item of incoming) map.set(item.id, item);
  return Array.from(map.values());
}

export async function importBackupToWorkspace(member: MemberRecord, backup: ValidatedBackup): Promise<number> {
  assertRole(member, 'admin', 'w');
  const ws = readRawWorkspace();
  let count = 0;

  const mapPlan = (t: unknown): LicensePlan => {
    const s = String(t || '').toLowerCase();
    if (s.includes('owner')) return 'owner';
    if (s.includes('vie') || s === 'lifetime') return 'lifetime';
    if (s.includes('annu') || s === 'annual') return 'annual';
    if (s.includes('mensu') || s === 'monthly') return 'monthly';
    if (s === 'test_day') return 'test_day';
    return 'essai 7 jours';
  };
  const mapMode = (m: unknown, plan: LicensePlan): LicenseMode => {
    if (plan === 'owner') return 'owner_master';
    if (m === 'collaborative') return 'collaborative';
    return 'individual';
  };

  const importedClients: ClientRecord[] = backup.clients.map((c) => {
    count++;
    return {
      id: sanitizeId(String(c.id || uid())),
      number: cleanStr(c.number || 'CLI-IMP', 40),
      type: c.type === 'particulier' ? 'particulier' : 'entreprise',
      name: cleanStr(c.name || 'Client importé', 160),
      contact: cleanStr(c.contact, 120),
      email: cleanStr(c.email, 160),
      phone: cleanStr(c.phone, 60),
      nif: cleanStr(c.nif, 60),
      stat: cleanStr(c.stat, 60),
      address: cleanStr(c.address, 400),
      fromLeadId: cleanStr(c.fromLeadId, 128),
      archived: Boolean(c.archived),
      createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(c.createdDay || c.createdAt || ''))
        ? String(c.createdDay || c.createdAt).slice(0, 10)
        : isoDay(),
    };
  });

  const importedLeads = backup.leads.map((l) => {
    count++;
    return {
      id: sanitizeId(String(l.id || uid())),
      name: cleanStr(l.name || 'Prospect', 120),
      company: cleanStr(l.company, 160),
      email: cleanStr(l.email, 160),
      phone: cleanStr(l.phone, 60),
      need: cleanStr(l.need, 1000),
      source: cleanStr(l.source, 80),
      estimatedValue: round2(Number(l.estimatedValue) || 0),
      stage: LEAD_STAGES.includes(l.stage as LeadStage) ? (l.stage as LeadStage) : 'Nouveau',
      clientId: cleanStr(l.clientId, 128),
      history: Array.isArray(l.history) ? l.history.slice(-50) : [],
      createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(l.createdDay || l.createdAt || ''))
        ? String(l.createdDay || l.createdAt).slice(0, 10)
        : isoDay(),
    };
  });

  const importedProducts: ProductRecord[] = backup.products.map((p) => {
    count++;
    const id = sanitizeId(String(p.id || uid()));
    return {
      id,
      identifiant: normalizeProductCode(String(p.identifiant || id)) || 'APP-IMP',
      name: cleanStr(p.name || 'Produit', 160),
      type: PRODUCT_TYPES.includes(p.type as ProductType) ? (p.type as ProductType) : 'standard',
      category: cleanStr(p.category, 80),
      icon: cleanStr((p as { icon?: string }).icon, 40) || undefined,
      price: Math.max(0, round2(Number(p.price) || 0)),
      licenseType: cleanStr(p.licenseType, 40),
      duration: cleanStr(p.duration, 60),
      currentVersion: cleanStr(p.currentVersion, 40),
      downloadUrl: isValidSafeUrl(String(p.downloadUrl || '')) ? cleanStr(p.downloadUrl, 400) : '',
      cloudEnabled: Boolean(p.cloudEnabled),
      workspaceEnabled: Boolean(p.workspaceEnabled),
      collaborationEnabled: Boolean(p.collaborationEnabled),
      maxUsers: Math.min(100, Math.max(1, Number(p.maxUsers) || 1)),
      maxDevices: Math.min(10, Math.max(1, Number(p.maxDevices) || 10)),
      description: cleanStr(p.description, 1500),
      status: p.status === 'inactif' ? 'inactif' : 'actif',
      createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(p.createdDay || p.createdAt || ''))
        ? String(p.createdDay || p.createdAt).slice(0, 10)
        : isoDay(),
    };
  });

  const importedQuotes = backup.quotes.map((q) => {
    count++;
    const lines =
      Array.isArray(q.lines) && q.lines.length
        ? (q.lines as DocumentLine[]).slice(0, 50)
        : [{ productId: null, designation: 'Ligne importée', qty: 1, price: Number(q.total) || 0, discount: 0, total: Number(q.total) || 0 }];
    return {
      id: sanitizeId(String(q.id || uid())),
      number: cleanStr(q.number || 'DEV-IMP', 40),
      clientId: sanitizeId(String(q.clientId || 'unknown')),
      status: (['brouillon', 'envoyé', 'accepté', 'refusé'].includes(String(q.status)) ? String(q.status) : 'brouillon') as QuoteStatus,
      revisions: Math.max(0, Number(q.revisions) || 0),
      validUntil: cleanStr(q.validUntil, 10),
      paymentTerms: cleanStr(q.paymentTerms, 600),
      notes: cleanStr(q.notes, 1000),
      depositPct: Math.min(100, Math.max(0, Number(q.depositPct) || 0)),
      globalDiscount: Math.min(100, Math.max(0, Number(q.globalDiscount) || 0)),
      taxRate: Math.min(100, Math.max(0, Number(q.taxRate) || 0)),
      taxAmount: Math.max(0, round2(Number(q.taxAmount) || 0)),
      subtotal: Math.max(0, round2(Number(q.subtotal) || Number(q.total) || 0)),
      discount: Math.max(0, round2(Number(q.discount) || 0)),
      total: Math.max(0, round2(Number(q.total) || 0)),
      lines,
      blueprintId: cleanStr((q as { blueprintId?: string }).blueprintId, 128),
      includeBlueprintAnnex: Boolean((q as { includeBlueprintAnnex?: boolean }).includeBlueprintAnnex),
      createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(q.createdDay || q.createdAt || ''))
        ? String(q.createdDay || q.createdAt).slice(0, 10)
        : isoDay(),
    };
  });

  const importedOrders = backup.orders.map((o) => {
    count++;
    const lines =
      Array.isArray(o.lines) && o.lines.length
        ? (o.lines as DocumentLine[]).slice(0, 50)
        : [{ productId: null, designation: 'Ligne importée', qty: 1, price: Number(o.total) || 0, discount: 0, total: Number(o.total) || 0 }];
    return {
      id: sanitizeId(String(o.id || uid())),
      number: cleanStr(o.number || 'CMD-IMP', 40),
      quoteId: sanitizeId(String(o.quoteId || 'unknown')),
      quoteNumber: cleanStr(o.quoteNumber || 'DEV-IMP', 40),
      clientId: sanitizeId(String(o.clientId || 'unknown')),
      status: (['confirmée', 'en production', 'livrée'].includes(String(o.status)) ? String(o.status) : 'confirmée') as OrderStatus,
      depositPct: Math.min(100, Math.max(0, Number(o.depositPct) || 0)),
      globalDiscount: Math.min(100, Math.max(0, Number(o.globalDiscount) || 0)),
      taxRate: Math.min(100, Math.max(0, Number(o.taxRate) || 0)),
      taxAmount: Math.max(0, round2(Number(o.taxAmount) || 0)),
      subtotal: Math.max(0, round2(Number(o.subtotal) || Number(o.total) || 0)),
      discount: Math.max(0, round2(Number(o.discount) || 0)),
      total: Math.max(0, round2(Number(o.total) || 0)),
      lines,
      createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(o.createdDay || o.createdAt || ''))
        ? String(o.createdDay || o.createdAt).slice(0, 10)
        : isoDay(),
    };
  });

  const importedInvoices = backup.invoices.map((inv) => {
    count++;
    return {
      id: sanitizeId(String(inv.id || uid())),
      number: cleanStr(inv.number || 'FAC-IMP', 40),
      orderId: sanitizeId(String(inv.orderId || 'unknown')),
      clientId: sanitizeId(String(inv.clientId || 'unknown')),
      type: (['acompte', 'intermédiaire', 'solde', 'standard'].includes(String(inv.type)) ? String(inv.type) : 'standard') as InvoiceType,
      amount: round2(Number(inv.amount)),
      issuedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(inv.issuedAt || '')) ? String(inv.issuedAt).slice(0, 10) : isoDay(),
      dueDate: cleanStr(inv.dueDate, 10),
      status: 'émise' as const,
      note: cleanStr(inv.note, 500),
      linesSnapshot: Array.isArray(inv.linesSnapshot) ? (inv.linesSnapshot as DocumentLine[]).slice(0, 50) : [],
    };
  });

  const importedCredits = backup.credits.map((cr) => {
    count++;
    return {
      id: sanitizeId(String(cr.id || uid())),
      number: cleanStr(cr.number || 'AV-IMP', 40),
      invoiceId: sanitizeId(String(cr.invoiceId || 'unknown')),
      clientId: cleanStr(cr.clientId, 128),
      amount: Math.max(0.01, round2(Number(cr.amount) || 0.01)),
      reason: cleanStr(cr.reason || 'Importé', 600),
      issuedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(cr.issuedAt || '')) ? String(cr.issuedAt).slice(0, 10) : isoDay(),
    };
  });

  const importedPayments = backup.payments.map((p) => {
    count++;
    return {
      id: sanitizeId(String(p.id || uid())),
      number: cleanStr(p.number || 'PAY-IMP', 40),
      invoiceId: sanitizeId(String(p.invoiceId || 'unknown')),
      clientId: cleanStr(p.clientId, 128),
      amount: round2(Number(p.amount)),
      method: cleanStr(p.method || 'Espèces', 60),
      reference: cleanStr(p.reference, 120),
      proof: cleanStr(p.proof, 500),
      status: 'en attente' as const,
      createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(p.createdDay || p.createdAt || ''))
        ? String(p.createdDay || p.createdAt).slice(0, 10)
        : isoDay(),
      confirmedAt: '',
      confirmedBy: '',
      rejectReason: '',
    };
  });

  const importedProjects = backup.projects.map((pr) => {
    count++;
    return {
      id: sanitizeId(String(pr.id || uid())),
      number: cleanStr(pr.number || 'PRJ-IMP', 40),
      name: cleanStr(pr.name || 'Projet', 160),
      personal: Boolean(pr.personal),
      clientId: cleanStr(pr.clientId, 128),
      orderId: cleanStr(pr.orderId, 128),
      productId: cleanStr((pr as { productId?: string }).productId, 128),
      productCode: cleanStr((pr as { productCode?: string }).productCode, 60),
      stage: PROJECT_STAGES.includes(pr.stage as ProjectStage) ? (pr.stage as ProjectStage) : 'Analyse',
      deadline: cleanStr(pr.deadline, 10),
      assignee: cleanStr(pr.assignee, 120),
      notes: cleanStr(pr.notes, 2000),
      history: Array.isArray(pr.history) ? pr.history.slice(-80) : [],
      createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(pr.createdDay || pr.createdAt || ''))
        ? String(pr.createdDay || pr.createdAt).slice(0, 10)
        : isoDay(),
    };
  });

  const importedLicenses: LicenseRecord[] = backup.licenses.map((l) => {
    count++;
    const id = sanitizeId(String(l.id || uid()));
    const plan = mapPlan(l.type);
    const mode = mapMode(l.licenseMode, plan);
    return {
      id,
      number: cleanStr(l.number || 'LIC-IMP', 40),
      licenseKey: cleanStr(l.licenseKey || `IMP-${id.slice(0, 12)}`, 80),
      cfLicenseId: cleanStr(l.cfLicenseId, 128),
      productId: sanitizeId(String(l.productId || 'unknown')),
      productCode: cleanStr(l.productCode, 60),
      productName: cleanStr(l.productName || l.product || 'Application', 160),
      clientId: sanitizeId(String(l.clientId || 'unknown')),
      orderId: cleanStr(l.orderId, 128),
      invoiceId: cleanStr(l.invoiceId, 128),
      paymentReference: cleanStr(l.paymentReference, 100),
      type: plan,
      licenseMode: mode,
      status: (['active', 'suspendue', 'révoquée', 'expirée'].includes(String(l.status)) ? String(l.status) : 'active') as LicenseStatus,
      maxDevices: Math.min(10, Math.max(1, Number(l.maxDevices) || 1)),
      devices: Array.isArray(l.devices) ? l.devices.slice(0, 10) : [],
      cloudEnabled: Boolean(l.cloudEnabled),
      cloudQuotaBytes: Math.min(1073741824, Math.max(1024, Number(l.cloudQuotaBytes) || DEFAULT_LICENSE_CLOUD_BYTES)),
      cloudRequestsDay: Math.min(100000, Math.max(1, Number(l.cloudRequestsDay) || DEFAULT_LICENSE_REQUESTS_DAY)),
      features: Array.isArray(l.features) ? l.features.slice(0, 20) : [],
      issuedAt: /^\d{4}-\d{2}-\d{2}$/.test(String(l.issuedAt || '')) ? String(l.issuedAt).slice(0, 10) : isoDay(),
      expiresAt: cleanStr(l.expiresAt, 10),
      revokeReason: cleanStr(l.revokeReason, 500),
      workerSynced: Boolean(l.workerSynced),
      notes: cleanStr(l.notes, 1000),
      history: Array.isArray(l.history) ? l.history.slice(-50) : [],
    };
  });

  const importedBlueprints: BlueprintRecord[] = (backup.blueprints || []).map((bp) => {
    count++;
    const bpStatus: BlueprintStatus = ['brouillon', 'validé client', 'devis créé', 'en projet'].includes(String(bp.status))
      ? (String(bp.status) as BlueprintStatus)
      : 'brouillon';
    return {
      id: sanitizeId(String(bp.id || uid())),
      number: cleanStr(bp.number || 'CDC-IMP', 40),
      appName: cleanStr(bp.appName || 'Application', 160),
      productCode: cleanStr(bp.productCode, 60),
      status: bpStatus,
      leadId: cleanStr(bp.leadId, 128),
      clientId: cleanStr(bp.clientId, 128),
      productId: cleanStr(bp.productId, 128),
      projectId: cleanStr(bp.projectId, 128),
      quoteId: cleanStr(bp.quoteId, 128),
      estimatedPrice: Math.max(0, round2(Number(bp.estimatedPrice) || 0)),
      specJson: typeof bp.specJson === 'string' && bp.specJson.length <= 24000 ? bp.specJson : '{}',
      createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(bp.createdDay || '')) ? String(bp.createdDay).slice(0, 10) : isoDay(),
    };
  });

  const importedExpenses: ExpenseRecord[] = (backup.expenses || []).map((e) => {
    count++;
    const amt = Math.max(0, round2(Number(e.amount) || 0));
    const paid = Math.min(amt, Math.max(0, round2(Number(e.paidAmount ?? amt) || 0)));
    const pid = cleanStr(e.productId, 128) || undefined;
    const rawIds = Array.isArray((e as { productIds?: unknown }).productIds)
      ? Array.from(new Set(((e as { productIds?: unknown[] }).productIds || []).map((x) => cleanStr(x, 128)).filter(Boolean)))
      : undefined;
    const rawScope = String((e as { allocationScope?: unknown }).allocationScope || '');
    const allocationScope: ExpenseAllocationScope =
      rawScope === 'all' || rawScope === 'selected' || rawScope === 'single' || rawScope === 'none'
        ? (rawScope as ExpenseAllocationScope)
        : pid
          ? 'single'
          : 'none';
    return {
      id: sanitizeId(String(e.id || uid())),
      number: cleanStr(e.number || 'CHG-IMP', 40),
      title: cleanStr(e.title || 'Charge importée', 180),
      category: cleanStr(e.category || 'Autre', 80),
      supplier: cleanStr(e.supplier, 140),
      amount: amt,
      paidAmount: paid,
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || '')) ? String(e.date).slice(0, 10) : isoDay(),
      dueDate: cleanStr(e.dueDate, 10),
      paymentMethod: cleanStr(e.paymentMethod || 'Espèces', 60),
      status: computeExpenseStatus(amt, paid),
      allocationScope,
      productId: allocationScope === 'single' ? pid : undefined,
      productIds: allocationScope === 'selected' ? rawIds : allocationScope === 'single' && pid ? [pid] : undefined,
      projectId: cleanStr(e.projectId, 128) || undefined,
      notes: cleanStr(e.notes, 800),
      createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(e.createdDay || '')) ? String(e.createdDay).slice(0, 10) : isoDay(),
    };
  });

  const importedDebts: DebtRecord[] = (backup.debts || []).map((d) => {
    count++;
    const principal = Math.max(0, round2(Number(d.principal) || 0));
    const paid = Math.min(principal, Math.max(0, round2(Number(d.paidAmount) || 0)));
    const dueDate = cleanStr(d.dueDate, 10);
    return {
      id: sanitizeId(String(d.id || uid())),
      number: cleanStr(d.number || 'DET-IMP', 40),
      creditor: cleanStr(d.creditor || 'Créancier', 160),
      kind: (['fournisseur', 'emprunt', 'fiscal_social', 'autre'].includes(String(d.kind)) ? String(d.kind) : 'fournisseur') as DebtKind,
      principal,
      paidAmount: paid,
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(d.date || '')) ? String(d.date).slice(0, 10) : isoDay(),
      dueDate,
      status: computeDebtStatus(principal, paid, dueDate),
      paymentMethod: cleanStr(d.paymentMethod || 'Virement', 60),
      notes: cleanStr(d.notes, 800),
      createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(d.createdDay || '')) ? String(d.createdDay).slice(0, 10) : isoDay(),
    };
  });

  const importedTreasury: TreasuryMovement[] = (backup.treasury || []).map((m) => {
    count++;
    return {
      id: sanitizeId(String(m.id || uid())),
      number: cleanStr(m.number || 'TRS-IMP', 40),
      kind: m.kind === 'sortie' ? 'sortie' : 'entrée',
      label: cleanStr(m.label || 'Mouvement', 180),
      category: cleanStr(m.category || 'Autre', 80),
      amount: Math.max(0, round2(Number(m.amount) || 0)),
      date: /^\d{4}-\d{2}-\d{2}$/.test(String(m.date || '')) ? String(m.date).slice(0, 10) : isoDay(),
      account: cleanStr(m.account || 'Espèces', 60),
      reference: cleanStr(m.reference, 100),
      notes: cleanStr(m.notes, 800),
      createdDay: /^\d{4}-\d{2}-\d{2}$/.test(String(m.createdDay || '')) ? String(m.createdDay).slice(0, 10) : isoDay(),
    };
  });

  ws.config = { ...defaultCompanyConfig(), ...backup.company };
  ws.clients = upsertById(ws.clients, importedClients);
  ws.leads = upsertById(ws.leads, importedLeads);
  ws.products = upsertById(ws.products, importedProducts);
  ws.quotes = upsertById(ws.quotes, importedQuotes);
  ws.orders = upsertById(ws.orders, importedOrders);
  ws.invoices = upsertById(ws.invoices, importedInvoices);
  ws.credits = upsertById(ws.credits, importedCredits);
  ws.payments = upsertById(ws.payments, importedPayments);
  ws.projects = upsertById(ws.projects, importedProjects);
  ws.licenses = upsertById(ws.licenses, importedLicenses);
  ws.blueprints = upsertById(ws.blueprints, importedBlueprints);
  ws.expenses = upsertById(ws.expenses || [], importedExpenses);
  ws.debts = upsertById(ws.debts || [], importedDebts);
  ws.treasury = upsertById(ws.treasury || [], importedTreasury);
  for (const [k, v] of Object.entries(backup.counters)) {
    const safeKey = sanitizeId(k);
    ws.counters[safeKey] = Math.max(Number(ws.counters[safeKey]) || 0, Number(v) || 0);
  }

  appendAuditEntry(
    ws,
    member,
    'import sauvegarde',
    'migration',
    `Import schéma v${backup.schemaVersion} (${count} enregistrements)`,
    'Les paiements importés démarrent en attente pour revalidation manuelle.'
  );
  persistRawWorkspace(ws);
  return count;
}

export const importBackupToFirestore = importBackupToWorkspace;

// ---------- User Appearance Preferences (Local-first, optional Firebase sync when AI Google signed in) ----------
export async function loadUserAppearance(_memberUid: string): Promise<UserAppearancePref | null> {
  const local = loadLocalAppearance();
  const fbUid = auth.currentUser?.uid;
  if (!fbUid) return local;
  try {
    const snap = await getDoc(doc(db, 'members', sanitizeId(fbUid), 'preferences', 'appearance'));
    if (!snap.exists()) return local;
    return sanitizeAppearancePref(snap.data());
  } catch {
    return local;
  }
}

export async function saveUserAppearance(_memberUid: string, pref: UserAppearancePref): Promise<void> {
  const clean = sanitizeAppearancePref(pref);
  saveLocalAppearance(clean);
  const fbUid = auth.currentUser?.uid;
  if (!fbUid) return;
  try {
    const safeUid = sanitizeId(fbUid);
    await setDoc(doc(db, 'members', safeUid, 'preferences', 'appearance'), {
      themeMode: clean.themeMode,
      accentPalette: clean.accentPalette,
      fontPreset: clean.fontPreset,
      fontScale: clean.fontScale,
      updatedAt: serverTimestamp(),
      updatedBy: safeUid,
    });
  } catch {
    // Non-blocking: local appearance is already saved
  }
}

// ---------- AI Assistant Conversation History (Firebase strictly scoped to signed-in AI account, local cache fallback) ----------
function timestampToIso(v: unknown): string {
  if (v instanceof Timestamp) return v.toDate().toISOString();
  if (v && typeof v === 'object' && typeof (v as { toDate?: () => Date }).toDate === 'function') {
    return (v as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof v === 'string' && v ? v : new Date().toISOString();
}

function readLocalAiConversations(): AiConversationRecord[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_AI_CONV_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AiConversationRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalAiConversations(items: AiConversationRecord[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_AI_CONV_KEY, JSON.stringify(items.slice(0, 30)));
  } catch {
    // ignore
  }
}

export async function listAiConversations(memberUid: string): Promise<AiConversationRecord[]> {
  const fbUid = auth.currentUser?.uid || (memberUid && memberUid !== 'local-admin' ? memberUid : '');
  if (!fbUid || !auth.currentUser) {
    return readLocalAiConversations().sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
  }
  const safeUid = sanitizeId(fbUid);
  const path = `members/${safeUid}/ai_conversations`;
  try {
    const q = query(
      collection(db, 'members', safeUid, 'ai_conversations'),
      where('createdBy', '==', safeUid),
      limit(30)
    );
    const snap = await getDocs(q);
    const items: AiConversationRecord[] = snap.docs.map((d) => {
      const data = d.data();
      const rawMsgs = Array.isArray(data.messages) ? data.messages : [];
      const messages: AiChatMessage[] = rawMsgs
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
        .map((m) => ({
          role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
          content: cleanStr(m.content, 4000),
          at: typeof m.at === 'string' ? m.at : undefined,
        }))
        .filter((m) => m.content.length > 0);
      return {
        id: d.id,
        title: cleanStr(data.title || 'Discussion IA', 160),
        preview: cleanStr(data.preview || '', 300),
        messageCount: Number(data.messageCount) || messages.length,
        messages,
        updatedAtIso: timestampToIso(data.updatedAt || data.createdAt),
      };
    });
    const sorted = items.sort((a, b) => b.updatedAtIso.localeCompare(a.updatedAtIso));
    writeLocalAiConversations(sorted);
    return sorted;
  } catch (err) {
    const cached = readLocalAiConversations();
    if (cached.length > 0) return cached;
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveAiConversation(
  memberUid: string,
  payload: { id?: string; title: string; messages: AiChatMessage[] }
): Promise<AiConversationRecord> {
  const convId = payload.id ? sanitizeId(payload.id) : sanitizeId(`conv_${uid()}`);
  const boundedMsgs = payload.messages
    .slice(-80)
    .map((m) => ({
      role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
      content: cleanStr(m.content, 3800),
      at: m.at || new Date().toISOString(),
    }))
    .filter((m) => m.content.length > 0);

  const firstUser = boundedMsgs.find((m) => m.role === 'user')?.content || 'Nouvelle discussion';
  const lastMsg = boundedMsgs[boundedMsgs.length - 1]?.content || firstUser;
  const title = cleanStr(payload.title || firstUser, 140) || 'Discussion IA';
  const preview = cleanStr(lastMsg.replace(/\s+/g, ' '), 240);
  const record: AiConversationRecord = {
    id: convId,
    title,
    preview,
    messageCount: boundedMsgs.length,
    messages: boundedMsgs,
    updatedAtIso: new Date().toISOString(),
  };

  // Always cache locally
  writeLocalAiConversations([record, ...readLocalAiConversations().filter((c) => c.id !== convId)]);

  const fbUid = auth.currentUser?.uid || (memberUid && memberUid !== 'local-admin' ? memberUid : '');
  if (!fbUid || !auth.currentUser) return record;

  const safeUid = sanitizeId(fbUid);
  const ref = doc(db, 'members', safeUid, 'ai_conversations', convId);
  const path = `members/${safeUid}/ai_conversations/${convId}`;

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        title,
        preview,
        messageCount: boundedMsgs.length,
        messages: boundedMsgs,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        title,
        preview,
        messageCount: boundedMsgs.length,
        messages: boundedMsgs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        createdBy: safeUid,
      });
    }
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteAiConversation(memberUid: string, convId: string): Promise<void> {
  const safeConv = sanitizeId(convId);
  writeLocalAiConversations(readLocalAiConversations().filter((c) => c.id !== safeConv));
  const fbUid = auth.currentUser?.uid || (memberUid && memberUid !== 'local-admin' ? memberUid : '');
  if (!fbUid || !auth.currentUser) return;
  const safeUid = sanitizeId(fbUid);
  const path = `members/${safeUid}/ai_conversations/${safeConv}`;
  try {
    await deleteDoc(doc(db, 'members', safeUid, 'ai_conversations', safeConv));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
