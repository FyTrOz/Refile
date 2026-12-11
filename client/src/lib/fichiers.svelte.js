// Actions qui modifient les fichiers : nouveau dossier, renommer, déplacer,
// copier, corbeille. Chacune propose « Annuler » ; le serveur vérifie les
// droits, le client ne fait que griser ce qui sera refusé.

import { api } from './api.js';
import { comptoir } from './comptoir.svelte.js';
import { annoncer, retirerToast, session, toast, toastErreur, ui } from './etat.svelte.js';
import { cleDe, ex, parentDe } from './explorateur.svelte.js';
import { compte } from './format.js';

/** @typedef {{ racine: string, chemin: string, nom?: string, dossier?: boolean, estRacine?: boolean }} Cible */
/** @typedef {{ racine: string, chemin: string, nom: string }} Destination */

/** Type des données glissées depuis la liste. */
export const TYPE_GLISSE = 'application/x-refile';

/** @param {string} chemin */
export const nomDe = (chemin) => chemin.slice(chemin.lastIndexOf('/') + 1);

/** @param {Cible} e */
const ref = ({ racine, chemin }) => ({ racine, chemin });

/** Nom affiché d'un lieu : le nom de la racine pour « / ». @param {{ racine: string, chemin: string }} d */
export function nomLieu(d) {
  if (d.chemin === '/') return ex.racines.find((r) => r.id === d.racine)?.nom ?? d.racine;
  return nomDe(d.chemin);
}

/** @param {{ nom?: string, chemin: string }[]} elements */
function libelle(elements) {
  return elements.length === 1 ? `« ${elements[0].nom ?? nomDe(elements[0].chemin)} »` : compte(elements.length, 'élément');
}

/* ---------- Ce que le lieu courant permet ---------- */

/** Le dossier ouvert accepte nouveaux dossiers et envois. */
export const peutEcrireIci = () => Boolean(ex.racine && !ex.recherche.active && ex.droits?.ecrire);

/** Dans une recherche, les droits varient d'un résultat à l'autre : le serveur tranche. @param {Cible[]} cibles */
export const peutSupprimer = (cibles) =>
  cibles.length > 0 && !cibles.some((e) => e.estRacine) && (ex.recherche.active || Boolean(ex.droits?.supprimer));

/** @param {Cible} e */
export const peutRenommer = (e) => !e.estRacine && (ex.recherche.active || Boolean(ex.droits?.ecrire));

/** Après une action : liste, comptoir (ses objets suivent) et quota à jour. @param {string[]} [noms] */
async function apres(noms = []) {
  await Promise.all([ex.actualiser({ noms }), comptoir.charger(), rafraichirQuota()]);
}

export async function rafraichirQuota() {
  try {
    session.quota = (await api('/compte/quota')).quota;
  } catch {
    // Sans importance : l'indication sera à jour au prochain chargement.
  }
}

/** Le lieu affiché est-il ce dossier ? @param {{ racine: string, chemin: string }} d */
const estIci = (d) => d.racine === ex.racine && d.chemin === ex.chemin && !ex.recherche.active;

/* ---------- Nouveau dossier ---------- */

export async function nouveauDossier() {
  if (!peutEcrireIci() || !ex.racine) return;
  try {
    const { element } = await api('/dossier/creer', {
      methode: 'POST',
      corps: { racine: ex.racine, chemin: ex.chemin, nom: 'Nouveau dossier', libre: true },
    });
    await ex.actualiser({ noms: [element.nom] });
    ui.edition = { cle: cleDe(element.racine, element.chemin), nouveau: true };
    annoncer(`Dossier « ${element.nom} » créé. Tapez son nom, puis Entrée.`);
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/* ---------- Renommer ---------- */

/** Ouvre la saisie du nom dans la liste. @param {Cible & { cle?: string }} e */
export function commencerRenommage(e) {
  if (!e || e.estRacine) {
    if (e?.estRacine) toast('Les lieux se renomment depuis l’administration.', { ico: 'info' });
    return;
  }
  ui.edition = { cle: e.cle ?? cleDe(e.racine, e.chemin), nouveau: false };
}

/**
 * Renomme. Rend true si c'est fait (la saisie se ferme), false sinon.
 * @param {Cible} e
 * @param {string} nom
 * @param {{ silencieux?: boolean }} [options]
 */
export async function renommer(e, nom, { silencieux = false } = {}) {
  try {
    const { element } = await api('/renommer', { methode: 'POST', corps: { racine: e.racine, chemin: e.chemin, nom } });
    const ancien = nomDe(element.ancien);
    await apres([element.nom]);
    if (!silencieux && ancien !== element.nom) {
      toast(`Renommé en « ${element.nom} »`, {
        ico: 'texte',
        action: { libelle: 'Annuler', faire: () => renommer(element, ancien, { silencieux: true }) },
      });
    }
    return true;
  } catch (erreur) {
    toastErreur(erreur);
    return false;
  }
}

/* ---------- Choisir un dossier ---------- */

/**
 * Ouvre le dialogue de choix d'un dossier ; rend la destination ou null.
 * @param {string} titre
 * @param {string} verbe
 * @param {{ racine: string, chemin: string }[]} [exclure] dossiers qu'on ne peut pas choisir (ceux qu'on déplace)
 * @returns {Promise<Destination | null>}
 */
export function choisirDossier(titre, verbe, exclure = []) {
  ui.choix?.resoudre(null);
  return new Promise((resoudre) => {
    ui.choix = { titre, verbe, exclure, resoudre };
  });
}

/* ---------- Déplacer, copier ---------- */

/**
 * @param {Cible[]} elements
 * @param {Destination | { racine: string, chemin: string }} dest
 * @param {{ silencieux?: boolean }} [options]
 */
export async function deplacer(elements, dest, { silencieux = false } = {}) {
  const cibles = elements.filter((e) => !e.estRacine);
  if (cibles.length === 0) return;
  try {
    const r = await api('/deplacer', {
      methode: 'POST',
      // « Annuler » remet aussi le nom d'origine (il a pu changer à l'arrivée).
      corps: { elements: cibles.map((e) => (silencieux && e.nom ? { ...ref(e), nom: e.nom } : ref(e))), destination: ref(dest) },
    });
    await apres(estIci(dest) ? r.resultats.map((/** @type {any} */ x) => x.nom) : []);
    if (silencieux) {
      annoncer('Déplacement annulé');
      return;
    }
    if (r.resultats.length === 0) {
      toast('Déjà à cet endroit', { ico: 'info' });
      return;
    }
    const n = r.resultats.length;
    toast(`${libelle(r.resultats)} déplacé${n > 1 ? 's' : ''} vers « ${nomLieu(dest)} »`, {
      ico: 'deplacer',
      sous: r.erreurs.length > 0 ? `${compte(r.erreurs.length, 'élément non déplacé', 'éléments non déplacés')} : ${r.erreurs[0].erreur}` : undefined,
      action: { libelle: 'Annuler', faire: () => remettre(r.resultats) },
    });
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/**
 * Remet des éléments déplacés à leur place d'origine, avec leur nom.
 * @param {{ racine: string, chemin: string, source: { racine: string, chemin: string, nom: string } }[]} resultats
 */
async function remettre(resultats) {
  /** @type {Record<string, { dest: { racine: string, chemin: string }, elements: Cible[] }>} */
  const groupes = {};
  for (const x of resultats) {
    const dest = { racine: x.source.racine, chemin: parentDe(x.source.chemin) };
    const cle = cleDe(dest.racine, dest.chemin);
    groupes[cle] ??= { dest, elements: [] };
    groupes[cle].elements.push({ racine: x.racine, chemin: x.chemin, nom: x.source.nom });
  }
  for (const { dest, elements } of Object.values(groupes)) await deplacer(elements, dest, { silencieux: true });
}

/**
 * @param {Cible[]} elements
 * @param {Destination | { racine: string, chemin: string }} dest
 */
export async function copier(elements, dest) {
  const cibles = elements.filter((e) => !e.estRacine);
  if (cibles.length === 0) return;
  const attente = cibles.length > 1 || cibles.some((e) => e.dossier) ? toast(`Copie de ${libelle(cibles)}…`, { ico: 'copier', persistant: true }) : null;
  try {
    const r = await api('/copier', { methode: 'POST', corps: { elements: cibles.map(ref), destination: ref(dest) } });
    await apres(estIci(dest) ? r.resultats.map((/** @type {any} */ x) => x.nom) : []);
    const n = r.resultats.length;
    toast(`${libelle(r.resultats)} copié${n > 1 ? 's' : ''} dans « ${nomLieu(dest)} »`, {
      ico: 'copier',
      action: { libelle: 'Annuler', faire: () => effacer(r.resultats) },
    });
  } catch (erreur) {
    toastErreur(erreur);
  } finally {
    if (attente !== null) retirerToast(attente);
  }
}

/**
 * « Annuler » d'une copie ou d'un envoi : les éléments créés disparaissent
 * pour de bon (l'original existe toujours, ils ne pèsent plus sur le quota).
 * @param {Cible[]} elements
 */
export async function effacer(elements) {
  try {
    const { supprimes } = await api('/corbeille', { methode: 'POST', corps: { elements: elements.map(ref) } });
    await api('/corbeille/supprimer', { methode: 'POST', corps: { ids: supprimes.map((/** @type {any} */ s) => s.id) } });
    await apres();
    annoncer('Annulé');
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/**
 * Choix du dossier, puis déplacement ou copie.
 * @param {Cible[]} elements
 * @param {'deplacer' | 'copier'} mode
 */
export async function rangerVers(elements, mode) {
  const cibles = elements.filter((e) => !e.estRacine);
  if (cibles.length === 0) return;
  const titre = `${mode === 'deplacer' ? 'Déplacer' : 'Copier'} ${libelle(cibles)} vers…`;
  const dest = await choisirDossier(titre, mode === 'deplacer' ? 'Déplacer ici' : 'Copier ici', cibles.filter((e) => e.dossier !== false));
  if (!dest) return;
  if (mode === 'deplacer') await deplacer(cibles, dest);
  else await copier(cibles, dest);
}

/* ---------- Corbeille ---------- */

/** @param {Cible[]} elements */
export async function mettreALaCorbeille(elements) {
  const cibles = elements.filter((e) => !e.estRacine);
  if (cibles.length === 0) return;
  try {
    const { supprimes } = await api('/corbeille', { methode: 'POST', corps: { elements: cibles.map(ref) } });
    ui.edition = null;
    await apres();
    const ids = supprimes.map((/** @type {any} */ s) => s.id);
    toast(`${libelle(supprimes)} mis à la corbeille`, {
      ico: 'corbeille',
      action: { libelle: 'Annuler', faire: () => restaurer(ids, { silencieux: true }) },
    });
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/**
 * @param {number[]} ids
 * @param {{ silencieux?: boolean }} [options]
 * @returns {Promise<any[]>} éléments restaurés
 */
export async function restaurer(ids, { silencieux = false } = {}) {
  try {
    const { restaures } = await api('/corbeille/restaurer', { methode: 'POST', corps: { ids } });
    const ici = restaures.filter((/** @type {any} */ x) => estIci({ racine: x.racine, chemin: parentDe(x.chemin) }));
    await apres(ici.map((/** @type {any} */ x) => x.nom));
    if (silencieux) annoncer('Restauré');
    else if (restaures.length > 0) toast(`${libelle(restaures)} restauré${restaures.length > 1 ? 's' : ''}`, { ico: 'retour' });
    return restaures;
  } catch (erreur) {
    toastErreur(erreur);
    return [];
  }
}

/* ---------- Glisser entre dossiers ---------- */

/** Éléments glissés depuis la liste (lisibles pendant le survol, contrairement à dataTransfer). */
let glissement = /** @type {Cible[]} */ ([]);

/** @param {Cible[]} elements */
export function debutGlissement(elements) {
  glissement = elements;
}

export function finGlissement() {
  glissement = [];
  ui.glisse = false;
}

/** Ctrl ou Alt pendant le dépôt : copie ; sinon déplacement. @param {DragEvent} ev */
const enCopie = (ev) => ev.ctrlKey || ev.altKey || ev.metaKey;

/**
 * Action Svelte : fait d'un élément (dossier de la liste, fil d'Ariane, lieu)
 * une cible de dépôt pour les éléments glissés. `null` : pas une cible.
 * @param {HTMLElement} noeud
 * @param {{ racine: string, chemin: string } | null} cible
 */
export function cibleDepot(noeud, cible) {
  let actuelle = cible;
  let profondeur = 0;

  /** @param {DragEvent} ev */
  const valide = (ev) => {
    const c = actuelle;
    if (!c || glissement.length === 0 || !ev.dataTransfer?.types.includes(TYPE_GLISSE)) return false;
    return !glissement.some((g) => g.racine === c.racine && (c.chemin === g.chemin || c.chemin.startsWith(`${g.chemin}/`)));
  };
  const eteindre = () => {
    profondeur = 0;
    noeud.classList.remove('cible-depot');
  };
  /** @param {DragEvent} ev */
  const entree = (ev) => {
    if (!valide(ev)) return;
    profondeur += 1;
    noeud.classList.add('cible-depot');
  };
  /** @param {DragEvent} ev */
  const passage = (ev) => {
    if (!valide(ev) || !ev.dataTransfer) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = enCopie(ev) ? 'copy' : 'move';
  };
  const sortie = () => {
    profondeur = Math.max(0, profondeur - 1);
    if (profondeur === 0) noeud.classList.remove('cible-depot');
  };
  /** @param {DragEvent} ev */
  const depot = (ev) => {
    if (!valide(ev) || !actuelle) return;
    ev.preventDefault();
    ev.stopPropagation();
    eteindre();
    const elements = glissement;
    const dest = actuelle;
    finGlissement();
    if (enCopie(ev)) copier(elements, dest);
    else deplacer(elements, dest);
  };

  noeud.addEventListener('dragenter', entree);
  noeud.addEventListener('dragover', passage);
  noeud.addEventListener('dragleave', sortie);
  noeud.addEventListener('drop', depot);
  return {
    /** @param {{ racine: string, chemin: string } | null} suivante */
    update(suivante) {
      actuelle = suivante;
      if (!suivante) eteindre();
    },
    destroy() {
      noeud.removeEventListener('dragenter', entree);
      noeud.removeEventListener('dragover', passage);
      noeud.removeEventListener('dragleave', sortie);
      noeud.removeEventListener('drop', depot);
    },
  };
}
