import React, { useMemo, useState } from 'react';
import { ArrowRight, Boxes, Cloud, KeyRound, Plus, SlidersHorizontal } from 'lucide-react';
import {
  can,
  checkProjectStageGuard,
  dateFr,
  DEFAULT_PRODUCT_CATEGORIES,
  formatMoney,
  isoDay,
  normalizeProductCode,
  orderSummary,
  PROJECT_STAGES,
} from '../domain/domain';
import { addCustomProductCategory, getCustomProductCategories } from '../lib/store';
import type { MemberRecord, ProjectRecord, WorkspaceState } from '../types';
import {
  Button,
  EmptyState,
  Field,
  Input,
  Modal,
  SearchBar,
  Select,
  StatusLabel,
  TabBar,
  Textarea,
} from './ui';

export interface RegisterProjectProductInput {
  identifiant: string;
  name: string;
  category: string;
  price: string;
  licenseType: string;
  currentVersion: string;
  cloudEnabled: boolean;
  workspaceEnabled: boolean;
  collaborationEnabled: boolean;
  maxUsers: string;
  maxDevices: string;
  description: string;
  status: 'actif' | 'inactif';
  syncToD1: boolean;
}

export function ProjectsView({
  state,
  member,
  workerConnected = false,
  onCreateProject,
  onUpdateProject,
  onAdvanceProject,
  onRegisterProjectProduct,
  onEmitLicenseForProduct,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  workerConnected?: boolean;
  onCreateProject: (d: {
    name: string;
    personal: boolean;
    clientId?: string;
    orderId?: string;
    deadline?: string;
    assignee?: string;
    notes?: string;
  }) => Promise<boolean>;
  onUpdateProject: (
    id: string,
    patch: { name?: string; clientId?: string; orderId?: string; deadline?: string; assignee?: string; notes?: string }
  ) => Promise<boolean>;
  onAdvanceProject: (id: string, comment: string) => Promise<boolean>;
  onRegisterProjectProduct?: (
    projectId: string,
    data: RegisterProjectProductInput
  ) => Promise<{ productId: string; productCode: string } | null>;
  onEmitLicenseForProduct?: (productId: string) => void;
}) {
  const cur = state.config.currency || 'Ar';
  const canWrite = can(member.role, 'projets', 'w');
  const today = isoDay();

  const [scope, setScope] = useState<'client' | 'personal'>('client');
  const [q, setQ] = useState('');
  const [stageFilter, setStageFilter] = useState('tous');
  const [healthFilter, setHealthFilter] = useState<'tous' | 'late' | 'blocked' | 'ontime'>('tous');
  const [assigneeFilter, setAssigneeFilter] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'progress_desc' | 'deadline_asc' | 'name'>('recent');
  const [showFilters, setShowFilters] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  const activeFilterCount =
    (stageFilter !== 'tous' ? 1 : 0) +
    (healthFilter !== 'tous' ? 1 : 0) +
    (assigneeFilter ? 1 : 0) +
    (sortBy !== 'recent' ? 1 : 0);
  const [selected, setSelected] = useState<ProjectRecord | null>(null);

  // Create form
  const [name, setName] = useState('');
  const [personal, setPersonal] = useState(false);
  const [clientId, setClientId] = useState('');
  const [orderId, setOrderId] = useState('');
  const [deadline, setDeadline] = useState('');
  const [assignee, setAssignee] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const clientName = (id?: string) => state.clients.find((c) => c.id === id)?.name || '—';
  const orderNumber = (id?: string) => state.orders.find((o) => o.id === id)?.number || '—';

  const assignees = useMemo(
    () => [...new Set(state.projects.map((p) => p.assignee).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, 'fr')),
    [state.projects]
  );

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = state.projects.filter((p) => {
      if ((scope === 'personal') !== p.personal) return false;
      if (stageFilter !== 'tous' && p.stage !== stageFilter) return false;
      if (assigneeFilter && p.assignee !== assigneeFilter) return false;
      const idx = PROJECT_STAGES.indexOf(p.stage);
      const isLate =
        Boolean(p.deadline) &&
        p.deadline < today &&
        (p.personal ? p.stage !== 'Maintenance' : !['Maintenance', 'Solde reçu'].includes(p.stage));
      const nextStage = idx < PROJECT_STAGES.length - 1 ? PROJECT_STAGES[idx + 1] : null;
      const blocked = Boolean(nextStage && checkProjectStageGuard(state, p, nextStage));
      if (healthFilter === 'late' && !isLate) return false;
      if (healthFilter === 'blocked' && !blocked) return false;
      if (healthFilter === 'ontime' && (isLate || blocked)) return false;
      if (!term) return true;
      return [p.number, p.name, p.stage, p.assignee, clientName(p.clientId), orderNumber(p.orderId)]
        .some((v) => String(v || '').toLowerCase().includes(term));
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'progress_desc') return PROJECT_STAGES.indexOf(b.stage) - PROJECT_STAGES.indexOf(a.stage);
      if (sortBy === 'deadline_asc') return (a.deadline || '9999-12-31').localeCompare(b.deadline || '9999-12-31');
      if (sortBy === 'name') return a.name.localeCompare(b.name, 'fr');
      return b.number.localeCompare(a.number);
    });
  }, [state, scope, q, stageFilter, healthFilter, assigneeFilter, sortBy, today]);

  const availableOrders = useMemo(
    () => (clientId ? state.orders.filter((o) => o.clientId === clientId) : []),
    [state.orders, clientId]
  );

  // Keep modal synchronized with refreshed workspace state
  const liveSelected = selected ? state.projects.find((p) => p.id === selected.id) || selected : null;

  const openCreate = () => {
    setName('');
    setPersonal(scope === 'personal');
    setClientId(state.clients[0]?.id || '');
    setOrderId('');
    setDeadline('');
    setAssignee(member.name);
    setNotes('');
    setCreateOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabBar
          active={scope}
          onChange={(s) => { setScope(s); setStageFilter('tous'); }}
          tabs={[
            { id: 'client', label: 'Projets clients (Circuit B)', count: state.projects.filter((p) => !p.personal).length },
            { id: 'personal', label: 'Projets internes / perso', count: state.projects.filter((p) => p.personal).length },
          ]}
        />
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          <SearchBar value={q} onChange={setQ} placeholder="Projet, client, étape…" className="min-w-0 flex-1 sm:w-56" />
          {canWrite && (
            <Button variant="primary" size="sm" className="shrink-0 whitespace-nowrap" onClick={openCreate}>
              <Plus className="h-3.5 w-3.5" /> Nouveau projet
            </Button>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            size="sm"
            variant={showFilters || activeFilterCount > 0 ? 'primary' : 'secondary'}
            className="sm:hidden"
            onClick={() => setShowFilters((v) => !v)}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Filtres{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
          </Button>
          <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300 sm:ml-auto">
            {filtered.length} projet(s) affiché(s)
          </div>
        </div>
        <div className={`${showFilters ? 'mt-2 grid' : 'hidden'} grid-cols-2 gap-2 sm:mt-2 sm:flex sm:flex-wrap sm:items-center`}>
          <Select aria-label="Étape projet" className="h-8 text-xs sm:w-auto" value={stageFilter} onChange={(e) => setStageFilter(e.target.value)}>
            <option value="tous">Toutes étapes</option>
            {PROJECT_STAGES.map((st) => <option key={st} value={st}>{st}</option>)}
          </Select>
          <Select aria-label="Santé projet" className="h-8 text-xs sm:w-auto" value={healthFilter} onChange={(e) => setHealthFilter(e.target.value as typeof healthFilter)}>
            <option value="tous">Tout état</option>
            <option value="late">En retard</option>
            <option value="blocked">Bloqué (garde financière)</option>
            <option value="ontime">Dans les délais</option>
          </Select>
          <Select aria-label="Responsable" className="h-8 text-xs sm:w-auto" value={assigneeFilter} onChange={(e) => setAssigneeFilter(e.target.value)}>
            <option value="">Tous responsables</option>
            {assignees.map((a) => <option key={a} value={a}>{a}</option>)}
          </Select>
          <Select aria-label="Tri projets" className="h-8 text-xs sm:w-auto" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
            <option value="recent">Tri : Plus récents</option>
            <option value="progress_desc">Tri : Avancement %</option>
            <option value="deadline_asc">Tri : Échéance proche</option>
            <option value="name">Tri : Nom A→Z</option>
          </Select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title={scope === 'client' ? 'Aucun projet client' : 'Aucun projet interne'}
          description={
            scope === 'client'
              ? 'Les projets clients suivent le Circuit B (12 étapes) avec blocage acompte et solde net après avoirs.'
              : 'Les projets personnels / R&D ne sont pas soumis aux blocages financiers et ne faussent pas les retards clients.'
          }
          action={
            canWrite ? (
              <Button variant="primary" onClick={openCreate}>
                <Plus className="h-4 w-4" /> Créer un projet
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((pr) => {
            const idx = PROJECT_STAGES.indexOf(pr.stage);
            const pct = Math.round(((idx + 1) / PROJECT_STAGES.length) * 100);
            const isLate =
              Boolean(pr.deadline) &&
              pr.deadline < today &&
              (pr.personal ? pr.stage !== 'Maintenance' : !['Maintenance', 'Solde reçu'].includes(pr.stage));
            const nextStage = idx < PROJECT_STAGES.length - 1 ? PROJECT_STAGES[idx + 1] : null;
            const guardErr = nextStage ? checkProjectStageGuard(state, pr, nextStage) : null;

            return (
              <button
                key={pr.id}
                type="button"
                onClick={() => setSelected(pr)}
                className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-600"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-[11px] text-slate-500">{pr.number}</div>
                    <h3 className="mt-0.5 text-sm font-semibold text-slate-900 dark:text-slate-100">{pr.name}</h3>
                  </div>
                  <StatusLabel label={isLate ? 'En retard' : pr.stage} />
                </div>

                <div className="mt-2 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                  {!pr.personal && <div>Client : <span className="text-slate-700 dark:text-slate-200">{clientName(pr.clientId)}</span></div>}
                  {!pr.personal && <div>Commande : <span className="font-mono">{pr.orderId ? orderNumber(pr.orderId) : 'Non liée'}</span></div>}
                  {pr.productCode && (
                    <div>Application AppForge : <span className="font-mono font-medium text-blue-700 dark:text-blue-400">{pr.productCode}</span></div>
                  )}
                  {pr.assignee && <div>Responsable : {pr.assignee}</div>}
                  {pr.deadline && (
                    <div className={isLate ? 'font-medium text-rose-600 dark:text-rose-400' : ''}>
                      Échéance : <span className="font-mono tabular-nums">{dateFr(pr.deadline)}</span>
                    </div>
                  )}
                </div>

                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-[11px] text-slate-500">
                    <span>{pr.stage}</span>
                    <span className="font-mono tabular-nums">{pct} %</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
                  </div>
                </div>

                {guardErr && (
                  <p className="mt-2.5 text-[11px] text-amber-700 dark:text-amber-400">
                    Garde ({nextStage}) : {guardErr}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Création */}
      <Modal open={createOpen} title="Nouveau projet" onClose={() => setCreateOpen(false)} size="md">
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            const ok = await onCreateProject({
              name,
              personal,
              clientId: personal ? undefined : clientId,
              orderId: personal ? undefined : orderId || undefined,
              deadline,
              assignee,
              notes,
            });
            setSaving(false);
            if (ok) setCreateOpen(false);
          }}
        >
          <Field label="Nom du projet">
            <Input value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>

          <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={personal}
              onChange={(e) => setPersonal(e.target.checked)}
              className="rounded border-slate-300"
            />
            Projet interne / personnel (sans client ni blocage financier)
          </label>

          {!personal && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Client">
                <Select
                  value={clientId}
                  onChange={(e) => {
                    setClientId(e.target.value);
                    setOrderId('');
                  }}
                  required
                >
                  <option value="">Sélectionner…</option>
                  {state.clients.filter((c) => !c.archived).map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Commande liée (optionnel)">
                <Select value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                  <option value="">Aucune pour l’instant</option>
                  {availableOrders.map((o) => (
                    <option key={o.id} value={o.id}>{o.number} — {formatMoney(o.total, cur)}</option>
                  ))}
                </Select>
              </Field>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Échéance">
              <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </Field>
            <Field label="Responsable">
              <Input value={assignee} onChange={(e) => setAssignee(e.target.value)} />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary" disabled={saving}>Créer</Button>
          </div>
        </form>
      </Modal>

      {/* Détail & édition */}
      {liveSelected && (
        <ProjectDetailModal
          project={liveSelected}
          state={state}
          member={member}
          canWrite={canWrite}
          workerConnected={workerConnected}
          onClose={() => setSelected(null)}
          onUpdate={onUpdateProject}
          onAdvance={onAdvanceProject}
          onRegisterProjectProduct={onRegisterProjectProduct}
          onEmitLicenseForProduct={onEmitLicenseForProduct}
        />
      )}
    </div>
  );
}

function ProjectDetailModal({
  project,
  state,
  member,
  canWrite,
  workerConnected,
  onClose,
  onUpdate,
  onAdvance,
  onRegisterProjectProduct,
  onEmitLicenseForProduct,
}: {
  project: ProjectRecord;
  state: WorkspaceState;
  member: MemberRecord;
  canWrite: boolean;
  workerConnected: boolean;
  onClose: () => void;
  onUpdate: (
    id: string,
    patch: { name?: string; clientId?: string; orderId?: string; deadline?: string; assignee?: string; notes?: string }
  ) => Promise<boolean>;
  onAdvance: (id: string, comment: string) => Promise<boolean>;
  onRegisterProjectProduct?: (
    projectId: string,
    data: RegisterProjectProductInput
  ) => Promise<{ productId: string; productCode: string } | null>;
  onEmitLicenseForProduct?: (productId: string) => void;
}) {
  const cur = state.config.currency || 'Ar';
  const [name, setName] = useState(project.name);
  const [clientId, setClientId] = useState(project.clientId || '');
  const [orderId, setOrderId] = useState(project.orderId || '');
  const [deadline, setDeadline] = useState(project.deadline || '');
  const [assignee, setAssignee] = useState(project.assignee || '');
  const [notes, setNotes] = useState(project.notes || '');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [appModalOpen, setAppModalOpen] = useState(false);

  const canCatalog = can(member.role, 'catalogue', 'w');
  const linkedProduct = project.productId
    ? state.products.find((p) => p.id === project.productId)
    : project.productCode
      ? state.products.find((p) => p.identifiant.toUpperCase() === project.productCode!.toUpperCase())
      : undefined;

  const idx = PROJECT_STAGES.indexOf(project.stage);
  const pct = Math.round(((idx + 1) / PROJECT_STAGES.length) * 100);
  const nextStage = idx < PROJECT_STAGES.length - 1 ? PROJECT_STAGES[idx + 1] : null;
  const guardErr = nextStage ? checkProjectStageGuard(state, project, nextStage) : null;
  const fin = !project.personal && project.orderId ? (() => {
    try {
      return orderSummary(state, project.orderId!);
    } catch {
      return null;
    }
  })() : null;

  const clientOrders = clientId ? state.orders.filter((o) => o.clientId === clientId) : state.orders;

  return (
    <Modal
      open
      title={`${project.number} · ${project.name}`}
      subtitle={project.personal ? 'Projet interne / personnel' : `Étape actuelle : ${project.stage} (${pct} %)`}
      onClose={onClose}
      size="lg"
    >
      <div className="space-y-5">
        {/* Progression */}
        <div>
          <div className="mb-1.5 flex justify-between text-xs text-slate-600 dark:text-slate-400">
            <span>Circuit B — {idx + 1} / {PROJECT_STAGES.length}</span>
            <span className="font-mono tabular-nums">{pct} %</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
          </div>
        </div>

        {/* Synthèse financière */}
        {fin && (
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-800/40">
            <div>
              <div className="text-slate-500">Total net (après avoirs)</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums">{formatMoney(fin.netTotal, cur)}</div>
            </div>
            <div>
              <div className="text-slate-500">Acompte requis</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums">{formatMoney(fin.depositRequired, cur)}</div>
            </div>
            <div>
              <div className="text-slate-500">Encaissé confirmé</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatMoney(fin.paid, cur)}
              </div>
            </div>
            <div>
              <div className="text-slate-500">Solde net restant</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                {formatMoney(fin.unpaidTotal, cur)}
              </div>
            </div>
          </div>
        )}

        {/* Avancer étape */}
        {nextStage && canWrite && (
          <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
              Prochaine étape : {nextStage}
            </div>
            {guardErr && (
              <p className="mb-2 text-xs text-rose-600 dark:text-rose-400">Blocage : {guardErr}</p>
            )}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Commentaire de passage (optionnel)…"
              />
              <Button
                variant="primary"
                disabled={busy || Boolean(guardErr)}
                onClick={async () => {
                  setBusy(true);
                  const ok = await onAdvance(project.id, comment);
                  setBusy(false);
                  if (ok) setComment('');
                }}
              >
                <ArrowRight className="h-3.5 w-3.5" /> Passer à « {nextStage} »
              </Button>
            </div>
          </div>
        )}

        {/* Édition (inclut liaison commande après création !) */}
        <form
          className="space-y-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            await onUpdate(project.id, {
              name,
              clientId: project.personal ? undefined : clientId,
              orderId: project.personal ? undefined : orderId,
              deadline,
              assignee,
              notes,
            });
            setBusy(false);
          }}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Nom">
              <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!canWrite} required />
            </Field>
            <Field label="Responsable">
              <Input value={assignee} onChange={(e) => setAssignee(e.target.value)} disabled={!canWrite} />
            </Field>
            {!project.personal && (
              <>
                <Field label="Client">
                  <Select
                    value={clientId}
                    disabled={!canWrite}
                    onChange={(e) => {
                      setClientId(e.target.value);
                      setOrderId('');
                    }}
                  >
                    <option value="">—</option>
                    {state.clients.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Commande liée">
                  <Select value={orderId} disabled={!canWrite} onChange={(e) => setOrderId(e.target.value)}>
                    <option value="">Aucune</option>
                    {clientOrders.map((o) => (
                      <option key={o.id} value={o.id}>{o.number} — {formatMoney(o.total, cur)}</option>
                    ))}
                  </Select>
                </Field>
              </>
            )}
            <Field label="Échéance">
              <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} disabled={!canWrite} />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canWrite} />
          </Field>
          {canWrite && (
            <div className="flex justify-end">
              <Button type="submit" variant="secondary" disabled={busy}>Enregistrer les modifications</Button>
            </div>
          )}
        </form>

        {/* Application & Administration AppForge (parcours direct sans vente) */}
        <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3.5 dark:border-blue-900/60 dark:bg-blue-950/20">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-900 dark:text-blue-200">
                <Boxes className="h-4 w-4" /> Application & Administration AppForge (parcours direct)
              </div>
              <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                Créez et enregistrez ce projet directement comme application dans le Catalogue AppForge (et Cloudflare D1), sans passer par un devis ni une commande.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {linkedProduct && onEmitLicenseForProduct && (
                <Button size="sm" variant="primary" onClick={() => onEmitLicenseForProduct(linkedProduct.id)}>
                  <KeyRound className="h-3.5 w-3.5" /> Émettre une licence
                </Button>
              )}
              {canCatalog && onRegisterProjectProduct && (
                <Button size="sm" variant={linkedProduct ? 'secondary' : 'primary'} onClick={() => setAppModalOpen(true)}>
                  <Cloud className="h-3.5 w-3.5" />
                  {linkedProduct ? 'Mettre à jour / Publier D1' : 'Créer & enregistrer dans AppForge'}
                </Button>
              )}
            </div>
          </div>

          {linkedProduct && (
            <div className="mt-2.5 flex flex-wrap items-center gap-3 rounded-lg border border-blue-200/70 bg-white px-3 py-2 text-xs dark:border-blue-900/50 dark:bg-slate-900">
              <span className="font-semibold text-slate-900 dark:text-slate-100">{linkedProduct.name}</span>
              <span className="font-mono text-blue-700 dark:text-blue-400">{linkedProduct.identifiant}</span>
              {linkedProduct.currentVersion && <span className="font-mono text-slate-500">v{linkedProduct.currentVersion}</span>}
              <span className="text-slate-500">
                {linkedProduct.cloudEnabled ? 'Cloud oui' : 'Cloud non'} · {linkedProduct.collaborationEnabled ? `Collab (${linkedProduct.maxUsers} util.)` : 'Mono-util.'} · max {linkedProduct.maxDevices} app.
              </span>
              <StatusLabel label={linkedProduct.status} />
            </div>
          )}
        </div>

        {/* Historique */}
        <div>
          <h3 className="mb-2 text-xs font-semibold text-slate-600 dark:text-slate-400">Historique des étapes</h3>
          <div className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {[...(project.history || [])].reverse().map((h, i) => (
              <div key={i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                <div>
                  <span className="font-medium text-slate-900 dark:text-slate-100">{h.stage}</span>
                  {h.comment && <span className="ml-2 text-slate-500">— {h.comment}</span>}
                </div>
                <span className="font-mono text-[11px] text-slate-400">
                  {dateFr(h.at)}{h.by ? ` · ${h.by}` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {appModalOpen && onRegisterProjectProduct && (
        <RegisterProjectAppModal
          project={project}
          existingProduct={linkedProduct || null}
          state={state}
          workerConnected={workerConnected}
          onClose={() => setAppModalOpen(false)}
          onSubmit={async (payload) => {
            const res = await onRegisterProjectProduct(project.id, payload);
            if (res) setAppModalOpen(false);
          }}
        />
      )}
    </Modal>
  );
}

function RegisterProjectAppModal({
  project,
  existingProduct,
  state,
  workerConnected,
  onClose,
  onSubmit,
}: {
  project: ProjectRecord;
  existingProduct: WorkspaceState['products'][number] | null;
  state: WorkspaceState;
  workerConnected: boolean;
  onClose: () => void;
  onSubmit: (data: RegisterProjectProductInput) => Promise<void>;
}) {
  const [customCategories, setCustomCategories] = useState<string[]>(() => getCustomProductCategories());
  const categoryOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of [...DEFAULT_PRODUCT_CATEGORIES, ...customCategories, ...state.products.map((p) => p.category || '')]) {
      const clean = c.trim();
      if (clean && !map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), clean);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [customCategories, state.products]);

  const [f, setF] = useState<RegisterProjectProductInput>({
    identifiant: existingProduct?.identifiant || project.productCode || normalizeProductCode(project.name),
    name: existingProduct?.name || project.name,
    category: existingProduct?.category || (project.personal ? 'Produit Studio' : 'Sur mesure'),
    price: String(existingProduct?.price ?? 0),
    licenseType: existingProduct?.licenseType || 'annual',
    currentVersion: existingProduct?.currentVersion || '1.0.0',
    cloudEnabled: existingProduct ? Boolean(existingProduct.cloudEnabled) : true,
    workspaceEnabled: existingProduct ? Boolean(existingProduct.workspaceEnabled) : false,
    collaborationEnabled: existingProduct ? Boolean(existingProduct.collaborationEnabled) : false,
    maxUsers: String(existingProduct?.maxUsers ?? 1),
    maxDevices: String(existingProduct?.maxDevices ?? 3),
    description: existingProduct?.description || project.notes || '',
    status: existingProduct?.status || 'actif',
    syncToD1: workerConnected,
  });
  const [busy, setBusy] = useState(false);
  const [addingCat, setAddingCat] = useState(false);
  const [newCatInput, setNewCatInput] = useState('');

  return (
    <Modal
      open
      title={existingProduct ? `Mettre à jour ${existingProduct.identifiant}` : 'Enregistrer l’application dans AppForge'}
      subtitle="Ajoute l’application au Catalogue AppForge et, si connecté, l’enregistre sur Cloudflare D1 (/admin/apps)."
      onClose={onClose}
      size="lg"
    >
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await onSubmit(f);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Nom de l’application *">
            <Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Product ID (AppForge / D1) *" hint="Majuscules, chiffres, _ ou - (ex : MON-APP)">
            <Input
              required
              value={f.identifiant}
              onChange={(e) => setF({ ...f, identifiant: e.target.value.toUpperCase() })}
            />
          </Field>
          <Field label="Catégorie">
            {!addingCat ? (
              <div className="flex gap-1.5">
                <Select
                  value={f.category}
                  onChange={(e) => {
                    if (e.target.value === '__new__') setAddingCat(true);
                    else setF({ ...f, category: e.target.value });
                  }}
                >
                  <option value="">— Choisir —</option>
                  {categoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                  <option value="__new__">+ Ajouter une catégorie…</option>
                </Select>
                <Button type="button" size="sm" variant="secondary" onClick={() => setAddingCat(true)}>
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <div className="flex gap-1.5">
                <Input
                  autoFocus
                  placeholder="Nouvelle catégorie…"
                  value={newCatInput}
                  onChange={(e) => setNewCatInput(e.target.value)}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    const clean = newCatInput.trim();
                    if (!clean) return;
                    setCustomCategories(addCustomProductCategory(clean));
                    setF({ ...f, category: clean });
                    setNewCatInput('');
                    setAddingCat(false);
                  }}
                >
                  OK
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setAddingCat(false)}>Annuler</Button>
              </div>
            )}
          </Field>
          <Field label="Version courante">
            <Input value={f.currentVersion} onChange={(e) => setF({ ...f, currentVersion: e.target.value })} placeholder="1.0.0" />
          </Field>
          <Field label="Tarif catalogue (Ar)">
            <Input type="number" min={0} step="any" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} />
          </Field>
          <Field label="Formule par défaut">
            <Select value={f.licenseType} onChange={(e) => setF({ ...f, licenseType: e.target.value })}>
              <option value="essai 7 jours">Essai 7 jours</option>
              <option value="monthly">Mensuelle (30 j)</option>
              <option value="annual">Annuelle (365 j)</option>
              <option value="lifetime">À vie</option>
            </Select>
          </Field>
        </div>

        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">Politique Cloud & Collaboration V3</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={f.cloudEnabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setF({ ...f, cloudEnabled: checked, ...(checked ? {} : { collaborationEnabled: false }) });
                }}
              />
              Cloud autorisé
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={f.workspaceEnabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setF({ ...f, workspaceEnabled: checked, ...(checked ? {} : { collaborationEnabled: false }) });
                }}
              />
              Workspace partagé
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={f.collaborationEnabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setF({
                    ...f,
                    collaborationEnabled: checked,
                    ...(checked
                      ? { cloudEnabled: true, workspaceEnabled: true, maxUsers: String(Math.max(2, Number(f.maxUsers) || 2)) }
                      : {}),
                  });
                }}
              />
              Collaboration multi-util.
            </label>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field label="Utilisateurs max (1–100)">
              <Input type="number" min={1} max={100} value={f.maxUsers} onChange={(e) => setF({ ...f, maxUsers: e.target.value })} />
            </Field>
            <Field label="Plafond appareils (1–10)">
              <Input type="number" min={1} max={10} value={f.maxDevices} onChange={(e) => setF({ ...f, maxDevices: e.target.value })} />
            </Field>
          </div>
        </div>

        <Field label="Description">
          <Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </Field>

        <label className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200">
          <input
            type="checkbox"
            checked={f.syncToD1}
            disabled={!workerConnected}
            onChange={(e) => setF({ ...f, syncToD1: e.target.checked })}
          />
          <span>
            Enregistrer aussi directement sur AppForge Admin Cloudflare D1 (`/admin/apps` + politique)
            {!workerConnected && ' — connectez d’abord le Worker dans Licences & Cloud V3.'}
          </span>
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Enregistrement…' : existingProduct ? 'Mettre à jour l’application' : 'Enregistrer dans AppForge'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
