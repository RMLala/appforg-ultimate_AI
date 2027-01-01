import React, { useMemo, useState } from 'react';
import {
  Download,
  KeyRound,
  Layers,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  agingReceivables,
  buildCsv,
  computeFinanceSummary,
  computeKpis,
  downloadTextFile,
  formatMoney,
  invoiceDue,
  invoiceNet,
  invoicePaid,
  isoDay,
  LICENSE_PLAN_LABELS,
  monthLabelFr,
  monthlySeries,
  pad2,
  round2,
} from '../domain/domain';
import type { RouteId, WorkspaceState } from '../types';
import { Button, FormulaTooltip, KpiCard, SectionCard } from './ui';

const PLAN_COLORS = ['#2563eb', '#10b981', '#8b5cf6', '#f59e0b', '#0ea5e9', '#ec4899'];
const METHOD_COLORS = ['#059669', '#2563eb', '#7c3aed', '#d97706', '#0891b2', '#e11d48'];

export function ReportingView({
  state,
  onNavigate,
  onSelectFinanceTab,
}: {
  state: WorkspaceState;
  onNavigate?: (r: RouteId) => void;
  onSelectFinanceTab?: (tab: 'resultat' | 'charges' | 'tresorerie' | 'creances_dettes') => void;
}) {
  const cur = state.config.currency || 'Ar';
  const [periodFilter, setPeriodFilter] = useState<'1m' | '2m' | '3m' | '6m' | '12m' | '24m' | 'ytd' | 'all' | 'custom'>('12m');
  const [customStart, setCustomStart] = useState(isoDay().slice(0, 7));
  const [customEnd, setCustomEnd] = useState(isoDay().slice(0, 7));

  const kpis = useMemo(() => computeKpis(state), [state]);

  const rangeBounds = useMemo(() => {
    const now = new Date();
    const today = isoDay(now);
    if (periodFilter === 'all') return { startDay: '', endDay: '' };
    if (periodFilter === 'ytd') return { startDay: `${now.getFullYear()}-01-01`, endDay: today };
    if (periodFilter === 'custom') {
      const s = customStart && customEnd && customStart <= customEnd ? `${customStart}-01` : '';
      const e = customStart && customEnd && customStart <= customEnd ? `${customEnd}-31` : '';
      return { startDay: s, endDay: e };
    }
    const monthsMap: Record<'1m' | '2m' | '3m' | '6m' | '12m' | '24m', number> = {
      '1m': 1,
      '2m': 2,
      '3m': 3,
      '6m': 6,
      '12m': 12,
      '24m': 24,
    };
    const count = monthsMap[periodFilter] ?? 12;
    const startDate = new Date(now.getFullYear(), now.getMonth() - (count - 1), 1);
    return {
      startDay: `${startDate.getFullYear()}-${pad2(startDate.getMonth() + 1)}-01`,
      endDay: today,
    };
  }, [periodFilter, customStart, customEnd]);

  const inPeriod = (day?: string) => {
    const d = (day || '').slice(0, 10);
    if (!rangeBounds.startDay && !rangeBounds.endDay) return true;
    if (!d) return false;
    if (rangeBounds.startDay && d < rangeBounds.startDay) return false;
    if (rangeBounds.endDay && d > rangeBounds.endDay) return false;
    return true;
  };

  const series = useMemo(() => {
    const now = new Date();
    let count = 12;
    if (periodFilter === '1m') count = 1;
    if (periodFilter === '2m') count = 2;
    if (periodFilter === '3m') count = 3;
    if (periodFilter === '6m') count = 6;
    if (periodFilter === '12m') count = 12;
    if (periodFilter === '24m') count = 24;
    if (periodFilter === 'ytd') {
      count = Math.max(1, now.getMonth() + 1);
    }
    if (periodFilter === 'all') count = 60;

    if (periodFilter === 'custom' && customStart && customEnd && customStart <= customEnd) {
      const months: string[] = [];
      let [y, m] = customStart.split('-').map(Number);
      const [endY, endM] = customEnd.split('-').map(Number);
      while (y < endY || (y === endY && m <= endM)) {
        months.push(`${y}-${pad2(m)}`);
        m++;
        if (m > 12) {
          m = 1;
          y++;
        }
        if (months.length > 120) break;
      }
      return months.map((mStr) => {
        const facturé = round2(state.invoices.filter((i) => i.issuedAt.startsWith(mStr)).reduce((s, i) => s + invoiceNet(state, i), 0));
        const encaissé = round2(
          state.payments
            .filter((p) => p.status === 'confirmé' && (p.confirmedAt || '').startsWith(mStr))
            .reduce((s, p) => s + p.amount, 0)
        );
        return { month: mStr, label: monthLabelFr(mStr), facturé, encaissé };
      });
    }

    return monthlySeries(state, count);
  }, [state, periodFilter, customStart, customEnd]);

  const periodInvoices = useMemo(() => state.invoices.filter((i) => inPeriod(i.issuedAt)), [state.invoices, rangeBounds]);
  const periodPayments = useMemo(
    () => state.payments.filter((p) => p.status === 'confirmé' && inPeriod(p.confirmedAt || p.createdDay)),
    [state.payments, rangeBounds]
  );
  const periodCa = useMemo(() => round2(periodInvoices.reduce((s, i) => s + invoiceNet(state, i), 0)), [state, periodInvoices]);
  const periodEncaisse = useMemo(() => round2(periodPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0)), [periodPayments]);
  const periodFin = useMemo(() => computeFinanceSummary(state, rangeBounds), [state, rangeBounds]);
  const globalFin = useMemo(() => computeFinanceSummary(state), [state]);
  const aging = useMemo(() => agingReceivables(state), [state]);

  const collectionRate = periodCa > 0 ? Math.min(100, Math.round((periodEncaisse / periodCa) * 100)) : 0;

  const pipelineValue = useMemo(
    () =>
      round2(
        state.leads
          .filter((l) => !l.clientId && l.stage !== 'Perdu' && inPeriod(l.createdDay))
          .reduce((acc, l) => acc + (Number(l.estimatedValue) || 0), 0)
      ),
    [state.leads, rangeBounds]
  );

  const byPlan = useMemo(() => {
    const map = new Map<string, number>();
    for (const lic of state.licenses) {
      if (lic.status === 'révoquée') continue;
      if (periodFilter !== 'all' && !inPeriod(lic.issuedAt)) continue;
      const label = LICENSE_PLAN_LABELS[lic.type] || lic.type;
      map.set(label, (map.get(label) || 0) + 1);
    }
    return [...map.entries()]
      .map(([name, value], idx) => ({ name, value, color: PLAN_COLORS[idx % PLAN_COLORS.length] }))
      .sort((a, b) => b.value - a.value);
  }, [state.licenses, periodFilter, rangeBounds]);

  const byPaymentMethod = useMemo(() => {
    const map = new Map<string, { method: string; total: number; count: number }>();
    for (const p of periodPayments) {
      const key = p.method || 'Autre';
      const curRow = map.get(key) || { method: key, total: 0, count: 0 };
      curRow.total = round2(curRow.total + (Number(p.amount) || 0));
      curRow.count += 1;
      map.set(key, curRow);
    }
    return [...map.values()]
      .sort((a, b) => b.total - a.total)
      .map((item, idx) => ({ ...item, color: METHOD_COLORS[idx % METHOD_COLORS.length] }));
  }, [periodPayments]);

  const byClient = useMemo(() => {
    const map = new Map<string, { name: string; invoiced: number; paid: number; due: number; licenses: number }>();
    for (const c of state.clients) {
      map.set(c.id, { name: c.name, invoiced: 0, paid: 0, due: 0, licenses: 0 });
    }
    for (const inv of periodInvoices) {
      const row = map.get(inv.clientId) || { name: 'Client supprimé', invoiced: 0, paid: 0, due: 0, licenses: 0 };
      row.invoiced = round2(row.invoiced + invoiceNet(state, inv));
      row.paid = round2(row.paid + invoicePaid(state, inv.id));
      row.due = round2(row.due + invoiceDue(state, inv));
      map.set(inv.clientId, row);
    }
    for (const l of state.licenses) {
      const row = map.get(l.clientId);
      if (row && l.status === 'active') row.licenses += 1;
    }
    return [...map.values()]
      .filter((r) => r.invoiced > 0 || r.licenses > 0)
      .sort((a, b) => b.invoiced - a.invoiced);
  }, [state, periodInvoices]);

  const byProduct = useMemo(() => {
    const map = new Map<
      string,
      { code: string; name: string; revenue: number; activeLicenses: number; collabLicenses: number; cloudEnabled: boolean }
    >();
    for (const p of state.products) {
      map.set(p.id, {
        code: p.identifiant,
        name: p.name,
        revenue: 0,
        activeLicenses: 0,
        collabLicenses: 0,
        cloudEnabled: p.cloudEnabled,
      });
    }
    for (const o of state.orders) {
      if (!inPeriod(o.createdDay)) continue;
      for (const l of o.lines) {
        if (!l.productId) continue;
        const row = map.get(l.productId);
        if (row) row.revenue = round2(row.revenue + (Number(l.total) || 0));
      }
    }
    for (const lic of state.licenses) {
      const row = map.get(lic.productId);
      if (row && lic.status === 'active') {
        row.activeLicenses += 1;
        if (lic.licenseMode === 'collaborative') row.collabLicenses += 1;
      }
    }
    return [...map.values()].sort((a, b) => b.revenue - a.revenue || b.activeLicenses - a.activeLicenses);
  }, [state, rangeBounds]);

  const maxClientInvoiced = Math.max(1, ...byClient.map((c) => c.invoiced));
  const totalAging = Math.max(1, round2(aging.current + aging.d1_30 + aging.d31_60 + aging.d60p));
  const totalPlans = byPlan.reduce((s, p) => s + p.value, 0);

  const exportAllCsv = () => {
    const csv = buildCsv(
      ['Mois', 'Facturé net', 'Encaissé confirmé', 'Écart'],
      series.map((s) => [s.month, s.facturé, s.encaissé, round2(s.facturé - s.encaissé)])
    );
    downloadTextFile(`statistiques-mensuel-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  const exportClientsCsv = () => {
    const csv = buildCsv(
      ['Client', 'Facturé net', 'Encaissé', 'Reste dû', 'Licences actives'],
      byClient.map((r) => [r.name, r.invoiced, r.paid, r.due, r.licenses])
    );
    downloadTextFile(`statistiques-clients-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900">
        <div className="w-full min-w-0 sm:w-auto sm:flex-1 sm:basis-[220px]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Statistiques et Business Intelligence
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Analyse financière, recouvrement, pipeline commercial et parc licences AppForge V3
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {/* Mobile dropdown selector */}
          <div className="w-full sm:hidden">
            <select
              aria-label="Période d’analyse"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value as typeof periodFilter)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <option value="1m">Période : 1 mois</option>
              <option value="2m">Période : 2 mois</option>
              <option value="3m">Période : 3 mois</option>
              <option value="6m">Période : 6 mois</option>
              <option value="12m">Période : 12 mois (1 an)</option>
              <option value="24m">Période : 24 mois (2 ans)</option>
              <option value="ytd">Période : Année en cours</option>
              <option value="all">Période : Tout l’historique</option>
              <option value="custom">Période : Dates personnalisées…</option>
            </select>
          </div>

          {/* Desktop segmented buttons */}
          <div className="hidden sm:inline-flex flex-wrap rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
            {(
              [
                { id: '1m', label: '1 mois' },
                { id: '2m', label: '2 mois' },
                { id: '3m', label: '3 mois' },
                { id: '6m', label: '6 mois' },
                { id: '12m', label: '12 mois' },
                { id: '24m', label: '24 mois' },
                { id: 'ytd', label: 'Année' },
                { id: 'all', label: 'Tout' },
                { id: 'custom', label: 'Personnalisé' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodFilter(p.id)}
                className={`rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                  periodFilter === p.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Custom Date Range Pickers */}
          {periodFilter === 'custom' && (
            <div className="flex w-full flex-wrap items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-1.5 text-xs sm:w-auto sm:py-1 dark:border-blue-900 dark:bg-blue-950/40">
              <span className="font-medium text-blue-900 dark:text-blue-300">Du</span>
              <input
                type="month"
                aria-label="Mois de début"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-800 sm:w-auto sm:flex-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
              <span className="font-medium text-blue-900 dark:text-blue-300">Au</span>
              <input
                type="month"
                aria-label="Mois de fin"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-xs text-slate-800 sm:w-auto sm:flex-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              />
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={exportAllCsv}>
              <Download className="h-3.5 w-3.5" /> CSV mensuel
            </Button>
            <Button variant="secondary" size="sm" onClick={exportClientsCsv}>
              <Download className="h-3.5 w-3.5" /> CSV clients
            </Button>
          </div>
        </div>
      </div>

      {/* Clickable KPI Cards with Formula Tooltips */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-4">
        <div className="relative rounded-xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 via-white to-sky-50/60 transition-colors hover:border-blue-400 dark:border-blue-900/60 dark:from-blue-950/40 dark:via-slate-900 dark:to-sky-950/30">
          <button
            type="button"
            onClick={() => onNavigate?.('ventes')}
            className="block h-full w-full cursor-pointer rounded-xl p-2.5 text-left active:bg-blue-100/40 sm:p-4 dark:active:bg-blue-900/20"
          >
            <div className="flex items-start justify-between gap-1.5 pr-6 sm:gap-2 sm:pr-7">
              <div className="min-w-0">
                <div className="text-[11px] font-medium leading-tight text-blue-800 sm:text-xs dark:text-blue-300">
                  {periodFilter === 'all' ? 'CA net' : 'CA net (période)'}
                </div>
                <div className="mt-1 truncate font-mono text-sm font-bold tabular-nums text-slate-900 sm:mt-1.5 sm:text-xl dark:text-white">
                  {formatMoney(periodCa, cur)}
                </div>
              </div>
              <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600 text-white sm:flex">
                <TrendingUp className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-slate-600 sm:mt-2.5 sm:text-[11px] dark:text-slate-400">
              <span className="truncate">Mois : {formatMoney(kpis.ventesMois, cur)}</span>
              <span className="hidden shrink-0 font-mono font-semibold text-blue-700 sm:inline dark:text-blue-300">{periodInvoices.length} fact. →</span>
            </div>
          </button>
          <div className="absolute top-1.5 right-1.5 z-10 sm:top-2.5 sm:right-2.5">
            <FormulaTooltip
              title="CA net (période)"
              formula="CA net = Σ (Factures de la période − Avoirs associés)"
              note="Cliquez sur la carte pour ouvrir Ventes et Facturation."
            />
          </div>
        </div>

        <div className="relative rounded-xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/60 transition-colors hover:border-emerald-400 dark:border-emerald-900/60 dark:from-emerald-950/40 dark:via-slate-900 dark:to-teal-950/30">
          <button
            type="button"
            onClick={() => (onSelectFinanceTab ? onSelectFinanceTab('tresorerie') : onNavigate?.('ventes'))}
            className="block h-full w-full cursor-pointer rounded-xl p-2.5 text-left active:bg-emerald-100/40 sm:p-4 dark:active:bg-emerald-900/20"
          >
            <div className="flex items-start justify-between gap-1.5 pr-6 sm:gap-2 sm:pr-7">
              <div className="min-w-0">
                <div className="text-[11px] font-medium leading-tight text-emerald-800 sm:text-xs dark:text-emerald-300">
                  {periodFilter === 'all' ? 'Encaissements' : 'Encaiss. (période)'}
                </div>
                <div className="mt-1 truncate font-mono text-sm font-bold tabular-nums text-emerald-700 sm:mt-1.5 sm:text-xl dark:text-emerald-300">
                  {formatMoney(periodEncaisse, cur)}
                </div>
              </div>
              <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white sm:flex">
                <Wallet className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-slate-600 sm:mt-2.5 sm:text-[11px] dark:text-slate-400">
              <span className="truncate">Recouvrement</span>
              <span className="shrink-0 font-mono font-semibold text-emerald-700 dark:text-emerald-300">{collectionRate} %</span>
            </div>
          </button>
          <div className="absolute top-1.5 right-1.5 z-10 sm:top-2.5 sm:right-2.5">
            <FormulaTooltip
              title="Encaissements et Recouvrement"
              formula="Taux = (Paiements confirmés ÷ CA facturé net) × 100"
              note="Seuls les paiements au statut confirmé entrent en trésorerie."
            />
          </div>
        </div>

        <div className="relative rounded-xl border border-violet-200/80 bg-gradient-to-br from-violet-50/90 via-white to-indigo-50/60 transition-colors hover:border-violet-400 dark:border-violet-900/60 dark:from-violet-950/40 dark:via-slate-900 dark:to-indigo-950/30">
          <button
            type="button"
            onClick={() => onNavigate?.('crm')}
            className="block h-full w-full cursor-pointer rounded-xl p-2.5 text-left active:bg-violet-100/40 sm:p-4 dark:active:bg-violet-900/20"
          >
            <div className="flex items-start justify-between gap-1.5 pr-6 sm:gap-2 sm:pr-7">
              <div className="min-w-0">
                <div className="text-[11px] font-medium leading-tight text-violet-800 sm:text-xs dark:text-violet-300">Pipeline prospects</div>
                <div className="mt-1 truncate font-mono text-sm font-bold tabular-nums text-violet-800 sm:mt-1.5 sm:text-xl dark:text-violet-200">
                  {formatMoney(pipelineValue, cur)}
                </div>
              </div>
              <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white sm:flex">
                <Layers className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-slate-600 sm:mt-2.5 sm:text-[11px] dark:text-slate-400">
              <span className="truncate">{state.blueprints.length} conception(s)</span>
              <span className="shrink-0 font-mono font-semibold text-violet-700 dark:text-violet-300">{kpis.conversionRate} %</span>
            </div>
          </button>
          <div className="absolute top-1.5 right-1.5 z-10 sm:top-2.5 sm:right-2.5">
            <FormulaTooltip
              title="Pipeline commercial"
              formula="Pipeline = Σ Valeurs estimées des prospects ouverts ; Conv. = (Gagnés ÷ Total prospects) × 100"
            />
          </div>
        </div>

        <div className="relative rounded-xl border border-amber-200/80 bg-gradient-to-br from-amber-50/90 via-white to-orange-50/60 transition-colors hover:border-amber-400 dark:border-amber-900/60 dark:from-amber-950/40 dark:via-slate-900 dark:to-orange-950/30">
          <button
            type="button"
            onClick={() => onNavigate?.('licences')}
            className="block h-full w-full cursor-pointer rounded-xl p-2.5 text-left active:bg-amber-100/40 sm:p-4 dark:active:bg-amber-900/20"
          >
            <div className="flex items-start justify-between gap-1.5 pr-6 sm:gap-2 sm:pr-7">
              <div className="min-w-0">
                <div className="text-[11px] font-medium leading-tight text-amber-800 sm:text-xs dark:text-amber-300">Licences V3</div>
                <div className="mt-1 truncate font-mono text-sm font-bold tabular-nums text-amber-800 sm:mt-1.5 sm:text-xl dark:text-amber-200">
                  {kpis.licencesActives} actives
                </div>
              </div>
              <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-600 text-white sm:flex">
                <KeyRound className="h-4 w-4" />
              </div>
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-1 text-[10px] text-slate-600 sm:mt-2.5 sm:text-[11px] dark:text-slate-400">
              <span className="truncate">{kpis.licencesCollab} collab.</span>
              <span className="shrink-0 font-mono font-semibold text-amber-700 dark:text-amber-300">
                {kpis.licencesExpirant} exp.
              </span>
            </div>
          </button>
          <div className="absolute top-1.5 right-1.5 z-10 sm:top-2.5 sm:right-2.5">
            <FormulaTooltip
              title="Parc Licences V3"
              formula="Compte des licences au statut active · Alerte sur expirations ≤ 30 jours"
            />
          </div>
        </div>
      </div>

      {/* Finance and Operating Result Strip (all clickable + formulas) */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
        <KpiCard
          label="Charges (période)"
          value={formatMoney(periodFin.chargesTotales, cur)}
          sub={`Payées : ${formatMoney(periodFin.chargesPayees, cur)}`}
          tone={periodFin.chargesAPayer > 0 ? 'warn' : 'bad'}
          formula="Charges = Σ Dépenses engagées sur la période (directes + partagées)"
          clickHint="Charges →"
          onClick={() => (onSelectFinanceTab ? onSelectFinanceTab('charges') : onNavigate?.('finance'))}
        />
        <KpiCard
          label="Résultat net (période)"
          value={formatMoney(periodFin.resultatExploitation, cur)}
          sub={`Marge nette : ${periodFin.margeNettePct} %`}
          tone={periodFin.resultatExploitation >= 0 ? 'ok' : 'bad'}
          formula="Résultat net = CA facturé net − Charges ; Marge = (Résultat ÷ CA) × 100"
          clickHint="Résultat →"
          onClick={() => (onSelectFinanceTab ? onSelectFinanceTab('resultat') : onNavigate?.('finance'))}
        />
        <KpiCard
          label="Trésorerie globale"
          value={formatMoney(globalFin.tresorerieTotale, cur)}
          sub={`Situation nette : ${formatMoney(globalFin.situationNetteCourante, cur)}`}
          tone={globalFin.tresorerieTotale >= 0 ? 'ok' : 'bad'}
          formula="Tréso = Encaissements + Entrées caisse − Charges payées − Dettes payées − Sorties"
          clickHint="Trésorerie →"
          onClick={() => (onSelectFinanceTab ? onSelectFinanceTab('tresorerie') : onNavigate?.('finance'))}
        />
        <KpiCard
          label="Dettes et charges à payer"
          value={formatMoney(globalFin.dettesTotales, cur)}
          sub={`Créances clients : ${formatMoney(globalFin.creancesClients, cur)}`}
          tone={globalFin.dettesTotales > 0 ? 'warn' : 'neutral'}
          formula="Dettes = Σ Reste sur charges non soldées + Σ Reste sur emprunts/fournisseurs"
          clickHint="Créances →"
          onClick={() => (onSelectFinanceTab ? onSelectFinanceTab('creances_dettes') : onNavigate?.('finance'))}
        />
      </div>

      {/* Main Analytics Row: Revenue Area Chart + Licenses Donut */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <SectionCard
          title={`Dynamique Chiffre d’affaires vs Encaissements (${
            periodFilter === '1m'
              ? '1 mois'
              : periodFilter === '2m'
                ? '2 mois'
                : periodFilter === '3m'
                  ? '3 mois'
                  : periodFilter === '6m'
                    ? '6 mois'
                    : periodFilter === '12m'
                      ? '12 mois'
                      : periodFilter === '24m'
                        ? '24 mois'
                        : periodFilter === 'ytd'
                          ? 'Année en cours'
                          : periodFilter === 'custom'
                            ? `Du ${customStart} au ${customEnd}`
                            : 'Période complète'
          })`}
          subtitle="Courbes de facturation nette (Cobalt) et d’encaissements confirmés (Émeraude)."
          className="xl:col-span-2"
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="biFactureGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                  </linearGradient>
                  <linearGradient id="biEncaisseGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.28)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={72} />
                <Tooltip
                  formatter={(value) => formatMoney(Number(value), cur)}
                  contentStyle={{ borderRadius: 10, border: '1px solid #cbd5e1', fontSize: 12 }}
                />
                <Area
                  type="monotone"
                  dataKey="facturé"
                  name="Facturé net"
                  stroke="#2563eb"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#biFactureGrad)"
                />
                <Area
                  type="monotone"
                  dataKey="encaissé"
                  name="Encaissé confirmé"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  fillOpacity={1}
                  fill="url(#biEncaisseGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-medium">Mois</th>
                  <th className="py-2 px-3 text-right font-medium">Facturé net</th>
                  <th className="py-2 px-3 text-right font-medium">Encaissé</th>
                  <th className="py-2 pl-3 text-right font-medium">Écart</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {series.map((row) => (
                  <tr key={row.month}>
                    <td className="py-1.5 pr-3 font-mono">{row.month}</td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-300">
                      {formatMoney(row.facturé, cur)}
                    </td>
                    <td className="py-1.5 px-3 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatMoney(row.encaissé, cur)}
                    </td>
                    <td className="py-1.5 pl-3 text-right font-mono tabular-nums text-slate-500">
                      {formatMoney(round2(row.facturé - row.encaissé), cur)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </SectionCard>

        <SectionCard
          title="Mix des Licences V3"
          subtitle={`${totalPlans} licence(s) active(s) ou en cours par formule commerciale`}
        >
          {byPlan.length === 0 ? (
            <p className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              Aucune licence enregistrée pour générer la répartition.
            </p>
          ) : (
            <div className="space-y-4">
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={byPlan}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={80}
                      paddingAngle={3}
                    >
                      {byPlan.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val) => `${Number(val)} licence(s)`} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                {byPlan.map((item) => {
                  const pct = totalPlans > 0 ? Math.round((item.value / totalPlans) * 100) : 0;
                  return (
                    <div key={item.name} className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                          style={{ backgroundColor: item.color }}
                        />
                        {item.name}
                      </span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {item.value} <span className="text-slate-400">({pct} %)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </SectionCard>
      </div>

      {/* Payment Methods & Visual Receivables Aging */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SectionCard
          title="Encaissements par mode de paiement"
          subtitle="Répartition des paiements validés selon le canal d’encaissement"
        >
          {byPaymentMethod.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Aucun paiement confirmé pour le moment.
            </p>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byPaymentMethod} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                  <XAxis type="number" tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis dataKey="method" type="category" width={110} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip formatter={(val) => formatMoney(Number(val), cur)} />
                  <Bar dataKey="total" name="Montant encaissé" radius={[0, 6, 6, 0]}>
                    {byPaymentMethod.map((entry) => (
                      <Cell key={entry.method} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Balance âgée des créances"
          subtitle="Suivi chromatique des montants restant dus par tranche de retard"
        >
          <div className="space-y-3.5 py-2">
            {[
              { label: 'À échoir (dans les délais)', val: aging.current, barClass: 'bg-blue-600', textClass: 'text-blue-700 dark:text-blue-300' },
              { label: 'Retard 1 à 30 jours', val: aging.d1_30, barClass: 'bg-amber-500', textClass: 'text-amber-700 dark:text-amber-300' },
              { label: 'Retard 31 à 60 jours', val: aging.d31_60, barClass: 'bg-orange-500', textClass: 'text-orange-700 dark:text-orange-300' },
              { label: 'Retard critique +60 jours', val: aging.d60p, barClass: 'bg-rose-600', textClass: 'text-rose-700 dark:text-rose-400' },
            ].map((bucket) => {
              const widthPct = Math.round((bucket.val / totalAging) * 100);
              return (
                <div key={bucket.label}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">{bucket.label}</span>
                    <span className={`font-mono font-semibold tabular-nums ${bucket.textClass}`}>
                      {formatMoney(bucket.val, cur)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all ${bucket.barClass}`}
                      style={{ width: `${Math.max(bucket.val > 0 ? 3 : 0, widthPct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            <span className="text-slate-500 dark:text-slate-400">Total des créances en cours</span>
            <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMoney(kpis.creances, cur)}
            </span>
          </div>
        </SectionCard>
      </div>

      {/* Detailed Tables: By Client & By Application */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <SectionCard
          title="Chiffre d’affaires par client"
          summary={`${byClient.length} client(s)`}
          collapsible
        >
          {byClient.length === 0 ? (
            <p className="text-xs text-slate-500">Aucune donnée client facturée.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-2 font-medium">Client</th>
                    <th className="py-2 px-2 text-right font-medium">Facturé</th>
                    <th className="py-2 px-2 text-right font-medium">Reste dû</th>
                    <th className="py-2 pl-2 text-right font-medium">Lic.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {byClient.slice(0, 15).map((r) => {
                    const share = Math.round((r.invoiced / maxClientInvoiced) * 100);
                    return (
                      <tr key={r.name}>
                        <td className="py-2 pr-2">
                          <div className="font-medium text-slate-800 dark:text-slate-200">{r.name}</div>
                          <div className="mt-1 h-1 w-28 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div className="h-full rounded-full bg-blue-600" style={{ width: `${share}%` }} />
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums">{formatMoney(r.invoiced, cur)}</td>
                        <td className="py-2 px-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                          {formatMoney(Math.max(0, r.due), cur)}
                        </td>
                        <td className="py-2 pl-2 text-right font-mono tabular-nums">{r.licenses}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Performance par application / produit"
          summary={`${byProduct.length} app(s)`}
          collapsible
        >
          {byProduct.length === 0 ? (
            <p className="text-xs text-slate-500">Aucun produit dans le catalogue.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                  <tr>
                    <th className="py-2 pr-2 font-medium">Application</th>
                    <th className="py-2 px-2 text-right font-medium">Commandé</th>
                    <th className="py-2 px-2 text-right font-medium">Lic. actives</th>
                    <th className="py-2 pl-2 text-right font-medium">Collab.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {byProduct.map((p) => (
                    <tr key={p.code}>
                      <td className="py-2 pr-2">
                        <div className="font-medium text-slate-800 dark:text-slate-200">{p.name}</div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {p.code} · {p.cloudEnabled ? 'Cloud R2 actif' : 'Local'}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatMoney(p.revenue, cur)}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">{p.activeLicenses}</td>
                      <td className="py-2 pl-2 text-right font-mono tabular-nums text-violet-700 dark:text-violet-300">
                        {p.collabLicenses}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
