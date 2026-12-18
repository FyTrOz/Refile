// =============================================================================
// Refile : consulter et modifier les fichiers texte (panneau d'édition).
// État partagé du panneau, brouillons gardés 7 jours dans le navigateur,
// appels à l'API /texte.
// =============================================================================

import { MediaQuery, SvelteMap } from 'svelte/reactivity';

import { categorie, extension } from '../../../src/commun/types.js';
import { api } from './api.js';

const enc = encodeURIComponent;
const CLE_BROUILLONS = 'refile-brouillons';
const CLE_LARGEUR = 'refile-largeur-editeur';
const DUREE_BROUILLON_MS = 7 * 86_400_000;
/** Au-delà (en caractères), un brouillon reste en mémoire sans être gardé dans le navigateur. */
const MAX_STOCKE = 1_500_000;

export const LARGEUR_MIN = 380;
export const LARGEUR_DEFAUT = 560;

/** Un fichier qui s'ouvre dans le panneau d'édition. @param {{ nom: string, dossier?: boolean }} e */
export const estTexte = (e) => !e.dossier && ['texte', 'code', 'markdown'].includes(categorie(e.nom));

/** Nom lisible du langage, pour le pied du panneau. @param {string} nom */
export function nomLangage(nom) {
  const ext = extension(nom);
  /** @type {Record<string, string>} */
  const noms = {
    json: 'JSON', jsonc: 'JSON', md: 'Markdown', markdown: 'Markdown', mdown: 'Markdown', yml: 'YAML', yaml: 'YAML',
    js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript', ts: 'TypeScript', tsx: 'TypeScript',
    py: 'Python', html: 'HTML', htm: 'HTML', svelte: 'Svelte', vue: 'Vue', css: 'CSS', scss: 'SCSS', less: 'Less',
    xml: 'XML', sql: 'SQL', sh: 'Shell', bash: 'Shell', zsh: 'Shell', env: 'Variables', ini: 'INI', conf: 'Configuration',
    cfg: 'Configuration', toml: 'TOML', dockerfile: 'Dockerfile', ps1: 'PowerShell', log: 'Journal', csv: 'CSV', tsv: 'TSV',
    txt: 'Texte', srt: 'Sous-titres', vtt: 'Sous-titres', go: 'Go', rs: 'Rust', rb: 'Ruby', php: 'PHP', java: 'Java',
    kt: 'Kotlin', c: 'C', h: 'C', cpp: 'C++', hpp: 'C++', cs: 'C#', swift: 'Swift', lua: 'Lua', pl: 'Perl', r: 'R',
  };
  return noms[ext] ?? 'Texte';
}

/** JSON strict (vérifié avant d'enregistrer) ; le JSONC accepte les commentaires. */
export const estJson = (/** @type {string} */ nom) => extension(nom) === 'json';
export const estMarkdown = (/** @type {string} */ nom) => categorie(nom) === 'markdown';

/**
 * Erreur d'un JSON, avec sa ligne et sa colonne (comptées à partir de 1), ou null s'il est valide.
 * @param {string} texte
 * @returns {{ message: string, ligne: number, colonne: number } | null}
 */
export function erreurJson(texte) {
  if (texte.trim() === '') return null;
  try {
    JSON.parse(texte);
    return null;
  } catch (e) {
    const message = /** @type {Error} */ (e).message;
    const position = /position (\d+)/.exec(message);
    const lc = /line (\d+) column (\d+)/.exec(message);
    if (lc) return { message: traduireJson(message), ligne: Number(lc[1]), colonne: Number(lc[2]) };
    if (position) {
      const avant = texte.slice(0, Number(position[1]));
      return { message: traduireJson(message), ligne: avant.split('\n').length, colonne: avant.length - avant.lastIndexOf('\n') };
    }
    return { message: traduireJson(message), ligne: texte.split('\n').length, colonne: 1 };
  }
}

/** @param {string} message */
function traduireJson(message) {
  if (/Unexpected end/i.test(message)) return 'Le fichier se termine trop tôt (accolade ou crochet non fermé ?).';
  if (/Expected ',' or '}'/i.test(message)) return 'Il manque une virgule ou une accolade fermante.';
  if (/Expected ',' or ']'/i.test(message)) return 'Il manque une virgule ou un crochet fermant.';
  if (/Expected double-quoted property name/i.test(message)) return 'Nom de clé attendu entre guillemets (virgule en trop ?).';
  if (/Bad control character/i.test(message)) return 'Caractère de contrôle dans une chaîne (retour à la ligne non échappé ?).';
  if (/Unexpected token/i.test(message)) return 'Caractère inattendu.';
  return 'JSON invalide.';
}

/** Panneau d'édition : onglet du panneau, mode demandé, taille. */
/** Le panneau de droite tient à l'écran (sinon, le fichier s'ouvre dans une feuille). */
export const panneauLarge = new MediaQuery('min-width: 1241px');

export const ed = $state({
  /** @type {'contenu' | 'details'} */
  onglet: 'contenu',
  /** Mode à prendre à la prochaine ouverture (« Modifier » depuis l'aperçu). @type {'modifier' | null} */
  demande: null,
  grand: false,
  largeur: lireLargeur(),
  /** Fichier ouvert dans la feuille (écrans étroits). @type {any} */
  feuille: null,
});

function lireLargeur() {
  try {
    const n = Number(localStorage.getItem(CLE_LARGEUR));
    return Number.isFinite(n) && n >= LARGEUR_MIN ? n : LARGEUR_DEFAUT;
  } catch {
    return LARGEUR_DEFAUT;
  }
}

/** @param {number} largeur */
export function garderLargeur(largeur) {
  ed.largeur = Math.round(largeur);
  try {
    localStorage.setItem(CLE_LARGEUR, String(ed.largeur));
  } catch {
    /* navigation privée : la largeur ne survit pas au rechargement */
  }
}

// --- Brouillons ---------------------------------------------------------------

/**
 * @typedef {{ texte: string, version: string, base: string | null, quand: number }} Brouillon
 * `base` : texte ouvert au départ (pour réunir avec une version enregistrée entre-temps).
 */

/** @type {SvelteMap<string, Brouillon>} */
export const brouillons = new SvelteMap();

function chargerBrouillons() {
  try {
    const brut = JSON.parse(localStorage.getItem(CLE_BROUILLONS) ?? '{}');
    const limite = Date.now() - DUREE_BROUILLON_MS;
    for (const [cle, b] of Object.entries(brut)) {
      if (b && typeof b.texte === 'string' && typeof b.version === 'string' && b.quand > limite) brouillons.set(cle, b);
    }
  } catch {
    /* rien de lisible : on repart de zéro */
  }
}
chargerBrouillons();

function enregistrerBrouillons() {
  /** @type {Record<string, Brouillon>} */
  const sortie = {};
  let total = 0;
  for (const [cle, b] of [...brouillons].sort((x, y) => y[1].quand - x[1].quand)) {
    const avecBase = total + b.texte.length + (b.base?.length ?? 0) <= MAX_STOCKE;
    const taille = b.texte.length + (avecBase ? (b.base?.length ?? 0) : 0);
    if (total + taille > MAX_STOCKE) continue;
    total += taille;
    sortie[cle] = avecBase ? b : { ...b, base: null };
  }
  try {
    localStorage.setItem(CLE_BROUILLONS, JSON.stringify(sortie));
  } catch {
    /* stockage plein : le brouillon reste en mémoire pour cette page */
  }
}

/** @param {string} cle @param {Omit<Brouillon, 'quand'>} b */
export function garderBrouillon(cle, b) {
  brouillons.set(cle, { ...b, quand: Date.now() });
  enregistrerBrouillons();
}

/** @param {string} cle */
export function oublierBrouillon(cle) {
  if (!brouillons.delete(cle)) return;
  enregistrerBrouillons();
}

// --- API ------------------------------------------------------------------------

/**
 * @param {string} racine @param {string} chemin
 * @param {{ partie?: 'debut' | 'fin', signal?: AbortSignal }} [options]
 */
export function lireTexte(racine, chemin, { partie = 'debut', signal } = {}) {
  return api(`/texte?racine=${enc(racine)}&chemin=${enc(chemin)}${partie === 'fin' ? '&partie=fin' : ''}`, { signal });
}

/**
 * @param {string} racine @param {string} chemin @param {string} contenu @param {string} version
 * @returns {Promise<{ version: string, taille: number, modifie: number }>}
 */
export function enregistrerTexte(racine, chemin, contenu, version) {
  return api('/texte', { methode: 'PUT', corps: { racine, chemin, contenu, version } });
}
