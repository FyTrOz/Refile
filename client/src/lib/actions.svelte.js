// Gestes communs à la liste, au menu contextuel, à la palette et aux raccourcis.

import { categorie } from '../../../src/commun/types.js';
import { telechargerUrl, urlContenu } from './api.js';
import { comptoir } from './comptoir.svelte.js';
import { ouvrirRefiler, peutRefiler } from './partages.svelte.js';
import { mouvementReduit, toast, toastErreur, ui } from './etat.svelte.js';
import { ex, parentDe, urlLieu } from './explorateur.svelte.js';
import { cibleComptoir, voler } from './vol.js';
import { ouvrirDetails } from './details.js';
import { commencerRenommage, mettreALaCorbeille, peutRenommer, peutSupprimer, rangerVers } from './fichiers.svelte.js';

/** @typedef {import('./explorateur.svelte.js').Element} Element */

const APERCUS = new Set(['image', 'video', 'audio', 'pdf', 'texte', 'code', 'markdown']);

/** @param {{ nom: string, dossier: boolean }} e */
export const aApercu = (e) => !e.dossier && APERCUS.has(categorie(e.nom));

/** État de l'aperçu ouvert : la liste des fichiers parcourables et la position. */
export const apercu = $state({
  /** @type {Element[]} */
  fichiers: [],
  index: -1,
  /** @type {HTMLElement | null} */
  origine: null,
  /** Instant de départ d'une vidéo (s), le temps d'une ouverture. */
  /** @type {number | null} */
  debut: null,
});

/** @param {Element} e @param {{ debut?: number | null }} [options] */
export function ouvrirApercu(e, { debut = null } = {}) {
  apercu.debut = debut;
  const fichiers = ex.elements.filter((x) => !x.dossier);
  const index = fichiers.findIndex((x) => x.cle === e.cle);
  apercu.origine = /** @type {HTMLElement | null} */ (document.activeElement);
  apercu.fichiers = index >= 0 ? fichiers : [e];
  apercu.index = Math.max(0, index);
}

export function fermerApercu() {
  apercu.index = -1;
  apercu.fichiers = [];
}

/** Entrée ou double clic : dossier ouvert, fichier en aperçu (ou téléchargé). */
export function ouvrirElement(/** @type {Element} */ e) {
  if (e.dossier) {
    ex.ouvrir(e.racine, e.chemin);
  } else if (aApercu(e)) {
    ouvrirApercu(e);
  } else {
    telecharger([e]);
  }
}

/**
 * Un seul fichier : téléchargé tel quel. Plusieurs éléments ou un dossier :
 * zip en flux, sans fichier temporaire sur le serveur.
 * @param {{ racine: string, chemin: string, nom: string, dossier: boolean }[]} elements
 */
export function telecharger(elements) {
  if (elements.length === 0) return;
  if (elements.length === 1 && !elements[0].dossier) {
    const e = elements[0];
    telechargerUrl(urlContenu(e.racine, e.chemin, { telecharger: true }), e.nom);
    return;
  }
  comptoir.zipper(elements);
}

/**
 * Pose sur le comptoir, avec un vol en arc depuis la liste (ou depuis `depuis`).
 * @param {Element[]} elements @param {{ depuis?: HTMLElement | null }} [options]
 */
export function poser(elements, { depuis = null } = {}) {
  const posables = elements.filter((e) => !e.estRacine);
  if (posables.length === 0) {
    toast('Choisissez un fichier ou un dossier à poser.', { ico: 'info' });
    return;
  }
  const nouveaux = posables.filter((e) => !comptoir.contient(e));
  const cible = cibleComptoir();
  nouveaux.slice(0, 7).forEach((e, k) => {
    const ligne = document.querySelector(`.liste .el[data-cle="${CSS.escape(e.cle)}"]`);
    const source = ligne?.querySelector('.vg') ?? depuis ?? document.querySelector('.liste');
    voler(source, cible, { nom: e.nom, vignette: ligne?.querySelector('.vg'), retard: k * 55, echelle: 0.8 });
  });
  comptoir.poser(posables, { retard: nouveaux.length > 0 && cible && !mouvementReduit() ? 470 : 0 });
}

/**
 * Ouvre le dossier d'origine d'un élément et le met en évidence.
 * @param {{ racine: string, chemin: string, nom: string }} e
 */
export async function retrouver(e) {
  await ex.ouvrir(e.racine, parentDe(e.chemin), { focusNom: e.nom });
  const i = ex.elements.findIndex((x) => x.nom === e.nom);
  if (i >= 0) {
    ex.selectionner(i);
    ui.focusListe += 1;
  }
}

/** @param {{ racine: string, chemin: string }} e */
export async function copierChemin(e) {
  const racine = ex.racines.find((r) => r.id === e.racine);
  const texte = `${racine?.nom ?? e.racine}${e.chemin === '/' ? '' : e.chemin}`;
  try {
    await navigator.clipboard.writeText(texte);
    toast('Chemin copié', { sous: texte, ico: 'copier' });
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/** @param {{ racine: string, chemin: string, dossier: boolean }} e */
export async function copierLienInterne(e) {
  const url = location.origin + urlLieu(e.racine, e.dossier ? e.chemin : parentDe(e.chemin));
  try {
    await navigator.clipboard.writeText(url);
    toast('Adresse copiée', { sous: 'Visible seulement par les comptes qui ont accès à ce dossier.', ico: 'lien' });
  } catch (erreur) {
    toastErreur(erreur);
  }
}

/**
 * Entrées du menu contextuel pour les éléments visés.
 * @param {Element[]} cibles
 * @returns {import('./etat.svelte.js').EntreeMenu[]}
 */
export function entreesMenu(cibles) {
  const un = cibles.length === 1 ? cibles[0] : null;
  /** @type {import('./etat.svelte.js').EntreeMenu[]} */
  const entrees = [];
  if (un) {
    if (un.dossier) entrees.push({ t: 'Ouvrir', i: 'dossier', k: 'Entrée', faire: () => ouvrirElement(un) });
    else if (aApercu(un)) entrees.push({ t: 'Aperçu', i: 'oeil', k: 'Espace', faire: () => ouvrirApercu(un) });
  }
  if (!cibles.some((e) => e.estRacine)) {
    const tous = cibles.every((e) => comptoir.contient(e));
    entrees.push(
      tous
        ? { t: 'Retirer du comptoir', i: 'comptoir', faire: () => comptoir.retirer(cibles) }
        : { t: 'Poser sur le comptoir', i: 'comptoir', k: 'Alt C', faire: () => poser(cibles) },
    );
  }
  if (!cibles.some((e) => e.estRacine) && peutRefiler()) {
    const lot = cibles.map((e) => ({ racine: e.racine, chemin: e.chemin, nom: e.nom, dossier: e.dossier, taille: e.taille, modifie: e.modifie }));
    entrees.push({ t: 'Créer un lien…', i: 'lien', faire: () => ouvrirRefiler('lien', { lot }) });
    entrees.push({ t: 'Transférer…', i: 'envoyer', faire: () => ouvrirRefiler('transfert', { lot }) });
  }
  entrees.push({
    t: un && !un.dossier ? 'Télécharger' : 'Télécharger en zip',
    i: un && !un.dossier ? 'telecharger' : 'archive',
    faire: () => telecharger(cibles),
  });
  if (!cibles.some((e) => e.estRacine)) {
    const suppression = peutSupprimer(cibles);
    entrees.push('-');
    if (un) entrees.push({ t: 'Renommer', i: 'texte', k: 'F2', desactive: !peutRenommer(un), faire: () => commencerRenommage(un) });
    entrees.push({ t: 'Déplacer vers…', i: 'deplacer', desactive: !suppression, faire: () => rangerVers(cibles, 'deplacer') });
    entrees.push({ t: 'Copier vers…', i: 'copier', faire: () => rangerVers(cibles, 'copier') });
  }
  if (un) {
    entrees.push('-');
    if (ex.recherche.active) entrees.push({ t: 'Afficher dans son dossier', i: 'dossier', faire: () => retrouver(un) });
    entrees.push({ t: 'Tous les détails', i: 'info', k: 'Alt I', faire: () => ouvrirDetails(un) });
    entrees.push({ t: 'Copier le chemin', i: 'copier', faire: () => copierChemin(un) });
    entrees.push({ t: "Copier l'adresse dans Refile", i: 'lien', faire: () => copierLienInterne(un) });
  }
  if (!cibles.some((e) => e.estRacine)) {
    entrees.push('-');
    entrees.push({ t: 'Mettre à la corbeille', i: 'corbeille', k: 'Suppr', danger: true, desactive: !peutSupprimer(cibles), faire: () => mettreALaCorbeille(cibles) });
  }
  return entrees;
}

/**
 * Ouvre le menu contextuel à une position.
 * @param {number} x
 * @param {number} y
 * @param {Element[]} cibles
 * @param {HTMLElement | null} origine
 */
export function ouvrirMenu(x, y, cibles, origine) {
  if (cibles.length === 0) return;
  ui.menu = {
    x,
    y,
    titre: cibles.length === 1 ? cibles[0].nom : `${cibles.length} éléments`,
    entrees: entreesMenu(cibles),
    origine,
  };
}
