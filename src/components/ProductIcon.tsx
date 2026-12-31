import React from 'react';
import {
  AppWindow,
  Boxes,
  Building2,
  Cloud,
  Cpu,
  GraduationCap,
  Landmark,
  Layers,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Stethoscope,
  Store,
  Truck,
  Utensils,
  Wrench,
} from 'lucide-react';

export const PRODUCT_ICON_OPTIONS = [
  { value: 'auto', label: 'Automatique (selon catégorie)' },
  { value: 'app', label: 'Application bureau / Web' },
  { value: 'mobile', label: 'Application Mobile / Android' },
  { value: 'pos', label: 'Caisse / Commerce / Boutique' },
  { value: 'stock', label: 'Stock / Entrepôt' },
  { value: 'logistics', label: 'Logistique / Livraison' },
  { value: 'health', label: 'Santé / Pharmacie' },
  { value: 'education', label: 'Éducation / Formation' },
  { value: 'food', label: 'Restauration / Hôtel' },
  { value: 'finance', label: 'Finance / Comptabilité' },
  { value: 'realestate', label: 'Immobilier / Bâtiment' },
  { value: 'cloud', label: 'SaaS / Cloud / API' },
  { value: 'industry', label: 'Production / Industrie' },
  { value: 'security', label: 'Sécurité / Licences' },
  { value: 'service', label: 'Prestation / Sur mesure' },
  { value: 'ai', label: 'IA / Automatisation' },
] as const;

export function resolveProductIconKey(input: {
  icon?: string;
  category?: string;
  type?: string;
  name?: string;
  productId?: string;
}): string {
  const explicit = String(input.icon || '').trim().toLowerCase();
  if (explicit && explicit !== 'auto') return explicit;
  const hay = [input.category, input.type, input.name, input.productId].join(' ').toLowerCase();
  if (/sant|pharm|médic|medic|clinique|labo/.test(hay)) return 'health';
  if (/caisse|pos|boutique|vente|commerce|magasin|shop/.test(hay)) return 'pos';
  if (/stock|invent|entrep/.test(hay)) return 'stock';
  if (/logist|transport|livrais|flotte|colis/.test(hay)) return 'logistics';
  if (/éduc|educ|école|ecole|format|univ|élève|eleve/.test(hay)) return 'education';
  if (/restau|hôtel|hotel|café|bar|cuisine|menu/.test(hay)) return 'food';
  if (/finan|compta|banque|microfin|trésor|treso|paie/.test(hay)) return 'finance';
  if (/immob|locat|loyer|bâti|immo/.test(hay)) return 'realestate';
  if (/mobile|android|apk|ios|tablette/.test(hay)) return 'mobile';
  if (/cloud|saas|sync|api|web/.test(hay)) return 'cloud';
  if (/prod|industr|usine|atelier|cpu/.test(hay)) return 'industry';
  if (/sécur|secur|licence|auth|guard|appforge/.test(hay)) return 'security';
  if (/ia|ai|smart|studio|conception/.test(hay)) return 'ai';
  if (/sur mesure|prestation|maint|support/.test(hay)) return 'service';
  return 'app';
}

const ICON_MAP: Record<string, { Icon: React.ComponentType<{ className?: string }>; bg: string }> = {
  app: { Icon: AppWindow, bg: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400' },
  mobile: { Icon: Smartphone, bg: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400' },
  pos: { Icon: Store, bg: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400' },
  stock: { Icon: Boxes, bg: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400' },
  logistics: { Icon: Truck, bg: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400' },
  health: { Icon: Stethoscope, bg: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400' },
  education: { Icon: GraduationCap, bg: 'bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400' },
  food: { Icon: Utensils, bg: 'bg-orange-50 text-orange-600 dark:bg-orange-950/60 dark:text-orange-400' },
  finance: { Icon: Landmark, bg: 'bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400' },
  realestate: { Icon: Building2, bg: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
  cloud: { Icon: Cloud, bg: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-950/60 dark:text-cyan-400' },
  industry: { Icon: Cpu, bg: 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300' },
  security: { Icon: ShieldCheck, bg: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300' },
  service: { Icon: Wrench, bg: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300' },
  ai: { Icon: Sparkles, bg: 'bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400' },
};

export function ProductIcon({
  icon,
  category,
  type,
  name,
  productId,
  size = 'md',
}: {
  icon?: string;
  category?: string;
  type?: string;
  name?: string;
  productId?: string;
  size?: 'sm' | 'md';
}) {
  const key = resolveProductIconKey({ icon, category, type, name, productId });
  const entry = ICON_MAP[key] || { Icon: Layers, bg: 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400' };
  const Icon = entry.Icon;
  const boxCls = size === 'sm' ? 'h-7 w-7 rounded-lg' : 'h-8 w-8 rounded-lg';
  const iconCls = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';
  return (
    <span className={`inline-flex shrink-0 items-center justify-center border border-slate-200/70 dark:border-slate-700/70 ${boxCls} ${entry.bg}`}>
      <Icon className={iconCls} />
    </span>
  );
}
