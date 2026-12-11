// =============================================================================
// Refile : zip généré en flux (archiver), sans fichier temporaire.
//
// Les formats déjà compressés (photos, vidéos, archives…) sont stockés tels
// quels : compresser les recompresser coûterait du processeur pour rien.
// Au-delà de 4 Go, archiver passe en zip64.
// =============================================================================

import { ZipArchive } from 'archiver';

import { categorie, extension } from '../commun/types.js';
import { journal } from '../journal.js';

const log = journal('zip');
const DEJA_COMPRESSES = new Set(['image', 'video', 'audio', 'archive', 'pdf', 'document', 'tableur', 'presentation']);
const EXCEPTIONS_COMPRESSIBLES = new Set(['bmp', 'tif', 'tiff', 'wav', 'aiff', 'aif', 'svg']);

function stocker(nom) {
  const ext = extension(nom);
  if (EXCEPTIONS_COMPRESSIBLES.has(ext)) return false;
  return DEJA_COMPRESSES.has(categorie(nom));
}

/** Nom unique dans l'archive : « photo.jpg », puis « photo (2).jpg »… */
function nomLibre(nom, pris) {
  if (!pris.has(nom.toLowerCase())) {
    pris.add(nom.toLowerCase());
    return nom;
  }
  const point = nom.lastIndexOf('.');
  const avecExt = point > nom.lastIndexOf('/') + 1;
  const base = avecExt ? nom.slice(0, point) : nom;
  const ext = avecExt ? nom.slice(point) : '';
  for (let i = 2; ; i += 1) {
    const essai = `${base} (${i})${ext}`;
    if (!pris.has(essai.toLowerCase())) {
      pris.add(essai.toLowerCase());
      return essai;
    }
  }
}

/** Valeur d'en-tête Content-Disposition avec un nom de fichier UTF-8. */
export function disposition(type, nom) {
  const ascii = nom.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nom)}`;
}

/** Archive branchée sur la réponse, abandonnée si le client part. */
function ouvrirArchive(res, nomArchive) {
  const archive = new ZipArchive({ zlib: { level: 6 } });
  const controleur = new AbortController();

  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', disposition('attachment', nomArchive));
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  res.on('close', () => {
    if (!res.writableFinished) {
      controleur.abort();
      archive.abort();
    }
  });
  archive.on('warning', (erreur) => log.avertissement('fichier ignoré', erreur));
  archive.on('error', (erreur) => {
    log.erreur('archive interrompue', erreur);
    res.destroy(erreur);
  });
  archive.pipe(res);
  return { archive, controleur };
}

/**
 * Écrit dans `res` un zip des éléments déjà ouverts (explorateur.ouvrir).
 * Renvoie le nombre de fichiers ajoutés.
 */
export async function envoyerZip({ res, explorateur, droits, elements, nomArchive }) {
  const { archive, controleur } = ouvrirArchive(res, nomArchive);
  let fichiers = 0;
  const pris = new Set();
  for (const e of elements) {
    if (controleur.signal.aborted) break;
    const nom = nomLibre(e.chemin === '/' ? e.racine.nom : e.chemin.split('/').at(-1), pris);
    if (e.stat.isDirectory()) {
      archive.append(Buffer.alloc(0), { name: `${nom}/`, date: e.stat.mtime });
      await explorateur.parcourir(
        droits,
        e.racine,
        e.chemin,
        e.reel,
        nom,
        async (f) => {
          if (f.dossier) {
            archive.append(Buffer.alloc(0), { name: `${f.relatif}/`, date: new Date(f.modifie) });
          } else {
            archive.file(f.reel, { name: f.relatif, date: new Date(f.modifie), store: stocker(f.relatif) });
            fichiers += 1;
          }
        },
        controleur.signal,
      );
    } else {
      archive.file(e.reel, { name: nom, date: e.stat.mtime, store: stocker(nom) });
      fichiers += 1;
    }
  }
  if (!controleur.signal.aborted) await archive.finalize();
  return fichiers;
}

/**
 * Zip d'une liste de fichiers : { reel, nom (« Dossier/photo.jpg » permis),
 * modifie }. Pour les transferts, stockés sous des noms neutres.
 */
export async function envoyerZipListe({ res, fichiers, nomArchive }) {
  const { archive, controleur } = ouvrirArchive(res, nomArchive);
  const pris = new Set();
  for (const f of fichiers) {
    if (controleur.signal.aborted) break;
    const nom = nomLibre(f.nom, pris);
    archive.file(f.reel, { name: nom, date: new Date(f.modifie ?? Date.now()), store: stocker(nom) });
  }
  if (!controleur.signal.aborted) await archive.finalize();
}
