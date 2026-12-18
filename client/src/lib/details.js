// Détails d'un élément (panneau latéral et fiche « Tous les détails ») :
// chargement avec un petit cache, et mise en forme partagée.

import { api } from './api.js';
import { ui } from './etat.svelte.js';
import { ex } from './explorateur.svelte.js';

/**
 * @typedef {{ lire: boolean, ecrire: boolean, supprimer: boolean, partager: boolean }} Droits
 * @typedef {{ index: number, codec: string, canaux: number | null, langue: string | null, titre: string | null, defaut: boolean, directe: boolean }} Piste
 * @typedef {{ racine: string, chemin: string, nom: string, dossier: boolean, modifie?: number | null, taille?: number | null }} Cible
 */

const DUREE_CACHE_MS = 20_000;
/** @type {Map<string, { t: number, d: any }>} */
const cache = new Map();

/** @param {Cible} e @param {boolean} complet */
const cleDe = (e, complet) => `${e.racine}:${e.chemin}:${e.modifie ?? 0}:${complet ? 1 : 0}`;

/**
 * @param {Cible} e
 * @param {{ complet?: boolean, signal?: AbortSignal }} [options]
 */
export async function chargerDetails(e, { complet = false, signal } = {}) {
  const cle = cleDe(e, complet);
  const c = cache.get(cle);
  if (c && Date.now() - c.t < DUREE_CACHE_MS) return c.d;
  const d = await api(`/details?racine=${encodeURIComponent(e.racine)}&chemin=${encodeURIComponent(e.chemin)}${complet ? '&complet=1' : ''}`, { signal });
  cache.set(cle, { t: Date.now(), d });
  if (cache.size > 60) cache.delete(/** @type {string} */ (cache.keys().next().value));
  return d;
}

/** Après une action (droits, partage) : les détails seront relus. */
export function oublierDetails() {
  cache.clear();
}

/** @param {Cible} e */
export function ouvrirDetails(e) {
  ui.menu = null;
  ui.details = { racine: e.racine, chemin: e.chemin, nom: e.nom, dossier: e.dossier, modifie: e.modifie ?? null };
}

/** « Médias › Films › 2024 » pour un chemin (sans le dernier segment si `parent`). */
export function lieuDe(racine, chemin, { parent = false } = {}) {
  const nom = ex.racines.find((r) => r.id === racine)?.nom ?? racine;
  const segments = chemin.split('/').filter(Boolean);
  if (parent) segments.pop();
  return [nom, ...segments].join(' › ');
}

/** 4:07, 1:02:03 */
export function horloge(s) {
  if (!Number.isFinite(s) || s < 0) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60);
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

/** 1 h 42 min, 4 min 7 s */
export function dureeLisible(s) {
  if (!Number.isFinite(s) || s <= 0) return '';
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  if (m > 0) return `${m} min ${Math.floor(s % 60)} s`;
  return `${Math.round(s)} s`;
}

const NOMS_LANGUES = (() => {
  try {
    return new Intl.DisplayNames(['fr'], { type: 'language' });
  } catch {
    return null;
  }
})();

/** « fre » → « Français ». @param {string | null} code */
export function langue(code) {
  if (!code) return null;
  const courts = { fre: 'fr', fra: 'fr', eng: 'en', ger: 'de', deu: 'de', spa: 'es', ita: 'it', jpn: 'ja', por: 'pt', dut: 'nl', nld: 'nl', rus: 'ru', chi: 'zh', zho: 'zh', kor: 'ko' };
  try {
    const nom = NOMS_LANGUES?.of(/** @type {Record<string, string>} */ (courts)[code] ?? code);
    return nom ? nom.charAt(0).toUpperCase() + nom.slice(1) : code;
  } catch {
    return code;
  }
}

/** @param {number | null} canaux */
export function canaux(canaux) {
  if (canaux === 1) return 'mono';
  if (canaux === 2) return 'stéréo';
  if (canaux === 6) return '5.1';
  if (canaux === 8) return '7.1';
  return canaux ? `${canaux} canaux` : '';
}

const CODECS = /** @type {Record<string, string>} */ ({
  h264: 'H.264', hevc: 'H.265 (HEVC)', av1: 'AV1', vp9: 'VP9', vp8: 'VP8', mpeg4: 'MPEG-4', mpeg2video: 'MPEG-2', msmpeg4v3: 'DivX 3',
  aac: 'AAC', mp3: 'MP3', ac3: 'AC3 (Dolby Digital)', eac3: 'E-AC3 (Dolby Digital Plus)', dts: 'DTS', truehd: 'Dolby TrueHD', opus: 'Opus',
  vorbis: 'Vorbis', flac: 'FLAC', subrip: 'SRT', ass: 'ASS', hdmv_pgs_subtitle: 'PGS', dvd_subtitle: 'VobSub', mov_text: 'Texte MP4',
});
/** @param {string} c */
export const codec = (c) => CODECS[c] ?? c.toUpperCase();

/** @param {Piste} p */
export function nomPiste(p) {
  return [p.titre ?? langue(p.langue) ?? `Piste ${p.index + 1}`, [codec(p.codec).replace(/ \(.*\)/, ''), canaux(p.canaux)].filter(Boolean).join(' ')].join(' · ');
}

/** « 1920 × 1080 » et son nom courant (1080p, 4K). @param {number | null} l @param {number | null} h */
export function definition(l, h) {
  if (!l || !h) return '';
  const nom = h >= 2100 || l >= 3800 ? '4K' : h >= 1400 ? '1440p' : h >= 1000 || l >= 1900 ? '1080p' : h >= 700 || l >= 1260 ? '720p' : h >= 560 ? '576p' : '';
  return `${l} × ${h}${nom ? ` (${nom})` : ''}`;
}

/** Résumé des droits : « lecture, écriture ». @param {Droits} d */
export function niveau(d) {
  if (d.lire && d.ecrire && d.supprimer && d.partager) return 'tous les droits';
  const liste = [];
  if (d.lire) liste.push('lecture');
  if (d.ecrire) liste.push('écriture');
  if (d.supprimer) liste.push('suppression');
  if (d.partager) liste.push('partage');
  return liste.length ? liste.join(', ') : 'aucun droit';
}

export const DROITS = /** @type {const} */ ([
  ['lire', 'Lire', 'oeil'],
  ['ecrire', 'Écrire', 'texte'],
  ['supprimer', 'Supprimer', 'corbeille'],
  ['partager', 'Partager', 'lien'],
]);

/** Libellés des actions du journal pour l'historique d'un élément. */
export const ACTIONS = /** @type {Record<string, [string, string]>} */ ({
  consultation: ['a consulté', 'oeil'],
  telechargement: ['a téléchargé', 'telecharger'],
  envoi: ['a envoyé', 'envoi'],
  creation: ['a créé', 'nouveau-dossier'],
  modification: ['a modifié', 'crayon'],
  renommage: ['a renommé', 'texte'],
  deplacement: ['a déplacé', 'deplacer'],
  copie: ['a copié', 'copier'],
  corbeille: ['a mis à la corbeille', 'corbeille'],
  restauration: ['a restauré', 'regenerer'],
  suppression: ['a supprimé', 'corbeille'],
  droits: ['a modifié les droits', 'cle'],
  partage: ['a créé un lien', 'lien'],
});

/**
 * D'où vient l'accès d'un partage : un dossier parent (« via Vacances »), ou
 * un élément du dossier (« inclut IMG_2402.jpg »).
 * @param {string | null} via @param {string} chemin
 */
export function viaTexte(via, chemin) {
  if (!via) return '';
  const nom = via === '/' ? 'la racine' : via.slice(via.lastIndexOf('/') + 1);
  const parent = via === '/' || chemin.startsWith(`${via}/`);
  return parent ? `via ${nom}` : `inclut ${nom}`;
}

/** « Vidéo MKV », « Dossier ». @param {string} nom @param {boolean} dossier @param {string} categorie */
export function typeLisible(nom, dossier, categorie) {
  if (dossier) return 'Dossier';
  const ext = nom.includes('.') ? nom.slice(nom.lastIndexOf('.') + 1).toUpperCase() : '';
  const noms = /** @type {Record<string, string>} */ ({
    image: 'Image', video: 'Vidéo', audio: 'Son', pdf: 'Document PDF', texte: 'Texte', code: 'Code source', markdown: 'Texte Markdown',
    archive: 'Archive', document: 'Document', tableur: 'Tableur', presentation: 'Présentation', autre: 'Fichier',
  });
  return `${noms[categorie] ?? 'Fichier'}${ext ? ` ${ext}` : ''}`;
}

export const STATUTS = /** @type {Record<string, string>} */ ({ actif: 'actif', expire: 'expiré', revoque: 'révoqué', epuise: 'épuisé' });
export const TYPES_PARTAGE = /** @type {Record<string, [string, string]>} */ ({
  lien: ['Lien', 'lien'],
  transfert: ['Transfert', 'envoyer'],
  demande: ['File-moi', 'boite'],
});
