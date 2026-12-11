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
  ErreurChemin,
  cheminRelatif,
  dansInterne,
  estDans,
  estInterne,
  joindre,
  nomDe,
  normaliserChemin,
  parentDe,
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
    if (cheminParent === '/' && estInterne(nom)) return false;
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

  /**
   * Dossier de destination d'une création, d'un envoi, d'un déplacement ou
   * d'une copie : il doit exister et porter le droit demandé.
   */
  async function ouvrirDossier(droits, racineId, cheminBrut, droit = 'ecrire') {
    const o = await ouvrir(droits, racineId, cheminBrut);
    if (!o.stat.isDirectory()) throw new ErreurChemin("La destination n'est pas un dossier.", 400);
    if (!o.droits[droit]) {
      throw new ErreurChemin(
        o.racine.lectureSeule ? `« ${o.racine.nom} » est en lecture seule.` : 'Vous ne pouvez pas modifier ce dossier.',
        403,
      );
    }
    return o;
  }

  /**
   * Élément à modifier (renommer, déplacer, mettre à la corbeille) : l'entrée
   * elle-même, dans un dossier parent confiné. Un lien symbolique est pris
   * comme lien, jamais suivi : c'est lui qui est renommé ou déplacé, pas sa cible.
   * `cheminDisque` est son chemin réel dans la racine (il diffère de `chemin`
   * si un dossier parent est un lien interne) : les tables suivent celui-là.
   */
  async function ouvrirEntree(droits, racineId, cheminBrut) {
    const racine = racines.get(racineId);
    const chemin = normaliserChemin(cheminBrut);
    if (chemin === '/') throw new ErreurChemin("Une racine ne se modifie pas depuis l'explorateur.", 400);
    if (!droits.peutLire(racine.id, chemin)) throw new ErreurChemin('Introuvable.', 404);
    const nom = nomDe(chemin);
    const parent = await resoudre(racine, parentDe(chemin));
    const cheminDisque = joindre(parent.cheminReel, nom);
    if (cheminDisque !== chemin && !droits.peutLire(racine.id, cheminDisque)) throw new ErreurChemin('Introuvable.', 404);
    if (!nomAffichable(nom, parent.cheminReel)) throw new ErreurChemin('Introuvable.', 404);

    const absolu = path.join(parent.reel, nom);
    let stat;
    try {
      stat = await fs.lstat(absolu);
    } catch {
      throw new ErreurChemin('Introuvable.', 404);
    }
    let dossier = stat.isDirectory();
    const lien = stat.isSymbolicLink();
    if (lien) {
      // Même règle que la liste : un lien qui sort de la racine n'existe pas.
      let cible;
      try {
        cible = await fs.realpath(absolu);
      } catch {
        throw new ErreurChemin('Introuvable.', 404);
      }
      if (!estDans(racine.reel, cible) || dansInterne(racine, cible)) throw new ErreurChemin('Introuvable.', 404);
      if (!droits.enfantVisible(racine.id, cheminRelatif(racine, cible))) throw new ErreurChemin('Introuvable.', 404);
      dossier = (await fs.stat(cible)).isDirectory();
    } else if (!dossier && !stat.isFile()) {
      throw new ErreurChemin('Introuvable.', 404);
    }
    return { racine, chemin, cheminDisque, nom, parentReel: parent.reel, cheminParentDisque: parent.cheminReel, absolu, stat, lien, dossier };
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
      if (!estDans(racine.reel, reel) || dansInterne(racine, reel)) return null;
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

  return { ouvrir, ouvrirDossier, ouvrirEntree, lister, parcourir, listerRacines, nomAffichable };
}
