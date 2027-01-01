import React, { useMemo, useState } from 'react';
import { Download, Filter, RotateCcw } from 'lucide-react';
import { buildCsv, dateTimeFr, downloadTextFile, isoDay } from '../domain/domain';
import type { WorkspaceState } from '../types';
import { Button, EmptyState, Input, Pagination, SearchBar, SectionCard, Select } from './ui';

export function AuditView({ state }: { state: WorkspaceState }) {
  const [q, setQ] = useState('');
  const [entity, setEntity] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest'>('newest');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);
  const pageSize = 25;

  const entities = useMemo(
    () => [...new Set(state.audit.map((a) => a.entity).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')),
    [state.audit]
  );
  const users = useMemo(
    () => [...new Set(state.audit.map((a) => a.user).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr')),
    [state.audit]
  );

  const activeFilterCount = (entity ? 1 : 0) + (userFilter ? 1 : 0) + (dateFrom ? 1 : 0) + (dateTo ? 1 : 0);

  const resetFilters = () => {
    setEntity('');
    setUserFilter('');
    setDateFrom('');
    setDateTo('');
    setSortBy('newest');
    setPage(1);
  };

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = state.audit.filter((a) => {
      if (entity && a.entity !== entity) return false;
      if (userFilter && a.user !== userFilter) return false;
      const day = (a.at || '').slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      if (!term) return true;
      return [a.user, a.role, a.action, a.entity, a.label, a.details]
        .some((v) => String(v || '').toLowerCase().includes(term));
    });
    return [...list].sort((a, b) =>
      sortBy === 'oldest' ? (a.at || '').localeCompare(b.at || '') : (b.at || '').localeCompare(a.at || '')
    );
  }, [state.audit, q, entity, userFilter, dateFrom, dateTo, sortBy]);

  const rows = filtered.slice((page - 1) * pageSize, page * pageSize);

  const exportCsv = () => {
    const csv = buildCsv(
      ['Horodatage', 'Utilisateur', 'Rôle', 'Action', 'Entité', 'Libellé', 'Détails'],
      filtered.map((a) => [a.at, a.user, a.role, a.action, a.entity, a.label, a.details || ''])
    );
    downloadTextFile(`journal-audit-${isoDay()}.csv`, csv, 'text/csv;charset=utf-8;');
  };

  return (
    <SectionCard
      title="Journal d’audit immuable"
      subtitle="Traçabilité complète des créations, validations, licences et suppressions"
      summary={`${filtered.length} entrée${filtered.length > 1 ? 's' : ''}`}
      collapsible
      action={
        <Button variant="secondary" size="sm" onClick={exportCsv}>
          <Download className="h-3.5 w-3.5" /> CSV ({filtered.length})
        </Button>
      }
    >
      <div className="space-y-3">
        {/* Mobile-optimized, compact Toolbar */}
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 text-xs sm:px-3.5 sm:py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex w-full items-center gap-1.5 sm:w-auto">
              <div className="flex-1 sm:w-56">
                <SearchBar
                  value={q}
                  onChange={(v) => {
                    setQ(v);
                    setPage(1);
                  }}
                  placeholder="Action, utilisateur, libellé…"
                  className="w-full text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowFilters(!showFilters)}
                className={`sm:hidden inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  showFilters || activeFilterCount > 0
                    ? 'border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                <Filter className="h-3.5 w-3.5" />
                <span>Filtres</span>
                {activeFilterCount > 0 && (
                  <span className="font-mono font-semibold tabular-nums">({activeFilterCount})</span>
                )}
              </button>
            </div>

            <div className={`${showFilters ? 'flex' : 'hidden'} flex-col gap-1.5 border-t border-slate-200 pt-2 sm:flex sm:flex-row sm:flex-wrap sm:items-center sm:gap-2 sm:border-t-0 sm:pt-0 dark:border-slate-700`}>
              <div className="grid grid-cols-2 gap-1.5 sm:flex sm:items-center">
                <Select
                  aria-label="Entité audit"
                  value={entity}
                  onChange={(e) => {
                    setEntity(e.target.value);
                    setPage(1);
                  }}
                  className="h-8 w-full px-2 py-1 text-xs sm:w-32"
                >
                  <option value="">Toutes entités</option>
                  {entities.map((en) => (
                    <option key={en} value={en}>{en}</option>
                  ))}
                </Select>
                <Select
                  aria-label="Utilisateur audit"
                  value={userFilter}
                  onChange={(e) => {
                    setUserFilter(e.target.value);
                    setPage(1);
                  }}
                  className="h-8 w-full px-2 py-1 text-xs sm:w-32"
                >
                  <option value="">Tous utilisateurs</option>
                  {users.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:flex sm:items-center">
                <div className="flex items-center gap-1">
                  <span className="text-[11px] text-slate-400">Du</span>
                  <Input
                    type="date"
                    aria-label="Du"
                    title="Date début"
                    className="h-8 w-full px-1.5 py-1 text-xs sm:w-32"
                    value={dateFrom}
                    onChange={(e) => { setDateFrom(e.target.value); setPage(1); }}
                  />
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-[11px] text-slate-400">Au</span>
                  <Input
                    type="date"
                    aria-label="Au"
                    title="Date fin"
                    className="h-8 w-full px-1.5 py-1 text-xs sm:w-32"
                    value={dateTo}
                    onChange={(e) => { setDateTo(e.target.value); setPage(1); }}
                  />
                </div>
              </div>

              <Select
                aria-label="Tri audit"
                className="h-8 w-full px-2 py-1 text-xs sm:w-28"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
              >
                <option value="newest">Plus récent</option>
                <option value="oldest">Plus ancien</option>
              </Select>

              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 px-2 py-1 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Effacer</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState title="Aucune entrée d’audit" description="Toutes les créations, validations et modifications sensibles sont journalisées de façon immuable." />
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Date / Heure</th>
                    <th className="px-4 py-3 font-medium">Utilisateur</th>
                    <th className="px-4 py-3 font-medium">Entité</th>
                    <th className="px-4 py-3 font-medium">Action</th>
                    <th className="px-4 py-3 font-medium">Libellé</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {rows.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2.5 font-mono whitespace-nowrap tabular-nums text-slate-500">{dateTimeFr(a.at)}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-800 dark:text-slate-200">{a.user}</div>
                        <div className="text-[11px] text-slate-500">{a.role}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-400">{a.entity}</td>
                      <td className="px-4 py-2.5 font-medium text-slate-800 dark:text-slate-200">{a.action}</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">
                        <div>{a.label}</div>
                        {a.details && <div className="mt-0.5 text-[11px] text-slate-500">{a.details}</div>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination page={page} totalItems={filtered.length} pageSize={pageSize} onPage={setPage} />
          </>
        )}
      </div>
    </SectionCard>
  );
}
