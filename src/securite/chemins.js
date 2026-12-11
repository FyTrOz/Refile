// =============================================================================
// Refile : confinement des chemins aux racines.
//
// Le client n'envoie jamais de chemin absolu : seulement l'identifiant d'une
// racine et un chemin relatif (« /photos/2026 »). Chaque accès :
//   1. valide chaque segment (ni « .. », ni séparateur, ni caractère de contrôle) ;
//   2. joint le chemin à la racine, puis applique realpath ;
//   3. vérifie que le résultat reste sous le realpath de la racine, ce qui
//      refuse aussi les liens symboliques qui en sortent.
// =============================================================================

import fs from 'node:fs/promises';
import path from 'node:path';

import { journal } from '../journal.js';

const log = journal('racines');

/** Dossier caché de la corbeille, à la racine de chaque racine accessible en écriture. */
export const DOSSIER_CORBEILLE = '.refile-corbeille';
/** Dossier caché des envois en cours (morceaux tus), sur le même disque que leur destination. */
export const DOSSIER_ENVOIS = '.refile-envois';
const INTERNES = new Set([DOSSIER_CORBEILLE, DOSSIER_ENVOIS]);

/** Nom réservé à Refile à la racine d'une racine : jamais affiché ni accessible. */
export function estInterne(nom) {
  return typeof nom === 'string' && INTERNES.has(nom.toLowerCase());
}

// eslint-disable-next-line no-control-regex -- on cherche justement les caractères de contrôle.
const CONTROLE = /[\u0000-\u001f\u007f]/;
const INTERDITS_CREATION = /[<>:"|?*]/;
const RESERVES_WINDOWS = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;
const LONGUEUR_MAX_CHEMIN = 4096;

export class ErreurChemin extends Error {
  constructor(message, statut = 400) {
    super(message);
    this.name = 'ErreurChemin';
    this.statut = statut;
  }
}

/** Un segment de chemin lu sur le disque ou demandé par le client. */
export function validerSegment(nom) {
  if (typeof nom !== 'string' || nom === '' || nom === '.' || nom === '..') {
    throw new ErreurChemin('Nom invalide.');
  }
  if (nom.includes('/') || nom.includes('\\') || CONTROLE.test(nom)) {
    throw new ErreurChemin('Nom invalide : caractère interdit.');
  }
  if (Buffer.byteLength(nom, 'utf8') > 255) throw new ErreurChemin('Nom trop long.');
  return nom;
}

/**
 * Nom d'un fichier ou dossier à créer : plus strict, pour rester lisible sur
 * tous les systèmes (partages SMB vus depuis Windows compris).
 */
export function validerNomCreation(brut) {
  const nom = typeof brut === 'string' ? brut.normalize('NFC') : brut;
  validerSegment(nom);
  if (INTERDITS_CREATION.test(nom)) throw new ErreurChemin('Nom invalide : les caractères < > : " | ? * sont interdits.');
  if (RESERVES_WINDOWS.test(nom)) throw new ErreurChemin('Nom réservé par Windows.');
  if (/[ .]$/.test(nom)) throw new ErreurChemin('Un nom ne peut pas finir par un espace ou un point.');
  if (nom.startsWith(' ')) throw new ErreurChemin('Un nom ne peut pas commencer par un espace.');
  if (estInterne(nom)) throw new ErreurChemin('Nom réservé.');
  return nom;
}

/** Chemin relatif venu du client → « /a/b » (« / » pour la racine elle-même). */
export function normaliserChemin(brut) {
  if (brut === undefined || brut === null || brut === '' || brut === '/') return '/';
  if (typeof brut !== 'string') throw new ErreurChemin('Chemin invalide.');
  if (brut.length > LONGUEUR_MAX_CHEMIN) throw new ErreurChemin('Chemin trop long.');
  if (brut.includes('\\') || CONTROLE.test(brut)) throw new ErreurChemin('Chemin invalide : caractère interdit.');
  const segments = brut.split('/').filter((s) => s !== '');
  for (const segment of segments) validerSegment(segment);
  if (estInterne(segments[0])) throw new ErreurChemin('Introuvable.', 404);
  return segments.length === 0 ? '/' : `/${segments.join('/')}`;
}

export function segmentsDe(chemin) {
  return chemin === '/' ? [] : chemin.slice(1).split('/');
}

export function parentDe(chemin) {
  const segments = segmentsDe(chemin);
  return segments.length <= 1 ? '/' : `/${segments.slice(0, -1).join('/')}`;
}

export function nomDe(chemin) {
  const segments = segmentsDe(chemin);
  return segments.at(-1) ?? '';
}

export function joindre(chemin, nom) {
  return chemin === '/' ? `/${nom}` : `${chemin}/${nom}`;
}

/** Vrai si `enfant` est `parent` lui-même ou se trouve dessous (chemins absolus du disque). */
export function estDans(parent, enfant) {
  const relatif = path.relative(parent, enfant);
  if (relatif === '') return true;
  if (path.isAbsolute(relatif)) return false;
  return relatif !== '..' && !relatif.startsWith(`..${path.sep}`);
}

/** Les racines déclarées, avec leur chemin réel résolu au démarrage. */
export class Racines {
  constructor(declarees) {
    this.liste = declarees.map((r) => ({ ...r, reel: null }));
    this.parId = new Map(this.liste.map((r) => [r.id, r]));
  }

  async initialiser() {
    for (const racine of this.liste) {
      try {
        racine.reel = await fs.realpath(racine.chemin);
        const stat = await fs.stat(racine.reel);
        if (!stat.isDirectory()) throw new Error("ce n'est pas un dossier");
      } catch (erreur) {
        racine.reel = null;
        log.avertissement(`racine « ${racine.nom} » (${racine.chemin}) indisponible`, erreur);
      }
    }
    return this;
  }

  disponibles() {
    return this.liste.filter((r) => r.reel);
  }

  get(id) {
    const racine = typeof id === 'string' ? this.parId.get(id) : undefined;
    if (!racine) throw new ErreurChemin('Racine inconnue.', 404);
    if (!racine.reel) throw new ErreurChemin(`La racine « ${racine.nom} » est indisponible.`, 503);
    return racine;
  }
}

/** Chemin relatif « /a/b » d'un chemin réel du disque situé dans la racine. */
export function cheminRelatif(racine, reel) {
  const relatif = path.relative(racine.reel, reel);
  return relatif === '' ? '/' : `/${relatif.split(path.sep).join('/')}`;
}

/**
 * Résout un chemin relatif d'une racine en chemin réel du disque.
 * Renvoie aussi le chemin relatif réel : il diffère du chemin demandé quand un
 * lien symbolique interne à la racine a été traversé, et les droits doivent
 * alors être vérifiés sur les deux.
 */
export async function resoudre(racine, chemin) {
  const absolu = path.join(racine.reel, ...segmentsDe(chemin));
  let reel;
  try {
    reel = await fs.realpath(absolu);
  } catch (erreur) {
    if (['ENOENT', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG'].includes(erreur.code)) throw new ErreurChemin('Introuvable.', 404);
    if (erreur.code === 'EACCES' || erreur.code === 'EPERM') throw new ErreurChemin('Accès refusé par le système.', 403);
    throw erreur;
  }
  if (!estDans(racine.reel, reel)) throw new ErreurChemin('Accès refusé : en dehors de la racine.', 403);
  if (dansInterne(racine, reel)) throw new ErreurChemin('Introuvable.', 404);
  return { reel, cheminReel: cheminRelatif(racine, reel) };
}

/** Vrai si un chemin réel du disque est dans un dossier interne de Refile (corbeille, envois). */
export function dansInterne(racine, reel) {
  for (const nom of INTERNES) if (estDans(path.join(racine.reel, nom), reel)) return true;
  return false;
}
