import assert from 'node:assert/strict';
import {
  agingReceivables,
  APP_VERSION,
  auditV3Compliance,
  buildCsv,
  checkProjectStageGuard,
  computeFinanceSummary,
  computeKpis,
  computeLicenseExpiry,
  computeLines,
  countDemoRecords,
  dateFr,
  defaultCompanyConfig,
  DELIVERY_STEPS,
  DomainError,
  financeMonthlySeries,
  inactiveClients,
  isValidPin4,
  orderSummary,
  parseStrictNumber,
  resolveExpenseAppTargets,
  trialDurationLabel,
  validateBackupPayload,
  validateLicenseEmission,
  validateProductPolicy,
  withAppVersionFilename,
} from '../src/domain/domain';
import {
  BLUEPRINT_SECTOR_PRESETS,
  buildBlueprintPrompt,
  computeCompleteness,
  defaultBlueprintSpec,
  estimateBlueprintPrice,
  normalizeBlueprintPolicy,
} from '../src/domain/blueprint';
import {
  buildAntiSuppressionMergedBackup,
  buildWorkspaceBackupJson,
  compareLocalVsRemoteSnapshot,
  pullLatestCloudBackupFromWorker,
  pushCloudBackupToWorker,
} from '../src/lib/backup';
import {
  buildCreateCfLicensePayloads,
  CloudflareError,
  isMaskedLicenseCode,
  normalizeCfApp,
  normalizeCfLicense,
  normalizeCfTrial,
  resolveVisibleCfCode,
} from '../src/lib/cloudflare';
import type { WorkspaceState } from '../src/types';

function makeEmptyState(): WorkspaceState {
  return {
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
    expenses: [],
    debts: [],
    treasury: [],
    audit: [],
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('computeLines calcule sous-total, remise globale et TVA', () => {
  const res = computeLines(
    [{ designation: 'App Stock', qty: 2, price: 100000, discount: 10 }],
    5,
    20
  );
  assert.equal(res.subtotal, 180000);
  assert.equal(res.discount, 9000);
  assert.equal(res.taxAmount, 34200);
  assert.equal(res.total, 205200);
});

test('parseStrictNumber rejette NaN et chaînes non numériques', () => {
  assert.throws(() => parseStrictNumber('abc', 'Prix'), DomainError);
  assert.throws(() => parseStrictNumber('', 'Prix'), DomainError);
  assert.equal(parseStrictNumber('12,5', 'Qté'), 12.5);
});

test('orderSummary et checkProjectStageGuard déduisent les avoirs pour Solde reçu', () => {
  const st = makeEmptyState();
  st.orders.push({
    id: 'o1', number: 'CMD-1', quoteId: 'q1', quoteNumber: 'DEV-1', clientId: 'c1',
    status: 'en production', depositPct: 30, globalDiscount: 0, taxRate: 0, taxAmount: 0,
    subtotal: 1000, discount: 0, total: 1000, lines: [], createdDay: '2026-01-01',
  });
  st.invoices.push({
    id: 'i1', number: 'FAC-1', orderId: 'o1', clientId: 'c1', type: 'standard',
    amount: 1000, issuedAt: '2026-01-01', dueDate: '2026-02-01', status: 'émise',
  });
  st.credits.push({
    id: 'cr1', number: 'AV-1', invoiceId: 'i1', amount: 200, reason: 'Remise', issuedAt: '2026-01-02',
  });
  st.payments.push({
    id: 'p1', number: 'PAY-1', invoiceId: 'i1', amount: 200, method: 'MVola',
    reference: 'MV1', proof: '', status: 'confirmé', createdDay: '2026-01-03', confirmedAt: '2026-01-03',
  });

  // 200 paid < 30% of netTotal 800 (240 required)
  const partialErr = checkProjectStageGuard(st, { personal: false, orderId: 'o1' }, 'Acompte reçu');
  assert.ok(partialErr && partialErr.includes('Acompte partiel'));

  st.payments.push({
    id: 'p2', number: 'PAY-2', invoiceId: 'i1', amount: 600, method: 'Virement',
    reference: 'VIR1', proof: '', status: 'confirmé', createdDay: '2026-01-04', confirmedAt: '2026-01-04',
  });
  const s = orderSummary(st, 'o1');
  assert.equal(s.netTotal, 800);
  assert.equal(s.unpaidTotal, 0);
  assert.equal(checkProjectStageGuard(st, { personal: false, orderId: 'o1' }, 'Solde reçu'), null);
});

test('validateProductPolicy applique les règles V3 Cloud & collaboration', () => {
  assert.ok(validateProductPolicy({ cloudEnabled: false, workspaceEnabled: true, collaborationEnabled: true, maxUsers: 5, maxDevices: 3 }));
  assert.ok(validateProductPolicy({ cloudEnabled: true, workspaceEnabled: false, collaborationEnabled: true, maxUsers: 5, maxDevices: 3 }));
  assert.ok(validateProductPolicy({ cloudEnabled: true, workspaceEnabled: true, collaborationEnabled: true, maxUsers: 1, maxDevices: 3 }));
  assert.ok(validateProductPolicy({ cloudEnabled: true, workspaceEnabled: true, collaborationEnabled: false, maxUsers: 1, maxDevices: 11 }));
  assert.equal(validateProductPolicy({ cloudEnabled: true, workspaceEnabled: true, collaborationEnabled: true, maxUsers: 5, maxDevices: 10 }), null);
});

test('validateLicenseEmission vérifie paiement confirmé, collaboration et owner_master', () => {
  const prod = {
    identifiant: 'APP-PRO',
    cloudEnabled: true,
    workspaceEnabled: false,
    collaborationEnabled: false,
    maxUsers: 1,
    maxDevices: 3,
    status: 'actif' as const,
  };
  assert.ok(validateLicenseEmission({ product: prod, plan: 'annual', licenseMode: 'individual', maxDevices: 2, paymentReference: '' }));
  assert.ok(validateLicenseEmission({ product: prod, plan: 'annual', licenseMode: 'collaborative', maxDevices: 2, paymentReference: 'MV-1' }));
  assert.equal(validateLicenseEmission({ product: prod, plan: 'annual', licenseMode: 'owner_master', maxDevices: 1, paymentReference: '' }), null);
  assert.equal(validateLicenseEmission({ product: prod, plan: 'annual', licenseMode: 'individual', maxDevices: 3, paymentReference: 'MV-1' }), null);
  assert.equal(validateLicenseEmission({ product: prod, plan: 'annual', licenseMode: 'individual', maxDevices: 2, paymentReference: '', freeDirect: true }), null);
  assert.equal(validateLicenseEmission({ product: prod, plan: 'test_day', licenseMode: 'individual', maxDevices: 1, paymentReference: '' }), null);
  assert.equal(validateLicenseEmission({ product: prod, plan: 'owner', licenseMode: 'owner_master', maxDevices: 1 }), null);
  assert.equal(
    validateLicenseEmission({
      product: { ...prod, status: 'inactif', maxDevices: 2 },
      plan: 'owner',
      licenseMode: 'owner_master',
      maxDevices: 10,
      paymentReference: '',
    }),
    null
  );
});

test('computeLicenseExpiry utilise 7 jours (168 h) pour essai 7 jours', () => {
  assert.equal(computeLicenseExpiry('essai 7 jours', '2026-06-01'), '2026-06-08');
  assert.equal(computeLicenseExpiry('test_day', '2026-06-01'), '2026-06-02');
  assert.equal(computeLicenseExpiry('monthly', '2026-06-01'), '2026-07-01');
  assert.equal(computeLicenseExpiry('lifetime', '2026-06-01'), '');
});

test('validateBackupPayload migre schema 1 (asu_v1) et rejette les factures négatives', () => {
  const valid = validateBackupPayload(JSON.stringify({
    schema: 1,
    company: { name: 'Studio' },
    clients: [{ id: 'c1', name: 'A' }],
    leads: [], products: [], quotes: [], orders: [],
    invoices: [{ id: 'i1', amount: 100 }],
    credits: [], payments: [], projects: [], licenses: [],
    users: [{ id: 'u1' }],
  }));
  assert.equal(valid.schemaVersion, 1);
  assert.equal(valid.warnings.length, 2);

  assert.throws(() => validateBackupPayload(JSON.stringify({
    schema: 2,
    clients: [], leads: [], products: [], quotes: [], orders: [],
    invoices: [{ id: 'i1', amount: -10 }],
    credits: [], payments: [], projects: [], licenses: [],
  })), DomainError);
});

test('computeKpis sépare projets clients et personnels en retard + devis expirés', () => {
  const st = makeEmptyState();
  st.projects.push(
    { id: 'p1', number: 'PRJ-1', name: 'Client', personal: false, stage: 'Analyse', deadline: '2026-01-01', notes: '', history: [], createdDay: '2025-12-01' },
    { id: 'p2', number: 'PRJ-2', name: 'Perso', personal: true, stage: 'Analyse', deadline: '2026-01-01', notes: '', history: [], createdDay: '2025-12-01' }
  );
  st.quotes.push({
    id: 'q1', number: 'DEV-1', clientId: 'c1', status: 'envoyé', revisions: 0,
    validUntil: '2026-01-05', paymentTerms: '', notes: '', depositPct: 30, globalDiscount: 0,
    taxRate: 0, taxAmount: 0, subtotal: 100, discount: 0, total: 100, lines: [], createdDay: '2025-12-20',
  });
  const k = computeKpis(st, new Date('2026-02-01T10:00:00Z'));
  assert.equal(k.projetsRetard, 1);
  assert.equal(k.latePersonalProjects.length, 1);
  assert.equal(k.devisExpires, 1);
});

test('agingReceivables ventile correctement les créances', () => {
  const st = makeEmptyState();
  st.invoices.push(
    { id: 'i1', number: 'F1', orderId: 'o1', clientId: 'c1', type: 'standard', amount: 100, issuedAt: '2026-01-01', dueDate: '2026-02-10', status: 'émise' },
    { id: 'i2', number: 'F2', orderId: 'o1', clientId: 'c1', type: 'standard', amount: 200, issuedAt: '2026-01-01', dueDate: '2026-01-20', status: 'émise' },
    { id: 'i3', number: 'F3', orderId: 'o1', clientId: 'c1', type: 'standard', amount: 300, issuedAt: '2025-11-01', dueDate: '2025-12-20', status: 'émise' },
    { id: 'i4', number: 'F4', orderId: 'o1', clientId: 'c1', type: 'standard', amount: 400, issuedAt: '2025-10-01', dueDate: '2025-11-01', status: 'émise' }
  );
  const buckets = agingReceivables(st, new Date('2026-02-01T10:00:00Z'));
  assert.deepEqual(buckets, { current: 100, d1_30: 200, d31_60: 300, d60p: 400 });
});

test('buildCsv neutralise les injections de formules', () => {
  const csv = buildCsv(['Col'], [['=SUM(A1:A2)'], ['+cmd'], ['normal']]);
  assert.ok(csv.includes('"\'=SUM(A1:A2)"'));
  assert.ok(csv.includes('"\'+cmd"'));
  assert.ok(csv.includes('"normal"'));
});

test('trialDurationLabel lit les horodatages serveur Worker', () => {
  assert.equal(trialDurationLabel({ startedAt: '2026-12-01T00:00:00Z', expiresAt: '2026-12-08T00:00:00Z' }), 'Essai 7 jours');
  assert.equal(trialDurationLabel({ startedAt: '2026-12-01T00:00:00Z', expiresAt: '2026-12-04T00:00:00Z' }), 'Essai 72 h');
  assert.equal(trialDurationLabel({}), 'Essai 7 jours');
});

test('DELIVERY_STEPS et inactiveClients sont cohérents', () => {
  assert.equal(DELIVERY_STEPS.length, 8);
  assert.equal(DELIVERY_STEPS[0], 'Préparation');
  assert.equal(DELIVERY_STEPS[7], 'Archivage');

  const st = makeEmptyState();
  st.clients.push(
    { id: 'c1', number: 'C1', type: 'entreprise', name: 'Ancien', contact: '', email: '', phone: '', nif: '', stat: '', address: '', createdDay: '2025-01-01' },
    { id: 'c2', number: 'C2', type: 'entreprise', name: 'Récent', contact: '', email: '', phone: '', nif: '', stat: '', address: '', createdDay: '2026-12-01' }
  );
  const idle = inactiveClients(st, new Date('2026-12-23T00:00:00Z'), 180);
  assert.equal(idle.length, 1);
  assert.equal(idle[0].client.id, 'c1');
});

test('blueprint: chiffrage, complétude, politique V3 collaborative et prompts IA', () => {
  const spec = defaultBlueprintSpec({
    appName: 'PharmaGest',
    productCode: 'PHARMA-GEST',
    objective: 'Suivre le stock, la caisse et les licences.',
    audience: 'Pharmaciens et direction',
    businessRules: 'Bloquer toute vente sans stock.',
    acceptanceCriteria: 'Créer vente et facture sans erreur.',
    licenseMode: 'collaborative',
    cloudEnabled: false,
    maxUsers: 1,
    maxDevices: 15,
  });
  const pol = normalizeBlueprintPolicy(spec);
  assert.equal(pol.cloudEnabled, true);
  assert.equal(pol.workspaceEnabled, true);
  assert.equal(pol.collaborationEnabled, true);
  assert.equal(pol.maxUsers, 2);
  assert.equal(pol.maxDevices, 10);

  const comp = computeCompleteness(spec);
  assert.equal(comp.score, 100);
  assert.equal(comp.missing.length, 0);
  assert.ok(estimateBlueprintPrice(spec) > 1000000);

  const aiPrompt = buildBlueprintPrompt(spec, 'ai_build', { companyName: 'AppForge' });
  const clientSpec = buildBlueprintPrompt(spec, 'client_spec', { companyName: 'AppForge' });
  assert.equal(spec.includeV31MandatoryGate, true);
  assert.equal(spec.includeAndroidCiStack, true);
  assert.equal(spec.includeUserGuide, true);
  assert.equal(spec.aiClientKeyMode, 'proxy_plus_client_key');
  assert.ok(aiPrompt.includes('PharmaGest'));
  assert.ok(aiPrompt.includes('PHARMA-GEST'));
  assert.ok(aiPrompt.includes('Workspace V3'));
  assert.ok(aiPrompt.includes('https://aistudio.google.com/apikey'));
  assert.ok(aiPrompt.includes('appforge-license-api.lalainaadclick.workers.dev'));
  assert.ok(aiPrompt.includes('Download/backup'));
  assert.ok(aiPrompt.includes('suppressUnsupportedCompileSdk=36'));
  assert.ok(aiPrompt.includes('^0.28.0'));
  assert.ok(aiPrompt.includes('nommage versionné'));
  assert.ok(aiPrompt.includes('Guide utilisateur'));
  assert.ok(clientSpec.includes('# Cahier des charges fonctionnel — PharmaGest'));
  assert.ok(clientSpec.includes('Guide utilisateur'));
});

test('BLUEPRINT_SECTOR_PRESETS et sauvegarde blueprints sont cohérents', () => {
  assert.ok(BLUEPRINT_SECTOR_PRESETS.length >= 6);
  for (const preset of BLUEPRINT_SECTOR_PRESETS) {
    const spec = defaultBlueprintSpec(preset.overrides);
    const pol = normalizeBlueprintPolicy(spec);
    assert.ok(spec.appName.length >= 3);
    assert.ok(pol.maxDevices >= 1 && pol.maxDevices <= 10);
    if (spec.licenseMode === 'collaborative') {
      assert.equal(pol.cloudEnabled, true);
      assert.ok(pol.maxUsers >= 2);
    }
    assert.ok(estimateBlueprintPrice(spec) > 0);
  }

  const backup = validateBackupPayload(JSON.stringify({
    schema: 2,
    clients: [], leads: [], products: [], quotes: [], orders: [],
    invoices: [], credits: [], payments: [], projects: [], licenses: [],
    blueprints: [{ id: 'bp1', number: 'CDC-2026-0001', appName: 'Test App', specJson: '{}' }],
  }));
  assert.equal(backup.blueprints.length, 1);
});

test('isValidPin4, règle bidirectionnelle owner_master et auditV3Compliance', () => {
  assert.equal(isValidPin4('1234'), true);
  assert.equal(isValidPin4('0009'), true);
  assert.equal(isValidPin4('123'), false);
  assert.equal(isValidPin4('12345'), false);
  assert.equal(isValidPin4('12ab'), false);

  const prod = {
    identifiant: 'APPFORGE-STUDIO',
    cloudEnabled: true,
    workspaceEnabled: true,
    collaborationEnabled: true,
    maxUsers: 5,
    maxDevices: 5,
    status: 'actif' as const,
  };
  assert.ok(validateLicenseEmission({ product: prod, plan: 'owner', licenseMode: 'individual', maxDevices: 1 }));
  assert.equal(validateLicenseEmission({ product: prod, plan: 'owner', licenseMode: 'owner_master', maxDevices: 2 }), null);

  const st = makeEmptyState();
  st.products.push({
    id: 'pr1',
    identifiant: 'CPV-PRO',
    name: 'CPV Pro',
    type: 'standard',
    category: 'Caisse',
    price: 500000,
    licenseType: 'annual',
    duration: '365',
    currentVersion: '3.0.0',
    downloadUrl: '',
    cloudEnabled: true,
    workspaceEnabled: false,
    collaborationEnabled: false,
    maxUsers: 1,
    maxDevices: 3,
    description: '',
    status: 'actif',
    createdDay: '2026-01-01',
  });
  st.payments.push({
    id: 'pay1',
    number: 'PAY-1',
    invoiceId: 'inv1',
    amount: 500000,
    method: 'MVola',
    reference: 'MVOLA-PENDING',
    proof: '',
    status: 'en attente',
    createdDay: '2026-01-02',
  });
  st.licenses.push({
    id: 'lic1',
    number: 'LIC-1',
    licenseKey: 'CF-SYNC-LIC-1',
    productId: 'pr1',
    productCode: 'CPV-PRO',
    productName: 'CPV Pro',
    clientId: 'c1',
    paymentReference: 'MVOLA-PENDING',
    type: 'annual',
    licenseMode: 'collaborative',
    status: 'active',
    maxDevices: 4,
    devices: [],
    cloudEnabled: true,
    cloudQuotaBytes: 100 * 1024 * 1024,
    cloudRequestsDay: 10000,
    features: [],
    issuedAt: '2026-01-02',
    expiresAt: '2027-01-02',
    workerSynced: true,
    notes: '',
    history: [],
  });

  const checks = auditV3Compliance(st);
  assert.equal(checks.find((c) => c.id === 'v3-product-policy')?.ok, true);
  assert.equal(checks.find((c) => c.id === 'v3-confirmed-payments')?.ok, false);
  assert.equal(checks.find((c) => c.id === 'v3-collab-mode')?.ok, false);
  assert.equal(checks.find((c) => c.id === 'v3-device-caps')?.ok, false);
  assert.equal(checks.find((c) => c.id === 'v3-cloud-quotas')?.ok, true);
});

test('APP_VERSION est configuré en v1.0.0 et inclus dans les noms de fichiers', () => {
  assert.equal(APP_VERSION, 'v1.0.0');
  assert.equal(withAppVersionFilename('appforge-clients.csv'), 'appforge-clients-v1.0.0.csv');
  assert.equal(withAppVersionFilename('appforge-backup-v1.0.0-2026-12-29.json'), 'appforge-backup-v1.0.0-2026-12-29.json');
  const snap = buildWorkspaceBackupJson(makeEmptyState());
  assert.ok(snap.filename.includes(APP_VERSION));
});

test('normalizeCfApp et normalizeCfLicense gèrent snake_case et licences externes D1', () => {
  const app = normalizeCfApp({
    product_id: 'ext-crm',
    app_name: 'CRM Externe',
    status: 'active',
    cloud_enabled: 1,
    workspace_enabled: 1,
    collaboration_enabled: 1,
    max_users: 8,
    max_devices: 5,
  });
  assert.equal(app.productId, 'EXT-CRM');
  assert.equal(app.name, 'CRM Externe');
  assert.equal(app.policy?.cloudEnabled, true);
  assert.equal(app.policy?.collaborationEnabled, true);
  assert.equal(app.policy?.maxUsers, 8);

  const lic = normalizeCfLicense({
    license_id: 'lic-ext-99',
    product_id: 'ext-crm',
    code_prefix: 'EXT-9A2F',
    customer_name: 'Client Externe SARL',
    customer_email: 'client@ext.mg',
    customer_phone: '+261340011223',
    license_type: 'annual',
    license_mode: 'collaborative',
    max_devices: '4',
    activations_count: 2,
    payment_reference: 'MV-2026-99',
    cloud_enabled: true,
    cloud_max_bytes: 52428800,
    cloud_requests_day: 5000,
    revoke_reason: '',
    notes: 'Créée depuis une autre app',
    devices: [
      { device_id: 'dev-1', device_name: 'Pixel 8', platform: 'android', activated_at: '2026-12-01' },
    ],
  });
  assert.equal(lic.id, 'lic-ext-99');
  assert.equal(lic.productId, 'EXT-CRM');
  assert.equal(lic.codePrefix, 'EXT-9A2F');
  assert.equal(lic.customerName, 'Client Externe SARL');
  assert.equal(lic.customerPhone, '+261340011223');
  assert.equal(lic.licenseMode, 'collaborative');
  assert.equal(lic.maxDevices, 4);
  assert.equal(lic.activations, 2);
  assert.equal(lic.cloudEnabled, true);
  assert.equal(lic.cloudMaxBytes, 52428800);
  assert.equal(lic.devices?.length, 1);
  assert.equal(lic.devices?.[0].deviceName, 'Pixel 8');
});

test('compareLocalVsRemoteSnapshot et buildAntiSuppressionMergedBackup préservent toutes les données', () => {
  const local = makeEmptyState();
  local.clients.push({
    id: 'c-local',
    number: 'CLI-1',
    type: 'entreprise',
    name: 'Client Local',
    contact: '',
    email: '',
    phone: '',
    nif: '',
    stat: '',
    address: '',
    createdDay: '2026-12-01',
  });
  local.counters = { 'CLI-2026': 3 };

  const remote = {
    exportedAt: '2026-12-10T10:00:00Z',
    counters: { 'CLI-2026': 1, 'LIC-2026': 7 },
    clients: [
      { id: 'c-local', number: 'CLI-1', name: 'Client Local Ancien' },
      { id: 'c-remote-only', number: 'CLI-2', name: 'Client Cloud Manquant' },
    ],
    licenses: [{ id: 'lic-remote-only', number: 'LIC-1', productId: 'p1', clientId: 'c-remote-only' }],
  };

  const diff = compareLocalVsRemoteSnapshot(local, remote, 'Cloudflare Worker');
  assert.equal(diff.totalLocal, 1);
  assert.equal(diff.totalRemote, 3);
  assert.equal(diff.missingLocallyCount, 2);
  assert.equal(diff.deletionRisk, true);

  const mergedJson = buildAntiSuppressionMergedBackup(local, remote);
  const parsed = JSON.parse(mergedJson) as Record<string, unknown>;
  const mergedClients = parsed.clients as Array<{ id: string; name: string }>;
  const mergedLicenses = parsed.licenses as Array<{ id: string }>;
  const mergedCounters = parsed.counters as Record<string, number>;

  assert.equal(mergedClients.length, 2);
  assert.equal(mergedClients.find((c) => c.id === 'c-local')?.name, 'Client Local');
  assert.equal(mergedLicenses.length, 1);
  assert.equal(mergedCounters['CLI-2026'], 3);
  assert.equal(mergedCounters['LIC-2026'], 7);
});

test('OWNER MASTER autorise création sans produit catalogue ni paiement', () => {
  assert.equal(
    validateLicenseEmission({
      product: undefined,
      plan: 'owner',
      licenseMode: 'owner_master',
      maxDevices: 10,
      paymentReference: '',
    }),
    null
  );
  assert.ok(
    validateLicenseEmission({
      product: undefined,
      plan: 'owner',
      licenseMode: 'individual',
      maxDevices: 1,
    })
  );
});

test('normalizeCfTrial, dateFr et trialDurationLabel gèrent epoch Unix, SQLite datetime et imbrication', () => {
  // 1. SQLite datetime UTC without T/Z, missing expiresAt -> derives +168h
  const tSql = normalizeCfTrial({
    id: 'tr-1',
    product_id: 'app-stock',
    started_at: '2026-12-01 08:30:00',
    status: 'active',
    trial_count: 3,
  });
  assert.equal(tSql.productId, 'APP-STOCK');
  assert.ok(tSql.startedAt?.startsWith('2026-12-01T08:30:00'));
  assert.ok(tSql.expiresAt?.startsWith('2026-12-08T08:30:00'));
  assert.equal(tSql.trialCount, 3);
  assert.equal(trialDurationLabel(tSql), 'Essai 7 jours');
  assert.equal(dateFr('2026-12-01 08:30:00'), '01/12/2026');

  // 2. Unix epoch seconds + nested trial object + 72h window
  const startSec = Math.floor(Date.UTC(2026, 11, 10, 0, 0, 0) / 1000);
  const expSec = startSec + 72 * 3600;
  const tEpoch = normalizeCfTrial({
    product_id: 'appforge-studio',
    trial: {
      installation_id: 'inst-xyz',
      activated_at: startSec,
      trial_expires_at: expSec,
      status: 'active',
    },
  });
  assert.equal(tEpoch.productId, 'APPFORGE-STUDIO');
  assert.equal(tEpoch.installationHash, 'inst-xyz');
  assert.equal(trialDurationLabel(tEpoch), 'Essai 72 h');

  // 3. Only expires_at provided -> derives startedAt -168h
  const tExpOnly = normalizeCfTrial({
    app_id: 'demo-app',
    expires_at: '2026-12-20T00:00:00Z',
    status: 'expired',
  });
  assert.equal(tExpOnly.productId, 'DEMO-APP');
  assert.equal(tExpOnly.startedAt, '2026-12-13T00:00:00.000Z');
});

test('computeFinanceSummary, financeMonthlySeries et validateBackupPayload (rétrocompatibilité)', () => {
  const st = makeEmptyState();
  st.invoices.push({
    id: 'inv1', number: 'FAC-1', orderId: 'o1', clientId: 'c1', type: 'standard',
    amount: 1000000, issuedAt: '2026-12-05', dueDate: '2026-12-25', status: 'émise',
  });
  st.payments.push({
    id: 'pay1', number: 'PAY-1', invoiceId: 'inv1', amount: 700000, method: 'MVola',
    reference: 'MV-1', proof: '', status: 'confirmé', createdDay: '2026-12-06', confirmedAt: '2026-12-06',
  });
  st.expenses.push(
    {
      id: 'exp1', number: 'CHG-1', title: 'Serveur Cloudflare & domaine', category: 'Hébergement & Cloud',
      supplier: 'Cloudflare', amount: 250000, paidAmount: 250000, date: '2026-12-02', dueDate: '',
      paymentMethod: 'Virement', status: 'payée', notes: '', createdDay: '2026-12-02',
    },
    {
      id: 'exp2', number: 'CHG-2', title: 'Publicité Facebook', category: 'Marketing & Publicité',
      supplier: 'Meta', amount: 150000, paidAmount: 50000, date: '2026-12-10', dueDate: '2026-12-30',
      paymentMethod: 'MVola', status: 'partielle', notes: '', createdDay: '2026-12-10',
    }
  );
  st.debts.push({
    id: 'd1', number: 'DET-1', creditor: 'Associé Fondateur', kind: 'emprunt',
    principal: 400000, paidAmount: 100000, date: '2026-12-01', dueDate: '2027-03-01',
    status: 'en cours', paymentMethod: 'Espèces', notes: '', createdDay: '2026-12-01',
  });
  st.treasury.push({
    id: 'tr1', number: 'TRS-1', kind: 'entrée', label: 'Apport fonds de roulement',
    category: 'Apport', amount: 500000, date: '2026-12-01', account: 'Espèces',
    reference: 'CAP-1', notes: '', createdDay: '2026-12-01',
  });

  const summary = computeFinanceSummary(st);
  assert.equal(summary.caFactureNet, 1000000);
  assert.equal(summary.chargesTotales, 400000);
  assert.equal(summary.resultatExploitation, 600000);
  assert.equal(summary.margeNettePct, 60);
  assert.equal(summary.chargesPayees, 300000);
  assert.equal(summary.chargesAPayer, 100000);
  assert.equal(summary.dettesFinancieres, 300000);
  assert.equal(summary.dettesTotales, 400000);
  assert.equal(summary.creancesClients, 300000);
  // Treasury: 700000 (client) + 500000 (apport) - 300000 (expenses) - 100000 (debt repaid) = 800000
  assert.equal(summary.tresorerieTotale, 800000);
  // Situation nette = 800000 + 300000 - 400000 = 700000
  assert.equal(summary.situationNetteCourante, 700000);
  assert.equal(summary.comptesTresorerie.find((a) => a.account === 'MVola')?.balance, 650000);
  assert.equal(summary.comptesTresorerie.find((a) => a.account === 'Espèces')?.balance, 400000);
  assert.equal(summary.comptesTresorerie.find((a) => a.account === 'Virement')?.balance, -250000);

  const series = financeMonthlySeries(st, 3, new Date('2026-12-20T10:00:00Z'));
  assert.equal(series.length, 3);
  assert.equal(series[2].ca, 1000000);
  assert.equal(series[2].charges, 400000);
  assert.equal(series[2].resultat, 600000);

  // Backward-compatible schema 2 backup without finance arrays -> initializes empty arrays cleanly
  const legacyBackup = validateBackupPayload(JSON.stringify({
    schema: 2,
    clients: [], leads: [], products: [], quotes: [], orders: [],
    invoices: [], credits: [], payments: [], projects: [], licenses: [],
  }));
  assert.deepEqual(legacyBackup.expenses, []);
  assert.deepEqual(legacyBackup.debts, []);
  assert.deepEqual(legacyBackup.treasury, []);

  // Invalid negative expense should be rejected
  assert.throws(() => validateBackupPayload(JSON.stringify({
    schema: 2,
    clients: [], leads: [], products: [], quotes: [], orders: [],
    invoices: [], credits: [], payments: [], projects: [], licenses: [],
    expenses: [{ id: 'e1', amount: -500 }],
  })), DomainError);
});

async function runStoreTests() {
  const mem = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return mem.size;
    },
    clear() {
      mem.clear();
    },
    getItem(k: string) {
      return mem.has(k) ? mem.get(k)! : null;
    },
    key(i: number) {
      return Array.from(mem.keys())[i] ?? null;
    },
    removeItem(k: string) {
      mem.delete(k);
    },
    setItem(k: string, v: string) {
      mem.set(k, String(v));
    },
  };

  const store = await import('../src/lib/store');
  const admin = store.resolveActiveLocalMember();
  await store.resetLocalWorkspaceData(admin);

  // 1. Client & prospect sans numéro de téléphone
  await store.createLead(admin, {
    name: 'Jean',
    company: 'Prospect Sans Tél',
    email: '',
    phone: '',
    source: 'Direct',
    need: 'App interne',
    estimatedValue: 0,
  });
  assert.equal((await store.loadWorkspace(admin)).leads.length, 1);

  const clientId = await store.createClient(admin, {
    type: 'entreprise',
    name: 'Client Sans Tél',
    contact: 'Marie',
    email: '',
    phone: '',
    nif: '',
    stat: '',
    address: '',
  });
  assert.ok(clientId);

  // 2. Parcours direct Projet interne -> Application AppForge
  const ws0 = await store.loadWorkspace(admin);
  const projectId = await store.createProject(admin, ws0, {
    name: 'App Logistique Interne',
    personal: true,
    notes: 'Créée sans devis ni commande',
  });
  const reg = await store.registerProjectAsProduct(admin, projectId, {
    identifiant: 'LOGI-INT',
    name: 'App Logistique Interne',
    category: 'Produit Studio',
    price: 0,
    cloudEnabled: true,
    workspaceEnabled: true,
    collaborationEnabled: true,
    maxUsers: 5,
    maxDevices: 4,
  });
  assert.equal(reg.productCode, 'LOGI-INT');
  assert.equal(reg.created, true);

  const wsAfterReg = await store.loadWorkspace(admin);
  const linkedProj = wsAfterReg.projects.find((p) => p.id === projectId);
  assert.equal(linkedProj?.productId, reg.productId);
  assert.equal(linkedProj?.productCode, 'LOGI-INT');
  assert.ok(linkedProj?.history.some((h) => h.comment.includes('LOGI-INT')));

  // 3. OWNER MASTER sans produit ni client ni référence paiement
  const ownerLic = await store.createLicenseRecord(admin, wsAfterReg, {
    type: 'owner',
    licenseMode: 'owner_master',
    maxDevices: 10,
    paymentReference: '',
  });
  assert.ok(ownerLic.licenseKey);

  // Révoquer puis supprimer définitivement avec trace d'audit
  await store.updateLicenseRecord(
    admin,
    wsAfterReg,
    ownerLic.id,
    { status: 'révoquée', revokeReason: 'Test nettoyage base' },
    'Révocation test'
  );
  await store.deleteLicenseRecord(admin, ownerLic.id);
  const wsAfterDelLic = await store.loadWorkspace(admin);
  assert.equal(wsAfterDelLic.licenses.length, 0);
  const delAudit = wsAfterDelLic.audit.find(
    (a) => a.entity === 'licences' && a.action === 'suppression définitive'
  );
  assert.ok(delAudit);
  assert.ok(delAudit.label.includes('révoquée'));
  assert.ok(delAudit.label.includes('Test nettoyage base'));

  // 4. Suppression directe devis / commande / facture avec nettoyage des liens
  const qId = await store.createQuote(admin, wsAfterDelLic, {
    clientId,
    lines: [{ productId: reg.productId, designation: 'App Logistique Interne', qty: 1, price: 500000, discount: 0 }],
  });
  await store.setQuoteStatus(admin, wsAfterDelLic, qId, 'envoyé');
  await store.setQuoteStatus(admin, wsAfterDelLic, qId, 'accepté');
  await store.createOrderFromQuote(admin, wsAfterDelLic, qId);
  const wsWithOrder = await store.loadWorkspace(admin);
  const orderId = wsWithOrder.orders[0].id;
  await store.createInvoice(admin, wsWithOrder, {
    orderId,
    type: 'acompte',
    amount: 200000,
  });
  const wsWithInv = await store.loadWorkspace(admin);
  const invId = wsWithInv.invoices[0].id;
  await store.createPayment(admin, wsWithInv, {
    invoiceId: invId,
    amount: 200000,
    method: 'Virement',
    reference: 'VIR-99',
  });

  await store.deleteInvoice(admin, invId);
  const wsAfterInvDel = await store.loadWorkspace(admin);
  assert.equal(wsAfterInvDel.invoices.length, 0);
  assert.equal(wsAfterInvDel.payments.length, 0);

  await store.deleteOrder(admin, orderId);
  await store.deleteQuote(admin, qId);
  const wsFinal = await store.loadWorkspace(admin);
  assert.equal(wsFinal.orders.length, 0);
  assert.equal(wsFinal.quotes.length, 0);
  assert.equal(computeKpis(wsFinal).ca, 0);

  // 5. Finance CRUD : Charges liées à une application, Dettes & Trésorerie
  const expId = await store.createExpense(admin, {
    title: 'Serveur Production',
    category: 'Hébergement & Cloud',
    supplier: 'Cloudflare',
    amount: 120000,
    paidAmount: 20000,
    paymentMethod: 'MVola',
    productId: reg.productId,
  });
  await store.payExpense(admin, expId, 100000, 'MVola');
  const adExpId = await store.createExpense(admin, {
    title: 'Campagne Meta Ads',
    category: 'Marketing & Acquisition',
    supplier: 'Meta Platforms',
    amount: 80000,
    paidAmount: 80000,
    paymentMethod: 'MVola',
  });
  await store.updateExpense(admin, adExpId, { productId: reg.productId });

  const debtId = await store.createDebt(admin, {
    creditor: 'Fournisseur Matériel',
    kind: 'fournisseur',
    principal: 300000,
    paidAmount: 50000,
    paymentMethod: 'Espèces',
  });
  await store.payDebt(admin, debtId, 50000, 'Espèces');
  const trId = await store.createTreasuryMovement(admin, {
    kind: 'entrée',
    label: 'Fond de caisse initial',
    amount: 500000,
    account: 'Espèces',
  });

  const wsFin = await store.loadWorkspace(admin);
  assert.equal(wsFin.expenses.length, 2);
  assert.equal(wsFin.expenses[0].status, 'payée');
  assert.equal(wsFin.expenses.find((e) => e.id === adExpId)?.productId, reg.productId);
  assert.equal(wsFin.debts.length, 1);
  assert.equal(wsFin.debts[0].paidAmount, 100000);
  assert.equal(wsFin.treasury.length, 1);
  const finKpi = computeFinanceSummary(wsFin);
  assert.equal(finKpi.chargesTotales, 200000);
  assert.equal(finKpi.dettesFinancieres, 200000);
  assert.equal(finKpi.tresorerieTotale, 200000); // 500000 - 120000 - 80000 - 100000
  const appRow = finKpi.chargesParApplication.find((r) => r.productId === reg.productId);
  assert.ok(appRow);
  assert.equal(appRow.productCode, 'LOGI-INT');
  assert.equal(appRow.charges, 200000);
  assert.equal(appRow.expenseCount, 2);
  assert.equal(appRow.margeNette, -200000);

  const backupChecked = validateBackupPayload(
    JSON.stringify({
      ...makeEmptyState(),
      schema: 2,
      expenses: wsFin.expenses,
    })
  );
  assert.equal(backupChecked.expenses.length, 2);
  assert.equal(backupChecked.expenses[0].productId, reg.productId);

  await store.deleteTreasuryMovement(admin, trId);
  await store.deleteDebt(admin, debtId);
  await store.deleteExpense(admin, expId);
  await store.deleteExpense(admin, adExpId);
  const wsFinClean = await store.loadWorkspace(admin);
  assert.equal(wsFinClean.expenses.length, 0);
  assert.equal(wsFinClean.debts.length, 0);
  assert.equal(wsFinClean.treasury.length, 0);

  // 6. Affectation multi-apps (Pub 1 App + Cloudflare Toutes apps + Multi-apps) & exemples [Démo] effaçables
  const appBId = await store.createProduct(admin, wsFinClean, {
    identifiant: 'APP-USER-B',
    name: 'Mon App Perso B',
    type: 'standard',
    category: 'Finance',
    price: 300000,
    cloudEnabled: true,
    workspaceEnabled: true,
    collaborationEnabled: false,
    maxUsers: 1,
    maxDevices: 3,
    status: 'actif',
  });
  const wsWithTwoApps = await store.loadWorkspace(admin);
  const prodIds = wsWithTwoApps.products.map((p) => p.id);
  assert.equal(prodIds.length, 2);

  const directAdId = await store.createExpense(admin, {
    title: 'Pub Google App B',
    category: 'Marketing & Acquisition',
    amount: 50000,
    paidAmount: 50000,
    allocationScope: 'single',
    productId: appBId,
  });
  const cfAllId = await store.createExpense(admin, {
    title: 'Cloudflare Workers & D1 global',
    category: 'Infrastructure & Cloud',
    amount: 100000,
    paidAmount: 100000,
    allocationScope: 'all',
  });
  const selectedId = await store.createExpense(admin, {
    title: 'Pack API SMS partagé',
    category: 'Outils SaaS & Licences',
    amount: 40000,
    paidAmount: 40000,
    allocationScope: 'selected',
    productIds: [reg.productId, appBId],
  });

  const wsMulti = await store.loadWorkspace(admin);
  const cfRec = wsMulti.expenses.find((e) => e.id === cfAllId)!;
  const cfResolved = resolveExpenseAppTargets(cfRec, wsMulti.products);
  assert.equal(cfResolved.scope, 'all');
  assert.equal(cfResolved.productIds.length, 2);

  const multiSummary = computeFinanceSummary(wsMulti);
  assert.equal(multiSummary.chargesTotales, 190000);
  assert.equal(multiSummary.sharedAllAppsCharges, 100000);
  assert.equal(multiSummary.sharedAllAppsCount, 1);

  const rowA = multiSummary.chargesParApplication.find((r) => r.productId === reg.productId)!;
  const rowB = multiSummary.chargesParApplication.find((r) => r.productId === appBId)!;
  assert.equal(rowA.chargesDirectes, 0);
  assert.equal(rowA.chargesPartagees, 70000); // 50k (Cloudflare/2) + 20k (SMS/2)
  assert.equal(rowA.charges, 70000);
  assert.equal(rowB.chargesDirectes, 50000); // Pub Google dédiée
  assert.equal(rowB.chargesPartagees, 70000);
  assert.equal(rowB.charges, 120000);

  // Backup round-trip preserves allocationScope and productIds
  const multiBackup = validateBackupPayload(
    JSON.stringify({
      ...makeEmptyState(),
      schema: 2,
      expenses: wsMulti.expenses,
    })
  );
  assert.equal(multiBackup.expenses.find((e) => e.id === cfAllId)?.allocationScope, 'all');
  assert.deepEqual(multiBackup.expenses.find((e) => e.id === selectedId)?.productIds, [reg.productId, appBId]);

  // Seed [Démo] alongside user data, then clear ONLY [Démo] records
  await store.seedDemoWorkspace(admin, wsMulti);
  const wsWithDemo = await store.loadWorkspace(admin);
  const demoCount = countDemoRecords(wsWithDemo);
  assert.ok(demoCount >= 8, `Attendu >= 8 éléments [Démo], reçu ${demoCount}`);
  assert.ok(
    wsWithDemo.expenses.some((e) => e.id === 'demo-exp-cf-all' && e.number === 'CHG-DEMO-02' && e.allocationScope === 'all')
  );

  await store.clearDemoWorkspace(admin);
  const wsAfterClearDemo = await store.loadWorkspace(admin);
  assert.equal(countDemoRecords(wsAfterClearDemo), 0);
  // User-created non-demo products and expenses MUST survive!
  assert.ok(wsAfterClearDemo.products.some((p) => p.id === reg.productId));
  assert.ok(wsAfterClearDemo.products.some((p) => p.id === appBId));
  assert.ok(wsAfterClearDemo.expenses.some((e) => e.id === directAdId));
  assert.ok(wsAfterClearDemo.expenses.some((e) => e.id === cfAllId));
  assert.ok(wsAfterClearDemo.expenses.some((e) => e.id === selectedId));

  // 7. Attribution OWNER MASTER + résolution / synchronisation des codes D1 complets
  const ownerPayloads = buildCreateCfLicensePayloads({
    productId: 'appforge-studio',
    customerName: '',
    plan: 'owner',
    licenseMode: 'owner_master',
    maxDevices: 10,
    paymentReference: '',
    freeDirect: true,
  });
  assert.equal(ownerPayloads.primary.productId, 'APPFORGE-STUDIO');
  assert.equal(ownerPayloads.primary.plan, 'owner');
  assert.equal(ownerPayloads.primary.licenseType, 'owner');
  assert.equal(ownerPayloads.primary.licenseMode, 'owner_master');
  assert.equal(ownerPayloads.primary.ownerMaster, true);
  assert.equal(ownerPayloads.primary.paymentConfirmed, true);
  assert.equal(ownerPayloads.primary.paymentReference, 'OWNER-LIBRE');
  assert.ok(ownerPayloads.fallback);
  assert.equal(ownerPayloads.fallback!.plan, 'lifetime');
  assert.equal(ownerPayloads.fallback!.licenseType, 'lifetime');
  assert.equal(ownerPayloads.fallback!.licenseMode, 'owner_master');
  assert.equal(ownerPayloads.fallback!.ownerMaster, true);

  const cfPlain = normalizeCfLicense({
    id: 'lic-plain-1',
    product_id: 'CPV_PRO',
    license_code: 'AF-CPV-9988-7766',
    code_prefix: 'AF-CPV-9988',
    owner_master: true,
    plan: 'lifetime',
  });
  assert.equal(cfPlain.code, 'AF-CPV-9988-7766');
  assert.equal(cfPlain.licenseMode, 'owner_master');

  const cfHashedOnly = normalizeCfLicense({
    id: '550e8400-e29b-41d4-a716-446655440000',
    product_id: 'APPFORGE-STUDIO',
    code_prefix: 'AF-OWN-1122',
    code: 'AF-OWN-1122…',
    plan: 'annual',
  });
  assert.equal(cfHashedOnly.code, undefined);
  assert.equal(isMaskedLicenseCode('AF-OWN-1122…'), true);
  assert.equal(isMaskedLicenseCode('CF-D1-12345678'), true);
  assert.equal(isMaskedLicenseCode('AF-OWN-1122-3344'), false);

  // Create OWNER MASTER & standard freeDirect licenses freely with all fields optional (empty product/client/ref)
  const freeOwnerCreated = await store.createLicenseRecord(admin, wsAfterClearDemo, {
    type: 'owner',
    licenseMode: 'owner_master',
    maxDevices: '10',
    freeDirect: true,
  });
  assert.ok(freeOwnerCreated.licenseKey);

  const freeAnnualOptional = await store.createLicenseRecord(admin, wsAfterClearDemo, {
    type: 'annual',
    licenseMode: 'individual',
    freeDirect: true,
  });
  assert.ok(freeAnnualOptional.licenseKey);

  const cfOptionalPayloads = buildCreateCfLicensePayloads({
    productId: '',
    customerName: '',
    plan: 'annual',
    licenseMode: 'individual',
    maxDevices: 3,
    paymentReference: '',
    freeDirect: true,
  });
  assert.equal(cfOptionalPayloads.primary.productId, 'APPFORGE-STUDIO');
  assert.equal(cfOptionalPayloads.primary.customerName, 'Attribution directe');
  assert.equal(cfOptionalPayloads.primary.paymentReference, 'GRATUIT-DIRECT');
  assert.equal(cfOptionalPayloads.primary.freeDirect, true);
  assert.equal(cfOptionalPayloads.primary.paymentConfirmed, true);
  assert.equal(cfOptionalPayloads.primary.paymentStatus, 'confirmed');

  // Commercial client license MUST transmit paymentConfirmed: true + paymentStatus: 'confirmed' (mvola-667 / CAPILLAIRE)
  const cfCommercialPayloads = buildCreateCfLicensePayloads({
    productId: 'capillaire',
    customerName: 'Test',
    plan: 'annual',
    licenseMode: 'individual',
    maxDevices: 3,
    paymentReference: 'mvola-667',
    paymentConfirmed: true,
    freeDirect: false,
  });
  assert.equal(cfCommercialPayloads.primary.productId, 'CAPILLAIRE');
  assert.equal(cfCommercialPayloads.primary.customerName, 'Test');
  assert.equal(cfCommercialPayloads.primary.paymentReference, 'mvola-667');
  assert.equal(cfCommercialPayloads.primary.paymentConfirmed, true);
  assert.equal(cfCommercialPayloads.primary.paymentStatus, 'confirmed');
  assert.equal(cfCommercialPayloads.primary.freeDirect, undefined);

  // Commercial client license without client, reference or confirmed payment MUST reject cleanly
  assert.throws(
    () =>
      buildCreateCfLicensePayloads({
        productId: 'CAPILLAIRE',
        customerName: '',
        plan: 'annual',
        licenseMode: 'individual',
        maxDevices: 3,
        paymentReference: 'mvola-667',
        paymentConfirmed: true,
      }),
    CloudflareError
  );
  assert.throws(
    () =>
      buildCreateCfLicensePayloads({
        productId: 'CAPILLAIRE',
        customerName: 'Test',
        plan: 'annual',
        licenseMode: 'individual',
        maxDevices: 3,
        paymentReference: '',
        paymentConfirmed: true,
      }),
    CloudflareError
  );
  assert.throws(
    () =>
      buildCreateCfLicensePayloads({
        productId: 'CAPILLAIRE',
        customerName: 'Test',
        plan: 'annual',
        licenseMode: 'individual',
        maxDevices: 3,
        paymentReference: 'mvola-667',
        paymentConfirmed: false,
      }),
    CloudflareError
  );

  // validateLicenseEmission V3 commercial strictness vs owner/freeDirect exemptions
  const sampleApp = {
    identifiant: 'CAPILLAIRE',
    cloudEnabled: true,
    workspaceEnabled: false,
    collaborationEnabled: false,
    maxUsers: 1,
    maxDevices: 3,
    status: 'actif' as const,
  };
  assert.ok(
    validateLicenseEmission({
      product: sampleApp,
      plan: 'annual',
      licenseMode: 'individual',
      maxDevices: 3,
      paymentReference: 'mvola-667',
      paymentConfirmed: true,
      clientName: '',
      requireClientForCommercial: true,
    })
  );
  assert.ok(
    validateLicenseEmission({
      product: sampleApp,
      plan: 'annual',
      licenseMode: 'individual',
      maxDevices: 3,
      paymentReference: 'mvola-667',
      paymentConfirmed: false,
      clientName: 'Test',
      requireClientForCommercial: true,
    })
  );
  assert.equal(
    validateLicenseEmission({
      product: sampleApp,
      plan: 'annual',
      licenseMode: 'individual',
      maxDevices: 3,
      paymentReference: 'mvola-667',
      paymentConfirmed: true,
      clientName: 'Test',
      requireClientForCommercial: true,
    }),
    null
  );
  assert.equal(
    validateLicenseEmission({
      plan: 'owner',
      licenseMode: 'owner_master',
      maxDevices: 10,
      freeDirect: true,
    }),
    null
  );

  // auditV3Compliance flags owner license without owner_master
  const badOwnerAudit = auditV3Compliance({
    products: [],
    payments: [],
    licenses: [
      {
        id: 'bad-own-1',
        number: 'LIC-BAD-OWN',
        licenseKey: 'AF-BAD-1',
        productId: 'p1',
        productCode: 'CAPILLAIRE',
        productName: 'Capillaire',
        clientId: 'owner-1',
        type: 'owner',
        licenseMode: 'individual',
        status: 'active',
        maxDevices: 10,
        devices: [],
        cloudEnabled: true,
        cloudQuotaBytes: 100 * 1024 * 1024,
        cloudRequestsDay: 10000,
        features: [],
        issuedAt: '2027-01-01',
        expiresAt: 'permanente',
        workerSynced: false,
        notes: '',
        history: [],
      },
    ],
  });
  assert.equal(badOwnerAudit.find((c) => c.id === 'v3-collab-mode')?.ok, false);

  await store.deleteLicenseRecord(admin, freeAnnualOptional.id);

  const extSynced = await store.createLicenseRecord(admin, wsAfterClearDemo, {
    productCodeOverride: 'EXT-CLOUD-APP',
    productNameOverride: 'External Cloud App',
    cfLicenseId: 'cf-ext-99',
    type: 'annual',
    licenseMode: 'individual',
    maxDevices: '3',
    paymentReference: 'MVOLA-EXT-1',
    workerSynced: true,
    maskedKey: 'AF-EXT-4455-6677',
  });
  assert.equal(extSynced.licenseKey, 'AF-EXT-4455-6677');

  const wsWithExt = await store.loadWorkspace(admin);
  // resolveVisibleCfCode resolves from cf.code -> issuedCfCodes -> localLicenses (cfLicenseId or unique prefix)
  assert.equal(
    resolveVisibleCfCode({ id: 'cf-ext-99', productId: 'EXT-CLOUD-APP', codePrefix: 'AF-EXT-4455' }, {}, wsWithExt.licenses),
    'AF-EXT-4455-6677'
  );
  assert.equal(
    resolveVisibleCfCode({ id: 'other-id', productId: 'EXT-CLOUD-APP', codePrefix: 'AF-EXT-4455' }, {}, wsWithExt.licenses),
    'AF-EXT-4455-6677'
  );
  assert.equal(
    resolveVisibleCfCode({ id: 'masked-only', productId: 'EXT-CLOUD-APP', codePrefix: 'AF-NONE' }, {}, [
      { cfLicenseId: 'masked-only', licenseKey: 'CF-D1-MASKED', productCode: 'EXT-CLOUD-APP' },
    ]),
    undefined
  );

  // syncCfLicensesToLocal must preserve plaintext local key when D1 only sends codePrefix, and upgrade masked key if cf.code arrives
  await store.syncCfLicensesToLocal(admin, [
    normalizeCfLicense({
      id: 'cf-ext-99',
      product_id: 'EXT-CLOUD-APP',
      code_prefix: 'AF-EXT-4455',
      customer_name: 'Client Sync',
      plan: 'annual',
      license_mode: 'individual',
      max_devices: 3,
      status: 'active',
    }),
    normalizeCfLicense({
      id: 'cf-masked-200',
      product_id: 'EXT-CLOUD-APP',
      code_prefix: 'AF-NEW-2233',
      customer_name: 'Client Masked',
      plan: 'monthly',
      license_mode: 'individual',
      max_devices: 2,
      status: 'active',
    }),
  ]);
  const wsAfterD1Sync = await store.loadWorkspace(admin);
  const keptExt = wsAfterD1Sync.licenses.find((l) => l.cfLicenseId === 'cf-ext-99')!;
  assert.equal(keptExt.licenseKey, 'AF-EXT-4455-6677');
  const maskedRow = wsAfterD1Sync.licenses.find((l) => l.cfLicenseId === 'cf-masked-200')!;
  assert.equal(maskedRow.licenseKey, 'AF-NEW-2233…');

  // Attach manual recovered code via updateLicenseRecord, then verify
  await store.updateLicenseRecord(admin, wsAfterD1Sync, maskedRow.id, { licenseKey: 'AF-NEW-2233-8899' }, 'Code associé');
  const wsAfterAttach = await store.loadWorkspace(admin);
  assert.equal(
    wsAfterAttach.licenses.find((l) => l.cfLicenseId === 'cf-masked-200')?.licenseKey,
    'AF-NEW-2233-8899'
  );

  // Clean up the 3 created test licenses
  await store.deleteLicenseRecord(admin, freeOwnerCreated.id);
  await store.deleteLicenseRecord(admin, keptExt.id);
  await store.deleteLicenseRecord(admin, maskedRow.id);

  // Cloud backup helpers must require an explicit cloudSessionToken cleanly without bogus 401
  await assert.rejects(
    () => pushCloudBackupToWorker('https://example.workers.dev', '   ', wsAfterAttach),
    /Session Workspace Cloud Worker non ouverte/
  );
  await assert.rejects(
    () => pullLatestCloudBackupFromWorker('https://example.workers.dev', ''),
    /Session Workspace Cloud Worker non ouverte/
  );

  passed += 1;
  console.log('PASS: store CRUD, suppression directe, audit révocation, affectation multi-apps Cloudflare/Pub & démo effaçable');
}

runStoreTests()
  .then(() => {
    console.log(`\n${passed} tests V3 réussis.`);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
