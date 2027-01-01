import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, HelpCircle, Info, Search, X } from 'lucide-react';

export function statusTextClass(label: string): string {
  const t = label.toLowerCase();
  if (/confirm|accept|livr|gagn|actif|active|soldé|payé|résolu|fermé|ok|joignable/.test(t)) {
    return 'text-emerald-700 dark:text-emerald-400';
  }
  if (/refus|rejet|perdu|inactif|retard|impay|révoq|critique|expir|erreur|haute/.test(t)) {
    return 'text-rose-700 dark:text-rose-400';
  }
  if (/attente|envoy|cours|production|nouveau|contact|brouillon|suspend|partielle|besoin|offre|négo|devis/.test(t)) {
    return 'text-amber-700 dark:text-amber-400';
  }
  return 'text-blue-700 dark:text-blue-400';
}

export function StatusLabel({ label }: { label: string }) {
  return <span className={`text-xs font-semibold whitespace-nowrap ${statusTextClass(label)}`}>{label}</span>;
}

export function Button({
  children,
  onClick,
  variant = 'secondary',
  size = 'md',
  type = 'button',
  disabled = false,
  wrap = false,
  className = '',
  title,
}: {
  children: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  wrap?: boolean;
  className?: string;
  title?: string;
}) {
  const base = `inline-flex max-w-full items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
    wrap ? 'whitespace-normal text-center leading-snug' : 'whitespace-normal text-center leading-snug sm:whitespace-nowrap sm:shrink-0'
  }`;
  const sizes = size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3.5 py-2 text-sm';
  const variants = {
    primary: 'btn-accent-primary text-white',
    secondary:
      'bg-white text-slate-800 border border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-100 dark:border-slate-700 dark:hover:bg-slate-800',
    ghost: 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800',
    danger:
      'bg-rose-600 text-white hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-500',
  };
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title} className={`${base} ${sizes} ${variants[variant]} ${className}`}>
      {children}
    </button>
  );
}

export function Input({
  className = '',
  ...props
}: React.InputHTMLAttributes<HTMLInputElement>) {
  const hasWidth = /\bw-[a-zA-Z0-9_-]+/.test(className);
  return (
    <input
      {...props}
      className={`${hasWidth ? '' : 'w-full'} min-w-0 max-w-full min-h-[40px] sm:min-h-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 ${className}`}
    />
  );
}

export function Select({
  className = '',
  children,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const hasWidth = /\bw-[a-zA-Z0-9_-]+/.test(className);
  return (
    <select
      {...props}
      className={`${hasWidth ? '' : 'w-full'} min-w-0 max-w-full min-h-[40px] sm:min-h-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 ${className}`}
    >
      {children}
    </select>
  );
}

export function Textarea({
  className = '',
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`w-full min-w-0 max-w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 ${className}`}
    />
  );
}

export function Field({
  label,
  hint,
  children,
  className = '',
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block min-w-0 max-w-full text-xs font-medium text-slate-600 dark:text-slate-300 ${className}`}>
      <span className="mb-1 block">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] font-normal text-slate-500 dark:text-slate-400">{hint}</span>}
    </label>
  );
}

export function SearchBar({
  value,
  onChange,
  placeholder = 'Rechercher…',
  className = '',
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const hasWidth = /\b(w-|flex-1|min-w-|max-w-)/.test(className);
  return (
    <div className={`relative min-w-0 max-w-full ${hasWidth ? '' : 'w-full sm:w-60'} ${className}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="pl-9 pr-8"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Effacer la recherche"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function SectionCard({
  title,
  subtitle,
  action,
  children,
  className = '',
  collapsible = false,
  defaultOpen,
  summary,
}: {
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  summary?: string;
}) {
  const [open, setOpen] = useState<boolean>(() => (defaultOpen !== undefined ? defaultOpen : !collapsible));
  const isExpanded = collapsible ? open : true;

  return (
    <section
      className={`rounded-xl border border-slate-200 bg-white p-3 sm:p-5 dark:border-slate-800 dark:bg-slate-900 ${className}`}
    >
      {(title || action) && (
        <div
          className={`flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-3 ${
            isExpanded ? 'mb-3 sm:mb-4' : ''
          }`}
        >
          {collapsible ? (
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
              className="group flex min-h-[44px] w-full min-w-0 items-start gap-2.5 rounded-lg py-0.5 text-left transition-colors hover:text-blue-700 sm:w-auto sm:flex-1 sm:basis-[260px] dark:hover:text-blue-300"
            >
              <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition-colors group-hover:border-blue-300 group-hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  {title && (
                    <h2 className="break-words text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
                      {title}
                    </h2>
                  )}
                  {summary && (
                    <span className="font-mono text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                      {summary}
                    </span>
                  )}
                </div>
                {subtitle && (
                  <p className="mt-0.5 break-words [overflow-wrap:anywhere] text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                    {subtitle}
                  </p>
                )}
              </div>
            </button>
          ) : (
            <div className="w-full min-w-0 sm:w-auto sm:flex-1 sm:basis-[260px]">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                {title && (
                  <h2 className="break-words text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100">
                    {title}
                  </h2>
                )}
                {summary && (
                  <span className="font-mono text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                    {summary}
                  </span>
                )}
              </div>
              {subtitle && (
                <p className="mt-0.5 break-words [overflow-wrap:anywhere] text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                  {subtitle}
                </p>
              )}
            </div>
          )}
          {action && (
            <div
              className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end"
              onClick={(e) => e.stopPropagation()}
            >
              {action}
            </div>
          )}
        </div>
      )}
      {isExpanded && children}
    </section>
  );
}

export function FormulaTooltip({
  title,
  formula,
  note,
  align = 'right',
}: {
  title?: string;
  formula: string;
  note?: string;
  align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('touchstart', onPointer, { passive: true });
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('touchstart', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div
      ref={wrapRef}
      className="relative inline-flex items-center"
      onMouseEnter={() => {
        if (typeof window !== 'undefined' && window.matchMedia('(hover: hover)').matches) {
          setOpen(true);
        }
      }}
      onMouseLeave={() => {
        if (typeof window !== 'undefined' && window.matchMedia('(hover: hover)').matches) {
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        aria-label={title ? `Formule : ${title}` : 'Voir la formule de calcul'}
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors sm:h-6 sm:w-6 ${
          open
            ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
            : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200'
        }`}
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && (
        <div
          role="tooltip"
          onClick={(e) => e.stopPropagation()}
          className={`absolute top-full z-40 mt-1.5 w-64 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-3 text-left text-xs shadow-xl sm:w-72 dark:border-slate-700 dark:bg-slate-900 ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          {title && (
            <div className="mb-1 flex items-center justify-between gap-2 font-semibold text-slate-900 dark:text-slate-100">
              <span>{title}</span>
              <button
                type="button"
                aria-label="Fermer l’info-bulle"
                onClick={() => setOpen(false)}
                className="rounded p-0.5 text-slate-400 hover:text-slate-700 sm:hidden dark:hover:text-slate-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          <div className="font-mono text-[11px] leading-relaxed text-blue-700 dark:text-blue-300">{formula}</div>
          {note && <div className="mt-1.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">{note}</div>}
        </div>
      )}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  sub,
  tone = 'neutral',
  formula,
  formulaTitle,
  formulaNote,
  clickHint,
  onClick,
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: 'neutral' | 'ok' | 'warn' | 'bad';
  formula?: string;
  formulaTitle?: string;
  formulaNote?: string;
  clickHint?: string;
  onClick?: () => void;
}) {
  const toneClass =
    tone === 'ok'
      ? 'text-emerald-700 dark:text-emerald-400'
      : tone === 'warn'
        ? 'text-amber-700 dark:text-amber-400'
        : tone === 'bad'
          ? 'text-rose-700 dark:text-rose-400'
          : 'text-slate-900 dark:text-slate-100';

  const cardClass = `relative rounded-xl border border-slate-200 bg-white text-left transition-colors dark:border-slate-800 dark:bg-slate-900 ${
    onClick ? 'hover:border-blue-400 hover:bg-slate-50/60 dark:hover:border-blue-500 dark:hover:bg-slate-800/40' : ''
  }`;

  const body = (
    <>
      <div className={`text-[11px] font-medium leading-tight text-slate-500 sm:text-xs dark:text-slate-400 ${formula ? 'pr-6' : ''}`}>
        {label}
      </div>
      <div className={`mt-1 truncate font-mono text-sm font-semibold tabular-nums sm:mt-1.5 sm:text-lg ${toneClass}`}>{value}</div>
      {(sub || onClick) && (
        <div className="mt-1 flex items-center justify-between gap-1.5 text-[10px] text-slate-500 sm:text-xs dark:text-slate-400">
          <span className="min-w-0 truncate">{sub || ''}</span>
          {onClick && (
            <span className="hidden shrink-0 font-medium text-blue-600 sm:inline dark:text-blue-400">
              {clickHint || 'Ouvrir →'}
            </span>
          )}
        </div>
      )}
    </>
  );

  return (
    <div className={cardClass}>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="block h-full w-full cursor-pointer rounded-xl p-2.5 text-left transition-colors active:bg-slate-100/80 sm:p-4 dark:active:bg-slate-800/70"
        >
          {body}
        </button>
      ) : (
        <div className="p-2.5 sm:p-4">{body}</div>
      )}
      {formula && (
        <div className="absolute top-1.5 right-1.5 z-10 sm:top-2.5 sm:right-2.5">
          <FormulaTooltip title={formulaTitle || label} formula={formula} note={formulaNote} />
        </div>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center dark:border-slate-700">
      <p className="text-sm font-medium text-slate-800 dark:text-slate-200">{title}</p>
      {description && <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">{description}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-9 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
      ))}
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  size = 'lg',
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: React.ReactNode;
}) {
  const openerRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open) {
      openerRef.current = document.activeElement as HTMLElement | null;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      document.addEventListener('keydown', onKey);
      return () => {
        document.removeEventListener('keydown', onKey);
        openerRef.current?.focus?.();
      };
    }
  }, [open, onClose]);

  if (!open) return null;
  const maxW =
    size === 'sm'
      ? 'max-w-md'
      : size === 'md'
        ? 'max-w-xl'
        : size === 'xl'
          ? 'max-w-4xl'
          : 'max-w-2xl';
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 pt-6 pb-safe backdrop-blur-[1px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className={`flex max-h-[92dvh] w-full ${maxW} flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-xl sm:rounded-xl dark:border-slate-800 dark:bg-slate-900`}
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <h2 className="break-words text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
            {subtitle && <p className="mt-0.5 break-words text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="max-w-full overflow-x-hidden overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">{children}</div>
      </div>
    </div>
  );
}

/** Replaces native window.confirm() for reliable behavior in iframes, WebViews & mobile */
export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirmer',
  danger = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onCancel} size="sm">
      <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>
          Annuler
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function Pagination({
  page,
  totalItems,
  pageSize,
  onPage,
}: {
  page: number;
  totalItems: number;
  pageSize: number;
  onPage: (p: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  if (totalPages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
      <span className="tabular-nums">
        Page {page} / {totalPages} · {totalItems} résultat{totalItems > 1 ? 's' : ''}
      </span>
      <div className="flex gap-1.5">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Précédent
        </Button>
        <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          Suivant
        </Button>
      </div>
    </div>
  );
}

export interface ToastMessage {
  id: string;
  text: string;
  kind: 'ok' | 'err' | 'info';
}

export function ToastContainer({ toasts, onDismiss }: { toasts: ToastMessage[]; onDismiss: (id: string) => void }) {
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed left-3 right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] z-[60] flex flex-col gap-2 sm:left-auto sm:right-4 sm:max-w-md lg:bottom-5">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`pointer-events-auto flex max-w-full items-start gap-2.5 overflow-hidden rounded-lg border px-3.5 py-3 text-xs sm:px-4 sm:text-sm shadow-lg ${
            t.kind === 'err'
              ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-100'
              : t.kind === 'info'
                ? 'border-blue-200 bg-blue-50 text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-100'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-100'
          }`}
        >
          {t.kind === 'err' ? (
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          ) : t.kind === 'info' ? (
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span className="min-w-0 flex-1 break-words">{t.text}</span>
          <button type="button" onClick={() => onDismiss(t.id)} aria-label="Fermer" className="shrink-0 opacity-60 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Erreur inattendue.' };
  }
  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed && parsed.error) friendly = `${parsed.error} (${parsed.operationType} ${parsed.path || ''})`;
      } catch {
        // plain error string
      }
      return (
        <div className="pt-safe pb-safe flex min-h-dvh items-center justify-center bg-slate-50 p-4 sm:p-6 dark:bg-slate-950">
          <div className="max-w-lg rounded-xl border border-rose-200 bg-white p-6 dark:border-rose-900 dark:bg-slate-900">
            <h1 className="text-lg font-semibold text-rose-700 dark:text-rose-400">Une erreur est survenue</h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{friendly}</p>
            <div className="mt-4">
              <Button variant="primary" onClick={() => window.location.reload()}>
                Recharger l’application
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function TabBar<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: T; label: string; count?: number }>;
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="no-scrollbar flex w-full max-w-full min-w-0 items-center gap-1 overflow-x-auto snap-x snap-mandatory touch-pan-x rounded-lg bg-slate-100 p-1 sm:w-auto dark:bg-slate-800/80">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onChange(tab.id)}
          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            active === tab.id
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span className="font-mono text-[11px] opacity-70 tabular-nums">{tab.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}
