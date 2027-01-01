import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  FileCheck2,
  HardDrive,
  KeyRound,
  Printer,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { APP_VERSION, PERMS, RESOURCES, ROLES } from '../domain/domain';
import type { MemberRecord, ResourceKey, RouteId } from '../types';
import { Button, SearchBar, SectionCard } from './ui';

interface GuideTopic {
  id: string;
  title: string;
  category: string;
  summary: string;
  steps: string[];
  targetRoute?: RouteId;
  actionLabel?: string;
}

const RESOURCE_LABELS: Record<ResourceKey, string> = {
  dashboard: 'Tableau de bord',
  crm: 'Clients, Prospects',
  conception: 'Conceptions CDC',
  catalogue: 'Applications',
  ventes: 'Facturation',
  paiements: 'Validation paiements',
  projets: 'Projets',
  licences: 'Licences Cloud',
  telechargements: 'Téléchargements',
  operations: 'Livraisons SAV',
  finance: 'Finance, Tréso',
  reporting: 'Analyses BI',
  admin: 'Paramètres',
  journal: 'Journal d’audit',
  guide: 'Guide utilisateur',
};

const TOPICS: GuideTopic[] = [
  {
    id: 'activation_v31',
    title: 'Activation obligatoire AppForge V3.1 et mode hors ligne',
    category: 'Licence, Sécurité',
    summary:
      'Dès le lancement, l’application exige une licence active ou un essai officiel de 7 jours validé par le Worker Cloudflare V3.1 (aucun mode hors ligne libre sans activation).',
    steps: [
      '1. Au premier démarrage, saisissez votre clé de licence commerciale / OWNER MASTER ou démarrez votre essai officiel de 7 jours (calculé côté serveur).',
      '2. L’appareil conserve une preuve signée ECDSA P-256 vérifiée automatiquement au lancement et au retour en ligne.',
      '3. Toutes vos données métier (clients, conceptions, devis, factures, licences) fonctionnent en stockage local rapide, même hors connexion après activation.',
      '4. La connexion Google / Firebase n’est plus demandée au démarrage : elle sert uniquement pour l’Assistant IA et la sauvegarde optionnelle de l’historique IA.',
    ],
    targetRoute: 'admin',
    actionLabel: 'Voir le statut de licence et sauvegardes',
  },
  {
    id: 'parcours',
    title: 'Parcours commercial complet (6 étapes)',
    category: 'Workflow métier',
    summary:
      'Suivez un client de la première prise de contact jusqu’à l’activation de sa licence V3 dans Cloudflare D1 sans rupture ni erreur financière.',
    steps: [
      '1. Enregistrez le prospect dans Clients (besoin, source, budget estimé).',
      '2. Ouvrez Studio Projets → Conceptions CDC depuis la fiche prospect : paramétrez plateformes, modules, thème, règles V3 et laissez l’IA pré-remplir le cahier des charges.',
      '3. Générez le Devis directement depuis l’étape 6 : le cahier des charges est automatiquement rattaché en annexe et les lignes chiffrées sont pré-remplies.',
      '4. Envoyez ou partagez le devis (PDF multi-pages avec annexe, WhatsApp, Messenger ou texte), puis acceptez-le et convertissez-le en Bon de commande.',
      '5. Émettez la facture d’acompte, déclarez le paiement et faites-le confirmer par la Direction : le Projet Circuit B débloque alors les étapes de conception, dev et livraison.',
      '6. Une fois la commande soldée, émettez la licence AppForge V3 synchronisée sur Cloudflare D1 (avec code d’activation remis une seule fois au client).',
    ],
    targetRoute: 'dashboard',
    actionLabel: 'Voir le parcours sur le tableau de bord',
  },
  {
    id: 'parcours_direct',
    title: 'Parcours direct Studio R&D (sans devis ni commande)',
    category: 'Workflow direct AppForge',
    summary:
      'Créez une application directement depuis un projet interne (ou client), enregistrez-la dans Applications et Cloudflare D1 Admin, puis émettez des licences sans passer par le circuit commercial.',
    steps: [
      '1. Dans « Studio Projets », créez un projet (client ou interne R&D) ou générez-le depuis Conceptions CDC en 1 clic.',
      '2. Ouvrez la fiche projet et cliquez sur « Créer et enregistrer dans AppForge » : renseignez le Product ID, la version et la politique Cloud V3.',
      '3. Cochez l’enregistrement Cloudflare D1 pour créer automatiquement l’application et sa politique dans AppForge Admin (/admin/apps).',
      '4. Depuis le projet ou Applications, lancez « Émettre une licence » (OWNER MASTER, essai 7 jours, interne ou commerciale).',
    ],
    targetRoute: 'projets',
    actionLabel: 'Ouvrir Studio Projets',
  },
  {
    id: 'd1_external',
    title: 'Règles V3, Licences commerciales, OWNER MASTER et Essais 7j',
    category: 'Licences, Cloud D1',
    summary:
      'Consultez la politique AppForge V3 complète de A à Z dans Licences Cloud → Politique V3 : licences clients avec paiement confirmé, OWNER MASTER ou test interne exemptés, essais 7 jours serveur et sauvegarde sécurisée des codes.',
    steps: [
      'Licences commerciales (mensuelle, annuelle, à vie) sur Cloudflare D1 : exigent une application enregistrée, un client titulaire, un mode V3 compatible, une référence et un paiement confirmé.',
      'OWNER MASTER, test 24 h (test_day) et attribution directe/gratuite : dispensés de paiement client ; le Worker reçoit automatiquement la référence d’exemption et le mode owner_master si applicable.',
      'Conservation des codes (hash SHA-256 côté D1) : copiez ou sauvegardez immédiatement les codes émis (sauvegarde JSON / Download/backup) car le Worker ne stocke que le hash.',
      'Tableau des essais 7j actifs et suppression auditée : l’onglet « Essais 7 j » suit startedAt/expiresAt serveur, et toute suppression de licence révoquée est inscrite au Journal d’audit.',
    ],
    targetRoute: 'licences',
    actionLabel: 'Ouvrir Licences Cloud et Politique V3',
  },
  {
    id: 'cdc_annexe',
    title: 'Cahier des charges en annexe du Devis',
    category: 'Conception, Devis',
    summary:
      'Le cahier des charges (CDC) est stocké comme fiche structurée et lié bidirectionnellement au devis : il s’imprime en annexe A4 et s’ajoute au partage WhatsApp/Messenger.',
    steps: [
      'Depuis Conceptions CDC (étape 6), cliquez sur « Créer un devis pré-rempli » : le devis lie automatiquement le dossier CDC.',
      'Dans tout devis nouveau ou brouillon, sélectionnez vos applications (actives ou inactives avec prix affiché) ou rattachez un cahier des charges en annexe.',
      'Dans Applications, choisissez une catégorie dans la liste déroulante ou ajoutez une nouvelle catégorie réutilisable, et créez un devis, une licence ou une charge publicitaire directement depuis la ligne.',
      'Dans la fenêtre Partager (WhatsApp, Messenger, Texte), le résumé du cahier des charges annexé est automatiquement ajouté au message du devis.',
    ],
    targetRoute: 'conception',
    actionLabel: 'Ouvrir Conceptions CDC',
  },
  {
    id: 'print_share',
    title: 'Impression PDF multi-pages et Partage WhatsApp / Messenger',
    category: 'Documents, Diffusion',
    summary:
      'Tous les documents (Devis + annexe CDC, Commandes, Factures, Reçus, Avoirs, Licences, Cahiers des charges) s’impriment en A4 multi-pages et se partagent en un clic.',
    steps: [
      'Cliquez sur l’icône Imprimer sur n’importe quelle ligne ou dossier, puis « Imprimer / PDF » et choisissez « Enregistrer au format PDF » dans votre navigateur.',
      'En cas de blocage dans un navigateur embarqué ou pour archiver hors-ligne, utilisez le bouton « HTML imprimable » pour télécharger un fichier A4 autonome prêt à imprimer.',
      'Cliquez sur l’icône Partager pour ouvrir l’assistant de diffusion : choisissez le format Détaillé ou Court (chat), ajustez le texte si besoin, puis cliquez sur WhatsApp, Copier et Messenger, E-mail ou .txt.',
      'Pour Messenger, le texte complet est copié automatiquement dans votre presse-papiers avant l’ouverture de Messenger : faites Ctrl+V (ou Coller) dans la discussion client.',
    ],
    targetRoute: 'ventes',
    actionLabel: 'Aller dans Facturation',
  },
  {
    id: 'ai_backup',
    title: 'Assistant IA (clé serveur), Verrou PIN/Biométrie et Backup',
    category: 'IA, Sécurité',
    summary:
      'Configurez votre clé API Gemini côté serveur, protégez l’ouverture de l’application par code PIN 4 chiffres + biométrie, et sauvegardez dans Download/backup.',
    steps: [
      'Clé API Gemini : pour votre sécurité, la clé n’est jamais saisie dans l’interface web. Obtenez votre clé sur https://aistudio.google.com/apikey et ajoutez-la sous GEMINI_API_KEY dans Settings → Secrets (proxy /api/ai/*).',
      'Verrou d’ouverture PIN et Biométrie : dans Paramètres → Sécurité PIN, activez le code PIN à 4 chiffres (chiffré PBKDF2 SHA-256), le reverrouillage au retour et la biométrie si votre appareil la prend en charge.',
      'Dans Paramètres → Sauvegardes, utilisez le comparateur Local vs Cloud anti-suppression pour détecter tout écart et lancer une fusion additive sans jamais effacer de dossiers locaux.',
      'Le bouton « Sauvegarder » enregistre un instantané dans le navigateur et écrit automatiquement dans Download/backup sur Android (Capacitor) ou dans votre dossier Backup / Téléchargements sur navigateur/PWA.',
    ],
    targetRoute: 'admin',
    actionLabel: 'Ouvrir Paramètres',
  },
  {
    id: 'finance_module',
    title: 'Finance : Charges par App, Résultat, Trésorerie, Créances, Dettes',
    category: 'Pilotage financier',
    summary:
      'Affectez vos dépenses et budgets publicitaires (Meta Ads, Google Ads, Cloud) à chaque application, calculez le résultat net par app et pilotez trésorerie, créances et dettes.',
    steps: [
      '1. Charges et Pub : imputez hébergement, publicité ciblée, salaires ou achats fournisseurs à une application précise pour suivre son coût réel.',
      '2. Compte de Résultat : calcule la marge nette globale et par application (CA net facturé moins charges et publicités affectées) avec analyses BI intégrées.',
      '3. Trésorerie : consolide automatiquement encaissements clients, charges décaissées, remboursements de dettes et apports/retraits manuels par compte.',
      '4. Créances et Dettes : répertorie factures clients impayées ainsi que dettes fournisseurs, charges à payer, emprunts et charges sociales/fiscales.',
    ],
    targetRoute: 'finance',
    actionLabel: 'Ouvrir Finance',
  },
];

export function GuideView({
  member,
  onNavigate,
}: {
  member: MemberRecord;
  onNavigate: (r: RouteId) => void;
}) {
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();

  const visibleTopics = useMemo(() => {
    if (!term) return TOPICS;
    return TOPICS.filter((t) =>
      [t.title, t.category, t.summary, ...t.steps].join(' ').toLowerCase().includes(term)
    );
  }, [term]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400">
            <BookOpen className="h-4 w-4" />
            <span>Documentation intégrée · AppForge Studio Business Ultimate</span>
            <span className="rounded bg-blue-100 px-1.5 py-0.2 font-mono text-[10px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
              {APP_VERSION}
            </span>
          </div>
          <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">
            Guide utilisateur et bonnes pratiques métier
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Opérateur local actif : <strong>{member.name}</strong> ({member.role}). Retrouvez l’activation V3.1, la synchronisation Cloudflare D1 multi-applications, la protection anti-suppression et le parcours commercial complet.
          </p>
        </div>
        <SearchBar value={search} onChange={setSearch} placeholder="Rechercher dans le guide…" />
      </div>

      {/* Quick highlights */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { icon: Sparkles, title: 'Conception + IA', text: 'Pré-remplissage intelligent du cahier des charges (Google requis uniquement pour l’IA).', route: 'conception' as RouteId },
          { icon: FileCheck2, title: 'Devis + Annexe CDC', text: 'Liaison directe du cahier des charges dans le PDF et le partage.', route: 'ventes' as RouteId },
          { icon: Printer, title: 'PDF multi-pages et Partage', text: 'Impression A4 complète, HTML autonome, WhatsApp, Messenger et Texte.', route: 'ventes' as RouteId },
          { icon: ShieldCheck, title: 'Cloudflare D1 et Coffre PIN', text: 'Toutes vos licences D1 visibles et modifiables + sauvegarde Download/backup.', route: 'licences' as RouteId },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.title}
              type="button"
              onClick={() => onNavigate(card.route)}
              className="rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-600"
            >
              <Icon className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">{card.title}</div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{card.text}</p>
            </button>
          );
        })}
      </div>

      {/* Detailed Topics */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {visibleTopics.map((topic) => (
          <SectionCard
            key={topic.id}
            title={topic.title}
            subtitle={topic.category}
            summary={`${topic.steps.length} étapes`}
            collapsible
            action={
              topic.targetRoute && topic.actionLabel ? (
                <Button size="sm" variant="secondary" onClick={() => onNavigate(topic.targetRoute!)}>
                  Ouvrir <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              ) : undefined
            }
          >
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{topic.summary}</p>
            <ol className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-700 dark:border-slate-800 dark:text-slate-300">
              {topic.steps.map((st) => (
                <li key={st} className="leading-relaxed">{st}</li>
              ))}
            </ol>
          </SectionCard>
        ))}
      </div>

      {/* Shortcuts & Icons Reference */}
      <SectionCard
        title="Raccourcis clavier et icônes rapides"
        subtitle="Gagnez du temps au quotidien"
        summary="3 raccourcis"
        collapsible
      >
        <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <Search className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Ctrl+K / Cmd+K</div>
              <div className="text-slate-500 dark:text-slate-400">Recherche instantanée globale dans toute l’application.</div>
            </div>
          </div>
          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <Share2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Icône Partager</div>
              <div className="text-slate-500 dark:text-slate-400">Format court ou détaillé vers WhatsApp, Messenger (auto-copié), E-mail ou .txt.</div>
            </div>
          </div>
          <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3 dark:border-slate-800">
            <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">Bouton Sauvegarder</div>
              <div className="text-slate-500 dark:text-slate-400">Double sauvegarde locale navigateur + dossier Download/Backup.</div>
            </div>
          </div>
        </div>
      </SectionCard>

      {/* Live RBAC Permissions Matrix */}
      <SectionCard
        title="Matrice des droits par rôle (RBAC)"
        subtitle="R = Lecture seule · R/W = Lecture et écriture · — = Non autorisé"
        summary="7 profils · 15 modules"
        collapsible
        action={
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            <KeyRound className="h-3.5 w-3.5" /> Votre rôle : {member.role}
          </span>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
              <tr>
                <th className="py-2 pr-3 font-medium">Module</th>
                {ROLES.map((r) => (
                  <th key={r} className={`px-2 py-2 text-center font-medium ${r === member.role ? 'text-blue-600 dark:text-blue-400 font-bold' : ''}`}>
                    {r}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {RESOURCES.map((res) => (
                <tr key={res} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">{RESOURCE_LABELS[res]}</td>
                  {ROLES.map((r) => {
                    const lvl = PERMS[r]?.[res];
                    return (
                      <td key={r} className="px-2 py-2 text-center font-mono">
                        {lvl === 'rw' ? (
                          <span className="font-semibold text-emerald-700 dark:text-emerald-400">R/W</span>
                        ) : lvl === 'r' ? (
                          <span className="text-sky-700 dark:text-sky-400">R</span>
                        ) : (
                          <span className="text-slate-300 dark:text-slate-700">—</span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
}
