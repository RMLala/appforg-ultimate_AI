import React, { useMemo, useState } from 'react';
import { Cloud, FileText, KeyRound, Plus, SlidersHorizontal } from 'lucide-react';
import {
  can,
  DEFAULT_PRODUCT_CATEGORIES,
  formatMoney,
  LICENSE_PLAN_LABELS,
  PRODUCT_TYPES,
} from '../domain/domain';
import { addCustomProductCategory, getCustomProductCategories } from '../lib/store';
import type { MemberRecord, ProductRecord, ProductType, WorkspaceState } from '../types';
import { Button, EmptyState, Field, Input, Modal, SearchBar, Select, StatusLabel, Textarea } from './ui';

export function CatalogueView({
  state,
  member,
  onCreate,
  onUpdate,
  onOpenCloudflareSync,
  onCreateQuoteForProduct,
  onEmitLicenseForProduct,
}: {
  state: WorkspaceState;
  member: MemberRecord;
  onCreate: (d: {
    identifiant: string;
    name: string;
    type: ProductType;
    category: string;
    price: string;
    licenseType: string;
    duration: string;
    currentVersion: string;
    downloadUrl: string;
    cloudEnabled: boolean;
    workspaceEnabled: boolean;
    collaborationEnabled: boolean;
    maxUsers: string;
    maxDevices: string;
    description: string;
    status: 'actif' | 'inactif';
  }) => Promise<boolean>;
  onUpdate: (
    id: string,
    d: Partial<{
      name: string;
      category: string;
      price: string;
      licenseType: string;
      duration: string;
      currentVersion: string;
      downloadUrl: string;
      cloudEnabled: boolean;
      workspaceEnabled: boolean;
      collaborationEnabled: boolean;
      maxUsers: string;
      maxDevices: string;
      description: string;
      status: 'actif' | 'inactif';
    }>
  ) => Promise<boolean>;
  onOpenCloudflareSync?: () => void;
  onCreateQuoteForProduct?: (product: ProductRecord) => void;
  onEmitLicenseForProduct?: (product: ProductRecord) => void;
}) {
  const canWrite = can(member.role, 'catalogue', 'w');
  const cur = state.config.currency || 'Ar';
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState('tous');
  const [categoryFilter, setCategoryFilter] = useState('tous');
  const [statusFilter, setStatusFilter] = useState('tous');
  const [policyFilter, setPolicyFilter] = useState<'tous' | 'cloud' | 'collab' | 'solo'>('tous');
  const [sortBy, setSortBy] = useState<'name' | 'price_desc' | 'price_asc' | 'licenses_desc'>('name');
  const [showFilters, setShowFilters] = useState(false);
  const [modal, setModal] = useState<{ open: boolean; editing: ProductRecord | null }>({ open: false, editing: null });
  const [customCategories, setCustomCategories] = useState<string[]>(() => getCustomProductCategories());

  const categoryOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of [...DEFAULT_PRODUCT_CATEGORIES, ...customCategories, ...state.products.map((p) => p.category || '')]) {
      const clean = c.trim();
      if (!clean) continue;
      if (!map.has(clean.toLowerCase())) map.set(clean.toLowerCase(), clean);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'fr'));
  }, [customCategories, state.products]);

  const activeFilterCount =
    (typeFilter !== 'tous' ? 1 : 0) +
    (categoryFilter !== 'tous' ? 1 : 0) +
    (policyFilter !== 'tous' ? 1 : 0) +
    (statusFilter !== 'tous' ? 1 : 0) +
    (sortBy !== 'name' ? 1 : 0);

  const activeLicenseCount = (productId: string) =>
    state.licenses.filter((l) => l.productId === productId && l.status === 'active').length;

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = state.products.filter((p) => {
      if (typeFilter !== 'tous' && p.type !== typeFilter) return false;
      if (categoryFilter !== 'tous' && (p.category || '').trim().toLowerCase() !== categoryFilter.toLowerCase()) return false;
      if (statusFilter !== 'tous' && p.status !== statusFilter) return false;
      if (policyFilter === 'cloud' && !p.cloudEnabled) return false;
      if (policyFilter === 'collab' && !p.collaborationEnabled) return false;
      if (policyFilter === 'solo' && p.collaborationEnabled) return false;
      if (!term) return true;
      return [p.name, p.identifiant, p.type, p.category, p.currentVersion].join(' ').toLowerCase().includes(term);
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'price_desc') return (b.price || 0) - (a.price || 0);
      if (sortBy === 'price_asc') return (a.price || 0) - (b.price || 0);
      if (sortBy === 'licenses_desc') return activeLicenseCount(b.id) - activeLicenseCount(a.id);
      return a.name.localeCompare(b.name, 'fr');
    });
  }, [state.products, state.licenses, q, typeFilter, categoryFilter, statusFilter, policyFilter, sortBy]);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex w-full items-center gap-2 sm:w-auto sm:flex-1 sm:max-w-md">
            <SearchBar value={q} onChange={setQ} placeholder="Nom, Product ID, type, version…" className="min-w-0 flex-1" />
            <Button
              size="sm"
              variant={showFilters || activeFilterCount > 0 ? 'primary' : 'secondary'}
              className="shrink-0 whitespace-nowrap sm:hidden"
              onClick={() => setShowFilters((v) => !v)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Filtres{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">{filtered.length} produit(s)</span>
            <div className="flex flex-wrap items-center gap-2">
              {onOpenCloudflareSync && (
                <Button variant="secondary" size="sm" className="shrink-0 whitespace-nowrap" onClick={onOpenCloudflareSync} title="Synchroniser les applications depuis Cloudflare D1">
                  <Cloud className="h-3.5 w-3.5" /> <span>Apps D1</span>
                </Button>
              )}
              {canWrite && (
                <Button variant="primary" size="sm" className="shrink-0 whitespace-nowrap" onClick={() => setModal({ open: true, editing: null })}>
                  <Plus className="h-3.5 w-3.5" /> Application / Produit
                </Button>
              )}
            </div>
          </div>
        </div>

        <div className={`${showFilters ? 'mt-2 grid' : 'hidden'} grid-cols-2 gap-2 sm:mt-2 sm:flex sm:flex-wrap sm:items-center`}>
          <Select aria-label="Type produit" className="h-8 text-xs sm:w-auto" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
            <option value="tous">Tous types</option>
            {PRODUCT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
          <Select aria-label="Catégorie produit" className="h-8 text-xs sm:w-auto" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="tous">Toutes catégories</option>
            {categoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
          <Select aria-label="Politique V3" className="h-8 text-xs sm:w-auto" value={policyFilter} onChange={(e) => setPolicyFilter(e.target.value as typeof policyFilter)}>
            <option value="tous">Toute politique V3</option>
            <option value="cloud">Cloud activé</option>
            <option value="collab">Collaboratif</option>
            <option value="solo">Mono-utilisateur</option>
          </Select>
          <Select aria-label="Statut produit" className="h-8 text-xs sm:w-auto" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="tous">Tous statuts</option>
            <option value="actif">Actif</option>
            <option value="inactif">Inactif</option>
          </Select>
          <Select aria-label="Tri catalogue" className="h-8 text-xs sm:w-auto" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
            <option value="name">Tri : Nom A→Z</option>
            <option value="price_desc">Tri : Prix décroissant</option>
            <option value="price_asc">Tri : Prix croissant</option>
            <option value="licenses_desc">Tri : Licences actives</option>
          </Select>
        </div>
      </div>

      {filtered.length ? (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th className="px-4 py-2.5 font-medium">Application / Produit</th>
                <th className="px-4 py-2.5 font-medium">Type</th>
                <th className="px-4 py-2.5 text-right font-medium">Prix</th>
                <th className="px-4 py-2.5 font-medium">Politique Cloud V3</th>
                <th className="px-4 py-2.5 text-right font-medium">Licences</th>
                <th className="px-4 py-2.5 font-medium">Statut</th>
                <th className="px-4 py-2.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</div>
                    <div className="font-mono text-xs text-slate-500">
                      {p.identifiant}{p.currentVersion ? ` · v${p.currentVersion}` : ''}
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                    <div>{p.type}{p.category ? ` · ${p.category}` : ''}</div>
                    <div className="text-slate-500">{p.licenseType ? LICENSE_PLAN_LABELS[p.licenseType] || p.licenseType : 'Sans licence'}</div>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{formatMoney(p.price, cur)}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                    {p.cloudEnabled ? 'Cloud oui' : 'Cloud non'} · {p.collaborationEnabled ? `Collab (${p.maxUsers} util.)` : 'Mono-util.'} · max {p.maxDevices || 10} app.
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums">{activeLicenseCount(p.id)}</td>
                  <td className="px-4 py-2.5"><StatusLabel label={p.status} /></td>
                  <td className="px-4 py-2.5">
                    <div className="flex justify-end gap-1">
                      {onCreateQuoteForProduct && (
                        <Button size="sm" variant="ghost" onClick={() => onCreateQuoteForProduct(p)} title="Créer un devis avec cette application">
                          <FileText className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      {onEmitLicenseForProduct && (
                        <Button size="sm" variant="ghost" onClick={() => onEmitLicenseForProduct(p)} title="Émettre une licence pour cette application">
                          <KeyRound className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      {canWrite && (
                        <>
                          <Button size="sm" variant="secondary" onClick={() => setModal({ open: true, editing: p })}>Modifier</Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => onUpdate(p.id, { status: p.status === 'actif' ? 'inactif' : 'actif' })}
                          >
                            {p.status === 'actif' ? 'Désactiver' : 'Activer'}
                          </Button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState title="Aucun produit dans le catalogue" description="Ajoutez vos applications commercialisées et définissez leur politique Cloud/collaboration V3." />
      )}

      {modal.open && (
        <ProductFormModal
          editing={modal.editing}
          categoryOptions={categoryOptions}
          onAddCategory={(next) => {
            const updated = addCustomProductCategory(next);
            setCustomCategories(updated);
          }}
          onClose={() => setModal({ open: false, editing: null })}
          onSubmit={async (d) => {
            const ok = modal.editing ? await onUpdate(modal.editing.id, d) : await onCreate(d);
            if (ok) setModal({ open: false, editing: null });
          }}
        />
      )}
    </div>
  );
}

function ProductFormModal({
  editing,
  categoryOptions,
  onAddCategory,
  onClose,
  onSubmit,
}: {
  editing: ProductRecord | null;
  categoryOptions: string[];
  onAddCategory: (category: string) => void;
  onClose: () => void;
  onSubmit: (d: {
    identifiant: string;
    name: string;
    type: ProductType;
    category: string;
    price: string;
    licenseType: string;
    duration: string;
    currentVersion: string;
    downloadUrl: string;
    cloudEnabled: boolean;
    workspaceEnabled: boolean;
    collaborationEnabled: boolean;
    maxUsers: string;
    maxDevices: string;
    description: string;
    status: 'actif' | 'inactif';
  }) => Promise<void>;
}) {
  const [f, setF] = useState({
    identifiant: editing?.identifiant || '',
    name: editing?.name || '',
    type: editing?.type || ('standard' as ProductType),
    category: editing?.category || '',
    price: String(editing?.price ?? 0),
    licenseType: editing?.licenseType || 'annual',
    duration: editing?.duration || '',
    currentVersion: editing?.currentVersion || '',
    downloadUrl: editing?.downloadUrl || '',
    cloudEnabled: editing ? Boolean(editing.cloudEnabled) : true,
    workspaceEnabled: editing ? Boolean(editing.workspaceEnabled) : false,
    collaborationEnabled: editing ? Boolean(editing.collaborationEnabled) : false,
    maxUsers: String(editing?.maxUsers ?? 1),
    maxDevices: String(editing?.maxDevices ?? 3),
    description: editing?.description || '',
    status: editing?.status || ('actif' as 'actif' | 'inactif'),
  });
  const [busy, setBusy] = useState(false);
  const [addingCat, setAddingCat] = useState(false);
  const [newCatInput, setNewCatInput] = useState('');

  const handleSaveNewCat = () => {
    const clean = newCatInput.trim();
    if (!clean) return;
    onAddCategory(clean);
    setF((prev) => ({ ...prev, category: clean }));
    setNewCatInput('');
    setAddingCat(false);
  };

  return (
    <Modal open title={editing ? `Modifier ${editing.identifiant}` : 'Nouvelle application / prestation'} onClose={onClose} size="lg">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try { await onSubmit(f); } finally { setBusy(false); }
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Nom *"><Input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          {!editing && (
            <Field label="Product ID (Cloudflare) *" hint="Majuscules, chiffres, _ ou - (ex : CPV_PRO)">
              <Input required value={f.identifiant} onChange={(e) => setF({ ...f, identifiant: e.target.value.toUpperCase() })} />
            </Field>
          )}
          {!editing && (
            <Field label="Type">
              <Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as ProductType })}>
                {PRODUCT_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Catégorie">
            {!addingCat ? (
              <div className="flex gap-1.5">
                <Select
                  value={f.category}
                  onChange={(e) => {
                    if (e.target.value === '__new__') {
                      setAddingCat(true);
                    } else {
                      setF({ ...f, category: e.target.value });
                    }
                  }}
                >
                  <option value="">— Choisir une catégorie —</option>
                  {categoryOptions.map((c) => <option key={c} value={c}>{c}</option>)}
                  <option value="__new__">+ Ajouter une nouvelle catégorie…</option>
                </Select>
                <Button type="button" size="sm" variant="secondary" onClick={() => setAddingCat(true)} title="Nouvelle catégorie">
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : (
              <div className="flex gap-1.5">
                <Input
                  autoFocus
                  placeholder="Ex : Éducation, Agro, Santé…"
                  value={newCatInput}
                  onChange={(e) => setNewCatInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSaveNewCat();
                    } else if (e.key === 'Escape') {
                      setAddingCat(false);
                      setNewCatInput('');
                    }
                  }}
                />
                <Button type="button" size="sm" variant="primary" onClick={handleSaveNewCat}>Ajouter</Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => { setAddingCat(false); setNewCatInput(''); }}>Annuler</Button>
              </div>
            )}
          </Field>
          <Field label="Prix (Ar) *"><Input type="number" min="0" step="any" required value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
          <Field label="Formule licence par défaut">
            <Select value={f.licenseType} onChange={(e) => setF({ ...f, licenseType: e.target.value })}>
              <option value="">— Aucune —</option>
              <option value="essai 7 jours">Essai 7 jours (168 h)</option>
              <option value="monthly">Mensuelle (30 j)</option>
              <option value="annual">Annuelle (365 j)</option>
              <option value="lifetime">À vie</option>
            </Select>
          </Field>
          <Field label="Version courante"><Input placeholder="1.0.0" value={f.currentVersion} onChange={(e) => setF({ ...f, currentVersion: e.target.value })} /></Field>
          <Field label="Lien de téléchargement (https)"><Input type="url" value={f.downloadUrl} onChange={(e) => setF({ ...f, downloadUrl: e.target.value })} /></Field>
          <Field label="Statut">
            <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as 'actif' | 'inactif' })}>
              <option value="actif">Actif</option>
              <option value="inactif">Inactif</option>
            </Select>
          </Field>
        </div>

        <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
          <div className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">Politique Cloud & Collaboration V3 (par défaut)</div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={f.cloudEnabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setF({
                    ...f,
                    cloudEnabled: checked,
                    ...(checked ? {} : { collaborationEnabled: false }),
                  });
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
                  setF({
                    ...f,
                    workspaceEnabled: checked,
                    ...(checked ? {} : { collaborationEnabled: false }),
                  });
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
                      ? {
                          cloudEnabled: true,
                          workspaceEnabled: true,
                          maxUsers: String(Math.max(2, Number(f.maxUsers) || 2)),
                        }
                      : {}),
                  });
                }}
              />
              Collaboration multi-util.
            </label>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field label="Utilisateurs max (1–100)"><Input type="number" min={1} max={100} value={f.maxUsers} onChange={(e) => setF({ ...f, maxUsers: e.target.value })} /></Field>
            <Field label="Plafond appareils (1–10)"><Input type="number" min={1} max={10} value={f.maxDevices} onChange={(e) => setF({ ...f, maxDevices: e.target.value })} /></Field>
          </div>
          <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
            Règle V3 : la collaboration active automatiquement Cloud + Workspace et impose ≥ 2 utilisateurs max (1–10 appareils).
          </p>
        </div>

        <Field label="Description"><Textarea rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" variant="primary" disabled={busy}>{busy ? 'Enregistrement…' : 'Enregistrer'}</Button>
        </div>
      </form>
    </Modal>
  );
}
