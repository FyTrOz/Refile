// État partagé de l'application : session, thème, toasts, dialogues.

import { api, definirCsrf } from './api.js';
import { capacites } from './capacites.svelte.js';

/**
 * @typedef {{ id: number, identifiant: string, nom: string, email: string | null, role: string, totp: boolean, mdpProvisoire?: boolean }} Utilisateur
 */

export const session = $state({
  charge: false,
  /** @type {Utilisateur | null} */
  utilisateur: null,
  installation: false,
  installationLocale: true,
  serveur: 'Mon serveur',
  version: '',
  /** Envois : taille des morceaux et taille maximale d'un fichier (null : sans limite). */
  envoi: { morceau: 8 * 1024 * 1024, /** @type {number | null} */ tailleMax: null },
  /** @type {{ limite: number | null, utilise: number } | null} */
  quota: null,
});

/** @param {any} donnees réponse de /api/session (ou d'une connexion) */
export function appliquerSession(donnees) {
  definirCsrf(donnees.csrf ?? null);
  session.utilisateur = donnees.utilisateur ?? null;
  session.installation = Boolean(donnees.installation);
  session.installationLocale = Boolean(donnees.installationLocale);
  session.serveur = donnees.serveur ?? session.serveur;
  session.version = donnees.version ?? session.version;
  if (donnees.envoi) session.envoi = donnees.envoi;
  session.quota = donnees.quota ?? null;
  capacites.medias = Boolean(donnees.medias);
  session.charge = true;
}

export async function chargerSession() {
  appliquerSession(await api('/session'));
}

/* ---------- Mouvement réduit et View Transitions ---------- */

export const mouvementReduit = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Applique un changement d'écran avec la View Transitions API quand elle est
 * disponible, sinon directement (le repli CSS anime l'entrée).
 * @param {() => void | Promise<void>} changer
 */
export function transition(changer) {
  const doc = /** @type {any} */ (document);
  // Onglet masqué : la transition attendrait une image qui ne vient pas.
  if (typeof doc.startViewTransition !== 'function' || mouvementReduit() || document.visibilityState !== 'visible') {
    return Promise.resolve(changer());
  }
  return doc.startViewTransition(changer).updateCallbackDone;
}

/* ---------- Thème ---------- */

export const theme = $state({ valeur: document.documentElement.dataset.theme === 'sombre' ? 'sombre' : 'clair' });

export function basculerTheme() {
  const suivant = theme.valeur === 'sombre' ? 'clair' : 'sombre';
  transition(() => {
    theme.valeur = suivant;
    document.documentElement.dataset.theme = suivant;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', suivant === 'sombre' ? '#141716' : '#F6F2EA');
  });
  try {
    localStorage.setItem('refile-theme', suivant);
  } catch {
    // Stockage indisponible (navigation privée stricte) : le thème vaut pour la session.
  }
}

/* ---------- Toasts ---------- */

/**
 * @typedef {{ id: number, texte: string, sous?: string, ico?: string, action?: { libelle: string, faire: () => void },
 *   duree: number, sortie?: boolean, progres?: number, persistant?: boolean }} Toast
 */

let prochainToast = 1;
export const toasts = $state({ /** @type {Toast[]} */ liste: [] });

/** @param {number} id */
export function retirerToast(id) {
  const t = toasts.liste.find((x) => x.id === id);
  if (!t || t.sortie) return;
  t.sortie = true;
  setTimeout(() => {
    toasts.liste = toasts.liste.filter((x) => x.id !== id);
  }, mouvementReduit() ? 0 : 250);
}

/**
 * Affiche un toast. Avec une action (« Annuler »), il reste 8 s. `persistant` :
 * reste jusqu'à retirerToast (envoi en cours, avec `progres` entre 0 et 1).
 * @param {string} texte
 * @param {{ sous?: string, ico?: string, action?: { libelle: string, faire: () => void }, duree?: number,
 *   progres?: number, persistant?: boolean }} [options]
 */
export function toast(texte, options = {}) {
  const duree = options.duree ?? (options.action ? 8000 : 3500);
  const t = { id: prochainToast++, texte, duree, ...options };
  const persistants = toasts.liste.filter((x) => x.persistant);
  const autres = toasts.liste.filter((x) => !x.persistant);
  toasts.liste = [...persistants, ...autres.slice(-Math.max(1, 3 - persistants.length)), t];
  if (!options.persistant) setTimeout(() => retirerToast(t.id), duree);
  return t.id;
}

/**
 * Met à jour un toast affiché (progression d'un envoi).
 * @param {number} id
 * @param {{ texte?: string, sous?: string, progres?: number }} champs
 */
export function majToast(id, champs) {
  const t = toasts.liste.find((x) => x.id === id);
  if (t) Object.assign(t, champs);
}

/** @param {unknown} erreur */
export function toastErreur(erreur) {
  const message = erreur instanceof Error ? erreur.message : String(erreur);
  toast(message, { ico: 'alerte' });
}

/* ---------- Annonces pour les lecteurs d'écran ---------- */

export const annonce = $state({ texte: '' });

/** @param {string} texte */
export function annoncer(texte) {
  annonce.texte = '';
  queueMicrotask(() => {
    annonce.texte = texte;
  });
}

/* ---------- Dialogues et menu ---------- */

/**
 * @typedef {{ t: string, i: string, k?: string, faire: () => void, danger?: boolean, desactive?: boolean } | '-'} EntreeMenu
 */

export const ui = $state({
  palette: false,
  aide: false,
  compte: false,
  /** @type {{ x: number, y: number, titre?: string, entrees: EntreeMenu[], origine: HTMLElement | null } | null} */
  menu: null,
  tiroir: false,
  /** « Refilé récemment » ouvert en tiroir (écrans étroits, où il n'a pas de colonne). */
  histo: false,
  /** Incrémenté pour rendre le focus à la liste (après un dialogue, une navigation). */
  focusListe: 0,
  /** Incrémenté pour placer le curseur dans la recherche. */
  focusRecherche: 0,
  /** Un glisser depuis la liste est en cours (le comptoir s'éclaire). */
  glisse: false,
  /** Lasso en cours : le panneau de droite garde l'état du départ, la liste ne se réorganise pas sous le pointeur. */
  /** @type {boolean | null} */
  panneauFige: null,
  /** Choix d'un dossier en cours (déplacer, copier) : résolu par le dialogue. */
  /** @type {{ titre: string, verbe: string, exclure: { racine: string, chemin: string }[], resoudre: (d: { racine: string, chemin: string, nom: string } | null) => void } | null} */
  choix: null,
  corbeille: false,
  /** Comptoir déplié (lien, transfert, File-moi) : lot figé à l'ouverture. */
  /** @type {{ onglet: 'lien' | 'transfert' | 'filemoi', initial: string, lot: import('./partages.svelte.js').ElementLot[], duComptoir: boolean,
   *   locaux: File[], focusEmail: boolean, jeton: number } | null} */
  refiler: null,
  /** « Partagés avec moi » ouvert. */
  recus: false,
  /** Écran d'administration affiché à la place de l'explorateur. */
  admin: false,
  /** Fiche « Tous les détails » d'un élément. */
  /** @type {{ racine: string, chemin: string, nom: string, dossier: boolean, modifie?: number | null } | null} */
  details: null,
  /** Élément dont le nom est en cours de modification (`nouveau` : dossier qui vient d'être créé). */
  /** @type {{ cle: string, nouveau: boolean } | null} */
  edition: null,
});
