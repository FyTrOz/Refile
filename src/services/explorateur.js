// =============================================================================
// Refile : accès aux fichiers des racines, droits compris.
//
// ouvrir() est le passage obligé de toute route qui touche un fichier :
// chemin validé, droits vérifiés sur le chemin demandé ET sur le chemin réel
// (un lien symbolique interne ne doit pas contourner une règle), confinement
// à la racine. Un élément invisible pour l'utilisateur répond 404, pas 403 :
// son existence n'est pas révélée.
// =============================================================================

import fs from 'node:fs/promises';
import path from 'node:path';

import {
  DOSSIER_CORBEILLE,
  ErreurChemin,
  cheminRelatif,
  estDans,
  joindre,
  normaliserChemin,
  resoudre,
} from '../securite/chemins.js';

// eslint-disable-next-line no-control-regex -- on cherche justement les caractères de contrôle.
const CONTROLE = /[\u0000-\u001f\u007f�]/;
const MAX_SOUS_DOSSIERS_COMPTES = 2000;

/** Exécute `tache` sur chaque élément, `n` à la fois. */
export async function parLots(elements, n, tache) {
  const resultats = new Array(elements.length);
  let suivant = 0;
  async function ouvrier() {
    while (suivant < elements.length) {
      const i = suivant;
      suivant += 1;
      resultats[i] = await tache(elements[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(n, elements.length) }, ouvrier));
  return resultats;
}

/** Les droits les plus restrictifs de deux calculs (chemin demandé et chemin réel). */
function minimum(a, b) {
  return {
    lire: a.lire && b.lire,
    ecrire: a.ecrire && b.ecrire,
    supprimer: a.supprimer && b.supprimer,
    partager: a.partager && b.partager,
    herite: a.herite,
  };
}

export function creerExplorateur({ racines, config }) {
  /** Un nom d'entrée de dossier à montrer ? */
  function nomAffichable(nom, cheminParent) {
    if (CONTROLE.test(nom) || nom.includes('\\')) return false;
    if (cheminParent === '/' && nom.toLowerCase() === DOSSIER_CORBEILLE) return false;
    if (!config.montrerCaches && nom.startsWith('.')) return false;
    return true;
  }

  /**
   * Résout un élément pour un utilisateur. `droits` est le calcul de droits de
   * la requête (droits.pour(utilisateur)). `exiger` : 'lire' (défaut) ou
   * 'visible' (traversée d'un dossier sans droit de lecture).
   */
  async function ouvrir(droits, racineId, cheminBrut, { exiger = 'lire' } = {}) {
    const racine = racines.get(racineId);
    const chemin = normaliserChemin(cheminBrut);
    const autorise = exiger === 'visible' ? droits.visible : droits.peutLire;
    if (!autorise(racine.id, chemin)) throw new ErreurChemin('Introuvable.', 404);

    const { reel, cheminReel } = await resoudre(racine, chemin);
    if (cheminReel !== chemin && !autorise(racine.id, cheminReel)) throw new ErreurChemin('Introuvable.', 404);

    let stat;
    try {
      stat = await fs.stat(reel);
    } catch {
      throw new ErreurChemin('Introuvable.', 404);
    }
    let effectifs = droits.effectifs(racine.id, chemin);
    if (cheminReel !== chemin) effectifs = minimum(effectifs, droits.effectifs(racine.id, cheminReel));
    return { racine, chemin, reel, cheminReel, stat, droits: effectifs };
  }

  /** Une entrée de dossier → élément de liste, ou null si elle doit rester cachée. */
  async function decrire(droits, racine, cheminParent, dossierReel, entree, parentLisible, passages) {
    const nom = entree.name;
    if (!nomAffichable(nom, cheminParent)) return null;
    if (!parentLisible && !passages.has(nom)) return null;
    const chemin = joindre(cheminParent, nom);
    const absolu = path.join(dossierReel, nom);

    let reel = absolu;
    let lien = false;
    if (entree.isSymbolicLink()) {
      lien = true;
      try {
        reel = await fs.realpath(absolu);
      } catch {
        return null;
      }
      if (!estDans(racine.reel, reel) || estDans(path.join(racine.reel, DOSSIER_CORBEILLE), reel)) return null;
      const cheminReel = cheminRelatif(racine, reel);
      if (!droits.enfantVisible(racine.id, cheminReel)) return null;
    }
    let stat;
    try {
      stat = await fs.stat(reel);
    } catch {
      return null;
    }
    const dossier = stat.isDirectory();
    if (!dossier && !stat.isFile()) return null;
    if (!(dossier ? droits.enfantVisible(racine.id, chemin) : droits.peutLire(racine.id, chemin))) return null;
    return {
      nom,
      dossier,
      taille: dossier ? null : stat.size,
      modifie: Math.round(stat.mtimeMs),
      ...(lien ? { lien: true } : {}),
      _reel: reel,
    };
  }

  async function compterEnfants(reel, cheminEnfant) {
    try {
      const noms = await fs.readdir(reel);
      return noms.filter((n) => nomAffichable(n, cheminEnfant)).length;
    } catch {
      return null;
    }
  }

  /** Contenu d'un dossier, filtré par les droits. */
  async function lister(droits, racineId, cheminBrut) {
    const o = await ouvrir(droits, racineId, cheminBrut, { exiger: 'visible' });
    if (!o.stat.isDirectory()) throw new ErreurChemin("Ce n'est pas un dossier.", 400);
    const lisible = o.droits.lire;
    const passages = lisible ? new Set() : droits.passages(o.racine.id, o.chemin);

    let entrees;
    try {
      entrees = await fs.readdir(o.reel, { withFileTypes: true });
    } catch (erreur) {
      if (erreur.code === 'EACCES' || erreur.code === 'EPERM') throw new ErreurChemin('Accès refusé par le système.', 403);
      throw erreur;
    }
    const decrits = await parLots(entrees, 32, (e) => decrire(droits, o.racine, o.chemin, o.reel, e, lisible, passages));
    const elements = decrits.filter(Boolean);

    const dossiers = elements.filter((e) => e.dossier);
    if (dossiers.length <= MAX_SOUS_DOSSIERS_COMPTES) {
      await parLots(dossiers, 16, async (e) => {
        e.enfants = await compterEnfants(e._reel, joindre(o.chemin, e.nom));
      });
    }
    for (const e of elements) delete e._reel;

    return {
      racine: { id: o.racine.id, nom: o.racine.nom, lectureSeule: o.racine.lectureSeule },
      chemin: o.chemin,
      droits: o.droits,
      elements,
    };
  }

  /**
   * Parcourt un dossier en profondeur pour le zip : fichiers lisibles
   * seulement, liens symboliques confinés, dossiers traversés selon les droits.
   * `visiter(fichier)` reçoit { reel, relatif, stat }.
   */
  async function parcourir(droits, racine, chemin, reel, prefixeZip, visiter, signal) {
    const lisible = droits.peutLire(racine.id, chemin);
    const passages = lisible ? new Set() : droits.passages(racine.id, chemin);
    let entrees;
    try {
      entrees = await fs.readdir(reel, { withFileTypes: true });
    } catch {
      return;
    }
    entrees.sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    for (const entree of entrees) {
      if (signal?.aborted) return;
      const e = await decrire(droits, racine, chemin, reel, entree, lisible, passages);
      if (!e) continue;
      const relatif = `${prefixeZip}/${e.nom}`;
      if (e.dossier) {
        await visiter({ dossier: true, relatif, modifie: e.modifie });
        await parcourir(droits, racine, joindre(chemin, e.nom), e._reel, relatif, visiter, signal);
      } else {
        await visiter({ dossier: false, reel: e._reel, relatif, modifie: e.modifie, taille: e.taille });
      }
    }
  }

  /** Racines visibles par l'utilisateur, avec l'espace disque. */
  async function listerRacines(droits) {
    const resultat = [];
    for (const racine of racines.liste) {
      if (!droits.visible(racine.id, '/')) continue;
      let espace = null;
      if (racine.reel) {
        try {
          const s = await fs.statfs(racine.reel);
          espace = { total: s.blocks * s.bsize, libre: s.bavail * s.bsize };
        } catch {
          espace = null;
        }
      }
      resultat.push({
        id: racine.id,
        nom: racine.nom,
        lectureSeule: racine.lectureSeule,
        disponible: Boolean(racine.reel),
        droits: droits.effectifs(racine.id, '/'),
        espace,
      });
    }
    return resultat;
  }

  return { ouvrir, lister, parcourir, listerRacines };
}
