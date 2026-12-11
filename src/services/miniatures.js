// =============================================================================
// Refile : miniatures WebP générées par sharp et mises en cache sur disque.
//
// La clé de cache dépend du fichier réel, de sa taille, de sa date et de la
// largeur demandée : un fichier modifié obtient une nouvelle miniature.
// Deux générations au plus en parallèle, pour ne pas saturer le serveur.
// =============================================================================

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

sharp.cache(false);

export const LARGEURS = [256, 640, 1600];
const SIMULTANEES = 2;

export function creerMiniatures({ config }) {
  const enVol = new Map();
  const attente = [];
  let actives = 0;

  function suivante() {
    if (actives >= SIMULTANEES || attente.length === 0) return;
    actives += 1;
    const { tache, resoudre, rejeter } = attente.shift();
    tache()
      .then(resoudre, rejeter)
      .finally(() => {
        actives -= 1;
        suivante();
      });
  }

  function planifier(tache) {
    return new Promise((resoudre, rejeter) => {
      attente.push({ tache, resoudre, rejeter });
      suivante();
    });
  }

  async function generer(reel, cible, largeur) {
    await fs.mkdir(path.dirname(cible), { recursive: true });
    const temporaire = `${cible}.${process.pid}.tmp`;
    try {
      await sharp(reel, { failOn: 'none', limitInputPixels: 120_000_000 })
        .rotate()
        .resize({ width: largeur, height: largeur, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: largeur > 512 ? 82 : 76 })
        .toFile(temporaire);
      await fs.rename(temporaire, cible);
    } catch (erreur) {
      await fs.rm(temporaire, { force: true });
      throw erreur;
    }
  }

  /** Chemin de la miniature (générée au besoin). */
  async function obtenir(reel, stat, largeur) {
    const cle = crypto
      .createHash('sha256')
      .update(`${reel}|${stat.size}|${Math.round(stat.mtimeMs)}|${largeur}`)
      .digest('hex');
    const cible = path.join(config.dossierMiniatures, cle.slice(0, 2), `${cle}.webp`);
    try {
      await fs.access(cible);
      return cible;
    } catch {
      // À générer.
    }
    if (!enVol.has(cible)) {
      enVol.set(
        cible,
        planifier(() => generer(reel, cible, largeur)).finally(() => enVol.delete(cible)),
      );
    }
    await enVol.get(cible);
    return cible;
  }

  return { obtenir };
}
