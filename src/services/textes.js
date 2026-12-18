// =============================================================================
// Refile : consulter et modifier les fichiers texte (notes, JSON, YAML,
// configurations, scripts, journaux).
//
// - Lecture : droit « lire ». Jusqu'à MAX_EDITION, le fichier entier ; au-delà,
//   le début ou la fin (EXTRAIT octets), en lecture seule.
// - Écriture : droit « écrire » sur le fichier (chemin demandé ET chemin réel),
//   fichier UTF-8 de MAX_EDITION au plus. Le client envoie la version qu'il a
//   ouverte (empreinte du contenu) : si le fichier a changé entre-temps, rien
//   n'est écrit et le serveur rend la version du disque (409) pour comparer.
// - Le fichier est réécrit sur place : même inode, mêmes propriétaire et mode
//   (un fichier monté seul dans un conteneur le reste).
// =============================================================================

import crypto from 'node:crypto';
import fs from 'node:fs/promises';

import { ErreurChemin, nomDe } from '../securite/chemins.js';

export const MAX_EDITION = 2 * 1024 * 1024;
export const EXTRAIT = 256 * 1024;
const SONDE = 8192;
const BOM = Buffer.from([0xef, 0xbb, 0xbf]);

/** Empreinte d'un contenu : la « version » que le client renvoie à l'enregistrement. */
export function versionDe(octets) {
  return crypto.createHash('sha256').update(octets).digest('hex').slice(0, 24);
}

/** Un octet nul dans le début du fichier, ou une marque UTF-16/32 : pas du texte modifiable. */
export function estBinaire(octets) {
  const debut = octets.subarray(0, SONDE);
  if (debut.length >= 2 && ((debut[0] === 0xff && debut[1] === 0xfe) || (debut[0] === 0xfe && debut[1] === 0xff))) return true;
  return debut.includes(0);
}

/** Fins de ligne dominantes : 'crlf' si la majorité des lignes finissent par \r\n. */
export function finDeLigne(texte) {
  let crlf = 0;
  let lf = 0;
  for (let i = texte.indexOf('\n'); i !== -1; i = texte.indexOf('\n', i + 1)) {
    if (i > 0 && texte[i - 1] === '\r') crlf += 1;
    else lf += 1;
  }
  return crlf > lf ? 'crlf' : 'lf';
}

/**
 * Décode un fichier entier. UTF-8 strict (avec ou sans BOM) : modifiable.
 * Sinon Windows-1252, en lecture seule (l'enregistrer en UTF-8 changerait ses accents).
 */
export function decoder(octets) {
  const bom = octets.subarray(0, 3).equals(BOM);
  const corps = bom ? octets.subarray(3) : octets;
  try {
    return { texte: new TextDecoder('utf-8', { fatal: true }).decode(corps), encodage: 'utf-8', bom };
  } catch {
    return { texte: new TextDecoder('windows-1252').decode(corps), encodage: 'windows-1252', bom: false };
  }
}

/** Premiers octets en hexadécimal et en ASCII, pour montrer ce qu'est un fichier binaire. */
export function premiersOctets(octets, n = 32) {
  const debut = octets.subarray(0, n);
  return {
    hex: [...debut].map((o) => o.toString(16).padStart(2, '0')).join(' '),
    ascii: [...debut].map((o) => (o >= 0x20 && o < 0x7f ? String.fromCharCode(o) : '.')).join(''),
  };
}

async function lirePartie(reel, debut, longueur) {
  const fichier = await fs.open(reel, 'r');
  try {
    const tampon = Buffer.alloc(longueur);
    const { bytesRead } = await fichier.read(tampon, 0, longueur, debut);
    return tampon.subarray(0, bytesRead);
  } finally {
    await fichier.close();
  }
}

export function creerTextes({ db, explorateur, index, activite }) {
  const derniereModification = db.prepare(`
    SELECT j.quand, u.nom FROM journal j LEFT JOIN utilisateurs u ON u.id = j.utilisateur_id
    WHERE j.action = 'modification' AND j.racine = ? AND j.chemin = ?
    ORDER BY j.quand DESC LIMIT 1
  `);

  // Un enregistrement à la fois par fichier : la vérification de version et
  // l'écriture ne doivent pas se croiser.
  const verrous = new Map();
  async function enSerie(cle, travail) {
    const avant = verrous.get(cle) ?? Promise.resolve();
    const suite = avant.then(travail, travail);
    const fin = suite.catch(() => {});
    verrous.set(cle, fin);
    try {
      return await suite;
    } finally {
      if (verrous.get(cle) === fin) verrous.delete(cle);
    }
  }

  /** Qui a enregistré la version actuelle par Refile (null si elle vient d'ailleurs). */
  function auteurVersion(o) {
    const ligne = derniereModification.get(o.racine.id, o.cheminReel);
    if (!ligne || ligne.quand < o.stat.mtimeMs - 5000) return null;
    return { nom: ligne.nom ?? 'Un compte supprimé', quand: ligne.quand };
  }

  function raisonLectureSeule(o) {
    if (o.droits.ecrire) return null;
    if (o.racine.lectureSeule) return `« ${o.racine.nom} » est en lecture seule.`;
    return "Vous n'avez pas le droit de modifier ce fichier.";
  }

  /**
   * `partie` : 'debut' ou 'fin' (fichiers au-delà de MAX_EDITION seulement).
   * Note une consultation, comme l'aperçu.
   */
  async function lire(req, racineId, chemin, { partie = 'debut' } = {}) {
    const o = await explorateur.ouvrir(req.droits, racineId, chemin);
    if (!o.stat.isFile()) throw new ErreurChemin("Ce n'est pas un fichier.", 400);
    const base = {
      racine: o.racine.id,
      chemin: o.chemin,
      nom: nomDe(o.chemin),
      taille: o.stat.size,
      modifie: Math.round(o.stat.mtimeMs),
      droits: { ...o.droits },
    };
    const sonde = await lirePartie(o.reel, 0, SONDE);
    if (estBinaire(sonde)) {
      return { ...base, sorte: 'binaire', octets: premiersOctets(sonde), modifiable: false, raison: 'Fichier binaire : Refile ne l’ouvre pas comme du texte.' };
    }
    if (partie === 'debut' || o.stat.size <= MAX_EDITION) {
      activite.noter(req, 'consultation', { racine: o.racine.id, chemin: o.cheminReel });
    }

    if (o.stat.size > MAX_EDITION) {
      const fin = partie === 'fin';
      const debut = fin ? Math.max(0, o.stat.size - EXTRAIT) : 0;
      const octets = await lirePartie(o.reel, debut, EXTRAIT);
      let texte = new TextDecoder('utf-8').decode(octets);
      // Une ligne coupée au bord de l'extrait est retirée.
      if (fin && debut > 0) texte = texte.slice(texte.indexOf('\n') + 1);
      if (!fin) texte = texte.slice(0, Math.max(0, texte.lastIndexOf('\n')) || texte.length);
      return {
        ...base,
        sorte: 'extrait',
        partie: fin ? 'fin' : 'debut',
        contenu: texte.replace(/\r\n/g, '\n'),
        modifiable: false,
        raison: `Ce fichier dépasse ${MAX_EDITION / 1024 / 1024} Mo : Refile l'affiche sans le modifier.`,
      };
    }

    const octets = await fs.readFile(o.reel);
    const { texte, encodage, bom } = decoder(octets);
    const raison = encodage !== 'utf-8' ? 'Fichier en Windows-1252 et non en UTF-8 : lecture seule pour ne pas abîmer ses accents.' : raisonLectureSeule(o);
    return {
      ...base,
      sorte: 'texte',
      contenu: texte.replace(/\r\n/g, '\n'),
      version: versionDe(octets),
      encodage,
      bom,
      finLigne: finDeLigne(texte),
      modifiable: raison === null,
      raison,
    };
  }

  /**
   * Enregistre `contenu` (texte, fins de ligne et BOM déjà choisis par le
   * client) si le fichier est encore à la `version` ouverte.
   */
  async function enregistrer(req, racineId, chemin, contenu, version) {
    const o = await explorateur.ouvrir(req.droits, racineId, chemin);
    if (!o.stat.isFile()) throw new ErreurChemin("Ce n'est pas un fichier.", 400);
    const raison = raisonLectureSeule(o);
    if (raison) throw new ErreurChemin(raison, 403);
    const nouveau = Buffer.from(contenu, 'utf8');
    if (nouveau.length > MAX_EDITION) throw new ErreurChemin(`Au-delà de ${MAX_EDITION / 1024 / 1024} Mo, un fichier ne se modifie pas dans Refile.`, 413);

    return enSerie(o.reel, async () => {
      const stat = await fs.stat(o.reel);
      if (stat.size > MAX_EDITION) throw new ErreurChemin('Le fichier a trop grossi entre-temps pour être modifié ici.', 409);
      const actuel = await fs.readFile(o.reel);
      if (estBinaire(actuel)) throw new ErreurChemin('Le fichier est devenu binaire entre-temps : rien n’a été écrit.', 409);
      if (decoder(actuel).encodage !== 'utf-8') throw new ErreurChemin('Fichier en Windows-1252 et non en UTF-8 : Refile ne le réécrit pas.', 403);
      const versionActuelle = versionDe(actuel);
      if (versionActuelle !== version) {
        const { texte, encodage } = decoder(actuel);
        const erreur = new ErreurChemin('Ce fichier a changé pendant que vous le modifiiez.', 409);
        erreur.donnees = {
          conflit: true,
          version: versionActuelle,
          contenu: texte.replace(/\r\n/g, '\n'),
          encodage,
          modifie: Math.round(stat.mtimeMs),
          par: auteurVersion({ ...o, stat }),
        };
        throw erreur;
      }
      if (versionDe(nouveau) !== versionActuelle) {
        // Réécriture sur place : l'inode, le propriétaire et le mode ne changent pas.
        await fs.writeFile(o.reel, nouveau);
        await index.indexer(o.racine, o.cheminReel);
        activite.noter(req, 'modification', {
          racine: o.racine.id,
          chemin: o.cheminReel,
          detail: { taille: nouveau.length, avant: actuel.length },
        });
      }
      const apres = await fs.stat(o.reel);
      return { version: versionDe(nouveau), taille: apres.size, modifie: Math.round(apres.mtimeMs) };
    });
  }

  return { lire, enregistrer };
}
