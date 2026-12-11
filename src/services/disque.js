// =============================================================================
// Refile : opérations de bas niveau sur le disque, communes aux actions.
//
// Rien n'est jamais écrasé : un nom déjà pris donne « nom (2).ext ». La
// comparaison ignore la casse, comme les partages SMB vus depuis Windows.
// =============================================================================

import fs from 'node:fs/promises';
import path from 'node:path';

import { ErreurChemin } from '../securite/chemins.js';

/** Noms présents dans un dossier, en minuscules. */
export async function nomsPresents(dossierReel) {
  try {
    return new Set((await fs.readdir(dossierReel)).map((n) => n.normalize('NFC').toLowerCase()));
  } catch (erreur) {
    if (erreur.code === 'ENOENT') return new Set();
    throw erreur;
  }
}

/**
 * « rapport.pdf » → « rapport (2).pdf » si le nom est pris. Un dossier garde
 * son nom entier (« Photos.2024 (2) »). `ignorer` : un nom à ne pas compter
 * (l'élément lui-même, lors d'un changement de casse).
 */
export async function nomLibre(dossierReel, nom, { dossier = false, ignorer = null } = {}) {
  const presents = await nomsPresents(dossierReel);
  if (ignorer) presents.delete(ignorer.normalize('NFC').toLowerCase());
  if (!presents.has(nom.toLowerCase())) return nom;
  const point = dossier ? -1 : nom.lastIndexOf('.');
  const base = point > 0 ? nom.slice(0, point) : nom;
  const extension = point > 0 ? nom.slice(point) : '';
  const racine = base.replace(/ \(\d+\)$/, '');
  for (let i = 2; i < 10_000; i += 1) {
    const candidat = `${racine} (${i})${extension}`;
    if (!presents.has(candidat.toLowerCase()) && Buffer.byteLength(candidat, 'utf8') <= 255) return candidat;
  }
  throw new ErreurChemin('Impossible de trouver un nom libre.', 409);
}

async function existe(chemin) {
  try {
    await fs.lstat(chemin);
    return true;
  } catch (erreur) {
    if (erreur.code === 'ENOENT') return false;
    throw erreur;
  }
}

/**
 * Déplace un fichier ou un dossier sans jamais écraser la cible. Entre deux
 * disques (EXDEV : partage Unraid réparti, montage imbriqué), copie puis
 * supprime l'original ; les liens symboliques sont recopiés tels quels.
 */
export async function deplacerSurDisque(source, cible) {
  if (await existe(cible)) throw new ErreurChemin('Un élément porte déjà ce nom.', 409);
  try {
    await fs.rename(source, cible);
  } catch (erreur) {
    if (erreur.code !== 'EXDEV') throw erreur;
    try {
      await fs.cp(source, cible, {
        recursive: true,
        errorOnExist: true,
        force: false,
        preserveTimestamps: true,
        verbatimSymlinks: true,
      });
    } catch (erreurCopie) {
      await fs.rm(cible, { recursive: true, force: true });
      throw erreurCopie;
    }
    await fs.rm(source, { recursive: true, force: true });
  }
}

/**
 * Taille d'un dossier sur le disque, sans suivre les liens. S'arrête après
 * `max` entrées (complet: false) pour ne pas bloquer sur un arbre géant.
 */
export async function mesurer(reel, { max = 100_000 } = {}) {
  const resultat = { taille: 0, fichiers: 0, dossiers: 0, complet: true };
  const pile = [reel];
  let vus = 0;
  while (pile.length > 0) {
    const dossier = pile.pop();
    let entrees;
    try {
      entrees = await fs.readdir(dossier, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entree of entrees) {
      vus += 1;
      if (vus > max) {
        resultat.complet = false;
        return resultat;
      }
      const absolu = path.join(dossier, entree.name);
      if (entree.isDirectory()) {
        resultat.dossiers += 1;
        pile.push(absolu);
      } else if (entree.isFile()) {
        resultat.fichiers += 1;
        try {
          resultat.taille += (await fs.lstat(absolu)).size;
        } catch {
          // Disparu entre-temps.
        }
      }
    }
  }
  return resultat;
}

/** Espace libre (octets) du disque qui porte ce dossier, ou null si inconnu. */
export async function espaceLibre(reel) {
  try {
    const s = await fs.statfs(reel);
    return s.bavail * s.bsize;
  } catch {
    return null;
  }
}

/** « 1,5 Go » : tailles lisibles dans les messages d'erreur. */
export function tailleLisible(octets) {
  const unites = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let valeur = octets;
  let i = 0;
  while (valeur >= 1024 && i < unites.length - 1) {
    valeur /= 1024;
    i += 1;
  }
  const texte = i === 0 ? String(valeur) : valeur.toLocaleString('fr-FR', { maximumFractionDigits: valeur < 10 ? 1 : 0 });
  return `${texte} ${unites[i]}`;
}
