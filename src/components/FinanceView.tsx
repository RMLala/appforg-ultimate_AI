import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  Landmark,
  Layers,
  Megaphone,
  Plus,
  Server,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildCsv,
  can,
  computeFinanceSummary,
  countDemoRecords,
  dateFr,
  DEBT_KINDS,
  debtRemaining,
  downloadTextFile,
  EPS,
  EXPENSE_CATEGORIES,
  expenseRemaining,
  financeMonthlySeries,
  formatMoney,
  invoiceDue,
  invoiceStatusLabel,
  isoDay,
  pad2,
  resolveExpenseAppTargets,
  round2,
} from '../domain/domain';
import type {
  DebtKind,
  DebtRecord,
  ExpenseAllocationScope,
  ExpenseRecord,
  MemberRecord,
  RouteId,
  WorkspaceState,
} from '../types';
import { ProductIcon } from './ProductIcon';
import { ReportingView } from './ReportingView';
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

export type FinanceTab = 'resultat' | 'charges' | 'tresorerie' | 'creances_dettes' | 'bi';
type PeriodPreset = '1m' | '3m' | '6m' | 'ytd' | 'all';

const MARKETING_CATEGORY =
  EXPENSE_CATEGORIES.find((c) => c.toLowerCase().includes('marketing')) || EXPENSE_CATEGORIES[0];
const INFRA_CATEGORY =
  EXPENSE_CATEGORIES.find((c) => c.toLowerCase().includes('infrastructure') || c.toLowerCase().includes('cloud')) ||
  EXPENSE_CATEGORIES[0];

export function FinanceView({
  state,
  member,
  initialTab,
  prefillExpense,
  onClearPrefillExpense,
  onNavigate,
  onCreateExpense,
  onUpdateExpense,
  onPayExpense,
  onDeleteExpense,
  onCreateDebt,
  onPayDebt,
  onDeleteDebt,
  onCreateTreasury,
  onDeleteTreasury,
  onSeedDemo,
  onClearDemo,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  initialTab?: FinanceTab;
  prefillExpense?: {
    productId?: string;
    allocationScope?: ExpenseAllocationScope;
    category?: string;
    nonce: number;
  } | null;
  onClearPrefillExpense?: () => void;
  onNavigate: (r: RouteId) => void;
  onCreateExpense: (d: {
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
  }) => Promise<boolean>;
  onUpdateExpense: (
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
  ) => Promise<boolean>;
  onPayExpense: (id: string, amount: unknown, paymentMethod?: string) => Promise<boolean>;
  onDeleteExpense: (id: string) => Promise<boolean>;
  onCreateDebt: (d: {
    creditor: string;
    kind: DebtKind;
    principal: unknown;
    paidAmount?: unknown;
    date?: string;
    dueDate?: string;
    paymentMethod?: string;
    notes?: string;
  }) => Promise<boolean>;
  onPayDebt: (id: string, amount: unknown, paymentMethod?: string) => Promise<boolean>;
  onDeleteDebt: (id: string) => Promise<boolean>;
  onCreateTreasury: (d: {
    kind: 'entrée' | 'sortie';
    label: string;
    category?: string;
    amount: unknown;
    date?: string;
    account?: string;
    reference?: string;
    notes?: string;
  }) => Promise<boolean>;
  onDeleteTreasury: (id: string) => Promise<boolean>;
  onSeedDemo?: () => Promise<void>;
  onClearDemo?: () => Promise<void>;
}) {
  const canWrite = can(member.role, 'finance', 'w');
  const canReadFinance = can(member.role, 'finance', 'r');
  const canReadReporting = can(member.role, 'reporting', 'r');
  const cur = state.config.currency || 'Ar';
  const paymentMethods = useMemo(() => {
    const base = state.config.paymentModes?.length ? state.config.paymentModes : ['Espèces', 'MVola', 'Virement'];
    return Array.from(new Set([...base, 'Espèces', 'MVola', 'Virement']));
  }, [state.config.paymentModes]);

  const resolveFinanceTab = (requested?: FinanceTab): FinanceTab => {
    if (!canReadFinance) return 'bi';
    if (requested === 'bi' && !canReadReporting && !canReadFinance) return 'resultat';
    return requested || 'resultat';
  };

  const [tab, setTab] = useState<FinanceTab>(() => resolveFinanceTab(initialTab));
  const [period, setPeriod] = useState<PeriodPreset>('6m');
  const tabAnchorRef = useRef<HTMLDivElement | null>(null);
  const debtsListRef = useRef<HTMLDivElement | null>(null);

  const selectTabAndScroll = (next: FinanceTab) => {
    setTab(next);
    setTimeout(() => {
      tabAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  // Charges filters
  const [qExp, setQExp] = useState('');
  const [catFilter, setCatFilter] = useState('toutes');
  const [productFilter, setProductFilter] = useState('toutes');
  const [expStatusFilter, setExpStatusFilter] = useState<'tous' | 'payée' | 'partielle' | 'à payer'>('tous');

  // Treasury filters
  const [qTrs, setQTrs] = useState('');
  const [trsKindFilter, setTrsKindFilter] = useState<'tous' | 'entrée' | 'sortie'>('tous');
  const [trsAccountFilter, setTrsAccountFilter] = useState('tous');

  // Modals
  const [expenseModal, setExpenseModal] = useState<{
    open: boolean;
    editing: ExpenseRecord | null;
    defaultProductId?: string;
    defaultAllocationScope?: ExpenseAllocationScope;
    defaultCategory?: string;
  }>({
    open: false,
    editing: null,
  });
  const [debtModal, setDebtModal] = useState(false);
  const [treasuryModal, setTreasuryModal] = useState<{ open: boolean; kind: 'entrée' | 'sortie' }>({
    open: false,
    kind: 'entrée',
  });
  const [settleModal, setSettleModal] = useState<{
    open: boolean;
    kind: 'expense' | 'debt';
    id: string;
    title: string;
    remaining: number;
    defaultMethod: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    open: boolean;
    kind: 'expense' | 'debt' | 'treasury';
    id: string;
    label: string;
  } | null>(null);
  const [confirmClearDemo, setConfirmClearDemo] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [receivablesFilter, setReceivablesFilter] = useState<'all' | 'overdue'>('all');

  const expenses = state.expenses || [];
  const debts = state.debts || [];
  const treasury = state.treasury || [];
  const demoCount = useMemo(() => countDemoRecords(state), [state]);
  const isWorkspaceEmpty =
    state.clients.length === 0 &&
    state.products.length === 0 &&
    expenses.length === 0 &&
    debts.length === 0 &&
    treasury.length === 0;

  React.useEffect(() => {
    setTab(resolveFinanceTab(initialTab));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTab, canReadFinance]);

  React.useEffect(() => {
    if (!prefillExpense || !canReadFinance) return;
    setTab('charges');
    setExpenseModal({
      open: true,
      editing: null,
      defaultProductId: prefillExpense.productId,
      defaultAllocationScope:
        prefillExpense.allocationScope || (prefillExpense.productId ? 'single' : undefined),
      defaultCategory: prefillExpense.category || MARKETING_CATEGORY,
    });
    onClearPrefillExpense?.();
  }, [prefillExpense, onClearPrefillExpense, canReadFinance]);

  const bounds = useMemo(() => {
    const now = new Date();
    const today = isoDay(now);
    if (period === 'all') return undefined;
    if (period === 'ytd') return { startDay: `${now.getFullYear()}-01-01`, endDay: today };
    const monthsMap: Record<'1m' | '3m' | '6m', number> = { '1m': 1, '3m': 3, '6m': 6 };
    const count = monthsMap[period];
    const startDate = new Date(now.getFullYear(), now.getMonth() - (count - 1), 1);
    return {
      startDay: `${startDate.getFullYear()}-${pad2(startDate.getMonth() + 1)}-01`,
      endDay: today,
    };
  }, [period]);

  const summary = useMemo(() => computeFinanceSummary(state, bounds), [state, bounds]);
  const chartMonths = period === '1m' ? 3 : period === '3m' ? 3 : period === 'ytd' ? Math.max(2, new Date().getMonth() + 1) : 6;
  const monthlyData = useMemo(() => financeMonthlySeries(state, chartMonths), [state, chartMonths]);

  const productById = useMemo(() => {
    const m = new Map<string, WorkspaceState['products'][number]>();
    for (const p of state.products) m.set(p.id, p);
    return m;
  }, [state.products]);

  const filteredExpenses = useMemo(() => {
    const term = qExp.trim().toLowerCase();
    return expenses.filter((e) => {
      if (catFilter !== 'toutes' && e.category !== catFilter) return false;
      const { scope, productIds: targets } = resolveExpenseAppTargets(e, state.products);
      const isAllScope = scope === 'all';
      if (productFilter === 'unassigned') {
        if (isAllScope || targets.length > 0) return false;
      } else if (productFilter === 'all_apps') {
        if (!isAllScope) return false;
      } else if (productFilter !== 'toutes') {
        if (!targets.includes(productFilter)) return false;
      }
      if (expStatusFilter !== 'tous' && e.status !== expStatusFilter) return false;
      if (bounds?.startDay && (e.date || e.createdDay) < bounds.startDay) return false;
      if (bounds?.endDay && (e.date || e.createdDay) > bounds.endDay) return false;
      if (!term) return true;
      const targetApps = targets.map((pid) => productById.get(pid)).filter(Boolean);
      return [
        e.number,
        e.title,
        e.supplier,
        e.category,
        e.paymentMethod,
        isAllScope ? 'toutes applications cloudflare partagée' : '',
        ...targetApps.flatMap((app) => [app?.name || '', app?.identifiant || '']),
      ]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
  }, [expenses, state.products, qExp, catFilter, productFilter, expStatusFilter, bounds, productById]);

  // Unified cash ledger (client inflows + paid charges + debt repayments + manual treasury movements)
  const cashLedger = useMemo(() => {
    const rows: Array<{
      id: string;
      deletableId?: string;
      date: string;
      kind: 'entrée' | 'sortie';
      source: string;
      label: string;
      account: string;
      reference: string;
      amount: number;
    }> = [];

    const clientName = (cid?: string) => state.clients.find((c) => c.id === cid)?.name || 'Client';

    for (const p of state.payments) {
      if (p.status !== 'confirmé') continue;
      rows.push({
        id: `pay-${p.id}`,
        date: (p.confirmedAt || p.createdDay || '').slice(0, 10),
        kind: 'entrée',
        source: 'Encaissement client',
        label: `${p.number} · ${clientName(p.clientId)}`,
        account: p.method || 'Autre',
        reference: p.reference || '',
        amount: round2(p.amount),
      });
    }

    for (const m of treasury) {
      rows.push({
        id: `trs-${m.id}`,
        deletableId: m.id,
        date: (m.date || m.createdDay || '').slice(0, 10),
        kind: m.kind,
        source: m.category || 'Trésorerie manuelle',
        label: `${m.number} · ${m.label}`,
        account: m.account || 'Espèces',
        reference: m.reference || '',
        amount: round2(m.amount),
      });
    }

    for (const e of expenses) {
      const paid = Math.min(Number(e.amount) || 0, Math.max(0, Number(e.paidAmount) || 0));
      if (paid <= EPS) continue;
      rows.push({
        id: `exp-${e.id}`,
        date: (e.date || e.createdDay || '').slice(0, 10),
        kind: 'sortie',
        source: `Charge · ${e.category}`,
        label: `${e.number} · ${e.title}${e.supplier ? ` (${e.supplier})` : ''}`,
        account: e.paymentMethod || 'Espèces',
        reference: e.status === 'partielle' ? 'Règlement partiel' : 'Payée',
        amount: round2(paid),
      });
    }

    for (const d of debts) {
      const paid = Math.min(Number(d.principal) || 0, Math.max(0, Number(d.paidAmount) || 0));
      if (paid <= EPS) continue;
      rows.push({
        id: `dbt-${d.id}`,
        date: (d.date || d.createdDay || '').slice(0, 10),
        kind: 'sortie',
        source: 'Remboursement dette',
        label: `${d.number} · ${d.creditor}`,
        account: d.paymentMethod || 'Virement',
        reference: d.status === 'soldée' ? 'Soldée' : 'Partiel',
        amount: round2(paid),
      });
    }

    const term = qTrs.trim().toLowerCase();
    return rows
      .filter((r) => {
        if (trsKindFilter !== 'tous' && r.kind !== trsKindFilter) return false;
        if (trsAccountFilter !== 'tous' && r.account !== trsAccountFilter) return false;
        if (bounds?.startDay && r.date && r.date < bounds.startDay) return false;
        if (bounds?.endDay && r.date && r.date > bounds.endDay) return false;
        if (!term) return true;
        return [r.label, r.source, r.account, r.reference].join(' ').toLowerCase().includes(term);
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [state.payments, state.clients, treasury, expenses, debts, qTrs, trsKindFilter, trsAccountFilter, bounds]);

  // Open receivables (Créances clients)
  const openReceivables = useMemo(() => {
    return state.invoices
      .map((inv) => ({
        inv,
        due: invoiceDue(state, inv),
        status: invoiceStatusLabel(state, inv),
        clientName: state.clients.find((c) => c.id === inv.clientId)?.name || 'Client',
      }))
      .filter((r) => r.due > EPS)
      .sort((a, b) => (a.inv.dueDate || '9999').localeCompare(b.inv.dueDate || '9999'));
  }, [state]);

  // Open payables: unpaid/partial expenses + unpaid debts
  const unpaidExpenses = useMemo(() => {
    return expenses
      .map((e) => ({ e, remaining: expenseRemaining(e) }))
      .filter((r) => r.remaining > EPS)
      .sort((a, b) => (a.e.dueDate || '9999').localeCompare(b.e.dueDate || '9999'));
  }, [expenses]);

  const openDebts = useMemo(() => {
    return debts
      .map((d) => ({ d, remaining: debtRemaining(d) }))
      .sort((a, b) => (b.remaining > EPS ? 1 : 0) - (a.remaining > EPS ? 1 : 0) || (a.d.dueDate || '9999').localeCompare(b.d.dueDate || '9999'));
  }, [debts]);

  const exportResultCsv = () => {
    const csv = buildCsv(
      ['Mois', 'CA facturé net', 'Encaissements confirmés', 'Charges engagées', 'Résultat net'],
      monthlyData.map((r) => [r.month, r.ca, r.encaisse, r.charges, r.resultat])
    );
    downloadTextFile(`compte-resultat-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const exportTreasuryCsv = () => {
    const csv = buildCsv(
      ['Date', 'Type', 'Source', 'Libellé', 'Compte / Mode', 'Référence', 'Montant'],
      cashLedger.map((r) => [r.date, r.kind, r.source, r.label, r.account, r.reference, r.kind === 'sortie' ? -r.amount : r.amount])
    );
    downloadTextFile(`tresorerie-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header & Quick Actions */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Période d'analyse financière"
              className="h-9 text-xs sm:w-auto"
              value={period}
              onChange={(e) => setPeriod(e.target.value as PeriodPreset)}
            >
              <option value="1m">Ce mois</option>
              <option value="3m">3 derniers mois</option>
              <option value="6m">6 derniers mois</option>
              <option value="ytd">Année en cours</option>
              <option value="all">Tout l’historique</option>
            </Select>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Trésorerie, créances et dettes calculés en solde cumulé réel
            </span>
          </div>

          {(demoCount > 0 || (isWorkspaceEmpty && onSeedDemo)) && (
            <div className="flex flex-wrap items-center gap-2">
              {demoCount > 0 && onClearDemo && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={demoBusy}
                  onClick={() => setConfirmClearDemo(true)}
                  className="border border-amber-200 bg-amber-50/70 text-amber-800 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Effacer exemples [Démo] ({demoCount})
                </Button>
              )}
              {isWorkspaceEmpty && onSeedDemo && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={demoBusy}
                  onClick={async () => {
                    setDemoBusy(true);
                    try {
                      await onSeedDemo();
                    } finally {
                      setDemoBusy(false);
                    }
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" /> Charger exemples [Démo]
                </Button>
              )}
            </div>
          )}
        </div>

        {canWrite && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                setExpenseModal({
                  open: true,
                  editing: null,
                  defaultAllocationScope: 'single',
                  defaultCategory: MARKETING_CATEGORY,
                })
              }
            >
              <Megaphone className="h-3.5 w-3.5" /> + Pub 1 App
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setExpenseModal({
                  open: true,
                  editing: null,
                  defaultAllocationScope: 'all',
                  defaultCategory: INFRA_CATEGORY,
                })
              }
            >
              <Server className="h-3.5 w-3.5" /> + Charge Cloudflare (Toutes apps)
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setTreasuryModal({ open: true, kind: 'entrée' })}>
              <Wallet className="h-3.5 w-3.5" /> Mouvement Tréso
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setDebtModal(true)}>
              <Landmark className="h-3.5 w-3.5" /> Dette / Emprunt
            </Button>
          </div>
        )}
      </div>

      {/* Top 4 KPI strip */}
      {canReadFinance && (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <KpiCard
            label="Trésorerie nette"
            value={formatMoney(summary.tresorerieTotale, cur)}
            sub={`Flux : ${summary.fluxNetPeriode >= 0 ? '+' : ''}${formatMoney(summary.fluxNetPeriode, cur)}`}
            tone={summary.tresorerieTotale >= 0 ? 'ok' : 'bad'}
            onClick={() => selectTabAndScroll('tresorerie')}
            formulaTitle="Trésorerie nette disponible"
            formula="(Encaissements clients confirmés + Apports manuels) − (Charges payées + Dettes remboursées + Retraits)"
            formulaNote="Cliquez sur la carte pour ouvrir le journal par compte/caisse."
          />
          <KpiCard
            label="Résultat net"
            value={`${summary.resultatExploitation >= 0 ? '+' : ''}${formatMoney(summary.resultatExploitation, cur)}`}
            sub={`Marge ${summary.margeNettePct.toFixed(1)} %`}
            tone={summary.resultatExploitation > 0 ? 'ok' : summary.resultatExploitation < 0 ? 'bad' : 'neutral'}
            onClick={() => selectTabAndScroll('resultat')}
            formulaTitle="Résultat net et Marge nette"
            formula="Résultat = CA facturé net (Factures − Avoirs) − Charges engagées · Marge % = (Résultat ÷ CA) × 100"
            formulaNote="Le résultat cash compare uniquement les encaissements confirmés et les décaissements effectifs."
          />
          <KpiCard
            label="Charges engagées"
            value={formatMoney(summary.chargesTotales, cur)}
            sub={`Payées : ${formatMoney(summary.chargesPayees, cur)}`}
            tone={summary.chargesAPayer > 0 ? 'warn' : 'neutral'}
            onClick={() => selectTabAndScroll('charges')}
            formulaTitle="Charges engagées et affectation apps"
            formula="Total = Charges directes 1 App + Charges partagées Toutes apps + Multi-apps + Frais généraux"
            formulaNote="Les charges Cloudflare/serveur en mode « Toutes les apps » sont réparties équitablement entre chaque application active."
          />
          <KpiCard
            label="Créances − Dettes"
            value={formatMoney(summary.creancesClients - summary.dettesTotales, cur)}
            sub={`C: ${formatMoney(summary.creancesClients, cur)} · D: ${formatMoney(summary.dettesTotales, cur)}`}
            tone={summary.dettesEchues > 0 || summary.creancesEchues > 0 ? 'warn' : 'neutral'}
            onClick={() => selectTabAndScroll('creances_dettes')}
            formulaTitle="Balance Créances / Dettes"
            formula="Solde = Factures clients restant dues − (Charges impayées + Emprunts et dettes restantes)"
            formulaNote="Cliquez pour régler une dette ou relancer une créance échue."
          />
        </div>
      )}

      <div ref={tabAnchorRef} className="scroll-mt-16">
      <TabBar
        active={tab}
        onChange={setTab}
        tabs={[
          ...(canReadFinance
            ? [
                { id: 'resultat' as const, label: 'Compte de résultat' },
                { id: 'charges' as const, label: 'Charges et Pub', count: expenses.length },
                { id: 'tresorerie' as const, label: 'Trésorerie', count: cashLedger.length },
                {
                  id: 'creances_dettes' as const,
                  label: 'Créances et Dettes',
                  count: openReceivables.length + unpaidExpenses.length + openDebts.filter((x) => x.remaining > EPS).length,
                },
              ]
            : []),
          ...(canReadReporting || canReadFinance ? [{ id: 'bi' as const, label: 'Analyses BI' }] : []),
        ]}
      />
      </div>

      {/* TAB 1: Compte de Résultat et Vue globale */}
      {tab === 'resultat' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <SectionCard
              title="Produits vs Charges et Résultat mensuel"
              subtitle="Comparaison entre chiffre d’affaires facturé net, charges et résultat net"
              className="lg:col-span-2"
              action={
                <Button size="sm" variant="secondary" onClick={exportResultCsv}>
                  <Download className="h-3.5 w-3.5" /> CSV Résultat
                </Button>
              }
            >
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlyData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                    <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={76} />
                    <Tooltip
                      formatter={(v) => formatMoney(Number(v), cur)}
                      contentStyle={{ borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }}
                    />
                    <Bar dataKey="ca" name="CA facturé net" fill="#2563eb" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="charges" name="Charges" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="resultat" name="Résultat net" fill="#10b981" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>

            <SectionCard
              title="Compte de Résultat synthétique"
              subtitle="Période sélectionnée"
            >
              <dl className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                <div className="flex items-center justify-between gap-2 py-2.5">
                  <dt className="text-slate-600 dark:text-slate-300">Chiffre d’affaires facturé net</dt>
                  <dd className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatMoney(summary.caFactureNet, cur)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-2.5">
                  <dt className="text-slate-600 dark:text-slate-300">Encaissements clients confirmés</dt>
                  <dd className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatMoney(summary.encaissementsClients, cur)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-2.5">
                  <dt className="text-slate-600 dark:text-slate-300">Charges d’exploitation totales</dt>
                  <dd className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                    − {formatMoney(summary.chargesTotales, cur)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-2.5">
                  <dt className="text-slate-600 dark:text-slate-300">Dont charges déjà réglées</dt>
                  <dd className="font-mono tabular-nums text-slate-500">
                    {formatMoney(summary.chargesPayees, cur)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-3">
                  <dt className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                    <span>Résultat net (Facturé − Charges)</span>
                    <FormulaTooltip
                      title="Résultat net d’exploitation"
                      formula="CA facturé net (Factures hors brouillon − Avoirs) − Charges engagées sur la période"
                    />
                  </dt>
                  <dd
                    className={`font-mono text-base font-bold tabular-nums ${
                      summary.resultatExploitation >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {summary.resultatExploitation >= 0 ? '+' : ''}
                    {formatMoney(summary.resultatExploitation, cur)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-2.5">
                  <dt className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <span>Résultat de trésorerie</span>
                    <FormulaTooltip
                      title="Résultat de trésorerie (Cash)"
                      formula="Encaissements clients confirmés − Charges effectivement payées"
                    />
                  </dt>
                  <dd
                    className={`font-mono font-semibold tabular-nums ${
                      summary.resultatTresorerie >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {summary.resultatTresorerie >= 0 ? '+' : ''}
                    {formatMoney(summary.resultatTresorerie, cur)}
                  </dd>
                </div>
              </dl>
            </SectionCard>
          </div>

          <SectionCard
            title="Ventilation des charges par catégorie"
            subtitle="Touchez une catégorie pour ouvrir les dépenses correspondantes"
            summary={`${summary.chargesParCategorie.length} catégorie(s)`}
            collapsible
            action={
              canWrite ? (
                <Button size="sm" variant="secondary" onClick={() => setExpenseModal({ open: true, editing: null })}>
                  <Plus className="h-3.5 w-3.5" /> Ajouter une charge
                </Button>
              ) : undefined
            }
          >
            {summary.chargesParCategorie.length > 0 ? (
              <div className="space-y-2">
                {summary.chargesParCategorie.map((cat) => {
                  const pct = summary.chargesTotales > 0 ? Math.round((cat.total / summary.chargesTotales) * 100) : 0;
                  return (
                    <button
                      key={cat.category}
                      type="button"
                      onClick={() => {
                        setCatFilter(cat.category);
                        setProductFilter('toutes');
                        setTab('charges');
                      }}
                      className="block w-full rounded-lg border border-transparent p-2 text-left text-xs transition-colors hover:border-slate-200 hover:bg-slate-50 dark:hover:border-slate-800 dark:hover:bg-slate-800/50"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {cat.category} <span className="text-slate-400">({cat.count}) →</span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          <strong>{formatMoney(cat.total, cur)}</strong> · {pct} %
                          {cat.remaining > EPS ? (
                            <span className="ml-2 text-amber-700 dark:text-amber-400">
                              (reste {formatMoney(cat.remaining, cur)})
                            </span>
                          ) : null}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-full rounded-full bg-amber-500" style={{ width: `${Math.max(2, pct)}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                title="Aucune charge enregistrée sur cette période"
                description="Saisissez vos coûts serveur, publicités par application, salaires ou licences pour obtenir votre résultat net exact."
              />
            )}
          </SectionCard>

          <SectionCard
            title="Rentabilité par Application (CA − Directes − Partagées)"
            subtitle="Inclut les publicités dédiées à 1 app et la quote-part des charges partagées (Cloudflare, domaine, multi-apps)"
            action={
              canWrite ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setExpenseModal({
                        open: true,
                        editing: null,
                        defaultAllocationScope: 'single',
                        defaultCategory: MARKETING_CATEGORY,
                      })
                    }
                  >
                    <Megaphone className="h-3.5 w-3.5" /> + Pub 1 App
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      setExpenseModal({
                        open: true,
                        editing: null,
                        defaultAllocationScope: 'all',
                        defaultCategory: INFRA_CATEGORY,
                      })
                    }
                  >
                    <Server className="h-3.5 w-3.5" /> + Charge partagée
                  </Button>
                </div>
              ) : undefined
            }
          >
            {summary.sharedAllAppsCount > 0 && state.products.length === 0 && (
              <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                {summary.sharedAllAppsCount} charge(s) partagée(s) sur « Toutes les apps » ({formatMoney(summary.sharedAllAppsCharges, cur)}) enregistrée(s). Elles seront ventilées automatiquement dès qu’au moins une application sera créée dans le Catalogue.
              </div>
            )}
            {summary.chargesParApplication.length > 0 ? (
              <>
                {/* Mobile & compact tablet cards */}
                <div className="space-y-2.5 md:hidden">
                  {summary.chargesParApplication.map((app) => (
                    <div
                      key={app.productId}
                      className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <ProductIcon
                            icon={app.productIcon}
                            category={app.productCategory}
                            name={app.productName}
                            productId={app.productCode}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{app.productName}</div>
                            <div className="font-mono text-[11px] text-slate-500">{app.productCode} · {app.activeLicenses} licence(s)</div>
                          </div>
                        </div>
                        <div
                          className={`shrink-0 font-mono text-sm font-bold tabular-nums ${
                            app.margeNette >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {app.margeNette >= 0 ? '+' : ''}
                          {formatMoney(app.margeNette, cur)}
                        </div>
                      </div>
                      <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-slate-100 pt-2 text-xs dark:border-slate-800">
                        <div>
                          <div className="text-[11px] text-slate-500">CA cmd</div>
                          <div className="font-mono font-medium tabular-nums">{formatMoney(app.revenu, cur)}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Directes</div>
                          <div className="font-mono tabular-nums text-amber-700 dark:text-amber-400">{formatMoney(app.chargesDirectes, cur)}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Partagées</div>
                          <div className="font-mono tabular-nums text-blue-700 dark:text-blue-400">{formatMoney(app.chargesPartagees, cur)}</div>
                        </div>
                      </div>
                      <div className="mt-2.5 flex flex-wrap justify-end gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setProductFilter(app.productId);
                            setCatFilter('toutes');
                            setTab('charges');
                          }}
                        >
                          Voir charges ({app.expenseCount})
                        </Button>
                        {canWrite && (
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() =>
                              setExpenseModal({
                                open: true,
                                editing: null,
                                defaultProductId: app.productId,
                                defaultAllocationScope: 'single',
                                defaultCategory: MARKETING_CATEGORY,
                              })
                            }
                          >
                            + Pub / Charge
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop table */}
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Application</th>
                        <th className="py-2 px-2.5 text-right font-medium">CA commandé</th>
                        <th className="py-2 px-2.5 text-right font-medium">
                          <span className="inline-flex items-center justify-end gap-1">
                            Directes
                            <FormulaTooltip
                              align="right"
                              title="Charges directes (1 App)"
                              formula="Somme des dépenses affectées uniquement à cette application (ex : Publicité Meta/Google dédiée)"
                            />
                          </span>
                        </th>
                        <th className="py-2 px-2.5 text-right font-medium">
                          <span className="inline-flex items-center justify-end gap-1">
                            Partagées
                            <FormulaTooltip
                              align="right"
                              title="Quote-part des charges partagées"
                              formula="Charge « Toutes apps » ÷ Nb apps actives + Charge « Multi-apps » ÷ Nb apps sélectionnées"
                            />
                          </span>
                        </th>
                        <th className="py-2 px-2.5 text-right font-medium">Total charges</th>
                        <th className="py-2 px-2.5 text-right font-medium">
                          <span className="inline-flex items-center justify-end gap-1">
                            Marge nette
                            <FormulaTooltip
                              align="right"
                              title="Marge nette par application"
                              formula="CA commandé − (Charges directes + Quote-part charges partagées)"
                            />
                          </span>
                        </th>
                        <th className="py-2 px-2.5 text-right font-medium">Licences</th>
                        {canWrite && <th className="py-2 pl-3 text-right font-medium">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {summary.chargesParApplication.map((app) => (
                        <tr
                          key={app.productId}
                          onClick={() => {
                            setProductFilter(app.productId);
                            setCatFilter('toutes');
                            setTab('charges');
                          }}
                          className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-2.5">
                              <ProductIcon
                                icon={app.productIcon}
                                category={app.productCategory}
                                name={app.productName}
                                productId={app.productCode}
                                size="sm"
                              />
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-slate-900 dark:text-slate-100">{app.productName}</div>
                                <div className="font-mono text-[11px] text-slate-500">{app.productCode}</div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {formatMoney(app.revenu, cur)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                            {formatMoney(app.chargesDirectes, cur)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400">
                            {formatMoney(app.chargesPartagees, cur)}
                            {app.sharedExpenseCount > 0 && <span className="ml-1 text-slate-400">({app.sharedExpenseCount})</span>}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono font-medium tabular-nums text-slate-800 dark:text-slate-200">
                            {formatMoney(app.charges, cur)}
                          </td>
                          <td
                            className={`py-2.5 px-2.5 text-right font-mono font-semibold tabular-nums ${
                              app.margeNette >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                            }`}
                          >
                            {app.margeNette >= 0 ? '+' : ''}
                            {formatMoney(app.margeNette, cur)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums">{app.activeLicenses}</td>
                          {canWrite && (
                            <td className="py-2.5 pl-3 text-right" onClick={(ev) => ev.stopPropagation()}>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setExpenseModal({
                                    open: true,
                                    editing: null,
                                    defaultProductId: app.productId,
                                    defaultAllocationScope: 'single',
                                    defaultCategory: MARKETING_CATEGORY,
                                  })
                                }
                              >
                                + Charge / Pub
                              </Button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <EmptyState
                title="Aucune donnée de rentabilité par application"
                description="Créez une application dans le Catalogue (ou chargez les exemples [Démo]) puis liez une publicité ou une charge Cloudflare partagée."
              />
            )}
          </SectionCard>
        </div>
      )}

      {/* TAB 2: Charges et Dépenses */}
      {tab === 'charges' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <SearchBar value={qExp} onChange={setQExp} placeholder="Libellé, app, fournisseur…" className="w-full sm:w-52" />
              <Select aria-label="Application affectée" className="h-8 text-xs sm:w-auto" value={productFilter} onChange={(e) => setProductFilter(e.target.value)}>
                <option value="toutes">Toutes affectations</option>
                <option value="all_apps">Partagées (Toutes les apps)</option>
                <option value="unassigned">Frais généraux (non affectés)</option>
                {state.products.map((p) => (
                  <option key={p.id} value={p.id}>{p.identifiant} · {p.name}</option>
                ))}
              </Select>
              <Select aria-label="Catégorie charge" className="h-8 text-xs sm:w-auto" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
                <option value="toutes">Toutes catégories</option>
                {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
              <Select aria-label="Statut charge" className="h-8 text-xs sm:w-auto" value={expStatusFilter} onChange={(e) => setExpStatusFilter(e.target.value as typeof expStatusFilter)}>
                <option value="tous">Tous statuts</option>
                <option value="payée">Payée</option>
                <option value="partielle">Partielle</option>
                <option value="à payer">À payer</option>
              </Select>
            </div>
            {canWrite && (
              <Button size="sm" variant="primary" onClick={() => setExpenseModal({ open: true, editing: null })}>
                <Plus className="h-3.5 w-3.5" /> Nouvelle charge
              </Button>
            )}
          </div>

          {filteredExpenses.length > 0 ? (
            <>
              {/* Mobile cards */}
              <div className="space-y-2.5 md:hidden">
                {filteredExpenses.map((e) => {
                  const rem = expenseRemaining(e);
                  const { scope, productIds: targets } = resolveExpenseAppTargets(e, state.products);
                  const linkedApp = scope === 'single' && targets[0] ? productById.get(targets[0]) : undefined;
                  return (
                    <div key={e.id} className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{e.title}</div>
                          <div className="truncate text-xs text-slate-500">
                            <span className="font-mono">{e.number}</span> · {e.category}{e.supplier ? ` · ${e.supplier}` : ''}
                          </div>
                          {scope === 'all' ? (
                            <div className="mt-1 inline-flex items-center gap-1.5 rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                              <Server className="h-3 w-3 shrink-0" />
                              <span>Partagée sur toutes les apps ({targets.length})</span>
                            </div>
                          ) : scope === 'selected' ? (
                            <div className="mt-1 inline-flex items-center gap-1.5 rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                              <Layers className="h-3 w-3 shrink-0" />
                              <span>Multi-apps ({targets.length})</span>
                            </div>
                          ) : linkedApp ? (
                            <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-300">
                              <ProductIcon icon={linkedApp.icon} category={linkedApp.category} name={linkedApp.name} productId={linkedApp.identifiant} size="sm" />
                              <span className="truncate">{linkedApp.identifiant} · {linkedApp.name}</span>
                            </div>
                          ) : (
                            <div className="mt-1 text-[11px] text-slate-400">Frais généraux société</div>
                          )}
                        </div>
                        <StatusLabel label={e.status} />
                      </div>
                      <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-slate-100 pt-2 text-xs dark:border-slate-800">
                        <div>
                          <div className="text-[11px] text-slate-500">Total</div>
                          <div className="font-mono font-semibold tabular-nums">{formatMoney(e.amount, cur)}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Payé ({e.paymentMethod})</div>
                          <div className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">{formatMoney(e.paidAmount, cur)}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Date</div>
                          <div className="font-mono tabular-nums">{dateFr(e.date)}</div>
                        </div>
                      </div>
                      {canWrite && (
                        <div className="mt-2.5 flex flex-wrap justify-end gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                          {rem > EPS && (
                            <Button
                              size="sm"
                              variant="primary"
                              onClick={() =>
                                setSettleModal({
                                  open: true,
                                  kind: 'expense',
                                  id: e.id,
                                  title: `${e.number} · ${e.title}`,
                                  remaining: rem,
                                  defaultMethod: e.paymentMethod || paymentMethods[0] || 'Espèces',
                                })
                              }
                            >
                              Régler ({formatMoney(rem, cur)})
                            </Button>
                          )}
                          <Button size="sm" variant="secondary" onClick={() => setExpenseModal({ open: true, editing: e })}>
                            Modifier
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label="Supprimer la charge"
                            onClick={() => setConfirmDelete({ open: true, kind: 'expense', id: e.id, label: `${e.number} · ${e.title}` })}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop table */}
              <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">N° / Date</th>
                      <th className="px-4 py-2.5 font-medium">Libellé et Application</th>
                      <th className="px-4 py-2.5 font-medium">Catégorie</th>
                      <th className="px-4 py-2.5 font-medium">Mode</th>
                      <th className="px-4 py-2.5 text-right font-medium">Montant</th>
                      <th className="px-4 py-2.5 text-right font-medium">Payé / Reste</th>
                      <th className="px-4 py-2.5 font-medium">Statut</th>
                      {canWrite && <th className="px-4 py-2.5 text-right font-medium">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredExpenses.map((e) => {
                      const rem = expenseRemaining(e);
                      const { scope, productIds: targets } = resolveExpenseAppTargets(e, state.products);
                      const linkedApp = scope === 'single' && targets[0] ? productById.get(targets[0]) : undefined;
                      const allocationText =
                        scope === 'all'
                          ? `Toutes les apps (${targets.length})`
                          : scope === 'selected'
                            ? `Multi-apps : ${targets.map((pid) => productById.get(pid)?.identifiant || pid).join(', ')}`
                            : linkedApp
                              ? `App : ${linkedApp.identifiant} (${linkedApp.name})`
                              : 'Frais généraux';
                      return (
                        <tr key={e.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-2.5 font-mono text-xs tabular-nums">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">{e.number}</div>
                            <div className="text-slate-500">{dateFr(e.date)}</div>
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="font-medium text-slate-900 dark:text-slate-100">{e.title}</div>
                            <div className="text-xs text-slate-500">
                              {e.supplier || 'Fournisseur non précisé'} ·{' '}
                              <span className={scope === 'all' || scope === 'selected' ? 'font-medium text-blue-700 dark:text-blue-300' : ''}>
                                {allocationText}
                              </span>
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">{e.category}</td>
                          <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">{e.paymentMethod}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums font-medium">{formatMoney(e.amount, cur)}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                            <div className="text-emerald-700 dark:text-emerald-400">{formatMoney(e.paidAmount, cur)}</div>
                            {rem > EPS && <div className="text-amber-700 dark:text-amber-400">Reste {formatMoney(rem, cur)}</div>}
                          </td>
                          <td className="px-4 py-2.5"><StatusLabel label={e.status} /></td>
                          {canWrite && (
                            <td className="px-4 py-2.5">
                              <div className="flex justify-end gap-1">
                                {rem > EPS && (
                                  <Button
                                    size="sm"
                                    variant="primary"
                                    onClick={() =>
                                      setSettleModal({
                                        open: true,
                                        kind: 'expense',
                                        id: e.id,
                                        title: `${e.number} · ${e.title}`,
                                        remaining: rem,
                                        defaultMethod: e.paymentMethod || paymentMethods[0] || 'Espèces',
                                      })
                                    }
                                  >
                                    Régler
                                  </Button>
                                )}
                                <Button size="sm" variant="secondary" onClick={() => setExpenseModal({ open: true, editing: e })}>
                                  Modifier
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label="Supprimer la charge"
                                  onClick={() => setConfirmDelete({ open: true, kind: 'expense', id: e.id, label: `${e.number} · ${e.title}` })}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                                </Button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <EmptyState
              title="Aucune charge trouvée"
              description="Enregistrez vos dépenses d’exploitation (Cloud, hébergement, salaires, loyer, déplacements…) pour suivre vos coûts et votre résultat."
            />
          )}
        </div>
      )}

      {/* TAB 3: Trésorerie */}
      {tab === 'tresorerie' && (
        <div className="space-y-4">
          {/* Solde par compte / caisse */}
          <SectionCard
            title="Soldes de trésorerie par compte / caisse"
            subtitle={`Entrées cumulées : ${formatMoney(summary.tresorerieEntrees, cur)} · Sorties cumulées : ${formatMoney(summary.tresorerieSorties, cur)}`}
            action={
              canWrite ? (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" onClick={() => setTreasuryModal({ open: true, kind: 'entrée' })}>
                    <ArrowDownLeft className="h-3.5 w-3.5" /> Entrée / Solde initial
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setTreasuryModal({ open: true, kind: 'sortie' })}>
                    <ArrowUpRight className="h-3.5 w-3.5" /> Sortie / Retrait
                  </Button>
                </div>
              ) : undefined
            }
          >
            {summary.comptesTresorerie.length > 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3">
                {summary.comptesTresorerie.map((acc) => (
                  <div key={acc.account} className="rounded-xl border border-slate-200 p-2.5 sm:p-3.5 dark:border-slate-800">
                    <div className="truncate text-[11px] font-medium text-slate-500 sm:text-xs dark:text-slate-400">{acc.account}</div>
                    <div
                      className={`mt-1 truncate font-mono text-sm font-bold tabular-nums sm:text-lg ${
                        acc.balance >= 0 ? 'text-slate-900 dark:text-slate-100' : 'text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {formatMoney(acc.balance, cur)}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-slate-500 sm:mt-1.5 sm:text-[11px]">
                      <span className="text-emerald-700 dark:text-emerald-400">+ {formatMoney(acc.inflows, cur)}</span>
                      <span className="text-rose-700 dark:text-rose-400">− {formatMoney(acc.outflows, cur)}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                title="Aucun mouvement de trésorerie"
                description="Ajoutez un solde initial / apport ou confirmez vos premiers paiements clients et règlements de charges."
              />
            )}
          </SectionCard>

          {/* Journal unifié de trésorerie */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
              <SearchBar value={qTrs} onChange={setQTrs} placeholder="Libellé, référence, compte…" className="w-full sm:w-56" />
              <Select aria-label="Sens mouvement" className="h-8 text-xs sm:w-auto" value={trsKindFilter} onChange={(e) => setTrsKindFilter(e.target.value as typeof trsKindFilter)}>
                <option value="tous">Tous mouvements</option>
                <option value="entrée">Entrées uniquement</option>
                <option value="sortie">Sorties uniquement</option>
              </Select>
              <Select aria-label="Compte trésorerie" className="h-8 text-xs sm:w-auto" value={trsAccountFilter} onChange={(e) => setTrsAccountFilter(e.target.value)}>
                <option value="tous">Tous comptes</option>
                {Array.from(new Set(summary.comptesTresorerie.map((c) => c.account))).map((acc) => (
                  <option key={acc} value={acc}>{acc}</option>
                ))}
              </Select>
            </div>
            <Button size="sm" variant="secondary" onClick={exportTreasuryCsv}>
              <Download className="h-3.5 w-3.5" /> CSV Tréso
            </Button>
          </div>

          {cashLedger.length > 0 ? (
            <>
              <div className="space-y-2 md:hidden">
                {cashLedger.map((r) => (
                  <div key={r.id} className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{r.label}</div>
                        <div className="text-xs text-slate-500">{dateFr(r.date)} · {r.account} · {r.source}</div>
                      </div>
                      <div className={`shrink-0 font-mono text-sm font-bold tabular-nums ${r.kind === 'entrée' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'}`}>
                        {r.kind === 'entrée' ? '+' : '−'}{formatMoney(r.amount, cur)}
                      </div>
                    </div>
                    {canWrite && r.deletableId && (
                      <div className="mt-2 flex justify-end border-t border-slate-100 pt-1.5 dark:border-slate-800">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setConfirmDelete({ open: true, kind: 'treasury', id: r.deletableId!, label: r.label })}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" /> Supprimer
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="hidden overflow-x-auto rounded-xl border border-slate-200 bg-white md:block dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full min-w-[780px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Date</th>
                      <th className="px-4 py-2.5 font-medium">Origine</th>
                      <th className="px-4 py-2.5 font-medium">Libellé et Référence</th>
                      <th className="px-4 py-2.5 font-medium">Compte / Mode</th>
                      <th className="px-4 py-2.5 text-right font-medium">Flux</th>
                      {canWrite && <th className="px-4 py-2.5 text-right font-medium">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {cashLedger.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-2.5 font-mono text-xs tabular-nums">{dateFr(r.date)}</td>
                        <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">{r.source}</td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{r.label}</div>
                          {r.reference && <div className="text-xs text-slate-500">{r.reference}</div>}
                        </td>
                        <td className="px-4 py-2.5 text-xs">{r.account}</td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            r.kind === 'entrée' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {r.kind === 'entrée' ? '+' : '−'} {formatMoney(r.amount, cur)}
                        </td>
                        {canWrite && (
                          <td className="px-4 py-2.5 text-right">
                            {r.deletableId ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                aria-label="Supprimer ce mouvement"
                                onClick={() => setConfirmDelete({ open: true, kind: 'treasury', id: r.deletableId!, label: r.label })}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                              </Button>
                            ) : (
                              <span className="text-[11px] text-slate-400">Auto</span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <EmptyState title="Aucun flux de trésorerie sur cette période" description="Ajustez le filtre ou enregistrez une entrée/sortie de caisse." />
          )}
        </div>
      )}

      {/* TAB 4: Créances et Dettes */}
      {tab === 'creances_dettes' && (
        <div className="space-y-4 sm:space-y-5">
          <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
            <KpiCard
              label="Créances clients"
              value={formatMoney(summary.creancesClients, cur)}
              sub={
                summary.creancesEchues > 0
                  ? `Échues : ${formatMoney(summary.creancesEchues, cur)}`
                  : 'Aucune échue'
              }
              tone={summary.creancesEchues > 0 ? 'warn' : 'ok'}
              onClick={() => setReceivablesFilter((prev) => (prev === 'overdue' ? 'all' : 'overdue'))}
              formulaTitle="Créances clients à encaisser"
              formula="Somme des soldes restant dus (Net − Paiements confirmés) sur factures émises"
            />
            <KpiCard
              label="Dettes et charges"
              value={formatMoney(summary.dettesFournisseursCharges, cur)}
              sub="À payer / partielles"
              tone={summary.dettesFournisseursCharges > 0 ? 'warn' : 'neutral'}
              onClick={() => {
                setExpStatusFilter('à payer');
                selectTabAndScroll('charges');
              }}
              formulaTitle="Dettes fournisseurs et charges"
              formula="Somme des (Montant charge − Déjà payé) sur toutes les charges non soldées"
            />
            <KpiCard
              label="Emprunts / dettes"
              value={formatMoney(summary.dettesFinancieres, cur)}
              sub={summary.dettesEchues > 0 ? `Échues : ${formatMoney(summary.dettesEchues, cur)}` : canWrite ? '+ Nouvelle dette' : 'Voir la liste'}
              tone={summary.dettesEchues > 0 ? 'bad' : 'neutral'}
              onClick={() => {
                if (canWrite) setDebtModal(true);
                else debtsListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              formulaTitle="Emprunts et autres dettes"
              formula="Somme des (Principal − Remboursé) sur les dettes et engagements saisis"
            />
            <KpiCard
              label="Position nette"
              value={formatMoney(summary.situationNetteCourante, cur)}
              sub="Tréso + Créances − Dettes"
              tone={summary.situationNetteCourante >= 0 ? 'ok' : 'bad'}
              onClick={() => selectTabAndScroll('bi')}
              formulaTitle="Position nette globale"
              formula="Trésorerie disponible + Créances clients − (Charges à payer + Emprunts et dettes)"
              formulaNote="Mesure votre solvabilité nette immédiate et à court terme."
            />
          </div>

          <div ref={debtsListRef} className="scroll-mt-16 grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
            {/* Créances clients */}
            <SectionCard
              title={`Créances clients (${
                receivablesFilter === 'overdue'
                  ? openReceivables.filter((r) => (r.inv.dueDate || '') < isoDay()).length
                  : openReceivables.length
              })`}
              subtitle={
                receivablesFilter === 'overdue'
                  ? 'Filtre actif : factures échues uniquement'
                  : 'Soldes restants dus sur factures clients émises'
              }
              action={
                <div className="flex flex-wrap items-center gap-1.5">
                  {receivablesFilter === 'overdue' && (
                    <Button size="sm" variant="ghost" onClick={() => setReceivablesFilter('all')}>
                      Tout afficher
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={() => onNavigate('ventes')}>
                    Gérer dans Ventes →
                  </Button>
                </div>
              }
            >
              {openReceivables.length > 0 ? (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {openReceivables
                    .filter((r) => receivablesFilter !== 'overdue' || (Boolean(r.inv.dueDate) && (r.inv.dueDate || '') < isoDay()))
                    .map(({ inv, due, status, clientName }) => (
                      <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            <span className="font-mono">{inv.number}</span> · {clientName}
                          </div>
                          <div className="text-slate-500">
                            Émise le {dateFr(inv.issuedAt)} · Échéance : {dateFr(inv.dueDate)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2.5">
                          <StatusLabel label={status} />
                          <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatMoney(due, cur)}
                          </span>
                        </div>
                      </li>
                    ))}
                </ul>
              ) : (
                <EmptyState title="Aucune créance client en cours" description="Toutes les factures clients émises sont soldées." />
              )}
            </SectionCard>

            {/* Dettes et Charges à payer */}
            <SectionCard
              title={`Dettes et Charges à payer (${unpaidExpenses.length + openDebts.length})`}
              subtitle="Charges non soldées, fournisseurs, emprunts et engagements fiscaux"
              action={
                canWrite ? (
                  <Button size="sm" variant="primary" onClick={() => setDebtModal(true)}>
                    <Plus className="h-3.5 w-3.5" /> Nouvelle dette
                  </Button>
                ) : undefined
              }
            >
              {unpaidExpenses.length === 0 && openDebts.length === 0 ? (
                <EmptyState
                  title="Aucune dette enregistrée"
                  description="Les charges impayées/partielles apparaissent ici automatiquement, et vous pouvez y ajouter emprunts ou dettes fournisseurs."
                />
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {unpaidExpenses.map(({ e, remaining }) => (
                    <li key={`ue-${e.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          <span className="font-mono">{e.number}</span> · {e.title}
                        </div>
                        <div className="text-slate-500">
                          Charge à payer · {e.supplier || e.category}{e.dueDate ? ` · Échéance ${dateFr(e.dueDate)}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                          {formatMoney(remaining, cur)}
                        </span>
                        {canWrite && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setSettleModal({
                                open: true,
                                kind: 'expense',
                                id: e.id,
                                title: `${e.number} · ${e.title}`,
                                remaining,
                                defaultMethod: e.paymentMethod || paymentMethods[0] || 'Espèces',
                              })
                            }
                          >
                            Régler
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                  {openDebts.map(({ d, remaining }) => {
                    const kindLabel = DEBT_KINDS.find((k) => k.value === d.kind)?.label || d.kind;
                    return (
                      <li key={`db-${d.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            <span className="font-mono">{d.number}</span> · {d.creditor}
                          </div>
                          <div className="text-slate-500">
                            {kindLabel} · Total {formatMoney(d.principal, cur)}{d.dueDate ? ` · Échéance ${dateFr(d.dueDate)}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusLabel label={d.status} />
                          <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {formatMoney(remaining, cur)}
                          </span>
                          {canWrite && remaining > EPS && (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                setSettleModal({
                                  open: true,
                                  kind: 'debt',
                                  id: d.id,
                                  title: `${d.number} · ${d.creditor}`,
                                  remaining,
                                  defaultMethod: d.paymentMethod || paymentMethods[0] || 'Virement',
                                })
                              }
                            >
                              Rembourser
                            </Button>
                          )}
                          {canWrite && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label="Supprimer cette dette"
                              onClick={() => setConfirmDelete({ open: true, kind: 'debt', id: d.id, label: `${d.number} · ${d.creditor}` })}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-rose-600" />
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
        </div>
      )}

      {/* TAB 5: Analyses BI (unifié dans Finance) */}
      {tab === 'bi' && (
        <ReportingView
          state={state}
          onNavigate={onNavigate}
          onSelectFinanceTab={(nextTab) => setTab(nextTab)}
        />
      )}

      {/* Modal Charge */}
      {expenseModal.open && (
        <ExpenseFormModal
          editing={expenseModal.editing}
          defaultProductId={expenseModal.defaultProductId}
          defaultAllocationScope={expenseModal.defaultAllocationScope}
          defaultCategory={expenseModal.defaultCategory}
          products={state.products}
          projects={state.projects}
          paymentMethods={paymentMethods}
          currency={cur}
          onClose={() => setExpenseModal({ open: false, editing: null })}
          onSubmit={async (payload) => {
            const ok = expenseModal.editing
              ? await onUpdateExpense(expenseModal.editing.id, payload)
              : await onCreateExpense(payload);
            if (ok) setExpenseModal({ open: false, editing: null });
          }}
        />
      )}

      {/* Modal Dette */}
      {debtModal && (
        <DebtFormModal
          paymentMethods={paymentMethods}
          onClose={() => setDebtModal(false)}
          onSubmit={async (payload) => {
            const ok = await onCreateDebt(payload);
            if (ok) setDebtModal(false);
          }}
        />
      )}

      {/* Modal Mouvement Trésorerie */}
      {treasuryModal.open && (
        <TreasuryFormModal
          defaultKind={treasuryModal.kind}
          paymentMethods={paymentMethods}
          onClose={() => setTreasuryModal({ open: false, kind: 'entrée' })}
          onSubmit={async (payload) => {
            const ok = await onCreateTreasury(payload);
            if (ok) setTreasuryModal({ open: false, kind: 'entrée' });
          }}
        />
      )}

      {/* Modal Règlement rapide Charge / Dette */}
      {settleModal?.open && (
        <SettleBalanceModal
          title={settleModal.title}
          remaining={settleModal.remaining}
          defaultMethod={settleModal.defaultMethod}
          paymentMethods={paymentMethods}
          currency={cur}
          onClose={() => setSettleModal(null)}
          onSubmit={async (amount, method) => {
            const ok =
              settleModal.kind === 'expense'
                ? await onPayExpense(settleModal.id, amount, method)
                : await onPayDebt(settleModal.id, amount, method);
            if (ok) setSettleModal(null);
          }}
        />
      )}

      {/* Confirm Delete */}
      <ConfirmModal
        open={Boolean(confirmDelete?.open)}
        title="Confirmer la suppression"
        message={`Supprimer définitivement « ${confirmDelete?.label || ''} » ? La trésorerie et le résultat seront recalculés immédiatement.`}
        confirmLabel="Supprimer"
        danger
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return;
          const { kind, id } = confirmDelete;
          setConfirmDelete(null);
          if (kind === 'expense') await onDeleteExpense(id);
          else if (kind === 'debt') await onDeleteDebt(id);
          else await onDeleteTreasury(id);
        }}
      />
      {/* Confirm Clear Demo */}
      {onClearDemo && (
        <ConfirmModal
          open={confirmClearDemo}
          title="Effacer les exemples [Démo] ?"
          message="Supprime uniquement les éléments marqués [Démo] (applications démo, publicités démo, charge Cloudflare démo, client et factures démo). Vos propres données restent intactes."
          confirmLabel="Effacer [Démo]"
          danger
          onCancel={() => setConfirmClearDemo(false)}
          onConfirm={async () => {
            setConfirmClearDemo(false);
            setDemoBusy(true);
            try {
              await onClearDemo();
            } finally {
              setDemoBusy(false);
            }
          }}
        />
      )}
    </div>
  );
}

function ExpenseFormModal({
  editing,
  defaultProductId,
  defaultAllocationScope,
  defaultCategory,
  products,
  projects,
  paymentMethods,
  currency,
  onClose,
  onSubmit,
}: {
  editing: ExpenseRecord | null;
  defaultProductId?: string;
  defaultAllocationScope?: ExpenseAllocationScope;
  defaultCategory?: string;
  products: WorkspaceState['products'];
  projects: WorkspaceState['projects'];
  paymentMethods: string[];
  currency: string;
  onClose: () => void;
  onSubmit: (d: {
    title: string;
    category: string;
    supplier: string;
    amount: string;
    paidAmount: string;
    date: string;
    dueDate: string;
    paymentMethod: string;
    allocationScope: ExpenseAllocationScope;
    productId: string;
    productIds: string[];
    projectId: string;
    notes: string;
  }) => Promise<void>;
}) {
  const activeProducts = useMemo(() => {
    const active = products.filter((p) => p.status === 'actif');
    return active.length > 0 ? active : products;
  }, [products]);

  const initialScope: ExpenseAllocationScope =
    editing?.allocationScope ||
    (editing?.productIds && editing.productIds.length > 1
      ? 'selected'
      : editing?.productId
        ? 'single'
        : defaultAllocationScope || (defaultProductId ? 'single' : 'none'));

  const initialSelectedIds =
    editing?.productIds?.length
      ? editing.productIds
      : editing?.productId
        ? [editing.productId]
        : defaultProductId
          ? [defaultProductId]
          : [];

  const [f, setF] = useState({
    title: editing?.title || '',
    category: editing?.category || defaultCategory || EXPENSE_CATEGORIES[0],
    supplier: editing?.supplier || '',
    amount: editing ? String(editing.amount) : '',
    paidAmount: editing ? String(editing.paidAmount) : '',
    paidImmediate: editing ? editing.paidAmount >= editing.amount : true,
    date: editing?.date || isoDay(),
    dueDate: editing?.dueDate || '',
    paymentMethod: editing?.paymentMethod || paymentMethods[0] || 'Espèces',
    allocationScope: initialScope,
    productId: editing?.productId || defaultProductId || products[0]?.id || '',
    productIds: initialSelectedIds,
    projectId: editing?.projectId || '',
    notes: editing?.notes || '',
  });
  const [busy, setBusy] = useState(false);

  const numericAmount = Math.max(0, Number(f.amount) || 0);
  const targetCount =
    f.allocationScope === 'all'
      ? activeProducts.length
      : f.allocationScope === 'selected'
        ? f.productIds.length
        : f.allocationScope === 'single' && f.productId
          ? 1
          : 0;
  const perAppShare = targetCount > 0 && numericAmount > 0 ? numericAmount / targetCount : 0;

  const toggleMultiApp = (pid: string) => {
    setF((prev) => {
      const exists = prev.productIds.includes(pid);
      const next = exists ? prev.productIds.filter((id) => id !== pid) : [...prev.productIds, pid];
      return { ...prev, productIds: next };
    });
  };

  return (
    <Modal open title={editing ? `Modifier ${editing.number}` : 'Nouvelle charge / publicité'} onClose={onClose} size="md">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const paid = f.paidImmediate ? f.amount : f.paidAmount || '0';
            const normalizedSingleId = f.allocationScope === 'single' ? f.productId : '';
            const normalizedIds =
              f.allocationScope === 'single' && normalizedSingleId
                ? [normalizedSingleId]
                : f.allocationScope === 'selected'
                  ? f.productIds
                  : [];
            await onSubmit({
              title: f.title,
              category: f.category,
              supplier: f.supplier,
              amount: f.amount,
              paidAmount: paid,
              date: f.date,
              dueDate: f.dueDate,
              paymentMethod: f.paymentMethod,
              allocationScope: f.allocationScope,
              productId: normalizedSingleId,
              productIds: normalizedIds,
              projectId: f.projectId,
              notes: f.notes,
            });
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Libellé de la dépense *" className="sm:col-span-2">
            <Input
              required
              placeholder="Ex : Campagne Pub Meta App, Facture Cloudflare Workers D1, Nom de domaine…"
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
            />
          </Field>
          <Field label="Catégorie">
            <Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Fournisseur / Régie">
            <Input placeholder="Ex : Meta Ads, Google, Cloudflare…" value={f.supplier} onChange={(e) => setF({ ...f, supplier: e.target.value })} />
          </Field>

          {/* Always-visible Application Allocation selector */}
          <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                Affectation Application (Pub, Cloudflare, Store…)
              </span>
              <FormulaTooltip
                align="right"
                title="Affectation des charges"
                formula="1 App = 100 % sur cette app · Toutes les apps = divisée équitablement entre toutes vos apps actives · Multi-apps = divisée sur une sélection · Frais généraux = non rattachée"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {(
                [
                  { id: 'single' as const, label: '1 Application' },
                  { id: 'all' as const, label: 'Toutes les apps' },
                  { id: 'selected' as const, label: 'Multi-apps' },
                  { id: 'none' as const, label: 'Frais généraux' },
                ] as const
              ).map((opt) => {
                const active = f.allocationScope === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setF((prev) => ({ ...prev, allocationScope: opt.id }))}
                    className={`min-h-[44px] rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-600 text-white shadow-xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {f.allocationScope === 'single' && (
              <div className="mt-2.5">
                {products.length > 0 ? (
                  <Select
                    aria-label="Choisir l'application affectée"
                    value={f.productId}
                    onChange={(e) => setF({ ...f, productId: e.target.value })}
                  >
                    <option value="">— Choisir une application —</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.identifiant} · {p.name}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    Aucune application trouvée dans le Catalogue. Créez d’abord une application dans « Applications » ou chargez les exemples [Démo].
                  </p>
                )}
              </div>
            )}

            {f.allocationScope === 'all' && (
              <div className="mt-2.5 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
                {activeProducts.length > 0 ? (
                  <>
                    Charge répartie automatiquement sur <strong>{activeProducts.length} application(s) active(s)</strong>
                    {perAppShare > 0 && (
                      <>
                        {' '}
                        · soit <strong className="font-mono">{formatMoney(perAppShare, currency)} / app</strong>
                      </>
                    )}
                    .
                  </>
                ) : (
                  <>
                    Enregistrée en mode <strong>Toutes les apps</strong> (Cloudflare / infra). Dès qu’une application est ajoutée au Catalogue, le coût sera divisé automatiquement.
                  </>
                )}
              </div>
            )}

            {f.allocationScope === 'selected' && (
              <div className="mt-2.5 space-y-2">
                {products.length > 0 ? (
                  <>
                    <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
                      {products.map((p) => {
                        const checked = f.productIds.includes(p.id);
                        return (
                          <label
                            key={p.id}
                            className={`flex min-h-[40px] cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                              checked
                                ? 'border-blue-500 bg-blue-50 text-blue-900 dark:border-blue-500 dark:bg-blue-950/40 dark:text-blue-100'
                                : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleMultiApp(p.id)}
                            />
                            <span className="truncate font-medium">
                              {p.identifiant} · {p.name}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    {perAppShare > 0 && (
                      <div className="text-[11px] font-medium text-blue-700 dark:text-blue-300">
                        Répartition : {formatMoney(perAppShare, currency)} / application ({f.productIds.length} sélectionnée(s))
                      </div>
                    )}
                  </>
                ) : (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    Aucune application dans le Catalogue pour l’instant.
                  </p>
                )}
              </div>
            )}

            {f.allocationScope === 'none' && (
              <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                Frais généraux société (loyer, comptabilité, salaire global…) — inclus dans le résultat net global sans impacter une app précise.
              </p>
            )}
          </div>

          <Field label="Montant total *">
            <Input
              type="number"
              min="0.01"
              step="any"
              required
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: e.target.value, ...(f.paidImmediate ? { paidAmount: e.target.value } : {}) })}
            />
          </Field>
          <Field label="Compte / Mode de paiement">
            <Select value={f.paymentMethod} onChange={(e) => setF({ ...f, paymentMethod: e.target.value })}>
              {paymentMethods.map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
          </Field>
          <Field label="Date de la charge">
            <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label="Échéance (si à payer plus tard)">
            <Input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
          </Field>
          <div className="sm:col-span-2 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={f.paidImmediate}
                onChange={(e) =>
                  setF({
                    ...f,
                    paidImmediate: e.target.checked,
                    paidAmount: e.target.checked ? f.amount : '0',
                  })
                }
              />
              Charge payée intégralement immédiatement (déduite de la Trésorerie)
            </label>
            {!f.paidImmediate && (
              <div className="mt-2.5">
                <Field label="Montant déjà réglé (0 si 100 % à payer — apparaîtra dans Dettes)" >
                  <Input
                    type="number"
                    min="0"
                    step="any"
                    value={f.paidAmount}
                    onChange={(e) => setF({ ...f, paidAmount: e.target.value })}
                  />
                </Field>
              </div>
            )}
          </div>
          {projects.length > 0 && (
            <Field label="Lier aussi à un projet (optionnel)" className="sm:col-span-2">
              <Select value={f.projectId} onChange={(e) => setF({ ...f, projectId: e.target.value })}>
                <option value="">— Aucun —</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>{p.number} · {p.name}</option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Notes" className="sm:col-span-2">
            <Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function DebtFormModal({
  paymentMethods,
  onClose,
  onSubmit,
}: {
  paymentMethods: string[];
  onClose: () => void;
  onSubmit: (d: {
    creditor: string;
    kind: DebtKind;
    principal: string;
    paidAmount: string;
    date: string;
    dueDate: string;
    paymentMethod: string;
    notes: string;
  }) => Promise<void>;
}) {
  const [f, setF] = useState({
    creditor: '',
    kind: 'fournisseur' as DebtKind,
    principal: '',
    paidAmount: '0',
    date: isoDay(),
    dueDate: '',
    paymentMethod: paymentMethods[0] || 'Virement',
    notes: '',
  });
  const [busy, setBusy] = useState(false);

  return (
    <Modal open title="Nouvelle dette / engagement financier" onClose={onClose} size="md">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onSubmit(f); } finally { setBusy(false); }
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Créancier / Organisme *" className="sm:col-span-2">
            <Input required placeholder="Ex : Banque, Fournisseur matériel, Impôts…" value={f.creditor} onChange={(e) => setF({ ...f, creditor: e.target.value })} />
          </Field>
          <Field label="Nature de la dette">
            <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as DebtKind })}>
              {DEBT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
            </Select>
          </Field>
          <Field label="Compte / Mode prévu">
            <Select value={f.paymentMethod} onChange={(e) => setF({ ...f, paymentMethod: e.target.value })}>
              {paymentMethods.map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
          </Field>
          <Field label="Montant total dû *">
            <Input type="number" min="0.01" step="any" required value={f.principal} onChange={(e) => setF({ ...f, principal: e.target.value })} />
          </Field>
          <Field label="Déjà remboursé">
            <Input type="number" min="0" step="any" value={f.paidAmount} onChange={(e) => setF({ ...f, paidAmount: e.target.value })} />
          </Field>
          <Field label="Date d’engagement">
            <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label="Échéance de remboursement">
            <Input type="date" value={f.dueDate} onChange={(e) => setF({ ...f, dueDate: e.target.value })} />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function TreasuryFormModal({
  defaultKind,
  paymentMethods,
  onClose,
  onSubmit,
}: {
  defaultKind: 'entrée' | 'sortie';
  paymentMethods: string[];
  onClose: () => void;
  onSubmit: (d: {
    kind: 'entrée' | 'sortie';
    label: string;
    category: string;
    amount: string;
    date: string;
    account: string;
    reference: string;
    notes: string;
  }) => Promise<void>;
}) {
  const [f, setF] = useState({
    kind: defaultKind,
    label: '',
    category: defaultKind === 'entrée' ? 'Solde initial / Apport' : 'Retrait / Prélèvement',
    amount: '',
    date: isoDay(),
    account: paymentMethods[0] || 'Espèces',
    reference: '',
    notes: '',
  });
  const [busy, setBusy] = useState(false);

  return (
    <Modal open title="Mouvement de trésorerie (Caisse / Banque)" onClose={onClose} size="md">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onSubmit(f); } finally { setBusy(false); }
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Type de mouvement">
            <Select
              value={f.kind}
              onChange={(e) => {
                const k = e.target.value as 'entrée' | 'sortie';
                setF({
                  ...f,
                  kind: k,
                  category: k === 'entrée' ? 'Solde initial / Apport' : 'Retrait / Prélèvement',
                });
              }}
            >
              <option value="entrée">Entrée (Apport, solde initial, remboursement reçu)</option>
              <option value="sortie">Sortie (Retrait, prélèvement, versement)</option>
            </Select>
          </Field>
          <Field label="Compte / Caisse">
            <Select value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })}>
              {paymentMethods.map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
          </Field>
          <Field label="Libellé *" className="sm:col-span-2">
            <Input required placeholder="Ex : Solde initial caisse MVola, Apport exploitant…" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />
          </Field>
          <Field label="Montant *">
            <Input type="number" min="0.01" step="any" required value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          </Field>
          <Field label="Date">
            <Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
          </Field>
          <Field label="Catégorie">
            <Input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
          </Field>
          <Field label="Référence">
            <Input placeholder="Optionnel" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function SettleBalanceModal({
  title,
  remaining,
  defaultMethod,
  paymentMethods,
  currency,
  onClose,
  onSubmit,
}: {
  title: string;
  remaining: number;
  defaultMethod: string;
  paymentMethods: string[];
  currency: string;
  onClose: () => void;
  onSubmit: (amount: string, method: string) => Promise<void>;
}) {
  const [amount, setAmount] = useState(String(remaining));
  const [method, setMethod] = useState(defaultMethod);
  const [busy, setBusy] = useState(false);

  return (
    <Modal open title={`Régler : ${title}`} onClose={onClose} size="sm">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onSubmit(amount, method); } finally { setBusy(false); }
        }}
      >
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Reste à payer : <strong className="font-mono text-slate-900 dark:text-slate-100">{formatMoney(remaining, currency)}</strong>
        </p>
        <Field label="Montant du règlement *">
          <Input type="number" min="0.01" max={remaining} step="any" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Compte / Mode de paiement">
          <Select value={method} onChange={(e) => setMethod(e.target.value)}>
            {paymentMethods.map((m) => <option key={m} value={m}>{m}</option>)}
          </Select>
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Validation…' : 'Valider le règlement'}</Button>
        </div>
      </form>
    </Modal>
  );
}
