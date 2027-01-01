import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  can,
  computeFinanceSummary,
  computeKpis,
  countDemoRecords,
  dateFr,
  dateTimeFr,
  formatMoney,
  invoiceDue,
  LEAD_STAGES,
  monthlySeries,
} from '../domain/domain';
import type { MemberRecord, RouteId, WorkspaceState } from '../types';
import { Button, ConfirmModal, KpiCard, SectionCard } from './ui';

export function DashboardView({
  state,
  member,
  onNavigate,
  onQuickQuote,
  onQuickExpense,
  onSeedDemo,
  onClearDemo,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  onNavigate: (r: RouteId) => void;
  onQuickQuote?: () => void;
  onQuickExpense?: () => void;
  onSeedDemo?: () => Promise<void>;
  onClearDemo?: () => Promise<void>;
}) {
  const cur = state.config.currency || 'Ar';
  const k = useMemo(() => computeKpis(state), [state]);
  const fin = useMemo(() => computeFinanceSummary(state), [state]);
  const series = useMemo(() => monthlySeries(state, 6), [state]);
  const delta = k.ventesPrec ? ((k.ventesMois - k.ventesPrec) / k.ventesPrec) * 100 : null;
  const canReadFinance = can(member.role, 'finance', 'r');
  const canWriteFinance = can(member.role, 'finance', 'w');
  const canWriteSales = can(member.role, 'ventes', 'w');
  const canWriteConception = can(member.role, 'conception', 'w');
  const canWriteLicences = can(member.role, 'licences', 'w');
  const canWriteAdmin = can(member.role, 'admin', 'w');
  const demoCount = useMemo(() => countDemoRecords(state), [state]);
  const [confirmClearDemo, setConfirmClearDemo] = React.useState(false);
  const [demoBusy, setDemoBusy] = React.useState(false);

  const funnel = useMemo(
    () =>
      LEAD_STAGES.filter((s) => s !== 'Perdu').map((stage) => ({
        stage,
        count: state.leads.filter((l) => l.stage === stage).length,
      })),
    [state.leads]
  );

  const clientName = (id?: string) => state.clients.find((c) => c.id === id)?.name || '—';

  const alerts: Array<{ text: string; action: () => void; tone: 'bad' | 'warn' }> = [
    ...k.overdueInvoices.map((i) => ({
      text: `Facture ${i.number} impayée (${formatMoney(invoiceDue(state, i), cur)}) · ${clientName(i.clientId)} · échue le ${dateFr(i.dueDate)}`,
      action: () => onNavigate('ventes'),
      tone: 'bad' as const,
    })),
    ...k.expiredQuotes.map((q) => ({
      text: `Devis ${q.number} expiré (${dateFr(q.validUntil)}) · ${clientName(q.clientId)}`,
      action: () => onNavigate('ventes'),
      tone: 'warn' as const,
    })),
    ...k.lateClientProjects.map((p) => ({
      text: `Projet client ${p.name} en retard (échéance ${dateFr(p.deadline)})`,
      action: () => onNavigate('projets'),
      tone: 'bad' as const,
    })),
    ...k.expiringLicenses.map((l) => ({
      text: `Licence ${l.number} (${l.productCode}) expire le ${dateFr(l.expiresAt)}`,
      action: () => onNavigate('licences'),
      tone: 'warn' as const,
    })),
  ];

  const bpSansDevis = state.blueprints.filter(
    (b) => b.status === 'validé client' && !b.quoteId && !state.quotes.some((q) => q.blueprintId === b.id)
  ).length;
  const devisAcceptesSansCmd = state.quotes.filter(
    (q) => q.status === 'accepté' && !state.orders.some((o) => o.quoteId === q.id)
  ).length;
  const recommendedActions: Array<{ label: string; route: RouteId }> = [];
  if (bpSansDevis > 0) recommendedActions.push({ label: `${bpSansDevis} CDC validé(s) à chiffrer en devis`, route: 'conception' });
  if (devisAcceptesSansCmd > 0) recommendedActions.push({ label: `${devisAcceptesSansCmd} devis accepté(s) à commander`, route: 'ventes' });
  if (k.paiementsAttenteCount > 0) recommendedActions.push({ label: `${k.paiementsAttenteCount} paiement(s) à valider`, route: 'ventes' });

  return (
    <div className="space-y-6">
      {/* Bandeau exemples [Démo] effaçables */}
      {canWriteAdmin && (demoCount > 0 || (state.products.length === 0 && (state.expenses || []).length === 0 && onSeedDemo)) && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
          {demoCount > 0 ? (
            <>
              <span className="text-slate-600 dark:text-slate-300">
                <strong className="font-mono text-slate-900 dark:text-slate-100">{demoCount}</strong> donnée(s) d’exemple <span className="font-mono">[Démo]</span> active(s) (applications, publicités ciblées, Cloudflare partagé, ventes, dette et trésorerie).
              </span>
              {onClearDemo && (
                <Button size="sm" variant="danger" disabled={demoBusy} onClick={() => setConfirmClearDemo(true)}>
                  <Trash2 className="h-3.5 w-3.5" /> Effacer [Démo]
                </Button>
              )}
            </>
          ) : (
            <>
              <span className="text-slate-600 dark:text-slate-300">
                Espace vierge : chargez des exemples effaçables pour tester la rentabilité par application et la trésorerie.
              </span>
              {onSeedDemo && (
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
            </>
          )}
        </div>
      )}

      {/* Chaîne Studio A→Z compacte */}
      <SectionCard
        title="Parcours Studio A → Z"
        subtitle="Prospection, conception, production, applications, facturation et licences Cloud en un coup d’œil"
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            {canWriteConception && (
              <Button size="sm" variant="secondary" onClick={() => onNavigate('conception')}>
                <Plus className="h-3.5 w-3.5" /> CDC
              </Button>
            )}
            {canWriteSales && onQuickQuote && (
              <Button size="sm" variant="secondary" onClick={onQuickQuote}>
                <Plus className="h-3.5 w-3.5" /> Devis
              </Button>
            )}
            {canWriteFinance && onQuickExpense && (
              <Button size="sm" variant="secondary" onClick={onQuickExpense}>
                <Plus className="h-3.5 w-3.5" /> Charge app
              </Button>
            )}
            {canWriteLicences && (
              <Button size="sm" variant="primary" onClick={() => onNavigate('licences')}>
                <Plus className="h-3.5 w-3.5" /> Licence
              </Button>
            )}
          </div>
        }
      >
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          {[
            {
              label: '1. Prospects',
              hint: `${state.clients.filter((c) => !c.archived).length} clients actifs`,
              count: state.leads.filter((l) => !l.clientId).length,
              route: 'crm' as RouteId,
              accent: 'border-sky-200/80 hover:border-sky-400 dark:border-sky-900/60',
              text: 'text-sky-700 dark:text-sky-300',
            },
            {
              label: '2. Conceptions',
              hint: 'Cahiers des charges',
              count: state.blueprints.length,
              route: 'conception' as RouteId,
              accent: 'border-violet-200/80 hover:border-violet-400 dark:border-violet-900/60',
              text: 'text-violet-700 dark:text-violet-300',
            },
            {
              label: '3. Projets',
              hint: k.projetsRetard ? `${k.projetsRetard} en retard` : 'Dans les délais',
              count: k.projetsProduction,
              route: 'projets' as RouteId,
              accent: 'border-indigo-200/80 hover:border-indigo-400 dark:border-indigo-900/60',
              text: 'text-indigo-700 dark:text-indigo-300',
            },
            {
              label: '4. Applications',
              hint: `${k.ticketsOuverts} ticket(s) SAV`,
              count: k.appsCommercialisees,
              route: 'catalogue' as RouteId,
              accent: 'border-cyan-200/80 hover:border-cyan-400 dark:border-cyan-900/60',
              text: 'text-cyan-700 dark:text-cyan-300',
            },
            {
              label: '5. Facturation',
              hint: `${k.commandesEnCours} cmd · ${k.paiementsAttenteCount} pmt`,
              count: k.devisAttente,
              route: 'ventes' as RouteId,
              accent: 'border-amber-200/80 hover:border-amber-400 dark:border-amber-900/60',
              text: 'text-amber-700 dark:text-amber-300',
            },
            {
              label: '6. Licences Cloud',
              hint: k.licencesExpirant ? `${k.licencesExpirant} exp. (30j)` : `${k.licencesCollab} collab.`,
              count: k.licencesActives,
              route: 'licences' as RouteId,
              accent: 'border-emerald-200/80 hover:border-emerald-400 dark:border-emerald-900/60',
              text: 'text-emerald-700 dark:text-emerald-300',
            },
          ].map((step) => (
            <button
              key={step.label}
              type="button"
              onClick={() => onNavigate(step.route)}
              className={`rounded-xl border bg-slate-50/70 px-3 py-2.5 text-left transition-colors dark:bg-slate-800/40 ${step.accent}`}
            >
              <div className={`text-[11px] font-semibold ${step.text}`}>{step.label}</div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">{step.count}</div>
              <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">{step.hint}</div>
            </button>
          ))}
        </div>

        {recommendedActions.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">À traiter :</span>
            {recommendedActions.map((act) => (
              <button
                key={act.label}
                type="button"
                onClick={() => onNavigate(act.route)}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:text-blue-300"
              >
                {act.label} →
              </button>
            ))}
          </div>
        )}
      </SectionCard>

      {/* Strip unique de 4 KPIs financiers / commerciaux */}
      {canReadFinance ? (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <KpiCard
            label="Chiffre d’affaires net"
            value={formatMoney(k.ca, cur)}
            sub={`Encaissé : ${formatMoney(k.encaisse, cur)} · Ce mois : ${formatMoney(k.ventesMois, cur)}`}
            formula="CA net = Σ Factures émises − Σ Avoirs clients"
            formulaNote="Cumul de toutes les factures nettes d’avoirs."
            clickHint="Analyses BI →"
            onClick={() => onNavigate('reporting')}
          />
          <KpiCard
            label="Trésorerie disponible"
            value={formatMoney(fin.tresorerieTotale, cur)}
            sub={`Entrées ${formatMoney(fin.tresorerieEntrees, cur)} · Sorties ${formatMoney(fin.tresorerieSorties, cur)}`}
            tone={fin.tresorerieTotale >= 0 ? 'ok' : 'bad'}
            formula="Trésorerie = (Encaissements + Entrées caisse) − (Charges payées + Dettes remboursées + Sorties)"
            formulaNote="Solde réel cumulé multi-comptes (MVola, Virement, Espèces)."
            clickHint="Trésorerie →"
            onClick={() => onNavigate('finance')}
          />
          <KpiCard
            label="Résultat net"
            value={formatMoney(fin.resultatExploitation, cur)}
            sub={`Charges ${formatMoney(fin.chargesTotales, cur)} · Marge ${fin.margeNettePct} %`}
            tone={fin.resultatExploitation >= 0 ? 'ok' : 'bad'}
            formula="Résultat net = CA facturé net − Charges totales ; Marge % = (Résultat ÷ CA net) × 100"
            formulaNote="Inclut les charges par application et les charges partagées."
            clickHint="Finance →"
            onClick={() => onNavigate('finance')}
          />
          <KpiCard
            label="Créances / Dettes"
            value={`${formatMoney(fin.creancesClients, cur)} / ${formatMoney(fin.dettesTotales, cur)}`}
            sub={k.impayes > 0 ? `Dont impayés échus : ${formatMoney(k.impayes, cur)}` : `Situation nette : ${formatMoney(fin.situationNetteCourante, cur)}`}
            tone={k.impayes > 0 || fin.dettesTotales > fin.creancesClients + fin.tresorerieTotale ? 'warn' : 'neutral'}
            formula="Position nette = Trésorerie + Créances clients − (Charges à payer + Emprunts/Dettes)"
            clickHint="Détails →"
            onClick={() => onNavigate('finance')}
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4">
          <KpiCard
            label="Chiffre d’affaires net"
            value={formatMoney(k.ca, cur)}
            sub="Factures émises moins avoirs"
            formula="CA net = Σ Factures émises − Σ Avoirs"
            onClick={() => onNavigate('reporting')}
          />
          <KpiCard
            label="Ventes du mois"
            value={formatMoney(k.ventesMois, cur)}
            sub={delta === null ? 'Aucune donnée le mois précédent' : `${delta >= 0 ? '+' : ''}${delta.toFixed(1)} % vs mois précédent`}
            formula="Variation % = ((Ventes mois courant − Ventes M−1) ÷ Ventes M−1) × 100"
            onClick={() => onNavigate('ventes')}
          />
          <KpiCard
            label="Encaissements confirmés"
            value={formatMoney(k.encaisse, cur)}
            sub={`Ce mois : ${formatMoney(k.encaisseMois, cur)}`}
            tone="ok"
            formula="Total des paiements clients validés (statut confirmé)."
            onClick={() => onNavigate('ventes')}
          />
          <KpiCard
            label="Impayés (échéance dépassée)"
            value={formatMoney(k.impayes, cur)}
            sub={`Créances totales : ${formatMoney(k.creances, cur)}`}
            tone={k.impayes > 0 ? 'bad' : k.creances > 0 ? 'warn' : 'neutral'}
            formula="Reste dû = Max(0, Facture − Avoirs − Paiements confirmés) dont échéance < aujourd’hui"
            onClick={() => onNavigate('ventes')}
          />
        </div>
      )}

      {/* Graphique + Pipeline commercial */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <SectionCard
          title="Facturation vs Encaissements (6 mois)"
          subtitle="Montants facturés nets comparés aux paiements confirmés"
          className="lg:col-span-2"
          action={
            can(member.role, 'reporting', 'r') ? (
              <Button size="sm" variant="ghost" onClick={() => onNavigate('reporting')}>
                Analyses BI →
              </Button>
            ) : undefined
          }
        >
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} width={70} />
                <Tooltip
                  formatter={(v) => formatMoney(Number(v), cur)}
                  contentStyle={{ borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }}
                />
                <Bar dataKey="facturé" name="Facturé net" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="encaissé" name="Encaissé" fill="#16a34a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </SectionCard>

        <SectionCard
          title="Pipeline commercial"
          subtitle={`Conversion prospect → client : ${k.conversionRate} %`}
        >
          <div className="space-y-1.5">
            {funnel.map((row) => {
              const max = Math.max(1, ...funnel.map((f) => f.count));
              return (
                <button
                  key={row.stage}
                  type="button"
                  onClick={() => onNavigate('crm')}
                  className="block w-full rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-300">{row.stage}</span>
                    <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">{row.count}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-blue-600 dark:bg-blue-500"
                      style={{ width: `${(row.count / max) * 100}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
          {k.latePersonalProjects.length > 0 && (
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              Note : {k.latePersonalProjects.length} projet(s) interne(s) hors échéance ne sont pas comptés dans les retards clients.
            </p>
          )}
        </SectionCard>
      </div>

      {/* Alertes + Dernières opérations */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <SectionCard
          title="Alertes actives"
          subtitle="Échéances clients, devis expirés, licences à renouveler"
          summary={`${alerts.length} alerte(s)`}
          collapsible
        >
          {alerts.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {alerts.slice(0, 8).map((a, i) => (
                <li key={i} className="py-2.5">
                  <button
                    type="button"
                    onClick={a.action}
                    className={`text-left text-sm hover:underline ${
                      a.tone === 'bad' ? 'text-rose-700 dark:text-rose-400' : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {a.text}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">Aucune alerte en cours.</p>
          )}
        </SectionCard>

        <SectionCard
          title="Dernières opérations"
          subtitle="Extrait du journal d’audit immuable"
          summary={`${state.audit.length} entrée(s)`}
          collapsible
          action={
            can(member.role, 'journal', 'r') ? (
              <Button size="sm" variant="ghost" onClick={() => onNavigate('journal')}>
                Voir tout
              </Button>
            ) : undefined
          }
        >
          {state.audit.length ? (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {state.audit.slice(0, 6).map((a) => (
                <li key={a.id} className="py-2 text-sm">
                  <div className="text-slate-800 dark:text-slate-200">
                    <span className="font-medium">{a.action}</span> — {a.label}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {a.user} · {a.role} · {dateTimeFr(a.at)}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500 dark:text-slate-400">Aucune opération visible pour votre profil.</p>
          )}
        </SectionCard>
      </div>

      {onClearDemo && (
        <ConfirmModal
          open={confirmClearDemo}
          title="Effacer les données [Démo]"
          message={`Supprimer définitivement les ${demoCount} enregistrement(s) d’exemple [Démo] ? Vos vrais dossiers, clients, charges et licences restent intacts.`}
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
